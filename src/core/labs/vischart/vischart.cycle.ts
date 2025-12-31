import type {
  VisChartCycle,
  VisChartCycleConfig,
  VisChartCycleEvent,
  VisChartCycleRunner,
  VisChartCycleRunnerState,
  VisChartFramePayload,
} from "./vischart.types";
import { fetchVisChartFrame } from "./vischart.fetcher";

function now() {
  return Date.now();
}

function clampInterval(ms: number) {
  if (!isFinite(ms) || ms <= 0) return 80_000;
  return Math.max(2_000, Math.floor(ms));
}

export function createVisChartCycle(config: VisChartCycleConfig): VisChartCycle {
  let intervalMs = clampInterval(config.intervalMs);
  let timer: ReturnType<typeof setInterval> | null = null;
  let tickId = 0;

  const listeners = new Set<(ev: VisChartCycleEvent) => void>();

  const emit = (ev: VisChartCycleEvent) => {
    for (const cb of listeners) cb(ev);
  };

  const tick = () => {
    tickId += 1;
    emit({ type: "tick", tickId, at: now() });
  };

  const start = () => {
    if (timer) return;
    emit({ type: "start", at: now() });
    if (config.runImmediately) tick();
    timer = setInterval(tick, intervalMs);
  };

  const stop = () => {
    if (!timer) return;
    clearInterval(timer);
    timer = null;
    emit({ type: "stop", at: now() });
  };

  const setIntervalMs = (ms: number) => {
    const next = clampInterval(ms);
    intervalMs = next;
    emit({ type: "resync", at: now(), intervalMs: next });
    if (timer) {
      stop();
      timer = setInterval(tick, intervalMs);
      emit({ type: "start", at: now() });
    }
  };

  const onEvent = (cb: (ev: VisChartCycleEvent) => void) => {
    listeners.add(cb);
    return () => listeners.delete(cb);
  };

  return {
    start,
    stop,
    isRunning: () => Boolean(timer),
    setIntervalMs,
    onEvent,
  };
}

export function createVisChartCycleRunner(params: {
  badge: string;
  previewSymbols?: string[];
  onFrame: (payload: VisChartFramePayload) => void;
  initialIntervalMs?: number;
}): VisChartCycleRunner {
  const { badge, previewSymbols, onFrame } = params;
  let currentInterval = clampInterval(params.initialIntervalMs ?? 80_000);

  const cycle = createVisChartCycle({
    intervalMs: currentInterval,
    runImmediately: true,
  });

  const state: VisChartCycleRunnerState = {
    status: "idle",
    tickId: 0,
    lastAt: 0,
    error: null,
  };

  let inflight: Promise<void> | null = null;

  const run = async (tickId: number) => {
    if (inflight) return inflight;

    state.status = "loading";
    state.error = null;
    state.tickId = tickId;
    state.lastAt = Date.now();

    inflight = fetchVisChartFrame({ badge, previewSymbols })
      .then((payload) => {
        state.status = "ready";
        const ms = clampInterval(payload.context?.timing?.autoRefreshMs);
        if (ms !== currentInterval) {
          currentInterval = ms;
          cycle.setIntervalMs(ms);
        }
        onFrame(payload);
      })
      .catch((err) => {
        state.status = "error";
        state.error = err;
      })
      .finally(() => {
        inflight = null;
      });

    return inflight;
  };

  cycle.onEvent((ev) => {
    if (ev.type === "tick") run(ev.tickId);
    if (ev.type === "start" && params.initialIntervalMs === undefined) {
      run(state.tickId + 1);
    }
  });

  return {
    start: cycle.start,
    stop: cycle.stop,
    isRunning: cycle.isRunning,
    getState: () => state,
    triggerOnce: () => run(state.tickId + 1),
  };
}
