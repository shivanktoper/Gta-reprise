import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { WORLD } from './WorldLayout.js';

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

/**
 * Self-contained non-indexed BufferGeometry merger for building instanced multi-part
 * micro-prop hardware (runner collar, locking pin, 8 radial canopy ribs, top finial).
 */
function mergePartGeometries(geometries) {
  const nonIndexed = geometries.map((g) => (g.index ? g.toNonIndexed() : g));
  let totalVerts = 0;
  for (const g of nonIndexed) {
    totalVerts += g.attributes.position.count;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);

  let vOffset = 0;
  for (let i = 0; i < nonIndexed.length; i++) {
    const g = nonIndexed[i];
    if (!g.attributes.normal) g.computeVertexNormals();
    const pos = g.attributes.position;
    const norm = g.attributes.normal;
    const uv = g.attributes.uv;
    const count = pos.count;

    positions.set(pos.array, vOffset * 3);
    if (norm) normals.set(norm.array, vOffset * 3);
    if (uv) uvs.set(uv.array, vOffset * 2);

    vOffset += count;
    if (g !== geometries[i]) {
      g.dispose();
    }
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  return merged;
}

function createSunbrellaStripeTexture() {
  const w = 256;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  const panels = 8;
  const pw = w / panels;
  for (let i = 0; i < panels; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#ffffff' : '#dfd6ca';
    ctx.fillRect(i * pw, 0, pw + 1, h);

    ctx.fillStyle = 'rgba(40, 36, 34, 0.25)';
    ctx.fillRect(i * pw, 0, 2, h);
  }

  ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
  for (let y = 0; y < h; y += 3) {
    ctx.fillRect(0, y, w, 1);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function buildUmbrellaHardwareGeometry() {
  const parts = [];

  const runner = new THREE.CylinderGeometry(0.056, 0.056, 0.14, 10);
  runner.translate(0, 1.56, 0);
  parts.push(runner);

  const pin = new THREE.CylinderGeometry(0.011, 0.011, 0.11, 6);
  pin.rotateZ(Math.PI * 0.5);
  pin.translate(0.058, 1.56, 0);
  parts.push(pin);

  const peakHub = new THREE.CylinderGeometry(0.068, 0.052, 0.06, 10);
  peakHub.translate(0, 2.24, 0);
  parts.push(peakHub);

  const finialStem = new THREE.CylinderGeometry(0.018, 0.036, 0.09, 8);
  finialStem.translate(0, 2.31, 0);
  parts.push(finialStem);

  const finialBall = new THREE.SphereGeometry(0.038, 10, 8);
  finialBall.translate(0, 2.37, 0);
  parts.push(finialBall);

  const ribCount = 8;
  const hubY = 2.21;
  const rimR = 0.98;
  const rimY = 1.84;
  const runnerY = 1.56;
  const midR = 0.48;
  const midY = 2.025;

  const upVec = new THREE.Vector3(0, 1, 0);
  const addBar = (p0, p1, radius) => {
    const dir = new THREE.Vector3().subVectors(p1, p0);
    const len = dir.length();
    const bar = new THREE.CylinderGeometry(radius, radius, len, 5);
    const quat = new THREE.Quaternion().setFromUnitVectors(upVec, dir.normalize());
    bar.applyQuaternion(quat);
    bar.translate((p0.x + p1.x) * 0.5, (p0.y + p1.y) * 0.5, (p0.z + p1.z) * 0.5);
    parts.push(bar);
  };

  for (let i = 0; i < ribCount; i++) {
    const ang = (i / ribCount) * Math.PI * 2;
    const cos = Math.cos(ang);
    const sin = Math.sin(ang);

    const pHub = new THREE.Vector3(cos * 0.04, hubY, sin * 0.04);
    const pRim = new THREE.Vector3(cos * rimR, rimY, sin * rimR);
    const pRunner = new THREE.Vector3(cos * 0.045, runnerY, sin * 0.045);
    const pMid = new THREE.Vector3(cos * midR, midY, sin * midR);

    addBar(pHub, pRim, 0.013);
    addBar(pRunner, pMid, 0.01);

    const tipCap = new THREE.SphereGeometry(0.018, 6, 5);
    tipCap.translate(pRim.x, pRim.y, pRim.z);
    parts.push(tipCap);
  }

  const merged = mergePartGeometries(parts);
  for (const p of parts) p.dispose();
  return merged;
}

function buildUmbrellaBaseGeometry() {
  const parts = [];
  const lowerPlate = new THREE.CylinderGeometry(0.32, 0.36, 0.05, 16);
  lowerPlate.translate(0, 0.025, 0);
  parts.push(lowerPlate);

  const upperStep = new THREE.CylinderGeometry(0.18, 0.28, 0.045, 16);
  upperStep.translate(0, 0.072, 0);
  parts.push(upperStep);

  const neckCollar = new THREE.CylinderGeometry(0.055, 0.075, 0.14, 10);
  neckCollar.translate(0, 0.16, 0);
  parts.push(neckCollar);

  const merged = mergePartGeometries(parts);
  for (const p of parts) p.dispose();
  return merged;
}

function buildScallopedValanceGeometry() {
  const segs = 48;
  const geo = new THREE.CylinderGeometry(1.0, 1.015, 0.22, segs, 3, true);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ang = Math.atan2(z, x);
    const tDown = THREE.MathUtils.clamp((0.11 - y) / 0.22, 0, 1);
    const scallop = Math.abs(Math.sin(ang * 4.0)) * 0.065 * tDown;
    pos.setY(i, y + 1.75 + scallop);
  }
  geo.computeVertexNormals();
  return geo;
}

const STATIC_WIND_CACHE_KEYS = {
  frond: 'wind_frond_v1',
  canopy: 'wind_canopy_v1',
  awning: 'wind_awning_v1',
  umbrella: 'wind_umbrella_v1',
  cloth: 'wind_cloth_v1',
  grass: 'wind_foliage_v1',
};

/**
 * Unified World Wind, Foliage/Cloth Shaders, Micro-Detailed Props & Walk/Sprint Surface Foley:
 * - Static global shader cache keys (`wind_foliage_v1`, `wind_cloth_v1`, etc.) with zero per-frame recompilation
 * - Properly scaled 0.06m-0.09m falling leaves & dust matrices initialized cleanly on creation
 * - Instanced multi-part Café & Beach Umbrellas (weighted cast-iron base, center rod, runner collar & pin,
 *   8 radial ribs, top finial cap, striped scalloped canopy + billowing cloth valance)
 * - Distinct Walk vs. Sprint ground & water foley signatures:
 *   - WALK (1.0 < speed <= 4.2 m/s): 0.52s heel-to-toe ticks, faint beach/puddle micro-sheen, gentle water rings
 *   - SPRINT (speed > 4.2 m/s + Shift): 0.29s aggressive strike cadence, backward-flung gravel chips,
 *     golden sand spray plumes, grass/mud flecks, and explosive surf/puddle rooster-tails
 */
export class WorldPhysicsFoley {
  constructor(scene, physicsWorld, { maxAnisotropy = 8, audioManager = null } = {}) {
    this.scene = scene;
    this.physicsWorld = physicsWorld;
    this.maxAnisotropy = Math.min(8, Math.max(1, maxAnisotropy || 8));
    this.audioManager =
      audioManager || (typeof window !== 'undefined' ? window.__audioManager : null);

    this.group = new THREE.Group();
    this.group.name = 'WorldPhysicsFoley';
    this.scene.add(this.group);

    this.windUniforms = {
      uWindTime: { value: 0 },
      uWindStrength: { value: 1.0 },
      uWindDir: { value: new THREE.Vector2(0.84, 0.54).normalize() },
    };

    this._dynamicProps = [];
    this.propObstacles = [];
    this.umbrellaSpots = [];
    this.awningBoxes = [];
    this._interiorZones = [];
    this._sharedPropGeos = [];
    this._sharedPropMats = [];
    this._instancedMeshes = [];
    this._disposables = [];

    this._umbrellaEntries = [];
    this._umbrellaInstanced = null;

    this._leafMesh = null;
    this._leaves = [];
    this._leafTextures = null;

    this._grassMesh = null;
    this._fernMesh = null;
    this._rockMesh = null;
    this._twigMesh = null;

    this._dustPool = [];
    this._dustMesh = null;
    this._dustCursor = 0;
    this._dustCooldown = 0;

    this._sprintChipPool = [];
    this._sprintChipMesh = null;
    this._sprintChipCursor = 0;

    this._stepAudioCooldown = 0;
    this._walkWetCooldown = 0;
    this._waterSplashDebounce = 0;

    this._ripplePool = [];
    this._rippleMesh = null;
    this._rippleCursor = 0;
    this._rippleCooldown = 0;

    this._dropletPool = [];
    this._dropletMesh = null;
    this._dropletCursor = 0;

    this._tmpDummy = new THREE.Object3D();
    this._tmpMat4 = new THREE.Matrix4();
    this._tmpVec = new THREE.Vector3();
    this._tmpCarVel = new THREE.Vector3();
    this._tmpColor = new THREE.Color('#c6c9d2');

    this._shiftPressed = false;
    this._onKeyDown = null;
    this._onKeyUp = null;
    if (typeof window !== 'undefined') {
      this._onKeyDown = (e) => {
        if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') this._shiftPressed = true;
      };
      this._onKeyUp = (e) => {
        if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') this._shiftPressed = false;
      };
      window.addEventListener('keydown', this._onKeyDown);
      window.addEventListener('keyup', this._onKeyUp);
    }

    this._wasInWater = false;
    this._wasGrounded = true;
    this._prevPlayerPos = new THREE.Vector3();
    this._hasPrevPlayer = false;
    this._prevCarPos = new THREE.Vector3();
    this._hasPrevCar = false;

    this._leafTextures = this.createLeafTextures();
    this._initDriftingLeaves(160);
    this._initDustBurstPool(112);
    this._initSprintChipPool(120);
    this._initWaterRipplePool(36);
    this._initDropletSplashPool(96);
    this._spawnOuterRegionGroundFoley();
    this._spawnCoastalClothBanners();

    if (typeof window !== 'undefined') {
      window.__worldFoley = this;
    }
  }

  _trackInstancedMesh(mesh) {
    if (mesh) {
      this._instancedMeshes.push(mesh);
      this.group.add(mesh);
    }
    return mesh;
  }

  setAudioManager(am) {
    this.audioManager = am;
  }

  setInteriorZones(zones = []) {
    this._interiorZones = Array.isArray(zones) ? zones : [];
  }

  getUmbrellaColliders() {
    return this.umbrellaSpots;
  }

  getAwningBoxes() {
    return this.awningBoxes;
  }

  _getAudio() {
    return this.audioManager || (typeof window !== 'undefined' ? window.__audioManager : null);
  }

  playWaterSplashSound(intensity = 1.0, position = null) {
    this._getAudio()?.playWaterSplash?.(intensity, position);
  }

  playFootstepSound(
    surfaceType = 'asphalt',
    speedRatio = 1.0,
    sprinting = false,
    wetness = 0,
    position = null
  ) {
    this._getAudio()?.playFootstep?.(surfaceType, {
      speedRatio,
      sprinting,
      wetness,
      position,
    });
  }

  /**
   * Triggers a debounced (0.35s shoreline oscillation guard) water splash at `pos`.
   */
  triggerWaterSplash(pos, power = 1.0) {
    if (!pos || this._waterSplashDebounce > 0) return false;
    this._waterSplashDebounce = 0.35;

    const y = Number.isFinite(pos.y) ? pos.y : -0.17;
    const count = Math.round(14 + THREE.MathUtils.clamp(power, 0.4, 1.8) * 12);
    this.spawnSplashDroplets(pos.x, y, pos.z, count, power);
    this.spawnWaterRipple(pos.x, pos.z, 3.8 + power * 1.8, y);
    this.playWaterSplashSound(power, pos);
    return true;
  }

  /**
   * Attaches GPU wind animation using deterministic static program cache keys
   * (`wind_foliage_v1`, `wind_cloth_v1`, etc.) and uniform-driven per-material parameters.
   */
  attachWindShader(
    material,
    { mode = 'frond', swayAmp = 0.22, freq = 1.45, heightStart = 0.15, heightEnd = 3.5 } = {}
  ) {
    const resolvedMode = STATIC_WIND_CACHE_KEYS[mode] ? mode : 'grass';
    const staticKey = STATIC_WIND_CACHE_KEYS[resolvedMode];

    material.userData.windParams =
      material.userData.windParams ||
      new THREE.Vector4(swayAmp, freq, heightStart, heightEnd);
    material.userData.windParams.set(swayAmp, freq, heightStart, heightEnd);

    material.customProgramCacheKey = () => staticKey;
    const uniforms = this.windUniforms;
    const paramsVec = material.userData.windParams;

    material.onBeforeCompile = (shader) => {
      shader.uniforms.uWindTime = uniforms.uWindTime;
      shader.uniforms.uWindStrength = uniforms.uWindStrength;
      shader.uniforms.uWindDir = uniforms.uWindDir;
      shader.uniforms.uWindParams = { value: paramsVec };

      shader.vertexShader = shader.vertexShader.replace(
        '#include <common>',
        /* glsl */ `#include <common>
         uniform float uWindTime;
         uniform float uWindStrength;
         uniform vec2 uWindDir;
         uniform vec4 uWindParams;`
      );

      let swaySnippet = '';
      if (resolvedMode === 'frond') {
        swaySnippet = /* glsl */ `
          #ifdef USE_INSTANCING
            vec4 wPos = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          #else
            vec4 wPos = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          #endif
          float tipW = smoothstep(uWindParams.z, uWindParams.w, position.z);
          float phase = wPos.x * 0.35 + wPos.z * 0.27;
          float gust = sin(uWindTime * uWindParams.y + phase) * 0.65
                     + sin(uWindTime * (uWindParams.y * 1.95) + phase * 1.7 + position.z) * 0.35;
          float amp = uWindParams.x * uWindStrength * tipW;
          transformed.y += gust * amp;
          transformed.x += uWindDir.x * sin(uWindTime * (uWindParams.y * 0.85) + phase) * amp * 0.78;
          transformed.z += uWindDir.y * cos(uWindTime * (uWindParams.y * 0.75) + phase) * amp * 0.32;
        `;
      } else if (resolvedMode === 'canopy') {
        swaySnippet = /* glsl */ `
          #ifdef USE_INSTANCING
            vec4 wOrigin = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          #else
            vec4 wOrigin = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          #endif
          float edgeW = smoothstep(uWindParams.z, uWindParams.w, length(position));
          float phase = wOrigin.x * 0.42 + wOrigin.z * 0.38 + position.y * 1.1;
          float flutter = sin(uWindTime * uWindParams.y + phase) * 0.65
                        + cos(uWindTime * (uWindParams.y * 2.1) + phase * 1.5) * 0.35;
          float amp = uWindParams.x * uWindStrength * edgeW;
          transformed.x += uWindDir.x * flutter * amp;
          transformed.z += uWindDir.y * flutter * amp;
          transformed.y += sin(uWindTime * (uWindParams.y * 1.6) + phase) * amp * 0.55;
        `;
      } else if (resolvedMode === 'awning') {
        swaySnippet = /* glsl */ `
          #ifdef USE_INSTANCING
            vec4 wPos = modelMatrix * instanceMatrix * vec4(position, 1.0);
          #else
            vec4 wPos = modelMatrix * vec4(position, 1.0);
          #endif
          float edgeW = smoothstep(uWindParams.z, uWindParams.w, position.x);
          float phase = wPos.z * 1.35 + wPos.x * 0.8;
          float billow = sin(uWindTime * uWindParams.y + phase) * 0.65
                       + sin(uWindTime * (uWindParams.y * 2.25) + wPos.z * 2.6) * 0.35;
          float amp = uWindParams.x * uWindStrength * edgeW;
          transformed.y += (billow * 0.85 + 0.28) * amp;
          transformed.x += uWindDir.x * billow * amp * 0.32;
          transformed.z += uWindDir.y * cos(uWindTime * (uWindParams.y * 1.5) + phase) * amp * 0.24;
        `;
      } else if (resolvedMode === 'umbrella') {
        swaySnippet = /* glsl */ `
          #ifdef USE_INSTANCING
            vec4 wPos = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          #else
            vec4 wPos = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          #endif
          float edgeW = smoothstep(uWindParams.z, uWindParams.w, length(position.xz));
          float ang = atan(position.z, position.x);
          float phase = wPos.x * 0.45 + wPos.z * 0.45 + ang * 3.0;
          float ripple = sin(uWindTime * uWindParams.y + phase) * 0.65
                       + cos(uWindTime * (uWindParams.y * 1.9) + ang * 5.0) * 0.35;
          float amp = uWindParams.x * uWindStrength * edgeW;
          transformed.y += ripple * amp;
          transformed.x += uWindDir.x * sin(uWindTime * (uWindParams.y * 1.1) + wPos.x) * amp * 0.45;
          transformed.z += uWindDir.y * cos(uWindTime * (uWindParams.y * 1.1) + wPos.z) * amp * 0.45;
        `;
      } else if (resolvedMode === 'cloth') {
        swaySnippet = /* glsl */ `
          #ifdef USE_INSTANCING
            vec4 wPos = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          #else
            vec4 wPos = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          #endif
          float pinWeight = smoothstep(uWindParams.z, uWindParams.w, uv.x);
          float phase = wPos.x * 0.55 + wPos.z * 0.47;
          float travel = uWindTime * uWindParams.y - uv.x * 5.8 + uv.y * 2.4 + phase;
          float billow = sin(travel) * 0.64 + sin(travel * 1.85 + 1.1) * 0.36;
          float flutter = cos(uWindTime * (uWindParams.y * 2.7) - uv.x * 9.5 + phase) * 0.32;
          float amp = uWindParams.x * uWindStrength * pinWeight;
          transformed.z += (billow + flutter) * amp;
          transformed.x += uWindDir.x * abs(billow) * amp * 0.36;
          transformed.y += sin(travel * 0.8 + uv.y * 3.14) * amp * 0.28;
        `;
      } else {
        swaySnippet = /* glsl */ `
          #ifdef USE_INSTANCING
            vec4 wOrigin = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          #else
            vec4 wOrigin = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          #endif
          float hWeight = smoothstep(uWindParams.z, uWindParams.w, position.y);
          float phase = wOrigin.x * 0.45 + wOrigin.z * 0.41;
          float sway = sin(uWindTime * uWindParams.y + phase) * 0.7
                     + sin(uWindTime * (uWindParams.y * 2.15) + phase * 1.6) * 0.3;
          float amp = uWindParams.x * uWindStrength * hWeight * hWeight;
          transformed.x += uWindDir.x * sway * amp;
          transformed.z += uWindDir.y * sway * amp;
          transformed.y -= abs(sway) * amp * 0.14;
        `;
      }

      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         ${swaySnippet}`
      );
    };
    return material;
  }

  _spawnCoastalClothBanners() {
    const poleGeo = new THREE.CylinderGeometry(0.04, 0.05, 4.4, 7);
    const poleMat = new THREE.MeshStandardMaterial({
      color: '#e6eaef',
      roughness: 0.35,
      metalness: 0.75,
    });
    const flagGeo = new THREE.PlaneGeometry(1.7, 0.92, 12, 6);
    flagGeo.translate(0.85, 0, 0);

    const clothColors = ['#ff4e88', '#2fd4e6', '#ffaa3b', '#f2e8dc'];
    const clothMats = clothColors.map((hex) => {
      const m = new THREE.MeshPhysicalMaterial({
        color: hex,
        roughness: 0.78,
        sheen: 0.45,
        sheenColor: new THREE.Color('#ffffff'),
        side: THREE.DoubleSide,
      });
      this.attachWindShader(m, {
        mode: 'cloth',
        swayAmp: 0.24,
        freq: 3.1,
        heightStart: 0.04,
        heightEnd: 0.95,
      });
      return m;
    });

    const bannerSpots = [
      { x: WORLD.boardwalkOuterX - 0.8, y: 0.22, z: -96 },
      { x: WORLD.boardwalkOuterX - 0.8, y: 0.22, z: -32 },
      { x: WORLD.boardwalkOuterX - 0.8, y: 0.22, z: 32 },
      { x: WORLD.boardwalkOuterX - 0.8, y: 0.22, z: 96 },
      { x: 64, y: 0.35, z: -168 },
      { x: 64, y: 0.35, z: -195 },
      { x: 64, y: 0.35, z: -222 },
      { x: 64, y: 0.35, z: -249 },
    ];

    bannerSpots.forEach((spot, i) => {
      const pole = new THREE.Mesh(poleGeo, poleMat);
      pole.position.set(spot.x, spot.y + 2.2, spot.z);
      pole.castShadow = true;
      this.group.add(pole);

      const flag = new THREE.Mesh(flagGeo, clothMats[i % clothMats.length]);
      flag.position.set(spot.x, spot.y + 3.85, spot.z);
      flag.rotation.y = 0.25;
      flag.castShadow = true;
      this.group.add(flag);
    });

    this._sharedPropGeos.push(poleGeo, flagGeo);
    this._sharedPropMats.push(poleMat, ...clothMats);
  }

  createLeafTextures() {
    const size = 128;
    const colorCanvas = document.createElement('canvas');
    colorCanvas.width = size;
    colorCanvas.height = size;
    const cCtx = colorCanvas.getContext('2d');

    const alphaCanvas = document.createElement('canvas');
    alphaCanvas.width = size;
    alphaCanvas.height = size;
    const aCtx = alphaCanvas.getContext('2d');

    const heightData = new Float32Array(size * size);

    cCtx.clearRect(0, 0, size, size);
    aCtx.fillStyle = '#000000';
    aCtx.fillRect(0, 0, size, size);

    for (let y = 0; y < size; y++) {
      const v = y / (size - 1);
      const halfSpan = Math.sin(Math.pow(v, 0.72) * Math.PI) * (size * 0.44);
      const midX = size * 0.5;
      for (let x = 0; x < size; x++) {
        const dx = Math.abs(x - midX);
        const idx = y * size + x;
        if (dx <= halfSpan && v > 0.04 && v < 0.97) {
          const edgeRatio = dx / Math.max(1, halfSpan);
          const veinWave = Math.sin((v * 26 - edgeRatio * 9) * Math.PI) * 0.5 + 0.5;
          const midrib = Math.exp(-Math.pow(dx / 2.2, 2));
          const vein = veinWave * (1 - edgeRatio * 0.5) * 0.45 + midrib * 0.85;
          heightData[idx] = vein;

          const r = Math.round(52 + vein * 28 + edgeRatio * 20);
          const g = Math.round(112 + vein * 42 - edgeRatio * 14);
          const b = Math.round(44 + vein * 14);
          cCtx.fillStyle = `rgb(${r},${g},${b})`;
          cCtx.fillRect(x, y, 1, 1);

          const alpha =
            edgeRatio > 0.92 ? Math.round((1 - (edgeRatio - 0.92) / 0.08) * 255) : 255;
          aCtx.fillStyle = `rgb(${alpha},${alpha},${alpha})`;
          aCtx.fillRect(x, y, 1, 1);
        }
      }
    }

    const normCanvas = document.createElement('canvas');
    normCanvas.width = size;
    normCanvas.height = size;
    const nCtx = normCanvas.getContext('2d');
    const nImg = nCtx.createImageData(size, size);
    const strength = 3.2;

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const xl = heightData[y * size + Math.max(0, x - 1)];
        const xr = heightData[y * size + Math.min(size - 1, x + 1)];
        const yu = heightData[Math.max(0, y - 1) * size + x];
        const yd = heightData[Math.min(size - 1, y + 1) * size + x];

        let nx = (xl - xr) * strength;
        let ny = (yu - yd) * strength;
        let nz = 1.0;
        const inv = 1 / Math.hypot(nx, ny, nz);
        nx *= inv;
        ny *= inv;
        nz *= inv;

        const p = (y * size + x) * 4;
        nImg.data[p] = Math.round((nx * 0.5 + 0.5) * 255);
        nImg.data[p + 1] = Math.round((ny * 0.5 + 0.5) * 255);
        nImg.data[p + 2] = Math.round((nz * 0.5 + 0.5) * 255);
        nImg.data[p + 3] = 255;
      }
    }
    nCtx.putImageData(nImg, 0, 0);

    const map = new THREE.CanvasTexture(colorCanvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = this.maxAnisotropy;

    const alphaMap = new THREE.CanvasTexture(alphaCanvas);
    alphaMap.anisotropy = this.maxAnisotropy;

    const normalMap = new THREE.CanvasTexture(normCanvas);
    normalMap.anisotropy = this.maxAnisotropy;

    this._disposables.push(map, alphaMap, normalMap);
    return { map, alphaMap, normalMap };
  }

  createCanopyClusterTextures() {
    const size = 256;
    const cCanvas = document.createElement('canvas');
    cCanvas.width = size;
    cCanvas.height = size;
    const cCtx = cCanvas.getContext('2d');

    const aCanvas = document.createElement('canvas');
    aCanvas.width = size;
    aCanvas.height = size;
    const aCtx = aCanvas.getContext('2d');

    cCtx.clearRect(0, 0, size, size);
    aCtx.fillStyle = '#000000';
    aCtx.fillRect(0, 0, size, size);

    const rand = mulberry32(5150);

    cCtx.strokeStyle = '#4e3b28';
    cCtx.lineWidth = 4;
    cCtx.beginPath();
    cCtx.moveTo(size * 0.5, size * 0.94);
    cCtx.quadraticCurveTo(size * 0.48, size * 0.55, size * 0.52, size * 0.14);
    cCtx.stroke();

    aCtx.strokeStyle = '#ffffff';
    aCtx.lineWidth = 4;
    aCtx.beginPath();
    aCtx.moveTo(size * 0.5, size * 0.94);
    aCtx.quadraticCurveTo(size * 0.48, size * 0.55, size * 0.52, size * 0.14);
    aCtx.stroke();

    for (let i = 0; i < 28; i++) {
      const ang = (i / 28) * Math.PI * 2 + (rand() - 0.5) * 0.45;
      const rad = 18 + rand() * 78;
      const cx = size * 0.5 + Math.cos(ang) * rad * 0.92;
      const cy = size * 0.5 + Math.sin(ang) * rad * 0.92;
      const lw = 18 + rand() * 14;
      const lh = 34 + rand() * 20;
      const leafRot = ang + Math.PI * 0.5 + (rand() - 0.5) * 0.6;

      const shade = rand();
      const r = Math.round(44 + shade * 52);
      const g = Math.round(108 + shade * 54);
      const b = Math.round(36 + shade * 24);

      cCtx.save();
      cCtx.translate(cx, cy);
      cCtx.rotate(leafRot);
      cCtx.fillStyle = `rgb(${r},${g},${b})`;
      cCtx.beginPath();
      cCtx.moveTo(0, -lh * 0.55);
      cCtx.quadraticCurveTo(lw * 0.72, -lh * 0.1, 0, lh * 0.55);
      cCtx.quadraticCurveTo(-lw * 0.72, -lh * 0.1, 0, -lh * 0.55);
      cCtx.fill();

      cCtx.strokeStyle = `rgba(${r + 28},${Math.min(255, g + 34)},${b + 16},0.65)`;
      cCtx.lineWidth = 1.4;
      cCtx.beginPath();
      cCtx.moveTo(0, -lh * 0.42);
      cCtx.lineTo(0, lh * 0.45);
      cCtx.stroke();
      cCtx.restore();

      aCtx.save();
      aCtx.translate(cx, cy);
      aCtx.rotate(leafRot);
      aCtx.fillStyle = '#ffffff';
      aCtx.beginPath();
      aCtx.moveTo(0, -lh * 0.55);
      aCtx.quadraticCurveTo(lw * 0.72, -lh * 0.1, 0, lh * 0.55);
      aCtx.quadraticCurveTo(-lw * 0.72, -lh * 0.1, 0, -lh * 0.55);
      aCtx.fill();
      aCtx.restore();
    }

    const map = new THREE.CanvasTexture(cCanvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = this.maxAnisotropy;

    const alphaMap = new THREE.CanvasTexture(aCanvas);
    alphaMap.anisotropy = this.maxAnisotropy;

    this._disposables.push(map, alphaMap);
    return { map, alphaMap };
  }

  _initDriftingLeaves(count) {
    const rand = mulberry32(9001);
    const leafGeo = new THREE.PlaneGeometry(0.085, 0.045, 3, 2);
    const pos = leafGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const lx = pos.getX(i);
      const ly = pos.getY(i);
      pos.setZ(i, -lx * lx * 1.4 + Math.abs(ly) * 0.22);
    }
    leafGeo.computeVertexNormals();

    const leafMat = new THREE.MeshStandardMaterial({
      map: this._leafTextures.map,
      alphaMap: this._leafTextures.alphaMap,
      normalMap: this._leafTextures.normalMap,
      normalScale: new THREE.Vector2(1.0, 1.0),
      alphaTest: 0.45,
      roughness: 0.65,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });

    this._leafMesh = this._trackInstancedMesh(new THREE.InstancedMesh(leafGeo, leafMat, count));
    this._leafMesh.frustumCulled = false;
    this._disposables.push(leafGeo, leafMat);

    for (let i = 0; i < count; i++) {
      const leaf = {
        x: -28 + rand() * 76,
        y: 0.8 + rand() * 12.5,
        z: -120 + rand() * 240,
        fallSpeed: 0.72 + rand() * 0.85,
        driftScale: 0.8 + rand() * 0.9,
        phase: rand() * Math.PI * 2,
        rotX: rand() * Math.PI * 2,
        rotY: rand() * Math.PI * 2,
        rotZ: rand() * Math.PI * 2,
        spinX: (rand() - 0.5) * 3.2,
        spinY: (rand() - 0.5) * 2.8,
        spinZ: (rand() - 0.5) * 2.4,
        scale: 0.72 + rand() * 0.34,
      };
      this._leaves.push(leaf);
      this._tmpDummy.position.set(leaf.x, leaf.y, leaf.z);
      this._tmpDummy.rotation.set(leaf.rotX, leaf.rotY, leaf.rotZ);
      this._tmpDummy.scale.setScalar(leaf.scale);
      this._tmpDummy.updateMatrix();
      this._leafMesh.setMatrixAt(i, this._tmpDummy.matrix);
    }
    this._leafMesh.instanceMatrix.needsUpdate = true;
  }

  _spawnOuterRegionGroundFoley() {
    const rand = mulberry32(42420);
    const sageGeo = new THREE.DodecahedronGeometry(0.42, 0);
    const sageMat = new THREE.MeshStandardMaterial({ color: '#6b7e4c', roughness: 0.88 });
    this.attachWindShader(sageMat, {
      mode: 'grass',
      swayAmp: 0.12,
      freq: 1.65,
      heightStart: 0.05,
      heightEnd: 0.6,
    });

    const desertRockGeo = new THREE.DodecahedronGeometry(0.55, 0);
    const desertRockMat = new THREE.MeshStandardMaterial({ color: '#9c4b2e', roughness: 0.93 });

    const sageMats = [];
    const rockMats = [];
    const dummy = new THREE.Object3D();

    for (let i = 0; i < 240; i++) {
      const rx = -1050 + rand() * 1850;
      const rz = 360 + rand() * 760;
      if (Math.abs(rz - 640) < 22 || Math.abs(rx + 460) < 200) continue;
      dummy.position.set(rx, 0.28, rz);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.set(0.75 + rand() * 0.8, 0.65 + rand() * 0.6, 0.75 + rand() * 0.8);
      dummy.updateMatrix();
      sageMats.push(dummy.matrix.clone());
    }

    for (let i = 0; i < 180; i++) {
      const rx = -1050 + rand() * 1850;
      const rz = 360 + rand() * 760;
      if (Math.abs(rz - 640) < 22 || Math.abs(rx + 460) < 190) continue;
      dummy.position.set(rx, 0.22, rz);
      dummy.rotation.set(rand() * 2, rand() * 3, rand() * 2);
      dummy.scale.set(0.7 + rand() * 1.3, 0.45 + rand() * 0.7, 0.7 + rand() * 1.3);
      dummy.updateMatrix();
      rockMats.push(dummy.matrix.clone());
    }

    if (sageMats.length) {
      const sm = this._trackInstancedMesh(new THREE.InstancedMesh(sageGeo, sageMat, sageMats.length));
      for (let i = 0; i < sageMats.length; i++) sm.setMatrixAt(i, sageMats[i]);
      sm.instanceMatrix.needsUpdate = true;
    }
    if (rockMats.length) {
      const rm = this._trackInstancedMesh(
        new THREE.InstancedMesh(desertRockGeo, desertRockMat, rockMats.length)
      );
      rm.castShadow = true;
      rm.receiveShadow = true;
      for (let i = 0; i < rockMats.length; i++) rm.setMatrixAt(i, rockMats[i]);
      rm.instanceMatrix.needsUpdate = true;
    }
    this._disposables.push(sageGeo, sageMat, desertRockGeo, desertRockMat);
  }

  spawnTreeUndergrowth(treeBases = [], { parkInnerX = 20, parkOuterX = 32, crosswalks = [] } = {}) {
    const rand = mulberry32(8421);

    const fernPositions = [];
    const fernIndices = [];
    let vOff = 0;
    const fronds = 7;
    const segs = 5;
    for (let f = 0; f < fronds; f++) {
      const ang = (f / fronds) * Math.PI * 2 + (f % 2) * 0.2;
      const cosA = Math.cos(ang);
      const sinA = Math.sin(ang);
      const len = 0.65 + (f % 2) * 0.18;
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const r = t * len;
        const y = Math.sin(t * Math.PI * 0.85) * 0.34 - t * t * 0.18 + 0.04;
        const hw = Math.sin(Math.pow(t, 0.7) * Math.PI) * 0.14;
        const lx = r * cosA;
        const lz = r * sinA;
        const px = -sinA * hw;
        const pz = cosA * hw;
        fernPositions.push(lx - px, y, lz - pz, lx + px, y, lz + pz);
        if (i < segs) {
          const row = vOff + i * 2;
          fernIndices.push(row, row + 2, row + 1, row + 1, row + 2, row + 3);
        }
      }
      vOff += (segs + 1) * 2;
    }
    const fernGeo = new THREE.BufferGeometry();
    fernGeo.setAttribute('position', new THREE.Float32BufferAttribute(fernPositions, 3));
    fernGeo.setIndex(fernIndices);
    fernGeo.computeVertexNormals();

    const fernMat = new THREE.MeshPhysicalMaterial({
      color: '#3c7a3e',
      roughness: 0.64,
      sheen: 0.35,
      sheenColor: new THREE.Color('#9cd858'),
      side: THREE.DoubleSide,
    });
    this.attachWindShader(fernMat, {
      mode: 'grass',
      swayAmp: 0.14,
      freq: 1.95,
      heightStart: 0.05,
      heightEnd: 0.42,
    });

    const rockGeo = new THREE.DodecahedronGeometry(0.32, 0);
    const rockMat = new THREE.MeshStandardMaterial({
      color: '#7c766d',
      roughness: 0.92,
      metalness: 0.03,
    });
    const twigGeo = new THREE.CylinderGeometry(0.015, 0.025, 0.68, 5);
    twigGeo.rotateZ(Math.PI / 2);
    const twigMat = new THREE.MeshStandardMaterial({ color: '#58412f', roughness: 0.95 });

    const tuftGeo = new THREE.PlaneGeometry(0.1, 0.66, 1, 3);
    tuftGeo.translate(0, 0.33, 0);
    const tPos = tuftGeo.attributes.position;
    for (let i = 0; i < tPos.count; i++) {
      const t = tPos.getY(i) / 0.66;
      tPos.setX(i, tPos.getX(i) * (1 - t * 0.85));
      tPos.setZ(i, t * t * 0.14);
    }
    tuftGeo.computeVertexNormals();

    const tuftMat = new THREE.MeshStandardMaterial({
      color: '#467b3c',
      roughness: 0.78,
      side: THREE.DoubleSide,
    });
    this.attachWindShader(tuftMat, {
      mode: 'grass',
      swayAmp: 0.22,
      freq: 1.75,
      heightStart: 0.05,
      heightEnd: 0.66,
    });

    const fernMatrices = [];
    const rockMatrices = [];
    const twigMatrices = [];
    const tuftMatrices = [];
    const dummy = new THREE.Object3D();

    for (const tb of treeBases) {
      const countScale = tb.isGnarled ? 1.6 : 0.85;
      const numFerns = Math.round(4 * countScale);
      for (let i = 0; i < numFerns; i++) {
        const ang = rand() * Math.PI * 2;
        const rad = (tb.isGnarled ? 1.15 : 0.78) + rand() * 1.45;
        dummy.position.set(tb.x + Math.cos(ang) * rad, tb.y - 0.02, tb.z + Math.sin(ang) * rad);
        dummy.rotation.set((rand() - 0.5) * 0.15, rand() * Math.PI * 2, (rand() - 0.5) * 0.15);
        dummy.scale.setScalar(0.7 + rand() * 0.65);
        dummy.updateMatrix();
        fernMatrices.push(dummy.matrix.clone());
      }

      const numRocks = Math.round(3 * countScale);
      for (let i = 0; i < numRocks; i++) {
        const ang = rand() * Math.PI * 2;
        const rad = 0.75 + rand() * 1.35;
        dummy.position.set(tb.x + Math.cos(ang) * rad, tb.y + 0.03, tb.z + Math.sin(ang) * rad);
        dummy.rotation.set(rand() * 2, rand() * 3, rand() * 2);
        dummy.scale.set(0.65 + rand() * 0.95, 0.45 + rand() * 0.45, 0.65 + rand() * 0.95);
        dummy.updateMatrix();
        rockMatrices.push(dummy.matrix.clone());
      }

      const numTwigs = Math.round(4 * countScale);
      for (let i = 0; i < numTwigs; i++) {
        const ang = rand() * Math.PI * 2;
        const rad = 0.8 + rand() * 2.1;
        dummy.position.set(tb.x + Math.cos(ang) * rad, tb.y + 0.02, tb.z + Math.sin(ang) * rad);
        dummy.rotation.set((rand() - 0.5) * 0.18, rand() * Math.PI * 2, (rand() - 0.5) * 0.18);
        dummy.scale.set(0.7 + rand() * 0.7, 1, 0.7 + rand() * 0.7);
        dummy.updateMatrix();
        twigMatrices.push(dummy.matrix.clone());
      }

      const numTufts = Math.round(10 * countScale);
      for (let i = 0; i < numTufts; i++) {
        const ang = rand() * Math.PI * 2;
        const rad = 0.68 + rand() * 1.85;
        dummy.position.set(tb.x + Math.cos(ang) * rad, tb.y - 0.02, tb.z + Math.sin(ang) * rad);
        dummy.rotation.set((rand() - 0.5) * 0.25, rand() * Math.PI * 2, (rand() - 0.5) * 0.25);
        dummy.scale.setScalar(0.75 + rand() * 0.65);
        dummy.updateMatrix();
        tuftMatrices.push(dummy.matrix.clone());
      }
    }

    for (let z = -114; z <= 114; z += 4.0) {
      if (crosswalks.some((cw) => Math.abs(cw.z - z) < 4.5)) continue;
      for (const edgeX of [parkInnerX + 0.65, parkOuterX - 0.65]) {
        for (let b = 0; b < 4; b++) {
          dummy.position.set(
            edgeX + (rand() - 0.5) * 1.1,
            WORLD.curbHeight - 0.02,
            z + (rand() - 0.5) * 2.8
          );
          dummy.rotation.set((rand() - 0.5) * 0.22, rand() * Math.PI * 2, (rand() - 0.5) * 0.22);
          dummy.scale.setScalar(0.75 + rand() * 0.65);
          dummy.updateMatrix();
          tuftMatrices.push(dummy.matrix.clone());
        }
        if (rand() > 0.45) {
          dummy.position.set(
            edgeX + (rand() - 0.5) * 1.2,
            WORLD.curbHeight - 0.02,
            z + (rand() - 0.5) * 2.2
          );
          dummy.rotation.set(0, rand() * Math.PI * 2, 0);
          dummy.scale.setScalar(0.75 + rand() * 0.45);
          dummy.updateMatrix();
          fernMatrices.push(dummy.matrix.clone());
        }
      }
    }

    if (fernMatrices.length) {
      this._fernMesh = this._trackInstancedMesh(
        new THREE.InstancedMesh(fernGeo, fernMat, fernMatrices.length)
      );
      this._fernMesh.receiveShadow = true;
      for (let i = 0; i < fernMatrices.length; i++) this._fernMesh.setMatrixAt(i, fernMatrices[i]);
      this._fernMesh.instanceMatrix.needsUpdate = true;
    }
    if (rockMatrices.length) {
      this._rockMesh = this._trackInstancedMesh(
        new THREE.InstancedMesh(rockGeo, rockMat, rockMatrices.length)
      );
      this._rockMesh.castShadow = true;
      this._rockMesh.receiveShadow = true;
      for (let i = 0; i < rockMatrices.length; i++) this._rockMesh.setMatrixAt(i, rockMatrices[i]);
      this._rockMesh.instanceMatrix.needsUpdate = true;
    }
    if (twigMatrices.length) {
      this._twigMesh = this._trackInstancedMesh(
        new THREE.InstancedMesh(twigGeo, twigMat, twigMatrices.length)
      );
      this._twigMesh.receiveShadow = true;
      for (let i = 0; i < twigMatrices.length; i++) this._twigMesh.setMatrixAt(i, twigMatrices[i]);
      this._twigMesh.instanceMatrix.needsUpdate = true;
    }
    if (tuftMatrices.length) {
      const parkGrass = this._trackInstancedMesh(
        new THREE.InstancedMesh(tuftGeo, tuftMat, tuftMatrices.length)
      );
      parkGrass.receiveShadow = true;
      for (let i = 0; i < tuftMatrices.length; i++) parkGrass.setMatrixAt(i, tuftMatrices[i]);
      parkGrass.instanceMatrix.needsUpdate = true;
    }

    this._disposables.push(fernGeo, fernMat, rockGeo, rockMat, twigGeo, twigMat, tuftGeo, tuftMat);
  }

  spawnDuneGrass({ boardwalkOuterX, crosswalks = [] }) {
    const rand = mulberry32(31415);
    const bladeGeo = new THREE.PlaneGeometry(0.11, 0.78, 1, 4);
    bladeGeo.translate(0, 0.39, 0);
    const pos = bladeGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const t = pos.getY(i) / 0.78;
      pos.setX(i, pos.getX(i) * (1 - t * 0.82));
      pos.setZ(i, t * t * 0.18);
    }
    bladeGeo.computeVertexNormals();

    const grassMat = new THREE.MeshStandardMaterial({
      color: '#5a8345',
      roughness: 0.78,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });
    this.attachWindShader(grassMat, {
      mode: 'grass',
      swayAmp: 0.24,
      freq: 1.85,
      heightStart: 0.05,
      heightEnd: 0.78,
    });

    const matrices = [];
    const dummy = new THREE.Object3D();
    for (let z = -114; z <= 114; z += 4.5) {
      if (crosswalks.some((cw) => Math.abs(cw.z - z) < 4.8)) continue;
      const clusterCount = 1 + Math.floor(rand() * 2);
      for (let c = 0; c < clusterCount; c++) {
        const cx = boardwalkOuterX + 1.1 + rand() * 4.4;
        const cz = z + (rand() - 0.5) * 3.0;
        const groundY = 0.22 - ((cx - boardwalkOuterX) / 28) * 0.24;

        for (let b = 0; b < 7; b++) {
          dummy.position.set(cx + (rand() - 0.5) * 0.45, groundY - 0.04, cz + (rand() - 0.5) * 0.45);
          dummy.rotation.set((rand() - 0.5) * 0.22, rand() * Math.PI * 2, (rand() - 0.5) * 0.22);
          const sc = 0.7 + rand() * 0.65;
          dummy.scale.set(sc, sc, sc);
          dummy.updateMatrix();
          matrices.push(dummy.matrix.clone());
        }
      }
    }

    if (matrices.length) {
      this._grassMesh = this._trackInstancedMesh(
        new THREE.InstancedMesh(bladeGeo, grassMat, matrices.length)
      );
      this._grassMesh.receiveShadow = true;
      for (let i = 0; i < matrices.length; i++) {
        this._grassMesh.setMatrixAt(i, matrices[i]);
      }
      this._grassMesh.instanceMatrix.needsUpdate = true;
    }
    this._disposables.push(bladeGeo, grassMat);
  }

  _registerDynamicProp(
    mesh,
    body,
    {
      radius = 0.45,
      spawnPos = null,
      spawnQuat = null,
      trackObstacle = true,
      materialType = 'plastic',
    } = {}
  ) {
    this.group.add(mesh);
    this.physicsWorld.addBody(body);
    let obstacleRef = null;
    if (trackObstacle) {
      obstacleRef = { x: body.position.x, z: body.position.z, radius };
      this.propObstacles.push(obstacleRef);
    }
    this._dynamicProps.push({
      mesh,
      body,
      radius,
      materialType,
      obstacleRef,
      knockCooldown: 0,
      clatterCooldown: 0,
      spawnPos: spawnPos ? spawnPos.clone() : mesh.position.clone(),
      spawnQuat: spawnQuat ? spawnQuat.clone() : mesh.quaternion.clone(),
    });
  }

  /**
   * Builds all Café & Beach Umbrellas using Instanced Multi-Part Geometry.
   */
  _buildInstancedUmbrellas(umbrellaConfigs = []) {
    const count = umbrellaConfigs.length;
    if (count === 0) return;

    const baseGeo = buildUmbrellaBaseGeometry();
    const poleGeo = new THREE.CylinderGeometry(0.032, 0.034, 2.26, 10);
    poleGeo.translate(0, 1.13, 0);
    const hardwareGeo = buildUmbrellaHardwareGeometry();
    const canopyGeo = new THREE.ConeGeometry(1.02, 0.4, 8, 4, true);
    canopyGeo.translate(0, 2.04, 0);
    const valanceGeo = buildScallopedValanceGeometry();

    const stripeTex = createSunbrellaStripeTexture();

    const castIronMat = new THREE.MeshStandardMaterial({
      color: '#20242b',
      roughness: 0.62,
      metalness: 0.78,
    });
    const poleMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.36,
      metalness: 0.68,
    });
    const hardwareMat = new THREE.MeshStandardMaterial({
      color: '#cfd6df',
      roughness: 0.28,
      metalness: 0.88,
    });
    const canopyMat = new THREE.MeshPhysicalMaterial({
      color: '#ffffff',
      map: stripeTex,
      roughness: 0.74,
      sheen: 0.45,
      sheenColor: new THREE.Color('#fff9f0'),
      side: THREE.DoubleSide,
    });
    this.attachWindShader(canopyMat, {
      mode: 'umbrella',
      swayAmp: 0.08,
      freq: 2.35,
      heightStart: 0.16,
      heightEnd: 1.05,
    });

    const valanceMat = new THREE.MeshPhysicalMaterial({
      color: '#ffffff',
      map: stripeTex,
      roughness: 0.78,
      sheen: 0.5,
      sheenColor: new THREE.Color('#ffffff'),
      side: THREE.DoubleSide,
    });
    this.attachWindShader(valanceMat, {
      mode: 'cloth',
      swayAmp: 0.055,
      freq: 2.85,
      heightStart: 0.08,
      heightEnd: 0.95,
    });

    const baseMesh = this._trackInstancedMesh(new THREE.InstancedMesh(baseGeo, castIronMat, count));
    baseMesh.castShadow = true;
    baseMesh.receiveShadow = true;

    const poleMesh = this._trackInstancedMesh(new THREE.InstancedMesh(poleGeo, poleMat, count));
    poleMesh.castShadow = true;

    const hardwareMesh = this._trackInstancedMesh(
      new THREE.InstancedMesh(hardwareGeo, hardwareMat, count)
    );
    hardwareMesh.castShadow = true;

    const canopyMesh = this._trackInstancedMesh(new THREE.InstancedMesh(canopyGeo, canopyMat, count));
    canopyMesh.castShadow = true;
    canopyMesh.receiveShadow = true;

    const valanceMesh = this._trackInstancedMesh(
      new THREE.InstancedMesh(valanceGeo, valanceMat, count)
    );
    valanceMesh.castShadow = true;

    const col = new THREE.Color();
    const dummy = this._tmpDummy;

    for (let i = 0; i < count; i++) {
      const cfg = umbrellaConfigs[i];
      dummy.position.set(cfg.x, cfg.y, cfg.z);
      dummy.rotation.set(0, cfg.yaw || 0, 0);
      dummy.scale.set(cfg.scaleXZ, cfg.scaleY, cfg.scaleXZ);
      dummy.updateMatrix();

      baseMesh.setMatrixAt(i, dummy.matrix);
      poleMesh.setMatrixAt(i, dummy.matrix);
      hardwareMesh.setMatrixAt(i, dummy.matrix);
      canopyMesh.setMatrixAt(i, dummy.matrix);
      valanceMesh.setMatrixAt(i, dummy.matrix);

      col.set(cfg.poleColor || '#d4dbe3');
      poleMesh.setColorAt(i, col);

      col.set(cfg.fabricColor || '#ff528e');
      canopyMesh.setColorAt(i, col);
      valanceMesh.setColorAt(i, col);

      const spot = {
        x: cfg.x,
        y: cfg.y + 2.24 * cfg.scaleY,
        z: cfg.z,
        radius: 1.02 * cfg.scaleXZ,
      };
      this.umbrellaSpots.push(spot);

      this._umbrellaEntries.push({
        index: i,
        scaleXZ: cfg.scaleXZ,
        scaleY: cfg.scaleY,
        yaw: cfg.yaw || 0,
        linkedBody: cfg.linkedBody || null,
        bodyOffsetY: cfg.bodyOffsetY || 0,
        spot,
      });
    }

    for (const m of [baseMesh, poleMesh, hardwareMesh, canopyMesh, valanceMesh]) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }

    this._umbrellaInstanced = {
      baseMesh,
      poleMesh,
      hardwareMesh,
      canopyMesh,
      valanceMesh,
    };

    this._sharedPropGeos.push(baseGeo, poleGeo, hardwareGeo, canopyGeo, valanceGeo);
    this._sharedPropMats.push(
      stripeTex,
      castIronMat,
      poleMat,
      hardwareMat,
      canopyMat,
      valanceMat
    );
  }

  spawnOceanDriveDynamicProps({
    hotelZs = [],
    sidewalkY = 0.15,
    crosswalks = [],
    boardwalkOuterX = 35,
    waterlineX = 68,
  } = {}) {
    const propPhysMat = new CANNON.Material('streetProp');
    const ballPhysMat = new CANNON.Material('beachBall');

    const tableTopGeo = new THREE.CylinderGeometry(0.54, 0.54, 0.06, 12);
    const tablePedGeo = new THREE.CylinderGeometry(0.055, 0.23, 0.74, 8);
    const chairSeatGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.05, 10);
    const chairLegGeo = new THREE.CylinderGeometry(0.04, 0.17, 0.43, 8);
    const chairBackGeo = new THREE.BoxGeometry(0.38, 0.46, 0.05);

    const coneBaseGeo = new THREE.BoxGeometry(0.38, 0.045, 0.38);
    const coneBodyGeo = new THREE.ConeGeometry(0.16, 0.66, 10);
    const coneStripeGeo = new THREE.CylinderGeometry(0.088, 0.115, 0.14, 10);

    const binBodyGeo = new THREE.CylinderGeometry(0.28, 0.24, 0.88, 12);
    const binLidGeo = new THREE.CylinderGeometry(0.29, 0.29, 0.08, 12);
    const binRimGeo = new THREE.TorusGeometry(0.17, 0.03, 6, 12);

    const beachBallGeo = new THREE.SphereGeometry(0.36, 14, 12);
    const towelGeo = new THREE.PlaneGeometry(1.05, 1.9, 6, 10);
    towelGeo.rotateX(-Math.PI / 2);

    const whiteBistroMat = new THREE.MeshStandardMaterial({ color: '#f3ece4', roughness: 0.45 });
    const darkWroughtMat = new THREE.MeshStandardMaterial({
      color: '#222831',
      roughness: 0.4,
      metalness: 0.78,
    });

    const towelMat = new THREE.MeshPhysicalMaterial({
      color: '#ff8a5b',
      roughness: 0.86,
      sheen: 0.4,
      side: THREE.DoubleSide,
    });
    this.attachWindShader(towelMat, {
      mode: 'cloth',
      swayAmp: 0.045,
      freq: 2.2,
      heightStart: 0.2,
      heightEnd: 0.95,
    });

    const coneMat = new THREE.MeshStandardMaterial({ color: '#ff5a1f', roughness: 0.45 });
    const coneWhiteMat = new THREE.MeshStandardMaterial({ color: '#f4f6fa', roughness: 0.35 });
    const binMat = new THREE.MeshStandardMaterial({
      color: '#1b6d7c',
      roughness: 0.5,
      metalness: 0.35,
    });
    const binTopMat = new THREE.MeshStandardMaterial({
      color: '#1e242c',
      roughness: 0.45,
      metalness: 0.7,
    });

    const ballCanvas = document.createElement('canvas');
    ballCanvas.width = 128;
    ballCanvas.height = 64;
    const bCtx = ballCanvas.getContext('2d');
    const stripeCols = ['#ff3b6b', '#ffffff', '#ffd034', '#ffffff', '#22b8ff', '#ffffff'];
    const sw = 128 / 6;
    for (let i = 0; i < 6; i++) {
      bCtx.fillStyle = stripeCols[i];
      bCtx.fillRect(i * sw, 0, sw + 1, 64);
    }
    const ballTex = new THREE.CanvasTexture(ballCanvas);
    ballTex.colorSpace = THREE.SRGBColorSpace;
    const ballMat = new THREE.MeshPhysicalMaterial({
      map: ballTex,
      roughness: 0.22,
      clearcoat: 0.85,
      clearcoatRoughness: 0.1,
    });

    this._sharedPropGeos.push(
      tableTopGeo,
      tablePedGeo,
      chairSeatGeo,
      chairLegGeo,
      chairBackGeo,
      coneBaseGeo,
      coneBodyGeo,
      coneStripeGeo,
      binBodyGeo,
      binLidGeo,
      binRimGeo,
      beachBallGeo,
      towelGeo
    );
    this._sharedPropMats.push(
      whiteBistroMat,
      darkWroughtMat,
      towelMat,
      coneMat,
      coneWhiteMat,
      binMat,
      binTopMat,
      ballMat,
      ballTex
    );

    const umbrellaConfigs = [];
    const cafeColors = ['#e05272', '#3498b5', '#d98a3c', '#2fa388'];

    for (let hIdx = 0; hIdx < hotelZs.length; hIdx++) {
      const hz = hotelZs[hIdx];
      this.awningBoxes.push({
        minX: -16.8,
        maxX: -12.6,
        minY: sidewalkY + 2.4,
        maxY: sidewalkY + 3.45,
        minZ: hz - 6.8,
        maxZ: hz + 6.8,
        kind: 'awning',
      });

      const offsets = [-5.4, 5.4];
      for (let oIdx = 0; oIdx < offsets.length; oIdx++) {
        const offset = offsets[oIdx];
        const tx = -14.8;
        const tz = hz + offset;

        const tGroup = new THREE.Group();
        tGroup.position.set(tx, sidewalkY + 0.42, tz);

        const top = new THREE.Mesh(tableTopGeo, whiteBistroMat);
        top.position.y = 0.33;
        top.castShadow = true;
        const ped = new THREE.Mesh(tablePedGeo, darkWroughtMat);
        ped.position.y = -0.05;
        ped.castShadow = true;
        tGroup.add(top, ped);

        const tBody = new CANNON.Body({
          mass: 16,
          material: propPhysMat,
          linearDamping: 0.34,
          angularDamping: 0.4,
          allowSleep: true,
          sleepSpeedLimit: 0.25,
          sleepTimeLimit: 0.5,
        });
        tBody.addShape(new CANNON.Cylinder(0.52, 0.26, 0.84, 8));
        tBody.position.set(tx, sidewalkY + 0.42, tz);
        tBody.sleep();
        this._registerDynamicProp(tGroup, tBody, { radius: 0.82, materialType: 'metal' });

        umbrellaConfigs.push({
          x: tx,
          y: sidewalkY,
          z: tz,
          yaw: (hIdx * 2 + oIdx) * 0.42,
          scaleXZ: 1.28,
          scaleY: 1.06,
          poleColor: '#d4dbe3',
          fabricColor: cafeColors[(hIdx + oIdx) % cafeColors.length],
          linkedBody: tBody,
          bodyOffsetY: -0.42,
        });

        for (const czOff of [-0.82, 0.82]) {
          const dir = Math.sign(czOff);
          const cGroup = new THREE.Group();
          cGroup.position.set(tx, sidewalkY + 0.28, tz + czOff);

          const seat = new THREE.Mesh(chairSeatGeo, whiteBistroMat);
          seat.position.y = 0.16;
          seat.castShadow = true;
          const leg = new THREE.Mesh(chairLegGeo, darkWroughtMat);
          leg.position.y = -0.065;
          leg.castShadow = true;
          const back = new THREE.Mesh(chairBackGeo, darkWroughtMat);
          back.position.set(0, 0.42, dir * 0.18);
          back.castShadow = true;
          cGroup.add(seat, leg, back);

          const cBody = new CANNON.Body({
            mass: 6.2,
            material: propPhysMat,
            linearDamping: 0.3,
            angularDamping: 0.36,
            allowSleep: true,
            sleepSpeedLimit: 0.25,
            sleepTimeLimit: 0.5,
          });
          cBody.addShape(new CANNON.Box(new CANNON.Vec3(0.22, 0.28, 0.22)));
          cBody.position.set(tx, sidewalkY + 0.28, tz + czOff);
          cBody.sleep();
          this._registerDynamicProp(cGroup, cBody, { radius: 0.44, materialType: 'metal' });
        }
      }
    }

    const coneCoords = [];
    for (const cw of crosswalks) {
      coneCoords.push({ x: -9.85, z: cw.z - 5.2, y: sidewalkY });
      coneCoords.push({ x: 9.85, z: cw.z + 5.2, y: sidewalkY });
    }
    coneCoords.push(
      { x: -11.4, z: -135, y: 0.0 },
      { x: 11.4, z: -135, y: 0.0 },
      { x: -102, z: -90, y: 0.0 },
      { x: -122, z: -90, y: 0.0 },
      { x: 64, z: 656, y: 0.0 },
      { x: 92, z: 656, y: 0.0 }
    );

    for (const cc of coneCoords) {
      const cone = new THREE.Group();
      cone.position.set(cc.x, cc.y + 0.35, cc.z);

      const base = new THREE.Mesh(coneBaseGeo, coneMat);
      base.position.y = -0.325;
      base.castShadow = true;
      const bodyMesh = new THREE.Mesh(coneBodyGeo, coneMat);
      bodyMesh.position.y = 0.02;
      bodyMesh.castShadow = true;
      const stripe = new THREE.Mesh(coneStripeGeo, coneWhiteMat);
      stripe.position.y = 0.05;
      cone.add(base, bodyMesh, stripe);

      const body = new CANNON.Body({
        mass: 3.4,
        material: propPhysMat,
        linearDamping: 0.25,
        angularDamping: 0.3,
        allowSleep: true,
        sleepSpeedLimit: 0.25,
        sleepTimeLimit: 0.5,
      });
      body.addShape(new CANNON.Cylinder(0.11, 0.2, 0.7, 8));
      body.position.set(cc.x, cc.y + 0.35, cc.z);
      body.sleep();
      this._registerDynamicProp(cone, body, { radius: 0.32, materialType: 'plastic' });
    }

    for (let z = -88; z <= 88; z += 44) {
      if (crosswalks.some((cw) => Math.abs(cw.z - z) < 7.0)) continue;
      for (const bx of [-10.55, 10.55]) {
        const bin = new THREE.Group();
        bin.position.set(bx, sidewalkY + 0.46, z);

        const drum = new THREE.Mesh(binBodyGeo, binMat);
        drum.castShadow = true;
        const lid = new THREE.Mesh(binLidGeo, binTopMat);
        lid.position.y = 0.46;
        lid.castShadow = true;
        const rim = new THREE.Mesh(binRimGeo, binTopMat);
        rim.rotation.x = Math.PI / 2;
        rim.position.y = 0.5;
        bin.add(drum, lid, rim);

        const body = new CANNON.Body({
          mass: 20,
          material: propPhysMat,
          linearDamping: 0.36,
          angularDamping: 0.42,
          allowSleep: true,
          sleepSpeedLimit: 0.25,
          sleepTimeLimit: 0.5,
        });
        body.addShape(new CANNON.Cylinder(0.29, 0.25, 0.92, 10));
        body.position.set(bx, sidewalkY + 0.46, z);
        body.sleep();
        this._registerDynamicProp(bin, body, { radius: 0.42, materialType: 'metal' });
      }
    }

    const shorelineX = waterlineX - 3.0;
    const span = Math.max(12, shorelineX - boardwalkOuterX);
    const beachUmbrellaCoords = [
      { x: boardwalkOuterX + 9, z: -74 },
      { x: boardwalkOuterX + 12, z: -42 },
      { x: boardwalkOuterX + 10, z: 10 },
      { x: boardwalkOuterX + 12, z: 46 },
      { x: boardwalkOuterX + 11, z: 82 },
    ];
    const beachColors = ['#2cb6cf', '#e88b3a', '#d94c7a'];

    beachUmbrellaCoords.forEach((us, idx) => {
      const t = Math.max(0, (us.x - boardwalkOuterX) / span);
      const sandY = Math.max(-0.2, 0.22 - t * 0.44);
      this.propObstacles.push({ x: us.x, z: us.z, radius: 0.65 });

      umbrellaConfigs.push({
        x: us.x,
        y: sandY,
        z: us.z,
        yaw: idx * 0.65,
        scaleXZ: 1.54,
        scaleY: 1.04,
        poleColor: '#c49664',
        fabricColor: beachColors[idx % beachColors.length],
        linkedBody: null,
        bodyOffsetY: 0,
      });

      const towel = new THREE.Mesh(towelGeo, towelMat);
      towel.position.set(us.x + 1.25, sandY + 0.035, us.z);
      towel.rotation.y = (idx % 2 === 0 ? 1 : -1) * 0.14;
      towel.receiveShadow = true;
      this.group.add(towel);
    });

    this._buildInstancedUmbrellas(umbrellaConfigs);

    const beachBalls = [
      { x: boardwalkOuterX + 12, z: -48 },
      { x: boardwalkOuterX + 16, z: -12 },
      { x: boardwalkOuterX + 11, z: 22 },
      { x: boardwalkOuterX + 15, z: 58 },
      { x: boardwalkOuterX + 14, z: 92 },
    ];
    for (const bb of beachBalls) {
      const t = Math.max(0, (bb.x - boardwalkOuterX) / span);
      const sandY = Math.max(-0.2, 0.22 - t * 0.44);

      const ball = new THREE.Mesh(beachBallGeo, ballMat);
      ball.position.set(bb.x, sandY + 0.36, bb.z);
      ball.castShadow = true;

      const body = new CANNON.Body({
        mass: 1.1,
        material: ballPhysMat,
        linearDamping: 0.16,
        angularDamping: 0.18,
        allowSleep: true,
        sleepSpeedLimit: 0.2,
        sleepTimeLimit: 0.6,
      });
      body.addShape(new CANNON.Sphere(0.36));
      body.position.set(bb.x, sandY + 0.36, bb.z);
      body.sleep();
      this._registerDynamicProp(ball, body, {
        radius: 0.42,
        trackObstacle: false,
        materialType: 'ball',
      });
    }
  }

  _initDustBurstPool(count) {
    const geo = new THREE.DodecahedronGeometry(0.075, 0);
    const mat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
    });
    this._dustMesh = this._trackInstancedMesh(new THREE.InstancedMesh(geo, mat, count));
    this._dustMesh.frustumCulled = false;
    this._disposables.push(geo, mat);

    const initCol = new THREE.Color('#c6c9d2');
    for (let i = 0; i < count; i++) {
      this._dustPool.push({
        active: false,
        life: 0,
        maxLife: 0.5,
        pos: new THREE.Vector3(0, -100, 0),
        vel: new THREE.Vector3(),
        scale: 1,
      });
      this._tmpDummy.position.set(0, -100, 0);
      this._tmpDummy.rotation.set(0, 0, 0);
      this._tmpDummy.scale.setScalar(0.001);
      this._tmpDummy.updateMatrix();
      this._dustMesh.setMatrixAt(i, this._tmpDummy.matrix);
      this._dustMesh.setColorAt(i, initCol);
    }
    this._dustMesh.instanceMatrix.needsUpdate = true;
    if (this._dustMesh.instanceColor) this._dustMesh.instanceColor.needsUpdate = true;
  }

  _initSprintChipPool(count) {
    // Ballistic gravel chips, golden sand grains & mud/grass flecks flung backward during sprints
    const geo = new THREE.TetrahedronGeometry(0.038, 0);
    const mat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.88,
      metalness: 0.04,
    });
    this._sprintChipMesh = this._trackInstancedMesh(new THREE.InstancedMesh(geo, mat, count));
    this._sprintChipMesh.frustumCulled = false;
    this._disposables.push(geo, mat);

    const initCol = new THREE.Color('#80848e');
    for (let i = 0; i < count; i++) {
      this._sprintChipPool.push({
        active: false,
        life: 0,
        maxLife: 0.45,
        pos: new THREE.Vector3(0, -100, 0),
        vel: new THREE.Vector3(),
        rot: new THREE.Vector3(),
        spin: new THREE.Vector3(),
        scale: 1,
      });
      this._tmpDummy.position.set(0, -100, 0);
      this._tmpDummy.rotation.set(0, 0, 0);
      this._tmpDummy.scale.setScalar(0.001);
      this._tmpDummy.updateMatrix();
      this._sprintChipMesh.setMatrixAt(i, this._tmpDummy.matrix);
      this._sprintChipMesh.setColorAt(i, initCol);
    }
    this._sprintChipMesh.instanceMatrix.needsUpdate = true;
    if (this._sprintChipMesh.instanceColor) this._sprintChipMesh.instanceColor.needsUpdate = true;
  }

  _spawnSprintChip(x, y, z, moveDirX, moveDirZ, surface = 'asphalt', speedMult = 1.0) {
    if (!this._sprintChipMesh) return;
    const idx = this._sprintChipCursor;
    this._sprintChipCursor = (this._sprintChipCursor + 1) % this._sprintChipPool.length;
    const c = this._sprintChipPool[idx];

    const spread = (Math.random() - 0.5) * 1.45;
    const perpX = -moveDirZ;
    const perpZ = moveDirX;
    const backSpeed = (2.8 + Math.random() * 2.6) * speedMult;

    c.active = true;
    c.life = 0;
    c.maxLife = 0.34 + Math.random() * 0.24;
    c.pos.set(x + (Math.random() - 0.5) * 0.24, y + 0.06, z + (Math.random() - 0.5) * 0.24);
    c.vel.set(
      -moveDirX * backSpeed + perpX * spread,
      1.9 + Math.random() * 2.1,
      -moveDirZ * backSpeed + perpZ * spread
    );
    c.rot.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
    c.spin.set((Math.random() - 0.5) * 16, (Math.random() - 0.5) * 16, (Math.random() - 0.5) * 16);
    c.scale = 0.72 + Math.random() * 0.7;

    if (surface === 'sand') {
      this._tmpColor.set(Math.random() > 0.35 ? '#e4c79a' : '#d2b282');
    } else if (surface === 'grass') {
      this._tmpColor.set(Math.random() > 0.45 ? '#4c7534' : '#5f4732');
    } else if (surface === 'gravel') {
      this._tmpColor.set(Math.random() > 0.4 ? '#b86842' : '#85533e');
    } else {
      this._tmpColor.set(Math.random() > 0.4 ? '#6e727c' : '#4a4e57');
    }
    this._sprintChipMesh.setColorAt(idx, this._tmpColor);
    if (this._sprintChipMesh.instanceColor) this._sprintChipMesh.instanceColor.needsUpdate = true;
  }

  _spawnDustPuff(x, y, z, moveDirX, moveDirZ, surface = 'asphalt', scaleMult = 1.0) {
    const idx = this._dustCursor;
    this._dustCursor = (this._dustCursor + 1) % this._dustPool.length;
    const p = this._dustPool[idx];
    p.active = true;
    p.life = 0;
    p.maxLife = surface === 'gravel' || surface === 'sand' ? 0.54 : 0.42;
    p.pos.set(x + (Math.random() - 0.5) * 0.28, y + 0.08, z + (Math.random() - 0.5) * 0.28);
    p.vel.set(
      -moveDirX * (1.25 + Math.random() * 1.45) + (Math.random() - 0.5) * 0.75,
      0.8 + Math.random() * 0.9,
      -moveDirZ * (1.25 + Math.random() * 1.45) + (Math.random() - 0.5) * 0.75
    );
    p.scale =
      (surface === 'gravel' ? 1.15 : surface === 'sand' ? 1.12 : surface === 'grass' ? 0.86 : 0.8) *
      scaleMult;

    if (this._dustMesh) {
      if (surface === 'gravel') this._tmpColor.set('#d97848');
      else if (surface === 'sand') this._tmpColor.set('#ead0a4');
      else if (surface === 'wood') this._tmpColor.set('#b89a72');
      else if (surface === 'grass') this._tmpColor.set('#849464');
      else if (surface === 'marble') this._tmpColor.set('#dde2eb');
      else this._tmpColor.set('#b4b8c2');
      this._dustMesh.setColorAt(idx, this._tmpColor);
      if (this._dustMesh.instanceColor) this._dustMesh.instanceColor.needsUpdate = true;
    }
  }

  _initWaterRipplePool(count) {
    const geo = new THREE.RingGeometry(0.28, 0.36, 24);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: '#e8fbff',
      transparent: true,
      opacity: 0.52,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this._rippleMesh = this._trackInstancedMesh(new THREE.InstancedMesh(geo, mat, count));
    this._rippleMesh.frustumCulled = false;
    this._disposables.push(geo, mat);

    for (let i = 0; i < count; i++) {
      this._ripplePool.push({
        active: false,
        life: 0,
        maxLife: 1.2,
        x: 0,
        y: -0.17,
        z: 0,
        maxScale: 4.5,
      });
      this._tmpDummy.position.set(0, -50, 0);
      this._tmpDummy.scale.set(0, 0, 0);
      this._tmpDummy.updateMatrix();
      this._rippleMesh.setMatrixAt(i, this._tmpDummy.matrix);
    }
    this._rippleMesh.instanceMatrix.needsUpdate = true;
  }

  spawnWaterRipple(x, z, maxScale = 4.5, waterY = -0.17) {
    const r = this._ripplePool[this._rippleCursor];
    this._rippleCursor = (this._rippleCursor + 1) % this._ripplePool.length;
    r.active = true;
    r.life = 0;
    r.maxLife = 1.1;
    r.x = x;
    r.y = waterY;
    r.z = z;
    r.maxScale = maxScale;
  }

  _initDropletSplashPool(count) {
    const geo = new THREE.IcosahedronGeometry(0.068, 0);
    const mat = new THREE.MeshBasicMaterial({
      color: '#e8faff',
      transparent: true,
      opacity: 0.88,
    });
    this._dropletMesh = this._trackInstancedMesh(new THREE.InstancedMesh(geo, mat, count));
    this._dropletMesh.frustumCulled = false;
    this._disposables.push(geo, mat);

    for (let i = 0; i < count; i++) {
      this._dropletPool.push({
        active: false,
        life: 0,
        maxLife: 0.72,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        scale: 1,
      });
      this._tmpDummy.position.set(0, -50, 0);
      this._tmpDummy.scale.set(0, 0, 0);
      this._tmpDummy.updateMatrix();
      this._dropletMesh.setMatrixAt(i, this._tmpDummy.matrix);
    }
    this._dropletMesh.instanceMatrix.needsUpdate = true;
  }

  spawnSplashDroplets(x, y, z, count = 22, power = 1.0) {
    for (let i = 0; i < count; i++) {
      const d = this._dropletPool[this._dropletCursor];
      this._dropletCursor = (this._dropletCursor + 1) % this._dropletPool.length;
      const ang = Math.random() * Math.PI * 2;
      const radial = (1.1 + Math.random() * 2.4) * power;
      d.active = true;
      d.life = 0;
      d.maxLife = 0.5 + Math.random() * 0.35;
      d.pos.set(x + Math.cos(ang) * 0.25, y + 0.08, z + Math.sin(ang) * 0.25);
      d.vel.set(
        Math.cos(ang) * radial,
        (3.4 + Math.random() * 3.6) * power,
        Math.sin(ang) * radial
      );
      d.scale = 0.65 + Math.random() * 0.75;
    }
  }

  _spawnRoosterTailDroplets(x, y, z, moveDirX, moveDirZ, count = 9, power = 1.0) {
    const perpX = -moveDirZ;
    const perpZ = moveDirX;
    for (let i = 0; i < count; i++) {
      const d = this._dropletPool[this._dropletCursor];
      this._dropletCursor = (this._dropletCursor + 1) % this._dropletPool.length;
      const back = (2.6 + Math.random() * 2.9) * power;
      const side = (Math.random() - 0.5) * 1.65 * power;
      d.active = true;
      d.life = 0;
      d.maxLife = 0.42 + Math.random() * 0.26;
      d.pos.set(x + (Math.random() - 0.5) * 0.25, y + 0.1, z + (Math.random() - 0.5) * 0.25);
      d.vel.set(
        -moveDirX * back + perpX * side,
        (2.8 + Math.random() * 2.9) * power,
        -moveDirZ * back + perpZ * side
      );
      d.scale = 0.58 + Math.random() * 0.72;
    }
  }

  _detectSurface(pos, wetness = 0) {
    const wt = typeof window !== 'undefined' ? window.__weatherTime : null;
    if (wt?.isPointIndoor?.(pos)) {
      return 'marble';
    }
    for (let i = 0; i < this._interiorZones.length; i++) {
      const z = this._interiorZones[i];
      const b = z?.bounds || z;
      if (
        b &&
        Number.isFinite(b.minX) &&
        pos.x >= b.minX &&
        pos.x <= b.maxX &&
        pos.z >= b.minZ &&
        pos.z <= b.maxZ
      ) {
        return 'marble';
      }
    }

    if (pos.x >= (WORLD.hotelFrontX || -38) - 2.0 && pos.x <= -14.2 && Math.abs(pos.z) < 120) {
      return 'marble';
    }

    const bwInner = WORLD.boardwalkInnerX ?? 31;
    const bwOuter = WORLD.boardwalkOuterX ?? 35;
    if (pos.x >= bwInner && pos.x <= bwOuter + 0.6 && Math.abs(pos.z) < 135) {
      return 'wood';
    }
    if (pos.x > 52 && pos.x < 148 && pos.z < -150 && pos.z > -265) {
      return 'wood';
    }

    if (pos.z > -130 && pos.z < 280 && pos.x > bwOuter + 0.6) {
      return 'sand';
    }

    if (pos.z > 310) {
      return 'gravel';
    }
    if (pos.x < -330 && pos.z < -290) {
      return pos.y > 4.0 ? 'gravel' : 'grass';
    }

    if (pos.x >= 20 && pos.x <= bwInner && Math.abs(pos.z) < 125) {
      return 'grass';
    }
    if (pos.x < -330 && pos.z >= -290 && pos.z <= 310) {
      return 'grass';
    }

    return wetness > 0.25 ? 'wet_asphalt' : 'asphalt';
  }

  _updateDriftingLeaves(dt, elapsed, focusPos) {
    if (!this._leafMesh) return;
    const wx = this.windUniforms.uWindDir.value.x * this.windUniforms.uWindStrength.value;
    const wz = this.windUniforms.uWindDir.value.y * this.windUniforms.uWindStrength.value;
    const anchorX = focusPos ? focusPos.x : 0;
    const anchorZ = focusPos ? focusPos.z : 0;
    const anchorY = focusPos ? focusPos.y : 0;

    for (let i = 0; i < this._leaves.length; i++) {
      const l = this._leaves[i];
      const sway = Math.sin(elapsed * 2.2 + l.phase) * 0.65;
      l.x += (wx * 1.9 * l.driftScale + sway * 0.45) * dt;
      l.z += (wz * 1.9 * l.driftScale + Math.cos(elapsed * 1.7 + l.phase) * 0.4) * dt;
      l.y -= l.fallSpeed * dt;

      l.rotX += l.spinX * dt;
      l.rotY += l.spinY * dt;
      l.rotZ += l.spinZ * dt;

      if (l.y < anchorY + 0.1 || Math.abs(l.x - anchorX) > 48 || Math.abs(l.z - anchorZ) > 58) {
        l.x = anchorX + (Math.random() - 0.65) * 65;
        l.z = anchorZ + (Math.random() - 0.6) * 76;
        l.y = anchorY + 8.5 + Math.random() * 5.0;
      }

      this._tmpDummy.position.set(l.x, l.y, l.z);
      this._tmpDummy.rotation.set(l.rotX, l.rotY, l.rotZ);
      this._tmpDummy.scale.setScalar(l.scale);
      this._tmpDummy.updateMatrix();
      this._leafMesh.setMatrixAt(i, this._tmpDummy.matrix);
    }
    this._leafMesh.instanceMatrix.needsUpdate = true;
  }

  _applyPropKnock(p, hitX, hitZ, hitY, pushVelX, pushVelZ, hitRadius, isVehicle) {
    if (p.knockCooldown > 0) return;

    const dx = p.body.position.x - hitX;
    const dz = p.body.position.z - hitZ;
    const dy = Math.abs(p.body.position.y - (hitY + 0.55));
    const hitR = p.radius + hitRadius;

    if (dy < 1.45 && dx * dx + dz * dz < hitR * hitR) {
      const d = Math.max(0.08, Math.hypot(dx, dz));
      const nx = dx / d;
      const nz = dz / d;

      const rawSpeed = Math.hypot(pushVelX, pushVelZ);
      if (!isVehicle && rawSpeed < 0.4) return;

      const massFactor = THREE.MathUtils.clamp(9.0 / Math.max(1.0, p.body.mass), 0.28, 1.95);
      const basePush = isVehicle
        ? THREE.MathUtils.clamp(rawSpeed * 0.85, 3.5, 13.5)
        : THREE.MathUtils.clamp(rawSpeed * 0.72, 1.6, 5.8);

      const impulseSpeed = basePush * massFactor;
      const lift = Math.min(2.6, (isVehicle ? 1.45 : 0.62) * massFactor);

      p.body.wakeUp();
      p.body.velocity.x = THREE.MathUtils.clamp(p.body.velocity.x + nx * impulseSpeed, -16, 16);
      p.body.velocity.y = THREE.MathUtils.clamp(p.body.velocity.y + lift, -10, 7.5);
      p.body.velocity.z = THREE.MathUtils.clamp(p.body.velocity.z + nz * impulseSpeed, -16, 16);

      const spinScale = massFactor * (isVehicle ? 4.2 : 2.1);
      p.body.angularVelocity.set(
        (Math.random() - 0.5) * spinScale,
        (Math.random() - 0.5) * spinScale,
        (Math.random() - 0.5) * spinScale
      );

      p.knockCooldown = isVehicle ? 0.18 : 0.28;

      if (p.clatterCooldown <= 0) {
        p.clatterCooldown = 0.26;
        this._getAudio()?.playPropClatter?.(p.body.position, impulseSpeed, p.materialType);
      }
    }
  }

  _updateDynamicProps(dt, playerPos, playerVel, carPos, carVel) {
    for (let i = 0; i < this._dynamicProps.length; i++) {
      const p = this._dynamicProps[i];
      if (p.knockCooldown > 0) p.knockCooldown = Math.max(0, p.knockCooldown - dt);
      if (p.clatterCooldown > 0) p.clatterCooldown = Math.max(0, p.clatterCooldown - dt);

      if (playerPos && playerVel) {
        this._applyPropKnock(
          p,
          playerPos.x,
          playerPos.z,
          playerPos.y,
          playerVel.x,
          playerVel.z,
          0.46,
          false
        );
      }

      if (carPos && carVel && Math.hypot(carVel.x, carVel.z) > 1.0) {
        this._applyPropKnock(p, carPos.x, carPos.z, carPos.y, carVel.x, carVel.z, 1.35, true);
      }

      if (p.body.position.y < -4.0) {
        p.body.position.set(p.spawnPos.x, p.spawnPos.y, p.spawnPos.z);
        p.body.velocity.set(0, 0, 0);
        p.body.angularVelocity.set(0, 0, 0);
        p.body.quaternion.set(p.spawnQuat.x, p.spawnQuat.y, p.spawnQuat.z, p.spawnQuat.w);
        p.body.sleep();
      }

      if (p.body.sleepState !== CANNON.Body.SLEEPING) {
        p.mesh.position.set(p.body.position.x, p.body.position.y, p.body.position.z);
        p.mesh.quaternion.set(
          p.body.quaternion.x,
          p.body.quaternion.y,
          p.body.quaternion.z,
          p.body.quaternion.w
        );
        if (p.obstacleRef) {
          p.obstacleRef.x = p.body.position.x;
          p.obstacleRef.z = p.body.position.z;
        }
      }
    }

    if (this._umbrellaInstanced && this._umbrellaEntries.length > 0) {
      let dirty = false;
      const inst = this._umbrellaInstanced;
      for (let i = 0; i < this._umbrellaEntries.length; i++) {
        const entry = this._umbrellaEntries[i];
        const b = entry.linkedBody;
        if (!b || b.sleepState === CANNON.Body.SLEEPING) continue;

        dirty = true;
        this._tmpDummy.position.set(
          b.position.x,
          b.position.y + entry.bodyOffsetY,
          b.position.z
        );
        this._tmpDummy.quaternion.set(
          b.quaternion.x,
          b.quaternion.y,
          b.quaternion.z,
          b.quaternion.w
        );
        this._tmpDummy.rotateY(entry.yaw);
        this._tmpDummy.scale.set(entry.scaleXZ, entry.scaleY, entry.scaleXZ);
        this._tmpDummy.updateMatrix();

        inst.baseMesh.setMatrixAt(entry.index, this._tmpDummy.matrix);
        inst.poleMesh.setMatrixAt(entry.index, this._tmpDummy.matrix);
        inst.hardwareMesh.setMatrixAt(entry.index, this._tmpDummy.matrix);
        inst.canopyMesh.setMatrixAt(entry.index, this._tmpDummy.matrix);
        inst.valanceMesh.setMatrixAt(entry.index, this._tmpDummy.matrix);

        entry.spot.x = b.position.x;
        entry.spot.y = b.position.y + entry.bodyOffsetY + 2.24 * entry.scaleY;
        entry.spot.z = b.position.z;
      }
      if (dirty) {
        inst.baseMesh.instanceMatrix.needsUpdate = true;
        inst.poleMesh.instanceMatrix.needsUpdate = true;
        inst.hardwareMesh.instanceMatrix.needsUpdate = true;
        inst.canopyMesh.instanceMatrix.needsUpdate = true;
        inst.valanceMesh.instanceMatrix.needsUpdate = true;
      }
    }
  }

  _updatePools(dt) {
    let dustDirty = false;
    for (let i = 0; i < this._dustPool.length; i++) {
      const p = this._dustPool[i];
      if (!p.active) continue;
      dustDirty = true;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        this._tmpDummy.position.set(0, -100, 0);
        this._tmpDummy.scale.setScalar(0.001);
      } else {
        const t = p.life / p.maxLife;
        p.pos.addScaledVector(p.vel, dt);
        p.vel.multiplyScalar(0.95);
        const s = p.scale * (0.4 + t * 1.4) * (1 - t);
        this._tmpDummy.position.copy(p.pos);
        this._tmpDummy.rotation.set(t * 2.5, t * 1.8, 0);
        this._tmpDummy.scale.setScalar(Math.max(0.001, s));
      }
      this._tmpDummy.updateMatrix();
      this._dustMesh.setMatrixAt(i, this._tmpDummy.matrix);
    }
    if (dustDirty) this._dustMesh.instanceMatrix.needsUpdate = true;

    let chipDirty = false;
    if (this._sprintChipMesh) {
      for (let i = 0; i < this._sprintChipPool.length; i++) {
        const c = this._sprintChipPool[i];
        if (!c.active) continue;
        chipDirty = true;
        c.life += dt;
        if (c.life >= c.maxLife) {
          c.active = false;
          this._tmpDummy.position.set(0, -100, 0);
          this._tmpDummy.scale.setScalar(0.001);
        } else {
          const t = c.life / c.maxLife;
          c.vel.y -= 13.8 * dt;
          c.pos.addScaledVector(c.vel, dt);
          c.rot.addScaledVector(c.spin, dt);
          const s = c.scale * (1 - t * 0.55);
          this._tmpDummy.position.copy(c.pos);
          this._tmpDummy.rotation.set(c.rot.x, c.rot.y, c.rot.z);
          this._tmpDummy.scale.setScalar(Math.max(0.001, s));
        }
        this._tmpDummy.updateMatrix();
        this._sprintChipMesh.setMatrixAt(i, this._tmpDummy.matrix);
      }
      if (chipDirty) this._sprintChipMesh.instanceMatrix.needsUpdate = true;
    }

    let rippleDirty = false;
    for (let i = 0; i < this._ripplePool.length; i++) {
      const r = this._ripplePool[i];
      if (!r.active) continue;
      rippleDirty = true;
      r.life += dt;
      if (r.life >= r.maxLife) {
        r.active = false;
        this._tmpDummy.position.set(0, -50, 0);
        this._tmpDummy.scale.set(0, 0, 0);
      } else {
        const t = r.life / r.maxLife;
        const sc = 0.65 + t * r.maxScale;
        const ringThick = Math.max(0.01, 1 - t);
        this._tmpDummy.position.set(r.x, r.y, r.z);
        this._tmpDummy.rotation.set(0, 0, 0);
        this._tmpDummy.scale.set(sc, ringThick, sc);
      }
      this._tmpDummy.updateMatrix();
      this._rippleMesh.setMatrixAt(i, this._tmpDummy.matrix);
    }
    if (rippleDirty) this._rippleMesh.instanceMatrix.needsUpdate = true;

    let dropDirty = false;
    for (let i = 0; i < this._dropletPool.length; i++) {
      const d = this._dropletPool[i];
      if (!d.active) continue;
      dropDirty = true;
      d.life += dt;
      if (d.life >= d.maxLife || d.pos.y < -1.5) {
        d.active = false;
        this._tmpDummy.position.set(0, -50, 0);
        this._tmpDummy.scale.set(0, 0, 0);
      } else {
        d.vel.y -= 14.8 * dt;
        d.pos.addScaledVector(d.vel, dt);
        const s = d.scale * (1 - (d.life / d.maxLife) * 0.65);
        this._tmpDummy.position.copy(d.pos);
        this._tmpDummy.rotation.set(0, 0, 0);
        this._tmpDummy.scale.setScalar(Math.max(0.001, s));
      }
      this._tmpDummy.updateMatrix();
      this._dropletMesh.setMatrixAt(i, this._tmpDummy.matrix);
    }
    if (dropDirty) this._dropletMesh.instanceMatrix.needsUpdate = true;
  }

  update(dt, elapsed, context = {}) {
    const safeDt = Math.min(Math.max(dt || 0.016, 0.001), 0.05);
    this.windUniforms.uWindTime.value = elapsed;
    this.windUniforms.uWindStrength.value = 1.0 + Math.sin(elapsed * 0.42) * 0.24;

    if (this._waterSplashDebounce > 0) {
      this._waterSplashDebounce = Math.max(0, this._waterSplashDebounce - safeDt);
    }

    const playerPos = context?.playerPos || null;
    const carPos = context?.carPos || null;
    const focusPos = playerPos || carPos || null;

    let playerVel = context?.playerVel || null;
    if (!playerVel && playerPos && this._hasPrevPlayer) {
      this._tmpVec.copy(playerPos).sub(this._prevPlayerPos).divideScalar(safeDt);
      playerVel = this._tmpVec;
    }
    if (playerPos) {
      this._prevPlayerPos.copy(playerPos);
      this._hasPrevPlayer = true;
    }

    let carVel = null;
    if (carPos && this._hasPrevCar) {
      this._tmpCarVel.copy(carPos).sub(this._prevCarPos).divideScalar(safeDt);
      carVel = this._tmpCarVel;
    }
    if (carPos) {
      this._prevCarPos.copy(carPos);
      this._hasPrevCar = true;
    }

    const wt = typeof window !== 'undefined' ? window.__weatherTime : null;
    const wetness = wt?.getWetness?.() ?? 0;

    this._updateDriftingLeaves(safeDt, elapsed, focusPos);
    this._updateDynamicProps(
      safeDt,
      context?.inVehicle ? null : playerPos,
      playerVel,
      carPos,
      carVel
    );

    if (playerPos && !context?.inVehicle) {
      const horizSpeed = playerVel ? Math.hypot(playerVel.x, playerVel.z) : 0;
      const vertSpeed = playerVel ? playerVel.y : 0;
      const isGrounded = context?.isGrounded !== undefined ? context.isGrounded : true;
      const shiftHeld =
        context?.isSprinting !== undefined ? Boolean(context.isSprinting) : this._shiftPressed;

      // Distinct Walk vs. Sprint classification:
      // SPRINTING: speed > 4.2 m/s (or Shift held above 3.4 m/s)
      // WALKING:   1.0 < speed <= 4.2 m/s without Shift sprint
      const isSprinting = horizSpeed > 4.2 || (shiftHeld && horizSpeed > 3.4);
      const isWalking = !isSprinting && horizSpeed > 1.0;

      const inOceanShallow =
        playerPos.z > -130 &&
        playerPos.z < 280 &&
        playerPos.x >= WORLD.waterlineX - 2.6 &&
        playerPos.y < -0.14;

      const gorgeCenterX = -725 + Math.sin(playerPos.z * 0.012) * 26;
      const inCanyonRiver =
        playerPos.z < -530 &&
        playerPos.z > -1140 &&
        Math.abs(playerPos.x - gorgeCenterX) < 22 &&
        playerPos.y < -0.35;

      const inShallowWater = inOceanShallow || inCanyonRiver;
      const waterSurfaceY = inCanyonRiver ? -0.4 : -0.17;
      const surface = this._detectSurface(playerPos, wetness);

      if (!this._wasGrounded && isGrounded && !inShallowWater) {
        const impact = Math.abs(vertSpeed);
        if (impact > 2.2) {
          this._getAudio()?.playLandingThud?.(surface, impact, {
            wetness,
            position: playerPos,
          });
          this._spawnDustPuff(playerPos.x, playerPos.y, playerPos.z, 0.4, 0.4, surface, 1.05);
          this._spawnDustPuff(playerPos.x, playerPos.y, playerPos.z, -0.4, -0.4, surface, 1.05);
        }
      }
      this._wasGrounded = isGrounded;

      this._dustCooldown = Math.max(0, this._dustCooldown - safeDt);
      this._stepAudioCooldown = Math.max(0, this._stepAudioCooldown - safeDt);
      this._walkWetCooldown = Math.max(0, this._walkWetCooldown - safeDt);
      this._rippleCooldown = Math.max(0, this._rippleCooldown - safeDt);

      if (!inShallowWater && isGrounded && (isWalking || isSprinting)) {
        const dirX = playerVel.x / Math.max(0.01, horizSpeed);
        const dirZ = playerVel.z / Math.max(0.01, horizSpeed);

        if (isSprinting) {
          // SPRINT TIER: Aggressive 0.29s strike cadence + backward-flung chips/plumes/rooster-tails
          if (this._dustCooldown <= 0) {
            if (surface === 'sand') {
              // Golden sand spray plumes + flung sand grains
              this._spawnDustPuff(playerPos.x, playerPos.y, playerPos.z, dirX, dirZ, 'sand', 1.18);
              this._spawnDustPuff(playerPos.x, playerPos.y, playerPos.z, dirX, dirZ, 'sand', 1.05);
              for (let c = 0; c < 4; c++) {
                this._spawnSprintChip(playerPos.x, playerPos.y, playerPos.z, dirX, dirZ, 'sand', 1.05);
              }
            } else if (surface === 'grass') {
              // Mud & grass flecks + light turf dust
              this._spawnDustPuff(playerPos.x, playerPos.y, playerPos.z, dirX, dirZ, 'grass', 0.85);
              for (let c = 0; c < 4; c++) {
                this._spawnSprintChip(playerPos.x, playerPos.y, playerPos.z, dirX, dirZ, 'grass', 1.0);
              }
            } else if (surface === 'asphalt' || surface === 'wet_asphalt' || surface === 'gravel') {
              // Backward-flung gravel chips on roads/hills
              const chipCount = surface === 'gravel' ? 5 : 3;
              for (let c = 0; c < chipCount; c++) {
                this._spawnSprintChip(playerPos.x, playerPos.y, playerPos.z, dirX, dirZ, surface, 1.1);
              }
              if (surface === 'gravel') {
                this._spawnDustPuff(playerPos.x, playerPos.y, playerPos.z, dirX, dirZ, 'gravel', 1.15);
              }
              // Puddle rooster-tail droplets when sprinting over wet roads
              if (wetness > 0.26 || surface === 'wet_asphalt') {
                this._spawnRoosterTailDroplets(
                  playerPos.x,
                  playerPos.y,
                  playerPos.z,
                  dirX,
                  dirZ,
                  6,
                  0.82
                );
                this.spawnWaterRipple(playerPos.x, playerPos.z, 2.2, playerPos.y + 0.025);
              }
            } else {
              // Boardwalk / marble light sprint scuff
              this._spawnDustPuff(playerPos.x, playerPos.y, playerPos.z, dirX, dirZ, surface, 0.55);
            }
            this._dustCooldown = 0.095;
          }

          if (this._stepAudioCooldown <= 0) {
            this.playFootstepSound(
              surface,
              THREE.MathUtils.clamp(horizSpeed / 5.4, 0.88, 1.32),
              true,
              wetness,
              playerPos
            );
            this._stepAudioCooldown = 0.29;
          }
        } else if (isWalking) {
          // WALK TIER: Subtle 0.52s heel-to-toe cadence, zero dry asphalt dust clouds
          if (this._stepAudioCooldown <= 0) {
            this.playFootstepSound(
              surface,
              THREE.MathUtils.clamp(horizSpeed / 4.2, 0.35, 0.74),
              false,
              wetness,
              playerPos
            );
            this._stepAudioCooldown = 0.52;

            // Ultra-faint micro-sand puff on beach OR faint wet-sole sheen ripple on puddles
            if (surface === 'sand') {
              this._spawnDustPuff(playerPos.x, playerPos.y, playerPos.z, dirX, dirZ, 'sand', 0.34);
            } else if ((wetness > 0.26 || surface === 'wet_asphalt') && this._walkWetCooldown <= 0) {
              this.spawnWaterRipple(playerPos.x, playerPos.z, 1.35, playerPos.y + 0.025);
              this._walkWetCooldown = 0.48;
            }
          }
        }
      }

      const justEnteredWater = inShallowWater && !this._wasInWater;
      const jumpedInWater =
        inShallowWater &&
        (context?.justLandedInWater ||
          (playerVel && playerVel.y < -2.4 && playerPos.y <= waterSurfaceY + 0.08));

      if (justEnteredWater || jumpedInWater) {
        const power = jumpedInWater ? 1.18 : isSprinting ? 0.96 : 0.68;
        this.triggerWaterSplash(
          { x: playerPos.x, y: waterSurfaceY, z: playerPos.z },
          power
        );
      }

      if (inShallowWater && (isWalking || isSprinting)) {
        const dirX = playerVel.x / Math.max(0.01, horizSpeed);
        const dirZ = playerVel.z / Math.max(0.01, horizSpeed);

        if (isSprinting) {
          if (this._rippleCooldown <= 0) {
            this._spawnRoosterTailDroplets(
              playerPos.x,
              waterSurfaceY,
              playerPos.z,
              dirX,
              dirZ,
              9,
              1.05
            );
            this.spawnWaterRipple(playerPos.x, playerPos.z, 4.8, waterSurfaceY);
            this._rippleCooldown = 0.17;
          }
          if (this._stepAudioCooldown <= 0) {
            this.playWaterSplashSound(0.62, playerPos);
            this._stepAudioCooldown = 0.29;
          }
        } else if (isWalking) {
          if (this._rippleCooldown <= 0) {
            this.spawnWaterRipple(playerPos.x, playerPos.z, 2.7, waterSurfaceY);
            this._rippleCooldown = 0.46;
          }
          if (this._stepAudioCooldown <= 0) {
            this.playWaterSplashSound(0.28, playerPos);
            this._stepAudioCooldown = 0.52;
          }
        }
      }

      this._wasInWater = inShallowWater;
    } else {
      this._wasInWater = false;
      this._wasGrounded = true;
    }

    this._updatePools(safeDt);
  }

  dispose() {
    if (typeof window !== 'undefined') {
      if (this._onKeyDown) window.removeEventListener('keydown', this._onKeyDown);
      if (this._onKeyUp) window.removeEventListener('keyup', this._onKeyUp);
    }

    for (const p of this._dynamicProps) {
      this.physicsWorld.removeBody(p.body);
    }

    for (const mesh of this._instancedMeshes) {
      if (!mesh) continue;
      mesh.geometry?.dispose?.();
      if (Array.isArray(mesh.material)) {
        for (const m of mesh.material) m?.dispose?.();
      } else {
        mesh.material?.dispose?.();
      }
      mesh.dispose?.();
      this.group.remove(mesh);
    }
    this._instancedMeshes.length = 0;

    for (const g of this._sharedPropGeos) g?.dispose?.();
    for (const m of this._sharedPropMats) m?.dispose?.();
    for (const d of this._disposables) d?.dispose?.();
    this.scene.remove(this.group);
  }
}
