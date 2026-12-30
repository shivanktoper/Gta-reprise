// src/characters/EmoteController.js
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

/**
 * Controls the B-key Radial Emote Wheel (1-6) with zero-lag CSS opacity toggling,
 * rig-agnostic forward character-space bone aiming (no backward-twisted shoulders or T-poses),
 * subtle matte dark smartphone prop for Check Phone, reactive NPC Vice Wave responses (8m),
 * and clean upper-body bone reset on character switch (Tab) or completion.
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
    this._phoneProp = this._createPhoneProp();

    // Scratch vectors/quaternions for zero-GC per-frame bone aiming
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

  _createPhoneProp() {
    const grp = new THREE.Group();
    grp.name = 'EmotePhoneProp';

    // Compact matte dark smartphone (0.08m x 0.16m x 0.011m) with subtle dark screen (emissive 0.15)
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.16, 0.011),
      new THREE.MeshStandardMaterial({
        color: '#14171f',
        roughness: 0.58,
        metalness: 0.25,
      })
    );
    const screen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.068, 0.142),
      new THREE.MeshStandardMaterial({
        color: '#102436',
        emissive: new THREE.Color('#3a78a8'),
        emissiveIntensity: 0.15,
        roughness: 0.22,
        metalness: 0.1,
      })
    );
    screen.position.z = 0.0062;
    grp.add(body, screen);
    grp.visible = false;
    return grp;
  }

  _buildUI() {
    // Pre-build once at startup; toggle via opacity/pointer-events/transform (zero reflow / zero blur lag)
    this.overlay = document.createElement('div');
    this.overlay.id = 'emote-wheel-overlay';
    Object.assign(this.overlay.style, {
      position: 'fixed',
      inset: '0',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      pointerEvents: 'none',
      opacity: '0',
      visibility: 'hidden',
      zIndex: '45',
      background: 'radial-gradient(circle, rgba(8,10,14,0.38) 0%, rgba(8,10,14,0) 64%)',
      transition: 'opacity 0.14s ease, visibility 0.14s ease',
      willChange: 'opacity',
    });

    this.wheelEl = document.createElement('div');
    Object.assign(this.wheelEl.style, {
      position: 'relative',
      width: '300px',
      height: '300px',
      borderRadius: '50%',
      background: 'rgba(10, 12, 16, 0.84)',
      border: '1px solid rgba(255, 255, 255, 0.10)',
      boxShadow: '0 16px 40px rgba(0, 0, 0, 0.5)',
      pointerEvents: 'none',
      transform: 'scale(0.94)',
      transition: 'transform 0.14s ease',
      willChange: 'transform',
    });

    const centerLabel = document.createElement('div');
    centerLabel.innerHTML =
      '<div style="font-size:11px;letter-spacing:0.16em;color:#d4b26a;font-weight:600;text-transform:uppercase;">EMOTES</div>' +
      '<div style="font-size:10px;letter-spacing:0.12em;color:rgba(238,240,244,0.58);margin-top:4px;text-transform:uppercase;">1-6 · [B]</div>';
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
        transform: 'translate(-50%, -50%)',
        width: '94px',
        height: '56px',
        borderRadius: '6px',
        border: '1px solid rgba(255, 255, 255, 0.09)',
        background: 'rgba(16, 19, 26, 0.92)',
        color: '#eef0f4',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        cursor: 'pointer',
        outline: 'none',
        fontFamily: '"Inter", "Segoe UI", system-ui, -apple-system, sans-serif',
        transition: 'transform 0.1s ease, border-color 0.1s ease, background 0.1s ease',
      });
      btn.addEventListener('mouseenter', () => {
        btn.style.transform = 'translate(-50%, -50%) scale(1.06)';
        btn.style.borderColor = 'rgba(212, 178, 106, 0.55)';
        btn.style.background = 'rgba(26, 31, 42, 0.98)';
      });
      btn.addEventListener('mouseleave', () => {
        btn.style.transform = 'translate(-50%, -50%) scale(1)';
        btn.style.borderColor = 'rgba(255, 255, 255, 0.09)';
        btn.style.background = 'rgba(16, 19, 26, 0.92)';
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
    this.setWheelOpen(!this.wheelOpen);
    return this.wheelOpen;
  }

  setWheelOpen(open) {
    this.wheelOpen = Boolean(open);
    this.overlay.style.opacity = this.wheelOpen ? '1' : '0';
    this.overlay.style.visibility = this.wheelOpen ? 'visible' : 'hidden';
    this.wheelEl.style.pointerEvents = this.wheelOpen ? 'auto' : 'none';
    this.wheelEl.style.transform = this.wheelOpen ? 'scale(1)' : 'scale(0.94)';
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

  /**
   * Resolves cloned NPC arm & hand bones for reactive Vice Wave replies.
   */
  _getNpcWaveBones(npc) {
    if (!npc?.pivot) return null;
    if (npc._waveBones) return npc._waveBones;

    const semantic = buildSemanticBoneMap(npc.pivot).boneMap;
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
    };
    return npc._waveBones;
  }

  /**
   * Resets upper-body / groove bone rotations cleanly on character switch (Tab) or emote cancel.
   */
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

    if (ch.animator?.mixer) {
      ch.animator.mixer.update(0);
    }
    ch.pivot.updateMatrixWorld(true);
  }

  handleNumberInput(input, activeChar) {
    this.activeCharacter = activeChar;
    if (!this.wheelOpen) return false;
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
    if (!ch || ch.inVehicle) return;
    const def = EMOTE_LIST.find((e) => e.id === emoteId);
    if (!def) return;

    this.activeEmote = def;
    this.emoteElapsed = 0;
    this.emoteWeight = 0;
    this.activeCharacter = ch;
    ch.emoting = emoteId === 'club_dance';

    // Trigger Vice Wave back on nearby NPCs within 8m using their cloned skeleton bones
    if (emoteId === 'vice_wave' && this.crowd?.npcs) {
      const pPos = ch.pivot.position;
      for (const npc of this.crowd.npcs) {
        if (!npc?.pivot) continue;
        const d = npc.pivot.position.distanceTo(pPos);
        if (d <= 8.0) {
          this._getNpcWaveBones(npc);
          this.npcWavers.set(npc, 2.8 + Math.random() * 0.6);
        }
      }
    }
  }

  cancel(targetChar = this.activeCharacter) {
    this.activeEmote = null;
    this.emoteWeight = 0;
    this._phoneProp.visible = false;
    if (this._phoneProp.parent) {
      this._phoneProp.parent.remove(this._phoneProp);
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

    // Soft 0.75m player-NPC separation so sidewalk NPCs step around Marcus/Lucia
    if (this.crowd?.npcs && activeChar) {
      applyPlayerNpcSeparation(this.crowd.npcs, activeChar, dt, 0.75);
    }

    if (input) {
      this.handleNumberInput(input, activeChar);
    }

    if (this.activeEmote && (!activeChar || activeChar.isMoving || activeChar.inVehicle)) {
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
      this._phoneProp.visible = false;
    }

    // Update nearby NPC reactive Vice Wave animations cleanly in character space
    for (const [npc, rem] of this.npcWavers.entries()) {
      const next = rem - dt;
      const bones = this._getNpcWaveBones(npc);
      if (next <= 0) {
        this.npcWavers.delete(npc);
        if (npc?.pivot?.userData?._restPose && bones) {
          restoreRigPose(
            npc.pivot,
            (bone) => bone === bones.rightUpperArm || bone === bones.rightLowerArm
          );
        }
      } else {
        this.npcWavers.set(npc, next);
        if (bones?.rightUpperArm && bones?.rightLowerArm && bones?.rightHand) {
          npc.pivot.updateMatrixWorld(true);
          this._getCharacterBasis(npc.pivot);
          const wave = Math.sin((3.2 - next) * 7.5) * 0.34;
          const upDir = this._composeDir(0.36, 0.56, 0.32);
          this._aimBoneToward(bones.rightUpperArm, bones.rightLowerArm, upDir, 0.85);
          const foreDir = this._composeDir(0.38, 0.16 + wave, 0.92);
          this._aimBoneToward(bones.rightLowerArm, bones.rightHand, foreDir, 0.88);
        }
      }
    }
  }

  /**
   * Computes orthonormal world-space character basis for a pivot facing local +Z:
   * _vF = forward (+Z), _vU = up (+Y), _vR = character's right (-X in right-handed Y-up).
   */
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

  /**
   * Rig-agnostic world-space directional bone aiming:
   * rotates `bone` so the vector `bone -> childBone` aligns smoothly toward `targetWorldDir`.
   * Guaranteed invariant to Mixamo / Three.js local bone roll axes—never twists arms behind the back.
   */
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
      // Keep left arm relaxed naturally at side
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

      // Subtle hip & knee groove without breaking foot grounding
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

      // Alternating bent arms grooving cleanly in front of the torso (no T-pose)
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
      // Right upper arm relaxed down-forward, forearm bent 90 deg cleanly in front of chest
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

      // Attach compact matte dark smartphone cleanly aligned to the right palm facing the character's head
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

        // Aim the phone screen (+Z of phoneProp) back toward the character's face/eyes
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
      // Elbows bent cleanly at shoulder height in front/side; forearms raised upward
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
      // Arms folded cleanly across lower chest in front of torso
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
    this.overlay?.remove();
  }
}