/**
 * OSNG closure walks shared by build prepare and propose. Pure (no I/O), so both
 * lexiom13BuildPlugins.js and lexiom13OsnPropose.js can import it without a cycle.
 */

export function collectDescendants(rootId, byId, seen, results) {
  if (!rootId || seen.has(rootId)) {
    return;
  }
  const osn = byId.get(rootId);
  if (!osn) {
    return;
  }
  seen.add(rootId);
  results.push(osn);
  const childIds = Array.isArray(osn.graph && osn.graph.child_osn_ids)
    ? osn.graph.child_osn_ids
    : [];
  for (const childId of childIds) {
    collectDescendants(childId, byId, seen, results);
  }
}

export function collectNativeAncestors(osn, byId, seen, results) {
  const parentIds = Array.isArray(osn && osn.graph && osn.graph.parent_osn_ids)
    ? osn.graph.parent_osn_ids
    : [];
  for (const parentId of parentIds) {
    const parent = byId.get(parentId);
    if (!parent || seen.has(parent.id)) {
      continue;
    }
    seen.add(parent.id);
    results.push(parent);
    collectNativeAncestors(parent, byId, seen, results);
  }
}

export function standardAncestorIds(osn) {
  return Array.isArray(osn && osn.graph && osn.graph.standard_ancestor_osn_ids)
    ? osn.graph.standard_ancestor_osn_ids
    : [];
}

/**
 * Cited spec cone (v6 simulator rule): node + native descendants + native ancestors,
 * then the full cone of each standard ancestor it cites, recursively.
 * `expandedCones` stops reciprocal citations.
 */
export function includeCitedSpecCone(cited, byId, seen, results, expandedCones) {
  if (!cited || expandedCones.has(cited.id)) {
    return;
  }
  expandedCones.add(cited.id);
  collectDescendants(cited.id, byId, seen, results);
  collectNativeAncestors(cited, byId, seen, results);
  for (const stdId of standardAncestorIds(cited)) {
    includeCitedSpecCone(byId.get(stdId), byId, seen, results, expandedCones);
  }
}

/** The union of the cones of `citedIds`, without the citing node itself. */
export function resolveCitedConeOsns(citedIds, byId) {
  const results = [];
  const seen = new Set();
  const expandedCones = new Set();
  for (const citedId of Array.isArray(citedIds) ? citedIds : []) {
    includeCitedSpecCone(byId.get(citedId), byId, seen, results, expandedCones);
  }
  return results;
}
