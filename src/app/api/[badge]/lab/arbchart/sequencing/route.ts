import { NextResponse } from "next/server";
import { resolveBadgeRequestContext } from "@/app/(server)/auth/session";
import { withDbContext } from "@/core/db/pool_server";
import { buildArbChartState } from "@/core/labs/arbchart/service";
import type { BeamRoute } from "@/core/features/arb/beam_routes";

type SequencingResponse = {
  ok: true;
  coins: string[];
  coinUniverse: string[];
  coinIndex: Record<string, number>;
  availableMatrixKinds: string[];
  selectedMatrixKind: string;
  matrixSource: "session" | "global";
  routesByOrigin: Record<string, BeamRoute[]>;
  rankedRoutes: BeamRoute[];
  diagnostics?: {
    availableMatrixKinds: string[];
    selectedMatrixKind: string;
    matrixDensity: number;
    sampleEdges: Array<{ from: string; to: string; value: number }>;
    matrixSource: "session" | "global";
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
  const selectedMatrix = result.matricesByKind[result.selectedMatrixKind] ?? [];
  const diagnostics =
    result.plan.rankedRoutes.length === 0
      ? buildDiagnostics(result.coins, selectedMatrix, result, payload.matrixSource)
      : undefined;
  const body: SequencingResponse = {
    ok: true,
    coins: result.coins,
    coinUniverse: result.coinUniverse,
    coinIndex: result.coinIndex,
    availableMatrixKinds: result.availableMatrixKinds,
    selectedMatrixKind: result.selectedMatrixKind,
    matrixSource: payload.matrixSource,
    routesByOrigin: result.routesByOrigin,
    rankedRoutes: result.plan.rankedRoutes,
    diagnostics,
  };

  return NextResponse.json(body, { headers: { "cache-control": "no-store" } });
}

function buildDiagnostics(
  coins: string[],
  matrix: number[][],
  result: Pick<
    SequencingResponse,
    "availableMatrixKinds" | "selectedMatrixKind"
  >,
  matrixSource: "session" | "global"
): SequencingResponse["diagnostics"] {
  const sampleEdges: Array<{ from: string; to: string; value: number }> = [];
  let nonZeroCount = 0;
  for (let i = 0; i < coins.length; i += 1) {
    const row = matrix[i] ?? [];
    for (let j = 0; j < coins.length; j += 1) {
      if (i === j) continue;
      const value = Number(row[j]);
      if (!Number.isFinite(value) || value === 0) continue;
      nonZeroCount += 1;
      sampleEdges.push({ from: coins[i]!, to: coins[j]!, value });
    }
  }
  sampleEdges.sort((a, b) => {
    if (b.value !== a.value) return b.value - a.value;
    const pairA = `${a.from}/${a.to}`;
    const pairB = `${b.from}/${b.to}`;
    return pairA.localeCompare(pairB);
  });

  return {
    availableMatrixKinds: result.availableMatrixKinds,
    selectedMatrixKind: result.selectedMatrixKind,
    matrixDensity: nonZeroCount,
    sampleEdges: sampleEdges.slice(0, 5),
    matrixSource,
  };
}
