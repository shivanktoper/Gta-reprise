import * as THREE from 'three';

const CHOICES_STORAGE_KEY = 'ocean_drive_choices_v1';

const CUTSCENES = {
  crew_toast: {
    id: 'crew_toast',
    title: 'THE CREW TOAST',
    subtitle: 'Ocean Drive Penthouse · Victory Over Vice City',
    shots: [
      {
        speaker: 'MARCUS',
        text: 'From hustling ledgers on Pier 2 to owning the whole neon skyline. Here is to the crew.',
        path: [[4.5, 2.3, 5.6], [2.4, 2.0, 5.0], [0.4, 1.85, 4.4]],
        lookPath: [[0, 1.4, 0], [0, 1.45, 0]],
        duration: 4.5,
      },
      {
        speaker: 'LUCIA',
        text: 'To Elena’s engines, Dex’s ghost wires, and Rafael’s vision. Nobody touches Vice City without us.',
        path: [[-4.2, 1.9, 4.8], [-3.2, 2.0, 2.2], [-2.2, 1.85, -0.4]],
        lookPath: [[0, 1.45, 0], [0.3, 1.4, 0]],
        duration: 4.5,
      },
      {
        speaker: 'RAFAEL',
        text: 'Drink it in, partners. Tonight, every beacon on Ocean Drive burns for you.',
        path: [[0.8, 3.0, -5.8], [2.2, 3.6, -4.4], [4.2, 4.4, -2.5]],
        lookPath: [[0, 1.3, 0], [0, 1.2, 0]],
        duration: 4.2,
      },
    ],
  },
  movie_premiere: {
    id: 'movie_premiere',
    title: 'MOVIE PREMIERE RED-CARPET',
    subtitle: 'Downtown Plaza Theater · Neon Lights & Paparazzi',
    shots: [
      {
        speaker: 'ELENA',
        text: 'Half the city’s elites are lined up on the crimson carpet tonight—and your car just stole every flashbulb.',
        path: [[5.8, 2.2, 6.4], [3.6, 1.9, 5.2], [1.4, 1.7, 4.0]],
        lookPath: [[0, 1.3, 0], [0, 1.35, 0]],
        duration: 4.4,
      },
      {
        speaker: 'LUCIA',
        text: 'Smile for the lenses, Marcus. Tomorrow they write headlines about the Grand Union.',
        path: [[-4.2, 1.8, 4.2], [-2.6, 1.65, 3.4], [-0.8, 1.6, 2.8]],
        lookPath: [[0, 1.4, 0], [0, 1.45, 0]],
        duration: 4.4,
      },
    ],
  },
  friends_farewell: {
    id: 'friends_farewell',
    title: 'A FRIEND’S FAREWELL',
    subtitle: 'Mount Leonida Overlook · Before the Final Heist',
    shots: [
      {
        speaker: 'RAFAEL',
        text: 'My flight out of Redrock leaves before dawn. Once you breach the National Bank, there is no going back.',
        path: [[3.8, 2.1, 5.0], [2.5, 2.3, 3.6], [1.2, 2.5, 2.2]],
        lookPath: [[0, 1.45, 0], [0, 1.5, 0]],
        duration: 4.8,
      },
      {
        speaker: 'MARCUS',
        text: 'You built the ladder that got us out of the gutter, Raf. Safe skies—we will finish what we started.',
        path: [[-3.5, 1.8, 4.0], [-2.4, 2.0, 2.6], [-1.2, 2.2, 1.5]],
        lookPath: [[0, 1.4, 0], [0, 1.35, 0]],
        duration: 4.6,
      },
    ],
  },
  ending_a: {
    id: 'ending_a',
    title: 'ENDING A · KINGS OF LEONIDA',
    subtitle: 'Honor & Loyalty · The Syndicate Crowns You',
    shots: [
      {
        speaker: 'MARCUS',
        text: 'We kept our word to the crew and spared the innocent. Every district from Mount Leonida to Starlight answers to us.',
        path: [[5.4, 2.7, 6.4], [2.8, 2.9, 5.4], [0, 3.2, 4.8]],
        lookPath: [[0, 1.4, 0], [0, 1.5, 0]],
        duration: 5.0,
      },
      {
        speaker: 'LUCIA',
        text: 'Fifty contracts, zero betrayal. Welcome to the throne of Leonida, partner.',
        path: [[-4.4, 2.1, 4.6], [-2.4, 2.4, 3.2], [0, 2.8, -3.5]],
        lookPath: [[0, 1.45, 0], [0, 1.4, 0]],
        duration: 4.8,
      },
    ],
  },
  ending_b: {
    id: 'ending_b',
    title: 'ENDING B · BLOOD ON THE NEON',
    subtitle: 'Ruthless Dominance · Fear Rules Vice City',
    shots: [
      {
        speaker: 'MARCUS',
        text: 'We burned every rival bridge and took the vault by force. Nobody left standing dares whisper our names.',
        path: [[3.6, 1.6, 4.4], [2.2, 1.8, 3.0], [0.8, 2.1, 2.0]],
        lookPath: [[0, 1.4, 0], [0, 1.35, 0]],
        duration: 5.0,
      },
      {
        speaker: 'DEX',
        text: 'VCPD scanners are dark, the cash is stacked sky-high—and the crown sits heavy in the neon rain.',
        path: [[-4.8, 2.8, -5.0], [-2.6, 3.2, -3.6], [0, 3.8, -2.8]],
        lookPath: [[0, 1.3, 0], [0, 1.25, 0]],
        duration: 4.8,
      },
    ],
  },
  ending_c: {
    id: 'ending_c',
    title: 'ENDING C · SUNSET DEPARTURE',
    subtitle: 'Clean Break · Beyond the Horizon',
    shots: [
      {
        speaker: 'LUCIA',
        text: 'Fifty million in gold bullion in the trunk and two clean passports on the dash. Let Vice City fight over the ashes.',
        path: [[5.0, 1.9, 5.6], [3.0, 2.1, 4.2], [1.0, 2.3, 3.0]],
        lookPath: [[0, 1.35, 0], [0, 1.4, 0]],
        duration: 5.0,
      },
      {
        speaker: 'MARCUS',
        text: 'Drop the top and hit the causeway. Sunset is ours forever.',
        path: [[-5.6, 2.4, 6.0], [-3.2, 3.0, 4.6], [-1.0, 3.6, 3.4]],
        lookPath: [[0, 1.35, 0], [0, 1.3, 0]],
        duration: 4.8,
      },
    ],
  },
};

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export class CinematicCutsceneSystem {
  constructor(camera, { player = null } = {}) {
    this.camera = camera;
    this.player = player;

    this.activeScene = null;
    this.shotIndex = 0;
    this.shotTimer = 0;
    this.anchorPos = new THREE.Vector3();
    this.camCurrentLook = new THREE.Vector3();
    this.onComplete = null;

    this._posCurve = null;
    this._lookCurve = null;
    this._tmpCurvePos = new THREE.Vector3();
    this._tmpCurveLook = new THREE.Vector3();

    this.activeChoice = null;
    this.choices = this._loadChoices();
    this._syncGlobalConsequences();

    this._audioCtx = null;
    this._ownsAudioCtx = false;
    this._scoreNodes = [];
    this._scoreMaster = null;
    this._scoreStopTimer = null;
    this._buildUI();

    this._onKeyDown = (e) => {
      if (!this.activeChoice) return;
      if (e.target && ['INPUT', 'TEXTAREA'].includes(e.target.tagName)) return;
      if (e.code === 'Digit1') {
        e.preventDefault();
        this._selectChoice('A');
      } else if (e.code === 'Digit2') {
        e.preventDefault();
        this._selectChoice('B');
      }
    };
    window.addEventListener('keydown', this._onKeyDown);
  }

  _loadChoices() {
    try {
      const raw = localStorage.getItem(CHOICES_STORAGE_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  _saveChoices() {
    try {
      localStorage.setItem(CHOICES_STORAGE_KEY, JSON.stringify(this.choices));
    } catch {
      // Safe no-op
    }
    this._syncGlobalConsequences();
  }

  exportChoices() {
    return { ...this.choices };
  }

  importChoices(obj) {
    if (!obj || typeof obj !== 'object') return;
    this.choices = { ...obj };
    this._saveChoices();
  }

  getConsequences() {
    const c1 = this.choices.m20_datacore || 'A';
    const c2 = this.choices.m40_reckoning || 'A';
    const c3 = this.choices.m48_vault_escape || 'A';
    const sparedAnalyst = c1 === 'A';
    const truceHonored = c2 === 'A';
    const departAtSunset = c3 === 'B';
    const ruthlessCount = (c1 === 'B' ? 1 : 0) + (c2 === 'B' ? 1 : 0);

    return {
      sparedAnalyst,
      truceHonored,
      departAtSunset,
      ruthlessReputation: ruthlessCount > 0,
      wantedHeatMult: ruthlessCount === 2 ? 1.25 : sparedAnalyst ? 0.85 : 1.0,
      respectBonus: (sparedAnalyst ? 15 : 0) + (truceHonored ? 20 : 0),
    };
  }

  _syncGlobalConsequences() {
    if (typeof window !== 'undefined') {
      const c = this.getConsequences();
      window.__viceConsequences = c;
      window.dispatchEvent(new CustomEvent('vice:choice-consequence', { detail: c }));
    }
  }

  _buildUI() {
    // Keep dialogue strictly below Phone (74) and Pause/Modals (85)
    const anchor = document.getElementById('dialogue-hud-anchor');
    if (anchor) anchor.style.zIndex = '68';

    this.topBar = document.createElement('div');
    this.bottomBar = document.createElement('div');
    const barStyle = {
      position: 'fixed',
      left: '0',
      right: '0',
      height: '0px',
      background: '#040508',
      zIndex: '62',
      pointerEvents: 'none',
      transition: 'height 0.55s cubic-bezier(0.22, 1, 0.36, 1)',
    };
    Object.assign(this.topBar.style, { ...barStyle, top: '0' });
    Object.assign(this.bottomBar.style, { ...barStyle, bottom: '0' });

    this.captionBox = document.createElement('div');
    Object.assign(this.captionBox.style, {
      position: 'fixed',
      left: '50%',
      bottom: '18px',
      transform: 'translateX(-50%)',
      width: 'min(680px, calc(100vw - 48px))',
      zIndex: '63',
      display: 'none',
      flexDirection: 'column',
      alignItems: 'center',
      textAlign: 'center',
      fontFamily: '"Inter", "Segoe UI", system-ui, -apple-system, sans-serif',
      pointerEvents: 'auto',
      cursor: 'pointer',
    });

    this.titleCard = document.createElement('div');
    Object.assign(this.titleCard.style, {
      position: 'fixed',
      top: '22px',
      left: '28px',
      zIndex: '63',
      display: 'none',
      fontFamily: '"Inter", "Segoe UI", system-ui, -apple-system, sans-serif',
      pointerEvents: 'none',
    });

    this.skipBtn = document.createElement('button');
    this.skipBtn.type = 'button';
    this.skipBtn.textContent = '[SPACE] NEXT · [ESC] SKIP';
    Object.assign(this.skipBtn.style, {
      position: 'fixed',
      top: '20px',
      right: '24px',
      zIndex: '64',
      display: 'none',
      padding: '5px 10px',
      borderRadius: '4px',
      border: '1px solid rgba(255,255,255,0.18)',
      background: 'rgba(10,12,16,0.72)',
      color: 'rgba(238,240,244,0.8)',
      fontSize: '9.5px',
      letterSpacing: '0.12em',
      cursor: 'pointer',
    });
    this.skipBtn.addEventListener('click', () => this.skip());
    this.captionBox.addEventListener('click', () => this._advanceShot());

    this.choiceOverlay = document.createElement('div');
    this.choiceOverlay.id = 'cinematic-choice-overlay';
    Object.assign(this.choiceOverlay.style, {
      position: 'fixed',
      inset: '0',
      display: 'none',
      alignItems: 'center',
      justifyContent: 'center',
      background: 'rgba(6, 8, 12, 0.72)',
      backdropFilter: 'blur(10px)',
      WebkitBackdropFilter: 'blur(10px)',
      zIndex: '84',
      fontFamily: '"Inter", "Segoe UI", system-ui, -apple-system, sans-serif',
      pointerEvents: 'auto',
    });

    this.choiceCard = document.createElement('div');
    Object.assign(this.choiceCard.style, {
      width: 'min(540px, calc(100vw - 32px))',
      padding: '24px',
      borderRadius: '10px',
      background: 'rgba(11, 14, 20, 0.96)',
      border: '1px solid rgba(212, 178, 106, 0.45)',
      boxShadow: '0 20px 56px rgba(0,0,0,0.78)',
      color: '#eef0f4',
    });
    this.choiceOverlay.appendChild(this.choiceCard);

    document.body.append(this.topBar, this.bottomBar, this.titleCard, this.captionBox, this.skipBtn, this.choiceOverlay);
  }

  _startDramaticScore() {
    this._stopDramaticScore();
    try {
      const mgr = typeof window !== 'undefined' ? window.__audioManager : null;
      let ctx = mgr?._ensureContext?.() || mgr?.ctx || null;
      let dest = mgr?.buses?.ambience || mgr?.buses?.sfx || null;

      if (!ctx) {
        if (!this._audioCtx) {
          const Ctx = window.AudioContext || window.webkitAudioContext;
          if (!Ctx) return;
          this._audioCtx = new Ctx();
          this._ownsAudioCtx = !window.__vcAudioShimInstalled;
        }
        ctx = this._audioCtx;
        dest = ctx.destination;
      } else {
        this._audioCtx = ctx;
        this._ownsAudioCtx = false;
      }

      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }

      const now = ctx.currentTime;
      const master = ctx.createGain();
      master.gain.setValueAtTime(0.0001, now);
      master.gain.linearRampToValueAtTime(0.045, now + 1.1);
      master.connect(dest || ctx.destination);

      const freqs = [110, 164.81, 220, 261.63];
      for (const f of freqs) {
        const osc = ctx.createOscillator();
        osc.type = f < 140 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(f, now);
        osc.connect(master);
        osc.start(now);
        this._scoreNodes.push(osc);
      }
      this._scoreMaster = master;
    } catch {
      // Safe no-op
    }
  }

  _stopDramaticScore() {
    clearTimeout(this._scoreStopTimer);
    const nodes = this._scoreNodes.splice(0);
    const master = this._scoreMaster;
    this._scoreMaster = null;

    if (master && this._audioCtx) {
      try {
        const now = this._audioCtx.currentTime;
        master.gain.cancelScheduledValues(now);
        master.gain.linearRampToValueAtTime(0.0001, now + 0.35);
      } catch {
        // Ignore
      }
    }

    this._scoreStopTimer = setTimeout(() => {
      for (const n of nodes) {
        try {
          n.stop();
          n.disconnect();
        } catch {
          // Ignore
        }
      }
      if (master) {
        try {
          master.disconnect();
        } catch {
          // Ignore
        }
      }
    }, 380);
  }

  playCutscene(cutsceneId, { anchorPos = null, onComplete = null } = {}) {
    const def = CUTSCENES[cutsceneId];
    if (!def) {
      onComplete?.();
      return;
    }
    this.activeScene = def;
    this.shotIndex = 0;
    this.shotTimer = 0;
    this.onComplete = onComplete;

    if (anchorPos) {
      this.anchorPos.copy(anchorPos);
    } else {
      const ch = this.player?.getActive?.();
      if (ch?.pivot?.position) {
        this.anchorPos.copy(ch.pivot.position);
      } else {
        this.anchorPos.set(0, 0, 0);
      }
    }
    this.camCurrentLook.copy(this.anchorPos).add(new THREE.Vector3(0, 1.4, 0));

    this.topBar.style.height = 'max(48px, calc((100vh - (100vw / 2.39)) / 2))';
    this.bottomBar.style.height = 'max(72px, calc((100vh - (100vw / 2.39)) / 2))';

    this.titleCard.innerHTML = `
      <div style="font-size:9.5px;letter-spacing:0.2em;color:#d4b26a;font-weight:600;">${escapeHtml(def.subtitle)}</div>
      <div style="font-size:17px;font-weight:600;letter-spacing:0.12em;color:#eef0f4;margin-top:2px;">${escapeHtml(def.title)}</div>
    `;
    this.titleCard.style.display = 'block';
    this.captionBox.style.display = 'flex';
    this.skipBtn.style.display = 'block';

    this._startDramaticScore();
    this._renderShot();
  }

  _buildShotSplines(shot) {
    const pts = (shot.path || [shot.offset || [4, 2, 5]]).map(
      (p) => new THREE.Vector3(this.anchorPos.x + p[0], this.anchorPos.y + p[1], this.anchorPos.z + p[2])
    );
    if (pts.length === 1) {
      pts.push(pts[0].clone().add(new THREE.Vector3(0.8, 0.2, -0.4)));
    }
    this._posCurve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.5);

    const lookPts = (shot.lookPath || [shot.lookOffset || [0, 1.4, 0]]).map(
      (p) => new THREE.Vector3(this.anchorPos.x + p[0], this.anchorPos.y + p[1], this.anchorPos.z + p[2])
    );
    if (lookPts.length === 1) {
      lookPts.push(lookPts[0].clone());
    }
    this._lookCurve = new THREE.CatmullRomCurve3(lookPts, false, 'catmullrom', 0.5);
  }

  _renderShot() {
    if (!this.activeScene) return;
    const shot = this.activeScene.shots[this.shotIndex];
    if (!shot) {
      this.skip();
      return;
    }
    this.shotTimer = 0;
    this._buildShotSplines(shot);
    this.captionBox.innerHTML = `
      <div style="font-size:10px;font-weight:700;letter-spacing:0.18em;color:#d4b26a;margin-bottom:4px;">${escapeHtml(shot.speaker)}</div>
      <div style="font-size:14.5px;line-height:1.45;color:#eef0f4;text-shadow:0 2px 10px rgba(0,0,0,0.9);">${escapeHtml(shot.text)}</div>
    `;
  }

  _advanceShot() {
    if (!this.activeScene) return;
    this.shotIndex += 1;
    if (this.shotIndex >= this.activeScene.shots.length) {
      this.skip();
    } else {
      this._renderShot();
    }
  }

  skip() {
    if (!this.activeScene) return;
    this.activeScene = null;
    this._posCurve = null;
    this._lookCurve = null;
    this.topBar.style.height = '0px';
    this.bottomBar.style.height = '0px';
    this.titleCard.style.display = 'none';
    this.captionBox.style.display = 'none';
    this.skipBtn.style.display = 'none';
    this._stopDramaticScore();
    const cb = this.onComplete;
    this.onComplete = null;
    cb?.();
  }

  presentChoice({ id, title, prompt, optionA, optionB, onChoose, onDismiss = null }) {
    this.activeChoice = { id, optionA, optionB, onChoose, onDismiss };
    if (document.pointerLockElement) document.exitPointerLock?.();

    const savedPick = this.choices[id] || null;
    this.choiceCard.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <div style="font-size:10px;letter-spacing:0.2em;color:#d4b26a;font-weight:600;text-transform:uppercase;">CRITICAL DECISION${savedPick ? ` · PREVIOUS: ${escapeHtml(savedPick)}` : ''}</div>
        <button id="choice-esc-btn" type="button" style="background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.14);color:rgba(238,240,244,0.8);border-radius:4px;padding:3px 8px;font-size:9px;letter-spacing:0.12em;cursor:pointer;">[ESC] DISMISS</button>
      </div>
      <div style="font-size:20px;font-weight:600;margin:6px 0 8px;">${escapeHtml(title)}</div>
      <div style="font-size:13px;line-height:1.5;color:rgba(238,240,244,0.82);margin-bottom:16px;">${escapeHtml(prompt)}</div>
      <div style="display:flex;flex-direction:column;gap:10px;">
        <button id="choice-btn-1" type="button" style="padding:12px 14px;border-radius:7px;border:1px solid rgba(104,211,145,0.55);background:rgba(104,211,145,0.14);color:#eef0f4;text-align:left;cursor:pointer;">
          <div style="font-size:11px;font-weight:700;color:#68d391;letter-spacing:0.12em;">[1] ${escapeHtml(optionA.label)}</div>
          <div style="font-size:11.5px;color:rgba(238,240,244,0.75);margin-top:3px;">${escapeHtml(optionA.desc)}</div>
        </button>
        <button id="choice-btn-2" type="button" style="padding:12px 14px;border-radius:7px;border:1px solid rgba(224,90,104,0.55);background:rgba(224,90,104,0.14);color:#eef0f4;text-align:left;cursor:pointer;">
          <div style="font-size:11px;font-weight:700;color:#e05a68;letter-spacing:0.12em;">[2] ${escapeHtml(optionB.label)}</div>
          <div style="font-size:11.5px;color:rgba(238,240,244,0.75);margin-top:3px;">${escapeHtml(optionB.desc)}</div>
        </button>
      </div>
    `;
    this.choiceOverlay.style.display = 'flex';

    this.choiceCard.querySelector('#choice-btn-1')?.addEventListener('click', () => this._selectChoice('A'));
    this.choiceCard.querySelector('#choice-btn-2')?.addEventListener('click', () => this._selectChoice('B'));
    this.choiceCard.querySelector('#choice-esc-btn')?.addEventListener('click', () => this.dismissChoice());
  }

  dismissChoice() {
    if (!this.activeChoice) return false;
    const { onDismiss, onChoose, optionA } = this.activeChoice;
    this.activeChoice = null;
    this.choiceOverlay.style.display = 'none';
    if (typeof onDismiss === 'function') {
      onDismiss();
    } else {
      onChoose?.('A', optionA);
    }
    return true;
  }

  _selectChoice(pick) {
    if (!this.activeChoice) return;
    const { id, optionA, optionB, onChoose } = this.activeChoice;
    this.choices[id] = pick;
    this._saveChoices();
    this.activeChoice = null;
    this.choiceOverlay.style.display = 'none';
    onChoose?.(pick, pick === 'A' ? optionA : optionB);
  }

  resolveEnding() {
    const c1 = this.choices.m20_datacore || 'A';
    const c2 = this.choices.m40_reckoning || 'A';
    const c3 = this.choices.m48_vault_escape || 'A';
    if (c3 === 'B') return 'ending_c';
    if (c1 === 'B' || c2 === 'B') return 'ending_b';
    return 'ending_a';
  }

  isActive() {
    return Boolean(this.activeScene || this.activeChoice);
  }

  update(dt, input) {
    if (this.activeChoice) {
      if (input?.consumePress('Digit1')) this._selectChoice('A');
      else if (input?.consumePress('Digit2')) this._selectChoice('B');
      return;
    }

    if (!this.activeScene) return;

    if (input?.consumePress('Space') || input?.consumePress('Enter')) {
      this._advanceShot();
      return;
    }

    const shot = this.activeScene.shots[this.shotIndex];
    if (!shot) return;

    this.shotTimer += dt;
    if (this.shotTimer >= shot.duration) {
      this._advanceShot();
      return;
    }

    const rawT = Math.max(0, Math.min(1, this.shotTimer / Math.max(0.1, shot.duration)));
    // Smooth ease-in-out cubic spline parameter
    const u = rawT < 0.5 ? 4 * rawT * rawT * rawT : 1 - Math.pow(-2 * rawT + 2, 3) / 2;

    if (this._posCurve && this._lookCurve) {
      this._posCurve.getPoint(u, this._tmpCurvePos);
      this._lookCurve.getPoint(u, this._tmpCurveLook);
      this.camera.position.lerp(this._tmpCurvePos, Math.min(1, dt * 6.0));
      this.camCurrentLook.lerp(this._tmpCurveLook, Math.min(1, dt * 6.5));
      this.camera.lookAt(this.camCurrentLook);
    }
  }

  dispose() {
    window.removeEventListener('keydown', this._onKeyDown);
    clearTimeout(this._scoreStopTimer);
    this._stopDramaticScore();
    this.topBar?.remove();
    this.bottomBar?.remove();
    this.titleCard?.remove();
    this.captionBox?.remove();
    this.skipBtn?.remove();
    this.choiceOverlay?.remove();
    if (this._ownsAudioCtx && this._audioCtx) {
      this._audioCtx.close().catch(() => {});
    }
    this._audioCtx = null;
  }
}
