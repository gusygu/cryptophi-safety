import type { SamplingWindowDigest } from "@/core/features/str-aux/sampling";

export type StrAuxUniverse = {
  quote: string;
  quotes: string[];
  bases: string[];
  defaults: string[];
  extras: string[];
  explicit: string[];
  source: string;
};

export type StrAuxWindowSummary = {
  spanMin: number;
  targetMin: number;
  markerCount: number;
  asOf: string | null;
};

export type StrAuxCounts = {
  samples: number;
  markers: number;
  targetMarkers: number;
  minMarkers: number;
};

export type StrAuxCards = {
  opening?: { benchmark?: number; pct24h?: number | null };
  live?: { benchmark?: number; pct_drv?: number; pct24h?: number | null };
};

export type StrAuxStats = {
  bfm01?: number | null;
  deltaBfmPct?: number | null;
  gfmAbs?: number | null;
  deltaGfmPct?: number | null;
  sigma?: number | null;
  zAbs?: number | null;
  vInner?: number | null;
  vOuter?: number | null;
  tendency?: {
    direction?: number | null;
    strength?: number | null;
    slope?: number | null;
    r?: number | null;
    score?: number | null;
  };
  inertia?: { static?: number; growth?: number; total?: number; face?: "static" | "growth" };
  amp?: number | null;
  volt?: number | null;
  efficiency?: number | null;
  opening?: number | null;
  last?: number | null;
  prev?: number | null;
  vectors?: Record<string, any>;
  vSwap?: Record<string, any> | null;
  idhr?: Record<string, any>;
};

export type StrAuxMetrics = {
  amp_1000?: number | null;
  volt_1000?: number | null;
  disruption_50?: number | null;
  regime_energy_50?: number | null;
  efficiency_50?: number | null;
  inertia_50?: number | null;
  sigma?: number | null;
  zAbs?: number | null;
  bfm?: number | null;
  gfm?: { deltaPct?: number | null };
  bfmDeltaPct?: number | null;
  intrinsic?: { inertia?: { total?: number } };
  disruption?: number | null;
};

export type StrAuxExtrema = {
  priceMin?: number;
  priceMax?: number;
  benchPctMin?: number;
  benchPctMax?: number;
};

export type StrAuxPanelMeta = {
  opening: number;
  last: number;
  prev: number;
  lastUpdateTs: number;
  n: number;
};

export type StrAuxCoinOut = {
  ok: boolean;
  status?: "warming" | "partial" | "ready" | "missing" | "error";
  window?: StrAuxWindowSummary;
  lastUpdateTs?: number | string | null;
  counts?: StrAuxCounts;
  message?: string;
  n?: number;
  cards?: StrAuxCards;
  stats?: StrAuxStats;
  fm?: {
    sigma?: number | null;
    zAbs?: number | null;
    inertia?: { static?: number; growth?: number; total?: number; face?: "static" | "growth" };
    amp?: number | null;
    volt?: number | null;
    efficiency?: number | null;
    nuclei?: { binIndex: number }[];
  };
  hist?: { counts: number[]; densest?: number[]; [key: string]: any };
  streams?: Record<string, { prev?: number | null; cur?: number | null; greatest?: number | null }>;
  shifts?: {
    nShifts?: number;
    latestTs?: number;
    counts?: number[];
    shiftstamp?: boolean[];
    streak?: number;
    totalCycles?: number;
    deltaPct?: number | null;
    openingGfm?: number | null;
    refGfm?: number | null;
    latestGfm?: number | null;
    epsilonPct?: number | null;
    windowSize?: number | null;
  };
  shift_stamp?: boolean;
  extrema?: StrAuxExtrema;
  meta?: StrAuxPanelMeta;
  sampling?: SamplingWindowDigest;
  metrics?: StrAuxMetrics;
  error?: string;
};

export type StrAuxSymbolDiagnostics = {
  markerCount: number;
  targetMarkers: number;
  minMarkers: number;
  pointsCount: number;
  spanMs: number;
  asOf: string | null;
  no_points: boolean;
  no_markers: boolean;
  error?: string;
};

export type StrAuxSymbolStats = {
  status: "ready" | "collecting" | "warning";
  topB_O: number[];
  topB_V: number[];
  pO_window: number[];
  pV_window: number[];
  wO_window: number[];
  wV_window: number[];
  r_window: number[];
  rO_window: number[];
  rV_window: number[];
  r_now: number | null;
  rO_now: number | null;
  rV_now: number | null;
  efficiency_O: number | null;
  sigma: number | null;
  sigma_O: number | null;
  zAbs: number | null;
  disruptionInstant: number | null;
  inertia: number | null;
  amp_internal: number | null;
  amp_1000: number | null;
  GFM_ref: number | null;
  GFM_abs: number | null;
  GFM_delta: number | null;
  GFM_delta_pct: number | null;
  regime_energy_internal: number | null;
  regime_energy_50: number | null;
  BFM: number | null;
  volt_ecosystem_internal: number | null;
  volt_1000: number | null;
  diagnostics: StrAuxSymbolDiagnostics;
};

export type StrAuxStatsResponse = {
  ok: true;
  ts: number;
  window: string;
  symbols: string[];
  out: Record<string, StrAuxSymbolStats>;
  universe: StrAuxUniverse;
};
