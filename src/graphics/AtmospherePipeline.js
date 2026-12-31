
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { createVolumetricSky } from './VolumetricSkyShader.js';

/** Low sun over the north-west end of the strip (about 8 degrees of elevation). */
const SKY_SUN_DIR = new THREE.Vector3(-0.68, 0.145, -0.72).normalize();
/** Key light: same compass bearing, lifted to about 17 degrees so streets are not fully shadowed. */
const LIGHT_DIR = new THREE.Vector3(-0.655, 0.292, -0.697).normalize();
const LIGHT_DISTANCE = 110;
const SHADOW_HALF_SIZE = 58;

const SHADOW_MAP_SIZE = { high: 2048, medium: 1024, low: 512 };
const BLOOM_STRENGTH = { high: 0.28, medium: 0.2, low: 0.14 };
const BLOOM_THRESHOLD = 1.22;
const QUALITY_MAX_DPR = { high: 1.25, medium: 1.0, low: 0.85 };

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

/**
 * Hue-preserving HDR pre-bloom knee clamp: compresses extreme emissive & specular
 * spikes before UnrealBloomPass so bright buildings, headlights, and wet asphalt
 * never blow out into harsh white glare while keeping 50-60 FPS.
 */
const BloomPreClampShader = {
  name: 'ViceCityBloomPreClamp',
  uniforms: {
    tDiffuse: { value: null },
    uKnee: { value: 1.18 },
    uHeadroom: { value: 0.44 },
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
        float compressed = uKnee + (excess / (1.0 + excess * 1.95)) * uHeadroom;
        col *= compressed / max(peak, 0.0001);
      }
      gl_FragColor = vec4(col, src.a);
    }
  `,
};

/**
 * Fast 12-tap screen-space crepuscular volumetric god-ray shader: samples bright sky
 * gaps radially toward the active sun or moon disc so skyscrapers, palms, and mountain
 * pines cast volumetric shafts with zero extra geometry passes and zero white blowout.
 */
const GodRaysShader = {
  name: 'ViceCitySunsetGodRays',
  uniforms: {
    tDiffuse: { value: null },
    uSunScreen: { value: new THREE.Vector2(0.5, 0.5) },
    uIntensity: { value: 0.0 },
    uAspect: { value: 1.777 },
    uRayColor: { value: new THREE.Color('#ff9947') },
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
      if (uIntensity <= 0.005) {
        gl_FragColor = base;
        return;
      }

      vec2 delta = uSunScreen - vUv;
      float radialDist = length(vec2(delta.x * uAspect, delta.y));
      float radialMask = smoothstep(1.22, 0.02, radialDist);

      if (radialMask <= 0.002) {
        gl_FragColor = base;
        return;
      }

      float shaft = 0.0;
      float decay = 1.0;
      const float STEP_SCALE = 0.7 / 12.0;

      for (int i = 1; i <= 12; i++) {
        vec2 sampleUv = clamp(vUv + delta * (float(i) * STEP_SCALE), vec2(0.001), vec2(0.999));
        vec3 s = max(texture2D(tDiffuse, sampleUv).rgb, vec3(0.0));
        float lum = dot(s, vec3(0.2126, 0.7152, 0.0722));
        float warmBias = clamp((s.r - s.b * 0.45) * 0.9, 0.0, 1.0);
        float skyThresh = mix(0.45, 0.18, uNightFactor);
        float biasWeight = mix(0.45 + 0.55 * warmBias, 0.85, uNightFactor);
        float skyGap = smoothstep(skyThresh, skyThresh + 0.75, lum) * biasWeight;
        shaft += skyGap * decay;
        decay *= 0.87;
      }

      float baseLum = dot(max(base.rgb, vec3(0.0)), vec3(0.2126, 0.7152, 0.0722));
      float headroom = 1.0 - smoothstep(0.72, 1.4, baseLum);

      vec3 rays = uRayColor * (shaft * 0.088) * radialMask * uIntensity * 0.25 * headroom;

      gl_FragColor = vec4(base.rgb + rays, base.a);
    }
  `,
};

/**
 * Linear HDR split-tone (teal shadows, amber highlights), golden-hour aerial perspective
 * horizon glow, gentle contrast, vignette & underwater tint.
 */
const FilmGradeShader = {
  name: 'ViceCityFilmGrade',
  uniforms: {
    tDiffuse: { value: null },
    uShadowTint: { value: new THREE.Vector3(0.9, 1.0, 1.14) },
    uHighlightTint: { value: new THREE.Vector3(1.08, 1.0, 0.9) },
    uSaturation: { value: 1.07 },
    uContrast: { value: 1.05 },
    uVignette: { value: 0.3 },
    uUnderwaterMix: { value: 0.0 },
    uAerialHazeColor: { value: new THREE.Color('#c87654') },
    uAerialHazeStrength: { value: 0.12 },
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

      col *= mix(vec3(1.0), uShadowTint, 1.0 - smoothstep(0.02, 0.35, lum));
      col *= mix(vec3(1.0), uHighlightTint, smoothstep(0.3, 1.2, lum));

      // Subtle golden-hour aerial perspective veil near horizon & sun azimuth
      if (uAerialHazeStrength > 0.005 && uUnderwaterMix < 0.05) {
        float horizonBand = smoothstep(0.06, 0.54, vUv.y) * smoothstep(0.92, 0.44, vUv.y);
        float sunProx = smoothstep(0.95, 0.08, length(vUv - uSunScreen));
        float hazeAmt = horizonBand * (0.35 + 0.65 * sunProx) * uAerialHazeStrength;
        col = mix(col, max(col, uAerialHazeColor * 0.85), hazeAmt * (1.0 - smoothstep(0.45, 1.15, lum)));
      }

      float graded = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = max(mix(vec3(graded), col, uSaturation), vec3(0.0));
      col = pow(max(col / 0.18, vec3(1e-4)), vec3(uContrast)) * 0.18;

      if (uUnderwaterMix > 0.01) {
        vec3 deepAqua = vec3(0.03, 0.24, 0.38);
        col = mix(col, col * vec3(0.45, 0.92, 1.15) + deepAqua * 0.14, uUnderwaterMix);
      }

      float edge = smoothstep(0.32, 0.78, length(vUv - 0.5));
      col *= 1.0 - edge * (uVignette + uUnderwaterMix * 0.18);

      gl_FragColor = vec4(col, src.a);
    }
  `,
};

/**
 * Vice City 24-hour dynamic sky with raymarched volumetric clouds, twinkling starfield,
 * orbital sun & moon discs, smooth cosine-blended dusk/dawn shadows & god-rays,
 * golden-hour aerial perspective haze, PMREM reflections, distance/dive fog, and clamped bloom.
 */
export class AtmospherePipeline {
  constructor(renderer, scene, camera, { quality = 'high' } = {}) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.quality = normalizeQualityTier(quality);

    this.envRenderTarget = null;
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

    this._atmoFogColor = new THREE.Color('#5a3050');
    this._atmoFogDensity = 0.0042;
    this._underwaterActive = false;
    this._underwaterDepth = 0;

    this._sunWorld = new THREE.Vector3();
    this._sunProjected = new THREE.Vector3();
    this._moonProjected = new THREE.Vector3();
    this._camForward = new THREE.Vector3();
    this._shadowRight = new THREE.Vector3();
    this._shadowUp = new THREE.Vector3();
    this._shadowFocus = new THREE.Vector3();
    this._worldUp = new THREE.Vector3(0, 1, 0);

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
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type =
      Number(THREE.REVISION) >= 182 ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
  }

  _buildSkyAndPMREM() {
    this.volumetricSky = createVolumetricSky(this.quality);
    this.skyMesh = this.volumetricSky.mesh;
    this.skyUniforms = this.volumetricSky.uniforms;

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envScene = new THREE.Scene();
    this.skyUniforms.uSunDiscStrength.value = 0;
    envScene.add(this.skyMesh);

    const bouncePink = new THREE.Mesh(
      new THREE.PlaneGeometry(18, 8),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.3, 0.7), side: THREE.DoubleSide })
    );
    bouncePink.position.set(-14, 4, 0);
    bouncePink.lookAt(0, 0, 0);
    envScene.add(bouncePink);

    const bounceCyan = new THREE.Mesh(
      new THREE.PlaneGeometry(18, 8),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0.24, 0.88, 1.08), side: THREE.DoubleSide })
    );
    bounceCyan.position.set(14, 3, -8);
    bounceCyan.lookAt(0, 0, 0);
    envScene.add(bounceCyan);

    const bounceAmber = new THREE.Mesh(
      new THREE.PlaneGeometry(16, 6),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(1.08, 0.68, 0.4), side: THREE.DoubleSide })
    );
    bounceAmber.position.set(-8, 6, -15);
    bounceAmber.lookAt(0, 0, 0);
    envScene.add(bounceAmber);

    this.envRenderTarget = pmrem.fromScene(envScene, 0.02, 0.1, 2000);
    this.skyUniforms.uSunDiscStrength.value = 1;
    this.scene.add(this.skyMesh);
    this.scene.environment = this.envRenderTarget.texture;
    this.scene.environmentIntensity = 0.78;

    bouncePink.geometry.dispose();
    bouncePink.material.dispose();
    bounceCyan.geometry.dispose();
    bounceCyan.material.dispose();
    bounceAmber.geometry.dispose();
    bounceAmber.material.dispose();
    pmrem.dispose();
  }

  _buildLights() {
    this.sunLight = new THREE.DirectionalLight('#ff853b', 3.15);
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

    this.hemiLight = new THREE.HemisphereLight('#4b6cb7', '#1c2036', 1.32);
    this.scene.add(this.hemiLight);

    this.rimLight = new THREE.DirectionalLight('#4ad8f5', 0.48);
    this.rimLight.position.set(60, 28, 36);
    this.scene.add(this.rimLight);
  }

  _calibrateShadowBias(mapSize) {
    const texel = (SHADOW_HALF_SIZE * 2) / mapSize;
    this.sunLight.shadow.bias = -0.00015;
    this.sunLight.shadow.normalBias = texel * 0.8;
  }

  _buildFog() {
    this.scene.fog = new THREE.FogExp2('#5a3050', 0.0042);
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
      0.42,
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
      const goldenElev = cosineStep(-0.04, 0.32, this._activeSunDir.y) * (1.0 - cosineStep(0.32, 0.72, this._activeSunDir.y));
      this.gradePass.uniforms.uAerialHazeColor.value
        .copy(state.fogColor)
        .lerp(state.horizonColor, 0.45);
      this.gradePass.uniforms.uAerialHazeStrength.value =
        (0.05 + goldenElev * 0.14 + this._stormFactor * 0.08) * (1.0 - this._nightFactor * 0.75);
    }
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
  }

  update(elapsed, focusPos) {
    if (this.skyUniforms) {
      this.skyUniforms.uTime.value = elapsed;
    }
    if (focusPos && this.sunLight) {
      this._followShadow(focusPos);
    }
    if (this.skyMesh && focusPos) {
      this.skyMesh.position.set(focusPos.x, 0, focusPos.z);
    }
    if (this.godRaysPass && this.godRaysPass.enabled) {
      this._camForward.set(0, 0, -1).applyQuaternion(this.camera.quaternion);

      // Smooth cosine-interpolated handoff between sun & moon discs across dusk/dawn
      const sunFade = cosineStep(-0.04, 0.1, this._activeSunDir.y);
      const moonFade = cosineStep(-0.04, 0.12, this._activeMoonDir.y) * (1.0 - sunFade);

      const useSun = sunFade >= moonFade;
      const activeDisc = useSun ? this._activeSunDir : this._activeMoonDir;
      const discFade = useSun ? sunFade : moonFade * 0.42;

      const facing = Math.max(0, this._camForward.dot(activeDisc));
      if (facing > 0.02 && discFade > 0.005 && !this._underwaterActive) {
        this._sunWorld.copy(this.camera.position).addScaledVector(activeDisc, 500);
        this._sunProjected.copy(this._sunWorld).project(this.camera);
        const sx = this._sunProjected.x * 0.5 + 0.5;
        const sy = this._sunProjected.y * 0.5 + 0.5;
        this.godRaysPass.uniforms.uSunScreen.value.set(sx, sy);
        if (this.gradePass) {
          this.gradePass.uniforms.uSunScreen.value.set(sx, sy);
        }
        const strengthScale = this.quality === 'medium' ? 0.72 : 1.0;
        this.godRaysPass.uniforms.uIntensity.value =
          Math.pow(facing, 1.35) * strengthScale * this._godRayMult * discFade;
      } else {
        this.godRaysPass.uniforms.uIntensity.value = 0;
      }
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
    if (this.composer && this.quality !== 'low') {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  dispose() {
    this.envRenderTarget?.dispose();
    this.renderTarget?.dispose();
    this.clampPass?.dispose();
    this.bloomPass?.dispose();
    this.godRaysPass?.dispose();
    this.gradePass?.dispose();
    this.outputPass?.dispose();
    this.composer?.dispose();
    this.sunLight?.shadow.map?.dispose();
    this.volumetricSky?.dispose();
  }
}
