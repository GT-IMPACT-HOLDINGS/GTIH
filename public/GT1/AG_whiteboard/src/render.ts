import { ExpandMode } from "./model.js";
import { GraphLayout } from "./layout.js";
import {
  ANCESTOR_SHINE_MS,
  GraphSimulation,
  traversalProgress,
} from "./simulation.js";

export function ensureSvgDefs(svg: SVGSVGElement): void {
  if (svg.querySelector("#ag-arrow")) return;
  const defs = document.createElementNS("http://www.w3.org/2000/svg", "defs");
  defs.innerHTML = `
    <marker id="ag-arrow" viewBox="0 0 10 10" refX="8" refY="5"
      markerWidth="7" markerHeight="7" orient="auto-start-reverse">
      <path d="M 0 0 L 10 5 L 0 10 z" fill="#6c757d" />
    </marker>`;
  svg.appendChild(defs);
}

export function renderGraph(
  svg: SVGSVGElement,
  layout: GraphLayout,
  sim: GraphSimulation,
  onExpand: (activityId: string, mode: ExpandMode) => void,
  onRemove: (activityId: string) => void,
  onAssignOwner: (activityId: string, droppedOwner?: string) => void,
): void {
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

  // Keep clipPaths in defs for rounded work fills
  let defs = svg.querySelector("defs");
  if (!defs) {
    ensureSvgDefs(svg);
    defs = svg.querySelector("defs");
  }
  defs?.querySelectorAll("[data-ag-clip]").forEach((n) => n.remove());

  const parentLayer = el(svg, "g", { class: "ag-parent-edges" });
  for (const e of layout.parentEdges) {
    el(parentLayer, "path", {
      class: "ag-parent-edge",
      d: e.d ?? `M ${e.x1} ${e.y1} L ${e.x2} ${e.y2}`,
      fill: "none",
    });
  }

  const edgeLayer = el(svg, "g", { class: "ag-edges" });
  for (const seg of layout.flowSegments) {
    el(edgeLayer, "path", {
      class: seg.arrow ? "ag-edge" : "ag-edge ag-edge-feeder",
      d: seg.d,
    });
  }

  const maxOrder = layout.nodes.reduce(
    (m, n) => (n.isCompletion ? m : Math.max(m, n.order)),
    1,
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
        ry: "8",
      });
    }

    const waiting = waitingIds.has(n.id);
    const starved = starvedIds.has(n.id);
    const done = doneIds.has(n.id);
    const shineStart = snap.ancestorShineStart.get(n.id);
    const shineElapsed = shineStart !== undefined ? Math.max(0, now - shineStart) : -1;
    const shining = shineElapsed >= 0 && shineElapsed < ANCESTOR_SHINE_MS;
    const progress = workProgress.get(n.id) ?? 0;
    const owner = n.isCompletion ? null : (sim.graph.activities.get(n.id)?.owner ?? null);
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
        shining,
      ),
      transform: `translate(${n.x},${n.y})`,
      "data-id": n.id,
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
        ev.preventDefault();
        g.classList.remove("ag-drop-target");
        const dropped = ev.dataTransfer?.getData("text/plain")?.trim();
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
        n.isCompletion ? 2 : orderStrokeWidth(n.order, maxOrder),
      ),
    });

    const fillGroup = el(g, "g", {
      class: "ag-work-fill-layer",
      "clip-path": `url(#${clipId})`,
    });
    el(fillGroup, "rect", {
      class: "ag-work-fill",
      "data-activity-id": n.id,
      x: "0",
      y: "0",
      width: String(done ? n.w : owner ? n.w * progress : 0),
      height: String(n.h),
    });

    if (shining) {
      drawSparkleShine(g, n.w, n.h, clipId, shineElapsed);
    }

    const titleY = n.isCompletion ? "22" : owner ? "24" : "31";
    const title = el(g, "text", {
      class: "name",
      x: String(n.w / 2),
      y: titleY,
      "text-anchor": "middle",
    });
    title.textContent = truncate(n.name, n.isCompletion ? 12 : 16);

    if (!n.isCompletion && owner) {
      const ownerLabel = el(g, "text", {
        class: "owner",
        x: String(n.w / 2),
        y: "42",
        "text-anchor": "middle",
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
          () => onExpand(n.id, "pre"),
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
          () => onExpand(n.id, "post"),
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
          () => onExpand(n.id, "parallel"),
        );
      }

      if (sim.canRemove(n.id)) {
        drawCtrlButton(
          g,
          n.w - 20,
          4,
          16,
          16,
          "×",
          "ag-ctrl-btn ag-ctrl-remove",
          "Remove activity",
          () => onRemove(n.id),
        );
      }
    }
  }
}

function drawCtrlButton(
  parent: SVGElement,
  x: number,
  y: number,
  w: number,
  h: number,
  glyph: string,
  cls: string,
  tooltip: string,
  onClick: () => void,
): void {
  const btn = el(parent, "g", {
    class: cls,
    transform: `translate(${x},${y})`,
    role: "button",
    "aria-label": tooltip,
  });
  const t = el(btn, "title", {});
  t.textContent = tooltip;

  el(btn, "rect", {
    class: "ag-ctrl-box",
    width: String(w),
    height: String(h),
    rx: "3",
    ry: "3",
  });
  const label = el(btn, "text", {
    class: "ag-ctrl-glyph",
    x: String(w / 2),
    y: String(h / 2 + 1),
    "text-anchor": "middle",
    "dominant-baseline": "central",
  });
  label.textContent = glyph;

  btn.addEventListener("click", (ev) => {
    ev.stopPropagation();
    onClick();
  });
}

/**
 * Update left→right gray work fills without rebuilding nodes/buttons.
 */
export function paintMarkers(
  svg: SVGSVGElement,
  layout: GraphLayout,
  sim: GraphSimulation,
): void {
  const snap = sim.snapshot();
  const workProgress = workProgressByActivity(sim);
  const waitingIds = new Set(snap.waiting.map((w) => w.activityId));
  const now = performance.now();

  for (const n of layout.nodes) {
    const fill = svg.querySelector(
      `.ag-work-fill[data-activity-id="${cssAttr(n.id)}"]`,
    ) as SVGRectElement | null;
    if (!fill) continue;
    const done = snap.doneIds.has(n.id);
    const progress = workProgress.get(n.id) ?? 0;
    const owner = n.isCompletion
      ? true
      : !!(sim.graph.activities.get(n.id)?.owner);
    const working = !done && owner && progress > 0 && progress < 1;
    fill.setAttribute("width", String(done ? n.w : owner ? n.w * progress : 0));

    const shineStart = snap.ancestorShineStart.get(n.id);
    const shining =
      shineStart !== undefined && now - shineStart < ANCESTOR_SHINE_MS;

    const g = svg.querySelector(`.ag-node[data-id="${cssAttr(n.id)}"]`);
    if (g) {
      g.classList.toggle("working", working);
      g.classList.toggle("waiting", waitingIds.has(n.id));
      g.classList.toggle("active", !done && owner && snap.activeSourceIds.has(n.id));
      g.classList.toggle("starved", snap.starvedIds.has(n.id));
      g.classList.toggle("done", done);
      g.classList.toggle("shining", shining);
      if (!shining) {
        g.querySelector(".ag-sparkle-layer")?.remove();
      }
    }
  }
}

/** 2-second sparkling star shine overlay for newly completed ancestor nodes. */
function drawSparkleShine(
  parent: SVGElement,
  w: number,
  h: number,
  clipId: string,
  elapsedMs: number,
): void {
  const layer = el(parent, "g", { class: "ag-sparkle-layer" });

  // Soft golden-white sheen pulse inside the rounded box
  const sheenClip = el(layer, "g", { "clip-path": `url(#${clipId})` });
  el(sheenClip, "rect", {
    class: "ag-shine-glow",
    x: "0",
    y: "0",
    width: String(w),
    height: String(h),
    style: `animation-delay: -${elapsedMs}ms`,
  });

  // 4-point sparkling stars distributed around the node
  const stars: Array<{ x: number; y: number; s: number; delay: number }> = [
    { x: 10, y: 6, s: 1.0, delay: 0 },
    { x: w - 12, y: 8, s: 1.15, delay: 220 },
    { x: w * 0.5, y: 2, s: 0.9, delay: 420 },
    { x: 16, y: h - 6, s: 0.85, delay: 620 },
    { x: w - 16, y: h - 7, s: 1.05, delay: 340 },
    { x: w * 0.72, y: h * 0.45, s: 0.8, delay: 520 },
  ];

  for (const st of stars) {
    const sg = el(layer, "g", {
      transform: `translate(${st.x},${st.y})`,
    });
    const d = st.delay - elapsedMs;
    el(sg, "path", {
      class: "ag-sparkle-star",
      d: "M 0 -7 L 1.8 -1.8 L 7 0 L 1.8 1.8 L 0 7 L -1.8 1.8 L -7 0 L -1.8 -1.8 Z",
      style: `--sparkle-scale: ${st.s}; animation-delay: ${d}ms`,
    });
  }
}

function workProgressByActivity(sim: GraphSimulation): Map<string, number> {
  const snap = sim.snapshot();
  const map = new Map<string, number>();
  for (const t of snap.traversals) {
    const p = traversalProgress(t, snap.simTime);
    const prev = map.get(t.fromId) ?? 0;
    map.set(t.fromId, Math.max(prev, p));
  }
  return map;
}

function nodeClass(
  id: string,
  editable: Set<string>,
  active: Set<string>,
  frozen: boolean,
  isCompletion?: boolean,
  waiting?: boolean,
  working?: boolean,
  owned?: boolean,
  starved?: boolean,
  done?: boolean,
  shining?: boolean,
): string {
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

/**
 * Order-1 stroke width scales with how many order levels exist in the graph;
 * deeper orders step down evenly toward a fixed minimum.
 */
function orderStrokeWidth(order: number, maxOrder: number): number {
  const minStroke = 1.2;
  const step = 0.9;
  const levels = Math.max(1, maxOrder);
  const o = Math.min(Math.max(1, order), levels);
  const order1 = minStroke + (levels - 1) * step;
  return Math.max(minStroke, order1 - (o - 1) * step);
}

function truncate(s: string, n: number): string {
  return s.length <= n ? s : s.slice(0, n - 1) + "…";
}

function cssSafe(id: string): string {
  return id.replace(/[^a-zA-Z0-9_-]/g, "_");
}

function cssAttr(id: string): string {
  return id.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function el<K extends keyof SVGElementTagNameMap>(
  parent: SVGElement,
  tag: K,
  attrs: Record<string, string>,
): SVGElementTagNameMap[K] {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  parent.appendChild(node);
  return node;
}
