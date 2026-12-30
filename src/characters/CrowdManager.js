
import * as THREE from 'three';
import { WORLD } from '../world/WorldLayout.js';
import { cloneCharacterRig, CharacterAnimator } from './AutoRigLoader.js';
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

// Curated Miami pastel/sunset/coastal outfit palettes applied to pedestrian rigs (never cloning Lucia)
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
];

/**
 * Spawns and updates autonomous skeletal pedestrians cloned with SkeletonUtils.clone()
 * strictly from civilian NPC templates (never spawning duplicate Lucia protagonist clones).
 * Uses sidewalk waypoint loops, crosswalk wait signals, spatial hash grid avoidance
 * for cafe tables/chairs & props, plus interactive [H] Help & [T] Street Side-Tasks.
 */
export class CrowdManager {
  constructor(
    scene,
    obstacles = [],
    { count = 15, enableInteractions = true, onCreditsChange = null, boxObstacles = null } = {}
  ) {
    this.scene = scene;
    this.obstacles = obstacles;
    this.boxObstacles = boxObstacles || [];
    this.targetCount = count;
    this.npcs = [];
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

  _createRoute(routeIndex) {
    const westX = WORLD.westWalkX;
    const eastX = WORLD.eastWalkX;
    const bwX = WORLD.boardwalkWalkX;

    switch (routeIndex % 4) {
      case 0:
        return [
          { x: westX, z: -56, isCrosswalk: true },
          { x: eastX, z: -56, isCrosswalk: true },
          { x: eastX, z: 0, isCrosswalk: true },
          { x: westX, z: 0, isCrosswalk: true },
        ];
      case 1:
        return [
          { x: westX, z: 0, isCrosswalk: true },
          { x: eastX, z: 0, isCrosswalk: true },
          { x: eastX, z: 56, isCrosswalk: true },
          { x: westX, z: 56, isCrosswalk: true },
        ];
      case 2:
        return [
          { x: westX + 0.35, z: -98, isCrosswalk: false },
          { x: westX + 0.55, z: 98, isCrosswalk: false },
        ];
      default:
        return [
          { x: bwX, z: -92, isCrosswalk: false },
          { x: bwX, z: 92, isCrosswalk: false },
          { x: eastX + 1.1, z: 86, isCrosswalk: false },
          { x: eastX + 1.1, z: -86, isCrosswalk: false },
        ];
    }
  }

  populate(baseRigs) {
    const validRigs = (baseRigs || []).filter((r) => r && r.hasSkeleton);
    if (validRigs.length === 0) {
      console.warn('[CrowdManager] No valid rigged character GLBs available for crowd.');
      return;
    }

    // Filter out protagonist_female / Lucia clones whenever civilian NPC rigs exist
    const nonProtagonistRigs = validRigs.filter(
      (r) => !/protagonist|lucia|female_hero|michelle/i.test(r.name || '')
    );
    const crowdTemplates = nonProtagonistRigs.length > 0 ? nonProtagonistRigs : validRigs;

    const rand = mulberry32(9001);

    for (let i = 0; i < this.targetCount; i++) {
      const template = crowdTemplates[i % crowdTemplates.length];
      const tintHex = NPC_TINTS[i % NPC_TINTS.length];

      const clone = cloneCharacterRig(template, {
        colorTint: new THREE.Color(tintHex),
        tintFilter: (matName) => !/joint|skin|eye|hair/i.test(matName),
      });

      // Subtle height & build diversity across pedestrians
      const heightScale = 0.94 + (i % 5) * 0.03;
      clone.pivot.scale.setScalar(heightScale);

      const route = this._createRoute(i);
      const startWpIdx = i % route.length;
      const nextWpIdx = (startWpIdx + 1) % route.length;
      const a = route[startWpIdx];
      const b = route[nextWpIdx];
      const frac = 0.1 + rand() * 0.8;

      const sx = THREE.MathUtils.lerp(a.x, b.x, frac) + (rand() - 0.5) * 0.8;
      const sz = THREE.MathUtils.lerp(a.z, b.z, frac) + (rand() - 0.5) * 0.8;
      const sy = sampleGroundHeight(sx, sz);

      clone.pivot.position.set(sx, sy, sz);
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
        clone,
        pivot: clone.pivot,
        animator,
        route,
        waypointIdx: nextWpIdx,
        yaw,
        baseSpeed,
        speed: baseSpeed,
        waiting: false,
        avoidOffset: new THREE.Vector3(),
        animAccum: rand() * 0.05,
        pausedTimer: 0,
      });
    }
  }

  _gridKey(cx, cz) {
    return `${cx},${cz}`;
  }

  _rebuildSpatialGrid() {
    this.spatialGrid.clear();
    for (let i = 0; i < this.npcs.length; i++) {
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
    this._elapsed += dt;
    if (this.npcs.length === 0) return;

    this._rebuildSpatialGrid();

    for (let i = 0; i < this.npcs.length; i++) {
      const npc = this.npcs[i];
      const pos = npc.pivot.position;
      const wp = npc.route[npc.waypointIdx];

      if (npc.pausedTimer > 0) {
        npc.pausedTimer -= dt;
        npc.speed = THREE.MathUtils.lerp(npc.speed, 0, Math.min(1, dt * 8));
        npc.animator.play('idle', { fadeDuration: 0.25, timeScale: 1 });
        npc.animator.update(dt);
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

      // Steer cleanly around poles, palm trunks, cafe tables, cafe chairs, trash bins & benches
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
        npc.speed = THREE.MathUtils.lerp(npc.speed, 0, Math.min(1, dt * 8));
      } else if (vLen > 0.05) {
        vx /= vLen;
        vz /= vLen;
        const desiredSpeed = npc.waiting ? 0.35 : npc.baseSpeed;
        npc.speed = THREE.MathUtils.lerp(npc.speed, desiredSpeed, Math.min(1, dt * 5));

        const targetYaw = Math.atan2(vx, vz);
        let diff = targetYaw - npc.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        npc.yaw += diff * Math.min(1, dt * 6.5);

        pos.x += vx * npc.speed * dt;
        pos.z += vz * npc.speed * dt;
      } else {
        npc.speed = THREE.MathUtils.lerp(npc.speed, 0, Math.min(1, dt * 6));
      }

      // Hard fallback push-out against cafe tables/chairs & solid obstacle circles so NPCs never clip inside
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

      pos.x = THREE.MathUtils.clamp(pos.x, WORLD.bounds.minX + 0.5, WORLD.bounds.maxX - 4);
      pos.z = THREE.MathUtils.clamp(pos.z, WORLD.bounds.minZ + 1, WORLD.bounds.maxZ - 1);
      pos.y = THREE.MathUtils.lerp(pos.y, sampleGroundHeight(pos.x, pos.z), Math.min(1, dt * 12));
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
      npc.animAccum += dt;
      const interval = distToCam > 55 ? 0.08 : distToCam > 28 ? 0.033 : 0;
      if (npc.animAccum >= interval) {
        npc.animator.update(npc.animAccum);
        npc.animAccum = 0;
      }
    }

    this.interaction?.update(dt, this._elapsed, { playerPos, inVehicle });
  }

  dispose() {
    this.interaction?.dispose();
    for (const npc of this.npcs) {
      npc.animator.dispose();
      npc.clone.dispose();
    }
    this.npcs = [];
    this.scene.remove(this.group);
  }
}