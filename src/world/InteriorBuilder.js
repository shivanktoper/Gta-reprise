
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { WORLD } from './WorldLayout.js';
import { createNeonSignTexture, createStuccoTextures } from './ProceduralTextures.js';

const SAFEHOUSE_OUTFIT_PALETTES = [
  { name: 'Miami Sunset', primary: '#ff5e96', secondary: '#24e6ff', accent: '#f7eee8' },
  { name: 'Ocean Linen', primary: '#49d6c8', secondary: '#f4ece2', accent: '#1d3549' },
  { name: 'Midnight Neon', primary: '#1f2538', secondary: '#a84dff', accent: '#3cf2ff' },
  { name: 'Coral Riviera', primary: '#ff8a5b', secondary: '#ffe1a8', accent: '#2c2538' },
];

/**
 * Builds 3 walk-in ground-floor interiors with open double glass doors and solid perimeter wall colliders:
 * 1. Vice City National Bank (Downtown Plaza) — marble floor, teller counters, glowing vault door & [E] ATM Terminals (+$500)
 * 2. Club Vice (Ocean Drive z=102) — animated neon dancefloor, bar counter, velvet booths & [E] Energy Drink (+25% sprint 60s)
 * 3. Safehouse Lobby (Ocean Drive z=-16) — lounge sofa, [E] outfit rack palette cycler & wanted-level cooldown zone
 */
export class InteriorBuilder {
  constructor(
    scene,
    physicsWorld,
    { maxAnisotropy = 8, obstacles = null, boxObstacles = null } = {}
  ) {
    this.scene = scene;
    this.physicsWorld = physicsWorld;
    this.maxAnisotropy = maxAnisotropy;
    this.obstacles = obstacles || [];
    this.boxObstacles = boxObstacles || [];

    this.group = new THREE.Group();
    this.group.name = 'EnterableInteriors';
    this.scene.add(this.group);

    this.cameraOccluders = [];
    this.interactables = [];
    this.zones = [];
    this._danceTiles = [];
    this._vaultRing = null;
    this._clubSpots = [];
    this._outfitIndex = 0;
    this._activePrompt = null;
    this._promptEl = null;
    this._toastEl = null;
    this._toastTimer = 0;
    this._safehouseCooldownAccum = 0;

    this._lastContext = {};
    this._onKeyDown = (e) => {
      if (e.code === 'KeyE' && !e.repeat) {
        this._triggerActiveInteraction();
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', this._onKeyDown);
      this._createPromptHUD();
    }

    this.stuccoTex = createStuccoTextures(this.maxAnisotropy);
  }

  _createPromptHUD() {
    if (typeof document === 'undefined') return;
    const prompt = document.createElement('div');
    prompt.style.cssText = [
      'position:fixed',
      'left:50%',
      'bottom:84px',
      'transform:translateX(-50%)',
      'padding:8px 16px',
      'border-radius:999px',
      'background:rgba(12,16,28,0.78)',
      'backdrop-filter:blur(8px)',
      'border:1px solid rgba(60,242,255,0.45)',
      'color:#f4f8ff',
      'font:600 13px/1.25 system-ui,-apple-system,sans-serif',
      'letter-spacing:0.04em',
      'pointer-events:none',
      'opacity:0',
      'transition:opacity 0.18s ease',
      'z-index:1200',
      'box-shadow:0 6px 20px rgba(0,0,0,0.35)',
    ].join(';');
    document.body.appendChild(prompt);
    this._promptEl = prompt;

    const toast = document.createElement('div');
    toast.style.cssText = [
      'position:fixed',
      'left:50%',
      'top:86px',
      'transform:translateX(-50%)',
      'padding:9px 18px',
      'border-radius:10px',
      'background:rgba(12,16,28,0.85)',
      'backdrop-filter:blur(8px)',
      'border:1px solid rgba(255,108,184,0.55)',
      'color:#ffffff',
      'font:600 13px/1.3 system-ui,-apple-system,sans-serif',
      'letter-spacing:0.03em',
      'pointer-events:none',
      'opacity:0',
      'transition:opacity 0.22s ease',
      'z-index:1201',
    ].join(';');
    document.body.appendChild(toast);
    this._toastEl = toast;
  }

  _showToast(msg, borderColor = 'rgba(60,242,255,0.65)') {
    if (this._toastEl) {
      this._toastEl.textContent = msg;
      this._toastEl.style.borderColor = borderColor;
      this._toastEl.style.opacity = '1';
      this._toastTimer = 3.4;
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('vice:hud-toast', { detail: { message: msg } }));
    }
  }

  _registerWallBox(cx, cy, cz, w, h, d, mat, parentGroup, { castShadow = true, occluder = false } = {}) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(cx, cy, cz);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    parentGroup.add(mesh);
    if (occluder) this.cameraOccluders.push(mesh);

    // Register Cannon-es static box body
    const body = new CANNON.Body({ mass: 0 });
    body.addShape(new CANNON.Box(new CANNON.Vec3(w * 0.5, h * 0.5, d * 0.5)));
    body.position.set(cx, cy, cz);
    this.physicsWorld.addBody(body);

    const halfW = w * 0.5;
    const halfD = d * 0.5;
    this.boxObstacles.push({
      x: cx,
      z: cz,
      halfW,
      halfD,
      minX: cx - halfW,
      maxX: cx + halfW,
      minZ: cz - halfD,
      maxZ: cz + halfD,
    });

    // Safe obstacle circle sampling along the long axis so thin walls never inflate into giant circles
    const r = Math.max(0.25, Math.min(1.2, Math.min(halfW, halfD)));
    const step = Math.max(0.7, r * 1.8);
    if (halfW >= halfD) {
      for (let x = cx - halfW + r; x <= cx + halfW - r + 0.01; x += step) {
        this.obstacles.push({ x, z: cz, radius: r });
      }
    } else {
      for (let z = cz - halfD + r; z <= cz + halfD - r + 0.01; z += step) {
        this.obstacles.push({ x: cx, z, radius: r });
      }
    }
    return mesh;
  }

  _buildOpenDoubleGlassDoor(doorX, floorY, doorZ, doorWidth, doorHeight, parentGroup, faceDir = 1) {
    const frameMat = new THREE.MeshStandardMaterial({ color: '#d8dee8', roughness: 0.25, metalness: 0.85 });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: '#a8e8ff',
      roughness: 0.06,
      metalness: 0.1,
      transmission: 0.55,
      transparent: true,
      opacity: 0.42,
      clearcoat: 1.0,
    });

    const halfOpen = doorWidth * 0.5;
    const leafW = halfOpen * 0.92;
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.28, doorWidth + 0.3), frameMat);
    lintel.position.set(doorX, floorY + doorHeight + 0.14, doorZ);
    parentGroup.add(lintel);

    for (const side of [-1, 1]) {
      const jamb = new THREE.Mesh(new THREE.BoxGeometry(0.24, doorHeight, 0.14), frameMat);
      jamb.position.set(doorX, floorY + doorHeight * 0.5, doorZ + side * halfOpen);
      parentGroup.add(jamb);

      // Glass door leaf propped open 76° inward so doorway passage is wide open
      const pivot = new THREE.Group();
      pivot.position.set(doorX, floorY, doorZ + side * (halfOpen - 0.06));
      pivot.rotation.y = side * faceDir * 1.32;

      const panel = new THREE.Mesh(new THREE.BoxGeometry(0.05, doorHeight - 0.08, leafW), glassMat);
      panel.position.set(0, (doorHeight - 0.08) * 0.5, -side * leafW * 0.5);
      pivot.add(panel);

      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.65, 8), frameMat);
      handle.position.set(0.06, 1.12, -side * (leafW - 0.18));
      pivot.add(handle);

      parentGroup.add(pivot);
    }
  }

  /**
   * Builds the walk-in ground-floor shell & interior for Club Vice (Ocean Drive z = 102).
   */
  buildClubVice() {
    const centerX = WORLD.hotelFrontX - 11;
    const cz = 102;
    const w = 24;
    const d = 22;
    const floorY = WORLD.curbHeight;
    const ceilY = 4.4;
    const wallH = ceilY - floorY;
    const doorWidth = 4.2;

    const shellGroup = new THREE.Group();
    shellGroup.name = 'ClubViceInterior';
    this.group.add(shellGroup);

    const wallMat = new THREE.MeshStandardMaterial({
      color: '#1b1628',
      roughness: 0.72,
      metalness: 0.15,
    });
    const exteriorMat = new THREE.MeshStandardMaterial({
      color: '#f5ccd9',
      map: this.stuccoTex.map,
      normalMap: this.stuccoTex.normalMap,
      roughness: 0.85,
    });

    // Polished dark marble club floor flush with sidewalk curb height
    const floor = new THREE.Mesh(
      new THREE.BoxGeometry(d - 0.4, 0.18, w - 0.4),
      new THREE.MeshStandardMaterial({ color: '#14121d', roughness: 0.25, metalness: 0.25 })
    );
    floor.position.set(centerX, floorY - 0.07, cz);
    floor.receiveShadow = true;
    shellGroup.add(floor);

    // Smooth entry threshold ramp connecting sidewalk to club floor
    const threshold = new THREE.Mesh(
      new THREE.BoxGeometry(1.6, 0.04, doorWidth + 0.4),
      new THREE.MeshStandardMaterial({ color: '#2b2438', roughness: 0.4, metalness: 0.4 })
    );
    threshold.position.set(WORLD.hotelFrontX + 0.2, floorY, cz);
    threshold.receiveShadow = true;
    shellGroup.add(threshold);

    // Ceiling slab at y = 4.35
    const ceil = new THREE.Mesh(new THREE.BoxGeometry(d - 0.4, 0.24, w - 0.4), wallMat);
    ceil.position.set(centerX, ceilY - 0.12, cz);
    shellGroup.add(ceil);

    // Perimeter walls (leaving 4.2m wide open doorway on east front facade)
    const wallCy = floorY + wallH * 0.5;
    this._registerWallBox(centerX - d * 0.5 + 0.35, wallCy, cz, 0.7, wallH, w, wallMat, shellGroup, { occluder: true });
    this._registerWallBox(centerX, wallCy, cz - w * 0.5 + 0.35, d, wallH, 0.7, wallMat, shellGroup, { occluder: true });
    this._registerWallBox(centerX, wallCy, cz + w * 0.5 - 0.35, d, wallH, 0.7, wallMat, shellGroup, { occluder: true });

    const sideSpan = (w - doorWidth) * 0.5;
    const frontX = WORLD.hotelFrontX - 0.35;
    this._registerWallBox(frontX, wallCy, cz - doorWidth * 0.5 - sideSpan * 0.5, 0.7, wallH, sideSpan, exteriorMat, shellGroup);
    this._registerWallBox(frontX, wallCy, cz + doorWidth * 0.5 + sideSpan * 0.5, 0.7, wallH, sideSpan, exteriorMat, shellGroup);

    // Transom wall above open double glass doors
    const transom = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.0, doorWidth), exteriorMat);
    transom.position.set(frontX, ceilY - 0.5, cz);
    shellGroup.add(transom);

    this._buildOpenDoubleGlassDoor(frontX + 0.18, floorY, cz, doorWidth, wallH - 1.0, shellGroup, 1);

    // Illuminated neon dancefloor grid (center of Club Vice)
    const tileCols = ['#3cf2ff', '#ff4eb8', '#9b59ff', '#ff9f43'];
    const tileGeo = new THREE.PlaneGeometry(1.42, 1.42);
    tileGeo.rotateX(-Math.PI / 2);
    for (let ix = -2; ix <= 2; ix++) {
      for (let iz = -3; iz <= 3; iz++) {
        const col = tileCols[(Math.abs(ix) + Math.abs(iz)) % tileCols.length];
        const tMat = new THREE.MeshBasicMaterial({
          color: new THREE.Color(col).multiplyScalar(0.95),
        });
        const tile = new THREE.Mesh(tileGeo, tMat);
        tile.position.set(centerX + 1.2 + ix * 1.5, floorY + 0.03, cz + iz * 1.5);
        shellGroup.add(tile);
        this._danceTiles.push({ mat: tMat, baseColor: new THREE.Color(col), phase: ix * 0.7 + iz * 0.5 });
      }
    }

    // Bar Counter along rear-south wall + glowing bottle shelf + Energy Drink station
    const barMat = new THREE.MeshStandardMaterial({ color: '#261b34', roughness: 0.35, metalness: 0.3 });
    const barTopMat = new THREE.MeshStandardMaterial({ color: '#141720', roughness: 0.15, metalness: 0.45 });
    const barX = centerX - 6.8;
    const barZ = cz - 3.6;

    this._registerWallBox(barX, floorY + 0.55, barZ, 1.35, 1.1, 8.2, barMat, shellGroup, { castShadow: false });
    const barTop = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.08, 8.4), barTopMat);
    barTop.position.set(barX + 0.1, floorY + 1.12, barZ);
    shellGroup.add(barTop);

    const barNeon = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.08, 8.2),
      new THREE.MeshBasicMaterial({ color: new THREE.Color('#3cf2ff').multiplyScalar(1.3) })
    );
    barNeon.position.set(barX + 0.86, floorY + 1.06, barZ);
    shellGroup.add(barNeon);

    // Neon energy drink cans sitting on the bar counter
    const canMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#47ffaa').multiplyScalar(1.25) });
    for (let c = -1; c <= 1; c++) {
      const can = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.22, 8), canMat);
      can.position.set(barX + 0.35, floorY + 1.27, barZ + c * 0.35);
      shellGroup.add(can);
    }

    const barSignTex = createNeonSignTexture('VICE BAR', {
      subtext: 'ENERGY DRINKS',
      color: '#ff4eb8',
      accentColor: '#3cf2ff',
    });
    const barSign = new THREE.Mesh(
      new THREE.PlaneGeometry(4.4, 1.2),
      new THREE.MeshBasicMaterial({ map: barSignTex })
    );
    barSign.position.set(centerX - d * 0.5 + 0.78, floorY + 2.75, barZ);
    barSign.rotation.y = Math.PI / 2;
    shellGroup.add(barSign);

    // Velvet VIP Booths along north wall
    const velvetMat = new THREE.MeshStandardMaterial({ color: '#8e1c5a', roughness: 0.75 });
    const tableMat = new THREE.MeshStandardMaterial({ color: '#1b1d26', roughness: 0.22, metalness: 0.65 });
    for (const bx of [centerX - 4.0, centerX + 2.0]) {
      this._registerWallBox(bx, floorY + 0.48, cz + 9.8, 3.8, 0.96, 1.5, velvetMat, shellGroup, { castShadow: false });
      this._registerWallBox(bx, floorY + 0.4, cz + 8.1, 2.2, 0.76, 1.0, tableMat, shellGroup, { castShadow: false });
    }

    // Club interior lighting
    const clubPink = new THREE.PointLight('#ff4eb8', 22, 22, 1.4);
    clubPink.position.set(centerX + 2, floorY + 3.4, cz + 2);
    const clubCyan = new THREE.PointLight('#3cf2ff', 20, 22, 1.4);
    clubCyan.position.set(centerX - 4, floorY + 3.4, cz - 3);
    shellGroup.add(clubPink, clubCyan);
    this._clubSpots.push(clubPink, clubCyan);

    this.interactables.push({
      id: 'club_energy_drink',
      x: barX + 1.4,
      y: floorY,
      z: barZ,
      radius: 2.6,
      prompt: '[E] Energy Drink (+25% Sprint Speed · 60s)',
      onUse: ({ playerController }) => {
        if (typeof playerController?.applySpeedBoost === 'function') {
          playerController.applySpeedBoost(1.25, 60);
        }
        if (typeof window !== 'undefined') {
          window.__viceSprintBoost = { multiplier: 1.25, expiresAt: performance.now() + 60000 };
          window.dispatchEvent(
            new CustomEvent('vice:sprint-boost', { detail: { multiplier: 1.25, duration: 60 } })
          );
        }
        this._showToast('ENERGY DRINK CONSUMED · +25% SPRINT SPEED FOR 60s', 'rgba(71,255,170,0.78)');
      },
    });
  }

  /**
   * Builds the walk-in ground-floor shell & interior for Safehouse Lobby (Ocean Drive z = -16).
   */
  buildSafehouseLobby() {
    const centerX = WORLD.hotelFrontX - 11;
    const cz = -16;
    const w = 15;
    const d = 22;
    const floorY = WORLD.curbHeight;
    const ceilY = 4.4;
    const wallH = ceilY - floorY;
    const doorWidth = 3.6;

    const shellGroup = new THREE.Group();
    shellGroup.name = 'SafehouseLobbyInterior';
    this.group.add(shellGroup);

    const wallMat = new THREE.MeshStandardMaterial({ color: '#f3eae0', roughness: 0.78 });
    const exteriorMat = new THREE.MeshStandardMaterial({
      color: '#f9d4dc',
      map: this.stuccoTex.map,
      normalMap: this.stuccoTex.normalMap,
      roughness: 0.86,
    });

    // Warm travertine lobby floor
    const floor = new THREE.Mesh(
      new THREE.BoxGeometry(d - 0.4, 0.18, w - 0.4),
      new THREE.MeshStandardMaterial({ color: '#e6d7c8', roughness: 0.32, metalness: 0.08 })
    );
    floor.position.set(centerX, floorY - 0.07, cz);
    floor.receiveShadow = true;
    shellGroup.add(floor);

    const rug = new THREE.Mesh(
      new THREE.BoxGeometry(6.8, 0.03, 5.2),
      new THREE.MeshStandardMaterial({ color: '#275b66', roughness: 0.92 })
    );
    rug.position.set(centerX - 1.2, floorY + 0.025, cz);
    rug.receiveShadow = true;
    shellGroup.add(rug);

    const ceil = new THREE.Mesh(new THREE.BoxGeometry(d - 0.4, 0.24, w - 0.4), wallMat);
    ceil.position.set(centerX, ceilY - 0.12, cz);
    shellGroup.add(ceil);

    const wallCy = floorY + wallH * 0.5;
    this._registerWallBox(centerX - d * 0.5 + 0.35, wallCy, cz, 0.7, wallH, w, wallMat, shellGroup, { occluder: true });
    this._registerWallBox(centerX, wallCy, cz - w * 0.5 + 0.35, d, wallH, 0.7, wallMat, shellGroup, { occluder: true });
    this._registerWallBox(centerX, wallCy, cz + w * 0.5 - 0.35, d, wallH, 0.7, wallMat, shellGroup, { occluder: true });

    const sideSpan = (w - doorWidth) * 0.5;
    const frontX = WORLD.hotelFrontX - 0.35;
    this._registerWallBox(frontX, wallCy, cz - doorWidth * 0.5 - sideSpan * 0.5, 0.7, wallH, sideSpan, exteriorMat, shellGroup);
    this._registerWallBox(frontX, wallCy, cz + doorWidth * 0.5 + sideSpan * 0.5, 0.7, wallH, sideSpan, exteriorMat, shellGroup);

    const transom = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.0, doorWidth), exteriorMat);
    transom.position.set(frontX, ceilY - 0.5, cz);
    shellGroup.add(transom);

    this._buildOpenDoubleGlassDoor(frontX + 0.18, floorY, cz, doorWidth, wallH - 1.0, shellGroup, 1);

    // Lounge Sofa & Coffee Table
    const sofaMat = new THREE.MeshStandardMaterial({ color: '#f2e8dc', roughness: 0.75 });
    const woodMat = new THREE.MeshStandardMaterial({ color: '#6b442c', roughness: 0.6 });
    this._registerWallBox(centerX - 4.4, floorY + 0.44, cz, 1.25, 0.88, 4.2, sofaMat, shellGroup, { castShadow: false });
    this._registerWallBox(centerX - 2.1, floorY + 0.25, cz, 1.1, 0.48, 2.2, woodMat, shellGroup, { castShadow: false });

    // Outfit Rack along north interior wall
    const rackX = centerX - 1.0;
    const rackZ = cz - 5.6;
    const rackMetal = new THREE.MeshStandardMaterial({ color: '#d4dce6', roughness: 0.25, metalness: 0.85 });
    const rackStand = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.08, 0.6), woodMat);
    rackStand.position.set(rackX, floorY + 0.04, rackZ);
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 2.2, 8), rackMetal);
    bar.rotation.z = Math.PI / 2;
    bar.position.set(rackX, floorY + 1.65, rackZ);
    shellGroup.add(rackStand, bar);
    for (const rx of [-1.05, 1.05]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.65, 8), rackMetal);
      post.position.set(rackX + rx, floorY + 0.825, rackZ);
      shellGroup.add(post);
    }

    const hangerCols = ['#ff5e96', '#49d6c8', '#a84dff', '#ff8a5b'];
    for (let h = 0; h < 4; h++) {
      const garment = new THREE.Mesh(
        new THREE.BoxGeometry(0.36, 0.85, 0.14),
        new THREE.MeshStandardMaterial({ color: hangerCols[h], roughness: 0.65 })
      );
      garment.position.set(rackX - 0.68 + h * 0.45, floorY + 1.18, rackZ);
      shellGroup.add(garment);
    }

    const safeSignTex = createNeonSignTexture('SAFEHOUSE', {
      subtext: 'LOUNGE & WARDROBE',
      color: '#3cf2ff',
      accentColor: '#ff9f43',
    });
    const safeSign = new THREE.Mesh(
      new THREE.PlaneGeometry(3.8, 1.1),
      new THREE.MeshBasicMaterial({ map: safeSignTex })
    );
    safeSign.position.set(centerX - d * 0.5 + 0.78, floorY + 2.7, cz);
    safeSign.rotation.y = Math.PI / 2;
    shellGroup.add(safeSign);

    const warmLight = new THREE.PointLight('#ffd6a6', 20, 22, 1.4);
    warmLight.position.set(centerX + 1.0, floorY + 3.4, cz);
    shellGroup.add(warmLight);

    this.zones.push({
      id: 'safehouse_cooldown',
      minX: centerX - d * 0.5,
      maxX: WORLD.hotelFrontX,
      minZ: cz - w * 0.5,
      maxZ: cz + w * 0.5,
    });

    this.interactables.push({
      id: 'safehouse_outfit_rack',
      x: rackX,
      y: floorY,
      z: rackZ + 1.2,
      radius: 2.5,
      prompt: '[E] Cycle Protagonist Outfit Palette',
      onUse: ({ playerController }) => {
        this._outfitIndex = (this._outfitIndex + 1) % SAFEHOUSE_OUTFIT_PALETTES.length;
        const pal = SAFEHOUSE_OUTFIT_PALETTES[this._outfitIndex];
        if (typeof playerController?.cycleOutfitPalette === 'function') {
          playerController.cycleOutfitPalette(pal);
        } else {
          this._applyPaletteToActivePlayer(pal);
        }
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('vice:outfit-cycled', { detail: pal }));
        }
        this._showToast(`OUTFIT EQUIPPED: ${pal.name.toUpperCase()}`, 'rgba(255,159,67,0.8)');
      },
    });
  }

  _applyPaletteToActivePlayer(palette) {
    const heroNames = ['PlayerMale', 'PlayerFemale', 'Protagonist', 'Marcus', 'Lucia'];
    let applied = false;
    this.scene.traverse((obj) => {
      if (!obj.isMesh || !obj.material) return;
      let cur = obj;
      let isHero = false;
      while (cur) {
        if (heroNames.some((n) => (cur.name || '').toLowerCase().includes(n.toLowerCase()))) {
          isHero = true;
          break;
        }
        cur = cur.parent;
      }
      if (!isHero) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      mats.forEach((m, idx) => {
        const mName = (m.name || '').toLowerCase();
        if (/skin|face|eye|hair|shoe|sole/.test(mName)) return;
        if (m.color) {
          m.color.set(idx % 2 === 0 ? palette.primary : palette.secondary);
          applied = true;
        }
      });
    });
    return applied;
  }

  /**
   * Builds Vice City National Bank on Downtown Vice Plaza (x = -214.5, z = 0) facing east onto the fountain plaza.
   */
  buildNationalBank() {
    const centerX = -214.5;
    const cz = 0;
    const d = 15;
    const w = 24;
    const floorY = 0.16;
    const ceilY = 4.6;
    const wallH = ceilY - floorY;
    const totalH = 12.5;
    const doorWidth = 4.0;
    const frontX = centerX + d * 0.5; // -207.0

    const bankGroup = new THREE.Group();
    bankGroup.name = 'ViceCityNationalBank';
    this.group.add(bankGroup);

    const marbleWallMat = new THREE.MeshStandardMaterial({
      color: '#ede7df',
      map: this.stuccoTex.map,
      normalMap: this.stuccoTex.normalMap,
      roughness: 0.55,
      metalness: 0.08,
    });
    const darkMarbleMat = new THREE.MeshStandardMaterial({
      color: '#232834',
      roughness: 0.25,
      metalness: 0.25,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: '#d8b464',
      roughness: 0.28,
      metalness: 0.85,
    });

    // Marble floor slab & plaza entry steps
    const floor = new THREE.Mesh(new THREE.BoxGeometry(d, 0.18, w), marbleWallMat);
    floor.position.set(centerX, floorY - 0.08, cz);
    floor.receiveShadow = true;
    bankGroup.add(floor);

    const entryApron = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.16, doorWidth + 2.4), marbleWallMat);
    entryApron.position.set(frontX + 1.1, floorY * 0.5, cz);
    entryApron.receiveShadow = true;
    bankGroup.add(entryApron);

    // Upper bank facade (y = 4.6..12.5)
    const upperBlock = new THREE.Mesh(
      new THREE.BoxGeometry(d, totalH - ceilY, w),
      marbleWallMat
    );
    upperBlock.position.set(centerX, ceilY + (totalH - ceilY) * 0.5, cz);
    upperBlock.castShadow = true;
    upperBlock.receiveShadow = true;
    bankGroup.add(upperBlock);
    this.cameraOccluders.push(upperBlock);

    // Grand Art Deco pilasters flanking the entrance
    for (const pz of [-9.5, -5.2, 5.2, 9.5]) {
      const pilaster = new THREE.Mesh(new THREE.BoxGeometry(0.9, totalH, 1.1), marbleWallMat);
      pilaster.position.set(frontX + 0.25, totalH * 0.5, cz + pz);
      pilaster.castShadow = true;
      bankGroup.add(pilaster);
    }

    const bankSignTex = createNeonSignTexture('NATIONAL BANK', {
      subtext: 'VICE CITY TREASURY',
      color: '#ffd86b',
      accentColor: '#3cf2ff',
    });
    const bankSignBack = new THREE.Mesh(new THREE.BoxGeometry(0.32, 2.8, 12.6), darkMarbleMat);
    bankSignBack.position.set(frontX + 0.16, 7.6, cz);
    const bankSign = new THREE.Mesh(
      new THREE.PlaneGeometry(12.2, 2.55),
      new THREE.MeshBasicMaterial({ map: bankSignTex })
    );
    bankSign.position.set(frontX + 0.34, 7.6, cz);
    bankSign.rotation.y = Math.PI / 2;
    bankGroup.add(bankSignBack, bankSign);

    // Ground floor perimeter walls (open 4.0m doorway facing +X onto Plaza)
    const wallCy = floorY + wallH * 0.5;
    this._registerWallBox(centerX - d * 0.5 + 0.4, wallCy, cz, 0.8, wallH, w, marbleWallMat, bankGroup, { occluder: true });
    this._registerWallBox(centerX, wallCy, cz - w * 0.5 + 0.4, d, wallH, 0.8, marbleWallMat, bankGroup, { occluder: true });
    this._registerWallBox(centerX, wallCy, cz + w * 0.5 - 0.4, d, wallH, 0.8, marbleWallMat, bankGroup, { occluder: true });

    const sideSpan = (w - doorWidth) * 0.5;
    this._registerWallBox(frontX - 0.35, wallCy, cz - doorWidth * 0.5 - sideSpan * 0.5, 0.7, wallH, sideSpan, marbleWallMat, bankGroup);
    this._registerWallBox(frontX - 0.35, wallCy, cz + doorWidth * 0.5 + sideSpan * 0.5, 0.7, wallH, sideSpan, marbleWallMat, bankGroup);

    const transom = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.0, doorWidth), marbleWallMat);
    transom.position.set(frontX - 0.35, ceilY - 0.5, cz);
    bankGroup.add(transom);

    this._buildOpenDoubleGlassDoor(frontX - 0.05, floorY, cz, doorWidth, wallH - 1.0, bankGroup, 1);

    // Teller Counter along south-west interior
    this._registerWallBox(centerX - 2.8, floorY + 0.58, cz + 4.8, 1.4, 1.16, 8.8, darkMarbleMat, bankGroup, { castShadow: false });
    const brassRail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.55, 8.6), brassMat);
    brassRail.position.set(centerX - 2.25, floorY + 1.44, cz + 4.8);
    bankGroup.add(brassRail);

    // Glowing Circular Stainless Vault Door on rear west wall
    const vaultFrame = new THREE.Mesh(
      new THREE.CylinderGeometry(1.75, 1.75, 0.35, 24),
      new THREE.MeshStandardMaterial({ color: '#9ba6b4', roughness: 0.25, metalness: 0.88 })
    );
    vaultFrame.rotation.z = Math.PI / 2;
    vaultFrame.position.set(centerX - d * 0.5 + 0.92, floorY + 2.1, cz);
    bankGroup.add(vaultFrame);

    this._vaultRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.48, 0.065, 8, 32),
      new THREE.MeshBasicMaterial({ color: new THREE.Color('#3cf2ff').multiplyScalar(1.25) })
    );
    this._vaultRing.rotation.y = Math.PI / 2;
    this._vaultRing.position.set(centerX - d * 0.5 + 1.12, floorY + 2.1, cz);
    bankGroup.add(this._vaultRing);

    const vaultWheel = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.05, 8, 16), brassMat);
    vaultWheel.rotation.y = Math.PI / 2;
    vaultWheel.position.set(centerX - d * 0.5 + 1.18, floorY + 2.1, cz);
    bankGroup.add(vaultWheel);

    // Interactive ATM Terminals along north interior wall
    const atmBodyMat = new THREE.MeshStandardMaterial({ color: '#1b2230', roughness: 0.4, metalness: 0.6 });
    const atmScreenMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#3cf2ff').multiplyScalar(1.25) });

    for (const [idx, ax] of [centerX - 1.4, centerX + 1.2].entries()) {
      const az = cz - 9.2;
      this._registerWallBox(ax, floorY + 0.9, az, 0.95, 1.8, 0.72, atmBodyMat, bankGroup, { castShadow: false });
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.58, 0.42), atmScreenMat);
      screen.position.set(ax, floorY + 1.32, az + 0.37);
      bankGroup.add(screen);

      this.interactables.push({
        id: `bank_atm_${idx}`,
        x: ax,
        y: floorY,
        z: az + 1.25,
        radius: 2.35,
        cooldownMs: 25000,
        lastUsedAt: -99999,
        prompt: '[E] ATM Terminal · Claim $500 Bonus / Deposit',
        onUse: ({ onCreditsChange }) => {
          const item = this.interactables.find((it) => it.id === `bank_atm_${idx}`);
          const now = performance.now();
          if (item && now - item.lastUsedAt < item.cooldownMs) {
            const secs = Math.ceil((item.cooldownMs - (now - item.lastUsedAt)) / 1000);
            this._showToast(`ATM PROCESSING · NEXT BONUS READY IN ${secs}s`, 'rgba(255,216,107,0.75)');
            return;
          }
          if (item) item.lastUsedAt = now;
          if (typeof onCreditsChange === 'function') onCreditsChange(500);
          if (typeof window !== 'undefined') {
            window.__viceCredits = (window.__viceCredits || 0) + 500;
            window.dispatchEvent(
              new CustomEvent('vice:credits-changed', {
                detail: { delta: 500, total: window.__viceCredits, reason: 'Vice City National Bank ATM' },
              })
            );
          }
          this._showToast('ATM DEPOSIT CONFIRMED · +$500 $ CREDITS', 'rgba(71,255,170,0.82)');
        },
      });
    }

    const bankLight = new THREE.PointLight('#fff0d4', 24, 24, 1.35);
    bankLight.position.set(centerX + 0.5, floorY + 3.6, cz);
    bankGroup.add(bankLight);
  }

  _triggerActiveInteraction() {
    if (!this._activePrompt) return;
    this._activePrompt.onUse?.(this._lastContext);
  }

  getWaypoints() {
    return [
      { id: 'bank', label: 'Vice City National Bank', x: -206.5, y: 0.16, z: 0 },
      { id: 'club_vice', label: 'Club Vice', x: WORLD.hotelFrontX + 2.0, y: WORLD.curbHeight, z: 102 },
      { id: 'safehouse', label: 'Safehouse Lobby', x: WORLD.hotelFrontX + 2.0, y: WORLD.curbHeight, z: -16 },
      { id: 'pier2', label: 'Pier 2 · Vice Harbor', x: 105, y: 0.42, z: -195 },
      { id: 'plaza', label: 'Downtown Plaza Fountain', x: -172, y: 0.16, z: 0 },
    ];
  }

  update(dt, elapsed, context = {}) {
    this._lastContext = context || {};
    const playerPos = context?.playerPos || null;

    // Animate Club Vice neon dancefloor & lights
    for (let i = 0; i < this._danceTiles.length; i++) {
      const t = this._danceTiles[i];
      const pulse = 0.65 + 0.55 * Math.sin(elapsed * 4.2 + t.phase);
      t.mat.color.copy(t.baseColor).multiplyScalar(pulse);
    }
    for (let i = 0; i < this._clubSpots.length; i++) {
      this._clubSpots[i].intensity = 18 + Math.sin(elapsed * 5.0 + i * 2.4) * 6;
    }

    if (this._vaultRing) {
      this._vaultRing.rotation.z = elapsed * 0.6;
    }

    // Proximity prompt & Safehouse wanted cooldown zone
    let bestItem = null;
    let bestDist = Infinity;

    if (playerPos && !context?.inVehicle) {
      for (const item of this.interactables) {
        const dx = playerPos.x - item.x;
        const dz = playerPos.z - item.z;
        const dy = Math.abs(playerPos.y - item.y);
        const dist = Math.hypot(dx, dz);
        if (dy < 2.2 && dist <= item.radius && dist < bestDist) {
          bestDist = dist;
          bestItem = item;
        }
      }

      // Check Safehouse wanted cooldown zone
      let inSafehouse = false;
      for (const z of this.zones) {
        if (
          z.id === 'safehouse_cooldown' &&
          playerPos.x >= z.minX &&
          playerPos.x <= z.maxX &&
          playerPos.z >= z.minZ &&
          playerPos.z <= z.maxZ
        ) {
          inSafehouse = true;
          break;
        }
      }

      if (inSafehouse) {
        this._safehouseCooldownAccum += dt;
        if (this._safehouseCooldownAccum >= 1.0) {
          this._safehouseCooldownAccum = 0;
          if (typeof context?.onWantedCooldown === 'function') {
            context.onWantedCooldown(1);
          }
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('vice:safehouse-cooldown', { detail: { active: true } }));
          }
        }
        if (!bestItem && this._promptEl) {
          this._promptEl.textContent = 'SAFEHOUSE · WANTED LEVEL COOLDOWN ZONE';
          this._promptEl.style.borderColor = 'rgba(71,255,170,0.55)';
          this._promptEl.style.opacity = '1';
        }
      } else {
        this._safehouseCooldownAccum = 0;
      }

      if (bestItem) {
        this._activePrompt = bestItem;
        if (this._promptEl) {
          this._promptEl.textContent = bestItem.prompt;
          this._promptEl.style.borderColor = 'rgba(60,242,255,0.55)';
          this._promptEl.style.opacity = '1';
        }
      } else {
        this._activePrompt = null;
        if (!inSafehouse && this._promptEl) {
          this._promptEl.style.opacity = '0';
        }
      }
    } else {
      this._activePrompt = null;
      if (this._promptEl) this._promptEl.style.opacity = '0';
    }

    if (this._toastTimer > 0) {
      this._toastTimer -= dt;
      if (this._toastTimer <= 0 && this._toastEl) {
        this._toastEl.style.opacity = '0';
      }
    }
  }

  dispose() {
    if (typeof window !== 'undefined' && this._onKeyDown) {
      window.removeEventListener('keydown', this._onKeyDown);
    }
    this._promptEl?.remove();
    this._toastEl?.remove();
    this.group.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        mats.forEach((m) => m.dispose());
      }
    });
    this.scene.remove(this.group);
  }
}