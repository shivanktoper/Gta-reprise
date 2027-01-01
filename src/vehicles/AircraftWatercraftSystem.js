import * as THREE from 'three';
import { WORLD } from '../world/WorldLayout.js';
import {
  buildSemanticBoneMap,
  captureRigRestPose,
  restoreRigPose,
} from '../characters/AutoRigLoader.js';

const HELI_SPAWNS = [
  { id: 'heli_downtown', label: 'Downtown Helipad', x: -112, y: 0.44, z: -104, yaw: 0.4, paint: '#1d2b3a', accent: '#3cf2ff' },
  { id: 'heli_harbor', label: 'Vice Harbor Helipad', x: 96, y: 0.42, z: -192, yaw: -1.1, paint: '#2b1b3d', accent: '#ff4eb8' },
  { id: 'heli_airstrip', label: 'Desert Airstrip', x: -198, y: 0.05, z: 142, yaw: 0.85, paint: '#2d382c', accent: '#ffd86b' },
];

const BOAT_SPAWNS = [
  { id: 'boat_marina_a', label: 'Vice Harbor Slip A', x: 94, y: 0.0, z: -172, yaw: -Math.PI * 0.5, hull: '#f4f6fa', stripe: '#ff3b7f' },
  { id: 'boat_marina_b', label: 'Vice Harbor Slip B', x: 96, y: 0.0, z: -210, yaw: -Math.PI * 0.5, hull: '#171c26', stripe: '#3cf2ff' },
  { id: 'boat_ocean', label: 'Vice Beach Offshore', x: 98, y: 0.0, z: 36, yaw: Math.PI, hull: '#f7efe6', stripe: '#ff9f43' },
];

const BEACH_SHORELINE_X = Number.isFinite(WORLD?.beachShoreline) ? WORLD.beachShoreline : 85.0;
const BOAT_WATER_MIN_X = Math.max(88.5, BEACH_SHORELINE_X + 3.5);

/**
 * Flyable Helicopters & Drivable Speedboats for Vice City.
 * - Single-source input via main.js (KeyL toggles searchlight cleanly)
 * - ArrowLeft/ArrowRight strafe & bank orientation aligned with camera view
 * - Helicopter rotor downwash dust/water spray when flying low (< 12m)
 * - Speedboat bow spray & dynamic wake foam pool + deduplicated marine horn ([H])
 * - Poses pilot skeleton bones (including neck/head look-at aim) onto seated flight / helm controls
 * - Speedboats spawn in deep harbor water (x >= 92) and clamp strictly to BOAT_WATER_MIN_X = 88.5
 * - [F] exit places players cleanly onto Pier 2 / Marina Dock / dry beach shore
 */
export class AircraftWatercraftSystem {
  constructor(scene, physicsWorldOrOpts = null, maybeOpts = {}) {
    let physicsWorld = physicsWorldOrOpts;
    let opts = maybeOpts;
    if (
      physicsWorldOrOpts &&
      typeof physicsWorldOrOpts === 'object' &&
      !physicsWorldOrOpts.bodies &&
      !physicsWorldOrOpts.step &&
      ('obstacles' in physicsWorldOrOpts || 'boxObstacles' in physicsWorldOrOpts || 'groundSampler' in physicsWorldOrOpts)
    ) {
      opts = physicsWorldOrOpts;
      physicsWorld = opts.physicsWorld || null;
    }

    this.scene = scene;
    this.physicsWorld = physicsWorld;
    this.obstacles = opts?.obstacles || [];
    this.boxObstacles = opts?.boxObstacles || [];
    this.groundSampler = opts?.groundSampler || null;

    this.group = new THREE.Group();
    this.group.name = 'AircraftAndWatercraft';
    this.scene.add(this.group);

    this.crafts = [];
    this.activeCraft = null;
    this.pilot = null;
    this._pilotBoneMap = null;
    this._pilotPrevTimeScale = 1;
    this.speedKmh = 0;
    this.altitude = 0;

    this._wakeMesh = null;
    this._wakeParticles = [];
    this._wakeDummy = new THREE.Object3D();
    this._wakeCursor = 0;

    this._washMesh = null;
    this._washParticles = [];
    this._washDummy = new THREE.Object3D();
    this._washCursor = 0;

    this._audioCtx = null;
    this._engineOsc = null;
    this._engineGain = null;
    this._hornOsc = null;
    this._hornGain = null;
    this._boatHornActive = false;

    this._hudEl = null;
    this._promptEl = null;
    this._nearestCraft = null;

    this._tmpVec = new THREE.Vector3();
    this._tmpFwd = new THREE.Vector3();
    this._tmpRight = new THREE.Vector3();
    this._tmpUp = new THREE.Vector3();
    this._tmpPosA = new THREE.Vector3();
    this._tmpPosB = new THREE.Vector3();
    this._tmpDirCur = new THREE.Vector3();
    this._tmpDirDst = new THREE.Vector3();
    this._tmpGoal = new THREE.Vector3();
    this._tmpQuat = new THREE.Quaternion();
    this._tmpQuat2 = new THREE.Quaternion();
    this._tmpQuat3 = new THREE.Quaternion();

    this._spawnFleet();
    this._buildWakePool();
    this._buildDownwashPool();
    this._buildHUD();

    this._onKeyDown = (e) => {
      if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
      if (typeof window !== 'undefined' && (window.__viceMenuLocked || window.__viceModalOpen)) return;
      if (e.code === 'KeyH' && this.activeCraft?.kind === 'speedboat') {
        e.__boatHornHandled = true;
        this._setBoatHorn(true);
      }
    };
    this._onKeyUp = (e) => {
      if (e.code === 'KeyH') {
        this._setBoatHorn(false);
      }
    };
    this._onBlur = () => {
      this._setBoatHorn(false);
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', this._onKeyDown);
      window.addEventListener('keyup', this._onKeyUp);
      window.addEventListener('blur', this._onBlur);
      window.__aircraftSystem = this;
    }
  }

  get isPiloting() {
    return Boolean(this.activeCraft);
  }

  _sampleGround(x, z) {
    if (this.groundSampler) {
      const y = this.groundSampler(x, z);
      if (Number.isFinite(y)) return y;
    }
    if (x >= -125 && x <= -99 && z >= -116 && z <= -92) return 0.44;
    if (x >= 12 && x <= 58 && z >= -264 && z <= -132) return 0.28;
    if (x >= -205 && x <= -159 && z >= -24 && z <= 24) return 0.16;
    return 0.0;
  }

  _spawnFleet() {
    for (const cfg of HELI_SPAWNS) {
      const craft = this._createHelicopter(cfg);
      this.group.add(craft.root);
      this.crafts.push(craft);
    }
    for (const cfg of BOAT_SPAWNS) {
      const craft = this._createSpeedboat(cfg);
      this.group.add(craft.root);
      this.crafts.push(craft);
    }
  }

  _createHelicopter(cfg) {
    const root = new THREE.Group();
    root.name = `FlyableHeli_${cfg.id}`;
    root.position.set(cfg.x, cfg.y + 1.25, cfg.z);
    root.rotation.y = cfg.yaw;

    const bodyGroup = new THREE.Group();
    root.add(bodyGroup);

    const paintMat = new THREE.MeshPhysicalMaterial({
      color: cfg.paint,
      roughness: 0.28,
      metalness: 0.65,
      clearcoat: 0.9,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: cfg.accent,
      roughness: 0.3,
      metalness: 0.4,
      emissive: new THREE.Color(cfg.accent),
      emissiveIntensity: 0.35,
    });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: '#0e1d2b',
      roughness: 0.05,
      metalness: 0.2,
      clearcoat: 1.0,
      transparent: true,
      opacity: 0.62,
    });
    const darkMetal = new THREE.MeshStandardMaterial({ color: '#171a22', roughness: 0.45, metalness: 0.78 });

    const fuselage = new THREE.Mesh(new THREE.CapsuleGeometry(1.05, 3.3, 8, 14), paintMat);
    fuselage.rotation.x = Math.PI * 0.5;
    fuselage.scale.set(1.02, 1.0, 1.12);
    fuselage.castShadow = true;

    const canopy = new THREE.Mesh(
      new THREE.SphereGeometry(0.98, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56),
      glassMat
    );
    canopy.position.set(0, 0.16, 1.25);
    canopy.rotation.x = Math.PI * 0.34;

    const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.14, 0.18, 2.5), accentMat);
    stripe.position.set(0, -0.06, 0.1);

    const tailBoom = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.38, 4.9, 10), paintMat);
    tailBoom.rotation.x = Math.PI * 0.5;
    tailBoom.position.set(0, 0.28, -3.7);
    tailBoom.castShadow = true;

    const tailFin = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.35, 0.72), accentMat);
    tailFin.position.set(0, 0.78, -5.95);

    for (const sx of [-1.02, 1.02]) {
      const skid = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 3.9, 8), darkMetal);
      skid.rotation.x = Math.PI * 0.5;
      skid.position.set(sx, -1.2, 0.15);
      skid.castShadow = true;
      const strutF = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.85, 6), darkMetal);
      strutF.position.set(sx * 0.82, -0.82, 1.1);
      strutF.rotation.z = sx * 0.35;
      const strutR = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.85, 6), darkMetal);
      strutR.position.set(sx * 0.82, -0.82, -0.9);
      strutR.rotation.z = sx * 0.35;
      bodyGroup.add(skid, strutF, strutR);
    }

    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.55, 10), darkMetal);
    mast.position.set(0, 1.25, 0);
    const mainRotor = new THREE.Group();
    mainRotor.position.set(0, 1.52, 0);
    const blade1 = new THREE.Mesh(new THREE.BoxGeometry(10.2, 0.045, 0.28), darkMetal);
    const blade2 = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.045, 10.2), darkMetal);
    mainRotor.add(blade1, blade2);

    const tailRotor = new THREE.Group();
    tailRotor.position.set(0.2, 0.85, -6.05);
    const t1 = new THREE.Mesh(new THREE.BoxGeometry(0.04, 1.55, 0.14), darkMetal);
    const t2 = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.14, 1.55), darkMetal);
    tailRotor.add(t1, t2);

    const searchPivot = new THREE.Group();
    searchPivot.position.set(0, -0.78, 1.65);
    const searchLight = new THREE.SpotLight('#e6f4ff', 0, 110, Math.PI / 7, 0.45, 1.2);
    searchLight.target.position.set(0, -36, 0);
    const beamCone = new THREE.Mesh(
      new THREE.ConeGeometry(6.8, 36, 20, 1, true),
      new THREE.MeshBasicMaterial({
        color: '#d8f0ff',
        transparent: true,
        opacity: 0.15,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      })
    );
    beamCone.position.set(0, -18, 0);
    beamCone.visible = false;
    searchPivot.add(searchLight, searchLight.target, beamCone);

    bodyGroup.add(fuselage, canopy, stripe, tailBoom, tailFin, mast, mainRotor, tailRotor, searchPivot);

    const padRing = new THREE.Mesh(
      new THREE.RingGeometry(4.2, 4.7, 32),
      new THREE.MeshBasicMaterial({ color: cfg.accent, side: THREE.DoubleSide, transparent: true, opacity: 0.65 })
    );
    padRing.rotation.x = -Math.PI / 2;
    padRing.position.set(cfg.x, cfg.y + 0.04, cfg.z);
    this.group.add(padRing);

    return {
      id: cfg.id,
      label: cfg.label,
      kind: 'helicopter',
      root,
      bodyGroup,
      mainRotor,
      tailRotor,
      searchLight,
      beamCone,
      searchlightOn: false,
      yaw: cfg.yaw,
      vel: new THREE.Vector3(),
      rotorSpeed: 1.5,
      pitch: 0,
      roll: 0,
      restY: cfg.y + 1.25,
      seatOffset: new THREE.Vector3(-0.34, -0.52, 0.55),
      passengerOffset: new THREE.Vector3(0.34, -0.52, 0.55),
    };
  }

  _createSpeedboat(cfg) {
    const root = new THREE.Group();
    root.name = `Speedboat_${cfg.id}`;
    root.position.set(Math.max(BOAT_WATER_MIN_X + 3.5, cfg.x), cfg.y + 0.25, cfg.z);
    root.rotation.y = cfg.yaw;

    const bodyGroup = new THREE.Group();
    root.add(bodyGroup);

    const hullMat = new THREE.MeshPhysicalMaterial({
      color: cfg.hull,
      roughness: 0.18,
      metalness: 0.25,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
    });
    const stripeMat = new THREE.MeshStandardMaterial({
      color: cfg.stripe,
      roughness: 0.25,
      emissive: new THREE.Color(cfg.stripe),
      emissiveIntensity: 0.22,
    });
    const seatMat = new THREE.MeshStandardMaterial({ color: '#f2e8dc', roughness: 0.65 });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: '#112638',
      roughness: 0.06,
      metalness: 0.2,
      clearcoat: 1.0,
      transparent: true,
      opacity: 0.68,
    });
    const motorMat = new THREE.MeshStandardMaterial({ color: '#1b1f29', roughness: 0.35, metalness: 0.8 });

    const hull = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.82, 6.2), hullMat);
    hull.position.set(0, 0.12, -0.3);
    hull.castShadow = true;
    hull.receiveShadow = true;

    const bow = new THREE.Mesh(new THREE.ConeGeometry(1.55, 2.5, 4), hullMat);
    bow.rotation.y = Math.PI * 0.25;
    bow.rotation.x = Math.PI * 0.5;
    bow.scale.set(1.06, 1.0, 0.55);
    bow.position.set(0, 0.18, 3.85);
    bow.castShadow = true;

    const deckStripe = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.06, 6.8), stripeMat);
    deckStripe.position.set(0, 0.55, 0.6);

    const shield = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.52, 0.14), glassMat);
    shield.position.set(0, 0.78, 1.25);
    shield.rotation.x = -0.58;

    const cockpit = new THREE.Mesh(
      new THREE.BoxGeometry(1.85, 0.35, 2.9),
      new THREE.MeshStandardMaterial({ color: '#272c36', roughness: 0.8 })
    );
    cockpit.position.set(0, 0.42, -0.35);
    const helmSeat = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.6, 0.55), seatMat);
    helmSeat.position.set(-0.46, 0.68, -0.15);
    const passSeat = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.6, 0.55), seatMat);
    passSeat.position.set(0.46, 0.68, -0.15);

    for (const mx of [-0.48, 0.48]) {
      const motor = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.88, 0.56), motorMat);
      motor.position.set(mx, 0.32, -3.55);
      bodyGroup.add(motor);
    }

    bodyGroup.add(hull, bow, deckStripe, shield, cockpit, helmSeat, passSeat);

    return {
      id: cfg.id,
      label: cfg.label,
      kind: 'speedboat',
      root,
      bodyGroup,
      yaw: cfg.yaw,
      speed: 0,
      vel: new THREE.Vector3(),
      bobPhase: Math.random() * Math.PI * 2,
      seatOffset: new THREE.Vector3(-0.46, 0.15, -0.15),
      passengerOffset: new THREE.Vector3(0.46, 0.15, -0.15),
    };
  }

  _buildWakePool() {
    const count = 64;
    const geo = new THREE.SphereGeometry(0.28, 7, 6);
    const mat = new THREE.MeshBasicMaterial({
      color: '#e6f9ff',
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
    });
    this._wakeMesh = new THREE.InstancedMesh(geo, mat, count);
    this._wakeMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(this._wakeMesh);

    for (let i = 0; i < count; i++) {
      this._wakeParticles.push({
        pos: new THREE.Vector3(0, -50, 0),
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 1.0,
      });
    }
  }

  _buildDownwashPool() {
    const count = 36;
    const geo = new THREE.SphereGeometry(0.32, 6, 5);
    const mat = new THREE.MeshBasicMaterial({
      color: '#d8d4c8',
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    });
    this._washMesh = new THREE.InstancedMesh(geo, mat, count);
    this._washMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(this._washMesh);

    for (let i = 0; i < count; i++) {
      this._washParticles.push({
        pos: new THREE.Vector3(0, -50, 0),
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 0.75,
      });
    }
  }

  _emitWake(worldPos, fwdVec, boatSpeed) {
    if (!this._wakeMesh || Math.abs(boatSpeed) < 2.2) return;
    const count = Math.abs(boatSpeed) > 12 ? 3 : 1;
    for (let k = 0; k < count; k++) {
      const p = this._wakeParticles[this._wakeCursor];
      this._wakeCursor = (this._wakeCursor + 1) % this._wakeParticles.length;
      const isBowSpray = k === 2;
      const side = isBowSpray ? (Math.random() > 0.5 ? 1.15 : -1.15) : (Math.random() - 0.5) * 1.4;
      const fwdOff = isBowSpray ? 2.4 : -3.4;
      p.pos.set(
        worldPos.x + fwdVec.x * fwdOff + fwdVec.z * side,
        isBowSpray ? 0.22 : 0.08,
        worldPos.z + fwdVec.z * fwdOff - fwdVec.x * side
      );
      p.vel.set(
        fwdVec.z * (isBowSpray ? Math.sign(side) * 2.8 : (Math.random() - 0.5) * 3.2) - fwdVec.x * 1.4,
        isBowSpray ? 1.1 + Math.random() * 0.9 : 0.15 + Math.random() * 0.25,
        -fwdVec.x * (isBowSpray ? Math.sign(side) * 2.8 : (Math.random() - 0.5) * 3.2) - fwdVec.z * 1.4
      );
      p.life = isBowSpray ? 0.55 : 0.85;
      p.maxLife = p.life;
    }
  }

  _emitRotorDownwash(hx, groundY, hz, rotorSpeed) {
    if (!this._washMesh || rotorSpeed < 8.0) return;
    const p = this._washParticles[this._washCursor];
    this._washCursor = (this._washCursor + 1) % this._washParticles.length;
    const ang = Math.random() * Math.PI * 2;
    const rad = 1.2 + Math.random() * 1.8;
    p.pos.set(hx + Math.cos(ang) * rad, groundY + 0.18, hz + Math.sin(ang) * rad);
    p.vel.set(Math.cos(ang) * 4.5, 0.35 + Math.random() * 0.65, Math.sin(ang) * 4.5);
    p.life = 0.65;
    p.maxLife = 0.65;
  }

  _buildHUD() {
    if (typeof document === 'undefined') return;
    const hud = document.createElement('div');
    hud.style.cssText = [
      'position:fixed',
      'left:22px',
      'bottom:135px',
      'padding:9px 15px',
      'border-radius:10px',
      'background:rgba(10,14,24,0.78)',
      'backdrop-filter:blur(8px)',
      'border:1px solid rgba(60,242,255,0.45)',
      'color:#e8f7ff',
      'font:700 12px/1.4 system-ui,-apple-system,sans-serif',
      'letter-spacing:0.04em',
      'pointer-events:none',
      'opacity:0',
      'transition:opacity 0.18s ease',
      'z-index:1195',
    ].join(';');
    document.body.appendChild(hud);
    this._hudEl = hud;

    const prompt = document.createElement('div');
    prompt.style.cssText = [
      'position:fixed',
      'left:50%',
      'bottom:195px',
      'transform:translateX(-50%)',
      'padding:7px 15px',
      'border-radius:999px',
      'background:rgba(10,14,24,0.82)',
      'backdrop-filter:blur(8px)',
      'border:1px solid rgba(255,207,72,0.55)',
      'color:#fff7dc',
      'font:600 12px/1.2 system-ui,-apple-system,sans-serif',
      'pointer-events:none',
      'opacity:0',
      'transition:opacity 0.18s ease',
      'z-index:1196',
    ].join(';');
    document.body.appendChild(prompt);
    this._promptEl = prompt;
  }

  _ensureAudio() {
    if (typeof window === 'undefined') return;
    if (!this._audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) {
        try {
          this._audioCtx = new Ctx();
        } catch {
          return;
        }
      }
    }
    const ctx = this._audioCtx;
    if (!ctx) return;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});

    if (!this._engineOsc) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.value = 42;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 280;
      gain.gain.value = 0;
      osc.connect(lp).connect(gain).connect(ctx.destination);
      osc.start();
      this._engineOsc = osc;
      this._engineGain = gain;
    }
  }

  _setBoatHorn(active) {
    const next = Boolean(active);
    if (next === this._boatHornActive && (!next || this._hornGain)) return;
    this._boatHornActive = next;
    this._ensureAudio();
    const ctx = this._audioCtx;
    if (!ctx) return;
    if (next && !this._hornOsc) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.value = 185;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 620;
      g.gain.value = 0;
      osc.connect(lp).connect(g).connect(ctx.destination);
      osc.start();
      this._hornOsc = osc;
      this._hornGain = g;
    }
    if (this._hornGain) {
      this._hornGain.gain.setTargetAtTime(next ? 0.08 : 0.0, ctx.currentTime, 0.04);
    }
  }

  spawnVehicle(type = 'heli', pos = new THREE.Vector3(0, 0, 0)) {
    const id = `owned_${type}_${Date.now()}`;
    const isHeli = /heli|chopper|sparrow|air/i.test(String(type));
    const sx = Number.isFinite(pos?.x) ? pos.x : 0;
    const sz = Number.isFinite(pos?.z) ? pos.z : 0;

    if (isHeli) {
      const gy = this._sampleGround(sx, sz);
      const craft = this._createHelicopter({
        id,
        label: 'Sparrow Air-One',
        x: sx,
        y: gy,
        z: sz,
        yaw: 0,
        paint: '#141a24',
        accent: '#d4b26a',
      });
      this.group.add(craft.root);
      this.crafts.push(craft);
      return craft;
    }

    const bx = Math.max(BOAT_WATER_MIN_X + 5.5, sx);
    const craft = this._createSpeedboat({
      id,
      label: 'Marlin Offshore 38',
      x: bx,
      y: 0.0,
      z: sz,
      yaw: Math.PI,
      hull: '#f4f6fa',
      stripe: '#d4b26a',
    });
    this.group.add(craft.root);
    this.crafts.push(craft);
    return craft;
  }

  toggleSearchlight() {
    if (!this.activeCraft || this.activeCraft.kind !== 'helicopter') return false;
    const h = this.activeCraft;
    h.searchlightOn = !h.searchlightOn;
    h.searchLight.intensity = h.searchlightOn ? 95 : 0;
    h.beamCone.visible = h.searchlightOn;
    return h.searchlightOn;
  }

  findNearestCraft(pos, maxDist = 5.5) {
    if (!pos) return null;
    let best = null;
    let bestD2 = maxDist * maxDist;
    for (const c of this.crafts) {
      const cp = c.root.position;
      const dx = cp.x - pos.x;
      const dz = cp.z - pos.z;
      const dy = Math.abs(cp.y - pos.y);
      const d2 = dx * dx + dz * dz;
      if (dy < 4.5 && d2 < bestD2) {
        bestD2 = d2;
        best = c;
      }
    }
    return best;
  }

  enter(craft, pilot) {
    if (!craft || this.activeCraft) return false;
    this.activeCraft = craft;
    this.pilot = pilot || null;
    this._pilotBoneMap = null;
    if (this.pilot?.pivot) {
      if (!this.pilot.pivot.userData._restPose) {
        captureRigRestPose(this.pilot.pivot);
      }
      this._pilotBoneMap = buildSemanticBoneMap(this.pilot.pivot).boneMap;
      if (this.pilot.animator?.mixer) {
        this._pilotPrevTimeScale = this.pilot.animator.mixer.timeScale ?? 1;
        this.pilot.animator.play?.('idle', { fadeDuration: 0.1 });
        this.pilot.animator.mixer.timeScale = 0;
      }
    }
    this._ensureAudio();
    if (this._promptEl) this._promptEl.style.opacity = '0';
    return true;
  }

  board(craft, pilot) {
    return this.enter(craft, pilot);
  }

  exit() {
    if (!this.activeCraft) return null;
    const craft = this.activeCraft;
    const pilot = this.pilot;

    this._setBoatHorn(false);

    const cp = craft.root.position;
    const groundY = this._sampleGround(cp.x, cp.z);

    if (craft.kind === 'helicopter') {
      if (cp.y - groundY < 4.5) {
        cp.y = groundY + 1.25;
        craft.vel.set(0, 0, 0);
      }
      craft.pitch = 0;
      craft.roll = 0;
    } else {
      craft.speed = 0;
    }

    const right = new THREE.Vector3(1, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), craft.yaw);
    let exitX = cp.x - right.x * 2.8;
    let exitZ = cp.z - right.z * 2.8;
    let exitY = this._sampleGround(exitX, exitZ);

    if (craft.kind === 'speedboat') {
      if (cp.z <= -132 && cp.x <= 145) {
        if (Math.abs(cp.z + 195) <= 22 && cp.x >= 56) {
          exitX = THREE.MathUtils.clamp(cp.x, 58, 138);
          exitZ = -195;
          exitY = 0.44;
        } else {
          exitX = 52.0;
          exitZ = THREE.MathUtils.clamp(cp.z, -258, -136);
          exitY = Math.max(0.28, this._sampleGround(exitX, exitZ));
        }
      } else {
        exitX = Math.min(62.0, BEACH_SHORELINE_X - 23.0);
        exitZ = THREE.MathUtils.clamp(cp.z, -240, 240);
        exitY = Math.max(0.1, this._sampleGround(exitX, exitZ));
      }
    }

    this.activeCraft = null;
    this.pilot = null;
    this._pilotBoneMap = null;
    this.speedKmh = 0;

    if (this._engineGain && this._audioCtx) {
      this._engineGain.gain.setTargetAtTime(0, this._audioCtx.currentTime, 0.08);
    }
    if (this._hudEl) this._hudEl.style.opacity = '0';

    if (pilot?.pivot) {
      pilot.pivot.visible = true;
      restoreRigPose(pilot.pivot);
      pilot.pivot.position.set(exitX, exitY, exitZ);
      pilot.pivot.rotation.set(0, craft.yaw, 0);
      if (pilot.animator?.mixer) {
        pilot.animator.mixer.timeScale = this._pilotPrevTimeScale || 1;
      }
    }

    return { driver: pilot, pilot, exitPos: new THREE.Vector3(exitX, exitY, exitZ), craft };
  }

  getPosition(out = new THREE.Vector3()) {
    if (this.activeCraft) {
      return out.copy(this.activeCraft.root.position);
    }
    return out.set(0, 0, 0);
  }

  getForward(out = new THREE.Vector3()) {
    if (this.activeCraft) {
      return out.set(Math.sin(this.activeCraft.yaw), 0, Math.cos(this.activeCraft.yaw)).normalize();
    }
    return out.set(0, 0, 1);
  }

  getYaw() {
    return this.activeCraft ? this.activeCraft.yaw : 0;
  }

  _aimBoneToward(bone, childBone, targetWorldDir) {
    if (!bone || !childBone) return;
    bone.updateMatrixWorld(true);
    childBone.updateMatrixWorld(true);

    bone.getWorldPosition(this._tmpPosA);
    childBone.getWorldPosition(this._tmpPosB);

    this._tmpDirCur.subVectors(this._tmpPosB, this._tmpPosA);
    if (this._tmpDirCur.lengthSq() < 1e-6) return;
    this._tmpDirCur.normalize();

    this._tmpDirDst.copy(targetWorldDir).normalize();
    this._tmpQuat.setFromUnitVectors(this._tmpDirCur, this._tmpDirDst);

    bone.getWorldQuaternion(this._tmpQuat2);
    this._tmpQuat2.premultiply(this._tmpQuat);

    if (bone.parent) {
      bone.parent.getWorldQuaternion(this._tmpQuat3);
      this._tmpQuat2.premultiply(this._tmpQuat3.invert());
    }
    this._tmpQuat2.normalize();
    bone.quaternion.copy(this._tmpQuat2);
    bone.updateMatrixWorld(true);
  }

  _syncPilotSeat(craft) {
    if (!this.pilot?.pivot) return;
    const pivot = this.pilot.pivot;
    pivot.visible = true;

    const seatWorld = this._tmpVec.copy(craft.seatOffset);
    craft.bodyGroup.localToWorld(seatWorld);
    pivot.position.copy(seatWorld);
    craft.bodyGroup.getWorldQuaternion(this._tmpQuat);
    pivot.quaternion.copy(this._tmpQuat);
    pivot.updateMatrixWorld(true);
    this.pilot.yaw = craft.yaw;

    const bm = this._pilotBoneMap;
    if (!bm) return;

    restoreRigPose(pivot);
    pivot.updateMatrixWorld(true);

    if (bm.hips) {
      bm.hips.position.y -= 0.14 / Math.max(0.01, pivot.children[0]?.scale?.y || 1);
      bm.hips.updateMatrixWorld(true);
    }

    const q = pivot.quaternion;
    this._tmpFwd.set(0, 0, 1).applyQuaternion(q).normalize();
    this._tmpUp.set(0, 1, 0).applyQuaternion(q).normalize();
    this._tmpRight.set(-1, 0, 0).applyQuaternion(q).normalize();

    this._aimBoneToward(
      bm.spine,
      bm.spine1 || bm.spine2 || bm.neck,
      this._tmpGoal.copy(this._tmpUp).multiplyScalar(0.95).addScaledVector(this._tmpFwd, -0.15)
    );

    // Pilot neck/head look-at aim aligned with forward flight horizon & bank turn
    const turnLookBias = craft.kind === 'helicopter' ? -(craft.roll || 0) * 0.45 : 0;
    const pitchLookBias = craft.kind === 'helicopter' ? -(craft.pitch || 0) * 0.35 : 0;
    this._aimBoneToward(
      bm.neck || bm.head,
      bm.head,
      this._tmpGoal
        .copy(this._tmpUp)
        .multiplyScalar(0.96)
        .addScaledVector(this._tmpFwd, 0.22 + pitchLookBias)
        .addScaledVector(this._tmpRight, turnLookBias)
    );

    this._aimBoneToward(
      bm.leftUpperLeg,
      bm.leftLowerLeg,
      this._tmpGoal.copy(this._tmpFwd).multiplyScalar(0.92).addScaledVector(this._tmpUp, 0.25).addScaledVector(this._tmpRight, -0.14)
    );
    this._aimBoneToward(
      bm.rightUpperLeg,
      bm.rightLowerLeg,
      this._tmpGoal.copy(this._tmpFwd).multiplyScalar(0.92).addScaledVector(this._tmpUp, 0.25).addScaledVector(this._tmpRight, 0.14)
    );
    this._aimBoneToward(
      bm.leftLowerLeg,
      bm.leftFoot,
      this._tmpGoal.copy(this._tmpFwd).multiplyScalar(0.45).addScaledVector(this._tmpUp, -0.88)
    );
    this._aimBoneToward(
      bm.rightLowerLeg,
      bm.rightFoot,
      this._tmpGoal.copy(this._tmpFwd).multiplyScalar(0.45).addScaledVector(this._tmpUp, -0.88)
    );
    this._aimBoneToward(
      bm.leftUpperArm,
      bm.leftLowerArm,
      this._tmpGoal.copy(this._tmpFwd).multiplyScalar(0.68).addScaledVector(this._tmpUp, -0.58).addScaledVector(this._tmpRight, -0.28)
    );
    this._aimBoneToward(
      bm.rightUpperArm,
      bm.rightLowerArm,
      this._tmpGoal.copy(this._tmpFwd).multiplyScalar(0.68).addScaledVector(this._tmpUp, -0.58).addScaledVector(this._tmpRight, 0.28)
    );
    this._aimBoneToward(
      bm.leftLowerArm,
      bm.leftHand,
      this._tmpGoal.copy(this._tmpFwd).multiplyScalar(0.85).addScaledVector(this._tmpUp, 0.12).addScaledVector(this._tmpRight, 0.18)
    );
    this._aimBoneToward(
      bm.rightLowerArm,
      bm.rightHand,
      this._tmpGoal.copy(this._tmpFwd).multiplyScalar(0.85).addScaledVector(this._tmpUp, 0.12).addScaledVector(this._tmpRight, -0.18)
    );
  }

  update(dt, elapsed, { input = null, playerPos = null, inVehicle = false } = {}) {
    const safeDt = Math.min(Math.max(dt || 0.016, 0.001), 0.05);
    const maxX = Math.max(WORLD?.bounds?.maxX ?? 180, 180);
    const minZ = (WORLD?.bounds?.minZ ?? -260) + 4;
    const maxZ = (WORLD?.bounds?.maxZ ?? 260) - 4;

    if (!this.activeCraft && !inVehicle && playerPos) {
      const near = this.findNearestCraft(playerPos, 5.2);
      this._nearestCraft = near;
      if (this._promptEl) {
        if (near) {
          this._promptEl.textContent = near.kind === 'helicopter'
            ? `[F] Fly ${near.label} · Helicopter (W/S Lift · A/D Yaw · Arrows Fly · L Light)`
            : `[F] Pilot ${near.label} · Speedboat (W/S Throttle · A/D Rudder · H Horn)`;
          this._promptEl.style.opacity = '1';
        } else {
          this._promptEl.style.opacity = '0';
        }
      }
    } else if (this._promptEl) {
      this._nearestCraft = null;
      this._promptEl.style.opacity = '0';
    }

    for (const c of this.crafts) {
      const isActive = c === this.activeCraft;

      if (c.kind === 'helicopter') {
        const targetRotor = isActive ? 26.0 : (c.root.position.y > c.restY + 0.5 ? 16.0 : 1.2);
        c.rotorSpeed = THREE.MathUtils.lerp(c.rotorSpeed, targetRotor, safeDt * 2.4);
        c.mainRotor.rotation.y += safeDt * c.rotorSpeed;
        c.tailRotor.rotation.x += safeDt * (c.rotorSpeed * 1.35);

        if (isActive && input) {
          const collective = (input.isDown('KeyW') ? 1 : 0) - (input.isDown('KeyS') ? 1 : 0);
          const yawInput = (input.isDown('KeyA') ? 1 : 0) - (input.isDown('KeyD') ? 1 : 0);
          const pitchIn = (input.isDown('ArrowUp') ? 1 : 0) - (input.isDown('ArrowDown') ? 1 : 0);
          const strafeIn = (input.isDown('ArrowRight') ? 1 : 0) - (input.isDown('ArrowLeft') ? 1 : 0);

          c.yaw += yawInput * 1.75 * safeDt;
          const targetPitch = pitchIn * 0.34;
          const targetRoll = strafeIn * 0.32;
          c.pitch = THREE.MathUtils.lerp(c.pitch, targetPitch, safeDt * 4.5);
          c.roll = THREE.MathUtils.lerp(c.roll, targetRoll, safeDt * 4.5);

          this._tmpFwd.set(Math.sin(c.yaw), 0, Math.cos(c.yaw));
          this._tmpRight.set(-Math.cos(c.yaw), 0, Math.sin(c.yaw));

          if (collective > 0) {
            c.vel.y += 24.0 * collective * safeDt;
          } else if (collective < 0) {
            c.vel.y += 20.0 * collective * safeDt;
          } else {
            c.vel.y *= Math.exp(-3.5 * safeDt);
          }

          const airThrust = 38.0;
          c.vel.addScaledVector(this._tmpFwd, pitchIn * airThrust * safeDt);
          c.vel.addScaledVector(this._tmpRight, strafeIn * airThrust * 0.72 * safeDt);

          c.vel.x *= Math.exp(-0.85 * safeDt);
          c.vel.z *= Math.exp(-0.85 * safeDt);
          c.vel.y = THREE.MathUtils.clamp(c.vel.y, -18, 22);

          const prevY = c.root.position.y;
          c.root.position.addScaledVector(c.vel, safeDt);
          c.root.position.x = THREE.MathUtils.clamp(c.root.position.x, -1100, 1100);
          c.root.position.z = THREE.MathUtils.clamp(c.root.position.z, -1100, 1100);
          c.root.position.y = Math.min(185, c.root.position.y);

          const rawFloor = this._sampleGround(c.root.position.x, c.root.position.z);
          let minFloorY = rawFloor + 1.25;

          const hPad = 2.8;
          for (let i = 0; i < this.boxObstacles.length; i++) {
            const b = this.boxObstacles[i];
            if (!b) continue;
            const bTop = (b.maxY ?? 24) + 1.25;
            if (
              c.root.position.x > b.minX - hPad &&
              c.root.position.x < b.maxX + hPad &&
              c.root.position.z > b.minZ - hPad &&
              c.root.position.z < b.maxZ + hPad
            ) {
              if (prevY >= bTop - 0.65 && c.root.position.y <= bTop) {
                minFloorY = Math.max(minFloorY, bTop);
              } else if (c.root.position.y < bTop - 0.5) {
                const dl = c.root.position.x - (b.minX - hPad);
                const dr = (b.maxX + hPad) - c.root.position.x;
                const dt2 = c.root.position.z - (b.minZ - hPad);
                const db = (b.maxZ + hPad) - c.root.position.z;
                const m = Math.min(dl, dr, dt2, db);
                if (m === dl) { c.root.position.x = b.minX - hPad; c.vel.x = Math.min(0, c.vel.x); }
                else if (m === dr) { c.root.position.x = b.maxX + hPad; c.vel.x = Math.max(0, c.vel.x); }
                else if (m === dt2) { c.root.position.z = b.minZ - hPad; c.vel.z = Math.min(0, c.vel.z); }
                else { c.root.position.z = b.maxZ + hPad; c.vel.z = Math.max(0, c.vel.z); }
              }
            }
          }

          if (c.root.position.y < minFloorY + 10.5) {
            for (let i = 0; i < this.obstacles.length; i++) {
              const ob = this.obstacles[i];
              if (!ob) continue;
              const minR = (ob.radius || 0.7) + 2.2;
              const dx = c.root.position.x - ob.x;
              const dz = c.root.position.z - ob.z;
              const d2 = dx * dx + dz * dz;
              if (d2 < minR * minR && d2 > 0.0001) {
                const d = Math.sqrt(d2);
                c.root.position.x = ob.x + (dx / d) * minR;
                c.root.position.z = ob.z + (dz / d) * minR;
                c.vel.x *= 0.5;
                c.vel.z *= 0.5;
              }
            }
          }

          if (c.root.position.y <= minFloorY) {
            c.root.position.y = minFloorY;
            c.vel.y = Math.max(0, c.vel.y);
            c.vel.x *= 0.92;
            c.vel.z *= 0.92;
          }

          c.root.rotation.y = c.yaw;
          c.bodyGroup.rotation.x = c.pitch;
          c.bodyGroup.rotation.z = c.roll;

          const altMeters = Math.max(0, Math.round(c.root.position.y - minFloorY));
          if (altMeters < 12) {
            this._emitRotorDownwash(c.root.position.x, rawFloor, c.root.position.z, c.rotorSpeed);
          }

          this.speedKmh = Math.round(Math.hypot(c.vel.x, c.vel.z) * 3.6);
          this.altitude = altMeters;
          this._syncPilotSeat(c);
        } else {
          const groundY = this._sampleGround(c.root.position.x, c.root.position.z) + 1.25;
          if (c.root.position.y > groundY + 0.05) {
            c.vel.y = Math.max(-8, c.vel.y - 6.5 * safeDt);
            c.root.position.y = Math.max(groundY, c.root.position.y + c.vel.y * safeDt);
          }
          c.bodyGroup.rotation.x = THREE.MathUtils.lerp(c.bodyGroup.rotation.x, 0, safeDt * 4);
          c.bodyGroup.rotation.z = THREE.MathUtils.lerp(c.bodyGroup.rotation.z, 0, safeDt * 4);
        }
      } else if (c.kind === 'speedboat') {
        const waveY = Math.sin(elapsed * 2.4 + c.bobPhase) * 0.11;
        const waveRoll = Math.sin(elapsed * 1.9 + c.bobPhase) * 0.035;

        if (isActive && input) {
          const axes = input.getMoveAxes();
          const throttle = axes.forward;
          const steer = -axes.right;
          const arrowSteer = (input.isDown('ArrowLeft') ? 1 : 0) - (input.isDown('ArrowRight') ? 1 : 0);
          const rudder = steer !== 0 ? steer : arrowSteer;

          if (throttle > 0) {
            c.speed = Math.min(34.0, c.speed + 22.0 * safeDt);
          } else if (throttle < 0) {
            c.speed = Math.max(-12.0, c.speed - 18.0 * safeDt);
          } else {
            c.speed *= Math.exp(-1.1 * safeDt);
          }

          const turnFactor = Math.min(1, 0.35 + Math.abs(c.speed) / 14);
          c.yaw += rudder * 1.65 * turnFactor * safeDt;
          this._tmpFwd.set(Math.sin(c.yaw), 0, Math.cos(c.yaw));

          const nextX = c.root.position.x + this._tmpFwd.x * c.speed * safeDt;
          const nextZ = c.root.position.z + this._tmpFwd.z * c.speed * safeDt;

          if (nextX >= BOAT_WATER_MIN_X) {
            c.root.position.x = THREE.MathUtils.clamp(nextX, BOAT_WATER_MIN_X, maxX + 260);
            c.root.position.z = THREE.MathUtils.clamp(nextZ, minZ - 160, maxZ + 160);
          } else {
            c.root.position.x = Math.max(BOAT_WATER_MIN_X, c.root.position.x);
            c.speed *= 0.25;
          }

          const bowPlane = THREE.MathUtils.clamp(-c.speed * 0.0045, -0.14, 0.08);
          c.root.position.y = 0.25 + waveY + Math.min(0.25, Math.abs(c.speed) * 0.007);
          c.root.rotation.y = c.yaw;
          c.bodyGroup.rotation.x = THREE.MathUtils.lerp(c.bodyGroup.rotation.x, bowPlane, safeDt * 6);
          c.bodyGroup.rotation.z = THREE.MathUtils.lerp(c.bodyGroup.rotation.z, -rudder * 0.18 + waveRoll, safeDt * 6);

          this._emitWake(c.root.position, this._tmpFwd, c.speed);
          this.speedKmh = Math.round(Math.abs(c.speed) * 3.6);
          this.altitude = 0;
          this._syncPilotSeat(c);
        } else {
          c.speed *= Math.exp(-1.8 * safeDt);
          c.root.position.x = Math.max(BOAT_WATER_MIN_X, c.root.position.x);
          c.root.position.y = 0.25 + waveY;
          c.bodyGroup.rotation.z = waveRoll;
          c.bodyGroup.rotation.x = THREE.MathUtils.lerp(c.bodyGroup.rotation.x, 0, safeDt * 4);
        }
      }
    }

    if (this._wakeMesh) {
      for (let i = 0; i < this._wakeParticles.length; i++) {
        const p = this._wakeParticles[i];
        if (p.life > 0) {
          p.life -= safeDt;
          p.pos.addScaledVector(p.vel, safeDt);
          p.pos.y = Math.max(0.05, p.pos.y - 0.3 * safeDt);
          const norm = Math.max(0, p.life / p.maxLife);
          this._wakeDummy.position.copy(p.pos);
          this._wakeDummy.scale.setScalar(0.5 + (1 - norm) * 2.1);
        } else {
          this._wakeDummy.position.set(0, -50, 0);
          this._wakeDummy.scale.setScalar(0.01);
        }
        this._wakeDummy.updateMatrix();
        this._wakeMesh.setMatrixAt(i, this._wakeDummy.matrix);
      }
      this._wakeMesh.instanceMatrix.needsUpdate = true;
    }

    if (this._washMesh) {
      for (let i = 0; i < this._washParticles.length; i++) {
        const p = this._washParticles[i];
        if (p.life > 0) {
          p.life -= safeDt;
          p.pos.addScaledVector(p.vel, safeDt);
          const norm = Math.max(0, p.life / p.maxLife);
          this._washDummy.position.copy(p.pos);
          this._washDummy.scale.setScalar(0.6 + (1 - norm) * 2.4);
        } else {
          this._washDummy.position.set(0, -50, 0);
          this._washDummy.scale.setScalar(0.01);
        }
        this._washDummy.updateMatrix();
        this._washMesh.setMatrixAt(i, this._washDummy.matrix);
      }
      this._washMesh.instanceMatrix.needsUpdate = true;
    }

    if (this.activeCraft) {
      if (this._hudEl) {
        if (this.activeCraft.kind === 'helicopter') {
          this._hudEl.textContent = `HELI · ${this.speedKmh} KM/H · ALT ${this.altitude}M · [W/S] LIFT [A/D] YAW [ARROWS] FLY [L] LIGHT [N/Z] RADIO [F] EXIT`;
        } else {
          this._hudEl.textContent = `BOAT · ${this.speedKmh} KM/H · [W/S] THROTTLE [A/D] RUDDER [H] HORN [N/Z] RADIO [F] EXIT`;
        }
        this._hudEl.style.opacity = '1';
      }
      if (this._engineOsc && this._engineGain && this._audioCtx?.state === 'running') {
        const now = this._audioCtx.currentTime;
        const freq = this.activeCraft.kind === 'helicopter'
          ? 34 + Math.min(40, this.speedKmh * 0.22)
          : 55 + Math.min(110, this.speedKmh * 0.95);
        this._engineOsc.frequency.setTargetAtTime(freq, now, 0.06);
        this._engineGain.gain.setTargetAtTime(0.036, now, 0.08);
      }
    } else if (this._hudEl) {
      this._hudEl.style.opacity = '0';
    }
  }

  dispose() {
    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', this._onKeyDown);
      window.removeEventListener('keyup', this._onKeyUp);
      window.removeEventListener('blur', this._onBlur);
      if (window.__aircraftSystem === this) window.__aircraftSystem = null;
    }
    this._engineOsc?.stop?.();
    this._hornOsc?.stop?.();
    if (this._audioCtx && this._audioCtx.state !== 'closed') {
      this._audioCtx.close().catch(() => {});
    }
    this._hudEl?.remove();
    this._promptEl?.remove();
    this.group.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        mats.forEach((m) => m.dispose());
      }
    });
    this.scene.remove(this.group);
  }
}
