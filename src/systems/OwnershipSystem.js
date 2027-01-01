import * as THREE from 'three';

const STORAGE_KEY = 'ocean_drive_ownership_v1';

export const PROPERTIES = [
  {
    id: 'ocean_condo',
    name: 'Ocean Drive Art Deco Condo',
    district: 'OCEAN DRIVE',
    price: 15000,
    passiveIncome: 350,
    garageSlots: 2,
    hasHelipad: false,
    x: -16,
    z: -28,
    interiorSpawn: { x: -16, z: -24 },
    themeOptions: [
      { id: 'neon_miami', label: 'Neon Miami', wall: '#1f2336', accent: '#3cf2ff', light: '#ff5eb8' },
      { id: 'gold_deco', label: 'Art Deco Gold', wall: '#28221b', accent: '#d4b26a', light: '#ffd480' },
      { id: 'minimal_zen', label: 'Coastal Zen', wall: '#e5dfd5', accent: '#58b4a6', light: '#fff2de' },
    ],
    description: 'Oceanfront studio suite with neon balcony, save bed, wardrobe, 2-car garage & $350/45s rental income.',
  },
  {
    id: 'downtown_penthouse',
    name: 'Downtown Glass Penthouse',
    district: 'DOWNTOWN VICE',
    price: 45000,
    passiveIncome: 950,
    garageSlots: 4,
    hasHelipad: false,
    x: -176,
    z: -48,
    interiorSpawn: { x: -176, z: -44 },
    themeOptions: [
      { id: 'neon_miami', label: 'Cyber Skyline', wall: '#131824', accent: '#5ad1e8', light: '#7b61ff' },
      { id: 'gold_deco', label: 'Executive Gold', wall: '#1b1916', accent: '#d4b26a', light: '#ffe1a8' },
      { id: 'minimal_zen', label: 'Monolith White', wall: '#cfd6df', accent: '#2b3240', light: '#e8f1ff' },
    ],
    description: 'Panoramic high-rise loft overlooking National Bank Plaza with 4-car vault garage & $950/45s passive returns.',
  },
  {
    id: 'starlight_villa',
    name: 'Starlight Cliffside Villa',
    district: 'STARLIGHT HILLS',
    price: 120000,
    passiveIncome: 2200,
    garageSlots: 6,
    hasHelipad: true,
    x: -680,
    y: 38,
    z: -120,
    interiorSpawn: { x: -676, z: -116 },
    themeOptions: [
      { id: 'gold_deco', label: 'Mogul Estate', wall: '#241e18', accent: '#d4b26a', light: '#ffd685' },
      { id: 'neon_miami', label: 'Afterhours Villa', wall: '#161426', accent: '#e288b4', light: '#5ad1e8' },
      { id: 'minimal_zen', label: 'Mediterranean Limestone', wall: '#ece4d8', accent: '#7c6244', light: '#fff4df' },
    ],
    description: 'Hilltop mansion in Starlight Hills with infinity overlook, 6-car gallery, private helipad & $2,200/45s dividends.',
  },
];

export const DEALERSHIP_CATALOG = [
  { id: 'ferrari', name: 'Vice Inferno GT', kind: 'car', price: 0, model: '/models/cars/ferrari.glb', baseStats: '310 KM/H · RWD' },
  { id: 'red-sports-car', name: 'Banshee Carbon Coupe', kind: 'car', price: 42000, model: '/models/cars/red-sports-car.glb', baseStats: '295 KM/H · Twin-Turbo' },
  { id: 'silver-sedan-car', name: 'Oracle Executive Sedan', kind: 'car', price: 24000, model: '/models/cars/silver-sedan-car.glb', baseStats: '240 KM/H · Luxury' },
  { id: 'black-suv', name: 'Patriot Armored SUV', kind: 'car', price: 38000, model: '/models/cars/black-suv.glb', baseStats: '225 KM/H · Heavy 4x4' },
  { id: '1990s-family-sedan', name: 'Ocean Cruiser 94', kind: 'car', price: 12000, model: '/models/cars/1990s-family-sedan.glb', baseStats: '195 KM/H · Classic' },
  { id: 'police-interceptor', name: 'VCPD Interceptor', kind: 'car', price: 55000, model: '/models/cars/black-and-white-police-car.glb', baseStats: '275 KM/H · Pursuit' },
  { id: 'marlin_speedboat', name: 'Marlin Offshore 38', kind: 'boat', price: 65000, model: null, baseStats: '95 KTS · Watercraft' },
  { id: 'sparrow_heli', name: 'Sparrow Air-One', kind: 'heli', price: 140000, model: null, baseStats: '240 KM/H · VTOL' },
];

export const CUSTOMS_PAINTS = [
  { id: 'vice_red', name: 'Vice Sunset Red', hex: '#b81d2a', metalness: 0.72, roughness: 0.22 },
  { id: 'miami_cyan', name: 'Miami Cyan Pearl', hex: '#14a6c4', metalness: 0.8, roughness: 0.18 },
  { id: 'leonida_gold', name: 'Leonida Gold Pearl', hex: '#c89b3c', metalness: 0.85, roughness: 0.2 },
  { id: 'obsidian', name: 'Obsidian Metallic', hex: '#161920', metalness: 0.78, roughness: 0.25 },
  { id: 'emerald', name: 'Midnight Emerald', hex: '#0f5c43', metalness: 0.76, roughness: 0.22 },
  { id: 'ghost_white', name: 'Ghost Pearl White', hex: '#e8ecf2', metalness: 0.55, roughness: 0.16 },
];

export const CUSTOMS_RIMS = [
  { id: 'carbon', name: 'Carbon Sport', color: '#1b1d22', price: 0 },
  { id: 'chrome', name: 'Chrome Deep-Dish', color: '#d8dee8', price: 800 },
  { id: 'gold', name: 'Forged Leonida Gold', color: '#cfa652', price: 800 },
  { id: 'bronze', name: 'Matte Aero Bronze', color: '#785a3c', price: 800 },
];

export const CUSTOMS_TURBO = [
  { id: 'stock', name: 'Stock Factory', price: 0, mult: 1.0 },
  { id: 'stage1', name: 'Street Turbo Stage 1', price: 3500, mult: 1.12 },
  { id: 'stage2', name: 'Twin-Turbo Stage 2', price: 7500, mult: 1.24 },
  { id: 'stage3', name: 'Hyper-Tune Stage 3', price: 14000, mult: 1.38 },
];

export const CUSTOMS_NEON = [
  { id: 'none', name: 'No Underglow', color: null, price: 0 },
  { id: 'cyan', name: 'Vice Cyan Glow', color: '#2ae8ff', price: 1200 },
  { id: 'magenta', name: 'Ocean Magenta', color: '#ff42b0', price: 1200 },
  { id: 'gold', name: 'Starlight Gold', color: '#ffcb52', price: 1500 },
  { id: 'crimson', name: 'Inferno Crimson', color: '#ff3648', price: 1500 },
];

export const WARDROBE_OUTFITS = [
  { id: 'streetwear', name: 'Vice Streetwear', price: 0, topTint: null, bottomTint: null, desc: 'Signature Ocean Drive street look.' },
  { id: 'beachwear', name: 'Ocean Beachwear', price: 1200, topTint: '#4ad4d8', bottomTint: '#e3c898', desc: 'Linen resort shirt & sunlit board shorts.' },
  { id: 'red_carpet', name: 'Red-Carpet Tuxedo', price: 3500, topTint: '#161820', bottomTint: '#111218', desc: 'Tailored premiere tuxedo with gold lapel trim.' },
  { id: 'tactical_heist', name: 'Tactical Heist Suit', price: 8500, topTint: '#252b34', bottomTint: '#191d23', desc: 'Kevlar-weave stealth jumpsuit for Grand Union Ops.' },
];

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export class OwnershipSystem {
  constructor(scene, options = {}) {
    this.scene = scene;
    this.player = options.player || null;
    this.vehicle = options.vehicle || null;
    this.districts = options.districts || null;
    this.dialogue = options.dialogue || null;
    this.aircraftWatercraft = options.aircraftWatercraft || null;
    this.getCredits = options.getCredits || (() => window.__viceCredits ?? 0);
    this.onCreditsChange = options.onCreditsChange || (() => {});
    this.onHealRest = options.onHealRest || (() => {});
    this.onAdvanceTime = options.onAdvanceTime || (() => {});

    this.state = this._loadState();
    this.isOpen = false;
    this.activeHub = null;
    this.activeTab = 'overview';

    this._markersGroup = new THREE.Group();
    this._markersGroup.name = 'OwnershipMarkers';
    this.scene.add(this._markersGroup);
    this._markers = [];
    this._underglowLight = null;
    this._plateMesh = null;
    this._plateTexture = null;
    this._passiveTimer = 0;

    this.dealershipPos = { x: -122, z: -22 };
    this.wardrobePos = { x: -14, z: 42 };

    this._buildWorldMarkers();
    this._buildUI();
    this._applySavedOutfit();
    this._applySavedVehicleCustoms();
  }

  _defaultState() {
    return {
      ownedProperties: [],
      propertyThemes: {
        ocean_condo: 'neon_miami',
        downtown_penthouse: 'neon_miami',
        starlight_villa: 'gold_deco',
      },
      ownedVehicles: ['ferrari'],
      activeVehicle: 'ferrari',
      customs: {
        paintId: 'vice_red',
        rimId: 'carbon',
        turboId: 'stock',
        neonId: 'none',
        plate: 'VICE06',
      },
      unlockedPaints: ['vice_red'],
      unlockedRims: ['carbon'],
      unlockedTurbos: ['stock'],
      unlockedNeons: ['none'],
      unlockedPlates: ['VICE06'],
      ownedOutfits: ['streetwear'],
      equippedOutfit: 'streetwear',
    };
  }

  _loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return this._defaultState();
      const parsed = JSON.parse(raw);
      return this._normalizeState(parsed);
    } catch {
      return this._defaultState();
    }
  }

  _normalizeState(parsed) {
    const def = this._defaultState();
    if (!parsed || typeof parsed !== 'object') return def;
    return {
      ...def,
      ...parsed,
      propertyThemes: { ...def.propertyThemes, ...(parsed.propertyThemes || {}) },
      customs: { ...def.customs, ...(parsed.customs || {}) },
      ownedProperties: Array.isArray(parsed.ownedProperties) ? parsed.ownedProperties : def.ownedProperties,
      ownedVehicles: Array.isArray(parsed.ownedVehicles) && parsed.ownedVehicles.length ? parsed.ownedVehicles : def.ownedVehicles,
      ownedOutfits: Array.isArray(parsed.ownedOutfits) && parsed.ownedOutfits.length ? parsed.ownedOutfits : def.ownedOutfits,
      unlockedPaints: Array.isArray(parsed.unlockedPaints) && parsed.unlockedPaints.length ? parsed.unlockedPaints : def.unlockedPaints,
      unlockedRims: Array.isArray(parsed.unlockedRims) && parsed.unlockedRims.length ? parsed.unlockedRims : def.unlockedRims,
      unlockedTurbos: Array.isArray(parsed.unlockedTurbos) && parsed.unlockedTurbos.length ? parsed.unlockedTurbos : def.unlockedTurbos,
      unlockedNeons: Array.isArray(parsed.unlockedNeons) && parsed.unlockedNeons.length ? parsed.unlockedNeons : def.unlockedNeons,
      unlockedPlates: Array.isArray(parsed.unlockedPlates) && parsed.unlockedPlates.length ? parsed.unlockedPlates : def.unlockedPlates,
    };
  }

  _saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
    } catch {
      // Storage disabled gracefully
    }
  }

  exportState() {
    return JSON.parse(JSON.stringify(this.state));
  }

  importState(saved) {
    if (!saved) return;
    this.state = this._normalizeState(saved);
    this._saveState();
    this._refreshMarkerColors();
    this._applySavedOutfit();
    this._applySavedVehicleCustoms();
  }

  refreshOwnershipMarkers() {
    this._refreshMarkerColors();
  }

  applyEquippedOutfit(outfitId = null) {
    if (outfitId && WARDROBE_OUTFITS.some((o) => o.id === outfitId)) {
      this.state.equippedOutfit = outfitId;
    }
    this._applySavedOutfit();
  }

  getTotalPassiveIncomePerCycle() {
    let total = 0;
    for (const pid of this.state.ownedProperties) {
      const prop = PROPERTIES.find((p) => p.id === pid);
      if (prop?.passiveIncome) total += prop.passiveIncome;
    }
    return total;
  }

  _sampleGround(x, z) {
    return this.districts?.sampleGroundHeight?.(x, z) ?? 0;
  }

  _currentCredits() {
    return typeof window.__viceCredits === 'number' ? window.__viceCredits : this.getCredits();
  }

  _buildWorldMarkers() {
    const createMarker = (x, z, colorHex, kind, meta, explicitY = null) => {
      const sampled = this._sampleGround(x, z);
      const gy = typeof explicitY === 'number' ? Math.max(sampled, explicitY) : sampled;
      const group = new THREE.Group();
      group.position.set(x, gy, z);

      const post = new THREE.Mesh(
        new THREE.CylinderGeometry(0.05, 0.05, 1.45, 8),
        new THREE.MeshStandardMaterial({ color: '#1b1f27', metalness: 0.7, roughness: 0.3 })
      );
      post.position.y = 0.725;

      const board = new THREE.Mesh(
        new THREE.BoxGeometry(1.15, 0.65, 0.08),
        new THREE.MeshStandardMaterial({
          color: colorHex,
          emissive: colorHex,
          emissiveIntensity: 0.28,
          roughness: 0.35,
        })
      );
      board.position.y = 1.65;

      const ring = new THREE.Mesh(
        new THREE.RingGeometry(1.1, 1.45, 24),
        new THREE.MeshBasicMaterial({
          color: colorHex,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.7,
        })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.08;

      group.add(post, board, ring);
      this._markersGroup.add(group);
      this._markers.push({ group, board, ring, x, z, kind, meta });
    };

    for (const prop of PROPERTIES) {
      const owned = this.state.ownedProperties.includes(prop.id);
      createMarker(prop.x, prop.z, owned ? '#68d391' : '#d4b26a', 'property', prop, prop.y ?? null);
    }

    createMarker(this.dealershipPos.x, this.dealershipPos.z, '#5ad1e8', 'dealership', {
      name: 'Vice Motors & Customs Garage',
    });

    createMarker(this.wardrobePos.x, this.wardrobePos.z, '#e288b4', 'wardrobe', {
      name: 'Ocean Drive Atelier Wardrobe',
    });
  }

  _refreshMarkerColors() {
    for (const m of this._markers) {
      if (m.kind === 'property') {
        const owned = this.state.ownedProperties.includes(m.meta.id);
        const col = owned ? '#68d391' : '#d4b26a';
        m.board.material.color.set(col);
        m.board.material.emissive.set(col);
        m.ring.material.color.set(col);
      }
    }
  }

  _buildUI() {
    this.overlay = document.createElement('div');
    this.overlay.id = 'ownership-modal-overlay';
    Object.assign(this.overlay.style, {
      position: 'fixed',
      inset: '0',
      display: 'none',
      alignItems: 'center',
      justifyContent: 'center',
      background: 'rgba(6, 8, 13, 0.78)',
      backdropFilter: 'blur(12px)',
      WebkitBackdropFilter: 'blur(12px)',
      zIndex: '74',
      fontFamily: '"Inter", "Segoe UI", system-ui, -apple-system, sans-serif',
      pointerEvents: 'auto',
    });

    this.card = document.createElement('div');
    Object.assign(this.card.style, {
      width: 'min(740px, calc(100vw - 28px))',
      maxHeight: '84vh',
      display: 'flex',
      flexDirection: 'column',
      borderRadius: '10px',
      background: 'rgba(11, 14, 20, 0.96)',
      border: '1px solid rgba(212, 178, 106, 0.36)',
      boxShadow: '0 24px 64px rgba(0,0,0,0.75)',
      color: '#eef0f4',
      overflow: 'hidden',
    });

    this.headerEl = document.createElement('div');
    Object.assign(this.headerEl.style, {
      display: 'flex',
      justifyContent: 'space-between',
      alignItems: 'center',
      padding: '16px 20px',
      borderBottom: '1px solid rgba(255,255,255,0.08)',
    });

    this.tabsEl = document.createElement('div');
    Object.assign(this.tabsEl.style, {
      display: 'flex',
      gap: '8px',
      padding: '10px 20px',
      borderBottom: '1px solid rgba(255,255,255,0.06)',
      flexWrap: 'wrap',
    });

    this.bodyEl = document.createElement('div');
    Object.assign(this.bodyEl.style, {
      padding: '16px 20px',
      overflowY: 'auto',
      display: 'flex',
      flexDirection: 'column',
      gap: '12px',
    });

    this.card.append(this.headerEl, this.tabsEl, this.bodyEl);
    this.overlay.appendChild(this.card);
    document.body.appendChild(this.overlay);
  }

  getNearbyInteraction(pos) {
    if (!pos) return null;
    let best = null;
    let bestDist = 4.8;
    for (const m of this._markers) {
      const d = Math.hypot(pos.x - m.x, pos.z - m.z);
      if (d < bestDist) {
        bestDist = d;
        best = m;
      }
    }
    return best;
  }

  getPrompt(pos) {
    if (this.isOpen) return null;
    const hit = this.getNearbyInteraction(pos);
    if (!hit) return null;
    if (hit.kind === 'property') {
      const owned = this.state.ownedProperties.includes(hit.meta.id);
      return {
        key: 'E',
        text: owned
          ? `ENTER ${hit.meta.name.toUpperCase()} (HOME / GARAGE)`
          : `BUY ${hit.meta.name.toUpperCase()} ($${hit.meta.price.toLocaleString('en-US')})`,
      };
    }
    if (hit.kind === 'dealership') {
      return { key: 'E', text: 'VICE MOTORS DEALERSHIP & CUSTOMS' };
    }
    if (hit.kind === 'wardrobe') {
      return { key: 'E', text: 'ATELIER WARDROBE & OUTFITS' };
    }
    return null;
  }

  handleInteract(pos) {
    const hit = this.getNearbyInteraction(pos);
    if (!hit) return false;
    if (hit.kind === 'property') {
      this.openHub('property', hit.meta.id);
      return true;
    }
    if (hit.kind === 'dealership') {
      this.openHub('dealership');
      return true;
    }
    if (hit.kind === 'wardrobe') {
      this.openHub('wardrobe');
      return true;
    }
    return false;
  }

  openHub(kind, propertyId = null) {
    this.activeHub = { kind, propertyId };
    this.activeTab = kind === 'property' ? 'overview' : kind === 'dealership' ? 'showroom' : 'wardrobe';
    this.isOpen = true;
    if (typeof window !== 'undefined') window.__viceModalOpen = true;
    this.overlay.style.display = 'flex';
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
    this._renderModal();
  }

  close() {
    this.isOpen = false;
    if (typeof window !== 'undefined') window.__viceModalOpen = false;
    this.overlay.style.display = 'none';
  }

  _spendCredits(amount) {
    if (amount <= 0) return true;
    const bal = this._currentCredits();
    if (bal < amount) return false;
    this.onCreditsChange(-amount);
    return true;
  }

  _applyDisabledBtnStyle(btn, disabled) {
    btn.disabled = Boolean(disabled);
    if (disabled) {
      btn.style.opacity = '0.45';
      btn.style.cursor = 'not-allowed';
      btn.style.filter = 'grayscale(0.45)';
    }
  }

  _renderModal() {
    if (!this.activeHub) return;
    const credits = this._currentCredits();
    const { kind, propertyId } = this.activeHub;
    const prop = propertyId ? PROPERTIES.find((p) => p.id === propertyId) : null;

    let kicker = 'VICE CITY PORTFOLIO';
    let title = 'Ownership Hub';
    if (kind === 'property' && prop) {
      kicker = `${prop.district} · REAL ESTATE`;
      title = prop.name;
    } else if (kind === 'dealership') {
      kicker = 'VICE MOTORS & CUSTOMS GARAGE';
      title = 'Dealership & Tuning Bay';
    } else if (kind === 'wardrobe') {
      kicker = 'OCEAN DRIVE ATELIER';
      title = 'Owned Clothing Wardrobe';
    }

    this.headerEl.innerHTML = `
      <div>
        <div style="font-size:10px;letter-spacing:0.18em;color:#d4b26a;font-weight:600;">${escapeHtml(kicker)}</div>
        <div style="font-size:18px;font-weight:600;margin-top:3px;">${escapeHtml(title)}</div>
      </div>
      <div style="display:flex;align-items:center;gap:12px;">
        <span style="font-size:13px;font-weight:600;color:#68d391;">$${Number(credits).toLocaleString('en-US')}</span>
        <button id="own-close-btn" type="button" style="padding:6px 12px;border-radius:5px;border:1px solid rgba(255,255,255,0.14);background:rgba(255,255,255,0.06);color:#eef0f4;font-size:10px;letter-spacing:0.12em;cursor:pointer;">[ESC] CLOSE</button>
      </div>
    `;
    this.headerEl.querySelector('#own-close-btn')?.addEventListener('click', () => this.close());

    this.tabsEl.innerHTML = '';
    const tabs = [];
    if (kind === 'property' && prop) {
      tabs.push({ id: 'overview', label: 'Residence & Interior' });
      if (this.state.ownedProperties.includes(prop.id)) {
        tabs.push({ id: 'garage', label: `Garage (${prop.garageSlots})` });
        tabs.push({ id: 'customs', label: 'Customs Bay' });
        tabs.push({ id: 'wardrobe', label: 'Wardrobe' });
      }
    } else if (kind === 'dealership') {
      tabs.push({ id: 'showroom', label: 'Dealership Showroom' });
      tabs.push({ id: 'customs', label: 'Customs Tuning' });
      tabs.push({ id: 'garage', label: 'My Garage' });
    } else {
      tabs.push({ id: 'wardrobe', label: 'Saved Outfits' });
    }

    for (const t of tabs) {
      const active = this.activeTab === t.id;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = t.label;
      Object.assign(btn.style, {
        padding: '7px 12px',
        borderRadius: '5px',
        border: `1px solid ${active ? 'rgba(212,178,106,0.65)' : 'rgba(255,255,255,0.1)'}`,
        background: active ? 'rgba(212,178,106,0.2)' : 'rgba(255,255,255,0.04)',
        color: active ? '#d4b26a' : 'rgba(238,240,244,0.75)',
        fontSize: '11px',
        fontWeight: '600',
        cursor: 'pointer',
      });
      btn.addEventListener('click', () => {
        this.activeTab = t.id;
        this._renderModal();
      });
      this.tabsEl.appendChild(btn);
    }

    this.bodyEl.innerHTML = '';
    if (this.activeTab === 'overview' && prop) {
      this._renderPropertyOverview(prop);
    } else if (this.activeTab === 'showroom') {
      this._renderShowroom();
    } else if (this.activeTab === 'garage') {
      this._renderGarage();
    } else if (this.activeTab === 'customs') {
      this._renderCustoms();
    } else if (this.activeTab === 'wardrobe') {
      this._renderWardrobe();
    }
  }

  _renderPropertyOverview(prop) {
    const owned = this.state.ownedProperties.includes(prop.id);
    const activeTheme = this.state.propertyThemes[prop.id] || prop.themeOptions[0].id;
    const credits = this._currentCredits();

    const info = document.createElement('div');
    info.style.cssText = 'padding:14px;border-radius:8px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.08);';
    info.innerHTML = `
      <div style="font-size:13px;line-height:1.5;color:rgba(238,240,244,0.88);">${escapeHtml(prop.description)}</div>
      <div style="font-size:11px;color:#d4b26a;margin-top:8px;">Garage Capacity: ${prop.garageSlots} Vehicles · Passive Yield: +$${prop.passiveIncome}/45s${prop.hasHelipad ? ' · Private Helipad Included' : ''}</div>
    `;
    this.bodyEl.appendChild(info);

    if (!owned) {
      const canAfford = credits >= prop.price;
      const buyBtn = document.createElement('button');
      buyBtn.type = 'button';
      buyBtn.textContent = canAfford
        ? `PURCHASE DEED · $${prop.price.toLocaleString('en-US')}`
        : `INSUFFICIENT FUNDS ($${prop.price.toLocaleString('en-US')} REQUIRED)`;
      Object.assign(buyBtn.style, {
        padding: '12px 16px',
        borderRadius: '6px',
        border: `1px solid ${canAfford ? 'rgba(104,211,145,0.55)' : 'rgba(224,90,104,0.45)'}`,
        background: canAfford ? 'rgba(104,211,145,0.18)' : 'rgba(224,90,104,0.12)',
        color: '#eef0f4',
        fontSize: '12px',
        fontWeight: '600',
        letterSpacing: '0.1em',
        cursor: 'pointer',
      });
      this._applyDisabledBtnStyle(buyBtn, !canAfford);
      buyBtn.addEventListener('click', () => {
        if (!this._spendCredits(prop.price)) return;
        this.state.ownedProperties.push(prop.id);
        this._saveState();
        this._refreshMarkerColors();
        this.dialogue?.startSequence?.(
          [{ speaker: 'RAFAEL', text: `Deed recorded for ${prop.name}. Passive income (+$${prop.passiveIncome}/45s) & private garage are now live.` }],
          { autoAdvanceMs: 3600 }
        );
        this._renderModal();
      });
      this.bodyEl.appendChild(buyBtn);
      return;
    }

    const actionsRow = document.createElement('div');
    actionsRow.style.cssText = 'display:flex;gap:10px;flex-wrap:wrap;';
    const sleepBtn = document.createElement('button');
    sleepBtn.type = 'button';
    sleepBtn.textContent = 'SAVE GAME & REST IN BED (HEAL 100% +6H)';
    Object.assign(sleepBtn.style, {
      flex: '1',
      padding: '11px 14px',
      borderRadius: '6px',
      border: '1px solid rgba(104,211,145,0.5)',
      background: 'rgba(104,211,145,0.16)',
      color: '#eef0f4',
      fontSize: '11px',
      fontWeight: '600',
      cursor: 'pointer',
    });
    sleepBtn.addEventListener('click', () => {
      this._saveState();
      this.onHealRest();
      this.onAdvanceTime(6);
      this.dialogue?.startSequence?.(
        [{ speaker: 'MARCUS', text: `Progress saved at ${prop.name}. Health & stamina fully restored.` }],
        { autoAdvanceMs: 2800 }
      );
      this.close();
    });
    actionsRow.appendChild(sleepBtn);
    this.bodyEl.appendChild(actionsRow);

    const themeHdr = document.createElement('div');
    themeHdr.style.cssText = 'font-size:11px;font-weight:600;letter-spacing:0.12em;color:#d4b26a;text-transform:uppercase;margin-top:4px;';
    themeHdr.textContent = 'Interior Lighting & Furniture Theme';
    this.bodyEl.appendChild(themeHdr);

    const themeGrid = document.createElement('div');
    themeGrid.style.cssText = 'display:grid;grid-template-columns:repeat(3,1fr);gap:8px;';
    for (const th of prop.themeOptions) {
      const sel = activeTheme === th.id;
      const b = document.createElement('button');
      b.type = 'button';
      Object.assign(b.style, {
        padding: '10px',
        borderRadius: '6px',
        border: `1px solid ${sel ? 'rgba(212,178,106,0.75)' : 'rgba(255,255,255,0.1)'}`,
        background: sel ? 'rgba(212,178,106,0.18)' : 'rgba(255,255,255,0.04)',
        color: '#eef0f4',
        textAlign: 'left',
        cursor: 'pointer',
      });
      b.innerHTML = `
        <div style="display:flex;align-items:center;gap:6px;margin-bottom:4px;">
          <span style="width:12px;height:12px;border-radius:3px;background:${escapeHtml(th.light)};border:1px solid rgba(255,255,255,0.2);"></span>
          <span style="font-size:11px;font-weight:600;">${escapeHtml(th.label)}</span>
        </div>
        <div style="font-size:9.5px;color:rgba(238,240,244,0.6);">${sel ? 'ACTIVE THEME' : 'APPLY THEME'}</div>
      `;
      b.addEventListener('click', () => {
        this.state.propertyThemes[prop.id] = th.id;
        this._saveState();
        this._renderModal();
      });
      themeGrid.appendChild(b);
    }
    this.bodyEl.appendChild(themeGrid);
  }

  _renderShowroom() {
    const credits = this._currentCredits();
    for (const item of DEALERSHIP_CATALOG) {
      const owned = this.state.ownedVehicles.includes(item.id);
      const isActive = this.state.activeVehicle === item.id;
      const insufficient = !owned && credits < item.price;

      const row = document.createElement('div');
      row.style.cssText = 'display:flex;justify-content:space-between;align-items:center;padding:10px 12px;border-radius:7px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.08);gap:10px;';
      row.innerHTML = `
        <div>
          <div style="font-size:12.5px;font-weight:600;color:${isActive ? '#d4b26a' : '#eef0f4'};">${escapeHtml(item.name)}</div>
          <div style="font-size:10px;color:rgba(238,240,244,0.6);margin-top:2px;">${escapeHtml(item.kind.toUpperCase())} · ${escapeHtml(item.baseStats)}</div>
        </div>
        <button type="button" style="padding:7px 12px;border-radius:5px;border:1px solid ${insufficient ? 'rgba(255,255,255,0.16)' : 'rgba(90,209,232,0.5)'};background:${insufficient ? 'rgba(255,255,255,0.05)' : 'rgba(90,209,232,0.16)'};color:#eef0f4;font-size:10px;font-weight:600;cursor:pointer;">
          ${isActive ? 'DELIVERED' : owned ? 'SUMMON' : `BUY $${item.price.toLocaleString('en-US')}`}
        </button>
      `;
      const btn = row.querySelector('button');
      this._applyDisabledBtnStyle(btn, insufficient);
      btn.addEventListener('click', async () => {
        if (!owned) {
          if (!this._spendCredits(item.price)) return;
          this.state.ownedVehicles.push(item.id);
        }
        await this._summonOwnedVehicle(item);
        this._renderModal();
      });
      this.bodyEl.appendChild(row);
    }
  }

  _renderGarage() {
    const ownedList = DEALERSHIP_CATALOG.filter((v) => this.state.ownedVehicles.includes(v.id));
    for (const item of ownedList) {
      const isActive = this.state.activeVehicle === item.id;
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;justify-content:space-between;align-items:center;padding:10px 12px;border-radius:7px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.08);';
      row.innerHTML = `
        <div>
          <div style="font-size:12.5px;font-weight:600;color:${isActive ? '#d4b26a' : '#eef0f4'};">${escapeHtml(item.name)}</div>
          <div style="font-size:10px;color:rgba(238,240,244,0.6);">Plate: ${escapeHtml(this.state.customs.plate)} · ${escapeHtml(item.baseStats)}</div>
        </div>
        <button type="button" style="padding:7px 12px;border-radius:5px;border:1px solid rgba(212,178,106,0.5);background:rgba(212,178,106,0.16);color:#eef0f4;font-size:10px;font-weight:600;cursor:pointer;">
          ${isActive ? 'PARK OUTSIDE' : 'DRIVE OUT'}
        </button>
      `;
      row.querySelector('button').addEventListener('click', async () => {
        await this._summonOwnedVehicle(item);
        this.close();
      });
      this.bodyEl.appendChild(row);
    }
  }

  async _summonOwnedVehicle(item) {
    this.state.activeVehicle = item.id;
    this._saveState();

    const activeChar = this.player?.getActive?.();
    const px = activeChar?.pivot?.position?.x ?? 0;
    const pz = activeChar?.pivot?.position?.z ?? 0;
    const yaw = activeChar?.yaw ?? 0;
    const spawnX = px + Math.sin(yaw) * 4.5 + 2.0;
    const spawnZ = pz + Math.cos(yaw) * 4.5;
    const gy = this._sampleGround(spawnX, spawnZ);

    if (item.kind === 'boat' || item.kind === 'heli') {
      const craftKind = item.kind === 'boat' ? 'speedboat' : 'helicopter';
      this.aircraftWatercraft?.spawnVehicle?.(craftKind, new THREE.Vector3(spawnX, gy + 1.0, spawnZ));
      this.dialogue?.startSequence?.(
        [{ speaker: 'ELENA', text: `${item.name} dispatched to your coordinates. Watch the sky/shoreline!` }],
        { autoAdvanceMs: 3200 }
      );
      return;
    }

    if (item.model && typeof this.vehicle?.hijackVehicleModel === 'function') {
      try {
        if (this.vehicle.state === 'driving' || this.vehicle.state === 'entering') {
          this.vehicle.exit?.();
        }
        await this.vehicle.hijackVehicleModel(item.model, new THREE.Vector3(spawnX, gy, spawnZ), yaw, activeChar);
        if (activeChar) activeChar.inVehicle = true;
      } catch {
        // Fallback smoothly if swap skipped
      }
    } else {
      const body = this.vehicle?.chassisBody || this.vehicle?.body;
      if (body) {
        body.position.set(spawnX, gy + 1.05, spawnZ);
        body.velocity.set(0, 0, 0);
        body.angularVelocity.set(0, 0, 0);
        body.quaternion.setFromEuler(0, yaw, 0);
        body.wakeUp?.();
      }
      this.vehicle?.syncVisuals?.();
    }
    this._applySavedVehicleCustoms();
  }

  _renderCustoms() {
    const c = this.state.customs;
    const credits = this._currentCredits();

    const paintLbl = document.createElement('div');
    paintLbl.style.cssText = 'font-size:10.5px;font-weight:600;letter-spacing:0.12em;color:#d4b26a;text-transform:uppercase;';
    paintLbl.textContent = 'Pearlescent / Metallic Paint ($500 unlock · free reapply)';
    this.bodyEl.appendChild(paintLbl);

    const paintGrid = document.createElement('div');
    paintGrid.style.cssText = 'display:grid;grid-template-columns:repeat(3,1fr);gap:6px;';
    for (const p of CUSTOMS_PAINTS) {
      const sel = c.paintId === p.id;
      const unlocked = this.state.unlockedPaints.includes(p.id);
      const insufficient = !unlocked && credits < 500;
      const b = document.createElement('button');
      b.type = 'button';
      b.style.cssText = `display:flex;align-items:center;gap:7px;padding:8px;border-radius:6px;border:1px solid ${sel ? 'rgba(212,178,106,0.75)' : 'rgba(255,255,255,0.1)'};background:${sel ? 'rgba(212,178,106,0.16)' : 'rgba(255,255,255,0.04)'};color:#eef0f4;font-size:10.5px;cursor:pointer;`;
      b.innerHTML = `<span style="width:14px;height:14px;border-radius:50%;background:${escapeHtml(p.hex)};border:1px solid rgba(255,255,255,0.3);flex-shrink:0;"></span><span>${escapeHtml(p.name)}${sel ? ' (ACTIVE)' : unlocked ? ' (OWNED)' : ' ($500)'}</span>`;
      this._applyDisabledBtnStyle(b, insufficient);
      b.addEventListener('click', () => {
        if (!unlocked) {
          if (!this._spendCredits(500)) return;
          this.state.unlockedPaints.push(p.id);
        }
        c.paintId = p.id;
        this._saveState();
        this._applySavedVehicleCustoms();
        this._renderModal();
      });
      paintGrid.appendChild(b);
    }
    this.bodyEl.appendChild(paintGrid);

    const rimLbl = document.createElement('div');
    rimLbl.style.cssText = 'font-size:10.5px;font-weight:600;letter-spacing:0.12em;color:#d4b26a;text-transform:uppercase;margin-top:4px;';
    rimLbl.textContent = 'Wheel Rims ($800 unlock · free reapply)';
    this.bodyEl.appendChild(rimLbl);

    const rimGrid = document.createElement('div');
    rimGrid.style.cssText = 'display:grid;grid-template-columns:repeat(4,1fr);gap:6px;';
    for (const r of CUSTOMS_RIMS) {
      const sel = c.rimId === r.id;
      const unlocked = this.state.unlockedRims.includes(r.id);
      const insufficient = !unlocked && r.price > 0 && credits < r.price;
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = `${r.name}${sel ? ' ✓' : unlocked ? '' : ` ($${r.price})`}`;
      b.style.cssText = `padding:8px;border-radius:6px;border:1px solid ${sel ? 'rgba(212,178,106,0.75)' : 'rgba(255,255,255,0.1)'};background:${sel ? 'rgba(212,178,106,0.16)' : 'rgba(255,255,255,0.04)'};color:#eef0f4;font-size:10px;cursor:pointer;`;
      this._applyDisabledBtnStyle(b, insufficient);
      b.addEventListener('click', () => {
        if (!unlocked) {
          if (!this._spendCredits(r.price)) return;
          this.state.unlockedRims.push(r.id);
        }
        c.rimId = r.id;
        this._saveState();
        this._applySavedVehicleCustoms();
        this._renderModal();
      });
      rimGrid.appendChild(b);
    }
    this.bodyEl.appendChild(rimGrid);

    const turboLbl = document.createElement('div');
    turboLbl.style.cssText = 'font-size:10.5px;font-weight:600;letter-spacing:0.12em;color:#d4b26a;text-transform:uppercase;margin-top:4px;';
    turboLbl.textContent = 'Turbo Engine Tuning (Boosts Acceleration & Top Speed)';
    this.bodyEl.appendChild(turboLbl);

    const turboGrid = document.createElement('div');
    turboGrid.style.cssText = 'display:grid;grid-template-columns:repeat(2,1fr);gap:6px;';
    for (const t of CUSTOMS_TURBO) {
      const sel = c.turboId === t.id;
      const unlocked = this.state.unlockedTurbos.includes(t.id);
      const insufficient = !unlocked && t.price > 0 && credits < t.price;
      const b = document.createElement('button');
      b.type = 'button';
      const costTxt = sel ? '(EQUIPPED)' : unlocked ? '(OWNED)' : t.price ? `($${t.price.toLocaleString('en-US')})` : '(FREE)';
      b.textContent = `${t.name} ${costTxt}`;
      b.style.cssText = `padding:8px;border-radius:6px;border:1px solid ${sel ? 'rgba(90,209,232,0.75)' : 'rgba(255,255,255,0.1)'};background:${sel ? 'rgba(90,209,232,0.16)' : 'rgba(255,255,255,0.04)'};color:#eef0f4;font-size:10.5px;cursor:pointer;`;
      this._applyDisabledBtnStyle(b, insufficient);
      b.addEventListener('click', () => {
        if (!unlocked && t.price > 0) {
          if (!this._spendCredits(t.price)) return;
          this.state.unlockedTurbos.push(t.id);
        } else if (!unlocked) {
          this.state.unlockedTurbos.push(t.id);
        }
        c.turboId = t.id;
        this._saveState();
        this._applySavedVehicleCustoms();
        this._renderModal();
      });
      turboGrid.appendChild(b);
    }
    this.bodyEl.appendChild(turboGrid);

    const neonLbl = document.createElement('div');
    neonLbl.style.cssText = 'font-size:10.5px;font-weight:600;letter-spacing:0.12em;color:#d4b26a;text-transform:uppercase;margin-top:4px;';
    neonLbl.textContent = 'Neon Underglow Kit (Charge Once Per Unlock)';
    this.bodyEl.appendChild(neonLbl);

    const neonGrid = document.createElement('div');
    neonGrid.style.cssText = 'display:grid;grid-template-columns:repeat(5,1fr);gap:6px;';
    for (const n of CUSTOMS_NEON) {
      const sel = c.neonId === n.id;
      const unlocked = this.state.unlockedNeons.includes(n.id);
      const insufficient = !unlocked && n.price > 0 && credits < n.price;
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = `${n.name.split(' ')[0]}${sel ? ' ✓' : unlocked ? '' : ` ($${n.price})`}`;
      b.style.cssText = `padding:8px 4px;border-radius:6px;border:1px solid ${sel ? 'rgba(226,136,180,0.8)' : 'rgba(255,255,255,0.1)'};background:${sel ? 'rgba(226,136,180,0.18)' : 'rgba(255,255,255,0.04)'};color:#eef0f4;font-size:10px;cursor:pointer;`;
      this._applyDisabledBtnStyle(b, insufficient);
      b.addEventListener('click', () => {
        if (!unlocked && n.price > 0) {
          if (!this._spendCredits(n.price)) return;
          this.state.unlockedNeons.push(n.id);
        } else if (!unlocked) {
          this.state.unlockedNeons.push(n.id);
        }
        c.neonId = n.id;
        this._saveState();
        this._applySavedVehicleCustoms();
        this._renderModal();
      });
      neonGrid.appendChild(b);
    }
    this.bodyEl.appendChild(neonGrid);

    const plateRow = document.createElement('div');
    plateRow.style.cssText = 'display:flex;align-items:center;gap:8px;margin-top:6px;';
    plateRow.innerHTML = `
      <span style="font-size:10.5px;font-weight:600;letter-spacing:0.12em;color:#d4b26a;">3D LICENSE PLATE ($250 once per plate):</span>
      <input id="custom-plate-input" type="text" maxlength="8" value="${escapeHtml(c.plate)}" style="padding:6px 10px;border-radius:5px;border:1px solid rgba(255,255,255,0.2);background:rgba(0,0,0,0.45);color:#eef0f4;font-size:12px;letter-spacing:0.14em;text-transform:uppercase;width:120px;" />
      <button id="save-plate-btn" type="button" style="padding:6px 12px;border-radius:5px;border:1px solid rgba(212,178,106,0.55);background:rgba(212,178,106,0.18);color:#eef0f4;font-size:10.5px;font-weight:600;cursor:pointer;">APPLY PLATE</button>
    `;
    const plateBtn = plateRow.querySelector('#save-plate-btn');
    const plateInput = plateRow.querySelector('#custom-plate-input');
    const syncPlateBtnState = () => {
      const cleaned = String(plateInput?.value || 'VICE06').toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 8) || 'VICE06';
      const needsPay = !this.state.unlockedPlates.includes(cleaned) && this._currentCredits() < 250;
      plateBtn.disabled = needsPay;
      plateBtn.style.opacity = needsPay ? '0.45' : '1';
      plateBtn.style.cursor = needsPay ? 'not-allowed' : 'pointer';
    };
    syncPlateBtnState();
    plateInput?.addEventListener('input', syncPlateBtnState);
    plateBtn?.addEventListener('click', () => {
      const cleaned = String(plateInput?.value || 'VICE06').toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 8) || 'VICE06';
      if (!this.state.unlockedPlates.includes(cleaned)) {
        if (!this._spendCredits(250)) return;
        this.state.unlockedPlates.push(cleaned);
      }
      c.plate = cleaned;
      this._saveState();
      this._applySavedVehicleCustoms();
      this._renderModal();
    });
    this.bodyEl.appendChild(plateRow);
  }

  _update3DLicensePlate(root, plateText) {
    if (!root) return;
    if (this._plateMesh) {
      this._plateMesh.parent?.remove(this._plateMesh);
      this._plateMesh.geometry?.dispose?.();
      this._plateMesh.material?.dispose?.();
      this._plateMesh = null;
    }
    if (this._plateTexture) {
      this._plateTexture.dispose();
      this._plateTexture = null;
    }

    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    const grad = ctx.createLinearGradient(0, 0, 0, 128);
    grad.addColorStop(0, '#f3f6fa');
    grad.addColorStop(0.7, '#e2e9f2');
    grad.addColorStop(1, '#58c9d8');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = '#d4b26a';
    ctx.lineWidth = 6;
    ctx.strokeRect(4, 4, 248, 120);

    ctx.fillStyle = '#c9386b';
    ctx.font = 'bold 20px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('VICE CITY', 128, 30);

    ctx.fillStyle = '#142033';
    ctx.font = '900 48px "Segoe UI", monospace';
    ctx.fillText(String(plateText || 'VICE06').toUpperCase(), 128, 92);

    this._plateTexture = new THREE.CanvasTexture(canvas);
    this._plateTexture.colorSpace = THREE.SRGBColorSpace;
    this._plateTexture.needsUpdate = true;

    const plateMat = new THREE.MeshStandardMaterial({
      map: this._plateTexture,
      roughness: 0.35,
      metalness: 0.25,
    });
    const plateMesh = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.2, 0.025), plateMat);
    plateMesh.name = 'CustomLicensePlate3D';

    let zRear = -2.18;
    let yBumper = 0.44;
    try {
      const box = new THREE.Box3().setFromObject(root);
      if (!box.isEmpty()) {
        const localMin = root.worldToLocal(box.min.clone());
        zRear = Math.min(-1.5, localMin.z - 0.02);
        yBumper = Math.max(0.32, localMin.y + 0.34);
      }
    } catch {
      // Safe fallback dimensions
    }
    plateMesh.position.set(0, yBumper, zRear);
    plateMesh.rotation.y = Math.PI;
    root.add(plateMesh);
    this._plateMesh = plateMesh;
  }

  _applySavedVehicleCustoms() {
    if (!this.vehicle) return;
    const c = this.state.customs;
    const paint = CUSTOMS_PAINTS.find((p) => p.id === c.paintId) || CUSTOMS_PAINTS[0];
    const rim = CUSTOMS_RIMS.find((r) => r.id === c.rimId) || CUSTOMS_RIMS[0];
    const turbo = CUSTOMS_TURBO.find((t) => t.id === c.turboId) || CUSTOMS_TURBO[0];
    const neon = CUSTOMS_NEON.find((n) => n.id === c.neonId) || CUSTOMS_NEON[0];

    const excludeRe = /(glass|window|windshield|headlight|taillight|light|lamp|tire|rubber|brake|caliper|disc|interior|seat|dash|steering|exhaust|grille|plate|badge|emblem|chrome)/i;
    const rimRe = /(wheel|rim|hub|alloy|spoke)/i;
    const exteriorRe = /(body|chassis|hood|bonnet|door|fender|bumper|roof|trunk|boot|spoiler|wing|mirror|skirt|quarter|panel|car|paint|shell|frame|exterior|trim|scoop|lip|splitter|diffuser)/i;

    const root = this.vehicle.chassisMesh || this.vehicle.root;
    if (root) {
      root.traverse((mesh) => {
        if (!mesh.isMesh || !mesh.material) return;
        const name = mesh.name || '';
        if (name === 'CustomLicensePlate3D') return;

        const cloneMat = (m) => {
          if (!m) return m;
          if (m.userData?.__ownCloned) return m;
          const cloned = m.clone();
          cloned.userData = { ...(m.userData || {}), __ownCloned: true };
          return cloned;
        };

        const rawMats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        let mutated = false;
        const nextMats = rawMats.map((orig) => {
          if (!orig?.color) return orig;
          const combined = `${name} ${orig.name || ''}`;
          if (rimRe.test(combined) && !/(tire|rubber)/i.test(combined)) {
            const m = cloneMat(orig);
            m.color.set(rim.color);
            mutated = true;
            return m;
          }
          if (excludeRe.test(combined) || orig.transparent) return orig;
          if (exteriorRe.test(combined) || orig.metalness >= 0.35) {
            const m = cloneMat(orig);
            m.color.set(paint.hex);
            if ('metalness' in m) m.metalness = paint.metalness;
            if ('roughness' in m) m.roughness = paint.roughness;
            mutated = true;
            return m;
          }
          return orig;
        });
        if (mutated) {
          mesh.material = Array.isArray(mesh.material) ? nextMats : nextMats[0];
        }
      });

      this._update3DLicensePlate(root, c.plate);

      if (!this._underglowLight) {
        this._underglowLight = new THREE.PointLight('#2ae8ff', 0, 7.5, 1.8);
        this._underglowLight.position.set(0, 0.2, 0);
      }
      if (this._underglowLight.parent !== root) {
        root.add(this._underglowLight);
      }
      if (neon.color) {
        this._underglowLight.color.set(neon.color);
        this._underglowLight.intensity = 6.5;
      } else {
        this._underglowLight.intensity = 0;
      }
    }

    if (typeof this.vehicle.setPerformanceMult === 'function') {
      this.vehicle.setPerformanceMult(turbo.mult);
    } else {
      if (typeof this.vehicle.maxEngineForce === 'number') {
        if (this.vehicle._baseEngineForce === undefined) {
          this.vehicle._baseEngineForce = this.vehicle.maxEngineForce;
        }
        this.vehicle.maxEngineForce = this.vehicle._baseEngineForce * turbo.mult;
      }
      if (typeof this.vehicle.engineForce === 'number') {
        if (this.vehicle._baseEngineForceVal === undefined) {
          this.vehicle._baseEngineForceVal = this.vehicle.engineForce;
        }
        this.vehicle.engineForce = this.vehicle._baseEngineForceVal * turbo.mult;
      }
      if (typeof this.vehicle.maxSpeedKmh === 'number') {
        if (this.vehicle._baseMaxSpeedKmh === undefined) {
          this.vehicle._baseMaxSpeedKmh = this.vehicle.maxSpeedKmh;
        }
        this.vehicle.maxSpeedKmh = Math.round(this.vehicle._baseMaxSpeedKmh * (1 + (turbo.mult - 1) * 0.7));
      }
      this.vehicle.performanceMult = turbo.mult;
    }

    const paintInd = document.getElementById('paint-ind');
    if (paintInd) {
      paintInd.textContent = `${paint.name} · ${c.plate}`;
    }
  }

  _renderWardrobe() {
    const credits = this._currentCredits();
    for (const outfit of WARDROBE_OUTFITS) {
      const owned = this.state.ownedOutfits.includes(outfit.id);
      const equipped = this.state.equippedOutfit === outfit.id;
      const insufficient = !owned && credits < outfit.price;
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;justify-content:space-between;align-items:center;padding:11px 13px;border-radius:7px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.08);gap:12px;';
      row.innerHTML = `
        <div>
          <div style="font-size:12.5px;font-weight:600;color:${equipped ? '#e288b4' : '#eef0f4'};">${escapeHtml(outfit.name)}</div>
          <div style="font-size:10.5px;color:rgba(238,240,244,0.62);margin-top:2px;">${escapeHtml(outfit.desc)}</div>
        </div>
        <button type="button" style="flex-shrink:0;padding:7px 12px;border-radius:5px;border:1px solid ${insufficient ? 'rgba(255,255,255,0.16)' : 'rgba(226,136,180,0.55)'};background:${insufficient ? 'rgba(255,255,255,0.05)' : 'rgba(226,136,180,0.18)'};color:#eef0f4;font-size:10px;font-weight:600;cursor:pointer;">
          ${equipped ? 'EQUIPPED' : owned ? 'EQUIP' : `BUY $${outfit.price.toLocaleString('en-US')}`}
        </button>
      `;
      const btn = row.querySelector('button');
      this._applyDisabledBtnStyle(btn, insufficient);
      btn.addEventListener('click', () => {
        if (!owned) {
          if (!this._spendCredits(outfit.price)) return;
          this.state.ownedOutfits.push(outfit.id);
        }
        this.state.equippedOutfit = outfit.id;
        this._saveState();
        this._applySavedOutfit();
        this._renderModal();
      });
      this.bodyEl.appendChild(row);
    }
  }

  _applySavedOutfit() {
    const outfit = WARDROBE_OUTFITS.find((o) => o.id === this.state.equippedOutfit) || WARDROBE_OUTFITS[0];
    const chars = this.player?.getAll?.() || [];
    const skinOrHeadRx = /(weapon|gun|head|hair|eye|skin|hand|finger|face|neck|ear|nose|mouth|lip|teeth|nail|arm_skin)/i;
    for (const ch of chars) {
      if (!ch?.pivot) continue;
      ch.pivot.traverse((obj) => {
        if (!obj.isMesh || !obj.material) return;
        const objName = obj.name || '';
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (!m.color) continue;
          const combined = `${objName} ${m.name || ''}`;
          if (skinOrHeadRx.test(combined)) continue;
          if (!m.userData._origColorHex) {
            m.userData._origColorHex = '#' + m.color.getHexString();
          }
          if (!outfit.topTint) {
            m.color.set(m.userData._origColorHex);
          } else {
            const isLower = /(leg|pant|shoe|boot|trouser|short|skirt)/i.test(combined);
            m.color.set(isLower ? outfit.bottomTint : outfit.topTint);
          }
        }
      });
    }
  }

  update(dt, elapsed = 0) {
    for (let i = 0; i < this._markers.length; i++) {
      const m = this._markers[i];
      m.board.rotation.y = elapsed * 0.9 + i;
      const pulse = 1 + Math.sin(elapsed * 3 + i) * 0.08;
      m.ring.scale.set(pulse, pulse, 1);
    }

    const totalPassive = this.getTotalPassiveIncomePerCycle();
    if (totalPassive > 0) {
      this._passiveTimer += Math.min(dt || 0.016, 0.1);
      if (this._passiveTimer >= 45) {
        this._passiveTimer = 0;
        this.onCreditsChange(totalPassive);
        window.dispatchEvent(
          new CustomEvent('vice:passive-income', {
            detail: { amount: totalPassive, properties: this.state.ownedProperties.length },
          })
        );
        this.dialogue?.startSequence?.(
          [{ speaker: 'RAFAEL', text: `Portfolio dividend deposited: +$${totalPassive.toLocaleString('en-US')} from your owned properties.` }],
          { autoAdvanceMs: 3000 }
        );
      }
    }
  }

  dispose() {
    if (this.isOpen && typeof window !== 'undefined') {
      window.__viceModalOpen = false;
    }
    if (this._underglowLight) {
      this._underglowLight.parent?.remove(this._underglowLight);
      this._underglowLight.dispose?.();
      this._underglowLight = null;
    }
    if (this._plateMesh) {
      this._plateMesh.parent?.remove(this._plateMesh);
      this._plateMesh.geometry?.dispose?.();
      this._plateMesh.material?.dispose?.();
      this._plateMesh = null;
    }
    if (this._plateTexture) {
      this._plateTexture.dispose();
      this._plateTexture = null;
    }
    this.scene.remove(this._markersGroup);
    this.overlay?.remove();
  }
}
