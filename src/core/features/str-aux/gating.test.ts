import { describe, it, expect } from "vitest";
import { SamplingStore } from "@/core/features/str-aux/sampling/store";
import type { SamplerConfig, SamplingPoint } from "@/core/features/str-aux/sampling/types";
import {
  evaluateStrAuxGating,
  requiredMarkers,
  STR_AUX_SAMPLING_CONSTANTS,
} from "@/core/features/str-aux/gating";

const SYMBOL = "BTCUSDT";

const CONFIG: SamplerConfig = {
  pointIntervalMs: STR_AUX_SAMPLING_CONSTANTS.pointSeconds * 1_000,
  cycleDurationMs: STR_AUX_SAMPLING_CONSTANTS.markerSeconds * 1_000,
  windows: {
    "40m": {
      durationMs: STR_AUX_SAMPLING_CONSTANTS.windowMinutes * 60 * 1_000,
      capacity: requiredMarkers(),
    },
    "1h": {
      durationMs: 60 * 60 * 1_000,
      capacity: Math.ceil((60 * 60) / STR_AUX_SAMPLING_CONSTANTS.markerSeconds),
    },
    "3h": {
      durationMs: 3 * 60 * 60 * 1_000,
      capacity: Math.ceil((3 * 60 * 60) / STR_AUX_SAMPLING_CONSTANTS.markerSeconds),
    },
  },
};

function makePoint(ts: number): SamplingPoint {
  const mid = 100 + ts / 1_000_000;
  const bucketStart = Math.floor(ts / CONFIG.pointIntervalMs) * CONFIG.pointIntervalMs;
  const bucketEnd = bucketStart + CONFIG.pointIntervalMs;
  return {
    symbol: SYMBOL,
    ts,
    mid,
    bestBid: mid - 0.1,
    bestAsk: mid + 0.1,
    spread: 0.2,
    bidVolume: 10,
    askVolume: 12,
    bucketStart,
    bucketEnd,
    book: {
      bids: [{ price: mid - 0.3, qty: 5 }],
      asks: [{ price: mid + 0.3, qty: 6 }],
    },
  };
}

async function seedMarks(store: SamplingStore, marks: number, opts: { gapAfter?: number } = {}) {
  let ts = store.getPoints(SYMBOL, "40m").slice(-1)[0]?.ts ?? 0;
  for (let m = 0; m < marks; m += 1) {
    for (let i = 0; i < store.expectedPoints; i += 1) {
      await store.collect(SYMBOL, { force: true, point: makePoint(ts) });
      ts += CONFIG.pointIntervalMs;
    }
    if (opts.gapAfter != null && m === opts.gapAfter) {
      ts += CONFIG.cycleDurationMs * 2;
    }
  }
}

describe("evaluateStrAuxGating", () => {
  it("flags insufficient points when nothing collected", () => {
    const store = new SamplingStore(CONFIG);
    const gating = evaluateStrAuxGating({ sampler: store, symbol: SYMBOL, window: "40m" });
    expect(gating.state).toBe("not_ready");
    expect(gating.reason).toBe("INSUFFICIENT_POINTS");
  });

  it("flags incomplete marker when only partial points exist", async () => {
    const store = new SamplingStore(CONFIG);
    await store.collect(SYMBOL, { force: true, point: makePoint(0) });
    const gating = evaluateStrAuxGating({ sampler: store, symbol: SYMBOL, window: "40m" });
    expect(gating.state).toBe("not_ready");
    expect(gating.reason).toBe("INCOMPLETE_MARKER");
  });

  it("flags insufficient window when only one full marker exists", async () => {
    const store = new SamplingStore(CONFIG);
    await seedMarks(store, 1);
    const gating = evaluateStrAuxGating({ sampler: store, symbol: SYMBOL, window: "40m" });
    expect(gating.state).toBe("not_ready");
    expect(gating.reason).toBe("INSUFFICIENT_WINDOW");
  });

  it("returns ready after full 40m window without gaps", async () => {
    const store = new SamplingStore(CONFIG);
    await seedMarks(store, requiredMarkers());
    const gating = evaluateStrAuxGating({ sampler: store, symbol: SYMBOL, window: "40m" });
    expect(gating.state).toBe("ready");
    expect(gating.reason).toBe("OK");
    expect(gating.counts.windowMarkers).toBeGreaterThanOrEqual(requiredMarkers());
  });

  it("detects gaps inside the marker window", async () => {
    const store = new SamplingStore(CONFIG);
    await seedMarks(store, requiredMarkers(), { gapAfter: 3 });
    const gating = evaluateStrAuxGating({ sampler: store, symbol: SYMBOL, window: "40m" });
    expect(gating.state).toBe("not_ready");
    expect(gating.reason).toBe("GAPS_DETECTED");
  });
});
