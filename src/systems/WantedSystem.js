import * as THREE from 'three';

const SPAWN_CORNERS = [
  { x: 4.8, z: -120 },
  { x: -4.8, z: 120 },
  { x: -145, z: -120 },
  { x: -145, z: 120 },
  { x: 25, z: -140 },
];

/**
 * 1-5 Star GTA-style Wanted & Police Pursuit System:
 * - G key cycles wanted stars (1..5 -> 0) for instant testing
 * - Spawns up to 3 flashing red/blue VCPD Police Cruisers pursuing the player
 * - Tracks Line-of-Sight / Distance evasion cooldown and draws 5-star HUD
 */
export class WantedSystem {
  constructor(scene) {
    this.scene = scene;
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

    this._buildHUD();
  }

  _buildHUD() {
    this.hud = document.createElement('div');
    this.hud.id = 'wanted-hud';
    Object.assign(this.hud.style, {
      position: 'fixed',
      top: '70px',
      right: '20px',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'flex-end',
      gap: '6px',
      zIndex: '32',
      pointerEvents: 'none',
      fontFamily: 'system-ui, -apple-system, sans-serif',
    });

    const row = document.createElement('div');
    Object.assign(row.style, {
      display: 'flex',
      gap: '5px',
      padding: '6px 12px',
      borderRadius: '999px',
      background: 'rgba(12, 10, 24, 0.72)',
      border: '1px solid rgba(255,255,255,0.14)',
      backdropFilter: 'blur(8px)',
    });

    this.starEls = [];
    for (let i = 0; i < 5; i++) {
      const s = document.createElement('span');
      s.textContent = '★';
      Object.assign(s.style, {
        fontSize: '18px',
        lineHeight: '1',
        color: 'rgba(255,255,255,0.2)',
        transition: 'color 0.15s ease, transform 0.15s ease',
      });
      row.appendChild(s);
      this.starEls.push(s);
    }

    this.statusLabel = document.createElement('div');
    Object.assign(this.statusLabel.style, {
      fontSize: '11px',
      fontWeight: '700',
      letterSpacing: '1.4px',
      padding: '3px 9px',
      borderRadius: '6px',
      background: 'rgba(12, 10, 24, 0.78)',
      color: '#cfd4e6',
    });
    this.statusLabel.textContent = 'VCPD · [G] TEST WANTED';

    this.hud.append(row, this.statusLabel);
    document.body.appendChild(this.hud);
  }

  _createCruiserMesh() {
    const root = new THREE.Group();
    const blackMat = new THREE.MeshPhysicalMaterial({ color: '#141720', roughness: 0.25, metalness: 0.4, clearcoat: 0.85 });
    const whiteMat = new THREE.MeshPhysicalMaterial({ color: '#f2f3f7', roughness: 0.22, metalness: 0.15, clearcoat: 0.85 });
    const glassMat = new THREE.MeshPhysicalMaterial({ color: '#101824', roughness: 0.08, clearcoat: 1.0 });
    const tireMat = new THREE.MeshStandardMaterial({ color: '#16181e', roughness: 0.85 });

    const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.58, 4.55), blackMat);
    chassis.position.y = 0.52;
    chassis.castShadow = true;
    root.add(chassis);

    const doorBand = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.46, 1.95), whiteMat);
    doorBand.position.set(0, 0.54, -0.05);
    root.add(doorBand);

    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.52, 2.05), whiteMat);
    cabin.position.set(0, 1.04, -0.15);
    cabin.castShadow = true;
    root.add(cabin);

    const glass = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.42, 1.88), glassMat);
    glass.position.set(0, 1.04, -0.15);
    root.add(glass);

    const barMount = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.08, 0.24), blackMat);
    barMount.position.set(0, 1.33, -0.15);
    root.add(barMount);

    const redMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 0.18, 0.25) });
    const blueMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 0.7, 2.6) });

    const redPod = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.12, 0.24), redMat);
    redPod.position.set(-0.32, 1.4, -0.15);
    const bluePod = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.12, 0.24), blueMat);
    bluePod.position.set(0.32, 1.4, -0.15);
    root.add(redPod, bluePod);

    const hlMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.0, 2.0, 1.8) });
    for (const lx of [-0.68, 0.68]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.14, 0.08), hlMat);
      hl.position.set(lx, 0.56, 2.28);
      root.add(hl);
    }

    const wheelGeo = new THREE.CylinderGeometry(0.35, 0.35, 0.25, 12);
    const wheels = [];
    for (const [wx, wy, wz] of [[-0.98, 0.35, 1.4], [0.98, 0.35, 1.4], [-0.98, 0.35, -1.4], [0.98, 0.35, -1.4]]) {
      const w = new THREE.Mesh(wheelGeo, tireMat);
      w.rotation.z = Math.PI / 2;
      w.position.set(wx, wy, wz);
      w.castShadow = true;
      root.add(w);
      wheels.push(w);
    }

    return { root, wheels, redMat, blueMat };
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
      mesh.root.position.set(sp.x, 0, sp.z);
      this.group.add(mesh.root);
      this.cruisers.push({
        ...mesh,
        yaw: 0,
        speed: 14,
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
    for (let i = 0; i < 5; i++) {
      const active = i < this.stars;
      this.starEls[i].style.color = active ? '#ffd447' : 'rgba(255,255,255,0.18)';
      this.starEls[i].style.textShadow = active ? '0 0 12px rgba(255, 196, 48, 0.9)' : 'none';
      this.starEls[i].style.transform = active ? 'scale(1.12)' : 'scale(1)';
    }
    if (this.stars === 0) {
      this.statusLabel.textContent = 'VCPD · [G] TEST WANTED';
      this.statusLabel.style.color = '#b8bfd6';
    } else if (this.isEvading) {
      const left = Math.max(0, Math.ceil(this.evadeRequired - this.evadeTimer));
      this.statusLabel.textContent = `EVADING POLICE (${left}s)`;
      this.statusLabel.style.color = '#48f2ff';
    } else {
      this.statusLabel.textContent = `PURSUIT ACTIVE · ${this.stars} STAR${this.stars > 1 ? 'S' : ''}`;
      this.statusLabel.style.color = '#ff5c7c';
    }
  }

  update(dt, { playerPos }) {
    if (this.stars === 0 || !playerPos) return;

    this.flashPhase += dt * 11.0;
    const redOn = Math.sin(this.flashPhase) > 0;

    let minDist = Infinity;
    let nearestCruiser = null;

    const chaseSpeed = 14.5 + this.stars * 2.1;

    for (let i = 0; i < this.cruisers.length; i++) {
      const c = this.cruisers[i];
      c.redMat.color.setRGB(redOn ? 2.6 : 0.25, 0.14, 0.22);
      c.blueMat.color.setRGB(0.18, 0.55, redOn ? 0.25 : 2.8);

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
        c.root.position.set(
          THREE.MathUtils.clamp(playerPos.x + (i % 2 === 0 ? 75 : -75), -240, 20),
          0,
          THREE.MathUtils.clamp(playerPos.z + (i === 0 ? -95 : 95), -240, 240)
        );
      }

      const desiredYaw = Math.atan2(dx, dz);
      let diff = desiredYaw - c.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      c.yaw += diff * Math.min(1, dt * 3.8);

      const desiredSpeed = distToPlayer > 8.5 ? chaseSpeed : 0;
      c.speed = THREE.MathUtils.lerp(c.speed, desiredSpeed, Math.min(1, dt * 3.0));

      c.root.position.x += Math.sin(c.yaw) * c.speed * dt;
      c.root.position.z += Math.cos(c.yaw) * c.speed * dt;
      c.root.rotation.y = c.yaw;

      const spin = (c.speed * dt) / 0.35;
      for (const w of c.wheels) w.rotation.x += spin;
    }

    if (nearestCruiser) {
      this.sirenLight.position.set(
        nearestCruiser.root.position.x,
        2.1,
        nearestCruiser.root.position.z
      );
      this.sirenLight.color.set(redOn ? '#ff294c' : '#297bff');
      this.sirenLight.intensity = minDist < 90 ? 18 : 0;
    }

    if (minDist > 78) {
      this.isEvading = true;
      this.evadeTimer += dt;
      if (this.evadeTimer >= this.evadeRequired) {
        const hadStars = this.stars;
        this.setWantedLevel(0);
        if (this.onEvaded) this.onEvaded(hadStars);
        return;
      }
    } else {
      this.isEvading = false;
      this.evadeTimer = Math.max(0, this.evadeTimer - dt * 1.5);
    }

    for (let i = 0; i < this.stars; i++) {
      this.starEls[i].style.opacity = this.isEvading && !redOn ? '0.45' : '1';
    }
    this._refreshHUD();
  }

  dispose() {
    this.scene.remove(this.sirenLight);
    this.scene.remove(this.group);
    this.hud?.remove();
  }
}