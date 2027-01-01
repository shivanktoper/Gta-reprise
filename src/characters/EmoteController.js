import * as THREE from 'three';
import {
  buildSemanticBoneMap,
  restoreRigPose,
  applyPlayerNpcSeparation,
} from './AutoRigLoader.js';

export const EMOTE_LIST = [
  { id: 'vice_wave', key: '1', label: 'Vice Wave', icon: '👋', color: '#d4b26a', duration: 3.2 },
  { id: 'club_dance', key: '2', label: 'Club Dance', icon: '🕺', color: '#d4b26a', duration: 8.0 },
  { id: 'check_phone', key: '3', label: 'Check Phone', icon: '📱', color: '#d4b26a', duration: 5.0 },
  { id: 'fist_pump', key: '4', label: 'Fist Pump', icon: '✊', color: '#d4b26a', duration: 3.6 },
  { id: 'hands_up', key: '5', label: 'Hands Up', icon: '🙌', color: '#d4b26a', duration: 4.5 },
  { id: 'curb_chill', key: '6', label: 'Curb Chill', icon: '😎', color: '#d4b26a', duration: 6.5 },
];

const UPPER_AND_GROOVE_BONE_KEYS = [
  'hips',
  'spine',
  'spine1',
  'spine2',
  'neck',
  'head',
  'leftShoulder',
  'leftUpperArm',
  'leftLowerArm',
  'leftHand',
  'rightShoulder',
  'rightUpperArm',
  'rightLowerArm',
  'rightHand',
  'leftUpperLeg',
  'leftLowerLeg',
  'rightUpperLeg',
  'rightLowerLeg',
];

function isNpcAliveAndVisible(npc) {
  if (!npc || !npc.pivot) return false;
  if (!npc.pivot.visible) return false;
  if (npc.dead || npc.isDead || npc.state === 'dead' || npc.state === 'knocked_out') return false;
  if (typeof npc.hp === 'number' && npc.hp <= 0) return false;
  if (typeof npc.health === 'number' && npc.health <= 0) return false;
  return true;
}

/**
 * Controls the [B] Radial Emote Wheel (1-6) with zero-lag GPU-composited toggling,
 * strict guards blocking the wheel while driving, flying, swimming, or inside modals,
 * hidden/none display when closed so CombatSystem never blocks shooting,
 * pre-allocated DOM nodes & smartphone prop materials (with complete GPU cleanup on dispose),
 * rig-agnostic forward bone aiming, reactive NPC Vice Wave responses within 10m,
 * and clean upper-body bone + mixer re-evaluation on character switch (Tab) so characters
 * never snap into an A-pose.
 */
export class EmoteController {
  constructor(scene, crowdManager) {
    this.scene = scene;
    this.crowd = crowdManager;

    this.wheelOpen = false;
    this.activeEmote = null;
    this.emoteElapsed = 0;
    this.emoteWeight = 0;
    this.activeCharacter = null;
    this._prevCharacter = null;

    this.npcWavers = new Map();
    this._npcWaveHooks = new Map();
    this._phoneResources = [];
    this._phoneProp = this._createPhoneProp();

    this._vF = new THREE.Vector3();
    this._vR = new THREE.Vector3();
    this._vU = new THREE.Vector3();
    this._vPosA = new THREE.Vector3();
    this._vPosB = new THREE.Vector3();
    this._vDirCur = new THREE.Vector3();
    this._vDirDst = new THREE.Vector3();
    this._vTarget = new THREE.Vector3();
    this._vScale = new THREE.Vector3();
    this._qDelta = new THREE.Quaternion();
    this._qCurW = new THREE.Quaternion();
    this._qParentW = new THREE.Quaternion();
    this._qTargetL = new THREE.Quaternion();
    this._mLook = new THREE.Matrix4();

    this._buildUI();
  }

  _isBlocked(ch = this.activeCharacter) {
    if (ch && (ch.inVehicle || ch.swimming || ch.dead)) return true;
    if (typeof window !== 'undefined') {
      if (window.__viceMenuLocked || window.__viceModalOpen || window.__vicePaused || window.__playerSwimming) {
        return true;
      }
      const vp = window.__vehiclePhysics;
      if (vp && (vp.state === 'driving' || vp.state === 'entering')) return true;
      const ac = window.__aircraftSystem;
      if (ac && ac.activeCraft) return true;
      if (typeof window.__isMissionMenuOpen === 'function' && window.__isMissionMenuOpen()) return true;
    }
    if (typeof document !== 'undefined') {
      const modal = document.querySelector(
        '#mission-menu, #mission-modal, #missions-modal, #mission-overlay, .mission-modal, [data-mission-modal]'
      );
      if (modal && !modal.classList.contains('hidden')) {
        const st = window.getComputedStyle(modal);
        if (st.display !== 'none' && st.visibility !== 'hidden' && parseFloat(st.opacity || '1') > 0) {
          return true;
        }
      }
      const weaponWheel = document.getElementById('weapon-radial-overlay');
      if (weaponWheel && window.getComputedStyle(weaponWheel).display !== 'none') return true;
      const cmdMenu = document.getElementById('companion-cmd-overlay');
      if (cmdMenu && window.getComputedStyle(cmdMenu).display !== 'none') return true;
    }
    return false;
  }

  _createPhoneProp() {
    const grp = new THREE.Group();
    grp.name = 'EmotePhoneProp';

    const bodyGeo = new THREE.BoxGeometry(0.08, 0.16, 0.011);
    const bodyMat = new THREE.MeshStandardMaterial({
      color: '#14171f',
      roughness: 0.58,
      metalness: 0.25,
    });
    const screenGeo = new THREE.PlaneGeometry(0.068, 0.142);
    const screenMat = new THREE.MeshStandardMaterial({
      color: '#102436',
      emissive: new THREE.Color('#3a78a8'),
      emissiveIntensity: 0.15,
      roughness: 0.22,
      metalness: 0.1,
    });
    this._phoneResources.push(bodyGeo, bodyMat, screenGeo, screenMat);

    const body = new THREE.Mesh(bodyGeo, bodyMat);
    const screen = new THREE.Mesh(screenGeo, screenMat);
    screen.position.z = 0.0062;
    grp.add(body, screen);
    grp.visible = false;
    this.scene?.add(grp);
    return grp;
  }

  _buildUI() {
    this.overlay = document.createElement('div');
    this.overlay.id = 'emote-wheel-overlay';
    Object.assign(this.overlay.style, {
      position: 'fixed',
      inset: '0',
      display: 'none',
      visibility: 'hidden',
      alignItems: 'center',
      justifyContent: 'center',
      pointerEvents: 'none',
      opacity: '0',
      zIndex: '70',
      background: 'radial-gradient(circle, rgba(8,10,14,0.34) 0%, rgba(8,10,14,0) 62%)',
      transition: 'opacity 0.12s linear',
      willChange: 'opacity',
      transform: 'translateZ(0)',
    });

    this.wheelEl = document.createElement('div');
    Object.assign(this.wheelEl.style, {
      position: 'relative',
      width: '300px',
      height: '300px',
      borderRadius: '50%',
      background: 'rgba(10, 12, 16, 0.86)',
      border: '1px solid rgba(255, 255, 255, 0.12)',
      pointerEvents: 'none',
      transform: 'translateZ(0) scale(0.94)',
      transition: 'transform 0.12s ease-out',
      willChange: 'transform',
    });

    const centerLabel = document.createElement('div');
    centerLabel.innerHTML =
      '<div style="font-size:11px;letter-spacing:0.16em;color:#d4b26a;font-weight:600;text-transform:uppercase;">[B] EMOTES</div>' +
      '<div style="font-size:10px;letter-spacing:0.12em;color:rgba(238,240,244,0.58);margin-top:4px;text-transform:uppercase;">1-6 · KEYB</div>';
    Object.assign(centerLabel.style, {
      position: 'absolute',
      left: '50%',
      top: '50%',
      transform: 'translate(-50%, -50%)',
      textAlign: 'center',
      fontFamily: '"Inter", "Segoe UI", system-ui, -apple-system, sans-serif',
      pointerEvents: 'none',
    });
    this.wheelEl.appendChild(centerLabel);

    EMOTE_LIST.forEach((em, idx) => {
      const angle = (idx / EMOTE_LIST.length) * Math.PI * 2 - Math.PI / 2;
      const r = 104;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.tabIndex = -1;
      btn.innerHTML = `
        <span style="font-size:18px;line-height:1;">${em.icon}</span>
        <span style="font-size:9px;font-weight:600;letter-spacing:0.12em;text-transform:uppercase;margin-top:4px;">${em.key}. ${em.label}</span>
      `;
      Object.assign(btn.style, {
        position: 'absolute',
        left: `${150 + Math.cos(angle) * r}px`,
        top: `${150 + Math.sin(angle) * r}px`,
        transform: 'translate(-50%, -50%) translateZ(0)',
        width: '94px',
        height: '56px',
        borderRadius: '6px',
        border: '1px solid rgba(255, 255, 255, 0.09)',
        background: 'rgba(16, 19, 26, 0.94)',
        color: '#eef0f4',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        cursor: 'pointer',
        outline: 'none',
        fontFamily: '"Inter", "Segoe UI", system-ui, -apple-system, sans-serif',
        transition: 'transform 0.08s ease, border-color 0.08s ease, background 0.08s ease',
      });
      btn.addEventListener('mouseenter', () => {
        btn.style.transform = 'translate(-50%, -50%) translateZ(0) scale(1.06)';
        btn.style.borderColor = 'rgba(212, 178, 106, 0.55)';
        btn.style.background = 'rgba(26, 31, 42, 0.98)';
      });
      btn.addEventListener('mouseleave', () => {
        btn.style.transform = 'translate(-50%, -50%) translateZ(0) scale(1)';
        btn.style.borderColor = 'rgba(255, 255, 255, 0.09)';
        btn.style.background = 'rgba(16, 19, 26, 0.94)';
      });
      btn.addEventListener('click', () => {
        btn.blur();
        this.triggerEmote(em.id, this.activeCharacter);
        this.setWheelOpen(false);
      });
      this.wheelEl.appendChild(btn);
    });

    this.overlay.appendChild(this.wheelEl);
    document.body.appendChild(this.overlay);
  }

  toggleWheel() {
    if (!this.wheelOpen && this._isBlocked()) {
      this.setWheelOpen(false);
      return false;
    }
    this.setWheelOpen(!this.wheelOpen);
    return this.wheelOpen;
  }

  setWheelOpen(open) {
    const allowed = Boolean(open) && !this._isBlocked();
    this.wheelOpen = allowed;
    if (this.wheelOpen) {
      this.overlay.style.display = 'flex';
      this.overlay.style.visibility = 'visible';
      this.overlay.style.pointerEvents = 'auto';
      this.overlay.style.opacity = '1';
      this.wheelEl.style.pointerEvents = 'auto';
      this.wheelEl.style.transform = 'translateZ(0) scale(1)';
    } else {
      this.overlay.style.opacity = '0';
      this.overlay.style.visibility = 'hidden';
      this.overlay.style.display = 'none';
      this.overlay.style.pointerEvents = 'none';
      this.wheelEl.style.pointerEvents = 'none';
      this.wheelEl.style.transform = 'translateZ(0) scale(0.94)';
    }
  }

  _getCharacterBones(ch) {
    if (!ch) return null;
    if (ch.rig?.boneMap) return ch.rig.boneMap;
    if (ch._emoteBoneMap) return ch._emoteBoneMap;
    if (ch.pivot) {
      ch._emoteBoneMap = buildSemanticBoneMap(ch.pivot).boneMap;
      return ch._emoteBoneMap;
    }
    return null;
  }

  _getNpcWaveBones(npc) {
    if (!npc?.pivot) return null;
    if (npc._waveBones) return npc._waveBones;

    const { boneMap: semantic, primarySkinnedMesh } = buildSemanticBoneMap(npc.pivot);
    let upper = semantic.rightUpperArm || null;
    let lower = semantic.rightLowerArm || null;
    let hand = semantic.rightHand || null;

    if (!upper || !lower || !hand) {
      npc.pivot.traverse((obj) => {
        if (!obj.isBone) return;
        const n = obj.name || '';
        if (!upper && /rightarm|rightupperarm|right_upper_?arm|r_upperarm/i.test(n)) upper = obj;
        else if (!lower && /rightforearm|rightlowerarm|right_lower_?arm|r_forearm/i.test(n)) lower = obj;
        else if (!hand && /righthand|right_hand|r_hand/i.test(n)) hand = obj;
      });
    }

    npc._waveBones = {
      rightUpperArm: upper,
      rightLowerArm: lower,
      rightHand: hand,
      skinnedMesh: primarySkinnedMesh || null,
    };
    return npc._waveBones;
  }

  _applyNpcWavePose(npc, elapsed) {
    const bones = this._getNpcWaveBones(npc);
    if (!bones?.rightUpperArm || !bones?.rightLowerArm || !bones?.rightHand) return;

    npc.pivot.updateMatrixWorld(true);
    this._getCharacterBasis(npc.pivot);

    const wave = Math.sin(elapsed * 8.2) * 0.44;
    this._aimBoneToward(bones.rightUpperArm, bones.rightLowerArm, this._composeDir(0.32, 0.72, 0.48), 0.95);
    this._aimBoneToward(bones.rightLowerArm, bones.rightHand, this._composeDir(0.28, 0.22 + wave, 0.94), 0.98);
  }

  _attachNpcWaveRenderHook(npc, duration) {
    const bones = this._getNpcWaveBones(npc);
    const sm = bones?.skinnedMesh;
    if (!sm || this._npcWaveHooks.has(npc)) return;

    const prevOnBeforeRender = sm.onBeforeRender;
    const self = this;
    sm.onBeforeRender = function (...args) {
      const state = self.npcWavers.get(npc);
      if (state && state.rem > 0 && isNpcAliveAndVisible(npc)) {
        self._applyNpcWavePose(npc, state.total - state.rem);
      }
      if (typeof prevOnBeforeRender === 'function') {
        prevOnBeforeRender.apply(this, args);
      }
    };
    this._npcWaveHooks.set(npc, { sm, prevOnBeforeRender });
    void duration;
  }

  _detachNpcWaveRenderHook(npc) {
    const entry = this._npcWaveHooks.get(npc);
    if (!entry) return;
    entry.sm.onBeforeRender = entry.prevOnBeforeRender || (() => {});
    this._npcWaveHooks.delete(npc);
  }

  resetUpperBodyBones(ch) {
    if (!ch?.pivot) return;
    ch.emoting = false;

    const bones = this._getCharacterBones(ch);
    const resetSet = new Set();
    if (bones) {
      for (const k of UPPER_AND_GROOVE_BONE_KEYS) {
        if (bones[k]) resetSet.add(bones[k]);
      }
    }

    if (ch.pivot.userData?._restPose && resetSet.size > 0) {
      restoreRigPose(ch.pivot, (bone) => resetSet.has(bone));
    } else if (bones) {
      for (const bone of resetSet) {
        bone.rotation.set(0, 0, 0);
      }
    }

    if (ch.animator) {
      ch.animator.mixer.timeScale = 1;
      const idleAction = ch.animator.actions[ch.animator.activeState] || ch.animator.actions.idle || Object.values(ch.animator.actions)[0];
      if (idleAction) {
        idleAction.enabled = true;
        idleAction.setEffectiveWeight(1);
        idleAction.setEffectiveTimeScale(1);
        idleAction.play();
      }
      ch.animator.mixer.update(0.025);
    }
    ch.pivot.updateMatrixWorld(true);
  }

  handleNumberInput(input, activeChar) {
    this.activeCharacter = activeChar;
    if (!this.wheelOpen || this._isBlocked(activeChar)) return false;
    for (let i = 0; i < EMOTE_LIST.length; i++) {
      if (input.consumePress(`Digit${i + 1}`)) {
        this.triggerEmote(EMOTE_LIST[i].id, activeChar);
        this.setWheelOpen(false);
        return true;
      }
    }
    return false;
  }

  triggerEmote(emoteId, ch) {
    if (!ch || this._isBlocked(ch)) return;
    const def = EMOTE_LIST.find((e) => e.id === emoteId);
    if (!def) return;

    this.activeEmote = def;
    this.emoteElapsed = 0;
    this.emoteWeight = 0;
    this.activeCharacter = ch;
    ch.emoting = emoteId === 'club_dance';

    if (emoteId === 'vice_wave' && this.crowd?.npcs) {
      const pPos = ch.pivot.position;
      for (const npc of this.crowd.npcs) {
        if (!isNpcAliveAndVisible(npc)) continue;
        const d = npc.pivot.position.distanceTo(pPos);
        if (d <= 10.0) {
          this._getNpcWaveBones(npc);
          const total = 2.9 + Math.random() * 0.5;
          this.npcWavers.set(npc, { rem: total, total });
          this._attachNpcWaveRenderHook(npc, total);
        }
      }
    }
  }

  cancel(targetChar = this.activeCharacter) {
    this.activeEmote = null;
    this.emoteWeight = 0;
    if (this._phoneProp) {
      this._phoneProp.visible = false;
      if (this._phoneProp.parent !== this.scene) {
        this.scene?.add(this._phoneProp);
      }
    }
    if (targetChar) {
      this.resetUpperBodyBones(targetChar);
    }
  }

  update(dt, activeChar, input) {
    if (this._prevCharacter && this._prevCharacter !== activeChar) {
      this.cancel(this._prevCharacter);
      this.resetUpperBodyBones(activeChar);
    }
    this._prevCharacter = activeChar;
    this.activeCharacter = activeChar;

    if (this.wheelOpen && this._isBlocked(activeChar)) {
      this.setWheelOpen(false);
    }

    if (this.crowd?.npcs && activeChar) {
      applyPlayerNpcSeparation(this.crowd.npcs, activeChar, dt, 0.75);
    }

    if (input) {
      this.handleNumberInput(input, activeChar);
    }

    if (this.activeEmote && (!activeChar || activeChar.isMoving || this._isBlocked(activeChar))) {
      this.cancel(activeChar);
    }

    if (this.activeEmote) {
      this.emoteElapsed += dt;
      if (this.emoteElapsed >= this.activeEmote.duration) {
        this.cancel(activeChar);
      } else {
        this.emoteWeight = Math.min(1, this.emoteWeight + dt * 7.5);
        this._applyCharacterPose(activeChar, this.activeEmote.id, this.emoteElapsed, this.emoteWeight);
      }
    } else {
      this.emoteWeight = Math.max(0, this.emoteWeight - dt * 7.5);
      if (this._phoneProp) this._phoneProp.visible = false;
    }

    for (const [npc, state] of this.npcWavers.entries()) {
      state.rem -= dt;
      const bones = this._getNpcWaveBones(npc);
      if (state.rem <= 0 || !isNpcAliveAndVisible(npc)) {
        this.npcWavers.delete(npc);
        this._detachNpcWaveRenderHook(npc);
        if (npc?.pivot?.userData?._restPose && bones) {
          restoreRigPose(
            npc.pivot,
            (bone) => bone === bones.rightUpperArm || bone === bones.rightLowerArm
          );
        }
      } else {
        this._applyNpcWavePose(npc, state.total - state.rem);
      }
    }
  }

  _getCharacterBasis(pivot) {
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

  _applyCharacterPose(ch, emoteId, t, w) {
    const bones = this._getCharacterBones(ch);
    if (!bones || !ch?.pivot) return;

    ch.pivot.updateMatrixWorld(true);
    this._getCharacterBasis(ch.pivot);

    if (emoteId === 'vice_wave') {
      const wave = Math.sin(t * 7.6) * 0.34;
      this._aimBoneToward(
        bones.rightUpperArm,
        bones.rightLowerArm,
        this._composeDir(0.38, 0.56, 0.34),
        w * 0.88
      );
      this._aimBoneToward(
        bones.rightLowerArm,
        bones.rightHand,
        this._composeDir(0.36, 0.16 + wave, 0.92),
        w * 0.92
      );
      this._aimBoneToward(
        bones.leftUpperArm,
        bones.leftLowerArm,
        this._composeDir(0.14, -0.28, -0.94),
        w * 0.6
      );
      if (bones.neck && bones.head) {
        this._aimBoneToward(bones.neck, bones.head, this._composeDir(0.08, -0.1, 0.99), w * 0.45);
      }
      this._phoneProp.visible = false;
      return;
    }

    if (emoteId === 'club_dance') {
      const beat = Math.sin(t * 6.8);
      const half = Math.sin(t * 3.4);
      const bounce = Math.abs(Math.sin(t * 6.8));

      if (bones.hips && ch.pivot.userData?._restPose?.has(bones.hips)) {
        const restHipY = ch.pivot.userData._restPose.get(bones.hips).position.y;
        const scaleInv = 1 / Math.max(0.01, ch.rig?.scale || 1);
        bones.hips.position.y = restHipY - bounce * 0.045 * scaleInv * w;
        bones.hips.updateMatrixWorld(true);
      }
      if (bones.spine && bones.spine1) {
        this._aimBoneToward(
          bones.spine,
          bones.spine1,
          this._composeDir(0.08 * bounce, half * 0.18, 0.98),
          w * 0.72
        );
      }
      if (bones.leftUpperLeg && bones.leftLowerLeg) {
        this._aimBoneToward(
          bones.leftUpperLeg,
          bones.leftLowerLeg,
          this._composeDir(0.22 * bounce, -0.12, -0.96),
          w * 0.55
        );
      }
      if (bones.rightUpperLeg && bones.rightLowerLeg) {
        this._aimBoneToward(
          bones.rightUpperLeg,
          bones.rightLowerLeg,
          this._composeDir(0.22 * bounce, 0.12, -0.96),
          w * 0.55
        );
      }

      this._aimBoneToward(
        bones.rightUpperArm,
        bones.rightLowerArm,
        this._composeDir(0.62, 0.42, 0.18 + beat * 0.34),
        w * 0.85
      );
      this._aimBoneToward(
        bones.rightLowerArm,
        bones.rightHand,
        this._composeDir(0.68, -0.26 + half * 0.15, 0.72 + beat * 0.2),
        w * 0.88
      );
      this._aimBoneToward(
        bones.leftUpperArm,
        bones.leftLowerArm,
        this._composeDir(0.62, -0.42, 0.18 - beat * 0.34),
        w * 0.85
      );
      this._aimBoneToward(
        bones.leftLowerArm,
        bones.leftHand,
        this._composeDir(0.68, 0.26 + half * 0.15, 0.72 - beat * 0.2),
        w * 0.88
      );
      if (bones.neck && bones.head) {
        this._aimBoneToward(
          bones.neck,
          bones.head,
          this._composeDir(0.14 * bounce, half * 0.14, 0.98),
          w * 0.5
        );
      }
      this._phoneProp.visible = false;
      return;
    }

    if (emoteId === 'check_phone') {
      this._aimBoneToward(
        bones.rightUpperArm,
        bones.rightLowerArm,
        this._composeDir(0.42, 0.18, -0.88),
        w * 0.92
      );
      this._aimBoneToward(
        bones.rightLowerArm,
        bones.rightHand,
        this._composeDir(0.92, -0.32, 0.26),
        w * 0.94
      );
      this._aimBoneToward(
        bones.leftUpperArm,
        bones.leftLowerArm,
        this._composeDir(0.16, -0.28, -0.94),
        w * 0.65
      );
      if (bones.neck && bones.head) {
        this._aimBoneToward(
          bones.neck,
          bones.head,
          this._composeDir(0.42, -0.06, 0.90),
          w * 0.8
        );
      }

      const phoneHand = bones.rightHand || bones.leftHand;
      if (phoneHand) {
        if (this._phoneProp.parent !== phoneHand) {
          phoneHand.add(this._phoneProp);
        }
        phoneHand.updateWorldMatrix(true, false);
        phoneHand.getWorldScale(this._vScale);
        const avgHandWorldScale = Math.max(0.001, (this._vScale.x + this._vScale.y + this._vScale.z) / 3);
        const invScale = 1 / avgHandWorldScale;

        this._phoneProp.scale.setScalar(invScale);
        this._phoneProp.position.set(0, 0.055 * invScale, 0.025 * invScale);

        if (bones.head) {
          bones.head.getWorldPosition(this._vPosA);
          this._phoneProp.getWorldPosition(this._vPosB);
          this._mLook.lookAt(this._vPosA, this._vPosB, this._vU);
          this._qCurW.setFromRotationMatrix(this._mLook);
          phoneHand.getWorldQuaternion(this._qParentW);
          this._phoneProp.quaternion.copy(this._qParentW.invert()).multiply(this._qCurW);
        }
        this._phoneProp.visible = true;
      }
      return;
    }

    this._phoneProp.visible = false;

    if (emoteId === 'fist_pump') {
      const pump = 0.5 + 0.5 * Math.sin(t * 7.5);
      this._aimBoneToward(
        bones.rightUpperArm,
        bones.rightLowerArm,
        this._composeDir(0.58 + pump * 0.16, 0.36, 0.08 + pump * 0.62),
        w * 0.92
      );
      this._aimBoneToward(
        bones.rightLowerArm,
        bones.rightHand,
        this._composeDir(0.46 - pump * 0.14, -0.14, 0.88 + pump * 0.14),
        w * 0.94
      );
      this._aimBoneToward(
        bones.leftUpperArm,
        bones.leftLowerArm,
        this._composeDir(0.22, -0.32, -0.92),
        w * 0.65
      );
      if (bones.spine && bones.spine1) {
        this._aimBoneToward(
          bones.spine,
          bones.spine1,
          this._composeDir(-0.08 * pump, 0.04, 0.99),
          w * 0.55
        );
      }
      return;
    }

    if (emoteId === 'hands_up') {
      const sway = Math.sin(t * 3.0) * 0.09;
      this._aimBoneToward(
        bones.rightUpperArm,
        bones.rightLowerArm,
        this._composeDir(0.36, 0.82, 0.24 + sway),
        w * 0.92
      );
      this._aimBoneToward(
        bones.rightLowerArm,
        bones.rightHand,
        this._composeDir(0.24, 0.08 + sway * 0.5, 0.97),
        w * 0.94
      );
      this._aimBoneToward(
        bones.leftUpperArm,
        bones.leftLowerArm,
        this._composeDir(0.36, -0.82, 0.24 - sway),
        w * 0.92
      );
      this._aimBoneToward(
        bones.leftLowerArm,
        bones.leftHand,
        this._composeDir(0.24, -0.08 - sway * 0.5, 0.97),
        w * 0.94
      );
      return;
    }

    if (emoteId === 'curb_chill') {
      const lean = Math.sin(t * 1.4) * 0.04;
      if (bones.spine && bones.spine1) {
        this._aimBoneToward(
          bones.spine,
          bones.spine1,
          this._composeDir(-0.08, 0.09 + lean, 0.99),
          w * 0.68
        );
      }
      this._aimBoneToward(
        bones.rightUpperArm,
        bones.rightLowerArm,
        this._composeDir(0.54, 0.34, -0.76),
        w * 0.88
      );
      this._aimBoneToward(
        bones.rightLowerArm,
        bones.rightHand,
        this._composeDir(0.52, -0.84, 0.14),
        w * 0.9
      );
      this._aimBoneToward(
        bones.leftUpperArm,
        bones.leftLowerArm,
        this._composeDir(0.54, -0.34, -0.76),
        w * 0.88
      );
      this._aimBoneToward(
        bones.leftLowerArm,
        bones.leftHand,
        this._composeDir(0.52, 0.84, 0.18),
        w * 0.9
      );
    }
  }

  dispose() {
    this.cancel();
    for (const npc of Array.from(this._npcWaveHooks.keys())) {
      this._detachNpcWaveRenderHook(npc);
    }
    this.npcWavers.clear();
    if (this._phoneProp) {
      this._phoneProp.parent?.remove(this._phoneProp);
      this._phoneProp.clear();
      this._phoneProp = null;
    }
    for (const res of this._phoneResources) {
      res?.dispose?.();
    }
    this._phoneResources.length = 0;
    this.overlay?.remove();
  }
}
