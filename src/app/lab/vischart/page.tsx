"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";

import { VisChart } from "@/components/labs/vischart/VisChart";
import { buildVisChartFramePayload } from "@/core/labs/vischart/vischart.build";
import { fetchVisChartFrame } from "@/core/labs/vischart";
import type {
  VisChartFrame,
  VisChartStatsSnapshot,
} from "@/lib/labs/vischart/vischart.types";

type FrameDebug = {
  nodes: number;
  edges: number;
  ampNullFrac: number;
  vSwapMin: number | null;
  vSwapMax: number | null;
};

function computeDebug(snapshot: VisChartStatsSnapshot | null): FrameDebug {
  const edges = snapshot?.edges ?? [];
  const count = edges.length || 1;
  const ampNull = edges.filter(
    (e) => !Number.isFinite(e.amp as number) || e.amp == null
  ).length;
  const vVals = edges
    .map((e) => (Number.isFinite(e.vSwap as number) ? (e.vSwap as number) : null))
    .filter((v): v is number => v !== null);
  const vSwapMin = vVals.length ? Math.min(...vVals) : null;
  const vSwapMax = vVals.length ? Math.max(...vVals) : null;
  return {
    nodes: snapshot?.nodes?.length ?? 0,
    edges: edges.length,
    ampNullFrac: ampNull / count,
    vSwapMin,
    vSwapMax,
  };
}

const STORY_POS = [
  [0, 1.6, 0.4],
  [1.8, 0, -0.6],
  [-1.2, -0.8, 1.4],
  [-1.4, 0.9, -1.2],
  [0.9, -1.5, -0.9],
] as [number, number, number][];

function makeStorySnapshot(amp: number, vSwap: number): VisChartStatsSnapshot {
  const ids = ["A", "B", "C", "D", "E"];
  const nodes = ids.map((id, i) => ({
    id,
    position: STORY_POS[i],
    walletFrac: 0.2,
  }));
  const edges = [
    ["A", "B"],
    ["A", "C"],
    ["A", "D"],
    ["A", "E"],
    ["B", "C"],
    ["C", "D"],
    ["D", "E"],
    ["E", "B"],
  ].map(([from, to]) => ({ from, to, amp, vSwap }));

  return { t: Date.now(), nodes, edges };
}

const STORY_FRAMES: VisChartFrame[] = (() => {
  const combos = [
    { amp: 10, vSwap: 0 }, // thin blue
    { amp: 40, vSwap: 0.4 }, // thicker greenish
    { amp: 80, vSwap: 0.8 }, // thick green
    { amp: 80, vSwap: -0.9 }, // thick red
  ];
  return combos.map((c) => buildVisChartFramePayload(makeStorySnapshot(c.amp, c.vSwap)).frame);
})();

export default function VisChartDevPage() {
  const searchParams = useSearchParams();
  const mode = searchParams.get("mode") ?? undefined;
  const isStory =
    mode === "story" || process.env.NEXT_PUBLIC_VISCHART_STORY === "1";
  const badge = searchParams.get("badge") ?? "main";

  const [frame, setFrame] = useState<VisChartFrame | null>(null);
  const [debug, setDebug] = useState<FrameDebug>({
    nodes: 0,
    edges: 0,
    ampNullFrac: 0,
    vSwapMin: null,
    vSwapMax: null,
  });
  const [status, setStatus] = useState<"loading" | "ready" | "error" | "empty">(
    "loading"
  );

  const storyIndexRef = useRef(0);

  // Story mode: cycle local frames
  useEffect(() => {
    if (!isStory) return;
    setStatus("ready");
    setFrame(STORY_FRAMES[storyIndexRef.current % STORY_FRAMES.length]);
    setDebug(
      computeDebug(
        makeStorySnapshot(
          [10, 40, 80, 80][storyIndexRef.current % STORY_FRAMES.length],
          [0, 0.4, 0.8, -0.9][storyIndexRef.current % STORY_FRAMES.length]
        )
      )
    );
    const handle = setInterval(() => {
      storyIndexRef.current = (storyIndexRef.current + 1) % STORY_FRAMES.length;
      setFrame(STORY_FRAMES[storyIndexRef.current]);
      setDebug(
        computeDebug(
          makeStorySnapshot(
            [10, 40, 80, 80][storyIndexRef.current],
            [0, 0.4, 0.8, -0.9][storyIndexRef.current]
          )
        )
      );
    }, 2000);
    return () => clearInterval(handle);
  }, [isStory]);

  // Live mode: fetch from canonical fetcher
  useEffect(() => {
    if (isStory) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const load = async () => {
      try {
        setStatus("loading");
        const payload = await fetchVisChartFrame({ badge });
        if (cancelled) return;
        setFrame(payload.frame);
        setDebug(computeDebug(payload.model?.snapshot ?? null));
        setStatus(payload.frame.nodes.length ? "ready" : "empty");
        const interval = Math.max(
          2_000,
          Number(payload.context?.timing?.autoRefreshMs) || 80_000
        );
        timer = window.setTimeout(load, interval);
      } catch (err) {
        if (cancelled) return;
        console.error("VisChart dev fetch failed", err);
        setStatus("error");
        timer = window.setTimeout(load, 15_000);
      }
    };

    load();
    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [badge, isStory]);

  const statusLabel =
    status === "error"
      ? "Loading failed, retrying..."
      : status === "empty"
      ? "No data yet..."
      : "Loading...";

  return (
    <main className="p-4 space-y-3">
      <div className="flex items-baseline justify-between">
        <div>
          <h1 className="text-lg font-semibold">VisChart dev</h1>
          <div className="text-xs opacity-70">
            Mode: {isStory ? "story" : "live"} | badge: {badge}
          </div>
        </div>
        <div className="text-xs space-x-2">
          <span>nodes: {debug.nodes}</span>
          <span>edges: {debug.edges}</span>
          <span>
            amp null: {(debug.ampNullFrac * 100).toFixed(1)}
            %
          </span>
          <span>
            vSwap min/max:{" "}
            {debug.vSwapMin == null ? "–" : debug.vSwapMin.toFixed(2)} /{" "}
            {debug.vSwapMax == null ? "–" : debug.vSwapMax.toFixed(2)}
          </span>
        </div>
      </div>

      <div className="h-[70vh] rounded-2xl border overflow-hidden">
        {frame ? (
          <VisChart frame={frame} />
        ) : (
          <div className="flex h-full items-center justify-center text-sm text-slate-500">
            {statusLabel}
          </div>
        )}
      </div>
    </main>
  );
}
