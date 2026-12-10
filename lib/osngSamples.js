/**
 * Public sample OSNGs under public/osng_samples/<sample_id>/ — one folder per OSNG
 * (one .osn.yaml per node + manifest.json). A user's TRH root cites a sample's
 * root through graph.standard_ancestor_osn_ids.
 */
import { promises as fsp } from 'fs';
import path from 'path';
import yaml from 'js-yaml';

export const OSNG_SAMPLES_DIRNAME = 'osng_samples';
export const SAMPLE_MANIFEST = 'manifest.json';
const SAMPLE_ID_RE = /^[a-z0-9][a-z0-9-]*$/;

export function getOsngSamplesDir(staticRoot) {
  return path.join(staticRoot, OSNG_SAMPLES_DIRNAME);
}

export function isValidSampleId(sampleId) {
  return SAMPLE_ID_RE.test(String(sampleId || ''));
}

function sampleError(statusCode, message, debug) {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.debug = debug || null;
  return err;
}

async function readManifest(dir, sampleId) {
  const raw = await fsp.readFile(path.join(dir, SAMPLE_MANIFEST), 'utf8');
  const parsed = JSON.parse(raw);
  const rootId = String((parsed && parsed.root_osn_id) || '').trim();
  if (!rootId) return null;
  const mediumRaw = String((parsed && parsed.medium) || '')
    .trim()
    .toLowerCase();
  const medium = mediumRaw === 'software' || mediumRaw === 'document' ? mediumRaw : null;
  return {
    id: sampleId,
    title: String(parsed.title || sampleId),
    description: String(parsed.description || ''),
    glyph: parsed.glyph ? String(parsed.glyph) : null,
    root_osn_id: rootId,
    target_tool_profile: parsed.target_tool_profile ? String(parsed.target_tool_profile) : null,
    medium
  };
}

/** Map gallery `medium` to a Lexiom target_tool_profile. */
export function profileForSampleMedium(medium) {
  const m = String(medium || '')
    .trim()
    .toLowerCase();
  if (m === 'software') return 'software_coding_agent';
  if (m === 'document') return 'document_agent';
  return null;
}

/** Manifests of every valid sample folder (sorted by id). */
export async function listOsngSamples(staticRoot) {
  const base = getOsngSamplesDir(staticRoot);
  let entries;
  try {
    entries = await fsp.readdir(base, { withFileTypes: true });
  } catch (error) {
    if (error && error.code === 'ENOENT') return [];
    throw error;
  }
  const out = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || !isValidSampleId(entry.name)) continue;
    try {
      const manifest = await readManifest(path.join(base, entry.name), entry.name);
      if (manifest) out.push(manifest);
    } catch {
      /* folder without a readable manifest is not a sample */
    }
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

/** @returns {Promise<{ manifest: object, byId: Map<string, object> }>} */
export async function loadOsngSample(staticRoot, sampleId) {
  const id = String(sampleId || '').trim();
  if (!isValidSampleId(id)) {
    throw sampleError(400, `Invalid sample_id: ${id}`, { phase: 'osng_sample', reason: 'bad_sample_id' });
  }
  const dir = path.join(getOsngSamplesDir(staticRoot), id);
  let manifest;
  try {
    manifest = await readManifest(dir, id);
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      throw sampleError(404, `OSNG sample not found: ${id}`, { phase: 'osng_sample', reason: 'not_found' });
    }
    throw error;
  }
  if (!manifest) {
    throw sampleError(500, `OSNG sample manifest invalid: ${id}`, { phase: 'osng_sample', reason: 'bad_manifest' });
  }
  const byId = new Map();
  for (const name of await fsp.readdir(dir)) {
    if (!name.endsWith('.osn.yaml')) continue;
    const parsed = yaml.load(await fsp.readFile(path.join(dir, name), 'utf8'));
    if (parsed && typeof parsed === 'object' && parsed.id) byId.set(String(parsed.id), parsed);
  }
  if (!byId.has(manifest.root_osn_id)) {
    throw sampleError(500, `OSNG sample root missing: ${id}`, { phase: 'osng_sample', reason: 'root_missing' });
  }
  return { manifest, byId };
}

/** The sample that contains `osnId`, or null. */
export async function findSampleByOsnId(staticRoot, osnId) {
  const target = String(osnId || '').trim();
  if (!target) return null;
  for (const manifest of await listOsngSamples(staticRoot)) {
    const sample = await loadOsngSample(staticRoot, manifest.id);
    if (sample.byId.has(target)) return sample;
  }
  return null;
}
