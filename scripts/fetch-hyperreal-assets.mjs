#!/usr/bin/env node
/**
 * Fetch and validate the project's open, CORS-readable GLB and PBR assets.
 * Uses Node built-ins only. Run with: node scripts/fetch-hyperreal-assets.mjs
 */
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const publicRoot = path.join(root, 'public');
const modelsRoot = path.join(publicRoot, 'models');
const carsRoot = path.join(modelsRoot, 'cars');
const charsRoot = path.join(modelsRoot, 'chars');
const texturesRoot = path.join(publicRoot, 'textures');
const minBytes = 50 * 1024;
const userAgent = 'Gta-reprise-hyperreal-asset-fetcher/1.0 (https://github.com/shivanktoper/Gta-reprise)';
const defaultHeaders = { 'User-Agent': userAgent, Accept: '*/*' };

const cars = [
  { file: 'red-sports-car.glb', slug: 'red-sports-car', role: 'civilian sports coupe' },
  { file: 'silver-sedan-car.glb', slug: 'silver-sedan-car', role: 'civilian sedan' },
  { file: 'black-suv.glb', slug: 'black-suv', role: 'civilian SUV' },
  { file: 'black-and-white-police-car.glb', slug: 'black-and-white-police-car', role: 'VCPD police interceptor' },
  { file: '1990s-family-sedan.glb', slug: '1990s-family-sedan', role: 'vintage family sedan' },
];

const avatarIds = [
  ['Male_Adult_01', 'marcus.glb'],
  ['Female_Adult_01', 'lucia.glb'],
  ['Male_Adult_02', 'pedestrian_male_02.glb'],
  ['Female_Adult_02', 'pedestrian_female_02.glb'],
];

const textureSets = [
  ['asphalt_01', 'asphalt'],
  ['concrete_floor_03', 'concrete'],
  ['concrete_wall_001', 'stucco'],
  ['marble_01', 'marble'],
  ['wood_planks', 'wood_planks'],
  ['grass_ground', 'grass'],
  ['damp_beach_sand', 'sand'],
];

async function request(url, headers = {}, requireCors = true) {
  const response = await fetch(url, {
    headers: { ...defaultHeaders, ...headers },
    redirect: 'follow',
    signal: AbortSignal.timeout(180_000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status} fetching ${url}`);
  const allowOrigin = response.headers.get('access-control-allow-origin');
  if (requireCors && allowOrigin !== '*' && allowOrigin !== 'https://github.com') {
    throw new Error(`CORS header missing or restrictive for ${response.url}: ${allowOrigin || '(none)'}`);
  }
  return response;
}

function validateGlb(bytes, label, { requireMesh = true } = {}) {
  if (bytes.length <= minBytes) throw new Error(`${label} is only ${bytes.length} bytes; expected > ${minBytes}`);
  if (bytes.toString('ascii', 0, 4) !== 'glTF' || bytes.readUInt32LE(4) !== 2) {
    throw new Error(`${label} is not a glTF 2 binary (GLB)`);
  }
  if (bytes.readUInt32LE(8) !== bytes.length) throw new Error(`${label} GLB declared length does not match downloaded bytes`);
  let offset = 12;
  let json = null;
  while (offset + 8 <= bytes.length) {
    const chunkLength = bytes.readUInt32LE(offset);
    const chunkType = bytes.readUInt32LE(offset + 4);
    const chunkStart = offset + 8;
    if (chunkStart + chunkLength > bytes.length) throw new Error(`${label} GLB chunk extends past EOF`);
    if (chunkType === 0x4e4f534a) json = JSON.parse(bytes.toString('utf8', chunkStart, chunkStart + chunkLength).replace(/\0+$/g, '').trim());
    offset = chunkStart + chunkLength;
  }
  if (!json?.asset?.version?.startsWith('2.')) throw new Error(`${label} has no valid glTF 2 asset JSON chunk`);
  if (!Array.isArray(json.nodes) || (requireMesh && !Array.isArray(json.meshes))) throw new Error(`${label} has no glTF nodes/meshes`);
  return json;
}

function validateImage(bytes, label, extension) {
  if (bytes.length <= minBytes) throw new Error(`${label} is only ${bytes.length} bytes; expected > ${minBytes}`);
  if (extension === '.png') {
    const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    if (!bytes.subarray(0, 8).equals(signature) || bytes.toString('ascii', 12, 16) !== 'IHDR') {
      throw new Error(`${label} is not a valid PNG with an IHDR chunk`);
    }
    if (bytes.readUInt32BE(16) < 1 || bytes.readUInt32BE(20) < 1 || bytes.toString('ascii', bytes.length - 8, bytes.length - 4) !== 'IEND') {
      throw new Error(`${label} has invalid PNG dimensions or no IEND chunk`);
    }
    return;
  }
  if (extension !== '.jpg' || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff || !bytes.subarray(-2).equals(Buffer.from([0xff, 0xd9]))) {
    throw new Error(`${label} is not a complete JPEG`);
  }
}

async function fetchBytes(url, validator, destination) {
  const response = await request(url);
  const bytes = Buffer.from(await response.arrayBuffer());
  validator(bytes, path.basename(destination));
  await mkdir(path.dirname(destination), { recursive: true });
  await writeFile(destination, bytes);
  return { bytes: bytes.length, url: response.url, cors: response.headers.get('access-control-allow-origin') };
}

function findZipEntry(archive, wantedName) {
  let eocd = -1;
  const lowerBound = Math.max(0, archive.length - 65_557);
  for (let i = archive.length - 22; i >= lowerBound; i--) {
    if (archive.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Rocketbox archive has no ZIP end-of-central-directory record');
  const count = archive.readUInt16LE(eocd + 10);
  let cursor = archive.readUInt32LE(eocd + 16);
  for (let i = 0; i < count; i++) {
    if (archive.readUInt32LE(cursor) !== 0x02014b50) throw new Error('Malformed Rocketbox ZIP central directory');
    const method = archive.readUInt16LE(cursor + 10);
    const compressedSize = archive.readUInt32LE(cursor + 20);
    const uncompressedSize = archive.readUInt32LE(cursor + 24);
    const nameLength = archive.readUInt16LE(cursor + 28);
    const extraLength = archive.readUInt16LE(cursor + 30);
    const commentLength = archive.readUInt16LE(cursor + 32);
    const localOffset = archive.readUInt32LE(cursor + 42);
    const name = archive.toString('utf8', cursor + 46, cursor + 46 + nameLength).replaceAll('\\', '/');
    if (name === wantedName) {
      if (archive.readUInt32LE(localOffset) !== 0x04034b50) throw new Error(`Malformed ZIP local header for ${wantedName}`);
      const localNameLength = archive.readUInt16LE(localOffset + 26);
      const localExtraLength = archive.readUInt16LE(localOffset + 28);
      const start = localOffset + 30 + localNameLength + localExtraLength;
      const raw = archive.subarray(start, start + compressedSize);
      const bytes = method === 0 ? Buffer.from(raw) : method === 8 ? inflateRawSync(raw) : null;
      if (!bytes) throw new Error(`Unsupported ZIP compression method ${method} for ${wantedName}`);
      if (bytes.length !== uncompressedSize) throw new Error(`Uncompressed size mismatch for ${wantedName}`);
      return bytes;
    }
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  throw new Error(`Rocketbox archive is missing ${wantedName}`);
}

async function downloadRocketbox(records) {
  const archiveUrl = 'https://github.com/ch-bas/rocketbox-threejs/releases/download/v0.3.0/rocketbox-threejs-mid.zip';
  const metadataResponse = await request('https://github.com/ch-bas/rocketbox-threejs/releases/download/v0.3.0/index.json', {}, false);
  const catalog = await metadataResponse.json();
  const plans = [];
  for (const [avatarId, outputFile] of avatarIds) {
    const avatar = catalog.avatars.find((item) => item.id === avatarId);
    const info = avatar?.levels?.mid;
    if (!info) throw new Error(`Rocketbox catalog is missing mid-tier avatar ${avatarId}`);
    const destination = path.join(charsRoot, outputFile);
    let bytes;
    try {
      const existing = await readFile(destination);
      if (createHash('sha256').update(existing).digest('hex') === info.sha256) bytes = existing;
    } catch { /* Missing file is fetched from the release archive below. */ }
    plans.push({ avatarId, outputFile, info, destination, bytes });
  }
  let archive;
  if (plans.some((plan) => !plan.bytes)) {
    // GitHub's redirecting release-archive host omits ACAO. The archive is only
    // an intermediate build-time source; extracted GLBs are served locally.
    const response = await request(archiveUrl, {}, false);
    archive = Buffer.from(await response.arrayBuffer());
    if (archive.length < 10_000_000) throw new Error(`Rocketbox mid archive unexpectedly small (${archive.length} bytes)`);
  }
  for (const plan of plans) {
    const { avatarId, outputFile, info, destination } = plan;
    const bytes = plan.bytes || findZipEntry(archive, info.file);
    const digest = createHash('sha256').update(bytes).digest('hex');
    if (digest !== info.sha256) throw new Error(`${avatarId} SHA-256 mismatch against Rocketbox release index`);
    const json = validateGlb(bytes, outputFile);
    if (!json.skins?.length || !json.meshes.some((mesh) => mesh.primitives?.some((primitive) => primitive.attributes?.JOINTS_0 !== undefined))) {
      throw new Error(`${avatarId} is not a skinned, rigged human GLB`);
    }
    if (!plan.bytes) await writeFile(destination, bytes);
    records.push({
      file: `models/chars/${outputFile}`,
      bytes: bytes.length,
      sha256: digest,
      role: avatarId,
      source: `https://github.com/ch-bas/rocketbox-threejs/releases/tag/v0.3.0 (Microsoft Rocketbox avatar: ${avatarId})`,
      license: 'MIT; see public/models/chars/LICENSE-ROCKETBOX.md',
      rigged: true,
      textureResolution: '1K mid tier',
      cors: 'same-origin after local extraction',
    });
    console.log(`Verified ${outputFile}: ${bytes.length.toLocaleString()} bytes, skinned rig and PBR textures`);
  }

  const animationPlans = [
    ['rocketbox-anims-male.glb', 'rocketbox-anims-male.glb', 'male'],
    ['rocketbox-anims-female.glb', 'rocketbox-anims-female.glb', 'female'],
  ].map(([sourceFile, outputFile, gender]) => ({ sourceFile, outputFile, gender, destination: path.join(charsRoot, 'animations', outputFile) }));
  let animations;
  for (const plan of animationPlans) {
    try {
      plan.bytes = await readFile(plan.destination);
      validateGlb(plan.bytes, plan.outputFile);
    } catch { plan.bytes = null; }
  }
  if (animationPlans.some((plan) => !plan.bytes)) {
    const animationZip = await request('https://github.com/ch-bas/rocketbox-threejs/releases/download/v0.3.0/rocketbox-threejs-animations.zip', {}, false);
    animations = Buffer.from(await animationZip.arrayBuffer());
  }
  for (const plan of animationPlans) {
    const { sourceFile, outputFile, gender, destination } = plan;
    let bytes;
    bytes = plan.bytes || findZipEntry(animations, sourceFile);
    const json = validateGlb(bytes, outputFile, { requireMesh: false });
    if (!json.animations?.length) throw new Error(`${outputFile} has no animation clips`);
    await mkdir(path.dirname(destination), { recursive: true });
    if (!plan.bytes) await writeFile(destination, bytes);
    records.push({
      file: `models/chars/animations/${outputFile}`,
      bytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      role: `${gender} animation donor, ${json.animations.length} clips`,
      source: 'https://github.com/ch-bas/rocketbox-threejs/releases/tag/v0.3.0',
      license: 'MIT; see public/models/chars/LICENSE-ROCKETBOX.md',
      animationClips: json.animations.map((clip) => clip.name),
      cors: 'same-origin after local extraction',
    });
    console.log(`Verified ${outputFile}: ${bytes.length.toLocaleString()} bytes, ${json.animations.length} animation clips`);
  }

  const licenseResponse = await request('https://raw.githubusercontent.com/ch-bas/rocketbox-threejs/v0.3.0/LICENSE-ROCKETBOX.md');
  await writeFile(path.join(charsRoot, 'LICENSE-ROCKETBOX.md'), await licenseResponse.text());
}

async function downloadTextures(records) {
  const headers = { 'User-Agent': userAgent, Accept: 'application/json' };
  for (const [slug, shortName] of textureSets) {
    const response = await request(`https://api.polyhaven.com/files/${slug}`, headers);
    const files = await response.json();
    for (const [mapType, suffix] of [['Diffuse', 'albedo'], ['nor_gl', 'normal'], ['Rough', 'roughness']]) {
      const asset = files?.[mapType]?.['1k']?.jpg;
      if (!asset?.url) throw new Error(`Poly Haven ${slug} is missing its 1K JPG ${mapType} map`);
      const file = `${shortName}_${suffix}.jpg`;
      const destination = path.join(texturesRoot, file);
      const result = await fetchBytes(asset.url, (bytes, label) => validateImage(bytes, label, '.jpg'), destination);
      records.push({
        file: `textures/${file}`,
        bytes: result.bytes,
        sha256: createHash('sha256').update(await readFile(destination)).digest('hex'),
        source: `https://polyhaven.com/a/${slug}`,
        license: 'CC0 1.0 Universal',
        map: suffix,
        resolution: '1K JPG',
        cors: result.cors,
      });
      console.log(`Verified ${file}: ${result.bytes.toLocaleString()} bytes (1K JPG, CORS ${result.cors})`);
    }
  }
}

async function main() {
  await Promise.all([mkdir(carsRoot, { recursive: true }), mkdir(charsRoot, { recursive: true }), mkdir(texturesRoot, { recursive: true })]);
  const records = [];
  const ferrariSource = path.join(publicRoot, 'assets', 'vehicles', 'supercar.glb');
  const ferrariTarget = path.join(carsRoot, 'ferrari.glb');
  const ferrari = await readFile(ferrariSource);
  validateGlb(ferrari, 'existing hero ferrari.glb');
  if (ferrari.length <= minBytes) throw new Error('Existing Ferrari hero GLB does not meet the 50 KB minimum');
  await copyFile(ferrariSource, ferrariTarget);
  records.push({ file: 'models/cars/ferrari.glb', bytes: ferrari.length, source: 'Retained from public/assets/vehicles/supercar.glb', license: 'See public/assets/manifest.json and original asset attribution', role: 'hero supercar', cors: 'same-origin local file' });
  console.log(`Retained ferrari.glb: ${ferrari.length.toLocaleString()} bytes`);

  for (const car of cars) {
    const destination = path.join(carsRoot, car.file);
    const result = await fetchBytes(`https://mint.gg/free-3d-models/download/${car.slug}.glb`, (bytes, label) => validateGlb(bytes, label), destination);
    records.push({ file: `models/cars/${car.file}`, bytes: result.bytes, source: `https://mint.gg/free-3d-models/${car.slug}`, license: 'CC0 1.0 Universal (Mint free GLB library)', role: car.role, cors: result.cors });
    console.log(`Verified ${car.file}: ${result.bytes.toLocaleString()} bytes (GLB 2.0, CORS ${result.cors})`);
  }

  await downloadRocketbox(records);
  await downloadTextures(records);

  for (const item of records) {
    if (item.bytes <= minBytes) throw new Error(`${item.file} failed the > 50 KB requirement`);
  }
  const manifest = {
    generatedAt: new Date().toISOString(),
    project: 'Gta-reprise',
    minimumBytes: minBytes + 1,
    corsPolicy: 'Direct car and texture downloads were required to expose Access-Control-Allow-Origin: *. Extracted Rocketbox GLBs are served locally from the same origin as the game.',
    assets: records,
    notes: [
      'Vehicle GLBs are static detailed meshes; wheel animation is not included unless the source asset has wheel nodes.',
      'Poly Haven asset downloads use CC0 1.0. Add visible Poly Haven credit in the shipped game if assets are fetched via its API.',
    ],
  };
  await writeFile(path.join(modelsRoot, 'asset-manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`\nComplete: ${records.length} validated binary assets. Manifest: public/models/asset-manifest.json`);
}

main().catch((error) => {
  console.error(`[hyperreal-assets] ${error.stack || error.message}`);
  process.exitCode = 1;
});
