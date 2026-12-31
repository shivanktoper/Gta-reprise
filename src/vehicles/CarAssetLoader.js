
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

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

let sharedGlassMaterial = null;
let sharedFallbackBulbGeo = null;
let sharedFallbackHeadlightMat = null;
let sharedFallbackTaillightMat = null;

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

function getSharedHeadlightMaterial(srcMat) {
  const key = srcMat ? srcMat.uuid : 'fallback_hl';
  if (!SHARED_HEADLIGHT_MATS.has(key)) {
    const mat = srcMat ? srcMat.clone() : new THREE.MeshBasicMaterial({ color: '#eef6ff' });
    if (mat.emissive) {
      mat.emissive = new THREE.Color('#eef6ff');
      mat.emissiveIntensity = 2.8;
    }
    SHARED_HEADLIGHT_MATS.set(key, mat);
  }
  return SHARED_HEADLIGHT_MATS.get(key);
}

function getSharedTaillightMaterial(srcMat) {
  const key = srcMat ? srcMat.uuid : 'fallback_tl';
  if (!SHARED_TAILLIGHT_MATS.has(key)) {
    const mat = srcMat ? srcMat.clone() : new THREE.MeshBasicMaterial({ color: '#ff1a2c' });
    if (mat.emissive) {
      mat.emissive = new THREE.Color('#ff1426');
      mat.emissiveIntensity = 1.4;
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

export function loadCarAsset(url) {
  if (!cache.has(url)) {
    cache.set(
      url,
      getLoader().loadAsync(url).then((gltf) => ({
        scene: gltf.scene,
        url,
      }))
    );
  }
  return cache.get(url);
}

/**
 * Instantiates any real CC0 / Ferrari .glb vehicle model normalized to targetLength (+Z forward),
 * configures shared cached clearcoat PBR glass, paint, headlight & taillight materials,
 * attaches wheel pivots directly to bodyBounceGroup so wheel rotation.x always aligns with
 * the lateral axle (+X) regardless of GLB orientation.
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
  const headlightMats = [];
  const taillightMats = [];
  const sharedGlass = getSharedGlassMaterial();

  const candidateWheels = [];
  model.traverse((object) => {
    if (object.isMesh) {
      object.castShadow = true;
      object.receiveShadow = true;

      const mats = Array.isArray(object.material) ? object.material : [object.material];
      const nextMats = mats.map((srcMat) => {
        if (!srcMat) return srcMat;
        const mName = srcMat.name || '';
        const oName = object.name || '';
        const tag = `${mName} ${oName}`;

        if (/taillight|brake|rear_?light|lights_red/i.test(tag)) {
          const mat = getSharedTaillightMaterial(srcMat);
          if (!taillightMats.includes(mat)) taillightMats.push(mat);
          return mat;
        }

        if (/headlight|projector|front_?light|turn_?signal|^leds?$|^lights$/i.test(tag)) {
          const mat = getSharedHeadlightMaterial(srcMat);
          if (!headlightMats.includes(mat)) headlightMats.push(mat);
          return mat;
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

  if (headlightMats.length === 0) {
    if (!sharedFallbackHeadlightMat) {
      sharedFallbackHeadlightMat = new THREE.MeshBasicMaterial({ color: '#eef6ff' });
    }
    if (!sharedFallbackTaillightMat) {
      sharedFallbackTaillightMat = new THREE.MeshBasicMaterial({ color: '#ff1a2c' });
    }
    const bulbGeo = getSharedFallbackBulbGeo();
    for (const sx of [-0.62, 0.62]) {
      const hl = new THREE.Mesh(bulbGeo, sharedFallbackHeadlightMat);
      hl.position.set(sx, 0.54, targetLength * 0.47);
      const tl = new THREE.Mesh(bulbGeo, sharedFallbackTaillightMat);
      tl.position.set(sx, 0.6, -targetLength * 0.47);
      bodyBounceGroup.add(hl, tl);
    }
    headlightMats.push(sharedFallbackHeadlightMat);
    taillightMats.push(sharedFallbackTaillightMat);
  }

  const finalBounds = new THREE.Box3().setFromObject(root);

  return {
    root,
    bodyBounceGroup,
    model,
    wheels,
    headlightMats,
    taillightMats,
    url: sourceUrl,
    bounds: finalBounds,
    dispose() {
      // Cached paint, glass, headlight & taillight materials are shared across vehicles
    },
  };
}
