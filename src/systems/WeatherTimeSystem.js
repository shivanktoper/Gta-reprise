import * as THREE from 'three';

export const WEATHER_STATES = ['clear', 'haze', 'overcast', 'storm'];

const MAX_RAIN_CAPACITY = 1650;
const MAX_SPLASH_CAPACITY = 520;
const MAX_DUST_CAPACITY = 260;
const MAX_BOUNCE_DROPLET_CAPACITY = 380;
const MAX_BOUNCE_MIST_CAPACITY = 140;
const MAX_BOUNCE_RING_CAPACITY = 140;

const RAIN_COUNTS = { low: 420, medium: 920, high: 1650 };
const SPLASH_COUNTS = { low: 140, medium: 300, high: 520 };
const DUST_COUNTS = { low: 80, medium: 160, high: 260 };
const BOUNCE_DROPLET_COUNTS = { low: 90, medium: 210, high: 380 };
const BOUNCE_MIST_COUNTS = { low: 36, medium: 76, high: 140 };
const BOUNCE_RING_COUNTS = { low: 36, medium: 76, high: 140 };

function normalizeWeatherQuality(tier) {
  const s = String(tier || 'high').toLowerCase();
  if (s === 'med' || s === 'medium') return 'medium';
  if (s === 'low') return 'low';
  return 'high';
}

const WEATHER_PRESETS = {
  clear: {
    label: 'CLEAR TROPICAL SUN',
    cloudCoverage: 0.24,
    fogMult: 0.72,
    rainIntensity: 0.0,
    windStrength: 0.25,
    godRayMult: 1.05,
    sunIntensityMult: 1.05,
    targetWetness: 0.06,
    stormFactor: 0.0,
    tireGrip: 1.0,
  },
  haze: {
    label: 'GOLDEN HAZE',
    cloudCoverage: 0.4,
    fogMult: 1.32,
    rainIntensity: 0.0,
    windStrength: 0.18,
    godRayMult: 1.32,
    sunIntensityMult: 0.94,
    targetWetness: 0.1,
    stormFactor: 0.08,
    tireGrip: 0.98,
  },
  overcast: {
    label: 'TROPICAL OVERCAST',
    cloudCoverage: 0.84,
    fogMult: 1.58,
    rainIntensity: 0.08,
    windStrength: 0.54,
    godRayMult: 0.32,
    sunIntensityMult: 0.58,
    targetWetness: 0.42,
    stormFactor: 0.45,
    tireGrip: 0.88,
  },
  storm: {
    label: 'HEAVY VICE THUNDERSTORM',
    cloudCoverage: 0.98,
    fogMult: 2.25,
    rainIntensity: 1.0,
    windStrength: 1.0,
    godRayMult: 0.12,
    sunIntensityMult: 0.3,
    targetWetness: 1.0,
    stormFactor: 1.0,
    tireGrip: 0.62,
  },
};

// Grounded GTA 6 / Leonida coastal lighting palette (zero purple/magenta street washout)
const TIME_KEYFRAMES = [
  {
    hour: 0,
    zenith: '#060c1a',
    mid: '#0e1a33',
    horizon: '#1b2c4a',
    sunGlow: '#5277b3',
    oceanBounce: '#091526',
    fog: '#111d30',
    fogDensity: 0.0036,
    sunColor: '#7ca0db',
    sunIntensity: 0.48,
    hemiSky: '#24365e',
    hemiGround: '#10141c',
    hemiIntensity: 0.56,
    rimColor: '#48c4eb',
    rimIntensity: 0.32,
    exposure: 1.12,
    envIntensity: 0.46,
    rayColor: '#759eff',
    nightFactor: 1.0,
  },
  {
    hour: 5.0,
    zenith: '#142342',
    mid: '#3b4e75',
    horizon: '#bd7c66',
    sunGlow: '#ffb185',
    oceanBounce: '#182b47',
    fog: '#4c526b',
    fogDensity: 0.0038,
    sunColor: '#ffaa78',
    sunIntensity: 0.78,
    hemiSky: '#586e9c',
    hemiGround: '#1c2029',
    hemiIntensity: 0.74,
    rimColor: '#72cfed',
    rimIntensity: 0.36,
    exposure: 1.06,
    envIntensity: 0.58,
    rayColor: '#ffb58a',
    nightFactor: 0.62,
  },
  {
    hour: 6.5,
    zenith: '#214d8a',
    mid: '#647fa8',
    horizon: '#f2aa7a',
    sunGlow: '#ffd7a8',
    oceanBounce: '#264f6e',
    fog: '#9cb0c2',
    fogDensity: 0.0032,
    sunColor: '#ffbb80',
    sunIntensity: 2.25,
    hemiSky: '#78a5d6',
    hemiGround: '#2f343d',
    hemiIntensity: 1.08,
    rimColor: '#82dff5',
    rimIntensity: 0.38,
    exposure: 1.02,
    envIntensity: 0.78,
    rayColor: '#ffc896',
    nightFactor: 0.14,
  },
  {
    hour: 10.5,
    zenith: '#1357b5',
    mid: '#3693db',
    horizon: '#a4e1f5',
    sunGlow: '#fff4d9',
    oceanBounce: '#1c6d8f',
    fog: '#89c0d6',
    fogDensity: 0.0021,
    sunColor: '#fff2db',
    sunIntensity: 3.4,
    hemiSky: '#7ec5f0',
    hemiGround: '#393e47',
    hemiIntensity: 1.42,
    rimColor: '#84e3f7',
    rimIntensity: 0.28,
    exposure: 0.96,
    envIntensity: 0.92,
    rayColor: '#ffebbf',
    nightFactor: 0.0,
  },
  {
    hour: 13.5,
    zenith: '#0f4fa8',
    mid: '#2b88d9',
    horizon: '#b3e7f7',
    sunGlow: '#fff8e8',
    oceanBounce: '#1a7596',
    fog: '#92cadb',
    fogDensity: 0.0019,
    sunColor: '#fff7e8',
    sunIntensity: 3.6,
    hemiSky: '#8fd1f7',
    hemiGround: '#3e424c',
    hemiIntensity: 1.48,
    rimColor: '#8ceaff',
    rimIntensity: 0.26,
    exposure: 0.94,
    envIntensity: 0.95,
    rayColor: '#fff1cc',
    nightFactor: 0.0,
  },
  {
    hour: 17.75,
    zenith: '#1c4c8f',
    mid: '#5a75a6',
    horizon: '#f0a86e',
    sunGlow: '#ffd9a0',
    oceanBounce: '#1e4f6e',
    fog: '#9eb8c9',
    fogDensity: 0.0028,
    sunColor: '#ffbe7d',
    sunIntensity: 3.15,
    hemiSky: '#6ca8e0',
    hemiGround: '#383d46',
    hemiIntensity: 1.25,
    rimColor: '#84d4f2',
    rimIntensity: 0.36,
    exposure: 1.02,
    envIntensity: 0.82,
    rayColor: '#ffcb91',
    nightFactor: 0.06,
  },
  {
    hour: 19.5,
    zenith: '#0e1b3d',
    mid: '#2b3e6b',
    horizon: '#bd7566',
    sunGlow: '#ffa07a',
    oceanBounce: '#132842',
    fog: '#3a4661',
    fogDensity: 0.0036,
    sunColor: '#8da4db',
    sunIntensity: 0.78,
    hemiSky: '#3b4e7d',
    hemiGround: '#161a24',
    hemiIntensity: 0.76,
    rimColor: '#69c8eb',
    rimIntensity: 0.36,
    exposure: 1.08,
    envIntensity: 0.56,
    rayColor: '#ff9c7a',
    nightFactor: 0.74,
  },
  {
    hour: 21.5,
    zenith: '#060c1a',
    mid: '#0e1a33',
    horizon: '#1b2c4a',
    sunGlow: '#5277b3',
    oceanBounce: '#091526',
    fog: '#111d30',
    fogDensity: 0.0036,
    sunColor: '#7ca0db',
    sunIntensity: 0.52,
    hemiSky: '#24365e',
    hemiGround: '#10141c',
    hemiIntensity: 0.58,
    rimColor: '#48c4eb',
    rimIntensity: 0.32,
    exposure: 1.12,
    envIntensity: 0.46,
    rayColor: '#759eff',
    nightFactor: 1.0,
  },
];

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function cosineStep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return 0.5 - 0.5 * Math.cos(t * Math.PI);
}

function normalizeBoxEntry(entry, kind = 'roof') {
  if (!entry) return null;
  if (
    Number.isFinite(entry.minX) &&
    Number.isFinite(entry.maxX) &&
    Number.isFinite(entry.minZ) &&
    Number.isFinite(entry.maxZ)
  ) {
    return {
      minX: entry.minX,
      maxX: entry.maxX,
      minY: Number.isFinite(entry.minY) ? entry.minY : -2,
      maxY: Number.isFinite(entry.maxY)
        ? entry.maxY
        : Number.isFinite(entry.roofY)
          ? entry.roofY
          : 12,
      minZ: entry.minZ,
      maxZ: entry.maxZ,
      kind: entry.kind || kind,
    };
  }
  if (entry.bounds && Number.isFinite(entry.bounds.minX)) {
    return normalizeBoxEntry(entry.bounds, entry.kind || kind);
  }
  if (entry.box instanceof THREE.Box3) {
    return {
      minX: entry.box.min.x,
      maxX: entry.box.max.x,
      minY: entry.box.min.y,
      maxY: entry.box.max.y,
      minZ: entry.box.min.z,
      maxZ: entry.box.max.z,
      kind: entry.kind || kind,
    };
  }
  const cx = entry.x ?? entry.center?.x ?? entry.position?.x;
  const cz = entry.z ?? entry.center?.z ?? entry.position?.z;
  const cy = entry.y ?? entry.center?.y ?? entry.position?.y ?? 0;
  const w = entry.width ?? entry.w ?? entry.size?.x ?? (entry.halfW ? entry.halfW * 2 : undefined);
  const d = entry.depth ?? entry.d ?? entry.size?.z ?? (entry.halfD ? entry.halfD * 2 : undefined);
  const h = entry.height ?? entry.h ?? entry.size?.y ?? 5.5;
  if (Number.isFinite(cx) && Number.isFinite(cz) && Number.isFinite(w) && Number.isFinite(d)) {
    return {
      minX: cx - w * 0.5,
      maxX: cx + w * 0.5,
      minY: cy - 0.5,
      maxY: cy + h,
      minZ: cz - d * 0.5,
      maxZ: cz + d * 0.5,
      kind: entry.kind || kind,
    };
  }
  return null;
}

/**
 * Full 24-Hour Dynamic Weather, Atmosphere, Precipitation, Lightning, Wetness & Rain-Bounce System:
 * - Grounded Leonida coastal sunlight & sky keyframes (zero purple/magenta street washout)
 * - Streetlamps & headlights turn completely off (0%) at midday/noon
 * - Strict indoor & roof occlusion: rain NEVER falls inside walk-in interiors or under roofs/awnings
 * - Raindrops hitting umbrella canopies, storefront awnings & car roofs burst into bouncing micro-splash droplets & mist rings
 * - Pre-allocated shared-material InstancedMesh pools for 50-60 FPS AMD Radeon performance
 */
export class WeatherTimeSystem {
  constructor(
    scene,
    atmospherePipeline,
    {
      initialHour = 17.75,
      timeScale = 0.08,
      initialWeather = 'clear',
      quality = 'high',
      bindKeyboard = true,
      groundSampler = null,
      audioManager = null,
    } = {}
  ) {
    this.scene = scene;
    this.atmosphere = atmospherePipeline;
    this.hour = ((initialHour % 24) + 24) % 24;
    this.timeScale = timeScale;
    this.paused = false;
    this.quality = normalizeWeatherQuality(quality);
    this.groundSampler = groundSampler;
    this.audioManager =
      audioManager || (typeof window !== 'undefined' ? window.__audioManager : null);

    this.currentWeather = WEATHER_STATES.includes(initialWeather) ? initialWeather : 'clear';
    this.targetWeather = this.currentWeather;

    const initPreset = WEATHER_PRESETS[this.currentWeather];
    this.weatherMix = {
      cloudCoverage: initPreset.cloudCoverage,
      fogMult: initPreset.fogMult,
      rainIntensity: initPreset.rainIntensity,
      windStrength: initPreset.windStrength,
      godRayMult: initPreset.godRayMult,
      sunIntensityMult: initPreset.sunIntensityMult,
      stormFactor: initPreset.stormFactor,
      tireGrip: initPreset.tireGrip,
    };

    this.sharedUniforms = {
      uWetness: { value: initPreset.targetWetness },
      uRainIntensity: { value: initPreset.rainIntensity },
      uTime: { value: 0 },
    };
    this.wetness = initPreset.targetWetness;

    this._streetLamps = [];
    this._windowMaterials = [];
    this._neonMaterials = [];
    this._vehicleLights = [];
    this._scannedObjects = new WeakSet();
    this._scannedMaterials = new WeakSet();
    this._hasScannedWorld = false;

    this._interiorBoxes = [];
    this._roofBoxes = [];
    this._awningBoxes = [];
    this._umbrellas = [];
    this._vehicleSources = [];
    this._nearbyBoxes = [];
    this._nearbyAwnings = [];
    this._nearbyUmbrellas = [];
    this._nearbyVehicles = [];
    this._isPlayerIndoor = false;

    this._lightningTimer = 4.0;
    this._lightningFlash = 0;
    this._boltTimer = 0;
    this._lightningGroup = new THREE.Group();
    this._lightningGroup.name = 'ThunderLightningBoltsPool';
    this._lightningGroup.visible = false;
    this._boltMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.8, 2.1, 3.2),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this._boltPool = [];
    this.scene.add(this._lightningGroup);
    this._initLightningPool();

    this._rainMaxCount = RAIN_COUNTS[this.quality] ?? MAX_RAIN_CAPACITY;
    this._splashMaxCount = SPLASH_COUNTS[this.quality] ?? MAX_SPLASH_CAPACITY;
    this._dustMaxCount = DUST_COUNTS[this.quality] ?? MAX_DUST_CAPACITY;
    this._bounceDropMaxCount =
      BOUNCE_DROPLET_COUNTS[this.quality] ?? MAX_BOUNCE_DROPLET_CAPACITY;
    this._bounceMistMaxCount =
      BOUNCE_MIST_COUNTS[this.quality] ?? MAX_BOUNCE_MIST_CAPACITY;
    this._bounceRingMaxCount =
      BOUNCE_RING_COUNTS[this.quality] ?? MAX_BOUNCE_RING_CAPACITY;

    this._rainMesh = null;
    this._splashMesh = null;
    this._dustMesh = null;
    this._bounceDropMesh = null;
    this._bounceMistMesh = null;
    this._bounceRingMesh = null;

    this._rainParticles = [];
    this._splashParticles = [];
    this._dustParticles = [];
    this._bounceDroplets = [];
    this._bounceMist = [];
    this._bounceRings = [];
    this._bounceDropCursor = 0;
    this._bounceMistCursor = 0;
    this._bounceRingCursor = 0;
    this._surfaceBounceAccum = 0;

    this._dummy = new THREE.Object3D();

    this._sunDir = new THREE.Vector3();
    this._moonDir = new THREE.Vector3();
    this._keyDir = new THREE.Vector3();
    this._sunKeyTmp = new THREE.Vector3();
    this._moonKeyTmp = new THREE.Vector3();
    this._zenithCol = new THREE.Color();
    this._midCol = new THREE.Color();
    this._horizonCol = new THREE.Color();
    this._sunGlowCol = new THREE.Color();
    this._oceanCol = new THREE.Color();
    this._fogCol = new THREE.Color();
    this._sunCol = new THREE.Color();
    this._hemiSkyCol = new THREE.Color();
    this._hemiGroundCol = new THREE.Color();
    this._rimCol = new THREE.Color();
    this._rayCol = new THREE.Color();
    this._tmpColorA = new THREE.Color();
    this._tmpColorB = new THREE.Color();
    this._rainDayColor = new THREE.Color('#a8bed4');
    this._rainNightColor = new THREE.Color('#cde2ff');
    this._splashDayColor = new THREE.Color('#d6e8f7');
    this._splashNightColor = new THREE.Color('#a8ccf2');
    this._tmpThunderPos = new THREE.Vector3();
    this._tmpVehiclePos = new THREE.Vector3();

    this.nightFactor = 0;
    this.lightsActiveFactor = 0;
    this._twilightShadowDim = 1.0;

    this._buildRainMeshes();
    this._buildSplashMeshes();
    this._buildBounceMeshes();
    this._buildDustMeshes();

    this._onKeyDown = null;
    if (bindKeyboard) {
      this._onKeyDown = (e) => {
        if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
        if (e.code === 'KeyT' && !e.repeat) {
          this.skipTime(3.0);
        } else if (e.code === 'KeyY' && !e.repeat) {
          this.cycleWeather();
        }
      };
      window.addEventListener('keydown', this._onKeyDown);
    }

    if (typeof window !== 'undefined') {
      window.__weatherTime = this;
      window.__weatherSharedUniforms = this.sharedUniforms;
    }

    this.update(0, 0, new THREE.Vector3());
  }

  setAudioManager(am) {
    this.audioManager = am;
  }

  setGroundSampler(fn) {
    this.groundSampler = fn;
  }

  registerInteriorZones(zones = []) {
    if (!Array.isArray(zones)) return;
    for (const z of zones) {
      const box = normalizeBoxEntry(z, 'interior');
      if (box) this._interiorBoxes.push(box);
    }
  }

  registerOcclusionBoxes(boxes = [], kind = 'roof') {
    if (!Array.isArray(boxes)) return;
    for (const b of boxes) {
      const box = normalizeBoxEntry(b, kind);
      if (box) {
        if (box.kind === 'awning') this._awningBoxes.push(box);
        else if (box.kind === 'interior') this._interiorBoxes.push(box);
        else this._roofBoxes.push(box);
      }
    }
  }

  registerUmbrellas(umbrellas = []) {
    if (!Array.isArray(umbrellas)) return;
    for (const u of umbrellas) {
      if (!u) continue;
      const ux = u.x ?? u.position?.x ?? u.center?.x;
      const uy = u.y ?? u.position?.y ?? u.center?.y;
      const uz = u.z ?? u.position?.z ?? u.center?.z;
      if (Number.isFinite(ux) && Number.isFinite(uz)) {
        this._umbrellas.push({
          x: ux,
          y: Number.isFinite(uy) ? uy : 2.15,
          z: uz,
          radius: u.radius || 1.45,
          ref: u,
        });
      }
    }
  }

  registerVehicleSource(source) {
    if (source && !this._vehicleSources.includes(source)) {
      this._vehicleSources.push(source);
    }
  }

  isPointIndoor(pos) {
    if (!pos) return false;
    for (let i = 0; i < this._interiorBoxes.length; i++) {
      const b = this._interiorBoxes[i];
      if (
        pos.x >= b.minX &&
        pos.x <= b.maxX &&
        pos.z >= b.minZ &&
        pos.z <= b.maxZ &&
        pos.y >= b.minY - 1.0 &&
        pos.y <= b.maxY
      ) {
        return true;
      }
    }
    return false;
  }

  _isPointInAnyInterior(wx, wy, wz) {
    for (let i = 0; i < this._nearbyBoxes.length; i++) {
      const b = this._nearbyBoxes[i];
      if (
        b.kind === 'interior' &&
        wx >= b.minX &&
        wx <= b.maxX &&
        wz >= b.minZ &&
        wz <= b.maxZ &&
        wy >= b.minY - 1.0 &&
        wy <= b.maxY + 0.35
      ) {
        return true;
      }
    }
    return false;
  }

  _initLightningPool() {
    for (let b = 0; b < 4; b++) {
      const boltGroup = new THREE.Group();
      const buildBranch = (origin, segments, stepY, spread, radius) => {
        const pts = [origin.clone()];
        const cur = origin.clone();
        for (let i = 0; i < segments; i++) {
          cur.x += Math.sin(b * 13.7 + i * 3.1) * 0.5 * spread;
          cur.z += Math.cos(b * 7.3 + i * 4.7) * 0.5 * spread;
          cur.y -= stepY * (0.7 + (i % 3) * 0.2);
          pts.push(cur.clone());
          if (segments > 5 && i > 1 && i < segments - 2 && i % 3 === 0) {
            buildBranch(cur, 4, stepY * 0.85, spread * 0.8, radius * 0.52);
          }
        }
        const curve = new THREE.CatmullRomCurve3(pts);
        const geo = new THREE.TubeGeometry(curve, segments * 2, radius, 4, false);
        const mesh = new THREE.Mesh(geo, this._boltMat);
        boltGroup.add(mesh);
      };
      buildBranch(new THREE.Vector3(0, 145, 0), 10, 13.0, 18, 0.72);
      boltGroup.visible = false;
      this._lightningGroup.add(boltGroup);
      this._boltPool.push(boltGroup);
    }
  }

  _buildRainMeshes() {
    const geo = new THREE.PlaneGeometry(0.032, 1.48);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#a8bed4'),
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    this._rainMesh = new THREE.InstancedMesh(geo, mat, MAX_RAIN_CAPACITY);
    this._rainMesh.frustumCulled = false;
    this._rainMesh.count = 0;
    this._rainMesh.name = 'RainStreaksInstanced';
    this.scene.add(this._rainMesh);

    for (let i = 0; i < MAX_RAIN_CAPACITY; i++) {
      this._rainParticles.push({
        x: (Math.random() - 0.5) * 90,
        y: Math.random() * 34,
        z: (Math.random() - 0.5) * 90,
        speed: 32 + Math.random() * 14,
        scaleY: 0.8 + Math.random() * 0.65,
      });
    }
  }

  _buildSplashMeshes() {
    const geo = new THREE.RingGeometry(0.12, 0.24, 14);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#d6e8f7'),
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    this._splashMesh = new THREE.InstancedMesh(geo, mat, MAX_SPLASH_CAPACITY);
    this._splashMesh.frustumCulled = false;
    this._splashMesh.count = 0;
    this._splashMesh.name = 'RainSplashesInstanced';
    this.scene.add(this._splashMesh);

    for (let i = 0; i < MAX_SPLASH_CAPACITY; i++) {
      const x = (Math.random() - 0.5) * 76;
      const z = (Math.random() - 0.5) * 76;
      this._splashParticles.push({
        x,
        y: 0.04,
        z,
        age: Math.random(),
        life: 0.22 + Math.random() * 0.22,
        maxScale: 0.7 + Math.random() * 1.15,
      });
    }
  }

  _buildBounceMeshes() {
    // 1. Bouncing micro-splash droplets off umbrellas, storefront awnings & car roofs
    const dropGeo = new THREE.IcosahedronGeometry(0.032, 0);
    const dropMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#e6f4ff'),
      transparent: true,
      opacity: 0.76,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    this._bounceDropMesh = new THREE.InstancedMesh(dropGeo, dropMat, MAX_BOUNCE_DROPLET_CAPACITY);
    this._bounceDropMesh.frustumCulled = false;
    this._bounceDropMesh.count = this._bounceDropMaxCount;
    this._bounceDropMesh.name = 'RainBounceDropletsInstanced';
    this.scene.add(this._bounceDropMesh);

    for (let i = 0; i < MAX_BOUNCE_DROPLET_CAPACITY; i++) {
      this._bounceDroplets.push({
        active: false,
        life: 0,
        maxLife: 0.3,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        scale: 1,
      });
      this._dummy.position.set(0, -100, 0);
      this._dummy.scale.set(0, 0, 0);
      this._dummy.updateMatrix();
      this._bounceDropMesh.setMatrixAt(i, this._dummy.matrix);
    }
    this._bounceDropMesh.instanceMatrix.needsUpdate = true;

    // 2. Fine mist puffs rising off canopies & vehicle roofs
    const mistGeo = new THREE.PlaneGeometry(0.34, 0.34);
    const mistMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#d8ebfa'),
      transparent: true,
      opacity: 0.17,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    this._bounceMistMesh = new THREE.InstancedMesh(mistGeo, mistMat, MAX_BOUNCE_MIST_CAPACITY);
    this._bounceMistMesh.frustumCulled = false;
    this._bounceMistMesh.count = this._bounceMistMaxCount;
    this._bounceMistMesh.name = 'RainBounceMistInstanced';
    this.scene.add(this._bounceMistMesh);

    for (let i = 0; i < MAX_BOUNCE_MIST_CAPACITY; i++) {
      this._bounceMist.push({
        active: false,
        life: 0,
        maxLife: 0.48,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        scale: 1,
      });
      this._dummy.position.set(0, -100, 0);
      this._dummy.scale.set(0, 0, 0);
      this._dummy.updateMatrix();
      this._bounceMistMesh.setMatrixAt(i, this._dummy.matrix);
    }
    this._bounceMistMesh.instanceMatrix.needsUpdate = true;

    // 3. Expanding micro mist rings on umbrella canopies, awnings & car roofs
    const ringGeo = new THREE.RingGeometry(0.055, 0.095, 14);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#e3f2ff'),
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    this._bounceRingMesh = new THREE.InstancedMesh(ringGeo, ringMat, MAX_BOUNCE_RING_CAPACITY);
    this._bounceRingMesh.frustumCulled = false;
    this._bounceRingMesh.count = this._bounceRingMaxCount;
    this._bounceRingMesh.name = 'RainBounceMistRingsInstanced';
    this.scene.add(this._bounceRingMesh);

    for (let i = 0; i < MAX_BOUNCE_RING_CAPACITY; i++) {
      this._bounceRings.push({
        active: false,
        life: 0,
        maxLife: 0.28,
        x: 0,
        y: -100,
        z: 0,
        maxScale: 2.2,
      });
      this._dummy.position.set(0, -100, 0);
      this._dummy.scale.set(0, 0, 0);
      this._dummy.updateMatrix();
      this._bounceRingMesh.setMatrixAt(i, this._dummy.matrix);
    }
    this._bounceRingMesh.instanceMatrix.needsUpdate = true;
  }

  _buildDustMeshes() {
    // Micro-scale ambient dust motes (0.06m - 0.09m)
    const geo = new THREE.PlaneGeometry(0.08, 0.08);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#ffffff'),
      transparent: true,
      opacity: 0.16,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this._dustMesh = new THREE.InstancedMesh(geo, mat, MAX_DUST_CAPACITY);
    this._dustMesh.frustumCulled = false;
    this._dustMesh.count = 0;
    this._dustMesh.name = 'AmbientDustInstanced';
    this.scene.add(this._dustMesh);

    const initColor = new THREE.Color('#e6d8c3');
    for (let i = 0; i < MAX_DUST_CAPACITY; i++) {
      const sc = 0.78 + Math.random() * 0.34;
      this._dustMesh.setColorAt(i, initColor);
      this._dustParticles.push({
        x: (Math.random() - 0.5) * 80,
        yOffset: 0.2 + Math.random() * 6.5,
        z: (Math.random() - 0.5) * 80,
        groundY: 0,
        vx: 1.4 + Math.random() * 2.2,
        vz: 0.6 + Math.random() * 1.4,
        phase: Math.random() * Math.PI * 2,
        scale: sc,
      });
      this._dummy.position.set(0, -100, 0);
      this._dummy.scale.setScalar(sc);
      this._dummy.updateMatrix();
      this._dustMesh.setMatrixAt(i, this._dummy.matrix);
    }
    this._dustMesh.instanceMatrix.needsUpdate = true;
    if (this._dustMesh.instanceColor) this._dustMesh.instanceColor.needsUpdate = true;
  }

  _spawnBounceSplash(x, y, z, radialX = 0, radialZ = 0, spawnMist = true) {
    if (this._isPointInAnyInterior(x, y, z)) return;

    const dropCount = this.quality === 'low' ? 1 : 2;
    for (let i = 0; i < dropCount; i++) {
      const idx = this._bounceDropCursor;
      this._bounceDropCursor = (this._bounceDropCursor + 1) % this._bounceDropMaxCount;
      const d = this._bounceDroplets[idx];
      if (!d) continue;
      const ang = Math.random() * Math.PI * 2;
      const spd = 0.85 + Math.random() * 1.5;
      d.active = true;
      d.life = 0;
      d.maxLife = 0.2 + Math.random() * 0.18;
      d.pos.set(x, y + 0.03, z);
      d.vel.set(
        Math.cos(ang) * spd + radialX * 1.35,
        1.4 + Math.random() * 1.5,
        Math.sin(ang) * spd + radialZ * 1.35
      );
      d.scale = 0.65 + Math.random() * 0.7;
    }

    // Spawn micro mist ring at point of droplet impact
    const rIdx = this._bounceRingCursor;
    this._bounceRingCursor = (this._bounceRingCursor + 1) % this._bounceRingMaxCount;
    const ring = this._bounceRings[rIdx];
    if (ring) {
      ring.active = true;
      ring.life = 0;
      ring.maxLife = 0.22 + Math.random() * 0.14;
      ring.x = x;
      ring.y = y + 0.025;
      ring.z = z;
      ring.maxScale = 1.6 + Math.random() * 1.4;
    }

    if (spawnMist) {
      const mIdx = this._bounceMistCursor;
      this._bounceMistCursor = (this._bounceMistCursor + 1) % this._bounceMistMaxCount;
      const m = this._bounceMist[mIdx];
      if (m) {
        m.active = true;
        m.life = 0;
        m.maxLife = 0.36 + Math.random() * 0.26;
        m.pos.set(x + (Math.random() - 0.5) * 0.22, y + 0.06, z + (Math.random() - 0.5) * 0.22);
        m.vel.set(
          (Math.random() - 0.5) * 0.55 + radialX * 0.4,
          0.5 + Math.random() * 0.55,
          (Math.random() - 0.5) * 0.55 + radialZ * 0.4
        );
        m.scale = 0.55 + Math.random() * 0.7;
      }
    }
  }

  setTime(hour) {
    this.hour = ((hour % 24) + 24) % 24;
  }

  skipTime(deltaHours = 3.0) {
    this.setTime(this.hour + deltaHours);
  }

  setTimeScale(scale) {
    this.timeScale = Math.max(0, scale);
  }

  setPaused(paused) {
    this.paused = Boolean(paused);
  }

  setWeather(weatherState, immediate = false) {
    if (!WEATHER_STATES.includes(weatherState)) return;
    this.targetWeather = weatherState;
    if (immediate) {
      this.currentWeather = weatherState;
      const preset = WEATHER_PRESETS[weatherState];
      Object.assign(this.weatherMix, {
        cloudCoverage: preset.cloudCoverage,
        fogMult: preset.fogMult,
        rainIntensity: preset.rainIntensity,
        windStrength: preset.windStrength,
        godRayMult: preset.godRayMult,
        sunIntensityMult: preset.sunIntensityMult,
        stormFactor: preset.stormFactor,
        tireGrip: preset.tireGrip,
      });
      this.wetness = preset.targetWetness;
      this.sharedUniforms.uWetness.value = this.wetness;
      this.sharedUniforms.uRainIntensity.value = this.weatherMix.rainIntensity;
    }
  }

  cycleWeather() {
    const idx = WEATHER_STATES.indexOf(this.targetWeather);
    const next = WEATHER_STATES[(idx + 1) % WEATHER_STATES.length];
    this.setWeather(next, false);
    return next;
  }

  getFormattedTime() {
    const totalMin = Math.floor(this.hour * 60) % (24 * 60);
    const hh = Math.floor(totalMin / 60);
    const mm = totalMin % 60;
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  }

  getTireGripMultiplier() {
    const wetnessPenalty = clamp(this.wetness, 0, 1) * 0.24;
    const rainPenalty = clamp(this.weatherMix.rainIntensity, 0, 1) * 0.14;
    return clamp(1.0 - wetnessPenalty - rainPenalty, 0.58, 1.0);
  }

  getWeatherLabel() {
    const h = ((this.hour % 24) + 24) % 24;
    const isNight = h >= 19.5 || h < 5.5;
    if (isNight) {
      if (this.targetWeather === 'clear') return 'CLEAR STARRY NIGHT';
      if (this.targetWeather === 'haze') return 'MISTY TROPICAL NIGHT';
      if (this.targetWeather === 'overcast') return 'TROPICAL NIGHT';
      if (this.targetWeather === 'storm') return 'HEAVY VICE THUNDERSTORM';
    }
    return (
      WEATHER_PRESETS[this.targetWeather]?.label ||
      String(this.targetWeather || 'CLEAR').toUpperCase()
    );
  }

  getWetness() {
    return this.wetness;
  }

  getState() {
    return {
      hour: this.hour,
      formattedTime: this.getFormattedTime(),
      weather: this.targetWeather,
      weatherLabel: this.getWeatherLabel(),
      rainIntensity: this.weatherMix.rainIntensity,
      wetness: this.wetness,
      nightFactor: this.nightFactor,
      lightsActiveFactor: this.lightsActiveFactor,
      tireGrip: this.getTireGripMultiplier(),
      isIndoor: this._isPlayerIndoor,
    };
  }

  registerStreetLamp(light, bulbMaterial = null, baseIntensity = 3.5, baseEmissive = 2.2) {
    if (light) light.castShadow = false;
    this._streetLamps.push({ light, bulbMaterial, baseIntensity, baseEmissive });
  }

  registerWindowMaterial(material, { dayEmissive = 0.0, nightEmissive = 1.15 } = {}) {
    if (!material) return;
    this._windowMaterials.push({ material, dayEmissive, nightEmissive });
  }

  registerNeonMaterial(material, { dayEmissive = 0.45, nightEmissive = 2.1, pulseSpeed = 2.6 } = {}) {
    if (!material) return;
    this._neonMaterials.push({
      material,
      dayEmissive,
      nightEmissive,
      phase: Math.random() * Math.PI * 2,
      pulseSpeed,
    });
  }

  registerVehicleLights({
    headlights = [],
    headlightMeshes = [],
    brakelights = [],
    brakingFn = null,
    baseHeadlightIntensity = 2.8,
  } = {}) {
    this._vehicleLights.push({
      headlights,
      headlightMeshes,
      brakelights,
      brakingFn,
      baseHeadlightIntensity,
    });
  }

  scanWorldLights() {
    this._hasScannedWorld = true;

    this.scene.traverse((obj) => {
      if (!this._scannedObjects.has(obj)) {
        this._scannedObjects.add(obj);

        if (obj.userData?.isStreetLamp) {
          const bulbMat = obj.material || null;
          const light = obj.isLight ? obj : obj.children.find((c) => c.isLight) || null;
          this.registerStreetLamp(light, bulbMat, light?.intensity || 16, 1.4);
        }
        if (obj.userData?.vehicleLights) {
          this.registerVehicleLights(obj.userData.vehicleLights);
        }
        if (obj.userData?.rainOcclusionBox) {
          this.registerOcclusionBoxes(
            [obj.userData.rainOcclusionBox],
            obj.userData.rainOcclusionBox.kind || 'roof'
          );
        }
      }

      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const mat of mats) {
          if (!mat || this._scannedMaterials.has(mat)) continue;
          if (obj.userData?.isWindowFacade || mat.userData?.isWindowFacade) {
            this._scannedMaterials.add(mat);
            this.registerWindowMaterial(mat, {
              dayEmissive: mat.userData?.dayEmissive ?? 0.0,
              nightEmissive: mat.userData?.nightEmissive ?? 1.05,
            });
          } else if (obj.userData?.isNeonSign || mat.userData?.isNeonSign) {
            this._scannedMaterials.add(mat);
            this.registerNeonMaterial(mat, {
              dayEmissive: mat.userData?.dayEmissive ?? 0.45,
              nightEmissive: mat.userData?.nightEmissive ?? 1.85,
            });
          }
        }
      }
    });
  }

  scanSceneForDynamicLights() {
    this.scanWorldLights();
  }

  setQuality(tier) {
    const q = normalizeWeatherQuality(tier);
    this.quality = q;
    this._rainMaxCount = Math.min(MAX_RAIN_CAPACITY, RAIN_COUNTS[q] ?? MAX_RAIN_CAPACITY);
    this._splashMaxCount = Math.min(MAX_SPLASH_CAPACITY, SPLASH_COUNTS[q] ?? MAX_SPLASH_CAPACITY);
    this._dustMaxCount = Math.min(MAX_DUST_CAPACITY, DUST_COUNTS[q] ?? MAX_DUST_CAPACITY);
    this._bounceDropMaxCount = Math.min(
      MAX_BOUNCE_DROPLET_CAPACITY,
      BOUNCE_DROPLET_COUNTS[q] ?? MAX_BOUNCE_DROPLET_CAPACITY
    );
    this._bounceMistMaxCount = Math.min(
      MAX_BOUNCE_MIST_CAPACITY,
      BOUNCE_MIST_COUNTS[q] ?? MAX_BOUNCE_MIST_CAPACITY
    );
    this._bounceRingMaxCount = Math.min(
      MAX_BOUNCE_RING_CAPACITY,
      BOUNCE_RING_COUNTS[q] ?? MAX_BOUNCE_RING_CAPACITY
    );

    if (this._rainMesh) this._rainMesh.count = Math.min(this._rainMesh.count, this._rainMaxCount);
    if (this._splashMesh) this._splashMesh.count = Math.min(this._splashMesh.count, this._splashMaxCount);
    if (this._dustMesh) this._dustMesh.count = Math.min(this._dustMesh.count, this._dustMaxCount);

    if (this._bounceDropMesh) {
      this._bounceDropMesh.count = this._bounceDropMaxCount;
      this._bounceDropCursor %= this._bounceDropMaxCount;
      for (let i = this._bounceDropMaxCount; i < this._bounceDroplets.length; i++) {
        this._bounceDroplets[i].active = false;
      }
    }
    if (this._bounceMistMesh) {
      this._bounceMistMesh.count = this._bounceMistMaxCount;
      this._bounceMistCursor %= this._bounceMistMaxCount;
      for (let i = this._bounceMistMaxCount; i < this._bounceMist.length; i++) {
        this._bounceMist[i].active = false;
      }
    }
    if (this._bounceRingMesh) {
      this._bounceRingMesh.count = this._bounceRingMaxCount;
      this._bounceRingCursor %= this._bounceRingMaxCount;
      for (let i = this._bounceRingMaxCount; i < this._bounceRings.length; i++) {
        this._bounceRings[i].active = false;
      }
    }
  }

  _sampleTimeKeyframes(hour) {
    const h = ((hour % 24) + 24) % 24;
    let k0 = TIME_KEYFRAMES[TIME_KEYFRAMES.length - 1];
    let k1 = TIME_KEYFRAMES[0];
    let h0 = k0.hour - 24;
    let h1 = k1.hour;

    for (let i = 0; i < TIME_KEYFRAMES.length - 1; i++) {
      if (h >= TIME_KEYFRAMES[i].hour && h <= TIME_KEYFRAMES[i + 1].hour) {
        k0 = TIME_KEYFRAMES[i];
        k1 = TIME_KEYFRAMES[i + 1];
        h0 = k0.hour;
        h1 = k1.hour;
        break;
      }
    }
    if (h > TIME_KEYFRAMES[TIME_KEYFRAMES.length - 1].hour) {
      k0 = TIME_KEYFRAMES[TIME_KEYFRAMES.length - 1];
      k1 = TIME_KEYFRAMES[0];
      h0 = k0.hour;
      h1 = k1.hour + 24;
    }

    const span = Math.max(0.001, h1 - h0);
    const rawT = clamp((h - h0) / span, 0, 1);
    const t = rawT * rawT * (3 - 2 * rawT);

    this._zenithCol.copy(this._tmpColorA.set(k0.zenith)).lerp(this._tmpColorB.set(k1.zenith), t);
    this._midCol.copy(this._tmpColorA.set(k0.mid)).lerp(this._tmpColorB.set(k1.mid), t);
    this._horizonCol.copy(this._tmpColorA.set(k0.horizon)).lerp(this._tmpColorB.set(k1.horizon), t);
    this._sunGlowCol.copy(this._tmpColorA.set(k0.sunGlow)).lerp(this._tmpColorB.set(k1.sunGlow), t);
    this._oceanCol.copy(this._tmpColorA.set(k0.oceanBounce)).lerp(this._tmpColorB.set(k1.oceanBounce), t);
    this._fogCol.copy(this._tmpColorA.set(k0.fog)).lerp(this._tmpColorB.set(k1.fog), t);
    this._sunCol.copy(this._tmpColorA.set(k0.sunColor)).lerp(this._tmpColorB.set(k1.sunColor), t);
    this._hemiSkyCol.copy(this._tmpColorA.set(k0.hemiSky)).lerp(this._tmpColorB.set(k1.hemiSky), t);
    this._hemiGroundCol.copy(this._tmpColorA.set(k0.hemiGround)).lerp(this._tmpColorB.set(k1.hemiGround), t);
    this._rimCol.copy(this._tmpColorA.set(k0.rimColor)).lerp(this._tmpColorB.set(k1.rimColor), t);
    this._rayCol.copy(this._tmpColorA.set(k0.rayColor)).lerp(this._tmpColorB.set(k1.rayColor), t);

    return {
      fogDensity: lerp(k0.fogDensity, k1.fogDensity, t),
      sunIntensity: lerp(k0.sunIntensity, k1.sunIntensity, t),
      hemiIntensity: lerp(k0.hemiIntensity, k1.hemiIntensity, t),
      rimIntensity: lerp(k0.rimIntensity, k1.rimIntensity, t),
      exposure: lerp(k0.exposure, k1.exposure, t),
      envIntensity: lerp(k0.envIntensity, k1.envIntensity, t),
      nightFactor: lerp(k0.nightFactor, k1.nightFactor, t),
    };
  }

  _updateCelestialArcs() {
    const dayAngle = ((this.hour - 6.0) / 24.0) * Math.PI * 2.0;
    const sunElev = Math.sin(dayAngle);
    const sunHoriz = Math.cos(dayAngle);

    const azimuth = -Math.PI * 0.23;
    const cosAz = Math.cos(azimuth);
    const sinAz = Math.sin(azimuth);

    const sx = sunHoriz * cosAz;
    const sz = sunHoriz * sinAz;
    const sy = sunElev * 0.92;
    this._sunDir.set(sx, sy, sz).normalize();
    this._moonDir.set(-sx * 0.92, -sy + 0.18, -sz * 0.95 + 0.24).normalize();

    const sunKeyWeight = cosineStep(-0.08, 0.14, this._sunDir.y);

    this._sunKeyTmp.copy(this._sunDir);
    this._sunKeyTmp.y = Math.max(this._sunKeyTmp.y, 0.24);
    this._sunKeyTmp.normalize();

    this._moonKeyTmp.copy(this._moonDir);
    this._moonKeyTmp.y = Math.max(this._moonKeyTmp.y, 0.28);
    this._moonKeyTmp.normalize();

    this._keyDir.copy(this._moonKeyTmp).lerp(this._sunKeyTmp, sunKeyWeight);
    const crossBlend = Math.sin(sunKeyWeight * Math.PI);
    this._keyDir.y += crossBlend * 0.38;
    this._keyDir.normalize();

    this._twilightShadowDim = 1.0 - crossBlend * 0.42;
  }

  _updateWeatherMix(dt) {
    const target = WEATHER_PRESETS[this.targetWeather];
    const rate = dt > 0 ? 1 - Math.exp(-dt * 0.45) : 1;

    this.weatherMix.cloudCoverage = lerp(this.weatherMix.cloudCoverage, target.cloudCoverage, rate);
    this.weatherMix.fogMult = lerp(this.weatherMix.fogMult, target.fogMult, rate);
    this.weatherMix.rainIntensity = lerp(this.weatherMix.rainIntensity, target.rainIntensity, rate);
    this.weatherMix.windStrength = lerp(this.weatherMix.windStrength, target.windStrength, rate);
    this.weatherMix.godRayMult = lerp(this.weatherMix.godRayMult, target.godRayMult, rate);
    this.weatherMix.sunIntensityMult = lerp(
      this.weatherMix.sunIntensityMult,
      target.sunIntensityMult,
      rate
    );
    this.weatherMix.stormFactor = lerp(this.weatherMix.stormFactor, target.stormFactor, rate);
    this.weatherMix.tireGrip = lerp(this.weatherMix.tireGrip, target.tireGrip, rate);

    const rain = this.weatherMix.rainIntensity;
    if (rain > 0.12) {
      const soakRate = (0.14 + rain * 0.35) * dt;
      this.wetness = clamp(this.wetness + soakRate, 0, Math.max(this.wetness, target.targetWetness));
    } else {
      const sunDryBoost = (1.0 - this.nightFactor) * 0.025;
      const dryRate = (0.014 + sunDryBoost) * dt;
      if (this.wetness > target.targetWetness) {
        this.wetness = Math.max(target.targetWetness, this.wetness - dryRate);
      } else {
        this.wetness = lerp(this.wetness, target.targetWetness, rate * 0.5);
      }
    }

    this.sharedUniforms.uWetness.value = this.wetness;
    this.sharedUniforms.uRainIntensity.value = rain;

    const isRainingNow = rain > 0.14;
    if (this._lastBroadcastRaining !== isRainingNow || this._lastBroadcastWeather !== this.targetWeather) {
      this._lastBroadcastRaining = isRainingNow;
      this._lastBroadcastWeather = this.targetWeather;
      if (typeof window !== 'undefined') {
        window.__isRaining = isRainingNow;
        window.dispatchEvent(
          new CustomEvent('vice:weather-change', {
            detail: { weather: this.targetWeather, raining: isRainingNow, rainIntensity: rain },
          })
        );
      }
    }
  }

  _spawnLightningBolt(focusPos) {
    const angle = Math.random() * Math.PI * 2;
    const dist = 140 + Math.random() * 190;
    const startX = focusPos.x + Math.cos(angle) * dist;
    const startZ = focusPos.z + Math.sin(angle) * dist;
    const startY = Math.max(focusPos.y, 0);

    const activeIdx = Math.floor(Math.random() * this._boltPool.length);
    for (let i = 0; i < this._boltPool.length; i++) {
      this._boltPool[i].visible = i === activeIdx;
    }
    const chosen = this._boltPool[activeIdx];
    if (chosen) {
      chosen.position.set(startX, startY, startZ);
      chosen.rotation.y = Math.random() * Math.PI * 2;
    }
    this._lightningGroup.visible = true;

    this._boltTimer = 0.22;
    this._lightningFlash = 1.0;

    const distNorm = clamp((dist - 140) / 190, 0, 1);
    const am = this.audioManager || (typeof window !== 'undefined' ? window.__audioManager : null);
    this._tmpThunderPos.set(startX, startY + 60, startZ);
    am?.playThunder?.(distNorm, this._tmpThunderPos);
  }

  _updateLightning(dt, focusPos) {
    const storm = this.weatherMix.stormFactor;
    if (storm > 0.62) {
      this._lightningTimer -= dt;
      if (this._lightningTimer <= 0) {
        this._spawnLightningBolt(focusPos);
        this._lightningTimer = 3.2 + Math.random() * 6.5;
      }
    }

    if (this._lightningFlash > 0) {
      this._lightningFlash = Math.max(0, this._lightningFlash - dt * 4.2);
    }
    if (this._boltTimer > 0) {
      this._boltTimer -= dt;
      const flicker = 0.55 + Math.random() * 0.45;
      this._boltMat.opacity = clamp(this._boltTimer / 0.22, 0, 1) * flicker;
      if (this._boltTimer <= 0) {
        this._boltMat.opacity = 0;
        this._lightningGroup.visible = false;
      }
    } else {
      this._boltMat.opacity = 0;
      this._lightningGroup.visible = false;
    }
  }

  _sampleGroundY(x, z, fallbackY = 0) {
    const sampler =
      this.groundSampler ||
      (typeof window !== 'undefined' ? window.__worldGroundSampler : null);
    if (typeof sampler === 'function') {
      return sampler(x, z, fallbackY);
    }
    return 0;
  }

  _sampleSplashSurfaceY(x, z, fallbackY = 0) {
    const ocean = typeof window !== 'undefined' ? window.__oceanSystem : null;
    if (ocean?.getWaterInfoAt) {
      const info = ocean.getWaterInfoAt(x, z, Math.max(0.5, fallbackY));
      if (info?.inWater) {
        return info.surfaceY + 0.03;
      }
    } else if (z >= -1150 && z <= -530) {
      const riverCenterX = -725 + Math.sin(z * 0.012) * 26;
      if (Math.abs(x - riverCenterX) < 25) {
        return -0.45 + 0.03;
      }
    }
    const gy = this._sampleGroundY(x, z, fallbackY);
    return Math.max(-2.5, gy) + 0.04;
  }

  _gatherNearbyOccluders(focusPos) {
    this._nearbyBoxes.length = 0;
    this._nearbyAwnings.length = 0;
    this._nearbyUmbrellas.length = 0;
    this._nearbyVehicles.length = 0;

    const fx = focusPos.x;
    const fz = focusPos.z;
    const rPad = 56;
    const rPadSq = rPad * rPad;

    const collectBoxList = (list, targetSubList = null) => {
      for (let i = 0; i < list.length; i++) {
        const b = list[i];
        if (
          fx >= b.minX - rPad &&
          fx <= b.maxX + rPad &&
          fz >= b.minZ - rPad &&
          fz <= b.maxZ + rPad
        ) {
          this._nearbyBoxes.push(b);
          if (targetSubList) targetSubList.push(b);
        }
      }
    };

    collectBoxList(this._interiorBoxes);
    collectBoxList(this._awningBoxes, this._nearbyAwnings);
    collectBoxList(this._roofBoxes);

    for (let i = 0; i < this._umbrellas.length; i++) {
      const u = this._umbrellas[i];
      const src = u.ref;
      const ux = src ? (src.x ?? src.position?.x ?? src.center?.x ?? u.x) : u.x;
      const rawUy = src ? (src.y ?? src.position?.y ?? src.center?.y) : u.y;
      const uy = Number.isFinite(rawUy) ? rawUy : u.y;
      const uz = src ? (src.z ?? src.position?.z ?? src.center?.z ?? u.z) : u.z;
      const dx = ux - fx;
      const dz = uz - fz;
      if (dx * dx + dz * dz < rPadSq) {
        this._nearbyUmbrellas.push({ x: ux, y: uy, z: uz, radius: u.radius });
      }
    }

    const pushVehicleEntry = (v) => {
      if (!v) return;
      let vx;
      let vy;
      let vz;
      let yaw;
      let isGetterStyle = false;

      if (typeof v.getPosition === 'function') {
        isGetterStyle = true;
        v.getPosition(this._tmpVehiclePos);
        vx = this._tmpVehiclePos.x;
        vy = this._tmpVehiclePos.y;
        vz = this._tmpVehiclePos.z;
        yaw = typeof v.getYaw === 'function' ? v.getYaw() : (v.yaw ?? v.rotation?.y ?? 0);
      } else {
        const p = v.root?.position || v.mesh?.position || v.position || v;
        if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.z)) return;
        vx = p.x;
        vy = Number.isFinite(p.y) ? p.y : 0;
        vz = p.z;
        yaw =
          typeof v.getYaw === 'function'
            ? v.getYaw()
            : (v.yaw ?? v.root?.rotation?.y ?? v.mesh?.rotation?.y ?? v.rotation?.y ?? 0);
      }

      const dx = vx - fx;
      const dz = vz - fz;
      if (dx * dx + dz * dz < rPadSq) {
        const halfW = v.halfW ?? (isGetterStyle ? 1.08 : 1.05);
        const halfL = v.halfL ?? (isGetterStyle ? 2.35 : 2.25);
        const defaultRoofH = isGetterStyle ? 1.32 : 1.42;
        const roofY = Number.isFinite(v.roofY) ? v.roofY : vy + defaultRoofH;
        this._nearbyVehicles.push({
          x: vx,
          y: vy,
          z: vz,
          yaw: Number.isFinite(yaw) ? yaw : 0,
          halfW,
          halfL,
          roofY,
        });
      }
    };

    for (let i = 0; i < this._vehicleSources.length; i++) {
      const src = this._vehicleSources[i];
      const resolved = typeof src === 'function' ? src() : src;
      if (!resolved) continue;
      if (Array.isArray(resolved)) {
        for (let j = 0; j < resolved.length; j++) {
          pushVehicleEntry(resolved[j]);
        }
      } else if (Array.isArray(resolved.vehicles)) {
        for (let j = 0; j < resolved.vehicles.length; j++) {
          pushVehicleEntry(resolved.vehicles[j]);
        }
      } else {
        pushVehicleEntry(resolved);
      }
    }
  }

  _checkRainSurfaceHit(wx, wy, wz) {
    for (let i = 0; i < this._nearbyBoxes.length; i++) {
      const b = this._nearbyBoxes[i];
      if (wx >= b.minX && wx <= b.maxX && wz >= b.minZ && wz <= b.maxZ && wy <= b.maxY) {
        return { hitY: b.maxY, kind: b.kind || 'roof' };
      }
    }
    for (let i = 0; i < this._nearbyUmbrellas.length; i++) {
      const u = this._nearbyUmbrellas[i];
      const dx = wx - u.x;
      const dz = wz - u.z;
      const r2 = dx * dx + dz * dz;
      if (r2 <= u.radius * u.radius && wy <= u.y + 0.16) {
        const slopeY = u.y + 0.14 - (Math.sqrt(r2) / u.radius) * 0.28;
        return { hitY: slopeY, kind: 'umbrella', rx: dx / u.radius, rz: dz / u.radius };
      }
    }
    for (let i = 0; i < this._nearbyVehicles.length; i++) {
      const v = this._nearbyVehicles[i];
      const dx = wx - v.x;
      const dz = wz - v.z;
      if (Math.abs(dx) < 2.8 && Math.abs(dz) < 2.8 && wy <= v.roofY) {
        const c = Math.cos(-v.yaw);
        const s = Math.sin(-v.yaw);
        const lx = dx * c - dz * s;
        const lz = dx * s + dz * c;
        if (Math.abs(lx) <= v.halfW && Math.abs(lz) <= v.halfL) {
          return {
            hitY: v.roofY,
            kind: 'vehicle',
            rx: Math.sign(lx) * 0.35,
            rz: Math.sign(lz) * 0.2,
          };
        }
      }
    }
    return null;
  }

  _updateBouncePools(dt, camera) {
    const camYaw = camera ? camera.rotation.y : 0;

    let dropDirty = false;
    for (let i = 0; i < this._bounceDropMaxCount; i++) {
      const d = this._bounceDroplets[i];
      if (!d || !d.active) continue;
      dropDirty = true;
      d.life += dt;
      if (d.life >= d.maxLife) {
        d.active = false;
        this._dummy.position.set(0, -100, 0);
        this._dummy.scale.set(0, 0, 0);
      } else {
        d.vel.y -= 13.5 * dt;
        d.pos.addScaledVector(d.vel, dt);
        const s = d.scale * (1.0 - d.life / d.maxLife);
        this._dummy.position.copy(d.pos);
        this._dummy.rotation.set(0, 0, 0);
        this._dummy.scale.setScalar(Math.max(0.001, s));
      }
      this._dummy.updateMatrix();
      this._bounceDropMesh.setMatrixAt(i, this._dummy.matrix);
    }
    if (dropDirty) this._bounceDropMesh.instanceMatrix.needsUpdate = true;

    let mistDirty = false;
    for (let i = 0; i < this._bounceMistMaxCount; i++) {
      const m = this._bounceMist[i];
      if (!m || !m.active) continue;
      mistDirty = true;
      m.life += dt;
      if (m.life >= m.maxLife) {
        m.active = false;
        this._dummy.position.set(0, -100, 0);
        this._dummy.scale.set(0, 0, 0);
      } else {
        const t = m.life / m.maxLife;
        m.pos.addScaledVector(m.vel, dt);
        m.vel.multiplyScalar(0.94);
        const s = m.scale * (0.45 + t * 1.15) * (1.0 - t * 0.85);
        this._dummy.position.copy(m.pos);
        this._dummy.rotation.set(0, camYaw, 0);
        this._dummy.scale.setScalar(Math.max(0.001, s));
      }
      this._dummy.updateMatrix();
      this._bounceMistMesh.setMatrixAt(i, this._dummy.matrix);
    }
    if (mistDirty) this._bounceMistMesh.instanceMatrix.needsUpdate = true;

    let ringDirty = false;
    for (let i = 0; i < this._bounceRingMaxCount; i++) {
      const r = this._bounceRings[i];
      if (!r || !r.active) continue;
      ringDirty = true;
      r.life += dt;
      if (r.life >= r.maxLife) {
        r.active = false;
        this._dummy.position.set(0, -100, 0);
        this._dummy.scale.set(0, 0, 0);
      } else {
        const t = r.life / r.maxLife;
        const sc = 0.4 + t * r.maxScale;
        this._dummy.position.set(r.x, r.y, r.z);
        this._dummy.rotation.set(0, 0, 0);
        this._dummy.scale.set(sc, Math.max(0.05, 1.0 - t), sc);
      }
      this._dummy.updateMatrix();
      this._bounceRingMesh.setMatrixAt(i, this._dummy.matrix);
    }
    if (ringDirty) this._bounceRingMesh.instanceMatrix.needsUpdate = true;
  }

  _updatePrecipitation(dt, elapsed, focusPos, camera) {
    const rain = this.weatherMix.rainIntensity;
    const wind = this.weatherMix.windStrength;
    const baseFocusY = Math.max(-2, focusPos.y || 0);
    const camYaw = camera
      ? Math.atan2(camera.position.x - focusPos.x, camera.position.z - focusPos.z)
      : 0;

    this._gatherNearbyOccluders(focusPos);
    this._isPlayerIndoor = this.isPointIndoor(focusPos);

    // 1. Pooled ambient/desert wind dust (strictly occluded indoors)
    const dustFactor = this._isPlayerIndoor
      ? 0
      : clamp((1.0 - rain * 0.85) * (0.45 + wind * 0.55), 0.0, 1.0);
    const activeDust = Math.min(MAX_DUST_CAPACITY, Math.floor(this._dustMaxCount * dustFactor));
    this._dustMesh.count = activeDust;
    if (activeDust > 0) {
      const inDesert = focusPos.z > 280;
      this._tmpColorA.set(inDesert ? '#e09e6c' : '#e6d8c3');
      this._dustMesh.material.opacity = (inDesert ? 0.24 : 0.11) * dustFactor;

      const dSpan = 80;
      const dHalf = dSpan * 0.5;
      for (let i = 0; i < activeDust; i++) {
        const d = this._dustParticles[i];
        d.x += d.vx * (0.6 + wind) * dt;
        d.z += d.vz * (0.6 + wind) * dt;
        let wrapped = false;
        if (d.x > dHalf) { d.x -= dSpan; wrapped = true; }
        if (d.x < -dHalf) { d.x += dSpan; wrapped = true; }
        if (d.z > dHalf) { d.z -= dSpan; wrapped = true; }
        if (d.z < -dHalf) { d.z += dSpan; wrapped = true; }

        if (wrapped || d.groundY === undefined) {
          d.groundY = this._sampleGroundY(focusPos.x + d.x, focusPos.z + d.z, baseFocusY);
        }

        const wx = focusPos.x + d.x;
        const wz = focusPos.z + d.z;
        const hoverY =
          Math.max(-0.2, d.groundY) + d.yOffset + Math.sin(elapsed * 1.6 + d.phase) * 0.35;
        if (this._isPointInAnyInterior(wx, hoverY, wz)) {
          this._dummy.position.set(0, -100, 0);
          this._dummy.scale.set(0, 0, 0);
        } else {
          this._dummy.position.set(wx, hoverY, wz);
          this._dummy.rotation.set(0, camYaw, 0);
          this._dummy.scale.setScalar(d.scale);
        }
        this._dummy.updateMatrix();
        this._dustMesh.setMatrixAt(i, this._dummy.matrix);
        this._dustMesh.setColorAt(i, this._tmpColorA);
      }
      this._dustMesh.instanceMatrix.needsUpdate = true;
      if (this._dustMesh.instanceColor) this._dustMesh.instanceColor.needsUpdate = true;
    }

    this._updateBouncePools(dt, camera);

    // 2. Rain streaks, strict interior/roof occlusion, and umbrella/awning/car-roof bounces
    if (rain <= 0.02) {
      this._rainMesh.count = 0;
      this._splashMesh.count = 0;
      return;
    }

    const indoorScale = this._isPlayerIndoor ? 0.0 : 1.0;
    const activeRain = Math.min(
      MAX_RAIN_CAPACITY,
      Math.floor(this._rainMaxCount * clamp(rain, 0, 1) * indoorScale)
    );
    const activeSplashes = Math.min(
      MAX_SPLASH_CAPACITY,
      Math.floor(this._splashMaxCount * clamp(rain, 0, 1) * indoorScale)
    );
    this._rainMesh.count = activeRain;
    this._splashMesh.count = activeSplashes;

    const windX = -5.5 * wind;
    const windZ = -3.2 * wind;
    const tiltZ = -0.16 * wind;

    this._rainMesh.material.color
      .copy(this._rainDayColor)
      .lerp(this._rainNightColor, this.nightFactor);
    this._rainMesh.material.opacity = lerp(0.28 + rain * 0.24, 0.18 + rain * 0.28, this.nightFactor);

    this._splashMesh.material.color
      .copy(this._splashDayColor)
      .lerp(this._splashNightColor, this.nightFactor);
    this._splashMesh.material.opacity = 0.22 + rain * 0.26;

    const boxSpan = 86;
    const halfSpan = boxSpan * 0.5;
    const maxY = 34;

    for (let i = 0; i < activeRain; i++) {
      const p = this._rainParticles[i];
      p.y -= p.speed * dt;
      p.x += windX * dt;
      p.z += windZ * dt;

      const wx = focusPos.x + p.x;
      const wy = baseFocusY + p.y;
      const wz = focusPos.z + p.z;

      const hit = this._checkRainSurfaceHit(wx, wy, wz);
      let hidden = false;
      if (hit) {
        if (
          (hit.kind === 'umbrella' || hit.kind === 'awning' || hit.kind === 'vehicle') &&
          wy >= hit.hitY - 1.6
        ) {
          this._spawnBounceSplash(wx, hit.hitY, wz, hit.rx || 0, hit.rz || 0, Math.random() < 0.42);
        }
        p.y = maxY + Math.random() * 6;
        p.x = (Math.random() - 0.5) * boxSpan;
        p.z = (Math.random() - 0.5) * boxSpan;
        hidden = true;
      } else if (p.y < -6) {
        p.y += maxY + 6;
        p.x = (Math.random() - 0.5) * boxSpan;
        p.z = (Math.random() - 0.5) * boxSpan;
      }

      if (p.x < -halfSpan) p.x += boxSpan;
      if (p.x > halfSpan) p.x -= boxSpan;
      if (p.z < -halfSpan) p.z += boxSpan;
      if (p.z > halfSpan) p.z -= boxSpan;

      if (hidden || this._isPointInAnyInterior(focusPos.x + p.x, baseFocusY + p.y, focusPos.z + p.z)) {
        this._dummy.position.set(0, -100, 0);
        this._dummy.scale.set(0, 0, 0);
      } else {
        this._dummy.position.set(focusPos.x + p.x, baseFocusY + p.y, focusPos.z + p.z);
        this._dummy.rotation.set(0, camYaw, tiltZ);
        this._dummy.scale.set(1, p.scaleY, 1);
      }
      this._dummy.updateMatrix();
      this._rainMesh.setMatrixAt(i, this._dummy.matrix);
    }
    if (activeRain > 0) this._rainMesh.instanceMatrix.needsUpdate = true;

    // Continuous micro bounce droplets & mist rings on nearby umbrellas, storefront awnings & vehicle roofs
    if (!this._isPlayerIndoor && rain > 0.1) {
      this._surfaceBounceAccum += dt * rain * 28;
      const hasVeh = this._nearbyVehicles.length > 0;
      const hasUmb = this._nearbyUmbrellas.length > 0;
      const hasAwn = this._nearbyAwnings.length > 0;

      while (this._surfaceBounceAccum >= 1) {
        this._surfaceBounceAccum -= 1;
        if (!hasVeh && !hasUmb && !hasAwn) break;

        const roll = Math.random();
        if (hasVeh && (roll < 0.44 || (!hasUmb && !hasAwn))) {
          const v = this._nearbyVehicles[Math.floor(Math.random() * this._nearbyVehicles.length)];
          const lx = (Math.random() - 0.5) * 2 * v.halfW * 0.85;
          const lz = (Math.random() - 0.5) * 2 * v.halfL * 0.85;
          const c = Math.cos(v.yaw);
          const s = Math.sin(v.yaw);
          this._spawnBounceSplash(
            v.x + lx * c - lz * s,
            v.roofY,
            v.z + lx * s + lz * c,
            Math.sign(lx) * 0.3,
            Math.sign(lz) * 0.2,
            true
          );
        } else if (hasUmb && (roll < 0.78 || !hasAwn)) {
          const u = this._nearbyUmbrellas[Math.floor(Math.random() * this._nearbyUmbrellas.length)];
          const ang = Math.random() * Math.PI * 2;
          const r = Math.random() * u.radius * 0.85;
          const ux = u.x + Math.cos(ang) * r;
          const uz = u.z + Math.sin(ang) * r;
          const uy = u.y + 0.14 - (r / u.radius) * 0.28;
          this._spawnBounceSplash(ux, uy, uz, Math.cos(ang) * 0.5, Math.sin(ang) * 0.5, true);
        } else if (hasAwn) {
          const b = this._nearbyAwnings[Math.floor(Math.random() * this._nearbyAwnings.length)];
          const ax = lerp(b.minX, b.maxX, Math.random());
          const az = lerp(b.minZ, b.maxZ, Math.random());
          this._spawnBounceSplash(ax, b.maxY, az, 0.25, 0, true);
        }
      }
    }

    for (let i = 0; i < activeSplashes; i++) {
      const s = this._splashParticles[i];
      s.age += dt;
      if (s.age >= s.life) {
        s.age = 0;
        s.x = (Math.random() - 0.5) * 72;
        s.z = (Math.random() - 0.5) * 72;
        const wx = focusPos.x + s.x;
        const wz = focusPos.z + s.z;
        const hit = this._checkRainSurfaceHit(wx, baseFocusY + 0.2, wz);
        if (hit) {
          s.y = hit.kind === 'interior' ? -999 : hit.hitY + 0.03;
        } else {
          s.y = this._sampleSplashSurfaceY(wx, wz, baseFocusY);
        }
      }
      const normAge = clamp(s.age / s.life, 0, 1);
      const scale = s.y < -50 ? 0 : (0.3 + normAge * 1.45) * s.maxScale;
      this._dummy.position.set(focusPos.x + s.x, s.y, focusPos.z + s.z);
      this._dummy.rotation.set(0, 0, 0);
      this._dummy.scale.set(scale, 1, scale);
      this._dummy.updateMatrix();
      this._splashMesh.setMatrixAt(i, this._dummy.matrix);
    }
    if (activeSplashes > 0) this._splashMesh.instanceMatrix.needsUpdate = true;
  }

  _updateDynamicSceneLights(elapsed) {
    const duskRamp = smoothstep(17.6, 19.1, this.hour);
    const dawnOff = 1.0 - smoothstep(5.8, 7.1, this.hour);
    const timeDarkness = Math.max(duskRamp, dawnOff);
    const stormDarkness = clamp(this.weatherMix.stormFactor * 0.72, 0, 0.72);
    const active = clamp(Math.max(timeDarkness, stormDarkness), 0, 1);
    this.lightsActiveFactor = active;

    // Lamps turn completely OFF (0%) during daytime / noon
    const lampRamp = active > 0.01 ? smoothstep(0.01, 0.22, active) : 0.0;
    for (let i = 0; i < this._streetLamps.length; i++) {
      const lamp = this._streetLamps[i];
      if (lamp.light) {
        lamp.light.intensity = lamp.baseIntensity * lampRamp;
        lamp.light.visible = lampRamp > 0.001;
      }
      if (lamp.bulbMaterial && typeof lamp.bulbMaterial.emissiveIntensity === 'number') {
        lamp.bulbMaterial.emissiveIntensity = lamp.baseEmissive * lampRamp;
      }
    }

    for (let i = 0; i < this._windowMaterials.length; i++) {
      const w = this._windowMaterials[i];
      if (typeof w.material.emissiveIntensity === 'number') {
        w.material.emissiveIntensity = lerp(w.dayEmissive, w.nightEmissive, active);
      }
    }

    for (let i = 0; i < this._neonMaterials.length; i++) {
      const n = this._neonMaterials[i];
      const pulse = 0.9 + 0.1 * Math.sin(elapsed * n.pulseSpeed + n.phase);
      if (typeof n.material.emissiveIntensity === 'number') {
        n.material.emissiveIntensity = lerp(n.dayEmissive, n.nightEmissive, active) * pulse;
      }
    }

    for (let i = 0; i < this._vehicleLights.length; i++) {
      const v = this._vehicleLights[i];
      const isBraking = typeof v.brakingFn === 'function' ? v.brakingFn() : false;
      const headOn = active > 0.25;

      for (const hl of v.headlights) {
        hl.intensity = headOn ? v.baseHeadlightIntensity * smoothstep(0.2, 0.7, active) : 0;
        hl.visible = headOn;
      }
      for (const hm of v.headlightMeshes) {
        if (hm.material) {
          hm.material.emissiveIntensity = headOn ? 2.6 * active : 0.0;
        }
      }
      for (const bm of v.brakelights) {
        if (bm.material) {
          const tailGlow = active * 1.1;
          bm.material.emissiveIntensity = isBraking ? 3.2 : tailGlow;
        }
      }
    }
  }

  update(dt, elapsed, focusPos = new THREE.Vector3(), camera = null) {
    const safeFocus = focusPos && Number.isFinite(focusPos.x) ? focusPos : new THREE.Vector3();

    if (!this.paused && dt > 0) {
      this.hour = (this.hour + dt * this.timeScale) % 24;
    }

    this.sharedUniforms.uTime.value = elapsed;

    const timeState = this._sampleTimeKeyframes(this.hour);
    this.nightFactor = timeState.nightFactor;

    this._updateCelestialArcs();
    this._updateWeatherMix(dt);
    this._updateLightning(dt, safeFocus);
    this._updatePrecipitation(dt, elapsed, safeFocus, camera);
    this._updateDynamicSceneLights(elapsed);

    const am = this.audioManager || (typeof window !== 'undefined' ? window.__audioManager : null);
    if (am?.updateAmbience) {
      const distToOcean = Math.max(0, 68 - safeFocus.x);
      const oceanProximity = clamp(1.0 - distToOcean / 190, 0.08, 1.0);
      am.updateAmbience({
        rainIntensity: this.weatherMix.rainIntensity,
        windStrength: this.weatherMix.windStrength,
        oceanProximity,
        indoorOcclusion: this._isPlayerIndoor ? 1.0 : 0.0,
        elapsed,
      });
    }

    const storm = this.weatherMix.stormFactor;
    const overcastTone = this._tmpColorA.set('#2b3340');
    const fogStormTone = this._tmpColorB.set('#313a47');
    const lightningAdd = this._lightningFlash * 0.95;

    this._zenithCol.lerp(overcastTone, storm * 0.75);
    this._midCol.lerp(overcastTone, storm * 0.7);
    this._horizonCol.lerp(fogStormTone, storm * 0.75);
    this._fogCol.lerp(fogStormTone, storm * 0.78);

    if (lightningAdd > 0.01) {
      this._zenithCol.offsetHSL(0, -0.08 * lightningAdd, Math.min(0.42, lightningAdd * 0.34));
      this._midCol.offsetHSL(0, -0.08 * lightningAdd, Math.min(0.38, lightningAdd * 0.3));
      this._fogCol.offsetHSL(0, -0.06 * lightningAdd, Math.min(0.24, lightningAdd * 0.18));
    }

    if (this.atmosphere && typeof this.atmosphere.applyEnvironmentState === 'function') {
      this.atmosphere.applyEnvironmentState({
        sunDir: this._sunDir,
        moonDir: this._moonDir,
        keyDir: this._keyDir,
        zenithColor: this._zenithCol,
        midColor: this._midCol,
        horizonColor: this._horizonCol,
        sunGlowColor: this._sunGlowCol,
        oceanBounceColor: this._oceanCol,
        fogColor: this._fogCol,
        fogDensity: timeState.fogDensity * this.weatherMix.fogMult,
        sunColor: this._sunCol,
        sunIntensity:
          timeState.sunIntensity * this.weatherMix.sunIntensityMult * this._twilightShadowDim +
          lightningAdd * 2.2,
        hemiSkyColor: this._hemiSkyCol,
        hemiGroundColor: this._hemiGroundCol,
        hemiIntensity:
          timeState.hemiIntensity * lerp(1.0, 0.72, storm) + lightningAdd * 0.85,
        rimColor: this._rimCol,
        rimIntensity: timeState.rimIntensity,
        exposure: timeState.exposure,
        envIntensity: timeState.envIntensity * lerp(1.0, 0.7, storm),
        rayColor: this._rayCol,
        godRayMult: this.weatherMix.godRayMult,
        cloudCoverage: this.weatherMix.cloudCoverage,
        stormFactor: storm,
        nightFactor: this.nightFactor,
        lightningFlash: this._lightningFlash,
        windSpeed: this.weatherMix.windStrength,
      });
    }
  }

  dispose() {
    if (this._onKeyDown) {
      window.removeEventListener('keydown', this._onKeyDown);
    }

    for (const mesh of [
      this._rainMesh,
      this._splashMesh,
      this._dustMesh,
      this._bounceDropMesh,
      this._bounceMistMesh,
      this._bounceRingMesh,
    ]) {
      if (mesh) {
        mesh.dispose?.();
        mesh.geometry.dispose();
        mesh.material.dispose();
        this.scene.remove(mesh);
      }
    }

    for (const bg of this._boltPool) {
      bg.traverse((m) => {
        if (m.geometry) m.geometry.dispose();
      });
    }
    this._boltPool.length = 0;
    for (const key of ['__weatherTime', '__weatherSharedUniforms', '__isRaining']) {
      if (window[key] === this || key === '__isRaining') delete window[key];
    }
    this._boltMat.dispose();
    this.scene.remove(this._lightningGroup);
  }
}
