// src/graphics/AtmospherePipeline.js
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { Sky } from 'three/examples/jsm/objects/Sky.js';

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
 * Fast 10-tap screen-space crepuscular god-ray shader: samples bright golden sky
 * gaps radially toward the sunset sun so buildings and palms cast soft volumetric
 * sunset shafts with zero extra geometry passes and zero white blowout.
 */
const GodRaysShader = {
  name: 'ViceCitySunsetGodRays',
  uniforms: {
    tDiffuse: { value: null },
    uSunScreen: { value: new THREE.Vector2(0.5, 0.5) },
    uIntensity: { value: 0.0 },
    uAspect: { value: 1.777 },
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
    varying vec2 vUv;

    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      if (uIntensity <= 0.005) {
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
      const float STEP_SCALE = 0.66 / 10.0;

      for (int i = 1; i <= 10; i++) {
        vec2 sampleUv = clamp(vUv + delta * (float(i) * STEP_SCALE), vec2(0.001), vec2(0.999));
        vec3 s = max(texture2D(tDiffuse, sampleUv).rgb, vec3(0.0));
        float lum = dot(s, vec3(0.2126, 0.7152, 0.0722));
        float warmBias = clamp((s.r - s.b * 0.45) * 0.9, 0.0, 1.0);
        float skyGap = smoothstep(0.46, 1.25, lum) * (0.45 + 0.55 * warmBias);
        shaft += skyGap * decay;
        decay *= 0.86;
      }

      float baseLum = dot(max(base.rgb, vec3(0.0)), vec3(0.2126, 0.7152, 0.0722));
      float headroom = 1.0 - smoothstep(0.72, 1.4, baseLum);

      vec3 rayColor = vec3(1.0, 0.6, 0.28);
      vec3 rays = rayColor * (shaft * 0.1) * radialMask * uIntensity * 0.24 * headroom;

      gl_FragColor = vec4(base.rgb + rays, base.a);
    }
  `,
};

/** Linear HDR split-tone (teal shadows, amber highlights), gentle contrast and vignette. */
const FilmGradeShader = {
  name: 'ViceCityFilmGrade',
  uniforms: {
    tDiffuse: { value: null },
    uShadowTint: { value: new THREE.Vector3(0.9, 1.0, 1.14) },
    uHighlightTint: { value: new THREE.Vector3(1.08, 1.0, 0.9) },
    uSaturation: { value: 1.07 },
    uContrast: { value: 1.05 },
    uVignette: { value: 0.3 },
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
    varying vec2 vUv;

    void main() {
      vec4 src = texture2D(tDiffuse, vUv);
      vec3 col = max(src.rgb, vec3(0.0));
      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));

      col *= mix(vec3(1.0), uShadowTint, 1.0 - smoothstep(0.02, 0.35, lum));
      col *= mix(vec3(1.0), uHighlightTint, smoothstep(0.3, 1.2, lum));

      float graded = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = max(mix(vec3(graded), col, uSaturation), vec3(0.0));
      col = pow(col / 0.18, vec3(uContrast)) * 0.18;

      float edge = smoothstep(0.32, 0.78, length(vUv - 0.5));
      col *= 1.0 - edge * uVignette;

      gl_FragColor = vec4(col, src.a);
    }
  `,
};

/**
 * Vice City golden-hour sky with multi-layered clouds & crepuscular god-rays,
 * PMREM reflections, distance fog, stable shadows, and clamped HDR UnrealBloomPass
 * (threshold 1.22, strength 0.28) for clean neon & zero white blowout.
 */
export class AtmospherePipeline {
  constructor(renderer, scene, camera, { quality = 'high' } = {}) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.quality = quality;

    this.envRenderTarget = null;
    this.composer = null;
    this.clampPass = null;
    this.bloomPass = null;
    this.godRaysPass = null;
    this.gradePass = null;
    this.outputPass = null;
    this.renderTarget = null;
    this.skyMesh = null;
    this.sunLight = null;
    this.rimLight = null;
    this.hemiLight = null;
    this.skyUniforms = null;

    this._sunWorld = new THREE.Vector3();
    this._sunProjected = new THREE.Vector3();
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
  }

  _initRendererSettings() {
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type =
      Number(THREE.REVISION) >= 182 ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
  }

  _createSky() {
    const sky = new Sky();
    const uniforms = sky.material.uniforms;

    if (Number(THREE.REVISION) >= 188) {
      uniforms.mieCoefficient.value = 0.0055 * (10.5 / 2);
    } else {
      uniforms.turbidity.value = 10.5;
      uniforms.mieCoefficient.value = 0.0055;
    }
    uniforms.rayleigh.value = 3.4;
    uniforms.mieDirectionalG.value = 0.84;
    uniforms.sunPosition.value.copy(SKY_SUN_DIR);

    if (uniforms.showSunDisc) uniforms.showSunDisc.value = 0;
    if (uniforms.cloudCoverage) uniforms.cloudCoverage.value = 0;

    Object.assign(uniforms, {
      uSunDir: { value: SKY_SUN_DIR.clone() },
      uTime: { value: 0 },
      uZenithColor: { value: new THREE.Color('#191f4d') },
      uMidColor: { value: new THREE.Color('#8a2f7c') },
      uHorizonColor: { value: new THREE.Color('#ff7445') },
      uSunGlowColor: { value: new THREE.Color('#ffc27a') },
      uOceanBounce: { value: new THREE.Color('#1c3c58') },
      uSunDiscStrength: { value: 1 },
    });
    this.skyUniforms = uniforms;

    sky.material.fragmentShader = sky.material.fragmentShader
      .replace(
        'void main() {',
        /* glsl */ `
        uniform vec3 uSunDir;
        uniform float uTime;
        uniform vec3 uZenithColor;
        uniform vec3 uMidColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uSunGlowColor;
        uniform vec3 uOceanBounce;
        uniform float uSunDiscStrength;

        float vcHash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }
        float vcNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(vcHash(i), vcHash(i + vec2(1.0, 0.0)), f.x),
            mix(vcHash(i + vec2(0.0, 1.0)), vcHash(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }
        float vcFbm(vec2 p) {
          float v = 0.0;
          float amp = 0.5;
          for (int i = 0; i < 4; i++) {
            v += amp * vcNoise(p);
            p *= 2.03;
            amp *= 0.5;
          }
          return v;
        }

        void main() {`
      )
      .replace(
        '#include <tonemapping_fragment>',
        /* glsl */ `
        {
          vec3 d = normalize(vWorldPosition - cameraPosition);
          float h = clamp(d.y, 0.0, 1.0);
          float sunAmt = max(dot(d, uSunDir), 0.0);

          vec3 phys = max(gl_FragColor.rgb, vec3(0.0));
          phys *= 0.58 / (1.0 + dot(phys, vec3(0.2126, 0.7152, 0.0722)));

          vec3 art = mix(uHorizonColor, uMidColor, smoothstep(0.02, 0.3, h));
          art = mix(art, uZenithColor, smoothstep(0.24, 0.8, h));
          vec3 col = mix(phys, art, 0.82);

          col += uSunGlowColor * pow(sunAmt, 14.0) * 0.28;
          col += vec3(1.0, 0.55, 0.3) * pow(sunAmt, 80.0) * 0.42;

          // Subtle crepuscular sky shafts radiating through cloud breaks
          vec3 sunRight = normalize(cross(vec3(0.0, 1.0, 0.0), uSunDir));
          vec3 sunUp = cross(uSunDir, sunRight);
          float shaftAngle = atan(dot(d, sunUp), dot(d, sunRight));
          float skyShaft = vcNoise(vec2(shaftAngle * 5.5 + uTime * 0.012, 1.7));
          col += vec3(1.0, 0.64, 0.36) * smoothstep(0.42, 0.92, skyShaft) * pow(sunAmt, 5.0) * smoothstep(0.0, 0.25, h) * 0.18;

          float eastGlow = max(dot(d, normalize(vec3(0.9, 0.08, 0.1))), 0.0);
          col += vec3(0.1, 0.34, 0.5) * pow(eastGlow, 3.0) * (1.0 - smoothstep(0.0, 0.45, h)) * 0.42;

          // Multi-layered tropical sunset clouds (high cirrus + lit cumulus bank)
          if (d.y > 0.025) {
            vec2 cirrusUv = d.xz / (d.y + 0.34) * 2.25 + vec2(uTime * 0.013, uTime * 0.004);
            float cHigh = vcFbm(cirrusUv * 2.6);
            float highMask = smoothstep(0.5, 0.84, cHigh)
              * smoothstep(0.08, 0.28, d.y)
              * (1.0 - smoothstep(0.42, 0.95, d.y));
            vec3 cirrusCol = mix(vec3(0.62, 0.32, 0.58), vec3(1.12, 0.72, 0.52), pow(sunAmt, 1.8) * 0.8 + 0.2);
            col = mix(col, cirrusCol, highMask * 0.36);

            vec2 cloudUv = d.xz / (d.y + 0.18) * 1.45 + vec2(uTime * 0.008, -uTime * 0.004);
            float c = vcFbm(cloudUv * 2.1);
            float cRim = vcFbm((cloudUv + uSunDir.xz * 0.09) * 2.1);
            float silverLining = clamp((c - cRim) * 2.2 + 0.5, 0.0, 1.0);
            float mask = smoothstep(0.46, 0.82, c)
              * smoothstep(0.025, 0.16, d.y)
              * (1.0 - smoothstep(0.26, 0.88, d.y));
            vec3 cloudShadow = vec3(0.44, 0.18, 0.42);
            vec3 cloudLit = vec3(1.16, 0.58, 0.34);
            vec3 cloudCol = mix(cloudShadow, cloudLit, pow(sunAmt, 1.45) * 0.78 + silverLining * 0.22);
            col = mix(col, cloudCol, mask * 0.62);
          }

          col += vec3(2.2, 1.5, 0.92) * smoothstep(0.99976, 0.99989, sunAmt) * uSunDiscStrength;

          if (d.y < 0.0) {
            vec3 belowHorizon = mix(uHorizonColor, uOceanBounce, smoothstep(0.0, 0.25, -d.y));
            col = mix(col, belowHorizon, smoothstep(0.0, 0.06, -d.y));
          }

          gl_FragColor.rgb = col;
        }
        #include <tonemapping_fragment>`
      );

    sky.name = 'MiamiSunsetSky';
    sky.scale.setScalar(1000);
    return sky;
  }

  _buildSkyAndPMREM() {
    this.skyMesh = this._createSky();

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
    this.scene.fog = new THREE.FogExp2('#5a3050', 0.0046);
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

  setQuality(quality) {
    this.quality = quality;
    const cap = QUALITY_MAX_DPR[quality] ?? 1.0;
    const dpr = Math.min(window.devicePixelRatio || 1, cap);
    this.renderer.setPixelRatio(dpr);

    if (this.bloomPass) {
      this.bloomPass.enabled = quality !== 'low';
      this.bloomPass.strength = BLOOM_STRENGTH[quality] ?? BLOOM_STRENGTH.low;
      this.bloomPass.threshold = BLOOM_THRESHOLD;
    }
    if (this.clampPass) {
      this.clampPass.enabled = quality !== 'low';
    }
    if (this.godRaysPass) {
      this.godRaysPass.enabled = quality !== 'low';
    }
    const mapSize = SHADOW_MAP_SIZE[quality] ?? SHADOW_MAP_SIZE.low;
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
      const facing = Math.max(0, this._camForward.dot(SKY_SUN_DIR));
      if (facing > 0.02) {
        this._sunWorld.copy(this.camera.position).addScaledVector(SKY_SUN_DIR, 500);
        this._sunProjected.copy(this._sunWorld).project(this.camera);
        this.godRaysPass.uniforms.uSunScreen.value.set(
          this._sunProjected.x * 0.5 + 0.5,
          this._sunProjected.y * 0.5 + 0.5
        );
        const strengthScale = this.quality === 'medium' ? 0.72 : 1.0;
        this.godRaysPass.uniforms.uIntensity.value = Math.pow(facing, 1.35) * strengthScale;
      } else {
        this.godRaysPass.uniforms.uIntensity.value = 0;
      }
    }
  }

  _followShadow(focusPos) {
    const texel = (SHADOW_HALF_SIZE * 2) / this.sunLight.shadow.mapSize.x;
    const right = this._shadowRight.copy(this._worldUp).cross(LIGHT_DIR).normalize();
    const up = this._shadowUp.crossVectors(LIGHT_DIR, right);
    const focus = this._shadowFocus.set(focusPos.x, 0, focusPos.z);

    const target = this.sunLight.target.position
      .copy(right)
      .multiplyScalar(Math.round(focus.dot(right) / texel) * texel)
      .addScaledVector(up, Math.round(focus.dot(up) / texel) * texel)
      .addScaledVector(LIGHT_DIR, focus.dot(LIGHT_DIR));

    this.sunLight.position.copy(target).addScaledVector(LIGHT_DIR, LIGHT_DISTANCE);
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
    this.skyMesh?.geometry?.dispose();
    this.skyMesh?.material?.dispose();
  }
}