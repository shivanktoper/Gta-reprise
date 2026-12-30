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
import { DialogueSystem } from './ui/DialogueSystem.js';
import { MissionManager } from './systems/MissionManager.js';
import { PhoneSystem } from './ui/PhoneSystem.js';

// Stage 7 & Stage 8 modules resolved cleanly across world / systems / graphics / characters / ui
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
    './systems/CombatSystem.js',
    './characters/CombatSystem.js',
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
const CombatSystemCtor = resolveOptionalExport('CombatSystem');

const FIXED_STEP = 1 / 60;
const MAX_SUBSTEPS = 3;
const PHYSICS_SLEEP_RADIUS_SQ = 42 * 42;
const CHUNK_CULL_RADIUS_SQ = 230 * 230;
// Capped at 1.2 max DPR for 45-60 FPS across the 5-region open world
const QUALITY_MAX_DPR = { high: 1.2, medium: 1.0, low: 0.85 };

// DOM refs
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
const charDot = document.getElementById('char-dot');
const hudCredits = document.getElementById('hud-credits');
const hudHealthFill = document.getElementById('hud-health-fill');
const hudArmorFill = document.getElementById('hud-armor-fill');
const hudStaminaFill = document.getElementById('hud-stamina-fill');
const hudWeapon = document.getElementById('hud-weapon');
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

class OceanDriveGame {
  constructor() {
    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.physicsWorld = null;
    this.input = null;
    this.atmosphere = null;
    this.city = null;
    this.districts = null;
    this.regionManager = null;
    this.weatherTime = null;
    this.billboards = null;
    this.interiors = null;
    this.wildlife = null;
    this.npcInteraction = null;
    this.combat = null;
    this.player = null;
    this.crowd = null;
    this.emoteController = null;
    this.vehicle = null;
    this.traffic = null;
    this.wanted = null;
    this.dialogue = null;
    this.missions = null;
    this.phone = null;

    // Player vitals & arsenal
    this.credits = 2500;
    this.health = 100;
    this.armor = 50;
    this.stamina = 100;
    this.unlockedWeapons = ['Fists'];
    this.weaponIndex = 0;

    // 24h Clock & Weather fallback state
    this.clockHours = 18.75;
    this.weatherLabel = 'SUNSET';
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
    this._attackCooldown = 0;
  }

  async init() {
    if (!checkWebGL2()) {
      showFatalError('WebGL2 is required to run Ocean Drive, but your browser or GPU does not support it.');
      return;
    }

    try {
      setLoading(8, 'Creating WebGL2 renderer (capped DPR 1.2) & sleeping physics world…');

      const initialQuality = qualitySelect.value || 'high';
      const maxDpr = QUALITY_MAX_DPR[initialQuality] ?? 1.2;

      this.renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        powerPreference: 'high-performance',
      });
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
      this.renderer.setSize(window.innerWidth, window.innerHeight);

      this.scene = new THREE.Scene();
      this.camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.15, 920);

      this.physicsWorld = new CANNON.World({
        gravity: new CANNON.Vec3(0, -14.8, 0),
      });
      this.physicsWorld.broadphase = new CANNON.SAPBroadphase(this.physicsWorld);
      this.physicsWorld.allowSleep = true;
      this.physicsWorld.defaultContactMaterial.friction = 0.45;
      this.physicsWorld.defaultContactMaterial.restitution = 0.05;

      this.input = new InputManager(canvas);

      setLoading(18, 'Generating Miami sunset atmosphere, dynamic weather & PMREM reflections…');
      this.atmosphere = new AtmospherePipeline(this.renderer, this.scene, this.camera, {
        quality: initialQuality,
      });

      if (WeatherTimeSystemCtor) {
        this.weatherTime = new WeatherTimeSystemCtor(this.scene, {
          atmosphere: this.atmosphere,
          renderer: this.renderer,
          initialHour: this.clockHours,
        });
      }

      setLoading(30, 'Building 5-region open world: Ocean Drive, Downtown, Harbor, Leonida & Starlight…');
      const maxAniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
      this.city = new CityBuilder(this.scene, this.physicsWorld, {
        maxAnisotropy: maxAniso,
        createPerimeterWalls: false,
      });
      this.districts = new DistrictExpander(this.scene, this.physicsWorld, {
        maxAnisotropy: maxAniso,
      });

      if (RegionManagerCtor) {
        this.regionManager = new RegionManagerCtor(this.scene, this.physicsWorld, {
          maxAnisotropy: maxAniso,
          city: this.city,
          districts: this.districts,
        });
      }

      if (InteriorBuilderCtor) {
        this.interiors = new InteriorBuilderCtor(this.scene, this.physicsWorld, {
          maxAnisotropy: maxAniso,
          districts: this.districts,
          city: this.city,
        });
      }

      if (LiveBillboardSystemCtor) {
        this.billboards = new LiveBillboardSystemCtor(this.scene, {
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

      setLoading(72, 'Loading supercar GLB & tuning RaycastVehicle physics…');
      this.vehicle = new VehiclePhysics(this.scene, this.physicsWorld);
      await this.vehicle.load('/models/cars/ferrari.glb');

      const allOccluders = [
        ...this.city.cameraOccluders,
        ...this.districts.cameraOccluders,
        ...(this.regionManager?.cameraOccluders || []),
        ...(this.interiors?.cameraOccluders || []),
      ];
      const allObstacles = [
        ...this.city.obstacles,
        ...this.districts.obstacles,
        ...(this.regionManager?.obstacles || []),
        ...(this.interiors?.obstacles || []),
      ];
      const allBoxObstacles = [
        ...(this.city.boxObstacles || []),
        ...(this.districts.boxObstacles || []),
        ...(this.regionManager?.boxObstacles || []),
        ...(this.interiors?.boxObstacles || []),
      ];
      const activeBounds = this.regionManager?.bounds || this.districts.bounds;
      const groundSampler = (x, z) =>
        this.regionManager?.sampleGroundHeight?.(x, z) ?? this.districts.sampleGroundHeight(x, z);

      this.player = new PlayerController(this.scene, this.camera, {
        occluders: allOccluders,
        obstacles: allObstacles,
        boxObstacles: allBoxObstacles,
        bounds: activeBounds,
        groundSampler,
      });

      this.player.registerProtagonist('male', maleRig, {
        displayName: 'MARCUS',
        spawn: WORLD.spawns.male,
        accentColor: '#d4b26a',
      });
      this.player.registerProtagonist('female', femaleRig, {
        displayName: 'LUCIA',
        spawn: WORLD.spawns.female,
        accentColor: '#e288b4',
      });

      this.player.onCharacterSwitch = (next) => this._updateCharacterBadge(next);
      this._updateCharacterBadge(this.player.getActive());
      this.player.snapCameraToActive();

      setLoading(88, 'Spawning AI traffic, VCPD cruisers, 50-mission campaign & Smartphone…');
      this.crowd = new CrowdManager(this.scene, allObstacles, { count: 15 });
      this.crowd.populate([npcRig, npcAltRig]);

      this.emoteController = new EmoteController(this.scene, this.crowd);
      this.traffic = new TrafficManager(this.scene, this.districts.getTrafficLoops());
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
      await this.wanted.loadCarModel('/models/cars/black-and-white-police-car.glb');

      this.dialogue = new DialogueSystem(this.camera);

      if (WildlifeSystemCtor) {
        this.wildlife = new WildlifeSystemCtor(this.scene, {
          districts: this.districts,
          city: this.city,
          bounds: activeBounds,
          groundSampler,
        });
      }

      if (NpcInteractionSystemCtor) {
        this.npcInteraction = new NpcInteractionSystemCtor(this.scene, {
          input: this.input,
          player: this.player,
          crowd: this.crowd,
          dialogue: this.dialogue,
          wanted: this.wanted,
          vehicle: this.vehicle,
          camera: this.camera,
          onCreditsChange: (delta) => this._addCredits(delta),
          onHealthChange: (delta) => this._addHealth(delta),
        });
      }

      if (CombatSystemCtor) {
        this.combat = new CombatSystemCtor(this.scene, {
          player: this.player,
          crowd: this.crowd,
          wanted: this.wanted,
          camera: this.camera,
          onCreditsChange: (delta) => this._addCredits(delta),
          onHealthChange: (delta) => this._addHealth(delta),
        });
      }

      this.missions = new MissionManager(this.scene, {
        player: this.player,
        vehicle: this.vehicle,
        dialogue: this.dialogue,
        wanted: this.wanted,
        districts: this.regionManager || this.districts,
        combat: this.combat,
        onCreditsAwarded: (amount) => this._addCredits(amount),
        onWeaponUnlocked: (weaponName) => this._unlockWeapon(weaponName),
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
        onHealthChange: (delta) => this._addHealth(delta),
        onArmorChange: (val) => this._setArmor(val),
        onStaminaBoost: (val) => this._setStamina(val),
        onWeaponUnlock: (name) => this._unlockWeapon(name),
        onCameraModeChange: (mode) => this._setCameraMode(mode),
        onWeatherOverride: (preset) => {
          this.weatherLabel = preset.label.split(' ').pop().toUpperCase();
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
            health: this.health,
            armor: this.armor,
            stamina: Math.round(this.stamina),
            weapon: this.unlockedWeapons[this.weaponIndex] || 'Fists',
            clock: this._formatClock24(),
            weather: this.weatherLabel,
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
            npcCount: this.crowd.npcs.length,
            stage8: {
              regionManager: Boolean(this.regionManager),
              weatherTime: Boolean(this.weatherTime),
              liveBillboards: Boolean(this.billboards),
              combatSystem: Boolean(this.combat),
              interiors: Boolean(this.interiors),
              wildlife: Boolean(this.wildlife),
              npcInteraction: Boolean(this.npcInteraction),
              phoneSystem: Boolean(this.phone),
            },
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
        setHealth: (hp) => this._setHealth(hp),
        setArmor: (ap) => this._setArmor(ap),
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
    if (x < -160 && z < -150) return 'MOUNT LEONIDA';
    if (x < -160 && z > 155) return 'STARLIGHT HILLS';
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

  _setCameraMode(mode) {
    this.cameraMode = mode;
    if (mode === 'cinematic') {
      this.camera.fov = 66;
    } else if (mode === 'close') {
      this.camera.fov = 50;
    } else {
      this.camera.fov = 58;
    }
    this.camera.updateProjectionMatrix();
  }

  _unlockWeapon(name) {
    if (!name) return;
    if (!this.unlockedWeapons.includes(name)) {
      this.unlockedWeapons.push(name);
    }
    this.weaponIndex = this.unlockedWeapons.indexOf(name);
    this.combat?.unlockWeapon?.(name);
    this._syncStatusHUD();
  }

  _cycleWeapon() {
    if (this.unlockedWeapons.length <= 1) {
      this.combat?.cycleWeapon?.();
      return;
    }
    this.weaponIndex = (this.weaponIndex + 1) % this.unlockedWeapons.length;
    this.combat?.selectWeapon?.(this.unlockedWeapons[this.weaponIndex]);
    this._syncStatusHUD();
  }

  _addCredits(delta) {
    if (!Number.isFinite(delta) || delta === 0) return this.credits;
    this.credits = Math.max(0, Math.round(this.credits + delta));
    this._syncStatusHUD();
    return this.credits;
  }

  _addHealth(delta) {
    if (!Number.isFinite(delta) || delta === 0) return this.health;
    return this._setHealth(this.health + delta);
  }

  _setHealth(hp) {
    this.health = Math.max(0, Math.min(100, Math.round(hp)));
    this._syncStatusHUD();
    return this.health;
  }

  _setArmor(ap) {
    this.armor = Math.max(0, Math.min(100, Math.round(ap)));
    this._syncStatusHUD();
    return this.armor;
  }

  _setStamina(stm) {
    this.stamina = Math.max(0, Math.min(100, stm));
    this._syncStatusHUD();
    return this.stamina;
  }

  _syncStatusHUD() {
    if (hudCredits) {
      hudCredits.textContent = `$ ${this.credits.toLocaleString('en-US')}`;
    }
    if (hudHealthFill) {
      hudHealthFill.style.width = `${this.health}%`;
      if (this.health <= 30) {
        hudHealthFill.style.background = 'linear-gradient(90deg, #e05260, #f58a94)';
      } else if (this.health <= 60) {
        hudHealthFill.style.background = 'linear-gradient(90deg, #d4a64a, #f2cd7c)';
      } else {
        hudHealthFill.style.background = 'linear-gradient(90deg, #49b675, #84e1a7)';
      }
    }
    if (hudArmorFill) {
      hudArmorFill.style.width = `${this.armor}%`;
    }
    if (hudStaminaFill) {
      hudStaminaFill.style.width = `${Math.round(this.stamina)}%`;
    }
    if (hudWeapon) {
      hudWeapon.textContent = (this.unlockedWeapons[this.weaponIndex] || 'FISTS').toUpperCase();
    }
  }

  _updateCharacterBadge(ch) {
    if (!ch) return;
    charName.textContent = ch.displayName;
    charDot.style.background = ch.accentColor;
    charDot.style.boxShadow = 'none';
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

    qualitySelect.addEventListener('change', () => {
      const q = qualitySelect.value;
      const dpr = Math.min(window.devicePixelRatio || 1, QUALITY_MAX_DPR[q] ?? 1.2);
      this.renderer.setPixelRatio(dpr);
      this.atmosphere.setQuality(q);
      qualitySelect.blur();
    });

    qualitySelect.addEventListener('keydown', (e) => {
      if (e.code === 'Space') {
        e.preventDefault();
        qualitySelect.blur();
      }
    });

    canvas.addEventListener('dblclick', () => {
      if (!this.phone?.isOpen) {
        this.input.requestPointerLock();
      }
    });

    canvas.addEventListener('mousedown', (e) => {
      if (e.button === 0 && !this.phone?.isOpen && !this.missions?.menuOpen && !this.dialogue?.isActive()) {
        this._handlePrimaryAttack();
      }
    });
  }

  _handlePrimaryAttack() {
    if (this._attackCooldown > 0) return;
    const active = this.player?.getActive();
    if (!active || active.inVehicle) return;
    const wName = this.unlockedWeapons[this.weaponIndex] || 'Fists';
    const isGun = wName !== 'Fists';
    this._attackCooldown = isGun ? 0.22 : 0.45;
    const range = isGun ? 24.0 : 3.4;
    const dmg = isGun ? 65 : 50;

    this.combat?.triggerAttack?.(wName, active.pivot.position, active.yaw);
    this.missions?.registerPlayerAttack?.(active.pivot.position, range, dmg);
  }

  _handleGlobalActions() {
    if (this.input.consumePress('KeyP')) {
      this.phone.toggle();
    }

    if (this.input.consumePress('KeyM')) {
      this.missions.toggleMenu();
    }

    if (this.input.consumePress('KeyQ')) {
      this._cycleWeapon();
    }

    if (this.input.consumePress('KeyB')) {
      this.emoteController.toggleWheel();
    }

    if (this.input.consumePress('KeyG')) {
      this.wanted.cycleTestStar();
    }

    if (this.input.consumePress('Tab')) {
      if (this.vehicle.state === 'driving' || this.vehicle.state === 'entering') {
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
      this.missions.onCharacterSwitch(next);
      this._hasPrevPlayerPos = false;
    }

    if (this.input.consumePress('KeyF')) {
      const active = this.player.getActive();
      if (this.vehicle.state === 'on_foot' && this.vehicle.isNear(active.pivot.position, 4.5)) {
        this.emoteController.cancel(active);
        active.inVehicle = true;
        this.vehicle.enter(active);
        this.player.camYaw = this.vehicle.getYaw() + Math.PI;
      } else if (this.vehicle.state === 'driving' || this.vehicle.state === 'entering') {
        const res = this.vehicle.exit();
        if (res && res.driver) {
          res.driver.pivot.position.copy(res.exitPos);
          res.driver.pivot.visible = true;
          res.driver.inVehicle = false;
          res.driver.vel.set(0, 0, 0);
          this._hasPrevPlayerPos = false;
        }
      }
    }

    if (this.input.consumePress('KeyL')) {
      const on = this.vehicle.toggleHeadlights();
      lightsInd.classList.toggle('on', on);
    }

    if (this.input.consumePress('KeyC')) {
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
    if (nearCar) {
      activePrompt = { key: 'F', text: 'ENTER SUPERCAR' };
    } else if (this.interiors?.getPrompt) {
      const intPrompt = this.interiors.getPrompt(focusPos);
      if (intPrompt) {
        activePrompt = typeof intPrompt === 'string' ? { key: 'E', text: intPrompt } : intPrompt;
      }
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

    mmCtx.fillStyle = 'rgba(212, 178, 106, 0.16)';
    mmCtx.fillRect(toX(-205), toY(-24), 46 * scale, 48 * scale);
    mmCtx.fillStyle = '#d4b26a';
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
      mmCtx.strokeStyle = '#d4b26a';
      mmCtx.lineWidth = 1.6;
      mmCtx.beginPath();
      mmCtx.arc(toX(wp.x), toY(wp.z), 5.5, 0, Math.PI * 2);
      mmCtx.stroke();
      mmCtx.fillStyle = '#eef0f4';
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

    mmCtx.fillStyle = '#eef0f4';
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
    this._attackCooldown = Math.max(0, this._attackCooldown - dt);

    // Advance 24h game clock subtly (1 game hour = 90 real seconds)
    this.clockHours = (this.clockHours + dt / 90) % 24;

    this._handleGlobalActions();

    const dialogueWasOpen = this.dialogue.isActive();
    this.dialogue.update(dt, this.input);
    const suppressHandbrake = dialogueWasOpen || this.dialogue.isActive();
    this.player.cameraLocked = this.dialogue.isCutsceneLocked();

    if (!this.dialogue.isCutsceneLocked()) {
      const carInput = suppressHandbrake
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

    this.player.update(dt, this.input, this.vehicle);
    this.vehicle.syncDriverPose?.();

    const active = this.player.getActive();
    this.emoteController.update(dt, active, this.input);

    // Stamina drain on sprint / regeneration on walk or rest
    const isSprinting = !active.inVehicle && (this.input.isDown('ShiftLeft') || this.input.isDown('ShiftRight')) &&
      (this.input.isDown('KeyW') || this.input.isDown('KeyA') || this.input.isDown('KeyS') || this.input.isDown('KeyD'));
    const nextStamina = isSprinting ? Math.max(0, this.stamina - dt * 16) : Math.min(100, this.stamina + dt * 12);
    if (Math.abs(nextStamina - this.stamina) >= 1) {
      this.stamina = nextStamina;
      if (hudStaminaFill) hudStaminaFill.style.width = `${Math.round(this.stamina)}%`;
    }

    const carPos = this.vehicle.getPosition(this._tmpCarPos);
    const driving = this.vehicle.state === 'driving' || this.vehicle.state === 'entering';
    const playerWorldPos = driving ? carPos : active.pivot.position;

    if (this._sleepFrame++ % 10 === 0) {
      this._updatePhysicsSleep(playerWorldPos);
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

    // Throttled AI & Stage 8 subsystems to guarantee 45-60 FPS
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
        this.wildlife.update?.(wDt, {
          elapsed: this.elapsed,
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
        this.npcInteraction.update?.(nDt, {
          input: this.input,
          player: active,
          playerPos: playerWorldPos,
          vehicle: this.vehicle,
          driving,
          cameraPos: this.camera.position,
          elapsed: this.elapsed,
          consumePress: (code) => this.input.consumePress(code),
          isDown: (code) => this.input.isDown(code),
        });
      }
    }

    if (this.billboards) {
      this._billboardAccum += dt;
      if (this._billboardAccum >= 0.05) {
        const bDt = this._billboardAccum;
        this._billboardAccum = 0;
        this.billboards.update?.(bDt, {
          elapsed: this.elapsed,
          playerPos: playerWorldPos,
        });
      }
    }

    this.combat?.update?.(dt, {
      elapsed: this.elapsed,
      playerPos: playerWorldPos,
      driving,
      input: this.input,
    });

    this.interiors?.update?.(dt, {
      elapsed: this.elapsed,
      playerPos: playerWorldPos,
      input: this.input,
    });

    this.regionManager?.update?.(dt, {
      elapsed: this.elapsed,
      playerPos: playerWorldPos,
    });

    this.weatherTime?.update?.(dt, {
      elapsed: this.elapsed,
      playerPos: playerWorldPos,
      cameraPos: this.camera.position,
    });

    this.traffic.update(dt, {
      crosswalkGreen: this.city.crosswalkGreen,
      playerCarPos: carPos,
      playerPos: active.inVehicle ? null : active.pivot.position,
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
    this._resizeObserver?.disconnect();
    this.input?.dispose();
    this.phone?.dispose();
    this.missions?.dispose();
    this.dialogue?.dispose();
    this.wanted?.dispose();
    this.traffic?.dispose();
    this.combat?.dispose?.();
    this.npcInteraction?.dispose?.();
    this.wildlife?.dispose?.();
    this.billboards?.dispose?.();
    this.interiors?.dispose?.();
    this.regionManager?.dispose?.();
    this.weatherTime?.dispose?.();
    this.emoteController?.dispose();
    this.crowd?.dispose();
    this.vehicle?.dispose();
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
