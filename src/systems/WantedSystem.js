// src/systems/WantedSystem.js
import * as THREE from 'three';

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
 * - Sleek sculpted VCPD interceptors with carved wheel wells, aerodynamic greenhouse,
 *   push-bar, and flashing red/blue LED lightbars using shared GPU materials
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

    this._sharedGeos = this._createSharedGeos();
    this._sharedMats = this._createSharedMats();
    this._buildHUD();
  }

  _createSharedGeos() {
    const s = new THREE.Shape();
    s.moveTo(-2.24, 0.24);
    s.lineTo(-2.20, 0.70);
    s.lineTo(-1.86, 0.82);
    s.lineTo(-1.24, 1.29);
    s.lineTo(0.28, 1.31);
    s.lineTo(0.98, 0.83);
    s.lineTo(2.04, 0.70);
    s.lineTo(2.26, 0.45);
    s.lineTo(2.22, 0.22);
    s.lineTo(1.79, 0.22);
    s.absarc(1.38, 0.33, 0.41, -0.22, Math.PI + 0.22, false);
    s.lineTo(-0.97, 0.22);
    s.absarc(-1.38, 0.33, 0.41, -0.22, Math.PI + 0.22, false);
    s.lineTo(-2.24, 0.22);
    s.closePath();

    const width = 1.88;
    const bodyGeo = new THREE.ExtrudeGeometry(s, {
      depth: width,
      bevelEnabled: true,
      bevelThickness: 0.08,
      bevelSize: 0.06,
      bevelSegments: 2,
      curveSegments: 8,
    });
    bodyGeo.translate(0, 0, -width * 0.5);
    geoRotateYNeg90(bodyGeo);
    bodyGeo.computeVertexNormals();

    const gs = new THREE.Shape();
    gs.moveTo(-1.68, 0.82);
    gs.lineTo(-1.18, 1.26);
    gs.lineTo(0.24, 1.28);
    gs.lineTo(0.92, 0.82);
    gs.closePath();

    const glassWidth = 1.68;
    const glassGeo = new THREE.ExtrudeGeometry(gs, {
      depth: glassWidth,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.025,
      bevelSegments: 1,
      curveSegments: 4,
    });
    glassGeo.translate(0, 0, -glassWidth * 0.5);
    geoRotateYNeg90(glassGeo);
    glassGeo.computeVertexNormals();

    return {
      body: bodyGeo,
      glass: glassGeo,
      doorBand: new THREE.BoxGeometry(1.98, 0.42, 1.68),
      wheelWellTub: new THREE.BoxGeometry(1.58, 0.5, 0.88),
      ramBar: new THREE.BoxGeometry(1.48, 0.34, 0.16),
      splitter: new THREE.BoxGeometry(1.86, 0.07, 0.24),
      spoiler: new THREE.BoxGeometry(1.76, 0.07, 0.26),
      mirror: new THREE.BoxGeometry(0.18, 0.09, 0.14),
      exhaust: new THREE.CylinderGeometry(0.055, 0.055, 0.14, 8),
      barMount: new THREE.BoxGeometry(1.36, 0.07, 0.26),
      lightPod: new THREE.BoxGeometry(0.56, 0.11, 0.23),
      centerPod: new THREE.BoxGeometry(0.22, 0.11, 0.23),
      headlight: new THREE.BoxGeometry(0.36, 0.12, 0.08),
      taillight: new THREE.BoxGeometry(1.66, 0.1, 0.08),
      wheel: new THREE.CylinderGeometry(0.35, 0.35, 0.25, 14),
      rim: new THREE.CylinderGeometry(0.22, 0.22, 0.265, 10),
    };
  }

  _createSharedMats() {
    return {
      black: new THREE.MeshPhysicalMaterial({
        color: '#13161f',
        roughness: 0.22,
        metalness: 0.42,
        clearcoat: 0.88,
      }),
      white: new THREE.MeshPhysicalMaterial({
        color: '#eceef4',
        roughness: 0.24,
        metalness: 0.15,
        clearcoat: 0.88,
      }),
      glass: new THREE.MeshPhysicalMaterial({
        color: '#0d1522',
        roughness: 0.06,
        clearcoat: 1.0,
      }),
      wheelWell: new THREE.MeshStandardMaterial({ color: '#0c0e13', roughness: 0.95 }),
      tire: new THREE.MeshStandardMaterial({ color: '#15171d', roughness: 0.86 }),
      alloy: new THREE.MeshStandardMaterial({ color: '#b4bac4', roughness: 0.3, metalness: 0.88 }),
      chrome: new THREE.MeshStandardMaterial({ color: '#cfd6e0', roughness: 0.2, metalness: 0.92 }),
      headlight: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.36, 1.32, 1.15) }),
      taillight: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.38, 0.18, 0.22) }),
      takedownBar: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.32, 1.36, 1.42) }),
      redBar: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.45, 0.16, 0.22) }),
      blueBar: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.18, 0.52, 1.5) }),
    };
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
    const root = new THREE.Group();

    const body = new THREE.Mesh(this._sharedGeos.body, this._sharedMats.black);
    body.castShadow = true;
    body.receiveShadow = true;
    root.add(body);

    for (const wz of [1.38, -1.38]) {
      const liner = new THREE.Mesh(this._sharedGeos.wheelWellTub, this._sharedMats.wheelWell);
      liner.position.set(0, 0.44, wz);
      root.add(liner);
    }

    const doorBand = new THREE.Mesh(this._sharedGeos.doorBand, this._sharedMats.white);
    doorBand.position.set(0, 0.54, -0.05);
    root.add(doorBand);

    const glass = new THREE.Mesh(this._sharedGeos.glass, this._sharedMats.glass);
    root.add(glass);

    for (const sx of [-1.06, 1.06]) {
      const mirror = new THREE.Mesh(this._sharedGeos.mirror, this._sharedMats.black);
      mirror.position.set(sx, 0.92, 0.58);
      root.add(mirror);
    }

    const splitter = new THREE.Mesh(this._sharedGeos.splitter, this._sharedMats.black);
    splitter.position.set(0, 0.24, 2.2);
    root.add(splitter);

    const ramBar = new THREE.Mesh(this._sharedGeos.ramBar, this._sharedMats.black);
    ramBar.position.set(0, 0.44, 2.31);
    root.add(ramBar);

    const spoiler = new THREE.Mesh(this._sharedGeos.spoiler, this._sharedMats.black);
    spoiler.position.set(0, 0.86, -2.02);
    root.add(spoiler);

    for (const ex of [-0.58, 0.58]) {
      const pipe = new THREE.Mesh(this._sharedGeos.exhaust, this._sharedMats.chrome);
      pipe.rotation.x = Math.PI / 2;
      pipe.position.set(ex, 0.27, -2.26);
      root.add(pipe);
    }

    const barMount = new THREE.Mesh(this._sharedGeos.barMount, this._sharedMats.black);
    barMount.position.set(0, 1.33, -0.28);
    root.add(barMount);

    const redPod = new THREE.Mesh(this._sharedGeos.lightPod, this._sharedMats.redBar);
    redPod.position.set(-0.39, 1.39, -0.28);
    const centerPod = new THREE.Mesh(this._sharedGeos.centerPod, this._sharedMats.takedownBar);
    centerPod.position.set(0, 1.39, -0.28);
    const bluePod = new THREE.Mesh(this._sharedGeos.lightPod, this._sharedMats.blueBar);
    bluePod.position.set(0.39, 1.39, -0.28);
    root.add(redPod, centerPod, bluePod);

    for (const lx of [-0.68, 0.68]) {
      const hl = new THREE.Mesh(this._sharedGeos.headlight, this._sharedMats.headlight);
      hl.position.set(lx, 0.54, 2.23);
      root.add(hl);
    }

    const tailbar = new THREE.Mesh(this._sharedGeos.taillight, this._sharedMats.taillight);
    tailbar.position.set(0, 0.64, -2.23);
    root.add(tailbar);

    const wheels = [];
    for (const [wx, wy, wz] of [[-0.93, 0.35, 1.38], [0.93, 0.35, 1.38], [-0.93, 0.35, -1.38], [0.93, 0.35, -1.38]]) {
      const wp = new THREE.Group();
      wp.position.set(wx, wy, wz);
      const tire = new THREE.Mesh(this._sharedGeos.wheel, this._sharedMats.tire);
      tire.rotation.z = Math.PI / 2;
      tire.castShadow = true;
      const rim = new THREE.Mesh(this._sharedGeos.rim, this._sharedMats.alloy);
      rim.rotation.z = Math.PI / 2;
      wp.add(tire, rim);
      root.add(wp);
      wheels.push(wp);
    }

    return { root, wheels };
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