import { MISSIONS_50, STORY_ACTS } from '../data/Missions50.js';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const GALLERY_STORAGE_KEY = 'ocean_drive_phone_gallery_v1';
const BANK_STORAGE_KEY = 'ocean_drive_phone_bank_v1';
const SOCIAL_STORAGE_KEY = 'ocean_drive_phone_social_v1';
const ACHIEVEMENTS_STORAGE_KEY = 'ocean_drive_achievements_v1';

const CONTACTS = [
  {
    id: 'lucia',
    name: 'Lucia Caminos',
    role: 'Partner · Getaway Driver',
    number: '555-0101',
    color: '#e288b4',
    actionLabel: 'Backup & Stamina Boost',
  },
  {
    id: 'rafael',
    name: 'Rafael Vega',
    role: 'Fixer · Neon Tide Ops',
    number: '555-0124',
    color: '#d4b26a',
    actionLabel: 'Contract / Live Intel',
  },
  {
    id: 'elena',
    name: 'Elena Rostova',
    role: 'Garage · Supercar Drop',
    number: '555-0199',
    color: '#5ad1e8',
    actionLabel: 'Deliver Supercar ($0)',
  },
  {
    id: 'dex_bribe',
    contactId: 'dex',
    overrideCode: '555-0142',
    name: 'Dex (VCPD Bribe)',
    role: 'Scramble Police Scanners',
    number: '555-0142',
    color: '#86d98a',
    actionLabel: 'Clear Wanted Level ($2,500)',
  },
  {
    id: 'dex_supply',
    contactId: 'dex',
    overrideCode: '555-0177',
    name: 'Dex (Supply Drop)',
    role: 'Armory & Kevlar Courier',
    number: '555-0177',
    color: '#5ad1e8',
    actionLabel: 'Armor, Medkit & Carbine',
  },
  {
    id: '911',
    name: 'Vice City 911',
    role: 'EMS & VCPD Dispatch',
    number: '911',
    color: '#e05a68',
    actionLabel: 'Paramedic Heal / Dispatch',
  },
];

const WEATHER_PRESETS = [
  { id: 'clear', label: 'Sunset Clear', time: 18.5 },
  { id: 'haze', label: 'Golden Dawn Haze', time: 6.5 },
  { id: 'clear', label: 'Tropical Noon', time: 12.5 },
  { id: 'overcast', label: 'Harbor Overcast', time: 16.5 },
  { id: 'haze', label: 'Neon Dusk Haze', time: 20.5 },
  { id: 'storm', label: 'Midnight Storm', time: 23.5 },
];

const CAMERA_MODES = [
  { id: 'standard', label: '3rd Person Chase' },
  { id: 'cinematic', label: 'Cinematic Wide' },
  { id: 'close', label: 'Close Shoulder' },
];

const RADIO_STATIONS = [
  { id: 'off', name: 'Radio Off', freq: '---', genre: 'Ambient City', bpm: 0, root: 0, color: '#8d96a6' },
  { id: 'flash', name: 'Flash FM 98.4', freq: '98.4', genre: 'Synthwave & 80s Pop', bpm: 118, root: 220, color: '#e288b4' },
  { id: 'fever', name: 'Fever 105', freq: '105.0', genre: 'Miami Funk & Disco', bpm: 112, root: 196, color: '#d4b26a' },
  { id: 'vrock', name: 'V-Rock 101.7', freq: '101.7', genre: 'Hard Driving Rock', bpm: 132, root: 146.83, color: '#e05a68' },
  { id: 'emotion', name: 'Emotion 98.3', freq: '98.3', genre: 'Midnight Ballads', bpm: 84, root: 174.61, color: '#5ad1e8' },
  { id: 'espantoso', name: 'Radio Espantoso', freq: '103.5', genre: 'Latin Jazz & Salsa', bpm: 124, root: 246.94, color: '#68d391' },
];

const FAST_TRAVEL_LANDMARKS = [
  { id: 'ocean_drive', name: 'Ocean Drive Strip', x: 4, z: 18, color: '#d4b26a' },
  { id: 'downtown', name: 'Downtown Bank Plaza', x: -172, z: 0, color: '#5ad1e8' },
  { id: 'harbor', name: 'Vice Harbor Pier 2', x: 46, z: -195, color: '#68d391' },
  { id: 'leonida', name: 'Mount Leonida Crest', x: -520, z: -480, color: '#86d98a' },
  { id: 'starlight', name: 'Starlight Hills Villa', x: -680, z: -120, color: '#e288b4' },
  { id: 'redrock', name: 'Redrock Outpost', x: -560, z: 540, color: '#f6ad55' },
];

const DEFAULT_STOCKS = [
  { symbol: 'VICE', name: 'Vice Harbor Logistics', price: 142.5, prev: 140.0, vol: 0.045 },
  { symbol: 'APEX', name: 'Apex Holdings Tech', price: 318.2, prev: 312.0, vol: 0.065 },
  { symbol: 'LEON', name: 'Leonida Gold Corp', price: 88.4, prev: 91.2, vol: 0.05 },
  { symbol: 'STAR', name: 'Starlight Media Group', price: 214.0, prev: 210.5, vol: 0.055 },
];

const ACHIEVEMENT_DEFS = [
  { id: 'first_blood', title: 'Welcome to Ocean Drive', desc: 'Complete your first Neon Tide contract (M01).', reward: 500 },
  { id: 'act1_clear', title: 'King of the Strip', desc: 'Complete 10 campaign missions.', reward: 2000 },
  { id: 'high_roller', title: 'High Roller', desc: 'Hold $10,000 or more in cash.', reward: 1000 },
  { id: 'mogul', title: 'Real Estate Mogul', desc: 'Own at least 1 luxury property.', reward: 1500 },
  { id: 'collector', title: 'Supercar Collector', desc: 'Own 2 or more vehicles in your garage.', reward: 1500 },
  { id: 'photographer', title: 'Snapmatic Pro', desc: 'Capture a photo using the Phone Camera.', reward: 300 },
  { id: 'broker', title: 'Maze Market Wolf', desc: 'Buy shares in the Vice Bank Stock Portfolio.', reward: 400 },
  { id: 'wanted_survivor', title: 'Public Enemy', desc: 'Survive a 3-Star or higher VCPD pursuit.', reward: 1000 },
  { id: 'heist_master', title: 'Grand Union Mastermind', desc: 'Complete all 50 Neon Tide missions.', reward: 15000 },
];

export class PhoneSystem {
  constructor(options = {}) {
    this.input = options.input || null;
    this.player = options.player || null;
    this.vehicle = options.vehicle || null;
    this.aircraftWatercraft = options.aircraftWatercraft || null;
    this.dialogue = options.dialogue || null;
    this.wanted = options.wanted || null;
    this.missions = options.missions || null;
    this.districts = options.districts || null;
    this.weatherSystem = options.weatherSystem || null;
    this.atmosphere = options.atmosphere || null;
    this.ownership = options.ownership || null;
    this.getCredits = options.getCredits || (() => window.__viceCredits ?? 0);
    this.onCreditsChange = options.onCreditsChange || (() => {});
    this.onHealthChange = options.onHealthChange || (() => {});
    this.onArmorChange = options.onArmorChange || (() => {});
    this.onStaminaBoost = options.onStaminaBoost || (() => {});
    this.onWeaponUnlock = options.onWeaponUnlock || (() => {});
    this.onCameraModeChange = options.onCameraModeChange || (() => {});
    this.onWeatherOverride = options.onWeatherOverride || (() => {});
    this.onFastTravel = options.onFastTravel || null;
    this.onRadioChange = options.onRadioChange || null;

    this.isOpen = false;
    this.activeApp = 'home';
    this.selectedAct = 1;
    this.dialBuffer = '';
    this.customPin = null;
    this.cameraModeIndex = 0;
    this.activeCall = null;
    this._callTimeout = null;
    this._ringInterval = null;
    this._ringSubTimeout = null;
    this._audioCtx = null;
    this._ownsAudioCtx = false;
    this._clockText = '18:10';
    this._regionText = 'OCEAN DRIVE';

    this.activeStationId = 'off';
    this._radioTimer = null;
    this._radioStep = 0;
    this._radioGain = 0.65;

    this.gallery = this._loadJson(GALLERY_STORAGE_KEY, []);
    this.bankState = this._loadJson(BANK_STORAGE_KEY, {
      stocks: DEFAULT_STOCKS,
      holdings: { VICE: 0, APEX: 0, LEON: 0, STAR: 0 },
      txLog: ['Initial Vault Sync · +$2,500'],
    });
    if (!Array.isArray(this.bankState.txLog)) {
      this.bankState.txLog = ['Initial Vault Sync · +$2,500'];
    }
    this.socialFeed = this._loadJson(SOCIAL_STORAGE_KEY, [
      { author: '@Lucia_C', time: '18:02', text: 'Ocean Drive sunset hitting different tonight. Supercar tuned and waiting.', tag: '#OceanDrive' },
      { author: '@ViceCityNews', time: '17:48', text: 'VCPD ramping up patrols near Downtown National Bank. Stay sharp out there.', tag: '#VCPD' },
      { author: '@ElenaCustoms', time: '17:15', text: 'Fresh Stage 3 twin-turbos & cyan underglow kits just landed at Vice Motors!', tag: '#ViceMotors' },
    ]);
    this.unlockedAchievements = new Set(this._loadJson(ACHIEVEMENTS_STORAGE_KEY, []));
    this._maxStarsReached = 0;
    this._fullMapOverlay = null;
    this._stockInterval = null;

    this._buildUI();
    this._bindKeyboard();
    this._bindExternalEvents();
    this._startMarketTicker();
  }

  _loadJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return parsed ?? fallback;
    } catch {
      return fallback;
    }
  }

  _saveJson(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch {
      // Safe fallback
    }
  }

  _getAudioContextAndDest(preferRadioBus = false) {
    const mgr = typeof window !== 'undefined' ? window.__audioManager : null;
    if (mgr) {
      const ctx = mgr._ensureContext?.() || mgr.ctx;
      if (ctx) {
        const dest = preferRadioBus
          ? mgr.buses?.radio || mgr.buses?.sfx || ctx.destination
          : mgr.buses?.sfx || ctx.destination;
        return { ctx, dest };
      }
    }
    if (!this._audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) {
        this._audioCtx = new Ctx();
        this._ownsAudioCtx = !window.__vcAudioShimInstalled;
      }
    }
    if (this._audioCtx && this._audioCtx.state === 'suspended') {
      this._audioCtx.resume().catch(() => {});
    }
    return this._audioCtx ? { ctx: this._audioCtx, dest: this._audioCtx.destination } : null;
  }

  _playTone(freqA, freqB = 0, duration = 0.08, volume = 0.03, type = 'sine', preferRadioBus = false) {
    try {
      const audio = this._getAudioContextAndDest(preferRadioBus);
      if (!audio) return;
      const { ctx, dest } = audio;
      const now = ctx.currentTime;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0008, now);
      gain.gain.linearRampToValueAtTime(volume, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0004, now + duration);
      gain.connect(dest);

      const osc1 = ctx.createOscillator();
      osc1.type = type;
      osc1.frequency.setValueAtTime(freqA, now);
      osc1.connect(gain);
      osc1.onended = () => {
        osc1.onended = null;
        try { osc1.disconnect(); } catch {}
        if (freqB <= 0) {
          try { gain.disconnect(); } catch {}
        }
      };
      osc1.start(now);
      osc1.stop(now + duration + 0.01);

      if (freqB > 0) {
        const osc2 = ctx.createOscillator();
        osc2.type = type;
        osc2.frequency.setValueAtTime(freqB, now);
        osc2.connect(gain);
        osc2.onended = () => {
          osc2.onended = null;
          try { osc2.disconnect(); } catch {}
          try { gain.disconnect(); } catch {}
        };
        osc2.start(now);
        osc2.stop(now + duration + 0.01);
      }
    } catch {
      // Audio blocked gracefully
    }
  }

  _playDTMF(digit) {
    const map = {
      '1': [697, 1209], '2': [697, 1336], '3': [697, 1477],
      '4': [770, 1209], '5': [770, 1336], '6': [770, 1477],
      '7': [852, 1209], '8': [852, 1336], '9': [852, 1477],
      '*': [941, 1209], '0': [941, 1336], '#': [941, 1477],
    };
    const pair = map[digit] || [800, 1200];
    this._playTone(pair[0], pair[1], 0.09, 0.025, 'sine');
  }

  _startRingtone() {
    this._stopRingtone();
    const ringOnce = () => {
      if (!this.isOpen || this.activeCall?.status !== 'RINGING') return;
      this._playTone(440, 480, 0.35, 0.028, 'sine');
      clearTimeout(this._ringSubTimeout);
      this._ringSubTimeout = setTimeout(() => {
        if (this.isOpen && this.activeCall?.status === 'RINGING') {
          this._playTone(440, 480, 0.35, 0.028, 'sine');
        }
      }, 420);
    };
    ringOnce();
    this._ringInterval = setInterval(ringOnce, 1650);
  }

  _stopRingtone() {
    if (this._ringInterval) {
      clearInterval(this._ringInterval);
      this._ringInterval = null;
    }
    if (this._ringSubTimeout) {
      clearTimeout(this._ringSubTimeout);
      this._ringSubTimeout = null;
    }
  }

  _startMarketTicker() {
    this._stockInterval = setInterval(() => {
      for (const s of this.bankState.stocks) {
        s.prev = s.price;
        const delta = (Math.random() - 0.48) * s.vol * s.price;
        s.price = Math.max(12, +(s.price + delta).toFixed(2));
      }
      if (this.isOpen && this.activeApp === 'bank') {
        this._renderApp();
      }
    }, 8500);
  }

  setRadioVolume(norm) {
    this._radioGain = Math.max(0, Math.min(1, norm));
  }

  setRadioStation(stationId) {
    this.activeStationId = stationId;
    if (this._radioTimer) {
      clearInterval(this._radioTimer);
      this._radioTimer = null;
    }
    const st = RADIO_STATIONS.find((s) => s.id === stationId) || RADIO_STATIONS[0];
    this.onRadioChange?.(st);
    if (st.bpm > 0) {
      const stepMs = Math.round((60 / st.bpm / 2) * 1000);
      const pattern = [1, 1.25, 1.5, 1.25, 1.125, 1.5, 1.875, 1.5];
      this._radioStep = 0;
      this._radioTimer = setInterval(() => {
        if (this._radioGain <= 0.02) return;
        const mult = pattern[this._radioStep % pattern.length];
        const isBeat = this._radioStep % 2 === 0;
        const vol = 0.014 * this._radioGain;
        this._playTone(st.root * mult, isBeat ? st.root * 0.5 : 0, 0.14, vol, st.id === 'vrock' ? 'sawtooth' : 'triangle', true);
        this._radioStep++;
      }, stepMs);
    }
    if (this.isOpen && this.activeApp === 'radio') {
      this._renderApp();
    }
  }

  _bindExternalEvents() {
    this._onCredits = () => this._evaluateAchievements();
    this._onJobDone = (e) => {
      const d = e?.detail;
      if (d?.type) {
        this._pushSocialPost('@ViceRunner', `Just cleared ${d.type} (+$${d.reward}) in ${this._regionText}.`, '#Hustle');
      }
      this._evaluateAchievements();
    };
    this._onRobberyDone = (e) => {
      const d = e?.detail;
      if (d?.label) {
        this._pushSocialPost('@VCPD_Scanner', `ALERT: Robbery reported at ${d.label}! Units converging.`, '#CrimeWatch');
      }
      this._evaluateAchievements();
    };
    window.addEventListener('vice:credits-changed', this._onCredits);
    window.addEventListener('vice:job-completed', this._onJobDone);
    window.addEventListener('vice:robbery-completed', this._onRobberyDone);
  }

  _pushSocialPost(author, text, tag = '#ViceCity') {
    this.socialFeed.unshift({ author, time: this._clockText, text, tag });
    if (this.socialFeed.length > 18) this.socialFeed.length = 18;
    this._saveJson(SOCIAL_STORAGE_KEY, this.socialFeed);
  }

  _unlockAchievement(id) {
    if (this.unlockedAchievements.has(id)) return;
    const def = ACHIEVEMENT_DEFS.find((a) => a.id === id);
    if (!def) return;
    this.unlockedAchievements.add(id);
    this._saveJson(ACHIEVEMENTS_STORAGE_KEY, Array.from(this.unlockedAchievements));
    if (def.reward) {
      this.onCreditsChange(def.reward);
    }
    this._playTone(660, 880, 0.22, 0.03, 'triangle');
    this.dialogue?.startSequence?.(
      [{ speaker: 'RAFAEL', text: `Achievement Unlocked: ${def.title} (+$${def.reward.toLocaleString('en-US')})!` }],
      { autoAdvanceMs: 3200 }
    );
  }

  _evaluateAchievements() {
    const stars = this.wanted?.stars || 0;
    if (stars > this._maxStarsReached) this._maxStarsReached = stars;
    if (stars === 0 && this._maxStarsReached >= 3) {
      this._unlockAchievement('wanted_survivor');
    }
    const doneCount = this.missions?.completed?.size || 0;
    if (doneCount >= 1) this._unlockAchievement('first_blood');
    if (doneCount >= 10) this._unlockAchievement('act1_clear');
    if (doneCount >= 50) this._unlockAchievement('heist_master');

    const credits = typeof window.__viceCredits === 'number' ? window.__viceCredits : this.getCredits();
    if (credits >= 10000) this._unlockAchievement('high_roller');

    const props = this.ownership?.state?.ownedProperties?.length || 0;
    if (props >= 1) this._unlockAchievement('mogul');
    const cars = this.ownership?.state?.ownedVehicles?.length || 0;
    if (cars >= 2) this._unlockAchievement('collector');
    if (this.gallery.length >= 1) this._unlockAchievement('photographer');
  }

  _buildUI() {
    this.shell = document.createElement('div');
    this.shell.id = 'vice-phone-shell';
    Object.assign(this.shell.style, {
      position: 'fixed',
      right: '24px',
      bottom: '54px',
      width: '306px',
      height: '504px',
      borderRadius: '24px',
      background: 'linear-gradient(165deg, rgba(14, 17, 24, 0.96), rgba(8, 10, 14, 0.98))',
      border: '1px solid rgba(212, 178, 106, 0.42)',
      boxShadow: '0 22px 54px rgba(0, 0, 0, 0.72), inset 0 0 0 1px rgba(255,255,255,0.06)',
      backdropFilter: 'blur(18px)',
      WebkitBackdropFilter: 'blur(18px)',
      color: '#eef0f4',
      fontFamily: '"Inter", "Segoe UI", system-ui, -apple-system, sans-serif',
      zIndex: '74',
      display: 'none',
      flexDirection: 'column',
      overflow: 'hidden',
      pointerEvents: 'auto',
      userSelect: 'none',
    });

    this.statusBar = document.createElement('div');
    Object.assign(this.statusBar.style, {
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      padding: '10px 16px 8px',
      borderBottom: '1px solid rgba(255,255,255,0.06)',
      fontSize: '10px',
      letterSpacing: '0.1em',
      color: 'rgba(238,240,244,0.8)',
      flexShrink: '0',
    });
    this.statusBar.innerHTML = `
      <span id="phone-clock" style="font-weight:600;color:#d4b26a;">18:10</span>
      <span id="phone-carrier" style="font-size:9px;letter-spacing:0.14em;color:rgba(238,240,244,0.58);">VICE-5G</span>
      <button id="phone-close-btn" type="button" style="background:rgba(255,255,255,0.07);border:1px solid rgba(255,255,255,0.12);color:#eef0f4;border-radius:4px;padding:1px 6px;font-size:9px;letter-spacing:0.1em;cursor:pointer;">[P / ESC]</button>
    `;

    this.callBanner = document.createElement('div');
    Object.assign(this.callBanner.style, {
      display: 'none',
      alignItems: 'center',
      justifyContent: 'space-between',
      padding: '8px 14px',
      background: 'rgba(212, 178, 106, 0.14)',
      borderBottom: '1px solid rgba(212, 178, 106, 0.35)',
      fontSize: '10px',
      flexShrink: '0',
    });

    this.screen = document.createElement('div');
    Object.assign(this.screen.style, {
      flex: '1',
      overflowY: 'auto',
      padding: '12px 14px',
      display: 'flex',
      flexDirection: 'column',
      gap: '10px',
    });

    this.navBar = document.createElement('div');
    Object.assign(this.navBar.style, {
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-around',
      padding: '8px 10px 10px',
      borderTop: '1px solid rgba(255,255,255,0.07)',
      background: 'rgba(8, 10, 14, 0.78)',
      flexShrink: '0',
    });
    this.navBar.innerHTML = `
      <button data-nav="home" type="button" style="background:none;border:none;color:rgba(238,240,244,0.72);font-size:10px;letter-spacing:0.12em;cursor:pointer;text-transform:uppercase;">Home</button>
      <button data-nav="contacts" type="button" style="background:none;border:none;color:rgba(238,240,244,0.72);font-size:10px;letter-spacing:0.12em;cursor:pointer;text-transform:uppercase;">Calls</button>
      <button data-nav="map" type="button" style="background:none;border:none;color:rgba(238,240,244,0.72);font-size:10px;letter-spacing:0.12em;cursor:pointer;text-transform:uppercase;">Map</button>
      <button data-nav="bank" type="button" style="background:none;border:none;color:#68d391;font-size:10px;letter-spacing:0.12em;cursor:pointer;text-transform:uppercase;font-weight:600;">Bank</button>
      <button data-nav="missions" type="button" style="background:none;border:none;color:#d4b26a;font-size:10px;letter-spacing:0.12em;cursor:pointer;text-transform:uppercase;font-weight:600;">Ops</button>
    `;

    this.shell.append(this.statusBar, this.callBanner, this.screen, this.navBar);
    document.body.appendChild(this.shell);

    this.statusBar.querySelector('#phone-close-btn').addEventListener('click', () => this.setOpen(false));
    this.navBar.querySelectorAll('button[data-nav]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this._playTone(720, 0, 0.04, 0.015);
        this.openApp(btn.dataset.nav);
      });
    });

    this._renderApp();
  }

  _bindKeyboard() {
    this._onKeyDown = (e) => {
      if (!this.isOpen) return;
      if (this.activeApp !== 'dialer') return;
      if (e.target && ['INPUT', 'TEXTAREA'].includes(e.target.tagName)) return;

      const key = e.key;
      if (/^[0-9*#]$/.test(key)) {
        e.preventDefault();
        this._playDTMF(key);
        if (this.dialBuffer.length < 12) {
          this.dialBuffer += key;
          this._renderApp();
        }
      } else if (e.code === 'Backspace') {
        e.preventDefault();
        this.dialBuffer = this.dialBuffer.slice(0, -1);
        this._renderApp();
      } else if (e.code === 'Enter' && this.dialBuffer) {
        e.preventDefault();
        this.dialNumber(this.dialBuffer);
      }
    };
    window.addEventListener('keydown', this._onKeyDown);
  }

  toggle() {
    this.setOpen(!this.isOpen);
    return this.isOpen;
  }

  setOpen(open) {
    this.isOpen = Boolean(open);
    this.shell.style.display = this.isOpen ? 'flex' : 'none';
    if (this.isOpen) {
      this._evaluateAchievements();
      this._playTone(540, 810, 0.07, 0.02);
      if (document.pointerLockElement) {
        document.exitPointerLock?.();
      }
      this._renderApp();
    } else {
      this._closeFullScreenMap();
      clearTimeout(this._callTimeout);
      this._stopRingtone();
      this._endCallBanner();
    }
  }

  openApp(appName) {
    this.activeApp = appName || 'home';
    this._renderApp();
  }

  setStatusInfo({ clockText, regionText } = {}) {
    if (clockText) this._clockText = clockText;
    if (regionText) this._regionText = regionText;
    const clockEl = this.statusBar?.querySelector('#phone-clock');
    if (clockEl) clockEl.textContent = this._clockText;
  }

  getCustomWaypoint() {
    return this.customPin;
  }

  dialNumber(rawNum) {
    const safeRaw = String(rawNum ?? '').replace(/[^0-9*#-]/g, '').slice(0, 14);
    const clean = safeRaw.replace(/[^0-9]/g, '');
    if (!clean) return;

    if (clean === '911') {
      this.placeCall('911');
      return;
    }
    if (clean === '5550199' || clean === '0199') {
      this.placeCall('elena', { overrideCode: '555-0199' });
      return;
    }
    if (clean === '5550142' || clean === '0142') {
      this.placeCall('dex_bribe', { overrideCode: '555-0142' });
      return;
    }
    if (clean === '5550177' || clean === '0177') {
      this.placeCall('dex_supply', { overrideCode: '555-0177' });
      return;
    }

    const contact = CONTACTS.find((c) => c.number.replace(/[^0-9]/g, '') === clean);
    if (contact) {
      this.placeCall(contact.id, { overrideCode: contact.overrideCode || null });
      return;
    }

    this._startCallBanner(`Dialing ${escapeHtml(safeRaw)}`, 'NO ANSWER', '#9aa3b2');
    this._startRingtone();
    clearTimeout(this._callTimeout);
    this._callTimeout = setTimeout(() => {
      this._stopRingtone();
      this._endCallBanner();
      this.dialogue?.startSequence(
        [{ speaker: 'DISPATCH', text: `The Vice-Net number ${safeRaw} is not in service. Try 911, 555-0199, 555-0142, or 555-0177.` }],
        { autoAdvanceMs: 3200 }
      );
    }, 1250);
  }

  placeCall(contactKey, { overrideCode = null } = {}) {
    const contact =
      CONTACTS.find((c) => c.id === contactKey || c.contactId === contactKey) || CONTACTS[0];
    const resolvedOverride = overrideCode || contact.overrideCode || null;
    clearTimeout(this._callTimeout);
    this._startCallBanner(contact.name, 'RINGING', contact.color);
    this._startRingtone();

    this._callTimeout = setTimeout(() => {
      this._stopRingtone();
      this._startCallBanner(contact.name, 'CONNECTED', '#68d391');
      this._executeContactAction(contact, resolvedOverride);

      this._callTimeout = setTimeout(() => {
        this._endCallBanner();
      }, 3600);
    }, 1350);
  }

  _startCallBanner(name, status, color) {
    this.activeCall = { name, status };
    this.callBanner.style.display = 'flex';
    this.callBanner.innerHTML = `
      <div>
        <div style="font-weight:600;color:${escapeHtml(color)};letter-spacing:0.08em;text-transform:uppercase;">${escapeHtml(name)}</div>
        <div style="font-size:9px;letter-spacing:0.14em;color:rgba(238,240,244,0.65);">${escapeHtml(status)}…</div>
      </div>
      <button id="phone-hangup-btn" type="button" style="background:rgba(224,90,104,0.22);border:1px solid rgba(224,90,104,0.55);color:#eef0f4;border-radius:4px;padding:3px 8px;font-size:9px;letter-spacing:0.1em;cursor:pointer;">END</button>
    `;
    this.callBanner.querySelector('#phone-hangup-btn')?.addEventListener('click', () => {
      clearTimeout(this._callTimeout);
      this._stopRingtone();
      this._endCallBanner();
    });
  }

  _endCallBanner() {
    this.activeCall = null;
    this.callBanner.style.display = 'none';
  }

  _deliverSupercarNearby() {
    const active = this.player?.getActive();
    if (!active || !this.vehicle) return false;
    const yaw = active.yaw || 0;
    const dropX = active.pivot.position.x + Math.sin(yaw) * 4.5 + 2.2;
    const dropZ = active.pivot.position.z + Math.cos(yaw) * 4.5;
    const groundY = this.districts?.sampleGroundHeight?.(dropX, dropZ) ?? 0;

    const body = this.vehicle.chassisBody || this.vehicle.body;
    if (body) {
      body.position.set(dropX, groundY + 1.05, dropZ);
      body.velocity.set(0, 0, 0);
      body.angularVelocity.set(0, 0, 0);
      body.quaternion.setFromEuler(0, yaw, 0);
      body.wakeUp?.();
    } else if (this.vehicle.root) {
      this.vehicle.root.position.set(dropX, groundY + 0.4, dropZ);
    }
    this.vehicle.syncVisuals?.();
    return true;
  }

  _executeContactAction(contact, overrideCode) {
    const cid = contact.contactId || contact.id;

    if (overrideCode === '555-0199' || cid === 'elena') {
      this._deliverSupercarNearby();
      this.dialogue?.startSequence(
        [{ speaker: 'ELENA', text: 'Key fob synced. Your tuned Vice Supercar just rolled up right beside you!' }],
        { autoAdvanceMs: 3600 }
      );
      this.missions?.onPhoneCall?.('elena');
      return;
    }

    if (overrideCode === '555-0142') {
      const bribeCost = 2500;
      const stars = this.wanted?.stars || 0;
      const credits = typeof window.__viceCredits === 'number' ? window.__viceCredits : this.getCredits();
      if (stars > 0 && credits >= bribeCost) {
        this.onCreditsChange(-bribeCost);
        if (typeof this.wanted?.clearWanted === 'function') {
          this.wanted.clearWanted();
        } else {
          this.wanted?.setWantedLevel?.(0);
        }
        this.dialogue?.startSequence(
          [{ speaker: 'DEX', text: 'Wire cleared ($2,500). VCPD patrol frequency scrambled — Wanted Level wiped clean.' }],
          { autoAdvanceMs: 3600 }
        );
      } else if (stars === 0) {
        this.dialogue?.startSequence(
          [{ speaker: 'DEX', text: "You're clean right now — no active heat on your plates. Keep my number handy." }],
          { autoAdvanceMs: 3200 }
        );
      } else {
        this.dialogue?.startSequence(
          [{ speaker: 'DEX', text: 'VCPD scanner wipe costs $2,500 cash. Earn more on the street or complete a contract.' }],
          { autoAdvanceMs: 3200 }
        );
      }
      this.missions?.onPhoneCall?.('dex');
      return;
    }

    if (overrideCode === '555-0177' || cid === 'dex') {
      this.onHealthChange(100);
      this.onArmorChange(100);
      this.onWeaponUnlock('Carbine Rifle');
      this.dialogue?.startSequence(
        [{ speaker: 'DEX', text: 'Tactical courier dropped Kevlar Body Armor, Med-Kits, and a Carbine Rifle right to your kit.' }],
        { autoAdvanceMs: 3600 }
      );
      this.missions?.onPhoneCall?.('dex');
      return;
    }

    if (cid === 'lucia') {
      this.onStaminaBoost(100);
      this.onHealthChange(35);
      this.dialogue?.startSequence(
        [{ speaker: 'LUCIA', text: "I'm locked in and watching the perimeter. Catch your breath — meet me at the next beacon!" }],
        { autoAdvanceMs: 3600 }
      );
      this.missions?.onPhoneCall?.('lucia');
      return;
    }

    if (cid === 'rafael') {
      const activeM = this.missions?.activeMission;
      if (activeM) {
        this.dialogue?.startSequence(
          [{
            speaker: 'RAFAEL',
            text: `Eyes on ${activeM.code} (${activeM.title}) in ${activeM.region}. Current objective: ${activeM.label}. Stay sharp.`,
          }],
          { autoAdvanceMs: 3800 }
        );
      } else {
        const nextId = this.missions?.getNextUnfinishedMissionId?.() || 1;
        this.missions?.startMission?.(nextId);
        this.dialogue?.startSequence(
          [{ speaker: 'RAFAEL', text: `Uploading encrypted contract M${String(nextId).padStart(2, '0')} to your HUD. Don't keep the Vice City buyers waiting.` }],
          { autoAdvanceMs: 3800 }
        );
      }
      this.missions?.onPhoneCall?.('rafael');
      return;
    }

    if (cid === '911') {
      const stars = this.wanted?.stars || 0;
      if (stars > 0) {
        this.wanted?.setWantedLevel(Math.min(5, stars + 1));
        this.dialogue?.startSequence(
          [{ speaker: 'DISPATCH', text: '911 trace locked! Suspect is mocking emergency dispatch — units converging!' }],
          { autoAdvanceMs: 3600 }
        );
      } else {
        this.onHealthChange(100);
        this.dialogue?.startSequence(
          [{ speaker: 'DISPATCH', text: 'Vice City Fire Rescue paramedics treated you on scene. Health restored to 100%.' }],
          { autoAdvanceMs: 3600 }
        );
      }
      this.missions?.onPhoneCall?.('911');
    }
  }

  _disembarkBeforeTeleport() {
    if (this.aircraftWatercraft?.isPiloting) {
      const craftRes = this.aircraftWatercraft.exit?.();
      if (craftRes?.driver) {
        craftRes.driver.pivot.visible = true;
        craftRes.driver.inVehicle = false;
        craftRes.driver.vel?.set?.(0, 0, 0);
      }
    }
    if (this.vehicle?.state === 'driving' || this.vehicle?.state === 'entering') {
      const res = this.vehicle.exit?.();
      if (res?.driver) {
        res.driver.pivot.visible = true;
        res.driver.inVehicle = false;
        res.driver.vel?.set?.(0, 0, 0);
      }
    }
  }

  _fastTravelTo(x, z, label) {
    this._disembarkBeforeTeleport();
    if (typeof this.onFastTravel === 'function') {
      this.onFastTravel(x, z, label);
    } else {
      const active = this.player?.getActive?.();
      if (active) {
        const gy = this.districts?.sampleGroundHeight?.(x, z, 25) ?? 0;
        active.pivot.position.set(x, gy + 0.14, z);
        active.vel?.set?.(0, 0, 0);
        this.player?.snapCameraToActive?.();
      }
    }
    this._playTone(740, 1080, 0.12, 0.025, 'triangle');
    this.dialogue?.startSequence?.(
      [{ speaker: 'DISPATCH', text: `Fast-traveled to ${label}.` }],
      { autoAdvanceMs: 2600 }
    );
    this._closeFullScreenMap();
    this.setOpen(false);
  }

  _renderApp() {
    this.screen.innerHTML = '';

    if (this.activeApp === 'home') this._renderHome();
    else if (this.activeApp === 'contacts') this._renderContacts();
    else if (this.activeApp === 'dialer') this._renderDialer();
    else if (this.activeApp === 'missions') this._renderMissions();
    else if (this.activeApp === 'map') this._renderMap();
    else if (this.activeApp === 'bank') this._renderBank();
    else if (this.activeApp === 'camera') this._renderCamera();
    else if (this.activeApp === 'social') this._renderSocial();
    else if (this.activeApp === 'radio') this._renderRadio();
    else if (this.activeApp === 'weather') this._renderWeather();
    else if (this.activeApp === 'achievements') this._renderAchievements();
  }

  _renderHome() {
    const activeM = this.missions?.activeMission;
    const completedCount = this.missions?.completed?.size || 0;
    const credits = typeof window.__viceCredits === 'number' ? window.__viceCredits : this.getCredits();

    const header = document.createElement('div');
    Object.assign(header.style, {
      padding: '11px 12px',
      borderRadius: '10px',
      background: 'linear-gradient(135deg, rgba(212,178,106,0.16), rgba(24,30,44,0.55))',
      border: '1px solid rgba(212,178,106,0.32)',
    });
    header.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <span style="font-size:9px;letter-spacing:0.16em;color:#d4b26a;font-weight:600;">${escapeHtml(this._regionText)}</span>
        <span style="font-size:10px;font-weight:600;color:#68d391;">$${Number(credits).toLocaleString('en-US')}</span>
      </div>
      <div style="font-size:19px;font-weight:600;letter-spacing:0.06em;margin:2px 0;">${escapeHtml(this._clockText)}</div>
      <div style="font-size:10px;color:rgba(238,240,244,0.75);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
        ${activeM ? `Active: M${String(activeM.id).padStart(2, '0')} · ${escapeHtml(activeM.title)}` : `Neon Tide: ${completedCount}/50 Missions`}
      </div>
    `;
    this.screen.appendChild(header);

    const grid = document.createElement('div');
    Object.assign(grid.style, {
      display: 'grid',
      gridTemplateColumns: 'repeat(2, 1fr)',
      gap: '7px',
      marginTop: '2px',
    });

    const apps = [
      { id: 'contacts', icon: 'CALLS', title: 'Contacts', sub: '6 VIP Lines', accent: '#68d391' },
      { id: 'dialer', icon: 'DIAL', title: 'Keypad', sub: '911 · 555 Codes', accent: '#5ad1e8' },
      { id: 'missions', icon: '50 OPS', title: 'Campaign', sub: `${completedCount}/50 Done`, accent: '#d4b26a' },
      { id: 'map', icon: 'GPS', title: '2,400m Map', sub: 'Fast Travel · Pin', accent: '#e288b4' },
      { id: 'bank', icon: 'BANK', title: 'Vice Bank', sub: 'Stocks & Wire', accent: '#68d391' },
      { id: 'camera', icon: 'CAM', title: 'Snapmatic', sub: `${this.gallery.length} Photos`, accent: '#f6ad55' },
      { id: 'social', icon: 'BLEET', title: 'Vice Social', sub: `${this.socialFeed.length} Posts`, accent: '#5ad1e8' },
      { id: 'radio', icon: 'FM', title: 'Radio', sub: this.activeStationId === 'off' ? 'Off' : this.activeStationId.toUpperCase(), accent: '#e288b4' },
      { id: 'weather', icon: 'SKY', title: 'Time / Sky', sub: '6 Presets', accent: '#90cdf4' },
      { id: 'achievements', icon: 'TROPHY', title: 'Awards', sub: `${this.unlockedAchievements.size}/${ACHIEVEMENT_DEFS.length}`, accent: '#d4b26a' },
    ];

    for (const app of apps) {
      const btn = document.createElement('button');
      btn.type = 'button';
      Object.assign(btn.style, {
        padding: '9px 9px',
        borderRadius: '9px',
        background: 'rgba(255,255,255,0.04)',
        border: '1px solid rgba(255,255,255,0.09)',
        color: '#eef0f4',
        textAlign: 'left',
        cursor: 'pointer',
      });
      btn.innerHTML = `
        <div style="font-size:8.5px;font-weight:700;letter-spacing:0.14em;color:${escapeHtml(app.accent)};margin-bottom:3px;">${escapeHtml(app.icon)}</div>
        <div style="font-size:11.5px;font-weight:600;">${escapeHtml(app.title)}</div>
        <div style="font-size:9.5px;color:rgba(238,240,244,0.55);margin-top:1px;">${escapeHtml(app.sub)}</div>
      `;
      btn.addEventListener('click', () => {
        this._playTone(680, 0, 0.04, 0.015);
        this.openApp(app.id);
      });
      grid.appendChild(btn);
    }
    this.screen.appendChild(grid);
  }

  _renderContacts() {
    const title = document.createElement('div');
    title.style.cssText = 'font-size:11px;font-weight:600;letter-spacing:0.14em;color:#d4b26a;text-transform:uppercase;';
    title.textContent = 'Contacts & Live Dispatch';
    this.screen.appendChild(title);

    for (const c of CONTACTS) {
      const card = document.createElement('div');
      Object.assign(card.style, {
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '8px',
        padding: '9px 10px',
        borderRadius: '8px',
        background: 'rgba(255,255,255,0.04)',
        border: '1px solid rgba(255,255,255,0.08)',
      });
      card.innerHTML = `
        <div style="min-width:0;">
          <div style="font-size:11.5px;font-weight:600;color:${escapeHtml(c.color)};">${escapeHtml(c.name)}</div>
          <div style="font-size:9.5px;color:rgba(238,240,244,0.62);margin-top:2px;">${escapeHtml(c.number)} · ${escapeHtml(c.actionLabel)}</div>
        </div>
        <button type="button" style="flex-shrink:0;padding:5px 10px;border-radius:6px;border:1px solid ${escapeHtml(c.color)}66;background:${escapeHtml(c.color)}22;color:#eef0f4;font-size:9.5px;font-weight:600;letter-spacing:0.1em;cursor:pointer;">CALL</button>
      `;
      card.querySelector('button').addEventListener('click', () =>
        this.placeCall(c.id, { overrideCode: c.overrideCode || null })
      );
      this.screen.appendChild(card);
    }
  }

  _renderDialer() {
    const display = document.createElement('div');
    Object.assign(display.style, {
      padding: '10px 12px',
      borderRadius: '8px',
      background: 'rgba(0,0,0,0.42)',
      border: '1px solid rgba(255,255,255,0.1)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      minHeight: '40px',
    });
    const numSpan = document.createElement('span');
    numSpan.style.cssText = 'font-size:17px;font-weight:600;letter-spacing:0.14em;color:#eef0f4;';
    numSpan.textContent = this.dialBuffer || 'ENTER #';
    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.textContent = 'DEL';
    delBtn.style.cssText = 'background:none;border:none;color:rgba(238,240,244,0.65);font-size:11px;cursor:pointer;';
    delBtn.addEventListener('click', () => {
      this.dialBuffer = this.dialBuffer.slice(0, -1);
      this._renderApp();
    });
    display.append(numSpan, delBtn);
    this.screen.appendChild(display);

    const keypad = document.createElement('div');
    Object.assign(keypad.style, {
      display: 'grid',
      gridTemplateColumns: 'repeat(3, 1fr)',
      gap: '7px',
    });
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'];
    for (const k of keys) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = k;
      Object.assign(btn.style, {
        padding: '11px 0',
        borderRadius: '8px',
        background: 'rgba(255,255,255,0.06)',
        border: '1px solid rgba(255,255,255,0.09)',
        color: '#eef0f4',
        fontSize: '15px',
        fontWeight: '600',
        cursor: 'pointer',
      });
      btn.addEventListener('click', () => {
        this._playDTMF(k);
        if (this.dialBuffer.length < 12) {
          this.dialBuffer += k;
          this._renderApp();
        }
      });
      keypad.appendChild(btn);
    }
    this.screen.appendChild(keypad);

    const callBtn = document.createElement('button');
    callBtn.type = 'button';
    callBtn.textContent = 'DIAL NUMBER';
    Object.assign(callBtn.style, {
      padding: '10px',
      borderRadius: '8px',
      background: 'rgba(104, 211, 145, 0.22)',
      border: '1px solid rgba(104, 211, 145, 0.55)',
      color: '#eef0f4',
      fontSize: '11px',
      fontWeight: '600',
      letterSpacing: '0.14em',
      cursor: 'pointer',
    });
    callBtn.addEventListener('click', () => {
      if (this.dialBuffer) this.dialNumber(this.dialBuffer);
    });
    this.screen.appendChild(callBtn);

    const quick = document.createElement('div');
    Object.assign(quick.style, {
      display: 'flex',
      flexWrap: 'wrap',
      gap: '5px',
    });
    const codes = [
      { label: '911', code: '911' },
      { label: '555-0199 Car', code: '5550199' },
      { label: '555-0142 Bribe', code: '5550142' },
      { label: '555-0177 Kit', code: '5550177' },
    ];
    for (const q of codes) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = q.label;
      Object.assign(b.style, {
        padding: '4px 7px',
        borderRadius: '5px',
        background: 'rgba(212,178,106,0.12)',
        border: '1px solid rgba(212,178,106,0.32)',
        color: '#d4b26a',
        fontSize: '9px',
        cursor: 'pointer',
      });
      b.addEventListener('click', () => {
        this.dialBuffer = q.code;
        this.dialNumber(q.code);
      });
      quick.appendChild(b);
    }
    this.screen.appendChild(quick);
  }

  _renderMissions() {
    const actTabs = document.createElement('div');
    Object.assign(actTabs.style, { display: 'flex', gap: '4px' });
    for (const act of STORY_ACTS) {
      const active = this.selectedAct === act.act;
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = `ACT ${act.act}`;
      Object.assign(b.style, {
        flex: '1',
        padding: '5px 0',
        borderRadius: '5px',
        border: `1px solid ${active ? 'rgba(212,178,106,0.65)' : 'rgba(255,255,255,0.1)'}`,
        background: active ? 'rgba(212,178,106,0.2)' : 'rgba(255,255,255,0.04)',
        color: active ? '#d4b26a' : 'rgba(238,240,244,0.7)',
        fontSize: '9px',
        fontWeight: '600',
        cursor: 'pointer',
      });
      b.addEventListener('click', () => {
        this.selectedAct = act.act;
        this._renderApp();
      });
      actTabs.appendChild(b);
    }
    this.screen.appendChild(actTabs);

    const actMeta = STORY_ACTS.find((a) => a.act === this.selectedAct);
    if (actMeta) {
      const sub = document.createElement('div');
      sub.style.cssText = 'font-size:9.5px;color:#d4b26a;letter-spacing:0.1em;text-transform:uppercase;';
      sub.textContent = `${actMeta.title} · ${actMeta.region}`;
      this.screen.appendChild(sub);
    }

    const list = MISSIONS_50.filter((m) => m.act === this.selectedAct);
    for (const m of list) {
      const isDone = this.missions?.completed?.has(m.id);
      const medal = this.missions?.getMedal?.(m.id);
      const medalBadge = medal === 'GOLD' ? ' · 🥇' : medal === 'SILVER' ? ' · 🥈' : medal === 'BRONZE' ? ' · 🥉' : isDone ? ' · ✓' : '';
      const isActive = this.missions?.activeMission?.id === m.id;
      const row = document.createElement('div');
      Object.assign(row.style, {
        padding: '8px 9px',
        borderRadius: '7px',
        background: isActive ? 'rgba(212,178,106,0.14)' : 'rgba(255,255,255,0.035)',
        border: `1px solid ${isActive ? 'rgba(212,178,106,0.5)' : 'rgba(255,255,255,0.08)'}`,
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: '6px',
      });
      row.innerHTML = `
        <div style="min-width:0;">
          <div style="font-size:10.5px;font-weight:600;color:${isActive ? '#d4b26a' : '#eef0f4'};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(m.code)} · ${escapeHtml(m.title)}</div>
          <div style="font-size:9px;color:rgba(238,240,244,0.56);">${escapeHtml(m.type.toUpperCase())} · +$${m.reward}${medalBadge}</div>
        </div>
        <button type="button" style="flex-shrink:0;padding:4px 8px;border-radius:4px;border:1px solid rgba(212,178,106,0.45);background:rgba(212,178,106,0.15);color:#eef0f4;font-size:9px;font-weight:600;cursor:pointer;">${isActive ? 'RESET' : 'GO'}</button>
      `;
      row.querySelector('button').addEventListener('click', () => {
        this.missions?.startMission?.(m.id);
        this.setOpen(false);
      });
      this.screen.appendChild(row);
    }
  }

  _draw2400MapCanvas(mapCanvas) {
    const ctx = mapCanvas.getContext('2d');
    const minX = -1200;
    const maxX = 1200;
    const minZ = -1200;
    const maxZ = 1200;
    const spanX = maxX - minX;
    const spanZ = maxZ - minZ;

    const toPx = (wx, wz) => ({
      x: ((wx - minX) / spanX) * mapCanvas.width,
      y: ((wz - minZ) / spanZ) * mapCanvas.height,
    });

    ctx.fillStyle = '#0e131d';
    ctx.fillRect(0, 0, mapCanvas.width, mapCanvas.height);

    const westEdge = toPx(-350, -1200);
    const northCut = toPx(-350, -320);
    const southCut = toPx(-350, 260);
    ctx.fillStyle = 'rgba(134, 152, 118, 0.16)';
    ctx.fillRect(0, 0, westEdge.x, northCut.y);
    ctx.fillStyle = 'rgba(182, 148, 198, 0.14)';
    ctx.fillRect(0, northCut.y, westEdge.x, southCut.y - northCut.y);
    ctx.fillStyle = 'rgba(206, 134, 78, 0.16)';
    ctx.fillRect(0, southCut.y, westEdge.x, mapCanvas.height - southCut.y);

    const sea = toPx(75, -1200);
    ctx.fillStyle = '#123e59';
    ctx.fillRect(sea.x, 0, mapCanvas.width - sea.x, mapCanvas.height);

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = Math.max(1.5, mapCanvas.width / 170);
    const rd1 = toPx(0, 0);
    const rd2 = toPx(-170, 0);
    const rd3 = toPx(-520, -480);
    ctx.beginPath();
    ctx.moveTo(rd1.x, 12);
    ctx.lineTo(rd1.x, mapCanvas.height - 12);
    ctx.moveTo(rd2.x, 12);
    ctx.lineTo(rd2.x, mapCanvas.height - 12);
    ctx.moveTo(18, rd1.y);
    ctx.lineTo(sea.x, rd1.y);
    ctx.moveTo(rd2.x, toPx(0, -148).y);
    ctx.lineTo(rd3.x, rd3.y);
    ctx.stroke();

    // Non-overlapping district circles and label offsets
    const regions = [
      {
        name: 'OCEAN DR',
        x: 34,
        z: 140,
        lx: 310,
        lz: 210,
        color: 'rgba(212,178,106,0.34)',
        r: mapCanvas.width * 0.044,
      },
      {
        name: 'DOWNTOWN',
        x: -215,
        z: -10,
        lx: -230,
        lz: 30,
        color: 'rgba(90,209,232,0.30)',
        r: mapCanvas.width * 0.056,
      },
      {
        name: 'VICE HARBOR',
        x: 36,
        z: -240,
        lx: 330,
        lz: -280,
        color: 'rgba(104,211,145,0.30)',
        r: mapCanvas.width * 0.050,
      },
      {
        name: 'MT LEONIDA',
        x: -740,
        z: -640,
        lx: -740,
        lz: -640,
        color: 'rgba(134,217,138,0.28)',
        r: mapCanvas.width * 0.078,
      },
      {
        name: 'STARLIGHT',
        x: -760,
        z: -10,
        lx: -760,
        lz: -10,
        color: 'rgba(226,136,180,0.28)',
        r: mapCanvas.width * 0.074,
      },
      {
        name: 'REDROCK',
        x: -740,
        z: 620,
        lx: -740,
        lz: 620,
        color: 'rgba(246,173,85,0.28)',
        r: mapCanvas.width * 0.078,
      },
    ];
    const fontPx = Math.max(8, Math.round(mapCanvas.width * 0.029));
    ctx.font = `600 ${fontPx}px Inter, sans-serif`;
    ctx.textAlign = 'center';
    for (const r of regions) {
      const p = toPx(r.x, r.z);
      const lp = toPx(r.lx, r.lz);
      ctx.fillStyle = r.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r.r, 0, Math.PI * 2);
      ctx.fill();
      if (lp.x !== p.x || lp.y !== p.y) {
        ctx.strokeStyle = 'rgba(238,240,244,0.25)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(lp.x, lp.y);
        ctx.stroke();
      }
      ctx.fillStyle = '#eef0f4';
      ctx.fillText(r.name, lp.x, lp.y + fontPx * 0.35);
    }

    const wp = this.missions?.getActiveWaypoint?.();
    if (wp) {
      const p = toPx(wp.x, wp.z);
      ctx.strokeStyle = '#d4b26a';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(6, mapCanvas.width * 0.022), 0, Math.PI * 2);
      ctx.stroke();
    }

    if (this.customPin) {
      const p = toPx(this.customPin.x, this.customPin.z);
      ctx.fillStyle = '#e288b4';
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(4.5, mapCanvas.width * 0.016), 0, Math.PI * 2);
      ctx.fill();
    }

    const active = this.player?.getActive?.();
    if (active) {
      const p = toPx(active.pivot.position.x, active.pivot.position.z);
      ctx.fillStyle = '#68d391';
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(4, mapCanvas.width * 0.015), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  _openFullScreenMap() {
    this._closeFullScreenMap();
    const overlay = document.createElement('div');
    overlay.id = 'phone-fullscreen-map';
    Object.assign(overlay.style, {
      position: 'fixed',
      inset: '0',
      zIndex: '80',
      background: 'rgba(6, 9, 14, 0.9)',
      backdropFilter: 'blur(12px)',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '20px',
      fontFamily: '"Inter", "Segoe UI", system-ui, sans-serif',
      color: '#eef0f4',
    });

    const card = document.createElement('div');
    Object.assign(card.style, {
      width: 'min(760px, 95vw)',
      background: 'rgba(11, 14, 21, 0.96)',
      border: '1px solid rgba(212, 178, 106, 0.45)',
      borderRadius: '12px',
      padding: '16px',
      display: 'flex',
      flexDirection: 'column',
      gap: '12px',
    });

    card.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <div>
          <div style="font-size:10px;letter-spacing:0.18em;color:#d4b26a;font-weight:600;">VICE CITY 2,400M SATELLITE GPS</div>
          <div style="font-size:16px;font-weight:600;">Interactive Map &amp; Fast Travel</div>
        </div>
        <button id="fs-map-close" type="button" style="padding:6px 12px;border-radius:5px;border:1px solid rgba(255,255,255,0.2);background:rgba(255,255,255,0.07);color:#eef0f4;font-size:10px;cursor:pointer;">CLOSE [ESC]</button>
      </div>
    `;

    const body = document.createElement('div');
    Object.assign(body.style, {
      display: 'grid',
      gridTemplateColumns: 'minmax(0, 1fr) 210px',
      gap: '12px',
      alignItems: 'start',
    });

    const bigCanvas = document.createElement('canvas');
    bigCanvas.width = 500;
    bigCanvas.height = 500;
    Object.assign(bigCanvas.style, {
      width: '100%',
      aspectRatio: '1 / 1',
      borderRadius: '8px',
      border: '1px solid rgba(255,255,255,0.14)',
      cursor: 'crosshair',
    });
    this._draw2400MapCanvas(bigCanvas);

    bigCanvas.addEventListener('click', (e) => {
      const rect = bigCanvas.getBoundingClientRect();
      const nx = (e.clientX - rect.left) / rect.width;
      const nz = (e.clientY - rect.top) / rect.height;
      this.customPin = {
        x: Math.round(-1200 + nx * 2400),
        z: Math.round(-1200 + nz * 2400),
      };
      this._playTone(880, 0, 0.05, 0.02);
      this._draw2400MapCanvas(bigCanvas);
      this._renderApp();
    });

    const side = document.createElement('div');
    Object.assign(side.style, { display: 'flex', flexDirection: 'column', gap: '7px' });
    const hdr = document.createElement('div');
    hdr.style.cssText = 'font-size:10px;font-weight:600;letter-spacing:0.14em;color:#d4b26a;';
    hdr.textContent = 'FAST TRAVEL LANDMARKS';
    side.appendChild(hdr);

    for (const lm of FAST_TRAVEL_LANDMARKS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = lm.name;
      Object.assign(b.style, {
        padding: '8px 10px',
        borderRadius: '6px',
        border: `1px solid ${lm.color}55`,
        background: `${lm.color}18`,
        color: '#eef0f4',
        fontSize: '11px',
        textAlign: 'left',
        cursor: 'pointer',
      });
      b.addEventListener('click', () => this._fastTravelTo(lm.x, lm.z, lm.name));
      side.appendChild(b);
    }

    const pinTravelBtn = document.createElement('button');
    pinTravelBtn.type = 'button';
    pinTravelBtn.textContent = 'FAST TRAVEL TO PIN';
    Object.assign(pinTravelBtn.style, {
      marginTop: '6px',
      padding: '9px 10px',
      borderRadius: '6px',
      border: '1px solid rgba(226,136,180,0.65)',
      background: 'rgba(226,136,180,0.2)',
      color: '#eef0f4',
      fontSize: '10.5px',
      fontWeight: '600',
      cursor: 'pointer',
    });
    pinTravelBtn.addEventListener('click', () => {
      if (!this.customPin) {
        this.dialogue?.startSequence?.([{ speaker: 'DISPATCH', text: 'Tap anywhere on the 2,400m map to drop a GPS pin first.' }], { autoAdvanceMs: 2400 });
        return;
      }
      this._fastTravelTo(this.customPin.x, this.customPin.z, `GPS Pin (${this.customPin.x}, ${this.customPin.z})`);
    });
    side.appendChild(pinTravelBtn);

    body.append(bigCanvas, side);
    card.appendChild(body);
    overlay.appendChild(card);
    document.body.appendChild(overlay);
    this._fullMapOverlay = overlay;

    card.querySelector('#fs-map-close')?.addEventListener('click', () => this._closeFullScreenMap());
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) this._closeFullScreenMap();
    });
  }

  _closeFullScreenMap() {
    if (this._fullMapOverlay) {
      this._fullMapOverlay.remove();
      this._fullMapOverlay = null;
    }
  }

  _renderMap() {
    const hdrRow = document.createElement('div');
    hdrRow.style.cssText = 'display:flex;justify-content:space-between;align-items:center;';
    hdrRow.innerHTML = `
      <span style="font-size:10px;font-weight:600;letter-spacing:0.14em;color:#d4b26a;text-transform:uppercase;">2,400m GPS · Tap Pin</span>
      <button id="expand-map-btn" type="button" style="padding:3px 7px;border-radius:4px;border:1px solid rgba(212,178,106,0.5);background:rgba(212,178,106,0.16);color:#d4b26a;font-size:9px;font-weight:600;cursor:pointer;">FULLSCREEN</button>
    `;
    hdrRow.querySelector('#expand-map-btn')?.addEventListener('click', () => this._openFullScreenMap());
    this.screen.appendChild(hdrRow);

    const mapCanvas = document.createElement('canvas');
    mapCanvas.width = 264;
    mapCanvas.height = 264;
    Object.assign(mapCanvas.style, {
      width: '100%',
      aspectRatio: '1 / 1',
      borderRadius: '10px',
      border: '1px solid rgba(255,255,255,0.12)',
      background: '#0b1220',
      cursor: 'crosshair',
    });
    this.screen.appendChild(mapCanvas);
    this._draw2400MapCanvas(mapCanvas);

    mapCanvas.addEventListener('click', (e) => {
      const rect = mapCanvas.getBoundingClientRect();
      const nx = (e.clientX - rect.left) / rect.width;
      const nz = (e.clientY - rect.top) / rect.height;
      this.customPin = {
        x: Math.round(-1200 + nx * 2400),
        z: Math.round(-1200 + nz * 2400),
      };
      this._playTone(880, 0, 0.05, 0.02);
      this._renderApp();
    });

    const btnRow = document.createElement('div');
    btnRow.style.cssText = 'display:flex;gap:6px;';
    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.textContent = this.customPin ? `CLEAR (${this.customPin.x}, ${this.customPin.z})` : 'TAP MAP TO PIN';
    Object.assign(clearBtn.style, {
      flex: '1',
      padding: '7px',
      borderRadius: '6px',
      background: 'rgba(255,255,255,0.05)',
      border: '1px solid rgba(255,255,255,0.1)',
      color: '#eef0f4',
      fontSize: '9px',
      cursor: 'pointer',
    });
    clearBtn.addEventListener('click', () => {
      this.customPin = null;
      this._renderApp();
    });

    const warpBtn = document.createElement('button');
    warpBtn.type = 'button';
    warpBtn.textContent = 'FAST TRAVEL';
    warpBtn.disabled = !this.customPin;
    Object.assign(warpBtn.style, {
      padding: '7px 10px',
      borderRadius: '6px',
      background: this.customPin ? 'rgba(226,136,180,0.2)' : 'rgba(255,255,255,0.04)',
      border: `1px solid ${this.customPin ? 'rgba(226,136,180,0.55)' : 'rgba(255,255,255,0.08)'}`,
      color: '#eef0f4',
      fontSize: '9px',
      fontWeight: '600',
      cursor: this.customPin ? 'pointer' : 'not-allowed',
      opacity: this.customPin ? '1' : '0.45',
    });
    warpBtn.addEventListener('click', () => {
      if (this.customPin) {
        this._fastTravelTo(this.customPin.x, this.customPin.z, `GPS Pin (${this.customPin.x}, ${this.customPin.z})`);
      }
    });

    btnRow.append(clearBtn, warpBtn);
    this.screen.appendChild(btnRow);
  }

  _renderBank() {
    const credits = typeof window.__viceCredits === 'number' ? window.__viceCredits : this.getCredits();

    const card = document.createElement('div');
    Object.assign(card.style, {
      padding: '10px 12px',
      borderRadius: '9px',
      background: 'linear-gradient(135deg, rgba(104,211,145,0.16), rgba(16,22,32,0.7))',
      border: '1px solid rgba(104,211,145,0.4)',
    });
    card.innerHTML = `
      <div style="font-size:9px;letter-spacing:0.16em;color:#68d391;font-weight:700;">MAZE / VICE BANK PORTAL</div>
      <div style="font-size:20px;font-weight:700;margin-top:3px;">$${Number(credits).toLocaleString('en-US')}</div>
      <div style="font-size:9.5px;color:rgba(238,240,244,0.65);margin-top:2px;">Instant Wire &amp; LCN Equity Exchange</div>
    `;
    this.screen.appendChild(card);

    const stockHdr = document.createElement('div');
    stockHdr.style.cssText = 'font-size:9.5px;font-weight:600;letter-spacing:0.12em;color:#d4b26a;text-transform:uppercase;';
    stockHdr.textContent = 'Investment Portfolio';
    this.screen.appendChild(stockHdr);

    for (const s of this.bankState.stocks) {
      const shares = this.bankState.holdings[s.symbol] || 0;
      const diff = +(s.price - s.prev).toFixed(2);
      const up = diff >= 0;
      const canBuy = credits >= s.price;
      const row = document.createElement('div');
      Object.assign(row.style, {
        padding: '8px 9px',
        borderRadius: '7px',
        background: 'rgba(255,255,255,0.04)',
        border: '1px solid rgba(255,255,255,0.08)',
        display: 'flex',
        flexDirection: 'column',
        gap: '5px',
      });
      row.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <span style="font-size:11px;font-weight:700;">${escapeHtml(s.symbol)} <span style="font-weight:400;font-size:9.5px;color:rgba(238,240,244,0.58);">(${shares} sh)</span></span>
          <span style="font-size:10.5px;font-weight:600;color:${up ? '#68d391' : '#e05a68'};">$${s.price.toFixed(2)} ${up ? '▲' : '▼'}</span>
        </div>
        <div style="display:flex;gap:6px;">
          <button data-act="buy" type="button" style="flex:1;padding:4px;border-radius:4px;border:1px solid rgba(104,211,145,0.5);background:rgba(104,211,145,0.16);color:#eef0f4;font-size:9.5px;cursor:${canBuy ? 'pointer' : 'not-allowed'};opacity:${canBuy ? '1' : '0.4'};" ${canBuy ? '' : 'disabled'}>BUY 1</button>
          <button data-act="sell" type="button" style="flex:1;padding:4px;border-radius:4px;border:1px solid rgba(224,90,104,0.5);background:rgba(224,90,104,0.16);color:#eef0f4;font-size:9.5px;cursor:${shares > 0 ? 'pointer' : 'not-allowed'};opacity:${shares > 0 ? '1' : '0.4'};" ${shares > 0 ? '' : 'disabled'}>SELL 1</button>
        </div>
      `;
      row.querySelector('[data-act="buy"]')?.addEventListener('click', () => {
        if (credits < s.price) return;
        this.onCreditsChange(-Math.round(s.price));
        this.bankState.holdings[s.symbol] = (this.bankState.holdings[s.symbol] || 0) + 1;
        this.bankState.txLog.unshift(`Bought 1 ${s.symbol} @ $${s.price.toFixed(2)}`);
        if (this.bankState.txLog.length > 6) this.bankState.txLog.length = 6;
        this._saveJson(BANK_STORAGE_KEY, this.bankState);
        this._unlockAchievement('broker');
        this._playTone(760, 960, 0.06, 0.02);
        this._renderApp();
      });
      row.querySelector('[data-act="sell"]')?.addEventListener('click', () => {
        if ((this.bankState.holdings[s.symbol] || 0) <= 0) return;
        this.onCreditsChange(Math.round(s.price));
        this.bankState.holdings[s.symbol] -= 1;
        this.bankState.txLog.unshift(`Sold 1 ${s.symbol} @ $${s.price.toFixed(2)}`);
        if (this.bankState.txLog.length > 6) this.bankState.txLog.length = 6;
        this._saveJson(BANK_STORAGE_KEY, this.bankState);
        this._playTone(880, 1180, 0.06, 0.02);
        this._renderApp();
      });
      this.screen.appendChild(row);
    }

    const transferBtn = document.createElement('button');
    transferBtn.type = 'button';
    transferBtn.textContent = 'TRANSFER $500 TO LUCIA (PARTNER FUND)';
    const canSend = credits >= 500;
    Object.assign(transferBtn.style, {
      padding: '8px',
      borderRadius: '6px',
      background: 'rgba(212,178,106,0.16)',
      border: '1px solid rgba(212,178,106,0.45)',
      color: '#eef0f4',
      fontSize: '9.5px',
      fontWeight: '600',
      cursor: canSend ? 'pointer' : 'not-allowed',
      opacity: canSend ? '1' : '0.45',
    });
    transferBtn.disabled = !canSend;
    transferBtn.addEventListener('click', () => {
      if (credits < 500) return;
      this.onCreditsChange(-500);
      this.bankState.txLog.unshift('Instant Wire $500 -> Lucia Caminos');
      if (this.bankState.txLog.length > 6) this.bankState.txLog.length = 6;
      this._saveJson(BANK_STORAGE_KEY, this.bankState);
      this.dialogue?.startSequence?.([{ speaker: 'LUCIA', text: 'Got your $500 wire—always got your back!' }], { autoAdvanceMs: 2800 });
      this._renderApp();
    });
    this.screen.appendChild(transferBtn);

    // Render Bank Transaction Ledger (txLog)
    const txHdr = document.createElement('div');
    txHdr.style.cssText = 'font-size:9.5px;font-weight:600;letter-spacing:0.12em;color:rgba(238,240,244,0.68);text-transform:uppercase;margin-top:4px;';
    txHdr.textContent = 'Recent Ledger Activity';
    this.screen.appendChild(txHdr);

    const txBox = document.createElement('div');
    Object.assign(txBox.style, {
      display: 'flex',
      flexDirection: 'column',
      gap: '4px',
      padding: '7px 9px',
      borderRadius: '7px',
      background: 'rgba(0,0,0,0.34)',
      border: '1px solid rgba(255,255,255,0.08)',
    });
    for (const entry of this.bankState.txLog.slice(0, 6)) {
      const line = document.createElement('div');
      line.style.cssText = 'font-size:9.5px;color:rgba(238,240,244,0.8);border-bottom:1px solid rgba(255,255,255,0.04);padding-bottom:3px;';
      line.textContent = String(entry);
      txBox.appendChild(line);
    }
    this.screen.appendChild(txBox);
  }

  _renderCamera() {
    const hdr = document.createElement('div');
    hdr.style.cssText = 'font-size:10px;font-weight:600;letter-spacing:0.14em;color:#d4b26a;text-transform:uppercase;';
    hdr.textContent = 'Camera & Photo Gallery';
    this.screen.appendChild(hdr);

    for (let i = 0; i < CAMERA_MODES.length; i++) {
      const m = CAMERA_MODES[i];
      const active = i === this.cameraModeIndex;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = `${active ? '● ' : ''}${m.label}`;
      Object.assign(btn.style, {
        padding: '8px 11px',
        borderRadius: '7px',
        background: active ? 'rgba(212,178,106,0.18)' : 'rgba(255,255,255,0.04)',
        border: `1px solid ${active ? 'rgba(212,178,106,0.5)' : 'rgba(255,255,255,0.09)'}`,
        color: '#eef0f4',
        textAlign: 'left',
        fontSize: '10.5px',
        cursor: 'pointer',
      });
      btn.addEventListener('click', () => {
        this.cameraModeIndex = i;
        this.onCameraModeChange(m.id);
        this._playTone(760, 0, 0.04, 0.015);
        this._renderApp();
      });
      this.screen.appendChild(btn);
    }

    const snapBtn = document.createElement('button');
    snapBtn.type = 'button';
    snapBtn.textContent = 'CAPTURE TO SNAPMATIC GALLERY';
    Object.assign(snapBtn.style, {
      padding: '10px',
      borderRadius: '8px',
      background: 'rgba(246,173,85,0.22)',
      border: '1px solid rgba(246,173,85,0.55)',
      color: '#eef0f4',
      fontSize: '10.5px',
      fontWeight: '600',
      letterSpacing: '0.1em',
      cursor: 'pointer',
    });
    snapBtn.addEventListener('click', () => {
      this._playTone(1200, 1600, 0.06, 0.025);
      const canvas = document.getElementById('game-canvas');
      if (canvas) {
        try {
          const thumbCanvas = document.createElement('canvas');
          thumbCanvas.width = 240;
          thumbCanvas.height = 135;
          const tctx = thumbCanvas.getContext('2d');
          tctx.drawImage(canvas, 0, 0, 240, 135);
          const dataUrl = thumbCanvas.toDataURL('image/jpeg', 0.72);
          this.gallery.unshift({
            id: Date.now(),
            region: this._regionText,
            clock: this._clockText,
            dataUrl,
          });
          if (this.gallery.length > 6) this.gallery.length = 6;
          this._saveJson(GALLERY_STORAGE_KEY, this.gallery);
          this._unlockAchievement('photographer');
          this._pushSocialPost('@Snapmatic', `Uploaded sunset shot from ${this._regionText} at ${this._clockText}.`, '#Snapmatic');
          this._renderApp();
        } catch {
          // Safe fallback if canvas tainted
        }
      }
    });
    this.screen.appendChild(snapBtn);

    if (this.gallery.length) {
      const galHdr = document.createElement('div');
      galHdr.style.cssText = 'font-size:9.5px;font-weight:600;letter-spacing:0.12em;color:rgba(238,240,244,0.65);text-transform:uppercase;margin-top:4px;';
      galHdr.textContent = `Saved Snapshots (${this.gallery.length})`;
      this.screen.appendChild(galHdr);

      const galGrid = document.createElement('div');
      galGrid.style.cssText = 'display:grid;grid-template-columns:repeat(2,1fr);gap:6px;';
      for (const photo of this.gallery) {
        const card = document.createElement('div');
        card.style.cssText = 'border-radius:6px;overflow:hidden;border:1px solid rgba(255,255,255,0.12);background:rgba(0,0,0,0.4);';
        card.innerHTML = `
          <img src="${photo.dataUrl}" alt="Snapshot" style="width:100%;height:64px;object-fit:cover;display:block;" />
          <div style="display:flex;justify-content:space-between;align-items:center;padding:3px 5px;font-size:8.5px;color:rgba(238,240,244,0.75);">
            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(photo.region)}</span>
            <button data-del="${photo.id}" type="button" style="background:none;border:none;color:#e05a68;font-size:9px;cursor:pointer;">✕</button>
          </div>
        `;
        card.querySelector(`[data-del="${photo.id}"]`)?.addEventListener('click', () => {
          this.gallery = this.gallery.filter((g) => g.id !== photo.id);
          this._saveJson(GALLERY_STORAGE_KEY, this.gallery);
          this._renderApp();
        });
        galGrid.appendChild(card);
      }
      this.screen.appendChild(galGrid);
    }
  }

  _renderSocial() {
    const hdr = document.createElement('div');
    hdr.style.cssText = 'font-size:10px;font-weight:600;letter-spacing:0.14em;color:#5ad1e8;text-transform:uppercase;';
    hdr.textContent = 'Vice Social · Bleeter Feed';
    this.screen.appendChild(hdr);

    const postBar = document.createElement('div');
    postBar.style.cssText = 'display:flex;gap:6px;';
    const input = document.createElement('input');
    input.type = 'text';
    input.maxLength = 72;
    input.placeholder = 'Post a status to Vice City…';
    Object.assign(input.style, {
      flex: '1',
      padding: '6px 8px',
      borderRadius: '6px',
      border: '1px solid rgba(255,255,255,0.16)',
      background: 'rgba(0,0,0,0.4)',
      color: '#eef0f4',
      fontSize: '10.5px',
    });
    const postBtn = document.createElement('button');
    postBtn.type = 'button';
    postBtn.textContent = 'POST';
    Object.assign(postBtn.style, {
      padding: '6px 10px',
      borderRadius: '6px',
      border: '1px solid rgba(90,209,232,0.55)',
      background: 'rgba(90,209,232,0.18)',
      color: '#eef0f4',
      fontSize: '9.5px',
      fontWeight: '600',
      cursor: 'pointer',
    });
    postBtn.addEventListener('click', () => {
      const txt = input.value.trim();
      if (!txt) return;
      const who = this.player?.getActive?.()?.displayName || 'MARCUS';
      this._pushSocialPost(`@${who}`, txt, `#${this._regionText.replace(/\s+/g, '')}`);
      this._renderApp();
    });
    postBar.append(input, postBtn);
    this.screen.appendChild(postBar);

    for (const p of this.socialFeed) {
      const card = document.createElement('div');
      Object.assign(card.style, {
        padding: '8px 9px',
        borderRadius: '7px',
        background: 'rgba(255,255,255,0.04)',
        border: '1px solid rgba(255,255,255,0.08)',
      });
      card.innerHTML = `
        <div style="display:flex;justify-content:space-between;font-size:9.5px;">
          <span style="font-weight:700;color:#5ad1e8;">${escapeHtml(p.author)}</span>
          <span style="color:rgba(238,240,244,0.45);">${escapeHtml(p.time)}</span>
        </div>
        <div style="font-size:10.5px;line-height:1.4;margin-top:3px;color:rgba(238,240,244,0.88);">${escapeHtml(p.text)}</div>
        <div style="font-size:9px;color:#d4b26a;margin-top:3px;">${escapeHtml(p.tag)}</div>
      `;
      this.screen.appendChild(card);
    }
  }

  _renderRadio() {
    const hdr = document.createElement('div');
    hdr.style.cssText = 'font-size:10px;font-weight:600;letter-spacing:0.14em;color:#e288b4;text-transform:uppercase;';
    hdr.textContent = 'Vice Radio Tuner';
    this.screen.appendChild(hdr);

    for (const st of RADIO_STATIONS) {
      const active = this.activeStationId === st.id;
      const btn = document.createElement('button');
      btn.type = 'button';
      Object.assign(btn.style, {
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        padding: '9px 11px',
        borderRadius: '7px',
        background: active ? `${st.color}24` : 'rgba(255,255,255,0.04)',
        border: `1px solid ${active ? st.color : 'rgba(255,255,255,0.08)'}`,
        color: '#eef0f4',
        textAlign: 'left',
        cursor: 'pointer',
      });
      btn.innerHTML = `
        <div>
          <div style="font-size:11px;font-weight:600;color:${escapeHtml(st.color)};">${escapeHtml(st.name)}</div>
          <div style="font-size:9.5px;color:rgba(238,240,244,0.6);">${escapeHtml(st.genre)}</div>
        </div>
        <span style="font-size:10px;font-weight:600;color:${active ? '#68d391' : 'rgba(238,240,244,0.5)'};">${active ? 'LIVE' : escapeHtml(st.freq)}</span>
      `;
      btn.addEventListener('click', () => this.setRadioStation(st.id));
      this.screen.appendChild(btn);
    }
  }

  _renderAchievements() {
    const hdr = document.createElement('div');
    hdr.style.cssText = 'font-size:10px;font-weight:600;letter-spacing:0.14em;color:#d4b26a;text-transform:uppercase;';
    hdr.textContent = `Vice City Trophies (${this.unlockedAchievements.size}/${ACHIEVEMENT_DEFS.length})`;
    this.screen.appendChild(hdr);

    for (const a of ACHIEVEMENT_DEFS) {
      const got = this.unlockedAchievements.has(a.id);
      const card = document.createElement('div');
      Object.assign(card.style, {
        padding: '8px 10px',
        borderRadius: '7px',
        background: got ? 'rgba(212,178,106,0.14)' : 'rgba(255,255,255,0.03)',
        border: `1px solid ${got ? 'rgba(212,178,106,0.48)' : 'rgba(255,255,255,0.08)'}`,
        opacity: got ? '1' : '0.62',
      });
      card.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <span style="font-size:11px;font-weight:600;color:${got ? '#d4b26a' : '#eef0f4'};">${got ? '★ ' : ''}${escapeHtml(a.title)}</span>
          <span style="font-size:9px;color:#68d391;">+$${a.reward.toLocaleString('en-US')}</span>
        </div>
        <div style="font-size:9.5px;color:rgba(238,240,244,0.65);margin-top:2px;">${escapeHtml(a.desc)}</div>
      `;
      this.screen.appendChild(card);
    }
  }

  _renderWeather() {
    const hdr = document.createElement('div');
    hdr.style.cssText = 'font-size:10px;font-weight:600;letter-spacing:0.14em;color:#d4b26a;text-transform:uppercase;';
    hdr.textContent = 'Weather & 24H Clock';
    this.screen.appendChild(hdr);

    for (const w of WEATHER_PRESETS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      const timeStr = `${String(Math.floor(w.time)).padStart(2, '0')}:${w.time % 1 ? '30' : '00'}`;
      btn.innerHTML = `<span>${escapeHtml(w.label)}</span><span style="color:#d4b26a;">${escapeHtml(timeStr)}</span>`;
      Object.assign(btn.style, {
        display: 'flex',
        justifyContent: 'space-between',
        padding: '10px 12px',
        borderRadius: '8px',
        background: 'rgba(255,255,255,0.04)',
        border: '1px solid rgba(255,255,255,0.09)',
        color: '#eef0f4',
        fontSize: '11px',
        cursor: 'pointer',
      });
      btn.addEventListener('click', () => {
        this._playTone(620, 880, 0.06, 0.02);
        this.weatherSystem?.setWeather?.(w.id);
        if (typeof this.weatherSystem?.setTime === 'function') {
          this.weatherSystem.setTime(w.time);
        } else {
          this.weatherSystem?.setTimeOfDay?.(w.time);
        }
        this.onWeatherOverride(w);
      });
      this.screen.appendChild(btn);
    }
  }

  dispose() {
    clearTimeout(this._callTimeout);
    clearInterval(this._stockInterval);
    clearInterval(this._radioTimer);
    this._stopRingtone();
    this._closeFullScreenMap();
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('vice:credits-changed', this._onCredits);
    window.removeEventListener('vice:job-completed', this._onJobDone);
    window.removeEventListener('vice:robbery-completed', this._onRobberyDone);
    this.shell?.remove();
    if (this._ownsAudioCtx && this._audioCtx) {
      this._audioCtx.close().catch(() => {});
    }
    this._audioCtx = null;
  }
}
