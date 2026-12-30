import * as THREE from 'three';

const CAMPAIGN_MISSIONS = [
  {
    id: 1,
    title: '1. Sunset Pickup',
    district: 'VICE HARBOR MARINA',
    summary: 'Drive north to Vice Harbor & recover the encrypted ledger from Pier 2.',
  },
  {
    id: 2,
    title: '2. Midnight Express',
    district: 'DOWNTOWN VICE PLAZA',
    summary: 'Beat the 75s clock & deliver the ledger to the Neon Plaza fountain.',
  },
  {
    id: 3,
    title: '3. Heat on Ocean Drive',
    district: 'OCEAN DRIVE -> GARAGE',
    summary: 'Lose the 3-Star VCPD ambush and reach the Downtown Parking Garage.',
  },
  {
    id: 4,
    title: '4. Duo Heist Switch',
    district: 'DOWNTOWN -> OCEAN DRIVE',
    summary: 'Crack the Plaza vault as Marcus, press [Tab] for Lucia & extract to Ocean Drive.',
  },
];

/**
 * 4-Mission "Neon Tide" Story Campaign Manager:
 * - Glowing 3D checkpoint beacon & rotating target halo
 * - M-key Mission Menu + top-center Objective Pill + Passed/Failed Banner
 * - Integrates DialogueSystem cutscenes, WantedSystem heat & Tab mid-mission switching
 */
export class MissionManager {
  constructor(scene, { player, vehicle, dialogue, wanted, districts } = {}) {
    this.scene = scene;
    this.player = player;
    this.vehicle = vehicle;
    this.dialogue = dialogue;
    this.wanted = wanted;
    this.districts = districts;

    this.completed = new Set();
    this.activeMission = null;
    this.menuOpen = false;
    this.beaconPulse = 0;

    this._createBeacon();
    this._buildUI();

    this.startMission(1, { silentIntro: false });
  }

  _createBeacon() {
    this.beacon = new THREE.Group();
    this.beacon.visible = false;

    const ringGeo = new THREE.RingGeometry(1.6, 2.35, 32);
    ringGeo.rotateX(-Math.PI / 2);
    this.ringMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#3cf2ff').multiplyScalar(1.6),
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.ringMesh = new THREE.Mesh(ringGeo, this.ringMat);
    this.ringMesh.position.y = 0.08;

    const beamGeo = new THREE.CylinderGeometry(1.15, 1.55, 22, 20, 1, true);
    this.beamMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#ff4eb8').multiplyScalar(1.2),
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.beamMesh = new THREE.Mesh(beamGeo, this.beamMat);
    this.beamMesh.position.y = 11;

    this.beacon.add(this.ringMesh, this.beamMesh);
    this.scene.add(this.beacon);
  }

  _buildUI() {
    this.objBar = document.createElement('div');
    this.objBar.id = 'mission-objective-bar';
    Object.assign(this.objBar.style, {
      position: 'fixed',
      top: '18px',
      left: '50%',
      transform: 'translateX(-50%)',
      padding: '8px 18px',
      borderRadius: '999px',
      background: 'rgba(12, 10, 24, 0.82)',
      border: '1.5px solid rgba(60, 242, 255, 0.45)',
      boxShadow: '0 6px 22px rgba(0,0,0,0.45)',
      backdropFilter: 'blur(10px)',
      color: '#f5f2fc',
      fontFamily: 'system-ui, -apple-system, sans-serif',
      fontSize: '12px',
      fontWeight: '700',
      letterSpacing: '0.6px',
      zIndex: '36',
      pointerEvents: 'none',
      textAlign: 'center',
      maxWidth: '520px',
    });
    document.body.appendChild(this.objBar);

    this.banner = document.createElement('div');
    Object.assign(this.banner.style, {
      position: 'fixed',
      top: '22%',
      left: '50%',
      transform: 'translate(-50%, -50%) scale(0.92)',
      padding: '16px 34px',
      borderRadius: '14px',
      background: 'rgba(10, 8, 22, 0.92)',
      border: '2px solid #3cf2ff',
      color: '#fff',
      fontFamily: 'system-ui, -apple-system, sans-serif',
      textAlign: 'center',
      zIndex: '60',
      display: 'none',
      pointerEvents: 'none',
      boxShadow: '0 0 40px rgba(60, 242, 255, 0.35)',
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
      background: 'rgba(8, 6, 18, 0.72)',
      backdropFilter: 'blur(10px)',
      zIndex: '65',
      fontFamily: 'system-ui, -apple-system, sans-serif',
    });

    const card = document.createElement('div');
    Object.assign(card.style, {
      width: 'min(540px, calc(100vw - 32px))',
      padding: '22px',
      borderRadius: '16px',
      background: 'rgba(16, 13, 32, 0.96)',
      border: '1.5px solid rgba(255, 78, 184, 0.5)',
      boxShadow: '0 18px 50px rgba(0,0,0,0.75)',
      color: '#f8f5ff',
    });

    const header = document.createElement('div');
    header.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
        <div>
          <div style="font-size:11px;letter-spacing:2px;color:#3cf2ff;font-weight:800;">NEON TIDE CAMPAIGN</div>
          <div style="font-size:20px;font-weight:900;margin-top:2px;">Vice City Missions</div>
        </div>
        <button id="close-mission-menu" style="background:rgba(255,255,255,0.1);border:none;color:#fff;padding:6px 12px;border-radius:8px;cursor:pointer;font-weight:700;">[M] Close</button>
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
        borderRadius: '12px',
        background: isActive ? 'rgba(60, 242, 255, 0.12)' : 'rgba(255,255,255,0.04)',
        border: `1px solid ${isActive ? '#3cf2ff' : isDone ? '#5ef2b8' : 'rgba(255,255,255,0.12)'}`,
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: '12px',
      });
      row.innerHTML = `
        <div>
          <div style="font-size:14px;font-weight:800;color:${isActive ? '#3cf2ff' : '#fff'};">${m.title}</div>
          <div style="font-size:11px;color:#ff4eb8;font-weight:700;margin-top:2px;">${m.district}</div>
          <div style="font-size:12px;color:#cfc9e2;margin-top:3px;">${m.summary}</div>
        </div>
        <button type="button" style="flex-shrink:0;padding:8px 14px;border-radius:8px;border:none;font-weight:800;font-size:12px;cursor:pointer;background:${isActive ? '#ff4eb8' : '#3cf2ff'};color:#0c0a18;">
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

  _showBanner(title, subtitle, color = '#3cf2ff') {
    this.banner.style.borderColor = color;
    this.banner.innerHTML = `
      <div style="font-size:12px;letter-spacing:2.4px;color:${color};font-weight:800;">NEON TIDE</div>
      <div style="font-size:26px;font-weight:900;margin:4px 0;">${title}</div>
      <div style="font-size:13px;color:#ded8f0;">${subtitle}</div>
    `;
    this.banner.style.display = 'block';
    clearTimeout(this._bannerTimeout);
    this._bannerTimeout = setTimeout(() => {
      this.banner.style.display = 'none';
    }, 3600);
  }

  startMission(id, { silentIntro = false } = {}) {
    if (this.wanted && id !== 3) {
      this.wanted.setWantedLevel(0);
    }

    if (id === 1) {
      this.activeMission = {
        id: 1,
        step: 0,
        timer: null,
        waypoint: new THREE.Vector3(118, 0.42, -195),
        radius: 4.5,
        label: 'SUNSET PICKUP: Go to Vice Harbor Marina Pier 2',
      };
      if (!silentIntro && this.dialogue) {
        const active = this.player?.getActive();
        const pos = active?.pivot.position || new THREE.Vector3(0, 0, 0);
        this.dialogue.startSequence([
          {
            speaker: 'RAFAEL',
            text: "Marcus, the ledger's waiting on Pier 2 at Vice Harbor. Grab the supercar and move before sunset clears.",
            duration: 4.8,
          },
          {
            speaker: 'MARCUS',
            text: 'Copy that. Heading north up Ocean Drive to the Marina right now.',
            duration: 3.8,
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
        waypoint: new THREE.Vector3(-158, 0.16, 0),
        radius: 6.5,
        label: 'MIDNIGHT EXPRESS: Reach Downtown Neon Plaza Fountain',
      };
      if (this.dialogue) {
        this.dialogue.startSequence([
          {
            speaker: 'LUCIA',
            text: "We've got 75 seconds before the Plaza buyers walk! Floor it west through North Neon Ave!",
            duration: 4.5,
          },
        ]);
      }
    } else if (id === 3) {
      this.activeMission = {
        id: 3,
        step: 0,
        timer: null,
        waypoint: new THREE.Vector3(-112, 0.0, -86),
        radius: 7.5,
        label: 'HEAT ON OCEAN DRIVE: Lose the 3-Star VCPD Heat!',
      };
      this.wanted?.setWantedLevel(3);
      if (this.dialogue) {
        this.dialogue.startSequence([
          {
            speaker: 'DISPATCH',
            text: 'All VCPD units, suspect spotted in a high-performance coupe! Intercept and box them in!',
            duration: 4.5,
          },
          {
            speaker: 'MARCUS',
            text: 'Ambush! Shake the cruisers first, then stash the car at the Downtown Parking Garage!',
            duration: 4.5,
          },
        ]);
      }
    } else if (id === 4) {
      this.activeMission = {
        id: 4,
        step: 0,
        timer: null,
        waypoint: new THREE.Vector3(-182, 0.16, 14),
        radius: 5.0,
        label: 'DUO HEIST: Reach Plaza Vault Terminal as MARCUS',
      };
      if (this.dialogue) {
        this.dialogue.startSequence([
          {
            speaker: 'MARCUS',
            text: "I'll breach the Plaza Vault terminal. Lucia, stay ready to hit [Tab] and bring the getaway car!",
            duration: 4.6,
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
      this.activeMission.label = 'DUO HEIST: Pick up Marcus at Plaza Extraction (Drive/Walk)';
      this._syncBeacon();
      this._refreshUI();
      this.dialogue?.startSequence([
        {
          speaker: 'LUCIA',
          text: 'On my way, Marcus! Heading to the Plaza Extraction point now!',
          duration: 3.6,
        },
      ]);
    }
  }

  _completeMission(id) {
    this.completed.add(id);
    const nextId = id < 4 ? id + 1 : null;
    this.activeMission = null;
    this._syncBeacon();
    this._refreshUI();

    const titles = {
      1: ['MISSION PASSED', 'Sunset Pickup complete · Starting Midnight Express...'],
      2: ['MISSION PASSED', 'Midnight Express delivered · Brace for Heat on Ocean Drive!'],
      3: ['MISSION PASSED', 'VCPD shaken · Ready for the Duo Heist Switch!'],
      4: ['CAMPAIGN COMPLETE', 'Neon Tide conquered · Marcus & Lucia own Vice City!'],
    };
    const [head, sub] = titles[id] || ['MISSION PASSED', ''];
    this._showBanner(head, sub, id === 4 ? '#ff4eb8' : '#3cf2ff');

    if (nextId) {
      setTimeout(() => {
        if (!this.activeMission) {
          this.startMission(nextId, { silentIntro: false });
        }
      }, 2600);
    }
  }

  _failMission(reason) {
    const failedId = this.activeMission?.id || 1;
    this.activeMission = null;
    this._syncBeacon();
    this._refreshUI();
    this._showBanner('MISSION FAILED', `${reason} · Press [M] to Retry.`, '#ff5268');
    setTimeout(() => {
      if (!this.activeMission) {
        this.startMission(failedId, { silentIntro: true });
      }
    }, 3200);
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
    if (!this.activeMission) {
      this.objBar.innerHTML = `<span style="color:#3cf2ff;">FREE ROAM</span> · Press <span style="color:#ff4eb8;">[M]</span> Missions · <span style="color:#5ef2b8;">[B]</span> Emotes · <span style="color:#ffd447;">[G]</span> Wanted`;
      return;
    }
    const timerTxt = this.activeMission.timer !== null
      ? ` <span style="color:#ffba52;margin-left:8px;">⏱ ${Math.ceil(this.activeMission.timer)}s</span>`
      : '';
    this.objBar.innerHTML = `${this.activeMission.label}${timerTxt} <span style="color:#9a92b8;margin-left:8px;">· [M]</span>`;
  }

  getActiveWaypoint() {
    return this.activeMission?.waypoint || null;
  }

  update(dt) {
    this.beaconPulse += dt;
    if (this.beacon.visible) {
      this.ringMesh.rotation.y = this.beaconPulse * 1.4;
      const sc = 1 + Math.sin(this.beaconPulse * 4.0) * 0.08;
      this.ringMesh.scale.set(sc, 1, sc);
      this.beamMat.opacity = 0.2 + Math.sin(this.beaconPulse * 3.5) * 0.07;
    }

    if (!this.activeMission || this.dialogue?.isActive()) return;

    if (this.activeMission.timer !== null) {
      this.activeMission.timer -= dt;
      this._refreshUI();
      if (this.activeMission.timer <= 0) {
        this._failMission('Time expired before reaching Downtown Neon Plaza');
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
          duration: 3.8,
          cameraPos: new THREE.Vector3(playerPos.x - 3.2, playerPos.y + 2.0, playerPos.z + 3.2),
          cameraLook: new THREE.Vector3(playerPos.x, playerPos.y + 1.4, playerPos.z),
        },
      ], { onComplete: () => this._completeMission(1) });
    } else if (m.id === 2 && dist < m.radius) {
      this._completeMission(2);
    } else if (m.id === 3) {
      if (m.step === 0 && this.wanted && this.wanted.stars === 0) {
        m.step = 1;
        m.label = 'HEAT CLEARED: Park at Downtown Parking Garage';
        this._refreshUI();
      } else if (m.step === 1 && dist < m.radius) {
        this._completeMission(3);
      }
    } else if (m.id === 4) {
      if (m.step === 0 && activeChar.key === 'male' && dist < m.radius) {
        m.step = 1;
        m.label = 'DUO HEIST: Press [Tab] to switch to LUCIA for extraction!';
        this._refreshUI();
        this.dialogue?.startSequence([
          {
            speaker: 'MARCUS',
            text: "Vault's cracked! Press [Tab] and bring Lucia in for the pickup!",
            duration: 3.8,
          },
        ]);
      } else if (m.step === 2 && activeChar.key === 'female' && dist < m.radius) {
        m.step = 3;
        m.waypoint.set(4, 0.0, -32);
        m.radius = 7.0;
        m.label = 'DUO HEIST: Escape back to Ocean Drive Safe Spot!';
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
    this.objBar?.remove();
    this.banner?.remove();
    this.menu?.remove();
  }
}