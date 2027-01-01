import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { WORLD } from '../world/WorldLayout.js';
import { instantiateCarAsset, loadCarAsset } from '../vehicles/CarAssetLoader.js';
import {
  cloneCharacterRig,
  CharacterAnimator,
  getRocketboxRoleRig,
  getCachedMaleDonorRig,
  getCachedCrowdDonorRig,
  preloadRocketboxCast,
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
const BEACH_SHORELINE_X = Number.isFinite(WORLD?.beachShoreline) ? WORLD.beachShoreline : 85.0;
const CRUISER_OCEAN_MAX_X = BEACH_SHORELINE_X - 3.0;

/**
 * 1-5 Star Wanted & VCPD Pursuit System (RAGE-grade escalation):
 * - 1★–2★: VCPD Patrol Cruisers (with solid Cannon-es kinematic colliders) pursue across
 *          [-1200, 1200] map bounds & execute rear-quarter PIT maneuvers using accurate world-space offsets
 * - 3★:    Solid Cannon-es Roadblocks + oriented Spike Strips (including East-West yaw alignment)
 *          + Primary VCPD Attack Helicopter overhead
 * - 4★–5★: Heavy Armored SWAT Tactical Vans (with Rocketbox SWAT deployment)
 *          + Dual independent shootable VCPD Attack Helicopters with Rappel Ropes & rappelling SWAT officers
 * - Evasion LOS Stealth Cone Radar HUD showing live police sight cones, crouch/cover stealth
 *   reduction, and SPOTTED vs EVADING line-of-sight state
 * - Cleanly supports Safehouse reduceWantedGradually(seconds) & clearWanted()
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
    this.swatVans = [];
    this.roadblocks = [];
    this.spikeStrips = [];
    this._rappellers = [];
    this._roadblockBodies = [];
    this._roadblockOfficers = [];
    this._roadblockColliders = [];
    this.onEvaded = null;
    this.onPlayerHit = null;

    this._heliRespawnCooldown = 0;
    this._tireBlowoutTimer = 0;
    this._pitCooldown = 0;
    this._rappelCooldown = 0;
    this._disposed = false;

    this.sirenLight = new THREE.PointLight('#3b82ff', 0, 26, 1.5);
    this.scene.add(this.sirenLight);

    this._heliTracers = [];
    this._heliFireTimer = 0;
    this._tmpAimTarget = new THREE.Vector3();
    this._tmpGoalPos = new THREE.Vector3();
    this._tmpRight = new THREE.Vector3();
    this._tmpWorldRear = new CANNON.Vec3();
    this._tmpPitImpulse = new CANNON.Vec3();

    this._sharedGeos = {
      barBase: new THREE.BoxGeometry(1.18, 0.08, 0.24),
      lampHalf: new THREE.BoxGeometry(0.54, 0.09, 0.22),
      coneGeo: new THREE.ConeGeometry(7.2, 42, 24, 1, true),
      tracerGeo: new THREE.CylinderGeometry(0.035, 0.035, 1.8, 6),
      spikeBar: new THREE.BoxGeometry(3.8, 0.06, 0.34),
      spikeCone: new THREE.ConeGeometry(0.03, 0.14, 5),
      vanHull: new THREE.BoxGeometry(2.25, 1.75, 5.6),
      vanCab: new THREE.BoxGeometry(2.15, 1.35, 1.45),
      vanWheel: new THREE.CylinderGeometry(0.42, 0.42, 0.3, 12),
      ropeGeo: new THREE.CylinderGeometry(0.025, 0.025, 1.0, 6),
    };
    this._sharedGeos.tracerGeo.rotateX(Math.PI * 0.5);
    this._sharedGeos.vanWheel.rotateZ(Math.PI * 0.5);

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
      spikeMat: new THREE.MeshStandardMaterial({ color: '#c4cad4', metalness: 0.85, roughness: 0.25 }),
      spikeBaseMat: new THREE.MeshStandardMaterial({ color: '#1a1e24', roughness: 0.8 }),
      swatArmor: new THREE.MeshStandardMaterial({ color: '#111622', roughness: 0.42, metalness: 0.6 }),
      swatWheel: new THREE.MeshStandardMaterial({ color: '#16181d', roughness: 0.85 }),
      ropeMat: new THREE.MeshStandardMaterial({ color: '#2a2620', roughness: 0.9 }),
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
    this.helis = [
      this._createPoliceHelicopter('Primary'),
      this._createPoliceHelicopter('Secondary'),
    ];
    this.heli = this.helis[0];
    for (const h of this.helis) {
      h.root.visible = false;
      this.scene.add(h.root);
    }

    this._audioCtx = null;
    this._heliOsc = null;
    this._heliGain = null;
    this._sirenOsc = null;
    this._sirenGain = null;

    this._radarCanvas = null;
    this._radarCtx = null;
    this._buildHUD();
    this._buildStealthRadarOverlay();

    if (typeof window !== 'undefined') {
      window.__policeSystem = this;
    }
  }

  setPhysicsWorld(physicsWorld) {
    if (!physicsWorld) return;
    this.physicsWorld = physicsWorld;
    this._syncRoadblockColliders();
    for (const c of this.cruisers) {
      if (!c.physicsBody) this._attachPursuitPhysicsBody(c, false);
    }
    for (const v of this.swatVans) {
      if (!v.physicsBody) this._attachPursuitPhysicsBody(v, true);
    }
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

  clearWanted() {
    this.setWantedLevel(0);
  }

  reduceWantedGradually(seconds = 1) {
    if (this.stars <= 0) return false;
    this.isEvading = true;
    this.evadeTimer += Math.max(0.5, Number(seconds) || 1) * 1.6;
    if (this.evadeTimer >= this.evadeRequired) {
      const next = Math.max(0, this.stars - 1);
      this.setWantedLevel(next);
      if (next > 0) {
        this.isEvading = true;
        this.evadeTimer = 0;
      }
    }
    this._refreshHUD();
    return true;
  }

  _attachPursuitPhysicsBody(unit, isVan = false) {
    const pw = this.physicsWorld || (typeof window !== 'undefined' ? window.__physicsWorld : null);
    if (!pw || !unit?.root || unit.physicsBody) return;
    const body = new CANNON.Body({
      mass: 0,
      type: CANNON.Body.KINEMATIC,
      collisionFilterGroup: 1,
      collisionFilterMask: 1,
    });
    const halfExt = isVan ? new CANNON.Vec3(1.12, 0.9, 2.9) : new CANNON.Vec3(0.95, 0.58, 2.25);
    const centerY = isVan ? 1.0 : 0.65;
    body.addShape(new CANNON.Box(halfExt), new CANNON.Vec3(0, centerY, 0));
    body.position.set(unit.root.position.x, unit.root.position.y, unit.root.position.z);
    body.quaternion.setFromEuler(0, unit.yaw || 0, 0);
    pw.addBody(body);
    unit.physicsBody = body;
  }

  _removePursuitPhysicsBody(unit) {
    const pw = this.physicsWorld || (typeof window !== 'undefined' ? window.__physicsWorld : null);
    if (unit?.physicsBody && pw) {
      pw.removeBody(unit.physicsBody);
      unit.physicsBody = null;
    }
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

  _clearRappellers() {
    for (const r of this._rappellers) {
      if (r.rope) this.scene.remove(r.rope);
      if (r.pivot) this.group.remove(r.pivot);
      r.animator?.dispose?.();
      r.clone?.dispose?.();
    }
    this._rappellers = [];
  }

  _resolveOfficerRig(idx) {
    const roleKey = idx % 2 === 0 ? 'police_male' : 'police_female';
    const preferred = getRocketboxRoleRig(roleKey) || getRocketboxRoleRig('police_male');
    if (preferred && preferred.hasSkeleton && !isMannequinRig(preferred)) return { rig: preferred, roleKey };
    const fallback = getCachedMaleDonorRig() || getCachedCrowdDonorRig();
    if (fallback && fallback.hasSkeleton && !isMannequinRig(fallback)) return { rig: fallback, roleKey };
    return null;
  }

  _spawnRoadblockOfficer(rb, idx) {
    const resolved = this._resolveOfficerRig(idx);
    if (!resolved) {
      preloadRocketboxCast().then(() => {
        if (this._disposed || !this.roadblocks.includes(rb)) return;
        const already = this._roadblockOfficers.some((o) => o.roadblock === rb);
        if (!already) this._spawnRoadblockOfficer(rb, idx);
      }).catch(() => {});
      return;
    }

    const { rig, roleKey } = resolved;
    const clone = cloneCharacterRig(rig, {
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
    this._roadblockOfficers.push({ clone, pivot: clone.pivot, animator, roadblock: rb });
  }

  _createSpikeStrip(x, z, yaw = 0) {
    const root = new THREE.Group();
    root.name = 'VCPDSpikeStrip';
    const gy = this._sampleFloorHeight(x, z);
    root.position.set(x, gy + 0.03, z);
    root.rotation.y = yaw;

    const base = new THREE.Mesh(this._sharedGeos.spikeBar, this._sharedMats.spikeBaseMat);
    root.add(base);
    for (let sx = -1.65; sx <= 1.65; sx += 0.3) {
      const spike = new THREE.Mesh(this._sharedGeos.spikeCone, this._sharedMats.spikeMat);
      spike.position.set(sx, 0.08, 0);
      root.add(spike);
    }
    const warnL = new THREE.Mesh(this._sharedGeos.lampHalf, this._sharedMats.redBar);
    warnL.scale.set(0.35, 0.7, 0.6);
    warnL.position.set(-1.9, 0.05, 0);
    const warnR = new THREE.Mesh(this._sharedGeos.lampHalf, this._sharedMats.blueBar);
    warnR.scale.set(0.35, 0.7, 0.6);
    warnR.position.set(1.9, 0.05, 0);
    root.add(warnL, warnR);

    this.group.add(root);
    return { root, hitCooldown: 0 };
  }

  _createSwatVanMesh() {
    const root = new THREE.Group();
    root.name = 'VCPDSwatVan';

    const bodyBounceGroup = new THREE.Group();
    root.add(bodyBounceGroup);

    const hull = new THREE.Mesh(this._sharedGeos.vanHull, this._sharedMats.swatArmor);
    hull.position.set(0, 1.25, -0.2);
    hull.castShadow = true;
    hull.receiveShadow = true;

    const cab = new THREE.Mesh(this._sharedGeos.vanCab, this._sharedMats.swatArmor);
    cab.position.set(0, 1.05, 2.7);
    cab.castShadow = true;

    const windshield = new THREE.Mesh(
      new THREE.BoxGeometry(1.85, 0.55, 0.12),
      this._sharedMats.heliGlass
    );
    windshield.position.set(0, 1.38, 3.4);

    const stripe = new THREE.Mesh(
      new THREE.BoxGeometry(2.28, 0.22, 4.4),
      this._sharedMats.heliStripe
    );
    stripe.position.set(0, 1.15, -0.1);

    const barGroup = new THREE.Group();
    barGroup.position.set(0, 2.16, 2.4);
    const housing = new THREE.Mesh(this._sharedGeos.barBase, this._sharedMats.barHousing);
    const redHalf = new THREE.Mesh(this._sharedGeos.lampHalf, this._sharedMats.redBar);
    redHalf.position.x = -0.32;
    const blueHalf = new THREE.Mesh(this._sharedGeos.lampHalf, this._sharedMats.blueBar);
    blueHalf.position.x = 0.32;
    barGroup.add(housing, redHalf, blueHalf);

    const wheels = [];
    for (const [wx, wz] of [[-1.08, 1.95], [1.08, 1.95], [-1.08, -1.85], [1.08, -1.85]]) {
      const w = new THREE.Mesh(this._sharedGeos.vanWheel, this._sharedMats.swatWheel);
      w.position.set(wx, 0.42, wz);
      w.castShadow = true;
      bodyBounceGroup.add(w);
      wheels.push(w);
    }

    bodyBounceGroup.add(hull, cab, windshield, stripe, barGroup);

    return {
      root,
      bodyBounceGroup,
      wheels,
      isSwatVan: true,
      yaw: 0,
      speed: 12,
      lastX: 0,
      lastZ: 0,
      stuckTime: 0,
      evadeBoost: 0,
      evadeSign: 1,
      disembarked: false,
      physicsBody: null,
    };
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
        const rbBody = new CANNON.Body({
          mass: 0,
          collisionFilterGroup: 1,
          collisionFilterMask: 1,
        });
        rbBody.addShape(new CANNON.Box(new CANNON.Vec3(1.05, 0.9, 2.35)));
        rbBody.position.set(pos.x, pos.y + 0.9, pos.z);
        rbBody.quaternion.setFromEuler(0, yaw, 0);
        pw.addBody(rbBody);
        this._roadblockBodies.push(rbBody);
      }

      this._spawnRoadblockOfficer(rb, i);
    }
  }

  onHelicopterShotDown(cooldown = 35.0, downedHeli = null) {
    const cd = Math.max(0, Number(cooldown) || 35.0);
    if (downedHeli && downedHeli.root) {
      downedHeli.root.visible = false;
      downedHeli.hp = 240;
      downedHeli.spawnedForStars = false;
      downedHeli.respawnCooldown = cd;
      const anyVisible = this.helis.some((h) => h?.root?.visible);
      if (!anyVisible) {
        this._heliRespawnCooldown = cd;
      }
    } else {
      this._heliRespawnCooldown = cd;
      for (const h of this.helis) {
        if (h?.root) {
          h.root.visible = false;
          h.hp = 240;
          h.spawnedForStars = false;
          h.respawnCooldown = cd;
        }
      }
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

  _buildStealthRadarOverlay() {
    if (typeof document === 'undefined') return;
    const canvas = document.createElement('canvas');
    canvas.id = 'vcpd-stealth-radar';
    canvas.width = 144;
    canvas.height = 144;
    Object.assign(canvas.style, {
      position: 'fixed',
      right: '20px',
      top: '132px',
      width: '122px',
      height: '122px',
      borderRadius: '50%',
      background: 'rgba(8, 12, 20, 0.72)',
      border: '1px solid rgba(255, 255, 255, 0.14)',
      boxShadow: '0 8px 24px rgba(0,0,0,0.45)',
      pointerEvents: 'none',
      display: 'none',
      zIndex: '31',
    });
    document.body.appendChild(canvas);
    this._radarCanvas = canvas;
    this._radarCtx = canvas.getContext('2d');
  }

  _drawStealthRadar(playerPos, isStealthy) {
    if (!this._radarCanvas || !this._radarCtx) return;
    if (this.stars === 0 || !playerPos) {
      this._radarCanvas.style.display = 'none';
      return;
    }
    this._radarCanvas.style.display = 'block';
    const ctx = this._radarCtx;
    const w = this._radarCanvas.width;
    const h = this._radarCanvas.height;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const maxRange = 110;
    const scale = (w * 0.44) / maxRange;

    ctx.clearRect(0, 0, w, h);

    ctx.strokeStyle = this.isEvading ? 'rgba(212, 178, 106, 0.28)' : 'rgba(60, 140, 255, 0.28)';
    ctx.lineWidth = 1;
    for (const r of [0.38, 0.72, 1.0]) {
      ctx.beginPath();
      ctx.arc(cx, cy, w * 0.45 * r, 0, Math.PI * 2);
      ctx.stroke();
    }

    for (const c of this.cruisers) {
      if (!c?.root) continue;
      const dx = c.root.position.x - playerPos.x;
      const dz = c.root.position.z - playerPos.z;
      const px = cx + dx * scale;
      const py = cy + dz * scale;
      if (Math.hypot(px - cx, py - cy) > w * 0.48) continue;

      const coneLen = (isStealthy ? 34 : 58) * scale;
      const yaw = c.yaw || 0;
      const dirAng = Math.atan2(Math.cos(yaw), Math.sin(yaw));

      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(dirAng);
      ctx.fillStyle = this.isEvading ? 'rgba(212, 178, 106, 0.22)' : 'rgba(255, 62, 86, 0.26)';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, coneLen, -0.46, 0.46);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = c.isSwat ? '#ff4d6d' : '#3b82ff';
      ctx.beginPath();
      ctx.arc(0, 0, 3.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    for (const heli of this.helis) {
      if (!heli?.root?.visible) continue;
      const dx = heli.root.position.x - playerPos.x;
      const dz = heli.root.position.z - playerPos.z;
      const px = cx + dx * scale;
      const py = cy + dz * scale;
      const radius = (isStealthy ? 26 : 45) * scale;

      ctx.fillStyle = 'rgba(255, 224, 102, 0.16)';
      ctx.beginPath();
      ctx.arc(px, py, radius, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#ffe169';
      ctx.fillRect(px - 3, py - 3, 6, 6);
    }

    ctx.fillStyle = isStealthy ? '#5ef2b6' : '#ffffff';
    ctx.beginPath();
    ctx.arc(cx, cy, 4, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = this.isEvading ? '#d4b26a' : '#ff687c';
    ctx.font = 'bold 9px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(this.isEvading ? 'LOS EVADING' : (isStealthy ? 'STEALTH LOS' : 'VCPD LOS'), cx, h - 8);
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

  _createPoliceHelicopter(tag = 'Primary') {
    const root = new THREE.Group();
    root.name = `VCPDAttackHelicopter_${tag}`;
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
      orbitAngle: tag === 'Secondary' ? Math.PI : 0,
      altitude: tag === 'Secondary' ? 40 : 34,
      hp: 240,
      patrolTarget: new THREE.Vector3(0, 34, 0),
      spawnedForStars: false,
      respawnCooldown: 0,
      isSecondary: tag === 'Secondary',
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

  _playTireBlowoutSound() {
    const ctx = this._audioCtx;
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const len = Math.floor(ctx.sampleRate * 0.25);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      ch[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.25));
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1200;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.32, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    src.connect(hp).connect(g).connect(ctx.destination);
    src.start(now);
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
      const heliActive = this.stars >= 3 && this.helis.some((h) => h.root?.visible) ? 1 : 0;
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
      this._removePursuitPhysicsBody(c);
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
        const entry = {
          ...mesh,
          isSwat,
          yaw: 0,
          speed: 14,
          lastX: mesh.root.position.x,
          lastZ: mesh.root.position.z,
          stuckTime: 0,
          evadeBoost: 0,
          evadeSign: this.cruisers.length % 2 === 0 ? 1 : -1,
          physicsBody: null,
        };
        this._attachPursuitPhysicsBody(entry, false);
        this.cruisers.push(entry);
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

    // Spike strips at 3★+: align perpendicular to road & offset along travel axis (X for E-W, Z for N-S)
    const targetSpikes = clamped >= 3 ? Math.min(3, clamped - 1) : 0;
    while (this.spikeStrips.length > targetSpikes) {
      const sp = this.spikeStrips.pop();
      this.group.remove(sp.root);
    }
    while (this.spikeStrips.length < targetSpikes) {
      const idx = this.spikeStrips.length;
      const site = ROADBLOCK_SITES[idx % ROADBLOCK_SITES.length];
      const offsetDist = idx % 2 === 0 ? 6.5 : -6.5;
      const sx = site.x + Math.sin(site.yaw) * offsetDist;
      const sz = site.z + Math.cos(site.yaw) * offsetDist;
      this.spikeStrips.push(this._createSpikeStrip(sx, sz, site.yaw));
    }

    // SWAT Tactical Vans at 4★–5★
    const targetVans = clamped >= 4 ? (clamped === 5 ? 2 : 1) : 0;
    while (this.swatVans.length > targetVans) {
      const v = this.swatVans.pop();
      this._removePursuitPhysicsBody(v);
      this.group.remove(v.root);
    }
    while (this.swatVans.length < targetVans) {
      const sp = SPAWN_CORNERS[(this.swatVans.length + 2) % SPAWN_CORNERS.length];
      const van = this._createSwatVanMesh();
      van.root.position.set(sp.x, this._sampleFloorHeight(sp.x, sp.z), sp.z);
      van.lastX = sp.x;
      van.lastZ = sp.z;
      this.group.add(van.root);
      this._attachPursuitPhysicsBody(van, true);
      this.swatVans.push(van);
    }

    // Dual Helicopters (1 at 3★, 2 at 4★–5★) with independent per-unit respawnCooldown
    for (let hIdx = 0; hIdx < this.helis.length; hIdx++) {
      const hObj = this.helis[hIdx];
      const needed = hIdx === 0 ? clamped >= 3 : clamped >= 4;
      if (needed && prevStars < (hIdx === 0 ? 3 : 4)) {
        hObj.hp = 240;
        hObj.spawnedForStars = false;
        hObj.respawnCooldown = 0;
      }
      const canShow = needed && (hObj.respawnCooldown || 0) <= 0 && this._heliRespawnCooldown <= 0;
      hObj.root.visible = canShow;
    }

    if (clamped === 0) {
      this.sirenLight.intensity = 0;
      this._heliRespawnCooldown = 0;
      this._tireBlowoutTimer = 0;
      for (const h of this.helis) {
        h.spawnedForStars = false;
        h.respawnCooldown = 0;
        h.hp = 240;
      }
      this._clearRappellers();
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
      const activeHelis = this.helis.filter((h) => h?.root?.visible).length;
      const heliTag = activeHelis >= 2 ? ' · 2X CHOPPER + SWAT' : activeHelis === 1 ? ' · CHOPPER' : '';
      this.statusLabel.style.display = 'block';
      this.statusLabel.textContent = `VCPD PURSUIT · ${this.stars}★${heliTag}`;
      this.statusLabel.style.color = '#eef0f4';
    }
  }

  _isBlockedPoint(x, z, pad = 1.75) {
    if (z <= -130 && x > 56.0) return true;
    if (z > -130 && x > CRUISER_OCEAN_MAX_X) return true;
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

  _clampOceanAndBounds(pos) {
    if (!pos) return;
    if (pos.z <= -130 && pos.x > 55.5) pos.x = 55.5;
    else if (pos.z > -130 && pos.x > CRUISER_OCEAN_MAX_X - 0.5) pos.x = CRUISER_OCEAN_MAX_X - 0.5;
    pos.x = THREE.MathUtils.clamp(pos.x, -WORLD_CRUISER_LIMIT, WORLD_CRUISER_LIMIT);
    pos.z = THREE.MathUtils.clamp(pos.z, -WORLD_CRUISER_LIMIT, WORLD_CRUISER_LIMIT);
  }

  _resolveCruiserCollisions(pos) {
    if (!pos) return;
    let nx = pos.x;
    let nz = pos.z;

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

    pos.x = nx;
    pos.z = nz;
    // Always run ocean & map-bounds clamp AFTER obstacle push loops
    this._clampOceanAndBounds(pos);
  }

  _spawnHeliRappeller(heliPos) {
    if (this._rappellers.length >= 4) return;
    const resolved = this._resolveOfficerRig(this._rappellers.length);
    if (!resolved) return;

    const { rig, roleKey } = resolved;
    const clone = cloneCharacterRig(rig, {
      allowProtagonistClone: false,
      attachAccessories: false,
      roleKey,
      paletteSlot: 2,
    });

    const floorY = this._sampleFloorHeight(heliPos.x, heliPos.z);
    const startY = Math.max(floorY + 12, heliPos.y - 2.0);
    clone.pivot.position.set(heliPos.x, startY, heliPos.z);
    clone.pivot.name = 'VCPDRappellingSWAT';
    this.group.add(clone.pivot);

    const ropeLen = Math.max(4, startY - floorY);
    const rope = new THREE.Mesh(this._sharedGeos.ropeGeo, this._sharedMats.ropeMat);
    rope.scale.set(1, ropeLen, 1);
    rope.position.set(heliPos.x, floorY + ropeLen * 0.5, heliPos.z);
    this.scene.add(rope);

    const animator = new CharacterAnimator(clone.pivot, clone.clips);
    animator.play('idle', { fadeDuration: 0, timeScale: 1 });

    this._rappellers.push({
      clone,
      pivot: clone.pivot,
      animator,
      rope,
      floorY,
      landed: false,
    });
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
        window.__GAME__.damagePlayer(dmg, heliPos);
      }
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('vice:player-hit', { detail: { dmg, attackerPos: heliPos } }));
      }
    }
  }

  _updateChaserVehicle(c, idx, px, pz, safeDt, chaseSpeed, vp) {
    if (!c.physicsBody) {
      this._attachPursuitPhysicsBody(c, Boolean(c.isSwatVan));
    }

    const flankAngle = (idx - 1) * 0.72;
    const goalX = px + Math.sin(flankAngle) * (c.isSwatVan ? 9.5 : 6.2);
    const goalZ = pz + Math.cos(flankAngle) * (c.isSwatVan ? 9.5 : 6.2);

    const dx = goalX - c.root.position.x;
    const dz = goalZ - c.root.position.z;
    const distToPlayer = Math.hypot(px - c.root.position.x, pz - c.root.position.z);

    if (distToPlayer > 170 && !this.isEvading) {
      const candZ = THREE.MathUtils.clamp(pz + (idx === 0 ? -95 : 95), -1100, 1100);
      const maxSpawnX = candZ <= -130 ? 48 : CRUISER_OCEAN_MAX_X - 8.0;
      const candX = THREE.MathUtils.clamp(px + (idx % 2 === 0 ? 70 : -70), -1100, maxSpawnX);
      c.root.position.set(candX, this._sampleFloorHeight(candX, candZ), candZ);
      this._resolveCruiserCollisions(c.root.position);
      c.root.position.y = this._sampleFloorHeight(c.root.position.x, c.root.position.z);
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
    const stopDist = c.isSwatVan ? 11.0 : 5.4;
    const desiredSpeed = distToPlayer > stopDist ? speedCap : 0;
    c.speed = THREE.MathUtils.lerp(c.speed, desiredSpeed, Math.min(1, safeDt * 3.8));

    const fwdX = Math.sin(c.yaw);
    const fwdZ = Math.cos(c.yaw);
    c.root.position.x += fwdX * c.speed * safeDt;
    c.root.position.z += fwdZ * c.speed * safeDt;
    this._resolveCruiserCollisions(c.root.position);

    // PIT Maneuver against driving player vehicle at 2★+ using true world-space rear-quarter offset
    if (
      !c.isSwatVan &&
      this.stars >= 2 &&
      this._pitCooldown <= 0 &&
      vp?.state === 'driving' &&
      vp.chassisBody &&
      distToPlayer < 4.6 &&
      c.speed > 9.0
    ) {
      this._pitCooldown = 2.6;
      const carVel = vp.chassisBody.velocity;
      const carSpd = Math.hypot(carVel.x, carVel.z);
      if (carSpd > 6.5) {
        vp.chassisBody.wakeUp?.();
        const carRight = this._tmpRight.set(1, 0, 0).applyQuaternion(vp.root.quaternion).normalize();
        const toCruiserX = c.root.position.x - vp.chassisBody.position.x;
        const toCruiserZ = c.root.position.z - vp.chassisBody.position.z;
        const dotRight = toCruiserX * carRight.x + toCruiserZ * carRight.z;
        const pitSign = dotRight >= 0 ? -1 : 1;

        vp.chassisBody.pointToWorldFrame(
          new CANNON.Vec3(-pitSign * 0.45, 0.15, 1.45),
          this._tmpWorldRear
        );
        const worldOffset = this._tmpWorldRear.vsub(vp.chassisBody.position);

        this._tmpPitImpulse.set(
          fwdX * 1800 + carRight.x * pitSign * 3800,
          180,
          fwdZ * 1800 + carRight.z * pitSign * 3800
        );
        vp.chassisBody.applyImpulse(this._tmpPitImpulse, worldOffset);

        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('vice:hud-toast', { detail: { message: 'VCPD EXECUTED PIT MANEUVER!' } }));
        }
      }
    }

    // SWAT Tactical Van deploys armed Rocketbox SWAT team when close
    if (c.isSwatVan && !c.disembarked && distToPlayer < 22.0) {
      c.disembarked = true;
      const cs = this.combatSystem || (typeof window !== 'undefined' ? window.__combatSystem : null);
      if (cs?.spawnHostileGunman) {
        for (const sOff of [-2.4, 2.4]) {
          const sx = c.root.position.x + Math.cos(c.yaw) * sOff;
          const sz = c.root.position.z - Math.sin(c.yaw) * sOff;
          cs.spawnHostileGunman(new THREE.Vector3(sx, this._sampleFloorHeight(sx, sz), sz), { kind: 'swat', hp: 120 });
        }
      }
    }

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

    if (c.physicsBody) {
      c.physicsBody.position.set(c.root.position.x, c.root.position.y, c.root.position.z);
      c.physicsBody.quaternion.setFromEuler(0, c.yaw, 0);
      c.physicsBody.velocity.set(fwdX * c.speed, 0, fwdZ * c.speed);
    }

    const spin = (c.speed * safeDt) / 0.35;
    for (const w of c.wheels) w.rotation.x += spin;

    return distToPlayer;
  }

  update(dt, opts = {}) {
    const safeOpts = opts || {};
    if (safeOpts.obstacles) this.obstacles = safeOpts.obstacles;
    if (safeOpts.boxObstacles) this.boxObstacles = safeOpts.boxObstacles;
    if (safeOpts.groundSampler) this.groundSampler = safeOpts.groundSampler;
    if (safeOpts.combatSystem) this.combatSystem = safeOpts.combatSystem;
    if (safeOpts.physicsWorld && safeOpts.physicsWorld !== this.physicsWorld) {
      this.setPhysicsWorld(safeOpts.physicsWorld);
    }

    const safeDt = Math.min(Math.max(dt || 0.016, 0.001), 0.05);

    if (this._heliRespawnCooldown > 0) {
      this._heliRespawnCooldown = Math.max(0, this._heliRespawnCooldown - safeDt);
    }
    for (const hObj of this.helis) {
      if (hObj.respawnCooldown > 0) {
        hObj.respawnCooldown = Math.max(0, hObj.respawnCooldown - safeDt);
      }
    }
    if (this._pitCooldown > 0) {
      this._pitCooldown = Math.max(0, this._pitCooldown - safeDt);
    }
    if (this._rappelCooldown > 0) {
      this._rappelCooldown = Math.max(0, this._rappelCooldown - safeDt);
    }

    for (const off of this._roadblockOfficers) {
      off.animator?.update(safeDt);
    }

    for (let i = this._rappellers.length - 1; i >= 0; i--) {
      const r = this._rappellers[i];
      if (!r.landed) {
        r.pivot.position.y -= 5.2 * safeDt;
        r.animator?.update(safeDt);
        if (r.pivot.position.y <= r.floorY + 0.05) {
          r.landed = true;
          const landPos = r.pivot.position.clone();
          landPos.y = r.floorY;
          if (r.rope) {
            this.scene.remove(r.rope);
            r.rope = null;
          }
          this.group.remove(r.pivot);
          r.animator?.dispose?.();
          r.clone?.dispose?.();
          this._rappellers.splice(i, 1);

          const cs = this.combatSystem || (typeof window !== 'undefined' ? window.__combatSystem : null);
          cs?.spawnHostileGunman?.(landPos, { kind: 'swat', hp: 120 });
        }
      }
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
      this._drawStealthRadar(null, false);
      return;
    }

    const px = playerPos.x;
    const py = Number.isFinite(playerPos.y) ? playerPos.y : 0;
    const pz = playerPos.z;

    const pc = typeof window !== 'undefined' ? window.__playerController : null;
    const activeHero = pc?.getActive?.();
    const isStealthy = Boolean(activeHero && (activeHero.isCrouching || activeHero.inCover));
    const vp = typeof window !== 'undefined' ? window.__vehiclePhysics : null;

    // Spike Strip Tire Blowout physics
    for (const sp of this.spikeStrips) {
      if (sp.hitCooldown > 0) sp.hitCooldown = Math.max(0, sp.hitCooldown - safeDt);
      if (vp?.state === 'driving' && vp.chassisBody && sp.hitCooldown <= 0) {
        const d2 = (vp.chassisBody.position.x - sp.root.position.x) ** 2 + (vp.chassisBody.position.z - sp.root.position.z) ** 2;
        if (d2 < 3.4 * 3.4) {
          sp.hitCooldown = 6.0;
          this._tireBlowoutTimer = 7.0;
          this._playTireBlowoutSound();
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('vice:hud-toast', { detail: { message: 'SPIKE STRIP HIT! TIRES PUNCTURED (7s)' } }));
          }
        }
      }
    }

    if (this._tireBlowoutTimer > 0 && vp?.state === 'driving' && vp.chassisBody) {
      this._tireBlowoutTimer = Math.max(0, this._tireBlowoutTimer - safeDt);
      const v = vp.chassisBody.velocity;
      v.x *= Math.exp(-1.9 * safeDt);
      v.z *= Math.exp(-1.9 * safeDt);
      vp.chassisBody.angularVelocity.y += Math.sin(this.flashPhase * 1.4) * 0.65 * safeDt;
    }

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
      const distToPlayer = this._updateChaserVehicle(c, i, px, pz, safeDt, chaseSpeed, vp);
      if (distToPlayer < minDist) {
        minDist = distToPlayer;
        nearestCruiser = c;
      }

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
          this._clampOceanAndBounds(c.root.position);
          this._clampOceanAndBounds(other.root.position);
        }
      }
      if (c.physicsBody) {
        c.physicsBody.position.set(c.root.position.x, c.root.position.y, c.root.position.z);
      }
    }

    for (let i = 0; i < this.swatVans.length; i++) {
      const van = this.swatVans[i];
      if (!van?.root) continue;
      const distToPlayer = this._updateChaserVehicle(van, i + 4, px, pz, safeDt, chaseSpeed * 0.85, vp);
      this._clampOceanAndBounds(van.root.position);
      if (van.physicsBody) {
        van.physicsBody.position.set(van.root.position.x, van.root.position.y, van.root.position.z);
      }
      if (distToPlayer < minDist) minDist = distToPlayer;
    }

    // Dual VCPD Helicopters (each tracked independently) + Rappelling SWAT
    let closestHeliDist = Infinity;
    for (let hIdx = 0; hIdx < this.helis.length; hIdx++) {
      const hObj = this.helis[hIdx];
      const needed = hIdx === 0 ? this.stars >= 3 : this.stars >= 4;
      if (!needed || !hObj?.root || this._heliRespawnCooldown > 0 || (hObj.respawnCooldown || 0) > 0) {
        if (hObj?.root) hObj.root.visible = false;
        continue;
      }

      hObj.root.visible = true;
      const orbitR = (this.isEvading ? 64.0 : 28.0) + (hIdx * 8.0);
      hObj.orbitAngle += safeDt * ((hIdx === 0 ? 0.42 : -0.36) + this.stars * 0.05);
      const hx = THREE.MathUtils.clamp(px + Math.cos(hObj.orbitAngle) * orbitR, -1180, 1180);
      const hz = THREE.MathUtils.clamp(pz + Math.sin(hObj.orbitAngle) * orbitR, -1180, 1180);

      const floorClear = this._sampleFloorHeight(hx, hz);
      const bldgClear = Math.max(
        this._getBuildingClearanceY(hx, hz, 10.0),
        this._getBuildingClearanceY(hObj.root.position.x, hObj.root.position.z, 9.0)
      );
      const baseAlt = hIdx === 0 ? 28.0 : 35.0;
      const safeAlt = Math.max(32.0 + hIdx * 6, py + baseAlt, floorClear + baseAlt, bldgClear + 14.0);

      if (!hObj.spawnedForStars) {
        hObj.spawnedForStars = true;
        const spawnX = THREE.MathUtils.clamp(px + (hIdx === 0 ? 28 : -32), -1180, 1180);
        const spawnZ = THREE.MathUtils.clamp(pz - (hIdx === 0 ? 28 : -32), -1180, 1180);
        const spawnAlt = Math.max(safeAlt, this._getBuildingClearanceY(spawnX, spawnZ, 10.0) + 14.0);
        hObj.root.position.set(spawnX, spawnAlt + 6, spawnZ);
      }

      const hy = safeAlt + Math.sin(this.flashPhase * 0.25 + hIdx) * 1.4;
      hObj.patrolTarget.set(hx, hy, hz);
      hObj.root.position.lerp(hObj.patrolTarget, Math.min(1, safeDt * 2.5));
      if (hObj.root.position.y < safeAlt - 2.0) {
        hObj.root.position.y = THREE.MathUtils.lerp(hObj.root.position.y, safeAlt, Math.min(1, safeDt * 6.0));
      }

      const hDx = px - hObj.root.position.x;
      const hDz = pz - hObj.root.position.z;
      hObj.root.rotation.order = 'YXZ';
      hObj.root.rotation.y = Math.atan2(hDx, hDz);
      hObj.root.rotation.x = 0.14;
      hObj.root.rotation.z = 0;
      hObj.root.updateMatrixWorld();

      hObj.mainRotor.rotation.y += safeDt * 28.0;
      hObj.tailRotor.rotation.x += safeDt * 34.0;

      const sweepX = Math.sin(this.flashPhase * 0.35 + hIdx) * 2.2;
      const sweepZ = Math.cos(this.flashPhase * 0.28 + hIdx) * 2.2;
      this._tmpAimTarget.set(px + sweepX, py + 0.5, pz + sweepZ);
      hObj.searchPivot.lookAt(this._tmpAimTarget);
      hObj.searchPivot.rotateX(-Math.PI * 0.5);

      const hd = Math.hypot(hDx, hDz);
      if (hd < closestHeliDist) closestHeliDist = hd;

      const isActiveLeadHeli = hIdx === 0 || !this.helis[0]?.root?.visible;
      if (!this.isEvading && isActiveLeadHeli) {
        this._heliFireTimer += safeDt;
        const interval = this.stars >= 5 ? 0.9 : 1.6;
        if (this._heliFireTimer >= interval) {
          this._heliFireTimer = 0;
          this._tmpGoalPos.set(px, py, pz);
          this._fireHeliGunner(hObj.root.position, this._tmpGoalPos);
        }
      }

      if (this.stars >= 4 && !this.isEvading && this._rappelCooldown <= 0 && hd < 38) {
        this._rappelCooldown = 14.0;
        this._spawnHeliRappeller(hObj.root.position);
      }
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

    const threatDist = Math.min(minDist, closestHeliDist);
    const stealthMult = isStealthy ? 0.6 : 1.0;
    const startEvadeDist = (this.stars >= 3 ? 95 : 62) * stealthMult;
    const cancelEvadeDist = (this.stars >= 3 ? 75 : 42) * stealthMult;

    if (!this.isEvading && threatDist > startEvadeDist) {
      this.isEvading = true;
    } else if (this.isEvading && threatDist < cancelEvadeDist) {
      this.isEvading = false;
    }

    if (this.isEvading) {
      this.evadeTimer += safeDt * (isStealthy ? 1.35 : 1.0);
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
    this._drawStealthRadar(playerPos, isStealthy);
    this._refreshHUD();
  }

  dispose() {
    this._disposed = true;
    if (Array.isArray(this.boxObstacles)) {
      for (let i = this.boxObstacles.length - 1; i >= 0; i--) {
        if (this.boxObstacles[i]?.__isRoadblock) {
          this.boxObstacles.splice(i, 1);
        }
      }
    }
    this._clearRoadblockPhysics();
    this._clearRoadblockOfficers();
    this._clearRappellers();
    for (const g of Object.values(this._sharedGeos)) g.dispose();
    for (const m of Object.values(this._sharedMats)) m.dispose();
    for (const c of this.cruisers) {
      this._removePursuitPhysicsBody(c);
      c.dispose?.();
    }
    for (const v of this.swatVans) {
      this._removePursuitPhysicsBody(v);
      this.group.remove(v.root);
    }
    for (const sp of this.spikeStrips) this.group.remove(sp.root);
    for (const rb of this.roadblocks) rb.dispose?.();
    for (const t of this._heliTracers) this.scene.remove(t.mesh);
    this._heliTracers = [];
    this._sirenOsc?.stop?.();
    this._heliOsc?.stop?.();
    if (this._audioCtx && this._audioCtx.state !== 'closed') {
      this._audioCtx.close().catch(() => {});
      this._audioCtx = null;
    }
    for (const hObj of this.helis) {
      if (hObj?.root) {
        hObj.root.traverse((obj) => {
          if (obj.geometry && !Object.values(this._sharedGeos).includes(obj.geometry)) {
            obj.geometry.dispose();
          }
        });
        this.scene.remove(hObj.root);
      }
    }
    this.scene.remove(this.sirenLight);
    this.scene.remove(this.group);
    this.statusLabel?.remove();
    this.hud?.remove();
    this._radarCanvas?.remove();
    if (typeof window !== 'undefined' && window.__policeSystem === this) {
      window.__policeSystem = null;
    }
  }
}
