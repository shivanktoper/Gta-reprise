import * as THREE from 'three';
import {
  cloneCharacterRig,
  CharacterAnimator,
  captureRigRestPose,
  isMannequinRig,
} from './AutoRigLoader.js';
import { sampleGroundHeight } from './PlayerController.js';

/**
 * Real-Player AI Sidekick Companion ('Lucia', 'Marcus', or 'Dex'):
 * - Coordinates with PlayerController [Tab] character switching so whichever
 *   protagonist is inactive becomes your active AI buddy (or Dex when summoned)
 * - Follows hero seamlessly with flanking obstacle avoidance & sprint matching
 * - Rides passenger in cars, flyable helicopters, and speedboats
 * - Fights alongside hero with a 3D carbine, firing visible tracers at Wanted/hostile threats
 * - Revives downed hero when HP <= 0 (+50 HP restore + revive cooldown)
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
    this.companionName = companionName;
    this.obstacles = obstacles;
    this.boxObstacles = boxObstacles;
    this.groundSampler = groundSampler;
    this.onCharacterSwitch = onCharacterSwitch;

    this.group = new THREE.Group();
    this.group.name = 'AICompanionGroup';
    this.scene.add(this.group);

    this.companion = null;
    this._playerControllerRef = null;
    this._attachedWeaponMap = new WeakMap();
    this.activeCharacter = 'Marcus';
    this.following = true;
    this.reviving = false;
    this.reviveTimer = 0;
    this.reviveCooldown = 0;
    this.fireCooldown = 0;

    this.tracers = [];
    this._tracerGeo = new THREE.CylinderGeometry(0.024, 0.024, 1.35, 6);
    this._tracerGeo.rotateX(Math.PI * 0.5);
    this._tracerMat = new THREE.MeshBasicMaterial({ color: '#ffcf48' });

    this._muzzleLight = new THREE.PointLight('#ffaa38', 0, 10, 1.8);
    this.scene.add(this._muzzleLight);

    this._hudEl = null;
    this._toastEl = null;
    this._toastTimer = 0;

    this._buildHUD();

    this._onKeyDown = (e) => {
      if (e.repeat) return;
      if (typeof window !== 'undefined' && (window.__viceMenuLocked || window.__playerSwimming)) return;
      if (e.code === 'KeyC') {
        this.toggleFollow();
      }
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', this._onKeyDown);
    }
  }

  _buildHUD() {
    if (typeof document === 'undefined') return;
    const badge = document.createElement('div');
    badge.style.cssText = [
      'position:fixed',
      'left:clamp(8px, 1.8vw, 20px)',
      'top:52px',
      'padding:4px 10px',
      'border-radius:6px',
      'background:rgba(10,12,16,0.56)',
      'backdrop-filter:blur(12px)',
      'border:1px solid rgba(255,255,255,0.08)',
      'color:rgba(238,240,244,0.88)',
      'font:600 9px/1.25 "Inter","Segoe UI",system-ui,sans-serif',
      'letter-spacing:0.08em',
      'text-transform:uppercase',
      'pointer-events:none',
      'z-index:22',
    ].join(';');
    document.body.appendChild(badge);
    this._hudEl = badge;
    this._refreshHUD();

    const toast = document.createElement('div');
    toast.style.cssText = [
      'position:fixed',
      'left:50%',
      'top:128px',
      'transform:translateX(-50%)',
      'padding:8px 16px',
      'border-radius:999px',
      'background:rgba(10,14,24,0.86)',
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

  _refreshHUD() {
    if (!this._hudEl) return;
    const sidekick = this.companionName;
    const mode = this.reviving ? 'REVIVING!' : this.following ? 'FOLLOWING' : 'HOLDING';
    this._hudEl.textContent = `HERO: ${this.activeCharacter.toUpperCase()} [TAB] · AI: ${sidekick.toUpperCase()} (${mode}) [C]`;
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

  _sampleGround(x, z) {
    if (this.groundSampler) {
      const y = this.groundSampler(x, z);
      if (Number.isFinite(y)) return y;
    }
    return sampleGroundHeight(x, z);
  }

  spawn(baseRigs, startPos = new THREE.Vector3(-12, 0.2, -8)) {
    if (this.companion) return this.companion;
    const pool = (Array.isArray(baseRigs) ? baseRigs : [baseRigs]).filter(
      (r) => r && r.hasSkeleton && !isMannequinRig(r)
    );
    if (pool.length === 0) return null;

    const wantDex = /dex/i.test(this.companionName);
    const preferred = wantDex
      ? (pool.find((r) => !/lucia|michelle|female/i.test(`${r.name} ${r.url}`)) || pool[0])
      : (pool.find((r) => /lucia|michelle|female/i.test(`${r.name} ${r.url}`)) || pool[0]);

    const palette = wantDex
      ? {
          skin: '#8b5237',
          jacket: '#c96f38',
          shirt: '#f0eae0',
          pants: '#3a332b',
          shoe: '#26221e',
          hair: '#110e0e',
          cap: '#4a2a16',
          stubbleAmount: 0.85,
        }
      : {
          skin: '#d49572',
          jacket: '#e0427f',
          shirt: '#ffffff',
          pants: '#1f283b',
          shoe: '#f2eee8',
          hair: '#1e1410',
          cap: '#e0427f',
          stubbleAmount: 0.0,
        };

    const clone = cloneCharacterRig(preferred, {
      allowProtagonistClone: true,
      attachAccessories: false,
      customPalette: palette,
    });

    const sy = this._sampleGround(startPos.x, startPos.z);
    clone.pivot.position.set(startPos.x, sy, startPos.z);
    clone.pivot.name = `CompanionAI_${this.companionName}`;
    captureRigRestPose(clone.pivot);
    this.group.add(clone.pivot);

    const weaponMesh = this._ensureCarbineProp(clone.pivot, clone.boneMap);

    const animator = new CharacterAnimator(clone.pivot, clone.clips);
    animator.play('idle', { fadeDuration: 0, timeScale: 1 });

    this.companion = {
      clone,
      pivot: clone.pivot,
      animator,
      weaponMesh,
      yaw: 0,
      speed: 0,
    };

    if (!wantDex && typeof window !== 'undefined') {
      window.__crowdManager?.hideStoryNpc?.('lucia');
    }

    return this.companion;
  }

  summonDex(playerPos) {
    this.companionName = 'Dex';
    this.following = true;
    if (this.companion?.pivot && playerPos) {
      this.companion.pivot.visible = true;
      this.companion.pivot.position.set(playerPos.x - 2.2, this._sampleGround(playerPos.x - 2.2, playerPos.z), playerPos.z - 1.5);
    }
    this._refreshHUD();
    this._showToast('DEX CALLED IN AS BACKUP');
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
    const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.055 * scaleInv, 0.11 * scaleInv, 0.44 * scaleInv), matDark);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.015 * scaleInv, 0.015 * scaleInv, 0.36 * scaleInv, 8), matDark);
    barrel.rotation.x = Math.PI * 0.5;
    barrel.position.set(0, 0.02 * scaleInv, 0.38 * scaleInv);
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.04 * scaleInv, 0.16 * scaleInv, 0.07 * scaleInv), matDark);
    mag.position.set(0, -0.1 * scaleInv, 0.08 * scaleInv);
    gun.add(receiver, barrel, mag);
    gun.position.set(0, 0.04 * scaleInv, 0.1 * scaleInv);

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
    this.following = !this.following;
    this._refreshHUD();
    this._showToast(
      this.following
        ? `${this.companionName.toUpperCase()} IS FOLLOWING YOU`
        : `${this.companionName.toUpperCase()} HOLDING POSITION`
    );
    return this.following;
  }

  handleCharacterSwitch(playerController = null) {
    const pc = playerController || this._playerControllerRef;
    if (pc && Object.keys(pc.characters || {}).length >= 2) {
      const next = pc.switchCharacter();
      const inactive = pc.getInactive();
      this.activeCharacter = next?.displayName || (this.activeCharacter === 'Marcus' ? 'Lucia' : 'Marcus');
      this.companionName = inactive?.displayName || (this.activeCharacter === 'MARCUS' ? 'Lucia' : 'Marcus');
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
    this.companionName = /marcus/i.test(this.activeCharacter) ? 'Lucia' : 'Marcus';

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

    const inactiveProtagonist = playerController?.getInactive?.();
    if (inactiveProtagonist && !/dex/i.test(this.companionName)) {
      if (this.companion?.pivot) {
        this.companion.pivot.visible = false;
      }
      const activeProtagonist = playerController.getActive?.();
      if (activeProtagonist?.displayName) {
        const expectedActive = activeProtagonist.displayName;
        const expectedBuddy = inactiveProtagonist.displayName;
        if (this.activeCharacter !== expectedActive || this.companionName !== expectedBuddy) {
          this.activeCharacter = expectedActive;
          this.companionName = expectedBuddy;
          this._refreshHUD();
        }
      }
      const weaponMesh = this._ensureCarbineProp(inactiveProtagonist.pivot, inactiveProtagonist.rig?.boneMap);
      if (weaponMesh) weaponMesh.visible = true;
      inactiveProtagonist.pivot.visible = true;
      return inactiveProtagonist;
    }

    if (this.companion?.pivot) {
      this.companion.pivot.visible = true;
    }
    return this.companion;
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
    const drivingCar = vehiclePhysics && (vehiclePhysics.state === 'driving' || vehiclePhysics.state === 'entering');
    const pilotingCraft = aircraftSystem && aircraftSystem.activeCraft;

    // 1. Ride passenger seamlessly in cars, helicopters, and speedboats
    if (drivingCar) {
      const passLocal = new THREE.Vector3(0.37, -0.92, 0.16);
      vehiclePhysics.root.localToWorld(passLocal);
      pos.copy(passLocal);
      buddy.pivot.quaternion.copy(vehiclePhysics.root.quaternion);
      buddy.pivot.rotateY(Math.PI);
      if (buddy.weaponMesh) buddy.weaponMesh.visible = false;
      buddy.animator.play('idle', { fadeDuration: 0.15, timeScale: 0.4 });
      buddy.animator.update(safeDt);
      return;
    }

    if (pilotingCraft) {
      const craft = aircraftSystem.activeCraft;
      const passWorld = new THREE.Vector3().copy(craft.passengerOffset || new THREE.Vector3(0.4, -0.35, 0.4));
      craft.bodyGroup.localToWorld(passWorld);
      pos.copy(passWorld);
      buddy.pivot.rotation.set(0, craft.yaw, 0);
      if (buddy.weaponMesh) buddy.weaponMesh.visible = false;
      buddy.animator.play('idle', { fadeDuration: 0.15, timeScale: 0.4 });
      buddy.animator.update(safeDt);
      return;
    }

    if (buddy.weaponMesh) buddy.weaponMesh.visible = true;
    buddy.pivot.rotation.x = 0;
    buddy.pivot.rotation.z = 0;

    // 2. Check if active hero is downed -> sprint over and revive (+50 HP)
    const combat = combatSystem || playerController?.combat || (typeof window !== 'undefined' ? window.__combatSystem : null);
    const statsHp = combat ? combat.health : (typeof window !== 'undefined' ? window.__viceStats?.hp : 100);
    const needsRevive = (isDowned || (typeof statsHp === 'number' && statsHp <= 0)) && this.reviveCooldown <= 0;

    if (needsRevive) {
      this.reviving = true;
      const distToPlayer = Math.hypot(playerPos.x - pos.x, playerPos.z - pos.z);
      if (distToPlayer > 1.35) {
        const dirX = (playerPos.x - pos.x) / distToPlayer;
        const dirZ = (playerPos.z - pos.z) / distToPlayer;
        buddy.speed = 6.8;
        pos.x += dirX * buddy.speed * safeDt;
        pos.z += dirZ * buddy.speed * safeDt;
        buddy.yaw = Math.atan2(dirX, dirZ);
        buddy.pivot.rotation.y = buddy.yaw;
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
          if (typeof window !== 'undefined') {
            window.__viceStats = { ...(window.__viceStats || {}), hp: 50 };
            window.dispatchEvent(new CustomEvent('vice:player-revived', { detail: { hp: 50, by: this.companionName } }));
          }
          if (typeof onRevive === 'function') onRevive(50);
          this._showToast(`${this.companionName.toUpperCase()} REVIVED ${this.activeCharacter.toUpperCase()}! (+50 HP)`);
          this._refreshHUD();
        }
      }
      pos.y = this._sampleGround(pos.x, pos.z);
      buddy.animator.update(safeDt);
      return;
    } else if (this.reviving) {
      this.reviving = false;
      this.reviveTimer = 0;
      this._refreshHUD();
    }

    // 3. Combat Support: engage active Wanted cruisers, helicopters, or SWAT hostiles
    let combatTarget = null;
    let targetKind = null;
    let targetObj = null;

    const hostiles = combat?._hostiles || [];
    let bestD2 = 44 * 44;
    for (const h of hostiles) {
      if (!h?.pivot || h.dead) continue;
      const hp = h.pivot.position;
      const d2 = (hp.x - pos.x) ** 2 + (hp.z - pos.z) ** 2;
      if (d2 < bestD2) {
        bestD2 = d2;
        combatTarget = new THREE.Vector3(hp.x, hp.y + 1.1, hp.z);
        targetKind = 'hostile';
        targetObj = h;
      }
    }

    if (!combatTarget && wantedSystem && wantedSystem.stars >= 1 && wantedSystem.cruisers?.length > 0) {
      for (const c of wantedSystem.cruisers) {
        const cp = c.root.position;
        const d2 = (cp.x - pos.x) ** 2 + (cp.z - pos.z) ** 2;
        if (d2 < bestD2) {
          bestD2 = d2;
          combatTarget = new THREE.Vector3(cp.x, cp.y + 0.85, cp.z);
          targetKind = 'cruiser';
          targetObj = c;
        }
      }
    }

    if (combatTarget && this.fireCooldown <= 0) {
      this.fireCooldown = 0.55;
      const aimYaw = Math.atan2(combatTarget.x - pos.x, combatTarget.z - pos.z);
      buddy.yaw = aimYaw;
      buddy.pivot.rotation.y = aimYaw;
      const muzzlePos = new THREE.Vector3(pos.x + Math.sin(aimYaw) * 0.5, pos.y + 1.32, pos.z + Math.cos(aimYaw) * 0.5);
      this._fireTracer(muzzlePos, combatTarget);
      if (targetKind === 'hostile' && targetObj) {
        targetObj.hp -= 24;
        if (targetObj.hp <= 0) {
          targetObj.dead = true;
          targetObj.pivot.rotation.x = -Math.PI * 0.48;
        }
      } else if (targetKind === 'cruiser' && targetObj) {
        targetObj.speed = Math.max(0, (targetObj.speed || 0) - 3.5);
      }
    }

    // 4. Follow Formation around active hero
    if (this.following) {
      const flankX = playerPos.x - Math.cos(playerYaw) * 2.2 - Math.sin(playerYaw) * 1.4;
      const flankZ = playerPos.z + Math.sin(playerYaw) * 2.2 - Math.cos(playerYaw) * 1.4;
      const dx = flankX - pos.x;
      const dz = flankZ - pos.z;
      const dist = Math.hypot(dx, dz);

      if (dist > 34.0) {
        pos.set(flankX, this._sampleGround(flankX, flankZ), flankZ);
        buddy.speed = 0;
      } else if (dist > 1.25) {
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
        const vLen = Math.hypot(vx, vz) || 1;
        vx /= vLen;
        vz /= vLen;

        const targetSpeed = dist > 5.5 || activeHero?.isSprinting ? 5.8 : dist > 2.4 ? 3.2 : 1.8;
        buddy.speed = THREE.MathUtils.lerp(buddy.speed, targetSpeed, Math.min(1, safeDt * 6));
        pos.x += vx * buddy.speed * safeDt;
        pos.z += vz * buddy.speed * safeDt;

        const targetYaw = Math.atan2(vx, vz);
        let diff = targetYaw - buddy.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        buddy.yaw += diff * Math.min(1, safeDt * 8);
        buddy.pivot.rotation.y = buddy.yaw;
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

    pos.y = THREE.MathUtils.lerp(pos.y, this._sampleGround(pos.x, pos.z), Math.min(1, safeDt * 14));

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
    if (typeof window !== 'undefined' && this._onKeyDown) {
      window.removeEventListener('keydown', this._onKeyDown);
    }
    this._hudEl?.remove();
    this._toastEl?.remove();
    this._tracerGeo.dispose();
    this._tracerMat.dispose();
    this.scene.remove(this._muzzleLight);
    if (this.companion) {
      this.companion.animator.dispose();
      this.companion.clone.dispose();
    }
    this.scene.remove(this.group);
  }
}
