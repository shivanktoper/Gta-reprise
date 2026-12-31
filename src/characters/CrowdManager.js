
import * as THREE from 'three';
import { WORLD } from '../world/WorldLayout.js';
import {
  cloneCharacterRig,
  CharacterAnimator,
  isMannequinRig,
  preloadRocketboxCast,
  getRocketboxRoleRig,
  registerRocketboxRoleRig,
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

/**
 * Populates all 5 regions with diverse Microsoft Rocketbox human .glb pedestrians
 * (`police_officer_male.glb`, `police_officer_female.glb`, `construction_worker_male.glb`,
 * `formal_female_guest.glb`, `streetwear_companion_male.glb`, `streetwear_companion_female.glb`)
 * with cached materials, clean sidewalk grounding, persistent Story NPCs (HP = 250 on respawn),
 * and Red-Carpet Celebrity Movie Stars.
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
    this._elapsed = 0;

    this.interaction = enableInteractions
      ? new NpcInteractionSystem(this.scene, this, { onCreditsChange })
      : null;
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
    animator.play(npc.speed > 0.45 ? 'walk' : 'idle', { fadeDuration: 0, timeScale: npc.baseSpeed / 1.65 });
    animator.randomizePhase();

    npc.clone = clone;
    npc.pivot = clone.pivot;
    npc.animator = animator;
    npc.roleKey = roleKey;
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
      const startAnim = spec.id.startsWith('celeb_') && animator.actions.agree ? 'agree' : 'idle';
      animator.play(startAnim, { fadeDuration: 0, timeScale: 1 });
      animator.randomizePhase();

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
        avoidOffset: new THREE.Vector3(),
        animAccum: 0,
        pausedTimer: 999999,
      };
      this.storyNpcs.push(storyEntry);
      this.npcs.push(storyEntry);
    }

    for (let i = 0; i < this.targetCount; i++) {
      const { template, roleKey } = this._pickRoleForPedestrian(i, crowdTemplates);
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

      const route = this._createRegionRoute(i);
      const startWpIdx = i % route.length;
      const nextWpIdx = (startWpIdx + 1) % route.length;
      const a = route[startWpIdx];
      const b = route[nextWpIdx];
      const frac = 0.1 + rand() * 0.8;

      const rawX = THREE.MathUtils.lerp(a.x, b.x, frac) + (rand() - 0.5) * 0.9;
      const rawZ = THREE.MathUtils.lerp(a.z, b.z, frac) + (rand() - 0.5) * 0.9;
      const clamped = this._clampToBounds(rawX, rawZ);
      const sy = sampleGroundHeight(clamped.x, clamped.z);

      clone.pivot.position.set(clamped.x, sy, clamped.z);
      const yaw = Math.atan2(b.x - a.x, b.z - a.z);
      clone.pivot.rotation.y = yaw;
      clone.pivot.name = `NPC_${i}_${template.name}`;
      this.group.add(clone.pivot);

      const animator = new CharacterAnimator(clone.pivot, clone.clips);
      const baseSpeed = 1.25 + rand() * 0.95;
      animator.play('walk', { fadeDuration: 0, timeScale: baseSpeed / 1.65 });
      animator.randomizePhase();

      this.npcs.push({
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
        avoidOffset: new THREE.Vector3(),
        animAccum: rand() * 0.05,
        pausedTimer: 0,
      });
    }

    // Asynchronously load the full 6-character Rocketbox cast if not already in baseRigs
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

  update(
    dt,
    {
      crosswalkGreen = true,
      playerPos = null,
      cameraPos = null,
      carPos = null,
      inVehicle = false,
      extraObstacles = null,
    } = {}
  ) {
    const safeDt = Math.min(Math.max(dt || 0.016, 0.001), 0.05);
    this._elapsed += safeDt;
    if (this.npcs.length === 0) return;

    this._rebuildSpatialGrid();

    for (let i = 0; i < this.npcs.length; i++) {
      const npc = this.npcs[i];
      if (!npc?.pivot || npc.hiddenBySwitch) continue;
      const pos = npc.pivot.position;

      if (npc.dead) {
        npc.pausedTimer -= safeDt;
        if (npc.pausedTimer <= 0) {
          npc.dead = false;
          // Preserve Story NPC 250 HP on respawn
          npc.hp = npc.isStoryNpc ? (npc.maxHp || 250) : 100;
          npc.pivot.rotation.x = 0;
          npc.pivot.position.y = sampleGroundHeight(pos.x, pos.z);
        }
        continue;
      }

      if (npc.knockbackVel && npc.knockbackVel.lengthSq() > 0.02) {
        pos.addScaledVector(npc.knockbackVel, safeDt);
        npc.knockbackVel.multiplyScalar(Math.max(0, 1 - safeDt * 7));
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
        npc.animator.play(poseAnim, { fadeDuration: 0.25, timeScale: 1 });
        npc.animator.update(safeDt);
        continue;
      }

      const wp = npc.route[npc.waypointIdx];

      if (npc.pausedTimer > 0) {
        npc.pausedTimer -= safeDt;
        npc.speed = THREE.MathUtils.lerp(npc.speed, 0, Math.min(1, safeDt * 8));
        npc.animator.play('idle', { fadeDuration: 0.25, timeScale: 1 });
        npc.animator.update(safeDt);
        continue;
      }

      const dx = wp.x - pos.x;
      const dz = wp.z - pos.z;
      const distSq = dx * dx + dz * dz;

      const onRoad = Math.abs(pos.x) < WORLD.roadHalfWidth + 0.35;
      const targetAcrossRoad = Math.sign(wp.x) !== Math.sign(pos.x) && Math.abs(wp.x) > WORLD.roadHalfWidth;
      const nearCurb = Math.abs(Math.abs(pos.x) - WORLD.roadHalfWidth) < 2.2;

      npc.waiting = false;
      if (!crosswalkGreen && wp.isCrosswalk && targetAcrossRoad && nearCurb && !onRoad) {
        npc.waiting = true;
      }

      if (carPos && wp.isCrosswalk && Math.abs(pos.z - carPos.z) < 6 && Math.abs(pos.x - carPos.x) < 4.5 && !onRoad) {
        npc.waiting = true;
      }

      if (distSq < 1.5 * 1.5) {
        npc.waypointIdx = (npc.waypointIdx + 1) % npc.route.length;
      }

      let dirX = 0;
      let dirZ = 0;
      if (!npc.waiting && distSq > 0.01) {
        const inv = 1 / Math.sqrt(distSq);
        dirX = dx * inv;
        dirZ = dz * inv;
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

      let vx = dirX + steerX * 0.72;
      let vz = dirZ + steerZ * 0.72;
      const vLen = Math.hypot(vx, vz);

      if (npc.waiting && vLen < 0.35) {
        npc.speed = THREE.MathUtils.lerp(npc.speed, 0, Math.min(1, safeDt * 8));
      } else if (vLen > 0.05) {
        vx /= vLen;
        vz /= vLen;
        const desiredSpeed = npc.waiting ? 0.35 : npc.baseSpeed;
        npc.speed = THREE.MathUtils.lerp(npc.speed, desiredSpeed, Math.min(1, safeDt * 5));

        const targetYaw = Math.atan2(vx, vz);
        let diff = targetYaw - npc.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        npc.yaw += diff * Math.min(1, safeDt * 6.5);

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

      pos.x = THREE.MathUtils.clamp(pos.x, WORLD.bounds.minX + 0.5, Math.min(WORLD.bounds.maxX - 4, 61.5));
      pos.z = THREE.MathUtils.clamp(pos.z, WORLD.bounds.minZ + 1, WORLD.bounds.maxZ - 1);
      pos.y = THREE.MathUtils.lerp(pos.y, sampleGroundHeight(pos.x, pos.z), Math.min(1, safeDt * 12));
      npc.pivot.rotation.y = npc.yaw;

      if (npc.speed > 0.45) {
        npc.animator.play('walk', { fadeDuration: 0.25, timeScale: Math.max(0.7, npc.speed / 1.55) });
      } else {
        npc.animator.play('idle', { fadeDuration: 0.25, timeScale: 1 });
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
    this.interaction?.dispose();
    for (const npc of this.npcs) {
      npc.animator.dispose();
      npc.clone.dispose();
    }
    this.npcs = [];
    this.storyNpcs = [];
    this.scene.remove(this.group);
  }
}
