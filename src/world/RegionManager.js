
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { WORLD } from './WorldLayout.js';
import {
  loadPbrTextureSet,
  createFacadeWindowTextures,
  createNeonSignTexture,
  createWaterNormalMap,
} from './ProceduralTextures.js';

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

function hash2(ix, iz) {
  const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function valueNoise2D(x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function fbm2D(x, z, octaves = 4) {
  let val = 0;
  let amp = 0.5;
  let freq = 1.0;
  for (let i = 0; i < octaves; i++) {
    val += amp * valueNoise2D(x * freq, z * freq);
    freq *= 2.04;
    amp *= 0.5;
  }
  return val;
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function distToSegment(px, pz, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-6) {
    return { dist: Math.hypot(px - ax, pz - az), t: 0 };
  }
  const t = clamp(((px - ax) * dx + (pz - az) * dz) / lenSq, 0, 1);
  const cx = ax + t * dx;
  const cz = az + t * dz;
  return { dist: Math.hypot(px - cx, pz - cz), t };
}

function buildInstanced(geo, mat, matrices, { castShadow = false, receiveShadow = false } = {}) {
  if (!matrices.length) return null;
  const mesh = new THREE.InstancedMesh(geo, mat, matrices.length);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  for (let i = 0; i < matrices.length; i++) {
    mesh.setMatrixAt(i, matrices[i]);
  }
  mesh.instanceMatrix.needsUpdate = true;
  return mesh;
}

function createMeadowBladeTextures() {
  const w = 128;
  const h = 128;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = w;
  colorCanvas.height = h;
  const cCtx = colorCanvas.getContext('2d');

  const alphaCanvas = document.createElement('canvas');
  alphaCanvas.width = w;
  alphaCanvas.height = h;
  const aCtx = alphaCanvas.getContext('2d');

  cCtx.clearRect(0, 0, w, h);
  aCtx.fillStyle = '#000000';
  aCtx.fillRect(0, 0, w, h);

  const rand = mulberry32(1319);
  for (let i = 0; i < 18; i++) {
    const bx = 14 + (i / 17) * 100 + (rand() - 0.5) * 6;
    const tipX = bx + (rand() - 0.5) * 28;
    const tipY = 12 + rand() * 34;
    const baseW = 4 + rand() * 4;

    const grad = cCtx.createLinearGradient(bx, h, tipX, tipY);
    grad.addColorStop(0, '#2a4d24');
    grad.addColorStop(0.55, '#4c8036');
    grad.addColorStop(1, '#84b852');

    cCtx.fillStyle = grad;
    cCtx.beginPath();
    cCtx.moveTo(bx - baseW, h);
    cCtx.quadraticCurveTo((bx + tipX) * 0.5 - 3, (h + tipY) * 0.5, tipX, tipY);
    cCtx.quadraticCurveTo((bx + tipX) * 0.5 + 3, (h + tipY) * 0.5, bx + baseW, h);
    cCtx.closePath();
    cCtx.fill();

    aCtx.fillStyle = '#ffffff';
    aCtx.beginPath();
    aCtx.moveTo(bx - baseW, h);
    aCtx.quadraticCurveTo((bx + tipX) * 0.5 - 3, (h + tipY) * 0.5, tipX, tipY);
    aCtx.quadraticCurveTo((bx + tipX) * 0.5 + 3, (h + tipY) * 0.5, bx + baseW, h);
    aCtx.closePath();
    aCtx.fill();
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const alphaMap = new THREE.CanvasTexture(alphaCanvas);
  return { map, alphaMap };
}

/**
 * Manages the connected 2,400m x 2,400m 5-Region Leonida Open World:
 * 1. Vice Beachfront & Ocean Drive South Extension (bridging z=125..320 into Redrock)
 * 2. Downtown Vice Extensions (rooftop helipads, cranes, MacArthur Causeway Bridge & Island)
 * 3. Starlight Luxury Residence Hills (winding hill roads, retaining walls w/ colliders, rotated mansions,
 *    dense wind-swept hillside grass meadows)
 * 4. Mount Leonida Pine & Canyon Range (heightfield peaks, canyon river w/ Beer-Lambert shader, suspension bridge, tower, pines)
 * 5. Redrock Mojave Desert & Route 66 Outpost (full X: [-1200..1200], Z: [280..1200] coverage, saguaros, arches, Route 66, Airstrip)
 * + Spatial chunk culling via _cullableGroups so updateChunkCulling() actively culls distant chunks for 50-60 FPS
 * + True Atlantic/Bay seabed depth & sealed northApron/Bay seam + full Cannon-es body cleanup on dispose()
 */
export class RegionManager {
  constructor(scene, physicsWorld, { maxAnisotropy = 8, oceanSystem = null } = {}) {
    this.scene = scene;
    this.physicsWorld = physicsWorld;
    this.maxAnisotropy = maxAnisotropy;
    this.oceanSystem = oceanSystem || (typeof window !== 'undefined' ? window.__oceanSystem : null);
    this._physicsBodies = [];
    this._cullableGroups = [];
    this._meadowTimeUniform = { value: 0 };

    this.group = new THREE.Group();
    this.group.name = 'Leonida5RegionWorld';
    this.scene.add(this.group);

    this.bounds = {
      minX: -1200,
      maxX: 1200,
      minZ: -1200,
      maxZ: 1200,
    };

    this.cameraOccluders = [];
    this.obstacles = [];
    this.boxObstacles = [];
    this.neonMaterials = [];
    this.windsock = null;
    this.cranes = [];
    this.canyonWaterNormal = null;
    this.causewayDeckY = 10.5;
    this.suspensionBridgeY = 21.5;

    this._highwaySegments = [
      { ax: -820, az: -480, bx: -145, bz: -480, w: 18, ya: 0, yb: 0 },
      { ax: -820, az: -480, bx: -820, bz: 640, w: 18, ya: 0, yb: 0 },
      { ax: -820, az: 640, bx: 560, bz: 640, w: 18, ya: 0, yb: 0 },
      { ax: -145, az: -480, bx: -145, bz: -270, w: 18, ya: 0, yb: 0 },
      { ax: -145, az: 270, bx: -145, bz: 640, w: 18, ya: 0, yb: 0 },
      { ax: 0, az: 125, bx: 0, bz: 320, w: 18, ya: 0, yb: 0 },
      { ax: 0, az: -140, bx: 0, bz: -125, w: 18, ya: 0, yb: 0 },
      { ax: 0, az: 320, bx: 560, bz: 320, w: 14, ya: 0, yb: 0 },
      { ax: 560, az: 640, bx: 560, bz: 320, w: 14, ya: 0, yb: 0 },
    ];

    this._starlightRoadSegments = [
      { ax: -340, az: 60, bx: -470, bz: 85, w: 11, ya: 0, yb: 9.5 },
      { ax: -470, az: 85, bx: -600, bz: 110, w: 12, ya: 9.5, yb: 16.5 },
      { ax: -600, az: 110, bx: -710, bz: 65, w: 11, ya: 16.5, yb: 11.0 },
      { ax: -710, az: 65, bx: -820, bz: 55, w: 11, ya: 11.0, yb: 0 },
      { ax: -470, az: 85, bx: -500, bz: -95, w: 10, ya: 9.5, yb: 14.5 },
      { ax: -600, az: 110, bx: -580, bz: 265, w: 10, ya: 16.5, yb: 13.5 },
    ];

    this._mountainTrailSegments = [
      { ax: -520, az: -480, bx: -500, bz: -620, w: 8.5, ya: 0, yb: 9.5 },
      { ax: -500, az: -620, bx: -635, bz: -665, w: 8.5, ya: 9.5, yb: 16.5 },
      { ax: -635, az: -665, bx: -685, bz: -740, w: 8.5, ya: 16.5, yb: 21.5 },
      { ax: -765, az: -740, bx: -875, bz: -765, w: 8.5, ya: 21.5, yb: 30.0 },
      { ax: -875, az: -765, bx: -775, bz: -875, w: 8.5, ya: 30.0, yb: 44.0 },
      { ax: -775, az: -875, bx: -885, bz: -945, w: 9.5, ya: 44.0, yb: 54.0 },
    ];

    this._desertTrailSegments = [
      { ax: -460, az: 640, bx: -460, bz: 820, w: 12, ya: 0, yb: 0.4 },
      { ax: -460, az: 820, bx: -140, bz: 910, w: 10, ya: 0.4, yb: 1.5 },
      { ax: -140, az: 910, bx: 280, bz: 880, w: 10, ya: 1.5, yb: 1.8 },
      { ax: 280, az: 880, bx: 560, bz: 640, w: 10, ya: 1.8, yb: 0 },
    ];

    this._padFlattens = [
      { x: -600, z: 110, rInner: 36, rOuter: 56, y: 16.5 },
      { x: -500, z: -105, rInner: 28, rOuter: 46, y: 14.5 },
      { x: -580, z: 270, rInner: 28, rOuter: 46, y: 13.5 },
      { x: -705, z: -45, rInner: 26, rOuter: 44, y: 12.5 },
      { x: -455, z: 205, rInner: 26, rOuter: 44, y: 11.0 },
      { x: -885, z: -945, rInner: 26, rOuter: 48, y: 54.0 },
      { x: -460, z: 820, rInner: 175, rOuter: 215, y: 0.4 },
      { x: 80, z: 640, rInner: 48, rOuter: 76, y: 0.0 },
    ];

    this._disposables = [];

    this._buildTextures();
    this._buildSculptedRegionsTerrain();
    this._buildHighwayLoopAndConnectors();
    this._buildDowntownRooftopsAndCauseway();
    this._buildStarlightHillsRegion();
    this._buildMountLeonidaRegion();
    this._buildRedrockDesertRegion();
    this._buildOceanDriveSouthExtension();
    this._buildExpanded2400Perimeter();

    if (typeof window !== 'undefined') {
      window.__regionManager = this;
    }
  }

  _addBody(body) {
    if (!body || !this.physicsWorld) return body;
    this.physicsWorld.addBody(body);
    this._physicsBodies.push(body);
    return body;
  }

  _registerCullable(obj, x, z) {
    if (!obj) return;
    this._cullableGroups.push({ obj, x, z });
  }

  updateChunkCulling(focusPos, radiusSq) {
    if (!focusPos || !this._cullableGroups.length) return;
    const fx = focusPos.x;
    const fz = focusPos.z;
    for (let i = 0; i < this._cullableGroups.length; i++) {
      const g = this._cullableGroups[i];
      const dx = g.x - fx;
      const dz = g.z - fz;
      g.obj.visible = dx * dx + dz * dz <= radiusSq;
    }
  }

  _registerBoxCollider(centerX, centerZ, halfW, halfD) {
    this.boxObstacles.push({
      x: centerX,
      z: centerZ,
      halfW,
      halfD,
      minX: centerX - halfW,
      maxX: centerX + halfW,
      minZ: centerZ - halfD,
      maxZ: centerZ + halfD,
    });

    const r = Math.max(0.28, Math.min(1.8, Math.min(halfW, halfD)));
    const step = Math.max(1.0, r * 1.9);
    if (halfW <= r * 1.1 && halfD <= r * 1.1) {
      this.obstacles.push({ x: centerX, z: centerZ, radius: r });
      return;
    }
    if (halfW <= r * 1.25) {
      for (let z = centerZ - halfD + r; z <= centerZ + halfD - r + 0.01; z += step) {
        this.obstacles.push({ x: centerX, z, radius: r });
      }
      return;
    }
    if (halfD <= r * 1.25) {
      for (let x = centerX - halfW + r; x <= centerX + halfW - r + 0.01; x += step) {
        this.obstacles.push({ x, z: centerZ, radius: r });
      }
      return;
    }
    const ixMin = centerX - halfW + r;
    const ixMax = centerX + halfW - r;
    const izMin = centerZ - halfD + r;
    const izMax = centerZ + halfD - r;
    for (let z = izMin; z <= izMax + 0.01; z += step) {
      this.obstacles.push({ x: ixMin, z, radius: r });
      this.obstacles.push({ x: ixMax, z, radius: r });
    }
    for (let x = ixMin + step; x < ixMax - 0.01; x += step) {
      this.obstacles.push({ x, z: izMin, radius: r });
      this.obstacles.push({ x, z: izMax, radius: r });
    }
  }

  _registerRotatedBoxCollider(centerX, centerZ, halfW, halfD, yaw) {
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    if (Math.abs(sinY) < 0.08) {
      this._registerBoxCollider(centerX, centerZ, halfW, halfD);
      return;
    }
    if (Math.abs(cosY) < 0.08) {
      this._registerBoxCollider(centerX, centerZ, halfD, halfW);
      return;
    }

    const r = Math.max(0.45, Math.min(1.6, Math.min(halfW, halfD)));
    const step = Math.max(1.1, r * 1.8);
    const toWorld = (lx, lz) => ({
      x: centerX + lx * cosY + lz * sinY,
      z: centerZ - lx * sinY + lz * cosY,
    });

    const ix = Math.max(0, halfW - r);
    const iz = Math.max(0, halfD - r);
    for (let lz = -iz; lz <= iz + 0.01; lz += step) {
      const pL = toWorld(-ix, lz);
      const pR = toWorld(ix, lz);
      this.obstacles.push({ x: pL.x, z: pL.z, radius: r });
      this.obstacles.push({ x: pR.x, z: pR.z, radius: r });
    }
    for (let lx = -ix + step; lx < ix - 0.01; lx += step) {
      const pF = toWorld(lx, -iz);
      const pB = toWorld(lx, iz);
      this.obstacles.push({ x: pF.x, z: pF.z, radius: r });
      this.obstacles.push({ x: pB.x, z: pB.z, radius: r });
    }
  }

  _buildTextures() {
    this.asphaltTex = loadPbrTextureSet('asphalt', this.maxAnisotropy, 18, 90);
    this.concreteTex = loadPbrTextureSet('concrete', this.maxAnisotropy, 10, 10);
    this.stuccoTex = loadPbrTextureSet('stucco', this.maxAnisotropy, 4, 4);
    this.marbleTex = loadPbrTextureSet('marble', this.maxAnisotropy, 8, 8);
    this.woodTex = loadPbrTextureSet('wood_planks', this.maxAnisotropy, 6, 36);
    this.grassTex = loadPbrTextureSet('grass', this.maxAnisotropy, 44, 44);
    this.sandTex = loadPbrTextureSet('sand', this.maxAnisotropy, 56, 34);
    this.meadowBladeTex = createMeadowBladeTextures();
    this.canyonWaterNormal = createWaterNormalMap();
    this.canyonWaterNormal.repeat.set(8, 34);
    this.canyonWaterNormal.needsUpdate = true;
    this.mansionWinTex = createFacadeWindowTextures({
      cols: 6,
      rows: 2,
      frameColor: '#252c3b',
      seed: 902,
    });
  }

  getTerrainHeight(x, z) {
    // True Atlantic/Bay seabed depth east of shoreline/harbor (z < 280)
    if (x > 54 && z < -125) {
      return Math.max(-4.0, -0.24 - (x - 54) * 0.16);
    }
    if (x > WORLD.waterlineX - 3.0 && z >= -125 && z < 280) {
      return Math.max(-4.2, -0.22 - (x - (WORLD.waterlineX - 3.0)) * 0.18);
    }
    if (x >= -330 && x <= 190 && z >= -320 && z <= 335) {
      return 0.0;
    }

    let rawH = 0.0;

    if (x < -290 && z < -260) {
      const mWeight = smoothstep(-290, -410, x) * smoothstep(-260, -390, z);
      const peak1 = 84 * Math.exp(-((x + 960) ** 2 + (z + 960) ** 2) / (2 * 185 * 185));
      const peak2 = 66 * Math.exp(-((x + 560) ** 2 + (z + 920) ** 2) / (2 * 165 * 165));
      const peak3 = 52 * Math.exp(-((x + 885) ** 2 + (z + 945) ** 2) / (2 * 130 * 130));
      const foothills = 24 * fbm2D((x + 1200) * 0.0045, (z + 1200) * 0.0045, 4);
      const ridgeNoise = 14 * fbm2D((x + 300) * 0.009, (z + 500) * 0.009, 3);
      let mtn = peak1 + peak2 + peak3 + foothills + ridgeNoise;

      const gorgeCenterX = -725 + Math.sin(z * 0.012) * 26;
      const gorgeDist = Math.abs(x - gorgeCenterX);
      const gorgeSpan = smoothstep(-490, -560, z) * smoothstep(-1150, -1040, z);
      const gorgeMask = (1.0 - smoothstep(14, 48, gorgeDist)) * gorgeSpan;
      mtn = THREE.MathUtils.lerp(mtn, -2.2, gorgeMask);

      rawH += mtn * mWeight;
    }

    if (x < -290 && z >= -320 && z <= 460) {
      const hWeight =
        smoothstep(-290, -400, x) *
        smoothstep(-320, -210, z) *
        (1.0 - smoothstep(330, 460, z));
      const roll =
        16.5 * fbm2D((x + 900) * 0.0042, (z + 400) * 0.0042, 3) +
        9.0 * Math.exp(-((x + 600) ** 2 + (z - 110) ** 2) / (2 * 180 * 180));
      rawH += roll * hWeight;
    }

    if (z > 280) {
      const dWeight = smoothstep(280, 410, z);
      const dunes =
        5.8 * Math.sin(x * 0.018 + z * 0.011) * 0.5 +
        7.5 * fbm2D((x + 1200) * 0.0055, (z + 400) * 0.0055, 4);
      const mesa1 =
        28 *
        smoothstep(145, 72, Math.hypot(x - 360, z - 870)) *
        (0.75 + 0.25 * valueNoise2D(x * 0.02, z * 0.02));
      const mesa2 =
        24 *
        smoothstep(130, 62, Math.hypot(x + 860, z - 920)) *
        (0.75 + 0.25 * valueNoise2D(x * 0.025, z * 0.025));
      const mesa3 =
        20 *
        smoothstep(115, 58, Math.hypot(x - 760, z - 940));
      rawH += (Math.max(0, dunes) + mesa1 + mesa2 + mesa3) * dWeight;
    }

    for (let i = 0; i < this._padFlattens.length; i++) {
      const pad = this._padFlattens[i];
      const d = Math.hypot(x - pad.x, z - pad.z);
      if (d < pad.rOuter) {
        const w = 1.0 - smoothstep(pad.rInner, pad.rOuter, d);
        rawH = THREE.MathUtils.lerp(rawH, pad.y, w);
      }
    }

    const gradeSegments = (segs, shoulder) => {
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i];
        const res = distToSegment(x, z, s.ax, s.az, s.bx, s.bz);
        const halfW = s.w * 0.5 + 1.5;
        if (res.dist < halfW + shoulder) {
          const targetY = THREE.MathUtils.lerp(s.ya, s.yb, res.t);
          const w = 1.0 - smoothstep(halfW, halfW + shoulder, res.dist);
          rawH = THREE.MathUtils.lerp(rawH, targetY, w);
        }
      }
    };

    gradeSegments(this._highwaySegments, 16);
    gradeSegments(this._starlightRoadSegments, 11);
    gradeSegments(this._mountainTrailSegments, 9);
    gradeSegments(this._desertTrailSegments, 8);

    return rawH;
  }

  _buildSculptedRegionsTerrain() {
    this._createTerrainTile({
      name: 'MountLeonidaTerrain',
      minX: -1200,
      maxX: -300,
      minZ: -1200,
      maxZ: -280,
      segX: 120,
      segZ: 120,
      physStep: 10,
      texture: this.grassTex,
      colorFn: (x, y, z, out) => {
        const n = fbm2D(x * 0.02, z * 0.02, 2);
        if (y < 0.2) {
          out.setRGB(0.24, 0.21, 0.16);
        } else if (y < 18) {
          out.setRGB(0.18 + n * 0.06, 0.36 + n * 0.08, 0.19);
        } else if (y < 42) {
          const t = (y - 18) / 24;
          out.setRGB(
            THREE.MathUtils.lerp(0.2, 0.42, t),
            THREE.MathUtils.lerp(0.35, 0.39, t),
            THREE.MathUtils.lerp(0.19, 0.34, t)
          );
        } else {
          out.setRGB(0.46 + n * 0.1, 0.45 + n * 0.1, 0.44 + n * 0.1);
        }
      },
    });

    this._createTerrainTile({
      name: 'StarlightHillsTerrain',
      minX: -1200,
      maxX: -300,
      minZ: -280,
      maxZ: 280,
      segX: 100,
      segZ: 88,
      physStep: 10,
      texture: this.grassTex,
      colorFn: (x, y, z, out) => {
        const n = fbm2D(x * 0.015, z * 0.015, 2);
        out.setRGB(0.21 + n * 0.06, 0.43 + n * 0.08, 0.22 + n * 0.04);
      },
    });

    this._createTerrainTile({
      name: 'RedrockDesertTerrain',
      minX: -1200,
      maxX: 1200,
      minZ: 280,
      maxZ: 1200,
      segX: 160,
      segZ: 86,
      physStep: 16,
      texture: this.sandTex,
      colorFn: (x, y, z, out) => {
        const n = fbm2D(x * 0.016, z * 0.016, 2);
        if (y > 9.5) {
          const band = Math.sin(y * 1.4) * 0.05;
          out.setRGB(0.68 + band, 0.31 + band * 0.6, 0.19 + band * 0.4);
        } else {
          out.setRGB(0.76 + n * 0.1, 0.45 + n * 0.08, 0.27 + n * 0.05);
        }
      },
    });

    // Sealed X [-300..58], Z [-1200..-280] matching BiscayneNorthernBay (west edge x = 54) and eastOceanNorth (x = 56)
    const northApron = new THREE.Mesh(
      new THREE.PlaneGeometry(358, 920),
      new THREE.MeshStandardMaterial({
        map: this.grassTex.map,
        normalMap: this.grassTex.normalMap,
        color: '#34583c',
        roughness: 0.92,
        polygonOffset: true,
        polygonOffsetFactor: 3,
        polygonOffsetUnits: 3,
      })
    );
    northApron.rotation.x = -Math.PI / 2;
    northApron.position.set(-121, -0.02, -740);
    northApron.receiveShadow = true;
    this.group.add(northApron);

    const northFlatBody = new CANNON.Body({ mass: 0 });
    northFlatBody.addShape(new CANNON.Box(new CANNON.Vec3(179, 1, 460)));
    northFlatBody.position.set(-121, -1.02, -740);
    this._addBody(northFlatBody);
  }

  _createTerrainTile({ name, minX, maxX, minZ, maxZ, segX, segZ, physStep, texture, colorFn }) {
    const width = maxX - minX;
    const depth = maxZ - minZ;
    const geo = new THREE.PlaneGeometry(width, depth, segX, segZ);
    geo.rotateX(-Math.PI / 2);

    const cx = (minX + maxX) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const tmpCol = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const wx = cx + pos.getX(i);
      const wz = cz + pos.getZ(i);
      const wy = this.getTerrainHeight(wx, wz);
      pos.setY(i, wy);
      colorFn(wx, wy, wz, tmpCol);
      colors[i * 3] = tmpCol.r;
      colors[i * 3 + 1] = tmpCol.g;
      colors[i * 3 + 2] = tmpCol.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
      map: texture.map,
      normalMap: texture.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      vertexColors: true,
      roughness: 0.94,
      metalness: 0.02,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = name;
    mesh.position.set(cx, 0, cz);
    mesh.receiveShadow = true;
    this.group.add(mesh);
    this._disposables.push(geo, mat);

    const nx = Math.round(width / physStep);
    const nz = Math.round(depth / physStep);
    const matrix = [];
    for (let ix = 0; ix <= nx; ix++) {
      const col = [];
      const wx = minX + ix * physStep;
      for (let iz = 0; iz <= nz; iz++) {
        const wz = maxZ - iz * physStep;
        col.push(this.getTerrainHeight(wx, wz));
      }
      matrix.push(col);
    }

    const hfShape = new CANNON.Heightfield(matrix, { elementSize: physStep });
    const hfBody = new CANNON.Body({ mass: 0 });
    hfBody.addShape(hfShape);
    hfBody.position.set(minX, 0, maxZ);
    hfBody.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    this._addBody(hfBody);
  }

  _buildHighwayLoopAndConnectors() {
    const highwayMat = new THREE.MeshStandardMaterial({
      map: this.asphaltTex.map,
      roughnessMap: this.asphaltTex.roughnessMap,
      normalMap: this.asphaltTex.normalMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      color: '#323640',
      roughness: 0.78,
      metalness: 0.05,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    const centerLineMat = new THREE.MeshBasicMaterial({ color: '#f5b832' });
    const laneLineMat = new THREE.MeshBasicMaterial({ color: '#e6ebf2' });
    const guardrailMat = new THREE.MeshStandardMaterial({ color: '#9ea8b6', roughness: 0.42, metalness: 0.75 });
    const postMat = new THREE.MeshStandardMaterial({ color: '#39414e', roughness: 0.5, metalness: 0.7 });
    const poleMat = new THREE.MeshStandardMaterial({ color: '#272f3b', roughness: 0.38, metalness: 0.8 });
    const sodiumMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.45, 1.02, 0.58) });

    const railPostGeo = new THREE.BoxGeometry(0.14, 0.82, 0.14);
    const poleGeo = new THREE.CylinderGeometry(0.08, 0.12, 7.2, 8);
    const lampHeadGeo = new THREE.BoxGeometry(0.9, 0.18, 0.32);

    const centerLineMatrices = [];
    const laneDashMatrices = [];
    const railBeamMatrices = [];
    const railPostMatrices = [];
    const poleMatrices = [];
    const lampHeadMatrices = [];
    const dummy = new THREE.Object3D();

    const buildRoadStrip = (seg, isHighway = true, dirtMat = null) => {
      const dx = seg.bx - seg.ax;
      const dz = seg.bz - seg.az;
      const len = Math.hypot(dx, dz);
      const yaw = Math.atan2(dx, dz);
      const steps = Math.max(4, Math.ceil(len / 14));
      const halfW = seg.w * 0.5;

      const positions = [];
      const uvs = [];
      const indices = [];

      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const cx = THREE.MathUtils.lerp(seg.ax, seg.bx, t);
        const cz = THREE.MathUtils.lerp(seg.az, seg.bz, t);
        const cy = THREE.MathUtils.lerp(seg.ya, seg.yb, t) + 0.055;

        const nx = Math.cos(yaw);
        const nz = -Math.sin(yaw);

        positions.push(cx - nx * halfW, cy, cz - nz * halfW);
        positions.push(cx + nx * halfW, cy, cz + nz * halfW);
        uvs.push(0, (t * len) / 14, 1, (t * len) / 14);

        if (i < steps) {
          const row = i * 2;
          indices.push(row, row + 2, row + 1, row + 1, row + 2, row + 3);
        }
      }

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(indices);
      geo.computeVertexNormals();

      const mesh = new THREE.Mesh(geo, dirtMat || highwayMat);
      mesh.receiveShadow = true;
      this.group.add(mesh);
      this._disposables.push(geo);

      if (!dirtMat) {
        const pitch = Math.atan2(seg.yb - seg.ya, len);
        const midX = (seg.ax + seg.bx) * 0.5;
        const midZ = (seg.az + seg.bz) * 0.5;
        const midY = (seg.ya + seg.yb) * 0.5 + 0.065;
        const nx = Math.cos(yaw);
        const nz = -Math.sin(yaw);

        dummy.rotation.order = 'YXZ';
        dummy.rotation.set(-Math.PI / 2 - pitch, yaw, 0);
        for (const off of [-0.18, 0.18]) {
          dummy.position.set(midX + nx * off, midY, midZ + nz * off);
          dummy.scale.set(1, len, 1);
          dummy.updateMatrix();
          centerLineMatrices.push(dummy.matrix.clone());
        }

        if (isHighway && seg.w >= 16) {
          const dashCount = Math.floor(len / 12);
          dummy.rotation.order = 'YXZ';
          dummy.rotation.set(-Math.PI / 2 - pitch, yaw, 0);
          dummy.scale.set(1, 1, 1);
          for (let d = 0; d < dashCount; d++) {
            const dt = (d + 0.5) / dashCount;
            const lx = THREE.MathUtils.lerp(seg.ax, seg.bx, dt);
            const lz = THREE.MathUtils.lerp(seg.az, seg.bz, dt);
            const ly = THREE.MathUtils.lerp(seg.ya, seg.yb, dt) + 0.07;
            for (const laneOff of [-4.2, 4.2]) {
              dummy.position.set(lx + nx * laneOff, ly, lz + nz * laneOff);
              dummy.updateMatrix();
              laneDashMatrices.push(dummy.matrix.clone());
            }
          }
        }

        if (isHighway) {
          for (const side of [-1, 1]) {
            const rx = midX + nx * side * (halfW + 0.65);
            const rz = midZ + nz * side * (halfW + 0.65);
            const ry = midY + 0.55;

            dummy.rotation.order = 'YXZ';
            dummy.rotation.set(-pitch, yaw, 0);
            dummy.position.set(rx, ry, rz);
            dummy.scale.set(1, 1, len);
            dummy.updateMatrix();
            railBeamMatrices.push(dummy.matrix.clone());

            const railBody = new CANNON.Body({ mass: 0 });
            railBody.addShape(new CANNON.Box(new CANNON.Vec3(0.16, 0.45, len * 0.5)));
            railBody.position.set(rx, ry, rz);
            railBody.quaternion.setFromEuler(-pitch, yaw, 0, 'YXZ');
            this._addBody(railBody);

            this._registerRotatedBoxCollider(rx, rz, 0.22, len * 0.5, yaw);

            const postSteps = Math.max(2, Math.floor(len / 18));
            for (let p = 0; p <= postSteps; p++) {
              const pt = p / postSteps;
              const px = THREE.MathUtils.lerp(seg.ax, seg.bx, pt) + nx * side * (halfW + 0.72);
              const pz = THREE.MathUtils.lerp(seg.az, seg.bz, pt) + nz * side * (halfW + 0.72);
              const py = THREE.MathUtils.lerp(seg.ya, seg.yb, pt);
              dummy.position.set(px, py + 0.4, pz);
              dummy.rotation.set(0, yaw, 0);
              dummy.scale.set(1, 1, 1);
              dummy.updateMatrix();
              railPostMatrices.push(dummy.matrix.clone());
            }
          }

          const lightSteps = Math.max(2, Math.floor(len / 55));
          for (let l = 1; l < lightSteps; l++) {
            const lt = l / lightSteps;
            const side = l % 2 === 0 ? 1 : -1;
            const lx = THREE.MathUtils.lerp(seg.ax, seg.bx, lt) + nx * side * (halfW + 1.3);
            const lz = THREE.MathUtils.lerp(seg.az, seg.bz, lt) + nz * side * (halfW + 1.3);
            const ly = THREE.MathUtils.lerp(seg.ya, seg.yb, lt);

            dummy.position.set(lx, ly + 3.6, lz);
            dummy.rotation.set(0, yaw, 0);
            dummy.scale.set(1, 1, 1);
            dummy.updateMatrix();
            poleMatrices.push(dummy.matrix.clone());

            dummy.position.set(lx - nx * side * 0.5, ly + 7.1, lz - nz * side * 0.5);
            dummy.rotation.set(0, yaw + Math.PI / 2, 0);
            dummy.updateMatrix();
            lampHeadMatrices.push(dummy.matrix.clone());
          }
        }
      }
    };

    for (const seg of this._highwaySegments) {
      buildRoadStrip(seg, true, null);
    }
    for (const seg of this._starlightRoadSegments) {
      buildRoadStrip(seg, false, null);
    }

    const dirtMat = new THREE.MeshStandardMaterial({
      map: this.sandTex.map,
      normalMap: this.sandTex.normalMap,
      color: '#7a5d42',
      roughness: 0.94,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    for (const seg of this._mountainTrailSegments) {
      buildRoadStrip(seg, false, dirtMat);
    }
    const desertDirtMat = new THREE.MeshStandardMaterial({
      map: this.sandTex.map,
      normalMap: this.sandTex.normalMap,
      color: '#9c5c39',
      roughness: 0.95,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    for (const seg of this._desertTrailSegments) {
      buildRoadStrip(seg, false, desertDirtMat);
    }

    const centerLinesMesh = buildInstanced(new THREE.PlaneGeometry(0.14, 1.0), centerLineMat, centerLineMatrices);
    const laneDashesMesh = buildInstanced(new THREE.PlaneGeometry(0.14, 4.5), laneLineMat, laneDashMatrices);
    const railBeamsMesh = buildInstanced(new THREE.BoxGeometry(0.16, 0.28, 1.0), guardrailMat, railBeamMatrices, { castShadow: true });
    const rPosts = buildInstanced(railPostGeo, postMat, railPostMatrices, { castShadow: true });
    const lPoles = buildInstanced(poleGeo, poleMat, poleMatrices, { castShadow: true });
    const lHeads = buildInstanced(lampHeadGeo, sodiumMat, lampHeadMatrices);

    for (const m of [centerLinesMesh, laneDashesMesh, railBeamsMesh, rPosts, lPoles, lHeads]) {
      if (m) this.group.add(m);
    }

    const gantries = [
      { x: -145, z: -420, rotY: 0, title: 'MT LEONIDA', sub: 'NORTH INTERSTATE 95' },
      { x: -820, z: -120, rotY: 0, title: 'STARLIGHT HILLS', sub: 'LUXURY ESTATES EXIT' },
      { x: -480, z: 640, rotY: Math.PI / 2, title: 'REDROCK RT 66', sub: 'AIRSTRIP & OUTPOST' },
      { x: -145, z: 320, rotY: 0, title: 'VICE BEACH', sub: 'OCEAN DRIVE & HARBOR' },
    ];

    for (const g of gantries) {
      const grp = new THREE.Group();
      grp.position.set(g.x, 0, g.z);
      grp.rotation.y = g.rotY;

      for (const sx of [-10.2, 10.2]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 7.6, 8), guardrailMat);
        leg.position.set(sx, 3.8, 0);
        leg.castShadow = true;
        grp.add(leg);
        const legX = g.x + Math.cos(g.rotY) * sx;
        const legZ = g.z - Math.sin(g.rotY) * sx;
        this.obstacles.push({ x: legX, z: legZ, radius: 0.45 });

        const legBody = new CANNON.Body({ mass: 0 });
        legBody.addShape(new CANNON.Cylinder(0.24, 0.28, 7.6, 8));
        legBody.position.set(legX, 3.8, legZ);
        this._addBody(legBody);
      }
      const truss = new THREE.Mesh(new THREE.BoxGeometry(21.2, 0.75, 0.65), guardrailMat);
      truss.position.set(0, 7.3, 0);
      grp.add(truss);

      const signTex = createNeonSignTexture(g.title, {
        subtext: g.sub,
        color: '#46f59f',
        accentColor: '#ffe07d',
      });
      const signBoard = new THREE.Mesh(
        new THREE.BoxGeometry(9.6, 2.6, 0.25),
        new THREE.MeshBasicMaterial({ map: signTex })
      );
      signBoard.position.set(0, 7.4, 0.35);
      grp.add(signBoard);
      this.group.add(grp);
      this._registerCullable(grp, g.x, g.z);
    }
  }

  _buildDowntownRooftopsAndCauseway() {
    const helipadSites = [
      { x: -112, z: -30, y: 66.2 },
      { x: -182, z: -96, y: 86.2 },
      { x: -182, z: 96, y: 72.2 },
    ];
    const padMat = new THREE.MeshStandardMaterial({ color: '#2b323d', roughness: 0.65 });
    const hMarkMat = new THREE.MeshBasicMaterial({ color: '#ffd54f' });
    const beaconMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#3cf2ff').multiplyScalar(1.3) });

    for (const hs of helipadSites) {
      const pad = new THREE.Group();
      pad.position.set(hs.x, hs.y, hs.z);
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(6.8, 7.2, 0.35, 24), padMat);
      pad.add(disc);

      const ring = new THREE.Mesh(new THREE.RingGeometry(5.2, 5.7, 24), hMarkMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.2;
      pad.add(ring);

      const hBarL = new THREE.Mesh(new THREE.PlaneGeometry(0.65, 4.4), hMarkMat);
      hBarL.rotation.x = -Math.PI / 2;
      hBarL.position.set(-1.3, 0.2, 0);
      const hBarR = hBarL.clone();
      hBarR.position.x = 1.3;
      const hCross = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.65), hMarkMat);
      hCross.rotation.x = -Math.PI / 2;
      hCross.position.y = 0.2;
      pad.add(hBarL, hBarR, hCross);

      for (let a = 0; a < 8; a++) {
        const ang = (a / 8) * Math.PI * 2;
        const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.18, 6, 6), beaconMat);
        lamp.position.set(Math.cos(ang) * 6.4, 0.26, Math.sin(ang) * 6.4);
        pad.add(lamp);
      }
      this.group.add(pad);
      this._registerCullable(pad, hs.x, hs.z);
    }

    const craneMat = new THREE.MeshStandardMaterial({ color: '#e6a825', roughness: 0.48, metalness: 0.4 });
    const craneSites = [
      { x: -112, z: 28, y: 78 },
      { x: -262, z: -56, y: 92 },
    ];
    for (const cs of craneSites) {
      const craneGrp = new THREE.Group();
      const mast = new THREE.Mesh(new THREE.BoxGeometry(1.4, 18, 1.4), craneMat);
      mast.position.set(cs.x + 5, cs.y + 9, cs.z - 5);
      craneGrp.add(mast);

      const jibGroup = new THREE.Group();
      jibGroup.position.set(cs.x + 5, cs.y + 18, cs.z - 5);
      const jib = new THREE.Mesh(new THREE.BoxGeometry(24, 1.1, 1.1), craneMat);
      jib.position.x = 6;
      const counter = new THREE.Mesh(new THREE.BoxGeometry(5.5, 1.6, 2.2), new THREE.MeshStandardMaterial({ color: '#454a54' }));
      counter.position.x = -6.5;
      const warnLight = new THREE.Mesh(
        new THREE.SphereGeometry(0.32, 6, 6),
        new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff3658').multiplyScalar(1.4) })
      );
      warnLight.position.set(17.8, 0.8, 0);
      jibGroup.add(jib, counter, warnLight);
      craneGrp.add(jibGroup);
      this.group.add(craneGrp);
      this.cranes.push(jibGroup);
      this._registerCullable(craneGrp, cs.x, cs.z);
    }

    const bridgeZ = -310;
    const deckY = this.causewayDeckY;
    const concreteMat = new THREE.MeshStandardMaterial({
      map: this.concreteTex.map,
      normalMap: this.concreteTex.normalMap,
      color: '#cfd5df',
      roughness: 0.78,
    });
    const deckAsphaltMat = new THREE.MeshStandardMaterial({
      map: this.asphaltTex.map,
      normalMap: this.asphaltTex.normalMap,
      color: '#2c313b',
      roughness: 0.65,
    });
    const sodiumMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 1.0, 0.52) });
    const underPinkMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff38b8').multiplyScalar(1.35) });
    const underPurpleMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#9a42ff').multiplyScalar(1.35) });
    const poleMat = new THREE.MeshStandardMaterial({ color: '#242b36', roughness: 0.35, metalness: 0.8 });

    const causewayGrp = new THREE.Group();
    causewayGrp.name = 'MacArthurCausewayGroup';

    const buildBridgeRamp = (x0, x1, y0, y1) => {
      const span = Math.abs(x1 - x0);
      const midX = (x0 + x1) * 0.5;
      const midY = (y0 + y1) * 0.5;
      const slope = Math.atan2(y1 - y0, x1 - x0);
      const hyp = Math.hypot(span, y1 - y0);

      const rampMesh = new THREE.Mesh(new THREE.BoxGeometry(hyp, 0.8, 16), concreteMat);
      rampMesh.position.set(midX, midY - 0.4 * Math.cos(slope), bridgeZ);
      rampMesh.rotation.z = slope;
      rampMesh.receiveShadow = true;
      rampMesh.castShadow = true;
      causewayGrp.add(rampMesh);

      const roadTop = new THREE.Mesh(new THREE.PlaneGeometry(hyp, 14), deckAsphaltMat);
      roadTop.rotation.x = -Math.PI / 2;
      roadTop.position.set(midX, midY + 0.03, bridgeZ);
      roadTop.rotation.order = 'ZYX';
      roadTop.rotation.z = slope;
      causewayGrp.add(roadTop);

      const rampBody = new CANNON.Body({ mass: 0 });
      rampBody.addShape(new CANNON.Box(new CANNON.Vec3(hyp * 0.5, 0.4, 8)));
      rampBody.position.set(midX, midY - 0.4 * Math.cos(slope), bridgeZ);
      rampBody.quaternion.setFromEuler(0, 0, slope);
      this._addBody(rampBody);

      for (const sideZ of [-7.7, 7.7]) {
        const bMesh = new THREE.Mesh(new THREE.BoxGeometry(hyp, 0.95, 0.55), concreteMat);
        bMesh.position.set(midX, midY + 0.45, bridgeZ + sideZ);
        bMesh.rotation.z = slope;
        causewayGrp.add(bMesh);

        const bBody = new CANNON.Body({ mass: 0 });
        bBody.addShape(new CANNON.Box(new CANNON.Vec3(hyp * 0.5, 0.48, 0.28)));
        bBody.position.set(midX, midY + 0.45, bridgeZ + sideZ);
        bBody.quaternion.setFromEuler(0, 0, slope);
        this._addBody(bBody);
      }
    };

    buildBridgeRamp(-145, -35, 0, deckY);
    buildBridgeRamp(265, 372, deckY, 0.28);

    const spanLen = 300;
    const spanMidX = 115;
    const deck = new THREE.Mesh(new THREE.BoxGeometry(spanLen, 1.1, 16.6), concreteMat);
    deck.position.set(spanMidX, deckY - 0.55, bridgeZ);
    deck.castShadow = true;
    deck.receiveShadow = true;
    causewayGrp.add(deck);

    const deckRoad = new THREE.Mesh(new THREE.PlaneGeometry(spanLen, 14.4), deckAsphaltMat);
    deckRoad.rotation.x = -Math.PI / 2;
    deckRoad.position.set(spanMidX, deckY + 0.03, bridgeZ);
    deckRoad.receiveShadow = true;
    causewayGrp.add(deckRoad);

    for (const sideZ of [-7.7, 7.7]) {
      const barrier = new THREE.Mesh(new THREE.BoxGeometry(spanLen, 0.95, 0.55), concreteMat);
      barrier.position.set(spanMidX, deckY + 0.48, bridgeZ + sideZ);
      barrier.castShadow = true;
      causewayGrp.add(barrier);

      const bBody = new CANNON.Body({ mass: 0 });
      bBody.addShape(new CANNON.Box(new CANNON.Vec3(spanLen * 0.5, 0.48, 0.28)));
      bBody.position.set(spanMidX, deckY + 0.48, bridgeZ + sideZ);
      this._addBody(bBody);
    }

    const deckBody = new CANNON.Body({ mass: 0 });
    deckBody.addShape(new CANNON.Box(new CANNON.Vec3(spanLen * 0.5, 0.55, 8.3)));
    deckBody.position.set(spanMidX, deckY - 0.55, bridgeZ);
    this._addBody(deckBody);

    for (let px = -20; px <= 250; px += 30) {
      for (const pzOff of [-5.5, 5.5]) {
        const pier = new THREE.Mesh(new THREE.BoxGeometry(2.6, deckY + 1.5, 2.6), concreteMat);
        pier.position.set(px, (deckY - 1.5) * 0.5, bridgeZ + pzOff);
        pier.castShadow = true;
        pier.receiveShadow = true;
        causewayGrp.add(pier);

        const glowMat = (px / 30) % 2 === 0 ? underPinkMat : underPurpleMat;
        const glowCollar = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.55, 2.8), glowMat);
        glowCollar.position.set(px, 3.2, bridgeZ + pzOff);
        causewayGrp.add(glowCollar);

        const pierCol = new CANNON.Body({ mass: 0 });
        pierCol.addShape(new CANNON.Box(new CANNON.Vec3(1.3, 5, 1.3)));
        pierCol.position.set(px, 4.5, bridgeZ + pzOff);
        this._addBody(pierCol);
        this._registerBoxCollider(px, bridgeZ + pzOff, 1.4, 1.4);
      }

      const capBeam = new THREE.Mesh(new THREE.BoxGeometry(2.8, 1.3, 15.0), concreteMat);
      capBeam.position.set(px, deckY - 1.4, bridgeZ);
      causewayGrp.add(capBeam);

      if (((px + 20) / 30) % 2 === 0) {
        const underLight = new THREE.PointLight(px % 60 === 40 ? '#ff38b8' : '#9a42ff', 22, 46, 1.5);
        underLight.position.set(px, 4.2, bridgeZ);
        causewayGrp.add(underLight);
      }

      for (const sideZ of [-7.5, 7.5]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 6.2, 8), poleMat);
        post.position.set(px, deckY + 3.1, bridgeZ + sideZ);
        causewayGrp.add(post);

        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, 1.8), poleMat);
        arm.position.set(px, deckY + 6.1, bridgeZ + sideZ - Math.sign(sideZ) * 0.85);
        causewayGrp.add(arm);

        const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.14, 0.8), sodiumMat);
        bulb.position.set(px, deckY + 6.02, bridgeZ + sideZ - Math.sign(sideZ) * 1.65);
        causewayGrp.add(bulb);
      }
    }

    const islandPad = new THREE.Mesh(new THREE.CylinderGeometry(42, 44, 1.2, 28), concreteMat);
    islandPad.position.set(408, -0.32, bridgeZ);
    islandPad.receiveShadow = true;
    causewayGrp.add(islandPad);

    const islandRoad = new THREE.Mesh(new THREE.RingGeometry(14, 38, 28), deckAsphaltMat);
    islandRoad.rotation.x = -Math.PI / 2;
    islandRoad.position.set(408, 0.29, bridgeZ);
    islandRoad.receiveShadow = true;
    causewayGrp.add(islandRoad);

    const islandBody = new CANNON.Body({ mass: 0 });
    islandBody.addShape(new CANNON.Cylinder(42, 44, 1.2, 20));
    islandBody.position.set(408, -0.32, bridgeZ);
    this._addBody(islandBody);

    this.group.add(causewayGrp);
    this._registerCullable(causewayGrp, 140, bridgeZ);
  }

  _buildStarlightHillsRegion() {
    const stuccoMat = new THREE.MeshStandardMaterial({
      map: this.stuccoTex.map,
      normalMap: this.stuccoTex.normalMap,
      color: '#f4eee6',
      roughness: 0.72,
    });
    const darkWoodMat = new THREE.MeshStandardMaterial({
      map: this.woodTex.map,
      color: '#5a3b28',
      roughness: 0.75,
    });
    const marbleMat = new THREE.MeshStandardMaterial({
      map: this.marbleTex.map,
      normalMap: this.marbleTex.normalMap,
      color: '#ece4da',
      roughness: 0.45,
    });
    const glassMat = new THREE.MeshPhysicalMaterial({
      map: this.mansionWinTex.map,
      emissiveMap: this.mansionWinTex.emissiveMap,
      emissive: new THREE.Color('#ffdca8'),
      emissiveIntensity: 0.52,
      roughness: 0.1,
      metalness: 0.2,
      clearcoat: 0.92,
    });
    const poolWaterMat = new THREE.MeshPhysicalMaterial({
      color: '#20e2f0',
      emissive: '#0c88a6',
      emissiveIntensity: 0.48,
      roughness: 0.08,
      clearcoat: 0.95,
    });
    const hedgeMat = new THREE.MeshStandardMaterial({ color: '#275b32', roughness: 0.9 });
    const retainingMat = new THREE.MeshStandardMaterial({
      map: this.concreteTex.map,
      normalMap: this.concreteTex.normalMap,
      color: '#b7aea2',
      roughness: 0.86,
    });

    const wallSpecs = [
      { x: -450, z: 66, len: 64, rotY: -0.22 },
      { x: -575, z: 145, len: 74, rotY: -0.18 },
      { x: -690, z: 82, len: 58, rotY: 0.35 },
    ];
    for (const ws of wallSpecs) {
      const wy = this.getTerrainHeight(ws.x, ws.z);
      const wall = new THREE.Mesh(new THREE.BoxGeometry(ws.len, 3.2, 1.1), retainingMat);
      wall.position.set(ws.x, wy + 0.8, ws.z);
      wall.rotation.y = ws.rotY;
      wall.castShadow = true;
      wall.receiveShadow = true;
      this.group.add(wall);
      this._registerCullable(wall, ws.x, ws.z);

      const wBody = new CANNON.Body({ mass: 0 });
      wBody.addShape(new CANNON.Box(new CANNON.Vec3(ws.len * 0.5, 1.6, 0.55)));
      wBody.position.set(ws.x, wy + 0.8, ws.z);
      wBody.quaternion.setFromEuler(0, ws.rotY, 0);
      this._addBody(wBody);

      this._registerRotatedBoxCollider(ws.x, ws.z, ws.len * 0.5, 0.65, ws.rotY);
    }

    const mansions = [
      { x: -600, z: 110, y: 16.5, scale: 1.38, isSafehouse: true, yaw: Math.PI * 0.5 },
      { x: -500, z: -105, y: 14.5, scale: 1.0, isSafehouse: false, yaw: 0.25 },
      { x: -580, z: 270, y: 13.5, scale: 1.05, isSafehouse: false, yaw: -0.35 },
      { x: -705, z: -45, y: 12.5, scale: 0.96, isSafehouse: false, yaw: 0.65 },
      { x: -455, z: 205, y: 11.0, scale: 0.94, isSafehouse: false, yaw: 0.15 },
    ];

    for (const m of mansions) {
      const grp = new THREE.Group();
      grp.position.set(m.x, m.y, m.z);
      grp.rotation.y = m.yaw;
      const s = m.scale;

      const deck = new THREE.Mesh(new THREE.BoxGeometry(28 * s, 1.4, 24 * s), marbleMat);
      deck.position.y = 0.2;
      deck.receiveShadow = true;
      deck.castShadow = true;
      grp.add(deck);

      const wing1 = new THREE.Mesh(new THREE.BoxGeometry(16 * s, 4.6 * s, 12 * s), stuccoMat);
      wing1.position.set(-4 * s, 0.9 + 2.3 * s, -2 * s);
      wing1.castShadow = true;
      wing1.receiveShadow = true;
      grp.add(wing1);

      const glassWall = new THREE.Mesh(new THREE.BoxGeometry(13.5 * s, 4.1 * s, 9.5 * s), glassMat);
      glassWall.position.set(3.5 * s, 0.9 + 2.05 * s, 2.5 * s);
      glassWall.castShadow = true;
      grp.add(glassWall);

      const upper = new THREE.Mesh(new THREE.BoxGeometry(18 * s, 4.0 * s, 11 * s), stuccoMat);
      upper.position.set(-1 * s, 0.9 + 6.4 * s, -0.5 * s);
      upper.castShadow = true;
      grp.add(upper);

      const soffit = new THREE.Mesh(new THREE.BoxGeometry(18.6 * s, 0.35, 11.6 * s), darkWoodMat);
      soffit.position.set(-1 * s, 0.9 + 4.4 * s, -0.5 * s);
      grp.add(soffit);

      const poolRim = new THREE.Mesh(new THREE.BoxGeometry(9.6 * s, 1.2, 6.2 * s), marbleMat);
      poolRim.position.set(9.2 * s, 0.3, -4.8 * s);
      grp.add(poolRim);
      const poolWater = new THREE.Mesh(new THREE.BoxGeometry(8.8 * s, 0.9, 5.4 * s), poolWaterMat);
      poolWater.position.set(9.2 * s, 0.5, -4.8 * s);
      grp.add(poolWater);

      for (const hz of [-10.8 * s, 10.8 * s]) {
        const hedge = new THREE.Mesh(new THREE.BoxGeometry(22 * s, 1.3, 1.15), hedgeMat);
        hedge.position.set(0, 1.45, hz);
        hedge.castShadow = true;
        grp.add(hedge);
      }

      if (m.isSafehouse) {
        const neonAccent = new THREE.Mesh(
          new THREE.BoxGeometry(18.2 * s, 0.22, 11.2 * s),
          new THREE.MeshBasicMaterial({ color: new THREE.Color('#3cf2ff').multiplyScalar(1.2) })
        );
        neonAccent.position.set(-1 * s, 0.9 + 8.45 * s, -0.5 * s);
        grp.add(neonAccent);

        const sSignTex = createNeonSignTexture('STARLIGHT', {
          subtext: 'SAFEHOUSE MANSION',
          color: '#ff4eb8',
          accentColor: '#3cf2ff',
        });
        const sSign = new THREE.Mesh(
          new THREE.PlaneGeometry(9.0, 2.5),
          new THREE.MeshBasicMaterial({ map: sSignTex })
        );
        sSign.position.set(-1 * s, 0.9 + 9.8 * s, 5.6 * s);
        grp.add(sSign);

        const sLight = new THREE.PointLight('#3cf2ff', 22, 42, 1.5);
        sLight.position.set(8 * s, 5.5, -4 * s);
        grp.add(sLight);
      }

      this.group.add(grp);
      this.cameraOccluders.push(wing1, upper, glassWall);
      this._registerCullable(grp, m.x, m.z);

      const cosY = Math.cos(m.yaw);
      const sinY = Math.sin(m.yaw);
      const addRotatedBox = (lx, ly, lz, hx, hy, hz) => {
        const wx = m.x + lx * cosY + lz * sinY;
        const wz = m.z - lx * sinY + lz * cosY;
        const b = new CANNON.Body({ mass: 0 });
        b.addShape(new CANNON.Box(new CANNON.Vec3(hx, hy, hz)));
        b.position.set(wx, m.y + ly, wz);
        b.quaternion.setFromEuler(0, m.yaw, 0);
        this._addBody(b);
      };

      addRotatedBox(0, 0.2, 0, 14 * s, 0.7, 12 * s);
      addRotatedBox(-4 * s, 0.9 + 2.3 * s, -2 * s, 8 * s, 2.3 * s, 6 * s);
      addRotatedBox(3.5 * s, 0.9 + 2.05 * s, 2.5 * s, 6.75 * s, 2.05 * s, 4.75 * s);
      addRotatedBox(-1 * s, 0.9 + 6.4 * s, -0.5 * s, 9 * s, 2.0 * s, 5.5 * s);
      this._registerRotatedBoxCollider(m.x, m.z, 12 * s, 10 * s, m.yaw);
    }

    this._scatterHillsideFoliage();
    this._buildHillsideGrassMeadows();
  }

  _scatterHillsideFoliage() {
    const rand = mulberry32(3031);
    const trunkGeo = new THREE.CylinderGeometry(0.14, 0.24, 5.6, 7);
    const trunkMat = new THREE.MeshStandardMaterial({ color: '#6b5340', roughness: 0.9 });
    const crownGeo = new THREE.ConeGeometry(1.75, 4.4, 8);
    const crownMat = new THREE.MeshStandardMaterial({ color: '#2b6136', roughness: 0.85 });

    // Spatial 2x2 chunking across Starlight Hills so updateChunkCulling culls far hills cleanly
    const chunks = new Map();
    const dummy = new THREE.Object3D();

    for (let i = 0; i < 160; i++) {
      const tx = -1080 + rand() * 720;
      const tz = -220 + rand() * 480;
      if (this._padFlattens.some((p) => Math.hypot(tx - p.x, tz - p.z) < p.rOuter * 0.78)) continue;
      if (this._starlightRoadSegments.some((s) => distToSegment(tx, tz, s.ax, s.az, s.bx, s.bz).dist < 10)) continue;
      const ty = this.getTerrainHeight(tx, tz);
      const sc = 0.85 + rand() * 0.65;

      const cx = tx < -720 ? -900 : -540;
      const cz = tz < 20 ? -100 : 140;
      const key = `${cx}_${cz}`;
      if (!chunks.has(key)) chunks.set(key, { cx, cz, trunks: [], crowns: [] });
      const ch = chunks.get(key);

      dummy.position.set(tx, ty + 2.8 * sc, tz);
      dummy.rotation.set((rand() - 0.5) * 0.08, rand() * Math.PI * 2, (rand() - 0.5) * 0.08);
      dummy.scale.setScalar(sc);
      dummy.updateMatrix();
      ch.trunks.push(dummy.matrix.clone());

      dummy.position.set(tx, ty + 5.8 * sc, tz);
      dummy.updateMatrix();
      ch.crowns.push(dummy.matrix.clone());
    }

    for (const ch of chunks.values()) {
      const grp = new THREE.Group();
      const tMesh = buildInstanced(trunkGeo, trunkMat, ch.trunks, { castShadow: true });
      const cMesh = buildInstanced(crownGeo, crownMat, ch.crowns, { castShadow: true, receiveShadow: true });
      if (tMesh) grp.add(tMesh);
      if (cMesh) grp.add(cMesh);
      this.group.add(grp);
      this._registerCullable(grp, ch.cx, ch.cz);
    }
  }

  /**
   * Dense wind-swept crossed grass blade tufts across Starlight Hills & Mount Leonida foothills
   * with vertex wind animation and spatial chunk culling for 50-60 FPS.
   */
  _buildHillsideGrassMeadows() {
    const rand = mulberry32(4812);
    const pA = new THREE.PlaneGeometry(1.15, 0.88);
    pA.translate(0, 0.44, 0);
    const pB = new THREE.PlaneGeometry(1.15, 0.88);
    pB.rotateY(Math.PI / 3);
    pB.translate(0, 0.44, 0);
    const pC = new THREE.PlaneGeometry(1.15, 0.88);
    pC.rotateY(-Math.PI / 3);
    pC.translate(0, 0.44, 0);

    const tuftGeo = new THREE.BufferGeometry();
    const pos = new Float32Array([
      ...pA.attributes.position.array,
      ...pB.attributes.position.array,
      ...pC.attributes.position.array,
    ]);
    const uv = new Float32Array([
      ...pA.attributes.uv.array,
      ...pB.attributes.uv.array,
      ...pC.attributes.uv.array,
    ]);
    const vCountA = pA.attributes.position.count;
    const vCountB = pB.attributes.position.count;
    const idx = [
      ...pA.index.array,
      ...pB.index.array.map((i) => i + vCountA),
      ...pC.index.array.map((i) => i + vCountA + vCountB),
    ];
    tuftGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    tuftGeo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    tuftGeo.setIndex(idx);
    tuftGeo.computeVertexNormals();
    pA.dispose();
    pB.dispose();
    pC.dispose();

    const meadowMat = new THREE.MeshStandardMaterial({
      map: this.meadowBladeTex.map,
      alphaMap: this.meadowBladeTex.alphaMap,
      alphaTest: 0.35,
      roughness: 0.85,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });
    const timeUniform = this._meadowTimeUniform;
    meadowMat.customProgramCacheKey = () => 'vcMeadowWind_v1';
    meadowMat.onBeforeCompile = (shader) => {
      shader.uniforms.uMeadowTime = timeUniform;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\nuniform float uMeadowTime;`)
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           vec4 instWorld = vec4(transformed, 1.0);
           #ifdef USE_INSTANCING
             instWorld = instanceMatrix * instWorld;
           #endif
           float bladeH = clamp(position.y / 0.88, 0.0, 1.0);
           float gust = sin(uMeadowTime * 2.1 + instWorld.x * 0.14 + instWorld.z * 0.09)
                      + cos(uMeadowTime * 1.45 - instWorld.z * 0.17) * 0.5;
           transformed.x += gust * 0.16 * bladeH * bladeH;
           transformed.z += gust * 0.09 * bladeH * bladeH;`
        );
    };

    const chunks = new Map();
    const dummy = new THREE.Object3D();

    for (let i = 0; i < 1800; i++) {
      const gx = -1080 + rand() * 720;
      const gz = -560 + rand() * 820;
      if (this._padFlattens.some((p) => Math.hypot(gx - p.x, gz - p.z) < p.rOuter * 0.85)) continue;
      if (this._starlightRoadSegments.some((s) => distToSegment(gx, gz, s.ax, s.az, s.bx, s.bz).dist < 8.5)) continue;
      if (this._highwaySegments.some((s) => distToSegment(gx, gz, s.ax, s.az, s.bx, s.bz).dist < 13)) continue;
      if (this._mountainTrailSegments.some((s) => distToSegment(gx, gz, s.ax, s.az, s.bx, s.bz).dist < 7.5)) continue;

      const gy = this.getTerrainHeight(gx, gz);
      if (gy < 1.2 || gy > 28) continue;

      const cx = Math.floor((gx + 1200) / 260) * 260 - 1070;
      const cz = Math.floor((gz + 600) / 260) * 260 - 470;
      const key = `${cx}_${cz}`;
      if (!chunks.has(key)) chunks.set(key, { cx, cz, matrices: [] });

      dummy.position.set(gx, gy - 0.04, gz);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.set(0.85 + rand() * 0.8, 0.75 + rand() * 0.75, 0.85 + rand() * 0.8);
      dummy.updateMatrix();
      chunks.get(key).matrices.push(dummy.matrix.clone());
    }

    for (const ch of chunks.values()) {
      const mesh = buildInstanced(tuftGeo, meadowMat, ch.matrices, { receiveShadow: true });
      if (mesh) {
        mesh.name = `MeadowGrass_${ch.cx}_${ch.cz}`;
        this.group.add(mesh);
        this._registerCullable(mesh, ch.cx, ch.cz);
      }
    }
    this._disposables.push(tuftGeo, meadowMat);
  }

  _buildMountLeonidaRegion() {
    const riverGeo = new THREE.PlaneGeometry(52, 620, 14, 40);
    riverGeo.rotateX(-Math.PI / 2);
    const rPos = riverGeo.attributes.position;
    for (let i = 0; i < rPos.count; i++) {
      const rz = -840 + rPos.getZ(i);
      const rx = -725 + Math.sin(rz * 0.012) * 26 + rPos.getX(i);
      rPos.setX(i, rx);
    }
    riverGeo.computeVertexNormals();

    const riverMat = this.oceanSystem?.createWaterMaterial
      ? this.oceanSystem.createWaterMaterial({ isRiver: true })
      : new THREE.MeshPhysicalMaterial({
          color: '#197996',
          roughness: 0.14,
          metalness: 0.12,
          clearcoat: 0.8,
          normalMap: this.canyonWaterNormal,
          normalScale: new THREE.Vector2(0.75, 0.75),
          transparent: true,
          opacity: 0.92,
        });
    const riverMesh = new THREE.Mesh(riverGeo, riverMat);
    riverMesh.position.set(0, -0.45, -840);
    riverMesh.receiveShadow = true;
    this.group.add(riverMesh);
    this._registerCullable(riverMesh, -725, -840);

    const bridgeCenterX = -725;
    const bridgeZ = -740;
    const bridgeY = this.suspensionBridgeY;
    const bridgeSpan = 80;

    const timberMat = new THREE.MeshStandardMaterial({
      map: this.woodTex.map,
      normalMap: this.woodTex.normalMap,
      color: '#7c5334',
      roughness: 0.85,
    });
    const cableMat = new THREE.MeshStandardMaterial({ color: '#3a424d', roughness: 0.4, metalness: 0.82 });

    const bridgeGrp = new THREE.Group();
    const plankCount = 46;
    const plankGeo = new THREE.BoxGeometry(1.55, 0.28, 7.6);
    const plankMatrices = [];
    const dummy = new THREE.Object3D();
    for (let i = 0; i < plankCount; i++) {
      const px = bridgeCenterX - bridgeSpan * 0.5 + (i + 0.5) * (bridgeSpan / plankCount);
      dummy.position.set(px, bridgeY - 0.14, bridgeZ);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      plankMatrices.push(dummy.matrix.clone());
    }
    const planks = buildInstanced(plankGeo, timberMat, plankMatrices, { castShadow: true, receiveShadow: true });
    if (planks) bridgeGrp.add(planks);

    const deckBody = new CANNON.Body({ mass: 0 });
    deckBody.addShape(new CANNON.Box(new CANNON.Vec3(bridgeSpan * 0.5, 0.25, 3.8)));
    deckBody.position.set(bridgeCenterX, bridgeY - 0.25, bridgeZ);
    this._addBody(deckBody);

    for (const towerX of [bridgeCenterX - 28, bridgeCenterX + 28]) {
      for (const sideZ of [-3.6, 3.6]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.65, 11.5, 0.65), timberMat);
        post.position.set(towerX, bridgeY + 4.8, bridgeZ + sideZ);
        post.castShadow = true;
        bridgeGrp.add(post);
      }
      const crossBeam = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.75, 8.2), timberMat);
      crossBeam.position.set(towerX, bridgeY + 10.2, bridgeZ);
      bridgeGrp.add(crossBeam);

      const pier = new THREE.Mesh(new THREE.BoxGeometry(2.2, 18, 8.0), timberMat);
      pier.position.set(towerX, bridgeY - 9.0, bridgeZ);
      bridgeGrp.add(pier);
    }

    for (const sideZ of [-3.55, 3.55]) {
      const catCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(bridgeCenterX - bridgeSpan * 0.5, bridgeY + 0.8, bridgeZ + sideZ),
        new THREE.Vector3(bridgeCenterX - 28, bridgeY + 10.2, bridgeZ + sideZ),
        new THREE.Vector3(bridgeCenterX, bridgeY + 2.8, bridgeZ + sideZ),
        new THREE.Vector3(bridgeCenterX + 28, bridgeY + 10.2, bridgeZ + sideZ),
        new THREE.Vector3(bridgeCenterX + bridgeSpan * 0.5, bridgeY + 0.8, bridgeZ + sideZ),
      ]);
      const cableGeo = new THREE.TubeGeometry(catCurve, 28, 0.085, 6, false);
      const cableMesh = new THREE.Mesh(cableGeo, cableMat);
      cableMesh.castShadow = true;
      bridgeGrp.add(cableMesh);

      const rail = new THREE.Mesh(new THREE.BoxGeometry(bridgeSpan, 0.14, 0.14), timberMat);
      rail.position.set(bridgeCenterX, bridgeY + 1.05, bridgeZ + sideZ);
      bridgeGrp.add(rail);

      for (let hx = -36; hx <= 36; hx += 6) {
        const hPt = catCurve.getPointAt((hx + bridgeSpan * 0.5) / bridgeSpan);
        const hLen = Math.max(0.4, hPt.y - bridgeY);
        const hanger = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, hLen, 5), cableMat);
        hanger.position.set(hPt.x, bridgeY + hLen * 0.5, bridgeZ + sideZ);
        bridgeGrp.add(hanger);
      }

      const rCol = new CANNON.Body({ mass: 0 });
      rCol.addShape(new CANNON.Box(new CANNON.Vec3(bridgeSpan * 0.5, 0.75, 0.18)));
      rCol.position.set(bridgeCenterX, bridgeY + 0.75, bridgeZ + sideZ);
      this._addBody(rCol);
    }
    this.group.add(bridgeGrp);
    this._registerCullable(bridgeGrp, bridgeCenterX, bridgeZ);

    const tx = -885;
    const tz = -945;
    const ty = 54.0;
    const tower = new THREE.Group();
    tower.position.set(tx, ty, tz);
    for (const lx of [-2.4, 2.4]) {
      for (const lz of [-2.4, 2.4]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.4, 12, 0.4), timberMat);
        leg.position.set(lx, 6, lz);
        leg.castShadow = true;
        tower.add(leg);
      }
    }
    const obsDeck = new THREE.Mesh(new THREE.BoxGeometry(8.2, 0.45, 8.2), timberMat);
    obsDeck.position.y = 12.0;
    obsDeck.castShadow = true;
    tower.add(obsDeck);

    const cabin = new THREE.Mesh(new THREE.BoxGeometry(5.2, 3.2, 5.2), timberMat);
    cabin.position.y = 13.8;
    cabin.castShadow = true;
    tower.add(cabin);

    const roof = new THREE.Mesh(new THREE.ConeGeometry(4.4, 2.2, 4), new THREE.MeshStandardMaterial({ color: '#39523f', roughness: 0.7 }));
    roof.position.y = 16.5;
    roof.rotation.y = Math.PI / 4;
    tower.add(roof);

    const towerBeacon = new THREE.PointLight('#ffba66', 18, 36, 1.5);
    towerBeacon.position.set(0, 14.2, 0);
    tower.add(towerBeacon);
    this.group.add(tower);
    this._registerCullable(tower, tx, tz);
    this._registerBoxCollider(tx, tz, 3.0, 3.0);

    const towerBody = new CANNON.Body({ mass: 0 });
    towerBody.addShape(new CANNON.Box(new CANNON.Vec3(3.0, 8.0, 3.0)));
    towerBody.position.set(tx, ty + 8.0, tz);
    this._addBody(towerBody);

    const rand = mulberry32(7171);
    const trunkGeo = new THREE.CylinderGeometry(0.16, 0.34, 6.4, 7);
    const trunkMat = new THREE.MeshStandardMaterial({ color: '#4d3626', roughness: 0.94 });
    const bough1Geo = new THREE.ConeGeometry(2.5, 4.4, 8);
    const bough2Geo = new THREE.ConeGeometry(1.9, 3.8, 8);
    const bough3Geo = new THREE.ConeGeometry(1.2, 3.0, 7);
    const pineMat = new THREE.MeshStandardMaterial({ color: '#214d2e', roughness: 0.86 });
    const boulderGeo = new THREE.DodecahedronGeometry(1.4, 1);
    const boulderMat = new THREE.MeshStandardMaterial({ color: '#6b6a68', roughness: 0.93 });

    const pineChunks = new Map();

    for (let i = 0; i < 420; i++) {
      const px = -1150 + rand() * 810;
      const pz = -1150 + rand() * 820;
      if (this._padFlattens.some((p) => Math.hypot(px - p.x, pz - p.z) < p.rOuter * 0.72)) continue;
      if (this._mountainTrailSegments.some((s) => distToSegment(px, pz, s.ax, s.az, s.bx, s.bz).dist < 9.5)) continue;

      const py = this.getTerrainHeight(px, pz);
      if (py < 0.8 || py > 62) continue;

      const cx = px < -750 ? -950 : -550;
      const cz = pz < -740 ? -950 : -540;
      const key = `${cx}_${cz}`;
      if (!pineChunks.has(key)) pineChunks.set(key, { cx, cz, t: [], b1: [], b2: [], b3: [], r: [] });
      const ch = pineChunks.get(key);

      const sc = 0.85 + rand() * 0.85;
      dummy.position.set(px, py + 3.0 * sc, pz);
      dummy.rotation.set((rand() - 0.5) * 0.08, rand() * Math.PI * 2, (rand() - 0.5) * 0.08);
      dummy.scale.setScalar(sc);
      dummy.updateMatrix();
      ch.t.push(dummy.matrix.clone());

      dummy.position.set(px, py + 5.2 * sc, pz);
      dummy.updateMatrix();
      ch.b1.push(dummy.matrix.clone());

      dummy.position.set(px, py + 7.4 * sc, pz);
      dummy.updateMatrix();
      ch.b2.push(dummy.matrix.clone());

      dummy.position.set(px, py + 9.4 * sc, pz);
      dummy.updateMatrix();
      ch.b3.push(dummy.matrix.clone());
    }

    for (let i = 0; i < 160; i++) {
      const rx = -1140 + rand() * 780;
      const rz = -1140 + rand() * 780;
      if (this._mountainTrailSegments.some((s) => distToSegment(rx, rz, s.ax, s.az, s.bx, s.bz).dist < 8.5)) continue;
      const ry = this.getTerrainHeight(rx, rz);
      const cx = rx < -750 ? -950 : -550;
      const cz = rz < -740 ? -950 : -540;
      const key = `${cx}_${cz}`;
      if (!pineChunks.has(key)) pineChunks.set(key, { cx, cz, t: [], b1: [], b2: [], b3: [], r: [] });

      dummy.position.set(rx, ry + 0.3, rz);
      dummy.rotation.set(rand() * 3, rand() * 3, rand() * 3);
      dummy.scale.set(0.7 + rand() * 1.6, 0.5 + rand() * 0.9, 0.7 + rand() * 1.6);
      dummy.updateMatrix();
      pineChunks.get(key).r.push(dummy.matrix.clone());
    }

    for (const ch of pineChunks.values()) {
      const grp = new THREE.Group();
      const meshes = [
        buildInstanced(trunkGeo, trunkMat, ch.t, { castShadow: true }),
        buildInstanced(bough1Geo, pineMat, ch.b1, { castShadow: true, receiveShadow: true }),
        buildInstanced(bough2Geo, pineMat, ch.b2, { castShadow: true, receiveShadow: true }),
        buildInstanced(bough3Geo, pineMat, ch.b3, { castShadow: true, receiveShadow: true }),
        buildInstanced(boulderGeo, boulderMat, ch.r, { castShadow: true, receiveShadow: true }),
      ];
      for (const m of meshes) if (m) grp.add(m);
      this.group.add(grp);
      this._registerCullable(grp, ch.cx, ch.cz);
    }
  }

  _buildRedrockDesertRegion() {
    const rand = mulberry32(6666);

    const cactusMat = new THREE.MeshStandardMaterial({ color: '#3b6e3c', roughness: 0.85 });
    const trunkGeo = new THREE.CylinderGeometry(0.26, 0.32, 4.6, 8);
    const armGeo = new THREE.CylinderGeometry(0.18, 0.22, 1.8, 7);

    const cactusChunks = new Map();
    const dummy = new THREE.Object3D();

    for (let i = 0; i < 240; i++) {
      const cx = -1080 + rand() * 2040;
      const cz = 350 + rand() * 780;
      if (this._padFlattens.some((p) => Math.hypot(cx - p.x, cz - p.z) < p.rOuter * 0.72)) continue;
      if (this._highwaySegments.some((s) => distToSegment(cx, cz, s.ax, s.az, s.bx, s.bz).dist < 14)) continue;
      if (this._desertTrailSegments.some((s) => distToSegment(cx, cz, s.ax, s.az, s.bx, s.bz).dist < 9)) continue;

      const cy = this.getTerrainHeight(cx, cz);
      if (cy > 12) continue;
      const sc = 0.75 + rand() * 0.7;
      const yaw = rand() * Math.PI * 2;

      const chunkX = Math.floor((cx + 1200) / 600) * 600 - 900;
      const chunkZ = cz < 740 ? 545 : 935;
      const key = `${chunkX}_${chunkZ}`;
      if (!cactusChunks.has(key)) cactusChunks.set(key, { cx: chunkX, cz: chunkZ, trunks: [], arms: [] });
      const ch = cactusChunks.get(key);

      dummy.position.set(cx, cy + 2.2 * sc, cz);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.setScalar(sc);
      dummy.updateMatrix();
      ch.trunks.push(dummy.matrix.clone());

      dummy.position.set(cx + Math.cos(yaw) * 0.55 * sc, cy + 2.7 * sc, cz - Math.sin(yaw) * 0.55 * sc);
      dummy.rotation.set(0, yaw, -0.35);
      dummy.scale.setScalar(sc);
      dummy.updateMatrix();
      ch.arms.push(dummy.matrix.clone());

      if (rand() > 0.25) {
        dummy.position.set(cx - Math.cos(yaw) * 0.55 * sc, cy + 2.2 * sc, cz + Math.sin(yaw) * 0.55 * sc);
        dummy.rotation.set(0, yaw, 0.35);
        dummy.scale.setScalar(sc * 0.85);
        dummy.updateMatrix();
        ch.arms.push(dummy.matrix.clone());
      }
    }

    for (const ch of cactusChunks.values()) {
      const grp = new THREE.Group();
      const ctMesh = buildInstanced(trunkGeo, cactusMat, ch.trunks, { castShadow: true });
      const caMesh = buildInstanced(armGeo, cactusMat, ch.arms, { castShadow: true });
      if (ctMesh) grp.add(ctMesh);
      if (caMesh) grp.add(caMesh);
      this.group.add(grp);
      this._registerCullable(grp, ch.cx, ch.cz);
    }

    const archMat = new THREE.MeshStandardMaterial({
      map: this.sandTex.map,
      normalMap: this.sandTex.normalMap,
      color: '#a84f30',
      roughness: 0.92,
    });
    const archSpots = [
      { x: 240, z: 880, rotY: 0.25, scale: 1.15 },
      { x: -190, z: 905, rotY: -0.35, scale: 1.0 },
    ];
    for (const as of archSpots) {
      const ay = this.getTerrainHeight(as.x, as.z);
      const archGeo = new THREE.TorusGeometry(13.5 * as.scale, 2.8 * as.scale, 9, 22, Math.PI);
      const arch = new THREE.Mesh(archGeo, archMat);
      arch.position.set(as.x, ay - 0.8, as.z);
      arch.rotation.y = as.rotY;
      arch.castShadow = true;
      arch.receiveShadow = true;
      this.group.add(arch);
      this._registerCullable(arch, as.x, as.z);

      for (const side of [-1, 1]) {
        const px = as.x + Math.cos(as.rotY) * side * 13.5 * as.scale;
        const pz = as.z - Math.sin(as.rotY) * side * 13.5 * as.scale;
        const pBody = new CANNON.Body({ mass: 0 });
        pBody.addShape(new CANNON.Cylinder(2.9 * as.scale, 3.3 * as.scale, 10, 8));
        pBody.position.set(px, ay + 4.5, pz);
        this._addBody(pBody);
        this.obstacles.push({ x: px, z: pz, radius: 3.3 * as.scale });
      }
    }

    this._buildRoute66Outpost(80, 674);
    this._buildDesertAirstrip(-460, 820);
  }

  _buildRoute66Outpost(ox, oz) {
    const outpost = new THREE.Group();
    outpost.position.set(ox, 0, oz);

    const concreteMat = new THREE.MeshStandardMaterial({
      map: this.concreteTex.map,
      normalMap: this.concreteTex.normalMap,
      color: '#b8ac9e',
      roughness: 0.85,
    });
    const dinerMat = new THREE.MeshStandardMaterial({ color: '#e6d7c4', roughness: 0.72 });
    const trimMat = new THREE.MeshStandardMaterial({ color: '#d9483b', roughness: 0.45 });
    const pumpMat = new THREE.MeshStandardMaterial({ color: '#f0ece6', roughness: 0.4 });
    const glassMat = new THREE.MeshPhysicalMaterial({
      map: this.mansionWinTex.map,
      emissiveMap: this.mansionWinTex.emissiveMap,
      emissive: new THREE.Color('#ffcf86'),
      emissiveIntensity: 0.65,
      roughness: 0.14,
      clearcoat: 0.85,
    });

    const apron = new THREE.Mesh(new THREE.BoxGeometry(44, 0.12, 34), concreteMat);
    apron.position.y = 0.06;
    apron.receiveShadow = true;
    outpost.add(apron);

    const canopy = new THREE.Mesh(new THREE.BoxGeometry(20, 0.85, 11), trimMat);
    canopy.position.set(-4, 5.2, -5);
    canopy.castShadow = true;
    outpost.add(canopy);

    const canopyBody = new CANNON.Body({ mass: 0 });
    canopyBody.addShape(new CANNON.Box(new CANNON.Vec3(10, 0.45, 5.5)));
    canopyBody.position.set(ox - 4, 5.2, oz - 5);
    this._addBody(canopyBody);

    const canopyNeon = new THREE.Mesh(
      new THREE.BoxGeometry(20.2, 0.2, 11.2),
      new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff9642').multiplyScalar(1.25) })
    );
    canopyNeon.position.set(-4, 5.65, -5);
    outpost.add(canopyNeon);

    for (const cx of [-11, 3]) {
      for (const cz of [-8.5, -1.5]) {
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 5.2, 8), pumpMat);
        col.position.set(cx, 2.6, cz);
        col.castShadow = true;
        outpost.add(col);

        const colBody = new CANNON.Body({ mass: 0 });
        colBody.addShape(new CANNON.Cylinder(0.25, 0.25, 5.2, 8));
        colBody.position.set(ox + cx, 2.6, oz + cz);
        this._addBody(colBody);
        this.obstacles.push({ x: ox + cx, z: oz + cz, radius: 0.35 });
      }
    }

    for (const px of [-7.5, -0.5]) {
      const island = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.24, 1.4), concreteMat);
      island.position.set(px, 0.18, -5);
      outpost.add(island);

      for (const dx of [-1.1, 1.1]) {
        const pump = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.65, 0.55), pumpMat);
        pump.position.set(px + dx, 1.1, -5);
        pump.castShadow = true;
        outpost.add(pump);

        const screen = new THREE.Mesh(
          new THREE.PlaneGeometry(0.46, 0.34),
          new THREE.MeshBasicMaterial({ color: '#7dffb2' })
        );
        screen.position.set(px + dx, 1.4, -4.71);
        outpost.add(screen);
      }

      const iBody = new CANNON.Body({ mass: 0 });
      iBody.addShape(new CANNON.Box(new CANNON.Vec3(2.1, 1.0, 0.7)));
      iBody.position.set(ox + px, 1.0, oz - 5);
      this._addBody(iBody);
      this._registerBoxCollider(ox + px, oz - 5, 2.1, 0.75);
    }

    const diner = new THREE.Mesh(new THREE.BoxGeometry(20, 4.6, 10), dinerMat);
    diner.position.set(-4, 2.3, 8);
    diner.castShadow = true;
    diner.receiveShadow = true;
    outpost.add(diner);

    const dinerGlass = new THREE.Mesh(new THREE.BoxGeometry(14, 2.6, 0.25), glassMat);
    dinerGlass.position.set(-4, 2.0, 2.95);
    outpost.add(dinerGlass);

    const dinerBody = new CANNON.Body({ mass: 0 });
    dinerBody.addShape(new CANNON.Box(new CANNON.Vec3(10, 2.3, 5)));
    dinerBody.position.set(ox - 4, 2.3, oz + 8);
    this._addBody(dinerBody);
    this._registerBoxCollider(ox - 4, oz + 8, 10, 5);

    const totemPole = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.3, 9.5, 8), new THREE.MeshStandardMaterial({ color: '#3b3e45' }));
    totemPole.position.set(14, 4.75, -10);
    outpost.add(totemPole);

    const totemBody = new CANNON.Body({ mass: 0 });
    totemBody.addShape(new CANNON.Cylinder(0.28, 0.34, 9.5, 8));
    totemBody.position.set(ox + 14, 4.75, oz - 10);
    this._addBody(totemBody);
    this.obstacles.push({ x: ox + 14, z: oz - 10, radius: 0.42 });

    const signTex = createNeonSignTexture('ROUTE 66', {
      subtext: 'MOJAVE GAS & DINER',
      color: '#ff5247',
      accentColor: '#ffe066',
    });
    const signBox = new THREE.Mesh(
      new THREE.BoxGeometry(7.2, 3.0, 0.45),
      [
        trimMat, trimMat, trimMat, trimMat,
        new THREE.MeshBasicMaterial({ map: signTex }),
        new THREE.MeshBasicMaterial({ map: signTex }),
      ]
    );
    signBox.position.set(14, 8.6, -10);
    outpost.add(signBox);

    const outLight = new THREE.PointLight('#ffaa5e', 20, 40, 1.5);
    outLight.position.set(-4, 4.4, -5);
    outpost.add(outLight);

    this.group.add(outpost);
    this._registerCullable(outpost, ox, oz);
  }

  _buildDesertAirstrip(ax, az) {
    const airstrip = new THREE.Group();
    airstrip.position.set(ax, 0.4, az);

    const tarmacMat = new THREE.MeshStandardMaterial({
      map: this.asphaltTex.map,
      normalMap: this.asphaltTex.normalMap,
      color: '#3e3a38',
      roughness: 0.88,
    });
    const stripeMat = new THREE.MeshBasicMaterial({ color: '#dfd6c8' });
    const metalMat = new THREE.MeshStandardMaterial({ color: '#7a756f', roughness: 0.68, metalness: 0.55 });
    const rustMat = new THREE.MeshStandardMaterial({ color: '#8f5236', roughness: 0.85, metalness: 0.3 });

    const runway = new THREE.Mesh(new THREE.BoxGeometry(320, 0.16, 28), tarmacMat);
    runway.position.y = 0.08;
    runway.receiveShadow = true;
    airstrip.add(runway);

    const dashGeo = new THREE.PlaneGeometry(1.0, 1.0);
    dashGeo.rotateX(-Math.PI / 2);
    const markingMatrices = [];
    const dummy = new THREE.Object3D();

    for (let rx = -140; rx <= 140; rx += 18) {
      dummy.position.set(rx, 0.18, 0);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(8.5, 1, 0.55);
      dummy.updateMatrix();
      markingMatrices.push(dummy.matrix.clone());
    }
    for (const endX of [-152, 152]) {
      for (let tz = -10; tz <= 10; tz += 3.2) {
        dummy.position.set(endX, 0.18, tz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(10, 1, 1.2);
        dummy.updateMatrix();
        markingMatrices.push(dummy.matrix.clone());
      }
    }
    const runwayMarkings = buildInstanced(dashGeo, stripeMat, markingMatrices);
    if (runwayMarkings) airstrip.add(runwayMarkings);

    for (const hx of [-65, -20]) {
      const hz = -36;
      const hangar = new THREE.Group();
      hangar.position.set(hx, 0, hz);

      const wallL = new THREE.Mesh(new THREE.BoxGeometry(1.0, 9.0, 28), metalMat);
      wallL.position.set(-12, 4.5, 0);
      wallL.castShadow = true;
      const wallR = wallL.clone();
      wallR.position.x = 12;

      const roof = new THREE.Mesh(new THREE.CylinderGeometry(12.5, 12.5, 28, 14, 1, false, 0, Math.PI), rustMat);
      roof.rotation.z = Math.PI / 2;
      roof.rotation.y = Math.PI / 2;
      roof.position.y = 9.0;
      roof.castShadow = true;
      hangar.add(wallL, wallR, roof);
      airstrip.add(hangar);

      for (const sx of [-12, 12]) {
        const wBody = new CANNON.Body({ mass: 0 });
        wBody.addShape(new CANNON.Box(new CANNON.Vec3(0.55, 4.5, 14)));
        wBody.position.set(ax + hx + sx, 4.9, az + hz);
        this._addBody(wBody);
        this._registerBoxCollider(ax + hx + sx, az + hz, 0.6, 14);
      }
    }

    const ctrlTower = new THREE.Mesh(new THREE.BoxGeometry(6.5, 14, 6.5), rustMat);
    ctrlTower.position.set(42, 7, -34);
    ctrlTower.castShadow = true;
    airstrip.add(ctrlTower);

    const ctrlCab = new THREE.Mesh(
      new THREE.BoxGeometry(8.2, 3.6, 8.2),
      new THREE.MeshPhysicalMaterial({ color: '#39464d', roughness: 0.2, clearcoat: 0.7 })
    );
    ctrlCab.position.set(42, 15.2, -34);
    airstrip.add(ctrlCab);

    const towerBody = new CANNON.Body({ mass: 0 });
    towerBody.addShape(new CANNON.Box(new CANNON.Vec3(3.3, 8.5, 3.3)));
    towerBody.position.set(ax + 42, 0.4 + 8.5, az - 34);
    this._addBody(towerBody);
    this._registerBoxCollider(ax + 42, az - 34, 3.4, 3.4);

    const sockPole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 7.5, 6), metalMat);
    sockPole.position.set(58, 3.75, -24);
    airstrip.add(sockPole);

    const sockBody = new CANNON.Body({ mass: 0 });
    sockBody.addShape(new CANNON.Cylinder(0.12, 0.14, 7.5, 6));
    sockBody.position.set(ax + 58, 0.4 + 3.75, az - 24);
    this._addBody(sockBody);
    this.obstacles.push({ x: ax + 58, z: az - 24, radius: 0.28 });

    this.windsock = new THREE.Mesh(
      new THREE.ConeGeometry(0.45, 2.2, 10, 1, true),
      new THREE.MeshStandardMaterial({ color: '#ff6d2e', side: THREE.DoubleSide, roughness: 0.7 })
    );
    this.windsock.rotation.z = -Math.PI / 2;
    this.windsock.position.set(ax + 59.1, 0.4 + 7.2, az - 24);
    this.group.add(this.windsock);

    this.group.add(airstrip);
    this._registerCullable(airstrip, ax, az);
  }

  _buildOceanDriveSouthExtension() {
    const bwMat = new THREE.MeshStandardMaterial({
      map: this.woodTex.map,
      normalMap: this.woodTex.normalMap,
      roughness: 0.85,
    });
    const boardwalkExt = new THREE.Mesh(new THREE.BoxGeometry(6.5, 0.34, 195), bwMat);
    boardwalkExt.position.set(WORLD.boardwalkOuterX - 3.2, 0.17, 222);
    boardwalkExt.receiveShadow = true;
    this.group.add(boardwalkExt);

    const cabanaFrameMat = new THREE.MeshStandardMaterial({ color: '#efe7dc', roughness: 0.55 });
    const stripeA = new THREE.MeshStandardMaterial({ color: '#3cf2ff', roughness: 0.65, side: THREE.DoubleSide });
    const stripeB = new THREE.MeshStandardMaterial({ color: '#ff4eb8', roughness: 0.65, side: THREE.DoubleSide });

    const cabanaZs = [-62, -26, 26, 62, 152, 196, 240];
    cabanaZs.forEach((cz, idx) => {
      const cx = WORLD.boardwalkOuterX + 14;
      const cab = new THREE.Group();
      cab.position.set(cx, 0.05, cz);

      const deck = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.18, 4.2), bwMat);
      deck.position.y = 0.09;
      cab.add(deck);

      for (const px of [-1.85, 1.85]) {
        for (const pz of [-1.85, 1.85]) {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.7, 0.14), cabanaFrameMat);
          post.position.set(px, 1.45, pz);
          post.castShadow = true;
          cab.add(post);
        }
      }
      const roof = new THREE.Mesh(
        new THREE.ConeGeometry(3.2, 1.1, 4),
        idx % 2 === 0 ? stripeA : stripeB
      );
      roof.position.y = 3.25;
      roof.rotation.y = Math.PI / 4;
      roof.castShadow = true;
      cab.add(roof);

      this.group.add(cab);
      this._registerCullable(cab, cx, cz);
      this._registerBoxCollider(cx, cz, 2.0, 2.0);
    });
  }

  _buildExpanded2400Perimeter() {
    const b = this.bounds;
    const makeWall = (x, y, z, hx, hy, hz) => {
      const body = new CANNON.Body({ mass: 0 });
      body.addShape(new CANNON.Box(new CANNON.Vec3(hx, hy, hz)));
      body.position.set(x, y, z);
      this._addBody(body);
    };
    makeWall(0, 12, b.minZ - 2, 1220, 24, 2);
    makeWall(0, 12, b.maxZ + 2, 1220, 24, 2);
    makeWall(b.maxX + 2, 12, 0, 2, 24, 1220);
    makeWall(b.minX - 2, 12, 0, 2, 24, 1220);
  }

  sampleGroundHeight(x, z) {
    if (z >= -318.3 && z <= -301.7) {
      if (x >= -145 && x < -35) {
        return ((x + 145) / 110) * this.causewayDeckY;
      }
      if (x >= -35 && x <= 265) {
        return this.causewayDeckY;
      }
      if (x > 265 && x <= 372) {
        return THREE.MathUtils.lerp(this.causewayDeckY, 0.28, (x - 265) / 107);
      }
    }

    if (Math.hypot(x - 408, z + 310) <= 42) {
      return 0.28;
    }

    if (x >= -765 && x <= -685 && z >= -743.8 && z <= -736.2) {
      return this.suspensionBridgeY;
    }

    if (x >= -620 && x <= -300 && z >= 806 && z <= 834) {
      return 0.56;
    }

    return this.getTerrainHeight(x, z);
  }

  getRegionAt(x, z) {
    if (z >= -322 && z <= -298 && x >= -150 && x <= 450) return 'MACARTHUR CAUSEWAY';
    if (Math.hypot(x + 600, z - 110) < 55) return 'SAFEHOUSE MANSION';
    if (Math.hypot(x + 460, z - 820) < 195) return 'DESERT AIRSTRIP';
    if (Math.hypot(x - 80, z - 665) < 55) return 'ROUTE 66 OUTPOST';
    if (x < -330 && z < -290) {
      if (Math.hypot(x + 725, z + 740) < 95) return 'LEONIDA CANYON';
      return 'MT. LEONIDA';
    }
    if (x < -330 && z >= -290 && z <= 420) return 'STARLIGHT HILLS';
    if (z > 330) return 'REDROCK DESERT';
    if (x >= 12 && z <= -130) return 'VICE HARBOR';
    if (x <= -42) return 'DOWNTOWN VICE';
    return 'OCEAN DRIVE';
  }

  update(dt, elapsed) {
    this._meadowTimeUniform.value = elapsed;
    if (this.canyonWaterNormal) {
      this.canyonWaterNormal.offset.y = -(elapsed * 0.14) % 1;
    }
    if (this.windsock) {
      this.windsock.rotation.y = Math.sin(elapsed * 2.2) * 0.25;
      this.windsock.rotation.z = -Math.PI / 2 + Math.sin(elapsed * 3.8) * 0.12;
    }
    for (let i = 0; i < this.cranes.length; i++) {
      this.cranes[i].rotation.y = Math.sin(elapsed * 0.12 + i * 2.1) * 0.45;
    }
  }

  dispose() {
    for (const body of this._physicsBodies) {
      this.physicsWorld?.removeBody?.(body);
    }
    this._physicsBodies.length = 0;
    for (const d of this._disposables) d.dispose?.();
    this._disposables.length = 0;
    if (this.meadowBladeTex) {
      this.meadowBladeTex.map?.dispose?.();
      this.meadowBladeTex.alphaMap?.dispose?.();
    }
    this.group.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        mats.forEach((m) => m.dispose());
      }
    });
    this.scene.remove(this.group);
    if (typeof window !== 'undefined' && window.__regionManager === this) {
      window.__regionManager = null;
    }
  }
}
