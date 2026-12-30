import * as THREE from 'three';
import { WORLD } from '../world/WorldLayout.js';

const LANDMARK_TIPS = [
  {
    id: 'diner',
    label: 'Vice Ocean Diner & Grill',
    x: WORLD.hotelFrontX + 2.0,
    y: WORLD.curbHeight,
    z: 44,
    line: 'Hungry? Vice Ocean Diner right on Ocean Drive has a 20-dish live grill—best Mahi tacos and Cubanos on the strip.',
  },
  {
    id: 'laundromat',
    label: 'Sunburst Laundromat',
    x: WORLD.hotelFrontX + 2.0,
    y: WORLD.curbHeight,
    z: -62,
    line: 'Got street grime on your jacket? Sunburst Laundromat up north on Ocean Drive cleans you up for $25 and earns street respect.',
  },
  {
    id: 'ammunation',
    label: 'Ammu-Nation Gun Store',
    x: -205.5,
    y: 0.16,
    z: 42,
    line: 'Looking for serious hardware or Kevlar armor? Ammu-Nation sits on the south side of Downtown Plaza with an indoor range.',
  },
  {
    id: 'bank',
    label: 'Vice City National Bank',
    x: -205.5,
    y: 0.16,
    z: 0,
    line: 'Need fast cash? Head west into Downtown Plaza—the National Bank ATMs pay out right inside the marble lobby.',
  },
  {
    id: 'safehouse',
    label: 'Starlight Safehouse Mansion',
    x: WORLD.hotelFrontX + 2.0,
    y: WORLD.curbHeight,
    z: -16,
    line: 'Lay low, watch live TV, switch outfits, or rest 6 hours at Starlight Safehouse right off center Ocean Drive.',
  },
  {
    id: 'pier2',
    label: 'Pier 2 · Vice Harbor',
    x: 105,
    y: 0.42,
    z: -195,
    line: 'Vice Harbor is straight north up the coast. Pier 2 is wide open right beside the Yacht Club.',
  },
  {
    id: 'plaza',
    label: 'Downtown Fountain Plaza',
    x: -172,
    y: 0.16,
    z: 0,
    line: 'Cut west down any side street and cross the avenue to reach the Downtown Neon Fountain Plaza.',
  },
];

const SIDE_TASK_TEMPLATES = [
  {
    type: 'Express Courier',
    kind: 'courier',
    payoutMin: 450,
    payoutMax: 700,
    targets: [
      { label: 'Vice Ocean Diner Booth', x: WORLD.hotelFrontX + 2.2, y: WORLD.curbHeight, z: 44 },
      { label: 'Sunburst Laundromat Counter', x: WORLD.hotelFrontX + 2.2, y: WORLD.curbHeight, z: -62 },
      { label: 'Yacht Club Marina Deck', x: 38, y: 0.28, z: -176 },
      { label: 'Delano Hotel Lobby', x: WORLD.hotelFrontX + 2.2, y: WORLD.curbHeight, z: -102 },
    ],
    brief: 'Run this hot courier parcel over to',
  },
  {
    type: 'VIP Escort',
    kind: 'escort',
    payoutMin: 600,
    payoutMax: 900,
    targets: [
      { label: 'Starlight Safehouse Mansion', x: WORLD.hotelFrontX + 2.2, y: WORLD.curbHeight, z: -16 },
      { label: 'Club Vice VIP Entrance', x: WORLD.hotelFrontX + 2.2, y: WORLD.curbHeight, z: 102 },
      { label: 'Pier 2 Yacht Berth', x: 94, y: 0.42, z: -195 },
      { label: 'Downtown Plaza Fountain', x: -174, y: 0.16, z: 0 },
    ],
    brief: 'Clear the route and meet our VIP contact at',
  },
  {
    type: 'Street Bounty',
    kind: 'bounty',
    payoutMin: 800,
    payoutMax: 1200,
    targets: [
      { label: 'Ammu-Nation Back Alley', x: -204.0, y: 0.16, z: 54 },
      { label: 'National Bank North Steps', x: -204.0, y: 0.16, z: -10 },
      { label: 'North Beach Boardwalk', x: 54, y: 0.1, z: -86 },
      { label: 'South Harbor Cargo Pier', x: 88, y: 0.42, z: -182 },
    ],
    brief: 'Track down and neutralize the street bounty target spotted near',
  },
];

/**
 * Sidewalk NPC interaction system:
 * - Shows whisper-quiet prompt "[H] Ask Help · [T] Street Task" within 2.8m of any sidewalk NPC
 * - [H] gives contextual Vice City GPS directions/tips covering all 5 interiors & landmarks, placing a glowing 3D beacon
 * - [T] starts repeatable instant tasks (Express Courier, VIP Escort, Street Bounty with 3D target marker) for +$450..+$1,200 Credits
 * - Respect bonus from Sunburst Laundromat boosts task payouts and dialogue reactions
 */
export class NpcInteractionSystem {
  constructor(scene, crowdManager, { onCreditsChange = null } = {}) {
    this.scene = scene;
    this.crowdManager = crowdManager;
    this.onCreditsChange = onCreditsChange;

    this.group = new THREE.Group();
    this.group.name = 'NpcInteractionBeacons';
    this.scene.add(this.group);

    this.credits = typeof window !== 'undefined' && typeof window.__viceCredits === 'number'
      ? window.__viceCredits
      : 1000;
    if (typeof window !== 'undefined' && typeof window.__viceCredits !== 'number') {
      window.__viceCredits = this.credits;
    }

    this._nearestNpc = null;
    this._playerPos = null;
    this._tipCursor = 0;
    this._taskCursor = 0;

    this._activeWaypoint = null; // { label, x, y, z, isTask, kind, taskType, reward }
    this._beaconRing = null;
    this._beaconBeam = null;
    this._bountyTargetMesh = null;

    this._promptEl = null;
    this._dialogueEl = null;
    this._trackerEl = null;
    this._creditsEl = null;
    this._dialogueTimer = 0;

    this._audioCtx = null;

    this._buildBeaconVisuals();
    this._buildHUD();

    this._onKeyDown = (e) => {
      if (e.repeat) return;
      if (e.code === 'KeyH') {
        this._handleAskHelp();
      } else if (e.code === 'KeyT') {
        this._handleStartTask();
      }
    };
    this._onCreditsExternal = (ev) => {
      if (ev?.detail && typeof ev.detail.total === 'number') {
        this.credits = ev.detail.total;
        this._refreshCreditsUI();
      }
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', this._onKeyDown);
      window.addEventListener('vice:credits-changed', this._onCreditsExternal);
    }
  }

  _buildBeaconVisuals() {
    const ringGeo = new THREE.RingGeometry(1.15, 1.5, 32);
    ringGeo.rotateX(-Math.PI / 2);
    this._beaconRingMat = new THREE.MeshBasicMaterial({
      color: '#3cf2ff',
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this._beaconRing = new THREE.Mesh(ringGeo, this._beaconRingMat);
    this._beaconRing.visible = false;

    const beamGeo = new THREE.CylinderGeometry(0.45, 0.85, 22, 16, 1, true);
    beamGeo.translate(0, 11, 0);
    this._beaconBeamMat = new THREE.MeshBasicMaterial({
      color: '#3cf2ff',
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this._beaconBeam = new THREE.Mesh(beamGeo, this._beaconBeamMat);
    this._beaconBeam.visible = false;

    // 3D Bounty outlaw silhouette marker for Street Bounty tasks
    const bountyGroup = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.9, 0.26),
      new THREE.MeshStandardMaterial({ color: '#d82b3f', roughness: 0.55 })
    );
    body.position.y = 0.95;
    const head = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 0.28, 0.28),
      new THREE.MeshStandardMaterial({ color: '#c48d68', roughness: 0.65 })
    );
    head.position.y = 1.62;
    const halo = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.25, 0),
      new THREE.MeshBasicMaterial({ color: '#ff3b4e' })
    );
    halo.position.y = 2.25;
    bountyGroup.add(body, head, halo);
    bountyGroup.visible = false;
    this._bountyTargetMesh = bountyGroup;

    this.group.add(this._beaconRing, this._beaconBeam, this._bountyTargetMesh);
  }

  _buildHUD() {
    if (typeof document === 'undefined') return;

    const prompt = document.createElement('div');
    prompt.style.cssText = [
      'position:fixed',
      'left:50%',
      'bottom:122px',
      'transform:translateX(-50%)',
      'padding:6px 14px',
      'border-radius:999px',
      'background:rgba(12,16,28,0.68)',
      'backdrop-filter:blur(6px)',
      'border:1px solid rgba(255,255,255,0.22)',
      'color:rgba(244,248,255,0.92)',
      'font:500 12px/1.2 system-ui,-apple-system,sans-serif',
      'letter-spacing:0.04em',
      'pointer-events:none',
      'opacity:0',
      'transition:opacity 0.18s ease',
      'z-index:1190',
    ].join(';');
    prompt.textContent = '[H] Ask Help · [T] Street Task';
    document.body.appendChild(prompt);
    this._promptEl = prompt;

    const dlg = document.createElement('div');
    dlg.style.cssText = [
      'position:fixed',
      'left:50%',
      'bottom:160px',
      'transform:translateX(-50%)',
      'max-width:560px',
      'padding:10px 18px',
      'border-radius:12px',
      'background:rgba(10,14,24,0.84)',
      'backdrop-filter:blur(8px)',
      'border:1px solid rgba(60,242,255,0.45)',
      'color:#f6f9ff',
      'font:500 13px/1.4 system-ui,-apple-system,sans-serif',
      'text-align:center',
      'pointer-events:none',
      'opacity:0',
      'transition:opacity 0.22s ease',
      'z-index:1192',
    ].join(';');
    document.body.appendChild(dlg);
    this._dialogueEl = dlg;

    const credits = document.createElement('div');
    credits.style.cssText = [
      'position:fixed',
      'right:22px',
      'top:22px',
      'padding:7px 14px',
      'border-radius:10px',
      'background:rgba(10,14,24,0.72)',
      'backdrop-filter:blur(8px)',
      'border:1px solid rgba(71,255,170,0.45)',
      'color:#74ffba',
      'font:700 14px/1.2 system-ui,-apple-system,sans-serif',
      'letter-spacing:0.04em',
      'pointer-events:none',
      'z-index:1191',
    ].join(';');
    document.body.appendChild(credits);
    this._creditsEl = credits;
    this._refreshCreditsUI();

    const tracker = document.createElement('div');
    tracker.style.cssText = [
      'position:fixed',
      'right:22px',
      'top:60px',
      'padding:6px 12px',
      'border-radius:9px',
      'background:rgba(10,14,24,0.72)',
      'backdrop-filter:blur(8px)',
      'border:1px solid rgba(60,242,255,0.4)',
      'color:#e6f7ff',
      'font:600 12px/1.3 system-ui,-apple-system,sans-serif',
      'pointer-events:none',
      'opacity:0',
      'transition:opacity 0.2s ease',
      'z-index:1191',
    ].join(';');
    document.body.appendChild(tracker);
    this._trackerEl = tracker;
  }

  _refreshCreditsUI() {
    if (this._creditsEl) {
      this._creditsEl.textContent = `$ ${this.credits.toLocaleString()} Credits`;
    }
  }

  _showDialogue(text, border = 'rgba(60,242,255,0.45)') {
    if (!this._dialogueEl) return;
    this._dialogueEl.textContent = text;
    this._dialogueEl.style.borderColor = border;
    this._dialogueEl.style.opacity = '1';
    this._dialogueTimer = 5.6;
  }

  _playChime(success = true) {
    if (typeof window === 'undefined') return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!this._audioCtx) {
      try {
        this._audioCtx = new AudioCtx();
      } catch {
        return;
      }
    }
    if (this._audioCtx.state === 'suspended') {
      this._audioCtx.resume().catch(() => {});
    }
    const ctx = this._audioCtx;
    if (ctx.state !== 'running') return;

    const now = ctx.currentTime;
    const freqs = success ? [587.33, 880.0, 1174.66] : [440, 587.33];
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now + idx * 0.065);
      gain.gain.setValueAtTime(0.08, now + idx * 0.065);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.065 + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.065);
      osc.stop(now + idx * 0.065 + 0.24);
    });
  }

  _setWaypoint(wp) {
    this._activeWaypoint = wp;
    if (!wp) {
      this._beaconRing.visible = false;
      this._beaconBeam.visible = false;
      this._bountyTargetMesh.visible = false;
      if (this._trackerEl) this._trackerEl.style.opacity = '0';
      return;
    }

    const col = wp.kind === 'bounty' ? '#ff3b4e' : wp.isTask ? '#ffcf48' : '#3cf2ff';
    this._beaconRingMat.color.set(col);
    this._beaconBeamMat.color.set(col);
    this._beaconRing.position.set(wp.x, wp.y + 0.08, wp.z);
    this._beaconBeam.position.set(wp.x, wp.y, wp.z);
    this._beaconRing.visible = true;
    this._beaconBeam.visible = true;

    if (wp.kind === 'bounty') {
      this._bountyTargetMesh.position.set(wp.x, wp.y, wp.z);
      this._bountyTargetMesh.visible = true;
    } else {
      this._bountyTargetMesh.visible = false;
    }

    if (this._trackerEl) {
      this._trackerEl.style.borderColor = wp.kind === 'bounty'
        ? 'rgba(255,59,78,0.75)'
        : wp.isTask
          ? 'rgba(255,207,72,0.65)'
          : 'rgba(60,242,255,0.45)';
      this._trackerEl.style.opacity = '1';
    }
  }

  _turnNpcTowardPlayer(npc) {
    if (!npc || !this._playerPos) return;
    const dx = this._playerPos.x - npc.pivot.position.x;
    const dz = this._playerPos.z - npc.pivot.position.z;
    npc.yaw = Math.atan2(dx, dz);
    npc.pivot.rotation.y = npc.yaw;
    npc.pausedTimer = 2.6;
  }

  _getCompassDirection(dx, dz) {
    const angle = (Math.atan2(dx, -dz) * 180) / Math.PI;
    const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    const idx = Math.round(((angle % 360) + 360) % 360 / 45) % 8;
    return dirs[idx];
  }

  _handleAskHelp() {
    if (!this._nearestNpc) return;
    this._turnNpcTowardPlayer(this._nearestNpc);

    let chosen = null;
    for (let attempt = 0; attempt < LANDMARK_TIPS.length; attempt++) {
      const candidate = LANDMARK_TIPS[(this._tipCursor + attempt) % LANDMARK_TIPS.length];
      if (!this._playerPos || Math.hypot(candidate.x - this._playerPos.x, candidate.z - this._playerPos.z) > 14) {
        chosen = candidate;
        this._tipCursor = (this._tipCursor + attempt + 1) % LANDMARK_TIPS.length;
        break;
      }
    }
    if (!chosen) chosen = LANDMARK_TIPS[0];

    const respect = typeof window !== 'undefined' ? window.__viceRespect || 0 : 0;
    const greeting = respect >= 15 ? 'Looking sharp, boss! ' : '';

    this._setWaypoint({
      label: chosen.label,
      x: chosen.x,
      y: chosen.y,
      z: chosen.z,
      isTask: false,
      kind: 'help',
    });
    this._showDialogue(
      `LOCAL: "${greeting}${chosen.line}" (GPS Waypoint: ${chosen.label})`,
      'rgba(60,242,255,0.65)'
    );
    this._playChime(false);
  }

  _handleStartTask() {
    if (!this._nearestNpc) return;
    this._turnNpcTowardPlayer(this._nearestNpc);

    const tmpl = SIDE_TASK_TEMPLATES[this._taskCursor % SIDE_TASK_TEMPLATES.length];
    this._taskCursor++;

    let target = tmpl.targets[0];
    if (this._playerPos) {
      let bestDist = -1;
      for (const t of tmpl.targets) {
        const d = Math.hypot(t.x - this._playerPos.x, t.z - this._playerPos.z);
        if (d > bestDist) {
          bestDist = d;
          target = t;
        }
      }
    }

    const respect = typeof window !== 'undefined' ? window.__viceRespect || 0 : 0;
    const respectBonus = Math.min(250, Math.floor(respect / 15) * 50);
    const span = tmpl.payoutMax - tmpl.payoutMin;
    const reward = Math.round((tmpl.payoutMin + Math.random() * span) / 25) * 25 + respectBonus;

    this._setWaypoint({
      label: target.label,
      x: target.x,
      y: target.y,
      z: target.z,
      isTask: true,
      kind: tmpl.kind,
      taskType: tmpl.type,
      reward,
    });

    const border = tmpl.kind === 'bounty' ? 'rgba(255,59,78,0.85)' : 'rgba(255,207,72,0.78)';
    this._showDialogue(
      `${tmpl.type.toUpperCase()}: "${tmpl.brief} ${target.label}. Pays +$${reward} Credits${respectBonus > 0 ? ` (incl. +$${respectBonus} Respect Bonus)` : ''}."`,
      border
    );
    this._playChime(false);
  }

  _awardCredits(amount, reason) {
    this.credits += amount;
    if (typeof this.onCreditsChange === 'function') {
      this.onCreditsChange(amount, this.credits);
    }
    if (typeof window !== 'undefined') {
      window.__viceCredits = this.credits;
      window.dispatchEvent(
        new CustomEvent('vice:credits-changed', {
          detail: { delta: amount, total: this.credits, reason },
        })
      );
    }
    this._refreshCreditsUI();
  }

  update(dt, elapsed, { playerPos = null, inVehicle = false } = {}) {
    this._playerPos = playerPos;
    const npcs = this.crowdManager?.npcs || [];

    let nearest = null;
    let bestDist = 2.8;

    if (playerPos && !inVehicle) {
      for (let i = 0; i < npcs.length; i++) {
        const npc = npcs[i];
        const dx = npc.pivot.position.x - playerPos.x;
        const dz = npc.pivot.position.z - playerPos.z;
        const dy = Math.abs(npc.pivot.position.y - playerPos.y);
        const d = Math.hypot(dx, dz);
        if (dy < 2.2 && d <= bestDist) {
          bestDist = d;
          nearest = npc;
        }
      }
    }

    this._nearestNpc = nearest;
    if (this._promptEl) {
      this._promptEl.style.opacity = nearest ? '1' : '0';
    }

    if (this._dialogueTimer > 0) {
      this._dialogueTimer -= dt;
      if (this._dialogueTimer <= 0 && this._dialogueEl) {
        this._dialogueEl.style.opacity = '0';
      }
    }

    if (this._activeWaypoint && playerPos) {
      const wp = this._activeWaypoint;
      const dx = wp.x - playerPos.x;
      const dz = wp.z - playerPos.z;
      const dist = Math.hypot(dx, dz);
      const compass = this._getCompassDirection(dx, dz);

      this._beaconRing.scale.setScalar(1.0 + Math.sin(elapsed * 4.0) * 0.12);
      this._beaconBeam.rotation.y = elapsed * 0.8;

      if (this._bountyTargetMesh.visible) {
        this._bountyTargetMesh.rotation.y = elapsed * 1.4;
        const halo = this._bountyTargetMesh.children[2];
        if (halo) halo.position.y = 2.25 + Math.sin(elapsed * 4.0) * 0.14;
      }

      if (this._trackerEl) {
        this._trackerEl.textContent = wp.isTask
          ? `${wp.taskType.toUpperCase()} · ${wp.label} (${Math.round(dist)}m ${compass}) · +$${wp.reward}`
          : `GPS · ${wp.label} (${Math.round(dist)}m ${compass})`;
      }

      if (dist <= 3.6) {
        if (wp.isTask) {
          this._awardCredits(wp.reward, wp.taskType);
          const msg = wp.kind === 'bounty'
            ? `BOUNTY NEUTRALIZED · +$${wp.reward} $ CREDITS`
            : `${wp.taskType.toUpperCase()} COMPLETE · +$${wp.reward} $ CREDITS`;
          this._showDialogue(msg, 'rgba(71,255,170,0.88)');
          this._playChime(true);
        } else {
          this._showDialogue(`ARRIVED AT ${wp.label.toUpperCase()}`, 'rgba(60,242,255,0.75)');
        }
        this._setWaypoint(null);
      }
    }
  }

  dispose() {
    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', this._onKeyDown);
      window.removeEventListener('vice:credits-changed', this._onCreditsExternal);
    }
    if (this._audioCtx && this._audioCtx.state !== 'closed') {
      this._audioCtx.close().catch(() => {});
    }
    this._promptEl?.remove();
    this._dialogueEl?.remove();
    this._creditsEl?.remove();
    this._trackerEl?.remove();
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
