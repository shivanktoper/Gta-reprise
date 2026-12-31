
import * as THREE from 'three';

export const WEATHER_STATES = ['clear', 'haze', 'overcast', 'storm'];

const MAX_RAIN_CAPACITY = 1650;
const MAX_SPLASH_CAPACITY = 520;
const MAX_DUST_CAPACITY = 260;

const RAIN_COUNTS = { low: 420, medium: 920, high: 1650 };
const SPLASH_COUNTS = { low: 140, medium: 300, high: 520 };
const DUST_COUNTS = { low: 80, medium: 160, high: 260 };

function normalizeWeatherQuality(tier) {
  const s = String(tier || 'high').toLowerCase();
  if (s === 'med' || s === 'medium') return 'medium';
  if (s === 'low') return 'low';
  return 'high';
}

const WEATHER_PRESETS = {
  clear: {
    label: 'CLEAR TROPICAL SUN',
    cloudCoverage: 0.24,
    fogMult: 0.72,
    rainIntensity: 0.0,
    windStrength: 0.25,
    godRayMult: 1.05,
    sunIntensityMult: 1.05,
    targetWetness: 0.08,
    stormFactor: 0.0,
    tireGrip: 1.0,
  },
  haze: {
    label: 'GOLDEN HAZE',
    cloudCoverage: 0.4,
    fogMult: 1.35,
    rainIntensity: 0.0,
    windStrength: 0.18,
    godRayMult: 1.35,
    sunIntensityMult: 0.92,
    targetWetness: 0.12,
    stormFactor: 0.08,
    tireGrip: 0.98,
  },
  overcast: {
    label: 'TROPICAL OVERCAST',
    cloudCoverage: 0.84,
    fogMult: 1.65,
    rainIntensity: 0.08,
    windStrength: 0.54,
    godRayMult: 0.32,
    sunIntensityMult: 0.55,
    targetWetness: 0.42,
    stormFactor: 0.45,
    tireGrip: 0.88,
  },
  storm: {
    label: 'HEAVY VICE THUNDERSTORM',
    cloudCoverage: 0.98,
    fogMult: 2.35,
    rainIntensity: 1.0,
    windStrength: 1.0,
    godRayMult: 0.12,
    sunIntensityMult: 0.28,
    targetWetness: 1.0,
    stormFactor: 1.0,
    tireGrip: 0.62,
  },
};

const TIME_KEYFRAMES = [
  {
    hour: 0,
    zenith: '#050816',
    mid: '#0c1330',
    horizon: '#172145',
    sunGlow: '#4b6ca8',
    oceanBounce: '#081224',
    fog: '#0d152b',
    fogDensity: 0.004,
    sunColor: '#6d8fd1',
    sunIntensity: 0.48,
    hemiSky: '#1e2c59',
    hemiGround: '#0a0c18',
    hemiIntensity: 0.55,
    rimColor: '#3ec7f5',
    rimIntensity: 0.35,
    exposure: 1.18,
    envIntensity: 0.46,
    rayColor: '#6e96ff',
    nightFactor: 1.0,
  },
  {
    hour: 5.0,
    zenith: '#111638',
    mid: '#3f2659',
    horizon: '#a34868',
    sunGlow: '#ff8a6b',
    oceanBounce: '#182442',
    fog: '#3d284b',
    fogDensity: 0.0044,
    sunColor: '#ff8861',
    sunIntensity: 0.72,
    hemiSky: '#4f447a',
    hemiGround: '#161426',
    hemiIntensity: 0.72,
    rimColor: '#6cd2ff',
    rimIntensity: 0.4,
    exposure: 1.12,
    envIntensity: 0.58,
    rayColor: '#ff9675',
    nightFactor: 0.65,
  },
  {
    hour: 6.5,
    zenith: '#213a75',
    mid: '#9c4c86',
    horizon: '#ff857a',
    sunGlow: '#ffd1a3',
    oceanBounce: '#26496b',
    fog: '#965a6e',
    fogDensity: 0.004,
    sunColor: '#ff9e70',
    sunIntensity: 2.15,
    hemiSky: '#8c76a8',
    hemiGround: '#292238',
    hemiIntensity: 1.05,
    rimColor: '#7ae8ff',
    rimIntensity: 0.45,
    exposure: 1.06,
    envIntensity: 0.76,
    rayColor: '#ffb288',
    nightFactor: 0.15,
  },
  {
    hour: 10.5,
    zenith: '#1357b5',
    mid: '#3693db',
    horizon: '#9fe2f7',
    sunGlow: '#fff4d6',
    oceanBounce: '#1c6d8f',
    fog: '#7bbad4',
    fogDensity: 0.0023,
    sunColor: '#fff2db',
    sunIntensity: 3.4,
    hemiSky: '#7cc4f0',
    hemiGround: '#323845',
    hemiIntensity: 1.45,
    rimColor: '#78e6ff',
    rimIntensity: 0.32,
    exposure: 0.98,
    envIntensity: 0.92,
    rayColor: '#ffe9ba',
    nightFactor: 0.0,
  },
  {
    hour: 13.5,
    zenith: '#0f4fa8',
    mid: '#2b88d9',
    horizon: '#ade7fa',
    sunGlow: '#fff8e8',
    oceanBounce: '#1a7596',
    fog: '#88c6db',
    fogDensity: 0.002,
    sunColor: '#fff8eb',
    sunIntensity: 3.65,
    hemiSky: '#8fd1f7',
    hemiGround: '#393d4a',
    hemiIntensity: 1.52,
    rimColor: '#88ecff',
    rimIntensity: 0.28,
    exposure: 0.95,
    envIntensity: 0.96,
    rayColor: '#fff0c7',
    nightFactor: 0.0,
  },
  {
    hour: 17.75,
    zenith: '#191f4d',
    mid: '#8a2f7c',
    horizon: '#ff7445',
    sunGlow: '#ffc27a',
    oceanBounce: '#1c3c58',
    fog: '#7e485a',
    fogDensity: 0.0038,
    sunColor: '#ff853b',
    sunIntensity: 3.15,
    hemiSky: '#4b6cb7',
    hemiGround: '#1c2036',
    hemiIntensity: 1.32,
    rimColor: '#4ad8f5',
    rimIntensity: 0.48,
    exposure: 1.08,
    envIntensity: 0.78,
    rayColor: '#ff9947',
    nightFactor: 0.08,
  },
  {
    hour: 19.5,
    zenith: '#0b102b',
    mid: '#3b1d52',
    horizon: '#a3355c',
    sunGlow: '#ff6678',
    oceanBounce: '#11223d',
    fog: '#291a3d',
    fogDensity: 0.0044,
    sunColor: '#7f8cd9',
    sunIntensity: 0.75,
    hemiSky: '#31376e',
    hemiGround: '#121324',
    hemiIntensity: 0.76,
    rimColor: '#ff52b8',
    rimIntensity: 0.5,
    exposure: 1.15,
    envIntensity: 0.56,
    rayColor: '#ff6f87',
    nightFactor: 0.75,
  },
  {
    hour: 21.5,
    zenith: '#050816',
    mid: '#0c1330',
    horizon: '#172145',
    sunGlow: '#4b6ca8',
    oceanBounce: '#081224',
    fog: '#0d152b',
    fogDensity: 0.004,
    sunColor: '#6d8fd1',
    sunIntensity: 0.52,
    hemiSky: '#1e2c59',
    hemiGround: '#0a0c18',
    hemiIntensity: 0.58,
    rimColor: '#3ec7f5',
    rimIntensity: 0.36,
    exposure: 1.18,
    envIntensity: 0.46,
    rayColor: '#6e96ff',
    nightFactor: 1.0,
  },
];

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function cosineStep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return 0.5 - 0.5 * Math.cos(t * Math.PI);
}

class ProceduralThunderAudio {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.noiseBuffer = null;
    this.muted = false;
  }

  _ensureContext() {
    if (this.muted) return false;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.42;
      this.masterGain.connect(this.ctx.destination);

      const length = this.ctx.sampleRate * 4.5;
      this.noiseBuffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + white * 0.029;
        b1 = 0.985 * b1 + white * 0.032;
        b2 = 0.95 * b2 + white * 0.048;
        data[i] = clamp((b0 + b1 + b2 + white * 0.08) * 1.4, -1, 1);
      }
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx.state === 'running';
  }

  unlock() {
    this._ensureContext();
  }

  triggerThunder(distanceFactor = 0.5) {
    if (!this._ensureContext() || !this.noiseBuffer) return;

    const now = this.ctx.currentTime;
    const delay = 0.08 + distanceFactor * 1.15;
    const start = now + delay;
    const duration = 2.4 + Math.random() * 2.1;
    const volume = clamp(1.05 - distanceFactor * 0.55, 0.28, 1.0);

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.playbackRate.value = 0.65 + Math.random() * 0.35;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(620 - distanceFactor * 340, start);
    filter.frequency.exponentialRampToValueAtTime(75, start + duration);
    filter.Q.value = 1.4;

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(volume * 0.9, start + 0.07);
    env.gain.exponentialRampToValueAtTime(volume * 0.35, start + 0.45);
    env.gain.linearRampToValueAtTime(volume * 0.48, start + 0.72);
    env.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    const subOsc = this.ctx.createOscillator();
    subOsc.type = 'triangle';
    subOsc.frequency.setValueAtTime(56, start);
    subOsc.frequency.exponentialRampToValueAtTime(28, start + 1.4);

    const subGain = this.ctx.createGain();
    subGain.gain.setValueAtTime(0.0001, start);
    subGain.gain.linearRampToValueAtTime(volume * 0.32, start + 0.05);
    subGain.gain.exponentialRampToValueAtTime(0.0001, start + 1.6);

    src.connect(filter);
    filter.connect(env);
    env.connect(this.masterGain);

    subOsc.connect(subGain);
    subGain.connect(this.masterGain);

    src.start(start);
    src.stop(start + duration + 0.1);
    subOsc.start(start);
    subOsc.stop(start + 1.7);
  }

  dispose() {
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}

/**
 * Full 24-Hour Dynamic Weather, Atmosphere, Precipitation, Lightning, Wetness & Night-Trigger System:
 * - Pre-allocated InstancedMesh pools for translucent NormalBlending rain streaks, river/water/ground splashes, & dust
 * - Smooth cosine-interpolated dusk/dawn sun->moon shadow handoff (zero hard flips)
 * - Explicit scanWorldLights() called after world/traffic/wanted setup (never auto-locked in constructor)
 * - setQuality(tier) cleanly scales rain, splash, and dust particle budgets
 */
export class WeatherTimeSystem {
  constructor(
    scene,
    atmospherePipeline,
    {
      initialHour = 17.75,
      timeScale = 0.08,
      initialWeather = 'clear',
      quality = 'high',
      bindKeyboard = true,
      groundSampler = null,
    } = {}
  ) {
    this.scene = scene;
    this.atmosphere = atmospherePipeline;
    this.hour = ((initialHour % 24) + 24) % 24;
    this.timeScale = timeScale;
    this.paused = false;
    this.quality = normalizeWeatherQuality(quality);
    this.groundSampler = groundSampler;

    this.currentWeather = WEATHER_STATES.includes(initialWeather) ? initialWeather : 'clear';
    this.targetWeather = this.currentWeather;

    const initPreset = WEATHER_PRESETS[this.currentWeather];
    this.weatherMix = {
      cloudCoverage: initPreset.cloudCoverage,
      fogMult: initPreset.fogMult,
      rainIntensity: initPreset.rainIntensity,
      windStrength: initPreset.windStrength,
      godRayMult: initPreset.godRayMult,
      sunIntensityMult: initPreset.sunIntensityMult,
      stormFactor: initPreset.stormFactor,
      tireGrip: initPreset.tireGrip,
    };

    this.sharedUniforms = {
      uWetness: { value: initPreset.targetWetness },
      uRainIntensity: { value: initPreset.rainIntensity },
      uTime: { value: 0 },
    };
    this.wetness = initPreset.targetWetness;

    this._streetLamps = [];
    this._windowMaterials = [];
    this._neonMaterials = [];
    this._vehicleLights = [];
    this._scannedObjects = new WeakSet();
    this._scannedMaterials = new WeakSet();
    this._hasScannedWorld = false;

    this._lightningTimer = 4.0;
    this._lightningFlash = 0;
    this._boltTimer = 0;
    this._lightningGroup = new THREE.Group();
    this._lightningGroup.name = 'ThunderLightningBoltsPool';
    this._lightningGroup.visible = false;
    this._boltMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.8, 2.1, 3.2),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this._boltPool = [];
    this.scene.add(this._lightningGroup);
    this._initLightningPool();

    this.thunderAudio = new ProceduralThunderAudio();

    this._rainMaxCount = RAIN_COUNTS[this.quality] ?? MAX_RAIN_CAPACITY;
    this._splashMaxCount = SPLASH_COUNTS[this.quality] ?? MAX_SPLASH_CAPACITY;
    this._dustMaxCount = DUST_COUNTS[this.quality] ?? MAX_DUST_CAPACITY;
    this._rainMesh = null;
    this._splashMesh = null;
    this._dustMesh = null;
    this._rainParticles = [];
    this._splashParticles = [];
    this._dustParticles = [];
    this._dummy = new THREE.Object3D();

    this._sunDir = new THREE.Vector3();
    this._moonDir = new THREE.Vector3();
    this._keyDir = new THREE.Vector3();
    this._sunKeyTmp = new THREE.Vector3();
    this._moonKeyTmp = new THREE.Vector3();
    this._zenithCol = new THREE.Color();
    this._midCol = new THREE.Color();
    this._horizonCol = new THREE.Color();
    this._sunGlowCol = new THREE.Color();
    this._oceanCol = new THREE.Color();
    this._fogCol = new THREE.Color();
    this._sunCol = new THREE.Color();
    this._hemiSkyCol = new THREE.Color();
    this._hemiGroundCol = new THREE.Color();
    this._rimCol = new THREE.Color();
    this._rayCol = new THREE.Color();
    this._tmpColorA = new THREE.Color();
    this._tmpColorB = new THREE.Color();
    this._rainDayColor = new THREE.Color('#9ab2cb');
    this._rainNightColor = new THREE.Color('#cde2ff');
    this._splashDayColor = new THREE.Color('#d2e4f5');
    this._splashNightColor = new THREE.Color('#a8ccf2');

    this.nightFactor = 0;
    this.lightsActiveFactor = 0;
    this._twilightShadowDim = 1.0;

    this._buildRainMeshes();
    this._buildSplashMeshes();
    this._buildDustMeshes();

    this._onKeyDown = null;
    this._onPointerDown = () => this.thunderAudio.unlock();
    window.addEventListener('pointerdown', this._onPointerDown, { once: true });

    if (bindKeyboard) {
      this._onKeyDown = (e) => {
        if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
        if (e.code === 'KeyT' && !e.repeat) {
          this.skipTime(3.0);
        } else if (e.code === 'KeyY' && !e.repeat) {
          this.cycleWeather();
        }
      };
      window.addEventListener('keydown', this._onKeyDown);
    }

    if (typeof window !== 'undefined') {
      window.__weatherTime = this;
      window.__weatherSharedUniforms = this.sharedUniforms;
    }

    // Apply initial atmosphere state without prematurely triggering _hasScannedWorld
    this.update(0, 0, new THREE.Vector3());
  }

  setGroundSampler(fn) {
    this.groundSampler = fn;
  }

  _initLightningPool() {
    for (let b = 0; b < 4; b++) {
      const boltGroup = new THREE.Group();
      const buildBranch = (origin, segments, stepY, spread, radius) => {
        const pts = [origin.clone()];
        const cur = origin.clone();
        for (let i = 0; i < segments; i++) {
          cur.x += Math.sin(b * 13.7 + i * 3.1) * 0.5 * spread;
          cur.z += Math.cos(b * 7.3 + i * 4.7) * 0.5 * spread;
          cur.y -= stepY * (0.7 + (i % 3) * 0.2);
          pts.push(cur.clone());
          if (segments > 5 && i > 1 && i < segments - 2 && i % 3 === 0) {
            buildBranch(cur, 4, stepY * 0.85, spread * 0.8, radius * 0.52);
          }
        }
        const curve = new THREE.CatmullRomCurve3(pts);
        const geo = new THREE.TubeGeometry(curve, segments * 2, radius, 4, false);
        const mesh = new THREE.Mesh(geo, this._boltMat);
        boltGroup.add(mesh);
      };
      buildBranch(new THREE.Vector3(0, 145, 0), 10, 13.0, 18, 0.72);
      boltGroup.visible = false;
      this._lightningGroup.add(boltGroup);
      this._boltPool.push(boltGroup);
    }
  }

  _buildRainMeshes() {
    const geo = new THREE.PlaneGeometry(0.032, 1.48);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#9ab2cb'),
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    this._rainMesh = new THREE.InstancedMesh(geo, mat, MAX_RAIN_CAPACITY);
    this._rainMesh.frustumCulled = false;
    this._rainMesh.count = 0;
    this._rainMesh.name = 'RainStreaksInstanced';
    this.scene.add(this._rainMesh);

    for (let i = 0; i < MAX_RAIN_CAPACITY; i++) {
      this._rainParticles.push({
        x: (Math.random() - 0.5) * 90,
        y: Math.random() * 34,
        z: (Math.random() - 0.5) * 90,
        speed: 32 + Math.random() * 14,
        scaleY: 0.8 + Math.random() * 0.65,
      });
    }
  }

  _buildSplashMeshes() {
    const geo = new THREE.RingGeometry(0.12, 0.24, 14);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#d2e4f5'),
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    this._splashMesh = new THREE.InstancedMesh(geo, mat, MAX_SPLASH_CAPACITY);
    this._splashMesh.frustumCulled = false;
    this._splashMesh.count = 0;
    this._splashMesh.name = 'RainSplashesInstanced';
    this.scene.add(this._splashMesh);

    for (let i = 0; i < MAX_SPLASH_CAPACITY; i++) {
      const x = (Math.random() - 0.5) * 76;
      const z = (Math.random() - 0.5) * 76;
      this._splashParticles.push({
        x,
        y: 0.04,
        z,
        age: Math.random(),
        life: 0.22 + Math.random() * 0.22,
        maxScale: 0.7 + Math.random() * 1.15,
      });
    }
  }

  _buildDustMeshes() {
    const geo = new THREE.PlaneGeometry(0.28, 0.28);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#e6c9a8'),
      transparent: true,
      opacity: 0.16,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this._dustMesh = new THREE.InstancedMesh(geo, mat, MAX_DUST_CAPACITY);
    this._dustMesh.frustumCulled = false;
    this._dustMesh.count = 0;
    this._dustMesh.name = 'AmbientDustInstanced';
    this.scene.add(this._dustMesh);

    for (let i = 0; i < MAX_DUST_CAPACITY; i++) {
      this._dustParticles.push({
        x: (Math.random() - 0.5) * 80,
        yOffset: 0.2 + Math.random() * 6.5,
        z: (Math.random() - 0.5) * 80,
        groundY: 0,
        vx: 1.4 + Math.random() * 2.2,
        vz: 0.6 + Math.random() * 1.4,
        phase: Math.random() * Math.PI * 2,
        scale: 0.45 + Math.random() * 0.9,
      });
    }
  }

  setTime(hour) {
    this.hour = ((hour % 24) + 24) % 24;
  }

  skipTime(deltaHours = 3.0) {
    this.setTime(this.hour + deltaHours);
  }

  setTimeScale(scale) {
    this.timeScale = Math.max(0, scale);
  }

  setPaused(paused) {
    this.paused = Boolean(paused);
  }

  setWeather(weatherState, immediate = false) {
    if (!WEATHER_STATES.includes(weatherState)) return;
    this.targetWeather = weatherState;
    if (immediate) {
      this.currentWeather = weatherState;
      const preset = WEATHER_PRESETS[weatherState];
      Object.assign(this.weatherMix, {
        cloudCoverage: preset.cloudCoverage,
        fogMult: preset.fogMult,
        rainIntensity: preset.rainIntensity,
        windStrength: preset.windStrength,
        godRayMult: preset.godRayMult,
        sunIntensityMult: preset.sunIntensityMult,
        stormFactor: preset.stormFactor,
        tireGrip: preset.tireGrip,
      });
      this.wetness = preset.targetWetness;
      this.sharedUniforms.uWetness.value = this.wetness;
      this.sharedUniforms.uRainIntensity.value = this.weatherMix.rainIntensity;
    }
  }

  cycleWeather() {
    const idx = WEATHER_STATES.indexOf(this.targetWeather);
    const next = WEATHER_STATES[(idx + 1) % WEATHER_STATES.length];
    this.setWeather(next, false);
    return next;
  }

  getFormattedTime() {
    const totalMin = Math.floor(this.hour * 60) % (24 * 60);
    const hh = Math.floor(totalMin / 60);
    const mm = totalMin % 60;
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  }

  getTireGripMultiplier() {
    const wetnessPenalty = clamp(this.wetness, 0, 1) * 0.24;
    const rainPenalty = clamp(this.weatherMix.rainIntensity, 0, 1) * 0.14;
    return clamp(1.0 - wetnessPenalty - rainPenalty, 0.58, 1.0);
  }

  getWeatherLabel() {
    return WEATHER_PRESETS[this.targetWeather]?.label || String(this.targetWeather || 'CLEAR').toUpperCase();
  }

  getWetness() {
    return this.wetness;
  }

  getState() {
    return {
      hour: this.hour,
      formattedTime: this.getFormattedTime(),
      weather: this.targetWeather,
      weatherLabel: WEATHER_PRESETS[this.targetWeather].label,
      rainIntensity: this.weatherMix.rainIntensity,
      wetness: this.wetness,
      nightFactor: this.nightFactor,
      lightsActiveFactor: this.lightsActiveFactor,
      tireGrip: this.getTireGripMultiplier(),
    };
  }

  registerStreetLamp(light, bulbMaterial = null, baseIntensity = 3.5, baseEmissive = 2.2) {
    if (light) light.castShadow = false;
    this._streetLamps.push({ light, bulbMaterial, baseIntensity, baseEmissive });
  }

  registerWindowMaterial(material, { dayEmissive = 0.08, nightEmissive = 1.15 } = {}) {
    if (!material) return;
    this._windowMaterials.push({ material, dayEmissive, nightEmissive });
  }

  registerNeonMaterial(material, { dayEmissive = 0.65, nightEmissive = 2.1, pulseSpeed = 2.6 } = {}) {
    if (!material) return;
    this._neonMaterials.push({
      material,
      dayEmissive,
      nightEmissive,
      phase: Math.random() * Math.PI * 2,
      pulseSpeed,
    });
  }

  registerVehicleLights({
    headlights = [],
    headlightMeshes = [],
    brakelights = [],
    brakingFn = null,
    baseHeadlightIntensity = 2.8,
  } = {}) {
    this._vehicleLights.push({
      headlights,
      headlightMeshes,
      brakelights,
      brakingFn,
      baseHeadlightIntensity,
    });
  }

  /**
   * Public scan hook called after CityBuilder, DistrictExpander, TrafficManager, and WantedSystem build.
   * Uses WeakSets so repeated calls incrementally register newly spawned objects without duplicates.
   */
  scanWorldLights() {
    this._hasScannedWorld = true;

    this.scene.traverse((obj) => {
      if (!this._scannedObjects.has(obj)) {
        this._scannedObjects.add(obj);

        if (obj.userData?.isStreetLamp) {
          const bulbMat = obj.material || null;
          const light = obj.isLight ? obj : obj.children.find((c) => c.isLight) || null;
          this.registerStreetLamp(light, bulbMat, light?.intensity || 16, 1.4);
        }
        if (obj.userData?.vehicleLights) {
          this.registerVehicleLights(obj.userData.vehicleLights);
        }
      }

      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const mat of mats) {
          if (!mat || this._scannedMaterials.has(mat)) continue;
          if (obj.userData?.isWindowFacade || mat.userData?.isWindowFacade) {
            this._scannedMaterials.add(mat);
            this.registerWindowMaterial(mat, {
              dayEmissive: mat.userData?.dayEmissive ?? 0.08,
              nightEmissive: mat.userData?.nightEmissive ?? 1.05,
            });
          } else if (obj.userData?.isNeonSign || mat.userData?.isNeonSign) {
            this._scannedMaterials.add(mat);
            this.registerNeonMaterial(mat, {
              dayEmissive: mat.userData?.dayEmissive ?? 0.72,
              nightEmissive: mat.userData?.nightEmissive ?? 1.85,
            });
          }
        }
      }
    });
  }

  scanSceneForDynamicLights() {
    this.scanWorldLights();
  }

  setQuality(tier) {
    const q = normalizeWeatherQuality(tier);
    this.quality = q;
    this._rainMaxCount = Math.min(MAX_RAIN_CAPACITY, RAIN_COUNTS[q] ?? MAX_RAIN_CAPACITY);
    this._splashMaxCount = Math.min(MAX_SPLASH_CAPACITY, SPLASH_COUNTS[q] ?? MAX_SPLASH_CAPACITY);
    this._dustMaxCount = Math.min(MAX_DUST_CAPACITY, DUST_COUNTS[q] ?? MAX_DUST_CAPACITY);

    if (this._rainMesh) this._rainMesh.count = Math.min(this._rainMesh.count, this._rainMaxCount);
    if (this._splashMesh) this._splashMesh.count = Math.min(this._splashMesh.count, this._splashMaxCount);
    if (this._dustMesh) this._dustMesh.count = Math.min(this._dustMesh.count, this._dustMaxCount);
  }

  _sampleTimeKeyframes(hour) {
    const h = ((hour % 24) + 24) % 24;
    let k0 = TIME_KEYFRAMES[TIME_KEYFRAMES.length - 1];
    let k1 = TIME_KEYFRAMES[0];
    let h0 = k0.hour - 24;
    let h1 = k1.hour;

    for (let i = 0; i < TIME_KEYFRAMES.length - 1; i++) {
      if (h >= TIME_KEYFRAMES[i].hour && h <= TIME_KEYFRAMES[i + 1].hour) {
        k0 = TIME_KEYFRAMES[i];
        k1 = TIME_KEYFRAMES[i + 1];
        h0 = k0.hour;
        h1 = k1.hour;
        break;
      }
    }
    if (h > TIME_KEYFRAMES[TIME_KEYFRAMES.length - 1].hour) {
      k0 = TIME_KEYFRAMES[TIME_KEYFRAMES.length - 1];
      k1 = TIME_KEYFRAMES[0];
      h0 = k0.hour;
      h1 = k1.hour + 24;
    }

    const span = Math.max(0.001, h1 - h0);
    const rawT = clamp((h - h0) / span, 0, 1);
    const t = rawT * rawT * (3 - 2 * rawT);

    this._zenithCol.copy(this._tmpColorA.set(k0.zenith)).lerp(this._tmpColorB.set(k1.zenith), t);
    this._midCol.copy(this._tmpColorA.set(k0.mid)).lerp(this._tmpColorB.set(k1.mid), t);
    this._horizonCol.copy(this._tmpColorA.set(k0.horizon)).lerp(this._tmpColorB.set(k1.horizon), t);
    this._sunGlowCol.copy(this._tmpColorA.set(k0.sunGlow)).lerp(this._tmpColorB.set(k1.sunGlow), t);
    this._oceanCol.copy(this._tmpColorA.set(k0.oceanBounce)).lerp(this._tmpColorB.set(k1.oceanBounce), t);
    this._fogCol.copy(this._tmpColorA.set(k0.fog)).lerp(this._tmpColorB.set(k1.fog), t);
    this._sunCol.copy(this._tmpColorA.set(k0.sunColor)).lerp(this._tmpColorB.set(k1.sunColor), t);
    this._hemiSkyCol.copy(this._tmpColorA.set(k0.hemiSky)).lerp(this._tmpColorB.set(k1.hemiSky), t);
    this._hemiGroundCol.copy(this._tmpColorA.set(k0.hemiGround)).lerp(this._tmpColorB.set(k1.hemiGround), t);
    this._rimCol.copy(this._tmpColorA.set(k0.rimColor)).lerp(this._tmpColorB.set(k1.rimColor), t);
    this._rayCol.copy(this._tmpColorA.set(k0.rayColor)).lerp(this._tmpColorB.set(k1.rayColor), t);

    return {
      fogDensity: lerp(k0.fogDensity, k1.fogDensity, t),
      sunIntensity: lerp(k0.sunIntensity, k1.sunIntensity, t),
      hemiIntensity: lerp(k0.hemiIntensity, k1.hemiIntensity, t),
      rimIntensity: lerp(k0.rimIntensity, k1.rimIntensity, t),
      exposure: lerp(k0.exposure, k1.exposure, t),
      envIntensity: lerp(k0.envIntensity, k1.envIntensity, t),
      nightFactor: lerp(k0.nightFactor, k1.nightFactor, t),
    };
  }

  _updateCelestialArcs() {
    const dayAngle = ((this.hour - 6.0) / 24.0) * Math.PI * 2.0;
    const sunElev = Math.sin(dayAngle);
    const sunHoriz = Math.cos(dayAngle);

    const azimuth = -Math.PI * 0.23;
    const cosAz = Math.cos(azimuth);
    const sinAz = Math.sin(azimuth);

    const sx = sunHoriz * cosAz;
    const sz = sunHoriz * sinAz;
    const sy = sunElev * 0.92;
    this._sunDir.set(sx, sy, sz).normalize();
    this._moonDir.set(-sx * 0.92, -sy + 0.18, -sz * 0.95 + 0.24).normalize();

    // Smooth cosine-interpolated shadow key-light direction across dusk/dawn transition
    const sunKeyWeight = cosineStep(-0.08, 0.14, this._sunDir.y);

    this._sunKeyTmp.copy(this._sunDir);
    this._sunKeyTmp.y = Math.max(this._sunKeyTmp.y, 0.24);
    this._sunKeyTmp.normalize();

    this._moonKeyTmp.copy(this._moonDir);
    this._moonKeyTmp.y = Math.max(this._moonKeyTmp.y, 0.28);
    this._moonKeyTmp.normalize();

    this._keyDir.copy(this._moonKeyTmp).lerp(this._sunKeyTmp, sunKeyWeight);
    const crossBlend = Math.sin(sunKeyWeight * Math.PI);
    this._keyDir.y += crossBlend * 0.38;
    this._keyDir.normalize();

    // Subtle twilight intensity dip during key handover so shadow sweep is seamless
    this._twilightShadowDim = 1.0 - crossBlend * 0.42;
  }

  _updateWeatherMix(dt) {
    const target = WEATHER_PRESETS[this.targetWeather];
    const rate = dt > 0 ? 1 - Math.exp(-dt * 0.45) : 1;

    this.weatherMix.cloudCoverage = lerp(this.weatherMix.cloudCoverage, target.cloudCoverage, rate);
    this.weatherMix.fogMult = lerp(this.weatherMix.fogMult, target.fogMult, rate);
    this.weatherMix.rainIntensity = lerp(this.weatherMix.rainIntensity, target.rainIntensity, rate);
    this.weatherMix.windStrength = lerp(this.weatherMix.windStrength, target.windStrength, rate);
    this.weatherMix.godRayMult = lerp(this.weatherMix.godRayMult, target.godRayMult, rate);
    this.weatherMix.sunIntensityMult = lerp(this.weatherMix.sunIntensityMult, target.sunIntensityMult, rate);
    this.weatherMix.stormFactor = lerp(this.weatherMix.stormFactor, target.stormFactor, rate);
    this.weatherMix.tireGrip = lerp(this.weatherMix.tireGrip, target.tireGrip, rate);

    const rain = this.weatherMix.rainIntensity;
    if (rain > 0.12) {
      const soakRate = (0.14 + rain * 0.35) * dt;
      this.wetness = clamp(this.wetness + soakRate, 0, Math.max(this.wetness, target.targetWetness));
    } else {
      const sunDryBoost = (1.0 - this.nightFactor) * 0.025;
      const dryRate = (0.014 + sunDryBoost) * dt;
      if (this.wetness > target.targetWetness) {
        this.wetness = Math.max(target.targetWetness, this.wetness - dryRate);
      } else {
        this.wetness = lerp(this.wetness, target.targetWetness, rate * 0.5);
      }
    }

    this.sharedUniforms.uWetness.value = this.wetness;
    this.sharedUniforms.uRainIntensity.value = rain;
  }

  _spawnLightningBolt(focusPos) {
    const angle = Math.random() * Math.PI * 2;
    const dist = 140 + Math.random() * 190;
    const startX = focusPos.x + Math.cos(angle) * dist;
    const startZ = focusPos.z + Math.sin(angle) * dist;
    const startY = Math.max(focusPos.y, 0);

    const activeIdx = Math.floor(Math.random() * this._boltPool.length);
    for (let i = 0; i < this._boltPool.length; i++) {
      this._boltPool[i].visible = i === activeIdx;
    }
    const chosen = this._boltPool[activeIdx];
    if (chosen) {
      chosen.position.set(startX, startY, startZ);
      chosen.rotation.y = Math.random() * Math.PI * 2;
    }
    this._lightningGroup.visible = true;

    this._boltTimer = 0.22;
    this._lightningFlash = 1.0;

    const distNorm = clamp((dist - 140) / 190, 0, 1);
    this.thunderAudio.triggerThunder(distNorm);
  }

  _updateLightning(dt, focusPos) {
    const storm = this.weatherMix.stormFactor;
    if (storm > 0.62) {
      this._lightningTimer -= dt;
      if (this._lightningTimer <= 0) {
        this._spawnLightningBolt(focusPos);
        this._lightningTimer = 3.2 + Math.random() * 6.5;
      }
    }

    if (this._lightningFlash > 0) {
      this._lightningFlash = Math.max(0, this._lightningFlash - dt * 4.2);
    }
    if (this._boltTimer > 0) {
      this._boltTimer -= dt;
      const flicker = 0.55 + Math.random() * 0.45;
      this._boltMat.opacity = clamp(this._boltTimer / 0.22, 0, 1) * flicker;
      if (this._boltTimer <= 0) {
        this._boltMat.opacity = 0;
        this._lightningGroup.visible = false;
      }
    } else {
      this._boltMat.opacity = 0;
      this._lightningGroup.visible = false;
    }
  }

  _sampleGroundY(x, z, fallbackY = 0) {
    const sampler =
      this.groundSampler ||
      (typeof window !== 'undefined' ? window.__worldGroundSampler : null);
    if (typeof sampler === 'function') {
      return sampler(x, z, fallbackY);
    }
    return 0;
  }

  _sampleSplashSurfaceY(x, z, fallbackY = 0) {
    const ocean = typeof window !== 'undefined' ? window.__oceanSystem : null;
    if (ocean?.getWaterInfoAt) {
      const info = ocean.getWaterInfoAt(x, z, Math.max(0.5, fallbackY));
      if (info?.inWater) {
        return info.surfaceY + 0.03;
      }
    } else if (z >= -1150 && z <= -530) {
      const riverCenterX = -725 + Math.sin(z * 0.012) * 26;
      if (Math.abs(x - riverCenterX) < 25) {
        return -0.45 + 0.03;
      }
    }
    const gy = this._sampleGroundY(x, z, fallbackY);
    return Math.max(-2.5, gy) + 0.04;
  }

  _updatePrecipitation(dt, elapsed, focusPos, camera) {
    const rain = this.weatherMix.rainIntensity;
    const wind = this.weatherMix.windStrength;
    const baseFocusY = Math.max(-2, focusPos.y || 0);
    const camYaw = camera ? Math.atan2(camera.position.x - focusPos.x, camera.position.z - focusPos.z) : 0;

    // 1. Pooled ambient/desert wind dust
    const dustFactor = clamp((1.0 - rain * 0.85) * (0.45 + wind * 0.55), 0.0, 1.0);
    const activeDust = Math.min(MAX_DUST_CAPACITY, Math.floor(this._dustMaxCount * dustFactor));
    this._dustMesh.count = activeDust;
    if (activeDust > 0) {
      const inDesert = focusPos.z > 280;
      this._dustMesh.material.color.set(inDesert ? '#e09e6c' : '#e6d8c3');
      this._dustMesh.material.opacity = (inDesert ? 0.24 : 0.11) * dustFactor;

      const dSpan = 80;
      const dHalf = dSpan * 0.5;
      for (let i = 0; i < activeDust; i++) {
        const d = this._dustParticles[i];
        d.x += d.vx * (0.6 + wind) * dt;
        d.z += d.vz * (0.6 + wind) * dt;
        let wrapped = false;
        if (d.x > dHalf) { d.x -= dSpan; wrapped = true; }
        if (d.x < -dHalf) { d.x += dSpan; wrapped = true; }
        if (d.z > dHalf) { d.z -= dSpan; wrapped = true; }
        if (d.z < -dHalf) { d.z += dSpan; wrapped = true; }

        if (wrapped || d.groundY === undefined) {
          d.groundY = this._sampleGroundY(focusPos.x + d.x, focusPos.z + d.z, baseFocusY);
        }

        const hoverY = Math.max(-0.2, d.groundY) + d.yOffset + Math.sin(elapsed * 1.6 + d.phase) * 0.35;
        this._dummy.position.set(focusPos.x + d.x, hoverY, focusPos.z + d.z);
        this._dummy.rotation.set(0, camYaw, 0);
        this._dummy.scale.setScalar(d.scale);
        this._dummy.updateMatrix();
        this._dustMesh.setMatrixAt(i, this._dummy.matrix);
      }
      this._dustMesh.instanceMatrix.needsUpdate = true;
    }

    // 2. Translucent NormalBlending rain streaks & water/terrain splashes
    if (rain <= 0.02) {
      this._rainMesh.count = 0;
      this._splashMesh.count = 0;
      return;
    }

    const activeRain = Math.min(
      MAX_RAIN_CAPACITY,
      Math.floor(this._rainMaxCount * clamp(rain, 0, 1))
    );
    const activeSplashes = Math.min(
      MAX_SPLASH_CAPACITY,
      Math.floor(this._splashMaxCount * clamp(rain, 0, 1))
    );
    this._rainMesh.count = activeRain;
    this._splashMesh.count = activeSplashes;

    const windX = -5.5 * wind;
    const windZ = -3.2 * wind;
    const tiltZ = -0.16 * wind;

    this._rainMesh.material.color
      .copy(this._rainDayColor)
      .lerp(this._rainNightColor, this.nightFactor);
    this._rainMesh.material.opacity = lerp(0.28 + rain * 0.24, 0.18 + rain * 0.28, this.nightFactor);

    this._splashMesh.material.color
      .copy(this._splashDayColor)
      .lerp(this._splashNightColor, this.nightFactor);
    this._splashMesh.material.opacity = 0.22 + rain * 0.26;

    const boxSpan = 86;
    const halfSpan = boxSpan * 0.5;
    const maxY = 34;

    for (let i = 0; i < activeRain; i++) {
      const p = this._rainParticles[i];
      p.y -= p.speed * dt;
      p.x += windX * dt;
      p.z += windZ * dt;

      if (p.y < -6) {
        p.y += maxY + 6;
        p.x = (Math.random() - 0.5) * boxSpan;
        p.z = (Math.random() - 0.5) * boxSpan;
      }
      if (p.x < -halfSpan) p.x += boxSpan;
      if (p.x > halfSpan) p.x -= boxSpan;
      if (p.z < -halfSpan) p.z += boxSpan;
      if (p.z > halfSpan) p.z -= boxSpan;

      this._dummy.position.set(focusPos.x + p.x, baseFocusY + p.y, focusPos.z + p.z);
      this._dummy.rotation.set(0, camYaw, tiltZ);
      this._dummy.scale.set(1, p.scaleY, 1);
      this._dummy.updateMatrix();
      this._rainMesh.setMatrixAt(i, this._dummy.matrix);
    }
    this._rainMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < activeSplashes; i++) {
      const s = this._splashParticles[i];
      s.age += dt;
      if (s.age >= s.life) {
        s.age = 0;
        s.x = (Math.random() - 0.5) * 72;
        s.z = (Math.random() - 0.5) * 72;
        s.y = this._sampleSplashSurfaceY(focusPos.x + s.x, focusPos.z + s.z, baseFocusY);
      }
      const normAge = clamp(s.age / s.life, 0, 1);
      const scale = (0.3 + normAge * 1.45) * s.maxScale;
      this._dummy.position.set(focusPos.x + s.x, s.y, focusPos.z + s.z);
      this._dummy.rotation.set(0, 0, 0);
      this._dummy.scale.set(scale, 1, scale);
      this._dummy.updateMatrix();
      this._splashMesh.setMatrixAt(i, this._dummy.matrix);
    }
    this._splashMesh.instanceMatrix.needsUpdate = true;
  }

  _updateDynamicSceneLights(elapsed) {
    const duskRamp = smoothstep(17.6, 19.1, this.hour);
    const dawnOff = 1.0 - smoothstep(5.8, 7.1, this.hour);
    const timeDarkness = Math.max(duskRamp, dawnOff);
    const stormDarkness = clamp(this.weatherMix.stormFactor * 0.72, 0, 0.72);
    const active = clamp(Math.max(timeDarkness, stormDarkness), 0, 1);
    this.lightsActiveFactor = active;

    for (let i = 0; i < this._streetLamps.length; i++) {
      const lamp = this._streetLamps[i];
      if (lamp.light) {
        lamp.light.intensity = lamp.baseIntensity * (0.18 + 0.82 * active);
      }
      if (lamp.bulbMaterial && typeof lamp.bulbMaterial.emissiveIntensity === 'number') {
        lamp.bulbMaterial.emissiveIntensity = 0.25 + lamp.baseEmissive * active;
      }
    }

    for (let i = 0; i < this._windowMaterials.length; i++) {
      const w = this._windowMaterials[i];
      if (typeof w.material.emissiveIntensity === 'number') {
        w.material.emissiveIntensity = lerp(w.dayEmissive, w.nightEmissive, active);
      }
    }

    for (let i = 0; i < this._neonMaterials.length; i++) {
      const n = this._neonMaterials[i];
      const pulse = 0.9 + 0.1 * Math.sin(elapsed * n.pulseSpeed + n.phase);
      if (typeof n.material.emissiveIntensity === 'number') {
        n.material.emissiveIntensity = lerp(n.dayEmissive, n.nightEmissive, active) * pulse;
      }
    }

    for (let i = 0; i < this._vehicleLights.length; i++) {
      const v = this._vehicleLights[i];
      const isBraking = typeof v.brakingFn === 'function' ? v.brakingFn() : false;
      const headOn = active > 0.25;

      for (const hl of v.headlights) {
        hl.intensity = headOn ? v.baseHeadlightIntensity * smoothstep(0.2, 0.7, active) : 0;
      }
      for (const hm of v.headlightMeshes) {
        if (hm.material) {
          hm.material.emissiveIntensity = headOn ? 2.6 * active : 0.15;
        }
      }
      for (const bm of v.brakelights) {
        if (bm.material) {
          const tailGlow = active * 1.1;
          bm.material.emissiveIntensity = isBraking ? 3.2 : Math.max(0.2, tailGlow);
        }
      }
    }
  }

  update(dt, elapsed, focusPos = new THREE.Vector3(), camera = null) {
    const safeFocus = focusPos && Number.isFinite(focusPos.x) ? focusPos : new THREE.Vector3();

    if (!this.paused && dt > 0) {
      this.hour = (this.hour + dt * this.timeScale) % 24;
    }

    this.sharedUniforms.uTime.value = elapsed;

    const timeState = this._sampleTimeKeyframes(this.hour);
    this.nightFactor = timeState.nightFactor;

    this._updateCelestialArcs();
    this._updateWeatherMix(dt);
    this._updateLightning(dt, safeFocus);
    this._updatePrecipitation(dt, elapsed, safeFocus, camera);
    this._updateDynamicSceneLights(elapsed);

    const storm = this.weatherMix.stormFactor;
    const overcastTone = this._tmpColorA.set('#1f2636');
    const fogStormTone = this._tmpColorB.set('#222a3a');
    const lightningAdd = this._lightningFlash * 0.95;

    this._zenithCol.lerp(overcastTone, storm * 0.75);
    this._midCol.lerp(overcastTone, storm * 0.7);
    this._horizonCol.lerp(fogStormTone, storm * 0.75);
    this._fogCol.lerp(fogStormTone, storm * 0.78);

    if (lightningAdd > 0.01) {
      this._zenithCol.offsetHSL(0, -0.08 * lightningAdd, Math.min(0.42, lightningAdd * 0.34));
      this._midCol.offsetHSL(0, -0.08 * lightningAdd, Math.min(0.38, lightningAdd * 0.3));
      this._fogCol.offsetHSL(0, -0.06 * lightningAdd, Math.min(0.24, lightningAdd * 0.18));
    }

    if (this.atmosphere && typeof this.atmosphere.applyEnvironmentState === 'function') {
      this.atmosphere.applyEnvironmentState({
        sunDir: this._sunDir,
        moonDir: this._moonDir,
        keyDir: this._keyDir,
        zenithColor: this._zenithCol,
        midColor: this._midCol,
        horizonColor: this._horizonCol,
        sunGlowColor: this._sunGlowCol,
        oceanBounceColor: this._oceanCol,
        fogColor: this._fogCol,
        fogDensity: timeState.fogDensity * this.weatherMix.fogMult,
        sunColor: this._sunCol,
        sunIntensity:
          timeState.sunIntensity * this.weatherMix.sunIntensityMult * this._twilightShadowDim + lightningAdd * 2.2,
        hemiSkyColor: this._hemiSkyCol,
        hemiGroundColor: this._hemiGroundCol,
        hemiIntensity:
          timeState.hemiIntensity * lerp(1.0, 0.7, storm) + lightningAdd * 0.85,
        rimColor: this._rimCol,
        rimIntensity: timeState.rimIntensity,
        exposure: timeState.exposure,
        envIntensity: timeState.envIntensity * lerp(1.0, 0.68, storm),
        rayColor: this._rayCol,
        godRayMult: this.weatherMix.godRayMult,
        cloudCoverage: this.weatherMix.cloudCoverage,
        stormFactor: storm,
        nightFactor: this.nightFactor,
        lightningFlash: this._lightningFlash,
        windSpeed: this.weatherMix.windStrength,
      });
    }
  }

  dispose() {
    if (this._onKeyDown) {
      window.removeEventListener('keydown', this._onKeyDown);
    }
    window.removeEventListener('pointerdown', this._onPointerDown);
    this.thunderAudio.dispose();

    if (this._rainMesh) {
      this._rainMesh.geometry.dispose();
      this._rainMesh.material.dispose();
      this.scene.remove(this._rainMesh);
    }
    if (this._splashMesh) {
      this._splashMesh.geometry.dispose();
      this._splashMesh.material.dispose();
      this.scene.remove(this._splashMesh);
    }
    if (this._dustMesh) {
      this._dustMesh.geometry.dispose();
      this._dustMesh.material.dispose();
      this.scene.remove(this._dustMesh);
    }
    for (const bg of this._boltPool) {
      bg.traverse((m) => {
        if (m.geometry) m.geometry.dispose();
      });
    }
    this._boltPool.length = 0;
    this._boltMat.dispose();
    this.scene.remove(this._lightningGroup);
  }
}
