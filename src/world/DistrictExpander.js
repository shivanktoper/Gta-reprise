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
 * 1. Ocean Drive Beachfront
 * 2. Downtown Vice Neon Plaza (hollow garage, lit sub-floor & outer lots, grounded stone fountain at y=0)
 * 3. Vice Harbor & Yacht Marina (horizontal Pier 2 safety railings, stepped Yacht Club plinth,
 *    and refined waterline-hull yachts with zero floating fin artifacts)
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
    this.boxObstacles = [];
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
    this._buildDowntownUrbanGrounds();
    this._buildDowntownVicePlaza();
    this._buildViceHarborMarina();
    this._buildExpandedPerimeterBounds();
  }

  _registerBoxCollider(centerX, centerZ, halfW, halfD) {
    this.boxObstacles.push({
      x: centerX,
      z: centerZ,
      halfW,
      halfD,
      minX: centerX - halfW,
      maxX: centerX + halfW,
      minZ: centerZ - halfD,
      maxZ: centerZ + halfD,
    });

    const step = 3.2;
    const r = 1.6;
    const ixMin = centerX - halfW + r;
    const ixMax = centerX + halfW - r;
    const izMin = centerZ - halfD + r;
    const izMax = centerZ + halfD - r;
    if (ixMax <= ixMin || izMax <= izMin) {
      this.obstacles.push({ x: centerX, z: centerZ, radius: Math.max(halfW, halfD) });
      return;
    }
    for (let z = izMin; z <= izMax + 0.01; z += step) {
      this.obstacles.push({ x: ixMin, z, radius: r });
      this.obstacles.push({ x: ixMax, z, radius: r });
    }
    for (let x = ixMin + step; x < ixMax - 0.01; x += step) {
      this.obstacles.push({ x, z: izMin, radius: r });
      this.obstacles.push({ x, z: izMax, radius: r });
    }
  }

  _smoothPuddleMaps(texBundle) {
    if (!texBundle?.map?.image || !texBundle?.roughnessMap?.image) return;

    const size = 512;
    const sheetField = new Float32Array(size * size);
    const hash = (ix, iy) => {
      const n = Math.sin(ix * 127.1 + iy * 311.7) * 43758.5453;
      return n - Math.floor(n);
    };
    const vNoise = (x, y, freq) => {
      const fx = x * freq;
      const fy = y * freq;
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      const tx = fx - x0;
      const ty = fy - y0;
      const sx = tx * tx * (3 - 2 * tx);
      const sy = ty * ty * (3 - 2 * ty);
      const p00 = hash(x0 % freq, y0 % freq);
      const p10 = hash((x0 + 1) % freq, y0 % freq);
      const p01 = hash(x0 % freq, (y0 + 1) % freq);
      const p11 = hash((x0 + 1) % freq, (y0 + 1) % freq);
      return (p00 * (1 - sx) + p10 * sx) * (1 - sy) + (p01 * (1 - sx) + p11 * sx) * sy;
    };

    for (let y = 0; y < size; y++) {
      const ny = y / size;
      for (let x = 0; x < size; x++) {
        const nx = x / size;
        const n =
          vNoise(nx, ny, 3) * 0.58 +
          vNoise(nx, ny, 6) * 0.28 +
          vNoise(nx, ny, 12) * 0.14;
        sheetField[y * size + x] = THREE.MathUtils.smoothstep(n, 0.28, 0.76);
      }
    }

    const mapCanvas = document.createElement('canvas');
    mapCanvas.width = size;
    mapCanvas.height = size;
    const mCtx = mapCanvas.getContext('2d');
    mCtx.drawImage(texBundle.map.image, 0, 0, size, size);
    const mImg = mCtx.getImageData(0, 0, size, size);

    const roughCanvas = document.createElement('canvas');
    roughCanvas.width = size;
    roughCanvas.height = size;
    const rCtx = roughCanvas.getContext('2d');
    rCtx.drawImage(texBundle.roughnessMap.image, 0, 0, size, size);
    const rImg = rCtx.getImageData(0, 0, size, size);

    for (let i = 0; i < size * size; i++) {
      const p = i * 4;
      const sheet = sheetField[i];
      const r = mImg.data[p];
      const g = mImg.data[p + 1];
      const b = mImg.data[p + 2];
      const lum = (r + g + b) / 3;

      if (lum < 120) {
        const targetBase = 48 - sheet * 8;
        mImg.data[p] = Math.round(THREE.MathUtils.lerp(Math.max(r, 38), targetBase, 0.58));
        mImg.data[p + 1] = Math.round(THREE.MathUtils.lerp(Math.max(g, 41), targetBase + 3, 0.58));
        mImg.data[p + 2] = Math.round(THREE.MathUtils.lerp(Math.max(b, 48), targetBase + 9, 0.58));
      }

      const oldRough = rImg.data[p] / 255;
      const smoothRough = THREE.MathUtils.lerp(0.6, 0.2, sheet);
      const blended = THREE.MathUtils.clamp(THREE.MathUtils.lerp(oldRough, smoothRough, 0.78), 0.18, 0.72);
      const rByte = Math.round(blended * 255);
      rImg.data[p] = rByte;
      rImg.data[p + 1] = rByte;
      rImg.data[p + 2] = rByte;
    }

    mCtx.putImageData(mImg, 0, 0);
    rCtx.putImageData(rImg, 0, 0);

    const newMap = new THREE.CanvasTexture(mapCanvas);
    newMap.colorSpace = THREE.SRGBColorSpace;
    newMap.wrapS = texBundle.map.wrapS;
    newMap.wrapT = texBundle.map.wrapT;
    newMap.repeat.copy(texBundle.map.repeat);
    newMap.anisotropy = this.maxAnisotropy;

    const newRough = new THREE.CanvasTexture(roughCanvas);
    newRough.wrapS = texBundle.roughnessMap.wrapS;
    newRough.wrapT = texBundle.roughnessMap.wrapT;
    newRough.repeat.copy(texBundle.roughnessMap.repeat);
    newRough.anisotropy = this.maxAnisotropy;

    texBundle.map.dispose();
    texBundle.roughnessMap.dispose();
    texBundle.map = newMap;
    texBundle.roughnessMap = newRough;
  }

  _buildTextures() {
    this.asphaltTex = createWetAsphaltTextures(this.maxAnisotropy);
    this._smoothPuddleMaps(this.asphaltTex);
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
    const sideRoadMat = new THREE.MeshStandardMaterial({
      color: '#2c3038',
      roughness: 0.72,
      metalness: 0.05,
      normalMap: this.asphaltTex.normalMap,
      normalScale: new THREE.Vector2(0.65, 0.65),
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    const avenueMat = new THREE.MeshStandardMaterial({
      map: this.asphaltTex.map,
      roughnessMap: this.asphaltTex.roughnessMap,
      normalMap: this.asphaltTex.normalMap,
      normalScale: new THREE.Vector2(0.8, 0.8),
      roughness: 1.0,
      metalness: 0.06,
      envMapIntensity: 1.1,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });

    const padMat = new THREE.MeshStandardMaterial({
      color: '#30343d',
      roughness: 0.68,
      metalness: 0.06,
      normalMap: this.asphaltTex.normalMap,
      normalScale: new THREE.Vector2(0.65, 0.65),
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });

    for (const sz of WORLD.sideStreetsZ) {
      const seg = new THREE.Mesh(new THREE.PlaneGeometry(140, 11.5), sideRoadMat);
      seg.rotation.x = -Math.PI / 2;
      seg.position.set(-178, 0.005, sz);
      seg.receiveShadow = true;
      this.group.add(seg);
    }

    const addAvenue = (x, z, w, l, rotY = 0) => {
      const geo = new THREE.PlaneGeometry(w, l);
      geo.rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(geo, avenueMat);
      mesh.position.set(x, 0.012, z);
      mesh.rotation.y = rotY;
      mesh.receiveShadow = true;
      this.group.add(mesh);
    };

    addAvenue(-145, 0, 18, 520, 0);
    addAvenue(-230, 0, 16, 460, 0);
    addAvenue(-95, -140, 16, 300, Math.PI / 2);
    addAvenue(-115, 140, 16, 260, Math.PI / 2);

    const harborPad = new THREE.Mesh(new THREE.PlaneGeometry(34, 24), padMat);
    harborPad.rotation.x = -Math.PI / 2;
    harborPad.position.set(32, 0.02, -140);
    harborPad.receiveShadow = true;
    this.group.add(harborPad);
  }

  /**
   * Fills Downtown outer lots, block aprons, and the parking garage sub-floor with lit
   * paved concrete/urban ground planes and avenue streetlamps so zero dark void exists.
   */
  _buildDowntownUrbanGrounds() {
    const urbanConcreteMat = new THREE.MeshStandardMaterial({
      color: '#464a56',
      roughnessMap: this.plazaTex.roughnessMap,
      normalMap: this.plazaTex.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.84,
      metalness: 0.05,
      polygonOffset: true,
      polygonOffsetFactor: 3,
      polygonOffsetUnits: 3,
    });

    const outerLotMat = new THREE.MeshStandardMaterial({
      color: '#3c404b',
      roughness: 0.88,
      metalness: 0.04,
      normalMap: this.asphaltTex.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      polygonOffset: true,
      polygonOffsetFactor: 4,
      polygonOffsetUnits: 4,
    });

    // Main Downtown urban block ground plane covering x = -295..-42, z = -290..290 at y = -0.004
    const downtownGround = new THREE.Mesh(new THREE.PlaneGeometry(254, 580), outerLotMat);
    downtownGround.rotation.x = -Math.PI / 2;
    downtownGround.position.set(-169, -0.004, 0);
    downtownGround.receiveShadow = true;
    this.group.add(downtownGround);

    // Paved urban lots & sidewalks around skyscrapers and outer Downtown quadrants
    const lotBlocks = [
      { x: -112, z: 0, w: 46, d: 244 },
      { x: -182, z: -102, w: 54, d: 150 },
      { x: -182, z: 102, w: 54, d: 150 },
      { x: -262, z: 0, w: 46, d: 460 },
      { x: -112, z: -206, w: 120, d: 112 },
      { x: -112, z: 206, w: 120, d: 112 },
    ];
    for (const lb of lotBlocks) {
      const lot = new THREE.Mesh(new THREE.PlaneGeometry(lb.w, lb.d), urbanConcreteMat);
      lot.rotation.x = -Math.PI / 2;
      lot.position.set(lb.x, 0.002, lb.z);
      lot.receiveShadow = true;
      this.group.add(lot);
    }

    // Lit Parking Garage sub-floor apron extending seamlessly out to the adjacent avenues
    const garageSubFloor = new THREE.Mesh(new THREE.PlaneGeometry(40, 38), urbanConcreteMat);
    garageSubFloor.rotation.x = -Math.PI / 2;
    garageSubFloor.position.set(-112, 0.016, -104);
    garageSubFloor.receiveShadow = true;
    this.group.add(garageSubFloor);

    // Warm Downtown avenue streetlights along x = -135, -155 and z = -140, 140
    const poleMat = new THREE.MeshStandardMaterial({ color: '#1f2833', roughness: 0.35, metalness: 0.82 });
    const globeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.42, 1.08, 0.78) });
    const postGeo = new THREE.CylinderGeometry(0.06, 0.1, 5.4, 8);
    const globeGeo = new THREE.SphereGeometry(0.24, 10, 8);

    const lampCoords = [
      { x: -135, z: -72 },
      { x: -135, z: -24 },
      { x: -135, z: 24 },
      { x: -135, z: 72 },
      { x: -155, z: -72 },
      { x: -155, z: 72 },
      { x: -182, z: -30 },
      { x: -182, z: 30 },
    ];

    const posts = new THREE.InstancedMesh(postGeo, poleMat, lampCoords.length);
    const globes = new THREE.InstancedMesh(globeGeo, globeMat, lampCoords.length);
    posts.castShadow = true;
    const dummy = new THREE.Object3D();

    lampCoords.forEach((lc, idx) => {
      dummy.position.set(lc.x, 2.7, lc.z);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      posts.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(lc.x, 5.45, lc.z);
      dummy.updateMatrix();
      globes.setMatrixAt(idx, dummy.matrix);

      this.obstacles.push({ x: lc.x, z: lc.z, radius: 0.36 });
      const lBody = new CANNON.Body({ mass: 0 });
      lBody.addShape(new CANNON.Cylinder(0.14, 0.18, 5.4, 8));
      lBody.position.set(lc.x, 2.7, lc.z);
      this.physicsWorld.addBody(lBody);

      if (idx % 2 === 0) {
        const pl = new THREE.PointLight('#ffca96', 18, 36, 1.5);
        pl.position.set(lc.x, 5.2, lc.z);
        this.group.add(pl);
      }
    });
    this.group.add(posts, globes);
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

    // Fountain solidly grounded onto a broad stepped stone base starting at y = 0
    const fountain = new THREE.Group();
    fountain.position.set(-182, 0.0, 0);
    const stoneMat = new THREE.MeshStandardMaterial({ color: '#e6ddd4', roughness: 0.65 });
    const darkStoneMat = new THREE.MeshStandardMaterial({ color: '#c4b8ac', roughness: 0.72 });

    // Lower stone sub-base anchored firmly from y = -0.04 to y = 0.28
    const baseStep1 = new THREE.Mesh(new THREE.CylinderGeometry(8.1, 8.4, 0.32, 28), darkStoneMat);
    baseStep1.position.y = 0.12;
    baseStep1.castShadow = true;
    baseStep1.receiveShadow = true;
    fountain.add(baseStep1);

    // Second stepped stone plinth (y = 0.28 to y = 0.56)
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(7.35, 7.65, 0.32, 28), stoneMat);
    plinth.position.y = 0.4;
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    fountain.add(plinth);

    // Solid stone basin floor + outer rim resting flush on plinth
    const basinFloor = new THREE.Mesh(new THREE.CylinderGeometry(6.8, 6.8, 0.22, 24), darkStoneMat);
    basinFloor.position.y = 0.58;
    basinFloor.receiveShadow = true;
    fountain.add(basinFloor);

    const basinWall = new THREE.Mesh(new THREE.CylinderGeometry(6.75, 7.05, 0.52, 24, 1, true), stoneMat);
    basinWall.position.y = 0.82;
    basinWall.castShadow = true;
    basinWall.receiveShadow = true;
    fountain.add(basinWall);

    const basinRim = new THREE.Mesh(new THREE.TorusGeometry(6.76, 0.18, 10, 32), stoneMat);
    basinRim.rotation.x = Math.PI / 2;
    basinRim.position.y = 1.06;
    basinRim.castShadow = true;
    fountain.add(basinRim);

    this.fountainWater = new THREE.Mesh(
      new THREE.CylinderGeometry(6.55, 6.55, 0.32, 24),
      new THREE.MeshPhysicalMaterial({
        color: '#22d4e8',
        emissive: '#0d6e8c',
        emissiveIntensity: 0.42,
        roughness: 0.08,
        metalness: 0.1,
        clearcoat: 0.9,
      })
    );
    this.fountainWater.position.y = 0.84;
    fountain.add(this.fountainWater);

    // Continuous solid central stone pedestal (y = 0.28 to y = 1.85) supporting upper bowl
    const centralPedestal = new THREE.Mesh(new THREE.CylinderGeometry(1.55, 2.25, 1.58, 18), stoneMat);
    centralPedestal.position.y = 1.06;
    centralPedestal.castShadow = true;
    centralPedestal.receiveShadow = true;
    fountain.add(centralPedestal);

    const upperBowl = new THREE.Mesh(new THREE.CylinderGeometry(2.85, 1.45, 0.36, 20), stoneMat);
    upperBowl.position.y = 1.86;
    upperBowl.castShadow = true;
    fountain.add(upperBowl);

    const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 1.1, 3.0, 8), stoneMat);
    spire.position.y = 3.38;
    spire.castShadow = true;
    fountain.add(spire);

    // Flush illuminated rim ring mounted directly onto the upper bowl lip (not floating)
    this.fountainRing = new THREE.Mesh(
      new THREE.TorusGeometry(2.75, 0.08, 8, 28),
      new THREE.MeshBasicMaterial({ color: new THREE.Color('#3cf2ff').multiplyScalar(1.18) })
    );
    this.fountainRing.rotation.x = Math.PI / 2;
    this.fountainRing.position.y = 2.02;
    fountain.add(this.fountainRing);

    const fLight = new THREE.PointLight('#3cf2ff', 14, 24, 1.6);
    fLight.position.set(0, 2.8, 0);
    fountain.add(fLight);
    this.group.add(fountain);
    this.obstacles.push({ x: -182, z: 0, radius: 8.45 });

    const fBody = new CANNON.Body({ mass: 0 });
    fBody.addShape(new CANNON.Cylinder(7.65, 8.4, 1.2, 16));
    fBody.position.set(-182, 0.6, 0);
    this.physicsWorld.addBody(fBody);

    const glassTowerMat = new THREE.MeshPhysicalMaterial({
      map: this.towerWinTex.map,
      emissiveMap: this.towerWinTex.emissiveMap,
      emissive: new THREE.Color('#ffd0a8'),
      emissiveIntensity: 0.4,
      roughnessMap: this.towerWinTex.roughnessMap,
      roughness: 1.0,
      metalness: 0.25,
      clearcoat: 0.8,
      clearcoatRoughness: 0.1,
      reflectivity: 0.9,
      envMapIntensity: 1.2,
    });
    const concreteFrameMat = new THREE.MeshStandardMaterial({ color: '#2b283a', roughness: 0.75 });
    const neonBandMats = {
      '#3cf2ff': new THREE.MeshBasicMaterial({ color: new THREE.Color('#3cf2ff').multiplyScalar(1.18) }),
      '#ff4eb8': new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff4eb8').multiplyScalar(1.18) }),
      '#ff9f43': new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff9f43').multiplyScalar(1.18) }),
      '#36f5ff': new THREE.MeshBasicMaterial({ color: new THREE.Color('#36f5ff').multiplyScalar(1.18) }),
      '#ff49b0': new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff49b0').multiplyScalar(1.18) }),
      '#ffba52': new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffba52').multiplyScalar(1.18) }),
    };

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
        neonBandMats[tw.neon] || neonBandMats['#3cf2ff']
      );
      neonBand.position.y = tw.h - 0.5;
      grp.add(neonBand);

      this.group.add(grp);
      this._registerBoxCollider(tw.x, tw.z, tw.d * 0.5, tw.w * 0.5);

      const tBody = new CANNON.Body({ mass: 0 });
      tBody.addShape(new CANNON.Box(new CANNON.Vec3(tw.d * 0.5, tw.h * 0.5, tw.w * 0.5)));
      tBody.position.set(tw.x, tw.h * 0.5, tw.z);
      this.physicsWorld.addBody(tBody);
    }

    this._buildHollowParkingGarage();
  }

  _buildHollowParkingGarage() {
    const gx = -112;
    const gz = -104;
    const garage = new THREE.Group();
    garage.name = 'DowntownParkingGarage';
    garage.position.set(gx, 0, gz);

    const slabMat = new THREE.MeshStandardMaterial({ color: '#8f96a2', roughness: 0.86 });
    const deckAsphaltMat = new THREE.MeshStandardMaterial({ color: '#333844', roughness: 0.84 });

    for (let lvl = 0; lvl < 4; lvl++) {
      const y = lvl * 3.8;
      const slab = new THREE.Mesh(new THREE.BoxGeometry(26, 0.44, 24), slabMat);
      slab.position.y = y + 0.22;
      slab.castShadow = true;
      slab.receiveShadow = true;
      garage.add(slab);

      const deckPad = new THREE.Mesh(new THREE.PlaneGeometry(24.6, 22.6), deckAsphaltMat);
      deckPad.rotation.x = -Math.PI / 2;
      deckPad.position.y = y + 0.45;
      deckPad.receiveShadow = true;
      garage.add(deckPad);

      const deckBody = new CANNON.Body({ mass: 0 });
      deckBody.addShape(new CANNON.Box(new CANNON.Vec3(13, 0.22, 12)));
      deckBody.position.set(gx, y + 0.22, gz);
      this.physicsWorld.addBody(deckBody);

      if (lvl > 0 && lvl < 4) {
        const northWall = new THREE.Mesh(new THREE.BoxGeometry(26, 1.05, 0.4), slabMat);
        northWall.position.set(0, y + 0.96, -11.8);
        garage.add(northWall);

        const southWall = new THREE.Mesh(new THREE.BoxGeometry(26, 1.05, 0.4), slabMat);
        southWall.position.set(0, y + 0.96, 11.8);
        garage.add(southWall);
      }
    }

    const addPerimeterWall = (lx, lz, w, d, h = 2.6) => {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), slabMat);
      wall.position.set(lx, h * 0.5, lz);
      wall.castShadow = true;
      wall.receiveShadow = true;
      garage.add(wall);

      const wBody = new CANNON.Body({ mass: 0 });
      wBody.addShape(new CANNON.Box(new CANNON.Vec3(w * 0.5, h * 0.5, d * 0.5)));
      wBody.position.set(gx + lx, h * 0.5, gz + lz);
      this.physicsWorld.addBody(wBody);

      this._registerBoxCollider(gx + lx, gz + lz, w * 0.5, d * 0.5);
    };

    addPerimeterWall(0, -11.75, 26, 0.5, 3.6);
    addPerimeterWall(-12.75, 0, 0.5, 24, 3.6);
    addPerimeterWall(-9.5, 11.75, 7, 0.5, 3.6);
    addPerimeterWall(9.5, 11.75, 7, 0.5, 3.6);
    addPerimeterWall(12.75, -8.5, 0.5, 7, 3.6);
    addPerimeterWall(12.75, 8.5, 0.5, 7, 3.6);

    const pillarGeo = new THREE.BoxGeometry(0.75, 11.8, 0.75);
    for (const px of [-12.2, -4.5, 4.5, 12.2]) {
      for (const pz of [-11.5, 11.5]) {
        const col = new THREE.Mesh(pillarGeo, slabMat);
        col.position.set(px, 5.9, pz);
        col.castShadow = true;
        garage.add(col);

        const pBody = new CANNON.Body({ mass: 0 });
        pBody.addShape(new CANNON.Box(new CANNON.Vec3(0.4, 5.9, 0.4)));
        pBody.position.set(gx + px, 5.9, gz + pz);
        this.physicsWorld.addBody(pBody);

        this.obstacles.push({ x: gx + px, z: gz + pz, radius: 0.65 });
      }
    }

    const interiorLight = new THREE.PointLight('#ffdca8', 16, 30, 1.5);
    interiorLight.position.set(0, 3.2, 0);
    garage.add(interiorLight);

    const pSignBack = new THREE.Mesh(
      new THREE.BoxGeometry(8.5, 2.4, 0.3),
      new THREE.MeshStandardMaterial({ color: '#1b1e28', roughness: 0.6, metalness: 0.5 })
    );
    pSignBack.position.set(0, 5.1, 12.02);
    garage.add(pSignBack);

    const pSignTex = createNeonSignTexture('PARKING', {
      subtext: 'DOWNTOWN GARAGE',
      color: '#3cf2ff',
      accentColor: '#ff4eb8',
    });
    const pSign = new THREE.Mesh(
      new THREE.PlaneGeometry(8.2, 2.2),
      new THREE.MeshBasicMaterial({ map: pSignTex, color: new THREE.Color(1.08, 1.08, 1.08) })
    );
    pSign.position.set(0, 5.1, 12.2);
    garage.add(pSign);

    this.group.add(garage);
    this.cameraOccluders.push(garage);
  }

  /**
   * Builds continuous sculpted waterline yacht hulls (submerged antifouling keel down to
   * y = -1.35m below sea level, flared bow stem, stern swim platform, and integrated mast).
   */
  _createWaterlineYachtGeometry() {
    // Plan-view silhouette extruded vertically, forming a true pointed bow & flared hull
    const shape = new THREE.Shape();
    shape.moveTo(-12.0, -3.0);
    shape.lineTo(5.2, -3.1);
    shape.quadraticCurveTo(11.4, -2.5, 14.8, 0.0);
    shape.quadraticCurveTo(11.4, 2.5, 5.2, 3.1);
    shape.lineTo(-12.0, 3.0);
    shape.closePath();

    const hullGeo = new THREE.ExtrudeGeometry(shape, {
      depth: 2.3,
      bevelEnabled: true,
      bevelThickness: 0.25,
      bevelSize: 0.18,
      bevelSegments: 2,
      curveSegments: 10,
    });
    hullGeo.rotateX(-Math.PI / 2);
    hullGeo.translate(0, -0.5, 0);
    hullGeo.computeVertexNormals();

    // Lower submerged antifouling keel extending down to y = -1.45 so wave heave never exposes hull bottom
    const keelGeo = new THREE.ExtrudeGeometry(shape, {
      depth: 1.15,
      bevelEnabled: true,
      bevelThickness: 0.12,
      bevelSize: 0.1,
      bevelSegments: 1,
      curveSegments: 8,
    });
    keelGeo.rotateX(-Math.PI / 2);
    keelGeo.scale(0.95, 1.0, 0.88);
    keelGeo.translate(0, -1.5, 0);
    keelGeo.computeVertexNormals();

    return { hullGeo, keelGeo };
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

    const promBody = new CANNON.Body({ mass: 0 });
    promBody.addShape(new CANNON.Box(new CANNON.Vec3(22, 0.14, 66)));
    promBody.position.set(34, 0.14, -198);
    this.physicsWorld.addBody(promBody);

    const pierZs = [-168, -195, -222, -249];
    const pilingGeo = new THREE.CylinderGeometry(0.18, 0.2, 2.6, 8);
    const pilingMat = new THREE.MeshStandardMaterial({ color: '#543c2c', roughness: 0.92 });
    const railPostMat = new THREE.MeshStandardMaterial({ color: '#2b323d', roughness: 0.35, metalness: 0.82 });
    const railCableMat = new THREE.MeshStandardMaterial({ color: '#d7dde6', roughness: 0.3, metalness: 0.85 });
    const timberRailMat = new THREE.MeshStandardMaterial({ color: '#8f623d', roughness: 0.7 });

    const pilingMatrices = [];
    const stanchionMatrices = [];
    const stanchionGeo = new THREE.CylinderGeometry(0.045, 0.055, 1.02, 8);
    const dummy = new THREE.Object3D();

    for (const pz of pierZs) {
      const pier = new THREE.Mesh(new THREE.BoxGeometry(88, 0.42, 6.0), deckMat);
      pier.position.set(98, 0.21, pz);
      pier.receiveShadow = true;
      pier.castShadow = true;
      this.group.add(pier);

      const pierBody = new CANNON.Body({ mass: 0 });
      pierBody.addShape(new CANNON.Box(new CANNON.Vec3(44, 0.21, 3.0)));
      pierBody.position.set(98, 0.21, pz);
      this.physicsWorld.addBody(pierBody);

      for (let px = 58; px <= 140; px += 10) {
        for (const side of [-2.85, 2.85]) {
          dummy.position.set(px, 0.55, pz + side);
          dummy.rotation.set(0, 0, 0);
          dummy.updateMatrix();
          pilingMatrices.push(dummy.matrix.clone());
        }
      }

      // Horizontal safety railings along both long sides & tip of Pier 2 (and all marina piers)
      // Keeps center 5.5m deck clear to Pier 2 beacon while guarding edges with solid colliders
      for (const side of [-2.86, 2.86]) {
        const topRail = new THREE.Mesh(new THREE.BoxGeometry(86.5, 0.08, 0.1), timberRailMat);
        topRail.position.set(98.5, 0.42 + 1.0, pz + side);
        topRail.castShadow = true;
        this.group.add(topRail);

        const midRail = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 86.5, 6), railCableMat);
        midRail.rotation.z = Math.PI / 2;
        midRail.position.set(98.5, 0.42 + 0.56, pz + side);
        this.group.add(midRail);

        const lowRail = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 86.5, 6), railCableMat);
        lowRail.rotation.z = Math.PI / 2;
        lowRail.position.set(98.5, 0.42 + 0.28, pz + side);
        this.group.add(lowRail);

        for (let sx = 56; sx <= 141; sx += 5) {
          dummy.position.set(sx, 0.42 + 0.51, pz + side);
          dummy.rotation.set(0, 0, 0);
          dummy.updateMatrix();
          stanchionMatrices.push(dummy.matrix.clone());
        }

        const railCollider = new CANNON.Body({ mass: 0 });
        railCollider.addShape(new CANNON.Box(new CANNON.Vec3(43.25, 0.65, 0.16)));
        railCollider.position.set(98.5, 0.42 + 0.55, pz + side);
        this.physicsWorld.addBody(railCollider);
        this._registerBoxCollider(98.5, pz + side, 43.25, 0.24);
      }

      // End-of-pier safety rail at x = 141.75
      const endTop = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, 5.72), timberRailMat);
      endTop.position.set(141.75, 0.42 + 1.0, pz);
      this.group.add(endTop);

      const endMid = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 5.72, 6), railCableMat);
      endMid.rotation.x = Math.PI / 2;
      endMid.position.set(141.75, 0.42 + 0.56, pz);
      this.group.add(endMid);

      const endCollider = new CANNON.Body({ mass: 0 });
      endCollider.addShape(new CANNON.Box(new CANNON.Vec3(0.16, 0.65, 2.86)));
      endCollider.position.set(141.75, 0.42 + 0.55, pz);
this.physicsWorld.addBody(endCollider);
      this._registerBoxCollider(141.75, pz, 0.24, 2.86);
    }

    // Promenade waterfront edge railings between pier entrances
    const sortedPiers = [...pierZs].sort((a, b) => a - b);
    let promCursor = -263;
    const promSegments = [];
    for (const pz of sortedPiers) {
      if (pz - 3.0 - promCursor > 1.0) {
        promSegments.push([promCursor, pz - 3.0]);
      }
      promCursor = pz + 3.0;
    }
    if (-133 - promCursor > 1.0) {
      promSegments.push([promCursor, -133]);
    }
    for (const [z0, z1] of promSegments) {
      const len = z1 - z0;
      const midZ = (z0 + z1) * 0.5;
      const promRail = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, len), timberRailMat);
      promRail.position.set(55.6, 0.28 + 1.0, midZ);
      this.group.add(promRail);

      const promMid = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, len, 6), railCableMat);
      promMid.rotation.x = Math.PI / 2;
      promMid.position.set(55.6, 0.28 + 0.54, midZ);
      this.group.add(promMid);

      const pSteps = Math.max(2, Math.round(len / 5.0));
      for (let i = 0; i <= pSteps; i++) {
        dummy.position.set(55.6, 0.28 + 0.51, z0 + (len * i) / pSteps);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        stanchionMatrices.push(dummy.matrix.clone());
      }

      const prCollider = new CANNON.Body({ mass: 0 });
      prCollider.addShape(new CANNON.Box(new CANNON.Vec3(0.2, 0.65, len * 0.5)));
      prCollider.position.set(55.6, 0.28 + 0.55, midZ);
      this.physicsWorld.addBody(prCollider);
      this._registerBoxCollider(55.6, midZ, 0.25, len * 0.5);
    }

    const pilings = new THREE.InstancedMesh(pilingGeo, pilingMat, pilingMatrices.length);
    pilings.castShadow = true;
    for (let i = 0; i < pilingMatrices.length; i++) pilings.setMatrixAt(i, pilingMatrices[i]);
    pilings.instanceMatrix.needsUpdate = true;
    this.group.add(pilings);

    const stanchions = new THREE.InstancedMesh(stanchionGeo, railPostMat, stanchionMatrices.length);
    stanchions.castShadow = true;
    for (let i = 0; i < stanchionMatrices.length; i++) stanchions.setMatrixAt(i, stanchionMatrices[i]);
    stanchions.instanceMatrix.needsUpdate = true;
    this.group.add(stanchions);

    // Yacht Club grounded onto a solid stepped travertine plinth at y = 0..0.90m
    const club = new THREE.Group();
    club.position.set(24, 0.0, -176);
    const plinthStoneMat = new THREE.MeshStandardMaterial({ color: '#ddd4c8', roughness: 0.78 });
    const plinthTrimMat = new THREE.MeshStandardMaterial({ color: '#bdb2a4', roughness: 0.82 });

    const plinthTier1 = new THREE.Mesh(new THREE.BoxGeometry(19.4, 0.56, 27.4), plinthTrimMat);
    plinthTier1.position.y = 0.28;
    plinthTier1.receiveShadow = true;
    plinthTier1.castShadow = true;
    club.add(plinthTier1);

    const plinthTier2 = new THREE.Mesh(new THREE.BoxGeometry(17.6, 0.34, 25.6), plinthStoneMat);
    plinthTier2.position.y = 0.73;
    plinthTier2.receiveShadow = true;
    plinthTier2.castShadow = true;
    club.add(plinthTier2);

    // Stepped marina entrance stairs on the east side of the Yacht Club plinth
    for (let s = 0; s < 3; s++) {
      const step = new THREE.Mesh(new THREE.BoxGeometry(1.1 - s * 0.28, 0.2, 6.4), plinthStoneMat);
      step.position.set(9.45 - s * 0.32, 0.32 + s * 0.2, 0);
      step.receiveShadow = true;
      club.add(step);
    }

    const clubBody = new THREE.Mesh(
      new THREE.BoxGeometry(16, 8.5, 24),
      new THREE.MeshStandardMaterial({ color: '#f2e8f2', roughness: 0.72 })
    );
    clubBody.position.y = 0.9 + 4.25;
    clubBody.castShadow = true;
    clubBody.receiveShadow = true;
    club.add(clubBody);
    this.cameraOccluders.push(clubBody);

    const clubNeon = new THREE.Mesh(
      new THREE.BoxGeometry(16.25, 0.26, 24.25),
      new THREE.MeshBasicMaterial({ color: new THREE.Color('#3cf2ff').multiplyScalar(1.18) })
    );
    clubNeon.position.y = 0.9 + 8.4;
    club.add(clubNeon);

    const clubSignBack = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 3.2, 11.8),
      new THREE.MeshStandardMaterial({ color: '#1b1426', roughness: 0.6, metalness: 0.5 })
    );
    clubSignBack.position.set(8.05, 0.9 + 6.2, 0);
    club.add(clubSignBack);

    const clubSignTex = createNeonSignTexture('MARINA BAY', {
      subtext: 'YACHT CLUB',
      color: '#ff4eb8',
      accentColor: '#3cf2ff',
    });
    const clubSign = new THREE.Mesh(
      new THREE.PlaneGeometry(11.5, 3.0),
      new THREE.MeshBasicMaterial({ map: clubSignTex, color: new THREE.Color(1.06, 1.06, 1.06) })
    );
    clubSign.position.set(8.2, 0.9 + 6.2, 0);
    clubSign.rotation.y = Math.PI / 2;
    club.add(clubSign);

    const clubLight = new THREE.PointLight('#ff4eb8', 14, 32, 1.5);
    clubLight.position.set(12, 5.2, 0);
    club.add(clubLight);
    this.group.add(club);

    this._registerBoxCollider(24, -176, 9.7, 13.7);
    const cBody = new CANNON.Body({ mass: 0 });
    cBody.addShape(new CANNON.Box(new CANNON.Vec3(9.7, 4.8, 13.7)));
    cBody.position.set(24, 4.8, -176);
    this.physicsWorld.addBody(cBody);

    // Refined moored yachts with proper waterline hulls (deep antifouling keel, no floating triangular fin)
    const { hullGeo, keelGeo } = this._createWaterlineYachtGeometry();
    const hullMat = new THREE.MeshPhysicalMaterial({
      color: '#f5f4f8',
      roughness: 0.18,
      metalness: 0.08,
      clearcoat: 0.9,
      clearcoatRoughness: 0.08,
    });
    const keelMat = new THREE.MeshStandardMaterial({ color: '#10263f', roughness: 0.42, metalness: 0.25 });
    const bootTopMat = new THREE.MeshStandardMaterial({ color: '#1b6ca8', roughness: 0.25 });
    const cabinGlassMat = new THREE.MeshPhysicalMaterial({
      color: '#122230',
      roughness: 0.06,
      metalness: 0.25,
      clearcoat: 1.0,
    });
    const teakMat = new THREE.MeshStandardMaterial({ color: '#9c6e44', roughness: 0.78 });
    const chromeMat = new THREE.MeshStandardMaterial({ color: '#d4dce6', roughness: 0.22, metalness: 0.88 });

    const yachtSpecs = [
      { x: 96, z: -181, yaw: 0, phase: 0.0 },
      { x: 108, z: -209, yaw: Math.PI, phase: 1.4 },
      { x: 92, z: -236, yaw: 0, phase: 2.7 },
      { x: 112, z: -262, yaw: Math.PI, phase: 4.1 },
    ];

    for (const ys of yachtSpecs) {
      const yacht = new THREE.Group();
      yacht.position.set(ys.x, -0.18, ys.z);
      yacht.rotation.y = ys.yaw;

      // Submerged antifouling keel extending well below water surface (-0.22)
      const keel = new THREE.Mesh(keelGeo, keelMat);
      keel.receiveShadow = true;
      yacht.add(keel);

      // Continuous flared waterline hull
      const hull = new THREE.Mesh(hullGeo, hullMat);
      hull.castShadow = true;
      hull.receiveShadow = true;
      yacht.add(hull);

      // Waterline boot-top accent stripe
      const bootTop = new THREE.Mesh(new THREE.BoxGeometry(23.6, 0.24, 6.26), bootTopMat);
      bootTop.position.set(-1.6, 0.22, 0);
      yacht.add(bootTop);

      // Stern swim platform + aft teak deck
      const swimPlatform = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.24, 5.4), teakMat);
      swimPlatform.position.set(-12.9, 0.35, 0);
      yacht.add(swimPlatform);

      const aftDeck = new THREE.Mesh(new THREE.BoxGeometry(20.0, 0.14, 5.4), teakMat);
      aftDeck.position.set(-1.6, 2.02, 0);
      yacht.add(aftDeck);

      const superstructure = new THREE.Mesh(new THREE.BoxGeometry(13.2, 2.15, 4.7), hullMat);
      superstructure.position.set(0.4, 3.05, 0);
      superstructure.castShadow = true;
      yacht.add(superstructure);

      const bridgeGlass = new THREE.Mesh(new THREE.BoxGeometry(11.8, 1.08, 4.86), cabinGlassMat);
      bridgeGlass.position.set(0.9, 3.18, 0);
      yacht.add(bridgeGlass);

      const flybridge = new THREE.Mesh(new THREE.BoxGeometry(8.2, 1.05, 3.7), hullMat);
      flybridge.position.set(-0.6, 4.6, 0);
      flybridge.castShadow = true;
      yacht.add(flybridge);

      // Cleanly seated radar mast & dome anchored directly onto the flybridge roof
      const mastPost = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.22, 1.35, 8), hullMat);
      mastPost.position.set(-1.4, 5.65, 0);
      yacht.add(mastPost);

      const radarDome = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.48, 0.32, 12), hullMat);
      radarDome.position.set(-1.4, 6.4, 0);
      yacht.add(radarDome);

      const bowRail = new THREE.Mesh(new THREE.BoxGeometry(7.0, 0.05, 0.05), chromeMat);
      bowRail.position.set(8.6, 2.55, 0);
      yacht.add(bowRail);

      this.group.add(yacht);
      this.yachts.push({ mesh: yacht, baseY: -0.18, phase: ys.phase });

      const yBody = new CANNON.Body({ mass: 0 });
      yBody.addShape(new CANNON.Box(new CANNON.Vec3(13.5, 2.2, 3.2)));
      yBody.position.set(ys.x + (ys.yaw === 0 ? 1.5 : -1.5), 1.4, ys.z);
      this.physicsWorld.addBody(yBody);

      this._registerBoxCollider(ys.x + (ys.yaw === 0 ? 1.5 : -1.5), ys.z, 13.5, 3.2);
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
    if (x >= -125 && x <= -99 && z >= -116 && z <= -92) {
      return 0.44;
    }
    if (x >= -205 && x <= -159 && z >= -24 && z <= 24) {
      return 0.16;
    }
    if (z >= -125 && z <= 125) {
      if (x >= WORLD.boardwalkInnerX && x <= WORLD.boardwalkOuterX) return WORLD.boardwalkY;
      if (x > WORLD.boardwalkOuterX) {
        const shorelineX = WORLD.waterlineX - 3.0;
        const slopeSpan = Math.max(12, shorelineX - WORLD.boardwalkOuterX);
        const t = Math.max(0, (x - WORLD.boardwalkOuterX) / slopeSpan);
        return Math.max(-1.25, 0.22 - t * 0.44);
      }
      if (Math.abs(x) >= WORLD.roadHalfWidth && Math.abs(x) < 40) return WORLD.curbHeight;
    }
    return 0.0;
  }

  getDistrictAt(x, z) {
    if (x >= 12 && z <= -130) return 'VICE HARBOR';
    if (x <= -42) return 'DOWNTOWN PLAZA';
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
      y.mesh.position.y = y.baseY + Math.sin(elapsed * 1.15 + y.phase) * 0.11;
      y.mesh.rotation.z = Math.sin(elapsed * 0.9 + y.phase) * 0.014;
      y.mesh.rotation.x = Math.cos(elapsed * 0.75 + y.phase) * 0.008;
    }
    if (this.fountainRing) {
      this.fountainRing.rotation.z = elapsed * 0.8;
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