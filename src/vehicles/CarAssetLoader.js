import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const loader = new GLTFLoader();
const cache = new Map();

export function loadCarAsset(url) {
  if (!cache.has(url)) cache.set(url, loader.loadAsync(url).then((gltf) => gltf.scene));
  return cache.get(url);
}

export function instantiateCarAsset(asset, targetLength = 4.4) {
  if (!asset) throw new Error('A real vehicle GLB must be loaded before spawning a car.');
  const root = new THREE.Group();
  root.name = 'RiggedOrDetailedVehicle';
  const model = asset.clone(true);
  model.updateMatrixWorld(true);
  const originalBounds = new THREE.Box3().setFromObject(model);
  const originalSize = originalBounds.getSize(new THREE.Vector3());
  const sourceLength = Math.max(originalSize.x, originalSize.z);
  if (!Number.isFinite(sourceLength) || sourceLength < 0.1) throw new Error('Vehicle GLB has empty or invalid bounds.');

  model.scale.multiplyScalar(targetLength / sourceLength);
  model.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(model);
  const center = bounds.getCenter(new THREE.Vector3());
  model.position.x -= center.x;
  model.position.y -= bounds.min.y;
  model.position.z -= center.z;

  const wheels = [];
  model.traverse((object) => {
    if (object.isMesh) {
      object.castShadow = true;
      object.receiveShadow = true;
    }
    if (/(wheel|tire|tyre)/i.test(object.name || '') && !/(wheel|tire|tyre)/i.test(object.parent?.name || '')) {
      wheels.push(object);
    }
  });
  root.add(model);
  return { root, wheels };
}
