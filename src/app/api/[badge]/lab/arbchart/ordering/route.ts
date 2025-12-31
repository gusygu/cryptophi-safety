import { NextResponse } from "next/server";
import { resolveBadgeRequestContext } from "@/app/(server)/auth/session";
import { withDbContext } from "@/core/db/pool_server";
import { buildArbChartState } from "@/core/labs/arbchart/service";
import type { OrderMode } from "@/lib/arbchart/ordering";
import { buildOrderingPlanPayload } from "@/lib/arbchart/lab";

type OrderingResponse = {
  ok: true;
  orderMode: OrderMode;
  matrixSource: "session" | "global";
  orderedSymbols: string[];
  coins: string[];
  coinIndex: Record<string, number>;
  availableMatrixKinds: string[];
  selectedMatrixKind: string;
  matricesByKind: Record<string, number[][]>;
  plan: {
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
  const matrixKind = (url.searchParams.get("matrixKind") ?? "").toLowerCase() || undefined;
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
        matrixKind,
        maxHops: steps,
      }),
  );

  const result = payload.run;
  const ordered = buildOrderingPlanPayload(result, orderMode);

  const body: OrderingResponse = {
    ok: true,
    orderMode: ordered.orderMode,
    matrixSource: payload.matrixSource,
    orderedSymbols: ordered.orderedSymbols,
    coins: ordered.coins,
    coinIndex: ordered.coinIndex,
    availableMatrixKinds: result.availableMatrixKinds,
    selectedMatrixKind: result.selectedMatrixKind,
    matricesByKind: ordered.matricesByKind,
    plan: ordered.plan,
  };

  return NextResponse.json(body, { headers: { "cache-control": "no-store" } });
}
