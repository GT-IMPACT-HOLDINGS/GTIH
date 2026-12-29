export const COMPLETION_ID = "__completion__";
export const OWNERS = ["Oleg", "Stas", "Amir", "Aviel", "Shay"];
let graphSeq = 0;
let valueStreamSeq = 0;
export function createValueStream(title, name = "") {
    valueStreamSeq += 1;
    return {
        id: `vs-${valueStreamSeq}`,
        serial: valueStreamSeq,
        title: title ?? `Value Stream ${valueStreamSeq}`,
        name,
        graphIds: [],
        nextGraphSeq: 0,
    };
}
export function formatValuePropositionTitle(streamSerial, graphSerial) {
    const xxxx = String(streamSerial).padStart(4, "0");
    const yyy = String(graphSerial).padStart(3, "0");
    return `Value Proposition ${xxxx}:${yyy}`;
}
export function createSeedGraph(title, seed) {
    graphSeq += 1;
    const id = `graph-${graphSeq}`;
    const activities = new Map();
    const forwards = new Map();
    const hld = { id: `${id}-hld`, name: "HLD", parentId: null, owner: null };
    const dld = { id: `${id}-dld`, name: "DLD", parentId: null, owner: null };
    const impl = { id: `${id}-impl`, name: "Impl", parentId: null, owner: null };
    const ft = { id: `${id}-ft`, name: "FT", parentId: null, owner: null };
    for (const a of [hld, dld, impl, ft])
        activities.set(a.id, a);
    forwards.set(hld.id, dld.id);
    forwards.set(dld.id, impl.id);
    forwards.set(impl.id, ft.id);
    forwards.set(ft.id, COMPLETION_ID);
    return {
        id,
        title: title ?? `Pipeline ${graphSeq}`,
        activities,
        forwards,
        seed: seed ?? ((Math.random() * 0xffffffff) >>> 0),
        nextActivitySeq: 1,
    };
}
export function activityOrder(graph, activityId) {
    const a = graph.activities.get(activityId);
    if (!a)
        return 0;
    if (!a.parentId)
        return 1;
    return activityOrder(graph, a.parentId) + 1;
}
export function childrenOf(graph, parentId) {
    return [...graph.activities.values()].filter((a) => a.parentId === parentId);
}
export function isLeaf(graph, activityId) {
    return childrenOf(graph, activityId).length === 0 && graph.activities.has(activityId);
}
export function descendantsOf(graph, rootId) {
    const out = new Set();
    const stack = [rootId];
    while (stack.length) {
        const id = stack.pop();
        for (const c of childrenOf(graph, id)) {
            if (!out.has(c.id)) {
                out.add(c.id);
                stack.push(c.id);
            }
        }
    }
    return out;
}
/** Activities reachable by following forward links and descending into children. */
export function downstreamReachable(graph, fromIds) {
    const result = new Set();
    const queue = [...fromIds];
    while (queue.length) {
        const id = queue.shift();
        if (result.has(id) || id === COMPLETION_ID)
            continue;
        if (!graph.activities.has(id))
            continue;
        result.add(id);
        for (const c of childrenOf(graph, id))
            queue.push(c.id);
        const fwd = graph.forwards.get(id);
        if (fwd && fwd !== COMPLETION_ID)
            queue.push(fwd);
    }
    return result;
}
export function leafDescendantsOrSelf(graph, activityId) {
    if (!graph.activities.has(activityId))
        return [];
    if (isLeaf(graph, activityId))
        return [activityId];
    const leaves = [];
    for (const c of childrenOf(graph, activityId)) {
        leaves.push(...leafDescendantsOrSelf(graph, c.id));
    }
    return leaves;
}
/**
 * Entry leaves when work arrives at `activityId`:
 * - leaf → [activityId]
 * - sequence container → entry leaves of its first child only
 * - parallel container → entry leaves of all children
 */
export function entryLeaves(graph, activityId) {
    const act = graph.activities.get(activityId);
    if (!act)
        return [];
    const kids = childrenOf(graph, activityId);
    if (kids.length === 0)
        return [activityId];
    if (act.childKind === "sequence") {
        return entryLeaves(graph, kids[0].id);
    }
    const out = [];
    for (const c of kids) {
        out.push(...entryLeaves(graph, c.id));
    }
    return out;
}
/** First child name when expanding; uses prime marks: HLD → HLD', HLD' → HLD'', etc. */
export function defaultFirstSplitName(parentName) {
    return `${parentName}'`;
}
/**
 * Expand an editable leaf into two named children according to `mode`:
 * - "parallel": both children forward to leaf's former successor (join there)
 * - "pre":      child1 (pre-requisite) → child2 (preserved) → former successor
 * - "post":     child1 (preserved) → child2 (post-completion) → former successor
 */
export function expandLeaf(graph, leafId, mode, name1, name2) {
    if (!isLeaf(graph, leafId))
        return null;
    const leaf = graph.activities.get(leafId);
    const successor = graph.forwards.get(leafId);
    if (!leaf || !successor)
        return null;
    graph.forwards.delete(leafId);
    leaf.childKind = mode === "parallel" ? "parallel" : "sequence";
    const id1 = `${graph.id}-a${graph.nextActivitySeq++}`;
    const id2 = `${graph.id}-a${graph.nextActivitySeq++}`;
    // Preserve parent's owner on A' (child2 for "pre", child1 for "post" and "parallel"); new activity starts unassigned.
    const owner1 = mode === "pre" ? null : leaf.owner;
    const owner2 = mode === "pre" ? leaf.owner : null;
    graph.activities.set(id1, { id: id1, name: name1, parentId: leafId, owner: owner1 });
    graph.activities.set(id2, { id: id2, name: name2, parentId: leafId, owner: owner2 });
    if (mode === "parallel") {
        graph.forwards.set(id1, successor);
        graph.forwards.set(id2, successor);
    }
    else {
        // Sequential: id1 → id2 → successor
        graph.forwards.set(id1, id2);
        graph.forwards.set(id2, successor);
    }
    return [id1, id2];
}
/** Parallel split convenience wrapper (kept for compatibility). */
export function splitLeaf(graph, leafId, name1, name2) {
    return expandLeaf(graph, leafId, "parallel", name1, name2);
}
/** True when the activity name carries a trailing prime mark (A′, A″, …). */
export function isPrimedName(name) {
    return name.endsWith("'");
}
/**
 * Primed activities may not be removed while a sibling still exists;
 * non-primed subactivities (and lone primed leftovers) remain removable.
 */
export function canRemoveSubactivity(graph, activityId) {
    const activity = graph.activities.get(activityId);
    if (!activity?.parentId)
        return false;
    if (!isPrimedName(activity.name))
        return true;
    return childrenOf(graph, activity.parentId).length <= 1;
}
/**
 * Remove a subactivity and its descendants.
 * - Rewires any outside forward that pointed into the removed subtree to its exit successor.
 * - Restores parent forward route (and clears childKind) if the parent loses its last child.
 * - Refuses primed activities that still have siblings.
 */
export function removeSubactivity(graph, activityId) {
    const activity = graph.activities.get(activityId);
    if (!activity || !activity.parentId)
        return new Set();
    if (!canRemoveSubactivity(graph, activityId))
        return new Set();
    const parentId = activity.parentId;
    const removed = descendantsOf(graph, activityId);
    removed.add(activityId);
    // Find exit successor: a forward from a leaf in the removed subtree that points outside it
    let exitSuccessor;
    for (const leafId of leafDescendantsOrSelf(graph, activityId)) {
        const fwd = graph.forwards.get(leafId);
        if (fwd && !removed.has(fwd)) {
            exitSuccessor = fwd;
            break;
        }
    }
    for (const id of removed) {
        graph.activities.delete(id);
        graph.forwards.delete(id);
    }
    // Rewire any surviving forward that pointed into the removed subtree
    for (const [from, to] of [...graph.forwards.entries()]) {
        if (removed.has(to)) {
            if (exitSuccessor)
                graph.forwards.set(from, exitSuccessor);
            else
                graph.forwards.delete(from);
        }
    }
    const siblingsLeft = childrenOf(graph, parentId);
    if (siblingsLeft.length === 0) {
        const parent = graph.activities.get(parentId);
        if (parent)
            delete parent.childKind;
        if (exitSuccessor)
            graph.forwards.set(parentId, exitSuccessor);
    }
    return removed;
}
export function spineActivities(graph) {
    const roots = [...graph.activities.values()].filter((a) => !a.parentId);
    const start = roots.find((a) => a.name === "HLD") ?? roots[0];
    if (!start)
        return [];
    const byName = (n) => roots.find((a) => a.name === n);
    const preferred = [
        byName("HLD"),
        byName("DLD"),
        byName("Impl"),
        byName("FT"),
    ].filter(Boolean);
    if (preferred.length === 4)
        return preferred;
    const ordered = [];
    const visited = new Set();
    let cur = start.id;
    while (cur && !visited.has(cur)) {
        visited.add(cur);
        const act = graph.activities.get(cur);
        if (act && !act.parentId)
            ordered.push(act);
        if (isLeaf(graph, cur)) {
            cur = graph.forwards.get(cur);
            if (cur === COMPLETION_ID)
                break;
        }
        else {
            const leaves = leafDescendantsOrSelf(graph, cur);
            const next = leaves.length ? graph.forwards.get(leaves[0]) : undefined;
            cur = next === COMPLETION_ID ? undefined : next;
        }
    }
    return ordered;
}
export function cloneGraphStructure(graph) {
    return {
        id: graph.id,
        title: graph.title,
        activities: new Map([...graph.activities.entries()].map(([k, v]) => [k, { ...v }])),
        forwards: new Map(graph.forwards),
        seed: graph.seed,
        nextActivitySeq: graph.nextActivitySeq,
    };
}
