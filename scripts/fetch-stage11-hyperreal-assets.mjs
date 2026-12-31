#!/usr/bin/env node
/**
 * Fetch and verify CC0 Stage 11 world models and 2K PBR maps.
 * Run with: node scripts/fetch-stage11-hyperreal-assets.mjs
 * Uses Node.js built-ins only. Existing files are refreshed from pinned sources.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const modelRoot = path.join(pub, 'models');
const worldRoot = path.join(modelRoot, 'world');
const textureRoot = path.join(pub, 'textures', 'stage11');
const manifestPath = path.join(modelRoot, 'asset-manifest.json');
const minBytes = 50 * 1024;
const userAgent = 'Gta-reprise-stage11-asset-fetcher/1.0';

const models = [
  ['luxury-yacht.glb', 'sailing-yacht', 'Luxury sailing yacht / multi-deck marine vessel'],
  ['speedboat.glb', 'speedboat', 'Detailed speedboat'],
  ['mangrove-tree.glb', 'mangrove-tree', 'Mature coastal mangrove; banyan-like aerial roots'],
  ['plane-tree.glb', 'plane-tree', 'Mature broad-crown street tree'],
  ['bald-cypress.glb', 'bald-cypress', 'Mature Florida wetland cypress'],
  ['apple-tree.glb', 'apple-tree', 'Detailed mature broadleaf tree'],
  ['male-fern.glb', 'male-fern', 'Lush fern cluster'],
  ['tree-fern.glb', 'tree-fern', 'Detailed tree fern'],
  ['lady-fern.glb', 'lady-fern', 'Lush lady fern cluster'],
  ['dumpster.glb', 'dumpster', 'Street dumpster prop'],
  ['fire-hydrant.glb', 'fire-hydrant', 'Street fire hydrant prop'],
  ['park-bench.glb', 'park-bench', 'Street and boardwalk bench prop'],
  ['barricade-fence.glb', 'corrugated-sheet-barricade-fence', 'Construction barricade fence prop'],
  ['rooftop-condenser-pair.glb', 'rooftop-condenser-pair', 'Rooftop HVAC condenser units'],
  ['rooftop-air-handler.glb', 'rooftop-air-handler', 'Rooftop HVAC air handler'],
  ['tower-crane.glb', 'tower-crane', 'Construction crane prop'],
].map(([file, slug, role]) => ({
  file,
  slug,
  role,
  url: `https://tevy.dev/models/${slug}/v1/lod0.glb`,
  source: `https://tevy.dev/models/${slug}`,
}));

const texturePacks = [
  { slug: 'concrete_wall_007', name: 'coastal_seawall_concrete', role: 'weathered coastal seawall concrete' },
  { slug: 'asphalt_03', name: 'tire_worn_asphalt', role: 'aged asphalt with tire wear' },
  { slug: 'metal_plate', name: 'glass_steel_facade', role: 'architectural glass and steel facade surface' },
  { slug: 'leafy_grass', name: 'lush_meadow_grass', role: 'lush meadow grass' },
];

const requiredCharacters = [
  ['police_officer_male.glb', 'VCPD male officer'],
  ['police_officer_female.glb', 'VCPD female officer'],
  ['construction_worker_male.glb', 'construction worker'],
  ['formal_female_guest.glb', 'formal female guest'],
  ['streetwear_companion_male.glb', 'male streetwear companion'],
  ['streetwear_companion_female.glb', 'female streetwear companion'],
];

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

async function fetchChecked(url, { cors = true, accept = '*/*' } = {}) {
  const response = await fetch(url, {
    headers: { 'User-Agent': userAgent, Accept: accept },
    redirect: 'follow',
    signal: AbortSignal.timeout(180_000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status} fetching ${url}`);
  const allowOrigin = response.headers.get('access-control-allow-origin');
  if (cors && allowOrigin !== '*') throw new Error(`CORS check failed for ${response.url}: ACAO=${allowOrigin || '(missing)'}`);
  return response;
}

function inspectGlb(bytes, label) {
  if (bytes.length <= minBytes) throw new Error(`${label}: ${bytes.length} bytes; must be > ${minBytes}`);
  if (bytes.toString('ascii', 0, 4) !== 'glTF' || bytes.readUInt32LE(4) !== 2 || bytes.readUInt32LE(8) !== bytes.length) {
    throw new Error(`${label}: invalid or incomplete glTF 2.0 binary header`);
  }
  let cursor = 12;
  let document;
  while (cursor + 8 <= bytes.length) {
    const chunkLen = bytes.readUInt32LE(cursor);
    const chunkType = bytes.readUInt32LE(cursor + 4);
    const start = cursor + 8;
    if (start + chunkLen > bytes.length) throw new Error(`${label}: invalid GLB chunk length`);
    if (chunkType === 0x4e4f534a) document = JSON.parse(bytes.toString('utf8', start, start + chunkLen).replace(/\0+$/g, '').trim());
    cursor = start + chunkLen;
  }
  if (cursor !== bytes.length || !document?.asset?.version?.startsWith('2.') || !document.nodes?.length || !document.meshes?.length) {
    throw new Error(`${label}: missing valid glTF 2 nodes/meshes`);
  }
  return document;
}

function jpegDimensions(bytes, label) {
  if (bytes.length <= minBytes || bytes[0] !== 0xff || bytes[1] !== 0xd8 || !bytes.subarray(-2).equals(Buffer.from([0xff, 0xd9]))) {
    throw new Error(`${label}: invalid/truncated JPEG or <= 50 KB`);
  }
  let p = 2;
  while (p + 4 < bytes.length) {
    if (bytes[p] !== 0xff) { p++; continue; }
    while (bytes[p] === 0xff) p++;
    const marker = bytes[p++];
    if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    const length = bytes.readUInt16BE(p);
    if (length < 2 || p + length > bytes.length) throw new Error(`${label}: malformed JPEG segment`);
    if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
      return { width: bytes.readUInt16BE(p + 5), height: bytes.readUInt16BE(p + 3) };
    }
    p += length;
  }
  throw new Error(`${label}: no JPEG dimensions found`);
}

async function atomicWrite(file, bytes) {
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.part`;
  await writeFile(tmp, bytes);
  await rename(tmp, file);
}

function upsert(records, entry) {
  const idx = records.findIndex((record) => record.file === entry.file);
  if (idx < 0) records.push(entry);
  else records[idx] = { ...records[idx], ...entry };
}

async function downloadModels(records) {
  const report = [];
  for (const model of models) {
    const response = await fetchChecked(model.url);
    const bytes = Buffer.from(await response.arrayBuffer());
    const gltf = inspectGlb(bytes, model.file);
    const destination = path.join(worldRoot, model.file);
    await atomicWrite(destination, bytes);
    const entry = {
      file: `models/world/${model.file}`,
      bytes: bytes.length,
      sha256: sha256(bytes),
      source: model.source,
      license: 'CC0 1.0 Universal',
      role: model.role,
      meshCount: gltf.meshes.length,
      nodeCount: gltf.nodes.length,
      cors: response.headers.get('access-control-allow-origin'),
    };
    upsert(records, entry);
    report.push(entry);
    console.log(`Verified ${entry.file}: ${bytes.length.toLocaleString()} bytes, ${entry.meshCount} meshes, CORS *`);
  }
  return report;
}

async function downloadTextures(records) {
  const report = [];
  for (const pack of texturePacks) {
    const response = await fetchChecked(`https://api.polyhaven.com/files/${pack.slug}`, { cors: false, accept: 'application/json' });
    const files = await response.json();
    for (const [key, map] of [['Diffuse', 'albedo'], ['nor_gl', 'nor_gl'], ['Rough', 'roughness']]) {
      const url = files?.[key]?.['2k']?.jpg?.url;
      if (!url) throw new Error(`Poly Haven ${pack.slug} has no 2K JPG ${key} map`);
      const imageResponse = await fetchChecked(url);
      const bytes = Buffer.from(await imageResponse.arrayBuffer());
      const filename = `${pack.name}_${map}_2k.jpg`;
      const dims = jpegDimensions(bytes, filename);
      if (dims.width !== 2048 || dims.height !== 2048) throw new Error(`${filename}: expected 2048x2048, got ${dims.width}x${dims.height}`);
      await atomicWrite(path.join(textureRoot, filename), bytes);
      const entry = {
        file: `textures/stage11/${filename}`,
        bytes: bytes.length,
        sha256: sha256(bytes),
        source: `https://polyhaven.com/a/${pack.slug}`,
        license: 'CC0 1.0 Universal',
        role: pack.role,
        map,
        resolution: '2048x2048 JPG',
        cors: imageResponse.headers.get('access-control-allow-origin'),
      };
      upsert(records, entry);
      report.push(entry);
      console.log(`Verified ${entry.file}: 2048x2048, ${bytes.length.toLocaleString()} bytes, CORS *`);
    }
  }
  return report;
}

async function verifyCharacters(records) {
  const report = [];
  for (const [filename, role] of requiredCharacters) {
    const rel = `models/chars/${filename}`;
    const file = path.join(modelRoot, 'chars', filename);
    const bytes = await readFile(file);
    const gltf = inspectGlb(bytes, filename);
    if (!gltf.skins?.length || !gltf.meshes.some((mesh) => mesh.primitives?.some((primitive) => primitive.attributes?.JOINTS_0 !== undefined))) {
      throw new Error(`${filename}: valid GLB but no skeletal skin found`);
    }
    const old = records.find((record) => record.file === rel) || {};
    const entry = {
      ...old,
      file: rel,
      bytes: bytes.length,
      sha256: sha256(bytes),
      role: old.role || role,
      rigged: true,
      verification: 'glTF 2.0, >50 KB, skin and JOINTS_0 verified locally',
      cors: 'same-origin local file',
    };
    upsert(records, entry);
    report.push(entry);
    console.log(`Verified ${rel}: ${bytes.toLocaleString()} bytes, skeletal rig`);
  }
  return report;
}

async function folderBytes(directory) {
  let total = 0;
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) total += await folderBytes(full);
    else total += (await stat(full)).size;
  }
  return total;
}

async function main() {
  await mkdir(worldRoot, { recursive: true });
  await mkdir(textureRoot, { recursive: true });
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  if (!Array.isArray(manifest.assets)) throw new Error('asset-manifest.json must contain an assets array');
  const existing = new Map(manifest.assets.map((asset) => [asset.file, asset]));
  const records = [...existing.values()];
  const world = await downloadModels(records);
  const textures = await downloadTextures(records);
  const characters = await verifyCharacters(records);
  manifest.generatedAt = new Date().toISOString();
  manifest.minimumBytes = minBytes + 1;
  manifest.stage11 = {
    generatedAt: manifest.generatedAt,
    sources: ['https://tevy.dev/models (CC0 1.0)', 'https://polyhaven.com (CC0 1.0)'],
    note: 'Every Stage 11 GLB passed glTF 2 header, JSON, node, mesh, and >50 KB checks. Every Stage 11 texture passed JPEG integrity, >50 KB, and 2048x2048 checks. Direct asset downloads required ACAO:*.',
  };
  manifest.assets = records.sort((a, b) => a.file.localeCompare(b.file));
  const serialized = `${JSON.stringify(manifest, null, 2)}\n`;
  JSON.parse(serialized);
  await writeFile(manifestPath, serialized);
  const publicBytes = await folderBytes(pub);
  console.log('\nStage 11 verified asset report');
  for (const asset of [...world, ...textures, ...characters]) {
    console.log(`${asset.file}\t${asset.bytes.toLocaleString()} bytes`);
  }
  console.log(`\nTotal public/ size: ${publicBytes.toLocaleString()} bytes (${(publicBytes / 1024 / 1024).toFixed(2)} MiB)`);
  console.log(`Manifest entries: ${manifest.assets.length}; JSON parse: OK`);
}

main().catch((error) => {
  console.error(`Stage 11 asset fetch failed: ${error.stack || error}`);
  process.exitCode = 1;
});
