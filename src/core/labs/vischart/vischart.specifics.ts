import type { VisChartEdgeInput } from "@/lib/labs/vischart/vischart.types";

import type {
  VisChartModel,
  VisChartSpecifics,
  VisChartSymbol,
} from "./vischart.types";

export type VisChartSelection =
  | { kind: "node"; id: VisChartSymbol }
  | { kind: "edge"; from: VisChartSymbol; to: VisChartSymbol }
  | null;

function normalizeSymbol(id: VisChartSymbol) {
  return String(id ?? "").toUpperCase();
}

function sameEdge(a: VisChartEdgeInput, from: string, to: string) {
  return (
    normalizeSymbol(a.from) === normalizeSymbol(from) &&
    normalizeSymbol(a.to) === normalizeSymbol(to)
  );
}

export function resolveVisChartSpecifics(
  model: VisChartModel,
  selection: VisChartSelection
): VisChartSpecifics {
  if (!selection) return null;

  if (selection.kind === "node") {
    const symbol = normalizeSymbol(selection.id);
    const node = model.snapshot.nodes.find(
      (n) => normalizeSymbol(n.id) === symbol
    );
    if (!node) return null;

    return {
      kind: "node",
      symbol,
      wallet: node.wallet,
      inflation: node.inflation,
    };
  }

  const from = normalizeSymbol(selection.from);
  const to = normalizeSymbol(selection.to);
  const edge = model.snapshot.edges.find((e) => sameEdge(e, from, to));
  if (!edge) return null;

  return {
    kind: "edge",
    from,
    to,
    amp: edge.amp,
    vSwap: edge.vSwap,
    raw: {
      ...edge,
      from: edge.from,
      to: edge.to,
      amp: edge.amp,
      vSwap: edge.vSwap,
    },
  };
}
