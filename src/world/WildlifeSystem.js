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

/**
 * Populates ambient wildlife across all 5 Leonida open-world regions:
 * - Scurrying Alley & Dock Rats (Ocean Drive alleys, Vice Harbor piers, Route 66 diner)
 * - Soaring & Foraging Beach Seagulls (Lummus Beach & Vice Harbor)
 * - Scuttling Beach Sand Crabs (waterline foam)
 * - Sprint-darting Desert Roadrunners & Coyotes (Redrock Mojave Desert & Route 66)
 * - High-altitude Mountain Eagles (Mount Leonida peaks & canyon gorge)
 */
export class WildlifeSystem {
  constructor(scene, { groundSampler = null } = {}) {
    this.scene = scene;
    this.groundSampler = groundSampler;

    this.group = new THREE.Group();
    this.group.name = 'LeonidaWildlife';
    this.scene.add(this.group);

    this.rats = [];
    this.gulls = [];
    this.crabs = [];
    this.roadrunners = [];
    this.coyotes = [];
    this.eagles = [];

    this._disposables = [];

    this._buildAlleyAndDockRats();
    this._buildBeachSeagulls();
    this._buildSandCrabs();
    this._buildDesertRoadrunnersAndCoyotes();
    this._buildMountainEagles();
  }

  setGroundSampler(fn) {
    this.groundSampler = fn;
  }

  _sampleY(x, z, fallback = 0) {
    if (typeof this.groundSampler === 'function') {
      return this.groundSampler(x, z);
    }
    return fallback;
  }

  _buildAlleyAndDockRats() {
    const rand = mulberry32(10101);
    const furMat = new THREE.MeshStandardMaterial({ color: '#4c443f', roughness: 0.9 });
    const tailMat = new THREE.MeshStandardMaterial({ color: '#b58d86', roughness: 0.75 });
    const bodyGeo = new THREE.CapsuleGeometry(0.08, 0.2, 4, 6);
    bodyGeo.rotateX(Math.PI / 2);
    const headGeo = new THREE.SphereGeometry(0.065, 6, 6);
    const tailGeo = new THREE.CylinderGeometry(0.012, 0.022, 0.34, 5);
    tailGeo.rotateX(Math.PI / 2);
    this._disposables.push(furMat, tailMat, bodyGeo, headGeo, tailGeo);

    const anchors = [
      { x: -30, z: -88, y: 0.02 },
      { x: -32, z: -48, y: 0.02 },
      { x: -30, z: -2, y: 0.02 },
      { x: -32, z: 46, y: 0.02 },
      { x: -30, z: 88, y: 0.02 },
      { x: 36, z: -176, y: 0.28 },
      { x: 64, z: -195, y: 0.42 },
      { x: 74, z: 682, y: 0.06 },
    ];

    for (let i = 0; i < 16; i++) {
      const a = anchors[i % anchors.length];
      const rat = new THREE.Group();
      const body = new THREE.Mesh(bodyGeo, furMat);
      body.position.y = 0.09;
      const head = new THREE.Mesh(headGeo, furMat);
      head.position.set(0, 0.1, 0.17);
      const tail = new THREE.Mesh(tailGeo, tailMat);
      tail.position.set(0, 0.08, -0.24);
      rat.add(body, head, tail);

      const rx = a.x + (rand() - 0.5) * 4;
      const rz = a.z + (rand() - 0.5) * 4;
      rat.position.set(rx, a.y, rz);
      this.group.add(rat);

      this.rats.push({
        mesh: rat,
        tail,
        anchorX: a.x,
        anchorZ: a.z,
        baseY: a.y,
        yaw: rand() * Math.PI * 2,
        speed: 2.1 + rand() * 1.4,
        phase: rand() * Math.PI * 2,
      });
    }
  }

  _buildBeachSeagulls() {
    const rand = mulberry32(20202);
    const whiteMat = new THREE.MeshStandardMaterial({ color: '#f5f5f8', roughness: 0.7 });
    const wingTipMat = new THREE.MeshStandardMaterial({ color: '#5b6673', roughness: 0.7 });
    const beakMat = new THREE.MeshStandardMaterial({ color: '#f5a623', roughness: 0.5 });

    const bodyGeo = new THREE.CapsuleGeometry(0.11, 0.24, 4, 6);
    bodyGeo.rotateX(Math.PI / 2);
    const wingGeo = new THREE.BoxGeometry(0.58, 0.03, 0.18);
    const beakGeo = new THREE.ConeGeometry(0.035, 0.12, 5);
    beakGeo.rotateX(Math.PI / 2);
    this._disposables.push(whiteMat, wingTipMat, beakMat, bodyGeo, wingGeo, beakGeo);

    for (let i = 0; i < 18; i++) {
      const gull = new THREE.Group();
      const body = new THREE.Mesh(bodyGeo, whiteMat);
      const beak = new THREE.Mesh(beakGeo, beakMat);
      beak.position.set(0, 0.02, 0.24);

      const leftWing = new THREE.Group();
      const lwMesh = new THREE.Mesh(wingGeo, wingTipMat);
      lwMesh.position.x = -0.28;
      leftWing.add(lwMesh);

      const rightWing = new THREE.Group();
      const rwMesh = new THREE.Mesh(wingGeo, wingTipMat);
      rwMesh.position.x = 0.28;
      rightWing.add(rwMesh);

      gull.add(body, beak, leftWing, rightWing);
      this.group.add(gull);

      const isSoaring = i < 12;
      this.gulls.push({
        mesh: gull,
        leftWing,
        rightWing,
        isSoaring,
        centerX: 50 + rand() * 35,
        centerZ: -160 + rand() * 320,
        radius: 14 + rand() * 26,
        altitude: isSoaring ? 14 + rand() * 18 : 0.18,
        angularSpeed: (0.28 + rand() * 0.22) * (rand() > 0.5 ? 1 : -1),
        phase: rand() * Math.PI * 2,
      });
    }
  }

  _buildSandCrabs() {
    const rand = mulberry32(30303);
    const crabMat = new THREE.MeshStandardMaterial({ color: '#d9603b', roughness: 0.65 });
    const shellGeo = new THREE.SphereGeometry(0.14, 7, 6);
    shellGeo.scale(1.3, 0.55, 1.0);
    const clawGeo = new THREE.BoxGeometry(0.08, 0.05, 0.1);
    this._disposables.push(crabMat, shellGeo, clawGeo);

    for (let i = 0; i < 14; i++) {
      const crab = new THREE.Group();
      const shell = new THREE.Mesh(shellGeo, crabMat);
      shell.position.y = 0.08;
      const clawL = new THREE.Mesh(clawGeo, crabMat);
      clawL.position.set(-0.15, 0.08, 0.11);
      const clawR = new THREE.Mesh(clawGeo, crabMat);
      clawR.position.set(0.15, 0.08, 0.11);
      crab.add(shell, clawL, clawR);

      const cz = -105 + rand() * 210;
      const cx = WORLD.waterlineX - 5.5 + (rand() - 0.5) * 3.0;
      crab.position.set(cx, 0.0, cz);
      this.group.add(crab);

      this.crabs.push({
        mesh: crab,
        baseX: cx,
        baseZ: cz,
        phase: rand() * Math.PI * 2,
        speed: 1.5 + rand() * 1.4,
      });
    }
  }

  _buildDesertRoadrunnersAndCoyotes() {
    const rand = mulberry32(40404);

    // Roadrunners
    const birdMat = new THREE.MeshStandardMaterial({ color: '#6b5c4c', roughness: 0.85 });
    const crestMat = new THREE.MeshStandardMaterial({ color: '#3b4a5e', roughness: 0.8 });
    const bodyGeo = new THREE.CapsuleGeometry(0.11, 0.25, 4, 6);
    bodyGeo.rotateX(Math.PI / 2);
    const tailGeo = new THREE.BoxGeometry(0.08, 0.04, 0.42);
    const legGeo = new THREE.CylinderGeometry(0.02, 0.02, 0.28, 5);
    this._disposables.push(birdMat, crestMat, bodyGeo, tailGeo, legGeo);

    for (let i = 0; i < 12; i++) {
      const rr = new THREE.Group();
      const body = new THREE.Mesh(bodyGeo, birdMat);
      body.position.y = 0.34;
      const crest = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.16, 5), crestMat);
      crest.position.set(0, 0.52, 0.16);
      crest.rotation.x = -0.35;
      const tail = new THREE.Mesh(tailGeo, birdMat);
      tail.position.set(0, 0.4, -0.3);
      tail.rotation.x = 0.28;
      const legL = new THREE.Mesh(legGeo, birdMat);
      legL.position.set(-0.06, 0.14, 0);
      const legR = new THREE.Mesh(legGeo, birdMat);
      legR.position.set(0.06, 0.14, 0);
      rr.add(body, crest, tail, legL, legR);

      const rx = -650 + rand() * 1200;
      const rz = 440 + rand() * 520;
      rr.position.set(rx, this._sampleY(rx, rz, 0.5), rz);
      this.group.add(rr);

      this.roadrunners.push({
        mesh: rr,
        legL,
        legR,
        anchorX: rx,
        anchorZ: rz,
        yaw: rand() * Math.PI * 2,
        speed: 4.8 + rand() * 2.5,
        phase: rand() * Math.PI * 2,
      });
    }

    // Desert Coyotes
    const coyoteMat = new THREE.MeshStandardMaterial({ color: '#9c8164', roughness: 0.92 });
    const cBodyGeo = new THREE.CapsuleGeometry(0.22, 0.65, 4, 7);
    cBodyGeo.rotateX(Math.PI / 2);
    const cHeadGeo = new THREE.ConeGeometry(0.16, 0.36, 6);
    cHeadGeo.rotateX(Math.PI / 2);
    const cLegGeo = new THREE.CylinderGeometry(0.045, 0.035, 0.48, 5);
    this._disposables.push(coyoteMat, cBodyGeo, cHeadGeo, cLegGeo);

    for (let i = 0; i < 8; i++) {
      const coy = new THREE.Group();
      const body = new THREE.Mesh(cBodyGeo, coyoteMat);
      body.position.y = 0.56;
      const head = new THREE.Mesh(cHeadGeo, coyoteMat);
      head.position.set(0, 0.72, 0.52);
      const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.07, 0.45, 5), coyoteMat);
      tail.position.set(0, 0.5, -0.5);
      tail.rotation.x = -0.65;

      const legs = [];
      for (const lx of [-0.14, 0.14]) {
        for (const lz of [-0.26, 0.26]) {
          const leg = new THREE.Mesh(cLegGeo, coyoteMat);
          leg.position.set(lx, 0.24, lz);
          coy.add(leg);
          legs.push(leg);
        }
      }
      coy.add(body, head, tail);

      const cx = -740 + rand() * 1350;
      const cz = 480 + rand() * 540;
      coy.position.set(cx, this._sampleY(cx, cz, 1.0), cz);
      this.group.add(coy);

      this.coyotes.push({
        mesh: coy,
        legs,
        anchorX: cx,
        anchorZ: cz,
        yaw: rand() * Math.PI * 2,
        speed: 3.4 + rand() * 2.0,
        phase: rand() * Math.PI * 2,
      });
    }
  }

  _buildMountainEagles() {
    const rand = mulberry32(50505);
    const bodyMat = new THREE.MeshStandardMaterial({ color: '#3b2b20', roughness: 0.8 });
    const headMat = new THREE.MeshStandardMaterial({ color: '#f2f0ea', roughness: 0.7 });
    const beakMat = new THREE.MeshStandardMaterial({ color: '#f5b82e', roughness: 0.5 });

    const bodyGeo = new THREE.CapsuleGeometry(0.2, 0.52, 4, 6);
    bodyGeo.rotateX(Math.PI / 2);
    const wingGeo = new THREE.BoxGeometry(1.45, 0.05, 0.42);
    const headGeo = new THREE.SphereGeometry(0.16, 7, 7);
    this._disposables.push(bodyMat, headMat, beakMat, bodyGeo, wingGeo, headGeo);

    for (let i = 0; i < 10; i++) {
      const eagle = new THREE.Group();
      const body = new THREE.Mesh(bodyGeo, bodyMat);
      const head = new THREE.Mesh(headGeo, headMat);
      head.position.set(0, 0.08, 0.36);
      const beak = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.16, 5), beakMat);
      beak.rotation.x = Math.PI / 2;
      beak.position.set(0, 0.06, 0.52);

      const leftWing = new THREE.Group();
      const lw = new THREE.Mesh(wingGeo, bodyMat);
      lw.position.x = -0.72;
      leftWing.add(lw);

      const rightWing = new THREE.Group();
      const rw = new THREE.Mesh(wingGeo, bodyMat);
      rw.position.x = 0.72;
      rightWing.add(rw);

      eagle.add(body, head, beak, leftWing, rightWing);
      this.group.add(eagle);

      this.eagles.push({
        mesh: eagle,
        leftWing,
        rightWing,
        centerX: -760 + (rand() - 0.5) * 420,
        centerZ: -780 + (rand() - 0.5) * 420,
        radius: 55 + rand() * 75,
        altitude: 58 + rand() * 42,
        angularSpeed: (0.16 + rand() * 0.12) * (rand() > 0.5 ? 1 : -1),
        phase: rand() * Math.PI * 2,
      });
    }
  }

  update(dt, elapsed, context = {}) {
    const safeDt = Math.min(Math.max(dt || 0.016, 0.001), 0.05);
    const playerPos = context?.playerPos || null;
    const sampler = context?.sampleGroundHeight || this.groundSampler;
    const getY = (x, z, fallback = 0) => (typeof sampler === 'function' ? sampler(x, z) : fallback);

    // 1. Alley & Dock Rats
    for (const r of this.rats) {
      let spd = r.speed;
      if (playerPos) {
        const dx = r.mesh.position.x - playerPos.x;
        const dz = r.mesh.position.z - playerPos.z;
        if (dx * dx + dz * dz < 49) {
          r.yaw = Math.atan2(dx, dz);
          spd *= 1.85;
        }
      }
      if (Math.hypot(r.mesh.position.x - r.anchorX, r.mesh.position.z - r.anchorZ) > 7.5) {
        r.yaw = Math.atan2(r.anchorX - r.mesh.position.x, r.anchorZ - r.mesh.position.z);
      } else {
        r.yaw += Math.sin(elapsed * 2.1 + r.phase) * 0.9 * safeDt;
      }
      r.mesh.position.x += Math.sin(r.yaw) * spd * safeDt;
      r.mesh.position.z += Math.cos(r.yaw) * spd * safeDt;
      r.mesh.position.y = r.baseY;
      r.mesh.rotation.y = r.yaw;
      r.tail.rotation.y = Math.sin(elapsed * 14 + r.phase) * 0.35;
    }

    // 2. Beach Seagulls
    for (const g of this.gulls) {
      if (g.isSoaring) {
        const ang = elapsed * g.angularSpeed + g.phase;
        const gx = g.centerX + Math.cos(ang) * g.radius;
        const gz = g.centerZ + Math.sin(ang) * g.radius;
        const gy = g.altitude + Math.sin(elapsed * 0.9 + g.phase) * 1.8;
        g.mesh.position.set(gx, gy, gz);
        g.mesh.rotation.y = -ang + (g.angularSpeed > 0 ? Math.PI : 0);
        g.mesh.rotation.z = g.angularSpeed > 0 ? 0.22 : -0.22;
        const flap = Math.sin(elapsed * 7.5 + g.phase) * 0.42;
        g.leftWing.rotation.z = flap;
        g.rightWing.rotation.z = -flap;
      } else {
        const hop = Math.abs(Math.sin(elapsed * 4.5 + g.phase)) * 0.14;
        const x = g.centerX - 18 + Math.sin(elapsed * 0.45 + g.phase) * 3.5;
        const z = g.centerZ + Math.cos(elapsed * 0.45 + g.phase) * 3.5;
        g.mesh.position.set(x, getY(x, z, 0.1) + 0.14 + hop, z);
        g.mesh.rotation.y = elapsed * 0.45 + g.phase;
        g.leftWing.rotation.z = -0.35;
        g.rightWing.rotation.z = 0.35;
      }
    }

    // 3. Sand Crabs
    for (const c of this.crabs) {
      const scuttle = Math.sin(elapsed * c.speed + c.phase) * 1.8;
      c.mesh.position.x = c.baseX + Math.cos(elapsed * 0.6 + c.phase) * 0.65;
      c.mesh.position.z = c.baseZ + scuttle;
      c.mesh.position.y = getY(c.mesh.position.x, c.mesh.position.z, 0.0);
    }

    // 4. Desert Roadrunners
    for (const rr of this.roadrunners) {
      let spd = rr.speed;
      if (playerPos) {
        const dx = rr.mesh.position.x - playerPos.x;
        const dz = rr.mesh.position.z - playerPos.z;
        if (dx * dx + dz * dz < 144) {
          rr.yaw = Math.atan2(dx, dz);
          spd *= 1.9;
        }
      }
      if (Math.hypot(rr.mesh.position.x - rr.anchorX, rr.mesh.position.z - rr.anchorZ) > 36) {
        rr.yaw = Math.atan2(rr.anchorX - rr.mesh.position.x, rr.anchorZ - rr.mesh.position.z);
      } else {
        rr.yaw += Math.sin(elapsed * 1.8 + rr.phase) * 1.4 * safeDt;
      }
      rr.mesh.position.x += Math.sin(rr.yaw) * spd * safeDt;
      rr.mesh.position.z += Math.cos(rr.yaw) * spd * safeDt;
      rr.mesh.position.y = getY(rr.mesh.position.x, rr.mesh.position.z, 0.5);
      rr.mesh.rotation.y = rr.yaw;
      const stride = Math.sin(elapsed * 18 + rr.phase) * 0.65;
      rr.legL.rotation.x = stride;
      rr.legR.rotation.x = -stride;
    }

    // 5. Desert Coyotes
    for (const coy of this.coyotes) {
      let spd = coy.speed;
      if (playerPos) {
        const dx = coy.mesh.position.x - playerPos.x;
        const dz = coy.mesh.position.z - playerPos.z;
        if (dx * dx + dz * dz < 225) {
          coy.yaw = Math.atan2(dx, dz);
          spd *= 1.85;
        }
      }
      if (Math.hypot(coy.mesh.position.x - coy.anchorX, coy.mesh.position.z - coy.anchorZ) > 48) {
        coy.yaw = Math.atan2(coy.anchorX - coy.mesh.position.x, coy.anchorZ - coy.mesh.position.z);
      } else {
        coy.yaw += Math.sin(elapsed * 0.9 + coy.phase) * 0.7 * safeDt;
      }
      coy.mesh.position.x += Math.sin(coy.yaw) * spd * safeDt;
      coy.mesh.position.z += Math.cos(coy.yaw) * spd * safeDt;
      coy.mesh.position.y = getY(coy.mesh.position.x, coy.mesh.position.z, 0.8);
      coy.mesh.rotation.y = coy.yaw;
      const trot = Math.sin(elapsed * 10 + coy.phase) * 0.45;
      coy.legs[0].rotation.x = trot;
      coy.legs[1].rotation.x = -trot;
      coy.legs[2].rotation.x = -trot;
      coy.legs[3].rotation.x = trot;
    }

    // 6. Mountain Eagles
    for (const e of this.eagles) {
      const ang = elapsed * e.angularSpeed + e.phase;
      const ex = e.centerX + Math.cos(ang) * e.radius;
      const ez = e.centerZ + Math.sin(ang) * e.radius;
      const ey = e.altitude + Math.sin(elapsed * 0.45 + e.phase) * 4.5;
      e.mesh.position.set(ex, ey, ez);
      e.mesh.rotation.y = -ang + (e.angularSpeed > 0 ? Math.PI : 0);
      e.mesh.rotation.z = e.angularSpeed > 0 ? 0.28 : -0.28;
      const wingBeat = Math.sin(elapsed * 2.4 + e.phase) * 0.22;
      e.leftWing.rotation.z = wingBeat;
      e.rightWing.rotation.z = -wingBeat;
    }
  }

  dispose() {
    for (const d of this._disposables) d.dispose?.();
    this.group.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose?.();
    });
    this.scene.remove(this.group);
  }
}
