#!/usr/bin/env node
/**
 * Fetches verified Stage 9 2K PBR maps and GLB assets into public/.
 * Uses Node built-ins only. Run: node scripts/fetch-stage9-ultra-assets.mjs
 */
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const publicRoot = path.join(projectRoot, 'public');
const modelsRoot = path.join(publicRoot, 'models');
const texturesRoot = path.join(publicRoot, 'textures', 'ultra');
const vehicleRoot = path.join(modelsRoot, 'vehicles');
const charsRoot = path.join(modelsRoot, 'chars');
const manifestPath = path.join(modelsRoot, 'asset-manifest.json');
const MIN_BYTES = 50 * 1024;
const ua = 'Gta-reprise-stage9-ultra-assets/1.0 (https://github.com/shivanktoper/Gta-reprise)';
const headers = { 'User-Agent': ua, Accept: '*/*' };

const texturePacks = [
  { slug: 'asphalt_02', name: 'weathered_asphalt', label: 'cracked/weathered asphalt' },
  { slug: 'concrete_wall_007', name: 'concrete_wall', label: 'concrete wall' },
  { slug: 'brick_wall_001', name: 'brick_wall', label: 'brick wall' },
  { slug: 'pavement_02', name: 'sidewalk_paving', label: 'weathered sidewalk paving stones' },
  { slug: 'rock_face_03', name: 'mountain_cliff_rock', label: 'mountain cliff rock' },
  { slug: 'damp_beach_sand_02', name: 'tropical_seabed_sand', label: 'tropical wet beach / seabed sand' },
];

const characterPlan = [
  ['Police_Male_01', 'police_officer_male.glb', 'VCPD uniformed male officer'],
  ['Police_Female_01', 'police_officer_female.glb', 'VCPD uniformed female officer'],
  ['Construction_Male_01', 'construction_worker_male.glb', 'construction worker'],
  ['Business_Female_01', 'formal_female_guest.glb', 'formal business attire / celebrity guest candidate'],
  ['Male_Adult_03', 'streetwear_companion_male.glb', 'casual male companion candidate'],
  ['Female_Adult_03', 'streetwear_companion_female.glb', 'casual female companion candidate'],
];

const vehiclePlan = [
  {
    file: 'light-helicopter.glb',
    url: 'https://tevy.dev/models/light-helicopter/v1/lod0.glb',
    source: 'https://tevy.dev/models/light-helicopter',
    label: 'CC0 1.0 Tevy light helicopter, 71,420 triangles; verify named rotor pivots',
    requiredNodes: [/main[_ ]?rotor/i, /tail[_ ]?rotor/i],
  },
  {
    file: 'speedboat.glb',
    url: 'https://tevy.dev/models/speedboat/v1/lod0.glb',
    source: 'https://tevy.dev/models/speedboat',
    label: 'CC0 1.0 Tevy speedboat with named outboard and propeller nodes',
    requiredNodes: [/propeller[_ ]?L/i, /propeller[_ ]?R/i],
  },
];

async function fetchResponse(url, { requireCors = true, accept = '*/*' } = {}) {
  const response = await fetch(url, {
    headers: { ...headers, Accept: accept },
    redirect: 'follow',
    signal: AbortSignal.timeout(180_000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  const allowOrigin = response.headers.get('access-control-allow-origin');
  if (requireCors && allowOrigin !== '*') {
    throw new Error(`Expected CORS ACAO:* for ${response.url}, received ${allowOrigin || '(none)'}`);
  }
  return response;
}

function glbJson(bytes, label, { requireSkinned = false } = {}) {
  if (bytes.length <= MIN_BYTES) throw new Error(`${label} is ${bytes.length} bytes (must exceed ${MIN_BYTES})`);
  if (bytes.toString('ascii', 0, 4) !== 'glTF' || bytes.readUInt32LE(4) !== 2 || bytes.readUInt32LE(8) !== bytes.length) {
    throw new Error(`${label} is not a complete glTF 2.0 binary`);
  }
  let offset = 12;
  let json = null;
  while (offset + 8 <= bytes.length) {
    const length = bytes.readUInt32LE(offset);
    const type = bytes.readUInt32LE(offset + 4);
    const start = offset + 8;
    if (start + length > bytes.length) throw new Error(`${label} has an out-of-range GLB chunk`);
    if (type === 0x4e4f534a) json = JSON.parse(bytes.toString('utf8', start, start + length).replace(/\0+$/g, '').trim());
    offset = start + length;
  }
  if (!json?.asset?.version?.startsWith('2.') || !Array.isArray(json.nodes)) throw new Error(`${label} lacks valid glTF 2 JSON/nodes`);
  if (requireSkinned && (!json.skins?.length || !json.meshes?.some((m) => m.primitives?.some((p) => p.attributes?.JOINTS_0 !== undefined)))) {
    throw new Error(`${label} does not contain a skinned rig`);
  }
  return json;
}

function jpegDimensions(bytes, label) {
  if (bytes.length <= MIN_BYTES || bytes[0] !== 0xff || bytes[1] !== 0xd8 || !bytes.subarray(-2).equals(Buffer.from([0xff, 0xd9]))) {
    throw new Error(`${label} is not a complete JPEG > 50 KB`);
  }
  let p = 2;
  while (p + 4 < bytes.length) {
    if (bytes[p] !== 0xff) { p++; continue; }
    while (bytes[p] === 0xff) p++;
    const marker = bytes[p++];
    if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    const length = bytes.readUInt16BE(p);
    if (length < 2 || p + length > bytes.length) throw new Error(`${label} contains an invalid JPEG segment`);
    if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
      return { height: bytes.readUInt16BE(p + 3), width: bytes.readUInt16BE(p + 5) };
    }
    p += length;
  }
  throw new Error(`${label} has no JPEG start-of-frame dimensions`);
}

function digest(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

async function writeBinary(destination, bytes) {
  await mkdir(path.dirname(destination), { recursive: true });
  const partial = `${destination}.part`;
  await writeFile(partial, bytes);
  await rename(partial, destination);
}

function extractZipEntry(archive, wanted) {
  let eocd = -1;
  for (let i = archive.length - 22; i >= Math.max(0, archive.length - 65_557); i--) {
    if (archive.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Rocketbox archive has no ZIP central directory');
  const count = archive.readUInt16LE(eocd + 10);
  let cursor = archive.readUInt32LE(eocd + 16);
  for (let i = 0; i < count; i++) {
    if (archive.readUInt32LE(cursor) !== 0x02014b50) throw new Error('Malformed Rocketbox ZIP entry');
    const method = archive.readUInt16LE(cursor + 10);
    const compressed = archive.readUInt32LE(cursor + 20);
    const rawSize = archive.readUInt32LE(cursor + 24);
    const nameSize = archive.readUInt16LE(cursor + 28);
    const extraSize = archive.readUInt16LE(cursor + 30);
    const commentSize = archive.readUInt16LE(cursor + 32);
    const localOffset = archive.readUInt32LE(cursor + 42);
    const name = archive.toString('utf8', cursor + 46, cursor + 46 + nameSize).replaceAll('\\', '/');
    if (name === wanted) {
      if (archive.readUInt32LE(localOffset) !== 0x04034b50) throw new Error(`Bad local header for ${wanted}`);
      const localName = archive.readUInt16LE(localOffset + 26);
      const localExtra = archive.readUInt16LE(localOffset + 28);
      const start = localOffset + 30 + localName + localExtra;
      const block = archive.subarray(start, start + compressed);
      const bytes = method === 0 ? Buffer.from(block) : method === 8 ? inflateRawSync(block) : null;
      if (!bytes || bytes.length !== rawSize) throw new Error(`Cannot extract or size-check ${wanted}`);
      return bytes;
    }
    cursor += 46 + nameSize + extraSize + commentSize;
  }
  throw new Error(`Rocketbox archive is missing ${wanted}`);
}

async function downloadTextures(records) {
  for (const pack of texturePacks) {
    const response = await fetchResponse(`https://api.polyhaven.com/files/${pack.slug}`, { requireCors: false, accept: 'application/json' });
    const files = await response.json();
    const maps = [
      ['Diffuse', 'albedo', /diffuse|diff/i],
      ['nor_gl', 'nor_gl', /normal/i],
      ['Rough', 'roughness', /rough/i],
    ];
    for (const [apiKey, mapName, suffixMatch] of maps) {
      const options = files?.[apiKey]?.['2k']?.jpg;
      if (!options?.url) throw new Error(`Poly Haven ${pack.slug} lacks 2K JPG ${apiKey}`);
      const response = await fetchResponse(options.url);
      const bytes = Buffer.from(await response.arrayBuffer());
      const label = `${pack.name}_${mapName}_2k.jpg`;
      const dims = jpegDimensions(bytes, label);
      if (dims.width !== 2048 || dims.height !== 2048) throw new Error(`${label} is ${dims.width}x${dims.height}, expected 2048x2048`);
      const destination = path.join(texturesRoot, label);
      await writeBinary(destination, bytes);
      records.push({
        file: `textures/ultra/${label}`,
        bytes: bytes.length,
        sha256: digest(bytes),
        source: `https://polyhaven.com/a/${pack.slug}`,
        license: 'CC0 1.0 Universal',
        surface: pack.label,
        map: mapName,
        resolution: '2048x2048 JPG',
        cors: response.headers.get('access-control-allow-origin'),
      });
      console.log(`Verified ${label}: 2048x2048, ${bytes.length.toLocaleString()} bytes, CORS *`);
    }
  }
}

async function downloadVehicles(records) {
  for (const vehicle of vehiclePlan) {
    const response = await fetchResponse(vehicle.url);
    const bytes = Buffer.from(await response.arrayBuffer());
    const json = glbJson(bytes, vehicle.file);
    const names = json.nodes.map((node) => node.name || '').filter(Boolean);
    for (const required of vehicle.requiredNodes) {
      if (!names.some((name) => required.test(name))) throw new Error(`${vehicle.file} is missing required separate node ${required}`);
    }
    const destination = path.join(vehicleRoot, vehicle.file);
    await writeBinary(destination, bytes);
    records.push({
      file: `models/vehicles/${vehicle.file}`,
      bytes: bytes.length,
      sha256: digest(bytes),
      source: vehicle.source,
      license: 'CC0 1.0 Universal',
      role: vehicle.label,
      namedNodes: names.filter((name) => vehicle.requiredNodes.some((regex) => regex.test(name))),
      cors: response.headers.get('access-control-allow-origin'),
    });
    console.log(`Verified ${vehicle.file}: ${bytes.length.toLocaleString()} bytes; ${names.filter((name) => vehicle.requiredNodes.some((regex) => regex.test(name))).join(', ')}`);
  }
}

async function downloadRocketbox(records) {
  const catalogResponse = await fetchResponse('https://github.com/ch-bas/rocketbox-threejs/releases/download/v0.3.0/index.json', { requireCors: false, accept: 'application/json' });
  const catalog = await catalogResponse.json();
  const plans = characterPlan.map(([id, file, role]) => {
    const avatar = catalog.avatars.find((item) => item.id === id);
    if (!avatar?.levels?.mid) throw new Error(`Rocketbox v0.3.0 catalog lacks ${id}`);
    return { id, file, role, info: avatar.levels.mid, destination: path.join(charsRoot, file) };
  });
  let archive;
  const needsArchive = [];
  for (const plan of plans) {
    try {
      const bytes = await readFile(plan.destination);
      glbJson(bytes, plan.file, { requireSkinned: true });
      if (digest(bytes) !== plan.info.sha256) needsArchive.push(plan);
      else plan.bytes = bytes;
    } catch { needsArchive.push(plan); }
  }
  if (needsArchive.length) {
    const response = await fetchResponse('https://github.com/ch-bas/rocketbox-threejs/releases/download/v0.3.0/rocketbox-threejs-mid.zip', { requireCors: false });
    archive = Buffer.from(await response.arrayBuffer());
    if (archive.length < 50_000_000) throw new Error(`Rocketbox release archive unexpectedly small: ${archive.length}`);
  }
  for (const plan of plans) {
    const bytes = plan.bytes || extractZipEntry(archive, plan.info.file);
    if (digest(bytes) !== plan.info.sha256) throw new Error(`Rocketbox hash mismatch for ${plan.id}`);
    const json = glbJson(bytes, plan.file, { requireSkinned: true });
    if (!plan.bytes) await writeBinary(plan.destination, bytes);
    records.push({
      file: `models/chars/${plan.file}`,
      bytes: bytes.length,
      sha256: digest(bytes),
      source: `https://github.com/ch-bas/rocketbox-threejs/releases/tag/v0.3.0 (${plan.id})`,
      license: 'MIT; see public/models/chars/LICENSE-ROCKETBOX.md',
      role: plan.role,
      rigged: true,
      triangleCount: (json.meshes || []).reduce((sum, mesh) => sum + (mesh.primitives || []).reduce((n, primitive) => n + (primitive.indices ? Math.floor(json.accessors[primitive.indices].count / 3) : 0), 0), 0),
      textureResolution: '1K mid tier',
      cors: 'same-origin after local extraction',
    });
    console.log(`Verified ${plan.file}: ${bytes.length.toLocaleString()} bytes, skinned rig, ${plan.role}`);
  }
}

async function updateManifest(records) {
  let manifest;
  try { manifest = JSON.parse(await readFile(manifestPath, 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; manifest = { project: 'Gta-reprise', assets: [] }; }
  const existing = new Map((Array.isArray(manifest.assets) ? manifest.assets : []).map((item) => [item.file, item]));
  for (const item of records) existing.set(item.file, item);
  manifest.generatedAt = new Date().toISOString();
  manifest.minimumBytes = MIN_BYTES + 1;
  manifest.corsPolicy = 'Direct Poly Haven and Tevy downloads were required to expose Access-Control-Allow-Origin: *. Rocketbox release GLBs are served locally from this origin after extraction.';
  manifest.assets = [...existing.values()];
  manifest.stage9 = {
    textureResolution: '2048x2048',
    packs: texturePacks.map((p) => ({ slug: p.slug, name: p.name, surface: p.label, license: 'CC0 1.0 Universal' })),
    sourceAttributions: [
      'Poly Haven PBR textures are CC0 1.0 Universal.',
      'Tevy aircraft/watercraft models are CC0 1.0 Universal.',
      'Additional Microsoft Rocketbox avatars are MIT-licensed; retain LICENSE-ROCKETBOX.md.',
    ],
  };
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
}

async function cleanLegacyAssets() {
  const unused = [
    path.join(publicRoot, 'assets', 'characters', 'protagonist_male.glb'),
    path.join(publicRoot, 'assets', 'characters', 'protagonist_female.glb'),
    path.join(publicRoot, 'assets', 'vehicles', 'supercar.glb'),
  ];
  for (const file of unused) {
    try { await rm(file); console.log(`Removed unused duplicate ${path.relative(publicRoot, file)}`); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  const legacyManifest = path.join(publicRoot, 'assets', 'manifest.json');
  await writeFile(legacyManifest, `${JSON.stringify({ generatedAt: new Date().toISOString(), assets: {}, note: 'Runtime assets are registered in /models/asset-manifest.json; duplicate legacy GLBs removed.' }, null, 2)}\n`);
}

async function main() {
  await Promise.all([mkdir(texturesRoot, { recursive: true }), mkdir(vehicleRoot, { recursive: true }), mkdir(charsRoot, { recursive: true })]);
  const records = [];
  await downloadTextures(records);
  await downloadVehicles(records);
  await downloadRocketbox(records);
  await cleanLegacyAssets();
  await updateManifest(records);
  for (const record of records) if (record.bytes <= MIN_BYTES) throw new Error(`${record.file} did not pass the minimum size check`);
  console.log(`\nStage 9 complete: ${records.length} verified assets added/updated in ${path.relative(projectRoot, manifestPath)}.`);
}

main().catch((error) => {
  console.error(`[stage9-ultra-assets] ${error.stack || error.message}`);
  process.exitCode = 1;
});
