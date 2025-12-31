import { fetchVisChartSnapshot } from "@/lib/labs/vischart/adapters/vischart.fetcher";
import { makeStoryboardSnapshots } from "@/lib/labs/vischart/fixtures/storyboard.frame";
import type { VisChartStatsSnapshot } from "@/lib/labs/vischart/vischart.types";

import { buildVisChartFramePayload } from "./vischart.build";
import type {
  VisChartContext,
  VisChartFramePayload,
  VisChartInflow,
} from "./vischart.types";

const DEFAULT_AUTO_REFRESH_MS = 80_000;
const STORYBOARD_QUERY_FLAG = "vischartStory";
const STORYBOARD_ENV_FLAG = "NEXT_PUBLIC_VISCHART_STORY";
const STORYBOARD_DEFAULT_INTERVAL_MS = 80_000;

let storyboardCursor = 0;

function normalizeSymbol(id: string) {
  return String(id ?? "").toUpperCase();
}

function clampInterval(ms: number | undefined) {
  if (!isFinite(Number(ms)) || Number(ms) <= 0) return DEFAULT_AUTO_REFRESH_MS;
  return Math.max(2_000, Math.floor(Number(ms)));
}

function shouldUseStoryboard(forced?: boolean) {
  if (forced) return true;

  // query param toggle for local dev: ?vischartStory=1
  if (typeof window !== "undefined") {
    const params = new URLSearchParams(window.location.search ?? "");
    if (params.get(STORYBOARD_QUERY_FLAG) === "1") return true;
  }

  // env flag for server/dev use
  if (typeof process !== "undefined") {
    if (process.env?.[STORYBOARD_ENV_FLAG] === "1") return true;
  }

  return false;
}

function makeStoryboardPayload(intervalMs?: number): VisChartFramePayload {
  const scenarios = makeStoryboardSnapshots();
  const snapshot = scenarios[storyboardCursor % scenarios.length];
  storyboardCursor = (storyboardCursor + 1) % scenarios.length;

  const preview = snapshot.previewSymbols ?? snapshot.nodes.map((n) => n.id);
  const envMs = Number(process.env?.NEXT_PUBLIC_VISCHART_STORY_MS);
  const chosenInterval =
    intervalMs != null
      ? intervalMs
      : isFinite(envMs)
      ? envMs
      : STORYBOARD_DEFAULT_INTERVAL_MS;
  const autoMs = clampInterval(chosenInterval);

  const context: VisChartContext = {
    badge: "vischart-storyboard",
    timing: {
      autoRefreshMs: autoMs,
    },
    poll: null,
    coinUniverse: snapshot.nodes.map((n) => normalizeSymbol(n.id)).sort(),
    previewSymbols: preview.map(normalizeSymbol),
  };

  const inflow: VisChartInflow = { context, snapshot };
  return buildVisChartFramePayload(inflow);
}

function makeContext(params: {
  badge: string;
  snapshot: VisChartStatsSnapshot;
  previewSymbols?: string[];
  autoRefreshMs?: number;
}): VisChartContext {
  const { badge, snapshot, previewSymbols, autoRefreshMs } = params;

  const preview = previewSymbols ?? snapshot.previewSymbols ?? [];
  const coinUniverse =
    snapshot.nodes?.map((n) => normalizeSymbol(n.id)).sort() ?? [];

  return {
    badge,
    timing: {
      autoRefreshMs: autoRefreshMs ?? DEFAULT_AUTO_REFRESH_MS,
    },
    poll: null,
    coinUniverse,
    previewSymbols: preview.map(normalizeSymbol),
  };
}

/**
 * Fetch inflow (raw snapshot) and convert it into a renderable frame+model combo.
 * Math-heavy conversions stay in /lib; core only orchestrates context + layout here.
 */
export async function fetchVisChartFrame(params: {
  badge: string;
  previewSymbols?: string[];
  autoRefreshMs?: number;
  storyboard?: boolean;
 storyboardIntervalMs?: number;
}): Promise<VisChartFramePayload> {
  if (shouldUseStoryboard(params.storyboard)) {
    return makeStoryboardPayload(params.storyboardIntervalMs);
  }

  let snapshot: VisChartStatsSnapshot | null = null;
  let metaError: string | undefined;

  try {
    snapshot = await fetchVisChartSnapshot({
      badge: params.badge,
      previewSymbols: params.previewSymbols,
    });
  } catch (err: any) {
    metaError = String(err?.message ?? err);
    snapshot = { t: Date.now(), nodes: [], edges: [], previewSymbols: [] };
  }

  // Sanitize snapshot shape so downstream never crashes.
  const safeSnapshot: VisChartStatsSnapshot = {
    ...snapshot,
    nodes: Array.isArray(snapshot?.nodes) ? snapshot!.nodes : [],
    edges: Array.isArray(snapshot?.edges) ? snapshot!.edges : [],
    previewSymbols: snapshot?.previewSymbols ?? [],
    meta: {
      ...(snapshot as any)?.meta,
      error: metaError ?? (snapshot as any)?.meta?.error,
    } as any,
  };

  const context = makeContext({
    badge: params.badge,
    snapshot: safeSnapshot,
    previewSymbols: params.previewSymbols,
    autoRefreshMs: params.autoRefreshMs,
  });

  const inflow: VisChartInflow = { context, snapshot: safeSnapshot };
  return buildVisChartFramePayload(inflow, metaError ? { badge: params.badge } : undefined);
}
