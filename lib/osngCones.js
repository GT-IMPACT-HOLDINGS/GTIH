/**
 * OSNG closure walks shared by build prepare and propose. Pure (no I/O), so both
 * lexiom13BuildPlugins.js and lexiom13OsnPropose.js can import it without a cycle.
 * Native descendants use derived children (osn/0.4); authored child_osn_ids ignored.
 */

import {
  buildChildrenIndex,
  childrenOf,
  parentsOf,
  standardsOf
} from './osngGraph.js';

export function collectDescendants(rootId, byId, seen, results, childrenIndex) {
  if (!rootId || seen.has(rootId)) {
    return;
  }
  const osn = byId.get(rootId);
  if (!osn) {
    return;
  }
  seen.add(rootId);
  results.push(osn);
  const index = childrenIndex || buildChildrenIndex(byId.values());
  for (const childId of childrenOf(rootId, index)) {
    collectDescendants(childId, byId, seen, results, index);
  }
}

export function collectNativeAncestors(osn, byId, seen, results) {
  for (const parentId of parentsOf(osn)) {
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
  return standardsOf(osn);
}

/**
 * Cited spec cone (v6 simulator rule): node + native descendants + native ancestors,
 * then the full cone of each standard ancestor it cites, recursively.
 * `expandedCones` stops reciprocal citations.
 */
export function includeCitedSpecCone(
  cited,
  byId,
  seen,
  results,
  expandedCones,
  childrenIndex
) {
  if (!cited || expandedCones.has(cited.id)) {
    return;
  }
  expandedCones.add(cited.id);
  const index = childrenIndex || buildChildrenIndex(byId.values());
  collectDescendants(cited.id, byId, seen, results, index);
  collectNativeAncestors(cited, byId, seen, results);
  for (const stdId of standardAncestorIds(cited)) {
    includeCitedSpecCone(
      byId.get(stdId),
      byId,
      seen,
      results,
      expandedCones,
      index
    );
  }
}

/** The union of the cones of `citedIds`, without the citing node itself. */
export function resolveCitedConeOsns(citedIds, byId) {
  const results = [];
  const seen = new Set();
  const expandedCones = new Set();
  const childrenIndex = buildChildrenIndex(byId.values());
  for (const citedId of Array.isArray(citedIds) ? citedIds : []) {
    includeCitedSpecCone(
      byId.get(citedId),
      byId,
      seen,
      results,
      expandedCones,
      childrenIndex
    );
  }
  return results;
}
