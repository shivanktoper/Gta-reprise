
import * as THREE from 'three';
import { WORLD } from './WorldLayout.js';

/**
 * Upgraded Ocean, Bay & Canyon River Water Shader + Full Swimming & Diving Physics:
 * - 4-wave Gerstner surface displacement & dynamic normals
 * - Beer-Lambert depth absorption (translucent turquoise shallows -> deep indigo)
 * - Fresnel sky/cloud reflection & solar specular sparkle
 * - Animated seabed caustics in shallow/mid water
 * - White shoreline surf foam & wind-driven wave crests
 * - Full swimming/diving controls: Space (swim up/tread/climb out), C/Ctrl (dive), Shift (sprint swim)
 * - Oxygen meter when submerged + underwater volumetric fog & caustic light shafts
 * - Safe per-character wet-clothes PBR sheen (preserving clearcoat 1.0 on eyes & glass)
 */
export class OceanSwimmingSystem {
  constructor(scene, { weatherTime = null, atmosphere = null, groundSampler = null } = {}) {
    this.scene = scene;
    this.weatherTime = weatherTime;
    this.atmosphere = atmosphere;
    this.groundSampler = groundSampler;

    this.elapsed = 0;
    this._audioCtx = null;
    this._hudEl = null;
    this._hudFillEl = null;
    this._hudLabelEl = null;
    this._underwaterShafts = null;
    this._attachedMaterials = new Set();
    this._wetMaterialsCache = new WeakMap();

    this.waterUniforms = {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(-0.68, 0.145, -0.72).normalize() },
      uSunColor: { value: new THREE.Color('#ff9d5c') },
      uSunIntensity: { value: 2.2 },
      uSkyHorizon: { value: new THREE.Color('#ff7445') },
      uSkyZenith: { value: new THREE.Color('#191f4d') },
      uFogColor: { value: new THREE.Color('#5a3050') },
      uFogDensity: { value: 0.0042 },
      uStormFactor: { value: 0.0 },
      uNightFactor: { value: 0.0 },
      uWaterlineX: { value: WORLD.waterlineX - 3.0 },
    };

    this._createUnderwaterShafts();
    this._createOxygenHud();

    if (typeof window !== 'undefined') {
      window.__oceanSystem = this;
    }
  }

  setAtmosphere(atmosphere) {
    this.atmosphere = atmosphere;
  }

  setGroundSampler(fn) {
    this.groundSampler = fn;
  }

  setWeatherTime(wt) {
    this.weatherTime = wt;
  }

  /**
   * Builds a unified Gerstner + Beer-Lambert + Fresnel + Caustics + Foam ShaderMaterial.
   */
  createWaterMaterial({ isRiver = false } = {}) {
    const mat = new THREE.ShaderMaterial({
      name: isRiver ? 'CanyonRiverWaterShader' : 'OceanBeerLambertWaterShader',
      uniforms: {
        ...this.waterUniforms,
        uIsRiver: { value: isRiver ? 1.0 : 0.0 },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform float uStormFactor;
        uniform float uWaterlineX;
        uniform float uIsRiver;

        varying vec3 vWorldPos;
        varying vec3 vNormal;
        varying float vDepth;
        varying float vFoamCrest;

        vec3 gerstnerWave(vec2 pos, vec2 dir, float steepness, float wavelength, float speed, float time, inout vec3 tangent, inout vec3 binormal) {
          float k = 6.2831853 / wavelength;
          float c = sqrt(9.8 / k) * speed;
          vec2 d = normalize(dir);
          float f = k * (dot(d, pos) - c * time);
          float a = steepness / k;

          float cosF = cos(f);
          float sinF = sin(f);

          tangent += vec3(
            -d.x * d.x * (steepness * sinF),
            d.x * (steepness * cosF),
            -d.x * d.y * (steepness * sinF)
          );
          binormal += vec3(
            -d.x * d.y * (steepness * sinF),
            d.y * (steepness * cosF),
            -d.y * d.y * (steepness * sinF)
          );

          return vec3(
            d.x * (a * cosF),
            a * sinF,
            d.y * (a * cosF)
          );
        }

        float estimateBathymetry(vec3 wPos) {
          if (uIsRiver > 0.5) {
            return 1.85;
          }
          if (wPos.z < -280.0 && wPos.x > 55.0) {
            float bayDist = max(0.0, wPos.x - 56.0);
            return clamp(0.45 + bayDist * 0.14, 0.2, 4.4);
          }
          float shoreDist = wPos.x - uWaterlineX;
          return clamp(0.18 + max(0.0, shoreDist) * 0.22, 0.08, 4.8);
        }

        void main() {
          vec4 baseWorld = modelMatrix * vec4(position, 1.0);
          float depth = estimateBathymetry(baseWorld.xyz);
          vDepth = depth;

          float waveAmp = mix(0.25, 1.0, smoothstep(0.1, 1.8, depth)) * (1.0 + uStormFactor * 1.15);
          if (uIsRiver > 0.5) waveAmp *= 0.32;

          vec3 tangent = vec3(1.0, 0.0, 0.0);
          vec3 binormal = vec3(0.0, 0.0, 1.0);
          vec3 disp = vec3(0.0);

          disp += gerstnerWave(baseWorld.xz, vec2(-0.92, 0.38), 0.14 * waveAmp, 14.0, 1.05, uTime, tangent, binormal);
          disp += gerstnerWave(baseWorld.xz, vec2(-0.78, -0.62), 0.10 * waveAmp, 8.5, 1.18, uTime, tangent, binormal);
          disp += gerstnerWave(baseWorld.xz, vec2(-0.98, 0.15), 0.07 * waveAmp, 4.4, 1.25, uTime, tangent, binormal);
          disp += gerstnerWave(baseWorld.xz, vec2(-0.45, 0.89), 0.05 * waveAmp, 2.7, 1.4, uTime, tangent, binormal);

          vec3 displacedWorld = baseWorld.xyz + disp;
          vWorldPos = displacedWorld;
          vNormal = normalize(cross(binormal, tangent));
          vFoamCrest = smoothstep(0.18, 0.58, disp.y);

          gl_Position = projectionMatrix * viewMatrix * vec4(displacedWorld, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform float uSunIntensity;
        uniform vec3 uSkyHorizon;
        uniform vec3 uSkyZenith;
        uniform vec3 uFogColor;
        uniform float uFogDensity;
        uniform float uStormFactor;
        uniform float uNightFactor;
        uniform float uIsRiver;

        varying vec3 vWorldPos;
        varying vec3 vNormal;
        varying float vDepth;
        varying float vFoamCrest;

        float wHash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }

        float wNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(wHash(i), wHash(i + vec2(1.0, 0.0)), u.x),
            mix(wHash(i + vec2(0.0, 1.0)), wHash(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }

        float wFbm(vec2 p) {
          float v = 0.0;
          float a = 0.5;
          for (int i = 0; i < 3; i++) {
            v += a * wNoise(p);
            p *= 2.05;
            a *= 0.5;
          }
          return v;
        }

        float causticsPattern(vec2 uv, float t) {
          vec2 p = uv * 0.65;
          float c1 = sin(p.x * 2.1 + t * 1.6 + sin(p.y * 1.7 - t * 1.2));
          float c2 = cos(p.y * 2.4 - t * 1.4 + cos(p.x * 1.9 + t * 1.1));
          float c3 = sin((p.x + p.y) * 1.8 + t * 1.9);
          float v = abs(c1 + c2 + c3) * 0.333;
          return pow(1.0 - clamp(v, 0.0, 1.0), 3.4);
        }

        void main() {
          vec3 V = normalize(cameraPosition - vWorldPos);
          bool underwaterView = cameraPosition.y < vWorldPos.y;

          vec2 uvA = vWorldPos.xz * 0.32 + vec2(uTime * 0.24, -uTime * 0.16);
          vec2 uvB = vWorldPos.xz * 0.68 + vec2(-uTime * 0.19, uTime * 0.28);
          float nA = wFbm(uvA);
          float nB = wFbm(uvB);
          vec3 rippleN = normalize(vec3((nA - 0.5) * 0.34, 1.0, (nB - 0.5) * 0.34));
          vec3 N = normalize(mix(vNormal, rippleN, 0.42));
          if (underwaterView) N = -N;

          float NoV = max(dot(N, V), 0.001);
          float F0 = 0.024;
          float fresnel = F0 + (1.0 - F0) * pow(1.0 - NoV, 5.0);

          vec3 shallowColor = uIsRiver > 0.5 ? vec3(0.16, 0.52, 0.54) : vec3(0.16, 0.80, 0.78);
          vec3 deepColor = uIsRiver > 0.5 ? vec3(0.04, 0.18, 0.26) : vec3(0.03, 0.11, 0.29);

          vec3 absorption = exp(-vDepth * vec3(0.62, 0.18, 0.075));
          vec3 sandBed = vec3(0.76, 0.69, 0.54);

          float causticAmt = causticsPattern(vWorldPos.xz, uTime) * smoothstep(4.2, 0.35, vDepth) * clamp(uSunIntensity * 0.42, 0.12, 1.15);
          vec3 litBed = sandBed * (0.45 + 0.55 * clamp(uSunIntensity * 0.35, 0.15, 1.0)) + vec3(0.38, 0.68, 0.72) * causticAmt;

          vec3 waterVolume = mix(deepColor, shallowColor, absorption.g);
          vec3 refracted = mix(waterVolume, litBed * absorption, clamp(absorption.r * 0.75, 0.0, 0.82));

          vec3 R = reflect(-V, N);
          float reflElev = clamp(R.y, 0.0, 1.0);
          vec3 skyRefl = mix(uSkyHorizon, uSkyZenith, smoothstep(0.02, 0.65, reflElev));
          skyRefl = mix(skyRefl, vec3(0.24, 0.28, 0.38), uStormFactor * 0.65);

          vec3 sunDir = normalize(uSunDir);
          vec3 H = normalize(V + sunDir);
          float specPower = mix(240.0, 70.0, uStormFactor);
          float spec = pow(max(dot(N, H), 0.0), specPower) * clamp(uSunIntensity * 0.45, 0.08, 1.35) * (1.0 - uNightFactor * 0.65);
          vec3 specularCol = uSunColor * spec * 1.35;

          vec3 surfaceCol = mix(refracted, skyRefl, clamp(fresnel * 0.92, 0.04, 0.92)) + specularCol;

          float foamNoise = wFbm(vWorldPos.xz * 0.45 + vec2(-uTime * 0.35, uTime * 0.12));
          float shoreWave = sin(vDepth * 9.0 - uTime * 2.8 + foamNoise * 3.0) * 0.5 + 0.5;
          float shoreFoam = smoothstep(0.62, 0.05, vDepth) * smoothstep(0.32, 0.78, foamNoise + shoreWave * 0.32);
          float crestFoam = vFoamCrest * smoothstep(0.45, 0.85, foamNoise) * (0.28 + uStormFactor * 0.72);
          float totalFoam = clamp(shoreFoam + crestFoam, 0.0, 0.92) * (1.0 - uIsRiver * 0.55);

          vec3 foamCol = mix(vec3(0.92, 0.96, 1.0), vec3(0.55, 0.62, 0.72), uNightFactor * 0.65);
          surfaceCol = mix(surfaceCol, foamCol, totalFoam);

          float viewDist = length(cameraPosition - vWorldPos);
          float fogAmt = 1.0 - exp(-pow(viewDist * uFogDensity, 2.0));
          if (!underwaterView) {
            surfaceCol = mix(surfaceCol, uFogColor, clamp(fogAmt, 0.0, 1.0));
          } else {
            surfaceCol = mix(surfaceCol, vec3(0.06, 0.32, 0.48), 0.38);
          }

          float alpha = clamp(mix(0.68, 0.98, 1.0 - absorption.r) + totalFoam * 0.35 + fresnel * 0.22, 0.62, 0.99);
          gl_FragColor = vec4(surfaceCol, alpha);
        }
      `,
    });

    this._attachedMaterials.add(mat);
    return mat;
  }

  _createUnderwaterShafts() {
    const group = new THREE.Group();
    group.name = 'UnderwaterCausticShafts';
    group.visible = false;

    const shaftGeo = new THREE.ConeGeometry(1.6, 14, 12, 1, true);
    const shaftMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#4de6ff'),
      transparent: true,
      opacity: 0.09,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(shaftGeo, shaftMat);
      const ang = (i / 6) * Math.PI * 2;
      m.position.set(Math.cos(ang) * (3.2 + (i % 2) * 2.2), 2.5, Math.sin(ang) * (3.2 + (i % 2) * 2.2));
      m.rotation.z = 0.22;
      m.rotation.x = -0.12;
      group.add(m);
    }

    this._underwaterShafts = group;
    this.scene.add(group);
  }

  _createOxygenHud() {
    if (typeof document === 'undefined') return;
    let el = document.getElementById('swim-oxygen-hud');
    if (!el) {
      el = document.createElement('div');
      el.id = 'swim-oxygen-hud';
      el.style.cssText = [
        'position:fixed',
        'bottom:96px',
        'left:50%',
        'transform:translateX(-50%)',
        'width:220px',
        'padding:6px 10px',
        'background:rgba(10,20,38,0.72)',
        'border:1px solid rgba(72,224,255,0.45)',
        'border-radius:6px',
        'color:#d8f6ff',
        'font:600 11px/1.2 monospace',
        'letter-spacing:0.08em',
        'pointer-events:none',
        'z-index:45',
        'display:none',
        'backdrop-filter:blur(4px)',
      ].join(';');

      const label = document.createElement('div');
      label.textContent = 'OXYGEN · SWIMMING';
      label.style.marginBottom = '4px';

      const track = document.createElement('div');
      track.style.cssText = 'width:100%;height:6px;background:rgba(255,255,255,0.16);border-radius:3px;overflow:hidden;';

      const fill = document.createElement('div');
      fill.style.cssText = 'width:100%;height:100%;background:linear-gradient(90deg,#2ad4ff,#7efce8);transition:width 0.08s linear;';

      track.appendChild(fill);
      el.appendChild(label);
      el.appendChild(track);
      document.body.appendChild(el);

      this._hudEl = el;
      this._hudFillEl = fill;
      this._hudLabelEl = label;
    } else {
      this._hudEl = el;
      this._hudLabelEl = el.firstElementChild;
      this._hudFillEl = el.lastElementChild?.firstElementChild || null;
    }
  }

  /**
   * Returns exact water surface & depth info at world (x, z) taking bridges/docks into account.
   */
  getWaterInfoAt(x, z, currentY = 0) {
    // 1. Mount Leonida Canyon River (Z: -1150..-530, X near -725 + sin(z * 0.012) * 26)
    if (z >= -1150 && z <= -530) {
      const riverCenterX = -725 + Math.sin(z * 0.012) * 26;
      if (Math.abs(x - riverCenterX) < 25) {
        if (currentY > 5.0) {
          return { inWater: false, surfaceY: -0.45, bedY: -2.2, depth: 0, zone: 'none' };
        }
        const bedY = this.groundSampler ? this.groundSampler(x, z, currentY) : -2.2;
        const surfaceY = -0.45;
        const depth = Math.max(0, surfaceY - bedY);
        return { inWater: depth > 0.06, surfaceY, bedY, depth, zone: 'river' };
      }
    }

    // 2. Marina Docks & Piers exclusion (elevated wood planks at y = 0.28..0.42)
    if (currentY >= 0.14) {
      if (x >= 12 && x <= 56 && z >= -264 && z <= -132) {
        return { inWater: false, surfaceY: -0.22, bedY: -3.5, depth: 0, zone: 'none' };
      }
      for (const pz of [-168, -195, -222, -249]) {
        if (x >= 54 && x <= 142 && Math.abs(z - pz) <= 3.1) {
          return { inWater: false, surfaceY: -0.22, bedY: -3.5, depth: 0, zone: 'none' };
        }
      }
    }

    // 3. MacArthur Causeway Bridge (y = 10.5) & Causeway Island (radius 42 around (408, -310))
    if (z >= -320 && z <= -300 && x >= -145 && x <= 375 && currentY >= 0.22) {
      return { inWater: false, surfaceY: -0.24, bedY: -3.8, depth: 0, zone: 'none' };
    }
    if (Math.hypot(x - 408, z + 310) <= 42) {
      return { inWater: false, surfaceY: -0.24, bedY: -3.8, depth: 0, zone: 'none' };
    }

    // 4. Atlantic Ocean along Ocean Drive & South Beach (z in [-280..280])
    if (z >= -280 && z <= 280 && x >= WORLD.waterlineX - 3.0) {
      const shoreX = WORLD.waterlineX - 3.0;
      const bedY = Math.max(-4.2, -0.22 - (x - shoreX) * 0.21);
      const wave = Math.sin(x * 0.15 + this.elapsed * 1.4) * 0.08;
      const surfaceY = -0.22 + wave;
      const depth = Math.max(0, surfaceY - bedY);
      return { inWater: depth > 0.05, surfaceY, bedY, depth, zone: 'ocean' };
    }

    // 5. Biscayne Bay Northern Horizon (z < -280, x > 58)
    if (z < -280 && x > 58) {
      const bedY = Math.max(-4.0, -0.24 - Math.max(0, x - 58) * 0.16);
      const surfaceY = -0.24;
      const depth = Math.max(0, surfaceY - bedY);
      return { inWater: depth > 0.05, surfaceY, bedY, depth, zone: 'bay' };
    }

    return { inWater: false, surfaceY: -0.22, bedY: 0, depth: 0, zone: 'none' };
  }

  _isNearDockOrShore(x, z, info) {
    if (info.depth < 1.65) return true;
    // Near Vice Harbor promenade or Pier 1-4 (especially Pier 2 at z = -195)
    if (x >= 10 && x <= 146 && z >= -266 && z <= -128) {
      if (x <= 60) return true;
      for (const pz of [-168, -195, -222, -249]) {
        if (Math.abs(z - pz) <= 5.5) return true;
      }
    }
    // Near Causeway Island shoreline
    if (Math.hypot(x - 408, z + 310) <= 48) return true;
    // Near Canyon River banks
    if (info.zone === 'river') {
      const riverCenterX = -725 + Math.sin(z * 0.012) * 26;
      if (Math.abs(x - riverCenterX) > 13.5) return true;
    }
    return false;
  }

  /**
   * Safely clones character clothing materials per character instance and modulates sheen
   * without ever mutating shared scene materials or eye/glass clearcoat (kept at 1.0).
   */
  applyWetClothesSheen(ch, wetness) {
    if (!ch?.pivot) return;
    const w = THREE.MathUtils.clamp(wetness, 0, 1);

    if (!ch.pivot.userData.__wetMatCloned) {
      ch.pivot.userData.__wetMatCloned = true;
      ch.pivot.traverse((obj) => {
        if (!obj.isMesh || !obj.material) return;
        const label = `${obj.name || ''}`.toLowerCase();
        if (/eye|cornea|glass|lens|teeth|weapon|gun/.test(label)) return;
        obj.material = Array.isArray(obj.material)
          ? obj.material.map((m) => (m && m.clone ? m.clone() : m))
          : (obj.material.clone ? obj.material.clone() : obj.material);
      });
    }

    ch.pivot.traverse((obj) => {
      if (!obj.isMesh || !obj.material) return;
      const objLabel = `${obj.name || ''}`.toLowerCase();
      if (/eye|cornea|glass|lens|teeth|weapon|gun/.test(objLabel)) return;

      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        if (!mat || typeof mat.roughness !== 'number') continue;
        const matLabel = `${mat.name || ''}`.toLowerCase();
        if (mat.transparent || /eye|cornea|glass|lens|teeth|weapon|gun/.test(matLabel)) {
          continue;
        }
        if ((mat.metalness ?? 0) > 0.72) continue;

        if (!this._wetMaterialsCache.has(mat)) {
          this._wetMaterialsCache.set(mat, {
            baseRoughness: mat.roughness,
            baseClearcoat: mat.clearcoat ?? 0,
          });
        }
        const base = this._wetMaterialsCache.get(mat);
        mat.roughness = THREE.MathUtils.lerp(base.baseRoughness, Math.max(0.16, base.baseRoughness * 0.42), w);
        if ('clearcoat' in mat) {
          mat.clearcoat = THREE.MathUtils.lerp(base.baseClearcoat, Math.max(base.baseClearcoat, 0.55), w);
        }
      }
    });
  }

  _playSplashSound(intensity = 1.0) {
    if (typeof window === 'undefined') return;
    if (!this._audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) this._audioCtx = new Ctx();
    }
    const ctx = this._audioCtx;
    if (!ctx) return;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});

    const now = ctx.currentTime;
    const dur = 0.25;
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.34));
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(520, now);
    bp.frequency.exponentialRampToValueAtTime(1400, now + 0.14);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.22 * intensity, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(bp).connect(gain).connect(ctx.destination);
    src.start(now);
  }

  /**
   * Drives full 3D swimming & diving physics, oxygen, underwater fog, and smooth shore/pier climb-out.
   */
  updatePlayerSwimming(ch, dt, input, { camYaw, camPitch, camera, combat, bounds, obstacles, boxObstacles } = {}) {
    if (!ch?.pivot?.position) return false;

    const pos = ch.pivot.position;
    const info = this.getWaterInfoAt(pos.x, pos.z, pos.y);
    const wasSwimming = Boolean(ch.swimming);

    const shouldSwim = info.inWater && (wasSwimming ? info.depth > 0.62 : info.depth > 0.85);
    ch.swimming = shouldSwim;
    ch.inWater = info.inWater;

    if (typeof ch.oxygen !== 'number') ch.oxygen = 100;
    if (typeof ch.wetness !== 'number') ch.wetness = 0;

    if (!shouldSwim) {
      ch.oxygen = Math.min(100, ch.oxygen + dt * 32);
      const rainWet = this.weatherTime ? this.weatherTime.getWetness() * 0.45 : 0;
      const targetDry = Math.max(rainWet, info.inWater ? 0.65 : 0.0);
      if (ch.wetness > targetDry) {
        ch.wetness = Math.max(targetDry, ch.wetness - dt * 0.06);
      } else {
        ch.wetness = Math.min(targetDry, ch.wetness + dt * 0.35);
      }
      this.applyWetClothesSheen(ch, ch.wetness);
      this._updateUnderwaterVisuals(camera, info.surfaceY, false);
      if (this._hudEl) this._hudEl.style.display = 'none';
      return false;
    }

    if (!wasSwimming) {
      this._playSplashSound(1.0);
      ch.vy = Math.max(-2.5, ch.vy * 0.4);
    }

    ch.wetness = 1.0;
    this.applyWetClothesSheen(ch, 1.0);

    const { forward, right } = input.getMoveAxes();
    const sprinting = (input.isDown('ShiftLeft') || input.isDown('ShiftRight')) && (combat?.stamina ?? 100) > 4;
    const swimUp = input.isDown('Space');
    const diveDown = input.isDown('KeyC') || input.isDown('ControlLeft');

    const camForward = new THREE.Vector3(-Math.sin(camYaw), 0, -Math.cos(camYaw));
    const camRight = new THREE.Vector3(Math.cos(camYaw), 0, -Math.sin(camYaw));
    const moveDir = new THREE.Vector3()
      .addScaledVector(camForward, forward)
      .addScaledVector(camRight, right);

    const hasInput = moveDir.lengthSq() > 0.001;
    ch.isMoving = hasInput || swimUp || diveDown;
    if (hasInput) moveDir.normalize();

    const swimSpeed = sprinting ? 5.6 : 3.2;
    if (sprinting && hasInput && combat) {
      combat.stamina = Math.max(0, combat.stamina - 14 * dt);
    }

    const targetVx = hasInput ? moveDir.x * swimSpeed : 0;
    const targetVz = hasInput ? moveDir.z * swimSpeed : 0;
    ch.vel.x = THREE.MathUtils.lerp(ch.vel.x, targetVx, Math.min(1, dt * 5.2));
    ch.vel.z = THREE.MathUtils.lerp(ch.vel.z, targetVz, Math.min(1, dt * 5.2));
    ch.speed = Math.hypot(ch.vel.x, ch.vel.z);

    if (hasInput) {
      const targetYaw = Math.atan2(moveDir.x, moveDir.z);
      let diff = targetYaw - ch.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      ch.yaw += diff * Math.min(1, dt * 7.5);
    }

    const treadY = info.surfaceY - 1.24;
    const nearEdge = this._isNearDockOrShore(pos.x, pos.z, info);
    let targetVy = 0;

    if (diveDown) {
      targetVy = -2.9;
    } else if (swimUp) {
      if (nearEdge && pos.y >= treadY - 0.35) {
        targetVy = 3.8;
      } else if (pos.y < treadY) {
        targetVy = 3.4;
      } else {
        targetVy = 1.6;
      }
    } else if (pos.y < treadY - 0.08) {
      targetVy = hasInput ? THREE.MathUtils.clamp(-camPitch * 2.2, -1.6, 1.4) : 0.48;
    } else {
      targetVy = (treadY - pos.y) * 4.5 + Math.sin(this.elapsed * 2.8) * 0.18;
    }

    ch.vy = THREE.MathUtils.lerp(ch.vy, targetVy, Math.min(1, dt * 6.5));

    let nx = pos.x + ch.vel.x * dt;
    let nz = pos.z + ch.vel.z * dt;
    let ny = pos.y + ch.vy * dt;

    if (obstacles) {
      for (let i = 0; i < obstacles.length; i++) {
        const ob = obstacles[i];
        const dx = nx - ob.x;
        const dz = nz - ob.z;
        const minR = ob.radius + 0.38;
        const d2 = dx * dx + dz * dz;
        if (d2 < minR * minR && d2 > 0.0001) {
          const d = Math.sqrt(d2);
          const push = (minR - d) / d;
          nx += dx * push;
          nz += dz * push;
        }
      }
    }
    if (boxObstacles) {
      const charR = 0.38;
      for (let i = 0; i < boxObstacles.length; i++) {
        const b = boxObstacles[i];
        const cx = THREE.MathUtils.clamp(nx, b.minX, b.maxX);
        const cz = THREE.MathUtils.clamp(nz, b.minZ, b.maxZ);
        const dx = nx - cx;
        const dz = nz - cz;
        const d2 = dx * dx + dz * dz;
        if (d2 > 0 && d2 < charR * charR) {
          const d = Math.sqrt(d2);
          const push = (charR - d) / d;
          nx += dx * push;
          nz += dz * push;
        }
      }
    }

    if (bounds) {
      nx = THREE.MathUtils.clamp(nx, bounds.minX + 4, bounds.maxX - 4);
      nz = THREE.MathUtils.clamp(nz, bounds.minZ + 4, bounds.maxZ - 4);
    }

    const nextInfo = this.getWaterInfoAt(nx, nz, ny);
    const minBedY = (nextInfo.inWater ? nextInfo.bedY : info.bedY) + 0.12;
    const allowClimb = swimUp && (nearEdge || pos.y >= treadY - 0.35);
    const surfaceRef = nextInfo.inWater ? nextInfo.surfaceY : info.surfaceY;
    // Allow climbing out smoothly (up to surfaceY + 0.35 near shore/piers, or +0.68 onto Pier 2 at y=0.42)
    const climbCap = nearEdge ? 0.68 : 0.35;
    const maxSurfaceY = surfaceRef + (allowClimb ? climbCap : -0.62);
    ny = THREE.MathUtils.clamp(ny, minBedY, Math.max(minBedY + 0.2, maxSurfaceY));

    ch.grounded = ny <= minBedY + 0.06;
    pos.set(nx, ny, nz);
    ch.pivot.rotation.y = ch.yaw;

    const headY = ny + 1.48;
    const headSubmerged = headY < info.surfaceY;
    if (headSubmerged) {
      ch.oxygen = Math.max(0, ch.oxygen - 9.5 * dt);
      if (ch.oxygen <= 0 && combat) {
        combat.applyDamage(4.5 * dt);
      }
    } else {
      ch.oxygen = Math.min(100, ch.oxygen + 28.0 * dt);
    }

    if (this._hudEl && this._hudFillEl && this._hudLabelEl) {
      this._hudEl.style.display = 'block';
      this._hudFillEl.style.width = `${Math.round(ch.oxygen)}%`;
      this._hudFillEl.style.background =
        ch.oxygen < 25
          ? 'linear-gradient(90deg,#ff3b58,#ff7d47)'
          : 'linear-gradient(90deg,#2ad4ff,#7efce8)';
      this._hudLabelEl.textContent = headSubmerged
        ? `DIVING · O2 ${Math.round(ch.oxygen)}% · [SPACE] UP [C] DIVE`
        : `SWIMMING · [SPACE] UP/CLIMB [C] DIVE [SHIFT] SPRINT`;
    }

    this._updateUnderwaterVisuals(camera, info.surfaceY, true);

    return true;
  }

  _updateUnderwaterVisuals(camera, surfaceY, inWaterContext) {
    if (!camera) return;
    const camSubmerged = inWaterContext && camera.position.y < surfaceY - 0.05;
    const subDepth = camSubmerged ? Math.max(0, surfaceY - camera.position.y) : 0;

    if (this._underwaterShafts) {
      this._underwaterShafts.visible = camSubmerged;
      if (camSubmerged) {
        this._underwaterShafts.position.set(camera.position.x, surfaceY - 4.0, camera.position.z);
        this._underwaterShafts.rotation.y = this.elapsed * 0.08;
      }
    }

    const atmo = this.atmosphere || (typeof window !== 'undefined' ? window.__atmospherePipeline : null);
    if (atmo?.setUnderwaterState) {
      atmo.setUnderwaterState({
        active: camSubmerged,
        depth: subDepth,
        elapsed: this.elapsed,
      });
    }
  }

  update(dt, elapsed) {
    this.elapsed = elapsed;
    this.waterUniforms.uTime.value = elapsed;

    const wt = this.weatherTime || (typeof window !== 'undefined' ? window.__weatherTime : null);
    if (wt && this.atmosphere) {
      const st = wt.getState();
      this.waterUniforms.uStormFactor.value = st.weather === 'storm' ? 1.0 : st.weather === 'overcast' ? 0.45 : 0.0;
      this.waterUniforms.uNightFactor.value = st.nightFactor;
      if (this.atmosphere.skyUniforms) {
        this.waterUniforms.uSunDir.value.copy(this.atmosphere.skyUniforms.uSunDir.value);
        this.waterUniforms.uSkyHorizon.value.copy(this.atmosphere.skyUniforms.uHorizonColor.value);
        this.waterUniforms.uSkyZenith.value.copy(this.atmosphere.skyUniforms.uZenithColor.value);
      }
      if (this.atmosphere.sunLight) {
        this.waterUniforms.uSunColor.value.copy(this.atmosphere.sunLight.color);
        this.waterUniforms.uSunIntensity.value = this.atmosphere.sunLight.intensity;
      }
      if (this.scene.fog && !this.atmosphere._underwaterActive) {
        this.waterUniforms.uFogColor.value.copy(this.scene.fog.color);
        this.waterUniforms.uFogDensity.value = this.scene.fog.density;
      }
    } else if (this.atmosphere) {
      if (this.atmosphere.skyUniforms) {
        this.waterUniforms.uSunDir.value.copy(this.atmosphere.skyUniforms.uSunDir.value);
        this.waterUniforms.uSkyHorizon.value.copy(this.atmosphere.skyUniforms.uHorizonColor.value);
        this.waterUniforms.uSkyZenith.value.copy(this.atmosphere.skyUniforms.uZenithColor.value);
      }
      if (this.atmosphere.sunLight) {
        this.waterUniforms.uSunColor.value.copy(this.atmosphere.sunLight.color);
        this.waterUniforms.uSunIntensity.value = this.atmosphere.sunLight.intensity;
      }
      if (this.scene.fog && !this.atmosphere._underwaterActive) {
        this.waterUniforms.uFogColor.value.copy(this.scene.fog.color);
        this.waterUniforms.uFogDensity.value = this.scene.fog.density;
      }
    }
  }

  dispose() {
    if (this._underwaterShafts) {
      this._underwaterShafts.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) o.material.dispose();
      });
      this.scene.remove(this._underwaterShafts);
    }
    for (const m of this._attachedMaterials) {
      m.dispose();
    }
    this._attachedMaterials.clear();
    if (this._hudEl && this._hudEl.parentNode) {
      this._hudEl.parentNode.removeChild(this._hudEl);
    }
    if (this._audioCtx) {
      this._audioCtx.close().catch(() => {});
      this._audioCtx = null;
    }
  }
}
