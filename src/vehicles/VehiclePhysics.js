import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { loadVehicleGLB } from '../characters/AutoRigLoader.js';
import { WORLD } from '../world/WorldLayout.js';

const PAINT_PALETTE = [
  { name: 'Vice Sunset Red', color: '#c4162c' },
  { name: 'Miami Cyan', color: '#00a8c8' },
  { name: 'Pearl Flamingo', color: '#d9387a' },
  { name: 'Solar Gold', color: '#d99818' },
  { name: 'Obsidian Pearl', color: '#1b2029' },
];

/**
 * Drivable supercar backed by the authored GLB (ferrari.glb) and a Cannon-es RaycastVehicle.
 * Forward axis matches the GLB's local -Z orientation.
 */
export class VehiclePhysics {
  constructor(scene, physicsWorld) {
    this.scene = scene;
    this.physicsWorld = physicsWorld;

    this.root = new THREE.Group();
    this.root.name = 'SupercarRoot';
    this.carModel = null;
    this.wheelNodes = []; // [fl, fr, rl, rr]
    this.steeringWheelNode = null;
    this.bodyMaterial = null;
    this.headlightLensMat = null;
    this.taillightLensMat = null;
    this.headlights = [];
    this.headlightsOn = true;
    this.paintIndex = 0;

    // Cannon-es raycast vehicle
    this.chassisBody = null;
    this.vehicle = null;
    this.wheelVisualMeshes = [];

    // Explicit driving state machine: 'on_foot' | 'entering' | 'driving' | 'exiting'
    this.state = 'on_foot';
    this.driver = null;
    this.stateTimer = 0;

    // Control smoothing
    this.currentSteer = 0;
    this.speedKmh = 0;
    this.isBraking = false;
    this.isReversing = false;
    this.gear = 'N';

    this.ready = false;
    this._tmpQuat = new THREE.Quaternion();
    this._tmpVec = new THREE.Vector3();
  }

  async load(url = '/assets/vehicles/supercar.glb') {
    const gltf = await loadVehicleGLB(url);
    this.carModel = gltf.scene;
    this.carModel.name = 'SupercarMesh';

    // Upgrade PBR materials: clearcoat metallic paint, dark chrome, glowing lamps
    this.carModel.traverse((obj) => {
      if (!obj.isMesh) return;
      obj.castShadow = true;
      obj.receiveShadow = true;

      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      const nextMats = mats.map((m) => {
        if (!m) return m;
        const mName = m.name || '';
        const oName = obj.name || '';

        if (/Body_Color/i.test(mName) || /^body$/i.test(oName)) {
          const paint = new THREE.MeshPhysicalMaterial({
            name: mName,
            color: new THREE.Color(PAINT_PALETTE[this.paintIndex].color),
            metalness: 0.72,
            roughness: 0.2,
            clearcoat: 1.0,
            clearcoatRoughness: 0.04,
            envMapIntensity: 1.85,
          });
          this.bodyMaterial = paint;
          return paint;
        }

        if (/Glass_Gray/i.test(mName) || /^glass$/i.test(oName)) {
          return new THREE.MeshPhysicalMaterial({
            name: mName,
            color: '#18242e',
            metalness: 0.25,
            roughness: 0.06,
            clearcoat: 1.0,
            transparent: true,
            opacity: 0.68,
            envMapIntensity: 2.0,
          });
        }

        if (/Taillight_Glass|lights_red/i.test(mName) || /lights_red/i.test(oName)) {
          const tail = new THREE.MeshStandardMaterial({
            name: mName,
            color: '#5a050b',
            emissive: new THREE.Color('#ff182a'),
            emissiveIntensity: 0.9,
            roughness: 0.15,
            metalness: 0.2,
          });
          this.taillightLensMat = tail;
          return tail;
        }

        if (/Projector_Glass|Turn_Signal_LED/i.test(mName) || /^leds$|^lights$/i.test(oName)) {
          const head = new THREE.MeshStandardMaterial({
            name: mName,
            color: '#eef6ff',
            emissive: new THREE.Color('#fff2d4'),
            emissiveIntensity: 2.6,
            roughness: 0.08,
            metalness: 0.1,
          });
          this.headlightLensMat = head;
          return head;
        }

        if (/metal_chrome/i.test(mName)) {
          m.metalness = 1.0;
          m.roughness = 0.08;
          m.envMapIntensity = 2.0;
        } else if (/Carbon_Fiber/i.test(mName)) {
          m.roughness = 0.28;
          m.metalness = 0.35;
        }

        return m;
      });

      obj.material = Array.isArray(obj.material) ? nextMats : nextMats[0];
    });

    // Grab the 4 real wheel nodes & steering wheel from the Ferrari GLB hierarchy
    const wheelNames = ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'];
    this.wheelNodes = wheelNames.map((n) => this.carModel.getObjectByName(n)).filter(Boolean);
    this.steeringWheelNode = this.carModel.getObjectByName('steering_wheel');

    // Reparent wheel visual nodes to scene-level pivots driven directly by Cannon-es wheel transforms
    this.carModel.updateMatrixWorld(true);
    const localWheelCoords = [];
    for (const wn of this.wheelNodes) {
      localWheelCoords.push(wn.position.clone());
      // Remove from carModel so RaycastVehicle updates world transform cleanly without double rotation
      const wheelPivot = new THREE.Group();
      wheelPivot.name = `Pivot_${wn.name}`;
      wn.parent.remove(wn);
      wn.position.set(0, 0, 0);
      wheelPivot.add(wn);
      this.scene.add(wheelPivot);
      this.wheelVisualMeshes.push(wheelPivot);
    }

    // Add real working SpotLight headlights mounted at front of the supercar (-Z forward)
    for (const hx of [-0.68, 0.68]) {
      const spot = new THREE.SpotLight('#fff0d1', 42, 65, Math.PI / 4.2, 0.52, 1.4);
      spot.position.set(hx, 0.62, -2.05);
      spot.target.position.set(hx * 0.9, 0.08, -14);
      this.root.add(spot);
      this.root.add(spot.target);
      this.headlights.push(spot);
    }

    // Add subtle red tail light glow pool behind the car
    this.rearGlow = new THREE.PointLight('#ff1832', 4.5, 9, 1.8);
    this.rearGlow.position.set(0, 0.62, 2.55);
    this.root.add(this.rearGlow);

    // Offset carModel slightly vertically so chassis center matches physics body center
    this.carModel.position.y = -0.52;
    this.root.add(this.carModel);
    this.scene.add(this.root);

    this._initPhysics(localWheelCoords);
    this.ready = true;
    return this;
  }

  _initPhysics(wheelOffsets) {
    const sp = WORLD.spawns.supercar;

    // Hidden physics chassis proxy (only the GLB mesh is ever rendered)
    const chassisShape = new CANNON.Box(new CANNON.Vec3(0.95, 0.42, 2.15));
    this.chassisBody = new CANNON.Body({
      mass: 1480,
      material: new CANNON.Material('chassis'),
      linearDamping: 0.08,
      angularDamping: 0.25,
    });
    this.chassisBody.addShape(chassisShape, new CANNON.Vec3(0, 0.14, 0.08));
    this.chassisBody.position.set(sp.x, sp.y + 0.15, sp.z);
    this.chassisBody.quaternion.setFromEuler(0, sp.yaw, 0);

    this.vehicle = new CANNON.RaycastVehicle({
      chassisBody: this.chassisBody,
      indexRightAxis: 0, // +X right
      indexUpAxis: 1,    // +Y up
      indexForwardAxis: 2, // Z axis (local -Z is forward for ferrari.glb)
    });

    const wheelOptions = {
      radius: 0.358,
      directionLocal: new CANNON.Vec3(0, -1, 0),
      suspensionStiffness: 42,
      suspensionRestLength: 0.34,
      frictionSlip: 3.1,
      dampingRelaxation: 2.8,
      dampingCompression: 4.6,
      maxSuspensionForce: 100000,
      rollInfluence: 0.08,
      axleLocal: new CANNON.Vec3(1, 0, 0),
      maxSuspensionTravel: 0.28,
      customSlidingRotationalSpeed: -30,
      useCustomSlidingRotationalSpeed: true,
    };

    // Fallback positions matching exact inspected ferrari.glb wheel coordinates
    const fallbackCoords = [
      new THREE.Vector3(-0.84, 0.36, -1.155), // fl
      new THREE.Vector3(0.83, 0.36, -1.154),  // fr
      new THREE.Vector3(-0.82, 0.36, 1.495),  // rl
      new THREE.Vector3(0.82, 0.36, 1.496),   // rr
    ];

    for (let i = 0; i < 4; i++) {
      const wc = wheelOffsets[i] || fallbackCoords[i];
      this.vehicle.addWheel({
        ...wheelOptions,
        chassisConnectionPointLocal: new CANNON.Vec3(wc.x, -0.02, wc.z),
        isFrontWheel: i < 2,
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
    // ferrari.glb forward is local -Z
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
    for (const h of this.headlights) h.visible = this.headlightsOn;
    if (this.headlightLensMat) {
      this.headlightLensMat.emissiveIntensity = this.headlightsOn ? 2.6 : 0.1;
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
    if (this.state !== 'on_foot') return false;
    this.driver = protagonist;
    this.state = 'entering';
    this.stateTimer = 0.22;
    return true;
  }

  exit() {
    if (this.state !== 'driving') return null;
    this.state = 'exiting';
    this.stateTimer = 0.18;
    const exitingDriver = this.driver;

    // Place protagonist safely on driver's left side (or right side if near hotel wall)
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.root.quaternion).normalize();
    const carPos = this.getPosition(new THREE.Vector3());
    let exitPos = carPos.clone().addScaledVector(right, -2.05);
    if (exitPos.x < WORLD.bounds.minX + 0.6) {
      exitPos = carPos.clone().addScaledVector(right, 2.05);
    }
    exitPos.x = Math.max(WORLD.bounds.minX + 0.5, Math.min(WORLD.bounds.maxX - 0.5, exitPos.x));
    exitPos.z = Math.max(WORLD.bounds.minZ + 0.5, Math.min(WORLD.bounds.maxZ - 0.5, exitPos.z));
    exitPos.y = Math.abs(exitPos.x) > WORLD.roadHalfWidth ? WORLD.curbHeight : 0;

    return { driver: exitingDriver, exitPos };
  }

  applyControls(input, dt) {
    if (!this.ready || !this.vehicle) return;

    // Advance enter/exit state machine cleanly
    if (this.state === 'entering') {
      this.stateTimer -= dt;
      if (this.stateTimer <= 0) {
        this.state = 'driving';
        if (this.driver) {
          this.driver.pivot.visible = false; // Seated inside tinted cockpit
        }
      }
      this._applyIdleBrakes();
      return;
    }

    if (this.state === 'exiting') {
      this.stateTimer -= dt;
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

    const { forward, right } = input.getMoveAxes();
    const handbrake = input.isDown('Space');

    // Compute signed forward speed along car's local -Z axis
    const forwardVec = this.getForward(this._tmpVec);
    const vel = this.chassisBody.velocity;
    const forwardSpeed = vel.x * forwardVec.x + vel.z * forwardVec.z;
    this.speedKmh = Math.round(Math.abs(forwardSpeed) * 3.6);

    // Steering smoothing (speed-sensitive clamp so high-speed turns stay planted)
    const maxSteer = THREE.MathUtils.lerp(0.56, 0.28, Math.min(1, Math.abs(forwardSpeed) / 34));
    const targetSteer = -right * maxSteer;
    this.currentSteer = THREE.MathUtils.lerp(this.currentSteer, targetSteer, Math.min(1, dt * 8.5));

    this.vehicle.setSteeringValue(this.currentSteer, 0);
    this.vehicle.setSteeringValue(this.currentSteer, 1);

    // Engine & braking forces (forward is negative wheel force along indexForwardAxis +Z)
    const maxEngineForce = 6800;
    const maxReverseForce = 3200;
    let engineForce = 0;
    let brakeForce = 0;

    this.isBraking = false;
    this.isReversing = false;

    if (handbrake) {
      brakeForce = 110;
      this.isBraking = true;
    } else if (forward > 0) {
      if (forwardSpeed < -1.2) {
        brakeForce = 85;
        this.isBraking = true;
      } else {
        engineForce = -maxEngineForce * (1 - Math.min(0.68, Math.abs(forwardSpeed) / 48));
      }
    } else if (forward < 0) {
      if (forwardSpeed > 1.2) {
        brakeForce = 90;
        this.isBraking = true;
      } else {
        engineForce = maxReverseForce;
        this.isReversing = true;
      }
    } else {
      // Gentle rolling drag
      brakeForce = 4.5;
    }

    // AWD feel with rear bias
    this.vehicle.applyEngineForce(engineForce * 0.35, 0);
    this.vehicle.applyEngineForce(engineForce * 0.35, 1);
    this.vehicle.applyEngineForce(engineForce * 0.72, 2);
    this.vehicle.applyEngineForce(engineForce * 0.72, 3);

    this.vehicle.setBrake(brakeForce, 0);
    this.vehicle.setBrake(brakeForce, 1);
    this.vehicle.setBrake(handbrake ? 140 : brakeForce, 2);
    this.vehicle.setBrake(handbrake ? 140 : brakeForce, 3);

    // Gear readout for HUD
    if (this.isReversing) {
      this.gear = 'R';
    } else if (this.speedKmh < 3) {
      this.gear = 'N';
    } else {
      this.gear = String(Math.min(7, Math.max(1, Math.ceil(this.speedKmh / 26))));
    }

    // Keep chassis upright & gently assist stability when turning fast
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.root.quaternion);
    if (up.y < 0.75) {
      this.chassisBody.angularVelocity.scale(0.9, this.chassisBody.angularVelocity);
    }

    // Keep headlights & dynamic brake lights updated
    if (this.taillightLensMat) {
      this.taillightLensMat.emissiveIntensity = this.isBraking ? 4.2 : this.headlightsOn ? 1.1 : 0.25;
    }
    if (this.rearGlow) {
      this.rearGlow.intensity = this.isBraking ? 14 : 3.5;
    }

    // Rotate interior steering wheel visually
    if (this.steeringWheelNode) {
      this.steeringWheelNode.rotation.z = this.currentSteer * 2.4;
    }

    // Track driver position inside cockpit so minimap/switch follow the car seamlessly
    if (this.driver) {
      this.driver.pivot.position.copy(this.root.position);
      this.driver.yaw = this.getYaw();
    }
  }

  _applyIdleBrakes() {
    if (!this.vehicle) return;
    for (let i = 0; i < 4; i++) {
      this.vehicle.applyEngineForce(0, i);
      this.vehicle.setBrake(26, i);
    }
    const vel = this.chassisBody.velocity;
    this.speedKmh = Math.round(Math.hypot(vel.x, vel.z) * 3.6);
    if (this.taillightLensMat) {
      this.taillightLensMat.emissiveIntensity = this.headlightsOn ? 0.95 : 0.15;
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

    // Sync each real Ferrari wheel node to its physics RaycastVehicle transform
    for (let i = 0; i < this.vehicle.wheelInfos.length; i++) {
      this.vehicle.updateWheelTransform(i);
      const t = this.vehicle.wheelInfos[i].worldTransform;
      const wp = this.wheelVisualMeshes[i];
      if (!wp) continue;
      wp.position.set(t.position.x, t.position.y, t.position.z);
      this._tmpQuat.set(t.quaternion.x, t.quaternion.y, t.quaternion.z, t.quaternion.w);
      wp.quaternion.copy(this._tmpQuat);
    }
  }

  dispose() {
    this.scene.remove(this.root);
    for (const wp of this.wheelVisualMeshes) this.scene.remove(wp);
    if (this.vehicle) this.vehicle.removeFromWorld(this.physicsWorld);
  }
}
