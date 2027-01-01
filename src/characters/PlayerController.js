import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { WORLD } from '../world/WorldLayout.js';
import {
  CharacterAnimator,
  captureRigRestPose,
  computeVisibleCharacterBox,
  restoreRigPose,
  isLuciaCharacterRig,
} from './AutoRigLoader.js';

const BEACH_SHORELINE_X = Number.isFinite(WORLD?.beachShoreline) ? WORLD.beachShoreline : 85.0;

export function sampleGroundHeight(x, z) {
  void z;
  const shorelineX = Number.isFinite(WORLD?.beachShoreline) ? WORLD.beachShoreline : BEACH_SHORELINE_X;
  if (x >= WORLD.boardwalkInnerX && x <= WORLD.boardwalkOuterX) {
    return WORLD.boardwalkY;
  }
  if (x > WORLD.boardwalkOuterX && x < shorelineX) {
    const t = Math.min(1, (x - WORLD.boardwalkOuterX) / Math.max(1, shorelineX - WORLD.boardwalkOuterX));
    return WORLD.boardwalkY * (1 - t) + 0.02 * t;
  }
  if (x >= shorelineX) {
    const t = Math.min(1, (x - shorelineX) / 28);
    return Math.max(-0.55, -0.55 * t);
  }
  if (Math.abs(x) >= WORLD.roadHalfWidth) {
    return WORLD.curbHeight;
  }
  return 0.0;
}

const MAX_BLOOD_DECALS = 56;
const MAX_BULLET_DECALS = 64;
const MAX_BLOOD_PARTICLES = 72;
const PLAYER_CAPSULE_RADIUS = 0.36;
const PLAYER_CAPSULE_HEIGHT = 1.8;
const PLAYER_CAPSULE_ROOT_OFFSET = PLAYER_CAPSULE_HEIGHT * 0.5;
const WALK_FOV = 58;
const SPRINT_FOV = 66;
const SPRINT_PULLBACK_M = 0.45;

const RADIAL_WHEEL_ITEMS = [
  { id: 'slot_1', slot: 1, label: 'Fists / Melee', icon: '✊', kind: 'weapon', angleIdx: 0 },
  { id: 'slot_2', slot: 2, label: '9mm Pistol', icon: '🔫', kind: 'weapon', angleIdx: 1 },
  { id: 'slot_3', slot: 3, label: 'Pump Shotgun', icon: '💥', kind: 'weapon', angleIdx: 2 },
  { id: 'medkit', slot: null, label: 'Medkit (+50 HP)', icon: '➕', kind: 'medkit', angleIdx: 3 },
  { id: 'slot_4', slot: 4, label: 'Carbine Rifle', icon: '🎯', kind: 'weapon', angleIdx: 4 },
  { id: 'slot_5', slot: 5, label: 'Sniper Rifle', icon: '🔭', kind: 'weapon', angleIdx: 5 },
  { id: 'armor', slot: null, label: 'Armor Plate (+50)', icon: '🛡️', kind: 'armor', angleIdx: 6 },
];

/**
 * Dual-protagonist controller supporting Marcus + Lucia with [Tab] switching:
 * - Physically distinct Walk (relaxed 2° posture, 58° FOV, 0.012m sway, heel-toe foley, zero stamina drain)
 *   vs. Sprint (athletic +11° drive lean, 66° FOV punch, +0.45m trailing pullback, 0.032m/0.018m bob,
 *   wind-rush & low-stamina exertion breathing, momentum stop-skid, and high-energy particle kick-up)
 * - Shoe soles planted flush on asphalt, 0.15m sidewalks, ramps, and stairs
 * - Exact Cannon-es capsule-to-skeleton root offset (0.9m center offset, non-blocking for vehicle raycasts)
 * - [Q] Slow-Motion Weapon, Medkit & Armor Radial Wheel (resets timeScale to 1.0 on WASTED/Pause/blur/exit)
 * - Unarmed melee punch via Left Mouse or [V] on foot without menu conflicts
 */
export class PlayerController {
  constructor(scene, camera, {
    occluders = [],
    obstacles = [],
    boxObstacles = [],
    bounds = WORLD.bounds,
    groundSampler = sampleGroundHeight,
    crowd = null,
    physicsWorld = null,
    worldFoley = null,
    policeSystem = null,
    traffic = null,
    knockables = [],
    onHealthChange = null,
    onCreditsChange = null,
    oceanSwimming = null,
    combat = null,
    companionAI = null,
  } = {}) {
    this.scene = scene;
    this.camera = camera;
    this.occluders = occluders;
    this.obstacles = obstacles;
    this.boxObstacles = boxObstacles;
    this.bounds = bounds;
    this.groundSampler = typeof groundSampler === 'function' ? groundSampler : sampleGroundHeight;
    this.crowd = crowd;
    this.physicsWorld = physicsWorld;
    this.worldFoley = worldFoley;
    this.policeSystem = policeSystem;
    this.traffic = traffic;
    this.knockables = knockables;
    this.onHealthChange = onHealthChange;
    this.onCreditsChange = onCreditsChange;
    this.oceanSwimming = oceanSwimming;
    this.companionAI = companionAI;
    this._combat = combat || (typeof window !== 'undefined' ? window.__combatSystem : null);
    this._hookedCombat = null;
    this._elapsed = 0;

    this.characters = {};
    this.activeKey = 'male';
    this.cameraLocked = false;
    this._speedBoost = { multiplier: 1.0, timer: 0 };

    // Slow-motion time dilation & [Q] radial wheel state
    this.timeScale = 1.0;
    this.wheelOpen = false;
    this._wheelOpenedAt = 0;
    this._wheelHoveredItem = null;
    this._wheelPointerX = 0;
    this._wheelPointerY = 0;
    this.medkits = 2;
    this.armorPlates = 2;

    // Crouch / Stealth, Cover / Peek, Walk vs Sprint kinematics state
    this._coverCandidate = null;
    this._coyoteTimer = 0;
    this._jumpBufferTimer = 0;
    this._landSquashTimer = 0;
    this._landSquashAmp = 0;

    this._walkBlend = 0;
    this._sprintBlend = 0;
    this._stridePhase = 0;
    this._stepDistanceAccum = 0;
    this._wasSprinting = false;
    this._stopSkidTimer = 0;
    this._stopSkidDir = new THREE.Vector3();
    this._camRollOffset = 0;
    this._camBobY = 0;
    this._camBobX = 0;

    this.camYaw = Math.PI;
    this.camPitch = 0.18;
    this.camDistance = 5.0;
    this.targetDistance = 5.0;
    this.smoothCamDistance = 5.0;
    this.camShoulder = 0.38;
    this.camPos = new THREE.Vector3();
    this.camLook = new THREE.Vector3();
    this.camTargetLook = new THREE.Vector3();
    this.cameraShake = 0;

    this.switchAnim = {
      active: false,
      elapsed: 0,
      duration: 0.5,
      fromPos: new THREE.Vector3(),
      fromLook: new THREE.Vector3(),
      toPos: new THREE.Vector3(),
      toLook: new THREE.Vector3(),
    };

    this.punchState = {
      active: false,
      elapsed: 0,
      duration: 0.36,
      impactChecked: false,
    };
    this.painRecoil = {
      active: false,
      elapsed: 0,
      duration: 0.62,
    };
    this._pendingMousePunch = false;
    this._audioCtx = null;
    this._windGain = null;
    this._windFilter = null;
    this._windSource = null;
    this._breathGain = null;
    this._breathFilter = null;
    this._breathPhase = 0;

    // Hit-marker & Kill-confirm tracking
    this._hitMarkerTimer = 0;
    this._hitMarkerLethal = false;
    this._knownAliveSet = new WeakSet();
    this._ragdollStates = new WeakMap();

    // Pooled general particles (dust, chips, splashes)
    this._particles = [];
    this._chipGeo = new THREE.DodecahedronGeometry(0.032, 0);
    this._chipMat = new THREE.MeshStandardMaterial({ color: '#8d8b84', roughness: 0.92, metalness: 0.05 });
    this._dustGeo = new THREE.SphereGeometry(0.09, 6, 5);
    this._dustMat = new THREE.MeshBasicMaterial({ color: '#c8c4b8', transparent: true, opacity: 0.52, depthWrite: false });
    this._splashGeo = new THREE.SphereGeometry(0.045, 6, 5);
    this._splashMat = new THREE.MeshBasicMaterial({ color: '#d8f4ff', transparent: true, opacity: 0.78, depthWrite: false });

    // Pooled Blood Splatter Particles & Decals + Bullet-hole Decals
    this._bloodParticleGeo = new THREE.SphereGeometry(0.038, 5, 4);
    this._bloodParticlePool = [];
    this._activeBloodParticles = [];
    this._bloodDecalGeo = new THREE.CircleGeometry(0.24, 10);
    this._bloodDecalMat = new THREE.MeshBasicMaterial({
      color: '#5a070c',
      transparent: true,
      opacity: 0.86,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
    });
    this._bloodDecalPool = [];
    this._bloodDecalCursor = 0;

    this._bulletDecalGeo = new THREE.CircleGeometry(0.058, 8);
    this._bulletDecalMatConcrete = new THREE.MeshBasicMaterial({
      color: '#111216',
      transparent: true,
      opacity: 0.84,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
    });
    this._bulletDecalMatMetal = new THREE.MeshBasicMaterial({
      color: '#242a34',
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
    });
    this._bulletDecalPool = [];
    this._bulletDecalCursor = 0;

    this._initBloodAndDecalPools();
    this._buildCombatAndWheelUI();

    this.raycaster = new THREE.Raycaster();
    this._tmpVecA = new THREE.Vector3();
    this._tmpVecB = new THREE.Vector3();
    this._tmpVecC = new THREE.Vector3();
    this._tmpVecD = new THREE.Vector3();
    this._vF = new THREE.Vector3();
    this._vR = new THREE.Vector3();
    this._vU = new THREE.Vector3();
    this._vPosA = new THREE.Vector3();
    this._vPosB = new THREE.Vector3();
    this._vDirCur = new THREE.Vector3();
    this._vDirDst = new THREE.Vector3();
    this._vTarget = new THREE.Vector3();
    this._qDelta = new THREE.Quaternion();
    this._qCurW = new THREE.Quaternion();
    this._qParentW = new THREE.Quaternion();
    this._qTargetL = new THREE.Quaternion();
    this.onCharacterSwitch = null;

    this._onMouseDown = (e) => {
      if (this.wheelOpen) {
        if (e.button === 0 && this._wheelHoveredItem) {
          this._activateWheelItem(this._wheelHoveredItem);
          this.setWeaponWheelOpen(false);
        }
        return;
      }
      if (e.button !== 0) return;
      if (this.cameraLocked || this._isMenuOrWastedLocked()) return;
      const target = e.target;
      if (!document.pointerLockElement && target && target.closest?.('button, a, input, select, #emote-wheel-overlay, #weapon-radial-overlay, #companion-cmd-overlay, [data-mission-modal]')) {
        return;
      }
      const c = this.combat;
      if (!c || c.currentSlot === 1) {
        this._pendingMousePunch = true;
      }
    };

    this._onMouseMove = (e) => {
      if (!this.wheelOpen) return;
      this._wheelPointerX = e.clientX;
      this._wheelPointerY = e.clientY;
      this._updateWheelHoverFromPointer();
    };

    this._onKeyDown = (e) => {
      if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
      if (this.cameraLocked || this._isMenuOrWastedLocked()) {
        if (this.wheelOpen) this._resetTimeScaleImmediate();
        return;
      }

      if (e.code === 'KeyQ' && !e.repeat) {
        if (!this.wheelOpen) {
          this._wheelOpenedAt = performance.now();
          this.setWeaponWheelOpen(true);
        } else {
          this.setWeaponWheelOpen(false);
        }
        return;
      }

      if (this.wheelOpen) {
        if (e.code === 'Escape') {
          this.setWeaponWheelOpen(false);
          return;
        }
        const digitMatch = /^Digit([1-7])$/.exec(e.code);
        if (digitMatch) {
          const idx = Number(digitMatch[1]) - 1;
          const item = RADIAL_WHEEL_ITEMS[idx];
          if (item) {
            this._activateWheelItem(item);
            this.setWeaponWheelOpen(false);
          }
          return;
        }
      }

      if (e.repeat) return;
      const active = this.getActive();
      if (!active || active.inVehicle || active.swimming) return;

      if (e.code === 'KeyV') {
        const c = this.combat;
        if (!c || c.currentSlot === 1) {
          this._pendingMousePunch = true;
        }
        return;
      }

      if (e.code === 'KeyC') {
        if (active.inCover) {
          this._exitCover(active);
          active.isCrouching = false;
        } else if (this._coverCandidate && this._coverCandidate.dist <= 1.45) {
          this._enterCover(active, this._coverCandidate);
        } else {
          active.isCrouching = !active.isCrouching;
          active.emoting = false;
        }
      } else if (e.code === 'ControlLeft' || e.code === 'ControlRight') {
        if (active.inCover) {
          this._exitCover(active);
        } else if (this._coverCandidate && this._coverCandidate.dist <= 1.65) {
          this._enterCover(active, this._coverCandidate);
        } else {
          active.isCrouching = !active.isCrouching;
        }
      }
    };

    this._onKeyUp = (e) => {
      if (e.code === 'KeyQ' && this.wheelOpen) {
        const heldMs = performance.now() - this._wheelOpenedAt;
        if (heldMs > 220) {
          if (this._wheelHoveredItem) {
            this._activateWheelItem(this._wheelHoveredItem);
          }
          this.setWeaponWheelOpen(false);
        }
      }
    };

    this._onBlurOrHide = () => {
      this._resetTimeScaleImmediate();
      this._fadeSprintAudio(0);
    };

    this._onWastedEvent = () => {
      this._resetTimeScaleImmediate();
      this._fadeSprintAudio(0);
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('mousedown', this._onMouseDown);
      window.addEventListener('mousemove', this._onMouseMove);
      window.addEventListener('keydown', this._onKeyDown);
      window.addEventListener('keyup', this._onKeyUp);
      window.addEventListener('blur', this._onBlurOrHide);
      window.addEventListener('pagehide', this._onBlurOrHide);
      window.addEventListener('vice:player-wasted', this._onWastedEvent);
      document.addEventListener('visibilitychange', this._onBlurOrHide);
      window.__playerController = this;
      window.__viceTimeScale = 1.0;
    }
  }

  get combat() {
    if (!this._combat && typeof window !== 'undefined' && window.__combatSystem) {
      this._combat = window.__combatSystem;
    }
    if (this._combat && this._hookedCombat !== this._combat) {
      this._hookCombatSystem(this._combat);
    }
    return this._combat;
  }

  set combat(val) {
    this._combat = val;
    if (val && this._hookedCombat !== val) {
      this._hookCombatSystem(val);
    }
  }

  _hookCombatSystem(combat) {
    if (!combat || this._hookedCombat === combat) return;
    this._hookedCombat = combat;
    const self = this;
    const origEmit = combat.emitSurfaceImpact?.bind(combat);
    if (typeof origEmit === 'function' && !combat.__stage12ImpactHooked) {
      combat.__stage12ImpactHooked = true;
      combat.emitSurfaceImpact = function (hitPos, hitNormal, surfaceType = 'concrete') {
        origEmit(hitPos, hitNormal, surfaceType);
        self._handleSurfaceImpactExtras(hitPos, hitNormal, surfaceType);
        if (surfaceType === 'flesh') {
          self._triggerHitMarker(false);
        }
      };
    }
  }

  _resetTimeScaleImmediate() {
    this.setWeaponWheelOpen(false);
    this.timeScale = 1.0;
    if (typeof window !== 'undefined') {
      window.__viceTimeScale = 1.0;
    }
  }

  _isWasted() {
    const active = this.getActive();
    if (active?.dead) return true;
    const c = this.combat;
    if (c && (c.health <= 0 || c.wastedTimer > 0)) return true;
    if (typeof window !== 'undefined') {
      const s = window.__viceStats;
      if (s && (s.dead || (typeof s.hp === 'number' && s.hp <= 0))) return true;
    }
    return false;
  }

  _isMenuOrWastedLocked() {
    if (this._isWasted() || this._isMissionModalOpen()) return true;
    if (typeof window !== 'undefined') {
      if (window.__viceMenuLocked || window.__viceModalOpen || window.__vicePaused) return true;
    }
    return false;
  }

  _initBloodAndDecalPools() {
    for (let i = 0; i < MAX_BLOOD_PARTICLES; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i % 3 === 0 ? '#8c0a12' : '#5e0509',
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this._bloodParticleGeo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this._bloodParticlePool.push({
        mesh,
        mat,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        life: 0.45,
        inUse: false,
      });
    }

    for (let i = 0; i < MAX_BLOOD_DECALS; i++) {
      const mesh = new THREE.Mesh(this._bloodDecalGeo, this._bloodDecalMat);
      mesh.visible = false;
      mesh.rotation.x = -Math.PI * 0.5;
      this.scene.add(mesh);
      this._bloodDecalPool.push(mesh);
    }

    for (let i = 0; i < MAX_BULLET_DECALS; i++) {
      const mesh = new THREE.Mesh(this._bulletDecalGeo, this._bulletDecalMatConcrete);
      mesh.visible = false;
      this.scene.add(mesh);
      this._bulletDecalPool.push(mesh);
    }
  }

  _buildCombatAndWheelUI() {
    if (typeof document === 'undefined') return;

    this._hitMarkerEl = document.createElement('div');
    this._hitMarkerEl.id = 'vice-hit-marker';
    Object.assign(this._hitMarkerEl.style, {
      position: 'fixed',
      left: '50%',
      top: '50%',
      width: '26px',
      height: '26px',
      transform: 'translate(-50%, -50%) scale(0.9)',
      pointerEvents: 'none',
      zIndex: '48',
      opacity: '0',
      transition: 'opacity 0.06s linear, transform 0.08s ease-out',
    });
    for (const ang of [45, -45]) {
      for (const offset of [-7, 7]) {
        const tick = document.createElement('div');
        Object.assign(tick.style, {
          position: 'absolute',
          left: '50%',
          top: '50%',
          width: '2px',
          height: '8px',
          borderRadius: '1px',
          background: '#ffffff',
          boxShadow: '0 0 6px rgba(0,0,0,0.85)',
          transform: `translate(-50%, -50%) rotate(${ang}deg) translateY(${offset}px)`,
        });
        this._hitMarkerEl.appendChild(tick);
      }
    }
    document.body.appendChild(this._hitMarkerEl);

    this._stealthHintEl = document.createElement('div');
    Object.assign(this._stealthHintEl.style, {
      position: 'fixed',
      left: '50%',
      bottom: '152px',
      transform: 'translateX(-50%)',
      padding: '5px 12px',
      borderRadius: '999px',
      background: 'rgba(10, 14, 22, 0.78)',
      border: '1px solid rgba(212, 178, 106, 0.45)',
      color: '#f2e8cf',
      font: '600 10px/1.2 "Inter","Segoe UI",system-ui,sans-serif',
      letterSpacing: '0.1em',
      textTransform: 'uppercase',
      pointerEvents: 'none',
      opacity: '0',
      transition: 'opacity 0.14s ease',
      zIndex: '36',
    });
    document.body.appendChild(this._stealthHintEl);

    this._wheelOverlay = document.createElement('div');
    this._wheelOverlay.id = 'weapon-radial-overlay';
    Object.assign(this._wheelOverlay.style, {
      position: 'fixed',
      inset: '0',
      display: 'none',
      alignItems: 'center',
      justifyContent: 'center',
      background: 'radial-gradient(circle, rgba(6,10,18,0.38) 0%, rgba(4,7,14,0.68) 100%)',
      backdropFilter: 'blur(3px)',
      zIndex: '74',
      pointerEvents: 'none',
    });

    this._wheelRing = document.createElement('div');
    Object.assign(this._wheelRing.style, {
      position: 'relative',
      width: '340px',
      height: '340px',
      borderRadius: '50%',
      background: 'rgba(10, 13, 20, 0.86)',
      border: '1px solid rgba(212, 178, 106, 0.35)',
      boxShadow: '0 22px 60px rgba(0,0,0,0.65)',
      pointerEvents: 'auto',
    });

    this._wheelCenterEl = document.createElement('div');
    Object.assign(this._wheelCenterEl.style, {
      position: 'absolute',
      left: '50%',
      top: '50%',
      transform: 'translate(-50%, -50%)',
      textAlign: 'center',
      width: '132px',
      pointerEvents: 'none',
      fontFamily: '"Inter","Segoe UI",system-ui,sans-serif',
    });
    this._wheelRing.appendChild(this._wheelCenterEl);

    this._wheelButtons = [];
    const r = 120;
    RADIAL_WHEEL_ITEMS.forEach((item, idx) => {
      const ang = (idx / RADIAL_WHEEL_ITEMS.length) * Math.PI * 2 - Math.PI * 0.5;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.tabIndex = -1;
      Object.assign(btn.style, {
        position: 'absolute',
        left: `${170 + Math.cos(ang) * r}px`,
        top: `${170 + Math.sin(ang) * r}px`,
        transform: 'translate(-50%, -50%)',
        width: '88px',
        height: '62px',
        borderRadius: '10px',
        border: '1px solid rgba(255,255,255,0.12)',
        background: 'rgba(18, 22, 32, 0.94)',
        color: '#eef0f4',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        cursor: 'pointer',
        outline: 'none',
        fontFamily: '"Inter","Segoe UI",system-ui,sans-serif',
        transition: 'transform 0.08s ease, border-color 0.08s ease, background 0.08s ease',
      });
      btn.addEventListener('mouseenter', () => {
        this._setHoveredWheelItem(item);
      });
      btn.addEventListener('click', () => {
        btn.blur();
        this._activateWheelItem(item);
        this.setWeaponWheelOpen(false);
      });
      this._wheelRing.appendChild(btn);
      this._wheelButtons.push({ item, btn, ang });
    });

    this._wheelOverlay.appendChild(this._wheelRing);
    document.body.appendChild(this._wheelOverlay);
  }

  _refreshWeaponWheel() {
    if (!this._wheelOverlay) return;
    const combat = this.combat;
    for (const entry of this._wheelButtons) {
      const { item, btn } = entry;
      const isHovered = this._wheelHoveredItem === item;
      let available = true;
      let subLabel = '';
      if (item.kind === 'weapon') {
        available = Boolean(combat?.unlocked?.[item.slot] ?? (item.slot === 1));
        if (item.slot === 1) {
          subLabel = combat?.knucklesOwned ? 'BRASS' : 'MELEE';
        } else if (available && combat?.ammo?.[item.slot]) {
          const a = combat.ammo[item.slot];
          subLabel = `${a.mag}/${a.reserve}`;
        } else {
          subLabel = 'LOCKED';
        }
      } else if (item.kind === 'medkit') {
        subLabel = this.medkits > 0 ? `${this.medkits} LEFT` : '$50 STIM';
      } else if (item.kind === 'armor') {
        subLabel = this.armorPlates > 0 ? `${this.armorPlates} LEFT` : '$75 PLATE';
      }

      const activeSlot = item.kind === 'weapon' && combat?.currentSlot === item.slot;
      btn.style.opacity = available ? '1' : '0.38';
      btn.style.borderColor = isHovered
        ? 'rgba(212, 178, 106, 0.95)'
        : activeSlot
          ? 'rgba(116, 255, 186, 0.65)'
          : 'rgba(255,255,255,0.12)';
      btn.style.background = isHovered
        ? 'rgba(38, 46, 64, 0.98)'
        : activeSlot
          ? 'rgba(22, 36, 38, 0.95)'
          : 'rgba(18, 22, 32, 0.94)';
      btn.style.transform = isHovered
        ? 'translate(-50%, -50%) scale(1.08)'
        : 'translate(-50%, -50%) scale(1)';

      btn.innerHTML = `
        <span style="font-size:17px;line-height:1;">${item.icon}</span>
        <span style="font-size:8.5px;font-weight:700;letter-spacing:0.06em;margin-top:3px;text-transform:uppercase;">${item.label}</span>
        <span style="font-size:8px;color:rgba(212,178,106,0.9);margin-top:2px;">${subLabel}</span>
      `;
    }

    const focus = this._wheelHoveredItem;
    const hp = Math.round(combat?.health ?? 100);
    const ap = Math.round(combat?.armor ?? 0);
    this._wheelCenterEl.innerHTML = `
      <div style="font-size:10px;font-weight:700;letter-spacing:0.16em;color:#d4b26a;">SLOW-MO WHEEL</div>
      <div style="font-size:11px;font-weight:700;color:#ffffff;margin-top:4px;">${focus ? focus.label.toUpperCase() : 'SELECT SLOT [1-7]'}</div>
      <div style="font-size:9px;color:rgba(238,240,244,0.72);margin-top:4px;">HP ${hp}% · ARMOR ${ap}%</div>
    `;
  }

  _setHoveredWheelItem(item) {
    this._wheelHoveredItem = item;
    this._refreshWeaponWheel();
  }

  _updateWheelHoverFromPointer() {
    if (!this.wheelOpen || !this._wheelRing) return;
    const cx = window.innerWidth * 0.5;
    const cy = window.innerHeight * 0.5;
    const dx = this._wheelPointerX - cx;
    const dy = this._wheelPointerY - cy;
    if (Math.hypot(dx, dy) < 28) return;

    const ang = Math.atan2(dy, dx);
    let best = null;
    let bestDiff = Infinity;
    for (const entry of this._wheelButtons) {
      const diff = Math.abs(normalizeAngle(ang - entry.ang));
      if (diff < bestDiff) {
        bestDiff = diff;
        best = entry.item;
      }
    }
    if (best && best !== this._wheelHoveredItem) {
      this._setHoveredWheelItem(best);
    }
  }

  setWeaponWheelOpen(open) {
    const next = Boolean(open) && !this._isMenuOrWastedLocked() && !this.cameraLocked;
    if (this.wheelOpen === next) return;
    this.wheelOpen = next;
    if (this._wheelOverlay) {
      this._wheelOverlay.style.display = next ? 'flex' : 'none';
    }
    if (next) {
      this._wheelHoveredItem = null;
      this._refreshWeaponWheel();
      if (document.pointerLockElement) {
        document.exitPointerLock?.();
      }
    } else {
      this.timeScale = 1.0;
      if (typeof window !== 'undefined') window.__viceTimeScale = 1.0;
    }
  }

  _activateWheelItem(item) {
    if (!item) return;
    const combat = this.combat;
    if (item.kind === 'weapon') {
      if (combat?.unlocked?.[item.slot]) {
        combat.equipSlot(item.slot);
      }
      return;
    }

    if (item.kind === 'medkit') {
      if (combat && combat.health >= combat.maxHealth) return;
      if (this.medkits > 0) {
        this.medkits -= 1;
      } else {
        this.onCreditsChange?.(-50);
      }
      if (combat) {
        combat.health = Math.min(combat.maxHealth, combat.health + 50);
        combat.stamina = Math.min(combat.maxStamina, combat.stamina + 30);
        combat._emitSurvival?.();
        combat._refreshHUD?.();
      }
      this._playWheelUseSound(true);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('vice:hud-toast', { detail: { message: 'MEDKIT APPLIED (+50 HP)' } }));
      }
      return;
    }

    if (item.kind === 'armor') {
      if (combat && combat.armor >= combat.maxArmor) return;
      if (this.armorPlates > 0) {
        this.armorPlates -= 1;
      } else {
        this.onCreditsChange?.(-75);
      }
      if (combat) {
        combat.armor = Math.min(combat.maxArmor, combat.armor + 50);
        combat._emitSurvival?.();
        combat._refreshHUD?.();
      }
      this._playWheelUseSound(false);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('vice:hud-toast', { detail: { message: 'KEVLAR PLATE EQUIPPED (+50 ARMOR)' } }));
      }
    }
  }

  _playWheelUseSound(isHeal) {
    const ctx = this._getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(isHeal ? 520 : 310, now);
    osc.frequency.exponentialRampToValueAtTime(isHeal ? 860 : 480, now + 0.16);
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.19);
  }

  applySpeedBoost(multiplier = 1.25, duration = 60) {
    this._speedBoost.multiplier = Math.max(1.0, Number(multiplier) || 1.25);
    this._speedBoost.timer = Math.max(0, Number(duration) || 60);
  }

  setWorldContext({
    crowd,
    physicsWorld,
    worldFoley,
    policeSystem,
    traffic,
    knockables,
    oceanSwimming,
    districts,
    missions,
    combat,
    companionAI,
  } = {}) {
    if (crowd !== undefined) this.crowd = crowd;
    if (physicsWorld !== undefined) this.physicsWorld = physicsWorld;
    if (worldFoley !== undefined) this.worldFoley = worldFoley;
    if (policeSystem !== undefined) this.policeSystem = policeSystem;
    if (traffic !== undefined) this.traffic = traffic;
    if (knockables !== undefined) this.knockables = knockables;
    if (oceanSwimming !== undefined) this.oceanSwimming = oceanSwimming;
    if (companionAI !== undefined) this.companionAI = companionAI;
    if (combat !== undefined) {
      this._combat = combat;
      this._hookCombatSystem(combat);
    }

    if (this.combat?.setWorldRefs) {
      this.combat.setWorldRefs({
        player: this,
        crowd: this.crowd,
        wanted: this.policeSystem,
        traffic: this.traffic,
        physicsWorld: this.physicsWorld,
        districts,
        missions,
        occluders: this.occluders,
        boxObstacles: this.boxObstacles,
        obstacles: this.obstacles,
        groundSampler: this.groundSampler,
      });
    }
    const active = this.getActive();
    if (active && this.combat?.attachToCharacter) {
      this.combat.attachToCharacter(active);
      this._syncEquippedWeaponVisibility(active);
    }
  }

  _sampleGround(x, z, refY = 0) {
    const sampled = this.groundSampler(x, z, refY);
    if (Number.isFinite(sampled)) return sampled;
    return sampleGroundHeight(x, z);
  }

  _createPlayerCapsuleBody(x, y, z) {
    if (!this.physicsWorld) return null;
    try {
      const body = new CANNON.Body({
        mass: 0,
        type: CANNON.Body.KINEMATIC,
        position: new CANNON.Vec3(x, y + PLAYER_CAPSULE_ROOT_OFFSET, z),
        collisionFilterGroup: 0,
        collisionFilterMask: 0,
        collisionResponse: false,
      });
      body.addShape(new CANNON.Sphere(PLAYER_CAPSULE_RADIUS), new CANNON.Vec3(0, -0.54, 0));
      body.addShape(new CANNON.Sphere(PLAYER_CAPSULE_RADIUS), new CANNON.Vec3(0, 0, 0));
      body.addShape(new CANNON.Sphere(PLAYER_CAPSULE_RADIUS), new CANNON.Vec3(0, 0.54, 0));
      this.physicsWorld.addBody(body);
      return body;
    } catch {
      return null;
    }
  }

  _syncCharacterCapsuleBody(ch) {
    if (!ch?.body || !ch?.pivot) return;
    const p = ch.pivot.position;
    ch.body.position.set(p.x, p.y + (ch.capsuleRootOffset ?? PLAYER_CAPSULE_ROOT_OFFSET), p.z);
  }

  _seatRigFeetFlush(rig) {
    if (!rig?.pivot?.children?.[0]) return;
    rig.pivot.updateMatrixWorld(true);
    const box = computeVisibleCharacterBox(rig.pivot);
    if (!box.isEmpty() && Number.isFinite(box.min.y)) {
      const footErr = box.min.y - rig.pivot.position.y;
      if (Math.abs(footErr) > 0.004 && Math.abs(footErr) < 5.0) {
        rig.pivot.children[0].position.y -= footErr;
        rig.pivot.updateMatrixWorld(true);
        captureRigRestPose(rig.pivot);
      }
    }
  }

  registerProtagonist(key, rig, { displayName, spawn, accentColor } = {}) {
    if (!rig?.pivot) return;

    const isLucia = key === 'female' || isLuciaCharacterRig(rig) || /lucia/i.test(String(displayName || ''));
    const resolvedKey = key || (isLucia ? 'female' : 'male');

    const animator = new CharacterAnimator(rig.pivot, rig.clips);
    const sx = spawn?.x ?? (isLucia ? -14.0 : -11.5);
    const sz = spawn?.z ?? (isLucia ? -10.0 : -8.5);
    const sampledY = this._sampleGround(sx, sz, spawn?.y ?? 0);
    const sy = Number.isFinite(spawn?.y) && Math.abs(spawn.y - sampledY) <= 0.4
      ? Math.max(sampledY, spawn.y)
      : sampledY;
    const syaw = spawn?.yaw ?? Math.PI;

    rig.pivot.position.set(sx, sy, sz);
    rig.pivot.rotation.y = syaw;
    rig.pivot.name = isLucia ? 'Protagonist_Lucia' : 'Protagonist_Marcus';
    this.scene.add(rig.pivot);

    animator.play('idle', { fadeDuration: 0, timeScale: 1 });
    animator.mixer.update(0.016);
    this._seatRigFeetFlush(rig);

    const body = this._createPlayerCapsuleBody(sx, sy, sz);

    this.characters[resolvedKey] = {
      key: resolvedKey,
      displayName: displayName || (isLucia ? 'LUCIA' : 'MARCUS'),
      accentColor: accentColor || (isLucia ? '#e288b4' : '#d4b26a'),
      rig,
      pivot: rig.pivot,
      body,
      capsuleRootOffset: PLAYER_CAPSULE_ROOT_OFFSET,
      animator,
      yaw: syaw,
      vel: new THREE.Vector3(),
      vy: 0,
      grounded: true,
      dead: false,
      inWater: false,
      swimming: false,
      oxygen: 100,
      wetness: 0,
      _prevSpace: false,
      _waterStepDist: 0,
      speed: 0,
      health: 100,
      armor: 100,
      stamina: 100,
      energy: 100,
      inVehicle: false,
      emoting: false,
      isMoving: false,
      isSprinting: false,
      isCrouching: false,
      inCover: false,
      coverNormal: new THREE.Vector3(0, 0, 1),
      coverPos: new THREE.Vector3(),
      coverIsLow: false,
      coverBoundLen: 2.0,
      coverPeeking: false,
      crouchBlend: 0,
    };

    if (isLucia) {
      this.crowd?.hideStoryNpc?.('lucia');
      if (typeof window !== 'undefined') window.__crowdManager?.hideStoryNpc?.('lucia');
    }

    if (!this.characters[this.activeKey] || resolvedKey === 'male') {
      this.activeKey = resolvedKey;
      this.combat?.attachToCharacter?.(this.characters[resolvedKey]);
      this._syncEquippedWeaponVisibility(this.characters[resolvedKey]);
    }
  }

  getActive() {
    return this.characters[this.activeKey] || Object.values(this.characters)[0] || null;
  }

  getInactive() {
    const active = this.getActive();
    for (const ch of Object.values(this.characters)) {
      if (ch !== active) return ch;
    }
    return null;
  }

  getAll() {
    return Object.values(this.characters);
  }

  _isMissionModalOpen() {
    if (typeof window !== 'undefined' && typeof window.__isMissionMenuOpen === 'function') {
      if (window.__isMissionMenuOpen()) return true;
    }
    if (typeof document !== 'undefined') {
      const modal = document.querySelector(
        '#mission-menu, #mission-modal, #missions-modal, #mission-overlay, .mission-modal, [data-mission-modal]'
      );
      if (modal && !modal.classList.contains('hidden')) {
        const style = window.getComputedStyle(modal);
        if (style.display !== 'none' && style.visibility !== 'hidden' && parseFloat(style.opacity || '1') > 0) {
          return true;
        }
      }
    }
    return false;
  }

  snapCameraToActive() {
    const active = this.getActive();
    if (!active) return;
    this.camYaw = active.yaw + Math.PI;
    this.camPitch = 0.2;
    const { desiredPos, lookAt } = this._computeCameraGoal(active.pivot.position, false, active);
    this.camPos.copy(desiredPos);
    this.camLook.copy(lookAt);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
  }

  _hideCompanionPropsOnPivot(pivot) {
    if (!pivot) return;
    pivot.traverse((obj) => {
      if (obj.name === 'CompanionCarbine') {
        obj.visible = false;
      }
    });
  }

  _syncEquippedWeaponVisibility(ch) {
    if (!ch?.pivot) return;
    this._hideCompanionPropsOnPivot(ch.pivot);
    const combat = this.combat;
    if (combat?._weaponGroup) {
      combat._weaponGroup.visible = !ch.inVehicle && (combat.currentSlot ?? 1) > 1;
    }
  }

  _resetUpperBodyRig(ch) {
    if (!ch?.pivot) return;
    ch.emoting = false;
    ch.inCover = false;
    ch.coverPeeking = false;
    const bm = ch.rig?.boneMap;
    if (bm && ch.pivot.userData?._restPose) {
      const upper = new Set([
        bm.hips, bm.spine, bm.spine1, bm.spine2, bm.neck, bm.head,
        bm.leftShoulder, bm.leftUpperArm, bm.leftLowerArm, bm.leftHand,
        bm.rightShoulder, bm.rightUpperArm, bm.rightLowerArm, bm.rightHand,
      ].filter(Boolean));
      restoreRigPose(ch.pivot, (bone) => upper.has(bone));
    }
    if (ch.animator) {
      ch.animator.mixer.timeScale = 1;
      const idleAction = ch.animator.actions.idle || Object.values(ch.animator.actions)[0];
      if (idleAction) {
        idleAction.enabled = true;
        idleAction.setEffectiveTimeScale(1);
        idleAction.setEffectiveWeight(1);
        idleAction.reset().play();
        ch.animator.activeAction = idleAction;
        ch.animator.activeState = 'idle';
      }
      ch.animator.mixer.update(0.025);
    }
    ch.pivot.updateMatrixWorld(true);
  }

  switchCharacter() {
    const keys = Object.keys(this.characters);
    if (keys.length < 2) return this.getActive();
    const prev = this.getActive();
    const nextIdx = (keys.indexOf(this.activeKey) + 1) % keys.length;
    this.activeKey = keys[nextIdx];
    const next = this.getActive();
    if (next && next !== prev) {
      this._resetUpperBodyRig(prev);
      this._resetUpperBodyRig(next);
      this.combat?.attachToCharacter?.(next);
      this._syncEquippedWeaponVisibility(next);
      this.camYaw = next.yaw + Math.PI;
      this.onCharacterSwitch?.(next, prev);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('vice:character-switched', {
            detail: { active: next.displayName, prev: prev?.displayName },
          })
        );
      }
    }
    return next;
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

  _ensureSprintAudioNodes() {
    const ctx = this._getAudioContext();
    if (!ctx || ctx.state !== 'running') return null;
    if (!this._windGain) {
      const len = Math.floor(ctx.sampleRate * 1.5);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;

      const windFilter = ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.value = 340;
      windFilter.Q.value = 0.65;

      const windGain = ctx.createGain();
      windGain.gain.value = 0.0;

      const breathFilter = ctx.createBiquadFilter();
      breathFilter.type = 'bandpass';
      breathFilter.frequency.value = 620;
      breathFilter.Q.value = 1.4;

      const breathGain = ctx.createGain();
      breathGain.gain.value = 0.0;

      src.connect(windFilter).connect(windGain).connect(ctx.destination);
      src.connect(breathFilter).connect(breathGain).connect(ctx.destination);
      src.start();

      this._windSource = src;
      this._windFilter = windFilter;
      this._windGain = windGain;
      this._breathFilter = breathFilter;
      this._breathGain = breathGain;
    }
    return ctx;
  }

  _fadeSprintAudio(targetWind, targetBreath = 0) {
    if (!this._audioCtx || !this._windGain) return;
    const now = this._audioCtx.currentTime;
    this._windGain.gain.setTargetAtTime(targetWind, now, 0.09);
    if (this._breathGain) {
      this._breathGain.gain.setTargetAtTime(targetBreath, now, 0.08);
    }
  }

  _updateSprintBreathAndWindAudio(dt, activelySprinting, stamina) {
    if (activelySprinting && this._audioCtx?.state === 'running') {
      this._ensureSprintAudioNodes();
    }
    if (!this._windGain || !this._audioCtx || this._audioCtx.state !== 'running') return;
    const now = this._audioCtx.currentTime;

    if (activelySprinting) {
      this._windFilter?.frequency?.setTargetAtTime(380 + this._sprintBlend * 220, now, 0.08);
      this._windGain.gain.setTargetAtTime(0.022 * this._sprintBlend, now, 0.09);
    } else {
      this._windGain.gain.setTargetAtTime(0, now, 0.08);
    }

    if (stamina < 35 && (activelySprinting || this._sprintBlend > 0.15)) {
      this._breathPhase += dt * (4.2 + (35 - stamina) * 0.08);
      const pulse = Math.max(0, Math.sin(this._breathPhase));
      const intensity = ((35 - stamina) / 35) * 0.038 * pulse;
      this._breathFilter?.frequency?.setTargetAtTime(520 + pulse * 260, now, 0.04);
      this._breathGain?.gain?.setTargetAtTime(intensity, now, 0.04);
    } else {
      this._breathGain?.gain?.setTargetAtTime(0, now, 0.1);
    }
  }

  _playFootstepFoley(pos, isSprinting) {
    const foley = this.worldFoley || (typeof window !== 'undefined' ? window.__worldFoley : null);
    if (foley?.triggerFootstep) {
      foley.triggerFootstep(pos, { isSprinting });
      return;
    }
    const ctx = this._audioCtx;
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = isSprinting ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(isSprinting ? 128 : 88, now);
    osc.frequency.exponentialRampToValueAtTime(isSprinting ? 46 : 36, now + (isSprinting ? 0.075 : 0.055));
    g.gain.setValueAtTime(isSprinting ? 0.075 : 0.028, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (isSprinting ? 0.08 : 0.06));
    osc.connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  _emitSprintKickup(pos, fwdDir) {
    const count = 3;
    for (let i = 0; i < count; i++) {
      const mat = this._dustMat.clone();
      const puff = new THREE.Mesh(this._dustGeo, mat);
      const backX = -fwdDir.x;
      const backZ = -fwdDir.z;
      puff.position.set(
        pos.x + (Math.random() - 0.5) * 0.35,
        pos.y + 0.09,
        pos.z + (Math.random() - 0.5) * 0.35
      );
      puff.scale.setScalar(0.45 + Math.random() * 0.25);
      this.scene.add(puff);
      this._particles.push({
        mesh: puff,
        vx: backX * (1.1 + Math.random() * 1.4) + (Math.random() - 0.5) * 0.8,
        vy: 0.45 + Math.random() * 0.55,
        vz: backZ * (1.1 + Math.random() * 1.4) + (Math.random() - 0.5) * 0.8,
        gravity: -0.2,
        age: 0,
        life: 0.32 + Math.random() * 0.14,
        isDust: true,
        disposeMat: true,
      });
    }
  }

  _playKnucklePainSounds() {
    const ctx = this._getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const thudOsc = ctx.createOscillator();
    const thudGain = ctx.createGain();
    thudOsc.type = 'triangle';
    thudOsc.frequency.setValueAtTime(145, now);
    thudOsc.frequency.exponentialRampToValueAtTime(38, now + 0.11);
    thudGain.gain.setValueAtTime(0.42, now);
    thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    thudOsc.connect(thudGain).connect(ctx.destination);
    thudOsc.start(now);
    thudOsc.stop(now + 0.14);

    const bufLen = Math.floor(ctx.sampleRate * 0.09);
    const noiseBuf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufLen * 0.28));
    }
    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(950, now);
    bp.Q.value = 1.2;
    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.32, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    noiseSrc.connect(bp).connect(noiseGain).connect(ctx.destination);
    noiseSrc.start(now);

    const gruntOsc = ctx.createOscillator();
    const gruntFilter = ctx.createBiquadFilter();
    const gruntGain = ctx.createGain();
    const baseFreq = 138;
    gruntOsc.type = 'sawtooth';
    gruntOsc.frequency.setValueAtTime(baseFreq, now + 0.03);
    gruntOsc.frequency.exponentialRampToValueAtTime(baseFreq * 0.68, now + 0.24);
    gruntFilter.type = 'lowpass';
    gruntFilter.frequency.setValueAtTime(540, now + 0.03);
    gruntFilter.frequency.exponentialRampToValueAtTime(240, now + 0.24);
    gruntGain.gain.setValueAtTime(0.001, now + 0.02);
    gruntGain.gain.linearRampToValueAtTime(0.24, now + 0.06);
    gruntGain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    gruntOsc.connect(gruntFilter).connect(gruntGain).connect(ctx.destination);
    gruntOsc.start(now + 0.02);
    gruntOsc.stop(now + 0.27);
  }

  _playFleshHitSound() {
    const ctx = this._getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(118, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.1);
    gain.gain.setValueAtTime(0.35, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  _playKillConfirmSound() {
    const ctx = this._getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(760, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.11);
    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  _playJumpTakeoffSound() {
    const ctx = this._getAudioContext();
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(95, now);
    osc.frequency.exponentialRampToValueAtTime(185, now + 0.08);
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  _playLandingFoleySound(intensity = 0.8) {
    const foley = this.worldFoley || (typeof window !== 'undefined' ? window.__worldFoley : null);
    if (foley?.triggerImpact) {
      foley.triggerImpact(intensity);
      return;
    }
    const ctx = this._getAudioContext();
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(105, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.11);
    gain.gain.setValueAtTime(0.18 * intensity, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  _playWaterSplashSound(intensity = 1.0) {
    const ctx = this._getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dur = 0.28;
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      ch[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.36));
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const lp = ctx.createBiquadFilter();
    lp.type = 'bandpass';
    lp.frequency.setValueAtTime(680, now);
    lp.frequency.exponentialRampToValueAtTime(1500, now + 0.14);
    lp.Q.value = 0.7;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.26 * intensity, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(lp).connect(g).connect(ctx.destination);
    src.start(now);
  }

  _triggerHitMarker(lethal = false) {
    this._hitMarkerTimer = lethal ? 0.24 : 0.14;
    this._hitMarkerLethal = lethal;
    if (lethal) {
      this._playKillConfirmSound();
    }
  }

  _spawnBloodBurstAndDecal(hitPos, hitNormal) {
    const n = hitNormal ? hitNormal.clone().normalize() : new THREE.Vector3(0, 0.4, 1);
    for (let i = 0; i < 12; i++) {
      const slot = this._bloodParticlePool.find((b) => !b.inUse) || this._bloodParticlePool[0];
      if (!slot) break;
      if (!slot.inUse) {
        slot.inUse = true;
        this._activeBloodParticles.push(slot);
      }
      slot.mesh.position.copy(hitPos);
      slot.mesh.scale.setScalar(0.65 + Math.random() * 0.85);
      slot.mat.opacity = 0.92;
      slot.mesh.visible = true;
      slot.vx = n.x * (1.8 + Math.random() * 2.8) + (Math.random() - 0.5) * 2.8;
      slot.vy = 0.8 + Math.random() * 2.5;
      slot.vz = n.z * (1.8 + Math.random() * 2.8) + (Math.random() - 0.5) * 2.8;
      slot.age = 0;
      slot.life = 0.36 + Math.random() * 0.22;
    }

    const decal = this._bloodDecalPool[this._bloodDecalCursor];
    this._bloodDecalCursor = (this._bloodDecalCursor + 1) % this._bloodDecalPool.length;
    if (decal) {
      const gx = hitPos.x + (Math.random() - 0.5) * 0.45;
      const gz = hitPos.z + (Math.random() - 0.5) * 0.45;
      const gy = this._sampleGround(gx, gz, hitPos.y);
      decal.position.set(gx, gy + 0.024, gz);
      decal.rotation.set(-Math.PI * 0.5, 0, Math.random() * Math.PI * 2);
      decal.scale.set(0.75 + Math.random() * 0.85, 0.75 + Math.random() * 0.85, 1);
      decal.visible = true;
    }
  }

  _spawnBulletHoleDecal(hitPos, hitNormal, surfaceType) {
    if (surfaceType !== 'concrete' && surfaceType !== 'metal') return;
    const decal = this._bulletDecalPool[this._bulletDecalCursor];
    this._bulletDecalCursor = (this._bulletDecalCursor + 1) % this._bulletDecalPool.length;
    if (!decal) return;
    const n = hitNormal ? hitNormal.clone().normalize() : new THREE.Vector3(0, 1, 0);
    decal.material = surfaceType === 'metal' ? this._bulletDecalMatMetal : this._bulletDecalMatConcrete;
    decal.position.copy(hitPos).addScaledVector(n, 0.022);
    decal.lookAt(this._tmpVecA.copy(decal.position).add(n));
    decal.scale.setScalar(0.85 + Math.random() * 0.5);
    decal.visible = true;
  }

  _handleSurfaceImpactExtras(hitPos, hitNormal, surfaceType) {
    if (surfaceType === 'flesh') {
      this._spawnBloodBurstAndDecal(hitPos, hitNormal);
    } else if (surfaceType === 'concrete' || surfaceType === 'metal') {
      this._spawnBulletHoleDecal(hitPos, hitNormal, surfaceType);
    }
  }

  _emitLandingDust(pos, intensity = 1.0) {
    const count = intensity > 0.7 ? 10 : 6;
    for (let i = 0; i < count; i++) {
      const mat = this._dustMat.clone();
      const puff = new THREE.Mesh(this._dustGeo, mat);
      const ang = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const spd = (0.9 + Math.random() * 1.25) * intensity;
      puff.position.set(pos.x + Math.cos(ang) * 0.18, pos.y + 0.08, pos.z + Math.sin(ang) * 0.18);
      puff.scale.setScalar(0.55);
      this.scene.add(puff);
      this._particles.push({
        mesh: puff,
        vx: Math.cos(ang) * spd,
        vy: 0.35 + Math.random() * 0.45,
        vz: Math.sin(ang) * spd,
        gravity: -0.25,
        age: 0,
        life: 0.38 + Math.random() * 0.16,
        isDust: true,
        disposeMat: true,
      });
    }
  }

  _triggerWaterSplash(pos, intensity = 1.0) {
    const foley = this.worldFoley || (typeof window !== 'undefined' ? window.__worldFoley : null);
    if (foley?.triggerWaterSplash) {
      if (foley.triggerWaterSplash(pos, intensity) === false) return;
    } else {
      this._playWaterSplashSound(intensity);
    }

    const count = intensity > 0.7 ? 14 : 6;
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(this._splashGeo, this._splashMat.clone());
      m.position.set(
        pos.x + (Math.random() - 0.5) * 0.4,
        pos.y + 0.25,
        pos.z + (Math.random() - 0.5) * 0.4
      );
      const ang = Math.random() * Math.PI * 2;
      const spd = (1.0 + Math.random() * 2.2) * intensity;
      this.scene.add(m);
      this._particles.push({
        mesh: m,
        vx: Math.cos(ang) * spd,
        vy: (2.2 + Math.random() * 2.4) * intensity,
        vz: Math.sin(ang) * spd,
        gravity: 9.8,
        age: 0,
        life: 0.42 + Math.random() * 0.2,
        isDust: true,
        disposeMat: true,
      });
    }
  }

  _emitWallImpactParticles(hitPos, hitNormal) {
    const normal = hitNormal ? hitNormal.clone().normalize() : new THREE.Vector3(0, 0.3, 1);

    for (let i = 0; i < 16; i++) {
      const chip = new THREE.Mesh(this._chipGeo, this._chipMat);
      chip.position.copy(hitPos).addScaledVector(normal, 0.04);
      chip.scale.setScalar(0.55 + Math.random() * 0.9);
      chip.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      this.scene.add(chip);

      const spreadX = (Math.random() - 0.5) * 3.4;
      const spreadZ = (Math.random() - 0.5) * 3.4;
      this._particles.push({
        mesh: chip,
        vx: normal.x * (1.8 + Math.random() * 2.6) + spreadX,
        vy: 1.2 + Math.random() * 2.8,
        vz: normal.z * (1.8 + Math.random() * 2.6) + spreadZ,
        rx: (Math.random() - 0.5) * 14,
        ry: (Math.random() - 0.5) * 14,
        gravity: 13.5,
        age: 0,
        life: 0.55 + Math.random() * 0.3,
        isDust: false,
        disposeMat: false,
      });
    }

    for (let i = 0; i < 7; i++) {
      const mat = this._dustMat.clone();
      const puff = new THREE.Mesh(this._dustGeo, mat);
      puff.position.copy(hitPos).addScaledVector(normal, 0.08);
      puff.scale.setScalar(0.65);
      this.scene.add(puff);
      this._particles.push({
        mesh: puff,
        vx: normal.x * (0.4 + Math.random() * 0.9) + (Math.random() - 0.5) * 1.1,
        vy: 0.35 + Math.random() * 0.9,
        vz: normal.z * (0.4 + Math.random() * 0.9) + (Math.random() - 0.5) * 1.1,
        gravity: -0.4,
        age: 0,
        life: 0.48 + Math.random() * 0.25,
        isDust: true,
        disposeMat: true,
      });
    }
  }

  _updateParticles(dt) {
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
      if (p.rx) p.mesh.rotation.x += p.rx * dt;
      if (p.ry) p.mesh.rotation.y += p.ry * dt;

      if (p.isDust) {
        const t = p.age / p.life;
        p.mesh.scale.setScalar(0.65 + t * 2.1);
        p.mesh.material.opacity = 0.52 * (1 - t);
      } else {
        const floorY = this._sampleGround(p.mesh.position.x, p.mesh.position.z, p.mesh.position.y) + 0.02;
        if (p.mesh.position.y < floorY) {
          p.mesh.position.y = floorY;
          p.vy = Math.abs(p.vy) * 0.32;
          p.vx *= 0.65;
          p.vz *= 0.65;
        }
      }
    }

    for (let i = this._activeBloodParticles.length - 1; i >= 0; i--) {
      const b = this._activeBloodParticles[i];
      b.age += dt;
      if (b.age >= b.life) {
        b.mesh.visible = false;
        b.inUse = false;
        this._activeBloodParticles.splice(i, 1);
        continue;
      }
      b.vy -= 14.5 * dt;
      b.mesh.position.x += b.vx * dt;
      b.mesh.position.y += b.vy * dt;
      b.mesh.position.z += b.vz * dt;
      b.mat.opacity = 0.92 * (1 - b.age / b.life);
    }
  }

  _updatePedestrianRagdollsAndKillConfirms(dt) {
    const crowdNpcs = (this.crowd || window.__crowdManager)?.npcs || [];
    const hostiles = this.combat?._hostiles || [];
    const allPeds = crowdNpcs.concat(hostiles);

    for (let i = 0; i < allPeds.length; i++) {
      const ped = allPeds[i];
      if (!ped?.pivot) continue;

      if (!ped.dead) {
        this._knownAliveSet.add(ped);
        const st = this._ragdollStates.get(ped);
        if (st && st.wasDead) {
          ped.pivot.rotation.x = 0;
          ped.pivot.rotation.z = 0;
          this._ragdollStates.delete(ped);
        }
        if ((ped.staggerTimer || 0) > 0 && ped.knockbackVel) {
          const bm = ped.clone?.boneMap;
          if (bm?.spine) {
            const lean = Math.sin(Math.min(1, ped.staggerTimer) * Math.PI) * 0.34;
            bm.spine.rotation.x = THREE.MathUtils.clamp(bm.spine.rotation.x + lean * dt * 6, -0.42, 0.52);
          }
        }
        continue;
      }

      if (this._knownAliveSet.has(ped)) {
        this._knownAliveSet.delete(ped);
        this._triggerHitMarker(true);
        const kDir = ped.knockbackVel && ped.knockbackVel.lengthSq() > 0.01
          ? ped.knockbackVel.clone().normalize()
          : new THREE.Vector3(0, 0, -1);
        const hitOrigin = ped.pivot.position.clone().setY(ped.pivot.position.y + 1.0);
        this._spawnBloodBurstAndDecal(hitOrigin, kDir.clone().negate());

        const fallPitch = -Math.PI * 0.48;
        const fallRoll = (Math.random() - 0.5) * 0.55;
        this._ragdollStates.set(ped, {
          wasDead: true,
          vel: kDir.multiplyScalar(3.6).setY(1.8),
          pitch: ped.pivot.rotation.x || 0,
          targetPitch: fallPitch,
          roll: ped.pivot.rotation.z || 0,
          targetRoll: fallRoll,
          bounceDone: false,
        });
      }

      const rs = this._ragdollStates.get(ped);
      if (rs) {
        rs.vel.y -= 16.0 * dt;
        ped.pivot.position.addScaledVector(rs.vel, dt);
        const floorY = this._sampleGround(ped.pivot.position.x, ped.pivot.position.z, ped.pivot.position.y) + 0.14;
        if (ped.pivot.position.y <= floorY) {
          ped.pivot.position.y = floorY;
          if (!rs.bounceDone && rs.vel.y < -1.5) {
            rs.vel.y = Math.abs(rs.vel.y) * 0.24;
            rs.vel.x *= 0.4;
            rs.vel.z *= 0.4;
            rs.bounceDone = true;
          } else {
            rs.vel.set(0, 0, 0);
          }
        }
        rs.pitch = THREE.MathUtils.lerp(rs.pitch, rs.targetPitch, Math.min(1, dt * 11));
        rs.roll = THREE.MathUtils.lerp(rs.roll, rs.targetRoll, Math.min(1, dt * 9));
        ped.pivot.rotation.x = rs.pitch;
        ped.pivot.rotation.z = rs.roll;

        const bm = ped.clone?.boneMap;
        if (bm?.leftUpperArm) bm.leftUpperArm.rotation.z = -0.65;
        if (bm?.rightUpperArm) bm.rightUpperArm.rotation.z = 0.65;
        if (bm?.leftLowerLeg) bm.leftLowerLeg.rotation.x = 0.35;
      }
    }
  }

  _raycastBoxObstacles(origin, dir, maxDist) {
    let closest = null;
    for (let i = 0; i < this.boxObstacles.length; i++) {
      const b = this.boxObstacles[i];
      const minY = b.minY ?? 0;
      const maxY = b.maxY ?? 18;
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

  _executePunchImpact(ch) {
    const forward = new THREE.Vector3(Math.sin(ch.yaw), 0, Math.cos(ch.yaw)).normalize();
    const fistOrigin = new THREE.Vector3(
      ch.pivot.position.x,
      ch.pivot.position.y + (ch.isCrouching ? 0.92 : 1.32),
      ch.pivot.position.z
    );

    const crowd = this.crowd || (typeof window !== 'undefined' ? window.__crowdManager : null);
    const npcs = crowd?.npcs || [];
    const hostiles = this.combat?._hostiles || [];
    const targets = npcs.concat(hostiles);

    for (let i = 0; i < targets.length; i++) {
      const npc = targets[i];
      if (!npc?.pivot || npc.dead) continue;
      if (npc.isStoryNpc || npc.protected || npc.invulnerable) continue;
      const toNpc = new THREE.Vector3().subVectors(npc.pivot.position, ch.pivot.position);
      toNpc.y = 0;
      const dist = toNpc.length();
      if (dist <= 1.35 && dist > 0.01) {
        const dirToNpc = toNpc.clone().divideScalar(dist);
        if (dirToNpc.dot(forward) > 0.28) {
          this._playFleshHitSound();
          const hitPt = npc.pivot.position.clone().setY(npc.pivot.position.y + 1.15);
          this._spawnBloodBurstAndDecal(hitPt, forward.clone().negate());

          npc.pivot.position.addScaledVector(forward, 0.58);
          if (npc.vel) npc.vel.addScaledVector(forward, 5.2);
          npc.knockbackVel = forward.clone().multiplyScalar(5.8);
          npc.staggerTimer = 1.15;
          const dmg = this.combat?.knucklesOwned ? 36 : 26;
          npc.hp = (npc.hp ?? 100) - dmg;
          const lethal = npc.hp <= 0;
          this._triggerHitMarker(lethal);
          if (lethal) {
            npc.dead = true;
            npc.pausedTimer = 15.0;
          }
          const police = this.policeSystem || (typeof window !== 'undefined' ? window.__policeSystem : null);
          police?.reportCrime?.('assault', ch.pivot.position);
          if (police && police.stars < 1) police.setWantedLevel?.(1);
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('vcpd-crime', { detail: { type: 'assault', position: ch.pivot.position.clone() } }));
          }
          return;
        }
      }
    }

    const pWorld = this.physicsWorld || (typeof window !== 'undefined' ? window.__physicsWorld : null);
    if (pWorld?.bodies) {
      const targetPt = fistOrigin.clone().addScaledVector(forward, 0.95);
      for (const body of pWorld.bodies) {
        if (!body || body.mass <= 0 || body.mass > 600) continue;
        const dx = body.position.x - targetPt.x;
        const dy = body.position.y - targetPt.y;
        const dz = body.position.z - targetPt.z;
        if (dx * dx + dy * dy + dz * dz < 1.35 * 1.35) {
          body.wakeUp?.();
          body.applyImpulse(new CANNON.Vec3(forward.x * 420, 140, forward.z * 420));
          this._playFleshHitSound();
          return;
        }
      }
    }

    let wallHit = null;
    if (this.occluders.length > 0) {
      this.raycaster.set(fistOrigin, forward);
      this.raycaster.near = 0.05;
      this.raycaster.far = 1.2;
      const hits = this.raycaster.intersectObjects(this.occluders, true);
      if (hits.length > 0) {
        const h = hits[0];
        const normal = h.face?.normal
          ? h.face.normal.clone().transformDirection(h.object.matrixWorld).normalize()
          : forward.clone().negate();
        wallHit = { point: h.point.clone(), normal };
      }
    }

    if (!wallHit && this.boxObstacles.length > 0) {
      const boxHit = this._raycastBoxObstacles(fistOrigin, forward, 1.2);
      if (boxHit) {
        wallHit = { point: boxHit.point, normal: boxHit.normal };
      }
    }

    if (wallHit) {
      this._playKnucklePainSounds();
      this.painRecoil.active = true;
      this.painRecoil.elapsed = 0;
      this.cameraShake = 0.22;

      if (this.combat) {
        this.combat.applyDamage(5);
        this.combat.stamina = Math.max(0, this.combat.stamina - 10);
      }
      this._emitWallImpactParticles(wallHit.point, wallHit.normal);
    }
  }

  _findNearestCover(ch) {
    if (!ch?.pivot) return null;
    const p = ch.pivot.position;
    let best = null;
    let bestDist = 1.65;

    for (let i = 0; i < this.boxObstacles.length; i++) {
      const b = this.boxObstacles[i];
      if (!b || (b.maxY ?? 10) < 0.75) continue;
      const cx = THREE.MathUtils.clamp(p.x, b.minX, b.maxX);
      const cz = THREE.MathUtils.clamp(p.z, b.minZ, b.maxZ);
      const dx = p.x - cx;
      const dz = p.z - cz;
      const d = Math.hypot(dx, dz);
      if (d < bestDist && d > 0.05) {
        bestDist = d;
        const n = new THREE.Vector3(dx / d, 0, dz / d);
        best = {
          dist: d,
          normal: n,
          snapPos: new THREE.Vector3(cx + n.x * 0.48, p.y, cz + n.z * 0.48),
          isLow: (b.maxY ?? 10) <= 1.65,
        };
      }
    }

    const cars = [];
    const vp = typeof window !== 'undefined' ? window.__vehiclePhysics : null;
    if (vp?.root && vp.state === 'on_foot') cars.push(vp.root.position);
    const tm = this.traffic || (typeof window !== 'undefined' ? window.__trafficManager : null);
    if (tm?.parkedVehicles) {
      for (const pk of tm.parkedVehicles) {
        if (pk?.root) cars.push(pk.root.position);
      }
    }
    for (let i = 0; i < cars.length; i++) {
      const cp = cars[i];
      const dx = p.x - cp.x;
      const dz = p.z - cp.z;
      const d = Math.hypot(dx, dz);
      if (d < 2.35 && d > 0.4) {
        const edgeDist = Math.max(0.05, d - 1.15);
        if (edgeDist < bestDist) {
          bestDist = edgeDist;
          const n = new THREE.Vector3(dx / d, 0, dz / d);
          best = {
            dist: edgeDist,
            normal: n,
            snapPos: new THREE.Vector3(cp.x + n.x * 1.48, p.y, cp.z + n.z * 1.48),
            isLow: true,
          };
        }
      }
    }
    return best;
  }

  _enterCover(ch, cov) {
    ch.inCover = true;
    ch.isCrouching = true;
    ch.emoting = false;
    ch.coverNormal.copy(cov.normal);
    ch.coverPos.copy(cov.snapPos);
    ch.coverIsLow = cov.isLow;
    ch.coverPeeking = false;
    ch.pivot.position.x = cov.snapPos.x;
    ch.pivot.position.z = cov.snapPos.z;
    ch.yaw = Math.atan2(cov.normal.x, cov.normal.z);
    ch.pivot.rotation.y = ch.yaw;
    this._syncCharacterCapsuleBody(ch);
  }

  _exitCover(ch) {
    ch.inCover = false;
    ch.coverPeeking = false;
  }

  _getCharacterBasis(pivot) {
    const q = pivot.quaternion;
    this._vF.set(0, 0, 1).applyQuaternion(q).normalize();
    this._vU.set(0, 1, 0).applyQuaternion(q).normalize();
    this._vR.set(-1, 0, 0).applyQuaternion(q).normalize();
  }

  _composeDir(f, r, u, out = this._vTarget) {
    return out
      .set(0, 0, 0)
      .addScaledVector(this._vF, f)
      .addScaledVector(this._vR, r)
      .addScaledVector(this._vU, u)
      .normalize();
  }

  _aimBoneToward(bone, childBone, targetWorldDir, blend = 1.0) {
    if (!bone || !childBone) return;
    bone.updateMatrixWorld(true);
    childBone.updateMatrixWorld(true);

    bone.getWorldPosition(this._vPosA);
    childBone.getWorldPosition(this._vPosB);

    this._vDirCur.subVectors(this._vPosB, this._vPosA);
    if (this._vDirCur.lengthSq() < 1e-6) return;
    this._vDirCur.normalize();

    this._vDirDst.copy(targetWorldDir).normalize();
    this._qDelta.setFromUnitVectors(this._vDirCur, this._vDirDst);

    bone.getWorldQuaternion(this._qCurW);
    this._qTargetL.copy(this._qDelta).multiply(this._qCurW);

    if (bone.parent) {
      bone.parent.getWorldQuaternion(this._qParentW);
      this._qTargetL.premultiply(this._qParentW.invert());
    }
    this._qTargetL.normalize();

    if (blend < 0.999) {
      bone.quaternion.slerp(this._qTargetL, Math.min(1, blend));
    } else {
      bone.quaternion.copy(this._qTargetL);
    }
    bone.updateMatrixWorld(true);
  }

  _applyCombatAndJumpProceduralPose(ch) {
    const bm = ch.rig?.boneMap;
    if (!bm || !ch?.pivot) return;

    ch.pivot.updateMatrixWorld(true);
    this._getCharacterBasis(ch.pivot);

    const crouchWeight = ch.crouchBlend || 0;
    if (crouchWeight > 0.02 && ch.grounded) {
      const peekLift = ch.coverPeeking ? 0.55 : 1.0;
      const cw = crouchWeight * peekLift;
      if (bm.hips && ch.pivot.userData?._restPose?.has(bm.hips)) {
        const restHipY = ch.pivot.userData._restPose.get(bm.hips).position.y;
        const scaleInv = 1 / Math.max(0.01, ch.rig?.scale || 1);
        bm.hips.position.y = restHipY - 0.24 * scaleInv * cw;
        bm.hips.updateMatrixWorld(true);
      }
      this._aimBoneToward(bm.leftUpperLeg, bm.leftLowerLeg, this._composeDir(0.55, -0.14, -0.82), 0.72 * cw);
      this._aimBoneToward(bm.rightUpperLeg, bm.rightLowerLeg, this._composeDir(0.45, 0.14, -0.88), 0.68 * cw);
      this._aimBoneToward(bm.leftLowerLeg, bm.leftFoot, this._composeDir(-0.35, -0.1, -0.92), 0.65 * cw);
      this._aimBoneToward(bm.rightLowerLeg, bm.rightFoot, this._composeDir(-0.35, 0.1, -0.92), 0.65 * cw);
      if (bm.spine && bm.spine1 && !this.combat?.isAiming) {
        this._aimBoneToward(bm.spine, bm.spine1, this._composeDir(0.28, 0.0, 0.96), 0.62 * cw);
      }
    }

    if (this._landSquashTimer > 0 && ch.grounded) {
      const env = Math.sin((this._landSquashTimer / 0.18) * Math.PI) * this._landSquashAmp;
      if (bm.hips && ch.pivot.userData?._restPose?.has(bm.hips)) {
        const scaleInv = 1 / Math.max(0.01, ch.rig?.scale || 1);
        bm.hips.position.y -= 0.14 * env * scaleInv;
        bm.hips.updateMatrixWorld(true);
      }
      this._aimBoneToward(bm.spine, bm.spine1, this._composeDir(0.22 * env, 0, 0.97), 0.65 * env);
    }

    if (this.punchState.active) {
      const p = this.punchState.elapsed / this.punchState.duration;
      if (p < 0.36) {
        const w = p / 0.36;
        this._aimBoneToward(bm.spine, bm.spine1, this._composeDir(0.12, 0.25 * w, 0.96), 0.85 * w);
        this._aimBoneToward(bm.rightUpperArm, bm.rightLowerArm, this._composeDir(-0.35, 0.72, -0.22), 0.9 * w);
        this._aimBoneToward(bm.rightLowerArm, bm.rightHand, this._composeDir(0.62, -0.35, 0.65), 0.9 * w);
        this._aimBoneToward(bm.leftUpperArm, bm.leftLowerArm, this._composeDir(0.55, -0.32, -0.58), 0.8 * w);
        this._aimBoneToward(bm.leftLowerArm, bm.leftHand, this._composeDir(0.68, 0.35, 0.65), 0.8 * w);
      } else if (p < 0.64) {
        const s = (p - 0.36) / 0.28;
        const snap = Math.sin(s * Math.PI * 0.5);
        this._aimBoneToward(bm.spine, bm.spine1, this._composeDir(0.24 * snap, -0.32 * snap, 0.92), 0.92);
        this._aimBoneToward(bm.rightUpperArm, bm.rightLowerArm, this._composeDir(0.88, 0.38 - 0.45 * snap, 0.14), 0.96);
        this._aimBoneToward(bm.rightLowerArm, bm.rightHand, this._composeDir(0.85, -0.52 * snap, 0.12), 0.96);
        this._aimBoneToward(bm.leftUpperArm, bm.leftLowerArm, this._composeDir(0.45, -0.45, -0.62), 0.78);
      } else {
        const r = 1 - (p - 0.64) / 0.36;
        this._aimBoneToward(bm.spine, bm.spine1, this._composeDir(0.14, -0.2, 0.96), 0.75 * r);
        this._aimBoneToward(bm.rightUpperArm, bm.rightLowerArm, this._composeDir(0.68, -0.1, -0.15), 0.8 * r);
        this._aimBoneToward(bm.rightLowerArm, bm.rightHand, this._composeDir(0.75, -0.35, 0.15), 0.8 * r);
      }
      return;
    }

    if (this.painRecoil.active) {
      const t = this.painRecoil.elapsed;
      const env = Math.sin((t / this.painRecoil.duration) * Math.PI);
      const shake = Math.sin(t * 36.0) * 0.24;
      this._aimBoneToward(bm.spine, bm.spine1, this._composeDir(0.28, -0.12, 0.95), 0.82 * env);
      this._aimBoneToward(bm.neck, bm.head, this._composeDir(0.35, 0.08, 0.92), 0.78 * env);
      this._aimBoneToward(bm.rightUpperArm, bm.rightLowerArm, this._composeDir(0.42, 0.25, -0.82), 0.92 * env);
      this._aimBoneToward(bm.rightLowerArm, bm.rightHand, this._composeDir(0.78, -0.48 + shake, 0.35 + Math.abs(shake) * 0.5), 0.95 * env);
      return;
    }

    const slot = this.combat?.currentSlot ?? 1;
    if (slot > 1) {
      const aiming = Boolean(this.combat?.isAiming) || (this.combat?.fireCooldown ?? 0) > 0;
      const aimWeight = aiming ? 0.96 : 0.78;
      const pitchUp = aiming ? THREE.MathUtils.clamp(-this.camPitch * 0.75, -0.45, 0.55) : -0.18;
      if (slot === 2) {
        if (aiming) {
          this._aimBoneToward(bm.rightUpperArm, bm.rightLowerArm, this._composeDir(0.88, 0.12, 0.18 + pitchUp), aimWeight);
          this._aimBoneToward(bm.rightLowerArm, bm.rightHand, this._composeDir(0.96, -0.05, 0.12 + pitchUp), aimWeight);
        } else {
          this._aimBoneToward(bm.rightUpperArm, bm.rightLowerArm, this._composeDir(0.45, 0.24, -0.82), 0.72);
          this._aimBoneToward(bm.rightLowerArm, bm.rightHand, this._composeDir(0.84, -0.18, 0.42), 0.78);
        }
      } else {
        if (aiming) {
          this._aimBoneToward(bm.rightUpperArm, bm.rightLowerArm, this._composeDir(0.74, 0.24, -0.25 + pitchUp * 0.6), aimWeight);
          this._aimBoneToward(bm.rightLowerArm, bm.rightHand, this._composeDir(0.92, -0.28, 0.22 + pitchUp), aimWeight);
          this._aimBoneToward(bm.leftUpperArm, bm.leftLowerArm, this._composeDir(0.82, -0.28, -0.2 + pitchUp * 0.6), aimWeight);
          this._aimBoneToward(bm.leftLowerArm, bm.leftHand, this._composeDir(0.88, 0.36, 0.22 + pitchUp), aimWeight);
        } else {
          this._aimBoneToward(bm.rightUpperArm, bm.rightLowerArm, this._composeDir(0.48, 0.26, -0.78), 0.8);
          this._aimBoneToward(bm.rightLowerArm, bm.rightHand, this._composeDir(0.68, -0.64, 0.28), 0.84);
          this._aimBoneToward(bm.leftUpperArm, bm.leftLowerArm, this._composeDir(0.56, -0.24, -0.74), 0.78);
          this._aimBoneToward(bm.leftLowerArm, bm.leftHand, this._composeDir(0.74, 0.56, 0.32), 0.82);
        }
      }
      return;
    }

    if (!ch.grounded) {
      this._aimBoneToward(bm.leftUpperLeg, bm.leftLowerLeg, this._composeDir(0.48, -0.12, -0.86), 0.68);
      this._aimBoneToward(bm.rightUpperLeg, bm.rightLowerLeg, this._composeDir(0.24, 0.12, -0.95), 0.58);
      this._aimBoneToward(bm.leftUpperArm, bm.leftLowerArm, this._composeDir(0.32, -0.42, -0.65), 0.48);
      this._aimBoneToward(bm.rightUpperArm, bm.rightLowerArm, this._composeDir(0.28, 0.42, -0.68), 0.48);
      return;
    }

    // Distinct Walk vs. Sprint Posture, Shoulder Pump & Knee Drive (on foot, unarmed, standing)
    if (this._stopSkidTimer > 0 && ch.grounded && !ch.isCrouching) {
      const skidEnv = Math.sin((this._stopSkidTimer / 0.28) * Math.PI);
      if (bm.spine && bm.spine1) {
        this._aimBoneToward(bm.spine, bm.spine1, this._composeDir(-0.14 * skidEnv, 0, 0.99), 0.55 * skidEnv);
      }
      return;
    }

    if (!ch.isCrouching && !ch.emoting && (this._sprintBlend > 0.03 || this._walkBlend > 0.03)) {
      const sb = this._sprintBlend;
      const wb = this._walkBlend * (1 - sb);
      const stride = Math.sin(this._stridePhase);
      const oppStride = -stride;

      if (sb > 0.03) {
        // Athletic forward sprint drive lean (+11° = ~0.192 rad), deeper shoulder pump & knee drive
        const leanRad = 0.192;
        if (bm.spine && bm.spine1) {
          this._aimBoneToward(
            bm.spine,
            bm.spine1,
            this._composeDir(Math.sin(leanRad), stride * 0.06, Math.cos(leanRad)),
            0.72 * sb
          );
        }
        const rKneeLift = Math.max(0, stride);
        const lKneeLift = Math.max(0, oppStride);
        this._aimBoneToward(
          bm.rightUpperLeg,
          bm.rightLowerLeg,
          this._composeDir(0.25 + rKneeLift * 0.52, 0.05, -0.92 + rKneeLift * 0.25),
          0.34 * sb
        );
        this._aimBoneToward(
          bm.leftUpperLeg,
          bm.leftLowerLeg,
          this._composeDir(0.25 + lKneeLift * 0.52, -0.05, -0.92 + lKneeLift * 0.25),
          0.34 * sb
        );
        this._aimBoneToward(
          bm.rightUpperArm,
          bm.rightLowerArm,
          this._composeDir(0.22 + oppStride * 0.52, 0.24, -0.82),
          0.48 * sb
        );
        this._aimBoneToward(
          bm.rightLowerArm,
          bm.rightHand,
          this._composeDir(0.76, -0.14, 0.62 + Math.max(0, oppStride) * 0.25),
          0.54 * sb
        );
        this._aimBoneToward(
          bm.leftUpperArm,
          bm.leftLowerArm,
          this._composeDir(0.22 + stride * 0.52, -0.24, -0.82),
          0.48 * sb
        );
        this._aimBoneToward(
          bm.leftLowerArm,
          bm.leftHand,
          this._composeDir(0.76, 0.14, 0.62 + Math.max(0, stride) * 0.25),
          0.54 * sb
        );
      }

      if (wb > 0.03) {
        // Relaxed upright walking posture (~2° = ~0.035 rad) & gentle natural arm swing
        const walkLean = 0.035;
        if (bm.spine && bm.spine1) {
          this._aimBoneToward(
            bm.spine,
            bm.spine1,
            this._composeDir(Math.sin(walkLean), stride * 0.02, Math.cos(walkLean)),
            0.35 * wb
          );
        }
        this._aimBoneToward(
          bm.rightUpperArm,
          bm.rightLowerArm,
          this._composeDir(oppStride * 0.22, 0.16, -0.96),
          0.26 * wb
        );
        this._aimBoneToward(
          bm.leftUpperArm,
          bm.leftLowerArm,
          this._composeDir(stride * 0.22, -0.16, -0.96),
          0.26 * wb
        );
      }
    }
  }

  update(dt, input, vehicle) {
    const active = this.getActive();
    if (!active) return;

    if (typeof window !== 'undefined' && vehicle) {
      window.__vehiclePhysics = vehicle;
    }

    const rawDt = Math.min(Math.max(dt || 0.016, 0.001), 0.05);

    const driving = Boolean(
      vehicle &&
      (vehicle.state === 'driving' || vehicle.state === 'entering') &&
      vehicle.driver === active
    ) || Boolean(active.inVehicle);

    const isWasted = this._isWasted();
    const menuLocked = this.cameraLocked || this._isMenuOrWastedLocked();

    if (menuLocked || isWasted || driving || (typeof document !== 'undefined' && document.hidden)) {
      this._pendingMousePunch = false;
      if (this.wheelOpen || this.timeScale !== 1.0) {
        this._resetTimeScaleImmediate();
      }
    } else {
      const targetTimeScale = this.wheelOpen ? 0.28 : 1.0;
      this.timeScale = THREE.MathUtils.lerp(this.timeScale, targetTimeScale, Math.min(1, rawDt * 14));
      if (!this.wheelOpen && Math.abs(this.timeScale - 1.0) < 0.02) {
        this.timeScale = 1.0;
      }
      if (typeof window !== 'undefined') window.__viceTimeScale = this.timeScale;
    }

    const simDt = rawDt * this.timeScale;

    this._updateParticles(simDt);
    this._updatePedestrianRagdollsAndKillConfirms(simDt);

    if (this._landSquashTimer > 0) {
      this._landSquashTimer = Math.max(0, this._landSquashTimer - rawDt);
    }
    if (this._stopSkidTimer > 0) {
      this._stopSkidTimer = Math.max(0, this._stopSkidTimer - simDt);
    }

    if (this._hitMarkerTimer > 0) {
      this._hitMarkerTimer = Math.max(0, this._hitMarkerTimer - rawDt);
    }
    if (this._hitMarkerEl) {
      const showHm = this._hitMarkerTimer > 0 || (this.combat?.hitMarkerTimer ?? 0) > 0;
      this._hitMarkerEl.style.opacity = showHm ? '1' : '0';
      this._hitMarkerEl.style.transform = showHm
        ? `translate(-50%, -50%) scale(${this._hitMarkerLethal ? 1.25 : 1.02})`
        : 'translate(-50%, -50%) scale(0.85)';
      const col = this._hitMarkerLethal ? '#ff384c' : '#ffffff';
      for (const child of this._hitMarkerEl.children) {
        child.style.background = col;
      }
    }

    if (this._speedBoost.timer > 0) {
      this._speedBoost.timer -= simDt;
      if (this._speedBoost.timer <= 0) {
        this._speedBoost.multiplier = 1.0;
      }
    }

    this._elapsed += simDt;

    const combat = this.combat;
    const stamina = combat?.stamina ?? active.stamina ?? 100;
    const sprinting = !driving && !active.isCrouching && !active.inCover && (input.isDown('ShiftLeft') || input.isDown('ShiftRight')) && stamina > 2;
    active.isSprinting = sprinting;

    if (combat && typeof combat.update === 'function') {
      combat.update(simDt, this._elapsed, {
        character: active,
        driving,
        sprinting,
        menuLocked: menuLocked || this.wheelOpen,
      });
    }
    this._syncEquippedWeaponVisibility(active);

    const isAiming = Boolean(combat?.isAiming);
    const currentSlot = combat?.currentSlot ?? 1;

    if (!menuLocked) {
      const { dx, dy } = input.consumeMouseDelta();
      if (!this.wheelOpen) {
        const aimSensScale = isAiming ? 0.52 : 1.0;
        const sens = (input.isPointerLocked ? 0.0024 : 0.0046) * aimSensScale;
        if (dx !== 0 || dy !== 0) {
          this.camYaw -= dx * sens;
          this.camPitch = THREE.MathUtils.clamp(this.camPitch + dy * sens, -0.25, 1.05);
        }
      }

      const wheel = input.consumeWheelDelta();
      if (wheel !== 0 && !this.wheelOpen) {
        this.targetDistance = THREE.MathUtils.clamp(
          this.targetDistance + wheel * 0.65,
          driving ? 4.8 : 2.6,
          driving ? 13.0 : 9.5
        );
      }

      const activelySprinting = Boolean(
        !driving && !active.swimming && !active.inWater && active.grounded &&
        sprinting && active.isMoving && !isAiming && !active.isCrouching
      );
      const activelyWalking = Boolean(
        !driving && !active.swimming && active.grounded &&
        active.isMoving && !activelySprinting && !isAiming && !active.isCrouching
      );

      this._sprintBlend = THREE.MathUtils.lerp(this._sprintBlend, activelySprinting ? 1 : 0, Math.min(1, rawDt * 7.5));
      this._walkBlend = THREE.MathUtils.lerp(this._walkBlend, activelyWalking ? 1 : 0, Math.min(1, rawDt * 8.0));

      const sprintPullback = !driving ? SPRINT_PULLBACK_M * this._sprintBlend : 0;
      const desiredDist = isAiming ? 2.35 : (this.targetDistance + sprintPullback);
      this.camDistance = THREE.MathUtils.lerp(this.camDistance, desiredDist, Math.min(1, rawDt * 9));

      // Coordinate camera FOV cleanly when CombatSystem is absent or not aiming
      if (this.camera && !isAiming && !driving) {
        const targetFov = THREE.MathUtils.lerp(WALK_FOV, SPRINT_FOV, this._sprintBlend);
        if (Math.abs(this.camera.fov - targetFov) > 0.04) {
          this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, Math.min(1, rawDt * 8.5));
          this.camera.updateProjectionMatrix();
        }
      }

      if (!driving) {
        const isSwimming = this.oceanSwimming?.updatePlayerSwimming
          ? this.oceanSwimming.updatePlayerSwimming(active, simDt, input, {
              camYaw: this.camYaw,
              camPitch: this.camPitch,
              camera: this.camera,
              combat,
              bounds: this.bounds,
              obstacles: this.obstacles,
              boxObstacles: this.boxObstacles,
            })
          : false;
        if (typeof window !== 'undefined') window.__playerSwimming = Boolean(isSwimming);

        if (isSwimming) {
          active.isCrouching = false;
          active.inCover = false;
          this._pendingMousePunch = false;
          this._wasSprinting = false;
          this._updateSprintBreathAndWindAudio(simDt, false, stamina);
          this._syncCharacterCapsuleBody(active);
          active.animator.play(active.isMoving ? 'run' : 'idle', {
            fadeDuration: 0.25,
            timeScale: active.isMoving ? 0.65 : 0.45,
          });
        } else {
          const punchPressed =
            !this.wheelOpen &&
            currentSlot === 1 &&
            (this._pendingMousePunch || Boolean(input.consumePress?.('Mouse0')));
          this._pendingMousePunch = false;

          if (punchPressed && !this.punchState.active) {
            this.punchState.active = true;
            this.punchState.elapsed = 0;
            this.punchState.impactChecked = false;
            this.painRecoil.active = false;
            active.emoting = false;
          }

          this._updateOnFoot(active, simDt, input, sprinting);

          const postSprint = active.isSprinting && active.isMoving && active.grounded && !active.inWater && !isAiming && !active.isCrouching;
          this._updateSprintBreathAndWindAudio(simDt, postSprint, combat?.stamina ?? active.stamina ?? 100);
        }
      } else {
        if (typeof window !== 'undefined') window.__playerSwimming = false;
        active.isCrouching = false;
        active.inCover = false;
        active.vel.set(0, 0, 0);
        active.vy = 0;
        active.grounded = true;
        active.speed = 0;
        active.isMoving = false;
        active.emoting = false;
        this._wasSprinting = false;
        this._updateSprintBreathAndWindAudio(simDt, false, 100);
        this._syncCharacterCapsuleBody(active);
        if (Math.abs(dx) < 0.01 && vehicle && (vehicle.speedKmh > 6 || vehicle.state === 'entering')) {
          const carForwardYaw = vehicle.getYaw() + Math.PI;
          const deltaYaw = normalizeAngle(carForwardYaw - this.camYaw);
          this.camYaw += deltaYaw * Math.min(1, rawDt * (vehicle.state === 'entering' ? 6.0 : 2.2));
        }
      }
    } else {
      input.consumeMouseDelta();
      input.consumeWheelDelta();
      active.vel.set(0, 0, 0);
      active.speed = 0;
      active.isMoving = false;
      this._wasSprinting = false;
      this._updateSprintBreathAndWindAudio(simDt, false, 100);
      active.animator.play('idle', { fadeDuration: 0.25, timeScale: 1 });
    }

    if (this._stealthHintEl) {
      if (!driving && !active.swimming && !menuLocked && !this.wheelOpen) {
        if (active.inCover) {
          this._stealthHintEl.textContent = active.coverPeeking
            ? 'COVER · PEEKING [RELEASE RMB TO DUCK]'
            : 'IN COVER · [A/D] SLIDE · [RMB] PEEK · [C] EXIT';
          this._stealthHintEl.style.opacity = '1';
        } else if (active.isCrouching) {
          this._stealthHintEl.textContent = this._coverCandidate
            ? 'STEALTH CROUCH · [C] COVER / STAND'
            : 'STEALTH CROUCH [C] · REDUCED DETECTION';
          this._stealthHintEl.style.opacity = '1';
        } else if (this._coverCandidate && this._coverCandidate.dist <= 1.45) {
          this._stealthHintEl.textContent = '[C / CTRL] TAKE COVER';
          this._stealthHintEl.style.opacity = '0.9';
        } else {
          this._stealthHintEl.style.opacity = '0';
        }
      } else {
        this._stealthHintEl.style.opacity = '0';
      }
    }

    active.animator.update(simDt);

    if (!driving) {
      if (this.punchState.active) {
        this.punchState.elapsed += simDt;
        if (!this.punchState.impactChecked && this.punchState.elapsed >= 0.13) {
          this.punchState.impactChecked = true;
          this._executePunchImpact(active);
        }
        if (this.punchState.elapsed >= this.punchState.duration) {
          this.punchState.active = false;
        }
      }
      if (this.painRecoil.active) {
        this.painRecoil.elapsed += simDt;
        if (this.painRecoil.elapsed >= this.painRecoil.duration) {
          this.painRecoil.active = false;
        }
      }
      this._applyCombatAndJumpProceduralPose(active);
    }

    if (this.cameraLocked) {
      return;
    }

    const targetPos = (driving && vehicle && vehicle.driver === active)
      ? vehicle.getPosition(this._tmpVecA)
      : active.pivot.position;
    const goal = this._computeCameraGoal(targetPos, driving, active);
    const obstructedPos = this._resolveCameraCollision(goal.lookAt, goal.desiredPos, rawDt);

    const followRate = driving ? 10 : isAiming ? 24 : (this._sprintBlend > 0.35 ? 11 : 14);
    this.camPos.lerp(obstructedPos, Math.min(1, rawDt * followRate));
    this.camLook.lerp(goal.lookAt, Math.min(1, rawDt * 19));

    this.camera.position.copy(this.camPos);
    const totalShake = this.cameraShake + (combat?.recoilAmount || 0) * 0.035;
    if (totalShake > 0.001) {
      this.camera.position.x += (Math.random() - 0.5) * totalShake;
      this.camera.position.y += (Math.random() - 0.5) * totalShake;
      this.cameraShake = Math.max(0, this.cameraShake - rawDt * 0.82);
    }
    this.camera.lookAt(this.camLook);
    if (!driving && Math.abs(this._camRollOffset) > 0.0002) {
      this.camera.rotateZ(this._camRollOffset);
    }
  }

  _updateOnFoot(ch, dt, input, sprinting) {
    const { forward, right } = input.getMoveAxes();
    const isAiming = Boolean(this.combat?.isAiming);

    this._coverCandidate = this._findNearestCover(ch);

    ch.crouchBlend = THREE.MathUtils.lerp(ch.crouchBlend || 0, ch.isCrouching ? 1 : 0, Math.min(1, dt * 12));

    if (ch.inCover) {
      ch.coverPeeking = isAiming;
      const tangent = this._tmpVecA.set(-ch.coverNormal.z, 0, ch.coverNormal.x).normalize();

      const camFwd = this._tmpVecB.set(-Math.sin(this.camYaw), 0, -Math.cos(this.camYaw));
      if (forward < -0.5 && camFwd.dot(ch.coverNormal) < -0.25) {
        this._exitCover(ch);
      } else {
        const slideSpeed = 2.4;
        const nextX = ch.pivot.position.x + tangent.x * right * slideSpeed * dt;
        const nextZ = ch.pivot.position.z + tangent.z * right * slideSpeed * dt;
        const stillNear = this._findNearestCover({ pivot: { position: new THREE.Vector3(nextX, ch.pivot.position.y, nextZ) } });
        if (stillNear && stillNear.dist <= 1.55) {
          ch.pivot.position.x = nextX;
          ch.pivot.position.z = nextZ;
          ch.coverNormal.lerp(stillNear.normal, Math.min(1, dt * 10)).normalize();
          ch.coverIsLow = stillNear.isLow;
          ch.speed = Math.abs(right) * slideSpeed;
          ch.isMoving = Math.abs(right) > 0.05;
        } else {
          ch.speed = 0;
          ch.isMoving = false;
        }

        if (ch.coverPeeking) {
          const aimYaw = normalizeAngle(this.camYaw + Math.PI);
          ch.yaw += normalizeAngle(aimYaw - ch.yaw) * Math.min(1, dt * 16);
        } else {
          const wallYaw = Math.atan2(ch.coverNormal.x, ch.coverNormal.z);
          ch.yaw += normalizeAngle(wallYaw - ch.yaw) * Math.min(1, dt * 14);
        }
        ch.pivot.rotation.y = ch.yaw;
        const gy = this._sampleGround(ch.pivot.position.x, ch.pivot.position.z, ch.pivot.position.y);
        ch.pivot.position.y = THREE.MathUtils.lerp(ch.pivot.position.y, gy, Math.min(1, dt * 18));
        this._syncCharacterCapsuleBody(ch);
        ch.animator.play(ch.isMoving ? 'walk' : 'idle', { fadeDuration: 0.2, timeScale: ch.isMoving ? 0.75 : 0.85 });
        return;
      }
    }

    const camForward = this._tmpVecA.set(-Math.sin(this.camYaw), 0, -Math.cos(this.camYaw));
    const camRight = this._tmpVecB.set(Math.cos(this.camYaw), 0, -Math.sin(this.camYaw));

    const moveDir = this._tmpVecC.set(0, 0, 0);
    moveDir.addScaledVector(camForward, forward);
    moveDir.addScaledVector(camRight, right);

    const hasInput = moveDir.lengthSq() > 0.001;
    ch.isMoving = hasInput;
    if (hasInput) {
      ch.emoting = false;
      moveDir.normalize();
    }

    const activelySprinting = Boolean(hasInput && sprinting && !isAiming && !ch.isCrouching && !ch.inWater && ch.grounded);
    if (this._wasSprinting && !hasInput && ch.grounded && ch.speed > 5.0) {
      this._stopSkidTimer = 0.28;
      this._stopSkidDir.set(Math.sin(ch.yaw), 0, Math.cos(ch.yaw));
      this._emitSprintKickup(ch.pivot.position, this._stopSkidDir);
    }
    this._wasSprinting = activelySprinting;

    const boost = this._speedBoost.timer > 0 ? this._speedBoost.multiplier : 1.0;
    const crouchScale = ch.isCrouching ? 0.62 : 1.0;
    const walkSpeed = (ch.inWater ? 2.5 : 3.4) * boost * crouchScale;
    const runSpeed = (ch.inWater ? 4.6 : 8.4) * boost;
    const targetSpeed = hasInput ? (sprinting && !isAiming && !ch.isCrouching ? runSpeed : walkSpeed) : 0;
    const targetVx = hasInput ? moveDir.x * targetSpeed : 0;
    const targetVz = hasInput ? moveDir.z * targetSpeed : 0;

    // Distinct acceleration & stop-skid deceleration inertia
    const accel = ch.grounded
      ? (hasInput ? (sprinting ? 18.5 : 14.0) : (this._stopSkidTimer > 0 ? 7.5 : 13.5))
      : (hasInput ? 4.5 : 1.2);
    ch.vel.x = THREE.MathUtils.lerp(ch.vel.x, targetVx, Math.min(1, dt * accel));
    ch.vel.z = THREE.MathUtils.lerp(ch.vel.z, targetVz, Math.min(1, dt * accel));

    ch.speed = Math.hypot(ch.vel.x, ch.vel.z);

    if (isAiming) {
      const aimYaw = normalizeAngle(this.camYaw + Math.PI);
      const diff = normalizeAngle(aimYaw - ch.yaw);
      ch.yaw += diff * Math.min(1, dt * 16.0);
    } else if (hasInput) {
      const targetYaw = Math.atan2(moveDir.x, moveDir.z);
      const diff = normalizeAngle(targetYaw - ch.yaw);
      ch.yaw += diff * Math.min(1, dt * (activelySprinting ? 11.5 : 14.5));
    }

    let nx = ch.pivot.position.x + ch.vel.x * dt;
    let nz = ch.pivot.position.z + ch.vel.z * dt;

    for (let i = 0; i < this.obstacles.length; i++) {
      const ob = this.obstacles[i];
      const dx = nx - ob.x;
      const dz = nz - ob.z;
      const minR = ob.radius + 0.36;
      const d2 = dx * dx + dz * dz;
      if (d2 < minR * minR && d2 > 0.0001) {
        const d = Math.sqrt(d2);
        const push = (minR - d) / d;
        nx += dx * push;
        nz += dz * push;
      }
    }

    const charR = 0.38;
    for (let i = 0; i < this.boxObstacles.length; i++) {
      const b = this.boxObstacles[i];
      const minY = b.minY ?? -2;
      const maxY = b.maxY ?? 24;
      if (ch.pivot.position.y + 1.65 < minY || ch.pivot.position.y > maxY + 0.05) continue;

      const cx = THREE.MathUtils.clamp(nx, b.minX, b.maxX);
      const cz = THREE.MathUtils.clamp(nz, b.minZ, b.maxZ);
      const dx = nx - cx;
      const dz = nz - cz;
      const d2 = dx * dx + dz * dz;

      if (d2 === 0) {
        const dLeft = nx - b.minX;
        const dRight = b.maxX - nx;
        const dTop = nz - b.minZ;
        const dBot = b.maxZ - nz;
        const m = Math.min(dLeft, dRight, dTop, dBot);
        if (m === dLeft) nx = b.minX - charR;
        else if (m === dRight) nx = b.maxX + charR;
        else if (m === dTop) nz = b.minZ - charR;
        else nz = b.maxZ + charR;
      } else if (d2 < charR * charR) {
        const d = Math.sqrt(d2);
        const push = (charR - d) / d;
        nx += dx * push;
        nz += dz * push;
      }
    }

    nx = THREE.MathUtils.clamp(nx, this.bounds.minX, this.bounds.maxX);
    nz = THREE.MathUtils.clamp(nz, this.bounds.minZ, this.bounds.maxZ);

    const rawGroundY = this._sampleGround(nx, nz, ch.pivot.position.y);
    const shorelineX = Number.isFinite(WORLD?.beachShoreline) ? WORLD.beachShoreline : BEACH_SHORELINE_X;
    const inShallowWater = nx >= shorelineX && nz > -280 && nz < 320 && rawGroundY < -0.02;
    let groundY = rawGroundY;
    if (inShallowWater) {
      const wadeDepth = THREE.MathUtils.clamp((nx - shorelineX) / 2.2, 0, 1) * -0.35;
      groundY = Math.max(-0.35, Math.min(rawGroundY, wadeDepth));
    }
    ch.inWater = inShallowWater;

    if (ch.grounded) {
      this._coyoteTimer = 0.12;
    } else {
      this._coyoteTimer = Math.max(0, this._coyoteTimer - dt);
    }

    const spaceDown = Boolean(input.isDown?.('Space'));
    const spaceJustPressed = Boolean(input.consumePress?.('Space')) || (spaceDown && !ch._prevSpace);
    ch._prevSpace = spaceDown;
    if (spaceJustPressed) {
      this._jumpBufferTimer = 0.14;
    } else {
      this._jumpBufferTimer = Math.max(0, this._jumpBufferTimer - dt);
    }

    const curStamina = this.combat ? this.combat.stamina : ch.stamina;
    let nextY = ch.pivot.position.y;
    if (this._jumpBufferTimer > 0 && this._coyoteTimer > 0 && curStamina > 6) {
      const sprintBonus = sprinting ? 0.65 : 0;
      ch.vy = 7.6 + sprintBonus;
      if (hasInput) {
        ch.vel.x += moveDir.x * (sprinting ? 1.4 : 0.6);
        ch.vel.z += moveDir.z * (sprinting ? 1.4 : 0.6);
      }
      nextY = Math.max(nextY, groundY) + 0.09;
      ch.grounded = false;
      ch.isCrouching = false;
      ch.emoting = false;
      this._coyoteTimer = 0;
      this._jumpBufferTimer = 0;
      if (this.combat) this.combat.stamina = Math.max(0, this.combat.stamina - 7);
      else ch.stamina = Math.max(0, ch.stamina - 7);
      this._playJumpTakeoffSound();
    } else if (!ch.grounded || ch.pivot.position.y > groundY + 0.05) {
      ch.vy -= 21.0 * dt;
      nextY = ch.pivot.position.y + ch.vy * dt;
      if (nextY <= groundY) {
        const impactVy = ch.vy;
        nextY = groundY;
        ch.vy = 0;
        if (!ch.grounded && impactVy < -1.4) {
          const intensity = Math.min(1.45, (Math.abs(impactVy) + ch.speed * 0.25) / 7.5);
          this._landSquashTimer = 0.18;
          this._landSquashAmp = Math.min(1.0, intensity);
          if (inShallowWater) {
            this._triggerWaterSplash(ch.pivot.position, intensity);
          } else {
            this._emitLandingDust(ch.pivot.position, intensity);
            this._playLandingFoleySound(intensity);
          }
        }
        ch.grounded = true;
      } else {
        ch.grounded = false;
      }
    } else {
      const deltaY = groundY - ch.pivot.position.y;
      if (Math.abs(deltaY) <= 0.35) {
        nextY = groundY;
      } else {
        nextY = THREE.MathUtils.lerp(ch.pivot.position.y, groundY, Math.min(1, dt * 22));
      }
      ch.vy = 0;
      ch.grounded = true;
    }

    if (inShallowWater && ch.grounded && ch.speed > 0.45) {
      ch._waterStepDist += ch.speed * dt;
      if (ch._waterStepDist >= 0.95) {
        ch._waterStepDist = 0;
        this._triggerWaterSplash(ch.pivot.position, 0.48);
      }
    }

    // Stride cadence, footstep foley & sprint particle kick-up
    if (ch.grounded && ch.speed > 0.35) {
      const strideFreq = activelySprinting ? ch.speed * 1.45 : ch.speed * 1.15;
      this._stridePhase += strideFreq * dt;
      if (!inShallowWater) {
        this._stepDistanceAccum += ch.speed * dt;
        const stepThreshold = activelySprinting ? 1.32 : 0.94;
        if (this._stepDistanceAccum >= stepThreshold) {
          this._stepDistanceAccum = 0;
          this._playFootstepFoley(ch.pivot.position, activelySprinting);
          if (activelySprinting) {
            this._emitSprintKickup(ch.pivot.position, this._tmpVecD.set(Math.sin(ch.yaw), 0, Math.cos(ch.yaw)));
          }
        }
      }
    } else {
      this._stepDistanceAccum = 0;
    }

    ch.pivot.position.set(nx, nextY, nz);
    ch.pivot.rotation.y = ch.yaw;
    this._syncCharacterCapsuleBody(ch);

    if (ch.emoting && ch.rig.clips.dance) {
      ch.animator.play('dance', { fadeDuration: 0.25, timeScale: 1 });
    } else if (!ch.grounded) {
      ch.animator.play('run', { fadeDuration: 0.14, timeScale: 0.52 });
    } else if (ch.speed > 4.2) {
      ch.animator.play('run', { fadeDuration: 0.15, timeScale: (ch.speed / 5.4) });
    } else if (ch.speed > 0.28) {
      ch.animator.play('walk', { fadeDuration: 0.2, timeScale: Math.max(0.72, ch.speed / 2.65) });
    } else {
      ch.animator.play('idle', { fadeDuration: 0.22, timeScale: 1 });
    }
  }

  _computeCameraGoal(targetPos, driving, ch = null) {
    const isAiming = Boolean(this.combat?.isAiming);
    const dist = driving ? Math.max(this.camDistance, 7.2) : this.camDistance;
    const crouchDrop = !driving && ch?.isCrouching ? (ch.coverPeeking ? 0.14 : 0.34) : 0;
    const height = (driving ? 2.35 : (isAiming ? 1.54 : 1.62)) - crouchDrop;
    const peekSide = ch?.inCover && ch?.coverPeeking ? 0.52 : 0;
    const shoulder = driving ? 0.0 : (isAiming ? 0.62 + peekSide * 0.45 : this.camShoulder);

    let bobY = 0;
    let bobSide = 0;
    let rollZ = 0;
    if (!driving && !isAiming && ch?.grounded && ch?.isMoving) {
      const sb = this._sprintBlend;
      const wb = this._walkBlend * (1 - sb);
      const walkBobY = Math.sin(this._stridePhase * 2) * 0.012 * wb;
      const sprintBobY = Math.sin(this._stridePhase * 2) * 0.032 * sb;
      const sprintSwayX = Math.sin(this._stridePhase) * 0.018 * sb;
      bobY = walkBobY + sprintBobY;
      bobSide = sprintSwayX;
      rollZ = Math.sin(this._stridePhase) * 0.014 * sb;
    }
    this._camBobY = bobY;
    this._camBobX = bobSide;
    this._camRollOffset = THREE.MathUtils.lerp(this._camRollOffset, rollZ, 0.25);

    const lookAt = new THREE.Vector3(targetPos.x, targetPos.y + height * 0.92 + bobY, targetPos.z);
    const rightVec = new THREE.Vector3(Math.cos(this.camYaw), 0, -Math.sin(this.camYaw));
    lookAt.addScaledVector(rightVec, shoulder + bobSide);

    const pitch = this.camPitch - (this.combat?.recoilPitchOffset || 0);
    const horiz = Math.cos(pitch) * dist;
    const vert = Math.sin(pitch) * dist;
    const desiredPos = new THREE.Vector3(
      lookAt.x + Math.sin(this.camYaw) * horiz,
      Math.max(0.42, lookAt.y + vert + (driving ? 0.6 : isAiming ? 0.04 : 0.25)),
      lookAt.z + Math.cos(this.camYaw) * horiz
    );

    return { lookAt, desiredPos };
  }

  _resolveCameraCollision(origin, desired, dt) {
    const dir = this._tmpVecB.subVectors(desired, origin);
    const maxDist = dir.length();
    if (maxDist < 0.05 || this.occluders.length === 0) {
      return desired;
    }
    dir.divideScalar(maxDist);

    this.raycaster.set(origin, dir);
    this.raycaster.near = 0.2;
    this.raycaster.far = maxDist;
    const hits = this.raycaster.intersectObjects(this.occluders, true);

    let allowedDist = maxDist;
    if (hits.length > 0) {
      allowedDist = Math.max(1.1, hits[0].distance - 0.35);
    }

    const speed = allowedDist < this.smoothCamDistance ? 20 : 6;
    this.smoothCamDistance = THREE.MathUtils.lerp(
      this.smoothCamDistance,
      allowedDist,
      Math.min(1, dt * speed)
    );

    return this._tmpVecC.copy(origin).addScaledVector(dir, this.smoothCamDistance);
  }

  dispose() {
    this._resetTimeScaleImmediate();
    if (typeof window !== 'undefined') {
      window.removeEventListener('mousedown', this._onMouseDown);
      window.removeEventListener('mousemove', this._onMouseMove);
      window.removeEventListener('keydown', this._onKeyDown);
      window.removeEventListener('keyup', this._onKeyUp);
      window.removeEventListener('blur', this._onBlurOrHide);
      window.removeEventListener('pagehide', this._onBlurOrHide);
      window.removeEventListener('vice:player-wasted', this._onWastedEvent);
      document.removeEventListener('visibilitychange', this._onBlurOrHide);
      if (window.__playerController === this) window.__playerController = null;
      window.__viceTimeScale = 1.0;
    }
    for (const ch of Object.values(this.characters)) {
      if (ch?.body && this.physicsWorld) {
        this.physicsWorld.removeBody(ch.body);
        ch.body = null;
      }
    }
    this._hitMarkerEl?.remove();
    this._stealthHintEl?.remove();
    this._wheelOverlay?.remove();

    for (const p of this._particles) {
      this.scene.remove(p.mesh);
      if (p.disposeMat) p.mesh.material.dispose();
    }
    this._particles.length = 0;

    for (const b of this._bloodParticlePool) {
      this.scene.remove(b.mesh);
      b.mat.dispose();
    }
    this._bloodParticlePool.length = 0;
    this._activeBloodParticles.length = 0;

    for (const d of this._bloodDecalPool) {
      this.scene.remove(d);
    }
    this._bloodDecalPool.length = 0;

    for (const d of this._bulletDecalPool) {
      this.scene.remove(d);
    }
    this._bulletDecalPool.length = 0;

    this._chipGeo.dispose();
    this._chipMat.dispose();
    this._dustGeo.dispose();
    this._dustMat.dispose();
    this._splashGeo.dispose();
    this._splashMat.dispose();
    this._bloodParticleGeo.dispose();
    this._bloodDecalGeo.dispose();
    this._bloodDecalMat.dispose();
    this._bulletDecalGeo.dispose();
    this._bulletDecalMatConcrete.dispose();
    this._bulletDecalMatMetal.dispose();

    this._windSource?.stop?.();
    this._windSource = null;
    if (this._audioCtx && this._audioCtx.state !== 'closed') {
      this._audioCtx.close().catch(() => {});
      this._audioCtx = null;
    }
  }
}

function normalizeAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}
