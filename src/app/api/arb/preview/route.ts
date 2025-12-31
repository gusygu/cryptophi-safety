import { NextResponse } from "next/server";
import { resolveBadgeRequestContext } from "@/app/(server)/auth/session";
import { withDbContext } from "@/core/db/pool_server";
import { buildArbChartState } from "@/core/labs/arbchart/service";
import type { BeamRoute } from "@/core/features/arb/beam_routes";
import {
  orderSymbolsClustered,
  orderSymbolsDistributive,
  orderSymbolsPathGreedy,
  reorderMatrix,
  type OrderMode,
} from "@/lib/arbchart/ordering";

type ArbPreviewResponse = {
  ok: true;
  coins: string[];
  coinUniverse: string[];
  coinIndex: Record<string, number>;
  availableMatrixKinds: string[];
  selectedMatrixKind: string;
  matricesByKind: Record<string, number[][]>;
  plan: {
    rankedRoutes: BeamRoute[];
    weights: {
      before: number[];
      target: number[];
      after: number[];
    };
    distribution: {
      DI: number[];
      DI_global: number;
    };
    concentrationReport: {
      topHalfSum: number;
      maxCoinShare: number;
      ok: boolean;
    };
  };
  wWallet: number[];
  wRef: number[];
  DI: number[];
  routesByOrigin: Record<string, BeamRoute[]>;
};

export async function GET(
  req: Request,
  context: { params: { badge?: string } } | { params: Promise<{ badge?: string }> },
) {
  const params =
    typeof (context as any)?.params?.then === "function"
      ? await (context as { params: Promise<{ badge?: string }> }).params
      : (context as { params: { badge?: string } }).params;
  const resolved = await resolveBadgeRequestContext(req as any, params);
  if (!resolved.ok) return NextResponse.json(resolved.body, { status: resolved.status });

  const url = new URL(req.url);
  const steps = Math.max(1, Math.min(6, Number(url.searchParams.get("steps") ?? "3")));
  const requestedKind = (url.searchParams.get("matrixKind") ?? "").toLowerCase();
  const requestedOrder = (url.searchParams.get("orderMode") ?? "distributive").toLowerCase();
  const orderMode: OrderMode =
    requestedOrder === "path_greedy" || requestedOrder === "clustered"
      ? (requestedOrder as OrderMode)
      : "distributive";

  const payload = await withDbContext(
    {
      userId: resolved.session.userId,
      sessionId: resolved.badge,
      isAdmin: resolved.session.isAdmin,
      path: url.pathname,
      badgeParam: params?.badge ?? null,
      resolvedFromSessionMap: (resolved.session as any)?.resolvedFromSessionMap ?? false,
    },
    async (client) =>
      buildArbChartState({
        client,
        userId: resolved.session.userId,
        badge: resolved.badge,
        matrixKind: requestedKind || undefined,
        maxHops: steps,
      }),
  );

  const engineResult = payload.run;
  const coins = engineResult.coins;
  const coinIndex = engineResult.coinIndex;

  const matrixForOrdering =
    engineResult.matricesByKind[engineResult.selectedMatrixKind] ?? [];
  const orderedCoins = orderSymbols(orderMode, coins, matrixForOrdering);
  const orderedCoinIndex = Object.fromEntries(orderedCoins.map((c, i) => [c, i]));
  const reorderedMatrices = reorderMatricesByKind(
    coins,
    engineResult.matricesByKind,
    orderedCoins
  );
  const reorderedPlan = reorderPlanWeights(coins, orderedCoins, engineResult.plan);

  const body: ArbPreviewResponse = {
    ok: true,
    coins: orderedCoins,
    coinUniverse: orderedCoins,
    coinIndex: orderedCoinIndex,
    availableMatrixKinds: engineResult.availableMatrixKinds,
    selectedMatrixKind: engineResult.selectedMatrixKind,
    matricesByKind: reorderedMatrices,
    plan: reorderedPlan,
    wWallet: reorderVector(coins, engineResult.wWallet, orderedCoins),
    wRef: reorderVector(coins, engineResult.wRef, orderedCoins),
    DI: reorderVector(coins, engineResult.DI, orderedCoins),
    routesByOrigin: engineResult.routesByOrigin,
  };

  return NextResponse.json(body, { headers: { "cache-control": "no-store" } });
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
  plan: ArbPreviewResponse["plan"]
): ArbPreviewResponse["plan"] {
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
