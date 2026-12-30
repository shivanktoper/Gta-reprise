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
 * Unified world wind, foliage/canopy textures, ground ferns/rocks/twigs undergrowth across all 5 regions,
 * drifting leaves, knockable Cannon-es dynamic street/beach props, billowing awnings/umbrellas,
 * multi-surface sprinting dust/gravel/sand/mud footsteps, 3D water ripples, and splash foley.
 */
export class WorldPhysicsFoley {
  constructor(scene, physicsWorld, { maxAnisotropy = 8 } = {}) {
    this.scene = scene;
    this.physicsWorld = physicsWorld;
    this.maxAnisotropy = maxAnisotropy;

    this.group = new THREE.Group();
    this.group.name = 'WorldPhysicsFoley';
    this.scene.add(this.group);

    this.windUniforms = {
      uWindTime: { value: 0 },
      uWindStrength: { value: 1.0 },
      uWindDir: { value: new THREE.Vector2(0.84, 0.54).normalize() },
    };

    this._shaderCounter = 0;
    this._dynamicProps = [];
    this.propObstacles = [];
    this._sharedPropGeos = [];
    this._sharedPropMats = [];
    this._disposables = [];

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
    this._stepAudioCooldown = 0;

    this._ripplePool = [];
    this._rippleMesh = null;
    this._rippleCursor = 0;
    this._rippleCooldown = 0;

    this._dropletPool = [];
    this._dropletMesh = null;
    this._dropletCursor = 0;

    this._tmpDummy = new THREE.Object3D();
    this._tmpVec = new THREE.Vector3();
    this._tmpQuat = new THREE.Quaternion();

    this._wasInWater = false;
    this._prevPlayerPos = new THREE.Vector3();
    this._hasPrevPlayer = false;

    this._audioCtx = null;
    this._noiseBuffer = null;
    this._audioUnlocked = false;
    this._bindAudioUnlock();

    this._leafTextures = this.createLeafTextures();
    this._initDriftingLeaves(160);
    this._initDustBurstPool(112);
    this._initWaterRipplePool(32);
    this._initDropletSplashPool(80);
    this._spawnOuterRegionGroundFoley();
  }

  _bindAudioUnlock() {
    if (typeof window === 'undefined') return;
    this._unlockHandler = () => {
      this._audioUnlocked = true;
      if (this._audioCtx && this._audioCtx.state === 'suspended') {
        this._audioCtx.resume().catch(() => {});
      }
    };
    window.addEventListener('pointerdown', this._unlockHandler, { passive: true });
    window.addEventListener('keydown', this._unlockHandler, { passive: true });
  }

  _ensureAudioContext() {
    if (typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this._audioCtx) {
      try {
        this._audioCtx = new AudioCtx();
      } catch {
        return null;
      }
    }
    if (this._audioCtx.state === 'suspended' && this._audioUnlocked) {
      this._audioCtx.resume().catch(() => {});
    }
    if (!this._noiseBuffer && this._audioCtx) {
      const sr = this._audioCtx.sampleRate;
      const len = Math.floor(sr * 0.65);
      const buf = this._audioCtx.createBuffer(1, len, sr);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (sr * 0.22));
      }
      this._noiseBuffer = buf;
    }
    return this._audioCtx;
  }

  playWaterSplashSound(intensity = 1.0) {
    const ctx = this._ensureAudioContext();
    if (!ctx || ctx.state !== 'running' || !this._noiseBuffer) return;

    const now = ctx.currentTime;
    const vol = THREE.MathUtils.clamp(intensity, 0.25, 1.3);

    const noise = ctx.createBufferSource();
    noise.buffer = this._noiseBuffer;

    const bandpass = ctx.createBiquadFilter();
    bandpass.type = 'bandpass';
    bandpass.frequency.setValueAtTime(1650, now);
    bandpass.frequency.exponentialRampToValueAtTime(420, now + 0.42);
    bandpass.Q.value = 0.85;

    const sprayGain = ctx.createGain();
    sprayGain.gain.setValueAtTime(0.001, now);
    sprayGain.gain.linearRampToValueAtTime(0.22 * vol, now + 0.02);
    sprayGain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);

    noise.connect(bandpass);
    bandpass.connect(sprayGain);
    sprayGain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + 0.5);

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(190, now);
    osc.frequency.exponentialRampToValueAtTime(58, now + 0.16);

    const thumpGain = ctx.createGain();
    thumpGain.gain.setValueAtTime(0.18 * vol, now);
    thumpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);

    osc.connect(thumpGain);
    thumpGain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.22);
  }

  playFootstepSound(surfaceType = 'asphalt', speedRatio = 1.0) {
    const ctx = this._ensureAudioContext();
    if (!ctx || ctx.state !== 'running' || !this._noiseBuffer) return;
    const now = ctx.currentTime;
    const vol = THREE.MathUtils.clamp(0.045 * speedRatio, 0.02, 0.08);

    const noise = ctx.createBufferSource();
    noise.buffer = this._noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    if (surfaceType === 'sand' || surfaceType === 'desert') {
      filter.frequency.setValueAtTime(920, now);
      filter.Q.value = 0.6;
    } else if (surfaceType === 'mud' || surfaceType === 'grass') {
      filter.frequency.setValueAtTime(520, now);
      filter.Q.value = 0.9;
    } else {
      filter.frequency.setValueAtTime(1380, now);
      filter.Q.value = 1.1;
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + 0.11);
  }

  attachWindShader(
    material,
    { mode = 'frond', swayAmp = 0.22, freq = 1.45, heightStart = 0.15, heightEnd = 3.5 } = {}
  ) {
    const cacheTag = `vcWind_${mode}_${swayAmp.toFixed(2)}_${freq.toFixed(2)}_${this._shaderCounter++}`;
    material.customProgramCacheKey = () => cacheTag;
    const uniforms = this.windUniforms;

    material.onBeforeCompile = (shader) => {
      shader.uniforms.uWindTime = uniforms.uWindTime;
      shader.uniforms.uWindStrength = uniforms.uWindStrength;
      shader.uniforms.uWindDir = uniforms.uWindDir;

      shader.vertexShader = shader.vertexShader.replace(
        '#include <common>',
        `#include <common>
         uniform float uWindTime;
         uniform float uWindStrength;
         uniform vec2 uWindDir;`
      );

      let swaySnippet = '';
      if (mode === 'frond') {
        swaySnippet = `
          vec4 wPos = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          float tipW = smoothstep(${heightStart.toFixed(2)}, ${heightEnd.toFixed(2)}, position.z);
          float phase = wPos.x * 0.35 + wPos.z * 0.27;
          float gust = sin(uWindTime * ${freq.toFixed(2)} + phase) * 0.65
                     + sin(uWindTime * ${(freq * 1.95).toFixed(2)} + phase * 1.7 + position.z) * 0.35;
          float amp = ${swayAmp.toFixed(3)} * uWindStrength * tipW;
          transformed.y += gust * amp;
          transformed.x += uWindDir.x * sin(uWindTime * ${(freq * 0.85).toFixed(2)} + phase) * amp * 0.78;
          transformed.z += uWindDir.y * cos(uWindTime * ${(freq * 0.75).toFixed(2)} + phase) * amp * 0.32;
        `;
      } else if (mode === 'canopy') {
        swaySnippet = `
          #ifdef USE_INSTANCING
            vec4 wOrigin = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          #else
            vec4 wOrigin = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          #endif
          float edgeW = smoothstep(${heightStart.toFixed(2)}, ${heightEnd.toFixed(2)}, length(position));
          float phase = wOrigin.x * 0.42 + wOrigin.z * 0.38 + position.y * 1.1;
          float flutter = sin(uWindTime * ${freq.toFixed(2)} + phase) * 0.65
                        + cos(uWindTime * ${(freq * 2.1).toFixed(2)} + phase * 1.5) * 0.35;
          float amp = ${swayAmp.toFixed(3)} * uWindStrength * edgeW;
          transformed.x += uWindDir.x * flutter * amp;
          transformed.z += uWindDir.y * flutter * amp;
          transformed.y += sin(uWindTime * ${(freq * 1.6).toFixed(2)} + phase) * amp * 0.55;
        `;
      } else if (mode === 'awning') {
        swaySnippet = `
          vec4 wPos = modelMatrix * vec4(position, 1.0);
          float edgeW = smoothstep(${heightStart.toFixed(2)}, ${heightEnd.toFixed(2)}, position.x);
          float phase = wPos.z * 1.35 + wPos.x * 0.8;
          float billow = sin(uWindTime * ${freq.toFixed(2)} + phase) * 0.65
                       + sin(uWindTime * ${(freq * 2.25).toFixed(2)} + wPos.z * 2.6) * 0.35;
          float amp = ${swayAmp.toFixed(3)} * uWindStrength * edgeW;
          transformed.y += (billow * 0.85 + 0.28) * amp;
          transformed.x += uWindDir.x * billow * amp * 0.32;
          transformed.z += uWindDir.y * cos(uWindTime * ${(freq * 1.5).toFixed(2)} + phase) * amp * 0.24;
        `;
      } else if (mode === 'umbrella') {
        swaySnippet = `
          vec4 wPos = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          float edgeW = smoothstep(${heightStart.toFixed(2)}, ${heightEnd.toFixed(2)}, length(position.xz));
          float ang = atan(position.z, position.x);
          float phase = wPos.x * 0.45 + wPos.z * 0.45 + ang * 3.0;
          float ripple = sin(uWindTime * ${freq.toFixed(2)} + phase) * 0.65
                       + cos(uWindTime * ${(freq * 1.9).toFixed(2)} + ang * 5.0) * 0.35;
          float amp = ${swayAmp.toFixed(3)} * uWindStrength * edgeW;
          transformed.y += ripple * amp;
          transformed.x += uWindDir.x * sin(uWindTime * ${(freq * 1.1).toFixed(2)} + wPos.x) * amp * 0.45;
          transformed.z += uWindDir.y * cos(uWindTime * ${(freq * 1.1).toFixed(2)} + wPos.z) * amp * 0.45;
        `;
      } else if (mode === 'cloth') {
        swaySnippet = `
          vec4 wPos = modelMatrix * vec4(position, 1.0);
          float edgeW = smoothstep(${heightStart.toFixed(2)}, ${heightEnd.toFixed(2)}, length(position.xz));
          float phase = wPos.x * 0.62 + wPos.z * 0.54;
          float wave = sin(uWindTime * ${freq.toFixed(2)} + phase) * 0.65
                     + cos(uWindTime * ${(freq * 1.8).toFixed(2)} + phase * 1.4) * 0.35;
          float amp = ${swayAmp.toFixed(3)} * uWindStrength * edgeW;
          transformed.y += wave * amp;
          transformed.x += uWindDir.x * wave * amp * 0.38;
          transformed.z += uWindDir.y * wave * amp * 0.38;
        `;
      } else {
        swaySnippet = `
          #ifdef USE_INSTANCING
            vec4 wOrigin = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          #else
            vec4 wOrigin = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          #endif
          float hWeight = smoothstep(${heightStart.toFixed(2)}, ${heightEnd.toFixed(2)}, position.y);
          float phase = wOrigin.x * 0.45 + wOrigin.z * 0.41;
          float sway = sin(uWindTime * ${freq.toFixed(2)} + phase) * 0.7
                     + sin(uWindTime * ${(freq * 2.15).toFixed(2)} + phase * 1.6) * 0.3;
          float amp = ${swayAmp.toFixed(3)} * uWindStrength * hWeight * hWeight;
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

          const alpha = edgeRatio > 0.92 ? Math.round((1 - (edgeRatio - 0.92) / 0.08) * 255) : 255;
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
    const leafGeo = new THREE.PlaneGeometry(0.32, 0.16, 3, 2);
    const pos = leafGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const lx = pos.getX(i);
      const ly = pos.getY(i);
      pos.setZ(i, -lx * lx * 0.9 + Math.abs(ly) * 0.18);
    }
    leafGeo.computeVertexNormals();

    const leafMat = new THREE.MeshStandardMaterial({
      map: this._leafTextures.map,
      alphaMap: this._leafTextures.alphaMap,
      normalMap: this._leafTextures.normalMap,
      normalScale: new THREE.Vector2(1.1, 1.1),
      alphaTest: 0.42,
      roughness: 0.65,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });

    this._leafMesh = new THREE.InstancedMesh(leafGeo, leafMat, count);
    this._leafMesh.frustumCulled = false;
    this.group.add(this._leafMesh);
    this._disposables.push(leafGeo, leafMat);

    for (let i = 0; i < count; i++) {
      this._leaves.push({
        x: -28 + rand() * 76,
        y: 0.5 + rand() * 12.5,
        z: -120 + rand() * 240,
        fallSpeed: 0.75 + rand() * 0.95,
        driftScale: 0.8 + rand() * 0.9,
        phase: rand() * Math.PI * 2,
        rotX: rand() * Math.PI * 2,
        rotY: rand() * Math.PI * 2,
        rotZ: rand() * Math.PI * 2,
        spinX: (rand() - 0.5) * 3.2,
        spinY: (rand() - 0.5) * 2.8,
        spinZ: (rand() - 0.5) * 2.4,
        scale: 0.72 + rand() * 0.55,
      });
    }
  }

  /**
   * Populates desert sagebrush clumps, desert redrocks, and mountain pine floor twigs
   * in the outer open-world regions using efficient instancing + wind shaders.
   */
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
      const sm = new THREE.InstancedMesh(sageGeo, sageMat, sageMats.length);
      for (let i = 0; i < sageMats.length; i++) sm.setMatrixAt(i, sageMats[i]);
      sm.instanceMatrix.needsUpdate = true;
      this.group.add(sm);
    }
    if (rockMats.length) {
      const rm = new THREE.InstancedMesh(desertRockGeo, desertRockMat, rockMats.length);
      rm.castShadow = true;
      rm.receiveShadow = true;
      for (let i = 0; i < rockMats.length; i++) rm.setMatrixAt(i, rockMats[i]);
      rm.instanceMatrix.needsUpdate = true;
      this.group.add(rm);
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
    const rockMat = new THREE.MeshStandardMaterial({ color: '#7c766d', roughness: 0.92, metalness: 0.03 });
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
          dummy.position.set(edgeX + (rand() - 0.5) * 1.1, WORLD.curbHeight - 0.02, z + (rand() - 0.5) * 2.8);
          dummy.rotation.set((rand() - 0.5) * 0.22, rand() * Math.PI * 2, (rand() - 0.5) * 0.22);
          dummy.scale.setScalar(0.75 + rand() * 0.65);
          dummy.updateMatrix();
          tuftMatrices.push(dummy.matrix.clone());
        }
        if (rand() > 0.45) {
          dummy.position.set(edgeX + (rand() - 0.5) * 1.2, WORLD.curbHeight - 0.02, z + (rand() - 0.5) * 2.2);
          dummy.rotation.set(0, rand() * Math.PI * 2, 0);
          dummy.scale.setScalar(0.75 + rand() * 0.45);
          dummy.updateMatrix();
          fernMatrices.push(dummy.matrix.clone());
        }
      }
    }

    if (fernMatrices.length) {
      this._fernMesh = new THREE.InstancedMesh(fernGeo, fernMat, fernMatrices.length);
      this._fernMesh.receiveShadow = true;
      for (let i = 0; i < fernMatrices.length; i++) this._fernMesh.setMatrixAt(i, fernMatrices[i]);
      this._fernMesh.instanceMatrix.needsUpdate = true;
      this.group.add(this._fernMesh);
    }
    if (rockMatrices.length) {
      this._rockMesh = new THREE.InstancedMesh(rockGeo, rockMat, rockMatrices.length);
      this._rockMesh.castShadow = true;
      this._rockMesh.receiveShadow = true;
      for (let i = 0; i < rockMatrices.length; i++) this._rockMesh.setMatrixAt(i, rockMatrices[i]);
      this._rockMesh.instanceMatrix.needsUpdate = true;
      this.group.add(this._rockMesh);
    }
    if (twigMatrices.length) {
      this._twigMesh = new THREE.InstancedMesh(twigGeo, twigMat, twigMatrices.length);
      this._twigMesh.receiveShadow = true;
      for (let i = 0; i < twigMatrices.length; i++) this._twigMesh.setMatrixAt(i, twigMatrices[i]);
      this._twigMesh.instanceMatrix.needsUpdate = true;
      this.group.add(this._twigMesh);
    }
    if (tuftMatrices.length) {
      const parkGrass = new THREE.InstancedMesh(tuftGeo, tuftMat, tuftMatrices.length);
      parkGrass.receiveShadow = true;
      for (let i = 0; i < tuftMatrices.length; i++) parkGrass.setMatrixAt(i, tuftMatrices[i]);
      parkGrass.instanceMatrix.needsUpdate = true;
      this.group.add(parkGrass);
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
      this._grassMesh = new THREE.InstancedMesh(bladeGeo, grassMat, matrices.length);
      this._grassMesh.receiveShadow = true;
      for (let i = 0; i < matrices.length; i++) {
        this._grassMesh.setMatrixAt(i, matrices[i]);
      }
      this._grassMesh.instanceMatrix.needsUpdate = true;
      this.group.add(this._grassMesh);
    }
    this._disposables.push(bladeGeo, grassMat);
  }

  _registerDynamicProp(mesh, body, { radius = 0.45, spawnPos = null, spawnQuat = null, trackObstacle = true } = {}) {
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
      obstacleRef,
      spawnPos: spawnPos ? spawnPos.clone() : mesh.position.clone(),
      spawnQuat: spawnQuat ? spawnQuat.clone() : mesh.quaternion.clone(),
    });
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
    const umbrellaPoleGeo = new THREE.CylinderGeometry(0.032, 0.032, 2.25, 6);
    const umbrellaCapGeo = new THREE.ConeGeometry(1.32, 0.44, 16, 4, true);

    const coneBaseGeo = new THREE.BoxGeometry(0.38, 0.045, 0.38);
    const coneBodyGeo = new THREE.ConeGeometry(0.16, 0.66, 10);
    const coneStripeGeo = new THREE.CylinderGeometry(0.088, 0.115, 0.14, 10);

    const binBodyGeo = new THREE.CylinderGeometry(0.28, 0.24, 0.88, 12);
    const binLidGeo = new THREE.CylinderGeometry(0.29, 0.29, 0.08, 12);
    const binRimGeo = new THREE.TorusGeometry(0.17, 0.03, 6, 12);

    const beachBallGeo = new THREE.SphereGeometry(0.36, 14, 12);
    const beachUmbrellaCapGeo = new THREE.ConeGeometry(1.58, 0.52, 16, 4, true);
    const beachUmbrellaPoleGeo = new THREE.CylinderGeometry(0.036, 0.036, 2.3, 6);

    const whiteBistroMat = new THREE.MeshStandardMaterial({ color: '#f3ece4', roughness: 0.45 });
    const darkWroughtMat = new THREE.MeshStandardMaterial({ color: '#222831', roughness: 0.4, metalness: 0.78 });
    const bistroCapMat = new THREE.MeshStandardMaterial({
      color: '#ff528e',
      roughness: 0.72,
      side: THREE.DoubleSide,
    });
    this.attachWindShader(bistroCapMat, {
      mode: 'umbrella',
      swayAmp: 0.11,
      freq: 2.35,
      heightStart: 0.18,
      heightEnd: 1.32,
    });

    const beachUmbrellaMats = ['#3cf2ff', '#ff9f43', '#ff528e'].map((col) => {
      const m = new THREE.MeshStandardMaterial({
        color: col,
        roughness: 0.74,
        side: THREE.DoubleSide,
      });
      this.attachWindShader(m, {
        mode: 'umbrella',
        swayAmp: 0.15,
        freq: 2.5,
        heightStart: 0.2,
        heightEnd: 1.56,
      });
      return m;
    });

    const coneMat = new THREE.MeshStandardMaterial({ color: '#ff5a1f', roughness: 0.45 });
    const coneWhiteMat = new THREE.MeshStandardMaterial({ color: '#f4f6fa', roughness: 0.35 });
    const binMat = new THREE.MeshStandardMaterial({ color: '#1b6d7c', roughness: 0.5, metalness: 0.35 });
    const binTopMat = new THREE.MeshStandardMaterial({ color: '#1e242c', roughness: 0.45, metalness: 0.7 });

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
      umbrellaPoleGeo,
      umbrellaCapGeo,
      coneBaseGeo,
      coneBodyGeo,
      coneStripeGeo,
      binBodyGeo,
      binLidGeo,
      binRimGeo,
      beachBallGeo,
      beachUmbrellaCapGeo,
      beachUmbrellaPoleGeo
    );
    this._sharedPropMats.push(
      whiteBistroMat,
      darkWroughtMat,
      bistroCapMat,
      ...beachUmbrellaMats,
      coneMat,
      coneWhiteMat,
      binMat,
      binTopMat,
      ballMat,
      ballTex
    );

    for (const hz of hotelZs) {
      const offsets = [-5.4, 5.4];
      for (const offset of offsets) {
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
        const uPole = new THREE.Mesh(umbrellaPoleGeo, darkWroughtMat);
        uPole.position.y = 0.9;
        const uCap = new THREE.Mesh(umbrellaCapGeo, bistroCapMat);
        uCap.position.y = 2.0;
        uCap.castShadow = true;
        tGroup.add(top, ped, uPole, uCap);

        const tBody = new CANNON.Body({
          mass: 15,
          material: propPhysMat,
          linearDamping: 0.28,
          angularDamping: 0.35,
          allowSleep: true,
          sleepSpeedLimit: 0.25,
          sleepTimeLimit: 0.5,
        });
        tBody.addShape(new CANNON.Cylinder(0.52, 0.26, 0.84, 8));
        tBody.position.set(tx, sidewalkY + 0.42, tz);
        tBody.sleep();
        this._registerDynamicProp(tGroup, tBody, { radius: 0.82 });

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
            mass: 5.5,
            material: propPhysMat,
            linearDamping: 0.25,
            angularDamping: 0.32,
            allowSleep: true,
            sleepSpeedLimit: 0.25,
            sleepTimeLimit: 0.5,
          });
          cBody.addShape(new CANNON.Box(new CANNON.Vec3(0.22, 0.28, 0.22)));
          cBody.position.set(tx, sidewalkY + 0.28, tz + czOff);
          cBody.sleep();
          this._registerDynamicProp(cGroup, cBody, { radius: 0.44 });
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
        mass: 3.2,
        material: propPhysMat,
        linearDamping: 0.22,
        angularDamping: 0.26,
        allowSleep: true,
        sleepSpeedLimit: 0.25,
        sleepTimeLimit: 0.5,
      });
      body.addShape(new CANNON.Cylinder(0.11, 0.2, 0.7, 8));
      body.position.set(cc.x, cc.y + 0.35, cc.z);
      body.sleep();
      this._registerDynamicProp(cone, body, { radius: 0.32 });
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
          mass: 18,
          material: propPhysMat,
          linearDamping: 0.32,
          angularDamping: 0.38,
          allowSleep: true,
          sleepSpeedLimit: 0.25,
          sleepTimeLimit: 0.5,
        });
        body.addShape(new CANNON.Cylinder(0.29, 0.25, 0.92, 10));
        body.position.set(bx, sidewalkY + 0.46, z);
        body.sleep();
        this._registerDynamicProp(bin, body, { radius: 0.42 });
      }
    }

    const shorelineX = waterlineX - 3.0;
    const span = Math.max(12, shorelineX - boardwalkOuterX);
    const umbrellaSpots = [
      { x: boardwalkOuterX + 9, z: -74 },
      { x: boardwalkOuterX + 12, z: -42 },
      { x: boardwalkOuterX + 10, z: 10 },
      { x: boardwalkOuterX + 12, z: 46 },
      { x: boardwalkOuterX + 11, z: 82 },
    ];
    umbrellaSpots.forEach((us, idx) => {
      const t = Math.max(0, (us.x - boardwalkOuterX) / span);
      const sandY = Math.max(-0.2, 0.22 - t * 0.44);
      const umb = new THREE.Group();
      umb.position.set(us.x, sandY, us.z);
      const pole = new THREE.Mesh(beachUmbrellaPoleGeo, whiteBistroMat);
      pole.position.y = 1.1;
      pole.castShadow = true;
      const cap = new THREE.Mesh(beachUmbrellaCapGeo, beachUmbrellaMats[idx % beachUmbrellaMats.length]);
      cap.position.y = 2.15;
      cap.castShadow = true;
      umb.add(pole, cap);
      this.group.add(umb);
      this.propObstacles.push({ x: us.x, z: us.z, radius: 0.65 });
    });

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
      this._registerDynamicProp(ball, body, { radius: 0.42, trackObstacle: false });
    }
  }

  _initDustBurstPool(count) {
    const geo = new THREE.DodecahedronGeometry(0.11, 0);
    const mat = new THREE.MeshBasicMaterial({
      color: '#e5d3ba',
      transparent: true,
      opacity: 0.6,
      depthWrite: false,
    });
    this._dustMesh = new THREE.InstancedMesh(geo, mat, count);
    this._dustMesh.frustumCulled = false;
    this.group.add(this._dustMesh);
    this._disposables.push(geo, mat);

    for (let i = 0; i < count; i++) {
      this._dustPool.push({
        active: false,
        life: 0,
        maxLife: 0.5,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        scale: 1,
      });
      this._tmpDummy.position.set(0, -50, 0);
      this._tmpDummy.scale.set(0, 0, 0);
      this._tmpDummy.updateMatrix();
      this._dustMesh.setMatrixAt(i, this._tmpDummy.matrix);
    }
    this._dustMesh.instanceMatrix.needsUpdate = true;
  }

  _spawnDustPuff(x, y, z, moveDirX, moveDirZ, surface = 'asphalt') {
    const p = this._dustPool[this._dustCursor];
    this._dustCursor = (this._dustCursor + 1) % this._dustPool.length;
    p.active = true;
    p.life = 0;
    p.maxLife = surface === 'desert' || surface === 'sand' ? 0.58 : 0.44;
    p.pos.set(x + (Math.random() - 0.5) * 0.34, y + 0.08, z + (Math.random() - 0.5) * 0.34);
    p.vel.set(
      -moveDirX * (1.1 + Math.random() * 1.4) + (Math.random() - 0.5) * 0.8,
      0.85 + Math.random() * 0.95,
      -moveDirZ * (1.1 + Math.random() * 1.4) + (Math.random() - 0.5) * 0.8
    );
    p.scale = surface === 'desert' ? 1.25 : surface === 'sand' ? 1.15 : surface === 'mud' ? 0.95 : 0.78;
    if (this._dustMesh) {
      if (surface === 'desert') this._dustMesh.material.color.set('#d97848');
      else if (surface === 'sand') this._dustMesh.material.color.set('#ead4b4');
      else if (surface === 'mud') this._dustMesh.material.color.set('#6f543b');
      else if (surface === 'grass') this._dustMesh.material.color.set('#8f9c6d');
      else this._dustMesh.material.color.set('#c6c9d2');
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
    this._rippleMesh = new THREE.InstancedMesh(geo, mat, count);
    this._rippleMesh.frustumCulled = false;
    this.group.add(this._rippleMesh);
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
    r.maxLife = 1.15;
    r.x = x;
    r.y = waterY;
    r.z = z;
    r.maxScale = maxScale;
  }

  _initDropletSplashPool(count) {
    const geo = new THREE.IcosahedronGeometry(0.068, 0);
    const mat = new THREE.MeshBasicMaterial({
      color: '#ddf6ff',
      transparent: true,
      opacity: 0.85,
    });
    this._dropletMesh = new THREE.InstancedMesh(geo, mat, count);
    this._dropletMesh.frustumCulled = false;
    this.group.add(this._dropletMesh);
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

  _detectSurface(pos) {
    if (pos.z > 320) return 'desert';
    if (pos.x < -330 && pos.z < -290) {
      return pos.y < 0.8 ? 'mud' : 'grass';
    }
    if (pos.x < -330 && pos.z >= -290 && pos.z <= 320) return 'grass';
    if (pos.z > -130 && pos.z < 280 && pos.x > WORLD.boardwalkOuterX + 0.5) return 'sand';
    return 'asphalt';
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

  _updateDynamicProps(playerPos, playerVel) {
    for (let i = 0; i < this._dynamicProps.length; i++) {
      const p = this._dynamicProps[i];

      if (playerPos) {
        const dx = p.body.position.x - playerPos.x;
        const dz = p.body.position.z - playerPos.z;
        const dy = Math.abs(p.body.position.y - (playerPos.y + 0.55));
        const hitR = p.radius + 0.48;
        if (dy < 1.35 && dx * dx + dz * dz < hitR * hitR) {
          const d = Math.max(0.08, Math.hypot(dx, dz));
          const nx = dx / d;
          const nz = dz / d;
          const pushSpeed = playerVel ? Math.max(2.6, Math.hypot(playerVel.x, playerVel.z) * 1.15) : 3.2;
          p.body.wakeUp();
          p.body.velocity.x += nx * pushSpeed;
          p.body.velocity.y += 1.05;
          p.body.velocity.z += nz * pushSpeed;
          p.body.angularVelocity.set(
            (Math.random() - 0.5) * 3.5,
            (Math.random() - 0.5) * 3.5,
            (Math.random() - 0.5) * 3.5
          );
        }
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
        this._tmpDummy.position.set(0, -50, 0);
        this._tmpDummy.scale.set(0, 0, 0);
      } else {
        const t = p.life / p.maxLife;
        p.pos.addScaledVector(p.vel, dt);
        p.vel.multiplyScalar(0.95);
        const s = p.scale * (0.4 + t * 1.45) * (1 - t);
        this._tmpDummy.position.copy(p.pos);
        this._tmpDummy.rotation.set(t * 2.5, t * 1.8, 0);
        this._tmpDummy.scale.setScalar(Math.max(0.001, s));
      }
      this._tmpDummy.updateMatrix();
      this._dustMesh.setMatrixAt(i, this._tmpDummy.matrix);
    }
    if (dustDirty) this._dustMesh.instanceMatrix.needsUpdate = true;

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

    this._updateDriftingLeaves(safeDt, elapsed, focusPos);
    this._updateDynamicProps(context?.inVehicle ? null : playerPos, playerVel);

    if (playerPos && !context?.inVehicle) {
      const horizSpeed = playerVel ? Math.hypot(playerVel.x, playerVel.z) : 0;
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

      this._dustCooldown -= safeDt;
      this._stepAudioCooldown -= safeDt;
      if (!inShallowWater && horizSpeed > 4.2) {
        const surface = this._detectSurface(playerPos);
        if (this._dustCooldown <= 0) {
          const dirX = playerVel.x / Math.max(0.01, horizSpeed);
          const dirZ = playerVel.z / Math.max(0.01, horizSpeed);
          this._spawnDustPuff(playerPos.x, playerPos.y, playerPos.z, dirX, dirZ, surface);
          this._spawnDustPuff(playerPos.x, playerPos.y, playerPos.z, dirX, dirZ, surface);
          this._dustCooldown = 0.085;
        }
        if (this._stepAudioCooldown <= 0) {
          this.playFootstepSound(surface, horizSpeed / 6.0);
          this._stepAudioCooldown = horizSpeed > 6.0 ? 0.24 : 0.34;
        }
      }

      const justEnteredWater = inShallowWater && !this._wasInWater;
      const jumpedInWater =
        inShallowWater &&
        (context?.justLandedInWater ||
          (playerVel && playerVel.y < -2.4 && playerPos.y <= waterSurfaceY + 0.08));

      if (justEnteredWater || jumpedInWater) {
        const power = jumpedInWater ? 1.15 : 0.78;
        this.spawnSplashDroplets(playerPos.x, waterSurfaceY, playerPos.z, jumpedInWater ? 26 : 16, power);
        this.spawnWaterRipple(playerPos.x, playerPos.z, 5.8, waterSurfaceY);
        this.playWaterSplashSound(power);
      }

      this._rippleCooldown -= safeDt;
      if (inShallowWater && horizSpeed > 0.7 && this._rippleCooldown <= 0) {
        this.spawnWaterRipple(playerPos.x, playerPos.z, 3.8 + Math.min(2.0, horizSpeed * 0.35), waterSurfaceY);
        this._rippleCooldown = horizSpeed > 3.5 ? 0.19 : 0.34;
      }

      this._wasInWater = inShallowWater;
    } else {
      this._wasInWater = false;
    }

    this._updatePools(safeDt);
  }

  dispose() {
    if (typeof window !== 'undefined' && this._unlockHandler) {
      window.removeEventListener('pointerdown', this._unlockHandler);
      window.removeEventListener('keydown', this._unlockHandler);
    }
    if (this._audioCtx && this._audioCtx.state !== 'closed') {
      this._audioCtx.close().catch(() => {});
    }
    for (const p of this._dynamicProps) {
      this.physicsWorld.removeBody(p.body);
    }
    for (const g of this._sharedPropGeos) g.dispose?.();
    for (const m of this._sharedPropMats) m.dispose?.();
    for (const d of this._disposables) d.dispose?.();
    this.scene.remove(this.group);
  }
}
