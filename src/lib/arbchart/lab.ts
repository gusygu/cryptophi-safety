import type { ArbChartResult } from "@/core/features/arb/engine";
import {
  orderSymbolsClustered,
  orderSymbolsDistributive,
  orderSymbolsPathGreedy,
  reorderMatrix,
  type OrderMode,
} from "@/lib/arbchart/ordering";

export type OrderedArbChart = {
  orderMode: OrderMode;
  orderedSymbols: string[];
  orderedCoinIndex: Record<string, number>;
  orderedMatricesByKind: Record<string, number[][]>;
  orderedPlan: ArbChartResult["plan"];
};

export type ScorePlanPayload = {
  orderMode: OrderMode;
  coins: string[];
  coinIndex: Record<string, number>;
  plan: ArbChartResult["plan"];
};

export type OrderingPlanPayload = ScorePlanPayload & {
  matricesByKind: Record<string, number[][]>;
  orderedSymbols: string[];
};

export function buildOrderedArbChart(
  result: ArbChartResult,
  orderMode: OrderMode
): OrderedArbChart {
  const matrixForOrdering = result.matricesByKind[result.selectedMatrixKind] ?? [];
  const orderedSymbols = orderSymbols(orderMode, result.coins, matrixForOrdering);
  const orderedCoinIndex = Object.fromEntries(orderedSymbols.map((c, i) => [c, i]));
  const orderedMatricesByKind = reorderMatricesByKind(
    result.coins,
    result.matricesByKind,
    orderedSymbols
  );
  const orderedPlan = reorderPlanWeights(result.coins, orderedSymbols, result.plan);

  return { orderMode, orderedSymbols, orderedCoinIndex, orderedMatricesByKind, orderedPlan };
}

export function buildScorePlanPayload(
  result: ArbChartResult,
  orderMode: OrderMode
): ScorePlanPayload {
  const ordered = buildOrderedArbChart(result, orderMode);
  return {
    orderMode: ordered.orderMode,
    coins: ordered.orderedSymbols,
    coinIndex: ordered.orderedCoinIndex,
    plan: ordered.orderedPlan,
  };
}

export function buildOrderingPlanPayload(
  result: ArbChartResult,
  orderMode: OrderMode
): OrderingPlanPayload {
  const ordered = buildOrderedArbChart(result, orderMode);
  return {
    orderMode: ordered.orderMode,
    orderedSymbols: ordered.orderedSymbols,
    coins: ordered.orderedSymbols,
    coinIndex: ordered.orderedCoinIndex,
    matricesByKind: ordered.orderedMatricesByKind,
    plan: ordered.orderedPlan,
  };
}

function orderSymbols(
  mode: OrderMode,
  symbols: readonly string[],
  matrix: number[][]
): string[] {
  switch (mode) {
    case "path_greedy":
      return orderSymbolsPathGreedy(symbols, matrix);
    case "clustered":
      return orderSymbolsClustered(symbols, matrix);
    case "distributive":
    default:
      return orderSymbolsDistributive(symbols, matrix);
  }
}

function reorderMatricesByKind(
  symbols: readonly string[],
  matricesByKind: Record<string, number[][]>,
  orderedSymbols: readonly string[]
) {
  const out: Record<string, number[][]> = {};
  for (const [kind, matrix] of Object.entries(matricesByKind)) {
    out[kind] = reorderMatrix(symbols, matrix, orderedSymbols);
  }
  return out;
}

function reorderVector(
  symbols: readonly string[],
  vector: number[],
  orderedSymbols: readonly string[]
): number[] {
  const index = new Map<string, number>();
  for (let i = 0; i < symbols.length; i++) {
    index.set(symbols[i]!, i);
  }
  return orderedSymbols.map((symbol) => vector[index.get(symbol) ?? -1] ?? 0);
}

function reorderPlanWeights(
  symbols: readonly string[],
  orderedSymbols: readonly string[],
  plan: ArbChartResult["plan"]
): ArbChartResult["plan"] {
  return {
    ...plan,
    weights: {
      before: reorderVector(symbols, plan.weights.before, orderedSymbols),
      target: reorderVector(symbols, plan.weights.target, orderedSymbols),
      after: reorderVector(symbols, plan.weights.after, orderedSymbols),
    },
    distribution: {
      ...plan.distribution,
      DI: reorderVector(symbols, plan.distribution.DI, orderedSymbols),
    },
  };
}
