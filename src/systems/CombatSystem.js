import * as THREE from 'three';
import { WORLD } from '../world/WorldLayout.js';
import { sampleGroundHeight } from '../characters/PlayerController.js';
import {
  cloneCharacterRig,
  CharacterAnimator,
  getCachedMaleDonorRig,
  getCachedCrowdDonorRig,
  getRocketboxRoleRig,
  isMannequinRig,
} from '../characters/AutoRigLoader.js';

export const WEAPON_DEFS = {
  1: {
    id: 'fists',
    slot: 1,
    name: 'FISTS / MELEE',
    shortName: 'FISTS',
    damage: 28,
    range: 2.2,
    fireRate: 0.38,
    auto: false,
    pellets: 1,
    spread: 0,
    magSize: 0,
    maxReserve: 0,
    reloadTime: 0,
    recoilPitch: 0.015,
    recoilKick: 0.04,
    aimFov: 58,
    isMelee: true,
  },
  2: {
    id: 'pistol',
    slot: 2,
    name: '9MM PISTOL',
    shortName: '9MM',
    damage: 36,
    range: 75,
    fireRate: 0.22,
    auto: false,
    pellets: 1,
    spread: 0.012,
    magSize: 15,
    maxReserve: 120,
    reloadTime: 1.25,
    recoilPitch: 0.028,
    recoilKick: 0.08,
    aimFov: 52,
    isMelee: false,
  },
  3: {
    id: 'shotgun',
    slot: 3,
    name: 'PUMP SHOTGUN',
    shortName: 'SHOTGUN',
    damage: 20,
    range: 42,
    fireRate: 0.78,
    auto: false,
    pellets: 8,
    spread: 0.068,
    magSize: 8,
    maxReserve: 48,
    reloadTime: 1.75,
    recoilPitch: 0.068,
    recoilKick: 0.2,
    aimFov: 54,
    isMelee: false,
  },
  4: {
    id: 'carbine',
    slot: 4,
    name: 'CARBINE RIFLE',
    shortName: 'CARBINE',
    damage: 28,
    range: 130,
    fireRate: 0.095,
    auto: true,
    pellets: 1,
    spread: 0.016,
    magSize: 30,
    maxReserve: 210,
    reloadTime: 1.6,
    recoilPitch: 0.022,
    recoilKick: 0.065,
    aimFov: 46,
    isMelee: false,
  },
  5: {
    id: 'sniper',
    slot: 5,
    name: 'SNIPER RIFLE',
    shortName: 'SNIPER',
    damage: 118,
    range: 280,
    fireRate: 1.05,
    auto: false,
    pellets: 1,
    spread: 0.001,
    magSize: 5,
    maxReserve: 30,
    reloadTime: 2.05,
    recoilPitch: 0.095,
    recoilKick: 0.26,
    aimFov: 22,
    isMelee: false,
  },
};

export const WEAPON_NAME_TO_SLOT = {
  fists: 1,
  melee: 1,
  knuckles: 1,
  'brass knuckles': 1,
  'heavy fists / brass knuckles': 1,
  pistol: 2,
  pistol9: 2,
  '9mm': 2,
  '9mm pistol': 2,
  '9mm tactical pistol': 2,
  'tactical pistol': 2,
  shotgun: 3,
  'pump shotgun': 3,
  'pump-action shotgun': 3,
  'tactical shotgun': 3,
  'heavy combat shotgun': 3,
  carbine: 4,
  'carbine rifle': 4,
  'carbine assault rifle': 4,
  'micro smg': 4,
  'golden smg': 4,
  sniper: 5,
  'sniper rifle': 5,
  'heavy sniper': 5,
  armor: 'armor',
  'kevlar body armor': 'armor',
  fullammo: 'fullammo',
  'full ammo': 'fullammo',
};

const MAX_TRACERS = 24;
const MAX_SHELLS = 24;
const MAX_PARTICLES = 64;
const MAX_DECALS = 48;
const MAX_BLOOD_DECALS = 24;
const HOSPITAL_SPAWN = { x: -115, z: 38 };

export class CombatSystem {
  constructor(scene, cameraOrOpts, maybeOpts = {}) {
    this.scene = scene;
    let camera = cameraOrOpts;
    let opts = maybeOpts;
    if (cameraOrOpts && !cameraOrOpts.isCamera && typeof cameraOrOpts === 'object') {
      opts = cameraOrOpts;
      camera = opts.camera || null;
    }

    this.camera = camera;
    this.occluders = opts.occluders || [];
    this.boxObstacles = opts.boxObstacles || [];
    this.obstacles = opts.obstacles || [];
    this.groundSampler = opts.groundSampler || null;
    this.onSurvivalChange = opts.onSurvivalChange || null;
    this.onHealthChange = opts.onHealthChange || null;
    this.onWeaponChange = opts.onWeaponChange || null;
    this.onCreditsChange = opts.onCreditsChange || null;
    this.onPlayerDeath = opts.onPlayerDeath || null;

    this.health = 100;
    this.maxHealth = 100;
    this.armor = 50;
    this.maxArmor = 100;
    this.stamina = 100;
    this.maxStamina = 100;
    this.energy = 100;
    this.maxEnergy = 100;

    this.currentSlot = 1;
    this.knucklesOwned = false;
    this.unlocked = { 1: true, 2: false, 3: false, 4: false, 5: false };
    this.ammo = {
      1: { mag: 0, reserve: 0 },
      2: { mag: 15, reserve: 60 },
      3: { mag: 8, reserve: 24 },
      4: { mag: 30, reserve: 120 },
      5: { mag: 5, reserve: 15 },
    };

    this.isAiming = false;
    this.aimBlend = 0;
    this.fireCooldown = 0;
    this.reloading = false;
    this.reloadTimer = 0;
    this.recoilAmount = 0;
    this.recoilPitchOffset = 0;
    this.hitMarkerTimer = 0;
    this.hitMarkerLethal = false;
    this.wastedTimer = 0;
    this.baseFov = camera?.fov || 58;
    this._lastUpdateStamp = -1;

    this._mouseLeftDown = false;
    this._mouseRightDown = false;
    this._justPressedLeft = false;

    this._audioCtx = null;
    this._raycaster = new THREE.Raycaster();
    this._tmpA = new THREE.Vector3();
    this._tmpDir = new THREE.Vector3();
    this._zAxis = new THREE.Vector3(0, 0, 1);
    this._upAxis = new THREE.Vector3(0, 1, 0);
    this._tmpQuatSpin = new THREE.Quaternion();

    this._tracerPool = [];
    this._activeTracers = [];
    this._shellPool = [];
    this._activeShells = [];
    this._particlePool = [];
    this._activeParticles = [];
    this._decalPool = [];
    this._decalCursor = 0;
    this._bloodDecalPool = [];
    this._bloodDecalCursor = 0;
    this._hostiles = [];
    this._weaponResources = [];

    this._shellGeo = new THREE.CylinderGeometry(0.008, 0.008, 0.026, 6);
    this._shellMat = new THREE.MeshStandardMaterial({ color: '#d8b456', metalness: 0.9, roughness: 0.25 });
    this._sparkGeo = new THREE.BoxGeometry(0.026, 0.026, 0.08);
    this._sparkMat = new THREE.MeshBasicMaterial({ color: '#ffcb52' });
    this._chipGeo = new THREE.DodecahedronGeometry(0.032, 0);
    this._chipMat = new THREE.MeshStandardMaterial({ color: '#8c887e', roughness: 0.92, metalness: 0.05 });
    this._dustGeo = new THREE.SphereGeometry(0.095, 6, 5);
    this._dustMat = new THREE.MeshBasicMaterial({ color: '#c8c3b8', transparent: true, opacity: 0.52, depthWrite: false });
    this._splashGeo = new THREE.SphereGeometry(0.045, 6, 5);
    this._splashMat = new THREE.MeshBasicMaterial({ color: '#d6f4ff', transparent: true, opacity: 0.78, depthWrite: false });
    this._fireballGeo = new THREE.SphereGeometry(0.45, 10, 8);
    this._fireballMat = new THREE.MeshBasicMaterial({ color: '#ff7a22', transparent: true, opacity: 0.88, depthWrite: false });
    this._decalGeo = new THREE.CircleGeometry(0.065, 8);
    this._bloodDecalGeo = new THREE.CircleGeometry(0.32, 12);
    this._decalMatConcrete = new THREE.MeshBasicMaterial({
      color: '#141518',
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    this._decalMatMetal = new THREE.MeshBasicMaterial({
      color: '#262b33',
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    this._decalMatBlood = new THREE.MeshBasicMaterial({
      color: '#6b0c14',
      transparent: true,
      opacity: 0.76,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });

    this._muzzleLight = new THREE.PointLight('#ffaa44', 0, 14, 1.8);
    this.scene.add(this._muzzleLight);
    this._muzzleFlashTimer = 0;

    this._explosionLight = new THREE.PointLight('#ff7722', 0, 55, 1.5);
    this.scene.add(this._explosionLight);
    this._explosionLightTimer = 0;

    this._attachedRigRoot = null;
    this._attachedHandBone = null;
    this._weaponGroup = new THREE.Group();
    this._weaponGroup.name = 'ProtagonistEquippedWeapon';
    this._weaponMeshes = {};
    this._muzzleTipLocal = new THREE.Vector3(0, 0.05, 0.35);

    this._playerRef = opts.player || null;
    this._crowdRef = opts.crowd || null;
    this._wantedRef = opts.wanted || null;
    this._trafficRef = opts.traffic || null;
    this._physicsRef = opts.physicsWorld || null;
    this._missionsRef = opts.missions || null;
    this._districtsRef = opts.districts || null;

    this._initObjectPools();
    this._buildWeaponModels();
    this._buildHUD();
    this._bindEvents();
    this._emitSurvival();

    if (typeof window !== 'undefined') {
      window.__combatSystem = this;
    }
  }

  setWorldRefs({ player, crowd, wanted, traffic, physicsWorld, missions, districts, occluders, boxObstacles, obstacles, groundSampler } = {}) {
    if (player !== undefined) this._playerRef = player;
    if (crowd !== undefined) this._crowdRef = crowd;
    if (wanted !== undefined) this._wantedRef = wanted;
    if (traffic !== undefined) this._trafficRef = traffic;
    if (physicsWorld !== undefined) this._physicsRef = physicsWorld;
    if (missions !== undefined) this._missionsRef = missions;
    if (districts !== undefined) this._districtsRef = districts;
    if (occluders !== undefined) this.occluders = occluders;
    if (boxObstacles !== undefined) this.boxObstacles = boxObstacles;
    if (obstacles !== undefined) this.obstacles = obstacles;
    if (groundSampler !== undefined) this.groundSampler = groundSampler;
  }

  _sampleGround(x, z) {
    if (this.groundSampler) {
      const y = this.groundSampler(x, z);
      if (Number.isFinite(y)) return y;
    }
    const distY = this._districtsRef?.sampleGroundHeight?.(x, z);
    if (Number.isFinite(distY)) return distY;
    const fallbackY = sampleGroundHeight(x, z);
    return Number.isFinite(fallbackY) ? fallbackY : 0;
  }

  _initObjectPools() {
    for (let i = 0; i < MAX_TRACERS; i++) {
      const positions = new Float32Array(6);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const mat = new THREE.LineBasicMaterial({ color: '#ffe28a', transparent: true, opacity: 0.92 });
      const line = new THREE.Line(geo, mat);
      line.visible = false;
      line.frustumCulled = false;
      this.scene.add(line);
      this._tracerPool.push({ line, geo, mat, age: 0, life: 0.085, inUse: false });
    }

    for (let i = 0; i < MAX_SHELLS; i++) {
      const mesh = new THREE.Mesh(this._shellGeo, this._shellMat);
      mesh.visible = false;
      this.scene.add(mesh);
      this._shellPool.push({ mesh, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, age: 0, life: 1.6, inUse: false });
    }

    for (let i = 0; i < MAX_PARTICLES; i++) {
      const mat = this._dustMat.clone();
      const mesh = new THREE.Mesh(this._chipGeo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this._particlePool.push({
        mesh,
        mat,
        vx: 0,
        vy: 0,
        vz: 0,
        gravity: 13.5,
        age: 0,
        life: 0.45,
        baseScale: 1,
        growScale: 0,
        fadeAlpha: 1,
        isDust: false,
        inUse: false,
      });
    }

    for (let i = 0; i < MAX_DECALS; i++) {
      const mesh = new THREE.Mesh(this._decalGeo, this._decalMatConcrete);
      mesh.visible = false;
      this.scene.add(mesh);
      this._decalPool.push(mesh);
    }

    for (let i = 0; i < MAX_BLOOD_DECALS; i++) {
      const mesh = new THREE.Mesh(this._bloodDecalGeo, this._decalMatBlood);
      mesh.visible = false;
      this.scene.add(mesh);
      this._bloodDecalPool.push(mesh);
    }
  }

  _buildWeaponModels() {
    const gunMetal = new THREE.MeshStandardMaterial({ color: '#1b1f26', metalness: 0.85, roughness: 0.28 });
    const darkPolymer = new THREE.MeshStandardMaterial({ color: '#111317', metalness: 0.2, roughness: 0.72 });
    const woodMat = new THREE.MeshStandardMaterial({ color: '#5c3620', metalness: 0.05, roughness: 0.65 });
    const scopeGlass = new THREE.MeshPhysicalMaterial({ color: '#122838', metalness: 0.4, roughness: 0.05, clearcoat: 1.0 });
    const flashMat = new THREE.MeshBasicMaterial({ color: '#ffd978', transparent: true, opacity: 0.92 });
    this._weaponResources.push(gunMetal, darkPolymer, woodMat, scopeGlass, flashMat);

    const flashGeo = new THREE.OctahedronGeometry(0.08, 0);
    this._weaponResources.push(flashGeo);
    this._muzzleFlashMesh = new THREE.Mesh(flashGeo, flashMat);
    this._muzzleFlashMesh.visible = false;
    this._weaponGroup.add(this._muzzleFlashMesh);

    const addPart = (parent, geo, mat, x, y, z, rx = 0) => {
      this._weaponResources.push(geo);
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      if (rx !== 0) m.rotation.x = rx;
      parent.add(m);
      return m;
    };

    const pistol = new THREE.Group();
    addPart(pistol, new THREE.BoxGeometry(0.036, 0.042, 0.21), gunMetal, 0, 0.045, 0.06);
    addPart(pistol, new THREE.BoxGeometry(0.032, 0.11, 0.048), darkPolymer, 0, -0.015, -0.01, 0.2);
    pistol.userData.muzzle = new THREE.Vector3(0, 0.048, 0.18);
    pistol.visible = false;
    this._weaponGroup.add(pistol);
    this._weaponMeshes[2] = pistol;

    const shotgun = new THREE.Group();
    addPart(shotgun, new THREE.BoxGeometry(0.048, 0.065, 0.26), gunMetal, 0, 0.035, 0.05);
    addPart(shotgun, new THREE.CylinderGeometry(0.015, 0.015, 0.56, 8), gunMetal, 0, 0.052, 0.42, Math.PI / 2);
    addPart(shotgun, new THREE.CylinderGeometry(0.022, 0.022, 0.18, 8), woodMat, 0, 0.025, 0.34, Math.PI / 2);
    addPart(shotgun, new THREE.BoxGeometry(0.042, 0.085, 0.26), woodMat, 0, 0.015, -0.18, 0.14);
    shotgun.userData.muzzle = new THREE.Vector3(0, 0.052, 0.72);
    shotgun.visible = false;
    this._weaponGroup.add(shotgun);
    this._weaponMeshes[3] = shotgun;

    const carbine = new THREE.Group();
    addPart(carbine, new THREE.BoxGeometry(0.048, 0.072, 0.34), darkPolymer, 0, 0.04, 0.08);
    addPart(carbine, new THREE.CylinderGeometry(0.013, 0.013, 0.42, 8), gunMetal, 0, 0.048, 0.44, Math.PI / 2);
    addPart(carbine, new THREE.BoxGeometry(0.03, 0.14, 0.058), gunMetal, 0, -0.05, 0.12, -0.18);
    addPart(carbine, new THREE.BoxGeometry(0.04, 0.08, 0.22), darkPolymer, 0, 0.03, -0.16);
    addPart(carbine, new THREE.BoxGeometry(0.032, 0.038, 0.11), gunMetal, 0, 0.095, 0.07);
    carbine.userData.muzzle = new THREE.Vector3(0, 0.048, 0.66);
    carbine.visible = false;
    this._weaponGroup.add(carbine);
    this._weaponMeshes[4] = carbine;

    const sniper = new THREE.Group();
    addPart(sniper, new THREE.BoxGeometry(0.048, 0.072, 0.42), darkPolymer, 0, 0.038, 0.1);
    addPart(sniper, new THREE.CylinderGeometry(0.014, 0.016, 0.68, 8), gunMetal, 0, 0.05, 0.62, Math.PI / 2);
    addPart(sniper, new THREE.CylinderGeometry(0.024, 0.022, 0.28, 10), gunMetal, 0, 0.102, 0.12, Math.PI / 2);
    addPart(sniper, new THREE.CylinderGeometry(0.02, 0.02, 0.01, 10), scopeGlass, 0, 0.102, 0.26, Math.PI / 2);
    addPart(sniper, new THREE.BoxGeometry(0.042, 0.085, 0.26), darkPolymer, 0, 0.025, -0.2);
    sniper.userData.muzzle = new THREE.Vector3(0, 0.05, 0.98);
    sniper.visible = false;
    this._weaponGroup.add(sniper);
    this._weaponMeshes[5] = sniper;
  }

  attachToCharacter(ch) {
    if (!ch?.rig?.boneMap?.rightHand) return;
    const hand = ch.rig.boneMap.rightHand;
    if (this._attachedHandBone === hand) return;

    if (this._weaponGroup.parent) {
      this._weaponGroup.parent.remove(this._weaponGroup);
    }

    const rigScale = Math.max(0.01, ch.rig.scale || 1);
    const invScale = 1 / rigScale;
    this._weaponGroup.scale.setScalar(invScale);
    this._weaponGroup.position.set(0, 0.04 * invScale, 0.02 * invScale);
    this._weaponGroup.rotation.set(Math.PI * 0.5, 0, 0);

    hand.add(this._weaponGroup);
    this._attachedHandBone = hand;
    this._attachedRigRoot = ch.pivot;
    this._syncWeaponVisibility();
  }

  _syncWeaponVisibility() {
    for (const [slotStr, mesh] of Object.entries(this._weaponMeshes)) {
      mesh.visible = Number(slotStr) === this.currentSlot;
    }
    const activeMesh = this._weaponMeshes[this.currentSlot];
    if (activeMesh?.userData?.muzzle) {
      this._muzzleTipLocal.copy(activeMesh.userData.muzzle);
      this._muzzleFlashMesh.position.copy(this._muzzleTipLocal);
    }
  }

  _buildHUD() {
    if (typeof document === 'undefined') return;

    this._crosshair = document.createElement('div');
    this._crosshair.id = 'combat-crosshair';
    Object.assign(this._crosshair.style, {
      position: 'fixed',
      left: '50%',
      top: '50%',
      width: '28px',
      height: '28px',
      transform: 'translate(-50%, -50%)',
      pointerEvents: 'none',
      zIndex: '45',
      display: 'none',
    });

    const mkPip = (style) => {
      const el = document.createElement('div');
      Object.assign(el.style, {
        position: 'absolute',
        background: 'rgba(255, 255, 255, 0.92)',
        boxShadow: '0 0 4px rgba(0,0,0,0.85)',
        transition: 'transform 0.05s linear',
        ...style,
      });
      this._crosshair.appendChild(el);
      return el;
    };

    this._pipTop = mkPip({ left: '13px', top: '0px', width: '2px', height: '7px' });
    this._pipBot = mkPip({ left: '13px', bottom: '0px', width: '2px', height: '7px' });
    this._pipLeft = mkPip({ top: '13px', left: '0px', width: '7px', height: '2px' });
    this._pipRight = mkPip({ top: '13px', right: '0px', width: '7px', height: '2px' });
    this._pipDot = mkPip({ left: '13px', top: '13px', width: '2px', height: '2px', background: '#ff5268' });

    this._scopeOverlay = document.createElement('div');
    this._scopeOverlay.id = 'combat-sniper-scope';
    Object.assign(this._scopeOverlay.style, {
      position: 'fixed',
      inset: '0',
      pointerEvents: 'none',
      zIndex: '44',
      display: 'none',
      background: 'radial-gradient(circle at center, transparent 26%, rgba(5, 8, 12, 0.92) 48%)',
    });
    const scopeCrossH = document.createElement('div');
    Object.assign(scopeCrossH.style, {
      position: 'absolute', left: '0', right: '0', top: '50%', height: '1px', background: 'rgba(0,0,0,0.72)',
    });
    const scopeCrossV = document.createElement('div');
    Object.assign(scopeCrossV.style, {
      position: 'absolute', top: '0', bottom: '0', left: '50%', width: '1px', background: 'rgba(0,0,0,0.72)',
    });
    this._scopeOverlay.append(scopeCrossH, scopeCrossV);

    this._wastedOverlay = document.createElement('div');
    this._wastedOverlay.id = 'combat-wasted-overlay';
    Object.assign(this._wastedOverlay.style, {
      position: 'fixed',
      inset: '0',
      display: 'none',
      alignItems: 'center',
      justifyContent: 'center',
      flexDirection: 'column',
      background: 'rgba(18, 6, 8, 0.72)',
      backdropFilter: 'blur(6px)',
      zIndex: '80',
      pointerEvents: 'none',
      fontFamily: '"Inter", "Segoe UI", system-ui, sans-serif',
    });
    this._wastedOverlay.innerHTML = `
      <div style="font-size:48px;font-weight:800;letter-spacing:0.22em;color:#e04f5f;text-shadow:0 4px 28px rgba(0,0,0,0.9);">WASTED</div>
      <div style="font-size:12px;letter-spacing:0.16em;color:rgba(238,240,244,0.8);margin-top:8px;">AIRLIFTED TO VICE MEMORIAL HOSPITAL · -$100</div>
    `;

    document.body.append(this._crosshair, this._scopeOverlay, this._wastedOverlay);
    this._refreshHUD();
  }

  _isWeaponWheelOpen() {
    if (typeof document === 'undefined') return false;
    const wheelEl = document.getElementById('weapon-radial-overlay');
    if (!wheelEl) return false;
    const st = window.getComputedStyle(wheelEl);
    return (
      st.display !== 'none' &&
      st.visibility !== 'hidden' &&
      parseFloat(st.opacity || '1') > 0.05
    );
  }

  _isDrivingOrPiloting() {
    if (typeof window === 'undefined') return false;
    const vp = window.__vehiclePhysics;
    const ac = window.__aircraftSystem;
    const inCar = Boolean(vp && (vp.state === 'driving' || vp.state === 'entering'));
    const inCraft = Boolean(ac && (ac.isPiloting || ac.activeCraft));
    return inCar || inCraft;
  }

  _isUiBlockingCombat() {
    if (typeof document === 'undefined') return false;
    if (typeof window !== 'undefined' && (window.__viceMenuLocked || window.__viceModalOpen)) return true;
    const isVis = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return false;
      const st = window.getComputedStyle(el);
      return (
        st.display !== 'none' &&
        st.visibility !== 'hidden' &&
        parseFloat(st.opacity || '1') > 0.05
      );
    };
    return (
      isVis('#emote-wheel-overlay') ||
      isVis('#vice-phone-shell') ||
      isVis('#mission-menu-overlay') ||
      isVis('#ownership-modal-overlay') ||
      isVis('#cinematic-choice-overlay') ||
      this._isWeaponWheelOpen()
    );
  }

  _resetMouseState() {
    this._mouseLeftDown = false;
    this._mouseRightDown = false;
    this._justPressedLeft = false;
  }

  _bindEvents() {
    if (typeof window === 'undefined') return;

    this._onKeyDown = (e) => {
      if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
      if (this._isUiBlockingCombat() || this._isDrivingOrPiloting() || this.wastedTimer > 0 || this.health <= 0) return;

      if (e.code === 'Digit1') this.equipSlot(1);
      else if (e.code === 'Digit2') this.equipSlot(2);
      else if (e.code === 'Digit3') this.equipSlot(3);
      else if (e.code === 'Digit4') this.equipSlot(4);
      else if (e.code === 'Digit5') this.equipSlot(5);
      else if (e.code === 'KeyR') this.startReload();
    };

    this._onMouseDown = (e) => {
      if (this._isUiBlockingCombat() || this._isDrivingOrPiloting() || this.wastedTimer > 0 || this.health <= 0) return;
      if (!document.pointerLockElement && e.target?.closest?.('button, a, input, select, #emote-wheel-overlay, #vice-phone-shell, #ownership-modal-overlay, #weapon-radial-overlay, [data-mission-modal]')) return;
      if (e.button === 0) {
        this._mouseLeftDown = true;
        this._justPressedLeft = true;
      } else if (e.button === 2) {
        this._mouseRightDown = true;
      }
    };

    this._onMouseUp = (e) => {
      if (e.button === 0) this._mouseLeftDown = false;
      else if (e.button === 2) this._mouseRightDown = false;
    };

    this._onBlur = () => {
      this._resetMouseState();
    };

    this._onVisibilityChange = () => {
      if (document.hidden) this._resetMouseState();
    };

    this._onContextMenu = (e) => {
      if (!e.target?.closest?.('input, textarea')) {
        e.preventDefault();
      }
    };

    this._onAmmuPurchase = (e) => {
      const d = e.detail || {};
      if (d.slot || d.id || d.name) {
        this.unlockWeapon(d.slot ?? d.id ?? d.name, d.ammo ?? 60);
      }
      if (d.armor) {
        this.armor = Math.min(this.maxArmor, this.armor + d.armor);
      }
      this._emitSurvival();
      this._refreshHUD();
    };

    this._onRestaurantEat = (e) => {
      this.eatDish(e.detail || {});
    };

    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('mousedown', this._onMouseDown);
    window.addEventListener('mouseup', this._onMouseUp);
    window.addEventListener('blur', this._onBlur);
    document.addEventListener('visibilitychange', this._onVisibilityChange);
    window.addEventListener('contextmenu', this._onContextMenu);
    window.addEventListener('ammu-nation-purchase', this._onAmmuPurchase);
    window.addEventListener('restaurant-eat', this._onRestaurantEat);
  }

  _resolveSlot(slotOrName) {
    if (
      slotOrName === null ||
      slotOrName === undefined ||
      typeof slotOrName === 'object' ||
      typeof slotOrName === 'boolean' ||
      typeof slotOrName === 'symbol' ||
      typeof slotOrName === 'function'
    ) {
      return null;
    }
    if (typeof slotOrName === 'number') {
      return Number.isInteger(slotOrName) && WEAPON_DEFS[slotOrName] ? slotOrName : null;
    }
    const trimmed = String(slotOrName).trim();
    if (!trimmed) return null;
    const key = trimmed.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(WEAPON_NAME_TO_SLOT, key)) {
      return WEAPON_NAME_TO_SLOT[key];
    }
    if (/^[1-5]$/.test(trimmed)) {
      const num = Number(trimmed);
      return WEAPON_DEFS[num] ? num : null;
    }
    return null;
  }

  equipSlot(slot) {
    if (!WEAPON_DEFS[slot] || !this.unlocked[slot]) return false;
    if (this.currentSlot === slot) return true;
    this.currentSlot = slot;
    this.reloading = false;
    this.reloadTimer = 0;
    this._syncWeaponVisibility();
    this._refreshHUD();
    if (this.onWeaponChange) this.onWeaponChange(WEAPON_DEFS[slot]);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('combat-weapon-change', { detail: { slot, weapon: WEAPON_DEFS[slot] } }));
    }
    return true;
  }

  selectWeapon(slotOrName) {
    const slot = this._resolveSlot(slotOrName);
    if (typeof slot !== 'number') return false;
    return this.equipSlot(slot);
  }

  cycleWeapon() {
    const unlockedSlots = [1, 2, 3, 4, 5].filter((s) => this.unlocked[s]);
    if (unlockedSlots.length <= 1) return WEAPON_DEFS[this.currentSlot];
    const idx = unlockedSlots.indexOf(this.currentSlot);
    const nextSlot = unlockedSlots[(idx + 1) % unlockedSlots.length];
    this.equipSlot(nextSlot);
    return WEAPON_DEFS[this.currentSlot];
  }

  unlockWeapon(slotOrName, bonusAmmo = 30) {
    const rawKey = String(slotOrName || '').trim().toLowerCase();
    const resolved = this._resolveSlot(slotOrName);
    if (resolved === null) return false;

    if (resolved === 'armor') {
      this.armor = this.maxArmor;
      this._emitSurvival();
      this._refreshHUD();
      return true;
    }

    if (resolved === 'fullammo') {
      for (const s of [2, 3, 4, 5]) {
        if (this.unlocked[s]) {
          const def = WEAPON_DEFS[s];
          this.ammo[s].mag = def.magSize;
          this.ammo[s].reserve = def.maxReserve;
        }
      }
      this._refreshHUD();
      return true;
    }

    if (typeof resolved !== 'number' || !WEAPON_DEFS[resolved]) return false;
    this.unlocked[resolved] = true;
    const def = WEAPON_DEFS[resolved];
    if (resolved === 1 && /knuckle/.test(rawKey)) {
      this.knucklesOwned = true;
    }
    if (!def.isMelee) {
      this.ammo[resolved].mag = def.magSize;
      this.ammo[resolved].reserve = Math.min(def.maxReserve, this.ammo[resolved].reserve + bonusAmmo);
    }
    this.equipSlot(resolved);
    return true;
  }

  triggerAttack(weaponNameOrSlot, pos, yaw) {
    const ch = this._playerRef?.getActive?.();
    if (weaponNameOrSlot !== undefined) {
      const slot = this._resolveSlot(weaponNameOrSlot);
      if (typeof slot === 'number' && this.unlocked[slot] && slot !== this.currentSlot) {
        this.equipSlot(slot);
      }
    }
    const def = WEAPON_DEFS[this.currentSlot];
    if (!def) return;
    if (def.isMelee) {
      const strikePos = pos || ch?.pivot?.position;
      if (strikePos && this.fireCooldown <= 0) {
        this.fireCooldown = def.fireRate;
        this._performMeleeStrike(strikePos, yaw ?? ch?.yaw ?? 0, def);
      }
    } else if (ch && this.fireCooldown <= 0) {
      this._fireEquippedGun(ch);
    }
  }

  _escalateWantedForCivilianAttack(wanted, isLethal) {
    if (!wanted) return;
    if (isLethal) {
      const nextStars = Math.min(5, Math.max(1, (wanted.stars || 0) + 1));
      wanted.setWantedLevel?.(nextStars);
    } else if ((wanted.stars || 0) < 1) {
      wanted.setWantedLevel?.(1);
    }
  }

  _performMeleeStrike(pos, yaw, def) {
    const fwd = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)).normalize();
    const strikeCenter = pos.clone().addScaledVector(fwd, 1.15);
    const meleeDmg = this.knucklesOwned ? 35 : def.damage;
    const wanted = this._wantedRef || (typeof window !== 'undefined' ? window.__policeSystem : null);

    const crowdNpcs = this._crowdRef?.npcs || [];
    for (const npc of crowdNpcs) {
      if (!npc?.pivot || npc.dead || npc.isStoryNpc || npc.protected || npc.invulnerable) continue;
      if (npc.pivot.position.distanceTo(strikeCenter) <= def.range) {
        npc.hp = (npc.hp ?? 100) - meleeDmg;
        npc.knockbackVel = fwd.clone().multiplyScalar(4.8);
        npc.staggerTimer = 0.7;
        this.hitMarkerTimer = 0.14;
        if (npc.hp <= 0) {
          npc.dead = true;
          npc.pausedTimer = 18.0;
          npc.pivot.rotation.x = -Math.PI * 0.48;
          this.hitMarkerLethal = true;
          this._escalateWantedForCivilianAttack(wanted, true);
        } else {
          this._escalateWantedForCivilianAttack(wanted, false);
        }
      }
    }

    for (const h of this._hostiles) {
      if (!h?.pivot || h.dead) continue;
      if (h.pivot.position.distanceTo(strikeCenter) <= def.range + 0.5) {
        h.hp -= meleeDmg;
        this.hitMarkerTimer = 0.14;
        if (h.hp <= 0) {
          h.dead = true;
          h.pivot.rotation.x = -Math.PI * 0.48;
          this.hitMarkerLethal = true;
        }
      }
    }

    this._missionsRef?.registerPlayerAttack?.(strikeCenter, def.range + 0.8, meleeDmg);
  }

  eatDish({ energy = 45, health = 25, stamina = 35, armor = 0 } = {}) {
    this.energy = Math.min(this.maxEnergy, this.energy + energy);
    this.health = Math.min(this.maxHealth, this.health + health);
    this.stamina = Math.min(this.maxStamina, this.stamina + stamina);
    if (armor > 0) {
      this.armor = Math.min(this.maxArmor, this.armor + armor);
    }
    this._emitSurvival();
    this._refreshHUD();
  }

  applyDamage(amount, attackerPos = null) {
    if (amount <= 0 || this.wastedTimer > 0) return;
    let remaining = amount;
    if (this.armor > 0) {
      const absorbed = Math.min(this.armor, remaining * 0.72);
      this.armor = Math.max(0, this.armor - absorbed);
      remaining -= absorbed;
    }
    this.health = Math.max(0, this.health - remaining);
    this._playHitImpactSound();
    this._emitSurvival();
    this._refreshHUD();

    if (this.health <= 0) {
      this._triggerWastedFlow();
    }
    void attackerPos;
  }

  _triggerWastedFlow() {
    if (this.wastedTimer > 0) return;
    this.wastedTimer = 2.6;
    this._resetMouseState();
    if (this._wastedOverlay) {
      this._wastedOverlay.style.display = 'flex';
    }
    const ch = this._playerRef?.getActive?.();
    if (ch) {
      ch.dead = true;
      ch.speed = 0;
      ch.isMoving = false;
      if (ch.vel) ch.vel.set(0, 0, 0);
    }
    this._emitSurvival();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('vice:player-wasted'));
    }
    this.onCreditsChange?.(-100);
    this._wantedRef?.setWantedLevel?.(0);
    if (this.onPlayerDeath) {
      this.onPlayerDeath();
    } else {
      this._missionsRef?.onPlayerWasted?.();
    }
    this._missionsRef?.failActiveMission?.('WASTED');
    for (const h of this._hostiles) {
      this._disposeHostile(h);
    }
    this._hostiles.length = 0;
  }

  _finishWastedRespawn() {
    this.wastedTimer = 0;
    if (this._wastedOverlay) {
      this._wastedOverlay.style.display = 'none';
    }
    this.health = 100;
    this.armor = Math.max(this.armor, 25);
    this.energy = 100;
    this.stamina = 100;

    const ch = this._playerRef?.getActive?.();
    if (ch) {
      ch.dead = false;
      ch.vy = 0;
      ch.grounded = true;
      if (ch.pivot && !ch.inVehicle) {
        const groundY = this._sampleGround(HOSPITAL_SPAWN.x, HOSPITAL_SPAWN.z);
        ch.pivot.position.set(HOSPITAL_SPAWN.x, groundY + 0.15, HOSPITAL_SPAWN.z);
      }
      ch.vel?.set?.(0, 0, 0);
    }
    this._emitSurvival();
    this._refreshHUD();
  }

  startReload() {
    const def = WEAPON_DEFS[this.currentSlot];
    if (!def || def.isMelee || this.reloading) return;
    const st = this.ammo[this.currentSlot];
    if (st.mag >= def.magSize || st.reserve <= 0) return;
    this.reloading = true;
    this.reloadTimer = def.reloadTime;
    this._refreshHUD();
  }

  _finishReload() {
    const def = WEAPON_DEFS[this.currentSlot];
    const st = this.ammo[this.currentSlot];
    if (!def || !st) return;
    const need = def.magSize - st.mag;
    const take = Math.min(need, st.reserve);
    st.mag += take;
    st.reserve -= take;
    this.reloading = false;
    this.reloadTimer = 0;
    this._refreshHUD();
  }

  _getAudioContext() {
    if (typeof window === 'undefined') return null;
    if (!this._audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) this._audioCtx = new Ctx();
    }
    if (this._audioCtx?.state === 'suspended') {
      this._audioCtx.resume().catch(() => {});
    }
    return this._audioCtx;
  }

  _playGunshotSound(slot) {
    const ctx = this._getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dur = slot === 3 ? 0.24 : slot === 5 ? 0.34 : 0.14;
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * (slot === 5 ? 0.32 : 0.2)));
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(slot === 3 ? 1100 : slot === 5 ? 1600 : 2100, now);
    filter.frequency.exponentialRampToValueAtTime(220, now + dur);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(slot === 5 ? 0.42 : slot === 3 ? 0.38 : 0.28, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(filter).connect(gain).connect(ctx.destination);
    src.start(now);

    const thump = ctx.createOscillator();
    const tGain = ctx.createGain();
    thump.type = 'triangle';
    thump.frequency.setValueAtTime(slot === 5 ? 135 : 170, now);
    thump.frequency.exponentialRampToValueAtTime(38, now + 0.09);
    tGain.gain.setValueAtTime(0.32, now);
    tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    thump.connect(tGain).connect(ctx.destination);
    thump.start(now);
    thump.stop(now + 0.11);
  }

  _playExplosionSound() {
    const ctx = this._getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dur = 0.75;
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.35));
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(520, now);
    lp.frequency.exponentialRampToValueAtTime(75, now + dur);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.55, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(lp).connect(gain).connect(ctx.destination);
    src.start(now);
  }

  _playHitImpactSound() {
    const ctx = this._getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(110, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.09);
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  _spawnTracer(start, end, colorHex = '#ffe28a') {
    const slot = this._tracerPool.find((t) => !t.inUse) || this._tracerPool[0];
    if (!slot) return;
    if (!slot.inUse) {
      slot.inUse = true;
      this._activeTracers.push(slot);
    }
    const attr = slot.geo.attributes.position;
    attr.setXYZ(0, start.x, start.y, start.z);
    attr.setXYZ(1, end.x, end.y, end.z);
    attr.needsUpdate = true;
    slot.mat.color.set(colorHex);
    slot.mat.opacity = 0.92;
    slot.age = 0;
    slot.life = 0.085;
    slot.line.visible = true;
  }

  _spawnShellCasing(origin, rightVec) {
    const slot = this._shellPool.find((s) => !s.inUse) || this._shellPool[0];
    if (!slot) return;
    if (!slot.inUse) {
      slot.inUse = true;
      this._activeShells.push(slot);
    }
    slot.mesh.position.copy(origin);
    slot.mesh.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
    slot.mesh.visible = true;
    slot.vx = rightVec.x * (1.8 + Math.random() * 1.1) + (Math.random() - 0.5) * 0.5;
    slot.vy = 1.9 + Math.random() * 1.1;
    slot.vz = rightVec.z * (1.8 + Math.random() * 1.1) + (Math.random() - 0.5) * 0.5;
    slot.rx = (Math.random() - 0.5) * 24;
    slot.ry = (Math.random() - 0.5) * 24;
    slot.age = 0;
    slot.life = 1.6;
  }

  _acquireParticle() {
    const slot = this._particlePool.find((p) => !p.inUse) || this._particlePool[0];
    if (!slot) return null;
    if (!slot.inUse) {
      slot.inUse = true;
      this._activeParticles.push(slot);
    }
    return slot;
  }

  _orientDecalToNormal(decal, normal) {
    const n = normal ? normal.clone().normalize() : new THREE.Vector3(0, 1, 0);
    decal.quaternion.setFromUnitVectors(this._zAxis, n);
    this._tmpQuatSpin.setFromAxisAngle(this._zAxis, Math.random() * Math.PI * 2);
    decal.quaternion.multiply(this._tmpQuatSpin);
  }

  _spawnImpactDecal(hitPos, hitNormal, surfaceType) {
    if (surfaceType !== 'concrete' && surfaceType !== 'metal') return;
    const n = hitNormal ? hitNormal.clone().normalize() : new THREE.Vector3(0, 1, 0);
    const placedPos = hitPos.clone().addScaledVector(n, 0.018);

    // Deduplicate overlapping bullet-hole decals (e.g. shotgun pellets hitting same spot)
    for (let i = 0; i < this._decalPool.length; i++) {
      const existing = this._decalPool[i];
      if (existing.visible && existing.position.distanceToSquared(placedPos) < 0.0036) {
        return;
      }
    }

    const decal = this._decalPool[this._decalCursor];
    this._decalCursor = (this._decalCursor + 1) % this._decalPool.length;
    if (!decal) return;
    decal.material = surfaceType === 'metal' ? this._decalMatMetal : this._decalMatConcrete;
    decal.position.copy(placedPos);
    this._orientDecalToNormal(decal, n);
    decal.scale.setScalar(0.75 + Math.random() * 0.55);
    decal.visible = true;
  }

  _spawnFloorBloodDecal(hitPos) {
    const floorY = this._sampleGround(hitPos.x, hitPos.z);
    const placedPos = new THREE.Vector3(hitPos.x, floorY + 0.022, hitPos.z);

    for (let i = 0; i < this._bloodDecalPool.length; i++) {
      const existing = this._bloodDecalPool[i];
      if (existing.visible && existing.position.distanceToSquared(placedPos) < 0.04) {
        return;
      }
    }

    const decal = this._bloodDecalPool[this._bloodDecalCursor];
    this._bloodDecalCursor = (this._bloodDecalCursor + 1) % this._bloodDecalPool.length;
    if (!decal) return;
    decal.position.copy(placedPos);
    this._orientDecalToNormal(decal, this._upAxis);
    decal.scale.setScalar(0.7 + Math.random() * 0.65);
    decal.visible = true;
  }

  emitSurfaceImpact(hitPos, hitNormal, surfaceType = 'concrete') {
    const normal = hitNormal ? hitNormal.clone().normalize() : new THREE.Vector3(0, 1, 0);
    this._spawnImpactDecal(hitPos, normal, surfaceType);
    if (surfaceType === 'flesh') {
      this._spawnFloorBloodDecal(hitPos);
    }

    if (surfaceType === 'water') {
      for (let i = 0; i < 8; i++) {
        const p = this._acquireParticle();
        if (!p) break;
        const a = Math.random() * Math.PI * 2;
        const spd = 0.8 + Math.random() * 2.0;
        p.mesh.geometry = this._splashGeo;
        p.mat.color.set('#d6f4ff');
        p.mat.opacity = 0.78;
        p.mesh.position.copy(hitPos);
        p.baseScale = 0.9;
        p.growScale = 1.6;
        p.fadeAlpha = 0.78;
        p.mesh.scale.setScalar(p.baseScale);
        p.mesh.visible = true;
        p.vx = Math.cos(a) * spd;
        p.vy = 2.0 + Math.random() * 2.6;
        p.vz = Math.sin(a) * spd;
        p.gravity = 11.0;
        p.age = 0;
        p.life = 0.45;
        p.isDust = true;
      }
      return;
    }

    if (surfaceType === 'metal') {
      for (let i = 0; i < 8; i++) {
        const p = this._acquireParticle();
        if (!p) break;
        p.mesh.geometry = this._sparkGeo;
        p.mat.color.set('#ffcb52');
        p.mat.opacity = 0.95;
        p.mesh.position.copy(hitPos).addScaledVector(normal, 0.03);
        p.mesh.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
        p.baseScale = 0.9;
        p.growScale = 0;
        p.fadeAlpha = 0.95;
        p.mesh.scale.setScalar(p.baseScale);
        p.mesh.visible = true;
        p.vx = normal.x * (2.5 + Math.random() * 3.5) + (Math.random() - 0.5) * 3.2;
        p.vy = 1.4 + Math.random() * 3.2;
        p.vz = normal.z * (2.5 + Math.random() * 3.5) + (Math.random() - 0.5) * 3.2;
        p.gravity = 14.0;
        p.age = 0;
        p.life = 0.28 + Math.random() * 0.14;
        p.isDust = false;
      }
      return;
    }

    const count = surfaceType === 'flesh' ? 4 : 7;
    for (let i = 0; i < count; i++) {
      const p = this._acquireParticle();
      if (!p) break;
      p.mesh.geometry = this._chipGeo;
      p.mat.color.set(surfaceType === 'flesh' ? '#9e262b' : '#8c887e');
      p.mat.opacity = 0.92;
      p.mesh.position.copy(hitPos).addScaledVector(normal, 0.03);
      p.baseScale = 0.5 + Math.random() * 0.65;
      p.growScale = 0;
      p.fadeAlpha = 0.92;
      p.mesh.scale.setScalar(p.baseScale);
      p.mesh.visible = true;
      p.vx = normal.x * (1.6 + Math.random() * 2.4) + (Math.random() - 0.5) * 2.4;
      p.vy = 1.1 + Math.random() * 2.2;
      p.vz = normal.z * (1.6 + Math.random() * 2.4) + (Math.random() - 0.5) * 2.4;
      p.gravity = 13.5;
      p.age = 0;
      p.life = 0.45 + Math.random() * 0.22;
      p.isDust = false;
    }
    for (let i = 0; i < 4; i++) {
      const p = this._acquireParticle();
      if (!p) break;
      p.mesh.geometry = this._dustGeo;
      p.mat.color.set('#c8c3b8');
      p.mat.opacity = 0.52;
      p.mesh.position.copy(hitPos).addScaledVector(normal, 0.06);
      p.baseScale = 0.55;
      p.growScale = 2.0;
      p.fadeAlpha = 0.52;
      p.mesh.scale.setScalar(p.baseScale);
      p.mesh.visible = true;
      p.vx = normal.x * 0.6 + (Math.random() - 0.5) * 0.9;
      p.vy = 0.4 + Math.random() * 0.7;
      p.vz = normal.z * 0.6 + (Math.random() - 0.5) * 0.9;
      p.gravity = -0.3;
      p.age = 0;
      p.life = 0.42;
      p.isDust = true;
    }
  }

  triggerHeliShotDown(wHeli) {
    if (!wHeli?.root || !wHeli.root.visible) return;
    const pos = wHeli.root.position.clone();
    this._playExplosionSound();
    this._explosionLight.position.copy(pos);
    this._explosionLight.intensity = 120;
    this._explosionLightTimer = 0.45;

    for (let i = 0; i < 20; i++) {
      const p = this._acquireParticle();
      if (!p) break;
      const isFire = i < 12;
      p.mesh.geometry = isFire ? this._fireballGeo : this._dustGeo;
      p.mat.color.set(isFire ? (i % 2 === 0 ? '#ff6a18' : '#ffd248') : '#383838');
      p.mat.opacity = isFire ? 0.92 : 0.68;
      p.mesh.position.copy(pos).add(
        new THREE.Vector3((Math.random() - 0.5) * 2.6, (Math.random() - 0.5) * 1.5, (Math.random() - 0.5) * 2.6)
      );
      p.baseScale = isFire ? 1.8 : 2.6;
      p.growScale = isFire ? 3.5 : 4.5;
      p.fadeAlpha = isFire ? 0.92 : 0.68;
      p.mesh.scale.setScalar(p.baseScale);
      p.mesh.visible = true;
      p.vx = (Math.random() - 0.5) * 14;
      p.vy = (Math.random() - 0.2) * 10;
      p.vz = (Math.random() - 0.5) * 14;
      p.gravity = isFire ? 2.5 : -1.4;
      p.age = 0;
      p.life = isFire ? 0.75 + Math.random() * 0.35 : 1.3 + Math.random() * 0.5;
      p.isDust = true;
    }

    const wanted = this._wantedRef || (typeof window !== 'undefined' ? window.__policeSystem : null);
    if (wanted?.onHelicopterShotDown) {
      wanted.onHelicopterShotDown(35.0, wHeli);
    } else {
      wHeli.hp = 240;
      wHeli.spawnedForStars = false;
      wHeli.root.visible = false;
    }
    this.onCreditsChange?.(500);
    if (typeof window !== 'undefined') {
      const remainingHelis = (wanted?.helis || []).filter((h) => h && h !== wHeli && h.root?.visible).length;
      const msg = remainingHelis > 0
        ? 'VCPD CHOPPER SHOT DOWN! +$500 · SECOND UNIT STILL IN PURSUIT'
        : 'VCPD CHOPPER SHOT DOWN! +$500 · 35s AIRSPACE CLEAR';
      window.dispatchEvent(new CustomEvent('vice:hud-toast', { detail: { message: msg } }));
    }
  }

  _raycastBoxObstacles(origin, dir, maxDist, minT = 0.4) {
    let closest = null;
    for (let i = 0; i < this.boxObstacles.length; i++) {
      const b = this.boxObstacles[i];
      if (!b || b.__isRoadblock) continue;
      const minY = b.minY ?? 0;
      const maxY = b.maxY ?? 24;

      let tMin = minT;
      let tMax = maxDist;
      const hitNormal = new THREE.Vector3();

      if (Math.abs(dir.x) < 1e-6) {
        if (origin.x < b.minX || origin.x > b.maxX) continue;
      } else {
        const inv = 1 / dir.x;
        let t1 = (b.minX - origin.x) * inv;
        let t2 = (b.maxX - origin.x) * inv;
        let nx = -1;
        if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; nx = 1; }
        if (t1 > tMin) { tMin = t1; hitNormal.set(nx, 0, 0); }
        tMax = Math.min(tMax, t2);
        if (tMin > tMax) continue;
      }

      if (Math.abs(dir.y) < 1e-6) {
        if (origin.y < minY || origin.y > maxY) continue;
      } else {
        const invY = 1 / dir.y;
        let ty1 = (minY - origin.y) * invY;
        let ty2 = (maxY - origin.y) * invY;
        let ny = -1;
        if (ty1 > ty2) { const tmp = ty1; ty1 = ty2; ty2 = tmp; ny = 1; }
        if (ty1 > tMin) { tMin = ty1; hitNormal.set(0, ny, 0); }
        tMax = Math.min(tMax, ty2);
        if (tMin > tMax) continue;
      }

      if (Math.abs(dir.z) < 1e-6) {
        if (origin.z < b.minZ || origin.z > b.maxZ) continue;
      } else {
        const invZ = 1 / dir.z;
        let tz1 = (b.minZ - origin.z) * invZ;
        let tz2 = (b.maxZ - origin.z) * invZ;
        let nz = -1;
        if (tz1 > tz2) { const tmp = tz1; tz1 = tz2; tz2 = tmp; nz = 1; }
        if (tz1 > tMin) { tMin = tz1; hitNormal.set(0, 0, nz); }
        tMax = Math.min(tMax, tz2);
        if (tMin > tMax) continue;
      }

      if (tMin >= minT && tMin <= maxDist && (!closest || tMin < closest.distance)) {
        closest = {
          distance: tMin,
          point: origin.clone().addScaledVector(dir, tMin),
          normal: hitNormal.lengthSq() > 0 ? hitNormal : dir.clone().negate(),
        };
      }
    }
    return closest;
  }

  _hasLineOfSight(origin, target) {
    const dir = this._tmpDir.subVectors(target, origin);
    const dist = dir.length();
    if (dist < 0.35) return true;
    dir.divideScalar(dist);

    if (this.boxObstacles.length > 0) {
      const bHit = this._raycastBoxObstacles(origin, dir, dist - 0.35, 0.25);
      if (bHit) return false;
    }
    if (this.occluders.length > 0) {
      this._raycaster.set(origin, dir);
      this._raycaster.near = 0.25;
      this._raycaster.far = dist - 0.35;
      const hits = this._raycaster.intersectObjects(this.occluders, true);
      if (hits.length > 0) return false;
    }
    return true;
  }

  _fireEquippedGun(ch) {
    const def = WEAPON_DEFS[this.currentSlot];
    const st = this.ammo[this.currentSlot];
    if (!def || def.isMelee || this.reloading || !this.camera) return;
    if (st.mag <= 0) {
      if (st.reserve > 0) this.startReload();
      return;
    }

    st.mag -= 1;
    this.fireCooldown = def.fireRate;
    this.recoilAmount = Math.min(1.0, this.recoilAmount + def.recoilKick * 3.5);
    this.recoilPitchOffset = Math.min(0.18, this.recoilPitchOffset + def.recoilPitch);

    this._playGunshotSound(this.currentSlot);

    this._weaponGroup.updateMatrixWorld(true);
    const muzzleWorld = this._muzzleTipLocal.clone().applyMatrix4(this._weaponGroup.matrixWorld);
    if (!this._attachedHandBone) {
      muzzleWorld.set(ch.pivot.position.x, ch.pivot.position.y + 1.38, ch.pivot.position.z);
    }

    this._muzzleLight.position.copy(muzzleWorld);
    this._muzzleLight.intensity = 18;
    this._muzzleFlashMesh.visible = true;
    this._muzzleFlashMesh.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    this._muzzleFlashTimer = 0.045;

    const camRight = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion).normalize();
    this._spawnShellCasing(muzzleWorld, camRight);

    const camOrigin = this.camera.position.clone();
    const camDir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
    const flatYaw = Math.atan2(camDir.x, camDir.z);
    ch.yaw = flatYaw;
    ch.pivot.rotation.y = flatYaw;

    const fireOrigin = new THREE.Vector3(
      ch.pivot.position.x + Math.sin(flatYaw) * 0.45,
      ch.pivot.position.y + 1.42,
      ch.pivot.position.z + Math.cos(flatYaw) * 0.45
    );

    const camToPlayer = camOrigin.distanceTo(fireOrigin);
    let aimPoint = fireOrigin.clone().addScaledVector(camDir, def.range);

    let aimBestDist = def.range + camToPlayer;
    if (this.occluders.length > 0) {
      this._raycaster.set(camOrigin, camDir);
      this._raycaster.near = camToPlayer + 0.85;
      this._raycaster.far = aimBestDist;
      const camHits = this._raycaster.intersectObjects(this.occluders, true);
      if (camHits.length > 0) {
        const candidate = camHits[0].point;
        if (this._tmpA.subVectors(candidate, fireOrigin).dot(camDir) > 0.5) {
          aimBestDist = camHits[0].distance;
          aimPoint.copy(candidate);
        }
      }
    }
    if (this.boxObstacles.length > 0) {
      const bAim = this._raycastBoxObstacles(camOrigin, camDir, aimBestDist, camToPlayer + 0.85);
      if (bAim && bAim.distance < aimBestDist && this._tmpA.subVectors(bAim.point, fireOrigin).dot(camDir) > 0.5) {
        aimPoint.copy(bAim.point);
      }
    }

    const baseShotDir = aimPoint.sub(fireOrigin).normalize();
    const wanted = this._wantedRef || (typeof window !== 'undefined' ? window.__policeSystem : null);

    if (wanted && wanted.stars === 0) {
      wanted.registerGunfire?.(ch.pivot.position);
    }
    if (typeof window !== 'undefined') {
      const shotPos = ch.pivot.position.clone();
      window.dispatchEvent(new CustomEvent('vice:gunshot', { detail: { position: shotPos, slot: this.currentSlot, weapon: def.id } }));
      window.dispatchEvent(new CustomEvent('vice:gunfire', { detail: { position: shotPos } }));
    }

    const crowdNpcs = this._crowdRef?.npcs || [];
    const trafficCars = this._trafficRef?.vehicles || [];
    const policeCruisers = wanted?.cruisers || [];
    const heliList = wanted?.helis || (wanted?.heli ? [wanted.heli] : []);
    const shorelineX = Number.isFinite(WORLD.beachShoreline) ? WORLD.beachShoreline : 85.0;

    for (let p = 0; p < def.pellets; p++) {
      const spreadScale = this.isAiming ? def.spread * 0.45 : def.spread;
      const shotDir = baseShotDir.clone();
      shotDir.x += (Math.random() - 0.5) * spreadScale * 2;
      shotDir.y += (Math.random() - 0.5) * spreadScale * 2;
      shotDir.z += (Math.random() - 0.5) * spreadScale * 2;
      shotDir.normalize();

      let bestDist = def.range;
      let hitPoint = fireOrigin.clone().addScaledVector(shotDir, def.range);
      let hitNormal = shotDir.clone().negate();
      let hitType = 'none';
      let hitTarget = null;

      if (this.occluders.length > 0) {
        this._raycaster.set(fireOrigin, shotDir);
        this._raycaster.near = 0.35;
        this._raycaster.far = bestDist;
        const hits = this._raycaster.intersectObjects(this.occluders, true);
        if (hits.length > 0) {
          bestDist = hits[0].distance;
          hitPoint.copy(hits[0].point);
          hitNormal = hits[0].face?.normal
            ? hits[0].face.normal.clone().transformDirection(hits[0].object.matrixWorld).normalize()
            : shotDir.clone().negate();
          hitType = 'concrete';
        }
      }

      if (this.boxObstacles.length > 0) {
        const bHit = this._raycastBoxObstacles(fireOrigin, shotDir, bestDist);
        if (bHit && bHit.distance < bestDist) {
          bestDist = bHit.distance;
          hitPoint.copy(bHit.point);
          hitNormal.copy(bHit.normal);
          hitType = 'concrete';
        }
      }

      if (shotDir.y < -0.01) {
        const tWater = (0.0 - fireOrigin.y) / shotDir.y;
        if (tWater > 0.4 && tWater < bestDist) {
          const wx = fireOrigin.x + shotDir.x * tWater;
          const wz = fireOrigin.z + shotDir.z * tWater;
          if (wx >= shorelineX) {
            bestDist = tWater;
            hitPoint.set(wx, 0.02, wz);
            hitNormal.set(0, 1, 0);
            hitType = 'water';
          }
        }
      }

      const checkCars = (list, isPolice) => {
        for (let i = 0; i < list.length; i++) {
          const car = list[i];
          if (!car?.root) continue;
          const cp = car.root.position;
          const toCar = this._tmpA.set(cp.x - fireOrigin.x, (cp.y + 0.75) - fireOrigin.y, cp.z - fireOrigin.z);
          const proj = toCar.dot(shotDir);
          if (proj < 0.5 || proj > bestDist) continue;
          const closest = fireOrigin.clone().addScaledVector(shotDir, proj);
          const dSq = closest.distanceToSquared(new THREE.Vector3(cp.x, cp.y + 0.75, cp.z));
          if (dSq < 1.55 * 1.55) {
            bestDist = proj;
            hitPoint.copy(closest);
            hitNormal.subVectors(closest, cp).normalize();
            hitType = 'metal';
            hitTarget = { kind: isPolice ? 'police_car' : 'traffic_car', obj: car };
          }
        }
      };
      checkCars(trafficCars, false);
      checkCars(policeCruisers, true);

      // Independently raycast against ALL active VCPD helicopters (helis[0] and helis[1])
      for (let hi = 0; hi < heliList.length; hi++) {
        const wHeli = heliList[hi];
        if (!wHeli?.root?.visible || (wHeli.hp ?? 240) <= 0) continue;
        const hp = wHeli.root.position;
        const toHeli = this._tmpA.set(hp.x - fireOrigin.x, hp.y - fireOrigin.y, hp.z - fireOrigin.z);
        const proj = toHeli.dot(shotDir);
        if (proj >= 1.0 && proj <= bestDist) {
          const closest = fireOrigin.clone().addScaledVector(shotDir, proj);
          if (closest.distanceToSquared(hp) < 4.4 * 4.4) {
            bestDist = proj;
            hitPoint.copy(closest);
            hitNormal.subVectors(closest, hp).normalize();
            hitType = 'metal';
            hitTarget = { kind: 'police_heli', obj: wHeli };
          }
        }
      }

      const checkPedList = (list, isHostile) => {
        for (let i = 0; i < list.length; i++) {
          const npc = list[i];
          const pos = npc?.pivot?.position;
          if (!pos || npc.dead) continue;
          if (!isHostile && (npc.isStoryNpc || npc.protected || npc.invulnerable)) continue;

          const center = new THREE.Vector3(pos.x, pos.y + 1.05, pos.z);
          const toNpc = this._tmpA.subVectors(center, fireOrigin);
          const proj = toNpc.dot(shotDir);
          if (proj < 0.5 || proj > bestDist) continue;
          const closest = fireOrigin.clone().addScaledVector(shotDir, proj);
          if (closest.distanceToSquared(center) < 0.52 * 0.52) {
            bestDist = proj;
            hitPoint.copy(closest);
            hitNormal.copy(shotDir).negate();
            hitType = 'flesh';
            hitTarget = { kind: isHostile ? 'hostile' : 'npc', obj: npc };
          }
        }
      };
      checkPedList(crowdNpcs, false);
      checkPedList(this._hostiles, true);

      const mHit = this._missionsRef?.damageTargetAtRay?.(fireOrigin, shotDir, bestDist, def.damage);
      if (mHit && mHit.dist < bestDist) {
        bestDist = mHit.dist;
        hitPoint.copy(mHit.point);
        hitNormal.copy(shotDir).negate();
        hitType = 'flesh';
        this.hitMarkerTimer = 0.14;
      }

      this._spawnTracer(muzzleWorld, hitPoint, this.currentSlot === 5 ? '#ffdf8c' : '#ffd26a');

      if (hitType !== 'none') {
        this.emitSurfaceImpact(hitPoint, hitNormal, hitType);
      }

      if (hitTarget) {
        this.hitMarkerTimer = 0.14;
        if (hitTarget.kind === 'npc' || hitTarget.kind === 'hostile') {
          const npc = hitTarget.obj;
          npc.hp = (npc.hp ?? 100) - def.damage;
          npc.knockbackVel = shotDir.clone().setY(0).normalize().multiplyScalar(5.5);
          npc.staggerTimer = 0.8;
          if (npc.hp <= 0) {
            npc.dead = true;
            npc.pausedTimer = 18.0;
            npc.pivot.rotation.x = -Math.PI * 0.48;
            npc.pivot.position.y += 0.14;
            this.hitMarkerLethal = true;
            if (hitTarget.kind === 'npc') {
              this._escalateWantedForCivilianAttack(wanted, true);
            }
          } else if (hitTarget.kind === 'npc') {
            this._escalateWantedForCivilianAttack(wanted, false);
          }
        } else if (hitTarget.kind === 'police_car' || hitTarget.kind === 'police_heli') {
          if (wanted && wanted.stars < 2) {
            wanted.setWantedLevel(2);
          }
          if (hitTarget.kind === 'police_heli') {
            hitTarget.obj.hp = (hitTarget.obj.hp ?? 240) - def.damage;
            if (hitTarget.obj.hp <= 0) {
              this.hitMarkerLethal = true;
              this.triggerHeliShotDown(hitTarget.obj);
            }
          }
        } else if (hitTarget.kind === 'traffic_car') {
          hitTarget.obj.speed = Math.min(26, hitTarget.obj.speed + 8);
          if (wanted && wanted.stars < 1) {
            wanted.setWantedLevel(1);
          }
        }
      }
    }

    if (st.mag === 0 && st.reserve > 0) {
      this.startReload();
    }
    this._refreshHUD();
  }

  _resolveHostileDonorRig() {
    const policeMale = getRocketboxRoleRig('police_male');
    if (policeMale && policeMale.hasSkeleton && !isMannequinRig(policeMale)) return policeMale;
    const policeFemale = getRocketboxRoleRig('police_female');
    if (policeFemale && policeFemale.hasSkeleton && !isMannequinRig(policeFemale)) return policeFemale;

    const crowdRigs = (this._crowdRef?.baseRigs || []).filter((r) => r && r.hasSkeleton && !isMannequinRig(r));
    if (crowdRigs.length > 0) {
      return crowdRigs.find((r) => !/female|woman|girl|lucia|michelle/i.test(`${r.name} ${r.url}`)) || crowdRigs[0];
    }
    return getCachedMaleDonorRig() || getCachedCrowdDonorRig();
  }

  spawnHostileGunman(pos, { kind = 'swat', hp = 110 } = {}) {
    const donor = this._resolveHostileDonorRig();
    if (!donor) return null;

    const palette = kind === 'swat'
      ? {
          skin: '#c48660',
          jacket: '#141a26',
          shirt: '#1c2434',
          pants: '#111620',
          shoe: '#0e1016',
          hair: '#141110',
          cap: '#111620',
          stubbleAmount: 0.6,
        }
      : {
          skin: '#b87652',
          jacket: '#7a252d',
          shirt: '#1e1e24',
          pants: '#1a1e28',
          shoe: '#14161c',
          hair: '#16110f',
          cap: '#54181e',
          stubbleAmount: 0.5,
        };

    const clone = cloneCharacterRig(donor, {
      allowProtagonistClone: false,
      attachAccessories: !/police/i.test(`${donor.name} ${donor.url}`),
      customPalette: palette,
      roleKey: kind === 'swat' ? 'vcpd_swat' : 'hostile_enforcer',
    });
    clone.pivot.position.copy(pos);
    clone.pivot.name = kind === 'swat' ? 'VCPDSwatOfficer' : 'HostileEnforcer';
    this.scene.add(clone.pivot);

    const scaleInv = 1 / Math.max(0.01, clone.pivot.children[0]?.scale?.y || 1);
    const gun = new THREE.Group();
    const gunMat = new THREE.MeshStandardMaterial({ color: '#14171d', roughness: 0.35, metalness: 0.8 });
    const recGeo = new THREE.BoxGeometry(0.045 * scaleInv, 0.08 * scaleInv, 0.36 * scaleInv);
    const barGeo = new THREE.CylinderGeometry(0.012 * scaleInv, 0.012 * scaleInv, 0.32 * scaleInv, 6);
    barGeo.rotateX(Math.PI * 0.5);
    const rec = new THREE.Mesh(recGeo, gunMat);
    const bar = new THREE.Mesh(barGeo, gunMat);
    bar.position.set(0, 0.015 * scaleInv, 0.3 * scaleInv);
    gun.add(rec, bar);
    gun.position.set(0, 0.04 * scaleInv, 0.08 * scaleInv);
    const hand = clone.boneMap?.rightHand || clone.boneMap?.rightLowerArm;
    if (hand) hand.add(gun);

    const animator = new CharacterAnimator(clone.pivot, clone.clips);
    animator.play('idle', { fadeDuration: 0, timeScale: 1 });

    const h = {
      clone,
      animator,
      pivot: clone.pivot,
      kind,
      hp,
      dead: false,
      fireTimer: 0.8 + Math.random() * 1.1,
      strafeDir: Math.random() > 0.5 ? 1 : -1,
      propDisposables: [gunMat, recGeo, barGeo],
    };
    this._hostiles.push(h);
    return h;
  }

  _disposeHostile(h) {
    if (!h) return;
    h.animator?.dispose?.();
    h.clone?.dispose?.();
    if (Array.isArray(h.propDisposables)) {
      for (const r of h.propDisposables) r?.dispose?.();
    }
    this.scene.remove(h.pivot);
  }

  _updateHostileGunfights(dt, playerPos, inVehicle) {
    if (this.wastedTimer > 0 || this.health <= 0) return;

    const wantedStars = this._wantedRef?.stars || 0;
    if (wantedStars >= 3 && this._hostiles.length < Math.min(4, wantedStars - 1)) {
      const angle = Math.random() * Math.PI * 2;
      const spawnDist = 26 + Math.random() * 12;
      const sx = THREE.MathUtils.clamp(playerPos.x + Math.cos(angle) * spawnDist, WORLD.bounds.minX + 4, Math.min(WORLD.bounds.maxX - 8, 56));
      const sz = THREE.MathUtils.clamp(playerPos.z + Math.sin(angle) * spawnDist, WORLD.bounds.minZ + 4, WORLD.bounds.maxZ - 4);
      const sy = this._sampleGround(sx, sz);
      this.spawnHostileGunman(new THREE.Vector3(sx, sy, sz), { kind: 'swat', hp: 110 });
    }

    for (let i = this._hostiles.length - 1; i >= 0; i--) {
      const h = this._hostiles[i];
      if (!h) continue;
      if (h.dead) {
        h.fireTimer -= dt;
        if (h.fireTimer < -6) {
          this._disposeHostile(h);
          this._hostiles.splice(i, 1);
        }
        continue;
      }

      if (wantedStars === 0 && h.kind === 'swat') {
        this._disposeHostile(h);
        this._hostiles.splice(i, 1);
        continue;
      }

      const toP = new THREE.Vector3().subVectors(playerPos, h.pivot.position);
      toP.y = 0;
      const dist = toP.length();
      if (dist > 85) {
        this._disposeHostile(h);
        this._hostiles.splice(i, 1);
        continue;
      }

      const yaw = Math.atan2(toP.x, toP.z);
      h.pivot.rotation.y = yaw;

      let moving = false;
      if (dist > 14) {
        toP.divideScalar(dist);
        h.pivot.position.addScaledVector(toP, 3.2 * dt);
        moving = true;
      } else if (dist > 5) {
        const right = new THREE.Vector3(toP.z, 0, -toP.x).normalize();
        h.pivot.position.addScaledVector(right, h.strafeDir * 1.6 * dt);
        moving = true;
      }

      const gy = this._sampleGround(h.pivot.position.x, h.pivot.position.z);
      if (Number.isFinite(gy)) {
        h.pivot.position.y = THREE.MathUtils.lerp(h.pivot.position.y, gy, Math.min(1, dt * 12));
      }

      h.animator?.play(moving ? 'walk' : 'idle', { fadeDuration: 0.2, timeScale: moving ? 1.15 : 1.0 });
      h.animator?.update(dt);

      h.fireTimer -= dt;
      if (h.fireTimer <= 0 && dist < 48) {
        h.fireTimer = 0.85 + Math.random() * 0.9;
        const origin = new THREE.Vector3(h.pivot.position.x, h.pivot.position.y + 1.25, h.pivot.position.z);
        const target = new THREE.Vector3(
          playerPos.x + (Math.random() - 0.5) * 1.6,
          playerPos.y + 1.15 + (Math.random() - 0.5) * 0.7,
          playerPos.z + (Math.random() - 0.5) * 1.6
        );

        if (this._hasLineOfSight(origin, target)) {
          this._spawnTracer(origin, target, '#ff6452');
          this._playGunshotSound(2);

          const hitChance = inVehicle ? 0.16 : 0.34;
          if (Math.random() < hitChance) {
            this.applyDamage(inVehicle ? 5 : 9, h.pivot.position);
            if (this.wastedTimer > 0 || this.health <= 0) return;
          }
        }
      }
    }
  }

  _updateEffects(dt) {
    if (this._muzzleFlashTimer > 0) {
      this._muzzleFlashTimer -= dt;
      if (this._muzzleFlashTimer <= 0) {
        this._muzzleLight.intensity = 0;
        this._muzzleFlashMesh.visible = false;
      }
    }

    if (this._explosionLightTimer > 0) {
      this._explosionLightTimer -= dt;
      this._explosionLight.intensity = Math.max(0, (this._explosionLightTimer / 0.45) * 120);
    }

    for (let i = this._activeTracers.length - 1; i >= 0; i--) {
      const tr = this._activeTracers[i];
      tr.age += dt;
      if (tr.age >= tr.life) {
        tr.line.visible = false;
        tr.inUse = false;
        this._activeTracers.splice(i, 1);
      } else {
        tr.mat.opacity = 1 - tr.age / tr.life;
      }
    }

    for (let i = this._activeShells.length - 1; i >= 0; i--) {
      const s = this._activeShells[i];
      s.age += dt;
      if (s.age >= s.life) {
        s.mesh.visible = false;
        s.inUse = false;
        this._activeShells.splice(i, 1);
        continue;
      }
      s.vy -= 14.5 * dt;
      s.mesh.position.x += s.vx * dt;
      s.mesh.position.y += s.vy * dt;
      s.mesh.position.z += s.vz * dt;
      s.mesh.rotation.x += s.rx * dt;
      s.mesh.rotation.y += s.ry * dt;
      const floorY = this._sampleGround(s.mesh.position.x, s.mesh.position.z) + 0.015;
      if (s.mesh.position.y < floorY) {
        s.mesh.position.y = floorY;
        s.vy = Math.abs(s.vy) * 0.35;
        s.vx *= 0.65;
        s.vz *= 0.65;
      }
    }

    for (let i = this._activeParticles.length - 1; i >= 0; i--) {
      const p = this._activeParticles[i];
      p.age += dt;
      if (p.age >= p.life) {
        p.mesh.visible = false;
        p.inUse = false;
        this._activeParticles.splice(i, 1);
        continue;
      }
      p.vy -= p.gravity * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      if (p.isDust) {
        const t = p.age / p.life;
        p.mesh.scale.setScalar(p.baseScale + t * p.growScale);
        p.mat.opacity = p.fadeAlpha * (1 - t);
      } else {
        const floorY = this._sampleGround(p.mesh.position.x, p.mesh.position.z) + 0.02;
        if (p.mesh.position.y < floorY) {
          p.mesh.position.y = floorY;
          p.vy = Math.abs(p.vy) * 0.3;
          p.vx *= 0.65;
          p.vz *= 0.65;
        }
      }
    }
  }

  _emitSurvival() {
    if (typeof window !== 'undefined') {
      window.__viceStats = {
        ...(window.__viceStats || {}),
        hp: this.health,
        health: this.health,
        armor: this.armor,
        stamina: this.stamina,
        energy: this.energy,
        dead: this.health <= 0,
      };
    }
    this.onHealthChange?.(this.health);
    if (this.onSurvivalChange) {
      this.onSurvivalChange({
        health: this.health,
        armor: this.armor,
        stamina: this.stamina,
        energy: this.energy,
      });
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('player-survival-change', {
        detail: {
          health: this.health,
          armor: this.armor,
          stamina: this.stamina,
          energy: this.energy,
        },
      }));
    }
  }

  _refreshHUD() {
    if (typeof document === 'undefined') return;
    const def = WEAPON_DEFS[this.currentSlot];
    const st = this.ammo[this.currentSlot];
    const ammoStr = def.isMelee
      ? (this.knucklesOwned ? 'BRASS' : 'MELEE')
      : this.reloading
        ? 'RELOAD'
        : `${st.mag}/${st.reserve}`;

    const wEl = document.getElementById('hud-weapon');
    const aEl = document.getElementById('hud-ammo');
    if (wEl) wEl.textContent = def.shortName;
    if (aEl) aEl.textContent = ammoStr;

    const hpFill = document.getElementById('hud-health-fill');
    const apFill = document.getElementById('hud-armor-fill');
    const stFill = document.getElementById('hud-stamina-fill');
    if (hpFill) hpFill.style.width = `${Math.round((this.health / this.maxHealth) * 100)}%`;
    if (apFill) apFill.style.width = `${Math.round((this.armor / this.maxArmor) * 100)}%`;
    if (stFill) stFill.style.width = `${Math.round((this.stamina / this.maxStamina) * 100)}%`;
  }

  consumeMeleeTrigger() {
    if (this.currentSlot !== 1) return false;
    const fired = this._justPressedLeft;
    this._justPressedLeft = false;
    return fired;
  }

  update(dt, elapsedOrOpts = 0, maybeOpts = {}) {
    const nowStamp = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (nowStamp - this._lastUpdateStamp < 2.0) return;
    this._lastUpdateStamp = nowStamp;

    const opts = (typeof elapsedOrOpts === 'object' && elapsedOrOpts !== null) ? elapsedOrOpts : maybeOpts;
    const character = opts.character || this._playerRef?.getActive?.() || null;
    const driving = Boolean(opts.driving ?? character?.inVehicle) || this._isDrivingOrPiloting();
    const sprinting = Boolean(opts.sprinting ?? character?.isSprinting);
    const menuLocked = Boolean(opts.menuLocked) || this._isUiBlockingCombat();

    this._updateEffects(dt);
    if (this.hitMarkerTimer <= 0) this.hitMarkerLethal = false;

    if (this.wastedTimer > 0) {
      this.wastedTimer -= dt;
      if (this.wastedTimer <= 0) {
        this._finishWastedRespawn();
      }
      return;
    }

    if (character) {
      this.attachToCharacter(character);
      this._weaponGroup.visible = !driving && this.currentSlot > 1;
    }

    if (!menuLocked) {
      if (sprinting && character?.isMoving && !driving) {
        this.stamina = Math.max(0, this.stamina - 16 * dt);
        this.energy = Math.max(0, this.energy - 0.8 * dt);
      } else {
        const regenRate = this.energy > 20 ? 18 : 8;
        this.stamina = Math.min(this.maxStamina, this.stamina + regenRate * dt);
        this.energy = Math.max(0, this.energy - 0.14 * dt);
      }
      if (character) {
        character.health = this.health;
        character.stamina = this.stamina;
        character.armor = this.armor;
        character.energy = this.energy;
      }
    }

    if (this.fireCooldown > 0) this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    if (this.hitMarkerTimer > 0) this.hitMarkerTimer = Math.max(0, this.hitMarkerTimer - dt);
    this.recoilAmount = Math.max(0, this.recoilAmount - dt * 3.8);
    this.recoilPitchOffset = Math.max(0, this.recoilPitchOffset - dt * 0.45);

    if (this.reloading) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        this._finishReload();
      }
    }

    const def = WEAPON_DEFS[this.currentSlot];
    const canAim = !menuLocked && !driving && this.currentSlot > 1;
    this.isAiming = canAim && this._mouseRightDown;
    this.aimBlend = THREE.MathUtils.lerp(this.aimBlend, this.isAiming ? 1 : 0, Math.min(1, dt * 12));

    if (this.camera && !menuLocked) {
      const targetFov = this.isAiming ? def.aimFov : this.baseFov;
      if (Math.abs(this.camera.fov - targetFov) > 0.05) {
        this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, Math.min(1, dt * 12));
        this.camera.updateProjectionMatrix();
      }
    }

    if (!menuLocked && !driving && character && !def.isMelee) {
      const triggerHeld = def.auto ? this._mouseLeftDown : this._justPressedLeft;
      if (triggerHeld && this.fireCooldown <= 0) {
        this._fireEquippedGun(character);
      }
      this._justPressedLeft = false;
    }

    if (this._crosshair) {
      const showCrosshair = !menuLocked && !driving && (this.isAiming || this.currentSlot > 1);
      this._crosshair.style.display = showCrosshair ? 'block' : 'none';
      const spreadPx = Math.round(
        (this.isAiming ? 2 : 7) +
        (character?.isMoving ? 5 : 0) +
        this.recoilAmount * 14
      );
      this._pipTop.style.transform = `translateY(${-spreadPx}px)`;
      this._pipBot.style.transform = `translateY(${spreadPx}px)`;
      this._pipLeft.style.transform = `translateX(${-spreadPx}px)`;
      this._pipRight.style.transform = `translateX(${spreadPx}px)`;
      this._pipDot.style.background = this.hitMarkerTimer > 0 ? '#ff3a4f' : '#ffffff';
      this._pipDot.style.transform = this.hitMarkerTimer > 0 ? 'scale(2.1)' : 'scale(1)';
    }

    if (this._scopeOverlay) {
      this._scopeOverlay.style.display = (this.isAiming && this.currentSlot === 5) ? 'block' : 'none';
    }

    if (character) {
      this._updateHostileGunfights(dt, character.pivot.position, driving);
    }

    this._refreshHUD();
  }

  dispose() {
    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', this._onKeyDown);
      window.removeEventListener('mousedown', this._onMouseDown);
      window.removeEventListener('mouseup', this._onMouseUp);
      window.removeEventListener('blur', this._onBlur);
      document.removeEventListener('visibilitychange', this._onVisibilityChange);
      window.removeEventListener('contextmenu', this._onContextMenu);
      window.removeEventListener('ammu-nation-purchase', this._onAmmuPurchase);
      window.removeEventListener('restaurant-eat', this._onRestaurantEat);
      if (window.__combatSystem === this) window.__combatSystem = null;
    }
    this._crosshair?.remove();
    this._scopeOverlay?.remove();
    this._wastedOverlay?.remove();
    this.scene.remove(this._muzzleLight);
    this.scene.remove(this._explosionLight);

    if (this._weaponGroup.parent) {
      this._weaponGroup.parent.remove(this._weaponGroup);
    }
    for (const res of this._weaponResources) {
      res?.dispose?.();
    }
    this._weaponResources.length = 0;

    for (const tr of this._tracerPool) {
      this.scene.remove(tr.line);
      tr.geo.dispose();
      tr.mat.dispose();
    }
    this._tracerPool.length = 0;
    this._activeTracers.length = 0;
    for (const s of this._shellPool) {
      this.scene.remove(s.mesh);
    }
    this._shellPool.length = 0;
    this._activeShells.length = 0;
    for (const p of this._particlePool) {
      this.scene.remove(p.mesh);
      p.mat.dispose();
    }
    this._particlePool.length = 0;
    this._activeParticles.length = 0;
    for (const d of this._decalPool) {
      this.scene.remove(d);
    }
    this._decalPool.length = 0;
    for (const bd of this._bloodDecalPool) {
      this.scene.remove(bd);
    }
    this._bloodDecalPool.length = 0;
    for (const h of this._hostiles) {
      this._disposeHostile(h);
    }
    this._hostiles.length = 0;

    if (this._audioCtx && this._audioCtx.state !== 'closed') {
      this._audioCtx.close().catch(() => {});
      this._audioCtx = null;
    }

    this._shellGeo.dispose();
    this._shellMat.dispose();
    this._sparkGeo.dispose();
    this._sparkMat.dispose();
    this._chipGeo.dispose();
    this._chipMat.dispose();
    this._dustGeo.dispose();
    this._dustMat.dispose();
    this._splashGeo.dispose();
    this._splashMat.dispose();
    this._fireballGeo.dispose();
    this._fireballMat.dispose();
    this._decalGeo.dispose();
    this._bloodDecalGeo.dispose();
    this._decalMatConcrete.dispose();
    this._decalMatMetal.dispose();
    this._decalMatBlood.dispose();
  }
}
