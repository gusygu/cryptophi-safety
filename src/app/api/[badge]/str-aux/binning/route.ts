import { NextResponse } from "next/server";
import { resolveBadgeRequestContext } from "@/app/(server)/auth/session";
import { setRequestContext } from "@/lib/server/request-context";
import { getEffectiveSettings } from "@/lib/settings/server";
import { usdtLegsFromCoins } from "@/lib/markets/pairs";
import { ensureSamplingRuntime } from "@/core/features/str-aux/sampling/runtime";
import { getSamplingStore, type SamplingWindowKey } from "@/core/features/str-aux/sampling";

type BinningHealthResponse = {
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
    avgBids: number | null;
    avgAsks: number | null;
    avgBytes: number | null;
  };
  rows: Array<{
    symbol: string | null;
    ts: string | null;
    bidsCount: number | null;
    asksCount: number | null;
    bytes: number | null;
  }>;
};

const WINDOW_SECONDS: Record<SamplingWindowKey, number> = {
  "40m": 40 * 60,
  "1h": 60 * 60,
  "3h": 3 * 60 * 60,
};

function parseWindow(value: string | null): SamplingWindowKey {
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
  const windowKey = parseWindow(url.searchParams.get("window"));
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

  ensureSamplingRuntime();
  const sampler = getSamplingStore();
  const windowCfg = sampler.config.windows[windowKey];
  const durationMs = windowCfg?.durationMs ?? 0;
  const expectedSamples = durationMs
    ? Math.round(durationMs / sampler.config.pointIntervalMs)
    : 0;

  const points = symbol ? sampler.getPoints(symbol, windowKey) : [];
  const actualSamples = points.length;
  const firstSampleTs = points[0]?.ts ?? null;
  const lastSampleTs = points[actualSamples - 1]?.ts ?? null;
  const coveragePct = expectedSamples > 0
    ? Math.max(0, Math.min(100, (actualSamples / expectedSamples) * 100))
    : 0;

  const lagMs = lastSampleTs ? Math.max(0, Date.now() - lastSampleTs) : null;

  let avgBids: number | null = null;
  let avgAsks: number | null = null;
  let avgBytes: number | null = null;
  if (points.length) {
    let bidsSum = 0;
    let asksSum = 0;
    let bytesSum = 0;
    for (const point of points) {
      const bids = point.book?.bids?.length ?? 0;
      const asks = point.book?.asks?.length ?? 0;
      bidsSum += bids;
      asksSum += asks;
      bytesSum += Buffer.byteLength(JSON.stringify(point.book ?? {}), "utf8");
    }
    avgBids = bidsSum / points.length;
    avgAsks = asksSum / points.length;
    avgBytes = bytesSum / points.length;
  }

  const rows = points
    .slice(-limit)
    .reverse()
    .map((point) => {
      const bidsCount = point.book?.bids?.length ?? null;
      const asksCount = point.book?.asks?.length ?? null;
      const bytes = Buffer.byteLength(JSON.stringify(point.book ?? {}), "utf8");
      return {
        symbol: point.symbol ?? symbol ?? null,
        ts: toIso(point.ts),
        bidsCount,
        asksCount,
        bytes,
      };
    });

  const body: BinningHealthResponse = {
    ok: true,
    window: windowKey,
    symbol: symbol || null,
    summary: {
      firstSampleTs: toIso(firstSampleTs),
      lastSampleTs: toIso(lastSampleTs),
      expectedSamples,
      actualSamples,
      coveragePct,
      lagMs,
      avgBids,
      avgAsks,
      avgBytes,
    },
    rows,
  };

  return NextResponse.json(body, { status: 200 });
}
