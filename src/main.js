import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { WORLD } from './world/WorldLayout.js';
import { InputManager } from './core/InputManager.js';
import { AtmospherePipeline } from './graphics/AtmospherePipeline.js';
import { CityBuilder } from './world/CityBuilder.js';
import { DistrictExpander } from './world/DistrictExpander.js';
import { loadCharacterRig, retargetMissingClips } from './characters/AutoRigLoader.js';
import { PlayerController } from './characters/PlayerController.js';
import { CrowdManager } from './characters/CrowdManager.js';
import { EmoteController } from './characters/EmoteController.js';
import { VehiclePhysics } from './vehicles/VehiclePhysics.js';
import { TrafficManager } from './vehicles/TrafficManager.js';
import { WantedSystem } from './systems/WantedSystem.js';
import { DialogueSystem } from './ui/DialogueSystem.js';
import { MissionManager } from './systems/MissionManager.js';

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
    this.districts = null;
    this.player = null;
    this.crowd = null;
    this.emoteController = null;
    this.vehicle = null;
    this.traffic = null;
    this.wanted = null;
    this.dialogue = null;
    this.missions = null;

    this.rafId = 0;
    this.lastTime = 0;
    this.elapsed = 0;
    this.physicsAccum = 0;
    this.disposed = false;

    this.fpsFrames = 0;
    this.fpsAccum = 0;
    this.currentFps = 60;
    this._minimapFrame = 0;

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
      setLoading(10, 'Creating WebGL2 renderer & physics world…');

      const initialQuality = qualitySelect.value || 'high';
      const maxDpr = initialQuality === 'high' ? 1.5 : initialQuality === 'medium' ? 1.2 : 1.0;

      this.renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        powerPreference: 'high-performance',
      });
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
      this.renderer.setSize(window.innerWidth, window.innerHeight);

      this.scene = new THREE.Scene();
      this.camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.15, 860);

      this.physicsWorld = new CANNON.World({
        gravity: new CANNON.Vec3(0, -14.8, 0),
      });
      this.physicsWorld.broadphase = new CANNON.SAPBroadphase(this.physicsWorld);
      this.physicsWorld.allowSleep = true;
      this.physicsWorld.defaultContactMaterial.friction = 0.45;
      this.physicsWorld.defaultContactMaterial.restitution = 0.05;

      this.input = new InputManager(canvas);

      setLoading(20, 'Generating Miami sunset atmosphere & PMREM reflections…');
      this.atmosphere = new AtmospherePipeline(this.renderer, this.scene, this.camera, {
        quality: initialQuality,
      });

      setLoading(32, 'Building 3D Art Deco Ocean Drive, Downtown Plaza & Vice Harbor…');
      const maxAniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
      this.city = new CityBuilder(this.scene, this.physicsWorld, {
        maxAnisotropy: maxAniso,
        createPerimeterWalls: false,
      });
      this.districts = new DistrictExpander(this.scene, this.physicsWorld, {
        maxAnisotropy: maxAniso,
      });

      let manifest = null;
      try {
        const res = await fetch('/assets/manifest.json');
        if (res.ok) manifest = await res.json();
      } catch {
        // Optional diagnostic manifest
      }

      setLoading(48, 'Loading human pedestrian rig & casual Vice City PBR…');
      const npcRig = await loadCharacterRig('/assets/characters/npc_pedestrian.glb', {
        name: 'npc_pedestrian',
        facingYawOffset: 0,
        style: 'pedestrian_vice',
      });

      setLoading(60, 'Styling Marcus protagonist in modern Vice streetwear…');
      const maleRig = await loadCharacterRig('/assets/characters/npc_pedestrian.glb', {
        name: 'protagonist_male',
        facingYawOffset: 0,
        style: 'marcus_vice',
      });

      setLoading(72, 'Loading & retargeting Lucia protagonist rig…');
      const femaleRig = await loadCharacterRig('/assets/characters/protagonist_female.glb', {
        name: 'protagonist_female',
        facingYawOffset: 0,
      });
      retargetMissingClips(femaleRig, npcRig, ['idle', 'walk', 'run']);

      setLoading(84, 'Loading supercar GLB & tuning RaycastVehicle physics…');
      this.vehicle = new VehiclePhysics(this.scene, this.physicsWorld);
      await this.vehicle.load('/assets/vehicles/supercar.glb');

      const allOccluders = [...this.city.cameraOccluders, ...this.districts.cameraOccluders];
      const allObstacles = [...this.city.obstacles, ...this.districts.obstacles];
      const allBoxObstacles = [...(this.city.boxObstacles || []), ...(this.districts.boxObstacles || [])];
      const groundSampler = (x, z) => this.districts.sampleGroundHeight(x, z);

      this.player = new PlayerController(this.scene, this.camera, {
        occluders: allOccluders,
        obstacles: allObstacles,
        boxObstacles: allBoxObstacles,
        bounds: this.districts.bounds,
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

      setLoading(94, 'Spawning AI traffic, VCPD cruisers, crowd & Neon Tide campaign…');
      this.crowd = new CrowdManager(this.scene, allObstacles, { count: 15 });
      this.crowd.populate([npcRig, femaleRig]);

      this.emoteController = new EmoteController(this.scene, this.crowd);
      this.traffic = new TrafficManager(this.scene, this.districts.getTrafficLoops());
      this.wanted = new WantedSystem(this.scene, {
        obstacles: allObstacles,
        boxObstacles: allBoxObstacles,
        groundSampler,
      });
      this.dialogue = new DialogueSystem(this.camera);
      this.missions = new MissionManager(this.scene, {
        player: this.player,
        vehicle: this.vehicle,
        dialogue: this.dialogue,
        wanted: this.wanted,
        districts: this.districts,
      });

      this._bindUI();

      window.__GAME__ = {
        getStats: () => {
          const active = this.player.getActive();
          const carPos = this.vehicle.getPosition();
          return {
            fps: this.currentFps,
            district: this.districts.getDistrictAt(active.pivot.position.x, active.pivot.position.z),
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
            wantedStars: this.wanted.stars,
            trafficCount: this.traffic.vehicles.length,
            activeMission: this.missions.activeMission?.id || null,
            npcCount: this.crowd.npcs.length,
            manifestLoaded: Boolean(manifest),
            drawCalls: this.renderer.info.render.calls,
            triangles: this.renderer.info.render.triangles,
          };
        },
        switchCharacter: () => this.player.switchCharacter(),
        toggleHeadlights: () => this.vehicle.toggleHeadlights(),
        cyclePaint: () => this.vehicle.cyclePaint(),
        testWanted: () => this.wanted.cycleTestStar(),
        startMission: (id) => this.missions.startMission(id),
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
      this.atmosphere.setQuality(qualitySelect.value);
      qualitySelect.blur();
    });

    qualitySelect.addEventListener('keydown', (e) => {
      if (e.code === 'Space') {
        e.preventDefault();
        qualitySelect.blur();
      }
    });

    canvas.addEventListener('dblclick', () => {
      this.input.requestPointerLock();
    });
  }

  _handleGlobalActions() {
    if (this.input.consumePress('KeyM')) {
      this.missions.toggleMenu();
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
    const districtName = this.districts.getDistrictAt(focusPos.x, focusPos.z);
    hudMode.textContent = `${driving ? 'DRIVING' : 'ON FOOT'} · ${districtName}`;

    speedoCard.classList.toggle('hidden', !driving);
    if (driving) {
      speedVal.textContent = String(this.vehicle.speedKmh);
      gearVal.textContent = this.vehicle.gear;
    }

    if (nearCar) {
      promptPill.classList.remove('hidden');
      promptText.textContent = 'ENTER SUPERCAR';
    } else {
      promptPill.classList.add('hidden');
    }

    if ((this._minimapFrame++ & 1) === 0) {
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

    const carPos = this.vehicle.getPosition(this._tmpCarPos);
    const driving = this.vehicle.state === 'driving' || this.vehicle.state === 'entering';
    const playerWorldPos = driving ? carPos : active.pivot.position;

    // Derive player velocity & jump-into-water state for WorldPhysicsFoley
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

    this.crowd.update(dt, {
      crosswalkGreen: this.city.crosswalkGreen,
      playerPos: active.inVehicle ? null : active.pivot.position,
      cameraPos: this.camera.position,
      carPos,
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
    this.missions?.dispose();
    this.dialogue?.dispose();
    this.wanted?.dispose();
    this.traffic?.dispose();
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