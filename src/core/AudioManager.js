import * as THREE from 'three';

const DEFAULT_BUS_VOLUMES = {
  master: 0.85,
  sfx: 0.9,
  ambience: 0.72,
  radio: 0.65,
  voice: 0.9,
};

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function normalizeVolume(value) {
  let num = Number(value);
  if (!Number.isFinite(num)) return 0;
  if (num > 1) num = num / 100;
  return clamp(num, 0, 1);
}

let sharedInstance = null;

/**
 * Unified Master Web Audio Engine for Ocean Drive:
 * - Single shared AudioContext across all 12+ game subsystems (with safe legacy proxy)
 * - 5 dedicated gain buses: master, sfx, ambience, radio, voice
 * - Accepts both 0..100 UI slider values and 0.0..1.0 normalized floats
 * - Pooled & auto-disconnected HRTF PannerNodes (zero leaked audio nodes on footsteps/SFX)
 * - Underwater muffled low-pass filter when diving
 * - Distinct Walk vs. Sprint surface-aware procedural footsteps:
 *   Walk: soft low-gain sole tap (lowpass 900Hz) + subtle cloth rustle
 *   Sprint: punchy high-impact sole slap + surface grit crunch (bandpass 1600Hz),
 *           subtle wind-whoosh & athletic breath cadence when sprinting > 4s
 * - Continuous procedural ocean/wind/rain ambience bed occluded indoors & underwater
 */
export class AudioManager {
  static getInstance(options) {
    if (!sharedInstance || sharedInstance._disposed) {
      sharedInstance = new AudioManager(options);
    }
    return sharedInstance;
  }

  constructor({ initialVolumes = {}, installLegacyShim = true } = {}) {
    this._disposed = false;
    this._NativeAudioCtx =
      typeof window !== 'undefined' ? window.AudioContext || window.webkitAudioContext : null;

    this.ctx = null;
    this.buses = {
      master: null,
      sfx: null,
      ambience: null,
      radio: null,
      voice: null,
    };

    this._compressor = null;
    this._underwaterFilter = null;
    this._pauseDuckGain = null;

    this.volumes = { ...DEFAULT_BUS_VOLUMES };
    for (const [k, v] of Object.entries(initialVolumes)) {
      if (k in this.volumes) {
        this.volumes[k] = normalizeVolume(v);
      }
    }

    this._underwater = false;
    this._underwaterDepth = 0;
    this._paused = false;
    this._indoorOcclusion = 0;

    this._whiteNoiseBuffer = null;
    this._pinkNoiseBuffer = null;
    this._brownNoiseBuffer = null;

    this._ambienceRunning = false;
    this._ambienceNodes = [];
    this._oceanAmbGain = null;
    this._windAmbGain = null;
    this._rainAmbGain = null;
    this._oceanAmbFilter = null;
    this._windAmbFilter = null;
    this._rainAmbFilter = null;

    this._pannerPool = [];
    this._maxPannerPool = 16;

    this._listenerPos = new THREE.Vector3();
    this._listenerFwd = new THREE.Vector3(0, 0, -1);
    this._listenerUp = new THREE.Vector3(0, 1, 0);

    this._lastPropSoundTime = 0;
    this._unlocked = false;

    // Sprint breath cadence & wind-whoosh tracking
    this._sprintStartCtxTime = -1;
    this._lastFootstepCtxTime = -1;
    this._lastBreathCtxTime = -1;
    this._breathPhase = 0;

    if (typeof window !== 'undefined') {
      window.__audioManager = this;
      this._bindUnlock();
      if (installLegacyShim) {
        this._installLegacyContextShim();
      }
    }
  }

  _bindUnlock() {
    this._onUnlock = () => {
      this._unlocked = true;
      this.unlock();
    };
    window.addEventListener('pointerdown', this._onUnlock, { passive: true });
    window.addEventListener('keydown', this._onUnlock, { passive: true });
  }

  _ensureContext() {
    if (this._disposed || !this._NativeAudioCtx) return null;
    if (!this.ctx) {
      try {
        this.ctx = new this._NativeAudioCtx();
      } catch {
        return null;
      }

      this._underwaterFilter = this.ctx.createBiquadFilter();
      this._underwaterFilter.type = 'lowpass';
      this._underwaterFilter.frequency.value = 20000;
      this._underwaterFilter.Q.value = 0.7;

      this._compressor = this.ctx.createDynamicsCompressor();
      this._compressor.threshold.value = -12;
      this._compressor.knee.value = 18;
      this._compressor.ratio.value = 6;
      this._compressor.attack.value = 0.004;
      this._compressor.release.value = 0.18;

      this._pauseDuckGain = this.ctx.createGain();
      this._pauseDuckGain.gain.value = this._paused ? 0.0 : 1.0;

      this.buses.master = this.ctx.createGain();
      this.buses.master.gain.value = this.volumes.master;

      this.buses.sfx = this.ctx.createGain();
      this.buses.sfx.gain.value = this.volumes.sfx;

      this.buses.ambience = this.ctx.createGain();
      this.buses.ambience.gain.value = this.volumes.ambience;

      this.buses.radio = this.ctx.createGain();
      this.buses.radio.gain.value = this.volumes.radio;

      this.buses.voice = this.ctx.createGain();
      this.buses.voice.gain.value = this.volumes.voice;

      this.buses.sfx.connect(this._underwaterFilter);
      this.buses.ambience.connect(this._underwaterFilter);
      this.buses.radio.connect(this._underwaterFilter);
      this._underwaterFilter.connect(this._pauseDuckGain);
      this.buses.voice.connect(this._pauseDuckGain);

      this._pauseDuckGain.connect(this.buses.master);
      this.buses.master.connect(this._compressor);
      this._compressor.connect(this.ctx.destination);

      this._buildNoiseBuffers();
      this._startAmbienceBed();
    }

    if (this.ctx.state === 'suspended' && this._unlocked) {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  unlock() {
    const ctx = this._ensureContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx.state === 'running';
  }

  _installLegacyContextShim() {
    if (!this._NativeAudioCtx || window.__vcAudioShimInstalled) return;
    window.__vcAudioShimInstalled = true;
    const manager = this;

    const createBusProxy = () => {
      const ctx = manager._ensureContext();
      if (!ctx) return null;

      return {
        get destination() {
          return manager.buses.sfx || ctx.destination;
        },
        get currentTime() {
          return ctx.currentTime;
        },
        get sampleRate() {
          return ctx.sampleRate;
        },
        get state() {
          return ctx.state;
        },
        get listener() {
          return ctx.listener;
        },
        get baseLatency() {
          return ctx.baseLatency || 0;
        },
        get outputLatency() {
          return ctx.outputLatency || 0;
        },
        resume: () => ctx.resume(),
        suspend: () => Promise.resolve(),
        close: () => Promise.resolve(),
        createBuffer: (...args) => ctx.createBuffer(...args),
        createBufferSource: (...args) => ctx.createBufferSource(...args),
        createGain: (...args) => ctx.createGain(...args),
        createBiquadFilter: (...args) => ctx.createBiquadFilter(...args),
        createOscillator: (...args) => ctx.createOscillator(...args),
        createPanner: (...args) => ctx.createPanner(...args),
        createStereoPanner: (...args) => ctx.createStereoPanner(...args),
        createDynamicsCompressor: (...args) => ctx.createDynamicsCompressor(...args),
        createAnalyser: (...args) => ctx.createAnalyser(...args),
        createConvolver: (...args) => ctx.createConvolver(...args),
        createDelay: (...args) => ctx.createDelay(...args),
        createWaveShaper: (...args) => ctx.createWaveShaper(...args),
        createPeriodicWave: (...args) => ctx.createPeriodicWave(...args),
        decodeAudioData: (...args) => ctx.decodeAudioData(...args),
        addEventListener: (...args) => ctx.addEventListener(...args),
        removeEventListener: (...args) => ctx.removeEventListener(...args),
      };
    };

    const SharedAudioContextProxy = function SharedAudioContextProxy() {
      return createBusProxy();
    };
    SharedAudioContextProxy.prototype = this._NativeAudioCtx.prototype;

    if (window.AudioContext) {
      window.AudioContext = SharedAudioContextProxy;
    }
    if (window.webkitAudioContext) {
      window.webkitAudioContext = SharedAudioContextProxy;
    }
  }

  _buildNoiseBuffers() {
    if (!this.ctx) return;
    const sr = this.ctx.sampleRate;
    const len = sr * 4;

    this._whiteNoiseBuffer = this.ctx.createBuffer(1, len, sr);
    const white = this._whiteNoiseBuffer.getChannelData(0);

    this._pinkNoiseBuffer = this.ctx.createBuffer(1, len, sr);
    const pink = this._pinkNoiseBuffer.getChannelData(0);

    this._brownNoiseBuffer = this.ctx.createBuffer(1, len, sr);
    const brown = this._brownNoiseBuffer.getChannelData(0);

    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let lastBrown = 0;

    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      white[i] = w;

      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.96900 * b2 + w * 0.1538520;
      b3 = 0.86650 * b3 + w * 0.3104856;
      b4 = 0.55000 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.0168980;
      pink[i] = clamp((b0 + b1 + b2 + b3 + b4 + b5 + w * 0.5362) * 0.11, -1, 1);

      lastBrown = (lastBrown + 0.025 * w) / 1.025;
      brown[i] = clamp(lastBrown * 3.4, -1, 1);
    }
  }

  _startAmbienceBed() {
    if (!this.ctx || this._ambienceRunning || !this._pinkNoiseBuffer || !this._brownNoiseBuffer) return;
    this._ambienceRunning = true;

    const makeLoopLayer = (buffer, filterType, freq, q) => {
      const src = this.ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;

      const filter = this.ctx.createBiquadFilter();
      filter.type = filterType;
      filter.frequency.value = freq;
      filter.Q.value = q;

      const gain = this.ctx.createGain();
      gain.gain.value = 0.0001;

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.buses.ambience);
      src.start();
      this._ambienceNodes.push({ src, filter, gain });
      return { src, filter, gain };
    };

    const ocean = makeLoopLayer(this._brownNoiseBuffer, 'lowpass', 360, 0.7);
    const wind = makeLoopLayer(this._pinkNoiseBuffer, 'bandpass', 520, 0.55);
    const rain = makeLoopLayer(this._pinkNoiseBuffer, 'bandpass', 2400, 0.45);

    this._oceanAmbGain = ocean.gain;
    this._oceanAmbFilter = ocean.filter;
    this._windAmbGain = wind.gain;
    this._windAmbFilter = wind.filter;
    this._rainAmbGain = rain.gain;
    this._rainAmbFilter = rain.filter;
  }

  setBusVolume(busName, value) {
    if (!(busName in this.volumes)) return;
    const v = normalizeVolume(value);
    this.volumes[busName] = v;
    const node = this.buses[busName];
    if (node && this.ctx) {
      node.gain.setTargetAtTime(v, this.ctx.currentTime, 0.03);
    }
  }

  getBusVolumes() {
    return { ...this.volumes };
  }

  applySettings(settingsOrVolumes = {}) {
    const source =
      settingsOrVolumes && typeof settingsOrVolumes.volumes === 'object'
        ? settingsOrVolumes.volumes
        : settingsOrVolumes;
    if (source && typeof source === 'object') {
      for (const [k, v] of Object.entries(source)) {
        this.setBusVolume(k, v);
      }
    }
    if (typeof window !== 'undefined') {
      window.__viceAudioVolumes = { ...this.volumes };
    }
    return this.getBusVolumes();
  }

  apply({ volumes = null, phone = null, city = null, player = null, cameraSensitivity = null } = {}) {
    if (volumes) {
      this.applySettings(volumes);
    }
    const masterNorm = this.volumes.master;
    const radioNorm = this.volumes.radio * masterNorm;
    const ambNorm = this.volumes.ambience * masterNorm;
    const sfxNorm = this.volumes.sfx * masterNorm;

    phone?.setRadioVolume?.(radioNorm);
    city?.foley?.setMasterVolume?.(sfxNorm);
    city?.foley?.setAmbienceVolume?.(ambNorm);
    if (player && typeof cameraSensitivity === 'number' && Number.isFinite(cameraSensitivity)) {
      player.mouseSensitivity = 0.0022 * clamp(cameraSensitivity, 0.3, 2.5);
    }
    if (typeof window !== 'undefined') {
      window.__viceAudioVolumes = { ...this.volumes };
    }
  }

  setPaused(paused) {
    this._paused = Boolean(paused);
    if (this._pauseDuckGain && this.ctx) {
      this._pauseDuckGain.gain.setTargetAtTime(this._paused ? 0.0 : 1.0, this.ctx.currentTime, 0.05);
    }
  }

  setUnderwater(active, depth = 0) {
    this._underwater = Boolean(active);
    this._underwaterDepth = Math.max(0, depth);
    if (!this._underwaterFilter || !this.ctx) return;

    const now = this.ctx.currentTime;
    if (this._underwater) {
      const targetFreq = clamp(520 - this._underwaterDepth * 65, 220, 520);
      this._underwaterFilter.frequency.setTargetAtTime(targetFreq, now, 0.08);
      this._underwaterFilter.Q.setTargetAtTime(1.5, now, 0.08);
    } else {
      this._underwaterFilter.frequency.setTargetAtTime(20000, now, 0.08);
      this._underwaterFilter.Q.setTargetAtTime(0.7, now, 0.08);
    }
  }

  updateAmbience({
    rainIntensity = 0,
    windStrength = 0.25,
    oceanProximity = 0.3,
    indoorOcclusion = 0,
    elapsed = 0,
  } = {}) {
    if (!this.ctx || !this._ambienceRunning) return;
    this._indoorOcclusion = clamp(indoorOcclusion, 0, 1);

    const now = this.ctx.currentTime;
    const ext = 1.0 - this._indoorOcclusion * 0.78;
    const surfSwell = 0.72 + 0.28 * Math.sin(elapsed * 0.42);

    const oceanVol = clamp(oceanProximity * 0.095 * surfSwell * ext, 0.0001, 0.14);
    const windVol = clamp((0.012 + windStrength * 0.055) * ext, 0.0001, 0.09);
    const rainVol = clamp(rainIntensity * 0.14 * (1.0 - this._indoorOcclusion * 0.72), 0.0001, 0.16);

    this._oceanAmbGain?.gain.setTargetAtTime(oceanVol, now, 0.12);
    this._windAmbGain?.gain.setTargetAtTime(windVol, now, 0.12);
    this._rainAmbGain?.gain.setTargetAtTime(rainVol, now, 0.12);

    if (this._rainAmbFilter) {
      this._rainAmbFilter.frequency.setTargetAtTime(
        this._indoorOcclusion > 0.4 ? 680 : 2400,
        now,
        0.12
      );
    }
  }

  updateListener(camera) {
    if (!camera || !this.ctx) return;
    const listener = this.ctx.listener;
    if (!listener) return;

    camera.getWorldPosition(this._listenerPos);
    camera.getWorldDirection(this._listenerFwd);
    this._listenerUp.set(0, 1, 0).applyQuaternion(camera.quaternion).normalize();

    if (listener.positionX) {
      const t = this.ctx.currentTime;
      listener.positionX.setValueAtTime(this._listenerPos.x, t);
      listener.positionY.setValueAtTime(this._listenerPos.y, t);
      listener.positionZ.setValueAtTime(this._listenerPos.z, t);
      listener.forwardX.setValueAtTime(this._listenerFwd.x, t);
      listener.forwardY.setValueAtTime(this._listenerFwd.y, t);
      listener.forwardZ.setValueAtTime(this._listenerFwd.z, t);
      listener.upX.setValueAtTime(this._listenerUp.x, t);
      listener.upY.setValueAtTime(this._listenerUp.y, t);
      listener.upZ.setValueAtTime(this._listenerUp.z, t);
    } else if (typeof listener.setPosition === 'function') {
      listener.setPosition(this._listenerPos.x, this._listenerPos.y, this._listenerPos.z);
      listener.setOrientation(
        this._listenerFwd.x,
        this._listenerFwd.y,
        this._listenerFwd.z,
        this._listenerUp.x,
        this._listenerUp.y,
        this._listenerUp.z
      );
    }
  }

  createSpatialPanner(position, { refDistance = 3.5, maxDistance = 95, rolloffFactor = 1.2 } = {}) {
    const ctx = this._ensureContext();
    if (!ctx || !position) return null;
    const panner = this._pannerPool.length > 0 ? this._pannerPool.pop() : ctx.createPanner();
    panner.panningModel = 'HRTF';
    panner.distanceModel = 'inverse';
    panner.refDistance = refDistance;
    panner.maxDistance = maxDistance;
    panner.rolloffFactor = rolloffFactor;
    if (panner.positionX) {
      const t = ctx.currentTime;
      panner.positionX.setValueAtTime(position.x, t);
      panner.positionY.setValueAtTime(position.y, t);
      panner.positionZ.setValueAtTime(position.z, t);
    } else {
      panner.setPosition(position.x, position.y, position.z);
    }
    return panner;
  }

  _releasePanner(panner) {
    if (!panner) return;
    try {
      panner.disconnect();
    } catch {
      // Ignore already disconnected node
    }
    if (!this._disposed && this._pannerPool.length < this._maxPannerPool) {
      this._pannerPool.push(panner);
    }
  }

  _bindAutoDisconnect(triggerNode, extraNodes = [], panner = null) {
    if (!triggerNode) return;
    triggerNode.onended = () => {
      triggerNode.onended = null;
      try {
        triggerNode.disconnect();
      } catch {
        // Ignore
      }
      for (const n of extraNodes) {
        if (!n) continue;
        try {
          n.disconnect();
        } catch {
          // Ignore
        }
      }
      if (panner) {
        this._releasePanner(panner);
      }
    };
  }

  _connectToBus(node, busName = 'sfx', position = null, spatialOpts = {}) {
    if (!this.ctx) return null;
    const targetBus = this.buses[busName] || this.buses.sfx;
    if (position) {
      const panner = this.createSpatialPanner(position, spatialOpts);
      if (panner) {
        node.connect(panner);
        panner.connect(targetBus);
        return panner;
      }
    }
    node.connect(targetBus);
    return null;
  }

  _playAthleticBreath(now, position = null) {
    if (!this.ctx || !this._pinkNoiseBuffer) return;
    const inhale = this._breathPhase % 2 === 1;
    this._breathPhase++;

    const src = this.ctx.createBufferSource();
    src.buffer = this._pinkNoiseBuffer;
    src.playbackRate.value = inhale ? 1.15 : 0.88;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(inhale ? 1180 : 760, now);
    filter.frequency.exponentialRampToValueAtTime(inhale ? 1480 : 480, now + 0.24);
    filter.Q.value = 1.65;

    const gain = this.ctx.createGain();
    const peak = inhale ? 0.022 : 0.032;
    const dur = inhale ? 0.21 : 0.27;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.045);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    src.connect(filter);
    filter.connect(gain);
    const panner = this._connectToBus(gain, 'sfx', position, { refDistance: 2.0, maxDistance: 14 });
    this._bindAutoDisconnect(src, [filter, gain], panner);
    src.start(now, Math.random() * 2.2, dur + 0.04);
    src.stop(now + dur + 0.05);
  }

  /**
   * Surface-aware procedural footsteps with distinct Walk vs. Sprint layering:
   * - Walk: soft low-gain shoe-sole tap (lowpass 900Hz) + subtle cloth rustle.
   * - Sprint: punchy high-impact sole slap + surface grit crunch (bandpass 1600Hz),
   *   subtle wind-whoosh & athletic breath cadence when sprinting > 4s.
   */
  playFootstep(
    surface = 'asphalt',
    { speedRatio = 0.6, sprinting = false, isSprinting = undefined, wetness = 0, position = null } = {}
  ) {
    const ctx = this._ensureContext();
    if (!ctx || ctx.state !== 'running' || !this._pinkNoiseBuffer || this._paused) return;

    const activeSprint = Boolean(isSprinting !== undefined ? isSprinting : sprinting);
    const now = ctx.currentTime;
    const normSurface =
      surface === 'asphalt' && wetness > 0.25 ? 'wet_asphalt' : surface;

    // Track continuous sprint duration for >4s athletic breath cadence
    if (activeSprint) {
      if (this._sprintStartCtxTime < 0 || now - this._lastFootstepCtxTime > 0.72) {
        this._sprintStartCtxTime = now;
        this._breathPhase = 0;
      }
      if (now - this._sprintStartCtxTime > 4.0 && now - this._lastBreathCtxTime > 0.82) {
        this._lastBreathCtxTime = now;
        this._playAthleticBreath(now, position);
      }
    } else {
      this._sprintStartCtxTime = -1;
    }
    this._lastFootstepCtxTime = now;

    const pitchJitter = 0.92 + Math.random() * 0.18;

    const playFilteredBurst = (buf, filterType, freq, q, attack, dur, vol, delay = 0, freqEnd = null) => {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = pitchJitter;
      src.loop = false;

      const filter = ctx.createBiquadFilter();
      filter.type = filterType;
      filter.frequency.setValueAtTime(freq, now + delay);
      if (freqEnd !== null) {
        filter.frequency.exponentialRampToValueAtTime(Math.max(60, freqEnd), now + delay + dur);
      }
      filter.Q.value = q;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now + delay);
      gain.gain.linearRampToValueAtTime(vol, now + delay + attack);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + dur);

      src.connect(filter);
      filter.connect(gain);
      const panner = this._connectToBus(gain, 'sfx', position, { refDistance: 2.5, maxDistance: 28 });
      this._bindAutoDisconnect(src, [filter, gain], panner);

      src.start(now + delay, Math.random() * 2.5, dur + 0.04);
      src.stop(now + delay + dur + 0.05);
    };

    const playKnock = (freqStart, freqEnd, attack, dur, vol, delay = 0) => {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freqStart * pitchJitter, now + delay);
      osc.frequency.exponentialRampToValueAtTime(freqEnd, now + delay + dur);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now + delay);
      gain.gain.linearRampToValueAtTime(vol, now + delay + attack);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + dur);

      osc.connect(gain);
      const panner = this._connectToBus(gain, 'sfx', position, { refDistance: 2.5, maxDistance: 26 });
      this._bindAutoDisconnect(osc, [gain], panner);
      osc.start(now + delay);
      osc.stop(now + delay + dur + 0.02);
    };

    if (!activeSprint) {
      // WALK LAYERING: Soft, low-gain shoe-sole tap (lowpass 900Hz) + subtle cloth rustle
      const walkVol = clamp(0.026 + speedRatio * 0.03, 0.02, 0.062);

      // Subtle cloth rustle
      playFilteredBurst(this._pinkNoiseBuffer, 'bandpass', 1240, 1.35, 0.018, 0.095, walkVol * 0.34, 0.01);

      switch (normSurface) {
        case 'sand':
          playFilteredBurst(this._pinkNoiseBuffer, 'lowpass', 880, 0.6, 0.016, 0.115, walkVol * 0.95);
          playKnock(96, 44, 0.01, 0.06, walkVol * 0.35);
          break;
        case 'wood':
          playKnock(210, 82, 0.007, 0.075, walkVol * 0.78);
          playFilteredBurst(this._pinkNoiseBuffer, 'lowpass', 760, 0.9, 0.012, 0.065, walkVol * 0.55);
          break;
        case 'marble':
          playKnock(980, 360, 0.006, 0.032, walkVol * 0.38);
          playFilteredBurst(this._pinkNoiseBuffer, 'lowpass', 900, 0.85, 0.01, 0.048, walkVol * 0.48);
          break;
        case 'gravel':
          playFilteredBurst(this._pinkNoiseBuffer, 'lowpass', 900, 0.8, 0.01, 0.06, walkVol * 0.62, 0);
          playFilteredBurst(this._pinkNoiseBuffer, 'lowpass', 1050, 0.9, 0.01, 0.045, walkVol * 0.42, 0.024);
          break;
        case 'grass':
          playFilteredBurst(this._pinkNoiseBuffer, 'lowpass', 740, 0.65, 0.016, 0.095, walkVol * 0.72);
          playKnock(88, 38, 0.01, 0.055, walkVol * 0.3);
          break;
        case 'wet_asphalt':
          playKnock(165, 62, 0.008, 0.05, walkVol * 0.55);
          playFilteredBurst(this._pinkNoiseBuffer, 'lowpass', 900, 0.75, 0.012, 0.08, walkVol * (0.55 + wetness * 0.35));
          break;
        default: // soft dry asphalt sole tap (lowpass 900Hz)
          playKnock(150, 58, 0.008, 0.05, walkVol * 0.55);
          playFilteredBurst(this._pinkNoiseBuffer, 'lowpass', 900, 0.7, 0.011, 0.058, walkVol * 0.62);
          break;
      }
      return;
    }

    // SPRINT LAYERING: Punchy high-impact sole slap + surface grit crunch (bandpass 1600Hz) + subtle wind-whoosh
    const sprintVol = clamp(0.068 + speedRatio * 0.048, 0.06, 0.145);

    // Subtle stride wind-whoosh
    playFilteredBurst(this._pinkNoiseBuffer, 'bandpass', 640, 0.7, 0.022, 0.14, sprintVol * 0.24, 0, 320);

    switch (normSurface) {
      case 'sand':
        playKnock(132, 48, 0.003, 0.075, sprintVol * 0.6);
        playFilteredBurst(this._whiteNoiseBuffer, 'bandpass', 1520, 0.8, 0.005, 0.125, sprintVol * 0.92);
        break;
      case 'wood':
        playKnock(300, 96, 0.003, 0.085, sprintVol * 1.0);
        playFilteredBurst(this._whiteNoiseBuffer, 'bandpass', 1600, 1.35, 0.004, 0.068, sprintVol * 0.68);
        break;
      case 'marble':
        playKnock(1620, 480, 0.003, 0.042, sprintVol * 0.55);
        playFilteredBurst(this._whiteNoiseBuffer, 'bandpass', 1950, 1.4, 0.003, 0.055, sprintVol * 0.72);
        break;
      case 'gravel':
        playKnock(168, 60, 0.003, 0.06, sprintVol * 0.62);
        playFilteredBurst(this._whiteNoiseBuffer, 'bandpass', 1600, 0.95, 0.004, 0.07, sprintVol * 0.88, 0);
        playFilteredBurst(this._whiteNoiseBuffer, 'bandpass', 2450, 1.1, 0.004, 0.06, sprintVol * 0.64, 0.018);
        break;
      case 'grass':
        playKnock(122, 44, 0.004, 0.07, sprintVol * 0.58);
        playFilteredBurst(this._whiteNoiseBuffer, 'bandpass', 1480, 0.85, 0.005, 0.1, sprintVol * 0.78);
        break;
      case 'wet_asphalt':
        playKnock(255, 76, 0.003, 0.058, sprintVol * 0.88);
        playFilteredBurst(this._whiteNoiseBuffer, 'bandpass', 1650, 0.95, 0.004, 0.075, sprintVol * 0.74);
        playFilteredBurst(this._whiteNoiseBuffer, 'highpass', 2600, 0.7, 0.006, 0.09 + wetness * 0.04, sprintVol * (0.45 + wetness * 0.45), 0.008);
        break;
      default: // dry asphalt sprint: punchy sole slap + bandpass 1600Hz grit crunch
        playKnock(240, 72, 0.003, 0.06, sprintVol * 0.92);
        playFilteredBurst(this._whiteNoiseBuffer, 'bandpass', 1600, 1.05, 0.004, 0.068, sprintVol * 0.82);
        break;
    }
  }

  playLandingThud(surface = 'asphalt', impactSpeed = 5.0, { wetness = 0, position = null } = {}) {
    const ctx = this._ensureContext();
    if (!ctx || ctx.state !== 'running' || !this._brownNoiseBuffer || this._paused) return;

    const now = ctx.currentTime;
    const power = clamp((impactSpeed - 2.2) / 9.0, 0.25, 1.25);

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(125, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.18);

    const thudGain = ctx.createGain();
    thudGain.gain.setValueAtTime(0.0001, now);
    thudGain.gain.linearRampToValueAtTime(0.24 * power, now + 0.01);
    thudGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);

    osc.connect(thudGain);
    const panner = this._connectToBus(thudGain, 'sfx', position, { refDistance: 4, maxDistance: 42 });
    this._bindAutoDisconnect(osc, [thudGain], panner);
    osc.start(now);
    osc.stop(now + 0.24);

    this.playFootstep(surface, {
      speedRatio: 1.15 * power,
      sprinting: true,
      isSprinting: true,
      wetness,
      position,
    });
  }

  playPropClatter(position, impactSpeed = 3.0, materialType = 'plastic') {
    const ctx = this._ensureContext();
    if (!ctx || ctx.state !== 'running' || !this._whiteNoiseBuffer || this._paused) return;

    const now = ctx.currentTime;
    if (now - this._lastPropSoundTime < 0.075) return;
    this._lastPropSoundTime = now;

    const vol = clamp(impactSpeed * 0.025, 0.03, 0.18);
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    if (materialType === 'metal') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(420 + Math.random() * 140, now);
      osc.frequency.exponentialRampToValueAtTime(185, now + 0.18);
    } else if (materialType === 'ball') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(210, now);
      osc.frequency.exponentialRampToValueAtTime(88, now + 0.12);
    } else {
      osc.type = 'square';
      osc.frequency.setValueAtTime(240 + Math.random() * 70, now);
      osc.frequency.exponentialRampToValueAtTime(92, now + 0.11);
    }

    filter.type = 'lowpass';
    filter.frequency.value = materialType === 'metal' ? 2400 : 1100;

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.19);

    osc.connect(filter);
    filter.connect(gain);
    const panner = this._connectToBus(gain, 'sfx', position, { refDistance: 4, maxDistance: 45 });
    this._bindAutoDisconnect(osc, [filter, gain], panner);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  playWaterSplash(intensity = 1.0, position = null) {
    const ctx = this._ensureContext();
    if (!ctx || ctx.state !== 'running' || !this._whiteNoiseBuffer || this._paused) return;

    const now = ctx.currentTime;
    const vol = clamp(intensity, 0.25, 1.3);

    const noise = ctx.createBufferSource();
    noise.buffer = this._whiteNoiseBuffer;

    const bandpass = ctx.createBiquadFilter();
    bandpass.type = 'bandpass';
    bandpass.frequency.setValueAtTime(1650, now);
    bandpass.frequency.exponentialRampToValueAtTime(420, now + 0.42);
    bandpass.Q.value = 0.85;

    const sprayGain = ctx.createGain();
    sprayGain.gain.setValueAtTime(0.001, now);
    sprayGain.gain.linearRampToValueAtTime(0.22 * vol, now + 0.02);
    sprayGain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);

    noise.connect(bandpass);
    bandpass.connect(sprayGain);
    const noisePanner = this._connectToBus(sprayGain, 'sfx', position, { refDistance: 5, maxDistance: 55 });
    this._bindAutoDisconnect(noise, [bandpass, sprayGain], noisePanner);
    noise.start(now, Math.random() * 2.0, 0.52);
    noise.stop(now + 0.52);

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(190, now);
    osc.frequency.exponentialRampToValueAtTime(58, now + 0.16);

    const thumpGain = ctx.createGain();
    thumpGain.gain.setValueAtTime(0.18 * vol, now);
    thumpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);

    osc.connect(thumpGain);
    const oscPanner = this._connectToBus(thumpGain, 'sfx', position, { refDistance: 5, maxDistance: 55 });
    this._bindAutoDisconnect(osc, [thumpGain], oscPanner);
    osc.start(now);
    osc.stop(now + 0.22);
  }

  playThunder(distanceFactor = 0.5, position = null) {
    const ctx = this._ensureContext();
    if (!ctx || ctx.state !== 'running' || !this._pinkNoiseBuffer || this._paused) return;

    const now = ctx.currentTime;
    const delay = 0.08 + distanceFactor * 1.15;
    const start = now + delay;
    const duration = 2.4 + Math.random() * 2.1;
    const volume = clamp(1.05 - distanceFactor * 0.55, 0.28, 1.0);

    const src = ctx.createBufferSource();
    src.buffer = this._pinkNoiseBuffer;
    src.playbackRate.value = 0.65 + Math.random() * 0.35;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(620 - distanceFactor * 340, start);
    filter.frequency.exponentialRampToValueAtTime(75, start + duration);
    filter.Q.value = 1.4;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(volume * 0.85, start + 0.07);
    env.gain.exponentialRampToValueAtTime(volume * 0.32, start + 0.45);
    env.gain.linearRampToValueAtTime(volume * 0.44, start + 0.72);
    env.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    const subOsc = ctx.createOscillator();
    subOsc.type = 'triangle';
    subOsc.frequency.setValueAtTime(56, start);
    subOsc.frequency.exponentialRampToValueAtTime(28, start + 1.4);

    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(0.0001, start);
    subGain.gain.linearRampToValueAtTime(volume * 0.3, start + 0.05);
    subGain.gain.exponentialRampToValueAtTime(0.0001, start + 1.6);

    src.connect(filter);
    filter.connect(env);
    const srcPanner = this._connectToBus(env, 'sfx', position, {
      refDistance: 80,
      maxDistance: 650,
      rolloffFactor: 0.4,
    });
    this._bindAutoDisconnect(src, [filter, env], srcPanner);

    subOsc.connect(subGain);
    const subPanner = this._connectToBus(subGain, 'sfx', position, {
      refDistance: 80,
      maxDistance: 650,
      rolloffFactor: 0.4,
    });
    this._bindAutoDisconnect(subOsc, [subGain], subPanner);

    src.start(start, 0, duration + 0.1);
    src.stop(start + duration + 0.1);
    subOsc.start(start);
    subOsc.stop(start + 1.7);
  }

  playUIBeep(freq = 640, dur = 0.055) {
    const ctx = this._ensureContext();
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.07, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(gain);
    gain.connect(this.buses.master);
    this._bindAutoDisconnect(osc, [gain], null);
    osc.start(now);
    osc.stop(now + dur + 0.01);
  }

  dispose() {
    this._disposed = true;
    if (typeof window !== 'undefined' && this._onUnlock) {
      window.removeEventListener('pointerdown', this._onUnlock);
      window.removeEventListener('keydown', this._onUnlock);
    }
    for (const layer of this._ambienceNodes) {
      try {
        layer.src.stop();
        layer.src.disconnect();
        layer.filter.disconnect();
        layer.gain.disconnect();
      } catch {
        // Ignore
      }
    }
    this._ambienceNodes.length = 0;
    this._ambienceRunning = false;

    for (const panner of this._pannerPool) {
      try {
        panner.disconnect();
      } catch {
        // Ignore
      }
    }
    this._pannerPool.length = 0;

    if (this.ctx && this.ctx.state !== 'closed') {
      this.ctx.close().catch(() => {});
    }
    this.ctx = null;
    if (sharedInstance === this) {
      sharedInstance = null;
    }
  }
}
