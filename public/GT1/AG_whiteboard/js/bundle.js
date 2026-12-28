"use strict";
(() => {
  // public/GT1/AG_whiteboard/src/model.ts
  var COMPLETION_ID = "__completion__";
  var OWNERS = ["Oleg", "Stas", "Amir", "Aviel", "Shay"];
  var graphSeq = 0;
  var valueStreamSeq = 0;
  function createValueStream(title, name = "") {
    valueStreamSeq += 1;
    return {
      id: `vs-${valueStreamSeq}`,
      serial: valueStreamSeq,
      title: title != null ? title : `Value Stream ${valueStreamSeq}`,
      name,
      graphIds: [],
      nextGraphSeq: 0
    };
  }
  function formatValuePropositionTitle(streamSerial, graphSerial) {
    const xxxx = String(streamSerial).padStart(4, "0");
    const yyy = String(graphSerial).padStart(3, "0");
    return `Value Proposition ${xxxx}:${yyy}`;
  }
  function createSeedGraph(title, seed) {
    graphSeq += 1;
    const id = `graph-${graphSeq}`;
    const activities = /* @__PURE__ */ new Map();
    const forwards = /* @__PURE__ */ new Map();
    const hld = { id: `${id}-hld`, name: "HLD", parentId: null, owner: null };
    const dld = { id: `${id}-dld`, name: "DLD", parentId: null, owner: null };
    const impl = { id: `${id}-impl`, name: "Impl", parentId: null, owner: null };
    const ft = { id: `${id}-ft`, name: "FT", parentId: null, owner: null };
    for (const a of [hld, dld, impl, ft]) activities.set(a.id, a);
    forwards.set(hld.id, dld.id);
    forwards.set(dld.id, impl.id);
    forwards.set(impl.id, ft.id);
    forwards.set(ft.id, COMPLETION_ID);
    return {
      id,
      title: title != null ? title : `Pipeline ${graphSeq}`,
      activities,
      forwards,
      seed: seed != null ? seed : Math.random() * 4294967295 >>> 0,
      nextActivitySeq: 1
    };
  }
  function activityOrder(graph, activityId) {
    const a = graph.activities.get(activityId);
    if (!a) return 0;
    if (!a.parentId) return 1;
    return activityOrder(graph, a.parentId) + 1;
  }
  function childrenOf(graph, parentId) {
    return [...graph.activities.values()].filter((a) => a.parentId === parentId);
  }
  function isLeaf(graph, activityId) {
    return childrenOf(graph, activityId).length === 0 && graph.activities.has(activityId);
  }
  function descendantsOf(graph, rootId) {
    const out = /* @__PURE__ */ new Set();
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
  function downstreamReachable(graph, fromIds) {
    const result = /* @__PURE__ */ new Set();
    const queue = [...fromIds];
    while (queue.length) {
      const id = queue.shift();
      if (result.has(id) || id === COMPLETION_ID) continue;
      if (!graph.activities.has(id)) continue;
      result.add(id);
      for (const c of childrenOf(graph, id)) queue.push(c.id);
      const fwd = graph.forwards.get(id);
      if (fwd && fwd !== COMPLETION_ID) queue.push(fwd);
    }
    return result;
  }
  function leafDescendantsOrSelf(graph, activityId) {
    if (!graph.activities.has(activityId)) return [];
    if (isLeaf(graph, activityId)) return [activityId];
    const leaves = [];
    for (const c of childrenOf(graph, activityId)) {
      leaves.push(...leafDescendantsOrSelf(graph, c.id));
    }
    return leaves;
  }
  function entryLeaves(graph, activityId) {
    const act = graph.activities.get(activityId);
    if (!act) return [];
    const kids = childrenOf(graph, activityId);
    if (kids.length === 0) return [activityId];
    if (act.childKind === "sequence") {
      return entryLeaves(graph, kids[0].id);
    }
    const out = [];
    for (const c of kids) {
      out.push(...entryLeaves(graph, c.id));
    }
    return out;
  }
  function defaultFirstSplitName(parentName) {
    return `${parentName}'`;
  }
  function expandLeaf(graph, leafId, mode, name1, name2) {
    if (!isLeaf(graph, leafId)) return null;
    const leaf = graph.activities.get(leafId);
    const successor = graph.forwards.get(leafId);
    if (!leaf || !successor) return null;
    graph.forwards.delete(leafId);
    leaf.childKind = mode === "parallel" ? "parallel" : "sequence";
    const id1 = `${graph.id}-a${graph.nextActivitySeq++}`;
    const id2 = `${graph.id}-a${graph.nextActivitySeq++}`;
    const owner1 = mode === "pre" ? null : leaf.owner;
    const owner2 = mode === "pre" ? leaf.owner : null;
    graph.activities.set(id1, { id: id1, name: name1, parentId: leafId, owner: owner1 });
    graph.activities.set(id2, { id: id2, name: name2, parentId: leafId, owner: owner2 });
    if (mode === "parallel") {
      graph.forwards.set(id1, successor);
      graph.forwards.set(id2, successor);
    } else {
      graph.forwards.set(id1, id2);
      graph.forwards.set(id2, successor);
    }
    return [id1, id2];
  }
  function splitLeaf(graph, leafId, name1, name2) {
    return expandLeaf(graph, leafId, "parallel", name1, name2);
  }
  function isPrimedName(name) {
    return name.endsWith("'");
  }
  function canRemoveSubactivity(graph, activityId) {
    const activity = graph.activities.get(activityId);
    if (!(activity == null ? void 0 : activity.parentId)) return false;
    if (!isPrimedName(activity.name)) return true;
    return childrenOf(graph, activity.parentId).length <= 1;
  }
  function removeSubactivity(graph, activityId) {
    const activity = graph.activities.get(activityId);
    if (!activity || !activity.parentId) return /* @__PURE__ */ new Set();
    if (!canRemoveSubactivity(graph, activityId)) return /* @__PURE__ */ new Set();
    const parentId = activity.parentId;
    const removed = descendantsOf(graph, activityId);
    removed.add(activityId);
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
    for (const [from, to] of [...graph.forwards.entries()]) {
      if (removed.has(to)) {
        if (exitSuccessor) graph.forwards.set(from, exitSuccessor);
        else graph.forwards.delete(from);
      }
    }
    const siblingsLeft = childrenOf(graph, parentId);
    if (siblingsLeft.length === 0) {
      const parent = graph.activities.get(parentId);
      if (parent) delete parent.childKind;
      if (exitSuccessor) graph.forwards.set(parentId, exitSuccessor);
    }
    return removed;
  }
  function spineActivities(graph) {
    var _a;
    const roots = [...graph.activities.values()].filter((a) => !a.parentId);
    const start = (_a = roots.find((a) => a.name === "HLD")) != null ? _a : roots[0];
    if (!start) return [];
    const byName = (n) => roots.find((a) => a.name === n);
    const preferred = [
      byName("HLD"),
      byName("DLD"),
      byName("Impl"),
      byName("FT")
    ].filter(Boolean);
    if (preferred.length === 4) return preferred;
    const ordered = [];
    const visited = /* @__PURE__ */ new Set();
    let cur = start.id;
    while (cur && !visited.has(cur)) {
      visited.add(cur);
      const act = graph.activities.get(cur);
      if (act && !act.parentId) ordered.push(act);
      if (isLeaf(graph, cur)) {
        cur = graph.forwards.get(cur);
        if (cur === COMPLETION_ID) break;
      } else {
        const leaves = leafDescendantsOrSelf(graph, cur);
        const next = leaves.length ? graph.forwards.get(leaves[0]) : void 0;
        cur = next === COMPLETION_ID ? void 0 : next;
      }
    }
    return ordered;
  }

  // public/GT1/AG_whiteboard/src/rng.ts
  function createRng(seed) {
    let t = seed >>> 0;
    return () => {
      t += 1831565813;
      let r = Math.imul(t ^ t >>> 15, 1 | t);
      r ^= r + Math.imul(r ^ r >>> 7, 61 | r);
      return ((r ^ r >>> 14) >>> 0) / 4294967296;
    };
  }
  var DEFAULT_VELOCITY_MIN_SEC = 5;
  var DEFAULT_VELOCITY_MAX_SEC = 8;
  function sampleTraversalSeconds(rng, minSec = DEFAULT_VELOCITY_MIN_SEC, maxSec = DEFAULT_VELOCITY_MAX_SEC) {
    const lo = Math.min(minSec, maxSec);
    const hi = Math.max(minSec, maxSec);
    return lo + rng() * (hi - lo);
  }

  // public/GT1/AG_whiteboard/src/simulation.ts
  var ANCESTOR_SHINE_MS = 2e3;
  var GraphSimulation = class {
    constructor(graph) {
      this.phase = "idle";
      this.simTime = 0;
      this.lastWall = 0;
      this.taskId = null;
      this.taskCounter = 0;
      this.markerSeq = 0;
      this.traversals = [];
      this.waiting = [];
      this.at = [];
      this.doneIds = /* @__PURE__ */ new Set();
      this.ancestorShineStart = /* @__PURE__ */ new Map();
      this.completions = 0;
      this.discards = 0;
      this.lastOutcome = "none";
      /** Panel should collapse when this flips true after complete. */
      this.collapseRequested = false;
      this.durationMinSec = DEFAULT_VELOCITY_MIN_SEC;
      this.durationMaxSec = DEFAULT_VELOCITY_MAX_SEC;
      this.graph = graph;
      this.rng = createRng(graph.seed);
    }
    setSeed(seed) {
      if (this.phase !== "idle") return;
      this.graph.seed = seed >>> 0;
      this.rng = createRng(this.graph.seed);
    }
    /** Work-step duration range in seconds (left→right fill). */
    setVelocityRange(minSec, maxSec) {
      const lo = Math.max(0.1, Math.min(minSec, maxSec));
      const hi = Math.max(lo, Math.max(minSec, maxSec));
      this.durationMinSec = lo;
      this.durationMaxSec = hi;
    }
    sampleDuration() {
      return sampleTraversalSeconds(this.rng, this.durationMinSec, this.durationMaxSec);
    }
    nextMarkerId() {
      return `m${++this.markerSeq}`;
    }
    resetRng() {
      this.rng = createRng(this.graph.seed);
    }
    snapshot() {
      const active = this.computeActiveSources();
      this.pruneExpiredShine();
      return {
        phase: this.phase,
        simTime: this.simTime,
        taskId: this.taskId,
        traversals: this.traversals.map((t) => ({ ...t })),
        waiting: this.waiting.map((w) => ({ ...w })),
        at: this.at.map((a) => ({ ...a })),
        activeSourceIds: active,
        starvedIds: this.computeStarvedIds(),
        doneIds: new Set(this.doneIds),
        ancestorShineStart: new Map(this.ancestorShineStart),
        editableIds: this.computeEditable(active),
        completions: this.completions,
        discards: this.discards,
        lastOutcome: this.lastOutcome
      };
    }
    hasActiveShine() {
      this.pruneExpiredShine();
      return this.ancestorShineStart.size > 0;
    }
    pruneExpiredShine() {
      const now = performance.now();
      for (const [id, start] of this.ancestorShineStart) {
        if (now - start >= ANCESTOR_SHINE_MS) {
          this.ancestorShineStart.delete(id);
        }
      }
    }
    markDone(activityId) {
      if (!this.graph.activities.has(activityId)) return;
      this.doneIds.add(activityId);
      const act = this.graph.activities.get(activityId);
      if (act == null ? void 0 : act.parentId) {
        this.propagateAncestorsDone(act.parentId);
      }
    }
    propagateAncestorsDone(startParentId) {
      let curId = startParentId;
      const now = performance.now();
      while (curId) {
        const act = this.graph.activities.get(curId);
        if (!act) break;
        const leaves = leafDescendantsOrSelf(this.graph, curId);
        if (leaves.length > 0 && leaves.every((id) => this.doneIds.has(id))) {
          if (!this.doneIds.has(curId)) {
            this.doneIds.add(curId);
            this.ancestorShineStart.set(curId, now);
          }
          curId = act.parentId;
        } else {
          break;
        }
      }
    }
    computeActiveSources() {
      const s = /* @__PURE__ */ new Set();
      for (const t of this.traversals) s.add(t.fromId);
      return s;
    }
    /** Ready leaf tokens that cannot start work until an owner is assigned. */
    computeStarvedIds() {
      const s = /* @__PURE__ */ new Set();
      for (const a of this.at) {
        if (!isLeaf(this.graph, a.activityId)) continue;
        const act = this.graph.activities.get(a.activityId);
        if (act && !act.owner) s.add(a.activityId);
      }
      return s;
    }
    computeEditable(active = this.computeActiveSources()) {
      if (this.phase === "completed" || this.phase === "discarded") {
        return /* @__PURE__ */ new Set();
      }
      if (this.phase === "idle") {
        return new Set(this.graph.activities.keys());
      }
      const down = downstreamReachable(this.graph, active);
      for (const id of active) down.add(id);
      for (const a of this.at) down.add(a.activityId);
      for (const w of this.waiting) down.add(w.activityId);
      return down;
    }
    isEditable(activityId) {
      return this.computeEditable().has(activityId);
    }
    /** Whether a leaf can be expanded in the given mode right now. */
    canExpand(activityId, mode) {
      if (!this.isEditable(activityId)) return false;
      if (!isLeaf(this.graph, activityId)) return false;
      if (mode === "pre" && this.computeActiveSources().has(activityId)) return false;
      return true;
    }
    isFrozen() {
      return this.phase === "completed" || this.phase === "discarded";
    }
    /** Assign or clear an activity's owner (allowed while graph is not frozen). */
    trySetOwner(activityId, owner) {
      if (this.isFrozen()) return false;
      const act = this.graph.activities.get(activityId);
      if (!act) return false;
      act.owner = owner;
      if (!owner) {
        this.stallUnownedWork(activityId);
      } else if (this.phase === "running" || this.phase === "paused") {
        this.flushDepartures();
      }
      return true;
    }
    /** Abort in-progress work on a leaf that lost its owner; token sits ready again. */
    stallUnownedWork(activityId) {
      const stalled = this.traversals.filter((t) => t.fromId === activityId);
      if (stalled.length === 0) return;
      this.traversals = this.traversals.filter((t) => t.fromId !== activityId);
      for (const t of stalled) {
        this.at.push({
          id: t.id,
          taskId: t.taskId,
          activityId: t.fromId
        });
      }
    }
    run() {
      if (this.phase === "running") return;
      if (this.phase === "paused") {
        this.resume();
        return;
      }
      if (this.phase === "completed" || this.phase === "discarded") return;
      this.resetRng();
      this.simTime = 0;
      this.lastWall = performance.now();
      this.traversals = [];
      this.waiting = [];
      this.at = [];
      this.doneIds.clear();
      this.ancestorShineStart.clear();
      this.lastOutcome = "none";
      this.collapseRequested = false;
      this.taskCounter += 1;
      this.taskId = `T${this.taskCounter}`;
      this.phase = "running";
      const hld = [...this.graph.activities.values()].find(
        (a) => a.name === "HLD" && !a.parentId
      );
      if (!hld) return;
      this.at.push({
        id: this.nextMarkerId(),
        taskId: this.taskId,
        activityId: hld.id
      });
      this.flushDepartures();
    }
    pause() {
      if (this.phase !== "running") return;
      this.tick(performance.now());
      this.phase = "paused";
    }
    resume() {
      if (this.phase !== "paused") return;
      this.lastWall = performance.now();
      this.phase = "running";
    }
    reset() {
      this.phase = "idle";
      this.simTime = 0;
      this.traversals = [];
      this.waiting = [];
      this.at = [];
      this.doneIds.clear();
      this.ancestorShineStart.clear();
      this.taskId = null;
      this.lastOutcome = "none";
      this.collapseRequested = false;
      this.resetRng();
    }
    runAgain() {
      this.reset();
      this.run();
    }
    /** Advance simulation using wall clock; call from rAF while running. */
    tick(wallNow) {
      if (this.phase !== "running") return;
      const dt = Math.max(0, (wallNow - this.lastWall) / 1e3);
      this.lastWall = wallNow;
      this.advance(dt);
    }
    /** Advance simulation by dt seconds (also used by tests). */
    advance(dt) {
      if (this.phase !== "running") return;
      this.simTime += Math.max(0, dt);
      this.resolveArrivals();
      this.flushDepartures();
    }
    flushDepartures() {
      for (let guard = 0; guard < 16; guard++) {
        const atBefore = this.at.length;
        const travBefore = this.traversals.length;
        this.departReadyTokens();
        if (this.at.length === atBefore && this.traversals.length === travBefore) break;
      }
    }
    resolveArrivals() {
      const arrived = [];
      const stillMoving = [];
      for (const t of this.traversals) {
        if (this.simTime >= t.startTime + t.duration) arrived.push(t);
        else stillMoving.push(t);
      }
      this.traversals = stillMoving;
      for (const t of arrived) this.handleArrival(t);
    }
    handleArrival(t) {
      this.markDone(t.fromId);
      if (t.toId === COMPLETION_ID) {
        if (this.feederCount(COMPLETION_ID) > 1) {
          this.waiting.push({
            id: t.id,
            taskId: t.taskId,
            activityId: COMPLETION_ID
          });
          this.tryResolveCompletionJoin(t.taskId);
          return;
        }
        this.finishCompleted();
        return;
      }
      if (!this.graph.activities.has(t.toId)) {
        this.afterWorkRemoved();
        return;
      }
      const feeders = this.feederCount(t.toId);
      if (feeders > 1) {
        this.waiting.push({
          id: t.id,
          taskId: t.taskId,
          activityId: t.toId
        });
        this.tryResolveJoin(t.toId, t.taskId);
        return;
      }
      this.at.push({
        id: t.id,
        taskId: t.taskId,
        activityId: t.toId
      });
    }
    feederCount(destId) {
      let n = 0;
      for (const to of this.graph.forwards.values()) {
        if (to === destId) n += 1;
      }
      return n;
    }
    tryResolveJoin(destId, taskId) {
      const waitingHere = this.waiting.filter(
        (w) => w.taskId === taskId && w.activityId === destId
      );
      if (waitingHere.length === 0) return;
      if (this.branchWorkRemaining(taskId, destId)) return;
      for (const w of waitingHere) {
        this.waiting = this.waiting.filter((x) => x.id !== w.id);
      }
      this.at.push({
        id: this.nextMarkerId(),
        taskId,
        activityId: destId
      });
    }
    /** Resolve a multi-feeder join at the completion endpoint once every feeder has arrived. */
    tryResolveCompletionJoin(taskId) {
      const feeders = this.feederCount(COMPLETION_ID);
      const waitingHere = this.waiting.filter(
        (w) => w.taskId === taskId && w.activityId === COMPLETION_ID
      );
      if (waitingHere.length < feeders) return;
      if (this.completionBranchWorkRemaining(taskId)) return;
      this.waiting = this.waiting.filter(
        (w) => !(w.taskId === taskId && w.activityId === COMPLETION_ID)
      );
      this.finishCompleted();
    }
    /**
     * True if any live work for `taskId` outside `destId` can still reach `destId`
     * (directly or through a sequential chain).
     */
    branchWorkRemaining(taskId, destId) {
      const liveRoots = [];
      for (const t of this.traversals) {
        if (t.taskId !== taskId) continue;
        if (t.toId === destId) return true;
        if (t.toId !== COMPLETION_ID) liveRoots.push(t.toId);
      }
      for (const a of this.at) {
        if (a.taskId === taskId && a.activityId !== destId) liveRoots.push(a.activityId);
      }
      for (const w of this.waiting) {
        if (w.taskId === taskId && w.activityId !== destId) liveRoots.push(w.activityId);
      }
      if (liveRoots.length === 0) return false;
      return downstreamReachable(this.graph, liveRoots).has(destId);
    }
    /** True if this task still has live work that has not yet arrived at Complete. */
    completionBranchWorkRemaining(taskId) {
      for (const t of this.traversals) {
        if (t.taskId === taskId) return true;
      }
      for (const a of this.at) {
        if (a.taskId === taskId && a.activityId !== COMPLETION_ID) return true;
      }
      for (const w of this.waiting) {
        if (w.taskId === taskId && w.activityId !== COMPLETION_ID) return true;
      }
      return false;
    }
    departReadyTokens() {
      const remaining = [];
      for (const token of this.at) {
        const actId = token.activityId;
        if (!this.graph.activities.has(actId)) continue;
        if (!isLeaf(this.graph, actId)) {
          const leaves = entryLeaves(this.graph, actId);
          for (const leaf of leaves) {
            remaining.push({
              id: this.nextMarkerId(),
              taskId: token.taskId,
              activityId: leaf
            });
          }
          continue;
        }
        const dest = this.graph.forwards.get(actId);
        if (!dest) {
          remaining.push(token);
          continue;
        }
        const act = this.graph.activities.get(actId);
        if (!(act == null ? void 0 : act.owner)) {
          remaining.push(token);
          continue;
        }
        const duration = this.sampleDuration();
        this.traversals.push({
          id: token.id,
          taskId: token.taskId,
          fromId: actId,
          toId: dest,
          startTime: this.simTime,
          duration
        });
      }
      this.at = remaining;
    }
    finishCompleted() {
      if (this.phase === "completed") return;
      this.phase = "completed";
      this.completions += 1;
      this.lastOutcome = "completed";
      this.collapseRequested = true;
      this.traversals = [];
      this.waiting = [];
      this.at = [];
    }
    finishDiscarded() {
      this.phase = "discarded";
      this.discards += 1;
      this.lastOutcome = "discarded";
      this.traversals = [];
      this.waiting = [];
      this.at = [];
    }
    hasRemainingWork() {
      return this.traversals.length > 0 || this.waiting.length > 0 || this.at.length > 0;
    }
    afterWorkRemoved() {
      if (!this.hasRemainingWork() && (this.phase === "running" || this.phase === "paused")) {
        this.finishDiscarded();
      } else {
        const pairs = new Set(
          this.waiting.map((w) => `${w.taskId}::${w.activityId}`)
        );
        for (const key of pairs) {
          const [taskId, activityId] = key.split("::");
          if (activityId === COMPLETION_ID) this.tryResolveCompletionJoin(taskId);
          else this.tryResolveJoin(activityId, taskId);
        }
      }
    }
    /**
     * Expand an editable leaf using one of the three modes:
     * - "pre":      [newName → primeName] (disallowed while leaf is active)
     * - "post":     [primeName → newName] (active work continues on primeName)
     * - "parallel": [primeName || newName] (active work splits into both)
     */
    tryExpand(leafId, mode, newName) {
      if (!this.canExpand(leafId, mode)) return null;
      const act = this.graph.activities.get(leafId);
      if (!act) return null;
      const primeName = defaultFirstSplitName(act.name);
      const [name1, name2] = mode === "pre" ? [newName, primeName] : [primeName, newName];
      const children = expandLeaf(this.graph, leafId, mode, name1, name2);
      if (!children) return null;
      const [id1, id2] = children;
      if (mode === "parallel") {
        this.migrateActiveForParallel(leafId, children);
      } else if (mode === "post") {
        for (const t of this.traversals) {
          if (t.fromId === leafId) {
            t.fromId = id1;
            t.toId = id2;
          }
        }
        for (const a of this.at) {
          if (a.activityId === leafId) a.activityId = id1;
        }
        if (this.phase === "running" || this.phase === "paused") {
          this.flushDepartures();
        }
      } else {
        for (const a of this.at) {
          if (a.activityId === leafId) a.activityId = id1;
        }
        if (this.phase === "running" || this.phase === "paused") {
          this.flushDepartures();
        }
      }
      return children;
    }
    trySplit(leafId, name1, name2) {
      if (!this.isEditable(leafId)) return null;
      if (!isLeaf(this.graph, leafId)) return null;
      const children = splitLeaf(this.graph, leafId, name1, name2);
      if (!children) return null;
      this.migrateActiveForParallel(leafId, children);
      return children;
    }
    migrateActiveForParallel(leafId, children) {
      const fromHere = this.traversals.filter((t) => t.fromId === leafId);
      if (fromHere.length && this.taskId) {
        this.traversals = this.traversals.filter((t) => t.fromId !== leafId);
        const successor = this.graph.forwards.get(children[0]);
        for (const childId of children) {
          const child = this.graph.activities.get(childId);
          if (child == null ? void 0 : child.owner) {
            this.traversals.push({
              id: this.nextMarkerId(),
              taskId: this.taskId,
              fromId: childId,
              toId: successor,
              startTime: this.simTime,
              duration: this.sampleDuration()
            });
          } else {
            this.at.push({
              id: this.nextMarkerId(),
              taskId: this.taskId,
              activityId: childId
            });
          }
        }
      }
      const atHere = this.at.filter((a) => a.activityId === leafId);
      if (atHere.length) {
        this.at = this.at.filter((a) => a.activityId !== leafId);
        for (const token of atHere) {
          for (const childId of children) {
            this.at.push({
              id: this.nextMarkerId(),
              taskId: token.taskId,
              activityId: childId
            });
          }
        }
        if (this.phase === "running" || this.phase === "paused") {
          this.flushDepartures();
        }
      }
    }
    canRemove(activityId) {
      if (!this.isEditable(activityId)) return false;
      return canRemoveSubactivity(this.graph, activityId);
    }
    tryRemove(activityId) {
      var _a, _b;
      if (!this.canRemove(activityId)) return false;
      const parentId = (_b = (_a = this.graph.activities.get(activityId)) == null ? void 0 : _a.parentId) != null ? _b : null;
      const removed = removeSubactivity(this.graph, activityId);
      if (removed.size === 0) return false;
      for (const id of removed) {
        this.doneIds.delete(id);
        this.ancestorShineStart.delete(id);
      }
      if (parentId) {
        this.propagateAncestorsDone(parentId);
      }
      const nextTraversals = [];
      for (const t of this.traversals) {
        if (removed.has(t.fromId)) continue;
        if (removed.has(t.toId)) {
          const rewired = this.graph.forwards.get(t.fromId);
          if (rewired) {
            t.toId = rewired;
            nextTraversals.push(t);
          }
          continue;
        }
        nextTraversals.push(t);
      }
      this.traversals = nextTraversals;
      this.waiting = this.waiting.filter((w) => !removed.has(w.activityId));
      this.at = this.at.filter((a) => !removed.has(a.activityId));
      this.afterWorkRemoved();
      return true;
    }
  };
  function traversalProgress(t, simTime) {
    if (t.duration <= 0) return 1;
    return Math.min(1, Math.max(0, (simTime - t.startTime) / t.duration));
  }

  // public/GT1/AG_whiteboard/src/layout.ts
  var NODE_W = 140;
  var NODE_H = 54;
  var MIN_ORDER1_GAP = 72;
  var SEQ_GAP = 68;
  var ROW_GAP = 36;
  var PAD = 48;
  var JOIN_GAP = 34;
  var KNEE_CLEARANCE = 28;
  var CHILD_INDENT = 24;
  function layoutGraph(graph) {
    var _a;
    const spine = spineActivities(graph);
    const nodes = [];
    const nodeMap = /* @__PURE__ */ new Map();
    let nextX = PAD;
    for (const stage of spine) {
      const box = placeSubtree(graph, stage.id, nextX, PAD, nodes, nodeMap);
      nextX = Math.max(
        nextX + NODE_W + MIN_ORDER1_GAP,
        box.maxRight + JOIN_GAP + KNEE_CLEARANCE
      );
    }
    const completion = {
      id: COMPLETION_ID,
      x: nextX,
      y: PAD,
      w: NODE_W * 0.75,
      h: NODE_H * 0.7,
      name: "Complete",
      order: 0,
      isCompletion: true
    };
    nodes.push(completion);
    nodeMap.set(COMPLETION_ID, completion);
    const byDest = /* @__PURE__ */ new Map();
    for (const [fromId, toId] of graph.forwards) {
      if (!nodeMap.has(fromId) || !nodeMap.has(toId)) continue;
      const list = (_a = byDest.get(toId)) != null ? _a : [];
      list.push(fromId);
      byDest.set(toId, list);
    }
    const edges = [];
    const flowSegments = [];
    for (const [toId, fromIds] of byDest) {
      const dest = nodeMap.get(toId);
      const joinY = dest.y + dest.h / 2;
      const trunkEnd = { x: dest.x, y: joinY };
      let maxSourceRight = 0;
      for (const fromId of fromIds) {
        const src = nodeMap.get(fromId);
        maxSourceRight = Math.max(maxSourceRight, src.x + src.w);
      }
      const joinX = dest.x - JOIN_GAP >= maxSourceRight + KNEE_CLEARANCE ? dest.x - JOIN_GAP : maxSourceRight + KNEE_CLEARANCE;
      const join = { x: joinX, y: joinY };
      for (const fromId of fromIds) {
        const src = nodeMap.get(fromId);
        const start = { x: src.x + src.w, y: src.y + src.h / 2 };
        const feeder = [
          start,
          { x: joinX, y: start.y },
          join
        ];
        const full = [...feeder, trunkEnd];
        edges.push({
          fromId,
          toId,
          x1: start.x,
          y1: start.y,
          x2: trunkEnd.x,
          y2: trunkEnd.y,
          points: full,
          d: pointsToPath(full),
          hasArrow: fromIds.length === 1
        });
        if (fromIds.length > 1) {
          flowSegments.push({ d: pointsToPath(feeder), arrow: false });
        }
      }
      if (fromIds.length === 1) {
        const only = edges[edges.length - 1];
        flowSegments.push({ d: only.d, arrow: true });
      } else {
        flowSegments.push({
          d: pointsToPath([join, trunkEnd]),
          arrow: true
        });
      }
    }
    const parentEdges = [];
    for (const act of graph.activities.values()) {
      if (!act.parentId) continue;
      const parent = nodeMap.get(act.parentId);
      const child = nodeMap.get(act.id);
      if (!parent || !child) continue;
      const x1 = parent.x + parent.w / 2;
      const y1 = parent.y + parent.h;
      const x2 = child.x + child.w / 2;
      const y2 = child.y;
      const railY = y1 + 12;
      const kneeX = child.x - 12;
      const points = [
        { x: x1, y: y1 },
        { x: x1, y: railY },
        { x: kneeX, y: railY },
        { x: kneeX, y: y2 },
        { x: x2, y: y2 }
      ];
      parentEdges.push({
        fromId: act.parentId,
        toId: act.id,
        x1,
        y1,
        x2,
        y2,
        points,
        d: pointsToPath(points)
      });
    }
    let maxX = 0;
    let maxY = 0;
    for (const n of nodes) {
      maxX = Math.max(maxX, n.x + n.w);
      maxY = Math.max(maxY, n.y + n.h);
    }
    return {
      width: maxX + PAD + 24,
      height: Math.max(maxY + PAD + 36, 280),
      nodes,
      edges,
      flowSegments,
      parentEdges,
      nodeMap
    };
  }
  function pointsToPath(points) {
    if (points.length === 0) return "";
    const [first, ...rest] = points;
    return `M ${first.x} ${first.y}` + rest.map((p) => ` L ${p.x} ${p.y}`).join("");
  }
  function placeSubtree(graph, id, x, y, nodes, nodeMap) {
    const act = graph.activities.get(id);
    if (!act) return { maxRight: x, maxBottom: y };
    const kids = childrenOf(graph, id);
    const node = {
      id,
      x,
      y,
      w: NODE_W,
      h: NODE_H,
      name: act.name,
      order: activityOrder(graph, id)
    };
    nodes.push(node);
    nodeMap.set(id, node);
    let maxRight = x + NODE_W;
    let maxBottom = y + NODE_H;
    if (kids.length === 0) return { maxRight, maxBottom };
    if (act.childKind === "sequence") {
      const childY = y + NODE_H + ROW_GAP;
      let curX = x + CHILD_INDENT;
      for (const kid of kids) {
        const box = placeSubtree(graph, kid.id, curX, childY, nodes, nodeMap);
        maxRight = Math.max(maxRight, box.maxRight);
        maxBottom = Math.max(maxBottom, box.maxBottom);
        curX = box.maxRight + SEQ_GAP;
      }
      return { maxRight, maxBottom };
    }
    let curY = y + NODE_H + ROW_GAP;
    const childX = x + CHILD_INDENT;
    for (const kid of kids) {
      const box = placeSubtree(graph, kid.id, childX, curY, nodes, nodeMap);
      maxRight = Math.max(maxRight, box.maxRight);
      maxBottom = Math.max(maxBottom, box.maxBottom);
      curY = box.maxBottom + ROW_GAP;
    }
    return { maxRight, maxBottom };
  }

  // public/GT1/AG_whiteboard/src/render.ts
  function ensureSvgDefs(svg) {
    if (svg.querySelector("#ag-arrow")) return;
    const defs = document.createElementNS("http://www.w3.org/2000/svg", "defs");
    defs.innerHTML = `
    <marker id="ag-arrow" viewBox="0 0 10 10" refX="8" refY="5"
      markerWidth="7" markerHeight="7" orient="auto-start-reverse">
      <path d="M 0 0 L 10 5 L 0 10 z" fill="#6c757d" />
    </marker>`;
    svg.appendChild(defs);
  }
  function renderGraph(svg, layout, sim, onExpand, onRemove, onAssignOwner) {
    var _a, _b, _c, _d;
    ensureSvgDefs(svg);
    const snap = sim.snapshot();
    const editable = snap.editableIds;
    const active = snap.activeSourceIds;
    const workProgress = workProgressByActivity(sim);
    const waitingIds = new Set(snap.waiting.map((w) => w.activityId));
    const starvedIds = snap.starvedIds;
    const doneIds = snap.doneIds;
    const now = performance.now();
    svg.setAttribute("viewBox", `0 0 ${layout.width} ${layout.height}`);
    svg.setAttribute("width", String(layout.width));
    svg.setAttribute("height", String(layout.height));
    Array.from(svg.children).forEach((c) => {
      if (c.tagName.toLowerCase() !== "defs") c.remove();
    });
    let defs = svg.querySelector("defs");
    if (!defs) {
      ensureSvgDefs(svg);
      defs = svg.querySelector("defs");
    }
    defs == null ? void 0 : defs.querySelectorAll("[data-ag-clip]").forEach((n) => n.remove());
    const parentLayer = el(svg, "g", { class: "ag-parent-edges" });
    for (const e of layout.parentEdges) {
      el(parentLayer, "path", {
        class: "ag-parent-edge",
        d: (_a = e.d) != null ? _a : `M ${e.x1} ${e.y1} L ${e.x2} ${e.y2}`,
        fill: "none"
      });
    }
    const edgeLayer = el(svg, "g", { class: "ag-edges" });
    for (const seg of layout.flowSegments) {
      el(edgeLayer, "path", {
        class: seg.arrow ? "ag-edge" : "ag-edge ag-edge-feeder",
        d: seg.d
      });
    }
    const maxOrder = layout.nodes.reduce(
      (m, n) => n.isCompletion ? m : Math.max(m, n.order),
      1
    );
    const nodeLayer = el(svg, "g", { class: "ag-nodes" });
    for (const n of layout.nodes) {
      const clipId = `ag-clip-${cssSafe(n.id)}`;
      if (defs) {
        const cp = el(defs, "clipPath", { id: clipId, "data-ag-clip": "1" });
        el(cp, "rect", {
          width: String(n.w),
          height: String(n.h),
          rx: "8",
          ry: "8"
        });
      }
      const waiting = waitingIds.has(n.id);
      const starved = starvedIds.has(n.id);
      const done = doneIds.has(n.id);
      const shineStart = snap.ancestorShineStart.get(n.id);
      const shineElapsed = shineStart !== void 0 ? Math.max(0, now - shineStart) : -1;
      const shining = shineElapsed >= 0 && shineElapsed < ANCESTOR_SHINE_MS;
      const progress = (_b = workProgress.get(n.id)) != null ? _b : 0;
      const owner = n.isCompletion ? null : (_d = (_c = sim.graph.activities.get(n.id)) == null ? void 0 : _c.owner) != null ? _d : null;
      const g = el(nodeLayer, "g", {
        class: nodeClass(
          n.id,
          editable,
          active,
          sim.isFrozen(),
          n.isCompletion,
          waiting,
          progress > 0 && !!owner,
          owner !== null,
          starved,
          done,
          shining
        ),
        transform: `translate(${n.x},${n.y})`,
        "data-id": n.id
      });
      if (!n.isCompletion && !sim.isFrozen()) {
        g.addEventListener("click", () => {
          onAssignOwner(n.id);
        });
        g.addEventListener("dragover", (ev) => {
          ev.preventDefault();
          if (ev.dataTransfer) ev.dataTransfer.dropEffect = "copy";
          g.classList.add("ag-drop-target");
        });
        g.addEventListener("dragleave", () => {
          g.classList.remove("ag-drop-target");
        });
        g.addEventListener("drop", (ev) => {
          var _a2, _b2;
          ev.preventDefault();
          g.classList.remove("ag-drop-target");
          const dropped = (_b2 = (_a2 = ev.dataTransfer) == null ? void 0 : _a2.getData("text/plain")) == null ? void 0 : _b2.trim();
          if (dropped) onAssignOwner(n.id, dropped);
        });
      }
      el(g, "rect", {
        class: "ag-node-bg",
        width: String(n.w),
        height: String(n.h),
        rx: "8",
        ry: "8",
        "stroke-width": String(
          n.isCompletion ? 2 : orderStrokeWidth(n.order, maxOrder)
        )
      });
      const fillGroup = el(g, "g", {
        class: "ag-work-fill-layer",
        "clip-path": `url(#${clipId})`
      });
      el(fillGroup, "rect", {
        class: "ag-work-fill",
        "data-activity-id": n.id,
        x: "0",
        y: "0",
        width: String(done ? n.w : owner ? n.w * progress : 0),
        height: String(n.h)
      });
      if (shining) {
        drawSparkleShine(g, n.w, n.h, clipId, shineElapsed);
      }
      const titleY = n.isCompletion ? "22" : owner ? "24" : "31";
      const title = el(g, "text", {
        class: "name",
        x: String(n.w / 2),
        y: titleY,
        "text-anchor": "middle"
      });
      title.textContent = truncate(n.name, n.isCompletion ? 12 : 16);
      if (!n.isCompletion && owner) {
        const ownerLabel = el(g, "text", {
          class: "owner",
          x: String(n.w / 2),
          y: "42",
          "text-anchor": "middle"
        });
        ownerLabel.textContent = owner;
      }
      if (!n.isCompletion && editable.has(n.id) && !sim.isFrozen()) {
        if (sim.canExpand(n.id, "pre")) {
          drawCtrlButton(
            g,
            -19,
            n.h / 2 - 10,
            19,
            20,
            "+",
            "ag-ctrl-btn ag-ctrl-expand ag-ctrl-pre",
            "Add pre-requisite activity",
            () => onExpand(n.id, "pre")
          );
        }
        if (sim.canExpand(n.id, "post")) {
          drawCtrlButton(
            g,
            n.w,
            n.h / 2 - 10,
            19,
            20,
            "+",
            "ag-ctrl-btn ag-ctrl-expand ag-ctrl-post",
            "Add post-completion activity",
            () => onExpand(n.id, "post")
          );
        }
        if (sim.canExpand(n.id, "parallel")) {
          drawCtrlButton(
            g,
            n.w / 2 - 12,
            n.h,
            24,
            18,
            "+",
            "ag-ctrl-btn ag-ctrl-expand ag-ctrl-parallel",
            "Add parallel activity",
            () => onExpand(n.id, "parallel")
          );
        }
        if (sim.canRemove(n.id)) {
          drawCtrlButton(
            g,
            n.w - 20,
            4,
            16,
            16,
            "\xD7",
            "ag-ctrl-btn ag-ctrl-remove",
            "Remove activity",
            () => onRemove(n.id)
          );
        }
      }
    }
  }
  function drawCtrlButton(parent, x, y, w, h, glyph, cls, tooltip, onClick) {
    const btn = el(parent, "g", {
      class: cls,
      transform: `translate(${x},${y})`,
      role: "button",
      "aria-label": tooltip
    });
    const t = el(btn, "title", {});
    t.textContent = tooltip;
    el(btn, "rect", {
      class: "ag-ctrl-box",
      width: String(w),
      height: String(h),
      rx: "3",
      ry: "3"
    });
    const label = el(btn, "text", {
      class: "ag-ctrl-glyph",
      x: String(w / 2),
      y: String(h / 2 + 1),
      "text-anchor": "middle",
      "dominant-baseline": "central"
    });
    label.textContent = glyph;
    btn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      onClick();
    });
  }
  function paintMarkers(svg, layout, sim) {
    var _a, _b, _c;
    const snap = sim.snapshot();
    const workProgress = workProgressByActivity(sim);
    const waitingIds = new Set(snap.waiting.map((w) => w.activityId));
    const now = performance.now();
    for (const n of layout.nodes) {
      const fill = svg.querySelector(
        `.ag-work-fill[data-activity-id="${cssAttr(n.id)}"]`
      );
      if (!fill) continue;
      const done = snap.doneIds.has(n.id);
      const progress = (_a = workProgress.get(n.id)) != null ? _a : 0;
      const owner = n.isCompletion ? true : !!((_b = sim.graph.activities.get(n.id)) == null ? void 0 : _b.owner);
      const working = !done && owner && progress > 0 && progress < 1;
      fill.setAttribute("width", String(done ? n.w : owner ? n.w * progress : 0));
      const shineStart = snap.ancestorShineStart.get(n.id);
      const shining = shineStart !== void 0 && now - shineStart < ANCESTOR_SHINE_MS;
      const g = svg.querySelector(`.ag-node[data-id="${cssAttr(n.id)}"]`);
      if (g) {
        g.classList.toggle("working", working);
        g.classList.toggle("waiting", waitingIds.has(n.id));
        g.classList.toggle("active", !done && owner && snap.activeSourceIds.has(n.id));
        g.classList.toggle("starved", snap.starvedIds.has(n.id));
        g.classList.toggle("done", done);
        g.classList.toggle("shining", shining);
        if (!shining) {
          (_c = g.querySelector(".ag-sparkle-layer")) == null ? void 0 : _c.remove();
        }
      }
    }
  }
  function drawSparkleShine(parent, w, h, clipId, elapsedMs) {
    const layer = el(parent, "g", { class: "ag-sparkle-layer" });
    const sheenClip = el(layer, "g", { "clip-path": `url(#${clipId})` });
    el(sheenClip, "rect", {
      class: "ag-shine-glow",
      x: "0",
      y: "0",
      width: String(w),
      height: String(h),
      style: `animation-delay: -${elapsedMs}ms`
    });
    const stars = [
      { x: 10, y: 6, s: 1, delay: 0 },
      { x: w - 12, y: 8, s: 1.15, delay: 220 },
      { x: w * 0.5, y: 2, s: 0.9, delay: 420 },
      { x: 16, y: h - 6, s: 0.85, delay: 620 },
      { x: w - 16, y: h - 7, s: 1.05, delay: 340 },
      { x: w * 0.72, y: h * 0.45, s: 0.8, delay: 520 }
    ];
    for (const st of stars) {
      const sg = el(layer, "g", {
        transform: `translate(${st.x},${st.y})`
      });
      const d = st.delay - elapsedMs;
      el(sg, "path", {
        class: "ag-sparkle-star",
        d: "M 0 -7 L 1.8 -1.8 L 7 0 L 1.8 1.8 L 0 7 L -1.8 1.8 L -7 0 L -1.8 -1.8 Z",
        style: `--sparkle-scale: ${st.s}; animation-delay: ${d}ms`
      });
    }
  }
  function workProgressByActivity(sim) {
    var _a;
    const snap = sim.snapshot();
    const map = /* @__PURE__ */ new Map();
    for (const t of snap.traversals) {
      const p = traversalProgress(t, snap.simTime);
      const prev = (_a = map.get(t.fromId)) != null ? _a : 0;
      map.set(t.fromId, Math.max(prev, p));
    }
    return map;
  }
  function nodeClass(id, editable, active, frozen, isCompletion, waiting, working, owned, starved, done, shining) {
    const parts = ["ag-node"];
    if (isCompletion) parts.push("completion");
    else parts.push(owned ? "owned" : "unowned");
    if (done) parts.push("done");
    if (shining) parts.push("shining");
    if (frozen) parts.push("frozen");
    else if (waiting) parts.push("waiting");
    else if (starved) parts.push("starved");
    else if (!done && owned && (active.has(id) || working)) parts.push("active");
    else if (editable.has(id)) parts.push("editable");
    else parts.push("locked");
    if (working) parts.push("working");
    return parts.join(" ");
  }
  function orderStrokeWidth(order, maxOrder) {
    const minStroke = 1.2;
    const step = 0.9;
    const levels = Math.max(1, maxOrder);
    const o = Math.min(Math.max(1, order), levels);
    const order1 = minStroke + (levels - 1) * step;
    return Math.max(minStroke, order1 - (o - 1) * step);
  }
  function truncate(s, n) {
    return s.length <= n ? s : s.slice(0, n - 1) + "\u2026";
  }
  function cssSafe(id) {
    return id.replace(/[^a-zA-Z0-9_-]/g, "_");
  }
  function cssAttr(id) {
    return id.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  }
  function el(parent, tag, attrs) {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    parent.appendChild(node);
    return node;
  }

  // public/GT1/AG_whiteboard/src/ui.ts
  var COLLAPSE_DELAY_MS = 6e4;
  var TRASH_GLYPH_SVG = `<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
  <path d="M5.5 5.5A.5.5 0 0 1 6 6v6a.5.5 0 0 1-1 0V6a.5.5 0 0 1 .5-.5m2.5 0a.5.5 0 0 1 .5.5v6a.5.5 0 0 1-1 0V6a.5.5 0 0 1 .5-.5m3 .5a.5.5 0 0 0-1 0v6a.5.5 0 0 0 1 0z"/>
  <path d="M14.5 3a1 1 0 0 1-1 1H13v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V4h-.5a1 1 0 0 1-1-1V2a1 1 0 0 1 1-1H6a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1h3.5a1 1 0 0 1 1 1zM4.118 4 4 4.059V13a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1V4.059L11.882 4zM2.5 3h11V2h-11z"/>
</svg>`;
  var PLAY_GLYPH_SVG = `<svg width="18" height="18" viewBox="2.5 2.5 11 11" fill="currentColor" aria-hidden="true">
  <path d="M10.804 8 5 4.633v6.734zm.792-.696a.802.802 0 0 1 0 1.392l-6.363 3.692C4.713 12.69 4 12.345 4 11.692V4.308c0-.653.713-.998 1.233-.696z"/>
</svg>`;
  var PAUSE_GLYPH_SVG = `<svg width="18" height="18" viewBox="2.5 2.5 11 11" fill="currentColor" aria-hidden="true">
  <path d="M6 3.5a.5.5 0 0 1 .5.5v8a.5.5 0 0 1-1 0V4a.5.5 0 0 1 .5-.5m4 0a.5.5 0 0 1 .5.5v8a.5.5 0 0 1-1 0V4a.5.5 0 0 1 .5-.5"/>
</svg>`;
  var PLUS_GLYPH_SVG = `<svg width="18" height="18" viewBox="2 2 12 12" fill="currentColor" aria-hidden="true">
  <path d="M8 3.5a.5.5 0 0 1 .5.5v3.5H12a.5.5 0 0 1 0 1H8.5V12a.5.5 0 0 1-1 0V8.5H4a.5.5 0 0 1 0-1h3.5V4a.5.5 0 0 1 .5-.5"/>
</svg>`;
  var WhiteboardApp = class {
    constructor(accordion) {
      this.streams = /* @__PURE__ */ new Map();
      this.panels = /* @__PURE__ */ new Map();
      this.raf = 0;
      this.velocityMinSec = DEFAULT_VELOCITY_MIN_SEC;
      this.velocityMaxSec = DEFAULT_VELOCITY_MAX_SEC;
      this.selectedOwner = null;
      this.accordion = accordion;
    }
    setSelectedOwner(owner) {
      this.selectedOwner = owner;
      document.body.classList.toggle("ag-owner-armed", owner !== null);
    }
    getSelectedOwner() {
      return this.selectedOwner;
    }
    start() {
      this.addValueStream();
      const loop = (now) => {
        for (const panel of this.panels.values()) {
          if (panel.sim.phase === "running") panel.sim.tick(now);
          this.syncPanel(panel);
          if (panel.sim.collapseRequested) {
            panel.sim.collapseRequested = false;
            this.scheduleCollapse(panel);
          }
        }
        this.raf = requestAnimationFrame(loop);
      };
      this.raf = requestAnimationFrame(loop);
    }
    /** Global work-step duration range; applies to all graphs (new samples only). */
    setVelocityRange(minSec, maxSec) {
      const lo = Math.max(0.1, Math.min(minSec, maxSec));
      const hi = Math.max(lo, Math.max(minSec, maxSec));
      this.velocityMinSec = lo;
      this.velocityMaxSec = hi;
      for (const panel of this.panels.values()) {
        panel.sim.setVelocityRange(lo, hi);
      }
    }
    addValueStream(title) {
      const stream = createValueStream(title);
      const vsPanel = this.mountValueStream(stream);
      this.streams.set(stream.id, vsPanel);
      this.addGraph(stream.id);
      return vsPanel;
    }
    addGraph(streamId) {
      let vsPanel = streamId ? this.streams.get(streamId) : void 0;
      if (!vsPanel) {
        const first = this.streams.values().next().value;
        vsPanel = first != null ? first : this.addValueStream();
      }
      vsPanel.stream.nextGraphSeq += 1;
      const title = formatValuePropositionTitle(
        vsPanel.stream.serial,
        vsPanel.stream.nextGraphSeq
      );
      const graph = createSeedGraph(title);
      const sim = new GraphSimulation(graph);
      sim.setVelocityRange(this.velocityMinSec, this.velocityMaxSec);
      const panel = this.mountPanel(vsPanel, sim);
      this.panels.set(graph.id, panel);
      vsPanel.stream.graphIds.push(graph.id);
      panel.dirty = true;
      this.syncPanel(panel);
    }
    mountValueStream(stream) {
      var _a, _b, _c;
      const item = document.createElement("div");
      item.className = "accordion-item ag-vs-item mb-3 shadow-sm";
      item.id = `item-${stream.id}`;
      const headerId = `heading-${stream.id}`;
      const collapseId = `collapse-${stream.id}`;
      const innerAccordionId = `ag-graphs-${stream.id}`;
      item.innerHTML = `
      <h2 class="accordion-header ag-vs-header" id="${headerId}">
        <input type="text" class="ag-vs-name-input" value="${escapeHtml(stream.name)}"
          placeholder="Name value stream\u2026" aria-label="Value stream name" />
        <div class="ag-header-spacer"></div>
        <button type="button" class="btn ag-icon-btn me-1" data-vs-act="add-graph"
          title="Add value proposition" aria-label="Add value proposition">${PLUS_GLYPH_SVG}</button>
        <button type="button" class="btn ag-remove-icon-btn me-1" data-vs-act="remove-vs"
          title="Remove value stream" aria-label="Remove value stream">${TRASH_GLYPH_SVG}</button>
        <button class="accordion-button ag-chevron-btn" type="button" data-bs-toggle="collapse"
          data-bs-target="#${collapseId}" aria-expanded="true" aria-controls="${collapseId}"
          aria-label="Toggle value stream"></button>
      </h2>
      <div id="${collapseId}" class="accordion-collapse collapse show"
        aria-labelledby="${headerId}">
        <div class="accordion-body ag-vs-body">
          <div class="accordion ag-graph-accordion" id="${innerAccordionId}"></div>
        </div>
      </div>`;
      this.accordion.appendChild(item);
      const graphsAccordion = item.querySelector(`#${innerAccordionId}`);
      const nameInput = item.querySelector(".ag-vs-name-input");
      const vsChevronBtn = item.querySelector(".ag-chevron-btn");
      (_a = item.querySelector(".ag-header-spacer")) == null ? void 0 : _a.addEventListener("click", () => vsChevronBtn.click());
      nameInput.addEventListener("click", (ev) => ev.stopPropagation());
      nameInput.addEventListener("input", () => {
        stream.name = nameInput.value;
      });
      nameInput.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter") {
          ev.preventDefault();
          nameInput.blur();
        }
      });
      const vsPanel = {
        stream,
        itemEl: item,
        graphsAccordion
      };
      (_b = item.querySelector('[data-vs-act="add-graph"]')) == null ? void 0 : _b.addEventListener("click", () => this.addGraph(stream.id));
      (_c = item.querySelector('[data-vs-act="remove-vs"]')) == null ? void 0 : _c.addEventListener("click", () => this.removeValueStream(stream.id));
      return vsPanel;
    }
    removeValueStream(streamId) {
      const vsPanel = this.streams.get(streamId);
      if (!vsPanel) return;
      for (const graphId of [...vsPanel.stream.graphIds]) {
        this.removePanel(graphId);
      }
      this.streams.delete(streamId);
      vsPanel.itemEl.remove();
    }
    mountPanel(vsPanel, sim) {
      const graph = sim.graph;
      const item = document.createElement("div");
      item.className = "accordion-item ag-graph-item mb-2 shadow-sm";
      item.id = `item-${graph.id}`;
      const headerId = `heading-${graph.id}`;
      const collapseId = `collapse-${graph.id}`;
      item.innerHTML = `
      <h2 class="accordion-header ag-graph-header" id="${headerId}">
        <input type="text" class="ag-vp-name-input" value="${escapeHtml(graph.title)}"
          placeholder="Name value proposition\u2026" aria-label="Value proposition name" />
        <div class="ag-graph-header-actions d-flex align-items-center ms-2">
          <button type="button" class="btn ag-icon-btn" data-act="play-pause"
            title="Run value proposition" aria-label="Run value proposition">${PLAY_GLYPH_SVG}</button>
        </div>
        <div class="ag-header-spacer"></div>
        <button type="button" class="btn ag-remove-icon-btn me-1" data-act="remove-graph"
          title="Remove value proposition" aria-label="Remove value proposition">${TRASH_GLYPH_SVG}</button>
        <button class="accordion-button ag-chevron-btn" type="button" data-bs-toggle="collapse"
          data-bs-target="#${collapseId}" aria-expanded="true" aria-controls="${collapseId}"
          aria-label="Toggle ${escapeHtml(graph.title)}"></button>
      </h2>
      <div id="${collapseId}" class="accordion-collapse collapse show"
        aria-labelledby="${headerId}">
        <div class="accordion-body">
          <div class="ag-whiteboard-wrap">
            <svg class="ag-svg" role="img" aria-label="Value proposition activity graph"></svg>
          </div>
        </div>
      </div>`;
      vsPanel.graphsAccordion.appendChild(item);
      const collapseEl = item.querySelector(`#${collapseId}`);
      const headerBtn = item.querySelector(".ag-chevron-btn");
      const nameInput = item.querySelector(".ag-vp-name-input");
      const spacerEl = item.querySelector(".ag-header-spacer");
      const svg = item.querySelector("svg.ag-svg");
      const playPauseBtn = item.querySelector(
        '[data-act="play-pause"]'
      );
      nameInput.addEventListener("click", (ev) => ev.stopPropagation());
      nameInput.addEventListener("input", () => {
        graph.title = nameInput.value;
        headerBtn.setAttribute(
          "aria-label",
          `Toggle ${nameInput.value.trim() || "value proposition"}`
        );
      });
      nameInput.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter") {
          ev.preventDefault();
          nameInput.blur();
        }
      });
      spacerEl.addEventListener("click", () => headerBtn.click());
      const panel = {
        streamId: vsPanel.stream.id,
        sim,
        collapseEl,
        headerBtn,
        svg,
        playPauseBtn,
        expanded: true,
        layout: null,
        dirty: true,
        lastChromeKey: "",
        collapseTimer: null
      };
      item.querySelectorAll("[data-act]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const act = btn.dataset.act;
          this.handleAction(panel, act != null ? act : "");
        });
      });
      collapseEl.addEventListener("shown.bs.collapse", (ev) => {
        if (ev.target === collapseEl) panel.expanded = true;
      });
      collapseEl.addEventListener("hidden.bs.collapse", (ev) => {
        if (ev.target === collapseEl) panel.expanded = false;
      });
      return panel;
    }
    handleAction(panel, act) {
      const { sim } = panel;
      switch (act) {
        case "play-pause":
          if (sim.phase === "running") {
            sim.pause();
          } else if (sim.phase === "paused") {
            sim.resume();
          } else if (sim.phase === "completed" || sim.phase === "discarded") {
            this.clearCollapseTimer(panel);
            sim.runAgain();
            this.setExpanded(panel, true);
          } else {
            this.clearCollapseTimer(panel);
            sim.run();
          }
          break;
        case "remove-graph":
          this.removePanel(sim.graph.id);
          return;
      }
      panel.dirty = true;
      this.syncPanel(panel);
    }
    removePanel(graphId) {
      var _a;
      const panel = this.panels.get(graphId);
      if (!panel) return;
      this.clearCollapseTimer(panel);
      this.panels.delete(graphId);
      (_a = document.getElementById(`item-${graphId}`)) == null ? void 0 : _a.remove();
      const vsPanel = this.streams.get(panel.streamId);
      if (vsPanel) {
        vsPanel.stream.graphIds = vsPanel.stream.graphIds.filter((id) => id !== graphId);
      }
    }
    clearCollapseTimer(panel) {
      if (panel.collapseTimer != null) {
        clearTimeout(panel.collapseTimer);
        panel.collapseTimer = null;
      }
    }
    scheduleCollapse(panel) {
      this.clearCollapseTimer(panel);
      panel.collapseTimer = setTimeout(() => {
        panel.collapseTimer = null;
        if (panel.sim.phase !== "completed") return;
        this.setExpanded(panel, false);
        panel.dirty = true;
        this.syncPanel(panel);
      }, COLLAPSE_DELAY_MS);
    }
    setExpanded(panel, open) {
      const bs = window.bootstrap;
      if (bs == null ? void 0 : bs.Collapse) {
        const inst = bs.Collapse.getOrCreateInstance(panel.collapseEl, {
          toggle: false
        });
        if (open) inst.show();
        else inst.hide();
      } else {
        panel.collapseEl.classList.toggle("show", open);
        panel.headerBtn.classList.toggle("collapsed", !open);
        panel.headerBtn.setAttribute("aria-expanded", String(open));
      }
      panel.expanded = open;
    }
    chromeKey(panel) {
      const snap = panel.sim.snapshot();
      const editable = [...snap.editableIds].sort().join(",");
      const active = [...snap.activeSourceIds].sort().join(",");
      const owners = [...panel.sim.graph.activities.values()].map((a) => {
        var _a;
        return `${a.id}:${(_a = a.owner) != null ? _a : ""}`;
      }).sort().join(",");
      const starved = [...snap.starvedIds].sort().join(",");
      const done = [...snap.doneIds].sort().join(",");
      return [
        snap.phase,
        editable,
        active,
        owners,
        starved,
        done,
        panel.sim.graph.activities.size,
        panel.sim.graph.forwards.size
      ].join("|");
    }
    syncPanel(panel) {
      const key = this.chromeKey(panel);
      const needFull = panel.dirty || key !== panel.lastChromeKey || !panel.layout;
      if (needFull) {
        this.paintFull(panel);
        panel.lastChromeKey = this.chromeKey(panel);
        panel.dirty = false;
      } else if (panel.layout && (panel.sim.phase === "running" || panel.sim.traversals.length > 0 || panel.sim.waiting.length > 0 || panel.sim.at.length > 0 || panel.sim.hasActiveShine() || panel.svg.querySelector(".ag-sparkle-layer") !== null)) {
        this.paintMarkersOnly(panel);
      }
      this.paintChrome(panel);
    }
    paintFull(panel) {
      const { sim, svg } = panel;
      const layout = layoutGraph(sim.graph);
      panel.layout = layout;
      renderGraph(
        svg,
        layout,
        sim,
        (id, mode) => this.promptExpand(panel, id, mode),
        (id) => {
          sim.tryRemove(id);
          panel.dirty = true;
          this.syncPanel(panel);
        },
        (id, droppedOwner) => this.handleAssignOwner(panel, id, droppedOwner)
      );
    }
    handleAssignOwner(panel, activityId, droppedOwner) {
      const act = panel.sim.graph.activities.get(activityId);
      if (!act) return;
      if (droppedOwner) {
        if (!panel.sim.trySetOwner(activityId, droppedOwner)) return;
      } else {
        if (!this.selectedOwner) return;
        const next = act.owner === this.selectedOwner ? null : this.selectedOwner;
        if (!panel.sim.trySetOwner(activityId, next)) return;
      }
      panel.dirty = true;
      this.syncPanel(panel);
    }
    paintMarkersOnly(panel) {
      if (!panel.layout) return;
      paintMarkers(panel.svg, panel.layout, panel.sim);
    }
    paintChrome(panel) {
      const { sim, playPauseBtn } = panel;
      const snap = sim.snapshot();
      if (snap.phase === "running") {
        if (playPauseBtn.dataset.glyph !== "pause") {
          playPauseBtn.innerHTML = PAUSE_GLYPH_SVG;
          playPauseBtn.dataset.glyph = "pause";
        }
        playPauseBtn.title = "Pause value proposition";
        playPauseBtn.setAttribute("aria-label", "Pause value proposition");
      } else {
        if (playPauseBtn.dataset.glyph !== "play") {
          playPauseBtn.innerHTML = PLAY_GLYPH_SVG;
          playPauseBtn.dataset.glyph = "play";
        }
        const label = snap.phase === "paused" ? "Resume value proposition" : snap.phase === "completed" || snap.phase === "discarded" ? "Run value proposition again" : "Run value proposition";
        playPauseBtn.title = label;
        playPauseBtn.setAttribute("aria-label", label);
      }
    }
    promptExpand(panel, activityId, mode) {
      if (!panel.sim.canExpand(activityId, mode)) return;
      const wasRunning = panel.sim.phase === "running";
      if (wasRunning) {
        panel.sim.pause();
        panel.dirty = true;
        this.syncPanel(panel);
      }
      void this.askNewActivityName().then((newName) => {
        if (newName == null) return;
        const trimmed = newName.trim();
        if (!trimmed) return;
        panel.sim.tryExpand(activityId, mode, trimmed);
        if (wasRunning) panel.sim.resume();
        panel.dirty = true;
        this.syncPanel(panel);
      });
    }
    /** Minimal modal: empty textarea only. Outside click or Escape cancels. Enter confirms. */
    askNewActivityName() {
      const backdrop = document.getElementById("ag-split-backdrop");
      const input = document.getElementById("ag-split-input");
      if (!backdrop || !input) return Promise.resolve(null);
      return new Promise((resolve) => {
        let settled = false;
        const finish = (value) => {
          if (settled) return;
          settled = true;
          backdrop.hidden = true;
          input.value = "";
          backdrop.removeEventListener("mousedown", onBackdrop);
          input.removeEventListener("keydown", onKey);
          resolve(value);
        };
        const onBackdrop = (ev) => {
          if (ev.target === backdrop) finish(null);
        };
        const onKey = (ev) => {
          if (ev.key === "Escape") {
            ev.preventDefault();
            finish(null);
            return;
          }
          if (ev.key === "Enter" && !ev.shiftKey) {
            ev.preventDefault();
            finish(input.value);
          }
        };
        backdrop.addEventListener("mousedown", onBackdrop);
        input.addEventListener("keydown", onKey);
        backdrop.hidden = false;
        input.value = "";
        input.focus();
      });
    }
  };
  function escapeHtml(s) {
    return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  // public/GT1/AG_whiteboard/src/main.ts
  function readVelocityInputs() {
    const minEl = document.getElementById("ag-velocity-min");
    const maxEl = document.getElementById("ag-velocity-max");
    if (!minEl || !maxEl) return null;
    const min = Number(minEl.value);
    const max = Number(maxEl.value);
    if (!Number.isFinite(min) || !Number.isFinite(max)) return null;
    return { min, max };
  }
  function syncVelocityInputs(min, max) {
    const minEl = document.getElementById("ag-velocity-min");
    const maxEl = document.getElementById("ag-velocity-max");
    if (minEl) minEl.value = String(min);
    if (maxEl) maxEl.value = String(max);
  }
  function main() {
    var _a, _b;
    const accordion = document.getElementById("ag-accordion");
    const addVsBtn = document.getElementById("ag-add-value-stream");
    if (!accordion || !addVsBtn) return;
    const app = new WhiteboardApp(accordion);
    const initial = readVelocityInputs();
    if (initial) {
      app.setVelocityRange(initial.min, initial.max);
      const lo = Math.min(initial.min, initial.max);
      const hi = Math.max(initial.min, initial.max);
      syncVelocityInputs(
        Number.isFinite(lo) ? lo : DEFAULT_VELOCITY_MIN_SEC,
        Number.isFinite(hi) ? hi : DEFAULT_VELOCITY_MAX_SEC
      );
    }
    const applyVelocity = () => {
      const v = readVelocityInputs();
      if (!v) {
        syncVelocityInputs(DEFAULT_VELOCITY_MIN_SEC, DEFAULT_VELOCITY_MAX_SEC);
        app.setVelocityRange(DEFAULT_VELOCITY_MIN_SEC, DEFAULT_VELOCITY_MAX_SEC);
        return;
      }
      const lo = Math.max(0.1, Math.min(v.min, v.max));
      const hi = Math.max(lo, Math.max(v.min, v.max));
      syncVelocityInputs(lo, hi);
      app.setVelocityRange(lo, hi);
    };
    (_a = document.getElementById("ag-velocity-min")) == null ? void 0 : _a.addEventListener("change", applyVelocity);
    (_b = document.getElementById("ag-velocity-max")) == null ? void 0 : _b.addEventListener("change", applyVelocity);
    const ownersList = document.getElementById("ag-owners-list");
    if (ownersList) {
      const syncOwnerPills = () => {
        const selected = app.getSelectedOwner();
        ownersList.querySelectorAll(".ag-owner-pill").forEach((btn) => {
          const isSelected = btn.dataset.owner === selected;
          btn.classList.toggle("active", isSelected);
          btn.setAttribute("aria-pressed", String(isSelected));
        });
      };
      for (const owner of OWNERS) {
        const pill = document.createElement("button");
        pill.type = "button";
        pill.className = "ag-owner-pill";
        pill.dataset.owner = owner;
        pill.draggable = true;
        pill.textContent = owner;
        pill.title = `Click to select ${owner} (then click a node), or drag onto a node`;
        pill.setAttribute("aria-pressed", "false");
        pill.addEventListener("click", () => {
          const next = app.getSelectedOwner() === owner ? null : owner;
          app.setSelectedOwner(next);
          syncOwnerPills();
        });
        pill.addEventListener("dragstart", (ev) => {
          var _a2;
          (_a2 = ev.dataTransfer) == null ? void 0 : _a2.setData("text/plain", owner);
          if (ev.dataTransfer) ev.dataTransfer.effectAllowed = "copy";
        });
        ownersList.appendChild(pill);
      }
    }
    addVsBtn.addEventListener("click", () => app.addValueStream());
    app.start();
  }
  main();
})();
