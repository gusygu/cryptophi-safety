// src/core/labs/vischart/converters/nodes.convert.ts

import { VISCHART_DIMENSIONS } from "../fixtures/dimensions.frame";
import { normalizeToSum, radiusFromAreaFraction } from "../adapters/constant.adapter";
import type { VisChartBuild } from "../vischart.types";

export const NODE_NEUTRAL_COLOR = "#9ca3af";

export function normalizeWalletValues(values: number[]) {
  const safe = values.map((v) => (Number.isFinite(v) && v > 0 ? v : 0));
  const normalized = normalizeToSum(safe);
  const total = safe.reduce((a, b) => a + b, 0);
  return { normalized, total };
}

export function nodeSizeFromWalletShare(
  share: number,
  dimensions: typeof VISCHART_DIMENSIONS.node
) {
  const fraction = Number.isFinite(share) ? Math.max(0, share) : 0;
  return radiusFromAreaFraction({
    fraction,
    totalRadius: dimensions.totalRadius,
    minRadius: dimensions.minRadius,
  });
}

export function buildVisChartCoins(params: {
  coinUniverse: string[];
  walletShares: number[];
  dimensions: typeof VISCHART_DIMENSIONS.node;
}): VisChartBuild["coins"] {
  const { coinUniverse, walletShares, dimensions } = params;
  return coinUniverse.map((symbol, idx) => {
    const walletValue = walletShares[idx] ?? 0;
    return {
      symbol,
      walletValue,
      nodeSize: nodeSizeFromWalletShare(walletValue, dimensions),
    };
  });
}
