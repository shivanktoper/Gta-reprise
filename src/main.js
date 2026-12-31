
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { WORLD } from './world/WorldLayout.js';
import { InputManager } from './core/InputManager.js';
import { AtmospherePipeline } from './graphics/AtmospherePipeline.js';
import { CityBuilder } from './world/CityBuilder.js';
import { DistrictExpander } from './world/DistrictExpander.js';
import { applyAnimationSet, loadAnimationSet, loadCharacterRig } from './characters/AutoRigLoader.js';
import { PlayerController } from './characters/PlayerController.js';
import { CrowdManager } from './characters/CrowdManager.js';
import { EmoteController } from './characters/EmoteController.js';
import { VehiclePhysics } from './vehicles/VehiclePhysics.js';
import { TrafficManager } from './vehicles/TrafficManager.js';
import { WantedSystem } from './systems/WantedSystem.js';
import { OwnershipSystem } from './systems/OwnershipSystem.js';
import { DialogueSystem } from './ui/DialogueSystem.js';
import { CinematicCutsceneSystem } from './ui/CinematicCutsceneSystem.js';
import { MissionManager } from './systems/MissionManager.js';
import { PhoneSystem } from './ui/PhoneSystem.js';

// Stage 8-10 optional modules resolved cleanly across known directories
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
    './characters/CompanionAI.js',
    './systems/CompanionAI.js',
    './systems/CombatSystem.js',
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

const FIXED_STEP = 1 / 60;
const MAX_SUBSTEPS = 3;
const PHYSICS_SLEEP_RADIUS_SQ = 42 * 42;
const CHUNK_CULL_RADIUS_SQ = 230 * 230;
const QUALITY_MAX_DPR = { high: 1.1, medium: 0.95, low: 0.8 };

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

    this.credits = 2500;
    window.__viceCredits = this.credits;

    this.clockHours = 18 + 10 / 60; // 18:10
    this.weatherLabel = 'CLEAR';
    this.cameraMode = 'standard';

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

    this._wasPlayerGrounded = true;
    this._prevPlayerPos = new THREE.Vector3();
    this._hasPrevPlayerPos = false;
    this._tmpPlayerVel = new THREE.Vector3();
    this._tmpCarPos = new THREE.Vector3();
    this._tmpFocus = new THREE.Vector3();
  }

  async init() {
    if (!checkWebGL2()) {
      showFatalError('WebGL2 is required to run Ocean Drive, but your browser or GPU does not support it.');
      return;
    }

    try {
      setLoading(8, 'Creating WebGL2 renderer (capped DPR 1.1) & sleeping physics world…');

      const initialQuality = qualitySelect.value || 'high';
      const maxDpr = QUALITY_MAX_DPR[initialQuality] ?? 1.1;

      this.renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: true,
      });
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
      this.renderer.setSize(window.innerWidth, window.innerHeight);
      if (this.renderer.shadowMap) {
        this.renderer.shadowMap.autoUpdate = false;
        this.renderer.shadowMap.needsUpdate = true;
      }

      this.scene = new THREE.Scene();
      this.camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.15, 2400);

      this.physicsWorld = new CANNON.World({
        gravity: new CANNON.Vec3(0, -14.8, 0),
      });
      this.physicsWorld.broadphase = new CANNON.SAPBroadphase(this.physicsWorld);
      this.physicsWorld.allowSleep = true;
      this.physicsWorld.defaultContactMaterial.friction = 0.45;
      this.physicsWorld.defaultContactMaterial.restitution = 0.05;

      this.input = new InputManager(canvas);

      setLoading(18, 'Generating Miami sunset atmosphere, volumetric sky & PMREM reflections…');
      this.atmosphere = new AtmospherePipeline(this.renderer, this.scene, this.camera, {
        quality: initialQuality,
      });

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

      setLoading(30, 'Building 5-region open world: Ocean Drive, Downtown, Harbor, Leonida & Starlight…');
      const maxAniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
      this.city = new CityBuilder(this.scene, this.physicsWorld, {
        maxAnisotropy: maxAniso,
        createPerimeterWalls: false,
        createInteriors: false,
        oceanSystem: this.oceanSwimming,
      });
      this.districts = new DistrictExpander(this.scene, this.physicsWorld, {
        maxAnisotropy: maxAniso,
        createInteriors: false,
        oceanSystem: this.oceanSwimming,
      });

      this.regionManager =
        this.districts.regionManager ||
        (RegionManagerCtor
          ? new RegionManagerCtor(this.scene, this.physicsWorld, {
              maxAnisotropy: maxAniso,
            })
          : null);
      if (this.districts && !this.districts.regionManager && this.regionManager) {
        this.districts.regionManager = this.regionManager;
      }

      const sharedIntObstacles = [];
      const sharedIntBoxObstacles = [];
      if (InteriorBuilderCtor) {
        this.interiors = new InteriorBuilderCtor(this.scene, this.physicsWorld, {
          maxAnisotropy: maxAniso,
          obstacles: sharedIntObstacles,
          boxObstacles: sharedIntBoxObstacles,
          onCreditsChange: (delta) => this._addCredits(delta),
        });
        this.interiors.buildAll?.();
      }

      if (LiveBillboardSystemCtor) {
        this.billboards = new LiveBillboardSystemCtor(this.scene, {
          maxAnisotropy: maxAniso,
          city: this.city,
          districts: this.districts,
          regionManager: this.regionManager,
        });
      }

      let manifest = null;
      try {
        const res = await fetch('/models/asset-manifest.json');
        if (res.ok) manifest = await res.json();
      } catch {
        // Optional diagnostic manifest
      }

      setLoading(46, 'Loading skeletal Rocketbox protagonists & pedestrian rigs…');
      const maleRig = await loadCharacterRig('/models/chars/marcus.glb', { name: 'marcus' });
      const femaleRig = await loadCharacterRig('/models/chars/lucia.glb', { name: 'lucia' });
      const npcRig = await loadCharacterRig('/models/chars/pedestrian_male_02.glb', { name: 'pedestrian_male_02' });
      const npcAltRig = await loadCharacterRig('/models/chars/pedestrian_female_02.glb', { name: 'pedestrian_female_02' });
      const maleAnimations = await loadAnimationSet('/models/chars/animations/rocketbox-anims-male.glb');
      const femaleAnimations = await loadAnimationSet('/models/chars/animations/rocketbox-anims-female.glb');
      applyAnimationSet(maleRig, maleAnimations);
      applyAnimationSet(npcRig, maleAnimations);
      applyAnimationSet(femaleRig, femaleAnimations);
      applyAnimationSet(npcAltRig, femaleAnimations);

      setLoading(68, 'Loading supercar GLB & tuning RaycastVehicle physics…');
      this.vehicle = new VehiclePhysics(this.scene, this.physicsWorld);
      await this.vehicle.load('/models/cars/ferrari.glb');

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

      this.player = new PlayerController(this.scene, this.camera, {
        occluders: allOccluders,
        obstacles: allObstacles,
        boxObstacles: allBoxObstacles,
        bounds: activeBounds,
        groundSampler,
        oceanSwimming: this.oceanSwimming,
        onCreditsChange: (delta) => this._addCredits(delta),
        onHealthChange: () => this._syncStatusHUD(),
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

      this.player.registerProtagonist('male', maleRig, {
        displayName: 'MARCUS',
        spawn: WORLD.spawns.male,
        accentColor: '#c9a763',
      });
      this.player.registerProtagonist('female', femaleRig, {
        displayName: 'LUCIA',
        spawn: WORLD.spawns.female,
        accentColor: '#e288b4',
      });

      this.player.onCharacterSwitch = (next) => this._updateCharacterBadge(next);
      this._updateCharacterBadge(this.player.getActive());
      this.player.snapCameraToActive();

      setLoading(86, 'Wiring single-instance Combat, Ownership, Cutscenes & 50-Mission Campaign…');
      this.crowd = new CrowdManager(this.scene, allObstacles, {
        count: 15,
        enableInteractions: false,
        boxObstacles: allBoxObstacles,
      });
      this.crowd.populate([npcRig, npcAltRig]);

      this.emoteController = new EmoteController(this.scene, this.crowd);
      this.traffic = new TrafficManager(this.scene, this.districts.getTrafficLoops(), {
        obstacles: allObstacles,
        boxObstacles: allBoxObstacles,
        groundSampler,
      });
      await this.traffic.loadModels([
        '/models/cars/red-sports-car.glb',
        '/models/cars/silver-sedan-car.glb',
        '/models/cars/black-suv.glb',
        '/models/cars/1990s-family-sedan.glb',
      ]);

      this.wanted = new WantedSystem(this.scene, {
        obstacles: allObstacles,
        boxObstacles: allBoxObstacles,
        groundSampler,
      });
      this.wanted.onPlayerHit = (dmg, pos) => this.combat?.applyDamage?.(dmg, pos);
      await this.wanted.loadCarModel('/models/cars/black-and-white-police-car.glb');

      // Scan world, traffic & police lights once after everything is spawned (P0 #5)
      this.weatherTime?.scanWorldLights?.();

      this.dialogue = new DialogueSystem(this.camera);
      this.cutscene = new CinematicCutsceneSystem(this.camera, { player: this.player });

      this.wildlife = this.city.wildlife || (WildlifeSystemCtor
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
        this.companionAI.spawn([femaleRig, maleRig], new THREE.Vector3(-14.2, 0.2, 18.0));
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
        dialogue: this.dialogue,
        wanted: this.wanted,
        missions: this.missions,
        districts: this.regionManager || this.districts,
        weatherSystem: this.weatherTime,
        atmosphere: this.atmosphere,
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
        },
      });

      this._configurePhysicsSleep();
      this._syncStatusHUD();
      this._bindUI();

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
            district: this._getRegionAt(active.pivot.position.x, active.pivot.position.z),
            activeCharacter: active?.key,
            activeName: active?.displayName,
            activePos: active ? {
              x: +active.pivot.position.x.toFixed(2),
              y: +active.pivot.position.y.toFixed(2),
              z: +active.pivot.position.z.toFixed(2),
            } : null,
            activeAnim: active?.animator?.activeState,
            vehicleState: this.vehicle.state,
            vehicleSpeedKmh: this.vehicle.speedKmh,
            vehiclePos: { x: +carPos.x.toFixed(2), y: +carPos.y.toFixed(2), z: +carPos.z.toFixed(2) },
            wantedStars: this.wanted.stars,
            trafficCount: this.traffic.vehicles.length,
            activeMission: this.missions.activeMission?.id || null,
            completedMissions: this.missions.completed.size,
            phoneOpen: this.phone.isOpen,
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
        setQuality: (q) => {
          qualitySelect.value = q;
          const dpr = Math.min(window.devicePixelRatio || 1, QUALITY_MAX_DPR[q] ?? 1.1);
          this.renderer.setPixelRatio(dpr);
          this.atmosphere.setQuality(q);
          this.weatherTime?.setQuality?.(q);
          return q;
        },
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

      this.atmosphere.update(0, this.player.getActive().pivot.position);
      this.atmosphere.render();

      setLoading(100, 'Ready.');
      setTimeout(() => {
        loadingOverlay.classList.add('hidden');
        hud.classList.remove('hidden');
      }, 240);

      this.lastTime = performance.now();
      this._tick(this.lastTime);
    } catch (err) {
      console.error('[OceanDrive] Startup failed:', err);
      showFatalError(err?.message || String(err));
    }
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
      return this.regionManager.getRegionAt(x, z);
    }
    if (x < -350 && z < -320) return 'MOUNT LEONIDA';
    if (x < -350 && z >= -250 && z <= 250) return 'STARLIGHT HILLS';
    if (x < -350 && z > 250) return 'REDROCK DESERT';
    return this.districts.getDistrictAt(x, z);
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
    this._syncStatusHUD();
    return this.credits;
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
      hudStaminaFill.style.width = `${Math.round(this.combat.stamina)}%`;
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

  _closeTopmostModal() {
    if (this.cutscene?.activeChoice) {
      this.cutscene.dismissChoice();
      return true;
    }
    if (this.cutscene?.activeScene) {
      this.cutscene.skip();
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
    return false;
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

    // Centralized single Escape handler closing only the topmost open modal
    this._onCentralKeyDown = (e) => {
      if (e.code === 'Escape') {
        if (this._closeTopmostModal()) {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }

      // Guard [C] when typing in inputs or swimming underwater (dive)
      if (e.code === 'KeyC' && (isTypingInField() || this.oceanSwimming?.isSwimming)) {
        e.stopPropagation();
      }
    };
    window.addEventListener('keydown', this._onCentralKeyDown, true);

    qualitySelect.addEventListener('change', () => {
      const q = qualitySelect.value;
      const dpr = Math.min(window.devicePixelRatio || 1, QUALITY_MAX_DPR[q] ?? 1.1);
      this.renderer.setPixelRatio(dpr);
      this.atmosphere.setQuality(q);
      this.weatherTime?.setQuality?.(q);
      qualitySelect.blur();
    });

    qualitySelect.addEventListener('keydown', (e) => {
      if (e.code === 'Space') {
        e.preventDefault();
        qualitySelect.blur();
      }
    });

    canvas.addEventListener('dblclick', () => {
      if (!this._isAnyMenuLocked()) {
        this.input.requestPointerLock();
      }
    });
  }

  _isAnyMenuLocked() {
    return Boolean(
      this.phone?.isOpen ||
      this.ownership?.isOpen ||
      this.missions?.menuOpen ||
      this.cutscene?.isActive?.() ||
      window.__viceModalOpen
    );
  }

  _handleGlobalActions() {
    if (isTypingInField()) return;

    if (this.input.consumePress('KeyP')) {
      this.phone.toggle();
    }

    if (this.input.consumePress('KeyM')) {
      this.missions.toggleMenu();
    }

    if (this.input.consumePress('KeyY')) {
      this.weatherTime?.cycleWeather?.();
    }

    if (this.input.consumePress('KeyU')) {
      this._advanceClockHours(3);
    }

    if (this._isAnyMenuLocked()) return;

    const drivingCar = this.vehicle.state === 'driving' || this.vehicle.state === 'entering';
    const pilotingCraft = Boolean(this.aircraftWatercraft?.isPiloting);
    const drivingAny = drivingCar || pilotingCraft;

    // Guard [R]: reload on foot only; [X] self-rights flipped car while driving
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

    if (this.input.consumePress('KeyQ')) {
      this.combat?.cycleWeapon?.();
    }

    if (this.input.consumePress('KeyV') && !this.oceanSwimming?.isSwimming) {
      const modes = ['standard', 'cinematic', 'close'];
      const nextIdx = (modes.indexOf(this.cameraMode) + 1) % modes.length;
      this._setCameraMode(modes[nextIdx]);
    }

    if (this.input.consumePress('KeyB')) {
      this.emoteController.toggleWheel();
    }

    if (this.input.consumePress('KeyG')) {
      this.wanted.cycleTestStar();
    }

    if (this.input.consumePress('KeyE')) {
      const active = this.player.getActive();
      const pos = drivingCar ? this.vehicle.getPosition() : active?.pivot?.position;
      if (!this.ownership.handleInteract(pos)) {
        this.interiors?.handleInteract?.(pos);
      }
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
      } else if (this.vehicle.state === 'on_foot' && this.vehicle.isNear(active.pivot.position, 4.5)) {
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
          if (hijackCar) {
            const info = this.traffic.consumeVehicleForHijack(hijackCar);
            if (info?.url) {
              this.emoteController.cancel(active);
              active.inVehicle = true;
              this.vehicle.hijackVehicleModel(info.url, info.position, info.yaw, active);
            }
          }
        }
      }
    }

    // Guard [L]: headlights / searchlight only when menus are closed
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

  _updateHUD() {
    const active = this.player.getActive();
    const carPos = this.vehicle.getPosition(this._tmpCarPos);
    const driving = this.vehicle.state === 'driving' || this.vehicle.state === 'entering';
    const nearCar = !driving && this.vehicle.state === 'on_foot' && this.vehicle.isNear(active.pivot.position, 4.5);

    const focusPos = driving ? carPos : active.pivot.position;
    const regionName = this._getRegionAt(focusPos.x, focusPos.z);
    const clockStr = this._formatClock24();
    const weatherStr = this.weatherTime?.getWeatherLabel?.() || this.weatherLabel;

    const nextModeText = `${regionName} · ${clockStr} · ${weatherStr}`;
    if (nextModeText !== this._lastHudMode) {
      this._lastHudMode = nextModeText;
      hudMode.textContent = nextModeText;
      this.phone?.setStatusInfo({ clockText: clockStr, regionText: regionName });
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

    let activePrompt = null;
    const ownPrompt = this.ownership?.getPrompt(focusPos);
    const intPrompt = this.interiors?.getPrompt ? this.interiors.getPrompt(focusPos) : null;
    const nearCraft = !driving && this.aircraftWatercraft?.findNearestCraft?.(active.pivot.position, 5.5);

    window.__viceInteriorPromptActive = Boolean(ownPrompt || intPrompt);

    if (nearCar) {
      activePrompt = { key: 'F', text: 'BOARD SUPERCAR' };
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

    if (this._minimapFrame++ % 3 === 0) {
      this._renderMinimap(active, carPos, driving);
    }
  }

  _renderMinimap(active, carPos, driving) {
    const w = minimapCanvas.width;
    const h = minimapCanvas.height;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const scale = 0.65;

    const focus = driving ? carPos : active.pivot.position;
    const toX = (wx) => cx + (wx - focus.x) * scale;
    const toY = (wz) => cy + (wz - focus.z) * scale;

    mmCtx.clearRect(0, 0, w, h);

    mmCtx.fillStyle = '#0e1118';
    mmCtx.fillRect(0, 0, w, h);

    const oceanX = toX(WORLD.waterlineX);
    mmCtx.fillStyle = '#113c57';
    mmCtx.fillRect(oceanX, 0, w - oceanX, h);

    mmCtx.fillStyle = 'rgba(218, 190, 148, 0.25)';
    mmCtx.fillRect(toX(WORLD.boardwalkOuterX), 0, oceanX - toX(WORLD.boardwalkOuterX), h);

    mmCtx.fillStyle = '#7e5c3c';
    for (const pz of [-168, -195, -222, -249]) {
      mmCtx.fillRect(toX(54), toY(pz) - 2, 88 * scale, 4);
    }

    mmCtx.fillStyle = 'rgba(201, 167, 99, 0.16)';
    mmCtx.fillRect(toX(-205), toY(-24), 46 * scale, 48 * scale);
    mmCtx.fillStyle = '#c9a763';
    mmCtx.beginPath();
    mmCtx.arc(toX(-182), toY(0), 6.5 * scale, 0, Math.PI * 2);
    mmCtx.fill();

    mmCtx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    mmCtx.fillRect(toX(WORLD.hotelBackX), toY(-120), (WORLD.hotelFrontX - WORLD.hotelBackX) * scale, 240 * scale);

    mmCtx.fillStyle = '#252936';
    mmCtx.fillRect(toX(-WORLD.roadHalfWidth), 0, WORLD.roadWidth * scale, h);
    mmCtx.fillRect(toX(-154), toY(-260), 18 * scale, 520 * scale);
    mmCtx.fillRect(toX(-238), toY(-230), 16 * scale, 460 * scale);
    mmCtx.fillRect(toX(-245), toY(-148), 295 * scale, 16 * scale);
    mmCtx.fillRect(toX(-245), toY(132), 260 * scale, 16 * scale);

    mmCtx.fillStyle = 'rgba(238, 240, 244, 0.65)';
    for (const tv of this.traffic.vehicles) {
      const tx = toX(tv.root.position.x);
      const ty = toY(tv.root.position.z);
      mmCtx.fillRect(tx - 1.5, ty - 1.5, 3, 3);
    }

    const policeRed = Math.floor(this.elapsed * 8) % 2 === 0;
    for (const pc of this.wanted.cruisers) {
      mmCtx.fillStyle = policeRed ? '#e04f5f' : '#4a8ef2';
      mmCtx.beginPath();
      mmCtx.arc(toX(pc.root.position.x), toY(pc.root.position.z), 3.6, 0, Math.PI * 2);
      mmCtx.fill();
    }

    const wp = this.missions.getActiveWaypoint();
    if (wp) {
      mmCtx.strokeStyle = '#c9a763';
      mmCtx.lineWidth = 1.6;
      mmCtx.beginPath();
      mmCtx.arc(toX(wp.x), toY(wp.z), 5.5, 0, Math.PI * 2);
      mmCtx.stroke();
      mmCtx.fillStyle = '#eceef2';
      mmCtx.beginPath();
      mmCtx.arc(toX(wp.x), toY(wp.z), 2.4, 0, Math.PI * 2);
      mmCtx.fill();
    }

    const phonePin = this.phone?.getCustomWaypoint?.();
    if (phonePin) {
      mmCtx.fillStyle = '#e288b4';
      mmCtx.beginPath();
      mmCtx.arc(toX(phonePin.x), toY(phonePin.z), 4.0, 0, Math.PI * 2);
      mmCtx.fill();
    }

    for (const ch of this.player.getAll()) {
      if (ch === active) continue;
      mmCtx.fillStyle = ch.accentColor;
      mmCtx.beginPath();
      mmCtx.arc(toX(ch.pivot.position.x), toY(ch.pivot.position.z), 3.6, 0, Math.PI * 2);
      mmCtx.fill();
    }

    mmCtx.fillStyle = '#eceef2';
    mmCtx.beginPath();
    mmCtx.arc(toX(carPos.x), toY(carPos.z), 3.6, 0, Math.PI * 2);
    mmCtx.fill();

    mmCtx.save();
    mmCtx.translate(cx, cy);
    const yaw = driving ? this.vehicle.getYaw() : active.yaw;
    mmCtx.rotate(Math.PI - yaw);
    mmCtx.fillStyle = active.accentColor;
    mmCtx.beginPath();
    mmCtx.moveTo(0, -6);
    mmCtx.lineTo(4.2, 4.5);
    mmCtx.lineTo(0, 2.2);
    mmCtx.lineTo(-4.2, 4.5);
    mmCtx.closePath();
    mmCtx.fill();
    mmCtx.restore();
  }

  _tick = (now) => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this._tick);

    const rawDt = (now - this.lastTime) * 0.001;
    this.lastTime = now;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);
    this.elapsed += dt;

    // Unified clock speed (dt / 30 hours/sec) synced with [U] +3h jump
    this.clockHours = (this.clockHours + dt / 30) % 24;
    if (typeof this.weatherTime?.setTime === 'function') {
      this.weatherTime.setTime(this.clockHours);
    } else if (typeof this.weatherTime?.setTimeOfDay === 'function') {
      this.weatherTime.setTimeOfDay(this.clockHours);
    }

    this._handleGlobalActions();

    // Run cutscene.update() before dialogue.update()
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

    this.physicsAccum += dt;
    let steps = 0;
    while (this.physicsAccum >= FIXED_STEP && steps < MAX_SUBSTEPS) {
      this.physicsWorld.step(FIXED_STEP);
      this.physicsAccum -= FIXED_STEP;
      steps++;
    }
    this.vehicle.syncVisuals();

    const drivingCar = this.vehicle.state === 'driving' || this.vehicle.state === 'entering';
    const pilotingCraft = Boolean(this.aircraftWatercraft?.isPiloting);
    const driving = drivingCar || pilotingCraft;

    const playerInput = suppressJump
      ? {
          getMoveAxes: () => this.input.getMoveAxes(),
          isDown: (code) => (code === 'Space' ? false : this.input.isDown(code)),
          consumePress: (code) => (code === 'Space' || (driving && code === 'KeyR') ? false : this.input.consumePress(code)),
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
      if (this._shadowFrame++ % mod === 0) {
        this.renderer.shadowMap.needsUpdate = true;
      }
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

    // P0 #4: Pass all reward callbacks and playerController into interiors.update
    this.interiors?.update?.(dt, this.elapsed, {
      playerPos: playerWorldPos,
      playerController: this.player,
      input: anyMenuLocked ? null : this.input,
      onCreditsChange: (delta) => this._addCredits(delta),
      onHeal: (hp = 100) => {
        if (this.combat) {
          this.combat.health = Math.min(100, Math.max(this.combat.health, hp));
          this.combat.stamina = 100;
        }
        this._syncStatusHUD();
      },
      onWeaponPurchase: (weaponName, cost = 0) => {
        if (cost > 0 && this.credits < cost) return false;
        if (cost > 0) this._addCredits(-cost);
        this.combat?.unlockWeapon?.(weaponName);
        return true;
      },
      onWantedIncrease: (stars = 1) => {
        const cur = this.wanted?.stars ?? 0;
        this.wanted?.setWantedLevel?.(Math.min(5, cur + stars));
      },
      onWantedCooldown: () => {
        if (typeof this.wanted?.clearWanted === 'function') {
          this.wanted.clearWanted();
        } else {
          this.wanted?.setWantedLevel?.(0);
        }
      },
      onOutfitCleaned: () => {
        if (this.combat) {
          this.combat.armor = Math.max(this.combat.armor, 50);
        }
        this._syncStatusHUD();
      },
    });

    this.weatherTime?.update?.(dt, this.elapsed, playerWorldPos, this.camera);

    // P0 #2: Guard swimming behind !anyMenuLocked & pass this._groundSampler as 4th arg
    if (this.oceanSwimming) {
      if (!anyMenuLocked && !driving && active && typeof this.oceanSwimming.updatePlayerSwimming === 'function') {
        this.oceanSwimming.updatePlayerSwimming(active, dt, playerInput, this._groundSampler);
      }
      this.oceanSwimming.update?.(dt, this.elapsed);
    }

    this.aircraftWatercraft?.update?.(dt, this.elapsed, {
      input: anyMenuLocked ? null : this.input,
      playerPos: playerWorldPos,
      inVehicle: drivingCar,
    });

    const isSwimming = Boolean(this.oceanSwimming?.isSwimming);
    const companionInput = !anyMenuLocked && !isTypingInField() && !isSwimming ? this.input : null;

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

    this.traffic.update(dt, {
      crosswalkGreen: this.city.crosswalkGreen,
      playerCarPos: carPos,
      playerPos: active.inVehicle ? null : active.pivot.position,
      obstacles: this._allObstacles,
      boxObstacles: this._allBoxObstacles,
      groundSampler: this._groundSampler,
    });

    this.wanted.update(dt, {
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

    this._tmpFocus.copy(playerWorldPos);
    this.atmosphere.update(this.elapsed, this._tmpFocus);

    this.atmosphere.render();

    this.input.clearJustPressed();
    this._updateHUD();

    this.fpsFrames++;
    this.fpsAccum += rawDt;
    if (this.fpsAccum >= 0.45) {
      this.currentFps = Math.round(this.fpsFrames / this.fpsAccum);
      fpsCounter.textContent = `${this.currentFps} FPS`;
      this.fpsFrames = 0;
      this.fpsAccum = 0;
    }
  };

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this._onResize);
    window.removeEventListener('keydown', this._onCentralKeyDown, true);
    this._resizeObserver?.disconnect();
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
