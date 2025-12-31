import { query } from "@/core/db/db_server";
import { getServerRequestContext } from "@/lib/server/request-context";
import type { SamplingMark, SamplingPoint, SamplingWindowKey } from "./types";
import { MARKER_INTERVAL_MS, MARKER_SAMPLES, WINDOW_MARKERS } from "@/lib/str-aux/types";

type PersistContext = {
  badge: string;
  userId: string | null;
};

type PendingPoint = {
  ctx: PersistContext;
  point: SamplingPoint;
};

type PendingMarker = {
  ctx: PersistContext;
  symbol: string;
  marker: SamplingMark;
};

type PendingWindow = {
  ctx: PersistContext;
  symbol: string;
  windowKey: SamplingWindowKey;
  windowStartMs: number;
  windowEndMs: number;
  markers: SamplingMark[];
};

const PERSIST_INTERVAL_MS = 5_000;
const pendingPoints = new Map<string, PendingPoint>();
const pendingMarkers = new Map<string, PendingMarker>();
const pendingWindows = new Map<string, PendingWindow>();
let persistTimer: NodeJS.Timeout | null = null;
let tablesReady = false;
let tablesPromise: Promise<void> | null = null;

declare global {
   
  var __STR_AUX_PERSIST_LOOPS__:
    | { started: boolean }
    | undefined;
}

function resolvePersistContext(): PersistContext {
  const ctx = getServerRequestContext();
  const badge = String(process.env.STR_AUX_SAMPLER_BADGE ?? "").trim() || ctx?.sessionId || "global";
  return { badge, userId: ctx?.userId ?? null };
}

export function enqueuePointPersistence(point: SamplingPoint) {
  if (!globalThis.__STR_AUX_PERSIST_LOOPS__?.started) return;
  const ctx = resolvePersistContext();
  const key = `${ctx.badge}:${point.symbol}:${point.ts}`;
  pendingPoints.set(key, { ctx, point });
  scheduleFlush();
}

export function enqueueMarkerPersistence(symbol: string, marker: SamplingMark) {
  if (!globalThis.__STR_AUX_PERSIST_LOOPS__?.started) return;
  const ctx = resolvePersistContext();
  if (marker.pointsCount < MARKER_SAMPLES) return;
  const key = `${ctx.badge}:${symbol}:${marker.startedAt}`;
  pendingMarkers.set(key, { ctx, symbol, marker });
  scheduleFlush();
}

export function enqueueWindowPersistence(input: {
  symbol: string;
  windowKey: SamplingWindowKey;
  windowStartMs: number;
  windowEndMs: number;
  markers: SamplingMark[];
}) {
  if (!globalThis.__STR_AUX_PERSIST_LOOPS__?.started) return;
  const ctx = resolvePersistContext();
  if (input.markers.length < WINDOW_MARKERS) return;
  const key = `${ctx.badge}:${input.symbol}:${input.windowStartMs}`;
  pendingWindows.set(key, { ctx, ...input });
  scheduleFlush();
}

export function startPersistenceLoop() {
  if (globalThis.__STR_AUX_PERSIST_LOOPS__?.started) return;
  globalThis.__STR_AUX_PERSIST_LOOPS__ = { started: true };
  scheduleFlush();
}

function scheduleFlush() {
  if (!persistTimer) {
    persistTimer = setTimeout(flushPending, PERSIST_INTERVAL_MS);
  }
}

async function flushPending() {
  persistTimer = null;
  if (!pendingPoints.size && !pendingMarkers.size && !pendingWindows.size) return;
  await ensureTables();

  const points = Array.from(pendingPoints.values());
  pendingPoints.clear();
  const markers = Array.from(pendingMarkers.values());
  pendingMarkers.clear();
  const windows = Array.from(pendingWindows.values());
  pendingWindows.clear();

  for (const item of points) {
    try {
      await persistPoint(item);
    } catch (err) {
      console.warn("[str-aux sampler] point persist failed", item.point.symbol, err);
    }
  }

  for (const item of markers) {
    try {
      await persistMarker(item);
    } catch (err) {
      console.warn("[str-aux sampler] marker persist failed", item.symbol, err);
    }
  }

  for (const item of windows) {
    try {
      await persistWindow(item);
    } catch (err) {
      console.warn("[str-aux sampler] window persist failed", item.symbol, err);
    }
  }
}

async function ensureTables() {
  if (tablesReady) return;
  if (!tablesPromise) {
    tablesPromise = (async () => {
      await query("CREATE SCHEMA IF NOT EXISTS str_aux");
      await query(`
        CREATE TABLE IF NOT EXISTS str_aux.points_10s (
          badge text NOT NULL,
          symbol text NOT NULL,
          ts timestamptz NOT NULL,
          user_id uuid,
          point jsonb NOT NULL,
          created_at timestamptz NOT NULL DEFAULT now(),
          PRIMARY KEY (badge, symbol, ts)
        )
      `);
      await query(`
        CREATE TABLE IF NOT EXISTS str_aux.markers_80s (
          badge text NOT NULL,
          symbol text NOT NULL,
          marker_start timestamptz NOT NULL,
          marker_end timestamptz NOT NULL,
          user_id uuid,
          points jsonb NOT NULL,
          points_count int NOT NULL,
          created_at timestamptz NOT NULL DEFAULT now(),
          PRIMARY KEY (badge, symbol, marker_start)
        )
      `);
      await query(`
        CREATE TABLE IF NOT EXISTS str_aux.windows_40m (
          badge text NOT NULL,
          symbol text NOT NULL,
          window_label text NOT NULL,
          window_start timestamptz NOT NULL,
          window_end timestamptz NOT NULL,
          user_id uuid,
          markers jsonb NOT NULL,
          markers_count int NOT NULL,
          created_at timestamptz NOT NULL DEFAULT now(),
          PRIMARY KEY (badge, symbol, window_label, window_start)
        )
      `);
      await query(`
        CREATE INDEX IF NOT EXISTS ix_points_10s_recent
        ON str_aux.points_10s (symbol, ts DESC)
      `);
      await query(`
        CREATE INDEX IF NOT EXISTS ix_markers_80s_recent
        ON str_aux.markers_80s (symbol, marker_start DESC)
      `);
      await query(`
        CREATE INDEX IF NOT EXISTS ix_windows_40m_recent
        ON str_aux.windows_40m (symbol, window_label, window_start DESC)
      `);
    })()
      .then(() => {
        tablesReady = true;
      })
      .catch((err) => {
        tablesPromise = null;
        throw err;
      });
  }
  await tablesPromise;
}

async function persistPoint(item: PendingPoint) {
  const { ctx, point } = item;
  const payload = {
    symbol: point.symbol,
    ts: point.ts,
    mid: point.mid,
    bestBid: point.bestBid,
    bestAsk: point.bestAsk,
    spread: point.spread,
    bidVolume: point.bidVolume,
    askVolume: point.askVolume,
    book: point.book,
    bucketStart: point.bucketStart,
    bucketEnd: point.bucketEnd,
  };
  await query(
    `
      INSERT INTO str_aux.points_10s
        (badge, symbol, ts, user_id, point)
      VALUES ($1,$2,to_timestamp($3/1000.0),$4,$5::jsonb)
      ON CONFLICT (badge, symbol, ts)
      DO UPDATE SET point = EXCLUDED.point, user_id = EXCLUDED.user_id, created_at = now()
    `,
    [ctx.badge, point.symbol, point.ts, ctx.userId, JSON.stringify(payload)],
  );
}

async function persistMarker(item: PendingMarker) {
  const { ctx, symbol, marker } = item;
  const points = marker.points.map((pt) => ({
    symbol: pt.symbol,
    ts: pt.ts,
    mid: pt.mid,
    bestBid: pt.bestBid,
    bestAsk: pt.bestAsk,
    spread: pt.spread,
    bidVolume: pt.bidVolume,
    askVolume: pt.askVolume,
    book: pt.book,
    bucketStart: pt.bucketStart,
    bucketEnd: pt.bucketEnd,
  }));
  await query(
    `
      INSERT INTO str_aux.markers_80s
        (badge, symbol, marker_start, marker_end, user_id, points, points_count)
      VALUES ($1,$2,to_timestamp($3/1000.0),to_timestamp($4/1000.0),$5,$6::jsonb,$7)
      ON CONFLICT (badge, symbol, marker_start)
      DO UPDATE SET points = EXCLUDED.points, points_count = EXCLUDED.points_count, user_id = EXCLUDED.user_id, created_at = now()
    `,
    [
      ctx.badge,
      symbol,
      marker.startedAt,
      marker.closedAt,
      ctx.userId,
      JSON.stringify(points),
      marker.pointsCount,
    ],
  );
}

async function persistWindow(item: PendingWindow) {
  const { ctx, symbol, windowKey, windowStartMs, windowEndMs, markers } = item;
  const markerRefs = markers.map((mark) => ({
    markerStart: mark.startedAt,
    markerEnd: mark.closedAt,
    pointsCount: mark.pointsCount,
  }));
  await query(
    `
      INSERT INTO str_aux.windows_40m
        (badge, symbol, window_label, window_start, window_end, user_id, markers, markers_count)
      VALUES ($1,$2,$3,to_timestamp($4/1000.0),to_timestamp($5/1000.0),$6,$7::jsonb,$8)
      ON CONFLICT (badge, symbol, window_label, window_start)
      DO UPDATE SET markers = EXCLUDED.markers, markers_count = EXCLUDED.markers_count, user_id = EXCLUDED.user_id, created_at = now()
    `,
    [
      ctx.badge,
      symbol,
      windowKey,
      windowStartMs,
      windowEndMs,
      ctx.userId,
      JSON.stringify(markerRefs),
      markers.length,
    ],
  );
}

export function isMarkerGap(prev: SamplingMark, next: SamplingMark) {
  const gapMs = next.startedAt - prev.closedAt;
  return gapMs > MARKER_INTERVAL_MS * 1.5;
}
