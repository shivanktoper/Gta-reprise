import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

/**
 * Miami sunset sky, PMREM reflections, distance fog, crisp shadows,
 * and selective HDR UnrealBloomPass for neon, streetlamps, and headlights.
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
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  }

  _createSkyMaterial() {
    const sunDir = new THREE.Vector3(-0.68, 0.145, -0.72).normalize();
    this.skyUniforms = {
      uSunDir: { value: sunDir },
      uTime: { value: 0 },
      uZenithColor: { value: new THREE.Color('#191f4d') },
      uMidColor: { value: new THREE.Color('#7a3276') },
      uHorizonColor: { value: new THREE.Color('#ff7b61') },
      uSunGlowColor: { value: new THREE.Color('#ffd08a') },
      uOceanBounce: { value: new THREE.Color('#1c3c58') },
    };

    return new THREE.ShaderMaterial({
      uniforms: this.skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: /* glsl */ `
        varying vec3 vWorldDir;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uSunDir;
        uniform float uTime;
        uniform vec3 uZenithColor;
        uniform vec3 uMidColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uSunGlowColor;
        uniform vec3 uOceanBounce;
        varying vec3 vWorldDir;

        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }
        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float a = hash(i);
          float b = hash(i + vec2(1.0, 0.0));
          float c = hash(i + vec2(0.0, 1.0));
          float d = hash(i + vec2(1.0, 1.0));
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
        }
        float fbm(vec2 p) {
          float v = 0.0;
          float amp = 0.5;
          for (int i = 0; i < 4; i++) {
            v += amp * noise(p);
            p *= 2.03;
            amp *= 0.5;
          }
          return v;
        }

        void main() {
          vec3 d = normalize(vWorldDir);
          float h = clamp(d.y, 0.0, 1.0);

          // Sunset gradient: horizon coral -> twilight magenta -> deep cobalt zenith
          vec3 col = mix(uHorizonColor, uMidColor, smoothstep(0.0, 0.28, h));
          col = mix(col, uZenithColor, smoothstep(0.24, 0.85, h));

          // Ground bounce below horizon for PMREM accuracy
          if (d.y < 0.0) {
            col = mix(uHorizonColor * 0.45, uOceanBounce, smoothstep(0.0, -0.35, d.y));
          }

          // Sun atmospheric scattering & crisp disc
          float sunAmt = max(dot(d, uSunDir), 0.0);
          col += uSunGlowColor * pow(sunAmt, 8.0) * 0.55;
          col += vec3(1.0, 0.62, 0.38) * pow(sunAmt, 42.0) * 0.85;
          float sunDisc = smoothstep(0.9986, 0.9994, sunAmt);
          col += vec3(2.8, 2.2, 1.55) * sunDisc;

          // Subtle turquoise dusk glow opposite the sun (Atlantic east sky)
          float eastGlow = max(dot(d, normalize(vec3(0.9, 0.08, 0.1))), 0.0);
          col += vec3(0.14, 0.42, 0.58) * pow(eastGlow, 3.0) * smoothstep(0.45, 0.0, h) * 0.45;

          // Soft lit sunset cirrus clouds
          if (d.y > 0.03) {
            vec2 cloudUv = d.xz / (d.y + 0.18) * 1.45 + vec2(uTime * 0.008, -uTime * 0.004);
            float c = fbm(cloudUv * 2.1);
            float mask = smoothstep(0.46, 0.82, c) * smoothstep(0.03, 0.18, d.y) * smoothstep(0.92, 0.28, d.y);
            vec3 cloudCol = mix(vec3(0.58, 0.28, 0.52), vec3(1.05, 0.66, 0.48), pow(sunAmt, 1.6) * 0.85 + 0.15);
            col = mix(col, cloudCol, mask * 0.55);
          }

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
  }

  _buildSkyAndPMREM() {
    const skyGeo = new THREE.SphereGeometry(520, 48, 24);
    const skyMat = this._createSkyMaterial();
    this.skyMesh = new THREE.Mesh(skyGeo, skyMat);
    this.skyMesh.name = 'MiamiSunsetSky';
    this.scene.add(this.skyMesh);

    // Bake realistic PMREM reflections from our sunset dome
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    pmrem.compileEquirectangularShader();

    const envScene = new THREE.Scene();
    const envSky = new THREE.Mesh(new THREE.SphereGeometry(40, 32, 16), skyMat.clone());
    envScene.add(envSky);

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

    this.envRenderTarget = pmrem.fromScene(envScene, 0.035);
    this.scene.environment = this.envRenderTarget.texture;
    this.scene.environmentIntensity = 0.85;

    // Cleanup temporary env scene objects
    envSky.geometry.dispose();
    envSky.material.dispose();
    bouncePink.geometry.dispose();
    bouncePink.material.dispose();
    bounceCyan.geometry.dispose();
    bounceCyan.material.dispose();
    bounceAmber.geometry.dispose();
    bounceAmber.material.dispose();
    pmrem.dispose();
  }

  _buildLights() {
    // Low golden sunset sun with 2048x2048 PCFSoftShadowMap
    this.sunLight = new THREE.DirectionalLight('#ffb482', 2.45);
    this.sunLight.position.set(-72, 46, -68);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 260;
    const d = 58;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0004;
    this.sunLight.shadow.normalBias = 0.035;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Twilight sky / warm coral ground bounce
    this.hemiLight = new THREE.HemisphereLight('#8fa6e8', '#7d4d58', 0.88);
    this.scene.add(this.hemiLight);

    // Cool coastal cyan rim light from the Atlantic side for silhouette pop
    this.rimLight = new THREE.DirectionalLight('#4ad8f5', 0.65);
    this.rimLight.position.set(60, 28, 36);
    this.scene.add(this.rimLight);
  }

  _buildFog() {
    this.scene.fog = new THREE.FogExp2('#3a2748', 0.0052);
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

    // Half-resolution selective HDR bloom: tight crisp halo only on neon signs, globes & car lights
    const bw = Math.max(1, Math.floor(w * 0.5));
    const bh = Math.max(1, Math.floor(h * 0.5));
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(bw, bh), 0.28, 0.34, 1.05);
    this.bloomPass.enabled = this.quality !== 'low';
    this.composer.addPass(this.bloomPass);

    this.composer.addPass(new OutputPass());
  }

  setQuality(quality) {
    this.quality = quality;
    const dpr = Math.min(window.devicePixelRatio || 1, quality === 'high' ? 1.75 : quality === 'medium' ? 1.25 : 1);
    this.renderer.setPixelRatio(dpr);
    if (this.bloomPass) {
      this.bloomPass.enabled = quality !== 'low';
      this.bloomPass.strength = quality === 'high' ? 0.28 : 0.2;
    }
    const mapSize = quality === 'high' ? 2048 : quality === 'medium' ? 1024 : 512;
    if (this.sunLight && this.sunLight.shadow.mapSize.x !== mapSize) {
      this.sunLight.shadow.mapSize.set(mapSize, mapSize);
      this.sunLight.shadow.map?.dispose();
      this.sunLight.shadow.map = null;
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
      // Snap to texel increments to prevent shadow edge shimmering
      const snappedX = Math.round(focusPos.x / 2) * 2;
      const snappedZ = Math.round(focusPos.z / 2) * 2;
      this.sunLight.target.position.set(snappedX, 0, snappedZ);
      this.sunLight.position.set(snappedX - 72, 46, snappedZ - 68);
      this.sunLight.target.updateMatrixWorld();
    }
    if (this.skyMesh && focusPos) {
      this.skyMesh.position.set(focusPos.x, 0, focusPos.z);
    }
  }

  resize(width, height) {
    const w = Math.max(1, width);
    const h = Math.max(1, height);
    const dpr = this.renderer.getPixelRatio();
    if (this.composer) {
      this.composer.setSize(w, h);
      this.composer.setPixelRatio(dpr);
    }
    if (this.bloomPass) {
      this.bloomPass.resolution.set(w * dpr, h * dpr);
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
    this.composer?.dispose();
    this.skyMesh?.geometry?.dispose();
    this.skyMesh?.material?.dispose();
  }
}
