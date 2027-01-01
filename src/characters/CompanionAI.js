import * as THREE from 'three';
import {
  cloneCharacterRig,
  CharacterAnimator,
  captureRigRestPose,
  isMannequinRig,
  isLuciaCharacterRig,
  getRocketboxRoleRig,
  getCachedCrowdDonorRig,
  preloadRocketboxCast,
} from './AutoRigLoader.js';
import { sampleGroundHeight } from './PlayerController.js';

const DEX_PALETTE = {
  skin: '#8b5237',
  jacket: '#c96f38',
  shirt: '#f0eae0',
  pants: '#3a332b',
  shoe: '#26221e',
  hair: '#110e0e',
  cap: '#4a2a16',
  stubbleAmount: 0.85,
};

const COMMAND_OPTIONS = [
  { id: 'follow', key: '1', label: 'Follow', icon: '🏃', desc: 'Flank & cover hero' },
  { id: 'hold', key: '2', label: 'Hold Position', icon: '🛑', desc: 'Stand ground & overwatch' },
  { id: 'attack', key: '3', label: 'Attack Target', icon: '🎯', desc: 'Push & suppress threats' },
  { id: 'drive_pilot', key: '4', label: 'Drive / Pilot', icon: '🚘', desc: 'Take helm / chauffeur' },
];

function normalizeHeroName(name, fallback = 'Marcus') {
  const raw = String(name || '').trim();
  if (!raw) return fallback;
  if (/marcus/i.test(raw)) return 'Marcus';
  if (/lucia/i.test(raw)) return 'Lucia';
  if (/dex/i.test(raw)) return 'Dex';
  return raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase();
}

/**
 * Real-Player AI Sidekick Companion ('Lucia', 'Marcus', or 'Dex'):
 * - Samples groundSampler(x, z, refY) every frame so Lucia/Dex hugs steep Mt. Leonida slopes flush
 * - Coordinates with PlayerController [Tab] character switching without duplicate Lucia clones
 *   or overlapping top-left DOM pills
 * - Quick Companion Command Menu toggled by main.js [G] (no duplicate window KeyG listener)
 * - Respects both cylinder obstacles and building AABB `boxObstacles` during companion pathfinding
 * - Wires PhoneSystem calling Dex directly to `summonDex()`
 * - Fires carbine tracers with LOS checks at hostiles, VCPD cruisers, AND orbiting VCPD helicopters
 * - Revives downed hero (+50 HP restore)
 */
export class CompanionAI {
  constructor(
    scene,
    {
      companionName = 'Lucia',
      obstacles = [],
      boxObstacles = [],
      groundSampler = null,
      onCharacterSwitch = null,
    } = {}
  ) {
    this.scene = scene;
    this.companionName = normalizeHeroName(companionName, 'Lucia');
    this.obstacles = obstacles;
    this.boxObstacles = boxObstacles;
    this.groundSampler = groundSampler;
    this.onCharacterSwitch = onCharacterSwitch;

    this.group = new THREE.Group();
    this.group.name = 'AICompanionGroup';
    this.scene.add(this.group);

    this.companion = null;
    this._baseRigs = [];
    this._playerControllerRef = null;
    this._attachedWeaponMap = new WeakMap();
    this._weaponResources = [];

    this.activeCharacter = 'Marcus';
    this.commandMode = 'follow'; // 'follow' | 'hold' | 'attack' | 'drive_pilot'
    this.following = true;
    this.commandMenuOpen = false;
    this.holdAnchor = new THREE.Vector3();

    this.reviving = false;
    this.reviveTimer = 0;
    this.reviveCooldown = 0;
    this.fireCooldown = 0;
    this._autoPilotCruiseAngle = 0;

    this.tracers = [];
    this._tracerGeo = new THREE.CylinderGeometry(0.024, 0.024, 1.35, 6);
    this._tracerGeo.rotateX(Math.PI * 0.5);
    this._tracerMat = new THREE.MeshBasicMaterial({ color: '#ffcf48' });

    this._muzzleLight = new THREE.PointLight('#ffaa38', 0, 10, 1.8);
    this.scene.add(this._muzzleLight);

    this._tmpQuat = new THREE.Quaternion();
    this._tmpDir = new THREE.Vector3();
    this._upAxis = new THREE.Vector3(0, 1, 0);

    this._toastEl = null;
    this._cmdOverlay = null;
    this._cmdStatusEl = null;
    this._cmdButtons = [];
    this._toastTimer = 0;

    this._buildHUD();
    this._buildCommandMenu();

    this._onKeyDown = (e) => {
      if (e.repeat) return;
      if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
      if (typeof window !== 'undefined' && (window.__viceMenuLocked || window.__viceModalOpen || window.__playerSwimming)) return;

      if (this.commandMenuOpen) {
        if (e.code === 'Escape') {
          this.setCommandMenuOpen(false);
          return;
        }
        for (const opt of COMMAND_OPTIONS) {
          if (e.code === `Digit${opt.key}`) {
            this.setCommand(opt.id);
            this.setCommandMenuOpen(false);
            return;
          }
        }
      }
    };

    this._onCallDexEvent = (e) => {
      const d = e?.detail;
      if (e.type === 'vice:phone-call') {
        const tag = `${d?.contact || ''} ${d?.id || ''} ${d?.name || ''} ${d?.target || ''}`;
        if (!/dex/i.test(tag)) return;
      }
      const pc = this._playerControllerRef || (typeof window !== 'undefined' ? window.__playerController : null);
      const pos = d?.playerPos || pc?.getActive?.()?.pivot?.position || null;
      this.summonDex(pos);
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', this._onKeyDown);
      window.addEventListener('vice:call-dex', this._onCallDexEvent);
      window.addEventListener('vice:summon-dex', this._onCallDexEvent);
      window.addEventListener('vice:phone-call', this._onCallDexEvent);
      window.__companionAI = this;
    }
  }

  _buildHUD() {
    if (typeof document === 'undefined') return;
    const toast = document.createElement('div');
    toast.style.cssText = [
      'position:fixed',
      'left:50%',
      'top:128px',
      'transform:translateX(-50%)',
      'padding:8px 16px',
      'border-radius:999px',
      'background:rgba(10,14,24,0.88)',
      'border:1px solid rgba(116,255,186,0.6)',
      'color:#ffffff',
      'font:700 12px/1.2 system-ui,-apple-system,sans-serif',
      'pointer-events:none',
      'opacity:0',
      'transition:opacity 0.2s ease',
      'z-index:1206',
    ].join(';');
    document.body.appendChild(toast);
    this._toastEl = toast;
  }

  _buildCommandMenu() {
    if (typeof document === 'undefined') return;
    const overlay = document.createElement('div');
    overlay.id = 'companion-cmd-overlay';
    Object.assign(overlay.style, {
      position: 'fixed',
      left: 'clamp(8px, 1.8vw, 20px)',
      top: '82px',
      width: '238px',
      padding: '10px',
      borderRadius: '10px',
      background: 'rgba(10, 14, 22, 0.92)',
      backdropFilter: 'blur(14px)',
      border: '1px solid rgba(212, 178, 106, 0.42)',
      boxShadow: '0 14px 36px rgba(0, 0, 0, 0.55)',
      display: 'none',
      flexDirection: 'column',
      gap: '6px',
      zIndex: '72',
      fontFamily: '"Inter","Segoe UI",system-ui,sans-serif',
    });

    const hdr = document.createElement('div');
    hdr.style.cssText = 'display:flex;justify-content:space-between;align-items:center;font-size:10px;font-weight:700;letter-spacing:0.14em;color:#d4b26a;text-transform:uppercase;padding-bottom:4px;border-bottom:1px solid rgba(255,255,255,0.08);';
    hdr.innerHTML = '<span>COMPANION ORDERS</span><span style="color:rgba(238,240,244,0.6);">[G]</span>';
    overlay.appendChild(hdr);

    const statusLine = document.createElement('div');
    statusLine.style.cssText = 'font-size:9.5px;font-weight:600;letter-spacing:0.06em;color:rgba(238,240,244,0.78);text-transform:uppercase;padding:2px 2px 4px;';
    overlay.appendChild(statusLine);
    this._cmdStatusEl = statusLine;

    this._cmdButtons = [];
    for (const opt of COMMAND_OPTIONS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.tabIndex = -1;
      btn.style.cssText = [
        'display:flex',
        'align-items:center',
        'gap:8px',
        'width:100%',
        'padding:7px 9px',
        'border-radius:7px',
        'border:1px solid rgba(255,255,255,0.1)',
        'background:rgba(20,25,36,0.9)',
        'color:#eef0f4',
        'text-align:left',
        'cursor:pointer',
        'outline:none',
        'transition:border-color 0.1s ease, background 0.1s ease',
      ].join(';');
      btn.innerHTML = `
        <span style="font-size:15px;">${opt.icon}</span>
        <span style="flex:1;">
          <div style="font-size:10.5px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;">${opt.key}. ${opt.label}</div>
          <div style="font-size:9px;color:rgba(238,240,244,0.6);">${opt.desc}</div>
        </span>
      `;
      btn.addEventListener('click', () => {
        btn.blur();
        this.setCommand(opt.id);
        this.setCommandMenuOpen(false);
      });
      overlay.appendChild(btn);
      this._cmdButtons.push({ id: opt.id, btn });
    }

    document.body.appendChild(overlay);
    this._cmdOverlay = overlay;
    this._refreshCommandMenuStyles();
    this._refreshHUD();
  }

  _refreshCommandMenuStyles() {
    for (const entry of this._cmdButtons) {
      const active = entry.id === this.commandMode;
      entry.btn.style.borderColor = active ? 'rgba(116, 255, 186, 0.72)' : 'rgba(255,255,255,0.1)';
      entry.btn.style.background = active ? 'rgba(22, 42, 44, 0.95)' : 'rgba(20,25,36,0.9)';
    }
  }

  toggleCommandMenu() {
    this.setCommandMenuOpen(!this.commandMenuOpen);
    return this.commandMenuOpen;
  }

  setCommandMenuOpen(open) {
    this.commandMenuOpen = Boolean(open);
    if (this._cmdOverlay) {
      this._cmdOverlay.style.display = this.commandMenuOpen ? 'flex' : 'none';
      if (this.commandMenuOpen) {
        this._refreshCommandMenuStyles();
        this._refreshHUD();
        if (document.pointerLockElement) document.exitPointerLock?.();
      }
    }
  }

  setCommand(mode) {
    const valid = ['follow', 'hold', 'attack', 'drive_pilot'];
    if (!valid.includes(mode)) return this.commandMode;
    this.commandMode = mode;
    this.following = mode === 'follow';

    const buddy = this._resolveActiveBuddy(this._playerControllerRef);
    if (mode === 'hold' && buddy?.pivot) {
      this.holdAnchor.copy(buddy.pivot.position);
    }

    const sidekickUpper = this.companionName.toUpperCase();
    const labelMap = {
      follow: `${sidekickUpper}: FOLLOWING YOU`,
      hold: `${sidekickUpper}: HOLDING POSITION`,
      attack: `${sidekickUpper}: ENGAGING HOSTILES`,
      drive_pilot: `${sidekickUpper}: TAKING HELM / ESCORT`,
    };
    this._refreshCommandMenuStyles();
    this._refreshHUD();
    this._showToast(labelMap[mode]);
    return this.commandMode;
  }

  _refreshHUD() {
    const activeHero = normalizeHeroName(this.activeCharacter, 'Marcus');
    const sidekick = normalizeHeroName(this.companionName, 'Lucia');
    const modeLabel = this.reviving
      ? 'REVIVING!'
      : this.commandMode === 'hold'
        ? 'HOLDING'
        : this.commandMode === 'attack'
          ? 'ATTACKING'
          : this.commandMode === 'drive_pilot'
            ? 'PILOTING'
            : 'FOLLOWING';

    if (this._cmdStatusEl) {
      this._cmdStatusEl.textContent = `HERO: ${activeHero.toUpperCase()} · AI: ${sidekick.toUpperCase()} (${modeLabel})`;
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('vice:companion-status', {
          detail: { activeHero, companion: sidekick, mode: this.commandMode, reviving: this.reviving },
        })
      );
    }
  }

  _showToast(msg) {
    if (this._toastEl) {
      this._toastEl.textContent = msg;
      this._toastEl.style.opacity = '1';
      this._toastTimer = 3.2;
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('vice:hud-toast', { detail: { message: msg } }));
    }
  }

  _sampleGround(x, z, refY = 0) {
    if (this.groundSampler) {
      const y = this.groundSampler(x, z, refY);
      if (Number.isFinite(y)) return y;
    }
    return sampleGroundHeight(x, z);
  }

  _disposeExistingCompanion() {
    if (!this.companion) return;
    if (this.companion.pivot) {
      this.group.remove(this.companion.pivot);
    }
    this.companion.animator?.dispose?.();
    this.companion.clone?.dispose?.();
    this.companion = null;
  }

  _pickMaleCompanionRig(pool) {
    const roleMale = getRocketboxRoleRig('companion_male');
    if (roleMale && roleMale.hasSkeleton && !isMannequinRig(roleMale)) return roleMale;

    const malePool = (pool || []).filter(
      (r) => r && r.hasSkeleton && !isMannequinRig(r) && !isLuciaCharacterRig(r) && !/female|woman|girl/i.test(`${r.name} ${r.url}`)
    );
    if (malePool.length > 0) {
      return malePool.find((r) => /streetwear_companion_male|npc|crowd|dex/i.test(`${r.name} ${r.url}`)) || malePool[0];
    }

    const donor = getCachedCrowdDonorRig();
    if (donor && donor.hasSkeleton && !isLuciaCharacterRig(donor) && !isMannequinRig(donor)) {
      return donor;
    }
    return (pool || []).find((r) => r && r.hasSkeleton && !isMannequinRig(r)) || null;
  }

  _spawnDexActor(pos) {
    this._disposeExistingCompanion();
    const rig = this._pickMaleCompanionRig(this._baseRigs);
    if (!rig) {
      preloadRocketboxCast().then((castMap) => {
        const male = castMap?.get('companion_male');
        if (male && /dex/i.test(this.companionName) && !this.companion) {
          this._baseRigs.push(male);
          this._spawnDexActor(pos);
        }
      }).catch(() => {});
      return null;
    }

    const clone = cloneCharacterRig(rig, {
      allowProtagonistClone: true,
      attachAccessories: false,
      customPalette: DEX_PALETTE,
      roleKey: 'companion_dex',
    });

    const sx = pos?.x ?? -12;
    const sz = pos?.z ?? -8;
    const sy = this._sampleGround(sx, sz, pos?.y ?? 0);
    clone.pivot.position.set(sx, sy, sz);
    clone.pivot.name = 'CompanionAI_Dex';
    captureRigRestPose(clone.pivot);
    this.group.add(clone.pivot);

    const weaponMesh = this._ensureCarbineProp(clone.pivot, clone.boneMap);
    const animator = new CharacterAnimator(clone.pivot, clone.clips);
    animator.play('idle', { fadeDuration: 0, timeScale: 1 });
    animator.update(0.016);

    this.companion = {
      clone,
      pivot: clone.pivot,
      animator,
      weaponMesh,
      yaw: 0,
      speed: 0,
    };
    return this.companion;
  }

  spawn(baseRigs, startPos = new THREE.Vector3(-12, 0.2, -8)) {
    const pool = (Array.isArray(baseRigs) ? baseRigs : [baseRigs]).filter(
      (r) => r && r.hasSkeleton && !isMannequinRig(r)
    );
    if (pool.length > 0) {
      this._baseRigs = pool;
    }

    const wantDex = /dex/i.test(this.companionName);
    if (wantDex) {
      return this._spawnDexActor(startPos);
    }

    const pc = this._playerControllerRef || (typeof window !== 'undefined' ? window.__playerController : null);
    if (pc && Object.keys(pc.characters || {}).length >= 2) {
      this._disposeExistingCompanion();
      return null;
    }

    if (this.companion) return this.companion;
    if (pool.length === 0) return null;

    const preferred =
      pool.find((r) => isLuciaCharacterRig(r)) ||
      getRocketboxRoleRig('companion_female') ||
      pool[0];

    const clone = cloneCharacterRig(preferred, {
      allowProtagonistClone: true,
      attachAccessories: false,
      roleKey: 'companion_lucia',
      customPalette: {
        skin: '#d49572',
        jacket: '#e0427f',
        shirt: '#ffffff',
        pants: '#1f283b',
        shoe: '#f2eee8',
        hair: '#1e1410',
        cap: '#e0427f',
        stubbleAmount: 0.0,
      },
    });

    const sy = this._sampleGround(startPos.x, startPos.z, startPos.y);
    clone.pivot.position.set(startPos.x, sy, startPos.z);
    clone.pivot.name = `CompanionAI_${this.companionName}`;
    captureRigRestPose(clone.pivot);
    this.group.add(clone.pivot);

    const weaponMesh = this._ensureCarbineProp(clone.pivot, clone.boneMap);
    const animator = new CharacterAnimator(clone.pivot, clone.clips);
    animator.play('idle', { fadeDuration: 0, timeScale: 1 });
    animator.update(0.016);

    this.companion = {
      clone,
      pivot: clone.pivot,
      animator,
      weaponMesh,
      yaw: 0,
      speed: 0,
    };

    if (typeof window !== 'undefined') {
      window.__crowdManager?.hideStoryNpc?.('lucia');
    }

    return this.companion;
  }

  summonDex(playerPos = null) {
    const pc = this._playerControllerRef || (typeof window !== 'undefined' ? window.__playerController : null);
    const resolvedPos = playerPos || pc?.getActive?.()?.pivot?.position || null;
    this.companionName = 'Dex';
    this.setCommand('follow');
    const spawnPos = resolvedPos
      ? new THREE.Vector3(
          resolvedPos.x - 2.2,
          this._sampleGround(resolvedPos.x - 2.2, resolvedPos.z - 1.5, resolvedPos.y),
          resolvedPos.z - 1.5
        )
      : new THREE.Vector3(-14, this._sampleGround(-14, -10, 0), -10);
    this._spawnDexActor(spawnPos);
    if (typeof window !== 'undefined') {
      window.__crowdManager?.hideStoryNpc?.('dex');
    }
    this._refreshHUD();
    this._showToast('DEX CALLED IN AS BACKUP');
    return this.companion;
  }

  _ensureCarbineProp(pivot, boneMap) {
    if (!pivot) return null;
    if (this._attachedWeaponMap.has(pivot)) {
      return this._attachedWeaponMap.get(pivot);
    }
    const scaleInv = 1 / Math.max(0.01, pivot.children[0]?.scale?.y || 1);
    const gun = new THREE.Group();
    gun.name = 'CompanionCarbine';
    const matDark = new THREE.MeshStandardMaterial({ color: '#1a1d24', roughness: 0.35, metalness: 0.85 });
    const recGeo = new THREE.BoxGeometry(0.055 * scaleInv, 0.11 * scaleInv, 0.44 * scaleInv);
    const barGeo = new THREE.CylinderGeometry(0.015 * scaleInv, 0.015 * scaleInv, 0.36 * scaleInv, 8);
    barGeo.rotateX(Math.PI * 0.5);
    const magGeo = new THREE.BoxGeometry(0.04 * scaleInv, 0.16 * scaleInv, 0.07 * scaleInv);
    this._weaponResources.push(matDark, recGeo, barGeo, magGeo);

    const receiver = new THREE.Mesh(recGeo, matDark);
    const barrel = new THREE.Mesh(barGeo, matDark);
    barrel.position.set(0, 0.02 * scaleInv, 0.38 * scaleInv);
    const mag = new THREE.Mesh(magGeo, matDark);
    mag.position.set(0, -0.1 * scaleInv, 0.08 * scaleInv);
    gun.add(receiver, barrel, mag);
    gun.position.set(0, 0.04 * scaleInv, 0.1 * scaleInv);
    gun.visible = false;

    const rHand = boneMap?.rightHand || boneMap?.rightLowerArm;
    if (rHand) {
      rHand.add(gun);
    } else {
      gun.position.set(0.28, 1.05, 0.25);
      pivot.add(gun);
    }
    this._attachedWeaponMap.set(pivot, gun);
    return gun;
  }

  toggleFollow() {
    const next = this.commandMode === 'follow' ? 'hold' : 'follow';
    this.setCommand(next);
    return this.following;
  }

  handleCharacterSwitch(playerController = null) {
    const pc = playerController || this._playerControllerRef;
    if (pc && Object.keys(pc.characters || {}).length >= 2) {
      const next = pc.switchCharacter();
      const inactive = pc.getInactive();
      this.activeCharacter = normalizeHeroName(
        next?.displayName,
        /marcus/i.test(this.activeCharacter) ? 'Lucia' : 'Marcus'
      );
      if (!/dex/i.test(this.companionName)) {
        this.companionName = normalizeHeroName(
          inactive?.displayName,
          /marcus/i.test(this.activeCharacter) ? 'Lucia' : 'Marcus'
        );
      }
      if (next?.pivot) {
        const activeCarbine = this._attachedWeaponMap.get(next.pivot);
        if (activeCarbine) activeCarbine.visible = false;
      }
      if (typeof this.onCharacterSwitch === 'function') {
        this.onCharacterSwitch(this.activeCharacter, inactive || this.companion);
      }
      this._refreshHUD();
      this._showToast(`SWITCHED TO ${this.activeCharacter.toUpperCase()}`);
      return this.activeCharacter;
    }

    if (!this.companion) return this.activeCharacter;
    const prev = this.activeCharacter;
    this.activeCharacter = /marcus/i.test(prev) ? 'Lucia' : 'Marcus';
    if (!/dex/i.test(this.companionName)) {
      this.companionName = /marcus/i.test(this.activeCharacter) ? 'Lucia' : 'Marcus';
    }

    if (typeof this.onCharacterSwitch === 'function') {
      this.onCharacterSwitch(this.activeCharacter, this.companion);
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('vice:character-switched', {
          detail: { active: this.activeCharacter, companion: this.companionName },
        })
      );
    }
    this._refreshHUD();
    this._showToast(`SWITCHED TO ${this.activeCharacter.toUpperCase()}`);
    return this.activeCharacter;
  }

  _hasLineOfSight(origin, targetPos) {
    if (!this.boxObstacles || this.boxObstacles.length === 0) return true;
    const dir = this._tmpDir.subVectors(targetPos, origin);
    const maxDist = dir.length();
    if (maxDist < 0.2) return true;
    dir.divideScalar(maxDist);

    for (let i = 0; i < this.boxObstacles.length; i++) {
      const b = this.boxObstacles[i];
      if (!b || b.__isRoadblock) continue;
      const minY = b.minY ?? 0;
      const maxY = b.maxY ?? 24;

      let tMin = 0.2;
      let tMax = maxDist - 0.35;

      if (Math.abs(dir.x) < 1e-6) {
        if (origin.x < b.minX || origin.x > b.maxX) continue;
      } else {
        const inv = 1 / dir.x;
        let t1 = (b.minX - origin.x) * inv;
        let t2 = (b.maxX - origin.x) * inv;
        if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
        tMin = Math.max(tMin, t1);
        tMax = Math.min(tMax, t2);
        if (tMin > tMax) continue;
      }

      if (Math.abs(dir.y) < 1e-6) {
        if (origin.y < minY || origin.y > maxY) continue;
      } else {
        const invY = 1 / dir.y;
        let ty1 = (minY - origin.y) * invY;
        let ty2 = (maxY - origin.y) * invY;
        if (ty1 > ty2) { const tmp = ty1; ty1 = ty2; ty2 = tmp; }
        tMin = Math.max(tMin, ty1);
        tMax = Math.min(tMax, ty2);
        if (tMin > tMax) continue;
      }

      if (Math.abs(dir.z) < 1e-6) {
        if (origin.z < b.minZ || origin.z > b.maxZ) continue;
      } else {
        const invZ = 1 / dir.z;
        let tz1 = (b.minZ - origin.z) * invZ;
        let tz2 = (b.maxZ - origin.z) * invZ;
        if (tz1 > tz2) { const tmp = tz1; tz1 = tz2; tz2 = tmp; }
        tMin = Math.max(tMin, tz1);
        tMax = Math.min(tMax, tz2);
        if (tMin > tMax) continue;
      }

      if (tMin <= tMax) return false;
    }
    return true;
  }

  _fireTracer(origin, targetPos) {
    const dir = new THREE.Vector3().subVectors(targetPos, origin).normalize();
    const mesh = new THREE.Mesh(this._tracerGeo, this._tracerMat);
    mesh.position.copy(origin);
    mesh.lookAt(targetPos);
    this.group.add(mesh);

    this.tracers.push({
      mesh,
      vel: dir.multiplyScalar(85),
      life: 0.45,
    });

    this._muzzleLight.position.copy(origin);
    this._muzzleLight.intensity = 12;
  }

  _resolveActiveBuddy(playerController) {
    if (playerController) this._playerControllerRef = playerController;

    const activeProtagonist = playerController?.getActive?.();
    if (activeProtagonist?.pivot) {
      const activeCarbine = this._attachedWeaponMap.get(activeProtagonist.pivot);
      if (activeCarbine) activeCarbine.visible = false;
    }

    const inactiveProtagonist = playerController?.getInactive?.();
    if (inactiveProtagonist && !/dex/i.test(this.companionName)) {
      if (this.companion) {
        this._disposeExistingCompanion();
      }
      if (activeProtagonist?.displayName) {
        const expectedActive = normalizeHeroName(activeProtagonist.displayName, 'Marcus');
        const expectedBuddy = normalizeHeroName(inactiveProtagonist.displayName, 'Lucia');
        if (this.activeCharacter !== expectedActive || this.companionName !== expectedBuddy) {
          this.activeCharacter = expectedActive;
          this.companionName = expectedBuddy;
          this._refreshHUD();
        }
      }
      const weaponMesh = this._ensureCarbineProp(inactiveProtagonist.pivot, inactiveProtagonist.rig?.boneMap);
      inactiveProtagonist.weaponMesh = weaponMesh;
      inactiveProtagonist.pivot.visible = true;
      return inactiveProtagonist;
    }

    if (this.companion?.pivot) {
      this.companion.pivot.visible = true;
    }
    return this.companion;
  }

  _findCombatTarget(pos, combat, wantedSystem) {
    const muzzleGuess = new THREE.Vector3(pos.x, pos.y + 1.35, pos.z);
    let combatTarget = null;
    let targetKind = null;
    let targetObj = null;

    const searchRange = this.commandMode === 'attack' ? 75 : 48;
    let bestD2 = searchRange * searchRange;

    const hostiles = combat?._hostiles || [];
    for (const h of hostiles) {
      if (!h?.pivot || h.dead) continue;
      const hp = h.pivot.position;
      const d2 = (hp.x - pos.x) ** 2 + (hp.z - pos.z) ** 2;
      if (d2 < bestD2) {
        const cand = new THREE.Vector3(hp.x, hp.y + 1.1, hp.z);
        if (this._hasLineOfSight(muzzleGuess, cand)) {
          bestD2 = d2;
          combatTarget = cand;
          targetKind = 'hostile';
          targetObj = h;
        }
      }
    }

    if (!combatTarget && wantedSystem && wantedSystem.stars >= 1 && wantedSystem.cruisers?.length > 0) {
      for (const c of wantedSystem.cruisers) {
        const cp = c.root.position;
        const d2 = (cp.x - pos.x) ** 2 + (cp.z - pos.z) ** 2;
        if (d2 < bestD2) {
          const cand = new THREE.Vector3(cp.x, cp.y + 0.85, cp.z);
          if (this._hasLineOfSight(muzzleGuess, cand)) {
            bestD2 = d2;
            combatTarget = cand;
            targetKind = 'cruiser';
            targetObj = c;
          }
        }
      }
    }

    if (!combatTarget && wantedSystem && wantedSystem.stars >= 3) {
      const helis = wantedSystem.helis || (wantedSystem.heli ? [wantedSystem.heli] : []);
      for (const hObj of helis) {
        if (!hObj?.root?.visible) continue;
        const hPos = hObj.root.position;
        const hd2 = (hPos.x - pos.x) ** 2 + (hPos.z - pos.z) ** 2;
        if (hd2 < 105 * 105) {
          const cand = new THREE.Vector3(hPos.x, hPos.y - 0.3, hPos.z);
          if (this._hasLineOfSight(muzzleGuess, cand)) {
            combatTarget = cand;
            targetKind = 'heli';
            targetObj = hObj;
            break;
          }
        }
      }
    }

    return { combatTarget, targetKind, targetObj };
  }

  _resolveBoxObstacles(pos, vx, vz) {
    const boxes = this.boxObstacles;
    if (!boxes || boxes.length === 0) return { vx, vz };

    const charR = 0.42;
    const steerR = 1.15;
    let outVx = vx;
    let outVz = vz;

    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      if (!b) continue;
      const minY = b.minY ?? -2;
      const maxY = b.maxY ?? 24;
      if (pos.y + 1.6 < minY || pos.y > maxY + 0.05) continue;

      const cx = THREE.MathUtils.clamp(pos.x, b.minX, b.maxX);
      const cz = THREE.MathUtils.clamp(pos.z, b.minZ, b.maxZ);
      const dx = pos.x - cx;
      const dz = pos.z - cz;
      const d2 = dx * dx + dz * dz;

      if (d2 === 0) {
        const dLeft = pos.x - b.minX;
        const dRight = b.maxX - pos.x;
        const dTop = pos.z - b.minZ;
        const dBot = b.maxZ - pos.z;
        const m = Math.min(dLeft, dRight, dTop, dBot);
        if (m === dLeft) pos.x = b.minX - charR;
        else if (m === dRight) pos.x = b.maxX + charR;
        else if (m === dTop) pos.z = b.minZ - charR;
        else pos.z = b.maxZ + charR;
      } else if (d2 < steerR * steerR) {
        const d = Math.sqrt(d2);
        const nx = dx / d;
        const nz = dz / d;

        if (d < charR) {
          pos.x = cx + nx * charR;
          pos.z = cz + nz * charR;
        }

        const dot = outVx * nx + outVz * nz;
        if (dot < 0) {
          const weight = (steerR - d) / steerR;
          outVx -= nx * dot * (0.65 + 0.55 * weight);
          outVz -= nz * dot * (0.65 + 0.55 * weight);
          const tx = -nz;
          const tz = nx;
          const side = (outVx * tx + outVz * tz) >= 0 ? 1 : -1;
          outVx += tx * side * weight * 0.85;
          outVz += tz * side * weight * 0.85;
        }
      }
    }

    return { vx: outVx, vz: outVz };
  }

  _moveBuddyToward(buddy, targetX, targetZ, dt, speed) {
    const pos = buddy.pivot.position;
    const dx = targetX - pos.x;
    const dz = targetZ - pos.z;
    const dist = Math.hypot(dx, dz);
    if (dist <= 1.25) {
      buddy.speed = THREE.MathUtils.lerp(buddy.speed, 0, Math.min(1, dt * 8));
      return;
    }
    let vx = dx / dist;
    let vz = dz / dist;

    for (let i = 0; i < this.obstacles.length; i++) {
      const ob = this.obstacles[i];
      const ox = pos.x - ob.x;
      const oz = pos.z - ob.z;
      const r = (ob.radius || 0.7) + 0.75;
      const d2 = ox * ox + oz * oz;
      if (d2 < r * r && d2 > 0.001) {
        const d = Math.sqrt(d2);
        vx += (ox / d) * 1.8;
        vz += (oz / d) * 1.8;
      }
    }

    const steered = this._resolveBoxObstacles(pos, vx, vz);
    vx = steered.vx;
    vz = steered.vz;

    const vLen = Math.hypot(vx, vz) || 1;
    vx /= vLen;
    vz /= vLen;

    buddy.speed = THREE.MathUtils.lerp(buddy.speed, speed, Math.min(1, dt * 6.5));
    pos.x += vx * buddy.speed * dt;
    pos.z += vz * buddy.speed * dt;

    this._resolveBoxObstacles(pos, 0, 0);

    const targetYaw = Math.atan2(vx, vz);
    let diff = targetYaw - buddy.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    buddy.yaw += diff * Math.min(1, dt * 8);
    buddy.pivot.rotation.y = buddy.yaw;
  }

  _snapSlopeGround(pos, dt) {
    const gy = this._sampleGround(pos.x, pos.z, pos.y);
    if (Math.abs(gy - pos.y) <= 0.65) {
      pos.y = gy;
    } else {
      pos.y = THREE.MathUtils.lerp(pos.y, gy, Math.min(1, dt * 22));
    }
  }

  update(
    dt,
    elapsed,
    {
      playerPos = null,
      playerYaw = 0,
      playerController = null,
      vehiclePhysics = null,
      aircraftSystem = null,
      wantedSystem = null,
      combatSystem = null,
      crowdManager = null,
      isDowned = false,
      onRevive = null,
    } = {}
  ) {
    const safeDt = Math.min(Math.max(dt || 0.016, 0.001), 0.05);
    void elapsed;

    if (this._toastTimer > 0) {
      this._toastTimer -= safeDt;
      if (this._toastTimer <= 0 && this._toastEl) {
        this._toastEl.style.opacity = '0';
      }
    }

    if (this.reviveCooldown > 0) this.reviveCooldown -= safeDt;
    if (this.fireCooldown > 0) this.fireCooldown -= safeDt;
    this._muzzleLight.intensity = Math.max(0, this._muzzleLight.intensity - safeDt * 90);

    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      tr.life -= safeDt;
      tr.mesh.position.addScaledVector(tr.vel, safeDt);
      if (tr.life <= 0) {
        this.group.remove(tr.mesh);
        this.tracers.splice(i, 1);
      }
    }

    const buddy = this._resolveActiveBuddy(playerController);
    if (!buddy?.pivot || !playerPos) return;

    const pos = buddy.pivot.position;
    const activeHero = playerController?.getActive?.();
    const vp = vehiclePhysics || (typeof window !== 'undefined' ? window.__vehiclePhysics : null);
    const ac = aircraftSystem || (typeof window !== 'undefined' ? window.__aircraftSystem : null);
    const drivingCar = vp && (vp.state === 'driving' || vp.state === 'entering');
    const pilotingCraft = ac && ac.activeCraft;

    if (drivingCar) {
      const passLocal = new THREE.Vector3(0.37, -0.92, 0.16);
      vp.root.localToWorld(passLocal);
      pos.copy(passLocal);
      buddy.pivot.quaternion.copy(vp.root.quaternion);
      buddy.pivot.rotateY(Math.PI);
      if (buddy.weaponMesh) buddy.weaponMesh.visible = false;
      buddy.animator.play('idle', { fadeDuration: 0.15, timeScale: 0.4 });
      buddy.animator.update(safeDt);
      return;
    }

    if (pilotingCraft) {
      const craft = ac.activeCraft;
      const passWorld = new THREE.Vector3().copy(craft.passengerOffset || new THREE.Vector3(0.4, -0.35, 0.4));
      craft.bodyGroup.localToWorld(passWorld);
      pos.copy(passWorld);
      craft.bodyGroup.getWorldQuaternion(this._tmpQuat);
      buddy.pivot.quaternion.copy(this._tmpQuat);
      if (buddy.weaponMesh) buddy.weaponMesh.visible = false;
      buddy.animator.play('idle', { fadeDuration: 0.15, timeScale: 0.4 });
      buddy.animator.update(safeDt);
      return;
    }

    if (this.commandMode === 'drive_pilot' && vp?.ready && vp.state === 'on_foot' && vp.chassisBody) {
      const carPos = vp.getPosition();
      const distToCar = Math.hypot(carPos.x - pos.x, carPos.z - pos.z);
      const distCarToPlayer = Math.hypot(carPos.x - playerPos.x, carPos.z - playerPos.z);

      if (distToCar > 3.6 && distCarToPlayer < 85) {
        if (buddy.weaponMesh) buddy.weaponMesh.visible = false;
        buddy.pivot.quaternion.setFromAxisAngle(this._upAxis, buddy.yaw || 0);
        this._moveBuddyToward(buddy, carPos.x, carPos.z, safeDt, 6.2);
        this._snapSlopeGround(pos, safeDt);
        buddy.animator.play('run', { fadeDuration: 0.18, timeScale: 1.1 });
        buddy.animator.update(safeDt);
        return;
      } else if (distToCar <= 4.5) {
        const seatWorld = vp.seatLocalPos.clone();
        vp.root.localToWorld(seatWorld);
        pos.copy(seatWorld);
        buddy.pivot.quaternion.copy(vp.root.quaternion);
        buddy.pivot.rotateY(Math.PI);
        if (buddy.weaponMesh) buddy.weaponMesh.visible = false;
        buddy.animator.play('idle', { fadeDuration: 0.15, timeScale: 0.4 });
        buddy.animator.update(safeDt);

        if (distCarToPlayer > 7.5) {
          vp.chassisBody.wakeUp?.();
          const toP = new THREE.Vector3(playerPos.x - carPos.x, 0, playerPos.z - carPos.z);
          const d = toP.length() || 1;
          toP.divideScalar(d);
          const targetYaw = Math.atan2(-toP.x, -toP.z);
          const curYaw = vp.getYaw();
          let yawDiff = targetYaw - curYaw;
          while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
          while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
          vp.vehicle?.setSteeringValue?.(THREE.MathUtils.clamp(yawDiff * 0.8, -0.5, 0.5), 0);
          vp.vehicle?.setSteeringValue?.(THREE.MathUtils.clamp(yawDiff * 0.8, -0.5, 0.5), 1);
          vp.vehicle?.applyEngineForce?.(-950, 2);
          vp.vehicle?.applyEngineForce?.(-950, 3);
          vp.vehicle?.setBrake?.(0, 0);
          vp.vehicle?.setBrake?.(0, 1);
          vp.vehicle?.setBrake?.(0, 2);
          vp.vehicle?.setBrake?.(0, 3);
        } else {
          vp.vehicle?.applyEngineForce?.(0, 2);
          vp.vehicle?.applyEngineForce?.(0, 3);
          vp.vehicle?.setBrake?.(30, 0);
          vp.vehicle?.setBrake?.(30, 1);
          vp.vehicle?.setBrake?.(30, 2);
          vp.vehicle?.setBrake?.(30, 3);
        }
        return;
      }
    }

    buddy.pivot.quaternion.setFromAxisAngle(this._upAxis, buddy.yaw || 0);

    const combat = combatSystem || playerController?.combat || (typeof window !== 'undefined' ? window.__combatSystem : null);
    const statsHp = combat ? combat.health : (typeof window !== 'undefined' ? window.__viceStats?.hp : 100);
    const needsRevive = (isDowned || (typeof statsHp === 'number' && statsHp <= 0)) && this.reviveCooldown <= 0;

    if (needsRevive) {
      this.reviving = true;
      if (buddy.weaponMesh) buddy.weaponMesh.visible = false;
      const distToPlayer = Math.hypot(playerPos.x - pos.x, playerPos.z - pos.z);
      if (distToPlayer > 1.35) {
        this._moveBuddyToward(buddy, playerPos.x, playerPos.z, safeDt, 6.8);
        buddy.animator.play('run', { fadeDuration: 0.12, timeScale: 1.15 });
      } else {
        buddy.speed = 0;
        this.reviveTimer += safeDt;
        buddy.animator.play('agree', { fadeDuration: 0.15, timeScale: 1.0 });
        if (this.reviveTimer >= 1.4) {
          this.reviveTimer = 0;
          this.reviving = false;
          this.reviveCooldown = 12.0;
          if (combat) {
            combat.health = Math.max(combat.health, 50);
            combat.wastedTimer = 0;
            if (combat._wastedOverlay) combat._wastedOverlay.style.display = 'none';
            combat._emitSurvival?.();
            combat._refreshHUD?.();
          }
          if (activeHero) activeHero.dead = false;
          if (typeof window !== 'undefined') {
            window.__viceStats = { ...(window.__viceStats || {}), hp: 50, health: 50, dead: false };
            window.dispatchEvent(new CustomEvent('vice:player-revived', { detail: { hp: 50, by: this.companionName } }));
          }
          if (typeof onRevive === 'function') onRevive(50);
          this._showToast(`${this.companionName.toUpperCase()} REVIVED ${this.activeCharacter.toUpperCase()}! (+50 HP)`);
          this._refreshHUD();
        }
      }
      this._snapSlopeGround(pos, safeDt);
      buddy.animator.update(safeDt);
      return;
    } else if (this.reviving) {
      this.reviving = false;
      this.reviveTimer = 0;
      this._refreshHUD();
    }

    const { combatTarget, targetKind, targetObj } = this._findCombatTarget(pos, combat, wantedSystem);
    const inActiveCombat = Boolean(combatTarget) || this.commandMode === 'attack' || (wantedSystem?.stars || 0) > 0;
    if (buddy.weaponMesh) {
      buddy.weaponMesh.visible = inActiveCombat;
    }

    if (combatTarget && this.fireCooldown <= 0) {
      this.fireCooldown = this.commandMode === 'attack' ? 0.36 : 0.52;
      const aimYaw = Math.atan2(combatTarget.x - pos.x, combatTarget.z - pos.z);
      buddy.yaw = aimYaw;
      buddy.pivot.rotation.y = aimYaw;
      const muzzlePos = new THREE.Vector3(pos.x + Math.sin(aimYaw) * 0.5, pos.y + 1.32, pos.z + Math.cos(aimYaw) * 0.5);
      this._fireTracer(muzzlePos, combatTarget);
      if (targetKind === 'hostile' && targetObj) {
        targetObj.hp -= 26;
        if (targetObj.hp <= 0) {
          targetObj.dead = true;
        }
      } else if (targetKind === 'cruiser' && targetObj) {
        targetObj.speed = Math.max(0, (targetObj.speed || 0) - 3.5);
      } else if (targetKind === 'heli' && targetObj) {
        targetObj.hp = (targetObj.hp ?? 240) - 26;
        if (targetObj.hp <= 0) {
          if (combat?.triggerHeliShotDown) {
            combat.triggerHeliShotDown(targetObj);
          } else {
            wantedSystem?.onHelicopterShotDown?.(35.0, targetObj);
          }
        }
      }
    }

    if (this.commandMode === 'attack' && combatTarget) {
      const distToTarget = Math.hypot(combatTarget.x - pos.x, combatTarget.z - pos.z);
      if (distToTarget > 15.0) {
        this._moveBuddyToward(buddy, combatTarget.x, combatTarget.z, safeDt, 5.8);
      } else {
        buddy.speed = THREE.MathUtils.lerp(buddy.speed, 0, Math.min(1, safeDt * 8));
      }
    } else if (this.commandMode === 'follow' || this.commandMode === 'attack' || this.commandMode === 'drive_pilot') {
      const flankX = playerPos.x - Math.cos(playerYaw) * 2.2 - Math.sin(playerYaw) * 1.4;
      const flankZ = playerPos.z + Math.sin(playerYaw) * 2.2 - Math.cos(playerYaw) * 1.4;
      const dist = Math.hypot(flankX - pos.x, flankZ - pos.z);

      if (dist > 34.0) {
        pos.set(flankX, this._sampleGround(flankX, flankZ, playerPos.y), flankZ);
        this._resolveBoxObstacles(pos, 0, 0);
        buddy.speed = 0;
      } else if (dist > 1.25) {
        const targetSpeed = dist > 5.5 || activeHero?.isSprinting ? 5.8 : dist > 2.4 ? 3.2 : 1.8;
        this._moveBuddyToward(buddy, flankX, flankZ, safeDt, targetSpeed);
      } else {
        buddy.speed = THREE.MathUtils.lerp(buddy.speed, 0, Math.min(1, safeDt * 8));
      }
    } else {
      buddy.speed = THREE.MathUtils.lerp(buddy.speed, 0, Math.min(1, safeDt * 8));
    }

    if (crowdManager?.npcs) {
      for (let i = 0; i < crowdManager.npcs.length; i++) {
        const npc = crowdManager.npcs[i];
        if (!npc?.pivot || npc.hiddenBySwitch) continue;
        const nx = pos.x - npc.pivot.position.x;
        const nz = pos.z - npc.pivot.position.z;
        const d2 = nx * nx + nz * nz;
        if (d2 < 0.72 * 0.72 && d2 > 0.0001) {
          const d = Math.sqrt(d2);
          pos.x += (nx / d) * (0.72 - d) * 0.4;
          pos.z += (nz / d) * (0.72 - d) * 0.4;
        }
      }
    }

    this._snapSlopeGround(pos, safeDt);

    if (buddy.speed > 4.2) {
      buddy.animator.play('run', { fadeDuration: 0.18, timeScale: buddy.speed / 5.4 });
    } else if (buddy.speed > 0.4) {
      buddy.animator.play('walk', { fadeDuration: 0.2, timeScale: Math.max(0.75, buddy.speed / 1.8) });
    } else {
      buddy.animator.play('idle', { fadeDuration: 0.22, timeScale: 1 });
    }
    buddy.animator.update(safeDt);
  }

  dispose() {
    if (typeof window !== 'undefined') {
      if (this._onKeyDown) window.removeEventListener('keydown', this._onKeyDown);
      if (this._onCallDexEvent) {
        window.removeEventListener('vice:call-dex', this._onCallDexEvent);
        window.removeEventListener('vice:summon-dex', this._onCallDexEvent);
        window.removeEventListener('vice:phone-call', this._onCallDexEvent);
      }
      if (window.__companionAI === this) window.__companionAI = null;
    }
    for (const tr of this.tracers) {
      if (tr?.mesh) this.group.remove(tr.mesh);
    }
    this.tracers.length = 0;

    this._toastEl?.remove();
    this._cmdOverlay?.remove();
    for (const res of this._weaponResources) {
      res?.dispose?.();
    }
    this._weaponResources.length = 0;
    this._tracerGeo.dispose();
    this._tracerMat.dispose();
    this.scene.remove(this._muzzleLight);
    this._disposeExistingCompanion();
    this.scene.remove(this.group);
  }
}
