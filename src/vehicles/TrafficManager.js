import * as THREE from 'three';

const CAR_PALETTES = [
  { body: '#d9385a', style: 'convertible' },
  { body: '#1bb8d4', style: 'coupe' },
  { body: '#d99818', style: 'coupe' },
  { body: '#e6e2ec', style: 'sedan' },
  { body: '#694de0', style: 'convertible' },
  { body: '#27ae60', style: 'sedan' },
  { body: '#d96432', style: 'coupe' },
  { body: '#1f2530', style: 'sedan' },
];

const MIN_BUMPER_DIST = 13.0; // Minimum center-to-center spacing (~8.5m clear gap)
const SLOW_DIST = 21.0;

/**
 * Spawns and updates 8 autonomous lane-following AI traffic cars with sculpted sports/sedan
 * profiles, shared GPU materials for 60 FPS, and progressive following-distance spacing.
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

  _createSculptedBodyGeo(style) {
    // Side silhouette in XY plane (X = forward +Z after rotation, Y = height), extruded across width
    const s = new THREE.Shape();
    s.moveTo(-2.15, 0.24);
    s.lineTo(-2.12, 0.66); // rear fascia
    if (style === 'coupe') {
      s.lineTo(-1.82, 0.78);
      s.lineTo(-1.12, 1.24); // fastback slope
      s.lineTo(0.22, 1.26);  // roof
      s.lineTo(0.94, 0.80);  // raked windshield
    } else if (style === 'sedan') {
      s.lineTo(-1.85, 0.78);
      s.lineTo(-1.25, 1.28);
      s.lineTo(0.32, 1.28);
      s.lineTo(0.96, 0.80);
    } else {
      // convertible open deck + low windshield cowl
      s.lineTo(-1.68, 0.76);
      s.lineTo(-0.72, 0.74);
      s.lineTo(0.65, 0.74);
      s.lineTo(0.94, 0.82);
    }
    s.lineTo(1.98, 0.68); // sculpted sports hood
    s.lineTo(2.18, 0.44); // front splitter nose
    s.lineTo(2.15, 0.22);
    s.lineTo(-2.15, 0.24);
    s.closePath();

    const width = 1.82;
    const geo = new THREE.ExtrudeGeometry(s, {
      depth: width,
      bevelEnabled: true,
      bevelThickness: 0.08,
      bevelSize: 0.06,
      bevelSegments: 2,
      curveSegments: 6,
    });
    // Center lateral depth on X, orient nose toward +Z
    geo.translate(0, 0, -width * 0.5);
    geo.rotateY(-Math.PI / 2);
    geo.computeVertexNormals();
    return geo;
  }

  _createSharedGeometries() {
    return {
      bodyCoupe: this._createSculptedBodyGeo('coupe'),
      bodySedan: this._createSculptedBodyGeo('sedan'),
      bodyConvertible: this._createSculptedBodyGeo('convertible'),
      windshield: new THREE.BoxGeometry(1.62, 0.36, 0.1),
      cabinGlassCoupe: new THREE.BoxGeometry(1.68, 0.38, 1.65),
      cabinGlassSedan: new THREE.BoxGeometry(1.68, 0.4, 1.88),
      interior: new THREE.BoxGeometry(1.5, 0.26, 1.28),
      grille: new THREE.BoxGeometry(1.42, 0.2, 0.08),
      diffuser: new THREE.BoxGeometry(1.64, 0.16, 0.12),
      wheel: new THREE.CylinderGeometry(0.34, 0.34, 0.24, 14),
      rim: new THREE.CylinderGeometry(0.22, 0.22, 0.255, 10),
      headlight: new THREE.BoxGeometry(0.36, 0.11, 0.08),
      taillight: new THREE.BoxGeometry(1.58, 0.09, 0.08),
    };
  }

  _createSharedMaterials() {
    // Shared paint materials across all traffic vehicles to minimize shader compilations
    const paints = {};
    for (const p of CAR_PALETTES) {
      paints[p.body] = new THREE.MeshPhysicalMaterial({
        color: p.body,
        roughness: 0.22,
        metalness: 0.42,
        clearcoat: 0.92,
        clearcoatRoughness: 0.07,
        envMapIntensity: 1.45,
      });
    }

    return {
      paints,
      glass: new THREE.MeshPhysicalMaterial({
        color: '#0e1622',
        roughness: 0.06,
        metalness: 0.25,
        clearcoat: 1.0,
        envMapIntensity: 1.8,
      }),
      tire: new THREE.MeshStandardMaterial({ color: '#16181e', roughness: 0.86 }),
      alloy: new THREE.MeshStandardMaterial({ color: '#b8bec8', roughness: 0.28, metalness: 0.9 }),
      trimDark: new THREE.MeshStandardMaterial({ color: '#1a1d24', roughness: 0.55, metalness: 0.45 }),
      headlight: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.9, 1.85, 1.55) }),
      taillight: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.0, 0.22, 0.26) }),
      interior: new THREE.MeshStandardMaterial({ color: '#2e2522', roughness: 0.82 }),
    };
  }

  _buildCarMesh(palette) {
    const root = new THREE.Group();
    const paintMat = this._sharedMats.paints[palette.body];

    const bodyGeo =
      palette.style === 'coupe'
        ? this._sharedGeos.bodyCoupe
        : palette.style === 'sedan'
          ? this._sharedGeos.bodySedan
          : this._sharedGeos.bodyConvertible;

    const body = new THREE.Mesh(bodyGeo, paintMat);
    body.castShadow = true;
    body.receiveShadow = true;
    root.add(body);

    if (palette.style === 'convertible') {
      const ws = new THREE.Mesh(this._sharedGeos.windshield, this._sharedMats.glass);
      ws.position.set(0, 0.96, 0.72);
      ws.rotation.x = -0.58;
      root.add(ws);

      const seats = new THREE.Mesh(this._sharedGeos.interior, this._sharedMats.interior);
      seats.position.set(0, 0.74, -0.2);
      root.add(seats);
    } else {
      const glassGeo =
        palette.style === 'coupe' ? this._sharedGeos.cabinGlassCoupe : this._sharedGeos.cabinGlassSedan;
      const glass = new THREE.Mesh(glassGeo, this._sharedMats.glass);
      glass.position.set(0, 1.03, -0.22);
      root.add(glass);
    }

    const grille = new THREE.Mesh(this._sharedGeos.grille, this._sharedMats.trimDark);
    grille.position.set(0, 0.42, 2.2);
    root.add(grille);

    const diffuser = new THREE.Mesh(this._sharedGeos.diffuser, this._sharedMats.trimDark);
    diffuser.position.set(0, 0.29, -2.18);
    root.add(diffuser);

    for (const lx of [-0.66, 0.66]) {
      const hl = new THREE.Mesh(this._sharedGeos.headlight, this._sharedMats.headlight);
      hl.position.set(lx, 0.54, 2.16);
      root.add(hl);
    }

    // Sleek full-width rear LED tailbar
    const tailbar = new THREE.Mesh(this._sharedGeos.taillight, this._sharedMats.taillight);
    tailbar.position.set(0, 0.64, -2.17);
    root.add(tailbar);

    const wheels = [];
    const wheelPos = [
      [-0.93, 0.34, 1.34],
      [0.93, 0.34, 1.34],
      [-0.93, 0.34, -1.34],
      [0.93, 0.34, -1.34],
    ];
    for (const [wx, wy, wz] of wheelPos) {
      const wheelPivot = new THREE.Group();
      wheelPivot.position.set(wx, wy, wz);

      const tire = new THREE.Mesh(this._sharedGeos.wheel, this._sharedMats.tire);
      tire.rotation.z = Math.PI / 2;
      tire.castShadow = true;

      const rim = new THREE.Mesh(this._sharedGeos.rim, this._sharedMats.alloy);
      rim.rotation.z = Math.PI / 2;

      wheelPivot.add(tire, rim);
      root.add(wheelPivot);
      wheels.push(wheelPivot);
    }

    return { root, wheels };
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

      // Evenly spread vehicles along each loop to prevent initial bunching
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

      const palette = CAR_PALETTES[i % CAR_PALETTES.length];
      const { root, wheels } = this._buildCarMesh(palette);
      root.position.set(x, 0, z);
      root.rotation.y = yaw;
      this.group.add(root);

      this.vehicles.push({
        root,
        wheels,
        loop,
        wpIndex: nextWp,
        yaw,
        cruiseSpeed: 11.0 + (i % 3) * 1.4,
        speed: 9.0,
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
      car.yaw += diff * Math.min(1, safeDt * 4.8);

      const fwdX = Math.sin(car.yaw);
      const fwdZ = Math.cos(car.yaw);

      let targetSpeed = car.cruiseSpeed;
      let emergencyStop = false;

      if (crosswalkGreen && Math.abs(car.root.position.x) < 9.5) {
        for (const cz of [-68, 0, 68]) {
          const toCross = (cz - car.root.position.z) * fwdZ;
          if (toCross > 4.0 && toCross < 13.0) {
            targetSpeed = 0;
          }
        }
      }

      const checkObstacle = (obsPos, minDist, slowStart, obsSpeed = 0) => {
        if (!obsPos) return;
        const ox = obsPos.x - car.root.position.x;
        const oz = obsPos.z - car.root.position.z;
        const fwdDot = ox * fwdX + oz * fwdZ;
        const sideDist = Math.abs(ox * fwdZ - oz * fwdX);
        const radial = Math.hypot(ox, oz);

        // Check both straight-ahead corridor AND tight corner proximity
        const inCorridor = fwdDot > 0 && fwdDot < slowStart && sideDist < 3.1;
        const cornerClose = radial < minDist * 0.88 && fwdDot > -0.6;
        if (!inCorridor && !cornerClose) return;

        const effectiveDist = Math.min(fwdDot > 0 ? fwdDot : radial, radial);
        if (effectiveDist <= minDist) {
          targetSpeed = 0;
          if (effectiveDist < minDist * 0.78) {
            emergencyStop = true;
          }
        } else {
          const ratio = (effectiveDist - minDist) / Math.max(0.1, slowStart - minDist);
          targetSpeed = Math.min(targetSpeed, obsSpeed + (car.cruiseSpeed - obsSpeed) * ratio);
        }
      };

      checkObstacle(playerCarPos, MIN_BUMPER_DIST, SLOW_DIST, 0);
      checkObstacle(playerPos, 8.5, 14.0, 0);

      for (let j = 0; j < this.vehicles.length; j++) {
        if (i === j) continue;
        const other = this.vehicles[j];
        checkObstacle(other.root.position, MIN_BUMPER_DIST, SLOW_DIST, other.speed);
      }

      const accelRate = emergencyStop ? 16.0 : targetSpeed < car.speed ? 7.5 : 2.6;
      car.speed = THREE.MathUtils.lerp(car.speed, targetSpeed, 1 - Math.exp(-accelRate * safeDt));
      if (emergencyStop && car.speed < 1.2) car.speed = 0;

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
    for (const g of Object.values(this._sharedGeos)) g.dispose();
    for (const p of Object.values(this._sharedMats.paints)) p.dispose();
    for (const [k, m] of Object.entries(this._sharedMats)) {
      if (k !== 'paints' && m?.dispose) m.dispose();
    }
    this.scene.remove(this.group);
  }
}