import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { WORLD } from '../world/WorldLayout.js';

export const WEAPON_DEFS = {
  1: {
    id: 'fists',
    slot: 1,
    name: 'FISTS / MELEE',
    shortName: 'FISTS',
    damage: 24,
    range: 1.35,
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
    damage: 34,
    range: 72,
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
    damage: 18,
    range: 38,
    fireRate: 0.78,
    auto: false,
    pellets: 8,
    spread: 0.072,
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
    damage: 27,
    range: 125,
    fireRate: 0.095,
    auto: true,
    pellets: 1,
    spread: 0.017,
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
    damage: 115,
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

/**
 * Full Armed Combat, Ballistics, Survival & Gunfight AI System:
 * - Weapons 1-5 (Fists, 9mm Pistol, Pump Shotgun, Carbine Rifle, Sniper Rifle)
 * - Right-click over-the-shoulder aim zoom + dynamic crosshair & sniper optic overlay
 * - Left-click fire with 3D muzzle flash, brass shell ejection, bullet tracers,
 *   surface-aware impact particles (concrete chips, metal sparks, water splashes), recoil
 * - Survival meters: Health (100 HP), Body Armor (100 AP), Stamina, Energy/Hunger
 * - Hostile gang & VCPD armed AI gunfights
 */
export class CombatSystem {
  constructor(scene, camera, {
    occluders = [],
    boxObstacles = [],
    obstacles = [],
    onSurvivalChange = null,
    onWeaponChange = null,
  } = {}) {
    this.scene = scene;
    this.camera = camera;
    this.occluders = occluders;
    this.boxObstacles = boxObstacles;
    this.obstacles = obstacles;
    this.onSurvivalChange = onSurvivalChange;
    this.onWeaponChange = onWeaponChange;

    // Survival state
    this.health = 100;
    this.maxHealth = 100;
    this.armor = 100;
    this.maxArmor = 100;
    this.stamina = 100;
    this.maxStamina = 100;
    this.energy = 100;
    this.maxEnergy = 100;

    // Weapon inventory state
    this.currentSlot = 1;
    this.unlocked = { 1: true, 2: true, 3: true, 4: true, 5: true };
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
    this.baseFov = camera?.fov || 62;

    this._mouseLeftDown = false;
    this._mouseRightDown = false;
    this._justPressedLeft = false;

    this._audioCtx = null;
    this._raycaster = new THREE.Raycaster();
    this._tmpA = new THREE.Vector3();
    this._tmpB = new THREE.Vector3();
    this._tmpC = new THREE.Vector3();

    // Pooled VFX
    this._tracers = [];
    this._shells = [];
    this._particles = [];
    this._hostiles = [];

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

    // Muzzle flash light & mesh
    this._muzzleLight = new THREE.PointLight('#ffaa44', 0, 14, 1.8);
    this.scene.add(this._muzzleLight);
    this._muzzleFlashTimer = 0;

    // 3D Weapon models attached to Marcus's hand bone
    this._attachedRigRoot = null;
    this._attachedHandBone = null;
    this._weaponGroup = new THREE.Group();
    this._weaponGroup.name = 'MarcusEquippedWeapon';
    this._weaponMeshes = {};
    this._muzzleTipLocal = new THREE.Vector3(0, 0.05, 0.35);
    this._buildWeaponModels();

    this._crowdRef = null;
    this._wantedRef = null;
    this._trafficRef = null;
    this._physicsRef = null;

    this._buildHUD();
    this._bindEvents();
  }

  setWorldRefs({ crowd, wanted, traffic, physicsWorld, occluders, boxObstacles, obstacles } = {}) {
    if (crowd !== undefined) this._crowdRef = crowd;
    if (wanted !== undefined) this._wantedRef = wanted;
    if (traffic !== undefined) this._trafficRef = traffic;
    if (physicsWorld !== undefined) this._physicsRef = physicsWorld;
    if (occluders !== undefined) this.occluders = occluders;
    if (boxObstacles !== undefined) this.boxObstacles = boxObstacles;
    if (obstacles !== undefined) this.obstacles = obstacles;
  }

  _buildWeaponModels() {
    const gunMetal = new THREE.MeshStandardMaterial({ color: '#1b1f26', metalness: 0.85, roughness: 0.28 });
    const darkPolymer = new THREE.MeshStandardMaterial({ color: '#111317', metalness: 0.2, roughness: 0.72 });
    const woodMat = new THREE.MeshStandardMaterial({ color: '#5c3620', metalness: 0.05, roughness: 0.65 });
    const scopeGlass = new THREE.MeshPhysicalMaterial({ color: '#122838', metalness: 0.4, roughness: 0.05, clearcoat: 1.0 });
    const flashMat = new THREE.MeshBasicMaterial({ color: '#ffd978', transparent: true, opacity: 0.92 });

    // Muzzle flash star mesh
    this._muzzleFlashMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.08, 0), flashMat);
    this._muzzleFlashMesh.visible = false;
    this._weaponGroup.add(this._muzzleFlashMesh);

    // 2: 9mm Pistol
    const pistol = new THREE.Group();
    const pSlide = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.042, 0.21), gunMetal);
    pSlide.position.set(0, 0.045, 0.06);
    const pGrip = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.11, 0.048), darkPolymer);
    pGrip.position.set(0, -0.015, -0.01);
    pGrip.rotation.x = 0.2;
    pistol.add(pSlide, pGrip);
    pistol.userData.muzzle = new THREE.Vector3(0, 0.048, 0.18);
    pistol.visible = false;
    this._weaponGroup.add(pistol);
    this._weaponMeshes[2] = pistol;

    // 3: Pump Shotgun
    const shotgun = new THREE.Group();
    const sReceiver = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.065, 0.26), gunMetal);
    sReceiver.position.set(0, 0.035, 0.05);
    const sBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.56, 8), gunMetal);
    sBarrel.rotation.x = Math.PI / 2;
    sBarrel.position.set(0, 0.052, 0.42);
    const sPump = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.18, 8), woodMat);
    sPump.rotation.x = Math.PI / 2;
    sPump.position.set(0, 0.025, 0.34);
    const sStock = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.085, 0.26), woodMat);
    sStock.position.set(0, 0.015, -0.18);
    sStock.rotation.x = 0.14;
    shotgun.add(sReceiver, sBarrel, sPump, sStock);
    shotgun.userData.muzzle = new THREE.Vector3(0, 0.052, 0.72);
    shotgun.visible = false;
    this._weaponGroup.add(shotgun);
    this._weaponMeshes[3] = shotgun;

    // 4: Carbine Rifle
    const carbine = new THREE.Group();
    const cBody = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.072, 0.34), darkPolymer);
    cBody.position.set(0, 0.04, 0.08);
    const cBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.42, 8), gunMetal);
    cBarrel.rotation.x = Math.PI / 2;
    cBarrel.position.set(0, 0.048, 0.44);
    const cMag = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.14, 0.058), gunMetal);
    cMag.position.set(0, -0.05, 0.12);
    cMag.rotation.x = -0.18;
    const cStock = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.08, 0.22), darkPolymer);
    cStock.position.set(0, 0.03, -0.16);
    const cOptic = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.038, 0.11), gunMetal);
    cOptic.position.set(0, 0.095, 0.07);
    carbine.add(cBody, cBarrel, cMag, cStock, cOptic);
    carbine.userData.muzzle = new THREE.Vector3(0, 0.048, 0.66);
    carbine.visible = false;
    this._weaponGroup.add(carbine);
    this._weaponMeshes[4] = carbine;

    // 5: Sniper Rifle
    const sniper = new THREE.Group();
    const snBody = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.072, 0.42), darkPolymer);
    snBody.position.set(0, 0.038, 0.1);
    const snBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.016, 0.68, 8), gunMetal);
    snBarrel.rotation.x = Math.PI / 2;
    snBarrel.position.set(0, 0.05, 0.62);
    const snScope = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.022, 0.28, 10), gunMetal);
    snScope.rotation.x = Math.PI / 2;
    snScope.position.set(0, 0.102, 0.12);
    const snLens = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.01, 10), scopeGlass);
    snLens.rotation.x = Math.PI / 2;
    snLens.position.set(0, 0.102, 0.26);
    const snStock = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.085, 0.26), darkPolymer);
    snStock.position.set(0, 0.025, -0.2);
    sniper.add(snBody, snBarrel, snScope, snLens, snStock);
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

    // Dynamic crosshair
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

    // Sniper scope vignette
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

    // Compact weapon + survival status bar
    this._hudCard = document.createElement('div');
    this._hudCard.id = 'combat-survival-hud';
    Object.assign(this._hudCard.style, {
      position: 'fixed',
      bottom: '22px',
      left: '22px',
      zIndex: '34',
      pointerEvents: 'none',
      display: 'flex',
      flexDirection: 'column',
      gap: '6px',
      padding: '10px 13px',
      minWidth: '215px',
      borderRadius: '10px',
      background: 'rgba(10, 12, 18, 0.68)',
      border: '1px solid rgba(255, 255, 255, 0.1)',
      backdropFilter: 'blur(12px)',
      WebkitBackdropFilter: 'blur(12px)',
      fontFamily: '"Inter", "Segoe UI", system-ui, sans-serif',
      color: '#eef1f6',
      fontSize: '11px',
    });

    this._weaponLabel = document.createElement('div');
    Object.assign(this._weaponLabel.style, {
      display: 'flex',
      justifyContent: 'space-between',
      alignItems: 'center',
      fontWeight: '700',
      letterSpacing: '0.08em',
      fontSize: '11px',
      marginBottom: '2px',
    });

    const mkBar = (label, color) => {
      const row = document.createElement('div');
      Object.assign(row.style, { display: 'flex', alignItems: 'center', gap: '7px' });
      const tag = document.createElement('span');
      tag.textContent = label;
      Object.assign(tag.style, { width: '24px', fontSize: '9px', fontWeight: '700', opacity: '0.72' });
      const track = document.createElement('div');
      Object.assign(track.style, {
        flex: '1', height: '5px', borderRadius: '3px', background: 'rgba(255,255,255,0.12)', overflow: 'hidden',
      });
      const fill = document.createElement('div');
      Object.assign(fill.style, {
        width: '100%', height: '100%', background: color, transition: 'width 0.12s ease',
      });
      const val = document.createElement('span');
      Object.assign(val.style, { width: '28px', textAlign: 'right', fontSize: '10px', fontVariantNumeric: 'tabular-nums' });
      track.appendChild(fill);
      row.append(tag, track, val);
      this._hudCard.appendChild(row);
      return { fill, val };
    };

    this._hudCard.appendChild(this._weaponLabel);
    this._hpBar = mkBar('HP', '#43d17a');
    this._apBar = mkBar('AP', '#45a6ff');
    this._stBar = mkBar('STM', '#f5c256');
    this._enBar = mkBar('ENG', '#ff8c52');

    this._slotStrip = document.createElement('div');
    Object.assign(this._slotStrip.style, {
      display: 'flex',
      gap: '4px',
      marginTop: '3px',
      fontSize: '9px',
      letterSpacing: '0.05em',
      opacity: '0.85',
    });
    this._slotBadges = {};
    for (let s = 1; s <= 5; s++) {
      const b = document.createElement('span');
      b.textContent = `${s}:${WEAPON_DEFS[s].shortName}`;
      Object.assign(b.style, {
        padding: '2px 5px',
        borderRadius: '4px',
        background: 'rgba(255,255,255,0.08)',
      });
      this._slotStrip.appendChild(b);
      this._slotBadges[s] = b;
    }
    this._hudCard.appendChild(this._slotStrip);

    document.body.append(this._crosshair, this._scopeOverlay, this._hudCard);
    this._refreshHUD();
  }

  _bindEvents() {
    if (typeof window === 'undefined') return;

    this._onKeyDown = (e) => {
      if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
      if (e.code === 'Digit1') this.equipSlot(1);
      else if (e.code === 'Digit2') this.equipSlot(2);
      else if (e.code === 'Digit3') this.equipSlot(3);
      else if (e.code === 'Digit4') this.equipSlot(4);
      else if (e.code === 'Digit5') this.equipSlot(5);
      else if (e.code === 'KeyR') this.startReload();
    };

    this._onMouseDown = (e) => {
      if (e.target?.closest?.('button, a, input, select, #emote-wheel-overlay, [data-mission-modal]')) return;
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

    this._onContextMenu = (e) => {
      if (!e.target?.closest?.('input, textarea')) {
        e.preventDefault();
      }
    };

    this._onAmmuPurchase = (e) => {
      const d = e.detail || {};
      if (d.slot && WEAPON_DEFS[d.slot]) {
        this.unlockWeapon(d.slot, d.ammo ?? WEAPON_DEFS[d.slot].maxReserve);
      }
      if (d.armor) {
        this.armor = Math.min(this.maxArmor, this.armor + d.armor);
      }
      this._refreshHUD();
    };

    this._onRestaurantEat = (e) => {
      const d = e.detail || {};
      this.eatDish(d);
    };

    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('mousedown', this._onMouseDown);
    window.addEventListener('mouseup', this._onMouseUp);
    window.addEventListener('contextmenu', this._onContextMenu);
    window.addEventListener('ammu-nation-purchase', this._onAmmuPurchase);
    window.addEventListener('restaurant-eat', this._onRestaurantEat);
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

  unlockWeapon(slot, bonusAmmo = 30) {
    if (!WEAPON_DEFS[slot]) return;
    this.unlocked[slot] = true;
    const def = WEAPON_DEFS[slot];
    if (!def.isMelee) {
      this.ammo[slot].mag = def.magSize;
      this.ammo[slot].reserve = Math.min(def.maxReserve, this.ammo[slot].reserve + bonusAmmo);
    }
    this.equipSlot(slot);
  }

  eatDish({ energy = 45, health = 25, stamina = 35 } = {}) {
    this.energy = Math.min(this.maxEnergy, this.energy + energy);
    this.health = Math.min(this.maxHealth, this.health + health);
    this.stamina = Math.min(this.maxStamina, this.stamina + stamina);
    this._emitSurvival();
    this._refreshHUD();
  }

  applyDamage(amount, attackerPos = null) {
    if (amount <= 0) return;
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
      // Hospital / Respawn recovery
      this.health = 100;
      this.armor = Math.max(this.armor, 25);
      this.energy = Math.max(this.energy, 75);
      this.stamina = 100;
      this._wantedRef?.setWantedLevel?.(0);
      this._emitSurvival();
      this._refreshHUD();
    }
    void attackerPos;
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
    const geo = new THREE.BufferGeometry().setFromPoints([start.clone(), end.clone()]);
    const mat = new THREE.LineBasicMaterial({ color: colorHex, transparent: true, opacity: 0.92 });
    const line = new THREE.Line(geo, mat);
    this.scene.add(line);
    this._tracers.push({ line, age: 0, life: 0.085 });
  }

  _spawnShellCasing(origin, rightVec) {
    const shell = new THREE.Mesh(this._shellGeo, this._shellMat);
    shell.position.copy(origin);
    shell.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
    this.scene.add(shell);
    this._shells.push({
      mesh: shell,
      vx: rightVec.x * (1.8 + Math.random() * 1.1) + (Math.random() - 0.5) * 0.5,
      vy: 1.9 + Math.random() * 1.1,
      vz: rightVec.z * (1.8 + Math.random() * 1.1) + (Math.random() - 0.5) * 0.5,
      rx: (Math.random() - 0.5) * 24,
      ry: (Math.random() - 0.5) * 24,
      age: 0,
      life: 1.6,
    });
  }

  emitSurfaceImpact(hitPos, hitNormal, surfaceType = 'concrete') {
    const normal = hitNormal ? hitNormal.clone().normalize() : new THREE.Vector3(0, 1, 0);

    if (surfaceType === 'water') {
      for (let i = 0; i < 10; i++) {
        const m = new THREE.Mesh(this._splashGeo, this._splashMat.clone());
        m.position.copy(hitPos);
        const a = Math.random() * Math.PI * 2;
        const spd = 0.8 + Math.random() * 2.0;
        this.scene.add(m);
        this._particles.push({
          mesh: m,
          vx: Math.cos(a) * spd,
          vy: 2.0 + Math.random() * 2.6,
          vz: Math.sin(a) * spd,
          gravity: 11.0,
          age: 0,
          life: 0.45,
          isDust: true,
          disposeMat: true,
        });
      }
      return;
    }

    if (surfaceType === 'metal') {
      for (let i = 0; i < 10; i++) {
        const m = new THREE.Mesh(this._sparkGeo, this._sparkMat.clone());
        m.position.copy(hitPos).addScaledVector(normal, 0.03);
        m.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
        this.scene.add(m);
        this._particles.push({
          mesh: m,
          vx: normal.x * (2.5 + Math.random() * 3.5) + (Math.random() - 0.5) * 3.2,
          vy: 1.4 + Math.random() * 3.2,
          vz: normal.z * (2.5 + Math.random() * 3.5) + (Math.random() - 0.5) * 3.2,
          gravity: 14.0,
          age: 0,
          life: 0.28 + Math.random() * 0.14,
          isDust: false,
          disposeMat: true,
        });
      }
      return;
    }

    // Concrete / stone chips + dust
    const count = surfaceType === 'flesh' ? 4 : 9;
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(this._chipGeo, this._chipMat);
      m.position.copy(hitPos).addScaledVector(normal, 0.03);
      m.scale.setScalar(0.5 + Math.random() * 0.7);
      this.scene.add(m);
      this._particles.push({
        mesh: m,
        vx: normal.x * (1.6 + Math.random() * 2.4) + (Math.random() - 0.5) * 2.4,
        vy: 1.1 + Math.random() * 2.2,
        vz: normal.z * (1.6 + Math.random() * 2.4) + (Math.random() - 0.5) * 2.4,
        gravity: 13.5,
        age: 0,
        life: 0.45 + Math.random() * 0.22,
        isDust: false,
        disposeMat: false,
      });
    }
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(this._dustGeo, this._dustMat.clone());
      m.position.copy(hitPos).addScaledVector(normal, 0.06);
      m.scale.setScalar(0.55);
      this.scene.add(m);
      this._particles.push({
        mesh: m,
        vx: normal.x * 0.6 + (Math.random() - 0.5) * 0.9,
        vy: 0.4 + Math.random() * 0.7,
        vz: normal.z * 0.6 + (Math.random() - 0.5) * 0.9,
        gravity: -0.3,
        age: 0,
        life: 0.42,
        isDust: true,
        disposeMat: true,
      });
    }
  }

  _raycastBoxObstacles(origin, dir, maxDist) {
    let closest = null;
    for (let i = 0; i < this.boxObstacles.length; i++) {
      const b = this.boxObstacles[i];
      const minY = b.minY ?? 0;
      const maxY = b.maxY ?? 24;
      if (origin.y < minY - 0.3 || origin.y > maxY + 0.3) continue;

      let tMin = 0;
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

      if (Math.abs(dir.z) < 1e-6) {
        if (origin.z < b.minZ || origin.z > b.maxZ) continue;
      } else {
        const inv = 1 / dir.z;
        let t1 = (b.minZ - origin.z) * inv;
        let t2 = (b.maxZ - origin.z) * inv;
        let nz = -1;
        if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; nz = 1; }
        if (t1 > tMin) { tMin = t1; hitNormal.set(0, 0, nz); }
        tMax = Math.min(tMax, t2);
        if (tMin > tMax) continue;
      }

      if (tMin >= 0 && tMin <= maxDist && (!closest || tMin < closest.distance)) {
        closest = {
          distance: tMin,
          point: origin.clone().addScaledVector(dir, tMin),
          normal: hitNormal.lengthSq() > 0 ? hitNormal : dir.clone().negate(),
        };
      }
    }
    return closest;
  }

  _fireEquippedGun(ch) {
    const def = WEAPON_DEFS[this.currentSlot];
    const st = this.ammo[this.currentSlot];
    if (!def || def.isMelee || this.reloading) return;
    if (st.mag <= 0) {
      if (st.reserve > 0) this.startReload();
      return;
    }

    st.mag -= 1;
    this.fireCooldown = def.fireRate;
    this.recoilAmount = Math.min(1.0, this.recoilAmount + def.recoilKick * 3.5);
    this.recoilPitchOffset = Math.min(0.18, this.recoilPitchOffset + def.recoilPitch);

    this._playGunshotSound(this.currentSlot);

    // Muzzle flash world position
    this._weaponGroup.updateMatrixWorld(true);
    const muzzleWorld = this._muzzleTipLocal.clone().applyMatrix4(this._weaponGroup.matrixWorld);
    this._muzzleLight.position.copy(muzzleWorld);
    this._muzzleLight.intensity = 18;
    this._muzzleFlashMesh.visible = true;
    this._muzzleFlashMesh.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    this._muzzleFlashTimer = 0.045;

    // Brass shell ejection
    const camRight = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion).normalize();
    this._spawnShellCasing(muzzleWorld, camRight);

    // Camera center ray for aim convergence
    const camOrigin = this.camera.position.clone();
    const camDir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();

    // Rotate Marcus cleanly toward aim direction
    const flatYaw = Math.atan2(camDir.x, camDir.z);
    ch.yaw = flatYaw;
    ch.pivot.rotation.y = flatYaw;

    // Report gunfire noise to VCPD
    if (this._wantedRef && this._wantedRef.stars === 0) {
      // Alert nearby patrol or add heat on weapon discharge in city
      this._wantedRef.registerGunfire?.(ch.pivot.position);
    }

    const crowdNpcs = this._crowdRef?.npcs || [];
    const trafficCars = this._trafficRef?.vehicles || [];
    const policeCruisers = this._wantedRef?.cruisers || [];

    for (let p = 0; p < def.pellets; p++) {
      const spreadScale = this.isAiming ? def.spread * 0.45 : def.spread;
      const shotDir = camDir.clone();
      shotDir.x += (Math.random() - 0.5) * spreadScale * 2;
      shotDir.y += (Math.random() - 0.5) * spreadScale * 2;
      shotDir.z += (Math.random() - 0.5) * spreadScale * 2;
      shotDir.normalize();

      let bestDist = def.range;
      let hitPoint = camOrigin.clone().addScaledVector(shotDir, def.range);
      let hitNormal = shotDir.clone().negate();
      let hitType = 'none';
      let hitTarget = null;

      // 1. Check wall/building occluders
      if (this.occluders.length > 0) {
        this._raycaster.set(camOrigin, shotDir);
        this._raycaster.near = 1.0;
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

      // 2. Check AABB boxObstacles
      if (this.boxObstacles.length > 0) {
        const bHit = this._raycastBoxObstacles(camOrigin, shotDir, bestDist);
        if (bHit && bHit.distance > 1.0 && bHit.distance < bestDist) {
          bestDist = bHit.distance;
          hitPoint.copy(bHit.point);
          hitNormal.copy(bHit.normal);
          hitType = 'concrete';
        }
      }

      // 3. Check ground / water plane intersection
      if (shotDir.y < -0.01) {
        const tWater = (0.0 - camOrigin.y) / shotDir.y;
        if (tWater > 1.0 && tWater < bestDist) {
          const wx = camOrigin.x + shotDir.x * tWater;
          const wz = camOrigin.z + shotDir.z * tWater;
          const shorelineX = WORLD.beachShoreline ?? (WORLD.boardwalkOuterX + 14.8);
          if (wx > shorelineX) {
            bestDist = tWater;
            hitPoint.set(wx, 0.02, wz);
            hitNormal.set(0, 1, 0);
            hitType = 'water';
          }
        }
      }

      // 4. Check traffic & police vehicles (sphere/capsule approx)
      const checkCars = (list, isPolice) => {
        for (let i = 0; i < list.length; i++) {
          const car = list[i];
          if (!car?.root) continue;
          const cp = car.root.position;
          const toCar = this._tmpA.set(cp.x - camOrigin.x, (cp.y + 0.75) - camOrigin.y, cp.z - camOrigin.z);
          const proj = toCar.dot(shotDir);
          if (proj < 1.2 || proj > bestDist) continue;
          const closest = camOrigin.clone().addScaledVector(shotDir, proj);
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

      // 5. Check Crowd NPCs & Hostiles
      const checkPedList = (list, isHostile) => {
        for (let i = 0; i < list.length; i++) {
          const npc = list[i];
          const pos = npc?.pivot?.position;
          if (!pos || npc.dead) continue;
          const center = new THREE.Vector3(pos.x, pos.y + 1.05, pos.z);
          const toNpc = this._tmpA.subVectors(center, camOrigin);
          const proj = toNpc.dot(shotDir);
          if (proj < 1.2 || proj > bestDist) continue;
          const closest = camOrigin.clone().addScaledVector(shotDir, proj);
          const dSq = closest.distanceToSquared(center);
          if (dSq < 0.48 * 0.48) {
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
          } else if (hitTarget.kind === 'npc' && !npc.isStoryNpc) {
            // Escalate wanted level when shooting civilians
            if (this._wantedRef && this._wantedRef.stars < 1) {
              this._wantedRef.setWantedLevel(1);
            }
          }
        } else if (hitTarget.kind === 'police_car') {
          if (this._wantedRef && this._wantedRef.stars < 2) {
            this._wantedRef.setWantedLevel(2);
          }
        } else if (hitTarget.kind === 'traffic_car') {
          hitTarget.obj.speed = Math.min(26, hitTarget.obj.speed + 8);
          if (this._wantedRef && this._wantedRef.stars < 1) {
            this._wantedRef.setWantedLevel(1);
          }
        }
      }
    }

    if (st.mag === 0 && st.reserve > 0) {
      this.startReload();
    }
    this._refreshHUD();
  }

  spawnHostileGunman(pos, { kind = 'gang', hp = 90 } = {}) {
    const group = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({
      color: kind === 'swat' ? '#1c2432' : '#7a252d',
      roughness: 0.72,
    });
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 0.75, 4, 8), mat);
    torso.position.y = 0.9;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 6), new THREE.MeshStandardMaterial({ color: '#c48866' }));
    head.position.y = 1.52;
    const gun = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.06, 0.35), new THREE.MeshStandardMaterial({ color: '#14161a' }));
    gun.position.set(0.22, 1.18, 0.25);
    group.add(torso, head, gun);
    group.position.copy(pos);
    this.scene.add(group);

    const h = {
      pivot: group,
      kind,
      hp,
      dead: false,
      fireTimer: 0.8 + Math.random() * 1.1,
      strafeDir: Math.random() > 0.5 ? 1 : -1,
    };
    this._hostiles.push(h);
    return h;
  }

  _updateHostileGunfights(dt, playerPos, inVehicle) {
    // Auto-spawn SWAT gunmen during 3★–5★ wanted pursuits if none nearby
    const wantedStars = this._wantedRef?.stars || 0;
    if (wantedStars >= 3 && this._hostiles.length < Math.min(4, wantedStars - 1)) {
      const angle = Math.random() * Math.PI * 2;
      const spawnDist = 26 + Math.random() * 12;
      const sx = THREE.MathUtils.clamp(playerPos.x + Math.cos(angle) * spawnDist, WORLD.bounds.minX + 4, WORLD.bounds.maxX - 8);
      const sz = THREE.MathUtils.clamp(playerPos.z + Math.sin(angle) * spawnDist, WORLD.bounds.minZ + 4, WORLD.bounds.maxZ - 4);
      this.spawnHostileGunman(new THREE.Vector3(sx, 0, sz), { kind: 'swat', hp: 110 });
    }

    for (let i = this._hostiles.length - 1; i >= 0; i--) {
      const h = this._hostiles[i];
      if (h.dead) {
        h.fireTimer -= dt;
        if (h.fireTimer < -6) {
          this.scene.remove(h.pivot);
          this._hostiles.splice(i, 1);
        }
        continue;
      }

      if (wantedStars === 0 && h.kind === 'swat') {
        this.scene.remove(h.pivot);
        this._hostiles.splice(i, 1);
        continue;
      }

      const toP = new THREE.Vector3().subVectors(playerPos, h.pivot.position);
      toP.y = 0;
      const dist = toP.length();
      if (dist > 85) {
        this.scene.remove(h.pivot);
        this._hostiles.splice(i, 1);
        continue;
      }

      const yaw = Math.atan2(toP.x, toP.z);
      h.pivot.rotation.y = yaw;

      if (dist > 14) {
        toP.divideScalar(dist);
        h.pivot.position.addScaledVector(toP, 3.2 * dt);
      } else if (dist > 5) {
        const right = new THREE.Vector3(toP.z, 0, -toP.x).normalize();
        h.pivot.position.addScaledVector(right, h.strafeDir * 1.6 * dt);
      }

      h.fireTimer -= dt;
      if (h.fireTimer <= 0 && dist < 48) {
        h.fireTimer = 0.85 + Math.random() * 0.9;
        const origin = new THREE.Vector3(h.pivot.position.x, h.pivot.position.y + 1.25, h.pivot.position.z);
        const target = new THREE.Vector3(
          playerPos.x + (Math.random() - 0.5) * 1.6,
          playerPos.y + 1.15 + (Math.random() - 0.5) * 0.7,
          playerPos.z + (Math.random() - 0.5) * 1.6
        );
        this._spawnTracer(origin, target, '#ff6452');
        this._playGunshotSound(2);

        const hitChance = inVehicle ? 0.16 : 0.34;
        if (Math.random() < hitChance) {
          this.applyDamage(inVehicle ? 5 : 9, h.pivot.position);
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

    for (let i = this._tracers.length - 1; i >= 0; i--) {
      const tr = this._tracers[i];
      tr.age += dt;
      if (tr.age >= tr.life) {
        this.scene.remove(tr.line);
        tr.line.geometry.dispose();
        tr.line.material.dispose();
        this._tracers.splice(i, 1);
      } else {
        tr.line.material.opacity = 1 - tr.age / tr.life;
      }
    }

    for (let i = this._shells.length - 1; i >= 0; i--) {
      const s = this._shells[i];
      s.age += dt;
      if (s.age >= s.life) {
        this.scene.remove(s.mesh);
        this._shells.splice(i, 1);
        continue;
      }
      s.vy -= 14.5 * dt;
      s.mesh.position.x += s.vx * dt;
      s.mesh.position.y += s.vy * dt;
      s.mesh.position.z += s.vz * dt;
      s.mesh.rotation.x += s.rx * dt;
      s.mesh.rotation.y += s.ry * dt;
      if (s.mesh.position.y < 0.02) {
        s.mesh.position.y = 0.02;
        s.vy = Math.abs(s.vy) * 0.35;
        s.vx *= 0.65;
        s.vz *= 0.65;
      }
    }

    for (let i = this._particles.length - 1; i >= 0; i--) {
      const p = this._particles[i];
      p.age += dt;
      if (p.age >= p.life) {
        this.scene.remove(p.mesh);
        if (p.disposeMat) p.mesh.material.dispose();
        this._particles.splice(i, 1);
        continue;
      }
      p.vy -= p.gravity * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      if (p.isDust) {
        const t = p.age / p.life;
        p.mesh.scale.setScalar(0.55 + t * 2.0);
        p.mesh.material.opacity = 0.6 * (1 - t);
      } else if (p.mesh.position.y < 0.02) {
        p.mesh.position.y = 0.02;
        p.vy = Math.abs(p.vy) * 0.3;
        p.vx *= 0.65;
        p.vz *= 0.65;
      }
    }
  }

  _emitSurvival() {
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
    if (!this._hudCard) return;
    const def = WEAPON_DEFS[this.currentSlot];
    const st = this.ammo[this.currentSlot];
    const ammoStr = def.isMelee
      ? 'MELEE'
      : this.reloading
        ? 'RELOADING...'
        : `${st.mag} / ${st.reserve}`;

    this._weaponLabel.innerHTML = `<span>${def.name}</span><span style="color:#ffd470">${ammoStr}</span>`;

    const setBar = (bar, val, max) => {
      const pct = Math.max(0, Math.min(100, (val / max) * 100));
      bar.fill.style.width = `${pct.toFixed(0)}%`;
      bar.val.textContent = `${Math.round(val)}`;
    };

    setBar(this._hpBar, this.health, this.maxHealth);
    setBar(this._apBar, this.armor, this.maxArmor);
    setBar(this._stBar, this.stamina, this.maxStamina);
    setBar(this._enBar, this.energy, this.maxEnergy);

    for (let s = 1; s <= 5; s++) {
      const b = this._slotBadges[s];
      if (!b) continue;
      const active = s === this.currentSlot;
      b.style.background = active ? 'rgba(255, 204, 92, 0.28)' : 'rgba(255,255,255,0.08)';
      b.style.color = active ? '#ffd878' : 'rgba(238,241,246,0.72)';
      b.style.border = active ? '1px solid rgba(255,204,92,0.6)' : '1px solid transparent';
    }
  }

  consumeMeleeTrigger() {
    if (this.currentSlot !== 1) return false;
    const fired = this._justPressedLeft;
    this._justPressedLeft = false;
    return fired;
  }

  update(dt, {
    character,
    driving = false,
    sprinting = false,
    menuLocked = false,
  } = {}) {
    this._updateEffects(dt);

    if (character) {
      this.attachToCharacter(character);
      this._weaponGroup.visible = !driving && this.currentSlot > 1;
    }

    // Survival stamina & energy loop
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

    // Smooth camera FOV zoom on over-the-shoulder aim
    if (this.camera) {
      const targetFov = this.isAiming ? def.aimFov : this.baseFov;
      if (Math.abs(this.camera.fov - targetFov) > 0.05) {
        this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, Math.min(1, dt * 12));
        this.camera.updateProjectionMatrix();
      }
    }

    // Firing firearms (slots 2-5)
    if (!menuLocked && !driving && character && !def.isMelee) {
      const triggerHeld = def.auto ? this._mouseLeftDown : this._justPressedLeft;
      if (triggerHeld && this.fireCooldown <= 0) {
        this._fireEquippedGun(character);
      }
      this._justPressedLeft = false;
    }

    // Update crosshair & sniper scope UI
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
      window.removeEventListener('contextmenu', this._onContextMenu);
      window.removeEventListener('ammu-nation-purchase', this._onAmmuPurchase);
      window.removeEventListener('restaurant-eat', this._onRestaurantEat);
    }
    this._crosshair?.remove();
    this._scopeOverlay?.remove();
    this._hudCard?.remove();
    this.scene.remove(this._muzzleLight);
    for (const tr of this._tracers) this.scene.remove(tr.line);
    for (const s of this._shells) this.scene.remove(s.mesh);
    for (const p of this._particles) this.scene.remove(p.mesh);
    for (const h of this._hostiles) this.scene.remove(h.pivot);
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
  }
}
