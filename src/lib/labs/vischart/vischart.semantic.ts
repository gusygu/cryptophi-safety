import type { Vec3, VisChartEdge, VisChartFrame, VisChartNode, VisChartStatsSnapshot } from "./vischart.types";
import { convertVisChartStatsToFrame } from "./converters/vischart.converter";

export type VisChartSemanticNode = {
  id: string;
  position: Vec3;
  radius: number;
  color: string;
  opacity: number;
  visible: boolean;
};

export type VisChartSemanticEdge = {
  from: string;
  to: string;
  width: number;
  color: string;
  opacity: number;
  visible: boolean;
};

export type VisChartSemanticFrame = {
  meta: {
    badge?: string;
    t?: number;
    cycle?: number;
    error?: string;
  };
  nodes: VisChartSemanticNode[];
  edges: VisChartSemanticEdge[];
  camera: {
    position: Vec3;
    target: Vec3;
  };
  animation?: Record<string, unknown>;
};

function fallbackPosition(idx: number, total: number): Vec3 {
  if (total <= 0) return [0, 0, 0];
  const angle = (idx / Math.max(1, total)) * Math.PI * 2;
  const r = 2.4;
  const jitter = (idx % 3) * 0.05;
  return [
    Math.cos(angle) * r + jitter,
    Math.sin(angle) * r - jitter,
    Math.sin(angle * 1.618) * 0.6,
  ];
}

function toSemanticNodes(frame: VisChartFrame): VisChartSemanticNode[] {
  const neutralColor = "#9ca3af";
  return frame.nodes.map((n, idx) => {
    const radius = Number.isFinite((n as any).radius)
      ? (n as any).radius
      : Number.isFinite((n as any).size)
      ? (n as any).size
      : 0.15;
    const position = (n.position as Vec3) ?? fallbackPosition(idx, frame.nodes.length);
    return {
      id: n.id,
      position,
      radius,
      color: (n as any).color ?? neutralColor,
      opacity: 1,
      visible: true,
    };
  });
}

function toSemanticEdges(frame: VisChartFrame): VisChartSemanticEdge[] {
  const neutralColor = "#1E5BFF";
  return frame.edges.map((e) => ({
    from: e.from,
    to: e.to,
    width: Number.isFinite((e as any).width) ? (e as any).width : 0.8,
    color:
      (e as any).reactiveColor ??
      (e as any).color ??
      (e as any).colour ??
      neutralColor,
    opacity: 1,
    visible: true,
  }));
}

export function buildVisChartSemanticFrame(
  snapshot: VisChartStatsSnapshot,
  opts: { badge?: string } = {}
): VisChartSemanticFrame {
  const meta = {
    badge: opts.badge,
    t: snapshot.t,
  };

  if (!Array.isArray(snapshot.nodes) || !snapshot.nodes.length) {
    return {
      meta: { ...meta, error: "no nodes in snapshot" },
      nodes: [],
      edges: [],
      camera: { position: [0, 0, 8], target: [0, 0, 0] },
    };
  }

  const frame = convertVisChartStatsToFrame(snapshot);

  const semanticNodes = toSemanticNodes(frame);
  const semanticEdges = toSemanticEdges(frame);

  return {
    meta,
    nodes: semanticNodes,
    edges: semanticEdges,
    camera: { position: [0, 0, 8], target: [0, 0, 0] },
  };
}
