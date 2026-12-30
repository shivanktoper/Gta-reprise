import * as THREE from 'three';

const SPEAKER_PROFILES = {
  MARCUS: { color: '#3cf2ff', badge: 'M', bg: '#153a4a', pitch: 138 },
  LUCIA: { color: '#ff4eb8', badge: 'L', bg: '#48163a', pitch: 218 },
  RAFAEL: { color: '#ffba52', badge: 'R', bg: '#452b12', pitch: 162 },
  DISPATCH: { color: '#ff5268', badge: '911', bg: '#3e121c', pitch: 310 },
};

/**
 * Rockstar-style bottom-screen cutscene dialogue & subtitle system:
 * - Portrait badge, speaker accent bar & crisp subtitles
 * - Smooth cutscene camera close-up / establishing shot framing
 * - Web Audio API procedural voice cadence blips per speaker
 */
export class DialogueSystem {
  constructor(camera) {
    this.camera = camera;
    this.queue = [];
    this.currentLine = null;
    this.lineTimer = 0;
    this.onComplete = null;

    this.camPosGoal = new THREE.Vector3();
    this.camLookGoal = new THREE.Vector3();
    this.currentLook = new THREE.Vector3();
    this.hasCamOverride = false;

    this._audioCtx = null;
    this._cadenceAccum = 0;
    this._buildUI();
  }

  _buildUI() {
    this.box = document.createElement('div');
    this.box.id = 'dialogue-box';
    Object.assign(this.box.style, {
      position: 'fixed',
      left: '50%',
      bottom: '28px',
      transform: 'translateX(-50%)',
      width: 'min(680px, calc(100vw - 36px))',
      display: 'none',
      alignItems: 'center',
      gap: '16px',
      padding: '14px 18px',
      borderRadius: '14px',
      background: 'linear-gradient(135deg, rgba(12,10,24,0.92), rgba(22,16,38,0.88))',
      border: '1.5px solid rgba(60, 242, 255, 0.42)',
      boxShadow: '0 12px 34px rgba(0,0,0,0.6), 0 0 24px rgba(255,78,184,0.2)',
      backdropFilter: 'blur(12px)',
      zIndex: '55',
      fontFamily: 'system-ui, -apple-system, sans-serif',
      cursor: 'pointer',
    });

    this.portrait = document.createElement('div');
    Object.assign(this.portrait.style, {
      width: '54px',
      height: '54px',
      borderRadius: '12px',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      fontSize: '20px',
      fontWeight: '900',
      flexShrink: '0',
      border: '2px solid #3cf2ff',
      color: '#fff',
    });

    const textWrap = document.createElement('div');
    Object.assign(textWrap.style, { flex: '1', minWidth: '0' });

    this.speakerEl = document.createElement('div');
    Object.assign(this.speakerEl.style, {
      fontSize: '12px',
      fontWeight: '800',
      letterSpacing: '1.6px',
      marginBottom: '4px',
    });

    this.subtitleEl = document.createElement('div');
    Object.assign(this.subtitleEl.style, {
      fontSize: '15px',
      lineHeight: '1.42',
      color: '#f5f2fc',
      fontWeight: '500',
    });

    this.hintEl = document.createElement('div');
    this.hintEl.textContent = '[SPACE / CLICK] Continue';
    Object.assign(this.hintEl.style, {
      fontSize: '10px',
      letterSpacing: '1px',
      color: 'rgba(210, 206, 232, 0.65)',
      marginTop: '6px',
    });

    textWrap.append(this.speakerEl, this.subtitleEl, this.hintEl);
    this.box.append(this.portrait, textWrap);
    this.box.addEventListener('click', () => this.advance());
    document.body.appendChild(this.box);
  }

  _playVoiceCadence(speakerKey) {
    try {
      if (!this._audioCtx) {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return;
        this._audioCtx = new Ctx();
      }
      if (this._audioCtx.state === 'suspended') {
        this._audioCtx.resume().catch(() => {});
      }
      const prof = SPEAKER_PROFILES[speakerKey] || SPEAKER_PROFILES.MARCUS;
      const now = this._audioCtx.currentTime;
      const osc = this._audioCtx.createOscillator();
      const gain = this._audioCtx.createGain();
      osc.type = speakerKey === 'DISPATCH' ? 'square' : 'triangle';
      osc.frequency.setValueAtTime(prof.pitch * (0.92 + Math.random() * 0.18), now);
      osc.frequency.exponentialRampToValueAtTime(prof.pitch * 0.85, now + 0.065);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.028, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0005, now + 0.075);
      osc.connect(gain);
      gain.connect(this._audioCtx.destination);
      osc.start(now);
      osc.stop(now + 0.08);
    } catch {
      // Safe no-op if audio blocked
    }
  }

  startSequence(lines, { onComplete = null } = {}) {
    if (!lines || !lines.length) {
      if (onComplete) onComplete();
      return;
    }
    this.queue = lines.slice();
    this.onComplete = onComplete;
    this.currentLook.set(0, 1.5, 0);
    this._showNext();
  }

  _showNext() {
    if (!this.queue.length) {
      this.currentLine = null;
      this.hasCamOverride = false;
      this.box.style.display = 'none';
      const cb = this.onComplete;
      this.onComplete = null;
      if (cb) cb();
      return;
    }

    this.currentLine = this.queue.shift();
    this.lineTimer = this.currentLine.duration ?? 5.5;
    this._cadenceAccum = 0;

    const sp = SPEAKER_PROFILES[this.currentLine.speaker] || SPEAKER_PROFILES.MARCUS;
    this.portrait.textContent = sp.badge;
    this.portrait.style.background = sp.bg;
    this.portrait.style.borderColor = sp.color;
    this.speakerEl.textContent = this.currentLine.speaker;
    this.speakerEl.style.color = sp.color;
    this.box.style.borderColor = `${sp.color}88`;
    this.subtitleEl.textContent = this.currentLine.text;
    this.box.style.display = 'flex';

    if (this.currentLine.cameraPos && this.currentLine.cameraLook) {
      this.camPosGoal.copy(this.currentLine.cameraPos);
      this.camLookGoal.copy(this.currentLine.cameraLook);
      if (!this.hasCamOverride) {
        this.currentLook.copy(this.camLookGoal);
      }
      this.hasCamOverride = true;
    } else {
      this.hasCamOverride = false;
    }

    this._playVoiceCadence(this.currentLine.speaker);
  }

  advance() {
    if (!this.currentLine) return;
    this._showNext();
  }

  isActive() {
    return Boolean(this.currentLine);
  }

  isCutsceneLocked() {
    return Boolean(this.currentLine && this.hasCamOverride);
  }

  update(dt, input) {
    if (!this.currentLine) return;

    if (input && (input.consumePress('Space') || input.consumePress('Enter'))) {
      this.advance();
      return;
    }

    this.lineTimer -= dt;
    this._cadenceAccum += dt;
    if (this._cadenceAccum > 0.24 && this.lineTimer > 1.2) {
      this._cadenceAccum = 0;
      if (Math.random() > 0.35) {
        this._playVoiceCadence(this.currentLine.speaker);
      }
    }

    if (this.hasCamOverride) {
      this.camera.position.lerp(this.camPosGoal, Math.min(1, dt * 4.5));
      this.currentLook.lerp(this.camLookGoal, Math.min(1, dt * 5.2));
      this.camera.lookAt(this.currentLook);
    }

    if (this.lineTimer <= 0) {
      this.advance();
    }
  }

  dispose() {
    this.box?.remove();
    if (this._audioCtx) {
      this._audioCtx.close().catch(() => {});
    }
  }
}