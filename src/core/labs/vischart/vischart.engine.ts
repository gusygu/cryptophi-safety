import { createVisChartController } from "./vischart.controller";
import { createVisChartCycleRunner } from "./vischart.cycle";
import { resolveVisChartSpecifics } from "./vischart.specifics";
import type { VisChartSelection } from "./vischart.specifics";
import type {
  VisChartController,
  VisChartFramePayload,
  VisChartSpecifics,
} from "./vischart.types";

export type VisChartEngineState = {
  payload: VisChartFramePayload | null;
};

export type VisChartEngine = {
  start(): void;
  stop(): void;
  isRunning(): boolean;
  refresh(): void;
  getController(): VisChartController;
  getState(): VisChartEngineState;
  getSpecifics(selection: VisChartSelection): VisChartSpecifics;
  onFrame(cb: (payload: VisChartFramePayload) => void): () => void;
};

export function createVisChartEngine(params: {
  badge: string;
  previewSymbols?: string[];
  initialIntervalMs?: number;
  autoStart?: boolean;
}): VisChartEngine {
  const controller = createVisChartController();

  const state: VisChartEngineState = {
    payload: null,
  };

  const listeners = new Set<(payload: VisChartFramePayload) => void>();

  const notify = (payload: VisChartFramePayload) => {
    for (const cb of listeners) cb(payload);
  };

  const cycle = createVisChartCycleRunner({
    badge: params.badge,
    previewSymbols: params.previewSymbols,
    initialIntervalMs: params.initialIntervalMs,
    onFrame: (payload) => {
      state.payload = payload;
      controller.setFrame(payload.frame);
      notify(payload);
    },
  });

  if (params.autoStart) {
    cycle.start();
  }

  return {
    start: cycle.start,
    stop: cycle.stop,
    isRunning: cycle.isRunning,
    refresh: cycle.triggerOnce,
    getController: () => controller,
    getState: () => state,
    getSpecifics: (selection) =>
      state.payload?.model
        ? resolveVisChartSpecifics(state.payload.model, selection)
        : null,
    onFrame: (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  };
}
