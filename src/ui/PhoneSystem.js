
import { MISSIONS_50, STORY_ACTS } from '../data/Missions50.js';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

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

export class PhoneSystem {
  constructor(options = {}) {
    this.input = options.input || null;
    this.player = options.player || null;
    this.vehicle = options.vehicle || null;
    this.dialogue = options.dialogue || null;
    this.wanted = options.wanted || null;
    this.missions = options.missions || null;
    this.districts = options.districts || null;
    this.weatherSystem = options.weatherSystem || null;
    this.atmosphere = options.atmosphere || null;
    this.getCredits = options.getCredits || (() => window.__viceCredits ?? 0);
    this.onCreditsChange = options.onCreditsChange || (() => {});
    this.onHealthChange = options.onHealthChange || (() => {});
    this.onArmorChange = options.onArmorChange || (() => {});
    this.onStaminaBoost = options.onStaminaBoost || (() => {});
    this.onWeaponUnlock = options.onWeaponUnlock || (() => {});
    this.onCameraModeChange = options.onCameraModeChange || (() => {});
    this.onWeatherOverride = options.onWeatherOverride || (() => {});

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
    this._clockText = '18:10';
    this._regionText = 'OCEAN DRIVE';

    this._buildUI();
    this._bindKeyboard();
  }

  _getAudioCtx() {
    if (!this._audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) this._audioCtx = new Ctx();
    }
    if (this._audioCtx && this._audioCtx.state === 'suspended') {
      this._audioCtx.resume().catch(() => {});
    }
    return this._audioCtx;
  }

  _playTone(freqA, freqB = 0, duration = 0.08, volume = 0.03, type = 'sine') {
    try {
      const ctx = this._getAudioCtx();
      if (!ctx) return;
      const now = ctx.currentTime;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0008, now);
      gain.gain.linearRampToValueAtTime(volume, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0004, now + duration);
      gain.connect(ctx.destination);

      const osc1 = ctx.createOscillator();
      osc1.type = type;
      osc1.frequency.setValueAtTime(freqA, now);
      osc1.connect(gain);
      osc1.start(now);
      osc1.stop(now + duration + 0.01);

      if (freqB > 0) {
        const osc2 = ctx.createOscillator();
        osc2.type = type;
        osc2.frequency.setValueAtTime(freqB, now);
        osc2.connect(gain);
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

  _buildUI() {
    this.shell = document.createElement('div');
    this.shell.id = 'vice-phone-shell';
    Object.assign(this.shell.style, {
      position: 'fixed',
      right: '20px',
      bottom: '54px',
      width: '292px',
      height: '478px',
      borderRadius: '22px',
      background: 'linear-gradient(165deg, rgba(14, 17, 24, 0.96), rgba(8, 10, 14, 0.98))',
      border: '1px solid rgba(212, 178, 106, 0.38)',
      boxShadow: '0 22px 54px rgba(0, 0, 0, 0.72), inset 0 0 0 1px rgba(255,255,255,0.06)',
      backdropFilter: 'blur(18px)',
      WebkitBackdropFilter: 'blur(18px)',
      color: '#eef0f4',
      fontFamily: '"Inter", "Segoe UI", system-ui, -apple-system, sans-serif',
      zIndex: '72',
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
      <button data-nav="dialer" type="button" style="background:none;border:none;color:rgba(238,240,244,0.72);font-size:10px;letter-spacing:0.12em;cursor:pointer;text-transform:uppercase;">Dial</button>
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
      this._playTone(540, 810, 0.07, 0.02);
      if (document.pointerLockElement) {
        document.exitPointerLock?.();
      }
      this._renderApp();
    } else {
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

  _renderApp() {
    this.screen.innerHTML = '';

    if (this.activeApp === 'home') this._renderHome();
    else if (this.activeApp === 'contacts') this._renderContacts();
    else if (this.activeApp === 'dialer') this._renderDialer();
    else if (this.activeApp === 'missions') this._renderMissions();
    else if (this.activeApp === 'map') this._renderMap();
    else if (this.activeApp === 'camera') this._renderCamera();
    else if (this.activeApp === 'weather') this._renderWeather();
  }

  _renderHome() {
    const activeM = this.missions?.activeMission;
    const completedCount = this.missions?.completed?.size || 0;

    const header = document.createElement('div');
    Object.assign(header.style, {
      padding: '12px',
      borderRadius: '10px',
      background: 'linear-gradient(135deg, rgba(212,178,106,0.14), rgba(24,30,44,0.5))',
      border: '1px solid rgba(212,178,106,0.28)',
    });
    header.innerHTML = `
      <div style="font-size:9px;letter-spacing:0.16em;color:#d4b26a;font-weight:600;">${escapeHtml(this._regionText)}</div>
      <div style="font-size:20px;font-weight:600;letter-spacing:0.06em;margin:3px 0;">${escapeHtml(this._clockText)}</div>
      <div style="font-size:10px;color:rgba(238,240,244,0.75);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
        ${activeM ? `Active: M${String(activeM.id).padStart(2, '0')} · ${escapeHtml(activeM.title)}` : `Neon Tide: ${completedCount}/50 Missions`}
      </div>
    `;
    this.screen.appendChild(header);

    const grid = document.createElement('div');
    Object.assign(grid.style, {
      display: 'grid',
      gridTemplateColumns: 'repeat(2, 1fr)',
      gap: '9px',
      marginTop: '4px',
    });

    const apps = [
      { id: 'contacts', icon: 'CALLS', title: 'Contacts', sub: '6 VIP Lines', accent: '#68d391' },
      { id: 'dialer', icon: 'DIAL', title: 'Keypad', sub: '911 · 555 Codes', accent: '#5ad1e8' },
      { id: 'missions', icon: '50 OPS', title: 'Campaign', sub: `${completedCount}/50 Done`, accent: '#d4b26a' },
      { id: 'map', icon: 'GPS', title: '2,400m Map', sub: '6 Regions · Pin', accent: '#e288b4' },
      { id: 'camera', icon: 'CAM', title: 'Camera', sub: 'Lens & Snap', accent: '#f6ad55' },
      { id: 'weather', icon: 'SKY', title: 'Time / Sky', sub: '6 Presets', accent: '#90cdf4' },
    ];

    for (const app of apps) {
      const btn = document.createElement('button');
      btn.type = 'button';
      Object.assign(btn.style, {
        padding: '12px 10px',
        borderRadius: '10px',
        background: 'rgba(255,255,255,0.04)',
        border: '1px solid rgba(255,255,255,0.09)',
        color: '#eef0f4',
        textAlign: 'left',
        cursor: 'pointer',
      });
      btn.innerHTML = `
        <div style="font-size:9px;font-weight:700;letter-spacing:0.14em;color:${escapeHtml(app.accent)};margin-bottom:5px;">${escapeHtml(app.icon)}</div>
        <div style="font-size:12px;font-weight:600;">${escapeHtml(app.title)}</div>
        <div style="font-size:10px;color:rgba(238,240,244,0.55);margin-top:2px;">${escapeHtml(app.sub)}</div>
      `;
      btn.addEventListener('click', () => {
        this._playTone(680, 0, 0.04, 0.015);
        this.openApp(app.id);
      });
      grid.appendChild(btn);
    }
    this.screen.appendChild(grid);

    const tip = document.createElement('div');
    Object.assign(tip.style, {
      marginTop: 'auto',
      padding: '8px 10px',
      borderRadius: '8px',
      background: 'rgba(255,255,255,0.03)',
      border: '1px solid rgba(255,255,255,0.06)',
      fontSize: '9.5px',
      lineHeight: '1.45',
      color: 'rgba(238,240,244,0.6)',
    });
    tip.textContent = 'Hot Codes: 555-0199 Supercar · 555-0142 Bribe ($2.5k) · 555-0177 Armor · 911 EMS';
    this.screen.appendChild(tip);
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
          <div style="font-size:9px;color:rgba(238,240,244,0.56);">${escapeHtml(m.type.toUpperCase())} · +$${m.reward}${isDone ? ' · ✓' : ''}</div>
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

  _renderMap() {
    const hdr = document.createElement('div');
    hdr.style.cssText = 'font-size:10px;font-weight:600;letter-spacing:0.14em;color:#d4b26a;text-transform:uppercase;';
    hdr.textContent = '2,400m Regional GPS · Click to Pin';
    this.screen.appendChild(hdr);

    const mapCanvas = document.createElement('canvas');
    mapCanvas.width = 252;
    mapCanvas.height = 252;
    Object.assign(mapCanvas.style, {
      width: '100%',
      aspectRatio: '1 / 1',
      borderRadius: '10px',
      border: '1px solid rgba(255,255,255,0.12)',
      background: '#0b1220',
      cursor: 'crosshair',
    });
    this.screen.appendChild(mapCanvas);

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

    // Subtle desert & mountain terrain sectors on the west
    const westEdge = toPx(-350, -1200);
    const northCut = toPx(-350, -320);
    const southCut = toPx(-350, 260);
    ctx.fillStyle = 'rgba(134, 152, 118, 0.14)';
    ctx.fillRect(0, 0, westEdge.x, northCut.y); // Mount Leonida
    ctx.fillStyle = 'rgba(182, 148, 198, 0.12)';
    ctx.fillRect(0, northCut.y, westEdge.x, southCut.y - northCut.y); // Starlight Hills
    ctx.fillStyle = 'rgba(206, 134, 78, 0.14)';
    ctx.fillRect(0, southCut.y, westEdge.x, mapCanvas.height - southCut.y); // Redrock Desert

    // Atlantic Ocean east of Ocean Drive
    const sea = toPx(75, -1200);
    ctx.fillStyle = '#123e59';
    ctx.fillRect(sea.x, 0, mapCanvas.width - sea.x, mapCanvas.height);

    // Arterial road grid lines
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.lineWidth = 1.5;
    const rd1 = toPx(0, 0);
    const rd2 = toPx(-170, 0);
    ctx.beginPath();
    ctx.moveTo(rd1.x, 14);
    ctx.lineTo(rd1.x, mapCanvas.height - 14);
    ctx.moveTo(rd2.x, 14);
    ctx.lineTo(rd2.x, mapCanvas.height - 14);
    ctx.moveTo(18, rd1.y);
    ctx.lineTo(sea.x, rd1.y);
    ctx.stroke();

    const regions = [
      { name: 'OCEAN DR', x: 22, z: 18, color: 'rgba(212,178,106,0.34)', r: 15 },
      { name: 'DOWNTOWN', x: -175, z: 0, color: 'rgba(90,209,232,0.30)', r: 18 },
      { name: 'VICE HARBOR', x: 18, z: -240, color: 'rgba(104,211,145,0.30)', r: 15 },
      { name: 'MT LEONIDA', x: -680, z: -640, color: 'rgba(134,217,138,0.28)', r: 22 },
      { name: 'STARLIGHT', x: -680, z: -10, color: 'rgba(226,136,180,0.28)', r: 21 },
      { name: 'REDROCK', x: -680, z: 620, color: 'rgba(246,173,85,0.28)', r: 22 },
    ];
    ctx.font = '600 7.5px Inter, sans-serif';
    ctx.textAlign = 'center';
    for (const r of regions) {
      const p = toPx(r.x, r.z);
      ctx.fillStyle = r.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#eef0f4';
      ctx.fillText(r.name, p.x, p.y + 3);
    }

    const wp = this.missions?.getActiveWaypoint?.();
    if (wp) {
      const p = toPx(wp.x, wp.z);
      ctx.strokeStyle = '#d4b26a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 6, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (this.customPin) {
      const p = toPx(this.customPin.x, this.customPin.z);
      ctx.fillStyle = '#e288b4';
      ctx.beginPath();
      ctx.arc(p.x, p.y, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }

    const active = this.player?.getActive?.();
    if (active) {
      const p = toPx(active.pivot.position.x, active.pivot.position.z);
      ctx.fillStyle = '#68d391';
      ctx.beginPath();
      ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
      ctx.fill();
    }

    mapCanvas.addEventListener('click', (e) => {
      const rect = mapCanvas.getBoundingClientRect();
      const nx = (e.clientX - rect.left) / rect.width;
      const nz = (e.clientY - rect.top) / rect.height;
      this.customPin = {
        x: Math.round(minX + nx * spanX),
        z: Math.round(minZ + nz * spanZ),
      };
      this._playTone(880, 0, 0.05, 0.02);
      this._renderApp();
    });

    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.textContent = this.customPin ? `CLEAR PIN (${this.customPin.x}, ${this.customPin.z})` : 'TAP MAP TO SET GPS PIN';
    Object.assign(clearBtn.style, {
      padding: '7px',
      borderRadius: '6px',
      background: 'rgba(255,255,255,0.05)',
      border: '1px solid rgba(255,255,255,0.1)',
      color: '#eef0f4',
      fontSize: '9.5px',
      cursor: 'pointer',
    });
    clearBtn.addEventListener('click', () => {
      this.customPin = null;
      this._renderApp();
    });
    this.screen.appendChild(clearBtn);
  }

  _renderCamera() {
    const hdr = document.createElement('div');
    hdr.style.cssText = 'font-size:10px;font-weight:600;letter-spacing:0.14em;color:#d4b26a;text-transform:uppercase;';
    hdr.textContent = 'Camera & Photo Mode';
    this.screen.appendChild(hdr);

    for (let i = 0; i < CAMERA_MODES.length; i++) {
      const m = CAMERA_MODES[i];
      const active = i === this.cameraModeIndex;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = `${active ? '● ' : ''}${m.label}`;
      Object.assign(btn.style, {
        padding: '10px 12px',
        borderRadius: '8px',
        background: active ? 'rgba(212,178,106,0.18)' : 'rgba(255,255,255,0.04)',
        border: `1px solid ${active ? 'rgba(212,178,106,0.5)' : 'rgba(255,255,255,0.09)'}`,
        color: '#eef0f4',
        textAlign: 'left',
        fontSize: '11px',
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
    snapBtn.textContent = 'TAKE SNAPSHOT';
    Object.assign(snapBtn.style, {
      marginTop: 'auto',
      padding: '11px',
      borderRadius: '8px',
      background: 'rgba(246,173,85,0.2)',
      border: '1px solid rgba(246,173,85,0.55)',
      color: '#eef0f4',
      fontSize: '11px',
      fontWeight: '600',
      letterSpacing: '0.12em',
      cursor: 'pointer',
    });
    snapBtn.addEventListener('click', () => {
      this._playTone(1200, 1600, 0.06, 0.025);
      const canvas = document.getElementById('game-canvas');
      if (canvas) {
        try {
          const link = document.createElement('a');
          link.download = `ocean-drive-${Date.now()}.png`;
          link.href = canvas.toDataURL('image/png');
          link.click();
        } catch {
          // Safe fallback if canvas tainted
        }
      }
    });
    this.screen.appendChild(snapBtn);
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
    this._stopRingtone();
    window.removeEventListener('keydown', this._onKeyDown);
    this.shell?.remove();
    if (this._audioCtx) {
      this._audioCtx.close().catch(() => {});
    }
  }
}
