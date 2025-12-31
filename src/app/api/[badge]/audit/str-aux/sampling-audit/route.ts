import { NextResponse } from "next/server";
import { resolveBadgeRequestContext } from "@/app/(server)/auth/session";
import { setRequestContext } from "@/lib/server/request-context";
import { sql } from "@/core/db/db";
import { MARKER_SAMPLES } from "@/lib/str-aux/types";

type SamplingWindowKey = "30m" | "1h" | "3h";

type LedgerRow = {
  symbol: string | null;
  marker_start: string | null;
  marker_end: string | null;
  points_count: number | null;
  created_at: string | null;
};

type SamplingAudit = {
  ok: true;
  window: SamplingWindowKey;
  summary: {
    firstSampleTs: string | null;
    lastSampleTs: string | null;
    lastWindowUpdateTs: string | null;
    expectedSamples: number;
    actualSamples: number;
    coveragePct: number;
    lagMs: number | null;
  };
  binning: {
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
      sampleTs: string | null;
      bidsCount: number | null;
      asksCount: number | null;
      bytes: number | null;
    }>;
  };
  ledger: Array<{
    symbol: string | null;
    sampleTs: string | null;
    lastTickTs: string | null;
    producedRows: number | null;
    driftMs: number | null;
    jitterMs: number | null;
    status: string;
    lastError: string | null;
    cycleId: string | null;
    markerId: string | null;
    bytesProcessed: number | null;
    rowsProcessed: number | null;
    updatedAt: string | null;
  }>;
  marker: {
    markerId: string | null;
    cycleId: string | null;
    startTs: string | null;
    lastUpdateTs: string | null;
    symbols: string[];
    rowsProcessed: number | null;
    bytesProcessed: number | null;
  };
};

const POINT_SECONDS = 10;

const WINDOW_SECONDS: Record<SamplingWindowKey, number> = {
  "30m": 40 * 60,
  "1h": 60 * 60,
  "3h": 3 * 60 * 60,
};

function parseWindow(value: string | null): SamplingWindowKey {
  const v = (value ?? "").toLowerCase();
  return v === "1h" || v === "3h" ? (v as SamplingWindowKey) : "30m";
}

async function fetchLedger(windowKey: SamplingWindowKey, badge: string, userId: string | null): Promise<LedgerRow[]> {
  const exists = await sql<{ present: boolean }>`
    SELECT to_regclass('str_aux.markers_80s') IS NOT NULL AS present
  `;
  if (!exists[0]?.present) return [];

  return sql<LedgerRow>`
    SELECT symbol,
           marker_start,
           marker_end,
           points_count,
           created_at
      FROM str_aux.markers_80s
     WHERE badge = ${badge}
       AND (${userId}::uuid IS NULL OR user_id = ${userId}::uuid OR user_id IS NULL)
     ORDER BY marker_start DESC NULLS LAST, created_at DESC
     LIMIT 8
  `;
}

async function fetchPointRows(windowKey: SamplingWindowKey, badge: string, userId: string | null) {
  const exists = await sql<{ present: boolean }>`
    SELECT to_regclass('str_aux.points_10s') IS NOT NULL AS present
  `;
  if (!exists[0]?.present) return [];

  return sql<{
    symbol: string | null;
    sample_ts: string | null;
    bids_count: number | null;
    asks_count: number | null;
    bytes: number | null;
  }>`
    SELECT
      symbol,
      ts AS sample_ts,
      CASE
        WHEN jsonb_typeof(point->'book'->'bids') = 'array'
          THEN jsonb_array_length(point->'book'->'bids')
        ELSE NULL
      END AS bids_count,
      CASE
        WHEN jsonb_typeof(point->'book'->'asks') = 'array'
          THEN jsonb_array_length(point->'book'->'asks')
        ELSE NULL
      END AS asks_count,
      octet_length(point::text) AS bytes
    FROM str_aux.points_10s
    WHERE badge = ${badge}
      AND ts >= now() - (${WINDOW_SECONDS[windowKey]}::text || ' seconds')::interval
      AND (${userId}::uuid IS NULL OR user_id = ${userId}::uuid OR user_id IS NULL)
    ORDER BY ts DESC
    LIMIT 8
  `;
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
  const windowSeconds = WINDOW_SECONDS[windowKey];

  await setRequestContext({
    userId,
    sessionId: badge,
    badgeParam: params?.badge ?? null,
    path: url.pathname,
    resolvedFromSessionMap: (resolved.session as any)?.resolvedFromSessionMap ?? false,
  });

  const pointsPresent = await sql<{ present: boolean }>`
    SELECT to_regclass('str_aux.points_10s') IS NOT NULL AS present
  `;

  const sampleAgg = pointsPresent[0]?.present
    ? (
        await sql<{
          first_ts: string | null;
          last_ts: string | null;
          samples: number | null;
        }>`
          SELECT
            MIN(ts) AS first_ts,
            MAX(ts) AS last_ts,
            COUNT(*)::bigint AS samples
          FROM str_aux.points_10s
          WHERE badge = ${badge}
            AND ts >= now() - (${windowSeconds}::text || ' seconds')::interval
            AND (${userId}::uuid IS NULL OR user_id = ${userId}::uuid OR user_id IS NULL)
        `
      )[0]
    : { first_ts: null, last_ts: null, samples: 0 };

  const modelAgg = pointsPresent[0]?.present
    ? (
        await sql<{
          first_ts: string | null;
          last_ts: string | null;
          samples: number | null;
          avg_bids: number | null;
          avg_asks: number | null;
          avg_bytes: number | null;
        }>`
          SELECT
            MIN(ts) AS first_ts,
            MAX(ts) AS last_ts,
            COUNT(*)::bigint AS samples,
            AVG(
              CASE
                WHEN jsonb_typeof(point->'book'->'bids') = 'array'
                  THEN jsonb_array_length(point->'book'->'bids')
                ELSE NULL
              END
            )::numeric AS avg_bids,
            AVG(
              CASE
                WHEN jsonb_typeof(point->'book'->'asks') = 'array'
                  THEN jsonb_array_length(point->'book'->'asks')
                ELSE NULL
              END
            )::numeric AS avg_asks,
            AVG(octet_length(point::text))::numeric AS avg_bytes
          FROM str_aux.points_10s
          WHERE badge = ${badge}
            AND ts >= now() - (${windowSeconds}::text || ' seconds')::interval
            AND (${userId}::uuid IS NULL OR user_id = ${userId}::uuid OR user_id IS NULL)
        `
      )[0]
    : { first_ts: null, last_ts: null, samples: 0, avg_bids: null, avg_asks: null, avg_bytes: null };

  const windowsPresent = await sql<{ present: boolean }>`
    SELECT to_regclass('str_aux.windows_40m') IS NOT NULL AS present
  `;

  const windowAgg = windowsPresent[0]?.present
    ? (
        await sql<{
          last_window_start: string | null;
          last_window_update: string | null;
          markers: number | null;
        }>`
          SELECT
            MAX(window_start) AS last_window_start,
            MAX(created_at) AS last_window_update,
            SUM(markers_count)::bigint AS markers
          FROM str_aux.windows_40m
          WHERE badge = ${badge}
            AND window_label = ${windowKey}
            AND (${userId}::uuid IS NULL OR user_id = ${userId}::uuid OR user_id IS NULL)
        `
      )[0]
    : { last_window_start: null, last_window_update: null, markers: null };

  const ledgerRows = await fetchLedger(windowKey, badge, userId);
  const binningRows = await fetchPointRows(windowKey, badge, userId);

  const expectedSamples = Math.round(windowSeconds / POINT_SECONDS);
  const actualSamples = Number(sampleAgg?.samples ?? 0);
  const coveragePct = expectedSamples > 0 ? Math.max(0, Math.min(100, (actualSamples / expectedSamples) * 100)) : 0;

  const nowMs = Date.now();
  const lastSampleTsMs = sampleAgg?.last_ts ? new Date(sampleAgg.last_ts).getTime() : null;
  const lagMs = lastSampleTsMs ? Math.max(0, nowMs - lastSampleTsMs) : null;
  const modelSamples = Number(modelAgg?.samples ?? 0);
  const modelCoveragePct = expectedSamples > 0 ? Math.max(0, Math.min(100, (modelSamples / expectedSamples) * 100)) : 0;
  const lastModelTsMs = modelAgg?.last_ts ? new Date(modelAgg.last_ts).getTime() : null;
  const modelLagMs = lastModelTsMs ? Math.max(0, nowMs - lastModelTsMs) : null;

  const ledger = ledgerRows.map((row) => {
    const markerId = row.marker_start ? `${row.symbol ?? "sym"}:${row.marker_start}` : null;
    return {
      symbol: row.symbol,
      sampleTs: row.marker_start,
      lastTickTs: row.marker_end,
      producedRows: row.points_count ?? null,
      driftMs: null,
      jitterMs: null,
      status: row.points_count === MARKER_SAMPLES ? "OK" : "GAP",
      lastError: null,
      cycleId: null,
      markerId,
      bytesProcessed: null,
      rowsProcessed: row.points_count ?? null,
      updatedAt: row.created_at,
    };
  });

  const symbols = Array.from(new Set(ledger.map((l) => l.symbol).filter(Boolean))) as string[];

  const marker = {
    markerId: ledger[0]?.markerId ?? (windowAgg?.last_window_start ? `win:${windowAgg.last_window_start}` : null),
    cycleId: null,
    startTs: windowAgg?.last_window_start ?? sampleAgg?.first_ts ?? null,
    lastUpdateTs: windowAgg?.last_window_update ?? sampleAgg?.last_ts ?? null,
    symbols,
    rowsProcessed: windowAgg?.markers ?? ledger[0]?.rowsProcessed ?? null,
    bytesProcessed: null,
  };

  const body: SamplingAudit = {
    ok: true,
    window: windowKey,
    summary: {
      firstSampleTs: sampleAgg?.first_ts ?? null,
      lastSampleTs: sampleAgg?.last_ts ?? null,
      lastWindowUpdateTs: windowAgg?.last_window_update ?? null,
      expectedSamples,
      actualSamples,
      coveragePct,
      lagMs,
    },
    binning: {
      summary: {
        firstSampleTs: modelAgg?.first_ts ?? null,
        lastSampleTs: modelAgg?.last_ts ?? null,
        expectedSamples,
        actualSamples: modelSamples,
        coveragePct: modelCoveragePct,
        lagMs: modelLagMs,
        avgBids: modelAgg?.avg_bids ?? null,
        avgAsks: modelAgg?.avg_asks ?? null,
        avgBytes: modelAgg?.avg_bytes ?? null,
      },
      rows: binningRows.map((row) => ({
        symbol: row.symbol,
        sampleTs: row.sample_ts,
        bidsCount: row.bids_count,
        asksCount: row.asks_count,
        bytes: row.bytes,
      })),
    },
    ledger,
    marker,
  };

  return NextResponse.json(body, { status: 200 });
}
