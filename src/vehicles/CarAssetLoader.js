import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { enqueueAssetLoad } from '../core/AssetLoadQueue.js';

let sharedLoader = null;
let sharedDraco = null;

function getSharedDracoLoader() {
  if (!sharedDraco) {
    sharedDraco = new DRACOLoader();
    sharedDraco.setDecoderPath('/draco/gltf/');
    sharedDraco.preload();
  }
  return sharedDraco;
}

function getLoader() {
  if (!sharedLoader) {
    sharedLoader = new GLTFLoader();
    sharedLoader.setDRACOLoader(getSharedDracoLoader());
    sharedLoader.setMeshoptDecoder(MeshoptDecoder);
  }
  return sharedLoader;
}

const cache = new Map();
const loadedAssetScenes = new Set();

let sharedGlassMaterial = null;
let sharedFallbackBulbGeo = null;

const SHARED_PAINT_MATS = new Map();
const SHARED_HEADLIGHT_MATS = new Map();
const SHARED_TAILLIGHT_MATS = new Map();

function getSharedGlassMaterial() {
  if (!sharedGlassMaterial) {
    sharedGlassMaterial = new THREE.MeshPhysicalMaterial({
      name: 'SharedVehicleClearcoatGlass',
      color: '#0c141c',
      metalness: 0.15,
      roughness: 0.04,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      transparent: true,
      opacity: 0.66,
      depthWrite: false,
      envMapIntensity: 1.85,
    });
  }
  return sharedGlassMaterial;
}

function getSharedPaintMaterial(srcMat, paintColor) {
  const key = `${srcMat.uuid}|${paintColor}`;
  if (!SHARED_PAINT_MATS.has(key)) {
    const mat = srcMat.clone();
    if (mat.color) mat.color.set(paintColor);
    if (mat.metalness !== undefined) mat.metalness = Math.max(mat.metalness, 0.55);
    if (mat.roughness !== undefined) mat.roughness = Math.min(mat.roughness, 0.3);
    SHARED_PAINT_MATS.set(key, mat);
  }
  return SHARED_PAINT_MATS.get(key);
}

function getSharedHeadlightMaterial(srcMat, state = 'on') {
  const intensity = state === 'on' ? 3.2 : 0.25;
  const key = `${srcMat ? srcMat.uuid : 'fallback_hl'}|${state}`;
  if (!SHARED_HEADLIGHT_MATS.has(key)) {
    const mat = srcMat ? srcMat.clone() : new THREE.MeshStandardMaterial({ color: '#c8d6e6', roughness: 0.15 });
    if (mat.emissive) {
      mat.emissive = new THREE.Color('#eef6ff');
      mat.emissiveIntensity = intensity;
    } else if (mat.color) {
      mat.color.set(state === 'on' ? '#eef6ff' : '#808896');
    }
    SHARED_HEADLIGHT_MATS.set(key, mat);
  }
  return SHARED_HEADLIGHT_MATS.get(key);
}

function getSharedTaillightMaterial(srcMat, state = 'running') {
  const intensity = state === 'brake' ? 6.5 : state === 'running' ? 1.4 : 0.35;
  const key = `${srcMat ? srcMat.uuid : 'fallback_tl'}|${state}`;
  if (!SHARED_TAILLIGHT_MATS.has(key)) {
    const mat = srcMat ? srcMat.clone() : new THREE.MeshStandardMaterial({ color: '#3b0509', roughness: 0.18 });
    if (mat.emissive) {
      mat.emissive = new THREE.Color('#ff1426');
      mat.emissiveIntensity = intensity;
    } else if (mat.color) {
      mat.color.set(state === 'brake' ? '#ff3044' : '#8a121c');
    }
    SHARED_TAILLIGHT_MATS.set(key, mat);
  }
  return SHARED_TAILLIGHT_MATS.get(key);
}

function getSharedFallbackBulbGeo() {
  if (!sharedFallbackBulbGeo) {
    sharedFallbackBulbGeo = new THREE.BoxGeometry(0.22, 0.08, 0.06);
  }
  return sharedFallbackBulbGeo;
}

function disposeSceneResources(root) {
  if (!root) return;
  const geometries = new Set();
  const materials = new Set();
  const textures = new Set();
  root.traverse((obj) => {
    if (obj.geometry) geometries.add(obj.geometry);
    if (obj.material) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (!m) continue;
        materials.add(m);
        for (const val of Object.values(m)) {
          if (val && val.isTexture) textures.add(val);
        }
      }
    }
  });
  for (const t of textures) t.dispose?.();
  for (const m of materials) m.dispose?.();
  for (const g of geometries) g.dispose?.();
}

export function loadCarAsset(url) {
  if (!cache.has(url)) {
    cache.set(
      url,
      enqueueAssetLoad(() => getLoader().loadAsync(url)).then((gltf) => {
        if (gltf?.scene) loadedAssetScenes.add(gltf.scene);
        return {
          scene: gltf.scene,
          url,
        };
      })
    );
  }
  return cache.get(url);
}

export function disposeCarAssetCache() {
  for (const scene of loadedAssetScenes) {
    disposeSceneResources(scene);
  }
  loadedAssetScenes.clear();

  sharedGlassMaterial?.dispose?.();
  sharedGlassMaterial = null;
  sharedFallbackBulbGeo?.dispose?.();
  sharedFallbackBulbGeo = null;
  for (const m of SHARED_PAINT_MATS.values()) m.dispose?.();
  SHARED_PAINT_MATS.clear();
  for (const m of SHARED_HEADLIGHT_MATS.values()) m.dispose?.();
  SHARED_HEADLIGHT_MATS.clear();
  for (const m of SHARED_TAILLIGHT_MATS.values()) m.dispose?.();
  SHARED_TAILLIGHT_MATS.clear();

  sharedDraco?.dispose?.();
  sharedDraco = null;
  sharedLoader = null;
  cache.clear();
}

/**
 * Instantiates any real CC0 / Ferrari .glb vehicle model normalized to targetLength (+Z forward),
 * configures state-keyed cached clearcoat PBR glass, paint, headlight & taillight materials
 * so per-car brake/headlight toggling NEVER mutates shared materials across other cars,
 * attaches wheel pivots directly to bodyBounceGroup so wheel rotation.x always aligns with
 * the lateral axle (+X), and provides full dispose().
 */
export function instantiateCarAsset(assetRecord, targetLength = 4.4, {
  paintColor = null,
  isPolice = false,
} = {}) {
  const asset = assetRecord?.scene || assetRecord;
  const sourceUrl = assetRecord?.url || '';
  if (!asset) throw new Error('A real vehicle GLB must be loaded before spawning a car.');

  const root = new THREE.Group();
  root.name = isPolice ? 'VCPDInterceptorVehicle' : 'TrafficOrParkedVehicle';

  const bodyBounceGroup = new THREE.Group();
  bodyBounceGroup.name = 'ChassisBounceGroup';
  root.add(bodyBounceGroup);

  const model = asset.clone(true);
  model.updateMatrixWorld(true);

  const originalBounds = new THREE.Box3().setFromObject(model);
  const originalSize = originalBounds.getSize(new THREE.Vector3());
  const sourceLength = Math.max(originalSize.x, originalSize.z);
  if (!Number.isFinite(sourceLength) || sourceLength < 0.1) {
    throw new Error(`Vehicle GLB has empty or invalid bounds: ${sourceUrl}`);
  }

  if (originalSize.x > originalSize.z * 1.15) {
    model.rotation.y = Math.PI * 0.5;
  }

  model.scale.multiplyScalar(targetLength / sourceLength);
  model.updateMatrixWorld(true);

  const bounds = new THREE.Box3().setFromObject(model);
  const center = bounds.getCenter(new THREE.Vector3());
  model.position.x -= center.x;
  model.position.y -= bounds.min.y;
  model.position.z -= center.z;
  bodyBounceGroup.add(model);
  bodyBounceGroup.updateMatrixWorld(true);

  const wheels = [];
  const headlightEntries = [];
  const taillightEntries = [];
  const headlightMats = [];
  const taillightMats = [];
  const sharedGlass = getSharedGlassMaterial();

  const candidateWheels = [];
  model.traverse((object) => {
    if (object.isMesh) {
      object.castShadow = true;
      object.receiveShadow = true;

      const mats = Array.isArray(object.material) ? object.material : [object.material];
      const nextMats = mats.map((srcMat, slotIdx) => {
        if (!srcMat) return srcMat;
        const mName = srcMat.name || '';
        const oName = object.name || '';
        const tag = `${mName} ${oName}`;

        if (/taillight|brake|rear_?light|lights_red/i.test(tag)) {
          const runMat = getSharedTaillightMaterial(srcMat, 'running');
          const brakeMat = getSharedTaillightMaterial(srcMat, 'brake');
          const offMat = getSharedTaillightMaterial(srcMat, 'off');
          taillightEntries.push({
            mesh: object,
            slotIdx,
            isArray: Array.isArray(object.material),
            running: runMat,
            brake: brakeMat,
            off: offMat,
          });
          if (!taillightMats.includes(runMat)) taillightMats.push(runMat);
          return runMat;
        }

        if (/headlight|projector|front_?light|turn_?signal|^leds?$|^lights$/i.test(tag)) {
          const onMat = getSharedHeadlightMaterial(srcMat, 'on');
          const offMat = getSharedHeadlightMaterial(srcMat, 'off');
          headlightEntries.push({
            mesh: object,
            slotIdx,
            isArray: Array.isArray(object.material),
            on: onMat,
            off: offMat,
          });
          if (!headlightMats.includes(onMat)) headlightMats.push(onMat);
          return onMat;
        }

        if (/glass|window|windshield/i.test(tag)) {
          return sharedGlass;
        }

        if (paintColor && (/body_?color|paint|carpaint|chassis/i.test(tag) || /^body$/i.test(oName))) {
          return getSharedPaintMaterial(srcMat, paintColor);
        }

        return srcMat;
      });
      object.material = Array.isArray(object.material) ? nextMats : nextMats[0];
    }

    if (
      /(wheel|tire|tyre)/i.test(object.name || '') &&
      !/steering/i.test(object.name || '') &&
      !/(wheel|tire|tyre)/i.test(object.parent?.name || '')
    ) {
      candidateWheels.push(object);
    }
  });

  bodyBounceGroup.updateMatrixWorld(true);
  const wBox = new THREE.Box3();
  const wCenter = new THREE.Vector3();
  for (const w of candidateWheels) {
    wBox.setFromObject(w);
    if (wBox.isEmpty()) continue;
    wBox.getCenter(wCenter);
    const localCenter = bodyBounceGroup.worldToLocal(wCenter.clone());

    const pivot = new THREE.Group();
    pivot.name = `WheelPivot_${w.name}`;
    pivot.position.copy(localCenter);
    bodyBounceGroup.add(pivot);
    pivot.updateMatrixWorld(true);
    pivot.attach(w);
    wheels.push(pivot);
  }

  if (headlightEntries.length === 0) {
    const hlOn = getSharedHeadlightMaterial(null, 'on');
    const hlOff = getSharedHeadlightMaterial(null, 'off');
    const tlRun = getSharedTaillightMaterial(null, 'running');
    const tlBrake = getSharedTaillightMaterial(null, 'brake');
    const tlOff = getSharedTaillightMaterial(null, 'off');
    const bulbGeo = getSharedFallbackBulbGeo();

    for (const sx of [-0.62, 0.62]) {
      const hl = new THREE.Mesh(bulbGeo, hlOn);
      hl.position.set(sx, 0.54, targetLength * 0.47);
      const tl = new THREE.Mesh(bulbGeo, tlRun);
      tl.position.set(sx, 0.6, -targetLength * 0.47);
      bodyBounceGroup.add(hl, tl);

      headlightEntries.push({ mesh: hl, slotIdx: 0, isArray: false, on: hlOn, off: hlOff });
      taillightEntries.push({ mesh: tl, slotIdx: 0, isArray: false, running: tlRun, brake: tlBrake, off: tlOff });
    }
    headlightMats.push(hlOn);
    taillightMats.push(tlRun);
  }

  let lastHeadOn = null;
  let lastTailMode = null;

  const setLights = ({ headlightsOn = true, braking = false } = {}) => {
    if (headlightsOn !== lastHeadOn) {
      lastHeadOn = headlightsOn;
      for (let i = 0; i < headlightEntries.length; i++) {
        const e = headlightEntries[i];
        const nextMat = headlightsOn ? e.on : e.off;
        if (e.isArray) e.mesh.material[e.slotIdx] = nextMat;
        else e.mesh.material = nextMat;
      }
    }
    const tailMode = braking ? 'brake' : headlightsOn ? 'running' : 'off';
    if (tailMode !== lastTailMode) {
      lastTailMode = tailMode;
      for (let i = 0; i < taillightEntries.length; i++) {
        const e = taillightEntries[i];
        const nextMat = e[tailMode];
        if (e.isArray) e.mesh.material[e.slotIdx] = nextMat;
        else e.mesh.material = nextMat;
      }
    }
  };

  const finalBounds = new THREE.Box3().setFromObject(root);

  return {
    root,
    bodyBounceGroup,
    model,
    wheels,
    headlightMats,
    taillightMats,
    setLights,
    url: sourceUrl,
    bounds: finalBounds,
    dispose() {
      headlightEntries.length = 0;
      taillightEntries.length = 0;
      headlightMats.length = 0;
      taillightMats.length = 0;
      wheels.length = 0;
      root.clear();
    },
  };
}
