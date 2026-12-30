// src/vehicles/TrafficManager.js
import * as THREE from 'three';
import { instantiateCarAsset, loadCarAsset } from './CarAssetLoader.js';

const MIN_BUMPER_DIST = 9.0;
const SLOW_DIST = 17.5;

/**
 * Spawns and updates lane-following traffic from textured GLB vehicle assets.
 */
export class TrafficManager {
  constructor(scene, loops = []) {
    this.scene = scene;
    this.loops = loops;
    this.group = new THREE.Group();
    this.group.name = 'ViceTrafficCars';
    this.scene.add(this.group);

    this.vehicles = [];
    this.carAssets = [];
    this.modelsLoaded = false;
  }

  async loadModels(urls) {
    this.carAssets = await Promise.all(urls.map((url) => loadCarAsset(url)));
    this.modelsLoaded = this.carAssets.length > 0;
    this._spawnTraffic(8);
    return this.carAssets.length;
  }

  _buildCarMesh(index) {
    return instantiateCarAsset(this.carAssets[index % this.carAssets.length], 4.4);
  }

  _spawnTraffic(count) {
    if (!this.loops.length) return;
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
      const x = p0.x + (p1.x - p0.x) * tOffset;
      const z = p0.z + (p1.z - p0.z) * tOffset;
      const yaw = Math.atan2(p1.x - p0.x, p1.z - p0.z);

      const { root, wheels } = this._buildCarMesh(i);
      root.position.set(x, 0, z);
      root.rotation.y = yaw;
      this.group.add(root);

      this.vehicles.push({
        root,
        wheels,
        loop,
        wpIndex: nextWp,
        yaw,
        cruiseSpeed: 11.6 + (i % 3) * 1.1,
        speed: 9.5,
        waitTime: 0,
        creepTimer: 0,
      });
    }
  }

  update(dt, { crosswalkGreen = false, playerCarPos = null, playerPos = null } = {}) {
    const safeDt = Math.min(Math.max(dt || 0.016, 0.001), 0.05);

    for (let i = 0; i < this.vehicles.length; i++) {
      const car = this.vehicles[i];
      const target = car.loop[car.wpIndex];
      const dx = target.x - car.root.position.x;
      const dz = target.z - car.root.position.z;
      const dist = Math.hypot(dx, dz);

      if (dist < 4.5) {
        car.wpIndex = (car.wpIndex + 1) % car.loop.length;
      }

      const desiredYaw = Math.atan2(dx, dz);
      let diff = desiredYaw - car.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      car.yaw += diff * Math.min(1, safeDt * 5.2);

      const fwdX = Math.sin(car.yaw);
      const fwdZ = Math.cos(car.yaw);

      let targetSpeed = car.cruiseSpeed;
      let emergencyStop = false;
      let blockedByPlayer = false;

      if (car.creepTimer > 0) {
        car.creepTimer = Math.max(0, car.creepTimer - safeDt);
      }

      // Yield cleanly at crosswalks only when player is actively crossing nearby
      if (crosswalkGreen && playerPos && Math.abs(car.root.position.x) < 9.5 && Math.abs(playerPos.x) < 13.0) {
        for (const cz of [-68, 0, 68]) {
          if (Math.abs(playerPos.z - cz) > 6.5) continue;
          const toCross = (cz - car.root.position.z) * fwdZ;
          if (toCross > 3.5 && toCross < 12.0) {
            targetSpeed = 0;
            blockedByPlayer = true;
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

          // Crossing intersection priority: lower-index or faster-moving car clears first,
          // and deadlock-recovery creep prevents multi-way stalls.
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

      if (car.speed < 0.85 && targetSpeed < 1.0 && !blockedByPlayer) {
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

      const accelRate = emergencyStop ? 15.0 : targetSpeed < car.speed ? 7.2 : 3.6;
      car.speed = THREE.MathUtils.lerp(car.speed, targetSpeed, 1 - Math.exp(-accelRate * safeDt));
      if (emergencyStop && car.speed < 0.8) car.speed = 0;

      car.root.position.x += fwdX * car.speed * safeDt;
      car.root.position.z += fwdZ * car.speed * safeDt;
      car.root.rotation.y = car.yaw;

      const spin = (car.speed * safeDt) / 0.34;
      for (const w of car.wheels) {
        w.rotation.x += spin;
      }
    }
  }

  dispose() {
    this.scene.remove(this.group);
  }
}
