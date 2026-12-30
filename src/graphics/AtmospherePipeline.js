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
const BLOOM_STRENGTH = { high: 0.34, medium: 0.26, low: 0.2 };

/** Linear HDR split-tone (teal shadows, amber highlights), gentle contrast and vignette. */
const FilmGradeShader = {
  name: 'ViceCityFilmGrade',
  uniforms: {
    tDiffuse: { value: null },
    uShadowTint: { value: new THREE.Vector3(0.9, 1.0, 1.14) },
    uHighlightTint: { value: new THREE.Vector3(1.09, 1.0, 0.9) },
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
 * Vice City golden-hour sky, PMREM reflections, distance fog, stable shadows,
 * HDR UnrealBloomPass for neon, streetlamps and headlights, and a film grade.
 */
export class AtmospherePipeline {
  constructor(renderer, scene, camera, { quality = 'high' } = {}) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.quality = quality;

    this.envRenderTarget = null;
    this.composer = null;
    this.bloomPass = null;
    this.gradePass = null;
    this.outputPass = null;
    this.renderTarget = null;
    this.skyMesh = null;
    this.sunLight = null;
    this.rimLight = null;
    this.hemiLight = null;
    this.skyUniforms = null;

    this._initRendererSettings();
    this._buildSkyAndPMREM();
    this._buildLights();
    this._buildFog();
    this._buildComposer();
  }

  _initRendererSettings() {
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.14;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    // PCFSoftShadowMap was removed in r182; PCFShadowMap is its replacement there.
    this.renderer.shadowMap.type =
      Number(THREE.REVISION) >= 182 ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
  }

  _createSky() {
    const sky = new Sky();
    const uniforms = sky.material.uniforms;

    // r188 deprecated `turbidity`: fold it into mieCoefficient as the library advises.
    if (Number(THREE.REVISION) >= 188) {
      uniforms.mieCoefficient.value = 0.0055 * (10.5 / 2);
    } else {
      uniforms.turbidity.value = 10.5;
      uniforms.mieCoefficient.value = 0.0055;
    }
    uniforms.rayleigh.value = 3.4;
    uniforms.mieDirectionalG.value = 0.84;
    uniforms.sunPosition.value.copy(SKY_SUN_DIR);

    // The art-directed sun disc and cirrus below replace the built-in ones.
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

          // Compress the physical radiance so it cannot blow out bloom or PMREM.
          vec3 phys = max(gl_FragColor.rgb, vec3(0.0));
          phys *= 0.6 / (1.0 + dot(phys, vec3(0.2126, 0.7152, 0.0722)));

          // Coral horizon -> magenta twilight -> cobalt zenith over the scattering model.
          vec3 art = mix(uHorizonColor, uMidColor, smoothstep(0.02, 0.3, h));
          art = mix(art, uZenithColor, smoothstep(0.24, 0.8, h));
          vec3 col = mix(phys, art, 0.82);

          col += uSunGlowColor * pow(sunAmt, 14.0) * 0.32;
          col += vec3(1.0, 0.55, 0.3) * pow(sunAmt, 80.0) * 0.6;

          // Turquoise dusk glow over the Atlantic
          float eastGlow = max(dot(d, normalize(vec3(0.9, 0.08, 0.1))), 0.0);
          col += vec3(0.1, 0.34, 0.5) * pow(eastGlow, 3.0) * (1.0 - smoothstep(0.0, 0.45, h)) * 0.45;

          if (d.y > 0.03) {
            vec2 cloudUv = d.xz / (d.y + 0.18) * 1.45 + vec2(uTime * 0.008, -uTime * 0.004);
            float c = vcFbm(cloudUv * 2.1);
            float mask = smoothstep(0.46, 0.82, c)
              * smoothstep(0.03, 0.18, d.y)
              * (1.0 - smoothstep(0.28, 0.92, d.y));
            vec3 cloudCol = mix(vec3(0.5, 0.2, 0.46), vec3(1.3, 0.62, 0.36), pow(sunAmt, 1.6) * 0.85 + 0.15);
            col = mix(col, cloudCol, mask * 0.6);
          }

          col += vec3(5.0, 3.1, 1.6) * smoothstep(0.99975, 0.99988, sunAmt) * uSunDiscStrength;

          // Smooth horizon blend below y = 0 so no hard dark-orange band shows at sea edge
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

    // Bake realistic PMREM reflections from our sunset dome
    const pmrem = new THREE.PMREMGenerator(this.renderer);

    const envScene = new THREE.Scene();
    // Bake the very same sky, minus the sun disc (the directional light supplies that).
    this.skyUniforms.uSunDiscStrength.value = 0;
    envScene.add(this.skyMesh);

    // Add subtle warm/cyan neon bounce cards into the environment cube for metallic car & wet asphalt reflections!
    const bouncePink = new THREE.Mesh(
      new THREE.PlaneGeometry(18, 8),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(1.9, 0.42, 1.25), side: THREE.DoubleSide })
    );
    bouncePink.position.set(-14, 4, 0);
    bouncePink.lookAt(0, 0, 0);
    envScene.add(bouncePink);

    const bounceCyan = new THREE.Mesh(
      new THREE.PlaneGeometry(18, 8),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0.32, 1.55, 1.95), side: THREE.DoubleSide })
    );
    bounceCyan.position.set(14, 3, -8);
    bounceCyan.lookAt(0, 0, 0);
    envScene.add(bounceCyan);

    const bounceAmber = new THREE.Mesh(
      new THREE.PlaneGeometry(16, 6),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(2.0, 1.2, 0.65), side: THREE.DoubleSide })
    );
    bounceAmber.position.set(-8, 6, -15);
    bounceAmber.lookAt(0, 0, 0);
    envScene.add(bounceAmber);

    this.envRenderTarget = pmrem.fromScene(envScene, 0.02, 0.1, 2000);
    this.skyUniforms.uSunDiscStrength.value = 1;
    this.scene.add(this.skyMesh);
    this.scene.environment = this.envRenderTarget.texture;
    this.scene.environmentIntensity = 0.9;

    // Cleanup temporary env scene objects
    bouncePink.geometry.dispose();
    bouncePink.material.dispose();
    bounceCyan.geometry.dispose();
    bounceCyan.material.dispose();
    bounceAmber.geometry.dispose();
    bounceAmber.material.dispose();
    pmrem.dispose();
  }

  _buildLights() {
    // Low golden-hour sun
    this.sunLight = new THREE.DirectionalLight('#ff853b', 3.5);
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

    // Cool twilight fill
    this.hemiLight = new THREE.HemisphereLight('#4b6cb7', '#161a2e', 1.35);
    this.scene.add(this.hemiLight);

    // Cool coastal cyan rim light from the Atlantic side for silhouette pop
    this.rimLight = new THREE.DirectionalLight('#4ad8f5', 0.55);
    this.rimLight.position.set(60, 28, 36);
    this.scene.add(this.rimLight);
  }

  /** Bias grows with texel size so lower tiers do not show shadow acne at grazing angles. */
  _calibrateShadowBias(mapSize) {
    const texel = (SHADOW_HALF_SIZE * 2) / mapSize;
    this.sunLight.shadow.bias = -0.00015;
    this.sunLight.shadow.normalBias = texel * 0.8;
  }

  _buildFog() {
    this.scene.fog = new THREE.FogExp2('#5a3050', 0.0048);
  }

  _buildComposer() {
    const size = this.renderer.getSize(new THREE.Vector2());
    const w = Math.max(1, size.x);
    const h = Math.max(1, size.y);

    // Keep HDR RT free of 4x MSAA so forward shading + post bloom run smoothly at 60 FPS everywhere
    this.renderTarget = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      samples: 0,
    });

    this.composer = new EffectComposer(this.renderer, this.renderTarget);
    this.composer.addPass(new RenderPass(this.scene, this.camera));

    // UnrealBloomPass starts its blur chain at half the composer resolution.
    // The threshold keeps the halo to neon signs, lamp globes, car lights and the sun.
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(w, h),
      BLOOM_STRENGTH[this.quality] ?? BLOOM_STRENGTH.high,
      0.58,
      1.04
    );
    this.bloomPass.enabled = this.quality !== 'low';
    this.composer.addPass(this.bloomPass);

    this.gradePass = new ShaderPass(FilmGradeShader);
    this.composer.addPass(this.gradePass);

    this.outputPass = new OutputPass();
    this.composer.addPass(this.outputPass);
  }

  setQuality(quality) {
    this.quality = quality;
    const dpr = Math.min(window.devicePixelRatio || 1, quality === 'high' ? 1.75 : quality === 'medium' ? 1.25 : 1);
    this.renderer.setPixelRatio(dpr);
    if (this.bloomPass) {
      this.bloomPass.enabled = quality !== 'low';
      this.bloomPass.strength = BLOOM_STRENGTH[quality] ?? BLOOM_STRENGTH.low;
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

  /**
   * Keeps the directional sun shadow frustum centered around the active player/car position
   * so shadows remain razor sharp everywhere on the 250m strip.
   */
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
  }

  /** Moves the shadow frustum in whole texels, in light space, to stop edge shimmer. */
  _followShadow(focusPos) {
    const texel = (SHADOW_HALF_SIZE * 2) / this.sunLight.shadow.mapSize.x;
    const right = new THREE.Vector3(0, 1, 0).cross(LIGHT_DIR).normalize();
    const up = new THREE.Vector3().crossVectors(LIGHT_DIR, right);
    const focus = new THREE.Vector3(focusPos.x, 0, focusPos.z);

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
    this.bloomPass?.dispose();
    this.gradePass?.dispose();
    this.outputPass?.dispose();
    this.composer?.dispose();
    this.sunLight?.shadow.map?.dispose();
    this.skyMesh?.geometry?.dispose();
    this.skyMesh?.material?.dispose();
  }
}
