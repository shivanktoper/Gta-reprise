import * as THREE from 'three';
import { MISSIONS_50, STORY_ACTS } from '../data/Missions50.js';

const MEDALS_STORAGE_KEY = 'ocean_drive_mission_medals_v1';
const MEDAL_RANK = { BRONZE: 1, SILVER: 2, GOLD: 3 };

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * 50-Mission "Neon Tide" Story Campaign Manager:
 * - 5 Acts x 10 Missions across all 5 regions
 * - Bronze / Silver / Gold Replay Medals persisted per mission
 * - Live waypoint distance (m) in HUD objective bar
 * - Fails active mission immediately on player death
 * - Integrates Spline CinematicCutsceneSystem & branching choice consequences
 */
export class MissionManager {
  constructor(scene, options = {}) {
    this.scene = scene;
    this.player = options.player || null;
    this.vehicle = options.vehicle || null;
    this.dialogue = options.dialogue || null;
    this.cutscene = options.cutscene || null;
    this.wanted = options.wanted || null;
    this.districts = options.districts || null;
    this.combat = options.combat || null;
    this.onCreditsAwarded = options.onCreditsAwarded || null;
    this.onWeaponUnlocked = options.onWeaponUnlocked || null;

    this.completed = new Set();
    this.medals = this._loadMedals();
    this.moralChoices = this.cutscene?.exportChoices?.() || {};
    for (const idStr of Object.keys(this.medals)) {
      const idNum = Number(idStr);
      if (Number.isFinite(idNum) && idNum > 0) this.completed.add(idNum);
    }

    this.activeMission = null;
    this.failedMissionId = null;
    this.menuOpen = false;
    this.selectedAct = 1;
    this.beaconPulse = 0;
    this._lastObjectiveKey = '';
    this._pendingTransition = false;

    this.targetGroup = new THREE.Group();
    this.scene.add(this.targetGroup);
    this.combatTargets = [];
    this.hijackTarget = null;
    this._hijackStolen = false;

    this._createBeacon();
    this._buildUI();

    this.startMission(1, { silentIntro: false });
  }

  _loadMedals() {
    try {
      const raw = localStorage.getItem(MEDALS_STORAGE_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  _saveMedals() {
    try {
      localStorage.setItem(MEDALS_STORAGE_KEY, JSON.stringify(this.medals));
    } catch {
      // Safe fallback
    }
  }

  getMedal(id) {
    return this.medals[String(id)] || null;
  }

  exportProgress() {
    return {
      completed: Array.from(this.completed),
      medals: { ...this.medals },
      moralChoices: this.cutscene?.exportChoices?.() || { ...this.moralChoices },
      activeMissionId: this.activeMission?.id || null,
    };
  }

  importProgress(data) {
    if (!data || typeof data !== 'object') return;
    if (Array.isArray(data.completed)) {
      this.completed = new Set(data.completed.map(Number).filter(Boolean));
    }
    if (data.medals && typeof data.medals === 'object') {
      this.medals = { ...data.medals };
      this._saveMedals();
    }
    if (data.moralChoices && typeof data.moralChoices === 'object') {
      this.moralChoices = { ...data.moralChoices };
      this.cutscene?.importChoices?.(this.moralChoices);
    }
    if (data.activeMissionId) {
      this.startMission(data.activeMissionId, { silentIntro: true, silent: true });
    }
    this._refreshUI();
  }

  _resolveWorldPos(x, z) {
    const b = this.districts?.bounds;
    let cx = x;
    let cz = z;
    if (b) {
      const margin = 12;
      const minX = Math.min(b.minX ?? -1180, -1180) + margin;
      const maxX = Math.max(b.maxX ?? 1180, 1180) - margin;
      const minZ = Math.min(b.minZ ?? -1180, -1180) + margin;
      const maxZ = Math.max(b.maxZ ?? 1180, 1180) - margin;
      cx = Math.max(minX, Math.min(maxX, x));
      cz = Math.max(minZ, Math.min(maxZ, z));
    }
    const gy = this.districts?.sampleGroundHeight?.(cx, cz) ?? 0;
    return new THREE.Vector3(cx, Math.max(0.15, gy + 0.16), cz);
  }

  _createBeacon() {
    this.beacon = new THREE.Group();
    this.beacon.visible = false;

    const ringGeo = new THREE.RingGeometry(1.75, 2.55, 32);
    ringGeo.rotateX(-Math.PI / 2);
    this.ringMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#d4b26a').multiplyScalar(1.14),
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.ringMesh = new THREE.Mesh(ringGeo, this.ringMat);
    this.ringMesh.position.y = 0.08;

    this.coreMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#3cf2ff').multiplyScalar(1.15),
      transparent: true,
      opacity: 0.95,
    });
    this.coreMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.55, 0), this.coreMat);
    this.coreMesh.position.y = 1.08;

    this.haloMesh = new THREE.Mesh(
      new THREE.TorusGeometry(0.95, 0.07, 8, 28),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color('#d4b26a').multiplyScalar(1.14),
        transparent: true,
        opacity: 0.85,
      })
    );
    this.haloMesh.position.y = 1.08;

    const beamGeo = new THREE.CylinderGeometry(1.0, 1.5, 26, 20, 1, true);
    this.beamMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#3cf2ff').multiplyScalar(1.02),
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.beamMesh = new THREE.Mesh(beamGeo, this.beamMat);
    this.beamMesh.position.y = 13;

    this.beaconLight = new THREE.PointLight('#3cf2ff', 10, 20, 1.5);
    this.beaconLight.position.y = 1.8;

    this.beacon.add(this.ringMesh, this.coreMesh, this.haloMesh, this.beamMesh, this.beaconLight);
    this.scene.add(this.beacon);
  }

  _buildUI() {
    const dockedBar = document.getElementById('mission-objective-bar');
    if (dockedBar) {
      this.dockedBar = true;
      this.objBar = dockedBar;
      this.objTag = document.getElementById('mission-objective-tag');
      this.objText = document.getElementById('mission-objective-text');
      dockedBar.classList.remove('hidden');
    } else {
      this.dockedBar = false;
      this.objBar = document.createElement('div');
      this.objBar.id = 'mission-objective-bar';
      Object.assign(this.objBar.style, {
        position: 'fixed',
        top: '18px',
        left: '50%',
        transform: 'translateX(-50%)',
        padding: '7px 15px',
        borderRadius: '6px',
        background: 'rgba(10, 12, 16, 0.55)',
        border: '1px solid rgba(255, 255, 255, 0.08)',
        backdropFilter: 'blur(12px)',
        color: '#eef0f4',
        fontFamily: '"Inter", "Segoe UI", system-ui, -apple-system, sans-serif',
        fontSize: '10.5px',
        letterSpacing: '0.1em',
        textTransform: 'uppercase',
        zIndex: '36',
        pointerEvents: 'none',
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        maxWidth: 'min(560px, 46vw)',
      });
      document.body.appendChild(this.objBar);
    }

    this.banner = document.createElement('div');
    Object.assign(this.banner.style, {
      position: 'fixed',
      top: '22%',
      left: '50%',
      transform: 'translate(-50%, -50%)',
      padding: '18px 32px',
      borderRadius: '6px',
      background: 'rgba(10, 12, 16, 0.88)',
      border: '1px solid rgba(255, 255, 255, 0.14)',
      color: '#eef0f4',
      fontFamily: '"Inter", "Segoe UI", system-ui, -apple-system, sans-serif',
      textAlign: 'center',
      zIndex: '66',
      display: 'none',
      pointerEvents: 'auto',
      backdropFilter: 'blur(14px)',
      WebkitBackdropFilter: 'blur(14px)',
      boxShadow: '0 16px 44px rgba(0, 0, 0, 0.55)',
    });
    document.body.appendChild(this.banner);

    this.menu = document.createElement('div');
    this.menu.id = 'mission-menu-overlay';
    this.menu.dataset.missionModal = 'true';
    Object.assign(this.menu.style, {
      position: 'fixed',
      inset: '0',
      display: 'none',
      alignItems: 'center',
      justifyContent: 'center',
      background: 'rgba(8, 10, 14, 0.76)',
      backdropFilter: 'blur(12px)',
      WebkitBackdropFilter: 'blur(12px)',
      zIndex: '80',
      fontFamily: '"Inter", "Segoe UI", system-ui, -apple-system, sans-serif',
    });

    const card = document.createElement('div');
    Object.assign(card.style, {
      width: 'min(680px, calc(100vw - 32px))',
      maxHeight: '82vh',
      display: 'flex',
      flexDirection: 'column',
      padding: '22px',
      borderRadius: '8px',
      background: 'rgba(10, 12, 16, 0.94)',
      border: '1px solid rgba(255, 255, 255, 0.1)',
      boxShadow: '0 18px 50px rgba(0,0,0,0.75)',
      color: '#eef0f4',
    });

    const header = document.createElement('div');
    header.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
        <div>
          <div style="font-size:10px;letter-spacing:0.18em;color:#d4b26a;font-weight:600;">NEON TIDE · 50-MISSION STORY CAMPAIGN</div>
          <div style="font-size:18px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;margin-top:3px;">Vice City Operations (<span id="mission-done-count">0</span>/50)</div>
        </div>
        <button id="close-mission-menu" type="button" style="background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.1);color:#eef0f4;padding:6px 12px;border-radius:4px;cursor:pointer;font-size:10px;letter-spacing:0.14em;text-transform:uppercase;">[M / ESC] Close</button>
      </div>
    `;
    card.appendChild(header);

    this.actTabsEl = document.createElement('div');
    Object.assign(this.actTabsEl.style, {
      display: 'flex',
      gap: '6px',
      marginBottom: '12px',
      flexWrap: 'wrap',
    });
    card.appendChild(this.actTabsEl);

    this.menuList = document.createElement('div');
    Object.assign(this.menuList.style, {
      display: 'flex',
      flexDirection: 'column',
      gap: '8px',
      overflowY: 'auto',
      paddingRight: '4px',
    });
    card.appendChild(this.menuList);
    this.menu.appendChild(card);
    document.body.appendChild(this.menu);

    card.querySelector('#close-mission-menu').addEventListener('click', () => this.setMenuOpen(false));
    this._refreshUI();
  }

  toggleMenu() {
    this.setMenuOpen(!this.menuOpen);
    return this.menuOpen;
  }

  setMenuOpen(open) {
    this.menuOpen = Boolean(open);
    this.menu.style.display = this.menuOpen ? 'flex' : 'none';
    if (typeof window !== 'undefined') {
      window.__viceMenuLocked = this.menuOpen;
    }
    if (this.menuOpen) {
      if (document.pointerLockElement) document.exitPointerLock?.();
      if (this.activeMission) this.selectedAct = this.activeMission.act;
      this._renderMenuList();
    }
  }

  _renderMenuList() {
    const doneEl = this.menu.querySelector('#mission-done-count');
    if (doneEl) doneEl.textContent = String(this.completed.size);

    this.actTabsEl.innerHTML = '';
    for (const act of STORY_ACTS) {
      const active = this.selectedAct === act.act;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = `ACT ${act.act} · ${act.region.split('&')[0].trim()}`;
      Object.assign(btn.style, {
        padding: '6px 10px',
        borderRadius: '4px',
        border: `1px solid ${active ? 'rgba(212,178,106,0.65)' : 'rgba(255,255,255,0.1)'}`,
        background: active ? 'rgba(212,178,106,0.2)' : 'rgba(255,255,255,0.04)',
        color: active ? '#d4b26a' : 'rgba(238,240,244,0.72)',
        fontSize: '10px',
        fontWeight: '600',
        letterSpacing: '0.1em',
        cursor: 'pointer',
      });
      btn.addEventListener('click', () => {
        this.selectedAct = act.act;
        this._renderMenuList();
      });
      this.actTabsEl.appendChild(btn);
    }

    this.menuList.innerHTML = '';
    const actMeta = STORY_ACTS.find((a) => a.act === this.selectedAct);
    if (actMeta) {
      const desc = document.createElement('div');
      desc.style.cssText = 'font-size:11px;color:rgba(238,240,244,0.66);margin-bottom:4px;';
      desc.textContent = `${actMeta.title} — ${actMeta.summary}`;
      this.menuList.appendChild(desc);
    }

    const list = MISSIONS_50.filter((m) => m.act === this.selectedAct);
    for (const m of list) {
      const isDone = this.completed.has(m.id);
      const medal = this.getMedal(m.id);
      const medalTag = medal
        ? ` · ${medal === 'GOLD' ? '🥇 GOLD' : medal === 'SILVER' ? '🥈 SILVER' : '🥉 BRONZE'}`
        : isDone ? ' · COMPLETED' : '';
      const isActive = this.activeMission?.id === m.id;
      const row = document.createElement('div');
      Object.assign(row.style, {
        padding: '11px 13px',
        borderRadius: '6px',
        background: isActive ? 'rgba(212, 178, 106, 0.1)' : 'rgba(255,255,255,0.03)',
        border: `1px solid ${isActive ? 'rgba(212, 178, 106, 0.48)' : 'rgba(255,255,255,0.08)'}`,
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: '12px',
      });
      row.innerHTML = `
        <div>
          <div style="font-size:12.5px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:${isActive ? '#d4b26a' : '#eef0f4'};">${escapeHtml(m.code)} · ${escapeHtml(m.title)}</div>
          <div style="font-size:10px;letter-spacing:0.12em;color:rgba(238,240,244,0.55);margin-top:2px;">
            ${escapeHtml(m.region)} · ${escapeHtml(m.type.toUpperCase())} · +$${m.reward.toLocaleString('en-US')}${m.weaponUnlock ? ` · UNLOCKS ${escapeHtml(m.weaponUnlock.toUpperCase())}` : ''}${medalTag}
          </div>
          <div style="font-size:11.5px;color:rgba(238,240,244,0.78);margin-top:4px;">${escapeHtml(m.summary)}</div>
        </div>
        <button type="button" style="flex-shrink:0;padding:8px 13px;border-radius:4px;border:1px solid rgba(212,178,106,0.45);font-weight:600;font-size:10px;letter-spacing:0.14em;text-transform:uppercase;cursor:pointer;background:${isActive ? 'rgba(212,178,106,0.22)' : 'rgba(255,255,255,0.06)'};color:#eef0f4;">
          ${isActive ? 'RESTART' : isDone ? 'REPLAY' : 'START'}
        </button>
      `;
      row.querySelector('button').addEventListener('click', () => {
        this.startMission(m.id);
        this.setMenuOpen(false);
      });
      this.menuList.appendChild(row);
    }
  }

  _clearDynamicEntities() {
    while (this.targetGroup.children.length > 0) {
      this.targetGroup.remove(this.targetGroup.children[0]);
    }
    this.combatTargets = [];
    this.hijackTarget = null;
    this._hijackStolen = false;
  }

  _spawnCombatTargets(step) {
    this._clearDynamicEntities();
    const count = step.count || 4;
    const center = this._resolveWorldPos(step.x ?? 0, step.z ?? 0);

    const bodyGeo = new THREE.CapsuleGeometry(0.36, 0.95, 4, 8);
    const bodyMat = new THREE.MeshStandardMaterial({ color: '#d94858', emissive: '#5a121b', roughness: 0.45 });
    const markerGeo = new THREE.OctahedronGeometry(0.26, 0);
    const markerMat = new THREE.MeshBasicMaterial({ color: '#ff5268' });

    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2;
      const dist = 3.2 + (i % 3) * 1.8;
      const tx = center.x + Math.cos(angle) * dist;
      const tz = center.z + Math.sin(angle) * dist;
      const p = this._resolveWorldPos(tx, tz);

      const g = new THREE.Group();
      g.position.set(p.x, p.y - 0.16, p.z);

      const body = new THREE.Mesh(bodyGeo, bodyMat);
      body.position.y = 0.85;
      const marker = new THREE.Mesh(markerGeo, markerMat);
      marker.position.y = 2.15;

      g.add(body, marker);
      this.targetGroup.add(g);

      this.combatTargets.push({
        group: g,
        marker,
        hp: 100,
        alive: true,
        baseX: p.x,
        baseZ: p.z,
        phase: i * 1.1,
      });
    }
  }

  _spawnHijackTarget(step) {
    this._clearDynamicEntities();
    const p = this._resolveWorldPos(step.x ?? 0, step.z ?? 0);

    const g = new THREE.Group();
    g.position.set(p.x, p.y - 0.16, p.z);

    const chassis = new THREE.Mesh(
      new THREE.BoxGeometry(1.95, 0.72, 4.35),
      new THREE.MeshStandardMaterial({ color: '#d4b26a', metalness: 0.65, roughness: 0.25 })
    );
    chassis.position.y = 0.62;
    const cabin = new THREE.Mesh(
      new THREE.BoxGeometry(1.65, 0.56, 2.0),
      new THREE.MeshStandardMaterial({ color: '#141822', metalness: 0.8, roughness: 0.15 })
    );
    cabin.position.set(0, 1.15, -0.15);
    g.add(chassis, cabin);

    this.targetGroup.add(g);
    this.hijackTarget = g;
    this._hijackStolen = false;
  }

  _showBanner(title, subtitle, accent = '#d4b26a', { persistent = false, showRetry = false } = {}) {
    this.banner.style.borderColor = `${accent}88`;
    this.banner.innerHTML = `
      <div style="font-size:10px;letter-spacing:0.2em;color:${escapeHtml(accent)};font-weight:600;text-transform:uppercase;">NEON TIDE CAMPAIGN</div>
      <div style="font-size:22px;font-weight:600;letter-spacing:0.14em;text-transform:uppercase;margin:6px 0;">${escapeHtml(title)}</div>
      <div style="font-size:12px;letter-spacing:0.04em;color:rgba(238,240,244,0.78);">${escapeHtml(subtitle)}</div>
      ${showRetry ? '<button id="retry-mission-btn" type="button" style="margin-top:12px;padding:7px 16px;border-radius:4px;border:1px solid rgba(212,178,106,0.5);background:rgba(212,178,106,0.16);color:#eef0f4;font-size:10px;letter-spacing:0.16em;text-transform:uppercase;cursor:pointer;">[BACKSPACE / F5] Retry Mission</button>' : ''}
    `;
    this.banner.style.display = 'block';
    clearTimeout(this._bannerTimeout);

    if (showRetry) {
      this.banner.querySelector('#retry-mission-btn')?.addEventListener('click', () => this.retryFailed());
    }

    if (!persistent) {
      this._bannerTimeout = setTimeout(() => {
        this.banner.style.display = 'none';
      }, 3600);
    }
  }

  retryFailed() {
    if (!this.failedMissionId) return false;
    const id = this.failedMissionId;
    this.failedMissionId = null;
    this.banner.style.display = 'none';
    if (this.combat && this.combat.health <= 0) {
      this.combat.health = 100;
    }
    this.startMission(id, { silentIntro: false });
    return true;
  }

  getNextUnfinishedMissionId() {
    for (const m of MISSIONS_50) {
      if (!this.completed.has(m.id)) return m.id;
    }
    return 1;
  }

  startMission(id, { silentIntro = false, silent = false } = {}) {
    const isSilent = Boolean(silentIntro || silent);
    const def = MISSIONS_50.find((m) => m.id === id) || MISSIONS_50[0];
    this.failedMissionId = null;
    this._pendingTransition = false;
    clearTimeout(this._bannerTimeout);
    this.banner.style.display = 'none';
    this._clearDynamicEntities();

    const conseq = this.cutscene?.getConsequences?.() || { wantedHeatMult: 1 };
    const startStars = def.wantedLevel
      ? Math.max(1, Math.min(5, Math.round(def.wantedLevel * (conseq.wantedHeatMult || 1))))
      : 0;
    if (this.wanted) {
      this.wanted.setWantedLevel(startStars);
    }

    this.activeMission = {
      id: def.id,
      act: def.act,
      code: def.code,
      title: def.title,
      type: def.type,
      region: def.region,
      reward: def.reward,
      weaponUnlock: def.weaponUnlock || null,
      objectives: def.objectives,
      outroDialogue: def.outroDialogue || [],
      moralChoice: def.moralChoice || null,
      cutscene: def.cutscene || null,
      isEndingFinale: Boolean(def.isEndingFinale),
      medalThresholds: def.medalThresholds || { gold: 60, silver: 90, bronze: 140 },
      stepIndex: 0,
      timer: def.timeLimit ?? null,
      missionElapsed: 0,
      startHealth: this.combat?.health ?? 100,
      waypoint: null,
      radius: 6.5,
      tag: def.code,
      label: '',
    };

    this._activateCurrentStep();

    if (!isSilent && def.introDialogue?.length && this.dialogue) {
      this.dialogue.startSequence(def.introDialogue, { autoAdvanceMs: 4200 });
    }
  }

  _activateCurrentStep() {
    const m = this.activeMission;
    if (!m) return;
    const step = m.objectives[m.stepIndex];
    if (!step) {
      this._finishMissionFlow(m.id);
      return;
    }

    this._clearDynamicEntities();
    m.label = step.label;
    m.radius = step.radius || 7.0;

    if (step.x !== undefined && step.z !== undefined) {
      m.waypoint = this._resolveWorldPos(step.x, step.z);
    } else {
      m.waypoint = null;
    }

    if (step.type === 'combat') {
      this._spawnCombatTargets(step);
    } else if (step.type === 'hijack') {
      this._spawnHijackTarget(step);
    }

    this._syncBeacon();
    this._refreshUI();
  }

  _advanceStep() {
    const m = this.activeMission;
    if (!m || this._pendingTransition) return;
    m.stepIndex += 1;
    if (m.stepIndex >= m.objectives.length) {
      this._finishMissionFlow(m.id);
    } else {
      this._activateCurrentStep();
    }
  }

  _finishMissionFlow(id) {
    const m = this.activeMission;
    if (!m || this._pendingTransition) return;
    this._pendingTransition = true;

    const finalize = () => {
      if (m.cutscene && this.cutscene) {
        const anchor = this.player?.getActive?.()?.pivot?.position || null;
        this.cutscene.playCutscene(m.cutscene, {
          anchorPos: anchor,
          onComplete: () => {
            if (m.isEndingFinale) {
              const endingId = this.cutscene.resolveEnding();
              this.cutscene.playCutscene(endingId, {
                anchorPos: anchor,
                onComplete: () => this._completeMission(id),
              });
            } else {
              this._completeMission(id);
            }
          },
        });
      } else {
        this._completeMission(id);
      }
    };

    if (m.moralChoice && this.cutscene) {
      this.cutscene.presentChoice({
        ...m.moralChoice,
        onChoose: (pick, opt) => {
          this.moralChoices[m.moralChoice.id] = pick;
          if (opt?.bonusCredits) {
            this.onCreditsAwarded?.(opt.bonusCredits, id);
          }
          if (pick === 'A' && typeof window !== 'undefined') {
            window.__viceRespect = (window.__viceRespect || 0) + 15;
            window.dispatchEvent(new CustomEvent('vice:respect-changed', { detail: { delta: 15, total: window.__viceRespect } }));
          }
          finalize();
        },
        onDismiss: () => finalize(),
      });
    } else {
      finalize();
    }
  }

  onCharacterSwitch(nextChar) {
    const m = this.activeMission;
    if (!m || this._pendingTransition) return;
    const step = m.objectives[m.stepIndex];
    if (step?.type === 'switch') {
      if (step.targetChar === 'any' || nextChar?.key === step.targetChar) {
        this._advanceStep();
      }
    }
  }

  onPhoneCall(contactId) {
    const m = this.activeMission;
    if (!m || this._pendingTransition) return;
    const step = m.objectives[m.stepIndex];
    if (step?.type === 'phone') {
      if (!step.contactId || step.contactId === contactId) {
        this._advanceStep();
      }
    }
  }

  registerPlayerAttack(attackerPos, range = 6.5, damage = 55) {
    if (!this.combatTargets.length || !attackerPos) return 0;
    let hits = 0;
    for (const t of this.combatTargets) {
      if (!t.alive) continue;
      const d = Math.hypot(t.group.position.x - attackerPos.x, t.group.position.z - attackerPos.z);
      if (d <= range) {
        t.hp -= damage;
        hits++;
        if (t.hp <= 0) {
          t.alive = false;
          t.group.visible = false;
        }
      }
    }
    return hits;
  }

  damageTargetAtRay(origin, dir, maxDist, damage) {
    let best = null;
    let bestDist = maxDist;
    for (const t of this.combatTargets) {
      if (!t.alive) continue;
      const center = new THREE.Vector3(t.group.position.x, t.group.position.y + 1.0, t.group.position.z);
      const toT = center.clone().sub(origin);
      const proj = toT.dot(dir);
      if (proj < 0.5 || proj > bestDist) continue;
      const closest = origin.clone().addScaledVector(dir, proj);
      if (closest.distanceToSquared(center) < 0.65 * 0.65) {
        best = { target: t, dist: proj, point: closest };
        bestDist = proj;
      }
    }
    if (best) {
      best.target.hp -= damage;
      if (best.target.hp <= 0) {
        best.target.alive = false;
        best.target.group.visible = false;
      }
      return best;
    }
    return null;
  }

  _evaluateMedal(m) {
    const elapsed = m?.missionElapsed ?? 999;
    const th = m?.medalThresholds || { gold: 60, silver: 90, bronze: 140 };
    if (elapsed <= th.gold) return 'GOLD';
    if (elapsed <= th.silver) return 'SILVER';
    return 'BRONZE';
  }

  _completeMission(id) {
    const m = this.activeMission;
    const firstClear = !this.completed.has(id);
    this.completed.add(id);

    const earnedMedal = this._evaluateMedal(m);
    const prevMedal = this.medals[String(id)];
    if (!prevMedal || MEDAL_RANK[earnedMedal] > (MEDAL_RANK[prevMedal] || 0)) {
      this.medals[String(id)] = earnedMedal;
      this._saveMedals();
    }

    const def = MISSIONS_50.find((x) => x.id === id);
    const baseReward = def?.reward || m?.reward || 500;
    const medalBonus = earnedMedal === 'GOLD' ? 250 : earnedMedal === 'SILVER' ? 100 : 0;
    const payout = (firstClear ? baseReward : Math.round(baseReward * 0.45)) + medalBonus;
    this.onCreditsAwarded?.(payout, id);

    if (def?.weaponUnlock) {
      this.onWeaponUnlocked?.(def.weaponUnlock);
    }

    if (this.wanted && this.wanted.stars > 0 && def?.type !== 'escape') {
      this.wanted.setWantedLevel(0);
    }

    const outro = def?.outroDialogue || [];
    this._clearDynamicEntities();
    this.activeMission = null;
    this._pendingTransition = false;
    this._syncBeacon();
    this._refreshUI();

    if (outro.length && this.dialogue) {
      this.dialogue.startSequence(outro, { autoAdvanceMs: 3600 });
    }

    const medalIcon = earnedMedal === 'GOLD' ? '🥇 GOLD' : earnedMedal === 'SILVER' ? '🥈 SILVER' : '🥉 BRONZE';
    const unlockText = def?.weaponUnlock ? ` · Unlocked ${def.weaponUnlock}` : '';
    const nextId = id < 50 ? id + 1 : null;
    this._showBanner(
      id === 50 ? 'NEON TIDE CONQUERED' : `${def?.code || 'MISSION'} PASSED · ${medalIcon}`,
      `+$${payout.toLocaleString('en-US')}${unlockText}${nextId ? ` · Next: M${String(nextId).padStart(2, '0')} ready` : ' · All 50 Missions Complete!'}`,
      '#d4b26a'
    );

    if (nextId) {
      clearTimeout(this._autoAdvanceTimeout);
      this._autoAdvanceTimeout = setTimeout(() => {
        if (!this.activeMission && !this.failedMissionId && !this.cutscene?.isActive?.()) {
          this.startMission(nextId, { silentIntro: false });
        }
      }, 3200);
    }
  }

  onPlayerWasted() {
    if (this.activeMission && !this._pendingTransition) {
      this._failMission('You were wasted during the operation');
    }
  }

  _failMission(reason) {
    const failedId = this.activeMission?.id || 1;
    this._clearDynamicEntities();
    this.activeMission = null;
    this._pendingTransition = false;
    this.failedMissionId = failedId;
    this._syncBeacon();
    this._refreshUI();
    this._showBanner(
      'MISSION FAILED',
      `${reason} · Press [BACKSPACE] or [F5] to Retry`,
      '#d96c75',
      { persistent: true, showRetry: true }
    );
  }

  _syncBeacon() {
    if (!this.activeMission?.waypoint) {
      this.beacon.visible = false;
      return;
    }
    this.beacon.visible = true;
    this.beacon.position.copy(this.activeMission.waypoint);
  }

  _refreshUI() {
    let tag = 'FREE ROAM';
    let text = 'PRESS [M] FOR 50 MISSIONS · [P] PHONE';

    if (this.failedMissionId) {
      tag = 'FAILED';
      text = 'PRESS [BACKSPACE] OR [F5] TO RETRY';
    } else if (this.activeMission) {
      const m = this.activeMission;
      const timerStr = m.timer !== null ? ` · ${Math.ceil(Math.max(0, m.timer))}S` : '';
      let extra = '';
      const step = m.objectives[m.stepIndex];
      if (step?.type === 'combat' && this.combatTargets.length) {
        const alive = this.combatTargets.filter((t) => t.alive).length;
        extra = ` (${this.combatTargets.length - alive}/${this.combatTargets.length})`;
      } else if (m.objectives.length > 1) {
        extra = ` (${m.stepIndex + 1}/${m.objectives.length})`;
      }
      const driving = this.vehicle?.state === 'driving' || this.vehicle?.state === 'entering';
      const activeChar = this.player?.getActive?.();
      const playerPos = driving ? this.vehicle?.getPosition?.() : activeChar?.pivot?.position;
      // The docked HUD has a dedicated distance span updated by main.js.
      // Keep distance in text only for the fallback bar without that span.
      if (m.waypoint && playerPos && !this.dockedBar) {
        const d = Math.round(Math.hypot(playerPos.x - m.waypoint.x, playerPos.z - m.waypoint.z));
        extra += ` · ${d}m`;
      }
      tag = `${m.tag}${timerStr}`;
      text = `${m.label}${extra}`;
    }

    const key = `${tag}|${text}`;
    if (key === this._lastObjectiveKey) return;
    this._lastObjectiveKey = key;

    if (this.dockedBar && this.objTag && this.objText) {
      this.objTag.textContent = tag;
      this.objText.textContent = text;
    } else {
      this.objBar.textContent = `${tag} · ${text}`;
    }
  }

  getActiveWaypoint() {
    return this.activeMission?.waypoint || null;
  }

  update(dt, input = null) {
    this.beaconPulse += dt;
    if (this.beacon.visible) {
      this.ringMesh.rotation.y = this.beaconPulse * 1.4;
      const sc = 1 + Math.sin(this.beaconPulse * 4.0) * 0.08;
      this.ringMesh.scale.set(sc, 1, sc);
      this.coreMesh.rotation.y = this.beaconPulse * 1.8;
      this.coreMesh.position.y = 1.08 + Math.sin(this.beaconPulse * 2.6) * 0.14;
      this.haloMesh.rotation.x = Math.PI / 2 + Math.sin(this.beaconPulse * 1.7) * 0.25;
      this.haloMesh.rotation.y = this.beaconPulse * 1.2;
      this.haloMesh.position.y = this.coreMesh.position.y;
      this.beamMat.opacity = 0.2 + Math.sin(this.beaconPulse * 3.5) * 0.07;
    }

    if (this.failedMissionId) {
      if (input && (input.consumePress('Backspace') || input.consumePress('F5'))) {
        this.retryFailed();
      }
      return;
    }

    const m = this.activeMission;
    if (!m || this._pendingTransition) return;

    if (this.combat && this.combat.health <= 0) {
      this.onPlayerWasted();
      return;
    }

    const menuLocked = Boolean(this.menuOpen || (typeof window !== 'undefined' && window.__viceMenuLocked));
    if (!menuLocked && !this.dialogue?.isCutsceneLocked?.() && !this.cutscene?.isActive?.()) {
      m.missionElapsed += dt;
      if (m.timer !== null) {
        m.timer -= dt;
        if (m.timer <= 0) {
          this._failMission('Time expired before completing the objective');
          return;
        }
      }
    }

    const activeChar = this.player?.getActive();
    if (!activeChar) return;
    const driving = this.vehicle?.state === 'driving' || this.vehicle?.state === 'entering';
    const playerPos = driving ? this.vehicle.getPosition() : activeChar.pivot.position;

    this._refreshUI();

    const step = m.objectives[m.stepIndex];
    if (!step) return;

    if (step.type === 'waypoint') {
      if (step.requireChar && activeChar.key !== step.requireChar) return;
      if (m.waypoint) {
        const dist = Math.hypot(playerPos.x - m.waypoint.x, playerPos.z - m.waypoint.z);
        if (dist < m.radius) {
          this._advanceStep();
        }
      }
    } else if (step.type === 'combat') {
      let aliveCount = 0;
      for (const t of this.combatTargets) {
        if (!t.alive) continue;
        aliveCount++;
        t.phase += dt * 2.2;
        t.group.position.x = t.baseX + Math.sin(t.phase) * 1.2;
        t.group.position.z = t.baseZ + Math.cos(t.phase * 0.85) * 1.2;
        t.marker.rotation.y += dt * 2.6;

        const d = Math.hypot(t.group.position.x - playerPos.x, t.group.position.z - playerPos.z);
        if (driving && d < 3.2 && (this.vehicle?.speedKmh || 0) > 16) {
          t.hp = 0;
          t.alive = false;
          t.group.visible = false;
        }
      }
      this._refreshUI();
      if (aliveCount === 0) {
        this._advanceStep();
      }
    } else if (step.type === 'hijack') {
      if (this.hijackTarget) {
        const d = Math.hypot(
          this.hijackTarget.position.x - playerPos.x,
          this.hijackTarget.position.z - playerPos.z
        );
        if (d < (step.radius || 6.5)) {
          this._advanceStep();
        }
      }
    } else if (step.type === 'escape') {
      if (!this.wanted || this.wanted.stars === 0) {
        this._advanceStep();
      }
    }
  }

  dispose() {
    clearTimeout(this._bannerTimeout);
    clearTimeout(this._autoAdvanceTimeout);
    this._clearDynamicEntities();
    this.scene.remove(this.targetGroup);
    this.scene.remove(this.beacon);
    if (!this.dockedBar) this.objBar?.remove();
    this.banner?.remove();
    this.menu?.remove();
  }
}
