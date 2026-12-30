import * as THREE from 'three';

const CAR_PALETTES = [
  { body: '#ff4e7a', style: 'convertible' },
  { body: '#28d8f0', style: 'coupe' },
  { body: '#f7b731', style: 'coupe' },
  { body: '#ece8f2', style: 'sedan' },
  { body: '#7c5cff', style: 'convertible' },
  { body: '#2ecc71', style: 'sedan' },
  { body: '#ff7b3b', style: 'coupe' },
  { body: '#222834', style: 'sedan' },
];

/**
 * Spawns and updates 8 autonomous lane-following AI traffic cars across Ocean Drive,
 * Downtown Vice Plaza, and the Vice Harbor connector avenues.
 */
export class TrafficManager {
  constructor(scene, loops = []) {
    this.scene = scene;
    this.loops = loops;
    this.group = new THREE.Group();
    this.group.name = 'ViceTrafficCars';
    this.scene.add(this.group);

    this.vehicles = [];
    this._sharedGeos = this._createSharedGeometries();
    this._sharedMats = this._createSharedMaterials();

    this._spawnTraffic(8);
  }

  _createSharedGeometries() {
    return {
      chassis: new THREE.BoxGeometry(1.96, 0.56, 4.35),
      cabin: new THREE.BoxGeometry(1.66, 0.52, 2.05),
      glass: new THREE.BoxGeometry(1.7, 0.44, 1.88),
      wheel: new THREE.CylinderGeometry(0.34, 0.34, 0.24, 12),
      headlight: new THREE.BoxGeometry(0.36, 0.14, 0.08),
      taillight: new THREE.BoxGeometry(0.42, 0.14, 0.08),
    };
  }

  _createSharedMaterials() {
    return {
      glass: new THREE.MeshPhysicalMaterial({
        color: '#111926',
        roughness: 0.08,
        metalness: 0.25,
        clearcoat: 1.0,
      }),
      tire: new THREE.MeshStandardMaterial({ color: '#181a20', roughness: 0.85 }),
      headlight: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.0, 1.9, 1.5) }),
      taillight: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.1, 0.25, 0.25) }),
      interior: new THREE.MeshStandardMaterial({ color: '#332b28', roughness: 0.8 }),
    };
  }

  _buildCarMesh(palette) {
    const root = new THREE.Group();
    const paintMat = new THREE.MeshPhysicalMaterial({
      color: palette.body,
      roughness: 0.22,
      metalness: 0.35,
      clearcoat: 0.9,
      clearcoatRoughness: 0.08,
    });

    const chassis = new THREE.Mesh(this._sharedGeos.chassis, paintMat);
    chassis.position.y = 0.52;
    chassis.castShadow = true;
    chassis.receiveShadow = true;
    root.add(chassis);

    if (palette.style !== 'convertible') {
      const cabin = new THREE.Mesh(this._sharedGeos.cabin, paintMat);
      cabin.position.set(0, 1.02, -0.18);
      cabin.castShadow = true;
      root.add(cabin);

      const glass = new THREE.Mesh(this._sharedGeos.glass, this._sharedMats.glass);
      glass.position.set(0, 1.02, -0.18);
      root.add(glass);
    } else {
      const ws = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.38, 0.12), this._sharedMats.glass);
      ws.position.set(0, 0.95, 0.72);
      ws.rotation.x = -0.52;
      root.add(ws);

      const seats = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.32, 1.3), this._sharedMats.interior);
      seats.position.set(0, 0.84, -0.2);
      root.add(seats);
    }

    for (const lx of [-0.66, 0.66]) {
      const hl = new THREE.Mesh(this._sharedGeos.headlight, this._sharedMats.headlight);
      hl.position.set(lx, 0.56, 2.18);
      root.add(hl);

      const tl = new THREE.Mesh(this._sharedGeos.taillight, this._sharedMats.taillight);
      tl.position.set(lx, 0.6, -2.18);
      root.add(tl);
    }

    const wheels = [];
    const wheelPos = [
      [-0.95, 0.34, 1.34],
      [0.95, 0.34, 1.34],
      [-0.95, 0.34, -1.34],
      [0.95, 0.34, -1.34],
    ];
    for (const [wx, wy, wz] of wheelPos) {
      const w = new THREE.Mesh(this._sharedGeos.wheel, this._sharedMats.tire);
      w.rotation.z = Math.PI / 2;
      w.position.set(wx, wy, wz);
      w.castShadow = true;
      root.add(w);
      wheels.push(w);
    }

    return { root, wheels, paintMat };
  }

  _spawnTraffic(count) {
    if (!this.loops.length) return;
    for (let i = 0; i < count; i++) {
      const loopIdx = i % this.loops.length;
      const loop = this.loops[loopIdx];
      const wpIdx = (i * 2) % loop.length;
      const nextWp = (wpIdx + 1) % loop.length;
      const tOffset = ((i * 0.31) % 0.8) + 0.1;

      const p0 = loop[wpIdx];
      const p1 = loop[nextWp];
      const x = p0.x + (p1.x - p0.x) * tOffset;
      const z = p0.z + (p1.z - p0.z) * tOffset;
      const yaw = Math.atan2(p1.x - p0.x, p1.z - p0.z);

      const palette = CAR_PALETTES[i % CAR_PALETTES.length];
      const { root, wheels, paintMat } = this._buildCarMesh(palette);
      root.position.set(x, 0, z);
      root.rotation.y = yaw;
      this.group.add(root);

      this.vehicles.push({
        root,
        wheels,
        paintMat,
        loop,
        wpIndex: nextWp,
        yaw,
        cruiseSpeed: 10.5 + (i % 3) * 2.2,
        speed: 8.0,
      });
    }
  }

  update(dt, { crosswalkGreen = false, playerCarPos = null, playerPos = null } = {}) {
    for (let i = 0; i < this.vehicles.length; i++) {
      const car = this.vehicles[i];
      const target = car.loop[car.wpIndex];
      const dx = target.x - car.root.position.x;
      const dz = target.z - car.root.position.z;
      const dist = Math.hypot(dx, dz);

      if (dist < 4.0) {
        car.wpIndex = (car.wpIndex + 1) % car.loop.length;
      }

      const desiredYaw = Math.atan2(dx, dz);
      let diff = desiredYaw - car.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      car.yaw += diff * Math.min(1, dt * 4.5);

      const fwdX = Math.sin(car.yaw);
      const fwdZ = Math.cos(car.yaw);

      let targetSpeed = car.cruiseSpeed;

      if (crosswalkGreen && Math.abs(car.root.position.x) < 9.5) {
        for (const cz of [-68, 0, 68]) {
          const toCross = (cz - car.root.position.z) * fwdZ;
          if (toCross > 3.5 && toCross < 11.5) {
            targetSpeed = 0;
          }
        }
      }

      const checkObstacle = (obsPos, safeDist) => {
        if (!obsPos) return;
        const ox = obsPos.x - car.root.position.x;
        const oz = obsPos.z - car.root.position.z;
        const fwdDot = ox * fwdX + oz * fwdZ;
        const sideDist = Math.abs(ox * fwdZ - oz * fwdX);
        if (fwdDot > 0 && fwdDot < safeDist && sideDist < 3.0) {
          targetSpeed = 0;
        }
      };

      checkObstacle(playerCarPos, 10.5);
      checkObstacle(playerPos, 7.5);

      for (let j = 0; j < this.vehicles.length; j++) {
        if (i === j) continue;
        checkObstacle(this.vehicles[j].root.position, 10.0);
      }

      car.speed = THREE.MathUtils.lerp(car.speed, targetSpeed, Math.min(1, dt * (targetSpeed === 0 ? 5.5 : 2.5)));

      car.root.position.x += fwdX * car.speed * dt;
      car.root.position.z += fwdZ * car.speed * dt;
      car.root.rotation.y = car.yaw;

      const spin = (car.speed * dt) / 0.34;
      for (const w of car.wheels) {
        w.rotation.x += spin;
      }
    }
  }

  dispose() {
    for (const g of Object.values(this._sharedGeos)) g.dispose();
    for (const m of Object.values(this._sharedMats)) m.dispose();
    for (const v of this.vehicles) v.paintMat.dispose();
    this.scene.remove(this.group);
  }
}