
import * as THREE from 'three';
import { WORLD } from '../world/WorldLayout.js';
import {
  preloadRocketboxCast,
  getRocketboxRoleRig,
  cloneCharacterRig,
  CharacterAnimator,
  getCachedMaleDonorRig,
  getCachedFemaleDonorRig,
  isMannequinRig,
} from '../characters/AutoRigLoader.js';
import { sampleGroundHeight } from '../characters/PlayerController.js';

const LANDMARK_TIPS = [
  {
    id: 'diner',
    label: 'Vice Ocean Diner & Grill',
    x: 22.0,
    y: WORLD.curbHeight,
    z: 36,
    line: 'Hungry? Vice Ocean Diner right on the East Boardwalk has a 20-dish live grill—and a full register if you are feeling bold.',
  },
  {
    id: 'laundromat',
    label: 'Sunburst Laundromat',
    x: -74.0,
    y: 0.08,
    z: 34,
    line: 'Got street grime on your jacket? Sunburst Laundromat in Midtown cleans you up for $25 and keeps a backroom safe.',
  },
  {
    id: 'ammunation',
    label: 'Ammu-Nation Shooting Range',
    x: -182.0,
    y: 0.16,
    z: 28.0,
    line: 'Looking to sharpen your aim or win cash prizes? Ammu-Nation on Downtown Plaza runs a live 30-second shooting range.',
  },
  {
    id: 'bank',
    label: 'Vice City National Bank',
    x: -182.0,
    y: 0.16,
    z: -28.0,
    line: 'Vice City National Bank sits on the north edge of Downtown Plaza—high security, huge vault payout if you dare crack it.',
  },
  {
    id: 'safehouse',
    label: 'Starlight Safehouse Mansion',
    x: -72.0,
    y: 0.08,
    z: -36,
    line: 'Lay low, watch live TV, switch outfits, or rest 6 hours at Starlight Safehouse right in Midtown.',
  },
  {
    id: 'pier2',
    label: 'Pier 2 · Vice Harbor',
    x: 105,
    y: 0.42,
    z: -195,
    line: 'Vice Harbor is straight north up the coast. Pier 2 has speedboats and a helipad wide open beside the Yacht Club.',
  },
  {
    id: 'plaza',
    label: 'Downtown Fountain Plaza',
    x: -172,
    y: 0.16,
    z: 0,
    line: 'Cut west down any side street and cross the avenue to reach the Downtown Neon Fountain Plaza & Outdoor Cinema.',
  },
];

const SIDE_TASK_TEMPLATES = [
  {
    type: 'Express Courier',
    kind: 'courier',
    payoutMin: 450,
    payoutMax: 700,
    targets: [
      { label: 'Vice Ocean Diner Entrance', x: 22.0, y: WORLD.curbHeight, z: 36 },
      { label: 'Sunburst Laundromat Entrance', x: -74.0, y: 0.08, z: 34 },
      { label: 'Yacht Club Marina Deck', x: 38, y: 0.28, z: -176 },
      { label: 'Club Vice VIP Entrance', x: 22.0, y: WORLD.curbHeight, z: -40 },
    ],
    brief: 'Run this hot courier parcel over to',
  },
  {
    type: 'VIP Escort',
    kind: 'escort',
    payoutMin: 600,
    payoutMax: 900,
    targets: [
      { label: 'Starlight Safehouse Mansion', x: -72.0, y: 0.08, z: -36 },
      { label: 'Club Vice VIP Lounge', x: 22.0, y: WORLD.curbHeight, z: -40 },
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
      { label: 'Ammu-Nation Alley', x: -196.0, y: 0.16, z: 48 },
      { label: 'National Bank North Steps', x: -196.0, y: 0.16, z: -42 },
      { label: 'North Beach Boardwalk', x: 22.0, y: 0.1, z: -86 },
      { label: 'South Harbor Cargo Pier', x: 88, y: 0.42, z: -182 },
    ],
    brief: 'Track down and neutralize the street bounty target spotted near',
  },
];

const FREELANCE_JOBS = [
  {
    id: 'taxi',
    title: 'Taxi Fare Run',
    reward: 650,
    accent: '#ffd86b',
    desc: 'Pick up a passenger at Downtown Plaza and drop them at Vice Ocean Diner on the Boardwalk.',
    pickup: { label: 'Downtown Plaza Curb', x: -154, y: 0.16, z: 12 },
    dropoff: { label: 'Vice Ocean Diner Curb', x: 14, y: 0.08, z: 36 },
  },
  {
    id: 'valet',
    title: 'Starlight Valet Service',
    reward: 450,
    accent: '#3cf2ff',
    desc: 'Collect a VIP client’s keys at Club Vice and park cleanly inside the Starlight Safehouse Garage Bay.',
    pickup: { label: 'Club Vice Valet Stand', x: 18, y: WORLD.curbHeight, z: -40 },
    dropoff: { label: 'Starlight Safehouse Garage', x: -72, y: 0.08, z: -44 },
  },
  {
    id: 'armored_escort',
    title: 'Armored Bank Escort',
    reward: 1100,
    accent: '#ff4eb8',
    desc: 'High-stakes Treasury run from Vice City National Bank to Vice Harbor Pier 2 Helipad.',
    pickup: { label: 'Vice City National Bank', x: -182, y: 0.16, z: -26 },
    dropoff: { label: 'Vice Harbor Pier 2', x: 94, y: 0.42, z: -192 },
  },
];

const ROBBERY_SITES = [
  {
    id: 'national_bank_vault',
    label: 'Vice City National Bank Vault',
    x: -180.0,
    y: 0.16,
    z: -28.0,
    duration: 10.0,
    payout: 4500,
    wantedStars: 4,
    cooldown: 90,
  },
  {
    id: 'ocean_diner_register',
    label: 'Vice Ocean Diner Register',
    x: 20.0,
    y: WORLD.curbHeight,
    z: 36.0,
    duration: 6.5,
    payout: 1250,
    wantedStars: 2,
    cooldown: 75,
  },
  {
    id: 'sunburst_laundromat_safe',
    label: 'Sunburst Laundromat Safe',
    x: -72.0,
    y: 0.08,
    z: 34.0,
    duration: 7.5,
    payout: 1850,
    wantedStars: 2,
    cooldown: 80,
  },
];

const SHOOTING_RANGE_BOOTH = {
  id: 'ammunation_range',
  label: 'Ammu-Nation Shooting Range',
  x: -180.0,
  y: 0.16,
  z: 28.0,
};

const BEAT_OFFICER_ROUTES = [
  { id: 'cop_ocean', name: 'Ofc. Miller', roleKey: 'police_male', x0: -13.5, z0: -28, x1: -13.5, z1: 48, y: WORLD.curbHeight },
  { id: 'cop_plaza', name: 'Ofc. Reyes', roleKey: 'police_female', x0: -162, z0: -18, x1: -162, z1: 18, y: 0.16 },
  { id: 'cop_midtown', name: 'Ofc. Vance', roleKey: 'police_male', x0: -70, z0: -20, x1: -70, z1: 30, y: 0.08 },
  { id: 'cop_harbor', name: 'Ofc. Cruz', roleKey: 'police_female', x0: 34, z0: -155, x1: 34, z1: -195, y: 0.28 },
];

const WORKER_SCHEDULES = [
  {
    role: 'construction',
    roleKey: 'construction',
    label: 'Construction Crew',
    x: -135,
    y: 0.1,
    z: -40,
    yaw: 0.4,
    palette: { skin: '#c98a63', jacket: '#f59e0b', shirt: '#f4f0ea', pants: '#2d3748', shoe: '#22242a', hair: '#1d1410', cap: '#ffd86b', stubbleAmount: 0.45 },
    prop: null,
  },
  {
    role: 'construction',
    roleKey: 'construction',
    label: 'Construction Crew',
    x: -132,
    y: 0.1,
    z: -36,
    yaw: -1.1,
    palette: { skin: '#9d6242', jacket: '#ea580c', shirt: '#f4f0ea', pants: '#2d3748', shoe: '#22242a', hair: '#141110', cap: '#ffd86b', stubbleAmount: 0.5 },
    prop: null,
  },
  {
    role: 'dockworker',
    roleKey: 'construction',
    label: 'Harbor Dockworker',
    x: 40,
    y: 0.28,
    z: -168,
    yaw: 0,
    palette: { skin: '#b87652', jacket: '#e05b2c', shirt: '#ece6dc', pants: '#1f2937', shoe: '#1a1d24', hair: '#1b1411', cap: '#f5f5f5', stubbleAmount: 0.4 },
    prop: null,
  },
  {
    role: 'dockworker',
    roleKey: 'construction',
    label: 'Harbor Dockworker',
    x: 44,
    y: 0.28,
    z: -184,
    yaw: Math.PI,
    palette: { skin: '#d89d76', jacket: '#d97706', shirt: '#ece6dc', pants: '#1f2937', shoe: '#1a1d24', hair: '#2c1e16', cap: '#f5f5f5', stubbleAmount: 0.35 },
    prop: null,
  },
  {
    role: 'paramedic',
    roleKey: 'companion_male',
    label: 'VCPD Paramedic',
    x: -160,
    y: 0.16,
    z: -26,
    yaw: 1.57,
    palette: { skin: '#d49572', jacket: '#1e3a5f', shirt: '#f4f7fb', pants: '#182b45', shoe: '#14161c', hair: '#1c1410', cap: '#1e3a5f', stubbleAmount: 0.2 },
    prop: null,
  },
  {
    role: 'vendor',
    roleKey: 'companion_female',
    label: 'Boardwalk Street Vendor',
    x: 19,
    y: WORLD.curbHeight,
    z: 12,
    yaw: -1.57,
    palette: { skin: '#e0ad89', jacket: '#ff5e96', shirt: '#ffffff', pants: '#222630', shoe: '#e8e2da', hair: '#2a1a12', cap: '#ffffff', stubbleAmount: 0.0 },
    prop: 'cart',
  },
  {
    role: 'vendor',
    roleKey: 'formal_female',
    label: 'Boardwalk Street Vendor',
    x: 19,
    y: WORLD.curbHeight,
    z: -56,
    yaw: -1.57,
    palette: { skin: '#a96844', jacket: '#23a6b8', shirt: '#ffffff', pants: '#222630', shoe: '#e8e2da', hair: '#141110', cap: '#ffffff', stubbleAmount: 0.0 },
    prop: 'cart',
  },
];

/**
 * Sidewalk, Economy & Living World Interaction System:
 * - 100% real Rocketbox Police (`police_officer_male.glb`, `police_officer_female.glb`) & Worker
 *   (`construction_worker_male.glb`, etc.) rigs with active AnimationMixer patrol/idle updates (ZERO voxel BoxGeometry cops!)
 * - [H] Ask Help · [T] Street Task within 2.8m of any living pedestrian (guarded against `npc.dead` & `inVehicle`)
 * - [K] Playable Bank & Store Robberies + Ammu-Nation 3D Shooting Range Challenge
 * - Interactable VCPD Beat Officers ([E] Bribe $200 with live credits check, Report Crime +$150, Standoff +2★)
 * - Playable [J] Freelance Jobs (guarded against `inVehicle`)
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
      : 2500;
    if (typeof window !== 'undefined' && typeof window.__viceCredits !== 'number') {
      window.__viceCredits = this.credits;
    }

    this._nearestNpc = null;
    this._nearestCop = null;
    this._nearestRobbery = null;
    this._nearRange = false;
    this._inVehicle = false;
    this._playerPos = null;
    this._tipCursor = 0;
    this._taskCursor = 0;
    this._disposed = false;

    this._activeWaypoint = null;
    this._activeJob = null;
    this._activeRobbery = null;
    this._robberyCooldowns = new Map();

    this._rangeSession = null;
    this._rangeTargets = [];
    this._rangeHighScore = 0;
    try {
      this._rangeHighScore = Number(localStorage.getItem('ocean_drive_range_best') || 0);
    } catch {
      this._rangeHighScore = 0;
    }

    this._beaconRing = null;
    this._beaconBeam = null;
    this._bountyTargetMesh = null;

    this._beatOfficers = [];
    this._scheduledWorkers = [];

    this._dialogueEl = null;
    this._trackerEl = null;
    this._modalOverlay = null;
    this._dialogueTimer = 0;
    this._audioCtx = null;

    this._buildBeaconVisuals();
    this._buildActivityPads();
    this._spawnBeatOfficersAndWorkers();
    this._buildHUD();

    this._onKeyDown = (e) => {
      if (e.repeat) return;
      if (this._modalOverlay) {
        if (e.code === 'Escape') {
          e.preventDefault();
          this.closeModal();
        }
        return;
      }
      if (typeof window !== 'undefined' && (window.__viceMenuLocked || window.__viceModalOpen)) return;
      if (this._inVehicle) return;

      if (e.code === 'KeyH') {
        this._handleAskHelp();
      } else if (e.code === 'KeyT') {
        this._handleStartTask();
      } else if (e.code === 'KeyJ') {
        this._openJobsModal();
      } else if (e.code === 'KeyK') {
        if (this._nearRange && !this._rangeSession) {
          this._startShootingRange();
        } else if (this._nearestRobbery && !this._activeRobbery) {
          this._startRobbery(this._nearestRobbery);
        }
      } else if (e.code === 'KeyE') {
        if (this._nearestCop && !(typeof window !== 'undefined' && window.__viceInteriorPromptActive)) {
          this._openOfficerModal(this._nearestCop);
        }
      }
    };

    this._onMouseDownRange = (e) => {
      if (!this._rangeSession || e.button !== 0 || this._modalOverlay) return;
      this._handleRangeShot();
    };

    this._onCreditsExternal = (ev) => {
      if (ev?.detail && typeof ev.detail.total === 'number') {
        this.credits = ev.detail.total;
      }
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', this._onKeyDown);
      window.addEventListener('mousedown', this._onMouseDownRange);
      window.addEventListener('vice:credits-changed', this._onCreditsExternal);
    }
  }

  get isModalOpen() {
    return Boolean(this._modalOverlay);
  }

  closeModal() {
    this._closeModal();
  }

  _buildActivityPads() {
    for (const site of ROBBERY_SITES) {
      const pad = new THREE.Mesh(
        new THREE.RingGeometry(1.1, 1.45, 24),
        new THREE.MeshBasicMaterial({ color: '#ff5268', side: THREE.DoubleSide, transparent: true, opacity: 0.55 })
      );
      pad.rotation.x = -Math.PI / 2;
      pad.position.set(site.x, site.y + 0.06, site.z);
      this.group.add(pad);
    }

    const rangePad = new THREE.Mesh(
      new THREE.RingGeometry(1.15, 1.55, 24),
      new THREE.MeshBasicMaterial({ color: '#ffd86b', side: THREE.DoubleSide, transparent: true, opacity: 0.65 })
    );
    rangePad.rotation.x = -Math.PI / 2;
    rangePad.position.set(SHOOTING_RANGE_BOOTH.x, SHOOTING_RANGE_BOOTH.y + 0.06, SHOOTING_RANGE_BOOTH.z);
    this.group.add(rangePad);
  }

  _pickRigForRole(roleKey) {
    const exact = getRocketboxRoleRig(roleKey);
    if (exact && exact.hasSkeleton && !isMannequinRig(exact)) return exact;

    const wantFemale = /female/i.test(roleKey);
    const fallbackDonor = wantFemale
      ? (getCachedFemaleDonorRig() || getCachedMaleDonorRig())
      : (getCachedMaleDonorRig() || getCachedFemaleDonorRig());
    if (fallbackDonor && fallbackDonor.hasSkeleton && !isMannequinRig(fallbackDonor)) {
      return fallbackDonor;
    }

    const crowdRigs = (this.crowdManager?.baseRigs || []).filter((r) => r && r.hasSkeleton && !isMannequinRig(r));
    return crowdRigs[0] || null;
  }

  _spawnRocketboxBeatOfficers() {
    if (this._disposed || this._beatOfficers.length > 0) return;

    for (const r of BEAT_OFFICER_ROUTES) {
      const rig = this._pickRigForRole(r.roleKey);
      if (!rig) continue;

      const clone = cloneCharacterRig(rig, {
        roleKey: r.roleKey,
        attachAccessories: false,
      });
      const gy = sampleGroundHeight(r.x0, r.z0);
      clone.pivot.position.set(r.x0, gy, r.z0);
      clone.pivot.name = `BeatOfficer_${r.id}`;
      this.group.add(clone.pivot);

      const animator = new CharacterAnimator(clone.pivot, clone.clips);
      animator.play('walk', { fadeDuration: 0, timeScale: 0.95 });
      animator.randomizePhase();
      animator.update(0.016);

      this._beatOfficers.push({
        ...r,
        clone,
        root: clone.pivot,
        animator,
        t: Math.random(),
        dir: 1,
        paused: 0,
      });
    }
  }

  _spawnRocketboxWorkers() {
    if (this._disposed || this._scheduledWorkers.length > 0) return;

    for (const [idx, w] of WORKER_SCHEDULES.entries()) {
      const rig = this._pickRigForRole(w.roleKey);
      if (!rig) continue;

      const clone = cloneCharacterRig(rig, {
        roleKey: `worker_${w.role}`,
        customPalette: w.palette,
        attachAccessories: false,
      });
      const gy = sampleGroundHeight(w.x, w.z);
      clone.pivot.position.set(w.x, gy, w.z);
      clone.pivot.rotation.y = w.yaw || 0;
      clone.pivot.name = `ScheduledWorker_${w.role}_${idx}`;
      this.group.add(clone.pivot);

      const animator = new CharacterAnimator(clone.pivot, clone.clips);
      const startState = w.role === 'dockworker'
        ? 'walk'
        : (animator.actions.agree ? 'agree' : 'idle');
      animator.play(startState, { fadeDuration: 0, timeScale: 1 });
      animator.randomizePhase();
      animator.update(0.016);

      if (w.prop === 'cart') {
        const cart = new THREE.Mesh(
          new THREE.BoxGeometry(1.4, 1.0, 0.9),
          new THREE.MeshStandardMaterial({ color: '#e8eef5', roughness: 0.35 })
        );
        cart.position.set(w.x - 1.1, gy + 0.5, w.z);
        cart.castShadow = true;
        cart.receiveShadow = true;
        const canopy = new THREE.Mesh(
          new THREE.BoxGeometry(1.6, 0.14, 1.1),
          new THREE.MeshStandardMaterial({ color: w.palette.jacket, roughness: 0.5 })
        );
        canopy.position.set(w.x - 1.1, gy + 1.9, w.z);
        canopy.castShadow = true;
        this.group.add(cart, canopy);
      }

      this._scheduledWorkers.push({
        ...w,
        baseY: gy,
        clone,
        root: clone.pivot,
        animator,
        phase: idx * 1.3,
      });
    }
  }

  _spawnBeatOfficersAndWorkers() {
    this._spawnRocketboxBeatOfficers();
    this._spawnRocketboxWorkers();

    if (this._beatOfficers.length === 0 || this._scheduledWorkers.length === 0) {
      preloadRocketboxCast()
        .then(() => {
          if (this._disposed) return;
          this._spawnRocketboxBeatOfficers();
          this._spawnRocketboxWorkers();
        })
        .catch(() => {});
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

    // Sleek holographic tactical marker for Street Bounty (zero blocky voxel bodies)
    const bountyGroup = new THREE.Group();
    const outerRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.52, 0.04, 8, 24),
      new THREE.MeshBasicMaterial({ color: '#ff3b4e' })
    );
    outerRing.rotation.x = Math.PI * 0.5;
    outerRing.position.y = 0.25;
    const halo = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.32, 0),
      new THREE.MeshBasicMaterial({ color: '#ff3b4e', wireframe: true })
    );
    halo.position.y = 2.05;
    bountyGroup.add(outerRing, halo);
    bountyGroup.visible = false;
    this._bountyTargetMesh = bountyGroup;

    this.group.add(this._beaconRing, this._beaconBeam, this._bountyTargetMesh);
  }

  _buildHUD() {
    if (typeof document === 'undefined') return;

    const dlg = document.createElement('div');
    dlg.style.cssText = [
      'position:fixed',
      'left:50%',
      'bottom:150px',
      'transform:translateX(-50%)',
      'max-width:560px',
      'padding:10px 18px',
      'border-radius:10px',
      'background:rgba(10,14,24,0.86)',
      'backdrop-filter:blur(10px)',
      'border:1px solid rgba(60,242,255,0.45)',
      'color:#f6f9ff',
      'font:500 12.5px/1.4 "Inter",system-ui,-apple-system,sans-serif',
      'text-align:center',
      'pointer-events:none',
      'opacity:0',
      'transition:opacity 0.22s ease',
      'z-index:62',
    ].join(';');
    document.body.appendChild(dlg);
    this._dialogueEl = dlg;

    const tracker = document.createElement('div');
    tracker.style.cssText = [
      'position:fixed',
      'right:20px',
      'top:216px',
      'padding:5px 10px',
      'border-radius:6px',
      'background:rgba(10,12,16,0.72)',
      'backdrop-filter:blur(10px)',
      'border:1px solid rgba(255,255,255,0.12)',
      'color:#e6f7ff',
      'font:600 10px/1.3 "Inter","Segoe UI",system-ui,sans-serif',
      'pointer-events:none',
      'opacity:0',
      'transition:opacity 0.2s ease',
      'z-index:24',
    ].join(';');
    document.body.appendChild(tracker);
    this._trackerEl = tracker;
  }

  _closeModal() {
    if (this._modalOverlay) {
      this._modalOverlay.remove();
      this._modalOverlay = null;
    }
    if (typeof window !== 'undefined') window.__viceModalOpen = false;
  }

  _openModal(title, subtitle, accent, renderBody) {
    if (typeof document === 'undefined') return;
    this._closeModal();

    const overlay = document.createElement('div');
    overlay.style.cssText = [
      'position:fixed',
      'inset:0',
      'background:rgba(7,10,18,0.72)',
      'backdrop-filter:blur(8px)',
      'display:flex',
      'align-items:center',
      'justify-content:center',
      'z-index:1520',
      'font-family:system-ui,-apple-system,sans-serif',
      'color:#f4f8ff',
    ].join(';');

    const card = document.createElement('div');
    card.style.cssText = [
      'width:min(680px,92vw)',
      'max-height:86vh',
      'display:flex',
      'flex-direction:column',
      'border-radius:16px',
      'background:linear-gradient(165deg,rgba(18,22,36,0.97),rgba(11,14,24,0.98))',
      `border:1px solid ${accent}`,
      'box-shadow:0 24px 64px rgba(0,0,0,0.65)',
      'overflow:hidden',
    ].join(';');

    const header = document.createElement('div');
    header.style.cssText = 'display:flex;justify-content:space-between;align-items:center;padding:16px 20px;border-bottom:1px solid rgba(255,255,255,0.1);';

    const titleWrap = document.createElement('div');
    const titleDiv = document.createElement('div');
    titleDiv.style.cssText = `font-size:17px;font-weight:800;color:${accent};`;
    titleDiv.textContent = title;
    const subDiv = document.createElement('div');
    subDiv.style.cssText = 'font-size:12px;color:rgba(225,235,255,0.72);margin-top:2px;';
    subDiv.textContent = subtitle;
    titleWrap.append(titleDiv, subDiv);

    const closeBtn = document.createElement('button');
    closeBtn.textContent = 'CLOSE [ESC]';
    closeBtn.style.cssText = 'cursor:pointer;padding:7px 12px;border-radius:8px;border:1px solid rgba(255,255,255,0.2);background:rgba(255,255,255,0.08);color:#fff;font:700 12px/1 system-ui,sans-serif;';
    closeBtn.onclick = () => this._closeModal();
    header.append(titleWrap, closeBtn);

    const body = document.createElement('div');
    body.style.cssText = 'padding:18px 20px;overflow-y:auto;';
    renderBody(body);

    card.append(header, body);
    overlay.appendChild(card);
    overlay.addEventListener('click', (ev) => {
      if (ev.target === overlay) this._closeModal();
    });
    document.body.appendChild(overlay);
    this._modalOverlay = overlay;
    if (typeof window !== 'undefined') window.__viceModalOpen = true;
    document.exitPointerLock?.();
  }

  _startRobbery(site) {
    const cd = this._robberyCooldowns.get(site.id) || 0;
    if (cd > 0) {
      this._showDialogue(`${site.label} vault is locked down for ${Math.ceil(cd)}s.`, 'rgba(255,95,95,0.85)');
      return;
    }
    this._activeRobbery = {
      site,
      elapsed: 0,
      duration: site.duration,
    };
    window.dispatchEvent(new CustomEvent('vice:wanted-increase', { detail: { stars: site.wantedStars, reason: `Robbery: ${site.label}` } }));
    this._showDialogue(`ROBBERY IN PROGRESS: Stay near ${site.label} (${site.duration}s)!`, 'rgba(255,75,75,0.9)');
    this._playChime(false);
  }

  _startShootingRange() {
    this._clearRangeTargets();
    const origin = this._playerPos
      ? new THREE.Vector3(this._playerPos.x, this._playerPos.y, this._playerPos.z)
      : new THREE.Vector3(SHOOTING_RANGE_BOOTH.x, SHOOTING_RANGE_BOOTH.y, SHOOTING_RANGE_BOOTH.z);

    const targetGeo = new THREE.CylinderGeometry(0.45, 0.45, 0.08, 20);
    targetGeo.rotateX(Math.PI / 2);
    const bullGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.1, 16);
    bullGeo.rotateX(Math.PI / 2);

    for (let i = 0; i < 5; i++) {
      const grp = new THREE.Group();
      const baseAngle = -0.7 + i * 0.35;
      const dist = 7 + (i % 2) * 3.5;
      grp.position.set(
        origin.x + Math.sin(baseAngle) * dist,
        origin.y + 1.35 + (i % 3) * 0.3,
        origin.z - Math.cos(baseAngle) * dist
      );
      const board = new THREE.Mesh(targetGeo, new THREE.MeshStandardMaterial({ color: '#eef0f4', roughness: 0.4 }));
      const bull = new THREE.Mesh(bullGeo, new THREE.MeshBasicMaterial({ color: '#ff3b4e' }));
      grp.add(board, bull);
      this.group.add(grp);
      this._rangeTargets.push({
        grp,
        baseX: grp.position.x,
        baseY: grp.position.y,
        phase: i * 1.15,
        speed: 1.3 + i * 0.25,
        downTimer: 0,
      });
    }

    this._rangeSession = {
      timeLeft: 30,
      hits: 0,
      shots: 0,
      score: 0,
      origin,
    };
    this._showDialogue('AMMU-NATION RANGE LIVE (30s)! Click targets to score! Bronze 600 · Silver 1200 · Gold 1800', 'rgba(255,216,107,0.9)');
    this._playChime(false);
  }

  _clearRangeTargets() {
    for (const t of this._rangeTargets) {
      this.group.remove(t.grp);
      t.grp.traverse((o) => {
        o.geometry?.dispose?.();
        o.material?.dispose?.();
      });
    }
    this._rangeTargets.length = 0;
  }

  _handleRangeShot() {
    if (!this._rangeSession) return;
    this._rangeSession.shots += 1;
    let hitTarget = null;
    for (const t of this._rangeTargets) {
      if (t.downTimer > 0) continue;
      hitTarget = t;
      break;
    }
    if (hitTarget) {
      const bullseye = Math.random() > 0.45;
      const pts = bullseye ? 150 : 100;
      this._rangeSession.hits += 1;
      this._rangeSession.score += pts;
      hitTarget.downTimer = 0.75;
      hitTarget.grp.visible = false;
      this._playChime(bullseye);
    }
  }

  _finishShootingRange() {
    const s = this._rangeSession;
    this._rangeSession = null;
    this._clearRangeTargets();
    if (!s) return;

    const acc = s.shots > 0 ? Math.round((s.hits / s.shots) * 100) : 0;
    let medal = 'NONE';
    let prize = 0;
    if (s.score >= 1800) {
      medal = 'GOLD';
      prize = 1200;
    } else if (s.score >= 1200) {
      medal = 'SILVER';
      prize = 650;
    } else if (s.score >= 600) {
      medal = 'BRONZE';
      prize = 300;
    }

    if (s.score > this._rangeHighScore) {
      this._rangeHighScore = s.score;
      try {
        localStorage.setItem('ocean_drive_range_best', String(s.score));
      } catch {
        // Safe fallback
      }
    }

    if (prize > 0) {
      this._awardCredits(prize, `Shooting Range ${medal}`);
      this._playChime(true);
    }
    this._showDialogue(
      `RANGE COMPLETE · Score ${s.score} (Best ${this._rangeHighScore}) · ${acc}% Acc · ${medal} MEDAL (+$${prize})`,
      prize > 0 ? 'rgba(116,255,186,0.9)' : 'rgba(255,216,107,0.85)'
    );
  }

  _openOfficerModal(cop) {
    cop.paused = 6.0;
    if (this._playerPos && cop.root) {
      const dx = this._playerPos.x - cop.root.position.x;
      const dz = this._playerPos.z - cop.root.position.z;
      cop.root.rotation.y = Math.atan2(dx, dz);
    }

    this._openModal(
      `VCPD PATROL — ${cop.name.toUpperCase()}`,
      'Vice City Police Department · Street Beat Interaction',
      '#3cf2ff',
      (body) => {
        const grid = document.createElement('div');
        grid.style.cssText = 'display:grid;gap:12px;';

        const makeAction = (title, desc, btnLabel, border, onClick) => {
          const row = document.createElement('div');
          row.style.cssText = `display:flex;justify-content:space-between;align-items:center;gap:14px;padding:12px 14px;border-radius:10px;background:rgba(255,255,255,0.04);border:1px solid ${border};`;

          const info = document.createElement('div');
          const strong = document.createElement('strong');
          strong.style.cssText = 'font-size:14px;color:#fff;';
          strong.textContent = title;
          const descDiv = document.createElement('div');
          descDiv.style.cssText = 'font-size:12px;color:rgba(225,235,255,0.75);margin-top:3px;';
          descDiv.textContent = desc;
          info.append(strong, descDiv);

          const btn = document.createElement('button');
          btn.textContent = btnLabel;
          btn.style.cssText = `cursor:pointer;white-space:nowrap;padding:8px 14px;border-radius:8px;border:1px solid ${border};background:rgba(255,255,255,0.09);color:#fff;font:700 12px/1 system-ui,sans-serif;`;
          btn.onclick = () => {
            onClick();
            this._closeModal();
          };
          row.append(info, btn);
          return row;
        };

        grid.append(
          makeAction(
            'Bribe Officer ($200)',
            'Slip $200 cash to clear your Wanted Level and keep VCPD looking the other way.',
            'PAY $200',
            'rgba(116,255,186,0.6)',
            () => {
              // Read live credits at click time (avoids stale closure)
              const liveCredits = typeof window !== 'undefined' && typeof window.__viceCredits === 'number'
                ? window.__viceCredits
                : this.credits;
              if (liveCredits < 200) {
                this._showDialogue(`${cop.name.toUpperCase()}: "Nice try, pal. Come back with $200."`, 'rgba(255,95,95,0.85)');
                return;
              }
              this._awardCredits(-200, 'VCPD Officer Bribe');
              window.dispatchEvent(new CustomEvent('vice:wanted-cooldown', { detail: { stars: 5, clear: true } }));
              this._showDialogue(`${cop.name.toUpperCase()}: "Pleasure doing business. Dispatch cleared."`, 'rgba(116,255,186,0.85)');
              this._playChime(true);
            }
          ),
          makeAction(
            'Report Street Crime (+$150)',
            'Provide a street tip on local gang activity for a civic reward (+$150 & +10 Respect).',
            'REPORT +$150',
            'rgba(60,242,255,0.6)',
            () => {
              this._awardCredits(150, 'VCPD Crime Tip');
              const r = (window.__viceRespect || 0) + 10;
              window.__viceRespect = r;
              window.dispatchEvent(new CustomEvent('vice:respect-changed', { detail: { delta: 10, total: r } }));
              this._showDialogue(`${cop.name.toUpperCase()}: "Good tip, citizen. Here's $150 from VCPD."`, 'rgba(60,242,255,0.85)');
              this._playChime(true);
            }
          ),
          makeAction(
            'Initiate Standoff (+2★ Wanted)',
            'Provoke the officer and trigger an immediate VCPD tactical pursuit.',
            'STANDOFF +2★',
            'rgba(255,75,75,0.75)',
            () => {
              window.dispatchEvent(new CustomEvent('vice:wanted-increase', { detail: { stars: 2, reason: 'Officer Standoff' } }));
              this._showDialogue(`${cop.name.toUpperCase()}: "ALL UNITS! OFFICER NEEDS ASSISTANCE!"`, 'rgba(255,75,75,0.9)');
              this._playChime(false);
            }
          )
        );
        body.appendChild(grid);
      }
    );
  }

  _openJobsModal() {
    if (this._inVehicle) return;
    this._openModal(
      'VICE CITY FREELANCE, ROBBERIES & RANGE [J]',
      'Accept Freelance Jobs, Mark Bank/Store Robberies, or Visit Ammu-Nation Range',
      '#ffd86b',
      (body) => {
        const list = document.createElement('div');
        list.style.cssText = 'display:grid;gap:10px;';

        for (const job of FREELANCE_JOBS) {
          const card = document.createElement('div');
          card.style.cssText = `display:flex;justify-content:space-between;align-items:center;gap:14px;padding:12px 14px;border-radius:11px;background:rgba(255,255,255,0.04);border:1px solid ${job.accent};`;

          const info = document.createElement('div');
          info.innerHTML = `
            <strong style="font-size:14px;color:${job.accent};">${job.title}</strong>
            <div style="font-size:11.5px;color:rgba(235,240,255,0.8);margin-top:3px;">${job.desc}</div>
            <div style="font-size:10.5px;color:#74ffba;font-weight:700;margin-top:3px;">Payout: +$${job.reward} Credits</div>
          `;

          const btn = document.createElement('button');
          btn.textContent = 'START JOB';
          btn.style.cssText = `cursor:pointer;white-space:nowrap;padding:9px 14px;border-radius:8px;border:1px solid ${job.accent};background:rgba(255,255,255,0.1);color:#fff;font:700 11px/1 system-ui,sans-serif;`;
          btn.onclick = () => {
            this._startJob(job);
            this._closeModal();
          };
          card.append(info, btn);
          list.appendChild(card);
        }

        const secHdr = document.createElement('div');
        secHdr.style.cssText = 'font-size:11px;font-weight:700;letter-spacing:0.12em;color:#ff5268;margin-top:6px;';
        secHdr.textContent = 'HEISTS & SHOOTING RANGE WAYPOINTS (STAND ON PAD & PRESS [K])';
        list.appendChild(secHdr);

        for (const site of ROBBERY_SITES) {
          const card = document.createElement('div');
          card.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:12px;padding:10px 14px;border-radius:10px;background:rgba(255,82,104,0.08);border:1px solid rgba(255,82,104,0.45);';
          card.innerHTML = `
            <div>
              <strong style="font-size:13px;color:#ff7588;">Rob: ${site.label}</strong>
              <div style="font-size:11px;color:rgba(235,240,255,0.75);">Loot: +$${site.payout} · +${site.wantedStars}★ Heat · ${site.duration}s Drill</div>
            </div>
            <button type="button" style="cursor:pointer;padding:7px 12px;border-radius:7px;border:1px solid #ff5268;background:rgba(255,82,104,0.2);color:#fff;font:700 10.5px/1 system-ui,sans-serif;">SET GPS</button>
          `;
          card.querySelector('button').onclick = () => {
            this._setWaypoint({ label: `Rob: ${site.label}`, x: site.x, y: site.y, z: site.z, isTask: false, kind: 'help' });
            this._showDialogue(`GPS locked on ${site.label}. Stand on the red pad and press [K] to rob!`, 'rgba(255,82,104,0.85)');
            this._closeModal();
          };
          list.appendChild(card);
        }

        const rangeCard = document.createElement('div');
        rangeCard.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:12px;padding:10px 14px;border-radius:10px;background:rgba(255,216,107,0.08);border:1px solid rgba(255,216,107,0.45);';
        rangeCard.innerHTML = `
          <div>
            <strong style="font-size:13px;color:#ffd86b;">${SHOOTING_RANGE_BOOTH.label}</strong>
            <div style="font-size:11px;color:rgba(235,240,255,0.75);">30s Timed 3D Targets · High Score: ${this._rangeHighScore} · Up to +$1,200</div>
          </div>
          <button type="button" style="cursor:pointer;padding:7px 12px;border-radius:7px;border:1px solid #ffd86b;background:rgba(255,216,107,0.2);color:#fff;font:700 10.5px/1 system-ui,sans-serif;">SET GPS</button>
        `;
        rangeCard.querySelector('button').onclick = () => {
          this._setWaypoint({
            label: SHOOTING_RANGE_BOOTH.label,
            x: SHOOTING_RANGE_BOOTH.x,
            y: SHOOTING_RANGE_BOOTH.y,
            z: SHOOTING_RANGE_BOOTH.z,
            isTask: false,
            kind: 'help',
          });
          this._showDialogue('GPS locked on Ammu-Nation Range. Stand on the gold pad and press [K]!', 'rgba(255,216,107,0.85)');
          this._closeModal();
        };
        list.appendChild(rangeCard);

        body.appendChild(list);
      }
    );
  }

  openJobsModal() {
    this._openJobsModal();
  }

  _startJob(job) {
    this._activeJob = { job, stage: 'pickup' };
    this._setWaypoint({
      label: `${job.title}: ${job.pickup.label}`,
      x: job.pickup.x,
      y: job.pickup.y,
      z: job.pickup.z,
      isTask: true,
      kind: 'job',
      taskType: job.title,
      reward: job.reward,
    });
    this._showDialogue(`JOB STARTED: ${job.title.toUpperCase()} — Head to ${job.pickup.label}`, 'rgba(255,216,107,0.85)');
    this._playChime(false);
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
      if (this._trackerEl && !this._activeRobbery && !this._rangeSession) {
        this._trackerEl.style.opacity = '0';
      }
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
    if (!npc || npc.dead || !this._playerPos) return;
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
    if (this._inVehicle || !this._nearestNpc || this._nearestNpc.dead) return;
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
    if (this._inVehicle || !this._nearestNpc || this._nearestNpc.dead) return;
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

    this._activeJob = null;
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
    if (typeof this.onCreditsChange === 'function') {
      const next = this.onCreditsChange(amount, this.credits);
      this.credits = typeof next === 'number'
        ? next
        : (typeof window !== 'undefined' && typeof window.__viceCredits === 'number'
          ? window.__viceCredits
          : Math.max(0, this.credits + amount));
    } else {
      this.credits = Math.max(0, this.credits + amount);
      if (typeof window !== 'undefined') {
        window.__viceCredits = this.credits;
        window.dispatchEvent(
          new CustomEvent('vice:credits-changed', {
            detail: { delta: amount, total: this.credits, reason },
          })
        );
      }
    }
  }

  update(dt, elapsed, { playerPos = null, inVehicle = false } = {}) {
    const safeDt = Math.min(Math.max(dt || 0.016, 0.001), 0.05);
    const safeElapsed = Number.isFinite(elapsed) ? elapsed : 0;
    this._playerPos = playerPos;
    this._inVehicle = Boolean(inVehicle);

    if (this._beatOfficers.length === 0 || this._scheduledWorkers.length === 0) {
      this._spawnRocketboxBeatOfficers();
      this._spawnRocketboxWorkers();
    }

    for (const [k, v] of this._robberyCooldowns.entries()) {
      if (v - safeDt <= 0) this._robberyCooldowns.delete(k);
      else this._robberyCooldowns.set(k, v - safeDt);
    }

    if (this._activeRobbery && playerPos) {
      const { site } = this._activeRobbery;
      const dist = Math.hypot(playerPos.x - site.x, playerPos.z - site.z);
      if (dist > 11.5) {
        this._showDialogue(`ROBBERY ABORTED — Left ${site.label} perimeter too early.`, 'rgba(255,95,95,0.85)');
        this._activeRobbery = null;
        if (this._trackerEl && !this._activeWaypoint) this._trackerEl.style.opacity = '0';
      } else {
        this._activeRobbery.elapsed += safeDt;
        const pct = Math.min(100, Math.round((this._activeRobbery.elapsed / site.duration) * 100));
        if (this._trackerEl) {
          this._trackerEl.style.borderColor = 'rgba(255,82,104,0.85)';
          this._trackerEl.style.opacity = '1';
          this._trackerEl.textContent = `ROBBERY · ${site.label} (${pct}%) · +$${site.payout}`;
        }
        if (this._activeRobbery.elapsed >= site.duration) {
          this._awardCredits(site.payout, `Robbery: ${site.label}`);
          this._robberyCooldowns.set(site.id, site.cooldown);
          window.dispatchEvent(new CustomEvent('vice:robbery-completed', { detail: { label: site.label, payout: site.payout } }));
          this._showDialogue(`ROBBERY COMPLETE! Looted +$${site.payout.toLocaleString('en-US')} from ${site.label}!`, 'rgba(116,255,186,0.9)');
          this._playChime(true);
          this._activeRobbery = null;
          if (this._trackerEl && !this._activeWaypoint) this._trackerEl.style.opacity = '0';
        }
      }
    }

    if (this._rangeSession) {
      this._rangeSession.timeLeft -= safeDt;
      for (const t of this._rangeTargets) {
        if (t.downTimer > 0) {
          t.downTimer -= safeDt;
          if (t.downTimer <= 0) t.grp.visible = true;
        }
        t.phase += safeDt * t.speed;
        t.grp.position.x = t.baseX + Math.sin(t.phase) * 1.4;
        t.grp.position.y = t.baseY + Math.cos(t.phase * 0.8) * 0.25;
      }
      if (this._trackerEl) {
        this._trackerEl.style.borderColor = 'rgba(255,216,107,0.85)';
        this._trackerEl.style.opacity = '1';
        this._trackerEl.textContent = `RANGE · ${Math.ceil(Math.max(0, this._rangeSession.timeLeft))}s · SCORE ${this._rangeSession.score}`;
      }
      if (this._rangeSession.timeLeft <= 0) {
        this._finishShootingRange();
        if (this._trackerEl && !this._activeWaypoint) this._trackerEl.style.opacity = '0';
      }
    }

    let nearRobbery = null;
    let nearRange = false;
    if (playerPos && !this._inVehicle) {
      for (const site of ROBBERY_SITES) {
        const d = Math.hypot(playerPos.x - site.x, playerPos.z - site.z);
        if (d < 4.2 && Math.abs(playerPos.y - site.y) < 3.0) {
          nearRobbery = site;
          break;
        }
      }
      const rd = Math.hypot(playerPos.x - SHOOTING_RANGE_BOOTH.x, playerPos.z - SHOOTING_RANGE_BOOTH.z);
      if (rd < 4.2 && Math.abs(playerPos.y - SHOOTING_RANGE_BOOTH.y) < 3.0) {
        nearRange = true;
      }
    }
    this._nearestRobbery = nearRobbery;
    this._nearRange = nearRange;

    // 1. Animate Real Rocketbox VCPD Beat Officers patrolling routes
    let nearestCop = null;
    let bestCopDist = 3.0;
    for (const cop of this._beatOfficers) {
      if (cop.paused > 0) {
        cop.paused -= safeDt;
        cop.animator.play('idle', { fadeDuration: 0.22, timeScale: 1 });
      } else {
        cop.t += cop.dir * safeDt * 0.08;
        if (cop.t >= 1) { cop.t = 1; cop.dir = -1; }
        if (cop.t <= 0) { cop.t = 0; cop.dir = 1; }
        const cx = THREE.MathUtils.lerp(cop.x0, cop.x1, cop.t);
        const cz = THREE.MathUtils.lerp(cop.z0, cop.z1, cop.t);
        const cy = sampleGroundHeight(cx, cz);
        const yaw = Math.atan2((cop.x1 - cop.x0) * cop.dir, (cop.z1 - cop.z0) * cop.dir);
        cop.root.position.set(cx, cy, cz);
        cop.root.rotation.y = yaw;
        cop.animator.play('walk', { fadeDuration: 0.22, timeScale: 0.95 });
      }
      cop.animator.update(safeDt);

      if (playerPos && !this._inVehicle) {
        const d = Math.hypot(cop.root.position.x - playerPos.x, cop.root.position.z - playerPos.z);
        if (d < bestCopDist && Math.abs(cop.root.position.y - playerPos.y) < 2.2) {
          bestCopDist = d;
          nearestCop = cop;
        }
      }
    }
    this._nearestCop = nearestCop;

    // 2. Animate Real Rocketbox Scheduled Living Workers
    for (const w of this._scheduledWorkers) {
      const t = safeElapsed + w.phase;
      if (w.role === 'dockworker') {
        const nz = w.z + Math.sin(t * 0.45) * 3.2;
        const ny = sampleGroundHeight(w.x, nz);
        w.root.position.set(w.x, ny, nz);
        w.root.rotation.y = Math.cos(t * 0.45) >= 0 ? 0 : Math.PI;
        w.animator.play('walk', { fadeDuration: 0.25, timeScale: 0.9 });
      } else {
        const state = (w.role === 'vendor' || w.role === 'construction') && w.animator.actions.agree
          ? (Math.sin(t * 0.7) > 0.1 ? 'agree' : 'idle')
          : 'idle';
        w.animator.play(state, { fadeDuration: 0.28, timeScale: 1 });
      }
      w.animator.update(safeDt);
    }

    // 3. Nearest living Sidewalk Pedestrian for [H]/[T]/[J]
    const npcs = this.crowdManager?.npcs || [];
    let nearest = null;
    let bestDist = 2.8;

    if (playerPos && !this._inVehicle) {
      for (let i = 0; i < npcs.length; i++) {
        const npc = npcs[i];
        if (!npc?.pivot || !npc.pivot.visible || npc.dead) continue;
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

    if (this._dialogueTimer > 0) {
      this._dialogueTimer -= safeDt;
      if (this._dialogueTimer <= 0 && this._dialogueEl) {
        this._dialogueEl.style.opacity = '0';
      }
    }

    // 4. Active GPS / Job / Task Waypoint Progression
    if (this._activeWaypoint && playerPos && !this._activeRobbery && !this._rangeSession) {
      const wp = this._activeWaypoint;
      const dx = wp.x - playerPos.x;
      const dz = wp.z - playerPos.z;
      const dist = Math.hypot(dx, dz);
      const compass = this._getCompassDirection(dx, dz);

      this._beaconRing.scale.setScalar(1.0 + Math.sin(safeElapsed * 4.0) * 0.12);
      this._beaconBeam.rotation.y = safeElapsed * 0.8;

      if (this._bountyTargetMesh.visible) {
        this._bountyTargetMesh.rotation.y = safeElapsed * 1.4;
        const halo = this._bountyTargetMesh.children[1];
        if (halo) halo.position.y = 2.05 + Math.sin(safeElapsed * 4.0) * 0.16;
      }

      if (this._trackerEl) {
        this._trackerEl.textContent = wp.isTask
          ? `${wp.taskType.toUpperCase()} · ${wp.label} (${Math.round(dist)}m ${compass}) · +$${wp.reward}`
          : `GPS · ${wp.label} (${Math.round(dist)}m ${compass})`;
      }

      if (dist <= 3.8) {
        if (this._activeJob && this._activeJob.stage === 'pickup') {
          const job = this._activeJob.job;
          this._activeJob.stage = 'dropoff';
          this._setWaypoint({
            label: `${job.title}: ${job.dropoff.label}`,
            x: job.dropoff.x,
            y: job.dropoff.y,
            z: job.dropoff.z,
            isTask: true,
            kind: 'job',
            taskType: job.title,
            reward: job.reward,
          });
          this._showDialogue(`PICKUP COMPLETE — Proceed to ${job.dropoff.label} for +$${job.reward}!`, 'rgba(60,242,255,0.88)');
          this._playChime(false);
        } else if (wp.isTask) {
          this._awardCredits(wp.reward, wp.taskType);
          window.dispatchEvent(new CustomEvent('vice:job-completed', { detail: { type: wp.taskType, reward: wp.reward } }));
          const msg = wp.kind === 'bounty'
            ? `BOUNTY NEUTRALIZED · +$${wp.reward} CREDITS`
            : `${wp.taskType.toUpperCase()} COMPLETE · +$${wp.reward} CREDITS`;
          this._showDialogue(msg, 'rgba(71,255,170,0.88)');
          this._playChime(true);
          this._activeJob = null;
          this._setWaypoint(null);
        } else {
          this._showDialogue(`ARRIVED AT ${wp.label.toUpperCase()}`, 'rgba(60,242,255,0.75)');
          this._setWaypoint(null);
        }
      }
    }
  }

  getPrompt() {
    if (this._inVehicle) return null;
    if (this._nearRange && !this._rangeSession) {
      return { key: 'K', text: `SHOOTING RANGE (BEST ${this._rangeHighScore}) · [J] JOBS` };
    }
    if (this._nearestRobbery && !this._activeRobbery) {
      return { key: 'K', text: `ROB ${this._nearestRobbery.label.toUpperCase()} (+$${this._nearestRobbery.payout})` };
    }
    if (this._nearestCop) {
      return { key: 'E', text: `${this._nearestCop.name.toUpperCase()} · [J] JOBS` };
    }
    if (this._nearestNpc && !this._nearestNpc.dead) {
      return { key: 'H/T/J', text: 'HELP · TASK · JOBS' };
    }
    return null;
  }

  dispose() {
    this._disposed = true;
    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', this._onKeyDown);
      window.removeEventListener('mousedown', this._onMouseDownRange);
      window.removeEventListener('vice:credits-changed', this._onCreditsExternal);
    }
    this._clearRangeTargets();
    this._closeModal();
    for (const cop of this._beatOfficers) {
      cop.animator?.dispose?.();
      cop.clone?.dispose?.();
    }
    this._beatOfficers = [];
    for (const w of this._scheduledWorkers) {
      w.animator?.dispose?.();
      w.clone?.dispose?.();
    }
    this._scheduledWorkers = [];
    if (this._audioCtx && this._audioCtx.state !== 'closed') {
      this._audioCtx.close().catch(() => {});
    }
    this._dialogueEl?.remove();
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
