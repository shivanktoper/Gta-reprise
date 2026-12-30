// src/systems/WantedSystem.js
import * as THREE from 'three';
import { instantiateCarAsset, loadCarAsset } from '../vehicles/CarAssetLoader.js';

const SPAWN_CORNERS = [
  { x: 4.8, z: -120 },
  { x: -4.8, z: 120 },
  { x: -145, z: -120 },
  { x: -145, z: 120 },
  { x: -145, z: 0 },
];

/**
 * 1-5 Star Wanted & VCPD Interceptor Pursuit System:
 * - G key cycles wanted stars (1..5 -> 0)
 * - Detailed GLB VCPD interceptors with flashing pursuit lights
 * - Grounded on roads/plazas with multi-feeler obstacle avoidance and stuck recovery
 */
export class WantedSystem {
  constructor(scene, { obstacles = [], boxObstacles = [], groundSampler = null } = {}) {
    this.scene = scene;
    this.obstacles = obstacles;
    this.boxObstacles = boxObstacles;
    this.groundSampler = groundSampler;

    this.group = new THREE.Group();
    this.group.name = 'VicePoliceCruisers';
    this.scene.add(this.group);

    this.stars = 0;
    this.evadeTimer = 0;
    this.evadeRequired = 9.0;
    this.isEvading = false;
    this.flashPhase = 0;
    this.cruisers = [];
    this.onEvaded = null;

    this.sirenLight = new THREE.PointLight('#3b82ff', 0, 26, 1.5);
    this.scene.add(this.sirenLight);

    this.carAsset = null;
    this._buildHUD();
  }

  async loadCarModel(url) {
    this.carAsset = await loadCarAsset(url);
    return this.carAsset;
  }

  _buildHUD() {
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

  _createCruiserMesh() {
    return instantiateCarAsset(this.carAsset, 4.5);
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

  setWantedLevel(level) {
    const clamped = Math.max(0, Math.min(5, Math.round(level)));
    this.stars = clamped;
    this.evadeTimer = 0;
    this.isEvading = false;

    const targetCruisers = clamped === 0 ? 0 : clamped === 1 ? 1 : clamped === 2 ? 2 : 3;

    while (this.cruisers.length > targetCruisers) {
      const c = this.cruisers.pop();
      this.group.remove(c.root);
    }

    while (this.cruisers.length < targetCruisers) {
      const sp = SPAWN_CORNERS[this.cruisers.length % SPAWN_CORNERS.length];
      const mesh = this._createCruiserMesh();
      const gy = this._sampleFloorHeight(sp.x, sp.z);
      mesh.root.position.set(sp.x, gy, sp.z);
      this._resolveCruiserCollisions(mesh.root.position);
      mesh.root.position.y = this._sampleFloorHeight(mesh.root.position.x, mesh.root.position.z);
      this.group.add(mesh.root);
      this.cruisers.push({
        ...mesh,
        yaw: 0,
        speed: 14,
        lastX: mesh.root.position.x,
        lastZ: mesh.root.position.z,
        stuckTime: 0,
        evadeBoost: 0,
        evadeSign: this.cruisers.length % 2 === 0 ? 1 : -1,
      });
    }

    if (clamped === 0) {
      this.sirenLight.intensity = 0;
    }
    this._refreshHUD();
  }

  cycleTestStar() {
    const next = this.stars >= 5 ? 0 : this.stars + 1;
    this.setWantedLevel(next);
    return next;
  }

  _refreshHUD() {
    if (this.dockedMode) {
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
      this.statusLabel.style.display = 'block';
      this.statusLabel.textContent = `VCPD PURSUIT · ${this.stars}★`;
      this.statusLabel.style.color = '#eef0f4';
    }
  }

  _isBlockedPoint(x, z, pad = 1.75) {
    if (z > -130 && x > 18.0) return true;
    if (z <= -130 && x > 50.0) return true;
    if (x < -275 || z < -275 || z > 275) return true;

    for (let i = 0; i < this.boxObstacles.length; i++) {
      const b = this.boxObstacles[i];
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
    let nx = pos.x;
    let nz = pos.z;

    if (nz > -130 && nx > 17.5) nx = 17.5;
    if (nz <= -130 && nx > 49.5) nx = 49.5;

    const pad = 1.6;
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < this.boxObstacles.length; i++) {
        const b = this.boxObstacles[i];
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

    pos.x = THREE.MathUtils.clamp(nx, -275, 49.5);
    pos.z = THREE.MathUtils.clamp(nz, -275, 275);
  }

  update(dt, { playerPos, obstacles, boxObstacles, groundSampler } = {}) {
    if (obstacles) this.obstacles = obstacles;
    if (boxObstacles) this.boxObstacles = boxObstacles;
    if (groundSampler) this.groundSampler = groundSampler;

    if (this.stars === 0 || !playerPos) return;

    const safeDt = Math.min(Math.max(dt || 0.016, 0.001), 0.05);
    this.flashPhase += safeDt * 11.0;
    const redOn = Math.sin(this.flashPhase) > 0;

    this._sharedMats.redBar.color.setRGB(redOn ? 1.45 : 0.16, 0.12, 0.15);
    this._sharedMats.blueBar.color.setRGB(0.14, 0.44, redOn ? 0.16 : 1.5);

    let minDist = Infinity;
    let nearestCruiser = null;
    const chaseSpeed = 14.5 + this.stars * 2.1;

    for (let i = 0; i < this.cruisers.length; i++) {
      const c = this.cruisers[i];

      const flankAngle = (i - 1) * 0.75;
      const goalX = playerPos.x + Math.sin(flankAngle) * 7.5;
      const goalZ = playerPos.z + Math.cos(flankAngle) * 7.5;

      const dx = goalX - c.root.position.x;
      const dz = goalZ - c.root.position.z;
      const distToPlayer = Math.hypot(playerPos.x - c.root.position.x, playerPos.z - c.root.position.z);

      if (distToPlayer < minDist) {
        minDist = distToPlayer;
        nearestCruiser = c;
      }

      if (distToPlayer > 170 && !this.isEvading) {
        const candX = THREE.MathUtils.clamp(playerPos.x + (i % 2 === 0 ? 70 : -70), -230, 5);
        const candZ = THREE.MathUtils.clamp(playerPos.z + (i === 0 ? -95 : 95), -230, 230);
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
      const desiredSpeed = distToPlayer > 8.5 ? speedCap : 0;
      c.speed = THREE.MathUtils.lerp(c.speed, desiredSpeed, Math.min(1, safeDt * 3.8));

      c.root.position.x += Math.sin(c.yaw) * c.speed * safeDt;
      c.root.position.z += Math.cos(c.yaw) * c.speed * safeDt;
      this._resolveCruiserCollisions(c.root.position);

      // Avoid cruiser-to-cruiser overlap
      for (let j = i + 1; j < this.cruisers.length; j++) {
        const other = this.cruisers[j];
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

      // Stuck recovery when wedged against corners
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

    if (nearestCruiser) {
      this.sirenLight.position.set(
        nearestCruiser.root.position.x,
        nearestCruiser.root.position.y + 2.1,
        nearestCruiser.root.position.z
      );
      this.sirenLight.color.set(redOn ? '#ff294c' : '#297bff');
      this.sirenLight.intensity = minDist < 90 ? 12 : 0;
    }

    if (minDist > 78) {
      this.isEvading = true;
      this.evadeTimer += safeDt;
      if (this.evadeTimer >= this.evadeRequired) {
        const hadStars = this.stars;
        this.setWantedLevel(0);
        if (this.onEvaded) this.onEvaded(hadStars);
        return;
      }
    } else {
      this.isEvading = false;
      this.evadeTimer = Math.max(0, this.evadeTimer - safeDt * 1.5);
    }

    for (let i = 0; i < this.stars; i++) {
      if (this.starEls[i]) {
        this.starEls[i].style.opacity = this.isEvading && !redOn ? '0.42' : '1';
      }
    }
    this._refreshHUD();
  }

  dispose() {
    for (const g of Object.values(this._sharedGeos)) g.dispose();
    for (const m of Object.values(this._sharedMats)) m.dispose();
    this.scene.remove(this.sirenLight);
    this.scene.remove(this.group);
    this.statusLabel?.remove();
    this.hud?.remove();
  }
}

function geoRotateYNeg90(geo) {
  geo.rotateY(-Math.PI / 2);
}
