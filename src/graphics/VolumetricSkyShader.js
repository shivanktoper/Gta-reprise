import * as THREE from 'three';

const STEP_COUNT_BY_QUALITY = {
  high: 10,
  medium: 5,
  low: 0,
};

function normalizeSkyQuality(quality) {
  const q = String(quality || 'high').toLowerCase();
  if (q === 'med' || q === 'medium') return 'medium';
  if (q === 'low') return 'low';
  return 'high';
}

/**
 * Custom GLSL Volumetric Sky & Raymarched Cloud Shader (50-60 FPS AMD Radeon Optimized):
 * - Infinite far-plane projection (clipPos.xyww with LessEqualDepth)
 * - Spherical planet-curvature cloud shell ray-intersection (fixes the ~486m horizon cutoff seam)
 * - Physical Rayleigh + Mie atmospheric scattering blended with Vice City horizon gradients
 * - 10-step (HIGH) / 5-step (MED) / gradient-only (LOW) blue-noise-jittered cloud marching
 * - Anti-aliased multi-magnitude twinkling starfield (zero blocky pixel popping)
 * - Seamless 360-degree sun-shaft sampling + golden-hour aerial horizon veil
 */
export function createVolumetricSky(quality = 'high') {
  const normQ = normalizeSkyQuality(quality);

  const uniforms = {
    uSunDir: { value: new THREE.Vector3(-0.68, 0.145, -0.72).normalize() },
    uMoonDir: { value: new THREE.Vector3(0.68, -0.145, 0.72).normalize() },
    uTime: { value: 0 },
    uZenithColor: { value: new THREE.Color('#191f4d') },
    uMidColor: { value: new THREE.Color('#8a2f7c') },
    uHorizonColor: { value: new THREE.Color('#ff7445') },
    uSunGlowColor: { value: new THREE.Color('#ffc27a') },
    uOceanBounce: { value: new THREE.Color('#1c3c58') },
    uFogHorizonColor: { value: new THREE.Color('#5a3050') },
    uSunDiscStrength: { value: 1.0 },
    uCloudCoverage: { value: 0.3 },
    uStormFactor: { value: 0.0 },
    uNightFactor: { value: 0.0 },
    uLightningFlash: { value: 0.0 },
    uWindSpeed: { value: 0.25 },
    uCloudSteps: { value: STEP_COUNT_BY_QUALITY[normQ] ?? 10 },
  };

  const material = new THREE.ShaderMaterial({
    name: 'ViceCityVolumetricSkyMaterial',
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    depthFunc: THREE.LessEqualDepth,
    fog: false,
    vertexShader: /* glsl */ `
      varying vec3 vWorldPosition;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPosition = worldPos.xyz;
        vec4 clipPos = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = clipPos.xyww;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir;
      uniform vec3 uMoonDir;
      uniform float uTime;
      uniform vec3 uZenithColor;
      uniform vec3 uMidColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uSunGlowColor;
      uniform vec3 uOceanBounce;
      uniform vec3 uFogHorizonColor;
      uniform float uSunDiscStrength;
      uniform float uCloudCoverage;
      uniform float uStormFactor;
      uniform float uNightFactor;
      uniform float uLightningFlash;
      uniform float uWindSpeed;
      uniform float uCloudSteps;

      varying vec3 vWorldPosition;

      const float PLANET_RADIUS = 27778.0; // Sagitta at 5200m horizon = ~486.7m curvature correction

      float vcHash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float vcBlueJitter(vec2 fragCoord, float timeVal) {
        vec3 magic = vec3(0.06711056, 0.00583715, 52.9829189);
        return fract(magic.z * fract(dot(fragCoord, magic.xy) + fract(timeVal * 0.618034)));
      }

      vec2 vcHash2(vec2 p) {
        return fract(sin(vec2(
          dot(p, vec2(127.1, 311.7)),
          dot(p, vec2(269.5, 183.3))
        )) * 43758.5453);
      }

      vec3 vcHash33(vec3 p) {
        p = fract(p * vec3(0.1031, 0.1030, 0.0973));
        p += dot(p, p.yxz + 33.33);
        return fract((p.xxy + p.yxx) * p.zyx);
      }

      float vcNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(vcHash(i), vcHash(i + vec2(1.0, 0.0)), u.x),
          mix(vcHash(i + vec2(0.0, 1.0)), vcHash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      float vcFbm(vec2 p) {
        float v = 0.0;
        float amp = 0.5;
        mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 3; i++) {
          v += amp * vcNoise(p);
          p = rot * p * 2.04;
          amp *= 0.5;
        }
        return v;
      }

      float vcWorley(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        float minDist = 1.0;
        for (int y = -1; y <= 1; y++) {
          for (int x = -1; x <= 1; x++) {
            vec2 neighbor = vec2(float(x), float(y));
            vec2 pt = vcHash2(i + neighbor);
            vec2 diff = neighbor + pt - f;
            minDist = min(minDist, dot(diff, diff));
          }
        }
        return 1.0 - clamp(sqrt(max(minDist, 1e-6)), 0.0, 1.0);
      }

      float hgPhase(float cosTheta, float g) {
        float g2 = g * g;
        float denom = max(1e-4, 1.0 + g2 - 2.0 * g * cosTheta);
        return (1.0 - g2) / (4.0 * 3.14159265 * pow(denom, 1.5));
      }

      // Spherical planet-shell forward intersection from radius r0 along ray cosZenith = mu
      float hitCloudShell(float r0, float mu, float altitude) {
        float targetR = PLANET_RADIUS + altitude;
        float disc = r0 * r0 * (mu * mu - 1.0) + targetR * targetR;
        return -r0 * mu + sqrt(max(disc, 0.0));
      }

      // Anti-aliased multi-magnitude starfield layer
      vec3 evalStarLayer(vec3 dir, float scale, float densityThresh, float brightness, float timeVal) {
        vec3 p = dir * scale;
        vec3 cell = floor(p);
        vec3 f = fract(p);
        vec3 rnd = vcHash33(cell);
        if (rnd.x < densityThresh) return vec3(0.0);

        vec3 starCenter = 0.22 + 0.56 * rnd;
        float dist = length(f - starCenter);
        float aa = max(fwidth(dist) * 1.35, 0.035);
        float radius = mix(0.07, 0.16, smoothstep(densityThresh, 1.0, rnd.x));
        float disc = 1.0 - smoothstep(radius - aa, radius + aa, dist);
        if (disc <= 0.001) return vec3(0.0);

        float twinkle = 0.68 + 0.32 * sin(timeVal * (1.8 + rnd.y * 4.5) + rnd.z * 62.8);
        vec3 starTint = mix(vec3(1.0, 0.86, 0.72), vec3(0.76, 0.88, 1.12), rnd.z);
        return starTint * disc * brightness * twinkle;
      }

      float sampleCloudDensity(vec2 worldXZ, float hNorm, float coverage, float storm) {
        vec2 wind = vec2(uTime * (0.015 + uWindSpeed * 0.038), -uTime * (0.007 + storm * 0.014));
        vec2 uv = worldXZ * 0.00135 + wind;

        float baseFbm = vcFbm(uv * 1.4);
        float worleyBillow = vcWorley(uv * 2.9 - wind * 0.6);
        float detail = vcNoise(uv * 6.4 + wind * 1.15);

        float shape = mix(baseFbm, worleyBillow, 0.36);
        float thresh = mix(0.68, 0.24, clamp(coverage, 0.0, 1.0));
        float macro = smoothstep(thresh, thresh + 0.28, shape);
        macro = clamp(macro - (1.0 - detail) * 0.16 * (1.0 - storm * 0.55), 0.0, 1.0);

        float anvilTop = mix(0.75, 0.96, storm);
        float heightGrad = smoothstep(0.0, 0.18, hNorm) * smoothstep(1.0, anvilTop * 0.48, hNorm);
        return clamp(macro * heightGrad * (0.85 + storm * 0.65), 0.0, 1.0);
      }

      void main() {
        vec3 rayVec = vWorldPosition - cameraPosition;
        float rayLen = length(rayVec);
        vec3 d = rayLen > 1e-4 ? (rayVec / rayLen) : vec3(0.0, 1.0, 0.0);
        float h = clamp(d.y, 0.0, 1.0);

        vec3 sunDir = length(uSunDir) > 1e-4 ? normalize(uSunDir) : vec3(0.0, 1.0, 0.0);
        vec3 moonDir = length(uMoonDir) > 1e-4 ? normalize(uMoonDir) : vec3(0.0, -1.0, 0.0);
        float sunCos = max(dot(d, sunDir), 0.0);
        float moonCos = max(dot(d, moonDir), 0.0);

        // 1. Rayleigh + Mie atmospheric scatter blended with art-directed sky palette
        float zenithFade = pow(max(h, 1e-4), 0.45);
        vec3 rayleighCol = mix(uHorizonColor, uMidColor, smoothstep(0.02, 0.32, h));
        rayleighCol = mix(rayleighCol, uZenithColor, smoothstep(0.24, 0.84, h));

        float mieScatter = hgPhase(dot(d, sunDir), 0.76) * 0.42;
        float sunVisible = smoothstep(-0.12, 0.14, sunDir.y) * (1.0 - uStormFactor * 0.82);

        vec3 skyCol = rayleighCol;
        skyCol += uSunGlowColor * (pow(max(sunCos, 1e-4), 10.0) * 0.28 + mieScatter * 0.16) * sunVisible * (1.0 - zenithFade * 0.35);
        skyCol += vec3(1.0, 0.6, 0.34) * pow(max(sunCos, 1e-4), 72.0) * 0.36 * sunVisible;

        // Seamless 360-degree sun-shaft pattern (unit-circle lookup avoids atan2 seam)
        vec3 refUp = abs(sunDir.y) > 0.98 ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0);
        vec3 sunRight = normalize(cross(refUp, sunDir));
        vec3 sunUp = cross(sunDir, sunRight);
        vec2 shaftPlane = vec2(dot(d, sunRight), dot(d, sunUp));
        float planeLen = length(shaftPlane);
        vec2 shaftUnit = planeLen > 1e-4 ? (shaftPlane / planeLen) : vec2(1.0, 0.0);
        float skyShaft = vcNoise(shaftUnit * 3.2 + vec2(uTime * 0.012, 1.7)) * 0.65
                       + vcNoise(shaftUnit * 6.4 - vec2(uTime * 0.008, 2.9)) * 0.35;
        skyCol += uSunGlowColor * smoothstep(0.42, 0.92, skyShaft) * pow(max(sunCos, 1e-4), 5.0) * smoothstep(0.0, 0.26, h) * 0.15 * sunVisible;

        // East Atlantic tropical horizon bounce
        float eastGlow = max(dot(d, normalize(vec3(0.9, 0.08, 0.1))), 0.0);
        skyCol += vec3(0.09, 0.32, 0.48) * pow(max(eastGlow, 1e-4), 3.0) * (1.0 - smoothstep(0.0, 0.45, h)) * 0.38 * (1.0 - uNightFactor * 0.72);

        // 2. Anti-aliased multi-magnitude starfield & moon disc
        if (uNightFactor > 0.02 && d.y > 0.015) {
          float starClear = (1.0 - uStormFactor * 0.92) * smoothstep(0.02, 0.34, d.y);
          vec3 mag1 = evalStarLayer(d, 72.0, 0.976, 1.35, uTime);
          vec3 mag2 = evalStarLayer(d + vec3(0.37, 0.19, 0.51), 135.0, 0.962, 0.62, uTime * 1.2);
          skyCol += (mag1 + mag2) * uNightFactor * starClear;
        }

        float moonVis = smoothstep(-0.08, 0.14, moonDir.y) * uNightFactor * (1.0 - uStormFactor * 0.85);
        skyCol += vec3(0.36, 0.54, 0.85) * pow(max(moonCos, 1e-4), 16.0) * 0.22 * moonVis;
        skyCol += vec3(1.12, 1.22, 1.38) * smoothstep(0.99945, 0.99974, moonCos) * moonVis * uSunDiscStrength;

        // Solar disc
        skyCol += vec3(1.65, 1.22, 0.82) * smoothstep(0.99974, 0.99990, sunCos) * uSunDiscStrength * sunVisible;

        // 3. Planet-curved Raymarched Volumetric Cloud Layer (10 HIGH / 5 MED / 0 LOW)
        if (uCloudSteps >= 1.0 && d.y > -0.02 && uCloudCoverage > 0.02) {
          float cloudBottom = 260.0;
          float cloudTop = 560.0 + uStormFactor * 220.0;
          float camAlt = clamp(cameraPosition.y, 0.0, 220.0);
          float r0 = PLANET_RADIUS + camAlt;

          float tStart = hitCloudShell(r0, d.y, cloudBottom);
          float tEnd = min(hitCloudShell(r0, d.y, cloudTop), 6400.0);

          if (tEnd > tStart + 6.0 && tStart < 6200.0) {
            float steps = clamp(uCloudSteps, 1.0, 10.0);
            float stepSize = (tEnd - tStart) / steps;

            float jitter = vcBlueJitter(gl_FragCoord.xy, uTime);
            float t = tStart + jitter * stepSize;

            vec3 lightDir = sunDir.y > -0.05 ? sunDir : moonDir;
            float cosLight = dot(d, lightDir);
            float phase = mix(hgPhase(cosLight, 0.72), hgPhase(cosLight, -0.22), 0.28);
            phase = clamp(phase * 1.45 + 0.35, 0.22, 1.65);

            vec3 litColorDay = mix(uSunGlowColor * 1.02, vec3(0.96, 0.97, 1.0), clamp(sunDir.y * 1.8, 0.0, 1.0));
            vec3 litColor = mix(litColorDay, vec3(0.24, 0.32, 0.48), uNightFactor * 0.85);
            litColor = mix(litColor, vec3(0.32, 0.36, 0.44), uStormFactor * 0.78);
            litColor += vec3(0.85, 0.98, 1.35) * uLightningFlash * 0.82;

            vec3 shadowBase = mix(
              mix(uMidColor * 0.72, vec3(0.45, 0.50, 0.62), 1.0 - uNightFactor),
              vec3(0.08, 0.10, 0.16),
              max(uNightFactor * 0.88, uStormFactor * 0.84)
            );
            shadowBase += vec3(0.35, 0.45, 0.78) * uLightningFlash * 0.45;

            vec3 cloudAccum = vec3(0.0);
            float transmittance = 1.0;
            float sigmaE = 0.0115 + uStormFactor * 0.008;
            float cloudThickness = max(1.0, cloudTop - cloudBottom);

            for (int i = 0; i < 10; i++) {
              if (float(i) >= steps || transmittance < 0.04) break;

              vec3 sampleRel = d * t;
              float radialDist = length(vec3(sampleRel.x, r0 + sampleRel.y, sampleRel.z));
              float alt = radialDist - PLANET_RADIUS;
              float hNorm = clamp((alt - cloudBottom) / cloudThickness, 0.0, 1.0);
              vec2 worldXZ = cameraPosition.xz + sampleRel.xz;

              float dens = sampleCloudDensity(worldXZ, hNorm, uCloudCoverage, uStormFactor);
              if (dens > 0.015) {
                float lightDens = 0.0;
                if (steps > 6.5) {
                  for (int ls = 1; ls <= 2; ls++) {
                    vec3 probeRel = sampleRel + lightDir * (float(ls) * 42.0);
                    float probeAlt = length(vec3(probeRel.x, r0 + probeRel.y, probeRel.z)) - PLANET_RADIUS;
                    float probeH = clamp((probeAlt - cloudBottom) / cloudThickness, 0.0, 1.0);
                    lightDens += sampleCloudDensity(cameraPosition.xz + probeRel.xz, probeH, uCloudCoverage, uStormFactor) * 0.52;
                  }
                } else {
                  vec3 probeRel = sampleRel + lightDir * 58.0;
                  float probeAlt = length(vec3(probeRel.x, r0 + probeRel.y, probeRel.z)) - PLANET_RADIUS;
                  float probeH = clamp((probeAlt - cloudBottom) / cloudThickness, 0.0, 1.0);
                  lightDens = sampleCloudDensity(cameraPosition.xz + probeRel.xz, probeH, uCloudCoverage, uStormFactor);
                }

                float beer = exp(-lightDens * (1.85 + uStormFactor * 1.4));
                float powder = 1.0 - exp(-dens * 2.4);
                float lightEnergy = clamp(beer * (0.55 + 0.45 * powder) * phase, 0.0, 1.25);

                vec3 scatterCol = mix(shadowBase, litColor, lightEnergy * (0.45 + 0.55 * hNorm));
                float stepAlpha = 1.0 - exp(-dens * sigmaE * stepSize);

                cloudAccum += transmittance * scatterCol * stepAlpha;
                transmittance *= (1.0 - stepAlpha);
              }
              t += stepSize;
            }

            float horizonFade = smoothstep(-0.01, 0.09, d.y) * smoothstep(6300.0, 3200.0, tStart);
            float cloudWeight = (1.0 - transmittance) * horizonFade;
            skyCol = mix(skyCol, cloudAccum / max(1e-4, 1.0 - transmittance), cloudWeight);
          }
        }

        // Golden-hour aerial horizon haze blending seamlessly into scene fog
        float aerialBand = smoothstep(0.16, 0.0, abs(d.y));
        vec3 aerialCol = mix(uFogHorizonColor, uHorizonColor * 0.9 + uSunGlowColor * 0.18, 0.55);
        skyCol = mix(skyCol, aerialCol, aerialBand * (0.38 + uStormFactor * 0.25));

        // Below-horizon ocean bounce gradient
        if (d.y < 0.0) {
          vec3 belowHorizon = mix(aerialCol, uOceanBounce, smoothstep(0.0, 0.24, -d.y));
          skyCol = mix(skyCol, belowHorizon, smoothstep(0.0, 0.06, -d.y));
        }

        // Clamp soft sky radiance so UnrealBloomPass threshold only catches sun/moon core
        float peak = max(skyCol.r, max(skyCol.g, skyCol.b));
        if (peak > 1.16 && sunCos < 0.9996 && moonCos < 0.9993) {
          skyCol *= 1.16 / peak;
        }

        gl_FragColor = vec4(skyCol, 1.0);
      }
    `,
  });

  const geometry = new THREE.SphereGeometry(1, 32, 20);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'MiamiVolumetricSky';
  mesh.scale.setScalar(1000);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;

  return {
    mesh,
    uniforms,
    setQuality(q) {
      const nq = normalizeSkyQuality(q);
      uniforms.uCloudSteps.value = STEP_COUNT_BY_QUALITY[nq] ?? 10;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
