/**
 * Uni-sided native graph helpers (osn/0.4).
 * Stored edges: descendant → ancestor via parent_osn_ids only.
 * child_osn_ids in YAML is non-authoritative; runtimes derive children.
 */

export const OSN_SCHEMA_VERSION_CURRENT = 'osn/0.4';

export function stringIds(value) {
  return Array.isArray(value) ? value.map(String) : [];
}

export function parentsOf(node) {
  return stringIds(node && node.graph && node.graph.parent_osn_ids);
}

export function standardsOf(node) {
  return stringIds(node && node.graph && node.graph.standard_ancestor_osn_ids);
}

/** Strip authored parent→child lists (legacy 0.3 dual-write is ignored). */
export function normalizeGraphForRead(graph) {
  return {
    parent_osn_ids: stringIds(graph && graph.parent_osn_ids),
    child_osn_ids: [],
    standard_ancestor_osn_ids: stringIds(graph && graph.standard_ancestor_osn_ids)
  };
}

/** Graph shape for osn/0.4 writes (child_osn_ids always empty). */
export function graphForWrite0_4(graph) {
  return normalizeGraphForRead(graph);
}

/**
 * Reverse-index: parentId → child ids that list that parent.
 * Sibling order = stable string sort of child ids.
 */
export function buildChildrenIndex(nodes) {
  const index = new Map();
  for (const node of nodes || []) {
    const childId = String((node && node.id) || '').trim();
    if (!childId) continue;
    for (const parentId of parentsOf(node)) {
      const p = String(parentId || '').trim();
      if (!p) continue;
      const list = index.get(p);
      if (list) list.push(childId);
      else index.set(p, [childId]);
    }
  }
  for (const [pid, kids] of index) {
    kids.sort((a, b) => a.localeCompare(b));
    index.set(pid, kids);
  }
  return index;
}

export function childrenOf(parentId, childrenIndex) {
  return childrenIndex.get(String(parentId || '').trim()) || [];
}

export function normalizeOsnForRead(osn) {
  if (!osn || typeof osn !== 'object') return osn;
  osn.graph = normalizeGraphForRead(osn.graph || undefined);
  return osn;
}
