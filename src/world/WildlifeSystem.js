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
 * Populates ambient wildlife & underwater marine ecosystems across all 5 Leonida open-world regions:
 * - Scurrying Alley & Dock Rats (grounded to groundSampler across alleys, piers, Route 66)
 * - Soaring & Foraging Beach Seagulls + Coastal Pelicans (flying forward along orbit tangent)
 * - Scuttling Beach Sand Crabs (waterline foam)
 * - Sprint-darting Desert Roadrunners & Coyotes (Redrock Mojave Desert & Route 66)
 * - High-altitude Mountain Eagles & Grazing Mountain Deer (Mount Leonida & Starlight Hills)
 * - Leaping Atlantic & Harbor Dolphins (swimming forward along arc tangent)
 * - Underwater Reef Ecosystem grounded on seabed: Coral Reefs, Swaying Kelp Forests,
 *   Sunken Shipwreck, Schools of Tropical Fish, and Rising Bubbles
 * - Gunfire-flee AI reacting to 'vice:gunshot' / 'vice:explosion' events and player proximity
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
    this.pelicans = [];
    this.crabs = [];
    this.roadrunners = [];
    this.coyotes = [];
    this.deer = [];
    this.eagles = [];
    this.dolphins = [];

    this.kelpStalks = [];
    this.fishSchools = [];
    this.bubbles = [];
    this._seabedAnchors = [];
    this._seabedGrounded = false;

    this._gunfireThreat = { x: 0, z: 0, timer: 0 };
    this._onGunshot = (ev) => {
      const pos = ev?.detail?.position || ev?.detail;
      if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.z)) {
        this._gunfireThreat.x = pos.x;
        this._gunfireThreat.z = pos.z;
        this._gunfireThreat.timer = 6.0;
      } else {
        this._gunfireThreat.timer = 4.5;
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('vice:gunshot', this._onGunshot);
      window.addEventListener('vice:explosion', this._onGunshot);
    }

    this._disposables = [];

    this._buildAlleyAndDockRats();
    this._buildBeachSeagulls();
    this._buildCoastalPelicans();
    this._buildSandCrabs();
    this._buildDesertRoadrunnersAndCoyotes();
    this._buildMountainEagles();
    this._buildMountainDeer();
    this._buildLeapingDolphins();
    this._buildUnderwaterCoralKelpAndShipwreck();
  }

  setGroundSampler(fn) {
    this.groundSampler = fn;
    this._seabedGrounded = false;
  }

  _resolveSampler(context = null) {
    return (
      context?.sampleGroundHeight ||
      this.groundSampler ||
      (typeof window !== 'undefined' ? window.__worldGroundSampler : null)
    );
  }

  _sampleY(x, z, fallback = 0, sampler = null) {
    const fn = sampler || this._resolveSampler();
    if (typeof fn === 'function') {
      const val = fn(x, z, fallback);
      if (Number.isFinite(val)) return val;
    }
    return fallback;
  }

  _defaultSeabedY(x, z) {
    if (z < -125 && x > 54) {
      return Math.max(-4.0, -0.24 - Math.max(0, x - 54) * 0.16);
    }
    const shorelineX = WORLD.waterlineX - 3.0;
    const slopeSpan = Math.max(12, shorelineX - WORLD.boardwalkOuterX);
    const t = Math.max(0, (x - WORLD.boardwalkOuterX) / slopeSpan);
    return Math.max(-4.2, 0.22 - t * 0.44 - Math.max(0, x - shorelineX) * 0.18);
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
      rat.position.set(rx, this._sampleY(rx, rz, a.y), rz);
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
        fleeTimer: 0,
        fleeYaw: 0,
      });
    }
  }

  _buildCoastalPelicans() {
    const rand = mulberry32(25252);
    const bodyMat = new THREE.MeshStandardMaterial({ color: '#dcd7cf', roughness: 0.72 });
    const wingMat = new THREE.MeshStandardMaterial({ color: '#5d5b5a', roughness: 0.78 });
    const pouchMat = new THREE.MeshStandardMaterial({ color: '#e69b35', roughness: 0.52 });

    const bodyGeo = new THREE.CapsuleGeometry(0.18, 0.42, 4, 7);
    bodyGeo.rotateX(Math.PI / 2);
    const wingGeo = new THREE.BoxGeometry(0.95, 0.04, 0.26);
    const pouchGeo = new THREE.ConeGeometry(0.08, 0.34, 6);
    pouchGeo.rotateX(Math.PI / 2);
    const neckGeo = new THREE.CylinderGeometry(0.06, 0.08, 0.28, 6);
    this._disposables.push(bodyMat, wingMat, pouchMat, bodyGeo, wingGeo, pouchGeo, neckGeo);

    for (let i = 0; i < 8; i++) {
      const pel = new THREE.Group();
      const body = new THREE.Mesh(bodyGeo, bodyMat);
      const neck = new THREE.Mesh(neckGeo, bodyMat);
      neck.position.set(0, 0.14, 0.26);
      neck.rotation.x = 0.4;
      const beak = new THREE.Mesh(pouchGeo, pouchMat);
      beak.position.set(0, 0.22, 0.48);

      const leftWing = new THREE.Group();
      const lw = new THREE.Mesh(wingGeo, wingMat);
      lw.position.x = -0.48;
      leftWing.add(lw);

      const rightWing = new THREE.Group();
      const rw = new THREE.Mesh(wingGeo, wingMat);
      rw.position.x = 0.48;
      rightWing.add(rw);

      pel.add(body, neck, beak, leftWing, rightWing);
      this.group.add(pel);

      this.pelicans.push({
        mesh: pel,
        leftWing,
        rightWing,
        centerX: 68 + rand() * 52,
        centerZ: -210 + rand() * 410,
        radius: 24 + rand() * 28,
        altitude: 4.5 + rand() * 5.5,
        angularSpeed: (0.2 + rand() * 0.14) * (rand() > 0.5 ? 1 : -1),
        phase: rand() * Math.PI * 2,
        fleeTimer: 0,
        fleeYaw: 0,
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

    const birdMat = new THREE.MeshStandardMaterial({ color: '#6b5c4c', roughness: 0.85 });
    const crestMat = new THREE.MeshStandardMaterial({ color: '#3b4a5e', roughness: 0.8 });
    const bodyGeo = new THREE.CapsuleGeometry(0.11, 0.25, 4, 6);
    bodyGeo.rotateX(Math.PI / 2);
    const crestGeo = new THREE.ConeGeometry(0.06, 0.16, 5);
    const tailGeo = new THREE.BoxGeometry(0.08, 0.04, 0.42);
    const legGeo = new THREE.CylinderGeometry(0.02, 0.02, 0.28, 5);
    this._disposables.push(birdMat, crestMat, bodyGeo, crestGeo, tailGeo, legGeo);

    for (let i = 0; i < 12; i++) {
      const rr = new THREE.Group();
      const body = new THREE.Mesh(bodyGeo, birdMat);
      body.position.y = 0.34;
      const crest = new THREE.Mesh(crestGeo, crestMat);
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

    const coyoteMat = new THREE.MeshStandardMaterial({ color: '#9c8164', roughness: 0.92 });
    const cBodyGeo = new THREE.CapsuleGeometry(0.22, 0.65, 4, 7);
    cBodyGeo.rotateX(Math.PI / 2);
    const cHeadGeo = new THREE.ConeGeometry(0.16, 0.36, 6);
    cHeadGeo.rotateX(Math.PI / 2);
    const cLegGeo = new THREE.CylinderGeometry(0.045, 0.035, 0.48, 5);
    const cTailGeo = new THREE.CylinderGeometry(0.04, 0.07, 0.45, 5);
    this._disposables.push(coyoteMat, cBodyGeo, cHeadGeo, cLegGeo, cTailGeo);

    for (let i = 0; i < 8; i++) {
      const coy = new THREE.Group();
      const body = new THREE.Mesh(cBodyGeo, coyoteMat);
      body.position.y = 0.56;
      const head = new THREE.Mesh(cHeadGeo, coyoteMat);
      head.position.set(0, 0.72, 0.52);
      const tail = new THREE.Mesh(cTailGeo, coyoteMat);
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
    const beakGeo = new THREE.ConeGeometry(0.06, 0.16, 5);
    beakGeo.rotateX(Math.PI / 2);
    this._disposables.push(bodyMat, headMat, beakMat, bodyGeo, wingGeo, headGeo, beakGeo);

    for (let i = 0; i < 10; i++) {
      const eagle = new THREE.Group();
      const body = new THREE.Mesh(bodyGeo, bodyMat);
      const head = new THREE.Mesh(headGeo, headMat);
      head.position.set(0, 0.08, 0.36);
      const beak = new THREE.Mesh(beakGeo, beakMat);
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
        fleeTimer: 0,
        fleeYaw: 0,
      });
    }
  }

  _buildMountainDeer() {
    const rand = mulberry32(60606);
    const hideMat = new THREE.MeshStandardMaterial({ color: '#8a5d3b', roughness: 0.88 });
    const bellyMat = new THREE.MeshStandardMaterial({ color: '#d4c3aa', roughness: 0.9 });
    const antlerMat = new THREE.MeshStandardMaterial({ color: '#d6c8b2', roughness: 0.75 });

    const bodyGeo = new THREE.CapsuleGeometry(0.28, 0.82, 5, 8);
    bodyGeo.rotateX(Math.PI / 2);
    const tailGeo = new THREE.SphereGeometry(0.09, 6, 6);
    const neckGeo = new THREE.CylinderGeometry(0.11, 0.15, 0.52, 7);
    const headGeo = new THREE.CapsuleGeometry(0.11, 0.22, 4, 6);
    headGeo.rotateX(Math.PI / 2);
    const legGeo = new THREE.CylinderGeometry(0.055, 0.04, 0.72, 6);
    const antlerGeo = new THREE.CylinderGeometry(0.018, 0.028, 0.42, 5);
    this._disposables.push(hideMat, bellyMat, antlerMat, bodyGeo, tailGeo, neckGeo, headGeo, legGeo, antlerGeo);

    const deerZones = [
      { x: -580, z: -610 },
      { x: -840, z: -720 },
      { x: -640, z: -830 },
      { x: -830, z: -890 },
      { x: -520, z: 40 },
      { x: -660, z: 180 },
    ];

    for (let i = 0; i < 12; i++) {
      const dz = deerZones[i % deerZones.length];
      const deer = new THREE.Group();

      const body = new THREE.Mesh(bodyGeo, hideMat);
      body.position.y = 0.88;
      body.castShadow = true;

      const tail = new THREE.Mesh(tailGeo, bellyMat);
      tail.position.set(0, 0.94, -0.58);

      const neckGroup = new THREE.Group();
      neckGroup.position.set(0, 1.02, 0.44);
      const neck = new THREE.Mesh(neckGeo, hideMat);
      neck.position.set(0, 0.24, 0.08);
      neck.rotation.x = 0.32;
      const head = new THREE.Mesh(headGeo, hideMat);
      head.position.set(0, 0.48, 0.22);
      neckGroup.add(neck, head);

      if (i % 2 === 0) {
        for (const side of [-1, 1]) {
          const ant = new THREE.Mesh(antlerGeo, antlerMat);
          ant.position.set(side * 0.09, 0.68, 0.12);
          ant.rotation.z = -side * 0.38;
          ant.rotation.x = -0.2;
          neckGroup.add(ant);
        }
      }

      const legs = [];
      for (const lx of [-0.17, 0.17]) {
        for (const lz of [-0.34, 0.34]) {
          const leg = new THREE.Mesh(legGeo, hideMat);
          leg.position.set(lx, 0.36, lz);
          leg.castShadow = true;
          deer.add(leg);
          legs.push(leg);
        }
      }

      deer.add(body, tail, neckGroup);

      const dx = dz.x + (rand() - 0.5) * 45;
      const dzCoord = dz.z + (rand() - 0.5) * 45;
      deer.position.set(dx, this._sampleY(dx, dzCoord, 14.0), dzCoord);
      this.group.add(deer);

      this.deer.push({
        mesh: deer,
        neckGroup,
        legs,
        anchorX: dz.x,
        anchorZ: dz.z,
        yaw: rand() * Math.PI * 2,
        speed: 1.45 + rand() * 0.85,
        phase: rand() * Math.PI * 2,
      });
    }
  }

  _buildLeapingDolphins() {
    const rand = mulberry32(70707);
    const skinMat = new THREE.MeshPhysicalMaterial({
      color: '#5a788f',
      roughness: 0.18,
      metalness: 0.08,
      clearcoat: 0.9,
    });
    const bellyMat = new THREE.MeshStandardMaterial({ color: '#c8d6e0', roughness: 0.3 });
    const bodyGeo = new THREE.CapsuleGeometry(0.24, 1.35, 6, 10);
    bodyGeo.rotateX(Math.PI / 2);
    const snoutGeo = new THREE.ConeGeometry(0.12, 0.42, 8);
    snoutGeo.rotateX(Math.PI / 2);
    const dorsalGeo = new THREE.ConeGeometry(0.11, 0.36, 4);
    const flukeGeo = new THREE.BoxGeometry(0.68, 0.06, 0.28);
    this._disposables.push(skinMat, bellyMat, bodyGeo, snoutGeo, dorsalGeo, flukeGeo);

    for (let i = 0; i < 6; i++) {
      const dolphin = new THREE.Group();
      const body = new THREE.Mesh(bodyGeo, skinMat);
      const snout = new THREE.Mesh(snoutGeo, skinMat);
      snout.position.set(0, -0.04, 0.92);
      const dorsal = new THREE.Mesh(dorsalGeo, skinMat);
      dorsal.position.set(0, 0.3, -0.05);
      dorsal.rotation.x = -0.35;
      const fluke = new THREE.Mesh(flukeGeo, skinMat);
      fluke.position.set(0, 0, -0.95);
      dolphin.add(body, snout, dorsal, fluke);
      this.group.add(dolphin);

      this.dolphins.push({
        mesh: dolphin,
        centerX: 98 + (i % 3) * 28,
        centerZ: -200 + i * 75,
        radius: 16 + rand() * 14,
        speed: 0.42 + rand() * 0.18,
        phase: rand() * Math.PI * 2,
      });
    }
  }

  /**
   * Populates the Atlantic shelf seabed with Coral Reefs, Swaying Kelp Forests,
   * a Sunken Shipwreck, Schools of Tropical Fish, and Rising Underwater Bubbles.
   */
  _buildUnderwaterCoralKelpAndShipwreck() {
    const rand = mulberry32(81818);

    const coralPalette = ['#ff6b8b', '#ff9f43', '#f5d742', '#b967ff', '#3cf2ff', '#ff5e57'];
    const brainGeo = new THREE.DodecahedronGeometry(0.55, 1);
    const stagGeo = new THREE.CylinderGeometry(0.06, 0.12, 0.95, 6);
    const fanGeo = new THREE.CircleGeometry(0.62, 10, 0, Math.PI);
    this._disposables.push(brainGeo, stagGeo, fanGeo);

    const coralMats = coralPalette.map((c) => {
      const m = new THREE.MeshStandardMaterial({
        color: c,
        emissive: c,
        emissiveIntensity: 0.14,
        roughness: 0.72,
        side: THREE.DoubleSide,
      });
      this._disposables.push(m);
      return m;
    });

    const reefCenters = [
      { x: 76, z: -72 },
      { x: 88, z: -18 },
      { x: 96, z: 36 },
      { x: 82, z: 98 },
      { x: 102, z: 158 },
      { x: 92, z: -165 },
    ];

    for (const rc of reefCenters) {
      for (let i = 0; i < 12; i++) {
        const cx = rc.x + (rand() - 0.5) * 18;
        const cz = rc.z + (rand() - 0.5) * 18;
        const cy = this._sampleY(cx, cz, this._defaultSeabedY(cx, cz));
        const mat = coralMats[(i + Math.abs(rc.z)) % coralMats.length];

        let coralMesh;
        const kind = i % 3;
        if (kind === 0) {
          coralMesh = new THREE.Mesh(brainGeo, mat);
          const sc = 0.65 + rand() * 0.9;
          coralMesh.scale.set(sc, sc * 0.72, sc);
          coralMesh.position.set(cx, cy + 0.2 * sc, cz);
        } else if (kind === 1) {
          const stagGrp = new THREE.Group();
          for (let b = 0; b < 4; b++) {
            const branch = new THREE.Mesh(stagGeo, mat);
            branch.position.set((b - 1.5) * 0.14, 0.42, (rand() - 0.5) * 0.2);
            branch.rotation.z = (b - 1.5) * 0.28;
            branch.rotation.x = (rand() - 0.5) * 0.28;
            stagGrp.add(branch);
          }
          stagGrp.position.set(cx, cy, cz);
          coralMesh = stagGrp;
        } else {
          coralMesh = new THREE.Mesh(fanGeo, mat);
          coralMesh.position.set(cx, cy + 0.05, cz);
          coralMesh.rotation.y = rand() * Math.PI;
        }
        this.group.add(coralMesh);
        this._seabedAnchors.push({ obj: coralMesh, x: cx, z: cz, offsetY: kind === 0 ? 0.15 : 0.0 });
      }
    }

    const kelpMat = new THREE.MeshStandardMaterial({
      color: '#256b3c',
      emissive: '#0e361c',
      emissiveIntensity: 0.22,
      roughness: 0.68,
      side: THREE.DoubleSide,
    });
    const kelpGeo = new THREE.PlaneGeometry(0.42, 2.6, 1, 6);
    kelpGeo.translate(0, 1.3, 0);
    this._disposables.push(kelpMat, kelpGeo);

    for (let k = 0; k < 64; k++) {
      const kx = 74 + rand() * 52;
      const kz = -110 + rand() * 340;
      const ky = this._sampleY(kx, kz, this._defaultSeabedY(kx, kz));
      const blade = new THREE.Mesh(kelpGeo, kelpMat);
      blade.position.set(kx, ky - 0.08, kz);
      blade.rotation.y = rand() * Math.PI;
      const sc = 0.75 + rand() * 0.7;
      blade.scale.set(sc, sc, sc);
      this.group.add(blade);
      this.kelpStalks.push({
        mesh: blade,
        x: kx,
        z: kz,
        phase: rand() * Math.PI * 2,
      });
      this._seabedAnchors.push({ obj: blade, x: kx, z: kz, offsetY: -0.08 });
    }

    const sx = 104;
    const sz = 48;
    const sy = this._sampleY(sx, sz, this._defaultSeabedY(sx, sz));
    const wreck = new THREE.Group();
    wreck.name = 'SunkenShipwreck';
    wreck.position.set(sx, sy + 0.35, sz);
    wreck.rotation.set(0.14, -0.52, 0.22);

    const wreckWoodMat = new THREE.MeshStandardMaterial({ color: '#45362c', roughness: 0.94 });
    const wreckIronMat = new THREE.MeshStandardMaterial({ color: '#394148', roughness: 0.85, metalness: 0.4 });
    const chestGoldMat = new THREE.MeshStandardMaterial({
      color: '#ffd04f',
      emissive: '#ff9d1a',
      emissiveIntensity: 0.45,
      metalness: 0.8,
      roughness: 0.25,
    });
    this._disposables.push(wreckWoodMat, wreckIronMat, chestGoldMat);

    const hullFloor = new THREE.Mesh(new THREE.BoxGeometry(16.5, 0.55, 5.4), wreckWoodMat);
    wreck.add(hullFloor);

    for (const sideZ of [-2.6, 2.6]) {
      const hullWall = new THREE.Mesh(new THREE.BoxGeometry(15.2, 2.2, 0.35), wreckWoodMat);
      hullWall.position.set(0, 1.1, sideZ);
      wreck.add(hullWall);
    }
    for (let rx = -6; rx <= 6; rx += 2) {
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.28, 2.6, 5.4), wreckWoodMat);
      rib.position.set(rx, 1.2, 0);
      wreck.add(rib);
    }
    const bowProw = new THREE.Mesh(new THREE.ConeGeometry(2.7, 5.2, 4), wreckWoodMat);
    bowProw.rotation.z = -Math.PI / 2;
    bowProw.rotation.x = Math.PI / 4;
    bowProw.position.set(9.6, 1.2, 0);
    wreck.add(bowProw);

    const snappedMast = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.26, 7.2, 8), wreckWoodMat);
    snappedMast.position.set(1.5, 2.6, 0.3);
    snappedMast.rotation.z = -0.78;
    wreck.add(snappedMast);

    const anchor = new THREE.Mesh(new THREE.BoxGeometry(0.35, 1.6, 1.2), wreckIronMat);
    anchor.position.set(7.5, 0.4, 3.2);
    wreck.add(anchor);

    const treasureChest = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.75, 0.75), chestGoldMat);
    treasureChest.position.set(-2.2, 0.65, 0.5);
    wreck.add(treasureChest);

    const wreckLight = new THREE.PointLight('#48e5ff', 8, 18, 1.6);
    wreckLight.position.set(-1.5, 2.2, 0);
    wreck.add(wreckLight);

    this.group.add(wreck);
    this._seabedAnchors.push({ obj: wreck, x: sx, z: sz, offsetY: 0.35 });

    const fishColors = ['#29b6f6', '#ffee58', '#ff7043', '#ab47bc'];
    const fishGeo = new THREE.ConeGeometry(0.09, 0.34, 5);
    fishGeo.rotateX(Math.PI / 2);
    const tailFinGeo = new THREE.ConeGeometry(0.07, 0.14, 3);
    tailFinGeo.rotateX(-Math.PI / 2);
    this._disposables.push(fishGeo, tailFinGeo);

    const fishMats = fishColors.map((c) => {
      const m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.32, metalness: 0.15 });
      this._disposables.push(m);
      return m;
    });

    const schoolCenters = [
      { x: 78, z: -72 },
      { x: 96, z: 42 },
      { x: 84, z: 102 },
      { x: 94, z: -165 },
    ];
    for (let s = 0; s < schoolCenters.length; s++) {
      const sc = schoolCenters[s];
      for (let f = 0; f < 14; f++) {
        const fish = new THREE.Group();
        const mat = fishMats[(s + f) % fishMats.length];
        const body = new THREE.Mesh(fishGeo, mat);
        const tailFin = new THREE.Mesh(tailFinGeo, mat);
        tailFin.position.z = -0.2;
        fish.add(body, tailFin);
        this.group.add(fish);

        this.fishSchools.push({
          mesh: fish,
          tailFin,
          centerX: sc.x + (rand() - 0.5) * 6,
          centerZ: sc.z + (rand() - 0.5) * 6,
          radius: 3.5 + rand() * 5.5,
          depthOffset: 0.65 + rand() * 1.4,
          speed: 0.65 + rand() * 0.55,
          phase: rand() * Math.PI * 2,
        });
      }
    }

    const bubbleGeo = new THREE.SphereGeometry(0.07, 6, 6);
    const bubbleMat = new THREE.MeshBasicMaterial({
      color: '#d8f8ff',
      transparent: true,
      opacity: 0.58,
    });
    this._disposables.push(bubbleGeo, bubbleMat);

    const ventSpots = [
      { x: 104, z: 48 },
      { x: 76, z: -72 },
      { x: 88, z: -18 },
      { x: 82, z: 98 },
    ];
    for (const vs of ventSpots) {
      for (let b = 0; b < 9; b++) {
        const bub = new THREE.Mesh(bubbleGeo, bubbleMat);
        const bx = vs.x + (rand() - 0.5) * 3.5;
        const bz = vs.z + (rand() - 0.5) * 3.5;
        const floorY = this._sampleY(bx, bz, this._defaultSeabedY(bx, bz));
        bub.position.set(bx, floorY + 0.2, bz);
        this.group.add(bub);
        this.bubbles.push({
          mesh: bub,
          baseX: bx,
          baseZ: bz,
          floorY,
          phase: rand(),
          riseSpeed: 0.35 + rand() * 0.25,
        });
      }
    }
  }

  _getThreatAt(x, z, playerPos, panicRadiusSq) {
    if (this._gunfireThreat.timer > 0) {
      const gx = x - this._gunfireThreat.x;
      const gz = z - this._gunfireThreat.z;
      if (gx * gx + gz * gz < panicRadiusSq * 3.2) {
        return { dx: gx, dz: gz, multiplier: 2.6 };
      }
    }
    if (playerPos) {
      const px = x - playerPos.x;
      const pz = z - playerPos.z;
      if (px * px + pz * pz < panicRadiusSq) {
        return { dx: px, dz: pz, multiplier: 1.85 };
      }
    }
    return null;
  }

  update(dt, elapsed, context = {}) {
    const safeDt = Math.min(Math.max(dt || 0.016, 0.001), 0.05);
    const playerPos = context?.playerPos || null;
    const sampler = this._resolveSampler(context);

    if (context?.isFiring && playerPos) {
      this._gunfireThreat.x = playerPos.x;
      this._gunfireThreat.z = playerPos.z;
      this._gunfireThreat.timer = 6.0;
    } else if (this._gunfireThreat.timer > 0) {
      this._gunfireThreat.timer = Math.max(0, this._gunfireThreat.timer - safeDt);
    }

    // One-time ground snap for seabed structures once DistrictExpander registers window.__worldGroundSampler
    if (!this._seabedGrounded && typeof sampler === 'function') {
      this._seabedGrounded = true;
      for (const item of this._seabedAnchors) {
        const y = sampler(item.x, item.z, -2.5);
        if (Number.isFinite(y)) {
          item.obj.position.y = y + item.offsetY;
        }
      }
      for (const b of this.bubbles) {
        const y = sampler(b.baseX, b.baseZ, -2.5);
        if (Number.isFinite(y)) b.floorY = y;
      }
    }

    const getY = (x, z, fallback = 0) => this._sampleY(x, z, fallback, sampler);

    // 1. Alley & Dock Rats (grounded to groundSampler)
    for (const r of this.rats) {
      let spd = r.speed;
      const threat = this._getThreatAt(r.mesh.position.x, r.mesh.position.z, playerPos, 49);
      if (threat) {
        r.yaw = Math.atan2(threat.dx, threat.dz);
        spd *= threat.multiplier;
      } else if (Math.hypot(r.mesh.position.x - r.anchorX, r.mesh.position.z - r.anchorZ) > 7.5) {
        r.yaw = Math.atan2(r.anchorX - r.mesh.position.x, r.anchorZ - r.mesh.position.z);
      } else {
        r.yaw += Math.sin(elapsed * 2.1 + r.phase) * 0.9 * safeDt;
      }
      r.mesh.position.x += Math.sin(r.yaw) * spd * safeDt;
      r.mesh.position.z += Math.cos(r.yaw) * spd * safeDt;
      r.mesh.position.y = getY(r.mesh.position.x, r.mesh.position.z, r.baseY);
      r.mesh.rotation.y = r.yaw;
      r.tail.rotation.y = Math.sin(elapsed * 14 + r.phase) * 0.35;
    }

    // 2. Beach Seagulls (forward tangent heading + gunfire scatter)
    for (const g of this.gulls) {
      const threat = this._getThreatAt(g.mesh.position.x, g.mesh.position.z, playerPos, 100);
      if (threat && this._gunfireThreat.timer > 0 && g.fleeTimer <= 0) {
        g.fleeTimer = 3.8;
        g.fleeYaw = Math.atan2(threat.dx, threat.dz);
      }
      if (g.fleeTimer > 0) {
        g.fleeTimer -= safeDt;
        g.mesh.position.x += Math.sin(g.fleeYaw) * 14 * safeDt;
        g.mesh.position.z += Math.cos(g.fleeYaw) * 14 * safeDt;
        g.mesh.position.y = Math.min(28, g.mesh.position.y + 6 * safeDt);
        g.mesh.rotation.y = g.fleeYaw;
        g.mesh.rotation.z = 0;
        const flap = Math.sin(elapsed * 14 + g.phase) * 0.55;
        g.leftWing.rotation.z = flap;
        g.rightWing.rotation.z = -flap;
      } else if (g.isSoaring) {
        const ang = elapsed * g.angularSpeed + g.phase;
        const gx = g.centerX + Math.cos(ang) * g.radius;
        const gz = g.centerZ + Math.sin(ang) * g.radius;
        const gy = g.altitude + Math.sin(elapsed * 0.9 + g.phase) * 1.8;
        g.mesh.position.set(gx, gy, gz);
        g.mesh.rotation.y = -ang + (g.angularSpeed < 0 ? Math.PI : 0);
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
        g.mesh.rotation.z = 0;
        g.leftWing.rotation.z = -0.35;
        g.rightWing.rotation.z = 0.35;
      }
    }

    // 3. Coastal Pelicans (forward tangent heading + gunfire scatter)
    for (const p of this.pelicans) {
      const threat = this._getThreatAt(p.mesh.position.x, p.mesh.position.z, playerPos, 144);
      if (threat && this._gunfireThreat.timer > 0 && p.fleeTimer <= 0) {
        p.fleeTimer = 3.5;
        p.fleeYaw = Math.atan2(threat.dx, threat.dz);
      }
      if (p.fleeTimer > 0) {
        p.fleeTimer -= safeDt;
        p.mesh.position.x += Math.sin(p.fleeYaw) * 13 * safeDt;
        p.mesh.position.z += Math.cos(p.fleeYaw) * 13 * safeDt;
        p.mesh.position.y = Math.min(22, p.mesh.position.y + 4.5 * safeDt);
        p.mesh.rotation.y = p.fleeYaw;
        p.mesh.rotation.z = 0;
        const flap = Math.sin(elapsed * 9.5 + p.phase) * 0.45;
        p.leftWing.rotation.z = flap;
        p.rightWing.rotation.z = -flap;
      } else {
        const ang = elapsed * p.angularSpeed + p.phase;
        const px = p.centerX + Math.cos(ang) * p.radius;
        const pz = p.centerZ + Math.sin(ang) * p.radius;
        const py = p.altitude + Math.sin(elapsed * 0.85 + p.phase) * 0.9;
        p.mesh.position.set(px, py, pz);
        p.mesh.rotation.y = -ang + (p.angularSpeed < 0 ? Math.PI : 0);
        p.mesh.rotation.z = p.angularSpeed > 0 ? 0.16 : -0.16;
        const flap = Math.sin(elapsed * 4.2 + p.phase) * 0.32;
        p.leftWing.rotation.z = flap;
        p.rightWing.rotation.z = -flap;
      }
    }

    // 4. Sand Crabs (scatter faster toward surf on gunfire/proximity)
    for (const c of this.crabs) {
      const threat = this._getThreatAt(c.mesh.position.x, c.mesh.position.z, playerPos, 25);
      const speedMult = threat ? 2.2 : 1.0;
      const scuttle = Math.sin(elapsed * c.speed * speedMult + c.phase) * 1.8;
      c.mesh.position.x = c.baseX + (threat ? 1.5 : 0) + Math.cos(elapsed * 0.6 + c.phase) * 0.65;
      c.mesh.position.z = c.baseZ + scuttle;
      c.mesh.position.y = getY(c.mesh.position.x, c.mesh.position.z, 0.0);
    }

    // 5. Desert Roadrunners
    for (const rr of this.roadrunners) {
      let spd = rr.speed;
      const threat = this._getThreatAt(rr.mesh.position.x, rr.mesh.position.z, playerPos, 144);
      if (threat) {
        rr.yaw = Math.atan2(threat.dx, threat.dz);
        spd *= threat.multiplier;
      } else if (Math.hypot(rr.mesh.position.x - rr.anchorX, rr.mesh.position.z - rr.anchorZ) > 36) {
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

    // 6. Desert Coyotes
    for (const coy of this.coyotes) {
      let spd = coy.speed;
      const threat = this._getThreatAt(coy.mesh.position.x, coy.mesh.position.z, playerPos, 225);
      if (threat) {
        coy.yaw = Math.atan2(threat.dx, threat.dz);
        spd *= threat.multiplier;
      } else if (Math.hypot(coy.mesh.position.x - coy.anchorX, coy.mesh.position.z - coy.anchorZ) > 48) {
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

    // 7. Grazing Mountain Deer (grounded via groundSampler + gunfire flee)
    for (const d of this.deer) {
      let spd = d.speed;
      const threat = this._getThreatAt(d.mesh.position.x, d.mesh.position.z, playerPos, 256);
      let isGrazing = false;
      if (threat) {
        d.yaw = Math.atan2(threat.dx, threat.dz);
        spd *= threat.multiplier * 1.4;
      } else if (Math.hypot(d.mesh.position.x - d.anchorX, d.mesh.position.z - d.anchorZ) > 46) {
        d.yaw = Math.atan2(d.anchorX - d.mesh.position.x, d.anchorZ - d.mesh.position.z);
      } else if (Math.sin(elapsed * 0.35 + d.phase) > 0.2) {
        isGrazing = true;
        spd = 0;
      } else {
        d.yaw += Math.sin(elapsed * 0.65 + d.phase) * 0.55 * safeDt;
      }

      if (spd > 0) {
        d.mesh.position.x += Math.sin(d.yaw) * spd * safeDt;
        d.mesh.position.z += Math.cos(d.yaw) * spd * safeDt;
      }
      d.mesh.position.y = getY(d.mesh.position.x, d.mesh.position.z, d.mesh.position.y);
      d.mesh.rotation.y = d.yaw;

      d.neckGroup.rotation.x = isGrazing ? 0.82 + Math.sin(elapsed * 2.4 + d.phase) * 0.14 : 0.05;
      const gait = spd > 0 ? Math.sin(elapsed * (spd > 2.5 ? 11 : 5) + d.phase) * 0.42 : 0;
      d.legs[0].rotation.x = gait;
      d.legs[1].rotation.x = -gait;
      d.legs[2].rotation.x = -gait;
      d.legs[3].rotation.x = gait;
    }

    // 8. Mountain Eagles (forward tangent heading + gunfire scatter)
    for (const e of this.eagles) {
      const threat = this._getThreatAt(e.mesh.position.x, e.mesh.position.z, playerPos, 256);
      if (threat && this._gunfireThreat.timer > 0 && e.fleeTimer <= 0) {
        e.fleeTimer = 4.0;
        e.fleeYaw = Math.atan2(threat.dx, threat.dz);
      }
      if (e.fleeTimer > 0) {
        e.fleeTimer -= safeDt;
        e.mesh.position.x += Math.sin(e.fleeYaw) * 18 * safeDt;
        e.mesh.position.z += Math.cos(e.fleeYaw) * 18 * safeDt;
        e.mesh.position.y = Math.min(120, e.mesh.position.y + 5 * safeDt);
        e.mesh.rotation.y = e.fleeYaw;
        e.mesh.rotation.z = 0;
        const wingBeat = Math.sin(elapsed * 6.5 + e.phase) * 0.35;
        e.leftWing.rotation.z = wingBeat;
        e.rightWing.rotation.z = -wingBeat;
      } else {
        const ang = elapsed * e.angularSpeed + e.phase;
        const ex = e.centerX + Math.cos(ang) * e.radius;
        const ez = e.centerZ + Math.sin(ang) * e.radius;
        const ey = e.altitude + Math.sin(elapsed * 0.45 + e.phase) * 4.5;
        e.mesh.position.set(ex, ey, ez);
        e.mesh.rotation.y = -ang + (e.angularSpeed < 0 ? Math.PI : 0);
        e.mesh.rotation.z = e.angularSpeed > 0 ? 0.28 : -0.28;
        const wingBeat = Math.sin(elapsed * 2.4 + e.phase) * 0.22;
        e.leftWing.rotation.z = wingBeat;
        e.rightWing.rotation.z = -wingBeat;
      }
    }

    // 9. Leaping Dolphins (forward tangent heading)
    for (const dol of this.dolphins) {
      const ang = elapsed * dol.speed + dol.phase;
      const dx = dol.centerX + Math.cos(ang) * dol.radius;
      const dz = dol.centerZ + Math.sin(ang) * dol.radius;
      const arc = Math.sin(elapsed * 1.45 + dol.phase);
      const dy = arc > 0 ? -0.45 + Math.pow(arc, 0.75) * 2.6 : -0.75 + arc * 0.55;
      dol.mesh.position.set(dx, dy, dz);
      dol.mesh.rotation.y = -ang + (dol.speed < 0 ? Math.PI : 0);
      dol.mesh.rotation.x = -Math.cos(elapsed * 1.45 + dol.phase) * 0.55;
    }

    // 10. Swaying Kelp, Tropical Fish Schools (forward tangent heading) & Rising Bubbles
    for (const k of this.kelpStalks) {
      k.mesh.rotation.z = Math.sin(elapsed * 1.35 + k.phase) * 0.16;
      k.mesh.rotation.x = Math.cos(elapsed * 1.05 + k.phase) * 0.12;
    }

    for (const f of this.fishSchools) {
      const ang = elapsed * f.speed + f.phase;
      const fx = f.centerX + Math.cos(ang) * f.radius;
      const fz = f.centerZ + Math.sin(ang) * f.radius;
      const bedY = getY(fx, fz, -2.5);
      const fy = Math.min(-0.55, bedY + f.depthOffset + Math.sin(elapsed * 1.8 + f.phase) * 0.24);
      f.mesh.position.set(fx, fy, fz);
      f.mesh.rotation.y = -ang + (f.speed < 0 ? Math.PI : 0);
      f.tailFin.rotation.y = Math.sin(elapsed * 14 + f.phase) * 0.45;
    }

    for (const b of this.bubbles) {
      const prog = (elapsed * b.riseSpeed + b.phase) % 1;
      const topY = -0.26;
      const curY = THREE.MathUtils.lerp(b.floorY + 0.15, topY, prog);
      b.mesh.position.set(
        b.baseX + Math.sin(elapsed * 2.8 + b.phase * 8) * 0.16,
        curY,
        b.baseZ + Math.cos(elapsed * 2.4 + b.phase * 8) * 0.16
      );
    }
  }

  dispose() {
    if (typeof window !== 'undefined') {
      window.removeEventListener('vice:gunshot', this._onGunshot);
      window.removeEventListener('vice:explosion', this._onGunshot);
    }
    for (const d of this._disposables) d.dispose?.();
    this._disposables.length = 0;
    this.group.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose?.();
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        mats.forEach((m) => m?.dispose?.());
      }
    });
    this.scene.remove(this.group);
  }
}
