/**
 * Portable OSNG Store (read-only v1) over public/osng_samples.
 * HTTP surface: /tegria/v1/osng-store/* — independent of /lexiom13 so the
 * same contract can move to Tegria-Server later.
 */
import { promises as fsp } from 'fs';
import path from 'path';
import {
  getOsngSamplesDir,
  isValidSampleId,
  listOsngSamples,
  loadOsngSample,
  OSNG_SAMPLES_DIRNAME
} from './osngSamples.js';

const OSN_ID_RE = /^[a-z0-9][a-z0-9._-]*\.osn$/i;

function storeError(statusCode, message, debug) {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.debug = debug || null;
  return err;
}

/** Short board/sidebar label from title or output_spec heading. */
export function labelFromOsn(osn) {
  if (osn && typeof osn.title === 'string' && osn.title.trim()) {
    return osn.title.trim();
  }
  const spec = String((osn && osn.output_spec) || '');
  const lines = spec
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  for (const line of lines) {
    if (/^Deliver a System Under Development/i.test(line)) continue;
    if (line.length <= 60 && !line.endsWith(':') && !line.startsWith('-') && !line.startsWith('•')) {
      return line;
    }
  }
  return String((osn && osn.id) || 'Untitled OSN');
}

function parentsOf(osn) {
  const g = osn && osn.graph;
  return Array.isArray(g?.parent_osn_ids) ? g.parent_osn_ids.map(String) : [];
}

function childrenOf(osn) {
  const g = osn && osn.graph;
  return Array.isArray(g?.child_osn_ids) ? g.child_osn_ids.map(String) : [];
}

function standardsOf(osn) {
  const g = osn && osn.graph;
  return Array.isArray(g?.standard_ancestor_osn_ids)
    ? g.standard_ancestor_osn_ids.map(String)
    : [];
}

function isVolumeRoot(osn) {
  return parentsOf(osn).length === 0;
}

/** Native descendants of root (inclusive), BFS following child_osn_ids. */
export function collectVolumeMemberIds(rootId, byId) {
  const root = String(rootId || '');
  if (!byId.has(root)) return [];
  const out = [];
  const seen = new Set();
  const queue = [root];
  while (queue.length) {
    const id = queue.shift();
    if (seen.has(id)) continue;
    seen.add(id);
    const node = byId.get(id);
    if (!node) continue;
    out.push(id);
    for (const child of childrenOf(node)) {
      if (byId.has(child) && !seen.has(child)) queue.push(child);
    }
  }
  return out;
}

function leanNode(osn, packageId) {
  return {
    id: String(osn.id),
    title: labelFromOsn(osn),
    package_id: packageId,
    owner: typeof osn.owner === 'string' ? osn.owner : '',
    graph: {
      parent_osn_ids: parentsOf(osn),
      child_osn_ids: childrenOf(osn),
      standard_ancestor_osn_ids: standardsOf(osn)
    },
    output_spec: String(osn.output_spec || ''),
    success_evidences: Array.isArray(osn.success_evidences) ? osn.success_evidences : []
  };
}

async function loadAllPackages(staticRoot) {
  const manifests = await listOsngSamples(staticRoot);
  const packages = [];
  for (const manifest of manifests) {
    const sample = await loadOsngSample(staticRoot, manifest.id);
    packages.push(sample);
  }
  return packages;
}

export async function listStorePackages(staticRoot) {
  return listOsngSamples(staticRoot);
}

export async function getStorePackage(staticRoot, packageId) {
  const sample = await loadOsngSample(staticRoot, packageId);
  return {
    ...sample.manifest,
    osn_ids: [...sample.byId.keys()].sort()
  };
}

export async function listStorePackageOsns(staticRoot, packageId) {
  const sample = await loadOsngSample(staticRoot, packageId);
  return {
    osns: [...sample.byId.values()]
      .map((n) => ({ id: String(n.id), title: labelFromOsn(n) }))
      .sort((a, b) => a.id.localeCompare(b.id))
  };
}

export async function readStoreOsnYaml(staticRoot, packageId, osnId) {
  const id = String(osnId || '').trim();
  if (!isValidSampleId(packageId)) {
    throw storeError(400, `Invalid package_id: ${packageId}`, {
      phase: 'osng_store',
      reason: 'bad_package_id'
    });
  }
  if (!OSN_ID_RE.test(id)) {
    throw storeError(400, `Invalid osn_id: ${id}`, {
      phase: 'osng_store',
      reason: 'bad_osn_id'
    });
  }
  const sample = await loadOsngSample(staticRoot, packageId);
  if (!sample.byId.has(id)) {
    throw storeError(404, `OSN not found: ${id}`, {
      phase: 'osng_store',
      reason: 'osn_not_found',
      package_id: packageId
    });
  }
  // On disk: <uuid>.osn.yaml where id is <uuid>.osn
  const diskName = `${id}.yaml`;
  const dir = path.join(getOsngSamplesDir(staticRoot), packageId);
  const filePath = path.join(dir, diskName);
  try {
    return await fsp.readFile(filePath, 'utf8');
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      throw storeError(404, `OSN YAML missing on disk: ${id}`, {
        phase: 'osng_store',
        reason: 'yaml_missing',
        tried: diskName
      });
    }
    throw error;
  }
}

/**
 * Shared garden for Tegria Top-view board.
 * @returns {Promise<{ status: string, packages: object[], nodes: object[], volumes: object[], edges: object[] }>}
 */
export async function buildStoreGarden(staticRoot) {
  const loaded = await loadAllPackages(staticRoot);
  const packages = loaded.map((s) => s.manifest);
  const nodes = [];
  const volumes = [];
  const edges = [];
  const edgeSeen = new Set();

  function pushEdge(kind, from, to) {
    const key = `${kind}|${from}|${to}`;
    if (edgeSeen.has(key)) return;
    edgeSeen.add(key);
    edges.push({ kind, from, to });
  }

  for (const sample of loaded) {
    const packageId = sample.manifest.id;
    for (const osn of sample.byId.values()) {
      nodes.push(leanNode(osn, packageId));
      for (const child of childrenOf(osn)) {
        if (sample.byId.has(child)) pushEdge('native', String(osn.id), child);
      }
      for (const std of standardsOf(osn)) {
        // Inter-volume: cite may point at another package's root
        pushEdge('standard', String(osn.id), std);
      }
      if (isVolumeRoot(osn)) {
        const memberIds = collectVolumeMemberIds(osn.id, sample.byId);
        volumes.push({
          volume_root_id: String(osn.id),
          package_id: packageId,
          label: labelFromOsn(osn),
          osn_ids: memberIds
        });
      }
    }
  }

  volumes.sort((a, b) => {
    const pc = a.package_id.localeCompare(b.package_id);
    if (pc !== 0) return pc;
    return a.label.localeCompare(b.label);
  });
  nodes.sort((a, b) => a.id.localeCompare(b.id));

  return { status: 'ok', packages, nodes, volumes, edges };
}

/**
 * Lean envelope for one volume (root + native descendants).
 */
export async function getStoreVolume(staticRoot, volumeRootId) {
  const rootId = String(volumeRootId || '').trim();
  if (!OSN_ID_RE.test(rootId)) {
    throw storeError(400, `Invalid volume_root_id: ${rootId}`, {
      phase: 'osng_store',
      reason: 'bad_volume_root_id'
    });
  }
  for (const manifest of await listOsngSamples(staticRoot)) {
    const sample = await loadOsngSample(staticRoot, manifest.id);
    if (!sample.byId.has(rootId)) continue;
    const root = sample.byId.get(rootId);
    if (!isVolumeRoot(root)) {
      throw storeError(400, `Not a volume root: ${rootId}`, {
        phase: 'osng_store',
        reason: 'not_volume_root'
      });
    }
    const memberIds = collectVolumeMemberIds(rootId, sample.byId);
    const nodes = memberIds.map((id) => leanNode(sample.byId.get(id), manifest.id));
    return {
      status: 'ok',
      package_id: manifest.id,
      root_osn_id: rootId,
      nodes
    };
  }
  throw storeError(404, `Volume not found: ${rootId}`, {
    phase: 'osng_store',
    reason: 'volume_not_found'
  });
}

export { OSNG_SAMPLES_DIRNAME };
