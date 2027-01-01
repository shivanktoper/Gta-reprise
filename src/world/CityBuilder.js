
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { enqueueAssetLoad } from '../core/AssetLoadQueue.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { WORLD } from './WorldLayout.js';
import { WorldPhysicsFoley } from './WorldPhysicsFoley.js';
import { WildlifeSystem } from './WildlifeSystem.js';
import {
  loadPbrTextureSet,
  disposePbrTextureSet,
  createFacadeWindowTextures,
  createNeonSignTexture,
  createWaterNormalMap,
  createCrosswalkTexture,
  createSidewalkTextures,
  createStuccoTextures,
} from './ProceduralTextures.js';

const CURB_H = 0.15;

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

function createGrimeDecalTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  const rand = mulberry32(8842);
  const grad = ctx.createRadialGradient(128, 128, 10, 128, 128, 118);
  grad.addColorStop(0, 'rgba(18, 18, 22, 0.42)');
  grad.addColorStop(0.55, 'rgba(26, 24, 22, 0.20)');
  grad.addColorStop(1, 'rgba(26, 24, 22, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 65; i++) {
    const x = 32 + rand() * 192;
    const y = 32 + rand() * 192;
    const w = 3 + rand() * 11;
    const h = 2 + rand() * 6;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rand() * Math.PI);
    ctx.fillStyle = rand() > 0.45 ? 'rgba(95, 76, 52, 0.48)' : 'rgba(168, 162, 152, 0.34)';
    ctx.fillRect(-w * 0.5, -h * 0.5, w, h);
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createAdaTactileTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#d9a426';
  ctx.fillRect(0, 0, size, size);

  for (let y = 12; y < size; y += 22) {
    for (let x = 12; x < size; x += 22) {
      ctx.fillStyle = '#996d12';
      ctx.beginPath();
      ctx.arc(x + 1.5, y + 1.5, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f5ca4a';
      ctx.beginPath();
      ctx.arc(x, y, 4.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 4);
  return tex;
}

function createManholeTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#333840';
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = '#1b1f24';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(64, 64, 56, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 2;
  for (const r of [18, 32, 46]) {
    ctx.beginPath();
    ctx.arc(64, 64, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  for (let a = 0; a < 12; a++) {
    const ang = (a / 12) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(64 + Math.cos(ang) * 18, 64 + Math.sin(ang) * 18);
    ctx.lineTo(64 + Math.cos(ang) * 54, 64 + Math.sin(ang) * 54);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createChalkboardMenuTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 192;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#181e1c';
  ctx.fillRect(0, 0, 128, 192);
  ctx.strokeStyle = '#8b5e3c';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, 120, 184);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#ff8ec6';
  ctx.font = 'bold 16px "Trebuchet MS", sans-serif';
  ctx.fillText('CAFE SPECIALS', 64, 34);

  ctx.fillStyle = '#f2efe4';
  ctx.font = 'bold 13px monospace';
  ctx.fillText('CUBAN ESPRESSO', 64, 68);
  ctx.fillStyle = '#60f0ff';
  ctx.fillText('$4.50', 64, 86);

  ctx.fillStyle = '#f2efe4';
  ctx.fillText('VICE MOJITO', 64, 118);
  ctx.fillStyle = '#60f0ff';
  ctx.fillText('$9.00', 64, 136);

  ctx.fillStyle = '#ffe07d';
  ctx.font = 'bold 11px sans-serif';
  ctx.fillText('HAPPY HOUR 5-8PM', 64, 168);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCrosswalkCountdownTexture(secondsLeft, isWalk) {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#0c0f14';
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = '#2b3340';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 120, 120);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (isWalk) {
    ctx.fillStyle = '#4ef5b8';
    ctx.font = '900 22px monospace';
    ctx.fillText('WALK', 64, 34);
    ctx.font = '900 54px monospace';
    ctx.fillText(String(secondsLeft).padStart(2, '0'), 64, 84);
  } else {
    ctx.fillStyle = '#ff5c47';
    ctx.font = '900 22px monospace';
    ctx.fillText('WAIT', 64, 34);
    ctx.font = '900 54px monospace';
    ctx.fillText(String(secondsLeft).padStart(2, '0'), 64, 84);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return { canvas, ctx, tex };
}

function createTransitMapTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 384;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#121728';
  ctx.fillRect(0, 0, 256, 384);

  ctx.fillStyle = '#ff4eb8';
  ctx.fillRect(0, 0, 256, 56);
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 24px "Trebuchet MS", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('VICE METRO TRANSIT', 128, 36);

  ctx.strokeStyle = '#3cf2ff';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(48, 92);
  ctx.lineTo(188, 92);
  ctx.lineTo(188, 310);
  ctx.stroke();

  ctx.strokeStyle = '#ffba52';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(56, 175);
  ctx.lineTo(128, 175);
  ctx.lineTo(128, 345);
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  const stops = [
    [48, 92],
    [188, 92],
    [188, 210],
    [188, 310],
    [128, 175],
    [128, 265],
  ];
  for (const [sx, sy] of stops) {
    ctx.beginPath();
    ctx.arc(sx, sy, 7, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = '#b9d8ff';
  ctx.font = '700 16px monospace';
  ctx.fillText('OCEAN DRIVE EXPRESS', 128, 362);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds the Ocean Drive Miami Beachfront district (Region 1 Core):
 * - Preserves real 2K Poly Haven asphalt grain (never synchronously overwrites/disposes unloaded textures)
 * - Exact disk PBR texture prefixes + full disposePbrTextureSet() & CanvasTexture disposal
 * - Flush y=0.0m west z = ±56 side-street roadway mouths (no crosswalk ramps/ADA pads/bollards/posts in mouths)
 * - Stray V-shaped sidewalk prop artifact removed near Marcus's spawn
 * - Merged static street micro-props into shared InstancedMesh batches
 * - Exposes getRainOcclusionData() ({ roofs, awnings, interiorZones })
 * - Safe shared cache reference tracking (never disposes window.__glbAssetCache textures)
 */
export class CityBuilder {
  constructor(scene, physicsWorld, { maxAnisotropy = 8, createPerimeterWalls = true, oceanSystem = null, deferBuild = false } = {}) {
    this.scene = scene;
    this.physicsWorld = physicsWorld;
    this.maxAnisotropy = maxAnisotropy;
    this.createPerimeterWalls = createPerimeterWalls;
    this.oceanSystem = oceanSystem || (typeof window !== 'undefined' ? window.__oceanSystem : null);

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
    this.countdownDisplays = [];
    this.crosswalkPhase = 0;
    this.crosswalkGreen = true;
    this._lastCountdownSecond = -1;
    this.groundBody = null;
    this._physicsBodies = [];
    this._disposables = [];
    this._pbrBundles = [];
    this._hydratedDisposables = [];

    this._rainRoofs = [];
    this._rainAwnings = [];
    this._rainInteriorZones = [];

    this._kioskSlots = [];
    this._broadleafSlots = [];
    this._mangroveSlots = [];
    this._fernSlots = [];
    this._dumpsterSlots = [];
    this._hydrantTransforms = [];
    this._benchTransforms = [];
    this._hvacTransforms = [];
    this._barricadeTransforms = [];

    this._proceduralHydrantMeshes = [];
    this._proceduralBenchGroups = [];
    this._proceduralHvacMesh = null;
    this._proceduralBarricadeGroups = [];
    this._proceduralOakGroups = [];
    this._proceduralOakCanopyMesh = null;

    this._disposed = false;
    this._wetFallbackUniforms = {
      uWetness: { value: 0.12 },
      uRainIntensity: { value: 0.0 },
      uTime: { value: 0.0 },
    };

    this.shallowWaterMaxX = WORLD.waterlineX + 10.0;
    this._buoyWarningCooldown = 0;
    this.foley = null;
    this.wildlife = null;
    this._deferredBuild = deferBuild;
    this._buildComplete = false;
    if (!deferBuild) {
      this._initializeWorldSupport();
      this._buildAllSync();
      this._buildComplete = true;
    }
  }

  _initializeWorldSupport() {
    if (!this.foley) {
      this.foley = new WorldPhysicsFoley(this.scene, this.physicsWorld, {
        maxAnisotropy: this.maxAnisotropy,
      });
    }
    if (!this.wildlife) {
      this.wildlife = new WildlifeSystem(this.scene, {
        groundSampler: (x, z) => {
          if (typeof window !== 'undefined' && typeof window.__worldGroundSampler === 'function') {
            return window.__worldGroundSampler(x, z);
          }
          return this._localGroundHeight(x, z);
        },
      });
    }
  }

  _buildAllSync() {
    this._buildTextures();
    this._buildRoadAndGround();
    this._buildCrosswalks();
    this._buildArtDecoHotels();
    this._buildBackgroundSkyline();
    this._buildCoastalParkAndBoardwalk();
    this._buildBeachAndOcean();
    this._buildTreesAndUndergrowth();
    this._buildStreetPropsAndLamps();
    this._buildBusSheltersAndAlleyProps();
    this._buildStreetLitterAndGrimeDecals();
    if (this.createPerimeterWalls) this._buildPhysicsBounds();
  }

  async buildProgressively(yieldFrame = () => new Promise((resolve) => requestAnimationFrame(resolve)), onProgress = () => {}) {
    if (this._buildComplete || this._disposed) return;
    this._initializeWorldSupport();
    const phases = [
      ['PBR textures', () => this._buildTextures()],
      ['roads and ground', () => this._buildRoadAndGround()],
      ['crosswalks', () => this._buildCrosswalks()],
      ['Art Deco hotels', () => this._buildArtDecoHotels()],
      ['background skyline', () => this._buildBackgroundSkyline()],
      ['boardwalk and coastal park', () => this._buildCoastalParkAndBoardwalk()],
      ['beach and ocean', () => this._buildBeachAndOcean()],
      ['trees and undergrowth', () => this._buildTreesAndUndergrowth()],
      ['street props and lamps', () => this._buildStreetPropsAndLamps()],
      ['bus shelters and alley props', () => this._buildBusSheltersAndAlleyProps()],
      ['street details', () => this._buildStreetLitterAndGrimeDecals()],
    ];
    for (let i = 0; i < phases.length; i++) {
      if (this._disposed) return;
      onProgress(phases[i][0], i + 1, phases.length);
      await yieldFrame();
      phases[i][1]();
      await yieldFrame();
    }
    if (this.createPerimeterWalls) this._buildPhysicsBounds();
    this._buildComplete = true;
  }

  startAssetHydration() {
    if (this._assetHydrationStarted || this._disposed) return;
    this._assetHydrationStarted = true;
    void this._hydrateFromRuntimeManifest();
  }

  _localGroundHeight(x, z) {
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
    if (Math.abs(x) >= WORLD.roadHalfWidth && Math.abs(x) < 40) return CURB_H;
    return 0.0;
  }

  _addPhysicsBody(body) {
    this.physicsWorld.addBody(body);
    this._physicsBodies.push(body);
    return body;
  }

  _isNearInteriorZone(x, z) {
    if (x >= 20 && x <= 44 && z >= 23 && z <= 49) return true;
    if (x >= 20 && x <= 44 && z >= -53 && z <= -27) return true;
    if (Math.hypot(x - 27.2, z - 42) < 4.5) return true;
    if (Math.hypot(x - 25.2, z + 38) < 4.5) return true;
    return false;
  }

  _computeSplitIntervals(minZ, maxZ, cutsZ, cutHalfW) {
    const sortedCuts = [...cutsZ].sort((a, b) => a - b);
    const segs = [];
    let cursor = minZ;
    for (const cz of sortedCuts) {
      const gapStart = cz - cutHalfW;
      const gapEnd = cz + cutHalfW;
      if (gapStart - cursor > 0.5) {
        segs.push([cursor, gapStart]);
      }
      cursor = Math.max(cursor, gapEnd);
    }
    if (maxZ - cursor > 0.5) {
      segs.push([cursor, maxZ]);
    }
    return segs;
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

    const r = Math.max(0.25, Math.min(1.65, Math.min(halfW, halfD)));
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
   * Never synchronously draws or disposes `texBundle.map` before `image.complete && naturalWidth > 0`,
   * and skips destructive canvas downsampling on loaded 2K textures so street grain remains crisp.
   */
  _smoothPuddleMaps(texBundle) {
    if (!texBundle?.map?.image || !texBundle?.roughnessMap?.image) return;
    const img = texBundle.map.image;
    const rImg = texBundle.roughnessMap.image;
    if (!img.complete || img.naturalWidth === 0 || !rImg.complete || rImg.naturalWidth === 0) return;
    // Preserve loaded high-resolution Poly Haven 2K textures intact
    if (img.naturalWidth >= 1024 || texBundle._preserveOriginal) return;
  }

  _applyRainwaterSheetShader(mat) {
    const sharedUniforms = this._wetFallbackUniforms;
    mat.customProgramCacheKey = () => 'vcRainwaterSheetAsphalt_v3';
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uWetness = sharedUniforms.uWetness;
      shader.uniforms.uRainIntensity = sharedUniforms.uRainIntensity;
      shader.uniforms.uTime = sharedUniforms.uTime;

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
           float rainHash(vec2 p) {
             return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
           }
           float rainNoise(vec2 p) {
             vec2 i = floor(p);
             vec2 f = fract(p);
             vec2 u = f * f * (3.0 - 2.0 * f);
             float a = rainHash(i);
             float b = rainHash(i + vec2(1.0, 0.0));
             float c = rainHash(i + vec2(0.0, 1.0));
             float d = rainHash(i + vec2(1.0, 1.0));
             return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
           }
           float rainSheetFbm(vec2 p) {
             vec2 warp = vec2(rainNoise(p * 0.65), rainNoise(p * 0.65 + vec2(5.2, 1.3)));
             p += (warp - 0.5) * 1.4;
             return rainNoise(p) * 0.6 + rainNoise(p * 2.1 + 3.1) * 0.28 + rainNoise(p * 4.3 + 7.4) * 0.12;
           }`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
           float sheet = smoothstep(0.38 - uWetness * 0.2, 0.72, rainSheetFbm(vRainWorldPos.xz * 0.055));
           float wetGain = clamp(0.18 + uWetness * 0.82, 0.0, 1.0);
           float ripple = sin(length(fract(vRainWorldPos.xz * 0.7) - 0.5) * 28.0 - uTime * 9.0) * 0.035 * uRainIntensity;
           roughnessFactor = mix(roughnessFactor, clamp(0.11 + ripple, 0.06, 0.28), sheet * wetGain);`
        );
    };
    return mat;
  }

  _buildTextures() {
    this.asphaltTex = loadPbrTextureSet('stage11/tire_worn_asphalt', this.maxAnisotropy, 8, 80);
    this.asphaltTex._preserveOriginal = true;
    this._smoothPuddleMaps(this.asphaltTex);

    this.weatheredAsphaltTex = loadPbrTextureSet('ultra/weathered_asphalt', this.maxAnisotropy, 6, 18);
    this.weatheredAsphaltTex._preserveOriginal = true;

    this.sidewalkTex = loadPbrTextureSet('ultra/sidewalk_paving', this.maxAnisotropy, 8, 30);
    this.coastalTileTex = createSidewalkTextures(this.maxAnisotropy);
    this.boardwalkTex = loadPbrTextureSet('ultra/weathered_teak', this.maxAnisotropy, 12, 55);
    this.sandTex = loadPbrTextureSet('ultra/tropical_seabed_sand', this.maxAnisotropy, 24, 36);
    this.grassTex = loadPbrTextureSet('stage11/lush_meadow_grass', this.maxAnisotropy, 18, 42);
    this.stuccoTex = loadPbrTextureSet('ultra/art_deco_stucco', this.maxAnisotropy, 2, 2);
    this.coralStoneTex = loadPbrTextureSet('stage11/coastal_seawall_concrete', this.maxAnisotropy, 3, 3);
    this.brickTex = loadPbrTextureSet('ultra/brick_wall', this.maxAnisotropy, 4, 4);
    this.glassFacadeTex = loadPbrTextureSet('stage11/glass_steel_facade', this.maxAnisotropy, 2, 4);
    this.procStuccoTex = createStuccoTextures(this.maxAnisotropy);
    this.crosswalkTex = createCrosswalkTexture(this.maxAnisotropy);
    this.waterNormalMap = createWaterNormalMap();
    this.grimeDecalTex = createGrimeDecalTexture();
    this.adaTactileTex = createAdaTactileTexture();
    this.manholeTex = createManholeTexture();
    this.chalkboardTex = createChalkboardMenuTexture();
    this.transitMapTex = createTransitMapTexture();

    this._pbrBundles.push(
      this.asphaltTex,
      this.weatheredAsphaltTex,
      this.sidewalkTex,
      this.coastalTileTex,
      this.boardwalkTex,
      this.sandTex,
      this.grassTex,
      this.stuccoTex,
      this.coralStoneTex,
      this.brickTex,
      this.glassFacadeTex,
      this.procStuccoTex,
      this.crosswalkTex
    );

    this._disposables.push(
      this.waterNormalMap,
      this.grimeDecalTex,
      this.adaTactileTex,
      this.manholeTex,
      this.chalkboardTex,
      this.transitMapTex
    );
  }

  _buildRoadAndGround() {
    const roadMat = this._applyRainwaterSheetShader(
      new THREE.MeshStandardMaterial({
        map: this.asphaltTex.map,
        roughnessMap: this.asphaltTex.roughnessMap,
        normalMap: this.asphaltTex.normalMap,
        normalScale: new THREE.Vector2(0.82, 0.82),
        roughness: 1.0,
        metalness: 0.06,
        envMapIntensity: 1.2,
        polygonOffset: true,
        polygonOffsetFactor: 1,
        polygonOffsetUnits: 1,
      })
    );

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
    this._disposables.push(apronTexMap, apronRoughMap, apronNormMap);

    const apronMat = this._applyRainwaterSheetShader(
      new THREE.MeshStandardMaterial({
        map: apronTexMap,
        roughnessMap: apronRoughMap,
        normalMap: apronNormMap,
        normalScale: new THREE.Vector2(0.8, 0.8),
        roughness: 1.0,
        metalness: 0.06,
        envMapIntensity: 1.15,
        polygonOffset: true,
        polygonOffsetFactor: 2,
        polygonOffsetUnits: 2,
      })
    );

    const apronLength = 34;
    for (const dir of [-1, 1]) {
      const apron = new THREE.Mesh(new THREE.PlaneGeometry(WORLD.roadWidth, apronLength), apronMat);
      apron.rotation.x = -Math.PI / 2;
      apron.position.set(0, -0.002, dir * (WORLD.halfSize + apronLength * 0.5));
      apron.receiveShadow = true;
      this.group.add(apron);
    }

    if (this.createPerimeterWalls) {
      this._buildCoastalTurnaroundBarrier(-154, 1);
      this._buildCoastalTurnaroundBarrier(154, -1);
    }

    const sideStreetHalfW = WORLD.sideStreetHalfWidth || 5.75;
    const sideRoadMat = this._applyRainwaterSheetShader(
      new THREE.MeshStandardMaterial({
        color: '#2e323b',
        map: this.weatheredAsphaltTex.map,
        roughnessMap: this.weatheredAsphaltTex.roughnessMap,
        normalMap: this.weatheredAsphaltTex.normalMap,
        normalScale: new THREE.Vector2(0.68, 0.68),
        roughness: 0.92,
        metalness: 0.05,
        envMapIntensity: 1.0,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    );
    const sideRoadLen = 108 - WORLD.roadHalfWidth;
    const sideRoadCenterX = -(WORLD.roadHalfWidth + 108) * 0.5;
    for (const sz of WORLD.sideStreetsZ) {
      const alley = new THREE.Mesh(
        new THREE.PlaneGeometry(sideRoadLen, sideStreetHalfW * 2),
        sideRoadMat
      );
      alley.rotation.x = -Math.PI / 2;
      alley.position.set(sideRoadCenterX, 0.005, sz);
      alley.receiveShadow = true;
      this.group.add(alley);
    }

    const alleyGroundMat = new THREE.MeshStandardMaterial({
      color: '#464a54',
      map: this.weatheredAsphaltTex.map,
      roughnessMap: this.weatheredAsphaltTex.roughnessMap,
      normalMap: this.weatheredAsphaltTex.normalMap,
      normalScale: new THREE.Vector2(0.6, 0.6),
      roughness: 0.86,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const corridorSegments = this._computeSplitIntervals(
      -WORLD.halfSize - 14,
      WORLD.halfSize + 14,
      WORLD.sideStreetsZ,
      sideStreetHalfW
    );
    for (const [z0, z1] of corridorSegments) {
      const segLen = z1 - z0;
      const serviceCorridor = new THREE.Mesh(new THREE.PlaneGeometry(36, segLen), alleyGroundMat);
      serviceCorridor.rotation.x = -Math.PI / 2;
      serviceCorridor.position.set(-34, 0.008, (z0 + z1) * 0.5);
      serviceCorridor.receiveShadow = true;
      this.group.add(serviceCorridor);
    }

    const alleyLampMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.45, 1.08, 0.72) });
    const alleyFixtureMat = new THREE.MeshStandardMaterial({ color: '#222730', roughness: 0.45, metalness: 0.7 });
    const alleyGlowGeo = new THREE.BoxGeometry(0.45, 0.14, 0.25);
    const alleyFixtureGeo = new THREE.BoxGeometry(0.6, 0.2, 0.35);
    const alleyGapZs = [-89, -56, -26, -1, 25, 56, 89];
    const alleyFixtureMatrices = [];
    const alleyGlowMatrices = [];
    const dummy = new THREE.Object3D();

    for (let i = 0; i < alleyGapZs.length; i++) {
      const az = alleyGapZs[i];
      dummy.position.set(WORLD.hotelBackX + 2, 4.4, az);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      alleyFixtureMatrices.push(dummy.matrix.clone());

      dummy.position.set(WORLD.hotelBackX + 2, 4.26, az);
      dummy.updateMatrix();
      alleyGlowMatrices.push(dummy.matrix.clone());

      if (i % 2 === 0) {
        const pl = new THREE.PointLight('#ffbf84', 12, 22, 1.6);
        pl.position.set(WORLD.hotelBackX - 2, 4.0, az);
        pl.userData.isStreetLamp = true;
        this.group.add(pl);
      }
    }
    const alleyFixtures = buildInstanced(alleyFixtureGeo, alleyFixtureMat, alleyFixtureMatrices);
    const alleyGlows = buildInstanced(alleyGlowGeo, alleyLampMat, alleyGlowMatrices);
    if (alleyFixtures) this.group.add(alleyFixtures);
    if (alleyGlows) {
      alleyGlows.userData.isStreetLamp = true;
      this.group.add(alleyGlows);
    }

    // Flattened 0.15m street-curb sidewalks split cleanly at side-street intersections (±56)
    const sidewalkMat = new THREE.MeshStandardMaterial({
      color: '#cec5ba',
      map: this.sidewalkTex.map,
      roughnessMap: this.sidewalkTex.roughnessMap,
      normalMap: this.sidewalkTex.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughness: 0.86,
      metalness: 0.04,
      envMapIntensity: 0.9,
    });
    const trimWalkMat = new THREE.MeshStandardMaterial({
      map: this.coastalTileTex.map,
      roughnessMap: this.coastalTileTex.roughnessMap,
      normalMap: this.coastalTileTex.normalMap,
      normalScale: new THREE.Vector2(0.7, 0.7),
      roughness: 0.82,
    });
    const curbMat = new THREE.MeshStandardMaterial({
      color: '#c7beb2',
      map: this.coralStoneTex.map,
      roughnessMap: this.coralStoneTex.roughnessMap,
      normalMap: this.coralStoneTex.normalMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughness: 0.84,
      metalness: 0.04,
    });
    const adaMat = new THREE.MeshStandardMaterial({
      map: this.adaTactileTex,
      roughness: 0.78,
      metalness: 0.04,
    });

    const swWidth = WORLD.eastSidewalkOuterX - WORLD.eastSidewalkInnerX;
    const westSwCenterX = (WORLD.westSidewalkInnerX + WORLD.westSidewalkOuterX) * 0.5;
    const westSegs = this._computeSplitIntervals(
      -WORLD.halfSize,
      WORLD.halfSize,
      WORLD.sideStreetsZ,
      sideStreetHalfW
    );

    const makeBeveledCurbGeo = (length) => {
      const shape = new THREE.Shape();
      const cw = 0.34;
      const ch = CURB_H + 0.015;
      shape.moveTo(0, 0);
      shape.lineTo(cw, 0);
      shape.lineTo(cw, ch - 0.035);
      shape.lineTo(cw - 0.045, ch);
      shape.lineTo(0.045, ch);
      shape.lineTo(0, ch - 0.035);
      shape.closePath();
      const geo = new THREE.ExtrudeGeometry(shape, { depth: length, bevelEnabled: false, steps: 1 });
      geo.translate(-cw * 0.5, 0, -length * 0.5);
      return geo;
    };

    for (const [z0, z1] of westSegs) {
      const segLen = z1 - z0;
      const midZ = (z0 + z1) * 0.5;

      const westSw = new THREE.Mesh(new THREE.BoxGeometry(swWidth, CURB_H, segLen), sidewalkMat);
      westSw.position.set(westSwCenterX, CURB_H * 0.5, midZ);
      westSw.receiveShadow = true;
      westSw.castShadow = true;
      this.group.add(westSw);

      const westBorder = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.015, segLen), trimWalkMat);
      westBorder.position.set(WORLD.hotelFrontX + 1.0, CURB_H + 0.008, midZ);
      westBorder.receiveShadow = true;
      this.group.add(westBorder);

      const westCurbGeo = makeBeveledCurbGeo(segLen);
      const westCurb = new THREE.Mesh(westCurbGeo, curbMat);
      westCurb.position.set(-WORLD.roadHalfWidth - 0.14, 0, midZ);
      westCurb.receiveShadow = true;
      westCurb.castShadow = true;
      this.group.add(westCurb);
    }

    // Beveled granite curb cuts + tactile ADA sidewalk pavers on sidewalk corners outside ±56 mouths
    const sideCurbLen = Math.max(2, Math.abs(WORLD.westSidewalkOuterX - WORLD.westSidewalkInnerX) - 0.8);
    const sideCurbGeo = makeBeveledCurbGeo(sideCurbLen);
    const sideCurbMatrices = [];
    const cornerRampMatrices = [];
    const sideAdaMatrices = [];
    for (const sz of WORLD.sideStreetsZ) {
      for (const edgeDir of [-1, 1]) {
        const edgeZ = sz + edgeDir * sideStreetHalfW;

        dummy.position.set(westSwCenterX, 0, edgeZ + edgeDir * 0.14);
        dummy.rotation.set(0, Math.PI / 2, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        sideCurbMatrices.push(dummy.matrix.clone());

        dummy.position.set(-WORLD.roadHalfWidth - 0.72, 0.068, edgeZ + edgeDir * 0.75);
        dummy.rotation.set(edgeDir * 0.1, 0, 0);
        dummy.updateMatrix();
        cornerRampMatrices.push(dummy.matrix.clone());

        dummy.position.set(-WORLD.roadHalfWidth - 0.75, CURB_H + 0.008, edgeZ + edgeDir * 1.1);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        sideAdaMatrices.push(dummy.matrix.clone());
      }
    }
    const sideReturnCurbs = buildInstanced(sideCurbGeo, curbMat, sideCurbMatrices, { castShadow: true, receiveShadow: true });
    const cornerRamps = buildInstanced(new THREE.BoxGeometry(1.3, 0.14, 1.5), curbMat, cornerRampMatrices, { receiveShadow: true });
    const sideAdaPads = buildInstanced(new THREE.BoxGeometry(1.15, 0.018, 1.15), adaMat, sideAdaMatrices, { receiveShadow: true });
    if (sideReturnCurbs) this.group.add(sideReturnCurbs);
    if (cornerRamps) this.group.add(cornerRamps);
    if (sideAdaPads) this.group.add(sideAdaPads);

    // East Ocean Drive sidewalk & beveled granite curb (0.15m height)
    const eastSw = new THREE.Mesh(new THREE.BoxGeometry(swWidth, CURB_H, WORLD.size), sidewalkMat);
    eastSw.position.set((WORLD.eastSidewalkInnerX + WORLD.eastSidewalkOuterX) * 0.5, CURB_H * 0.5, 0);
    eastSw.receiveShadow = true;
    eastSw.castShadow = true;
    this.group.add(eastSw);

    const eastCurbGeo = makeBeveledCurbGeo(WORLD.size);
    const eastCurb = new THREE.Mesh(eastCurbGeo, curbMat);
    eastCurb.position.set(WORLD.roadHalfWidth + 0.14, 0, 0);
    eastCurb.receiveShadow = true;
    eastCurb.castShadow = true;
    this.group.add(eastCurb);

    // Storm-drain curb grates along Ocean Drive curbs & side-street corners
    const drainBodyMat = new THREE.MeshStandardMaterial({ color: '#1b1e24', roughness: 0.7, metalness: 0.65 });
    const drainSlatsMat = new THREE.MeshStandardMaterial({ color: '#2b303a', roughness: 0.5, metalness: 0.8 });
    const drainFrameGeo = new THREE.BoxGeometry(0.46, 0.035, 0.88);
    const drainSlatGeo = new THREE.BoxGeometry(0.36, 0.045, 0.06);

    const drainFrames = [];
    const drainSlats = [];
    const addDrainAt = (dx, dz) => {
      dummy.position.set(dx, 0.012, dz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      drainFrames.push(dummy.matrix.clone());

      for (let s = -3; s <= 3; s++) {
        dummy.position.set(dx, 0.022, dz + s * 0.1);
        dummy.updateMatrix();
        drainSlats.push(dummy.matrix.clone());
      }
    };

    for (let z = -105; z <= 105; z += 35) {
      if (WORLD.crosswalks.some((c) => Math.abs(c.z - z) < 6)) continue;
      if (WORLD.sideStreetsZ.some((sz) => Math.abs(sz - z) < 7)) continue;
      for (const side of [-1, 1]) {
        addDrainAt(side * (WORLD.roadHalfWidth - 0.25), z);
      }
    }
    for (const sz of WORLD.sideStreetsZ) {
      addDrainAt(-WORLD.roadHalfWidth + 0.25, sz - sideStreetHalfW - 1.5);
      addDrainAt(-WORLD.roadHalfWidth + 0.25, sz + sideStreetHalfW + 1.5);
    }
    const dfMesh = buildInstanced(drainFrameGeo, drainBodyMat, drainFrames, { receiveShadow: true });
    const dsMesh = buildInstanced(drainSlatGeo, drainSlatsMat, drainSlats, { receiveShadow: true });
    if (dfMesh) this.group.add(dfMesh);
    if (dsMesh) this.group.add(dsMesh);

    // Cast-iron manhole covers along roadway & side-street intersections
    const manholeGeo = new THREE.CylinderGeometry(0.46, 0.48, 0.024, 16);
    const manholeMat = new THREE.MeshStandardMaterial({
      map: this.manholeTex,
      roughness: 0.58,
      metalness: 0.72,
    });
    const manholeMatrices = [];
    for (let z = -112; z <= 112; z += 28) {
      dummy.position.set(z % 56 === 0 ? -3.4 : 3.2, 0.013, z);
      dummy.rotation.set(0, z * 0.4, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      manholeMatrices.push(dummy.matrix.clone());
    }
    for (const sz of WORLD.sideStreetsZ) {
      dummy.position.set(-16, 0.014, sz);
      dummy.rotation.set(0, 0.5, 0);
      dummy.updateMatrix();
      manholeMatrices.push(dummy.matrix.clone());
    }
    const manholes = buildInstanced(manholeGeo, manholeMat, manholeMatrices, { receiveShadow: true });
    if (manholes) this.group.add(manholes);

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
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      studMatrices.push(dummy.matrix.clone());
    }
    const studs = buildInstanced(studGeo, studMat, studMatrices);
    if (studs) this.group.add(studs);

    const cityBase = new THREE.Mesh(
      new THREE.PlaneGeometry(290, 560),
      new THREE.MeshStandardMaterial({
        color: '#343846',
        roughness: 0.86,
        metalness: 0.04,
        polygonOffset: true,
        polygonOffsetFactor: 6,
        polygonOffsetUnits: 6,
      })
    );
    cityBase.rotation.x = -Math.PI / 2;
    cityBase.position.set(-155, -0.04, 0);
    cityBase.receiveShadow = true;
    this.group.add(cityBase);

    this.groundBody = new CANNON.Body({
      mass: 0,
      material: new CANNON.Material('asphalt'),
    });
    if (this.createPerimeterWalls) {
      this.groundBody.addShape(new CANNON.Plane());
      this.groundBody.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    } else {
      this.groundBody.addShape(new CANNON.Box(new CANNON.Vec3(185, 1.0, 280)));
      this.groundBody.position.set(-115, -1.0, 0);
    }
    this._addPhysicsBody(this.groundBody);
  }

  _buildCoastalTurnaroundBarrier(zPos, faceDir) {
    const barrier = new THREE.Group();
    barrier.position.set(0, 0, zPos);

    const concreteMat = new THREE.MeshStandardMaterial({
      color: '#ccc3b8',
      map: this.sidewalkTex.map,
      normalMap: this.sidewalkTex.normalMap,
      roughness: 0.8,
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
    this._addPhysicsBody(bBody);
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
    const rampMat = new THREE.MeshStandardMaterial({
      color: '#c8b9af',
      map: this.sidewalkTex.map,
      normalMap: this.sidewalkTex.normalMap,
      roughness: 0.84,
    });
    const adaMat = new THREE.MeshStandardMaterial({
      map: this.adaTactileTex,
      roughness: 0.78,
      metalness: 0.04,
    });

    const stripeGeo = new THREE.BoxGeometry(0.64, 0.014, 3.8);
    const poleMat = new THREE.MeshStandardMaterial({ color: '#2b323b', roughness: 0.35, metalness: 0.82 });
    const housingMat = new THREE.MeshStandardMaterial({ color: '#1b2028', roughness: 0.45, metalness: 0.7 });

    const sideStreetHalfW = WORLD.sideStreetHalfWidth || 5.75;
    const stripeMatrices = [];
    const rampMatrices = [];
    const adaMatrices = [];
    const postMatrices = [];
    const mastArmMatrices = [];
    const headBoxMatrices = [];
    const pedBoxMatrices = [];
    const visorMatrices = [];

    const rampGeo = new THREE.BoxGeometry(1.1, 0.14, 4.2);
    const adaGeo = new THREE.BoxGeometry(0.95, 0.018, 3.8);
    const postGeo = new THREE.CylinderGeometry(0.075, 0.095, 5.1, 10);
    const mastArmGeo = new THREE.BoxGeometry(3.6, 0.12, 0.12);
    const headBoxGeo = new THREE.BoxGeometry(0.36, 1.06, 0.32);
    const pedBoxGeo = new THREE.BoxGeometry(0.38, 0.44, 0.42);
    const lensGeo = new THREE.CircleGeometry(0.11, 12);
    const visorGeo = new THREE.CylinderGeometry(0.12, 0.12, 0.14, 10, 1, true, 0, Math.PI);

    const dummy = new THREE.Object3D();

    for (const cw of WORLD.crosswalks) {
      const count = 13;
      const spacing = (WORLD.roadWidth - 2.4) / (count - 1);
      for (let i = 0; i < count; i++) {
        dummy.position.set(-WORLD.roadHalfWidth + 1.2 + i * spacing, 0.011, cw.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        stripeMatrices.push(dummy.matrix.clone());
      }

      for (const side of [-1, 1]) {
        // Clear west z = ±56 side-street roadway mouths so vehicles/peds have flush y = 0.0m openings
        const inWestSideMouth =
          side === -1 && WORLD.sideStreetsZ.some((sz) => Math.abs(cw.z - sz) < sideStreetHalfW);

        if (!inWestSideMouth) {
          dummy.position.set(side * (WORLD.roadHalfWidth + 0.3), 0.068, cw.z);
          dummy.rotation.set(0, 0, side * 0.13);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          rampMatrices.push(dummy.matrix.clone());

          dummy.position.set(side * (WORLD.roadHalfWidth + 1.2), CURB_H + 0.008, cw.z);
          dummy.rotation.set(0, 0, 0);
          dummy.updateMatrix();
          adaMatrices.push(dummy.matrix.clone());
        }

        const px = side * (WORLD.roadHalfWidth + 0.85);
        const pz = cw.z + (side > 0 ? 3.2 : -3.2);
        const sigInWestMouth =
          side === -1 && WORLD.sideStreetsZ.some((sz) => Math.abs(pz - sz) < sideStreetHalfW + 0.6);

        if (sigInWestMouth) continue;

        dummy.position.set(px, CURB_H + 2.55, pz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        postMatrices.push(dummy.matrix.clone());

        dummy.position.set(px - side * 1.7, CURB_H + 4.95, pz);
        dummy.updateMatrix();
        mastArmMatrices.push(dummy.matrix.clone());

        const headX = px - side * 3.1;
        const headY = CURB_H + 4.35;
        dummy.position.set(headX, headY, pz);
        dummy.updateMatrix();
        headBoxMatrices.push(dummy.matrix.clone());

        const redMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.25, 0.05, 0.05) });
        const amberMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.25, 0.18, 0.04) });
        const greenMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.18, 1.4, 0.85) });
        const faceDir = side > 0 ? 1 : -1;

        const aspectEntries = [
          { dy: 0.32, mat: redMat },
          { dy: 0.0, mat: amberMat },
          { dy: -0.32, mat: greenMat },
        ];
        for (const asp of aspectEntries) {
          for (const zDir of [-1, 1]) {
            const lens = new THREE.Mesh(lensGeo, asp.mat);
            lens.position.set(headX, headY + asp.dy, pz + zDir * 0.165);
            if (zDir < 0) lens.rotation.y = Math.PI;
            this.group.add(lens);

            dummy.position.set(headX, headY + asp.dy + 0.03, pz + zDir * 0.21);
            dummy.rotation.set(Math.PI / 2, 0, zDir > 0 ? 0 : Math.PI);
            dummy.scale.set(1, 1, 1);
            dummy.updateMatrix();
            visorMatrices.push(dummy.matrix.clone());
          }
        }

        this.trafficSignals.push({ redMat, amberMat, greenMat });

        dummy.position.set(px - side * 0.22, CURB_H + 2.55, pz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        pedBoxMatrices.push(dummy.matrix.clone());

        const cd = createCrosswalkCountdownTexture(10, true);
        this._disposables.push(cd.tex);
        const cdMat = new THREE.MeshBasicMaterial({ map: cd.tex });
        const cdFace = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.38), cdMat);
        cdFace.position.set(px - side * (0.22 + 0.2 * faceDir), CURB_H + 2.55, pz);
        cdFace.rotation.y = side > 0 ? -Math.PI / 2 : Math.PI / 2;
        this.group.add(cdFace);
        this.countdownDisplays.push(cd);

        this.obstacles.push({ x: px, z: pz, radius: 0.45 });
        const sigBody = new CANNON.Body({ mass: 0 });
        sigBody.addShape(new CANNON.Cylinder(0.16, 0.18, 5.1, 8));
        sigBody.position.set(px, CURB_H + 2.55, pz);
        this._addPhysicsBody(sigBody);
      }
    }

    const batchedCrosswalkMeshes = [
      buildInstanced(stripeGeo, stripeMat, stripeMatrices, { receiveShadow: true }),
      buildInstanced(rampGeo, rampMat, rampMatrices, { receiveShadow: true }),
      buildInstanced(adaGeo, adaMat, adaMatrices, { receiveShadow: true }),
      buildInstanced(postGeo, poleMat, postMatrices, { castShadow: true }),
      buildInstanced(mastArmGeo, poleMat, mastArmMatrices, { castShadow: true }),
      buildInstanced(headBoxGeo, housingMat, headBoxMatrices, { castShadow: true }),
      buildInstanced(pedBoxGeo, housingMat, pedBoxMatrices, { castShadow: true }),
      buildInstanced(visorGeo, housingMat, visorMatrices),
    ];
    for (const m of batchedCrosswalkMeshes) {
      if (m) this.group.add(m);
    }
  }

  _buildArtDecoHotels() {
    const hotelDefs = [
      { name: 'DELANO', sub: 'MIAMI BEACH', z: -102, w: 24, h: 24, d: 22, body: '#f7eee8', trim: '#e6ddd4', neon: '#ff49b0', accent: '#3cf2ff', style: 'tower' },
      { name: 'CARLYLE', sub: 'HOTEL & BAR', z: -76, w: 22, h: 17, d: 21, body: '#f4dcc8', trim: '#e6d3c2', neon: '#3cf2ff', accent: '#ffba52', style: 'streamline' },
      { name: 'COLONY', sub: 'OCEAN DRIVE', z: -36, w: 24, h: 18, d: 22, body: '#cdebe6', trim: '#dbe6e4', neon: '#ff52b8', accent: '#54f0ff', style: 'stepped' },
      { name: 'PALOMA', sub: 'OCEAN RESORT', z: -16, w: 15, h: 22, d: 22, body: '#f9d4dc', trim: '#efe3e6', neon: '#ff9642', accent: '#3cf2ff', style: 'tower' },
      { name: 'BREAKWATER', sub: 'CLUB & LOUNGE', z: 14, w: 20, h: 19, d: 22, body: '#f2e8f5', trim: '#e8e2ec', neon: '#36f5ff', accent: '#ff47be', style: 'streamline' },
      { name: 'STARLIGHT', sub: 'CAFE & HOTEL', z: 36, w: 21, h: 15, d: 22, body: '#f7e4b8', trim: '#ede2cb', neon: '#ff4eb8', accent: '#ffe16b', style: 'stepped' },
      { name: 'VERANDA', sub: 'BEACH RESORT', z: 76, w: 22, h: 20, d: 22, body: '#d8e6f7', trim: '#dde5ef', neon: '#ff60a0', accent: '#48f2ff', style: 'tower' },
      { name: 'CLUB VICE', sub: 'HOTEL & SUITES', z: 102, w: 24, h: 23, d: 22, body: '#f5ccd9', trim: '#ece0e5', neon: '#ff2f92', accent: '#36f5ff', style: 'streamline' },
    ];

    const awningColors = ['#d94a7b', '#229c91', '#d87e34', '#2e9bc4', '#8e4fc4'];
    const glowTints = ['#ffcca0', '#ffc498', '#ffd2b0', '#ffbcc8', '#ffd8a8'];
    const rand = mulberry32(2026);

    const sillMatrices = [];
    const headerMatrices = [];
    const jambMatrices = [];
    const eyebrowMatrices = [];
    const mullionMatrices = [];
    const balusterMatrices = [];
    const railMatrices = [];
    const pierMatrices = [];
    const pierFluteMatrices = [];
    const pierPlinthMatrices = [];
    const spandrelMatrices = [];
    const balconySlabMatrices = [];
    const acMatrices = [];
    const bistroBulbMatrices = [];
    const tieRodMatrices = [];
    const bladeStrutMatrices = [];

    const sillGeo = new THREE.BoxGeometry(0.32, 0.14, 2.38);
    const headerGeo = new THREE.BoxGeometry(0.28, 0.16, 2.38);
    const jambGeo = new THREE.BoxGeometry(0.26, 2.45, 0.14);
    const eyebrowGeo = new THREE.BoxGeometry(0.72, 0.12, 2.68);
    const mullionGeo = new THREE.BoxGeometry(0.08, 2.45, 0.08);
    const balusterGeo = new THREE.BoxGeometry(0.045, 0.92, 0.045);
    const railGeo = new THREE.BoxGeometry(0.08, 0.06, 2.7);
    const pierGeo = new THREE.BoxGeometry(0.58, 1.0, 0.68);
    const pierFluteGeo = new THREE.BoxGeometry(0.14, 1.0, 0.1);
    const pierPlinthGeo = new THREE.BoxGeometry(0.76, 0.68, 0.86);
    const spandrelGeo = new THREE.BoxGeometry(0.54, 1.1, 1.0);
    const balconySlabGeo = new THREE.BoxGeometry(1.45, 0.2, 2.7);
    const acGeo = new THREE.BoxGeometry(1.8, 0.95, 1.5);
    const bistroBulbGeo = new THREE.SphereGeometry(0.065, 6, 6);
    const tieRodGeo = new THREE.CylinderGeometry(0.03, 0.03, 1.9, 6);
    const bladeStrutGeo = new THREE.BoxGeometry(1.25, 0.16, 0.18);

    const sillMat = new THREE.MeshStandardMaterial({
      color: '#ece2d8',
      map: this.procStuccoTex.map,
      normalMap: this.procStuccoTex.normalMap,
      roughness: 0.74,
    });
    const plinthMat = new THREE.MeshStandardMaterial({
      color: '#c4b9ad',
      map: this.coralStoneTex.map,
      roughnessMap: this.coralStoneTex.roughnessMap,
      normalMap: this.coralStoneTex.normalMap,
      roughness: 0.82,
    });
    const brassMat = new THREE.MeshStandardMaterial({ color: '#c49d4a', roughness: 0.28, metalness: 0.85 });
    const metalMat = new THREE.MeshStandardMaterial({ color: '#242b34', roughness: 0.35, metalness: 0.82 });
    const acMat = new THREE.MeshStandardMaterial({ color: '#9aa2ad', roughness: 0.62, metalness: 0.45 });
    const wireMat = new THREE.MeshBasicMaterial({ color: '#1b1d22' });
    const bistroBulbMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.22, 0.68) });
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
      this._pbrBundles.push(windowTex);

      const bodyMat = new THREE.MeshStandardMaterial({
        color: cfg.body,
        map: this.stuccoTex.map,
        roughnessMap: this.stuccoTex.roughnessMap,
        normalMap: this.stuccoTex.normalMap,
        normalScale: new THREE.Vector2(1.1, 1.1),
        roughness: 0.9,
        metalness: 0.03,
      });

      const backWallMat = new THREE.MeshStandardMaterial({
        color: cfg.body,
        map: this.brickTex.map,
        roughnessMap: this.brickTex.roughnessMap,
        normalMap: this.brickTex.normalMap,
        roughness: 0.88,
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
      glassMat.userData.isWindowFacade = true;
      glassMat.userData.dayEmissive = 0.25;
      glassMat.userData.nightEmissive = 0.95;

      const trimMat = new THREE.MeshStandardMaterial({
        color: cfg.trim,
        map: this.procStuccoTex.map,
        normalMap: this.procStuccoTex.normalMap,
        normalScale: new THREE.Vector2(0.6, 0.6),
        roughness: 0.68,
        metalness: 0.08,
      });

      const coreDepth = cfg.d - 0.56;
      const coreMesh = new THREE.Mesh(
        new THREE.BoxGeometry(coreDepth, cfg.h, cfg.w),
        [glassMat, backWallMat, bodyMat, bodyMat, bodyMat, bodyMat]
      );
      coreMesh.position.set(-0.28, cfg.h * 0.5, 0);
      coreMesh.castShadow = true;
      coreMesh.receiveShadow = true;
      building.add(coreMesh);
      this.cameraOccluders.push(coreMesh);

      const podiumPlinth = new THREE.Mesh(
        new THREE.BoxGeometry(cfg.d + 0.35, 0.75, cfg.w + 0.45),
        plinthMat
      );
      podiumPlinth.position.set(-0.1, 0.375, 0);
      podiumPlinth.receiveShadow = true;
      podiumPlinth.castShadow = true;
      building.add(podiumPlinth);

      const frontX = cfg.d * 0.5 - 0.28;
      const bays = Math.max(3, Math.floor((cfg.w - 1.6) / 3.2));
      const bayWidth = (cfg.w - 1.2) / bays;
      const floors = Math.max(3, Math.floor((cfg.h - 4.4) / 3.8));
      const floorH = (cfg.h - 4.4) / floors;

      for (let b = 0; b <= bays; b++) {
        const bz = -cfg.w * 0.5 + 0.6 + b * bayWidth;
        const pierWorldX = centerX + frontX + 0.24;
        const pierWorldZ = cfg.z + bz;

        dummy.position.set(pierWorldX, cfg.h * 0.5, pierWorldZ);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, cfg.h, 1);
        dummy.updateMatrix();
        pierMatrices.push(dummy.matrix.clone());

        for (const fOff of [-0.18, 0.18]) {
          dummy.position.set(pierWorldX + 0.29, cfg.h * 0.5, pierWorldZ + fOff);
          dummy.scale.set(1, cfg.h - 1.2, 1);
          dummy.updateMatrix();
          pierFluteMatrices.push(dummy.matrix.clone());
        }

        dummy.position.set(pierWorldX, 0.34, pierWorldZ);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        pierPlinthMatrices.push(dummy.matrix.clone());

        this._registerBoxCollider(pierWorldX, pierWorldZ, 0.42, 0.45);
        const colBody = new CANNON.Body({ mass: 0 });
        colBody.addShape(new CANNON.Box(new CANNON.Vec3(0.4, cfg.h * 0.5, 0.44)));
        colBody.position.set(pierWorldX, cfg.h * 0.5, pierWorldZ);
        this._addPhysicsBody(colBody);
      }

      for (let f = 0; f < floors; f++) {
        const fy = 4.4 + f * floorH;
        dummy.position.set(centerX + frontX + 0.24, fy, cfg.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 0.95, cfg.w);
        dummy.updateMatrix();
        spandrelMatrices.push(dummy.matrix.clone());

        for (let b = 0; b < bays; b++) {
          const bz = -cfg.w * 0.5 + 0.6 + (b + 0.5) * bayWidth;
          const bayScaleZ = bayWidth / 2.6;

          dummy.position.set(centerX + frontX + 0.3, fy + 0.52, cfg.z + bz);
          dummy.scale.set(1, 1, bayScaleZ);
          dummy.updateMatrix();
          sillMatrices.push(dummy.matrix.clone());

          dummy.position.set(centerX + frontX + 0.28, fy + floorH - 0.54, cfg.z + bz);
          dummy.scale.set(1, 1, bayScaleZ);
          dummy.updateMatrix();
          headerMatrices.push(dummy.matrix.clone());

          dummy.position.set(centerX + frontX + 0.44, fy + floorH - 0.42, cfg.z + bz);
          dummy.scale.set(1, 1, bayScaleZ);
          dummy.updateMatrix();
          eyebrowMatrices.push(dummy.matrix.clone());

          for (const jSide of [-1, 1]) {
            dummy.position.set(centerX + frontX + 0.24, fy + floorH * 0.5, cfg.z + bz + jSide * (bayWidth * 0.42));
            dummy.scale.set(1, (floorH - 1.05) / 2.45, 1);
            dummy.updateMatrix();
            jambMatrices.push(dummy.matrix.clone());
          }

          dummy.position.set(centerX + frontX + 0.08, fy + floorH * 0.5, cfg.z + bz);
          dummy.scale.set(1, (floorH - 1.1) / 2.45, 1);
          dummy.updateMatrix();
          mullionMatrices.push(dummy.matrix.clone());

          if (f >= 1 && (b + f + idx) % 2 === 0) {
            const balX = centerX + frontX + 0.74;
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

      const shopBack = new THREE.Mesh(
        new THREE.BoxGeometry(0.18, 3.1, cfg.w * 0.76),
        new THREE.MeshStandardMaterial({
          color: '#2b201a',
          emissive: glowTints[idx % glowTints.length],
          emissiveIntensity: 0.48,
          roughness: 0.75,
        })
      );
      shopBack.position.set(cfg.d * 0.5 - 0.55, 1.95, 0);
      building.add(shopBack);

      const lobbyGlass = new THREE.Mesh(
        new THREE.BoxGeometry(0.08, 3.2, cfg.w * 0.78),
        new THREE.MeshPhysicalMaterial({
          color: '#242a34',
          map: windowTex.map,
          emissiveMap: windowTex.emissiveMap,
          emissive: new THREE.Color(glowTints[idx % glowTints.length]),
          emissiveIntensity: 0.28,
          roughness: 0.08,
          metalness: 0.2,
          transparent: true,
          opacity: 0.72,
          clearcoat: 0.95,
          envMapIntensity: 1.35,
        })
      );
      lobbyGlass.position.set(cfg.d * 0.5 - 0.02, 1.95, 0);
      building.add(lobbyGlass);

      const brassKickplate = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.38, cfg.w * 0.8), brassMat);
      brassKickplate.position.set(cfg.d * 0.5 + 0.02, 0.85, 0);
      building.add(brassKickplate);

      const portalFrame = new THREE.Mesh(new THREE.BoxGeometry(0.46, 3.7, 3.8), plinthMat);
      portalFrame.position.set(cfg.d * 0.5 + 0.04, 2.0, 0);
      building.add(portalFrame);

      const canopy = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.36, cfg.w * 0.84), bodyMat);
      canopy.position.set(cfg.d * 0.5 + 1.2, 4.18, 0);
      canopy.castShadow = true;
      canopy.receiveShadow = true;
      building.add(canopy);

      const awningDepth = 2.05;
      const awningLen = cfg.w * 0.68;
      const awningGeo = new THREE.PlaneGeometry(awningDepth, awningLen, 8, 12);
      awningGeo.rotateX(-Math.PI / 2);
      const awningMat = new THREE.MeshStandardMaterial({
        color: awningColors[idx % awningColors.length],
        roughness: 0.78,
        side: THREE.DoubleSide,
      });
      this.foley.attachWindShader(awningMat, {
        mode: 'awning',
        swayAmp: 0.11,
        freq: 2.55,
        heightStart: -0.95,
        heightEnd: 0.98,
      });
      const clothAwning = new THREE.Mesh(awningGeo, awningMat);
      clothAwning.position.set(cfg.d * 0.5 + awningDepth * 0.5 - 0.05, 3.68, 0);
      clothAwning.rotation.z = -0.18;
      clothAwning.castShadow = true;
      building.add(clothAwning);

      this._rainAwnings.push({
        minX: WORLD.hotelFrontX - 0.5,
        maxX: WORLD.hotelFrontX + 2.75,
        minZ: cfg.z - cfg.w * 0.42,
        maxZ: cfg.z + cfg.w * 0.42,
        minY: 0.0,
        maxY: 4.35,
      });
      this._rainRoofs.push({
        minX: centerX - cfg.d * 0.5,
        maxX: WORLD.hotelFrontX + 2.75,
        minZ: cfg.z - cfg.w * 0.5,
        maxZ: cfg.z + cfg.w * 0.5,
        minY: 0.0,
        maxY: cfg.h + 3.4,
      });
      this._rainInteriorZones.push({
        minX: centerX - cfg.d * 0.5,
        maxX: WORLD.hotelFrontX,
        minZ: cfg.z - cfg.w * 0.5,
        maxZ: cfg.z + cfg.w * 0.5,
        minY: 0.0,
        maxY: cfg.h,
      });

      const wallMountBar = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, awningLen + 0.16), metalMat);
      wallMountBar.position.set(cfg.d * 0.5 + 0.02, 3.86, 0);
      building.add(wallMountBar);

      for (const sz of [-awningLen * 0.44, awningLen * 0.44]) {
        dummy.position.set(centerX + cfg.d * 0.5 + 0.85, 3.85, cfg.z + sz);
        dummy.rotation.set(0, 0, Math.PI / 2 - 0.25);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        tieRodMatrices.push(dummy.matrix.clone());
      }

      const strCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(cfg.d * 0.5 + 2.45, 3.92, -cfg.w * 0.4),
        new THREE.Vector3(cfg.d * 0.5 + 2.45, 3.56, -cfg.w * 0.14),
        new THREE.Vector3(cfg.d * 0.5 + 2.45, 3.68, 0),
        new THREE.Vector3(cfg.d * 0.5 + 2.45, 3.56, cfg.w * 0.14),
        new THREE.Vector3(cfg.d * 0.5 + 2.45, 3.92, cfg.w * 0.4),
      ]);
      const strWire = new THREE.Mesh(new THREE.TubeGeometry(strCurve, 18, 0.014, 4, false), wireMat);
      building.add(strWire);
      for (let b = 1; b < 11; b++) {
        const pt = strCurve.getPointAt(b / 11);
        dummy.position.set(centerX + pt.x, pt.y - 0.06, cfg.z + pt.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        bistroBulbMatrices.push(dummy.matrix.clone());
      }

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

      const canopyNeon = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, cfg.w * 0.84 + 0.1), crownNeonMat);
      canopyNeon.position.set(cfg.d * 0.5 + 2.72, 4.18, 0);
      building.add(canopyNeon);

      if (cfg.style === 'tower' || cfg.style === 'streamline') {
        const pilaster = new THREE.Mesh(new THREE.BoxGeometry(0.95, cfg.h + 4.4, 1.35), pierStuccoMat);
        pilaster.position.set(cfg.d * 0.5 + 0.15, (cfg.h + 4.4) * 0.5, 0);
        pilaster.castShadow = true;
        building.add(pilaster);

        const pilasterTube = new THREE.Mesh(new THREE.BoxGeometry(0.12, cfg.h + 4.6, 0.16), roofNeonMat);
        pilasterTube.position.set(cfg.d * 0.5 + 0.65, (cfg.h + 4.6) * 0.5, 0);
        building.add(pilasterTube);
      }

      const hSignTex = createNeonSignTexture(cfg.name, {
        subtext: cfg.sub,
        color: cfg.neon,
        accentColor: cfg.accent,
      });
      this._disposables.push(hSignTex);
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

      const vSignTex = createNeonSignTexture(cfg.name, {
        color: cfg.accent,
        accentColor: cfg.neon,
        vertical: true,
      });
      this._disposables.push(vSignTex);
      const vSignMat = new THREE.MeshBasicMaterial({
        map: vSignTex,
        color: new THREE.Color(1.08, 1.08, 1.08),
      });
      const vSideMat = new THREE.MeshStandardMaterial({ color: '#181122', roughness: 0.55, metalness: 0.6 });
      const bladeGeo = new THREE.BoxGeometry(1.7, 7.6, 0.28);
      const blade = new THREE.Mesh(bladeGeo, [vSideMat, vSideMat, vSideMat, vSideMat, vSignMat, vSignMat]);
      blade.position.set(cfg.d * 0.5 + 1.35, 9.2, cfg.w * 0.34);
      blade.castShadow = true;
      building.add(blade);

      for (const bracketY of [6.4, 11.8]) {
        dummy.position.set(centerX + cfg.d * 0.5 + 0.55, bracketY, cfg.z + cfg.w * 0.34);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        bladeStrutMatrices.push(dummy.matrix.clone());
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

        dummy.position.set(
          centerX - 3.5 - a * 3.5,
          cfg.h,
          cfg.z + (a === 0 ? 1 : -1) * cfg.w * 0.25
        );
        dummy.updateMatrix();
        this._hvacTransforms.push(dummy.matrix.clone());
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
      this._addPhysicsBody(hBody);

      this._registerBoxCollider(centerX, cfg.z, cfg.d * 0.5, cfg.w * 0.5);
    });

    this._proceduralHvacMesh = buildInstanced(acGeo, acMat, acMatrices, { castShadow: true });
    if (this._proceduralHvacMesh) this.group.add(this._proceduralHvacMesh);

    const archLayers = [
      buildInstanced(pierGeo, pierStuccoMat, pierMatrices, { castShadow: true, receiveShadow: true }),
      buildInstanced(pierFluteGeo, sillMat, pierFluteMatrices, { castShadow: false }),
      buildInstanced(pierPlinthGeo, plinthMat, pierPlinthMatrices, { castShadow: true, receiveShadow: true }),
      buildInstanced(spandrelGeo, pierStuccoMat, spandrelMatrices, { castShadow: true, receiveShadow: true }),
      buildInstanced(sillGeo, sillMat, sillMatrices, { castShadow: true, receiveShadow: true }),
      buildInstanced(headerGeo, sillMat, headerMatrices, { castShadow: true, receiveShadow: true }),
      buildInstanced(jambGeo, sillMat, jambMatrices, { castShadow: false }),
      buildInstanced(eyebrowGeo, sillMat, eyebrowMatrices, { castShadow: true }),
      buildInstanced(mullionGeo, metalMat, mullionMatrices, { castShadow: false }),
      buildInstanced(balconySlabGeo, sillMat, balconySlabMatrices, { castShadow: true, receiveShadow: true }),
      buildInstanced(railGeo, metalMat, railMatrices, { castShadow: true }),
      buildInstanced(balusterGeo, metalMat, balusterMatrices, { castShadow: false }),
      buildInstanced(bistroBulbGeo, bistroBulbMat, bistroBulbMatrices),
      buildInstanced(tieRodGeo, metalMat, tieRodMatrices),
      buildInstanced(bladeStrutGeo, metalMat, bladeStrutMatrices),
    ];
    for (const m of archLayers) {
      if (m) this.group.add(m);
    }
  }

  _buildBackgroundSkyline() {
    const rand = mulberry32(777);
    const winTex = createFacadeWindowTextures({ cols: 8, rows: 14, frameColor: '#3a344c', seed: 99 });
    const lobbyTex = createFacadeWindowTextures({ cols: 6, rows: 2, frameColor: '#252131', seed: 109 });
    this._pbrBundles.push(winTex, lobbyTex);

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
    skylineMat.userData.isWindowFacade = true;
    skylineMat.userData.dayEmissive = 0.22;
    skylineMat.userData.nightEmissive = 0.9;

    const glassTowerAltMat = new THREE.MeshPhysicalMaterial({
      map: this.glassFacadeTex.map,
      roughnessMap: this.glassFacadeTex.roughnessMap,
      normalMap: this.glassFacadeTex.normalMap,
      emissiveMap: winTex.emissiveMap,
      emissive: new THREE.Color('#ffd6b0'),
      emissiveIntensity: 0.32,
      roughness: 0.9,
      metalness: 0.28,
      clearcoat: 0.85,
      envMapIntensity: 1.35,
    });
    glassTowerAltMat.userData.isWindowFacade = true;
    glassTowerAltMat.userData.dayEmissive = 0.2;
    glassTowerAltMat.userData.nightEmissive = 0.85;

    const storefrontGlassMat = new THREE.MeshPhysicalMaterial({
      map: lobbyTex.map,
      emissiveMap: lobbyTex.emissiveMap,
      emissive: new THREE.Color('#ffdaaa'),
      emissiveIntensity: 0.56,
      roughness: 0.12,
      metalness: 0.2,
      clearcoat: 0.9,
      envMapIntensity: 1.3,
    });
    storefrontGlassMat.userData.isWindowFacade = true;
    storefrontGlassMat.userData.dayEmissive = 0.28;
    storefrontGlassMat.userData.nightEmissive = 0.95;

    const podiumMat = new THREE.MeshStandardMaterial({
      color: '#bfb7ad',
      map: this.coralStoneTex.map,
      normalMap: this.coralStoneTex.normalMap,
      roughness: 0.82,
    });
    const mullionMat = new THREE.MeshStandardMaterial({ color: '#212731', roughness: 0.35, metalness: 0.82 });
    const interiorDepthMat = new THREE.MeshStandardMaterial({
      color: '#2c1e16',
      emissive: '#ffb870',
      emissiveIntensity: 0.35,
      roughness: 0.7,
    });
    const bandMatCyan = new THREE.MeshBasicMaterial({ color: new THREE.Color('#3cf2ff').multiplyScalar(1.15) });
    const bandMatPink = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff4eb8').multiplyScalar(1.15) });

    for (let i = 0; i < 12; i++) {
      const h = 36 + rand() * 48;
      const w = 14 + rand() * 8;
      const d = 12 + rand() * 6;
      const z = -125 + i * 22 + (rand() - 0.5) * 4;
      if ((z > -54 && z < -18) || (z > 16 && z < 52)) continue;
      if (WORLD.sideStreetsZ.some((sz) => Math.abs(sz - z) < 12)) continue;

      const x = -54 - rand() * 6;
      const grp = new THREE.Group();
      grp.position.set(x, 0, z);

      const shaft = new THREE.Mesh(
        new THREE.BoxGeometry(d, h - 5.4, w),
        i % 3 === 0 ? glassTowerAltMat : skylineMat
      );
      shaft.position.y = 5.4 + (h - 5.4) * 0.5;
      shaft.castShadow = true;
      grp.add(shaft);

      const plinth = new THREE.Mesh(new THREE.BoxGeometry(d + 1.4, 0.55, w + 1.4), podiumMat);
      plinth.position.y = 0.275;
      plinth.receiveShadow = true;
      grp.add(plinth);

      const cornice = new THREE.Mesh(new THREE.BoxGeometry(d + 1.5, 0.65, w + 1.5), podiumMat);
      cornice.position.y = 5.15;
      cornice.castShadow = true;
      grp.add(cornice);

      const innerBack = new THREE.Mesh(new THREE.BoxGeometry(d - 1.6, 4.3, w - 1.6), interiorDepthMat);
      innerBack.position.y = 2.7;
      grp.add(innerBack);

      const storeGlass = new THREE.Mesh(new THREE.BoxGeometry(d - 0.7, 4.2, w - 0.7), storefrontGlassMat);
      storeGlass.position.y = 2.65;
      grp.add(storeGlass);

      for (const cx of [-1, 1]) {
        for (const cz of [-1, 1]) {
          const cornerPier = new THREE.Mesh(new THREE.BoxGeometry(1.15, 4.85, 1.15), podiumMat);
          cornerPier.position.set(cx * (d * 0.5 + 0.08), 2.55, cz * (w * 0.5 + 0.08));
          cornerPier.castShadow = true;
          grp.add(cornerPier);
        }
      }
      for (const mz of [-w * 0.22, w * 0.22]) {
        for (const sx of [-1, 1]) {
          const pier = new THREE.Mesh(new THREE.BoxGeometry(0.45, 4.6, 0.52), podiumMat);
          pier.position.set(sx * (d * 0.5 - 0.15), 2.6, mz);
          grp.add(pier);

          const mul = new THREE.Mesh(new THREE.BoxGeometry(0.18, 4.4, 0.2), mullionMat);
          mul.position.set(sx * (d * 0.5 - 0.28), 2.6, mz);
          grp.add(mul);
        }
      }

      const canopy = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.22, w * 0.76), mullionMat);
      canopy.position.set(d * 0.5 + 0.55, 3.85, 0);
      canopy.castShadow = true;
      grp.add(canopy);

      this.group.add(grp);
      this.cameraOccluders.push(shaft, storeGlass);

      this._registerBoxCollider(x, z, d * 0.5 + 0.7, w * 0.5 + 0.7);

      const bBody = new CANNON.Body({ mass: 0 });
      bBody.addShape(new CANNON.Box(new CANNON.Vec3(d * 0.5 + 0.7, h * 0.5, w * 0.5 + 0.7)));
      bBody.position.set(x, h * 0.5, z);
      this._addPhysicsBody(bBody);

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
    const parkWidth = WORLD.parkOuterX - WORLD.parkInnerX + 0.6;
    const grassMat = new THREE.MeshStandardMaterial({
      map: this.grassTex.map,
      roughnessMap: this.grassTex.roughnessMap,
      normalMap: this.grassTex.normalMap,
      color: '#4e7e46',
      roughness: 0.92,
      metalness: 0.0,
    });
    const lawn = new THREE.Mesh(new THREE.BoxGeometry(parkWidth, CURB_H - 0.02, WORLD.size), grassMat);
    lawn.position.set((WORLD.parkInnerX + WORLD.parkOuterX) * 0.5 + 0.3, (CURB_H - 0.02) * 0.5, 0);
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

    const seawallMat = new THREE.MeshStandardMaterial({
      color: '#c2b9ad',
      map: this.coralStoneTex.map,
      roughnessMap: this.coralStoneTex.roughnessMap,
      normalMap: this.coralStoneTex.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughness: 0.86,
    });
    const seawall = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.72, WORLD.size), seawallMat);
    seawall.position.set(WORLD.boardwalkOuterX - 0.05, 0.05, 0);
    seawall.receiveShadow = true;
    this.group.add(seawall);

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

      const rBody = new CANNON.Body({ mass: 0 });
      rBody.addShape(new CANNON.Box(new CANNON.Vec3(0.28, 0.9, len * 0.5)));
      rBody.position.set(railX, WORLD.boardwalkY + 0.54, midZ);
      this._addPhysicsBody(rBody);

      this._registerBoxCollider(railX, midZ, 0.34, len * 0.5);
    }

    const posts = buildInstanced(postGeo, railMat, postMatrices, { castShadow: true });
    if (posts) this.group.add(posts);

    const stepRampGeo = new THREE.BoxGeometry(1.6, 0.14, 5.0);
    const stepRampMatrices = [];
    for (const cz of sortedCrosswalks) {
      dummy.position.set(WORLD.boardwalkOuterX + 0.65, WORLD.boardwalkY * 0.72, cz);
      dummy.rotation.set(0, 0, -0.14);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      stepRampMatrices.push(dummy.matrix.clone());
    }
    const stepRamps = buildInstanced(stepRampGeo, bwMat, stepRampMatrices, { receiveShadow: true });
    if (stepRamps) this.group.add(stepRamps);

    const kioskDefs = [
      { title: 'SURF SHACK', sub: 'RENTALS & COLD DRINKS', wall: '#f2dccb', accent: '#ff4eb8', neon: '#3cf2ff', z: -72 },
      { title: 'MIAMI JUICE', sub: 'FRESH TROPICAL BAR', wall: '#cfece4', accent: '#22b8cf', neon: '#ff922b', z: 4 },
      { title: 'SUNSET CAFE', sub: 'ESPRESSO & GELATO', wall: '#f5e4be', accent: '#ff922b', neon: '#ff4eb8', z: 72 },
    ];
    const kioskPlinthMat = new THREE.MeshStandardMaterial({
      color: '#bfb7ad',
      map: this.coralStoneTex.map,
      normalMap: this.coralStoneTex.normalMap,
      roughness: 0.84,
    });
    const kioskWoodMat = new THREE.MeshStandardMaterial({
      map: this.boardwalkTex.map,
      roughnessMap: this.boardwalkTex.roughnessMap,
      normalMap: this.boardwalkTex.normalMap,
      color: '#c99c72',
      roughness: 0.72,
    });
    const kioskMetalMat = new THREE.MeshStandardMaterial({ color: '#242b33', roughness: 0.35, metalness: 0.8 });

    kioskDefs.forEach((kd) => {
      const kx = WORLD.boardwalkInnerX - 1.6;
      if (this._isNearInteriorZone(kx, kd.z)) return;

      const kiosk = new THREE.Group();
      kiosk.position.set(kx, CURB_H, kd.z);

      const proceduralVisual = new THREE.Group();

      const plinth = new THREE.Mesh(new THREE.BoxGeometry(3.1, 0.24, 4.9), kioskPlinthMat);
      plinth.position.y = 0.12;
      plinth.receiveShadow = true;
      proceduralVisual.add(plinth);

      const stuccoWallMat = new THREE.MeshStandardMaterial({
        color: kd.wall,
        map: this.stuccoTex.map,
        roughnessMap: this.stuccoTex.roughnessMap,
        normalMap: this.stuccoTex.normalMap,
        roughness: 0.84,
      });

      const wainscot = new THREE.Mesh(new THREE.BoxGeometry(2.7, 1.05, 4.5), kioskWoodMat);
      wainscot.position.y = 0.76;
      wainscot.castShadow = true;
      wainscot.receiveShadow = true;
      proceduralVisual.add(wainscot);

      const upperShell = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.8, 4.4), stuccoWallMat);
      upperShell.position.y = 2.18;
      upperShell.castShadow = true;
      upperShell.receiveShadow = true;
      proceduralVisual.add(upperShell);

      for (const px of [-1.3, 1.3]) {
        for (const pz of [-2.2, 2.2]) {
          const pilaster = new THREE.Mesh(new THREE.BoxGeometry(0.24, 2.95, 0.24), kioskPlinthMat);
          pilaster.position.set(px, 1.7, pz);
          pilaster.castShadow = true;
          proceduralVisual.add(pilaster);
        }
      }

      const recessBay = new THREE.Mesh(
        new THREE.BoxGeometry(0.18, 1.15, 3.3),
        new THREE.MeshStandardMaterial({ color: '#1b1d26', emissive: '#ffbe7a', emissiveIntensity: 0.32, roughness: 0.6 })
      );
      recessBay.position.set(1.26, 1.88, 0);
      proceduralVisual.add(recessBay);

      const counter = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.14, 3.6), kioskWoodMat);
      counter.position.set(1.42, 1.28, 0);
      counter.castShadow = true;
      proceduralVisual.add(counter);

      const cornice = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.28, 4.8), kioskPlinthMat);
      cornice.position.y = 3.16;
      cornice.castShadow = true;
      proceduralVisual.add(cornice);

      const awningGeo = new THREE.PlaneGeometry(1.75, 4.3, 6, 10);
      awningGeo.rotateX(-Math.PI / 2);
      const awningMat = new THREE.MeshStandardMaterial({
        color: kd.accent,
        roughness: 0.74,
        side: THREE.DoubleSide,
      });
      this.foley.attachWindShader(awningMat, {
        mode: 'awning',
        swayAmp: 0.08,
        freq: 2.3,
        heightStart: -0.85,
        heightEnd: 0.85,
      });
      const awning = new THREE.Mesh(awningGeo, awningMat);
      awning.position.set(2.02, 2.52, 0);
      awning.rotation.z = -0.24;
      awning.castShadow = true;
      proceduralVisual.add(awning);

      for (const sz of [-1.9, 1.9]) {
        const bracket = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.65, 6), kioskMetalMat);
        bracket.rotation.z = Math.PI / 2 - 0.25;
        bracket.position.set(1.9, 2.66, sz);
        proceduralVisual.add(bracket);
      }

      const signTex = createNeonSignTexture(kd.title, {
        subtext: kd.sub,
        color: kd.accent,
        accentColor: kd.neon,
      });
      this._disposables.push(signTex);
      const signBoard = new THREE.Mesh(
        new THREE.PlaneGeometry(3.4, 0.92),
        new THREE.MeshBasicMaterial({ map: signTex })
      );
      signBoard.position.set(1.52, 3.68, 0);
      signBoard.rotation.y = Math.PI / 2;
      proceduralVisual.add(signBoard);

      const neonStrip = new THREE.Mesh(
        new THREE.BoxGeometry(0.1, 0.1, 4.6),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(kd.neon).multiplyScalar(1.25) })
      );
      neonStrip.position.set(1.52, 3.16, 0);
      proceduralVisual.add(neonStrip);

      kiosk.add(proceduralVisual);
      this.group.add(kiosk);
      this._kioskSlots.push({ group: kiosk, proceduralVisual, targetSize: new THREE.Vector3(3.1, 3.6, 4.9) });

      this._rainRoofs.push({
        minX: kx - 1.55,
        maxX: kx + 2.9,
        minZ: kd.z - 2.45,
        maxZ: kd.z + 2.45,
        minY: CURB_H,
        maxY: CURB_H + 3.4,
      });
      this._rainAwnings.push({
        minX: kx + 1.1,
        maxX: kx + 3.0,
        minZ: kd.z - 2.2,
        maxZ: kd.z + 2.2,
        minY: CURB_H,
        maxY: CURB_H + 2.8,
      });

      this._registerBoxCollider(kx, kd.z, 1.5, 2.35);
      const kBody = new CANNON.Body({ mass: 0 });
      kBody.addShape(new CANNON.Box(new CANNON.Vec3(1.5, 1.6, 2.35)));
      kBody.position.set(kx, CURB_H + 1.6, kd.z);
      this._addPhysicsBody(kBody);
    });

    const benchWood = new THREE.MeshStandardMaterial({
      map: this.boardwalkTex.map,
      normalMap: this.boardwalkTex.normalMap,
      color: '#9c6e46',
      roughness: 0.72,
    });
    const benchMetal = new THREE.MeshStandardMaterial({ color: '#2b333d', roughness: 0.35, metalness: 0.8 });
    for (let z = -96; z <= 96; z += 24) {
      if (WORLD.crosswalks.some((cw) => Math.abs(cw.z - z) < 7)) continue;
      if (this._isNearInteriorZone(17.6, z)) continue;
      const bench = new THREE.Group();
      bench.position.set(17.6, CURB_H, z);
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
      this._proceduralBenchGroups.push(bench);

      dummy.position.set(17.6, CURB_H, z);
      dummy.rotation.set(0, -Math.PI / 2, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      this._benchTransforms.push(dummy.matrix.clone());

      this.obstacles.push({ x: 17.6, z, radius: 1.15 });
      const bBody = new CANNON.Body({ mass: 0 });
      bBody.addShape(new CANNON.Box(new CANNON.Vec3(0.42, 0.45, 1.1)));
      bBody.position.set(17.6, CURB_H + 0.45, z);
      this._addPhysicsBody(bBody);
    }
  }

  _buildBeachAndOcean() {
    const expandedWorld = !this.createPerimeterWalls;
    const beachStartX = WORLD.boardwalkOuterX - 1.2;
    const sandWidth = 56;
    const beachLength = expandedWorld ? 410 : 560;
    const beachCenterZ = expandedWorld ? 75 : 0;
    const sandGeo = new THREE.PlaneGeometry(sandWidth, beachLength, 16, 16);
    sandGeo.rotateX(-Math.PI / 2);

    const shorelineX = WORLD.beachShoreline ?? (WORLD.waterlineX - 3.0);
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
    beach.position.set(beachStartX + sandWidth * 0.5, 0, beachCenterZ);
    beach.receiveShadow = true;
    this.group.add(beach);

    for (const tz of [-18, 92]) {
      const tower = new THREE.Group();
      tower.name = `LifeguardTower_${tz}`;
      tower.position.set(60, 0.02, tz);

      const stiltMat = new THREE.MeshStandardMaterial({
        map: this.boardwalkTex.map,
        normalMap: this.boardwalkTex.normalMap,
        color: '#dfd5c9',
        roughness: 0.72,
      });
      const cabinMat = new THREE.MeshStandardMaterial({
        map: this.boardwalkTex.map,
        color: tz < 0 ? '#58c7d4' : '#ff8c42',
        roughness: 0.58,
      });
      const roofMat = new THREE.MeshStandardMaterial({ color: tz < 0 ? '#ff6e9c' : '#3cf2ff', roughness: 0.5 });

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
      this._registerBoxCollider(60, tz, 2.1, 2.1);
      this._rainRoofs.push({
        minX: 57.9,
        maxX: 62.1,
        minZ: tz - 2.1,
        maxZ: tz + 2.1,
        minY: 0,
        maxY: 6.5,
      });
    }

    const oceanLen = expandedWorld ? 1480 : 560;
    const oceanCenterZ = expandedWorld ? -460 : 0;
    const oceanGeo = new THREE.PlaneGeometry(1150, oceanLen, 42, 24);
    oceanGeo.rotateX(-Math.PI / 2);

    this.waterNormalMap.repeat.set(38, 52);
    this.waterNormalMap.needsUpdate = true;
    this.waterNormalMap2 = this.waterNormalMap.clone();
    this.waterNormalMap2.repeat.set(46, 56);
    this.waterNormalMap2.needsUpdate = true;
    this._disposables.push(this.waterNormalMap2);

    const oceanMat = this.oceanSystem?.createWaterMaterial
      ? this.oceanSystem.createWaterMaterial({ isRiver: false })
      : new THREE.MeshPhysicalMaterial({
          color: '#16a2b0',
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
          opacity: 0.94,
        });
    this.waterMesh = new THREE.Mesh(oceanGeo, oceanMat);
    this.waterMesh.position.set(WORLD.waterlineX + 572, -0.22, oceanCenterZ);
    this.waterMesh.receiveShadow = true;
    this.waterMesh.name = 'AtlanticOceanSurface';
    this.group.add(this.waterMesh);

    const foamLen = expandedWorld ? 410 : 560;
    const foamCenterZ = expandedWorld ? 75 : 0;
    const foamMat = new THREE.MeshBasicMaterial({
      color: '#f5e6e8',
      transparent: true,
      opacity: 0.46,
    });
    this.foamMesh = new THREE.Mesh(new THREE.PlaneGeometry(4.5, foamLen), foamMat);
    this.foamMesh.rotation.x = -Math.PI / 2;
    this.foamMesh.position.set(shorelineX - 0.2, -0.17, foamCenterZ);
    this.group.add(this.foamMesh);

    const buoyMat = new THREE.MeshStandardMaterial({ color: '#ff8524', roughness: 0.4 });
    const buoyGeo = new THREE.SphereGeometry(0.32, 10, 8);
    const buoyMatrices = [];
    const dummy = new THREE.Object3D();
    for (let z = -120; z <= 120; z += 16) {
      dummy.position.set(this.shallowWaterMaxX, -0.18, z);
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
    rope.position.set(this.shallowWaterMaxX, -0.16, 0);
    this.group.add(rope);

    this.foley.spawnDuneGrass({
      boardwalkOuterX: WORLD.boardwalkOuterX,
      crosswalks: WORLD.crosswalks,
    });
  }

  enforceWaterBoundary(pos, velocity = null) {
    void velocity;
    if (!pos) return false;
    if (pos.z > -126 && pos.z < 280 && pos.x > 240 && this._buoyWarningCooldown <= 0) {
      this._buoyWarningCooldown = 8.0;
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('vice:hud-toast', {
            detail: { message: 'DEEP ATLANTIC WATERS · [SPACE] UP · [C] DIVE · WATCH OXYGEN' },
          })
        );
      }
    }
    return false;
  }

  _buildTreesAndUndergrowth() {
    const rand = mulberry32(4242);

    const palmTrunkMat = new THREE.MeshStandardMaterial({
      color: '#7e6958',
      roughness: 0.92,
      metalness: 0.02,
    });

    const frondGeo = this._createPalmFrondGeometry();
    const frondMat = new THREE.MeshPhysicalMaterial({
      color: '#347742',
      roughness: 0.52,
      metalness: 0.02,
      sheen: 0.45,
      sheenRoughness: 0.42,
      sheenColor: new THREE.Color(0x9be04a),
      side: THREE.DoubleSide,
    });

    this.foley.attachWindShader(frondMat, {
      mode: 'frond',
      swayAmp: 0.28,
      freq: 1.5,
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
      const inSideStreet = WORLD.sideStreetsZ.some((sz) => Math.abs(sz - z) < 7.2);
      const wx = -10.8;
      const wz = z + (rand() - 0.5) * 1.4;
      if (!inSideStreet && !nearSpawn(wx, wz)) {
        placements.push({ x: wx, y: CURB_H, z: wz, lean: 0.55 + rand() * 0.35, h: 9.5 + rand() * 3.8, planter: true });
      }
      const ex = 10.9;
      const ez = z + 4 + (rand() - 0.5) * 1.6;
      if (!nearSpawn(ex, ez)) {
        placements.push({ x: ex, y: CURB_H, z: ez, lean: -0.45 - rand() * 0.35, h: 10.0 + rand() * 4.0, planter: true });
      }
    }
    for (let z = -104; z <= 104; z += 22) {
      const px = 21.8 + rand() * 8.2;
      const pz = z + (rand() - 0.5) * 4;
      if (this._isNearInteriorZone(px, pz)) continue;
      placements.push({
        x: px,
        y: CURB_H,
        z: pz,
        lean: (rand() - 0.5) * 0.9,
        h: 10.8 + rand() * 4.6,
        planter: false,
      });
    }

    this.palmPlacements = placements;
    const undergrowthBases = [];

    for (const p of placements) {
      const tree = new THREE.Group();
      tree.position.set(p.x, p.y, p.z);

      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(p.lean * 0.35, p.h * 0.33, (rand() - 0.5) * 0.3),
        new THREE.Vector3(p.lean * 0.85, p.h * 0.68, (rand() - 0.5) * 0.45),
        new THREE.Vector3(p.lean, p.h, (rand() - 0.5) * 0.5),
      ]);

      const trunkGeo = new THREE.TubeGeometry(curve, 22, 0.22, 9, false);
      const posAttr = trunkGeo.attributes.position;
      const v = new THREE.Vector3();
      const center = new THREE.Vector3();
      const radial = new THREE.Vector3();

      for (let i = 0; i < posAttr.count; i++) {
        v.fromBufferAttribute(posAttr, i);
        const t = Math.max(0, Math.min(1, v.y / p.h));
        curve.getPointAt(t, center);
        radial.copy(v).sub(center);

        const ringWave = 1.0 + Math.sin(v.y * 16.5) * 0.085;
        const flare = t < 0.09 ? 1.0 + Math.pow(1.0 - t / 0.09, 2.0) * 0.52 : 1.0;
        const taper = (1.22 - t * 0.54) * ringWave * flare;
        radial.multiplyScalar(taper);
        v.copy(center).add(radial);
        posAttr.setXYZ(i, v.x, v.y, v.z);
      }
      trunkGeo.computeVertexNormals();

      const trunk = new THREE.Mesh(trunkGeo, palmTrunkMat);
      trunk.castShadow = true;
      trunk.receiveShadow = true;
      tree.add(trunk);

      const rootCount = p.planter ? 4 : 5;
      for (let r = 0; r < rootCount; r++) {
        const rAng = (r / rootCount) * Math.PI * 2 + rand() * 0.5;
        const rLen = p.planter ? 0.58 : 1.15;
        const rootCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(Math.cos(rAng) * 0.14, 0.42, Math.sin(rAng) * 0.14),
          new THREE.Vector3(Math.cos(rAng) * rLen * 0.55, 0.14, Math.sin(rAng) * rLen * 0.55),
          new THREE.Vector3(Math.cos(rAng) * rLen, -0.05, Math.sin(rAng) * rLen),
        ]);
        const rGeo = new THREE.TubeGeometry(rootCurve, 5, 0.075, 5, false);
        const rMesh = new THREE.Mesh(rGeo, palmTrunkMat);
        rMesh.castShadow = true;
        tree.add(rMesh);
      }

      const tip = curve.getPointAt(1);
      const crown = new THREE.Group();
      crown.position.copy(tip);

      for (let c = 0; c < 4; c++) {
        const ang = (c / 4) * Math.PI * 2 + rand() * 0.4;
        const coco = new THREE.Mesh(coconutGeo, coconutMat);
        coco.position.set(Math.cos(ang) * 0.22, -0.25, Math.sin(ang) * 0.22);
        crown.add(coco);
      }

      const numFronds = 12;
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

      if (!p.planter) {
        undergrowthBases.push({ x: p.x, y: p.y, z: p.z, isGnarled: false });
      }

      this.obstacles.push({ x: p.x, z: p.z, radius: p.planter ? 0.82 : 0.56 });
      const pBody = new CANNON.Body({ mass: 0 });
      pBody.addShape(new CANNON.Cylinder(0.3, 0.34, 3.6, 8));
      pBody.position.set(p.x, 1.8, p.z);
      this._addPhysicsBody(pBody);
    }

    const oakBarkMat = new THREE.MeshStandardMaterial({
      color: '#5a473a',
      roughness: 0.94,
      metalness: 0.02,
    });

    const clusterTex = this.foley.createCanopyClusterTextures();
    this._pbrBundles.push(clusterTex);

    const sprigA = new THREE.PlaneGeometry(2.35, 2.35);
    const sprigB = new THREE.PlaneGeometry(2.35, 2.35);
    sprigB.rotateY(Math.PI * 0.48);
    sprigB.rotateX(0.28);
    const sprigPos = new Float32Array([
      ...sprigA.attributes.position.array,
      ...sprigB.attributes.position.array,
    ]);
    const sprigUv = new Float32Array([
      ...sprigA.attributes.uv.array,
      ...sprigB.attributes.uv.array,
    ]);
    const sprigIdx = [
      ...sprigA.index.array,
      ...sprigB.index.array.map((idx) => idx + sprigA.attributes.position.count),
    ];
    const clusterGeo = new THREE.BufferGeometry();
    clusterGeo.setAttribute('position', new THREE.BufferAttribute(sprigPos, 3));
    clusterGeo.setAttribute('uv', new THREE.BufferAttribute(sprigUv, 2));
    clusterGeo.setIndex(sprigIdx);
    clusterGeo.computeVertexNormals();
    sprigA.dispose();
    sprigB.dispose();

    const clusterMat = new THREE.MeshPhysicalMaterial({
      map: clusterTex.map,
      alphaMap: clusterTex.alphaMap,
      alphaTest: 0.38,
      color: '#9ad662',
      emissive: new THREE.Color('#4a5f1a'),
      emissiveIntensity: 0.24,
      roughness: 0.62,
      sheen: 0.45,
      sheenColor: new THREE.Color('#ffe088'),
      side: THREE.DoubleSide,
    });
    this.foley.attachWindShader(clusterMat, {
      mode: 'canopy',
      swayAmp: 0.16,
      freq: 1.55,
      heightStart: 0.15,
      heightEnd: 1.4,
    });

    const oakSpots = [
      { x: 25.5, z: -92, isMangrove: false },
      { x: 27.0, z: -64, isMangrove: true },
      { x: 26.8, z: -14, isMangrove: false },
      { x: 25.6, z: 16, isMangrove: true },
      { x: 28.8, z: 54, isMangrove: false },
      { x: 25.4, z: 68, isMangrove: true },
      { x: 26.8, z: 96, isMangrove: false },
      { x: -17.5, z: -84, isMangrove: false },
      { x: -17.5, z: 84, isMangrove: false },
    ];

    const leafClusterMatrices = [];
    const dummy = new THREE.Object3D();

    const buildGnarledTube = (points, radiusStart, radiusEnd, radialSegs = 7, tubSegs = 12) => {
      const curve = new THREE.CatmullRomCurve3(points);
      const geo = new THREE.TubeGeometry(curve, tubSegs, 1.0, radialSegs, false);
      const posAttr = geo.attributes.position;
      const v = new THREE.Vector3();
      const c = new THREE.Vector3();
      const dir = new THREE.Vector3();

      for (let i = 0; i < posAttr.count; i++) {
        v.fromBufferAttribute(posAttr, i);
        const segIdx = Math.min(tubSegs, Math.floor(i / (radialSegs + 1)));
        const t = segIdx / tubSegs;
        curve.getPointAt(t, c);
        dir.copy(v).sub(c);
        const baseR = THREE.MathUtils.lerp(radiusStart, radiusEnd, t);
        const ang = Math.atan2(dir.z, dir.x);
        const barkRib = 1.0 + Math.sin(ang * 5.0 + t * 9.0) * 0.16 + Math.sin(t * 14.0) * 0.08;
        dir.multiplyScalar(baseR * barkRib);
        v.copy(c).add(dir);
        posAttr.setXYZ(i, v.x, v.y, v.z);
      }
      geo.computeVertexNormals();
      return { geo, tip: curve.getPointAt(1) };
    };

    for (const os of oakSpots) {
      if (WORLD.crosswalks.some((cw) => Math.abs(cw.z - os.z) < 4.5)) continue;
      if (this._isNearInteriorZone(os.x, os.z)) continue;
      const tree = new THREE.Group();
      const groundY = CURB_H;
      tree.position.set(os.x, groundY, os.z);

      const h = 6.4 + rand() * 2.0;
      const leanX = (rand() - 0.5) * 1.4;
      const leanZ = (rand() - 0.5) * 1.4;

      const mainTrunk = buildGnarledTube(
        [
          new THREE.Vector3(0, -0.08, 0),
          new THREE.Vector3(leanX * 0.25, h * 0.24, leanZ * 0.25),
          new THREE.Vector3(leanX * 0.6, h * 0.48, leanZ * 0.5),
          new THREE.Vector3(leanX * 0.4, h * 0.68, leanZ * 0.4),
        ],
        0.52,
        0.26,
        8,
        12
      );
      const trunkMesh = new THREE.Mesh(mainTrunk.geo, oakBarkMat);
      trunkMesh.castShadow = true;
      trunkMesh.receiveShadow = true;
      tree.add(trunkMesh);

      for (let r = 0; r < 6; r++) {
        const ang = (r / 6) * Math.PI * 2 + (rand() - 0.5) * 0.35;
        const rootLen = 1.65 + rand() * 0.9;
        const root = buildGnarledTube(
          [
            new THREE.Vector3(Math.cos(ang) * 0.22, 0.85, Math.sin(ang) * 0.22),
            new THREE.Vector3(Math.cos(ang) * rootLen * 0.48, 0.24, Math.sin(ang) * rootLen * 0.48),
            new THREE.Vector3(Math.cos(ang + 0.16) * rootLen, -0.08, Math.sin(ang + 0.16) * rootLen),
          ],
          0.22,
          0.055,
          6,
          7
        );
        const rMesh = new THREE.Mesh(root.geo, oakBarkMat);
        rMesh.castShadow = true;
        rMesh.receiveShadow = true;
        tree.add(rMesh);
      }

      const limbStart = mainTrunk.tip;
      const numLimbs = 5;
      for (let l = 0; l < numLimbs; l++) {
        const lAng = (l / numLimbs) * Math.PI * 2 + (rand() - 0.5) * 0.45;
        const reach = 2.6 + rand() * 1.4;
        const endY = limbStart.y + 1.8 + rand() * 1.5;
        const midPt = new THREE.Vector3(
          limbStart.x + Math.cos(lAng) * reach * 0.52,
          limbStart.y + 1.1 + rand() * 0.5,
          limbStart.z + Math.sin(lAng) * reach * 0.52
        );
        const endPt = new THREE.Vector3(
          limbStart.x + Math.cos(lAng) * reach,
          endY,
          limbStart.z + Math.sin(lAng) * reach
        );

        const limb = buildGnarledTube([limbStart, midPt, endPt], 0.21, 0.08, 6, 8);
        const lMesh = new THREE.Mesh(limb.geo, oakBarkMat);
        lMesh.castShadow = true;
        tree.add(lMesh);

        if (l % 2 === 0) {
          const dropGeo = new THREE.CylinderGeometry(0.032, 0.045, midPt.y + 0.1, 5);
          const drop = new THREE.Mesh(dropGeo, oakBarkMat);
          drop.position.set(midPt.x, midPt.y * 0.5, midPt.z);
          drop.castShadow = true;
          tree.add(drop);
        }

        const subAng = lAng + (rand() > 0.5 ? 0.65 : -0.65);
        const subEnd = new THREE.Vector3(
          midPt.x + Math.cos(subAng) * 1.75,
          midPt.y + 1.35,
          midPt.z + Math.sin(subAng) * 1.75
        );
        const subLimb = buildGnarledTube([midPt, subEnd], 0.11, 0.045, 5, 5);
        const slMesh = new THREE.Mesh(subLimb.geo, oakBarkMat);
        slMesh.castShadow = true;
        tree.add(slMesh);

        for (const anchor of [endPt, subEnd]) {
          for (let c = 0; c < 6; c++) {
            const cAng = rand() * Math.PI * 2;
            const cRad = rand() * 1.35;
            dummy.position.set(
              os.x + anchor.x + Math.cos(cAng) * cRad,
              groundY + anchor.y + (rand() - 0.35) * 1.05,
              os.z + anchor.z + Math.sin(cAng) * cRad
            );
            dummy.rotation.set((rand() - 0.5) * 0.7, rand() * Math.PI * 2, (rand() - 0.5) * 0.7);
            dummy.scale.setScalar(0.8 + rand() * 0.65);
            dummy.updateMatrix();
            leafClusterMatrices.push(dummy.matrix.clone());
          }
        }
      }

      this.group.add(tree);
      this._proceduralOakGroups.push(tree);
      undergrowthBases.push({ x: os.x, y: groundY, z: os.z, isGnarled: true });

      dummy.position.set(os.x, groundY, os.z);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.setScalar(0.95 + rand() * 0.25);
      dummy.updateMatrix();
      if (os.isMangrove) {
        this._mangroveSlots.push(dummy.matrix.clone());
      } else {
        this._broadleafSlots.push(dummy.matrix.clone());
      }

      this.obstacles.push({ x: os.x, z: os.z, radius: 0.95 });
      const oBody = new CANNON.Body({ mass: 0 });
      oBody.addShape(new CANNON.Cylinder(0.48, 0.58, 3.8, 8));
      oBody.position.set(os.x, 1.9, os.z);
      this._addPhysicsBody(oBody);
    }

    this._proceduralOakCanopyMesh = buildInstanced(clusterGeo, clusterMat, leafClusterMatrices, {
      castShadow: true,
      receiveShadow: true,
    });
    if (this._proceduralOakCanopyMesh) this.group.add(this._proceduralOakCanopyMesh);

    this.foley.spawnTreeUndergrowth(undergrowthBases, {
      parkInnerX: WORLD.parkInnerX,
      parkOuterX: WORLD.parkOuterX,
      crosswalks: WORLD.crosswalks,    });

    for (const base of undergrowthBases) {
      for (let f = 0; f < 3; f++) {
        const ang = rand() * Math.PI * 2;
        const rad = 0.8 + rand() * 1.4;
        dummy.position.set(base.x + Math.cos(ang) * rad, base.y, base.z + Math.sin(ang) * rad);
        dummy.rotation.set(0, rand() * Math.PI * 2, 0);
        dummy.scale.setScalar(0.8 + rand() * 0.5);
        dummy.updateMatrix();
        this._fernSlots.push(dummy.matrix.clone());
      }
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

    const clearLampZ = (rawZ) => {
      for (const cw of WORLD.crosswalks) {
        const dz = rawZ - cw.z;
        if (Math.abs(dz) < 6.4) {
          return cw.z + (dz >= 0 ? 6.6 : -6.6);
        }
      }
      for (const sz of WORLD.sideStreetsZ) {
        const dz = rawZ - sz;
        if (Math.abs(dz) < 7.2) {
          return sz + (dz >= 0 ? 7.4 : -7.4);
        }
      }
      return rawZ;
    };

    const lampPositions = [];
    for (let z = -98; z <= 98; z += 22) {
      const curbZ = clearLampZ(z);
      const bwZ = clearLampZ(z + 11);
      lampPositions.push({ x: -10.35, y: CURB_H, z: curbZ, dir: 1 });
      lampPositions.push({ x: 10.35, y: CURB_H, z: curbZ, dir: -1 });
      const bwX = WORLD.boardwalkOuterX - 0.65;
      if (!this._isNearInteriorZone(bwX, bwZ)) {
        lampPositions.push({ x: bwX, y: WORLD.boardwalkY, z: bwZ, dir: -1 });
      }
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
    this._disposables.push(poolTex);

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

      this.obstacles.push({ x: lp.x, z: lp.z, radius: 0.36 });
      const lampBody = new CANNON.Body({ mass: 0 });
      lampBody.addShape(new CANNON.Cylinder(0.14, 0.18, 5.4, 8));
      lampBody.position.set(lp.x, lp.y + 2.7, lp.z);
      this._addPhysicsBody(lampBody);

      if (Math.abs(lp.x) < 12) {
        dummy.position.set(lp.x + lp.dir * 1.35, 0.018, lp.z);
        dummy.updateMatrix();
        poolMatrices.push(dummy.matrix.clone());
      }

      if (Math.abs(lp.x) < 12 && (lp.z === -10 || lp.z === 34) && lp.x > 0) {
        const pl = new THREE.PointLight('#ffbe88', 20, 32, 1.5);
        pl.position.set(lp.x + lp.dir * 1.05, lp.y + 5.0, lp.z);
        pl.userData.isStreetLamp = true;
        this.group.add(pl);
        this.streetLights.push(pl);
      }
    });

    this.group.add(posts, arms, globes);
    const pools = buildInstanced(poolGeo, poolMat, poolMatrices);
    if (pools) this.group.add(pools);

    const planterRimMat = new THREE.MeshStandardMaterial({
      color: '#d4c9bc',
      map: this.coralStoneTex.map,
      normalMap: this.coralStoneTex.normalMap,
      roughness: 0.82,
    });
    const mulchMat = new THREE.MeshStandardMaterial({ color: '#3b2c22', roughness: 0.96 });
    const planterRimGeo = new THREE.CylinderGeometry(0.86, 0.92, 0.28, 8);
    const mulchGeo = new THREE.CylinderGeometry(0.76, 0.76, 0.3, 8);
    const rimMatrices = [];
    const mulchMatrices = [];
    for (const p of this.palmPlacements) {
      if (!p.planter) continue;
      dummy.position.set(p.x, CURB_H + 0.14, p.z);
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

    const sidewalkGroundY = CURB_H;
    const hotelZs = [-102, -76, -36, -16, 14, 36, 76, 102];
    this.foley.spawnOceanDriveDynamicProps({
      hotelZs,
      sidewalkY: sidewalkGroundY,
      crosswalks: WORLD.crosswalks,
      boardwalkOuterX: WORLD.boardwalkOuterX,
      waterlineX: WORLD.waterlineX,
    });

    for (const po of this.foley.propObstacles) {
      this.obstacles.push(po);
    }

    const hydrantMatrices = [];
    const hydrantCapMatrices = [];
    const meterPostMatrices = [];
    const meterHeadMatrices = [];

    for (let z = -90; z <= 90; z += 30) {
      if (WORLD.crosswalks.some((cw) => Math.abs(cw.z - z) < 5.5)) continue;
      if (WORLD.sideStreetsZ.some((sz) => Math.abs(sz - z) < 7.2)) continue;
      const hx = -10.15;
      dummy.position.set(hx, CURB_H + 0.36, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      hydrantMatrices.push(dummy.matrix.clone());

      dummy.position.set(hx, CURB_H, z);
      dummy.updateMatrix();
      this._hydrantTransforms.push(dummy.matrix.clone());

      dummy.position.set(hx, CURB_H + 0.74, z);
      dummy.updateMatrix();
      hydrantCapMatrices.push(dummy.matrix.clone());
      this.obstacles.push({ x: hx, z, radius: 0.35 });

      for (const side of [-1, 1]) {
        const mx = side * 10.05;
        const mz = z + 9;
        if (side < 0 && WORLD.sideStreetsZ.some((sz) => Math.abs(sz - mz) < 7.0)) continue;
        dummy.position.set(mx, CURB_H + 0.56, mz);
        dummy.updateMatrix();
        meterPostMatrices.push(dummy.matrix.clone());
        dummy.position.set(mx, CURB_H + 1.18, mz);
        dummy.updateMatrix();
        meterHeadMatrices.push(dummy.matrix.clone());
        this.obstacles.push({ x: mx, z: mz, radius: 0.25 });
      }
    }

    const hydrantMat = new THREE.MeshStandardMaterial({ color: '#d93438', roughness: 0.38, metalness: 0.35 });
    const hydrantCapMat = new THREE.MeshStandardMaterial({ color: '#f2c138', roughness: 0.35, metalness: 0.55 });
    const meterMat = new THREE.MeshStandardMaterial({ color: '#6b7582', roughness: 0.38, metalness: 0.78 });

    const hydrantBodyMesh = buildInstanced(new THREE.CylinderGeometry(0.14, 0.17, 0.72, 10), hydrantMat, hydrantMatrices, { castShadow: true });
    const hydrantCapMesh = buildInstanced(new THREE.SphereGeometry(0.15, 8, 8), hydrantCapMat, hydrantCapMatrices, { castShadow: true });
    if (hydrantBodyMesh) {
      this.group.add(hydrantBodyMesh);
      this._proceduralHydrantMeshes.push(hydrantBodyMesh);
    }
    if (hydrantCapMesh) {
      this.group.add(hydrantCapMesh);
      this._proceduralHydrantMeshes.push(hydrantCapMesh);
    }

    const meterPosts = buildInstanced(new THREE.CylinderGeometry(0.038, 0.045, 1.12, 8), meterMat, meterPostMatrices, { castShadow: true });
    const meterHeads = buildInstanced(new THREE.BoxGeometry(0.16, 0.28, 0.12), meterMat, meterHeadMatrices, { castShadow: true });
    if (meterPosts) this.group.add(meterPosts);
    if (meterHeads) this.group.add(meterHeads);

    // Street-corner Newspaper Boxes batched into shared InstancedMeshes
    const newsColors = [new THREE.Color('#1d8fb5'), new THREE.Color('#d9534f'), new THREE.Color('#2e5ea8')];
    const newsBoxGeo = new THREE.BoxGeometry(0.52, 1.08, 0.52);
    const newsDoorGeo = new THREE.PlaneGeometry(0.36, 0.44);
    const newsBoxMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.45, metalness: 0.35 });
    const newsDoorMat = new THREE.MeshStandardMaterial({ color: '#e8eef2', roughness: 0.3 });
    const newsSpots = [
      { x: -11.4, z: -64.2 },
      { x: -11.4, z: -47.8 },
      { x: -11.4, z: 47.8 },
      { x: -11.4, z: 64.2 },
      { x: 11.4, z: -48.5 },
      { x: 11.4, z: 5.5 },
    ];
    const newsBoxMatrices = [];
    const newsDoorMatrices = [];
    newsSpots.forEach((ns) => {
      dummy.position.set(ns.x, CURB_H + 0.54, ns.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      newsBoxMatrices.push(dummy.matrix.clone());

      dummy.position.set(ns.x + (ns.x < 0 ? 0.265 : -0.265), CURB_H + 0.72, ns.z);
      dummy.rotation.set(0, ns.x < 0 ? Math.PI / 2 : -Math.PI / 2, 0);
      dummy.updateMatrix();
      newsDoorMatrices.push(dummy.matrix.clone());

      this.obstacles.push({ x: ns.x, z: ns.z, radius: 0.4 });
    });
    const newsBoxesMesh = buildInstanced(newsBoxGeo, newsBoxMat, newsBoxMatrices, { castShadow: true });
    if (newsBoxesMesh) {
      newsSpots.forEach((_, i) => newsBoxesMesh.setColorAt(i, newsColors[i % newsColors.length]));
      if (newsBoxesMesh.instanceColor) newsBoxesMesh.instanceColor.needsUpdate = true;
      this.group.add(newsBoxesMesh);
    }
    const newsDoorsMesh = buildInstanced(newsDoorGeo, newsDoorMat, newsDoorMatrices);
    if (newsDoorsMesh) this.group.add(newsDoorsMesh);

    // Sidewalk Café Menu Chalkboards (properly upright /\ A-frames batched as InstancedMesh,
    // and intentionally omitted near Marcus's spawn z = 20.5 so zero stray V-shaped prop protrudes there)
    const woodFrameMat = new THREE.MeshStandardMaterial({ color: '#5c3c24', roughness: 0.78 });
    const chalkFaceMat = new THREE.MeshStandardMaterial({ map: this.chalkboardTex, roughness: 0.88 });
    const cafeBoardSpots = [-78, -34, 38, 74];
    const cafePanelMatrices = [];
    const cafeFaceMatrices = [];
    const boardPivot = new THREE.Object3D();
    const childObj = new THREE.Object3D();
    const worldMat = new THREE.Matrix4();

    for (const cz of cafeBoardSpots) {
      const bx = WORLD.hotelFrontX + 2.9;
      boardPivot.position.set(bx, CURB_H, cz);
      boardPivot.rotation.set(0, 0.32, 0);
      boardPivot.updateMatrix();

      // Proper /\ A-frame tilt: +0.16 at +x leans top inward toward x=0; -0.16 at -x leans top inward toward x=0
      childObj.position.set(0.14, 0.5, 0);
      childObj.rotation.set(0, 0, 0.16);
      childObj.scale.set(1, 1, 1);
      childObj.updateMatrix();
      worldMat.multiplyMatrices(boardPivot.matrix, childObj.matrix);
      cafePanelMatrices.push(worldMat.clone());

      childObj.position.set(-0.14, 0.5, 0);
      childObj.rotation.set(0, 0, -0.16);
      childObj.updateMatrix();
      worldMat.multiplyMatrices(boardPivot.matrix, childObj.matrix);
      cafePanelMatrices.push(worldMat.clone());

      childObj.position.set(0.18, 0.51, 0);
      childObj.rotation.order = 'ZYX';
      childObj.rotation.set(0, Math.PI / 2, 0.16);
      childObj.updateMatrix();
      worldMat.multiplyMatrices(boardPivot.matrix, childObj.matrix);
      cafeFaceMatrices.push(worldMat.clone());
      childObj.rotation.order = 'XYZ';

      this.obstacles.push({ x: bx, z: cz, radius: 0.42 });
    }
    const cafePanelsMesh = buildInstanced(new THREE.BoxGeometry(0.06, 1.02, 0.68), woodFrameMat, cafePanelMatrices, { castShadow: true });
    const cafeFacesMesh = buildInstanced(new THREE.PlaneGeometry(0.56, 0.9), chalkFaceMat, cafeFaceMatrices);
    if (cafePanelsMesh) this.group.add(cafePanelsMesh);
    if (cafeFacesMesh) this.group.add(cafeFacesMesh);

    // Crosswalk Bollards — skip placing inside west z = ±56 side-street roadway mouths
    const sideStreetHalfW = WORLD.sideStreetHalfWidth || 5.75;
    const bollardGeo = new THREE.CylinderGeometry(0.11, 0.13, 0.85, 10);
    const bollardMat = new THREE.MeshStandardMaterial({ color: '#ddd4cc', roughness: 0.55, metalness: 0.2 });
    const bollardMatrices = [];
    for (const cw of WORLD.crosswalks) {
      for (const side of [-1, 1]) {
        for (const dz of [-4.2, -3.2, 3.2, 4.2]) {
          const bollardZ = cw.z + dz;
          if (side === -1 && WORLD.sideStreetsZ.some((sz) => Math.abs(bollardZ - sz) < sideStreetHalfW + 0.4)) {
            continue;
          }
          dummy.position.set(side * (WORLD.roadHalfWidth + 0.55), CURB_H + 0.425, bollardZ);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          bollardMatrices.push(dummy.matrix.clone());
        }
      }
    }
    const bollards = buildInstanced(bollardGeo, bollardMat, bollardMatrices, { castShadow: true });
    if (bollards) this.group.add(bollards);
  }

  _buildBusSheltersAndAlleyProps() {
    const frameMat = new THREE.MeshStandardMaterial({ color: '#242d38', roughness: 0.34, metalness: 0.84 });
    const roofGlassMat = new THREE.MeshPhysicalMaterial({
      color: '#6ce2f0',
      roughness: 0.12,
      metalness: 0.1,
      transparent: true,
      opacity: 0.62,
      clearcoat: 0.9,
      envMapIntensity: 1.4,
    });
    const backGlassMat = new THREE.MeshPhysicalMaterial({
      color: '#bfe8f2',
      roughness: 0.08,
      transparent: true,
      opacity: 0.46,
      clearcoat: 0.9,
    });
    const mapMat = new THREE.MeshBasicMaterial({ map: this.transitMapTex });
    const benchWoodMat = new THREE.MeshStandardMaterial({
      map: this.boardwalkTex.map,
      normalMap: this.boardwalkTex.normalMap,
      color: '#b8885c',
      roughness: 0.7,
    });

    const shelterZs = [-52, 2, 54];
    for (const sz of shelterZs) {
      const sx = 12.15;
      if (this._isNearInteriorZone(sx, sz)) continue;

      const shelter = new THREE.Group();
      shelter.name = `CoastalBusShelter_${sz}`;
      shelter.position.set(sx, CURB_H, sz);

      for (const pz of [-2.1, 0, 2.1]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 2.65, 8), frameMat);
        post.position.set(0.55, 1.325, pz);
        post.castShadow = true;
        shelter.add(post);
      }

      const backGlass = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.25, 4.1), backGlassMat);
      backGlass.position.set(0.55, 1.35, 0);
      shelter.add(backGlass);

      const canopyFrame = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.12, 4.65), frameMat);
      canopyFrame.position.set(-0.1, 2.68, 0);
      canopyFrame.castShadow = true;
      shelter.add(canopyFrame);

      const canopyGlass = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.06, 4.4), roofGlassMat);
      canopyGlass.position.set(-0.1, 2.71, 0);
      shelter.add(canopyGlass);

      const lightbox = new THREE.Mesh(new THREE.BoxGeometry(1.3, 2.2, 0.24), frameMat);
      lightbox.position.set(-0.1, 1.3, -2.28);
      lightbox.castShadow = true;
      shelter.add(lightbox);

      const mapFace = new THREE.Mesh(new THREE.PlaneGeometry(1.12, 1.85), mapMat);
      mapFace.position.set(-0.1, 1.3, -2.41);
      mapFace.rotation.y = Math.PI;
      shelter.add(mapFace);

      const bench = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.08, 2.6), benchWoodMat);
      bench.position.set(0.15, 0.48, 0.35);
      bench.castShadow = true;
      shelter.add(bench);

      const shelterLight = new THREE.PointLight('#7ceeff', 7, 10, 1.6);
      shelterLight.position.set(-0.1, 2.35, 0);
      shelter.add(shelterLight);

      this.group.add(shelter);
      this._rainRoofs.push({
        minX: sx - 0.98,
        maxX: sx + 0.78,
        minZ: sz - 2.35,
        maxZ: sz + 2.35,
        minY: CURB_H,
        maxY: CURB_H + 2.8,
      });
      this._rainInteriorZones.push({
        minX: sx - 0.9,
        maxX: sx + 0.6,
        minZ: sz - 2.3,
        maxZ: sz + 2.3,
        minY: CURB_H,
        maxY: CURB_H + 2.75,
      });

      this._registerBoxCollider(sx, sz, 0.85, 2.35);
      const sBody = new CANNON.Body({ mass: 0 });
      sBody.addShape(new CANNON.Box(new CANNON.Vec3(0.85, 1.35, 2.35)));
      sBody.position.set(sx, CURB_H + 1.35, sz);
      this._addPhysicsBody(sBody);
    }

    const dumpsterBodyMat = new THREE.MeshStandardMaterial({ color: '#264d36', roughness: 0.72, metalness: 0.28 });
    const dumpsterLidMat = new THREE.MeshStandardMaterial({ color: '#1b1d22', roughness: 0.85 });
    const dumpsterZs = [-88, -48, -24, 24, 48, 90];
    for (const dz of dumpsterZs) {
      const dx = WORLD.hotelBackX - 2.4;
      const dumpster = new THREE.Group();
      dumpster.position.set(dx, 0, dz);

      const proceduralVisual = new THREE.Group();
      const bin = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.25, 2.3), dumpsterBodyMat);
      bin.position.y = 0.66;
      bin.castShadow = true;
      bin.receiveShadow = true;
      proceduralVisual.add(bin);

      const lid = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.14, 2.36), dumpsterLidMat);
      lid.position.y = 1.32;
      lid.rotation.z = 0.06;
      lid.castShadow = true;
      proceduralVisual.add(lid);

      dumpster.add(proceduralVisual);
      this.group.add(dumpster);
      this._dumpsterSlots.push({
        group: dumpster,
        proceduralVisual,
        targetSize: new THREE.Vector3(1.6, 1.45, 2.4),
      });

      this._registerBoxCollider(dx, dz, 0.82, 1.2);
      const dBody = new CANNON.Body({ mass: 0 });
      dBody.addShape(new CANNON.Box(new CANNON.Vec3(0.8, 0.72, 1.18)));
      dBody.position.set(dx, 0.72, dz);
      this._addPhysicsBody(dBody);
    }

    const barricadeWoodMat = new THREE.MeshStandardMaterial({ color: '#e67e22', roughness: 0.7 });
    const barricadeLegMat = new THREE.MeshStandardMaterial({ color: '#2c333d', roughness: 0.45, metalness: 0.7 });
    const dummy = new THREE.Object3D();
    const alleyBarricades = [
      { x: WORLD.hotelBackX - 1.5, z: -63.5, yaw: Math.PI / 2 },
      { x: WORLD.hotelBackX - 1.5, z: 63.5, yaw: Math.PI / 2 },
      { x: WORLD.hotelBackX - 1.5, z: -124, yaw: 0 },
      { x: WORLD.hotelBackX - 1.5, z: 124, yaw: 0 },
    ];
    for (const ab of alleyBarricades) {
      const grp = new THREE.Group();
      grp.position.set(ab.x, 0, ab.z);
      grp.rotation.y = ab.yaw;
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.34, 2.5), barricadeWoodMat);
      rail.position.y = 0.88;
      rail.castShadow = true;
      grp.add(rail);
      for (const lz of [-0.95, 0.95]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.95, 0.08), barricadeLegMat);
        leg.position.set(0, 0.475, lz);
        grp.add(leg);
      }
      this.group.add(grp);
      this._proceduralBarricadeGroups.push(grp);

      dummy.position.set(ab.x, 0, ab.z);
      dummy.rotation.set(0, ab.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      this._barricadeTransforms.push(dummy.matrix.clone());
      this.obstacles.push({ x: ab.x, z: ab.z, radius: 0.95 });
    }
  }

  _buildStreetLitterAndGrimeDecals() {
    const rand = mulberry32(5519);
    const decalGeo = new THREE.PlaneGeometry(2.6, 2.6);
    decalGeo.rotateX(-Math.PI / 2);

    const decalMat = new THREE.MeshBasicMaterial({
      map: this.grimeDecalTex,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });

    const matrices = [];
    const dummy = new THREE.Object3D();

    for (let z = -114; z <= 114; z += 14) {
      for (const side of [-1, 1]) {
        dummy.position.set(side * (WORLD.roadHalfWidth - 1.3 + (rand() - 0.5) * 0.4), 0.015, z + (rand() - 0.5) * 4);
        dummy.rotation.set(0, rand() * Math.PI * 2, 0);
        dummy.scale.set(0.7 + rand() * 0.7, 1, 0.9 + rand() * 0.9);
        dummy.updateMatrix();
        matrices.push(dummy.matrix.clone());
      }
    }

    for (let i = 0; i < 40; i++) {
      const side = rand() > 0.5 ? 1 : -1;
      const sx = side === -1 ? -11.5 - rand() * 3.5 : 11.5 + rand() * 3.5;
      const sz = -112 + rand() * 224;
      if (side === -1 && WORLD.sideStreetsZ.some((szz) => Math.abs(szz - sz) < 6.2)) continue;
      dummy.position.set(sx, CURB_H + 0.012, sz);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.set(0.65 + rand() * 0.65, 1, 0.65 + rand() * 0.65);
      dummy.updateMatrix();
      matrices.push(dummy.matrix.clone());
    }

    const decals = buildInstanced(decalGeo, decalMat, matrices);
    if (decals) {
      decals.name = 'OceanDriveStreetGrimeDecals';
      this.group.add(decals);
    }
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

  async _hydrateFromRuntimeManifest() {
    if (typeof fetch !== 'function') return;
    try {
      const entries = await fetchSharedManifestEntries();
      if (!entries.length || this._disposed) return;

      const pickFirst = (regex, excludeRegex = null) =>
        entries.find((e) => regex.test(e.searchText) && (!excludeRegex || !excludeRegex.test(e.searchText)));
      const pickAll = (regex, excludeRegex = null) =>
        entries.filter((e) => regex.test(e.searchText) && (!excludeRegex || !excludeRegex.test(e.searchText)));

      const kioskEntry = pickFirst(/kiosk|stall|booth|stand/);
      const dumpsterEntry = pickFirst(/dumpster|trash[-_ ]?bin|skip/);
      const hydrantEntry = pickFirst(/hydrant/);
      const benchEntry = pickFirst(/bench/);
      const barricadeEntry = pickFirst(/barricade|fence|barrier/);
      const condenserPairEntry = pickFirst(/condenser|rooftop[-_ ]?condenser/);
      const hvacEntry = pickFirst(/hvac|ac[-_ ]?unit|rooftop[-_ ]?ac/, /condenser/);

      const appleTreeEntry = pickFirst(/apple[-_ ]?tree/);
      const planeTreeEntry = pickFirst(/plane[-_ ]?tree|sycamore/);
      const cypressEntry = pickFirst(/bald[-_ ]?cypress|cypress/);
      const mangroveEntry = pickFirst(/mangrove/);
      const broadleafFallbacks = pickAll(/broadleaf|oak/, /apple[-_ ]?tree|plane[-_ ]?tree|cypress|mangrove/);

      const maleFernEntry = pickFirst(/male[-_ ]?fern/);
      const treeFernEntry = pickFirst(/tree[-_ ]?fern/);
      const fernFallbacks = pickAll(/fern|undergrowth/, /male[-_ ]?fern|tree[-_ ]?fern/);

      const loadEntry = async (entry) => (entry ? (await loadSharedGlb(entry.url))?.scene || null : null);

      const [
        kioskScene,
        dumpsterScene,
        hydrantScene,
        benchScene,
        barricadeScene,
        hvacScene,
        condenserPairScene,
        appleScene,
        planeScene,
        cypressScene,
        mangroveScene,
        maleFernScene,
        treeFernScene,
        ...extraScenes
      ] = await Promise.all([
        loadEntry(kioskEntry),
        loadEntry(dumpsterEntry),
        loadEntry(hydrantEntry),
        loadEntry(benchEntry),
        loadEntry(barricadeEntry),
        loadEntry(hvacEntry),
        loadEntry(condenserPairEntry),
        loadEntry(appleTreeEntry),
        loadEntry(planeTreeEntry),
        loadEntry(cypressEntry),
        loadEntry(mangroveEntry),
        loadEntry(maleFernEntry),
        loadEntry(treeFernEntry),
        ...broadleafFallbacks.map(loadEntry),
        ...fernFallbacks.map(loadEntry),
      ]);

      if (this._disposed) return;

      const extraBroadleaf = extraScenes.slice(0, broadleafFallbacks.length).filter(Boolean);
      const extraFerns = extraScenes.slice(broadleafFallbacks.length).filter(Boolean);

      if (kioskScene && this._kioskSlots.length) {
        const parts = extractGltfParts(kioskScene, this._kioskSlots[0].targetSize, true);
        const transforms = this._kioskSlots.map((slot) => {
          slot.proceduralVisual.visible = false;
          slot.group.updateMatrixWorld(true);
          return slot.group.matrixWorld.clone();
        });
        this._spawnInstancedGltf(parts, transforms, { castShadow: true, receiveShadow: true });
      }

      if (dumpsterScene && this._dumpsterSlots.length) {
        const parts = extractGltfParts(dumpsterScene, this._dumpsterSlots[0].targetSize, true);
        const transforms = this._dumpsterSlots.map((slot) => {
          slot.proceduralVisual.visible = false;
          slot.group.updateMatrixWorld(true);
          return slot.group.matrixWorld.clone();
        });
        this._spawnInstancedGltf(parts, transforms, { castShadow: true, receiveShadow: true });
      }

      if (hydrantScene && this._hydrantTransforms.length) {
        const parts = extractGltfParts(hydrantScene, new THREE.Vector3(0.48, 0.85, 0.48), true);
        for (const m of this._proceduralHydrantMeshes) m.visible = false;
        this._spawnInstancedGltf(parts, this._hydrantTransforms, { castShadow: true, receiveShadow: true });
      }

      if (benchScene && this._benchTransforms.length) {
        const parts = extractGltfParts(benchScene, new THREE.Vector3(2.2, 0.95, 0.72), true);
        for (const g of this._proceduralBenchGroups) g.visible = false;
        this._spawnInstancedGltf(parts, this._benchTransforms, { castShadow: true, receiveShadow: true });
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
            const parts = extractGltfParts(hvacScene, new THREE.Vector3(2.0, 1.15, 1.65), true);
            this._spawnInstancedGltf(parts, singleTransforms, { castShadow: true, receiveShadow: true });
          }
          if (pairTransforms.length) {
            const parts = extractGltfParts(condenserPairScene, new THREE.Vector3(2.8, 1.25, 1.95), true);
            this._spawnInstancedGltf(parts, pairTransforms, { castShadow: true, receiveShadow: true });
          }
        } else {
          const activeScene = condenserPairScene || hvacScene;
          const parts = extractGltfParts(activeScene, new THREE.Vector3(2.4, 1.2, 1.8), true);
          this._spawnInstancedGltf(parts, this._hvacTransforms, { castShadow: true, receiveShadow: true });
        }
      }

      let hidOak = false;
      const parkTrees = [
        appleScene ? { scene: appleScene, size: new THREE.Vector3(7.0, 8.8, 7.0) } : null,
        planeScene ? { scene: planeScene, size: new THREE.Vector3(7.6, 9.5, 7.6) } : null,
        ...extraBroadleaf.map((s) => ({ scene: s, size: new THREE.Vector3(7.2, 9.2, 7.2) })),
      ].filter(Boolean);

      if (parkTrees.length && this._broadleafSlots.length) {
        const buckets = parkTrees.map(() => []);
        this._broadleafSlots.forEach((mat, idx) => buckets[idx % parkTrees.length].push(mat));
        parkTrees.forEach((def, bIdx) => {
          if (!buckets[bIdx].length) return;
          const parts = extractGltfParts(def.scene, def.size, true);
          this._spawnInstancedGltf(parts, buckets[bIdx], { castShadow: true, receiveShadow: true });
        });
        hidOak = true;
      }

      const coastalTrees = [
        cypressScene ? { scene: cypressScene, size: new THREE.Vector3(6.8, 10.2, 6.8) } : null,
        mangroveScene ? { scene: mangroveScene, size: new THREE.Vector3(6.8, 8.2, 6.8) } : null,
      ].filter(Boolean);

      if (coastalTrees.length && this._mangroveSlots.length) {
        const buckets = coastalTrees.map(() => []);
        this._mangroveSlots.forEach((mat, idx) => buckets[idx % coastalTrees.length].push(mat));
        coastalTrees.forEach((def, bIdx) => {
          if (!buckets[bIdx].length) return;
          const parts = extractGltfParts(def.scene, def.size, true);
          this._spawnInstancedGltf(parts, buckets[bIdx], { castShadow: true, receiveShadow: true });
        });
        hidOak = true;
      }

      if (hidOak) {
        for (const g of this._proceduralOakGroups) g.visible = false;
        if (this._proceduralOakCanopyMesh) this._proceduralOakCanopyMesh.visible = false;
      }

      const fernVariants = [
        maleFernScene ? { scene: maleFernScene, size: new THREE.Vector3(1.5, 0.95, 1.5) } : null,
        treeFernScene ? { scene: treeFernScene, size: new THREE.Vector3(2.2, 2.5, 2.2) } : null,
        ...extraFerns.map((s) => ({ scene: s, size: new THREE.Vector3(1.5, 0.95, 1.5) })),
      ].filter(Boolean);

      if (fernVariants.length && this._fernSlots.length) {
        const buckets = fernVariants.map(() => []);
        this._fernSlots.forEach((mat, idx) => buckets[idx % fernVariants.length].push(mat));
        fernVariants.forEach((def, bIdx) => {
          if (!buckets[bIdx].length) return;
          const parts = extractGltfParts(def.scene, def.size, true);
          this._spawnInstancedGltf(parts, buckets[bIdx], { castShadow: false, receiveShadow: true });
        });
      }
    } catch {
      // Optional runtime manifest absent or empty; detailed PBR procedural assets remain active
    }
  }

  _buildPhysicsBounds() {
    const b = WORLD.bounds;
    const makeWall = (x, y, z, hx, hy, hz) => {
      const body = new CANNON.Body({ mass: 0 });
      body.addShape(new CANNON.Box(new CANNON.Vec3(hx, hy, hz)));
      body.position.set(x, y, z);
      this._addPhysicsBody(body);
    };
    makeWall(0, 3, b.minZ - 1, 80, 3, 1);
    makeWall(0, 3, b.maxZ + 1, 80, 3, 1);
    makeWall(b.minX - 1, 3, 0, 1, 3, 130);
  }

  getRainOcclusionData() {
    return {
      roofs: this._rainRoofs,
      awnings: this._rainAwnings,
      interiorZones: this._rainInteriorZones,
    };
  }

  getWaterDepthAt(x, z) {
    const shorelineX = WORLD.beachShoreline ?? (WORLD.waterlineX - 3.0);
    if (z <= -130 || z > 280 || x < shorelineX) return 0;
    const slopeSpan = Math.max(12, shorelineX - WORLD.boardwalkOuterX);
    const t = Math.max(0, (x - WORLD.boardwalkOuterX) / slopeSpan);
    const sandY = Math.max(-1.25, 0.22 - t * 0.44);
    return Math.max(0, -0.22 - sandY);
  }

  update(dt, elapsed, foleyContext = null) {
    if (this._buoyWarningCooldown > 0) {
      this._buoyWarningCooldown -= dt;
    }

    const wtUniforms = typeof window !== 'undefined' ? window.__weatherSharedUniforms : null;
    if (wtUniforms) {
      this._wetFallbackUniforms.uWetness.value = wtUniforms.uWetness.value;
      this._wetFallbackUniforms.uRainIntensity.value = wtUniforms.uRainIntensity.value;
      this._wetFallbackUniforms.uTime.value = wtUniforms.uTime.value;
    } else {
      this._wetFallbackUniforms.uTime.value = elapsed;
    }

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
      const shorelineX = WORLD.beachShoreline ?? (WORLD.waterlineX - 3.0);
      this.foamMesh.position.x = shorelineX - 0.2 + Math.sin(elapsed * 1.15) * 0.65;
      this.foamMesh.material.opacity = 0.42 + Math.sin(elapsed * 1.15) * 0.08;
    }

    for (let i = 0; i < this.neonMaterials.length; i++) {
      const mat = this.neonMaterials[i];
      if (!mat.userData.baseColor) mat.userData.baseColor = mat.color.clone();
      const pulse = 0.94 + Math.sin(elapsed * 2.2 + i * 1.1) * 0.06;
      mat.color.copy(mat.userData.baseColor).multiplyScalar(pulse);
    }

    this.crosswalkPhase += dt;
    const cycle = this.crosswalkPhase % 16;
    const phase = cycle < 9 ? 'green' : cycle < 11.5 ? 'amber' : 'red';
    this.crosswalkGreen = phase === 'green';

    for (const s of this.trafficSignals) {
      s.redMat.color.setRGB(phase === 'red' ? 1.5 : 0.2, 0.05, 0.06);
      s.amberMat.color.setRGB(phase === 'amber' ? 1.5 : 0.22, phase === 'amber' ? 1.05 : 0.14, 0.04);
      s.greenMat.color.setRGB(0.1, phase === 'green' ? 1.45 : 0.2, phase === 'green' ? 0.85 : 0.12);
    }

    const isWalk = phase === 'green';
    const secs = isWalk ? Math.ceil(9 - cycle) : Math.ceil(16 - cycle);
    if (secs !== this._lastCountdownSecond && this.countdownDisplays.length) {
      this._lastCountdownSecond = secs;
      for (const cd of this.countdownDisplays) {
        const { ctx, tex } = cd;
        ctx.fillStyle = '#0c0f14';
        ctx.fillRect(0, 0, 128, 128);
        ctx.strokeStyle = '#2b3340';
        ctx.lineWidth = 4;
        ctx.strokeRect(4, 4, 120, 120);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = isWalk ? '#4ef5b8' : '#ff5c47';
        ctx.font = '900 22px monospace';
        ctx.fillText(isWalk ? 'WALK' : 'WAIT', 64, 34);
        ctx.font = '900 54px monospace';
        ctx.fillText(String(Math.max(0, secs)).padStart(2, '0'), 64, 84);
        tex.needsUpdate = true;
      }
    }

    if (foleyContext?.playerPos && !foleyContext?.inVehicle) {
      this.enforceWaterBoundary(foleyContext.playerPos, foleyContext.playerVel);
    }

    this.foley.update(dt, elapsed, foleyContext || {});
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

    for (const d of this._disposables) d?.dispose?.();
    this._disposables.length = 0;

    for (const hd of this._hydratedDisposables) hd?.dispose?.();
    this._hydratedDisposables.length = 0;

    this.foley?.dispose();
    this.wildlife?.dispose();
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
