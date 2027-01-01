import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js';

export const BILLBOARD_CHANNELS = ['tourism', 'news', 'stocks', 'synthwave', 'stadium', 'cinema'];

const STOCK_SYMBOLS = [
  { sym: 'VCX', price: '412.80', delta: '+4.2%', up: true },
  { sym: 'SUNS', price: '89.15', delta: '+2.8%', up: true },
  { sym: 'MALB', price: '164.40', delta: '-1.1%', up: false },
  { sym: 'OCNV', price: '231.05', delta: '+6.4%', up: true },
  { sym: 'AMMU', price: '548.90', delta: '+8.7%', up: true },
  { sym: 'FLSH', price: '73.20', delta: '-0.6%', up: false },
  { sym: 'VCPD', price: '118.50', delta: '+1.9%', up: true },
];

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
      return {
        ...entry,
        role,
        key,
        url: normalizeAssetUrl(file),
        searchText: `${role} ${key} ${file}`.toLowerCase(),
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
    const p = cache.loader.loadAsync(url).catch(() => null);
    cache.gltfPromises.set(url, p);
  }
  return cache.gltfPromises.get(url);
}

/**
 * Dynamic HTML5 Canvas-powered High-FPS Video Billboard, Highway Gantry, Stadium Jumbotron,
 * and Downtown Outdoor Cinema + Live Red-Carpet Rocketbox Celebrity Movie Premiere System.
 * - Uses THREE.LinearFilter with generateMipmaps = false (zero per-frame mipmap regeneration).
 * - Mounts active billboards across Ocean Drive, Downtown Vice, and Highway Gantries.
 * - Scores manifest entries cleanly (never last-match-wins) so Red-Carpet Celebrities
 *   (Scarlett Vega & Dante Sterling) spawn formal gala avatars (formal_female_guest.glb, etc.)
 *   rather than casual pedestrians, using the shared window.__glbAssetCache.
 * - Properly disposes created billboard screen groups and geometries on cleanup.
 */
export class LiveBillboardSystem {
  constructor(scene, { maxAnisotropy = 8, autoPopulate = true } = {}) {
    this.scene = scene;
    this.maxAnisotropy = maxAnisotropy;
    this.screens = [];
    this.channelTextures = new Map();
    this._frameCounter = 0;
    this._internalElapsed = 0;
    this._disposed = false;

    this._premiereGroup = null;
    this._paparazziLights = [];
    this._celebActors = [];
    this._mixers = [];
    this._avatarDisposables = [];

    for (const ch of BILLBOARD_CHANNELS) {
      const isWide = ch === 'stadium' || ch === 'cinema';
      const w = isWide ? 1024 : 768;
      const h = isWide ? 512 : 384;
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = Math.min(4, maxAnisotropy);
      texture.generateMipmaps = false;
      texture.minFilter = THREE.LinearFilter;
      texture.magFilter = THREE.LinearFilter;

      this.channelTextures.set(ch, {
        channel: ch,
        canvas,
        ctx,
        texture,
        width: w,
        height: h,
        scrollOffset: Math.random() * 400,
        lastDrawTime: -1,
        lastDt: 0.016,
      });
    }

    if (autoPopulate) {
      this.buildDefaultBillboardsAndPremiere();
    }
  }

  _safeGradient(ctx, x0, y0, x1, y1) {
    const sx0 = Number.isFinite(x0) ? x0 : 0;
    const sy0 = Number.isFinite(y0) ? y0 : 0;
    const sx1 = Number.isFinite(x1) ? x1 : 0;
    let sy1 = Number.isFinite(y1) ? y1 : 1;
    if (sx0 === sx1 && sy0 === sy1) sy1 += 1;
    return ctx.createLinearGradient(sx0, sy0, sx1, sy1);
  }

  /**
   * Mounts active animated video billboards across Ocean Drive, Downtown, Highways,
   * and builds the Downtown Outdoor Cinema + Red-Carpet Rocketbox Celebrity Premiere Event
   * on the EAST side of Downtown Plaza (clear of the central fountain at -182, 0).
   */
  buildDefaultBillboardsAndPremiere() {
    if (this._premiereGroup) return;

    // Ocean Drive & Downtown Boulevard Billboards
    this.createBillboard({
      channel: 'tourism',
      width: 14,
      height: 7,
      position: new THREE.Vector3(-18, 10.5, -62),
      rotationY: Math.PI * 0.5,
      doubleSided: true,
    });
    this.createBillboard({
      channel: 'news',
      width: 14,
      height: 7,
      position: new THREE.Vector3(-48, 10.5, 42),
      rotationY: 0,
      doubleSided: true,
      isGantry: true,
    });
    this.createBillboard({
      channel: 'stocks',
      width: 14,
      height: 7,
      position: new THREE.Vector3(-125, 10.5, -18),
      rotationY: Math.PI * 0.5,
      doubleSided: true,
      isGantry: true,
    });
    this.createBillboard({
      channel: 'synthwave',
      width: 14,
      height: 7,
      position: new THREE.Vector3(16, 9.5, -88),
      rotationY: -Math.PI * 0.5,
      doubleSided: true,
    });

    // Highway & Downtown Corridor High-Visibility Video Billboards
    this.createBillboard({
      channel: 'stadium',
      width: 18,
      height: 9,
      position: new THREE.Vector3(-145, 14.5, -210),
      rotationY: 0,
      doubleSided: true,
      isGantry: true,
    });
    this.createBillboard({
      channel: 'tourism',
      width: 18,
      height: 9,
      position: new THREE.Vector3(-145, 14.5, 220),
      rotationY: Math.PI,
      doubleSided: true,
      isGantry: true,
    });
    this.createBillboard({
      channel: 'news',
      width: 16,
      height: 8,
      position: new THREE.Vector3(-804, 12.5, -160),
      rotationY: Math.PI * 0.5,
      doubleSided: true,
      isGantry: true,
    });
    this.createBillboard({
      channel: 'stocks',
      width: 16,
      height: 8,
      position: new THREE.Vector3(-340, 12.5, 624),
      rotationY: 0,
      doubleSided: true,
      isGantry: true,
    });

    // Downtown Outdoor Cinema Screen & Red-Carpet Premiere on EAST side of Downtown Plaza
    this.createBillboard({
      channel: 'cinema',
      width: 16,
      height: 8,
      position: new THREE.Vector3(-162.5, 5.8, 0),
      rotationY: -Math.PI * 0.5,
      doubleSided: false,
      addFrame: true,
      isGantry: true,
    });

    const prem = new THREE.Group();
    prem.name = 'RedCarpetMoviePremiere';
    const floorY = 0.16;

    const carpet = new THREE.Mesh(
      new THREE.BoxGeometry(5.6, 0.04, 13.5),
      new THREE.MeshStandardMaterial({ color: '#b8112d', roughness: 0.85 })
    );
    carpet.position.set(-167.5, floorY + 0.025, 0);
    carpet.receiveShadow = true;
    prem.add(carpet);

    const goldMat = new THREE.MeshStandardMaterial({ color: '#e6c15a', metalness: 0.88, roughness: 0.22 });
    const postGeo = new THREE.CylinderGeometry(0.05, 0.08, 0.95, 10);
    for (let sz = -6.0; sz <= 6.0; sz += 3.0) {
      for (const sx of [-170.1, -164.9]) {
        const post = new THREE.Mesh(postGeo, goldMat);
        post.position.set(sx, floorY + 0.48, sz);
        prem.add(post);
      }
    }

    const camPositions = [
      { x: -170.6, z: -4.0 },
      { x: -170.6, z: 4.0 },
      { x: -167.5, z: 6.4 },
    ];
    for (const cp of camPositions) {
      const flashLight = new THREE.PointLight('#ffffff', 0, 14, 1.8);
      flashLight.position.set(cp.x, floorY + 1.5, cp.z);
      prem.add(flashLight);
      this._paparazziLights.push({ light: flashLight, cooldown: Math.random() * 1.5 });
    }

    const celebConfigs = [
      { name: 'Scarlett Vega', gender: 'female', x: -167.5, z: -2.2, suit: '#b81b56', accent: '#ffd86b' },
      { name: 'Dante Sterling', gender: 'male', x: -167.5, z: 2.2, suit: '#141720', accent: '#ffffff' },
    ];
    for (const cfg of celebConfigs) {
      const starSlot = new THREE.Group();
      starSlot.name = `Celebrity_${cfg.name.replace(/\s+/g, '_')}`;
      starSlot.position.set(cfg.x, floorY + 0.04, cfg.z);
      const baseRotY = cfg.z < 0 ? -Math.PI * 0.35 : -Math.PI * 0.65;
      starSlot.rotation.y = baseRotY;

      const fallbackAvatar = new THREE.Group();
      const suitMat = new THREE.MeshStandardMaterial({ color: cfg.suit, roughness: 0.35, metalness: 0.25 });
      const skinMat = new THREE.MeshStandardMaterial({ color: '#d89d76', roughness: 0.65 });
      const torso = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.62, 0.24), suitMat);
      torso.position.y = 1.1;
      const legs = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.78, 0.22), suitMat);
      legs.position.y = 0.42;
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.28, 0.26), skinMat);
      head.position.y = 1.56;
      const rArm = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.52, 0.12), suitMat);
      rArm.position.set(0.29, 1.32, 0);
      rArm.rotation.z = -2.2;
      fallbackAvatar.add(torso, legs, head, rArm);
      fallbackAvatar.traverse((o) => {
        if (o.isMesh) o.castShadow = true;
      });
      starSlot.add(fallbackAvatar);
      prem.add(starSlot);

      this._celebActors.push({
        star: starSlot,
        fallbackAvatar,
        rArm,
        baseRotY,
        gender: cfg.gender,
        suit: cfg.suit,
        accent: cfg.accent,
        waveBone: null,
        waveBaseZ: 0,
      });
    }

    this.scene.add(prem);
    this._premiereGroup = prem;

    this._hydrateRocketboxCelebrities();
  }

  _selectFormalStarUrls(entries) {
    let bestFemaleUrl = '';
    let bestFemaleScore = -Infinity;
    let bestMaleUrl = '';
    let bestMaleScore = -Infinity;

    for (const e of entries) {
      const txt = e.searchText;
      if (!e.url) continue;

      // Score female formal gala candidates (avoiding last-match-wins overwrite by casual peds)
      if (/female|woman|lady|girl|scarlett|diva|guest/.test(txt)) {
        let score = 0;
        if (/formal[_ -]?female|formal_female_guest/.test(txt)) score += 160;
        if (/formal|gala|vip|celebrity|premiere|red[-_ ]?carpet|guest|scarlett|gown|dress/.test(txt)) score += 100;
        if (/avatar_female/.test(txt)) score += 45;
        if (/casual|ped|swim|bikini|tourist|cop|police|swat|guard|zombie/.test(txt)) score -= 90;
        if (score > bestFemaleScore) {
          bestFemaleScore = score;
          bestFemaleUrl = e.url;
        }
      }

      // Score male formal gala candidates (excluding any female match)
      if (/male|man|gentleman|dante|suit|tux|guest/.test(txt) && !/female|woman|lady/.test(txt)) {
        let score = 0;
        if (/formal[_ -]?male|formal_male_guest/.test(txt)) score += 160;
        if (/formal|gala|vip|celebrity|premiere|red[-_ ]?carpet|guest|suit|tux|dante/.test(txt)) score += 100;
        if (/avatar_male/.test(txt)) score += 45;
        if (/casual|ped|swim|tourist|cop|police|swat|guard|zombie/.test(txt)) score -= 90;
        if (score > bestMaleScore) {
          bestMaleScore = score;
          bestMaleUrl = e.url;
        }
      }
    }

    return { bestFemaleUrl, bestMaleUrl };
  }

  async _hydrateRocketboxCelebrities() {
    if (!this._celebActors.length || typeof fetch !== 'function') return;
    try {
      const entries = await fetchSharedManifestEntries();
      if (this._disposed) return;

      const { bestFemaleUrl, bestMaleUrl } = this._selectFormalStarUrls(entries);

      const loadFirstAvailable = async (urls) => {
        for (const u of urls) {
          if (!u) continue;
          const gltf = await loadSharedGlb(u);
          if (gltf?.scene) return gltf;
        }
        return null;
      };

      const [femaleGltf, maleGltf] = await Promise.all([
        loadFirstAvailable([
          bestFemaleUrl,
          '/models/formal_female_guest.glb',
          '/models/avatar_female.glb',
        ]),
        loadFirstAvailable([
          bestMaleUrl,
          '/models/formal_male_guest.glb',
          '/models/avatar_male.glb',
        ]),
      ]);

      if (this._disposed) return;

      for (const actor of this._celebActors) {
        const gltf = actor.gender === 'female' ? femaleGltf : maleGltf;
        if (!gltf?.scene) continue;

        const root = skeletonClone(gltf.scene);
        root.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(root);
        const height = Math.max(0.1, box.max.y - box.min.y);
        const targetH = actor.gender === 'female' ? 1.72 : 1.8;
        const scale = targetH / height;
        root.scale.setScalar(scale);
        root.position.set(0, -box.min.y * scale, 0);

        // Apply formal red-carpet gala sheen/tint while preserving avatar facial/skin textures
        let waveBone = null;
        root.traverse((node) => {
          if (node.isBone && /rightarm|r_upperarm|upperarm_r|arm_r/i.test(node.name) && !waveBone) {
            waveBone = node;
          }
          if (node.isMesh) {
            node.castShadow = true;
            node.receiveShadow = true;
            if (node.geometry) this._avatarDisposables.push(node.geometry);
            const mats = Array.isArray(node.material) ? node.material : [node.material];
            const clonedMats = mats.map((m) => {
              if (!m) return m;
              const cm = m.clone();
              const mName = String(cm.name || node.name || '').toLowerCase();
              if (/suit|coat|jacket|dress|gown|torso|cloth|pants|skirt/.test(mName)) {
                cm.color.lerp(new THREE.Color(actor.suit), 0.45);
                if (typeof cm.roughness === 'number') cm.roughness = Math.min(cm.roughness, 0.4);
              }
              this._avatarDisposables.push(cm);
              return cm;
            });
            node.material = Array.isArray(node.material) ? clonedMats : clonedMats[0];
          }
        });

        if (gltf.animations && gltf.animations.length) {
          const mixer = new THREE.AnimationMixer(root);
          const idleClip =
            gltf.animations.find((c) => /idle|wave|pose|stand/i.test(c.name)) ||
            gltf.animations[0];
          const action = mixer.clipAction(idleClip);
          action.play();
          this._mixers.push(mixer);
        } else if (waveBone) {
          actor.waveBone = waveBone;
          actor.waveBaseZ = waveBone.rotation.z;
        }

        actor.fallbackAvatar.visible = false;
        actor.star.add(root);
      }
    } catch {
      // Optional Rocketbox GLB absent; stylized fallback actors remain visible
    }
  }

  createBillboard({
    channel = 'tourism',
    width = 14,
    height = 7,
    position = new THREE.Vector3(),
    rotationY = 0,
    doubleSided = false,
    addFrame = true,
    isGantry = false,
  } = {}) {
    const chKey = BILLBOARD_CHANNELS.includes(channel) ? channel : 'tourism';
    const entry = this.channelTextures.get(chKey);

    const group = new THREE.Group();
    group.position.copy(position);
    group.rotation.y = rotationY;
    group.name = `LiveBillboard_${chKey}`;

    const mat = new THREE.MeshStandardMaterial({
      map: entry.texture,
      emissiveMap: entry.texture,
      emissive: new THREE.Color('#ffffff'),
      emissiveIntensity: 1.0,
      roughness: 0.25,
      metalness: 0.1,
    });

    const screenGeo = new THREE.PlaneGeometry(width, height);
    const frontScreen = new THREE.Mesh(screenGeo, mat);
    frontScreen.position.z = 0.22;
    group.add(frontScreen);

    if (doubleSided) {
      const backScreen = new THREE.Mesh(screenGeo, mat);
      backScreen.rotation.y = Math.PI;
      backScreen.position.z = -0.22;
      group.add(backScreen);
    }

    if (addFrame) {
      const frameMat = new THREE.MeshStandardMaterial({
        color: '#181a24',
        roughness: 0.55,
        metalness: 0.72,
      });
      const backing = new THREE.Mesh(
        new THREE.BoxGeometry(width + 0.55, height + 0.55, 0.36),
        frameMat
      );
      backing.castShadow = true;
      backing.receiveShadow = true;
      group.add(backing);

      if (isGantry) {
        const legGeo = new THREE.CylinderGeometry(0.24, 0.28, Math.max(8, position.y), 10);
        const legL = new THREE.Mesh(legGeo, frameMat);
        legL.position.set(-width * 0.48, -position.y * 0.5, 0);
        const legR = new THREE.Mesh(legGeo, frameMat);
        legR.position.set(width * 0.48, -position.y * 0.5, 0);
        group.add(legL, legR);
      }
    }

    this.scene.add(group);
    this.screens.push({ group, material: mat, channel: chKey, createdInScene: true });
    return group;
  }

  mountToMesh(mesh, channel = 'news', emissiveIntensity = 1.05) {
    if (!mesh) return null;
    const chKey = BILLBOARD_CHANNELS.includes(channel) ? channel : 'news';
    const entry = this.channelTextures.get(chKey);

    const mat = new THREE.MeshStandardMaterial({
      map: entry.texture,
      emissiveMap: entry.texture,
      emissive: new THREE.Color('#ffffff'),
      emissiveIntensity: Math.min(1.05, emissiveIntensity),
      roughness: 0.22,
      metalness: 0.08,
    });
    mesh.material = mat;
    this.screens.push({ group: mesh, material: mat, channel: chKey, createdInScene: false });
    return mat;
  }

  _drawScanlines(ctx, w, h, alpha = 0.14) {
    ctx.fillStyle = `rgba(0, 0, 0, ${alpha})`;
    for (let y = 0; y < h; y += 4) {
      ctx.fillRect(0, y, w, 1.5);
    }
  }

  _renderTourism(entry, elapsed, state) {
    const { ctx, width: w, height: h } = entry;
    const grad = this._safeGradient(ctx, 0, 0, 0, h);
    grad.addColorStop(0, '#1e0b36');
    grad.addColorStop(0.55, '#a8266f');
    grad.addColorStop(1, '#ff7d45');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    const sunX = w * 0.72;
    const sunY = h * 0.48 + Math.sin(elapsed * 0.8) * 6;
    const sunR = h * 0.31;
    const sunGrad = this._safeGradient(ctx, 0, sunY - sunR, 0, sunY + sunR);
    sunGrad.addColorStop(0, '#fff29e');
    sunGrad.addColorStop(0.6, '#ff6d5e');
    sunGrad.addColorStop(1, '#d91f7a');
    ctx.fillStyle = sunGrad;
    ctx.beginPath();
    ctx.arc(sunX, sunY, sunR, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#992266';
    for (let i = 0; i < 5; i++) {
      const barY = sunY + sunR * (0.12 + i * 0.17);
      const barH = 3 + i * 2.2;
      ctx.fillRect(sunX - sunR, barY, sunR * 2, barH);
    }

    ctx.fillStyle = '#12183b';
    ctx.fillRect(0, h * 0.73, w, h * 0.27);
    ctx.fillStyle = 'rgba(255, 190, 120, 0.55)';
    for (let i = 0; i < 12; i++) {
      const waveW = 45 + Math.sin(elapsed * 2.2 + i) * 28;
      const wy = h * 0.76 + i * 6.5;
      ctx.fillRect(sunX - waveW * 0.5 + Math.sin(elapsed * 3 + i) * 14, wy, waveW, 2.5);
    }

    const sway = Math.sin(elapsed * 1.4) * 8;
    ctx.strokeStyle = '#0d061c';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(w * 0.14, h * 0.88);
    ctx.quadraticCurveTo(w * 0.16, h * 0.5, w * 0.19 + sway, h * 0.26);
    ctx.stroke();

    ctx.fillStyle = '#0d061c';
    for (let a = 0; a < 6; a++) {
      const ang = (a / 6) * Math.PI * 2 + Math.sin(elapsed * 1.4 + a) * 0.08;
      ctx.beginPath();
      ctx.ellipse(
        w * 0.19 + sway + Math.cos(ang) * 44,
        h * 0.26 + Math.sin(ang) * 22,
        46,
        10,
        ang,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }

    ctx.textAlign = 'left';
    ctx.shadowColor = '#3cf2ff';
    ctx.shadowBlur = 18;
    ctx.fillStyle = '#e8fcff';
    ctx.font = '900 46px "Trebuchet MS", "Arial Black", sans-serif';
    ctx.fillText('VISIT VICE BEACH', w * 0.07, h * 0.24);

    ctx.shadowColor = '#ff4eb8';
    ctx.shadowBlur = 16;
    ctx.fillStyle = '#ff72cb';
    ctx.font = '700 24px "Trebuchet MS", sans-serif';
    ctx.fillText('SUNSET BOULEVARD • OCEAN DRIVE • PALM BAY', w * 0.07, h * 0.36);

    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(10, 12, 26, 0.78)';
    ctx.fillRect(0, h - 46, w, 46);
    ctx.fillStyle = '#70f5ff';
    ctx.font = '700 20px monospace';
    const temp = state.weather === 'storm' ? '74°F STORM' : state.weather === 'haze' ? '89°F HUMID' : '86°F SUNNY';
    ctx.fillText(`LOCAL TIME ${state.formattedTime || '17:45'}   |   ${temp}   |   PARADISE AWAITS`, 26, h - 16);

    this._drawScanlines(ctx, w, h, 0.1);
  }

  _renderNews(entry, elapsed, state, dt) {
    const { ctx, width: w, height: h } = entry;
    const wanted = state.wantedLevel || 0;
    const isEmergency = wanted >= 3;
    const isPursuit = wanted >= 1;

    ctx.fillStyle = isEmergency ? '#22060d' : '#081229';
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = isPursuit ? '#d91638' : '#0e47a1';
    ctx.fillRect(0, 0, w, 64);

    const blink = Math.sin(elapsed * 6.0) > -0.2;
    if (blink) {
      ctx.fillStyle = '#ff2a4b';
      ctx.fillRect(20, 14, 90, 36);
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 22px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('LIVE', 65, 40);
    }

    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 28px "Trebuchet MS", sans-serif';
    ctx.fillText('VICE 7 ACTION NEWS', 128, 42);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#ffe082';
    ctx.font = '700 22px monospace';
    ctx.fillText(state.formattedTime || '17:45', w - 24, 41);

    ctx.textAlign = 'left';
    let headline = 'LIVE MOVIE PREMIERE AT DOWNTOWN PLAZA';
    let subline = 'CELEBRITIES SCARLETT VEGA & DANTE STERLING ON RED CARPET TONIGHT';
    let ticker =
      'VICE 7 WEATHER: ' +
      (state.weatherLabel || 'CLEAR TROPICAL SUN') +
      ' +++ OUTDOOR CINEMA SCREENING VICE HEATWAVE +++ FLASH FM LIVE +++ ';

    if (wanted >= 5) {
      headline = 'CITYWIDE EMERGENCY: LEVEL 5 LOCKDOWN';
      subline = 'ARMORED UNITS & CHOPPERS DEPLOYED • RESIDENTS ADVISED TO SHELTER INDOORS';
      ticker =
        'URGENT VCPD ALERT: SUSPECT MARCUS ARMED & EXTREME DANGER +++ ALL BRIDGES SEALED +++ STAY OFF MAIN BOULEVARDS +++ ';
    } else if (wanted >= 3) {
      headline = 'HIGH-SPEED VCPD PURSUIT IN DOWNTOWN';
      subline = `WANTED LEVEL ${wanted} • SWAT & ATTACK CHOPPER ENGAGED`;
      ticker =
        'BREAKING: MULTIPLE CRUISERS & AIR UNIT ENGAGED IN DOWNTOWN CHASE +++ AVOID OCEAN DRIVE INTERSECTIONS +++ ';
    } else if (wanted >= 1) {
      headline = 'VCPD DISPATCH: ACTIVE STREET PURSUIT';
      subline = `WANTED LEVEL ${wanted} • PATROL UNITS RESPONDING NEAR VICE BEACH`;
      ticker =
        'POLICE SCANNER: SUSPECT SPOTTED NEAR DOWNTOWN PLAZA +++ REPORT SUSPICIOUS VEHICLES TO 911 +++ ';
    } else if (state.weather === 'storm') {
      headline = 'SEVERE TROPICAL THUNDERSTORM WARNING';
      subline = 'FLASH FLOODING ON DOWNTOWN ASPHALT • REDUCE SPEED ON WET ROADS';
      ticker =
        'NATIONAL WEATHER SERVICE: HEAVY LIGHTNING & GALE WINDS ACROSS VICE BAY +++ SEEK SHELTER IMMEDIATELY +++ ';
    }

    ctx.fillStyle = isPursuit ? '#ff4a68' : '#40c4ff';
    ctx.font = '800 20px sans-serif';
    ctx.fillText(isPursuit ? '>>> BREAKING BULLETIN <<<' : 'LOCAL REPORT', 28, 108);

    ctx.fillStyle = '#ffffff';
    ctx.font = '900 34px "Trebuchet MS", "Arial Black", sans-serif';
    ctx.fillText(headline, 28, 158, w - 56);

    ctx.fillStyle = '#c5d6f5';
    ctx.font = '600 20px sans-serif';
    ctx.fillText(subline, 28, 202, w - 56);

    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(28, 232, w - 56, 56);
    ctx.fillStyle = '#9bb5e0';
    ctx.font = '700 18px monospace';
    ctx.fillText('VCPD THREAT INDEX:', 44, 266);

    for (let s = 0; s < 5; s++) {
      ctx.fillStyle = s < wanted ? '#ffca28' : '#2a3759';
      ctx.font = '900 30px sans-serif';
      ctx.fillText('★', 270 + s * 42, 270);
    }

    ctx.fillStyle = '#f5b800';
    ctx.fillRect(0, h - 54, w, 54);
    ctx.fillStyle = '#0c0d14';
    ctx.font = '900 23px sans-serif';
    entry.scrollOffset = (entry.scrollOffset + dt * 165) % 1400;
    const tx = w - entry.scrollOffset;
    ctx.fillText(ticker + ticker, tx, h - 19);

    this._drawScanlines(ctx, w, h, 0.12);
  }

  _renderStocks(entry, elapsed, state, dt) {
    const { ctx, width: w, height: h } = entry;
    ctx.fillStyle = '#050b12';
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(40, 210, 180, 0.12)';
    ctx.lineWidth = 1;
    for (let x = 0; x < w; x += 48) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
    }
    for (let y = 0; y < h; y += 48) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }

    ctx.fillStyle = '#0e2433';
    ctx.fillRect(0, 0, w, 58);
    ctx.fillStyle = '#38f2af';
    ctx.font = '900 28px monospace';
    ctx.textAlign = 'left';
    ctx.fillText('VICE STOCK EXCHANGE (VCX)', 24, 39);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#7ce8ff';
    ctx.font = '700 20px monospace';
    ctx.fillText(`INDEX 14,820.4  ${state.formattedTime || '17:45'}`, w - 24, 38);

    ctx.strokeStyle = '#38f2af';
    ctx.lineWidth = 4;
    ctx.beginPath();
    for (let i = 0; i <= 24; i++) {
      const gx = 30 + (i / 24) * (w - 60);
      const gy = h * 0.48 + Math.sin(i * 0.55 + elapsed * 1.8) * 44 + Math.cos(i * 1.2 - elapsed) * 20;
      if (i === 0) ctx.moveTo(gx, gy);
      else ctx.lineTo(gx, gy);
    }
    ctx.stroke();

    ctx.fillStyle = '#0b1824';
    ctx.fillRect(0, h - 76, w, 76);
    entry.scrollOffset = (entry.scrollOffset + dt * 140) % 1300;
    ctx.textAlign = 'left';
    ctx.font = '800 26px monospace';

    let xCursor = w - entry.scrollOffset;
    for (let loop = 0; loop < 2; loop++) {
      for (const st of STOCK_SYMBOLS) {
        ctx.fillStyle = '#ffffff';
        ctx.fillText(st.sym, xCursor, h - 30);
        ctx.fillStyle = st.up ? '#3cf59b' : '#ff4d6d';
        ctx.fillText(` ${st.price} (${st.delta})   •   `, xCursor + 68, h - 30);
        xCursor += 310;
      }
    }

    this._drawScanlines(ctx, w, h, 0.14);
  }

  _renderSynthwave(entry, elapsed) {
    const { ctx, width: w, height: h } = entry;
    ctx.fillStyle = '#0d041c';
    ctx.fillRect(0, 0, w, h);

    const horizon = h * 0.52;
    const gridGrad = this._safeGradient(ctx, 0, horizon, 0, h);
    gridGrad.addColorStop(0, '#2a0845');
    gridGrad.addColorStop(1, '#080212');
    ctx.fillStyle = gridGrad;
    ctx.fillRect(0, horizon, w, h - horizon);

    ctx.strokeStyle = '#ff3db8';
    ctx.lineWidth = 2;
    for (let i = -8; i <= 8; i++) {
      ctx.beginPath();
      ctx.moveTo(w * 0.5 + i * 24, horizon);
      ctx.lineTo(w * 0.5 + i * 115, h);
      ctx.stroke();
    }
    const scroll = (elapsed * 45) % 32;
    for (let y = horizon + scroll; y < h; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    const bars = 28;
    const barW = (w - 80) / bars;
    for (let i = 0; i < bars; i++) {
      const amp = 0.25 + 0.75 * Math.abs(Math.sin(elapsed * 4.5 + i * 0.45) * Math.cos(elapsed * 2.1 + i * 0.2));
      const bh = amp * (h * 0.36);
      const bx = 40 + i * barW;
      const barGrad = this._safeGradient(ctx, 0, horizon - bh, 0, horizon);
      barGrad.addColorStop(0, '#44f5ff');
      barGrad.addColorStop(1, '#ff3db8');
      ctx.fillStyle = barGrad;
      ctx.fillRect(bx + 3, horizon - bh, barW - 6, bh);
    }

    ctx.textAlign = 'center';
    ctx.shadowColor = '#44f5ff';
    ctx.shadowBlur = 18;
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 44px "Trebuchet MS", sans-serif';
    ctx.fillText('FLASH FM 98.4', w * 0.5, 62);
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#ff8de0';
    ctx.font = '700 20px monospace';
    ctx.fillText('NON-STOP SYNTHWAVE • VICE CITY NIGHTS', w * 0.5, 96);

    this._drawScanlines(ctx, w, h, 0.14);
  }

  _renderStadium(entry, elapsed, state) {
    const { ctx, width: w, height: h } = entry;
    const grad = this._safeGradient(ctx, 0, 0, w, h);
    grad.addColorStop(0, '#071c36');
    grad.addColorStop(1, '#1c0b33');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = '#00d4ff';
    ctx.fillRect(0, 0, w, 68);
    ctx.fillStyle = '#071324';
    ctx.font = '900 34px "Arial Black", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('VICE MEMORIAL STADIUM — LIVE JUMBOTRON', w * 0.5, 46);

    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(48, 108, w * 0.4, 230);
    ctx.fillRect(w * 0.55, 108, w * 0.4, 230);

    ctx.fillStyle = '#ff57b9';
    ctx.font = '900 34px sans-serif';
    ctx.fillText('VICE MAMBAS', w * 0.25, 165);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 96px monospace';
    ctx.fillText('28', w * 0.25, 285);

    ctx.fillStyle = '#40e8ff';
    ctx.font = '900 34px sans-serif';
    ctx.fillText('LIBERTY SHARKS', w * 0.75, 165);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 96px monospace';
    ctx.fillText('24', w * 0.75, 285);

    const pulse = 0.6 + 0.4 * Math.sin(elapsed * 5.2);
    ctx.fillStyle = `rgba(255, 210, 64, ${pulse})`;
    ctx.font = '900 40px "Arial Black", sans-serif';
    const banner = state.wantedLevel >= 3 ? 'SECURITY ALERT — STAY IN SEATS' : 'MAKE SOME NOISE!!  4TH QTR 02:14';
    ctx.fillText(banner, w * 0.5, 425);

    ctx.fillStyle = '#9cdbff';
    ctx.font = '700 22px monospace';
    ctx.fillText(`STADIUM CONDITIONS: ${state.weatherLabel || 'CLEAR'} • ${state.formattedTime || '17:45'}`, w * 0.5, h - 24);

    this._drawScanlines(ctx, w, h, 0.12);
  }

  _renderCinema(entry, elapsed) {
    const { ctx, width: w, height: h } = entry;
    const skyGrad = this._safeGradient(ctx, 0, 0, 0, h * 0.72);
    skyGrad.addColorStop(0, '#0f0824');
    skyGrad.addColorStop(0.55, '#681959');
    skyGrad.addColorStop(1, '#ff5b3b');
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, w, h);

    const scenePhase = elapsed % 12;
    const carX = ((elapsed * 145) % (w + 260)) - 130;
    const heliX = w * 0.5 + Math.sin(elapsed * 1.1) * 240;

    ctx.fillStyle = 'rgba(216, 244, 255, 0.18)';
    ctx.beginPath();
    ctx.moveTo(heliX, 78);
    ctx.lineTo(carX - 90, h * 0.74);
    ctx.lineTo(carX + 90, h * 0.74);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#0c1018';
    ctx.fillRect(heliX - 36, 62, 72, 22);
    ctx.fillRect(heliX - 88, 52, 176, 5);

    ctx.fillStyle = '#120c22';
    for (let i = 0; i < 16; i++) {
      const bh = 70 + ((i * 53) % 130);
      ctx.fillRect(i * (w / 16), h * 0.72 - bh, w / 16 - 4, bh);
    }

    ctx.fillStyle = '#151824';
    ctx.fillRect(0, h * 0.72, w, h * 0.28);
    ctx.fillStyle = '#ff2957';
    ctx.fillRect(carX - 58, h * 0.73, 128, 34);
    ctx.fillStyle = '#3cf2ff';
    ctx.fillRect(carX + 52, h * 0.74, 20, 12);

    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(8, 10, 18, 0.76)';
    ctx.fillRect(0, 0, w, 54);
    ctx.fillStyle = '#ffd86b';
    ctx.font = '800 20px monospace';
    ctx.fillText('NOW PREMIERING AT DOWNTOWN OUTDOOR CINEMA · RED CARPET LIVE', w * 0.5, 34);

    if (scenePhase < 5.5) {
      ctx.shadowColor = '#ff4eb8';
      ctx.shadowBlur = 22;
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 54px "Arial Black", sans-serif';
      ctx.fillText('VICE HEATWAVE', w * 0.5, h * 0.34);
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#60f0ff';
      ctx.font = '800 24px sans-serif';
      ctx.fillText('STARRING SCARLETT VEGA & DANTE STERLING', w * 0.5, h * 0.44);
    } else {
      ctx.fillStyle = '#ffcf48';
      ctx.font = '900 40px "Arial Black", sans-serif';
      ctx.fillText('LIVE ACTION SCENE · PART II', w * 0.5, h * 0.36);
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 22px sans-serif';
      ctx.fillText('FILMED ON LOCATION IN VICE CITY', w * 0.5, h * 0.45);
    }

    ctx.fillStyle = '#07080d';
    ctx.fillRect(0, h - 42, w, 42);
    ctx.fillStyle = '#ff8ec6';
    ctx.font = '700 18px monospace';
    ctx.fillText('VIP PREMIERE NIGHT · PAPARAZZI ZONE · FREE ADMISSION', w * 0.5, h - 14);

    this._drawScanlines(ctx, w, h, 0.08);
  }

  /**
   * Updates animated canvas textures (~30fps staggered), Rocketbox celebrity poses/mixers,
   * and Red-Carpet paparazzi flashes.
   */
  update(dt, elapsed, state = {}) {
    const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0.016;
    this._internalElapsed += safeDt;
    const safeElapsed = Number.isFinite(elapsed) ? elapsed : this._internalElapsed;

    this._frameCounter++;
    const nightFactor = Number.isFinite(state.nightFactor) ? state.nightFactor : 0.35;
    const emissiveGain = Math.min(1.05, 0.72 + nightFactor * 0.35);

    for (let i = 0; i < this.screens.length; i++) {
      this.screens[i].material.emissiveIntensity = emissiveGain;
    }

    for (let i = 0; i < this._mixers.length; i++) {
      this._mixers[i].update(safeDt);
    }

    if (this._premiereGroup) {
      for (const p of this._paparazziLights) {
        p.cooldown -= safeDt;
        if (p.cooldown <= 0) {
          p.light.intensity = 28;
          p.cooldown = 0.65 + Math.random() * 1.9;
        } else {
          p.light.intensity = Math.max(0, p.light.intensity - safeDt * 180);
        }
      }
      for (let i = 0; i < this._celebActors.length; i++) {
        const c = this._celebActors[i];
        c.star.rotation.y = c.baseRotY + Math.sin(safeElapsed * 1.4 + i) * 0.18;
        if (c.waveBone) {
          c.waveBone.rotation.z = c.waveBaseZ - 0.85 + Math.sin(safeElapsed * 4.5 + i) * 0.22;
        } else if (c.fallbackAvatar.visible) {
          c.rArm.rotation.z = -2.2 + Math.sin(safeElapsed * 5.0 + i) * 0.25;
        }
      }
    }

    // Update 3 channels per frame for crisp 30fps+ billboard playback
    const channels = BILLBOARD_CHANNELS;
    const offset = (this._frameCounter * 3) % channels.length;
    const toUpdate = [
      channels[offset],
      channels[(offset + 1) % channels.length],
      channels[(offset + 2) % channels.length],
    ];

    for (const ch of toUpdate) {
      const entry = this.channelTextures.get(ch);
      if (!entry) continue;
      const stepDt = entry.lastDrawTime >= 0
        ? Math.min(0.15, Math.max(0.016, safeElapsed - entry.lastDrawTime))
        : safeDt;
      if (safeElapsed - entry.lastDrawTime < 0.03 && entry.lastDrawTime >= 0) continue;
      entry.lastDrawTime = safeElapsed;
      entry.lastDt = stepDt;

      switch (ch) {
        case 'tourism':
          this._renderTourism(entry, safeElapsed, state);
          break;
        case 'news':
          this._renderNews(entry, safeElapsed, state, stepDt);
          break;
        case 'stocks':
          this._renderStocks(entry, safeElapsed, state, stepDt);
          break;
        case 'synthwave':
          this._renderSynthwave(entry, safeElapsed);
          break;
        case 'stadium':
          this._renderStadium(entry, safeElapsed, state);
          break;
        case 'cinema':
          this._renderCinema(entry, safeElapsed);
          break;
      }
      entry.texture.needsUpdate = true;
    }
  }

  dispose() {
    this._disposed = true;
    for (const entry of this.channelTextures.values()) {
      entry.texture.dispose();
    }
    this.channelTextures.clear();

    for (const s of this.screens) {
      s.material?.dispose?.();
      if (s.createdInScene && s.group) {
        s.group.traverse((obj) => {
          if (obj.geometry && !window.__glbAssetCache?.geometries?.has?.(obj.geometry)) obj.geometry.dispose();
          if (obj.material) {
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            mats.forEach((m) => m?.dispose?.());
          }
        });
        this.scene.remove(s.group);
      }
    }
    this.screens.length = 0;

    for (const mixer of this._mixers) {
      mixer.stopAllAction();
    }
    this._mixers.length = 0;
    for (const ad of this._avatarDisposables) {
      ad.dispose?.();
    }
    this._avatarDisposables.length = 0;

    if (this._premiereGroup) {
      this._premiereGroup.traverse((obj) => {
        if (obj.geometry && !window.__glbAssetCache?.geometries?.has?.(obj.geometry)) obj.geometry.dispose();
        if (obj.material) {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          mats.forEach((m) => m.dispose());
        }
      });
      this.scene.remove(this._premiereGroup);
      this._premiereGroup = null;
    }
  }
}
