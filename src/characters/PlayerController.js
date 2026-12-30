import * as THREE from 'three';
import { WORLD } from '../world/WorldLayout.js';
import { CharacterAnimator } from './AutoRigLoader.js';

/**
 * Computes walkable ground height at (x, z) across road, curbs, sidewalks, boardwalk, and beach.
 */
export function sampleGroundHeight(x, z) {
  void z;
  if (x >= WORLD.boardwalkInnerX && x <= WORLD.boardwalkOuterX) {
    return WORLD.boardwalkY;
  }
  if (x > WORLD.boardwalkOuterX) {
    const t = Math.min(1, (x - WORLD.boardwalkOuterX) / 52);
    return 0.22 * (1 - t) - 0.55 * t;
  }
  if (Math.abs(x) >= WORLD.roadHalfWidth) {
    return WORLD.curbHeight;
  }
  return 0.0;
}

/**
 * Multi-character GTA-style controller managing two independently rigged protagonists
 * with real-time Tab camera swoop switching, inertia-driven locomotion, sprinting,
 * over-the-shoulder orbit camera, and spring-arm collision raycasting.
 */
export class PlayerController {
  constructor(scene, camera, { occluders = [], obstacles = [] } = {}) {
    this.scene = scene;
    this.camera = camera;
    this.occluders = occluders;
    this.obstacles = obstacles;

    this.characters = {}; // { male, female }
    this.activeKey = 'male';

    // Third-person over-the-shoulder camera state
    this.camYaw = Math.PI; // Start looking north down Ocean Drive behind male protagonist
    this.camPitch = 0.18;
    this.camDistance = 5.0;
    this.targetDistance = 5.0;
    this.smoothCamDistance = 5.0;
    this.camShoulder = 0.38; // Subtle right over-the-shoulder offset framing the strip & supercar
    this.camPos = new THREE.Vector3();
    this.camLook = new THREE.Vector3();
    this.camTargetLook = new THREE.Vector3();

    // Cinematic Tab switch swoop state
    this.switchAnim = {
      active: false,
      elapsed: 0,
      duration: 0.72,
      fromPos: new THREE.Vector3(),
      fromLook: new THREE.Vector3(),
      toPos: new THREE.Vector3(),
      toLook: new THREE.Vector3(),
    };

    // Raycaster for wall collision prevention
    this.raycaster = new THREE.Raycaster();
    this._tmpVecA = new THREE.Vector3();
    this._tmpVecB = new THREE.Vector3();
    this._tmpVecC = new THREE.Vector3();
    this.onCharacterSwitch = null;
  }

  registerProtagonist(key, rig, { displayName, spawn, accentColor }) {
    const animator = new CharacterAnimator(rig.pivot, rig.clips);
    rig.pivot.position.set(spawn.x, spawn.y, spawn.z);
    rig.pivot.rotation.y = spawn.yaw;
    rig.pivot.name = `Protagonist_${key}`;
    this.scene.add(rig.pivot);

    this.characters[key] = {
      key,
      displayName,
      accentColor,
      rig,
      pivot: rig.pivot,
      animator,
      yaw: spawn.yaw,
      vel: new THREE.Vector3(),
      speed: 0,
      health: 100,
      inVehicle: false,
      emoting: false,
    };
  }

  getActive() {
    return this.characters[this.activeKey];
  }

  getAll() {
    return Object.values(this.characters);
  }

  /**
   * Snaps camera immediately behind active character on initial load.
   */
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

  /**
   * Smoothly switches active protagonist (Tab key) with a GTA-style overhead camera swoop.
   */
  switchCharacter() {
    const keys = Object.keys(this.characters);
    if (keys.length < 2) return null;

    const current = this.getActive();
    if (current && current.inVehicle) {
      // Cannot switch while actively inside a driving car without leaving state clean
      return current;
    }

    const nextKey = keys[(keys.indexOf(this.activeKey) + 1) % keys.length];
    const next = this.characters[nextKey];
    if (!next) return current;

    // Begin smooth aerial swoop transition
    this.switchAnim.fromPos.copy(this.camera.position);
    this.switchAnim.fromLook.copy(this.camLook);
    this.camYaw = next.yaw + Math.PI;
    const goal = this._computeCameraGoal(next.pivot.position, false);
    this.switchAnim.toPos.copy(goal.desiredPos);
    this.switchAnim.toLook.copy(goal.lookAt);
    this.switchAnim.elapsed = 0;
    this.switchAnim.active = true;

    this.activeKey = nextKey;
    if (this.onCharacterSwitch) this.onCharacterSwitch(next);
    return next;
  }

  update(dt, input, vehicle) {
    const active = this.getActive();
    if (!active) return;

    const driving = vehicle && vehicle.state === 'driving' && vehicle.driver === active;

    // Orbit camera input (mouse drag or pointer lock)
    const { dx, dy } = input.consumeMouseDelta();
    const sens = input.isPointerLocked ? 0.0024 : 0.0046;
    if (dx !== 0 || dy !== 0) {
      this.camYaw -= dx * sens;
      this.camPitch = THREE.MathUtils.clamp(this.camPitch + dy * sens, -0.18, 1.05);
    }

    // Zoom with scroll wheel
    const wheel = input.consumeWheelDelta();
    if (wheel !== 0) {
      this.targetDistance = THREE.MathUtils.clamp(
        this.targetDistance + wheel * 0.65,
        driving ? 4.8 : 2.8,
        driving ? 13.0 : 9.5
      );
    }
    this.camDistance = THREE.MathUtils.lerp(this.camDistance, this.targetDistance, Math.min(1, dt * 8));

    // Update active protagonist on foot
    if (!driving) {
      this._updateOnFoot(active, dt, input);
    } else {
      active.vel.set(0, 0, 0);
      active.speed = 0;
      active.emoting = false;
      // Gently align camera behind moving vehicle when player isn't actively orbiting
      if (Math.abs(dx) < 0.01 && vehicle.speedKmh > 6) {
        const carForwardYaw = vehicle.getYaw() + Math.PI;
        const deltaYaw = normalizeAngle(carForwardYaw - this.camYaw);
        this.camYaw += deltaYaw * Math.min(1, dt * 2.2);
      }
    }

    // Keep idle animations running on inactive protagonist so world feels alive
    for (const ch of Object.values(this.characters)) {
      if (ch !== active) {
        ch.vel.multiplyScalar(Math.max(0, 1 - dt * 6));
        ch.speed = ch.vel.length();
        ch.animator.play(ch.emoting ? 'dance' : 'idle', { fadeDuration: 0.25, timeScale: 1 });
      }
      ch.animator.update(dt);
    }

    // Update camera (either Tab swoop arc or spring-arm over-the-shoulder/chase cam)
    if (this.switchAnim.active) {
      this.switchAnim.elapsed += dt;
      const t = Math.min(1, this.switchAnim.elapsed / this.switchAnim.duration);
      const ease = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

      // Subtle GTA-style upward swoop arc during mid-transition
      const arcHeight = Math.sin(t * Math.PI) * 9.0;
      this.camPos.lerpVectors(this.switchAnim.fromPos, this.switchAnim.toPos, ease);
      this.camPos.y += arcHeight;
      this.camLook.lerpVectors(this.switchAnim.fromLook, this.switchAnim.toLook, ease);

      this.camera.position.copy(this.camPos);
      this.camera.lookAt(this.camLook);

      if (t >= 1) {
        this.switchAnim.active = false;
      }
    } else {
      const targetPos = driving
        ? vehicle.getPosition(this._tmpVecA)
        : active.pivot.position;
      const goal = this._computeCameraGoal(targetPos, driving);
      const obstructedPos = this._resolveCameraCollision(goal.lookAt, goal.desiredPos, dt);

      const followRate = driving ? 10 : 12;
      this.camPos.lerp(obstructedPos, Math.min(1, dt * followRate));
      this.camLook.lerp(goal.lookAt, Math.min(1, dt * 16));

      this.camera.position.copy(this.camPos);
      this.camera.lookAt(this.camLook);
    }
  }

  _updateOnFoot(ch, dt, input) {
    const { forward, right } = input.getMoveAxes();
    const sprinting = input.isDown('ShiftLeft') || input.isDown('ShiftRight');

    // Bonus dance/emote toggle with E key
    if (input.consumePress('KeyE')) {
      ch.emoting = !ch.emoting;
    }

    // Camera-relative ground movement basis
    const camForward = this._tmpVecA.set(-Math.sin(this.camYaw), 0, -Math.cos(this.camYaw));
    const camRight = this._tmpVecB.set(Math.cos(this.camYaw), 0, -Math.sin(this.camYaw));

    const moveDir = this._tmpVecC.set(0, 0, 0);
    moveDir.addScaledVector(camForward, forward);
    moveDir.addScaledVector(camRight, right);

    const hasInput = moveDir.lengthSq() > 0.001;
    if (hasInput) {
      ch.emoting = false;
      moveDir.normalize();
    }

    const walkSpeed = 3.2;
    const runSpeed = 6.8;
    const targetSpeed = hasInput ? (sprinting ? runSpeed : walkSpeed) : 0;
    const targetVx = hasInput ? moveDir.x * targetSpeed : 0;
    const targetVz = hasInput ? moveDir.z * targetSpeed : 0;

    // Smooth acceleration / deceleration inertia
    const accel = hasInput ? 11.5 : 8.5;
    ch.vel.x = THREE.MathUtils.lerp(ch.vel.x, targetVx, Math.min(1, dt * accel));
    ch.vel.z = THREE.MathUtils.lerp(ch.vel.z, targetVz, Math.min(1, dt * accel));

    ch.speed = Math.hypot(ch.vel.x, ch.vel.z);

    // Smooth turn-rate limiting toward movement direction
    if (hasInput) {
      const targetYaw = Math.atan2(moveDir.x, moveDir.z);
      const diff = normalizeAngle(targetYaw - ch.yaw);
      ch.yaw += diff * Math.min(1, dt * 11.0);
    }

    // Advance position & clamp to playable block bounds + avoid solid poles/trunks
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

    nx = THREE.MathUtils.clamp(nx, WORLD.bounds.minX, WORLD.bounds.maxX);
    nz = THREE.MathUtils.clamp(nz, WORLD.bounds.minZ, WORLD.bounds.maxZ);

    const groundY = sampleGroundHeight(nx, nz);
    const nextY = THREE.MathUtils.lerp(ch.pivot.position.y, groundY, Math.min(1, dt * 14));

    ch.pivot.position.set(nx, nextY, nz);
    ch.pivot.rotation.y = ch.yaw;

    // Velocity-driven AnimationMixer crossfade state machine
    if (ch.emoting && ch.rig.clips.dance) {
      ch.animator.play('dance', { fadeDuration: 0.25, timeScale: 1 });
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
    const height = driving ? 2.35 : 1.62;
    const shoulder = driving ? 0.0 : this.camShoulder;

    const lookAt = new THREE.Vector3(targetPos.x, targetPos.y + height * 0.92, targetPos.z);
    // Offset slightly toward right shoulder so protagonist sits cleanly on the left-third (GTA 6 framing)
    const rightVec = new THREE.Vector3(Math.cos(this.camYaw), 0, -Math.sin(this.camYaw));
    lookAt.addScaledVector(rightVec, shoulder);

    const horiz = Math.cos(this.camPitch) * dist;
    const vert = Math.sin(this.camPitch) * dist;
    const desiredPos = new THREE.Vector3(
      lookAt.x + Math.sin(this.camYaw) * horiz,
      Math.max(0.45, lookAt.y + vert + (driving ? 0.6 : 0.25)),
      lookAt.z + Math.cos(this.camYaw) * horiz
    );

    return { lookAt, desiredPos };
  }

  /**
   * Spring-arm raycast against building facades so the camera never clips through walls.
   */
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
      allowedDist = Math.max(1.2, hits[0].distance - 0.35);
    }

    // Pull in briskly on obstruction, ease back out smoothly to avoid popping
    const speed = allowedDist < this.smoothCamDistance ? 20 : 6;
    this.smoothCamDistance = THREE.MathUtils.lerp(
      this.smoothCamDistance,
      allowedDist,
      Math.min(1, dt * speed)
    );

    return this._tmpVecC.copy(origin).addScaledVector(dir, this.smoothCamDistance);
  }
}

function normalizeAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}
