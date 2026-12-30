
import * as THREE from 'three';
import { WORLD } from './WorldLayout.js';

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function mergeSimpleGeometries(geometries) {
  const nonIndexed = geometries.map((g) => (g.index ? g.toNonIndexed() : g));
  let totalVerts = 0;
  for (const g of nonIndexed) {
    totalVerts += g.attributes.position.count;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);

  let offset = 0;
  for (const g of nonIndexed) {
    g.computeVertexNormals();
    const pos = g.attributes.position.array;
    const norm = g.attributes.normal.array;
    positions.set(pos, offset * 3);
    normals.set(norm, offset * 3);
    offset += g.attributes.position.count;
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  for (const g of geometries) g.dispose();
  for (const g of nonIndexed) g.dispose();
  return merged;
}

/**
 * Lightweight InstancedMesh coastal & urban micro-ecosystem:
 * - Scurrying alley & dock rats near dumpsters, service lanes, and Vice Harbor piers
 * - Beach & marina seagulls that peck on sand/docks and take flight into the sunset sky when approached
 * - Shoreline sand crabs that scuttle sideways along wet sand and dart away from footsteps
 */
export class WildlifeSystem {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.name = 'ViceWildlifeEcosystem';
    this.scene.add(this.group);

    this._dummy = new THREE.Object3D();
    this._wingDummy = new THREE.Object3D();
    this._disposables = [];

    this._rats = [];
    this._ratMesh = null;

    this._gulls = [];
    this._gullBodyMesh = null;
    this._gullLeftWingMesh = null;
    this._gullRightWingMesh = null;

    this._crabs = [];
    this._crabMesh = null;

    this._initRats(26);
    this._initSeagulls(22);
    this._initSandCrabs(30);
  }

  _buildRatGeometry() {
    const parts = [];

    const body = new THREE.SphereGeometry(0.11, 8, 6);
    body.scale(0.85, 0.72, 1.55);
    body.translate(0, 0.08, 0);
    parts.push(body);

    const head = new THREE.ConeGeometry(0.065, 0.14, 7);
    head.rotateX(Math.PI / 2);
    head.translate(0, 0.085, 0.19);
    parts.push(head);

    for (const side of [-1, 1]) {
      const ear = new THREE.SphereGeometry(0.026, 6, 5);
      ear.scale(0.5, 1.0, 0.8);
      ear.translate(side * 0.042, 0.135, 0.13);
      parts.push(ear);
    }

    const tail = new THREE.CylinderGeometry(0.008, 0.016, 0.28, 5);
    tail.rotateX(Math.PI / 2 - 0.16);
    tail.translate(0, 0.055, -0.26);
    parts.push(tail);

    return mergeSimpleGeometries(parts);
  }

  _buildSeagullGeometries() {
    const parts = [];

    const torso = new THREE.SphereGeometry(0.13, 8, 7);
    torso.scale(0.82, 0.76, 1.75);
    torso.translate(0, 0.24, 0);
    parts.push(torso);

    const neck = new THREE.CylinderGeometry(0.055, 0.075, 0.14, 7);
    neck.rotateX(0.32);
    neck.translate(0, 0.34, 0.16);
    parts.push(neck);

    const head = new THREE.SphereGeometry(0.068, 7, 6);
    head.scale(0.92, 0.9, 1.15);
    head.translate(0, 0.41, 0.21);
    parts.push(head);

    const beak = new THREE.ConeGeometry(0.022, 0.11, 6);
    beak.rotateX(Math.PI / 2);
    beak.translate(0, 0.4, 0.31);
    parts.push(beak);

    const tailFan = new THREE.BoxGeometry(0.14, 0.025, 0.18);
    tailFan.rotateX(0.12);
    tailFan.translate(0, 0.26, -0.24);
    parts.push(tailFan);

    const bodyGeo = mergeSimpleGeometries(parts);

    // Tapered left and right wing geometries pivoting at x = 0 (shoulder)
    const wingShape = (dir) => {
      const inner = new THREE.BoxGeometry(0.28, 0.022, 0.16);
      inner.translate(dir * 0.14, 0, -0.01);
      const outer = new THREE.BoxGeometry(0.24, 0.018, 0.1);
      outer.rotateY(dir * -0.22);
      outer.translate(dir * 0.38, -0.01, -0.05);
      return mergeSimpleGeometries([inner, outer]);
    };

    return {
      bodyGeo,
      leftWingGeo: wingShape(1),
      rightWingGeo: wingShape(-1),
    };
  }

  _buildCrabGeometry() {
    const parts = [];

    const shell = new THREE.SphereGeometry(0.11, 8, 6);
    shell.scale(1.25, 0.46, 0.95);
    shell.translate(0, 0.065, 0);
    parts.push(shell);

    for (const side of [-1, 1]) {
      const clawArm = new THREE.BoxGeometry(0.08, 0.032, 0.045);
      clawArm.rotateY(side * -0.45);
      clawArm.translate(side * 0.13, 0.075, 0.08);
      parts.push(clawArm);

      for (let l = 0; l < 3; l++) {
        const leg = new THREE.BoxGeometry(0.11, 0.018, 0.022);
        leg.rotateZ(side * -0.35);
        leg.rotateY(side * (l - 1) * 0.28);
        leg.translate(side * 0.14, 0.04, -0.02 + (l - 1) * 0.045);
        parts.push(leg);
      }
    }

    return mergeSimpleGeometries(parts);
  }

  _sampleBeachY(x) {
    const shorelineX = WORLD.waterlineX - 3.0;
    const slopeSpan = Math.max(12, shorelineX - WORLD.boardwalkOuterX);
    const t = Math.max(0, (x - WORLD.boardwalkOuterX) / slopeSpan);
    return Math.max(-0.22, 0.22 - t * 0.44);
  }

  _initRats(count) {
    const rand = mulberry32(1986);
    const ratGeo = this._buildRatGeometry();
    const ratMat = new THREE.MeshStandardMaterial({
      color: '#5a534c',
      roughness: 0.85,
      metalness: 0.05,
    });

    this._ratMesh = new THREE.InstancedMesh(ratGeo, ratMat, count);
    this._ratMesh.castShadow = true;
    this._ratMesh.frustumCulled = false;
    this.group.add(this._ratMesh);
    this._disposables.push(ratGeo, ratMat);

    const anchors = [
      // Hotel rear service alleys & side bins
      { x: -30.5, z: -88, y: 0.02, r: 5.5 },
      { x: -29.5, z: -56, y: 0.02, r: 5.5 },
      { x: -31.0, z: -26, y: 0.02, r: 5.5 },
      { x: -29.0, z: 25, y: 0.02, r: 5.5 },
      { x: -31.5, z: 56, y: 0.02, r: 5.5 },
      { x: -30.0, z: 88, y: 0.02, r: 5.5 },
      { x: -10.8, z: -44, y: WORLD.curbHeight, r: 2.6 },
      { x: -10.8, z: 44, y: WORLD.curbHeight, r: 2.6 },
      // Vice Harbor docks & pier edges
      { x: 42.0, z: -168, y: 0.28, r: 4.5 },
      { x: 46.0, z: -195, y: 0.28, r: 4.5 },
      { x: 44.0, z: -222, y: 0.28, r: 4.5 },
      { x: 64.0, z: -168, y: 0.42, r: 2.2 },
      { x: 76.0, z: -222, y: 0.42, r: 2.2 },
    ];

    for (let i = 0; i < count; i++) {
      const anchor = anchors[i % anchors.length];
      const ang = rand() * Math.PI * 2;
      const dist = rand() * anchor.r;
      const x = anchor.x + Math.cos(ang) * dist;
      const z = anchor.z + Math.sin(ang) * dist;

      this._rats.push({
        anchor,
        x,
        y: anchor.y,
        z,
        tx: x + (rand() - 0.5) * 2.5,
        tz: z + (rand() - 0.5) * 2.5,
        yaw: rand() * Math.PI * 2,
        speed: 1.5 + rand() * 0.9,
        pauseTimer: rand() * 1.6,
        scatterTimer: 0,
        phase: rand() * Math.PI * 2,
        scale: 0.85 + rand() * 0.35,
      });
    }
  }

  _initSeagulls(count) {
    const rand = mulberry32(4040);
    const { bodyGeo, leftWingGeo, rightWingGeo } = this._buildSeagullGeometries();

    const bodyMat = new THREE.MeshStandardMaterial({
      color: '#f4f6f8',
      roughness: 0.72,
      metalness: 0.04,
    });
    const wingMat = new THREE.MeshStandardMaterial({
      color: '#dbe2ea',
      roughness: 0.68,
      metalness: 0.05,
    });

    this._gullBodyMesh = new THREE.InstancedMesh(bodyGeo, bodyMat, count);
    this._gullLeftWingMesh = new THREE.InstancedMesh(leftWingGeo, wingMat, count);
    this._gullRightWingMesh = new THREE.InstancedMesh(rightWingGeo, wingMat, count);

    for (const m of [this._gullBodyMesh, this._gullLeftWingMesh, this._gullRightWingMesh]) {
      m.castShadow = true;
      m.frustumCulled = false;
      this.group.add(m);
    }
    this._disposables.push(bodyGeo, leftWingGeo, rightWingGeo, bodyMat, wingMat);

    for (let i = 0; i < count; i++) {
      const onPier = i >= count - 5;
      const x = onPier ? 62 + rand() * 68 : WORLD.boardwalkOuterX + 5 + rand() * 24;
      const z = onPier ? [-168, -195, -222, -249][i % 4] + (rand() - 0.5) * 3.2 : -106 + rand() * 212;
      const baseY = onPier ? 0.42 : this._sampleBeachY(x);
      const startFlying = i % 5 === 0;

      this._gulls.push({
        x,
        y: startFlying ? 12 + rand() * 8 : baseY,
        z,
        homeX: x,
        homeZ: z,
        baseY,
        yaw: rand() * Math.PI * 2,
        state: startFlying ? 'soar' : 'peck',
        stateTimer: 2.0 + rand() * 6.0,
        peckPhase: rand() * Math.PI * 2,
        flapPhase: rand() * Math.PI * 2,
        circleDir: rand() > 0.5 ? 1 : -1,
        targetAlt: 13 + rand() * 11,
        scale: 0.9 + rand() * 0.25,
      });
    }
  }

  _initSandCrabs(count) {
    const rand = mulberry32(7331);
    const crabGeo = this._buildCrabGeometry();
    const crabMat = new THREE.MeshStandardMaterial({
      color: '#d97b54',
      roughness: 0.65,
      metalness: 0.08,
    });

    this._crabMesh = new THREE.InstancedMesh(crabGeo, crabMat, count);
    this._crabMesh.castShadow = true;
    this._crabMesh.frustumCulled = false;
    this.group.add(this._crabMesh);
    this._disposables.push(crabGeo, crabMat);

    for (let i = 0; i < count; i++) {
      const x = WORLD.waterlineX - 11 + rand() * 9.5;
      const z = -110 + rand() * 220;
      this._crabs.push({
        homeX: x,
        homeZ: z,
        x,
        z,
        yaw: rand() * Math.PI * 2,
        scuttleDir: rand() > 0.5 ? 1 : -1,
        pauseTimer: rand() * 1.4,
        dartTimer: 0,
        phase: rand() * Math.PI * 2,
        scale: 0.8 + rand() * 0.45,
      });
    }
  }

  _updateRats(dt, elapsed, playerPos, carPos) {
    for (let i = 0; i < this._rats.length; i++) {
      const r = this._rats[i];

      // Check threat proximity (player or car)
      let threatX = 0;
      let threatZ = 0;
      let threatened = false;
      for (const actor of [playerPos, carPos]) {
        if (!actor) continue;
        const dx = r.x - actor.x;
        const dz = r.z - actor.z;
        if (dx * dx + dz * dz < 49 && Math.abs(r.y - actor.y) < 3.5) {
          threatened = true;
          threatX = dx;
          threatZ = dz;
          break;
        }
      }

      if (threatened) {
        r.scatterTimer = 1.65;
        const d = Math.max(0.1, Math.hypot(threatX, threatZ));
        r.tx = r.anchor.x + (threatX / d) * r.anchor.r * 1.15;
        r.tz = r.anchor.z + (threatZ / d) * r.anchor.r * 1.15;
        r.pauseTimer = 0;
      }

      if (r.scatterTimer > 0) {
        r.scatterTimer -= dt;
      }

      if (r.pauseTimer > 0 && r.scatterTimer <= 0) {
        r.pauseTimer -= dt;
      } else {
        const dx = r.tx - r.x;
        const dz = r.tz - r.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 0.28) {
          r.pauseTimer = r.scatterTimer > 0 ? 0.1 : 0.6 + ((i * 37) % 10) * 0.16;
          const ang = elapsed * 2.1 + i * 1.7;
          r.tx = r.anchor.x + Math.cos(ang) * r.anchor.r;
          r.tz = r.anchor.z + Math.sin(ang) * r.anchor.r;
        } else {
          const spd = r.scatterTimer > 0 ? 6.4 : r.speed;
          const vx = dx / dist;
          const vz = dz / dist;
          r.x += vx * spd * dt;
          r.z += vz * spd * dt;
          r.yaw = Math.atan2(vx, vz);
        }
      }

      const scurryHop = r.pauseTimer <= 0 ? Math.abs(Math.sin(elapsed * 24 + r.phase)) * 0.025 : 0;
      this._dummy.position.set(r.x, r.y + scurryHop, r.z);
      this._dummy.rotation.set(0, r.yaw, 0);
      this._dummy.scale.setScalar(r.scale);
      this._dummy.updateMatrix();
      this._ratMesh.setMatrixAt(i, this._dummy.matrix);
    }
    this._ratMesh.instanceMatrix.needsUpdate = true;
  }

  _updateSeagulls(dt, elapsed, playerPos, carPos) {
    for (let i = 0; i < this._gulls.length; i++) {
      const g = this._gulls[i];

      let scared = false;
      for (const actor of [playerPos, carPos]) {
        if (!actor) continue;
        const d2 = (g.x - actor.x) ** 2 + (g.z - actor.z) ** 2;
        const rad = actor === carPos ? 144 : 72;
        if (d2 < rad && Math.abs(g.y - actor.y) < 5.5) {
          scared = true;
          break;
        }
      }

      if (scared && g.state === 'peck') {
        g.state = 'takeoff';
        g.stateTimer = 7.5 + (i % 5) * 1.4;
        if (playerPos) {
          g.yaw = Math.atan2(g.x - playerPos.x, g.z - playerPos.z);
        }
      }

      let bodyPitch = 0;
      let bodyRoll = 0;
      let flapAngle = 0.08;

      if (g.state === 'peck') {
        g.stateTimer -= dt;
        const peck = Math.max(0, Math.sin(elapsed * 4.2 + g.peckPhase));
        bodyPitch = peck > 0.72 ? 0.42 * (peck - 0.72) * 3.5 : 0;
        g.y = g.baseY;
        if (g.stateTimer <= 0) {
          // Occasional short hop or spontaneous flight
          g.yaw += (Math.sin(elapsed + i) > 0 ? 1 : -1) * 0.45;
          g.stateTimer = 3.0 + (i % 4) * 1.5;
        }
      } else if (g.state === 'takeoff') {
        g.stateTimer -= dt;
        g.flapPhase += dt * 15.5;
        flapAngle = Math.sin(g.flapPhase) * 0.72;
        bodyPitch = -0.22;
        const spd = 8.4;
        g.x += Math.sin(g.yaw) * spd * dt;
        g.z += Math.cos(g.yaw) * spd * dt;
        g.y += 4.2 * dt;
        g.yaw += g.circleDir * 0.42 * dt;
        if (g.y >= g.targetAlt) {
          g.state = 'soar';
        }
      } else if (g.state === 'soar') {
        g.stateTimer -= dt;
        g.flapPhase += dt * 4.8;
        const glideMix = Math.sin(elapsed * 0.65 + i) > 0.15 ? 0.15 : 1.0;
        flapAngle = Math.sin(g.flapPhase) * 0.45 * glideMix + 0.12 * (1 - glideMix);
        g.yaw += g.circleDir * 0.36 * dt;
        const spd = 9.5;
        g.x += Math.sin(g.yaw) * spd * dt;
        g.z += Math.cos(g.yaw) * spd * dt;
        g.y = g.targetAlt + Math.sin(elapsed * 0.9 + g.peckPhase) * 1.4;
        bodyRoll = -g.circleDir * 0.24;

        // Keep soaring gulls over ocean/beach/harbor corridor
        if (g.x < 12 || g.x > 135 || Math.abs(g.z) > 250) {
          const toCenter = Math.atan2(58 - g.x, -40 - g.z);
          g.yaw = THREE.MathUtils.lerp(g.yaw, toCenter, dt * 1.8);
        }

        if (g.stateTimer <= 0 && !scared) {
          g.state = 'land';
        }
      } else if (g.state === 'land') {
        const dx = g.homeX - g.x;
        const dz = g.homeZ - g.z;
        const dist = Math.hypot(dx, dz);
        g.flapPhase += dt * 9.0;
        flapAngle = Math.sin(g.flapPhase) * 0.42;
        if (dist > 1.2) {
          const targetYaw = Math.atan2(dx, dz);
          let diff = targetYaw - g.yaw;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          g.yaw += diff * Math.min(1, dt * 2.5);
          const spd = Math.min(8.5, Math.max(3.5, dist * 0.55));
          g.x += Math.sin(g.yaw) * spd * dt;
          g.z += Math.cos(g.yaw) * spd * dt;
        }
        g.y = THREE.MathUtils.lerp(g.y, g.baseY, Math.min(1, dt * 1.6));
        bodyPitch = 0.14;
        if (Math.abs(g.y - g.baseY) < 0.15 && dist < 2.2) {
          g.y = g.baseY;
          g.state = 'peck';
          g.stateTimer = 5.0 + (i % 6) * 1.5;
        }
      }

      this._dummy.position.set(g.x, g.y, g.z);
      this._dummy.rotation.order = 'YXZ';
      this._dummy.rotation.set(bodyPitch, g.yaw, bodyRoll);
      this._dummy.scale.setScalar(g.scale);
      this._dummy.updateMatrix();
      this._gullBodyMesh.setMatrixAt(i, this._dummy.matrix);

      // Left wing anchored at shoulder offset in gull local frame
      this._wingDummy.position.set(0.06, 0.27, 0.02);
      this._wingDummy.rotation.set(0, 0, flapAngle);
      this._wingDummy.scale.setScalar(1);
      this._wingDummy.updateMatrix();
      this._wingDummy.matrix.premultiply(this._dummy.matrix);
      this._gullLeftWingMesh.setMatrixAt(i, this._wingDummy.matrix);

      // Right wing mirrored
      this._wingDummy.position.set(-0.06, 0.27, 0.02);
      this._wingDummy.rotation.set(0, 0, -flapAngle);
      this._wingDummy.scale.setScalar(1);
      this._wingDummy.updateMatrix();
      this._wingDummy.matrix.premultiply(this._dummy.matrix);
      this._gullRightWingMesh.setMatrixAt(i, this._wingDummy.matrix);
    }

    this._gullBodyMesh.instanceMatrix.needsUpdate = true;
    this._gullLeftWingMesh.instanceMatrix.needsUpdate = true;
    this._gullRightWingMesh.instanceMatrix.needsUpdate = true;
  }

  _updateCrabs(dt, elapsed, playerPos) {
    for (let i = 0; i < this._crabs.length; i++) {
      const c = this._crabs[i];

      let scared = false;
      if (playerPos) {
        const dx = c.x - playerPos.x;
        const dz = c.z - playerPos.z;
        if (dx * dx + dz * dz < 30.25 && Math.abs(playerPos.y - this._sampleBeachY(c.x)) < 3.0) {
          scared = true;
          c.dartTimer = 1.3;
          // Face perpendicular to flee sideways toward wet surf/sand
          c.yaw = Math.atan2(dx, dz) + Math.PI * 0.5;
        }
      }

      if (c.dartTimer > 0) c.dartTimer -= dt;

      if (c.pauseTimer > 0 && !scared && c.dartTimer <= 0) {
        c.pauseTimer -= dt;
      } else {
        const spd = c.dartTimer > 0 ? 3.8 : 0.95;
        // Sideways crab scuttle along local X axis
        const sideX = Math.cos(c.yaw) * c.scuttleDir;
        const sideZ = -Math.sin(c.yaw) * c.scuttleDir;
        c.x += sideX * spd * dt;
        c.z += sideZ * spd * dt;

        // Keep within wet shoreline strip
        if (c.x < WORLD.boardwalkOuterX + 10 || c.x > WORLD.waterlineX - 0.8) {
          c.scuttleDir *= -1;
          c.x = THREE.MathUtils.clamp(c.x, WORLD.boardwalkOuterX + 10, WORLD.waterlineX - 0.8);
        }
        if (Math.abs(c.z - c.homeZ) > 9.0) {
          c.scuttleDir *= -1;
        }
        if (c.dartTimer <= 0 && Math.sin(elapsed * 2.3 + c.phase) > 0.92) {
          c.pauseTimer = 0.5 + (i % 5) * 0.25;
          c.scuttleDir *= Math.sin(elapsed + i) > 0 ? 1 : -1;
        }
      }

      const y = this._sampleBeachY(c.x);
      const wiggle = Math.sin(elapsed * 18 + c.phase) * 0.08;
      this._dummy.position.set(c.x, y, c.z);
      this._dummy.rotation.set(0, c.yaw, wiggle);
      this._dummy.scale.setScalar(c.scale);
      this._dummy.updateMatrix();
      this._crabMesh.setMatrixAt(i, this._dummy.matrix);
    }
    this._crabMesh.instanceMatrix.needsUpdate = true;
  }

  update(dt, elapsed, { playerPos = null, carPos = null } = {}) {
    const safeDt = Math.min(Math.max(dt || 0.016, 0.001), 0.05);
    this._updateRats(safeDt, elapsed, playerPos, carPos);
    this._updateSeagulls(safeDt, elapsed, playerPos, carPos);
    this._updateCrabs(safeDt, elapsed, playerPos);
  }

  dispose() {
    for (const d of this._disposables) d.dispose?.();
    this.scene.remove(this.group);
  }
}