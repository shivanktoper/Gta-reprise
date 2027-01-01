import * as THREE from 'three';
import { enqueueAssetLoad } from '../core/AssetLoadQueue.js';

const localPbrLoader = new THREE.TextureLoader();
const pbrSetCache = new Map();
const pbrImageQueue = [];
let pbrQueueTimer = 0;
let pbrQueueRunning = false;
let pbrHydrationEnabled = false;

const MAX_ANISOTROPY_CAP = 4;

function capAnisotropy(val = MAX_ANISOTROPY_CAP) {
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) return MAX_ANISOTROPY_CAP;
  return Math.min(MAX_ANISOTROPY_CAP, Math.max(1, num));
}

/**
 * Registry of all 30 2K (2048x2048) Poly Haven PBR maps sitting on disk across
 * public/textures/stage11/ (12 maps / 4 sets) and public/textures/ultra/ (18 maps / 6 sets).
 * Each set provides 3 maps using the exact filenames on disk:
 *   *_albedo_2k.jpg, *_nor_gl_2k.jpg, *_roughness_2k.jpg
 */
export const STAGE11_PBR_SETS = [
  'stage11/coastal_seawall_concrete',
  'stage11/glass_steel_facade',
  'stage11/lush_meadow_grass',
  'stage11/tire_worn_asphalt',
];

export const ULTRA_PBR_SETS = [
  'ultra/brick_wall',
  'ultra/concrete_wall',
  'ultra/mountain_cliff_rock',
  'ultra/sidewalk_paving',
  'ultra/tropical_seabed_sand',
  'ultra/weathered_asphalt',
];

export const ALL_2K_PBR_PREFIXES = [...STAGE11_PBR_SETS, ...ULTRA_PBR_SETS];

const VERIFIED_2K_PREFIX_SET = new Set(ALL_2K_PBR_PREFIXES);

export const ALL_2K_PBR_MAPS = ALL_2K_PBR_PREFIXES.flatMap((prefix) => [
  `/textures/${prefix}_albedo_2k.jpg`,
  `/textures/${prefix}_nor_gl_2k.jpg`,
  `/textures/${prefix}_roughness_2k.jpg`,
]);

export function enablePbrTextureHydration() {
  pbrHydrationEnabled = true;
  if (pbrImageQueue.length && !pbrQueueTimer && !pbrQueueRunning) {
    pbrQueueTimer = setTimeout(startNextPbrImage, 0);
  }
}

/**
 * Alias table resolving all legacy Stage 11 / Ultra / bare texture requests
 * directly to the exact 10 2K texture prefixes on disk (zero 404s or SPA HTML fallbacks).
 */
export const PBR_PREFIX_ALIASES = {
  // Stage 11 legacy names -> exact disk prefixes
  'stage11/asphalt_02': 'stage11/tire_worn_asphalt',
  asphalt_02: 'stage11/tire_worn_asphalt',
  tire_worn_asphalt: 'stage11/tire_worn_asphalt',

  'stage11/brick_wall_001': 'ultra/brick_wall',
  brick_wall_001: 'ultra/brick_wall',
  brick_wall: 'ultra/brick_wall',

  'stage11/concrete_floor_02': 'stage11/coastal_seawall_concrete',
  concrete_floor_02: 'stage11/coastal_seawall_concrete',
  coastal_seawall_concrete: 'stage11/coastal_seawall_concrete',

  'stage11/wood_planks': 'ultra/sidewalk_paving',
  wood_planks: 'ultra/sidewalk_paving',

  'stage11/beach_sand': 'ultra/tropical_seabed_sand',
  beach_sand: 'ultra/tropical_seabed_sand',
  tropical_seabed_sand: 'ultra/tropical_seabed_sand',

  glass_steel_facade: 'stage11/glass_steel_facade',
  'ultra/glass_steel_facade': 'stage11/glass_steel_facade',

  grass: 'stage11/lush_meadow_grass',
  'stage11/grass': 'stage11/lush_meadow_grass',
  'ultra/grass': 'stage11/lush_meadow_grass',
  lush_meadow_grass: 'stage11/lush_meadow_grass',

  // Ultra legacy names -> exact disk prefixes
  'ultra/coral_limestone': 'stage11/coastal_seawall_concrete',
  coral_limestone: 'stage11/coastal_seawall_concrete',

  'ultra/art_deco_stucco': 'ultra/concrete_wall',
  art_deco_stucco: 'ultra/concrete_wall',
  concrete_wall: 'ultra/concrete_wall',

  'ultra/terrazzo_plaza': 'ultra/sidewalk_paving',
  terrazzo_plaza: 'ultra/sidewalk_paving',
  sidewalk_paving: 'ultra/sidewalk_paving',

  'ultra/weathered_teak': 'ultra/weathered_asphalt',
  weathered_teak: 'ultra/weathered_asphalt',
  weathered_asphalt: 'ultra/weathered_asphalt',
  'stage11/weathered_asphalt': 'ultra/weathered_asphalt',

  'ultra/canyon_rock': 'ultra/mountain_cliff_rock',
  canyon_rock: 'ultra/mountain_cliff_rock',
  mountain_cliff_rock: 'ultra/mountain_cliff_rock',
};

const PBR_MAP_SUFFIXES = {
  albedo: 'albedo_2k.jpg',
  normal: 'nor_gl_2k.jpg',
  roughness: 'roughness_2k.jpg',
};

const _pbrBaseTextureCache = new Map();
const _preloadedSetsCache = new Map();
const _activeProceduralCanvases = new WeakSet();
let _grassSharedBase = null;

export function resolvePbrPrefix(prefix) {
  let clean = String(prefix || '')
    .trim()
    .replace(/^\/?textures\//i, '')
    .replace(/^\/+/, '')
    .replace(/_(?:albedo|nor_gl|roughness)_2k\.(?:jpg|jpeg|png)$/i, '');

  if (VERIFIED_2K_PREFIX_SET.has(clean)) {
    return clean;
  }

  const lower = clean.toLowerCase();
  if (PBR_PREFIX_ALIASES[lower]) {
    return PBR_PREFIX_ALIASES[lower];
  }

  const bare = lower.replace(/^(?:stage11|ultra)\//, '');
  if (PBR_PREFIX_ALIASES[bare]) {
    return PBR_PREFIX_ALIASES[bare];
  }

  // Heuristic keyword match before defaulting to concrete_wall so zero 404s occur
  if (lower.includes('grass') || lower.includes('meadow') || lower.includes('lawn')) {
    return 'stage11/lush_meadow_grass';
  }
  if (lower.includes('sand') || lower.includes('beach')) {
    return 'ultra/tropical_seabed_sand';
  }
  if (lower.includes('brick')) {
    return 'ultra/brick_wall';
  }
  if (lower.includes('rock') || lower.includes('cliff') || lower.includes('canyon')) {
    return 'ultra/mountain_cliff_rock';
  }
  if (lower.includes('glass') || lower.includes('facade')) {
    return 'stage11/glass_steel_facade';
  }
  if (lower.includes('tire') || lower.includes('asphalt_02')) {
    return 'stage11/tire_worn_asphalt';
  }
  if (lower.includes('asphalt')) {
    return 'ultra/weathered_asphalt';
  }
  if (lower.includes('paving') || lower.includes('sidewalk') || lower.includes('plaza')) {
    return 'ultra/sidewalk_paving';
  }
  if (lower.includes('seawall') || lower.includes('limestone')) {
    return 'stage11/coastal_seawall_concrete';
  }

  return 'ultra/concrete_wall';
}

function getOrLoadBasePbrTexture(url, isColor, maxAnisotropy) {
  const aniso = capAnisotropy(maxAnisotropy);
  let base = _pbrBaseTextureCache.get(url);
  if (!base) {
    const placeholder = typeof document !== 'undefined' ? document.createElement('canvas') : null;
    if (placeholder) {
      placeholder.width = 1;
      placeholder.height = 1;
      const ctx = placeholder.getContext('2d');
      if (ctx) { ctx.fillStyle = '#777'; ctx.fillRect(0, 0, 1, 1); }
    }
    base = new THREE.Texture(placeholder);
    base.userData ||= {};
    pbrImageQueue.push({ url, base, isColor, aniso });
    _pbrBaseTextureCache.set(url, base);
  }
  base.wrapS = THREE.RepeatWrapping;
  base.wrapT = THREE.RepeatWrapping;
  base.generateMipmaps = true;
  base.minFilter = THREE.LinearMipmapLinearFilter;
  base.magFilter = THREE.LinearFilter;
  base.anisotropy = aniso;
  if (isColor) base.colorSpace = THREE.SRGBColorSpace;
  return base;
}

function startNextPbrImage() {
      if (!pbrHydrationEnabled) { pbrQueueTimer = 0; return; }
      pbrQueueTimer = 0;
      if (pbrQueueRunning) return;
      const task = pbrImageQueue.shift();
      if (!task) return;
      pbrQueueRunning = true;
      const finish = () => {
        pbrQueueRunning = false;
        if (pbrImageQueue.length && !pbrQueueTimer) pbrQueueTimer = setTimeout(startNextPbrImage, 250);
      };
      void enqueueAssetLoad(() => new Promise((resolve) => localPbrLoader.load(task.url, (loaded) => {
          const tex = task.base;
          tex.image = loaded.image;
          if (tex.image && tex.image.width > 1024 && typeof document !== 'undefined') {
            const canvas = document.createElement('canvas');
            canvas.width = 1024;
            canvas.height = 1024;
            const ctx = canvas.getContext('2d', { alpha: false });
            ctx?.drawImage(tex.image, 0, 0, 1024, 1024);
            if (ctx) tex.image = canvas;
          }
          tex.needsUpdate = true;
          const waiting = tex.userData?.__pbrClonesWaiting || [];
          for (const clone of waiting) {
            clone.image = tex.image;
            clone.needsUpdate = true;
          }
          if (tex.userData) tex.userData.__pbrClonesWaiting = [];
          finish();
          resolve();
        }, undefined, () => {
          // Failed textures remain lightweight placeholders; continue draining the queue.
          finish();
          resolve();
      }))).catch(() => {
        finish();
      });
}

/**
 * Generates dedicated lush tropical coastal lawn / park grass PBR textures
 * (albedo + normal + roughness) for procedural fallback contexts.
 */
export function createGrassTextures(maxAnisotropy = 8, repeatX = 12, repeatY = 12) {
  const aniso = capAnisotropy(maxAnisotropy);

  if (!_grassSharedBase) {
    const size = 512;
    const albedoC = makeCanvas(size, size);
    const roughC = makeCanvas(size, size);
    const aCtx = albedoC.getContext('2d');
    const rCtx = roughC.getContext('2d');
    const aImg = aCtx.createImageData(size, size);
    const rImg = rCtx.createImageData(size, size);
    const heights = new Float32Array(size * size);

    const macroPatch = createTileNoise(6, 771, 3);
    const soilNoise = createTileNoise(18, 772, 3);
    const bladeFine = createTileNoise(96, 773, 2);
    const rand = mulberry32(774);

    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const patch = macroPatch(u, v);
        const soil = soilNoise(u, v);
        const blade = bladeFine(u, v);
        const micro = (rand() - 0.5) * 0.16;

        const dryMask = smoothstep(0.58, 0.85, soil) * 0.35;
        const lush = clamp01(0.45 + patch * 0.4 + (blade - 0.5) * 0.45);
        const h = clamp01(0.28 + blade * 0.52 + patch * 0.16 + micro * 0.25);
        heights[y * size + x] = h;

        const r = Math.round(clamp01((46 + lush * 32 + dryMask * 54 + micro * 20) / 255) * 255);
        const g = Math.round(clamp01((94 + lush * 48 + dryMask * 14 + micro * 24) / 255) * 255);
        const b = Math.round(clamp01((32 + lush * 22 + dryMask * 12 + micro * 12) / 255) * 255);

        const roughVal = clamp01(0.76 + (1.0 - lush) * 0.14 + dryMask * 0.08 + micro * 0.05);
        const rByte = Math.round(roughVal * 255);

        const idx = (y * size + x) * 4;
        aImg.data[idx] = r;
        aImg.data[idx + 1] = g;
        aImg.data[idx + 2] = b;
        aImg.data[idx + 3] = 255;

        rImg.data[idx] = rByte;
        rImg.data[idx + 1] = rByte;
        rImg.data[idx + 2] = rByte;
        rImg.data[idx + 3] = 255;
      }
    }

    aCtx.putImageData(aImg, 0, 0);
    rCtx.putImageData(rImg, 0, 0);

    for (let i = 0; i < 2400; i++) {
      const bx = rand() * size;
      const by = rand() * size;
      const len = 5 + rand() * 9;
      const ang = -Math.PI * 0.5 + (rand() - 0.5) * 0.9;
      const tone = rand();
      aCtx.strokeStyle =
        tone > 0.65
          ? 'rgba(116, 162, 68, 0.34)'
          : tone > 0.25
            ? 'rgba(58, 108, 42, 0.38)'
            : 'rgba(38, 72, 28, 0.35)';
      aCtx.lineWidth = 1.1;
      aCtx.beginPath();
      aCtx.moveTo(bx, by);
      aCtx.lineTo(bx + Math.cos(ang) * len, by + Math.sin(ang) * len);
      aCtx.stroke();
    }

    const baseMap = setupTexture(albedoC, {
      isColor: true,
      repeatX: 1,
      repeatY: 1,
      anisotropy: aniso,
    });
    const baseRough = setupTexture(roughC, {
      isColor: false,
      repeatX: 1,
      repeatY: 1,
      anisotropy: aniso,
    });
    const baseNorm = heightToNormalTexture(heights, size, 2.6, 1, 1, aniso);

    _grassSharedBase = { baseMap, baseRough, baseNorm };
  }

  const cloneWithRepeat = (baseTex, isColor) => {
    const tex = baseTex.clone();
    tex.image = baseTex.image;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = aniso;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  };

  return {
    map: cloneWithRepeat(_grassSharedBase.baseMap, true),
    normalMap: cloneWithRepeat(_grassSharedBase.baseNorm, false),
    roughnessMap: cloneWithRepeat(_grassSharedBase.baseRough, false),
  };
}

/**
 * Loads the real 2K `stage11/lush_meadow_grass` PBR maps on disk (or procedural fallback in headless tests).
 */
export function grassTex(maxAnisotropy = 8, repeatX = 12, repeatY = 12) {
  if (typeof Image === 'undefined') {
    return createGrassTextures(maxAnisotropy, repeatX, repeatY);
  }
  return loadPbrTextureSet('stage11/lush_meadow_grass', maxAnisotropy, repeatX, repeatY);
}

/**
 * Loads a verified local 2K Poly Haven PBR image triplet (albedo, normal, roughness)
 * from /textures/stage11/ or /textures/ultra/ using exact *_albedo_2k.jpg, *_nor_gl_2k.jpg,
 * and *_roughness_2k.jpg filenames, resolving legacy aliases automatically.
 */
export function loadPbrTextureSet(prefix, maxAnisotropy = 8, repeatX = 1, repeatY = 1) {
  const aniso = capAnisotropy(maxAnisotropy);
  const resolvedPrefix = resolvePbrPrefix(prefix);
  const cacheKey = `${resolvedPrefix}|${aniso}|${repeatX}|${repeatY}`;
  const cachedSet = pbrSetCache.get(cacheKey);
  if (cachedSet) return cachedSet;

  const load = (kind, isColor = false) => {
    const fileSuffix = PBR_MAP_SUFFIXES[kind] || `${kind}_2k.jpg`;
    const url = `/textures/${resolvedPrefix}_${fileSuffix}`;
    const base = getOrLoadBasePbrTexture(url, isColor, aniso);
    const tex = base.clone();
    if (base.image) tex.image = base.image;
    else {
      base.userData ||= {};
      (base.userData.__pbrClonesWaiting ||= []).push(tex);
    }
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = aniso;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  };

  const set = {
    map: load('albedo', true),
    normalMap: load('normal', false),
    roughnessMap: load('roughness', false),
  };
  pbrSetCache.set(cacheKey, set);
  return set;
}

/**
 * Preloads and hydrates all 30 2K Poly Haven PBR maps (10 verified sets across stage11 + ultra)
 * into the shared GPU texture cache. Safe and idempotent across repeated calls.
 */
export function preload2KPbrTextureSets(maxAnisotropy = 8) {
  const aniso = capAnisotropy(maxAnisotropy);
  const sets = {};
  for (const prefix of ALL_2K_PBR_PREFIXES) {
    let cached = _preloadedSetsCache.get(prefix);
    if (!cached) {
      cached = loadPbrTextureSet(prefix, aniso, 1, 1);
      _preloadedSetsCache.set(prefix, cached);
    }
    sets[prefix] = cached;
  }
  sets.grass = sets['stage11/lush_meadow_grass'];
  return sets;
}

/**
 * Releases cloned PBR texture instances created by loadPbrTextureSet or procedural helpers.
 */
export function disposePbrTextureSet(set) {
  if (!set) return;
  for (const key of ['map', 'normalMap', 'roughnessMap', 'emissiveMap', 'puddleMaskMap']) {
    if (set[key] && typeof set[key].dispose === 'function') {
      set[key].dispose();
    }
  }
}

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

function createTileNoise(gridSize, seed, octaves = 3) {
  const rand = mulberry32(seed);
  const grid = new Float32Array(gridSize * gridSize);
  for (let i = 0; i < grid.length; i++) grid[i] = rand();

  const sample = (x, y) => {
    const gx = ((x % gridSize) + gridSize) % gridSize;
    const gy = ((y % gridSize) + gridSize) % gridSize;
    const x0 = Math.floor(gx);
    const y0 = Math.floor(gy);
    const x1 = (x0 + 1) % gridSize;
    const y1 = (y0 + 1) % gridSize;
    const fx = gx - x0;
    const fy = gy - y0;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const n00 = grid[y0 * gridSize + x0];
    const n10 = grid[y0 * gridSize + x1];
    const n01 = grid[y1 * gridSize + x0];
    const n11 = grid[y1 * gridSize + x1];
    const nx0 = n00 + (n10 - n00) * sx;
    const nx1 = n01 + (n11 - n01) * sx;
    return nx0 + (nx1 - nx0) * sy;
  };

  return (u, v) => {
    let val = 0;
    let amp = 0.55;
    let freq = gridSize;
    let norm = 0;
    for (let o = 0; o < octaves; o++) {
      val += sample(u * freq, v * freq) * amp;
      norm += amp;
      amp *= 0.5;
      freq *= 2;
    }
    return val / norm;
  };
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function setupTexture(canvas, { isColor = false, repeatX = 1, repeatY = 1, anisotropy = 8 } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = capAnisotropy(anisotropy);
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.needsUpdate = true;
  return tex;
}

function heightToNormalTexture(
  heightData,
  size,
  strength = 2.5,
  repeatX = 1,
  repeatY = 1,
  anisotropy = 8
) {
  const canvas = makeCanvas(size, size);
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const out = img.data;

  const at = (x, y) => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return heightData[wy * size + wx];
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      const invLen = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const idx = (y * size + x) * 4;
      out[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      out[idx + 1] = Math.round((dy * invLen * 0.5 + 0.5) * 255);
      out[idx + 2] = Math.round((invLen * 0.5 + 0.5) * 255);
      out[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return setupTexture(canvas, { isColor: false, repeatX, repeatY, anisotropy });
}

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function createRainRipples(size, count, seed) {
  const rand = mulberry32(seed);
  const field = new Float32Array(size * size);

  for (let i = 0; i < count; i++) {
    const cx = Math.floor(rand() * size);
    const cy = Math.floor(rand() * size);
    const radius = 6 + rand() * 18;
    const amp = 0.004 + rand() * 0.006;
    const reach = Math.ceil(radius + 6);

    for (let dy = -reach; dy <= reach; dy++) {
      for (let dx = -reach; dx <= reach; dx++) {
        const off = Math.sqrt(dx * dx + dy * dy) - radius;
        if (Math.abs(off) > 6) continue;
        const wave = Math.cos((off / 6) * Math.PI * 2) * (1 - Math.abs(off) / 6);
        const x = (cx + dx + size) % size;
        const y = (cy + dy + size) % size;
        field[y * size + x] += wave * amp;
      }
    }
  }
  return field;
}

/**
 * Async separable toroidal Gaussian smoothing for puddle elevation/mask maps.
 */
export async function _smoothPuddleMaps(puddleCanvas, puddleTex, passes = 2) {
  if (!puddleCanvas || !puddleTex) return;
  const ctx = puddleCanvas.getContext('2d');
  if (!ctx) return;

  const size = puddleCanvas.width;
  const img = ctx.getImageData(0, 0, size, size);
  const data = img.data;
  const len = size * size;
  let rSrc = new Float32Array(len);
  let gSrc = new Float32Array(len);
  let rDst = new Float32Array(len);
  let gDst = new Float32Array(len);

  for (let i = 0; i < len; i++) {
    rSrc[i] = data[i * 4];
    gSrc[i] = data[i * 4 + 1];
  }

  const nextFrame = () =>
    new Promise((resolve) => {
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => resolve());
      } else {
        setTimeout(resolve, 0);
      }
    });

  for (let p = 0; p < passes; p++) {
    await nextFrame();
    if (!_activeProceduralCanvases.has(puddleCanvas)) return;

    for (let y = 0; y < size; y++) {
      const row = y * size;
      for (let x = 0; x < size; x++) {
        const xm2 = (x - 2 + size) % size;
        const xm1 = (x - 1 + size) % size;
        const xp1 = (x + 1) % size;
        const xp2 = (x + 2) % size;
        rDst[row + x] =
          rSrc[row + xm2] * 0.1 +
          rSrc[row + xm1] * 0.2 +
          rSrc[row + x] * 0.4 +
          rSrc[row + xp1] * 0.2 +
          rSrc[row + xp2] * 0.1;
        gDst[row + x] =
          gSrc[row + xm2] * 0.1 +
          gSrc[row + xm1] * 0.2 +
          gSrc[row + x] * 0.4 +
          gSrc[row + xp1] * 0.2 +
          gSrc[row + xp2] * 0.1;
      }
    }

    await nextFrame();
    if (!_activeProceduralCanvases.has(puddleCanvas)) return;

    for (let y = 0; y < size; y++) {
      const ym2 = ((y - 2 + size) % size) * size;
      const ym1 = ((y - 1 + size) % size) * size;
      const y0 = y * size;
      const yp1 = ((y + 1) % size) * size;
      const yp2 = ((y + 2) % size) * size;
      for (let x = 0; x < size; x++) {
        rSrc[y0 + x] =
          rDst[ym2 + x] * 0.1 +
          rDst[ym1 + x] * 0.2 +
          rDst[y0 + x] * 0.4 +
          rDst[yp1 + x] * 0.2 +
          rDst[yp2 + x] * 0.1;
        gSrc[y0 + x] =
          gDst[ym2 + x] * 0.1 +
          gDst[ym1 + x] * 0.2 +
          gDst[y0 + x] * 0.4 +
          gDst[yp1 + x] * 0.2 +
          gDst[yp2 + x] * 0.1;
      }
    }
  }

  if (!_activeProceduralCanvases.has(puddleCanvas)) return;

  for (let i = 0; i < len; i++) {
    data[i * 4] = Math.round(Math.max(0, Math.min(255, rSrc[i])));
    data[i * 4 + 1] = Math.round(Math.max(0, Math.min(255, gSrc[i])));
  }
  ctx.putImageData(img, 0, 0);
  puddleTex.needsUpdate = true;
}

/**
 * Photorealistic wet coastal asphalt PBR texture set:
 * - High-frequency crushed-stone aggregate & micro-grain normal relief
 * - Natural tire-track ruts & gutter troughs with smooth drainage gradient (zero ink blotches)
 * - Double-yellow centerlines & dashed lane markings with realistic thermoplastic wear
 * - RGB puddleMaskMap: R = normalized elevation, G = tire-track / rut wetness weight, B = aggregate relief
 */
export function createWetAsphaltTextures(maxAnisotropy = 8) {
  const aniso = capAnisotropy(maxAnisotropy);
  const size = 1024;
  const albedoC = makeCanvas(size, size);
  const roughC = makeCanvas(size, size);
  const puddleC = makeCanvas(size, size);
  const aCtx = albedoC.getContext('2d');
  const rCtx = roughC.getContext('2d');
  const pCtx = puddleC.getContext('2d');

  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const pImg = pCtx.createImageData(size, size);
  const heights = new Float32Array(size * size);

  const depressionNoise = createTileNoise(5, 101, 4);
  const microBreakup = createTileNoise(24, 151, 3);
  const grimeNoise = createTileNoise(14, 202, 3);
  const aggregateNoise = createTileNoise(128, 252, 2);
  const ripples = createRainRipples(size, 220, 272);
  const rand = mulberry32(303);

  const DRY_ROUGH = 0.91;
  const PAINT_ROUGH = 0.62;
  const PUDDLE_ROUGH = 0.045;
  const WATER_TABLE = 0.46;

  const markings = [
    [0.491, 9, false],
    [0.509, 9, false],
    [0.285, 8, true],
    [0.715, 8, true],
    [0.08, 9, false],
    [0.92, 9, false],
  ];
  const isPainted = (x, y) =>
    markings.some(
      ([uc, width, dashed]) =>
        Math.abs(x + 0.5 - uc * size) <= width / 2 &&
        (!dashed || (y >= 30 && (y - 30) % 512 < 180))
    );

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const macroDep = depressionNoise(u, v);
      const breakup = microBreakup(u, v);
      const grimeVal = grimeNoise(u, v);
      const stone = aggregateNoise(u, v) - 0.5;
      const fineChip = (rand() - 0.5) * 0.22;

      const rut =
        Math.exp(-Math.pow((u - 0.17) / 0.048, 2)) +
        Math.exp(-Math.pow((u - 0.37) / 0.048, 2)) +
        Math.exp(-Math.pow((u - 0.63) / 0.048, 2)) +
        Math.exp(-Math.pow((u - 0.83) / 0.048, 2));

      const gutterSlope = Math.pow(Math.abs(u - 0.5) * 2, 3.2) * 0.085;

      const macroElevation =
        0.55 -
        macroDep * 0.17 -
        rut * 0.052 -
        gutterSlope +
        (breakup - 0.5) * 0.05 +
        stone * 0.03;

      const depth = WATER_TABLE - macroElevation;
      const puddle = smoothstep(-0.014, 0.022, depth);
      const dampHalo = smoothstep(-0.065, 0.008, depth);

      const depressionMask = clamp01((macroElevation - 0.24) / 0.44);

      const painted = isPainted(x, y);
      const paintWear = painted ? smoothstep(0.18, 0.42, stone + 0.5) : 0;

      let base = 52 + grimeVal * 16 + stone * 42 + fineChip * 22;
      base -= rut * 5.5;
      base *= 1 - dampHalo * 0.12 - puddle * 0.12;
      base = Math.max(26, Math.min(108, base));

      let r = base * 0.98;
      let g = base * 0.99;
      let b = base * 1.03;

      if (painted) {
        const isYellow = Math.abs(u - 0.5) < 0.04;
        const pr = isYellow ? 236 : 226;
        const pg = isYellow ? 178 : 228;
        const pb = isYellow ? 46 : 232;
        const w = paintWear * (1 - puddle * 0.25);
        r = r * (1 - w) + pr * w;
        g = g * (1 - w) + pg * w;
        b = b * (1 - w) + pb * w;
      }

      const dryRough = painted
        ? PAINT_ROUGH + (1 - paintWear) * 0.2
        : DRY_ROUGH - rut * 0.09 + stone * 0.06;
      const rough = Math.max(
        0.035,
        Math.min(0.96, dryRough * (1 - puddle * 0.85) + PUDDLE_ROUGH * puddle * 0.85)
      );
      const rByte = Math.round(rough * 255);
      const dByte = Math.round(depressionMask * 255);
      const tireByte = Math.round(clamp01(rut * 0.72 + puddle * 0.28) * 255);

      const idx1 = y * size + x;
      const dryHeight =
        macroElevation +
        stone * 0.3 +
        fineChip * 0.12 +
        (painted ? paintWear * 0.035 : 0);
      const waterHeight = WATER_TABLE + ripples[idx1];
      heights[idx1] = dryHeight * (1 - puddle * 0.85) + waterHeight * (puddle * 0.85);

      const idx = idx1 * 4;
      aImg.data[idx] = Math.round(Math.max(0, Math.min(255, r)));
      aImg.data[idx + 1] = Math.round(Math.max(0, Math.min(255, g)));
      aImg.data[idx + 2] = Math.round(Math.max(0, Math.min(255, b)));
      aImg.data[idx + 3] = 255;

      rImg.data[idx] = rByte;
      rImg.data[idx + 1] = rByte;
      rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;

      pImg.data[idx] = dByte;
      pImg.data[idx + 1] = tireByte;
      pImg.data[idx + 2] = Math.round(clamp01(stone + 0.5) * 255);
      pImg.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  pCtx.putImageData(pImg, 0, 0);

  aCtx.strokeStyle = 'rgba(26, 28, 34, 0.24)';
  aCtx.lineWidth = 1.6;
  for (let i = 0; i < 8; i++) {
    let cx = rand() * size;
    let cy = rand() * size;
    aCtx.beginPath();
    aCtx.moveTo(cx, cy);
    for (let s = 0; s < 12; s++) {
      cx += (rand() - 0.5) * 65;
      cy += rand() * 75;
      aCtx.lineTo(cx, cy);
    }
    aCtx.stroke();
  }

  const map = setupTexture(albedoC, { isColor: true, repeatX: 1, repeatY: 14, anisotropy: aniso });
  const roughnessMap = setupTexture(roughC, {
    isColor: false,
    repeatX: 1,
    repeatY: 14,
    anisotropy: aniso,
  });
  const puddleMaskMap = setupTexture(puddleC, {
    isColor: false,
    repeatX: 1,
    repeatY: 14,
    anisotropy: aniso,
  });
  const normalMap = heightToNormalTexture(heights, size, 4.2, 1, 14, aniso);

  _activeProceduralCanvases.add(puddleC);
  const origDispose = puddleMaskMap.dispose.bind(puddleMaskMap);
  puddleMaskMap.dispose = () => {
    _activeProceduralCanvases.delete(puddleC);
    origDispose();
  };
  _smoothPuddleMaps(puddleC, puddleMaskMap, 2).catch(() => {});

  return { map, roughnessMap, normalMap, puddleMaskMap };
}

/**
 * Physically accurate Rockstar RAGE-style dynamic surface wetness shader:
 * - Grazing-angle Schlick Fresnel sky reflections over damp stone & mirror puddles
 * - Crisp micro-aggregate normal relief on dry/damp crowns with smooth puddle leveling & rain ripples
 * - Natural tire-track roughness variation along wheel lanes
 * - Smooth porous darkening without black ink blotches
 */
export function applyDynamicWetnessShader(material, sharedUniforms, puddleMaskMap = null) {
  if (!material || !sharedUniforms) return material;

  material.userData.wetnessUniforms = sharedUniforms;
  const repeatVec = puddleMaskMap?.repeat
    ? puddleMaskMap.repeat.clone()
    : new THREE.Vector2(1, 14);
  material.customProgramCacheKey = () =>
    puddleMaskMap ? 'vc_dynamic_wet_masked_v3' : 'vc_dynamic_wet_v3';

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWetness = sharedUniforms.uWetness;
    shader.uniforms.uRainIntensity = sharedUniforms.uRainIntensity;
    shader.uniforms.uTime = sharedUniforms.uTime;
    shader.uniforms.uPuddleMask = { value: puddleMaskMap };
    shader.uniforms.uHasPuddleMask = { value: puddleMaskMap ? 1.0 : 0.0 };
    shader.uniforms.uPuddleRepeat = { value: repeatVec };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        varying vec3 vWetWorldPos;
        varying vec2 vWetUv;
        `
      )
      .replace(
        '#include <worldpos_vertex>',
        /* glsl */ `
        #include <worldpos_vertex>
        vec4 vcWetLocal = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          vcWetLocal = instanceMatrix * vcWetLocal;
        #endif
        vWetWorldPos = (modelMatrix * vcWetLocal).xyz;
        #ifdef USE_UV
          vWetUv = uv;
        #else
          vWetUv = vec2(0.0);
        #endif
        `
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        uniform float uWetness;
        uniform float uRainIntensity;
        uniform float uTime;
        uniform sampler2D uPuddleMask;
        uniform float uHasPuddleMask;
        uniform vec2 uPuddleRepeat;
        varying vec3 vWetWorldPos;
        varying vec2 vWetUv;

        float vcRippleHash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }

        float vcWorldNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(vcRippleHash(i), vcRippleHash(i + vec2(1.0, 0.0)), u.x),
            mix(vcRippleHash(i + vec2(0.0, 1.0)), vcRippleHash(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }

        vec2 vcRainRippleGradient(vec2 worldXZ, float t) {
          vec2 grad = vec2(0.0);
          vec2 cell = floor(worldXZ * 1.45);
          vec2 f = fract(worldXZ * 1.45);

          for (int j = -1; j <= 1; j++) {
            for (int i = -1; i <= 1; i++) {
              vec2 g = vec2(float(i), float(j));
              vec2 cId = cell + g;
              float rnd = vcRippleHash(cId);
              vec2 center = g + vec2(0.2 + 0.6 * rnd, 0.2 + 0.6 * fract(rnd * 17.3)) - f;
              float phase = fract(t * (1.25 + 0.55 * rnd) + rnd * 13.7);
              float dist = length(center);
              float radius = phase * 0.62;
              float ring = dist - radius;
              float mask = (1.0 - smoothstep(0.0, 0.14, abs(ring))) * (1.0 - phase) * smoothstep(0.84, 0.98, rnd);
              if (dist > 0.0001) {
                grad += (center / dist) * sin(ring * 42.0) * mask;
              }
            }
          }
          return grad;
        }
        `
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `
        #include <color_fragment>
        float vcWet = clamp(uWetness, 0.0, 1.0);
        vec3 vcMaskSample = uHasPuddleMask > 0.5
          ? texture2D(uPuddleMask, vWetUv * uPuddleRepeat).rgb
          : vec3(
              clamp(0.45 + (vcWorldNoise(vWetWorldPos.xz * 0.18) - 0.5) * 0.45, 0.05, 0.95),
              clamp(vcWorldNoise(vWetWorldPos.xz * 0.65), 0.0, 1.0),
              0.5
            );

        float vcElev = vcMaskSample.r;
        float vcTireTrack = vcMaskSample.g;
        float vcAggregate = vcMaskSample.b;

        float vcWaterLevel = mix(-0.04, 0.92, vcWet);
        float vcEffectiveElev = clamp(vcElev - vcTireTrack * 0.09, 0.0, 1.0);
        float vcPuddleMask = smoothstep(vcWaterLevel - 0.22, vcWaterLevel + 0.08, 1.0 - vcEffectiveElev) * smoothstep(0.06, 0.38, vcWet);
        float vcDampMask = clamp(vcWet * 1.15, 0.0, 1.0);

        float vcAlbedoDarken = mix(1.0, 0.72, vcDampMask * 0.75 + vcPuddleMask * 0.18);
        diffuseColor.rgb = max(diffuseColor.rgb * vcAlbedoDarken, vec3(0.025));
        `
      )
      .replace(
        '#include <roughnessmap_fragment>',
        /* glsl */ `
        #include <roughnessmap_fragment>
        float vcBaseDryRough = clamp(roughnessFactor - vcTireTrack * 0.11 + (vcAggregate - 0.5) * 0.08, 0.52, 0.96);
        float vcDampRough = mix(vcBaseDryRough, clamp(0.28 - vcTireTrack * 0.09, 0.14, 0.42), vcDampMask * 0.86);
        roughnessFactor = mix(vcDampRough, 0.045, vcPuddleMask);
        `
      )
      .replace(
        '#include <normal_fragment_maps>',
        /* glsl */ `
        #include <normal_fragment_maps>
        vec3 vcMicroRelief = normalize(mix(normal, normalize(geometryNormal), vcPuddleMask * 0.76));
        normal = vcMicroRelief;
        if (uRainIntensity > 0.04 && vcPuddleMask > 0.08) {
          vec2 ripGrad = vcRainRippleGradient(vWetWorldPos.xz, uTime) * uRainIntensity * vcPuddleMask * 0.38;
          normal = normalize(normal + vec3(ripGrad.x, 0.0, ripGrad.y));
        }
        `
      )
      .replace(
        '#include <opaque_fragment>',
        /* glsl */ `
        vec3 vcViewDir = normalize(vViewPosition);
        float vcNdotV = clamp(dot(normalize(normal), vcViewDir), 0.0, 1.0);
        float vcF0 = mix(0.02, 0.048, max(vcDampMask * 0.65, vcPuddleMask));
        float vcFresnel = vcF0 + (1.0 - vcF0) * pow(1.0 - vcNdotV, 5.0);
        float vcSpecFilm = clamp(vcDampMask * 0.32 + vcPuddleMask * 0.78, 0.0, 1.0) * (1.0 - roughnessFactor * 0.82);
        vec3 vcSkyReflectTint = mix(vec3(0.58, 0.72, 0.88), vec3(0.76, 0.86, 0.98), 1.0 - vcNdotV);
        outgoingLight += vcSkyReflectTint * vcFresnel * vcSpecFilm * 0.65;
        #include <opaque_fragment>
        `
      );
  };

  material.needsUpdate = true;
  return material;
}

/**
 * Convenience builder for a road asphalt MeshStandardMaterial wired to WeatherTimeSystem wetness.
 */
export function createDynamicWetAsphaltMaterial(
  sharedUniforms,
  { maxAnisotropy = 8, repeatX = 1, repeatY = 14 } = {}
) {
  const aniso = capAnisotropy(maxAnisotropy);
  const textures = createWetAsphaltTextures(aniso);
  textures.map.repeat.set(repeatX, repeatY);
  textures.roughnessMap.repeat.set(repeatX, repeatY);
  textures.normalMap.repeat.set(repeatX, repeatY);
  textures.puddleMaskMap.repeat.set(repeatX, repeatY);

  const material = new THREE.MeshStandardMaterial({
    map: textures.map,
    roughnessMap: textures.roughnessMap,
    normalMap: textures.normalMap,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughness: 1.0,
    metalness: 0.05,
    envMapIntensity: 1.25,
  });

  if (sharedUniforms) {
    applyDynamicWetnessShader(material, sharedUniforms, textures.puddleMaskMap);
  }
  return { material, textures };
}

export function createCrosswalkTexture(maxAnisotropy = 8) {
  const aniso = capAnisotropy(maxAnisotropy);
  const size = 256;
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  const heights = new Float32Array(size * size);
  const noise = createTileNoise(16, 333, 3);
  const grit = createTileNoise(64, 334, 2);
  const rand = mulberry32(335);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const scuff = noise(u, v);
      const chip = grit(u, v);
      const edgeWear = Math.min(u, 1 - u, v, 1 - v);
      const wornHole = smoothstep(0.55, 0.78, scuff + (edgeWear < 0.06 ? 0.25 : 0) + chip * 0.2);
      const grain = (rand() - 0.5) * 18;

      const r = 236 * (1 - wornHole * 0.65) + 48 * (wornHole * 0.65) + grain;
      const g = 234 * (1 - wornHole * 0.65) + 50 * (wornHole * 0.65) + grain;
      const b = 228 * (1 - wornHole * 0.65) + 54 * (wornHole * 0.65) + grain;

      const idx1 = y * size + x;
      heights[idx1] = (1 - wornHole * 0.7) * 0.8 + chip * 0.25;
      const idx = idx1 * 4;
      img.data[idx] = Math.round(Math.max(0, Math.min(255, r)));
      img.data[idx + 1] = Math.round(Math.max(0, Math.min(255, g)));
      img.data[idx + 2] = Math.round(Math.max(0, Math.min(255, b)));
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  return {
    map: setupTexture(c, { isColor: true, repeatX: 1, repeatY: 1, anisotropy: aniso }),
    normalMap: heightToNormalTexture(heights, size, 2.4, 1, 1, aniso),
  };
}

export function createStuccoTextures(maxAnisotropy = 8) {
  const aniso = capAnisotropy(maxAnisotropy);
  const size = 512;
  const albedoC = makeCanvas(size, size);
  const roughC = makeCanvas(size, size);
  const aCtx = albedoC.getContext('2d');
  const rCtx = roughC.getContext('2d');
  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const heights = new Float32Array(size * size);

  const plasterNoise = createTileNoise(12, 811, 4);
  const fineSand = createTileNoise(64, 812, 2);
  const rand = mulberry32(813);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const trowel = plasterNoise(u, v);
      const sand = fineSand(u, v);
      const grain = (rand() - 0.5) * 0.1;

      const seam = x % 128 < 2 || y % 128 < 2 ? -0.18 : 0.0;
      const h = trowel * 0.55 + sand * 0.35 + grain + seam;
      heights[y * size + x] = h;

      const lum = Math.round(
        Math.max(195, Math.min(255, 232 + (trowel - 0.5) * 26 + (sand - 0.5) * 18 + seam * 65))
      );
      const roughByte = Math.round(Math.max(195, Math.min(250, 224 + (sand - 0.5) * 28)));

      const idx = (y * size + x) * 4;
      aImg.data[idx] = lum;
      aImg.data[idx + 1] = lum;
      aImg.data[idx + 2] = Math.min(255, lum + 2);
      aImg.data[idx + 3] = 255;

      rImg.data[idx] = roughByte;
      rImg.data[idx + 1] = roughByte;
      rImg.data[idx + 2] = roughByte;
      rImg.data[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  return {
    map: setupTexture(albedoC, { isColor: true, repeatX: 3, repeatY: 3, anisotropy: aniso }),
    roughnessMap: setupTexture(roughC, { isColor: false, repeatX: 3, repeatY: 3, anisotropy: aniso }),
    normalMap: heightToNormalTexture(heights, size, 3.0, 3, 3, aniso),
  };
}

export function createPlazaTileTextures(maxAnisotropy = 8) {
  const aniso = capAnisotropy(maxAnisotropy);
  const size = 512;
  const albedoC = makeCanvas(size, size);
  const roughC = makeCanvas(size, size);
  const aCtx = albedoC.getContext('2d');
  const rCtx = roughC.getContext('2d');
  const heights = new Float32Array(size * size);
  const rand = mulberry32(921);

  aCtx.fillStyle = '#38343d';
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(145,145,145)';
  rCtx.fillRect(0, 0, size, size);

  const tiles = 4;
  const step = size / tiles;
  for (let ty = 0; ty < tiles; ty++) {
    for (let tx = 0; tx < tiles; tx++) {
      const dark = (tx + ty) % 2 === 0;
      const d = Math.round((rand() - 0.5) * 12);
      aCtx.fillStyle = dark
        ? `rgb(${56 + d},${54 + d},${60 + d})`
        : `rgb(${202 + d},${190 + d},${176 + d})`;
      aCtx.fillRect(tx * step + 3, ty * step + 3, step - 6, step - 6);

      const rg = dark ? 110 : 155;
      rCtx.fillStyle = `rgb(${rg},${rg},${rg})`;
      rCtx.fillRect(tx * step + 3, ty * step + 3, step - 6, step - 6);
    }
  }

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const gx = x % step;
      const gy = y % step;
      const seam = gx < 3 || gx > step - 3 || gy < 3 || gy > step - 3 ? 0.15 : 0.85;
      heights[y * size + x] = seam + (rand() - 0.5) * 0.05;
    }
  }

  return {
    map: setupTexture(albedoC, { isColor: true, repeatX: 10, repeatY: 10, anisotropy: aniso }),
    roughnessMap: setupTexture(roughC, {
      isColor: false,
      repeatX: 10,
      repeatY: 10,
      anisotropy: aniso,
    }),
    normalMap: heightToNormalTexture(heights, size, 2.2, 10, 10, aniso),
  };
}

export function createSidewalkTextures(maxAnisotropy = 8) {
  const aniso = capAnisotropy(maxAnisotropy);
  const size = 512;
  const albedoC = makeCanvas(size, size);
  const roughC = makeCanvas(size, size);
  const aCtx = albedoC.getContext('2d');
  const rCtx = roughC.getContext('2d');
  const heights = new Float32Array(size * size);
  const rand = mulberry32(404);
  const noise = createTileNoise(8, 505);

  const tiles = 4;
  const step = size / tiles;

  aCtx.fillStyle = '#c8beb4';
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#c4c4c4';
  rCtx.fillRect(0, 0, size, size);

  for (let ty = 0; ty < tiles; ty++) {
    for (let tx = 0; tx < tiles; tx++) {
      const tint = Math.round((rand() - 0.5) * 14);
      const r = 198 + tint;
      const g = 186 + tint;
      const b = 176 + tint;
      aCtx.fillStyle = `rgb(${r},${g},${b})`;
      aCtx.fillRect(tx * step + 3, ty * step + 3, step - 6, step - 6);

      const rg = 170 + Math.round((rand() - 0.5) * 40);
      rCtx.fillStyle = `rgb(${rg},${rg},${rg})`;
      rCtx.fillRect(tx * step + 3, ty * step + 3, step - 6, step - 6);

      if ((tx + ty) % 2 === 0) {
        aCtx.fillStyle = 'rgba(210, 180, 160, 0.14)';
        aCtx.fillRect(tx * step + 10, ty * step + 10, step - 20, step - 20);
      }
    }
  }

  aCtx.strokeStyle = 'rgba(72, 66, 62, 0.55)';
  aCtx.lineWidth = 4;
  rCtx.strokeStyle = 'rgb(235,235,235)';
  rCtx.lineWidth = 4;
  for (let i = 0; i <= tiles; i++) {
    const p = i * step;
    aCtx.beginPath();
    aCtx.moveTo(p, 0);
    aCtx.lineTo(p, size);
    aCtx.stroke();
    aCtx.beginPath();
    aCtx.moveTo(0, p);
    aCtx.lineTo(size, p);
    aCtx.stroke();
    rCtx.beginPath();
    rCtx.moveTo(p, 0);
    rCtx.lineTo(p, size);
    rCtx.stroke();
    rCtx.beginPath();
    rCtx.moveTo(0, p);
    rCtx.lineTo(size, p);
    rCtx.stroke();
  }

  for (let i = 0; i < 1600; i++) {
    const sx = rand() * size;
    const sy = rand() * size;
    const bright = rand() > 0.5;
    aCtx.fillStyle = bright ? 'rgba(255,248,240,0.22)' : 'rgba(90,82,78,0.18)';
    aCtx.fillRect(sx, sy, 2, 2);
  }

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const gx = x % step;
      const gy = y % step;
      const seam = gx < 3 || gx > step - 3 || gy < 3 || gy > step - 3 ? 0.15 : 1.0;
      heights[y * size + x] = seam * (0.75 + noise(x / size, y / size) * 0.25);
    }
  }

  return {
    map: setupTexture(albedoC, { isColor: true, repeatX: 2, repeatY: 36, anisotropy: aniso }),
    roughnessMap: setupTexture(roughC, {
      isColor: false,
      repeatX: 2,
      repeatY: 36,
      anisotropy: aniso,
    }),
    normalMap: heightToNormalTexture(heights, size, 2.2, 2, 36, aniso),
  };
}

export function createBoardwalkTextures(maxAnisotropy = 8) {
  const aniso = capAnisotropy(maxAnisotropy);
  const size = 512;
  const albedoC = makeCanvas(size, size);
  const roughC = makeCanvas(size, size);
  const aCtx = albedoC.getContext('2d');
  const rCtx = roughC.getContext('2d');
  const heights = new Float32Array(size * size);
  const rand = mulberry32(606);

  const planks = 8;
  const plankH = size / planks;

  for (let p = 0; p < planks; p++) {
    const y0 = p * plankH;
    const v = Math.round((rand() - 0.5) * 26);
    aCtx.fillStyle = `rgb(${132 + v}, ${96 + Math.round(v * 0.8)}, ${68 + Math.round(v * 0.6)})`;
    aCtx.fillRect(0, y0, size, plankH - 3);

    const rg = 185 + Math.round((rand() - 0.5) * 35);
    rCtx.fillStyle = `rgb(${rg},${rg},${rg})`;
    rCtx.fillRect(0, y0, size, plankH - 3);

    for (let g = 0; g < 18; g++) {
      aCtx.fillStyle = rand() > 0.5 ? 'rgba(65,42,26,0.16)' : 'rgba(180,140,104,0.12)';
      aCtx.fillRect(0, y0 + rand() * (plankH - 4), size, 1 + rand() * 2.5);
    }

    aCtx.fillStyle = 'rgba(32,24,18,0.85)';
    aCtx.fillRect(0, y0 + plankH - 3, size, 3);
    rCtx.fillStyle = 'rgb(245,245,245)';
    rCtx.fillRect(0, y0 + plankH - 3, size, 3);
  }

  for (let y = 0; y < size; y++) {
    const inPlank = y % plankH;
    const edge =
      inPlank >= plankH - 4 ? 0.1 : 0.8 + Math.sin(y * 0.45) * 0.08 + (rand() - 0.5) * 0.06;
    for (let x = 0; x < size; x++) {
      heights[y * size + x] = edge;
    }
  }

  return {
    map: setupTexture(albedoC, { isColor: true, repeatX: 2, repeatY: 28, anisotropy: aniso }),
    roughnessMap: setupTexture(roughC, {
      isColor: false,
      repeatX: 2,
      repeatY: 28,
      anisotropy: aniso,
    }),
    normalMap: heightToNormalTexture(heights, size, 2.8, 2, 28, aniso),
  };
}

export function createSandTextures(maxAnisotropy = 8) {
  const aniso = capAnisotropy(maxAnisotropy);
  const size = 512;
  const albedoC = makeCanvas(size, size);
  const aCtx = albedoC.getContext('2d');
  const img = aCtx.createImageData(size, size);
  const heights = new Float32Array(size * size);
  const noise = createTileNoise(10, 707);
  const rand = mulberry32(808);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const n = noise(u, v);
      const ripple = Math.sin((u * 14 + n * 1.4) * Math.PI * 2) * 0.5 + 0.5;
      const grain = (rand() - 0.5) * 14;
      const h = ripple * 0.65 + n * 0.35;
      heights[y * size + x] = h;

      const idx = (y * size + x) * 4;
      img.data[idx] = Math.round(Math.min(255, Math.max(0, 212 + ripple * 16 + grain)));
      img.data[idx + 1] = Math.round(Math.min(255, Math.max(0, 188 + ripple * 14 + grain)));
      img.data[idx + 2] = Math.round(Math.min(255, Math.max(0, 150 + ripple * 12 + grain)));
      img.data[idx + 3] = 255;
    }
  }
  aCtx.putImageData(img, 0, 0);

  return {
    map: setupTexture(albedoC, { isColor: true, repeatX: 6, repeatY: 22, anisotropy: aniso }),
    normalMap: heightToNormalTexture(heights, size, 1.9, 6, 22, aniso),
  };
}

export function createFacadeWindowTextures({
  cols = 6,
  rows = 5,
  frameColor = '#f4e9df',
  seed = 1,
} = {}) {
  const size = 512;
  const albedoC = makeCanvas(size, size);
  const emissiveC = makeCanvas(size, size);
  const roughC = makeCanvas(size, size);
  const aCtx = albedoC.getContext('2d');
  const eCtx = emissiveC.getContext('2d');
  const rCtx = roughC.getContext('2d');
  const rand = mulberry32(seed * 997 + 13);

  aCtx.fillStyle = frameColor;
  aCtx.fillRect(0, 0, size, size);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(205,205,205)';
  rCtx.fillRect(0, 0, size, size);

  const cellW = size / cols;
  const cellH = size / rows;
  const padX = cellW * 0.16;
  const padY = cellH * 0.18;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const wx = c * cellW + padX;
      const wy = r * cellH + padY;
      const ww = cellW - padX * 2;
      const wh = cellH - padY * 2;

      const grad = aCtx.createLinearGradient(wx, wy, wx, wy + wh);
      grad.addColorStop(0, '#2a4d5c');
      grad.addColorStop(0.55, '#19313d');
      grad.addColorStop(1, '#3b2b3d');
      aCtx.fillStyle = grad;
      aCtx.fillRect(wx, wy, ww, wh);

      rCtx.fillStyle = 'rgb(24,24,24)';
      rCtx.fillRect(wx, wy, ww, wh);

      const litRoll = rand();
      if (litRoll > 0.32) {
        const isCyan = rand() > 0.72;
        const isPink = rand() > 0.85;
        const color = isPink
          ? 'rgba(255, 130, 195, 0.82)'
          : isCyan
            ? 'rgba(92, 224, 240, 0.75)'
            : `rgba(255, ${188 + Math.round(rand() * 42)}, ${112 + Math.round(rand() * 45)}, ${0.55 + rand() * 0.4})`;

        const eGrad = eCtx.createLinearGradient(wx, wy, wx, wy + wh);
        eGrad.addColorStop(0, color);
        eGrad.addColorStop(1, 'rgba(255, 150, 90, 0.18)');
        eCtx.fillStyle = eGrad;
        eCtx.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);

        if (rand() > 0.45) {
          eCtx.fillStyle = 'rgba(0,0,0,0.45)';
          const curtainW = ww * (0.2 + rand() * 0.25);
          eCtx.fillRect(wx, wy, curtainW, wh);
          if (rand() > 0.5) eCtx.fillRect(wx + ww - curtainW, wy, curtainW, wh);
        }
      }

      aCtx.strokeStyle = 'rgba(240,235,230,0.85)';
      aCtx.lineWidth = 3;
      aCtx.strokeRect(wx, wy, ww, wh);
      aCtx.beginPath();
      aCtx.moveTo(wx + ww * 0.5, wy);
      aCtx.lineTo(wx + ww * 0.5, wy + wh);
      aCtx.moveTo(wx, wy + wh * 0.52);
      aCtx.lineTo(wx + ww, wy + wh * 0.52);
      aCtx.stroke();

      eCtx.strokeStyle = '#08080a';
      eCtx.lineWidth = 3;
      eCtx.beginPath();
      eCtx.moveTo(wx + ww * 0.5, wy);
      eCtx.lineTo(wx + ww * 0.5, wy + wh);
      eCtx.moveTo(wx, wy + wh * 0.52);
      eCtx.lineTo(wx + ww, wy + wh * 0.52);
      eCtx.stroke();
    }
  }

  return {
    map: setupTexture(albedoC, { isColor: true, anisotropy: 8 }),
    emissiveMap: setupTexture(emissiveC, { isColor: true, anisotropy: 8 }),
    roughnessMap: setupTexture(roughC, { isColor: false, anisotropy: 8 }),
  };
}

export function createNeonSignTexture(
  text,
  {
    subtext = 'OCEAN DRIVE',
    color = '#ff4eb8',
    accentColor = '#3cf2ff',
    bgColor = '#140c1f',
    vertical = false,
  } = {}
) {
  const width = vertical ? 192 : 512;
  const height = vertical ? 640 : 192;
  const canvas = makeCanvas(width, height);
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, width, height);

  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 5;
  ctx.shadowColor = accentColor;
  ctx.shadowBlur = 18;
  ctx.strokeRect(12, 12, width - 24, height - 24);

  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.shadowColor = color;
  ctx.shadowBlur = 14;
  ctx.strokeRect(22, 22, width - 44, height - 44);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  if (vertical) {
    const chars = text.replace(/\s+/g, '').split('');
    const step = (height - 100) / Math.max(chars.length, 1);
    ctx.font = '900 54px "Trebuchet MS", "Arial Black", sans-serif';
    chars.forEach((ch, idx) => {
      const cy = 62 + step * (idx + 0.5);
      ctx.shadowColor = color;
      ctx.shadowBlur = 22;
      ctx.fillStyle = color;
      ctx.fillText(ch, width / 2, cy);
      ctx.shadowBlur = 6;
      ctx.fillStyle = '#fff5fb';
      ctx.fillText(ch, width / 2, cy);
    });
  } else {
    ctx.font = '900 58px "Trebuchet MS", "Arial Black", sans-serif';
    ctx.shadowColor = color;
    ctx.shadowBlur = 24;
    ctx.fillStyle = color;
    ctx.fillText(text, width / 2, height * 0.44);
    ctx.shadowBlur = 6;
    ctx.fillStyle = '#fff5fb';
    ctx.fillText(text, width / 2, height * 0.44);

    if (subtext) {
      ctx.font = '700 22px "Trebuchet MS", sans-serif';
      ctx.shadowColor = accentColor;
      ctx.shadowBlur = 14;
      ctx.fillStyle = accentColor;
      ctx.fillText(subtext, width / 2, height * 0.76);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

export function createWaterNormalMap(maxAnisotropy = 8) {
  const aniso = capAnisotropy(maxAnisotropy);
  const size = 256;
  const heights = new Float32Array(size * size);
  const n1 = createTileNoise(8, 909);
  const n2 = createTileNoise(16, 1010);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      heights[y * size + x] =
        n1(u, v) * 0.55 +
        n2(u, v) * 0.25 +
        Math.sin((u * 6 + v * 3) * Math.PI * 2) * 0.1 +
        Math.cos((v * 8 - u * 2) * Math.PI * 2) * 0.1;
    }
  }
  return heightToNormalTexture(heights, size, 2.2, 12, 24, aniso);
}

// Immediately hydrate all 30 2K Poly Haven PBR maps when executing in a browser context
