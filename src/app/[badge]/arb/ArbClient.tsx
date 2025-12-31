"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { getBrowserBadge } from "@/lib/client/badge";
import type { BeamRoute } from "@/core/features/arb/beam_routes";
import type { OrderMode } from "@/lib/arbchart/ordering";

type SequencingResponse = {
  ok: true;
  coins: string[];
  coinUniverse: string[];
  coinIndex: Record<string, number>;
  availableMatrixKinds: string[];
  selectedMatrixKind: string;
  routesByOrigin: Record<string, BeamRoute[]>;
  rankedRoutes: BeamRoute[];
};

type ScoreResponse = {
  ok: true;
  coins: string[];
  coinIndex: Record<string, number>;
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

type OrderingResponse = {
  ok: true;
  orderMode: OrderMode;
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

type ArbPreviewResponse = {
  ok: true;
  coins: string[];
  coinUniverse: string[];
  coinIndex: Record<string, number>;
  availableMatrixKinds: string[];
  selectedMatrixKind: string;
  matricesByKind: Record<string, number[][]>;
  plan: {
    rankedRoutes: BeamRoute[];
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
  wWallet: number[];
  wRef: number[];
  DI: number[];
  routesByOrigin: Record<string, BeamRoute[]>;
};

export default function ArbClient() {
  const params = useParams<{ badge?: string }>();
  const [data, setData] = useState<ArbPreviewResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedKind, setSelectedKind] = useState<string | null>(null);
  const [steps, setSteps] = useState(3);
  const [auto, setAuto] = useState(false);
  const [orderMode, setOrderMode] = useState<OrderMode>("distributive");
  const [scoreMismatch, setScoreMismatch] = useState(false);

  const badgeFromRoute = useMemo(() => {
    const raw = params?.badge;
    return typeof raw === "string" ? raw.trim() : "";
  }, [params]);

  const badge = useMemo(
    () => (badgeFromRoute || getBrowserBadge() || "").trim(),
    [badgeFromRoute],
  );

  const fetchPreview = () => {
    if (!badge) {
      setError("badge_required");
      return;
    }
    setError(null);
    const qs = new URLSearchParams({ steps: String(steps), orderMode });
    if (selectedKind) qs.set("matrixKind", selectedKind);
    const apiBase = `/api/${encodeURIComponent(badge)}/lab/arbchart`;

    Promise.all([
      fetch(`${apiBase}/ordering?${qs.toString()}`, { cache: "no-store" }),
      fetch(`${apiBase}/sequencing?${qs.toString()}`, { cache: "no-store" }),
      fetch(`${apiBase}/score?${qs.toString()}`, { cache: "no-store" }),
    ])
      .then(async ([orderingRes, sequencingRes, scoreRes]) => {
        if (!orderingRes.ok) throw new Error(`ordering ${orderingRes.status}`);
        if (!sequencingRes.ok) throw new Error(`sequencing ${sequencingRes.status}`);
        if (!scoreRes.ok) throw new Error(`score ${scoreRes.status}`);
        const ordering = (await orderingRes.json()) as OrderingResponse;
        const sequencing = (await sequencingRes.json()) as SequencingResponse;
        const score = (await scoreRes.json()) as ScoreResponse;
        const merged: ArbPreviewResponse = {
          ok: true,
          coins: ordering.coins,
          coinUniverse: ordering.coins,
          coinIndex: ordering.coinIndex,
          availableMatrixKinds: ordering.availableMatrixKinds,
          selectedMatrixKind: ordering.selectedMatrixKind,
          matricesByKind: ordering.matricesByKind,
          plan: {
            rankedRoutes: sequencing.rankedRoutes,
            weights: ordering.plan.weights,
            distribution: ordering.plan.distribution,
            concentrationReport: ordering.plan.concentrationReport,
          },
          wWallet: ordering.plan.weights.before,
          wRef: ordering.plan.weights.target,
          DI: ordering.plan.distribution.DI,
          routesByOrigin: sequencing.routesByOrigin,
        };
        setData(merged);
        setSelectedKind((prev) => prev ?? ordering.selectedMatrixKind ?? null);
        const mismatch =
          score.distribution.DI_global !== ordering.plan.distribution.DI_global ||
          score.concentrationReport.ok !== ordering.plan.concentrationReport.ok;
        setScoreMismatch(mismatch);
      })
      .catch((err: any) => setError(err?.message ?? "Failed to load"));
  };

  useEffect(() => {
    fetchPreview();
  }, [steps, selectedKind, orderMode, badge]);

  useEffect(() => {
    if (!auto) return;
    const timer = setInterval(fetchPreview, 5000);
    return () => clearInterval(timer);
  }, [auto, steps, selectedKind, orderMode, badge]);

  if (error) {
    return <div className="p-6 text-red-500">{error}</div>;
  }

  if (!data) {
    return <div className="p-6 text-gray-500">Loading ArbChart preview...</div>;
  }

  return (
    <div className="p-6 text-gray-100">
      <h1 className="text-2xl font-semibold mb-4">ArbChart Preview</h1>

      <div className="mb-4 rounded-lg border border-indigo-500/30 bg-[#0b0b14] p-4">
        <div className="text-sm uppercase tracking-wide text-indigo-200/70 mb-3">Controls</div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={fetchPreview}
            className="rounded-md border border-indigo-500/40 px-3 py-1 text-sm"
          >
            Refresh
          </button>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={auto}
              onChange={(e) => setAuto(e.target.checked)}
            />
            Auto
          </label>
          <label className="text-sm flex items-center gap-2">
            Matrix kind
            <select
              className="rounded-md bg-[#0b0b14] border border-indigo-500/40 px-2 py-1"
              value={selectedKind ?? data.selectedMatrixKind}
              onChange={(e) => setSelectedKind(e.target.value)}
            >
              {data.availableMatrixKinds.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm flex items-center gap-2">
            Order
            <select
              className="rounded-md bg-[#0b0b14] border border-indigo-500/40 px-2 py-1"
              value={orderMode}
              onChange={(e) => setOrderMode(e.target.value as OrderMode)}
            >
              <option value="distributive">distributive</option>
              <option value="path_greedy">path_greedy</option>
              <option value="clustered">clustered</option>
            </select>
          </label>
          <label className="text-sm flex items-center gap-2">
            Steps
            <input
              type="number"
              min={1}
              max={6}
              value={steps}
              onChange={(e) => setSteps(Math.max(1, Math.min(6, Number(e.target.value))))}
              className="w-20 rounded-md bg-[#0b0b14] border border-indigo-500/40 px-2 py-1"
            />
          </label>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-indigo-200/70">Universe</span>
            {data.coinUniverse.map((coin) => (
              <span
                key={coin}
                className="rounded-full border border-indigo-500/30 px-2 py-0.5 text-xs text-indigo-100"
              >
                {coin}
              </span>
            ))}
          </div>
        </div>
      </div>

      {!data.plan.concentrationReport.ok && (
        <div className="mb-4 rounded-lg border border-red-500/50 bg-red-950/40 p-3 text-red-200">
          Concentration rule failed: sum of the top half weights must stay below 0.40.
          This means the allocation is too concentrated.
        </div>
      )}

      {scoreMismatch && (
        <div className="mb-4 rounded-lg border border-amber-500/50 bg-amber-950/30 p-3 text-amber-200">
          Score endpoint mismatch detected. Check `/lab/arbchart/score` for inconsistencies.
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <ConcentrationCard
          topHalfSum={data.plan.concentrationReport.topHalfSum}
          maxCoinShare={data.plan.concentrationReport.maxCoinShare}
          ok={data.plan.concentrationReport.ok}
        />
        <div className="rounded-lg border border-indigo-500/30 bg-[#0b0b14] p-4">
          <div className="text-sm uppercase tracking-wide text-indigo-200/70">Summary</div>
          <div className="mt-3 text-sm space-y-1">
            <div>Coins: {data.coins.length}</div>
            <div>Routes: {data.plan.rankedRoutes.length}</div>
          </div>
        </div>
      </div>

      <div className="mt-6">
        <DistributionTable data={data} />
      </div>

      <div className="mt-6">
        <RoutesTable
          routes={data.plan.rankedRoutes}
          matricesByKind={data.matricesByKind}
          coinIndex={data.coinIndex}
          selectedKind={selectedKind ?? data.selectedMatrixKind}
        />
        <div className="mt-2 text-xs text-indigo-200/70">
          Route edge values are shown from the selected matrix kind.
        </div>
      </div>
    </div>
  );
}

function ConcentrationCard({
  topHalfSum,
  maxCoinShare,
  ok,
}: {
  topHalfSum: number;
  maxCoinShare: number;
  ok: boolean;
}) {
  return (
    <div className="rounded-lg border border-indigo-500/30 bg-[#0b0b14] p-4">
      <div className="text-sm uppercase tracking-wide text-indigo-200/70">Concentration</div>
      <div className="mt-3 text-sm space-y-1">
        <div>Rule: sum of top half &lt; 0.40</div>
        <div className="text-xs text-indigo-200/70">
          FAIL means the post-trade distribution is too concentrated.
        </div>
        <div>Top-half sum: {formatPct(topHalfSum)}</div>
        <div>Max coin share: {formatPct(maxCoinShare)}</div>
        <div className={ok ? "text-emerald-300" : "text-red-300"}>
          {ok ? "PASS" : "FAIL"}
        </div>
      </div>
    </div>
  );
}

function DistributionTable({ data }: { data: ArbPreviewResponse }) {
  return (
    <div className="rounded-lg border border-indigo-500/30 bg-[#0b0b14] p-4">
      <div className="text-sm uppercase tracking-wide text-indigo-200/70 mb-3">Distribution</div>
      <table className="w-full text-sm">
        <thead className="text-indigo-200/70">
          <tr>
            <th className="text-left py-1">Coin</th>
            <th className="text-right py-1">Before</th>
            <th className="text-right py-1">Ref (Target)</th>
            <th className="text-right py-1">After</th>
          </tr>
        </thead>
        <tbody>
          {data.coins.map((coin, idx) => (
            <tr key={coin} className="border-t border-indigo-900/40">
              <td className="py-1">{coin}</td>
              <td className="text-right py-1">{formatPct(data.plan.weights.before[idx])}</td>
              <td className="text-right py-1">{formatPct(data.plan.weights.target[idx])}</td>
              <td className="text-right py-1">{formatPct(data.plan.weights.after[idx])}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function RoutesTable({
  routes,
  matricesByKind,
  coinIndex,
  selectedKind,
}: {
  routes: ArbPreviewResponse["plan"]["rankedRoutes"];
  matricesByKind: Record<string, number[][]>;
  coinIndex: Record<string, number>;
  selectedKind: string;
}) {
  const matrix = matricesByKind[selectedKind] ?? [];
  return (
    <div className="rounded-lg border border-indigo-500/30 bg-[#0b0b14] p-4">
      <div className="text-sm uppercase tracking-wide text-indigo-200/70 mb-3">Top Routes</div>
      <table className="w-full text-sm">
        <thead className="text-indigo-200/70">
          <tr>
            <th className="text-left py-1">Path</th>
          </tr>
        </thead>
        <tbody>
          {routes.map((route, idx) => (
            <tr key={`${route.path.join("->")}-${idx}`} className="border-t border-indigo-900/40">
              <td className="py-1">{renderPath(route, matrix, coinIndex)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function formatPct(value: number) {
  if (!Number.isFinite(value)) return "-";
  return `${(value * 100).toFixed(2)}%`;
}

function renderPath(route: BeamRoute, matrix: number[][], coinIndex: Record<string, number>) {
  if (!route.edges.length) return route.path.join(" ");
  const tokens = [route.path[0]];
  for (const edge of route.edges) {
    const distLabel = `${edge.distTerm >= 0 ? "+" : ""}${edge.distTerm.toFixed(2)}`;
    tokens.push(`${edge.to} (${distLabel})`);
    const fromIdx = coinIndex[edge.from];
    const toIdx = coinIndex[edge.to];
    const raw = Number(matrix?.[fromIdx]?.[toIdx]);
    const display = formatEdgeValue(raw);
    if (display) tokens.push(display);
  }
  return tokens.filter(Boolean).join("  ");
}

function formatEdgeValue(value: number) {
  if (!Number.isFinite(value)) return "";
  const abs = Math.abs(value);
  const digits = abs > 0 && abs < 0.01 ? 6 : 4;
  return value.toFixed(digits);
}
