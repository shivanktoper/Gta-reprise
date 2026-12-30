// src/systems/MissionManager.js
import * as THREE from 'three';

const CAMPAIGN_MISSIONS = [
  {
    id: 1,
    title: '1. Sunset Pickup',
    district: 'VICE HARBOR',
    reward: 500,
    summary: 'Drive north to Vice Harbor & recover the encrypted ledger from Pier 2.',
  },
  {
    id: 2,
    title: '2. Midnight Express',
    district: 'DOWNTOWN PLAZA',
    reward: 1000,
    summary: 'Beat the 75s clock & deliver the ledger to the Downtown Plaza fountain square.',
  },
  {
    id: 3,
    title: '3. Heat on Ocean Drive',
    district: 'OCEAN DRIVE -> GARAGE',
    reward: 1500,
    summary: 'Lose the 3-Star VCPD ambush and reach the Downtown Parking Garage.',
  },
  {
    id: 4,
    title: '4. Duo Heist Switch',
    district: 'DOWNTOWN -> OCEAN DRIVE',
    reward: 5000,
    summary: 'Crack the Plaza vault as Marcus, press [Tab] for Lucia & extract to Ocean Drive.',
  },
];

/**
 * 4-Mission "Neon Tide" Story Campaign Manager:
 * - Visible Pier 2 glowing beacon at y = 1.5m with generous 6m trigger radius
 * - Mission 2 beacon aligned directly onto the grounded Downtown Plaza fountain square
 *   at (-170, 0.16, 0) with full untruncated HUD objective bar text
 * - Mission 2 timeout fail banner + [R] Retry state & Credits payouts
 */
export class MissionManager {
  constructor(scene, { player, vehicle, dialogue, wanted, districts, onCreditsAwarded = null } = {}) {
    this.scene = scene;
    this.player = player;
    this.vehicle = vehicle;
    this.dialogue = dialogue;
    this.wanted = wanted;
    this.districts = districts;
    this.onCreditsAwarded = onCreditsAwarded;

    this.completed = new Set();
    this.activeMission = null;
    this.failedMissionId = null;
    this.menuOpen = false;
    this.beaconPulse = 0;
    this._lastObjectiveKey = '';

    this._createBeacon();
    this._buildUI();

    this.startMission(1, { silentIntro: false });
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
      background: 'rgba(10, 12, 16, 0.86)',
      border: '1px solid rgba(255, 255, 255, 0.12)',
      color: '#eef0f4',
      fontFamily: '"Inter", "Segoe UI", system-ui, -apple-system, sans-serif',
      textAlign: 'center',
      zIndex: '60',
      display: 'none',
      pointerEvents: 'auto',
      backdropFilter: 'blur(14px)',
      WebkitBackdropFilter: 'blur(14px)',
      boxShadow: '0 16px 44px rgba(0, 0, 0, 0.55)',
    });
    document.body.appendChild(this.banner);

    this.menu = document.createElement('div');
    this.menu.id = 'mission-menu-overlay';
    Object.assign(this.menu.style, {
      position: 'fixed',
      inset: '0',
      display: 'none',
      alignItems: 'center',
      justifyContent: 'center',
      background: 'rgba(8, 10, 14, 0.72)',
      backdropFilter: 'blur(12px)',
      WebkitBackdropFilter: 'blur(12px)',
      zIndex: '65',
      fontFamily: '"Inter", "Segoe UI", system-ui, -apple-system, sans-serif',
    });

    const card = document.createElement('div');
    Object.assign(card.style, {
      width: 'min(540px, calc(100vw - 32px))',
      padding: '22px',
      borderRadius: '8px',
      background: 'rgba(10, 12, 16, 0.92)',
      border: '1px solid rgba(255, 255, 255, 0.08)',
      boxShadow: '0 18px 50px rgba(0,0,0,0.75)',
      color: '#eef0f4',
    });

    const header = document.createElement('div');
    header.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
        <div>
          <div style="font-size:10px;letter-spacing:0.18em;color:#d4b26a;font-weight:600;">NEON TIDE CAMPAIGN</div>
          <div style="font-size:18px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;margin-top:3px;">Vice City Missions</div>
        </div>
        <button id="close-mission-menu" style="background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.1);color:#eef0f4;padding:6px 12px;border-radius:4px;cursor:pointer;font-size:10px;letter-spacing:0.14em;text-transform:uppercase;">[M] Close</button>
      </div>
    `;
    card.appendChild(header);

    this.menuList = document.createElement('div');
    Object.assign(this.menuList.style, {
      display: 'flex',
      flexDirection: 'column',
      gap: '10px',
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
    if (this.menuOpen) this._renderMenuList();
  }

  _renderMenuList() {
    this.menuList.innerHTML = '';
    for (const m of CAMPAIGN_MISSIONS) {
      const isDone = this.completed.has(m.id);
      const isActive = this.activeMission?.id === m.id;
      const row = document.createElement('div');
      Object.assign(row.style, {
        padding: '12px 14px',
        borderRadius: '6px',
        background: isActive ? 'rgba(212, 178, 106, 0.08)' : 'rgba(255,255,255,0.03)',
        border: `1px solid ${isActive ? 'rgba(212, 178, 106, 0.45)' : 'rgba(255,255,255,0.08)'}`,
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: '12px',
      });
      row.innerHTML = `
        <div>
          <div style="font-size:13px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:${isActive ? '#d4b26a' : '#eef0f4'};">${m.title}</div>
          <div style="font-size:10px;letter-spacing:0.14em;color:rgba(238,240,244,0.55);margin-top:3px;">${m.district} · +$${m.reward.toLocaleString('en-US')}${isDone ? ' · COMPLETED' : ''}</div>
          <div style="font-size:12px;color:rgba(238,240,244,0.78);margin-top:4px;">${m.summary}</div>
        </div>
        <button type="button" style="flex-shrink:0;padding:8px 14px;border-radius:4px;border:1px solid rgba(212,178,106,0.45);font-weight:600;font-size:10px;letter-spacing:0.14em;text-transform:uppercase;cursor:pointer;background:${isActive ? 'rgba(212,178,106,0.22)' : 'rgba(255,255,255,0.06)'};color:#eef0f4;">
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

  _showBanner(title, subtitle, accent = '#d4b26a', { persistent = false, showRetry = false } = {}) {
    this.banner.style.borderColor = `${accent}88`;
    this.banner.innerHTML = `
      <div style="font-size:10px;letter-spacing:0.2em;color:${accent};font-weight:600;text-transform:uppercase;">NEON TIDE</div>
      <div style="font-size:22px;font-weight:600;letter-spacing:0.14em;text-transform:uppercase;margin:6px 0;">${title}</div>
      <div style="font-size:12px;letter-spacing:0.04em;color:rgba(238,240,244,0.75);">${subtitle}</div>
      ${showRetry ? '<button id="retry-mission-btn" type="button" style="margin-top:12px;padding:7px 16px;border-radius:4px;border:1px solid rgba(212,178,106,0.5);background:rgba(212,178,106,0.16);color:#eef0f4;font-size:10px;letter-spacing:0.16em;text-transform:uppercase;cursor:pointer;">[R] Retry Mission</button>' : ''}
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
    this.startMission(id, { silentIntro: false });
    return true;
  }

  startMission(id, { silentIntro = false } = {}) {
    this.failedMissionId = null;
    clearTimeout(this._bannerTimeout);
    this.banner.style.display = 'none';

    if (this.wanted && id !== 3) {
      this.wanted.setWantedLevel(0);
    }

    if (id === 1) {
      this.activeMission = {
        id: 1,
        step: 0,
        timer: null,
        waypoint: new THREE.Vector3(118, 0.42, -195),
        radius: 6.0,
        tag: 'M1',
        label: 'GO TO VICE HARBOR PIER 2',
      };
      if (!silentIntro && this.dialogue) {
        const active = this.player?.getActive();
        const pos = active?.pivot.position || new THREE.Vector3(0, 0, 0);
        this.dialogue.startSequence([
          {
            speaker: 'RAFAEL',
            text: "Marcus, the ledger's waiting on Pier 2 at Vice Harbor. Grab the supercar and move before sunset clears.",
          },
          {
            speaker: 'MARCUS',
            text: 'Copy that. Heading north up Ocean Drive to the Marina right now.',
            cameraPos: new THREE.Vector3(pos.x + 2.4, pos.y + 1.85, pos.z + 2.6),
            cameraLook: new THREE.Vector3(pos.x, pos.y + 1.5, pos.z),
          },
        ]);
      }
    } else if (id === 2) {
      this.activeMission = {
        id: 2,
        step: 0,
        timer: 75,
        waypoint: new THREE.Vector3(-170, 0.16, 0),
        radius: 6.0,
        tag: 'M2',
        label: 'REACH DOWNTOWN PLAZA FOUNTAIN',
      };
      if (this.dialogue) {
        this.dialogue.startSequence([
          {
            speaker: 'LUCIA',
            text: "We've got 75 seconds before the Plaza buyers walk! Floor it west to the Downtown Plaza fountain square!",
          },
        ]);
      }
    } else if (id === 3) {
      this.activeMission = {
        id: 3,
        step: 0,
        timer: null,
        waypoint: new THREE.Vector3(-112, 0.44, -96),
        radius: 7.5,
        tag: 'M3',
        label: 'LOSE 3-STAR VCPD HEAT',
      };
      this.wanted?.setWantedLevel(3);
      if (this.dialogue) {
        this.dialogue.startSequence([
          {
            speaker: 'DISPATCH',
            text: 'All VCPD units, suspect spotted in a high-performance coupe! Intercept and box them in!',
          },
          {
            speaker: 'MARCUS',
            text: 'Ambush! Shake the cruisers first, then stash the car inside the Downtown Parking Garage!',
          },
        ]);
      }
    } else if (id === 4) {
      this.activeMission = {
        id: 4,
        step: 0,
        timer: null,
        waypoint: new THREE.Vector3(-182, 0.16, 15.5),
        radius: 6.0,
        tag: 'M4',
        label: 'BREACH PLAZA VAULT AS MARCUS',
      };
      if (this.dialogue) {
        this.dialogue.startSequence([
          {
            speaker: 'MARCUS',
            text: "I'll breach the Plaza Vault terminal. Lucia, stay ready to hit [Tab] and bring the getaway car!",
          },
        ]);
      }
    }

    this._syncBeacon();
    this._refreshUI();
  }

  onCharacterSwitch(nextChar) {
    if (!this.activeMission || this.activeMission.id !== 4) return;
    if (this.activeMission.step === 1 && nextChar?.key === 'female') {
      this.activeMission.step = 2;
      this.activeMission.waypoint.set(-152, 0.0, 22);
      this.activeMission.radius = 6.5;
      this.activeMission.label = 'EXTRACT MARCUS AT PLAZA';
      this._syncBeacon();
      this._refreshUI();
      this.dialogue?.startSequence([
        {
          speaker: 'LUCIA',
          text: 'On my way, Marcus! Heading to the Plaza Extraction point now!',
        },
      ]);
    }
  }

  _completeMission(id) {
    const firstClear = !this.completed.has(id);
    this.completed.add(id);
    const meta = CAMPAIGN_MISSIONS.find((m) => m.id === id);
    const payout = meta ? (firstClear ? meta.reward : Math.round(meta.reward * 0.4)) : 500;
    this.onCreditsAwarded?.(payout, id);

    const nextId = id < 4 ? id + 1 : null;
    this.activeMission = null;
    this._syncBeacon();
    this._refreshUI();

    const titles = {
      1: ['MISSION PASSED', `+$${payout.toLocaleString('en-US')} · Sunset Pickup complete · Starting Midnight Express…`],
      2: ['MISSION PASSED', `+$${payout.toLocaleString('en-US')} · Midnight Express delivered · Brace for Heat on Ocean Drive!`],
      3: ['MISSION PASSED', `+$${payout.toLocaleString('en-US')} · VCPD shaken · Ready for the Duo Heist Switch!`],
      4: ['CAMPAIGN COMPLETE', `+$${payout.toLocaleString('en-US')} · Neon Tide conquered · Marcus & Lucia own Vice City!`],
    };
    const [head, sub] = titles[id] || ['MISSION PASSED', `+$${payout.toLocaleString('en-US')}`];
    this._showBanner(head, sub, '#d4b26a');

    if (nextId) {
      setTimeout(() => {
        if (!this.activeMission && !this.failedMissionId) {
          this.startMission(nextId, { silentIntro: false });
        }
      }, 2600);
    }
  }

  _failMission(reason) {
    const failedId = this.activeMission?.id || 1;
    this.activeMission = null;
    this.failedMissionId = failedId;
    this._syncBeacon();
    this._refreshUI();
    this._showBanner(
      'MISSION FAILED',
      `${reason} · Press [R] to Retry`,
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
    let text = 'PRESS [M] FOR MISSIONS';

    if (this.failedMissionId) {
      tag = 'FAILED';
      text = 'PRESS [R] TO RETRY';
    } else if (this.activeMission) {
      const m = this.activeMission;
      tag = m.timer !== null ? `${m.tag} · ${Math.ceil(Math.max(0, m.timer))}S` : m.tag;
      text = m.label;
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
      if (input && input.consumePress('KeyR')) {
        this.retryFailed();
      }
      return;
    }

    if (!this.activeMission || this.dialogue?.isActive()) return;

    if (this.activeMission.timer !== null) {
      this.activeMission.timer -= dt;
      this._refreshUI();
      if (this.activeMission.timer <= 0) {
        this._failMission('Time expired before reaching Downtown Plaza');
        return;
      }
    }

    const activeChar = this.player?.getActive();
    if (!activeChar) return;
    const driving = this.vehicle?.state === 'driving';
    const playerPos = driving ? this.vehicle.getPosition() : activeChar.pivot.position;
    const dist = Math.hypot(
      playerPos.x - this.activeMission.waypoint.x,
      playerPos.z - this.activeMission.waypoint.z
    );

    const m = this.activeMission;
    if (m.id === 1 && dist < m.radius) {
      this.dialogue?.startSequence([
        {
          speaker: 'MARCUS',
          text: 'Got the encrypted ledger right by the yacht pier. Lucia, prepping the Midnight Express run!',
          cameraPos: new THREE.Vector3(playerPos.x - 3.2, playerPos.y + 2.0, playerPos.z + 3.2),
          cameraLook: new THREE.Vector3(playerPos.x, playerPos.y + 1.4, playerPos.z),
        },
      ], { onComplete: () => this._completeMission(1) });
    } else if (m.id === 2 && dist < m.radius) {
      this._completeMission(2);
    } else if (m.id === 3) {
      if (m.step === 0 && this.wanted && this.wanted.stars === 0) {
        m.step = 1;
        m.label = 'PARK AT DOWNTOWN GARAGE';
        this._refreshUI();
      } else if (m.step === 1 && dist < m.radius) {
        this._completeMission(3);
      }
    } else if (m.id === 4) {
      if (m.step === 0 && activeChar.key === 'male' && dist < m.radius) {
        m.step = 1;
        m.label = 'PRESS [TAB] FOR LUCIA';
        this._refreshUI();
        this.dialogue?.startSequence([
          {
            speaker: 'MARCUS',
            text: "Vault's cracked! Press [Tab] and bring Lucia in for the pickup!",
          },
        ]);
      } else if (m.step === 2 && activeChar.key === 'female' && dist < m.radius) {
        m.step = 3;
        m.waypoint.set(4, 0.0, -32);
        m.radius = 7.0;
        m.label = 'ESCAPE TO OCEAN DRIVE';
        this._syncBeacon();
        this._refreshUI();
        this.wanted?.setWantedLevel(2);
      } else if (m.step === 3 && dist < m.radius) {
        this.wanted?.setWantedLevel(0);
        this._completeMission(4);
      }
    }
  }

  dispose() {
    clearTimeout(this._bannerTimeout);
    this.scene.remove(this.beacon);
    if (!this.dockedBar) this.objBar?.remove();
    this.banner?.remove();
    this.menu?.remove();
  }
}