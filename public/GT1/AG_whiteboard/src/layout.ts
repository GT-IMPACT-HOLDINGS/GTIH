import {
  ActivityGraph,
  COMPLETION_ID,
  activityOrder,
  childrenOf,
  isLeaf,
  spineActivities,
} from "./model.js";

export interface NodeLayout {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  name: string;
  order: number;
  isCompletion?: boolean;
}

export interface Point {
  x: number;
  y: number;
}

export interface EdgeLayout {
  fromId: string;
  toId: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** Orthogonal polyline waypoints (for markers + path). */
  points?: Point[];
  /** Optional SVG path. */
  d?: string;
  /** When false, draw without arrowhead (feeder into a join). */
  hasArrow?: boolean;
}

export interface FlowSegment {
  d: string;
  arrow: boolean;
}

export interface GraphLayout {
  width: number;
  height: number;
  nodes: NodeLayout[];
  /** Logical forward edges (one per from→to). */
  edges: EdgeLayout[];
  /** Drawn flow geometry: feeders + joined trunks. */
  flowSegments: FlowSegment[];
  /** Parentage edges from ancestor → child (dotted). */
  parentEdges: EdgeLayout[];
  nodeMap: Map<string, NodeLayout>;
}

const NODE_W = 140;
const NODE_H = 54;
const MIN_ORDER1_GAP = 72;
const SEQ_GAP = 68;
const ROW_GAP = 36;
const PAD = 48;
/** Horizontal run from join knee into the destination node. */
const JOIN_GAP = 34;
/** Extra space so the flow knee sits clearly to the right of every source + right '+' tab. */
const KNEE_CLEARANCE = 28;
const CHILD_INDENT = 24;

interface SubtreeBox {
  maxRight: number;
  maxBottom: number;
}

export function layoutGraph(graph: ActivityGraph): GraphLayout {
  const spine = spineActivities(graph);
  const nodes: NodeLayout[] = [];
  const nodeMap = new Map<string, NodeLayout>();

  // Place each order-1 stage far enough right that flow knees for its
  // order-2+ leaves stay to the right of those leaves before the next stage.
  let nextX = PAD;
  for (const stage of spine) {
    const box = placeSubtree(graph, stage.id, nextX, PAD, nodes, nodeMap);
    nextX = Math.max(
      nextX + NODE_W + MIN_ORDER1_GAP,
      box.maxRight + JOIN_GAP + KNEE_CLEARANCE,
    );
  }

  const completion: NodeLayout = {
    id: COMPLETION_ID,
    x: nextX,
    y: PAD,
    w: NODE_W * 0.75,
    h: NODE_H * 0.7,
    name: "Complete",
    order: 0,
    isCompletion: true,
  };
  nodes.push(completion);
  nodeMap.set(COMPLETION_ID, completion);

  const byDest = new Map<string, string[]>();
  for (const [fromId, toId] of graph.forwards) {
    if (!nodeMap.has(fromId) || !nodeMap.has(toId)) continue;
    const list = byDest.get(toId) ?? [];
    list.push(fromId);
    byDest.set(toId, list);
  }

  const edges: EdgeLayout[] = [];
  const flowSegments: FlowSegment[] = [];

  for (const [toId, fromIds] of byDest) {
    const dest = nodeMap.get(toId)!;
    const joinY = dest.y + dest.h / 2;
    const trunkEnd = { x: dest.x, y: joinY };

    // Knee must sit to the right of every feeder source (esp. order 2+).
    let maxSourceRight = 0;
    for (const fromId of fromIds) {
      const src = nodeMap.get(fromId)!;
      maxSourceRight = Math.max(maxSourceRight, src.x + src.w);
    }
    const joinX =
      dest.x - JOIN_GAP >= maxSourceRight + KNEE_CLEARANCE
        ? dest.x - JOIN_GAP
        : maxSourceRight + KNEE_CLEARANCE;
    const join = { x: joinX, y: joinY };

    for (const fromId of fromIds) {
      const src = nodeMap.get(fromId)!;
      const start = { x: src.x + src.w, y: src.y + src.h / 2 };
      const feeder: Point[] = [
        start,
        { x: joinX, y: start.y },
        join,
      ];
      const full: Point[] = [...feeder, trunkEnd];
      edges.push({
        fromId,
        toId,
        x1: start.x,
        y1: start.y,
        x2: trunkEnd.x,
        y2: trunkEnd.y,
        points: full,
        d: pointsToPath(full),
        hasArrow: fromIds.length === 1,
      });
      if (fromIds.length > 1) {
        flowSegments.push({ d: pointsToPath(feeder), arrow: false });
      }
    }

    if (fromIds.length === 1) {
      const only = edges[edges.length - 1];
      flowSegments.push({ d: only.d!, arrow: true });
    } else {
      flowSegments.push({
        d: pointsToPath([join, trunkEnd]),
        arrow: true,
      });
    }
  }

  const parentEdges: EdgeLayout[] = [];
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
    const points: Point[] = [
      { x: x1, y: y1 },
      { x: x1, y: railY },
      { x: kneeX, y: railY },
      { x: kneeX, y: y2 },
      { x: x2, y: y2 },
    ];
    parentEdges.push({
      fromId: act.parentId,
      toId: act.id,
      x1,
      y1,
      x2,
      y2,
      points,
      d: pointsToPath(points),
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
    nodeMap,
  };
}

function pointsToPath(points: Point[]): string {
  if (points.length === 0) return "";
  const [first, ...rest] = points;
  return (
    `M ${first.x} ${first.y}` + rest.map((p) => ` L ${p.x} ${p.y}`).join("")
  );
}

function placeSubtree(
  graph: ActivityGraph,
  id: string,
  x: number,
  y: number,
  nodes: NodeLayout[],
  nodeMap: Map<string, NodeLayout>,
): SubtreeBox {
  const act = graph.activities.get(id);
  if (!act) return { maxRight: x, maxBottom: y };

  const kids = childrenOf(graph, id);
  const node: NodeLayout = {
    id,
    x,
    y,
    w: NODE_W,
    h: NODE_H,
    name: act.name,
    order: activityOrder(graph, id),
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

  // Parallel children stack vertically under their parent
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

/** Sample a point along an edge polyline (or legacy quadratic). */
export function pointOnEdge(
  edge: EdgeLayout,
  t: number,
): { x: number; y: number } {
  const tt = Math.min(1, Math.max(0, t));
  if (edge.points && edge.points.length >= 2) {
    return pointOnPolyline(edge.points, tt);
  }
  const mx = (edge.x1 + edge.x2) / 2;
  const my = (edge.y1 + edge.y2) / 2 - 12;
  const u = 1 - tt;
  return {
    x: u * u * edge.x1 + 2 * u * tt * mx + tt * tt * edge.x2,
    y: u * u * edge.y1 + 2 * u * tt * my + tt * tt * edge.y2,
  };
}

function pointOnPolyline(points: Point[], t: number): Point {
  let total = 0;
  const segLens: number[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const dx = points[i + 1].x - points[i].x;
    const dy = points[i + 1].y - points[i].y;
    const len = Math.hypot(dx, dy);
    segLens.push(len);
    total += len;
  }
  if (total <= 0) return { ...points[0] };
  let dist = t * total;
  for (let i = 0; i < segLens.length; i++) {
    const len = segLens[i];
    if (dist <= len || i === segLens.length - 1) {
      const u = len <= 0 ? 0 : Math.min(1, dist / len);
      return {
        x: points[i].x + (points[i + 1].x - points[i].x) * u,
        y: points[i].y + (points[i + 1].y - points[i].y) * u,
      };
    }
    dist -= len;
  }
  return { ...points[points.length - 1] };
}

export { NODE_W, NODE_H, isLeaf };
