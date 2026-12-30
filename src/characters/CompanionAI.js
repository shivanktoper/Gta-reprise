import * as THREE from 'three';
import {
  cloneCharacterRig,
  CharacterAnimator,
  captureRigRestPose,
  restoreRigPose,
  isMannequinRig,
} from './AutoRigLoader.js';
import { sampleGroundHeight } from './PlayerController.js';

/**
 * Real-Player AI Sidekick Companion ('Dex' or 'Lucia'):
 * - Follows Marcus seamlessly with flanking obstacle avoidance & sprint matching
 * - Rides passenger in cars, flyable helicopters, and speedboats
 * - Fights alongside Marcus with a 3D carbine, firing visible tracers at Wanted threats/bounties
 * - Revives Marcus when HP <= 0 (+50 HP restore + revive cooldown)
 * - Supports [Tab] character switching (Marcus <-> Lucia) or [C] companion follow/hold toggle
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

    this.companion = null; // { pivot, animator, clone, yaw, speed, weaponMesh }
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

    this._tmpVec = new THREE.Vector3();
    this._tmpTarget = new THREE.Vector3();
    this._buildHUD();

    this._onKeyDown = (e) => {
      if (e.repeat) return;
      if (e.code === 'Tab') {
        e.preventDefault();
        this.handleCharacterSwitch();
      } else if (e.code === 'KeyC') {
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
      'left:22px',
      'top:22px',
      'padding:7px 13px',
      'border-radius:10px',
      'background:rgba(10,14,24,0.74)',
      'backdrop-filter:blur(8px)',
      'border:1px solid rgba(255,94,150,0.45)',
      'color:#f6f8ff',
      'font:700 12px/1.3 system-ui,-apple-system,sans-serif',
      'letter-spacing:0.04em',
      'pointer-events:none',
      'z-index:1191',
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
    const sidekick = this.activeCharacter === 'Marcus' ? this.companionName : 'Marcus';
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

    const preferred = pool.find((r) => /lucia|michelle|female/i.test(`${r.name} ${r.url}`)) || pool[0];
    const clone = cloneCharacterRig(preferred, {
      allowProtagonistClone: true,
      attachAccessories: false,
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

    const sy = this._sampleGround(startPos.x, startPos.z);
    clone.pivot.position.set(startPos.x, sy, startPos.z);
    clone.pivot.name = `CompanionAI_${this.companionName}`;
    captureRigRestPose(clone.pivot);
    this.group.add(clone.pivot);

    // Attach 3D tactical Carbine to right hand / forearm
    const weaponMesh = this._buildCarbineProp(clone.pivot);
    const rHand = clone.boneMap?.rightHand || clone.boneMap?.rightLowerArm;
    if (rHand) {
      rHand.add(weaponMesh);
    } else {
      weaponMesh.position.set(0.28, 1.05, 0.25);
      clone.pivot.add(weaponMesh);
    }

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

    return this.companion;
  }

  _buildCarbineProp(pivot) {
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

  handleCharacterSwitch() {
    if (!this.companion) return this.activeCharacter;
    const prev = this.activeCharacter;
    this.activeCharacter = prev === 'Marcus' ? this.companionName : 'Marcus';

    // Swap world position cleanly if both rigs exist or emit swap event for PlayerController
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

    // Update active tracer projectiles
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      tr.life -= safeDt;
      tr.mesh.position.addScaledVector(tr.vel, safeDt);
      if (tr.life <= 0) {
        this.group.remove(tr.mesh);
        this.tracers.splice(i, 1);
      }
    }

    if (!this.companion || !playerPos) return;

    const comp = this.companion;
    const pos = comp.pivot.position;
    const drivingCar = vehiclePhysics && (vehiclePhysics.state === 'driving' || vehiclePhysics.state === 'entering');
    const pilotingCraft = aircraftSystem && aircraftSystem.activeCraft;

    // 1. Ride passenger seamlessly in cars, helicopters, and speedboats
    if (drivingCar) {
      const passLocal = new THREE.Vector3(0.37, -0.92, 0.16);
      vehiclePhysics.root.localToWorld(passLocal);
      pos.copy(passLocal);
      comp.pivot.quaternion.copy(vehiclePhysics.root.quaternion);
      comp.pivot.rotateY(Math.PI);
      comp.animator.play('idle', { fadeDuration: 0.15, timeScale: 0.4 });
      comp.animator.update(safeDt);
      return;
    }

    if (pilotingCraft) {
      const craft = aircraftSystem.activeCraft;
      const passWorld = new THREE.Vector3().copy(craft.passengerOffset || new THREE.Vector3(0.4, -0.35, 0.4));
      craft.bodyGroup.localToWorld(passWorld);
      pos.copy(passWorld);
      comp.pivot.rotation.set(0, craft.yaw, 0);
      comp.animator.play('idle', { fadeDuration: 0.15, timeScale: 0.4 });
      comp.animator.update(safeDt);
      return;
    }

    // Ensure upright rotation after exiting vehicle
    comp.pivot.rotation.x = 0;
    comp.pivot.rotation.z = 0;

    // 2. Check if Marcus is downed -> sprint over and revive
    const statsHp = typeof window !== 'undefined' ? window.__viceStats?.hp : 100;
    const needsRevive = (isDowned || (typeof statsHp === 'number' && statsHp <= 0)) && this.reviveCooldown <= 0;

    if (needsRevive) {
      this.reviving = true;
      const distToPlayer = Math.hypot(playerPos.x - pos.x, playerPos.z - pos.z);
      if (distToPlayer > 1.35) {
        const dirX = (playerPos.x - pos.x) / distToPlayer;
        const dirZ = (playerPos.z - pos.z) / distToPlayer;
        comp.speed = 6.8;
        pos.x += dirX * comp.speed * safeDt;
        pos.z += dirZ * comp.speed * safeDt;
        comp.yaw = Math.atan2(dirX, dirZ);
        comp.pivot.rotation.y = comp.yaw;
        comp.animator.play('run', { fadeDuration: 0.12, timeScale: 1.15 });
      } else {
        comp.speed = 0;
        this.reviveTimer += safeDt;
        comp.animator.play('agree', { fadeDuration: 0.15, timeScale: 1.0 });
        if (this.reviveTimer >= 1.4) {
          this.reviveTimer = 0;
          this.reviving = false;
          this.reviveCooldown = 12.0;
          if (typeof window !== 'undefined') {
            window.__viceStats = { ...(window.__viceStats || {}), hp: 50 };
            window.dispatchEvent(new CustomEvent('vice:player-revived', { detail: { hp: 50, by: this.companionName } }));
          }
          if (typeof onRevive === 'function') onRevive(50);
          this._showToast(`${this.companionName.toUpperCase()} REVIVED MARCUS! (+50 HP)`);
          this._refreshHUD();
        }
      }
      pos.y = this._sampleGround(pos.x, pos.z);
      comp.animator.update(safeDt);
      return;
    } else if (this.reviving) {
      this.reviving = false;
      this.reviveTimer = 0;
      this._refreshHUD();
    }

    // 3. Combat Support: engage active Wanted cruisers or hostile threats
    let combatTarget = null;
    if (wantedSystem && wantedSystem.stars >= 1 && wantedSystem.cruisers?.length > 0) {
      let bestD2 = 42 * 42;
      for (const c of wantedSystem.cruisers) {
        const cp = c.root.position;
        const d2 = (cp.x - pos.x) ** 2 + (cp.z - pos.z) ** 2;
        if (d2 < bestD2) {
          bestD2 = d2;
          combatTarget = new THREE.Vector3(cp.x, cp.y + 0.85, cp.z);
        }
      }
    }

    if (combatTarget && this.fireCooldown <= 0) {
      this.fireCooldown = 0.55;
      const aimYaw = Math.atan2(combatTarget.x - pos.x, combatTarget.z - pos.z);
      comp.yaw = aimYaw;
      comp.pivot.rotation.y = aimYaw;
      const muzzlePos = new THREE.Vector3(pos.x + Math.sin(aimYaw) * 0.5, pos.y + 1.32, pos.z + Math.cos(aimYaw) * 0.5);
      this._fireTracer(muzzlePos, combatTarget);
    }

    // 4. Follow Formation around Marcus
    if (this.following) {
      const flankX = playerPos.x - Math.cos(playerYaw) * 2.2 - Math.sin(playerYaw) * 1.4;
      const flankZ = playerPos.z + Math.sin(playerYaw) * 2.2 - Math.cos(playerYaw) * 1.4;
      const dx = flankX - pos.x;
      const dz = flankZ - pos.z;
      const dist = Math.hypot(dx, dz);

      if (dist > 32.0) {
        // Rubberband if player drove far away on foot or teleported
        pos.set(flankX, this._sampleGround(flankX, flankZ), flankZ);
        comp.speed = 0;
      } else if (dist > 1.25) {
        let vx = dx / dist;
        let vz = dz / dist;

        // Soft obstacle avoidance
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

        const targetSpeed = dist > 5.5 || playerController?.isSprinting ? 5.8 : dist > 2.4 ? 3.2 : 1.8;
        comp.speed = THREE.MathUtils.lerp(comp.speed, targetSpeed, Math.min(1, safeDt * 6));
        pos.x += vx * comp.speed * safeDt;
        pos.z += vz * comp.speed * safeDt;

        const targetYaw = Math.atan2(vx, vz);
        let diff = targetYaw - comp.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        comp.yaw += diff * Math.min(1, safeDt * 8);
        comp.pivot.rotation.y = comp.yaw;
      } else {
        comp.speed = THREE.MathUtils.lerp(comp.speed, 0, Math.min(1, safeDt * 8));
      }
    } else {
      comp.speed = THREE.MathUtils.lerp(comp.speed, 0, Math.min(1, safeDt * 8));
    }

    // Avoid crowding Story NPCs / Pedestrians
    if (crowdManager?.npcs) {
      for (let i = 0; i < crowdManager.npcs.length; i++) {
        const npc = crowdManager.npcs[i];
        if (!npc?.pivot) continue;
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

    if (comp.speed > 4.2) {
      comp.animator.play('run', { fadeDuration: 0.18, timeScale: comp.speed / 5.4 });
    } else if (comp.speed > 0.4) {
      comp.animator.play('walk', { fadeDuration: 0.2, timeScale: Math.max(0.75, comp.speed / 1.8) });
    } else {
      comp.animator.play('idle', { fadeDuration: 0.22, timeScale: 1 });
    }
    comp.animator.update(safeDt);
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
