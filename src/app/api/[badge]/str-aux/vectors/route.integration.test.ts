import { describe, it, expect, vi, beforeEach } from "vitest";
import { GET } from "@/app/api/[badge]/str-aux/vectors/route";
import { SamplingStore } from "@/core/features/str-aux/sampling/store";
import type { SamplerConfig, SamplingPoint } from "@/core/features/str-aux/sampling/types";
import { STR_AUX_SAMPLING_CONSTANTS, requiredMarkers } from "@/core/features/str-aux/gating";

vi.mock("@/app/(server)/auth/session", () => ({
  resolveBadgeRequestContext: vi.fn(async () => ({
    ok: true,
    status: 200,
    badge: "test-badge",
    session: { userId: "user-1", isAdmin: false },
    body: {},
  })),
}));

vi.mock("@/lib/settings/server", () => ({
  getEffectiveSettings: vi.fn(async () => ({ coinUniverse: ["BTC", "USDT"] })),
}));

vi.mock("@/lib/server/audit-log", () => ({
  appendUserCycleLog: vi.fn(async () => 1),
  insertStrSamplingLog: vi.fn(async () => undefined),
}));

vi.mock("@/core/db/pool_server", () => ({
  query: vi.fn(async () => ({ rows: [] })),
}));

vi.mock("@/core/features/str-aux/sampling/runtime", () => ({
  ensureSamplingRuntime: () => {},
}));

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

async function seedMarks(store: SamplingStore, marks: number) {
  let ts = store.getPoints(SYMBOL, "40m").slice(-1)[0]?.ts ?? 0;
  for (let m = 0; m < marks; m += 1) {
    for (let i = 0; i < store.expectedPoints; i += 1) {
      await store.collect(SYMBOL, { force: true, point: makePoint(ts) });
      ts += CONFIG.pointIntervalMs;
    }
  }
}

beforeEach(() => {
  (globalThis as any).__STR_AUX_SAMPLING_STORE__ = new SamplingStore(CONFIG);
});

describe("str-aux vectors gating integration", () => {
  it("transitions from not_ready to ready as markers fill the window", async () => {
    const store = (globalThis as any).__STR_AUX_SAMPLING_STORE__ as SamplingStore;
    await store.collect(SYMBOL, { force: true, point: makePoint(0) });

    const req = new Request("http://local.test/api/test/str-aux/vectors?symbols=BTCUSDT");
    const res1 = await GET(req as any, { params: { badge: "test" } });
    const body1 = await res1.json();
    expect(body1.ok).toBe(true);
    expect(body1.gating.state).toBe("not_ready");
    expect(body1.data).toBeNull();

    await seedMarks(store, requiredMarkers());

    const res2 = await GET(req as any, { params: { badge: "test" } });
    const body2 = await res2.json();
    expect(body2.ok).toBe(true);
    expect(body2.gating.state).toBe("ready");
    expect(Array.isArray(body2.vectors)).toBe(true);
    expect(body2.vectors.length).toBeGreaterThan(0);
  });
});
