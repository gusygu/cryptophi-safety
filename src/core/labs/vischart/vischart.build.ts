import { buildVisChartSemanticFrame } from "@/lib/labs/vischart/vischart.semantic";
import type {
  VisChartFrame,
  VisChartStatsSnapshot,
} from "@/lib/labs/vischart/vischart.types";

import {
  buildVisChartModel,
  modelToFrame as legacyModelToFrame,
} from "./vischart.model";
import type {
  Vec3,
  VisChartFramePayload,
  VisChartInflow,
  VisChartModel,
  VisChartContext,
} from "./vischart.types";

export type BuildVisChartFrameOpts = {
  maxNodes?: number;
  maxEdges?: number;
  badge?: string;
  autoRefreshMs?: number;
  previewSymbols?: string[];
  context?: VisChartContext;
  useLegacyModelToFrame?: boolean;
};

function normalizeSymbol(id: string) {
  return String(id ?? "").toUpperCase();
}

function defaultContext(
  snapshot: VisChartStatsSnapshot,
  opts?: BuildVisChartFrameOpts
): VisChartContext {
  const preview = opts?.previewSymbols ?? snapshot.previewSymbols ?? [];
  const coinUniverse =
    snapshot.nodes?.map((n) => normalizeSymbol(n.id)).sort() ?? [];

  return {
    badge: opts?.badge ?? "vischart-build",
    timing: {
      autoRefreshMs: opts?.autoRefreshMs ?? 80_000,
    },
    poll: null,
    coinUniverse,
    previewSymbols: preview.map(normalizeSymbol),
  };
}

function finalizeFrame(
  model: VisChartModel,
  rawFrame: VisChartFrame,
  opts?: BuildVisChartFrameOpts
): VisChartFrame {
  const nodeLimit = Number.isFinite(opts?.maxNodes ?? NaN)
    ? Number(opts?.maxNodes)
    : Infinity;
  const edgeLimit = Number.isFinite(opts?.maxEdges ?? NaN)
    ? Number(opts?.maxEdges)
    : Infinity;

  const positionMap = new Map<string, Vec3>(
    model.nodes.map((n) => [normalizeSymbol(n.id), n.position])
  );

  const sortedNodes = [...rawFrame.nodes]
    .map((node) => {
      const id = normalizeSymbol(node.id);
      const position =
        node.position ?? positionMap.get(id) ?? ([0, 0, 0] as Vec3);
      return { ...node, id, position };
    })
    .sort((a, b) => a.id.localeCompare(b.id));

  const nodes =
    nodeLimit === Infinity ? sortedNodes : sortedNodes.slice(0, nodeLimit);
  const nodeSet = new Set(nodes.map((n) => n.id));

  const sortedEdges = [...rawFrame.edges]
    .filter(
      (edge) =>
        nodeSet.has(normalizeSymbol(edge.from)) &&
        nodeSet.has(normalizeSymbol(edge.to))
    )
    .map((edge) => {
      const from = normalizeSymbol(edge.from);
      const to = normalizeSymbol(edge.to);
      const color =
        (edge as any).reactiveColor ||
        (edge as any).color ||
        (edge as any).colour ||
        "#1E5BFF";
      return { ...edge, from, to, color };
    })
    .sort((a, b) => {
      const af = normalizeSymbol(a.from);
      const bf = normalizeSymbol(b.from);
      if (af !== bf) return af.localeCompare(bf);
      return normalizeSymbol(a.to).localeCompare(normalizeSymbol(b.to));
    });

  const edges =
    edgeLimit === Infinity ? sortedEdges : sortedEdges.slice(0, edgeLimit);

  return {
    ...rawFrame,
    nodes,
    edges,
  };
}

/**
 * Build a render-ready VisChart frame from an inflow (context + snapshot).
 * Keeps converters in /lib while applying core constraints (limits, sorting, positions).
 */
export function buildVisChartFrameFromInflow(
  inflow: VisChartInflow,
  opts?: BuildVisChartFrameOpts
): VisChartFramePayload {
  // Guard against missing snapshot shape
  const safeInflow: VisChartInflow = {
    context: inflow.context,
    snapshot: {
      t: inflow.snapshot?.t,
      nodes: inflow.snapshot?.nodes ?? [],
      edges: inflow.snapshot?.edges ?? [],
      previewSymbols: inflow.snapshot?.previewSymbols ?? [],
    },
  };

  const model = buildVisChartModel(safeInflow);

  const semantic = buildVisChartSemanticFrame(model.snapshot, {
    badge: model.context.badge,
  });

  const rawFrame: VisChartFrame = {
    nodes: semantic.nodes.map((n) => ({
      id: n.id,
      position: n.position,
      size: n.radius,
      color: n.color,
    })),
    edges: semantic.edges.map((e) => ({
      from: e.from,
      to: e.to,
      width: e.width,
      color: e.color,
    })),
    t: semantic.meta.t,
  };

  const frame = finalizeFrame(model, rawFrame, opts);

  return {
    frame,
    context: model.context,
    model,
  };
}

/**
 * Canonical single-call builder from a snapshot.
 * Creates a minimal context, builds the model, runs lab converters, finalizes.
 */
export function buildVisChartFramePayload(
  snapshot: VisChartStatsSnapshot,
  opts?: BuildVisChartFrameOpts
): VisChartFramePayload {
  const context = opts?.context ?? defaultContext(snapshot, opts);
  const inflow: VisChartInflow = { context, snapshot };

  return buildVisChartFrameFromInflow(inflow, opts);
}
