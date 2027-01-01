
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
  createWaterNormalMap,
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

function hash2(ix, iz) {
  const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function valueNoise2D(x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function fbm2D(x, z, octaves = 4) {
  let val = 0;
  let amp = 0.5;
  let freq = 1.0;
  for (let i = 0; i < octaves; i++) {
    val += amp * valueNoise2D(x * freq, z * freq);
    freq *= 2.04;
    amp *= 0.5;
  }
  return val;
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function distToSegment(px, pz, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-6) {
    return { dist: Math.hypot(px - ax, pz - az), t: 0 };
  }
  const t = clamp(((px - ax) * dx + (pz - az) * dz) / lenSq, 0, 1);
  const cx = ax + t * dx;
  const cz = az + t * dz;
  return { dist: Math.hypot(px - cx, pz - cz), t };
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

function createMeadowBladeTextures() {
  const w = 128;
  const h = 128;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = w;
  colorCanvas.height = h;
  const cCtx = colorCanvas.getContext('2d');

  const alphaCanvas = document.createElement('canvas');
  alphaCanvas.width = w;
  alphaCanvas.height = h;
  const aCtx = alphaCanvas.getContext('2d');

  cCtx.clearRect(0, 0, w, h);
  aCtx.fillStyle = '#000000';
  aCtx.fillRect(0, 0, w, h);

  const rand = mulberry32(1319);
  for (let i = 0; i < 18; i++) {
    const bx = 14 + (i / 17) * 100 + (rand() - 0.5) * 6;
    const tipX = bx + (rand() - 0.5) * 28;
    const tipY = 12 + rand() * 34;
    const baseW = 4 + rand() * 4;

    const grad = cCtx.createLinearGradient(bx, h, tipX, tipY);
    grad.addColorStop(0, '#2a4d24');
    grad.addColorStop(0.55, '#4c8036');
    grad.addColorStop(1, '#84b852');

    cCtx.fillStyle = grad;
    cCtx.beginPath();
    cCtx.moveTo(bx - baseW, h);
    cCtx.quadraticCurveTo((bx + tipX) * 0.5 - 3, (h + tipY) * 0.5, tipX, tipY);
    cCtx.quadraticCurveTo((bx + tipX) * 0.5 + 3, (h + tipY) * 0.5, bx + baseW, h);
    cCtx.closePath();
    cCtx.fill();

    aCtx.fillStyle = '#ffffff';
    aCtx.beginPath();
    aCtx.moveTo(bx - baseW, h);
    aCtx.quadraticCurveTo((bx + tipX) * 0.5 - 3, (h + tipY) * 0.5, tipX, tipY);
    aCtx.quadraticCurveTo((bx + tipX) * 0.5 + 3, (h + tipY) * 0.5, bx + baseW, h);
    aCtx.closePath();
    aCtx.fill();
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const alphaMap = new THREE.CanvasTexture(alphaCanvas);
  return { map, alphaMap };
}

function createWaterfallMistTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, 'rgba(235, 248, 255, 0.58)');
  grad.addColorStop(0.5, 'rgba(210, 238, 250, 0.24)');
  grad.addColorStop(1, 'rgba(200, 230, 250, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Manages the connected 4,000m Horizon / 2,400m Playable 5-Region Leonida Open World:
 * - Exact disk PBR texture prefixes + full disposePbrTextureSet() & CanvasTexture disposal
 * - Animates hydrated tower-crane.glb cleanly (hiding duplicate procedural jibGroup)
 * - Uses WORLD.beachShoreline for coastal shoreline grading
 * - Safe shared cache reference tracking (never disposes window.__glbAssetCache textures)
 */
export class RegionManager {
  constructor(scene, physicsWorld, { maxAnisotropy = 8, oceanSystem = null, deferBuild = false } = {}) {
    this.scene = scene;
    this.physicsWorld = physicsWorld;
    this.maxAnisotropy = maxAnisotropy;
    this.oceanSystem = oceanSystem || (typeof window !== 'undefined' ? window.__oceanSystem : null);
    this._physicsBodies = [];
    this._cullableGroups = [];
    this._meadowTimeUniform = { value: 0 };
    this._disposed = false;
    this._deferredBuild = deferBuild;
    this._buildChunks = null;
    this._buildChunkIndex = 0;

    this.group = new THREE.Group();
    this.group.name = 'Leonida5RegionWorld';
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
    this.neonMaterials = [];
    this.windsock = null;
    this.cranes = [];
    this._craneHydrationSlots = [];
    this._broadleafTransforms = [];
    this._cypressTransforms = [];
    this._fernTransforms = [];
    this._benchTransforms = [];
    this._barricadeTransforms = [];
    this._proceduralBenchGroups = [];
    this._proceduralBarricadeGroups = [];
    this._hydratedDisposables = [];
    this._pbrBundles = [];

    this.canyonWaterNormal = null;
    this.waterfallMat = null;
    this.waterfallMistSprites = [];
    this.dustDevils = [];
    this.tumbleweeds = [];
    this._mansionPools = [];
    this._desertRamps = [];
    this._fireLookout = { x: -885, z: -945, baseY: 54.0, deckY: 66.0 };

    this.causewayDeckY = 10.5;
    this.suspensionBridgeY = 21.5;

    this._highwaySegments = [
      { ax: -820, az: -480, bx: -145, bz: -480, w: 18, ya: 0, yb: 0 },
      { ax: -820, az: -480, bx: -820, bz: 640, w: 18, ya: 0, yb: 0 },
      { ax: -820, az: 640, bx: 560, bz: 640, w: 18, ya: 0, yb: 0 },
      { ax: -145, az: -480, bx: -145, bz: -270, w: 18, ya: 0, yb: 0 },
      { ax: -145, az: 270, bx: -145, bz: 640, w: 18, ya: 0, yb: 0 },
      { ax: 0, az: 125, bx: 0, bz: 320, w: 18, ya: 0, yb: 0 },
      { ax: 0, az: -140, bx: 0, bz: -125, w: 18, ya: 0, yb: 0 },
      { ax: 0, az: 320, bx: 560, bz: 320, w: 14, ya: 0, yb: 0 },
      { ax: 560, az: 640, bx: 560, bz: 320, w: 14, ya: 0, yb: 0 },
    ];

    this._starlightRoadSegments = [
      { ax: -340, az: 60, bx: -470, bz: 85, w: 11, ya: 0, yb: 9.5 },
      { ax: -470, az: 85, bx: -600, bz: 110, w: 12, ya: 9.5, yb: 16.5 },
      { ax: -600, az: 110, bx: -710, bz: 65, w: 11, ya: 16.5, yb: 11.0 },
      { ax: -710, az: 65, bx: -820, bz: 55, w: 11, ya: 11.0, yb: 0 },
      { ax: -470, az: 85, bx: -500, bz: -95, w: 10, ya: 9.5, yb: 14.5 },
      { ax: -600, az: 110, bx: -580, bz: 265, w: 10, ya: 16.5, yb: 13.5 },
    ];

    this._mountainTrailSegments = [
      { ax: -520, az: -480, bx: -500, bz: -620, w: 8.5, ya: 0, yb: 9.5 },
      { ax: -500, az: -620, bx: -635, bz: -665, w: 8.5, ya: 9.5, yb: 16.5 },
      { ax: -635, az: -665, bx: -685, bz: -740, w: 8.5, ya: 16.5, yb: 21.5 },
      { ax: -765, az: -740, bx: -875, bz: -765, w: 8.5, ya: 21.5, yb: 30.0 },
      { ax: -875, az: -765, bx: -775, bz: -875, w: 8.5, ya: 30.0, yb: 44.0 },
      { ax: -775, az: -875, bx: -885, bz: -945, w: 9.5, ya: 44.0, yb: 54.0 },
      { ax: -885, az: -945, bx: -960, bz: -960, w: 8.5, ya: 54.0, yb: 72.0 },
      { ax: -635, az: -665, bx: -495, bz: -760, w: 8.0, ya: 16.5, yb: 30.0 },
      { ax: -495, az: -760, bx: -610, bz: -835, w: 8.0, ya: 30.0, yb: 46.0 },
      { ax: -610, az: -835, bx: -560, bz: -920, w: 8.5, ya: 46.0, yb: 64.0 },
    ];

    this._desertTrailSegments = [
      { ax: -460, az: 640, bx: -460, bz: 820, w: 12, ya: 0, yb: 0.4 },
      { ax: -460, az: 820, bx: -140, bz: 910, w: 10, ya: 0.4, yb: 1.5 },
      { ax: -140, az: 910, bx: 280, bz: 880, w: 10, ya: 1.5, yb: 1.8 },
      { ax: 280, az: 880, bx: 560, bz: 640, w: 10, ya: 1.8, yb: 0 },
    ];

    this._padFlattens = [
      { x: -600, z: 110, rInner: 36, rOuter: 56, y: 16.5 },
      { x: -500, z: -105, rInner: 28, rOuter: 46, y: 14.5 },
      { x: -580, z: 270, rInner: 28, rOuter: 46, y: 13.5 },
      { x: -705, z: -45, rInner: 26, rOuter: 44, y: 12.5 },
      { x: -455, z: 205, rInner: 26, rOuter: 44, y: 11.0 },
      { x: -885, z: -945, rInner: 26, rOuter: 48, y: 54.0 },
      { x: -960, z: -960, rInner: 22, rOuter: 44, y: 72.0 },
      { x: -560, z: -920, rInner: 24, rOuter: 46, y: 64.0 },
      { x: -460, z: 820, rInner: 175, rOuter: 215, y: 0.4 },
      { x: 104, z: 668, rInner: 64, rOuter: 92, y: 0.0 },
    ];

    this._disposables = [];

    if (!this._deferredBuild) {
      this._buildTextures();
      this._buildSculptedRegionsTerrain();
      this._buildTransitional4000mSkirt();
      this._buildHighwayLoopAndConnectors();
      this._buildDowntownRooftopsAndCauseway();
      this._buildStarlightHillsRegion();
      this._buildMountLeonidaRegion();
      this._buildRedrockDesertRegion();
      this._buildOceanDriveSouthExtension();
      this._buildExpanded2400Perimeter();
    }

    if (typeof window !== 'undefined') {
      window.__regionManager = this;
    }

    this._hydrationStarted = false;
  }

  buildNextChunk() {
    if (!this._deferredBuild || this._disposed) return true;
    if (!this._buildChunks) {
      this._buildChunks = [
        () => this._buildTextures(),
        () => this._buildSculptedRegionsTerrain(),
        () => this._buildTransitional4000mSkirt(),
        () => this._buildHighwayLoopAndConnectors(),
        () => this._buildDowntownRooftopsAndCauseway(),
        () => this._buildStarlightHillsRegion(),
        () => this._buildMountLeonidaRegion(),
        () => this._buildRedrockDesertRegion(),
        () => this._buildOceanDriveSouthExtension(),
        () => this._buildExpanded2400Perimeter(),
      ];
    }
    if (this._buildChunkIndex >= this._buildChunks.length) return true;
    this._buildChunks[this._buildChunkIndex++]();
    return this._buildChunkIndex >= this._buildChunks.length;
  }

  _addBody(body) {
    if (!body || !this.physicsWorld) return body;
    this.physicsWorld.addBody(body);
    this._physicsBodies.push(body);
    return body;
  }

  _registerCullable(obj, x, z, bounds = null) {
    if (!obj) return;
    let minX = x;
    let maxX = x;
    let minZ = z;
    let maxZ = z;
    if (bounds) {
      minX = bounds.minX;
      maxX = bounds.maxX;
      minZ = bounds.minZ;
      maxZ = bounds.maxZ;
    } else {
      const box = new THREE.Box3().setFromObject(obj);
      if (!box.isEmpty()) {
        minX = box.min.x;
        maxX = box.max.x;
        minZ = box.min.z;
        maxZ = box.max.z;
      }
    }
    this._cullableGroups.push({ obj, x, z, minX, maxX, minZ, maxZ });
  }

  updateChunkCulling(focusPos, radiusSq) {
    if (!focusPos || !this._cullableGroups.length) return;
    const fx = focusPos.x;
    const fz = focusPos.z;
    for (let i = 0; i < this._cullableGroups.length; i++) {
      const g = this._cullableGroups[i];
      const nx = fx < g.minX ? g.minX : fx > g.maxX ? g.maxX : fx;
      const nz = fz < g.minZ ? g.minZ : fz > g.maxZ ? g.maxZ : fz;
      const dx = nx - fx;
      const dz = nz - fz;
      g.obj.visible = dx * dx + dz * dz <= radiusSq;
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

    const r = Math.max(0.28, Math.min(1.8, Math.min(halfW, halfD)));
    const step = Math.max(1.0, r * 1.9);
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

  _registerRotatedBoxCollider(centerX, centerZ, halfW, halfD, yaw) {
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    if (Math.abs(sinY) < 0.08) {
      this._registerBoxCollider(centerX, centerZ, halfW, halfD);
      return;
    }
    if (Math.abs(cosY) < 0.08) {
      this._registerBoxCollider(centerX, centerZ, halfD, halfW);
      return;
    }

    const r = Math.max(0.45, Math.min(1.6, Math.min(halfW, halfD)));
    const step = Math.max(1.1, r * 1.8);
    const toWorld = (lx, lz) => ({
      x: centerX + lx * cosY + lz * sinY,
      z: centerZ - lx * sinY + lz * cosY,
    });

    const ix = Math.max(0, halfW - r);
    const iz = Math.max(0, halfD - r);
    for (let lz = -iz; lz <= iz + 0.01; lz += step) {
      const pL = toWorld(-ix, lz);
      const pR = toWorld(ix, lz);
      this.obstacles.push({ x: pL.x, z: pL.z, radius: r });
      this.obstacles.push({ x: pR.x, z: pR.z, radius: r });
    }
    for (let lx = -ix + step; lx < ix - 0.01; lx += step) {
      const pF = toWorld(lx, -iz);
      const pB = toWorld(lx, iz);
      this.obstacles.push({ x: pF.x, z: pF.z, radius: r });
      this.obstacles.push({ x: pB.x, z: pB.z, radius: r });
    }
  }

  _buildTextures() {
    this.asphaltTex = loadPbrTextureSet('stage11/tire_worn_asphalt', this.maxAnisotropy, 18, 90);
    this.weatheredAsphaltTex = loadPbrTextureSet('ultra/weathered_asphalt', this.maxAnisotropy, 12, 36);
    this.concreteTex = loadPbrTextureSet('stage11/coastal_seawall_concrete', this.maxAnisotropy, 10, 10);
    this.stuccoTex = loadPbrTextureSet('ultra/art_deco_stucco', this.maxAnisotropy, 4, 4);
    this.marbleTex = loadPbrTextureSet('ultra/sidewalk_paving', this.maxAnisotropy, 8, 8);
    this.brickTex = loadPbrTextureSet('ultra/brick_wall', this.maxAnisotropy, 6, 6);
    this.woodTex = loadPbrTextureSet('ultra/weathered_teak', this.maxAnisotropy, 6, 36);
    this.grassTex = loadPbrTextureSet('stage11/lush_meadow_grass', this.maxAnisotropy, 44, 44);
    this.sandTex = loadPbrTextureSet('ultra/tropical_seabed_sand', this.maxAnisotropy, 56, 34);
    this.canyonRockTex = loadPbrTextureSet('ultra/mountain_cliff_rock', this.maxAnisotropy, 36, 36);
    this.glassFacadeTex = loadPbrTextureSet('stage11/glass_steel_facade', this.maxAnisotropy, 4, 4);
    this.meadowBladeTex = createMeadowBladeTextures();
    this.mistTex = createWaterfallMistTexture();
    this.canyonWaterNormal = createWaterNormalMap();
    this.canyonWaterNormal.repeat.set(8, 34);
    this.canyonWaterNormal.needsUpdate = true;
    this.mansionWinTex = createFacadeWindowTextures({
      cols: 6,
      rows: 2,
      frameColor: '#252c3b',
      seed: 902,
    });

    this._pbrBundles.push(
      this.asphaltTex,
      this.weatheredAsphaltTex,
      this.concreteTex,
      this.stuccoTex,
      this.marbleTex,
      this.brickTex,
      this.woodTex,
      this.grassTex,
      this.sandTex,
      this.canyonRockTex,
      this.glassFacadeTex,
      this.mansionWinTex
    );
    this._disposables.push(this.mistTex, this.canyonWaterNormal);
  }

  getTerrainHeight(x, z) {
    if (x > 54 && z < -125) {
      return Math.max(-4.0, -0.24 - (x - 54) * 0.16);
    }
    const shorelineX = WORLD.beachShoreline ?? (WORLD.waterlineX - 3.0);
    if (x > shorelineX && z >= -125 && z < 280) {
      return Math.max(-4.2, -0.22 - (x - shorelineX) * 0.18);
    }

    let rawH = 0.0;

    if (x < -335 && z < -260) {
      const mWeight = smoothstep(-335, -455, x) * smoothstep(-260, -395, z);
      const peak1 = 84 * Math.exp(-((x + 960) ** 2 + (z + 960) ** 2) / (2 * 185 * 185));
      const peak2 = 66 * Math.exp(-((x + 560) ** 2 + (z + 920) ** 2) / (2 * 165 * 165));
      const peak3 = 52 * Math.exp(-((x + 885) ** 2 + (z + 945) ** 2) / (2 * 130 * 130));
      const foothills = 24 * fbm2D((x + 1200) * 0.0045, (z + 1200) * 0.0045, 4);
      const ridgeNoise = 14 * fbm2D((x + 300) * 0.009, (z + 500) * 0.009, 3);
      let mtn = peak1 + peak2 + peak3 + foothills + ridgeNoise;

      const gorgeCenterX = -725 + Math.sin(z * 0.012) * 26;
      const gorgeDist = Math.abs(x - gorgeCenterX);
      const gorgeSpan = smoothstep(-490, -560, z) * smoothstep(-1150, -1040, z);
      const gorgeMask = (1.0 - smoothstep(14, 48, gorgeDist)) * gorgeSpan;
      mtn = THREE.MathUtils.lerp(mtn, -2.2, gorgeMask);

      rawH += mtn * mWeight;
    }

    if (x < -335 && z >= -320 && z <= 440) {
      const hWeight =
        smoothstep(-335, -445, x) *
        smoothstep(-320, -210, z) *
        (1.0 - smoothstep(280, 440, z));
      const roll =
        16.5 * fbm2D((x + 900) * 0.0042, (z + 400) * 0.0042, 3) +
        9.0 * Math.exp(-((x + 600) ** 2 + (z - 110) ** 2) / (2 * 180 * 180));
      rawH += roll * hWeight;
    }

    if (z > 280) {
      const urbanMask = x >= -335 && x <= 190 ? smoothstep(335, 440, z) : smoothstep(280, 430, z);
      const dunes =
        5.8 * Math.sin(x * 0.018 + z * 0.011) * 0.5 +
        7.5 * fbm2D((x + 1200) * 0.0055, (z + 400) * 0.0055, 4);
      const mesa1 =
        28 *
        smoothstep(145, 72, Math.hypot(x - 360, z - 870)) *
        (0.75 + 0.25 * valueNoise2D(x * 0.02, z * 0.02));
      const mesa2 =
        24 *
        smoothstep(130, 62, Math.hypot(x + 860, z - 920)) *
        (0.75 + 0.25 * valueNoise2D(x * 0.025, z * 0.025));
      const mesa3 =
        20 *
        smoothstep(115, 58, Math.hypot(x - 760, z - 940));
      rawH += (Math.max(0, dunes) + mesa1 + mesa2 + mesa3) * urbanMask;
    }

    for (let i = 0; i < this._padFlattens.length; i++) {
      const pad = this._padFlattens[i];
      const d = Math.hypot(x - pad.x, z - pad.z);
      if (d < pad.rOuter) {
        const w = 1.0 - smoothstep(pad.rInner, pad.rOuter, d);
        rawH = THREE.MathUtils.lerp(rawH, pad.y, w);
      }
    }

    const gradeSegments = (segs, shoulder) => {
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i];
        const res = distToSegment(x, z, s.ax, s.az, s.bx, s.bz);
        const halfW = s.w * 0.5 + 1.5;
        if (res.dist < halfW + shoulder) {
          const targetY = THREE.MathUtils.lerp(s.ya, s.yb, res.t);
          const w = 1.0 - smoothstep(halfW, halfW + shoulder, res.dist);
          rawH = THREE.MathUtils.lerp(rawH, targetY, w);
        }
      }
    };

    gradeSegments(this._highwaySegments, 16);
    gradeSegments(this._starlightRoadSegments, 11);
    gradeSegments(this._mountainTrailSegments, 9);
    gradeSegments(this._desertTrailSegments, 8);

    return rawH;
  }

  _buildSculptedRegionsTerrain() {
    this._createTerrainTile({
      name: 'MountLeonidaTerrain',
      minX: -1200,
      maxX: -300,
      minZ: -1200,
      maxZ: -280,
      segX: 120,
      segZ: 120,
      physStep: 16,
      texture: this.grassTex,
      colorFn: (x, y, z, out) => {
        const n = fbm2D(x * 0.02, z * 0.02, 2);
        if (y < 0.2) {
          out.setRGB(0.24, 0.21, 0.16);
        } else if (y < 18) {
          out.setRGB(0.32 + n * 0.08, 0.56 + n * 0.1, 0.32);
        } else if (y < 42) {
          const t = (y - 18) / 24;
          out.setRGB(
            THREE.MathUtils.lerp(0.34, 0.46, t),
            THREE.MathUtils.lerp(0.54, 0.45, t),
            THREE.MathUtils.lerp(0.32, 0.4, t)
          );
        } else {
          out.setRGB(0.5 + n * 0.1, 0.49 + n * 0.1, 0.48 + n * 0.1);
        }
      },
    });

    this._createTerrainTile({
      name: 'StarlightHillsTerrain',
      minX: -1200,
      maxX: -300,
      minZ: -280,
      maxZ: 280,
      segX: 100,
      segZ: 88,
      physStep: 16,
      texture: this.grassTex,
      colorFn: (x, y, z, out) => {
        const n = fbm2D(x * 0.015, z * 0.015, 2);
        out.setRGB(0.36 + n * 0.08, 0.62 + n * 0.1, 0.36 + n * 0.06);
      },
    });

    this._createTerrainTile({
      name: 'RedrockDesertTerrain',
      minX: -1200,
      maxX: 1200,
      minZ: 280,
      maxZ: 1192,
      segX: 160,
      segZ: 86,
      physStep: 40,
      forceNz: 57,
      texture: this.canyonRockTex,
      colorFn: (x, y, z, out) => {
        const n = fbm2D(x * 0.016, z * 0.016, 2);
        if (y > 9.5) {
          const band = Math.sin(y * 1.4) * 0.05;
          out.setRGB(0.76 + band, 0.38 + band * 0.6, 0.24 + band * 0.4);
        } else {
          out.setRGB(0.84 + n * 0.1, 0.54 + n * 0.08, 0.34 + n * 0.05);
        }
      },
    });

    const desertEdgeStrip = new THREE.Mesh(
      new THREE.PlaneGeometry(2400, 12),
      new THREE.MeshStandardMaterial({
        map: this.canyonRockTex.map,
        normalMap: this.canyonRockTex.normalMap,
        color: '#b86842',
        roughness: 0.94,
      })
    );
    desertEdgeStrip.rotation.x = -Math.PI / 2;
    desertEdgeStrip.position.set(0, 0.0, 1196);
    desertEdgeStrip.receiveShadow = true;
    this.group.add(desertEdgeStrip);

    const northApron = new THREE.Mesh(
      new THREE.PlaneGeometry(354, 920),
      new THREE.MeshStandardMaterial({
        map: this.grassTex.map,
        normalMap: this.grassTex.normalMap,
        color: '#4e7e46',
        roughness: 0.92,
        polygonOffset: true,
        polygonOffsetFactor: 3,
        polygonOffsetUnits: 3,
      })
    );
    northApron.rotation.x = -Math.PI / 2;
    northApron.position.set(-123, -0.02, -740);
    northApron.receiveShadow = true;
    this.group.add(northApron);

    const northFlatBody = new CANNON.Body({ mass: 0 });
    northFlatBody.addShape(new CANNON.Box(new CANNON.Vec3(177, 1, 460)));
    northFlatBody.position.set(-123, -1.02, -740);
    this._addBody(northFlatBody);
  }

  _buildTransitional4000mSkirt() {
    const skirtMatDesert = new THREE.MeshStandardMaterial({
      map: this.sandTex.map,
      color: '#a86440',
      roughness: 0.95,
    });
    const skirtMatMtn = new THREE.MeshStandardMaterial({
      map: this.grassTex.map,
      color: '#466b46',
      roughness: 0.94,
    });
    const bayHorizonMat = this.oceanSystem?.createWaterMaterial
      ? this.oceanSystem.createWaterMaterial({ isRiver: false })
      : new THREE.MeshPhysicalMaterial({ color: '#0c5e8a', roughness: 0.14, metalness: 0.12, transparent: true, opacity: 0.94 });

    const addSkirt = (cx, cz, w, d, mat, baseH = 0) => {
      const geo = new THREE.PlaneGeometry(w, d, 24, 16);
      geo.rotateX(-Math.PI / 2);
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const wx = cx + pos.getX(i);
        const wz = cz + pos.getZ(i);
        const edgeFade = smoothstep(1180, 1480, Math.max(Math.abs(wx), Math.abs(wz)));
        const h = baseH * edgeFade + fbm2D(wx * 0.004, wz * 0.004, 3) * baseH * 0.65 * edgeFade;
        pos.setY(i, h);
      }
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(cx, -0.1, cz);
      mesh.receiveShadow = true;
      this.group.add(mesh);
      this._disposables.push(geo);
    };

    addSkirt(0, 1600, 4000, 800, skirtMatDesert, 18);
    addSkirt(-1600, -860, 800, 2280, skirtMatMtn, 54);
    addSkirt(-1600, 740, 800, 920, skirtMatDesert, 18);
    addSkirt(-750, -1600, 900, 800, skirtMatMtn, 46);
    addSkirt(-123, -1600, 354, 800, skirtMatMtn, 1.8);

    const northSeaGeo = new THREE.PlaneGeometry(1946, 800, 16, 8);
    northSeaGeo.rotateX(-Math.PI / 2);
    const northSea = new THREE.Mesh(northSeaGeo, bayHorizonMat);
    northSea.position.set(1027, -0.24, -1600);
    this.group.add(northSea);

    this._disposables.push(skirtMatDesert, skirtMatMtn, northSeaGeo);
  }

  _createTerrainTile({ name, minX, maxX, minZ, maxZ, segX, segZ, physStep, forceNz = null, texture, colorFn }) {
    const width = maxX - minX;
    const depth = maxZ - minZ;
    const geo = new THREE.PlaneGeometry(width, depth, segX, segZ);
    geo.rotateX(-Math.PI / 2);

    const cx = (minX + maxX) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const tmpCol = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const wx = cx + pos.getX(i);
      const wz = cz + pos.getZ(i);
      const wy = this.getTerrainHeight(wx, wz);
      pos.setY(i, wy);
      colorFn(wx, wy, wz, tmpCol);
      colors[i * 3] = tmpCol.r;
      colors[i * 3 + 1] = tmpCol.g;
      colors[i * 3 + 2] = tmpCol.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
      map: texture.map,
      normalMap: texture.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      vertexColors: true,
      roughness: 0.94,
      metalness: 0.02,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = name;
    mesh.position.set(cx, 0, cz);
    mesh.receiveShadow = true;
    this.group.add(mesh);
    this._disposables.push(geo, mat);

    const nx = Math.round(width / physStep);
    const nz = forceNz !== null ? forceNz : Math.round(depth / physStep);
    const matrix = [];
    for (let ix = 0; ix <= nx; ix++) {
      const col = [];
      const wx = minX + ix * physStep;
      for (let iz = 0; iz <= nz; iz++) {
        const wz = maxZ - iz * physStep;
        col.push(this.getTerrainHeight(wx, wz));
      }
      matrix.push(col);
    }

    const hfShape = new CANNON.Heightfield(matrix, { elementSize: physStep });
    const hfBody = new CANNON.Body({ mass: 0 });
    hfBody.addShape(hfShape);
    hfBody.position.set(minX, 0, maxZ);
    hfBody.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    this._addBody(hfBody);
  }

  _computeOpenGuardrailRanges(seg, side, openings) {
    const dx = seg.bx - seg.ax;
    const dz = seg.bz - seg.az;
    const len = Math.hypot(dx, dz);
    if (len < 12) return [];
    const dirX = dx / len;
    const dirZ = dz / len;
    const nx = Math.cos(Math.atan2(dx, dz));
    const nz = -Math.sin(Math.atan2(dx, dz));
    const halfW = seg.w * 0.5 + 0.65;

    const gaps = [
      [0, 14],
      [len - 14, len],
    ];

    for (const op of openings) {
      const proj = (op.x - seg.ax) * dirX + (op.z - seg.az) * dirZ;
      if (proj < -16 || proj > len + 16) continue;
      const perp = (op.x - seg.ax) * nx + (op.z - seg.az) * nz;
      const sideSign = side;
      const distToSide = Math.abs(perp - sideSign * halfW);
      if (op.bothSides || distToSide < 22 || Math.sign(perp) === sideSign || Math.abs(perp) < 12) {
        const halfGap = op.halfGap || 14;
        gaps.push([proj - halfGap, proj + halfGap]);
      }
    }

    gaps.sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const g of gaps) {
      const clamped = [Math.max(0, g[0]), Math.min(len, g[1])];
      if (clamped[1] <= clamped[0]) continue;
      if (!merged.length || clamped[0] > merged[merged.length - 1][1]) {
        merged.push(clamped);
      } else {
        merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], clamped[1]);
      }
    }

    const ranges = [];
    let cursor = 0;
    for (const [g0, g1] of merged) {
      if (g0 - cursor > 8) {
        ranges.push([cursor, g0]);
      }
      cursor = Math.max(cursor, g1);
    }
    if (len - cursor > 8) {
      ranges.push([cursor, len]);
    }
    return ranges;
  }

  _buildHighwayLoopAndConnectors() {
    const highwayMat = new THREE.MeshStandardMaterial({
      map: this.asphaltTex.map,
      roughnessMap: this.asphaltTex.roughnessMap,
      normalMap: this.asphaltTex.normalMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughness: 0.92,
      metalness: 0.05,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    const secondaryRoadMat = new THREE.MeshStandardMaterial({
      map: this.weatheredAsphaltTex.map,
      roughnessMap: this.weatheredAsphaltTex.roughnessMap,
      normalMap: this.weatheredAsphaltTex.normalMap,
      normalScale: new THREE.Vector2(0.7, 0.7),
      roughness: 0.94,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    const centerLineMat = new THREE.MeshBasicMaterial({ color: '#f5b832' });
    const laneLineMat = new THREE.MeshBasicMaterial({ color: '#e6ebf2' });
    const guardrailMat = new THREE.MeshStandardMaterial({ color: '#9ea8b6', roughness: 0.42, metalness: 0.75 });
    const postMat = new THREE.MeshStandardMaterial({ color: '#39414e', roughness: 0.5, metalness: 0.7 });
    const poleMat = new THREE.MeshStandardMaterial({ color: '#272f3b', roughness: 0.38, metalness: 0.8 });
    const sodiumMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.45, 1.02, 0.58) });

    const railPostGeo = new THREE.BoxGeometry(0.14, 0.82, 0.14);
    const poleGeo = new THREE.CylinderGeometry(0.08, 0.12, 7.2, 8);
    const lampHeadGeo = new THREE.BoxGeometry(0.9, 0.18, 0.32);

    const centerLineMatrices = [];
    const laneDashMatrices = [];
    const railBeamMatrices = [];
    const railPostMatrices = [];
    const poleMatrices = [];
    const lampHeadMatrices = [];
    const dummy = new THREE.Object3D();

    const highwayOpenings = [
      { x: -820, z: -480, halfGap: 18, bothSides: true },
      { x: -145, z: -480, halfGap: 18, bothSides: true },
      { x: -520, z: -480, halfGap: 16, bothSides: true },
      { x: -820, z: 55, halfGap: 16, bothSides: true },
      { x: -820, z: 640, halfGap: 18, bothSides: true },
      { x: -460, z: 640, halfGap: 18, bothSides: true },
      { x: -145, z: 640, halfGap: 18, bothSides: true },
      { x: 80, z: 640, halfGap: 24, bothSides: true },
      { x: 560, z: 640, halfGap: 18, bothSides: true },
      { x: 560, z: 320, halfGap: 18, bothSides: true },
      { x: 0, z: 320, halfGap: 18, bothSides: true },
      { x: -145, z: -310, halfGap: 18, bothSides: true },
      { x: -145, z: -270, halfGap: 16, bothSides: true },
      { x: -145, z: 270, halfGap: 16, bothSides: true },
      { x: 0, z: 125, halfGap: 16, bothSides: true },
      { x: 0, z: -140, halfGap: 16, bothSides: true },
      { x: 0, z: -125, halfGap: 16, bothSides: true },
    ];

    const buildRoadStrip = (seg, isHighway = true, overrideMat = null) => {
      const dx = seg.bx - seg.ax;
      const dz = seg.bz - seg.az;
      const len = Math.hypot(dx, dz);
      const yaw = Math.atan2(dx, dz);
      const steps = Math.max(4, Math.ceil(len / 14));
      const halfW = seg.w * 0.5;

      const positions = [];
      const uvs = [];
      const indices = [];

      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const cx = THREE.MathUtils.lerp(seg.ax, seg.bx, t);
        const cz = THREE.MathUtils.lerp(seg.az, seg.bz, t);
        const cy = THREE.MathUtils.lerp(seg.ya, seg.yb, t) + 0.055;

        const nx = Math.cos(yaw);
        const nz = -Math.sin(yaw);

        positions.push(cx - nx * halfW, cy, cz - nz * halfW);
        positions.push(cx + nx * halfW, cy, cz + nz * halfW);
        uvs.push(0, (t * len) / 14, 1, (t * len) / 14);

        if (i < steps) {
          const row = i * 2;
          indices.push(row, row + 2, row + 1, row + 1, row + 2, row + 3);
        }
      }

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(indices);
      geo.computeVertexNormals();

      const mesh = new THREE.Mesh(geo, overrideMat || (isHighway ? highwayMat : secondaryRoadMat));
      mesh.receiveShadow = true;
      this.group.add(mesh);
      this._disposables.push(geo);

      if (!overrideMat) {
        const pitch = Math.atan2(seg.yb - seg.ya, len);
        const midX = (seg.ax + seg.bx) * 0.5;
        const midZ = (seg.az + seg.bz) * 0.5;
        const midY = (seg.ya + seg.yb) * 0.5 + 0.065;
        const nx = Math.cos(yaw);
        const nz = -Math.sin(yaw);
        const dirX = dx / len;
        const dirZ = dz / len;

        dummy.rotation.order = 'YXZ';
        dummy.rotation.set(-Math.PI / 2 - pitch, yaw, 0);
        for (const off of [-0.18, 0.18]) {
          dummy.position.set(midX + nx * off, midY, midZ + nz * off);
          dummy.scale.set(1, len, 1);
          dummy.updateMatrix();
          centerLineMatrices.push(dummy.matrix.clone());
        }

        if (isHighway && seg.w >= 16) {
          const dashCount = Math.floor(len / 12);
          dummy.rotation.order = 'YXZ';
          dummy.rotation.set(-Math.PI / 2 - pitch, yaw, 0);
          dummy.scale.set(1, 1, 1);
          for (let d = 0; d < dashCount; d++) {
            const dt = (d + 0.5) / dashCount;
            const lx = THREE.MathUtils.lerp(seg.ax, seg.bx, dt);
            const lz = THREE.MathUtils.lerp(seg.az, seg.bz, dt);
            const ly = THREE.MathUtils.lerp(seg.ya, seg.yb, dt) + 0.07;
            for (const laneOff of [-4.2, 4.2]) {
              dummy.position.set(lx + nx * laneOff, ly, lz + nz * laneOff);
              dummy.updateMatrix();
              laneDashMatrices.push(dummy.matrix.clone());
            }
          }
        }

        if (isHighway) {
          for (const side of [-1, 1]) {
            const ranges = this._computeOpenGuardrailRanges(seg, side, highwayOpenings);
            for (const [d0, d1] of ranges) {
              const subLen = d1 - d0;
              const subMidD = (d0 + d1) * 0.5;
              const tMid = subMidD / len;
              const rx = seg.ax + dirX * subMidD + nx * side * (halfW + 0.65);
              const rz = seg.az + dirZ * subMidD + nz * side * (halfW + 0.65);
              const ry = THREE.MathUtils.lerp(seg.ya, seg.yb, tMid) + 0.615;

              dummy.rotation.order = 'YXZ';
              dummy.rotation.set(-pitch, yaw, 0);
              dummy.position.set(rx, ry, rz);
              dummy.scale.set(1, 1, subLen);
              dummy.updateMatrix();
              railBeamMatrices.push(dummy.matrix.clone());

              const railBody = new CANNON.Body({ mass: 0 });
              railBody.addShape(new CANNON.Box(new CANNON.Vec3(0.16, 0.45, subLen * 0.5)));
              railBody.position.set(rx, ry, rz);
              railBody.quaternion.setFromEuler(-pitch, yaw, 0, 'YXZ');
              this._addBody(railBody);

              this._registerRotatedBoxCollider(rx, rz, 0.22, subLen * 0.5, yaw);

              const postSteps = Math.max(2, Math.floor(subLen / 18));
              for (let p = 0; p <= postSteps; p++) {
                const pd = d0 + (subLen * p) / postSteps;
                const pt = pd / len;
                const px = seg.ax + dirX * pd + nx * side * (halfW + 0.72);
                const pz = seg.az + dirZ * pd + nz * side * (halfW + 0.72);
                const py = THREE.MathUtils.lerp(seg.ya, seg.yb, pt);
                dummy.position.set(px, py + 0.4, pz);
                dummy.rotation.set(0, yaw, 0);
                dummy.scale.set(1, 1, 1);
                dummy.updateMatrix();
                railPostMatrices.push(dummy.matrix.clone());
              }
            }
          }

          const lightSteps = Math.max(2, Math.floor(len / 55));
          for (let l = 1; l < lightSteps; l++) {
            const lt = l / lightSteps;
            const side = l % 2 === 0 ? 1 : -1;
            const lx = THREE.MathUtils.lerp(seg.ax, seg.bx, lt) + nx * side * (halfW + 1.3);
            const lz = THREE.MathUtils.lerp(seg.az, seg.bz, lt) + nz * side * (halfW + 1.3);
            const ly = THREE.MathUtils.lerp(seg.ya, seg.yb, lt);

            dummy.position.set(lx, ly + 3.6, lz);
            dummy.rotation.set(0, yaw, 0);
            dummy.scale.set(1, 1, 1);
            dummy.updateMatrix();
            poleMatrices.push(dummy.matrix.clone());

            dummy.position.set(lx - nx * side * 0.5, ly + 7.1, lz - nz * side * 0.5);
            dummy.rotation.set(0, yaw + Math.PI / 2, 0);
            dummy.updateMatrix();
            lampHeadMatrices.push(dummy.matrix.clone());
          }
        }
      }
    };

    for (const seg of this._highwaySegments) {
      buildRoadStrip(seg, true, null);
    }
    for (const seg of this._starlightRoadSegments) {
      buildRoadStrip(seg, false, null);
    }

    const dirtMat = new THREE.MeshStandardMaterial({
      map: this.sandTex.map,
      normalMap: this.sandTex.normalMap,
      color: '#7a5d42',
      roughness: 0.94,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    for (const seg of this._mountainTrailSegments) {
      buildRoadStrip(seg, false, dirtMat);
    }
    const desertDirtMat = new THREE.MeshStandardMaterial({
      map: this.sandTex.map,
      normalMap: this.sandTex.normalMap,
      color: '#9c5c39',
      roughness: 0.95,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    for (const seg of this._desertTrailSegments) {
      buildRoadStrip(seg, false, desertDirtMat);
    }

    const centerLinesMesh = buildInstanced(new THREE.PlaneGeometry(0.14, 1.0), centerLineMat, centerLineMatrices);
    const laneDashesMesh = buildInstanced(new THREE.PlaneGeometry(0.14, 4.5), laneLineMat, laneDashMatrices);
    const railBeamsMesh = buildInstanced(new THREE.BoxGeometry(0.16, 0.28, 1.0), guardrailMat, railBeamMatrices, { castShadow: true });
    const rPosts = buildInstanced(railPostGeo, postMat, railPostMatrices, { castShadow: true });
    const lPoles = buildInstanced(poleGeo, poleMat, poleMatrices, { castShadow: true });
    const lHeads = buildInstanced(lampHeadGeo, sodiumMat, lampHeadMatrices);

    for (const m of [centerLinesMesh, laneDashesMesh, railBeamsMesh, rPosts, lPoles, lHeads]) {
      if (m) this.group.add(m);
    }

    const gantries = [
      { x: -145, z: -420, rotY: 0, title: 'MT LEONIDA', sub: 'NORTH INTERSTATE 95' },
      { x: -820, z: -120, rotY: 0, title: 'STARLIGHT HILLS', sub: 'LUXURY ESTATES EXIT' },
      { x: -480, z: 640, rotY: Math.PI / 2, title: 'REDROCK RT 66', sub: 'AIRSTRIP & OUTPOST' },
      { x: -145, z: 320, rotY: 0, title: 'VICE BEACH', sub: 'OCEAN DRIVE & HARBOR' },
    ];

    for (const g of gantries) {
      const grp = new THREE.Group();
      grp.position.set(g.x, 0, g.z);
      grp.rotation.y = g.rotY;

      for (const sx of [-10.2, 10.2]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 7.6, 8), guardrailMat);
        leg.position.set(sx, 3.8, 0);
        leg.castShadow = true;
        grp.add(leg);
        const legX = g.x + Math.cos(g.rotY) * sx;
        const legZ = g.z - Math.sin(g.rotY) * sx;
        this.obstacles.push({ x: legX, z: legZ, radius: 0.45 });

        const legBody = new CANNON.Body({ mass: 0 });
        legBody.addShape(new CANNON.Cylinder(0.24, 0.28, 7.6, 8));
        legBody.position.set(legX, 3.8, legZ);
        this._addBody(legBody);
      }
      const truss = new THREE.Mesh(new THREE.BoxGeometry(21.2, 0.75, 0.65), guardrailMat);
      truss.position.set(0, 7.3, 0);
      grp.add(truss);

      const signTex = createNeonSignTexture(g.title, {
        subtext: g.sub,
        color: '#46f59f',
        accentColor: '#ffe07d',
      });
      this._disposables.push(signTex);
      const signBoard = new THREE.Mesh(
        new THREE.BoxGeometry(9.6, 2.6, 0.25),
        new THREE.MeshBasicMaterial({ map: signTex })
      );
      signBoard.position.set(0, 7.4, 0.35);
      grp.add(signBoard);
      this.group.add(grp);
      this._registerCullable(grp, g.x, g.z);
    }
  }

  _buildDowntownRooftopsAndCauseway() {
    const helipadSites = [
      { x: -112, z: -30, y: 66.2 },
      { x: -182, z: -96, y: 86.2 },
      { x: -182, z: 96, y: 72.2 },
    ];
    const padMat = new THREE.MeshStandardMaterial({ color: '#2b323d', roughness: 0.65 });
    const hMarkMat = new THREE.MeshBasicMaterial({ color: '#ffd54f' });
    const beaconMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#3cf2ff').multiplyScalar(1.3) });

    for (const hs of helipadSites) {
      const pad = new THREE.Group();
      pad.position.set(hs.x, hs.y, hs.z);
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(6.8, 7.2, 0.35, 24), padMat);
      pad.add(disc);

      const ring = new THREE.Mesh(new THREE.RingGeometry(5.2, 5.7, 24), hMarkMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.2;
      pad.add(ring);

      const hBarL = new THREE.Mesh(new THREE.PlaneGeometry(0.65, 4.4), hMarkMat);
      hBarL.rotation.x = -Math.PI / 2;
      hBarL.position.set(-1.3, 0.2, 0);
      const hBarR = hBarL.clone();
      hBarR.position.x = 1.3;
      const hCross = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.65), hMarkMat);
      hCross.rotation.x = -Math.PI / 2;
      hCross.position.y = 0.2;
      pad.add(hBarL, hBarR, hCross);

      for (let a = 0; a < 8; a++) {
        const ang = (a / 8) * Math.PI * 2;
        const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.18, 6, 6), beaconMat);
        lamp.position.set(Math.cos(ang) * 6.4, 0.26, Math.sin(ang) * 6.4);
        pad.add(lamp);
      }
      this.group.add(pad);
      this._registerCullable(pad, hs.x, hs.z);
    }

    const craneMat = new THREE.MeshStandardMaterial({ color: '#e6a825', roughness: 0.48, metalness: 0.4 });
    const craneSites = [
      { x: -112, z: 28, y: 78 },
      { x: -262, z: -56, y: 92 },
    ];
    for (const cs of craneSites) {
      const craneGrp = new THREE.Group();
      const proceduralVisual = new THREE.Group();

      const mast = new THREE.Mesh(new THREE.BoxGeometry(1.4, 18, 1.4), craneMat);
      mast.position.set(cs.x + 5, cs.y + 9, cs.z - 5);
      proceduralVisual.add(mast);

      const jibGroup = new THREE.Group();
      jibGroup.position.set(cs.x + 5, cs.y + 18, cs.z - 5);
      const jib = new THREE.Mesh(new THREE.BoxGeometry(24, 1.1, 1.1), craneMat);
      jib.position.x = 6;
      const counter = new THREE.Mesh(new THREE.BoxGeometry(5.5, 1.6, 2.2), new THREE.MeshStandardMaterial({ color: '#454a54' }));
      counter.position.x = -6.5;
      const warnLight = new THREE.Mesh(
        new THREE.SphereGeometry(0.32, 6, 6),
        new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff3658').multiplyScalar(1.4) })
      );
      warnLight.position.set(17.8, 0.8, 0);
      jibGroup.add(jib, counter, warnLight);
      proceduralVisual.add(jibGroup);
      craneGrp.add(proceduralVisual);

      this.group.add(craneGrp);
      const craneEntry = { proceduralJib: jibGroup, hydratedTarget: null };
      this.cranes.push(craneEntry);
      this._craneHydrationSlots.push({
        group: craneGrp,
        proceduralVisual,
        craneEntry,
        pos: new THREE.Vector3(cs.x + 5, cs.y, cs.z - 5),
        targetSize: new THREE.Vector3(28, 22, 6),
      });
      this._registerCullable(craneGrp, cs.x, cs.z, {
        minX: cs.x - 16,
        maxX: cs.x + 26,
        minZ: cs.z - 16,
        maxZ: cs.z + 16,
      });
    }

    const bridgeZ = -310;
    const deckY = this.causewayDeckY;
    const concreteMat = new THREE.MeshStandardMaterial({
      map: this.concreteTex.map,
      normalMap: this.concreteTex.normalMap,
      color: '#cfd5df',
      roughness: 0.78,
    });
    const deckAsphaltMat = new THREE.MeshStandardMaterial({
      map: this.weatheredAsphaltTex.map,
      roughnessMap: this.weatheredAsphaltTex.roughnessMap,
      normalMap: this.weatheredAsphaltTex.normalMap,
      color: '#343943',
      roughness: 0.86,
    });
    const sodiumMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 1.0, 0.52) });
    const underPinkMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff38b8').multiplyScalar(1.35) });
    const underPurpleMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#9a42ff').multiplyScalar(1.35) });
    const poleMat = new THREE.MeshStandardMaterial({ color: '#242b36', roughness: 0.35, metalness: 0.8 });

    const causewayGrp = new THREE.Group();
    causewayGrp.name = 'MacArthurCausewayGroup';

    const buildBridgeRamp = (x0, x1, y0, y1) => {
      const span = Math.abs(x1 - x0);
      const midX = (x0 + x1) * 0.5;
      const midY = (y0 + y1) * 0.5;
      const slope = Math.atan2(y1 - y0, x1 - x0);
      const hyp = Math.hypot(span, y1 - y0);

      const rampMesh = new THREE.Mesh(new THREE.BoxGeometry(hyp, 0.8, 16), concreteMat);
      rampMesh.position.set(midX, midY - 0.4 * Math.cos(slope), bridgeZ);
      rampMesh.rotation.z = slope;
      rampMesh.receiveShadow = true;
      rampMesh.castShadow = true;
      causewayGrp.add(rampMesh);

      const roadTop = new THREE.Mesh(new THREE.PlaneGeometry(hyp, 14), deckAsphaltMat);
      roadTop.rotation.x = -Math.PI / 2;
      roadTop.position.set(midX, midY + 0.03, bridgeZ);
      roadTop.rotation.order = 'ZYX';
      roadTop.rotation.z = slope;
      causewayGrp.add(roadTop);

      const rampBody = new CANNON.Body({ mass: 0 });
      rampBody.addShape(new CANNON.Box(new CANNON.Vec3(hyp * 0.5, 0.4, 8)));
      rampBody.position.set(midX, midY - 0.4 * Math.cos(slope), bridgeZ);
      rampBody.quaternion.setFromEuler(0, 0, slope);
      this._addBody(rampBody);

      for (const sideZ of [-7.7, 7.7]) {
        const bMesh = new THREE.Mesh(new THREE.BoxGeometry(hyp, 0.95, 0.55), concreteMat);
        bMesh.position.set(midX, midY + 0.45, bridgeZ + sideZ);
        bMesh.rotation.z = slope;
        causewayGrp.add(bMesh);

        const bBody = new CANNON.Body({ mass: 0 });
        bBody.addShape(new CANNON.Box(new CANNON.Vec3(hyp * 0.5, 0.48, 0.28)));
        bBody.position.set(midX, midY + 0.45, bridgeZ + sideZ);
        bBody.quaternion.setFromEuler(0, 0, slope);
        this._addBody(bBody);
      }
    };

    buildBridgeRamp(-145, -35, 0, deckY);
    buildBridgeRamp(265, 372, deckY, 0.28);

    const spanLen = 300;
    const spanMidX = 115;
    const deck = new THREE.Mesh(new THREE.BoxGeometry(spanLen, 1.1, 16.6), concreteMat);
    deck.position.set(spanMidX, deckY - 0.55, bridgeZ);
    deck.castShadow = true;
    deck.receiveShadow = true;
    causewayGrp.add(deck);

    const deckRoad = new THREE.Mesh(new THREE.PlaneGeometry(spanLen, 14.4), deckAsphaltMat);
    deckRoad.rotation.x = -Math.PI / 2;
    deckRoad.position.set(spanMidX, deckY + 0.03, bridgeZ);
    deckRoad.receiveShadow = true;
    causewayGrp.add(deckRoad);

    for (const sideZ of [-7.7, 7.7]) {
      const barrier = new THREE.Mesh(new THREE.BoxGeometry(spanLen, 0.95, 0.55), concreteMat);
      barrier.position.set(spanMidX, deckY + 0.48, bridgeZ + sideZ);
      barrier.castShadow = true;
      causewayGrp.add(barrier);

      const bBody = new CANNON.Body({ mass: 0 });
      bBody.addShape(new CANNON.Box(new CANNON.Vec3(spanLen * 0.5, 0.48, 0.28)));
      bBody.position.set(spanMidX, deckY + 0.48, bridgeZ + sideZ);
      this._addBody(bBody);
    }

    const deckBody = new CANNON.Body({ mass: 0 });
    deckBody.addShape(new CANNON.Box(new CANNON.Vec3(spanLen * 0.5, 0.55, 8.3)));
    deckBody.position.set(spanMidX, deckY - 0.55, bridgeZ);
    this._addBody(deckBody);

    for (let px = -20; px <= 250; px += 30) {
      for (const pzOff of [-5.5, 5.5]) {
        const pier = new THREE.Mesh(new THREE.BoxGeometry(2.6, deckY + 1.5, 2.6), concreteMat);
        pier.position.set(px, (deckY - 1.5) * 0.5, bridgeZ + pzOff);
        pier.castShadow = true;
        pier.receiveShadow = true;
        causewayGrp.add(pier);

        const glowMat = (px / 30) % 2 === 0 ? underPinkMat : underPurpleMat;
        const glowCollar = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.55, 2.8), glowMat);
        glowCollar.position.set(px, 3.2, bridgeZ + pzOff);
        causewayGrp.add(glowCollar);

        const pierCol = new CANNON.Body({ mass: 0 });
        pierCol.addShape(new CANNON.Box(new CANNON.Vec3(1.3, 5, 1.3)));
        pierCol.position.set(px, 4.5, bridgeZ + pzOff);
        this._addBody(pierCol);
        this._registerBoxCollider(px, bridgeZ + pzOff, 1.4, 1.4);
      }

      const capBeam = new THREE.Mesh(new THREE.BoxGeometry(2.8, 1.3, 15.0), concreteMat);
      capBeam.position.set(px, deckY - 1.4, bridgeZ);
      causewayGrp.add(capBeam);

      if (((px + 20) / 30) % 2 === 0) {
        const underLight = new THREE.PointLight(px % 60 === 40 ? '#ff38b8' : '#9a42ff', 22, 46, 1.5);
        underLight.position.set(px, 4.2, bridgeZ);
        causewayGrp.add(underLight);
      }

      for (const sideZ of [-7.5, 7.5]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 6.2, 8), poleMat);
        post.position.set(px, deckY + 3.1, bridgeZ + sideZ);
        causewayGrp.add(post);

        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, 1.8), poleMat);
        arm.position.set(px, deckY + 6.1, bridgeZ + sideZ - Math.sign(sideZ) * 0.85);
        causewayGrp.add(arm);

        const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.14, 0.8), sodiumMat);
        bulb.position.set(px, deckY + 6.02, bridgeZ + sideZ - Math.sign(sideZ) * 1.65);
        causewayGrp.add(bulb);
      }
    }

    const islandPad = new THREE.Mesh(new THREE.CylinderGeometry(42, 44, 1.2, 28), concreteMat);
    islandPad.position.set(408, -0.32, bridgeZ);
    islandPad.receiveShadow = true;
    causewayGrp.add(islandPad);

    const islandRoad = new THREE.Mesh(new THREE.RingGeometry(14, 38, 28), deckAsphaltMat);
    islandRoad.rotation.x = -Math.PI / 2;
    islandRoad.position.set(408, 0.29, bridgeZ);
    islandRoad.receiveShadow = true;
    causewayGrp.add(islandRoad);

    const dummy = new THREE.Object3D();
    for (const ang of [0.8, 2.4, -0.8, -2.4]) {
      const bx = 408 + Math.cos(ang) * 11;
      const bz = bridgeZ + Math.sin(ang) * 11;
      dummy.position.set(bx, 0.28, bz);
      dummy.rotation.set(0, -ang + Math.PI / 2, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      this._benchTransforms.push(dummy.matrix.clone());
    }

    const islandBody = new CANNON.Body({ mass: 0 });
    islandBody.addShape(new CANNON.Cylinder(42, 44, 1.2, 20));
    islandBody.position.set(408, -0.32, bridgeZ);
    this._addBody(islandBody);

    this.group.add(causewayGrp);
    this._registerCullable(causewayGrp, 140, bridgeZ, {
      minX: -145,
      maxX: 452,
      minZ: bridgeZ - 44,
      maxZ: bridgeZ + 44,
    });
  }

  _buildStarlightHillsRegion() {
    const stuccoMat = new THREE.MeshStandardMaterial({
      map: this.stuccoTex.map,
      normalMap: this.stuccoTex.normalMap,
      color: '#f4eee6',
      roughness: 0.72,
    });
    const darkWoodMat = new THREE.MeshStandardMaterial({
      map: this.woodTex.map,
      color: '#5a3b28',
      roughness: 0.75,
    });
    const marbleMat = new THREE.MeshStandardMaterial({
      map: this.marbleTex.map,
      normalMap: this.marbleTex.normalMap,
      color: '#ece4da',
      roughness: 0.45,
    });
    const poolTileMat = new THREE.MeshStandardMaterial({
      color: '#1b6d82',
      roughness: 0.3,
    });
    const glassMat = new THREE.MeshPhysicalMaterial({
      map: this.mansionWinTex.map,
      emissiveMap: this.mansionWinTex.emissiveMap,
      emissive: new THREE.Color('#ffdca8'),
      emissiveIntensity: 0.52,
      roughness: 0.1,
      metalness: 0.2,
      clearcoat: 0.92,
    });
    const poolWaterMat = new THREE.MeshPhysicalMaterial({
      color: '#1cd8eb',
      emissive: '#0a7a96',
      emissiveIntensity: 0.38,
      roughness: 0.06,
      metalness: 0.1,
      clearcoat: 0.95,
      transparent: true,
      opacity: 0.86,
    });
    const hedgeMat = new THREE.MeshStandardMaterial({ color: '#275b32', roughness: 0.9 });
    const retainingMat = new THREE.MeshStandardMaterial({
      map: this.concreteTex.map,
      normalMap: this.concreteTex.normalMap,
      color: '#b7aea2',
      roughness: 0.86,
    });

    const wallSpecs = [
      { x: -450, z: 66, len: 64, rotY: -0.22 },
      { x: -575, z: 145, len: 74, rotY: -0.18 },
      { x: -690, z: 82, len: 58, rotY: 0.35 },
    ];
    for (const ws of wallSpecs) {
      const wy = this.getTerrainHeight(ws.x, ws.z);
      const wall = new THREE.Mesh(new THREE.BoxGeometry(ws.len, 3.2, 1.1), retainingMat);
      wall.position.set(ws.x, wy + 0.8, ws.z);
      wall.rotation.y = ws.rotY;
      wall.castShadow = true;
      wall.receiveShadow = true;
      this.group.add(wall);
      this._registerCullable(wall, ws.x, ws.z);

      const wBody = new CANNON.Body({ mass: 0 });
      wBody.addShape(new CANNON.Box(new CANNON.Vec3(ws.len * 0.5, 1.6, 0.55)));
      wBody.position.set(ws.x, wy + 0.8, ws.z);
      wBody.quaternion.setFromEuler(0, ws.rotY, 0);
      this._addBody(wBody);

      this._registerRotatedBoxCollider(ws.x, ws.z, ws.len * 0.5, 0.65, ws.rotY);
    }

    const mansions = [
      { x: -600, z: 110, y: 16.5, scale: 1.38, isSafehouse: true, yaw: Math.PI * 0.5 },
      { x: -500, z: -105, y: 14.5, scale: 1.0, isSafehouse: false, yaw: 0.25 },
      { x: -580, z: 270, y: 13.5, scale: 1.05, isSafehouse: false, yaw: -0.35 },
      { x: -705, z: -45, y: 12.5, scale: 0.96, isSafehouse: false, yaw: 0.65 },
      { x: -455, z: 205, y: 11.0, scale: 0.94, isSafehouse: false, yaw: 0.15 },
    ];

    const dummy = new THREE.Object3D();
    for (const m of mansions) {
      const grp = new THREE.Group();
      grp.position.set(m.x, m.y, m.z);
      grp.rotation.y = m.yaw;
      const s = m.scale;

      const mainDeck = new THREE.Mesh(new THREE.BoxGeometry(18.5 * s, 1.4, 24 * s), marbleMat);
      mainDeck.position.set(-4.75 * s, 0.2, 0);
      mainDeck.receiveShadow = true;
      mainDeck.castShadow = true;
      grp.add(mainDeck);

      const poolSouthDeck = new THREE.Mesh(new THREE.BoxGeometry(9.5 * s, 1.4, 10.2 * s), marbleMat);
      poolSouthDeck.position.set(9.25 * s, 0.2, 6.9 * s);
      poolSouthDeck.receiveShadow = true;
      grp.add(poolSouthDeck);

      const poolNorthDeck = new THREE.Mesh(new THREE.BoxGeometry(9.5 * s, 1.4, 4.2 * s), marbleMat);
      poolNorthDeck.position.set(9.25 * s, 0.2, -9.9 * s);
      poolNorthDeck.receiveShadow = true;
      grp.add(poolNorthDeck);

      const poolBasinFloor = new THREE.Mesh(new THREE.BoxGeometry(9.4 * s, 0.25, 6.0 * s), poolTileMat);
      poolBasinFloor.position.set(9.2 * s, -0.95, -4.8 * s);
      poolBasinFloor.receiveShadow = true;
      grp.add(poolBasinFloor);

      const spillWall = new THREE.Mesh(new THREE.BoxGeometry(0.35 * s, 1.65, 6.0 * s), marbleMat);
      spillWall.position.set(13.95 * s, -0.1, -4.8 * s);
      grp.add(spillWall);

      for (const pwz of [-7.75 * s, -1.85 * s]) {
        const sideWall = new THREE.Mesh(new THREE.BoxGeometry(9.4 * s, 1.75, 0.35 * s), marbleMat);
        sideWall.position.set(9.2 * s, -0.02, pwz);
        grp.add(sideWall);
      }

      const poolWater = new THREE.Mesh(new THREE.PlaneGeometry(9.1 * s, 5.7 * s), poolWaterMat);
      poolWater.rotation.x = -Math.PI / 2;
      poolWater.position.set(9.2 * s, 0.72, -4.8 * s);
      grp.add(poolWater);

      this._mansionPools.push({
        cx: m.x,
        cz: m.z,
        yaw: m.yaw,
        localCenterX: 9.2 * s,
        localCenterZ: -4.8 * s,
        halfW: 4.55 * s,
        halfD: 2.85 * s,
        floorY: m.y - 0.82,
        waterY: m.y + 0.72,
      });

      const wing1 = new THREE.Mesh(new THREE.BoxGeometry(16 * s, 4.6 * s, 12 * s), stuccoMat);
      wing1.position.set(-4 * s, 0.9 + 2.3 * s, -2 * s);
      wing1.castShadow = true;
      wing1.receiveShadow = true;
      grp.add(wing1);

      const glassWall = new THREE.Mesh(new THREE.BoxGeometry(13.5 * s, 4.1 * s, 9.5 * s), glassMat);
      glassWall.position.set(3.5 * s, 0.9 + 2.05 * s, 2.5 * s);
      glassWall.castShadow = true;
      grp.add(glassWall);

      const upper = new THREE.Mesh(new THREE.BoxGeometry(18 * s, 4.0 * s, 11 * s), stuccoMat);
      upper.position.set(-1 * s, 0.9 + 6.4 * s, -0.5 * s);
      upper.castShadow = true;
      grp.add(upper);

      const soffit = new THREE.Mesh(new THREE.BoxGeometry(18.6 * s, 0.35, 11.6 * s), darkWoodMat);
      soffit.position.set(-1 * s, 0.9 + 4.4 * s, -0.5 * s);
      grp.add(soffit);

      for (const hz of [-10.8 * s, 10.8 * s]) {
        const hedge = new THREE.Mesh(new THREE.BoxGeometry(22 * s, 1.3, 1.15), hedgeMat);
        hedge.position.set(0, 1.45, hz);
        hedge.castShadow = true;
        grp.add(hedge);
      }

      if (m.isSafehouse) {
        const neonAccent = new THREE.Mesh(
          new THREE.BoxGeometry(18.2 * s, 0.22, 11.2 * s),
          new THREE.MeshBasicMaterial({ color: new THREE.Color('#3cf2ff').multiplyScalar(1.2) })
        );
        neonAccent.position.set(-1 * s, 0.9 + 8.45 * s, -0.5 * s);
        grp.add(neonAccent);

        const sSignTex = createNeonSignTexture('STARLIGHT', {
          subtext: 'SAFEHOUSE MANSION',
          color: '#ff4eb8',
          accentColor: '#3cf2ff',
        });
        this._disposables.push(sSignTex);
        const sSign = new THREE.Mesh(
          new THREE.PlaneGeometry(9.0, 2.5),
          new THREE.MeshBasicMaterial({ map: sSignTex })
        );
        sSign.position.set(-1 * s, 0.9 + 9.8 * s, 5.6 * s);
        grp.add(sSign);

        const sLight = new THREE.PointLight('#3cf2ff', 22, 42, 1.5);
        sLight.position.set(8 * s, 5.5, -4 * s);
        grp.add(sLight);

        dummy.position.set(m.x + 12, m.y + 0.9, m.z + 6);
        dummy.rotation.set(0, m.yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        this._benchTransforms.push(dummy.matrix.clone());
      }

      this.group.add(grp);
      this.cameraOccluders.push(wing1, upper, glassWall);
      this._registerCullable(grp, m.x, m.z);

      const cosY = Math.cos(m.yaw);
      const sinY = Math.sin(m.yaw);
      const addRotatedBox = (lx, ly, lz, hx, hy, hz) => {
        const wx = m.x + lx * cosY + lz * sinY;
        const wz = m.z - lx * sinY + lz * cosY;
        const b = new CANNON.Body({ mass: 0 });
        b.addShape(new CANNON.Box(new CANNON.Vec3(hx, hy, hz)));
        b.position.set(wx, m.y + ly, wz);
        b.quaternion.setFromEuler(0, m.yaw, 0);
        this._addBody(b);
      };

      addRotatedBox(-4.75 * s, 0.2, 0, 9.25 * s, 0.7, 12 * s);
      addRotatedBox(9.25 * s, 0.2, 6.9 * s, 4.75 * s, 0.7, 5.1 * s);
      addRotatedBox(9.25 * s, 0.2, -9.9 * s, 4.75 * s, 0.7, 2.1 * s);
      addRotatedBox(9.2 * s, -0.95, -4.8 * s, 4.7 * s, 0.14, 3.0 * s);
      addRotatedBox(13.95 * s, -0.1, -4.8 * s, 0.18 * s, 0.82, 3.0 * s);
      addRotatedBox(-4 * s, 0.9 + 2.3 * s, -2 * s, 8 * s, 2.3 * s, 6 * s);
      addRotatedBox(3.5 * s, 0.9 + 2.05 * s, 2.5 * s, 6.75 * s, 2.05 * s, 4.75 * s);
      addRotatedBox(-1 * s, 0.9 + 6.4 * s, -0.5 * s, 9 * s, 2.0 * s, 5.5 * s);
      this._registerRotatedBoxCollider(m.x - 4 * s * cosY, m.z + 4 * s * sinY, 8 * s, 6 * s, m.yaw);
    }

    this._scatterHillsideFoliage();
    this._buildHillsideGrassMeadows();
  }

  _scatterHillsideFoliage() {
    const rand = mulberry32(3031);
    const trunkGeo = new THREE.CylinderGeometry(0.14, 0.24, 5.6, 7);
    const trunkMat = new THREE.MeshStandardMaterial({ color: '#6b5340', roughness: 0.9 });
    const crownGeo = new THREE.ConeGeometry(1.75, 4.4, 8);
    const crownMat = new THREE.MeshStandardMaterial({ color: '#2b6136', roughness: 0.85 });

    const chunks = new Map();
    const dummy = new THREE.Object3D();

    for (let i = 0; i < 160; i++) {
      const tx = -1080 + rand() * 720;
      const tz = -220 + rand() * 480;
      if (this._padFlattens.some((p) => Math.hypot(tx - p.x, tz - p.z) < p.rOuter * 0.78)) continue;
      if (this._starlightRoadSegments.some((s) => distToSegment(tx, tz, s.ax, s.az, s.bx, s.bz).dist < 10)) continue;
      const ty = this.getTerrainHeight(tx, tz);
      const sc = 0.85 + rand() * 0.65;

      const cx = tx < -720 ? -900 : -540;
      const cz = tz < 20 ? -100 : 140;
      const key = `${cx}_${cz}`;
      if (!chunks.has(key)) chunks.set(key, { cx, cz, trunks: [], crowns: [] });
      const ch = chunks.get(key);

      dummy.position.set(tx, ty + 2.8 * sc, tz);
      dummy.rotation.set((rand() - 0.5) * 0.08, rand() * Math.PI * 2, (rand() - 0.5) * 0.08);
      dummy.scale.setScalar(sc);
      dummy.updateMatrix();
      ch.trunks.push(dummy.matrix.clone());

      dummy.position.set(tx, ty + 5.8 * sc, tz);
      dummy.updateMatrix();
      ch.crowns.push(dummy.matrix.clone());

      if (i % 4 === 0) {
        dummy.position.set(tx, ty, tz);
        dummy.rotation.set(0, rand() * Math.PI * 2, 0);
        dummy.scale.setScalar(sc);
        dummy.updateMatrix();
        this._broadleafTransforms.push(dummy.matrix.clone());
      }
    }

    for (const ch of chunks.values()) {
      const grp = new THREE.Group();
      const tMesh = buildInstanced(trunkGeo, trunkMat, ch.trunks, { castShadow: true });
      const cMesh = buildInstanced(crownGeo, crownMat, ch.crowns, { castShadow: true, receiveShadow: true });
      if (tMesh) grp.add(tMesh);
      if (cMesh) grp.add(cMesh);
      this.group.add(grp);
      this._registerCullable(grp, ch.cx, ch.cz);
    }
  }

  _buildHillsideGrassMeadows() {
    const rand = mulberry32(4812);
    const pA = new THREE.PlaneGeometry(1.15, 0.88);
    pA.translate(0, 0.44, 0);
    const pB = new THREE.PlaneGeometry(1.15, 0.88);
    pB.rotateY(Math.PI / 3);
    pB.translate(0, 0.44, 0);
    const pC = new THREE.PlaneGeometry(1.15, 0.88);
    pC.rotateY(-Math.PI / 3);
    pC.translate(0, 0.44, 0);

    const tuftGeo = new THREE.BufferGeometry();
    const pos = new Float32Array([
      ...pA.attributes.position.array,
      ...pB.attributes.position.array,
      ...pC.attributes.position.array,
    ]);
    const uv = new Float32Array([
      ...pA.attributes.uv.array,
      ...pB.attributes.uv.array,
      ...pC.attributes.uv.array,
    ]);
    const vCountA = pA.attributes.position.count;
    const vCountB = pB.attributes.position.count;
    const idx = [
      ...pA.index.array,
      ...pB.index.array.map((i) => i + vCountA),
      ...pC.index.array.map((i) => i + vCountA + vCountB),
    ];
    tuftGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    tuftGeo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    tuftGeo.setIndex(idx);
    tuftGeo.computeVertexNormals();
    pA.dispose();
    pB.dispose();
    pC.dispose();

    const meadowMat = new THREE.MeshStandardMaterial({
      map: this.meadowBladeTex.map,
      alphaMap: this.meadowBladeTex.alphaMap,
      alphaTest: 0.35,
      roughness: 0.85,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });
    const timeUniform = this._meadowTimeUniform;
    meadowMat.customProgramCacheKey = () => 'vcMeadowWind_v1';
    meadowMat.onBeforeCompile = (shader) => {
      shader.uniforms.uMeadowTime = timeUniform;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\nuniform float uMeadowTime;`)
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           vec4 instWorld = vec4(transformed, 1.0);
           #ifdef USE_INSTANCING
             instWorld = instanceMatrix * instWorld;
           #endif
           float bladeH = clamp(position.y / 0.88, 0.0, 1.0);
           float gust = sin(uMeadowTime * 2.1 + instWorld.x * 0.14 + instWorld.z * 0.09)
                      + cos(uMeadowTime * 1.45 - instWorld.z * 0.17) * 0.5;
           transformed.x += gust * 0.16 * bladeH * bladeH;
           transformed.z += gust * 0.09 * bladeH * bladeH;`
        );
    };

    const chunks = new Map();
    const dummy = new THREE.Object3D();

    for (let i = 0; i < 1800; i++) {
      const gx = -1080 + rand() * 720;
      const gz = -560 + rand() * 820;
      if (this._padFlattens.some((p) => Math.hypot(gx - p.x, gz - p.z) < p.rOuter * 0.85)) continue;
      if (this._starlightRoadSegments.some((s) => distToSegment(gx, gz, s.ax, s.az, s.bx, s.bz).dist < 8.5)) continue;
      if (this._highwaySegments.some((s) => distToSegment(gx, gz, s.ax, s.az, s.bx, s.bz).dist < 13)) continue;
      if (this._mountainTrailSegments.some((s) => distToSegment(gx, gz, s.ax, s.az, s.bx, s.bz).dist < 7.5)) continue;

      const gy = this.getTerrainHeight(gx, gz);
      if (gy < 1.2 || gy > 28) continue;

      const cx = Math.floor((gx + 1200) / 260) * 260 - 1070;
      const cz = Math.floor((gz + 600) / 260) * 260 - 470;
      const key = `${cx}_${cz}`;
      if (!chunks.has(key)) chunks.set(key, { cx, cz, matrices: [] });

      dummy.position.set(gx, gy - 0.04, gz);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.set(0.85 + rand() * 0.8, 0.75 + rand() * 0.75, 0.85 + rand() * 0.8);
      dummy.updateMatrix();
      chunks.get(key).matrices.push(dummy.matrix.clone());

      if (i % 18 === 0) {
        this._fernTransforms.push(dummy.matrix.clone());
      }
    }

    for (const ch of chunks.values()) {
      const mesh = buildInstanced(tuftGeo, meadowMat, ch.matrices, { receiveShadow: true });
      if (mesh) {
        mesh.name = `MeadowGrass_${ch.cx}_${ch.cz}`;
        this.group.add(mesh);
        this._registerCullable(mesh, ch.cx, ch.cz);
      }
    }
    this._disposables.push(tuftGeo, meadowMat);
  }

  _buildMountLeonidaRegion() {
    const riverGeo = new THREE.PlaneGeometry(52, 620, 14, 40);
    riverGeo.rotateX(-Math.PI / 2);
    const rPos = riverGeo.attributes.position;
    for (let i = 0; i < rPos.count; i++) {
      const rz = -840 + rPos.getZ(i);
      const rx = -725 + Math.sin(rz * 0.012) * 26 + rPos.getX(i);
      rPos.setX(i, rx);
    }
    riverGeo.computeVertexNormals();

    const riverMat = this.oceanSystem?.createWaterMaterial
      ? this.oceanSystem.createWaterMaterial({ isRiver: true })
      : new THREE.MeshPhysicalMaterial({
          color: '#197996',
          roughness: 0.14,
          metalness: 0.12,
          clearcoat: 0.8,
          normalMap: this.canyonWaterNormal,
          normalScale: new THREE.Vector2(0.75, 0.75),
          transparent: true,
          opacity: 0.92,
        });
    const riverMesh = new THREE.Mesh(riverGeo, riverMat);
    riverMesh.name = 'LeonidaCanyonRiver';
    riverMesh.position.set(0, -0.45, -840);
    riverMesh.receiveShadow = true;
    this.group.add(riverMesh);
    this._registerCullable(riverMesh, -725, -840, {
      minX: -782,
      maxX: -668,
      minZ: -1155,
      maxZ: -525,
    });

    const dummy = new THREE.Object3D();
    for (let z = -1060; z <= -580; z += 48) {
      for (const side of [-1, 1]) {
        const cx = -725 + Math.sin(z * 0.012) * 26 + side * 30;
        const cy = this.getTerrainHeight(cx, z);
        if (cy < -0.6 || cy > 8.5) continue;
        dummy.position.set(cx, cy, z);
        dummy.rotation.set(0, z * 0.3 + side, 0);
        dummy.scale.setScalar(1.0 + (Math.abs(z) % 3) * 0.14);
        dummy.updateMatrix();
        this._cypressTransforms.push(dummy.matrix.clone());
      }
    }

    this._buildMountainWaterfall(-665, -885);

    const bridgeCenterX = -725;
    const bridgeZ = -740;
    const bridgeY = this.suspensionBridgeY;
    const bridgeSpan = 80;

    const timberMat = new THREE.MeshStandardMaterial({
      map: this.woodTex.map,
      normalMap: this.woodTex.normalMap,
      color: '#7c5334',
      roughness: 0.85,
    });
    const stoneFootMat = new THREE.MeshStandardMaterial({
      map: this.concreteTex.map,
      normalMap: this.concreteTex.normalMap,
      color: '#6b6761',
      roughness: 0.9,
    });
    const cableMat = new THREE.MeshStandardMaterial({ color: '#3a424d', roughness: 0.4, metalness: 0.82 });

    const bridgeGrp = new THREE.Group();
    const plankCount = 46;
    const plankGeo = new THREE.BoxGeometry(1.55, 0.28, 7.6);
    const plankMatrices = [];
    for (let i = 0; i < plankCount; i++) {
      const px = bridgeCenterX - bridgeSpan * 0.5 + (i + 0.5) * (bridgeSpan / plankCount);
      dummy.position.set(px, bridgeY - 0.14, bridgeZ);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      plankMatrices.push(dummy.matrix.clone());
    }
    const planks = buildInstanced(plankGeo, timberMat, plankMatrices, { castShadow: true, receiveShadow: true });
    if (planks) bridgeGrp.add(planks);

    const deckBody = new CANNON.Body({ mass: 0 });
    deckBody.addShape(new CANNON.Box(new CANNON.Vec3(bridgeSpan * 0.5, 0.25, 3.8)));
    deckBody.position.set(bridgeCenterX, bridgeY - 0.25, bridgeZ);
    this._addBody(deckBody);

    for (const towerX of [bridgeCenterX - 28, bridgeCenterX + 28]) {
      for (const sideZ of [-3.6, 3.6]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.65, 11.5, 0.65), timberMat);
        post.position.set(towerX, bridgeY + 4.8, bridgeZ + sideZ);
        post.castShadow = true;
        bridgeGrp.add(post);
      }
      const crossBeam = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.75, 8.2), timberMat);
      crossBeam.position.set(towerX, bridgeY + 10.2, bridgeZ);
      bridgeGrp.add(crossBeam);

      const terrainBedY = this.getTerrainHeight(towerX, bridgeZ);
      const baseBottomY = Math.min(-3.2, terrainBedY - 2.0);
      const pierHeight = bridgeY - baseBottomY;
      const pier = new THREE.Mesh(new THREE.BoxGeometry(2.6, pierHeight, 8.2), stoneFootMat);
      pier.position.set(towerX, baseBottomY + pierHeight * 0.5, bridgeZ);
      pier.castShadow = true;
      pier.receiveShadow = true;
      bridgeGrp.add(pier);

      const footing = new THREE.Mesh(new THREE.BoxGeometry(4.0, 2.2, 9.6), stoneFootMat);
      footing.position.set(towerX, baseBottomY + 1.1, bridgeZ);
      bridgeGrp.add(footing);
    }

    for (const sideZ of [-3.55, 3.55]) {
      const catCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(bridgeCenterX - bridgeSpan * 0.5, bridgeY + 0.8, bridgeZ + sideZ),
        new THREE.Vector3(bridgeCenterX - 28, bridgeY + 10.2, bridgeZ + sideZ),
        new THREE.Vector3(bridgeCenterX, bridgeY + 2.8, bridgeZ + sideZ),
        new THREE.Vector3(bridgeCenterX + 28, bridgeY + 10.2, bridgeZ + sideZ),
        new THREE.Vector3(bridgeCenterX + bridgeSpan * 0.5, bridgeY + 0.8, bridgeZ + sideZ),
      ]);
      const cableGeo = new THREE.TubeGeometry(catCurve, 28, 0.085, 6, false);
      const cableMesh = new THREE.Mesh(cableGeo, cableMat);
      cableMesh.castShadow = true;
      bridgeGrp.add(cableMesh);

      const rail = new THREE.Mesh(new THREE.BoxGeometry(bridgeSpan, 0.14, 0.14), timberMat);
      rail.position.set(bridgeCenterX, bridgeY + 1.05, bridgeZ + sideZ);
      bridgeGrp.add(rail);

      for (let hx = -36; hx <= 36; hx += 6) {
        const hPt = catCurve.getPointAt((hx + bridgeSpan * 0.5) / bridgeSpan);
        const hLen = Math.max(0.4, hPt.y - bridgeY);
        const hanger = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, hLen, 5), cableMat);
        hanger.position.set(hPt.x, bridgeY + hLen * 0.5, bridgeZ + sideZ);
        bridgeGrp.add(hanger);
      }

      const rCol = new CANNON.Body({ mass: 0 });
      rCol.addShape(new CANNON.Box(new CANNON.Vec3(bridgeSpan * 0.5, 0.75, 0.18)));
      rCol.position.set(bridgeCenterX, bridgeY + 0.75, bridgeZ + sideZ);
      this._addBody(rCol);
    }
    this.group.add(bridgeGrp);
    this._registerCullable(bridgeGrp, bridgeCenterX, bridgeZ, {
      minX: bridgeCenterX - 45,
      maxX: bridgeCenterX + 45,
      minZ: bridgeZ - 10,
      maxZ: bridgeZ + 10,
    });

    this._buildEnterableFireLookout(timberMat, stoneFootMat);

    const rand = mulberry32(7171);
    const trunkGeo = new THREE.CylinderGeometry(0.16, 0.34, 6.4, 7);
    const trunkMat = new THREE.MeshStandardMaterial({ color: '#4d3626', roughness: 0.94 });
    const bough1Geo = new THREE.ConeGeometry(2.5, 4.4, 8);
    const bough2Geo = new THREE.ConeGeometry(1.9, 3.8, 8);
    const bough3Geo = new THREE.ConeGeometry(1.2, 3.0, 7);
    const pineMat = new THREE.MeshStandardMaterial({ color: '#214d2e', roughness: 0.86 });
    const boulderGeo = new THREE.DodecahedronGeometry(1.4, 1);
    const boulderMat = new THREE.MeshStandardMaterial({ color: '#6b6a68', roughness: 0.93 });

    const pineChunks = new Map();

    for (let i = 0; i < 420; i++) {
      const px = -1150 + rand() * 810;
      const pz = -1150 + rand() * 820;
      if (this._padFlattens.some((p) => Math.hypot(px - p.x, pz - p.z) < p.rOuter * 0.72)) continue;
      if (this._mountainTrailSegments.some((s) => distToSegment(px, pz, s.ax, s.az, s.bx, s.bz).dist < 9.5)) continue;

      const py = this.getTerrainHeight(px, pz);
      if (py < 0.8 || py > 62) continue;

      const cx = px < -750 ? -950 : -550;
      const cz = pz < -740 ? -950 : -540;
      const key = `${cx}_${cz}`;
      if (!pineChunks.has(key)) pineChunks.set(key, { cx, cz, t: [], b1: [], b2: [], b3: [], r: [] });
      const ch = pineChunks.get(key);

      const sc = 0.85 + rand() * 0.85;
      dummy.position.set(px, py + 3.0 * sc, pz);
      dummy.rotation.set((rand() - 0.5) * 0.08, rand() * Math.PI * 2, (rand() - 0.5) * 0.08);
      dummy.scale.setScalar(sc);
      dummy.updateMatrix();
      ch.t.push(dummy.matrix.clone());

      dummy.position.set(px, py + 5.2 * sc, pz);
      dummy.updateMatrix();
      ch.b1.push(dummy.matrix.clone());

      dummy.position.set(px, py + 7.4 * sc, pz);
      dummy.updateMatrix();
      ch.b2.push(dummy.matrix.clone());

      dummy.position.set(px, py + 9.4 * sc, pz);
      dummy.updateMatrix();
      ch.b3.push(dummy.matrix.clone());

      if (i % 10 === 0 && py < 32) {
        dummy.position.set(px + 1.5, py, pz + 1.5);
        dummy.rotation.set(0, rand() * Math.PI * 2, 0);
        dummy.scale.setScalar(0.9 + rand() * 0.6);
        dummy.updateMatrix();
        this._fernTransforms.push(dummy.matrix.clone());
      }
    }

    for (let i = 0; i < 160; i++) {
      const rx = -1140 + rand() * 780;
      const rz = -1140 + rand() * 780;
      if (this._mountainTrailSegments.some((s) => distToSegment(rx, rz, s.ax, s.az, s.bx, s.bz).dist < 8.5)) continue;
      const ry = this.getTerrainHeight(rx, rz);
      const cx = rx < -750 ? -950 : -550;
      const cz = rz < -740 ? -950 : -540;
      const key = `${cx}_${cz}`;
      if (!pineChunks.has(key)) pineChunks.set(key, { cx, cz, t: [], b1: [], b2: [], b3: [], r: [] });

      dummy.position.set(rx, ry + 0.3, rz);
      dummy.rotation.set(rand() * 3, rand() * 3, rand() * 3);
      dummy.scale.set(0.7 + rand() * 1.6, 0.5 + rand() * 0.9, 0.7 + rand() * 1.6);
      dummy.updateMatrix();
      pineChunks.get(key).r.push(dummy.matrix.clone());
    }

    for (const ch of pineChunks.values()) {
      const grp = new THREE.Group();
      const meshes = [
        buildInstanced(trunkGeo, trunkMat, ch.t, { castShadow: true }),
        buildInstanced(bough1Geo, pineMat, ch.b1, { castShadow: true, receiveShadow: true }),
        buildInstanced(bough2Geo, pineMat, ch.b2, { castShadow: true, receiveShadow: true }),
        buildInstanced(bough3Geo, pineMat, ch.b3, { castShadow: true, receiveShadow: true }),
        buildInstanced(boulderGeo, boulderMat, ch.r, { castShadow: true, receiveShadow: true }),
      ];
      for (const m of meshes) if (m) grp.add(m);
      this.group.add(grp);
      this._registerCullable(grp, ch.cx, ch.cz);
    }
  }

  _buildMountainWaterfall(wx, wz) {
    const wfGroup = new THREE.Group();
    wfGroup.name = 'MountLeonidaWaterfall';

    const rockMat = new THREE.MeshStandardMaterial({
      map: this.canyonRockTex.map,
      normalMap: this.canyonRockTex.normalMap,
      color: '#5c5b59',
      roughness: 0.92,
    });

    this.waterfallMat = new THREE.MeshPhysicalMaterial({
      color: '#7be3f5',
      emissive: '#1e6e82',
      emissiveIntensity: 0.32,
      roughness: 0.14,
      metalness: 0.06,
      normalMap: this.canyonWaterNormal,
      normalScale: new THREE.Vector2(1.2, 1.2),
      transparent: true,
      opacity: 0.86,
      side: THREE.DoubleSide,
    });

    const foamPoolMat = new THREE.MeshBasicMaterial({
      color: '#d9f6ff',
      transparent: true,
      opacity: 0.62,
    });

    const tiers = [
      { ax: wx + 12, ay: 22.5, bx: wx - 2, by: 13.5, w: 9.0 },
      { ax: wx - 2, ay: 13.5, bx: wx - 18, by: 5.5, w: 11.5 },
      { ax: wx - 18, ay: 5.5, bx: wx - 42, by: -0.45, w: 14.5 },
    ];

    for (let i = 0; i < tiers.length; i++) {
      const t = tiers[i];
      const dx = t.bx - t.ax;
      const dy = t.by - t.ay;
      const len = Math.hypot(dx, dy);
      const slope = Math.atan2(dy, Math.abs(dx));

      const chute = new THREE.Mesh(new THREE.PlaneGeometry(len, t.w, 6, 4), this.waterfallMat);
      chute.rotation.order = 'YXZ';
      chute.rotation.x = -Math.PI / 2;
      const holder = new THREE.Group();
      holder.position.set((t.ax + t.bx) * 0.5, (t.ay + t.by) * 0.5, wz);
      holder.rotation.z = -slope;
      holder.add(chute);
      wfGroup.add(holder);

      const ledge = new THREE.Mesh(new THREE.CylinderGeometry(t.w * 0.55, t.w * 0.7, 2.8, 9), rockMat);
      ledge.position.set(t.bx, t.by - 1.2, wz);
      ledge.castShadow = true;
      ledge.receiveShadow = true;
      wfGroup.add(ledge);

      const poolFoam = new THREE.Mesh(new THREE.CircleGeometry(t.w * 0.58, 16), foamPoolMat);
      poolFoam.rotation.x = -Math.PI / 2;
      poolFoam.position.set(t.bx - 1.5, t.by + 0.22, wz);
      wfGroup.add(poolFoam);
    }

    for (let m = 0; m < 10; m++) {
      const spMat = new THREE.SpriteMaterial({
        map: this.mistTex,
        transparent: true,
        opacity: 0.48,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(spMat);
      const bx = wx - 38 + (m % 3) * 4.5;
      const bz = wz + ((m % 5) - 2) * 3.2;
      sprite.position.set(bx, 0.8 + (m % 4) * 1.1, bz);
      sprite.scale.set(7.5, 5.5, 1);
      wfGroup.add(sprite);
      this.waterfallMistSprites.push({ sprite, baseX: bx, baseY: 0.6, baseZ: bz, phase: m * 0.65 });
    }

    this.group.add(wfGroup);
    this._registerCullable(wfGroup, wx - 16, wz, {
      minX: wx - 55,
      maxX: wx + 25,
      minZ: wz - 22,
      maxZ: wz + 22,
    });
  }

  _buildEnterableFireLookout(timberMat, stoneFootMat) {
    const { x: tx, z: tz, baseY: ty, deckY } = this._fireLookout;
    const tower = new THREE.Group();
    tower.name = 'MountLeonidaFireLookout';
    tower.position.set(tx, ty, tz);

    const floorMat = new THREE.MeshStandardMaterial({
      map: this.woodTex.map,
      normalMap: this.woodTex.normalMap,
      color: '#6e492e',
      roughness: 0.8,
    });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: '#9ee8ff',
      roughness: 0.08,
      transparent: true,
      opacity: 0.36,
      clearcoat: 0.9,
    });

    const pad = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.6, 9.6), stoneFootMat);
    pad.position.y = 0.2;
    pad.receiveShadow = true;
    tower.add(pad);

    for (const lx of [-3.2, 3.2]) {
      for (const lz of [-3.2, 3.2]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.45, 12.2, 0.45), timberMat);
        leg.position.set(lx, 6.1, lz);
        leg.castShadow = true;
        tower.add(leg);

        const legBody = new CANNON.Body({ mass: 0 });
        legBody.addShape(new CANNON.Box(new CANNON.Vec3(0.24, 6.1, 0.24)));
        legBody.position.set(tx + lx, ty + 6.1, tz + lz);
        this._addBody(legBody);
      }
    }

    const stairRise = deckY - ty;
    const stairRun = 9.4;
    const stairSteps = 22;
    for (let s = 0; s < stairSteps; s++) {
      const f = (s + 0.5) / stairSteps;
      const step = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.16, 0.52), floorMat);
      step.position.set(4.4, f * stairRise, 5.2 - f * stairRun);
      step.castShadow = true;
      step.receiveShadow = true;
      tower.add(step);
    }
    const stairHyp = Math.hypot(stairRun, stairRise);
    const stairPitch = Math.atan2(stairRise, stairRun);
    const stairBody = new CANNON.Body({ mass: 0 });
    stairBody.addShape(new CANNON.Box(new CANNON.Vec3(0.95, 0.18, stairHyp * 0.5)));
    stairBody.position.set(tx + 4.4, ty + stairRise * 0.5 - 0.16, tz + 0.5);
    stairBody.quaternion.setFromEuler(stairPitch, 0, 0);
    this._addBody(stairBody);

    const obsDeck = new THREE.Mesh(new THREE.BoxGeometry(10.6, 0.42, 10.6), floorMat);
    obsDeck.position.y = 12.0 - 0.21;
    obsDeck.castShadow = true;
    obsDeck.receiveShadow = true;
    tower.add(obsDeck);

    const deckBody = new CANNON.Body({ mass: 0 });
    deckBody.addShape(new CANNON.Box(new CANNON.Vec3(5.3, 0.21, 5.3)));
    deckBody.position.set(tx, deckY - 0.21, tz);
    this._addBody(deckBody);

    const addDeckRail = (lx, lz, w, d) => {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(w, 1.05, d), timberMat);
      rail.position.set(lx, 12.52, lz);
      rail.castShadow = true;
      tower.add(rail);
    };
    addDeckRail(0, 5.1, 10.4, 0.14);
    addDeckRail(-5.1, 0, 0.14, 10.4);
    addDeckRail(0, -5.1, 8.2, 0.14);
    addDeckRail(5.1, 1.4, 0.14, 7.2);

    const cabH = 3.2;
    const addCabWall = (lx, lz, w, d, h = cabH, mat = timberMat) => {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      wall.position.set(lx, 12.0 + h * 0.5, lz);
      wall.castShadow = true;
      tower.add(wall);
    };
    addCabWall(0, -2.8, 5.6, 0.22, 1.15);
    addCabWall(0, 2.8, 5.6, 0.22, 1.15);
    addCabWall(-2.8, 0, 0.22, 5.6, 1.15);
    addCabWall(2.8, -1.9, 0.22, 1.8, cabH);
    addCabWall(2.8, 1.9, 0.22, 1.8, cabH);
    addCabWall(0, -2.8, 5.2, 0.08, 1.8, glassMat);
    addCabWall(0, 2.8, 5.2, 0.08, 1.8, glassMat);
    addCabWall(-2.8, 0, 0.08, 5.2, 1.8, glassMat);

    const mapTable = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.9, 1.5), timberMat);
    mapTable.position.set(-0.3, 12.45, 0);
    tower.add(mapTable);

    const roof = new THREE.Mesh(new THREE.ConeGeometry(5.2, 2.4, 4), new THREE.MeshStandardMaterial({ color: '#39523f', roughness: 0.7 }));
    roof.position.y = 16.4;
    roof.rotation.y = Math.PI / 4;
    roof.castShadow = true;
    tower.add(roof);

    const towerBeacon = new THREE.PointLight('#ffba66', 18, 36, 1.5);
    towerBeacon.position.set(0, 14.2, 0);
    tower.add(towerBeacon);

    this.group.add(tower);
    this._registerCullable(tower, tx, tz, {
      minX: tx - 8,
      maxX: tx + 8,
      minZ: tz - 8,
      maxZ: tz + 8,
    });
  }

  _buildRedrockDesertRegion() {
    const rand = mulberry32(6666);

    const cactusMat = new THREE.MeshStandardMaterial({ color: '#3b6e3c', roughness: 0.85 });
    const trunkGeo = new THREE.CylinderGeometry(0.26, 0.32, 4.6, 8);
    const armGeo = new THREE.CylinderGeometry(0.18, 0.22, 1.8, 7);

    const cactusChunks = new Map();
    const dummy = new THREE.Object3D();

    for (let i = 0; i < 240; i++) {
      const cx = -1080 + rand() * 2040;
      const cz = 350 + rand() * 780;
      if (this._padFlattens.some((p) => Math.hypot(cx - p.x, cz - p.z) < p.rOuter * 0.72)) continue;
      if (this._highwaySegments.some((s) => distToSegment(cx, cz, s.ax, s.az, s.bx, s.bz).dist < 14)) continue;
      if (this._desertTrailSegments.some((s) => distToSegment(cx, cz, s.ax, s.az, s.bx, s.bz).dist < 9)) continue;

      const cy = this.getTerrainHeight(cx, cz);
      if (cy > 12) continue;
      const sc = 0.75 + rand() * 0.7;
      const yaw = rand() * Math.PI * 2;

      const chunkX = Math.floor((cx + 1200) / 600) * 600 - 900;
      const chunkZ = cz < 740 ? 545 : 935;
      const key = `${chunkX}_${chunkZ}`;
      if (!cactusChunks.has(key)) cactusChunks.set(key, { cx: chunkX, cz: chunkZ, trunks: [], arms: [] });
      const ch = cactusChunks.get(key);

      dummy.position.set(cx, cy + 2.2 * sc, cz);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.setScalar(sc);
      dummy.updateMatrix();
      ch.trunks.push(dummy.matrix.clone());

      dummy.position.set(cx + Math.cos(yaw) * 0.55 * sc, cy + 2.7 * sc, cz - Math.sin(yaw) * 0.55 * sc);
      dummy.rotation.set(0, yaw, -0.35);
      dummy.scale.setScalar(sc);
      dummy.updateMatrix();
      ch.arms.push(dummy.matrix.clone());

      if (rand() > 0.25) {
        dummy.position.set(cx - Math.cos(yaw) * 0.55 * sc, cy + 2.2 * sc, cz + Math.sin(yaw) * 0.55 * sc);
        dummy.rotation.set(0, yaw, 0.35);
        dummy.scale.setScalar(sc * 0.85);
        dummy.updateMatrix();
        ch.arms.push(dummy.matrix.clone());
      }
    }

    for (const ch of cactusChunks.values()) {
      const grp = new THREE.Group();
      const ctMesh = buildInstanced(trunkGeo, cactusMat, ch.trunks, { castShadow: true });
      const caMesh = buildInstanced(armGeo, cactusMat, ch.arms, { castShadow: true });
      if (ctMesh) grp.add(ctMesh);
      if (caMesh) grp.add(caMesh);
      this.group.add(grp);
      this._registerCullable(grp, ch.cx, ch.cz);
    }

    const archMat = new THREE.MeshStandardMaterial({
      map: this.canyonRockTex.map,
      normalMap: this.canyonRockTex.normalMap,
      color: '#b05435',
      roughness: 0.92,
    });
    const archSpots = [
      { x: 240, z: 880, rotY: 0.25, scale: 1.15 },
      { x: -190, z: 905, rotY: -0.35, scale: 1.0 },
      { x: -580, z: 510, rotY: 0.55, scale: 1.25 },
    ];
    for (const as of archSpots) {
      const ay = this.getTerrainHeight(as.x, as.z);
      const archGrp = new THREE.Group();
      archGrp.position.set(as.x, ay - 0.8, as.z);
      archGrp.rotation.y = as.rotY;

      const archGeo = new THREE.TorusGeometry(13.5 * as.scale, 2.8 * as.scale, 9, 22, Math.PI);
      const arch = new THREE.Mesh(archGeo, archMat);
      arch.castShadow = true;
      arch.receiveShadow = true;
      archGrp.add(arch);

      for (const side of [-1, 1]) {
        const plinth = new THREE.Mesh(new THREE.CylinderGeometry(3.4 * as.scale, 4.8 * as.scale, 4.2, 8), archMat);
        plinth.position.set(side * 13.5 * as.scale, 1.8, 0);
        plinth.castShadow = true;
        archGrp.add(plinth);

        const px = as.x + Math.cos(as.rotY) * side * 13.5 * as.scale;
        const pz = as.z - Math.sin(as.rotY) * side * 13.5 * as.scale;
        const pBody = new CANNON.Body({ mass: 0 });
        pBody.addShape(new CANNON.Cylinder(3.2 * as.scale, 4.2 * as.scale, 10, 8));
        pBody.position.set(px, ay + 4.5, pz);
        this._addBody(pBody);
        this.obstacles.push({ x: px, z: pz, radius: 3.6 * as.scale });
      }
      this.group.add(archGrp);
      this._registerCullable(archGrp, as.x, as.z);
    }

    this._buildDesertStuntRamp(-280, 725, 0.25);
    this._buildDesertStuntRamp(215, 760, -0.4);
    this._buildDustDevilsAndTumbleweeds();

    this._buildRoute66Outpost(80, 674);
    this._buildRoute66Motel(136, 680);
    this._buildDesertAirstrip(-460, 820);
  }

  _buildDesertStuntRamp(rx, rz, rotY) {
    const ry = this.getTerrainHeight(rx, rz);
    const len = 14.0;
    const width = 6.2;
    const rise = 3.2;
    const pitch = Math.atan2(rise, len);
    const hyp = Math.hypot(len, rise);

    const rampGrp = new THREE.Group();
    rampGrp.position.set(rx, ry, rz);
    rampGrp.rotation.y = rotY;

    const deckMat = new THREE.MeshStandardMaterial({
      map: this.woodTex.map,
      color: '#9c6c3b',
      roughness: 0.78,
    });
    const hazardMat = new THREE.MeshBasicMaterial({ color: '#ffbe2b' });

    const deck = new THREE.Mesh(new THREE.BoxGeometry(width, 0.36, hyp), deckMat);
    deck.position.set(0, rise * 0.5 - 0.18 * Math.cos(pitch), 0);
    deck.rotation.x = pitch;
    deck.castShadow = true;
    deck.receiveShadow = true;
    rampGrp.add(deck);

    for (const sx of [-width * 0.44, width * 0.44]) {
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.4, hyp), hazardMat);
      stripe.position.set(sx, rise * 0.5 - 0.16, 0);
      stripe.rotation.x = pitch;
      rampGrp.add(stripe);
    }

    const support = new THREE.Mesh(new THREE.BoxGeometry(width - 0.4, rise, 1.4), deckMat);
    support.position.set(0, rise * 0.5, -len * 0.45);
    support.castShadow = true;
    rampGrp.add(support);

    this.group.add(rampGrp);
    this._registerCullable(rampGrp, rx, rz);

    const rampBody = new CANNON.Body({ mass: 0 });
    rampBody.addShape(new CANNON.Box(new CANNON.Vec3(width * 0.5, 0.18, hyp * 0.5)));
    rampBody.position.set(rx, ry + rise * 0.5 - 0.18 * Math.cos(pitch), rz);
    rampBody.quaternion.setFromEuler(pitch, rotY, 0, 'YXZ');
    this._addBody(rampBody);

    this._desertRamps.push({ x: rx, z: rz, y: ry, rotY, halfW: width * 0.5, halfL: len * 0.5, rise });
  }

  _buildDustDevilsAndTumbleweeds() {
    const rand = mulberry32(9901);
    const dustMat = new THREE.MeshBasicMaterial({
      color: '#d99e72',
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this._disposables.push(dustMat);

    const devilCenters = [
      { x: -160, z: 780 },
      { x: 180, z: 860 },
      { x: -640, z: 740 },
    ];
    for (let i = 0; i < devilCenters.length; i++) {
      const dc = devilCenters[i];
      const devil = new THREE.Group();
      for (let r = 0; r < 6; r++) {
        const ring = new THREE.Mesh(
          new THREE.CylinderGeometry(1.6 + r * 0.75, 0.9 + r * 0.65, 2.2, 12, 1, true),
          dustMat
        );
        ring.position.y = 1.1 + r * 2.0;
        devil.add(ring);
      }
      const gy = this.getTerrainHeight(dc.x, dc.z);
      devil.position.set(dc.x, gy, dc.z);
      this.group.add(devil);
      this.dustDevils.push({
        group: devil,
        cx: dc.x,
        cz: dc.z,
        radius: 36 + i * 14,
        phase: i * 2.1,
      });
    }

    const tumbleMat = new THREE.MeshStandardMaterial({
      color: '#8f6f46',
      roughness: 0.96,
      wireframe: true,
    });
    const tumbleGeo = new THREE.IcosahedronGeometry(0.55, 1);
    this._disposables.push(tumbleMat, tumbleGeo);

    for (let i = 0; i < 10; i++) {
      const tw = new THREE.Mesh(tumbleGeo, tumbleMat);
      tw.castShadow = true;
      const sx = -720 + rand() * 1200;
      const sz = 440 + rand() * 520;
      tw.position.set(sx, this.getTerrainHeight(sx, sz) + 0.55, sz);
      this.group.add(tw);
      this.tumbleweeds.push({
        mesh: tw,
        anchorX: sx,
        anchorZ: sz,
        phase: rand() * Math.PI * 2,
        speed: 3.5 + rand() * 2.5,
      });
    }
  }

  _buildRoute66Outpost(ox, oz) {
    const outpost = new THREE.Group();
    outpost.position.set(ox, 0, oz);

    const concreteMat = new THREE.MeshStandardMaterial({
      map: this.concreteTex.map,
      normalMap: this.concreteTex.normalMap,
      color: '#b8ac9e',
      roughness: 0.85,
    });
    const dinerMat = new THREE.MeshStandardMaterial({
      color: '#e6d7c4',
      map: this.brickTex.map,
      normalMap: this.brickTex.normalMap,
      roughness: 0.78,
    });
    const trimMat = new THREE.MeshStandardMaterial({ color: '#d9483b', roughness: 0.45 });
    const pumpMat = new THREE.MeshStandardMaterial({ color: '#f0ece6', roughness: 0.4 });
    const glassMat = new THREE.MeshPhysicalMaterial({
      map: this.mansionWinTex.map,
      emissiveMap: this.mansionWinTex.emissiveMap,
      emissive: new THREE.Color('#ffcf86'),
      emissiveIntensity: 0.65,
      roughness: 0.14,
      clearcoat: 0.85,
    });

    const apron = new THREE.Mesh(new THREE.BoxGeometry(44, 0.12, 34), concreteMat);
    apron.position.y = 0.06;
    apron.receiveShadow = true;
    outpost.add(apron);

    const canopy = new THREE.Mesh(new THREE.BoxGeometry(20, 0.85, 11), trimMat);
    canopy.position.set(-4, 5.2, -5);
    canopy.castShadow = true;
    outpost.add(canopy);

    const canopyBody = new CANNON.Body({ mass: 0 });
    canopyBody.addShape(new CANNON.Box(new CANNON.Vec3(10, 0.45, 5.5)));
    canopyBody.position.set(ox - 4, 5.2, oz - 5);
    this._addBody(canopyBody);

    const canopyNeon = new THREE.Mesh(
      new THREE.BoxGeometry(20.2, 0.2, 11.2),
      new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff9642').multiplyScalar(1.25) })
    );
    canopyNeon.position.set(-4, 5.65, -5);
    outpost.add(canopyNeon);

    for (const cx of [-11, 3]) {
      for (const cz of [-8.5, -1.5]) {
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 5.2, 8), pumpMat);
        col.position.set(cx, 2.6, cz);
        col.castShadow = true;
        outpost.add(col);

        const colBody = new CANNON.Body({ mass: 0 });
        colBody.addShape(new CANNON.Cylinder(0.25, 0.25, 5.2, 8));
        colBody.position.set(ox + cx, 2.6, oz + cz);
        this._addBody(colBody);
        this.obstacles.push({ x: ox + cx, z: oz + cz, radius: 0.35 });
      }
    }

    for (const px of [-7.5, -0.5]) {
      const island = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.24, 1.4), concreteMat);
      island.position.set(px, 0.18, -5);
      outpost.add(island);

      for (const dx of [-1.1, 1.1]) {
        const pump = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.65, 0.55), pumpMat);
        pump.position.set(px + dx, 1.1, -5);
        pump.castShadow = true;
        outpost.add(pump);

        const screen = new THREE.Mesh(
          new THREE.PlaneGeometry(0.46, 0.34),
          new THREE.MeshBasicMaterial({ color: '#7dffb2' })
        );
        screen.position.set(px + dx, 1.4, -4.71);
        outpost.add(screen);
      }

      const iBody = new CANNON.Body({ mass: 0 });
      iBody.addShape(new CANNON.Box(new CANNON.Vec3(2.1, 1.0, 0.7)));
      iBody.position.set(ox + px, 1.0, oz - 5);
      this._addBody(iBody);
      this._registerBoxCollider(ox + px, oz - 5, 2.1, 0.75);
    }

    const diner = new THREE.Mesh(new THREE.BoxGeometry(20, 4.6, 10), dinerMat);
    diner.position.set(-4, 2.3, 8);
    diner.castShadow = true;
    diner.receiveShadow = true;
    outpost.add(diner);

    const dinerGlass = new THREE.Mesh(new THREE.BoxGeometry(14, 2.6, 0.25), glassMat);
    dinerGlass.position.set(-4, 2.0, 2.95);
    outpost.add(dinerGlass);

    const dinerBody = new CANNON.Body({ mass: 0 });
    dinerBody.addShape(new CANNON.Box(new CANNON.Vec3(10, 2.3, 5)));
    dinerBody.position.set(ox - 4, 2.3, oz + 8);
    this._addBody(dinerBody);
    this._registerBoxCollider(ox - 4, oz + 8, 10, 5);

    const totemPole = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.3, 9.5, 8), new THREE.MeshStandardMaterial({ color: '#3b3e45' }));
    totemPole.position.set(14, 4.75, -10);
    outpost.add(totemPole);

    const totemBody = new CANNON.Body({ mass: 0 });
    totemBody.addShape(new CANNON.Cylinder(0.28, 0.34, 9.5, 8));
    totemBody.position.set(ox + 14, 4.75, oz - 10);
    this._addBody(totemBody);
    this.obstacles.push({ x: ox + 14, z: oz - 10, radius: 0.42 });

    const signTex = createNeonSignTexture('ROUTE 66', {
      subtext: 'MOJAVE GAS & DINER',
      color: '#ff5247',
      accentColor: '#ffe066',
    });
    this._disposables.push(signTex);
    const signBox = new THREE.Mesh(
      new THREE.BoxGeometry(7.2, 3.0, 0.45),
      [
        trimMat, trimMat, trimMat, trimMat,
        new THREE.MeshBasicMaterial({ map: signTex }),
        new THREE.MeshBasicMaterial({ map: signTex }),
      ]
    );
    signBox.position.set(14, 8.6, -10);
    outpost.add(signBox);

    const outLight = new THREE.PointLight('#ffaa5e', 20, 40, 1.5);
    outLight.position.set(-4, 4.4, -5);
    outpost.add(outLight);

    const dummy = new THREE.Object3D();
    dummy.position.set(ox - 12, 0.12, oz + 2.2);
    dummy.rotation.set(0, Math.PI, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    this._benchTransforms.push(dummy.matrix.clone());

    this.group.add(outpost);
    this._registerCullable(outpost, ox, oz);
  }

  _buildRoute66Motel(mx, mz) {
    const motel = new THREE.Group();
    motel.name = 'Route66StarlightMotel';
    motel.position.set(mx, 0, mz);

    const concreteMat = new THREE.MeshStandardMaterial({
      map: this.concreteTex.map,
      normalMap: this.concreteTex.normalMap,
      color: '#b8ac9c',
      roughness: 0.86,
    });
    const wallMat = new THREE.MeshStandardMaterial({
      map: this.brickTex.map,
      normalMap: this.brickTex.normalMap,
      color: '#edd4b8',
      roughness: 0.84,
    });
    const roofMat = new THREE.MeshStandardMaterial({ color: '#3b8b9c', roughness: 0.6 });
    const doorMat = new THREE.MeshStandardMaterial({ color: '#d9483b', roughness: 0.55 });
    const postMat = new THREE.MeshStandardMaterial({ color: '#efe7dc', roughness: 0.6 });

    const lot = new THREE.Mesh(new THREE.BoxGeometry(36, 0.12, 24), concreteMat);
    lot.position.y = 0.06;
    lot.receiveShadow = true;
    motel.add(lot);

    const wing = new THREE.Mesh(new THREE.BoxGeometry(28, 3.8, 7.2), wallMat);
    wing.position.set(0, 1.9, 5.5);
    wing.castShadow = true;
    wing.receiveShadow = true;
    motel.add(wing);

    const overhang = new THREE.Mesh(new THREE.BoxGeometry(29.2, 0.32, 9.8), roofMat);
    overhang.position.set(0, 3.9, 4.3);
    overhang.castShadow = true;
    motel.add(overhang);

    for (let dx = -10.5; dx <= 10.5; dx += 4.2) {
      const door = new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.2, 0.12), doorMat);
      door.position.set(dx, 1.15, 1.88);
      motel.add(door);

      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 3.8, 6), postMat);
      post.position.set(dx + 2.1, 1.9, -0.3);
      post.castShadow = true;
      motel.add(post);
    }

    const motelSignTex = createNeonSignTexture('STARLIGHT MOTEL', {
      subtext: 'VACANCY · AIR COOLED',
      color: '#ff4eb8',
      accentColor: '#3cf2ff',
    });
    this._disposables.push(motelSignTex);
    const signPole = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 7.2, 8), postMat);
    signPole.position.set(-14, 3.6, -7.5);
    motel.add(signPole);

    const signBoard = new THREE.Mesh(
      new THREE.BoxGeometry(6.6, 2.5, 0.4),
      [
        roofMat, roofMat, roofMat, roofMat,
        new THREE.MeshBasicMaterial({ map: motelSignTex }),
        new THREE.MeshBasicMaterial({ map: motelSignTex }),
      ]
    );
    signBoard.position.set(-14, 6.8, -7.5);
    motel.add(signBoard);

    this.group.add(motel);
    this._registerCullable(motel, mx, mz);

    const mBody = new CANNON.Body({ mass: 0 });
    mBody.addShape(new CANNON.Box(new CANNON.Vec3(14, 2.0, 3.6)));
    mBody.position.set(mx, 2.0, mz + 5.5);
    this._addBody(mBody);
    this._registerBoxCollider(mx, mz + 5.5, 14, 3.6);
  }

  _buildParkedAircraft(px, py, pz, yaw, bodyColor, accentColor) {
    const plane = new THREE.Group();
    plane.position.set(px, py, pz);
    plane.rotation.y = yaw;

    const fuseMat = new THREE.MeshStandardMaterial({ color: bodyColor, roughness: 0.35, metalness: 0.25 });
    const stripeMat = new THREE.MeshStandardMaterial({ color: accentColor, roughness: 0.35 });
    const glassMat = new THREE.MeshPhysicalMaterial({ color: '#1b2c3b', roughness: 0.08, clearcoat: 0.9 });
    const tireMat = new THREE.MeshStandardMaterial({ color: '#181a1e', roughness: 0.85 });
    const propMat = new THREE.MeshStandardMaterial({ color: '#2b303a', roughness: 0.3, metalness: 0.82 });

    const fuselage = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.72, 6.8, 12), fuseMat);
    fuselage.rotation.x = Math.PI / 2;
    fuselage.position.set(0, 1.45, 0);
    fuselage.castShadow = true;
    plane.add(fuselage);

    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.68, 1.5, 12), stripeMat);
    nose.rotation.x = Math.PI / 2;
    nose.position.set(0, 1.45, 4.15);
    nose.castShadow = true;
    plane.add(nose);

    const canopy = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.65, 2.2), glassMat);
    canopy.position.set(0, 1.98, 1.1);
    plane.add(canopy);

    const wing = new THREE.Mesh(new THREE.BoxGeometry(11.6, 0.16, 1.85), fuseMat);
    wing.position.set(0, 2.38, 0.75);
    wing.castShadow = true;
    plane.add(wing);

    const wingTipL = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.18, 1.88), stripeMat);
    wingTipL.position.set(-5.6, 2.38, 0.75);
    const wingTipR = wingTipL.clone();
    wingTipR.position.x = 5.6;
    plane.add(wingTipL, wingTipR);

    for (const sx of [-1, 1]) {
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.55, 6), propMat);
      strut.rotation.z = sx * 0.75;
      strut.position.set(sx * 1.45, 1.78, 0.75);
      plane.add(strut);
    }

    const vFin = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.65, 1.25), stripeMat);
    vFin.position.set(0, 2.25, -3.1);
    vFin.castShadow = true;
    const hStab = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.12, 0.95), fuseMat);
    hStab.position.set(0, 1.58, -3.15);
    plane.add(vFin, hStab);

    const propA = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.16, 0.05), propMat);
    propA.position.set(0, 1.45, 4.95);
    const propB = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.3, 0.05), propMat);
    propB.position.set(0, 1.45, 4.95);
    plane.add(propA, propB);

    const gearCoords = [
      [0, 0.35, 3.0],
      [-1.15, 0.35, -0.35],
      [1.15, 0.35, -0.35],
    ];
    for (const [gx, gy, gz] of gearCoords) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.0, 6), propMat);
      leg.position.set(gx, gy + 0.45, gz);
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.22, 12), tireMat);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(gx, gy, gz);
      wheel.castShadow = true;
      plane.add(leg, wheel);
    }

    return plane;
  }

  _buildDesertAirstrip(ax, az) {
    const airstrip = new THREE.Group();
    airstrip.position.set(ax, 0.4, az);

    const tarmacMat = new THREE.MeshStandardMaterial({
      map: this.weatheredAsphaltTex.map,
      roughnessMap: this.weatheredAsphaltTex.roughnessMap,
      normalMap: this.weatheredAsphaltTex.normalMap,
      color: '#4e4844',
      roughness: 0.9,
    });
    const stripeMat = new THREE.MeshBasicMaterial({ color: '#dfd6c8' });
    const metalMat = new THREE.MeshStandardMaterial({ color: '#7a756f', roughness: 0.68, metalness: 0.55 });
    const rustMat = new THREE.MeshStandardMaterial({ color: '#8f5236', roughness: 0.85, metalness: 0.3 });

    const runway = new THREE.Mesh(new THREE.BoxGeometry(320, 0.16, 28), tarmacMat);
    runway.position.y = 0.08;
    runway.receiveShadow = true;
    airstrip.add(runway);

    const dashGeo = new THREE.PlaneGeometry(1.0, 1.0);
    dashGeo.rotateX(-Math.PI / 2);
    const markingMatrices = [];
    const dummy = new THREE.Object3D();

    for (let rx = -140; rx <= 140; rx += 18) {
      dummy.position.set(rx, 0.18, 0);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(8.5, 1, 0.55);
      dummy.updateMatrix();
      markingMatrices.push(dummy.matrix.clone());
    }
    for (const endX of [-152, 152]) {
      for (let tz = -10; tz <= 10; tz += 3.2) {
        dummy.position.set(endX, 0.18, tz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(10, 1, 1.2);
        dummy.updateMatrix();
        markingMatrices.push(dummy.matrix.clone());
      }
    }
    const runwayMarkings = buildInstanced(dashGeo, stripeMat, markingMatrices);
    if (runwayMarkings) airstrip.add(runwayMarkings);

    for (const [idx, hx] of [-65, -20].entries()) {
      const hz = -36;
      const hangar = new THREE.Group();
      hangar.position.set(hx, 0, hz);

      const wallL = new THREE.Mesh(new THREE.BoxGeometry(1.0, 9.0, 28), metalMat);
      wallL.position.set(-12, 4.5, 0);
      wallL.castShadow = true;
      const wallR = wallL.clone();
      wallR.position.x = 12;

      const roof = new THREE.Mesh(new THREE.CylinderGeometry(12.5, 12.5, 28, 14, 1, false, 0, Math.PI), rustMat);
      roof.rotation.z = Math.PI / 2;
      roof.rotation.y = Math.PI / 2;
      roof.position.y = 9.0;
      roof.castShadow = true;
      hangar.add(wallL, wallR, roof);
      airstrip.add(hangar);

      const parkedPlane = this._buildParkedAircraft(
        hx,
        0.16,
        hz + 1.5,
        0,
        idx === 0 ? '#f2ece4' : '#d6e3eb',
        idx === 0 ? '#d9483b' : '#2579a8'
      );
      airstrip.add(parkedPlane);

      const pBody = new CANNON.Body({ mass: 0 });
      pBody.addShape(new CANNON.Box(new CANNON.Vec3(5.6, 1.4, 3.8)));
      pBody.position.set(ax + hx, 1.5, az + hz + 1.5);
      this._addBody(pBody);
      this._registerBoxCollider(ax + hx, az + hz + 1.5, 5.6, 3.8);

      for (const sx of [-12, 12]) {
        const wBody = new CANNON.Body({ mass: 0 });
        wBody.addShape(new CANNON.Box(new CANNON.Vec3(0.55, 4.5, 14)));
        wBody.position.set(ax + hx + sx, 4.9, az + hz);
        this._addBody(wBody);
        this._registerBoxCollider(ax + hx + sx, az + hz, 0.6, 14);
      }
    }

    const barWoodMat = new THREE.MeshStandardMaterial({ color: '#e67e22', roughness: 0.7 });
    const barLegMat = new THREE.MeshStandardMaterial({ color: '#2c333d', roughness: 0.45, metalness: 0.7 });
    for (const bx of [-42, -3, 32, 68]) {
      const grp = new THREE.Group();
      grp.position.set(bx, 0.16, -18);
      grp.rotation.y = Math.PI / 2;
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.34, 2.5), barWoodMat);
      rail.position.y = 0.88;
      rail.castShadow = true;
      grp.add(rail);
      for (const lz of [-0.95, 0.95]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.95, 0.08), barLegMat);
        leg.position.set(0, 0.475, lz);
        grp.add(leg);
      }
      airstrip.add(grp);
      this._proceduralBarricadeGroups.push(grp);

      dummy.position.set(ax + bx, 0.56, az - 18);
      dummy.rotation.set(0, Math.PI / 2, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      this._barricadeTransforms.push(dummy.matrix.clone());
    }

    const apronPlane = this._buildParkedAircraft(24, 0.16, -24, Math.PI * 0.35, '#f2d98d', '#b83232');
    airstrip.add(apronPlane);
    this._registerBoxCollider(ax + 24, az - 24, 4.8, 4.8);

    const ctrlTower = new THREE.Mesh(new THREE.BoxGeometry(6.5, 14, 6.5), rustMat);
    ctrlTower.position.set(42, 7, -34);
    ctrlTower.castShadow = true;
    airstrip.add(ctrlTower);

    const ctrlCab = new THREE.Mesh(
      new THREE.BoxGeometry(8.2, 3.6, 8.2),
      new THREE.MeshPhysicalMaterial({ color: '#39464d', roughness: 0.2, clearcoat: 0.7 })
    );
    ctrlCab.position.set(42, 15.2, -34);
    airstrip.add(ctrlCab);

    const towerBody = new CANNON.Body({ mass: 0 });
    towerBody.addShape(new CANNON.Box(new CANNON.Vec3(3.3, 8.5, 3.3)));
    towerBody.position.set(ax + 42, 0.4 + 8.5, az - 34);
    this._addBody(towerBody);
    this._registerBoxCollider(ax + 42, az - 34, 3.4, 3.4);

    const sockPole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 7.5, 6), metalMat);
    sockPole.position.set(58, 3.75, -24);
    airstrip.add(sockPole);

    const sockBody = new CANNON.Body({ mass: 0 });
    sockBody.addShape(new CANNON.Cylinder(0.12, 0.14, 7.5, 6));
    sockBody.position.set(ax + 58, 0.4 + 3.75, az - 24);
    this._addBody(sockBody);
    this.obstacles.push({ x: ax + 58, z: az - 24, radius: 0.28 });

    this.windsock = new THREE.Mesh(
      new THREE.ConeGeometry(0.45, 2.2, 10, 1, true),
      new THREE.MeshStandardMaterial({ color: '#ff6d2e', side: THREE.DoubleSide, roughness: 0.7 })
    );
    this.windsock.rotation.z = -Math.PI / 2;
    this.windsock.position.set(59.1, 7.2, -24);
    airstrip.add(this.windsock);

    this.group.add(airstrip);
    this._registerCullable(airstrip, ax, az);
  }

  _buildOceanDriveSouthExtension() {
    const bwMat = new THREE.MeshStandardMaterial({
      map: this.woodTex.map,
      normalMap: this.woodTex.normalMap,
      roughness: 0.85,
    });
    const boardwalkExt = new THREE.Mesh(new THREE.BoxGeometry(6.5, 0.34, 195), bwMat);
    boardwalkExt.position.set(WORLD.boardwalkOuterX - 3.2, 0.17, 222);
    boardwalkExt.receiveShadow = true;
    this.group.add(boardwalkExt);

    const cabanaFrameMat = new THREE.MeshStandardMaterial({ color: '#efe7dc', roughness: 0.55 });
    const stripeA = new THREE.MeshStandardMaterial({ color: '#3cf2ff', roughness: 0.65, side: THREE.DoubleSide });
    const stripeB = new THREE.MeshStandardMaterial({ color: '#ff4eb8', roughness: 0.65, side: THREE.DoubleSide });

    const cabanaZs = [-62, -26, 26, 62, 152, 196, 240];
    cabanaZs.forEach((cz, idx) => {
      const cx = WORLD.boardwalkOuterX + 14;
      const cab = new THREE.Group();
      cab.position.set(cx, 0.05, cz);

      const deck = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.18, 4.2), bwMat);
      deck.position.y = 0.09;
      cab.add(deck);

      for (const px of [-1.85, 1.85]) {
        for (const pz of [-1.85, 1.85]) {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.7, 0.14), cabanaFrameMat);
          post.position.set(px, 1.45, pz);
          post.castShadow = true;
          cab.add(post);
        }
      }
      const roof = new THREE.Mesh(
        new THREE.ConeGeometry(3.2, 1.1, 4),
        idx % 2 === 0 ? stripeA : stripeB
      );
      roof.position.y = 3.25;
      roof.rotation.y = Math.PI / 4;
      roof.castShadow = true;
      cab.add(roof);

      this.group.add(cab);
      this._registerCullable(cab, cx, cz);
      this._registerBoxCollider(cx, cz, 2.0, 2.0);
    });
  }

  _buildExpanded2400Perimeter() {
    const b = this.bounds;
    const makeWall = (x, y, z, hx, hy, hz) => {
      const body = new CANNON.Body({ mass: 0 });
      body.addShape(new CANNON.Box(new CANNON.Vec3(hx, hy, hz)));
      body.position.set(x, y, z);
      this._addBody(body);
    };
    makeWall(0, 12, b.minZ - 2, 1220, 24, 2);
    makeWall(0, 12, b.maxZ + 2, 1220, 24, 2);
    makeWall(b.maxX + 2, 12, 0, 2, 24, 1220);
    makeWall(b.minX - 2, 12, 0, 2, 24, 1220);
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

      const craneEntry = pickFirst(/crane|tower[-_ ]?crane/);
      const benchEntry = pickFirst(/bench/);
      const barricadeEntry = pickFirst(/barricade|fence|barrier/);

      const appleTreeEntry = pickFirst(/apple[-_ ]?tree/);
      const planeTreeEntry = pickFirst(/plane[-_ ]?tree|sycamore/);
      const cypressEntry = pickFirst(/bald[-_ ]?cypress|cypress/);
      const treeFallbacks = pickAll(/broadleaf|oak/, /apple[-_ ]?tree|plane[-_ ]?tree|cypress/);

      const maleFernEntry = pickFirst(/male[-_ ]?fern/);
      const treeFernEntry = pickFirst(/tree[-_ ]?fern/);
      const fernFallbacks = pickAll(/fern|undergrowth/, /male[-_ ]?fern|tree[-_ ]?fern/);

      const loadEntry = async (entry) => (entry ? (await loadSharedGlb(entry.url))?.scene || null : null);

      const [
        craneScene,
        benchScene,
        barricadeScene,
        appleScene,
        planeScene,
        cypressScene,
        maleFernScene,
        treeFernScene,
        ...extraScenes
      ] = await Promise.all([
        loadEntry(craneEntry),
        loadEntry(benchEntry),
        loadEntry(barricadeEntry),
        loadEntry(appleTreeEntry),
        loadEntry(planeTreeEntry),
        loadEntry(cypressEntry),
        loadEntry(maleFernEntry),
        loadEntry(treeFernEntry),
        ...treeFallbacks.map(loadEntry),
        ...fernFallbacks.map(loadEntry),
      ]);

      if (this._disposed) return;

      const extraBroadleaf = extraScenes.slice(0, treeFallbacks.length).filter(Boolean);
      const extraFerns = extraScenes.slice(treeFallbacks.length).filter(Boolean);

      if (craneScene && this._craneHydrationSlots.length) {
        const box = new THREE.Box3().setFromObject(craneScene);
        const size = box.getSize(new THREE.Vector3());
        const center = box.getCenter(new THREE.Vector3());

        for (const slot of this._craneHydrationSlots) {
          const pivot = new THREE.Group();
          pivot.position.copy(slot.pos);

          const clone = craneScene.clone(true);
          const scale = Math.min(
            slot.targetSize.x / Math.max(size.x, 0.01),
            slot.targetSize.y / Math.max(size.y, 0.01)
          );
          clone.scale.setScalar(scale);
          clone.position.set(
            -center.x * scale,
            -box.min.y * scale,
            -center.z * scale
          );

          let jibSubNode = null;
          clone.traverse((c) => {
            if (!jibSubNode && /jib|boom|arm|turret|head/i.test(c.name || '')) {
              jibSubNode = c;
            }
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
          pivot.add(clone);
          slot.group.add(pivot);
          if (slot.craneEntry) {
            slot.craneEntry.hydratedTarget = jibSubNode || pivot;
          }
        }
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

      const hillsideTrees = [
        appleScene ? { scene: appleScene, size: new THREE.Vector3(6.8, 8.8, 6.8) } : null,
        planeScene ? { scene: planeScene, size: new THREE.Vector3(7.4, 9.6, 7.4) } : null,
        ...extraBroadleaf.map((s) => ({ scene: s, size: new THREE.Vector3(6.8, 8.8, 6.8) })),
      ].filter(Boolean);

      if (hillsideTrees.length && this._broadleafTransforms.length) {
        const buckets = hillsideTrees.map(() => []);
        this._broadleafTransforms.forEach((mat, idx) => buckets[idx % hillsideTrees.length].push(mat));
        hillsideTrees.forEach((def, bIdx) => {
          if (!buckets[bIdx].length) return;
          const parts = extractGltfParts(def.scene, def.size, true);
          this._spawnInstancedGltf(parts, buckets[bIdx], { castShadow: true, receiveShadow: true });
        });
      }

      const cypressTargetScene = cypressScene || appleScene || planeScene || extraBroadleaf[0];
      if (cypressTargetScene && this._cypressTransforms.length) {
        const parts = extractGltfParts(cypressTargetScene, new THREE.Vector3(6.8, 10.6, 6.8), true);
        this._spawnInstancedGltf(parts, this._cypressTransforms, { castShadow: true, receiveShadow: true });
      }

      const fernVariants = [
        maleFernScene ? { scene: maleFernScene, size: new THREE.Vector3(1.6, 1.0, 1.6) } : null,
        treeFernScene ? { scene: treeFernScene, size: new THREE.Vector3(2.3, 2.6, 2.3) } : null,
        ...extraFerns.map((s) => ({ scene: s, size: new THREE.Vector3(1.6, 1.0, 1.6) })),
      ].filter(Boolean);

      if (fernVariants.length && this._fernTransforms.length) {
        const buckets = fernVariants.map(() => []);
        this._fernTransforms.forEach((mat, idx) => buckets[idx % fernVariants.length].push(mat));
        fernVariants.forEach((def, bIdx) => {
          if (!buckets[bIdx].length) return;
          const parts = extractGltfParts(def.scene, def.size, true);
          this._spawnInstancedGltf(parts, buckets[bIdx], { castShadow: false, receiveShadow: true });
        });
      }
    } catch {
      // Optional runtime manifest absent or empty; detailed procedural assets remain active
    }
  }

  sampleGroundHeight(x, z, currentY = 0.5) {
    const fl = this._fireLookout;
    if (x >= fl.x - 5.4 && x <= fl.x + 5.4 && z >= fl.z - 5.4 && z <= fl.z + 5.4) {
      const lx = x - fl.x;
      const lz = z - fl.z;
      if (lx >= 3.4 && lx <= 5.4 && lz >= -4.2 && lz <= 5.2 && currentY < fl.deckY - 0.6) {
        const t = THREE.MathUtils.clamp((5.2 - lz) / 9.4, 0, 1);
        return fl.baseY + t * (fl.deckY - fl.baseY);
      }
      if (currentY >= fl.deckY - 1.5) {
        return fl.deckY;
      }
      return fl.baseY + 0.5;
    }

    for (const pool of this._mansionPools) {
      const cosY = Math.cos(-pool.yaw);
      const sinY = Math.sin(-pool.yaw);
      const dx = x - pool.cx;
      const dz = z - pool.cz;
      const lx = dx * cosY + dz * sinY;
      const lz = -dx * sinY + dz * cosY;
      if (
        Math.abs(lx - pool.localCenterX) <= pool.halfW &&
        Math.abs(lz - pool.localCenterZ) <= pool.halfD
      ) {
        return pool.floorY;
      }
    }

    for (const ramp of this._desertRamps) {
      const cosY = Math.cos(-ramp.rotY);
      const sinY = Math.sin(-ramp.rotY);
      const dx = x - ramp.x;
      const dz = z - ramp.z;
      const lx = dx * cosY + dz * sinY;
      const lz = -dx * sinY + dz * cosY;
      if (Math.abs(lx) <= ramp.halfW && Math.abs(lz) <= ramp.halfL) {
        const t = THREE.MathUtils.clamp((ramp.halfL - lz) / (ramp.halfL * 2), 0, 1);
        return ramp.y + t * ramp.rise;
      }
    }

    if (z >= -318.3 && z <= -301.7) {
      if (x >= -145 && x < -35) {
        return ((x + 145) / 110) * this.causewayDeckY;
      }
      if (x >= -35 && x <= 265) {
        return this.causewayDeckY;
      }
      if (x > 265 && x <= 372) {
        return THREE.MathUtils.lerp(this.causewayDeckY, 0.28, (x - 265) / 107);
      }
    }

    if (Math.hypot(x - 408, z + 310) <= 42) {
      return 0.28;
    }

    if (x >= -765 && x <= -685 && z >= -743.8 && z <= -736.2) {
      return this.suspensionBridgeY;
    }

    if (x >= -620 && x <= -300 && z >= 806 && z <= 834) {
      return 0.56;
    }

    return this.getTerrainHeight(x, z);
  }

  getRegionAt(x, z) {
    if (z >= -322 && z <= -298 && x >= -150 && x <= 450) return 'MACARTHUR CAUSEWAY';
    if (Math.hypot(x + 600, z - 110) < 55) return 'SAFEHOUSE MANSION';
    if (Math.hypot(x + 460, z - 820) < 195) return 'DESERT AIRSTRIP';
    if (Math.hypot(x - 80, z - 665) < 55) return 'ROUTE 66 OUTPOST';
    if (Math.hypot(x - 136, z - 680) < 42) return 'STARLIGHT MOTEL';
    if (x < -330 && z < -290) {
      if (Math.hypot(x + 725, z + 740) < 95) return 'LEONIDA CANYON';
      return 'MT. LEONIDA';
    }
    if (x < -330 && z >= -290 && z <= 420) return 'STARLIGHT HILLS';
    if (z > 330) return 'REDROCK DESERT';
    if (x >= 12 && z <= -130) return 'VICE HARBOR';
    if (x <= -42) return 'DOWNTOWN VICE';
    return 'OCEAN DRIVE';
  }

  update(dt, elapsed, playerPos = null) {
    if (!this._hydrationStarted && playerPos) {
      const outer = [{ x: -820, z: 55 }, { x: -480, z: 640 }, { x: -520, z: -480 }, { x: -145, z: 800 }];
      if (outer.some((p) => (p.x - playerPos.x) ** 2 + (p.z - playerPos.z) ** 2 <= 450 ** 2)) {
        this._hydrationStarted = true;
        void this._hydrateFromRuntimeManifest();
      }
    }
    const safeDt = Math.min(Math.max(dt || 0.016, 0.001), 0.05);
    this._meadowTimeUniform.value = elapsed;

    if (this.canyonWaterNormal) {
      this.canyonWaterNormal.offset.y = -(elapsed * 0.14) % 1;
    }
    for (const sp of this.waterfallMistSprites) {
      const cycle = (elapsed * 0.45 + sp.phase) % 1;
      sp.sprite.position.y = sp.baseY + cycle * 4.8;
      sp.sprite.position.x = sp.baseX - cycle * 3.5;
      sp.sprite.material.opacity = Math.sin(cycle * Math.PI) * 0.5;
      const sc = 5.5 + cycle * 4.2;
      sp.sprite.scale.set(sc, sc * 0.72, 1);
    }

    for (const dd of this.dustDevils) {
      const ang = elapsed * 0.25 + dd.phase;
      const nx = dd.cx + Math.cos(ang) * dd.radius;
      const nz = dd.cz + Math.sin(ang * 0.8) * dd.radius;
      dd.group.position.set(nx, this.getTerrainHeight(nx, nz), nz);
      dd.group.rotation.y = elapsed * 5.2;
    }

    for (const tw of this.tumbleweeds) {
      const ang = elapsed * 0.42 + tw.phase;
      const tx = tw.anchorX + Math.sin(ang) * 28;
      const tz = tw.anchorZ + Math.cos(ang * 0.7) * 22;
      const bounce = Math.abs(Math.sin(elapsed * tw.speed + tw.phase)) * 0.55;
      tw.mesh.position.set(tx, this.getTerrainHeight(tx, tz) + 0.55 + bounce, tz);
      tw.mesh.rotation.x += safeDt * tw.speed;
      tw.mesh.rotation.z += safeDt * tw.speed * 0.7;
    }

    if (this.windsock) {
      this.windsock.rotation.y = Math.sin(elapsed * 2.2) * 0.25;
      this.windsock.rotation.z = -Math.PI / 2 + Math.sin(elapsed * 3.8) * 0.12;
    }
    for (let i = 0; i < this.cranes.length; i++) {
      const c = this.cranes[i];
      const target = c.hydratedTarget || c.proceduralJib;
      if (target) {
        target.rotation.y = Math.sin(elapsed * 0.12 + i * 2.1) * 0.45;
      }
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

    for (const d of this._disposables) d?.dispose?.();
    this._disposables.length = 0;
    for (const hd of this._hydratedDisposables) hd?.dispose?.();
    this._hydratedDisposables.length = 0;
    if (this.meadowBladeTex) {
      this.meadowBladeTex.map?.dispose?.();
      this.meadowBladeTex.alphaMap?.dispose?.();
    }
    this.group.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        mats.forEach((m) => m.dispose());
      }
    });
    this.scene.remove(this.group);
    if (typeof window !== 'undefined' && window.__regionManager === this) {
      window.__regionManager = null;
    }
  }
}
