import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { WORLD } from './WorldLayout.js';
import {
  createWetAsphaltTextures,
  createSidewalkTextures,
  createBoardwalkTextures,
  createSandTextures,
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

/**
 * Builds the 250 m x 250 m Ocean Drive Miami slice:
 * wet 4-lane asphalt, terrazzo sidewalks, crosswalks, 8 Art Deco neon hotels,
 * coastal park, teak boardwalk, beach + lifeguard tower, animated Atlantic ocean,
 * swaying palm trees (vertex + crown wind sway & subsurface sheen), streetlamps,
 * bollards, café awnings, and physics colliders.
 */
export class CityBuilder {
  constructor(scene, physicsWorld, { maxAnisotropy = 8 } = {}) {
    this.scene = scene;
    this.physicsWorld = physicsWorld;
    this.maxAnisotropy = maxAnisotropy;

    this.group = new THREE.Group();
    this.group.name = 'OceanDriveCity';
    this.scene.add(this.group);

    this.cameraOccluders = [];
    this.obstacles = []; // { x, z, radius } for pedestrian/exit avoidance
    this.neonMaterials = [];
    this.palmShaderUniforms = [];
    this.palmCrowns = [];
    this.waterNormalMap = null;
    this.waterNormalMap2 = null;
    this.waterMesh = null;
    this.foamMesh = null;
    this.streetLights = [];
    this.trafficSignals = [];
    this.crosswalkPhase = 0;
    this.crosswalkGreen = true; // PED walk signal toggles smoothly

    this._buildTextures();
    this._buildRoadAndGround();
    this._buildCrosswalks();
    this._buildArtDecoHotels();
    this._buildBackgroundSkyline();
    this._buildCoastalParkAndBoardwalk();
    this._buildBeachAndOcean();
    this._buildPalmTrees();
    this._buildStreetlampsAndBollards();
    this._buildPhysicsBounds();
  }

  _buildTextures() {
    this.asphaltTex = createWetAsphaltTextures(this.maxAnisotropy);
    this.sidewalkTex = createSidewalkTextures(this.maxAnisotropy);
    this.boardwalkTex = createBoardwalkTextures(this.maxAnisotropy);
    this.sandTex = createSandTextures(this.maxAnisotropy);
    this.waterNormalMap = createWaterNormalMap();
  }

  _buildRoadAndGround() {
    // 1. Main 4-lane Ocean Drive wet asphalt (250m playable + horizon aprons)
    // Base roughness MUST be 1.0 so the roughnessMap drives dry aggregate (0.90) vs mirror puddles (0.03)
    const roadMat = new THREE.MeshStandardMaterial({
      map: this.asphaltTex.map,
      roughnessMap: this.asphaltTex.roughnessMap,
      normalMap: this.asphaltTex.normalMap,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughness: 1.0,
      metalness: 0.08,
      envMapIntensity: 1.55,
    });

    const roadGeo = new THREE.PlaneGeometry(WORLD.roadWidth, WORLD.size);
    roadGeo.rotateX(-Math.PI / 2);
    const road = new THREE.Mesh(roadGeo, roadMat);
    road.position.y = 0;
    road.receiveShadow = true;
    road.name = 'OceanDriveAsphalt';
    this.group.add(road);

    // Horizon road aprons (north & south extensions so road reaches the sunset mist)
    const apronTexMap = this.asphaltTex.map.clone();
    apronTexMap.repeat.set(1, 10);
    apronTexMap.needsUpdate = true;

    const apronRoughMap = this.asphaltTex.roughnessMap.clone();
    apronRoughMap.repeat.set(1, 10);
    apronRoughMap.needsUpdate = true;

    const apronNormMap = this.asphaltTex.normalMap.clone();
    apronNormMap.repeat.set(1, 10);
    apronNormMap.needsUpdate = true;

    const apronMat = new THREE.MeshStandardMaterial({
      map: apronTexMap,
      roughnessMap: apronRoughMap,
      normalMap: apronNormMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughness: 1.0,
      metalness: 0.08,
      envMapIntensity: 1.35,
    });
    for (const dir of [-1, 1]) {
      const apron = new THREE.Mesh(new THREE.PlaneGeometry(WORLD.roadWidth, 220), apronMat);
      apron.rotation.x = -Math.PI / 2;
      apron.position.set(0, -0.002, dir * (WORLD.halfSize + 110));
      apron.receiveShadow = true;
      this.group.add(apron);
    }

    // 2. Side streets extending west between Art Deco hotel blocks
    const sideRoadMat = new THREE.MeshStandardMaterial({
      color: '#2c2f36',
      roughness: 0.56,
      metalness: 0.06,
      normalMap: this.asphaltTex.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      envMapIntensity: 1.1,
    });
    for (const sz of WORLD.sideStreetsZ) {
      const alley = new THREE.Mesh(
        new THREE.PlaneGeometry(90, WORLD.sideStreetHalfWidth * 2),
        sideRoadMat
      );
      alley.rotation.x = -Math.PI / 2;
      alley.position.set(-WORLD.roadHalfWidth - 45, 0.005, sz);
      alley.receiveShadow = true;
      this.group.add(alley);
    }

    // 3. West & East coral-limestone terrazzo sidewalks
    const sidewalkMat = new THREE.MeshStandardMaterial({
      map: this.sidewalkTex.map,
      roughnessMap: this.sidewalkTex.roughnessMap,
      normalMap: this.sidewalkTex.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughness: 0.85,
      metalness: 0.04,
      envMapIntensity: 0.9,
    });

    const swWidth = WORLD.eastSidewalkOuterX - WORLD.eastSidewalkInnerX; // 7.3 m
    const westSw = new THREE.Mesh(new THREE.BoxGeometry(swWidth, WORLD.curbHeight, WORLD.size), sidewalkMat);
    westSw.position.set(
      (WORLD.westSidewalkInnerX + WORLD.westSidewalkOuterX) * 0.5,
      WORLD.curbHeight * 0.5,
      0
    );
    westSw.receiveShadow = true;
    westSw.castShadow = true;
    this.group.add(westSw);

    const eastSw = new THREE.Mesh(new THREE.BoxGeometry(swWidth, WORLD.curbHeight, WORLD.size), sidewalkMat);
    eastSw.position.set(
      (WORLD.eastSidewalkInnerX + WORLD.eastSidewalkOuterX) * 0.5,
      WORLD.curbHeight * 0.5,
      0
    );
    eastSw.receiveShadow = true;
    eastSw.castShadow = true;
    this.group.add(eastSw);

    // Subtle curb accent trim (painted Miami white/cream edge)
    const curbMat = new THREE.MeshStandardMaterial({ color: '#ddd4cc', roughness: 0.72, metalness: 0.05 });
    for (const cx of [-WORLD.roadHalfWidth - 0.16, WORLD.roadHalfWidth + 0.16]) {
      const curb = new THREE.Mesh(new THREE.BoxGeometry(0.32, WORLD.curbHeight + 0.012, WORLD.size), curbMat);
      curb.position.set(cx, (WORLD.curbHeight + 0.012) * 0.5, 0);
      curb.receiveShadow = true;
      this.group.add(curb);
    }

    // West under-city ground apron (under hotels & skyline)
    const cityBase = new THREE.Mesh(
      new THREE.PlaneGeometry(180, 520),
      new THREE.MeshStandardMaterial({ color: '#2b2530', roughness: 0.85, metalness: 0.05 })
    );
    cityBase.rotation.x = -Math.PI / 2;
    cityBase.position.set(-106, -0.02, 0);
    cityBase.receiveShadow = true;
    this.group.add(cityBase);

    // Main physics ground plane (y = 0)
    const groundBody = new CANNON.Body({
      mass: 0,
      material: new CANNON.Material('asphalt'),
    });
    groundBody.addShape(new CANNON.Plane());
    groundBody.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    this.physicsWorld.addBody(groundBody);
  }

  _buildCrosswalks() {
    const stripeMat = new THREE.MeshStandardMaterial({
      color: '#ecebe6',
      roughness: 0.58,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const rampMat = new THREE.MeshStandardMaterial({ color: '#c8b9af', roughness: 0.82 });

    const stripeGeo = new THREE.PlaneGeometry(0.62, 3.8);
    stripeGeo.rotateX(-Math.PI / 2);

    const poleMat = new THREE.MeshStandardMaterial({ color: '#2b323b', roughness: 0.35, metalness: 0.8 });

    for (const cw of WORLD.crosswalks) {
      // Zebra stripes spanning Ocean Drive
      const count = 13;
      const spacing = (WORLD.roadWidth - 2.4) / (count - 1);
      for (let i = 0; i < count; i++) {
        const stripe = new THREE.Mesh(stripeGeo, stripeMat);
        stripe.position.set(-WORLD.roadHalfWidth + 1.2 + i * spacing, 0.015, cw.z);
        stripe.receiveShadow = true;
        this.group.add(stripe);
      }

      // Curb ramps on both sides
      for (const side of [-1, 1]) {
        const ramp = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.16, 4.2), rampMat);
        ramp.position.set(side * (WORLD.roadHalfWidth + 0.3), 0.07, cw.z);
        ramp.rotation.z = side * 0.14;
        ramp.receiveShadow = true;
        this.group.add(ramp);
      }

      // Pedestrian signal posts at the center & intersection crosswalks
      for (const side of [-1, 1]) {
        const px = side * (WORLD.roadHalfWidth + 0.85);
        const pz = cw.z + (side > 0 ? 3.2 : -3.2);
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.08, 3.1, 10), poleMat);
        post.position.set(px, WORLD.curbHeight + 1.55, pz);
        post.castShadow = true;
        this.group.add(post);

        const housing = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.56, 0.24), poleMat);
        housing.position.set(px, WORLD.curbHeight + 3.05, pz);
        housing.castShadow = true;
        this.group.add(housing);

        const signalMat = new THREE.MeshBasicMaterial({
          color: new THREE.Color(0.2, 2.2, 1.3),
        });
        const lens = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 0.18), signalMat);
        lens.position.set(px - side * 0.17, WORLD.curbHeight + 3.12, pz);
        lens.rotation.y = side > 0 ? -Math.PI / 2 : Math.PI / 2;
        this.group.add(lens);
        this.trafficSignals.push({ mat: signalMat });

        this.obstacles.push({ x: px, z: pz, radius: 0.45 });
      }
    }
  }

  _buildArtDecoHotels() {
    const hotelDefs = [
      { name: 'DELANO', sub: 'MIAMI BEACH', z: -102, w: 24, h: 24, d: 22, body: '#f7eee8', trim: '#38e8ff', neon: '#ff49b0', accent: '#3cf2ff', style: 'tower' },
      { name: 'CARLYLE', sub: 'HOTEL & BAR', z: -76, w: 22, h: 17, d: 21, body: '#f4dcc8', trim: '#ff70a6', neon: '#3cf2ff', accent: '#ffba52', style: 'streamline' },
      { name: 'COLONY', sub: 'OCEAN DRIVE', z: -36, w: 24, h: 18, d: 22, body: '#cdebe6', trim: '#33e0f5', neon: '#ff52b8', accent: '#54f0ff', style: 'stepped' },
      { name: 'PALOMA', sub: 'BOUTIQUE SUITES', z: -16, w: 15, h: 22, d: 22, body: '#f9d4dc', trim: '#ffe0f0', neon: '#ff9642', accent: '#ff4eb8', style: 'tower' },
      { name: 'BREAKWATER', sub: 'CLUB & LOUNGE', z: 14, w: 20, h: 19, d: 22, body: '#f2e8f5', trim: '#8cf0ff', neon: '#36f5ff', accent: '#ff47be', style: 'streamline' },
      { name: 'STARLIGHT', sub: 'CAFE & HOTEL', z: 36, w: 21, h: 15, d: 22, body: '#f7e4b8', trim: '#ff8a5b', neon: '#ff4eb8', accent: '#ffe16b', style: 'stepped' },
      { name: 'VERANDA', sub: 'BEACH RESORT', z: 76, w: 22, h: 20, d: 22, body: '#d8e6f7', trim: '#5ef2e8', neon: '#ff60a0', accent: '#48f2ff', style: 'tower' },
      { name: 'CLUB VICE', sub: 'ROOFTOP BAR', z: 102, w: 24, h: 23, d: 22, body: '#f5ccd9', trim: '#3af2ff', neon: '#ff2f92', accent: '#36f5ff', style: 'streamline' },
    ];

    const awningColors = ['#ff5a8a', '#2ec4b6', '#ff9f43', '#48dbfb', '#c56cf0'];
    const glowTints = ['#ffdfb8', '#ffd2a8', '#ffe4c8', '#ffd6dd', '#ffe8bc'];
    const rand = mulberry32(2026);

    hotelDefs.forEach((cfg, idx) => {
      const building = new THREE.Group();
      building.name = `Hotel_${cfg.name.replace(/\s+/g, '_')}`;
      const centerX = WORLD.hotelFrontX - cfg.d * 0.5;
      building.position.set(centerX, 0, cfg.z);

      const windowTex = createFacadeWindowTextures({
        cols: Math.max(4, Math.round(cfg.w / 3.4)),
        rows: Math.max(3, Math.round(cfg.h / 3.8)),
        frameColor: cfg.body,
        seed: idx + 11,
      });

      const bodyMat = new THREE.MeshStandardMaterial({
        color: cfg.body,
        roughness: 0.72,
        metalness: 0.04,
      });

      // Reflective Art Deco glass facade catching sunset sky & neon reflections
      const facadeMat = new THREE.MeshPhysicalMaterial({
        map: windowTex.map,
        emissiveMap: windowTex.emissiveMap,
        emissive: new THREE.Color(glowTints[idx % glowTints.length]),
        emissiveIntensity: 0.74 + (idx % 3) * 0.1 + rand() * 0.14,
        roughnessMap: windowTex.roughnessMap,
        roughness: 0.06,
        metalness: 0.15,
        clearcoat: 1.0,
        clearcoatRoughness: 0.07,
        reflectivity: 0.95,
        envMapIntensity: 1.65,
      });

      const trimMat = new THREE.MeshStandardMaterial({
        color: cfg.trim,
        roughness: 0.45,
        metalness: 0.15,
      });

      // Main building mass (front face points +X toward Ocean Drive)
      const mainMats = [facadeMat, bodyMat, bodyMat, bodyMat, facadeMat, facadeMat];
      const mainMesh = new THREE.Mesh(new THREE.BoxGeometry(cfg.d, cfg.h, cfg.w), mainMats);
      mainMesh.position.y = cfg.h * 0.5;
      mainMesh.castShadow = true;
      mainMesh.receiveShadow = true;
      building.add(mainMesh);
      this.cameraOccluders.push(mainMesh);

      // Stepped Art Deco ziggurat crown / parapet
      const crown1 = new THREE.Mesh(new THREE.BoxGeometry(cfg.d * 0.92, 1.5, cfg.w * 0.72), bodyMat);
      crown1.position.y = cfg.h + 0.75;
      crown1.castShadow = true;
      building.add(crown1);

      const crown2 = new THREE.Mesh(new THREE.BoxGeometry(cfg.d * 0.72, 1.9, cfg.w * 0.42), bodyMat);
      crown2.position.y = cfg.h + 2.45;
      crown2.castShadow = true;
      building.add(crown2);

      // Glowing neon roofline trim strips (tuned HDR for crisp bloom without wall washout)
      const roofNeonMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(cfg.neon).multiplyScalar(1.38),
      });
      this.neonMaterials.push(roofNeonMat);

      const frontNeon = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.22, cfg.w + 0.3), roofNeonMat);
      frontNeon.position.set(cfg.d * 0.5 + 0.12, cfg.h + 0.1, 0);
      building.add(frontNeon);

      const crownNeonMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(cfg.accent).multiplyScalar(1.42),
      });
      this.neonMaterials.push(crownNeonMat);

      const crownNeon = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.2, cfg.w * 0.72 + 0.2), crownNeonMat);
      crownNeon.position.set(cfg.d * 0.46 + 0.12, cfg.h + 1.5, 0);
      building.add(crownNeon);

      // Signature Art Deco vertical fin / spire
      if (cfg.style === 'tower' || cfg.style === 'streamline') {
        const fin = new THREE.Mesh(new THREE.BoxGeometry(1.8, cfg.h + 5.2, 1.6), trimMat);
        fin.position.set(cfg.d * 0.5 + 0.35, (cfg.h + 5.2) * 0.5, 0);
        fin.castShadow = true;
        building.add(fin);

        const finTube = new THREE.Mesh(new THREE.BoxGeometry(0.18, cfg.h + 5.4, 0.22), roofNeonMat);
        finTube.position.set(cfg.d * 0.5 + 1.32, (cfg.h + 5.4) * 0.5, 0);
        building.add(finTube);
      }

      // Horizontal Streamline Moderne "eyebrow" ledges above each floor
      const floors = Math.floor(cfg.h / 4.2);
      for (let f = 1; f < floors; f++) {
        const ledge = new THREE.Mesh(
          new THREE.BoxGeometry(0.85, 0.24, cfg.w * 0.96),
          trimMat
        );
        ledge.position.set(cfg.d * 0.5 + 0.35, f * 4.2, 0);
        ledge.castShadow = true;
        ledge.receiveShadow = true;
        building.add(ledge);
      }

      // Ground-floor marquee canopy & warm glowing lobby entrance
      const canopy = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.42, cfg.w * 0.88), bodyMat);
      canopy.position.set(cfg.d * 0.5 + 1.5, 3.85, 0);
      canopy.castShadow = true;
      canopy.receiveShadow = true;
      building.add(canopy);

      const canopyNeon = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, cfg.w * 0.88 + 0.1), crownNeonMat);
      canopyNeon.position.set(cfg.d * 0.5 + 3.12, 3.85, 0);
      building.add(canopyNeon);

      // Horizontal neon hotel sign above canopy
      const hSignTex = createNeonSignTexture(cfg.name, {
        subtext: cfg.sub,
        color: cfg.neon,
        accentColor: cfg.accent,
      });
      const hSignMat = new THREE.MeshBasicMaterial({
        map: hSignTex,
        color: new THREE.Color(1.45, 1.45, 1.45),
      });
      const hSign = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(10.5, cfg.w * 0.65), 2.8), hSignMat);
      hSign.position.set(cfg.d * 0.5 + 0.28, cfg.h + 2.45, 0);
      hSign.rotation.y = Math.PI / 2;
      building.add(hSign);

      const signBack = new THREE.Mesh(
        new THREE.BoxGeometry(0.32, 3.0, Math.min(10.7, cfg.w * 0.67)),
        new THREE.MeshStandardMaterial({ color: '#1b1426', roughness: 0.6, metalness: 0.5 })
      );
      signBack.position.set(cfg.d * 0.5 + 0.1, cfg.h + 2.45, 0);
      building.add(signBack);

      // Vertical neon blade sign projecting toward Ocean Drive (visible looking down the strip!)
      const vSignTex = createNeonSignTexture(cfg.name, {
        color: cfg.accent,
        accentColor: cfg.neon,
        vertical: true,
      });
      const vSignMat = new THREE.MeshBasicMaterial({
        map: vSignTex,
        color: new THREE.Color(1.5, 1.5, 1.5),
      });
      const vSideMat = new THREE.MeshStandardMaterial({ color: '#181122', roughness: 0.55, metalness: 0.6 });
      const bladeGeo = new THREE.BoxGeometry(1.7, 7.6, 0.28);
      const blade = new THREE.Mesh(bladeGeo, [vSideMat, vSideMat, vSideMat, vSideMat, vSignMat, vSignMat]);
      blade.position.set(cfg.d * 0.5 + 1.4, 8.8, cfg.w * 0.34);
      blade.castShadow = true;
      building.add(blade);

      // Subtle sidewalk café umbrellas tucked right against hotel front (leaving clear walk lane!)
      const umbColor = awningColors[idx % awningColors.length];
      const umbMat = new THREE.MeshStandardMaterial({ color: umbColor, roughness: 0.8 });
      const poleMat = new THREE.MeshStandardMaterial({ color: '#d8d8de', roughness: 0.3, metalness: 0.85 });
      const numUmbrellas = 2;
      for (let u = 0; u < numUmbrellas; u++) {
        const uz = (u - 0.5) * (cfg.w * 0.52);
        const ux = cfg.d * 0.5 + 1.65;
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.35, 8), poleMat);
        pole.position.set(ux, 1.32, uz);
        building.add(pole);

        const cap = new THREE.Mesh(new THREE.ConeGeometry(1.35, 0.42, 8), umbMat);
        cap.position.set(ux, 2.52, uz);
        cap.castShadow = true;
        building.add(cap);

        const table = new THREE.Mesh(
          new THREE.CylinderGeometry(0.55, 0.55, 0.07, 12),
          new THREE.MeshStandardMaterial({ color: '#f2eae4', roughness: 0.5 })
        );
        table.position.set(ux, 0.85, uz);
        building.add(table);

        // Register small cafe obstacle in world coords
        this.obstacles.push({ x: centerX + ux, z: cfg.z + uz, radius: 0.72 });
      }

      // Selective neon glow pool on just 2 hero hotels for rich wet-asphalt reflection at locked 60 FPS
      if (idx === 2 || idx === 4) {
        const glowColor = idx === 2 ? cfg.neon : cfg.accent;
        const pl = new THREE.PointLight(glowColor, 18, 38, 1.5);
        pl.position.set(WORLD.hotelFrontX + 3.2, 5.4, cfg.z);
        this.group.add(pl);
      }

      this.group.add(building);

      // Physics static box for hotel footprint
      const hBody = new CANNON.Body({ mass: 0 });
      hBody.addShape(new CANNON.Box(new CANNON.Vec3(cfg.d * 0.5, cfg.h * 0.5, cfg.w * 0.5)));
      hBody.position.set(centerX, cfg.h * 0.5, cfg.z);
      this.physicsWorld.addBody(hBody);

      // Slight random roof detail (AC units / pergola)
      if (rand() > 0.25) {
        const unit = new THREE.Mesh(
          new THREE.BoxGeometry(3.2, 1.2, 2.8),
          new THREE.MeshStandardMaterial({ color: '#a8aeb8', roughness: 0.7, metalness: 0.3 })
        );
        unit.position.set(centerX - 3, cfg.h + 0.6, cfg.z + cfg.w * 0.28);
        this.group.add(unit);
      }
    });
  }

  _buildBackgroundSkyline() {
    const rand = mulberry32(777);
    const towerPalettes = ['#3e3a54', '#4d3f5e', '#323e56', '#563c59'];
    const winTex = createFacadeWindowTextures({ cols: 8, rows: 14, frameColor: '#3a344c', seed: 99 });
    const skylineMat = new THREE.MeshPhysicalMaterial({
      map: winTex.map,
      emissiveMap: winTex.emissiveMap,
      emissive: new THREE.Color('#ffd6b0'),
      emissiveIntensity: 0.72,
      roughnessMap: winTex.roughnessMap,
      roughness: 0.08,
      metalness: 0.25,
      clearcoat: 0.85,
      clearcoatRoughness: 0.1,
      reflectivity: 0.9,
      envMapIntensity: 1.4,
    });

    for (let i = 0; i < 16; i++) {
      const h = 38 + rand() * 58;
      const w = 16 + rand() * 14;
      const d = 16 + rand() * 14;
      const z = -140 + i * 19 + (rand() - 0.5) * 6;
      const x = -68 - rand() * 38;
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(d, h, w), skylineMat);
      mesh.position.set(x, h * 0.5, z);
      this.group.add(mesh);

      // Subtle rooftop beacon / neon band
      if (rand() > 0.4) {
        const bandCol = rand() > 0.5 ? '#ff4eb8' : '#3cf2ff';
        const band = new THREE.Mesh(
          new THREE.BoxGeometry(d + 0.4, 0.45, w + 0.4),
          new THREE.MeshBasicMaterial({ color: new THREE.Color(bandCol).multiplyScalar(1.6) })
        );
        band.position.set(x, h - 1.2, z);
        this.group.add(band);
      }
      void towerPalettes;
    }
  }

  _buildCoastalParkAndBoardwalk() {
    // Manicured Lummus-style lawn strip
    const parkWidth = WORLD.parkOuterX - WORLD.parkInnerX;
    const grassMat = new THREE.MeshStandardMaterial({
      color: '#2e5e3d',
      roughness: 0.92,
      metalness: 0.0,
    });
    const lawn = new THREE.Mesh(new THREE.BoxGeometry(parkWidth, WORLD.curbHeight - 0.02, WORLD.size), grassMat);
    lawn.position.set((WORLD.parkInnerX + WORLD.parkOuterX) * 0.5, (WORLD.curbHeight - 0.02) * 0.5, 0);
    lawn.receiveShadow = true;
    this.group.add(lawn);

    // Timber coastal boardwalk
    const bwWidth = WORLD.boardwalkOuterX - WORLD.boardwalkInnerX;
    const bwMat = new THREE.MeshStandardMaterial({
      map: this.boardwalkTex.map,
      roughnessMap: this.boardwalkTex.roughnessMap,
      normalMap: this.boardwalkTex.normalMap,
      normalScale: new THREE.Vector2(0.8, 0.8),
      roughness: 0.88,
      metalness: 0.04,
    });
    const bw = new THREE.Mesh(new THREE.BoxGeometry(bwWidth, WORLD.boardwalkY, WORLD.size), bwMat);
    bw.position.set((WORLD.boardwalkInnerX + WORLD.boardwalkOuterX) * 0.5, WORLD.boardwalkY * 0.5, 0);
    bw.receiveShadow = true;
    bw.castShadow = true;
    this.group.add(bw);

    // Boardwalk railings (instanced posts + continuous rails)
    const railMat = new THREE.MeshStandardMaterial({ color: '#e6dfd7', roughness: 0.55, metalness: 0.15 });
    const postCount = 62;
    const postGeo = new THREE.BoxGeometry(0.14, 1.08, 0.14);
    const posts = new THREE.InstancedMesh(postGeo, railMat, postCount);
    posts.castShadow = true;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < postCount; i++) {
      const pz = -WORLD.halfSize + 4 + i * 4.0;
      dummy.position.set(WORLD.boardwalkOuterX - 0.18, WORLD.boardwalkY + 0.54, pz);
      dummy.updateMatrix();
      posts.setMatrixAt(i, dummy.matrix);
    }
    this.group.add(posts);

    const topRail = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.09, WORLD.size), railMat);
    topRail.position.set(WORLD.boardwalkOuterX - 0.18, WORLD.boardwalkY + 1.08, 0);
    topRail.castShadow = true;
    this.group.add(topRail);

    const midRail = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.07, WORLD.size), railMat);
    midRail.position.set(WORLD.boardwalkOuterX - 0.18, WORLD.boardwalkY + 0.56, 0);
    this.group.add(midRail);

    // Park benches along the east promenade
    const benchWood = new THREE.MeshStandardMaterial({ color: '#8c5e3c', roughness: 0.72 });
    const benchMetal = new THREE.MeshStandardMaterial({ color: '#2b333d', roughness: 0.35, metalness: 0.8 });
    for (let z = -96; z <= 96; z += 24) {
      if (WORLD.crosswalks.some((cw) => Math.abs(cw.z - z) < 7)) continue;
      const bench = new THREE.Group();
      bench.position.set(17.6, WORLD.curbHeight, z);
      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.08, 2.2), benchWood);
      seat.position.set(0, 0.45, 0);
      seat.castShadow = true;
      bench.add(seat);
      const back = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.48, 2.2), benchWood);
      back.position.set(0.26, 0.76, 0);
      back.rotation.z = -0.18;
      back.castShadow = true;
      bench.add(back);
      for (const lz of [-0.85, 0.85]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.45, 0.08), benchMetal);
        leg.position.set(0, 0.225, lz);
        bench.add(leg);
      }
      this.group.add(bench);
      this.obstacles.push({ x: 17.6, z, radius: 1.15 });
    }
  }

  _buildBeachAndOcean() {
    // Sloping golden beach sand
    const sandWidth = 52;
    const sandGeo = new THREE.PlaneGeometry(sandWidth, 480, 12, 16);
    sandGeo.rotateX(-Math.PI / 2);
    const pos = sandGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const lx = pos.getX(i); // -26..+26
      const t = (lx + sandWidth * 0.5) / sandWidth; // 0 at boardwalk -> 1 in water
      pos.setY(i, 0.22 * (1 - t) - 0.55 * t);
    }
    sandGeo.computeVertexNormals();

    const sandMat = new THREE.MeshStandardMaterial({
      map: this.sandTex.map,
      normalMap: this.sandTex.normalMap,
      normalScale: new THREE.Vector2(0.7, 0.7),
      roughness: 0.94,
      metalness: 0.0,
    });
    const beach = new THREE.Mesh(sandGeo, sandMat);
    beach.position.set(WORLD.boardwalkOuterX + sandWidth * 0.5, 0, 0);
    beach.receiveShadow = true;
    this.group.add(beach);

    // Iconic Pastel Art Deco Miami Beach Lifeguard Tower
    const tower = new THREE.Group();
    tower.name = 'LifeguardTower';
    tower.position.set(60, 0.05, -18);

    const stiltMat = new THREE.MeshStandardMaterial({ color: '#e8e0d8', roughness: 0.7 });
    const cabinMat = new THREE.MeshStandardMaterial({ color: '#6be5e8', roughness: 0.55 });
    const roofMat = new THREE.MeshStandardMaterial({ color: '#ff6e9c', roughness: 0.5 });

    for (const sx of [-1.4, 1.4]) {
      for (const sz of [-1.4, 1.4]) {
        const stilt = new THREE.Mesh(new THREE.BoxGeometry(0.24, 2.8, 0.24), stiltMat);
        stilt.position.set(sx, 1.4, sz);
        stilt.castShadow = true;
        tower.add(stilt);
      }
    }
    const deck = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.28, 4.2), stiltMat);
    deck.position.y = 2.8;
    deck.castShadow = true;
    tower.add(deck);

    const cabin = new THREE.Mesh(new THREE.BoxGeometry(2.8, 2.4, 2.8), cabinMat);
    cabin.position.y = 4.14;
    cabin.castShadow = true;
    tower.add(cabin);

    const roof = new THREE.Mesh(new THREE.ConeGeometry(2.6, 1.15, 4), roofMat);
    roof.position.y = 5.9;
    roof.rotation.y = Math.PI / 4;
    roof.castShadow = true;
    tower.add(roof);

    // Stairs down toward boardwalk
    const stairs = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.18, 1.2), stiltMat);
    stairs.position.set(-2.9, 1.45, 0);
    stairs.rotation.z = 0.72;
    stairs.castShadow = true;
    tower.add(stairs);
    this.group.add(tower);

    // Animated Atlantic Ocean stretching to horizon with turquoise-to-indigo depth tinting
    const oceanGeo = new THREE.PlaneGeometry(460, 600, 24, 1);
    oceanGeo.rotateX(-Math.PI / 2);
    const oPos = oceanGeo.attributes.position;
    const oColors = new Float32Array(oPos.count * 3);
    const shallowTint = new THREE.Color('#188496');
    const midTint = new THREE.Color('#0f4e74');
    const deepTint = new THREE.Color('#091d42');
    const tmpTint = new THREE.Color();

    for (let i = 0; i < oPos.count; i++) {
      const t = THREE.MathUtils.clamp((oPos.getX(i) + 230) / 460, 0, 1);
      if (t < 0.18) {
        tmpTint.copy(shallowTint).lerp(midTint, t / 0.18);
      } else {
        tmpTint.copy(midTint).lerp(deepTint, Math.pow((t - 0.18) / 0.82, 0.75));
      }
      oColors[i * 3] = tmpTint.r;
      oColors[i * 3 + 1] = tmpTint.g;
      oColors[i * 3 + 2] = tmpTint.b;
    }
    oceanGeo.setAttribute('color', new THREE.BufferAttribute(oColors, 3));

    // Dual intersecting wave normal layers for sunset glitter and Fresnel sparkle
    this.waterNormalMap2 = this.waterNormalMap.clone();
    this.waterNormalMap2.repeat.set(18, 34);
    this.waterNormalMap2.needsUpdate = true;

    const oceanMat = new THREE.MeshPhysicalMaterial({
      color: '#ffffff',
      vertexColors: true,
      roughness: 0.08,
      metalness: 0.14,
      clearcoat: 0.9,
      clearcoatRoughness: 0.05,
      clearcoatNormalMap: this.waterNormalMap2,
      clearcoatNormalScale: new THREE.Vector2(0.45, 0.45),
      reflectivity: 0.95,
      ior: 1.333,
      normalMap: this.waterNormalMap,
      normalScale: new THREE.Vector2(0.68, 0.68),
      envMapIntensity: 2.15,
      transparent: true,
      opacity: 0.94,
    });
    this.waterMesh = new THREE.Mesh(oceanGeo, oceanMat);
    this.waterMesh.position.set(WORLD.waterlineX + 225, -0.22, 0);
    this.waterMesh.receiveShadow = true;
    this.group.add(this.waterMesh);

    // Gentle white surf foam strip at the shoreline
    const foamMat = new THREE.MeshBasicMaterial({
      color: '#f5e6e8',
      transparent: true,
      opacity: 0.46,
    });
    this.foamMesh = new THREE.Mesh(new THREE.PlaneGeometry(4.5, 480), foamMat);
    this.foamMesh.rotation.x = -Math.PI / 2;
    this.foamMesh.position.set(WORLD.waterlineX - 3.2, -0.17, 0);
    this.group.add(this.foamMesh);
  }

  /**
   * Builds curved Miami Royal Palm trees with vertex-shader & crown wind sway on arched fronds
   * and warm subsurface-style backlight sheen against the golden-hour sun!
   */
  _buildPalmTrees() {
    const rand = mulberry32(4242);

    const trunkMat = new THREE.MeshStandardMaterial({
      color: '#7a6354',
      roughness: 0.9,
      metalness: 0.02,
    });

    // Shared feathered frond geometry (curved arching diamond-ribbed palm leaf)
    const frondGeo = this._createPalmFrondGeometry();
    const frondMat = new THREE.MeshPhysicalMaterial({
      color: '#2e6f3e',
      roughness: 0.56,
      metalness: 0.02,
      sheen: 0.35,
      sheenRoughness: 0.45,
      sheenColor: new THREE.Color(0x88cc44),
      side: THREE.DoubleSide,
    });

    const swayUniform = { value: 0 };
    this.palmShaderUniforms.push(swayUniform);

    frondMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = swayUniform;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform float uTime;`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           vec4 wOrigin = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
           float tipWeight = smoothstep(0.15, 3.6, position.z);
           float phase = wOrigin.x * 0.35 + wOrigin.z * 0.27;
           float gust = sin(uTime * 1.45 + phase) * 0.65 + sin(uTime * 2.85 + phase * 1.7 + position.z) * 0.25;
           transformed.y += gust * 0.24 * tipWeight;
           transformed.x += sin(uTime * 1.15 + phase * 0.8) * 0.18 * tipWeight;`
        );
    };

    const coconutMat = new THREE.MeshStandardMaterial({ color: '#4c3522', roughness: 0.82 });
    const coconutGeo = new THREE.SphereGeometry(0.14, 7, 7);

    // Curated palm placements along both Ocean Drive curbs, park lawn, and boardwalk
    // Keep clear sightlines behind spawn points so trunks never block the initial camera!
    const nearSpawn = (px, pz) => {
      for (const sp of [WORLD.spawns.male, WORLD.spawns.female]) {
        if (Math.hypot(px - sp.x, pz - sp.z) < 8.5) return true;
      }
      return false;
    };
    const placements = [];
    for (let z = -108; z <= 108; z += 16) {
      if (WORLD.crosswalks.some((cw) => Math.abs(cw.z - z) < 6.5)) continue;
      const wx = -10.8;
      const wz = z + (rand() - 0.5) * 1.4;
      if (!nearSpawn(wx, wz)) {
        placements.push({ x: wx, y: WORLD.curbHeight, z: wz, lean: 0.55 + rand() * 0.35, h: 9.5 + rand() * 3.8 });
      }
      const ex = 10.9;
      const ez = z + 4 + (rand() - 0.5) * 1.6;
      if (!nearSpawn(ex, ez)) {
        placements.push({ x: ex, y: WORLD.curbHeight, z: ez, lean: -0.45 - rand() * 0.35, h: 10.0 + rand() * 4.0 });
      }
    }
    // Park grove palms
    for (let z = -104; z <= 104; z += 14) {
      placements.push({
        x: 21.5 + rand() * 9.5,
        y: WORLD.curbHeight,
        z: z + (rand() - 0.5) * 4,
        lean: (rand() - 0.5) * 0.9,
        h: 10.5 + rand() * 4.8,
      });
    }

    for (const p of placements) {
      const tree = new THREE.Group();
      tree.position.set(p.x, p.y, p.z);

      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(p.lean * 0.35, p.h * 0.33, (rand() - 0.5) * 0.3),
        new THREE.Vector3(p.lean * 0.85, p.h * 0.68, (rand() - 0.5) * 0.45),
        new THREE.Vector3(p.lean, p.h, (rand() - 0.5) * 0.5),
      ]);

      const trunkGeo = new THREE.TubeGeometry(curve, 12, 0.22, 8, false);
      // Taper trunk radius upward for realistic palm silhouette
      const posAttr = trunkGeo.attributes.position;
      const v = new THREE.Vector3();
      const center = new THREE.Vector3();
      for (let i = 0; i < posAttr.count; i++) {
        v.fromBufferAttribute(posAttr, i);
        const t = Math.max(0, Math.min(1, v.y / p.h));
        curve.getPointAt(t, center);
        const taper = 1.25 - t * 0.58;
        v.sub(center).multiplyScalar(taper).add(center);
        posAttr.setXYZ(i, v.x, v.y, v.z);
      }
      trunkGeo.computeVertexNormals();

      const trunk = new THREE.Mesh(trunkGeo, trunkMat);
      trunk.castShadow = true;
      trunk.receiveShadow = true;
      tree.add(trunk);

      // Crown group at curve tip
      const tip = curve.getPointAt(1);
      const crown = new THREE.Group();
      crown.position.copy(tip);

      // Coconuts cluster
      for (let c = 0; c < 4; c++) {
        const ang = (c / 4) * Math.PI * 2 + rand() * 0.4;
        const coco = new THREE.Mesh(coconutGeo, coconutMat);
        coco.position.set(Math.cos(ang) * 0.22, -0.25, Math.sin(ang) * 0.22);
        crown.add(coco);
      }

      // 11 arching fronds in two lush tiers
      const numFronds = 11;
      for (let f = 0; f < numFronds; f++) {
        const frond = new THREE.Mesh(frondGeo, frondMat);
        const ang = (f / numFronds) * Math.PI * 2 + rand() * 0.25;
        const tier = f % 2 === 0 ? 0.16 : -0.22;
        frond.rotation.order = 'YXZ';
        frond.rotation.y = ang;
        frond.rotation.x = tier + (rand() - 0.5) * 0.14;
        const sc = 0.85 + rand() * 0.34;
        frond.scale.set(sc, sc, sc);
        frond.castShadow = true;
        crown.add(frond);
      }

      tree.add(crown);
      this.palmCrowns.push({
        crown,
        phase: p.x * 0.31 + p.z * 0.23,
      });
      this.group.add(tree);

      // Register small trunk obstacle for NPCs & physics
      this.obstacles.push({ x: p.x, z: p.z, radius: 0.52 });
      const pBody = new CANNON.Body({ mass: 0 });
      pBody.addShape(new CANNON.Cylinder(0.28, 0.32, 3.6, 8));
      pBody.position.set(p.x, 1.8, p.z);
      this.physicsWorld.addBody(pBody);
    }
  }

  _createPalmFrondGeometry() {
    const segs = 10;
    const len = 3.8;
    const maxW = 0.82;
    const positions = [];
    const indices = [];
    const uvs = [];

    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const z = t * len;
      const archY = Math.sin(t * Math.PI * 0.85) * 0.65 - t * t * 1.35;
      const halfW = Math.sin(Math.pow(t, 0.72) * Math.PI) * maxW;

      // Left leaflet edge, center spine (slightly raised), right leaflet edge
      positions.push(-halfW, archY - 0.18 * (halfW / maxW), z);
      positions.push(0, archY, z);
      positions.push(halfW, archY - 0.18 * (halfW / maxW), z);

      uvs.push(0, t, 0.5, t, 1, t);

      if (i < segs) {
        const row = i * 3;
        const next = (i + 1) * 3;
        indices.push(row, next, row + 1);
        indices.push(row + 1, next, next + 1);
        indices.push(row + 1, next + 1, row + 2);
        indices.push(row + 2, next + 1, next + 2);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  _buildStreetlampsAndBollards() {
    const poleMat = new THREE.MeshStandardMaterial({ color: '#1f2833', roughness: 0.35, metalness: 0.82 });
    // HDR emissive warm-peach globe for selective bloom!
    const globeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.55, 1.0) });

    const lampPositions = [];
    for (let z = -98; z <= 98; z += 22) {
      lampPositions.push({ x: -10.35, y: WORLD.curbHeight, z, dir: 1 });
      lampPositions.push({ x: 10.35, y: WORLD.curbHeight, z, dir: -1 });
      lampPositions.push({ x: WORLD.boardwalkOuterX - 0.65, y: WORLD.boardwalkY, z: z + 11, dir: -1 });
    }

    const postGeo = new THREE.CylinderGeometry(0.06, 0.11, 5.4, 8);
    const armGeo = new THREE.BoxGeometry(1.15, 0.08, 0.08);
    const globeGeo = new THREE.SphereGeometry(0.24, 12, 10);

    const posts = new THREE.InstancedMesh(postGeo, poleMat, lampPositions.length);
    const arms = new THREE.InstancedMesh(armGeo, poleMat, lampPositions.length);
    const globes = new THREE.InstancedMesh(globeGeo, globeMat, lampPositions.length);
    posts.castShadow = true;

    const dummy = new THREE.Object3D();
    lampPositions.forEach((lp, i) => {
      dummy.position.set(lp.x, lp.y + 2.7, lp.z);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      posts.setMatrixAt(i, dummy.matrix);

      dummy.position.set(lp.x + lp.dir * 0.55, lp.y + 5.36, lp.z);
      dummy.updateMatrix();
      arms.setMatrixAt(i, dummy.matrix);

      dummy.position.set(lp.x + lp.dir * 1.05, lp.y + 5.2, lp.z);
      dummy.updateMatrix();
      globes.setMatrixAt(i, dummy.matrix);

      // Keep real point lights very selective (2 central boulevard pools) for silky 60 FPS
      if (Math.abs(lp.x) < 12 && (lp.z === -10 || lp.z === 34) && lp.x > 0) {
        const pl = new THREE.PointLight('#ffbe88', 22, 34, 1.5);
        pl.position.set(lp.x + lp.dir * 1.05, lp.y + 5.0, lp.z);
        this.group.add(pl);
        this.streetLights.push(pl);
      }

      if (Math.abs(lp.x) < 12) {
        this.obstacles.push({ x: lp.x, z: lp.z, radius: 0.35 });
      }
    });

    this.group.add(posts, arms, globes);

    // Coastal deco bollards lining the east edge of the road near crosswalks
    const bollardGeo = new THREE.CylinderGeometry(0.11, 0.13, 0.85, 10);
    const bollardMat = new THREE.MeshStandardMaterial({ color: '#ddd4cc', roughness: 0.55, metalness: 0.2 });
    const bollards = new THREE.InstancedMesh(bollardGeo, bollardMat, 24);
    bollards.castShadow = true;
    let bIdx = 0;
    for (const cw of WORLD.crosswalks) {
      for (const side of [-1, 1]) {
        for (const dz of [-4.2, -3.2, 3.2, 4.2]) {
          if (bIdx >= 24) break;
          dummy.position.set(side * (WORLD.roadHalfWidth + 0.55), WORLD.curbHeight + 0.425, cw.z + dz);
          dummy.updateMatrix();
          bollards.setMatrixAt(bIdx++, dummy.matrix);
        }
      }
    }
    this.group.add(bollards);
  }

  _buildPhysicsBounds() {
    const b = WORLD.bounds;
    const makeWall = (x, y, z, hx, hy, hz) => {
      const body = new CANNON.Body({ mass: 0 });
      body.addShape(new CANNON.Box(new CANNON.Vec3(hx, hy, hz)));
      body.position.set(x, y, z);
      this.physicsWorld.addBody(body);
    };
    // North, South, East ocean edge, West facade backup wall
    makeWall(0, 3, b.minZ - 1, 80, 3, 1);
    makeWall(0, 3, b.maxZ + 1, 80, 3, 1);
    makeWall(b.maxX + 1, 3, 0, 1, 3, 130);
    makeWall(b.minX - 1, 3, 0, 1, 3, 130);
  }

  update(dt, elapsed) {
    // Wind-swaying palm frond shader uniform
    for (const u of this.palmShaderUniforms) {
      u.value = elapsed;
    }

    // Gentle palm crown group wind sway
    for (let i = 0; i < this.palmCrowns.length; i++) {
      const c = this.palmCrowns[i];
      c.crown.rotation.z = Math.sin(elapsed * 1.1 + c.phase) * 0.028;
      c.crown.rotation.x = Math.cos(elapsed * 0.85 + c.phase * 1.3) * 0.022;
    }

    // Dual-layer animated Atlantic ocean wave scrolling for sunset glitter
    if (this.waterNormalMap) {
      this.waterNormalMap.offset.x = (elapsed * 0.028) % 1;
      this.waterNormalMap.offset.y = (elapsed * 0.016) % 1;
    }
    if (this.waterNormalMap2) {
      this.waterNormalMap2.offset.x = (-elapsed * 0.021) % 1;
      this.waterNormalMap2.offset.y = (elapsed * 0.031) % 1;
    }
    if (this.foamMesh) {
      this.foamMesh.position.x = WORLD.waterlineX - 3.2 + Math.sin(elapsed * 1.15) * 0.65;
      this.foamMesh.material.opacity = 0.42 + Math.sin(elapsed * 1.15) * 0.08;
    }

    // Subtle neon pulse on hero signs
    for (let i = 0; i < this.neonMaterials.length; i++) {
      const mat = this.neonMaterials[i];
      if (!mat.userData.baseColor) mat.userData.baseColor = mat.color.clone();
      const pulse = 0.94 + Math.sin(elapsed * 2.2 + i * 1.1) * 0.06;
      mat.color.copy(mat.userData.baseColor).multiplyScalar(pulse);
    }

    // Crosswalk signal timing (pedestrians walk for 10s, stop for 5s)
    this.crosswalkPhase += dt;
    const cycle = this.crosswalkPhase % 15;
    this.crosswalkGreen = cycle < 10;
    const sigCol = this.crosswalkGreen ? [0.2, 2.2, 1.3] : [2.4, 0.35, 0.45];
    for (const s of this.trafficSignals) {
      s.mat.color.setRGB(sigCol[0], sigCol[1], sigCol[2]);
    }
  }

  dispose() {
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