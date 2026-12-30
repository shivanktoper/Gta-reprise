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

/**
 * Manages the connected 2,400m x 2,400m 5-Region Leonida Open World:
 * 1. Vice Beachfront & Ocean Drive (core + south beach extension)
 * 2. Downtown Vice Financial & Neon Core (rooftop helipads, cranes, MacArthur Causeway Bridge)
 * 3. Starlight Luxury Residence Hills (winding hill roads, retaining walls, infinity-pool mansions, Safehouse Mansion)
 * 4. Mount Leonida Pine & Canyon Range (sculpted multi-peak heightfield, dirt switchbacks, canyon river, wooden suspension bridge, overlook tower, pine forests)
 * 5. Redrock Mojave Desert & Route 66 Outpost (red-orange dunes, saguaros, sandstone arches, Route 66 gas station & diner, abandoned desert airstrip)
 * + Continuous 4-lane highway loop with guardrails, gantries, lane markings & live region detection.
 */
export class RegionManager {
  constructor(scene, physicsWorld, { maxAnisotropy = 8 } = {}) {
    this.scene = scene;
    this.physicsWorld = physicsWorld;
    this.maxAnisotropy = maxAnisotropy;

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

    // Road spline segments for analytical terrain grading
    this._highwaySegments = [
      // Main 4-lane perimeter loop
      { ax: -820, az: -480, bx: -145, bz: -480, w: 18, ya: 0, yb: 0 }, // North Highway
      { ax: -820, az: -480, bx: -820, bz: 640, w: 18, ya: 0, yb: 0 },  // West Highway
      { ax: -820, az: 640, bx: 560, bz: 640, w: 18, ya: 0, yb: 0 },    // South Route 66 Interstate
      { ax: -145, az: -480, bx: -145, bz: 640, w: 18, ya: 0, yb: 0 },  // Downtown North-South Spine
      // Connectors into Ocean Drive & Harbor
      { ax: -145, az: 140, bx: 24, bz: 140, w: 15, ya: 0, yb: 0 },
      { ax: 16, az: 140, bx: 16, bz: 320, w: 14, ya: 0, yb: 0 },
      { ax: -145, az: -140, bx: 36, bz: -140, w: 15, ya: 0, yb: 0 },
      // East Redrock connector from Route 66 up toward South Beachfront
      { ax: 560, az: 640, bx: 560, bz: 320, w: 14, ya: 0, yb: 0 },
      { ax: 560, az: 320, bx: 16, bz: 320, w: 14, ya: 0, yb: 0 },
    ];

    this._starlightRoadSegments = [
      { ax: -340, az: 60, bx: -470, bz: 85, w: 11, ya: 0, yb: 9.5 },
      { ax: -470, az: 85, bx: -600, bz: 110, w: 12, ya: 9.5, yb: 16.5 },
      { ax: -600, az: 110, bx: -710, bz: 65, w: 11, ya: 16.5, yb: 11.0 },
      { ax: -710, az: 65, bx: -820, bz: 55, w: 11, ya: 11.0, yb: 0 },
      // North Mansion spur
      { ax: -470, az: 85, bx: -500, bz: -95, w: 10, ya: 9.5, yb: 14.5 },
      // South Cliff Mansion spur
      { ax: -600, az: 110, bx: -580, bz: 265, w: 10, ya: 16.5, yb: 13.5 },
    ];

    this._mountainTrailSegments = [
      // Switchback trail from North Highway (-520, -480) up to Canyon Bridge & Summit Overlook
      { ax: -520, az: -480, bx: -500, bz: -620, w: 8.5, ya: 0, yb: 9.5 },
      { ax: -500, az: -620, bx: -635, bz: -665, w: 8.5, ya: 9.5, yb: 16.5 },
      { ax: -635, az: -665, bx: -685, bz: -740, w: 8.5, ya: 16.5, yb: 21.5 },
      // West side of Suspension Bridge (-765, -740) climbing to Overlook Summit (-885, -940)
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
      // Safehouse Mansion plateau
      { x: -600, z: 110, rInner: 36, rOuter: 56, y: 16.5 },
      // Starlight Cliff Mansions
      { x: -500, z: -105, rInner: 28, rOuter: 46, y: 14.5 },
      { x: -580, z: 270, rInner: 28, rOuter: 46, y: 13.5 },
      { x: -705, z: -45, rInner: 26, rOuter: 44, y: 12.5 },
      { x: -455, z: 205, rInner: 26, rOuter: 44, y: 11.0 },
      // Mount Leonida Overlook Summit plateau
      { x: -885, z: -945, rInner: 26, rOuter: 48, y: 54.0 },
      // Desert Airstrip flat apron
      { x: -460, z: 820, rInner: 175, rOuter: 215, y: 0.4 },
      // Route 66 Outpost flat apron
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

  _buildTextures() {
    this.asphaltTex = loadPbrTextureSet('asphalt', this.maxAnisotropy, 18, 90);
    this.concreteTex = loadPbrTextureSet('concrete', this.maxAnisotropy, 10, 10);
    this.stuccoTex = loadPbrTextureSet('stucco', this.maxAnisotropy, 4, 4);
    this.marbleTex = loadPbrTextureSet('marble', this.maxAnisotropy, 8, 8);
    this.woodTex = loadPbrTextureSet('wood_planks', this.maxAnisotropy, 6, 36);
    this.grassTex = loadPbrTextureSet('grass', this.maxAnisotropy, 44, 44);
    this.sandTex = loadPbrTextureSet('sand', this.maxAnisotropy, 56, 34);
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

  /**
   * Analytical terrain heightfield shared identically by Three.js geometry,
   * Cannon-es Heightfield physics bodies, prop placement, and sampleGroundHeight().
   */
  getTerrainHeight(x, z) {
    // 1. Keep core Ocean Drive + Downtown + Harbor basin flat at y = 0
    if (x >= -330 && x <= 190 && z >= -320 && z <= 310) {
      return 0.0;
    }
    // Keep east Atlantic Ocean flat underwater / at sea level
    if (x > 65 && z < 300) {
      return 0.0;
    }

    let rawH = 0.0;

    // 2. Mount Leonida Pine & Canyon Range (North-West quadrant: x < -310, z < -280)
    if (x < -290 && z < -260) {
      const mWeight = smoothstep(-290, -410, x) * smoothstep(-260, -390, z);
      const peak1 = 84 * Math.exp(-((x + 960) ** 2 + (z + 960) ** 2) / (2 * 185 * 185));
      const peak2 = 66 * Math.exp(-((x + 560) ** 2 + (z + 920) ** 2) / (2 * 165 * 165));
      const peak3 = 52 * Math.exp(-((x + 885) ** 2 + (z + 945) ** 2) / (2 * 130 * 130));
      const foothills = 24 * fbm2D((x + 1200) * 0.0045, (z + 1200) * 0.0045, 4);
      const ridgeNoise = 14 * fbm2D((x + 300) * 0.009, (z + 500) * 0.009, 3);
      let mtn = peak1 + peak2 + peak3 + foothills + ridgeNoise;

      // Carve deep Canyon River gorge running north-south near x = -725, z = -1120..-530
      const gorgeCenterX = -725 + Math.sin(z * 0.012) * 26;
      const gorgeDist = Math.abs(x - gorgeCenterX);
      const gorgeSpan = smoothstep(-490, -560, z) * smoothstep(-1150, -1040, z);
      const gorgeMask = (1.0 - smoothstep(14, 48, gorgeDist)) * gorgeSpan;
      mtn = THREE.MathUtils.lerp(mtn, -2.2, gorgeMask);

      rawH += mtn * mWeight;
    }

    // 3. Starlight Luxury Residence Hills (West-Center: x < -310, z in [-280..480])
    if (x < -290 && z >= -320 && z <= 500) {
      const hWeight =
        smoothstep(-290, -400, x) *
        smoothstep(-320, -210, z) *
        (1.0 - smoothstep(380, 500, z));
      const roll =
        16.5 * fbm2D((x + 900) * 0.0042, (z + 400) * 0.0042, 3) +
        9.0 * Math.exp(-((x + 600) ** 2 + (z - 110) ** 2) / (2 * 180 * 180));
      rawH += roll * hWeight;
    }

    // 4. Redrock Mojave Desert & Mesas (South & South-East: z > 280)
    if (z > 280) {
      const dWeight = smoothstep(280, 410, z);
      const dunes =
        5.8 * Math.sin(x * 0.018 + z * 0.011) * 0.5 +
        7.5 * fbm2D((x + 1200) * 0.0055, (z + 400) * 0.0055, 4);
      // Iconic Redrock Sandstone Mesas flanking the desert basin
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

    // 5. Smoothly grade terrain onto building/airstrip/outpost plateaus
    for (let i = 0; i < this._padFlattens.length; i++) {
      const pad = this._padFlattens[i];
      const d = Math.hypot(x - pad.x, z - pad.z);
      if (d < pad.rOuter) {
        const w = 1.0 - smoothstep(pad.rInner, pad.rOuter, d);
        rawH = THREE.MathUtils.lerp(rawH, pad.y, w);
      }
    }

    // 6. Smoothly carve/grade terrain along all road networks (skip over suspension bridge gap)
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
    // 1. Mount Leonida Heightfield Terrain Tile (X: -1200..-300, Z: -1200..-280)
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
          out.setRGB(0.24, 0.21, 0.16); // Riverbed stone/mud
        } else if (y < 18) {
          out.setRGB(0.18 + n * 0.06, 0.36 + n * 0.08, 0.19); // Pine valley grass
        } else if (y < 42) {
          const t = (y - 18) / 24;
          out.setRGB(
            THREE.MathUtils.lerp(0.2, 0.42, t),
            THREE.MathUtils.lerp(0.35, 0.39, t),
            THREE.MathUtils.lerp(0.19, 0.34, t)
          );
        } else {
          out.setRGB(0.46 + n * 0.1, 0.45 + n * 0.1, 0.44 + n * 0.1); // Alpine granite peaks
        }
      },
    });

    // 2. Starlight Hills Heightfield Terrain Tile (X: -1200..-300, Z: -280..440)
    this._createTerrainTile({
      name: 'StarlightHillsTerrain',
      minX: -1200,
      maxX: -300,
      minZ: -280,
      maxZ: 440,
      segX: 100,
      segZ: 88,
      physStep: 10,
      texture: this.grassTex,
      colorFn: (x, y, z, out) => {
        const n = fbm2D(x * 0.015, z * 0.015, 2);
        out.setRGB(0.21 + n * 0.06, 0.43 + n * 0.08, 0.22 + n * 0.04);
      },
    });

    // 3. Redrock Mojave Desert Heightfield Terrain Tile (X: -1200..1120, Z: 280..1200)
    this._createTerrainTile({
      name: 'RedrockDesertTerrain',
      minX: -1200,
      maxX: 1120,
      minZ: 280,
      maxZ: 1200,
      segX: 150,
      segZ: 86,
      physStep: 16,
      texture: this.sandTex,
      colorFn: (x, y, z, out) => {
        const n = fbm2D(x * 0.016, z * 0.016, 2);
        if (y > 9.5) {
          // Layered redrock mesa sandstone
          const band = Math.sin(y * 1.4) * 0.05;
          out.setRGB(0.68 + band, 0.31 + band * 0.6, 0.19 + band * 0.4);
        } else {
          out.setRGB(0.76 + n * 0.1, 0.45 + n * 0.08, 0.27 + n * 0.05);
        }
      },
    });

    // Flat western/northern urban apron (X: -320..60, Z: -1200..-280) at y = 0
    const northApron = new THREE.Mesh(
      new THREE.PlaneGeometry(420, 920),
      new THREE.MeshStandardMaterial({
        map: this.grassTex.map,
        normalMap: this.grassTex.normalMap,
        color: '#34583c',
        roughness: 0.92,
      })
    );
    northApron.rotation.x = -Math.PI / 2;
    northApron.position.set(-130, -0.02, -740);
    northApron.receiveShadow = true;
    this.group.add(northApron);

    const northFlatBody = new CANNON.Body({ mass: 0 });
    northFlatBody.addShape(new CANNON.Box(new CANNON.Vec3(210, 1, 460)));
    northFlatBody.position.set(-130, -1.02, -740);
    this.physicsWorld.addBody(northFlatBody);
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

    // Matching Cannon-es Heightfield collider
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
    this.physicsWorld.addBody(hfBody);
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

        // Double-yellow centerline
        for (const off of [-0.18, 0.18]) {
          const line = new THREE.Mesh(new THREE.PlaneGeometry(0.14, len), centerLineMat);
          line.rotation.order = 'YXZ';
          line.rotation.y = yaw;
          line.rotation.x = -Math.PI / 2 - pitch;
          const nx = Math.cos(yaw);
          const nz = -Math.sin(yaw);
          line.position.set(midX + nx * off, midY, midZ + nz * off);
          this.group.add(line);
        }

        // Dashed white lane dividers on 4-lane highways
        if (isHighway && seg.w >= 16) {
          const dashCount = Math.floor(len / 12);
          for (let d = 0; d < dashCount; d++) {
            const dt = (d + 0.5) / dashCount;
            const lx = THREE.MathUtils.lerp(seg.ax, seg.bx, dt);
            const lz = THREE.MathUtils.lerp(seg.az, seg.bz, dt);
            const ly = THREE.MathUtils.lerp(seg.ya, seg.yb, dt) + 0.07;
            const nx = Math.cos(yaw);
            const nz = -Math.sin(yaw);
            for (const laneOff of [-4.2, 4.2]) {
              const dash = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 4.5), laneLineMat);
              dash.rotation.order = 'YXZ';
              dash.rotation.y = yaw;
              dash.rotation.x = -Math.PI / 2 - pitch;
              dash.position.set(lx + nx * laneOff, ly, lz + nz * laneOff);
              this.group.add(dash);
            }
          }
        }

        // Galvanized W-beam guardrails & highway sodium streetlights
        if (isHighway) {
          const nx = Math.cos(yaw);
          const nz = -Math.sin(yaw);
          for (const side of [-1, 1]) {
            const rail = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.28, len), guardrailMat);
            rail.rotation.order = 'YXZ';
            rail.rotation.y = yaw;
            rail.rotation.x = -pitch;
            rail.position.set(midX + nx * side * (halfW + 0.65), midY + 0.55, midZ + nz * side * (halfW + 0.65));
            this.group.add(rail);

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

    const rPosts = buildInstanced(railPostGeo, postMat, railPostMatrices, { castShadow: true });
    const lPoles = buildInstanced(poleGeo, poleMat, poleMatrices, { castShadow: true });
    const lHeads = buildInstanced(lampHeadGeo, sodiumMat, lampHeadMatrices);
    if (rPosts) this.group.add(rPosts);
    if (lPoles) this.group.add(lPoles);
    if (lHeads) this.group.add(lHeads);

    // Overhead Interstate Highway Gantry Signs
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
        this.obstacles.push({ x: g.x + Math.cos(g.rotY) * sx, z: g.z - Math.sin(g.rotY) * sx, radius: 0.45 });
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
    }
  }

  /**
   * Region 2 Extensions: Rooftop Helipads, Tower Cranes, and Elevated MacArthur-style
   * Causeway Bridge spanning Biscayne Bay with warm sodium streetlights & purple/pink under-bridge pier glow.
   */
  _buildDowntownRooftopsAndCauseway() {
    // 1. Rooftop Helipads & Cranes on Downtown Vice Skyscrapers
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
    }

    // Animated Construction Tower Cranes on Downtown skyline
    const craneMat = new THREE.MeshStandardMaterial({ color: '#e6a825', roughness: 0.48, metalness: 0.4 });
    const craneSites = [
      { x: -112, z: 28, y: 78 },
      { x: -262, z: -56, y: 92 },
    ];
    for (const cs of craneSites) {
      const mast = new THREE.Mesh(new THREE.BoxGeometry(1.4, 18, 1.4), craneMat);
      mast.position.set(cs.x + 5, cs.y + 9, cs.z - 5);
      this.group.add(mast);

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
      this.group.add(jibGroup);
      this.cranes.push(jibGroup);
    }

    // 2. Elevated MacArthur-style Causeway Bridge (Z = -310, X = -145 .. +375)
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

    // West Approach Ramp (X = -145 .. -35, rises 0 -> 10.5m)
    const buildBridgeRamp = (x0, x1, y0, y1) => {
      const span = Math.abs(x1 - x0);
      const midX = (x0 + x1) * 0.5;
      const midY = (y0 + y1) * 0.5;
      const slope = Math.atan2(y1 - y0, x1 - x0);
      const hyp = Math.hypot(span, y1 - y0);

      const rampMesh = new THREE.Mesh(new THREE.BoxGeometry(hyp, 0.8, 16), concreteMat);
      rampMesh.position.set(midX, midY - 0.4, bridgeZ);
      rampMesh.rotation.z = slope;
      rampMesh.receiveShadow = true;
      rampMesh.castShadow = true;
      this.group.add(rampMesh);

      const roadTop = new THREE.Mesh(new THREE.PlaneGeometry(hyp, 14), deckAsphaltMat);
      roadTop.rotation.x = -Math.PI / 2;
      roadTop.rotation.y = 0;
      roadTop.position.set(midX, midY + 0.03, bridgeZ);
      roadTop.rotation.order = 'ZYX';
      roadTop.rotation.z = slope;
      this.group.add(roadTop);

      const rampBody = new CANNON.Body({ mass: 0 });
      rampBody.addShape(new CANNON.Box(new CANNON.Vec3(hyp * 0.5, 0.4, 8)));
      rampBody.position.set(midX, midY - 0.4, bridgeZ);
      rampBody.quaternion.setFromEuler(0, 0, slope);
      this.physicsWorld.addBody(rampBody);
    };

    buildBridgeRamp(-145, -35, 0, deckY);
    buildBridgeRamp(265, 375, deckY, 0);

    // Main Elevated Bridge Span (X = -35 .. +265, height = 10.5m)
    const spanLen = 300;
    const spanMidX = 115;
    const deck = new THREE.Mesh(new THREE.BoxGeometry(spanLen, 1.1, 16.6), concreteMat);
    deck.position.set(spanMidX, deckY - 0.55, bridgeZ);
    deck.castShadow = true;
    deck.receiveShadow = true;
    this.group.add(deck);

    const deckRoad = new THREE.Mesh(new THREE.PlaneGeometry(spanLen, 14.4), deckAsphaltMat);
    deckRoad.rotation.x = -Math.PI / 2;
    deckRoad.position.set(spanMidX, deckY + 0.03, bridgeZ);
    deckRoad.receiveShadow = true;
    this.group.add(deckRoad);

    // Jersey barriers along bridge sides
    for (const sideZ of [-7.7, 7.7]) {
      const barrier = new THREE.Mesh(new THREE.BoxGeometry(spanLen, 0.95, 0.55), concreteMat);
      barrier.position.set(spanMidX, deckY + 0.48, bridgeZ + sideZ);
      barrier.castShadow = true;
      this.group.add(barrier);
    }

    const deckBody = new CANNON.Body({ mass: 0 });
    deckBody.addShape(new CANNON.Box(new CANNON.Vec3(spanLen * 0.5, 0.55, 8.3)));
    deckBody.position.set(spanMidX, deckY - 0.55, bridgeZ);
    this.physicsWorld.addBody(deckBody);

    // Concrete bay piers + warm sodium deck lamps + purple/pink under-bridge pier glow
    for (let px = -20; px <= 250; px += 30) {
      for (const pzOff of [-5.5, 5.5]) {
        const pier = new THREE.Mesh(new THREE.BoxGeometry(2.6, deckY + 1.5, 2.6), concreteMat);
        pier.position.set(px, (deckY - 1.5) * 0.5, bridgeZ + pzOff);
        pier.castShadow = true;
        pier.receiveShadow = true;
        this.group.add(pier);

        // Purple/pink neon under-bridge pier collar glow
        const glowMat = ((px / 30) % 2 === 0) ? underPinkMat : underPurpleMat;
        const glowCollar = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.55, 2.8), glowMat);
        glowCollar.position.set(px, 3.2, bridgeZ + pzOff);
        this.group.add(glowCollar);

        const pierCol = new CANNON.Body({ mass: 0 });
        pierCol.addShape(new CANNON.Box(new CANNON.Vec3(1.3, 5, 1.3)));
        pierCol.position.set(px, 4.5, bridgeZ + pzOff);
        this.physicsWorld.addBody(pierCol);
        this._registerBoxCollider(px, bridgeZ + pzOff, 1.4, 1.4);
      }

      const capBeam = new THREE.Mesh(new THREE.BoxGeometry(2.8, 1.3, 15.0), concreteMat);
      capBeam.position.set(px, deckY - 1.4, bridgeZ);
      this.group.add(capBeam);

      // Under-bridge purple/pink atmospheric point lights every 60m
      if (((px + 20) / 30) % 2 === 0) {
        const underLight = new THREE.PointLight(px % 60 === 40 ? '#ff38b8' : '#9a42ff', 22, 46, 1.5);
        underLight.position.set(px, 4.2, bridgeZ);
        this.group.add(underLight);
      }

      // Warm sodium highway lamps on deck
      for (const sideZ of [-7.5, 7.5]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 6.2, 8), poleMat);
        post.position.set(px, deckY + 3.1, bridgeZ + sideZ);
        this.group.add(post);

        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, 1.8), poleMat);
        arm.position.set(px, deckY + 6.1, bridgeZ + sideZ - Math.sign(sideZ) * 0.85);
        this.group.add(arm);

        const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.14, 0.8), sodiumMat);
        bulb.position.set(px, deckY + 6.02, bridgeZ + sideZ - Math.sign(sideZ) * 1.65);
        this.group.add(bulb);
      }
    }

    // East Causeway Island Turnaround Plaza (X = 375..445, Z = -340..-280)
    const islandPad = new THREE.Mesh(new THREE.CylinderGeometry(38, 42, 1.2, 24), concreteMat);
    islandPad.position.set(408, -0.35, bridgeZ);
    islandPad.receiveShadow = true;
    this.group.add(islandPad);

    const islandRoad = new THREE.Mesh(new THREE.RingGeometry(14, 34, 28), deckAsphaltMat);
    islandRoad.rotation.x = -Math.PI / 2;
    islandRoad.position.set(408, 0.28, bridgeZ);
    islandRoad.receiveShadow = true;
    this.group.add(islandRoad);

    const islandBody = new CANNON.Body({ mass: 0 });
    islandBody.addShape(new CANNON.Cylinder(38, 42, 1.2, 16));
    islandBody.position.set(408, -0.35, bridgeZ);
    this.physicsWorld.addBody(islandBody);
  }

  /**
   * Region 3: Starlight Luxury Residence Hills
   */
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

    // Concrete retaining walls along the Starlight Hills winding drive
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

      // Broad travertine terrace deck + paved motor court driveway
      const deck = new THREE.Mesh(new THREE.BoxGeometry(28 * s, 1.4, 24 * s), marbleMat);
      deck.position.y = 0.2;
      deck.receiveShadow = true;
      deck.castShadow = true;
      grp.add(deck);

      // Lower luxury pavilion wing
      const wing1 = new THREE.Mesh(new THREE.BoxGeometry(16 * s, 4.6 * s, 12 * s), stuccoMat);
      wing1.position.set(-4 * s, 0.9 + 2.3 * s, -2 * s);
      wing1.castShadow = true;
      wing1.receiveShadow = true;
      grp.add(wing1);

      // Glass living gallery overlooking the hills/ocean
      const glassWall = new THREE.Mesh(new THREE.BoxGeometry(13.5 * s, 4.1 * s, 9.5 * s), glassMat);
      glassWall.position.set(3.5 * s, 0.9 + 2.05 * s, 2.5 * s);
      glassWall.castShadow = true;
      grp.add(glassWall);

      // Cantilevered upper floor master suite with dark timber soffit
      const upper = new THREE.Mesh(new THREE.BoxGeometry(18 * s, 4.0 * s, 11 * s), stuccoMat);
      upper.position.set(-1 * s, 0.9 + 6.4 * s, -0.5 * s);
      upper.castShadow = true;
      grp.add(upper);

      const soffit = new THREE.Mesh(new THREE.BoxGeometry(18.6 * s, 0.35, 11.6 * s), darkWoodMat);
      soffit.position.set(-1 * s, 0.9 + 4.4 * s, -0.5 * s);
      grp.add(soffit);

      // Cantilevered Infinity Pool
      const poolRim = new THREE.Mesh(new THREE.BoxGeometry(9.6 * s, 1.2, 6.2 * s), marbleMat);
      poolRim.position.set(9.2 * s, 0.3, -4.8 * s);
      grp.add(poolRim);
      const poolWater = new THREE.Mesh(new THREE.BoxGeometry(8.8 * s, 0.9, 5.4 * s), poolWaterMat);
      poolWater.position.set(9.2 * s, 0.5, -4.8 * s);
      grp.add(poolWater);

      // Manicured boxwood hedges flanking driveway & terrace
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

      const mBody = new CANNON.Body({ mass: 0 });
      mBody.addShape(new CANNON.Box(new CANNON.Vec3(12 * s, 4.5 * s, 9 * s)));
      mBody.position.set(m.x, m.y + 4.5 * s, m.z);
      mBody.quaternion.setFromEuler(0, m.yaw, 0);
      this.physicsWorld.addBody(mBody);
      this._registerBoxCollider(m.x, m.z, 12 * s, 10 * s);
    }

    // Lush hillside cypress/palm clusters across Starlight Hills
    this._scatterHillsideFoliage();
  }

  _scatterHillsideFoliage() {
    const rand = mulberry32(3031);
    const trunkGeo = new THREE.CylinderGeometry(0.14, 0.24, 5.6, 7);
    const trunkMat = new THREE.MeshStandardMaterial({ color: '#6b5340', roughness: 0.9 });
    const crownGeo = new THREE.ConeGeometry(1.75, 4.4, 8);
    const crownMat = new THREE.MeshStandardMaterial({ color: '#2b6136', roughness: 0.85 });

    const trunkMats = [];
    const crownMats = [];
    const dummy = new THREE.Object3D();

    for (let i = 0; i < 160; i++) {
      const tx = -1080 + rand() * 720;
      const tz = -220 + rand() * 620;
      if (this._padFlattens.some((p) => Math.hypot(tx - p.x, tz - p.z) < p.rOuter * 0.78)) continue;
      if (this._starlightRoadSegments.some((s) => distToSegment(tx, tz, s.ax, s.az, s.bx, s.bz).dist < 10)) continue;
      const ty = this.getTerrainHeight(tx, tz);
      const sc = 0.85 + rand() * 0.65;

      dummy.position.set(tx, ty + 2.8 * sc, tz);
      dummy.rotation.set((rand() - 0.5) * 0.08, rand() * Math.PI * 2, (rand() - 0.5) * 0.08);
      dummy.scale.setScalar(sc);
      dummy.updateMatrix();
      trunkMats.push(dummy.matrix.clone());

      dummy.position.set(tx, ty + 5.8 * sc, tz);
      dummy.updateMatrix();
      crownMats.push(dummy.matrix.clone());
    }

    const tMesh = buildInstanced(trunkGeo, trunkMat, trunkMats, { castShadow: true });
    const cMesh = buildInstanced(crownGeo, crownMat, crownMats, { castShadow: true, receiveShadow: true });
    if (tMesh) this.group.add(tMesh);
    if (cMesh) this.group.add(cMesh);
  }

  /**
   * Region 4: Mount Leonida Pine & Canyon Range
   * - Canyon River + Wooden Suspension Bridge + Scenic Overlook Tower + Multi-tier Pine Forest + Boulders
   */
  _buildMountLeonidaRegion() {
    // 1. Canyon River water ribbon running through the carved gorge
    const riverGeo = new THREE.PlaneGeometry(52, 620, 14, 40);
    riverGeo.rotateX(-Math.PI / 2);
    const rPos = riverGeo.attributes.position;
    for (let i = 0; i < rPos.count; i++) {
      const rz = -840 + rPos.getZ(i);
      const rx = -725 + Math.sin(rz * 0.012) * 26 + rPos.getX(i);
      rPos.setX(i, rx);
    }
    riverGeo.computeVertexNormals();

    const riverMat = new THREE.MeshPhysicalMaterial({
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

    // 2. Wooden Suspension Bridge spanning the Canyon River at Z = -740 (X = -765 .. -685, Y = 21.5)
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

    // Plank bridge deck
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
    if (planks) this.group.add(planks);

    // Bridge side beams + physics deck collider
    const deckBody = new CANNON.Body({ mass: 0 });
    deckBody.addShape(new CANNON.Box(new CANNON.Vec3(bridgeSpan * 0.5, 0.25, 3.8)));
    deckBody.position.set(bridgeCenterX, bridgeY - 0.25, bridgeZ);
    this.physicsWorld.addBody(deckBody);

    // Wooden A-frame suspension towers & catenary steel cables
    for (const towerX of [bridgeCenterX - 28, bridgeCenterX + 28]) {
      for (const sideZ of [-3.6, 3.6]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.65, 11.5, 0.65), timberMat);
        post.position.set(towerX, bridgeY + 4.8, bridgeZ + sideZ);
        post.castShadow = true;
        this.group.add(post);
      }
      const crossBeam = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.75, 8.2), timberMat);
      crossBeam.position.set(towerX, bridgeY + 10.2, bridgeZ);
      this.group.add(crossBeam);

      // Foundation pier down into canyon sides
      const pier = new THREE.Mesh(new THREE.BoxGeometry(2.2, 18, 8.0), timberMat);
      pier.position.set(towerX, bridgeY - 9.0, bridgeZ);
      this.group.add(pier);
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
      this.group.add(cableMesh);

      // Bridge safety side rails & vertical hangers
      const rail = new THREE.Mesh(new THREE.BoxGeometry(bridgeSpan, 0.14, 0.14), timberMat);
      rail.position.set(bridgeCenterX, bridgeY + 1.05, bridgeZ + sideZ);
      this.group.add(rail);

      for (let hx = -36; hx <= 36; hx += 6) {
        const hPt = catCurve.getPointAt((hx + bridgeSpan * 0.5) / bridgeSpan);
        const hLen = Math.max(0.4, hPt.y - bridgeY);
        const hanger = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, hLen, 5), cableMat);
        hanger.position.set(hPt.x, bridgeY + hLen * 0.5, bridgeZ + sideZ);
        this.group.add(hanger);
      }

      const rCol = new CANNON.Body({ mass: 0 });
      rCol.addShape(new CANNON.Box(new CANNON.Vec3(bridgeSpan * 0.5, 0.75, 0.18)));
      rCol.position.set(bridgeCenterX, bridgeY + 0.75, bridgeZ + sideZ);
      this.physicsWorld.addBody(rCol);
    }

    // 3. Scenic Overlook Fire Tower at (-885, 54.0, -945)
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
    this._registerBoxCollider(tx, tz, 3.0, 3.0);

    // 4. Dense Multi-Limbed Pine Forest & Granite Boulders across Mount Leonida
    const rand = mulberry32(7171);
    const trunkGeo = new THREE.CylinderGeometry(0.16, 0.34, 6.4, 7);
    const trunkMat = new THREE.MeshStandardMaterial({ color: '#4d3626', roughness: 0.94 });
    const bough1Geo = new THREE.ConeGeometry(2.5, 4.4, 8);
    const bough2Geo = new THREE.ConeGeometry(1.9, 3.8, 8);
    const bough3Geo = new THREE.ConeGeometry(1.2, 3.0, 7);
    const pineMat = new THREE.MeshStandardMaterial({ color: '#214d2e', roughness: 0.86 });
    const boulderGeo = new THREE.DodecahedronGeometry(1.4, 1);
    const boulderMat = new THREE.MeshStandardMaterial({ color: '#6b6a68', roughness: 0.93 });

    const pineTrunks = [];
    const pineB1 = [];
    const pineB2 = [];
    const pineB3 = [];
    const boulders = [];

    for (let i = 0; i < 420; i++) {
      const px = -1150 + rand() * 810;
      const pz = -1150 + rand() * 820;
      if (this._padFlattens.some((p) => Math.hypot(px - p.x, pz - p.z) < p.rOuter * 0.72)) continue;
      if (this._mountainTrailSegments.some((s) => distToSegment(px, pz, s.ax, s.az, s.bx, s.bz).dist < 9.5)) continue;

      const py = this.getTerrainHeight(px, pz);
      if (py < 0.8 || py > 62) continue;

      const sc = 0.85 + rand() * 0.85;
      dummy.position.set(px, py + 3.0 * sc, pz);
      dummy.rotation.set((rand() - 0.5) * 0.08, rand() * Math.PI * 2, (rand() - 0.5) * 0.08);
      dummy.scale.setScalar(sc);
      dummy.updateMatrix();
      pineTrunks.push(dummy.matrix.clone());

      dummy.position.set(px, py + 5.2 * sc, pz);
      dummy.updateMatrix();
      pineB1.push(dummy.matrix.clone());

      dummy.position.set(px, py + 7.4 * sc, pz);
      dummy.updateMatrix();
      pineB2.push(dummy.matrix.clone());

      dummy.position.set(px, py + 9.4 * sc, pz);
      dummy.updateMatrix();
      pineB3.push(dummy.matrix.clone());
    }

    for (let i = 0; i < 160; i++) {
      const rx = -1140 + rand() * 780;
      const rz = -1140 + rand() * 780;
      if (this._mountainTrailSegments.some((s) => distToSegment(rx, rz, s.ax, s.az, s.bx, s.bz).dist < 8.5)) continue;
      const ry = this.getTerrainHeight(rx, rz);
      dummy.position.set(rx, ry + 0.3, rz);
      dummy.rotation.set(rand() * 3, rand() * 3, rand() * 3);
      dummy.scale.set(0.7 + rand() * 1.6, 0.5 + rand() * 0.9, 0.7 + rand() * 1.6);
      dummy.updateMatrix();
      boulders.push(dummy.matrix.clone());
    }

    const meshes = [
      buildInstanced(trunkGeo, trunkMat, pineTrunks, { castShadow: true }),
      buildInstanced(bough1Geo, pineMat, pineB1, { castShadow: true, receiveShadow: true }),
      buildInstanced(bough2Geo, pineMat, pineB2, { castShadow: true, receiveShadow: true }),
      buildInstanced(bough3Geo, pineMat, pineB3, { castShadow: true, receiveShadow: true }),
      buildInstanced(boulderGeo, boulderMat, boulders, { castShadow: true, receiveShadow: true }),
    ];
    for (const m of meshes) if (m) this.group.add(m);
  }

  /**
   * Region 5: Redrock Mojave Desert & Route 66 Outpost
   * - Saguaro Cacti, Natural Sandstone Arches, Route 66 Gas Station & Diner, Abandoned Desert Airstrip
   */
  _buildRedrockDesertRegion() {
    const rand = mulberry32(6666);

    // 1. Giant Saguaro Cacti (main trunk + two curved arms)
    const cactusMat = new THREE.MeshStandardMaterial({ color: '#3b6e3c', roughness: 0.85 });
    const trunkGeo = new THREE.CylinderGeometry(0.26, 0.32, 4.6, 8);
    const armGeo = new THREE.CylinderGeometry(0.18, 0.22, 1.8, 7);

    const cTrunks = [];
    const cArms = [];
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

      dummy.position.set(cx, cy + 2.2 * sc, cz);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.setScalar(sc);
      dummy.updateMatrix();
      cTrunks.push(dummy.matrix.clone());

      // Left arm
      dummy.position.set(cx + Math.cos(yaw) * 0.55 * sc, cy + 2.7 * sc, cz - Math.sin(yaw) * 0.55 * sc);
      dummy.rotation.set(0, yaw, -0.35);
      dummy.scale.setScalar(sc);
      dummy.updateMatrix();
      cArms.push(dummy.matrix.clone());

      // Right arm
      if (rand() > 0.25) {
        dummy.position.set(cx - Math.cos(yaw) * 0.55 * sc, cy + 2.2 * sc, cz + Math.sin(yaw) * 0.55 * sc);
        dummy.rotation.set(0, yaw, 0.35);
        dummy.scale.setScalar(sc * 0.85);
        dummy.updateMatrix();
        cArms.push(dummy.matrix.clone());
      }
    }

    const ctMesh = buildInstanced(trunkGeo, cactusMat, cTrunks, { castShadow: true });
    const caMesh = buildInstanced(armGeo, cactusMat, cArms, { castShadow: true });
    if (ctMesh) this.group.add(ctMesh);
    if (caMesh) this.group.add(caMesh);

    // 2. Natural Redrock Sandstone Arches (drive-through scenic landmarks)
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

      for (const side of [-1, 1]) {
        const px = as.x + Math.cos(as.rotY) * side * 13.5 * as.scale;
        const pz = as.z - Math.sin(as.rotY) * side * 13.5 * as.scale;
        const pBody = new CANNON.Body({ mass: 0 });
        pBody.addShape(new CANNON.Cylinder(2.9 * as.scale, 3.3 * as.scale, 10, 8));
        pBody.position.set(px, ay + 4.5, pz);
        this.physicsWorld.addBody(pBody);
        this.obstacles.push({ x: px, z: pz, radius: 3.3 * as.scale });
      }
    }

    // 3. Route 66 Roadside Gas Station & Diner Outpost (X = 80, Z = 674)
    this._buildRoute66Outpost(80, 674);

    // 4. Abandoned Desert Airstrip & Hangars (X = -460, Z = 820)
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

    // Paved forecourt apron off Route 66
    const apron = new THREE.Mesh(new THREE.BoxGeometry(44, 0.12, 34), concreteMat);
    apron.position.y = 0.06;
    apron.receiveShadow = true;
    outpost.add(apron);

    // Gas Canopy supported by steel columns
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(20, 0.85, 11), trimMat);
    canopy.position.set(-4, 5.2, -5);
    canopy.castShadow = true;
    outpost.add(canopy);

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
      }
    }

    // 4 Illuminated Fuel Dispensers on concrete islands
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
      this.physicsWorld.addBody(iBody);
      this._registerBoxCollider(ox + px, oz - 5, 2.1, 0.75);
    }

    // Route 66 Diner & Store building behind pumps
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
    this.physicsWorld.addBody(dinerBody);
    this._registerBoxCollider(ox - 4, oz + 8, 10, 5);

    // Tall Roadside Route 66 Neon Totem Sign
    const totemPole = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.3, 9.5, 8), new THREE.MeshStandardMaterial({ color: '#3b3e45' }));
    totemPole.position.set(14, 4.75, -10);
    outpost.add(totemPole);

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

    // 320m x 28m Runway tarmac
    const runway = new THREE.Mesh(new THREE.BoxGeometry(320, 0.16, 28), tarmacMat);
    runway.position.y = 0.08;
    runway.receiveShadow = true;
    airstrip.add(runway);

    // Centerline dashed runway markings + threshold bars
    for (let rx = -140; rx <= 140; rx += 18) {
      const dash = new THREE.Mesh(new THREE.PlaneGeometry(8.5, 0.55), stripeMat);
      dash.rotation.x = -Math.PI / 2;
      dash.position.set(rx, 0.18, 0);
      airstrip.add(dash);
    }
    for (const endX of [-152, 152]) {
      for (let tz = -10; tz <= 10; tz += 3.2) {
        const bar = new THREE.Mesh(new THREE.PlaneGeometry(10, 1.2), stripeMat);
        bar.rotation.x = -Math.PI / 2;
        bar.position.set(endX, 0.18, tz);
        airstrip.add(bar);
      }
    }

    // Two Drive-Through Corrugated Aircraft Hangars north of the runway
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
        this.physicsWorld.addBody(wBody);
        this._registerBoxCollider(ax + hx + sx, az + hz, 0.6, 14);
      }
    }

    // Old Airstrip Control Tower + Animated Orange Windsock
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

    const sockPole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 7.5, 6), metalMat);
    sockPole.position.set(58, 3.75, -24);
    airstrip.add(sockPole);

    this.windsock = new THREE.Mesh(
      new THREE.ConeGeometry(0.45, 2.2, 10, 1, true),
      new THREE.MeshStandardMaterial({ color: '#ff6d2e', side: THREE.DoubleSide, roughness: 0.7 })
    );
    this.windsock.rotation.z = -Math.PI / 2;
    this.windsock.position.set(ax + 59.1, 0.4 + 7.2, az - 24);
    this.group.add(this.windsock);

    this._registerBoxCollider(ax + 42, az - 34, 3.4, 3.4);
    this.group.add(airstrip);
  }

  /**
   * Region 1 Southern Extension: Lummus South Boardwalk, Beach Cabanas, and Coastal Kiosks
   */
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

    // Coastal Beach Cabanas along South Lummus Beach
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
      this._registerBoxCollider(cx, cz, 2.0, 2.0);
    });
  }

  _buildExpanded2400Perimeter() {
    const b = this.bounds;
    const makeWall = (x, y, z, hx, hy, hz) => {
      const body = new CANNON.Body({ mass: 0 });
      body.addShape(new CANNON.Box(new CANNON.Vec3(hx, hy, hz)));
      body.position.set(x, y, z);
      this.physicsWorld.addBody(body);
    };
    makeWall(0, 12, b.minZ - 2, 1220, 24, 2);
    makeWall(0, 12, b.maxZ + 2, 1220, 24, 2);
    makeWall(b.maxX + 2, 12, 0, 2, 24, 1220);
    makeWall(b.minX - 2, 12, 0, 2, 24, 1220);
  }

  /**
   * Returns exact ground/bridge/deck height at (x, z) across all 5 regions.
   */
  sampleGroundHeight(x, z) {
    // 1. MacArthur Causeway Bridge Deck & Ramps (Z in [-318.3..-301.7])
    if (z >= -318.3 && z <= -301.7) {
      if (x >= -145 && x < -35) {
        return ((x + 145) / 110) * this.causewayDeckY;
      }
      if (x >= -35 && x <= 265) {
        return this.causewayDeckY;
      }
      if (x > 265 && x <= 375) {
        return (1 - (x - 265) / 110) * this.causewayDeckY;
      }
      if (Math.hypot(x - 408, z + 310) < 40) {
        return 0.28;
      }
    }

    // 2. Mount Leonida Wooden Suspension Bridge Deck (X in [-765..-685], Z in [-743.8..-736.2])
    if (x >= -765 && x <= -685 && z >= -743.8 && z <= -736.2) {
      return this.suspensionBridgeY;
    }

    // 3. Desert Airstrip tarmac pad
    if (x >= -620 && x <= -300 && z >= 806 && z <= 834) {
      return 0.56;
    }

    // 4. Sculpted 2400x2400 analytical terrain
    return this.getTerrainHeight(x, z);
  }

  /**
   * Live region & landmark detection across the 2,400m x 2,400m open world.
   */
  getRegionAt(x, z) {
    if (z >= -322 && z <= -298 && x >= -150 && x <= 445) return 'MACARTHUR CAUSEWAY';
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
    for (const d of this._disposables) d.dispose?.();
    this.group.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        mats.forEach((m) => m.dispose());
      }
    });
    this.scene.remove(this.group);
  }
}
