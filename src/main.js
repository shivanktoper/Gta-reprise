import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { WORLD } from './world/WorldLayout.js';
import { InputManager } from './core/InputManager.js';
import { AtmospherePipeline } from './graphics/AtmospherePipeline.js';
import { CityBuilder } from './world/CityBuilder.js';
import { DistrictExpander } from './world/DistrictExpander.js';
import * as AutoRigLoader from './characters/AutoRigLoader.js';
import { PlayerController } from './characters/PlayerController.js';
import { CrowdManager } from './characters/CrowdManager.js';
import { EmoteController } from './characters/EmoteController.js';
import { VehiclePhysics } from './vehicles/VehiclePhysics.js';
import { TrafficManager } from './vehicles/TrafficManager.js';
import { disposeCarAssetCache } from './vehicles/CarAssetLoader.js';
import { WantedSystem } from './systems/WantedSystem.js';
import { OwnershipSystem } from './systems/OwnershipSystem.js';
import { DialogueSystem } from './ui/DialogueSystem.js';
import { CinematicCutsceneSystem } from './ui/CinematicCutsceneSystem.js';
import { MissionManager } from './systems/MissionManager.js';
import { PhoneSystem } from './ui/PhoneSystem.js';
import { enablePbrTextureHydration } from './world/ProceduralTextures.js';

const { loadCharacterRig, loadAnimationSet, applyAnimationSet } = AutoRigLoader;

// Stage 8-12 optional modules + asset cache disposers resolved cleanly across known directories
const OPTIONAL_MODULES = import.meta.glob(
  [
    './world/InteriorBuilder.js',
    './systems/InteriorBuilder.js',
    './world/WildlifeSystem.js',
    './systems/WildlifeSystem.js',
    './systems/NpcInteractionSystem.js',
    './characters/NpcInteractionSystem.js',
    './world/RegionManager.js',
    './systems/RegionManager.js',
    './systems/WeatherTimeSystem.js',
    './graphics/WeatherTimeSystem.js',
    './world/LiveBillboardSystem.js',
    './graphics/LiveBillboardSystem.js',
    './systems/LiveBillboardSystem.js',
    './graphics/VolumetricSkyShader.js',
    './systems/VolumetricSkyShader.js',
    './systems/OceanSwimmingSystem.js',
    './world/OceanSwimmingSystem.js',
    './systems/AircraftWatercraftSystem.js',
    './vehicles/AircraftWatercraftSystem.js',
    './vehicles/*.js',
    './characters/CompanionAI.js',
    './systems/CompanionAI.js',
    './systems/CombatSystem.js',
    './systems/AudioManager.js',
    './core/AudioManager.js',
    './systems/SaveSystem.js',
    './core/SaveSystem.js',
  ],
  { eager: true }
);

function resolveOptionalExport(exportName) {
  for (const [path, mod] of Object.entries(OPTIONAL_MODULES)) {
    if (path.endsWith(`/${exportName}.js`) && mod) {
      return mod[exportName] || mod.default || null;
    }
  }
  return null;
}

function resolveNamedFn(fnName) {
  for (const mod of Object.values(OPTIONAL_MODULES)) {
    if (mod && typeof mod[fnName] === 'function') {
      return mod[fnName];
    }
  }
  return null;
}

const InteriorBuilderCtor = resolveOptionalExport('InteriorBuilder');
const WildlifeSystemCtor = resolveOptionalExport('WildlifeSystem');
const NpcInteractionSystemCtor = resolveOptionalExport('NpcInteractionSystem');
const RegionManagerCtor = resolveOptionalExport('RegionManager');
const WeatherTimeSystemCtor = resolveOptionalExport('WeatherTimeSystem');
const LiveBillboardSystemCtor = resolveOptionalExport('LiveBillboardSystem');
const OceanSwimmingSystemCtor = resolveOptionalExport('OceanSwimmingSystem');
const AircraftWatercraftSystemCtor = resolveOptionalExport('AircraftWatercraftSystem');
const CompanionAICtor = resolveOptionalExport('CompanionAI');
const CombatSystemCtor = resolveOptionalExport('CombatSystem');
const ExternalAudioManagerCtor = resolveOptionalExport('AudioManager');
const ExternalSaveSystemCtor = resolveOptionalExport('SaveSystem');

const FIXED_STEP = 1 / 60;
const MAX_SUBSTEPS = 3;
const PHYSICS_SLEEP_RADIUS_SQ = 42 * 42;
const CHUNK_CULL_RADIUS_SQ = 230 * 230;
const OCEAN_DRIVE_SHADOW_EXTENT = 85;
const QUALITY_MAX_DPR = { high: 1.1, medium: 0.65, low: 0.5 };
const SETTINGS_STORAGE_KEY = 'ocean_drive_settings_v1';
const SAVE_SLOT_PREFIX = 'ocean_drive_save_v1_';

function withTimeout(promise, timeoutMs, fallback, label = 'startup task') {
  let timer = 0;
  return Promise.race([
    Promise.resolve(promise).catch((error) => {
      console.error(`[BOOT] ${label} failed; using fallback.`, error);
      return fallback;
    }),
    new Promise((resolve) => {
      timer = setTimeout(() => {
        console.error(`[BOOT] ${label} timed out after ${timeoutMs}ms; using fallback.`);
        resolve(fallback);
      }, timeoutMs);
    }),
  ]).finally(() => clearTimeout(timer));
}

const ROAD_NODES = [
  { id: 0, x: 0, z: -240 },
  { id: 1, x: 0, z: -148 },
  { id: 2, x: 0, z: 0 },
  { id: 3, x: 0, z: 132 },
  { id: 4, x: 0, z: 220 },
  { id: 5, x: -72, z: -148 },
  { id: 6, x: -72, z: 0 },
  { id: 7, x: -72, z: 132 },
  { id: 8, x: -154, z: -210 },
  { id: 9, x: -154, z: -148 },
  { id: 10, x: -154, z: 0 },
  { id: 11, x: -154, z: 132 },
  { id: 12, x: -154, z: 230 },
  { id: 13, x: -238, z: -148 },
  { id: 14, x: -238, z: 0 },
  { id: 15, x: -238, z: 132 },
  { id: 16, x: 42, z: -148 },
  { id: 17, x: 42, z: -195 },
  { id: 18, x: 42, z: -249 },
  { id: 19, x: -395, z: -345 },
  { id: 20, x: -490, z: -440 },
  { id: 21, x: -580, z: -530 },
  { id: 22, x: -410, z: -30 },
  { id: 23, x: -560, z: -80 },
  { id: 24, x: -680, z: -120 },
  { id: 25, x: -575, z: 40 },
  { id: 26, x: -420, z: 280 },
  { id: 27, x: -560, z: 540 },
];

const ROAD_EDGES = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [5, 6], [6, 7],
  [8, 9], [9, 10], [10, 11], [11, 12],
  [13, 14], [14, 15],
  [1, 5], [5, 9], [9, 13],
  [2, 6], [6, 10], [10, 14],
  [3, 7], [7, 11], [11, 15],
  [0, 18], [1, 16], [16, 17], [17, 18],
  [8, 19], [19, 20], [20, 21],
  [14, 22], [22, 23], [23, 24], [23, 25], [22, 25],
  [20, 23],
  [15, 26], [26, 27],
];

const ROAD_ADJ = (() => {
  const adj = ROAD_NODES.map(() => []);
  for (const [a, b] of ROAD_EDGES) {
    const na = ROAD_NODES[a];
    const nb = ROAD_NODES[b];
    const cost = Math.hypot(na.x - nb.x, na.z - nb.z);
    adj[a].push({ to: b, cost });
    adj[b].push({ to: a, cost });
  }
  return adj;
})();

const MAP_POIS = [
  { id: 'bank', glyph: '$', label: 'National Bank', x: -182, z: -28, color: '#68d391' },
  { id: 'diner', glyph: 'D', label: 'Ocean Diner', x: 22, z: 36, color: '#ffd86b' },
  { id: 'ammu', glyph: 'A', label: 'Ammu-Nation', x: -182, z: 28, color: '#ff5e6c' },
  { id: 'laundro', glyph: 'L', label: 'Laundromat', x: -74, z: 34, color: '#5ad1e8' },
  { id: 'safehouse', glyph: 'H', label: 'Safehouse', x: -72, z: -36, color: '#e288b4' },
  { id: 'dealer', glyph: 'V', label: 'Vice Motors', x: -122, z: -22, color: '#5ad1e8' },
  { id: 'helipad', glyph: 'P', label: 'Pier 2 Helipad', x: 94, z: -195, color: '#d4b26a' },
];

function nearestRoadNodeIndex(x, z) {
  let best = 0;
  let bestDist = Infinity;
  for (let i = 0; i < ROAD_NODES.length; i++) {
    const d = (ROAD_NODES[i].x - x) ** 2 + (ROAD_NODES[i].z - z) ** 2;
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  }
  return best;
}

function findRoadRoute(sx, sz, gx, gz) {
  const startId = nearestRoadNodeIndex(sx, sz);
  const goalId = nearestRoadNodeIndex(gx, gz);
  if (startId === goalId) {
    return [{ x: sx, z: sz }, { x: gx, z: gz }];
  }

  const open = new Set([startId]);
  const cameFrom = new Int16Array(ROAD_NODES.length).fill(-1);
  const gScore = new Float32Array(ROAD_NODES.length).fill(Infinity);
  const fScore = new Float32Array(ROAD_NODES.length).fill(Infinity);

  gScore[startId] = 0;
  fScore[startId] = Math.hypot(
    ROAD_NODES[goalId].x - ROAD_NODES[startId].x,
    ROAD_NODES[goalId].z - ROAD_NODES[startId].z
  );

  while (open.size > 0) {
    let current = -1;
    let bestF = Infinity;
    for (const id of open) {
      if (fScore[id] < bestF) {
        bestF = fScore[id];
        current = id;
      }
    }
    if (current === -1 || current === goalId) break;
    open.delete(current);

    for (const edge of ROAD_ADJ[current]) {
      const tentativeG = gScore[current] + edge.cost;
      if (tentativeG < gScore[edge.to]) {
        cameFrom[edge.to] = current;
        gScore[edge.to] = tentativeG;
        fScore[edge.to] =
          tentativeG +
          Math.hypot(
            ROAD_NODES[goalId].x - ROAD_NODES[edge.to].x,
            ROAD_NODES[goalId].z - ROAD_NODES[edge.to].z
          );
        open.add(edge.to);
      }
    }
  }

  const path = [];
  let cur = goalId;
  while (cur !== -1) {
    path.push({ x: ROAD_NODES[cur].x, z: ROAD_NODES[cur].z });
    if (cur === startId) break;
    cur = cameFrom[cur];
  }
  path.reverse();

  const out = [{ x: sx, z: sz }];
  for (const pt of path) out.push(pt);
  out.push({ x: gx, z: gz });
  return out;
}

class IntegratedAudioMixer {
  constructor() {
    this.volumes = {
      master: 0.85,
      sfx: 0.9,
      ambience: 0.72,
      radio: 0.65,
      voice: 0.9,
    };
    this.cameraSens = 1.0;
  }

  applySettings(volumes = {}) {
    const src = volumes?.volumes || volumes;
    if (src && typeof src === 'object') {
      for (const [k, v] of Object.entries(src)) {
        if (!(k in this.volumes)) continue;
        let n = Number(v);
        if (!Number.isFinite(n)) n = 0;
        if (n > 1) n = n / 100;
        this.volumes[k] = Math.max(0, Math.min(1, n));
      }
    }
    return { ...this.volumes };
  }

  apply({ volumes, phone, city, player, cameraSensitivity } = {}) {
    if (volumes) this.applySettings(volumes);
    const masterNorm = this.volumes.master;
    const radioNorm = this.volumes.radio * masterNorm;
    const ambNorm = this.volumes.ambience * masterNorm;
    const sfxNorm = this.volumes.sfx * masterNorm;

    phone?.setRadioVolume?.(radioNorm);
    city?.foley?.setMasterVolume?.(sfxNorm);
    city?.foley?.setAmbienceVolume?.(ambNorm);
    if (player && typeof cameraSensitivity === 'number') {
      this.cameraSens = cameraSensitivity;
      player.mouseSensitivity = 0.0022 * this.cameraSens;
    }
    window.__viceAudioVolumes = { ...this.volumes };
  }
}

class IntegratedSaveManager {
  _norm(slot) {
    if (slot === 0 || slot === '0') return 'slot1';
    if (slot === 1 || slot === '1') return 'slot2';
    if (slot === 2 || slot === '2') return 'slot3';
    return String(slot);
  }

  readSlot(slot) {
    try {
      const raw = localStorage.getItem(`${SAVE_SLOT_PREFIX}${this._norm(slot)}`);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  writeSlot(slot, payload) {
    try {
      localStorage.setItem(`${SAVE_SLOT_PREFIX}${this._norm(slot)}`, JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  deleteSlot(slot) {
    try {
      localStorage.removeItem(`${SAVE_SLOT_PREFIX}${this._norm(slot)}`);
    } catch {
      // Safe fallback
    }
  }
}

const canvas = document.getElementById('game-canvas');
const loadingOverlay = document.getElementById('loading-overlay');
const loadingStatus = document.getElementById('loading-status');
const loadingBar = document.getElementById('loading-bar');
const errorOverlay = document.getElementById('error-overlay');
const errorMessage = document.getElementById('error-message');
const retryBtn = document.getElementById('retry-btn');
const hud = document.getElementById('hud');
const hudMode = document.getElementById('hud-mode');
const charName = document.getElementById('char-name');
const companionName = document.getElementById('companion-name');
const charDot = document.getElementById('char-dot');
const hudCredits = document.getElementById('hud-credits');
const hudHealthFill = document.getElementById('hud-health-fill');
const hudArmorFill = document.getElementById('hud-armor-fill');
const hudStaminaFill = document.getElementById('hud-stamina-fill');
const fpsCounter = document.getElementById('fps-counter');
const qualitySelect = document.getElementById('quality-select');
const promptPill = document.getElementById('prompt-pill');
const promptKey = document.getElementById('prompt-key');
const promptText = document.getElementById('prompt-text');
const speedoCard = document.getElementById('speedo-card');
const speedVal = document.getElementById('speed-val');
const gearVal = document.getElementById('gear-val');
const lightsInd = document.getElementById('lights-ind');
const paintInd = document.getElementById('paint-ind');
const minimapCanvas = document.getElementById('minimap-canvas');
const mmCtx = minimapCanvas.getContext('2d');
const minimapCompass = document.getElementById('minimap-compass');
const gpsTurnPill = document.getElementById('gps-turn-pill');
const missionObjectiveDist = document.getElementById('mission-objective-dist');
const controlsHintPill = document.getElementById('controls-hint-pill');
const controlsSheet = document.getElementById('controls-sheet');
const sprintStaminaWrap = document.getElementById('sprint-stamina-wrap');
const sprintStaminaLine = document.getElementById('sprint-stamina-line');

const pauseOverlay = document.getElementById('pause-overlay');
const pauseSubtitle = document.getElementById('pause-subtitle');
const pauseWallet = document.getElementById('pause-wallet');
const pauseResumeBtn = document.getElementById('pause-resume-btn');
const pauseMapCanvas = document.getElementById('pause-map-canvas');
const pauseMapCtx = pauseMapCanvas?.getContext('2d') || null;
const pauseToast = document.getElementById('pause-toast');

function setLoading(pct, text) {
  loadingBar.style.width = `${Math.max(4, Math.min(100, pct))}%`;
  loadingStatus.textContent = text;
}

function showFatalError(msg) {
  loadingOverlay.classList.add('hidden');
  errorMessage.textContent = msg;
  errorOverlay.classList.remove('hidden');
}

function checkWebGL2() {
  const testCanvas = document.createElement('canvas');
  const gl = testCanvas.getContext('webgl2', { antialias: true });
  return Boolean(gl);
}

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));

function isTypingInField() {
  const el = document.activeElement;
  return Boolean(el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable));
}

class OceanDriveGame {
  constructor() {
    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.physicsWorld = null;
    this.input = null;
    this.atmosphere = null;
    this.volumetricSky = null;
    this.city = null;
    this.districts = null;
    this.regionManager = null;
    this.weatherTime = null;
    this.billboards = null;
    this.interiors = null;
    this.wildlife = null;
    this.npcInteraction = null;
    this.combat = null;
    this.ownership = null;
    this.oceanSwimming = null;
    this.aircraftWatercraft = null;
    this.companionAI = null;
    this.player = null;
    this.crowd = null;
    this.emoteController = null;
    this.vehicle = null;
    this.traffic = null;
    this.wanted = null;
    this.dialogue = null;
    this.cutscene = null;
    this.missions = null;
    this.phone = null;

    this.audioManager = ExternalAudioManagerCtor
      ? (typeof ExternalAudioManagerCtor.getInstance === 'function'
          ? ExternalAudioManagerCtor.getInstance()
          : new ExternalAudioManagerCtor())
      : new IntegratedAudioMixer();
    this.saveSystem = ExternalSaveSystemCtor
      ? new ExternalSaveSystemCtor()
      : new IntegratedSaveManager();

    this.credits = 2500;
    window.__viceCredits = this.credits;
    window.__isRaining = false;

    this.clockHours = 18 + 10 / 60;
    this.weatherLabel = 'CLEAR';
    this.cameraMode = 'standard';
    this.cameraSens = 1.0;

    this.pauseOpen = false;
    this.activePauseTab = 'map';
    this.pauseMapZoom = 1.0;
    this.pauseMapPan = { x: 0, z: 0 };
    this._pausePin = null;

    this.rafId = 0;
    this.lastTime = 0;
    this.elapsed = 0;
    this.physicsAccum = 0;
    this.disposed = false;

    this.fpsFrames = 0;
    this.fpsAccum = 0;
    this.currentFps = 60;
    this._minimapFrame = 0;
    this._sleepFrame = 0;
    this._shadowFrame = 0;
    this._chunkAccum = 0;
    this._wildlifeAccum = 0;
    this._npcAccum = 0;
    this._crowdAccum = 0;
    this._billboardAccum = 0;
    this._lastHudMode = '';
    this._lastSpeedText = '';
    this._lastGearText = '';
    this._lastPromptKey = '';
    this._lastObjDistText = '';

    // Ghost HUD Auto-Fade state (RDR2 / GTA 6 dynamic cores)
    this._hudActivityTimer = 3.5;
    this._lastHealthSnap = 100;
    this._lastCreditsSnap = 2500;
    this._lastRegionSnap = '';
    this._hudFaded = false;
    this._controlsHintTimer = 4.0;
    this._controlsHintFaded = false;

    // Radar state & A* route cache
    this._radarZoom = 0.72;
    this._radarYaw = 0;
    this._gpsRouteCache = null;
    this._gpsRouteKey = '';

    this._wasPlayerGrounded = true;
    this._prevPlayerPos = new THREE.Vector3();
    this._hasPrevPlayerPos = false;
    this._tmpPlayerVel = new THREE.Vector3();
    this._tmpCarPos = new THREE.Vector3();
    this._tmpFocus = new THREE.Vector3();
    this._warmUpTimer = null;
    this._warmUpIdleId = 0;
    this._virtualPointLights = [];
    this._virtualPointLightSet = new WeakSet();
    this._virtualLightPool = [];
    this._nextVirtualLightUpdate = 0;
  }

  async init() {
    const bootStartedAt = performance.now();
    const logBootStep = (step, label) => console.info(`[BOOT STEP ${step}/6] +${Math.round(performance.now() - bootStartedAt)}ms ${label}`);
    this._bootDeadlineTimer = setTimeout(() => {
      if (!this.disposed && !loadingOverlay.classList.contains('hidden')) {
        loadingOverlay.classList.add('hidden');
        showFatalError('Startup exceeded the 6 second loading limit. Reload after checking local model files.');
      }
    }, 6000);
    logBootStep(1, 'WebGL2 check');
    if (!checkWebGL2()) {
      clearTimeout(this._bootDeadlineTimer);
      showFatalError('WebGL2 is required to run Ocean Drive, but your browser or GPU does not support it.');
      return;
    }

    try {
      setLoading(10, 'Creating WebGL2 renderer & sleeping physics world…');
      const yieldBoot = async (progress, label) => {
        setLoading(progress, label);
        await nextFrame();
      };

      const initialQuality = qualitySelect.value || qualitySelect.dataset?.value || 'medium';
      const maxDpr = QUALITY_MAX_DPR[initialQuality] ?? 1.1;

      this.renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        powerPreference: 'high-performance',
      });
      logBootStep(2, 'renderer initialized');
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
      this.renderer.setSize(window.innerWidth, window.innerHeight);
      if (this.renderer.shadowMap) {
        this.renderer.shadowMap.autoUpdate = false;
        this.renderer.shadowMap.needsUpdate = true;
      }
      await yieldBoot(16, 'Renderer online · preparing physics world…');

      this.scene = new THREE.Scene();
      this.camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.15, 2400);
      this.camera.far = initialQuality === 'high' ? 850 : 550;
      this.camera.updateProjectionMatrix();

      this.physicsWorld = new CANNON.World({
        gravity: new CANNON.Vec3(0, -14.8, 0),
      });
      this.physicsWorld.broadphase = new CANNON.SAPBroadphase(this.physicsWorld);
      this.physicsWorld.allowSleep = true;
      this.physicsWorld.defaultContactMaterial.friction = 0.45;
      this.physicsWorld.defaultContactMaterial.restitution = 0.05;
      window.__physicsWorld = this.physicsWorld;

      this.input = new InputManager(canvas);
      await yieldBoot(20, 'Input and physics ready · requesting Marcus and Ferrari…');

      // Start the two required assets before the synchronous world build so their
      // network and decoder work overlaps city construction instead of extending boot.
      this.vehicle = new VehiclePhysics(this.scene, this.physicsWorld);
      const manifestPromise = fetch('/models/asset-manifest.json')
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null);
      const maleRigPromise = withTimeout(
        loadCharacterRig('/models/chars/marcus.glb', { name: 'marcus' }),
        5000,
        null,
        'Marcus rig'
      );
      const heroVehiclePromise = withTimeout(
        this.vehicle.load('/models/cars/ferrari.glb'),
        5000,
        false,
        'Ferrari model'
      );
      logBootStep(3, 'critical asset requests started');

      setLoading(20, 'Generating Miami sunset atmosphere & Ocean Drive ±85m shadow frustum…');
      this.atmosphere = new AtmospherePipeline(this.renderer, this.scene, this.camera, {
        quality: initialQuality,
      });
      this._tightenShadowFrustum(OCEAN_DRIVE_SHADOW_EXTENT);
      await yieldBoot(24, 'Atmosphere ready · initializing weather and ocean…');

      this.volumetricSky = this.atmosphere.volumetricSky || null;

      if (WeatherTimeSystemCtor) {
        this.weatherTime = new WeatherTimeSystemCtor(this.scene, this.atmosphere, {
          initialHour: this.clockHours,
          quality: initialQuality,
          bindKeyboard: false,
        });
        this.weatherTime.setQuality?.(initialQuality);
      }

      if (OceanSwimmingSystemCtor) {
        this.oceanSwimming = new OceanSwimmingSystemCtor(this.scene, {
          weatherTime: this.weatherTime,
          atmosphere: this.atmosphere,
        });
      }
      await yieldBoot(29, 'Weather and ocean systems ready · building Ocean Drive…');

      setLoading(32, 'Building Ocean Drive beachfront…');
      const maxAniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
      this.city = new CityBuilder(this.scene, this.physicsWorld, {
        maxAnisotropy: maxAniso,
        createPerimeterWalls: false,
        createInteriors: false,
        oceanSystem: this.oceanSwimming,
        deferBuild: true,
      });
      await this.city.buildProgressively(nextFrame, (phase, index, total) => {
        setLoading(32 + Math.round((index / total) * 10), `Ocean Drive · ${phase}…`);
      });
      await yieldBoot(43, 'Ocean Drive ready · streaming downtown after spawn…');
      this.districts = new DistrictExpander(this.scene, this.physicsWorld, {
        maxAnisotropy: maxAniso,
        createInteriors: false,
        oceanSystem: this.oceanSwimming,
        deferBuild: true,
      });

      this.regionManager = RegionManagerCtor
        ? new RegionManagerCtor(this.scene, this.physicsWorld, {
            maxAnisotropy: maxAniso,
            deferBuild: true,
          })
        : null;
      logBootStep(4, 'world constructed');
      if (this.districts && !this.districts.regionManager && this.regionManager) {
        this.districts.regionManager = this.regionManager;
      }
      await yieldBoot(44, 'Downtown and outer-region chunks deferred · preparing traffic…');

      const sharedIntObstacles = [];
      const sharedIntBoxObstacles = [];
      if (InteriorBuilderCtor) {
        this.interiors = new InteriorBuilderCtor(this.scene, this.physicsWorld, {
          maxAnisotropy: maxAniso,
          obstacles: sharedIntObstacles,
          boxObstacles: sharedIntBoxObstacles,
          onCreditsChange: (delta) => this._addCredits(delta),
        });
      }

      if (LiveBillboardSystemCtor) {
        this.billboards = new LiveBillboardSystemCtor(this.scene, {
          maxAnisotropy: maxAniso,
          city: this.city,
          districts: this.districts,
          regionManager: this.regionManager,
        });
      }

      setLoading(48, 'Loading protagonists, animations & vehicles in parallel…');
      await nextFrame();
      this.traffic = new TrafficManager(this.scene, this.districts.getTrafficLoops(), {
        obstacles: [...this.city.obstacles, ...this.districts.obstacles],
        boxObstacles: [...(this.city.boxObstacles || []), ...(this.districts.boxObstacles || [])],
        groundSampler: (x, z, currentY = 0) => this.districts.sampleGroundHeight(x, z, currentY),
        physicsWorld: this.physicsWorld,
      });
      await yieldBoot(49, 'Traffic initialized · yielding before police systems…');
      this.wanted = new WantedSystem(this.scene, {
        obstacles: [...this.city.obstacles, ...this.districts.obstacles],
        boxObstacles: [...(this.city.boxObstacles || []), ...(this.districts.boxObstacles || [])],
        groundSampler: (x, z, currentY = 0) => this.districts.sampleGroundHeight(x, z, currentY),
        physicsWorld: this.physicsWorld,
      });
      await yieldBoot(46, 'Traffic and police systems ready · waiting for hero assets…');

      const [manifest, maleRig, heroLoaded] = await Promise.all([
        withTimeout(manifestPromise, 2500, null, 'asset manifest'),
        maleRigPromise,
        heroVehiclePromise,
      ]);
      logBootStep(5, `critical assets settled (hero vehicle ${heroLoaded ? 'ready' : 'fallback'})`);
      if (!maleRig) throw new Error('Marcus GLB could not be loaded before the startup deadline.');
      await yieldBoot(68, 'Hero assets ready · initializing playable protagonist…');
      setLoading(82, 'Wiring Ghost HUD, 50-Mission Campaign & Rain Occlusion…');
      const allOccluders = [
        ...this.city.cameraOccluders,
        ...this.districts.cameraOccluders,
        ...(this.interiors?.cameraOccluders || []),
      ];
      const allObstacles = [
        ...this.city.obstacles,
        ...this.districts.obstacles,
        ...(this.interiors?.obstacles || []),
      ];
      const allBoxObstacles = [
        ...(this.city.boxObstacles || []),
        ...(this.districts.boxObstacles || []),
        ...(this.interiors?.boxObstacles || []),
      ];
      const activeBounds = this.regionManager?.bounds || this.districts.bounds;
      const groundSampler = (x, z, currentY = 0) =>
        this.districts.sampleGroundHeight(x, z, currentY);

      this._allObstacles = allObstacles;
      this._allBoxObstacles = allBoxObstacles;
      this._groundSampler = groundSampler;

      this.weatherTime?.setGroundSampler?.(groundSampler);
      this.oceanSwimming?.setGroundSampler?.(groundSampler);
      this.vehicle.setWorldContext?.({ bounds: activeBounds, groundSampler });

      // Update traffic & wanted obstacle lists cleanly with interior bounds included
      this.traffic.obstacles = allObstacles;
      this.traffic.boxObstacles = allBoxObstacles;
      this.wanted.obstacles = allObstacles;
      this.wanted.boxObstacles = allBoxObstacles;

      this.player = new PlayerController(this.scene, this.camera, {
        occluders: allOccluders,
        obstacles: allObstacles,
        boxObstacles: allBoxObstacles,
        bounds: activeBounds,
        groundSampler,
        oceanSwimming: this.oceanSwimming,
        onCreditsChange: (delta) => this._addCredits(delta),
        onHealthChange: () => {
          this._wakeHud(3.5);
          this._syncStatusHUD();
        },
      });

      if (this.player.combat) {
        this.combat = this.player.combat;
      } else if (CombatSystemCtor) {
        this.combat = new CombatSystemCtor(this.scene, this.camera, {
          onHealthChange: () => this._syncStatusHUD(),
          onCreditsChange: (delta) => this._addCredits(delta),
        });
        this.player.combat = this.combat;
      }

      this.wanted.combatSystem = this.combat;
      this.wanted.onPlayerHit = (dmg, pos) => {
        this._wakeHud(3.5);
        this.combat?.applyDamage?.(dmg, pos);
      };

      this.player.registerProtagonist('male', maleRig, {
        displayName: 'MARCUS',
        spawn: WORLD.spawns.male,
        accentColor: '#c9a763',
      });

      this.player.onCharacterSwitch = (next) => this._updateCharacterBadge(next);
      this._updateCharacterBadge(this.player.getActive());
      this.player.snapCameraToActive();
      await yieldBoot(78, 'Marcus spawned · preparing crowd and game systems…');

      logBootStep(5, 'player initialized; populating initial crowd');
      this.crowd = new CrowdManager(this.scene, allObstacles, {
        count: 10,
        enableInteractions: false,
        boxObstacles: allBoxObstacles,
      });
      logBootStep(5, 'crowd system ready; pedestrian population deferred');

      this.emoteController = new EmoteController(this.scene, this.crowd);

      this._registerWeatherOccluders();

      this.dialogue = new DialogueSystem(this.camera);
      this.cutscene = new CinematicCutsceneSystem(this.camera, { player: this.player });

      this.wildlife =
        this.city.wildlife ||
        (WildlifeSystemCtor
          ? new WildlifeSystemCtor(this.scene, {
              districts: this.districts,
              city: this.city,
              bounds: activeBounds,
              groundSampler,
            })
          : null);

      if (AircraftWatercraftSystemCtor) {
        this.aircraftWatercraft = new AircraftWatercraftSystemCtor(this.scene, {
          obstacles: allObstacles,
          boxObstacles: allBoxObstacles,
          groundSampler,
        });
      }

      if (CompanionAICtor) {
        this.companionAI = new CompanionAICtor(this.scene, {
          companionName: 'Lucia',
          obstacles: allObstacles,
          boxObstacles: allBoxObstacles,
          groundSampler,
          onCharacterSwitch: () => {
            this._updateCharacterBadge(this.player.getActive());
          },
        });
      }

      if (NpcInteractionSystemCtor) {
        this.npcInteraction = new NpcInteractionSystemCtor(this.scene, this.crowd, {
          onCreditsChange: (delta) => this._addCredits(delta),
        });
      }

      this.ownership = new OwnershipSystem(this.scene, {
        player: this.player,
        vehicle: this.vehicle,
        districts: this.regionManager || this.districts,
        dialogue: this.dialogue,
        aircraftWatercraft: this.aircraftWatercraft,
        getCredits: () => this.credits,
        onCreditsChange: (delta) => this._addCredits(delta),
        onHealRest: () => {
          if (this.combat) {
            this.combat.health = 100;
            this.combat.stamina = 100;
            this.combat.energy = 100;
          }
          // Safehouse Bed clears all wanted stars
          this._clearAllWantedStars();
          this._wakeHud(3.5);
          this._syncStatusHUD();
        },
        onAdvanceTime: (hrs) => this._advanceClockHours(hrs),
      });

      this.missions = new MissionManager(this.scene, {
        player: this.player,
        vehicle: this.vehicle,
        dialogue: this.dialogue,
        cutscene: this.cutscene,
        wanted: this.wanted,
        districts: this.regionManager || this.districts,
        combat: this.combat,
        onCreditsAwarded: (amount) => this._addCredits(amount),
        onWeaponUnlocked: (weaponName) => this.combat?.unlockWeapon?.(weaponName),
      });

      if (this.combat) {
        this.combat.onPlayerDeath = () => this.missions?.onPlayerWasted?.();
      }

      this.player.setWorldContext({
        crowd: this.crowd,
        physicsWorld: this.physicsWorld,
        worldFoley: this.city.foley,
        policeSystem: this.wanted,
        traffic: this.traffic,
        districts: this.districts,
        missions: this.missions,
        oceanSwimming: this.oceanSwimming,
      });

      this.phone = new PhoneSystem({
        input: this.input,
        player: this.player,
        vehicle: this.vehicle,
        aircraftWatercraft: this.aircraftWatercraft,
        dialogue: this.dialogue,
        wanted: this.wanted,
        missions: this.missions,
        districts: this.regionManager || this.districts,
        weatherSystem: this.weatherTime,
        atmosphere: this.atmosphere,
        ownership: this.ownership,
        getCredits: () => this.credits,
        onCreditsChange: (delta) => this._addCredits(delta),
        onHealthChange: (hp) => {
          if (this.combat) this.combat.health = Math.min(100, this.combat.health + hp);
          this._syncStatusHUD();
        },
        onArmorChange: (ap) => {
          if (this.combat) this.combat.armor = Math.min(100, Math.max(this.combat.armor, ap));
          this._syncStatusHUD();
        },
        onStaminaBoost: (stm) => {
          if (this.combat) this.combat.stamina = Math.min(100, Math.max(this.combat.stamina, stm));
          this._syncStatusHUD();
        },
        onWeaponUnlock: (name) => this.combat?.unlockWeapon?.(name),
        onCameraModeChange: (mode) => this._setCameraMode(mode),
        onWeatherOverride: (preset) => {
          this.weatherLabel = preset.id.toUpperCase();
          this.clockHours = preset.time;
          window.__isRaining = /rain|storm/i.test(preset.id);
        },
        onFastTravel: (x, z) => {
          if (this.aircraftWatercraft?.isPiloting) {
            const craftRes = this.aircraftWatercraft.exit?.();
            if (craftRes?.driver) {
              craftRes.driver.pivot.visible = true;
              craftRes.driver.inVehicle = false;
              craftRes.driver.vel?.set?.(0, 0, 0);
            }
          }
          if (this.vehicle?.state === 'driving' || this.vehicle?.state === 'entering') {
            const res = this.vehicle.exit();
            if (res?.driver) {
              res.driver.pivot.visible = true;
              res.driver.inVehicle = false;
              res.driver.vel?.set?.(0, 0, 0);
            }
          }
          const active = this.player.getActive();
          if (!active) return;
          const gy = this._groundSampler(x, z, 25);
          active.pivot.position.set(x, gy + 0.14, z);
          active.vel.set(0, 0, 0);
          this.player.snapCameraToActive();
          this._wakeHud(3.5);
        },
      });
      logBootStep(5, 'game systems initialized');
      await yieldBoot(88, 'Playable Ocean Drive ready · preparing first frame…');

      this._configurePhysicsSleep();
      this._loadSettings();
      this._syncStatusHUD();
      this._bindUI();
      this._bindPauseMenu();

      // Disable full-scene transmission passes triggered by GLB KHR_materials_transmission glass
      this.scene.traverse((obj) => {
        if (!obj.isMesh || !obj.material) return;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (m && typeof m.transmission === 'number' && m.transmission > 0) {
            m.transmission = 0;
            m.thickness = 0;
            m.transparent = true;
            m.opacity = Math.min(typeof m.opacity === 'number' ? m.opacity : 0.48, 0.55);
            m.depthWrite = false;
            m.needsUpdate = true;
          }
        }
      });

      // Render first frame immediately for <8s cold boot; stagger compileAsync across post-boot idle frames
      const firstFocus = this.player.getActive().pivot.position;
      logBootStep(6, 'preparing first render');
      // Cull the distant world before the first GPU upload/render, not 250 ms into RAF.
      this._updateRegionChunkCulling(firstFocus);
      logBootStep(6, 'first render culling complete');
      this.atmosphere.update(0, firstFocus);
      logBootStep(6, 'atmosphere ready for first render');
      this._tightenShadowFrustum(OCEAN_DRIVE_SHADOW_EXTENT);
      logBootStep(6, 'shadow setup ready for first render');
      this._updateVirtualPointLightPool(true);
      let lightCount = 0;
      let visibleLocalLights = 0;
      let simplifiedMaterials = 0;
      this.scene.traverse((obj) => {
        if (obj.isLight) {
          lightCount++;
          const keepSunShadow = Boolean(obj.isDirectionalLight && obj === this.atmosphere?.sunLight);
          obj.castShadow = keepSunShadow;
          if (obj.isPointLight || obj.isSpotLight) {
            if (obj.visible && visibleLocalLights >= 3) obj.visible = false;
            if (obj.visible) visibleLocalLights++;
          }
        }
        if (!obj.isMesh || !obj.material) return;
        const oldMaterials = Array.isArray(obj.material) ? obj.material : [obj.material];
        const nextMaterials = oldMaterials.map((mat) => {
          if (!mat) return mat;
          if (typeof mat.onBeforeCompile === 'function') {
            mat.onBeforeCompile = () => {};
            mat.customProgramCacheKey = () => 'boot-fast-standard';
            simplifiedMaterials++;
          }
          if (!mat.isMeshPhysicalMaterial) return mat;
          const standard = new THREE.MeshStandardMaterial();
          standard.copy(mat);
          standard.map = mat.map || null;
          standard.normalMap = mat.normalMap || null;
          standard.roughnessMap = mat.roughnessMap || null;
          standard.metalnessMap = mat.metalnessMap || null;
          standard.color.copy(mat.color);
          standard.emissive.copy(mat.emissive);
          standard.roughness = mat.roughness;
          standard.metalness = mat.metalness;
          standard.onBeforeCompile = () => {};
          standard.customProgramCacheKey = () => 'boot-fast-standard';
          simplifiedMaterials++;
          return standard;
        });
        obj.material = Array.isArray(obj.material) ? nextMaterials : nextMaterials[0];
      });
      console.info(`[BOOT GPU] Frame-one budget: ${lightCount} lights (${visibleLocalLights} local visible), ${simplifiedMaterials} materials simplified`);
      console.time('FIRST_RENDER');
      this.atmosphere.render();
      console.timeEnd('FIRST_RENDER');
      logBootStep(6, 'first render complete');
      this._scheduleStaggeredShaderWarmup();

      window.__GAME__ = {
        getStats: () => {
          const active = this.player.getActive();
          const carPos = this.vehicle.getPosition();
          return {
            fps: this.currentFps,
            credits: this.credits,
            health: Math.round(this.combat?.health ?? 100),
            armor: Math.round(this.combat?.armor ?? 50),
            stamina: Math.round(this.combat?.stamina ?? 100),
            weapon: this.combat?.currentSlot ?? 'FISTS',
            clock: this._formatClock24(),
            weather: this.weatherTime?.getWeatherLabel?.() || this.weatherLabel,
            isRaining: Boolean(window.__isRaining),
            district: this._getRegionAt(active.pivot.position.x, active.pivot.position.z),
            activeCharacter: active?.key,
            activeName: active?.displayName,
            activePos: active
              ? {
                  x: +active.pivot.position.x.toFixed(2),
                  y: +active.pivot.position.y.toFixed(2),
                  z: +active.pivot.position.z.toFixed(2),
                }
              : null,
            activeAnim: active?.animator?.activeState,
            vehicleState: this.vehicle.state,
            vehicleSpeedKmh: this.vehicle.speedKmh,
            vehiclePos: { x: +carPos.x.toFixed(2), y: +carPos.y.toFixed(2), z: +carPos.z.toFixed(2) },
            wantedStars: this.wanted.stars,
            trafficCount: this.traffic.vehicles.length,
            activeMission: this.missions.activeMission?.id || null,
            completedMissions: this.missions.completed.size,
            phoneOpen: this.phone.isOpen,
            pauseOpen: this.pauseOpen,
            ownedProperties: this.ownership.state.ownedProperties.slice(),
            ownedVehicles: this.ownership.state.ownedVehicles.slice(),
            equippedOutfit: this.ownership.state.equippedOutfit,
            npcCount: this.crowd.npcs.length,
            manifestLoaded: Boolean(manifest),
            drawCalls: this.renderer.info.render.calls,
            triangles: this.renderer.info.render.triangles,
          };
        },
        switchCharacter: () => this.player.switchCharacter(),
        togglePhone: () => this.phone.toggle(),
        dialNumber: (num) => this.phone.dialNumber(num),
        toggleHeadlights: () => this.vehicle.toggleHeadlights(),
        cyclePaint: () => this.vehicle.cyclePaint(),
        testWanted: () => this.wanted.cycleTestStar(),
        startMission: (id) => this.missions.startMission(id),
        addCredits: (amount) => this._addCredits(amount),
        setHealth: (hp) => {
          if (this.combat) this.combat.health = Math.max(0, Math.min(100, hp));
          this._syncStatusHUD();
          return this.combat?.health ?? 0;
        },
        setArmor: (ap) => {
          if (this.combat) this.combat.armor = Math.max(0, Math.min(100, ap));
          this._syncStatusHUD();
          return this.combat?.armor ?? 0;
        },
        setQuality: (q) => this._applyQualityPreset(q),
        getSceneSummary: () => ({
          sceneChildren: this.scene.children.length,
          physicsBodies: this.physicsWorld.bodies.length,
          hasSingleInterior: Boolean(this.interiors && !this.city?.interiors && !this.districts?.bankInterior),
          interiorZones: this.interiors?.zones?.length || 0,
          hasSingleRegion: Boolean(this.regionManager && this.regionManager === this.districts?.regionManager),
          hasSingleCombat: Boolean(this.combat && this.combat === this.player?.combat),
          hasSingleNpcInteraction: Boolean(this.npcInteraction && !this.crowd?.interaction),
          hasSingleOcean: Boolean(this.oceanSwimming && this.oceanSwimming === this.districts?.oceanSystem),
          companionSpawned: Boolean(this.companionAI?.companion),
          heliCount: this.aircraftWatercraft?.crafts?.filter((c) => c.kind === 'helicopter')?.length || 0,
          boatCount: this.aircraftWatercraft?.crafts?.filter((c) => c.kind === 'speedboat')?.length || 0,
          protagonists: this.player?.getAll?.()?.map((c) => c.displayName) || [],
        }),
        teleport: (x, z) => {
          const active = this.player.getActive();
          if (!active) return false;
          const gy = this._groundSampler(x, z, 20);
          active.pivot.position.set(x, gy + 0.1, z);
          active.vel.set(0, 0, 0);
          this.player.snapCameraToActive();
          return { x, y: +(gy + 0.1).toFixed(2), z, region: this._getRegionAt(x, z) };
        },
        cycleWeather: () => this.weatherTime?.cycleWeather?.(),
      };

      setLoading(100, 'Ready.');
      loadingOverlay.classList.add('hidden');
      hud.classList.remove('hidden');

      this.lastTime = performance.now();
      this._tick(this.lastTime);
      this._streamSecondaryAssets();
      clearTimeout(this._bootDeadlineTimer);
      logBootStep(6, 'playable world ready');
    } catch (err) {
      clearTimeout(this._bootDeadlineTimer);
      loadingOverlay.classList.add('hidden');
      console.error('[OceanDrive] Startup failed:', err);
      showFatalError(err?.message || String(err));
    }
  }

  _streamSecondaryAssets() {
    const buildInterior = (method) => () => {
      this.interiors?.[method]?.();
      for (const obstacle of this.interiors?.obstacles || []) {
        if (!this._allObstacles.includes(obstacle)) this._allObstacles.push(obstacle);
      }
      for (const obstacle of this.interiors?.boxObstacles || []) {
        if (!this._allBoxObstacles.includes(obstacle)) this._allBoxObstacles.push(obstacle);
      }
      if (this.traffic) {
        this.traffic.obstacles = this._allObstacles;
        this.traffic.boxObstacles = this._allBoxObstacles;
      }
      if (this.wanted) {
        this.wanted.obstacles = this._allObstacles;
        this.wanted.boxObstacles = this._allBoxObstacles;
      }
      this._registerWeatherOccluders();
    };
    const buildDistrictChunk = () => {
      const done = this.districts?.buildNextChunk?.() ?? true;
      if (done && !this._districtWorldBuildComplete) {
        this._districtWorldBuildComplete = true;
        for (const obstacle of this.districts?.obstacles || []) {
          if (!this._allObstacles.includes(obstacle)) this._allObstacles.push(obstacle);
        }
        for (const obstacle of this.districts?.boxObstacles || []) {
          if (!this._allBoxObstacles.includes(obstacle)) this._allBoxObstacles.push(obstacle);
        }
        for (const occluder of this.districts?.cameraOccluders || []) {
          if (this.player && !this.player.occluders.includes(occluder)) this.player.occluders.push(occluder);
        }
        if (this.traffic) {
          this.traffic.obstacles = this._allObstacles;
          this.traffic.boxObstacles = this._allBoxObstacles;
        }
        if (this.wanted) {
          this.wanted.obstacles = this._allObstacles;
          this.wanted.boxObstacles = this._allBoxObstacles;
        }
        this._registerWeatherOccluders();
      }
      return done;
    };
    const jobs = [
      () => {
        if (!this.crowd?._initialPopulationStarted) {
          this.crowd._initialPopulationStarted = true;
          this.crowd.populate([this.player?.characters?.male?.rig].filter(Boolean));
        }
      },
      ...Array.from({ length: 8 }, () => buildDistrictChunk),
      ...Array.from({ length: 10 }, () => () => this.regionManager?.buildNextChunk?.()),
      buildInterior('buildStarlightSafehouse'),
      buildInterior('buildViceOceanDiner'),
      buildInterior('buildSunburstLaundromat'),
      buildInterior('buildNationalBank'),
      buildInterior('buildAmmuNation'),
      buildInterior('buildClubVice'),
      async () => {
        const lucia = await loadCharacterRig('/models/chars/lucia.glb', { name: 'lucia' });
        const old = this.player?.characters?.female;
        if (old) { this.scene.remove(old.pivot); old.rig?.dispose?.(); }
        this.player?.registerProtagonist('female', lucia, { displayName: 'LUCIA', spawn: WORLD.spawns.female, accentColor: '#e288b4' });
        this.companionAI?.spawn?.([lucia, this.player?.characters?.male?.rig].filter(Boolean), new THREE.Vector3(-14.2, 0.2, 18.0));
      },
      async () => {
        const clips = await loadAnimationSet('/models/chars/animations/rocketbox-anims-female.glb');
        applyAnimationSet(this.player?.characters?.female?.rig, clips);
        const female = this.player?.characters?.female;
        if (female?.pivot && female.rig?.clips?.idle) {
          female.animator = new AutoRigLoader.CharacterAnimator(female.pivot, female.rig.clips);
          female.animator.play('idle', { fadeDuration: 0, timeScale: 1 });
          female.animator.update(0.016);
        }
      },
      async () => {
        const clips = await loadAnimationSet('/models/chars/animations/rocketbox-anims-male.glb');
        applyAnimationSet(this.player?.characters?.male?.rig, clips);
        const npcs = (this.crowd?.npcs || []).filter((npc) => npc?.clone && !npc._idleClipsBound);
        for (const npc of npcs) jobs.push(async () => {
          if (npc._idleClipsBound) return;
          applyAnimationSet(npc.clone, clips);
          npc.animator = new AutoRigLoader.CharacterAnimator(npc.pivot, npc.clone.clips);
          npc.animator.play('idle', { fadeDuration: 0, timeScale: 1 });
          npc.animator.update(0.016);
          npc._idleClipsBound = true;
        });
      },
      () => this.traffic?.loadModels?.(['/models/cars/red-sports-car.glb', '/models/cars/silver-sedan-car.glb', '/models/cars/black-suv.glb', '/models/cars/1990s-family-sedan.glb']),
      () => this.wanted?.loadCarModel?.('/models/cars/black-and-white-police-car.glb'),
      () => this.city?.startAssetHydration?.(),
      () => this.districts?.startAssetHydration?.(),
      () => enablePbrTextureHydration(),
      () => AutoRigLoader.enableRocketboxCastHydration?.(),
    ];
    if (this._secondaryStreamStarted) return;
    this._secondaryStreamStarted = true;
    let next = 0;
    const runNext = async () => {
      if (this.disposed || next >= jobs.length) return;
      const job = jobs[next++];
      try {
        await withTimeout(job(), 6000, undefined, 'secondary asset stream');
      } catch (error) {
        console.warn('[Asset stream] Secondary asset skipped:', error);
      }
      if (!this.disposed && next < jobs.length) {
        this._secondaryStreamTimer = setTimeout(runNext, 250);
      }
    };
    this._secondaryStreamTimer = setTimeout(runNext, 250);
  }

  _scheduleStaggeredShaderWarmup() {
    // Shader warmup can enqueue hundreds of variants at once on integrated GPUs.
    // Keep MED/LOW responsive and let the renderer compile shaders on first visibility.
    if (qualitySelect?.value !== 'high' || !this.renderer || typeof this.renderer.compileAsync !== 'function') return;
    const runIdle = (fn) => {
      if (typeof window.requestIdleCallback === 'function') {
        this._warmUpIdleId = window.requestIdleCallback(fn, { timeout: 600 });
      } else {
        this._warmUpTimer = setTimeout(fn, 180);
      }
    };

    const groups = [];
    for (const child of this.scene.children) {
      if (child && child.visible) groups.push(child);
    }
    let idx = 0;

    const step = () => {
      if (this.disposed || idx >= groups.length) return;
      const target = groups[idx++];
      try {
        Promise.resolve(this.renderer.compileAsync(target, this.camera)).catch(() => {});
      } catch {
        // Ignore non-compilable helper nodes
      }
      if (idx < groups.length) {
        this._warmUpTimer = setTimeout(() => runIdle(step), 500);
      }
    };

    runIdle(step);
  }

  _updateVirtualPointLightPool(force = false) {
    if (!this.scene || !this.camera) return;
    const now = performance.now();
    if (!force && now < this._nextVirtualLightUpdate) return;
    this._nextVirtualLightUpdate = now + 200;

    if (this._virtualLightPool.length === 0) {
      for (let i = 0; i < 3; i++) {
        const light = new THREE.PointLight('#ffffff', 0, 1, 2);
        light.name = `VirtualPointLightPool_${i + 1}`;
        light.castShadow = false;
        light.userData.__virtualPointLightPool = true;
        this.scene.add(light);
        this._virtualLightPool.push(light);
      }
    }

    this.scene.updateMatrixWorld(true);
    this.scene.traverse((light) => {
      if (!light.isPointLight || light.userData.__virtualPointLightPool) return;
      if (!this._virtualPointLightSet.has(light)) {
        this._virtualPointLightSet.add(light);
        this._virtualPointLights.push({ light, enabled: light.visible !== false });
      }
      light.visible = false;
      light.castShadow = false;
    });

    const candidates = [];
    const sourcePosition = new THREE.Vector3();
    for (const source of this._virtualPointLights) {
      const light = source.light;
      if (!light.parent || !source.enabled || light.intensity <= 0) continue;
      let ancestor = light.parent;
      let ancestorsVisible = true;
      while (ancestor && ancestor !== this.scene) {
        if (!ancestor.visible) { ancestorsVisible = false; break; }
        ancestor = ancestor.parent;
      }
      if (!ancestorsVisible) continue;
      light.getWorldPosition(sourcePosition);
      candidates.push({ source, distanceSq: sourcePosition.distanceToSquared(this.camera.position) });
    }
    candidates.sort((a, b) => a.distanceSq - b.distanceSq);
    for (let i = 0; i < this._virtualLightPool.length; i++) {
      const pooled = this._virtualLightPool[i];
      const source = candidates[i]?.source.light;
      if (!source) {
        pooled.visible = false;
        pooled.intensity = 0;
        continue;
      }
      source.getWorldPosition(pooled.position);
      pooled.color.copy(source.color);
      pooled.intensity = source.intensity;
      pooled.distance = source.distance;
      pooled.decay = source.decay;
      pooled.visible = true;
      pooled.castShadow = false;
    }
    window.__virtualPointLightCount = candidates.length;
    window.__activePointLightCount = Math.min(3, candidates.length);
  }

  _tightenShadowFrustum(extent = OCEAN_DRIVE_SHADOW_EXTENT) {
    this.atmosphere?.setShadowFrustum?.(extent);
    const applyToLight = (light) => {
      const cam = light?.shadow?.camera;
      if (!cam) return;
      let changed = false;
      if (cam.left < -extent) { cam.left = -extent; changed = true; }
      if (cam.right > extent) { cam.right = extent; changed = true; }
      if (cam.top > extent) { cam.top = extent; changed = true; }
      if (cam.bottom < -extent) { cam.bottom = -extent; changed = true; }
      if (changed) cam.updateProjectionMatrix();
    };
    if (this.atmosphere?.sunLight) applyToLight(this.atmosphere.sunLight);
    if (this.atmosphere?.dirLight) applyToLight(this.atmosphere.dirLight);
    this.scene?.traverse((obj) => {
      if (obj.isDirectionalLight && obj.castShadow) {
        applyToLight(obj);
      }
    });
  }

  _clearAllWantedStars() {
    if (typeof this.wanted?.clearWanted === 'function') {
      this.wanted.clearWanted();
    } else {
      this.wanted?.setWantedLevel?.(0);
    }
  }

  _resetTimeScaleImmediate() {
    if (this.player) {
      this.player.setWeaponWheelOpen?.(false);
      this.player.wheelOpen = false;
    }
    window.__viceTimeScale = 1.0;
  }

  _registerWeatherOccluders() {
    if (!this.weatherTime) return;
    const foleyUmbrellas = this.city?.foley?.getUmbrellaColliders?.() || [];
    const foleyAwnings = this.city?.foley?.getAwningBoxes?.() || [];
    const cityOcc = this.city?.getRainOcclusionData?.() || {};
    const expOcc = this.districts?.getRainOcclusionData?.() || {};

    const toArray = (val, key) => {
      if (Array.isArray(val)) return val;
      if (val && Array.isArray(val[key])) return val[key];
      return [];
    };

    const occlusionBoxes = [
      ...foleyAwnings,
      ...toArray(cityOcc, 'boxes'),
      ...toArray(cityOcc, 'occlusionBoxes'),
      ...toArray(expOcc, 'boxes'),
      ...toArray(expOcc, 'occlusionBoxes'),
      ...(this.city?.rainOccluders || []),
      ...(this.city?.roofs || []),
      ...(this.districts?.rainOccluders || []),
      ...(this.districts?.roofs || []),
      ...(this.interiors?.roofs || []),
      ...toArray(cityOcc, 'roofs'),
      ...toArray(cityOcc, 'awnings'),
      ...toArray(expOcc, 'roofs'),
      ...toArray(expOcc, 'awnings'),
    ];

    const umbrellaList = [
      ...foleyUmbrellas,
      ...toArray(cityOcc, 'umbrellas'),
      ...toArray(expOcc, 'umbrellas'),
      ...(this.city?.umbrellas || []),
      ...(this.interiors?.umbrellas || []),
    ];

    const interiorBounds = [
      ...(Array.isArray(this.interiors?.zones) ? this.interiors.zones : []),
      ...(Array.isArray(this.interiors?.bounds) ? this.interiors.bounds : []),
      ...(this.interiors?.getBounds?.() || []),
      ...(this.interiors?.getInteriorZones?.() || []),
      ...toArray(cityOcc, 'interiorZones'),
      ...toArray(expOcc, 'interiorZones'),
    ];

    this.weatherTime.registerOcclusionBoxes?.(occlusionBoxes);
    this.weatherTime.registerUmbrellas?.(umbrellaList);
    this.weatherTime.registerInteriorZones?.(interiorBounds);

    const combinedShelter = [...occlusionBoxes, ...umbrellaList, ...interiorBounds];
    if (combinedShelter.length) {
      this.weatherTime.registerRainOccluders?.(combinedShelter);
      this.weatherTime.registerShelterZones?.(combinedShelter);
    }

    this.weatherTime.registerVehicleSource?.(() => this.vehicle);
    this.weatherTime.registerVehicleSource?.(() => this.traffic?.vehicles || []);
    this.weatherTime.registerTrafficSource?.(() => this.traffic?.vehicles || []);
    this.weatherTime.scanWorldLights?.();
  }

  _configurePhysicsSleep() {
    const vehicleChassis = this.vehicle?.chassisBody || this.vehicle?.body || null;
    for (let i = 0; i < this.physicsWorld.bodies.length; i++) {
      const b = this.physicsWorld.bodies[i];
      if (b === vehicleChassis || b.type !== CANNON.Body.DYNAMIC) continue;
      b.allowSleep = true;
      b.sleepSpeedLimit = 0.25;
      b.sleepTimeLimit = 0.5;
      b.sleep();
    }
  }

  _updatePhysicsSleep(focusPos) {
    if (!focusPos) return;
    const vehicleChassis = this.vehicle?.chassisBody || this.vehicle?.body || null;
    const fx = focusPos.x;
    const fz = focusPos.z;
    for (let i = 0; i < this.physicsWorld.bodies.length; i++) {
      const b = this.physicsWorld.bodies[i];
      if (b === vehicleChassis || b.type !== CANNON.Body.DYNAMIC) continue;
      const dx = b.position.x - fx;
      const dz = b.position.z - fz;
      if (dx * dx + dz * dz > PHYSICS_SLEEP_RADIUS_SQ) {
        if (b.sleepState !== CANNON.Body.SLEEPING) b.sleep();
      }
    }
  }

  _updateRegionChunkCulling(focusPos) {
    if (!focusPos) return;
    if (this.regionManager?.updateChunkCulling) {
      this.regionManager.updateChunkCulling(focusPos, CHUNK_CULL_RADIUS_SQ);
    }
  }

  _getRegionAt(x, z) {
    if (this.regionManager?.getRegionAt) {
      const reg = this.regionManager.getRegionAt(x, z);
      if (reg && reg !== 'UNKNOWN') return reg;
    }
    if (x < -350) {
      if (z < -320) return 'MOUNT LEONIDA';
      if (z >= -320 && z < -250) return 'STARLIGHT HILLS';
      if (z <= 250) return 'STARLIGHT HILLS';
      return 'REDROCK DESERT';
    }
    if (z >= -320 && z < -250) {
      if (x > 25) return 'VICE HARBOR';
      if (x < -110) return 'DOWNTOWN VICE';
      return 'OCEAN DRIVE';
    }
    return this.districts.getDistrictAt(x, z) || 'OCEAN DRIVE';
  }

  _formatClock24() {
    if (this.weatherTime?.getFormattedTime) {
      return this.weatherTime.getFormattedTime();
    }
    const hrs = ((this.clockHours % 24) + 24) % 24;
    const h = Math.floor(hrs);
    const m = Math.floor((hrs - h) * 60);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  _advanceClockHours(deltaHours) {
    this.clockHours = (this.clockHours + deltaHours) % 24;
    if (typeof this.weatherTime?.setTime === 'function') {
      this.weatherTime.setTime(this.clockHours);
    } else {
      this.weatherTime?.setTimeOfDay?.(this.clockHours);
    }
    this._wakeHud(3.5);
  }

  _setCameraMode(mode) {
    this.cameraMode = mode;
    if (!this.combat) return;
    if (mode === 'cinematic') {
      this.combat.baseFov = 66;
    } else if (mode === 'close') {
      this.combat.baseFov = 50;
    } else {
      this.combat.baseFov = 58;
    }
    this.camera.fov = this.combat.baseFov;
    this.camera.updateProjectionMatrix();
  }

  _addCredits(delta) {
    if (!Number.isFinite(delta) || delta === 0) return this.credits;
    this.credits = Math.max(0, Math.round(this.credits + delta));
    window.__viceCredits = this.credits;
    window.dispatchEvent(new CustomEvent('vice:credits-changed', { detail: { total: this.credits, delta } }));
    this._wakeHud(3.5);
    this._syncStatusHUD();
    return this.credits;
  }

  _wakeHud(seconds = 3.5) {
    this._hudActivityTimer = Math.max(this._hudActivityTimer, seconds);
  }

  _syncStatusHUD() {
    if (hudCredits) {
      hudCredits.textContent = `$ ${this.credits.toLocaleString('en-US')}`;
    }
    if (hudHealthFill && this.combat) {
      const hp = Math.round(this.combat.health);
      hudHealthFill.style.width = `${hp}%`;
      if (hp <= 30) {
        hudHealthFill.style.background = 'linear-gradient(90deg, #e05260, #f58a94)';
      } else if (hp <= 60) {
        hudHealthFill.style.background = 'linear-gradient(90deg, #d4a64a, #f2cd7c)';
      } else {
        hudHealthFill.style.background = 'linear-gradient(90deg, #49b675, #84e1a7)';
      }
    }
    if (hudArmorFill && this.combat) {
      hudArmorFill.style.width = `${Math.round(this.combat.armor)}%`;
    }
    if (hudStaminaFill && this.combat) {
      const stm = Math.round(this.combat.stamina);
      hudStaminaFill.style.width = `${stm}%`;
      if (sprintStaminaLine) sprintStaminaLine.style.width = `${stm}%`;
    }
  }

  _updateCharacterBadge(ch) {
    if (!ch) return;
    charName.textContent = ch.displayName;
    if (companionName) {
      companionName.textContent = ch.key === 'female' ? 'MARCUS' : 'LUCIA';
    }
    charDot.style.background = ch.accentColor;
    charDot.style.boxShadow = 'none';
  }

  _applyQualityPreset(q) {
    qualitySelect.value = q;
    const dpr = Math.min(window.devicePixelRatio || 1, QUALITY_MAX_DPR[q] ?? 1.1);
    this.renderer.setPixelRatio(dpr);
    this.atmosphere.setQuality(q);
    this.camera.far = q === 'high' ? 850 : 550;
    this.camera.updateProjectionMatrix();
    this.weatherTime?.setQuality?.(q);
    this._tightenShadowFrustum(OCEAN_DRIVE_SHADOW_EXTENT);
    const valEl = document.getElementById('pause-quality-val');
    if (valEl) valEl.textContent = q.toUpperCase();
    document.querySelectorAll('.quality-seg-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.qualityPreset === q);
    });
    this._saveSettings();
    return q;
  }

  _applyAudioAndSettings() {
    const rawVols = this.audioManager?.volumes || {};
    const normVols = {};
    for (const [k, v] of Object.entries(rawVols)) {
      let n = Number(v);
      if (!Number.isFinite(n)) n = 0.8;
      if (n > 1) n = n / 100;
      normVols[k] = Math.max(0, Math.min(1, n));
    }
    if (typeof this.audioManager?.applySettings === 'function') {
      this.audioManager.applySettings(normVols);
    }
    if (typeof this.audioManager?.apply === 'function') {
      this.audioManager.apply({
        volumes: normVols,
        phone: this.phone,
        city: this.city,
        player: this.player,
        cameraSensitivity: this.cameraSens ?? 1.0,
      });
    }
    const masterNorm = normVols.master ?? 0.85;
    this.phone?.setRadioVolume?.((normVols.radio ?? 0.65) * masterNorm);
    this.city?.foley?.setMasterVolume?.((normVols.sfx ?? 0.9) * masterNorm);
    this.city?.foley?.setAmbienceVolume?.((normVols.ambience ?? 0.72) * masterNorm);
    if (this.player) {
      this.player.mouseSensitivity = 0.0022 * (this.cameraSens ?? 1.0);
    }
    window.__viceAudioVolumes = { ...normVols };
  }

  _syncSettingsDom() {
    const vols = this.audioManager?.volumes || {};
    const keys = ['master', 'sfx', 'ambience', 'radio', 'voice'];
    for (const k of keys) {
      const el = document.getElementById(`vol-${k}`);
      const valEl = document.getElementById(`vol-${k}-val`);
      const curRaw = Number(vols[k] ?? 0.8);
      const pct = Math.round(curRaw <= 1 ? curRaw * 100 : curRaw);
      if (el) el.value = String(pct);
      if (valEl) valEl.textContent = `${pct}%`;
    }
    const sensEl = document.getElementById('cam-sens-slider');
    const sensVal = document.getElementById('cam-sens-val');
    if (sensEl) sensEl.value = String(Math.round((this.cameraSens ?? 1.0) * 100));
    if (sensVal) sensVal.textContent = `${(this.cameraSens ?? 1.0).toFixed(2)}x`;
  }

  _loadSettings() {
    this.cameraSens = 1.0;
    try {
      const s =
        typeof this.saveSystem?.loadSettings === 'function'
          ? this.saveSystem.loadSettings()
          : JSON.parse(localStorage.getItem(SETTINGS_STORAGE_KEY) || 'null');
      if (s && typeof s === 'object') {
        if (s.volumes && this.audioManager?.volumes) {
          for (const [k, v] of Object.entries(s.volumes)) {
            if (k in this.audioManager.volumes) {
              const n = Number(v);
              this.audioManager.volumes[k] = Number.isFinite(n)
                ? (n > 1 ? n / 100 : n)
                : this.audioManager.volumes[k];
            }
          }
        }
        const sens = s.cameraSensitivity ?? s.cameraSens;
        if (typeof sens === 'number') {
          this.cameraSens = THREE.MathUtils.clamp(sens, 0.3, 2.5);
        }
        if (s.quality) {
          this._applyQualityPreset(s.quality);
        }
      }
    } catch {
      // Safe fallback
    }
    this._applyAudioAndSettings();
    this._syncSettingsDom();
  }

  _saveSettings() {
    const cleanVols = {};
    for (const [k, v] of Object.entries(this.audioManager?.volumes || {})) {
      const n = Number(v);
      cleanVols[k] = Number.isFinite(n) ? (n > 1 ? n / 100 : n) : 0.8;
    }
    const payload = {
      volumes: cleanVols,
      cameraSens: this.cameraSens ?? 1.0,
      cameraSensitivity: this.cameraSens ?? 1.0,
      quality: qualitySelect.value || 'high',
    };
    if (typeof this.saveSystem?.saveSettings === 'function') {
      this.saveSystem.saveSettings(payload);
    } else {
      try {
        localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(payload));
      } catch {
        // Safe fallback
      }
    }
  }

  _showPauseToast(msg) {
    if (!pauseToast) return;
    pauseToast.textContent = msg;
    pauseToast.classList.remove('hidden');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => pauseToast.classList.add('hidden'), 2400);
  }

  _setPauseOpen(open) {
    this.pauseOpen = Boolean(open);
    this._resetTimeScaleImmediate();
    window.__viceMenuLocked = this.pauseOpen || this._isAnyMenuLocked();
    this.audioManager?.setPaused?.(this.pauseOpen);
    if (!pauseOverlay) return;
    pauseOverlay.classList.toggle('hidden', !this.pauseOpen);
    if (this.pauseOpen) {
      controlsSheet?.classList.remove('visible');
      if (document.pointerLockElement) document.exitPointerLock?.();
      this._refreshPauseUI();
    }
  }

  _refreshPauseUI() {
    const active = this.player?.getActive?.();
    const region = active ? this._getRegionAt(active.pivot.position.x, active.pivot.position.z) : 'OCEAN DRIVE';
    const clock = this._formatClock24();
    const sky = this.weatherTime?.getWeatherLabel?.() || this.weatherLabel;
    if (pauseSubtitle) pauseSubtitle.textContent = `${region} · ${clock} · ${active?.displayName || 'MARCUS'}`;
    if (pauseWallet) pauseWallet.textContent = `$ ${this.credits.toLocaleString('en-US')}`;

    const setTxt = (id, v) => {
      const el = document.getElementById(id);
      if (el) el.textContent = v;
    };
    setTxt('brief-char', active?.displayName || 'MARCUS');
    setTxt('brief-region', region);
    setTxt('brief-sky', `${clock} · ${sky}`);
    setTxt('brief-missions', `${this.missions?.completed?.size || 0} / 50`);
    setTxt(
      'brief-active-mission',
      this.missions?.activeMission
        ? `${this.missions.activeMission.code} · ${this.missions.activeMission.title}`
        : 'FREE ROAM'
    );
    setTxt('brief-properties', String(this.ownership?.state?.ownedProperties?.length || 0));
    setTxt('brief-vehicles', String(this.ownership?.state?.ownedVehicles?.length || 0));
    setTxt('brief-outfit', (this.ownership?.state?.equippedOutfit || 'streetwear').toUpperCase());

    if (this.activePauseTab === 'map') {
      this._renderPauseMap();
    } else if (this.activePauseTab === 'save') {
      this._renderSaveSlots();
    } else if (this.activePauseTab === 'settings') {
      this._syncSettingsDom();
    }
  }

  _renderSaveSlots() {
    const listEl = document.getElementById('save-slot-list');
    if (!listEl) return;
    listEl.innerHTML = '';

    const hasFullSaveSystem = typeof this.saveSystem?.saveSlot === 'function';
    const slotDefs = hasFullSaveSystem
      ? [
          { id: 'autosave', label: 'AUTOSAVE', canManualSave: false },
          { id: 'slot1', label: 'SLOT 01', canManualSave: true },
          { id: 'slot2', label: 'SLOT 02', canManualSave: true },
          { id: 'slot3', label: 'SLOT 03', canManualSave: true },
        ]
      : [
          { id: 'slot1', label: 'SLOT 01', canManualSave: true },
          { id: 'slot2', label: 'SLOT 02', canManualSave: true },
          { id: 'slot3', label: 'SLOT 03', canManualSave: true },
        ];

    for (const slot of slotDefs) {
      const data = this.saveSystem.readSlot(slot.id);
      const dispRegion = data?.region || 'OCEAN DRIVE';
      const dispChar = data?.player?.activeName || data?.characterName || 'MARCUS';
      const dispCredits = data?.wallet?.credits ?? data?.credits ?? 0;
      const dispMissions = data?.missions?.completedIds?.length ?? data?.completedCount ?? 0;
      const dispTime = data
        ? data.formattedDate || new Date(data.timestamp || data.savedAt || Date.now()).toLocaleTimeString()
        : '---';

      const card = document.createElement('div');
      card.className = `save-slot-card ${data ? 'has-data' : ''}`;
      const metaHtml = data
        ? `<div class="save-slot-meta">${dispRegion} · ${dispChar}<br>$${Number(dispCredits).toLocaleString('en-US')} · ${dispMissions}/50 Missions</div>`
        : `<div class="save-slot-empty">Empty Memory Slot</div>`;

      card.innerHTML = `
        <div>
          <div class="save-slot-header">
            <span class="save-slot-name">${slot.label}</span>
            <span class="save-slot-time">${dispTime}</span>
          </div>
          <div style="margin-top:8px;">${metaHtml}</div>
        </div>
        <div class="save-slot-actions">
          ${slot.canManualSave ? `<button type="button" class="slot-btn primary" data-save="${slot.id}">SAVE</button>` : ''}
          <button type="button" class="slot-btn" data-load="${slot.id}" ${data ? '' : 'disabled'}>LOAD</button>
          <button type="button" class="slot-btn danger" data-del="${slot.id}" ${data ? '' : 'disabled'}>DEL</button>
        </div>
      `;

      card.querySelector(`[data-save="${slot.id}"]`)?.addEventListener('click', () => {
        if (hasFullSaveSystem) {
          this.saveSystem.saveSlot(slot.id, this);
        } else {
          const active = this.player.getActive();
          const pos = active?.pivot?.position || { x: 0, y: 0, z: 0 };
          this.saveSystem.writeSlot(slot.id, {
            savedAt: Date.now(),
            credits: this.credits,
            health: this.combat?.health ?? 100,
            armor: this.combat?.armor ?? 50,
            stamina: this.combat?.stamina ?? 100,
            characterKey: active?.key || 'male',
            characterName: active?.displayName || 'MARCUS',
            region: this._getRegionAt(pos.x, pos.z),
            pos: { x: pos.x, y: pos.y, z: pos.z, yaw: active?.yaw || 0 },
            clockHours: this.clockHours,
            completedCount: this.missions?.completed?.size || 0,
            missionProgress: this.missions?.exportProgress?.(),
            ownershipState: this.ownership?.exportState?.(),
            choices: this.cutscene?.exportChoices?.(),
          });
        }
        this._showPauseToast(`SAVED TO ${slot.label}`);
        this._renderSaveSlots();
      });

      card.querySelector(`[data-load="${slot.id}"]`)?.addEventListener('click', () => {
        if (hasFullSaveSystem) {
          const loaded = this.saveSystem.loadSlot(slot.id, this);
          if (!loaded) return;
        } else {
          const d = this.saveSystem.readSlot(slot.id);
          if (!d) return;
          this.credits = d.credits ?? 2500;
          window.__viceCredits = this.credits;
          if (this.combat) {
            this.combat.health = d.health ?? 100;
            this.combat.armor = d.armor ?? 50;
            this.combat.stamina = d.stamina ?? 100;
            this.combat._emitSurvival?.();
            this.combat._refreshHUD?.();
          }
          if (typeof d.clockHours === 'number') {
            this.clockHours = d.clockHours;
            this.weatherTime?.setTime?.(this.clockHours);
          }
          const active = this.player.getActive();
          if (active && d.characterKey && active.key !== d.characterKey) {
            this.player.switchCharacter();
          }
          const ch = this.player.getActive();
          if (ch && d.pos) {
            ch.pivot.position.set(d.pos.x, d.pos.y, d.pos.z);
            ch.yaw = d.pos.yaw || 0;
            ch.vel.set(0, 0, 0);
            this.player.snapCameraToActive();
          }
          if (d.ownershipState) this.ownership?.importState?.(d.ownershipState);
          if (d.choices) this.cutscene?.importChoices?.(d.choices);
          if (d.missionProgress) this.missions?.importProgress?.(d.missionProgress);
        }
        this._syncStatusHUD();
        this._setPauseOpen(false);
        this._showPauseToast(`LOADED ${slot.label}`);
      });

      card.querySelector(`[data-del="${slot.id}"]`)?.addEventListener('click', () => {
        this.saveSystem.deleteSlot(slot.id);
        this._renderSaveSlots();
      });

      listEl.appendChild(card);
    }
  }

  _renderPauseMap() {
    if (!pauseMapCanvas || !pauseMapCtx) return;
    const ctx = pauseMapCtx;
    const w = pauseMapCanvas.width;
    const h = pauseMapCanvas.height;
    const active = this.player?.getActive?.();
    const px = active?.pivot?.position?.x ?? 0;
    const pz = active?.pivot?.position?.z ?? 0;
    const carPos = this.vehicle?.getPosition?.(this._tmpCarPos) || { x: 0, z: 0 };

    const span = 2400 / this.pauseMapZoom;
    const cxWorld = this.pauseMapPan.x;
    const czWorld = this.pauseMapPan.z;
    const scale = Math.min(w, h) / span;
    const toPx = (wx, wz) => ({
      x: w * 0.5 + (wx - cxWorld) * scale,
      y: h * 0.5 + (wz - czWorld) * scale,
    });

    ctx.fillStyle = '#0b1018';
    ctx.fillRect(0, 0, w, h);

    const sea = toPx(75, -1200);
    ctx.fillStyle = '#123e59';
    ctx.fillRect(sea.x, 0, w - sea.x, h);

    const west = toPx(-350, -320);
    const south = toPx(-350, 260);
    const leftEdge = toPx(-1200, -1200);
    ctx.fillStyle = 'rgba(134, 152, 118, 0.14)';
    ctx.fillRect(leftEdge.x, leftEdge.y, west.x - leftEdge.x, west.y - leftEdge.y);
    ctx.fillStyle = 'rgba(182, 148, 198, 0.12)';
    ctx.fillRect(leftEdge.x, west.y, west.x - leftEdge.x, south.y - west.y);
    ctx.fillStyle = 'rgba(206, 134, 78, 0.14)';
    ctx.fillRect(leftEdge.x, south.y, west.x - leftEdge.x, toPx(-350, 1200).y - south.y);

    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = Math.max(2, 4 * this.pauseMapZoom);
    ctx.beginPath();
    for (const [a, b] of ROAD_EDGES) {
      const pa = toPx(ROAD_NODES[a].x, ROAD_NODES[a].z);
      const pb = toPx(ROAD_NODES[b].x, ROAD_NODES[b].z);
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
    }
    ctx.stroke();

    const target = this._pausePin || this.phone?.getCustomWaypoint?.() || this.missions?.getActiveWaypoint?.();
    if (target) {
      const route = findRoadRoute(px, pz, target.x, target.z);
      ctx.strokeStyle = '#58b8cc';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      route.forEach((pt, idx) => {
        const sp = toPx(pt.x, pt.z);
        if (idx === 0) ctx.moveTo(sp.x, sp.y);
        else ctx.lineTo(sp.x, sp.y);
      });
      ctx.stroke();
    }

    ctx.font = '700 10px Inter, sans-serif';
    ctx.textAlign = 'center';
    for (const poi of MAP_POIS) {
      const p = toPx(poi.x, poi.z);
      ctx.fillStyle = poi.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#090b10';
      ctx.fillText(poi.glyph, p.x, p.y + 3.5);
    }

    const cp = toPx(carPos.x, carPos.z);
    ctx.fillStyle = '#eceef2';
    ctx.beginPath();
    ctx.arc(cp.x, cp.y, 5, 0, Math.PI * 2);
    ctx.fill();

    const pp = toPx(px, pz);
    ctx.fillStyle = '#c9a763';
    ctx.beginPath();
    ctx.arc(pp.x, pp.y, 6, 0, Math.PI * 2);
    ctx.fill();

    const wp = this.missions?.getActiveWaypoint?.();
    if (wp) {
      const wpx = toPx(wp.x, wp.z);
      ctx.strokeStyle = '#58b8cc';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(wpx.x, wpx.y, 9, 0, Math.PI * 2);
      ctx.stroke();
    }

    const pin = this._pausePin || this.phone?.getCustomWaypoint?.();
    if (pin) {
      const ip = toPx(pin.x, pin.z);
      ctx.fillStyle = '#e288b4';
      ctx.beginPath();
      ctx.arc(ip.x, ip.y, 6.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  _bindPauseMenu() {
    if (!pauseOverlay) return;

    pauseResumeBtn?.addEventListener('click', () => this._setPauseOpen(false));
    document.querySelectorAll('.pause-tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.activePauseTab = btn.dataset.pauseTab;
        document.querySelectorAll('.pause-tab-btn').forEach((b) => b.classList.toggle('active', b === btn));
        document.querySelectorAll('.pause-panel').forEach((p) => {
          p.classList.toggle('hidden', p.id !== `pause-panel-${this.activePauseTab}`);
        });
        this._refreshPauseUI();
      });
    });

    const wireSlider = (id, key, valId, fmt = (v) => `${v}%`) => {
      const el = document.getElementById(id);
      const valEl = document.getElementById(valId);
      if (!el) return;
      const curRaw = Number(this.audioManager.volumes?.[key] ?? 0.8);
      const curPct = Math.round(curRaw <= 1 ? curRaw * 100 : curRaw);
      el.value = String(curPct);
      if (valEl) valEl.textContent = fmt(el.value);
      el.addEventListener('input', () => {
        const pct = Number(el.value);
        this.audioManager.volumes[key] = Math.max(0, Math.min(1, pct / 100));
        if (valEl) valEl.textContent = fmt(pct);
        this._applyAudioAndSettings();
        this._saveSettings();
      });
    };
    wireSlider('vol-master', 'master', 'vol-master-val');
    wireSlider('vol-sfx', 'sfx', 'vol-sfx-val');
    wireSlider('vol-ambience', 'ambience', 'vol-ambience-val');
    wireSlider('vol-radio', 'radio', 'vol-radio-val');
    wireSlider('vol-voice', 'voice', 'vol-voice-val');

    const sensEl = document.getElementById('cam-sens-slider');
    const sensVal = document.getElementById('cam-sens-val');
    if (sensEl) {
      sensEl.value = String(Math.round((this.cameraSens ?? 1.0) * 100));
      if (sensVal) sensVal.textContent = `${(this.cameraSens ?? 1.0).toFixed(2)}x`;
      sensEl.addEventListener('input', () => {
        this.cameraSens = Number(sensEl.value) / 100;
        if (sensVal) sensVal.textContent = `${this.cameraSens.toFixed(2)}x`;
        this._applyAudioAndSettings();
        this._saveSettings();
      });
    }

    document.querySelectorAll('.quality-seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => this._applyQualityPreset(btn.dataset.qualityPreset));
    });

    document.getElementById('settings-reset-btn')?.addEventListener('click', () => {
      this.audioManager.volumes = { master: 0.85, sfx: 0.9, ambience: 0.72, radio: 0.65, voice: 0.9 };
      this.cameraSens = 1.0;
      this._applyQualityPreset('high');
      this._applyAudioAndSettings();
      this._syncSettingsDom();
      this._saveSettings();
      this._showPauseToast('SETTINGS RESET TO DEFAULTS');
    });

    document.getElementById('map-zoom-in')?.addEventListener('click', () => {
      this.pauseMapZoom = Math.min(4.5, this.pauseMapZoom * 1.35);
      this._renderPauseMap();
    });
    document.getElementById('map-zoom-out')?.addEventListener('click', () => {
      this.pauseMapZoom = Math.max(0.75, this.pauseMapZoom / 1.35);
      this._renderPauseMap();
    });
    document.getElementById('map-reset')?.addEventListener('click', () => {
      const a = this.player?.getActive?.();
      this.pauseMapPan = { x: a?.pivot?.position?.x || 0, z: a?.pivot?.position?.z || 0 };
      this.pauseMapZoom = 1.4;
      this._renderPauseMap();
    });
    document.getElementById('map-clear-pin')?.addEventListener('click', () => {
      this._pausePin = null;
      if (this.phone) this.phone.customPin = null;
      this._renderPauseMap();
    });

    pauseMapCanvas?.addEventListener('click', (e) => {
      const rect = pauseMapCanvas.getBoundingClientRect();
      const scale = Math.min(pauseMapCanvas.width, pauseMapCanvas.height) / (2400 / this.pauseMapZoom);
      const px = ((e.clientX - rect.left) / rect.width) * pauseMapCanvas.width;
      const py = ((e.clientY - rect.top) / rect.height) * pauseMapCanvas.height;
      const wx = Math.round(this.pauseMapPan.x + (px - pauseMapCanvas.width * 0.5) / scale);
      const wz = Math.round(this.pauseMapPan.z + (py - pauseMapCanvas.height * 0.5) / scale);
      this._pausePin = { x: wx, z: wz };
      if (this.phone) this.phone.customPin = { x: wx, z: wz };
      const coordsEl = document.getElementById('pause-map-coords');
      if (coordsEl) coordsEl.textContent = `GPS PIN SET: (${wx}, ${wz})`;
      this._renderPauseMap();
    });
  }

  _closeTopmostModal() {
    if (this.player?.wheelOpen) {
      this._resetTimeScaleImmediate();
      return true;
    }
    if (this.cutscene?.activeChoice) {
      this.cutscene.dismissChoice();
      return true;
    }
    if (this.cutscene?.activeScene) {
      this.cutscene.skip();
      return true;
    }
    if (this.companionAI?.commandMenuOpen) {
      this.companionAI.setCommandMenuOpen?.(false);
      return true;
    }
    if (this.interiors?.isModalOpen || this.interiors?.isOpen) {
      this.interiors.closeModal?.();
      this.interiors.close?.();
      return true;
    }
    if (this.ownership?.isOpen) {
      this.ownership.close();
      return true;
    }
    if (this.phone?.isOpen) {
      this.phone.setOpen(false);
      return true;
    }
    if (this.missions?.menuOpen) {
      this.missions.setMenuOpen(false);
      return true;
    }
    if (this.emoteController?.wheelOpen) {
      this.emoteController.setWheelOpen(false);
      return true;
    }
    if (this.npcInteraction?.isModalOpen) {
      this.npcInteraction.closeModal?.();
      return true;
    }
    if (this.pauseOpen) {
      this._setPauseOpen(false);
      return true;
    }
    return false;
  }

  _triggerFreelanceJobs() {
    if (typeof this.npcInteraction?.openJobsModal === 'function') {
      this.npcInteraction.openJobsModal();
      return;
    }
    if (typeof this.interiors?.openJobsModal === 'function') {
      this.interiors.openJobsModal();
      return;
    }
    if (typeof this.missions?.startFreelanceJob === 'function') {
      this.missions.startFreelanceJob();
      return;
    }
    window.dispatchEvent(new CustomEvent('vice:freelance-jobs'));
    this.dialogue?.startSequence?.(
      [{ speaker: 'RAFAEL', text: 'Freelance contracts synced — check Ocean Diner, Bank Plaza, or [M] Ops for active gigs.' }],
      { autoAdvanceMs: 3000 }
    );
  }

  _bindUI() {
    this._onResize = () => {
      const w = Math.max(1, window.innerWidth);
      const h = Math.max(1, window.innerHeight);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h, true);
      this.atmosphere.resize(w, h);
    };
    window.addEventListener('resize', this._onResize);

    if (typeof ResizeObserver !== 'undefined') {
      this._resizeObserver = new ResizeObserver(() => this._onResize());
      this._resizeObserver.observe(document.documentElement);
    }

    this._onCentralKeyDown = (e) => {
      if (e.code === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (!this._closeTopmostModal()) {
          this._setPauseOpen(true);
        }
        return;
      }

      if (e.code === 'F1') {
        e.preventDefault();
        if (!this.pauseOpen && controlsSheet) {
          controlsSheet.classList.add('visible');
        }
        return;
      }

      if (e.code === 'AltLeft' || e.code === 'AltRight') {
        this._wakeHud(3.5);
      }

      if (e.code === 'KeyC' && (isTypingInField() || this.oceanSwimming?.isSwimming)) {
        e.stopPropagation();
      }
    };

    this._onCentralKeyUp = (e) => {
      if (e.code === 'F1' && controlsSheet) {
        controlsSheet.classList.remove('visible');
      }
    };

    this._onWindowBlur = () => {
      controlsSheet?.classList.remove('visible');
    };

    window.addEventListener('keydown', this._onCentralKeyDown, true);
    window.addEventListener('keyup', this._onCentralKeyUp, true);
    window.addEventListener('blur', this._onWindowBlur);

    qualitySelect.addEventListener('change', () => {
      this._applyQualityPreset(qualitySelect.value);
      qualitySelect.blur();
    });

    qualitySelect.addEventListener('keydown', (e) => {
      if (e.code === 'Space') {
        e.preventDefault();
        e.stopPropagation();
        qualitySelect.blur();
      }
    });

    this._onWantedCooldownEvt = (ev) => {
      const drop = Number(ev?.detail?.stars) || 5;
      if (ev?.detail?.isBedRest === true) {
        this._clearAllWantedStars();
      } else {
        this.wanted?.setWantedLevel?.(Math.max(0, (this.wanted?.stars ?? 0) - drop));
      }
      this._wakeHud(3.5);
    };
    this._onWantedIncreaseEvt = (ev) => {
      const add = Number(ev?.detail?.stars) || 1;
      const cur = this.wanted?.stars ?? 0;
      this.wanted?.setWantedLevel?.(Math.min(5, cur + add));
      this._wakeHud(3.5);
    };
    this._onRespectChangedEvt = (ev) => {
      if (typeof ev?.detail?.total === 'number') {
        this.respect = ev.detail.total;
      }
      this._wakeHud(3.5);
    };
    this._onPassiveIncomeEvt = (ev) => {
      const amount = Number(ev?.detail?.amount ?? ev?.detail?.credits ?? 0);
      if (amount > 0 && !ev?.detail?.credited) this._addCredits(amount);
    };
    this._onChoiceConsequenceEvt = (ev) => {
      const d = ev?.detail || {};
      if (typeof d.creditsDelta === 'number' && d.creditsDelta !== 0) {
        this._addCredits(d.creditsDelta);
      }
      if (d.message) this._showPauseToast(String(d.message));
    };
    this._onWeatherChangeEvt = (ev) => {
      const d = ev?.detail || {};
      const weatherStr = String(d.label || d.weather || this.weatherLabel || 'CLEAR').toUpperCase();
      this.weatherLabel = weatherStr;
      window.__isRaining = Boolean(
        d.isRaining ??
          d.raining ??
          ((d.rainIntensity ?? 0) > 0.05 || /rain|storm/i.test(String(d.weather || d.label || '')))
      );
      this._wakeHud(3.5);
    };

    window.addEventListener('vice:wanted-cooldown', this._onWantedCooldownEvt);
    window.addEventListener('vice:wanted-increase', this._onWantedIncreaseEvt);
    window.addEventListener('vice:respect-changed', this._onRespectChangedEvt);
    window.addEventListener('vice:passive-income', this._onPassiveIncomeEvt);
    window.addEventListener('vice:choice-consequence', this._onChoiceConsequenceEvt);
    window.addEventListener('vice:weather-change', this._onWeatherChangeEvt);

    canvas.addEventListener('dblclick', () => {
      if (!this._isAnyMenuLocked()) {
        this.input.requestPointerLock();
      }
    });
  }

  _isAnyMenuLocked() {
    return Boolean(
      this.pauseOpen ||
        this.phone?.isOpen ||
        this.ownership?.isOpen ||
        this.missions?.menuOpen ||
        this.companionAI?.commandMenuOpen ||
        this.interiors?.isModalOpen ||
        this.interiors?.isOpen ||
        this.npcInteraction?.isModalOpen ||
        this.cutscene?.isActive?.() ||
        window.__viceModalOpen
    );
  }

  _handleGlobalActions() {
    if (isTypingInField() || this.pauseOpen) return;

    if (this.input.consumePress('KeyP')) {
      this.phone.toggle();
      this._wakeHud(3.5);
    }

    if (this.input.consumePress('KeyM')) {
      this.missions.toggleMenu();
      this._wakeHud(3.5);
    }

    if (this.input.consumePress('KeyY')) {
      this.weatherTime?.cycleWeather?.();
      this._wakeHud(3.5);
    }

    if (this.input.consumePress('KeyU')) {
      this._advanceClockHours(3);
    }

    if (this._isAnyMenuLocked()) return;

    const drivingCar = this.vehicle.state === 'driving' || this.vehicle.state === 'entering';
    const pilotingCraft = Boolean(this.aircraftWatercraft?.isPiloting);
    const drivingAny = drivingCar || pilotingCraft;

    // [X] Vehicle Self-Right while driving
    if (drivingCar) {
      this.input.consumePress('KeyR');
      if (this.input.consumePress('KeyX')) {
        if (typeof this.vehicle.selfRight === 'function') {
          this.vehicle.selfRight();
        } else {
          const body = this.vehicle.chassisBody || this.vehicle.body;
          if (body) {
            body.position.y += 1.2;
            body.velocity.set(0, 0, 0);
            body.angularVelocity.set(0, 0, 0);
            body.quaternion.setFromEuler(0, this.vehicle.getYaw(), 0);
            body.wakeUp?.();
          }
        }
      }
    }

    // De-conflicted keys:
    // KeyV -> Camera Mode in vehicle / unconsumed Melee Punch on foot
    if (drivingAny && this.input.consumePress('KeyV')) {
      const modes = ['standard', 'cinematic', 'close'];
      const nextIdx = (modes.indexOf(this.cameraMode) + 1) % modes.length;
      this._setCameraMode(modes[nextIdx]);
    }

    // KeyB -> Emote Wheel
    if (this.input.consumePress('KeyB')) {
      this.emoteController.toggleWheel();
    }

    // KeyJ -> Freelance Jobs
    if (this.input.consumePress('KeyJ')) {
      this._triggerFreelanceJobs();
      this._wakeHud(3.5);
    }

    // KeyG -> Single Companion Menu
    if (typeof this.companionAI?.toggleCommandMenu === 'function' && this.input.consumePress('KeyG')) {
      this.companionAI.toggleCommandMenu();
      this._wakeHud(3.5);
    }

    // Debug wanted cycle on [F8]
    if (this.input.consumePress('F8')) {
      this.wanted.cycleTestStar();
      this._wakeHud(3.5);
    }

    if (this.input.consumePress('KeyE')) {
      const active = this.player.getActive();
      const pos = drivingCar ? this.vehicle.getPosition() : active?.pivot?.position;
      if (!this.ownership.handleInteract(pos)) {
        this.interiors?.handleInteract?.(pos);
      }
      this._wakeHud(3.5);
    }

    if (this.input.consumePress('Tab')) {
      if (drivingCar) {
        const res = this.vehicle.exit();
        if (res && res.driver) {
          res.driver.pivot.position.copy(res.exitPos);
          res.driver.pivot.visible = true;
          res.driver.inVehicle = false;
          res.driver.vel.set(0, 0, 0);
        }
      }
      this.emoteController.cancel();
      const next = this.player.switchCharacter();
      if (this.companionAI && next) {
        this.companionAI.activeCharacter = next.key === 'female' ? 'Lucia' : 'Marcus';
        this.companionAI._refreshHUD?.();
      }
      this.missions.onCharacterSwitch(next);
      this._hasPrevPlayerPos = false;
      this._wakeHud(3.5);
    }

    if (this.input.consumePress('KeyF')) {
      const active = this.player.getActive();
      if (pilotingCraft) {
        const res = this.aircraftWatercraft.exit();
        if (res?.driver) {
          res.driver.inVehicle = false;
          res.driver.vel?.set(0, 0, 0);
          this._hasPrevPlayerPos = false;
        }
      } else if (drivingCar) {
        const res = this.vehicle.exit();
        if (res && res.driver) {
          res.driver.pivot.position.copy(res.exitPos);
          res.driver.pivot.visible = true;
          res.driver.inVehicle = false;
          res.driver.vel.set(0, 0, 0);
          this._hasPrevPlayerPos = false;
        }
      } else if (!this._hijackingInProgress && this.vehicle.state === 'on_foot' && this.vehicle.isNear(active.pivot.position, 4.5)) {
        this.emoteController.cancel(active);
        active.inVehicle = true;
        this.vehicle.enter(active);
        this.player.camYaw = this.vehicle.getYaw() + Math.PI;
      } else {
        const nearCraft = this.aircraftWatercraft?.findNearestCraft?.(active.pivot.position, 5.5);
        if (nearCraft) {
          this.emoteController.cancel(active);
          active.inVehicle = true;
          this.aircraftWatercraft.enter(nearCraft, active);
        } else {
          const hijackCar = this.traffic?.findNearestHijackable?.(active.pivot.position, 4.8);
          if (
            hijackCar &&
            !this._hijackingInProgress &&
            this.vehicle.state === 'on_foot' &&
            !(this.vehicle._enterExitCooldown > 0)
          ) {
            const info = this.traffic.peekHijackInfo?.(hijackCar) || {
              url: hijackCar.url || hijackCar.modelUrl,
              position: hijackCar.root?.position?.clone?.(),
              yaw: hijackCar.root?.rotation?.y ?? hijackCar.yaw ?? 0,
            };
            const url = info?.url;
            const pos = info?.position;
            const yaw = info?.yaw ?? 0;
            if (url && pos) {
              this._hijackingInProgress = true;
              this.emoteController.cancel(active);
              this.vehicle
                .hijackVehicleModel(url, pos, yaw, active)
                .then((ok) => {
                  if (ok) {
                    this.traffic.consumeVehicleForHijack(hijackCar);
                    active.inVehicle = true;
                    this.player.camYaw = this.vehicle.getYaw() + Math.PI;
                  }
                })
                .catch(() => {})
                .finally(() => {
                  this._hijackingInProgress = false;
                });
            }
          }
        }
      }
      this._wakeHud(3.5);
    }

    if (this.input.consumePress('KeyL')) {
      if (pilotingCraft) {
        this.aircraftWatercraft?.toggleSearchlight?.();
      } else if (drivingAny || this.vehicle.state === 'on_foot') {
        const on = this.vehicle.toggleHeadlights();
        lightsInd.classList.toggle('on', on);
      }
    }

    if (this.input.consumePress('KeyO')) {
      paintInd.textContent = this.vehicle.cyclePaint();
    }
  }

  _updateHUD(dt = 0.016) {
    const active = this.player.getActive();
    const carPos = this.vehicle.getPosition(this._tmpCarPos);
    const driving = this.vehicle.state === 'driving' || this.vehicle.state === 'entering';
    const nearCar = !driving && this.vehicle.state === 'on_foot' && this.vehicle.isNear(active.pivot.position, 4.5);

    const focusPos = driving ? carPos : active.pivot.position;
    const regionName = this._getRegionAt(focusPos.x, focusPos.z);
    const clockStr = this._formatClock24();
    const weatherStr = this.weatherTime?.getWeatherLabel?.() || this.weatherLabel;

    if (this._lastRegionSnap && regionName !== this._lastRegionSnap) {
      this._wakeHud(3.5);
    }
    this._lastRegionSnap = regionName;

    const nextModeText = `${regionName} · ${clockStr} · ${weatherStr}`;
    if (nextModeText !== this._lastHudMode) {
      this._lastHudMode = nextModeText;
      hudMode.textContent = nextModeText;
      this.phone?.setStatusInfo({ clockText: clockStr, regionText: regionName });
    }

    // Update top-center borderless mission distance readout cleanly
    if (missionObjectiveDist) {
      const wp = this.missions?.getActiveWaypoint?.();
      const distText = wp ? `· ${Math.round(Math.hypot(wp.x - focusPos.x, wp.z - focusPos.z))}m` : '';
      if (distText !== this._lastObjDistText) {
        this._lastObjDistText = distText;
        missionObjectiveDist.textContent = distText;
      }
    }

    speedoCard.classList.toggle('hidden', !driving || this.phone?.isOpen);
    if (driving) {
      const spd = String(this.vehicle.speedKmh);
      if (spd !== this._lastSpeedText) {
        this._lastSpeedText = spd;
        speedVal.textContent = spd;
      }
      if (this.vehicle.gear !== this._lastGearText) {
        this._lastGearText = this.vehicle.gear;
        gearVal.textContent = this.vehicle.gear;
      }
    }

    // 4-second boot fade for whisper-quiet [?] Controls hint
    if (!this._controlsHintFaded && controlsHintPill) {
      this._controlsHintTimer -= dt;
      if (this._controlsHintTimer <= 0) {
        this._controlsHintFaded = true;
        controlsHintPill.classList.add('faded');
      }
    }

    // Ghost HUD Dynamic Cores: fade completely to opacity 0 during peaceful roaming
    const hpNow = this.combat?.health ?? 100;
    if (hpNow < this._lastHealthSnap - 0.5 || hpNow < 100) {
      this._wakeHud(3.5);
    }
    this._lastHealthSnap = hpNow;

    if (this.credits !== this._lastCreditsSnap) {
      this._lastCreditsSnap = this.credits;
      this._wakeHud(3.5);
    }

    const moveAxes = this.input.getMoveAxes();
    const isMoving = Math.abs(moveAxes.x) > 0.05 || Math.abs(moveAxes.y) > 0.05;
    const isSprinting =
      !driving &&
      isMoving &&
      Boolean(
        active?.isSprinting ||
          this.input.isDown('ShiftLeft') ||
          this.input.isDown('ShiftRight')
      );

    if (sprintStaminaWrap) {
      sprintStaminaWrap.classList.toggle('active', isSprinting);
      if (sprintStaminaLine && this.combat) {
        sprintStaminaLine.style.width = `${Math.round(this.combat.stamina)}%`;
      }
    }

    const isCombating =
      this.input.isDown('Mouse0') ||
      this.input.isDown('Mouse2') ||
      Boolean(this.combat?.isAiming) ||
      Boolean(this.combat?.isFiring) ||
      Boolean(this.player?.wheelOpen) ||
      (this.wanted?.stars || 0) > 0 ||
      this.input.isDown('AltLeft') ||
      this.input.isDown('AltRight');

    if (driving || isCombating || isSprinting) {
      this._wakeHud(3.5);
    } else {
      this._hudActivityTimer = Math.max(0, this._hudActivityTimer - dt);
    }

    const shouldFade =
      this._hudActivityTimer <= 0 &&
      hpNow >= 100 &&
      (this.wanted?.stars || 0) === 0 &&
      !isCombating &&
      !this._isAnyMenuLocked();
    if (shouldFade !== this._hudFaded) {
      this._hudFaded = shouldFade;
      hud.classList.toggle('hud-peaceful-fade', shouldFade);
    }

    let activePrompt = null;
    const ownPrompt = this.ownership?.getPrompt(focusPos);
    const intPrompt = this.interiors?.getPrompt ? this.interiors.getPrompt(focusPos) : null;
    const nearCraft = !driving && this.aircraftWatercraft?.findNearestCraft?.(active.pivot.position, 5.5);

    window.__viceInteriorPromptActive = Boolean(ownPrompt || intPrompt);

    if (nearCar) {
      activePrompt = { key: 'F', text: 'DRIVE SUPERCAR' };
    } else if (nearCraft) {
      activePrompt = { key: 'F', text: `BOARD ${String(nearCraft.kind || 'CRAFT').toUpperCase()}` };
    } else if (ownPrompt) {
      activePrompt = ownPrompt;
    } else if (intPrompt) {
      activePrompt = typeof intPrompt === 'string' ? { key: 'E', text: intPrompt } : intPrompt;
    } else if (this.npcInteraction?.getPrompt) {
      const npcPrompt = this.npcInteraction.getPrompt();
      if (npcPrompt) {
        activePrompt = typeof npcPrompt === 'string' ? { key: 'E', text: npcPrompt } : npcPrompt;
      }
    }

    const promptSig = activePrompt ? `${activePrompt.key || 'E'}|${activePrompt.text}` : '';
    if (promptSig !== this._lastPromptKey) {
      this._lastPromptKey = promptSig;
      if (activePrompt) {
        if (promptKey) promptKey.textContent = activePrompt.key || 'E';
        promptText.textContent = activePrompt.text;
        promptPill.classList.remove('hidden');
      } else {
        promptPill.classList.add('hidden');
      }
    }

    if (this._minimapFrame++ % 2 === 0) {
      this._renderMinimap(active, carPos, driving);
    }
  }

  _updateGpsRoute(fx, fz, target) {
    if (!target) {
      this._gpsRouteCache = null;
      this._gpsRouteKey = '';
      if (gpsTurnPill) gpsTurnPill.classList.add('hidden');
      return null;
    }

    const key = `${Math.round(fx / 12)}|${Math.round(fz / 12)}|${Math.round(target.x)}|${Math.round(target.z)}`;
    if (key !== this._gpsRouteKey) {
      this._gpsRouteKey = key;
      this._gpsRouteCache = findRoadRoute(fx, fz, target.x, target.z);
    }

    if (gpsTurnPill && this._gpsRouteCache && this._gpsRouteCache.length >= 2) {
      const nextPt =
        this._gpsRouteCache.length > 2
          ? this._gpsRouteCache[1]
          : this._gpsRouteCache[this._gpsRouteCache.length - 1];
      const dx = nextPt.x - fx;
      const dz = nextPt.z - fz;
      const totalDist = Math.round(Math.hypot(target.x - fx, target.z - fz));
      const active = this.player?.getActive?.();
      const driving = this.vehicle?.state === 'driving' || this.vehicle?.state === 'entering';
      const playerYaw = driving ? this.vehicle.getYaw() : (active?.yaw || 0);
      const targetYaw = Math.atan2(dx, dz);
      let rel = targetYaw - playerYaw;
      while (rel > Math.PI) rel -= Math.PI * 2;
      while (rel < -Math.PI) rel += Math.PI * 2;

      let arrow = '↑';
      if (Math.abs(rel) > 2.35) arrow = '↺';
      else if (rel > 0.55) arrow = '↰';
      else if (rel < -0.55) arrow = '↱';

      gpsTurnPill.textContent = `${arrow} ${totalDist}m`;
      gpsTurnPill.classList.remove('hidden');
    }

    return this._gpsRouteCache;
  }

  _renderMinimap(active, carPos, driving) {
    const w = minimapCanvas.width;
    const h = minimapCanvas.height;
    const cx = w * 0.5;
    const cy = h * 0.55;

    const spd = driving ? Math.abs(this.vehicle.speedKmh || 0) : 0;
    const targetZoom = THREE.MathUtils.clamp(0.76 - (spd / 260) * 0.4, 0.34, 0.78);
    this._radarZoom += (targetZoom - this._radarZoom) * 0.14;
    const scale = this._radarZoom;

    const focus = driving ? carPos : active.pivot.position;
    const headingYaw = driving ? this.vehicle.getYaw() : active.yaw;
    let diffYaw = headingYaw - this._radarYaw;
    while (diffYaw > Math.PI) diffYaw -= Math.PI * 2;
    while (diffYaw < -Math.PI) diffYaw += Math.PI * 2;
    this._radarYaw += diffYaw * 0.18;

    const wp = this.missions.getActiveWaypoint();
    const phonePin = this.phone?.getCustomWaypoint?.();
    const activeTarget = phonePin || wp;
    const gpsRoute = this._updateGpsRoute(focus.x, focus.z, activeTarget);

    if (minimapCompass) {
      const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
      const deg = (((-this._radarYaw + Math.PI) * 180) / Math.PI) % 360;
      const idx = Math.round(((deg + 360) % 360) / 45) % 8;
      minimapCompass.textContent = dirs[idx];
    }

    mmCtx.clearRect(0, 0, w, h);
    mmCtx.fillStyle = '#0d1118';
    mmCtx.fillRect(0, 0, w, h);

    mmCtx.save();
    mmCtx.translate(cx, cy);
    mmCtx.rotate(this._radarYaw - Math.PI);
    mmCtx.translate(-focus.x * scale, -focus.z * scale);

    const sx = (wx) => wx * scale;
    const sz = (wz) => wz * scale;

    mmCtx.fillStyle = '#113c57';
    mmCtx.fillRect(sx(WORLD.waterlineX), sz(-1250), 1300 * scale, 2500 * scale);
    mmCtx.fillStyle = 'rgba(218, 190, 148, 0.25)';
    mmCtx.fillRect(
      sx(WORLD.boardwalkOuterX),
      sz(-1250),
      (WORLD.waterlineX - WORLD.boardwalkOuterX) * scale,
      2500 * scale
    );

    mmCtx.fillStyle = '#7e5c3c';
    for (const pz of [-168, -195, -222, -249]) {
      mmCtx.fillRect(sx(54), sz(pz) - 2.5, 88 * scale, 5);
    }

    mmCtx.fillStyle = 'rgba(201, 167, 99, 0.16)';
    mmCtx.fillRect(sx(-205), sz(-24), 46 * scale, 48 * scale);

    mmCtx.strokeStyle = '#2b3140';
    mmCtx.lineCap = 'round';
    mmCtx.lineJoin = 'round';
    mmCtx.lineWidth = Math.max(4, 15 * scale);
    mmCtx.beginPath();
    for (const [a, b] of ROAD_EDGES) {
      mmCtx.moveTo(sx(ROAD_NODES[a].x), sz(ROAD_NODES[a].z));
      mmCtx.lineTo(sx(ROAD_NODES[b].x), sz(ROAD_NODES[b].z));
    }
    mmCtx.stroke();

    mmCtx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    mmCtx.lineWidth = 1;
    mmCtx.beginPath();
    for (const [a, b] of ROAD_EDGES) {
      mmCtx.moveTo(sx(ROAD_NODES[a].x), sz(ROAD_NODES[a].z));
      mmCtx.lineTo(sx(ROAD_NODES[b].x), sz(ROAD_NODES[b].z));
    }
    mmCtx.stroke();

    if (gpsRoute && gpsRoute.length >= 2) {
      mmCtx.strokeStyle = phonePin ? '#e288b4' : '#58b8cc';
      mmCtx.lineWidth = 3.0;
      mmCtx.beginPath();
      gpsRoute.forEach((pt, idx) => {
        if (idx === 0) mmCtx.moveTo(sx(pt.x), sz(pt.z));
        else mmCtx.lineTo(sx(pt.x), sz(pt.z));
      });
      mmCtx.stroke();
    }

    mmCtx.font = '700 8px Inter, sans-serif';
    mmCtx.textAlign = 'center';
    for (const poi of MAP_POIS) {
      const px = sx(poi.x);
      const pz = sz(poi.z);
      mmCtx.fillStyle = poi.color;
      mmCtx.beginPath();
      mmCtx.arc(px, pz, 5.2, 0, Math.PI * 2);
      mmCtx.fill();
      mmCtx.fillStyle = '#090b10';
      mmCtx.fillText(poi.glyph, px, pz + 2.8);
    }

    mmCtx.fillStyle = 'rgba(238, 240, 244, 0.65)';
    for (const tv of this.traffic.vehicles) {
      mmCtx.fillRect(sx(tv.root.position.x) - 1.5, sz(tv.root.position.z) - 1.5, 3, 3);
    }

    const policeRed = Math.floor(this.elapsed * 8) % 2 === 0;
    for (const pc of this.wanted.cruisers) {
      const pcx = sx(pc.root.position.x);
      const pcz = sz(pc.root.position.z);
      const pYaw = pc.root.rotation?.y ?? pc.yaw ?? 0;

      mmCtx.save();
      mmCtx.translate(pcx, pcz);
      mmCtx.rotate(-pYaw + Math.PI * 0.5);
      mmCtx.fillStyle = policeRed ? 'rgba(224, 79, 95, 0.24)' : 'rgba(74, 142, 242, 0.24)';
      mmCtx.beginPath();
      mmCtx.moveTo(0, 0);
      mmCtx.arc(0, 0, 32 * scale, -0.45, 0.45);
      mmCtx.closePath();
      mmCtx.fill();
      mmCtx.restore();

      mmCtx.fillStyle = policeRed ? '#e04f5f' : '#4a8ef2';
      mmCtx.beginPath();
      mmCtx.arc(pcx, pcz, 3.6, 0, Math.PI * 2);
      mmCtx.fill();
    }

    if (wp) {
      mmCtx.strokeStyle = '#c9a763';
      mmCtx.lineWidth = 1.8;
      mmCtx.beginPath();
      mmCtx.arc(sx(wp.x), sz(wp.z), 5.8, 0, Math.PI * 2);
      mmCtx.stroke();
      mmCtx.fillStyle = '#eceef2';
      mmCtx.beginPath();
      mmCtx.arc(sx(wp.x), sz(wp.z), 2.5, 0, Math.PI * 2);
      mmCtx.fill();
    }

    if (phonePin) {
      mmCtx.fillStyle = '#e288b4';
      mmCtx.beginPath();
      mmCtx.arc(sx(phonePin.x), sz(phonePin.z), 4.4, 0, Math.PI * 2);
      mmCtx.fill();
    }

    for (const ch of this.player.getAll()) {
      if (ch === active) continue;
      mmCtx.fillStyle = ch.accentColor;
      mmCtx.beginPath();
      mmCtx.arc(sx(ch.pivot.position.x), sz(ch.pivot.position.z), 3.6, 0, Math.PI * 2);
      mmCtx.fill();
    }

    mmCtx.fillStyle = '#eceef2';
    mmCtx.beginPath();
    mmCtx.arc(sx(carPos.x), sz(carPos.z), 3.6, 0, Math.PI * 2);
    mmCtx.fill();

    mmCtx.restore();

    mmCtx.save();
    mmCtx.translate(cx, cy);
    mmCtx.fillStyle = active.accentColor;
    mmCtx.beginPath();
    mmCtx.moveTo(0, -6.5);
    mmCtx.lineTo(4.4, 4.5);
    mmCtx.lineTo(0, 2.1);
    mmCtx.lineTo(-4.4, 4.5);
    mmCtx.closePath();
    mmCtx.fill();
    mmCtx.restore();
  }

  _tick = (now) => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this._tick);

    const rawDt = Math.min(Math.max((now - this.lastTime) * 0.001, 0.001), 0.1);
    this.lastTime = now;
    const dt = Math.min(rawDt, 0.05);
    this.fpsFrames++;
    this.fpsAccum += rawDt;
    if (this.fpsAccum >= 0.45) {
      this.currentFps = Math.round(this.fpsFrames / this.fpsAccum);
      if (fpsCounter) fpsCounter.textContent = `${this.currentFps} FPS`;
      this.fpsFrames = 0;
      this.fpsAccum = 0;
    }
    try {

    this._updateVirtualPointLightPool();
    this._handleGlobalActions();

    if (this.pauseOpen) {
      window.__viceMenuLocked = true;
      this.input.clearJustPressed();
      return;
    }

    const timeScale = Math.max(0.15, Math.min(1.5, window.__viceTimeScale ?? 1.0));
    const worldDt = dt * timeScale;
    this.elapsed += dt;
    this.saveSystem?.tickAutosave?.(dt, this);

    if (this.weatherTime && typeof this.weatherTime.hour === 'number') {
      this.clockHours = this.weatherTime.hour;
    } else {
      this.clockHours = (this.clockHours + worldDt / 30) % 24;
    }

    const cutsceneWasActive = this.cutscene.isActive();
    this.cutscene.update(dt, this.input);

    const dialogueWasOpen = this.dialogue.isActive();
    this.dialogue.update(dt, this.input);

    const anyMenuLocked = this._isAnyMenuLocked();
    window.__viceMenuLocked = anyMenuLocked;

    const suppressJump =
      this.dialogue.shouldSuppressJump() ||
      this.cutscene.isActive() ||
      cutsceneWasActive ||
      dialogueWasOpen ||
      anyMenuLocked;
    const cameraLocked = this.dialogue.isCutsceneLocked() || this.cutscene.isActive();
    this.player.cameraLocked = cameraLocked;

    if (!cameraLocked && !anyMenuLocked && !this.aircraftWatercraft?.isPiloting) {
      const carInput = suppressJump
        ? {
            getMoveAxes: () => this.input.getMoveAxes(),
            isDown: (code) => (code === 'Space' ? false : this.input.isDown(code)),
          }
        : this.input;
      this.vehicle.applyControls(carInput, dt);
    }

    this.physicsAccum = Math.min(this.physicsAccum + worldDt, FIXED_STEP * MAX_SUBSTEPS);
    let steps = 0;
    while (this.physicsAccum >= FIXED_STEP && steps < MAX_SUBSTEPS) {
      this.physicsWorld.step(FIXED_STEP);
      this.physicsAccum -= FIXED_STEP;
      steps++;
    }
    if (steps >= MAX_SUBSTEPS) {
      this.physicsAccum = 0;
    }
    this.vehicle.syncVisuals();

    const drivingCar = this.vehicle.state === 'driving' || this.vehicle.state === 'entering';
    const pilotingCraft = Boolean(this.aircraftWatercraft?.isPiloting);
    const driving = drivingCar || pilotingCraft;

    const playerInput = suppressJump
      ? {
          getMoveAxes: () => this.input.getMoveAxes(),
          isDown: (code) => (code === 'Space' ? false : this.input.isDown(code)),
          consumePress: (code) =>
            code === 'Space' || (driving && code === 'KeyR') ? false : this.input.consumePress(code),
          consumeMouseDelta: () => this.input.consumeMouseDelta(),
          consumeWheelDelta: () => this.input.consumeWheelDelta(),
        }
      : driving
        ? {
            getMoveAxes: () => this.input.getMoveAxes(),
            isDown: (code) => this.input.isDown(code),
            consumePress: (code) => (code === 'KeyR' ? false : this.input.consumePress(code)),
            consumeMouseDelta: () => this.input.consumeMouseDelta(),
            consumeWheelDelta: () => this.input.consumeWheelDelta(),
          }
        : this.input;

    this.player.update(dt, playerInput, this.vehicle);
    this.vehicle.syncDriverPose?.();

    const active = this.player.getActive();
    this.emoteController.update(dt, active, anyMenuLocked ? null : this.input);

    const carPos = this.vehicle.getPosition(this._tmpCarPos);
    const playerWorldPos = pilotingCraft
      ? this.aircraftWatercraft.getPosition(this._tmpFocus)
      : drivingCar
        ? carPos
        : active.pivot.position;

    if (this._sleepFrame++ % 10 === 0) {
      this._updatePhysicsSleep(playerWorldPos);
    }

    if (this.renderer.shadowMap) {
      const q = qualitySelect.value;
      const mod = q === 'high' ? 2 : q === 'medium' ? 4 : 8;
      this.renderer.shadowMap.autoUpdate = false;
      this.renderer.shadowMap.needsUpdate = this._shadowFrame++ % 2 === 0;
    }

    this._chunkAccum += dt;
    if (this._chunkAccum >= 0.25) {
      this._chunkAccum = 0;
      this._updateRegionChunkCulling(playerWorldPos);
    }

    if (!driving && active) {
      if (this._hasPrevPlayerPos) {
        this._tmpPlayerVel.copy(active.pivot.position).sub(this._prevPlayerPos).divideScalar(dt);
      } else {
        this._tmpPlayerVel.copy(active.vel || this._tmpPlayerVel.set(0, 0, 0));
      }
      if (active.vel) {
        this._tmpPlayerVel.y = active.vel.y;
      }
      this._prevPlayerPos.copy(active.pivot.position);
      this._hasPrevPlayerPos = true;
    } else {
      this._tmpPlayerVel.set(0, 0, 0);
      this._hasPrevPlayerPos = false;
    }

    const isGrounded = active?.grounded !== undefined ? active.grounded : true;
    const waterDepth =
      !driving && active
        ? this.city.getWaterDepthAt(active.pivot.position.x, active.pivot.position.z)
        : 0;
    const justLandedInWater =
      !driving &&
      waterDepth > 0.02 &&
      ((!this._wasPlayerGrounded && isGrounded) || this._tmpPlayerVel.y < -2.2);
    this._wasPlayerGrounded = isGrounded;

    this._crowdAccum += dt;
    if (this._crowdAccum >= 0.025) {
      const cDt = this._crowdAccum;
      this._crowdAccum = 0;
      this.crowd.update(cDt, {
        crosswalkGreen: this.city.crosswalkGreen,
        playerPos: active.inVehicle ? null : active.pivot.position,
        cameraPos: this.camera.position,
        carPos,
      });
    }

    if (this.wildlife) {
      this._wildlifeAccum += dt;
      if (this._wildlifeAccum >= 0.035) {
        const wDt = this._wildlifeAccum;
        this._wildlifeAccum = 0;
        this.wildlife.update?.(wDt, this.elapsed, {
          playerPos: playerWorldPos,
          cameraPos: this.camera.position,
        });
      }
    }

    if (this.npcInteraction) {
      this._npcAccum += dt;
      if (this._npcAccum >= 0.024) {
        const nDt = this._npcAccum;
        this._npcAccum = 0;
        this.npcInteraction.update?.(nDt, this.elapsed, {
          input: anyMenuLocked ? null : this.input,
          player: active,
          playerPos: playerWorldPos,
          inVehicle: driving,
          vehicle: this.vehicle,
          driving,
          cameraPos: this.camera.position,
          consumePress: (code) => (anyMenuLocked ? false : this.input.consumePress(code)),
          isDown: (code) => (anyMenuLocked ? false : this.input.isDown(code)),
        });
      }
    }

    if (this.billboards) {
      this._billboardAccum += dt;
      if (this._billboardAccum >= 0.05) {
        const bDt = this._billboardAccum;
        this._billboardAccum = 0;
        this.billboards.update?.(bDt, this.elapsed, {
          playerPos: playerWorldPos,
          nightFactor: this.weatherTime?.nightFactor ?? 0.35,
          weather: this.weatherTime?.targetWeather ?? 'clear',
          weatherLabel: this.weatherTime?.getWeatherLabel?.() ?? this.weatherLabel,
          wantedLevel: this.wanted?.stars ?? 0,
          formattedTime: this._formatClock24(),
        });
      }
    }

    this.ownership.update(dt, this.elapsed);

    this.interiors?.update?.(dt, this.elapsed, {
      playerPos: playerWorldPos,
      playerController: this.player,
      input: anyMenuLocked ? null : this.input,
      onCreditsChange: (delta) => this._addCredits(delta),
      onHeal: (hp = 100, armorDelta = 0, staminaDelta = 100, fromBed = false) => {
        if (this.combat) {
          this.combat.health = Math.min(100, this.combat.health + Math.max(0, Number(hp) || 0));
          if (armorDelta > 0) {
            this.combat.armor = Math.min(100, this.combat.armor + armorDelta);
          }
          this.combat.stamina = Math.min(100, this.combat.stamina + Math.max(0, Number(staminaDelta) || 0));
          this.combat._emitSurvival?.();
          this.combat._refreshHUD?.();
        }
        if (fromBed) this._clearAllWantedStars();
        this._wakeHud(3.5);
        this._syncStatusHUD();
      },
      onRest: () => {
        if (this.combat) {
          this.combat.health = 100;
          this.combat.stamina = 100;
          this.combat.energy = 100;
        }
        this._clearAllWantedStars();
        this._wakeHud(3.5);
        this._syncStatusHUD();
      },
      onWeaponPurchase: (weaponName, cost = 0, item = null) => {
        if (cost > 0 && this.credits < cost) return false;
        if (cost > 0) this._addCredits(-cost);
        this.combat?.unlockWeapon?.(weaponName, item?.ammo ?? 60);
        return true;
      },
      onWantedIncrease: (stars = 1) => {
        const cur = this.wanted?.stars ?? 0;
        this.wanted?.setWantedLevel?.(Math.min(5, cur + stars));
      },
      onWantedCooldown: (stars = 1, isBedRest = false) => {
        if (isBedRest === true) this._clearAllWantedStars();
        else this.wanted?.setWantedLevel?.(Math.max(0, (this.wanted?.stars ?? 0) - stars));
      },
      onOutfitCleaned: () => {
        const nextRespect = (window.__viceRespect || 0) + 15;
        window.__viceRespect = nextRespect;
        window.dispatchEvent(new CustomEvent('vice:respect-changed', { detail: { delta: 15, total: nextRespect } }));
        this._syncStatusHUD();
      },
    });

    this.weatherTime?.update?.(dt, this.elapsed, playerWorldPos, this.camera);

    const rainIntensity =
      this.weatherTime?.rainIntensity ?? (window.__isRaining ? 0.85 : 0);
    window.__isRaining =
      rainIntensity > 0.05 || /rain|storm/i.test(String(this.weatherTime?.targetWeather || ''));

    this.oceanSwimming?.update?.(dt, this.elapsed);

    this.aircraftWatercraft?.update?.(dt, this.elapsed, {
      input: anyMenuLocked ? null : this.input,
      playerPos: playerWorldPos,
      inVehicle: drivingCar,
    });

    const isSwimming = Boolean(this.oceanSwimming?.isSwimming);
    const companionAllowed = !anyMenuLocked && !isTypingInField() && !isSwimming;
    const companionInput = companionAllowed
      ? {
          getMoveAxes: () => this.input.getMoveAxes(),
          isDown: (code) => (code === 'KeyC' ? false : this.input.isDown(code)),
          consumePress: (code) => {
            if (code === 'KeyC') return false;
            return this.input.consumePress(code);
          },
          consumeMouseDelta: () => this.input.consumeMouseDelta(),
          consumeWheelDelta: () => this.input.consumeWheelDelta(),
        }
      : null;

    this.companionAI?.update?.(dt, this.elapsed, {
      input: companionInput,
      playerPos: playerWorldPos,
      playerYaw: active.yaw,
      playerController: this.player,
      vehiclePhysics: this.vehicle,
      aircraftSystem: this.aircraftWatercraft,
      wantedSystem: this.wanted,
      crowdManager: this.crowd,
      isSwimming,
      isDowned: (this.combat?.health ?? 100) <= 0,
      onRevive: (hp) => {
        if (this.combat) {
          this.combat.health = Math.max(this.combat.health, hp);
        }
        this._syncStatusHUD();
      },
    });

    this.traffic.update(worldDt, {
      crosswalkGreen: this.city.crosswalkGreen,
      playerCarPos: carPos,
      playerPos: active.inVehicle ? null : active.pivot.position,
      obstacles: this._allObstacles,
      boxObstacles: this._allBoxObstacles,
      groundSampler: this._groundSampler,
    });
    for (const npc of this.crowd?.npcs || []) {
      if (!npc.pivot) continue;
      const dx = npc.pivot.position.x - playerWorldPos.x;
      const dz = npc.pivot.position.z - playerWorldPos.z;
      npc.pivot.visible = dx * dx + dz * dz <= 100 * 100;
    }
    for (const car of this.traffic?.vehicles || []) {
      if (!car.root) continue;
      const dx = car.root.position.x - playerWorldPos.x;
      const dz = car.root.position.z - playerWorldPos.z;
      car.root.visible = dx * dx + dz * dz <= 135 * 135;
    }

    this.wanted.update(worldDt, {
      playerPos: playerWorldPos,
    });

    this.missions.update(dt, this.input);

    this.city.update(dt, this.elapsed, {
      playerPos: active?.pivot?.position || null,
      playerVel: this._tmpPlayerVel,
      inVehicle: driving,
      carPos,
      justLandedInWater,
    });
    this.districts.update(dt, this.elapsed);
    this.regionManager?.update?.(dt, this.elapsed, playerWorldPos);

    this._tmpFocus.copy(playerWorldPos);
    this.atmosphere.update(this.elapsed, this._tmpFocus);
    this._tightenShadowFrustum(OCEAN_DRIVE_SHADOW_EXTENT);

    this.audioManager?.updateListener?.(this.camera);
    const isUnderwater = Boolean(this.oceanSwimming?.isUnderwater);
    const submergeDepth = this.oceanSwimming?.submergeDepth || 0;
    this.audioManager?.setUnderwater?.(isUnderwater, submergeDepth);

    const distToWater = Math.max(0, WORLD.waterlineX - playerWorldPos.x);
    const oceanProximity = Math.max(0.05, Math.min(1, 1 - distToWater / 260));
    const indoorOcclusion = this.weatherTime?.indoorOcclusion ?? 0;
    const windStrength = this.weatherTime?.windStrength ?? (window.__isRaining ? 0.65 : 0.25);
    this.audioManager?.updateAmbience?.({
      rainIntensity,
      windStrength,
      oceanProximity,
      indoorOcclusion,
      elapsed: this.elapsed,
    });

    this.atmosphere.render();

    this.input.clearJustPressed();
    this._updateHUD(dt);

    } catch (error) {
      console.error('[OceanDrive] Frame update recovered:', error);
    }
  };

  dispose() {
    this.disposed = true;
    clearTimeout(this._secondaryStreamTimer);
    cancelAnimationFrame(this.rafId);
    clearTimeout(this._toastTimer);
    clearTimeout(this._warmUpTimer);
    if (this._warmUpIdleId && typeof window.cancelIdleCallback === 'function') {
      window.cancelIdleCallback(this._warmUpIdleId);
    }
    window.removeEventListener('resize', this._onResize);
    window.removeEventListener('keydown', this._onCentralKeyDown, true);
    window.removeEventListener('keyup', this._onCentralKeyUp, true);
    window.removeEventListener('blur', this._onWindowBlur);
    window.removeEventListener('vice:wanted-cooldown', this._onWantedCooldownEvt);
    window.removeEventListener('vice:wanted-increase', this._onWantedIncreaseEvt);
    window.removeEventListener('vice:respect-changed', this._onRespectChangedEvt);
    window.removeEventListener('vice:passive-income', this._onPassiveIncomeEvt);
    window.removeEventListener('vice:choice-consequence', this._onChoiceConsequenceEvt);
    window.removeEventListener('vice:weather-change', this._onWeatherChangeEvt);
    this.audioManager?.dispose?.();
    this._resizeObserver?.disconnect();
    for (const light of this._virtualLightPool) {
      if (light.parent) light.parent.remove(light);
    }
    this._virtualLightPool.length = 0;
    this.input?.dispose();
    this.phone?.dispose();
    this.ownership?.dispose();
    this.cutscene?.dispose();
    this.missions?.dispose();
    this.dialogue?.dispose();
    this.wanted?.dispose();
    this.traffic?.dispose();
    this.npcInteraction?.dispose?.();
    this.companionAI?.dispose?.();
    this.aircraftWatercraft?.dispose?.();
    this.oceanSwimming?.dispose?.();
    this.billboards?.dispose?.();
    this.interiors?.dispose?.();
    this.weatherTime?.dispose?.();
    this.emoteController?.dispose?.();
    this.crowd?.dispose?.();
    this.combat?.dispose?.();
    this.player?.dispose?.();
    this.vehicle?.dispose();
    this.regionManager?.dispose?.();
    this.districts?.dispose();
    this.city?.dispose();
    this.atmosphere?.dispose();

    // Release shared character rig & vehicle asset caches
    disposeCarAssetCache?.();

    const disposeCharacterRigCacheFn =
      AutoRigLoader.disposeCharacterRigCache ||
      resolveNamedFn('disposeCharacterRigCache');
    disposeCharacterRigCacheFn?.();

    this.renderer?.dispose();
  }
}

let activeGame = null;
function boot() {
  if (activeGame) activeGame.dispose();
  errorOverlay.classList.add('hidden');
  loadingOverlay.classList.remove('hidden');
  activeGame = new OceanDriveGame();
  activeGame.init();
}

retryBtn.addEventListener('click', boot);
window.addEventListener('beforeunload', () => activeGame?.dispose());
boot();
