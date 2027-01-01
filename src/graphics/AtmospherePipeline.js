import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { createVolumetricSky } from './VolumetricSkyShader.js';

const SKY_SUN_DIR = new THREE.Vector3(-0.68, 0.22, -0.7).normalize();
const LIGHT_DIR = new THREE.Vector3(-0.655, 0.34, -0.674).normalize();
const LIGHT_DISTANCE = 110;
const SHADOW_HALF_SIZE = 58;

const SHADOW_MAP_SIZE = { high: 2048, medium: 1024, low: 512 };
const BLOOM_STRENGTH = { high: 0.24, medium: 0.18, low: 0.12 };
const BLOOM_THRESHOLD = 1.28;
const QUALITY_MAX_DPR = { high: 1.1, medium: 0.85, low: 0.7 };

function normalizeQualityTier(q) {
  const s = String(q || 'high').toLowerCase();
  if (s === 'med' || s === 'medium') return 'medium';
  if (s === 'low') return 'low';
  return 'high';
}

function cosineStep(edge0, edge1, x) {
  const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return 0.5 - 0.5 * Math.cos(t * Math.PI);
}

const BloomPreClampShader = {
  name: 'ViceCityBloomPreClamp',
  uniforms: {
    tDiffuse: { value: null },
    uKnee: { value: 1.22 },
    uHeadroom: { value: 0.42 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uKnee;
    uniform float uHeadroom;
    varying vec2 vUv;

    void main() {
      vec4 src = texture2D(tDiffuse, vUv);
      vec3 col = max(src.rgb, vec3(0.0));
      float peak = max(col.r, max(col.g, col.b));
      if (peak > uKnee) {
        float excess = peak - uKnee;
        float compressed = uKnee + (excess / (1.0 + excess * 2.15)) * uHeadroom;
        col *= compressed / max(peak, 0.0001);
      }
      gl_FragColor = vec4(col, src.a);
    }
  `,
};

const GodRaysShader = {
  name: 'ViceCitySunsetGodRays',
  uniforms: {
    tDiffuse: { value: null },
    uSunScreen: { value: new THREE.Vector2(0.5, 0.5) },
    uIntensity: { value: 0.0 },
    uAspect: { value: 1.777 },
    uRayColor: { value: new THREE.Color('#ffbe7d') },
    uNightFactor: { value: 0.0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uSunScreen;
    uniform float uIntensity;
    uniform float uAspect;
    uniform vec3 uRayColor;
    uniform float uNightFactor;
    varying vec2 vUv;

    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      if (uIntensity <= 0.004) {
        gl_FragColor = base;
        return;
      }

      vec2 delta = uSunScreen - vUv;
      float radialDist = length(vec2(delta.x * uAspect, delta.y));
      float radialMask = smoothstep(1.18, 0.02, radialDist);

      if (radialMask <= 0.002) {
        gl_FragColor = base;
        return;
      }

      float shaft = 0.0;
      float decay = 1.0;
      const float STEP_SCALE = 0.68 / 10.0;

      for (int i = 1; i <= 10; i++) {
        vec2 sampleUv = clamp(vUv + delta * (float(i) * STEP_SCALE), vec2(0.001), vec2(0.999));
        // Explicit LOD avoids implicit derivative evaluation inside this loop,
        // which triggers ANGLE X3595 and extremely slow D3D shader compilation.
        vec3 s = max(textureLod(tDiffuse, sampleUv, 0.0).rgb, vec3(0.0));
        float lum = dot(s, vec3(0.2126, 0.7152, 0.0722));
        float warmBias = clamp((s.r - s.b * 0.45) * 0.85, 0.0, 1.0);
        float skyThresh = mix(0.46, 0.2, uNightFactor);
        float biasWeight = mix(0.45 + 0.55 * warmBias, 0.85, uNightFactor);
        float skyGap = smoothstep(skyThresh, skyThresh + 0.72, lum) * biasWeight;
        shaft += skyGap * decay;
        decay *= 0.86;
      }

      float baseLum = dot(max(base.rgb, vec3(0.0)), vec3(0.2126, 0.7152, 0.0722));
      float headroom = 1.0 - smoothstep(0.68, 1.28, baseLum);

      vec3 rays = uRayColor * (shaft * 0.082) * radialMask * uIntensity * 0.24 * headroom;

      gl_FragColor = vec4(base.rgb + rays, base.a);
    }
  `,
};

const FilmGradeShader = {
  name: 'ViceCityFilmGrade',
  uniforms: {
    tDiffuse: { value: null },
    uShadowTint: { value: new THREE.Vector3(0.94, 0.99, 1.06) },
    uHighlightTint: { value: new THREE.Vector3(1.04, 1.01, 0.95) },
    uSaturation: { value: 1.04 },
    uContrast: { value: 1.03 },
    uVignette: { value: 0.22 },
    uSpeedVignette: { value: 0.0 },
    uUnderwaterMix: { value: 0.0 },
    uAerialHazeColor: { value: new THREE.Color('#9cb9cc') },
    uAerialHazeStrength: { value: 0.09 },
    uSunScreen: { value: new THREE.Vector2(0.5, 0.5) },
    uTime: { value: 0.0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec3 uShadowTint;
    uniform vec3 uHighlightTint;
    uniform float uSaturation;
    uniform float uContrast;
    uniform float uVignette;
    uniform float uSpeedVignette;
    uniform float uUnderwaterMix;
    uniform vec3 uAerialHazeColor;
    uniform float uAerialHazeStrength;
    uniform vec2 uSunScreen;
    uniform float uTime;
    varying vec2 vUv;

    void main() {
      vec2 uv = vUv;
      if (uUnderwaterMix > 0.01) {
        uv.x += sin(uv.y * 18.0 + uTime * 2.8) * 0.0028 * uUnderwaterMix;
        uv.y += cos(uv.x * 16.0 + uTime * 2.4) * 0.0022 * uUnderwaterMix;
      }

      vec4 src = texture2D(tDiffuse, uv);
      vec3 col = max(src.rgb, vec3(0.0));
      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));

      col *= mix(vec3(1.0), uShadowTint, 1.0 - smoothstep(0.02, 0.34, lum));
      col *= mix(vec3(1.0), uHighlightTint, smoothstep(0.32, 1.15, lum));

      if (uAerialHazeStrength > 0.005 && uUnderwaterMix < 0.05) {
        float horizonBand = smoothstep(0.08, 0.52, vUv.y) * smoothstep(0.88, 0.42, vUv.y);
        float sunProx = smoothstep(0.92, 0.1, length(vUv - uSunScreen));
        float hazeAmt = horizonBand * (0.35 + 0.65 * sunProx) * uAerialHazeStrength;
        col = mix(col, max(col, uAerialHazeColor * 0.86), hazeAmt * (1.0 - smoothstep(0.42, 1.08, lum)));
      }

      float graded = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = max(mix(vec3(graded), col, uSaturation), vec3(0.0));
      col = pow(max(col / 0.18, vec3(1e-4)), vec3(uContrast)) * 0.18;

      if (uUnderwaterMix > 0.01) {
        vec3 deepAqua = vec3(0.03, 0.24, 0.38);
        col = mix(col, col * vec3(0.45, 0.92, 1.15) + deepAqua * 0.14, uUnderwaterMix);
      }

      float centerDist = length(vUv - 0.5);
      float edge = smoothstep(0.35, 0.82, centerDist);
      float speedEdge = smoothstep(0.26, 0.84, centerDist);
      float totalVignette = edge * (uVignette + uUnderwaterMix * 0.18) + speedEdge * clamp(uSpeedVignette, 0.0, 1.0) * 0.24;
      col *= 1.0 - clamp(totalVignette, 0.0, 0.68);

      gl_FragColor = vec4(col, src.a);
    }
  `,
};

/**
 * Grounded Leonida / GTA 6 Atmosphere & Post-Processing Pipeline:
 * - Authentic warm 3800K-4300K coastal sunlight + cool sky-blue hemisphere shadow bounce
 * - Smooth uSunScreen fading when looking away or when godRaysPass is disabled
 * - Subtle peripheral optical speed-vignette uniform support during sprinting (`setSpeedVignette`)
 * - Dynamic time-of-day PMREM cubemap rebaking with neutral warm ground & tropical sky reflections
 * - Clean scene.environment & scene light teardown in `dispose()`
 */
export class AtmospherePipeline {
  constructor(renderer, scene, camera, { quality = 'high' } = {}) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.quality = normalizeQualityTier(quality);

    this.envRenderTarget = null;
    this._pmremGenerator = null;
    this._envScene = null;
    this._envSky = null;
    this._bounceWest = null;
    this._bounceEast = null;
    this._bounceNorth = null;
    this._bounceGround = null;

    this._lastBakedSunY = 999;
    this._lastBakedNight = -1;
    this._lastBakedStorm = -1;
    this._lastBakedHorizon = new THREE.Color('#000000');
    this._lastBakeTime = -999;
    this._elapsedNow = 0;

    this.composer = null;
    this.clampPass = null;
    this.bloomPass = null;
    this.godRaysPass = null;
    this.gradePass = null;
    this.outputPass = null;
    this.renderTarget = null;
    this.volumetricSky = null;
    this.skyMesh = null;
    this.sunLight = null;
    this.rimLight = null;
    this.hemiLight = null;
    this.skyUniforms = null;

    this._activeSunDir = SKY_SUN_DIR.clone();
    this._activeMoonDir = SKY_SUN_DIR.clone().negate();
    this._activeKeyDir = LIGHT_DIR.clone();
    this._godRayMult = 1.0;
    this._nightFactor = 0.0;
    this._stormFactor = 0.0;
    this._speedVignetteTarget = 0.0;
    this._speedVignetteCurrent = 0.0;

    this._atmoFogColor = new THREE.Color('#9cb8cc');
    this._atmoFogDensity = 0.0028;
    this._underwaterActive = false;
    this._underwaterDepth = 0;

    this._sunWorld = new THREE.Vector3();
    this._sunProjected = new THREE.Vector3();
    this._sunScreenSmoothed = new THREE.Vector2(0.5, 0.5);
    this._sunScreenTarget = new THREE.Vector2(0.5, 0.5);
    this._camForward = new THREE.Vector3();
    this._shadowRight = new THREE.Vector3();
    this._shadowUp = new THREE.Vector3();
    this._shadowFocus = new THREE.Vector3();
    this._worldUp = new THREE.Vector3(0, 1, 0);
    this._tmpColor = new THREE.Color();

    this._initRendererSettings();
    this._buildSkyAndPMREM();
    this._buildLights();
    this._buildFog();
    this._buildComposer();

    if (typeof window !== 'undefined') {
      window.__atmospherePipeline = this;
    }
  }

  _initRendererSettings() {
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type =
      Number(THREE.REVISION) >= 182 ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
  }

  _buildSkyAndPMREM() {
    this.volumetricSky = createVolumetricSky(this.quality);
    this.skyMesh = this.volumetricSky.mesh;
    this.skyUniforms = this.volumetricSky.uniforms;
    this.scene.add(this.skyMesh);

    this._pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this._pmremGenerator.compileEquirectangularShader?.();

    this._envScene = new THREE.Scene();
    this._envSky = createVolumetricSky('low');
    this._envSky.uniforms.uSunDiscStrength.value = 0;
    this._envSky.uniforms.uCloudSteps.value = 0;
    this._envSky.mesh.scale.setScalar(80);
    this._envScene.add(this._envSky.mesh);

    const makeBounce = (w, h, px, py, pz) => {
      const mat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(0.5, 0.5, 0.5),
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
      mesh.position.set(px, py, pz);
      mesh.lookAt(0, 0, 0);
      this._envScene.add(mesh);
      return mesh;
    };

    this._bounceWest = makeBounce(18, 8, -14, 4, 0);
    this._bounceEast = makeBounce(18, 8, 14, 3, -8);
    this._bounceNorth = makeBounce(16, 6, -8, 6, -15);
    this._bounceGround = makeBounce(28, 28, 0, -9, 0);

    this.forcePMREMBake();
  }

  forcePMREMBake() {
    if (!this._pmremGenerator || !this._envScene || !this._envSky || !this.skyUniforms) return;

    const src = this.skyUniforms;
    const dst = this._envSky.uniforms;
    dst.uSunDir.value.copy(src.uSunDir.value);
    dst.uMoonDir.value.copy(src.uMoonDir.value);
    dst.uZenithColor.value.copy(src.uZenithColor.value);
    dst.uMidColor.value.copy(src.uMidColor.value);
    dst.uHorizonColor.value.copy(src.uHorizonColor.value);
    dst.uSunGlowColor.value.copy(src.uSunGlowColor.value);
    dst.uOceanBounce.value.copy(src.uOceanBounce.value);
    dst.uFogHorizonColor.value.copy(src.uFogHorizonColor.value);
    dst.uNightFactor.value = src.uNightFactor.value;
    dst.uStormFactor.value = src.uStormFactor.value;
    dst.uCloudCoverage.value = src.uCloudCoverage.value;
    dst.uSunDiscStrength.value = 0;
    dst.uCloudSteps.value = 0;

    const night = src.uNightFactor.value;
    const storm = src.uStormFactor.value;

    this._bounceWest.material.color
      .copy(src.uHorizonColor.value)
      .lerp(this._tmpColor.set('#2c4d7a'), night * 0.78)
      .lerp(this._tmpColor.set('#4c5766'), storm * 0.75)
      .multiplyScalar(0.78 - night * 0.36);

    this._bounceEast.material.color
      .copy(src.uOceanBounce.value)
      .lerp(this._tmpColor.set('#5ab0d4'), (1.0 - night) * (1.0 - storm) * 0.5)
      .lerp(this._tmpColor.set('#1d4b6e'), night * 0.5)
      .multiplyScalar(0.88 - night * 0.34);

    this._bounceNorth.material.color
      .copy(src.uSunGlowColor.value)
      .lerp(src.uZenithColor.value, night * 0.78)
      .lerp(this._tmpColor.set('#5d6878'), storm * 0.76)
      .multiplyScalar(0.82 - night * 0.42);

    this._bounceGround.material.color
      .set('#484744')
      .lerp(this._tmpColor.set('#141b26'), night * 0.85)
      .lerp(this._tmpColor.set('#2a3038'), storm * 0.65)
      .multiplyScalar(0.65);

    const prevTarget = this.envRenderTarget;
    const nextTarget = this._pmremGenerator.fromScene(this._envScene, 0.025, 0.1, 200);
    this.envRenderTarget = nextTarget;
    this.scene.environment = nextTarget.texture;
    if (prevTarget && prevTarget !== nextTarget) {
      prevTarget.dispose();
    }

    this._lastBakedSunY = src.uSunDir.value.y;
    this._lastBakedNight = night;
    this._lastBakedStorm = storm;
    this._lastBakedHorizon.copy(src.uHorizonColor.value);
    this._lastBakeTime = this._elapsedNow;
  }

  _maybeRebakePMREM() {
    if (!this.skyUniforms) return;
    const timeSince = this._elapsedNow - this._lastBakeTime;
    if (timeSince < 1.15) return;

    const u = this.skyUniforms;
    const dSunY = Math.abs(u.uSunDir.value.y - this._lastBakedSunY);
    const dNight = Math.abs(u.uNightFactor.value - this._lastBakedNight);
    const dStorm = Math.abs(u.uStormFactor.value - this._lastBakedStorm);
    const dCol =
      Math.abs(u.uHorizonColor.value.r - this._lastBakedHorizon.r) +
      Math.abs(u.uHorizonColor.value.g - this._lastBakedHorizon.g) +
      Math.abs(u.uHorizonColor.value.b - this._lastBakedHorizon.b);

    if (dSunY > 0.045 || dNight > 0.055 || dStorm > 0.07 || dCol > 0.12) {
      this.forcePMREMBake();
    }
  }

  _buildLights() {
    this.sunLight = new THREE.DirectionalLight('#ffbe7d', 3.15);
    this.sunLight.position.copy(LIGHT_DIR).multiplyScalar(LIGHT_DISTANCE);
    this.sunLight.castShadow = true;
    const mapSize = SHADOW_MAP_SIZE[this.quality] ?? SHADOW_MAP_SIZE.high;
    this.sunLight.shadow.mapSize.set(mapSize, mapSize);
    this.sunLight.shadow.camera.near = 1;
    this.sunLight.shadow.camera.far = 260;
    this.sunLight.shadow.camera.left = -SHADOW_HALF_SIZE;
    this.sunLight.shadow.camera.right = SHADOW_HALF_SIZE;
    this.sunLight.shadow.camera.top = SHADOW_HALF_SIZE;
    this.sunLight.shadow.camera.bottom = -SHADOW_HALF_SIZE;
    this._calibrateShadowBias(mapSize);
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.hemiLight = new THREE.HemisphereLight('#6ca8e0', '#383d46', 1.25);
    this.scene.add(this.hemiLight);

    this.rimLight = new THREE.DirectionalLight('#84d4f2', 0.36);
    this.rimLight.position.set(60, 28, 36);
    this.scene.add(this.rimLight);
  }

  _calibrateShadowBias(mapSize) {
    const texel = (SHADOW_HALF_SIZE * 2) / mapSize;
    this.sunLight.shadow.bias = -0.00015;
    this.sunLight.shadow.normalBias = texel * 0.8;
  }

  _buildFog() {
    this.scene.fog = new THREE.FogExp2('#9cb8cc', 0.0028);
  }

  _buildComposer() {
    const size = this.renderer.getSize(new THREE.Vector2());
    const w = Math.max(1, size.x);
    const h = Math.max(1, size.y);

    this.renderTarget = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      samples: 0,
    });

    this.composer = new EffectComposer(this.renderer, this.renderTarget);
    this.composer.addPass(new RenderPass(this.scene, this.camera));

    this.clampPass = new ShaderPass(BloomPreClampShader);
    this.composer.addPass(this.clampPass);

    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(w, h),
      BLOOM_STRENGTH[this.quality] ?? BLOOM_STRENGTH.high,
      0.38,
      BLOOM_THRESHOLD
    );
    this.bloomPass.enabled = this.quality !== 'low';
    this.composer.addPass(this.bloomPass);

    this.godRaysPass = new ShaderPass(GodRaysShader);
    this.godRaysPass.uniforms.uAspect.value = w / h;
    this.godRaysPass.enabled = this.quality !== 'low';
    this.composer.addPass(this.godRaysPass);

    this.gradePass = new ShaderPass(FilmGradeShader);
    this.composer.addPass(this.gradePass);

    this.outputPass = new OutputPass();
    this.composer.addPass(this.outputPass);
  }

  setUnderwaterState({ active = false, depth = 0, elapsed = 0 } = {}) {
    this._underwaterActive = Boolean(active);
    this._underwaterDepth = Math.max(0, depth);
    if (this.gradePass) {
      this.gradePass.uniforms.uUnderwaterMix.value = active
        ? THREE.MathUtils.clamp(0.45 + depth * 0.2, 0.45, 0.88)
        : 0.0;
      this.gradePass.uniforms.uTime.value = elapsed;
    }
    if (this.scene.fog) {
      if (this._underwaterActive) {
        const deepMix = THREE.MathUtils.clamp(this._underwaterDepth / 3.2, 0, 1);
        this.scene.fog.color.set('#0a5272').lerp(new THREE.Color('#04223d'), deepMix);
        this.scene.fog.density = 0.048 + deepMix * 0.032;
      } else {
        this.scene.fog.color.copy(this._atmoFogColor);
        this.scene.fog.density = this._atmoFogDensity;
      }
    }
  }

  /**
   * Sets the peripheral optical sprint speed-vignette (0..1), smoothly damped per frame.
   */
  setSpeedVignette(amount = 0) {
    this._speedVignetteTarget = THREE.MathUtils.clamp(Number(amount) || 0, 0, 1);
  }

  applyEnvironmentState(state) {
    if (!state) return;

    if (state.sunDir) this._activeSunDir.copy(state.sunDir).normalize();
    if (state.moonDir) this._activeMoonDir.copy(state.moonDir).normalize();
    if (state.keyDir) this._activeKeyDir.copy(state.keyDir).normalize();

    this._godRayMult = state.godRayMult ?? 1.0;
    this._nightFactor = state.nightFactor ?? 0.0;
    this._stormFactor = state.stormFactor ?? 0.0;

    if (this.skyUniforms) {
      this.skyUniforms.uSunDir.value.copy(this._activeSunDir);
      this.skyUniforms.uMoonDir.value.copy(this._activeMoonDir);
      this.skyUniforms.uZenithColor.value.copy(state.zenithColor);
      this.skyUniforms.uMidColor.value.copy(state.midColor);
      this.skyUniforms.uHorizonColor.value.copy(state.horizonColor);
      this.skyUniforms.uSunGlowColor.value.copy(state.sunGlowColor);
      this.skyUniforms.uOceanBounce.value.copy(state.oceanBounceColor);
      this.skyUniforms.uFogHorizonColor.value.copy(state.fogColor);
      this.skyUniforms.uCloudCoverage.value = state.cloudCoverage ?? 0.3;
      this.skyUniforms.uStormFactor.value = this._stormFactor;
      this.skyUniforms.uNightFactor.value = this._nightFactor;
      this.skyUniforms.uLightningFlash.value = state.lightningFlash ?? 0.0;
      if (state.windSpeed !== undefined) {
        this.skyUniforms.uWindSpeed.value = state.windSpeed;
      }
    }

    if (this.sunLight) {
      this.sunLight.color.copy(state.sunColor);
      this.sunLight.intensity = state.sunIntensity;
    }
    if (this.hemiLight) {
      this.hemiLight.color.copy(state.hemiSkyColor);
      this.hemiLight.groundColor.copy(state.hemiGroundColor);
      this.hemiLight.intensity = state.hemiIntensity;
    }
    if (this.rimLight) {
      this.rimLight.color.copy(state.rimColor);
      this.rimLight.intensity = state.rimIntensity;
    }

    this._atmoFogColor.copy(state.fogColor);
    this._atmoFogDensity = state.fogDensity;

    if (this.scene.fog && !this._underwaterActive) {
      this.scene.fog.color.copy(this._atmoFogColor);
      this.scene.fog.density = this._atmoFogDensity;
    }
    if (state.exposure !== undefined) {
      this.renderer.toneMappingExposure = state.exposure;
    }
    if (state.envIntensity !== undefined) {
      this.scene.environmentIntensity = state.envIntensity;
    }
    if (this.godRaysPass) {
      if (state.rayColor) {
        this.godRaysPass.uniforms.uRayColor.value.copy(state.rayColor);
      }
      this.godRaysPass.uniforms.uNightFactor.value = this._nightFactor;
    }
    if (this.gradePass) {
      const goldenElev =
        cosineStep(-0.04, 0.32, this._activeSunDir.y) *
        (1.0 - cosineStep(0.32, 0.72, this._activeSunDir.y));
      this.gradePass.uniforms.uAerialHazeColor.value
        .copy(state.fogColor)
        .lerp(state.horizonColor, 0.38);
      this.gradePass.uniforms.uAerialHazeStrength.value =
        (0.04 + goldenElev * 0.1 + this._stormFactor * 0.06) * (1.0 - this._nightFactor * 0.75);
    }

    this._maybeRebakePMREM();
  }

  setQuality(quality) {
    const q = normalizeQualityTier(quality);
    this.quality = q;
    const cap = QUALITY_MAX_DPR[q] ?? 1.0;
    const dpr = Math.min(window.devicePixelRatio || 1, cap);
    this.renderer.setPixelRatio(dpr);

    this.volumetricSky?.setQuality(q);

    if (this.bloomPass) {
      this.bloomPass.enabled = q !== 'low';
      this.bloomPass.strength = BLOOM_STRENGTH[q] ?? BLOOM_STRENGTH.low;
      this.bloomPass.threshold = BLOOM_THRESHOLD;
    }
    if (this.clampPass) {
      this.clampPass.enabled = q !== 'low';
    }
    if (this.godRaysPass) {
      this.godRaysPass.enabled = q !== 'low';
    }
    const mapSize = SHADOW_MAP_SIZE[q] ?? SHADOW_MAP_SIZE.low;
    if (this.sunLight && this.sunLight.shadow.mapSize.x !== mapSize) {
      this.sunLight.shadow.mapSize.set(mapSize, mapSize);
      this.sunLight.shadow.map?.dispose();
      this.sunLight.shadow.map = null;
      this._calibrateShadowBias(mapSize);
    }
    this.resize(window.innerWidth, window.innerHeight);
    this.forcePMREMBake();
  }

  update(elapsed, focusPos, sprintAmount = null) {
    const prevElapsed = this._elapsedNow;
    const dt = Math.min(Math.max(elapsed - prevElapsed, 0.001), 0.1);
    this._elapsedNow = elapsed;

    if (sprintAmount !== null && sprintAmount !== undefined) {
      this.setSpeedVignette(sprintAmount);
    }

    if (this.skyUniforms) {
      this.skyUniforms.uTime.value = elapsed;
    }
    if (focusPos && this.sunLight) {
      this._followShadow(focusPos);
    }
    if (this.skyMesh) {
      if (this.camera && this.camera.position) {
        this.skyMesh.position.copy(this.camera.position);
        this.skyMesh.scale.setScalar(Math.max(100, this.camera.far * 0.85));
      } else if (focusPos) {
        this.skyMesh.position.set(focusPos.x, focusPos.y || 0, focusPos.z);
      }
    }

    // Smooth optical sprint speed-vignette
    if (this.gradePass) {
      const vigRate = 1.0 - Math.exp(-dt * 10.0);
      this._speedVignetteCurrent = THREE.MathUtils.lerp(
        this._speedVignetteCurrent,
        this._speedVignetteTarget,
        vigRate
      );
      this.gradePass.uniforms.uSpeedVignette.value = this._speedVignetteCurrent;
    }

    // Smoothly project and fade uSunScreen when looking away or when godRaysPass is off
    const raysEnabled = Boolean(this.godRaysPass && this.godRaysPass.enabled);
    const sunFade = cosineStep(-0.05, 0.11, this._activeSunDir.y);
    const moonFade = cosineStep(-0.05, 0.12, this._activeMoonDir.y) * (1.0 - sunFade);
    const useSun = sunFade >= moonFade;
    const activeDisc = useSun ? this._activeSunDir : this._activeMoonDir;
    const discFade = useSun ? sunFade : moonFade * 0.42;

    this._camForward.set(0, 0, -1).applyQuaternion(this.camera.quaternion);
    const facing = Math.max(0, this._camForward.dot(activeDisc));
    const facingBlend = THREE.MathUtils.smoothstep(facing, 0.0, 0.25);

    if (raysEnabled && facing > 0.005 && discFade > 0.005 && !this._underwaterActive) {
      this._sunWorld.copy(this.camera.position).addScaledVector(activeDisc, 500);
      this._sunProjected.copy(this._sunWorld).project(this.camera);
      const rawX = THREE.MathUtils.clamp(this._sunProjected.x * 0.5 + 0.5, -0.35, 1.35);
      const rawY = THREE.MathUtils.clamp(this._sunProjected.y * 0.5 + 0.5, -0.35, 1.35);
      this._sunScreenTarget.set(
        THREE.MathUtils.lerp(0.5, rawX, facingBlend),
        THREE.MathUtils.lerp(0.5, rawY, facingBlend)
      );

      const strengthScale = this.quality === 'medium' ? 0.72 : 1.0;
      const targetIntensity =
        Math.pow(facing, 1.35) * facingBlend * strengthScale * this._godRayMult * discFade;
      this.godRaysPass.uniforms.uIntensity.value = THREE.MathUtils.lerp(
        this.godRaysPass.uniforms.uIntensity.value,
        targetIntensity,
        1.0 - Math.exp(-dt * 12.0)
      );
    } else {
      this._sunScreenTarget.set(0.5, 0.5);
      if (this.godRaysPass) {
        this.godRaysPass.uniforms.uIntensity.value = THREE.MathUtils.lerp(
          this.godRaysPass.uniforms.uIntensity.value,
          0.0,
          1.0 - Math.exp(-dt * 10.0)
        );
        if (this.godRaysPass.uniforms.uIntensity.value < 0.001) {
          this.godRaysPass.uniforms.uIntensity.value = 0.0;
        }
      }
    }

    const screenBlend = 1.0 - Math.exp(-dt * 12.0);
    this._sunScreenSmoothed.lerp(this._sunScreenTarget, screenBlend);
    if (this.godRaysPass) {
      this.godRaysPass.uniforms.uSunScreen.value.copy(this._sunScreenSmoothed);
    }
    if (this.gradePass) {
      this.gradePass.uniforms.uSunScreen.value.copy(this._sunScreenSmoothed);
    }
  }

  _followShadow(focusPos) {
    const dir = this._activeKeyDir;
    const texel = (SHADOW_HALF_SIZE * 2) / this.sunLight.shadow.mapSize.x;
    const right = this._shadowRight.copy(this._worldUp).cross(dir);
    if (right.lengthSq() < 1e-5) {
      right.set(1, 0, 0);
    } else {
      right.normalize();
    }
    const up = this._shadowUp.crossVectors(dir, right);
    const focus = this._shadowFocus.set(focusPos.x, focusPos.y || 0, focusPos.z);

    const target = this.sunLight.target.position
      .copy(right)
      .multiplyScalar(Math.round(focus.dot(right) / texel) * texel)
      .addScaledVector(up, Math.round(focus.dot(up) / texel) * texel)
      .addScaledVector(dir, focus.dot(dir));

    this.sunLight.position.copy(target).addScaledVector(dir, LIGHT_DISTANCE);
    this.sunLight.target.updateMatrixWorld();
  }

  resize(width, height) {
    const w = Math.max(1, width);
    const h = Math.max(1, height);
    const dpr = this.renderer.getPixelRatio();
    if (this.godRaysPass) {
      this.godRaysPass.uniforms.uAspect.value = w / h;
    }
    if (this.composer) {
      this.composer.setPixelRatio(dpr);
      this.composer.setSize(w, h);
    }
  }

  render() {
    if (this.composer && this.quality === 'high') {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  dispose() {
    if (this.scene) {
      if (this.scene.environment === this.envRenderTarget?.texture) {
        this.scene.environment = null;
      }
      if (this.skyMesh) this.scene.remove(this.skyMesh);
      if (this.sunLight) {
        this.scene.remove(this.sunLight);
        if (this.sunLight.target) this.scene.remove(this.sunLight.target);
      }
      if (this.hemiLight) this.scene.remove(this.hemiLight);
      if (this.rimLight) this.scene.remove(this.rimLight);
    }

    this.envRenderTarget?.dispose();
    this.envRenderTarget = null;
    this._pmremGenerator?.dispose();
    this._envSky?.dispose();
    for (const b of [this._bounceWest, this._bounceEast, this._bounceNorth, this._bounceGround]) {
      if (b) {
        b.geometry.dispose();
        b.material.dispose();
      }
    }
    this.renderTarget?.dispose();
    this.clampPass?.dispose();
    this.bloomPass?.dispose();
    this.godRaysPass?.dispose();
    this.gradePass?.dispose();
    this.outputPass?.dispose();
    this.composer?.dispose();
    this.sunLight?.shadow.map?.dispose();
    this.sunLight?.dispose?.();
    this.hemiLight?.dispose?.();
    this.rimLight?.dispose?.();
    this.volumetricSky?.dispose();
  }
}
