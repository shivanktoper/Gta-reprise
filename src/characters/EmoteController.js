import * as THREE from 'three';
import { buildSemanticBoneMap, restoreRigPose } from './AutoRigLoader.js';

export const EMOTE_LIST = [
  { id: 'vice_wave', key: '1', label: 'Vice Wave', icon: '👋', color: '#d4b26a', duration: 3.2 },
  { id: 'club_dance', key: '2', label: 'Club Dance', icon: '🕺', color: '#d4b26a', duration: 8.0 },
  { id: 'check_phone', key: '3', label: 'Check Phone', icon: '📱', color: '#d4b26a', duration: 5.0 },
  { id: 'fist_pump', key: '4', label: 'Fist Pump', icon: '✊', color: '#d4b26a', duration: 3.6 },
  { id: 'hands_up', key: '5', label: 'Hands Up', icon: '🙌', color: '#d4b26a', duration: 4.5 },
  { id: 'curb_chill', key: '6', label: 'Curb Chill', icon: '😎', color: '#d4b26a', duration: 6.5 },
];

const UPPER_BODY_BONE_KEYS = [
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
];

/**
 * Controls the B-key Radial Emote Wheel (1-6), procedural bone emote poses layered over
 * skeletal idle/dance clips, properly scaled Mixamo phone prop, reactive NPC wave-backs,
 * and clean upper-body bone reset on character switch (Tab) or emote completion.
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
    this._tmpEuler = new THREE.Euler();
    this._tmpQuat = new THREE.Quaternion();
    this._tmpVec = new THREE.Vector3();
    this._phoneProp = this._createPhoneProp();

    this._buildUI();
  }

  _createPhoneProp() {
    const grp = new THREE.Group();
    grp.name = 'EmotePhoneProp';
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(0.075, 0.14, 0.012),
      new THREE.MeshStandardMaterial({ color: '#14161e', roughness: 0.25, metalness: 0.7 })
    );
    const screen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.066, 0.124),
      new THREE.MeshBasicMaterial({ color: new THREE.Color('#8be9ff').multiplyScalar(1.25) })
    );
    screen.position.z = 0.007;
    grp.add(body, screen);
    grp.visible = false;
    return grp;
  }

  _buildUI() {
    this.overlay = document.createElement('div');
    this.overlay.id = 'emote-wheel-overlay';
    Object.assign(this.overlay.style, {
      position: 'fixed',
      inset: '0',
      display: 'none',
      alignItems: 'center',
      justifyContent: 'center',
      pointerEvents: 'none',
      zIndex: '45',
      background: 'radial-gradient(circle, rgba(8,10,14,0.45) 0%, rgba(8,10,14,0) 64%)',
    });

    const wheel = document.createElement('div');
    Object.assign(wheel.style, {
      position: 'relative',
      width: '300px',
      height: '300px',
      borderRadius: '50%',
      background: 'rgba(10, 12, 16, 0.72)',
      border: '1px solid rgba(255, 255, 255, 0.08)',
      boxShadow: '0 16px 40px rgba(0, 0, 0, 0.45)',
      backdropFilter: 'blur(12px)',
      WebkitBackdropFilter: 'blur(12px)',
      pointerEvents: 'auto',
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
    wheel.appendChild(centerLabel);

    EMOTE_LIST.forEach((em, idx) => {
      const angle = (idx / EMOTE_LIST.length) * Math.PI * 2 - Math.PI / 2;
      const r = 104;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.innerHTML = `
        <span style="font-size:18px;line-height:1;">${em.icon}</span>
        <span style="font-size:9px;font-weight:600;letter-spacing:0.12em;text-transform:uppercase;margin-top:4px;">${em.key}. ${em.label}</span>
      `;
      Object.assign(btn.style, {
        position: 'absolute',
        left: `${150 + Math.cos(angle) * r}px`,
        top: `${150 + Math.sin(angle) * r}px`,
        transform: 'translate(-50%, -50%)',
        width: '92px',
        height: '56px',
        borderRadius: '6px',
        border: '1px solid rgba(255, 255, 255, 0.08)',
        background: 'rgba(10, 12, 16, 0.78)',
        color: '#eef0f4',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        cursor: 'pointer',
        fontFamily: '"Inter", "Segoe UI", system-ui, -apple-system, sans-serif',
        backdropFilter: 'blur(12px)',
        transition: 'transform 0.12s ease, border-color 0.12s ease, background 0.12s ease',
      });
      btn.addEventListener('mouseenter', () => {
        btn.style.transform = 'translate(-50%, -50%) scale(1.06)';
        btn.style.borderColor = 'rgba(212, 178, 106, 0.5)';
        btn.style.background = 'rgba(20, 24, 32, 0.92)';
      });
      btn.addEventListener('mouseleave', () => {
        btn.style.transform = 'translate(-50%, -50%) scale(1)';
        btn.style.borderColor = 'rgba(255, 255, 255, 0.08)';
        btn.style.background = 'rgba(10, 12, 16, 0.78)';
      });
      btn.addEventListener('click', () => {
        this.triggerEmote(em.id, this.activeCharacter);
        this.setWheelOpen(false);
      });
      wheel.appendChild(btn);
    });

    this.overlay.appendChild(wheel);
    document.body.appendChild(this.overlay);
  }

  toggleWheel() {
    this.setWheelOpen(!this.wheelOpen);
    return this.wheelOpen;
  }

  setWheelOpen(open) {
    this.wheelOpen = Boolean(open);
    this.overlay.style.display = this.wheelOpen ? 'flex' : 'none';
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
   * Traverses each cloned NPC's own `npc.pivot` skeleton for RightArm / RightForeArm
   * (or semantic rightUpperArm / rightLowerArm) so wave-backs move the cloned instance.
   */
  _getNpcWaveBones(npc) {
    if (!npc?.pivot) return null;
    if (npc._waveBones) return npc._waveBones;

    let upper = null;
    let lower = null;
    npc.pivot.traverse((obj) => {
      if (!obj.isBone) return;
      const n = obj.name || '';
      if (!upper && /rightarm|rightupperarm|right_upper_?arm|r_upperarm/i.test(n)) {
        upper = obj;
      } else if (!lower && /rightforearm|rightlowerarm|right_lower_?arm|r_forearm/i.test(n)) {
        lower = obj;
      }
    });

    if (!upper || !lower) {
      const semantic = buildSemanticBoneMap(npc.pivot).boneMap;
      upper = upper || semantic.rightUpperArm || null;
      lower = lower || semantic.rightLowerArm || null;
    }

    npc._waveBones = { rightUpperArm: upper, rightLowerArm: lower };
    return npc._waveBones;
  }

  /**
   * Resets upper-body additive bone rotations cleanly on character switch (Tab) or emote cancel.
   */
  resetUpperBodyBones(ch) {
    if (!ch?.pivot) return;
    ch.emoting = false;

    const bones = this._getCharacterBones(ch);
    const upperSet = new Set();
    if (bones) {
      for (const k of UPPER_BODY_BONE_KEYS) {
        if (bones[k]) upperSet.add(bones[k]);
      }
    }

    if (ch.pivot.userData?._restPose && upperSet.size > 0) {
      restoreRigPose(ch.pivot, (bone) => upperSet.has(bone));
    } else if (bones) {
      for (const bone of upperSet) {
        bone.rotation.set(0, 0, 0);
      }
    }

    // Force immediate mixer re-evaluation so no residual additive arm twist survives Tab switch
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

    if (emoteId === 'vice_wave' && this.crowd?.npcs) {
      const pPos = ch.pivot.position;
      for (const npc of this.crowd.npcs) {
        if (!npc?.pivot) continue;
        const d = npc.pivot.position.distanceTo(pPos);
        if (d < 12.0) {
          this._getNpcWaveBones(npc);
          this.npcWavers.set(npc, 2.8 + Math.random() * 0.8);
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
    // Detect Tab character switch and cleanly reset upper-body additive rotations on both characters
    if (this._prevCharacter && this._prevCharacter !== activeChar) {
      this.cancel(this._prevCharacter);
      this.resetUpperBodyBones(activeChar);
    }
    this._prevCharacter = activeChar;
    this.activeCharacter = activeChar;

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
        this.emoteWeight = Math.min(1, this.emoteWeight + dt * 6.5);
        this._applyCharacterPose(activeChar, this.activeEmote.id, this.emoteElapsed, this.emoteWeight);
      }
    } else {
      this.emoteWeight = Math.max(0, this.emoteWeight - dt * 6.5);
      this._phoneProp.visible = false;
    }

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
        if (bones?.rightUpperArm && bones?.rightLowerArm) {
          const wave = Math.sin((3.2 - next) * 9.0) * 0.38;
          this._blendBoneEuler(bones.rightUpperArm, -0.35, 0, -2.1 + wave * 0.3, 0.82);
          this._blendBoneEuler(bones.rightLowerArm, 0, 0, -0.55 + wave, 0.82);
        }
      }
    }
  }

  _blendBoneEuler(bone, rx, ry, rz, weight) {
    if (!bone) return;
    this._tmpEuler.set(rx, ry, rz, 'XYZ');
    this._tmpQuat.setFromEuler(this._tmpEuler);
    bone.quaternion.slerp(this._tmpQuat, Math.min(1, weight));
  }

  _applyCharacterPose(ch, emoteId, t, w) {
    const bones = this._getCharacterBones(ch);
    if (!bones) return;

    if (emoteId === 'check_phone' && bones.rightHand) {
      if (this._phoneProp.parent !== bones.rightHand) {
        bones.rightHand.updateWorldMatrix(true, false);
        bones.rightHand.getWorldScale(this._tmpVec);
        const avgHandWorldScale = (this._tmpVec.x + this._tmpVec.y + this._tmpVec.z) / 3;
        // Compensate for Mixamo 0.01 Armature scale (avgHandWorldScale ~0.01 -> 100x prop scale)
        const baseInvScale = 1 / Math.max(0.01, ch.rig?.scale || 1);
        const mixamoCompScale = avgHandWorldScale < 0.2 ? 100 : 1;
        const propScale = baseInvScale * mixamoCompScale;

        this._phoneProp.scale.setScalar(propScale);
        this._phoneProp.position.set(0, 0.06 * propScale, 0.04 * propScale);
        this._phoneProp.rotation.set(-0.4, 0, 0);
        bones.rightHand.add(this._phoneProp);
      }
      this._phoneProp.visible = true;
    } else {
      this._phoneProp.visible = false;
    }

    if (emoteId === 'vice_wave') {
      const wave = Math.sin(t * 8.5) * 0.38;
      this._blendBoneEuler(bones.rightUpperArm, -0.3, 0.2, -2.2 + wave * 0.25, w * 0.85);
      this._blendBoneEuler(bones.rightLowerArm, 0.1, 0, -0.65 + wave, w * 0.85);
      this._blendBoneEuler(bones.head, -0.06, -0.1, wave * 0.1, w * 0.5);
    } else if (emoteId === 'club_dance') {
      const beat = Math.sin(t * 7.2);
      const half = Math.sin(t * 3.6);
      this._blendBoneEuler(bones.spine1, 0.06 * beat, half * 0.22, beat * 0.08, w * 0.65);
      this._blendBoneEuler(bones.rightUpperArm, -0.45 + beat * 0.25, 0.2, -0.85 - beat * 0.25, w * 0.72);
      this._blendBoneEuler(bones.leftUpperArm, -0.45 - beat * 0.25, -0.2, 0.85 + beat * 0.25, w * 0.72);
      this._blendBoneEuler(bones.rightLowerArm, -0.9, 0, -0.35, w * 0.72);
      this._blendBoneEuler(bones.leftLowerArm, -0.9, 0, 0.35, w * 0.72);
      this._blendBoneEuler(bones.head, 0.08 * beat, half * 0.14, 0, w * 0.6);
    } else if (emoteId === 'check_phone') {
      this._blendBoneEuler(bones.rightUpperArm, -0.68, 0.42, -0.35, w * 0.88);
      this._blendBoneEuler(bones.rightLowerArm, -1.15, -0.25, 0.22, w * 0.88);
      this._blendBoneEuler(bones.head, 0.42, -0.14, 0, w * 0.82);
      this._blendBoneEuler(bones.spine1, 0.08, 0, 0, w * 0.55);
    } else if (emoteId === 'fist_pump') {
      const pump = Math.max(0, Math.sin(t * 7.0));
      this._blendBoneEuler(bones.rightUpperArm, -0.4 - pump * 0.75, 0.2, -2.05 - pump * 0.3, w * 0.88);
      this._blendBoneEuler(bones.rightLowerArm, -0.35, 0, -0.85 + pump * 0.45, w * 0.88);
      this._blendBoneEuler(bones.spine1, -0.06 * pump, 0, 0, w * 0.6);
    } else if (emoteId === 'hands_up') {
      const sway = Math.sin(t * 3.0) * 0.08;
      this._blendBoneEuler(bones.rightUpperArm, -0.35, 0.15, -2.4 + sway, w * 0.9);
      this._blendBoneEuler(bones.leftUpperArm, -0.35, -0.15, 2.4 - sway, w * 0.9);
      this._blendBoneEuler(bones.rightLowerArm, -0.3, 0, -0.35, w * 0.9);
      this._blendBoneEuler(bones.leftLowerArm, -0.3, 0, 0.35, w * 0.9);
    } else if (emoteId === 'curb_chill') {
      this._blendBoneEuler(bones.rightUpperArm, -0.45, 0.68, -0.28, w * 0.82);
      this._blendBoneEuler(bones.leftUpperArm, -0.45, -0.68, 0.28, w * 0.82);
      this._blendBoneEuler(bones.rightLowerArm, -0.95, 0, 0.35, w * 0.82);
      this._blendBoneEuler(bones.leftLowerArm, -0.95, 0, -0.35, w * 0.82);
      this._blendBoneEuler(bones.spine1, -0.08, 0.06, 0.04, w * 0.65);
    }
  }

  dispose() {
    this.cancel();
    this.overlay?.remove();
  }
}