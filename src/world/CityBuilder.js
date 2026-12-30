import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { WORLD } from './WorldLayout.js';
import { WorldPhysicsFoley } from './WorldPhysicsFoley.js';
import {
  createWetAsphaltTextures,
  createSidewalkTextures,
  createBoardwalkTextures,
  createSandTextures,
  createFacadeWindowTextures,
  createNeonSignTexture,
  createWaterNormalMap,
  createStuccoTextures,
  createCrosswalkTexture,
} from './ProceduralTextures.js';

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

function buildInstanced(geo, mat, matrices, { castShadow = false, receiveShadow = false } = {}) {
  if (!matrices.length) return null;
  const mesh = new THREE.InstancedMesh(geo, mat, matrices.length);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  for (let i = 0; i < matrices.length; i++) {
    mesh.setMatrixAt(i, matrices[i]);
  }
  mesh.instanceMatrix.needsUpdate = true;
  return mesh;
}

/**
 * Builds the Ocean Drive Miami Beachfront district:
 * - Smoothed rainwater-sheet asphalt (no dark ink blotches), coastal turnaround barriers
 * - Grounded Art Deco hotels with facade column colliders, clean cloth awnings, lit alleyways
 * - Streetlamps moved clear of curb ramps with Cannon-es colliders, boardwalk railing colliders
 * - Sealed beach/grass seam, shallow-water depth limit, and wired WorldPhysicsFoley
 */
export class CityBuilder {
  constructor(scene, physicsWorld, { maxAnisotropy = 8, createPerimeterWalls = true } = {}) {
    this.scene = scene;
    this.physicsWorld = physicsWorld;
    this.maxAnisotropy = maxAnisotropy;
    this.createPerimeterWalls = createPerimeterWalls;

    this.group = new THREE.Group();
    this.group.name = 'OceanDriveCity';
    this.scene.add(this.group);

    this.cameraOccluders = [];
    this.obstacles = [];
    this.boxObstacles = [];
    this.neonMaterials = [];
    this.palmCrowns = [];
    this.palmPlacements = [];
    this.waterNormalMap = null;
    this.waterNormalMap2 = null;
    this.waterMesh = null;
    this.foamMesh = null;
    this.streetLights = [];
    this.trafficSignals = [];
    this.crosswalkPhase = 0;
    this.crosswalkGreen = true;

    this.shallowWaterMaxX = WORLD.waterlineX + 10.0;

    this.foley = new WorldPhysicsFoley(this.scene, this.physicsWorld, {
      maxAnisotropy: this.maxAnisotropy,
    });

    this._buildTextures();
    this._buildRoadAndGround();
    this._buildCrosswalks();
    this._buildArtDecoHotels();
    this._buildBackgroundSkyline();
    this._buildCoastalParkAndBoardwalk();
    this._buildBeachAndOcean();
    this._buildPalmTrees();
    this._buildStreetPropsAndLamps();
    if (this.createPerimeterWalls) {
      this._buildPhysicsBounds();
    }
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
    const r = 1.65;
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

  /**
   * Smooths asphalt puddle masks into soft rainwater sheets so road surfaces show
   * organic wet reflection gradients rather than dark ink-blotch patches.
   */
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
        // Broad, gentle rainwater film (smooth continuous blend, no hard threshold)
        const n =
          vNoise(nx, ny, 3) * 0.58 +
          vNoise(nx, ny, 6) * 0.28 +
          vNoise(nx, ny, 12) * 0.14;
        sheetField[y * size + x] = THREE.MathUtils.smoothstep(n, 0.28, 0.76);
      }
    }

    // Smooth albedo map: preserve lane stripes while lifting dark ink blotches into damp slate
    const srcMap = texBundle.map.image;
    const mapCanvas = document.createElement('canvas');
    mapCanvas.width = size;
    mapCanvas.height = size;
    const mCtx = mapCanvas.getContext('2d');
    mCtx.drawImage(srcMap, 0, 0, size, size);
    const mImg = mCtx.getImageData(0, 0, size, size);

    // Smooth roughness map: gently oscillate between 0.20 (rainwater sheen) and 0.60 (damp asphalt)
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

      // Preserve painted yellow/white lane markings, lift only dark puddle blotches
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
    this.sidewalkTex = createSidewalkTextures(this.maxAnisotropy);
    this.boardwalkTex = createBoardwalkTextures(this.maxAnisotropy);
    this.sandTex = createSandTextures(this.maxAnisotropy);
    this.stuccoTex = createStuccoTextures(this.maxAnisotropy);
    this.crosswalkTex = createCrosswalkTexture(this.maxAnisotropy);
    this.waterNormalMap = createWaterNormalMap();
  }

  _buildRoadAndGround() {
    const roadMat = new THREE.MeshStandardMaterial({
      map: this.asphaltTex.map,
      roughnessMap: this.asphaltTex.roughnessMap,
      normalMap: this.asphaltTex.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughness: 1.0,
      metalness: 0.06,
      envMapIntensity: 1.15,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });

    const roadGeo = new THREE.PlaneGeometry(WORLD.roadWidth, WORLD.size);
    roadGeo.rotateX(-Math.PI / 2);
    const road = new THREE.Mesh(roadGeo, roadMat);
    road.position.y = 0.0;
    road.receiveShadow = true;
    road.name = 'OceanDriveAsphalt';
    this.group.add(road);

    const apronTexMap = this.asphaltTex.map.clone();
    apronTexMap.repeat.set(1, 2);
    apronTexMap.needsUpdate = true;
    const apronRoughMap = this.asphaltTex.roughnessMap.clone();
    apronRoughMap.repeat.set(1, 2);
    apronRoughMap.needsUpdate = true;
    const apronNormMap = this.asphaltTex.normalMap.clone();
    apronNormMap.repeat.set(1, 2);
    apronNormMap.needsUpdate = true;

    const apronMat = new THREE.MeshStandardMaterial({
      map: apronTexMap,
      roughnessMap: apronRoughMap,
      normalMap: apronNormMap,
      normalScale: new THREE.Vector2(0.8, 0.8),
      roughness: 1.0,
      metalness: 0.06,
      envMapIntensity: 1.1,
      polygonOffset: true,
      polygonOffsetFactor: 2,
      polygonOffsetUnits: 2,
    });

    const apronLength = 34;
    for (const dir of [-1, 1]) {
      const apron = new THREE.Mesh(new THREE.PlaneGeometry(WORLD.roadWidth, apronLength), apronMat);
      apron.rotation.x = -Math.PI / 2;
      apron.position.set(0, -0.002, dir * (WORLD.halfSize + apronLength * 0.5));
      apron.receiveShadow = true;
      this.group.add(apron);
    }

    this._buildCoastalTurnaroundBarrier(-154, 1);
    this._buildCoastalTurnaroundBarrier(154, -1);

    // Side streets connecting west from -WORLD.roadHalfWidth
    const sideRoadMat = new THREE.MeshStandardMaterial({
      color: '#2d3139',
      roughness: 0.68,
      metalness: 0.05,
      normalMap: this.asphaltTex.normalMap,
      normalScale: new THREE.Vector2(0.65, 0.65),
      envMapIntensity: 0.95,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    for (const sz of WORLD.sideStreetsZ) {
      const alley = new THREE.Mesh(
        new THREE.PlaneGeometry(115, WORLD.sideStreetHalfWidth * 2),
        sideRoadMat
      );
      alley.rotation.x = -Math.PI / 2;
      alley.position.set(-WORLD.roadHalfWidth - 57.5, 0.005, sz);
      alley.receiveShadow = true;
      this.group.add(alley);
    }

    // Lit asphalt/concrete ground planes filling all inter-building hotel alleyways & rear service lanes
    const alleyGroundMat = new THREE.MeshStandardMaterial({
      color: '#343843',
      roughnessMap: this.sidewalkTex.roughnessMap,
      normalMap: this.sidewalkTex.normalMap,
      normalScale: new THREE.Vector2(0.5, 0.5),
      roughness: 0.78,
      metalness: 0.05,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const serviceCorridor = new THREE.Mesh(new THREE.PlaneGeometry(36, WORLD.size + 28), alleyGroundMat);
    serviceCorridor.rotation.x = -Math.PI / 2;
    serviceCorridor.position.set(-34, 0.008, 0);
    serviceCorridor.receiveShadow = true;
    this.group.add(serviceCorridor);

    // Warm overhead service-alley sconces between hotels so inter-building alleys are clearly lit
    const alleyLampMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.45, 1.08, 0.72) });
    const alleyFixtureMat = new THREE.MeshStandardMaterial({ color: '#222730', roughness: 0.45, metalness: 0.7 });
    const alleyGlowGeo = new THREE.BoxGeometry(0.45, 0.14, 0.25);
    const alleyGapZs = [-89, -56, -26, -1, 25, 56, 89];
    for (let i = 0; i < alleyGapZs.length; i++) {
      const az = alleyGapZs[i];
      const fixture = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.2, 0.35), alleyFixtureMat);
      fixture.position.set(WORLD.hotelBackX + 2, 4.4, az);
      this.group.add(fixture);

      const bulb = new THREE.Mesh(alleyGlowGeo, alleyLampMat);
      bulb.position.set(WORLD.hotelBackX + 2, 4.26, az);
      this.group.add(bulb);

      if (i % 2 === 0) {
        const pl = new THREE.PointLight('#ffbf84', 12, 22, 1.6);
        pl.position.set(WORLD.hotelBackX - 2, 4.0, az);
        this.group.add(pl);
      }
    }

    // West & East coral-limestone terrazzo sidewalks
    const sidewalkMat = new THREE.MeshStandardMaterial({
      map: this.sidewalkTex.map,
      roughnessMap: this.sidewalkTex.roughnessMap,
      normalMap: this.sidewalkTex.normalMap,
      normalScale: new THREE.Vector2(0.6, 0.6),
      roughness: 0.85,
      metalness: 0.04,
      envMapIntensity: 0.9,
    });

    const swWidth = WORLD.eastSidewalkOuterX - WORLD.eastSidewalkInnerX;
    const westSw = new THREE.Mesh(new THREE.BoxGeometry(swWidth, WORLD.curbHeight, WORLD.size), sidewalkMat);
    westSw.position.set((WORLD.westSidewalkInnerX + WORLD.westSidewalkOuterX) * 0.5, WORLD.curbHeight * 0.5, 0);
    westSw.receiveShadow = true;
    westSw.castShadow = true;
    this.group.add(westSw);

    const eastSw = new THREE.Mesh(new THREE.BoxGeometry(swWidth, WORLD.curbHeight, WORLD.size), sidewalkMat);
    eastSw.position.set((WORLD.eastSidewalkInnerX + WORLD.eastSidewalkOuterX) * 0.5, WORLD.curbHeight * 0.5, 0);
    eastSw.receiveShadow = true;
    eastSw.castShadow = true;
    this.group.add(eastSw);

    // Beveled Concrete Curbs along Ocean Drive
    const curbMat = new THREE.MeshStandardMaterial({
      color: '#d8d0c7',
      normalMap: this.stuccoTex.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughness: 0.78,
      metalness: 0.04,
    });
    const curbShape = new THREE.Shape();
    const cw = 0.34;
    const ch = WORLD.curbHeight + 0.02;
    curbShape.moveTo(0, 0);
    curbShape.lineTo(cw, 0);
    curbShape.lineTo(cw, ch - 0.04);
    curbShape.lineTo(cw - 0.045, ch);
    curbShape.lineTo(0.045, ch);
    curbShape.lineTo(0, ch - 0.04);
    curbShape.closePath();

    const curbGeo = new THREE.ExtrudeGeometry(curbShape, {
      depth: WORLD.size,
      bevelEnabled: false,
      steps: 1,
    });
    curbGeo.translate(-cw * 0.5, 0, -WORLD.halfSize);

    for (const cx of [-WORLD.roadHalfWidth - 0.14, WORLD.roadHalfWidth + 0.14]) {
      const curb = new THREE.Mesh(curbGeo, curbMat);
      curb.position.set(cx, 0, 0);
      curb.receiveShadow = true;
      curb.castShadow = true;
      this.group.add(curb);
    }

    // Instanced cast-iron Storm Drains recessed into curb gutters
    const drainBodyMat = new THREE.MeshStandardMaterial({ color: '#1b1e24', roughness: 0.7, metalness: 0.65 });
    const drainSlatsMat = new THREE.MeshStandardMaterial({ color: '#2b303a', roughness: 0.5, metalness: 0.8 });
    const drainFrameGeo = new THREE.BoxGeometry(0.46, 0.035, 0.88);
    const drainSlatGeo = new THREE.BoxGeometry(0.36, 0.045, 0.06);

    const drainFrames = [];
    const drainSlats = [];
    const dummy = new THREE.Object3D();
    for (let z = -105; z <= 105; z += 35) {
      if (WORLD.crosswalks.some((c) => Math.abs(c.z - z) < 6)) continue;
      for (const side of [-1, 1]) {
        const dx = side * (WORLD.roadHalfWidth - 0.25);
        dummy.position.set(dx, 0.012, z);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        drainFrames.push(dummy.matrix.clone());

        for (let s = -3; s <= 3; s++) {
          dummy.position.set(dx, 0.022, z + s * 0.1);
          dummy.updateMatrix();
          drainSlats.push(dummy.matrix.clone());
        }
      }
    }
    const dfMesh = buildInstanced(drainFrameGeo, drainBodyMat, drainFrames, { receiveShadow: true });
    const dsMesh = buildInstanced(drainSlatGeo, drainSlatsMat, drainSlats, { receiveShadow: true });
    if (dfMesh) this.group.add(dfMesh);
    if (dsMesh) this.group.add(dsMesh);

    // Instanced reflective Cat's-Eye road studs
    const studGeo = new THREE.BoxGeometry(0.11, 0.022, 0.14);
    const studMat = new THREE.MeshStandardMaterial({
      color: '#ffbe3b',
      emissive: '#ff9a1c',
      emissiveIntensity: 0.45,
      roughness: 0.25,
      metalness: 0.4,
    });
    const studMatrices = [];
    for (let z = -120; z <= 120; z += 8) {
      if (WORLD.crosswalks.some((c) => Math.abs(c.z - z) < 4)) continue;
      dummy.position.set(0, 0.01, z);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      studMatrices.push(dummy.matrix.clone());
    }
    const studs = buildInstanced(studGeo, studMat, studMatrices);
    if (studs) this.group.add(studs);

    // West under-city ground apron (lit slate concrete so zero dark void exists behind buildings)
    const cityBase = new THREE.Mesh(
      new THREE.PlaneGeometry(660, 720),
      new THREE.MeshStandardMaterial({ color: '#2b2f3a', roughness: 0.88, metalness: 0.04 })
    );
    cityBase.rotation.x = -Math.PI / 2;
    cityBase.position.set(-300, -0.05, 0);
    cityBase.receiveShadow = true;
    this.group.add(cityBase);

    const groundBody = new CANNON.Body({
      mass: 0,
      material: new CANNON.Material('asphalt'),
    });
    groundBody.addShape(new CANNON.Plane());
    groundBody.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    this.physicsWorld.addBody(groundBody);
  }

  _buildCoastalTurnaroundBarrier(zPos, faceDir) {
    const barrier = new THREE.Group();
    barrier.position.set(0, 0, zPos);

    const concreteMat = new THREE.MeshStandardMaterial({
      color: '#d8d0c7',
      normalMap: this.stuccoTex.normalMap,
      roughness: 0.78,
    });
    const chevronMat = new THREE.MeshStandardMaterial({
      color: '#e59f34',
      emissive: '#b86812',
      emissiveIntensity: 0.35,
      roughness: 0.45,
    });
    const postMat = new THREE.MeshStandardMaterial({ color: '#262b35', roughness: 0.4, metalness: 0.75 });

    const wall = new THREE.Mesh(new THREE.BoxGeometry(WORLD.roadWidth + 2.4, 0.9, 1.2), concreteMat);
    wall.position.y = 0.45;
    wall.castShadow = true;
    wall.receiveShadow = true;
    barrier.add(wall);

    for (let x = -8; x <= 8; x += 4) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 1.25, 8), postMat);
      post.position.set(x, 0.625, faceDir * 0.75);
      barrier.add(post);

      const sign = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.45, 0.08), chevronMat);
      sign.position.set(x, 1.05, faceDir * 0.8);
      barrier.add(sign);
    }

    this.group.add(barrier);
    this._registerBoxCollider(0, zPos, WORLD.roadHalfWidth + 1.2, 0.85);

    const bBody = new CANNON.Body({ mass: 0 });
    bBody.addShape(new CANNON.Box(new CANNON.Vec3(WORLD.roadHalfWidth + 1.2, 0.8, 0.7)));
    bBody.position.set(0, 0.8, zPos);
    this.physicsWorld.addBody(bBody);
  }

  _buildCrosswalks() {
    const stripeMat = new THREE.MeshStandardMaterial({
      map: this.crosswalkTex.map,
      normalMap: this.crosswalkTex.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughness: 0.68,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const rampMat = new THREE.MeshStandardMaterial({ color: '#c8b9af', roughness: 0.82 });

    const stripeGeo = new THREE.BoxGeometry(0.64, 0.014, 3.8);
    const poleMat = new THREE.MeshStandardMaterial({ color: '#2b323b', roughness: 0.35, metalness: 0.8 });

    const stripeMatrices = [];
    const dummy = new THREE.Object3D();

    for (const cw of WORLD.crosswalks) {
      const count = 13;
      const spacing = (WORLD.roadWidth - 2.4) / (count - 1);
      for (let i = 0; i < count; i++) {
        dummy.position.set(-WORLD.roadHalfWidth + 1.2 + i * spacing, 0.011, cw.z);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        stripeMatrices.push(dummy.matrix.clone());
      }

      for (const side of [-1, 1]) {
        const ramp = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.16, 4.2), rampMat);
        ramp.position.set(side * (WORLD.roadHalfWidth + 0.3), 0.07, cw.z);
        ramp.rotation.z = side * 0.14;
        ramp.receiveShadow = true;
        this.group.add(ramp);
      }

      for (const side of [-1, 1]) {
        const px = side * (WORLD.roadHalfWidth + 0.85);
        const pz = cw.z + (side > 0 ? 3.2 : -3.2);
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.08, 3.1, 10), poleMat);
        post.position.set(px, WORLD.curbHeight + 1.55, pz);
        post.castShadow = true;
        this.group.add(post);

        const housing = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.56, 0.24), poleMat);
        housing.position.set(px, WORLD.curbHeight + 3.05, pz);
        housing.castShadow = true;
        this.group.add(housing);

        const signalMat = new THREE.MeshBasicMaterial({
          color: new THREE.Color(0.2, 1.35, 0.9),
        });
        const lens = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 0.18), signalMat);
        lens.position.set(px - side * 0.17, WORLD.curbHeight + 3.12, pz);
        lens.rotation.y = side > 0 ? -Math.PI / 2 : Math.PI / 2;
        this.group.add(lens);
        this.trafficSignals.push({ mat: signalMat });

        this.obstacles.push({ x: px, z: pz, radius: 0.45 });
        const sigBody = new CANNON.Body({ mass: 0 });
        sigBody.addShape(new CANNON.Cylinder(0.16, 0.18, 3.1, 8));
        sigBody.position.set(px, WORLD.curbHeight + 1.55, pz);
        this.physicsWorld.addBody(sigBody);
      }
    }

    const stripes = buildInstanced(stripeGeo, stripeMat, stripeMatrices, { receiveShadow: true });
    if (stripes) this.group.add(stripes);
  }

  _buildArtDecoHotels() {
    const hotelDefs = [
      { name: 'DELANO', sub: 'MIAMI BEACH', z: -102, w: 24, h: 24, d: 22, body: '#f7eee8', trim: '#38e8ff', neon: '#ff49b0', accent: '#3cf2ff', style: 'tower' },
      { name: 'CARLYLE', sub: 'HOTEL & BAR', z: -76, w: 22, h: 17, d: 21, body: '#f4dcc8', trim: '#ff70a6', neon: '#3cf2ff', accent: '#ffba52', style: 'streamline' },
      { name: 'COLONY', sub: 'OCEAN DRIVE', z: -36, w: 24, h: 18, d: 22, body: '#cdebe6', trim: '#33e0f5', neon: '#ff52b8', accent: '#54f0ff', style: 'stepped' },
      { name: 'PALOMA', sub: 'BOUTIQUE SUITES', z: -16, w: 15, h: 22, d: 22, body: '#f9d4dc', trim: '#ffe0f0', neon: '#ff9642', accent: '#ff4eb8', style: 'tower' },
      { name: 'BREAKWATER', sub: 'CLUB & LOUNGE', z: 14, w: 20, h: 19, d: 22, body: '#f2e8f5', trim: '#8cf0ff', neon: '#36f5ff', accent: '#ff47be', style: 'streamline' },
      { name: 'STARLIGHT', sub: 'CAFE & HOTEL', z: 36, w: 21, h: 15, d: 22, body: '#f7e4b8', trim: '#ff8a5b', neon: '#ff4eb8', accent: '#ffe16b', style: 'stepped' },
      { name: 'VERANDA', sub: 'BEACH RESORT', z: 76, w: 22, h: 20, d: 22, body: '#d8e6f7', trim: '#5ef2e8', neon: '#ff60a0', accent: '#48f2ff', style: 'tower' },
      { name: 'CLUB VICE', sub: 'ROOFTOP BAR', z: 102, w: 24, h: 23, d: 22, body: '#f5ccd9', trim: '#3af2ff', neon: '#ff2f92', accent: '#36f5ff', style: 'streamline' },
    ];

    const awningColors = ['#ff5a8a', '#2ec4b6', '#ff9f43', '#48dbfb', '#c56cf0'];
    const glowTints = ['#ffcca0', '#ffc498', '#ffd2b0', '#ffbcc8', '#ffd8a8'];
    const rand = mulberry32(2026);

    const sillMatrices = [];
    const mullionMatrices = [];
    const balusterMatrices = [];
    const railMatrices = [];
    const pierMatrices = [];
    const pierPlinthMatrices = [];
    const spandrelMatrices = [];
    const balconySlabMatrices = [];
    const acMatrices = [];

    const sillGeo = new THREE.BoxGeometry(0.28, 0.14, 2.35);
    const mullionGeo = new THREE.BoxGeometry(0.08, 2.45, 0.08);
    const balusterGeo = new THREE.BoxGeometry(0.045, 0.92, 0.045);
    const railGeo = new THREE.BoxGeometry(0.08, 0.06, 2.7);
    const pierGeo = new THREE.BoxGeometry(0.58, 1.0, 0.68);
    const pierPlinthGeo = new THREE.BoxGeometry(0.76, 0.68, 0.86);
    const spandrelGeo = new THREE.BoxGeometry(0.54, 1.1, 1.0);
    const balconySlabGeo = new THREE.BoxGeometry(1.45, 0.2, 2.7);
    const acGeo = new THREE.BoxGeometry(1.8, 0.95, 1.5);

    const sillMat = new THREE.MeshStandardMaterial({ color: '#efe7df', normalMap: this.stuccoTex.normalMap, roughness: 0.72 });
    const plinthMat = new THREE.MeshStandardMaterial({ color: '#cfc4b8', normalMap: this.stuccoTex.normalMap, roughness: 0.78 });
    const metalMat = new THREE.MeshStandardMaterial({ color: '#242b34', roughness: 0.35, metalness: 0.82 });
    const acMat = new THREE.MeshStandardMaterial({ color: '#9aa2ad', roughness: 0.62, metalness: 0.45 });
    const pierStuccoMat = new THREE.MeshStandardMaterial({
      color: '#f2e8df',
      map: this.stuccoTex.map,
      roughnessMap: this.stuccoTex.roughnessMap,
      normalMap: this.stuccoTex.normalMap,
      normalScale: new THREE.Vector2(1.0, 1.0),
      roughness: 0.88,
      metalness: 0.03,
    });

    const dummy = new THREE.Object3D();

    hotelDefs.forEach((cfg, idx) => {
      const building = new THREE.Group();
      building.name = `Hotel_${cfg.name.replace(/\s+/g, '_')}`;
      const centerX = WORLD.hotelFrontX - cfg.d * 0.5;
      building.position.set(centerX, 0, cfg.z);

      const windowTex = createFacadeWindowTextures({
        cols: Math.max(4, Math.round(cfg.w / 3.4)),
        rows: Math.max(3, Math.round(cfg.h / 3.8)),
        frameColor: '#2a2433',
        seed: idx + 11,
      });

      const bodyMat = new THREE.MeshStandardMaterial({
        color: cfg.body,
        map: this.stuccoTex.map,
        roughnessMap: this.stuccoTex.roughnessMap,
        normalMap: this.stuccoTex.normalMap,
        normalScale: new THREE.Vector2(1.1, 1.1),
        roughness: 0.9,
        metalness: 0.03,
      });

      const glassMat = new THREE.MeshPhysicalMaterial({
        map: windowTex.map,
        emissiveMap: windowTex.emissiveMap,
        emissive: new THREE.Color(glowTints[idx % glowTints.length]),
        emissiveIntensity: 0.38 + (idx % 3) * 0.05 + rand() * 0.05,
        roughnessMap: windowTex.roughnessMap,
        roughness: 1.0,
        metalness: 0.16,
        clearcoat: 0.7,
        clearcoatRoughness: 0.12,
        reflectivity: 0.88,
        envMapIntensity: 1.25,
      });

      const trimMat = new THREE.MeshStandardMaterial({
        color: cfg.trim,
        normalMap: this.stuccoTex.normalMap,
        normalScale: new THREE.Vector2(0.5, 0.5),
        roughness: 0.48,
        metalness: 0.16,
      });

      const coreDepth = cfg.d - 0.52;
      const coreMesh = new THREE.Mesh(
        new THREE.BoxGeometry(coreDepth, cfg.h, cfg.w),
        [glassMat, bodyMat, bodyMat, bodyMat, bodyMat, bodyMat]
      );
      coreMesh.position.set(-0.26, cfg.h * 0.5, 0);
      coreMesh.castShadow = true;
      coreMesh.receiveShadow = true;
      building.add(coreMesh);
      this.cameraOccluders.push(coreMesh);

      const frontX = cfg.d * 0.5 - 0.25;
      const bays = Math.max(3, Math.floor((cfg.w - 1.6) / 3.2));
      const bayWidth = (cfg.w - 1.2) / bays;
      const floors = Math.max(3, Math.floor((cfg.h - 4.4) / 3.8));
      const floorH = (cfg.h - 4.4) / floors;

      for (let b = 0; b <= bays; b++) {
        const bz = -cfg.w * 0.5 + 0.6 + b * bayWidth;
        const pierWorldX = centerX + frontX + 0.22;
        const pierWorldZ = cfg.z + bz;

        // Grounded facade column spanning from y = 0 up to roof parapet
        dummy.position.set(pierWorldX, cfg.h * 0.5, pierWorldZ);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, cfg.h, 1);
        dummy.updateMatrix();
        pierMatrices.push(dummy.matrix.clone());

        // Stepped stone plinth base grounded at y = 0 (spans 0.0 -> 0.68m flush into sidewalk)
        dummy.position.set(pierWorldX, 0.34, pierWorldZ);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        pierPlinthMatrices.push(dummy.matrix.clone());

        // Solid Cannon-es static collider + obstacle radius on every Art Deco facade column
        this._registerBoxCollider(pierWorldX, pierWorldZ, 0.42, 0.45);
        const colBody = new CANNON.Body({ mass: 0 });
        colBody.addShape(new CANNON.Box(new CANNON.Vec3(0.4, cfg.h * 0.5, 0.44)));
        colBody.position.set(pierWorldX, cfg.h * 0.5, pierWorldZ);
        this.physicsWorld.addBody(colBody);
      }

      for (let f = 0; f < floors; f++) {
        const fy = 4.4 + f * floorH;
        dummy.position.set(centerX + frontX + 0.22, fy, cfg.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 0.95, cfg.w);
        dummy.updateMatrix();
        spandrelMatrices.push(dummy.matrix.clone());

        for (let b = 0; b < bays; b++) {
          const bz = -cfg.w * 0.5 + 0.6 + (b + 0.5) * bayWidth;
          dummy.position.set(centerX + frontX + 0.28, fy + 0.52, cfg.z + bz);
          dummy.scale.set(1, 1, bayWidth / 2.6);
          dummy.updateMatrix();
          sillMatrices.push(dummy.matrix.clone());

          dummy.position.set(centerX + frontX + 0.04, fy + floorH * 0.5, cfg.z + bz);
          dummy.scale.set(1, (floorH - 1.1) / 2.45, 1);
          dummy.updateMatrix();
          mullionMatrices.push(dummy.matrix.clone());

          if (f >= 1 && (b + f + idx) % 2 === 0) {
            const balX = centerX + frontX + 0.72;
            const balZ = cfg.z + bz;
            dummy.position.set(balX, fy + 0.08, balZ);
            dummy.scale.set(1, 1, 1);
            dummy.updateMatrix();
            balconySlabMatrices.push(dummy.matrix.clone());

            dummy.position.set(balX + 0.65, fy + 1.06, balZ);
            dummy.scale.set(1, 1, 1);
            dummy.updateMatrix();
            railMatrices.push(dummy.matrix.clone());

            for (let r = -3; r <= 3; r++) {
              dummy.position.set(balX + 0.65, fy + 0.58, balZ + r * 0.38);
              dummy.scale.set(1, 1, 1);
              dummy.updateMatrix();
              balusterMatrices.push(dummy.matrix.clone());
            }
          }
        }
      }

      const lobbyGlass = new THREE.Mesh(
        new THREE.BoxGeometry(0.18, 3.3, cfg.w * 0.78),
        new THREE.MeshPhysicalMaterial({
          color: '#2a2026',
          map: windowTex.map,
          emissiveMap: windowTex.emissiveMap,
          emissive: new THREE.Color(glowTints[idx % glowTints.length]),
          emissiveIntensity: 0.34,
          roughness: 0.14,
          metalness: 0.22,
          clearcoat: 0.85,
          clearcoatRoughness: 0.08,
          envMapIntensity: 1.25,
        })
      );
      lobbyGlass.position.set(cfg.d * 0.5 - 0.16, 1.85, 0);
      building.add(lobbyGlass);

      // Architectural entrance canopy anchored flush into the facade wall
      const canopy = new THREE.Mesh(new THREE.BoxGeometry(3.1, 0.38, cfg.w * 0.86), bodyMat);
      canopy.position.set(cfg.d * 0.5 + 1.25, 3.85, 0);
      canopy.castShadow = true;
      canopy.receiveShadow = true;
      building.add(canopy);

      // Proper sloped storefront cloth awning with unified wind flutter (replaces sideways semicircle artifact)
      const awningGeo = new THREE.PlaneGeometry(2.35, cfg.w * 0.72, 6, 8);
      awningGeo.rotateX(-Math.PI / 2);
      const awningMat = new THREE.MeshStandardMaterial({
        color: awningColors[idx % awningColors.length],
        roughness: 0.78,
        side: THREE.DoubleSide,
      });
      this.foley.attachWindShader(awningMat, {
        mode: 'cloth',
        swayAmp: 0.045,
        freq: 2.35,
        heightStart: 0.3,
        heightEnd: 2.2,
      });
      const clothAwning = new THREE.Mesh(awningGeo, awningMat);
      clothAwning.position.set(cfg.d * 0.5 + 0.92, 3.38, 0);
      clothAwning.rotation.z = -0.26;
      clothAwning.castShadow = true;
      building.add(clothAwning);

      const crown1 = new THREE.Mesh(new THREE.BoxGeometry(cfg.d * 0.92, 1.5, cfg.w * 0.72), bodyMat);
      crown1.position.y = cfg.h + 0.75;
      crown1.castShadow = true;
      building.add(crown1);

      const crown2 = new THREE.Mesh(new THREE.BoxGeometry(cfg.d * 0.72, 1.9, cfg.w * 0.42), bodyMat);
      crown2.position.y = cfg.h + 2.45;
      crown2.castShadow = true;
      building.add(crown2);

      const parapet = new THREE.Mesh(new THREE.BoxGeometry(cfg.d * 0.98, 0.38, cfg.w + 0.25), trimMat);
      parapet.position.y = cfg.h + 0.15;
      building.add(parapet);

      const roofNeonMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(cfg.neon).multiplyScalar(1.16),
      });
      this.neonMaterials.push(roofNeonMat);

      const frontNeon = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.22, cfg.w + 0.3), roofNeonMat);
      frontNeon.position.set(cfg.d * 0.5 + 0.12, cfg.h + 0.15, 0);
      building.add(frontNeon);

      const crownNeonMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(cfg.accent).multiplyScalar(1.18),
      });
      this.neonMaterials.push(crownNeonMat);

      const crownNeon = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.2, cfg.w * 0.72 + 0.2), crownNeonMat);
      crownNeon.position.set(cfg.d * 0.46 + 0.12, cfg.h + 1.5, 0);
      building.add(crownNeon);

      const canopyNeon = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, cfg.w * 0.86 + 0.1), crownNeonMat);
      canopyNeon.position.set(cfg.d * 0.5 + 2.82, 3.85, 0);
      building.add(canopyNeon);

      if (cfg.style === 'tower' || cfg.style === 'streamline') {
        const fin = new THREE.Mesh(new THREE.BoxGeometry(1.9, cfg.h + 5.2, 1.6), trimMat);
        fin.position.set(cfg.d * 0.5 + 0.45, (cfg.h + 5.2) * 0.5, 0);
        fin.castShadow = true;
        building.add(fin);

        const finTube = new THREE.Mesh(new THREE.BoxGeometry(0.18, cfg.h + 5.4, 0.22), roofNeonMat);
        finTube.position.set(cfg.d * 0.5 + 1.45, (cfg.h + 5.4) * 0.5, 0);
        building.add(finTube);
      }

      const hSignTex = createNeonSignTexture(cfg.name, {
        subtext: cfg.sub,
        color: cfg.neon,
        accentColor: cfg.accent,
      });
      const hSignMat = new THREE.MeshBasicMaterial({
        map: hSignTex,
        color: new THREE.Color(1.06, 1.06, 1.06),
      });
      const hSign = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(10.5, cfg.w * 0.65), 2.8), hSignMat);
      hSign.position.set(cfg.d * 0.5 + 0.28, cfg.h + 2.45, 0);
      hSign.rotation.y = Math.PI / 2;
      building.add(hSign);

      const signBack = new THREE.Mesh(
        new THREE.BoxGeometry(0.32, 3.0, Math.min(10.7, cfg.w * 0.67)),
        new THREE.MeshStandardMaterial({ color: '#1b1426', roughness: 0.6, metalness: 0.5 })
      );
      signBack.position.set(cfg.d * 0.5 + 0.1, cfg.h + 2.45, 0);
      building.add(signBack);

      // Vertical blade sign properly anchored to hotel facade via solid steel brackets
      const vSignTex = createNeonSignTexture(cfg.name, {
        color: cfg.accent,
        accentColor: cfg.neon,
        vertical: true,
      });
      const vSignMat = new THREE.MeshBasicMaterial({
        map: vSignTex,
        color: new THREE.Color(1.08, 1.08, 1.08),
      });
      const vSideMat = new THREE.MeshStandardMaterial({ color: '#181122', roughness: 0.55, metalness: 0.6 });
      const bladeGeo = new THREE.BoxGeometry(1.7, 7.6, 0.28);
      const blade = new THREE.Mesh(bladeGeo, [vSideMat, vSideMat, vSideMat, vSideMat, vSignMat, vSignMat]);
      blade.position.set(cfg.d * 0.5 + 1.35, 8.8, cfg.w * 0.34);
      blade.castShadow = true;
      building.add(blade);

      for (const bracketY of [6.0, 11.4]) {
        const strut = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.16, 0.18), metalMat);
        strut.position.set(cfg.d * 0.5 + 0.55, bracketY, cfg.w * 0.34);
        building.add(strut);
      }

      for (let a = 0; a < 2; a++) {
        dummy.position.set(
          centerX - 3.5 - a * 3.5,
          cfg.h + 0.475,
          cfg.z + (a === 0 ? 1 : -1) * cfg.w * 0.25
        );
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        acMatrices.push(dummy.matrix.clone());
      }

      if (idx === 2 || idx === 4) {
        const glowColor = idx === 2 ? cfg.neon : cfg.accent;
        const pl = new THREE.PointLight(glowColor, 14, 34, 1.5);
        pl.position.set(WORLD.hotelFrontX + 3.2, 5.4, cfg.z);
        this.group.add(pl);
      }

      this.group.add(building);

      const hBody = new CANNON.Body({ mass: 0 });
      hBody.addShape(new CANNON.Box(new CANNON.Vec3(cfg.d * 0.5, cfg.h * 0.5, cfg.w * 0.5)));
      hBody.position.set(centerX, cfg.h * 0.5, cfg.z);
      this.physicsWorld.addBody(hBody);

      this._registerBoxCollider(centerX, cfg.z, cfg.d * 0.5, cfg.w * 0.5);
    });

    const archLayers = [
      buildInstanced(pierGeo, pierStuccoMat, pierMatrices, { castShadow: true, receiveShadow: true }),
      buildInstanced(pierPlinthGeo, plinthMat, pierPlinthMatrices, { castShadow: true, receiveShadow: true }),
      buildInstanced(spandrelGeo, pierStuccoMat, spandrelMatrices, { castShadow: true, receiveShadow: true }),
      buildInstanced(sillGeo, sillMat, sillMatrices, { castShadow: true, receiveShadow: true }),
      buildInstanced(mullionGeo, metalMat, mullionMatrices, { castShadow: false }),
      buildInstanced(balconySlabGeo, sillMat, balconySlabMatrices, { castShadow: true, receiveShadow: true }),
      buildInstanced(railGeo, metalMat, railMatrices, { castShadow: true }),
      buildInstanced(balusterGeo, metalMat, balusterMatrices, { castShadow: false }),
      buildInstanced(acGeo, acMat, acMatrices, { castShadow: true }),
    ];
    for (const m of archLayers) {
      if (m) this.group.add(m);
    }
  }

  _buildBackgroundSkyline() {
    const rand = mulberry32(777);
    const winTex = createFacadeWindowTextures({ cols: 8, rows: 14, frameColor: '#3a344c', seed: 99 });
    const skylineMat = new THREE.MeshPhysicalMaterial({
      map: winTex.map,
      emissiveMap: winTex.emissiveMap,
      emissive: new THREE.Color('#ffd6b0'),
      emissiveIntensity: 0.38,
      roughnessMap: winTex.roughnessMap,
      roughness: 1.0,
      metalness: 0.22,
      clearcoat: 0.6,
      clearcoatRoughness: 1.0,
      clearcoatRoughnessMap: winTex.roughnessMap,
      reflectivity: 0.85,
      envMapIntensity: 1.2,
    });
    const bandMatCyan = new THREE.MeshBasicMaterial({ color: new THREE.Color('#3cf2ff').multiplyScalar(1.15) });
    const bandMatPink = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff4eb8').multiplyScalar(1.15) });

    for (let i = 0; i < 12; i++) {
      const h = 36 + rand() * 48;
      const w = 15 + rand() * 12;
      const d = 15 + rand() * 12;
      const z = -125 + i * 22 + (rand() - 0.5) * 4;
      const x = -54 - rand() * 18;
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(d, h, w), skylineMat);
      mesh.position.set(x, h * 0.5, z);
      this.group.add(mesh);
      this._registerBoxCollider(x, z, d * 0.5, w * 0.5);

      const bBody = new CANNON.Body({ mass: 0 });
      bBody.addShape(new CANNON.Box(new CANNON.Vec3(d * 0.5, h * 0.5, w * 0.5)));
      bBody.position.set(x, h * 0.5, z);
      this.physicsWorld.addBody(bBody);

      if (rand() > 0.45) {
        const band = new THREE.Mesh(
          new THREE.BoxGeometry(d + 0.3, 0.42, w + 0.3),
          rand() > 0.5 ? bandMatPink : bandMatCyan
        );
        band.position.set(x, h - 1.2, z);
        this.group.add(band);
      }
    }
  }

  _buildCoastalParkAndBoardwalk() {
    // Extend park grass 0.6m under boardwalk inner edge so zero grass/boardwalk seam is visible
    const parkWidth = WORLD.parkOuterX - WORLD.parkInnerX + 0.6;
    const grassMat = new THREE.MeshStandardMaterial({
      color: '#2e5e3d',
      roughness: 0.92,
      metalness: 0.0,
    });
    const lawn = new THREE.Mesh(new THREE.BoxGeometry(parkWidth, WORLD.curbHeight - 0.02, WORLD.size), grassMat);
    lawn.position.set((WORLD.parkInnerX + WORLD.parkOuterX) * 0.5 + 0.3, (WORLD.curbHeight - 0.02) * 0.5, 0);
    lawn.receiveShadow = true;
    this.group.add(lawn);

    const bwWidth = WORLD.boardwalkOuterX - WORLD.boardwalkInnerX;
    const bwMat = new THREE.MeshStandardMaterial({
      map: this.boardwalkTex.map,
      roughnessMap: this.boardwalkTex.roughnessMap,
      normalMap: this.boardwalkTex.normalMap,
      normalScale: new THREE.Vector2(0.8, 0.8),
      roughness: 0.88,
      metalness: 0.04,
    });
    const bw = new THREE.Mesh(new THREE.BoxGeometry(bwWidth, WORLD.boardwalkY, WORLD.size), bwMat);
    bw.position.set((WORLD.boardwalkInnerX + WORLD.boardwalkOuterX) * 0.5, WORLD.boardwalkY * 0.5, 0);
    bw.receiveShadow = true;
    bw.castShadow = true;
    this.group.add(bw);

    // Concrete seawall retaining skirt sealing the boardwalk/beach seam cleanly down into the sand
    const seawallMat = new THREE.MeshStandardMaterial({
      color: '#cfc7be',
      normalMap: this.stuccoTex.normalMap,
      roughness: 0.84,
    });
    const seawall = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.72, WORLD.size), seawallMat);
    seawall.position.set(WORLD.boardwalkOuterX - 0.05, 0.05, 0);
    seawall.receiveShadow = true;
    this.group.add(seawall);

    // East boardwalk railing split into segments around crosswalk beach-access openings
    const railMat = new THREE.MeshStandardMaterial({ color: '#e6dfd7', roughness: 0.55, metalness: 0.15 });
    const railX = WORLD.boardwalkOuterX - 0.18;
    const sortedCrosswalks = [...WORLD.crosswalks].map((c) => c.z).sort((a, b) => a - b);
    const gapHalf = 2.6;
    const railSegments = [];
    let cursorZ = -WORLD.halfSize;
    for (const cz of sortedCrosswalks) {
      const segEnd = cz - gapHalf;
      if (segEnd - cursorZ > 1.0) {
        railSegments.push([cursorZ, segEnd]);
      }
      cursorZ = cz + gapHalf;
    }
    if (WORLD.halfSize - cursorZ > 1.0) {
      railSegments.push([cursorZ, WORLD.halfSize]);
    }

    const postGeo = new THREE.BoxGeometry(0.14, 1.08, 0.14);
    const postMatrices = [];
    const dummy = new THREE.Object3D();

    for (const [z0, z1] of railSegments) {
      const len = z1 - z0;
      const midZ = (z0 + z1) * 0.5;

      const topRail = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.09, len), railMat);
      topRail.position.set(railX, WORLD.boardwalkY + 1.08, midZ);
      topRail.castShadow = true;
      this.group.add(topRail);

      const midRail = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.07, len), railMat);
      midRail.position.set(railX, WORLD.boardwalkY + 0.56, midZ);
      this.group.add(midRail);

      const postSteps = Math.max(2, Math.round(len / 4.0));
      for (let i = 0; i <= postSteps; i++) {
        const pz = z0 + (len * i) / postSteps;
        dummy.position.set(railX, WORLD.boardwalkY + 0.54, pz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        postMatrices.push(dummy.matrix.clone());
      }

      // Solid Cannon-es + player obstacle colliders on East boardwalk railing
      const rBody = new CANNON.Body({ mass: 0 });
      rBody.addShape(new CANNON.Box(new CANNON.Vec3(0.28, 0.9, len * 0.5)));
      rBody.position.set(railX, WORLD.boardwalkY + 0.54, midZ);
      this.physicsWorld.addBody(rBody);

      this._registerBoxCollider(railX, midZ, 0.34, len * 0.5);
    }

    const posts = buildInstanced(postGeo, railMat, postMatrices, { castShadow: true });
    if (posts) this.group.add(posts);

    // Timber beach access steps aligned with crosswalk openings
    for (const cz of sortedCrosswalks) {
      const stepRamp = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.14, 5.0), bwMat);
      stepRamp.position.set(WORLD.boardwalkOuterX + 0.65, WORLD.boardwalkY * 0.72, cz);
      stepRamp.rotation.z = -0.14;
      stepRamp.receiveShadow = true;
      this.group.add(stepRamp);
    }

    const benchWood = new THREE.MeshStandardMaterial({ color: '#8c5e3c', roughness: 0.72 });
    const benchMetal = new THREE.MeshStandardMaterial({ color: '#2b333d', roughness: 0.35, metalness: 0.8 });
    for (let z = -96; z <= 96; z += 24) {
      if (WORLD.crosswalks.some((cw) => Math.abs(cw.z - z) < 7)) continue;
      const bench = new THREE.Group();
      bench.position.set(17.6, WORLD.curbHeight, z);
      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.08, 2.2), benchWood);
      seat.position.set(0, 0.45, 0);
      seat.castShadow = true;
      bench.add(seat);
      const back = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.48, 2.2), benchWood);
      back.position.set(0.26, 0.76, 0);
      back.rotation.z = -0.18;
      back.castShadow = true;
      bench.add(back);
      for (const lz of [-0.85, 0.85]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.45, 0.08), benchMetal);
        leg.position.set(0, 0.225, lz);
        bench.add(leg);
      }
      this.group.add(bench);
      this.obstacles.push({ x: 17.6, z, radius: 1.15 });
    }
  }

  _buildBeachAndOcean() {
    // Overlap beach inner edge 1.2m under boardwalk/seawall to guarantee zero beach/grass seam
    const beachStartX = WORLD.boardwalkOuterX - 1.2;
    const sandWidth = 56;
    const sandGeo = new THREE.PlaneGeometry(sandWidth, 920, 16, 16);
    sandGeo.rotateX(-Math.PI / 2);

    const shorelineX = WORLD.waterlineX - 3.0;
    const slopeSpan = Math.max(12, shorelineX - WORLD.boardwalkOuterX);

    const pos = sandGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const worldX = beachStartX + sandWidth * 0.5 + pos.getX(i);
      const t = Math.max(0, (worldX - WORLD.boardwalkOuterX) / slopeSpan);
      const y = Math.max(-1.25, 0.22 - t * 0.44);
      pos.setY(i, y);
    }
    sandGeo.computeVertexNormals();

    const sandMat = new THREE.MeshStandardMaterial({
      map: this.sandTex.map,
      normalMap: this.sandTex.normalMap,
      normalScale: new THREE.Vector2(0.7, 0.7),
      roughness: 0.94,
      metalness: 0.0,
    });
    const beach = new THREE.Mesh(sandGeo, sandMat);
    beach.position.set(beachStartX + sandWidth * 0.5, 0, 0);
    beach.receiveShadow = true;
    this.group.add(beach);

    // Lifeguard tower on Lummus Beach
    const tower = new THREE.Group();
    tower.name = 'LifeguardTower';
    tower.position.set(60, 0.02, -18);

    const stiltMat = new THREE.MeshStandardMaterial({ color: '#e8e0d8', roughness: 0.7 });
    const cabinMat = new THREE.MeshStandardMaterial({ color: '#6be5e8', roughness: 0.55 });
    const roofMat = new THREE.MeshStandardMaterial({ color: '#ff6e9c', roughness: 0.5 });

    for (const sx of [-1.4, 1.4]) {
      for (const sz of [-1.4, 1.4]) {
        const stilt = new THREE.Mesh(new THREE.BoxGeometry(0.24, 2.8, 0.24), stiltMat);
        stilt.position.set(sx, 1.4, sz);
        stilt.castShadow = true;
        tower.add(stilt);
      }
    }
    const deck = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.28, 4.2), stiltMat);
    deck.position.y = 2.8;
    deck.castShadow = true;
    tower.add(deck);

    const cabin = new THREE.Mesh(new THREE.BoxGeometry(2.8, 2.4, 2.8), cabinMat);
    cabin.position.y = 4.14;
    cabin.castShadow = true;
    tower.add(cabin);

    const roof = new THREE.Mesh(new THREE.ConeGeometry(2.6, 1.15, 4), roofMat);
    roof.position.y = 5.9;
    roof.rotation.y = Math.PI / 4;
    roof.castShadow = true;
    tower.add(roof);

    const stairs = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.18, 1.2), stiltMat);
    stairs.position.set(-2.9, 1.45, 0);
    stairs.rotation.z = 0.72;
    stairs.castShadow = true;
    tower.add(stairs);
    this.group.add(tower);
    this._registerBoxCollider(60, -18, 2.1, 2.1);

    // Atlantic Ocean surface
    const oceanGeo = new THREE.PlaneGeometry(1100, 1400, 32, 1);
    oceanGeo.rotateX(-Math.PI / 2);
    const oPos = oceanGeo.attributes.position;
    const oColors = new Float32Array(oPos.count * 3);
    const shallowTint = new THREE.Color('#16a2b0');
    const midTint = new THREE.Color('#0c5e8a');
    const deepTint = new THREE.Color('#0b2a54');
    const tmpTint = new THREE.Color();

    for (let i = 0; i < oPos.count; i++) {
      const t = THREE.MathUtils.clamp((oPos.getX(i) + 550) / 1100, 0, 1);
      if (t < 0.1) {
        tmpTint.copy(shallowTint).lerp(midTint, t / 0.1);
      } else {
        tmpTint.copy(midTint).lerp(deepTint, Math.pow((t - 0.1) / 0.9, 0.65));
      }
      oColors[i * 3] = tmpTint.r;
      oColors[i * 3 + 1] = tmpTint.g;
      oColors[i * 3 + 2] = tmpTint.b;
    }
    oceanGeo.setAttribute('color', new THREE.BufferAttribute(oColors, 3));

    this.waterNormalMap.repeat.set(28, 52);
    this.waterNormalMap.needsUpdate = true;
    this.waterNormalMap2 = this.waterNormalMap.clone();
    this.waterNormalMap2.repeat.set(36, 56);
    this.waterNormalMap2.needsUpdate = true;

    const oceanMat = new THREE.MeshPhysicalMaterial({
      color: '#ffffff',
      vertexColors: true,
      roughness: 0.12,
      metalness: 0.12,
      clearcoat: 0.55,
      clearcoatRoughness: 0.08,
      clearcoatNormalMap: this.waterNormalMap2,
      clearcoatNormalScale: new THREE.Vector2(0.42, 0.42),
      reflectivity: 0.85,
      ior: 1.333,
      normalMap: this.waterNormalMap,
      normalScale: new THREE.Vector2(0.65, 0.65),
      envMapIntensity: 1.15,
      transparent: true,
      opacity: 0.96,
    });
    this.waterMesh = new THREE.Mesh(oceanGeo, oceanMat);
    this.waterMesh.position.set(WORLD.waterlineX + 545, -0.22, 0);
    this.waterMesh.receiveShadow = true;
    this.group.add(this.waterMesh);

    const foamMat = new THREE.MeshBasicMaterial({
      color: '#f5e6e8',
      transparent: true,
      opacity: 0.46,
    });
    this.foamMesh = new THREE.Mesh(new THREE.PlaneGeometry(4.5, 920), foamMat);
    this.foamMesh.rotation.x = -Math.PI / 2;
    this.foamMesh.position.set(WORLD.waterlineX - 3.2, -0.17, 0);
    this.group.add(this.foamMesh);

    // Shallow-water swim safety buoy line & deep-ocean walk/drive barrier
    const buoyMat = new THREE.MeshStandardMaterial({ color: '#ff8524', roughness: 0.4 });
    const buoyGeo = new THREE.SphereGeometry(0.32, 10, 8);
    const buoyMatrices = [];
    const dummy = new THREE.Object3D();
    for (let z = -120; z <= 120; z += 16) {
      dummy.position.set(this.shallowWaterMaxX + 0.5, -0.18, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 0.85, 1);
      dummy.updateMatrix();
      buoyMatrices.push(dummy.matrix.clone());
    }
    const buoys = buildInstanced(buoyGeo, buoyMat, buoyMatrices, { castShadow: true });
    if (buoys) this.group.add(buoys);

    const rope = new THREE.Mesh(
      new THREE.CylinderGeometry(0.035, 0.035, 248, 6),
      new THREE.MeshStandardMaterial({ color: '#ffe375', roughness: 0.7 })
    );
    rope.rotation.x = Math.PI / 2;
    rope.position.set(this.shallowWaterMaxX + 0.5, -0.16, 0);
    this.group.add(rope);

    // Prevent players & vehicles from walking/driving out into deep ocean water (z >= -128)
    this._registerBoxCollider(this.shallowWaterMaxX + 10.0, 65, 10.0, 195);
    const deepWaterBody = new CANNON.Body({ mass: 0 });
    deepWaterBody.addShape(new CANNON.Box(new CANNON.Vec3(2.0, 4.0, 195)));
    deepWaterBody.position.set(this.shallowWaterMaxX + 2.0, 1.5, 65);
    this.physicsWorld.addBody(deepWaterBody);

    // Spawn wind-swaying coastal dune grass along the beach/seawall border
    this.foley.spawnDuneGrass({
      boardwalkOuterX: WORLD.boardwalkOuterX,
      crosswalks: WORLD.crosswalks,
    });
  }

  _buildPalmTrees() {
    const rand = mulberry32(4242);

    const trunkMat = new THREE.MeshStandardMaterial({
      color: '#7a6354',
      roughness: 0.9,
      metalness: 0.02,
    });

    const frondGeo = this._createPalmFrondGeometry();
    const frondMat = new THREE.MeshPhysicalMaterial({
      color: '#2e6f3e',
      roughness: 0.56,
      metalness: 0.02,
      sheen: 0.35,
      sheenRoughness: 0.45,
      sheenColor: new THREE.Color(0x88cc44),
      side: THREE.DoubleSide,
    });

    // Attach unified global wind shader to palm fronds
    this.foley.attachWindShader(frondMat, {
      mode: 'frond',
      swayAmp: 0.26,
      freq: 1.48,
      heightStart: 0.15,
      heightEnd: 3.6,
    });

    const coconutMat = new THREE.MeshStandardMaterial({ color: '#4c3522', roughness: 0.82 });
    const coconutGeo = new THREE.SphereGeometry(0.14, 7, 7);

    const nearSpawn = (px, pz) => {
      for (const sp of [WORLD.spawns.male, WORLD.spawns.female]) {
        if (Math.hypot(px - sp.x, pz - sp.z) < 8.5) return true;
      }
      return false;
    };
    const placements = [];
    for (let z = -108; z <= 108; z += 16) {
      if (WORLD.crosswalks.some((cw) => Math.abs(cw.z - z) < 6.5)) continue;
      const wx = -10.8;
      const wz = z + (rand() - 0.5) * 1.4;
      if (!nearSpawn(wx, wz)) {
        placements.push({ x: wx, y: WORLD.curbHeight, z: wz, lean: 0.55 + rand() * 0.35, h: 9.5 + rand() * 3.8, planter: true });
      }
      const ex = 10.9;
      const ez = z + 4 + (rand() - 0.5) * 1.6;
      if (!nearSpawn(ex, ez)) {
        placements.push({ x: ex, y: WORLD.curbHeight, z: ez, lean: -0.45 - rand() * 0.35, h: 10.0 + rand() * 4.0, planter: true });
      }
    }
    for (let z = -104; z <= 104; z += 14) {
      placements.push({
        x: 21.5 + rand() * 9.5,
        y: WORLD.curbHeight,
        z: z + (rand() - 0.5) * 4,
        lean: (rand() - 0.5) * 0.9,
        h: 10.5 + rand() * 4.8,
        planter: false,
      });
    }

    this.palmPlacements = placements;

    for (const p of placements) {
      const tree = new THREE.Group();
      tree.position.set(p.x, p.y, p.z);

      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(p.lean * 0.35, p.h * 0.33, (rand() - 0.5) * 0.3),
        new THREE.Vector3(p.lean * 0.85, p.h * 0.68, (rand() - 0.5) * 0.45),
        new THREE.Vector3(p.lean, p.h, (rand() - 0.5) * 0.5),
      ]);

      const trunkGeo = new THREE.TubeGeometry(curve, 12, 0.22, 8, false);
      const posAttr = trunkGeo.attributes.position;
      const v = new THREE.Vector3();
      const center = new THREE.Vector3();
      for (let i = 0; i < posAttr.count; i++) {
        v.fromBufferAttribute(posAttr, i);
        const t = Math.max(0, Math.min(1, v.y / p.h));
        curve.getPointAt(t, center);
        const taper = 1.25 - t * 0.58;
        v.sub(center).multiplyScalar(taper).add(center);
        posAttr.setXYZ(i, v.x, v.y, v.z);
      }
      trunkGeo.computeVertexNormals();

      const trunk = new THREE.Mesh(trunkGeo, trunkMat);
      trunk.castShadow = true;
      trunk.receiveShadow = true;
      tree.add(trunk);

      const tip = curve.getPointAt(1);
      const crown = new THREE.Group();
      crown.position.copy(tip);

      for (let c = 0; c < 4; c++) {
        const ang = (c / 4) * Math.PI * 2 + rand() * 0.4;
        const coco = new THREE.Mesh(coconutGeo, coconutMat);
        coco.position.set(Math.cos(ang) * 0.22, -0.25, Math.sin(ang) * 0.22);
        crown.add(coco);
      }

      const numFronds = 11;
      for (let f = 0; f < numFronds; f++) {
        const frond = new THREE.Mesh(frondGeo, frondMat);
        const ang = (f / numFronds) * Math.PI * 2 + rand() * 0.25;
        const tier = f % 2 === 0 ? 0.16 : -0.22;
        frond.rotation.order = 'YXZ';
        frond.rotation.y = ang;
        frond.rotation.x = tier + (rand() - 0.5) * 0.14;
        const sc = 0.85 + rand() * 0.34;
        frond.scale.set(sc, sc, sc);
        frond.castShadow = true;
        crown.add(frond);
      }

      tree.add(crown);
      this.palmCrowns.push({
        crown,
        phase: p.x * 0.31 + p.z * 0.23,
      });
      this.group.add(tree);

      this.obstacles.push({ x: p.x, z: p.z, radius: p.planter ? 0.82 : 0.52 });
      const pBody = new CANNON.Body({ mass: 0 });
      pBody.addShape(new CANNON.Cylinder(0.3, 0.34, 3.6, 8));
      pBody.position.set(p.x, 1.8, p.z);
      this.physicsWorld.addBody(pBody);
    }
  }

  _createPalmFrondGeometry() {
    const segs = 10;
    const len = 3.8;
    const maxW = 0.82;
    const positions = [];
    const indices = [];
    const uvs = [];

    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const z = t * len;
      const archY = Math.sin(t * Math.PI * 0.85) * 0.65 - t * t * 1.35;
      const halfW = Math.sin(Math.pow(t, 0.72) * Math.PI) * maxW;

      positions.push(-halfW, archY - 0.18 * (halfW / maxW), z);
      positions.push(0, archY, z);
      positions.push(halfW, archY - 0.18 * (halfW / maxW), z);

      uvs.push(0, t, 0.5, t, 1, t);

      if (i < segs) {
        const row = i * 3;
        const next = (i + 1) * 3;
        indices.push(row, next, row + 1);
        indices.push(row + 1, next, next + 1);
        indices.push(row + 1, next + 1, row + 2);
        indices.push(row + 2, next + 1, next + 2);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  _buildStreetPropsAndLamps() {
    const poleMat = new THREE.MeshStandardMaterial({ color: '#1f2833', roughness: 0.35, metalness: 0.82 });
    const globeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.48, 1.08, 0.76) });

    // Shift streetlamps clear of every crosswalk & curb ramp
    const clearLampZ = (rawZ) => {
      for (const cw of WORLD.crosswalks) {
        const dz = rawZ - cw.z;
        if (Math.abs(dz) < 6.4) {
          return cw.z + (dz >= 0 ? 6.6 : -6.6);
        }
      }
      return rawZ;
    };

    const lampPositions = [];
    for (let z = -98; z <= 98; z += 22) {
      const curbZ = clearLampZ(z);
      const bwZ = clearLampZ(z + 11);
      lampPositions.push({ x: -10.35, y: WORLD.curbHeight, z: curbZ, dir: 1 });
      lampPositions.push({ x: 10.35, y: WORLD.curbHeight, z: curbZ, dir: -1 });
      lampPositions.push({ x: WORLD.boardwalkOuterX - 0.65, y: WORLD.boardwalkY, z: bwZ, dir: -1 });
    }

    const postGeo = new THREE.CylinderGeometry(0.06, 0.11, 5.4, 8);
    const armGeo = new THREE.BoxGeometry(1.15, 0.08, 0.08);
    const globeGeo = new THREE.SphereGeometry(0.24, 12, 10);

    const posts = new THREE.InstancedMesh(postGeo, poleMat, lampPositions.length);
    const arms = new THREE.InstancedMesh(armGeo, poleMat, lampPositions.length);
    const globes = new THREE.InstancedMesh(globeGeo, globeMat, lampPositions.length);
    posts.castShadow = true;

    const poolCanvas = document.createElement('canvas');
    poolCanvas.width = 128;
    poolCanvas.height = 128;
    const pCtx = poolCanvas.getContext('2d');
    const pGrad = pCtx.createRadialGradient(64, 64, 4, 64, 64, 62);
    pGrad.addColorStop(0, 'rgba(255, 195, 130, 0.24)');
    pGrad.addColorStop(0.55, 'rgba(255, 165, 105, 0.08)');
    pGrad.addColorStop(1, 'rgba(255, 150, 90, 0.0)');
    pCtx.fillStyle = pGrad;
    pCtx.fillRect(0, 0, 128, 128);
    const poolTex = new THREE.CanvasTexture(poolCanvas);
    poolTex.colorSpace = THREE.SRGBColorSpace;
    const poolMat = new THREE.MeshBasicMaterial({
      map: poolTex,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const poolGeo = new THREE.PlaneGeometry(8.5, 8.5);
    poolGeo.rotateX(-Math.PI / 2);
    const poolMatrices = [];

    const dummy = new THREE.Object3D();
    lampPositions.forEach((lp, i) => {
      dummy.position.set(lp.x, lp.y + 2.7, lp.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      posts.setMatrixAt(i, dummy.matrix);

      dummy.position.set(lp.x + lp.dir * 0.55, lp.y + 5.36, lp.z);
      dummy.updateMatrix();
      arms.setMatrixAt(i, dummy.matrix);

      dummy.position.set(lp.x + lp.dir * 1.05, lp.y + 5.2, lp.z);
      dummy.updateMatrix();
      globes.setMatrixAt(i, dummy.matrix);

      // Add Cannon-es static cylinder collider + player obstacle to EVERY Ocean Drive & boardwalk streetlamp
      this.obstacles.push({ x: lp.x, z: lp.z, radius: 0.36 });
      const lampBody = new CANNON.Body({ mass: 0 });
      lampBody.addShape(new CANNON.Cylinder(0.14, 0.18, 5.4, 8));
      lampBody.position.set(lp.x, lp.y + 2.7, lp.z);
      this.physicsWorld.addBody(lampBody);

      if (Math.abs(lp.x) < 12) {
        dummy.position.set(lp.x + lp.dir * 1.35, 0.018, lp.z);
        dummy.updateMatrix();
        poolMatrices.push(dummy.matrix.clone());
      }

      if (Math.abs(lp.x) < 12 && (lp.z === -10 || lp.z === 34) && lp.x > 0) {
        const pl = new THREE.PointLight('#ffbe88', 20, 32, 1.5);
        pl.position.set(lp.x + lp.dir * 1.05, lp.y + 5.0, lp.z);
        this.group.add(pl);
        this.streetLights.push(pl);
      }
    });

    this.group.add(posts, arms, globes);
    const pools = buildInstanced(poolGeo, poolMat, poolMatrices);
    if (pools) this.group.add(pools);

    const planterRimMat = new THREE.MeshStandardMaterial({ color: '#ddd2c6', normalMap: this.stuccoTex.normalMap, roughness: 0.8 });
    const mulchMat = new THREE.MeshStandardMaterial({ color: '#3b2c22', roughness: 0.96 });
    const planterRimGeo = new THREE.CylinderGeometry(0.86, 0.92, 0.28, 8);
    const mulchGeo = new THREE.CylinderGeometry(0.76, 0.76, 0.3, 8);
    const rimMatrices = [];
    const mulchMatrices = [];
    for (const p of this.palmPlacements) {
      if (!p.planter) continue;
      dummy.position.set(p.x, WORLD.curbHeight + 0.14, p.z);
      dummy.rotation.set(0, Math.PI / 8, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      rimMatrices.push(dummy.matrix.clone());
      mulchMatrices.push(dummy.matrix.clone());
    }
    const rims = buildInstanced(planterRimGeo, planterRimMat, rimMatrices, { castShadow: true, receiveShadow: true });
    const mulches = buildInstanced(mulchGeo, mulchMat, mulchMatrices, { receiveShadow: true });
    if (rims) this.group.add(rims);
    if (mulches) this.group.add(mulches);

    // Delegate sidewalk cafe tables, chairs, cones, trash bins & beach balls to knockable Cannon-es dynamic props
    const sidewalkGroundY = Math.min(WORLD.curbHeight, 0.15);
    const hotelZs = [-102, -76, -36, -16, 14, 36, 76, 102];
    this.foley.spawnOceanDriveDynamicProps({
      hotelZs,
      sidewalkY: sidewalkGroundY,
      crosswalks: WORLD.crosswalks,
      boardwalkOuterX: WORLD.boardwalkOuterX,
      waterlineX: WORLD.waterlineX,
    });

    const hydrantMatrices = [];
    const hydrantCapMatrices = [];
    const meterPostMatrices = [];
    const meterHeadMatrices = [];

    for (let z = -90; z <= 90; z += 30) {
      if (WORLD.crosswalks.some((cw) => Math.abs(cw.z - z) < 5.5)) continue;
      const hx = -10.15;
      dummy.position.set(hx, WORLD.curbHeight + 0.36, z);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      hydrantMatrices.push(dummy.matrix.clone());
      dummy.position.set(hx, WORLD.curbHeight + 0.74, z);
      dummy.updateMatrix();
      hydrantCapMatrices.push(dummy.matrix.clone());
      this.obstacles.push({ x: hx, z, radius: 0.35 });

      for (const side of [-1, 1]) {
        const mx = side * 10.05;
        const mz = z + 9;
        dummy.position.set(mx, WORLD.curbHeight + 0.56, mz);
        dummy.updateMatrix();
        meterPostMatrices.push(dummy.matrix.clone());
        dummy.position.set(mx, WORLD.curbHeight + 1.18, mz);
        dummy.updateMatrix();
        meterHeadMatrices.push(dummy.matrix.clone());
        this.obstacles.push({ x: mx, z: mz, radius: 0.25 });
      }
    }

    const hydrantMat = new THREE.MeshStandardMaterial({ color: '#d93438', roughness: 0.38, metalness: 0.35 });
    const hydrantCapMat = new THREE.MeshStandardMaterial({ color: '#f2c138', roughness: 0.35, metalness: 0.55 });
    const meterMat = new THREE.MeshStandardMaterial({ color: '#6b7582', roughness: 0.38, metalness: 0.78 });

    const curbProps = [
      buildInstanced(new THREE.CylinderGeometry(0.14, 0.17, 0.72, 10), hydrantMat, hydrantMatrices, { castShadow: true }),
      buildInstanced(new THREE.SphereGeometry(0.15, 8, 8), hydrantCapMat, hydrantCapMatrices, { castShadow: true }),
      buildInstanced(new THREE.CylinderGeometry(0.038, 0.045, 1.12, 8), meterMat, meterPostMatrices, { castShadow: true }),
      buildInstanced(new THREE.BoxGeometry(0.16, 0.28, 0.12), meterMat, meterHeadMatrices, { castShadow: true }),
    ];
    for (const m of curbProps) {
      if (m) this.group.add(m);
    }

    const bollardGeo = new THREE.CylinderGeometry(0.11, 0.13, 0.85, 10);
    const bollardMat = new THREE.MeshStandardMaterial({ color: '#ddd4cc', roughness: 0.55, metalness: 0.2 });
    const bollards = new THREE.InstancedMesh(bollardGeo, bollardMat, 24);
    bollards.castShadow = true;
    let bIdx = 0;
    for (const cw of WORLD.crosswalks) {
      for (const side of [-1, 1]) {
        for (const dz of [-4.2, -3.2, 3.2, 4.2]) {
          if (bIdx >= 24) break;
          dummy.position.set(side * (WORLD.roadHalfWidth + 0.55), WORLD.curbHeight + 0.425, cw.z + dz);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          bollards.setMatrixAt(bIdx++, dummy.matrix);
        }
      }
    }
    this.group.add(bollards);
  }

  _buildPhysicsBounds() {
    const b = WORLD.bounds;
    const makeWall = (x, y, z, hx, hy, hz) => {
      const body = new CANNON.Body({ mass: 0 });
      body.addShape(new CANNON.Box(new CANNON.Vec3(hx, hy, hz)));
      body.position.set(x, y, z);
      this.physicsWorld.addBody(body);
    };
    makeWall(0, 3, b.minZ - 1, 80, 3, 1);
    makeWall(0, 3, b.maxZ + 1, 80, 3, 1);
    makeWall(b.maxX + 1, 3, 0, 1, 3, 130);
    makeWall(b.minX - 1, 3, 0, 1, 3, 130);
  }

  getWaterDepthAt(x, z) {
    if (z <= -130 || x < WORLD.waterlineX - 3.0) return 0;
    const shorelineX = WORLD.waterlineX - 3.0;
    const slopeSpan = Math.max(12, shorelineX - WORLD.boardwalkOuterX);
    const t = Math.max(0, (x - WORLD.boardwalkOuterX) / slopeSpan);
    const sandY = Math.max(-1.25, 0.22 - t * 0.44);
    return Math.max(0, -0.22 - sandY);
  }

  update(dt, elapsed, foleyContext = null) {
    for (let i = 0; i < this.palmCrowns.length; i++) {
      const c = this.palmCrowns[i];
      c.crown.rotation.z = Math.sin(elapsed * 1.1 + c.phase) * 0.028;
      c.crown.rotation.x = Math.cos(elapsed * 0.85 + c.phase * 1.3) * 0.022;
    }

    if (this.waterNormalMap) {
      this.waterNormalMap.offset.x = (elapsed * 0.028) % 1;
      this.waterNormalMap.offset.y = (elapsed * 0.016) % 1;
    }
    if (this.waterNormalMap2) {
      this.waterNormalMap2.offset.x = (-elapsed * 0.021) % 1;
      this.waterNormalMap2.offset.y = (elapsed * 0.031) % 1;
    }
    if (this.foamMesh) {
      this.foamMesh.position.x = WORLD.waterlineX - 3.2 + Math.sin(elapsed * 1.15) * 0.65;
      this.foamMesh.material.opacity = 0.42 + Math.sin(elapsed * 1.15) * 0.08;
    }

    for (let i = 0; i < this.neonMaterials.length; i++) {
      const mat = this.neonMaterials[i];
      if (!mat.userData.baseColor) mat.userData.baseColor = mat.color.clone();
      const pulse = 0.94 + Math.sin(elapsed * 2.2 + i * 1.1) * 0.06;
      mat.color.copy(mat.userData.baseColor).multiplyScalar(pulse);
    }

    this.crosswalkPhase += dt;
    const cycle = this.crosswalkPhase % 15;
    this.crosswalkGreen = cycle < 10;
    const sigCol = this.crosswalkGreen ? [0.2, 1.35, 0.9] : [1.45, 0.3, 0.36];
    for (const s of this.trafficSignals) {
      s.mat.color.setRGB(sigCol[0], sigCol[1], sigCol[2]);
    }

    this.foley.update(dt, elapsed, foleyContext || {});
  }

  dispose() {
    this.foley?.dispose();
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