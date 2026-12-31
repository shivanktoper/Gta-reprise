import * as THREE from 'three';
import { instantiateCarAsset, loadCarAsset } from './CarAssetLoader.js';

const MIN_BUMPER_DIST = 9.0;
const SLOW_DIST = 17.5;
const DRY_LAND_MAX_X = 48.0;

const DEFAULT_FLEET_PAINTS = [
  '#d42b3c',
  '#1982c4',
  '#f4a261',
  '#e9eef2',
  '#2a9d8f',
  '#343a40',
  '#8338ec',
  '#e76f51',
];

const REGION_PARKING_SPOTS = [
  { x: -16.5, z: -38.0, yaw: 0.0 },         // Oceanfront Strip
  { x: -62.0, z: -14.0, yaw: Math.PI / 2 }, // City Center
  { x: -96.0, z: 98.0, yaw: 0.0 },          // Highway Plaza
  { x: -168.0, z: -148.0, yaw: 0.8 },       // Mountain Trailhead
  { x: -188.0, z: 72.0, yaw: -0.4 },        // Desert Outskirts
  { x: -12.0, z: 62.0, yaw: Math.PI },      // South Boardwalk
];

/**
 * Spawns and updates all 6 real .glb car models across city streets, highways,
 * mountain trails, and desert roads with groundSampler height sampling,
 * ±56 crosswalk stopping, land-clamped Loop 3 (never drives into the ocean),
 * parked-car avoidance, and [F] hijack/enter support.
 */
export class TrafficManager {
  constructor(scene, loops = [], { obstacles = [], boxObstacles = [], groundSampler = null } = {}) {
    this.scene = scene;
    const rawLoops = loops && loops.length > 0 ? loops : this._buildDefaultMultiRegionLoops();
    this.loops = this._sanitizeLandLoops(rawLoops);
    this.obstacles = obstacles;
    this.boxObstacles = boxObstacles;
    this.groundSampler = groundSampler;

    this.group = new THREE.Group();
    this.group.name = 'ViceTrafficCars';
    this.scene.add(this.group);

    this.vehicles = [];
    this.parkedVehicles = [];
    this.carAssets = [];
    this.carUrls = [];
    this.modelsLoaded = false;
    this._elapsed = 0;
  }

  _buildDefaultMultiRegionLoops() {
    return [
      // Loop 1: City Ocean Drive
      [
        { x: -4.2, z: -135 },
        { x: -4.2, z: 135 },
        { x: 4.2, z: 135 },
        { x: 4.2, z: -135 },
      ],
      // Loop 2: Highway & City West Loop
      [
        { x: -125, z: -125 },
        { x: -48, z: -125 },
        { x: -48, z: 125 },
        { x: -125, z: 125 },
      ],
      // Loop 3: Mountain Trails & Desert Perimeter Loop (strictly on dry land)
      [
        { x: -215, z: -180 },
        { x: -145, z: -180 },
        { x: -145, z: 160 },
        { x: -215, z: 160 },
      ],
    ];
  }

  _sanitizeLandLoops(loops) {
    return loops.map((loop) =>
      loop.map((wp) => ({
        ...wp,
        x: Math.min(DRY_LAND_MAX_X, wp.x),
      }))
    );
  }

  _sampleGround(x, z) {
    if (this.groundSampler) {
      const y = this.groundSampler(x, z);
      if (Number.isFinite(y)) return Math.max(0, y);
    }
    if (x >= -205 && x <= -159 && z >= -24 && z <= 24) return 0.16;
    if (x >= -125 && x <= -99 && z >= -116 && z <= -92) return 0.44;
    if (x >= 12 && x <= 56 && z >= -264 && z <= -132) return 0.28;
    return 0.0;
  }

  _resolveBuildingAndCarCollisions(car, idx) {
    const pos = car.root.position;
    let nx = Math.min(DRY_LAND_MAX_X, pos.x);
    let nz = pos.z;
    const pad = 1.65;

    for (let i = 0; i < this.boxObstacles.length; i++) {
      const b = this.boxObstacles[i];
      if (!b) continue;
      const minX = b.minX - pad;
      const maxX = b.maxX + pad;
      const minZ = b.minZ - pad;
      const maxZ = b.maxZ + pad;
      if (nx > minX && nx < maxX && nz > minZ && nz < maxZ) {
        const dLeft = nx - minX;
        const dRight = maxX - nx;
        const dTop = nz - minZ;
        const dBot = maxZ - nz;
        const minPen = Math.min(dLeft, dRight, dTop, dBot);
        if (minPen === dLeft) nx = minX;
        else if (minPen === dRight) nx = maxX;
        else if (minPen === dTop) nz = minZ;
        else nz = maxZ;
        car.speed *= 0.65;
      }
    }

    for (let i = 0; i < this.obstacles.length; i++) {
      const o = this.obstacles[i];
      if (!o) continue;
      const minR = (o.radius || 0.7) + 1.3;
      const dx = nx - o.x;
      const dz = nz - o.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < minR * minR && d2 > 0.0001) {
        const d = Math.sqrt(d2);
        const push = (minR - d) / d;
        nx += dx * push;
        nz += dz * push;
      }
    }

    // Separate from parked cars so moving traffic never overlaps or wedges into parked fleet
    for (let p = 0; p < this.parkedVehicles.length; p++) {
      const parked = this.parkedVehicles[p];
      if (!parked?.root) continue;
      const px = nx - parked.root.position.x;
      const pz = nz - parked.root.position.z;
      const d2 = px * px + pz * pz;
      if (d2 < 17.64 && d2 > 0.001) {
        const d = Math.sqrt(d2);
        const push = 4.2 - d;
        nx += (px / d) * push;
        nz += (pz / d) * push;
      }
    }

    for (let j = idx + 1; j < this.vehicles.length; j++) {
      const other = this.vehicles[j];
      const ox = nx - other.root.position.x;
      const oz = nz - other.root.position.z;
      const d2 = ox * ox + oz * oz;
      if (d2 < 14.5 && d2 > 0.001) {
        const d = Math.sqrt(d2);
        const push = (3.8 - d) * 0.5;
        nx += (ox / d) * push;
        nz += (oz / d) * push;
        other.root.position.x -= (ox / d) * push;
        other.root.position.z -= (oz / d) * push;
      }
    }

    pos.x = Math.min(DRY_LAND_MAX_X, nx);
    pos.z = nz;
  }

  async loadModels(urls) {
    this.carUrls = Array.isArray(urls) ? urls.filter(Boolean) : [];
    const results = await Promise.allSettled(this.carUrls.map((url) => loadCarAsset(url)));
    this.carAssets = results
      .filter((r) => r.status === 'fulfilled' && r.value)
      .map((r) => r.value);
    this.modelsLoaded = this.carAssets.length > 0;
    if (this.modelsLoaded) {
      const fleetCount = Math.max(10, this.carAssets.length * 2);
      this._spawnTraffic(fleetCount);
      this._spawnParkedFleet();
    }
    return this.carAssets.length;
  }

  _buildCarMesh(index) {
    const asset = this.carAssets[index % this.carAssets.length];
    const paint = DEFAULT_FLEET_PAINTS[index % DEFAULT_FLEET_PAINTS.length];
    return instantiateCarAsset(asset, 4.4, { paintColor: paint });
  }

  _spawnTraffic(count) {
    if (!this.loops.length || !this.carAssets.length) return;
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
      const x = Math.min(DRY_LAND_MAX_X, p0.x + (p1.x - p0.x) * tOffset);
      const z = p0.z + (p1.z - p0.z) * tOffset;
      const yaw = Math.atan2(p1.x - p0.x, p1.z - p0.z);

      const built = this._buildCarMesh(i);
      built.root.position.set(x, this._sampleGround(x, z), z);
      built.root.rotation.y = yaw;
      this.group.add(built.root);

      this.vehicles.push({
        ...built,
        loop,
        wpIndex: nextWp,
        yaw,
        cruiseSpeed: 12.2 + (i % 4) * 1.3,
        speed: 9.5,
        prevSpeed: 9.5,
        waitTime: 0,
        creepTimer: 0,
        bouncePhase: i * 1.37,
        isTraffic: true,
      });
    }
  }

  _spawnParkedFleet() {
    if (!this.carAssets.length) return;
    for (let i = 0; i < REGION_PARKING_SPOTS.length; i++) {
      const spot = REGION_PARKING_SPOTS[i];
      const built = this._buildCarMesh(i + 1);
      built.root.position.set(spot.x, this._sampleGround(spot.x, spot.z), spot.z);
      built.root.rotation.y = spot.yaw;
      for (const hm of built.headlightMats) hm.emissiveIntensity = 0.25;
      for (const tm of built.taillightMats) tm.emissiveIntensity = 0.4;
      this.group.add(built.root);

      this.parkedVehicles.push({
        ...built,
        yaw: spot.yaw,
        speed: 0,
        isTraffic: false,
      });
    }
  }

  findNearestHijackable(pos, maxDist = 4.6) {
    if (!pos) return null;
    let best = null;
    let bestD2 = maxDist * maxDist;

    const scan = (list) => {
      for (let i = 0; i < list.length; i++) {
        const car = list[i];
        if (!car?.root?.visible) continue;
        const cp = car.root.position;
        const dx = cp.x - pos.x;
        const dz = cp.z - pos.z;
        const dy = Math.abs(cp.y - pos.y);
        const d2 = dx * dx + dz * dz;
        if (dy < 3.2 && d2 < bestD2) {
          bestD2 = d2;
          best = car;
        }
      }
    };
    scan(this.parkedVehicles);
    scan(this.vehicles);
    return best;
  }

  consumeVehicleForHijack(car) {
    if (!car) return null;
    const info = {
      url: car.url,
      position: car.root.position.clone(),
      yaw: car.yaw ?? car.root.rotation.y,
    };
    this.group.remove(car.root);
    car.dispose?.();
    this.vehicles = this.vehicles.filter((v) => v !== car);
    this.parkedVehicles = this.parkedVehicles.filter((v) => v !== car);
    return info;
  }

  update(
    dt,
    {
      crosswalkGreen = false,
      playerCarPos = null,
      playerPos = null,
      obstacles = null,
      boxObstacles = null,
      groundSampler = null,
    } = {}
  ) {
    if (obstacles) this.obstacles = obstacles;
    if (boxObstacles) this.boxObstacles = boxObstacles;
    if (groundSampler) this.groundSampler = groundSampler;

    const safeDt = Math.min(Math.max(dt || 0.016, 0.001), 0.05);
    this._elapsed += safeDt;

    for (let i = 0; i < this.vehicles.length; i++) {
      const car = this.vehicles[i];
      const target = car.loop[car.wpIndex];
      const dx = target.x - car.root.position.x;
      const dz = target.z - car.root.position.z;
      const dist = Math.hypot(dx, dz);

      if (dist < 4.5) {
        car.wpIndex = (car.wpIndex + 1) % car.loop.length;
      }

      let desiredYaw = Math.atan2(dx, dz);

      // Gentle lateral steer bias around parked vehicles directly ahead
      const lookX = Math.sin(car.yaw);
      const lookZ = Math.cos(car.yaw);
      for (let p = 0; p < this.parkedVehicles.length; p++) {
        const pk = this.parkedVehicles[p];
        if (!pk?.root) continue;
        const ox = pk.root.position.x - car.root.position.x;
        const oz = pk.root.position.z - car.root.position.z;
        const fwdDot = ox * lookX + oz * lookZ;
        if (fwdDot > 0.5 && fwdDot < 15.0) {
          const sideOffset = ox * lookZ - oz * lookX;
          if (Math.abs(sideOffset) < 3.8) {
            desiredYaw += (sideOffset >= 0 ? -0.45 : 0.45);
          }
        }
      }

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

      // Crosswalks at z = -56, 0, +56
      if (crosswalkGreen && playerPos && Math.abs(car.root.position.x) < 9.5 && Math.abs(playerPos.x) < 13.0) {
        for (const cz of [-56, 0, 56]) {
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
      for (let j = 0; j < this.parkedVehicles.length; j++) {
        checkObstacle(this.parkedVehicles[j].root.position, MIN_BUMPER_DIST * 0.85, SLOW_DIST * 0.85, 0, true, null, -1);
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

      car.prevSpeed = car.speed;
      const accelRate = emergencyStop ? 15.0 : targetSpeed < car.speed ? 7.2 : 3.6;
      car.speed = THREE.MathUtils.lerp(car.speed, targetSpeed, 1 - Math.exp(-accelRate * safeDt));
      if (emergencyStop && car.speed < 0.8) car.speed = 0;

      car.root.position.x += fwdX * car.speed * safeDt;
      car.root.position.z += fwdZ * car.speed * safeDt;
      this._resolveBuildingAndCarCollisions(car, i);

      const targetY = this._sampleGround(car.root.position.x, car.root.position.z);
      car.root.position.y = THREE.MathUtils.lerp(car.root.position.y, targetY, Math.min(1, safeDt * 18));
      car.root.rotation.y = car.yaw;

      const isBraking = car.speed < car.prevSpeed - 0.04 || targetSpeed < 1.0;
      if (car.bodyBounceGroup) {
        const bounce = Math.sin(this._elapsed * 7.5 + car.bouncePhase) * Math.min(0.025, car.speed * 0.0018);
        car.bodyBounceGroup.position.y = bounce;
        car.bodyBounceGroup.rotation.x = THREE.MathUtils.lerp(
          car.bodyBounceGroup.rotation.x,
          isBraking ? 0.022 : -0.008 * Math.min(1, car.speed / 12),
          Math.min(1, safeDt * 8)
        );
      }

      if (car.taillightMats) {
        for (const tm of car.taillightMats) {
          tm.emissiveIntensity = isBraking ? 6.5 : 1.4;
        }
      }
      if (car.headlightMats) {
        for (const hm of car.headlightMats) {
          hm.emissiveIntensity = 3.2;
        }
      }

      const spin = (car.speed * safeDt) / 0.34;
      for (const w of car.wheels) {
        w.rotation.x += spin;
      }
    }
  }

  dispose() {
    for (const v of this.vehicles) v.dispose?.();
    for (const p of this.parkedVehicles) p.dispose?.();
    this.vehicles = [];
    this.parkedVehicles = [];
    this.scene.remove(this.group);
  }
}
