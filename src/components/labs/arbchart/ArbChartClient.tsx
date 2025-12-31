"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { subscribe } from "@/lib/pollerClient";
import type { MatricesLatestPayload } from "@/app/api/[badge]/matrices/latest/route";
import {
  buildProfitMatrix,
  computeDiagonalConcentration,
  computeFlowStats,
  orderSymbolsClustered,
  orderSymbolsDistributive,
  orderSymbolsPathGreedy,
  reorderMatrix,
  type OrderMode,
} from "@/lib/arbchart/ordering";

type MatValues = Record<string, Record<string, number | null>>;

type ArbMatricesLatestPayload = MatricesLatestPayload & {
  ready?: boolean;
  reason?: string | null;
  asOf?: string;
  windowId?: string | null;
  badge?: string | null;
  sessionId?: string | null;
};

type MatrixEntry = {
  base: string;
  quote: string;
  value: number;
};

const DEBUG_ARB = process.env.NEXT_PUBLIC_DEBUG_ARB === "true";
const MATRIX_KEY_ORDER = ["pct_ref", "id_pct", "pct_drv", "delta", "ref", "benchmark"];
const ORDER_MODES: { value: OrderMode; label: string }[] = [
  { value: "distributive", label: "distributive" },
  { value: "path_greedy", label: "path_greedy" },
  { value: "clustered", label: "clustered" },
];

function flattenMatrix(values: MatValues | undefined | null): MatrixEntry[] {
  if (!values) return [];
  const entries: MatrixEntry[] = [];
  for (const [base, row] of Object.entries(values)) {
    for (const [quote, value] of Object.entries(row ?? {})) {
      const num = Number(value);
      if (!Number.isFinite(num)) continue;
      entries.push({ base, quote, value: num });
    }
  }
  return entries;
}

function summarizeEntries(entries: MatrixEntry[], limit = 5) {
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  const samples: Array<{ pair: string; value: number }> = [];
  for (const entry of entries) {
    if (entry.value < min) min = entry.value;
    if (entry.value > max) max = entry.value;
    if (samples.length < limit) {
      samples.push({ pair: `${entry.base}/${entry.quote}`, value: entry.value });
    }
  }
  return {
    min: Number.isFinite(min) ? min : null,
    max: Number.isFinite(max) ? max : null,
    samples,
  };
}

function pickDefaultMatrixKey(payload: ArbMatricesLatestPayload | null): string | null {
  if (!payload || !payload.ok) return null;
  const keys = Object.keys(payload.matrices ?? {});
  for (const key of MATRIX_KEY_ORDER) {
    if (keys.includes(key)) return key;
  }
  return keys[0] ?? null;
}

function formatValue(value: number) {
  if (!Number.isFinite(value)) return "-";
  const abs = Math.abs(value);
  const digits = abs > 0 && abs < 0.01 ? 6 : 4;
  return value.toFixed(digits);
}

function flattenGrid(
  symbols: readonly string[],
  grid: Array<Array<number | null | undefined>>
): MatrixEntry[] {
  const entries: MatrixEntry[] = [];
  for (let i = 0; i < symbols.length; i++) {
    const base = symbols[i]!;
    const row = grid[i] ?? [];
    for (let j = 0; j < symbols.length; j++) {
      if (i === j) continue;
      const quote = symbols[j]!;
      const value = row[j];
      const num = Number(value);
      if (!Number.isFinite(num)) continue;
      entries.push({ base, quote, value: num });
    }
  }
  return entries;
}

function buildMatrix(
  symbols: readonly string[],
  values: MatValues | undefined | null
): Array<Array<number | null>> {
  const n = symbols.length;
  const grid: Array<Array<number | null>> = Array.from({ length: n }, () =>
    Array.from({ length: n }, () => null)
  );
  for (let i = 0; i < n; i++) {
    const base = symbols[i]!;
    const row = values?.[base] ?? {};
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const quote = symbols[j]!;
      const value = row[quote];
      grid[i][j] = value == null ? null : value;
    }
  }
  return grid;
}

function resolveSymbols(
  payload: ArbMatricesLatestPayload | null,
  values: MatValues | undefined | null
): string[] {
  if (!payload?.ok) return [];
  const fromMeta = payload.meta?.universe;
  if (Array.isArray(fromMeta) && fromMeta.length) return fromMeta.slice();
  const keys = Object.keys(values ?? {});
  if (keys.length) return keys.slice().sort();
  const set = new Set<string>();
  for (const row of Object.values(values ?? {})) {
    for (const key of Object.keys(row ?? {})) {
      set.add(key);
    }
  }
  return Array.from(set).sort();
}

function rankSymbols(
  symbols: readonly string[],
  values: number[],
  limit: number
) {
  return symbols
    .map((symbol, idx) => ({ symbol, value: values[idx] ?? 0 }))
    .sort((a, b) => {
      if (b.value !== a.value) return b.value - a.value;
      return a.symbol.localeCompare(b.symbol);
    })
    .slice(0, limit);
}

export default function ArbChartClient() {
  const [data, setData] = useState<ArbMatricesLatestPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedMatrix, setSelectedMatrix] = useState<string | null>(null);
  const [orderMode, setOrderMode] = useState<OrderMode>("distributive");

  const fetchLatest = useCallback(() => {
    const ac = new AbortController();
    setLoading(true);
    setError(null);

    fetch("/api/matrices/latest", { cache: "no-store", signal: ac.signal })
      .then(async (res) => {
        if (res.status === 204) {
          setData({
            ok: true,
            ts: Date.now(),
            coins: [],
            symbols: [],
            quote: "USDT",
            window: "30m",
            matrices: {},
            meta: { openingTs: null, snapshotTs: null, tradeTs: null, universe: [] },
            ready: false,
            reason: "no_content",
            asOf: new Date().toISOString(),
          } as ArbMatricesLatestPayload);
          return;
        }
        if (!res.ok) throw new Error(`matrices ${res.status}`);
        const payload = (await res.json()) as ArbMatricesLatestPayload;
        setData(payload);
      })
      .catch((err: any) => {
        if (!ac.signal.aborted) {
          setError(err?.message ?? "Failed to load matrices");
          setData(null);
        }
      })
      .finally(() => {
        if (!ac.signal.aborted) setLoading(false);
      });

    return () => ac.abort();
  }, []);

  useEffect(() => {
    const abort = fetchLatest();
    const unsub = subscribe((ev) => {
      if (ev.type === "tick40" || ev.type === "tick120" || ev.type === "refresh") {
        fetchLatest();
      }
    });
    return () => {
      abort?.();
      unsub();
    };
  }, [fetchLatest]);

  useEffect(() => {
    if (!data?.ok) return;
    setSelectedMatrix((prev) => prev ?? pickDefaultMatrixKey(data));
  }, [data]);

  const matrixKey = selectedMatrix ?? pickDefaultMatrixKey(data);
  const matrixValues = data?.ok ? data.matrices?.[matrixKey ?? ""]?.values ?? null : null;
  const symbols = useMemo(() => resolveSymbols(data, matrixValues), [data, matrixValues]);
  const matrix = useMemo(() => buildMatrix(symbols, matrixValues), [symbols, matrixValues]);
  const orderedSymbols = useMemo(() => {
    if (!symbols.length) return [];
    switch (orderMode) {
      case "path_greedy":
        return orderSymbolsPathGreedy(symbols, matrix);
      case "clustered":
        return orderSymbolsClustered(symbols, matrix);
      case "distributive":
      default:
        return orderSymbolsDistributive(symbols, matrix);
    }
  }, [orderMode, symbols, matrix]);
  const orderedMatrix = useMemo(
    () => reorderMatrix(symbols, matrix, orderedSymbols),
    [symbols, matrix, orderedSymbols]
  );
  const entries = useMemo(
    () => flattenGrid(orderedSymbols, orderedMatrix),
    [orderedSymbols, orderedMatrix]
  );
  const stats = useMemo(() => summarizeEntries(entries), [entries]);
  const profitMatrix = useMemo(() => buildProfitMatrix(matrix), [matrix]);
  const profitOrdered = useMemo(() => buildProfitMatrix(orderedMatrix), [orderedMatrix]);
  const flowStats = useMemo(() => computeFlowStats(profitMatrix), [profitMatrix]);
  const topOut = useMemo(() => rankSymbols(symbols, flowStats.out, 5), [symbols, flowStats]);
  const topIn = useMemo(() => rankSymbols(symbols, flowStats.in, 5), [symbols, flowStats]);
  const topScore = useMemo(() => rankSymbols(symbols, flowStats.score, 5), [symbols, flowStats]);
  const diagConcentration = useMemo(
    () => computeDiagonalConcentration(profitOrdered, 2),
    [profitOrdered]
  );

  const asOf =
    data?.asOf ??
    (data?.ok && typeof data.ts === "number" ? new Date(data.ts).toISOString() : null);
  const ready = Boolean(data?.ok && data.ready !== false && entries.length > 0);

  useEffect(() => {
    if (!DEBUG_ARB || !data?.ok) return;
    const key = matrixKey ?? "unknown";
    const rawEntries = flattenMatrix(data.matrices?.[key]?.values ?? null);
    const rawStats = summarizeEntries(rawEntries);
    console.info("[arbchart] payload", {
      asOf,
      matrixKey: key,
      min: rawStats.min,
      max: rawStats.max,
      samples: rawStats.samples,
      ts: data.ts,
    });
  }, [data, asOf, matrixKey]);

  useEffect(() => {
    if (!DEBUG_ARB) return;
    console.info("[arbchart] series", {
      asOf,
      matrixKey,
      min: stats.min,
      max: stats.max,
      samples: stats.samples,
      count: entries.length,
    });
  }, [asOf, matrixKey, stats.min, stats.max, stats.samples, entries.length]);

  if (error) {
    return <div className="rounded-xl border p-4 text-sm text-red-500">{error}</div>;
  }

  if (loading && !data) {
    return <div className="rounded-xl border p-4 text-sm text-gray-500">Loading matrices...</div>;
  }

  if (!data?.ok) {
    return <div className="rounded-xl border p-4 text-sm text-gray-500">No matrices yet.</div>;
  }

  if (!ready) {
    return (
      <div className="rounded-xl border p-4 text-sm text-gray-500">
        Warming up matrices... {data.reason ? `(${data.reason})` : null}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-lg font-semibold">Arb Chart</div>
            <div className="text-xs opacity-70">
              asOf {asOf ?? "-"} / window {data.windowId ?? data.window ?? "-"}
            </div>
          </div>
          <label className="text-xs">
            Matrix
            <select
              className="ml-2 rounded-md border px-2 py-1 text-xs"
              value={matrixKey ?? ""}
              onChange={(e) => setSelectedMatrix(e.target.value)}
            >
              {Object.keys(data.matrices ?? {}).map((key) => (
                <option key={key} value={key}>
                  {key}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs">
            Order
            <select
              className="ml-2 rounded-md border px-2 py-1 text-xs"
              value={orderMode}
              onChange={(e) => setOrderMode(e.target.value as OrderMode)}
            >
              {ORDER_MODES.map((mode) => (
                <option key={mode.value} value={mode.value}>
                  {mode.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="mt-3 text-xs opacity-70">
          values: {entries.length} / min {stats.min ?? "-"} / max {stats.max ?? "-"}
        </div>
      </div>

      <div className="rounded-2xl border p-4">
        <div className="text-sm font-semibold">Matrix sample (ordered)</div>
        <table className="mt-2 w-full text-xs">
          <thead className="opacity-70">
            <tr>
              <th className="text-left py-1">Base</th>
              <th className="text-left py-1">Quote</th>
              <th className="text-right py-1">Value</th>
            </tr>
          </thead>
          <tbody>
            {entries.slice(0, 60).map((entry, idx) => (
              <tr key={`${entry.base}-${entry.quote}-${idx}`} className="border-t">
                <td className="py-1">{entry.base}</td>
                <td className="py-1">{entry.quote}</td>
                <td className="py-1 text-right tabular-nums">
                  {formatValue(entry.value)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {process.env.NODE_ENV !== "production" && (
        <div className="rounded-2xl border p-4 text-xs">
          <div className="text-sm font-semibold">ArbChart debug</div>
          <div className="mt-1 opacity-70">mode: {orderMode}</div>
          <div className="mt-1 opacity-70">
            diag concentration (k=2): {diagConcentration.toFixed(4)}
          </div>
          <div className="mt-3 grid gap-3 md:grid-cols-3">
            <div>
              <div className="font-semibold">Top out</div>
              <ul className="mt-1 space-y-1">
                {topOut.map((row) => (
                  <li key={`out-${row.symbol}`} className="flex justify-between">
                    <span>{row.symbol}</span>
                    <span className="tabular-nums">{formatValue(row.value)}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <div className="font-semibold">Top in</div>
              <ul className="mt-1 space-y-1">
                {topIn.map((row) => (
                  <li key={`in-${row.symbol}`} className="flex justify-between">
                    <span>{row.symbol}</span>
                    <span className="tabular-nums">{formatValue(row.value)}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <div className="font-semibold">Top score</div>
              <ul className="mt-1 space-y-1">
                {topScore.map((row) => (
                  <li key={`score-${row.symbol}`} className="flex justify-between">
                    <span>{row.symbol}</span>
                    <span className="tabular-nums">{formatValue(row.value)}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
