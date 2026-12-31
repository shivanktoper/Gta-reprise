
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { instantiateCarAsset, loadCarAsset } from '../vehicles/CarAssetLoader.js';
import {
  cloneCharacterRig,
  CharacterAnimator,
  getRocketboxRoleRig,
  getCachedCrowdDonorRig,
  isMannequinRig,
} from '../characters/AutoRigLoader.js';

const SPAWN_CORNERS = [
  { x: 4.8, z: -120 },
  { x: -4.8, z: 120 },
  { x: -145, z: -120 },
  { x: -145, z: 120 },
  { x: -145, z: 0 },
];

const ROADBLOCK_SITES = [
  { x: 0, z: -85, yaw: 0 },
  { x: 0, z: 85, yaw: 0 },
  { x: -85, z: 0, yaw: Math.PI / 2 },
];

const WORLD_CRUISER_LIMIT = 1200;

/**
 * 1-5 Star Wanted & VCPD Pursuit System:
 * - 1★–2★: VCPD Patrol Cruisers pursue across [-1200, 1200] map bounds; blocks northeast
 *          Vice Harbor ocean (z <= -130 && x > 56) while keeping southern beach/roads open
 * - Solid Cannon-es colliders on police roadblocks + real Rocketbox roadblock officers (zero blocky cops)
 * - 3★–5★: Orbiting VCPD Attack Helicopter overhead inside evade detection radius (cancelEvadeDist = 75m),
 *          gunner damage routed cleanly to CombatSystem, and 35s cooldown when shot down
 */
export class WantedSystem {
  constructor(scene, { obstacles = [], boxObstacles = [], groundSampler = null, physicsWorld = null, combatSystem = null } = {}) {
    this.scene = scene;
    this.obstacles = obstacles;
    this.boxObstacles = boxObstacles;
    this.groundSampler = groundSampler;
    this.physicsWorld = physicsWorld || (typeof window !== 'undefined' ? window.__physicsWorld : null);
    this.combatSystem = combatSystem;

    this.group = new THREE.Group();
    this.group.name = 'VicePoliceCruisers';
    this.scene.add(this.group);

    this.stars = 0;
    this.evadeTimer = 0;
    this.evadeRequired = 8.0;
    this.isEvading = false;
    this.flashPhase = 0;
    this.cruisers = [];
    this.roadblocks = [];
    this._roadblockBodies = [];
    this._roadblockOfficers = [];
    this._roadblockColliders = [];
    this.onEvaded = null;
    this.onPlayerHit = null;

    this._heliRespawnCooldown = 0;

    this.sirenLight = new THREE.PointLight('#3b82ff', 0, 26, 1.5);
    this.scene.add(this.sirenLight);

    this._heliTracers = [];
    this._heliFireTimer = 0;
    this._tmpAimTarget = new THREE.Vector3();
    this._tmpGoalPos = new THREE.Vector3();

    this._sharedGeos = {
      barBase: new THREE.BoxGeometry(1.18, 0.08, 0.24),
      lampHalf: new THREE.BoxGeometry(0.54, 0.09, 0.22),
      coneGeo: new THREE.ConeGeometry(7.2, 42, 24, 1, true),
      tracerGeo: new THREE.CylinderGeometry(0.035, 0.035, 1.8, 6),
    };
    this._sharedGeos.tracerGeo.rotateX(Math.PI * 0.5);

    this._sharedMats = {
      barHousing: new THREE.MeshStandardMaterial({ color: '#14171f', roughness: 0.35, metalness: 0.7 }),
      redBar: new THREE.MeshBasicMaterial({ color: '#ff243c' }),
      blueBar: new THREE.MeshBasicMaterial({ color: '#247bff' }),
      heliBody: new THREE.MeshStandardMaterial({ color: '#18202c', roughness: 0.38, metalness: 0.55 }),
      heliStripe: new THREE.MeshStandardMaterial({ color: '#e6ecf2', roughness: 0.4 }),
      heliGlass: new THREE.MeshPhysicalMaterial({
        color: '#0d1a26',
        roughness: 0.06,
        metalness: 0.25,
        clearcoat: 1.0,
        transparent: true,
        opacity: 0.72,
      }),
      rotorMat: new THREE.MeshStandardMaterial({ color: '#111317', roughness: 0.5, metalness: 0.7 }),
      tracerMat: new THREE.MeshBasicMaterial({ color: '#ffe169' }),
      beamMat: new THREE.MeshBasicMaterial({
        color: '#d8eeff',
        transparent: true,
        opacity: 0.16,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      }),
    };

    this.carAsset = null;
    this.heli = this._createPoliceHelicopter();
    this.heli.root.visible = false;
    this.scene.add(this.heli.root);

    this._audioCtx = null;
    this._heliOsc = null;
    this._heliGain = null;
    this._sirenOsc = null;
    this._sirenGain = null;

    this._buildHUD();
  }

  setPhysicsWorld(physicsWorld) {
    this.physicsWorld = physicsWorld;
    this._syncRoadblockColliders();
  }

  setCombatSystem(combatSystem) {
    this.combatSystem = combatSystem;
  }

  async loadCarModel(url) {
    this.carAsset = await loadCarAsset(url);
    return this.carAsset;
  }

  getRoadblockColliders() {
    return this._roadblockColliders;
  }

  _clearRoadblockPhysics() {
    const pw = this.physicsWorld || (typeof window !== 'undefined' ? window.__physicsWorld : null);
    if (pw) {
      for (const body of this._roadblockBodies) {
        pw.removeBody(body);
      }
    }
    this._roadblockBodies = [];
  }

  _clearRoadblockOfficers() {
    for (const off of this._roadblockOfficers) {
      this.group.remove(off.pivot);
      off.animator?.dispose?.();
      off.clone?.dispose?.();
    }
    this._roadblockOfficers = [];
  }

  _spawnRoadblockOfficer(rb, idx) {
    const roleKey = idx % 2 === 0 ? 'police_male' : 'police_female';
    const donor =
      getRocketboxRoleRig(roleKey) ||
      getRocketboxRoleRig('police_male') ||
      getCachedCrowdDonorRig();
    if (!donor || !donor.hasSkeleton || isMannequinRig(donor)) return;

    const clone = cloneCharacterRig(donor, {
      allowProtagonistClone: false,
      attachAccessories: false,
      roleKey,
      paletteSlot: idx,
    });
    const yaw = rb.root.rotation.y || 0;
    const offsetX = Math.cos(yaw) * 2.8;
    const offsetZ = -Math.sin(yaw) * 2.8;
    const ox = rb.root.position.x + offsetX;
    const oz = rb.root.position.z + offsetZ;
    const oy = this._sampleFloorHeight(ox, oz);

    clone.pivot.position.set(ox, oy, oz);
    clone.pivot.rotation.y = yaw;
    clone.pivot.name = `VCPDRoadblockOfficer_${idx}`;
    this.group.add(clone.pivot);

    const animator = new CharacterAnimator(clone.pivot, clone.clips);
    animator.play('idle', { fadeDuration: 0, timeScale: 1 });
    this._roadblockOfficers.push({ clone, pivot: clone.pivot, animator });
  }

  _syncRoadblockColliders() {
    if (Array.isArray(this.boxObstacles)) {
      for (let i = this.boxObstacles.length - 1; i >= 0; i--) {
        if (this.boxObstacles[i]?.__isRoadblock) {
          this.boxObstacles.splice(i, 1);
        }
      }
    }
    this._roadblockColliders = [];
    this._clearRoadblockPhysics();
    this._clearRoadblockOfficers();

    const pw = this.physicsWorld || (typeof window !== 'undefined' ? window.__physicsWorld : null);

    for (let i = 0; i < this.roadblocks.length; i++) {
      const rb = this.roadblocks[i];
      if (!rb?.root) continue;
      const pos = rb.root.position;
      const yaw = rb.root.rotation.y || 0;
      const cos = Math.abs(Math.cos(yaw));
      const sin = Math.abs(Math.sin(yaw));
      const halfW = 1.05 * cos + 2.45 * sin;
      const halfD = 2.45 * cos + 1.05 * sin;
      const aabb = {
        minX: pos.x - halfW,
        maxX: pos.x + halfW,
        minZ: pos.z - halfD,
        maxZ: pos.z + halfD,
        minY: pos.y - 0.5,
        maxY: pos.y + 2.1,
        __isRoadblock: true,
      };
      this._roadblockColliders.push(aabb);
      if (Array.isArray(this.boxObstacles)) {
        this.boxObstacles.push(aabb);
      }

      if (pw) {
        const rbBody = new CANNON.Body({ mass: 0 });
        rbBody.addShape(new CANNON.Box(new CANNON.Vec3(1.05, 0.9, 2.35)));
        rbBody.position.set(pos.x, pos.y + 0.9, pos.z);
        rbBody.quaternion.setFromEuler(0, yaw, 0);
        pw.addBody(rbBody);
        this._roadblockBodies.push(rbBody);
      }

      this._spawnRoadblockOfficer(rb, i);
    }
  }

  onHelicopterShotDown(cooldown = 35.0) {
    this._heliRespawnCooldown = Math.max(0, Number(cooldown) || 35.0);
    if (this.heli?.root) {
      this.heli.root.visible = false;
      this.heli.hp = 240;
      this.heli.spawnedForStars = false;
    }
    this._refreshHUD();
  }

  _buildHUD() {
    if (typeof document === 'undefined') return;
    const dockedRow = document.getElementById('wanted-stars-row');
    if (dockedRow) {
      this.dockedMode = true;
      this.row = dockedRow;
      this.starEls = Array.from(dockedRow.querySelectorAll('.star'));
      this.statusLabel = document.createElement('div');
      Object.assign(this.statusLabel.style, {
        fontSize: '9px',
        fontWeight: '600',
        letterSpacing: '0.14em',
        textTransform: 'uppercase',
        padding: '4px 9px',
        borderRadius: '6px',
        background: 'rgba(10, 12, 16, 0.55)',
        border: '1px solid rgba(255, 255, 255, 0.08)',
        backdropFilter: 'blur(12px)',
        WebkitBackdropFilter: 'blur(12px)',
        color: 'rgba(238, 240, 244, 0.65)',
        display: 'none',
      });
      dockedRow.parentElement?.appendChild(this.statusLabel);
      this.hud = null;
    } else {
      this.dockedMode = false;
      this.hud = document.createElement('div');
      this.hud.id = 'wanted-hud';
      Object.assign(this.hud.style, {
        position: 'fixed',
        top: '86px',
        right: '20px',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'flex-end',
        gap: '6px',
        zIndex: '32',
        pointerEvents: 'none',
        fontFamily: '"Inter", "Segoe UI", system-ui, -apple-system, sans-serif',
      });

      this.row = document.createElement('div');
      Object.assign(this.row.style, {
        display: 'flex',
        gap: '4px',
        padding: '5px 10px',
        borderRadius: '6px',
        background: 'rgba(10, 12, 16, 0.55)',
        border: '1px solid rgba(255, 255, 255, 0.08)',
        backdropFilter: 'blur(12px)',
      });

      this.starEls = [];
      for (let i = 0; i < 5; i++) {
        const s = document.createElement('span');
        s.textContent = '★';
        Object.assign(s.style, {
          fontSize: '12px',
          lineHeight: '1',
          color: 'rgba(255,255,255,0.16)',
        });
        this.row.appendChild(s);
        this.starEls.push(s);
      }

      this.statusLabel = document.createElement('div');
      Object.assign(this.statusLabel.style, {
        fontSize: '9px',
        fontWeight: '600',
        letterSpacing: '0.14em',
        textTransform: 'uppercase',
        padding: '4px 9px',
        borderRadius: '6px',
        background: 'rgba(10, 12, 16, 0.55)',
        border: '1px solid rgba(255, 255, 255, 0.08)',
        color: 'rgba(238, 240, 244, 0.65)',
      });
      this.hud.append(this.row, this.statusLabel);
      document.body.appendChild(this.hud);
    }

    this._refreshHUD();
  }

  _createCruiserMesh(isSwat = false) {
    const built = instantiateCarAsset(this.carAsset, isSwat ? 4.85 : 4.5, {
      paintColor: isSwat ? '#141922' : '#101b2e',
      isPolice: true,
    });

    const roofY = Math.min(1.62, Math.max(1.25, (built.bounds?.max?.y ?? 1.56) - 0.02));
    const barGroup = new THREE.Group();
    barGroup.name = 'VCPDLightbar';
    barGroup.position.set(0, roofY, -0.05);
    const housing = new THREE.Mesh(this._sharedGeos.barBase, this._sharedMats.barHousing);
    const redHalf = new THREE.Mesh(this._sharedGeos.lampHalf, this._sharedMats.redBar);
    redHalf.position.x = -0.32;
    const blueHalf = new THREE.Mesh(this._sharedGeos.lampHalf, this._sharedMats.blueBar);
    blueHalf.position.x = 0.32;
    barGroup.add(housing, redHalf, blueHalf);
    (built.bodyBounceGroup || built.root).add(barGroup);

    return built;
  }

  _createPoliceHelicopter() {
    const root = new THREE.Group();
    root.name = 'VCPDAttackHelicopter';
    root.rotation.order = 'YXZ';

    const fuselage = new THREE.Mesh(new THREE.CapsuleGeometry(0.95, 3.4, 6, 12), this._sharedMats.heliBody);
    fuselage.rotation.x = Math.PI * 0.5;
    fuselage.scale.set(1.0, 1.0, 1.15);
    fuselage.castShadow = true;

    const canopy = new THREE.Mesh(
      new THREE.SphereGeometry(0.92, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55),
      this._sharedMats.heliGlass
    );
    canopy.position.set(0, 0.15, 1.25);
    canopy.rotation.x = Math.PI * 0.32;

    const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.22, 2.2), this._sharedMats.heliStripe);
    stripe.position.set(0, -0.05, 0);

    const tailBoom = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.36, 4.6, 8), this._sharedMats.heliBody);
    tailBoom.rotation.x = Math.PI * 0.5;
    tailBoom.position.set(0, 0.25, -3.5);

    const tailFin = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.25, 0.65), this._sharedMats.heliBody);
    tailFin.position.set(0, 0.72, -5.65);

    for (const sx of [-0.92, 0.92]) {
      const skid = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 3.6, 6), this._sharedMats.rotorMat);
      skid.rotation.x = Math.PI * 0.5;
      skid.position.set(sx, -1.18, 0.1);
      root.add(skid);
    }

    const mainRotor = new THREE.Group();
    mainRotor.position.set(0, 1.38, 0);
    const blade1 = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.05, 0.28), this._sharedMats.rotorMat);
    const blade2 = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.05, 9.6), this._sharedMats.rotorMat);
    mainRotor.add(blade1, blade2);

    const tailRotor = new THREE.Group();
    tailRotor.position.set(0.22, 0.85, -5.75);
    const tBlade1 = new THREE.Mesh(new THREE.BoxGeometry(0.04, 1.5, 0.14), this._sharedMats.rotorMat);
    const tBlade2 = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.14, 1.5), this._sharedMats.rotorMat);
    tailRotor.add(tBlade1, tBlade2);

    const searchPivot = new THREE.Group();
    searchPivot.position.set(0, -0.82, 1.35);

    const spotLight = new THREE.SpotLight('#e2f2ff', 95, 110, Math.PI / 7.5, 0.48, 1.2);
    spotLight.position.set(0, 0, 0);
    spotLight.target.position.set(0, -36, 0);

    const beamMesh = new THREE.Mesh(this._sharedGeos.coneGeo, this._sharedMats.beamMat);
    beamMesh.position.set(0, -21, 0);
    searchPivot.add(spotLight, spotLight.target, beamMesh);

    root.add(fuselage, canopy, stripe, tailBoom, tailFin, mainRotor, tailRotor, searchPivot);

    return {
      root,
      mainRotor,
      tailRotor,
      searchPivot,
      spotLight,
      beamMesh,
      orbitAngle: 0,
      altitude: 34,
      hp: 240,
      patrolTarget: new THREE.Vector3(0, 34, 0),
      spawnedForStars: false,
    };
  }

  _ensurePursuitAudio() {
    if (typeof window === 'undefined') return;
    if (!this._audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) {
        try {
          this._audioCtx = new Ctx();
        } catch {
          return;
        }
      }
    }
    const ctx = this._audioCtx;
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    if (!this._sirenOsc) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.value = 680;
      g.gain.value = 0.0;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1400;
      osc.connect(lp).connect(g).connect(ctx.destination);
      osc.start();
      this._sirenOsc = osc;
      this._sirenGain = g;
    }

    if (!this._heliOsc) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = 32;
      g.gain.value = 0.0;
      osc.connect(g).connect(ctx.destination);
      osc.start();
      this._heliOsc = osc;
      this._heliGain = g;
    }
  }

  _updatePursuitAudio(minDist) {
    if (!this._audioCtx) return;
    const now = this._audioCtx.currentTime;
    if (this._sirenGain && this._sirenOsc) {
      const proximity = this.stars > 0 ? Math.max(0, 1 - minDist / 110) : 0;
      this._sirenGain.gain.setTargetAtTime(proximity * 0.032, now, 0.08);
      const wail = 640 + Math.sin(this.flashPhase * 0.6) * 210;
      this._sirenOsc.frequency.setTargetAtTime(wail, now, 0.04);
    }
    if (this._heliGain && this._heliOsc) {
      const heliActive = this.stars >= 3 && this.heli?.root?.visible ? 1 : 0;
      const thump = 28 + Math.sin(this.flashPhase * 3.8) * 9;
      this._heliOsc.frequency.setTargetAtTime(thump, now, 0.03);
      this._heliGain.gain.setTargetAtTime(heliActive * 0.045, now, 0.1);
    }
  }

  _sampleFloorHeight(x, z) {
    if (this.groundSampler) {
      const sampled = this.groundSampler(x, z);
      if (Number.isFinite(sampled)) return Math.max(0, sampled);
    }
    if (x >= -205 && x <= -159 && z >= -24 && z <= 24) return 0.16;
    if (x >= -125 && x <= -99 && z >= -116 && z <= -92) return 0.44;
    if (x >= 12 && x <= 56 && z >= -264 && z <= -132) return 0.28;
    return 0.0;
  }

  _getBuildingClearanceY(x, z, radius = 9.0) {
    let highest = 0;
    if (!Array.isArray(this.boxObstacles)) return highest;
    for (let i = 0; i < this.boxObstacles.length; i++) {
      const b = this.boxObstacles[i];
      if (!b || b.__isRoadblock) continue;
      if (
        x >= b.minX - radius &&
        x <= b.maxX + radius &&
        z >= b.minZ - radius &&
        z <= b.maxZ + radius
      ) {
        const top = Number.isFinite(b.maxY) ? b.maxY : 24;
        if (top > highest) highest = top;
      }
    }
    return highest;
  }

  registerGunfire(pos) {
    if (this.stars === 0 && pos) {
      this.setWantedLevel(1);
    }
  }

  setWantedLevel(level) {
    const clamped = Math.max(0, Math.min(5, Math.round(level)));
    const prevStars = this.stars;
    this.stars = clamped;
    this.evadeTimer = 0;
    this.isEvading = false;

    if (clamped > 0) {
      this._ensurePursuitAudio();
    }

    const targetCruisers = clamped === 0 ? 0 : clamped === 1 ? 1 : clamped === 2 ? 2 : clamped <= 4 ? 3 : 4;

    while (this.cruisers.length > targetCruisers) {
      const c = this.cruisers.pop();
      this.group.remove(c.root);
      c.dispose?.();
    }

    if (this.carAsset) {
      while (this.cruisers.length < targetCruisers) {
        const isSwat = clamped >= 4 && this.cruisers.length >= 2;
        const sp = SPAWN_CORNERS[this.cruisers.length % SPAWN_CORNERS.length];
        const mesh = this._createCruiserMesh(isSwat);
        const gy = this._sampleFloorHeight(sp.x, sp.z);
        mesh.root.position.set(sp.x, gy, sp.z);
        this._resolveCruiserCollisions(mesh.root.position);
        mesh.root.position.y = this._sampleFloorHeight(mesh.root.position.x, mesh.root.position.z);
        this.group.add(mesh.root);
        this.cruisers.push({
          ...mesh,
          isSwat,
          yaw: 0,
          speed: 14,
          lastX: mesh.root.position.x,
          lastZ: mesh.root.position.z,
          stuckTime: 0,
          evadeBoost: 0,
          evadeSign: this.cruisers.length % 2 === 0 ? 1 : -1,
        });
      }

      const targetBlocks = clamped >= 2 ? Math.min(2, clamped - 1) : 0;
      while (this.roadblocks.length > targetBlocks) {
        const rb = this.roadblocks.pop();
        this.group.remove(rb.root);
        rb.dispose?.();
      }
      while (this.roadblocks.length < targetBlocks) {
        const site = ROADBLOCK_SITES[this.roadblocks.length % ROADBLOCK_SITES.length];
        const block = this._createCruiserMesh(clamped >= 4);
        block.root.position.set(site.x, this._sampleFloorHeight(site.x, site.z), site.z);
        block.root.rotation.y = site.yaw + Math.PI * 0.48;
        this.group.add(block.root);
        this.roadblocks.push(block);
      }
      this._syncRoadblockColliders();
    }

    if (this.heli?.root) {
      const canShowHeli = clamped >= 3 && this._heliRespawnCooldown <= 0;
      this.heli.root.visible = canShowHeli;
      if (clamped >= 3 && prevStars < 3) {
        this.heli.hp = 240;
        this.heli.spawnedForStars = false;
      }
    }

    if (clamped === 0) {
      this.sirenLight.intensity = 0;
      this._heliRespawnCooldown = 0;
      if (this.heli) this.heli.spawnedForStars = false;
      this._updatePursuitAudio(999);
    }
    this._refreshHUD();
  }

  cycleTestStar() {
    const next = this.stars >= 5 ? 0 : this.stars + 1;
    this.setWantedLevel(next);
    return next;
  }

  _refreshHUD() {
    if (!this.statusLabel) return;
    if (this.dockedMode && this.row) {
      this.row.classList.toggle('hidden', this.stars === 0);
    }

    for (let i = 0; i < 5; i++) {
      const active = i < this.stars;
      const el = this.starEls[i];
      if (!el) continue;
      el.classList.toggle('active', active);
      el.style.color = active ? '#d4b26a' : 'rgba(255, 255, 255, 0.16)';
      el.style.textShadow = 'none';
      el.style.transform = active ? 'scale(1.06)' : 'scale(1)';
    }

    if (this.stars === 0) {
      if (this.dockedMode) {
        this.statusLabel.style.display = 'none';
      } else {
        this.statusLabel.textContent = 'VCPD · [G] WANTED';
        this.statusLabel.style.color = 'rgba(238, 240, 244, 0.58)';
      }
    } else if (this.isEvading) {
      const left = Math.max(0, Math.ceil(this.evadeRequired - this.evadeTimer));
      this.statusLabel.style.display = 'block';
      this.statusLabel.textContent = `EVADING (${left}S)`;
      this.statusLabel.style.color = '#d4b26a';
    } else {
      const heliTag = this.stars >= 3 && this._heliRespawnCooldown <= 0 ? ' · CHOPPER' : '';
      this.statusLabel.style.display = 'block';
      this.statusLabel.textContent = `VCPD PURSUIT · ${this.stars}★${heliTag}`;
      this.statusLabel.style.color = '#eef0f4';
    }
  }

  _isBlockedPoint(x, z, pad = 1.75) {
    // Block northeast Vice Harbor ocean (z <= -130 && x > 56) & southern ocean (x > 82), keeping southern beach/roads open
    if (z <= -130 && x > 56.0) return true;
    if (z > -130 && x > 82.0) return true;
    if (x < -WORLD_CRUISER_LIMIT || x > WORLD_CRUISER_LIMIT || z < -WORLD_CRUISER_LIMIT || z > WORLD_CRUISER_LIMIT) return true;

    for (let i = 0; i < this.boxObstacles.length; i++) {
      const b = this.boxObstacles[i];
      if (!b) continue;
      if (
        x > b.minX - pad &&
        x < b.maxX + pad &&
        z > b.minZ - pad &&
        z < b.maxZ + pad
      ) {
        return true;
      }
    }

    for (let i = 0; i < this.obstacles.length; i++) {
      const o = this.obstacles[i];
      if (!o) continue;
      const r = (o.radius || 0.8) + pad;
      const dx = x - o.x;
      const dz = z - o.z;
      if (dx * dx + dz * dz < r * r) return true;
    }

    return false;
  }

  _probeClearance(x, z, yaw) {
    for (const d of [3.5, 7.5, 13.0, 19.0]) {
      const px = x + Math.sin(yaw) * d;
      const pz = z + Math.cos(yaw) * d;
      if (this._isBlockedPoint(px, pz, 1.65)) {
        return d / 19.0;
      }
    }
    return 1.0;
  }

  _resolveCruiserCollisions(pos) {
    if (!pos) return;
    let nx = pos.x;
    let nz = pos.z;

    if (nz <= -130 && nx > 55.5) nx = 55.5;
    else if (nz > -130 && nx > 81.5) nx = 81.5;

    const pad = 1.6;
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < this.boxObstacles.length; i++) {
        const b = this.boxObstacles[i];
        if (!b) continue;
        const minX = b.minX - pad;
        const maxX = b.maxX + pad;
        const minZ = b.minZ - pad;
        const maxZ = b.maxZ + pad;
        if (nx > minX && nx < maxX && nz > minZ && nz < maxZ) {
          const dLeft = nx - minX;
          const dRight = maxX - nx;
          const dTop = nz - minZ;
          const dBot = maxZ - nz;
          const minPen = Math.min(dLeft, dRight, dTop, dBot);
          if (minPen === dLeft) nx = minX;
          else if (minPen === dRight) nx = maxX;
          else if (minPen === dTop) nz = minZ;
          else nz = maxZ;
        }
      }

      for (let i = 0; i < this.obstacles.length; i++) {
        const o = this.obstacles[i];
        if (!o) continue;
        const minR = (o.radius || 0.7) + 1.25;
        const dx = nx - o.x;
        const dz = nz - o.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < minR * minR && d2 > 0.0001) {
          const d = Math.sqrt(d2);
          const push = (minR - d) / d;
          nx += dx * push;
          nz += dz * push;
        }
      }
    }

    pos.x = THREE.MathUtils.clamp(nx, -WORLD_CRUISER_LIMIT, WORLD_CRUISER_LIMIT);
    pos.z = THREE.MathUtils.clamp(nz, -WORLD_CRUISER_LIMIT, WORLD_CRUISER_LIMIT);
  }

  _fireHeliGunner(heliPos, playerPos) {
    if (!heliPos || !playerPos || !Number.isFinite(playerPos.x)) return;
    const py = Number.isFinite(playerPos.y) ? playerPos.y : 0;
    const spreadX = (Math.random() - 0.5) * 3.4;
    const spreadZ = (Math.random() - 0.5) * 3.4;
    const target = new THREE.Vector3(playerPos.x + spreadX, py + 0.8, playerPos.z + spreadZ);
    const origin = new THREE.Vector3(heliPos.x, heliPos.y - 0.9, heliPos.z);
    const dir = target.clone().sub(origin).normalize();

    const mesh = new THREE.Mesh(this._sharedGeos.tracerGeo, this._sharedMats.tracerMat);
    mesh.position.copy(origin);
    mesh.lookAt(target);
    this.scene.add(mesh);

    this._heliTracers.push({
      mesh,
      vel: dir.multiplyScalar(76),
      life: 0.85,
    });

    if (Math.hypot(spreadX, spreadZ) < 1.35) {
      const dmg = this.stars >= 5 ? 6 : 4;
      const combat = this.combatSystem || (typeof window !== 'undefined' ? window.__combatSystem : null);
      if (combat && typeof combat.applyDamage === 'function') {
        combat.applyDamage(dmg, heliPos);
      } else if (typeof this.onPlayerHit === 'function') {
        this.onPlayerHit(dmg, heliPos);
      } else if (typeof window !== 'undefined' && typeof window.__GAME__?.damagePlayer === 'function') {
        window.__GAME__.damagePlayer(dmg);
      }
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('vice:player-hit', { detail: { dmg } }));
      }
    }
  }

  update(dt, opts = {}) {
    const safeOpts = opts || {};
    if (safeOpts.obstacles) this.obstacles = safeOpts.obstacles;
    if (safeOpts.boxObstacles) this.boxObstacles = safeOpts.boxObstacles;
    if (safeOpts.groundSampler) this.groundSampler = safeOpts.groundSampler;
    if (safeOpts.combatSystem) this.combatSystem = safeOpts.combatSystem;

    const safeDt = Math.min(Math.max(dt || 0.016, 0.001), 0.05);

    if (this._heliRespawnCooldown > 0) {
      this._heliRespawnCooldown = Math.max(0, this._heliRespawnCooldown - safeDt);
    }

    for (const off of this._roadblockOfficers) {
      off.animator?.update(safeDt);
    }

    for (let i = this._heliTracers.length - 1; i >= 0; i--) {
      const t = this._heliTracers[i];
      t.life -= safeDt;
      t.mesh.position.addScaledVector(t.vel, safeDt);
      if (t.life <= 0) {
        this.scene.remove(t.mesh);
        this._heliTracers.splice(i, 1);
      }
    }

    const playerPos = safeOpts.playerPos;
    if (this.stars === 0 || !playerPos || !Number.isFinite(playerPos.x) || !Number.isFinite(playerPos.z)) {
      this._updatePursuitAudio(999);
      return;
    }
    const px = playerPos.x;
    const py = Number.isFinite(playerPos.y) ? playerPos.y : 0;
    const pz = playerPos.z;

    this.flashPhase += safeDt * 11.0;
    const redOn = Math.sin(this.flashPhase) > 0;

    this._sharedMats.redBar.color.setRGB(redOn ? 1.45 : 0.16, 0.12, 0.15);
    this._sharedMats.blueBar.color.setRGB(0.14, 0.44, redOn ? 0.16 : 1.5);

    let minDist = Infinity;
    let nearestCruiser = null;
    const chaseSpeed = 14.5 + this.stars * 2.2;

    for (let i = 0; i < this.cruisers.length; i++) {
      const c = this.cruisers[i];
      if (!c?.root) continue;

      const flankAngle = (i - 1) * 0.75;
      const goalX = px + Math.sin(flankAngle) * 7.5;
      const goalZ = pz + Math.cos(flankAngle) * 7.5;

      const dx = goalX - c.root.position.x;
      const dz = goalZ - c.root.position.z;
      const distToPlayer = Math.hypot(px - c.root.position.x, pz - c.root.position.z);

      if (distToPlayer < minDist) {
        minDist = distToPlayer;
        nearestCruiser = c;
      }

      if (distToPlayer > 170 && !this.isEvading) {
        const candZ = THREE.MathUtils.clamp(pz + (i === 0 ? -95 : 95), -1100, 1100);
        const maxSpawnX = candZ <= -130 ? 48 : 74;
        const candX = THREE.MathUtils.clamp(px + (i % 2 === 0 ? 70 : -70), -1100, maxSpawnX);
        c.root.position.set(candX, this._sampleFloorHeight(candX, candZ), candZ);
        this._resolveCruiserCollisions(c.root.position);
        c.root.position.y = this._sampleFloorHeight(c.root.position.x, c.root.position.z);
        const postTpDist = Math.hypot(px - c.root.position.x, pz - c.root.position.z);
        if (postTpDist < minDist) minDist = postTpDist;
      }

      let desiredYaw = Math.atan2(dx, dz);

      if (c.evadeBoost > 0) {
        c.evadeBoost = Math.max(0, c.evadeBoost - safeDt);
        desiredYaw += c.evadeSign * 1.15;
      }

      const centerClear = this._probeClearance(c.root.position.x, c.root.position.z, desiredYaw);
      if (centerClear < 0.99) {
        let bestYaw = desiredYaw;
        let bestScore = centerClear;
        for (const offset of [0.48, -0.48, 0.95, -0.95, 1.45, -1.45, 2.05, -2.05]) {
          const candYaw = desiredYaw + offset;
          const score = this._probeClearance(c.root.position.x, c.root.position.z, candYaw);
          if (score > bestScore + 0.04) {
            bestScore = score;
            bestYaw = candYaw;
            if (score >= 0.99) break;
          }
        }
        desiredYaw = bestYaw;
      }

      let diff = desiredYaw - c.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      c.yaw += diff * Math.min(1, safeDt * 5.0);

      const forwardClear = this._probeClearance(c.root.position.x, c.root.position.z, c.yaw);
      const speedCap = forwardClear < 0.45 ? chaseSpeed * 0.45 : chaseSpeed;
      const desiredSpeed = distToPlayer > 8.5 ? speedCap : 0;
      c.speed = THREE.MathUtils.lerp(c.speed, desiredSpeed, Math.min(1, safeDt * 3.8));

      c.root.position.x += Math.sin(c.yaw) * c.speed * safeDt;
      c.root.position.z += Math.cos(c.yaw) * c.speed * safeDt;

      for (let j = i + 1; j < this.cruisers.length; j++) {
        const other = this.cruisers[j];
        if (!other?.root) continue;
        const cx = c.root.position.x - other.root.position.x;
        const cz = c.root.position.z - other.root.position.z;
        const d2 = cx * cx + cz * cz;
        if (d2 < 14.0 && d2 > 0.001) {
          const d = Math.sqrt(d2);
          const push = (3.75 - d) * 0.5;
          c.root.position.x += (cx / d) * push;
          c.root.position.z += (cz / d) * push;
          other.root.position.x -= (cx / d) * push;
          other.root.position.z -= (cz / d) * push;
        }
      }
      this._resolveCruiserCollisions(c.root.position);

      if (distToPlayer > 10.5 && c.speed > 2.0) {
        const moved = Math.hypot(c.root.position.x - c.lastX, c.root.position.z - c.lastZ);
        if (moved < 0.5 * safeDt) {
          c.stuckTime += safeDt;
          if (c.stuckTime > 0.55) {
            c.stuckTime = 0;
            c.evadeSign *= -1;
            c.evadeBoost = 0.85;
          }
        } else {
          c.stuckTime = Math.max(0, c.stuckTime - safeDt);
        }
      } else {
        c.stuckTime = 0;
      }
      c.lastX = c.root.position.x;
      c.lastZ = c.root.position.z;

      const targetY = this._sampleFloorHeight(c.root.position.x, c.root.position.z);
      if (Math.abs(targetY - c.root.position.y) > 0.6) {
        c.root.position.y = targetY;
      } else {
        c.root.position.y = THREE.MathUtils.lerp(c.root.position.y, targetY, Math.min(1, safeDt * 24));
      }
      c.root.rotation.y = c.yaw;

      const spin = (c.speed * safeDt) / 0.35;
      for (const w of c.wheels) w.rotation.x += spin;
    }

    // 3★–5★ VCPD Attack Helicopter overhead orbit (when respawn cooldown == 0)
    if (this.stars >= 3 && this.heli?.root && this._heliRespawnCooldown <= 0) {
      this.heli.root.visible = true;
      const orbitR = this.isEvading ? 64.0 : 28.0;

      this.heli.orbitAngle += safeDt * (0.42 + this.stars * 0.05);
      const hx = THREE.MathUtils.clamp(px + Math.cos(this.heli.orbitAngle) * orbitR, -1180, 1180);
      const hz = THREE.MathUtils.clamp(pz + Math.sin(this.heli.orbitAngle) * orbitR, -1180, 1180);

      const floorClear = this._sampleFloorHeight(hx, hz);
      const bldgClear = Math.max(
        this._getBuildingClearanceY(hx, hz, 10.0),
        this._getBuildingClearanceY(this.heli.root.position.x, this.heli.root.position.z, 9.0)
      );
      const safeAlt = Math.max(32.0, py + 28.0, floorClear + 28.0, bldgClear + 14.0);

      if (!this.heli.spawnedForStars) {
        this.heli.spawnedForStars = true;
        const spawnX = THREE.MathUtils.clamp(px + 28, -1180, 1180);
        const spawnZ = THREE.MathUtils.clamp(pz - 28, -1180, 1180);
        const spawnAlt = Math.max(safeAlt, this._getBuildingClearanceY(spawnX, spawnZ, 10.0) + 14.0);
        this.heli.root.position.set(spawnX, spawnAlt + 6, spawnZ);
      }

      const hy = safeAlt + Math.sin(this.flashPhase * 0.25) * 1.4;
      this.heli.patrolTarget.set(hx, hy, hz);
      this.heli.root.position.lerp(this.heli.patrolTarget, Math.min(1, safeDt * 2.5));
      if (this.heli.root.position.y < safeAlt - 2.0) {
        this.heli.root.position.y = THREE.MathUtils.lerp(this.heli.root.position.y, safeAlt, Math.min(1, safeDt * 6.0));
      }

      const hDx = px - this.heli.root.position.x;
      const hDz = pz - this.heli.root.position.z;
      this.heli.root.rotation.order = 'YXZ';
      this.heli.root.rotation.y = Math.atan2(hDx, hDz);
      this.heli.root.rotation.x = 0.14;
      this.heli.root.rotation.z = 0;
      this.heli.root.updateMatrixWorld();

      this.heli.mainRotor.rotation.y += safeDt * 28.0;
      this.heli.tailRotor.rotation.x += safeDt * 34.0;

      const sweepX = Math.sin(this.flashPhase * 0.35) * 2.2;
      const sweepZ = Math.cos(this.flashPhase * 0.28) * 2.2;
      this._tmpAimTarget.set(px + sweepX, py + 0.5, pz + sweepZ);
      this.heli.searchPivot.lookAt(this._tmpAimTarget);
      this.heli.searchPivot.rotateX(-Math.PI * 0.5);

      if (!this.isEvading) {
        this._heliFireTimer += safeDt;
        const interval = this.stars >= 5 ? 0.9 : 1.6;
        if (this._heliFireTimer >= interval) {
          this._heliFireTimer = 0;
          this._tmpGoalPos.set(px, py, pz);
          this._fireHeliGunner(this.heli.root.position, this._tmpGoalPos);
        }
      }
    } else if (this.heli?.root) {
      this.heli.root.visible = false;
    }

    if (nearestCruiser) {
      this.sirenLight.position.set(
        nearestCruiser.root.position.x,
        nearestCruiser.root.position.y + 2.1,
        nearestCruiser.root.position.z
      );
      this.sirenLight.color.set(redOn ? '#ff294c' : '#297bff');
      this.sirenLight.intensity = minDist < 90 ? 12 : 0;
    }

    this._updatePursuitAudio(minDist);

    const heliDist = this.stars >= 3 && this.heli?.root?.visible
      ? Math.hypot(px - this.heli.root.position.x, pz - this.heli.root.position.z)
      : Infinity;
    const threatDist = Math.min(minDist, heliDist);

    const startEvadeDist = this.stars >= 3 ? 95 : 62;
    const cancelEvadeDist = this.stars >= 3 ? 75 : 42;

    if (!this.isEvading && threatDist > startEvadeDist) {
      this.isEvading = true;
    } else if (this.isEvading && threatDist < cancelEvadeDist) {
      this.isEvading = false;
    }

    if (this.isEvading) {
      this.evadeTimer += safeDt;
      if (this.evadeTimer >= this.evadeRequired) {
        const hadStars = this.stars;
        this.setWantedLevel(0);
        if (this.onEvaded) this.onEvaded(hadStars);
        return;
      }
    } else {
      this.evadeTimer = Math.max(0, this.evadeTimer - safeDt * 0.8);
    }

    for (let i = 0; i < this.stars; i++) {
      if (this.starEls[i]) {
        this.starEls[i].style.opacity = this.isEvading && !redOn ? '0.42' : '1';
      }
    }
    this._refreshHUD();
  }

  dispose() {
    if (Array.isArray(this.boxObstacles)) {
      for (let i = this.boxObstacles.length - 1; i >= 0; i--) {
        if (this.boxObstacles[i]?.__isRoadblock) {
          this.boxObstacles.splice(i, 1);
        }
      }
    }
    this._clearRoadblockPhysics();
    this._clearRoadblockOfficers();
    for (const g of Object.values(this._sharedGeos)) g.dispose();
    for (const m of Object.values(this._sharedMats)) m.dispose();
    for (const c of this.cruisers) c.dispose?.();
    for (const rb of this.roadblocks) rb.dispose?.();
    for (const t of this._heliTracers) this.scene.remove(t.mesh);
    this._heliTracers = [];
    this._sirenOsc?.stop?.();
    this._heliOsc?.stop?.();
    if (this._audioCtx && this._audioCtx.state !== 'closed') {
      this._audioCtx.close().catch(() => {});
      this._audioCtx = null;
    }
    if (this.heli?.root) {
      this.heli.root.traverse((obj) => {
        if (obj.geometry && !Object.values(this._sharedGeos).includes(obj.geometry)) {
          obj.geometry.dispose();
        }
      });
      this.scene.remove(this.heli.root);
    }
    this.scene.remove(this.sirenLight);
    this.scene.remove(this.group);
    this.statusLabel?.remove();
    this.hud?.remove();
  }
}
