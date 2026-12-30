import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { WORLD } from './WorldLayout.js';
import { createNeonSignTexture, createStuccoTextures } from './ProceduralTextures.js';

const SAFEHOUSE_OUTFIT_PALETTES = [
  { name: 'Miami Sunset', primary: '#ff5e96', secondary: '#24e6ff', accent: '#f7eee8' },
  { name: 'Ocean Linen', primary: '#49d6c8', secondary: '#f4ece2', accent: '#1d3549' },
  { name: 'Midnight Neon', primary: '#1f2538', secondary: '#a84dff', accent: '#3cf2ff' },
  { name: 'Coral Riviera', primary: '#ff8a5b', secondary: '#ffe1a8', accent: '#2c2538' },
  { name: 'Starlight Silk', primary: '#f2e8ff', secondary: '#ff4eb8', accent: '#1b1d2b' },
];

const DINER_MENU_DISHES = [
  // Starters
  { id: 'd1', name: 'Crispy Calamari Rings', category: 'Starters', price: 14, prepTime: 2.2, hp: 18, armor: 0, stamina: 10, desc: 'Golden-fried Atlantic squid with spicy key-lime aioli.' },
  { id: 'd2', name: 'Conch Fritters Basket', category: 'Starters', price: 16, prepTime: 2.4, hp: 22, armor: 4, stamina: 12, desc: 'Vice Keys crispy conch puffs with Scotch bonnet remoulade.' },
  { id: 'd3', name: 'Loaded Neon Nachos', category: 'Starters', price: 15, prepTime: 2.0, hp: 24, armor: 5, stamina: 8, desc: 'Crisp tortillas piled with cheddar, jalapeño & slow-pulled pork.' },
  { id: 'd4', name: 'Garlic Mozzarella Knots', category: 'Starters', price: 11, prepTime: 1.6, hp: 15, armor: 0, stamina: 15, desc: 'Oven-baked brioche knots brushed in roasted garlic butter.' },
  // Seafood
  { id: 'd5', name: 'Grilled Mahi-Mahi Tacos', category: 'Seafood', price: 24, prepTime: 3.0, hp: 36, armor: 8, stamina: 22, desc: 'Blackened local mahi with mango slaw and avocado crema.' },
  { id: 'd6', name: 'Vice Harbor Lobster Roll', category: 'Seafood', price: 34, prepTime: 3.5, hp: 48, armor: 12, stamina: 25, desc: 'Warm butter-poached lobster knuckle on toasted split-top roll.' },
  { id: 'd7', name: 'Coconut Shrimp Platter', category: 'Seafood', price: 26, prepTime: 2.8, hp: 34, armor: 6, stamina: 20, desc: 'Jumbo gulf shrimp crusted in sweet coconut with citrus chili dip.' },
  { id: 'd8', name: 'Pan-Seared Red Snapper', category: 'Seafood', price: 32, prepTime: 3.6, hp: 46, armor: 10, stamina: 24, desc: 'Crispy-skin Atlantic snapper over saffron rice & grilled lemon.' },
  // Steaks & Burgers
  { id: 'd9', name: 'Ocean Drive Double Smash', category: 'Steaks/Burgers', price: 22, prepTime: 2.6, hp: 42, armor: 10, stamina: 18, desc: 'Two seared prime patties, American cheese & Vice secret sauce.' },
  { id: 'd10', name: 'Neon Prime Ribeye (14oz)', category: 'Steaks/Burgers', price: 46, prepTime: 4.2, hp: 70, armor: 22, stamina: 30, desc: 'Char-grilled USDA prime ribeye with herb compound butter.' },
  { id: 'd11', name: 'BBQ Bacon Pit Burger', category: 'Steaks/Burgers', price: 25, prepTime: 2.8, hp: 45, armor: 12, stamina: 16, desc: 'Thick-cut smoked bacon, crispy onion strings & bourbon glaze.' },
  { id: 'd12', name: 'Sizzling Skirt Steak Fajitas', category: 'Steaks/Burgers', price: 36, prepTime: 3.6, hp: 55, armor: 16, stamina: 26, desc: 'Marinated churrasco strips on smoking cast iron with peppers.' },
  // Cuban Classics
  { id: 'd13', name: 'Calle Ocho Cubano Press', category: 'Cuban Classics', price: 19, prepTime: 2.4, hp: 38, armor: 10, stamina: 24, desc: 'Mojo roast pork, glazed ham, Swiss & pickles on pressed Cuban bread.' },
  { id: 'd14', name: 'Ropa Vieja & Plantains', category: 'Cuban Classics', price: 27, prepTime: 3.2, hp: 50, armor: 14, stamina: 25, desc: 'Slow-braised shredded flank steak with sweet maduros & black beans.' },
  { id: 'd15', name: 'Medianoche Midnight Melt', category: 'Cuban Classics', price: 20, prepTime: 2.3, hp: 36, armor: 8, stamina: 22, desc: 'Sweet egg-bread pressed sandwich layered with garlic mojo pork.' },
  { id: 'd16', name: 'Empanada Trio Supreme', category: 'Cuban Classics', price: 17, prepTime: 2.1, hp: 30, armor: 6, stamina: 20, desc: 'Spiced beef picadillo, chicken sofrito & queso blanco pastries.' },
  // Desserts
  { id: 'd17', name: 'Key Lime Skyscraper Pie', category: 'Desserts', price: 13, prepTime: 1.5, hp: 20, armor: 0, stamina: 28, desc: 'Tart Florida Key lime custard in graham crust with whipped cream.' },
  { id: 'd18', name: 'Guava Cream Cheese Flan', category: 'Desserts', price: 14, prepTime: 1.6, hp: 22, armor: 0, stamina: 30, desc: 'Silky caramel custard infused with tropical Miami guava glaze.' },
  // Drinks
  { id: 'd19', name: 'Cafecito Turbo Espresso', category: 'Drinks', price: 8, prepTime: 1.2, hp: 12, armor: 0, stamina: 45, desc: 'Double-shot Cuban colada whipped with raw cane sugar foam.' },
  { id: 'd20', name: 'Sunset Mango Shake', category: 'Drinks', price: 11, prepTime: 1.4, hp: 18, armor: 4, stamina: 36, desc: 'Chilled Alphonso mango blended with vanilla bean cream & lime zest.' },
];

const AMMU_NATION_CATALOG = [
  { id: 'knuckles', name: 'Heavy Fists / Brass Knuckles', type: 'melee', price: 150, damage: 35, desc: 'Reinforced solid brass knuckles for devastating close-quarters brawls.' },
  { id: 'pistol9', name: '9mm Tactical Pistol', type: 'weapon', price: 450, ammo: 60, damage: 28, desc: 'Reliable polymer-frame 9mm sidearm with tritium night sights.' },
  { id: 'shotgun', name: 'Pump-Action Shotgun', type: 'weapon', price: 950, ammo: 32, damage: 78, desc: '12-gauge combat pump shotgun built for tight indoor dominance.' },
  { id: 'carbine', name: 'Carbine Assault Rifle', type: 'weapon', price: 1850, ammo: 150, damage: 42, desc: 'Modular 5.56 tactical carbine with holographic reflex optic.' },
  { id: 'sniper', name: 'Sniper Rifle', type: 'weapon', price: 2900, ammo: 25, damage: 120, desc: 'Long-range precision bolt-action rifle with variable 8x scope.' },
  { id: 'armor', name: 'Kevlar Body Armor', type: 'armor', price: 600, armorRestore: 100, desc: 'Level IIIA ballistic vest restoring full 100% Armor protection.' },
  { id: 'fullammo', name: 'Full Ammo', type: 'ammo', price: 300, desc: 'Tops up reserve ammunition across every owned firearm.' },
];

// Globally shared ATM & Vault Heist cooldown timestamps across all terminals
const GLOBAL_BANK_COOLDOWNS = {
  atmLastUsedAt: -999999,
  heistLastAt: -999999,
};

/**
 * Builds 5 richly furnished, multi-room walk-in ground-floor interiors (plus Club Vice)
 * relocated cleanly outside hotel footprints and road lanes so every doorway is 100% unobstructed:
 * 1. Vice Ocean Diner & Grill (Boardwalk East x=24..44, z=36, door at x=24 facing West)
 * 2. Sunburst Laundromat (Midtown Clear Lot x=-96..-76, z=34, door at x=-76 facing East)
 * 3. Starlight Safehouse Mansion (Midtown Clear Lot x=-98..-74, z=-36, door at x=-74 facing East)
 * 4. Vice City National Bank (Downtown Plaza North x=-193..-171, z=-40, door at z=-30 facing South onto Plaza)
 * 5. Ammu-Nation Gun Store & Range (Downtown Plaza South x=-193..-171, z=40, door at z=30 facing North onto Plaza)
 * 6. Club Vice (Boardwalk East x=24..44, z=-40, door at x=24 facing West)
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

    // Guard against duplicate instantiation on the same scene
    if (this.scene.userData.__interiorBuilderInstance && this.scene.userData.__interiorBuilderInstance !== this) {
      this.scene.userData.__interiorBuilderInstance.dispose();
    }
    this.scene.userData.__interiorBuilderInstance = this;

    this.group = new THREE.Group();
    this.group.name = 'EnterableInteriors';
    this.scene.add(this.group);

    this.cameraOccluders = [];
    this.interactables = [];
    this.zones = [];

    this._built = {
      diner: false,
      laundromat: false,
      ammunation: false,
      bank: false,
      safehouse: false,
      club: false,
    };
    this._isDisposed = false;

    // Animated registries
    this._staffNpcs = [];
    this._washerDrums = [];
    this._rangeTargets = [];
    this._danceTiles = [];
    this._clubSpots = [];
    this._vaultRing = null;

    // Diner live kitchen & serving state (reused Object3D for steam)
    this._dinerSteamMesh = null;
    this._dinerSteamData = [];
    this._steamDummy = new THREE.Object3D();
    this._dinerMealGroup = null;
    this._dinerMealVisuals = [];
    this._dinerActiveOrder = null;
    this._dinerCookIntensity = 0;
    this._dinerOrigin = null;
    this._dinerFloorY = WORLD.curbHeight;

    // Laundromat origin for spatial wash audio
    this._laundryOrigin = null;

    // Safehouse Live 3D TV state (throttled 12 FPS)
    this._tvCanvas = null;
    this._tvCtx = null;
    this._tvTex = null;
    this._tvChannel = 0;
    this._tvOrigin = null;
    this._tvAnimAccum = 0;

    // Player & HUD state
    this._outfitIndex = 0;
    this._activePrompt = null;
    this._promptEl = null;
    this._toastEl = null;
    this._toastTimer = 0;
    this._modalOverlay = null;
    this._modalOpen = false;
    this._safehouseCooldownAccum = 0;
    this._lastContext = {};
    this._disposablesTextures = [];

    // Audio engine
    this._audioCtx = null;
    this._sizzleGain = null;
    this._laundryGain = null;
    this._tvGain = null;
    this._tvOsc = null;

    this._onKeyDown = (e) => {
      this._ensureAudioUnlocked();
      if (this._modalOpen) {
        if (e.code === 'Escape') {
          e.preventDefault();
          this._closeModal();
        }
        return;
      }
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

  _trackTexture(tex) {
    if (tex) this._disposablesTextures.push(tex);
    return tex;
  }

  _ensureAudioUnlocked() {
    if (typeof window === 'undefined') return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!this._audioCtx) {
      try {
        this._audioCtx = new AudioCtx();
        this._setupSpatialLoops();
      } catch {
        return;
      }
    }
    if (this._audioCtx.state === 'suspended') {
      this._audioCtx.resume().catch(() => {});
    }
  }

  _setupSpatialLoops() {
    const ctx = this._audioCtx;
    if (!ctx) return;

    const sampleRate = ctx.sampleRate;
    const len = sampleRate * 2;
    const noiseBuf = ctx.createBuffer(1, len, sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    // 1. Diner Grill Sizzle
    const sizzleSrc = ctx.createBufferSource();
    sizzleSrc.buffer = noiseBuf;
    sizzleSrc.loop = true;
    const sizzleFilter = ctx.createBiquadFilter();
    sizzleFilter.type = 'bandpass';
    sizzleFilter.frequency.value = 4200;
    sizzleFilter.Q.value = 0.85;
    this._sizzleGain = ctx.createGain();
    this._sizzleGain.gain.value = 0;
    sizzleSrc.connect(sizzleFilter);
    sizzleFilter.connect(this._sizzleGain);
    this._sizzleGain.connect(ctx.destination);
    sizzleSrc.start();

    // 2. Laundromat Mechanical Wash
    const washSrc = ctx.createBufferSource();
    washSrc.buffer = noiseBuf;
    washSrc.loop = true;
    const washFilter = ctx.createBiquadFilter();
    washFilter.type = 'lowpass';
    washFilter.frequency.value = 260;
    this._laundryGain = ctx.createGain();
    this._laundryGain.gain.value = 0;
    washSrc.connect(washFilter);
    washFilter.connect(this._laundryGain);
    this._laundryGain.connect(ctx.destination);
    washSrc.start();

    // 3. Safehouse TV Synth
    const tvOsc = ctx.createOscillator();
    tvOsc.type = 'triangle';
    tvOsc.frequency.value = 180;
    const tvFilter = ctx.createBiquadFilter();
    tvFilter.type = 'lowpass';
    tvFilter.frequency.value = 480;
    this._tvGain = ctx.createGain();
    this._tvGain.gain.value = 0;
    tvOsc.connect(tvFilter);
    tvFilter.connect(this._tvGain);
    this._tvGain.connect(ctx.destination);
    tvOsc.start();
    this._tvOsc = tvOsc;
  }

  _playEffectTone(freqs = [523.25, 659.25], duration = 0.16, type = 'triangle', volume = 0.08) {
    this._ensureAudioUnlocked();
    const ctx = this._audioCtx;
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(f, now + idx * 0.06);
      gain.gain.setValueAtTime(volume, now + idx * 0.06);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.06 + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.06);
      osc.stop(now + idx * 0.06 + duration + 0.02);
    });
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
      'background:rgba(12,16,28,0.82)',
      'backdrop-filter:blur(8px)',
      'border:1px solid rgba(60,242,255,0.45)',
      'color:#f4f8ff',
      'font:600 13px/1.25 system-ui,-apple-system,sans-serif',
      'letter-spacing:0.04em',
      'pointer-events:none',
      'opacity:0',
      'transition:opacity 0.18s ease',
      'z-index:1200',
      'box-shadow:0 6px 20px rgba(0,0,0,0.38)',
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
      'background:rgba(12,16,28,0.88)',
      'backdrop-filter:blur(8px)',
      'border:1px solid rgba(255,108,184,0.55)',
      'color:#ffffff',
      'font:600 13px/1.3 system-ui,-apple-system,sans-serif',
      'letter-spacing:0.03em',
      'pointer-events:none',
      'opacity:0',
      'transition:opacity 0.22s ease',
      'z-index:1205',
      'max-width:520px',
      'text-align:center',
    ].join(';');
    document.body.appendChild(toast);
    this._toastEl = toast;
  }

  _showToast(msg, borderColor = 'rgba(60,242,255,0.65)') {
    if (this._toastEl) {
      this._toastEl.textContent = msg;
      this._toastEl.style.borderColor = borderColor;
      this._toastEl.style.opacity = '1';
      this._toastTimer = 3.6;
    }
    this._emitEvent('vice:hud-toast', { message: msg });
  }

  _emitEvent(name, detail) {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(name, { detail }));
    }
  }

  _openModal(title, subtitle, bodyRenderer, accentColor = '#3cf2ff') {
    if (typeof document === 'undefined') return;
    this._closeModal();

    const overlay = document.createElement('div');
    overlay.style.cssText = [
      'position:fixed',
      'inset:0',
      'background:rgba(7,10,18,0.72)',
      'backdrop-filter:blur(8px)',
      'display:flex',
      'align-items:center',
      'justify-content:center',
      'z-index:1500',
      'font-family:system-ui,-apple-system,sans-serif',
      'color:#f4f8ff',
    ].join(';');

    const card = document.createElement('div');
    card.style.cssText = [
      'width:min(860px,92vw)',
      'max-height:84vh',
      'display:flex',
      'flex-direction:column',
      'border-radius:16px',
      'background:linear-gradient(165deg,rgba(18,22,36,0.97),rgba(11,14,24,0.98))',
      `border:1px solid ${accentColor}`,
      'box-shadow:0 24px 64px rgba(0,0,0,0.6)',
      'overflow:hidden',
    ].join(';');

    const header = document.createElement('div');
    header.style.cssText = [
      'display:flex',
      'align-items:center',
      'justify-content:space-between',
      'padding:16px 22px',
      'border-bottom:1px solid rgba(255,255,255,0.1)',
      'background:rgba(255,255,255,0.03)',
    ].join(';');

    const titleWrap = document.createElement('div');
    const h2 = document.createElement('div');
    h2.textContent = title;
    h2.style.cssText = `font-size:19px;font-weight:800;letter-spacing:0.05em;color:${accentColor};`;
    const sub = document.createElement('div');
    sub.textContent = subtitle;
    sub.style.cssText = 'font-size:12px;color:rgba(225,235,255,0.72);margin-top:3px;';
    titleWrap.append(h2, sub);

    const rightControls = document.createElement('div');
    rightControls.style.cssText = 'display:flex;align-items:center;gap:14px;';
    const balEl = document.createElement('div');
    balEl.style.cssText = 'font-size:14px;font-weight:700;color:#74ffba;background:rgba(71,255,170,0.12);padding:6px 12px;border-radius:8px;border:1px solid rgba(71,255,170,0.35);';
    const refreshBal = () => {
      const cur = this._getCredits();
      balEl.textContent = `$ ${cur.toLocaleString()}`;
    };
    refreshBal();

    const closeBtn = document.createElement('button');
    closeBtn.textContent = 'CLOSE [ESC]';
    closeBtn.style.cssText = [
      'cursor:pointer',
      'padding:7px 13px',
      'border-radius:8px',
      'border:1px solid rgba(255,255,255,0.2)',
      'background:rgba(255,255,255,0.08)',
      'color:#ffffff',
      'font:700 12px/1 system-ui,sans-serif',
    ].join(';');
    closeBtn.onclick = () => this._closeModal();

    rightControls.append(balEl, closeBtn);
    header.append(titleWrap, rightControls);

    const body = document.createElement('div');
    body.style.cssText = 'padding:18px 22px;overflow-y:auto;flex:1;';
    bodyRenderer(body, refreshBal);

    card.append(header, body);
    overlay.appendChild(card);
    overlay.addEventListener('click', (ev) => {
      if (ev.target === overlay) this._closeModal();
    });

    document.body.appendChild(overlay);
    this._modalOverlay = overlay;
    this._modalOpen = true;
    if (typeof window !== 'undefined') window.__viceModalOpen = true;
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
  }

  _closeModal() {
    if (this._modalOverlay) {
      this._modalOverlay.remove();
      this._modalOverlay = null;
    }
    this._modalOpen = false;
    if (typeof window !== 'undefined') window.__viceModalOpen = false;
  }

  _adjustCredits(delta, reason) {
    if (typeof window === 'undefined') return 0;
    const current = typeof window.__viceCredits === 'number' ? window.__viceCredits : 1000;
    const next = Math.max(0, current + delta);
    window.__viceCredits = next;
    if (typeof this._lastContext?.onCreditsChange === 'function') {
      this._lastContext.onCreditsChange(delta, next);
    }
    this._emitEvent('vice:credits-changed', { delta, total: next, reason });
    return next;
  }

  _getCredits() {
    if (typeof window !== 'undefined' && typeof window.__viceCredits === 'number') {
      return window.__viceCredits;
    }
    return 1000;
  }

  _registerWallBox(cx, cy, cz, w, h, d, mat, parentGroup, { castShadow = true, occluder = false } = {}) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(cx, cy, cz);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    parentGroup.add(mesh);
    if (occluder) this.cameraOccluders.push(mesh);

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

  /**
   * Builds open double glass doors oriented along any cardinal direction ('+x', '-x', '+z', '-z').
   */
  _buildOpenDoubleGlassDoor(doorX, floorY, doorZ, doorWidth, doorHeight, parentGroup, orientation = '+x') {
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
    const isX = orientation === '+x' || orientation === '-x';
    const faceDir = (orientation === '-x' || orientation === '-z') ? -1 : 1;

    if (isX) {
      const lintel = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.28, doorWidth + 0.3), frameMat);
      lintel.position.set(doorX, floorY + doorHeight + 0.14, doorZ);
      parentGroup.add(lintel);

      for (const side of [-1, 1]) {
        const jamb = new THREE.Mesh(new THREE.BoxGeometry(0.24, doorHeight, 0.14), frameMat);
        jamb.position.set(doorX, floorY + doorHeight * 0.5, doorZ + side * halfOpen);
        parentGroup.add(jamb);

        const pivot = new THREE.Group();
        pivot.position.set(doorX, floorY, doorZ + side * (halfOpen - 0.06));
        pivot.rotation.y = side * faceDir * 1.32;

        const panel = new THREE.Mesh(new THREE.BoxGeometry(0.05, doorHeight - 0.08, leafW), glassMat);
        panel.position.set(0, (doorHeight - 0.08) * 0.5, -side * leafW * 0.5);
        pivot.add(panel);

        const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.65, 8), frameMat);
        handle.position.set(0.06 * faceDir, 1.12, -side * (leafW - 0.18));
        pivot.add(handle);

        parentGroup.add(pivot);
      }
    } else {
      const lintel = new THREE.Mesh(new THREE.BoxGeometry(doorWidth + 0.3, 0.28, 0.32), frameMat);
      lintel.position.set(doorX, floorY + doorHeight + 0.14, doorZ);
      parentGroup.add(lintel);

      for (const side of [-1, 1]) {
        const jamb = new THREE.Mesh(new THREE.BoxGeometry(0.14, doorHeight, 0.24), frameMat);
        jamb.position.set(doorX + side * halfOpen, floorY + doorHeight * 0.5, doorZ);
        parentGroup.add(jamb);

        const pivot = new THREE.Group();
        pivot.position.set(doorX + side * (halfOpen - 0.06), floorY, doorZ);
        pivot.rotation.y = -side * faceDir * 1.32;

        const panel = new THREE.Mesh(new THREE.BoxGeometry(leafW, doorHeight - 0.08, 0.05), glassMat);
        panel.position.set(-side * leafW * 0.5, (doorHeight - 0.08) * 0.5, 0);
        pivot.add(panel);

        const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.65, 8), frameMat);
        handle.position.set(-side * (leafW - 0.18), 1.12, 0.06 * faceDir);
        pivot.add(handle);

        parentGroup.add(pivot);
      }
    }
  }

  _createCheckerFloorTexture(colA = '#f3ede2', colB = '#1b2029', tiles = 8) {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    const step = 512 / tiles;
    for (let y = 0; y < tiles; y++) {
      for (let x = 0; x < tiles; x++) {
        ctx.fillStyle = (x + y) % 2 === 0 ? colA : colB;
        ctx.fillRect(x * step, y * step, step, step);
        ctx.strokeStyle = 'rgba(0,0,0,0.12)';
        ctx.strokeRect(x * step, y * step, step, step);
      }
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(3, 3);
    tex.anisotropy = this.maxAnisotropy;
    return this._trackTexture(tex);
  }

  _createAnimatedCharacter({
    shirtColor = '#ffffff',
    pantsColor = '#1e2430',
    skinColor = '#d49a74',
    hatColor = null,
    apronColor = null,
    propType = null,
  } = {}) {
    const root = new THREE.Group();
    const skinMat = new THREE.MeshStandardMaterial({ color: skinColor, roughness: 0.7 });
    const shirtMat = new THREE.MeshStandardMaterial({ color: shirtColor, roughness: 0.68 });
    const pantsMat = new THREE.MeshStandardMaterial({ color: pantsColor, roughness: 0.78 });
    const shoeMat = new THREE.MeshStandardMaterial({ color: '#14161c', roughness: 0.55 });

    const leftLeg = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.78, 0.18), pantsMat);
    leftLeg.position.set(-0.11, 0.42, 0);
    const rightLeg = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.78, 0.18), pantsMat);
    rightLeg.position.set(0.11, 0.42, 0);

    const leftShoe = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.1, 0.24), shoeMat);
    leftShoe.position.set(0, -0.38, 0.03);
    leftLeg.add(leftShoe);
    const rightShoe = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.1, 0.24), shoeMat);
    rightShoe.position.set(0, -0.38, 0.03);
    rightLeg.add(rightShoe);

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.58, 0.24), shirtMat);
    torso.position.set(0, 1.08, 0);

    if (apronColor) {
      const apron = new THREE.Mesh(
        new THREE.BoxGeometry(0.45, 0.68, 0.04),
        new THREE.MeshStandardMaterial({ color: apronColor, roughness: 0.65 })
      );
      apron.position.set(0, -0.06, 0.13);
      torso.add(apron);
    }

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.28, 0.26), skinMat);
    head.position.set(0, 1.54, 0);

    if (hatColor === 'chef') {
      const chefMat = new THREE.MeshStandardMaterial({ color: '#fafafa', roughness: 0.6 });
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.12, 12), chefMat);
      band.position.set(0, 0.16, 0);
      const puff = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 10), chefMat);
      puff.position.set(0, 0.28, 0);
      head.add(band, puff);
    } else if (hatColor) {
      const cap = new THREE.Mesh(
        new THREE.BoxGeometry(0.28, 0.1, 0.3),
        new THREE.MeshStandardMaterial({ color: hatColor, roughness: 0.6 })
      );
      cap.position.set(0, 0.14, 0.02);
      head.add(cap);
    }

    const leftArmPivot = new THREE.Group();
    leftArmPivot.position.set(-0.29, 1.32, 0);
    const leftArm = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.56, 0.14), shirtMat);
    leftArm.position.set(0, -0.24, 0);
    leftArmPivot.add(leftArm);

    const rightArmPivot = new THREE.Group();
    rightArmPivot.position.set(0.29, 1.32, 0);
    const rightArm = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.56, 0.14), shirtMat);
    rightArm.position.set(0, -0.24, 0);
    rightArmPivot.add(rightArm);

    if (propType === 'knife') {
      const knife = new THREE.Mesh(
        new THREE.BoxGeometry(0.03, 0.04, 0.28),
        new THREE.MeshStandardMaterial({ color: '#dce4ec', metalness: 0.85, roughness: 0.2 })
      );
      knife.position.set(0, -0.5, 0.15);
      rightArmPivot.add(knife);
    } else if (propType === 'spatula') {
      const handle = new THREE.Mesh(
        new THREE.BoxGeometry(0.03, 0.03, 0.24),
        new THREE.MeshStandardMaterial({ color: '#22262e', roughness: 0.5 })
      );
      handle.position.set(0, -0.5, 0.14);
      const blade = new THREE.Mesh(
        new THREE.BoxGeometry(0.1, 0.015, 0.12),
        new THREE.MeshStandardMaterial({ color: '#cfd8e3', metalness: 0.9, roughness: 0.2 })
      );
      blade.position.set(0, -0.5, 0.3);
      rightArmPivot.add(handle, blade);
    } else if (propType === 'basket') {
      const basket = new THREE.Mesh(
        new THREE.BoxGeometry(0.46, 0.26, 0.34),
        new THREE.MeshStandardMaterial({ color: '#45b8ff', roughness: 0.55 })
      );
      basket.position.set(0, 1.0, 0.34);
      const clothes = new THREE.Mesh(
        new THREE.BoxGeometry(0.4, 0.14, 0.28),
        new THREE.MeshStandardMaterial({ color: '#ff8ec6', roughness: 0.85 })
      );
      clothes.position.set(0, 1.12, 0.34);
      root.add(basket, clothes);
    }

    root.add(leftLeg, rightLeg, torso, head, leftArmPivot, rightArmPivot);
    root.traverse((o) => {
      if (o.isMesh) o.castShadow = true;
    });

    return { root, leftLeg, rightLeg, leftArmPivot, rightArmPivot, head, torso };
  }

  /**
   * 1. Vice Ocean Diner & Grill (Boardwalk East x=24..44, z=36)
   * Door opens cleanly West (-X) at x=24 directly onto the Oceanfront Boardwalk promenade.
   */
  buildViceOceanDiner() {
    if (this._built.diner || this._isDisposed) return;
    this._built.diner = true;

    const cz = 36;
    const d = 20;
    const w = 22;
    const frontX = 24.35;
    const centerX = frontX + d * 0.5; // 34.35
    const floorY = WORLD.curbHeight;
    const ceilY = 4.5;
    const wallH = ceilY - floorY;
    const doorWidth = 4.2;

    this._dinerFloorY = floorY;
    this._dinerOrigin = new THREE.Vector3(centerX + 5.0, floorY + 1.0, cz);

    const dinerGroup = new THREE.Group();
    dinerGroup.name = 'ViceOceanDinerInterior';
    this.group.add(dinerGroup);

    const exteriorMat = new THREE.MeshStandardMaterial({
      color: '#ffd9e6',
      map: this.stuccoTex.map,
      normalMap: this.stuccoTex.normalMap,
      roughness: 0.82,
    });
    const wallMat = new THREE.MeshStandardMaterial({ color: '#fff3ea', roughness: 0.72 });
    const chromeMat = new THREE.MeshStandardMaterial({ color: '#d7e0ea', roughness: 0.18, metalness: 0.9 });
    const steelMat = new THREE.MeshStandardMaterial({ color: '#a8b4c2', roughness: 0.25, metalness: 0.85 });
    const leatherMat = new THREE.MeshStandardMaterial({ color: '#c42138', roughness: 0.45 });
    const formicaMat = new THREE.MeshStandardMaterial({ color: '#f7f4ee', roughness: 0.22 });

    const checkerTex = this._createCheckerFloorTexture('#f3ece1', '#1b2029', 10);
    const floor = new THREE.Mesh(
      new THREE.BoxGeometry(d - 0.4, 0.18, w - 0.4),
      new THREE.MeshStandardMaterial({ map: checkerTex, roughness: 0.24, metalness: 0.08 })
    );
    floor.position.set(centerX, floorY - 0.07, cz);
    floor.receiveShadow = true;
    dinerGroup.add(floor);

    const entryApron = new THREE.Mesh(
      new THREE.BoxGeometry(3.2, 0.16, doorWidth + 2.6),
      new THREE.MeshStandardMaterial({ color: '#ede3d7', roughness: 0.45 })
    );
    entryApron.position.set(frontX - 1.6, floorY * 0.5, cz);
    entryApron.receiveShadow = true;
    dinerGroup.add(entryApron);

    const ceil = new THREE.Mesh(new THREE.BoxGeometry(d - 0.4, 0.24, w - 0.4), wallMat);
    ceil.position.set(centerX, ceilY - 0.12, cz);
    dinerGroup.add(ceil);

    // Perimeter walls: East back wall, North/South side walls, West front wall with open double doors
    const wallCy = floorY + wallH * 0.5;
    this._registerWallBox(centerX + d * 0.5 - 0.35, wallCy, cz, 0.7, wallH, w, exteriorMat, dinerGroup, { occluder: true });
    this._registerWallBox(centerX, wallCy, cz - w * 0.5 + 0.35, d, wallH, 0.7, exteriorMat, dinerGroup, { occluder: true });
    this._registerWallBox(centerX, wallCy, cz + w * 0.5 - 0.35, d, wallH, 0.7, exteriorMat, dinerGroup, { occluder: true });

    const sideSpan = (w - doorWidth) * 0.5;
    this._registerWallBox(frontX, wallCy, cz - doorWidth * 0.5 - sideSpan * 0.5, 0.7, wallH, sideSpan, exteriorMat, dinerGroup);
    this._registerWallBox(frontX, wallCy, cz + doorWidth * 0.5 + sideSpan * 0.5, 0.7, wallH, sideSpan, exteriorMat, dinerGroup);

    const transom = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.0, doorWidth), exteriorMat);
    transom.position.set(frontX, ceilY - 0.5, cz);
    dinerGroup.add(transom);

    this._buildOpenDoubleGlassDoor(frontX - 0.18, floorY, cz, doorWidth, wallH - 1.0, dinerGroup, '-x');

    const dinerSignTex = createNeonSignTexture('VICE OCEAN DINER', {
      subtext: 'OPEN 24H · LIVE GRILL',
      color: '#ff4eb8',
      accentColor: '#3cf2ff',
    });
    const extSign = new THREE.Mesh(new THREE.PlaneGeometry(8.6, 2.1), new THREE.MeshBasicMaterial({ map: dinerSignTex }));
    extSign.position.set(frontX - 0.42, ceilY + 0.4, cz);
    extSign.rotation.y = -Math.PI / 2;
    dinerGroup.add(extSign);

    // Red Leather Booths
    const boothPositions = [
      { x: centerX - 4.4, z: cz - 7.8 },
      { x: centerX, z: cz - 7.8 },
      { x: centerX + 4.4, z: cz - 7.8 },
      { x: centerX - 4.4, z: cz + 7.8 },
    ];
    for (const bp of boothPositions) {
      this._registerWallBox(bp.x - 1.15, floorY + 0.52, bp.z, 0.72, 1.04, 2.3, leatherMat, dinerGroup, { castShadow: false });
      this._registerWallBox(bp.x + 1.15, floorY + 0.52, bp.z, 0.72, 1.04, 2.3, leatherMat, dinerGroup, { castShadow: false });
      this._registerWallBox(bp.x, floorY + 0.39, bp.z, 1.25, 0.78, 2.1, formicaMat, dinerGroup, { castShadow: false });
      const tableTrim = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.06, 2.14), chromeMat);
      tableTrim.position.set(bp.x, floorY + 0.77, bp.z);
      dinerGroup.add(tableTrim);
    }

    // Wurlitzer Jukebox at NW interior corner
    const jbX = frontX + 2.2;
    const jbZ = cz + 8.4;
    this._registerWallBox(jbX, floorY + 0.95, jbZ, 1.1, 1.9, 1.2, new THREE.MeshStandardMaterial({ color: '#5c2618', roughness: 0.4 }), dinerGroup, { castShadow: false });
    const jbArch = new THREE.Mesh(
      new THREE.TorusGeometry(0.48, 0.07, 8, 20, Math.PI),
      new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff4eb8').multiplyScalar(1.3) })
    );
    jbArch.rotation.y = Math.PI / 2;
    jbArch.position.set(jbX + 0.56, floorY + 1.35, jbZ);
    const jbFace = new THREE.Mesh(
      new THREE.PlaneGeometry(0.85, 1.1),
      new THREE.MeshBasicMaterial({ color: new THREE.Color('#3cf2ff').multiplyScalar(1.15) })
    );
    jbFace.rotation.y = Math.PI / 2;
    jbFace.position.set(jbX + 0.56, floorY + 1.0, jbZ);
    dinerGroup.add(jbArch, jbFace);

    // Order Counter facing West door
    const counterX = centerX + 2.2;
    this._registerWallBox(counterX, floorY + 0.54, cz + 0.4, 1.2, 1.08, 10.0, leatherMat, dinerGroup, { castShadow: false });
    const counterTop = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.08, 10.2), formicaMat);
    counterTop.position.set(counterX - 0.05, floorY + 1.1, cz + 0.4);
    const counterChrome = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.08, 10.22), chromeMat);
    counterChrome.position.set(counterX - 0.77, floorY + 1.1, cz + 0.4);
    dinerGroup.add(counterTop, counterChrome);

    for (let s = -4; s <= 4; s += 2) {
      const stoolLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.18, 0.68, 10), chromeMat);
      stoolLeg.position.set(counterX - 1.35, floorY + 0.34, cz + 0.4 + s);
      const cushion = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.1, 12), leatherMat);
      cushion.position.set(counterX - 1.35, floorY + 0.72, cz + 0.4 + s);
      dinerGroup.add(stoolLeg, cushion);
    }

    // Menu Boards on East kitchen wall
    const menuTexA = createNeonSignTexture('VICE OCEAN MENU', {
      subtext: 'SEAFOOD · STEAKS · CUBAN CLASSICS',
      color: '#ffd86b',
      accentColor: '#3cf2ff',
    });
    const menuTexB = createNeonSignTexture('20 FRESH DISHES', {
      subtext: 'COOKED LIVE TO ORDER · [E] COUNTER',
      color: '#ff4eb8',
      accentColor: '#74ffba',
    });
    const boardA = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 1.4), new THREE.MeshBasicMaterial({ map: menuTexA }));
    boardA.position.set(centerX + d * 0.5 - 0.78, floorY + 3.0, cz - 2.6);
    boardA.rotation.y = -Math.PI / 2;
    const boardB = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 1.4), new THREE.MeshBasicMaterial({ map: menuTexB }));
    boardB.position.set(centerX + d * 0.5 - 0.78, floorY + 3.0, cz + 2.8);
    boardB.rotation.y = -Math.PI / 2;
    dinerGroup.add(boardA, boardB);

    // Live Kitchen (East side)
    const kitchenX = centerX + 5.8;
    this._registerWallBox(kitchenX, floorY + 0.5, cz - 2.5, 1.6, 1.0, 4.2, steelMat, dinerGroup, { castShadow: false });
    const board = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.05, 0.9), new THREE.MeshStandardMaterial({ color: '#e6c89c', roughness: 0.7 }));
    board.position.set(kitchenX - 0.25, floorY + 1.03, cz - 2.4);
    const veggie = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.08, 0.28), new THREE.MeshStandardMaterial({ color: '#47c962', roughness: 0.6 }));
    veggie.position.set(kitchenX - 0.25, floorY + 1.08, cz - 2.4);
    dinerGroup.add(board, veggie);

    this._registerWallBox(kitchenX, floorY + 0.5, cz + 3.0, 1.7, 1.0, 4.4, steelMat, dinerGroup, { castShadow: false });
    const grillPlate = new THREE.Mesh(
      new THREE.BoxGeometry(1.15, 0.06, 3.6),
      new THREE.MeshStandardMaterial({ color: '#1b1e24', roughness: 0.35, metalness: 0.75 })
    );
    grillPlate.position.set(kitchenX - 0.05, floorY + 1.03, cz + 3.0);
    const grillEmber = new THREE.Mesh(
      new THREE.PlaneGeometry(3.4, 0.95),
      new THREE.MeshBasicMaterial({ color: '#ff5d2e', transparent: true, opacity: 0.45 })
    );
    grillEmber.rotation.x = -Math.PI / 2;
    grillEmber.rotation.z = Math.PI / 2;
    grillEmber.position.set(kitchenX - 0.05, floorY + 1.07, cz + 3.0);
    const hood = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.75, 5.0), chromeMat);
    hood.position.set(kitchenX, floorY + 3.1, cz + 3.0);
    dinerGroup.add(grillPlate, grillEmber, hood);

    for (let p = -1; p <= 1; p++) {
      const patty = new THREE.Mesh(
        new THREE.CylinderGeometry(0.14, 0.14, 0.05, 10),
        new THREE.MeshStandardMaterial({ color: '#5c2d19', roughness: 0.6 })
      );
      patty.position.set(kitchenX - 0.1, floorY + 1.09, cz + 3.0 + p * 0.65);
      dinerGroup.add(patty);
    }

    const chef = this._createAnimatedCharacter({
      shirtColor: '#ffffff',
      pantsColor: '#252932',
      apronColor: '#ffffff',
      hatColor: 'chef',
      propType: 'knife',
    });
    chef.root.position.set(kitchenX + 1.15, floorY, cz - 2.4);
    chef.root.rotation.y = -Math.PI / 2;
    dinerGroup.add(chef.root);
    this._staffNpcs.push({ role: 'chef', char: chef, phase: 0.3 });

    const cook = this._createAnimatedCharacter({
      shirtColor: '#f4f6fa',
      pantsColor: '#1d222c',
      apronColor: '#c42138',
      hatColor: 'chef',
      propType: 'spatula',
    });
    cook.root.position.set(kitchenX + 1.15, floorY, cz + 3.0);
    cook.root.rotation.y = -Math.PI / 2;
    dinerGroup.add(cook.root);
    this._staffNpcs.push({ role: 'cook', char: cook, phase: 1.7 });

    // InstancedMesh rising steam particles (using reusable _steamDummy)
    const steamCount = 28;
    const steamGeo = new THREE.SphereGeometry(0.11, 7, 6);
    const steamMat = new THREE.MeshBasicMaterial({
      color: '#f2f7ff',
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    this._dinerSteamMesh = new THREE.InstancedMesh(steamGeo, steamMat, steamCount);
    this._dinerSteamMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    dinerGroup.add(this._dinerSteamMesh);

    this._dinerSteamData.length = 0;
    for (let i = 0; i < steamCount; i++) {
      this._dinerSteamData.push({
        baseX: kitchenX + (Math.random() - 0.5) * 0.7,
        baseZ: cz + 3.0 + (Math.random() - 0.5) * 2.4,
        yOffset: Math.random() * 1.9,
        speed: 0.55 + Math.random() * 0.45,
        swayPhase: Math.random() * Math.PI * 2,
      });
    }

    this._dinerMealGroup = new THREE.Group();
    this._dinerMealGroup.position.set(centerX - 4.4, floorY + 0.8, cz - 7.8);
    this._dinerMealGroup.visible = false;
    const plate = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.18, 0.04, 16),
      new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.15 })
    );
    const entree = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, 0.1, 0.18),
      new THREE.MeshStandardMaterial({ color: '#c46a32', roughness: 0.6 })
    );
    entree.position.set(-0.04, 0.07, 0);
    const drinkGlass = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.045, 0.18, 10),
      new THREE.MeshStandardMaterial({ color: '#45e6ff', roughness: 0.1, transparent: true, opacity: 0.85 })
    );
    drinkGlass.position.set(0.28, 0.09, -0.14);
    this._dinerMealGroup.add(plate, entree, drinkGlass);
    dinerGroup.add(this._dinerMealGroup);
    this._dinerMealVisuals = [entree, drinkGlass];

    const dinerLightA = new THREE.PointLight('#ffe0b8', 22, 24, 1.35);
    dinerLightA.position.set(centerX - 2.5, floorY + 3.5, cz);
    const dinerLightB = new THREE.PointLight('#ff9bd2', 16, 20, 1.4);
    dinerLightB.position.set(centerX + 4.5, floorY + 3.5, cz + 1.0);
    dinerGroup.add(dinerLightA, dinerLightB);

    this.interactables.push({
      id: 'diner_order_counter',
      x: counterX - 1.6,
      y: floorY,
      z: cz + 0.4,
      radius: 3.1,
      prompt: '[E] Vice Ocean Diner · Open 20-Dish Interactive Menu',
      onUse: () => this._openDinerMenuModal(),
    });
  }

  _openDinerMenuModal() {
    this._openModal(
      'VICE OCEAN DINER & GRILL — LIVE KITCHEN MENU',
      '20 Signature Dishes · Freshly Prepared Over Our Sizzling Flat-Top Grill',
      (body, refreshBal) => {
        const categories = ['All', 'Starters', 'Seafood', 'Steaks/Burgers', 'Cuban Classics', 'Desserts', 'Drinks'];
        let activeCat = 'All';

        const filterRow = document.createElement('div');
        filterRow.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px;margin-bottom:14px;';

        const grid = document.createElement('div');
        grid.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fill,minmax(245px,1fr));gap:12px;';

        const renderDishes = () => {
          grid.innerHTML = '';
          const list = activeCat === 'All'
            ? DINER_MENU_DISHES
            : DINER_MENU_DISHES.filter((d) => d.category === activeCat);

          for (const dish of list) {
            const card = document.createElement('div');
            card.style.cssText = [
              'padding:12px',
              'border-radius:11px',
              'background:rgba(255,255,255,0.04)',
              'border:1px solid rgba(255,255,255,0.12)',
              'display:flex',
              'flex-direction:column',
              'justify-content:space-between',
              'gap:8px',
            ].join(';');

            const top = document.createElement('div');
            top.innerHTML = `
              <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
                <strong style="font-size:14px;color:#fff;">${dish.name}</strong>
                <span style="font-weight:800;color:#74ffba;white-space:nowrap;">$${dish.price}</span>
              </div>
              <div style="font-size:11px;color:#ff8ec6;font-weight:700;margin-top:2px;">${dish.category} · Prep ${dish.prepTime.toFixed(1)}s</div>
              <div style="font-size:12px;color:rgba(225,235,255,0.75);margin-top:6px;line-height:1.35;">${dish.desc}</div>
            `;

            const stats = document.createElement('div');
            stats.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;font-size:11px;';
            stats.innerHTML = `
              <span style="padding:2px 7px;border-radius:99px;background:rgba(71,255,170,0.15);color:#74ffba;">+${dish.hp} HP</span>
              ${dish.armor > 0 ? `<span style="padding:2px 7px;border-radius:99px;background:rgba(60,242,255,0.16);color:#60f0ff;">+${dish.armor} Armor</span>` : ''}
              <span style="padding:2px 7px;border-radius:99px;background:rgba(255,207,72,0.16);color:#ffd86b;">+${dish.stamina} Stamina</span>
            `;

            const btn = document.createElement('button');
            btn.textContent = `ORDER · $${dish.price}`;
            btn.style.cssText = [
              'cursor:pointer',
              'width:100%',
              'padding:8px 10px',
              'border-radius:8px',
              'border:1px solid rgba(255,78,184,0.55)',
              'background:linear-gradient(90deg,rgba(255,78,184,0.28),rgba(60,242,255,0.22))',
              'color:#ffffff',
              'font:700 12px/1 system-ui,sans-serif',
            ].join(';');

            btn.onclick = () => {
              if (this._getCredits() < dish.price) {
                this._showToast(`INSUFFICIENT CREDITS FOR ${dish.name.toUpperCase()} ($${dish.price})`, 'rgba(255,95,95,0.85)');
                this._playEffectTone([220, 180], 0.18, 'sawtooth', 0.07);
                return;
              }
              this._adjustCredits(-dish.price, `Diner Order: ${dish.name}`);
              refreshBal();
              this._startDinerOrder(dish);
              this._closeModal();
            };

            card.append(top, stats, btn);
            grid.appendChild(card);
          }
        };

        for (const cat of categories) {
          const tab = document.createElement('button');
          tab.textContent = cat;
          tab.style.cssText = [
            'cursor:pointer',
            'padding:6px 12px',
            'border-radius:999px',
            'font:700 12px/1 system-ui,sans-serif',
            cat === activeCat
              ? 'border:1px solid #ff4eb8;background:rgba(255,78,184,0.28);color:#fff;'
              : 'border:1px solid rgba(255,255,255,0.16);background:rgba(255,255,255,0.05);color:rgba(240,245,255,0.75);',
          ].join(';');
          tab.onclick = () => {
            activeCat = cat;
            Array.from(filterRow.children).forEach((el, idx) => {
              const c = categories[idx];
              el.style.border = c === activeCat ? '1px solid #ff4eb8' : '1px solid rgba(255,255,255,0.16)';
              el.style.background = c === activeCat ? 'rgba(255,78,184,0.28)' : 'rgba(255,255,255,0.05)';
              el.style.color = c === activeCat ? '#fff' : 'rgba(240,245,255,0.75)';
            });
            renderDishes();
          };
          filterRow.appendChild(tab);
        }

        renderDishes();
        body.append(filterRow, grid);
      },
      '#ff4eb8'
    );
  }

  _startDinerOrder(dish) {
    this._dinerActiveOrder = {
      dish,
      phase: 'cooking',
      timer: dish.prepTime,
      eatDuration: 2.8,
    };
    this._dinerCookIntensity = 1.0;
    if (this._dinerMealGroup) this._dinerMealGroup.visible = false;
    this._playEffectTone([523.25, 659.25, 783.99], 0.16);
    this._showToast(`CHEF COOKING: ${dish.name.toUpperCase()} (${dish.prepTime.toFixed(1)}s)...`, 'rgba(255,207,72,0.85)');
  }

  _completeDinerOrder(dish) {
    this._playEffectTone([587.33, 880, 1174.66], 0.2);
    const stats = typeof window !== 'undefined' ? (window.__viceStats || { hp: 100, armor: 0, stamina: 100 }) : {};
    stats.hp = Math.min(100, (stats.hp ?? 80) + dish.hp);
    stats.armor = Math.min(100, (stats.armor ?? 0) + dish.armor);
    stats.stamina = Math.min(150, (stats.stamina ?? 100) + dish.stamina);

    if (typeof window !== 'undefined') {
      window.__viceStats = stats;
    }
    this._emitEvent('vice:meal-consumed', { dish, stats });

    if (typeof this._lastContext?.onHeal === 'function') {
      this._lastContext.onHeal(dish.hp, dish.armor, dish.stamina);
    }
    if (typeof this._lastContext?.playerController?.applySpeedBoost === 'function' && dish.stamina >= 25) {
      this._lastContext.playerController.applySpeedBoost(1.15, 30);
    }

    this._showToast(
      `ENJOYED ${dish.name.toUpperCase()} · +${dish.hp} HP${dish.armor ? ` · +${dish.armor} ARMOR` : ''} · +${dish.stamina} STAMINA`,
      'rgba(71,255,170,0.88)'
    );
  }

  /**
   * 2. Sunburst Laundromat & Washing Center (Midtown Open Lot x=-96..-76, z=34)
   * Door opens cleanly East (+X) at x=-76 onto Midtown open walkway.
   */
  buildSunburstLaundromat() {
    if (this._built.laundromat || this._isDisposed) return;
    this._built.laundromat = true;

    const cz = 34;
    const d = 20;
    const w = 22;
    const frontX = -76.35;
    const centerX = frontX - d * 0.5; // -86.35
    const floorY = 0.08;
    const ceilY = 4.4;
    const wallH = ceilY - floorY;
    const doorWidth = 3.8;

    this._laundryOrigin = new THREE.Vector3(centerX, floorY + 1.0, cz);

    const laundryGroup = new THREE.Group();
    laundryGroup.name = 'SunburstLaundromatInterior';
    this.group.add(laundryGroup);

    const exteriorMat = new THREE.MeshStandardMaterial({
      color: '#ffe8b8',
      map: this.stuccoTex.map,
      normalMap: this.stuccoTex.normalMap,
      roughness: 0.84,
    });
    const wallMat = new THREE.MeshStandardMaterial({ color: '#eef7f8', roughness: 0.72 });
    const floorTex = this._createCheckerFloorTexture('#ffffff', '#8be0e8', 10);
    const floor = new THREE.Mesh(
      new THREE.BoxGeometry(d - 0.4, 0.18, w - 0.4),
      new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.28 })
    );
    floor.position.set(centerX, floorY - 0.07, cz);
    floor.receiveShadow = true;
    laundryGroup.add(floor);

    const entryApron = new THREE.Mesh(
      new THREE.BoxGeometry(3.0, 0.08, doorWidth + 2.4),
      new THREE.MeshStandardMaterial({ color: '#e6eff2', roughness: 0.45 })
    );
    entryApron.position.set(frontX + 1.5, floorY * 0.5, cz);
    entryApron.receiveShadow = true;
    laundryGroup.add(entryApron);

    const ceil = new THREE.Mesh(new THREE.BoxGeometry(d - 0.4, 0.24, w - 0.4), wallMat);
    ceil.position.set(centerX, ceilY - 0.12, cz);
    laundryGroup.add(ceil);

    const wallCy = floorY + wallH * 0.5;
    this._registerWallBox(centerX - d * 0.5 + 0.35, wallCy, cz, 0.7, wallH, w, wallMat, laundryGroup, { occluder: true });
    this._registerWallBox(centerX, wallCy, cz - w * 0.5 + 0.35, d, wallH, 0.7, wallMat, laundryGroup, { occluder: true });
    this._registerWallBox(centerX, wallCy, cz + w * 0.5 - 0.35, d, wallH, 0.7, wallMat, laundryGroup, { occluder: true });

    const sideSpan = (w - doorWidth) * 0.5;
    this._registerWallBox(frontX, wallCy, cz - doorWidth * 0.5 - sideSpan * 0.5, 0.7, wallH, sideSpan, exteriorMat, laundryGroup);
    this._registerWallBox(frontX, wallCy, cz + doorWidth * 0.5 + sideSpan * 0.5, 0.7, wallH, sideSpan, exteriorMat, laundryGroup);

    const transom = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.0, doorWidth), exteriorMat);
    transom.position.set(frontX, ceilY - 0.5, cz);
    laundryGroup.add(transom);

    this._buildOpenDoubleGlassDoor(frontX + 0.18, floorY, cz, doorWidth, wallH - 1.0, laundryGroup, '+x');

    const signTex = createNeonSignTexture('SUNBURST LAUNDRY', {
      subtext: 'WASH · DRY · FOLD · $25',
      color: '#ffcf48',
      accentColor: '#3cf2ff',
    });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(8.2, 2.0), new THREE.MeshBasicMaterial({ map: signTex }));
    sign.position.set(frontX + 0.42, ceilY + 0.35, cz);
    sign.rotation.y = Math.PI / 2;
    laundryGroup.add(sign);

    const drumCanvas = document.createElement('canvas');
    drumCanvas.width = 256;
    drumCanvas.height = 256;
    const dCtx = drumCanvas.getContext('2d');
    dCtx.fillStyle = '#53b8d8';
    dCtx.fillRect(0, 0, 256, 256);
    dCtx.fillStyle = 'rgba(255,255,255,0.88)';
    for (let i = 0; i < 16; i++) {
      const ang = (i / 16) * Math.PI * 2;
      const rad = 45 + (i % 3) * 26;
      dCtx.beginPath();
      dCtx.arc(128 + Math.cos(ang) * rad, 128 + Math.sin(ang) * rad, 18 + (i % 4) * 5, 0, Math.PI * 2);
      dCtx.fill();
    }
    dCtx.fillStyle = '#ff6cb8';
    dCtx.beginPath();
    dCtx.arc(165, 110, 24, 0, Math.PI * 2);
    dCtx.fill();
    const drumTex = this._trackTexture(new THREE.CanvasTexture(drumCanvas));

    const washerMat = new THREE.MeshStandardMaterial({ color: '#f5f7fa', roughness: 0.28, metalness: 0.2 });
    const bezelMat = new THREE.MeshStandardMaterial({ color: '#a8b5c4', roughness: 0.2, metalness: 0.85 });
    const drumMat = new THREE.MeshBasicMaterial({ map: drumTex });

    for (const side of [-1, 1]) {
      const mz = cz + side * (w * 0.5 - 1.35);
      for (let i = 0; i < 6; i++) {
        const mx = centerX - 5.8 + i * 2.15;
        this._registerWallBox(mx, floorY + 0.72, mz, 1.45, 1.44, 1.2, washerMat, laundryGroup, { castShadow: false });

        const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.06, 8, 20), bezelMat);
        bezel.position.set(mx, floorY + 0.68, mz - side * 0.62);
        laundryGroup.add(bezel);

        const drum = new THREE.Mesh(new THREE.CircleGeometry(0.38, 18), drumMat);
        drum.position.set(mx, floorY + 0.68, mz - side * 0.63);
        if (side > 0) drum.rotation.y = Math.PI;
        laundryGroup.add(drum);
        this._washerDrums.push({ mesh: drum, speed: (3.2 + (i % 3) * 1.1) * (side > 0 ? -1 : 1) });
      }
    }

    const tableMat = new THREE.MeshStandardMaterial({ color: '#e6eff2', roughness: 0.35 });
    for (const tz of [cz - 4.2, cz + 4.2]) {
      this._registerWallBox(centerX + 0.8, floorY + 0.48, tz, 4.4, 0.96, 1.35, tableMat, laundryGroup, { castShadow: false });
      const stack = new THREE.Mesh(
        new THREE.BoxGeometry(0.55, 0.24, 0.45),
        new THREE.MeshStandardMaterial({ color: tz < cz ? '#ff84b8' : '#58d6ff', roughness: 0.85 })
      );
      stack.position.set(centerX + 1.4, floorY + 1.08, tz);
      laundryGroup.add(stack);
    }

    const vendMat = new THREE.MeshStandardMaterial({ color: '#2b5876', roughness: 0.4, metalness: 0.45 });
    for (const vz of [cz - 2.4, cz + 2.4]) {
      this._registerWallBox(centerX - 8.6, floorY + 1.1, vz, 1.1, 2.2, 1.6, vendMat, laundryGroup, { castShadow: false });
      const vendGlow = new THREE.Mesh(
        new THREE.PlaneGeometry(1.2, 1.25),
        new THREE.MeshBasicMaterial({ color: new THREE.Color('#74ffba').multiplyScalar(1.1) })
      );
      vendGlow.rotation.y = Math.PI / 2;
      vendGlow.position.set(centerX - 8.03, floorY + 1.25, vz);
      laundryGroup.add(vendGlow);
    }

    const customerConfigs = [
      { role: 'laundry_walk', x: centerX + 3.2, z: cz - 1.5, shirt: '#ff6ca8', prop: 'basket', walkSpan: 3.4, axis: 'x' },
      { role: 'laundry_walk', x: centerX - 3.0, z: cz + 1.6, shirt: '#49d6c8', prop: 'basket', walkSpan: 2.8, axis: 'z' },
      { role: 'laundry_fold', x: centerX + 0.6, z: cz - 2.9, shirt: '#ffcf48', prop: null, rotY: Math.PI },
      { role: 'laundry_fold', x: centerX + 1.0, z: cz + 2.9, shirt: '#9b7aff', prop: null, rotY: 0 },
    ];
    for (const [idx, cfg] of customerConfigs.entries()) {
      const cust = this._createAnimatedCharacter({
        shirtColor: cfg.shirt,
        pantsColor: '#253142',
        propType: cfg.prop,
      });
      cust.root.position.set(cfg.x, floorY, cfg.z);
      if (typeof cfg.rotY === 'number') cust.root.rotation.y = cfg.rotY;
      laundryGroup.add(cust.root);
      this._staffNpcs.push({
        role: cfg.role,
        char: cust,
        baseX: cfg.x,
        baseZ: cfg.z,
        walkSpan: cfg.walkSpan || 0,
        axis: cfg.axis || 'x',
        phase: idx * 1.4,
      });
    }

    const laundryLight = new THREE.PointLight('#e8fbff', 24, 24, 1.35);
    laundryLight.position.set(centerX, floorY + 3.6, cz);
    laundryGroup.add(laundryLight);

    this.interactables.push({
      id: 'laundromat_wash_outfit',
      x: centerX - 6.8,
      y: floorY,
      z: cz,
      radius: 4.5,
      prompt: '[E] Wash & Press Outfit ($25) · Clean Grime & Boost Respect',
      onUse: () => {
        if (this._getCredits() < 25) {
          this._showToast('NEED $25 CREDITS TO RUN FULL WASH CYCLE', 'rgba(255,95,95,0.85)');
          return;
        }
        this._adjustCredits(-25, 'Sunburst Laundromat Wash');
        const respect = (typeof window !== 'undefined' ? window.__viceRespect || 0 : 0) + 15;
        if (typeof window !== 'undefined') {
          window.__viceGrimeLevel = 0;
          window.__viceRespect = respect;
        }
        this._emitEvent('vice:outfit-cleaned', { grime: 0, respect });
        this._emitEvent('vice:respect-changed', { delta: 15, total: respect });
        if (typeof this._lastContext?.onOutfitCleaned === 'function') {
          this._lastContext.onOutfitCleaned(respect);
        }
        this._playEffectTone([440, 554.37, 659.25], 0.22);
        this._showToast(`OUTFIT FRESHLY WASHED (-$25) · GRIME CLEARED · RESPECT +15 (${respect})`, 'rgba(116,255,186,0.9)');
      },
    });
  }

  /**
   * 3. Ammu-Nation Gun Store & Shooting Range (Downtown Plaza South x=-193..-171, z=40)
   * Door opens cleanly North (-Z) at z=30 directly onto the Downtown Plaza.
   */
  buildAmmuNation() {
    if (this._built.ammunation || this._isDisposed) return;
    this._built.ammunation = true;

    const frontZ = 30.35;
    const w = 22; // X span (-193 to -171)
    const d = 20; // Z depth (30.35 to 50.35)
    const centerX = -182.0;
    const cz = frontZ + d * 0.5; // 40.35
    const floorY = 0.16;
    const ceilY = 4.6;
    const wallH = ceilY - floorY;
    const doorWidth = 3.8;

    const ammuGroup = new THREE.Group();
    ammuGroup.name = 'AmmuNationInterior';
    this.group.add(ammuGroup);

    const extMat = new THREE.MeshStandardMaterial({
      color: '#d8ccb8',
      map: this.stuccoTex.map,
      normalMap: this.stuccoTex.normalMap,
      roughness: 0.78,
    });
    const wallMat = new THREE.MeshStandardMaterial({ color: '#2b2f38', roughness: 0.75 });
    const floorMat = new THREE.MeshStandardMaterial({ color: '#23262d', roughness: 0.45, metalness: 0.15 });
    const woodMat = new THREE.MeshStandardMaterial({ color: '#5c3c24', roughness: 0.55 });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: '#a8e8ff',
      roughness: 0.08,
      transparent: true,
      opacity: 0.36,
    });
    const gunMetalMat = new THREE.MeshStandardMaterial({ color: '#1b1e24', roughness: 0.3, metalness: 0.85 });

    const floor = new THREE.Mesh(new THREE.BoxGeometry(w, 0.18, d), floorMat);
    floor.position.set(centerX, floorY - 0.08, cz);
    floor.receiveShadow = true;
    ammuGroup.add(floor);

    const entryApron = new THREE.Mesh(
      new THREE.BoxGeometry(doorWidth + 2.6, 0.16, 4.4),
      new THREE.MeshStandardMaterial({ color: '#cfc4b2', roughness: 0.6 })
    );
    entryApron.position.set(centerX, floorY * 0.5, frontZ - 2.2);
    entryApron.receiveShadow = true;
    ammuGroup.add(entryApron);

    const ceil = new THREE.Mesh(new THREE.BoxGeometry(w, 0.24, d), wallMat);
    ceil.position.set(centerX, ceilY - 0.12, cz);
    ammuGroup.add(ceil);

    // Perimeter walls (South back wall, West/East side walls, North front wall facing Plaza)
    const wallCy = floorY + wallH * 0.5;
    this._registerWallBox(centerX, wallCy, cz + d * 0.5 - 0.4, w, wallH, 0.8, wallMat, ammuGroup, { occluder: true });
    this._registerWallBox(centerX - w * 0.5 + 0.4, wallCy, cz, 0.8, wallH, d, wallMat, ammuGroup, { occluder: true });
    this._registerWallBox(centerX + w * 0.5 - 0.4, wallCy, cz, 0.8, wallH, d, wallMat, ammuGroup, { occluder: true });

    const sideSpan = (w - doorWidth) * 0.5;
    this._registerWallBox(centerX - doorWidth * 0.5 - sideSpan * 0.5, wallCy, frontZ, sideSpan, wallH, 0.7, extMat, ammuGroup);
    this._registerWallBox(centerX + doorWidth * 0.5 + sideSpan * 0.5, wallCy, frontZ, sideSpan, wallH, 0.7, extMat, ammuGroup);

    const transom = new THREE.Mesh(new THREE.BoxGeometry(doorWidth, 1.0, 0.7), extMat);
    transom.position.set(centerX, ceilY - 0.5, frontZ);
    ammuGroup.add(transom);
    this._buildOpenDoubleGlassDoor(centerX, floorY, frontZ - 0.18, doorWidth, wallH - 1.0, ammuGroup, '-z');

    const ammuSignTex = createNeonSignTexture('AMMU-NATION', {
      subtext: 'FIREARMS · ARMOR · SHOOTING RANGE',
      color: '#ff4b4b',
      accentColor: '#ffd86b',
    });
    const ammuSign = new THREE.Mesh(new THREE.PlaneGeometry(8.8, 2.1), new THREE.MeshBasicMaterial({ map: ammuSignTex }));
    ammuSign.position.set(centerX, ceilY + 0.4, frontZ - 0.42);
    ammuSign.rotation.y = Math.PI;
    ammuGroup.add(ammuSign);

    // Interior partition dividing Showroom (North) from Shooting Range (South) with 4m central archway
    const partZ = frontZ + 9.2;
    const partSpan = (w - 4.0) * 0.5;
    this._registerWallBox(centerX - 2.0 - partSpan * 0.5, wallCy, partZ, partSpan, wallH, 0.5, wallMat, ammuGroup);
    this._registerWallBox(centerX + 2.0 + partSpan * 0.5, wallCy, partZ, partSpan, wallH, 0.5, wallMat, ammuGroup);

    // Shop Counter & Glass Display Cases
    const counterZ = frontZ + 5.6;
    this._registerWallBox(centerX, floorY + 0.52, counterZ, 7.6, 1.04, 1.15, woodMat, ammuGroup, { castShadow: false });
    const glassTop = new THREE.Mesh(new THREE.BoxGeometry(7.4, 0.34, 1.1), glassMat);
    glassTop.position.set(centerX, floorY + 1.21, counterZ);
    ammuGroup.add(glassTop);

    for (let g = -2; g <= 2; g += 2) {
      const pistol = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.06, 0.32), gunMetalMat);
      pistol.position.set(centerX + g, floorY + 1.1, counterZ);
      ammuGroup.add(pistol);
    }

    // Wall weapon racks (West & East showroom walls)
    for (const side of [-1, 1]) {
      const rx = centerX + side * (w * 0.5 - 0.95);
      const pegboard = new THREE.Mesh(
        new THREE.BoxGeometry(0.12, 2.1, 6.4),
        new THREE.MeshStandardMaterial({ color: '#3b414d', roughness: 0.7 })
      );
      pegboard.position.set(rx, floorY + 1.9, frontZ + 4.8);
      ammuGroup.add(pegboard);

      for (let r = 0; r < 3; r++) {
        const rifle = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.14, 1.4), gunMetalMat);
        rifle.position.set(rx - side * 0.12, floorY + 2.1 - (r % 2) * 0.55, frontZ + 2.8 + r * 2.0);
        ammuGroup.add(rifle);
      }
    }

    const clerk = this._createAnimatedCharacter({
      shirtColor: '#4c573c',
      pantsColor: '#22262e',
      hatColor: '#b83232',
    });
    clerk.root.position.set(centerX, floorY, counterZ + 1.2);
    clerk.root.rotation.y = Math.PI;
    ammuGroup.add(clerk.root);
    this._staffNpcs.push({ role: 'clerk', char: clerk, phase: 0.8 });

    // Shooting Range (South Room)
    const benchZ = partZ + 2.2;
    this._registerWallBox(centerX, floorY + 0.48, benchZ, 15.0, 0.96, 1.0, woodMat, ammuGroup, { castShadow: false });
    const laneXs = [centerX - 5.2, centerX, centerX + 5.2];
    for (const lx of laneXs) {
      const divider = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.2, 2.6), wallMat);
      divider.position.set(lx - 2.6, floorY + 1.1, benchZ + 1.0);
      ammuGroup.add(divider);

      const target = new THREE.Mesh(
        new THREE.BoxGeometry(0.85, 1.35, 0.06),
        new THREE.MeshStandardMaterial({ color: '#f2e8d5', roughness: 0.8 })
      );
      const bullseye = new THREE.Mesh(
        new THREE.CircleGeometry(0.22, 14),
        new THREE.MeshBasicMaterial({ color: '#ff3838' })
      );
      bullseye.rotation.y = Math.PI;
      bullseye.position.set(0, 0.1, -0.04);
      target.add(bullseye);

      target.position.set(lx, floorY + 1.65, cz + d * 0.5 - 1.8);
      ammuGroup.add(target);
      this._rangeTargets.push({ mesh: target, baseZ: target.position.z, phase: lx * 0.35 });
    }

    const showLight = new THREE.PointLight('#ffe8c8', 22, 22, 1.35);
    showLight.position.set(centerX, floorY + 3.6, frontZ + 4.5);
    const rangeLight = new THREE.PointLight('#ff9a76', 18, 22, 1.4);
    rangeLight.position.set(centerX, floorY + 3.6, partZ + 5.0);
    ammuGroup.add(showLight, rangeLight);

    this.interactables.push({
      id: 'ammu_nation_shop',
      x: centerX,
      y: floorY,
      z: counterZ - 1.4,
      radius: 3.1,
      prompt: '[E] Ammu-Nation Counter · Open Weapons & Gear Shop',
      onUse: () => this._openAmmuNationModal(),
    });
  }

  _openAmmuNationModal() {
    this._openModal(
      'AMMU-NATION — WEAPONS, ARMOR & TACTICAL GEAR',
      'Licensed Firearms Dealer & Indoor Shooting Range',
      (body, refreshBal) => {
        const owned = typeof window !== 'undefined' && Array.isArray(window.__viceWeapons)
          ? window.__viceWeapons
          : [];
        if (typeof window !== 'undefined') window.__viceWeapons = owned;

        const grid = document.createElement('div');
        grid.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:12px;';

        for (const item of AMMU_NATION_CATALOG) {
          const card = document.createElement('div');
          card.style.cssText = [
            'padding:13px',
            'border-radius:11px',
            'background:rgba(255,255,255,0.04)',
            'border:1px solid rgba(255,80,80,0.28)',
            'display:flex',
            'flex-direction:column',
            'justify-content:space-between',
            'gap:10px',
          ].join(';');

          const info = document.createElement('div');
          info.innerHTML = `
            <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
              <strong style="font-size:14px;color:#fff;">${item.name}</strong>
              <span style="font-weight:800;color:#74ffba;">$${item.price}</span>
            </div>
            <div style="font-size:11px;color:#ff9468;font-weight:700;margin-top:3px;">${item.type.toUpperCase()}${item.damage ? ` · DMG ${item.damage}` : ''}${item.ammo ? ` · ${item.ammo} RDS` : ''}</div>
            <div style="font-size:12px;color:rgba(230,235,248,0.75);margin-top:6px;line-height:1.35;">${item.desc}</div>
          `;

          const btn = document.createElement('button');
          const alreadyOwned = (item.type === 'weapon' || item.type === 'melee') && owned.includes(item.id);
          btn.textContent = alreadyOwned ? `OWNED · BUY AMMO ($${Math.round(item.price * 0.25)})` : `PURCHASE · $${item.price}`;
          btn.style.cssText = [
            'cursor:pointer',
            'width:100%',
            'padding:8px 10px',
            'border-radius:8px',
            'border:1px solid rgba(255,75,75,0.6)',
            'background:linear-gradient(90deg,rgba(210,45,45,0.34),rgba(255,155,60,0.25))',
            'color:#ffffff',
            'font:700 12px/1 system-ui,sans-serif',
          ].join(';');

          btn.onclick = () => {
            const cost = alreadyOwned ? Math.round(item.price * 0.25) : item.price;
            if (this._getCredits() < cost) {
              this._showToast(`INSUFFICIENT CREDITS FOR ${item.name.toUpperCase()} ($${cost})`, 'rgba(255,95,95,0.85)');
              this._playEffectTone([200, 160], 0.18, 'sawtooth', 0.07);
              return;
            }
            this._adjustCredits(-cost, `Ammu-Nation: ${item.name}`);
            refreshBal();

            if ((item.type === 'weapon' || item.type === 'melee') && !owned.includes(item.id)) {
              owned.push(item.id);
            }
            if (typeof window !== 'undefined') {
              window.__viceWeapons = owned;
              if (item.type === 'armor') {
                window.__viceStats = { ...(window.__viceStats || { hp: 100, stamina: 100 }), armor: 100 };
                this._emitEvent('vice:armor-changed', { armor: 100 });
              }
            }
            this._emitEvent('vice:weapon-purchased', { item, ownedWeapons: [...owned], cost });
            if (typeof this._lastContext?.onWeaponPurchase === 'function') {
              this._lastContext.onWeaponPurchase(item);
            }
            this._playEffectTone([330, 440, 660], 0.16);
            this._showToast(`EQUIPPED: ${item.name.toUpperCase()} (-$${cost})`, 'rgba(255,207,72,0.9)');
            btn.textContent = (item.type === 'weapon' || item.type === 'melee')
              ? `OWNED · BUY AMMO ($${Math.round(item.price * 0.25)})`
              : `PURCHASED · BUY AGAIN ($${item.price})`;
          };

          card.append(info, btn);
          grid.appendChild(card);
        }

        body.appendChild(grid);
      },
      '#ff4b4b'
    );
  }

  /**
   * 4A. Vice City National Bank (Downtown Plaza North x=-193..-171, z=-40)
   * Door opens cleanly South (+Z) at z=-30 directly onto the Downtown Plaza.
   */
  buildNationalBank() {
    if (this._built.bank || this._isDisposed) return;
    this._built.bank = true;

    const frontZ = -30.35;
    const w = 22; // X span (-193 to -171)
    const d = 18; // Z depth (-48.35 to -30.35)
    const centerX = -182.0;
    const cz = frontZ - d * 0.5; // -39.35
    const floorY = 0.16;
    const ceilY = 4.6;
    const wallH = ceilY - floorY;
    const totalH = 12.0;
    const doorWidth = 4.0;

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
    const darkMarbleMat = new THREE.MeshStandardMaterial({ color: '#232834', roughness: 0.25, metalness: 0.25 });
    const brassMat = new THREE.MeshStandardMaterial({ color: '#d8b464', roughness: 0.28, metalness: 0.85 });

    const floor = new THREE.Mesh(new THREE.BoxGeometry(w, 0.18, d), marbleWallMat);
    floor.position.set(centerX, floorY - 0.08, cz);
    floor.receiveShadow = true;
    bankGroup.add(floor);

    const entryApron = new THREE.Mesh(new THREE.BoxGeometry(doorWidth + 3.2, 0.16, 4.4), marbleWallMat);
    entryApron.position.set(centerX, floorY * 0.5, frontZ + 2.2);
    entryApron.receiveShadow = true;
    bankGroup.add(entryApron);

    const upperBlock = new THREE.Mesh(new THREE.BoxGeometry(w, totalH - ceilY, d), marbleWallMat);
    upperBlock.position.set(centerX, ceilY + (totalH - ceilY) * 0.5, cz);
    upperBlock.castShadow = true;
    upperBlock.receiveShadow = true;
    bankGroup.add(upperBlock);
    this.cameraOccluders.push(upperBlock);

    for (const px of [-8.8, -4.8, 4.8, 8.8]) {
      const pilaster = new THREE.Mesh(new THREE.BoxGeometry(1.0, totalH, 0.9), marbleWallMat);
      pilaster.position.set(centerX + px, totalH * 0.5, frontZ + 0.25);
      pilaster.castShadow = true;
      bankGroup.add(pilaster);
    }

    const bankSignTex = createNeonSignTexture('NATIONAL BANK', {
      subtext: 'VICE CITY TREASURY',
      color: '#ffd86b',
      accentColor: '#3cf2ff',
    });
    const bankSignBack = new THREE.Mesh(new THREE.BoxGeometry(12.6, 2.8, 0.32), darkMarbleMat);
    bankSignBack.position.set(centerX, 7.6, frontZ + 0.16);
    const bankSign = new THREE.Mesh(new THREE.PlaneGeometry(12.2, 2.55), new THREE.MeshBasicMaterial({ map: bankSignTex }));
    bankSign.position.set(centerX, 7.6, frontZ + 0.34);
    bankGroup.add(bankSignBack, bankSign);

    // Perimeter walls (North back wall, West/East side walls, South front wall facing Plaza)
    const wallCy = floorY + wallH * 0.5;
    this._registerWallBox(centerX, wallCy, cz - d * 0.5 + 0.4, w, wallH, 0.8, marbleWallMat, bankGroup, { occluder: true });
    this._registerWallBox(centerX - w * 0.5 + 0.4, wallCy, cz, 0.8, wallH, d, marbleWallMat, bankGroup, { occluder: true });
    this._registerWallBox(centerX + w * 0.5 - 0.4, wallCy, cz, 0.8, wallH, d, marbleWallMat, bankGroup, { occluder: true });

    const sideSpan = (w - doorWidth) * 0.5;
    this._registerWallBox(centerX - doorWidth * 0.5 - sideSpan * 0.5, wallCy, frontZ, sideSpan, wallH, 0.7, marbleWallMat, bankGroup);
    this._registerWallBox(centerX + doorWidth * 0.5 + sideSpan * 0.5, wallCy, frontZ, sideSpan, wallH, 0.7, marbleWallMat, bankGroup);

    const transom = new THREE.Mesh(new THREE.BoxGeometry(doorWidth, 1.0, 0.7), marbleWallMat);
    transom.position.set(centerX, ceilY - 0.5, frontZ);
    bankGroup.add(transom);
    this._buildOpenDoubleGlassDoor(centerX, floorY, frontZ + 0.18, doorWidth, wallH - 1.0, bankGroup, '+z');

    // Marble Teller Counter (East interior)
    this._registerWallBox(centerX + 5.2, floorY + 0.58, cz - 1.6, 1.4, 1.16, 8.2, darkMarbleMat, bankGroup, { castShadow: false });
    const brassRail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.55, 8.0), brassMat);
    brassRail.position.set(centerX + 4.45, floorY + 1.44, cz - 1.6);
    bankGroup.add(brassRail);

    // 2 Security Guard NPCs
    const guard1 = this._createAnimatedCharacter({ shirtColor: '#25395c', pantsColor: '#171c26', hatColor: '#1b2840' });
    guard1.root.position.set(centerX - 4.2, floorY, frontZ - 3.6);
    bankGroup.add(guard1.root);
    this._staffNpcs.push({ role: 'guard_patrol', char: guard1, baseX: centerX - 4.2, baseZ: frontZ - 3.6, walkSpan: 2.6, phase: 0.4 });

    const guard2 = this._createAnimatedCharacter({ shirtColor: '#25395c', pantsColor: '#171c26', hatColor: '#1b2840' });
    guard2.root.position.set(centerX + 3.2, floorY, cz - 3.4);
    bankGroup.add(guard2.root);
    this._staffNpcs.push({ role: 'guard_watch', char: guard2, phase: 2.1 });

    // Glowing Circular Stainless Vault Door on rear North wall
    const vaultFrame = new THREE.Mesh(
      new THREE.CylinderGeometry(1.75, 1.75, 0.35, 24),
      new THREE.MeshStandardMaterial({ color: '#9ba6b4', roughness: 0.25, metalness: 0.88 })
    );
    vaultFrame.rotation.x = Math.PI / 2;
    vaultFrame.position.set(centerX, floorY + 2.1, cz - d * 0.5 + 0.92);
    bankGroup.add(vaultFrame);

    this._vaultRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.48, 0.065, 8, 32),
      new THREE.MeshBasicMaterial({ color: new THREE.Color('#3cf2ff').multiplyScalar(1.25) })
    );
    this._vaultRing.position.set(centerX, floorY + 2.1, cz - d * 0.5 + 1.12);
    bankGroup.add(this._vaultRing);

    const vaultWheel = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.05, 8, 16), brassMat);
    vaultWheel.position.set(centerX, floorY + 2.1, cz - d * 0.5 + 1.18);
    bankGroup.add(vaultWheel);

    // Interactive ATMs along West interior wall (sharing GLOBAL_BANK_COOLDOWNS)
    const atmBodyMat = new THREE.MeshStandardMaterial({ color: '#1b2230', roughness: 0.4, metalness: 0.6 });
    const atmScreenMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#3cf2ff').multiplyScalar(1.25) });

    for (const [idx, az] of [cz - 1.5, cz + 2.2].entries()) {
      const ax = centerX - 9.2;
      this._registerWallBox(ax, floorY + 0.9, az, 0.72, 1.8, 0.95, atmBodyMat, bankGroup, { castShadow: false });
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.58, 0.42), atmScreenMat);
      screen.rotation.y = Math.PI / 2;
      screen.position.set(ax + 0.37, floorY + 1.32, az);
      bankGroup.add(screen);

      this.interactables.push({
        id: `bank_atm_${idx}`,
        x: ax + 1.25,
        y: floorY,
        z: az,
        radius: 2.5,
        prompt: '[E] Vice City Bank Terminal · ATM & Vault Breach',
        onUse: () => this._openBankTerminalModal(),
      });
    }

    const bankLight = new THREE.PointLight('#fff0d4', 24, 24, 1.35);
    bankLight.position.set(centerX, floorY + 3.6, cz);
    bankGroup.add(bankLight);

    // Ensure remaining interiors are populated if caller only invoked buildNationalBank
    this.buildViceOceanDiner();
    this.buildSunburstLaundromat();
    this.buildAmmuNation();
  }

  _openBankTerminalModal() {
    this._openModal(
      'VICE CITY NATIONAL BANK — TREASURY TERMINAL',
      'Secure ATM Banking · Global Cooldowns · Vault Security Override',
      (body, refreshBal) => {
        const container = document.createElement('div');
        container.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:14px;';

        const now = performance.now();
        const atmReadyIn = Math.max(0, Math.ceil((25000 - (now - GLOBAL_BANK_COOLDOWNS.atmLastUsedAt)) / 1000));
        const heistReadyIn = Math.max(0, Math.ceil((60000 - (now - GLOBAL_BANK_COOLDOWNS.heistLastAt)) / 1000));

        const atmCard = document.createElement('div');
        atmCard.style.cssText = 'padding:16px;border-radius:12px;background:rgba(255,255,255,0.04);border:1px solid rgba(60,242,255,0.35);';
        atmCard.innerHTML = `
          <h3 style="margin:0 0 6px;color:#3cf2ff;font-size:15px;">ATM BONUS DEPOSIT</h3>
          <p style="margin:0 0 14px;font-size:12px;color:rgba(230,240,255,0.78);line-height:1.4;">Claim a verified Vice City Treasury stipend (+$500 $ Credits). Shared Global Cooldown: 25s.</p>
        `;
        const atmBtn = document.createElement('button');
        atmBtn.textContent = atmReadyIn > 0 ? `COOLDOWN (${atmReadyIn}s)` : 'CLAIM +$500 CREDITS';
        atmBtn.style.cssText = 'cursor:pointer;width:100%;padding:10px;border-radius:8px;border:1px solid #3cf2ff;background:rgba(60,242,255,0.2);color:#fff;font:700 12px/1 system-ui,sans-serif;';
        atmBtn.onclick = () => {
          const curNow = performance.now();
          if (curNow - GLOBAL_BANK_COOLDOWNS.atmLastUsedAt < 25000) {
            const left = Math.ceil((25000 - (curNow - GLOBAL_BANK_COOLDOWNS.atmLastUsedAt)) / 1000);
            this._showToast(`ATM NETWORK PROCESSING · NEXT BONUS IN ${left}s`, 'rgba(255,216,107,0.75)');
            return;
          }
          GLOBAL_BANK_COOLDOWNS.atmLastUsedAt = curNow;
          this._adjustCredits(500, 'Vice City National Bank ATM');
          refreshBal();
          atmBtn.textContent = 'CLAIMED (+$500)';
          this._playEffectTone([587.33, 880], 0.18);
          this._showToast('ATM DEPOSIT CONFIRMED · +$500 $ CREDITS', 'rgba(71,255,170,0.85)');
        };
        atmCard.appendChild(atmBtn);

        const heistCard = document.createElement('div');
        heistCard.style.cssText = 'padding:16px;border-radius:12px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,190,65,0.4);';
        heistCard.innerHTML = `
          <h3 style="margin:0 0 6px;color:#ffd86b;font-size:15px;">VAULT SECURITY BREACH</h3>
          <p style="margin:0 0 14px;font-size:12px;color:rgba(230,240,255,0.78);line-height:1.4;">Crack the stainless vault relay for +$1,800 $ Credits. Triggers +2 Wanted Stars! Shared Cooldown: 60s.</p>
        `;
        const heistBtn = document.createElement('button');
        heistBtn.textContent = heistReadyIn > 0 ? `VAULT LOCKED (${heistReadyIn}s)` : 'BREACH VAULT (+$1,800)';
        heistBtn.style.cssText = 'cursor:pointer;width:100%;padding:10px;border-radius:8px;border:1px solid #ffd86b;background:rgba(255,216,107,0.2);color:#fff;font:700 12px/1 system-ui,sans-serif;';
        heistBtn.onclick = () => {
          const curNow = performance.now();
          if (curNow - GLOBAL_BANK_COOLDOWNS.heistLastAt < 60000) {
            const left = Math.ceil((60000 - (curNow - GLOBAL_BANK_COOLDOWNS.heistLastAt)) / 1000);
            this._showToast(`VAULT SECURITY LOCKED · RETRY IN ${left}s`, 'rgba(255,95,95,0.82)');
            return;
          }
          GLOBAL_BANK_COOLDOWNS.heistLastAt = curNow;
          this._adjustCredits(1800, 'National Bank Vault Heist');
          refreshBal();
          this._emitEvent('vice:wanted-increase', { stars: 2, reason: 'Bank Vault Breach' });
          if (typeof this._lastContext?.onWantedIncrease === 'function') {
            this._lastContext.onWantedIncrease(2);
          }
          this._playEffectTone([330, 440, 660, 880], 0.22, 'sawtooth', 0.08);
          this._showToast('VAULT BREACHED! +$1,800 $ CREDITS · WANTED LEVEL INCREASED!', 'rgba(255,95,95,0.9)');
          this._closeModal();
        };
        heistCard.appendChild(heistBtn);

        container.append(atmCard, heistCard);
        body.appendChild(container);
      },
      '#ffd86b'
    );
  }

  /**
   * 4B. Starlight Safehouse Mansion (Midtown Clear Lot x=-98..-74, z=-36)
   * Door opens cleanly East (+X) at x=-74 onto Midtown open walkway.
   */
  buildStarlightSafehouse() {
    if (this._built.safehouse || this._isDisposed) return;
    this._built.safehouse = true;

    const cz = -36;
    const d = 24;
    const w = 24;
    const frontX = -74.35;
    const centerX = frontX - d * 0.5; // -86.35
    const floorY = 0.08;
    const ceilY = 4.5;
    const wallH = ceilY - floorY;
    const doorWidth = 3.8;

    const safeGroup = new THREE.Group();
    safeGroup.name = 'StarlightSafehouseMansion';
    this.group.add(safeGroup);

    const wallMat = new THREE.MeshStandardMaterial({ color: '#f3eae0', roughness: 0.76 });
    const exteriorMat = new THREE.MeshStandardMaterial({
      color: '#f9d4dc',
      map: this.stuccoTex.map,
      normalMap: this.stuccoTex.normalMap,
      roughness: 0.86,
    });
    const woodMat = new THREE.MeshStandardMaterial({ color: '#6b442c', roughness: 0.55 });
    const sofaMat = new THREE.MeshStandardMaterial({ color: '#f5efe6', roughness: 0.75 });
    const darkMat = new THREE.MeshStandardMaterial({ color: '#1b1f29', roughness: 0.3, metalness: 0.4 });

    const floor = new THREE.Mesh(
      new THREE.BoxGeometry(d - 0.4, 0.18, w - 0.4),
      new THREE.MeshStandardMaterial({ color: '#e6d7c8', roughness: 0.32, metalness: 0.08 })
    );
    floor.position.set(centerX, floorY - 0.07, cz);
    floor.receiveShadow = true;
    safeGroup.add(floor);

    const entryApron = new THREE.Mesh(
      new THREE.BoxGeometry(3.0, 0.08, doorWidth + 2.4),
      new THREE.MeshStandardMaterial({ color: '#e6d7c8', roughness: 0.45 })
    );
    entryApron.position.set(frontX + 1.5, floorY * 0.5, cz);
    entryApron.receiveShadow = true;
    safeGroup.add(entryApron);

    const ceil = new THREE.Mesh(new THREE.BoxGeometry(d - 0.4, 0.24, w - 0.4), wallMat);
    ceil.position.set(centerX, ceilY - 0.12, cz);
    safeGroup.add(ceil);

    const wallCy = floorY + wallH * 0.5;
    this._registerWallBox(centerX - d * 0.5 + 0.35, wallCy, cz, 0.7, wallH, w, wallMat, safeGroup, { occluder: true });
    this._registerWallBox(centerX, wallCy, cz - w * 0.5 + 0.35, d, wallH, 0.7, wallMat, safeGroup, { occluder: true });
    this._registerWallBox(centerX, wallCy, cz + w * 0.5 - 0.35, d, wallH, 0.7, wallMat, safeGroup, { occluder: true });

    // Front East wall segments: Open double door at cz (-36), Open garage bay at
    // Front East wall segments: Open double door at cz (-36), Open garage bay at cz - 8.4 (-44.4)
    this._registerWallBox(frontX, wallCy, cz + 6.0, 0.7, wallH, 12.0, exteriorMat, safeGroup);
    this._registerWallBox(frontX, wallCy, cz - 3.6, 0.7, wallH, 3.4, exteriorMat, safeGroup);
    this._registerWallBox(frontX, wallCy, cz - 11.4, 0.7, wallH, 1.2, exteriorMat, safeGroup);

    const transomDoor = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.0, doorWidth), exteriorMat);
    transomDoor.position.set(frontX, ceilY - 0.5, cz);
    const transomGarage = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.1, 5.4), exteriorMat);
    transomGarage.position.set(frontX, ceilY - 0.55, cz - 8.1);
    safeGroup.add(transomDoor, transomGarage);

    this._buildOpenDoubleGlassDoor(frontX + 0.18, floorY, cz, doorWidth, wallH - 1.0, safeGroup, '+x');

    const safeSignTex = createNeonSignTexture('STARLIGHT MANSION', {
      subtext: 'SAFEHOUSE · TV · WARDROBE · GARAGE',
      color: '#3cf2ff',
      accentColor: '#ff9f43',
    });
    const safeSign = new THREE.Mesh(new THREE.PlaneGeometry(8.6, 2.0), new THREE.MeshBasicMaterial({ map: safeSignTex }));
    safeSign.position.set(frontX + 0.42, ceilY + 0.35, cz);
    safeSign.rotation.y = Math.PI / 2;
    safeGroup.add(safeSign);

    // Interior Partition Walls creating 4 connected rooms with wide open doorways
    const divX = centerX - 1.0;
    this._registerWallBox(divX, wallCy, cz - 9.8, 0.45, wallH, 4.0, wallMat, safeGroup);
    this._registerWallBox(divX, wallCy, cz, 0.45, wallH, 7.2, wallMat, safeGroup);
    this._registerWallBox(divX, wallCy, cz + 9.8, 0.45, wallH, 4.0, wallMat, safeGroup);

    this._registerWallBox(centerX + 5.2, wallCy, cz - 4.4, 10.4, wallH, 0.45, wallMat, safeGroup);
    this._registerWallBox(centerX - 6.2, wallCy, cz - 1.0, 10.0, wallH, 0.45, wallMat, safeGroup);

    // ROOM 1: LIVING ROOM with Live Working 3D TV (throttled 12 FPS)
    const rug = new THREE.Mesh(
      new THREE.BoxGeometry(6.4, 0.03, 5.0),
      new THREE.MeshStandardMaterial({ color: '#275b66', roughness: 0.92 })
    );
    rug.position.set(centerX + 4.8, floorY + 0.025, cz + 2.4);
    rug.receiveShadow = true;
    safeGroup.add(rug);

    this._registerWallBox(centerX + 6.4, floorY + 0.44, cz + 2.4, 1.25, 0.88, 4.6, sofaMat, safeGroup, { castShadow: false });
    this._registerWallBox(centerX + 4.0, floorY + 0.25, cz + 2.4, 1.1, 0.48, 2.4, woodMat, safeGroup, { castShadow: false });

    const tvX = divX + 0.35;
    const tvZ = cz + 2.4;
    this._tvOrigin = new THREE.Vector3(tvX, floorY + 1.8, tvZ);
    const tvFrame = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.0, 3.6), darkMat);
    tvFrame.position.set(tvX, floorY + 2.05, tvZ);
    safeGroup.add(tvFrame);

    this._tvCanvas = document.createElement('canvas');
    this._tvCanvas.width = 512;
    this._tvCanvas.height = 288;
    this._tvCtx = this._tvCanvas.getContext('2d');
    this._tvTex = this._trackTexture(new THREE.CanvasTexture(this._tvCanvas));
    const tvScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(3.38, 1.78),
      new THREE.MeshBasicMaterial({ map: this._tvTex })
    );
    tvScreen.rotation.y = Math.PI / 2;
    tvScreen.position.set(tvX + 0.1, floorY + 2.05, tvZ);
    safeGroup.add(tvScreen);
    this._renderTvFrame(0);

    this.interactables.push({
      id: 'safehouse_tv_channel',
      x: tvX + 1.8,
      y: floorY,
      z: tvZ,
      radius: 3.0,
      prompt: '[E] Starlight Live TV · Switch Broadcast Channel',
      onUse: () => {
        this._tvChannel = (this._tvChannel + 1) % 3;
        const names = ['VICE CITY LIVE NEWS', 'MIAMI HEATWAVE ACTION', 'OCEAN DRIVE SYNTHWAVE'];
        this._playEffectTone([660, 880], 0.12);
        this._showToast(`TV CHANNEL ${this._tvChannel + 1}: ${names[this._tvChannel]}`, 'rgba(60,242,255,0.85)');
      },
    });

    // ROOM 2: WALK-IN WARDROBE (North-West Room)
    const rackX = centerX - 6.2;
    const rackZ = cz - 7.4;
    const rackMetal = new THREE.MeshStandardMaterial({ color: '#d4dce6', roughness: 0.25, metalness: 0.85 });
    const rackStand = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.08, 0.65), woodMat);
    rackStand.position.set(rackX, floorY + 0.04, rackZ);
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 3.4, 8), rackMetal);
    bar.rotation.z = Math.PI / 2;
    bar.position.set(rackX, floorY + 1.65, rackZ);
    safeGroup.add(rackStand, bar);
    for (const rx of [-1.6, 1.6]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.65, 8), rackMetal);
      post.position.set(rackX + rx, floorY + 0.825, rackZ);
      safeGroup.add(post);
    }

    const hangerCols = ['#ff5e96', '#49d6c8', '#a84dff', '#ff8a5b', '#f2e8ff'];
    for (let h = 0; h < 5; h++) {
      const garment = new THREE.Mesh(
        new THREE.BoxGeometry(0.4, 0.9, 0.16),
        new THREE.MeshStandardMaterial({ color: hangerCols[h], roughness: 0.65 })
      );
      garment.position.set(rackX - 1.0 + h * 0.5, floorY + 1.18, rackZ);
      safeGroup.add(garment);
    }

    this.interactables.push({
      id: 'safehouse_outfit_rack',
      x: rackX,
      y: floorY,
      z: rackZ + 1.8,
      radius: 3.0,
      prompt: '[E] Walk-in Wardrobe · Switch Protagonist Outfit',
      onUse: ({ playerController }) => {
        this._outfitIndex = (this._outfitIndex + 1) % SAFEHOUSE_OUTFIT_PALETTES.length;
        const pal = SAFEHOUSE_OUTFIT_PALETTES[this._outfitIndex];
        if (typeof playerController?.cycleOutfitPalette === 'function') {
          playerController.cycleOutfitPalette(pal);
        } else {
          this._applyPaletteToActivePlayer(pal);
        }
        this._emitEvent('vice:outfit-cycled', pal);
        this._playEffectTone([523.25, 659.25], 0.15);
        this._showToast(`OUTFIT EQUIPPED: ${pal.name.toUpperCase()}`, 'rgba(255,159,67,0.85)');
      },
    });

    // ROOM 3: MASTER BEDROOM (South-West Room)
    const bedX = centerX - 6.8;
    const bedZ = cz + 5.6;
    this._registerWallBox(bedX, floorY + 0.34, bedZ, 3.2, 0.68, 2.6, woodMat, safeGroup, { castShadow: false });
    const mattress = new THREE.Mesh(
      new THREE.BoxGeometry(2.95, 0.28, 2.4),
      new THREE.MeshStandardMaterial({ color: '#fbf8f3', roughness: 0.85 })
    );
    mattress.position.set(bedX + 0.08, floorY + 0.78, bedZ);
    const blanket = new THREE.Mesh(
      new THREE.BoxGeometry(1.9, 0.3, 2.44),
      new THREE.MeshStandardMaterial({ color: '#ff5e96', roughness: 0.82 })
    );
    blanket.position.set(bedX + 0.56, floorY + 0.8, bedZ);
    safeGroup.add(mattress, blanket);

    this.interactables.push({
      id: 'safehouse_bed_rest',
      x: bedX + 2.2,
      y: floorY,
      z: bedZ,
      radius: 3.0,
      prompt: '[E] Master Bed · Save Progress & Rest 6 Hours',
      onUse: () => {
        if (typeof window !== 'undefined') {
          window.__viceStats = { ...(window.__viceStats || {}), hp: 100, stamina: 100 };
          window.__viceGameHour = ((window.__viceGameHour ?? 14) + 6) % 24;
          this._emitEvent('vice:time-advance', { hours: 6, hour: window.__viceGameHour });
          this._emitEvent('vice:game-saved', { location: 'Starlight Safehouse Mansion' });
        }
        if (typeof this._lastContext?.onWantedCooldown === 'function') {
          this._lastContext.onWantedCooldown(5);
        }
        if (typeof this._lastContext?.onHeal === 'function') {
          this._lastContext.onHeal(100, 0, 100);
        }
        this._playEffectTone([392.0, 523.25, 659.25], 0.25);
        this._showToast('GAME SAVED · RESTED 6 HOURS · HEALTH RESTORED & WANTED CLEARED', 'rgba(116,255,186,0.92)');
      },
    });

    // ROOM 4: ATTACHED GARAGE (North-East Bay)
    const garX = centerX + 5.2;
    const garZ = cz - 8.2;
    const garTex = this._createCheckerFloorTexture('#2b303a', '#1b1f27', 8);
    const garFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(10.2, 7.2),
      new THREE.MeshStandardMaterial({ map: garTex, roughness: 0.45 })
    );
    garFloor.rotation.x = -Math.PI / 2;
    garFloor.position.set(garX, floorY + 0.03, garZ);
    safeGroup.add(garFloor);

    const carBody = new THREE.Mesh(
      new THREE.BoxGeometry(4.2, 0.72, 1.95),
      new THREE.MeshStandardMaterial({ color: '#ff3b84', roughness: 0.2, metalness: 0.65 })
    );
    carBody.position.set(garX - 0.6, floorY + 0.62, garZ);
    const carCabin = new THREE.Mesh(
      new THREE.BoxGeometry(2.1, 0.56, 1.68),
      new THREE.MeshStandardMaterial({ color: '#141820', roughness: 0.1, metalness: 0.5 })
    );
    carCabin.position.set(garX - 0.8, floorY + 1.24, garZ);
    safeGroup.add(carBody, carCabin);

    const warmLightA = new THREE.PointLight('#ffd6a6', 22, 24, 1.35);
    warmLightA.position.set(centerX + 5.0, floorY + 3.5, cz + 2.0);
    const warmLightB = new THREE.PointLight('#e0f4ff', 18, 22, 1.4);
    warmLightB.position.set(centerX - 6.0, floorY + 3.5, cz);
    safeGroup.add(warmLightA, warmLightB);

    this.zones.push({
      id: 'safehouse_cooldown',
      minX: centerX - d * 0.5,
      maxX: frontX + 0.5,
      minZ: cz - w * 0.5,
      maxZ: cz + w * 0.5,
    });
  }

  _renderTvFrame(elapsed) {
    if (!this._tvCtx || !this._tvTex) return;
    const ctx = this._tvCtx;
    const w = 512;
    const h = 288;
    const t = Number.isFinite(elapsed) ? elapsed : 0;

    if (this._tvChannel === 0) {
      ctx.fillStyle = '#0c1c38';
      ctx.fillRect(0, 0, w, h);
      const wave = Math.sin(t * 2.5) * 28;
      ctx.fillStyle = '#1b3f73';
      ctx.fillRect(0, 90, w, 130);
      ctx.fillStyle = '#ff4eb8';
      ctx.fillRect(36 + wave, 110, 140, 86);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 26px system-ui, sans-serif';
      ctx.fillText('VICE CITY LIVE NEWS', 200, 142);
      ctx.fillStyle = '#3cf2ff';
      ctx.font = 'bold 16px system-ui, sans-serif';
      ctx.fillText('SUNSET BOULEVARD TRAFFIC CLEAR', 200, 174);
      ctx.fillStyle = '#d82b3f';
      ctx.fillRect(0, h - 42, w, 42);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 15px system-ui, sans-serif';
      const scrollX = 512 - ((t * 90) % 920);
      ctx.fillText('BREAKING: VICE OCEAN DINER SERVES 20 NEW DISHES · AMMU-NATION RANGE OPEN NOW', scrollX, h - 16);
    } else if (this._tvChannel === 1) {
      ctx.fillStyle = '#240b1e';
      ctx.fillRect(0, 0, w, h);
      const pulse = 0.5 + 0.5 * Math.sin(t * 6);
      ctx.fillStyle = `rgba(255, 110, 48, ${0.4 + pulse * 0.4})`;
      ctx.beginPath();
      ctx.arc(256, 128, 72 + pulse * 24, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#111622';
      ctx.fillRect(90 + Math.sin(t * 3) * 60, 170, 130, 44);
      ctx.fillStyle = '#ffd86b';
      ctx.font = 'bold 28px system-ui, sans-serif';
      ctx.fillText('MIAMI HEATWAVE CHASE', 92, 62);
    } else {
      ctx.fillStyle = '#090b18';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 16; i++) {
        const barH = 40 + Math.abs(Math.sin(t * 4.5 + i * 0.55)) * 150;
        ctx.fillStyle = i % 2 === 0 ? '#3cf2ff' : '#ff4eb8';
        ctx.fillRect(24 + i * 29, h - 32 - barH, 20, barH);
      }
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 22px system-ui, sans-serif';
      ctx.fillText('STARLIGHT FM · 98.4 SYNTHWAVE', 88, 44);
    }

    this._tvTex.needsUpdate = true;
  }

  /**
   * Backward-compatible entry point ensuring all core interiors are populated cleanly once.
   */
  buildSafehouseLobby() {
    this.buildStarlightSafehouse();
    this.buildViceOceanDiner();
    this.buildSunburstLaundromat();
    this.buildAmmuNation();
  }

  /**
   * Club Vice nightlife interior (Boardwalk East x=24..44, z=-40, door opening West onto Boardwalk).
   */
  buildClubVice() {
    if (this._built.club || this._isDisposed) return;
    this._built.club = true;

    const cz = -40;
    const w = 22;
    const d = 20;
    const frontX = 24.35;
    const centerX = frontX + d * 0.5;
    const floorY = WORLD.curbHeight;
    const ceilY = 4.4;
    const wallH = ceilY - floorY;
    const doorWidth = 4.2;

    const shellGroup = new THREE.Group();
    shellGroup.name = 'ClubViceInterior';
    this.group.add(shellGroup);

    const wallMat = new THREE.MeshStandardMaterial({ color: '#1b1628', roughness: 0.72, metalness: 0.15 });
    const exteriorMat = new THREE.MeshStandardMaterial({
      color: '#f5ccd9',
      map: this.stuccoTex.map,
      normalMap: this.stuccoTex.normalMap,
      roughness: 0.85,
    });

    const floor = new THREE.Mesh(
      new THREE.BoxGeometry(d - 0.4, 0.18, w - 0.4),
      new THREE.MeshStandardMaterial({ color: '#14121d', roughness: 0.25, metalness: 0.25 })
    );
    floor.position.set(centerX, floorY - 0.07, cz);
    floor.receiveShadow = true;
    shellGroup.add(floor);

    const entryApron = new THREE.Mesh(
      new THREE.BoxGeometry(3.2, 0.16, doorWidth + 2.4),
      new THREE.MeshStandardMaterial({ color: '#261b34', roughness: 0.4 })
    );
    entryApron.position.set(frontX - 1.6, floorY * 0.5, cz);
    entryApron.receiveShadow = true;
    shellGroup.add(entryApron);

    const ceil = new THREE.Mesh(new THREE.BoxGeometry(d - 0.4, 0.24, w - 0.4), wallMat);
    ceil.position.set(centerX, ceilY - 0.12, cz);
    shellGroup.add(ceil);

    const wallCy = floorY + wallH * 0.5;
    this._registerWallBox(centerX + d * 0.5 - 0.35, wallCy, cz, 0.7, wallH, w, wallMat, shellGroup, { occluder: true });
    this._registerWallBox(centerX, wallCy, cz - w * 0.5 + 0.35, d, wallH, 0.7, wallMat, shellGroup, { occluder: true });
    this._registerWallBox(centerX, wallCy, cz + w * 0.5 - 0.35, d, wallH, 0.7, wallMat, shellGroup, { occluder: true });

    const sideSpan = (w - doorWidth) * 0.5;
    this._registerWallBox(frontX, wallCy, cz - doorWidth * 0.5 - sideSpan * 0.5, 0.7, wallH, sideSpan, exteriorMat, shellGroup);
    this._registerWallBox(frontX, wallCy, cz + doorWidth * 0.5 + sideSpan * 0.5, 0.7, wallH, sideSpan, exteriorMat, shellGroup);

    const transom = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.0, doorWidth), exteriorMat);
    transom.position.set(frontX, ceilY - 0.5, cz);
    shellGroup.add(transom);
    this._buildOpenDoubleGlassDoor(frontX - 0.18, floorY, cz, doorWidth, wallH - 1.0, shellGroup, '-x');

    const clubSignTex = createNeonSignTexture('CLUB VICE', {
      subtext: 'VIP LOUNGE · NIGHTLIFE',
      color: '#ff4eb8',
      accentColor: '#3cf2ff',
    });
    const clubSign = new THREE.Mesh(new THREE.PlaneGeometry(7.8, 1.9), new THREE.MeshBasicMaterial({ map: clubSignTex }));
    clubSign.position.set(frontX - 0.42, ceilY + 0.4, cz);
    clubSign.rotation.y = -Math.PI / 2;
    shellGroup.add(clubSign);

    const tileCols = ['#3cf2ff', '#ff4eb8', '#9b59ff', '#ff9f43'];
    const tileGeo = new THREE.PlaneGeometry(1.42, 1.42);
    tileGeo.rotateX(-Math.PI / 2);
    for (let ix = -2; ix <= 2; ix++) {
      for (let iz = -3; iz <= 3; iz++) {
        const col = tileCols[(Math.abs(ix) + Math.abs(iz)) % tileCols.length];
        const tMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(0.95) });
        const tile = new THREE.Mesh(tileGeo, tMat);
        tile.position.set(centerX - 1.2 + ix * 1.5, floorY + 0.03, cz + iz * 1.5);
        shellGroup.add(tile);
        this._danceTiles.push({ mat: tMat, baseColor: new THREE.Color(col), phase: ix * 0.7 + iz * 0.5 });
      }
    }

    const barMat = new THREE.MeshStandardMaterial({ color: '#261b34', roughness: 0.35, metalness: 0.3 });
    const barX = centerX + 5.6;
    const barZ = cz - 3.6;
    this._registerWallBox(barX, floorY + 0.55, barZ, 1.35, 1.1, 8.2, barMat, shellGroup, { castShadow: false });

    const clubPink = new THREE.PointLight('#ff4eb8', 22, 22, 1.4);
    clubPink.position.set(centerX - 2, floorY + 3.4, cz + 2);
    const clubCyan = new THREE.PointLight('#3cf2ff', 20, 22, 1.4);
    clubCyan.position.set(centerX + 4, floorY + 3.4, cz - 3);
    shellGroup.add(clubPink, clubCyan);
    this._clubSpots.push(clubPink, clubCyan);

    this.interactables.push({
      id: 'club_energy_drink',
      x: barX - 1.4,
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
        }
        this._emitEvent('vice:sprint-boost', { multiplier: 1.25, duration: 60 });
        this._showToast('ENERGY DRINK CONSUMED · +25% SPRINT SPEED FOR 60s', 'rgba(71,255,170,0.78)');
      },
    });
  }

  buildAll() {
    this.buildViceOceanDiner();
    this.buildSunburstLaundromat();
    this.buildAmmuNation();
    this.buildNationalBank();
    this.buildStarlightSafehouse();
    this.buildClubVice();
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

  _triggerActiveInteraction() {
    if (!this._activePrompt) return;
    this._activePrompt.onUse?.(this._lastContext);
  }

  getWaypoints() {
    return [
      { id: 'diner', label: 'Vice Ocean Diner & Grill', x: 22.0, y: WORLD.curbHeight, z: 36 },
      { id: 'laundromat', label: 'Sunburst Laundromat', x: -74.0, y: 0.08, z: 34 },
      { id: 'ammunation', label: 'Ammu-Nation Gun Store', x: -182.0, y: 0.16, z: 28.0 },
      { id: 'bank', label: 'Vice City National Bank', x: -182.0, y: 0.16, z: -28.0 },
      { id: 'safehouse', label: 'Starlight Safehouse Mansion', x: -72.0, y: 0.08, z: -36 },
      { id: 'club_vice', label: 'Club Vice', x: 22.0, y: WORLD.curbHeight, z: -40 },
      { id: 'pier2', label: 'Pier 2 · Vice Harbor', x: 105, y: 0.42, z: -195 },
      { id: 'plaza', label: 'Downtown Plaza Fountain', x: -172, y: 0.16, z: 0 },
    ];
  }

  update(dt, elapsed, context = {}) {
    if (this._isDisposed) return;
    this._lastContext = context || {};
    const playerPos = context?.playerPos || null;
    const safeDt = Math.min(Math.max(dt || 0.016, 0.001), 0.05);
    const safeElapsed = Number.isFinite(elapsed) ? elapsed : 0;

    // 1. Animate Staff & Customer NPCs
    for (let i = 0; i < this._staffNpcs.length; i++) {
      const n = this._staffNpcs[i];
      const t = safeElapsed + n.phase;
      if (n.role === 'chef') {
        n.char.rightArmPivot.rotation.x = -0.7 + Math.sin(t * 9.5) * 0.42;
        n.char.head.rotation.x = 0.18;
      } else if (n.role === 'cook') {
        const flip = Math.sin(t * (3.5 + this._dinerCookIntensity * 2.5));
        n.char.rightArmPivot.rotation.x = -0.85 + flip * 0.55;
        n.char.torso.rotation.y = Math.sin(t * 1.8) * 0.12;
      } else if (n.role === 'laundry_walk') {
        const wave = Math.sin(t * 0.85);
        const dir = Math.cos(t * 0.85) >= 0 ? 1 : -1;
        if (n.axis === 'x') {
          n.char.root.position.x = n.baseX + wave * n.walkSpan;
          n.char.root.rotation.y = dir > 0 ? Math.PI / 2 : -Math.PI / 2;
        } else {
          n.char.root.position.z = n.baseZ + wave * n.walkSpan;
          n.char.root.rotation.y = dir > 0 ? 0 : Math.PI;
        }
        n.char.leftLeg.rotation.x = Math.sin(t * 5.2) * 0.42;
        n.char.rightLeg.rotation.x = -Math.sin(t * 5.2) * 0.42;
      } else if (n.role === 'laundry_fold') {
        n.char.leftArmPivot.rotation.x = -0.8 + Math.sin(t * 3.0) * 0.25;
        n.char.rightArmPivot.rotation.x = -0.8 - Math.sin(t * 3.0) * 0.25;
      } else if (n.role === 'guard_patrol') {
        const offset = Math.sin(t * 0.6) * n.walkSpan;
        n.char.root.position.x = n.baseX + offset;
        n.char.root.rotation.y = Math.cos(t * 0.6) >= 0 ? Math.PI / 2 : -Math.PI / 2;
        n.char.leftLeg.rotation.x = Math.sin(t * 4.0) * 0.35;
        n.char.rightLeg.rotation.x = -Math.sin(t * 4.0) * 0.35;
      } else if (n.role === 'clerk' || n.role === 'guard_watch') {
        n.char.head.rotation.y = Math.sin(t * 0.9) * 0.35;
      }
    }

    // 2. Animate Laundromat 12 spinning washing machine drums
    for (let i = 0; i < this._washerDrums.length; i++) {
      const d = this._washerDrums[i];
      d.mesh.rotation.z += safeDt * d.speed;
    }

    // 3. Animate Diner steam InstancedMesh particles (reusing single _steamDummy Object3D)
    if (this._dinerSteamMesh) {
      const dummy = this._steamDummy;
      const steamBoost = 1 + this._dinerCookIntensity * 0.65;
      for (let i = 0; i < this._dinerSteamData.length; i++) {
        const p = this._dinerSteamData[i];
        p.yOffset += safeDt * p.speed * steamBoost;
        if (p.yOffset > 2.0) p.yOffset = 0;
        const norm = p.yOffset / 2.0;
        const scale = (0.45 + norm * 1.1) * (1 - norm * 0.35);
        dummy.position.set(
          p.baseX + Math.sin(safeElapsed * 2.2 + p.swayPhase) * 0.14,
          this._dinerFloorY + 1.12 + p.yOffset,
          p.baseZ + Math.cos(safeElapsed * 1.9 + p.swayPhase) * 0.12
        );
        dummy.scale.setScalar(Math.max(0.05, scale));
        dummy.updateMatrix();
        this._dinerSteamMesh.setMatrixAt(i, dummy.matrix);
      }
      this._dinerSteamMesh.instanceMatrix.needsUpdate = true;
    }

    // 4. Handle Diner Active Cooking & Eating Animation
    if (this._dinerActiveOrder) {
      const ord = this._dinerActiveOrder;
      ord.timer -= safeDt;
      if (ord.phase === 'cooking' && ord.timer <= 0) {
        ord.phase = 'eating';
        ord.timer = ord.eatDuration;
        this._dinerCookIntensity = 0;
        if (this._dinerMealGroup) {
          this._dinerMealGroup.visible = true;
          this._dinerMealVisuals.forEach((m) => m.scale.setScalar(1));
        }
        this._showToast(`ORDER SERVED AT BOOTH: ${ord.dish.name.toUpperCase()} · EATING...`, 'rgba(60,242,255,0.88)');
      } else if (ord.phase === 'eating') {
        const frac = Math.max(0.05, ord.timer / ord.eatDuration);
        this._dinerMealVisuals.forEach((m) => m.scale.setScalar(frac));
        if (ord.timer <= 0) {
          if (this._dinerMealGroup) this._dinerMealGroup.visible = false;
          this._completeDinerOrder(ord.dish);
          this._dinerActiveOrder = null;
        }
      }
    }

    // 5. Animate Ammu-Nation Range Targets
    for (let i = 0; i < this._rangeTargets.length; i++) {
      const rt = this._rangeTargets[i];
      rt.mesh.position.z = rt.baseZ + Math.sin(safeElapsed * 1.4 + rt.phase) * 0.9;
    }

    // 6. Animate Safehouse Live 3D TV (throttled strictly to 12 FPS & culled when far away)
    this._tvAnimAccum += safeDt;
    if (this._tvAnimAccum >= 1 / 12) {
      this._tvAnimAccum = 0;
      if (!playerPos || !this._tvOrigin || playerPos.distanceToSquared(this._tvOrigin) < 3600) {
        this._renderTvFrame(safeElapsed);
      }
    }

    // 7. Animate Club Vice & Vault Ring
    for (let i = 0; i < this._danceTiles.length; i++) {
      const t = this._danceTiles[i];
      const pulse = 0.65 + 0.55 * Math.sin(safeElapsed * 4.2 + t.phase);
      t.mat.color.copy(t.baseColor).multiplyScalar(pulse);
    }
    for (let i = 0; i < this._clubSpots.length; i++) {
      this._clubSpots[i].intensity = 18 + Math.sin(safeElapsed * 5.0 + i * 2.4) * 6;
    }
    if (this._vaultRing) {
      this._vaultRing.rotation.z = safeElapsed * 0.6;
    }

    // 8. Spatial Audio Attenuation
    if (this._audioCtx && this._audioCtx.state === 'running' && playerPos) {
      const now = this._audioCtx.currentTime;
      if (this._sizzleGain && this._dinerOrigin) {
        const dist = playerPos.distanceTo(this._dinerOrigin);
        const gain = dist < 14 ? Math.max(0, 1 - dist / 14) * (0.045 + this._dinerCookIntensity * 0.05) : 0;
        this._sizzleGain.gain.setTargetAtTime(gain, now, 0.12);
      }
      if (this._laundryGain && this._laundryOrigin) {
        const dist = playerPos.distanceTo(this._laundryOrigin);
        const rhythmic = 0.75 + 0.25 * Math.sin(safeElapsed * 5.5);
        const gain = dist < 14 ? Math.max(0, 1 - dist / 14) * 0.06 * rhythmic : 0;
        this._laundryGain.gain.setTargetAtTime(gain, now, 0.12);
      }
      if (this._tvGain && this._tvOsc && this._tvOrigin) {
        const dist = playerPos.distanceTo(this._tvOrigin);
        const gain = dist < 10 ? Math.max(0, 1 - dist / 10) * 0.015 : 0;
        this._tvGain.gain.setTargetAtTime(gain, now, 0.12);
        const notes = [146.83, 196.0, 220.0, 164.81];
        this._tvOsc.frequency.setTargetAtTime(
          notes[Math.floor(safeElapsed * (this._tvChannel + 2)) % notes.length],
          now,
          0.08
        );
      }
    }

    // 9. Proximity Prompt & Safehouse Cooldown Zone
    let bestItem = null;
    let bestDist = Infinity;

    if (playerPos && !context?.inVehicle && !this._modalOpen) {
      for (const item of this.interactables) {
        const dx = playerPos.x - item.x;
        const dz = playerPos.z - item.z;
        const dy = Math.abs(playerPos.y - item.y);
        const dist = Math.hypot(dx, dz);
        if (dy < 2.4 && dist <= item.radius && dist < bestDist) {
          bestDist = dist;
          bestItem = item;
        }
      }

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
        this._safehouseCooldownAccum += safeDt;
        if (this._safehouseCooldownAccum >= 1.0) {
          this._safehouseCooldownAccum = 0;
          if (typeof context?.onWantedCooldown === 'function') {
            context.onWantedCooldown(1);
          }
          this._emitEvent('vice:safehouse-cooldown', { active: true });
        }
        if (!bestItem && this._promptEl) {
          this._promptEl.textContent = 'STARLIGHT SAFEHOUSE · WANTED LEVEL COOLDOWN ZONE';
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

    if (typeof window !== 'undefined') {
      window.__viceInteriorPromptActive = Boolean(this._activePrompt);
    }

    if (this._toastTimer > 0) {
      this._toastTimer -= safeDt;
      if (this._toastTimer <= 0 && this._toastEl) {
        this._toastEl.style.opacity = '0';
      }
    }
  }

  dispose() {
    if (this._isDisposed) return;
    this._isDisposed = true;
    if (typeof window !== 'undefined' && this._onKeyDown) {
      window.removeEventListener('keydown', this._onKeyDown);
    }
    this._closeModal();
    this._promptEl?.remove();
    this._toastEl?.remove();

    if (this._audioCtx && this._audioCtx.state !== 'closed') {
      this._audioCtx.close().catch(() => {});
    }

    this._disposablesTextures.forEach((tex) => tex.dispose());
    this.group.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        mats.forEach((m) => m.dispose());
      }
    });
    this.scene.remove(this.group);
    if (this.scene.userData.__interiorBuilderInstance === this) {
      this.scene.userData.__interiorBuilderInstance = null;
    }
  }
}
