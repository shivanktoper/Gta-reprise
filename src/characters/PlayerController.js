import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { WORLD } from '../world/WorldLayout.js';
import { CharacterAnimator, restoreRigPose, isLuciaCharacterRig } from './AutoRigLoader.js';
import { CombatSystem } from '../systems/CombatSystem.js';

export function sampleGroundHeight(x, z) {
  void z;
  if (x >= WORLD.boardwalkInnerX && x <= WORLD.boardwalkOuterX) {
    return WORLD.boardwalkY;
  }
  if (x > WORLD.boardwalkOuterX) {
    const t = Math.min(1, (x - WORLD.boardwalkOuterX) / 52);
    return Math.max(-0.35, 0.22 * (1 - t) - 0.55 * t);
  }
  if (Math.abs(x) >= WORLD.roadHalfWidth) {
    return WORLD.curbHeight;
  }
  return 0.0;
}

/**
 * Single-protagonist controller locked exclusively to Marcus:
 * - High-detail Microsoft Rocketbox human avatar with beard/stubble, skin pores, layered streetwear
 * - Fluid WASD movement, Shift sprint (consumes stamina), Space jump, knee-deep water wading
 * - Armed CombatSystem integration (1 Fists/Wall-Punch, 2 Pistol, 3 Shotgun, 4 Carbine, 5 Sniper)
 * - Over-the-shoulder Right-Click aim zoom, Left-Click fire / wall-punch, knuckle recoil & chips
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
  } = {}) {
    this.scene = scene;
    this.camera = camera;
    this.occluders = occluders;
    this.obstacles = obstacles;
    this.boxObstacles = boxObstacles;
    this.bounds = bounds;
    this.groundSampler = groundSampler;
    this.crowd = crowd;
    this.physicsWorld = physicsWorld;
    this.worldFoley = worldFoley;
    this.policeSystem = policeSystem;
    this.traffic = traffic;
    this.knockables = knockables;
    this.onHealthChange = onHealthChange;

    this.characters = {};
    this.activeKey = 'male';
    this.cameraLocked = false;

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

    // Melee punch & knuckle pain state
    this.punchState = {
      active: false,
      elapsed: 0,
      duration: 0.38,
      impactChecked: false,
    };
    this.painRecoil = {
      active: false,
      elapsed: 0,
      duration: 0.65,
    };
    this._pendingMousePunch = false;
    this._audioCtx = null;

    // Pooled particle effects (concrete/rock chips, dust puffs, water splash droplets)
    this._particles = [];
    this._chipGeo = new THREE.DodecahedronGeometry(0.032, 0);
    this._chipMat = new THREE.MeshStandardMaterial({ color: '#8d8b84', roughness: 0.92, metalness: 0.05 });
    this._dustGeo = new THREE.SphereGeometry(0.09, 6, 5);
    this._dustMat = new THREE.MeshBasicMaterial({ color: '#c8c4b8', transparent: true, opacity: 0.52, depthWrite: false });
    this._splashGeo = new THREE.SphereGeometry(0.045, 6, 5);
    this._splashMat = new THREE.MeshBasicMaterial({ color: '#d8f4ff', transparent: true, opacity: 0.78, depthWrite: false });

    this.raycaster = new THREE.Raycaster();
    this._tmpVecA = new THREE.Vector3();
    this._tmpVecB = new THREE.Vector3();
    this._tmpVecC = new THREE.Vector3();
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

    this.combat = new CombatSystem(scene, camera, {
      occluders,
      boxObstacles,
      obstacles,
      onSurvivalChange: (stats) => {
        const active = this.getActive();
        if (active) {
          active.health = stats.health;
          active.armor = stats.armor;
          active.stamina = stats.stamina;
          active.energy = stats.energy;
        }
        if (this.onHealthChange) this.onHealthChange(stats.health, active);
      },
    });
    if (typeof window !== 'undefined') {
      window.__combatSystem = this.combat;
    }

    this._onMouseDown = (e) => {
      if (e.button !== 0) return;
      if (this.cameraLocked || this._isMissionModalOpen()) return;
      const target = e.target;
      if (!document.pointerLockElement && target && target.closest?.('button, a, input, select, #emote-wheel-overlay, [data-mission-modal]')) {
        return;
      }
      if (this.combat.currentSlot === 1) {
        this._pendingMousePunch = true;
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('mousedown', this._onMouseDown);
    }
  }

  setWorldContext({ crowd, physicsWorld, worldFoley, policeSystem, traffic, knockables } = {}) {
    if (crowd !== undefined) this.crowd = crowd;
    if (physicsWorld !== undefined) this.physicsWorld = physicsWorld;
    if (worldFoley !== undefined) this.worldFoley = worldFoley;
    if (policeSystem !== undefined) this.policeSystem = policeSystem;
    if (traffic !== undefined) this.traffic = traffic;
    if (knockables !== undefined) this.knockables = knockables;
    this.combat.setWorldRefs({
      crowd: this.crowd,
      wanted: this.policeSystem,
      traffic: this.traffic,
      physicsWorld: this.physicsWorld,
      occluders: this.occluders,
      boxObstacles: this.boxObstacles,
      obstacles: this.obstacles,
    });
  }

  /**
   * Locks Marcus as the single playable Main Character.
   * Any secondary protagonist registration (e.g. Lucia) is ignored as playable MC
   * because Lucia now lives persistently in the world as a Story NPC.
   */
  registerProtagonist(key, rig, { displayName, spawn, accentColor }) {
    if (key === 'female' || isLuciaCharacterRig(rig) || /lucia/i.test(displayName || '')) {
      // Single Playable MC is Marcus only; Lucia is spawned by CrowdManager as a Story NPC.
      return;
    }

    const animator = new CharacterAnimator(rig.pivot, rig.clips);
    rig.pivot.position.set(spawn.x, spawn.y, spawn.z);
    rig.pivot.rotation.y = spawn.yaw;
    rig.pivot.name = 'Protagonist_Marcus';
    this.scene.add(rig.pivot);

    this.activeKey = key;
    this.characters[key] = {
      key,
      displayName: displayName || 'Marcus',
      accentColor: accentColor || '#ff9a45',
      rig,
      pivot: rig.pivot,
      animator,
      yaw: spawn.yaw,
      vel: new THREE.Vector3(),
      vy: 0,
      grounded: true,
      inWater: false,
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
    };

    this.combat.attachToCharacter(this.characters[key]);
  }

  getActive() {
    return this.characters[this.activeKey] || Object.values(this.characters)[0] || null;
  }

  getAll() {
    const active = this.getActive();
    return active ? [active] : [];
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
    const { desiredPos, lookAt } = this._computeCameraGoal(active.pivot.position, false);
    this.camPos.copy(desiredPos);
    this.camLook.copy(lookAt);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
  }

  _resetUpperBodyRig(ch) {
    if (!ch?.pivot) return;
    ch.emoting = false;
    const bm = ch.rig?.boneMap;
    if (bm && ch.pivot.userData?._restPose) {
      const upper = new Set([
        bm.spine, bm.spine1, bm.spine2, bm.neck, bm.head,
        bm.leftShoulder, bm.leftUpperArm, bm.leftLowerArm, bm.leftHand,
        bm.rightShoulder, bm.rightUpperArm, bm.rightLowerArm, bm.rightHand,
      ].filter(Boolean));
      restoreRigPose(ch.pivot, (bone) => upper.has(bone));
    }
    ch.animator?.play('idle', { fadeDuration: 0.08, timeScale: 1 });
    ch.animator?.mixer?.update(0);
    ch.pivot.updateMatrixWorld(true);
  }

  /**
   * Single-MC architecture: Marcus is locked as the sole playable protagonist.
   */
  switchCharacter() {
    return this.getActive();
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

  _triggerWaterSplash(pos, intensity = 1.0) {
    const foley = this.worldFoley || (typeof window !== 'undefined' ? window.__worldFoley : null);
    if (foley?.triggerWaterSplash) {
      foley.triggerWaterSplash(pos, intensity);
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
      } else if (p.mesh.position.y < 0.02) {
        p.mesh.position.y = 0.02;
        p.vy = Math.abs(p.vy) * 0.32;
        p.vx *= 0.65;
        p.vz *= 0.65;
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
      ch.pivot.position.y + 1.32,
      ch.pivot.position.z
    );

    const crowd = this.crowd || (typeof window !== 'undefined' ? window.__crowdManager : null);
    const npcs = crowd?.npcs || [];
    for (let i = 0; i < npcs.length; i++) {
      const npc = npcs[i];
      if (!npc?.pivot || npc.dead) continue;
      const toNpc = new THREE.Vector3().subVectors(npc.pivot.position, ch.pivot.position);
      toNpc.y = 0;
      const dist = toNpc.length();
      if (dist <= 1.28 && dist > 0.01) {
        const dirToNpc = toNpc.clone().divideScalar(dist);
        if (dirToNpc.dot(forward) > 0.32) {
          this._playFleshHitSound();
          npc.pivot.position.addScaledVector(forward, 0.55);
          if (npc.vel) npc.vel.addScaledVector(forward, 4.8);
          npc.knockbackVel = forward.clone().multiplyScalar(5.2);
          npc.staggerTimer = 1.15;
          npc.hp = (npc.hp ?? 100) - 24;
          if (npc.hp <= 0) {
            npc.dead = true;
            npc.pausedTimer = 15.0;
            npc.pivot.rotation.x = -Math.PI * 0.48;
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

      this.combat.applyDamage(5);
      this.combat.stamina = Math.max(0, this.combat.stamina - 10);
      this._emitWallImpactParticles(wallHit.point, wallHit.normal);
    }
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

    // Armed weapon aim / ready stance for slots 2-5
    if (this.combat.currentSlot > 1) {
      const aimWeight = this.combat.isAiming ? 0.96 : 0.72;
      const pitchUp = THREE.MathUtils.clamp(-this.camPitch * 0.75, -0.45, 0.55);
      if (this.combat.currentSlot === 2) {
        // Pistol aim
        this._aimBoneToward(bm.rightUpperArm, bm.rightLowerArm, this._composeDir(0.88, 0.12, 0.18 + pitchUp), aimWeight);
        this._aimBoneToward(bm.rightLowerArm, bm.rightHand, this._composeDir(0.96, -0.05, 0.12 + pitchUp), aimWeight);
      } else {
        // Two-handed shotgun / carbine / sniper stance
        this._aimBoneToward(bm.rightUpperArm, bm.rightLowerArm, this._composeDir(0.74, 0.24, -0.25 + pitchUp * 0.6), aimWeight);
        this._aimBoneToward(bm.rightLowerArm, bm.rightHand, this._composeDir(0.92, -0.28, 0.22 + pitchUp), aimWeight);
        this._aimBoneToward(bm.leftUpperArm, bm.leftLowerArm, this._composeDir(0.82, -0.28, -0.2 + pitchUp * 0.6), aimWeight);
        this._aimBoneToward(bm.leftLowerArm, bm.leftHand, this._composeDir(0.88, 0.36, 0.22 + pitchUp), aimWeight);
      }
      return;
    }

    if (!ch.grounded) {
      this._aimBoneToward(bm.leftUpperLeg, bm.leftLowerLeg, this._composeDir(0.45, -0.12, -0.88), 0.65);
      this._aimBoneToward(bm.rightUpperLeg, bm.rightLowerLeg, this._composeDir(0.22, 0.12, -0.96), 0.55);
      this._aimBoneToward(bm.leftUpperArm, bm.leftLowerArm, this._composeDir(0.32, -0.42, -0.65), 0.48);
      this._aimBoneToward(bm.rightUpperArm, bm.rightLowerArm, this._composeDir(0.28, 0.42, -0.68), 0.48);
    }
  }

  update(dt, input, vehicle) {
    const active = this.getActive();
    if (!active) return;

    this._updateParticles(dt);

    const menuLocked = this.cameraLocked || this._isMissionModalOpen();

    const driving = Boolean(
      vehicle &&
      (vehicle.state === 'driving' || vehicle.state === 'entering') &&
      vehicle.driver === active
    );

    if (menuLocked || driving) {
      this._pendingMousePunch = false;
    }

    const sprinting = !driving && (input.isDown('ShiftLeft') || input.isDown('ShiftRight')) && this.combat.stamina > 2;

    this.combat.update(dt, {
      character: active,
      driving,
      sprinting,
      menuLocked,
    });

    if (!menuLocked) {
      const { dx, dy } = input.consumeMouseDelta();
      const aimSensScale = this.combat.isAiming ? 0.52 : 1.0;
      const sens = (input.isPointerLocked ? 0.0024 : 0.0046) * aimSensScale;
      if (dx !== 0 || dy !== 0) {
        this.camYaw -= dx * sens;
        this.camPitch = THREE.MathUtils.clamp(this.camPitch + dy * sens, -0.25, 1.05);
      }

      const wheel = input.consumeWheelDelta();
      if (wheel !== 0) {
        this.targetDistance = THREE.MathUtils.clamp(
          this.targetDistance + wheel * 0.65,
          driving ? 4.8 : 2.6,
          driving ? 13.0 : 9.5
        );
      }
      const desiredDist = this.combat.isAiming ? 2.45 : this.targetDistance;
      this.camDistance = THREE.MathUtils.lerp(this.camDistance, desiredDist, Math.min(1, dt * 10));

      if (!driving) {
        const punchPressed =
          this.combat.currentSlot === 1 &&
          (this._pendingMousePunch ||
            Boolean(input.consumePress?.('Mouse0')) ||
            Boolean(input.consumePress?.('KeyV')));
        this._pendingMousePunch = false;

        if (punchPressed && !this.punchState.active) {
          this.punchState.active = true;
          this.punchState.elapsed = 0;
          this.punchState.impactChecked = false;
          this.painRecoil.active = false;
          active.emoting = false;
        }

        this._updateOnFoot(active, dt, input, sprinting);
      } else {
        active.vel.set(0, 0, 0);
        active.vy = 0;
        active.grounded = true;
        active.speed = 0;
        active.isMoving = false;
        active.emoting = false;
        if (Math.abs(dx) < 0.01 && (vehicle.speedKmh > 6 || vehicle.state === 'entering')) {
          const carForwardYaw = vehicle.getYaw() + Math.PI;
          const deltaYaw = normalizeAngle(carForwardYaw - this.camYaw);
          this.camYaw += deltaYaw * Math.min(1, dt * (vehicle.state === 'entering' ? 6.0 : 2.2));
        }
      }
    } else {
      input.consumeMouseDelta();
      input.consumeWheelDelta();
      active.vel.set(0, 0, 0);
      active.speed = 0;
      active.isMoving = false;
      active.animator.play('idle', { fadeDuration: 0.25, timeScale: 1 });
    }

    active.animator.update(dt);

    if (!driving) {
      if (this.punchState.active) {
        this.punchState.elapsed += dt;
        if (!this.punchState.impactChecked && this.punchState.elapsed >= 0.14) {
          this.punchState.impactChecked = true;
          this._executePunchImpact(active);
        }
        if (this.punchState.elapsed >= this.punchState.duration) {
          this.punchState.active = false;
        }
      }
      if (this.painRecoil.active) {
        this.painRecoil.elapsed += dt;
        if (this.painRecoil.elapsed >= this.painRecoil.duration) {
          this.painRecoil.active = false;
        }
      }
      this._applyCombatAndJumpProceduralPose(active);
    }

    if (this.cameraLocked) {
      return;
    }

    const targetPos = driving
      ? vehicle.getPosition(this._tmpVecA)
      : active.pivot.position;
    const goal = this._computeCameraGoal(targetPos, driving);
    const obstructedPos = this._resolveCameraCollision(goal.lookAt, goal.desiredPos, dt);

    const followRate = driving ? 10 : this.combat.isAiming ? 22 : 13;
    this.camPos.lerp(obstructedPos, Math.min(1, dt * followRate));
    this.camLook.lerp(goal.lookAt, Math.min(1, dt * 18));

    this.camera.position.copy(this.camPos);
    const totalShake = this.cameraShake + this.combat.recoilAmount * 0.035;
    if (totalShake > 0.001) {
      this.camera.position.x += (Math.random() - 0.5) * totalShake;
      this.camera.position.y += (Math.random() - 0.5) * totalShake;
      this.cameraShake = Math.max(0, this.cameraShake - dt * 0.82);
    }
    this.camera.lookAt(this.camLook);
  }

  _updateOnFoot(ch, dt, input, sprinting) {
    const { forward, right } = input.getMoveAxes();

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

    const walkSpeed = ch.inWater ? 2.4 : 3.2;
    const runSpeed = ch.inWater ? 4.4 : 6.8;
    const targetSpeed = hasInput ? (sprinting && !this.combat.isAiming ? runSpeed : walkSpeed) : 0;
    const targetVx = hasInput ? moveDir.x * targetSpeed : 0;
    const targetVz = hasInput ? moveDir.z * targetSpeed : 0;

    const accel = hasInput ? 11.5 : 8.5;
    ch.vel.x = THREE.MathUtils.lerp(ch.vel.x, targetVx, Math.min(1, dt * accel));
    ch.vel.z = THREE.MathUtils.lerp(ch.vel.z, targetVz, Math.min(1, dt * accel));

    ch.speed = Math.hypot(ch.vel.x, ch.vel.z);

    if (this.combat.isAiming) {
      // Face camera forward while over-the-shoulder aiming
      const aimYaw = normalizeAngle(this.camYaw + Math.PI);
      const diff = normalizeAngle(aimYaw - ch.yaw);
      ch.yaw += diff * Math.min(1, dt * 16.0);
    } else if (hasInput) {
      const targetYaw = Math.atan2(moveDir.x, moveDir.z);
      const diff = normalizeAngle(targetYaw - ch.yaw);
      ch.yaw += diff * Math.min(1, dt * 11.0);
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

    const rawGroundY = this.groundSampler(nx, nz);
    const shorelineX = WORLD.beachShoreline ?? (WORLD.boardwalkOuterX + 14.8);
    const inShallowWater = nx > shorelineX && rawGroundY < 0.25;
    let groundY = rawGroundY;
    if (inShallowWater) {
      const wadeDepth = THREE.MathUtils.clamp((nx - shorelineX) / 2.2, 0, 1) * -0.35;
      groundY = Math.max(-0.35, Math.min(rawGroundY, wadeDepth));
    }
    ch.inWater = inShallowWater;

    const spaceDown = Boolean(input.isDown?.('Space'));
    const jumpPressed = Boolean(input.consumePress?.('Space')) || (spaceDown && !ch._prevSpace);
    ch._prevSpace = spaceDown;

    if (jumpPressed && ch.grounded && this.combat.stamina > 8) {
      ch.vy = 6.2;
      ch.grounded = false;
      ch.emoting = false;
      this.combat.stamina = Math.max(0, this.combat.stamina - 8);
    }

    let nextY;
    if (!ch.grounded || ch.pivot.position.y > groundY + 0.04) {
      ch.vy -= 18.0 * dt;
      nextY = ch.pivot.position.y + ch.vy * dt;
      if (nextY <= groundY) {
        const impactVy = ch.vy;
        nextY = groundY;
        ch.vy = 0;
        if (!ch.grounded && impactVy < -1.5 && inShallowWater) {
          this._triggerWaterSplash(ch.pivot.position, Math.min(1.3, Math.abs(impactVy) / 6.0));
        }
        ch.grounded = true;
      } else {
        ch.grounded = false;
      }
    } else {
      nextY = THREE.MathUtils.lerp(ch.pivot.position.y, groundY, Math.min(1, dt * 14));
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

    ch.pivot.position.set(nx, nextY, nz);
    ch.pivot.rotation.y = ch.yaw;

    if (ch.emoting && ch.rig.clips.dance) {
      ch.animator.play('dance', { fadeDuration: 0.25, timeScale: 1 });
    } else if (!ch.grounded) {
      ch.animator.play('run', { fadeDuration: 0.16, timeScale: 0.45 });
    } else if (ch.speed > 4.2) {
      ch.animator.play('run', { fadeDuration: 0.22, timeScale: ch.speed / 6.2 });
    } else if (ch.speed > 0.28) {
      ch.animator.play('walk', { fadeDuration: 0.22, timeScale: Math.max(0.75, ch.speed / 2.8) });
    } else {
      ch.animator.play('idle', { fadeDuration: 0.26, timeScale: 1 });
    }
  }

  _computeCameraGoal(targetPos, driving) {
    const dist = driving ? Math.max(this.camDistance, 7.2) : this.camDistance;
    const height = driving ? 2.35 : (this.combat.isAiming ? 1.54 : 1.62);
    const shoulder = driving ? 0.0 : (this.combat.isAiming ? 0.62 : this.camShoulder);

    const lookAt = new THREE.Vector3(targetPos.x, targetPos.y + height * 0.92, targetPos.z);
    const rightVec = new THREE.Vector3(Math.cos(this.camYaw), 0, -Math.sin(this.camYaw));
    lookAt.addScaledVector(rightVec, shoulder);

    const pitch = this.camPitch - (this.combat.recoilPitchOffset || 0);
    const horiz = Math.cos(pitch) * dist;
    const vert = Math.sin(pitch) * dist;
    const desiredPos = new THREE.Vector3(
      lookAt.x + Math.sin(this.camYaw) * horiz,
      Math.max(0.45, lookAt.y + vert + (driving ? 0.6 : this.combat.isAiming ? 0.04 : 0.25)),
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
    const hits = this.raycaster.intersectObjects(this.occluders, false);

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
    if (typeof window !== 'undefined') {
      window.removeEventListener('mousedown', this._onMouseDown);
    }
    this.combat?.dispose();
    for (const p of this._particles) {
      this.scene.remove(p.mesh);
      if (p.disposeMat) p.mesh.material.dispose();
    }
    this._particles.length = 0;
    this._chipGeo.dispose();
    this._chipMat.dispose();
    this._dustGeo.dispose();
    this._dustMat.dispose();
    this._splashGeo.dispose();
    this._splashMat.dispose();
  }
}

function normalizeAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}
