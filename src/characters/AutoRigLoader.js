
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { enqueueAssetLoad } from '../core/AssetLoadQueue.js';

const TARGET_HEIGHT = 1.78;
const FOOT_GROUND_BIAS = 0.0;

export const ROCKETBOX_ROLES = {
  police_male: 'police_officer_male.glb',
  police_female: 'police_officer_female.glb',
  construction: 'construction_worker_male.glb',
  formal_female: 'formal_female_guest.glb',
  companion_male: 'streetwear_companion_male.glb',
  companion_female: 'streetwear_companion_female.glb',
};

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
  leftToe: /(?:^|[:_.\s])(left|l)[_.\s]?(toe_?base|toe0?|ball)$/i,
  rightUpperLeg: /(?:^|[:_.\s])(right|r)[_.\s]?(up_?leg|thigh|upper_?leg)$/i,
  rightLowerLeg: /(?:^|[:_.\s])(right|r)[_.\s]?(leg|shin|calf|lower_?leg|knee)$/i,
  rightFoot: /(?:^|[:_.\s])(right|r)[_.\s]?(foot|ankle)$/i,
  rightToe: /(?:^|[:_.\s])(right|r)[_.\s]?(toe_?base|toe0?|ball)$/i,
};

// Underscore-safe & camelCase-safe animation clip matching (e.g. idle_breathe, sit_chair, phone_call)
const CLIP_ALIASES = {
  idle: /(?:^|[^a-z])(idle|stand(?:ing)?|breath(?:e|ing)?|relax|wait)(?:[^a-z]|$)/i,
  walk: /(?:^|[^a-z])(walk(?:ing)?|stroll|strut|pace)(?:[^a-z]|$)/i,
  run: /(?:^|[^a-z])(run(?:ning)?|sprint(?:ing)?|jog(?:ging)?|dash)(?:[^a-z]|$)/i,
  turn: /(?:^|[^a-z])(turn(?:ing)?|pivot)(?:[^a-z]|$)/i,
  dance: /(?:^|[^a-z])(dance|samba|groove)(?:[^a-z]|$)/i,
  agree: /(?:^|[^a-z])(agree|nod|wave|greet)(?:[^a-z]|$)/i,
  sit: /(?:^|[^a-z])(sit(?:ting)?(?:_[a-z0-9]+)?|seat(?:ed)?|chair|bench)(?:[^a-z]|$)/i,
  phone: /(?:^|[^a-z])(phone(?:_[a-z0-9]+)?|cell|call(?:ing)?|text(?:ing)?|mobile|smart)(?:[^a-z]|$)/i,
  talk: /(?:^|[^a-z])(talk(?:ing)?(?:_[a-z0-9]+)?|chat|converse|speak|discuss)(?:[^a-z]|$)/i,
  drink: /(?:^|[^a-z])(drink(?:ing)?(?:_[a-z0-9]+)?|sip|beverage|coffee|cup|bar)(?:[^a-z]|$)/i,
  umbrella: /(?:^|[^a-z])(umbrella|rain(?:_?walk)?|parasol|hold_?umbrella)(?:[^a-z]|$)/i,
};

const PRESERVED_AMBIENT_CLIP_REGEX = /^(sit|phone|talk|drink|umbrella)(?:[_\-.]|$)/i;

const NPC_WARDROBE_PALETTES = [
  { skin: '#d49572', jacket: '#e05b7b', shirt: '#f6efe8', pants: '#232a3b', shoe: '#e8e2da', hair: '#1d1410', cap: '#1a202c' },
  { skin: '#a96844', jacket: '#1b9aa8', shirt: '#f2ece4', pants: '#bcae96', shoe: '#f2eee8', hair: '#141110', cap: '#0d4e5a' },
  { skin: '#e0ab86', jacket: '#39b08e', shirt: '#ffffff', pants: '#2d3446', shoe: '#dcd6ce', hair: '#4a2b1a', cap: '#22453b' },
  { skin: '#7c482e', jacket: '#ebaa38', shirt: '#f8f4ee', pants: '#1c202b', shoe: '#ece8e0', hair: '#110f0f', cap: '#2a2218' },
  { skin: '#cc8a63', jacket: '#7d5cc6', shirt: '#f3ede5', pants: '#323a4f', shoe: '#242730', hair: '#311e15', cap: '#2e2448' },
  { skin: '#b97752', jacket: '#dc5448', shirt: '#ede6dc', pants: '#22364c', shoe: '#e2dbd2', hair: '#1e1613', cap: '#4f1e1b' },
  { skin: '#e4b392', jacket: '#2d72c4', shirt: '#f9f6f1', pants: '#c8b89f', shoe: '#ede8e0', hair: '#693c23', cap: '#1a365d' },
  { skin: '#95583b', jacket: '#d6689a', shirt: '#f5efe7', pants: '#252934', shoe: '#e4dfd7', hair: '#161211', cap: '#401b2d' },
  { skin: '#c4835b', jacket: '#283244', shirt: '#f2b862', pants: '#1e2430', shoe: '#e9e5dd', hair: '#271a14', cap: '#1c222e' },
  { skin: '#d89d76', jacket: '#c94c65', shirt: '#f4f0ea', pants: '#374151', shoe: '#dcd6ce', hair: '#3d2518', cap: '#52222d' },
  { skin: '#865035', jacket: '#42a8b8', shirt: '#f6f2eb', pants: '#282d3a', shoe: '#f0ece5', hair: '#131010', cap: '#1e3c42' },
  { skin: '#dfaa85', jacket: '#578b5e', shirt: '#f7f3ec', pants: '#2d313d', shoe: '#e5e0d8', hair: '#55321e', cap: '#283d2b' },
  { skin: '#b1714d', jacket: '#d97a3e', shirt: '#fbf7f0', pants: '#262d3d', shoe: '#ebe6de', hair: '#1b1411', cap: '#4a2a16' },
  { skin: '#dfb190', jacket: '#2e3a59', shirt: '#e6f4f6', pants: '#8f7d68', shoe: '#f2efe9', hair: '#7a4d2c', cap: '#182236' },
  { skin: '#6e3f28', jacket: '#9a436e', shirt: '#f5efe7', pants: '#1a1f29', shoe: '#e2dcd3', hair: '#0f0d0d', cap: '#3b1c2c' },
  { skin: '#cfa07c', jacket: '#264653', shirt: '#f4a261', pants: '#2b2d42', shoe: '#edf2f4', hair: '#2c1e16', cap: '#1d323b' },
];

let npcCloneCounter = 0;
let sharedLoader = null;
let sharedDraco = null;
let sharedFabricNormalMap = null;
let cachedCrowdDonorRig = null;
let cachedFemaleCrowdDonorRig = null;
let rocketboxCastPromise = null;
let rocketboxCastHydrationEnabled = false;
let deferredRocketboxCastWaiters = [];
const rocketboxRoleRigs = new Map();
const loadedRigRegistry = new Set();
export const roles = {};

// Shared accessory, role/palette material & sheen caches across all character clones
const SHARED_ACCESSORY_MATS = {
  frameMat: null,
  lensMat: null,
  capMats: new Map(),
  beardMats: new Map(),
  watchMats: new Map(),
  sheenColors: new Map(),
};
const SHARED_ROLE_PALETTE_MATS = new Map();
const SHARED_MATERIAL_REFS = new Map();
const SHARED_ACCESSORY_GEOS = new Map();

function getSharedSheenColor(hex) {
  if (!SHARED_ACCESSORY_MATS.sheenColors.has(hex)) {
    SHARED_ACCESSORY_MATS.sheenColors.set(hex, new THREE.Color(hex));
  }
  return SHARED_ACCESSORY_MATS.sheenColors.get(hex);
}

function getSharedAccessoryGeo(key, factory) {
  if (!SHARED_ACCESSORY_GEOS.has(key)) {
    SHARED_ACCESSORY_GEOS.set(key, factory());
  }
  return SHARED_ACCESSORY_GEOS.get(key);
}

function retainCachedMaterial(cacheKey, mat) {
  SHARED_MATERIAL_REFS.set(cacheKey, (SHARED_MATERIAL_REFS.get(cacheKey) || 0) + 1);
  return mat;
}

function releaseCachedMaterial(cacheKey) {
  const count = SHARED_MATERIAL_REFS.get(cacheKey) || 0;
  if (count <= 1) {
    SHARED_MATERIAL_REFS.delete(cacheKey);
    const mat = SHARED_ROLE_PALETTE_MATS.get(cacheKey);
    if (mat) {
      mat.dispose();
      SHARED_ROLE_PALETTE_MATS.delete(cacheKey);
    }
  } else {
    SHARED_MATERIAL_REFS.set(cacheKey, count - 1);
  }
}

export function getCachedCrowdDonorRig() {
  return cachedCrowdDonorRig || cachedFemaleCrowdDonorRig;
}

export function getCachedMaleDonorRig() {
  return cachedCrowdDonorRig || rocketboxRoleRigs.get('companion_male') || rocketboxRoleRigs.get('construction') || null;
}

export function getCachedFemaleDonorRig() {
  return cachedFemaleCrowdDonorRig || rocketboxRoleRigs.get('formal_female') || rocketboxRoleRigs.get('companion_female') || null;
}

export function getRocketboxRoleRig(roleKey) {
  return rocketboxRoleRigs.get(roleKey) || roles[roleKey] || null;
}

export function getLoadedRocketboxCast() {
  return Array.from(rocketboxRoleRigs.values());
}

export function isFemaleCharacterRig(rig) {
  const tag = `${rig?.name || ''} ${rig?.url || ''}`.toLowerCase();
  return /female|woman|girl|lucia|michelle|lady|formal_female|elena|scarlett/i.test(tag);
}

export function registerRocketboxRoleRig(rig) {
  if (!rig || isMannequinRig(rig)) return;
  const tag = `${rig.name || ''} ${rig.url || ''}`.toLowerCase();
  for (const [roleKey, file] of Object.entries(ROCKETBOX_ROLES)) {
    const stem = file.replace(/\.glb$/i, '');
    if (tag.includes(stem) || tag.includes(roleKey)) {
      rocketboxRoleRigs.set(roleKey, rig);
      roles[roleKey] = rig;
    }
  }
  if (/police/i.test(tag) && /female/i.test(tag) && !rocketboxRoleRigs.has('police_female')) {
    rocketboxRoleRigs.set('police_female', rig);
    roles.police_female = rig;
  } else if (/police/i.test(tag) && !/female/i.test(tag) && !rocketboxRoleRigs.has('police_male')) {
    rocketboxRoleRigs.set('police_male', rig);
    roles.police_male = rig;
  }

  if (rig.hasSkeleton && !isLuciaCharacterRig(rig)) {
    if (isFemaleCharacterRig(rig)) {
      if (!cachedFemaleCrowdDonorRig || /npc|ped|crowd|rocketbox|formal_female|police_officer_female/i.test(tag)) {
        cachedFemaleCrowdDonorRig = rig;
      }
    } else if (!/marcus|protagonist_male|hero/i.test(tag)) {
      if (!cachedCrowdDonorRig || /npc|ped|crowd|rocketbox|streetwear_companion_male|construction/i.test(tag)) {
        cachedCrowdDonorRig = rig;
      }
    }
  }

  // Hydrate any previously loaded rigs that lacked idle/walk/run/ambient clips
  if (rig.clips?.idle && rig.clips?.walk) {
    for (const prevRig of loadedRigRegistry) {
      if (prevRig !== rig && prevRig.hasSkeleton && (!prevRig.clips?.idle || !prevRig.clips?.walk)) {
        retargetMissingClips(prevRig, rig, [
          'idle', 'walk', 'run', 'agree', 'dance', 'sit', 'phone', 'talk', 'drink', 'umbrella',
        ]);
      }
    }
  }
}

function collectManifestUrls(node, found = []) {
  if (!node) return found;
  if (typeof node === 'string') {
    if (/\.glb($|\?)/i.test(node)) found.push(node);
    return found;
  }
  if (Array.isArray(node)) {
    for (const item of node) collectManifestUrls(item, found);
    return found;
  }
  if (typeof node === 'object') {
    for (const val of Object.values(node)) collectManifestUrls(val, found);
  }
  return found;
}

function resolveManifestAssetUrl(rawUrl, manifestPath) {
  if (!rawUrl) return null;
  if (/^https?:/i.test(rawUrl)) return rawUrl;
  const cleaned = rawUrl.replace(/^\.\//, '');
  if (cleaned.startsWith('/')) {
    if (/^\/models\/(chars|characters|npcs)\//i.test(cleaned)) return cleaned;
    return cleaned;
  }
  if (/^models\//i.test(cleaned)) {
    return `/${cleaned}`;
  }
  if (/^(chars|characters|npcs)\//i.test(cleaned)) {
    return `/models/${cleaned}`;
  }
  const dir = manifestPath.replace(/^\.\//, '/').replace(/\/[^/]*$/, '');
  if (dir.endsWith('/chars')) {
    return `${dir}/${cleaned}`;
  }
  if (dir.endsWith('/models')) {
    return `/models/chars/${cleaned}`;
  }
  return `/models/chars/${cleaned}`;
}

export function enableRocketboxCastHydration() {
  if (rocketboxCastHydrationEnabled) return rocketboxCastPromise || Promise.resolve(rocketboxRoleRigs);
  rocketboxCastHydrationEnabled = true;
  const waiters = deferredRocketboxCastWaiters;
  deferredRocketboxCastWaiters = [];
  const promise = preloadRocketboxCast();
  promise.then(
    (value) => waiters.forEach((w) => w.resolve(value)),
    (error) => waiters.forEach((w) => w.reject(error))
  );
  return promise;
}

export function preloadRocketboxCast() {
  if (!rocketboxCastHydrationEnabled) {
    return new Promise((resolve, reject) => deferredRocketboxCastWaiters.push({ resolve, reject }));
  }
  if (rocketboxCastPromise) return rocketboxCastPromise;

  rocketboxCastPromise = (async () => {
    const manifestMap = new Map();
    if (typeof fetch === 'function') {
      const manifestPaths = [
        '/models/chars/asset-manifest.json',
        '/models/asset-manifest.json',
        '/asset-manifest.json',
        './models/chars/asset-manifest.json',
        './models/asset-manifest.json',
        './asset-manifest.json',
      ];
      for (const manifestPath of manifestPaths) {
        try {
          const res = await fetch(manifestPath);
          if (res.ok) {
            const json = await res.json();
            const urls = collectManifestUrls(json);
            for (const rawUrl of urls) {
              const resolved = resolveManifestAssetUrl(rawUrl, manifestPath);
              if (!resolved) continue;
              for (const [roleKey, file] of Object.entries(ROCKETBOX_ROLES)) {
                if (resolved.toLowerCase().includes(file.toLowerCase())) {
                  if (!manifestMap.has(roleKey)) manifestMap.set(roleKey, []);
                  manifestMap.get(roleKey).push(resolved);
                }
              }
            }
            if (manifestMap.size > 0) break;
          }
        } catch {
          // Try next manifest path
        }
      }
    }

    const donorKeys = ['companion_male', 'companion_female', 'police_male', 'construction'];
    const entries = donorKeys.map((key) => [key, ROCKETBOX_ROLES[key]]);
    for (const [roleKey, file] of entries) {
        if (rocketboxRoleRigs.has(roleKey)) continue;
        const candidates = [];
        if (manifestMap.has(roleKey)) {
          for (const u of manifestMap.get(roleKey)) {
            if (!candidates.includes(u)) candidates.push(u);
          }
        }
        const standardCandidates = [
          `/models/chars/${file}`,
          `/models/characters/${file}`,
          `/models/npcs/${file}`,
          `/models/${file}`,
        ];
        for (const u of standardCandidates) {
          if (!candidates.includes(u)) candidates.push(u);
        }

        for (const url of candidates) {
          try {
            const rig = await loadCharacterRig(url, {
              name: file.replace(/\.glb$/i, ''),
              style: roleKey === 'companion_male' ? 'marcus_vice' : 'default',
            });
            if (rig && rig.hasSkeleton && !isMannequinRig(rig)) {
              rocketboxRoleRigs.set(roleKey, rig);
              roles[roleKey] = rig;
              break;
            }
          } catch {
            // Try next candidate URL
          }
        }
        if (entries.some(([key]) => !rocketboxRoleRigs.has(key))) {
          await new Promise((resolve) => setTimeout(resolve, 250));
        }
    }

    const maleDonor =
      getCachedMaleDonorRig()?.clips?.walk
        ? getCachedMaleDonorRig()
        : Array.from(rocketboxRoleRigs.values()).find((r) => !isFemaleCharacterRig(r) && r.clips?.walk && r.clips?.idle) || null;
    const femaleDonor =
      getCachedFemaleDonorRig()?.clips?.walk
        ? getCachedFemaleDonorRig()
        : Array.from(rocketboxRoleRigs.values()).find((r) => isFemaleCharacterRig(r) && r.clips?.walk && r.clips?.idle) || null;
    const fallbackDonor =
      maleDonor ||
      femaleDonor ||
      Array.from(rocketboxRoleRigs.values()).find((r) => r.clips?.walk && r.clips?.idle) ||
      (cachedCrowdDonorRig?.clips?.walk ? cachedCrowdDonorRig : null);

    if (fallbackDonor) {
      const targetStates = ['idle', 'walk', 'run', 'agree', 'dance', 'sit', 'phone', 'talk', 'drink', 'umbrella'];
      for (const rig of rocketboxRoleRigs.values()) {
        if (!rig.clips?.idle || !rig.clips?.walk || !rig.clips?.run) {
          const donor = isFemaleCharacterRig(rig) ? (femaleDonor || fallbackDonor) : (maleDonor || fallbackDonor);
          retargetMissingClips(rig, donor, targetStates);
        }
      }
      for (const rig of loadedRigRegistry) {
        if (rig.hasSkeleton && (!rig.clips?.idle || !rig.clips?.walk)) {
          const donor = isFemaleCharacterRig(rig) ? (femaleDonor || fallbackDonor) : (maleDonor || fallbackDonor);
          retargetMissingClips(rig, donor, targetStates);
          // Retarget one rig, then yield so gameplay and rendering stay responsive.
          await new Promise((resolve) => setTimeout(resolve, 250));
        }
      }
    }

    rocketboxRoleRigs.roles = roles;
    return rocketboxRoleRigs;
  })();

  return rocketboxCastPromise;
}

export function getSharedGLTFLoader() {
  if (!sharedLoader) {
    sharedLoader = new GLTFLoader();
    sharedDraco = new DRACOLoader();
    sharedDraco.setDecoderPath('/draco/gltf/');
    sharedDraco.preload();
    sharedLoader.setDRACOLoader(sharedDraco);
    sharedLoader.setMeshoptDecoder(MeshoptDecoder);
  }
  return sharedLoader;
}

function getSharedFabricNormalMap() {
  if (sharedFabricNormalMap) return sharedFabricNormalMap;
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const twill = ((x + y) % 4) < 2 ? 1.0 : -1.0;
      const warp = Math.sin((x / size) * Math.PI * 16) * 0.45;
      const weft = Math.sin((y / size) * Math.PI * 16) * 0.45;
      const nx = THREE.MathUtils.clamp(0.5 + (warp + twill * 0.25) * 0.28, 0, 1);
      const ny = THREE.MathUtils.clamp(0.5 + (weft - twill * 0.25) * 0.28, 0, 1);
      const i = (y * size + x) * 4;
      data[i] = Math.round(nx * 255);
      data[i + 1] = Math.round(ny * 255);
      data[i + 2] = 242;
      data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 16);
  tex.needsUpdate = true;
  sharedFabricNormalMap = tex;
  return tex;
}

function isMechanicalOrStrayPropMesh(obj) {
  const rawName = String(obj?.name || '');
  const splitName = rawName.replace(/([a-z])([A-Z])/g, '$1 $2');
  const strayRegex = /(?:^|[^a-z])(beta_?joints?|alpha_?joints?|joints?|leaf\d*|leaves\d*|foliage\d*|twig\d*|branch\d*|palm_?frond\d*|frond\d*)(?:[^a-z]|$)/i;
  if (strayRegex.test(rawName) || strayRegex.test(splitName)) {
    return true;
  }
  const mats = Array.isArray(obj?.material) ? obj.material : [obj?.material];
  return mats.some((m) => {
    const mName = String(m?.name || '');
    const mSplit = mName.replace(/([a-z])([A-Z])/g, '$1 $2');
    return strayRegex.test(mName) || strayRegex.test(mSplit);
  });
}

export function isMannequinRig(rig) {
  const tag = `${rig?.name || ''} ${rig?.url || ''}`;
  if (/xbot|ybot|mannequin|robot/i.test(tag)) return true;
  const mats = (rig?.skinnedMeshes || []).flatMap((sm) =>
    Array.isArray(sm.material) ? sm.material : [sm.material]
  );
  return mats.some((m) => /beta_surface|alpha_surface|beta_joints|alpha_joints/i.test(m?.name || ''));
}

export function isLuciaCharacterRig(rig) {
  const tag = `${rig?.name || ''} ${rig?.url || ''}`;
  return /michelle|lucia|streetwear_companion_female/i.test(tag);
}

function normalizeBoneKey(name) {
  return String(name || '')
    .replace(/^mixamorig\d*[:_]?/i, '')
    .replace(/^bip\d*[:_\s]?/i, '')
    .replace(/^armature[:_|]/i, '')
    .trim();
}

export function buildSemanticBoneMap(root) {
  const boneMap = {};
  const byName = new Map();
  const byNormalized = new Map();
  let primarySkinnedMesh = null;

  root.traverse((obj) => {
    if (obj.isSkinnedMesh && obj.visible && !isMechanicalOrStrayPropMesh(obj) && !primarySkinnedMesh) {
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

  if (!primarySkinnedMesh) {
    root.traverse((obj) => {
      if (obj.isSkinnedMesh && !isMechanicalOrStrayPropMesh(obj) && !primarySkinnedMesh) {
        primarySkinnedMesh = obj;
      }
    });
  }

  return { boneMap, byName, byNormalized, primarySkinnedMesh };
}

export function captureRigRestPose(root) {
  const rest = new Map();
  root.traverse((obj) => {
    if (obj.isBone) {
      rest.set(obj, {
        position: obj.position.clone(),
        quaternion: obj.quaternion.clone(),
        scale: obj.scale.clone(),
      });
    }
  });
  root.userData._restPose = rest;
  return rest;
}

export function restoreRigPose(root, filterFn = null) {
  const rest = root?.userData?._restPose;
  if (!rest) return;
  for (const [bone, pose] of rest.entries()) {
    if (!filterFn || filterFn(bone)) {
      bone.position.copy(pose.position);
      bone.quaternion.copy(pose.quaternion);
      bone.scale.copy(pose.scale);
    }
  }
}

export const RIM_UNIFORMS = {
  uRimSunDirection: { value: new THREE.Vector3(-0.72, 0.26, -0.64).normalize() },
  uRimWarmColor: { value: new THREE.Color('#ff9a45') },
  uRimCoolColor: { value: new THREE.Color('#27e0ff') },
  uRimWarmIntensity: { value: 0.72 },
  uRimCoolIntensity: { value: 0.42 },
};

function applyCharacterShaders(material) {
  const rim = material.userData.viceRim || { strength: 0.85, power: 3.3 };
  const surfaceMode = material.userData.viceSurfaceType ?? 0.0;
  const street = material.userData.viceStreetwear || null;
  const rocketboxEnhance = material.userData.rocketboxEnhance || null;

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, RIM_UNIFORMS);
    shader.uniforms.uRimStrength = { value: rim.strength };
    shader.uniforms.uRimPower = { value: rim.power };
    shader.uniforms.uSurfaceType = { value: surfaceMode };

    if (street || rocketboxEnhance) {
      const bindToPivot = (street || rocketboxEnhance).bindToPivot;
      shader.uniforms.uViceBindToPivot = { value: bindToPivot };

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform mat4 uViceBindToPivot;
          varying vec3 vViceBindPos;`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          vViceBindPos = ( uViceBindToPivot * vec4( position, 1.0 ) ).xyz;`
        );
    }

    if (street) {
      shader.uniforms.uViceSkinColor = { value: street.skinColor };
      shader.uniforms.uViceShirtColor = { value: street.shirtColor };
      shader.uniforms.uVicePantsColor = { value: street.pantsColor };
      shader.uniforms.uViceShoeColor = { value: street.shoeColor };
      shader.uniforms.uViceHairColor = { value: street.hairColor };
      shader.uniforms.uViceJacketColor = { value: street.jacketColor };
      shader.uniforms.uViceStubbleAmount = { value: street.stubbleAmount ?? 0.0 };
    } else if (rocketboxEnhance) {
      shader.uniforms.uViceHairColor = { value: rocketboxEnhance.hairColor };
      shader.uniforms.uViceStubbleAmount = { value: rocketboxEnhance.stubbleAmount ?? 0.0 };
      shader.uniforms.uViceJacketTint = { value: rocketboxEnhance.jacketTint };
      shader.uniforms.uVicePantsTint = { value: rocketboxEnhance.pantsTint };
      shader.uniforms.uViceTintWeight = { value: rocketboxEnhance.tintWeight ?? 0.0 };
    }

    const anchor = shader.fragmentShader.includes('#include <opaque_fragment>')
      ? '#include <opaque_fragment>'
      : '#include <output_fragment>';

    let frag = shader.fragmentShader.replace(
      '#include <common>',
      `#include <common>
      uniform vec3 uRimSunDirection;
      uniform vec3 uRimWarmColor;
      uniform vec3 uRimCoolColor;
      uniform float uRimWarmIntensity;
      uniform float uRimCoolIntensity;
      uniform float uRimStrength;
      uniform float uRimPower;
      uniform float uSurfaceType;
      float viceInvSmooth(float lo, float hi, float x) {
        return 1.0 - smoothstep(lo, hi, x);
      }
      ${(street || rocketboxEnhance) ? 'varying vec3 vViceBindPos;' : ''}
      ${street ? `
      uniform vec3 uViceSkinColor;
      uniform vec3 uViceShirtColor;
      uniform vec3 uVicePantsColor;
      uniform vec3 uViceShoeColor;
      uniform vec3 uViceHairColor;
      uniform vec3 uViceJacketColor;
      uniform float uViceStubbleAmount;` : ''}
      ${rocketboxEnhance ? `
      uniform vec3 uViceHairColor;
      uniform float uViceStubbleAmount;
      uniform vec3 uViceJacketTint;
      uniform vec3 uVicePantsTint;
      uniform float uViceTintWeight;` : ''}`
    );

    if (street) {
      frag = frag
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          vec3 vp = vViceBindPos;
          float vZoneRough = 0.78;
          float vZoneSkin = 0.0;
          float vZoneCloth = 0.0;
          float vZoneHair = 0.0;
          vec3 zoneCol = uViceShirtColor;

          float twill = sin( vp.x * 240.0 + vp.y * 240.0 ) * sin( vp.y * 240.0 - vp.z * 240.0 );
          float weave = twill * 0.042;
          float poreHash = sin( vp.x * 620.0 + vp.z * 480.0 ) * cos( vp.y * 590.0 - vp.x * 370.0 );
          float poreDetail = poreHash * 0.024;

          if ( vp.y < 0.115 ) {
            float sole = viceInvSmooth( 0.024, 0.036, vp.y );
            zoneCol = mix( uViceShoeColor, vec3( 0.90, 0.89, 0.86 ), sole );
            vZoneRough = mix( 0.48, 0.74, sole );
          } else if ( vp.y < 0.89 && abs( vp.x ) < 0.23 ) {
            float belt = smoothstep( 0.85, 0.86, vp.y ) * viceInvSmooth( 0.885, 0.895, vp.y );
            float buckle = belt * viceInvSmooth( 0.022, 0.038, abs( vp.x ) ) * step( 0.04, vp.z );
            float outerSeam = viceInvSmooth( 0.002, 0.016, abs( abs( vp.x ) - 0.145 ) ) * 0.065;
            float kneeFade = viceInvSmooth( 0.0, 0.12, abs( vp.y - 0.48 ) ) * step( 0.01, vp.z ) * 0.055;
            vec3 denimCol = uVicePantsColor + weave * 0.95 + outerSeam + kneeFade;
            zoneCol = mix( denimCol, vec3( 0.06, 0.048, 0.04 ), belt );
            zoneCol = mix( zoneCol, vec3( 0.74, 0.62, 0.38 ), buckle );
            vZoneRough = mix( 0.86, 0.36, belt );
            vZoneCloth = 1.0 - belt;
          } else if ( abs( vp.x ) > 0.21 && vp.y > 0.55 && vp.y < 1.56 ) {
            float sleeveT = viceInvSmooth( 0.42, 0.50, abs( vp.x ) );
            float sleeveA = smoothstep( 1.08, 1.15, vp.y );
            float cuff = viceInvSmooth( 0.0, 0.024, abs( vp.y - 1.14 ) ) * sleeveT;
            float sleeve = sleeveT * sleeveA;
            vec3 skinCol = uViceSkinColor + poreDetail;
            vec3 sleeveCol = uViceJacketColor + weave - cuff * 0.05;
            zoneCol = mix( skinCol, sleeveCol, sleeve );
            vZoneRough = mix( 0.64, 0.78, sleeve );
            vZoneSkin = 1.0 - sleeve;
            vZoneCloth = sleeve;
          } else if ( vp.y < 1.46 ) {
            float chestOpen = viceInvSmooth( 0.052, 0.102, abs( vp.x ) ) * step( 0.0, vp.z );
            float lapel = viceInvSmooth( 0.0, 0.018, abs( abs( vp.x ) - 0.085 ) ) * step( 0.0, vp.z ) * 0.055;
            float crewNeck = step( 1.355, vp.y ) * viceInvSmooth( 0.028, 0.072, abs( vp.x ) ) * step( 0.01, vp.z );
            float crewRim = viceInvSmooth( 0.0, 0.012, abs( vp.y - 1.355 ) ) * chestOpen * 0.05;
            vec3 torsoFabric = mix( uViceJacketColor + weave - lapel, uViceShirtColor + weave * 0.7 - crewRim, chestOpen );
            zoneCol = mix( torsoFabric, uViceSkinColor + poreDetail, crewNeck );
            vZoneRough = mix( 0.78, 0.64, crewNeck );
            vZoneSkin = crewNeck;
            vZoneCloth = 1.0 - crewNeck;
          } else {
            float crownHair = smoothstep( 1.665, 1.695, vp.y );
            float backHair = smoothstep( 1.53, 1.59, vp.y ) * viceInvSmooth( -0.045, 0.02, vp.z );
            float templeHair = smoothstep( 1.61, 1.65, vp.y ) * smoothstep( 0.05, 0.075, abs( vp.x ) ) * viceInvSmooth( 0.0, 0.05, vp.z );
            float hairMask = clamp( crownHair + backHair + templeHair, 0.0, 1.0 );

            float stubbleMask = 0.0;
            if ( uViceStubbleAmount > 0.001 ) {
              float jawMask = smoothstep( 1.535, 1.555, vp.y ) * viceInvSmooth( 1.592, 1.622, vp.y );
              float frontMask = smoothstep( 0.01, 0.055, vp.z );
              float cheekWidth = viceInvSmooth( 0.045, 0.075, abs( vp.x ) );
              float eyeClear = 1.0 - smoothstep( 1.595, 1.625, vp.y ) * viceInvSmooth( 0.01, 0.05, abs( vp.x ) );
              float stubbleTex = 0.55 + 0.45 * sin( vp.x * 780.0 + vp.y * 640.0 ) * cos( vp.z * 710.0 );
              stubbleMask = clamp( jawMask * frontMask * cheekWidth * eyeClear * uViceStubbleAmount * stubbleTex, 0.0, 0.78 );
            }

            vec3 faceSkin = mix( uViceSkinColor + poreDetail, uViceHairColor * 0.85, stubbleMask );
            zoneCol = mix( faceSkin, uViceHairColor, hairMask );
            vZoneRough = mix( 0.64, 0.44, hairMask );
            vZoneSkin = 1.0 - hairMask;
            vZoneHair = hairMask;
          }

          float torsoAO = smoothstep( 0.92, 1.35, vp.y ) * 0.08 + 0.92;
          diffuseColor.rgb = zoneCol * mix( 1.0, torsoAO, vZoneCloth );`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
          roughnessFactor = vZoneRough;`
        )
        .replace(
          '#include <metalnessmap_fragment>',
          `#include <metalnessmap_fragment>
          metalnessFactor = 0.0;`
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
          if ( vZoneCloth > 0.5 ) {
            vec3 weaveGrad = vec3(
              cos( vViceBindPos.x * 240.0 + vViceBindPos.y * 240.0 ),
              cos( vViceBindPos.y * 240.0 - vViceBindPos.z * 240.0 ),
              0.0
            );
            normal = normalize( normal + weaveGrad * 0.06 );
          } else if ( vZoneSkin > 0.5 ) {
            vec3 poreGrad = vec3(
              cos( vViceBindPos.x * 620.0 + vViceBindPos.z * 480.0 ),
              sin( vViceBindPos.y * 590.0 - vViceBindPos.x * 370.0 ),
              0.0
            );
            normal = normalize( normal + poreGrad * 0.025 );
          }`
        );
    } else if (rocketboxEnhance) {
      frag = frag
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          vec3 rvp = vViceBindPos;
          float rSkinMask = 0.0;
          float rClothMask = 0.0;
          float rHairMask = 0.0;

          float rTwill = sin( rvp.x * 260.0 + rvp.y * 260.0 ) * sin( rvp.y * 260.0 - rvp.z * 260.0 );
          float rPore = sin( rvp.x * 640.0 + rvp.z * 510.0 ) * cos( rvp.y * 610.0 - rvp.x * 380.0 );

          if ( rvp.y > 1.46 ) {
            float crownHair = smoothstep( 1.66, 1.70, rvp.y );
            float backHair = smoothstep( 1.53, 1.59, rvp.y ) * viceInvSmooth( -0.045, 0.02, rvp.z );
            rHairMask = clamp( crownHair + backHair, 0.0, 1.0 );
            rSkinMask = 1.0 - rHairMask;

            float stubble = 0.0;
            if ( uViceStubbleAmount > 0.001 ) {
              float jawMask = smoothstep( 1.53, 1.555, rvp.y ) * viceInvSmooth( 1.59, 1.622, rvp.y );
              float frontMask = smoothstep( 0.01, 0.055, rvp.z );
              float cheekWidth = viceInvSmooth( 0.045, 0.078, abs( rvp.x ) );
              float eyeClear = 1.0 - smoothstep( 1.595, 1.625, rvp.y ) * viceInvSmooth( 0.01, 0.05, abs( rvp.x ) );
              float stubbleTex = 0.55 + 0.45 * sin( rvp.x * 820.0 + rvp.y * 670.0 ) * cos( rvp.z * 740.0 );
              stubble = clamp( jawMask * frontMask * cheekWidth * eyeClear * uViceStubbleAmount * stubbleTex, 0.0, 0.72 );
            }
            diffuseColor.rgb = mix( diffuseColor.rgb + rPore * 0.018 * rSkinMask, uViceHairColor * 0.78, stubble );
          } else if ( rvp.y >= 0.12 && rvp.y <= 1.46 ) {
            rClothMask = 1.0;
            if ( uViceTintWeight > 0.01 ) {
              vec3 zoneTint = rvp.y < 0.88 ? uVicePantsTint : uViceJacketTint;
              diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * zoneTint * 1.35, uViceTintWeight );
            }
            diffuseColor.rgb += rTwill * 0.025;
          }`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
          roughnessFactor = mix( roughnessFactor, 0.62, rSkinMask * 0.7 );
          roughnessFactor = mix( roughnessFactor, 0.82, rClothMask * 0.55 );`
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
          if ( rClothMask > 0.5 ) {
            vec3 weaveGrad = vec3(
              cos( vViceBindPos.x * 260.0 + vViceBindPos.y * 260.0 ),
              cos( vViceBindPos.y * 260.0 - vViceBindPos.z * 260.0 ),
              0.0
            );
            normal = normalize( normal + weaveGrad * 0.045 );
          } else if ( rSkinMask > 0.5 ) {
            vec3 poreGrad = vec3(
              cos( vViceBindPos.x * 640.0 + vViceBindPos.z * 510.0 ),
              sin( vViceBindPos.y * 610.0 - vViceBindPos.x * 380.0 ),
              0.0
            );
            normal = normalize( normal + poreGrad * 0.028 );
          }`
        );
    }

    const skinMaskExpr = street
      ? 'vZoneSkin'
      : rocketboxEnhance
        ? 'rSkinMask'
        : '( uSurfaceType > 0.5 && uSurfaceType < 1.5 ? 1.0 : 0.0 )';

    const hairMaskExpr = street
      ? 'vZoneHair'
      : rocketboxEnhance
        ? 'rHairMask'
        : '( uSurfaceType > 1.5 && uSurfaceType < 2.5 ? 1.0 : 0.0 )';

    frag = frag.replace(
      anchor,
      `{
        vec3 rimViewDir = normalize( vViewPosition );
        float rimFresnel = pow( 1.0 - saturate( dot( normal, rimViewDir ) ), uRimPower );
        vec3 rimWorldNormal = inverseTransformDirection( normal, viewMatrix );
        float rimSunSide = saturate( dot( rimWorldNormal, uRimSunDirection ) * 0.5 + 0.5 );
        vec3 rimTint = uRimWarmColor * uRimWarmIntensity * rimSunSide * rimSunSide
          + uRimCoolColor * uRimCoolIntensity * ( 1.0 - rimSunSide ) * ( 1.0 - rimSunSide );
        float rimSkyMask = smoothstep( -0.85, 0.1, rimWorldNormal.y );
        vec3 rimAlbedo = mix( vec3( 1.0 ), diffuseColor.rgb, 0.45 );

        float isSkinMask = ${skinMaskExpr};
        float rimSkinAtten = mix( 1.0, 0.35, isSkinMask );
        outgoingLight += rimTint * rimAlbedo * ( rimFresnel * rimSkyMask * uRimStrength * rimSkinAtten );

        if ( isSkinMask > 0.01 ) {
          float sssWrap = saturate( ( dot( rimWorldNormal, uRimSunDirection ) + 0.45 ) / 1.45 );
          outgoingLight += diffuseColor.rgb * vec3( 0.26, 0.09, 0.045 ) * ( sssWrap * 0.42 * isSkinMask );
          vec3 headSafe = outgoingLight / ( 1.0 + outgoingLight * 0.42 );
          outgoingLight = mix( outgoingLight, headSafe, isSkinMask * 0.82 );
        }

        float isHairMask = ${hairMaskExpr};
        if ( isHairMask > 0.01 ) {
          vec3 halfVec = normalize( uRimSunDirection + normalize( inverseTransformDirection( rimViewDir, viewMatrix ) ) );
          float strandShift = saturate( 1.0 - abs( rimWorldNormal.y * 0.85 - halfVec.y * 0.85 ) );
          float anisoSpec = pow( strandShift, 18.0 ) * saturate( rimWorldNormal.y * 0.5 + 0.65 );
          outgoingLight += vec3( 0.42, 0.25, 0.16 ) * ( anisoSpec * 0.3 * isHairMask );
        }

        if ( uSurfaceType > 2.5 ) {
          vec3 eyeHalf = normalize( normalize( viewMatrix[2].xyz ) * 0.3 + rimViewDir );
          float catchlight = pow( saturate( dot( normal, eyeHalf ) ), 64.0 );
          outgoingLight += vec3( 1.0, 0.96, 0.92 ) * ( catchlight * 0.85 );
        }
      }
      ${anchor}`
    );

    shader.fragmentShader = frag;
  };

  material.customProgramCacheKey = () =>
    street ? 'vice-streetwear-v7' : rocketboxEnhance ? 'vice-rocketbox-v7' : 'vice-char-pbr-v7';
  material.needsUpdate = true;
  return material;
}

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

function upgradeToPhysicalMaterial(
  srcMat,
  { isCharacter = true, colorTint = null, meshName = '', compileShader = true } = {}
) {
  if (!srcMat) return srcMat;

  let phys;
  if (srcMat.isMeshPhysicalMaterial) {
    phys = srcMat.clone();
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
      metalness: srcMat.metalness !== undefined ? srcMat.metalness : 0.04,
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
  phys.envMapIntensity = isCharacter ? 0.85 : 1.3;

  const surface = isCharacter ? classifySurface(srcMat.name, meshName) : 'prop';
  const rim = { strength: 0.85, power: 3.3 };
  let surfaceType = 0.0;

  if (surface === 'eye' || (surface === 'prop' && /visor|glass|eye/i.test(srcMat.name || ''))) {
    surfaceType = 3.0;
    phys.roughness = 0.04;
    phys.metalness = 0.12;
    phys.clearcoat = 1.0;
    phys.clearcoatRoughness = 0.02;
    phys.ior = 1.45;
    phys.envMapIntensity = 2.2;
    rim.strength = 0.2;
  } else if (surface === 'joint') {
    phys.roughness = 0.65;
    phys.metalness = 0.0;
    phys.sheen = 0.35;
    rim.strength = 0.7;
  } else if (surface === 'skin') {
    surfaceType = 1.0;
    phys.roughness = 0.64;
    phys.roughnessMap = null;
    phys.metalness = 0.0;
    phys.metalnessMap = null;
    phys.envMapIntensity = 0.55;
    if (!phys.map && phys.color.r > 0.85 && phys.color.g > 0.85 && phys.color.b > 0.85) {
      phys.color.set('#d49572');
    }
    phys.sheen = 0.08;
    phys.sheenColor = getSharedSheenColor('#d47a56');
    phys.clearcoat = 0.0;
    rim.strength = 0.55;
    rim.power = 3.2;
  } else if (surface === 'hair') {
    surfaceType = 2.0;
    phys.roughness = 0.44;
    phys.metalness = 0.02;
    phys.sheen = 0.32;
    phys.sheenRoughness = 0.38;
    phys.sheenColor = getSharedSheenColor('#e09068');
    rim.strength = 1.0;
    rim.power = 2.8;
  } else if (surface === 'fabric' || surface === 'mixed') {
    surfaceType = 0.0;
    if (!phys.roughnessMap) phys.roughness = surface === 'fabric' ? 0.82 : 0.68;
    phys.metalness = 0.0;
    phys.metalnessMap = null;
    phys.sheen = 0.45;
    phys.sheenRoughness = 0.64;
    phys.sheenColor = getSharedSheenColor('#ffd6c9');
    phys.clearcoat = 0.0;
    if (!phys.normalMap) {
      phys.normalMap = getSharedFabricNormalMap();
      phys.normalScale.set(0.32, 0.32);
    }
  }

  if (colorTint) {
    phys.color.copy(colorTint);
  }

  phys.userData.viceRim = rim;
  phys.userData.viceSurfaceType = surfaceType;
  if (isCharacter && compileShader) {
    applyCharacterShaders(phys);
  } else {
    phys.needsUpdate = true;
  }

  return phys;
}

function attachHeadAccessories(headBone, rigScale, {
  sunglasses = false,
  baseballCap = false,
  beardStubble = false,
  capColor = '#171c26',
  hairColor = '#16110f',
} = {}) {
  if (!headBone) return [];
  const scaleInv = 1 / Math.max(0.01, rigScale || 1);
  const scaleKey = scaleInv.toFixed(3);

  headBone.updateWorldMatrix(true, false);
  const headWorldQ = new THREE.Quaternion();
  headBone.getWorldQuaternion(headWorldQ);
  const invHeadWorldQ = headWorldQ.clone().invert();

  const wrap = new THREE.Group();
  wrap.name = 'HeadAccessories';
  wrap.quaternion.copy(invHeadWorldQ);

  if (sunglasses) {
    if (!SHARED_ACCESSORY_MATS.frameMat) {
      SHARED_ACCESSORY_MATS.frameMat = new THREE.MeshStandardMaterial({ color: '#141418', roughness: 0.28, metalness: 0.62 });
    }
    if (!SHARED_ACCESSORY_MATS.lensMat) {
      SHARED_ACCESSORY_MATS.lensMat = new THREE.MeshPhysicalMaterial({
        color: '#0d0f18',
        roughness: 0.05,
        metalness: 0.35,
        clearcoat: 1.0,
        envMapIntensity: 2.0,
      });
    }
    const lensGeo = getSharedAccessoryGeo(`lens_${scaleKey}`, () => new THREE.BoxGeometry(0.056 * scaleInv, 0.03 * scaleInv, 0.012 * scaleInv));
    const bridgeGeo = getSharedAccessoryGeo(`bridge_${scaleKey}`, () => new THREE.BoxGeometry(0.14 * scaleInv, 0.01 * scaleInv, 0.014 * scaleInv));

    const shades = new THREE.Group();
    shades.name = 'MarcusSunglasses';
    const leftLens = new THREE.Mesh(lensGeo, SHARED_ACCESSORY_MATS.lensMat);
    leftLens.position.set(0.034 * scaleInv, 0.032 * scaleInv, 0.098 * scaleInv);
    const rightLens = new THREE.Mesh(lensGeo, SHARED_ACCESSORY_MATS.lensMat);
    rightLens.position.set(-0.034 * scaleInv, 0.032 * scaleInv, 0.098 * scaleInv);
    const bridge = new THREE.Mesh(bridgeGeo, SHARED_ACCESSORY_MATS.frameMat);
    bridge.position.set(0, 0.041 * scaleInv, 0.097 * scaleInv);
    shades.add(leftLens, rightLens, bridge);
    wrap.add(shades);
  }

  if (baseballCap) {
    let capMat = SHARED_ACCESSORY_MATS.capMats.get(capColor);
    if (!capMat) {
      capMat = new THREE.MeshPhysicalMaterial({
        color: capColor,
        roughness: 0.84,
        metalness: 0.0,
        sheen: 0.45,
        sheenRoughness: 0.65,
        sheenColor: getSharedSheenColor('#ffd6c9'),
        normalMap: getSharedFabricNormalMap(),
        normalScale: new THREE.Vector2(0.35, 0.35),
      });
      SHARED_ACCESSORY_MATS.capMats.set(capColor, capMat);
    }
    const crownGeo = getSharedAccessoryGeo(`crown_${scaleKey}`, () => new THREE.SphereGeometry(0.106 * scaleInv, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56));
    const brimGeo = getSharedAccessoryGeo(`brim_${scaleKey}`, () => new THREE.CylinderGeometry(0.102 * scaleInv, 0.106 * scaleInv, 0.012 * scaleInv, 14, 1, false, -Math.PI * 0.38, Math.PI * 0.76));
    const buttonGeo = getSharedAccessoryGeo(`btn_${scaleKey}`, () => new THREE.SphereGeometry(0.011 * scaleInv, 8, 6));

    const capGroup = new THREE.Group();
    capGroup.name = 'BaseballCap';
    const crown = new THREE.Mesh(crownGeo, capMat);
    crown.position.set(0, 0.088 * scaleInv, -0.006 * scaleInv);
    crown.scale.set(0.95, 0.82, 1.06);
    crown.castShadow = true;

    const brim = new THREE.Mesh(brimGeo, capMat);
    brim.position.set(0, 0.084 * scaleInv, 0.072 * scaleInv);
    brim.rotation.x = 0.14;
    brim.scale.set(0.96, 1.0, 1.18);
    brim.castShadow = true;

    const button = new THREE.Mesh(buttonGeo, capMat);
    button.position.set(0, 0.172 * scaleInv, -0.006 * scaleInv);

    capGroup.add(crown, brim, button);
    wrap.add(capGroup);
  }

  if (beardStubble) {
    let beardMat = SHARED_ACCESSORY_MATS.beardMats.get(hairColor);
    if (!beardMat) {
      beardMat = new THREE.MeshStandardMaterial({ color: hairColor, roughness: 0.92, metalness: 0.0 });
      SHARED_ACCESSORY_MATS.beardMats.set(hairColor, beardMat);
    }
    const jawGeo = getSharedAccessoryGeo(`jaw_${scaleKey}`, () => new THREE.SphereGeometry(0.076 * scaleInv, 12, 8, -Math.PI * 0.42, Math.PI * 0.84, Math.PI * 0.56, Math.PI * 0.38));
    const chinGeo = getSharedAccessoryGeo(`chin_${scaleKey}`, () => new THREE.BoxGeometry(0.052 * scaleInv, 0.028 * scaleInv, 0.036 * scaleInv));
    const stacheGeo = getSharedAccessoryGeo(`stache_${scaleKey}`, () => new THREE.BoxGeometry(0.044 * scaleInv, 0.011 * scaleInv, 0.016 * scaleInv));

    const beardGroup = new THREE.Group();
    beardGroup.name = 'FacialStubble3D';
    const jaw = new THREE.Mesh(jawGeo, beardMat);
    jaw.position.set(0, -0.018 * scaleInv, 0.028 * scaleInv);
    jaw.scale.set(0.88, 0.95, 0.98);

    const chin = new THREE.Mesh(chinGeo, beardMat);
    chin.position.set(0, -0.068 * scaleInv, 0.068 * scaleInv);
    chin.rotation.x = -0.22;

    const stache = new THREE.Mesh(stacheGeo, beardMat);
    stache.position.set(0, -0.031 * scaleInv, 0.091 * scaleInv);

    beardGroup.add(jaw, chin, stache);
    wrap.add(beardGroup);
  }

  headBone.add(wrap);
  return [];
}

function configureViceStreetwearInPlace(rig, style, { hasAlbedoMap = false } = {}) {
  const isFemale = isFemaleCharacterRig(rig) || isLuciaCharacterRig(rig);
  if (isFemale) {
    rig.model?.traverse?.((obj) => {
      if (/beard|stubble|moustache|mustache|facial_hair/i.test(`${obj.name} ${obj.parent?.name || ''}`)) obj.visible = false;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        if (mat?.userData?.rocketboxEnhance) mat.userData.rocketboxEnhance.stubbleAmount = 0;
      }
    });
  }
  const presets = {
    marcus_vice: {
      skinColor: new THREE.Color('#d49572'),
      jacketColor: new THREE.Color('#192231'),
      shirtColor: new THREE.Color('#f0eae2'),
      pantsColor: new THREE.Color('#1f2c44'),
      shoeColor: new THREE.Color('#e6e0d6'),
      hairColor: new THREE.Color('#16110f'),
      capColor: '#151a24',
      stubbleAmount: isFemale ? 0.0 : 0.78,
    },
    pedestrian_vice: {
      skinColor: new THREE.Color('#d29a72'),
      jacketColor: new THREE.Color('#e86b8b'),
      shirtColor: new THREE.Color('#f4ece2'),
      pantsColor: new THREE.Color('#2e3342'),
      shoeColor: new THREE.Color('#ded8d0'),
      hairColor: new THREE.Color('#231814'),
      capColor: '#232938',
      stubbleAmount: isFemale ? 0.0 : 0.25,
    },
  };

  const palette = presets[style] || presets.marcus_vice;

  rig.pivot.updateMatrixWorld(true);
  const invPivot = new THREE.Matrix4().copy(rig.pivot.matrixWorld).invert();
  const configuredMats = new Set();

  rig.model.traverse((obj) => {
    if (!(obj.isMesh || obj.isSkinnedMesh) || !obj.visible || isMechanicalOrStrayPropMesh(obj)) return;

    const bindToPivot = new THREE.Matrix4().multiplyMatrices(invPivot, obj.matrixWorld);
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (!mat || configuredMats.has(mat)) continue;
      configuredMats.add(mat);

      mat.roughness = 0.78;
      mat.metalness = 0.0;
      mat.envMapIntensity = 0.75;
      mat.sheen = 0.45;
      mat.sheenRoughness = 0.65;
      mat.sheenColor = getSharedSheenColor('#ffd6c9');
      if (!mat.normalMap) {
        mat.normalMap = getSharedFabricNormalMap();
        mat.normalScale.set(0.32, 0.32);
      }
      mat.userData.viceRim = { strength: 0.8, power: 3.3 };
      mat.userData.viceSurfaceType = 0.0;

      if (hasAlbedoMap && mat.map) {
        mat.userData.rocketboxEnhance = {
          bindToPivot,
          hairColor: palette.hairColor.clone(),
          stubbleAmount: isFemale ? 0.0 : (style === 'marcus_vice' ? 0.78 : 0.18),
          jacketTint: palette.jacketColor.clone(),
          pantsTint: palette.pantsColor.clone(),
          tintWeight: style === 'marcus_vice' ? 0.18 : 0.0,
        };
      } else {
        mat.userData.viceStreetwear = {
          bindToPivot,
          skinColor: palette.skinColor.clone(),
          jacketColor: palette.jacketColor.clone(),
          shirtColor: palette.shirtColor.clone(),
          pantsColor: palette.pantsColor.clone(),
          shoeColor: palette.shoeColor.clone(),
          hairColor: palette.hairColor.clone(),
          stubbleAmount: isFemale ? 0.0 : palette.stubbleAmount,
        };
      }
      applyCharacterShaders(mat);
    }
  });

  if (style === 'marcus_vice' && !isFemale && rig.boneMap.head && !rig.boneMap.head.getObjectByName('HeadAccessories')) {
    attachHeadAccessories(rig.boneMap.head, rig.scale, {
      sunglasses: true,
      baseballCap: !hasAlbedoMap,
      beardStubble: !isFemale,
      capColor: palette.capColor,
      hairColor: '#16110f',
    });
  }
}

function classifyClips(clips = []) {
  const mapped = {};
  for (const clip of clips) {
    const raw = String(clip.name || '');
    const normalized = raw
      .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
      .replace(/[|.\-\s]+/g, '_');
    for (const [state, regex] of Object.entries(CLIP_ALIASES)) {
      if (!mapped[state] && (regex.test(raw) || regex.test(normalized))) {
        mapped[state] = clip;
      }
    }
    if (PRESERVED_AMBIENT_CLIP_REGEX.test(normalized)) {
      const exactKey = normalized.toLowerCase();
      if (!mapped[exactKey]) mapped[exactKey] = clip;
    }
  }
  return mapped;
}

function baseYFrom(track) {
  return track.values[1] ?? 0;
}

function lockHorizontalRootMotion(clip, hipBoneName) {
  if (!clip) return clip;
  const hipPattern = hipBoneName
    ? new RegExp(`${hipBoneName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\.position$`, 'i')
    : /(hips?|pelvis)\.position$/i;

  for (const track of clip.tracks) {
    if (hipPattern.test(track.name) && track.values.length >= 3) {
      const baseX = track.values[0];
      const baseZ = track.values[2];
      let minY = Infinity, maxY = -Infinity;
      let minZ = Infinity, maxZ = -Infinity;
      for (let i = 0; i < track.values.length; i += 3) {
        const vy = track.values[i + 1], vz = track.values[i + 2];
        if (vy < minY) minY = vy; if (vy > maxY) maxY = vy;
        if (vz < minZ) minZ = vz; if (vz > maxZ) maxZ = vz;
      }
      const rangeY = maxY - minY;
      const rangeZ = maxZ - minZ;
      if (rangeZ > rangeY * 1.5 && Math.abs(baseZ) < Math.abs(baseYFrom(track)) * 0.5) {
        for (let i = 0; i < track.values.length; i += 3) {
          track.values[i] = baseX;
          track.values[i + 2] = baseZ;
        }
      } else if (rangeY > rangeZ * 1.5 && Math.abs(baseZ) > Math.abs(baseYFrom(track)) * 2.0) {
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

export function computeVisibleCharacterBox(root) {
  const box = new THREE.Box3();
  const meshBox = new THREE.Box3();
  root.updateMatrixWorld(true);
  root.traverse((obj) => {
    if ((obj.isMesh || obj.isSkinnedMesh) && obj.visible && !isMechanicalOrStrayPropMesh(obj)) {
      if (obj.isSkinnedMesh) {
        obj.skeleton?.update?.();
        if (typeof obj.computeBoundingBox === 'function') {
          obj.computeBoundingBox();
        }
        const srcBox = obj.boundingBox || obj.geometry?.boundingBox;
        if (srcBox && !srcBox.isEmpty()) {
          meshBox.copy(srcBox).applyMatrix4(obj.matrixWorld);
          if (Number.isFinite(meshBox.min.y) && Number.isFinite(meshBox.max.y)) {
            box.union(meshBox);
          }
        }
      } else if (obj.geometry) {
        if (!obj.geometry.boundingBox) obj.geometry.computeBoundingBox();
        meshBox.copy(obj.geometry.boundingBox).applyMatrix4(obj.matrixWorld);
        if (Number.isFinite(meshBox.min.y) && Number.isFinite(meshBox.max.y)) {
          box.union(meshBox);
        }
      }
    }
  });
  if (box.isEmpty()) {
    box.setFromObject(root);
  }
  return box;
}

function normalizeCharacterGroup(model, targetHeight = TARGET_HEIGHT, facingYawOffset = 0) {
  const pivot = new THREE.Group();
  const offsetGroup = new THREE.Group();
  offsetGroup.rotation.y = facingYawOffset;
  offsetGroup.add(model);
  pivot.add(offsetGroup);

  pivot.updateMatrixWorld(true);
  const box = computeVisibleCharacterBox(offsetGroup);
  const size = new THREE.Vector3();
  box.getSize(size);

  const scale = size.y > 0.01 ? targetHeight / size.y : 1;
  offsetGroup.scale.setScalar(scale);
  pivot.updateMatrixWorld(true);

  const scaledBox = computeVisibleCharacterBox(offsetGroup);
  const scaledCenter = new THREE.Vector3();
  scaledBox.getCenter(scaledCenter);

  offsetGroup.position.set(
    -scaledCenter.x,
    -scaledBox.min.y + FOOT_GROUND_BIAS,
    -scaledCenter.z
  );
  pivot.updateMatrixWorld(true);

  return { pivot, scale, rawHeight: size.y };
}

export function retargetMissingClips(targetRig, donorRig, statesNeeded = ['idle', 'walk', 'run']) {
  const retargeted = {};
  const targetSkinned = targetRig.primarySkinnedMesh;
  const donorSkinned = donorRig.primarySkinnedMesh;

  if (!targetSkinned?.skeleton || !donorSkinned?.skeleton) {
    return retargeted;
  }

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

  const boneDepth = (b) => {
    let d = 0;
    let cur = b.parent;
    while (cur) { d++; cur = cur.parent; }
    return d;
  };
  targetBones.sort((a, b) => boneDepth(a) - boneDepth(b));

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
    return retargeted;
  }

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

  dWrap.updateMatrixWorld(true);
  tWrap.updateMatrixWorld(true);

  const restDeltaQ = new Map();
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

  const targetHipName = targetRig.boneMap.hips?.name;
  const donorHipName = donorRig.boneMap.hips?.name;
  const tHipNode = targetHipName ? pairs.find((p) => p.tBone.name === targetHipName)?.tBone : null;
  const dHipNode = donorHipName ? pairs.find((p) => p.dBone.name === donorHipName)?.dBone : null;
  const tHipRestWorldPos = tHipNode ? tHipNode.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3();
  const dHipRestWorldPos = dHipNode ? dHipNode.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3();
  const tHipParentWorldInv = new THREE.Matrix4();
  if (tHipNode?.parent) tHipParentWorldInv.copy(tHipNode.parent.matrixWorld).invert();
  const hipScale = dHipRestWorldPos.y > 0.01 ? tHipRestWorldPos.y / dHipRestWorldPos.y : 1;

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
      if (Array.isArray(targetRig.rawClips) && !targetRig.rawClips.includes(clip)) {
        targetRig.rawClips.push(clip);
      }
    } catch {
      try {
        const fbClip = SkeletonUtils.retargetClip(tWorkSkinned, dWorkSkinned, sourceClip, {
          hip: donorHipName || 'mixamorig:Hips',
          names: namesMap,
          scale: hipScale,
          preserveBoneMatrix: true,
          preserveBonePositions: true,
          fps: 30,
        });
        for (const tr of fbClip.tracks) {
          tr.name = tr.name.replace(/^\.bones\[([^\]]+)\]\./, '$1.');
        }
        fbClip.name = state;
        retargeted[state] = fbClip;
        targetRig.clips[state] = fbClip;
        if (Array.isArray(targetRig.rawClips) && !targetRig.rawClips.includes(fbClip)) {
          targetRig.rawClips.push(fbClip);
        }
      } catch {
        // Ignore if donor bone set differs substantially
      }
    }
  }

  donorMixer.stopAllAction();
  donorMixer.uncacheRoot(dWrap);
  return retargeted;
}

export async function loadCharacterRig(url, {
  name = url,
  targetHeight = TARGET_HEIGHT,
  facingYawOffset = 0,
  style = 'default',
  onProgress = null,
} = {}) {
  const loader = getSharedGLTFLoader();
  const gltf = await enqueueAssetLoad(() => new Promise((resolve, reject) => loader.load(url, resolve, onProgress, reject)));

  const model = gltf.scene;
  const skinnedMeshes = [];
  const upgraded = new Map();
  const createdMaterials = [];

  const upgrade = (mat, meshName) => {
    if (!mat) return mat;
    const key = `${mat.uuid}|${classifySurface(mat.name, meshName)}`;
    if (!upgraded.has(key)) {
      const phys = upgradeToPhysicalMaterial(mat, { isCharacter: true, meshName, compileShader: false });
      upgraded.set(key, phys);
      createdMaterials.push(phys);
    }
    return upgraded.get(key);
  };

  model.traverse((obj) => {
    if (obj.isMesh || obj.isSkinnedMesh) {
      if (isMechanicalOrStrayPropMesh(obj)) {
        obj.visible = false;
        obj.castShadow = false;
        obj.receiveShadow = false;
        return;
      }
      obj.castShadow = true;
      obj.receiveShadow = true;
      obj.frustumCulled = true;
      if (obj.isSkinnedMesh) {
        skinnedMeshes.push(obj);
      }
      if (Array.isArray(obj.material)) {
        obj.material = obj.material.map((m) => upgrade(m, obj.name));
      } else if (obj.material) {
        obj.material = upgrade(obj.material, obj.name);
      }
    }
  });

  const { pivot, scale, rawHeight } = normalizeCharacterGroup(model, targetHeight, facingYawOffset);
  const { boneMap, byName, byNormalized, primarySkinnedMesh } = buildSemanticBoneMap(model);
  const clips = classifyClips(gltf.animations || []);

  for (const [state, clip] of Object.entries(clips)) {
    const cloned = clip.clone();
    cloned.name = state;
    if (state === 'walk' || state === 'run' || state === 'idle') {
      lockHorizontalRootMotion(cloned, boneMap.hips?.name);
    }
    clips[state] = cloned;
  }

  const rig = {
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
    rawClips: (gltf.animations || []).map((c) => c.clone()),
    createdMaterials,
    hasSkeleton: skinnedMeshes.length > 0 && Boolean(primarySkinnedMesh?.skeleton),
    dispose() {
      loadedRigRegistry.delete(rig);
      for (const m of createdMaterials) m.dispose();
      createdMaterials.length = 0;
    },
  };

  loadedRigRegistry.add(rig);

  const isFemale = isFemaleCharacterRig(rig) || isLuciaCharacterRig(rig);

  const hasAlbedoMap = skinnedMeshes.some((sm) => {
    const mats = Array.isArray(sm.material) ? sm.material : [sm.material];
    return mats.some((m) => Boolean(m?.map));
  });
  const isPlaceholderMaterial = skinnedMeshes.some((sm) => {
    const mats = Array.isArray(sm.material) ? sm.material : [sm.material];
    return mats.some((m) => /beta_surface|alpha_surface|mannequin|robot/i.test(m?.name || ''));
  });

  let resolvedStyle = style;
  if (resolvedStyle === 'default') {
    if (!isFemale && /marcus|protagonist_male|hero/i.test(`${name} ${url}`)) {
      resolvedStyle = 'marcus_vice';
    } else if (!hasAlbedoMap || isPlaceholderMaterial) {
      resolvedStyle = /npc|ped|crowd/i.test(`${name} ${url}`) || isFemale ? 'pedestrian_vice' : 'marcus_vice';
    }
  }

  if (resolvedStyle === 'marcus_vice' || resolvedStyle === 'pedestrian_vice') {
    configureViceStreetwearInPlace(rig, resolvedStyle, { hasAlbedoMap: hasAlbedoMap && !isPlaceholderMaterial });
  } else if (hasAlbedoMap && !isPlaceholderMaterial) {
    rig.pivot.updateMatrixWorld(true);
    const invPivot = new THREE.Matrix4().copy(rig.pivot.matrixWorld).invert();
    const compiled = new Set();
    rig.model.traverse((obj) => {
      if (!(obj.isMesh || obj.isSkinnedMesh) || !obj.visible || isMechanicalOrStrayPropMesh(obj)) return;
      const bindToPivot = new THREE.Matrix4().multiplyMatrices(invPivot, obj.matrixWorld);
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        if (!mat || compiled.has(mat)) continue;
        compiled.add(mat);
        mat.userData.rocketboxEnhance = {
          bindToPivot,
          hairColor: new THREE.Color('#1d1512'),
          stubbleAmount: isFemale ? 0.0 : 0.12,
          jacketTint: new THREE.Color('#ffffff'),
          pantsTint: new THREE.Color('#ffffff'),
          tintWeight: 0.0,
        };
        applyCharacterShaders(mat);
      }
    });
  } else {
    const compiled = new Set();
    for (const mat of createdMaterials) {
      if (!mat || compiled.has(mat)) continue;
      compiled.add(mat);
      applyCharacterShaders(mat);
    }
  }

  captureRigRestPose(pivot);
  registerRocketboxRoleRig(rig);

  // If this rig has no idle/walk clips yet and a donor is already loaded, retarget immediately
  if (rig.hasSkeleton && (!rig.clips.idle || !rig.clips.walk)) {
    const donor = isFemale
      ? (getCachedFemaleDonorRig() || getCachedCrowdDonorRig() || getCachedMaleDonorRig())
      : (getCachedMaleDonorRig() || getCachedCrowdDonorRig() || getCachedFemaleDonorRig());
    if (donor && donor !== rig && donor.clips?.idle) {
      retargetMissingClips(rig, donor, [
        'idle', 'walk', 'run', 'agree', 'dance', 'sit', 'phone', 'talk', 'drink', 'umbrella',
      ]);
    }
  }

  return rig;
}

export async function loadVehicleGLB(url, { onProgress = null } = {}) {
  const loader = getSharedGLTFLoader();
  return new Promise((resolve, reject) => {
    loader.load(url, resolve, onProgress, reject);
  });
}

export async function loadAnimationSet(url) {
  const gltf = await getSharedGLTFLoader().loadAsync(url);
  if (!Array.isArray(gltf.animations) || gltf.animations.length === 0) {
    throw new Error(`Animation GLB has no clips: ${url}`);
  }
  return gltf.animations;
}

export function applyAnimationSet(
  rig,
  sourceClips,
  states = ['idle', 'walk', 'run', 'turn', 'dance', 'agree', 'sit', 'phone', 'talk', 'drink', 'umbrella']
) {
  const donorClips = classifyClips(sourceClips || []);
  const applied = [];
  const hipName = rig?.boneMap?.hips?.name || null;

  if (!rig.rawClips) rig.rawClips = [];

  for (const state of states) {
    const clip = donorClips[state];
    if (!clip) continue;
    const copy = clip.clone();
    copy.name = state;
    lockHorizontalRootMotion(copy, hipName);
    rig.clips[state] = copy;
    if (!rig.rawClips.some((c) => c.name === copy.name)) {
      rig.rawClips.push(copy);
    }
    applied.push(state);
  }

  // Preserve named sit_*, phone_*, talk*, drink*, umbrella* clips directly onto rig.clips & rig.rawClips
  for (const rawClip of sourceClips || []) {
    if (!rawClip) continue;
    const rawName = String(rawClip.name || '');
    const norm = rawName.replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/[|.\-\s]+/g, '_');
    if (PRESERVED_AMBIENT_CLIP_REGEX.test(norm)) {
      const preservedKey = norm.toLowerCase();
      if (!rig.clips[preservedKey]) {
        const copy = rawClip.clone();
        copy.name = rawName || preservedKey;
        lockHorizontalRootMotion(copy, hipName);
        rig.clips[preservedKey] = copy;
        if (!rig.rawClips.some((c) => c.name === copy.name)) {
          rig.rawClips.push(copy);
        }
        applied.push(preservedKey);
      }
      for (const ambientState of ['sit', 'phone', 'talk', 'drink', 'umbrella']) {
        if (CLIP_ALIASES[ambientState].test(norm) && !rig.clips[ambientState]) {
          const copy = rawClip.clone();
          copy.name = ambientState;
          lockHorizontalRootMotion(copy, hipName);
          rig.clips[ambientState] = copy;
          if (!rig.rawClips.some((c) => c.name === ambientState)) {
            rig.rawClips.push(copy);
          }
        }
      }
    }
  }

  return applied;
}

function getPaletteCacheSignature(palette, colorTint, roleKey, paletteIndex, isFemale) {
  const tintHex = colorTint ? colorTint.getHexString() : 'none';
  const sexTag = isFemale ? 'F' : 'M';
  if (palette) {
    return `${roleKey}|${sexTag}|custom|${palette.skin}|${palette.jacket}|${palette.pants}|${palette.hair}|${tintHex}`;
  }
  return `${roleKey}|${sexTag}|slot_${paletteIndex % NPC_WARDROBE_PALETTES.length}|${tintHex}`;
}

/**
 * Clones a character rig with frustumCulled = true, shared cap/glasses/sheen,
 * ref-counted role/palette-cached MeshPhysicalMaterials (zero redundant shader recompiles),
 * strict female stubble exclusion, and proper per-instance dispose() cleanup.
 */
export function cloneCharacterRig(baseRig, {
  colorTint = null,
  tintFilter = null,
  allowProtagonistClone = false,
  attachAccessories = true,
  customPalette = null,
  roleKey = 'pedestrian',
  paletteSlot = null,
} = {}) {
  const fallbackDonor = getCachedMaleDonorRig() || getCachedCrowdDonorRig();
  const sourceRig = ((!allowProtagonistClone && isLuciaCharacterRig(baseRig)) || isMannequinRig(baseRig)) && fallbackDonor
    ? fallbackDonor
    : baseRig;

  const isFemale =
    isFemaleCharacterRig(sourceRig) ||
    isLuciaCharacterRig(sourceRig) ||
    /female|woman|lucia|formal_female|scarlett|elena/i.test(String(roleKey || ''));

  const clonedModel = SkeletonUtils.clone(sourceRig.model);
  const retainedCacheKeys = [];
  const paletteIndex = paletteSlot !== null ? paletteSlot : npcCloneCounter++;
  const basePalette = customPalette || NPC_WARDROBE_PALETTES[paletteIndex % NPC_WARDROBE_PALETTES.length];
  const paletteSig = getPaletteCacheSignature(customPalette, colorTint, roleKey, paletteIndex, isFemale);

  const hueShift = customPalette ? 0 : (((paletteIndex % NPC_WARDROBE_PALETTES.length) * 0.137) % 1) * 0.08 - 0.04;
  const jacketColor = new THREE.Color(basePalette.jacket).offsetHSL(
    hueShift,
    0.02,
    customPalette ? 0 : ((paletteIndex % 3) - 1) * 0.04
  );
  const pantsColor = new THREE.Color(basePalette.pants).offsetHSL(
    -hueShift * 0.5,
    0,
    customPalette ? 0 : ((paletteIndex % 4) - 1.5) * 0.025
  );
  const shirtColor = new THREE.Color(basePalette.shirt);
  const skinColor = new THREE.Color(basePalette.skin);
  const hairColor = new THREE.Color(basePalette.hair);
  const shoeColor = new THREE.Color(basePalette.shoe);

  clonedModel.traverse((obj) => {
    if (obj.isMesh || obj.isSkinnedMesh) {
      if (isMechanicalOrStrayPropMesh(obj)) {
        obj.visible = false;
        obj.castShadow = false;
        obj.receiveShadow = false;
        return;
      }
      obj.castShadow = true;
      obj.receiveShadow = true;
      obj.frustumCulled = true;

      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      const nextMats = mats.map((srcMat) => {
        if (!srcMat) return srcMat;
        const shouldTint = Boolean(colorTint && (!tintFilter || tintFilter(srcMat.name || '', obj.name || '')));
        const surface = classifySurface(srcMat.name || '', obj.name || '');
        const matCacheKey = `${sourceRig.url || sourceRig.name}|${srcMat.uuid}|${paletteSig}|${surface}|${shouldTint ? 1 : 0}`;

        const cached = SHARED_ROLE_PALETTE_MATS.get(matCacheKey);
        if (cached) {
          retainCachedMaterial(matCacheKey, cached);
          retainedCacheKeys.push(matCacheKey);
          return cached;
        }

        const hasStreetShader = Boolean(srcMat.userData?.viceStreetwear);
        const hasRocketbox = Boolean(srcMat.userData?.rocketboxEnhance);
        const matCopy = srcMat.clone();

        if (srcMat.userData?.viceRim) {
          matCopy.userData.viceRim = { ...srcMat.userData.viceRim };
        }
        matCopy.userData.viceSurfaceType = srcMat.userData?.viceSurfaceType ?? 0.0;
        if (matCopy.sheenColor) {
          matCopy.sheenColor = getSharedSheenColor('#ffd6c9');
        }

        if (hasStreetShader) {
          const srcStreet = srcMat.userData.viceStreetwear;
          const nextJacket = jacketColor.clone();
          if (shouldTint) nextJacket.lerp(colorTint, 0.35);
          matCopy.userData.viceStreetwear = {
            bindToPivot: srcStreet.bindToPivot,
            skinColor: skinColor.clone(),
            jacketColor: nextJacket,
            shirtColor: shirtColor.clone(),
            pantsColor: pantsColor.clone(),
            shoeColor: shoeColor.clone(),
            hairColor: hairColor.clone(),
            stubbleAmount: isFemale ? 0.0 : (customPalette?.stubbleAmount ?? (paletteIndex % 3 === 0 ? 0.55 : 0.0)),
          };
        } else if (hasRocketbox) {
          const srcRb = srcMat.userData.rocketboxEnhance;
          const nextJacket = jacketColor.clone();
          if (shouldTint) nextJacket.lerp(colorTint, 0.35);
          matCopy.userData.rocketboxEnhance = {
            bindToPivot: srcRb.bindToPivot,
            hairColor: hairColor.clone(),
            stubbleAmount: isFemale ? 0.0 : (customPalette?.stubbleAmount ?? (paletteIndex % 4 === 0 ? 0.45 : 0.05)),
            jacketTint: nextJacket,
            pantsTint: pantsColor.clone(),
            tintWeight: roleKey === 'pedestrian' ? 0.22 : (customPalette ? 0.14 : 0.0),
          };
        } else {
          if (surface === 'skin') {
            matCopy.color.lerp(skinColor, 0.55);
          } else if (surface === 'hair') {
            matCopy.color.copy(hairColor);
          } else if (surface === 'fabric' || surface === 'mixed') {
            const targetCol = /pant|jean|short|skirt|bottom/i.test(`${matCopy.name} ${obj.name}`)
              ? pantsColor.clone()
              : jacketColor.clone();
            if (shouldTint) targetCol.lerp(colorTint, 0.3);
            matCopy.color.lerp(targetCol, matCopy.map ? 0.32 : 0.9);
          }
        }

        applyCharacterShaders(matCopy);
        SHARED_ROLE_PALETTE_MATS.set(matCacheKey, matCopy);
        retainCachedMaterial(matCacheKey, matCopy);
        retainedCacheKeys.push(matCacheKey);
        return matCopy;
      });
      obj.material = Array.isArray(obj.material) ? nextMats : nextMats[0];
    }
  });

  const { boneMap } = buildSemanticBoneMap(clonedModel);
  if (boneMap.head) {
    const existingAcc = boneMap.head.getObjectByName('HeadAccessories');
    if (existingAcc) existingAcc.parent.remove(existingAcc);

    if (attachAccessories) {
      const hasCap = !isFemale && (paletteIndex % 3 === 1);
      const hasShades = paletteIndex % 2 === 0;
      const hasStubble = !isFemale && (paletteIndex % 4 === 0);
      if (hasCap || hasShades || hasStubble) {
        attachHeadAccessories(boneMap.head, sourceRig.scale, {
          sunglasses: hasShades,
          baseballCap: hasCap,
          beardStubble: hasStubble,
          capColor: basePalette.cap,
          hairColor: basePalette.hair,
        });
      }
    }
  }

  const pivot = new THREE.Group();
  const offsetGroup = new THREE.Group();
  offsetGroup.rotation.y = sourceRig.facingYawOffset;
  offsetGroup.scale.setScalar(sourceRig.scale);
  offsetGroup.add(clonedModel);
  pivot.add(offsetGroup);

  const srcOffset = sourceRig.pivot.children[0];
  if (srcOffset) {
    offsetGroup.position.copy(srcOffset.position);
  }

  captureRigRestPose(pivot);

  let disposed = false;
  return {
    pivot,
    model: clonedModel,
    clips: sourceRig.clips,
    rawClips: sourceRig.rawClips || [],
    boneMap,
    isFemale,
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const key of retainedCacheKeys) {
        releaseCachedMaterial(key);
      }
      retainedCacheKeys.length = 0;
    },
  };
}

export function disposeCharacterRigCache() {
  for (const mat of SHARED_ROLE_PALETTE_MATS.values()) {
    mat.dispose();
  }
  SHARED_ROLE_PALETTE_MATS.clear();
  SHARED_MATERIAL_REFS.clear();

  for (const geo of SHARED_ACCESSORY_GEOS.values()) {
    geo.dispose();
  }
  SHARED_ACCESSORY_GEOS.clear();

  SHARED_ACCESSORY_MATS.frameMat?.dispose?.();
  SHARED_ACCESSORY_MATS.frameMat = null;
  SHARED_ACCESSORY_MATS.lensMat?.dispose?.();
  SHARED_ACCESSORY_MATS.lensMat = null;
  for (const m of SHARED_ACCESSORY_MATS.capMats.values()) m.dispose();
  SHARED_ACCESSORY_MATS.capMats.clear();
  for (const m of SHARED_ACCESSORY_MATS.beardMats.values()) m.dispose();
  SHARED_ACCESSORY_MATS.beardMats.clear();
  for (const m of SHARED_ACCESSORY_MATS.watchMats.values()) m.dispose();
  SHARED_ACCESSORY_MATS.watchMats.clear();
  SHARED_ACCESSORY_MATS.sheenColors.clear();

  if (sharedFabricNormalMap) {
    sharedFabricNormalMap.dispose();
    sharedFabricNormalMap = null;
  }
  for (const rig of rocketboxRoleRigs.values()) {
    rig.dispose?.();
  }
  rocketboxRoleRigs.clear();
  loadedRigRegistry.clear();
  for (const key of Object.keys(roles)) {
    delete roles[key];
  }
  cachedCrowdDonorRig = null;
  cachedFemaleCrowdDonorRig = null;
  rocketboxCastPromise = null;
}

export function switchProtagonistRig(currentController, targetRigOrCompanion) {
  if (!currentController || !targetRigOrCompanion) return false;
  const curPivot = currentController.pivot;
  const nxtPivot = targetRigOrCompanion.pivot;
  if (!curPivot || !nxtPivot) return false;

  const tmpPos = curPivot.position.clone();
  const tmpRot = curPivot.rotation.y;
  curPivot.position.copy(nxtPivot.position);
  curPivot.rotation.y = nxtPivot.rotation.y;
  nxtPivot.position.copy(tmpPos);
  nxtPivot.rotation.y = tmpRot;
  return true;
}

export function applyPlayerNpcSeparation(npcs, activePlayers, dt, minRadius = 0.75) {
  if (!npcs || !activePlayers || dt <= 0) return;
  const players = Array.isArray(activePlayers) ? activePlayers : [activePlayers];
  const steerRadius = minRadius + 0.55;

  for (let i = 0; i < npcs.length; i++) {
    const npc = npcs[i];
    if (!npc?.pivot) continue;
    const np = npc.pivot.position;

    for (let j = 0; j < players.length; j++) {
      const pl = players[j];
      if (!pl?.pivot || pl.inVehicle) continue;
      const pp = pl.pivot.position;

      const dx = np.x - pp.x;
      const dz = np.z - pp.z;
      const distSq = dx * dx + dz * dz;

      if (distSq < steerRadius * steerRadius && distSq > 1e-6) {
        const dist = Math.sqrt(distSq);
        const nx = dx / dist;
        const nz = dz / dist;

        const sideSign = ((i % 2 === 0 ? 1 : -1) * (nx >= 0 ? 1 : -1)) || 1;
        const tx = -nz * sideSign;
        const tz = nx * sideSign;

        if (dist < minRadius) {
          const overlap = minRadius - dist;
          const push = Math.min(overlap, 3.2 * dt);
          np.x += nx * push + tx * push * 0.45;
          np.z += nz * push + tz * push * 0.45;
        } else {
          const steerWeight = (steerRadius - dist) / (steerRadius - minRadius);
          const sidestep = steerWeight * 1.45 * dt;
          np.x += (tx * 0.8 + nx * 0.35) * sidestep;
          np.z += (tz * 0.8 + nz * 0.35) * sidestep;
        }

        if (typeof npc.yaw === 'number') {
          const avoidYaw = Math.atan2(tx + nx * 0.4, tz + nz * 0.4);
          let diff = avoidYaw - npc.yaw;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          npc.yaw += diff * Math.min(1, dt * 3.5);
          npc.pivot.rotation.y = npc.yaw;
        }
      }
    }
  }
}

export class CharacterAnimator {
  constructor(root, clips) {
    this.mixer = new THREE.AnimationMixer(root);
    this.actions = {};
    this.activeState = null;
    this.activeAction = null;
    this.clips = clips || {};

    for (const [state, clip] of Object.entries(this.clips)) {
      if (!clip) continue;
      const action = this.mixer.clipAction(clip);
      action.enabled = true;
      action.setLoop(THREE.LoopRepeat, Infinity);
      this.actions[state] = action;
    }

    const startState = this.actions.idle
      ? 'idle'
      : Object.keys(this.actions)[0] || null;
    if (startState) {
      this.play(startState, { fadeDuration: 0, timeScale: 1 });
      // Evaluate immediately so character never rests in bind/A-pose on frame 0
      this.mixer.update(0.016);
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
      this.mixer.update(0.001);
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
