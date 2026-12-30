import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { WORLD } from './WorldLayout.js';
import {
  createFacadeWindowTextures,
  createNeonSignTexture,
  createBoardwalkTextures,
  createPlazaTileTextures,
  createWetAsphaltTextures,
} from './ProceduralTextures.js';

/**
 * Expands the 250m Ocean Drive slice into a connected 600m x 600m 3-district world:
 * 1. Ocean Drive Beachfront (core strip + extended north/south boulevard)
 * 2. Downtown Vice Neon Plaza (glass skyscrapers, central illuminated fountain, multi-level parking garage)
 * 3. Vice Harbor & Yacht Marina (wooden piers, moored animated luxury yachts, waterfront yacht club)
 */
export class DistrictExpander {
  constructor(scene, physicsWorld, { maxAnisotropy = 8 } = {}) {
    this.scene = scene;
    this.physicsWorld = physicsWorld;
    this.maxAnisotropy = maxAnisotropy;

    this.group = new THREE.Group();
    this.group.name = 'DistrictExpander600m';
    this.scene.add(this.group);

    this.bounds = {
      minX: -285,
      maxX: 155,
      minZ: -285,
      maxZ: 285,
    };

    this.cameraOccluders = [];
    this.obstacles = [];
    this.yachts = [];
    this.fountainRing = null;
    this.fountainWater = null;
    this.dockZones = [
      { minX: 12, maxX: 56, minZ: -264, maxZ: -132, y: 0.28 },
      { minX: 54, maxX: 142, minZ: -171, maxZ: -165, y: 0.42 },
      { minX: 54, maxX: 142, minZ: -198, maxZ: -192, y: 0.42 },
      { minX: 54, maxX: 142, minZ: -225, maxZ: -219, y: 0.42 },
      { minX: 54, maxX: 142, minZ: -252, maxZ: -246, y: 0.42 },
    ];

    this._buildTextures();
    this._buildRoadGrid();
    this._buildDowntownVicePlaza();
    this._buildViceHarborMarina();
    this._buildExpandedPerimeterBounds();
  }

  _buildTextures() {
    this.asphaltTex = createWetAsphaltTextures(this.maxAnisotropy);
    this.plazaTex = createPlazaTileTextures(this.maxAnisotropy);
    this.boardwalkTex = createBoardwalkTextures(this.maxAnisotropy);
    this.towerWinTex = createFacadeWindowTextures({
      cols: 10,
      rows: 18,
      frameColor: '#1f2336',
      seed: 414,
    });
  }

  _buildRoadGrid() {
    const avenueMat = new THREE.MeshStandardMaterial({
      map: this.asphaltTex.map,
      roughnessMap: this.asphaltTex.roughnessMap,
      normalMap: this.asphaltTex.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughness: 1.0,
      metalness: 0.08,
      envMapIntensity: 1.3,
    });

    const addRoadSegment = (x, z, w, l, rotY = 0) => {
      const geo = new THREE.PlaneGeometry(w, l);
      geo.rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(geo, avenueMat);
      mesh.position.set(x, 0.008, z);
      mesh.rotation.y = rotY;
      mesh.receiveShadow = true;
      this.group.add(mesh);
    };

    addRoadSegment(-145, 0, 18, 520, 0);
    addRoadSegment(-230, 0, 16, 460, 0);
    addRoadSegment(-95, -140, 16, 300, Math.PI / 2);
    addRoadSegment(-115, 140, 16, 260, Math.PI / 2);

    const sideRoadMat = new THREE.MeshStandardMaterial({
      color: '#2c3038',
      roughness: 0.72,
      metalness: 0.05,
      normalMap: this.asphaltTex.normalMap,
      normalScale: new THREE.Vector2(0.65, 0.65),
    });
    for (const sz of WORLD.sideStreetsZ) {
      const seg = new THREE.Mesh(new THREE.PlaneGeometry(140, 11.5), sideRoadMat);
      seg.rotation.x = -Math.PI / 2;
      seg.position.set(-168, 0.007, sz);
      seg.receiveShadow = true;
      this.group.add(seg);
    }

    const harborPad = new THREE.Mesh(new THREE.PlaneGeometry(34, 24), sideRoadMat);
    harborPad.rotation.x = -Math.PI / 2;
    harborPad.position.set(32, 0.009, -140);
    harborPad.receiveShadow = true;
    this.group.add(harborPad);
  }

  _buildDowntownVicePlaza() {
    const plazaMat = new THREE.MeshStandardMaterial({
      map: this.plazaTex.map,
      roughnessMap: this.plazaTex.roughnessMap,
      normalMap: this.plazaTex.normalMap,
      normalScale: new THREE.Vector2(0.6, 0.6),
      roughness: 0.85,
      metalness: 0.06,
    });
    const plaza = new THREE.Mesh(new THREE.BoxGeometry(46, 0.16, 48), plazaMat);
    plaza.position.set(-182, 0.08, 0);
    plaza.receiveShadow = true;
    this.group.add(plaza);

    const fountain = new THREE.Group();
    fountain.position.set(-182, 0.16, 0);
    const stoneMat = new THREE.MeshStandardMaterial({ color: '#e6ddd4', roughness: 0.65 });
    const basin = new THREE.Mesh(new THREE.CylinderGeometry(6.8, 7.2, 0.65, 24), stoneMat);
    basin.position.y = 0.325;
    basin.castShadow = true;
    basin.receiveShadow = true;
    fountain.add(basin);

    this.fountainWater = new THREE.Mesh(
      new THREE.CylinderGeometry(6.2, 6.2, 0.52, 24),
      new THREE.MeshPhysicalMaterial({
        color: '#22d4e8',
        emissive: '#0d6e8c',
        emissiveIntensity: 0.55,
        roughness: 0.08,
        metalness: 0.1,
        clearcoat: 0.9,
      })
    );
    this.fountainWater.position.y = 0.38;
    fountain.add(this.fountainWater);

    const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 1.4, 4.4, 8), stoneMat);
    spire.position.y = 2.2;
    spire.castShadow = true;
    fountain.add(spire);

    this.fountainRing = new THREE.Mesh(
      new THREE.TorusGeometry(2.6, 0.12, 8, 28),
      new THREE.MeshBasicMaterial({ color: new THREE.Color('#3cf2ff').multiplyScalar(1.6) })
    );
    this.fountainRing.rotation.x = Math.PI / 2;
    this.fountainRing.position.y = 1.65;
    fountain.add(this.fountainRing);

    const fLight = new THREE.PointLight('#3cf2ff', 16, 26, 1.6);
    fLight.position.set(0, 2.8, 0);
    fountain.add(fLight);
    this.group.add(fountain);
    this.obstacles.push({ x: -182, z: 0, radius: 7.4 });

    const fBody = new CANNON.Body({ mass: 0 });
    fBody.addShape(new CANNON.Cylinder(7.1, 7.1, 1.4, 16));
    fBody.position.set(-182, 0.7, 0);
    this.physicsWorld.addBody(fBody);

    const glassTowerMat = new THREE.MeshPhysicalMaterial({
      map: this.towerWinTex.map,
      emissiveMap: this.towerWinTex.emissiveMap,
      emissive: new THREE.Color('#ffd0a8'),
      emissiveIntensity: 0.85,
      roughnessMap: this.towerWinTex.roughnessMap,
      roughness: 1.0,
      metalness: 0.25,
      clearcoat: 0.85,
      clearcoatRoughness: 0.08,
      reflectivity: 0.94,
      envMapIntensity: 1.55,
    });
    const concreteFrameMat = new THREE.MeshStandardMaterial({ color: '#2b283a', roughness: 0.75 });

    const towers = [
      { x: -112, z: -30, w: 28, d: 28, h: 66, neon: '#3cf2ff' },
      { x: -112, z: 28, w: 28, d: 26, h: 78, neon: '#ff4eb8' },
      { x: -112, z: 96, w: 28, d: 28, h: 58, neon: '#ff9f43' },
      { x: -182, z: -96, w: 30, d: 34, h: 86, neon: '#3cf2ff' },
      { x: -182, z: 96, w: 30, d: 34, h: 72, neon: '#ff4eb8' },
      { x: -262, z: -56, w: 30, d: 32, h: 92, neon: '#36f5ff' },
      { x: -262, z: 48, w: 30, d: 34, h: 68, neon: '#ff49b0' },
      { x: -182, z: -188, w: 32, d: 34, h: 64, neon: '#ffba52' },
    ];

    for (const tw of towers) {
      const grp = new THREE.Group();
      grp.position.set(tw.x, 0, tw.z);

      const podium = new THREE.Mesh(new THREE.BoxGeometry(tw.d, 10, tw.w), concreteFrameMat);
      podium.position.y = 5;
      podium.castShadow = true;
      podium.receiveShadow = true;
      grp.add(podium);

      const shaft = new THREE.Mesh(new THREE.BoxGeometry(tw.d * 0.86, tw.h - 10, tw.w * 0.86), glassTowerMat);
      shaft.position.y = 10 + (tw.h - 10) * 0.5;
      shaft.castShadow = true;
      shaft.receiveShadow = true;
      grp.add(shaft);
      this.cameraOccluders.push(podium, shaft);

      const crown = new THREE.Mesh(new THREE.BoxGeometry(tw.d * 0.65, 5, tw.w * 0.65), concreteFrameMat);
      crown.position.y = tw.h + 2.5;
      grp.add(crown);

      const neonBand = new THREE.Mesh(
        new THREE.BoxGeometry(tw.d * 0.88, 0.55, tw.w * 0.88),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(tw.neon).multiplyScalar(1.55) })
      );
      neonBand.position.y = tw.h - 0.5;
      grp.add(neonBand);

      this.group.add(grp);

      const tBody = new CANNON.Body({ mass: 0 });
      tBody.addShape(new CANNON.Box(new CANNON.Vec3(tw.d * 0.5, tw.h * 0.5, tw.w * 0.5)));
      tBody.position.set(tw.x, tw.h * 0.5, tw.z);
      this.physicsWorld.addBody(tBody);
    }

    const garage = new THREE.Group();
    garage.position.set(-112, 0, -104);
    const slabMat = new THREE.MeshStandardMaterial({ color: '#8f96a2', roughness: 0.88 });
    const darkDeckMat = new THREE.MeshStandardMaterial({ color: '#2b2f38', roughness: 0.9 });

    for (let lvl = 0; lvl < 4; lvl++) {
      const y = lvl * 3.8;
      const slab = new THREE.Mesh(new THREE.BoxGeometry(26, 0.45, 24), slabMat);
      slab.position.y = y + 0.22;
      slab.castShadow = true;
      slab.receiveShadow = true;
      garage.add(slab);

      if (lvl < 3) {
        const parapet = new THREE.Mesh(new THREE.BoxGeometry(26.2, 1.05, 0.35), slabMat);
        parapet.position.set(0, y + 0.95, 12);
        garage.add(parapet);

        const interiorShadow = new THREE.Mesh(new THREE.BoxGeometry(24.5, 3.1, 22.5), darkDeckMat);
        interiorShadow.position.y = y + 1.9;
        garage.add(interiorShadow);
      }
    }

    for (const px of [-12.2, 0, 12.2]) {
      for (const pz of [-11.5, 11.5]) {
        const col = new THREE.Mesh(new THREE.BoxGeometry(0.75, 12, 0.75), slabMat);
        col.position.set(px, 6, pz);
        garage.add(col);
      }
    }

    const pSignTex = createNeonSignTexture('PARKING', {
      subtext: 'DOWNTOWN GARAGE',
      color: '#3cf2ff',
      accentColor: '#ff4eb8',
    });
    const pSign = new THREE.Mesh(
      new THREE.PlaneGeometry(8.2, 2.2),
      new THREE.MeshBasicMaterial({ map: pSignTex, color: new THREE.Color(1.4, 1.4, 1.4) })
    );
    pSign.position.set(0, 4.6, 12.35);
    garage.add(pSign);

    this.group.add(garage);
    this.cameraOccluders.push(garage);

    const gBody = new CANNON.Body({ mass: 0 });
    gBody.addShape(new CANNON.Box(new CANNON.Vec3(13, 6, 12)));
    gBody.position.set(-112, 6, -104);
    this.physicsWorld.addBody(gBody);
  }

  _buildViceHarborMarina() {
    const deckMat = new THREE.MeshStandardMaterial({
      map: this.boardwalkTex.map,
      roughnessMap: this.boardwalkTex.roughnessMap,
      normalMap: this.boardwalkTex.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughness: 0.86,
      metalness: 0.04,
    });

    const prom = new THREE.Mesh(new THREE.BoxGeometry(44, 0.28, 132), deckMat);
    prom.position.set(34, 0.14, -198);
    prom.receiveShadow = true;
    prom.castShadow = true;
    this.group.add(prom);

    const pierZs = [-168, -195, -222, -249];
    const pilingGeo = new THREE.CylinderGeometry(0.18, 0.2, 2.6, 8);
    const pilingMat = new THREE.MeshStandardMaterial({ color: '#543c2c', roughness: 0.92 });
    const pilingMatrices = [];
    const dummy = new THREE.Object3D();

    for (const pz of pierZs) {
      const pier = new THREE.Mesh(new THREE.BoxGeometry(88, 0.42, 6.0), deckMat);
      pier.position.set(98, 0.21, pz);
      pier.receiveShadow = true;
      pier.castShadow = true;
      this.group.add(pier);

      for (let px = 58; px <= 140; px += 10) {
        for (const side of [-2.85, 2.85]) {
          dummy.position.set(px, 0.55, pz + side);
          dummy.rotation.set(0, 0, 0);
          dummy.updateMatrix();
          pilingMatrices.push(dummy.matrix.clone());
        }
      }
    }
    const pilings = new THREE.InstancedMesh(pilingGeo, pilingMat, pilingMatrices.length);
    pilings.castShadow = true;
    for (let i = 0; i < pilingMatrices.length; i++) pilings.setMatrixAt(i, pilingMatrices[i]);
    pilings.instanceMatrix.needsUpdate = true;
    this.group.add(pilings);

    const club = new THREE.Group();
    club.position.set(24, 0.28, -176);
    const clubBody = new THREE.Mesh(
      new THREE.BoxGeometry(16, 8.5, 24),
      new THREE.MeshStandardMaterial({ color: '#f2e8f2', roughness: 0.72 })
    );
    clubBody.position.y = 4.25;
    clubBody.castShadow = true;
    clubBody.receiveShadow = true;
    club.add(clubBody);
    this.cameraOccluders.push(clubBody);

    const clubNeon = new THREE.Mesh(
      new THREE.BoxGeometry(16.3, 0.28, 24.3),
      new THREE.MeshBasicMaterial({ color: new THREE.Color('#3cf2ff').multiplyScalar(1.55) })
    );
    clubNeon.position.y = 8.4;
    club.add(clubNeon);

    const clubSignTex = createNeonSignTexture('MARINA BAY', {
      subtext: 'YACHT CLUB',
      color: '#ff4eb8',
      accentColor: '#3cf2ff',
    });
    const clubSign = new THREE.Mesh(
      new THREE.PlaneGeometry(11.5, 3.0),
      new THREE.MeshBasicMaterial({ map: clubSignTex, color: new THREE.Color(1.45, 1.45, 1.45) })
    );
    clubSign.position.set(8.15, 6.2, 0);
    clubSign.rotation.y = Math.PI / 2;
    club.add(clubSign);

    const clubLight = new THREE.PointLight('#ff4eb8', 18, 36, 1.5);
    clubLight.position.set(12, 4.5, 0);
    club.add(clubLight);
    this.group.add(club);

    const cBody = new CANNON.Body({ mass: 0 });
    cBody.addShape(new CANNON.Box(new CANNON.Vec3(8, 4.25, 12)));
    cBody.position.set(24, 4.5, -176);
    this.physicsWorld.addBody(cBody);

    const hullMat = new THREE.MeshPhysicalMaterial({
      color: '#f5f4f8',
      roughness: 0.18,
      metalness: 0.08,
      clearcoat: 0.9,
      clearcoatRoughness: 0.08,
    });
    const cabinGlassMat = new THREE.MeshPhysicalMaterial({
      color: '#122230',
      roughness: 0.06,
      metalness: 0.25,
      clearcoat: 1.0,
    });
    const teakMat = new THREE.MeshStandardMaterial({ color: '#9c6e44', roughness: 0.78 });
    const accentStripeMat = new THREE.MeshStandardMaterial({ color: '#1b6ca8', roughness: 0.25 });

    const yachtSpecs = [
      { x: 96, z: -181, yaw: 0, phase: 0.0 },
      { x: 108, z: -209, yaw: Math.PI, phase: 1.4 },
      { x: 92, z: -236, yaw: 0, phase: 2.7 },
      { x: 112, z: -262, yaw: Math.PI, phase: 4.1 },
    ];

    for (const ys of yachtSpecs) {
      const yacht = new THREE.Group();
      yacht.position.set(ys.x, 0.15, ys.z);
      yacht.rotation.y = ys.yaw;

      const hull = new THREE.Mesh(new THREE.BoxGeometry(24, 2.4, 6.2), hullMat);
      hull.position.y = 0.8;
      hull.castShadow = true;
      yacht.add(hull);

      const bow = new THREE.Mesh(new THREE.ConeGeometry(3.2, 7.0, 4), hullMat);
      bow.rotation.z = -Math.PI / 2;
      bow.rotation.x = Math.PI / 4;
      bow.scale.set(0.65, 1, 1.32);
      bow.position.set(15.2, 0.95, 0);
      bow.castShadow = true;
      yacht.add(bow);

      const stripe = new THREE.Mesh(new THREE.BoxGeometry(24.2, 0.35, 6.3), accentStripeMat);
      stripe.position.y = 1.65;
      yacht.add(stripe);

      const aftDeck = new THREE.Mesh(new THREE.BoxGeometry(23, 0.12, 5.6), teakMat);
      aftDeck.position.y = 2.02;
      yacht.add(aftDeck);

      const superstructure = new THREE.Mesh(new THREE.BoxGeometry(13.5, 2.2, 4.8), hullMat);
      superstructure.position.set(1.5, 3.1, 0);
      superstructure.castShadow = true;
      yacht.add(superstructure);

      const bridgeGlass = new THREE.Mesh(new THREE.BoxGeometry(12.2, 1.15, 5.0), cabinGlassMat);
      bridgeGlass.position.set(2.0, 3.25, 0);
      yacht.add(bridgeGlass);

      const flybridge = new THREE.Mesh(new THREE.BoxGeometry(8.5, 1.1, 3.8), hullMat);
      flybridge.position.set(0.5, 4.75, 0);
      yacht.add(flybridge);

      const radar = new THREE.Mesh(
        new THREE.TorusGeometry(1.4, 0.16, 6, 14, Math.PI),
        hullMat
      );
      radar.position.set(-1.5, 5.3, 0);
      yacht.add(radar);

      this.group.add(yacht);
      this.yachts.push({ mesh: yacht, baseY: 0.15, phase: ys.phase });
    }
  }

  _buildExpandedPerimeterBounds() {
    const b = this.bounds;
    const makeWall = (x, y, z, hx, hy, hz) => {
      const body = new CANNON.Body({ mass: 0 });
      body.addShape(new CANNON.Box(new CANNON.Vec3(hx, hy, hz)));
      body.position.set(x, y, z);
      this.physicsWorld.addBody(body);
    };
    makeWall(-60, 4, b.minZ - 2, 260, 4, 2);
    makeWall(-60, 4, b.maxZ + 2, 260, 4, 2);
    makeWall(b.maxX + 2, 4, 0, 2, 4, 300);
    makeWall(b.minX - 2, 4, 0, 2, 4, 300);
  }

  sampleGroundHeight(x, z) {
    for (const d of this.dockZones) {
      if (x >= d.minX && x <= d.maxX && z >= d.minZ && z <= d.maxZ) {
        return d.y;
      }
    }
    if (x >= -205 && x <= -159 && z >= -24 && z <= 24) {
      return 0.16;
    }
    if (z >= -125 && z <= 125) {
      if (x >= WORLD.boardwalkInnerX && x <= WORLD.boardwalkOuterX) return WORLD.boardwalkY;
      if (x > WORLD.boardwalkOuterX) {
        const t = Math.min(1, (x - WORLD.boardwalkOuterX) / 52);
        return 0.22 * (1 - t) - 0.55 * t;
      }
      if (Math.abs(x) >= WORLD.roadHalfWidth && Math.abs(x) < 40) return WORLD.curbHeight;
    }
    return 0.0;
  }

  getDistrictAt(x, z) {
    if (x >= 12 && z <= -130) return 'VICE HARBOR MARINA';
    if (x <= -42) return 'DOWNTOWN VICE PLAZA';
    return 'OCEAN DRIVE';
  }

  getTrafficLoops() {
    return [
      [
        { x: 4.8, z: 136 },
        { x: 4.8, z: -136 },
        { x: -149.5, z: -136 },
        { x: -149.5, z: 136 },
      ],
      [
        { x: -4.8, z: -144 },
        { x: -4.8, z: 144 },
        { x: -140.5, z: 144 },
        { x: -140.5, z: -144 },
      ],
      [
        { x: 32, z: -144 },
        { x: -226, z: -144 },
        { x: -226, z: 136 },
        { x: -149.5, z: 136 },
        { x: -149.5, z: -136 },
        { x: 32, z: -136 },
      ],
    ];
  }

  update(dt, elapsed) {
    void dt;
    for (const y of this.yachts) {
      y.mesh.position.y = y.baseY + Math.sin(elapsed * 1.15 + y.phase) * 0.14;
      y.mesh.rotation.z = Math.sin(elapsed * 0.9 + y.phase) * 0.018;
      y.mesh.rotation.x = Math.cos(elapsed * 0.75 + y.phase) * 0.01;
    }
    if (this.fountainRing) {
      this.fountainRing.rotation.z = elapsed * 0.8;
      this.fountainRing.position.y = 1.65 + Math.sin(elapsed * 2.2) * 0.12;
    }
  }

  dispose() {
    this.group.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        mats.forEach((m) => m.dispose());
      }
    });
    this.scene.remove(this.group);
  }
}