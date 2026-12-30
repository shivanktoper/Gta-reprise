import * as THREE from 'three';

/**
 * Deterministic seeded PRNG (Mulberry32) so procedural PBR maps look crisp and repeatable.
 */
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
 * Tileable value noise helper for natural asphalt puddles, plaster, and sand ripples.
 */
function createTileNoise(gridSize, seed) {
  const rand = mulberry32(seed);
  const grid = new Float32Array(gridSize * gridSize);
  for (let i = 0; i < grid.length; i++) grid[i] = rand();

  const sample = (x, y) => {
    const gx = ((x % gridSize) + gridSize) % gridSize;
    const gy = ((y % gridSize) + gridSize) % gridSize;
    const x0 = Math.floor(gx);
    const y0 = Math.floor(gy);
    const x1 = (x0 + 1) % gridSize;
    const y1 = (y0 + 1) % gridSize;
    const fx = gx - x0;
    const fy = gy - y0;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const n00 = grid[y0 * gridSize + x0];
    const n10 = grid[y0 * gridSize + x1];
    const n01 = grid[y1 * gridSize + x0];
    const n11 = grid[y1 * gridSize + x1];
    const nx0 = n00 + (n10 - n00) * sx;
    const nx1 = n01 + (n11 - n01) * sx;
    return nx0 + (nx1 - nx0) * sy;
  };

  return (u, v) => {
    return (
      sample(u * gridSize, v * gridSize) * 0.55 +
      sample(u * gridSize * 2, v * gridSize * 2) * 0.28 +
      sample(u * gridSize * 4, v * gridSize * 4) * 0.17
    );
  };
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function setupTexture(canvas, { isColor = false, repeatX = 1, repeatY = 1, anisotropy = 8 } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates high-detail normal map CanvasTexture from a grayscale height array (0..1).
 */
function heightToNormalTexture(heightData, size, strength = 2.5, repeatX = 1, repeatY = 1) {
  const canvas = makeCanvas(size, size);
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const out = img.data;

  const at = (x, y) => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return heightData[wy * size + wx];
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      const invLen = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const idx = (y * size + x) * 4;
      out[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      // +dy: CanvasTexture uses flipY, so canvas rows run opposite to texture V.
      out[idx + 1] = Math.round((dy * invLen * 0.5 + 0.5) * 255);
      out[idx + 2] = Math.round((invLen * 0.5 + 0.5) * 255);
      out[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return setupTexture(canvas, { isColor: false, repeatX, repeatY });
}

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Tileable height field of expanding rain-drop rings, used inside puddles.
 */
function createRainRipples(size, count, seed) {
  const rand = mulberry32(seed);
  const field = new Float32Array(size * size);

  for (let i = 0; i < count; i++) {
    const cx = Math.floor(rand() * size);
    const cy = Math.floor(rand() * size);
    const radius = 8 + rand() * 24;
    const amp = 0.008 + rand() * 0.01;
    const reach = Math.ceil(radius + 8);

    for (let dy = -reach; dy <= reach; dy++) {
      for (let dx = -reach; dx <= reach; dx++) {
        const off = Math.sqrt(dx * dx + dy * dy) - radius;
        if (Math.abs(off) > 8) continue;
        const wave = Math.cos((off / 8) * Math.PI * 2) * (1 - Math.abs(off) / 8);
        const x = (cx + dx + size) % size;
        const y = (cy + dy + size) % size;
        field[y * size + x] += wave * amp;
      }
    }
  }
  return field;
}

/**
 * Multi-layered wet Miami asphalt PBR texture set with lane markings, mirror
 * puddles with rain ripples, tire wear and aggregate micro-grain.
 * Use with material.roughness = 1 so the map values are applied unscaled.
 */
export function createWetAsphaltTextures(maxAnisotropy = 8) {
  const size = 1024;
  const albedoC = makeCanvas(size, size);
  const roughC = makeCanvas(size, size);
  const aCtx = albedoC.getContext('2d');
  const rCtx = roughC.getContext('2d');

  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const heights = new Float32Array(size * size);

  const puddleNoise = createTileNoise(6, 101);
  const grimeNoise = createTileNoise(16, 202);
  const stoneNoise = createTileNoise(96, 252);
  const ripples = createRainRipples(size, 320, 272);
  const rand = mulberry32(303);

  const DRY_ROUGH = 0.9;
  const PAINT_ROUGH = 0.6;
  const PUDDLE_ROUGH = 0.03;
  const WATER_LEVEL = 0.62;

  // [centre U, width in px, dashed]; matches the painted markings below
  const markings = [
    [0.491, 9, false], [0.509, 9, false],
    [0.285, 8, true], [0.715, 8, true],
    [0.08, 9, false], [0.92, 9, false],
  ];
  const isPainted = (x, y) =>
    markings.some(([uc, width, dashed]) =>
      Math.abs(x + 0.5 - uc * size) <= width / 2 &&
      (!dashed || (y >= 30 && (y - 30) % 512 < 180)));

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const puddleVal = puddleNoise(u, v);
      const grimeVal = grimeNoise(u, v);
      const stone = stoneNoise(u, v) - 0.5;
      const grain = (rand() - 0.5) * 0.14;

      // Subtle tire-wear bands along the 4 lanes
      const laneCenter =
        Math.exp(-Math.pow((u - 0.17) / 0.06, 2)) +
        Math.exp(-Math.pow((u - 0.37) / 0.06, 2)) +
        Math.exp(-Math.pow((u - 0.63) / 0.06, 2)) +
        Math.exp(-Math.pow((u - 0.83) / 0.06, 2));

      // Crisp puddle outline, broken up by the aggregate, plus gutter pooling
      const shoulder = Math.pow(Math.abs(u - 0.5) * 2, 4);
      const wetness = puddleVal + shoulder * 0.07 + laneCenter * 0.015 + stone * 0.035;
      const puddle = smoothstep(0.575, 0.615, wetness);
      const damp = smoothstep(0.51, 0.59, wetness);

      // Asphalt base colour, darker where damp and darkest under water
      let base = 48 + grimeVal * 20 + grain * 30 + stone * 40;
      base -= laneCenter * 7;
      base *= 1 - damp * 0.2 - puddle * 0.28;
      base = Math.max(14, Math.min(96, base));

      const r = Math.round(base * 0.98);
      const g = Math.round(base * 0.99);
      const b = Math.round(base * 1.04);

      // Dry stays at 0.90; only real water turns mirror-smooth
      const dryRough = isPainted(x, y) ? PAINT_ROUGH : DRY_ROUGH;
      const rough = dryRough * (1 - puddle) + PUDDLE_ROUGH * puddle;
      const rByte = Math.round(rough * 255);

      // Water fills the pores to a flat level, leaving only the rain ripples
      const idx1 = y * size + x;
      const dryHeight = WATER_LEVEL + stone * 0.5 + grain * 0.6 + (grimeVal - 0.5) * 0.2;
      const waterHeight = WATER_LEVEL + ripples[idx1];
      heights[idx1] = dryHeight * (1 - puddle) + waterHeight * puddle;

      const idx = idx1 * 4;
      aImg.data[idx] = r;
      aImg.data[idx + 1] = g;
      aImg.data[idx + 2] = b;
      aImg.data[idx + 3] = 255;

      rImg.data[idx] = rByte;
      rImg.data[idx + 1] = rByte;
      rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  // Subtle crack / tar seams
  aCtx.strokeStyle = 'rgba(15, 16, 18, 0.35)';
  aCtx.lineWidth = 2;
  for (let i = 0; i < 6; i++) {
    let cx = rand() * size;
    let cy = rand() * size;
    aCtx.beginPath();
    aCtx.moveTo(cx, cy);
    for (let s = 0; s < 10; s++) {
      cx += (rand() - 0.5) * 70;
      cy += rand() * 80;
      aCtx.lineTo(cx, cy);
    }
    aCtx.stroke();
  }

  // Painted road lane markings directly on the 19m road UV (U: 0..1 across width)
  const paintLine = (uCenter, widthPx, color, dashed = false) => {
    const x = uCenter * size;
    aCtx.fillStyle = color;
    if (!dashed) {
      aCtx.fillRect(x - widthPx / 2, 0, widthPx, size);
    } else {
      const dashLen = 180;
      const gap = 332;
      for (let y = 30; y < size; y += dashLen + gap) {
        aCtx.fillRect(x - widthPx / 2, y, widthPx, dashLen);
      }
    }
  };

  // Double amber-yellow center dividers
  paintLine(0.491, 9, 'rgba(242, 184, 52, 0.92)');
  paintLine(0.509, 9, 'rgba(242, 184, 52, 0.92)');

  // Dashed white lane dividers separating the 4 lanes
  paintLine(0.285, 8, 'rgba(235, 236, 240, 0.85)', true);
  paintLine(0.715, 8, 'rgba(235, 236, 240, 0.85)', true);

  // Solid edge lines near curbs
  paintLine(0.08, 9, 'rgba(225, 228, 232, 0.78)');
  paintLine(0.92, 9, 'rgba(225, 228, 232, 0.78)');

  const map = setupTexture(albedoC, { isColor: true, repeatX: 1, repeatY: 12, anisotropy: maxAnisotropy });
  const roughnessMap = setupTexture(roughC, { isColor: false, repeatX: 1, repeatY: 12, anisotropy: maxAnisotropy });
  const normalMap = heightToNormalTexture(heights, size, 3.2, 1, 12);
  normalMap.anisotropy = maxAnisotropy;

  return { map, roughnessMap, normalMap };
}

/**
 * Miami Art Deco coral-limestone / terrazzo sidewalk pavers PBR set.
 */
export function createSidewalkTextures(maxAnisotropy = 8) {
  const size = 512;
  const albedoC = makeCanvas(size, size);
  const roughC = makeCanvas(size, size);
  const aCtx = albedoC.getContext('2d');
  const rCtx = roughC.getContext('2d');
  const heights = new Float32Array(size * size);
  const rand = mulberry32(404);
  const noise = createTileNoise(8, 505);

  const tiles = 4;
  const step = size / tiles;

  // Base warm coral-terrazzo slab tones
  aCtx.fillStyle = '#c8beb4';
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#c4c4c4';
  rCtx.fillRect(0, 0, size, size);

  for (let ty = 0; ty < tiles; ty++) {
    for (let tx = 0; tx < tiles; tx++) {
      const tint = Math.round((rand() - 0.5) * 14);
      const r = 198 + tint;
      const g = 186 + tint;
      const b = 176 + tint;
      aCtx.fillStyle = `rgb(${r},${g},${b})`;
      aCtx.fillRect(tx * step + 3, ty * step + 3, step - 6, step - 6);

      const rg = 170 + Math.round((rand() - 0.5) * 40);
      rCtx.fillStyle = `rgb(${rg},${rg},${rg})`;
      rCtx.fillRect(tx * step + 3, ty * step + 3, step - 6, step - 6);

      // Subtle decorative accent strip on alternating pavers
      if ((tx + ty) % 2 === 0) {
        aCtx.fillStyle = 'rgba(210, 165, 155, 0.14)';
        aCtx.fillRect(tx * step + 10, ty * step + 10, step - 20, step - 20);
      }
    }
  }

  // Joints
  aCtx.strokeStyle = 'rgba(72, 66, 62, 0.55)';
  aCtx.lineWidth = 4;
  rCtx.strokeStyle = 'rgb(235,235,235)';
  rCtx.lineWidth = 4;
  for (let i = 0; i <= tiles; i++) {
    const p = i * step;
    aCtx.beginPath(); aCtx.moveTo(p, 0); aCtx.lineTo(p, size); aCtx.stroke();
    aCtx.beginPath(); aCtx.moveTo(0, p); aCtx.lineTo(size, p); aCtx.stroke();
    rCtx.beginPath(); rCtx.moveTo(p, 0); rCtx.lineTo(p, size); rCtx.stroke();
    rCtx.beginPath(); rCtx.moveTo(0, p); rCtx.lineTo(size, p); rCtx.stroke();
  }

  // Speckles / terrazzo chips
  for (let i = 0; i < 1600; i++) {
    const sx = rand() * size;
    const sy = rand() * size;
    const bright = rand() > 0.5;
    aCtx.fillStyle = bright ? 'rgba(255,248,240,0.22)' : 'rgba(90,82,78,0.18)';
    aCtx.fillRect(sx, sy, 2, 2);
  }

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const gx = x % step;
      const gy = y % step;
      const seam = gx < 3 || gx > step - 3 || gy < 3 || gy > step - 3 ? 0.15 : 1.0;
      heights[y * size + x] = seam * (0.75 + noise(x / size, y / size) * 0.25);
    }
  }

  return {
    map: setupTexture(albedoC, { isColor: true, repeatX: 2, repeatY: 36, anisotropy: maxAnisotropy }),
    roughnessMap: setupTexture(roughC, { isColor: false, repeatX: 2, repeatY: 36, anisotropy: maxAnisotropy }),
    normalMap: heightToNormalTexture(heights, size, 2.2, 2, 36),
  };
}

/**
 * Weathered coastal boardwalk teak plank PBR texture set.
 */
export function createBoardwalkTextures(maxAnisotropy = 8) {
  const size = 512;
  const albedoC = makeCanvas(size, size);
  const roughC = makeCanvas(size, size);
  const aCtx = albedoC.getContext('2d');
  const rCtx = roughC.getContext('2d');
  const heights = new Float32Array(size * size);
  const rand = mulberry32(606);

  const planks = 8;
  const plankH = size / planks;

  for (let p = 0; p < planks; p++) {
    const y0 = p * plankH;
    const v = Math.round((rand() - 0.5) * 26);
    aCtx.fillStyle = `rgb(${132 + v}, ${96 + Math.round(v * 0.8)}, ${68 + Math.round(v * 0.6)})`;
    aCtx.fillRect(0, y0, size, plankH - 3);

    const rg = 185 + Math.round((rand() - 0.5) * 35);
    rCtx.fillStyle = `rgb(${rg},${rg},${rg})`;
    rCtx.fillRect(0, y0, size, plankH - 3);

    // Wood grain streaks
    for (let g = 0; g < 18; g++) {
      aCtx.fillStyle = rand() > 0.5 ? 'rgba(65,42,26,0.16)' : 'rgba(180,140,104,0.12)';
      aCtx.fillRect(0, y0 + rand() * (plankH - 4), size, 1 + rand() * 2.5);
    }

    // Gap seam
    aCtx.fillStyle = 'rgba(32,24,18,0.85)';
    aCtx.fillRect(0, y0 + plankH - 3, size, 3);
    rCtx.fillStyle = 'rgb(245,245,245)';
    rCtx.fillRect(0, y0 + plankH - 3, size, 3);
  }

  for (let y = 0; y < size; y++) {
    const inPlank = y % plankH;
    const edge = inPlank >= plankH - 4 ? 0.1 : 0.8 + Math.sin(y * 0.45) * 0.08 + (rand() - 0.5) * 0.06;
    for (let x = 0; x < size; x++) {
      heights[y * size + x] = edge;
    }
  }

  return {
    map: setupTexture(albedoC, { isColor: true, repeatX: 2, repeatY: 28, anisotropy: maxAnisotropy }),
    roughnessMap: setupTexture(roughC, { isColor: false, repeatX: 2, repeatY: 28, anisotropy: maxAnisotropy }),
    normalMap: heightToNormalTexture(heights, size, 2.8, 2, 28),
  };
}

/**
 * Beach sand texture with gentle wind ripples.
 */
export function createSandTextures(maxAnisotropy = 8) {
  const size = 512;
  const albedoC = makeCanvas(size, size);
  const aCtx = albedoC.getContext('2d');
  const img = aCtx.createImageData(size, size);
  const heights = new Float32Array(size * size);
  const noise = createTileNoise(10, 707);
  const rand = mulberry32(808);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const n = noise(u, v);
      const ripple = Math.sin((u * 14 + n * 1.4) * Math.PI * 2) * 0.5 + 0.5;
      const grain = (rand() - 0.5) * 14;
      const h = ripple * 0.65 + n * 0.35;
      heights[y * size + x] = h;

      const idx = (y * size + x) * 4;
      img.data[idx] = Math.round(Math.min(255, Math.max(0, 212 + ripple * 16 + grain)));
      img.data[idx + 1] = Math.round(Math.min(255, Math.max(0, 188 + ripple * 14 + grain)));
      img.data[idx + 2] = Math.round(Math.min(255, Math.max(0, 150 + ripple * 12 + grain)));
      img.data[idx + 3] = 255;
    }
  }
  aCtx.putImageData(img, 0, 0);

  return {
    map: setupTexture(albedoC, { isColor: true, repeatX: 6, repeatY: 22, anisotropy: maxAnisotropy }),
    normalMap: heightToNormalTexture(heights, size, 1.9, 6, 22),
  };
}

/**
 * Art Deco window facade texture pair (albedo + emissive sunset interior lights + roughness).
 */
export function createFacadeWindowTextures({
  cols = 6,
  rows = 5,
  frameColor = '#f4e9df',
  seed = 1,
} = {}) {
  const size = 512;
  const albedoC = makeCanvas(size, size);
  const emissiveC = makeCanvas(size, size);
  const roughC = makeCanvas(size, size);
  const aCtx = albedoC.getContext('2d');
  const eCtx = emissiveC.getContext('2d');
  const rCtx = roughC.getContext('2d');
  const rand = mulberry32(seed * 997 + 13);

  aCtx.fillStyle = frameColor;
  aCtx.fillRect(0, 0, size, size);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(205,205,205)';
  rCtx.fillRect(0, 0, size, size);

  const cellW = size / cols;
  const cellH = size / rows;
  const padX = cellW * 0.16;
  const padY = cellH * 0.18;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const wx = c * cellW + padX;
      const wy = r * cellH + padY;
      const ww = cellW - padX * 2;
      const wh = cellH - padY * 2;

      // Dark tinted coastal glass base
      const grad = aCtx.createLinearGradient(wx, wy, wx, wy + wh);
      grad.addColorStop(0, '#2a4d5c');
      grad.addColorStop(0.55, '#19313d');
      grad.addColorStop(1, '#3b2b3d');
      aCtx.fillStyle = grad;
      aCtx.fillRect(wx, wy, ww, wh);

      // Glossy glass roughness
      rCtx.fillStyle = 'rgb(24,24,24)';
      rCtx.fillRect(wx, wy, ww, wh);

      // Warm hotel interior lighting for sunset vibe
      const litRoll = rand();
      if (litRoll > 0.32) {
        const isCyan = rand() > 0.72;
        const isPink = rand() > 0.85;
        const color = isPink
          ? 'rgba(255, 130, 195, 0.82)'
          : isCyan
            ? 'rgba(92, 224, 240, 0.75)'
            : `rgba(255, ${188 + Math.round(rand() * 42)}, ${112 + Math.round(rand() * 45)}, ${0.55 + rand() * 0.4})`;

        const eGrad = eCtx.createLinearGradient(wx, wy, wx, wy + wh);
        eGrad.addColorStop(0, color);
        eGrad.addColorStop(1, 'rgba(255, 150, 90, 0.18)');
        eCtx.fillStyle = eGrad;
        eCtx.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);

        // Curtains / blinds silhouette
        if (rand() > 0.45) {
          eCtx.fillStyle = 'rgba(0,0,0,0.45)';
          const curtainW = ww * (0.2 + rand() * 0.25);
          eCtx.fillRect(wx, wy, curtainW, wh);
          if (rand() > 0.5) eCtx.fillRect(wx + ww - curtainW, wy, curtainW, wh);
        }
      }

      // Window mullions
      aCtx.strokeStyle = 'rgba(240,235,230,0.85)';
      aCtx.lineWidth = 3;
      aCtx.strokeRect(wx, wy, ww, wh);
      aCtx.beginPath();
      aCtx.moveTo(wx + ww * 0.5, wy);
      aCtx.lineTo(wx + ww * 0.5, wy + wh);
      aCtx.moveTo(wx, wy + wh * 0.52);
      aCtx.lineTo(wx + ww, wy + wh * 0.52);
      aCtx.stroke();

      eCtx.strokeStyle = '#08080a';
      eCtx.lineWidth = 3;
      eCtx.beginPath();
      eCtx.moveTo(wx + ww * 0.5, wy);
      eCtx.lineTo(wx + ww * 0.5, wy + wh);
      eCtx.moveTo(wx, wy + wh * 0.52);
      eCtx.lineTo(wx + ww, wy + wh * 0.52);
      eCtx.stroke();
    }
  }

  return {
    map: setupTexture(albedoC, { isColor: true }),
    emissiveMap: setupTexture(emissiveC, { isColor: true }),
    roughnessMap: setupTexture(roughC, { isColor: false }),
  };
}

/**
 * Generates an illuminated Art Deco neon hotel sign texture (crisp emissive typography).
 */
export function createNeonSignTexture(text, {
  subtext = 'OCEAN DRIVE',
  color = '#ff4eb8',
  accentColor = '#3cf2ff',
  bgColor = '#140c1f',
  vertical = false,
} = {}) {
  const width = vertical ? 192 : 512;
  const height = vertical ? 640 : 192;
  const canvas = makeCanvas(width, height);
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, width, height);

  // Double neon Art Deco frame
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 5;
  ctx.shadowColor = accentColor;
  ctx.shadowBlur = 18;
  ctx.strokeRect(12, 12, width - 24, height - 24);

  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.shadowColor = color;
  ctx.shadowBlur = 14;
  ctx.strokeRect(22, 22, width - 44, height - 44);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  if (vertical) {
    const chars = text.replace(/\s+/g, '').split('');
    const step = (height - 100) / Math.max(chars.length, 1);
    ctx.font = '900 54px "Trebuchet MS", "Arial Black", sans-serif';
    chars.forEach((ch, idx) => {
      const cy = 62 + step * (idx + 0.5);
      ctx.shadowColor = color;
      ctx.shadowBlur = 22;
      ctx.fillStyle = color;
      ctx.fillText(ch, width / 2, cy);
      ctx.shadowBlur = 6;
      ctx.fillStyle = '#fff5fb';
      ctx.fillText(ch, width / 2, cy);
    });
  } else {
    ctx.font = '900 58px "Trebuchet MS", "Arial Black", sans-serif';
    ctx.shadowColor = color;
    ctx.shadowBlur = 24;
    ctx.fillStyle = color;
    ctx.fillText(text, width / 2, height * 0.44);
    ctx.shadowBlur = 6;
    ctx.fillStyle = '#fff5fb';
    ctx.fillText(text, width / 2, height * 0.44);

    if (subtext) {
      ctx.font = '700 22px "Trebuchet MS", sans-serif';
      ctx.shadowColor = accentColor;
      ctx.shadowBlur = 14;
      ctx.fillStyle = accentColor;
      ctx.fillText(subtext, width / 2, height * 0.76);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates an ocean normal map that scrolls smoothly in the render loop.
 */
export function createWaterNormalMap() {
  const size = 256;
  const heights = new Float32Array(size * size);
  const n1 = createTileNoise(8, 909);
  const n2 = createTileNoise(16, 1010);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      heights[y * size + x] =
        n1(u, v) * 0.55 +
        n2(u, v) * 0.25 +
        Math.sin((u * 6 + v * 3) * Math.PI * 2) * 0.1 +
        Math.cos((v * 8 - u * 2) * Math.PI * 2) * 0.1;
    }
  }
  return heightToNormalTexture(heights, size, 2.2, 12, 24);
}
