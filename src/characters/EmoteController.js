import * as THREE from 'three';

export const EMOTE_LIST = [
  { id: 'vice_wave', key: '1', label: 'Vice Wave', icon: '👋', color: '#3cf2ff', duration: 3.2 },
  { id: 'club_dance', key: '2', label: 'Club Dance', icon: '🕺', color: '#ff4eb8', duration: 8.0 },
  { id: 'check_phone', key: '3', label: 'Check Phone', icon: '📱', color: '#5ef2b8', duration: 5.0 },
  { id: 'fist_pump', key: '4', label: 'Fist Pump', icon: '✊', color: '#ffba52', duration: 3.6 },
  { id: 'hands_up', key: '5', label: 'Hands Up', icon: '🙌', color: '#ff6b6b', duration: 4.5 },
  { id: 'curb_chill', key: '6', label: 'Curb Chill', icon: '😎', color: '#b48eff', duration: 6.5 },
];

/**
 * Controls the B-key Radial Emote Wheel (1-6), procedural bone emote poses layered over
 * skeletal idle/dance clips, glowing phone prop, and reactive NPC wave-backs.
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

    this.npcWavers = new Map();
    this._tmpEuler = new THREE.Euler();
    this._tmpQuat = new THREE.Quaternion();
    this._phoneProp = this._createPhoneProp();

    this._buildUI();
  }

  _createPhoneProp() {
    const grp = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(0.075, 0.14, 0.012),
      new THREE.MeshStandardMaterial({ color: '#14161e', roughness: 0.25, metalness: 0.7 })
    );
    const screen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.066, 0.124),
      new THREE.MeshBasicMaterial({ color: new THREE.Color('#3cf2ff').multiplyScalar(1.35) })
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
      background: 'radial-gradient(circle, rgba(12,8,24,0.36) 0%, rgba(12,8,24,0) 62%)',
    });

    const wheel = document.createElement('div');
    Object.assign(wheel.style, {
      position: 'relative',
      width: '300px',
      height: '300px',
      borderRadius: '50%',
      background: 'rgba(14, 11, 28, 0.84)',
      border: '2px solid rgba(60, 242, 255, 0.45)',
      boxShadow: '0 0 38px rgba(255, 78, 184, 0.28), inset 0 0 28px rgba(60, 242, 255, 0.14)',
      backdropFilter: 'blur(10px)',
      pointerEvents: 'auto',
    });

    const centerLabel = document.createElement('div');
    centerLabel.innerHTML = '<div style="font-size:11px;letter-spacing:2px;color:#3cf2ff;font-weight:700;">EMOTES</div><div style="font-size:10px;color:#cfc8e2;margin-top:3px;">1-6 or Click · [B]</div>';
    Object.assign(centerLabel.style, {
      position: 'absolute',
      left: '50%',
      top: '50%',
      transform: 'translate(-50%, -50%)',
      textAlign: 'center',
      fontFamily: 'system-ui, -apple-system, sans-serif',
      pointerEvents: 'none',
    });
    wheel.appendChild(centerLabel);

    EMOTE_LIST.forEach((em, idx) => {
      const angle = (idx / EMOTE_LIST.length) * Math.PI * 2 - Math.PI / 2;
      const r = 104;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.innerHTML = `
        <span style="font-size:20px;line-height:1;">${em.icon}</span>
        <span style="font-size:10px;font-weight:700;letter-spacing:0.4px;margin-top:2px;">${em.key}. ${em.label}</span>
      `;
      Object.assign(btn.style, {
        position: 'absolute',
        left: `${150 + Math.cos(angle) * r}px`,
        top: `${150 + Math.sin(angle) * r}px`,
        transform: 'translate(-50%, -50%)',
        width: '86px',
        height: '58px',
        borderRadius: '14px',
        border: `1.5px solid ${em.color}`,
        background: 'rgba(26, 20, 44, 0.92)',
        color: '#f8f5ff',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        cursor: 'pointer',
        fontFamily: 'system-ui, -apple-system, sans-serif',
        boxShadow: `0 0 14px ${em.color}44`,
        transition: 'transform 0.12s ease, background 0.12s ease',
      });
      btn.addEventListener('mouseenter', () => {
        btn.style.transform = 'translate(-50%, -50%) scale(1.08)';
        btn.style.background = 'rgba(48, 34, 78, 0.98)';
      });
      btn.addEventListener('mouseleave', () => {
        btn.style.transform = 'translate(-50%, -50%) scale(1)';
        btn.style.background = 'rgba(26, 20, 44, 0.92)';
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
    this.activeCharacter = ch;

    if (emoteId === 'club_dance') {
      ch.emoting = true;
    } else {
      ch.emoting = false;
    }

    if (emoteId === 'vice_wave' && this.crowd?.npcs) {
      const pPos = ch.pivot.position;
      for (const npc of this.crowd.npcs) {
        const d = npc.pivot.position.distanceTo(pPos);
        if (d < 11.0) {
          this.npcWavers.set(npc, 2.8 + Math.random() * 0.8);
        }
      }
    }
  }

  cancel() {
    this.activeEmote = null;
    this._phoneProp.visible = false;
    if (this._phoneProp.parent) {
      this._phoneProp.parent.remove(this._phoneProp);
    }
  }

  update(dt, activeChar, input) {
    this.activeCharacter = activeChar;

    if (input) {
      this.handleNumberInput(input, activeChar);
    }

    if (this.activeEmote && (!activeChar || activeChar.isMoving || activeChar.inVehicle)) {
      this.cancel();
    }

    if (this.activeEmote) {
      this.emoteElapsed += dt;
      if (this.emoteElapsed >= this.activeEmote.duration) {
        if (activeChar) activeChar.emoting = false;
        this.cancel();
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
      if (next <= 0) {
        this.npcWavers.delete(npc);
      } else {
        this.npcWavers.set(npc, next);
        const bones = npc.rig?.boneMap || npc.boneMap;
        if (bones?.rightUpperArm && bones?.rightLowerArm) {
          const wave = Math.sin((3.2 - next) * 9.0) * 0.35;
          this._blendBoneEuler(bones.rightUpperArm, -0.35, 0, -2.1 + wave * 0.3, 0.78);
          this._blendBoneEuler(bones.rightLowerArm, 0, 0, -0.55 + wave, 0.78);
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
    const bones = ch?.rig?.boneMap;
    if (!bones) return;

    if (emoteId === 'check_phone' && bones.rightHand) {
      if (this._phoneProp.parent !== bones.rightHand) {
        const invScale = 1 / Math.max(0.01, ch.rig.scale || 1);
        this._phoneProp.scale.setScalar(invScale);
        this._phoneProp.position.set(0, 0.06 * invScale, 0.04 * invScale);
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