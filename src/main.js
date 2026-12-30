import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { WORLD } from './world/WorldLayout.js';
import { InputManager } from './core/InputManager.js';
import { AtmospherePipeline } from './graphics/AtmospherePipeline.js';
import { CityBuilder } from './world/CityBuilder.js';
import { loadCharacterRig, retargetMissingClips } from './characters/AutoRigLoader.js';
import { PlayerController } from './characters/PlayerController.js';
import { CrowdManager } from './characters/CrowdManager.js';
import { VehiclePhysics } from './vehicles/VehiclePhysics.js';

const FIXED_STEP = 1 / 60;
const MAX_SUBSTEPS = 4;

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
const fpsCounter = document.getElementById('fps-counter');
const qualitySelect = document.getElementById('quality-select');
const promptPill = document.getElementById('prompt-pill');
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
    this.player = null;
    this.crowd = null;
    this.vehicle = null;

    this.rafId = 0;
    this.lastTime = 0;
    this.elapsed = 0;
    this.physicsAccum = 0;
    this.disposed = false;

    // FPS tracking
    this.fpsFrames = 0;
    this.fpsAccum = 0;
    this.currentFps = 60;

    this._tmpCarPos = new THREE.Vector3();
    this._tmpFocus = new THREE.Vector3();
  }

  async init() {
    if (!checkWebGL2()) {
      showFatalError('WebGL2 is required to run Ocean Drive, but your browser or GPU does not support it.');
      return;
    }

    try {
      setLoading(10, 'Creating WebGL2 renderer & physics world…');

      this.renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        powerPreference: 'high-performance',
      });
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.setSize(window.innerWidth, window.innerHeight);

      this.scene = new THREE.Scene();
      this.camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.15, 720);

      // Cannon-es physics world
      this.physicsWorld = new CANNON.World({
        gravity: new CANNON.Vec3(0, -14.8, 0),
      });
      this.physicsWorld.broadphase = new CANNON.SAPBroadphase(this.physicsWorld);
      this.physicsWorld.allowSleep = true;
      this.physicsWorld.defaultContactMaterial.friction = 0.45;
      this.physicsWorld.defaultContactMaterial.restitution = 0.05;

      this.input = new InputManager(canvas);

      // Sunset sky, PMREM reflections, shadows, fog, selective bloom
      setLoading(20, 'Generating Miami sunset atmosphere & PMREM reflections…');
      this.atmosphere = new AtmospherePipeline(this.renderer, this.scene, this.camera, {
        quality: qualitySelect.value || 'high',
      });

      // Build 250m x 250m Ocean Drive city block
      setLoading(34, 'Constructing Ocean Drive strip, Art Deco hotels & swaying palms…');
      const maxAniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
      this.city = new CityBuilder(this.scene, this.physicsWorld, { maxAnisotropy: maxAniso });

      // Load real GLB assets (verify manifest exists for diagnostics)
      let manifest = null;
      try {
        const res = await fetch('/assets/manifest.json');
        if (res.ok) manifest = await res.json();
      } catch {
        // Manifest optional at runtime if GLBs exist
      }

      // 1. Load NPC pedestrian donor rig (Xbot.glb with idle/walk/run)
      setLoading(48, 'Loading rigged pedestrian GLB (npc_pedestrian.glb)…');
      const npcRig = await loadCharacterRig('/assets/characters/npc_pedestrian.glb', {
        name: 'npc_pedestrian',
        facingYawOffset: 0,
      });

      // 2. Load male protagonist (Soldier.glb — faces -Z natively, rotate Math.PI to face +Z)
      setLoading(62, 'Loading male protagonist rig (protagonist_male.glb)…');
      const maleRig = await loadCharacterRig('/assets/characters/protagonist_male.glb', {
        name: 'protagonist_male',
        facingYawOffset: Math.PI,
      });

      // 3. Load female protagonist (Michelle.glb) & retarget missing locomotion clips from Xbot donor
      setLoading(74, 'Loading & retargeting female protagonist rig (protagonist_female.glb)…');
      const femaleRig = await loadCharacterRig('/assets/characters/protagonist_female.glb', {
        name: 'protagonist_female',
        facingYawOffset: 0,
      });
      retargetMissingClips(femaleRig, npcRig, ['idle', 'walk', 'run']);

      // 4. Load drivable supercar GLB (ferrari.glb with local Draco decoding)
      setLoading(86, 'Loading supercar GLB & tuning RaycastVehicle physics…');
      this.vehicle = new VehiclePhysics(this.scene, this.physicsWorld);
      await this.vehicle.load('/assets/vehicles/supercar.glb');

      // 5. Register both protagonists in PlayerController
      this.player = new PlayerController(this.scene, this.camera, {
        occluders: this.city.cameraOccluders,
        obstacles: this.city.obstacles,
      });

      this.player.registerProtagonist('male', maleRig, {
        displayName: 'MARCUS',
        spawn: WORLD.spawns.male,
        accentColor: '#3cf2ff',
      });
      this.player.registerProtagonist('female', femaleRig, {
        displayName: 'LUCIA',
        spawn: WORLD.spawns.female,
        accentColor: '#ff4eb8',
      });

      this.player.onCharacterSwitch = (next) => this._updateCharacterBadge(next);
      this._updateCharacterBadge(this.player.getActive());
      this.player.snapCameraToActive();

      // 6. Populate 15 autonomous human NPCs mixing npc_pedestrian.glb and Michelle.glb
      setLoading(94, 'Spawning 15 autonomous sidewalk pedestrians…');
      this.crowd = new CrowdManager(this.scene, this.city.obstacles, { count: 15 });
      this.crowd.populate([npcRig, femaleRig]);

      // Bind UI & resize events
      this._bindUI();

      // Expose clean read-only inspection handle for verification
      window.__GAME__ = {
        getStats: () => {
          const active = this.player.getActive();
          const carPos = this.vehicle.getPosition();
          return {
            fps: this.currentFps,
            activeCharacter: active?.key,
            activeName: active?.displayName,
            activePos: active ? {
              x: +active.pivot.position.x.toFixed(2),
              y: +active.pivot.position.y.toFixed(2),
              z: +active.pivot.position.z.toFixed(2),
            } : null,
            activeAnim: active?.animator?.activeState,
            protagonistClips: {
              male: Object.keys(maleRig.clips),
              female: Object.keys(femaleRig.clips),
            },
            vehicleState: this.vehicle.state,
            vehicleSpeedKmh: this.vehicle.speedKmh,
            vehiclePos: { x: +carPos.x.toFixed(2), y: +carPos.y.toFixed(2), z: +carPos.z.toFixed(2) },
            headlightsOn: this.vehicle.headlightsOn,
            npcCount: this.crowd.npcs.length,
            manifestLoaded: Boolean(manifest),
            drawCalls: this.renderer.info.render.calls,
            triangles: this.renderer.info.render.triangles,
          };
        },
        switchCharacter: () => this.player.switchCharacter(),
        toggleHeadlights: () => this.vehicle.toggleHeadlights(),
        cyclePaint: () => this.vehicle.cyclePaint(),
      };

      // Warm up one render frame before fading loading overlay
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

  _updateCharacterBadge(ch) {
    if (!ch) return;
    charName.textContent = ch.displayName;
    charDot.style.background = ch.accentColor;
    charDot.style.boxShadow = `0 0 10px ${ch.accentColor}`;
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
      this.atmosphere.setQuality(qualitySelect.value);
    });

    canvas.addEventListener('dblclick', () => {
      this.input.requestPointerLock();
    });
  }

  _handleGlobalActions() {
    // Tab: real-time protagonist switching
    if (this.input.consumePress('Tab')) {
      this.player.switchCharacter();
    }

    // F: enter / exit supercar
    if (this.input.consumePress('KeyF')) {
      const active = this.player.getActive();
      if (this.vehicle.state === 'on_foot' && this.vehicle.isNear(active.pivot.position, 4.5)) {
        active.inVehicle = true;
        this.vehicle.enter(active);
        // Align chase camera smoothly behind the car's rear deck
        this.player.camYaw = this.vehicle.getYaw() + Math.PI;
      } else if (this.vehicle.state === 'driving') {
        const res = this.vehicle.exit();
        if (res && res.driver) {
          res.driver.pivot.position.copy(res.exitPos);
          res.driver.pivot.visible = true;
          res.driver.inVehicle = false;
          res.driver.vel.set(0, 0, 0);
        }
      }
    }

    // L: toggle headlights
    if (this.input.consumePress('KeyL')) {
      const on = this.vehicle.toggleHeadlights();
      lightsInd.classList.toggle('on', on);
    }

    // C: cycle clearcoat metallic supercar paint
    if (this.input.consumePress('KeyC')) {
      paintInd.textContent = this.vehicle.cyclePaint();
    }
  }

  _updateHUD() {
    const active = this.player.getActive();
    const carPos = this.vehicle.getPosition(this._tmpCarPos);
    const driving = this.vehicle.state === 'driving';
    const nearCar = !driving && this.vehicle.state === 'on_foot' && this.vehicle.isNear(active.pivot.position, 4.5);

    hudMode.textContent = driving ? 'DRIVING' : 'ON FOOT';
    speedoCard.classList.toggle('hidden', !driving);
    if (driving) {
      speedVal.textContent = String(this.vehicle.speedKmh);
      gearVal.textContent = this.vehicle.gear;
    }

    if (nearCar) {
      promptPill.classList.remove('hidden');
      promptText.textContent = 'ENTER SUPERCAR';
    } else if (driving) {
      promptPill.classList.add('hidden');
    } else {
      promptPill.classList.add('hidden');
    }

    this._renderMinimap(active, carPos, driving);
  }

  _renderMinimap(active, carPos, driving) {
    const w = minimapCanvas.width;
    const h = minimapCanvas.height;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const scale = 1.15; // px per meter

    const focus = driving ? carPos : active.pivot.position;
    const toX = (wx) => cx + (wx - focus.x) * scale;
    const toY = (wz) => cy + (wz - focus.z) * scale;

    mmCtx.clearRect(0, 0, w, h);

    // Background block
    mmCtx.fillStyle = '#18142a';
    mmCtx.fillRect(0, 0, w, h);

    // Atlantic ocean strip (East)
    const oceanX = toX(WORLD.waterlineX);
    mmCtx.fillStyle = '#114d6e';
    mmCtx.fillRect(oceanX, 0, w - oceanX, h);

    // Golden beach sand
    mmCtx.fillStyle = 'rgba(218, 190, 148, 0.35)';
    mmCtx.fillRect(toX(WORLD.boardwalkOuterX), 0, oceanX - toX(WORLD.boardwalkOuterX), h);

    // Coastal park lawn
    mmCtx.fillStyle = 'rgba(46, 110, 68, 0.45)';
    mmCtx.fillRect(toX(WORLD.parkInnerX), 0, toX(WORLD.parkOuterX) - toX(WORLD.parkInnerX), h);

    // Hotel blocks (West)
    mmCtx.fillStyle = 'rgba(255, 78, 184, 0.16)';
    mmCtx.fillRect(toX(WORLD.hotelBackX), toY(-120), toX(WORLD.hotelFrontX) - toX(WORLD.hotelBackX), 240 * scale);

    // Ocean Drive 4-lane road
    mmCtx.fillStyle = '#333447';
    mmCtx.fillRect(toX(-WORLD.roadHalfWidth), 0, WORLD.roadWidth * scale, h);

    // Center dashed yellow line
    mmCtx.strokeStyle = 'rgba(255, 190, 100, 0.65)';
    mmCtx.setLineDash([5, 5]);
    mmCtx.lineWidth = 1.5;
    mmCtx.beginPath();
    mmCtx.moveTo(toX(0), 0);
    mmCtx.lineTo(toX(0), h);
    mmCtx.stroke();
    mmCtx.setLineDash([]);

    // Crosswalks
    mmCtx.fillStyle = 'rgba(240, 240, 248, 0.45)';
    for (const cw of WORLD.crosswalks) {
      mmCtx.fillRect(toX(-WORLD.roadHalfWidth), toY(cw.z) - 2, WORLD.roadWidth * scale, 4);
    }

    // Pedestrian NPC dots
    mmCtx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    for (const npc of this.crowd.npcs) {
      const px = toX(npc.pivot.position.x);
      const py = toY(npc.pivot.position.z);
      if (px > -4 && px < w + 4 && py > -4 && py < h + 4) {
        mmCtx.beginPath();
        mmCtx.arc(px, py, 2, 0, Math.PI * 2);
        mmCtx.fill();
      }
    }

    // Inactive protagonist dot
    for (const ch of this.player.getAll()) {
      if (ch === active) continue;
      mmCtx.fillStyle = ch.accentColor;
      mmCtx.beginPath();
      mmCtx.arc(toX(ch.pivot.position.x), toY(ch.pivot.position.z), 4.2, 0, Math.PI * 2);
      mmCtx.fill();
      mmCtx.strokeStyle = '#fff';
      mmCtx.lineWidth = 1;
      mmCtx.stroke();
    }

    // Supercar icon
    mmCtx.fillStyle = '#ff5268';
    mmCtx.beginPath();
    mmCtx.arc(toX(carPos.x), toY(carPos.z), 4.5, 0, Math.PI * 2);
    mmCtx.fill();
    mmCtx.strokeStyle = '#fff';
    mmCtx.lineWidth = 1.2;
    mmCtx.stroke();

    // Active player arrow at center
    mmCtx.save();
    mmCtx.translate(cx, cy);
    const yaw = driving ? this.vehicle.getYaw() : active.yaw;
    mmCtx.rotate(Math.PI - yaw);
    mmCtx.fillStyle = active.accentColor;
    mmCtx.beginPath();
    mmCtx.moveTo(0, -6.5);
    mmCtx.lineTo(4.6, 5);
    mmCtx.lineTo(0, 2.5);
    mmCtx.lineTo(-4.6, 5);
    mmCtx.closePath();
    mmCtx.fill();
    mmCtx.restore();
  }

  _tick = (now) => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this._tick);

    const rawDt = (now - this.lastTime) * 0.001;
    this.lastTime = now;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05); // Clamp after tab suspension
    this.elapsed += dt;

    // 1. Input actions (Tab switch, F car enter/exit, L lights, C paint)
    this._handleGlobalActions();

    // 2. Player & Vehicle control
    this.vehicle.applyControls(this.input, dt);

    // 3. Fixed-step Cannon-es physics accumulator
    this.physicsAccum += dt;
    let steps = 0;
    while (this.physicsAccum >= FIXED_STEP && steps < MAX_SUBSTEPS) {
      this.physicsWorld.step(FIXED_STEP);
      this.physicsAccum -= FIXED_STEP;
      steps++;
    }
    this.vehicle.syncVisuals();

    // 4. Player character locomotion & spring-arm camera
    this.player.update(dt, this.input, this.vehicle);

    // 5. Autonomous living pedestrian crowd
    const active = this.player.getActive();
    const carPos = this.vehicle.getPosition(this._tmpCarPos);
    this.crowd.update(dt, {
      crosswalkGreen: this.city.crosswalkGreen,
      playerPos: active.inVehicle ? null : active.pivot.position,
      cameraPos: this.camera.position,
      carPos,
    });

    // 6. World animations (swaying palms, Atlantic ocean normals, neon pulse, crosswalk signal)
    this.city.update(dt, this.elapsed);

    // 7. Atmosphere shadow frustum & sky dome centering
    if (this.vehicle.state === 'driving') {
      this._tmpFocus.copy(carPos);
    } else {
      this._tmpFocus.copy(active.pivot.position);
    }
    this.atmosphere.update(this.elapsed, this._tmpFocus);

    // 8. Selective bloom HDR render
    this.atmosphere.render();

    // 9. Clear edge-triggered input presses & update HUD
    this.input.clearJustPressed();
    this._updateHUD();

    // FPS counter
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
    this.crowd?.dispose();
    this.vehicle?.dispose();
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
