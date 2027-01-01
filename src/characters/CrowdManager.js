import * as THREE from 'three';
import { WORLD } from '../world/WorldLayout.js';
import {
  cloneCharacterRig,
  CharacterAnimator,
  buildSemanticBoneMap,
  isMannequinRig,
  isFemaleCharacterRig,
  preloadRocketboxCast,
  getRocketboxRoleRig,
  registerRocketboxRoleRig,
  retargetMissingClips,
  getCachedMaleDonorRig,
  getCachedFemaleDonorRig,
} from './AutoRigLoader.js';
import { sampleGroundHeight } from './PlayerController.js';
import { NpcInteractionSystem } from '../systems/NpcInteractionSystem.js';

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NPC_TINTS = [
  '#f4f0ec',
  '#f2a6c4',
  '#80e0e8',
  '#f7c58a',
  '#c4b4f0',
  '#96e0b8',
  '#e0b4a8',
  '#9ec4f4',
  '#ff9a8b',
  '#d8e8a8',
  '#7bc4f2',
  '#e6a8d7',
];

const UMBRELLA_CANOPY_COLORS = [
  '#1c2c48',
  '#9e2234',
  '#1e5b4e',
  '#b86e1c',
  '#2c2e38',
  '#2a4d7a',
];

const AMBIENT_CLIP_ALIASES = {
  sit: /(?:^|[^a-z])(sit(?:ting)?(?:_[a-z0-9]+)?|seat(?:ed)?|chair|bench)(?:[^a-z]|$)/i,
  phone: /(?:^|[^a-z])(phone(?:_[a-z0-9]+)?|cell|call(?:ing)?|text(?:ing)?|mobile|smart)(?:[^a-z]|$)/i,
  talk: /(?:^|[^a-z])(talk(?:ing)?(?:_[a-z0-9]+)?|chat|converse|speak|discuss)(?:[^a-z]|$)/i,
  drink: /(?:^|[^a-z])(drink(?:ing)?(?:_[a-z0-9]+)?|sip|beverage|coffee|cup|bar)(?:[^a-z]|$)/i,
  umbrella: /(?:^|[^a-z])(umbrella|rain(?:_?walk)?|parasol|hold_?umbrella)(?:[^a-z]|$)/i,
};

const STORY_NPCS = [
  {
    id: 'lucia',
    displayName: 'Lucia',
    role: 'Partner · Oceanfront',
    x: -14.5,
    z: -10.5,
    yaw: 0.7,
    preferFemale: true,
    roleKey: 'companion_female',
    palette: {
      skin: '#d49572',
      jacket: '#d63e75',
      shirt: '#ffffff',
      pants: '#222b40',
      shoe: '#f2eee8',
      hair: '#1f1410',
      cap: '#d63e75',
      stubbleAmount: 0.0,
    },
  },
  {
    id: 'rafael',
    displayName: 'Rafael',
    role: 'Fixer · Downtown',
    x: -72,
    z: -24,
    yaw: 1.5,
    preferFemale: false,
    roleKey: 'companion_male',
    palette: {
      skin: '#b87652',
      jacket: '#1c2434',
      shirt: '#f4d398',
      pants: '#1a1e29',
      shoe: '#e8e2da',
      hair: '#141110',
      cap: '#1a202c',
      stubbleAmount: 0.75,
    },
  },
  {
    id: 'elena',
    displayName: 'Elena',
    role: 'Informant · Highway Plaza',
    x: -115,
    z: 74,
    yaw: -0.9,
    preferFemale: true,
    roleKey: 'formal_female',
    palette: {
      skin: '#e0ad89',
      jacket: '#2a9d8f',
      shirt: '#f9f6f1',
      pants: '#283142',
      shoe: '#efeae2',
      hair: '#3b2416',
      cap: '#264653',
      stubbleAmount: 0.0,
    },
  },
  {
    id: 'dex',
    displayName: 'Dex',
    role: 'Outrunner · Desert & Trails',
    x: -165,
    z: -110,
    yaw: 0.4,
    preferFemale: false,
    roleKey: 'companion_male',
    palette: {
      skin: '#8b5237',
      jacket: '#c96f38',
      shirt: '#f0eae0',
      pants: '#3a332b',
      shoe: '#26221e',
      hair: '#110e0e',
      cap: '#4a2a16',
      stubbleAmount: 0.85,
    },
  },
  {
    id: 'chef_marco',
    displayName: 'Chef Marco',
    role: '20-Dish Restaurant',
    x: 21.0,
    z: 36.0,
    yaw: -1.57,
    preferFemale: false,
    roleKey: 'construction',
    palette: {
      skin: '#d89d76',
      jacket: '#f7f5f0',
      shirt: '#ffffff',
      pants: '#1f242d',
      shoe: '#1a1c22',
      hair: '#2b1d15',
      cap: '#ffffff',
      stubbleAmount: 0.55,
    },
  },
  {
    id: 'celeb_scarlett',
    displayName: 'Scarlett Vega',
    role: 'Celebrity Movie Star · Premiere',
    x: -175.0,
    z: -6.5,
    yaw: 1.57,
    preferFemale: true,
    roleKey: 'formal_female',
    palette: {
      skin: '#e3b090',
      jacket: '#ff3b84',
      shirt: '#ffe6f0',
      pants: '#ff3b84',
      shoe: '#ffd86b',
      hair: '#301a12',
      cap: '#ff3b84',
      stubbleAmount: 0.0,
    },
  },
  {
    id: 'celeb_dante',
    displayName: 'Dante Sterling',
    role: 'Action Star · Red Carpet',
    x: -175.0,
    z: 6.5,
    yaw: 1.57,
    preferFemale: false,
    roleKey: 'companion_male',
    palette: {
      skin: '#c48660',
      jacket: '#141720',
      shirt: '#ffffff',
      pants: '#141720',
      shoe: '#111318',
      hair: '#16110f',
      cap: '#141720',
      stubbleAmount: 0.65,
    },
  },
];

const AMBIENT_SPOTS = [
  { x: 18.2, z: 32.5, yaw: -1.57, routine: 'sit', zone: 'diner' },
  { x: 18.2, z: 39.2, yaw: -1.57, routine: 'drink', zone: 'diner' },
  { x: 23.0, z: 34.0, yaw: 3.14, routine: 'talk', zone: 'diner' },
  { x: -17.5, z: -18.0, yaw: 0.5, routine: 'drink', zone: 'club' },
  { x: -19.2, z: -16.5, yaw: -2.4, routine: 'dance', zone: 'club' },
  { x: -16.0, z: -14.8, yaw: 1.2, routine: 'talk', zone: 'club' },
  { x: 27.5, z: -22.0, yaw: -1.57, routine: 'sit', zone: 'boardwalk' },
  { x: 27.5, z: 24.0, yaw: -1.57, routine: 'phone', zone: 'boardwalk' },
  { x: -13.5, z: -50.0, yaw: 0.2, routine: 'phone', zone: 'sidewalk' },
  { x: -13.5, z: 50.0, yaw: 2.9, routine: 'talk', zone: 'sidewalk' },
];

/**
 * Living Rocketbox Pedestrian Crowd Manager:
 * - Zero frozen A-posed NPCs (every spawned NPC guarantees hydrated idle/walk/ambient clips and frame-0 mixer update)
 * - Avoids cylinder obstacles AND building AABB `boxObstacles` cleanly
 * - Activates sit_*, phone_*, talk, drink, and detailed 8-ribbed handheld umbrellas during rain
 * - Restores patched `onBeforeRender` callbacks cleanly on upgrade & dispose
 * - Zero female facial stubble shaders or meshes
 * - Yields to traffic cars & active VCPD sirens, flees gunfire, and protects Story NPCs
 */
export class CrowdManager {
  constructor(
    scene,
    obstacles = [],
    { count = 30, enableInteractions = true, onCreditsChange = null, boxObstacles = null } = {}
  ) {
    this.scene = scene;
    this.obstacles = obstacles;
    this.boxObstacles = boxObstacles || [];
    this.targetCount = count;
    this.npcs = [];
    this.storyNpcs = [];
    this.baseRigs = [];
    this.group = new THREE.Group();
    this.group.name = 'LivingPedestrianCrowd';
    this.scene.add(this.group);

    this.spatialGrid = new Map();
    this.cellSize = 5.0;
    this._tmpA = new THREE.Vector3();
    this._vF = new THREE.Vector3();
    this._vR = new THREE.Vector3();
    this._vU = new THREE.Vector3();
    this._vPosA = new THREE.Vector3();
    this._vPosB = new THREE.Vector3();
    this._vDirCur = new THREE.Vector3();
    this._vDirDst = new THREE.Vector3();
    this._vTarget = new THREE.Vector3();
    this._qDelta = new THREE.Quaternion();
    this._qCurW = new THREE.Quaternion();
    this._qParentW = new THREE.Quaternion();
    this._qTargetL = new THREE.Quaternion();

    this._elapsed = 0;
    this._lastGunshotPos = null;
    this._gunfirePanicTimer = 0;
    this._isRaining = typeof window !== 'undefined' ? Boolean(window.__isRaining) : false;

    this._sharedPropMats = {
      phoneBody: new THREE.MeshStandardMaterial({ color: '#141820', roughness: 0.4, metalness: 0.5 }),
      phoneScreen: new THREE.MeshBasicMaterial({ color: '#58b4ff' }),
      cup: new THREE.MeshStandardMaterial({ color: '#f2ece1', roughness: 0.55 }),
      drinkFill: new THREE.MeshStandardMaterial({ color: '#6b3b1e', roughness: 0.2 }),
      umbrellaPole: new THREE.MeshStandardMaterial({ color: '#b4bcc8', roughness: 0.28, metalness: 0.85 }),
      umbrellaHandle: new THREE.MeshStandardMaterial({ color: '#3b2416', roughness: 0.5, metalness: 0.1 }),
      umbrellaRib: new THREE.MeshStandardMaterial({ color: '#1f242c', roughness: 0.4, metalness: 0.78 }),
      umbrellaLining: new THREE.MeshStandardMaterial({ color: '#12161e', roughness: 0.85, side: THREE.BackSide }),
      umbrellaCanopies: UMBRELLA_CANOPY_COLORS.map(
        (col) => new THREE.MeshStandardMaterial({ color: col, roughness: 0.62, metalness: 0.04, side: THREE.FrontSide })
      ),
    };
    this._sharedPropGeos = {
      phoneBody: new THREE.BoxGeometry(0.075, 0.145, 0.012),
      phoneScreen: new THREE.PlaneGeometry(0.064, 0.125),
      cup: new THREE.CylinderGeometry(0.038, 0.03, 0.105, 8),
      drinkFill: new THREE.CylinderGeometry(0.034, 0.034, 0.015, 8),
      umbrellaPole: new THREE.CylinderGeometry(0.01, 0.01, 0.88, 8),
      umbrellaHandleGrip: new THREE.CylinderGeometry(0.015, 0.015, 0.11, 8),
      umbrellaHook: new THREE.TorusGeometry(0.026, 0.012, 6, 10, Math.PI),
      umbrellaTip: new THREE.ConeGeometry(0.012, 0.065, 8),
      umbrellaRunner: new THREE.CylinderGeometry(0.018, 0.018, 0.035, 8),
      umbrellaCanopy: new THREE.ConeGeometry(0.6, 0.21, 8, 1, true),
      umbrellaInnerLining: new THREE.ConeGeometry(0.592, 0.205, 8, 1, true),
      umbrellaRib: new THREE.BoxGeometry(0.01, 0.01, 0.635),
      umbrellaRibTip: new THREE.SphereGeometry(0.013, 6, 5),
      umbrellaStrut: new THREE.BoxGeometry(0.007, 0.007, 0.28),
    };

    this._onGunfire = (e) => {
      const pos = e?.detail?.position;
      if (pos) {
        this._lastGunshotPos = new THREE.Vector3(pos.x, pos.y || 0, pos.z);
        this._gunfirePanicTimer = 7.5;
      }
    };
    this._onWeatherChange = (e) => {
      const d = e?.detail;
      if (!d) return;
      if (typeof d.raining === 'boolean') {
        this._isRaining = d.raining;
      } else if (typeof d.isRaining === 'boolean') {
        this._isRaining = d.isRaining;
      } else if (typeof d.weather === 'string') {
        this._isRaining = /rain|storm|drizzle|shower/i.test(d.weather);
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('vice:gunfire', this._onGunfire);
      window.addEventListener('vice:weather-change', this._onWeatherChange);
      window.__crowdManager = this;
    }

    this.interaction = enableInteractions
      ? new NpcInteractionSystem(this.scene, this, { onCreditsChange })
      : null;
  }

  reportGunfire(pos) {
    if (!pos) return;
    this._lastGunshotPos = pos.clone ? pos.clone() : new THREE.Vector3(pos.x, pos.y || 0, pos.z);
    this._gunfirePanicTimer = 7.5;
  }

  _ensureTemplateHasClips(template) {
    if (!template || !template.hasSkeleton) return;
    if (template.clips?.idle && template.clips?.walk) return;

    const isFemale = isFemaleCharacterRig(template);
    const donorPool = this.baseRigs || [];
    const donor =
      (isFemale ? getCachedFemaleDonorRig() : getCachedMaleDonorRig()) ||
      donorPool.find((r) => r !== template && r.clips?.idle && r.clips?.walk && isFemaleCharacterRig(r) === isFemale) ||
      donorPool.find((r) => r !== template && r.clips?.idle && r.clips?.walk) ||
      getCachedMaleDonorRig() ||
      getCachedFemaleDonorRig();

    if (donor && donor !== template && donor.clips?.idle) {
      retargetMissingClips(template, donor, [
        'idle', 'walk', 'run', 'agree', 'dance', 'sit', 'phone', 'talk', 'drink', 'umbrella',
      ]);
    }
  }

  _registerAmbientClips(animator, template) {
    if (!animator) return;
    const rawList = template?.rawClips || [];
    const hipName = template?.boneMap?.hips?.name || null;

    for (const clip of rawList) {
      if (!clip) continue;
      const raw = String(clip.name || '');
      const norm = raw.replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/[|.\-\s]+/g, '_');
      for (const [state, regex] of Object.entries(AMBIENT_CLIP_ALIASES)) {
        if (!animator.actions[state] && (regex.test(raw) || regex.test(norm))) {
          const copy = clip.clone();
          copy.name = state;
          if (hipName) {
            for (const tr of copy.tracks) {
              if (tr.name.toLowerCase().includes(`${hipName.toLowerCase()}.position`) && tr.values.length >= 3) {
                const bx = tr.values[0];
                const bz = tr.values[2];
                for (let k = 0; k < tr.values.length; k += 3) {
                  tr.values[k] = bx;
                  tr.values[k + 2] = bz;
                }
              }
            }
          }
          const action = animator.mixer.clipAction(copy);
          action.enabled = true;
          action.setLoop(THREE.LoopRepeat, Infinity);
          animator.actions[state] = action;
        }
      }
    }
  }

  _buildDetailedRibbedUmbrella(npcIndex, scaleInv) {
    const umbrella = new THREE.Group();
    umbrella.name = 'HandheldRibbedUmbrella';

    const grip = new THREE.Mesh(this._sharedPropGeos.umbrellaHandleGrip, this._sharedPropMats.umbrellaHandle);
    grip.position.y = -0.02;
    const hook = new THREE.Mesh(this._sharedPropGeos.umbrellaHook, this._sharedPropMats.umbrellaHandle);
    hook.rotation.z = Math.PI;
    hook.position.set(0.026, -0.075, 0);

    const pole = new THREE.Mesh(this._sharedPropGeos.umbrellaPole, this._sharedPropMats.umbrellaPole);
    pole.position.y = 0.43;
    const runner = new THREE.Mesh(this._sharedPropGeos.umbrellaRunner, this._sharedPropMats.umbrellaRib);
    runner.position.y = 0.62;
    const tip = new THREE.Mesh(this._sharedPropGeos.umbrellaTip, this._sharedPropMats.umbrellaPole);
    tip.position.y = 0.90;

    const canopyMat = this._sharedPropMats.umbrellaCanopies[npcIndex % this._sharedPropMats.umbrellaCanopies.length];
    const canopy = new THREE.Mesh(this._sharedPropGeos.umbrellaCanopy, canopyMat);
    canopy.position.y = 0.785;
    canopy.castShadow = true;

    const lining = new THREE.Mesh(this._sharedPropGeos.umbrellaInnerLining, this._sharedPropMats.umbrellaLining);
    lining.position.y = 0.783;

    const ribsGroup = new THREE.Group();
    const ribCount = 8;
    const apexY = 0.885;
    const rimY = 0.68;
    const rimR = 0.595;
    const slopePitch = Math.atan2(apexY - rimY, rimR);

    for (let r = 0; r < ribCount; r++) {
      const ang = (r / ribCount) * Math.PI * 2 + Math.PI / 8;
      const ribArm = new THREE.Group();
      ribArm.rotation.y = ang;

      const rib = new THREE.Mesh(this._sharedPropGeos.umbrellaRib, this._sharedPropMats.umbrellaRib);
      rib.position.set(0, (apexY + rimY) * 0.5 - 0.004, rimR * 0.5);
      rib.rotation.x = slopePitch;

      const ribTip = new THREE.Mesh(this._sharedPropGeos.umbrellaRibTip, this._sharedPropMats.umbrellaPole);
      ribTip.position.set(0, rimY - 0.006, rimR);

      const strut = new THREE.Mesh(this._sharedPropGeos.umbrellaStrut, this._sharedPropMats.umbrellaRib);
      strut.position.set(0, 0.70, 0.14);
      strut.rotation.x = -0.58;

      ribArm.add(rib, ribTip, strut);
      ribsGroup.add(ribArm);
    }

    umbrella.add(grip, hook, pole, runner, tip, canopy, lining, ribsGroup);
    umbrella.scale.setScalar(scaleInv);
    umbrella.position.set(0, 0.05 * scaleInv, 0.035 * scaleInv);
    umbrella.rotation.x = -0.32;
    umbrella.visible = false;
    return umbrella;
  }

  _restoreAmbientRenderHook(npc) {
    const hook = npc?._ambientRenderHook;
    if (!hook) return;
    if (hook.sm) {
      hook.sm.onBeforeRender = hook.prev || (() => {});
    }
    npc._ambientRenderHook = null;
  }

  _attachNpcAmbientProps(npc) {
    if (!npc?.pivot) return;
    this._restoreAmbientRenderHook(npc);
    const bm = npc.clone?.boneMap || buildSemanticBoneMap(npc.pivot).boneMap;
    npc.boneMap = bm;
    const rHand = bm?.rightHand || bm?.rightLowerArm;
    if (!rHand) return;

    const scaleInv = 1 / Math.max(0.01, npc.pivot.children[0]?.scale?.y || 1);

    const phone = new THREE.Group();
    const pBody = new THREE.Mesh(this._sharedPropGeos.phoneBody, this._sharedPropMats.phoneBody);
    const pScr = new THREE.Mesh(this._sharedPropGeos.phoneScreen, this._sharedPropMats.phoneScreen);
    pScr.position.z = 0.0065;
    phone.add(pBody, pScr);
    phone.scale.setScalar(scaleInv);
    phone.position.set(0, 0.045 * scaleInv, 0.025 * scaleInv);
    phone.visible = false;

    const drink = new THREE.Group();
    const cup = new THREE.Mesh(this._sharedPropGeos.cup, this._sharedPropMats.cup);
    const fill = new THREE.Mesh(this._sharedPropGeos.drinkFill, this._sharedPropMats.drinkFill);
    fill.position.y = 0.045;
    drink.add(cup, fill);
    drink.scale.setScalar(scaleInv);
    drink.position.set(0, 0.055 * scaleInv, 0.03 * scaleInv);
    drink.visible = false;

    const umbrella = this._buildDetailedRibbedUmbrella(npc.id || 0, scaleInv);

    rHand.add(phone, drink, umbrella);
    npc.ambientProps = { phone, drink, umbrella };

    const sm = npc.clone?.model ? this._findPrimarySkinnedMesh(npc.clone.model) : null;
    if (sm) {
      const prev = sm.onBeforeRender;
      const self = this;
      npc._ambientRenderHook = { sm, prev };
      sm.onBeforeRender = function (...args) {
        if (!npc.dead && npc.pivot.visible) {
          self._applyAmbientRoutineOverlay(npc);
        }
        if (typeof prev === 'function') prev.apply(this, args);
      };
    }
  }

  _findPrimarySkinnedMesh(root) {
    let found = null;
    root.traverse((o) => {
      if (o.isSkinnedMesh && o.visible && !found) found = o;
    });
    return found;
  }

  _getBasis(pivot) {
    const q = pivot.quaternion;
    this._vF.set(0, 0, 1).applyQuaternion(q).normalize();
    this._vU.set(0, 1, 0).applyQuaternion(q).normalize();
    this._vR.set(-1, 0, 0).applyQuaternion(q).normalize();
  }

  _composeDir(f, r, u, out = this._vTarget) {
    return out
      .set(0, 0, 0)
      .addScaledVector(this._vF, f)
      .addScaledVector(this._vR, r)
      .addScaledVector(this._vU, u)
      .normalize();
  }

  _aimBoneToward(bone, childBone, targetWorldDir, blend = 1.0) {
    if (!bone || !childBone) return;
    bone.updateMatrixWorld(true);
    childBone.updateMatrixWorld(true);

    bone.getWorldPosition(this._vPosA);
    childBone.getWorldPosition(this._vPosB);

    this._vDirCur.subVectors(this._vPosB, this._vPosA);
    if (this._vDirCur.lengthSq() < 1e-6) return;
    this._vDirCur.normalize();

    this._vDirDst.copy(targetWorldDir).normalize();
    this._qDelta.setFromUnitVectors(this._vDirCur, this._vDirDst);

    bone.getWorldQuaternion(this._qCurW);
    this._qTargetL.copy(this._qDelta).multiply(this._qCurW);

    if (bone.parent) {
      bone.parent.getWorldQuaternion(this._qParentW);
      this._qTargetL.premultiply(this._qParentW.invert());
    }
    this._qTargetL.normalize();

    if (blend < 0.999) {
      bone.quaternion.slerp(this._qTargetL, Math.min(1, blend));
    } else {
      bone.quaternion.copy(this._qTargetL);
    }
    bone.updateMatrixWorld(true);
  }

  _applyAmbientRoutineOverlay(npc) {
    const bm = npc.boneMap;
    if (!bm) return;

    const props = npc.ambientProps;
    const activeRoutine = npc.fleeTimer > 0
      ? 'flee'
      : this._isRaining && !npc.isStoryNpc
        ? 'umbrella'
        : npc.activeRoutineState;

    if (props) {
      props.phone.visible = activeRoutine === 'phone';
      props.drink.visible = activeRoutine === 'drink';
      props.umbrella.visible = activeRoutine === 'umbrella';
    }

    if (!activeRoutine || activeRoutine === 'flee' || activeRoutine === 'walk' || activeRoutine === 'idle') {
      return;
    }

    if (npc.animator?.activeState === activeRoutine && npc.animator.actions[activeRoutine]) {
      return;
    }

    npc.pivot.updateMatrixWorld(true);
    this._getBasis(npc.pivot);
    const t = this._elapsed + npc.id * 1.13;

    if (activeRoutine === 'umbrella') {
      this._aimBoneToward(bm.rightUpperArm, bm.rightLowerArm, this._composeDir(0.55, 0.25, -0.78), 0.88);
      this._aimBoneToward(bm.rightLowerArm, bm.rightHand, this._composeDir(0.58, -0.1, 0.78), 0.92);
      return;
    }

    if (activeRoutine === 'phone') {
      this._aimBoneToward(bm.rightUpperArm, bm.rightLowerArm, this._composeDir(0.42, 0.22, -0.86), 0.9);
      this._aimBoneToward(bm.rightLowerArm, bm.rightHand, this._composeDir(0.75, -0.22, 0.56), 0.92);
      if (bm.neck && bm.head) {
        this._aimBoneToward(bm.neck, bm.head, this._composeDir(0.28, -0.05, 0.95), 0.65);
      }
      return;
    }

    if (activeRoutine === 'drink') {
      const sip = 0.5 + 0.5 * Math.sin(t * 1.4);
      this._aimBoneToward(bm.rightUpperArm, bm.rightLowerArm, this._composeDir(0.48, 0.24, -0.82), 0.88);
      this._aimBoneToward(bm.rightLowerArm, bm.rightHand, this._composeDir(0.55 + sip * 0.12, -0.25, 0.55 + sip * 0.35), 0.9);
      return;
    }

    if (activeRoutine === 'talk') {
      const g1 = Math.sin(t * 3.1) * 0.22;
      const g2 = Math.cos(t * 2.4) * 0.18;
      this._aimBoneToward(bm.rightUpperArm, bm.rightLowerArm, this._composeDir(0.44, 0.28, -0.82), 0.78);
      this._aimBoneToward(bm.rightLowerArm, bm.rightHand, this._composeDir(0.76, -0.18 + g1, 0.32 + g2), 0.82);
      this._aimBoneToward(bm.leftUpperArm, bm.leftLowerArm, this._composeDir(0.36, -0.28, -0.86), 0.72);
      this._aimBoneToward(bm.leftLowerArm, bm.leftHand, this._composeDir(0.72, 0.22 - g2, 0.28 + g1), 0.78);
      if (bm.neck && bm.head) {
        this._aimBoneToward(bm.neck, bm.head, this._composeDir(0.08, g1 * 0.45, 0.99), 0.45);
      }
      return;
    }

    if (activeRoutine === 'sit') {
      if (bm.hips && npc.pivot.userData?._restPose?.has(bm.hips)) {
        const restHipY = npc.pivot.userData._restPose.get(bm.hips).position.y;
        const scaleInv = 1 / Math.max(0.01, npc.pivot.children[0]?.scale?.y || 1);
        bm.hips.position.y = restHipY - 0.42 * scaleInv;
        bm.hips.updateMatrixWorld(true);
      }
      this._aimBoneToward(bm.leftUpperLeg, bm.leftLowerLeg, this._composeDir(0.92, -0.12, 0.15), 0.9);
      this._aimBoneToward(bm.rightUpperLeg, bm.rightLowerLeg, this._composeDir(0.92, 0.12, 0.15), 0.9);
      this._aimBoneToward(bm.leftLowerLeg, bm.leftFoot, this._composeDir(0.18, -0.06, -0.96), 0.9);
      this._aimBoneToward(bm.rightLowerLeg, bm.rightFoot, this._composeDir(0.18, 0.06, -0.96), 0.9);
      this._aimBoneToward(bm.leftUpperArm, bm.leftLowerArm, this._composeDir(0.45, -0.25, -0.82), 0.75);
      this._aimBoneToward(bm.rightUpperArm, bm.rightLowerArm, this._composeDir(0.45, 0.25, -0.82), 0.75);
    }
  }

  _createRegionRoute(routeIndex) {
    const westX = WORLD.westWalkX;
    const eastX = WORLD.eastWalkX;
    const bwX = WORLD.boardwalkWalkX;
    const minX = (WORLD.bounds?.minX ?? -260) + 12;
    const minZ = (WORLD.bounds?.minZ ?? -260) + 12;
    const maxZ = (WORLD.bounds?.maxZ ?? 260) - 12;

    switch (routeIndex % 7) {
      case 0:
        return [
          { x: bwX, z: -96, isCrosswalk: false },
          { x: bwX, z: 96, isCrosswalk: false },
          { x: eastX + 1.1, z: 88, isCrosswalk: false },
          { x: eastX + 1.1, z: -88, isCrosswalk: false },
        ];
      case 1:
        return [
          { x: westX, z: -56, isCrosswalk: true },
          { x: eastX, z: -56, isCrosswalk: true },
          { x: eastX, z: 0, isCrosswalk: true },
          { x: westX, z: 0, isCrosswalk: true },
        ];
      case 2:
        return [
          { x: westX - 42, z: -72, isCrosswalk: false },
          { x: westX - 42, z: 72, isCrosswalk: false },
          { x: westX - 78, z: 72, isCrosswalk: false },
          { x: westX - 78, z: -72, isCrosswalk: false },
        ];
      case 3:
        return [
          { x: Math.max(minX, -135), z: Math.min(maxZ, 128), isCrosswalk: false },
          { x: eastX - 8, z: Math.min(maxZ, 128), isCrosswalk: false },
          { x: eastX - 8, z: Math.min(maxZ, 168), isCrosswalk: false },
          { x: Math.max(minX, -135), z: Math.min(maxZ, 168), isCrosswalk: false },
        ];
      case 4:
        return [
          { x: Math.max(minX, -195), z: Math.max(minZ, -175), isCrosswalk: false },
          { x: Math.max(minX, -145), z: Math.max(minZ, -140), isCrosswalk: false },
          { x: Math.max(minX, -170), z: Math.max(minZ, -95), isCrosswalk: false },
          { x: Math.max(minX, -210), z: Math.max(minZ, -135), isCrosswalk: false },
        ];
      case 5:
        return [
          { x: Math.max(minX, -205), z: 25, isCrosswalk: false },
          { x: Math.max(minX, -165), z: 75, isCrosswalk: false },
          { x: Math.max(minX, -195), z: 125, isCrosswalk: false },
          { x: Math.max(minX, -225), z: 68, isCrosswalk: false },
        ];
      default:
        return [
          { x: westX, z: 0, isCrosswalk: true },
          { x: eastX, z: 0, isCrosswalk: true },
          { x: eastX, z: 56, isCrosswalk: true },
          { x: westX, z: 56, isCrosswalk: true },
        ];
    }
  }

  _clampToBounds(x, z) {
    const minX = (WORLD.bounds?.minX ?? -260) + 2;
    const maxX = Math.min(WORLD.bounds?.maxX ?? 60, 60);
    const minZ = (WORLD.bounds?.minZ ?? -260) + 2;
    const maxZ = (WORLD.bounds?.maxZ ?? 260) - 2;
    return {
      x: THREE.MathUtils.clamp(x, minX, maxX),
      z: THREE.MathUtils.clamp(z, minZ, maxZ),
    };
  }

  hideStoryNpc(storyId) {
    for (const s of this.storyNpcs) {
      if (s.storyId === storyId && s.pivot) {
        s.pivot.visible = false;
        s.hiddenBySwitch = true;
      }
    }
  }

  _pickRoleForPedestrian(index, crowdTemplates) {
    const roleCycle = [
      'companion_female',
      'companion_male',
      'formal_female',
      'construction',
      'police_male',
      'police_female',
    ];
    const roleKey = roleCycle[index % roleCycle.length];
    const roleRig = getRocketboxRoleRig(roleKey);
    if (roleRig) return { template: roleRig, roleKey };
    return {
      template: crowdTemplates[index % crowdTemplates.length],
      roleKey: `crowd_${index % crowdTemplates.length}`,
    };
  }

  _upgradePedestrianWithCast(npc, newRig, roleKey) {
    if (!npc || !newRig || !newRig.hasSkeleton) return;
    this._ensureTemplateHasClips(newRig);
    this._restoreAmbientRenderHook(npc);

    const oldPos = npc.pivot.position.clone();
    const oldYaw = npc.yaw;
    const oldScale = npc.pivot.scale.y || 1;
    const tintHex = NPC_TINTS[npc.id % NPC_TINTS.length];

    const clone = cloneCharacterRig(newRig, {
      colorTint: /police|construction/i.test(roleKey) ? null : new THREE.Color(tintHex),
      tintFilter: (matName) => !/joint|skin|eye|hair/i.test(matName),
      roleKey,
      paletteSlot: npc.id,
      attachAccessories: !/police|construction|formal/i.test(roleKey),
    });

    clone.pivot.position.copy(oldPos);
    clone.pivot.rotation.y = oldYaw;
    clone.pivot.scale.setScalar(oldScale);
    clone.pivot.name = `NPC_${npc.id}_${newRig.name}`;

    this.group.remove(npc.pivot);
    npc.animator?.dispose();
    npc.clone?.dispose();
    this.group.add(clone.pivot);

    const animator = new CharacterAnimator(clone.pivot, clone.clips);
    this._registerAmbientClips(animator, newRig);
    animator.play(npc.speed > 0.45 ? 'walk' : 'idle', { fadeDuration: 0, timeScale: Math.max(0.7, npc.baseSpeed / 1.65) });
    animator.randomizePhase();
    animator.update(0.016);

    npc.clone = clone;
    npc.pivot = clone.pivot;
    npc.animator = animator;
    npc.roleKey = roleKey;
    this._attachNpcAmbientProps(npc);
  }

  populate(baseRigs) {
    const validRigs = (baseRigs || []).filter((r) => r && r.hasSkeleton && !isMannequinRig(r));
    for (const r of validRigs) {
      registerRocketboxRoleRig(r);
    }
    this.baseRigs = validRigs;

    if (validRigs.length === 0) {
      console.warn('[CrowdManager] No real Rocketbox/human rigged character GLBs available for crowd.');
      return;
    }

    for (const r of validRigs) {
      this._ensureTemplateHasClips(r);
    }

    const nonProtagonist = validRigs.filter((r) => !/protagonist_male|marcus/i.test(r.name || ''));
    const crowdTemplates = nonProtagonist.length > 0 ? nonProtagonist : validRigs;
    const femaleTemplates = validRigs.filter((r) => /female|woman|girl|lucia|michelle|formal_female/i.test(`${r.name} ${r.url}`));
    const maleTemplates = crowdTemplates.filter((r) => !/female|woman|girl|lucia|michelle|formal_female/i.test(`${r.name} ${r.url}`));

    const rand = mulberry32(9001);

    for (let s = 0; s < STORY_NPCS.length; s++) {
      const spec = STORY_NPCS[s];
      const roleRig = spec.roleKey ? getRocketboxRoleRig(spec.roleKey) : null;
      const tplList = spec.preferFemale
        ? (femaleTemplates.length > 0 ? femaleTemplates : crowdTemplates)
        : (maleTemplates.length > 0 ? maleTemplates : crowdTemplates);
      const template = roleRig || tplList[s % tplList.length];
      this._ensureTemplateHasClips(template);

      const clone = cloneCharacterRig(template, {
        allowProtagonistClone: spec.id === 'lucia' || spec.id.startsWith('celeb_'),
        customPalette: spec.palette,
        attachAccessories: false,
        roleKey: `story_${spec.id}`,
      });

      const clamped = this._clampToBounds(spec.x, spec.z);
      const sy = sampleGroundHeight(clamped.x, clamped.z);
      clone.pivot.position.set(clamped.x, sy, clamped.z);
      clone.pivot.rotation.y = spec.yaw;
      clone.pivot.name = `StoryNPC_${spec.displayName}`;
      this.group.add(clone.pivot);

      const animator = new CharacterAnimator(clone.pivot, clone.clips);
      this._registerAmbientClips(animator, template);
      const startAnim = spec.id.startsWith('celeb_') && animator.actions.agree
        ? 'agree'
        : (animator.actions.idle ? 'idle' : Object.keys(animator.actions)[0]);
      if (startAnim) {
        animator.play(startAnim, { fadeDuration: 0, timeScale: 1 });
        animator.randomizePhase();
        animator.update(0.016);
      }

      const storyEntry = {
        id: 1000 + s,
        storyId: spec.id,
        displayName: spec.displayName,
        role: spec.role,
        isStoryNpc: true,
        protected: true,
        isCelebrity: spec.id.startsWith('celeb_'),
        clone,
        pivot: clone.pivot,
        animator,
        route: [
          { x: clamped.x, z: clamped.z, isCrosswalk: false },
          { x: clamped.x + 1.8, z: clamped.z + 1.2, isCrosswalk: false },
        ],
        waypointIdx: 0,
        yaw: spec.yaw,
        baseSpeed: 0,
        speed: 0,
        hp: 250,
        maxHp: 250,
        dead: false,
        waiting: false,
        fleeTimer: 0,
        ambientRoutine: spec.id === 'chef_marco' ? 'talk' : null,
        activeRoutineState: spec.id === 'chef_marco' ? 'talk' : 'idle',
        routineTimer: 4 + rand() * 5,
        avoidOffset: new THREE.Vector3(),
        animAccum: 0,
        pausedTimer: 999999,
      };
      this._attachNpcAmbientProps(storyEntry);
      this.storyNpcs.push(storyEntry);
      this.npcs.push(storyEntry);
    }

    const ambientModes = ['phone', 'talk', 'drink', 'walk', 'walk'];

    for (let i = 0; i < this.targetCount; i++) {
      const { template, roleKey } = this._pickRoleForPedestrian(i, crowdTemplates);
      this._ensureTemplateHasClips(template);

      const tintHex = NPC_TINTS[i % NPC_TINTS.length];
      const isUniformed = /police|construction/i.test(roleKey);

      const clone = cloneCharacterRig(template, {
        colorTint: isUniformed ? null : new THREE.Color(tintHex),
        tintFilter: (matName) => !/joint|skin|eye|hair/i.test(matName),
        roleKey,
        paletteSlot: i,
        attachAccessories: !isUniformed && !/formal/i.test(roleKey),
      });

      const heightScale = 0.94 + (i % 5) * 0.03;
      clone.pivot.scale.setScalar(heightScale);

      const spot = i < AMBIENT_SPOTS.length ? AMBIENT_SPOTS[i] : null;
      const route = spot
        ? [{ x: spot.x, z: spot.z, isCrosswalk: false }, { x: spot.x + 0.05, z: spot.z + 0.05, isCrosswalk: false }]
        : this._createRegionRoute(i);
      const startWpIdx = i % route.length;
      const nextWpIdx = (startWpIdx + 1) % route.length;
      const a = route[startWpIdx];
      const b = route[nextWpIdx];
      const frac = spot ? 0 : 0.1 + rand() * 0.8;

      const rawX = spot ? spot.x : THREE.MathUtils.lerp(a.x, b.x, frac) + (rand() - 0.5) * 0.9;
      const rawZ = spot ? spot.z : THREE.MathUtils.lerp(a.z, b.z, frac) + (rand() - 0.5) * 0.9;
      const clamped = this._clampToBounds(rawX, rawZ);
      const sy = sampleGroundHeight(clamped.x, clamped.z);

      clone.pivot.position.set(clamped.x, sy, clamped.z);
      const yaw = spot ? spot.yaw : Math.atan2(b.x - a.x, b.z - a.z);
      clone.pivot.rotation.y = yaw;
      clone.pivot.name = `NPC_${i}_${template.name}`;
      this.group.add(clone.pivot);

      const animator = new CharacterAnimator(clone.pivot, clone.clips);
      this._registerAmbientClips(animator, template);
      const baseSpeed = spot ? 0 : (1.25 + rand() * 0.95);
      const initialRoutine = spot ? spot.routine : ambientModes[i % ambientModes.length];
      const startClip = baseSpeed > 0
        ? 'walk'
        : (animator.actions[initialRoutine] ? initialRoutine : 'idle');
      animator.play(startClip, {
        fadeDuration: 0,
        timeScale: baseSpeed > 0 ? baseSpeed / 1.65 : 1,
      });
      animator.randomizePhase();
      animator.update(0.016);

      const npcEntry = {
        id: i,
        isStoryNpc: false,
        roleKey,
        clone,
        pivot: clone.pivot,
        animator,
        route,
        waypointIdx: nextWpIdx,
        yaw,
        baseSpeed,
        speed: baseSpeed,
        hp: 100,
        maxHp: 100,
        dead: false,
        waiting: false,
        isStationaryAmbient: Boolean(spot),
        ambientRoutine: initialRoutine,
        activeRoutineState: spot ? spot.routine : (initialRoutine === 'phone' ? 'phone' : 'walk'),
        routineTimer: 3.5 + rand() * 6.5,
        fleeTimer: 0,
        fleeOrigin: new THREE.Vector3(),
        avoidOffset: new THREE.Vector3(),
        animAccum: rand() * 0.05,
        pausedTimer: 0,
      };
      this._attachNpcAmbientProps(npcEntry);
      this.npcs.push(npcEntry);
    }

    preloadRocketboxCast().then((castMap) => {
      if (!castMap || this.npcs.length === 0) return;
      for (const r of castMap.values()) {
        if (!this.baseRigs.includes(r)) this.baseRigs.push(r);
      }
      const roleCycle = [
        'companion_female',
        'companion_male',
        'formal_female',
        'construction',
        'police_male',
        'police_female',
      ];
      for (const npc of this.npcs) {
        if (npc.isStoryNpc) continue;
        const desiredRole = roleCycle[npc.id % roleCycle.length];
        const rig = castMap.get(desiredRole);
        if (rig && npc.roleKey !== desiredRole) {
          this._upgradePedestrianWithCast(npc, rig, desiredRole);
        } else if (npc.animator && Object.keys(npc.animator.actions).length === 0) {
          const donor = getCachedMaleDonorRig() || getCachedFemaleDonorRig();
          if (donor) {
            this._upgradePedestrianWithCast(npc, donor, npc.roleKey || desiredRole);
          }
        }
      }
    }).catch(() => {});
  }

  _gridKey(cx, cz) {
    return `${cx},${cz}`;
  }

  _rebuildSpatialGrid() {
    this.spatialGrid.clear();
    for (let i = 0; i < this.npcs.length; i++) {
      if (!this.npcs[i]?.pivot?.visible) continue;
      const p = this.npcs[i].pivot.position;
      const cx = Math.floor(p.x / this.cellSize);
      const cz = Math.floor(p.z / this.cellSize);
      const k = this._gridKey(cx, cz);
      let bucket = this.spatialGrid.get(k);
      if (!bucket) {
        bucket = [];
        this.spatialGrid.set(k, bucket);
      }
      bucket.push(this.npcs[i]);
    }
  }

  _avoidBoxObstacles(pos, vx, vz, applyPush = false) {
    const boxes = this.boxObstacles;
    if (!boxes || boxes.length === 0) return { vx, vz };
    const charR = 0.42;
    const steerR = 1.1;
    let outVx = vx;
    let outVz = vz;

    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      if (!b) continue;
      const minY = b.minY ?? -2;
      const maxY = b.maxY ?? 24;
      if (pos.y + 1.6 < minY || pos.y > maxY + 0.05) continue;

      const cx = THREE.MathUtils.clamp(pos.x, b.minX, b.maxX);
      const cz = THREE.MathUtils.clamp(pos.z, b.minZ, b.maxZ);
      const dx = pos.x - cx;
      const dz = pos.z - cz;
      const d2 = dx * dx + dz * dz;

      if (d2 === 0 && applyPush) {
        const dLeft = pos.x - b.minX;
        const dRight = b.maxX - pos.x;
        const dTop = pos.z - b.minZ;
        const dBot = b.maxZ - pos.z;
        const m = Math.min(dLeft, dRight, dTop, dBot);
        if (m === dLeft) pos.x = b.minX - charR;
        else if (m === dRight) pos.x = b.maxX + charR;
        else if (m === dTop) pos.z = b.minZ - charR;
        else pos.z = b.maxZ + charR;
      } else if (d2 < steerR * steerR && d2 > 0) {
        const d = Math.sqrt(d2);
        const nx = dx / d;
        const nz = dz / d;

        if (applyPush && d < charR) {
          pos.x = cx + nx * charR;
          pos.z = cz + nz * charR;
        }

        const weight = (steerR - d) / steerR;
        outVx += nx * weight * 2.2;
        outVz += nz * weight * 2.2;
      }
    }
    return { vx: outVx, vz: outVz };
  }

  update(
    dt,
    {
      crosswalkGreen = true,
      playerPos = null,
      cameraPos = null,
      carPos = null,
      inVehicle = false,
      extraObstacles = null,
      boxObstacles = null,
      isRaining = null,
      trafficVehicles = null,
      policeCruisers = null,
      sirensActive = null,
      gunfirePos = null,
    } = {}
  ) {
    if (boxObstacles) this.boxObstacles = boxObstacles;
    const safeDt = Math.min(Math.max(dt || 0.016, 0.001), 0.05);
    this._elapsed += safeDt;
    if (this.npcs.length === 0) return;

    if (typeof isRaining === 'boolean') {
      this._isRaining = isRaining;
    } else if (typeof window !== 'undefined' && typeof window.__isRaining === 'boolean') {
      this._isRaining = window.__isRaining;
    }

    if (gunfirePos) {
      this.reportGunfire(gunfirePos);
    } else {
      const cs = typeof window !== 'undefined' ? window.__combatSystem : null;
      if (cs && cs.fireCooldown > 0 && cs.currentSlot > 1 && playerPos) {
        this.reportGunfire(playerPos);
      }
    }
    if (this._gunfirePanicTimer > 0) {
      this._gunfirePanicTimer = Math.max(0, this._gunfirePanicTimer - safeDt);
    }

    const tm = typeof window !== 'undefined' ? window.__trafficManager : null;
    const ps = typeof window !== 'undefined' ? window.__policeSystem : null;
    const cars = trafficVehicles || tm?.vehicles || [];
    const sirens = policeCruisers || ((sirensActive ?? (ps?.stars > 0)) ? (ps?.cruisers || []) : []);

    this._rebuildSpatialGrid();

    for (let i = 0; i < this.npcs.length; i++) {
      const npc = this.npcs[i];
      if (!npc?.pivot || npc.hiddenBySwitch) continue;
      const pos = npc.pivot.position;

      if (npc.dead) {
        if (npc.ambientProps) {
          npc.ambientProps.phone.visible = false;
          npc.ambientProps.drink.visible = false;
          npc.ambientProps.umbrella.visible = false;
        }
        npc.pausedTimer -= safeDt;
        if (npc.pausedTimer <= 0) {
          npc.dead = false;
          npc.hp = npc.isStoryNpc ? (npc.maxHp || 250) : 100;
          npc.pivot.rotation.x = 0;
          npc.pivot.rotation.z = 0;
          npc.pivot.position.y = sampleGroundHeight(pos.x, pos.z);
        }
        continue;
      }

      if (npc.staggerTimer > 0) {
        npc.staggerTimer = Math.max(0, npc.staggerTimer - safeDt);
      }
      if (npc.knockbackVel && npc.knockbackVel.lengthSq() > 0.02) {
        pos.addScaledVector(npc.knockbackVel, safeDt);
        npc.knockbackVel.multiplyScalar(Math.max(0, 1 - safeDt * 7));
      }

      if (!npc.isStoryNpc && this._gunfirePanicTimer > 0 && this._lastGunshotPos) {
        const gd2 = (pos.x - this._lastGunshotPos.x) ** 2 + (pos.z - this._lastGunshotPos.z) ** 2;
        if (gd2 < 36 * 36) {
          npc.fleeTimer = Math.max(npc.fleeTimer, 5.5);
          npc.fleeOrigin.copy(this._lastGunshotPos);
          npc.pausedTimer = 0;
        }
      }
      if (npc.fleeTimer > 0) {
        npc.fleeTimer = Math.max(0, npc.fleeTimer - safeDt);
      }

      if (npc.isStoryNpc) {
        if (playerPos) {
          const dxp = playerPos.x - pos.x;
          const dzp = playerPos.z - pos.z;
          if (dxp * dxp + dzp * dzp < 49) {
            const lookYaw = Math.atan2(dxp, dzp);
            let diff = lookYaw - npc.yaw;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            npc.yaw += diff * Math.min(1, safeDt * 4);
            npc.pivot.rotation.y = npc.yaw;
          }
        }
        pos.y = sampleGroundHeight(pos.x, pos.z);
        const poseAnim = npc.isCelebrity && npc.animator.actions.agree && Math.sin(this._elapsed * 0.8 + npc.id) > 0.25
          ? 'agree'
          : 'idle';
        npc.activeRoutineState = npc.ambientRoutine || poseAnim;
        npc.animator.play(poseAnim, { fadeDuration: 0.25, timeScale: 1 });
        npc.animator.update(safeDt);
        continue;
      }

      if (npc.isStationaryAmbient && npc.fleeTimer <= 0) {
        pos.y = sampleGroundHeight(pos.x, pos.z);
        npc.pivot.rotation.y = npc.yaw;
        npc.activeRoutineState = this._isRaining ? 'umbrella' : npc.ambientRoutine;
        const clipKey = npc.animator.actions[npc.activeRoutineState]
          ? npc.activeRoutineState
          : (npc.ambientRoutine === 'dance' && npc.animator.actions.dance ? 'dance' : 'idle');
        npc.animator.play(clipKey, { fadeDuration: 0.28, timeScale: 1 });
        npc.animator.update(safeDt);
        continue;
      }

      const wp = npc.route[npc.waypointIdx];

      if (npc.pausedTimer > 0 && npc.fleeTimer <= 0) {
        npc.pausedTimer -= safeDt;
        npc.speed = THREE.MathUtils.lerp(npc.speed, 0, Math.min(1, safeDt * 8));
        npc.activeRoutineState = this._isRaining ? 'umbrella' : (npc.ambientRoutine || 'talk');
        const clipKey = npc.animator.actions[npc.activeRoutineState] ? npc.activeRoutineState : 'idle';
        npc.animator.play(clipKey, { fadeDuration: 0.25, timeScale: 1 });
        npc.animator.update(safeDt);
        continue;
      }

      npc.routineTimer -= safeDt;
      if (npc.routineTimer <= 0 && npc.fleeTimer <= 0) {
        npc.routineTimer = 4.5 + (npc.id % 5) * 1.4;
        if (npc.ambientRoutine === 'talk' && Math.abs(pos.x) > WORLD.roadHalfWidth + 1.2) {
          npc.pausedTimer = 2.6;
        }
      }

      let dirX = 0;
      let dirZ = 0;
      npc.waiting = false;

      if (npc.fleeTimer > 0) {
        const fx = pos.x - npc.fleeOrigin.x;
        const fz = pos.z - npc.fleeOrigin.z;
        const fl = Math.hypot(fx, fz) || 1;
        dirX = fx / fl;
        dirZ = fz / fl;
        npc.activeRoutineState = 'flee';
      } else {
        const dx = wp.x - pos.x;
        const dz = wp.z - pos.z;
        const distSq = dx * dx + dz * dz;

        const onRoad = Math.abs(pos.x) < WORLD.roadHalfWidth + 0.35;
        const targetAcrossRoad = Math.sign(wp.x) !== Math.sign(pos.x) && Math.abs(wp.x) > WORLD.roadHalfWidth;
        const nearCurb = Math.abs(Math.abs(pos.x) - WORLD.roadHalfWidth) < 2.2;

        if (!crosswalkGreen && wp.isCrosswalk && targetAcrossRoad && nearCurb && !onRoad) {
          npc.waiting = true;
        }
        if (carPos && wp.isCrosswalk && Math.abs(pos.z - carPos.z) < 6 && Math.abs(pos.x - carPos.x) < 4.5 && !onRoad) {
          npc.waiting = true;
        }

        for (let c = 0; c < cars.length; c++) {
          const car = cars[c];
          if (!car?.root) continue;
          const cp = car.root.position;
          const d2 = (cp.x - pos.x) ** 2 + (cp.z - pos.z) ** 2;
          if (d2 < 8.0 * 8.0 && (car.speed || 0) > 2.5) {
            if (!onRoad && Math.abs(pos.x) < WORLD.roadHalfWidth + 3.0) {
              npc.waiting = true;
            } else if (onRoad) {
              dirX += pos.x >= 0 ? 1.8 : -1.8;
            }
          }
        }
        for (let s = 0; s < sirens.length; s++) {
          const pol = sirens[s];
          if (!pol?.root) continue;
          const sp = pol.root.position;
          const d2 = (sp.x - pos.x) ** 2 + (sp.z - pos.z) ** 2;
          if (d2 < 14.0 * 14.0) {
            if (onRoad) {
              dirX += pos.x >= 0 ? 2.5 : -2.5;
            } else {
              npc.waiting = true;
            }
          }
        }

        if (distSq < 1.5 * 1.5) {
          npc.waypointIdx = (npc.waypointIdx + 1) % npc.route.length;
        }

        if (!npc.waiting && distSq > 0.01) {
          const inv = 1 / Math.sqrt(distSq);
          dirX += dx * inv;
          dirZ += dz * inv;
        }
        npc.activeRoutineState = this._isRaining
          ? 'umbrella'
          : (npc.ambientRoutine === 'phone' ? 'phone' : 'walk');
      }

      let steerX = 0;
      let steerZ = 0;
      const cx = Math.floor(pos.x / this.cellSize);
      const cz = Math.floor(pos.z / this.cellSize);
      for (let ox = -1; ox <= 1; ox++) {
        for (let oz = -1; oz <= 1; oz++) {
          const bucket = this.spatialGrid.get(this._gridKey(cx + ox, cz + oz));
          if (!bucket) continue;
          for (let j = 0; j < bucket.length; j++) {
            const other = bucket[j];
            if (other === npc) continue;
            const sepX = pos.x - other.pivot.position.x;
            const sepZ = pos.z - other.pivot.position.z;
            const d2 = sepX * sepX + sepZ * sepZ;
            const minSep = 1.65;
            if (d2 < minSep * minSep && d2 > 0.0001) {
              const d = Math.sqrt(d2);
              const strength = (minSep - d) / minSep;
              steerX += (sepX / d) * strength * 2.1;
              steerZ += (sepZ / d) * strength * 2.1;
            }
          }
        }
      }

      if (playerPos) {
        const px = pos.x - playerPos.x;
        const pz = pos.z - playerPos.z;
        const pd2 = px * px + pz * pz;
        if (pd2 < 2.2 * 2.2 && pd2 > 0.001) {
          const pd = Math.sqrt(pd2);
          steerX += (px / pd) * (2.2 - pd) * 1.8;
          steerZ += (pz / pd) * (2.2 - pd) * 1.8;
        }
      }

      const avoidList = extraObstacles ? [this.obstacles, extraObstacles] : [this.obstacles];
      for (let listIdx = 0; listIdx < avoidList.length; listIdx++) {
        const list = avoidList[listIdx];
        for (let k = 0; k < list.length; k++) {
          const ob = list[k];
          const ox = pos.x - ob.x;
          const oz = pos.z - ob.z;
          const minR = ob.radius + 0.78;
          const d2 = ox * ox + oz * oz;
          if (d2 < minR * minR && d2 > 0.0001) {
            const d = Math.sqrt(d2);
            steerX += (ox / d) * (minR - d) * 3.4;
            steerZ += (oz / d) * (minR - d) * 3.4;
          }
        }
      }

      const boxSteered = this._avoidBoxObstacles(pos, steerX, steerZ, false);
      steerX = boxSteered.vx;
      steerZ = boxSteered.vz;

      let vx = dirX + steerX * 0.72;
      let vz = dirZ + steerZ * 0.72;
      const vLen = Math.hypot(vx, vz);

      if (npc.waiting && vLen < 0.35 && npc.fleeTimer <= 0) {
        npc.speed = THREE.MathUtils.lerp(npc.speed, 0, Math.min(1, safeDt * 8));
      } else if (vLen > 0.05) {
        vx /= vLen;
        vz /= vLen;
        const rainBoost = this._isRaining ? 1.25 : 1.0;
        const desiredSpeed = npc.fleeTimer > 0
          ? 5.2
          : (npc.waiting ? 0.35 : npc.baseSpeed * rainBoost);
        npc.speed = THREE.MathUtils.lerp(npc.speed, desiredSpeed, Math.min(1, safeDt * 5.5));

        const targetYaw = Math.atan2(vx, vz);
        let diff = targetYaw - npc.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        npc.yaw += diff * Math.min(1, safeDt * (npc.fleeTimer > 0 ? 11 : 6.5));

        pos.x += vx * npc.speed * safeDt;
        pos.z += vz * npc.speed * safeDt;
      } else {
        npc.speed = THREE.MathUtils.lerp(npc.speed, 0, Math.min(1, safeDt * 6));
      }

      for (let k = 0; k < this.obstacles.length; k++) {
        const ob = this.obstacles[k];
        const ox = pos.x - ob.x;
        const oz = pos.z - ob.z;
        const hardR = ob.radius + 0.38;
        const d2 = ox * ox + oz * oz;
        if (d2 < hardR * hardR && d2 > 0.0001) {
          const d = Math.sqrt(d2);
          pos.x = ob.x + (ox / d) * hardR;
          pos.z = ob.z + (oz / d) * hardR;
        }
      }

      this._avoidBoxObstacles(pos, 0, 0, true);

      pos.x = THREE.MathUtils.clamp(pos.x, WORLD.bounds.minX + 0.5, Math.min(WORLD.bounds.maxX - 4, 61.5));
      pos.z = THREE.MathUtils.clamp(pos.z, WORLD.bounds.minZ + 1, WORLD.bounds.maxZ - 1);
      pos.y = THREE.MathUtils.lerp(pos.y, sampleGroundHeight(pos.x, pos.z), Math.min(1, safeDt * 12));
      npc.pivot.rotation.y = npc.yaw;

      if (npc.speed > 3.6) {
        npc.animator.play('run', { fadeDuration: 0.18, timeScale: npc.speed / 5.0 });
      } else if (npc.speed > 0.45) {
        const walkClip = (this._isRaining && npc.animator.actions.umbrella) ? 'umbrella' : 'walk';
        npc.animator.play(walkClip, { fadeDuration: 0.25, timeScale: Math.max(0.7, npc.speed / 1.55) });
      } else {
        const idleClip = npc.animator.actions[npc.activeRoutineState] ? npc.activeRoutineState : 'idle';
        npc.animator.play(idleClip, { fadeDuration: 0.25, timeScale: 1 });
      }

      let distToCam = 10;
      if (cameraPos) {
        distToCam = pos.distanceTo(cameraPos);
      }
      npc.animAccum += safeDt;
      const interval = distToCam > 55 ? 0.08 : distToCam > 28 ? 0.033 : 0;
      if (npc.animAccum >= interval) {
        npc.animator.update(npc.animAccum);
        npc.animAccum = 0;
      }
    }

    this.interaction?.update(safeDt, this._elapsed, { playerPos, inVehicle });
  }

  dispose() {
    if (typeof window !== 'undefined') {
      window.removeEventListener('vice:gunfire', this._onGunfire);
      window.removeEventListener('vice:weather-change', this._onWeatherChange);
      if (window.__crowdManager === this) window.__crowdManager = null;
    }
    this.interaction?.dispose();
    for (const npc of this.npcs) {
      this._restoreAmbientRenderHook(npc);
      npc.animator.dispose();
      npc.clone.dispose();
    }
    for (const g of Object.values(this._sharedPropGeos)) g.dispose();
    this._sharedPropMats.phoneBody.dispose();
    this._sharedPropMats.phoneScreen.dispose();
    this._sharedPropMats.cup.dispose();
    this._sharedPropMats.drinkFill.dispose();
    this._sharedPropMats.umbrellaPole.dispose();
    this._sharedPropMats.umbrellaHandle.dispose();
    this._sharedPropMats.umbrellaRib.dispose();
    this._sharedPropMats.umbrellaLining.dispose();
    for (const m of this._sharedPropMats.umbrellaCanopies) m.dispose();
    this.npcs = [];
    this.storyNpcs = [];
    this.scene.remove(this.group);
  }
}
