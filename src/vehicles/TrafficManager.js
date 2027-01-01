import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { instantiateCarAsset, loadCarAsset } from './CarAssetLoader.js';

const MIN_BUMPER_DIST = 9.0;
const SLOW_DIST = 17.5;
const DRY_LAND_MAX_X = 48.0;
const MAX_SKIDMARKS = 180;
const MAX_SMOKE_PUFFS = 72;
const MAX_DAMAGE_SPARKS = 36;

const RADIO_STATIONS = [
  { id: 'off', name: 'RADIO OFF', genre: 'SILENT', bpm: 0, accent: '#8e95a3' },
  { id: 'wave103', name: 'WAVE 103', genre: '80s SYNTHWAVE', bpm: 118, accent: '#ff4eb8' },
  { id: 'espantoso', name: 'RADIO ESPANTOSO', genre: 'LATIN POP', bpm: 112, accent: '#ffb347' },
  { id: 'wildstyle', name: 'WILDSTYLE 98.5', genre: 'HIP-HOP', bpm: 94, accent: '#3cf2ff' },
  { id: 'vcpr', name: 'VCPR 92.2', genre: 'TALK RADIO', bpm: 128, accent: '#d4b26a' },
];

const DEFAULT_FLEET_PAINTS = [
  '#d42b3c',
  '#1982c4',
  '#f4a261',
  '#e9eef2',
  '#2a9d8f',
  '#343a40',
  '#8338ec',
  '#e76f51',
];

const REGION_PARKING_SPOTS = [
  { x: -16.5, z: -38.0, yaw: 0.0 },         // Oceanfront Strip
  { x: -62.0, z: -14.0, yaw: Math.PI / 2 }, // City Center
  { x: -96.0, z: 98.0, yaw: 0.0 },          // Highway Plaza
  { x: -168.0, z: -148.0, yaw: 0.8 },       // Mountain Trailhead
  { x: -188.0, z: 72.0, yaw: -0.4 },        // Desert Outskirts
  { x: -12.0, z: 62.0, yaw: Math.PI },      // South Boardwalk
];

/**
 * Manages AI Traffic Fleet + Player Vehicle Enhancements:
 * - Real .glb car models with solid Cannon-es kinematic collision bodies (traffic + parked),
 *   intersection traffic-light obedience, active siren yielding, per-car independent
 *   brake/headlight states, and [F] hijack support
 * - Player Vehicle FX & Audio Suite (attaches automatically to VehiclePhysics & AircraftWatercraft):
 *   - Drift skidmarks & billowing tire smoke
 *   - Exhaust backfire flames, light flash & audio crack on decel/downshift
 *   - Collision damage sparks (suppressed during enter/exit/hijack), engine smoke & vehicle health
 *   - Car Horn ([H]) with pedestrian/traffic reaction
 *   - Vice City Radio Stations ([N] / [Z] — Synthwave, Latin Pop, Hip-Hop, Talk Radio)
 */
export class TrafficManager {
  constructor(scene, loops = [], { obstacles = [], boxObstacles = [], groundSampler = null, physicsWorld = null } = {}) {
    this.scene = scene;
    const rawLoops = loops && loops.length > 0 ? loops : this._buildDefaultMultiRegionLoops();
    this.loops = this._sanitizeLandLoops(rawLoops);
    this.obstacles = obstacles;
    this.boxObstacles = boxObstacles;
    this.groundSampler = groundSampler;
    this.physicsWorld = physicsWorld || (typeof window !== 'undefined' ? window.__physicsWorld : null);

    this.group = new THREE.Group();
    this.group.name = 'ViceTrafficCars';
    this.scene.add(this.group);

    this.vehicles = [];
    this.parkedVehicles = [];
    this.carAssets = [];
    this.carUrls = [];
    this.modelsLoaded = false;
    this._elapsed = 0;

    // Player Vehicle FX, Horn, Radio & Damage Subsystems
    this.radioIndex = 0;
    this._radioTimer = 0;
    this._radioStep = 0;
    this._radioToastTimer = 0;
    this._hornActive = false;
    this._hornOsc1 = null;
    this._hornOsc2 = null;
    this._hornGain = null;
    this._audioCtx = null;

    this._playerVehicleHealth = 100;
    this._prevCarVel = new THREE.Vector3();
    this._prevCarSpeed = 0;
    this._prevGear = 'N';
    this._wasDrivingForDamage = false;
    this._enterGraceTimer = 0;
    this._backfireTimer = 0;
    this._skidEmitAccum = 0;
    this._damageSmokeAccum = 0;

    this._skidMarks = [];
    this._skidCursor = 0;
    this._smokePuffs = [];
    this._activeSmokes = [];
    this._damageSparks = [];
    this._activeSparks = [];
    this._backfireFlames = null;
    this._backfireLight = null;
    this._radioHudEl = null;
    this._damageHudEl = null;

    this._tmpA = new THREE.Vector3();
    this._tmpB = new THREE.Vector3();
    this._tmpC = new THREE.Vector3();

    this._initPlayerVehicleFxPools();
    this._buildVehicleHud();
    this._bindVehicleInput();

    if (typeof window !== 'undefined') {
      window.__trafficManager = this;
    }
  }

  setPhysicsWorld(physicsWorld) {
    if (!physicsWorld) return;
    this.physicsWorld = physicsWorld;
    for (const car of this.vehicles) {
      if (!car.physicsBody) {
        this._attachTrafficPhysicsBody(car, car.root.position.x, car.root.position.y, car.root.position.z, car.yaw);
      }
    }
    for (const parked of this.parkedVehicles) {
      if (!parked.physicsBody) {
        this._attachTrafficPhysicsBody(parked, parked.root.position.x, parked.root.position.y, parked.root.position.z, parked.yaw);
      }
    }
  }

  _initPlayerVehicleFxPools() {
    this._skidGeo = new THREE.PlaneGeometry(0.26, 0.92);
    this._skidGeo.rotateX(-Math.PI * 0.5);
    this._skidMat = new THREE.MeshBasicMaterial({
      color: '#111216',
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    for (let i = 0; i < MAX_SKIDMARKS; i++) {
      const m = new THREE.Mesh(this._skidGeo, this._skidMat);
      m.visible = false;
      this.scene.add(m);
      this._skidMarks.push(m);
    }

    this._smokeGeo = new THREE.SphereGeometry(0.22, 6, 5);
    for (let i = 0; i < MAX_SMOKE_PUFFS; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: '#e2e6ec',
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this._smokeGeo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this._smokePuffs.push({
        mesh,
        mat,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        life: 0.9,
        baseScale: 0.55,
        grow: 2.2,
        startAlpha: 0.42,
        inUse: false,
      });
    }

    this._sparkGeo = new THREE.BoxGeometry(0.035, 0.035, 0.14);
    this._sparkMat = new THREE.MeshBasicMaterial({ color: '#ffcf54' });
    for (let i = 0; i < MAX_DAMAGE_SPARKS; i++) {
      const mesh = new THREE.Mesh(this._sparkGeo, this._sparkMat);
      mesh.visible = false;
      this.scene.add(mesh);
      this._damageSparks.push({ mesh, vx: 0, vy: 0, vz: 0, age: 0, life: 0.35, inUse: false });
    }

    this._flameGeo = new THREE.ConeGeometry(0.11, 0.42, 8);
    this._flameGeo.rotateX(Math.PI * 0.5);
    this._flameMat = new THREE.MeshBasicMaterial({
      color: '#ff8a24',
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const flameL = new THREE.Mesh(this._flameGeo, this._flameMat);
    const flameR = new THREE.Mesh(this._flameGeo, this._flameMat);
    flameL.visible = false;
    flameR.visible = false;
    this.scene.add(flameL, flameR);
    this._backfireFlames = [flameL, flameR];

    this._backfireLight = new THREE.PointLight('#ff7a20', 0, 8, 2);
    this.scene.add(this._backfireLight);
  }

  _buildVehicleHud() {
    if (typeof document === 'undefined') return;
    const radioEl = document.createElement('div');
    radioEl.id = 'vice-radio-banner';
    Object.assign(radioEl.style, {
      position: 'fixed',
      left: '50%',
      top: '22px',
      transform: 'translateX(-50%)',
      padding: '7px 18px',
      borderRadius: '999px',
      background: 'rgba(10, 12, 18, 0.86)',
      backdropFilter: 'blur(12px)',
      border: '1px solid rgba(255, 255, 255, 0.14)',
      color: '#ffffff',
      font: '700 11px/1.25 "Inter","Segoe UI",system-ui,sans-serif',
      letterSpacing: '0.1em',
      textTransform: 'uppercase',
      textAlign: 'center',
      pointerEvents: 'none',
      opacity: '0',
      transition: 'opacity 0.2s ease',
      zIndex: '42',
    });
    document.body.appendChild(radioEl);
    this._radioHudEl = radioEl;

    const dmgEl = document.createElement('div');
    dmgEl.id = 'vice-vehicle-health';
    Object.assign(dmgEl.style, {
      position: 'fixed',
      right: '20px',
      bottom: '132px',
      padding: '4px 10px',
      borderRadius: '6px',
      background: 'rgba(10, 12, 16, 0.65)',
      border: '1px solid rgba(255, 255, 255, 0.1)',
      color: '#e8edf5',
      font: '600 9.5px/1.3 "Inter","Segoe UI",system-ui,sans-serif',
      letterSpacing: '0.1em',
      textTransform: 'uppercase',
      pointerEvents: 'none',
      opacity: '0',
      zIndex: '32',
    });
    document.body.appendChild(dmgEl);
    this._damageHudEl = dmgEl;
  }

  _bindVehicleInput() {
    if (typeof window === 'undefined') return;
    this._onKeyDown = (e) => {
      if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
      if (window.__viceMenuLocked || window.__viceModalOpen) return;

      const vp = window.__vehiclePhysics;
      const ac = window.__aircraftSystem;
      const inCar = Boolean(vp && (vp.state === 'driving' || vp.state === 'entering'));
      const inCraft = Boolean(ac && (ac.isPiloting || ac.activeCraft));
      if (!inCar && !inCraft) return;

      if (e.code === 'KeyN' && !e.repeat) {
        this.cycleRadioStation(1);
      } else if (e.code === 'KeyZ' && !e.repeat) {
        this.cycleRadioStation(-1);
      } else if (e.code === 'KeyH') {
        if (!inCraft && !e.__boatHornHandled) {
          this._setHorn(true);
        }
      } else if (e.code === 'KeyR' && !e.repeat && vp?.state === 'driving') {
        this._playerVehicleHealth = 100;
      }
    };

    this._onKeyUp = (e) => {
      if (e.code === 'KeyH') {
        this._setHorn(false);
      }
    };

    this._onBlur = () => {
      this._setHorn(false);
    };

    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('blur', this._onBlur);
  }

  _getAudioContext() {
    if (typeof window === 'undefined') return null;
    if (!this._audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) {
        try {
          this._audioCtx = new Ctx();
        } catch {
          return null;
        }
      }
    }
    if (this._audioCtx?.state === 'suspended') {
      this._audioCtx.resume().catch(() => {});
    }
    return this._audioCtx;
  }

  _setHorn(active) {
    const next = Boolean(active);
    if (next === this._hornActive && (!next || this._hornGain)) return;
    this._hornActive = next;
    const ctx = this._getAudioContext();
    if (!ctx) return;
    if (this._hornActive && !this._hornGain) {
      const o1 = ctx.createOscillator();
      const o2 = ctx.createOscillator();
      const lp = ctx.createBiquadFilter();
      const g = ctx.createGain();
      o1.type = 'sawtooth';
      o2.type = 'sawtooth';
      o1.frequency.value = 415;
      o2.frequency.value = 523.25;
      lp.type = 'lowpass';
      lp.frequency.value = 1350;
      g.gain.value = 0;
      o1.connect(lp);
      o2.connect(lp);
      lp.connect(g).connect(ctx.destination);
      o1.start();
      o2.start();
      this._hornOsc1 = o1;
      this._hornOsc2 = o2;
      this._hornGain = g;
    }
    if (this._hornGain) {
      this._hornGain.gain.setTargetAtTime(this._hornActive ? 0.085 : 0.0, ctx.currentTime, 0.025);
    }
  }

  cycleRadioStation(dir = 1) {
    this.radioIndex = (this.radioIndex + dir + RADIO_STATIONS.length) % RADIO_STATIONS.length;
    this._radioStep = 0;
    this._radioTimer = 0;
    const st = RADIO_STATIONS[this.radioIndex];
    if (this._radioHudEl) {
      this._radioHudEl.innerHTML = `<span style="color:${st.accent};">${st.name}</span> · ${st.genre} <span style="opacity:0.6;">[N/Z]</span>`;
      this._radioHudEl.style.borderColor = st.accent;
      this._radioHudEl.style.opacity = '1';
      this._radioToastTimer = 2.8;
    }
    return st;
  }

  _tickRadioAudio(dt, inVehicle) {
    if (!inVehicle || this.radioIndex === 0) return;
    const st = RADIO_STATIONS[this.radioIndex];
    if (!st || st.bpm <= 0) return;
    const ctx = this._getAudioContext();
    if (!ctx || ctx.state !== 'running') return;

    const stepDur = 60 / st.bpm / 2;
    this._radioTimer += dt;
    if (this._radioTimer < stepDur) return;
    this._radioTimer -= stepDur;

    const step = this._radioStep++ % 16;
    const now = ctx.currentTime;

    const playNote = (freq, type, dur, vol, slideTo = null) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, now + dur);
      g.gain.setValueAtTime(vol, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + dur);
      osc.connect(g).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + dur + 0.01);
    };

    if (st.id === 'wave103') {
      const bass = [110, 110, 130.8, 110, 146.8, 146.8, 164.8, 130.8];
      playNote(bass[step % bass.length], 'sawtooth', 0.16, 0.038);
      if (step % 4 === 0) playNote(110, 'sine', 0.12, 0.06, 42);
      if (step % 4 === 2) playNote(440, 'triangle', 0.08, 0.025, 220);
      if (step % 2 === 1) playNote(659.25 * (step % 3 === 0 ? 1.2 : 1), 'square', 0.1, 0.014);
    } else if (st.id === 'espantoso') {
      const clave = [1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 0, 0];
      const montuno = [261.6, 329.6, 392.0, 440.0, 392.0, 329.6, 293.7, 349.2];
      if (clave[step]) playNote(880, 'triangle', 0.045, 0.032);
      if (step % 2 === 0) playNote(montuno[(step / 2) % montuno.length], 'triangle', 0.18, 0.028);
      if (step % 4 === 0) playNote(130.8, 'sine', 0.16, 0.045);
    } else if (st.id === 'wildstyle') {
      if (step === 0 || step === 6 || step === 10) playNote(95, 'sine', 0.18, 0.075, 36);
      if (step === 4 || step === 12) playNote(210, 'triangle', 0.09, 0.045, 110);
      if (step % 4 === 0) playNote(587.3, 'sawtooth', 0.09, 0.018);
    } else if (st.id === 'vcpr') {
      if (step % 3 !== 2) {
        const formant = 175 + ((step * 47) % 140);
        playNote(formant, 'sawtooth', 0.11, 0.022, formant * 0.88);
      }
    }
  }

  _playBackfirePop() {
    const ctx = this._getAudioContext();
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const len = Math.floor(ctx.sampleRate * 0.08);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.2));
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 950;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    src.connect(lp).connect(g).connect(ctx.destination);
    src.start(now);
  }

  _playCrashImpactSound(strength = 1) {
    const ctx = this._getAudioContext();
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.18);
    g.gain.setValueAtTime(Math.min(0.32, 0.14 * strength), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.21);
  }

  _emitSmokePuff(x, y, z, colorHex = '#e2e6ec', startAlpha = 0.42, grow = 2.2) {
    const slot = this._smokePuffs.find((p) => !p.inUse) || this._smokePuffs[0];
    if (!slot) return;
    if (!slot.inUse) {
      slot.inUse = true;
      this._activeSmokes.push(slot);
    }
    slot.mesh.position.set(x, y, z);
    slot.mat.color.set(colorHex);
    slot.mat.opacity = startAlpha;
    slot.startAlpha = startAlpha;
    slot.baseScale = 0.48 + Math.random() * 0.28;
    slot.grow = grow;
    slot.mesh.scale.setScalar(slot.baseScale);
    slot.mesh.visible = true;
    slot.vx = (Math.random() - 0.5) * 1.1;
    slot.vy = 0.9 + Math.random() * 0.9;
    slot.vz = (Math.random() - 0.5) * 1.1;
    slot.age = 0;
    slot.life = 0.75 + Math.random() * 0.35;
  }

  _emitSkidmark(x, y, z, yaw) {
    const mark = this._skidMarks[this._skidCursor];
    this._skidCursor = (this._skidCursor + 1) % this._skidMarks.length;
    if (!mark) return;
    mark.position.set(x, y + 0.025, z);
    mark.rotation.set(0, yaw, 0);
    mark.visible = true;
  }

  _emitCollisionSparks(origin, count = 10) {
    for (let i = 0; i < count; i++) {
      const slot = this._damageSparks.find((s) => !s.inUse) || this._damageSparks[0];
      if (!slot) break;
      if (!slot.inUse) {
        slot.inUse = true;
        this._activeSparks.push(slot);
      }
      slot.mesh.position.copy(origin);
      slot.mesh.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      slot.mesh.visible = true;
      slot.vx = (Math.random() - 0.5) * 9.0;
      slot.vy = 2.5 + Math.random() * 4.5;
      slot.vz = (Math.random() - 0.5) * 9.0;
      slot.age = 0;
      slot.life = 0.28 + Math.random() * 0.14;
    }
  }

  _updatePlayerVehicleFx(dt) {
    const vp = typeof window !== 'undefined' ? window.__vehiclePhysics : null;
    const ac = typeof window !== 'undefined' ? window.__aircraftSystem : null;
    const drivingCar = Boolean(vp && vp.ready && (vp.state === 'driving' || vp.state === 'entering'));
    const pilotingCraft = Boolean(ac && (ac.isPiloting || ac.activeCraft));

    if (this._radioToastTimer > 0) {
      this._radioToastTimer -= dt;
      if (this._radioToastTimer <= 0 && this._radioHudEl) {
        this._radioHudEl.style.opacity = '0';
      }
    }

    if (this._enterGraceTimer > 0) {
      this._enterGraceTimer = Math.max(0, this._enterGraceTimer - dt);
    }

    if (!drivingCar && !pilotingCraft && this._hornActive) {
      this._setHorn(false);
    }

    this._tickRadioAudio(dt, drivingCar || pilotingCraft);

    for (let i = this._activeSmokes.length - 1; i >= 0; i--) {
      const s = this._activeSmokes[i];
      s.age += dt;
      if (s.age >= s.life) {
        s.mesh.visible = false;
        s.inUse = false;
        this._activeSmokes.splice(i, 1);
        continue;
      }
      const t = s.age / s.life;
      s.mesh.position.x += s.vx * dt;
      s.mesh.position.y += s.vy * dt;
      s.mesh.position.z += s.vz * dt;
      s.mesh.scale.setScalar(s.baseScale + t * s.grow);
      s.mat.opacity = s.startAlpha * (1 - t);
    }

    for (let i = this._activeSparks.length - 1; i >= 0; i--) {
      const sp = this._activeSparks[i];
      sp.age += dt;
      if (sp.age >= sp.life) {
        sp.mesh.visible = false;
        sp.inUse = false;
        this._activeSparks.splice(i, 1);
        continue;
      }
      sp.vy -= 16 * dt;
      sp.mesh.position.x += sp.vx * dt;
      sp.mesh.position.y += sp.vy * dt;
      sp.mesh.position.z += sp.vz * dt;
    }

    if (this._backfireTimer > 0) {
      this._backfireTimer -= dt;
      if (this._backfireTimer <= 0) {
        this._backfireFlames[0].visible = false;
        this._backfireFlames[1].visible = false;
        this._backfireLight.intensity = 0;
      }
    }

    if (this._damageHudEl) {
      if (drivingCar) {
        const hp = Math.round(this._playerVehicleHealth);
        this._damageHudEl.textContent = `CHASSIS ${hp}% · [H] HORN · [N/Z] RADIO`;
        this._damageHudEl.style.color = hp < 35 ? '#ff5a66' : hp < 65 ? '#ffd06b' : '#e8edf5';
        this._damageHudEl.style.opacity = '1';
      } else {
        this._damageHudEl.style.opacity = '0';
      }
    }

    if (!vp?.ready || !vp.chassisBody) return;

    const vel = vp.chassisBody.velocity;
    const curVel = this._tmpA.set(vel.x, vel.y, vel.z);

    // Suppress false crash sparks & velocity spikes during enter / exit / hijack transitions
    if (vp.state !== 'driving') {
      this._wasDrivingForDamage = false;
      this._prevCarVel.copy(curVel);
      this._prevCarSpeed = Math.hypot(vel.x, vel.z);
      if (vp.state === 'entering') {
        this._enterGraceTimer = 0.65;
      }
    } else {
      const justEnteredCar = !this._wasDrivingForDamage;
      this._wasDrivingForDamage = true;
      if (justEnteredCar) {
        this._enterGraceTimer = 0.65;
        this._prevCarVel.copy(curVel);
        this._prevCarSpeed = Math.hypot(vel.x, vel.z);
      } else {
        const dv = curVel.distanceTo(this._prevCarVel);
        this._prevCarVel.copy(curVel);

        if (dv > 7.2 && this._enterGraceTimer <= 0 && (vp._enterExitCooldown ?? 0) <= 0) {
          const dmg = Math.min(35, (dv - 6.2) * 2.4);
          this._playerVehicleHealth = Math.max(10, this._playerVehicleHealth - dmg);
          const carPos = vp.getPosition(this._tmpB);
          this._emitCollisionSparks(this._tmpC.set(carPos.x, carPos.y + 0.55, carPos.z), 12);
          this._playCrashImpactSound(Math.min(2, dv / 10));
        }
      }
    }

    if (this._playerVehicleHealth < 60 && vp.state === 'driving') {
      this._damageSmokeAccum += dt;
      const rate = this._playerVehicleHealth < 30 ? 0.06 : 0.14;
      if (this._damageSmokeAccum >= rate) {
        this._damageSmokeAccum = 0;
        const hoodWorld = this._tmpB.set(0, 0.72, -1.65);
        vp.root.localToWorld(hoodWorld);
        const col = this._playerVehicleHealth < 30 ? '#2b2d33' : '#9aa0a8';
        this._emitSmokePuff(hoodWorld.x, hoodWorld.y, hoodWorld.z, col, 0.55, 2.5);
      }
    }

    if (vp.state !== 'driving') return;

    const fwd = vp.getForward(this._tmpB);
    const right = this._tmpC.set(fwd.z, 0, -fwd.x).normalize();
    const speedMag = Math.hypot(vel.x, vel.z);
    const lateralSpeed = Math.abs(vel.x * right.x + vel.z * right.z);

    if (speedMag > 4.5 && (lateralSpeed > 2.8 || vp.isBraking)) {
      this._skidEmitAccum += dt;
      if (this._skidEmitAccum >= 0.032) {
        this._skidEmitAccum = 0;
        const yaw = vp.getYaw();
        for (const sx of [-0.82, 0.82]) {
          const tirePos = new THREE.Vector3(sx, 0.0, 1.48);
          vp.root.localToWorld(tirePos);
          const gy = this._sampleGround(tirePos.x, tirePos.z);
          this._emitSkidmark(tirePos.x, gy, tirePos.z, yaw);
          this._emitSmokePuff(tirePos.x, gy + 0.18, tirePos.z, '#e8ecf2', 0.36, 1.8);
        }
      }
    }

    const gearChangedDown =
      this._prevGear !== vp.gear &&
      Number(vp.gear) > 0 &&
      Number(this._prevGear) > Number(vp.gear);
    const decelPop = this._prevCarSpeed - speedMag > 2.6 && speedMag > 14.0;
    if ((gearChangedDown || decelPop) && this._backfireTimer <= 0 && this._enterGraceTimer <= 0) {
      this._backfireTimer = 0.13;
      this._playBackfirePop();
    }
    this._prevCarSpeed = speedMag;
    this._prevGear = vp.gear;

    if (this._backfireTimer > 0) {
      const carQuat = vp.root.quaternion;
      const exOffsets = [-0.46, 0.46];
      for (let k = 0; k < 2; k++) {
        const p = new THREE.Vector3(exOffsets[k], 0.3, 2.22);
        vp.root.localToWorld(p);
        this._backfireFlames[k].position.copy(p);
        this._backfireFlames[k].quaternion.copy(carQuat);
        this._backfireFlames[k].scale.set(1, 1, 0.8 + Math.random() * 0.7);
        this._backfireFlames[k].visible = true;
      }
      this._backfireLight.position.copy(this._backfireFlames[0].position);
      this._backfireLight.intensity = 10;
    }
  }

  _buildDefaultMultiRegionLoops() {
    return [
      [
        { x: -4.2, z: -135 },
        { x: -4.2, z: 135 },
        { x: 4.2, z: 135 },
        { x: 4.2, z: -135 },
      ],
      [
        { x: -125, z: -125 },
        { x: -48, z: -125 },
        { x: -48, z: 125 },
        { x: -125, z: 125 },
      ],
      [
        { x: -215, z: -180 },
        { x: -145, z: -180 },
        { x: -145, z: 160 },
        { x: -215, z: 160 },
      ],
    ];
  }

  _sanitizeLandLoops(loops) {
    return loops.map((loop) =>
      loop.map((wp) => ({
        ...wp,
        x: Math.min(DRY_LAND_MAX_X, wp.x),
      }))
    );
  }

  _sampleGround(x, z) {
    if (this.groundSampler) {
      const y = this.groundSampler(x, z);
      if (Number.isFinite(y)) return Math.max(0, y);
    }
    if (x >= -205 && x <= -159 && z >= -24 && z <= 24) return 0.16;
    if (x >= -125 && x <= -99 && z >= -116 && z <= -92) return 0.44;
    if (x >= 12 && x <= 56 && z >= -264 && z <= -132) return 0.28;
    return 0.0;
  }

  _attachTrafficPhysicsBody(car, x, y, z, yaw) {
    const pw = this.physicsWorld || (typeof window !== 'undefined' ? window.__physicsWorld : null);
    if (!pw || car.physicsBody) return;
    const body = new CANNON.Body({
      mass: 0,
      type: CANNON.Body.KINEMATIC,
      collisionFilterGroup: 1,
      collisionFilterMask: 1,
    });
    body.addShape(new CANNON.Box(new CANNON.Vec3(0.95, 0.55, 2.15)), new CANNON.Vec3(0, 0.65, 0));
    body.position.set(x, y, z);
    body.quaternion.setFromEuler(0, yaw, 0);
    pw.addBody(body);
    car.physicsBody = body;
  }

  _resolveBuildingAndCarCollisions(car, idx) {
    const pos = car.root.position;
    let nx = Math.min(DRY_LAND_MAX_X, pos.x);
    let nz = pos.z;
    const pad = 1.65;

    for (let i = 0; i < this.boxObstacles.length; i++) {
      const b = this.boxObstacles[i];
      if (!b) continue;
      const minX = b.minX - pad;
      const maxX = b.maxX + pad;
      const minZ = b.minZ - pad;
      const maxZ = b.maxZ + pad;
      if (nx > minX && nx < maxX && nz > minZ && nz < maxZ) {
        const dLeft = nx - minX;
        const dRight = maxX - nx;
        const dTop = nz - minZ;
        const dBot = maxZ - nz;
        const minPen = Math.min(dLeft, dRight, dTop, dBot);
        if (minPen === dLeft) nx = minX;
        else if (minPen === dRight) nx = maxX;
        else if (minPen === dTop) nz = minZ;
        else nz = maxZ;
        car.speed *= 0.65;
      }
    }

    for (let i = 0; i < this.obstacles.length; i++) {
      const o = this.obstacles[i];
      if (!o) continue;
      const minR = (o.radius || 0.7) + 1.3;
      const dx = nx - o.x;
      const dz = nz - o.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < minR * minR && d2 > 0.0001) {
        const d = Math.sqrt(d2);
        const push = (minR - d) / d;
        nx += dx * push;
        nz += dz * push;
      }
    }

    for (let p = 0; p < this.parkedVehicles.length; p++) {
      const parked = this.parkedVehicles[p];
      if (!parked?.root) continue;
      const px = nx - parked.root.position.x;
      const pz = nz - parked.root.position.z;
      const d2 = px * px + pz * pz;
      if (d2 < 17.64 && d2 > 0.001) {
        const d = Math.sqrt(d2);
        const push = 4.2 - d;
        nx += (px / d) * push;
        nz += (pz / d) * push;
      }
    }

    for (let j = idx + 1; j < this.vehicles.length; j++) {
      const other = this.vehicles[j];
      const ox = nx - other.root.position.x;
      const oz = nz - other.root.position.z;
      const d2 = ox * ox + oz * oz;
      if (d2 < 14.5 && d2 > 0.001) {
        const d = Math.sqrt(d2);
        const push = (3.8 - d) * 0.5;
        nx += (ox / d) * push;
        nz += (oz / d) * push;
        other.root.position.x -= (ox / d) * push;
        other.root.position.z -= (oz / d) * push;
      }
    }

    pos.x = Math.min(DRY_LAND_MAX_X, nx);
    pos.z = nz;
  }

  async loadModels(urls) {
    this.carUrls = Array.isArray(urls) ? urls.filter(Boolean) : [];
    const results = await Promise.allSettled(this.carUrls.map((url) => loadCarAsset(url)));
    this.carAssets = results
      .filter((r) => r.status === 'fulfilled' && r.value)
      .map((r) => r.value);
    this.modelsLoaded = this.carAssets.length > 0;
    if (this.modelsLoaded) {
      const fleetCount = Math.max(10, this.carAssets.length * 2);
      this._spawnTraffic(fleetCount);
      this._spawnParkedFleet();
    }
    return this.carAssets.length;
  }

  _buildCarMesh(index) {
    const asset = this.carAssets[index % this.carAssets.length];
    const paint = DEFAULT_FLEET_PAINTS[index % DEFAULT_FLEET_PAINTS.length];
    return instantiateCarAsset(asset, 4.4, { paintColor: paint });
  }

  _spawnTraffic(count) {
    if (!this.loops.length || !this.carAssets.length) return;
    const perLoopCounts = new Array(this.loops.length).fill(0);
    const totalPerLoop = this.loops.map((_, idx) =>
      Math.max(1, Math.floor(count / this.loops.length) + (idx < count % this.loops.length ? 1 : 0))
    );

    for (let i = 0; i < count; i++) {
      const loopIdx = i % this.loops.length;
      const loop = this.loops[loopIdx];
      const slot = perLoopCounts[loopIdx]++;
      const slotsInLoop = totalPerLoop[loopIdx];

      const frac = slot / slotsInLoop;
      const segFloat = frac * loop.length;
      const wpIdx = Math.floor(segFloat) % loop.length;
      const nextWp = (wpIdx + 1) % loop.length;
      const tOffset = segFloat - Math.floor(segFloat);

      const p0 = loop[wpIdx];
      const p1 = loop[nextWp];
      const x = Math.min(DRY_LAND_MAX_X, p0.x + (p1.x - p0.x) * tOffset);
      const z = p0.z + (p1.z - p0.z) * tOffset;
      const yaw = Math.atan2(p1.x - p0.x, p1.z - p0.z);
      const y = this._sampleGround(x, z);

      const built = this._buildCarMesh(i);
      built.root.position.set(x, y, z);
      built.root.rotation.y = yaw;
      built.setLights?.({ headlightsOn: true, braking: false });
      this.group.add(built.root);

      const entry = {
        ...built,
        loop,
        wpIndex: nextWp,
        yaw,
        cruiseSpeed: 12.2 + (i % 4) * 1.3,
        speed: 9.5,
        prevSpeed: 9.5,
        waitTime: 0,
        creepTimer: 0,
        bouncePhase: i * 1.37,
        isTraffic: true,
        physicsBody: null,
      };
      this._attachTrafficPhysicsBody(entry, x, y, z, yaw);
      this.vehicles.push(entry);
    }
  }

  _spawnParkedFleet() {
    if (!this.carAssets.length) return;
    for (let i = 0; i < REGION_PARKING_SPOTS.length; i++) {
      const spot = REGION_PARKING_SPOTS[i];
      const y = this._sampleGround(spot.x, spot.z);
      const built = this._buildCarMesh(i + 1);
      built.root.position.set(spot.x, y, spot.z);
      built.root.rotation.y = spot.yaw;
      built.setLights?.({ headlightsOn: false, braking: false });
      this.group.add(built.root);

      const entry = {
        ...built,
        yaw: spot.yaw,
        speed: 0,
        isTraffic: false,
        physicsBody: null,
      };
      this._attachTrafficPhysicsBody(entry, spot.x, y, spot.z, spot.yaw);
      this.parkedVehicles.push(entry);
    }
  }

  findNearestHijackable(pos, maxDist = 4.6) {
    if (!pos) return null;
    let best = null;
    let bestD2 = maxDist * maxDist;

    const scan = (list) => {
      for (let i = 0; i < list.length; i++) {
        const car = list[i];
        if (!car?.root?.visible) continue;
        const cp = car.root.position;
        const dx = cp.x - pos.x;
        const dz = cp.z - pos.z;
        const dy = Math.abs(cp.y - pos.y);
        const d2 = dx * dx + dz * dz;
        if (dy < 3.2 && d2 < bestD2) {
          bestD2 = d2;
          best = car;
        }
      }
    };
    scan(this.parkedVehicles);
    scan(this.vehicles);
    return best;
  }

  peekHijackInfo(car) {
    if (!car) return null;
    return {
      url: car.url,
      position: car.root.position.clone(),
      yaw: car.yaw ?? car.root.rotation.y,
    };
  }

  consumeVehicleForHijack(car) {
    if (!car) return null;
    const info = this.peekHijackInfo(car);
    const pw = this.physicsWorld || (typeof window !== 'undefined' ? window.__physicsWorld : null);
    if (car.physicsBody && pw) {
      pw.removeBody(car.physicsBody);
      car.physicsBody = null;
    }
    this.group.remove(car.root);
    car.dispose?.();
    this.vehicles = this.vehicles.filter((v) => v !== car);
    this.parkedVehicles = this.parkedVehicles.filter((v) => v !== car);
    this._playerVehicleHealth = 100;
    this._enterGraceTimer = 0.75;
    this._wasDrivingForDamage = false;
    return info;
  }

  update(
    dt,
    {
      crosswalkGreen = false,
      playerCarPos = null,
      playerPos = null,
      obstacles = null,
      boxObstacles = null,
      groundSampler = null,
      physicsWorld = null,
    } = {}
  ) {
    if (obstacles) this.obstacles = obstacles;
    if (boxObstacles) this.boxObstacles = boxObstacles;
    if (groundSampler) this.groundSampler = groundSampler;
    if (physicsWorld && physicsWorld !== this.physicsWorld) {
      this.setPhysicsWorld(physicsWorld);
    }

    const safeDt = Math.min(Math.max(dt || 0.016, 0.001), 0.05);
    this._elapsed += safeDt;

    this._updatePlayerVehicleFx(safeDt);

    for (let i = 0; i < this.parkedVehicles.length; i++) {
      const parked = this.parkedVehicles[i];
      if (!parked.physicsBody) {
        this._attachTrafficPhysicsBody(
          parked,
          parked.root.position.x,
          parked.root.position.y,
          parked.root.position.z,
          parked.yaw
        );
      }
    }

    const ps = typeof window !== 'undefined' ? window.__policeSystem : null;
    const policeCruisers = ps?.stars > 0 ? (ps.cruisers || []) : [];

    for (let i = 0; i < this.vehicles.length; i++) {
      const car = this.vehicles[i];
      if (!car.physicsBody) {
        this._attachTrafficPhysicsBody(car, car.root.position.x, car.root.position.y, car.root.position.z, car.yaw);
      }

      const target = car.loop[car.wpIndex];
      const dx = target.x - car.root.position.x;
      const dz = target.z - car.root.position.z;
      const dist = Math.hypot(dx, dz);

      if (dist < 4.5) {
        car.wpIndex = (car.wpIndex + 1) % car.loop.length;
      }

      let desiredYaw = Math.atan2(dx, dz);

      const lookX = Math.sin(car.yaw);
      const lookZ = Math.cos(car.yaw);
      for (let p = 0; p < this.parkedVehicles.length; p++) {
        const pk = this.parkedVehicles[p];
        if (!pk?.root) continue;
        const ox = pk.root.position.x - car.root.position.x;
        const oz = pk.root.position.z - car.root.position.z;
        const fwdDot = ox * lookX + oz * lookZ;
        if (fwdDot > 0.5 && fwdDot < 15.0) {
          const sideOffset = ox * lookZ - oz * lookX;
          if (Math.abs(sideOffset) < 3.8) {
            desiredYaw += (sideOffset >= 0 ? -0.45 : 0.45);
          }
        }
      }

      let yieldingToSiren = false;
      for (let s = 0; s < policeCruisers.length; s++) {
        const pol = policeCruisers[s];
        if (!pol?.root) continue;
        const d2 = (pol.root.position.x - car.root.position.x) ** 2 + (pol.root.position.z - car.root.position.z) ** 2;
        if (d2 < 24 * 24) {
          yieldingToSiren = true;
          desiredYaw -= 0.35;
          break;
        }
      }
      if (!yieldingToSiren && this._hornActive && playerCarPos) {
        const hd2 = (playerCarPos.x - car.root.position.x) ** 2 + (playerCarPos.z - car.root.position.z) ** 2;
        if (hd2 < 20 * 20) {
          yieldingToSiren = true;
          desiredYaw -= 0.32;
        }
      }

      let diff = desiredYaw - car.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      car.yaw += diff * Math.min(1, safeDt * 5.2);

      const fwdX = Math.sin(car.yaw);
      const fwdZ = Math.cos(car.yaw);

      let targetSpeed = yieldingToSiren ? 2.5 : car.cruiseSpeed;
      let emergencyStop = false;
      let blockedByPlayer = false;

      if (car.creepTimer > 0) {
        car.creepTimer = Math.max(0, car.creepTimer - safeDt);
      }

      if (crosswalkGreen && Math.abs(car.root.position.x) < 9.5) {
        for (const cz of [-56, 0, 56]) {
          const toCross = (cz - car.root.position.z) * fwdZ;
          if (toCross > 3.2 && toCross < 13.5) {
            targetSpeed = 0;
            if (playerPos && Math.abs(playerPos.z - cz) < 7 && Math.abs(playerPos.x) < 13) {
              blockedByPlayer = true;
            }
          }
        }
      }

      const checkObstacle = (obsPos, minDist, slowStart, obsSpeed = 0, isAI = false, other = null, otherIndex = -1) => {
        if (!obsPos) return;
        const ox = obsPos.x - car.root.position.x;
        const oz = obsPos.z - car.root.position.z;
        const fwdDot = ox * fwdX + oz * fwdZ;
        if (fwdDot <= 0.25) return;

        const sideDist = Math.abs(ox * fwdZ - oz * fwdX);
        const radial = Math.hypot(ox, oz);

        if (isAI && other) {
          const otherFwdX = Math.sin(other.yaw);
          const otherFwdZ = Math.cos(other.yaw);
          const headingDot = fwdX * otherFwdX + fwdZ * otherFwdZ;
          const isCrossing = headingDot < 0.45;

          if (isCrossing) {
            if (car.creepTimer > 0) return;
            const otherSeesMe = (-ox * otherFwdX - oz * otherFwdZ) > 0.25;
            if (otherSeesMe && (otherIndex > i || other.speed < car.speed - 1.2)) {
              return;
            }
          } else if (car.creepTimer > 0 && radial > 5.8) {
            return;
          }
        }

        const inCorridor = fwdDot < slowStart && sideDist < 2.55;
        const cornerClose = radial < minDist * 0.85 && sideDist < 3.4;
        if (!inCorridor && !cornerClose) return;

        const effectiveDist = Math.min(fwdDot, radial);
        if (effectiveDist <= minDist) {
          targetSpeed = 0;
          if (!isAI) blockedByPlayer = true;
          if (effectiveDist < minDist * 0.68) {
            emergencyStop = true;
          }
        } else {
          const ratio = (effectiveDist - minDist) / Math.max(0.1, slowStart - minDist);
          const matchSpeed = obsSpeed > 1.5 ? Math.max(obsSpeed * 0.96, 3.0) : 0;
          targetSpeed = Math.min(targetSpeed, matchSpeed + (car.cruiseSpeed - matchSpeed) * ratio);
          if (!isAI && ratio < 0.35) blockedByPlayer = true;
        }
      };

      checkObstacle(playerCarPos, 9.5, 18.0, 0, false);
      checkObstacle(playerPos, 6.5, 12.0, 0, false);

      for (let j = 0; j < this.vehicles.length; j++) {
        if (i === j) continue;
        const other = this.vehicles[j];
        checkObstacle(other.root.position, MIN_BUMPER_DIST, SLOW_DIST, other.speed, true, other, j);
      }
      for (let j = 0; j < this.parkedVehicles.length; j++) {
        checkObstacle(this.parkedVehicles[j].root.position, MIN_BUMPER_DIST * 0.85, SLOW_DIST * 0.85, 0, true, null, -1);
      }

      if (car.speed < 0.85 && targetSpeed < 1.0 && !blockedByPlayer && !crosswalkGreen && !yieldingToSiren) {
        car.waitTime += safeDt;
        if (car.waitTime > 1.8) {
          car.waitTime = 0;
          car.creepTimer = 1.6;
          targetSpeed = Math.min(car.cruiseSpeed, 7.2);
          emergencyStop = false;
        }
      } else {
        car.waitTime = Math.max(0, car.waitTime - safeDt * 2.0);
      }

      car.prevSpeed = car.speed;
      const accelRate = emergencyStop ? 15.0 : targetSpeed < car.speed ? 7.2 : 3.6;
      car.speed = THREE.MathUtils.lerp(car.speed, targetSpeed, 1 - Math.exp(-accelRate * safeDt));
      if (emergencyStop && car.speed < 0.8) car.speed = 0;

      car.root.position.x += fwdX * car.speed * safeDt;
      car.root.position.z += fwdZ * car.speed * safeDt;
      this._resolveBuildingAndCarCollisions(car, i);

      const targetY = this._sampleGround(car.root.position.x, car.root.position.z);
      car.root.position.y = THREE.MathUtils.lerp(car.root.position.y, targetY, Math.min(1, safeDt * 18));
      car.root.rotation.y = car.yaw;

      if (car.physicsBody) {
        car.physicsBody.position.set(car.root.position.x, car.root.position.y, car.root.position.z);
        car.physicsBody.quaternion.setFromEuler(0, car.yaw, 0);
        car.physicsBody.velocity.set(fwdX * car.speed, 0, fwdZ * car.speed);
      }

      const isBraking = car.speed < car.prevSpeed - 0.04 || targetSpeed < 1.0;
      if (car.bodyBounceGroup) {
        const bounce = Math.sin(this._elapsed * 7.5 + car.bouncePhase) * Math.min(0.025, car.speed * 0.0018);
        car.bodyBounceGroup.position.y = bounce;
        car.bodyBounceGroup.rotation.x = THREE.MathUtils.lerp(
          car.bodyBounceGroup.rotation.x,
          isBraking ? 0.022 : -0.008 * Math.min(1, car.speed / 12),
          Math.min(1, safeDt * 8)
        );
      }

      car.setLights?.({ headlightsOn: true, braking: isBraking });

      const spin = (car.speed * safeDt) / 0.34;
      for (const w of car.wheels) {
        w.rotation.x += spin;
      }
    }
  }

  dispose() {
    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', this._onKeyDown);
      window.removeEventListener('keyup', this._onKeyUp);
      window.removeEventListener('blur', this._onBlur);
      if (window.__trafficManager === this) window.__trafficManager = null;
    }
    this._hornOsc1?.stop?.();
    this._hornOsc2?.stop?.();
    if (this._audioCtx && this._audioCtx.state !== 'closed') {
      this._audioCtx.close().catch(() => {});
      this._audioCtx = null;
    }
    this._radioHudEl?.remove();
    this._damageHudEl?.remove();

    for (const m of this._skidMarks) this.scene.remove(m);
    for (const s of this._smokePuffs) {
      this.scene.remove(s.mesh);
      s.mat.dispose();
    }
    for (const sp of this._damageSparks) this.scene.remove(sp.mesh);
    if (this._backfireFlames) {
      for (const f of this._backfireFlames) this.scene.remove(f);
    }
    this.scene.remove(this._backfireLight);

    this._skidGeo.dispose();
    this._skidMat.dispose();
    this._smokeGeo.dispose();
    this._sparkGeo.dispose();
    this._sparkMat.dispose();
    this._flameGeo.dispose();
    this._flameMat.dispose();

    const pw = this.physicsWorld || (typeof window !== 'undefined' ? window.__physicsWorld : null);
    for (const v of this.vehicles) {
      if (v.physicsBody && pw) pw.removeBody(v.physicsBody);
      v.dispose?.();
    }
    for (const p of this.parkedVehicles) {
      if (p.physicsBody && pw) pw.removeBody(p.physicsBody);
      p.dispose?.();
    }
    this.vehicles = [];
    this.parkedVehicles = [];
    this.scene.remove(this.group);
  }
}
