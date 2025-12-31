import { NextResponse } from "next/server";
import { resolveBadgeRequestContext } from "@/app/(server)/auth/session";
import { setRequestContext } from "@/lib/server/request-context";
import { resolveSymbolSelection } from "@/core/features/str-aux/symbols";
import { getEffectiveSettings } from "@/lib/settings/server";
import { withDbContext } from "@/core/db/pool_server";
import {
  getSamplingStore,
  type SamplingMark,
  type SamplingWindowKey,
} from "@/core/features/str-aux/sampling";
import { ensureSamplingRuntime } from "@/core/features/str-aux/sampling/runtime";
import { buildPriceAxis, accumulateDensities } from "@/lib/str-aux/binning";
import { STR_AUX_PARAMS } from "@/lib/str-aux/params";
import {
  ampInternal,
  clamp,
  disruptionFromReturns,
  efficiencyFromDensity,
  emaLast,
  inertiaFromReturns,
  mad,
  regimeEnergy,
  robustSigma,
  weightedFracFlips,
  zAbsFromReturns,
} from "@/lib/str-aux/metrics";
import {
  computePopulationWeights,
  mapSuperBinsToSubBins,
  selectTopSuperBins,
} from "@/lib/str-aux/population";
import { computeIdhrBins } from "@/core/features/str-aux/frame/idhr";
import type { Individual } from "@/lib/str-aux/types";
import type { StrAuxStatsResponse, StrAuxSymbolStats } from "@/core/features/str-aux/types";
import {
  evaluateStrAuxGating,
  summarizeGatingDecisions,
  type StrAuxGatingDecision,
} from "@/core/features/str-aux/gating";

const BINS = 256;
const CACHE_HEADERS = { "cache-control": "no-store" };
const EPS = 1e-12;

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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
  const session = resolved.session;
  const userId = session.userId;
  const url = new URL(req.url);
  const windowKey = parseWindowKey(url.searchParams.get("window"));
  const bins = parseBins(url.searchParams.get("bins"));

  await setRequestContext({
    userId,
    sessionId: badge,
    badgeParam: params?.badge ?? null,
    path: url.pathname,
    resolvedFromSessionMap: (session as any)?.resolvedFromSessionMap ?? false,
  });

  const selection = await resolveSymbolSelection(url);
  const payload = await withDbContext(
    {
      userId,
      sessionId: badge,
      isAdmin: session.isAdmin,
      path: url.pathname,
      badgeParam: params?.badge ?? null,
      resolvedFromSessionMap: (session as any)?.resolvedFromSessionMap ?? false,
    },
    async (client) => {
      const effectiveCoins = (await getEffectiveSettings({ userId, badge, client })).coinUniverse;
      const allowedCoins = new Set(effectiveCoins.map((c) => c.toUpperCase()));
      const filtered = (selection.symbols ?? []).filter((sym) => {
        const upper = String(sym ?? "").toUpperCase();
        if (upper.length < 6) return false;
        const base = upper.slice(0, upper.length - 4);
        const quote = upper.slice(-4);
        return allowedCoins.has(base) && allowedCoins.has(quote);
      });
      const derived =
        filtered.length || !(allowedCoins.has("USDT") && allowedCoins.size > 1)
          ? filtered
          : Array.from(allowedCoins)
              .filter((c) => c !== "USDT")
              .map((base) => `${base}USDT`);
      return { allowedCoins, symbols: derived };
    },
  );

  ensureSamplingRuntime();

  const symbols = payload.symbols;
  if (!symbols.length) {
    return NextResponse.json(
      { ok: false, error: "empty_coin_universe", symbols: [], coinsUsed: [], effectiveCoins: Array.from(payload.allowedCoins) },
      { status: 400, headers: CACHE_HEADERS },
    );
  }

  const sampler = getSamplingStore();
  const out: Record<string, StrAuxSymbolStats> = {};
  const marketSeries: Array<{ symbol: string; rV_window: number[] }> = [];
  const gatingBySymbol: Record<string, StrAuxGatingDecision> = {};

  for (const symbol of symbols) {
    const points = sampler.getPoints(symbol, windowKey);
    const marks = sampler.getMarks(symbol, windowKey);
    const gating = evaluateStrAuxGating({ sampler, symbol, window: windowKey });
    gatingBySymbol[symbol] = gating;
    const spanMs = calcSpanMsFromMarks(marks);
    const diagnostics = {
      markerCount: marks.length,
      targetMarkers: gating.thresholds.requiredMarkers,
      minMarkers: Math.max(1, Math.floor(gating.thresholds.requiredMarkers * 0.8)),
      pointsCount: points.length,
      spanMs,
      asOf: points.length ? new Date(points[points.length - 1].ts).toISOString() : null,
      no_points: points.length === 0,
      no_markers: marks.length === 0,
    };

    if (gating.state !== "ready") {
      out[symbol] = buildEmptyStats("collecting", diagnostics);
      continue;
    }

    const prepared = buildSymbolStats(symbol, marks, bins, diagnostics);
    out[symbol] = prepared.stats;
    if (prepared.rV_window && prepared.stats.status === "ready") {
      marketSeries.push({ symbol, rV_window: prepared.rV_window });
    }
  }

  const targetMarkers = symbols.length
    ? gatingBySymbol[symbols[0] as string]?.thresholds.requiredMarkers ?? 1
    : 1;
  const minMarkers = Math.max(1, Math.floor(targetMarkers * 0.8));
  let filled = ensureSymbolEntries(symbols, out, minMarkers, targetMarkers);

  const marketRef = buildMarketReference(marketSeries);
  if (marketRef) {
    for (const entry of marketSeries) {
      const existing = filled[entry.symbol];
      if (!existing || existing.status !== "ready") continue;
      const volt = computeVoltEcosystem(entry.rV_window, marketRef);
      filled[entry.symbol] = {
        ...existing,
        volt_ecosystem_internal: volt,
        volt_1000: scaleTo1000(volt),
      };
    }
  }

  if (process.env.NODE_ENV !== "production") {
    if (!Array.isArray(symbols) || symbols.length === 0) {
      console.warn("[str-aux/stats] empty symbols array");
    }
    const missing = symbols.filter((symbol) => !filled[symbol]);
    if (missing.length) {
      console.warn("[str-aux/stats] missing symbol entries, filling defaults:", missing);
      filled = ensureSymbolEntries(symbols, filled, minMarkers, targetMarkers);
    }
  }

  const data: StrAuxStatsResponse = {
    ok: true,
    ts: Date.now(),
    window: windowKey,
    symbols,
    out: filled,
    universe: {
      quote: selection.quote,
      quotes: selection.quotes,
      bases: selection.bases,
      defaults: selection.defaults,
      extras: selection.extras,
      explicit: selection.explicit,
      source: selection.source,
    },
  };

  const gating = summarizeGatingDecisions(Object.values(gatingBySymbol));
  console.info("[str-aux/stats] gating", {
    window: windowKey,
    state: gating.state,
    reason: gating.reason,
    counts: gating.counts,
    windowMinutes: gating.coverage.windowMinutes,
    expectedMinutes: gating.coverage.expectedMinutes,
  });

  return NextResponse.json(
    {
      ok: true,
      gating,
      gatingBySymbol,
      data: gating.state === "ready" ? data : null,
      ...data,
    },
    { status: 200, headers: CACHE_HEADERS },
  );
}

function parseWindowKey(value: string | null): SamplingWindowKey {
  if (value === "1h" || value === "3h") return value;
  return "40m";
}

function parseBins(value: string | null): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return BINS;
  return Math.max(8, Math.min(1024, Math.round(parsed)));
}

function calcSpanMsFromMarks(marks: SamplingMark[]) {
  if (!marks.length) return 0;
  const first = marks[0]?.startedAt ?? null;
  const last = marks[marks.length - 1]?.closedAt ?? null;
  if (first == null || last == null) return 0;
  return Math.max(0, last - first);
}

function buildSymbolStats(
  marksRaw: SamplingMark[],
  bins: number,
  diagnostics: StrAuxSymbolStats["diagnostics"],
): { stats: StrAuxSymbolStats; rV_window: number[] | null } {
  const marks = marksRaw;
  try {
    const markerIndividuals = marks.map((mark) => buildIndividualsFromMark(mark));
    const windowIndividuals = markerIndividuals.flat();
    if (!windowIndividuals.length) {
      return {
        stats: buildEmptyStats("warning", {
          ...diagnostics,
          error: "no_book_levels",
        }),
        rV_window: null,
      };
    }

    const axis = buildPriceAxis(windowIndividuals, { bins });
    const windowDensity = accumulateDensities(windowIndividuals, axis);
    const perMarker = markerIndividuals.map((individuals) => accumulateDensities(individuals, axis));

    const topB_O = selectTopSuperBins(windowDensity.orders);
    const topB_V = selectTopSuperBins(windowDensity.volume);
    const binsO = mapSuperBinsToSubBins(topB_O, axis.bins);

    const population = computePopulationWeights(perMarker, topB_O, topB_V, axis.bins);

    const refs = marks.map((mark) => resolveRef40(mark));
    const r = computeReturns(refs);
    const rO = r.map((value, idx) => (population.wO[idx] ?? 0) * value);
    const rV = r.map((value, idx) => (population.wV[idx] ?? 0) * value);

    const r_window = r.slice(1);
    const rO_window = rO.slice(1);
    const rV_window = rV.slice(1);
    const r_now = lastOrNull(r_window);
    const rO_now = lastOrNull(rO_window);
    const rV_now = lastOrNull(rV_window);

    const efficiency_O = toFiniteOrNull(efficiencyFromDensity(windowDensity.orders, binsO));
    const sigma = toFiniteOrNull(rV_window.length ? robustSigma(rV_window) : null);
    const sigma_O = toFiniteOrNull(rO_window.length ? robustSigma(rO_window) : null);
    const zAbs = rO_window.length && rO_now != null
      ? toFiniteOrNull(zAbsFromReturns(rO_window, rO_now))
      : null;
    const disruptionInstant = rO_window.length && rO_now != null
      ? toFiniteOrNull(disruptionFromReturns(rO_window, rO_now))
      : null;

    const wPair_window = population.wPair.slice(1);
    const inertia = rO_window.length === wPair_window.length && rO_window.length
      ? toFiniteOrNull(inertiaFromReturns(rO_window, wPair_window))
      : null;

    const swing = rO_window.length ? mad(rO_window) : 0;
    const sigma_ref = Math.max(swing, EPS);
    const flips = rO_window.length === wPair_window.length && rO_window.length
      ? weightedFracFlips(rO_window, wPair_window)
      : 0;
    const amp_internal = rO_window.length ? toFiniteOrNull(ampInternal(swing, flips, sigma_ref)) : null;
    const amp_1000 = scaleTo1000(amp_internal);

    const regime = rO_window.length ? regimeEnergy(rO_window) : null;
    const regime_energy_internal = regime ? toFiniteOrNull(regime.regime_energy_internal) : null;
    const regime_energy_50 = scaleTo50(regime_energy_internal);

    const BFM = rV_window.length ? toFiniteOrNull(emaLast(rV_window, STR_AUX_PARAMS.alpha_slow)) : null;

    const { GFM_ref, GFM_abs, GFM_delta, GFM_delta_pct } = computeGfmFromReturns(refs, rO);

    const stats: StrAuxSymbolStats = {
      status: "ready",
      topB_O,
      topB_V,
      pO_window: population.pO.map((value) => clamp(value, 0, 1)),
      pV_window: population.pV.map((value) => clamp(value, 0, 1)),
      wO_window: population.wO.map((value) => clamp(value, 0, 1)),
      wV_window: population.wV.map((value) => clamp(value, 0, 1)),
      r_window,
      rO_window,
      rV_window,
      r_now,
      rO_now,
      rV_now,
      efficiency_O,
      sigma,
      sigma_O,
      zAbs,
      disruptionInstant,
      inertia,
      amp_internal,
      amp_1000,
      GFM_ref,
      GFM_abs,
      GFM_delta,
      GFM_delta_pct,
      regime_energy_internal,
      regime_energy_50,
      BFM,
      volt_ecosystem_internal: null,
      volt_1000: null,
      diagnostics,
    };

    return { stats, rV_window };
  } catch (err) {
    const message = err instanceof Error ? err.message : "stats_failed";
    return {
      stats: buildEmptyStats("warning", {
        ...diagnostics,
        error: message,
      }),
      rV_window: null,
    };
  }
}

function buildEmptyStats(
  status: StrAuxSymbolStats["status"],
  diagnostics: StrAuxSymbolStats["diagnostics"],
): StrAuxSymbolStats {
  return {
    status,
    topB_O: [],
    topB_V: [],
    pO_window: [],
    pV_window: [],
    wO_window: [],
    wV_window: [],
    r_window: [],
    rO_window: [],
    rV_window: [],
    r_now: null,
    rO_now: null,
    rV_now: null,
    efficiency_O: null,
    sigma: null,
    sigma_O: null,
    zAbs: null,
    disruptionInstant: null,
    inertia: null,
    amp_internal: null,
    amp_1000: null,
    GFM_ref: null,
    GFM_abs: null,
    GFM_delta: null,
    GFM_delta_pct: null,
    regime_energy_internal: null,
    regime_energy_50: null,
    BFM: null,
    volt_ecosystem_internal: null,
    volt_1000: null,
    diagnostics,
  };
}

function ensureSymbolEntries(
  symbols: string[],
  out: Record<string, StrAuxSymbolStats>,
  minMarkers: number,
  targetMarkers: number,
) {
  const filled: Record<string, StrAuxSymbolStats> = { ...out };
  for (const symbol of symbols) {
    if (filled[symbol]) continue;
    filled[symbol] = {
      ...buildEmptyStats("warning", {
        markerCount: 0,
        targetMarkers,
        minMarkers,
        pointsCount: 0,
        spanMs: 0,
        asOf: null,
        no_points: true,
        no_markers: true,
        error: "missing_symbol",
      }),
    };
  }
  return filled;
}

function buildIndividualsFromMark(mark: SamplingMark): Individual[] {
  const out: Individual[] = [];
  for (const point of mark.points ?? []) {
    for (const lvl of point.book?.bids ?? []) {
      if (Number.isFinite(lvl?.price) && Number.isFinite(lvl?.qty)) {
        out.push({ px: lvl.price, qty: lvl.qty });
      }
    }
    for (const lvl of point.book?.asks ?? []) {
      if (Number.isFinite(lvl?.price) && Number.isFinite(lvl?.qty)) {
        out.push({ px: lvl.price, qty: lvl.qty });
      }
    }
  }
  return out;
}

function resolveRef40(mark: SamplingMark): number {
  const close = Number(mark?.price?.close);
  if (Number.isFinite(close) && close > 0) return close;
  const lastPoint = mark.points?.[mark.points.length - 1];
  const mid = Number(lastPoint?.mid);
  if (Number.isFinite(mid) && mid > 0) return mid;
  return NaN;
}

function computeReturns(refs: number[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < refs.length; i += 1) {
    const prev = i > 0 ? refs[i - 1] : refs[i];
    const cur = refs[i];
    if (prev > 0 && cur > 0) out.push(Math.log(cur / prev));
    else out.push(0);
  }
  return out;
}

function computeGfmFromReturns(refs: number[], rO: number[]) {
  const base = Number(refs[0]);
  if (!Number.isFinite(base) || base <= 0 || !rO.length) {
    return { GFM_ref: null, GFM_abs: null, GFM_delta: null, GFM_delta_pct: null };
  }
  const prices: number[] = new Array(rO.length).fill(0);
  prices[0] = base;
  for (let i = 1; i < rO.length; i += 1) {
    prices[i] = prices[i - 1] * Math.exp(rO[i] ?? 0);
  }
  const hist = computeIdhrBins(
    prices.map((price) => ({ price })),
    { benchmark: base },
  );
  let modeIdx = 0;
  let best = -Infinity;
  for (let i = 0; i < hist.counts.length; i += 1) {
    const v = hist.counts[i] ?? 0;
    if (v > best) {
      best = v;
      modeIdx = i;
    }
  }
  const gfmReturn = hist.edges[modeIdx] ?? 0;
  const GFM_abs = base * Math.exp(gfmReturn);
  const GFM_ref = base;
  const GFM_delta = GFM_abs - GFM_ref;
  const GFM_delta_pct = GFM_ref > 0 ? ((GFM_abs / GFM_ref) - 1) * 100 : null;
  return {
    GFM_ref: toFiniteOrNull(GFM_ref),
    GFM_abs: toFiniteOrNull(GFM_abs),
    GFM_delta: toFiniteOrNull(GFM_delta),
    GFM_delta_pct: toFiniteOrNull(GFM_delta_pct),
  };
}

function buildMarketReference(
  entries: Array<{ symbol: string; rV_window: number[] }>,
): number[] | null {
  if (!entries.length) return null;
  const minLen = Math.min(...entries.map((entry) => entry.rV_window.length));
  if (!Number.isFinite(minLen) || minLen <= 1) return null;
  const ref: number[] = [];
  for (let i = 0; i < minLen; i += 1) {
    let sum = 0;
    let count = 0;
    for (const entry of entries) {
      const value = entry.rV_window[entry.rV_window.length - minLen + i];
      if (Number.isFinite(value)) {
        sum += value;
        count += 1;
      }
    }
    ref.push(count ? sum / count : 0);
  }
  return ref;
}

function computeVoltEcosystem(window: number[], marketRef: number[]): number | null {
  const n = Math.min(window.length, marketRef.length);
  if (n <= 1) return null;
  const x = window.slice(window.length - n);
  const y = marketRef.slice(marketRef.length - n);
  const corr = correlation(x, y);
  if (corr == null) return null;
  return clamp(100 * (1 - Math.abs(corr)), 0, 100);
}

function correlation(a: number[], b: number[]): number | null {
  const n = Math.min(a.length, b.length);
  if (n <= 1) return null;
  let sumA = 0;
  let sumB = 0;
  for (let i = 0; i < n; i += 1) {
    sumA += a[i];
    sumB += b[i];
  }
  const meanA = sumA / n;
  const meanB = sumB / n;
  let num = 0;
  let denA = 0;
  let denB = 0;
  for (let i = 0; i < n; i += 1) {
    const da = a[i] - meanA;
    const db = b[i] - meanB;
    num += da * db;
    denA += da * da;
    denB += db * db;
  }
  const denom = Math.sqrt(denA) * Math.sqrt(denB);
  if (!(denom > 0)) return null;
  return num / denom;
}

function scaleTo1000(value: number | null): number | null {
  if (!Number.isFinite(value as number)) return null;
  return clamp((value as number) * 10, 0, 1000);
}

function scaleTo50(value: number | null): number | null {
  if (!Number.isFinite(value as number)) return null;
  return clamp((value as number) / 2, 0, 50);
}

function toFiniteOrNull(value: number | null): number | null {
  if (!Number.isFinite(value as number)) return null;
  return value as number;
}

function lastOrNull(values: number[]): number | null {
  if (!values.length) return null;
  const value = values[values.length - 1];
  return Number.isFinite(value) ? value : null;
}
