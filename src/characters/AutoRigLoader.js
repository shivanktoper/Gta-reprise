import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';

const TARGET_HEIGHT = 1.78;

const BONE_ALIASES = {
  hips: /(?:^|[:_.\s])(hips?|pelvis|root_?hip)$/i,
  spine: /(?:^|[:_.\s])(spine|spine0?1|waist|abdomen)$/i,
  spine1: /(?:^|[:_.\s])(spine1|spine0?2|chest|torso)$/i,
  spine2: /(?:^|[:_.\s])(spine2|spine0?3|upper_?chest)$/i,
  neck: /(?:^|[:_.\s])(neck|neck0?1)$/i,
  head: /(?:^|[:_.\s])(head)$/i,
  leftShoulder: /(?:^|[:_.\s])(left|l)[_.\s]?(shoulder|clavicle)$/i,
  leftUpperArm: /(?:^|[:_.\s])(left|l)[_.\s]?(arm|upper_?arm)$/i,
  leftLowerArm: /(?:^|[:_.\s])(left|l)[_.\s]?(forearm|lower_?arm|elbow)$/i,
  leftHand: /(?:^|[:_.\s])(left|l)[_.\s]?(hand|wrist)$/i,
  rightShoulder: /(?:^|[:_.\s])(right|r)[_.\s]?(shoulder|clavicle)$/i,
  rightUpperArm: /(?:^|[:_.\s])(right|r)[_.\s]?(arm|upper_?arm)$/i,
  rightLowerArm: /(?:^|[:_.\s])(right|r)[_.\s]?(forearm|lower_?arm|elbow)$/i,
  rightHand: /(?:^|[:_.\s])(right|r)[_.\s]?(hand|wrist)$/i,
  leftUpperLeg: /(?:^|[:_.\s])(left|l)[_.\s]?(up_?leg|thigh|upper_?leg)$/i,
  leftLowerLeg: /(?:^|[:_.\s])(left|l)[_.\s]?(leg|shin|calf|lower_?leg|knee)$/i,
  leftFoot: /(?:^|[:_.\s])(left|l)[_.\s]?(foot|ankle)$/i,
  leftToe: /(?:^|[:_.\s])(left|l)[_.\s]?(toe_?base|toe|ball)$/i,
  rightUpperLeg: /(?:^|[:_.\s])(right|r)[_.\s]?(up_?leg|thigh|upper_?leg)$/i,
  rightLowerLeg: /(?:^|[:_.\s])(right|r)[_.\s]?(leg|shin|calf|lower_?leg|knee)$/i,
  rightFoot: /(?:^|[:_.\s])(right|r)[_.\s]?(foot|ankle)$/i,
  rightToe: /(?:^|[:_.\s])(right|r)[_.\s]?(toe_?base|toe|ball)$/i,
};

const CLIP_ALIASES = {
  idle: /\b(idle|stand|breath|relax|wait)\b/i,
  walk: /\b(walk|stroll|strut|pace)\b/i,
  run: /\b(run|sprint|jog|dash)\b/i,
  turn: /\b(turn|pivot)\b/i,
  dance: /\b(dance|samba|groove)\b/i,
  agree: /\b(agree|nod|wave|greet)\b/i,
};

let sharedLoader = null;
let sharedDraco = null;

export function getSharedGLTFLoader() {
  if (!sharedLoader) {
    sharedLoader = new GLTFLoader();
    sharedDraco = new DRACOLoader();
    sharedDraco.setDecoderPath('/draco/gltf/');
    sharedDraco.preload();
    sharedLoader.setDRACOLoader(sharedDraco);
  }
  return sharedLoader;
}

/**
 * Strips Mixamo/Armature prefixes to improve cross-rig bone matching.
 */
function normalizeBoneKey(name) {
  return String(name || '')
    .replace(/^mixamorig\d*[:_]?/i, '')
    .replace(/^bip\d*[:_\s]?/i, '')
    .replace(/^armature[:_|]/i, '')
    .trim();
}

/**
 * Builds a semantic bone map from a skeleton or Object3D hierarchy.
 */
export function buildSemanticBoneMap(root) {
  const boneMap = {};
  const byName = new Map();
  const byNormalized = new Map();
  let primarySkinnedMesh = null;

  root.traverse((obj) => {
    if (obj.isSkinnedMesh && !primarySkinnedMesh) {
      primarySkinnedMesh = obj;
    }
    if (obj.isBone) {
      byName.set(obj.name, obj);
      byNormalized.set(normalizeBoneKey(obj.name).toLowerCase(), obj);
      for (const [semantic, regex] of Object.entries(BONE_ALIASES)) {
        if (!boneMap[semantic] && (regex.test(obj.name) || regex.test(normalizeBoneKey(obj.name)))) {
          boneMap[semantic] = obj;
        }
      }
    }
  });

  return { boneMap, byName, byNormalized, primarySkinnedMesh };
}

/**
 * Shared golden-hour rim lighting uniforms. Every character material references these same
 * objects, so the scene can retune them at runtime, e.g.
 *   RIM_UNIFORMS.uRimSunDirection.value.copy(sunLight.position).sub(sunLight.target.position).normalize();
 */
export const RIM_UNIFORMS = {
  uRimSunDirection: { value: new THREE.Vector3(-0.72, 0.26, -0.64).normalize() }, // world space, towards the sun
  uRimWarmColor: { value: new THREE.Color('#ff9a45') }, // sunset amber
  uRimCoolColor: { value: new THREE.Color('#27e0ff') }, // neon cyan
  uRimWarmIntensity: { value: 0.95 },
  uRimCoolIntensity: { value: 0.6 },
};

/**
 * Injects a two-tone Fresnel rim into a MeshPhysicalMaterial. Settings live in userData so the
 * effect can be re-applied after material.clone() (which does not copy onBeforeCompile).
 */
function applyRimLight(material, { strength = 1.0, power = 3.2 } = {}) {
  material.userData.viceRim = { strength, power };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, RIM_UNIFORMS);
    shader.uniforms.uRimStrength = { value: strength };
    shader.uniforms.uRimPower = { value: power };

    const anchor = shader.fragmentShader.includes('#include <opaque_fragment>')
      ? '#include <opaque_fragment>'
      : '#include <output_fragment>'; // three.js < r154

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uRimSunDirection;
        uniform vec3 uRimWarmColor;
        uniform vec3 uRimCoolColor;
        uniform float uRimWarmIntensity;
        uniform float uRimCoolIntensity;
        uniform float uRimStrength;
        uniform float uRimPower;`
      )
      .replace(
        anchor,
        `{
          vec3 rimViewDir = normalize( vViewPosition );
          float rimFresnel = pow( 1.0 - saturate( dot( normal, rimViewDir ) ), uRimPower );
          vec3 rimWorldNormal = inverseTransformDirection( normal, viewMatrix );
          float rimSunSide = saturate( dot( rimWorldNormal, uRimSunDirection ) * 0.5 + 0.5 );
          vec3 rimTint = uRimWarmColor * uRimWarmIntensity * rimSunSide * rimSunSide
            + uRimCoolColor * uRimCoolIntensity * ( 1.0 - rimSunSide ) * ( 1.0 - rimSunSide );
          // Suppress rim on ground-facing surfaces; keep a little albedo so it reads as light, not paint
          float rimSkyMask = smoothstep( -0.85, 0.1, rimWorldNormal.y );
          vec3 rimAlbedo = mix( vec3( 1.0 ), diffuseColor.rgb, 0.35 );
          outgoingLight += rimTint * rimAlbedo * ( rimFresnel * rimSkyMask * uRimStrength );
        }
        ${anchor}`
      );
  };
  material.customProgramCacheKey = () => 'vice-rim-v1';
  material.needsUpdate = true;
  return material;
}

/**
 * Classifies a material by name tokens. Single-atlas characters (skin and clothing in one
 * material) fall through to 'mixed'.
 */
function classifySurface(materialName = '', meshName = '') {
  const rules = [
    ['joint', /^joints?$/],
    ['hair', /^(hair\w*|(eye)?brows?|(eye)?lash(es)?|beard|mustache|moustache)$/],
    ['eye', /^(eyes?|eyeballs?|cornea|iris|visor|glass(es)?|lens)$/],
    ['skin', /^(skin|face|head|hands?|flesh)$/],
    ['fabric', /^(cloth(es|ing)?|fabric|shirt|tshirt|pants?|jeans|shorts|dress|skirt|jacket|coat|hoodie|vest|suit|top|bottom|shoes?|sneakers?|boots?|socks?|hat|cap)$/],
  ];
  for (const name of [materialName, meshName]) {
    const tokens = String(name)
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .toLowerCase()
      .split(/[^a-z]+/)
      .filter(Boolean);
    for (const [surface, regex] of rules) {
      if (tokens.some((t) => regex.test(t))) return surface;
    }
  }
  return 'mixed';
}

/**
 * Upgrades a standard GLB material into a physically rich MeshPhysicalMaterial,
 * preserving all embedded PBR textures and alpha properties.
 */
function upgradeToPhysicalMaterial(srcMat, { isCharacter = true, colorTint = null, meshName = '' } = {}) {
  if (!srcMat) return srcMat;

  let phys;
  if (srcMat.isMeshPhysicalMaterial) {
    phys = srcMat.clone(); // keeps KHR extension maps authored in the GLB
  } else {
    phys = new THREE.MeshPhysicalMaterial({
      name: srcMat.name,
      color: srcMat.color ? srcMat.color.clone() : new THREE.Color(0xffffff),
      map: srcMat.map || null,
      normalMap: srcMat.normalMap || null,
      normalScale: srcMat.normalScale ? srcMat.normalScale.clone() : new THREE.Vector2(1, 1),
      roughnessMap: srcMat.roughnessMap || null,
      roughness: srcMat.roughness !== undefined ? srcMat.roughness : 0.62,
      metalnessMap: srcMat.metalnessMap || null,
      metalness: srcMat.metalness !== undefined ? srcMat.metalness : 0.08,
      emissive: srcMat.emissive ? srcMat.emissive.clone() : new THREE.Color(0x000000),
      emissiveMap: srcMat.emissiveMap || null,
      emissiveIntensity: srcMat.emissiveIntensity ?? 1.0,
      aoMap: srcMat.aoMap || null,
      aoMapIntensity: srcMat.aoMapIntensity ?? 1.0,
      alphaMap: srcMat.alphaMap || null,
      transparent: Boolean(srcMat.transparent),
      opacity: srcMat.opacity ?? 1.0,
      alphaTest: srcMat.alphaTest ?? 0,
      side: srcMat.side ?? THREE.FrontSide,
      depthWrite: srcMat.depthWrite ?? true,
      vertexColors: Boolean(srcMat.vertexColors),
      flatShading: Boolean(srcMat.flatShading),
    });
  }
  phys.envMapIntensity = isCharacter ? 1.15 : 1.3;

  const surface = isCharacter ? classifySurface(srcMat.name, meshName) : 'prop';
  const rim = { strength: 1.0, power: 3.2 };

  if (surface === 'eye' || (surface === 'prop' && /visor|glass|eye/i.test(srcMat.name || ''))) {
    phys.roughness = 0.08;
    phys.metalness = 0.35;
    phys.clearcoat = 1.0;
    phys.clearcoatRoughness = 0.06;
    phys.envMapIntensity = 1.8;
    rim.strength = 0.25;
  } else if (surface === 'joint') {
    phys.roughness = 0.42;
    phys.metalness = 0.62;
    phys.clearcoat = 0.3;
    rim.strength = 0.8;
  } else if (surface === 'skin') {
    phys.roughness = 0.5;
    phys.roughnessMap = null; // the map would multiply the 0.50 target down
    phys.metalness = 0.0;
    phys.metalnessMap = null;
    phys.sheen = 0.0;
    phys.clearcoat = 0.08;
    phys.clearcoatRoughness = 0.5;
    rim.strength = 0.85;
    rim.power = 3.0;
  } else if (surface === 'hair') {
    phys.roughness = 0.45;
    phys.metalness = Math.min(phys.metalness, 0.08);
    phys.sheen = 0.2;
    phys.sheenRoughness = 0.45;
    phys.sheenColor = new THREE.Color(0xffc49a);
    rim.strength = 1.25;
    rim.power = 2.6;
  } else if (surface === 'fabric' || surface === 'mixed') {
    // 'mixed' atlases carry skin and cloth together: 0.50 base roughness serves both
    if (!phys.roughnessMap) phys.roughness = surface === 'fabric' ? 0.72 : 0.5;
    if (!phys.metalnessMap) phys.metalness = Math.min(phys.metalness, 0.08);
    phys.sheen = 0.38;
    phys.sheenRoughness = 0.62;
    phys.sheenColor = new THREE.Color(0xffd2c4);
    phys.clearcoat = 0.1;
    phys.clearcoatRoughness = 0.55;
  }

  if (colorTint) {
    phys.color.copy(colorTint);
  }

  if (isCharacter) applyRimLight(phys, rim);

  phys.needsUpdate = true;
  return phys;
}

/**
 * Classifies embedded AnimationClips by semantic name (`idle`, `walk`, `run`, etc.).
 */
function classifyClips(clips = []) {
  const mapped = {};
  for (const clip of clips) {
    const cleanName = clip.name || '';
    for (const [state, regex] of Object.entries(CLIP_ALIASES)) {
      if (!mapped[state] && regex.test(cleanName)) {
        mapped[state] = clip;
      }
    }
  }
  return mapped;
}

/**
 * Locks horizontal root drift on hips position tracks so velocity controllers drive movement cleanly.
 */
function lockHorizontalRootMotion(clip, hipBoneName) {
  if (!clip) return clip;
  const hipPattern = hipBoneName
    ? new RegExp(`${hipBoneName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\.position$`, 'i')
    : /(hips?|pelvis)\.position$/i;

  for (const track of clip.tracks) {
    if (hipPattern.test(track.name) && track.values.length >= 3) {
      const baseX = track.values[0];
      const baseZ = track.values[2];
      // Preserve vertical bobbing (Y or Z depending on bone axis by clamping only the largest forward drift)
      // Mixamo/Xbot keeps Y up, Michelle has Z-up under armature parent; compute axis variance safely.
      let minX = Infinity, maxX = -Infinity;
      let minY = Infinity, maxY = -Infinity;
      let minZ = Infinity, maxZ = -Infinity;
      for (let i = 0; i < track.values.length; i += 3) {
        const vx = track.values[i], vy = track.values[i + 1], vz = track.values[i + 2];
        if (vx < minX) minX = vx; if (vx > maxX) maxX = vx;
        if (vy < minY) minY = vy; if (vy > maxY) maxY = vy;
        if (vz < minZ) minZ = vz; if (vz > maxZ) maxZ = vz;
      }
      const rangeY = maxY - minY;
      const rangeZ = maxZ - minZ;
      if (rangeZ > rangeY * 1.5 && Math.abs(baseZ) < Math.abs(baseYFrom(track)) * 0.5) {
        // Y is vertical bobbing axis; lock X and Z
        for (let i = 0; i < track.values.length; i += 3) {
          track.values[i] = baseX;
          track.values[i + 2] = baseZ;
        }
      } else if (rangeY > rangeZ * 1.5 && Math.abs(baseZ) > Math.abs(baseYFrom(track)) * 2.0) {
        // Z is vertical bobbing axis (e.g. rotated Mixamo armature); lock X and Y
        const baseY = track.values[1];
        for (let i = 0; i < track.values.length; i += 3) {
          track.values[i] = baseX;
          track.values[i + 1] = baseY;
        }
      } else {
        for (let i = 0; i < track.values.length; i += 3) {
          track.values[i] = baseX;
          track.values[i + 2] = baseZ;
        }
      }
    }
  }
  return clip;
}

function baseYFrom(track) {
  return track.values[1] ?? 0;
}

/**
 * Normalizes a character wrapper group so feet rest at y = 0 and total height = targetHeight.
 */
function normalizeCharacterGroup(model, targetHeight = TARGET_HEIGHT, facingYawOffset = 0) {
  const pivot = new THREE.Group();
  const offsetGroup = new THREE.Group();
  offsetGroup.rotation.y = facingYawOffset;
  offsetGroup.add(model);
  pivot.add(offsetGroup);

  pivot.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(offsetGroup);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const scale = size.y > 0.01 ? targetHeight / size.y : 1;
  offsetGroup.scale.setScalar(scale);
  pivot.updateMatrixWorld(true);

  const scaledBox = new THREE.Box3().setFromObject(offsetGroup);
  const scaledCenter = new THREE.Vector3();
  scaledBox.getCenter(scaledCenter);

  offsetGroup.position.set(
    -scaledCenter.x,
    -scaledBox.min.y,
    -scaledCenter.z
  );
  pivot.updateMatrixWorld(true);

  return { pivot, scale, rawHeight: size.y };
}

/**
 * Retargets missing locomotion clips from a donor rig onto a target rig.
 * Uses world-space rest-pose delta retargeting via an AnimationMixer on the FULL donor hierarchy
 * (so sibling-hierarchy GLBs like Xbot/Michelle always animate cleanly), producing native
 * `<boneName>.quaternion` / `<hipName>.position` tracks that bind to any AnimationMixer(pivot).
 * Falls back to SkeletonUtils.retargetClip (with `.bones[name]` track normalization) if needed.
 */
export function retargetMissingClips(targetRig, donorRig, statesNeeded = ['idle', 'walk', 'run']) {
  const retargeted = {};
  const targetSkinned = targetRig.primarySkinnedMesh;
  const donorSkinned = donorRig.primarySkinnedMesh;

  if (!targetSkinned?.skeleton || !donorSkinned?.skeleton) {
    console.warn(`[AutoRigLoader] Cannot retarget clips to "${targetRig.name}": missing Skeleton.`);
    return retargeted;
  }

  // Build ordered targetBone -> donorBone pairs using exact/normalized/semantic matching
  const donorClone = SkeletonUtils.clone(donorRig.model);
  const targetClone = SkeletonUtils.clone(targetRig.model);

  const donorBonesByName = new Map();
  const donorBonesByNorm = new Map();
  donorClone.traverse((n) => {
    if (n.isBone) {
      donorBonesByName.set(n.name, n);
      donorBonesByNorm.set(normalizeBoneKey(n.name).toLowerCase(), n);
    }
  });

  const targetBones = [];
  targetClone.traverse((n) => {
    if (n.isBone) targetBones.push(n);
  });

  // Sort target bones parent-before-child so world matrices propagate accurately during baking
  const boneDepth = (b) => {
    let d = 0;
    let cur = b.parent;
    while (cur) { d++; cur = cur.parent; }
    return d;
  };
  targetBones.sort((a, b) => boneDepth(a) - boneDepth(b));

  // Pair each target bone with its corresponding donor bone
  const pairs = [];
  const namesMap = {};
  for (const tBone of targetBones) {
    let dBone = donorBonesByName.get(tBone.name);
    if (!dBone) dBone = donorBonesByNorm.get(normalizeBoneKey(tBone.name).toLowerCase());
    if (!dBone) {
      for (const [semantic, origTBone] of Object.entries(targetRig.boneMap)) {
        if (origTBone?.name === tBone.name && donorRig.boneMap[semantic]) {
          dBone = donorBonesByName.get(donorRig.boneMap[semantic].name);
          break;
        }
      }
    }
    if (dBone) {
      pairs.push({ tBone, dBone });
      namesMap[tBone.name] = dBone.name;
    }
  }

  if (pairs.length < 10) {
    console.warn(`[AutoRigLoader] Low bone overlap (${pairs.length}) retargeting ${donorRig.name} -> ${targetRig.name}.`);
    return retargeted;
  }

  // Keep native GLB hierarchy intact (already in exact authored T-pose with local T/R/S)
  // and update world matrices FIRST before sampling rest poses!
  const dWrap = new THREE.Group();
  dWrap.rotation.y = donorRig.facingYawOffset;
  dWrap.add(donorClone);
  const tWrap = new THREE.Group();
  tWrap.rotation.y = targetRig.facingYawOffset;
  tWrap.add(targetClone);

  const findSkinned = (obj) => {
    let found = null;
    obj.traverse((n) => { if (n.isSkinnedMesh && !found) found = n; });
    return found;
  };
  const dWorkSkinned = findSkinned(donorClone);
  const tWorkSkinned = findSkinned(targetClone);

  // IMPORTANT: Update world matrices so parent transforms (like Michelle's Character X:+90° scale:0.01)
  // are exact! Do NOT call skeleton.pose() on fresh GLB clones because it overwrites local scales/quats.
  dWrap.updateMatrixWorld(true);
  tWrap.updateMatrixWorld(true);

  const restDeltaQ = new Map(); // delta = donorRestWorldQ^-1 * targetRestWorldQ
  const tmpDonorQ = new THREE.Quaternion();
  const tmpTargetQ = new THREE.Quaternion();
  const tmpParentQ = new THREE.Quaternion();
  const tmpNewWorldQ = new THREE.Quaternion();
  const tmpLocalQ = new THREE.Quaternion();

  for (const { tBone, dBone } of pairs) {
    dBone.getWorldQuaternion(tmpDonorQ);
    tBone.getWorldQuaternion(tmpTargetQ);
    restDeltaQ.set(tBone.name, tmpDonorQ.clone().invert().multiply(tmpTargetQ));
  }

  // Detect hip vertical bobbing axis & height scaling ratio in upright world space
  const targetHipName = targetRig.boneMap.hips?.name;
  const donorHipName = donorRig.boneMap.hips?.name;
  const tHipNode = targetHipName ? pairs.find((p) => p.tBone.name === targetHipName)?.tBone : null;
  const dHipNode = donorHipName ? pairs.find((p) => p.dBone.name === donorHipName)?.dBone : null;
  const tHipRestWorldPos = tHipNode ? tHipNode.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3();
  const dHipRestWorldPos = dHipNode ? dHipNode.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3();
  const tHipParentWorldInv = new THREE.Matrix4();
  if (tHipNode?.parent) tHipParentWorldInv.copy(tHipNode.parent.matrixWorld).invert();
  const hipScale = dHipRestWorldPos.y > 0.01 ? tHipRestWorldPos.y / dHipRestWorldPos.y : 1;

  // Use a FULL AnimationMixer on dWrap (so sibling bone tracks animate correctly!)
  const donorMixer = new THREE.AnimationMixer(dWrap);
  const fps = 30;

  for (const state of statesNeeded) {
    if (targetRig.clips[state]) continue;
    const sourceClip = donorRig.clips[state];
    if (!sourceClip) continue;

    try {
      const duration = Math.max(0.1, sourceClip.duration);
      const frameCount = Math.max(2, Math.round(duration * fps) + 1);
      const dt = duration / (frameCount - 1);

      const times = new Float32Array(frameCount);
      const quatBuffers = new Map();
      for (const { tBone } of pairs) {
        quatBuffers.set(tBone.name, new Float32Array(frameCount * 4));
      }
      const hipPosBuf = tHipNode && dHipNode ? new Float32Array(frameCount * 3) : null;

      donorMixer.stopAllAction();
      const action = donorMixer.clipAction(sourceClip);
      action.reset();
      action.setLoop(THREE.LoopRepeat, Infinity);
      action.play();

      const dHipPos = new THREE.Vector3();
      const mappedHipWorld = new THREE.Vector3();
      const localHip = new THREE.Vector3();

      for (let f = 0; f < frameCount; f++) {
        times[f] = f * dt;
        donorMixer.setTime(f === frameCount - 1 ? Math.max(0, duration - 1e-4) : times[f]);
        dWrap.updateMatrixWorld(true);

        // Compute target local quaternions in strict parent-before-child order
        // Using fresh world matrices from parent ensures zero cumulative error across Z-up/Y-up armatures
        for (const { tBone, dBone } of pairs) {
          dBone.getWorldQuaternion(tmpDonorQ);
          tmpNewWorldQ.copy(tmpDonorQ).multiply(restDeltaQ.get(tBone.name));

          if (tBone.parent) {
            tBone.parent.getWorldQuaternion(tmpParentQ);
            tmpLocalQ.copy(tmpParentQ).invert().multiply(tmpNewWorldQ);
          } else {
            tmpLocalQ.copy(tmpNewWorldQ);
          }
          tmpLocalQ.normalize();

          tBone.quaternion.copy(tmpLocalQ);
          tBone.updateMatrix();
          if (tBone.parent) {
            tBone.matrixWorld.multiplyMatrices(tBone.parent.matrixWorld, tBone.matrix);
          } else {
            tBone.matrixWorld.copy(tBone.matrix);
          }

          const buf = quatBuffers.get(tBone.name);
          const off = f * 4;
          buf[off] = tmpLocalQ.x;
          buf[off + 1] = tmpLocalQ.y;
          buf[off + 2] = tmpLocalQ.z;
          buf[off + 3] = tmpLocalQ.w;
        }

        // Preserve vertical hip bobbing in target local space, locking horizontal drift
        if (hipPosBuf && tHipNode && dHipNode) {
          dHipNode.getWorldPosition(dHipPos);
          const bobY = (dHipPos.y - dHipRestWorldPos.y) * hipScale;
          mappedHipWorld.set(tHipRestWorldPos.x, tHipRestWorldPos.y + bobY, tHipRestWorldPos.z);
          if (tHipNode.parent) {
            localHip.copy(mappedHipWorld).applyMatrix4(tHipParentWorldInv);
          } else {
            localHip.copy(mappedHipWorld);
          }
          const hOff = f * 3;
          hipPosBuf[hOff] = localHip.x;
          hipPosBuf[hOff + 1] = localHip.y;
          hipPosBuf[hOff + 2] = localHip.z;
        }
      }

      const tracks = [];
      for (const { tBone } of pairs) {
        tracks.push(
          new THREE.QuaternionKeyframeTrack(`${tBone.name}.quaternion`, times, quatBuffers.get(tBone.name))
        );
      }
      if (hipPosBuf && tHipNode) {
        tracks.push(
          new THREE.VectorKeyframeTrack(`${tHipNode.name}.position`, times, hipPosBuf)
        );
      }

      const clip = new THREE.AnimationClip(state, duration, tracks);
      retargeted[state] = clip;
      targetRig.clips[state] = clip;
      console.info(
        `[AutoRigLoader] Retargeted "${state}" (${donorRig.name} -> ${targetRig.name}): ${tracks.length} native tracks, ${frameCount} frames.`
      );
    } catch (err) {
      console.warn(`[AutoRigLoader] Direct retarget "${state}" failed, trying SkeletonUtils.retargetClip fallback:`, err);
      try {
        const fbClip = SkeletonUtils.retargetClip(tWorkSkinned, dWorkSkinned, sourceClip, {
          hip: donorHipName || 'mixamorig:Hips',
          names: namesMap,
          scale: hipScale,
          preserveBoneMatrix: true,
          preserveBonePositions: true,
          fps: 30,
        });
        // Convert `.bones[boneName].prop` -> `boneName.prop` so AnimationMixer(pivot) binds cleanly
        for (const tr of fbClip.tracks) {
          tr.name = tr.name.replace(/^\.bones\[([^\]]+)\]\./, '$1.');
        }
        fbClip.name = state;
        retargeted[state] = fbClip;
        targetRig.clips[state] = fbClip;
      } catch (fbErr) {
        console.warn(`[AutoRigLoader] Fallback retarget "${state}" failed for ${targetRig.name}:`, fbErr);
      }
    }
  }

  donorMixer.stopAllAction();
  donorMixer.uncacheRoot(dWrap);
  return retargeted;
}

/**
 * Loads a character GLB, normalizes height to 1.78m, upgrades materials to PBR MeshPhysicalMaterial,
 * builds semantic bone & clip maps, and returns a rig descriptor ready for animation or cloning.
 */
export async function loadCharacterRig(url, {
  name = url,
  targetHeight = TARGET_HEIGHT,
  facingYawOffset = 0,
  onProgress = null,
} = {}) {
  const loader = getSharedGLTFLoader();
  const gltf = await new Promise((resolve, reject) => {
    loader.load(url, resolve, onProgress, reject);
  });

  const model = gltf.scene;
  const skinnedMeshes = [];
  const upgraded = new Map(); // share one upgraded material per source material + surface

  const upgrade = (mat, meshName) => {
    if (!mat) return mat;
    const key = `${mat.uuid}|${classifySurface(mat.name, meshName)}`;
    if (!upgraded.has(key)) {
      upgraded.set(key, upgradeToPhysicalMaterial(mat, { isCharacter: true, meshName }));
    }
    return upgraded.get(key);
  };

  model.traverse((obj) => {
    if (obj.isMesh || obj.isSkinnedMesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
      if (obj.isSkinnedMesh) {
        obj.frustumCulled = false;
        skinnedMeshes.push(obj);
      }
      if (Array.isArray(obj.material)) {
        obj.material = obj.material.map((m) => upgrade(m, obj.name));
      } else if (obj.material) {
        obj.material = upgrade(obj.material, obj.name);
      }
    }
  });

  if (skinnedMeshes.length === 0) {
    console.warn(`[AutoRigLoader] Asset "${name}" contains no SkinnedMesh.`);
  }

  const { pivot, scale, rawHeight } = normalizeCharacterGroup(model, targetHeight, facingYawOffset);
  const { boneMap, byName, byNormalized, primarySkinnedMesh } = buildSemanticBoneMap(model);
  const clips = classifyClips(gltf.animations || []);

  // Clone clips gently and strip horizontal root drift so movement matches velocity cleanly
  for (const [state, clip] of Object.entries(clips)) {
    const cloned = clip.clone();
    cloned.name = state;
    if (state === 'walk' || state === 'run' || state === 'idle') {
      lockHorizontalRootMotion(cloned, boneMap.hips?.name);
    }
    clips[state] = cloned;
  }

  return {
    name,
    url,
    gltf,
    model,
    pivot,
    scale,
    rawHeight,
    facingYawOffset,
    skinnedMeshes,
    primarySkinnedMesh,
    boneMap,
    byName,
    byNormalized,
    clips,
    rawClips: gltf.animations || [],
    hasSkeleton: skinnedMeshes.length > 0 && Boolean(primarySkinnedMesh?.skeleton),
  };
}

/**
 * Loads the drivable vehicle GLB (with DRACOLoader automatically enabled).
 */
export async function loadVehicleGLB(url, { onProgress = null } = {}) {
  const loader = getSharedGLTFLoader();
  return new Promise((resolve, reject) => {
    loader.load(url, resolve, onProgress, reject);
  });
}

/**
 * Clones a loaded character rig using SkeletonUtils.clone() with independent animation state.
 */
export function cloneCharacterRig(baseRig, { colorTint = null, tintFilter = null } = {}) {
  const clonedModel = SkeletonUtils.clone(baseRig.model);
  const clonedMaterials = [];

  clonedModel.traverse((obj) => {
    if (obj.isMesh || obj.isSkinnedMesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
      if (obj.isSkinnedMesh) {
        obj.frustumCulled = false;
      }
      if (colorTint && obj.material && !Array.isArray(obj.material)) {
        const shouldTint = !tintFilter || tintFilter(obj.material.name || '', obj.name || '');
        if (shouldTint) {
          const matCopy = obj.material.clone();
          matCopy.color.multiply(colorTint);
          // clone() drops onBeforeCompile, so the rim light has to be re-attached
          if (matCopy.userData.viceRim) applyRimLight(matCopy, matCopy.userData.viceRim);
          obj.material = matCopy;
          clonedMaterials.push(matCopy);
        }
      }
    }
  });

  const pivot = new THREE.Group();
  const offsetGroup = new THREE.Group();
  offsetGroup.rotation.y = baseRig.facingYawOffset;
  offsetGroup.scale.setScalar(baseRig.scale);
  offsetGroup.add(clonedModel);
  pivot.add(offsetGroup);

  // Align feet to y = 0 using the original normalized offset
  const srcOffset = baseRig.pivot.children[0];
  if (srcOffset) {
    offsetGroup.position.copy(srcOffset.position);
  }

  return {
    pivot,
    model: clonedModel,
    clips: baseRig.clips,
    boneMap: baseRig.boneMap,
    clonedMaterials,
    dispose() {
      for (const m of clonedMaterials) m.dispose();
    },
  };
}

/**
 * Smooth AnimationMixer crossfade state machine for any rigged character.
 */
export class CharacterAnimator {
  constructor(root, clips) {
    this.mixer = new THREE.AnimationMixer(root);
    this.actions = {};
    this.activeState = null;
    this.activeAction = null;
    this.clips = clips;

    for (const [state, clip] of Object.entries(clips)) {
      if (!clip) continue;
      const action = this.mixer.clipAction(clip);
      action.enabled = true;
      action.setLoop(THREE.LoopRepeat, Infinity);
      this.actions[state] = action;
    }

    // Start in idle if available, otherwise fall back to first available clip
    const startState = this.actions.idle
      ? 'idle'
      : Object.keys(this.actions)[0] || null;
    if (startState) {
      this.play(startState, { fadeDuration: 0, timeScale: 1 });
    }
  }

  play(state, { fadeDuration = 0.22, timeScale = 1 } = {}) {
    const resolved = this.actions[state]
      ? state
      : state === 'run' && this.actions.walk
        ? 'walk'
        : this.actions.idle
          ? 'idle'
          : Object.keys(this.actions)[0];

    if (!resolved) return;
    const nextAction = this.actions[resolved];

    if (this.activeAction === nextAction) {
      nextAction.setEffectiveTimeScale(timeScale);
      return;
    }

    nextAction.reset();
    nextAction.setEffectiveTimeScale(timeScale);
    nextAction.setEffectiveWeight(1);
    nextAction.play();

    if (this.activeAction && fadeDuration > 0) {
      nextAction.crossFadeFrom(this.activeAction, fadeDuration, false);
    }

    this.activeAction = nextAction;
    this.activeState = resolved;
  }

  randomizePhase() {
    if (this.activeAction && this.activeAction.getClip()) {
      this.activeAction.time = Math.random() * this.activeAction.getClip().duration;
    }
  }

  update(dt) {
    this.mixer.update(dt);
  }

  dispose() {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.mixer.getRoot());
  }
}
