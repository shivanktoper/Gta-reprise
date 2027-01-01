
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { enqueueAssetLoad } from '../core/AssetLoadQueue.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { WORLD } from './WorldLayout.js';
import {
  loadPbrTextureSet,
  disposePbrTextureSet,
  createFacadeWindowTextures,
  createNeonSignTexture,
  createPlazaTileTextures,
} from './ProceduralTextures.js';

const CURB_HEIGHT = 0.15;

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

function normalizeAssetUrl(rawFile) {
  const clean = String(rawFile || '').trim();
  if (!clean) return '';
  if (/^https?:\/\//i.test(clean)) return clean;
  if (clean.startsWith('/')) return clean;
  if (clean.startsWith('models/')) return `/${clean}`;
  return `/models/${clean}`;
}

function parseManifestEntries(manifest) {
  const assets = manifest?.assets || manifest;
  if (!assets || typeof assets !== 'object') return [];
  const rawList = Array.isArray(assets)
    ? assets
    : Object.entries(assets).map(([key, val]) =>
        typeof val === 'string' ? { key, file: val } : { key, ...val }
      );
  return rawList
    .map((entry) => {
      const file = entry.file || entry.url || entry.path || '';
      const role = String(entry.role || entry.category || entry.key || entry.name || '').toLowerCase();
      const key = String(entry.key || entry.name || '').toLowerCase();
      const url = normalizeAssetUrl(file);
      return {
        ...entry,
        role,
        key,
        url,
        searchText: `${role} ${key} ${file} ${url}`.toLowerCase(),
      };
    })
    .filter((entry) => Boolean(entry.url));
}

function getSharedGlbCache() {
  if (typeof window === 'undefined') {
    return { loader: new GLTFLoader(), manifestPromise: null, gltfPromises: new Map() };
  }
  if (!window.__glbAssetCache) {
    window.__glbAssetCache = {
      loader: new GLTFLoader(),
      manifestPromise: null,
      gltfPromises: new Map(),
    };
  }
  if (!window.__glbAssetCache.loader) {
    window.__glbAssetCache.loader = new GLTFLoader();
  }
  if (!window.__glbAssetCache.gltfPromises) {
    window.__glbAssetCache.gltfPromises = new Map();
  }
  return window.__glbAssetCache;
}

function fetchSharedManifestEntries() {
  if (typeof fetch !== 'function') return Promise.resolve([]);
  const cache = getSharedGlbCache();
  if (!cache.manifestPromise) {
    cache.manifestPromise = fetch('/models/asset-manifest.json')
      .then((res) => (res.ok ? res.json() : null))
      .then((manifest) => (manifest ? parseManifestEntries(manifest) : []))
      .catch(() => []);
  }
  return cache.manifestPromise;
}

function loadSharedGlb(url) {
  if (!url) return Promise.resolve(null);
  const cache = getSharedGlbCache();
  if (!cache.gltfPromises.has(url)) {
    const p = enqueueAssetLoad(() => cache.loader.loadAsync(url)).catch(() => null);
    cache.gltfPromises.set(url, p);
  }
  return cache.gltfPromises.get(url);
}

function extractGltfParts(rootScene, targetSize, alignBottom = true) {
  rootScene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(rootScene);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const scale = Math.min(
    targetSize.x / Math.max(size.x, 0.001),
    targetSize.y / Math.max(size.y, 0.001),
    targetSize.z / Math.max(size.z, 0.001)
  );

  const offset = new THREE.Vector3(
    -center.x * scale,
    alignBottom ? -box.min.y * scale : -center.y * scale,
    -center.z * scale
  );
  const rootTransform = new THREE.Matrix4().compose(
    offset,
    new THREE.Quaternion(),
    new THREE.Vector3(scale, scale, scale)
  );

  const parts = [];
  rootScene.traverse((node) => {
    if (!node.isMesh || !node.geometry) return;
    const geom = node.geometry.clone();
    const localMat = new THREE.Matrix4().multiplyMatrices(rootTransform, node.matrixWorld);
    geom.applyMatrix4(localMat);
    const mat = Array.isArray(node.material)
      ? node.material.map((m) => m.clone())
      : node.material?.clone() || new THREE.MeshStandardMaterial({ color: '#cccccc' });
    parts.push({ geometry: geom, material: mat });
  });
  return parts;
}

function createDowntownGrimeTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  const rand = mulberry32(9917);
  const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 118);
  grad.addColorStop(0, 'rgba(16, 17, 22, 0.44)');
  grad.addColorStop(0.55, 'rgba(24, 24, 26, 0.18)');
  grad.addColorStop(1, 'rgba(24, 24, 26, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 45; i++) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(92, 84, 72, 0.35)' : 'rgba(165, 165, 170, 0.25)';
    ctx.fillRect(36 + rand() * 184, 36 + rand() * 184, 3 + rand() * 8, 2 + rand() * 5);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Expands the Ocean Drive beachfront slice into the connected 2,400m x 2,400m Urban Core:
 * - Preserves real 2K Poly Haven asphalt textures (tire_worn_asphalt / weathered_asphalt)
 * - Exact disk PBR prefixes + full disposePbrTextureSet() & CanvasTexture disposal
 * - Marina Pier Ramp aligned 0.0045m flush between visual mesh, Cannon-es body & sampleGroundHeight
 * - Exposes getRainOcclusionData() ({ roofs, awnings, interiorZones })
 * - Safe shared cache reference tracking (never disposes window.__glbAssetCache textures)
 */
export class DistrictExpander {
  constructor(scene, physicsWorld, { maxAnisotropy = 8, oceanSystem = null, regionManager = null, deferBuild = false } = {}) {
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
    this.speedboats = [];
    this._yachtSlots = [];
    this._speedboatSlots = [];
    this._benchTransforms = [];
    this._hydrantTransforms = [];
    this._dumpsterTransforms = [];
    this._hvacTransforms = [];
    this._barricadeTransforms = [];
    this._broadleafTransforms = [];
    this._proceduralBenchGroups = [];
    this._proceduralHydrantMesh = null;
    this._proceduralDumpsterMesh = null;
    this._proceduralHvacMesh = null;
    this._proceduralBarricadeGroups = [];

    this._rainRoofs = [];
    this._rainAwnings = [];
    this._rainInteriorZones = [];

    this.fountainRing = null;
    this.fountainWater = null;
    this._physicsBodies = [];
    this._disposables = [];
    this._pbrBundles = [];
    this._hydratedDisposables = [];
    this._disposed = false;
    this._wetFallbackUniforms = {
      uWetness: { value: 0.12 },
      uRainIntensity: { value: 0.0 },
      uTime: { value: 0.0 },
    };
    this._deferredBuild = deferBuild;
    this._buildChunks = null;
    this._buildChunkIndex = 0;

    this.pierZs = [-168, -195, -222, -249];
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

    if (!this._deferredBuild) {
      this._convertInfinitePlaneToUrbanSlab();
      this._buildTextures();
      this._buildRoadGrid();
      this._buildDowntownUrbanGrounds();
      this._buildDowntownVicePlaza();
      this._buildViceHarborMarina();
      this._buildNorthernBayHorizon();
      this._buildDowntownGrimeDecals();
    }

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

  buildNextChunk() {
    if (!this._deferredBuild || this._disposed) return true;
    if (!this._buildChunks) {
      this._buildChunks = [
        () => this._convertInfinitePlaneToUrbanSlab(),
        () => this._buildTextures(),
        () => this._buildRoadGrid(),
        () => this._buildDowntownUrbanGrounds(),
        () => this._buildDowntownVicePlaza(),
        () => this._buildViceHarborMarina(),
        () => this._buildNorthernBayHorizon(),
        () => this._buildDowntownGrimeDecals(),
      ];
    }
    if (this._buildChunkIndex >= this._buildChunks.length) return true;
    this._buildChunks[this._buildChunkIndex++]();
    return this._buildChunkIndex >= this._buildChunks.length;
  }

  startAssetHydration() {
    if (this._assetHydrationStarted || this._disposed) return;
    this._assetHydrationStarted = true;
    void this._hydrateMarinaFromManifest();
  }

  setRegionManager(regionManager) {
    this.regionManager = regionManager;
  }

  getRainOcclusionData() {
    return {
      roofs: this._rainRoofs,
      awnings: this._rainAwnings,
      interiorZones: this._rainInteriorZones,
    };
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

    const eastOceanNorth = new CANNON.Body({ mass: 0 });
    eastOceanNorth.addShape(new CANNON.Box(new CANNON.Vec3(572, 1.0, 460)));
    eastOceanNorth.position.set(628, -4.5, -740);
    this._addPhysicsBody(eastOceanNorth);

    const eastOceanSouth = new CANNON.Body({ mass: 0 });
    eastOceanSouth.addShape(new CANNON.Box(new CANNON.Vec3(565, 1.0, 280)));
    eastOceanSouth.position.set(635, -4.5, 0);
    this._addPhysicsBody(eastOceanSouth);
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

  /**
   * Preserves real 2K Poly Haven asphalt textures (`tire_worn_asphalt` / `weathered_asphalt`).
   * Never synchronously draws or disposes `texBundle.map` before `image.complete && naturalWidth > 0`.
   */
  _smoothPuddleMaps(texBundle) {
    if (!texBundle?.map?.image || !texBundle?.roughnessMap?.image) return;
    const img = texBundle.map.image;
    const rImg = texBundle.roughnessMap.image;
    if (!img.complete || img.naturalWidth === 0 || !rImg.complete || rImg.naturalWidth === 0) return;
    if (img.naturalWidth >= 1024 || texBundle._preserveOriginal) return;
  }

  _applyRainwaterSheetShader(mat) {
    const sharedWeather = this._wetFallbackUniforms;

    mat.customProgramCacheKey = () => 'vcRainwaterSheetDowntown_v4';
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
    this.asphaltTex = loadPbrTextureSet('stage11/tire_worn_asphalt', this.maxAnisotropy, 60, 90);
    this.asphaltTex._preserveOriginal = true;
    this._smoothPuddleMaps(this.asphaltTex);

    this.weatheredAsphaltTex = loadPbrTextureSet('ultra/weathered_asphalt', this.maxAnisotropy, 24, 36);
    this.weatheredAsphaltTex._preserveOriginal = true;

    this.concreteTex = loadPbrTextureSet('stage11/coastal_seawall_concrete', this.maxAnisotropy, 10, 10);
    this.plazaTex = loadPbrTextureSet('ultra/sidewalk_paving', this.maxAnisotropy, 18, 18);
    this.brickTex = loadPbrTextureSet('ultra/brick_wall', this.maxAnisotropy, 6, 6);
    this.glassFacadeTex = loadPbrTextureSet('stage11/glass_steel_facade', this.maxAnisotropy, 4, 8);
    this.terrazzoTex = createPlazaTileTextures(this.maxAnisotropy);
    this.boardwalkTex = loadPbrTextureSet('ultra/weathered_teak', this.maxAnisotropy, 18, 90);
    this.grimeTex = createDowntownGrimeTexture();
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

    this._pbrBundles.push(
      this.asphaltTex,
      this.weatheredAsphaltTex,
      this.concreteTex,
      this.plazaTex,
      this.brickTex,
      this.glassFacadeTex,
      this.terrazzoTex,
      this.boardwalkTex,
      this.towerWinTex,
      this.lobbyWinTex
    );
    this._disposables.push(this.grimeTex);
  }

  _buildRoadGrid() {
    const sideRoadMat = this._applyRainwaterSheetShader(
      new THREE.MeshStandardMaterial({
        color: '#2e323b',
        map: this.weatheredAsphaltTex.map,
        roughnessMap: this.weatheredAsphaltTex.roughnessMap,
        normalMap: this.weatheredAsphaltTex.normalMap,
        normalScale: new THREE.Vector2(0.65, 0.65),
        roughness: 0.92,
        metalness: 0.05,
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
        map: this.weatheredAsphaltTex.map,
        roughnessMap: this.weatheredAsphaltTex.roughnessMap,
        normalMap: this.weatheredAsphaltTex.normalMap,
        normalScale: new THREE.Vector2(0.65, 0.65),
        roughness: 0.92,
        metalness: 0.06,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      })
    );

    for (const sz of WORLD.sideStreetsZ) {
      const eastSeg = new THREE.Mesh(new THREE.PlaneGeometry(28, 11.5), sideRoadMat);
      eastSeg.rotation.x = -Math.PI / 2;
      eastSeg.position.set(-122, 0.005, sz);
      eastSeg.receiveShadow = true;
      this.group.add(eastSeg);

      const westSeg = new THREE.Mesh(new THREE.PlaneGeometry(68, 11.5), sideRoadMat);
      westSeg.rotation.x = -Math.PI / 2;
      westSeg.position.set(-188, 0.005, sz);
      westSeg.receiveShadow = true;
      this.group.add(westSeg);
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
      color: '#737986',
      map: this.plazaTex.map,
      roughnessMap: this.plazaTex.roughnessMap,
      normalMap: this.plazaTex.normalMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughness: 0.86,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: 3,
      polygonOffsetUnits: 3,
    });

    const outerLotMat = new THREE.MeshStandardMaterial({
      color: '#414653',
      roughness: 0.86,
      metalness: 0.04,
      map: this.weatheredAsphaltTex.map,
      normalMap: this.weatheredAsphaltTex.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      polygonOffset: true,
      polygonOffsetFactor: 4,
      polygonOffsetUnits: 4,
    });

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
      dummy.scale.set(1, 1, 1);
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

    const hydrantCoords = [
      { x: -135.4, z: -48 },
      { x: -135.4, z: 0 },
      { x: -135.4, z: 48 },
      { x: -154.6, z: -48 },
      { x: -154.6, z: 48 },
    ];
    const hydrantGeo = new THREE.CylinderGeometry(0.14, 0.17, 0.78, 10);
    const hydrantMat = new THREE.MeshStandardMaterial({ color: '#d93438', roughness: 0.38, metalness: 0.35 });
    const hydMatrices = [];
    for (const hc of hydrantCoords) {
      dummy.position.set(hc.x, 0.39, hc.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      hydMatrices.push(dummy.matrix.clone());

      dummy.position.set(hc.x, 0, hc.z);
      dummy.updateMatrix();
      this._hydrantTransforms.push(dummy.matrix.clone());
      this.obstacles.push({ x: hc.x, z: hc.z, radius: 0.34 });
    }
    this._proceduralHydrantMesh = buildInstanced(hydrantGeo, hydrantMat, hydMatrices, { castShadow: true });
    if (this._proceduralHydrantMesh) this.group.add(this._proceduralHydrantMesh);

    const dumpsterCoords = [
      { x: -96, z: -56 },
      { x: -96, z: 58 },
      { x: -132, z: -96 },
      { x: -164, z: -64 },
      { x: -164, z: 64 },
    ];
    const dumpsterGeo = new THREE.BoxGeometry(1.5, 1.35, 2.3);
    const dumpsterMat = new THREE.MeshStandardMaterial({ color: '#284f39', roughness: 0.75, metalness: 0.25 });
    const dumpMatrices = [];
    for (const dc of dumpsterCoords) {
      dummy.position.set(dc.x, 0.675, dc.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      dumpMatrices.push(dummy.matrix.clone());

      dummy.position.set(dc.x, 0, dc.z);
      dummy.updateMatrix();
      this._dumpsterTransforms.push(dummy.matrix.clone());

      this._registerBoxCollider(dc.x, dc.z, 0.8, 1.2);
      const dBody = new CANNON.Body({ mass: 0 });
      dBody.addShape(new CANNON.Box(new CANNON.Vec3(0.75, 0.68, 1.15)));
      dBody.position.set(dc.x, 0.68, dc.z);
      this._addPhysicsBody(dBody);
    }
    this._proceduralDumpsterMesh = buildInstanced(dumpsterGeo, dumpsterMat, dumpMatrices, { castShadow: true, receiveShadow: true });
    if (this._proceduralDumpsterMesh) this.group.add(this._proceduralDumpsterMesh);

    const barricadeWoodMat = new THREE.MeshStandardMaterial({ color: '#e67e22', roughness: 0.7 });
    const barricadeLegMat = new THREE.MeshStandardMaterial({ color: '#2c333d', roughness: 0.45, metalness: 0.7 });
    const barricadeSpots = [
      { x: -125.5, z: -116.5, yaw: 0 },
      { x: -125.5, z: -91.5, yaw: 0 },
      { x: -102, z: -124, yaw: Math.PI / 2 },
      { x: -122, z: -124, yaw: Math.PI / 2 },
      { x: -206, z: -44, yaw: 0 },
      { x: -206, z: 44, yaw: 0 },
    ];
    for (const bs of barricadeSpots) {
      const barGrp = new THREE.Group();
      barGrp.position.set(bs.x, 0, bs.z);
      barGrp.rotation.y = bs.yaw;

      const railTop = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.34, 2.5), barricadeWoodMat);
      railTop.position.set(0, 0.88, 0);
      railTop.castShadow = true;
      barGrp.add(railTop);
      for (const lz of [-0.95, 0.95]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.95, 0.08), barricadeLegMat);
        leg.position.set(0, 0.475, lz);
        barGrp.add(leg);
      }
      this.group.add(barGrp);
      this._proceduralBarricadeGroups.push(barGrp);

      dummy.position.set(bs.x, 0, bs.z);
      dummy.rotation.set(0, bs.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      this._barricadeTransforms.push(dummy.matrix.clone());
      this.obstacles.push({ x: bs.x, z: bs.z, radius: 1.0 });
    }

    const treeCoords = [
      { x: -166, z: -18 },
      { x: -166, z: 18 },
      { x: -198, z: -18 },
      { x: -198, z: 18 },
      { x: -132, z: -12 },
      { x: -132, z: 62 },
      { x: 18, z: -146 },
      { x: 18, z: -206 },
      { x: 18, z: -242 },
    ];
    for (const tc of treeCoords) {
      dummy.position.set(tc.x, tc.x > 0 ? 0.28 : 0.16, tc.z);
      dummy.rotation.set(0, (tc.x + tc.z) * 0.2, 0);
      dummy.scale.setScalar(0.95);
      dummy.updateMatrix();
      this._broadleafTransforms.push(dummy.matrix.clone());
    }
  }

  _buildDowntownVicePlaza() {
    const plazaMat = new THREE.MeshStandardMaterial({
      map: this.terrazzoTex.map,
      roughnessMap: this.terrazzoTex.roughnessMap,
      normalMap: this.terrazzoTex.normalMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughness: 0.78,
      metalness: 0.08,
    });
    const plaza = new THREE.Mesh(new THREE.BoxGeometry(46, 0.16, 48), plazaMat);
    plaza.position.set(-182, 0.08, 0);
    plaza.receiveShadow = true;
    this.group.add(plaza);

    const benchWood = new THREE.MeshStandardMaterial({
      map: this.boardwalkTex.map,
      normalMap: this.boardwalkTex.normalMap,
      color: '#9c6e46',
      roughness: 0.72,
    });
    const benchMetal = new THREE.MeshStandardMaterial({ color: '#2b333d', roughness: 0.35, metalness: 0.8 });
    const dummy = new THREE.Object3D();
    const plazaBenchSpots = [
      { x: -194, z: -12, yaw: 0.45 },
      { x: -194, z: 12, yaw: -0.45 },
      { x: -172, z: -13, yaw: Math.PI - 0.35 },
      { x: -172, z: 13, yaw: -Math.PI + 0.35 },
    ];
    for (const pb of plazaBenchSpots) {
      const bench = new THREE.Group();
      bench.position.set(pb.x, 0.16, pb.z);
      bench.rotation.y = pb.yaw;
      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.08, 2.2), benchWood);
      seat.position.set(0, 0.45, 0);
      seat.castShadow = true;
      bench.add(seat);
      const back = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.48, 2.2), benchWood);
      back.position.set(-0.26, 0.76, 0);
      back.rotation.z = 0.18;
      back.castShadow = true;
      bench.add(back);
      for (const lz of [-0.85, 0.85]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.45, 0.08), benchMetal);
        leg.position.set(0, 0.225, lz);
        bench.add(leg);
      }
      this.group.add(bench);
      this._proceduralBenchGroups.push(bench);

      dummy.position.set(pb.x, 0.16, pb.z);
      dummy.rotation.set(0, pb.yaw + Math.PI / 2, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      this._benchTransforms.push(dummy.matrix.clone());
      this.obstacles.push({ x: pb.x, z: pb.z, radius: 1.05 });
    }

    const fountain = new THREE.Group();
    fountain.position.set(-182, 0.0, 0);
    const stoneMat = new THREE.MeshStandardMaterial({
      color: '#e6ddd4',
      map: this.plazaTex.map,
      normalMap: this.plazaTex.normalMap,
      roughness: 0.65,
    });
    const darkStoneMat = new THREE.MeshStandardMaterial({
      color: '#b8ada0',
      map: this.concreteTex.map,
      normalMap: this.concreteTex.normalMap,
      roughness: 0.76,
    });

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

    const glassSteelMat = new THREE.MeshPhysicalMaterial({
      map: this.glassFacadeTex.map,
      roughnessMap: this.glassFacadeTex.roughnessMap,
      normalMap: this.glassFacadeTex.normalMap,
      emissiveMap: this.towerWinTex.emissiveMap,
      emissive: new THREE.Color('#ffd4aa'),
      emissiveIntensity: 0.36,
      roughness: 0.95,
      metalness: 0.3,
      clearcoat: 0.85,
      envMapIntensity: 1.35,
    });
    glassSteelMat.userData.isWindowFacade = true;
    glassSteelMat.userData.dayEmissive = 0.22;
    glassSteelMat.userData.nightEmissive = 0.88;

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

    const lobbyDepthMat = new THREE.MeshStandardMaterial({
      color: '#281e1a',
      emissive: '#ffb878',
      emissiveIntensity: 0.4,
      roughness: 0.72,
    });

    const travertineMat = new THREE.MeshStandardMaterial({
      color: '#cfc5b8',
      map: this.plazaTex.map,
      roughnessMap: this.plazaTex.roughnessMap,
      normalMap: this.plazaTex.normalMap,
      roughness: 0.72,
    });
    const graniteBaseMat = new THREE.MeshStandardMaterial({
      color: '#6b6a72',
      map: this.concreteTex.map,
      roughnessMap: this.concreteTex.roughnessMap,
      normalMap: this.concreteTex.normalMap,
      roughness: 0.82,
    });
    const concreteFrameMat = new THREE.MeshStandardMaterial({
      color: '#363b4b',
      map: this.concreteTex.map,
      normalMap: this.concreteTex.normalMap,
      roughness: 0.74,
    });
    const brickPodiumMat = new THREE.MeshStandardMaterial({
      color: '#8f6c5e',
      map: this.brickTex.map,
      roughnessMap: this.brickTex.roughnessMap,
      normalMap: this.brickTex.normalMap,
      roughness: 0.86,
    });
    const mullionMat = new THREE.MeshStandardMaterial({ color: '#1c222d', roughness: 0.32, metalness: 0.82 });
    const hvacMat = new THREE.MeshStandardMaterial({ color: '#8e96a2', roughness: 0.6, metalness: 0.45 });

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

    const hvacMatrices = [];

    towers.forEach((tw, twIdx) => {
      const grp = new THREE.Group();
      grp.position.set(tw.x, 0, tw.z);

      const baseStep = new THREE.Mesh(new THREE.BoxGeometry(tw.d + 2.4, 0.52, tw.w + 2.4), graniteBaseMat);
      baseStep.position.y = 0.26;
      baseStep.receiveShadow = true;
      grp.add(baseStep);

      const plinth = new THREE.Mesh(
        new THREE.BoxGeometry(tw.d + 1.4, 0.65, tw.w + 1.4),
        twIdx % 3 === 2 ? brickPodiumMat : travertineMat
      );
      plinth.position.y = 0.84;
      plinth.castShadow = true;
      plinth.receiveShadow = true;
      grp.add(plinth);

      const lobbyCore = new THREE.Mesh(
        new THREE.BoxGeometry(tw.d - 3.6, 7.9, tw.w - 3.6),
        lobbyDepthMat
      );
      lobbyCore.position.y = 1.15 + 3.95;
      grp.add(lobbyCore);

      const lobbyGlass = new THREE.Mesh(
        new THREE.BoxGeometry(tw.d - 1.9, 8.2, tw.w - 1.9),
        lobbyGlassMat
      );
      lobbyGlass.position.y = 1.15 + 4.1;
      lobbyGlass.castShadow = true;
      lobbyGlass.receiveShadow = true;
      grp.add(lobbyGlass);

      const transomBelt = new THREE.Mesh(new THREE.BoxGeometry(tw.d + 0.4, 0.34, tw.w + 0.4), mullionMat);
      transomBelt.position.y = 4.65;
      grp.add(transomBelt);

      const entranceCanopy = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.35, 9.2), concreteFrameMat);
      entranceCanopy.position.set(tw.d * 0.5 + 1.2, 4.45, 0);
      entranceCanopy.castShadow = true;
      grp.add(entranceCanopy);

      this._rainAwnings.push({
        minX: tw.x + tw.d * 0.5 - 0.6,
        maxX: tw.x + tw.d * 0.5 + 3.0,
        minZ: tw.z - 4.6,
        maxZ: tw.z + 4.6,
        minY: 0,
        maxY: 4.75,
      });
      this._rainRoofs.push({
        minX: tw.x - tw.d * 0.5,
        maxX: tw.x + tw.d * 0.5 + 3.0,
        minZ: tw.z - tw.w * 0.5,
        maxZ: tw.z + tw.w * 0.5,
        minY: 0,
        maxY: tw.h + 5.0,
      });
      this._rainInteriorZones.push({
        minX: tw.x - tw.d * 0.5,
        maxX: tw.x + tw.d * 0.5,
        minZ: tw.z - tw.w * 0.5,
        maxZ: tw.z + tw.w * 0.5,
        minY: 0,
        maxY: tw.h,
      });

      const canopyNeon = new THREE.Mesh(
        new THREE.BoxGeometry(3.7, 0.14, 9.35),
        neonBandMats[tw.neon] || neonBandMats['#3cf2ff']
      );
      canopyNeon.position.set(tw.d * 0.5 + 1.2, 4.68, 0);
      grp.add(canopyNeon);

      for (const cx of [-1, 1]) {
        for (const cz of [-1, 1]) {
          const col = new THREE.Mesh(new THREE.BoxGeometry(1.75, 9.4, 1.75), travertineMat);
          col.position.set(cx * (tw.d * 0.5 - 0.55), 4.7, cz * (tw.w * 0.5 - 0.55));
          col.castShadow = true;
          grp.add(col);

          const colBase = new THREE.Mesh(new THREE.BoxGeometry(2.0, 1.15, 2.0), graniteBaseMat);
          colBase.position.set(cx * (tw.d * 0.5 - 0.55), 0.58, cz * (tw.w * 0.5 - 0.55));
          grp.add(colBase);
        }
      }

      for (const mx of [-tw.d * 0.25, 0, tw.d * 0.25]) {
        for (const sideZ of [-1, 1]) {
          const pier = new THREE.Mesh(new THREE.BoxGeometry(0.42, 8.6, 0.64), travertineMat);
          pier.position.set(mx, 5.2, sideZ * (tw.w * 0.5 - 0.58));
          grp.add(pier);

          const mul = new THREE.Mesh(new THREE.BoxGeometry(0.18, 8.4, 0.34), mullionMat);
          mul.position.set(mx, 5.1, sideZ * (tw.w * 0.5 - 0.72));
          grp.add(mul);
        }
      }
      for (const mz of [-tw.w * 0.25, 0, tw.w * 0.25]) {
        for (const sideX of [-1, 1]) {
          const pier = new THREE.Mesh(new THREE.BoxGeometry(0.64, 8.6, 0.42), travertineMat);
          pier.position.set(sideX * (tw.d * 0.5 - 0.58), 5.2, mz);
          grp.add(pier);

          const mul = new THREE.Mesh(new THREE.BoxGeometry(0.34, 8.4, 0.18), mullionMat);
          mul.position.set(sideX * (tw.d * 0.5 - 0.72), 5.1, mz);
          grp.add(mul);
        }
      }

      const podiumCornice = new THREE.Mesh(new THREE.BoxGeometry(tw.d + 1.0, 0.95, tw.w + 1.0), concreteFrameMat);
      podiumCornice.position.y = 9.75;
      podiumCornice.castShadow = true;
      grp.add(podiumCornice);

      const shaft = new THREE.Mesh(
        new THREE.BoxGeometry(tw.d * 0.86, tw.h - 10, tw.w * 0.86),
        twIdx % 2 === 1 ? glassSteelMat : glassTowerMat
      );
      shaft.position.y = 10 + (tw.h - 10) * 0.5;
      shaft.castShadow = true;
      shaft.receiveShadow = true;
      grp.add(shaft);
      this.cameraOccluders.push(lobbyGlass, shaft);

      for (const fx of [-1, 1]) {
        for (const fz of [-1, 1]) {
          const fin = new THREE.Mesh(new THREE.BoxGeometry(0.65, tw.h - 10, 0.65), concreteFrameMat);
          fin.position.set(fx * (tw.d * 0.43), 10 + (tw.h - 10) * 0.5, fz * (tw.w * 0.43));
          grp.add(fin);
        }
      }

      const crown = new THREE.Mesh(new THREE.BoxGeometry(tw.d * 0.65, 5, tw.w * 0.65), concreteFrameMat);
      crown.position.y = tw.h + 2.5;
      grp.add(crown);

      const neonBand = new THREE.Mesh(
        new THREE.BoxGeometry(tw.d * 0.88, 0.55, tw.w * 0.88),
        neonBandMats[tw.neon] || neonBandMats['#3cf2ff']
      );
      neonBand.position.y = tw.h - 0.5;
      grp.add(neonBand);

      for (const hx of [-tw.d * 0.28, tw.d * 0.28]) {
        dummy.position.set(tw.x + hx, tw.h + 0.6, tw.z - tw.w * 0.25);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        hvacMatrices.push(dummy.matrix.clone());

        dummy.position.set(tw.x + hx, tw.h, tw.z - tw.w * 0.25);
        dummy.updateMatrix();
        this._hvacTransforms.push(dummy.matrix.clone());
      }

      this.group.add(grp);
      this._registerBoxCollider(tw.x, tw.z, tw.d * 0.5 + 0.5, tw.w * 0.5 + 0.5);

      const tBody = new CANNON.Body({ mass: 0 });
      tBody.addShape(new CANNON.Box(new CANNON.Vec3(tw.d * 0.5 + 0.5, tw.h * 0.5, tw.w * 0.5 + 0.5)));
      tBody.position.set(tw.x, tw.h * 0.5, tw.z);
      this._addPhysicsBody(tBody);
    });

    this._proceduralHvacMesh = buildInstanced(new THREE.BoxGeometry(2.6, 1.2, 2.2), hvacMat, hvacMatrices, { castShadow: true });
    if (this._proceduralHvacMesh) this.group.add(this._proceduralHvacMesh);

    this._buildHollowParkingGarage();
  }

  _buildHollowParkingGarage() {
    const gx = -112;
    const gz = -104;
    const garage = new THREE.Group();
    garage.name = 'DowntownParkingGarage';
    garage.position.set(gx, 0, gz);

    this._rainRoofs.push({
      minX: gx - 13,
      maxX: gx + 13,
      minZ: gz - 12,
      maxZ: gz + 12,
      minY: 0,
      maxY: 11.84,
    });
    this._rainInteriorZones.push({
      minX: gx - 13,
      maxX: gx + 13,
      minZ: gz - 12,
      maxZ: gz + 12,
      minY: 0,
      maxY: 11.6,
    });

    const slabMat = new THREE.MeshStandardMaterial({
      color: '#8f96a2',
      map: this.concreteTex.map,
      normalMap: this.concreteTex.normalMap,
      roughness: 0.86,
    });
    const deckAsphaltMat = new THREE.MeshStandardMaterial({
      color: '#333844',
      roughness: 0.84,
      map: this.weatheredAsphaltTex.map,
      normalMap: this.weatheredAsphaltTex.normalMap,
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

    const southRun = 4.5;
    const entryRise = 0.44;
    const southPitch = Math.atan2(entryRise, southRun);
    const southHyp = Math.hypot(southRun, entryRise);
    const southRampGrp = new THREE.Group();
    southRampGrp.position.set(0, entryRise * 0.5, 14.25);
    southRampGrp.rotation.x = southPitch;
    const southRampMesh = new THREE.Mesh(new THREE.BoxGeometry(11.6, 0.36, southHyp), deckAsphaltMat);
    southRampMesh.position.y = -0.18;
    southRampMesh.receiveShadow = true;
    southRampGrp.add(southRampMesh);
    garage.add(southRampGrp);

    const southRampBody = new CANNON.Body({ mass: 0 });
    southRampBody.addShape(new CANNON.Box(new CANNON.Vec3(5.8, 0.18, southHyp * 0.5)));
    southRampBody.position.set(
      gx,
      entryRise * 0.5 - 0.18 * Math.cos(southPitch),
      gz + 14.25 - 0.18 * Math.sin(southPitch)
    );
    southRampBody.quaternion.setFromEuler(southPitch, 0, 0);
    this._addPhysicsBody(southRampBody);

    const eastRun = 4.5;
    const eastPitch = Math.atan2(entryRise, eastRun);
    const eastHyp = Math.hypot(eastRun, entryRise);
    const eastRampGrp = new THREE.Group();
    eastRampGrp.position.set(15.25, entryRise * 0.5, 0);
    eastRampGrp.rotation.z = -eastPitch;
    const eastRampMesh = new THREE.Mesh(new THREE.BoxGeometry(eastHyp, 0.36, 9.6), deckAsphaltMat);
    eastRampMesh.position.y = -0.18;
    eastRampMesh.receiveShadow = true;
    eastRampGrp.add(eastRampMesh);
    garage.add(eastRampGrp);

    const eastRampBody = new CANNON.Body({ mass: 0 });
    eastRampBody.addShape(new CANNON.Box(new CANNON.Vec3(eastHyp * 0.5, 0.18, 4.8)));
    eastRampBody.position.set(
      gx + 15.25 - 0.18 * Math.sin(eastPitch),
      entryRise * 0.5 - 0.18 * Math.cos(eastPitch),
      gz
    );
    eastRampBody.quaternion.setFromEuler(0, 0, -eastPitch);
    this._addPhysicsBody(eastRampBody);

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
      const alpha = Math.atan2(dy, run);
      const pitch = dz < 0 ? alpha : -alpha;

      const midZ = (r.zStart + r.zEnd) * 0.5;
      const midY = (r.yStart + r.yEnd) * 0.5;

      const rampGroup = new THREE.Group();
      rampGroup.position.set(r.lx, midY, midZ);
      rampGroup.rotation.x = pitch;

      const rampMesh = new THREE.Mesh(new THREE.BoxGeometry(r.halfW * 2, 0.36, hyp), slabMat);
      rampMesh.position.set(0, -0.18, 0);
      rampMesh.castShadow = true;
      rampMesh.receiveShadow = true;
      rampGroup.add(rampMesh);

      const rampPad = new THREE.Mesh(new THREE.BoxGeometry(r.halfW * 1.86, 0.025, hyp), deckAsphaltMat);
      rampPad.position.set(0, 0.005, 0);
      rampPad.receiveShadow = true;
      rampGroup.add(rampPad);

      const arrowStrip = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.03, hyp * 0.72), stripeMat);
      arrowStrip.position.set(0, 0.01, 0);
      rampGroup.add(arrowStrip);

      for (const sideX of [-r.halfW + 0.1, r.halfW - 0.1]) {
        const curb = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.32, hyp), slabMat);
        curb.position.set(sideX, 0.16, 0);
        rampGroup.add(curb);
      }

      garage.add(rampGroup);

      const rampBody = new CANNON.Body({ mass: 0 });
      rampBody.addShape(new CANNON.Box(new CANNON.Vec3(r.halfW, 0.18, hyp * 0.5)));
      rampBody.position.set(
        gx + r.lx,
        midY - 0.18 * Math.cos(pitch),
        gz + midZ - 0.18 * Math.sin(pitch)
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

    const pillarGeo = new THREE.BoxGeometry(0.72, 11.8, 0.72);
    for (const px of [-12.2, -6.4, 6.4, 12.2]) {
      for (const pz of [-11.5, 11.5]) {
        const col = new THREE.Mesh(pillarGeo, slabMat);
        col.position.set(px, 5.9, pz);
        col.castShadow = true;
        garage.add(col);

        const pBody = new CANNON.Body({ mass: 0 });
        pBody.addShape(new CANNON.Box(new CANNON.Vec3(0.38, 5.9, 0.38)));
        pBody.position.set(gx + px, 5.9, gz + pz);
        this._addPhysicsBody(pBody);

        this.obstacles.push({ x: gx + px, z: gz + pz, radius: 0.62 });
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
    this._disposables.push(pSignTex);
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

    const cabinShape = new THREE.Shape();
    cabinShape.moveTo(-6.6, 0.0);
    cabinShape.lineTo(5.8, 0.0);
    cabinShape.quadraticCurveTo(8.0, 0.25, 6.2, 1.95);
    cabinShape.lineTo(3.4, 2.15);
    cabinShape.lineTo(-5.8, 2.15);
    cabinShape.quadraticCurveTo(-7.2, 1.15, -6.6, 0.0);
    cabinShape.closePath();

    const cabinGeo = new THREE.ExtrudeGeometry(cabinShape, {
      depth: 4.5,
      bevelEnabled: true,
      bevelThickness: 0.22,
      bevelSize: 0.16,
      bevelSegments: 2,
      curveSegments: 8,
    });
    cabinGeo.translate(0, 1.95, -2.25);
    cabinGeo.computeVertexNormals();

    const archCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-2.6, 4.1, -1.9),
      new THREE.Vector3(-3.2, 5.45, -1.4),
      new THREE.Vector3(-3.4, 5.85, 0.0),
      new THREE.Vector3(-3.2, 5.45, 1.4),
      new THREE.Vector3(-2.6, 4.1, 1.9),
    ]);
    const archGeo = new THREE.TubeGeometry(archCurve, 16, 0.19, 8, false);

    return { hullGeo, keelGeo, cabinGeo, archGeo };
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

    const pilingGeo = new THREE.CylinderGeometry(0.18, 0.2, 3.2, 8);
    const pilingMat = new THREE.MeshStandardMaterial({
      map: this.boardwalkTex.map,
      normalMap: this.boardwalkTex.normalMap,
      color: '#5a4332',
      roughness: 0.92,
    });
    const railPostMat = new THREE.MeshStandardMaterial({ color: '#2b323d', roughness: 0.35, metalness: 0.82 });
    const railCableMat = new THREE.MeshStandardMaterial({ color: '#d7dde6', roughness: 0.3, metalness: 0.85 });
    const timberRailMat = new THREE.MeshStandardMaterial({
      map: this.boardwalkTex.map,
      normalMap: this.boardwalkTex.normalMap,
      color: '#9c6e46',
      roughness: 0.72,
    });

    const pilingMatrices = [];
    const stanchionMatrices = [];
    const stanchionGeo = new THREE.CylinderGeometry(0.045, 0.055, 1.02, 8);
    const dummy = new THREE.Object3D();

    // Ramp bridging 0.28m promenade to 0.42m pier deck (x = 52.0..54.5), aligned 0.0045m flush
    const pierRampRun = 2.5;
    const pierRampRise = 0.14;
    const pierRampPitch = Math.atan2(pierRampRise, pierRampRun);
    const pierRampHyp = Math.hypot(pierRampRun, pierRampRise);
    const pierRampCenterX = 53.25 + 0.08 * Math.sin(pierRampPitch);
    const pierRampCenterY = 0.35 - 0.08 * Math.cos(pierRampPitch);

    for (const pz of this.pierZs) {
      const pier = new THREE.Mesh(new THREE.BoxGeometry(88, 0.42, 6.0), deckMat);
      pier.position.set(98, 0.21, pz);
      pier.receiveShadow = true;
      pier.castShadow = true;
      this.group.add(pier);

      const pierBody = new CANNON.Body({ mass: 0 });
      pierBody.addShape(new CANNON.Box(new CANNON.Vec3(44, 0.21, 3.0)));
      pierBody.position.set(98, 0.21, pz);
      this._addPhysicsBody(pierBody);

      // Exact flush alignment between rampMesh and rampBody (eliminates 0.0045m horizontal offset)
      const rampMesh = new THREE.Mesh(new THREE.BoxGeometry(pierRampHyp, 0.16, 5.9), deckMat);
      rampMesh.position.set(pierRampCenterX, pierRampCenterY, pz);
      rampMesh.rotation.z = pierRampPitch;
      rampMesh.receiveShadow = true;
      this.group.add(rampMesh);

      const rampBody = new CANNON.Body({ mass: 0 });
      rampBody.addShape(new CANNON.Box(new CANNON.Vec3(pierRampHyp * 0.5, 0.08, 2.95)));
      rampBody.position.set(pierRampCenterX, pierRampCenterY, pz);
      rampBody.quaternion.setFromEuler(0, 0, pierRampPitch);
      this._addPhysicsBody(rampBody);

      for (let px = 58; px <= 140; px += 10) {
        for (const side of [-2.85, 2.85]) {
          dummy.position.set(px, 0.25, pz + side);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          pilingMatrices.push(dummy.matrix.clone());

          const pBody = new CANNON.Body({ mass: 0 });
          pBody.addShape(new CANNON.Cylinder(0.2, 0.22, 3.2, 8));
          pBody.position.set(px, 0.25, pz + side);
          this._addPhysicsBody(pBody);
          this.obstacles.push({ x: px, z: pz + side, radius: 0.26 });
        }
      }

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

    const sortedPiers = [...this.pierZs].sort((a, b) => a - b);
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

    const benchWood = new THREE.MeshStandardMaterial({
      map: this.boardwalkTex.map,
      normalMap: this.boardwalkTex.normalMap,
      color: '#9c6e46',
      roughness: 0.72,
    });
    const benchMetal = new THREE.MeshStandardMaterial({ color: '#2b333d', roughness: 0.35, metalness: 0.8 });
    for (const bz of [-152, -182, -210, -238]) {
      const bx = 46;
      const bench = new THREE.Group();
      bench.position.set(bx, 0.28, bz);
      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.08, 2.2), benchWood);
      seat.position.set(0, 0.45, 0);
      seat.castShadow = true;
      bench.add(seat);
      const back = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.48, 2.2), benchWood);
      back.position.set(-0.26, 0.76, 0);
      back.rotation.z = 0.18;
      bench.add(back);
      for (const lz of [-0.85, 0.85]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.45, 0.08), benchMetal);
        leg.position.set(0, 0.225, lz);
        bench.add(leg);
      }
      this.group.add(bench);
      this._proceduralBenchGroups.push(bench);

      dummy.position.set(bx, 0.28, bz);
      dummy.rotation.set(0, Math.PI / 2, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      this._benchTransforms.push(dummy.matrix.clone());
      this.obstacles.push({ x: bx, z: bz, radius: 1.05 });
    }

    const club = new THREE.Group();
    club.position.set(24, 0.0, -176);
    const plinthStoneMat = new THREE.MeshStandardMaterial({
      color: '#ddd4c8',
      map: this.plazaTex.map,
      normalMap: this.plazaTex.normalMap,
      roughness: 0.78,
    });
    const plinthTrimMat = new THREE.MeshStandardMaterial({
      color: '#bdb2a4',
      map: this.concreteTex.map,
      normalMap: this.concreteTex.normalMap,
      roughness: 0.82,
    });
    const timberSoffitMat = new THREE.MeshStandardMaterial({
      map: this.boardwalkTex.map,
      normalMap: this.boardwalkTex.normalMap,
      color: '#7d5434',
      roughness: 0.76,
    });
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
    this._disposables.push(clubSignTex);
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

    this._rainRoofs.push({
      minX: 14.3,
      maxX: 33.7,
      minZ: -189.7,
      maxZ: -162.3,
      minY: 0,
      maxY: 9.8,
    });
    this._rainInteriorZones.push({
      minX: 14.3,
      maxX: 33.7,
      minZ: -189.7,
      maxZ: -162.3,
      minY: 0,
      maxY: 9.5,
    });

    this._registerBoxCollider(24, -176, 9.7, 13.7);
    const cBody = new CANNON.Body({ mass: 0 });
    cBody.addShape(new CANNON.Box(new CANNON.Vec3(9.7, 4.8, 13.7)));
    cBody.position.set(24, 4.8, -176);
    this._addPhysicsBody(cBody);

    const { hullGeo, keelGeo, cabinGeo, archGeo } = this._createWaterlineYachtGeometry();
    const hullMat = new THREE.MeshPhysicalMaterial({
      color: '#f5f4f8',
      roughness: 0.16,
      metalness: 0.08,
      clearcoat: 0.92,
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
    const teakMat = new THREE.MeshStandardMaterial({
      map: this.boardwalkTex.map,
      normalMap: this.boardwalkTex.normalMap,
      color: '#a8784c',
      roughness: 0.74,
    });
    const chromeMat = new THREE.MeshStandardMaterial({ color: '#d4dce6', roughness: 0.2, metalness: 0.9 });
    const cushionMat = new THREE.MeshStandardMaterial({ color: '#f0ebe2', roughness: 0.65 });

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

      const proceduralVisual = new THREE.Group();

      const keel = new THREE.Mesh(keelGeo, keelMat);
      keel.receiveShadow = true;
      proceduralVisual.add(keel);

      const hull = new THREE.Mesh(hullGeo, hullMat);
      hull.castShadow = true;
      hull.receiveShadow = true;
      proceduralVisual.add(hull);

      const bootTop = new THREE.Mesh(new THREE.BoxGeometry(23.2, 0.22, 6.22), bootTopMat);
      bootTop.position.set(-1.6, 0.22, 0);
      proceduralVisual.add(bootTop);

      const swimPlatform = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.24, 5.4), teakMat);
      swimPlatform.position.set(-12.9, 0.35, 0);
      proceduralVisual.add(swimPlatform);

      const aftDeck = new THREE.Mesh(new THREE.BoxGeometry(19.6, 0.14, 5.4), teakMat);
      aftDeck.position.set(-1.6, 2.02, 0);
      proceduralVisual.add(aftDeck);

      const cabin = new THREE.Mesh(cabinGeo, hullMat);
      cabin.castShadow = true;
      proceduralVisual.add(cabin);

      const wrapGlass = new THREE.Mesh(new THREE.CylinderGeometry(2.38, 2.52, 0.95, 16, 1, false, -1.25, 2.5), cabinGlassMat);
      wrapGlass.rotation.z = Math.PI / 2;
      wrapGlass.position.set(4.8, 3.05, 0);
      wrapGlass.scale.set(0.75, 1.0, 1.0);
      proceduralVisual.add(wrapGlass);

      const sideGlass = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.85, 4.66), cabinGlassMat);
      sideGlass.position.set(-0.2, 3.05, 0);
      proceduralVisual.add(sideGlass);

      const flyDeck = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.35, 3.6), hullMat);
      flyDeck.position.set(-0.8, 4.18, 0);
      flyDeck.castShadow = true;
      proceduralVisual.add(flyDeck);

      const sunpad = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.28, 2.8), cushionMat);
      sunpad.position.set(7.2, 2.15, 0);
      proceduralVisual.add(sunpad);

      const arch = new THREE.Mesh(archGeo, hullMat);
      arch.castShadow = true;
      proceduralVisual.add(arch);

      const radarDome = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.5, 0.34, 14), hullMat);
      radarDome.position.set(-3.4, 6.08, 0);
      proceduralVisual.add(radarDome);

      for (const railSide of [-1, 1]) {
        const bowRail = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 8.2, 6), chromeMat);
        bowRail.rotation.z = Math.PI / 2;
        bowRail.rotation.y = railSide * 0.24;
        bowRail.position.set(9.2, 2.52, railSide * 1.65);
        proceduralVisual.add(bowRail);
      }

      yacht.add(proceduralVisual);
      this.group.add(yacht);
      this.yachts.push({ mesh: yacht, baseY: -0.18, phase: ys.phase });
      this._yachtSlots.push({ group: yacht, proceduralVisual, targetLength: 26.0 });

      const yBody = new CANNON.Body({ mass: 0 });
      yBody.addShape(new CANNON.Box(new CANNON.Vec3(13.5, 2.2, 3.2)));
      yBody.position.set(ys.x + (ys.yaw === 0 ? 1.5 : -1.5), 1.4, ys.z);
      this._addPhysicsBody(yBody);

      this._registerBoxCollider(ys.x + (ys.yaw === 0 ? 1.5 : -1.5), ys.z, 13.5, 3.2);
    }

    const sbHullMat = new THREE.MeshPhysicalMaterial({ color: '#ff3875', roughness: 0.16, clearcoat: 0.92 });
    const sbDeckMat = new THREE.MeshPhysicalMaterial({ color: '#f7f7fa', roughness: 0.18, clearcoat: 0.9 });
    const sbSpecs = [
      { x: 72, z: -158, yaw: 0.12, phase: 0.5 },
      { x: 76, z: -183, yaw: -0.08, phase: 1.9 },
      { x: 70, z: -210, yaw: 0.06, phase: 3.1 },
      { x: 156, z: -180, yaw: Math.PI * 0.4, phase: 4.5 },
    ];
    for (const sb of sbSpecs) {
      const boat = new THREE.Group();
      boat.position.set(sb.x, -0.2, sb.z);
      boat.rotation.y = sb.yaw;

      const proceduralVisual = new THREE.Group();
      const sbHull = new THREE.Mesh(new THREE.BoxGeometry(8.6, 1.1, 2.6), sbHullMat);
      sbHull.position.y = 0.25;
      sbHull.castShadow = true;
      const sbBow = new THREE.Mesh(new THREE.ConeGeometry(1.3, 3.0, 4), sbDeckMat);
      sbBow.rotation.z = -Math.PI / 2;
      sbBow.rotation.x = Math.PI / 4;
      sbBow.position.set(5.6, 0.35, 0);
      const sbScreen = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.55, 2.1), cabinGlassMat);
      sbScreen.position.set(1.2, 1.0, 0);
      sbScreen.rotation.z = -0.35;
      proceduralVisual.add(sbHull, sbBow, sbScreen);

      boat.add(proceduralVisual);
      this.group.add(boat);
      this.speedboats.push({ mesh: boat, baseY: -0.2, phase: sb.phase });
      this._speedboatSlots.push({ group: boat, proceduralVisual, targetLength: 10.5 });

      const sbBody = new CANNON.Body({ mass: 0 });
      sbBody.addShape(new CANNON.Box(new CANNON.Vec3(5.2, 1.0, 1.4)));
      sbBody.position.set(sb.x, 0.4, sb.z);
      sbBody.quaternion.setFromEuler(0, sb.yaw, 0);
      this._addPhysicsBody(sbBody);
      this._registerBoxCollider(sb.x, sb.z, 5.2, 1.6);
    }
  }

  _buildNorthernBayHorizon() {
    const bayMat = this.oceanSystem?.createWaterMaterial
      ? this.oceanSystem.createWaterMaterial({ isRiver: false })
      : new THREE.MeshPhysicalMaterial({ color: '#0c5e8a', roughness: 0.14, metalness: 0.12, transparent: true, opacity: 0.94 });

    const bayGeo = new THREE.PlaneGeometry(1146, 920, 48, 48);
    bayGeo.rotateX(-Math.PI / 2);
    const northBay = new THREE.Mesh(bayGeo, bayMat);
    northBay.position.set(627, -0.24, -740);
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

  _buildDowntownGrimeDecals() {
    const rand = mulberry32(4409);
    const decalGeo = new THREE.PlaneGeometry(3.2, 3.2);
    decalGeo.rotateX(-Math.PI / 2);
    const decalMat = new THREE.MeshBasicMaterial({
      map: this.grimeTex,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });

    const coords = [
      { x: -112, z: -90 },
      { x: -135, z: -56 },
      { x: -155, z: 56 },
      { x: -140, z: -12 },
      { x: -150, z: 18 },
      { x: -222, z: -40 },
      { x: -222, z: 42 },
      { x: -182, z: -58 },
      { x: -182, z: 58 },
      { x: 26, z: -140 },
    ];
    for (let i = 0; i < 24; i++) {
      coords.push({
        x: -240 + rand() * 145,
        z: -130 + rand() * 260,
      });
    }

    const inst = new THREE.InstancedMesh(decalGeo, decalMat, coords.length);
    const dummy = new THREE.Object3D();
    coords.forEach((c, idx) => {
      dummy.position.set(c.x, 0.022, c.z);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.set(0.8 + rand() * 0.9, 1, 0.8 + rand() * 0.9);
      dummy.updateMatrix();
      inst.setMatrixAt(idx, dummy.matrix);
    });
    inst.instanceMatrix.needsUpdate = true;
    this.group.add(inst);
  }

  /**
   * Tracks only cloned geometries and cloned materials created for this instance.
   * NEVER tracks or disposes shared textures owned by `window.__glbAssetCache`.
   */
  _trackHydratedPart(part) {
    if (part.geometry) this._hydratedDisposables.push(part.geometry);
    const mats = Array.isArray(part.material) ? part.material : [part.material];
    for (const m of mats) {
      if (m) this._hydratedDisposables.push(m);
    }
  }

  _spawnInstancedGltf(parts, transforms, { castShadow = true, receiveShadow = true } = {}) {
    if (!parts.length || !transforms.length) return;
    for (const part of parts) {
      this._trackHydratedPart(part);
      const inst = buildInstanced(part.geometry, part.material, transforms, { castShadow, receiveShadow });
      if (inst) {
        this.group.add(inst);
      }
    }
  }

  _mountVesselSlots(gltfScene, slots, yOffset = -0.55) {
    if (!gltfScene || !slots.length) return;
    const box = new THREE.Box3().setFromObject(gltfScene);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const maxHoriz = Math.max(size.x, size.z, 0.01);

    for (const slot of slots) {
      const clone = gltfScene.clone(true);
      const scale = slot.targetLength / maxHoriz;
      clone.scale.setScalar(scale);
      if (size.z > size.x) {
        clone.rotation.y = Math.PI / 2;
      }
      clone.position.set(-center.x * scale, -box.min.y * scale + yOffset, -center.z * scale);
      clone.traverse((c) => {
        if (c.isMesh) {
          c.castShadow = true;
          c.receiveShadow = true;
          if (c.geometry) {
            c.geometry = c.geometry.clone();
            this._hydratedDisposables.push(c.geometry);
          }
          const mats = Array.isArray(c.material) ? c.material : [c.material];
          const clonedMats = mats.map((m) => {
            if (!m) return m;
            const cm = m.clone();
            this._hydratedDisposables.push(cm);
            return cm;
          });
          c.material = Array.isArray(c.material) ? clonedMats : clonedMats[0];
        }
      });
      slot.proceduralVisual.visible = false;
      slot.group.add(clone);
    }
  }

  async _hydrateMarinaFromManifest() {
    if (typeof fetch !== 'function') return;
    try {
      const entries = await fetchSharedManifestEntries();
      if (!entries.length || this._disposed) return;

      const pickFirst = (regex, excludeRegex = null) =>
        entries.find((e) => regex.test(e.searchText) && (!excludeRegex || !excludeRegex.test(e.searchText)));
      const pickAll = (regex, excludeRegex = null) =>
        entries.filter((e) => regex.test(e.searchText) && (!excludeRegex || !excludeRegex.test(e.searchText)));

      const yachtEntry = pickFirst(/luxury[-_ ]?yacht|superyacht|yacht/, /speedboat/);
      const speedboatEntry = pickFirst(/speed[-_ ]?boat|cigarette[-_ ]?boat|motorboat|patrol[-_ ]?boat/);
      const benchEntry = pickFirst(/bench/);
      const hydrantEntry = pickFirst(/hydrant/);
      const dumpsterEntry = pickFirst(/dumpster|trash[-_ ]?bin|skip/);
      const barricadeEntry = pickFirst(/barricade|fence|barrier/);
      const condenserPairEntry = pickFirst(/condenser|rooftop[-_ ]?condenser/);
      const hvacEntry = pickFirst(/hvac|ac[-_ ]?unit|rooftop[-_ ]?ac/, /condenser/);

      const appleTreeEntry = pickFirst(/apple[-_ ]?tree/);
      const planeTreeEntry = pickFirst(/plane[-_ ]?tree|sycamore/);
      const cypressEntry = pickFirst(/bald[-_ ]?cypress|cypress/);
      const treeFallbacks = pickAll(/broadleaf|oak|tree/, /palm|pine|fern|apple[-_ ]?tree|plane[-_ ]?tree|cypress/);

      const loadEntry = async (entry) => (entry ? (await loadSharedGlb(entry.url))?.scene || null : null);

      const [
        yachtScene,
        speedboatScene,
        benchScene,
        hydrantScene,
        dumpsterScene,
        barricadeScene,
        hvacScene,
        condenserPairScene,
        appleScene,
        planeScene,
        cypressScene,
        ...fallbackTreeScenes
      ] = await Promise.all([
        loadEntry(yachtEntry),
        loadEntry(speedboatEntry),
        loadEntry(benchEntry),
        loadEntry(hydrantEntry),
        loadEntry(dumpsterEntry),
        loadEntry(barricadeEntry),
        loadEntry(hvacEntry),
        loadEntry(condenserPairEntry),
        loadEntry(appleTreeEntry),
        loadEntry(planeTreeEntry),
        loadEntry(cypressEntry),
        ...treeFallbacks.map(loadEntry),
      ]);

      if (this._disposed) return;

      if (yachtScene && this._yachtSlots.length) {
        this._mountVesselSlots(yachtScene, this._yachtSlots, -0.55);
      }

      if (speedboatScene && this._speedboatSlots.length) {
        this._mountVesselSlots(speedboatScene, this._speedboatSlots, -0.35);
      }

      if (benchScene && this._benchTransforms.length) {
        const parts = extractGltfParts(benchScene, new THREE.Vector3(2.2, 0.95, 0.72), true);
        for (const g of this._proceduralBenchGroups) g.visible = false;
        this._spawnInstancedGltf(parts, this._benchTransforms, { castShadow: true, receiveShadow: true });
      }

      if (hydrantScene && this._hydrantTransforms.length) {
        const parts = extractGltfParts(hydrantScene, new THREE.Vector3(0.48, 0.85, 0.48), true);
        if (this._proceduralHydrantMesh) this._proceduralHydrantMesh.visible = false;
        this._spawnInstancedGltf(parts, this._hydrantTransforms, { castShadow: true, receiveShadow: true });
      }

      if (dumpsterScene && this._dumpsterTransforms.length) {
        const parts = extractGltfParts(dumpsterScene, new THREE.Vector3(1.6, 1.45, 2.4), true);
        if (this._proceduralDumpsterMesh) this._proceduralDumpsterMesh.visible = false;
        this._spawnInstancedGltf(parts, this._dumpsterTransforms, { castShadow: true, receiveShadow: true });
      }

      if (barricadeScene && this._barricadeTransforms.length) {
        const parts = extractGltfParts(barricadeScene, new THREE.Vector3(0.8, 1.15, 2.6), true);
        for (const g of this._proceduralBarricadeGroups) g.visible = false;
        this._spawnInstancedGltf(parts, this._barricadeTransforms, { castShadow: true, receiveShadow: true });
      }

      if ((hvacScene || condenserPairScene) && this._hvacTransforms.length) {
        if (this._proceduralHvacMesh) this._proceduralHvacMesh.visible = false;
        if (hvacScene && condenserPairScene) {
          const singleTransforms = this._hvacTransforms.filter((_, idx) => idx % 2 === 0);
          const pairTransforms = this._hvacTransforms.filter((_, idx) => idx % 2 === 1);
          if (singleTransforms.length) {
            const parts = extractGltfParts(hvacScene, new THREE.Vector3(2.4, 1.2, 2.0), true);
            this._spawnInstancedGltf(parts, singleTransforms, { castShadow: true, receiveShadow: true });
          }
          if (pairTransforms.length) {
            const parts = extractGltfParts(condenserPairScene, new THREE.Vector3(3.2, 1.35, 2.2), true);
            this._spawnInstancedGltf(parts, pairTransforms, { castShadow: true, receiveShadow: true });
          }
        } else {
          const activeScene = condenserPairScene || hvacScene;
          const parts = extractGltfParts(activeScene, new THREE.Vector3(2.8, 1.25, 2.2), true);
          this._spawnInstancedGltf(parts, this._hvacTransforms, { castShadow: true, receiveShadow: true });
        }
      }

      const loadedTreeScenes = [
        appleScene ? { scene: appleScene, size: new THREE.Vector3(6.8, 8.6, 6.8) } : null,
        planeScene ? { scene: planeScene, size: new THREE.Vector3(7.4, 9.4, 7.4) } : null,
        cypressScene ? { scene: cypressScene, size: new THREE.Vector3(6.6, 10.2, 6.6) } : null,
        ...fallbackTreeScenes.filter(Boolean).map((s) => ({ scene: s, size: new THREE.Vector3(6.8, 8.6, 6.8) })),
      ].filter(Boolean);

      if (loadedTreeScenes.length && this._broadleafTransforms.length) {
        const buckets = loadedTreeScenes.map(() => []);
        this._broadleafTransforms.forEach((mat, idx) => {
          buckets[idx % loadedTreeScenes.length].push(mat);
        });
        loadedTreeScenes.forEach((treeDef, bIdx) => {
          if (!buckets[bIdx].length) return;
          const parts = extractGltfParts(treeDef.scene, treeDef.size, true);
          this._spawnInstancedGltf(parts, buckets[bIdx], { castShadow: true, receiveShadow: true });
        });
      }
    } catch {
      // Optional runtime manifest absent or empty; sculpted PBR assets remain active
    }
  }

  sampleGroundHeight(x, z, currentY = 0.5) {
    if (currentY >= 0.14) {
      if (x >= 52.0 && x <= 54.5) {
        for (const pz of this.pierZs) {
          if (Math.abs(z - pz) <= 3.0) {
            return THREE.MathUtils.lerp(0.28, 0.42, (x - 52.0) / 2.5);
          }
        }
      }
      for (const d of this.dockZones) {
        if (x >= d.minX && x <= d.maxX && z >= d.minZ && z <= d.maxZ) {
          return d.y;
        }
      }
    }

    const gx = -112;
    const gz = -104;
    if (Math.abs(x - gx) <= 5.8 && z >= gz + 12.0 && z <= gz + 16.5) {
      return THREE.MathUtils.lerp(0.44, 0.0, (z - (gz + 12.0)) / 4.5);
    }
    if (Math.abs(z - gz) <= 4.8 && x >= gx + 13.0 && x <= gx + 17.5) {
      return THREE.MathUtils.lerp(0.44, 0.0, (x - (gx + 13.0)) / 4.5);
    }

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

    if (z >= -318.3 && z <= -301.7 && x >= -145 && x <= 372 && currentY >= 0.22) {
      if (x < -35) return ((x + 145) / 110) * 10.5;
      if (x <= 265) return 10.5;
      return THREE.MathUtils.lerp(10.5, 0.28, (x - 265) / 107);
    }
    if (Math.hypot(x - 408, z + 310) <= 42) {
      return 0.28;
    }

    if (
      (x >= -205 && x <= -159 && z >= -24 && z <= 24) ||
      (x >= -194 && x <= -170 && z >= -50 && z <= -24) ||
      (x >= -194 && x <= -170 && z >= 24 && z <= 52)
    ) {
      return 0.16;
    }

    if (
      (x >= -96 && x <= -75 && z >= 22 && z <= 46) ||
      (x >= -97 && x <= -75 && z >= -49 && z <= -23)
    ) {
      return 0.08;
    }

    if (
      (x >= 22 && x <= 43 && z >= 24 && z <= 48) ||
      (x >= 22 && x <= 43 && z >= -52 && z <= -28)
    ) {
      return CURB_HEIGHT;
    }

    if (z < -125 && x > 54) {
      return Math.max(-4.0, -0.24 - Math.max(0, x - 54) * 0.16);
    }

    if (z >= -125 && z <= 280 && x >= -40) {
      if (x < -WORLD.roadHalfWidth) {
        const sideHalfW = WORLD.sideStreetHalfWidth || 5.75;
        for (const sz of WORLD.sideStreetsZ) {
          if (Math.abs(z - sz) <= sideHalfW) {
            return 0.0;
          }
        }
      }
      if (x >= WORLD.boardwalkInnerX && x <= WORLD.boardwalkOuterX) return WORLD.boardwalkY;
      if (x > WORLD.boardwalkOuterX) {
        const shorelineX = WORLD.beachShoreline ?? (WORLD.waterlineX - 3.0);
        const slopeSpan = Math.max(12, shorelineX - WORLD.boardwalkOuterX);
        const t = Math.max(0, (x - WORLD.boardwalkOuterX) / slopeSpan);
        return Math.max(-4.2, 0.22 - t * 0.44 - Math.max(0, x - shorelineX) * 0.18);
      }
      if (Math.abs(x) >= WORLD.roadHalfWidth && Math.abs(x) < 40) return CURB_HEIGHT;
      return 0.0;
    }

    if (z > 280 && z <= 320 && x >= WORLD.boardwalkOuterX - 6.5 && x <= WORLD.boardwalkOuterX) {
      return 0.34;
    }

    const rm = this.regionManager || (typeof window !== 'undefined' ? window.__regionManager : null);
    if (rm?.sampleGroundHeight) {
      return rm.sampleGroundHeight(x, z, currentY);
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
    const wtUniforms = typeof window !== 'undefined' ? window.__weatherSharedUniforms : null;
    if (wtUniforms) {
      this._wetFallbackUniforms.uWetness.value = wtUniforms.uWetness.value;
      this._wetFallbackUniforms.uRainIntensity.value = wtUniforms.uRainIntensity.value;
      this._wetFallbackUniforms.uTime.value = wtUniforms.uTime.value;
    } else {
      this._wetFallbackUniforms.uTime.value = elapsed;
    }

    for (const y of this.yachts) {
      y.mesh.position.y = y.baseY + Math.sin(elapsed * 1.15 + y.phase) * 0.11;
      y.mesh.rotation.z = Math.sin(elapsed * 0.9 + y.phase) * 0.014;
      y.mesh.rotation.x = Math.cos(elapsed * 0.75 + y.phase) * 0.008;
    }
    for (const sb of this.speedboats) {
      sb.mesh.position.y = sb.baseY + Math.sin(elapsed * 1.65 + sb.phase) * 0.09;
      sb.mesh.rotation.z = Math.sin(elapsed * 1.3 + sb.phase) * 0.024;
      sb.mesh.rotation.x = Math.cos(elapsed * 1.1 + sb.phase) * 0.015;
    }
    if (this.fountainRing) {
      this.fountainRing.rotation.z = elapsed * 0.8;
    }
  }

  dispose() {
    this._disposed = true;
    for (const body of this._physicsBodies) {
      this.physicsWorld?.removeBody?.(body);
    }
    this._physicsBodies.length = 0;

    for (const bundle of this._pbrBundles) {
      if (bundle) disposePbrTextureSet(bundle);
    }
    this._pbrBundles.length = 0;

    for (const d of this._disposables) {
      d?.dispose?.();
    }
    this._disposables.length = 0;
    for (const hd of this._hydratedDisposables) {
      hd?.dispose?.();
    }
    this._hydratedDisposables.length = 0;
    this.group.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        mats.forEach((m) => m.dispose());
      }
    });
    this.scene.remove(this.group);
    if (typeof window !== 'undefined' && window.__districtExpander === this) {
      window.__districtExpander = null;
    }
  }
}
