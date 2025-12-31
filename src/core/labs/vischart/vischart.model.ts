import { normalizeToSum } from "@/lib/labs/vischart/adapters/constant.adapter";
import { convertVisChartStatsToFrame } from "@/lib/labs/vischart/converters/vischart.converter";
import { VISCHART_DIMENSIONS } from "@/lib/labs/vischart/fixtures/dimensions.frame";
import type {
  VisChartEdgeInput,
  VisChartFrame,
  VisChartNodeInput,
  VisChartStatsSnapshot,
} from "@/lib/labs/vischart/vischart.types";

import type {
  Vec3,
  VisChartFramePayload,
  VisChartInflow,
  VisChartModel,
} from "./vischart.types";

type EnrichedNodeInput = VisChartNodeInput & {
  walletFrac?: number;
  color?: string;
};

function normalizeSymbol(id: string) {
  return String(id ?? "").toUpperCase();
}

function fallbackPosition(index: number, total: number): Vec3 {
  const radius = VISCHART_DIMENSIONS.layout.radius;
  const zAmp = VISCHART_DIMENSIONS.layout.zAmplitude;
  const angle = total ? (index / Math.max(total, 1)) * Math.PI * 2 : 0;
  const jitter = (index % 3) * 0.04;

  return [
    Math.cos(angle) * radius + jitter,
    Math.sin(angle) * radius - jitter,
    Math.sin(angle * 1.618) * zAmp,
  ];
}

function enrichNodes(nodes: VisChartNodeInput[]) {
  const uppercase = nodes.map((node) => ({
    ...node,
    id: normalizeSymbol(node.id),
  }));

  const weights = uppercase.map((n) => {
    const wallet = n.wallet;
    if (!wallet) return 0;

    const v =
      wallet.valueUsd ??
      wallet.balance ??
      // legacy fields
      (wallet as any)?.amount ??
      (wallet as any)?.frac ??
      0;

    return typeof v === "number" && isFinite(v) ? Math.max(0, v) : 0;
  });

  const walletFractions = normalizeToSum(weights);

  const list: EnrichedNodeInput[] = uppercase.map((node, i) => ({
    ...node,
    walletFrac: walletFractions[i],
  }));

  return { list, walletFractions };
}

function buildEdgeModels(
  edges: VisChartEdgeInput[],
  nodeSet: Set<string>,
  previewSet: Set<string>
) {
  return edges
    .map((edge) => {
      const from = normalizeSymbol(edge.from);
      const to = normalizeSymbol(edge.to);
      if (!from || !to) return null;
      if (!nodeSet.has(from) || !nodeSet.has(to)) return null;

      return {
        key: `${from}->${to}`,
        tag: {
          from,
          to,
          isPreviewEdge:
            previewSet.size > 0 && previewSet.has(from) && previewSet.has(to),
        },
        raw: {
          amp: edge.amp,
          vSwap: edge.vSwap,
        },
      };
    })
    .filter(Boolean) as VisChartModel["edges"];
}

export function buildVisChartModel(inflow: VisChartInflow): VisChartModel {
  const snapshotNodes = inflow.snapshot?.nodes ?? [];
  const snapshotEdges = inflow.snapshot?.edges ?? [];

  const previewSymbols = inflow.context.previewSymbols ?? inflow.snapshot?.previewSymbols ?? [];
  const previewSet = new Set(previewSymbols.map(normalizeSymbol));

  const sortedSnapshotNodes = [...snapshotNodes].sort((a, b) =>
    normalizeSymbol(a.id).localeCompare(normalizeSymbol(b.id))
  );
  const { list: enrichedNodes } = enrichNodes(sortedSnapshotNodes);

  const nodes: VisChartModel["nodes"] = enrichedNodes.map((node, idx) => ({
    id: node.id,
    tag: {
      symbol: node.id,
      universeIndex: idx,
      isPreview: previewSet.has(node.id),
    },
    position: node.position ?? fallbackPosition(idx, enrichedNodes.length),
    raw: node,
  }));

  const nodeSet = new Set(nodes.map((n) => n.id));
  const edges = buildEdgeModels(snapshotEdges, nodeSet, previewSet);

  const normalizedSnapshot: VisChartStatsSnapshot = {
    ...inflow.snapshot,
    nodes: nodes.map((node, idx) => ({
      ...(enrichedNodes[idx] ?? { id: node.id }),
      id: node.id,
      position: node.position,
    })),
    edges: edges.map((edge) => ({
      from: edge.tag.from,
      to: edge.tag.to,
      amp: edge.raw.amp,
      vSwap: edge.raw.vSwap,
    })),
  };

  const coinUniverse = (
    inflow.context.coinUniverse?.length
      ? inflow.context.coinUniverse.map(normalizeSymbol)
      : nodes.map((n) => n.id)
  )
    .filter(Boolean)
    .sort();

  return {
    context: { ...inflow.context, coinUniverse },
    nodes,
    edges,
    snapshot: normalizedSnapshot,
  };
}

export function modelToFrame(model: VisChartModel): VisChartFrame {
  const frame = convertVisChartStatsToFrame(model.snapshot);
  const nodes = frame.nodes.map((node, idx) => ({
    ...node,
    position: node.position ?? model.nodes[idx]?.position ?? ([0, 0, 0] as Vec3),
  }));

  const edges = frame.edges.map((edge) => {
    const color = (edge as any).color ?? "#9ca3af";
    return { ...edge, color };
  });

  return {
    ...frame,
    nodes,
    edges,
  } as VisChartFrame;
}

/**
 * Legacy builder (kept for backward compatibility). Prefer buildVisChartFramePayload
 * from vischart.build.ts to avoid export conflicts.
 */
export function buildVisChartFramePayloadLegacy(
  inflow: VisChartInflow
): VisChartFramePayload {
  const model = buildVisChartModel(inflow);
  const frame = modelToFrame(model);

  return {
    frame,
    context: model.context,
    model,
  };
}
