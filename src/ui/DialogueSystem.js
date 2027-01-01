
import * as THREE from 'three';

const SPEAKER_PROFILES = {
  MARCUS: { color: '#d4b26a', badge: 'M', bg: 'rgba(212, 178, 106, 0.14)', pitch: 138 },
  LUCIA: { color: '#e288b4', badge: 'L', bg: 'rgba(226, 136, 180, 0.14)', pitch: 218 },
  RAFAEL: { color: '#d4b26a', badge: 'R', bg: 'rgba(212, 178, 106, 0.14)', pitch: 162 },
  ELENA: { color: '#5ad1e8', badge: 'E', bg: 'rgba(90, 209, 232, 0.14)', pitch: 232 },
  DEX: { color: '#86d98a', badge: 'D', bg: 'rgba(134, 217, 138, 0.14)', pitch: 148 },
  DISPATCH: { color: '#d96c75', badge: '911', bg: 'rgba(217, 108, 117, 0.14)', pitch: 310 },
  VCPD_AIR: { color: '#6ea8fe', badge: 'AIR', bg: 'rgba(110, 168, 254, 0.14)', pitch: 280 },
};

/**
 * Minimalist bottom-screen cutscene dialogue & phone subtitle system:
 * - Queues overlapping sequences so no `onComplete` callback is ever dropped
 * - Suppresses jump input while advancing subtitles with [SPACE] / [ENTER]
 * - Smooth cutscene camera close-up framing & subtle Web Audio cadence blips
 */
export class DialogueSystem {
  constructor(camera) {
    this.camera = camera;
    this.queue = [];
    this._sequenceQueue = [];
    this.currentLine = null;
    this.lineElapsed = 0;
    this.autoAdvanceMs = 0;
    this.onComplete = null;
    this._suppressJumpFrames = 0;

    this.camPosGoal = new THREE.Vector3();
    this.camLookGoal = new THREE.Vector3();
    this.currentLook = new THREE.Vector3();
    this.hasCamOverride = false;

    this._audioCtx = null;
    this._cadenceAccum = 0;
    this._buildUI();
  }

  _buildUI() {
    const anchor = document.getElementById('dialogue-hud-anchor');

    this.box = document.createElement('div');
    this.box.id = 'dialogue-box';
    Object.assign(this.box.style, {
      position: anchor ? 'relative' : 'fixed',
      left: anchor ? 'auto' : '50%',
      bottom: anchor ? '0' : '64px',
      transform: anchor ? 'none' : 'translateX(-50%)',
      width: anchor ? '100%' : 'min(580px, calc(100vw - 400px))',
      minWidth: 'min(300px, 88vw)',
      display: 'none',
      alignItems: 'center',
      gap: '14px',
      padding: '13px 16px',
      borderRadius: '6px',
      background: 'rgba(10, 12, 16, 0.82)',
      border: '1px solid rgba(255, 255, 255, 0.08)',
      boxShadow: '0 12px 32px rgba(0, 0, 0, 0.45)',
      backdropFilter: 'blur(12px)',
      WebkitBackdropFilter: 'blur(12px)',
      zIndex: '65',
      fontFamily: '"Inter", "Segoe UI", system-ui, -apple-system, sans-serif',
      pointerEvents: 'auto',
      cursor: 'pointer',
    });

    this.portrait = document.createElement('div');
    Object.assign(this.portrait.style, {
      width: '44px',
      height: '44px',
      borderRadius: '6px',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      fontSize: '13px',
      fontWeight: '600',
      letterSpacing: '0.12em',
      flexShrink: '0',
      border: '1px solid rgba(212, 178, 106, 0.4)',
      color: '#eef0f4',
    });

    const textWrap = document.createElement('div');
    Object.assign(textWrap.style, { flex: '1', minWidth: '0' });

    this.speakerEl = document.createElement('div');
    Object.assign(this.speakerEl.style, {
      fontSize: '10px',
      fontWeight: '600',
      letterSpacing: '0.16em',
      textTransform: 'uppercase',
      marginBottom: '4px',
    });

    this.subtitleEl = document.createElement('div');
    Object.assign(this.subtitleEl.style, {
      fontSize: '13px',
      lineHeight: '1.45',
      color: '#eef0f4',
      fontWeight: '400',
      letterSpacing: '0.02em',
    });

    this.hintEl = document.createElement('div');
    this.hintEl.textContent = 'SPACE · CONTINUE';
    Object.assign(this.hintEl.style, {
      fontSize: '9px',
      letterSpacing: '0.14em',
      textTransform: 'uppercase',
      color: 'rgba(212, 178, 106, 0.78)',
      marginTop: '6px',
    });

    textWrap.append(this.speakerEl, this.subtitleEl, this.hintEl);
    this.box.append(this.portrait, textWrap);
    this.box.addEventListener('click', () => this.advance());

    if (anchor) {
      anchor.appendChild(this.box);
    } else {
      document.body.appendChild(this.box);
    }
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
      osc.type = speakerKey === 'DISPATCH' || speakerKey === 'VCPD_AIR' ? 'square' : 'triangle';
      osc.frequency.setValueAtTime(prof.pitch * (0.92 + Math.random() * 0.18), now);
      osc.frequency.exponentialRampToValueAtTime(prof.pitch * 0.85, now + 0.065);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.022, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0005, now + 0.075);
      osc.connect(gain);
      gain.connect(this._audioCtx.destination);
      osc.start(now);
      osc.stop(now + 0.08);
    } catch {
      // Safe no-op if audio blocked
    }
  }

  startSequence(lines, { onComplete = null, autoAdvanceMs = 0, interrupt = false } = {}) {
    if (!lines || !lines.length) {
      if (onComplete) onComplete();
      return;
    }

    if (this.currentLine && !interrupt) {
      this._sequenceQueue.push({
        lines: lines.slice(),
        onComplete,
        autoAdvanceMs: autoAdvanceMs || 0,
      });
      return;
    }

    if (this.currentLine && interrupt) {
      const prevCb = this.onComplete;
      this.onComplete = null;
      if (prevCb) prevCb();
      while (this._sequenceQueue.length > 0) {
        const queued = this._sequenceQueue.shift();
        if (queued?.onComplete) queued.onComplete();
      }
    }

    this.queue = lines.slice();
    this.onComplete = onComplete;
    this.autoAdvanceMs = autoAdvanceMs || 0;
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

      if (this._sequenceQueue.length > 0) {
        const nextSeq = this._sequenceQueue.shift();
        this.startSequence(nextSeq.lines, {
          onComplete: nextSeq.onComplete,
          autoAdvanceMs: nextSeq.autoAdvanceMs,
        });
      }
      return;
    }

    this.currentLine = this.queue.shift();
    this.lineElapsed = 0;
    this._cadenceAccum = 0;

    const sp = SPEAKER_PROFILES[this.currentLine.speaker] || SPEAKER_PROFILES.MARCUS;
    this.portrait.textContent = sp.badge;
    this.portrait.style.background = sp.bg;
    this.portrait.style.borderColor = `${sp.color}66`;
    this.speakerEl.textContent = this.currentLine.speaker;
    this.speakerEl.style.color = sp.color;
    this.subtitleEl.textContent = this.currentLine.text;
    this.hintEl.textContent = this.autoAdvanceMs > 0 ? 'LIVE COMMS · SPACE TO SKIP' : 'SPACE · CONTINUE';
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
    this._suppressJumpFrames = 3;
    this._showNext();
  }

  isActive() {
    return Boolean(this.currentLine);
  }

  shouldSuppressJump() {
    return Boolean(this.currentLine) || this._suppressJumpFrames > 0;
  }

  isCutsceneLocked() {
    return Boolean(this.currentLine && this.hasCamOverride);
  }

  update(dt, input) {
    if (this._suppressJumpFrames > 0) {
      this._suppressJumpFrames -= 1;
    }

    if (!this.currentLine) return;

    if (input && (input.consumePress('Space') || input.consumePress('Enter'))) {
      input.suppressKey?.('Space', 180);
      this.advance();
      return;
    }

    this.lineElapsed += dt;
    this._cadenceAccum += dt;
    if (this._cadenceAccum > 0.24 && this.lineElapsed < 2.4) {
      this._cadenceAccum = 0;
      if (Math.random() > 0.4) {
        this._playVoiceCadence(this.currentLine.speaker);
      }
    }

    if (this.autoAdvanceMs > 0 && this.lineElapsed * 1000 >= this.autoAdvanceMs) {
      this.advance();
      return;
    }

    if (this.hasCamOverride) {
      this.camera.position.lerp(this.camPosGoal, Math.min(1, dt * 4.5));
      this.currentLook.lerp(this.camLookGoal, Math.min(1, dt * 5.2));
      this.camera.lookAt(this.currentLook);
    }
  }

  dispose() {
    this._sequenceQueue.length = 0;
    this.onComplete = null;
    this.box?.remove();
    if (this._audioCtx) {
      this._audioCtx.close().catch(() => {});
    }
  }
}
