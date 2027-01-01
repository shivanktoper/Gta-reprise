import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import {
  loadVehicleGLB,
  buildSemanticBoneMap,
  captureRigRestPose,
  restoreRigPose,
} from '../characters/AutoRigLoader.js';
import { WORLD } from '../world/WorldLayout.js';

const PAINT_PALETTE = [
  { name: 'Vice Sunset Red', color: '#c4162c' },
  { name: 'Miami Cyan', color: '#00a8c8' },
  { name: 'Pearl Flamingo', color: '#d9387a' },
  { name: 'Solar Gold', color: '#d99818' },
  { name: 'Obsidian Pearl', color: '#1b2029' },
];

const LAMP = {
  headOn: 6.0,
  headOff: 0.1,
  tailBrake: 7.5,
  tailRunning: 1.6,
  tailOff: 0.25,
};

const CAR_MODEL_Y_OFFSET = -0.52;
const SUSPENSION_STIFFNESS = 42;
const SUSPENSION_REST_LENGTH = 0.34;
const GRAVITY_ACCEL = 14.8;
const FIXED_STEP = 1 / 60;
const ENTER_EXIT_DEBOUNCE = 0.35;

function createPaintMaterial(name, color) {
  const paint = new THREE.MeshPhysicalMaterial({
    name,
    color: new THREE.Color(color),
    metalness: 0.72,
    roughness: 0.28,
    clearcoat: 1.0,
    clearcoatRoughness: 0.035,
    envMapIntensity: 1.75,
  });

  paint.onBeforeCompile = (shader) => {
    shader.uniforms.uFlakeFrequency = { value: 140.0 };
    shader.uniforms.uFlakeStrength = { value: 0.16 };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vFlakePosition;
        varying mat3 vFlakeNormalMatrix;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vFlakePosition = position * length( modelMatrix[ 0 ].xyz );
        vFlakeNormalMatrix = normalMatrix;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uFlakeFrequency;
        uniform float uFlakeStrength;
        varying vec3 vFlakePosition;
        varying mat3 vFlakeNormalMatrix;

        vec3 flakeHash( vec3 p ) {
          p = fract( p * vec3( 0.1031, 0.1030, 0.0973 ) );
          p += dot( p, p.yxz + 33.33 );
          return fract( ( p.xxy + p.yxx ) * p.zyx );
        }`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        {
          vec3 flakeCoord = vFlakePosition * uFlakeFrequency;
          float flakeFade = 1.0 - smoothstep( 0.6, 1.6, length( fwidth( flakeCoord ) ) );
          vec3 flakeTilt = flakeHash( floor( flakeCoord ) ) * 2.0 - 1.0;
          normal = normalize( normal + vFlakeNormalMatrix * normalize( flakeTilt + 1e-4 ) * uFlakeStrength * flakeFade );
        }`
      );
  };
  paint.customProgramCacheKey = () => 'vice-flake-paint-v1';
  return paint;
}

function createBrushedAlloyMaterial(name, mesh) {
  const geometry = mesh.geometry;
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const center = geometry.boundingBox.getCenter(new THREE.Vector3());
  const size = geometry.boundingBox.getSize(new THREE.Vector3());
  const axle = size.x <= size.y && size.x <= size.z
    ? new THREE.Vector3(1, 0, 0)
    : size.y <= size.z
      ? new THREE.Vector3(0, 1, 0)
      : new THREE.Vector3(0, 0, 1);
  mesh.updateWorldMatrix(true, false);
  const worldScale = mesh.getWorldScale(new THREE.Vector3()).x;

  const alloy = new THREE.MeshPhysicalMaterial({
    name,
    color: new THREE.Color('#b8bec8'),
    metalness: 1.0,
    roughness: 0.3,
    clearcoat: 0.35,
    clearcoatRoughness: 0.12,
    envMapIntensity: 1.9,
  });

  alloy.onBeforeCompile = (shader) => {
    shader.uniforms.uBrushCenter = { value: center };
    shader.uniforms.uBrushAxle = { value: axle };
    shader.uniforms.uBrushFrequency = { value: 320.0 * Math.abs(worldScale) };

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBrushPosition;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBrushPosition = position;');

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uBrushCenter;
        uniform vec3 uBrushAxle;
        uniform float uBrushFrequency;
        varying vec3 vBrushPosition;`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        {
          vec3 brushOffset = vBrushPosition - uBrushCenter;
          float brushRadius = length( brushOffset - uBrushAxle * dot( brushOffset, uBrushAxle ) ) * uBrushFrequency;
          float brushFade = 1.0 - smoothstep( 0.5, 1.5, fwidth( brushRadius ) );
          float brushNoise = fract( sin( floor( brushRadius ) * 12.9898 ) * 43758.5453 ) - 0.5;
          roughnessFactor = clamp( roughnessFactor + brushNoise * 0.24 * brushFade, 0.08, 1.0 );
          diffuseColor.rgb *= 1.0 + brushNoise * 0.16 * brushFade;
        }`
      );
  };
  alloy.customProgramCacheKey = () => 'vice-brushed-alloy-v1';
  return alloy;
}

/**
 * Drivable multi-model .glb vehicle backed by Cannon-es RaycastVehicle.
 * - Exits at actual car world position & ground height across all 5 regions
 * - Guards async loadVehicleGLB() against racing enter() / exit()
 * - Cleanly disposes swapped meshes/materials on hijackVehicleModel()
 * - Fixes hijack wheel pivots via root.worldToLocal(wCenter) & !/steering/i,
 *   applies accurate forward wheel spin sign once per render frame (zero >60Hz double integration),
 *   applies live Cannon-es suspension travel, separates front/rear wheel pivots for visual front steering
 * - Enforces a 0.35s enter/exit debounce so [F] never races
 * - Runs unified fixed-timestep (60Hz) drive integration so acceleration is identical at any FPS
 */
export class VehiclePhysics {
  constructor(scene, physicsWorld) {
    this.scene = scene;
    this.physicsWorld = physicsWorld;

    this.root = new THREE.Group();
    this.root.name = 'SupercarRoot';
    this.carModel = null;
    this.currentModelUrl = null;
    this.wheelNodes = [];
    this.steeringWheelNode = null;
    this.bodyMaterial = null;
    this.headlightLensMat = null;
    this.taillightLensMat = null;
    this.headlights = [];
    this.headlightsOn = true;
    this.paintIndex = 0;

    this.chassisBody = null;
    this.vehicle = null;
    this.wheelVisualMeshes = [];
    this._proceduralWheelPivots = [];
    this._modelMaterials = [];

    this.state = 'on_foot';
    this.driver = null;
    this._driverBoneMap = null;
    this._driverPrevTimeScale = 1;
    this.stateTimer = 0;
    this._enterExitCooldown = 0;
    this._hijackRequestId = 0;
    this._flippedTimer = 0;
    this._controlAccum = 0;
    this._chassisPitch = 0;
    this._chassisRoll = 0;
    this._baseModelY = CAR_MODEL_Y_OFFSET;

    this.seatLocalPos = new THREE.Vector3(-0.37, -0.92, 0.16);
    this.steeringCenterLocal = new THREE.Vector3(-0.37, 0.22, -0.35);

    this.currentSteer = 0;
    this.speedKmh = 0;
    this.isBraking = false;
    this.isReversing = false;
    this.gear = 'N';
    this.engineForceMult = 1.0;
    this.topSpeedMult = 1.0;
    this.bounds = { minX: -1200, maxX: 1200, minZ: -1200, maxZ: 1200 };
    this.groundSampler = null;

    this.ready = false;
    this._tmpQuat = new THREE.Quaternion();
    this._tmpQuat2 = new THREE.Quaternion();
    this._tmpQuat3 = new THREE.Quaternion();
    this._tmpVec = new THREE.Vector3();
    this._tmpVec2 = new THREE.Vector3();
    this._tmpVec3 = new THREE.Vector3();
    this._tmpVec4 = new THREE.Vector3();
    this._tmpVec5 = new THREE.Vector3();
    this._tmpVec6 = new THREE.Vector3();
    this._tmpVec7 = new THREE.Vector3();
    this._tmpVec8 = new THREE.Vector3();
    this._tmpDirCur = new THREE.Vector3();
    this._tmpDirDst = new THREE.Vector3();
    this._downforceVec = new CANNON.Vec3(0, 0, 0);
    this._zeroOffsetVec = new CANNON.Vec3(0, 0, 0);

    this._onKeyDown = (e) => {
      if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
      if (typeof window !== 'undefined' && (window.__viceMenuLocked || window.__viceModalOpen)) return;
      if (e.code === 'KeyR' && !e.repeat && this.state === 'driving') {
        this.selfRight();
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', this._onKeyDown);
    }
  }

  async load(url = '/models/cars/ferrari.glb') {
    this.currentModelUrl = url;
    const gltf = await loadVehicleGLB(url);
    const rawModel = gltf.scene.clone(true);
    this._setupVisualModel(rawModel);

    const wheelNames = ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'];
    this.wheelNodes = wheelNames.map((n) => this.carModel.getObjectByName(n)).filter(Boolean);
    this.steeringWheelNode = this.carModel.getObjectByName('steering_wheel');

    this.carModel.updateMatrixWorld(true);
    const rawCoords = [];
    const wheelRadii = [];
    const box = new THREE.Box3();
    const boxCenter = new THREE.Vector3();
    const boxSize = new THREE.Vector3();
    const worldScale = new THREE.Vector3();
    const worldQuat = new THREE.Quaternion();

    for (let i = 0; i < this.wheelNodes.length; i++) {
      const wn = this.wheelNodes[i];
      box.setFromObject(wn);
      box.getCenter(boxCenter);
      box.getSize(boxSize);

      const archLocal = this.carModel.worldToLocal(boxCenter.clone());
      rawCoords.push(archLocal);
      wheelRadii.push(Math.max(0.28, boxSize.y * 0.5));

      const axleWorld = wn.getWorldPosition(new THREE.Vector3());
      const geoOffset = axleWorld.sub(boxCenter);
      wn.getWorldScale(worldScale);
      wn.getWorldQuaternion(worldQuat);

      const wheelPivot = new THREE.Group();
      wheelPivot.name = `Pivot_${wn.name}`;
      wn.parent.remove(wn);
      wn.position.copy(geoOffset);
      wn.scale.copy(worldScale);
      wn.quaternion.copy(worldQuat);
      wheelPivot.add(wn);
      this.scene.add(wheelPivot);
      this.wheelVisualMeshes.push(wheelPivot);
    }

    const symmetricCoords = this._symmetrizeWheelCoords(rawCoords);

    this._baseModelY = CAR_MODEL_Y_OFFSET;
    this.carModel.position.y = this._baseModelY;
    this.root.add(this.carModel);
    this.root.updateMatrixWorld(true);

    if (this.steeringWheelNode) {
      const swBox = new THREE.Box3().setFromObject(this.steeringWheelNode);
      const swCenterWorld = swBox.getCenter(new THREE.Vector3());
      this.root.worldToLocal(swCenterWorld);
      this.steeringCenterLocal.copy(swCenterWorld);
      this.seatLocalPos.set(
        swCenterWorld.x,
        swCenterWorld.y - 1.18,
        swCenterWorld.z + 0.44
      );
    }

    for (const hx of [-0.68, 0.68]) {
      const spot = new THREE.SpotLight('#eef4ff', 42, 65, Math.PI / 4.2, 0.52, 1.4);
      spot.position.set(hx, 0.62, -2.05);
      spot.target.position.set(hx * 0.9, 0.08, -14);
      this.root.add(spot);
      this.root.add(spot.target);
      this.headlights.push(spot);
    }

    this.rearGlow = new THREE.PointLight('#ff1832', 4.5, 9, 1.8);
    this.rearGlow.position.set(0, 0.62, 2.55);
    this.root.add(this.rearGlow);

    this.scene.add(this.root);

    this._initPhysics(symmetricCoords, wheelRadii);
    this.ready = true;
    return this;
  }

  _disposeCurrentVisualMaterials() {
    for (const m of this._modelMaterials) {
      m?.dispose?.();
    }
    this._modelMaterials.length = 0;
  }

  _disposeSwappedCarModel() {
    if (this.carModel) {
      this.root.remove(this.carModel);
      this.carModel.traverse((o) => {
        if (o.isMesh && o.geometry && o.geometry.userData?._procedural) {
          o.geometry.dispose();
        }
      });
      this.carModel = null;
    }
    for (const p of this._proceduralWheelPivots) {
      this.root.remove(p);
    }
    this._proceduralWheelPivots.length = 0;
    this._disposeCurrentVisualMaterials();
  }

  _setupVisualModel(model) {
    this._disposeCurrentVisualMaterials();
    this.carModel = model;
    this.carModel.name = 'SupercarMesh';
    this.bodyMaterial = null;
    this.headlightLensMat = null;
    this.taillightLensMat = null;

    this.carModel.traverse((obj) => {
      if (!obj.isMesh) return;
      obj.castShadow = true;
      obj.receiveShadow = true;

      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      const nextMats = mats.map((m) => {
        if (!m) return m;
        const mName = m.name || '';
        const oName = obj.name || '';

        if (/Body_Color|carpaint|paint|chassis/i.test(mName) || /^body$/i.test(oName)) {
          if (!this.bodyMaterial) {
            this.bodyMaterial = createPaintMaterial(mName, PAINT_PALETTE[this.paintIndex].color);
            this._modelMaterials.push(this.bodyMaterial);
          }
          return this.bodyMaterial;
        }

        if (/Glass_Gray|window|windshield/i.test(mName) || /^glass$/i.test(oName)) {
          const glass = new THREE.MeshPhysicalMaterial({
            name: mName,
            color: '#0a1118',
            metalness: 0.2,
            roughness: 0.03,
            clearcoat: 1.0,
            clearcoatRoughness: 0.03,
            ior: 1.52,
            transparent: true,
            opacity: 0.68,
            depthWrite: false,
            envMapIntensity: 2.3,
          });
          this._modelMaterials.push(glass);
          return glass;
        }

        if (/(^|[_\s])(rim|alloy)s?([_\s]|$)/i.test(mName) || /^rim_[fr][lr]/i.test(oName)) {
          const alloy = createBrushedAlloyMaterial(mName, obj);
          this._modelMaterials.push(alloy);
          return alloy;
        }

        if (/Taillight_Glass|lights_red|brake|taillight|rear_?light/i.test(`${mName} ${oName}`)) {
          if (!this.taillightLensMat) {
            this.taillightLensMat = new THREE.MeshStandardMaterial({
              name: mName,
              color: '#2a0206',
              emissive: new THREE.Color('#ff0a1e'),
              emissiveIntensity: this.headlightsOn ? LAMP.tailRunning : LAMP.tailOff,
              roughness: 0.12,
              metalness: 0.1,
            });
            this._modelMaterials.push(this.taillightLensMat);
          }
          return this.taillightLensMat;
        }

        if (/Projector_Glass|Turn_Signal_LED|headlight|front_?light|^leds?$|^lights$/i.test(`${mName} ${oName}`)) {
          if (!this.headlightLensMat) {
            this.headlightLensMat = new THREE.MeshStandardMaterial({
              name: mName,
              color: '#20252c',
              emissive: new THREE.Color('#e6f1ff'),
              emissiveIntensity: this.headlightsOn ? LAMP.headOn : LAMP.headOff,
              roughness: 0.06,
              metalness: 0.1,
            });
            this._modelMaterials.push(this.headlightLensMat);
          }
          return this.headlightLensMat;
        }

        if (/metal_chrome/i.test(mName)) {
          const chrome = m.clone();
          chrome.metalness = 1.0;
          chrome.roughness = 0.08;
          chrome.envMapIntensity = 2.0;
          this._modelMaterials.push(chrome);
          return chrome;
        } else if (/Carbon_Fiber/i.test(mName)) {
          const cf = m.clone();
          cf.roughness = 0.28;
          cf.metalness = 0.35;
          this._modelMaterials.push(cf);
          return cf;
        }

        return m;
      });

      obj.material = Array.isArray(obj.material) ? nextMats : nextMats[0];
    });
  }

  selfRight() {
    if (!this.chassisBody) return false;
    const yaw = this.getYaw();
    this.chassisBody.position.y += 0.85;
    this.chassisBody.quaternion.setFromEuler(0, yaw, 0);
    this.chassisBody.angularVelocity.set(0, 0, 0);
    this.chassisBody.velocity.y = Math.max(0, this.chassisBody.velocity.y);
    this._flippedTimer = 0;
    this.syncVisuals();
    return true;
  }

  setPerformanceMult(mult = 1.0) {
    const safe = Math.max(0.7, Math.min(2.0, Number(mult) || 1.0));
    this.engineForceMult = safe;
    this.topSpeedMult = Math.sqrt(safe);
  }

  setWorldContext({ bounds = null, groundSampler = null } = {}) {
    if (bounds) {
      this.bounds = {
        minX: Math.min(bounds.minX ?? -1200, -260),
        maxX: Math.max(bounds.maxX ?? 1200, 260),
        minZ: Math.min(bounds.minZ ?? -1200, -260),
        maxZ: Math.max(bounds.maxZ ?? 1200, 260),
      };
    }
    if (groundSampler) this.groundSampler = groundSampler;
  }

  async hijackVehicleModel(url, worldPos, worldYaw, driver) {
    if (!url || !this.chassisBody || this.state !== 'on_foot' || this._enterExitCooldown > 0) {
      return false;
    }

    const reqId = ++this._hijackRequestId;

    let gltf;
    try {
      gltf = await loadVehicleGLB(url);
    } catch {
      return false;
    }

    // Abort cleanly if enter() / exit() / another hijack raced while awaiting loadVehicleGLB()
    if (reqId !== this._hijackRequestId || this.state !== 'on_foot' || this._enterExitCooldown > 0) {
      return false;
    }

    const gy = this.groundSampler ? this.groundSampler(worldPos.x, worldPos.z, worldPos.y) : worldPos.y;
    const safeGy = Number.isFinite(gy) ? gy : 0;
    const isSupercar = /supercar|ferrari/i.test(url);
    const bodyYaw = isSupercar ? worldYaw : worldYaw + Math.PI;

    this.chassisBody.position.set(worldPos.x, Math.max(safeGy + 0.58, 0.58), worldPos.z);
    this.chassisBody.quaternion.setFromEuler(0, bodyYaw, 0);
    this.chassisBody.velocity.set(0, 0, 0);
    this.chassisBody.angularVelocity.set(0, 0, 0);
    this._chassisPitch = 0;
    this._chassisRoll = 0;
    this.syncVisuals();

    if (this.currentModelUrl !== url) {
      this.currentModelUrl = url;
      const nextModel = gltf.scene.clone(true);

      this._disposeSwappedCarModel();
      for (const wp of this.wheelVisualMeshes) {
        wp.visible = false;
      }
      this.steeringWheelNode = null;

      nextModel.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(nextModel);
      const size = box.getSize(new THREE.Vector3());
      const srcLen = Math.max(size.x, size.z);
      if (srcLen > 0.1) {
        if (size.x > size.z * 1.15) nextModel.rotation.y = Math.PI * 0.5;
        if (!isSupercar) nextModel.rotation.y += Math.PI;
        nextModel.scale.multiplyScalar(4.4 / srcLen);
      }
      nextModel.updateMatrixWorld(true);
      const normBox = new THREE.Box3().setFromObject(nextModel);
      const center = normBox.getCenter(new THREE.Vector3());
      nextModel.position.x -= center.x;
      nextModel.position.y -= normBox.min.y + 0.48;
      nextModel.position.z -= center.z;
      this._baseModelY = nextModel.position.y;

      this._setupVisualModel(nextModel);
      this.root.add(nextModel);
      this.root.updateMatrixWorld(true);

      this.steeringWheelNode = nextModel.getObjectByName('steering_wheel') || null;
      if (this.steeringWheelNode) {
        const swBox = new THREE.Box3().setFromObject(this.steeringWheelNode);
        const swCenterWorld = swBox.getCenter(new THREE.Vector3());
        this.root.worldToLocal(swCenterWorld);
        this.steeringCenterLocal.copy(swCenterWorld);
        this.seatLocalPos.set(
          swCenterWorld.x,
          swCenterWorld.y - 1.18,
          swCenterWorld.z + 0.44
        );
      } else {
        this.steeringCenterLocal.set(-0.37, 0.24, -0.32);
        this.seatLocalPos.set(-0.37, -0.92, 0.16);
      }

      const finalLocalBox = new THREE.Box3().setFromObject(nextModel);
      const frontZ = finalLocalBox.min.z;
      const rearZ = finalLocalBox.max.z;
      for (let i = 0; i < this.headlights.length; i++) {
        const hx = i === 0 ? -0.68 : 0.68;
        this.headlights[i].position.set(hx, 0.62, frontZ + 0.1);
        this.headlights[i].target.position.set(hx * 0.9, 0.08, frontZ - 12);
        this.headlights[i].intensity = this.headlightsOn ? 42 : 0;
      }
      if (this.rearGlow) {
        this.rearGlow.position.set(0, 0.62, rearZ + 0.25);
        this.rearGlow.intensity = this.headlightsOn ? 4.5 : 0.5;
      }

      const wheelCandidates = [];
      nextModel.traverse((o) => {
        if (
          /(wheel|tire|tyre)/i.test(o.name || '') &&
          !/steering/i.test(o.name || '') &&
          !/(wheel|tire|tyre)/i.test(o.parent?.name || '')
        ) {
          wheelCandidates.push(o);
        }
      });

      this.root.updateMatrixWorld(true);
      const wBox = new THREE.Box3();
      const wCenter = new THREE.Vector3();
      for (const w of wheelCandidates) {
        wBox.setFromObject(w);
        if (wBox.isEmpty()) continue;
        wBox.getCenter(wCenter);
        const wSize = wBox.getSize(new THREE.Vector3());
        const localCenter = this.root.worldToLocal(wCenter.clone());

        const isFront = localCenter.z < 0;
        const isRight = localCenter.x >= 0;
        const wheelIndex = (isFront ? 0 : 2) + (isRight ? 1 : 0);

        const steerGroup = new THREE.Group();
        steerGroup.name = `HijackWheelSteer_${w.name}`;
        steerGroup.position.copy(localCenter);
        steerGroup.userData.isFront = isFront;
        steerGroup.userData.wheelIndex = wheelIndex;
        steerGroup.userData.baseLocalPos = localCenter.clone();
        steerGroup.userData.wheelRadius = Math.max(0.26, wSize.y * 0.5);
        this.root.add(steerGroup);

        const spinPivot = new THREE.Group();
        spinPivot.name = `HijackWheelSpin_${w.name}`;
        steerGroup.add(spinPivot);
        spinPivot.updateMatrixWorld(true);
        spinPivot.attach(w);
        this._proceduralWheelPivots.push(steerGroup);
      }
    } else if (this.wheelVisualMeshes.length > 0 && !this._proceduralWheelPivots.length) {
      for (const wp of this.wheelVisualMeshes) {
        wp.visible = true;
      }
    }

    this.syncVisuals();
    return this.enter(driver);
  }

  _symmetrizeWheelCoords(rawCoords) {
    const fallback = [
      new THREE.Vector3(-0.835, 0.36, -1.155),
      new THREE.Vector3(0.835, 0.36, -1.155),
      new THREE.Vector3(-0.835, 0.36, 1.495),
      new THREE.Vector3(0.835, 0.36, 1.495),
    ];
    if (rawCoords.length < 4) return fallback;

    const frontHalfTrack = (Math.abs(rawCoords[0].x) + Math.abs(rawCoords[1].x)) * 0.5;
    const frontY = (rawCoords[0].y + rawCoords[1].y) * 0.5;
    const rearY = (rawCoords[2].y + rawCoords[3].y) * 0.5;
    const frontZ = (rawCoords[0].z + rawCoords[1].z) * 0.5;
    const rearZ = (rawCoords[2].z + rawCoords[3].z) * 0.5;

    return [
      new THREE.Vector3(-frontHalfTrack, frontY, frontZ),
      new THREE.Vector3(frontHalfTrack, frontY, frontZ),
      new THREE.Vector3(-frontHalfTrack, rearY, rearZ),
      new THREE.Vector3(frontHalfTrack, rearY, rearZ),
    ];
  }

  _initPhysics(wheelOffsets, wheelRadii) {
    const sp = WORLD.spawns.supercar;

    const chassisMaterial = new CANNON.Material('chassis');
    chassisMaterial.friction = 0.02;
    chassisMaterial.restitution = 0.05;

    const chassisShape = new CANNON.Box(new CANNON.Vec3(0.92, 0.30, 2.08));
    this.chassisBody = new CANNON.Body({
      mass: 1480,
      material: chassisMaterial,
      linearDamping: 0.01,
      angularDamping: 0.16,
      allowSleep: false,
    });
    this.chassisBody.addShape(chassisShape, new CANNON.Vec3(0, 0.38, 0.06));
    this.chassisBody.position.set(sp.x, Math.max(0.58, sp.y + 0.58), sp.z);
    this.chassisBody.quaternion.setFromEuler(0, sp.yaw, 0);

    this.vehicle = new CANNON.RaycastVehicle({
      chassisBody: this.chassisBody,
      indexRightAxis: 0,
      indexUpAxis: 1,
      indexForwardAxis: 2,
    });

    const eqCompression = GRAVITY_ACCEL / (4 * SUSPENSION_STIFFNESS);
    const eqLength = SUSPENSION_REST_LENGTH - eqCompression;

    for (let i = 0; i < 4; i++) {
      const isFront = i < 2;
      const wc = wheelOffsets[i];
      const radius = wheelRadii[i] || 0.358;

      const archY = wc.y + CAR_MODEL_Y_OFFSET;
      const connectionY = archY + eqLength;

      this.vehicle.addWheel({
        radius,
        directionLocal: new CANNON.Vec3(0, -1, 0),
        suspensionStiffness: SUSPENSION_STIFFNESS,
        suspensionRestLength: SUSPENSION_REST_LENGTH,
        frictionSlip: isFront ? 4.8 : 4.2,
        dampingRelaxation: 2.3,
        dampingCompression: 3.8,
        maxSuspensionForce: 140000,
        rollInfluence: 0.035,
        axleLocal: new CANNON.Vec3(1, 0, 0),
        maxSuspensionTravel: 0.28,
        customSlidingRotationalSpeed: -30,
        useCustomSlidingRotationalSpeed: true,
        chassisConnectionPointLocal: new CANNON.Vec3(wc.x, connectionY, wc.z),
        isFrontWheel: isFront,
      });
    }

    this.vehicle.addToWorld(this.physicsWorld);
    this.syncVisuals();
  }

  getPosition(out = new THREE.Vector3()) {
    if (!this.chassisBody) return out.set(WORLD.spawns.supercar.x, 0, WORLD.spawns.supercar.z);
    return out.set(this.chassisBody.position.x, this.chassisBody.position.y, this.chassisBody.position.z);
  }

  getForward(out = new THREE.Vector3()) {
    out.set(0, 0, -1).applyQuaternion(this.root.quaternion);
    return out.normalize();
  }

  getYaw() {
    const f = this.getForward(this._tmpVec);
    return Math.atan2(f.x, f.z);
  }

  isNear(pos, maxDist = 4.2) {
    if (!this.ready) return false;
    const cp = this.getPosition(this._tmpVec);
    const dx = pos.x - cp.x;
    const dz = pos.z - cp.z;
    return dx * dx + dz * dz <= maxDist * maxDist;
  }

  toggleHeadlights() {
    this.headlightsOn = !this.headlightsOn;
    for (const h of this.headlights) h.intensity = this.headlightsOn ? 42 : 0;
    if (this.headlightLensMat) {
      this.headlightLensMat.emissiveIntensity = this.headlightsOn ? LAMP.headOn : LAMP.headOff;
    }
    return this.headlightsOn;
  }

  cyclePaint() {
    this.paintIndex = (this.paintIndex + 1) % PAINT_PALETTE.length;
    if (this.bodyMaterial) {
      this.bodyMaterial.color.set(PAINT_PALETTE[this.paintIndex].color);
    }
    return PAINT_PALETTE[this.paintIndex].name;
  }

  enter(protagonist) {
    if (this.state !== 'on_foot' || this._enterExitCooldown > 0) return false;
    this._hijackRequestId++;
    this._enterExitCooldown = ENTER_EXIT_DEBOUNCE;
    this.driver = protagonist;
    this.state = 'entering';
    this.stateTimer = 0.24;

    if (protagonist?.pivot) {
      protagonist.pivot.visible = true;
      if (!protagonist.pivot.userData._restPose) {
        captureRigRestPose(protagonist.pivot);
      }
      this._driverBoneMap = buildSemanticBoneMap(protagonist.pivot).boneMap;
      if (protagonist.animator?.mixer) {
        this._driverPrevTimeScale = protagonist.animator.mixer.timeScale ?? 1;
        protagonist.animator.play?.('idle', { fadeDuration: 0.12 });
        protagonist.animator.mixer.timeScale = 0;
      }
    }
    return true;
  }

  exit() {
    if ((this.state !== 'driving' && this.state !== 'entering') || this._enterExitCooldown > 0) return null;
    this._hijackRequestId++;
    this._enterExitCooldown = ENTER_EXIT_DEBOUNCE;
    this.state = 'exiting';
    this.stateTimer = 0.16;
    const exitingDriver = this.driver;

    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.root.quaternion).normalize();
    const carPos = this.getPosition(new THREE.Vector3());

    const minX = Math.min(this.bounds?.minX ?? -1200, carPos.x - 10, -1200);
    const maxX = Math.max(this.bounds?.maxX ?? 1200, carPos.x + 10, 1200);
    const minZ = Math.min(this.bounds?.minZ ?? -1200, carPos.z - 10, -1200);
    const maxZ = Math.max(this.bounds?.maxZ ?? 1200, carPos.z + 10, 1200);

    let exitPos = carPos.clone().addScaledVector(right, -2.15);
    if (exitPos.x < minX + 0.6) {
      exitPos = carPos.clone().addScaledVector(right, 2.15);
    }
    exitPos.x = THREE.MathUtils.clamp(exitPos.x, minX + 0.5, maxX - 0.5);
    exitPos.z = THREE.MathUtils.clamp(exitPos.z, minZ + 0.5, maxZ - 0.5);

    const sampledY = this.groundSampler
      ? this.groundSampler(exitPos.x, exitPos.z, carPos.y)
      : Math.max(0, carPos.y - 0.58);
    exitPos.y = Number.isFinite(sampledY) ? sampledY : Math.max(0, carPos.y - 0.58);

    if (exitingDriver?.pivot) {
      exitingDriver.pivot.visible = true;
      restoreRigPose(exitingDriver.pivot);
      exitingDriver.pivot.position.copy(exitPos);
      exitingDriver.pivot.rotation.set(0, this.getYaw(), 0);
      if (exitingDriver.animator?.mixer) {
        exitingDriver.animator.mixer.timeScale = this._driverPrevTimeScale || 1;
      }
    }
    this._driverBoneMap = null;

    return { driver: exitingDriver, exitPos };
  }

  _aimBoneToward(bone, childBone, targetWorldDir, blend = 1.0) {
    if (!bone || !childBone) return;
    bone.updateMatrixWorld(true);
    childBone.updateMatrixWorld(true);

    const bPos = this._tmpVec2;
    const cPos = this._tmpVec3;
    bone.getWorldPosition(bPos);
    childBone.getWorldPosition(cPos);

    const curDir = this._tmpDirCur.subVectors(cPos, bPos);
    if (curDir.lengthSq() < 1e-6) return;
    curDir.normalize();

    const dstDir = this._tmpDirDst.copy(targetWorldDir).normalize();
    const deltaW = this._tmpQuat.setFromUnitVectors(curDir, dstDir);

    const curWorldQ = this._tmpQuat2;
    bone.getWorldQuaternion(curWorldQ);
    const targetWorldQ = deltaW.multiply(curWorldQ);

    if (bone.parent) {
      const parentWorldQ = this._tmpQuat3;
      bone.parent.getWorldQuaternion(parentWorldQ);
      targetWorldQ.premultiply(parentWorldQ.invert());
    }
    targetWorldQ.normalize();

    if (blend < 0.999) {
      bone.quaternion.slerp(targetWorldQ, blend);
    } else {
      bone.quaternion.copy(targetWorldQ);
    }
    bone.updateMatrixWorld(true);
  }

  syncDriverPose() {
    if (!this.driver || !this.driver.pivot) return;
    if (this.state !== 'driving' && this.state !== 'entering') return;

    const pivot = this.driver.pivot;
    pivot.visible = true;

    const seatWorld = this._tmpVec.copy(this.seatLocalPos);
    this.root.localToWorld(seatWorld);
    pivot.position.copy(seatWorld);

    const rot180 = this._tmpQuat.setFromAxisAngle(this._tmpVec4.set(0, 1, 0), Math.PI);
    pivot.quaternion.copy(this.root.quaternion).multiply(rot180);
    pivot.updateMatrixWorld(true);

    const bm = this._driverBoneMap;
    if (!bm) return;

    restoreRigPose(pivot);
    pivot.updateMatrixWorld(true);

    if (bm.hips) {
      bm.hips.position.y -= 0.14 / Math.max(0.01, pivot.children[0]?.scale?.y || 1);
      bm.hips.updateMatrixWorld(true);
    }

    const carQuat = this.root.quaternion;
    const carForward = this._tmpVec4.set(0, 0, -1).applyQuaternion(carQuat).normalize();
    const carRight = this._tmpVec5.set(1, 0, 0).applyQuaternion(carQuat).normalize();
    const carUp = this._tmpVec6.set(0, 1, 0).applyQuaternion(carQuat).normalize();

    this._aimBoneToward(
      bm.spine,
      bm.spine1 || bm.spine2 || bm.neck,
      this._tmpVec7.copy(carUp).multiplyScalar(0.95).addScaledVector(carForward, -0.22)
    );
    this._aimBoneToward(
      bm.neck || bm.head,
      bm.head,
      this._tmpVec7.copy(carUp).multiplyScalar(0.98).addScaledVector(carForward, 0.12)
    );

    this._aimBoneToward(
      bm.leftUpperLeg,
      bm.leftLowerLeg,
      this._tmpVec7.copy(carForward).multiplyScalar(0.94).addScaledVector(carUp, 0.22).addScaledVector(carRight, -0.14)
    );
    this._aimBoneToward(
      bm.rightUpperLeg,
      bm.rightLowerLeg,
      this._tmpVec7.copy(carForward).multiplyScalar(0.94).addScaledVector(carUp, 0.22).addScaledVector(carRight, 0.14)
    );
    this._aimBoneToward(
      bm.leftLowerLeg,
      bm.leftFoot,
      this._tmpVec7.copy(carForward).multiplyScalar(0.48).addScaledVector(carUp, -0.88)
    );
    this._aimBoneToward(
      bm.rightLowerLeg,
      bm.rightFoot,
      this._tmpVec7.copy(carForward).multiplyScalar(0.48).addScaledVector(carUp, -0.88)
    );

    this._aimBoneToward(
      bm.leftUpperArm,
      bm.leftLowerArm,
      this._tmpVec7.copy(carForward).multiplyScalar(0.70).addScaledVector(carUp, -0.58).addScaledVector(carRight, -0.32)
    );
    this._aimBoneToward(
      bm.rightUpperArm,
      bm.rightLowerArm,
      this._tmpVec7.copy(carForward).multiplyScalar(0.70).addScaledVector(carUp, -0.58).addScaledVector(carRight, 0.32)
    );

    const wheelAngle = this.currentSteer * 2.4;
    const rimRadius = 0.175;
    const swCenterWorld = this._tmpVec7.copy(this.steeringCenterLocal);
    this.root.localToWorld(swCenterWorld);

    const gripAngleL = Math.PI - 0.35 + wheelAngle;
    const gripAngleR = 0.35 + wheelAngle;

    if (bm.leftLowerArm && bm.leftHand) {
      const gripWorldL = this._tmpVec8.copy(swCenterWorld)
        .addScaledVector(carRight, Math.cos(gripAngleL) * rimRadius)
        .addScaledVector(carUp, Math.sin(gripAngleL) * rimRadius * 0.78)
        .addScaledVector(carForward, -Math.sin(gripAngleL) * rimRadius * 0.35);
      const elbowPosL = bm.leftLowerArm.getWorldPosition(this._tmpVec2);
      this._aimBoneToward(bm.leftLowerArm, bm.leftHand, gripWorldL.sub(elbowPosL));
    }
    if (bm.rightLowerArm && bm.rightHand) {
      const gripWorldR = this._tmpVec8.copy(swCenterWorld)
        .addScaledVector(carRight, Math.cos(gripAngleR) * rimRadius)
        .addScaledVector(carUp, Math.sin(gripAngleR) * rimRadius * 0.78)
        .addScaledVector(carForward, -Math.sin(gripAngleR) * rimRadius * 0.35);
      const elbowPosR = bm.rightLowerArm.getWorldPosition(this._tmpVec2);
      this._aimBoneToward(bm.rightLowerArm, bm.rightHand, gripWorldR.sub(elbowPosR));
    }

    this.driver.yaw = this.getYaw();
  }

  _updateProceduralWheelVisuals(forwardSpeed, dt) {
    if (this._proceduralWheelPivots.length === 0) return;
    for (let i = 0; i < this._proceduralWheelPivots.length; i++) {
      const steerGroup = this._proceduralWheelPivots[i];
      if (steerGroup.userData.isFront) {
        steerGroup.rotation.y = this.currentSteer;
      }
      const radius = steerGroup.userData.wheelRadius || 0.35;
      const spin = (forwardSpeed * dt) / radius;
      const spinPivot = steerGroup.children[0];
      if (spinPivot) {
        spinPivot.rotation.x -= spin;
      }
    }
  }

  _stepDrivePhysics(fixedDt, forward, right, handbrake) {
    const forwardVec = this.getForward(this._tmpVec);
    const vel = this.chassisBody.velocity;
    const forwardSpeed = vel.x * forwardVec.x + vel.z * forwardVec.z;

    const maxSteer = THREE.MathUtils.lerp(0.58, 0.26, Math.min(1, Math.abs(forwardSpeed) / 38));
    const targetSteer = -right * maxSteer;
    const steerAlpha = 1 - Math.exp(-9.0 * fixedDt);
    this.currentSteer = THREE.MathUtils.lerp(this.currentSteer, targetSteer, steerAlpha);

    this.vehicle.setSteeringValue(this.currentSteer, 0);
    this.vehicle.setSteeringValue(this.currentSteer, 1);

    if (this.vehicle.wheelInfos[2] && this.vehicle.wheelInfos[3]) {
      const rearGrip = handbrake ? 1.15 : 4.2;
      this.vehicle.wheelInfos[2].frictionSlip = rearGrip;
      this.vehicle.wheelInfos[3].frictionSlip = rearGrip;
    }

    const wheelsOnGround =
      this.vehicle.wheelInfos.some((w) => w.raycastResult?.hasHit) ||
      (Math.abs(vel.y) < 1.5);

    const topSpeedMs = 45.8 * this.topSpeedMult;
    const maxReverseMs = 18.0;
    let engineForce = 0;
    let brakeForce = 0;

    this.isBraking = false;
    this.isReversing = false;

    if (handbrake) {
      brakeForce = 28;
      this.isBraking = true;
      if (wheelsOnGround && Math.abs(forwardSpeed) > 1.5) {
        const decel = Math.sign(forwardSpeed) * Math.min(Math.abs(forwardSpeed), 8.5 * fixedDt);
        vel.x -= forwardVec.x * decel;
        vel.z -= forwardVec.z * decel;
      }
    } else if (forward > 0) {
      if (forwardSpeed < -1.2) {
        brakeForce = 115;
        this.isBraking = true;
        if (wheelsOnGround) {
          const stopStep = Math.min(Math.abs(forwardSpeed), 22.0 * fixedDt);
          vel.x += forwardVec.x * stopStep;
          vel.z += forwardVec.z * stopStep;
        }
      } else if (forwardSpeed < topSpeedMs) {
        const normSpeed = Math.max(0, forwardSpeed) / topSpeedMs;
        const accelCurve = 12.2 * this.engineForceMult * (1.0 - 0.72 * Math.pow(normSpeed, 1.3));
        const aeroDrag = 0.0011 * forwardSpeed * Math.abs(forwardSpeed);
        const netAccel = Math.max(0.45, accelCurve - aeroDrag);
        engineForce = -2300 * this.engineForceMult;

        if (wheelsOnGround) {
          const dv = Math.min(topSpeedMs - forwardSpeed, netAccel * fixedDt);
          vel.x += forwardVec.x * dv;
          vel.z += forwardVec.z * dv;
        }
      } else {
        const excess = forwardSpeed - topSpeedMs;
        vel.x -= forwardVec.x * Math.min(excess, 4.0 * fixedDt);
        vel.z -= forwardVec.z * Math.min(excess, 4.0 * fixedDt);
      }
    } else if (forward < 0) {
      if (forwardSpeed > 1.2) {
        brakeForce = 120;
        this.isBraking = true;
        if (wheelsOnGround) {
          const stopStep = Math.min(forwardSpeed, 24.0 * fixedDt);
          vel.x -= forwardVec.x * stopStep;
          vel.z -= forwardVec.z * stopStep;
        }
      } else if (forwardSpeed > -maxReverseMs) {
        engineForce = 1800;
        this.isReversing = true;
        if (wheelsOnGround) {
          const revDv = Math.min(maxReverseMs + forwardSpeed, 7.2 * fixedDt);
          vel.x -= forwardVec.x * revDv;
          vel.z -= forwardVec.z * revDv;
        }
      }
    } else {
      brakeForce = 0.8;
      if (wheelsOnGround && Math.abs(forwardSpeed) > 0.05) {
        const coastDrag = Math.min(Math.abs(forwardSpeed), (1.35 + 0.04 * Math.abs(forwardSpeed)) * fixedDt);
        const s = Math.sign(forwardSpeed);
        vel.x -= forwardVec.x * coastDrag * s;
        vel.z -= forwardVec.z * coastDrag * s;
      }
    }

    this.vehicle.applyEngineForce(engineForce * 0.35, 0);
    this.vehicle.applyEngineForce(engineForce * 0.35, 1);
    this.vehicle.applyEngineForce(engineForce * 0.78, 2);
    this.vehicle.applyEngineForce(engineForce * 0.78, 3);

    this.vehicle.setBrake(brakeForce, 0);
    this.vehicle.setBrake(brakeForce, 1);
    this.vehicle.setBrake(handbrake ? 110 : brakeForce, 2);
    this.vehicle.setBrake(handbrake ? 110 : brakeForce, 3);

    const targetPitch = this.isBraking
      ? -0.022
      : (forward > 0 && forwardSpeed < topSpeedMs * 0.9 ? 0.016 : 0);
    const targetRoll = -this.currentSteer * Math.min(1, Math.abs(forwardSpeed) / 18) * 0.045;
    this._chassisPitch = THREE.MathUtils.lerp(this._chassisPitch, targetPitch, 1 - Math.exp(-8 * fixedDt));
    this._chassisRoll = THREE.MathUtils.lerp(this._chassisRoll, targetRoll, 1 - Math.exp(-8 * fixedDt));

    if (Math.abs(forwardSpeed) > 12) {
      this._downforceVec.set(0, -Math.min(4500, Math.abs(forwardSpeed) * 95), 0);
      this.chassisBody.applyForce(this._downforceVec, this._zeroOffsetVec);
    }

    const up = this._tmpVec4.set(0, 1, 0).applyQuaternion(this.root.quaternion);
    if (up.y < 0.75) {
      this.chassisBody.angularVelocity.scale(0.88, this.chassisBody.angularVelocity);
    }
    if (up.y < 0.25 && Math.hypot(vel.x, vel.z) < 3.5) {
      this._flippedTimer += fixedDt;
      if (this._flippedTimer >= 1.2) {
        this.selfRight();
      }
    } else {
      this._flippedTimer = 0;
    }
  }

  applyControls(input, dt) {
    if (!this.ready || !this.vehicle) return;
    const safeDt = Math.min(Math.max(dt || 0.016, 0.001), 0.05);

    if (this._enterExitCooldown > 0) {
      this._enterExitCooldown = Math.max(0, this._enterExitCooldown - safeDt);
    }

    if (this.state === 'entering') {
      this.stateTimer -= safeDt;
      if (this.stateTimer <= 0) {
        this.state = 'driving';
      }
      this._applyIdleBrakes();
      this.syncDriverPose();
      return;
    }

    if (this.state === 'exiting') {
      this.stateTimer -= safeDt;
      if (this.stateTimer <= 0) {
        this.state = 'on_foot';
        this.driver = null;
      }
      this._applyIdleBrakes();
      return;
    }

    if (this.state !== 'driving') {
      this._applyIdleBrakes();
      return;
    }

    this.chassisBody.wakeUp();

    const { forward, right } = input.getMoveAxes();
    const handbrake = input.isDown('Space');

    this._controlAccum = Math.min(this._controlAccum + safeDt, FIXED_STEP * 4);
    while (this._controlAccum >= FIXED_STEP) {
      this._stepDrivePhysics(FIXED_STEP, forward, right, handbrake);
      this._controlAccum -= FIXED_STEP;
    }

    // Integrate visual wheel spin exactly once per render frame with safeDt (zero >60Hz double-integration)
    const vel = this.chassisBody.velocity;
    const fwd = this.getForward(this._tmpVec);
    const forwardSpeed = vel.x * fwd.x + vel.z * fwd.z;
    this._updateProceduralWheelVisuals(forwardSpeed, safeDt);

    this.speedKmh = Math.round(Math.hypot(vel.x, vel.z) * 3.6);

    if (this.isReversing) {
      this.gear = 'R';
    } else if (this.speedKmh < 3) {
      this.gear = 'N';
    } else if (this.speedKmh < 32) {
      this.gear = '1';
    } else if (this.speedKmh < 64) {
      this.gear = '2';
    } else if (this.speedKmh < 98) {
      this.gear = '3';
    } else if (this.speedKmh < 128) {
      this.gear = '4';
    } else {
      this.gear = '5';
    }

    if (this.taillightLensMat) {
      this.taillightLensMat.emissiveIntensity = this.isBraking
        ? LAMP.tailBrake
        : this.headlightsOn ? LAMP.tailRunning : LAMP.tailOff;
    }
    if (this.rearGlow) {
      this.rearGlow.intensity = this.isBraking ? 14 : 3.5;
    }

    if (this.steeringWheelNode) {
      this.steeringWheelNode.rotation.z = this.currentSteer * 2.4;
    }
  }

  _applyIdleBrakes() {
    if (!this.vehicle) return;
    for (let i = 0; i < 4; i++) {
      this.vehicle.applyEngineForce(0, i);
      this.vehicle.setBrake(26, i);
    }
    this._chassisPitch = THREE.MathUtils.lerp(this._chassisPitch, 0, 0.12);
    this._chassisRoll = THREE.MathUtils.lerp(this._chassisRoll, 0, 0.12);
    const vel = this.chassisBody.velocity;
    this.speedKmh = Math.round(Math.hypot(vel.x, vel.z) * 3.6);
    if (this.taillightLensMat) {
      this.taillightLensMat.emissiveIntensity = this.headlightsOn ? LAMP.tailRunning : LAMP.tailOff;
    }
    if (this.rearGlow) {
      this.rearGlow.intensity = this.headlightsOn ? 3.0 : 0.5;
    }
  }

  syncVisuals() {
    if (!this.chassisBody || !this.vehicle) return;

    this.root.position.set(
      this.chassisBody.position.x,
      this.chassisBody.position.y,
      this.chassisBody.position.z
    );
    this.root.quaternion.set(
      this.chassisBody.quaternion.x,
      this.chassisBody.quaternion.y,
      this.chassisBody.quaternion.z,
      this.chassisBody.quaternion.w
    );

    if (this.carModel) {
      this.carModel.rotation.x = this._chassisPitch;
      this.carModel.rotation.z = this._chassisRoll;
    }

    for (let i = 0; i < this.vehicle.wheelInfos.length; i++) {
      this.vehicle.updateWheelTransform(i);
      const t = this.vehicle.wheelInfos[i].worldTransform;
      const wp = this.wheelVisualMeshes[i];
      if (!wp) continue;
      wp.position.set(t.position.x, t.position.y, t.position.z);
      this._tmpQuat.set(t.quaternion.x, t.quaternion.y, t.quaternion.z, t.quaternion.w);
      wp.quaternion.copy(this._tmpQuat);
    }

    for (let i = 0; i < this._proceduralWheelPivots.length; i++) {
      const steerGroup = this._proceduralWheelPivots[i];
      const basePos = steerGroup.userData.baseLocalPos;
      const wiIdx = steerGroup.userData.wheelIndex;
      const wi = this.vehicle.wheelInfos[wiIdx];
      if (basePos && wi) {
        const restLen = wi.suspensionRestLength || SUSPENSION_REST_LENGTH;
        const curLen = wi.raycastResult?.hasHit ? wi.suspensionLength : restLen;
        const travel = THREE.MathUtils.clamp((restLen - curLen) * 0.55, -0.09, 0.09);
        steerGroup.position.y = basePos.y + travel;
      }
    }

    this.syncDriverPose();
  }

  dispose() {
    if (typeof window !== 'undefined' && this._onKeyDown) {
      window.removeEventListener('keydown', this._onKeyDown);
    }
    this._disposeSwappedCarModel();
    this.scene.remove(this.root);
    for (const wp of this.wheelVisualMeshes) {
      this.scene.remove(wp);
    }
    this.wheelVisualMeshes.length = 0;
    if (this.vehicle) this.vehicle.removeFromWorld(this.physicsWorld);
  }
}
