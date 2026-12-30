#!/usr/bin/env node
/**
 * Fetches GLB assets into public/assets. Uses only Node built-ins.
 * Optional: set SKETCHFAB_API_TOKEN in .env or the process environment.
 * See PLAN.md for provenance and license review requirements.
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const assetsRoot = path.join(projectRoot, 'public', 'assets');
const roles = [
  { key: 'protagonist_male', dir: 'characters', filename: 'protagonist_male.glb', queries: ['realistic rigged male human character', 'male human character rigged'], fallback: 'https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/models/gltf/Soldier.glb' },
  { key: 'protagonist_female', dir: 'characters', filename: 'protagonist_female.glb', queries: ['realistic rigged female human character', 'female human character rigged'], fallback: 'https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/models/gltf/Michelle.glb' },
  { key: 'npc_pedestrian', dir: 'characters', filename: 'npc_pedestrian.glb', queries: ['textured rigged human pedestrian character', 'animated human character rigged'], fallback: 'https://huggingface.co/three-ws/avatars/resolve/main/michelle.glb' },
  { key: 'supercar', dir: 'vehicles', filename: 'supercar.glb', queries: ['sports car detailed pbr', 'supercar 3d model'], fallback: 'https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/models/gltf/ferrari.glb' },
];
const rejectWords = /\b(low[ -]?poly|roblox|minecraft|anime|xbot|mannequin|robot)\b/i;
const headers = { 'User-Agent': 'Gta-reprise-asset-fetcher/1.0', Accept: 'application/json' };

function readDotEnv(text) {
  const values = {};
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][\w]*)\s*=\s*(.*?)\s*$/);
    if (!match || match[1] in process.env) continue;
    let value = match[2];
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    values[match[1]] = value;
  }
  return values;
}

async function getToken() {
  if (process.env.SKETCHFAB_API_TOKEN) return process.env.SKETCHFAB_API_TOKEN;
  try { return readDotEnv(await readFile(path.join(projectRoot, '.env'), 'utf8')).SKETCHFAB_API_TOKEN || ''; }
  catch (error) { if (error.code === 'ENOENT') return ''; throw error; }
}

async function fetchOk(url, options = {}) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  return response;
}

function isGlb(bytes) {
  return bytes.length >= 20 && bytes.toString('ascii', 0, 4) === 'glTF' && bytes.readUInt32LE(4) === 2 && bytes.readUInt32LE(8) <= bytes.length;
}

async function downloadBinary(url, destination, extraHeaders = {}) {
  const response = await fetchOk(url, { headers: { ...headers, ...extraHeaders, Accept: 'model/gltf-binary,application/octet-stream,*/*' } });
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!isGlb(bytes)) throw new Error(`Response was not a valid GLB (received ${bytes.length} bytes)`);
  const temporary = `${destination}.part`;
  await writeFile(temporary, bytes);
  await rename(temporary, destination);
  return bytes.length;
}

async function sketchfabCandidate(role, token) {
  for (const query of role.queries) {
    const searchUrl = new URL('https://api.sketchfab.com/v3/search');
    const params = { type: 'models', q: query, downloadable: 'true', sort_by: '-likeCount', count: '24' };
    if (role.dir === 'characters') params.animated = 'true';
    searchUrl.search = new URLSearchParams(params).toString();
    const search = await fetchOk(searchUrl, { headers: { ...headers, Authorization: `Token ${token}` } });
    const results = (await search.json()).results || [];
    const candidate = results.find((model) => {
      const title = `${model.name || ''} ${model.description || ''}`;
      if (rejectWords.test(title)) return false;
      if (role.dir === 'vehicles') return /car|vehicle|automobile|sports|supercar/i.test(model.name || '');
      return /character|human|person|pedestrian|soldier|female|male/i.test(model.name || '') && model.isDownloadable !== false;
    });
    if (!candidate?.uid) continue;
    const dl = await fetchOk(`https://api.sketchfab.com/v3/models/${encodeURIComponent(candidate.uid)}/download`, { headers: { ...headers, Authorization: `Token ${token}` } });
    const download = await dl.json();
    const fileUrl = download.glb?.url;
    if (!fileUrl) throw new Error(`Sketchfab returned no GLB URL for ${candidate.uid}`);
    return {
      url: fileUrl,
      source: `https://sketchfab.com/3d-models/${candidate.slug || candidate.uid}`,
      title: candidate.name,
      uid: candidate.uid,
      license: candidate.license?.label || candidate.license || download.license?.label || 'Review on Sketchfab',
      author: candidate.user?.displayName || candidate.user?.username || 'Unknown',
      attribution: `Model: ${candidate.name} by ${candidate.user?.displayName || candidate.user?.username || 'Unknown'}; license: ${candidate.license?.label || 'see Sketchfab model page'}`,
      mode: 'sketchfab',
    };
  }
  throw new Error(`No matching downloadable Sketchfab model found for ${role.key}`);
}

async function main() {
  const token = await getToken();
  if (!token) console.log('SKETCHFAB_API_TOKEN not found; using public sample GLBs where needed.');
  const manifest = { generatedAt: new Date().toISOString(), assets: {} };
  for (const role of roles) {
    const directory = path.join(assetsRoot, role.dir);
    await mkdir(directory, { recursive: true });
    const destination = path.join(directory, role.filename);
    let metadata;
    if (token) {
      try {
        metadata = await sketchfabCandidate(role, token);
        const bytes = await downloadBinary(metadata.url, destination);
        delete metadata.url;
        metadata.bytes = bytes;
        console.log(`Downloaded ${role.filename} from Sketchfab (${bytes} bytes).`);
      } catch (error) {
        console.warn(`Sketchfab ${role.key} failed: ${error.message}; trying public fallback.`);
        metadata = undefined;
      }
    }
    if (!metadata) {
      const bytes = await downloadBinary(role.fallback, destination);
      metadata = {
        mode: 'fallback',
        source: role.fallback,
        title: path.basename(new URL(role.fallback).pathname),
        license: role.key === 'npc_pedestrian' ? 'MIT (three-ws/avatars repository)' : 'See the source repository and model-specific license before redistribution.',
        attribution: role.key === 'npc_pedestrian' ? 'three-ws/avatars; MIT license' : 'Three.js example asset; verify model-specific attribution and license before redistribution.',
        bytes,
      };
      console.log(`Downloaded fallback ${role.filename} (${bytes} bytes).`);
    }
    manifest.assets[role.filename] = { role: role.key, path: `/${role.dir}/${role.filename}`, ...metadata };
  }
  await writeFile(path.join(assetsRoot, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  console.log(`Wrote ${path.relative(projectRoot, path.join(assetsRoot, 'manifest.json'))}.`);
}

main().catch((error) => {
  console.error(`Asset fetch failed: ${error.stack || error.message}`);
  process.exitCode = 1;
});
