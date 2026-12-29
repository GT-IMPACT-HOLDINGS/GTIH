import {
  ActivityGraph,
  COMPLETION_ID,
  ExpandMode,
  defaultFirstSplitName,
  downstreamReachable,
  entryLeaves,
  expandLeaf,
  isLeaf,
  leafDescendantsOrSelf,
  canRemoveSubactivity,
  removeSubactivity,
  splitLeaf,
} from "./model.js";
import {
  createRng,
  DEFAULT_VELOCITY_MAX_SEC,
  DEFAULT_VELOCITY_MIN_SEC,
  sampleTraversalSeconds,
} from "./rng.js";

export type RunPhase = "idle" | "running" | "paused" | "completed" | "discarded";

export interface Traversal {
  id: string;
  taskId: string;
  fromId: string;
  toId: string;
  startTime: number;
  duration: number;
}

export interface WaitingMarker {
  id: string;
  taskId: string;
  activityId: string;
}

/** Token sitting at an activity ready to depart (or merged after join). */
export interface AtMarker {
  id: string;
  taskId: string;
  activityId: string;
}

export const ANCESTOR_SHINE_MS = 2000;

export interface SimSnapshot {
  phase: RunPhase;
  simTime: number;
  taskId: string | null;
  traversals: Traversal[];
  waiting: WaitingMarker[];
  at: AtMarker[];
  activeSourceIds: Set<string>;
  /** Leaves with a ready token but no owner (resource-starved). */
  starvedIds: Set<string>;
  /** Leaves that finished work, plus ancestors whose entire leaf subtree is done. */
  doneIds: Set<string>;
  /** Ancestors currently within their 2-second completion sparkle window (id → start ms). */
  ancestorShineStart: Map<string, number>;
  editableIds: Set<string>;
  completions: number;
  discards: number;
  lastOutcome: "none" | "completed" | "discarded";
}

export class GraphSimulation {
  graph: ActivityGraph;
  phase: RunPhase = "idle";
  simTime = 0;
  private lastWall = 0;
  taskId: string | null = null;
  private taskCounter = 0;
  private markerSeq = 0;
  private rng: () => number;
  traversals: Traversal[] = [];
  waiting: WaitingMarker[] = [];
  at: AtMarker[] = [];
  doneIds: Set<string> = new Set();
  ancestorShineStart: Map<string, number> = new Map();
  completions = 0;
  discards = 0;
  lastOutcome: "none" | "completed" | "discarded" = "none";
  /** Panel should collapse when this flips true after complete. */
  collapseRequested = false;
  private durationMinSec = DEFAULT_VELOCITY_MIN_SEC;
  private durationMaxSec = DEFAULT_VELOCITY_MAX_SEC;

  constructor(graph: ActivityGraph) {
    this.graph = graph;
    this.rng = createRng(graph.seed);
  }

  setSeed(seed: number): void {
    if (this.phase !== "idle") return;
    this.graph.seed = seed >>> 0;
    this.rng = createRng(this.graph.seed);
  }

  /** Work-step duration range in seconds (left→right fill). */
  setVelocityRange(minSec: number, maxSec: number): void {
    const lo = Math.max(0.1, Math.min(minSec, maxSec));
    const hi = Math.max(lo, Math.max(minSec, maxSec));
    this.durationMinSec = lo;
    this.durationMaxSec = hi;
  }

  private sampleDuration(): number {
    return sampleTraversalSeconds(this.rng, this.durationMinSec, this.durationMaxSec);
  }

  private nextMarkerId(): string {
    return `m${++this.markerSeq}`;
  }

  private resetRng(): void {
    this.rng = createRng(this.graph.seed);
  }

  snapshot(): SimSnapshot {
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
      lastOutcome: this.lastOutcome,
    };
  }

  hasActiveShine(): boolean {
    this.pruneExpiredShine();
    return this.ancestorShineStart.size > 0;
  }

  private pruneExpiredShine(): void {
    const now = performance.now();
    for (const [id, start] of this.ancestorShineStart) {
      if (now - start >= ANCESTOR_SHINE_MS) {
        this.ancestorShineStart.delete(id);
      }
    }
  }

  private markDone(activityId: string): void {
    if (!this.graph.activities.has(activityId)) return;
    this.doneIds.add(activityId);
    const act = this.graph.activities.get(activityId);
    if (act?.parentId) {
      this.propagateAncestorsDone(act.parentId);
    }
  }

  private propagateAncestorsDone(startParentId: string | null): void {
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

  computeActiveSources(): Set<string> {
    const s = new Set<string>();
    for (const t of this.traversals) s.add(t.fromId);
    return s;
  }

  /** Ready leaf tokens that cannot start work until an owner is assigned. */
  computeStarvedIds(): Set<string> {
    const s = new Set<string>();
    for (const a of this.at) {
      if (!isLeaf(this.graph, a.activityId)) continue;
      const act = this.graph.activities.get(a.activityId);
      if (act && !act.owner) s.add(a.activityId);
    }
    return s;
  }

  computeEditable(active: Set<string> = this.computeActiveSources()): Set<string> {
    if (this.phase === "completed" || this.phase === "discarded") {
      return new Set(); // frozen
    }
    if (this.phase === "idle") {
      return new Set(this.graph.activities.keys());
    }
    // running or paused: active + downstream
    const down = downstreamReachable(this.graph, active);
    for (const id of active) down.add(id);
    // Also include activities that currently hold at/waiting markers (they're "live")
    for (const a of this.at) down.add(a.activityId);
    for (const w of this.waiting) down.add(w.activityId);
    return down;
  }

  isEditable(activityId: string): boolean {
    return this.computeEditable().has(activityId);
  }

  /** Whether a leaf can be expanded in the given mode right now. */
  canExpand(activityId: string, mode: ExpandMode): boolean {
    if (!this.isEditable(activityId)) return false;
    if (!isLeaf(this.graph, activityId)) return false;
    // Disallow adding a pre-requisite to a node that is already active.
    if (mode === "pre" && this.computeActiveSources().has(activityId)) return false;
    return true;
  }

  isFrozen(): boolean {
    return this.phase === "completed" || this.phase === "discarded";
  }

  /** Assign or clear an activity's owner (allowed while graph is not frozen). */
  trySetOwner(activityId: string, owner: string | null): boolean {
    if (this.isFrozen()) return false;
    const act = this.graph.activities.get(activityId);
    if (!act) return false;
    act.owner = owner;
    if (!owner) {
      this.stallUnownedWork(activityId);
    } else if (this.phase === "running" || this.phase === "paused") {
      // Newly available resource: start any ready tokens held at this leaf.
      this.flushDepartures();
    }
    return true;
  }

  /** Abort in-progress work on a leaf that lost its owner; token sits ready again. */
  private stallUnownedWork(activityId: string): void {
    const stalled = this.traversals.filter((t) => t.fromId === activityId);
    if (stalled.length === 0) return;
    this.traversals = this.traversals.filter((t) => t.fromId !== activityId);
    for (const t of stalled) {
      this.at.push({
        id: t.id,
        taskId: t.taskId,
        activityId: t.fromId,
      });
    }
  }

  run(): void {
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
      (a) => a.name === "HLD" && !a.parentId,
    );
    if (!hld) return;
    this.at.push({
      id: this.nextMarkerId(),
      taskId: this.taskId,
      activityId: hld.id,
    });
    this.flushDepartures();
  }

  pause(): void {
    if (this.phase !== "running") return;
    this.tick(performance.now());
    this.phase = "paused";
  }

  resume(): void {
    if (this.phase !== "paused") return;
    this.lastWall = performance.now();
    this.phase = "running";
  }

  reset(): void {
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

  runAgain(): void {
    this.reset();
    this.run();
  }

  /** Advance simulation using wall clock; call from rAF while running. */
  tick(wallNow: number): void {
    if (this.phase !== "running") return;
    const dt = Math.max(0, (wallNow - this.lastWall) / 1000);
    this.lastWall = wallNow;
    this.advance(dt);
  }

  /** Advance simulation by dt seconds (also used by tests). */
  advance(dt: number): void {
    if (this.phase !== "running") return;
    this.simTime += Math.max(0, dt);
    this.resolveArrivals();
    this.flushDepartures();
  }

  private flushDepartures(): void {
    for (let guard = 0; guard < 16; guard++) {
      const atBefore = this.at.length;
      const travBefore = this.traversals.length;
      this.departReadyTokens();
      if (this.at.length === atBefore && this.traversals.length === travBefore) break;
    }
  }

  private resolveArrivals(): void {
    const arrived: Traversal[] = [];
    const stillMoving: Traversal[] = [];
    for (const t of this.traversals) {
      if (this.simTime >= t.startTime + t.duration) arrived.push(t);
      else stillMoving.push(t);
    }
    // Remove arrived before handling so join logic does not treat them as still in flight
    this.traversals = stillMoving;
    for (const t of arrived) this.handleArrival(t);
  }

  private handleArrival(t: Traversal): void {
    this.markDone(t.fromId);

    if (t.toId === COMPLETION_ID) {
      // Multiple leaves may feed Complete (e.g. parallel under FT); wait for all.
      if (this.feederCount(COMPLETION_ID) > 1) {
        this.waiting.push({
          id: t.id,
          taskId: t.taskId,
          activityId: COMPLETION_ID,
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
        activityId: t.toId,
      });
      this.tryResolveJoin(t.toId, t.taskId);
      return;
    }

    this.at.push({
      id: t.id,
      taskId: t.taskId,
      activityId: t.toId,
    });
  }

  private feederCount(destId: string): number {
    let n = 0;
    for (const to of this.graph.forwards.values()) {
      if (to === destId) n += 1;
    }
    return n;
  }

  private tryResolveJoin(destId: string, taskId: string): void {
    const waitingHere = this.waiting.filter(
      (w) => w.taskId === taskId && w.activityId === destId,
    );
    if (waitingHere.length === 0) return;
    if (this.branchWorkRemaining(taskId, destId)) return;

    for (const w of waitingHere) {
      this.waiting = this.waiting.filter((x) => x.id !== w.id);
    }
    this.at.push({
      id: this.nextMarkerId(),
      taskId,
      activityId: destId,
    });
  }

  /** Resolve a multi-feeder join at the completion endpoint once every feeder has arrived. */
  private tryResolveCompletionJoin(taskId: string): void {
    const feeders = this.feederCount(COMPLETION_ID);
    const waitingHere = this.waiting.filter(
      (w) => w.taskId === taskId && w.activityId === COMPLETION_ID,
    );
    if (waitingHere.length < feeders) return;
    if (this.completionBranchWorkRemaining(taskId)) return;

    this.waiting = this.waiting.filter(
      (w) => !(w.taskId === taskId && w.activityId === COMPLETION_ID),
    );
    this.finishCompleted();
  }

  /**
   * True if any live work for `taskId` outside `destId` can still reach `destId`
   * (directly or through a sequential chain).
   */
  private branchWorkRemaining(taskId: string, destId: string): boolean {
    const liveRoots: string[] = [];
    for (const t of this.traversals) {
      if (t.taskId !== taskId) continue;
      // Still in flight toward the join destination.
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
  private completionBranchWorkRemaining(taskId: string): boolean {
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

  private departReadyTokens(): void {
    const remaining: AtMarker[] = [];
    for (const token of this.at) {
      const actId = token.activityId;
      if (!this.graph.activities.has(actId)) continue;

      // If this activity has children, route into its entry leaves (first child for sequence, all for parallel)
      if (!isLeaf(this.graph, actId)) {
        const leaves = entryLeaves(this.graph, actId);
        for (const leaf of leaves) {
          remaining.push({
            id: this.nextMarkerId(),
            taskId: token.taskId,
            activityId: leaf,
          });
        }
        continue;
      }

      const dest = this.graph.forwards.get(actId);
      if (!dest) {
        remaining.push(token);
        continue;
      }

      // Resource gate: work only executes when an owner is assigned.
      const act = this.graph.activities.get(actId);
      if (!act?.owner) {
        remaining.push(token);
        continue;
      }

      // If joining at dest with others still pending, start traversal anyway;
      // join wait happens on arrival.
      const duration = this.sampleDuration();
      this.traversals.push({
        id: token.id,
        taskId: token.taskId,
        fromId: actId,
        toId: dest,
        startTime: this.simTime,
        duration,
      });
    }
    this.at = remaining;
  }

  private finishCompleted(): void {
    if (this.phase === "completed") return;
    this.phase = "completed";
    this.completions += 1;
    this.lastOutcome = "completed";
    this.collapseRequested = true;
    this.traversals = [];
    this.waiting = [];
    this.at = [];
  }

  private finishDiscarded(): void {
    this.phase = "discarded";
    this.discards += 1;
    this.lastOutcome = "discarded";
    this.traversals = [];
    this.waiting = [];
    this.at = [];
  }

  private hasRemainingWork(): boolean {
    return (
      this.traversals.length > 0 || this.waiting.length > 0 || this.at.length > 0
    );
  }

  private afterWorkRemoved(): void {
    if (!this.hasRemainingWork() && (this.phase === "running" || this.phase === "paused")) {
      this.finishDiscarded();
    } else {
      // Re-check joins that may now be satisfiable with fewer survivors
      const pairs = new Set(
        this.waiting.map((w) => `${w.taskId}::${w.activityId}`),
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
  tryExpand(
    leafId: string,
    mode: ExpandMode,
    newName: string,
  ): [string, string] | null {
    if (!this.canExpand(leafId, mode)) return null;
    const act = this.graph.activities.get(leafId);
    if (!act) return null;

    const primeName = defaultFirstSplitName(act.name);
    const [name1, name2]: [string, string] =
      mode === "pre" ? [newName, primeName] : [primeName, newName];

    const children = expandLeaf(this.graph, leafId, mode, name1, name2);
    if (!children) return null;
    const [id1, id2] = children;

    if (mode === "parallel") {
      this.migrateActiveForParallel(leafId, children);
    } else if (mode === "post") {
      // Transfer in-progress traversal from leafId to id1 (primeName), heading to id2 (newName)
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
      // "pre": blocked on active leaves; move any queued `at` token to the new pre-requisite (id1)
      for (const a of this.at) {
        if (a.activityId === leafId) a.activityId = id1;
      }
      if (this.phase === "running" || this.phase === "paused") {
        this.flushDepartures();
      }
    }

    return children;
  }

  trySplit(
    leafId: string,
    name1: string,
    name2: string,
  ): [string, string] | null {
    if (!this.isEditable(leafId)) return null;
    if (!isLeaf(this.graph, leafId)) return null;

    const children = splitLeaf(this.graph, leafId, name1, name2);
    if (!children) return null;
    this.migrateActiveForParallel(leafId, children);
    return children;
  }

  private migrateActiveForParallel(leafId: string, children: [string, string]): void {
    // If active leaf had in-progress traversal from it, replace with two
    // (owned children start work; unowned children sit ready / starved).
    const fromHere = this.traversals.filter((t) => t.fromId === leafId);
    if (fromHere.length && this.taskId) {
      this.traversals = this.traversals.filter((t) => t.fromId !== leafId);
      const successor = this.graph.forwards.get(children[0])!;
      for (const childId of children) {
        const child = this.graph.activities.get(childId);
        if (child?.owner) {
          this.traversals.push({
            id: this.nextMarkerId(),
            taskId: this.taskId,
            fromId: childId,
            toId: successor,
            startTime: this.simTime,
            duration: this.sampleDuration(),
          });
        } else {
          this.at.push({
            id: this.nextMarkerId(),
            taskId: this.taskId,
            activityId: childId,
          });
        }
      }
    }

    // Tokens sitting at the leaf move to both children
    const atHere = this.at.filter((a) => a.activityId === leafId);
    if (atHere.length) {
      this.at = this.at.filter((a) => a.activityId !== leafId);
      for (const token of atHere) {
        for (const childId of children) {
          this.at.push({
            id: this.nextMarkerId(),
            taskId: token.taskId,
            activityId: childId,
          });
        }
      }
      if (this.phase === "running" || this.phase === "paused") {
        this.flushDepartures();
      }
    }
  }

  canRemove(activityId: string): boolean {
    if (!this.isEditable(activityId)) return false;
    return canRemoveSubactivity(this.graph, activityId);
  }

  tryRemove(activityId: string): boolean {
    if (!this.canRemove(activityId)) return false;
    const parentId = this.graph.activities.get(activityId)?.parentId ?? null;

    const removed = removeSubactivity(this.graph, activityId);
    if (removed.size === 0) return false;

    for (const id of removed) {
      this.doneIds.delete(id);
      this.ancestorShineStart.delete(id);
    }
    if (parentId) {
      this.propagateAncestorsDone(parentId);
    }

    // Discard work originating inside the removed subtree;
    // if an outside source was heading into a removed sequential successor, retarget it to the rewired forward.
    const nextTraversals: Traversal[] = [];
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
}

/** Progress 0..1 along a traversal at simTime. */
export function traversalProgress(t: Traversal, simTime: number): number {
  if (t.duration <= 0) return 1;
  return Math.min(1, Math.max(0, (simTime - t.startTime) / t.duration));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
