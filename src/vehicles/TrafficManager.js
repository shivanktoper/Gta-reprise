// src/vehicles/TrafficManager.js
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

const MIN_BUMPER_DIST = 9.0;
const SLOW_DIST = 17.5;

/**
 * Spawns and updates 8 autonomous lane-following AI traffic cars with sculpted aerodynamic
 * sports/sedan silhouettes, carved wheel wells, shared GPU materials for 60 FPS, and
 * deadlock-free intersection yielding.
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
    const s = new THREE.Shape();
    s.moveTo(-2.14, 0.24);
    s.lineTo(-2.12, 0.68);
    if (style === 'coupe') {
      s.lineTo(-1.84, 0.80);
      s.lineTo(-1.10, 1.24);
      s.lineTo(0.20, 1.26);
      s.lineTo(0.94, 0.82);
    } else if (style === 'sedan') {
      s.lineTo(-1.86, 0.80);
      s.lineTo(-1.26, 1.29);
      s.lineTo(0.34, 1.29);
      s.lineTo(0.98, 0.82);
    } else {
      s.lineTo(-1.72, 0.78);
      s.lineTo(-0.74, 0.75);
      s.lineTo(0.64, 0.75);
      s.lineTo(0.94, 0.83);
    }
    s.lineTo(1.98, 0.70);
    s.lineTo(2.20, 0.44);
    s.lineTo(2.16, 0.22);
    s.lineTo(1.74, 0.22);
    s.absarc(1.34, 0.32, 0.40, -0.22, Math.PI + 0.22, false);
    s.lineTo(-0.94, 0.22);
    s.absarc(-1.34, 0.32, 0.40, -0.22, Math.PI + 0.22, false);
    s.lineTo(-2.14, 0.22);
    s.closePath();

    const width = 1.82;
    const geo = new THREE.ExtrudeGeometry(s, {
      depth: width,
      bevelEnabled: true,
      bevelThickness: 0.08,
      bevelSize: 0.06,
      bevelSegments: 2,
      curveSegments: 8,
    });
    geo.translate(0, 0, -width * 0.5);
    geo.rotateY(-Math.PI / 2);
    geo.computeVertexNormals();
    return geo;
  }

  _createSculptedGreenhouseGeo(style) {
    const s = new THREE.Shape();
    if (style === 'coupe') {
      s.moveTo(-1.62, 0.80);
      s.lineTo(-1.04, 1.21);
      s.lineTo(0.16, 1.23);
      s.lineTo(0.86, 0.80);
    } else {
      s.moveTo(-1.68, 0.80);
      s.lineTo(-1.18, 1.26);
      s.lineTo(0.28, 1.26);
      s.lineTo(0.90, 0.80);
    }
    s.closePath();

    const width = 1.62;
    const geo = new THREE.ExtrudeGeometry(s, {
      depth: width,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.025,
      bevelSegments: 1,
      curveSegments: 4,
    });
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
      glassCoupe: this._createSculptedGreenhouseGeo('coupe'),
      glassSedan: this._createSculptedGreenhouseGeo('sedan'),
      windshield: new THREE.BoxGeometry(1.56, 0.36, 0.09),
      interior: new THREE.BoxGeometry(1.48, 0.26, 1.28),
      wheelWellTub: new THREE.BoxGeometry(1.52, 0.48, 0.86),
      splitter: new THREE.BoxGeometry(1.78, 0.07, 0.24),
      grille: new THREE.BoxGeometry(1.38, 0.19, 0.08),
      diffuser: new THREE.BoxGeometry(1.62, 0.16, 0.14),
      mirror: new THREE.BoxGeometry(0.18, 0.09, 0.14),
      exhaust: new THREE.CylinderGeometry(0.05, 0.05, 0.14, 8),
      wheel: new THREE.CylinderGeometry(0.34, 0.34, 0.24, 14),
      rim: new THREE.CylinderGeometry(0.22, 0.22, 0.255, 10),
      headlight: new THREE.BoxGeometry(0.34, 0.11, 0.08),
      taillight: new THREE.BoxGeometry(1.56, 0.09, 0.08),
    };
  }

  _createSharedMaterials() {
    const paints = {};
    for (const p of CAR_PALETTES) {
      paints[p.body] = new THREE.MeshPhysicalMaterial({
        color: p.body,
        roughness: 0.22,
        metalness: 0.42,
        clearcoat: 0.92,
        clearcoatRoughness: 0.07,
        envMapIntensity: 1.35,
      });
    }

    return {
      paints,
      glass: new THREE.MeshPhysicalMaterial({
        color: '#0d1522',
        roughness: 0.06,
        metalness: 0.25,
        clearcoat: 1.0,
        envMapIntensity: 1.55,
      }),
      tire: new THREE.MeshStandardMaterial({ color: '#14161c', roughness: 0.88 }),
      wheelWell: new THREE.MeshStandardMaterial({ color: '#0d0f14', roughness: 0.95 }),
      alloy: new THREE.MeshStandardMaterial({ color: '#b8bec8', roughness: 0.28, metalness: 0.9 }),
      trimDark: new THREE.MeshStandardMaterial({ color: '#191c24', roughness: 0.52, metalness: 0.48 }),
      chrome: new THREE.MeshStandardMaterial({ color: '#cfd6e0', roughness: 0.2, metalness: 0.92 }),
      headlight: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.38, 1.34, 1.15) }),
      taillight: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.42, 0.18, 0.22) }),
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

    for (const wz of [1.34, -1.34]) {
      const liner = new THREE.Mesh(this._sharedGeos.wheelWellTub, this._sharedMats.wheelWell);
      liner.position.set(0, 0.44, wz);
      root.add(liner);
    }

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
        palette.style === 'coupe' ? this._sharedGeos.glassCoupe : this._sharedGeos.glassSedan;
      const glass = new THREE.Mesh(glassGeo, this._sharedMats.glass);
      root.add(glass);
    }

    for (const sx of [-1.02, 1.02]) {
      const mirror = new THREE.Mesh(this._sharedGeos.mirror, paintMat);
      mirror.position.set(sx, 0.9, 0.56);
      root.add(mirror);
    }

    const splitter = new THREE.Mesh(this._sharedGeos.splitter, this._sharedMats.trimDark);
    splitter.position.set(0, 0.24, 2.15);
    root.add(splitter);

    const grille = new THREE.Mesh(this._sharedGeos.grille, this._sharedMats.trimDark);
    grille.position.set(0, 0.42, 2.21);
    root.add(grille);

    const diffuser = new THREE.Mesh(this._sharedGeos.diffuser, this._sharedMats.trimDark);
    diffuser.position.set(0, 0.28, -2.16);
    root.add(diffuser);

    for (const ex of [-0.56, 0.56]) {
      const pipe = new THREE.Mesh(this._sharedGeos.exhaust, this._sharedMats.chrome);
      pipe.rotation.x = Math.PI / 2;
      pipe.position.set(ex, 0.27, -2.2);
      root.add(pipe);
    }

    for (const lx of [-0.66, 0.66]) {
      const hl = new THREE.Mesh(this._sharedGeos.headlight, this._sharedMats.headlight);
      hl.position.set(lx, 0.54, 2.17);
      root.add(hl);
    }

    const tailbar = new THREE.Mesh(this._sharedGeos.taillight, this._sharedMats.taillight);
    tailbar.position.set(0, 0.64, -2.17);
    root.add(tailbar);

    const wheels = [];
    const wheelPos = [
      [-0.90, 0.34, 1.34],
      [0.90, 0.34, 1.34],
      [-0.90, 0.34, -1.34],
      [0.90, 0.34, -1.34],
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
    for (const g of Object.values(this._sharedGeos)) g.dispose();
    for (const p of Object.values(this._sharedMats.paints)) p.dispose();
    for (const [k, m] of Object.entries(this._sharedMats)) {
      if (k !== 'paints' && m?.dispose) m.dispose();
    }
    this.scene.remove(this.group);
  }
}