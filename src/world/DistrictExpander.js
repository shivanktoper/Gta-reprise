
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { WORLD } from './WorldLayout.js';
import {
  loadPbrTextureSet,
  createFacadeWindowTextures,
  createNeonSignTexture,
} from './ProceduralTextures.js';

/**
 * Expands the Ocean Drive beachfront slice into the connected 2,400m x 2,400m Urban Core:
 * - Downtown Vice Financial & Neon Core (Plaza, Multi-Level Ramped Parking Garage, Helipads, Causeway connectors)
 * - Vice Harbor & Yacht Marina (Promenade, 4 Piers with swim-out ladders, floating yachts)
 * - Biscayne Bay northern horizon with Beer-Lambert water
 * - East Ocean seabed physics slab (x > 70, z < 280)
 * - Single-instance architecture: does NOT instantiate RegionManager or InteriorBuilder
 */
export class DistrictExpander {
  constructor(scene, physicsWorld, { maxAnisotropy = 8, oceanSystem = null, regionManager = null } = {}) {
    this.scene = scene;
    this.physicsWorld = physicsWorld;
    this.maxAnisotropy = maxAnisotropy;
    this.regionManager = regionManager || (typeof window !== 'undefined' ? window.__regionManager : null);

    this.group = new THREE.Group();
    this.group.name = 'DistrictExpander2400m';
    this.scene.add(this.group);

    this.bounds = {
      minX: -1200,
      maxX: 1200,
      minZ: -1200,
      maxZ: 1200,
    };

    this.cameraOccluders = [];
    this.obstacles = [];
    this.boxObstacles = [];
    this.yachts = [];
    this.fountainRing = null;
    this.fountainWater = null;
    this._physicsBodies = [];
    this._disposables = [];

    this.dockZones = [
      { minX: 12, maxX: 56, minZ: -264, maxZ: -132, y: 0.28 },
      { minX: 54, maxX: 142, minZ: -171, maxZ: -165, y: 0.42 },
      { minX: 54, maxX: 142, minZ: -198, maxZ: -192, y: 0.42 },
      { minX: 54, maxX: 142, minZ: -225, maxZ: -219, y: 0.42 },
      { minX: 54, maxX: 142, minZ: -252, maxZ: -246, y: 0.42 },
    ];

    this.oceanSystem =
      oceanSystem ||
      (typeof window !== 'undefined' && window.__oceanSystem) ||
      null;

    this._convertInfinitePlaneToUrbanSlab();

    this._buildTextures();
    this._buildRoadGrid();
    this._buildDowntownUrbanGrounds();
    this._buildDowntownVicePlaza();
    this._buildViceHarborMarina();
    this._buildNorthernBayHorizon();

    const boundSampler = this.sampleGroundHeight.bind(this);
    if (this.oceanSystem?.setGroundSampler) {
      this.oceanSystem.setGroundSampler(boundSampler);
    }
    if (typeof window !== 'undefined') {
      window.__worldGroundSampler = boundSampler;
      window.__districtExpander = this;
      window.__weatherTime?.setGroundSampler?.(boundSampler);
    }
  }

  setRegionManager(regionManager) {
    this.regionManager = regionManager;
  }

  _addPhysicsBody(body) {
    this.physicsWorld.addBody(body);
    this._physicsBodies.push(body);
    return body;
  }

  _convertInfinitePlaneToUrbanSlab() {
    let replacedPlane = false;
    for (const b of this.physicsWorld.bodies) {
      if (b.mass === 0 && b.shapes.length === 1 && b.shapes[0] instanceof CANNON.Plane && Math.abs(b.position.y) < 0.05) {
        b.position.y = -6.0;
        replacedPlane = true;
      }
    }
    if (replacedPlane) {
      const urbanSlab = new CANNON.Body({ mass: 0 });
      urbanSlab.addShape(new CANNON.Box(new CANNON.Vec3(185, 1.0, 280)));
      urbanSlab.position.set(-115, -1.0, 0);
      this._addPhysicsBody(urbanSlab);
    }

    // Ensure East Ocean seabed physics slab covering X [70..1200], Z [-1200..280] (top surface at y = -3.5)
    const hasEastOcean = this.physicsWorld.bodies.some(
      (b) => b.mass === 0 && Math.abs(b.position.x - 635) < 10 && Math.abs(b.position.z + 460) < 10
    );
    if (!hasEastOcean) {
      const eastOceanSlab = new CANNON.Body({ mass: 0 });
      eastOceanSlab.addShape(new CANNON.Box(new CANNON.Vec3(565, 1.0, 740)));
      eastOceanSlab.position.set(635, -4.5, -460);
      this._addPhysicsBody(eastOceanSlab);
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

    const r = Math.max(0.24, Math.min(1.6, Math.min(halfW, halfD)));
    const step = Math.max(0.85, r * 1.9);

    if (halfW <= r * 1.1 && halfD <= r * 1.1) {
      this.obstacles.push({ x: centerX, z: centerZ, radius: r });
      return;
    }

    if (halfW <= r * 1.25) {
      for (let z = centerZ - halfD + r; z <= centerZ + halfD - r + 0.01; z += step) {
        this.obstacles.push({ x: centerX, z, radius: r });
      }
      return;
    }

    if (halfD <= r * 1.25) {
      for (let x = centerX - halfW + r; x <= centerX + halfW - r + 0.01; x += step) {
        this.obstacles.push({ x, z: centerZ, radius: r });
      }
      return;
    }

    const ixMin = centerX - halfW + r;
    const ixMax = centerX + halfW - r;
    const izMin = centerZ - halfD + r;
    const izMax = centerZ + halfD - r;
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
      const r = mImg.data[p];
      const g = mImg.data[p + 1];
      const b = mImg.data[p + 2];
      const lum = (r + g + b) / 3;

      if (lum < 120) {
        mImg.data[p] = Math.round(THREE.MathUtils.lerp(Math.max(r, 44), 48, 0.72));
        mImg.data[p + 1] = Math.round(THREE.MathUtils.lerp(Math.max(g, 47), 51, 0.72));
        mImg.data[p + 2] = Math.round(THREE.MathUtils.lerp(Math.max(b, 54), 59, 0.72));
      }

      const oldRough = rImg.data[p] / 255;
      const blended = THREE.MathUtils.clamp(THREE.MathUtils.lerp(oldRough, 0.46, 0.75), 0.34, 0.62);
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

  _applyRainwaterSheetShader(mat) {
    const sharedWeather =
      (typeof window !== 'undefined' && window.__weatherSharedUniforms) || {
        uWetness: { value: 0.12 },
        uRainIntensity: { value: 0.0 },
        uTime: { value: 0.0 },
      };

    mat.customProgramCacheKey = () => 'vcRainwaterSheetDowntown_v3';
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uWetness = sharedWeather.uWetness;
      shader.uniforms.uRainIntensity = sharedWeather.uRainIntensity;
      shader.uniforms.uTime = sharedWeather.uTime;

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           varying vec3 vRainWorldPos;`
        )
        .replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
           vec4 rwPos = vec4(transformed, 1.0);
           #ifdef USE_INSTANCING
             rwPos = instanceMatrix * rwPos;
           #endif
           rwPos = modelMatrix * rwPos;
           vRainWorldPos = rwPos.xyz;`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform float uWetness;
           uniform float uRainIntensity;
           uniform float uTime;
           varying vec3 vRainWorldPos;
           float rainHashD(vec2 p) {
             return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
           }
           float rainNoiseD(vec2 p) {
             vec2 i = floor(p);
             vec2 f = fract(p);
             vec2 u = f * f * (3.0 - 2.0 * f);
             float a = rainHashD(i);
             float b = rainHashD(i + vec2(1.0, 0.0));
             float c = rainHashD(i + vec2(0.0, 1.0));
             float d = rainHashD(i + vec2(1.0, 1.0));
             return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
           }
           float rainSheetFbmD(vec2 p) {
             vec2 warp = vec2(rainNoiseD(p * 0.65), rainNoiseD(p * 0.65 + vec2(5.2, 1.3)));
             p += (warp - 0.5) * 1.4;
             return rainNoiseD(p) * 0.6 + rainNoiseD(p * 2.1 + 3.1) * 0.28 + rainNoiseD(p * 4.3 + 7.4) * 0.12;
           }`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
           float sheet = smoothstep(0.36 - uWetness * 0.18, 0.72, rainSheetFbmD(vRainWorldPos.xz * 0.055));
           float wetGain = clamp(0.22 + uWetness * 0.78, 0.0, 1.0);
           float ripple = sin(length(fract(vRainWorldPos.xz * 0.7) - 0.5) * 28.0 - uTime * 9.0) * 0.04 * uRainIntensity;
           roughnessFactor = mix(roughnessFactor, clamp(0.11 + ripple, 0.07, 0.28), sheet * wetGain);`
        );
    };
    return mat;
  }

  _buildTextures() {
    this.asphaltTex = loadPbrTextureSet('asphalt', this.maxAnisotropy, 60, 90);
    this._smoothPuddleMaps(this.asphaltTex);
    this.plazaTex = loadPbrTextureSet('marble', this.maxAnisotropy, 18, 18);
    this.boardwalkTex = loadPbrTextureSet('wood_planks', this.maxAnisotropy, 18, 90);
    this.towerWinTex = createFacadeWindowTextures({
      cols: 10,
      rows: 18,
      frameColor: '#1f2336',
      seed: 414,
    });
    this.lobbyWinTex = createFacadeWindowTextures({
      cols: 8,
      rows: 3,
      frameColor: '#252b3b',
      seed: 818,
    });
  }

  _buildRoadGrid() {
    const sideRoadMat = this._applyRainwaterSheetShader(
      new THREE.MeshStandardMaterial({
        color: '#2e323b',
        roughness: 0.64,
        metalness: 0.05,
        normalMap: this.asphaltTex.normalMap,
        normalScale: new THREE.Vector2(0.65, 0.65),
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    );

    const avenueMat = this._applyRainwaterSheetShader(
      new THREE.MeshStandardMaterial({
        map: this.asphaltTex.map,
        roughnessMap: this.asphaltTex.roughnessMap,
        normalMap: this.asphaltTex.normalMap,
        normalScale: new THREE.Vector2(0.82, 0.82),
        roughness: 1.0,
        metalness: 0.06,
        envMapIntensity: 1.15,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      })
    );

    const padMat = this._applyRainwaterSheetShader(
      new THREE.MeshStandardMaterial({
        color: '#30343d',
        roughness: 0.66,
        metalness: 0.06,
        normalMap: this.asphaltTex.normalMap,
        normalScale: new THREE.Vector2(0.65, 0.65),
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      })
    );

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

    // Downtown avenues strictly spanning Z [-270..270] so RegionManager spines connect seamlessly at ±270 without z-fighting
    addAvenue(-145, 0, 18, 540, 0);
    addAvenue(-230, 0, 16, 500, 0);
    addAvenue(-95, -140, 16, 286, Math.PI / 2);
    addAvenue(-115, 140, 16, 250, Math.PI / 2);

    const harborPad = new THREE.Mesh(new THREE.PlaneGeometry(34, 24), padMat);
    harborPad.rotation.x = -Math.PI / 2;
    harborPad.position.set(32, 0.02, -140);
    harborPad.receiveShadow = true;
    this.group.add(harborPad);
  }

  _buildDowntownUrbanGrounds() {
    const urbanConcreteMat = new THREE.MeshStandardMaterial({
      color: '#4e5361',
      map: this.plazaTex.map,
      roughnessMap: this.plazaTex.roughnessMap,
      normalMap: this.plazaTex.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.82,
      metalness: 0.05,
      polygonOffset: true,
      polygonOffsetFactor: 3,
      polygonOffsetUnits: 3,
    });

    const outerLotMat = new THREE.MeshStandardMaterial({
      color: '#414653',
      roughness: 0.86,
      metalness: 0.04,
      normalMap: this.asphaltTex.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      polygonOffset: true,
      polygonOffsetFactor: 4,
      polygonOffsetUnits: 4,
    });

    // Strictly bounded to X [-300..-38], Z [-280..280]
    const downtownGround = new THREE.Mesh(new THREE.PlaneGeometry(262, 560), outerLotMat);
    downtownGround.rotation.x = -Math.PI / 2;
    downtownGround.position.set(-169, -0.008, 0);
    downtownGround.receiveShadow = true;
    this.group.add(downtownGround);

    const lotBlocks = [
      { x: -112, z: 0, w: 48, d: 256 },
      { x: -182, z: -102, w: 58, d: 154 },
      { x: -182, z: 102, w: 58, d: 154 },
      { x: -214, z: 0, w: 22, d: 52 },
      { x: -264, z: 0, w: 56, d: 500 },
      { x: -112, z: -212, w: 132, d: 120 },
      { x: -112, z: 212, w: 132, d: 120 },
    ];
    for (const lb of lotBlocks) {
      const lot = new THREE.Mesh(new THREE.PlaneGeometry(lb.w, lb.d), urbanConcreteMat);
      lot.rotation.x = -Math.PI / 2;
      lot.position.set(lb.x, 0.002, lb.z);
      lot.receiveShadow = true;
      this.group.add(lot);
    }

    const garageSubFloor = new THREE.Mesh(new THREE.PlaneGeometry(42, 40), urbanConcreteMat);
    garageSubFloor.rotation.x = -Math.PI / 2;
    garageSubFloor.position.set(-112, 0.016, -104);
    garageSubFloor.receiveShadow = true;
    this.group.add(garageSubFloor);

    const poleMat = new THREE.MeshStandardMaterial({ color: '#1f2833', roughness: 0.35, metalness: 0.82 });
    const globeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.42, 1.08, 0.78) });
    const postGeo = new THREE.CylinderGeometry(0.06, 0.1, 5.4, 8);
    const globeGeo = new THREE.SphereGeometry(0.24, 10, 8);

    // Plaza lamps shifted clear of Bank (-182, -30) and Ammu-Nation (-182, +30) doors
    const lampCoords = [
      { x: -135, z: -72 },
      { x: -135, z: -24 },
      { x: -135, z: 24 },
      { x: -135, z: 72 },
      { x: -155, z: -72 },
      { x: -155, z: 24 },
      { x: -155, z: 72 },
      { x: -198, z: -22 },
      { x: -166, z: 22 },
      { x: -206, z: -24 },
      { x: -206, z: 24 },
      { x: -222, z: -54 },
      { x: -222, z: 54 },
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
      this._addPhysicsBody(lBody);

      if (idx % 2 === 0) {
        const pl = new THREE.PointLight('#ffca96', 18, 38, 1.45);
        pl.position.set(lc.x, 5.2, lc.z);
        pl.userData.isStreetLamp = true;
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

    const fountain = new THREE.Group();
    fountain.position.set(-182, 0.0, 0);
    const stoneMat = new THREE.MeshStandardMaterial({ color: '#e6ddd4', roughness: 0.65 });
    const darkStoneMat = new THREE.MeshStandardMaterial({ color: '#c4b8ac', roughness: 0.72 });

    const baseStep1 = new THREE.Mesh(new THREE.CylinderGeometry(8.1, 8.4, 0.32, 28), darkStoneMat);
    baseStep1.position.y = 0.12;
    baseStep1.castShadow = true;
    baseStep1.receiveShadow = true;
    fountain.add(baseStep1);

    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(7.35, 7.65, 0.32, 28), stoneMat);
    plinth.position.y = 0.4;
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    fountain.add(plinth);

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
    this._addPhysicsBody(fBody);

    const glassTowerMat = new THREE.MeshPhysicalMaterial({
      map: this.towerWinTex.map,
      emissiveMap: this.towerWinTex.emissiveMap,
      emissive: new THREE.Color('#ffd4aa'),
      emissiveIntensity: 0.44,
      roughnessMap: this.towerWinTex.roughnessMap,
      roughness: 1.0,
      metalness: 0.25,
      clearcoat: 0.8,
      clearcoatRoughness: 0.1,
      reflectivity: 0.9,
      envMapIntensity: 1.25,
    });
    glassTowerMat.userData.isWindowFacade = true;
    glassTowerMat.userData.dayEmissive = 0.24;
    glassTowerMat.userData.nightEmissive = 0.92;

    const lobbyGlassMat = new THREE.MeshPhysicalMaterial({
      map: this.lobbyWinTex.map,
      emissiveMap: this.lobbyWinTex.emissiveMap,
      emissive: new THREE.Color('#ffe0ba'),
      emissiveIntensity: 0.58,
      roughness: 0.12,
      metalness: 0.2,
      clearcoat: 0.92,
      envMapIntensity: 1.35,
    });
    lobbyGlassMat.userData.isWindowFacade = true;
    lobbyGlassMat.userData.dayEmissive = 0.34;
    lobbyGlassMat.userData.nightEmissive = 1.0;

    const travertineMat = new THREE.MeshStandardMaterial({
      color: '#cfc5b8',
      map: this.plazaTex.map,
      roughnessMap: this.plazaTex.roughnessMap,
      normalMap: this.plazaTex.normalMap,
      roughness: 0.72,
    });
    const concreteFrameMat = new THREE.MeshStandardMaterial({ color: '#333848', roughness: 0.7 });
    const mullionMat = new THREE.MeshStandardMaterial({ color: '#1c222d', roughness: 0.32, metalness: 0.82 });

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

      const plinth = new THREE.Mesh(new THREE.BoxGeometry(tw.d + 1.8, 0.95, tw.w + 1.8), travertineMat);
      plinth.position.y = 0.475;
      plinth.castShadow = true;
      plinth.receiveShadow = true;
      grp.add(plinth);

      const lobbyGlass = new THREE.Mesh(
        new THREE.BoxGeometry(tw.d - 1.5, 8.25, tw.w - 1.5),
        lobbyGlassMat
      );
      lobbyGlass.position.y = 0.95 + 4.125;
      lobbyGlass.castShadow = true;
      lobbyGlass.receiveShadow = true;
      grp.add(lobbyGlass);

      for (const cx of [-1, 1]) {
        for (const cz of [-1, 1]) {
          const col = new THREE.Mesh(new THREE.BoxGeometry(1.5, 9.2, 1.5), travertineMat);
          col.position.set(cx * (tw.d * 0.5 - 0.5), 4.6, cz * (tw.w * 0.5 - 0.5));
          col.castShadow = true;
          grp.add(col);
        }
      }
      for (const mx of [-tw.d * 0.25, 0, tw.d * 0.25]) {
        for (const sideZ of [-1, 1]) {
          const mul = new THREE.Mesh(new THREE.BoxGeometry(0.24, 8.4, 0.34), mullionMat);
          mul.position.set(mx, 5.1, sideZ * (tw.w * 0.5 - 0.62));
          grp.add(mul);
        }
      }
      for (const mz of [-tw.w * 0.25, 0, tw.w * 0.25]) {
        for (const sideX of [-1, 1]) {
          const mul = new THREE.Mesh(new THREE.BoxGeometry(0.34, 8.4, 0.24), mullionMat);
          mul.position.set(sideX * (tw.d * 0.5 - 0.62), 5.1, mz);
          grp.add(mul);
        }
      }

      const podiumCornice = new THREE.Mesh(new THREE.BoxGeometry(tw.d + 0.8, 0.9, tw.w + 0.8), concreteFrameMat);
      podiumCornice.position.y = 9.65;
      podiumCornice.castShadow = true;
      grp.add(podiumCornice);

      const shaft = new THREE.Mesh(new THREE.BoxGeometry(tw.d * 0.86, tw.h - 10, tw.w * 0.86), glassTowerMat);
      shaft.position.y = 10 + (tw.h - 10) * 0.5;
      shaft.castShadow = true;
      shaft.receiveShadow = true;
      grp.add(shaft);
      this.cameraOccluders.push(lobbyGlass, shaft);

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
      this._registerBoxCollider(tw.x, tw.z, tw.d * 0.5 + 0.4, tw.w * 0.5 + 0.4);

      const tBody = new CANNON.Body({ mass: 0 });
      tBody.addShape(new CANNON.Box(new CANNON.Vec3(tw.d * 0.5 + 0.4, tw.h * 0.5, tw.w * 0.5 + 0.4)));
      tBody.position.set(tw.x, tw.h * 0.5, tw.z);
      this._addPhysicsBody(tBody);
    }

    this._buildHollowParkingGarage();
  }

  /**
   * 4-level Downtown Parking Garage with right-side up sloped driveable ramps (0->1->2->3 Roof)
   * and Cannon-es parapet guard wall colliders on all elevated decks.
   */
  _buildHollowParkingGarage() {
    const gx = -112;
    const gz = -104;
    const garage = new THREE.Group();
    garage.name = 'DowntownParkingGarage';
    garage.position.set(gx, 0, gz);

    const slabMat = new THREE.MeshStandardMaterial({
      color: '#8f96a2',
      map: this.plazaTex.map,
      normalMap: this.plazaTex.normalMap,
      roughness: 0.86,
    });
    const deckAsphaltMat = new THREE.MeshStandardMaterial({
      color: '#333844',
      roughness: 0.84,
      normalMap: this.asphaltTex.normalMap,
    });
    const stripeMat = new THREE.MeshBasicMaterial({ color: '#f5b832' });

    const groundSlab = new THREE.Mesh(new THREE.BoxGeometry(26, 0.44, 24), slabMat);
    groundSlab.position.y = 0.22;
    groundSlab.receiveShadow = true;
    garage.add(groundSlab);

    const groundDeckPad = new THREE.Mesh(new THREE.PlaneGeometry(24.6, 22.6), deckAsphaltMat);
    groundDeckPad.rotation.x = -Math.PI / 2;
    groundDeckPad.position.y = 0.45;
    groundDeckPad.receiveShadow = true;
    garage.add(groundDeckPad);

    const groundBody = new CANNON.Body({ mass: 0 });
    groundBody.addShape(new CANNON.Box(new CANNON.Vec3(13, 0.22, 12)));
    groundBody.position.set(gx, 0.22, gz);
    this._addPhysicsBody(groundBody);

    // Upper levels 1, 2, 3 + solid parapet physics colliders
    for (let lvl = 1; lvl < 4; lvl++) {
      const y = lvl * 3.8;

      const mainDeck = new THREE.Mesh(new THREE.BoxGeometry(17.4, 0.44, 24), slabMat);
      mainDeck.position.set(-4.3, y + 0.22, 0);
      mainDeck.castShadow = true;
      mainDeck.receiveShadow = true;
      garage.add(mainDeck);

      const mainPad = new THREE.Mesh(new THREE.PlaneGeometry(16.4, 22.6), deckAsphaltMat);
      mainPad.rotation.x = -Math.PI / 2;
      mainPad.position.set(-4.3, y + 0.45, 0);
      mainPad.receiveShadow = true;
      garage.add(mainPad);

      const mainBody = new CANNON.Body({ mass: 0 });
      mainBody.addShape(new CANNON.Box(new CANNON.Vec3(8.7, 0.22, 12)));
      mainBody.position.set(gx - 4.3, y + 0.22, gz);
      this._addPhysicsBody(mainBody);

      for (const lz of [-9.75, 9.75]) {
        const landing = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.44, 4.5), slabMat);
        landing.position.set(8.7, y + 0.22, lz);
        landing.castShadow = true;
        landing.receiveShadow = true;
        garage.add(landing);

        const lPad = new THREE.Mesh(new THREE.PlaneGeometry(8.2, 4.3), deckAsphaltMat);
        lPad.rotation.x = -Math.PI / 2;
        lPad.position.set(8.7, y + 0.45, lz);
        lPad.receiveShadow = true;
        garage.add(lPad);

        const lBody = new CANNON.Body({ mass: 0 });
        lBody.addShape(new CANNON.Box(new CANNON.Vec3(4.3, 0.22, 2.25)));
        lBody.position.set(gx + 8.7, y + 0.22, gz + lz);
        this._addPhysicsBody(lBody);
      }

      const addParapet = (lx, lz, w, d) => {
        const wall = new THREE.Mesh(new THREE.BoxGeometry(w, 1.05, d), slabMat);
        wall.position.set(lx, y + 0.96, lz);
        wall.castShadow = true;
        garage.add(wall);

        const pBody = new CANNON.Body({ mass: 0 });
        pBody.addShape(new CANNON.Box(new CANNON.Vec3(w * 0.5, 0.525, d * 0.5)));
        pBody.position.set(gx + lx, y + 0.96, gz + lz);
        this._addPhysicsBody(pBody);
      };

      addParapet(0, -11.8, 26, 0.4);
      addParapet(0, 11.8, 26, 0.4);
      addParapet(-12.8, 0, 0.4, 24);
      addParapet(12.8, 0, 0.4, 24);
    }

    // 3 Right-Side-Up Sloped Concrete Drive Ramps connecting Level 0 -> 1 -> 2 -> 3
    this._garageRamps = [
      { lx: 6.55, halfW: 2.1, zStart: 7.5, zEnd: -7.5, yStart: 0.44, yEnd: 4.24 },
      { lx: 10.85, halfW: 2.1, zStart: -7.5, zEnd: 7.5, yStart: 4.24, yEnd: 8.04 },
      { lx: 6.55, halfW: 2.1, zStart: 7.5, zEnd: -7.5, yStart: 8.04, yEnd: 11.84 },
    ];

    for (const r of this._garageRamps) {
      const dz = r.zEnd - r.zStart;
      const dy = r.yEnd - r.yStart;
      const run = Math.abs(dz);
      const hyp = Math.hypot(run, dy);
      // Right-handed X rotation: +alpha raises -Z end (dz < 0); -alpha raises +Z end (dz > 0)
      const alpha = Math.atan2(dy, run);
      const pitch = dz < 0 ? alpha : -alpha;

      const midZ = (r.zStart + r.zEnd) * 0.5;
      const midY = (r.yStart + r.yEnd) * 0.5;

      const rampGroup = new THREE.Group();
      rampGroup.position.set(r.lx, midY, midZ);
      rampGroup.rotation.x = pitch;

      // Solid slab with top face strictly at local y = 0 (right-side up)
      const rampMesh = new THREE.Mesh(new THREE.BoxGeometry(r.halfW * 2, 0.36, hyp), slabMat);
      rampMesh.position.set(0, -0.18, 0);
      rampMesh.castShadow = true;
      rampMesh.receiveShadow = true;
      rampGroup.add(rampMesh);

      // Asphalt surface box (double-thick 0.025m box so never culled or upside down)
      const rampPad = new THREE.Mesh(new THREE.BoxGeometry(r.halfW * 1.86, 0.025, hyp), deckAsphaltMat);
      rampPad.position.set(0, 0.005, 0);
      rampPad.receiveShadow = true;
      rampGroup.add(rampPad);

      const arrowStrip = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.03, hyp * 0.72), stripeMat);
      arrowStrip.position.set(0, 0.01, 0);
      rampGroup.add(arrowStrip);

      // Side curb guards along the ramp edges
      for (const sideX of [-r.halfW + 0.1, r.halfW - 0.1]) {
        const curb = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.32, hyp), slabMat);
        curb.position.set(sideX, 0.16, 0);
        rampGroup.add(curb);
      }

      garage.add(rampGroup);

      // Exact aligned Cannon-es ramp box (local (0, -0.18, 0) rotated around X by pitch)
      const rampBody = new CANNON.Body({ mass: 0 });
      rampBody.addShape(new CANNON.Box(new CANNON.Vec3(r.halfW, 0.18, hyp * 0.5)));
      rampBody.position.set(
        gx + r.lx,
        midY - 0.18 * Math.cos(pitch),
        gz + midZ + 0.18 * Math.sin(pitch)
      );
      rampBody.quaternion.setFromEuler(pitch, 0, 0);
      this._addPhysicsBody(rampBody);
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
      this._addPhysicsBody(wBody);

      this._registerBoxCollider(gx + lx, gz + lz, w * 0.5, d * 0.5);
    };

    addPerimeterWall(0, -11.75, 26, 0.5, 3.6);
    addPerimeterWall(-12.75, 0, 0.5, 24, 3.6);
    addPerimeterWall(-9.5, 11.75, 7, 0.5, 3.6);
    addPerimeterWall(9.5, 11.75, 7, 0.5, 3.6);
    addPerimeterWall(12.75, -8.5, 0.5, 7, 3.6);
    addPerimeterWall(12.75, 8.5, 0.5, 7, 3.6);

    const pillarGeo = new THREE.BoxGeometry(0.75, 11.8, 0.75);
    for (const px of [-12.2, -4.5, 4.1, 12.2]) {
      for (const pz of [-11.5, 11.5]) {
        const col = new THREE.Mesh(pillarGeo, slabMat);
        col.position.set(px, 5.9, pz);
        col.castShadow = true;
        garage.add(col);

        const pBody = new CANNON.Body({ mass: 0 });
        pBody.addShape(new CANNON.Box(new CANNON.Vec3(0.4, 5.9, 0.4)));
        pBody.position.set(gx + px, 5.9, gz + pz);
        this._addPhysicsBody(pBody);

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

  _createWaterlineYachtGeometry() {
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
    this._addPhysicsBody(promBody);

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
      this._addPhysicsBody(pierBody);

      for (let px = 58; px <= 140; px += 10) {
        for (const side of [-2.85, 2.85]) {
          dummy.position.set(px, 0.55, pz + side);
          dummy.rotation.set(0, 0, 0);
          dummy.updateMatrix();
          pilingMatrices.push(dummy.matrix.clone());
        }
      }

      // Leave a 4m boarding ladder opening on south side (side = +2.86, x in [103..107]) for ocean swim-out
      for (const side of [-2.86, 2.86]) {
        const segRanges = side > 0
          ? [[56.25, 103.0], [107.0, 141.75]]
          : [[56.25, 141.75]];

        for (const [railStartX, railEndX] of segRanges) {
          const railLen = railEndX - railStartX;
          const railMidX = (railStartX + railEndX) * 0.5;

          const topRail = new THREE.Mesh(new THREE.BoxGeometry(railLen, 0.08, 0.1), timberRailMat);
          topRail.position.set(railMidX, 0.42 + 1.0, pz + side);
          topRail.castShadow = true;
          this.group.add(topRail);

          const midRail = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, railLen, 6), railCableMat);
          midRail.rotation.z = Math.PI / 2;
          midRail.position.set(railMidX, 0.42 + 0.56, pz + side);
          this.group.add(midRail);

          const lowRail = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, railLen, 6), railCableMat);
          lowRail.rotation.z = Math.PI / 2;
          lowRail.position.set(railMidX, 0.42 + 0.28, pz + side);
          this.group.add(lowRail);

          for (let sx = railStartX + 0.25; sx <= railEndX - 0.25; sx += 5) {
            dummy.position.set(sx, 0.42 + 0.51, pz + side);
            dummy.rotation.set(0, 0, 0);
            dummy.updateMatrix();
            stanchionMatrices.push(dummy.matrix.clone());
          }

          const railCollider = new CANNON.Body({ mass: 0 });
          railCollider.addShape(new CANNON.Box(new CANNON.Vec3(railLen * 0.5, 0.65, 0.14)));
          railCollider.position.set(railMidX, 0.42 + 0.55, pz + side);
          this._addPhysicsBody(railCollider);
          this._registerBoxCollider(railMidX, pz + side, railLen * 0.5, 0.22);
        }
      }

      // Swim-out wooden step ladder at x = 105 on south pier edge
      for (let step = 0; step < 3; step++) {
        const rung = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.08, 0.26), timberRailMat);
        rung.position.set(105, -0.35 + step * 0.34, pz + 3.05);
        this.group.add(rung);
      }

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
      this._addPhysicsBody(endCollider);
      this._registerBoxCollider(141.75, pz, 0.22, 2.86);
    }

    const sortedPiers = [...pierZs].sort((a, b) => a - b);
    let promCursor = -263;
    const promSegments = [];
    for (const pz of sortedPiers) {
      if (pz - 3.1 - promCursor > 1.0) {
        promSegments.push([promCursor, pz - 3.1]);
      }
      promCursor = pz + 3.1;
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
      prCollider.addShape(new CANNON.Box(new CANNON.Vec3(0.18, 0.65, len * 0.5)));
      prCollider.position.set(55.6, 0.28 + 0.55, midZ);
      this._addPhysicsBody(prCollider);
      this._registerBoxCollider(55.6, midZ, 0.24, len * 0.5);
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

    const club = new THREE.Group();
    club.position.set(24, 0.0, -176);
    const plinthStoneMat = new THREE.MeshStandardMaterial({ color: '#ddd4c8', roughness: 0.78 });
    const plinthTrimMat = new THREE.MeshStandardMaterial({ color: '#bdb2a4', roughness: 0.82 });
    const timberSoffitMat = new THREE.MeshStandardMaterial({ color: '#7d5434', roughness: 0.76 });
    const clubGlassMat = new THREE.MeshPhysicalMaterial({
      map: this.lobbyWinTex.map,
      emissiveMap: this.lobbyWinTex.emissiveMap,
      emissive: new THREE.Color('#ffdcb4'),
      emissiveIntensity: 0.55,
      roughness: 0.12,
      metalness: 0.18,
      clearcoat: 0.9,
      envMapIntensity: 1.35,
    });
    clubGlassMat.userData.isWindowFacade = true;
    clubGlassMat.userData.dayEmissive = 0.3;
    clubGlassMat.userData.nightEmissive = 0.96;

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

    for (let s = 0; s < 3; s++) {
      const step = new THREE.Mesh(new THREE.BoxGeometry(1.1 - s * 0.28, 0.2, 6.4), plinthStoneMat);
      step.position.set(9.45 - s * 0.32, 0.32 + s * 0.2, 0);
      step.receiveShadow = true;
      club.add(step);
    }

    const clubGlassCore = new THREE.Mesh(new THREE.BoxGeometry(14.8, 7.6, 22.8), clubGlassMat);
    clubGlassCore.position.y = 0.9 + 3.8;
    clubGlassCore.castShadow = true;
    clubGlassCore.receiveShadow = true;
    club.add(clubGlassCore);
    this.cameraOccluders.push(clubGlassCore);

    for (const cz of [-11.4, -5.7, 0, 5.7, 11.4]) {
      for (const cx of [-7.7, 7.7]) {
        const col = new THREE.Mesh(new THREE.BoxGeometry(0.95, 8.2, 0.95), plinthStoneMat);
        col.position.set(cx, 0.9 + 4.1, cz);
        col.castShadow = true;
        club.add(col);
      }
    }

    const roofCornice = new THREE.Mesh(new THREE.BoxGeometry(17.4, 0.95, 25.2), plinthStoneMat);
    roofCornice.position.y = 0.9 + 8.35;
    roofCornice.castShadow = true;
    club.add(roofCornice);

    const roofSoffit = new THREE.Mesh(new THREE.BoxGeometry(16.6, 0.22, 24.4), timberSoffitMat);
    roofSoffit.position.y = 0.9 + 7.82;
    club.add(roofSoffit);

    const clubNeon = new THREE.Mesh(
      new THREE.BoxGeometry(17.55, 0.24, 25.35),
      new THREE.MeshBasicMaterial({ color: new THREE.Color('#3cf2ff').multiplyScalar(1.18) })
    );
    clubNeon.position.y = 0.9 + 8.85;
    club.add(clubNeon);

    const clubSignBack = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 3.2, 11.8),
      new THREE.MeshStandardMaterial({ color: '#1b1426', roughness: 0.6, metalness: 0.5 })
    );
    clubSignBack.position.set(8.65, 0.9 + 6.3, 0);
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
    clubSign.position.set(8.8, 0.9 + 6.3, 0);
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
    this._addPhysicsBody(cBody);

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

      const keel = new THREE.Mesh(keelGeo, keelMat);
      keel.receiveShadow = true;
      yacht.add(keel);

      const hull = new THREE.Mesh(hullGeo, hullMat);
      hull.castShadow = true;
      hull.receiveShadow = true;
      yacht.add(hull);

      const bootTop = new THREE.Mesh(new THREE.BoxGeometry(23.6, 0.24, 6.26), bootTopMat);
      bootTop.position.set(-1.6, 0.22, 0);
      yacht.add(bootTop);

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
      this._addPhysicsBody(yBody);

      this._registerBoxCollider(ys.x + (ys.yaw === 0 ? 1.5 : -1.5), ys.z, 13.5, 3.2);
    }
  }

  _buildNorthernBayHorizon() {
    const bayMat = this.oceanSystem?.createWaterMaterial
      ? this.oceanSystem.createWaterMaterial({ isRiver: false })
      : new THREE.MeshPhysicalMaterial({ color: '#0c5e8a', roughness: 0.14, metalness: 0.12, transparent: true, opacity: 0.94 });

    const bayGeo = new THREE.PlaneGeometry(1140, 920, 48, 48);
    bayGeo.rotateX(-Math.PI / 2);
    const northBay = new THREE.Mesh(bayGeo, bayMat);
    northBay.position.set(630, -0.24, -740);
    northBay.name = 'BiscayneNorthernBay';
    this.group.add(northBay);

    const islandSandMat = new THREE.MeshStandardMaterial({ color: '#9c8a72', roughness: 0.94 });
    const islandFoliageMat = new THREE.MeshStandardMaterial({ color: '#2b5239', roughness: 0.9 });
    const beaconMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff8f4a').multiplyScalar(1.3) });

    const islands = [
      { x: 245, z: -565, rx: 58, rz: 24, h: 4.5 },
      { x: 145, z: -690, rx: 64, rz: 26, h: 5.2 },
      { x: 485, z: -760, rx: 85, rz: 32, h: 6.0 },
      { x: 290, z: -890, rx: 110, rz: 36, h: 6.8 },
    ];

    for (const isl of islands) {
      const mound = new THREE.Mesh(new THREE.CylinderGeometry(isl.rx * 0.72, isl.rx, isl.h, 14), islandSandMat);
      mound.scale.set(1, 1, isl.rz / isl.rx);
      mound.position.set(isl.x, isl.h * 0.35 - 0.5, isl.z);
      this.group.add(mound);

      const canopy = new THREE.Mesh(new THREE.DodecahedronGeometry(isl.rx * 0.45, 1), islandFoliageMat);
      canopy.scale.set(1.25, 0.32, (isl.rz / isl.rx) * 1.15);
      canopy.position.set(isl.x, isl.h * 0.75, isl.z);
      this.group.add(canopy);
    }

    const bridgeMat = new THREE.MeshStandardMaterial({ color: '#39404e', roughness: 0.85 });
    const causeway = new THREE.Mesh(new THREE.BoxGeometry(740, 1.4, 7.5), bridgeMat);
    causeway.position.set(140, 3.6, -725);
    this.group.add(causeway);

    for (let bx = -180; bx <= 460; bx += 32) {
      const pier = new THREE.Mesh(new THREE.BoxGeometry(2.2, 4.2, 5.0), bridgeMat);
      pier.position.set(bx, 1.6, -725);
      this.group.add(pier);

      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.42, 6, 6), beaconMat);
      lamp.position.set(bx, 5.1, -725);
      this.group.add(lamp);
    }
  }

  sampleGroundHeight(x, z, currentY = 0) {
    for (const d of this.dockZones) {
      if (x >= d.minX && x <= d.maxX && z >= d.minZ && z <= d.maxZ) {
        return d.y;
      }
    }

    // Multi-level Downtown Parking Garage floor & ramp height solver
    const gx = -112;
    const gz = -104;
    if (x >= gx - 13 && x <= gx + 13 && z >= gz - 12 && z <= gz + 12) {
      const lx = x - gx;
      const lz = z - gz;
      const candidates = [0.44];

      if (lx <= 4.6) {
        candidates.push(4.24, 8.04, 11.84);
      } else if (Math.abs(lz) >= 7.5) {
        candidates.push(4.24, 8.04, 11.84);
      }

      if (this._garageRamps) {
        for (const r of this._garageRamps) {
          if (Math.abs(lx - r.lx) <= r.halfW + 0.15) {
            const minZ = Math.min(r.zStart, r.zEnd);
            const maxZ = Math.max(r.zStart, r.zEnd);
            if (lz >= minZ - 0.3 && lz <= maxZ + 0.3) {
              const t = THREE.MathUtils.clamp((lz - r.zStart) / (r.zEnd - r.zStart), 0, 1);
              candidates.push(THREE.MathUtils.lerp(r.yStart, r.yEnd, t));
            }
          }
        }
      }

      let bestY = candidates[0];
      let bestDist = Infinity;
      for (const cy of candidates) {
        if (cy <= currentY + 1.45) {
          const d = Math.abs(cy - currentY);
          if (d < bestDist) {
            bestDist = d;
            bestY = cy;
          }
        }
      }
      return bestY;
    }

    // Downtown Plaza + Bank + Ammu-Nation floor slabs
    if (
      (x >= -205 && x <= -159 && z >= -24 && z <= 24) ||
      (x >= -194 && x <= -170 && z >= -50 && z <= -24) ||
      (x >= -194 && x <= -170 && z >= 24 && z <= 52)
    ) {
      return 0.16;
    }

    // Sunburst Laundromat & Starlight Safehouse interior slabs
    if (
      (x >= -96 && x <= -75 && z >= 22 && z <= 46) ||
      (x >= -97 && x <= -75 && z >= -49 && z <= -23)
    ) {
      return 0.08;
    }

    // Vice Ocean Diner & Club Vice boardwalk slabs
    if (
      (x >= 22 && x <= 43 && z >= 24 && z <= 48) ||
      (x >= 22 && x <= 43 && z >= -52 && z <= -28)
    ) {
      return WORLD.curbHeight;
    }

    if (z >= -125 && z <= 125 && x >= -40 && x <= 140) {
      if (x >= WORLD.boardwalkInnerX && x <= WORLD.boardwalkOuterX) return WORLD.boardwalkY;
      if (x > WORLD.boardwalkOuterX) {
        const shorelineX = WORLD.waterlineX - 3.0;
        const slopeSpan = Math.max(12, shorelineX - WORLD.boardwalkOuterX);
        const t = Math.max(0, (x - WORLD.boardwalkOuterX) / slopeSpan);
        return Math.max(-3.6, 0.22 - t * 0.44 - Math.max(0, x - shorelineX) * 0.14);
      }
      if (Math.abs(x) >= WORLD.roadHalfWidth && Math.abs(x) < 40) return WORLD.curbHeight;
      return 0.0;
    }

    // South boardwalk extension
    if (z > 125 && z <= 320 && x >= WORLD.boardwalkOuterX - 6.5 && x <= WORLD.boardwalkOuterX) {
      return 0.34;
    }

    const rm = this.regionManager || (typeof window !== 'undefined' ? window.__regionManager : null);
    if (rm?.sampleGroundHeight) {
      return rm.sampleGroundHeight(x, z);
    }
    return 0.0;
  }

  getDistrictAt(x, z) {
    const rm = this.regionManager || (typeof window !== 'undefined' ? window.__regionManager : null);
    if (rm?.getRegionAt) {
      return rm.getRegionAt(x, z);
    }
    if (x >= 12 && z <= -130) return 'VICE HARBOR';
    if (x <= -42) return 'DOWNTOWN VICE';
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
        { x: -140, z: -475 },
        { x: -815, z: -475 },
        { x: -815, z: 635 },
        { x: -140, z: 635 },
        { x: -140, z: 144 },
      ],
    ];
  }

  update(dt, elapsed) {
    for (const y of this.yachts) {
      y.mesh.position.y = y.baseY + Math.sin(elapsed * 1.15 + y.phase) * 0.11;
      y.mesh.rotation.z = Math.sin(elapsed * 0.9 + y.phase) * 0.014;
      y.mesh.rotation.x = Math.cos(elapsed * 0.75 + y.phase) * 0.008;
    }
    if (this.fountainRing) {
      this.fountainRing.rotation.z = elapsed * 0.8;
    }
    this.oceanSystem?.update(dt, elapsed);
  }

  dispose() {
    for (const body of this._physicsBodies) {
      this.physicsWorld?.removeBody?.(body);
    }
    this._physicsBodies.length = 0;
    for (const d of this._disposables) {
      d.dispose?.();
    }
    this._disposables.length = 0;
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
