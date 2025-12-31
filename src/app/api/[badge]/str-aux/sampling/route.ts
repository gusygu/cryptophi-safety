import { NextResponse } from "next/server";
import { resolveBadgeRequestContext } from "@/app/(server)/auth/session";
import { setRequestContext } from "@/lib/server/request-context";
import { getEffectiveSettings } from "@/lib/settings/server";
import { usdtLegsFromCoins } from "@/lib/markets/pairs";
import { ensureSamplingRuntime } from "@/core/features/str-aux/sampling/runtime";
import { getSamplingStore, type SamplingWindowKey } from "@/core/features/str-aux/sampling";

type SamplingHealthResponse = {
  ok: true;
  window: SamplingWindowKey;
  symbol: string | null;
  summary: {
    firstSampleTs: string | null;
    lastSampleTs: string | null;
    expectedSamples: number;
    actualSamples: number;
    coveragePct: number;
    lagMs: number | null;
  };
  rows: Array<{
    symbol: string | null;
    ts: string | null;
    bucketCount: number | null;
    spreadAvg: number | null;
    midMin: number | null;
    midMax: number | null;
    liquidityImbalance: number | null;
  }>;
  windows: Record<SamplingWindowKey, { size: number; capacity: number }>;
};

function parseWindowKey(value: string | null): SamplingWindowKey {
  const v = (value ?? "").toLowerCase();
  return v === "1h" || v === "3h" ? (v as SamplingWindowKey) : "40m";
}

function parseLimit(value: string | null): number {
  const n = Number(value ?? "8");
  if (!Number.isFinite(n) || n <= 0) return 8;
  return Math.min(200, Math.floor(n));
}

function normalizeSymbol(value: string | null): string {
  const raw = String(value ?? "").trim().toUpperCase();
  if (!raw) return "";
  return /^[A-Z0-9]{5,20}$/.test(raw) ? raw : "";
}

function toIso(ts: number | null | undefined): string | null {
  if (!Number.isFinite(ts as number)) return null;
  return new Date(ts as number).toISOString();
}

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

  const badge = resolved.badge;
  const userId = resolved.session.userId;
  const url = new URL(req.url);
  const windowKey = parseWindowKey(url.searchParams.get("window"));
  const limit = parseLimit(url.searchParams.get("limit"));
  let symbol = normalizeSymbol(url.searchParams.get("symbol"));

  await setRequestContext({
    userId,
    sessionId: badge,
    badgeParam: params?.badge ?? null,
    path: url.pathname,
    resolvedFromSessionMap: (resolved.session as any)?.resolvedFromSessionMap ?? false,
  });

  if (!symbol) {
    const settings = await getEffectiveSettings({ userId, badge });
    const defaults = usdtLegsFromCoins(settings.coinUniverse ?? []);
    symbol = defaults[0] ?? "";
  }

  if (!symbol) {
    const empty: SamplingHealthResponse = {
      ok: true,
      window: windowKey,
      symbol: null,
      summary: {
        firstSampleTs: null,
        lastSampleTs: null,
        expectedSamples: 0,
        actualSamples: 0,
        coveragePct: 0,
        lagMs: null,
      },
      rows: [],
      windows: {
        "40m": { size: 0, capacity: 0 },
        "1h": { size: 0, capacity: 0 },
        "3h": { size: 0, capacity: 0 },
      },
    };
    return NextResponse.json(empty, { status: 200 });
  }

  ensureSamplingRuntime();
  const sampler = getSamplingStore();
  const snapshot = sampler.snapshot(symbol);
  const windowCfg = sampler.config.windows[windowKey];
  const durationMs = windowCfg?.durationMs ?? 0;
  const expectedSamples = durationMs
    ? Math.round(durationMs / sampler.config.pointIntervalMs)
    : 0;

  const points = sampler.getPoints(symbol, windowKey);
  const actualSamples = points.length;
  const firstSampleTs = points[0]?.ts ?? null;
  const lastSampleTs = points[actualSamples - 1]?.ts ?? null;
  const coveragePct = expectedSamples > 0
    ? Math.max(0, Math.min(100, (actualSamples / expectedSamples) * 100))
    : 0;
  const lagMs = lastSampleTs ? Math.max(0, Date.now() - lastSampleTs) : null;

  const rows = points
    .slice(-limit)
    .reverse()
    .map((point) => ({
      symbol: point.symbol ?? symbol,
      ts: toIso(point.ts),
      bucketCount: point.bucketMeta?.bucketCount ?? null,
      spreadAvg: point.bucketMeta?.spreadAvg ?? null,
      midMin: point.bucketMeta?.midMin ?? null,
      midMax: point.bucketMeta?.midMax ?? null,
      liquidityImbalance: point.bucketMeta?.liquidityImbalance ?? null,
    }));

  const body: SamplingHealthResponse = {
    ok: true,
    window: windowKey,
    symbol,
    summary: {
      firstSampleTs: toIso(firstSampleTs),
      lastSampleTs: toIso(lastSampleTs),
      expectedSamples,
      actualSamples,
      coveragePct,
      lagMs,
    },
    rows,
    windows: {
      "40m": {
        size: snapshot.windows["40m"].size,
        capacity: snapshot.windows["40m"].capacity,
      },
      "1h": {
        size: snapshot.windows["1h"].size,
        capacity: snapshot.windows["1h"].capacity,
      },
      "3h": {
        size: snapshot.windows["3h"].size,
        capacity: snapshot.windows["3h"].capacity,
      },
    },
  };

  return NextResponse.json(body, { status: 200 });
}
