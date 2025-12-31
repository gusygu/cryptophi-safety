"use client";

import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";

import { VisChart } from "@/components/labs/vischart/VisChart";
import { fetchVisChartFrame } from "@/core/labs/vischart";
import type { VisChartFrame } from "@/lib/labs/vischart";

export function VisChartLabClient({ badge }: { badge: string }) {
  const searchParams = useSearchParams();
  const badgeFromQuery = searchParams.get("badge");
  const effectiveBadge = useMemo(
    () => badgeFromQuery ?? badge ?? "main",
    [badgeFromQuery, badge]
  );
  const storyboard = useMemo(
    () => searchParams.get("vischartStory") === "1",
    [searchParams]
  );

  const [frame, setFrame] = useState<VisChartFrame | null>(null);
  const [status, setStatus] = useState<
    "loading" | "ready" | "error" | "empty"
  >("loading");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [refreshMs, setRefreshMs] = useState<number>(80_000);
  const [refreshTick, setRefreshTick] = useState<number>(0);
  const [debugInfo, setDebugInfo] = useState<{
    coinUniverse: string[];
    walletTop: Array<{ id: string; v: number }>;
    nodeCount: number;
    minSize: number | null;
    maxSize: number | null;
  }>({
    coinUniverse: [],
    walletTop: [],
    nodeCount: 0,
    minSize: null,
    maxSize: null,
  });

  // Fetch refresh/system timing (no poller mount).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(
          `/api/${encodeURIComponent(effectiveBadge)}/debug/context`,
          { cache: "no-store", credentials: "include" }
        );
        if (!res.ok) throw new Error(`context ${res.status}`);
        const json = await res.json();
        const ms =
          Number(json?.timing?.autoRefreshMs) ||
          Number(json?.poll?.autoRefreshMs) ||
          Number(json?.poller?.autoRefreshMs) ||
          80_000;
        if (cancelled) return;
        setRefreshMs(Math.max(2_000, ms));
        setRefreshTick((t) => t + 1); // trigger initial load once context arrives
      } catch (err) {
        if (cancelled) return;
        // keep default refreshMs and still trigger initial load
        setRefreshTick((t) => t + 1);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [effectiveBadge]);

  // Refresh-driven fetch (no background poller).
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const load = async () => {
      try {
        setStatus("loading");
        const payload = await fetchVisChartFrame({
          badge: effectiveBadge,
          storyboard,
        });
        const nextFrame = payload.frame;
        if (cancelled) return;

        const hasData =
          Array.isArray(nextFrame.nodes) && nextFrame.nodes.length > 0;

        setFrame(nextFrame);
        setStatus(hasData ? "ready" : "empty");
        const metaError =
          (nextFrame as any)?.meta?.error ??
          (payload.model as any)?.snapshot?.meta?.error ??
          null;
        setErrorMsg(metaError);

        const coinUniverse = Array.isArray(payload.context?.coinUniverse)
          ? payload.context.coinUniverse
          : Array.isArray(payload.model?.snapshot?.nodes)
          ? payload.model.snapshot.nodes.map((n: any) => n.id)
          : [];
        const walletEntries = Array.isArray(payload.model?.snapshot?.nodes)
          ? payload.model.snapshot.nodes
              .map((n: any) => ({
                id: n.id,
                v:
                  Number(n.wallet?.valueUsd ?? n.wallet?.balance ?? 0) ||
                  0,
              }))
              .filter((e) => e.id)
          : [];
        const top = walletEntries
          .sort((a, b) => b.v - a.v)
          .slice(0, 8);
        const sizes = (nextFrame.nodes ?? []).map((n: any) =>
          Number(n.size ?? n.radius ?? 0)
        );
        setDebugInfo({
          coinUniverse,
          walletTop: top,
          nodeCount: nextFrame.nodes?.length ?? 0,
          minSize: sizes.length ? Math.min(...sizes) : null,
          maxSize: sizes.length ? Math.max(...sizes) : null,
        });
        if (!coinUniverse.length) {
          const meta = (nextFrame as any)?.meta ?? (payload as any)?.frame?.meta;
          const hints =
            meta?.coinUniversePaths?.length || meta?.settingsKeys?.length
              ? ` paths=${meta?.coinUniversePaths?.join(" | ") ?? ""} keys=${meta?.settingsKeys?.join(",") ?? ""}`
              : "";
          setErrorMsg((prev) => prev ?? `coinUniverse empty for badge${hints ? ` (${hints})` : ""}`);
        }
      } catch (err) {
        if (cancelled) return;
        setStatus("error");
        const msg = err instanceof Error ? err.message : String(err);
        setErrorMsg(msg);
        console.error("VisChart fetch failed", err);
      } finally {
        if (!cancelled) {
          timer = window.setTimeout(
            () => setRefreshTick((t) => t + 1),
            Math.max(2_000, refreshMs)
          );
        }
      }
    };

    load();

    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [effectiveBadge, storyboard, refreshTick, refreshMs]);

  const statusLabel =
    status === "error"
      ? "Loading failed, retrying..."
      : status === "empty"
      ? "No data yet..."
      : "Loading...";

  return (
    <main className="p-4 space-y-3">
      <div className="flex items-baseline justify-between">
        <h1 className="text-lg font-semibold">VisChart lab</h1>
        <div className="text-xs opacity-70">
          badge: {effectiveBadge} · refresh: {(refreshMs / 1000).toFixed(0)}s
        </div>
      </div>

      {process.env.NODE_ENV === "development" && (
        <div className="rounded border border-slate-600/60 bg-slate-900/60 px-3 py-2 text-xs text-slate-200 space-y-1">
          <div>
            coinUniverse ({debugInfo.coinUniverse.length}):
            {" "}
            {debugInfo.coinUniverse.join(", ")}
          </div>
          <div>
            wallet top8:{" "}
            {debugInfo.walletTop
              .map((w) => `${w.id}:${w.v.toFixed(2)}`)
              .join(" · ")}
          </div>
          <div>
            nodes: {debugInfo.nodeCount} | size min/max:{" "}
            {debugInfo.minSize?.toFixed(3) ?? "–"} /{" "}
            {debugInfo.maxSize?.toFixed(3) ?? "–"}
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="rounded bg-rose-950/70 border border-rose-700 px-3 py-2 text-xs text-rose-100">
          {errorMsg}
        </div>
      )}

      <div className="h-[70vh] rounded-2xl border overflow-hidden">
        {frame ? (
          <VisChart frame={frame} />
        ) : (
          <div className="flex h-full items-center justify-center text-sm text-slate-500">
            {statusLabel}
          </div>
        )}
      </div>

      <p className="text-xs opacity-70">
        Live data refreshes based on badge settings timing (autoRefreshMs).
      </p>
    </main>
  );
}
