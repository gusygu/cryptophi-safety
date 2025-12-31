import type { Sp10 } from "./sp10";
import { computeMarkerConc50, computeMarkerSpread50 } from "./markerScalars";

export type Marker80s = {
  t80_ms: number;
  points: Sp10[];
  markerSpread50: number;
  markerConc50: number;
};

type WindowKey = "40m" | "1h" | "3h";

const WINDOW_SIZES: Record<WindowKey, number> = {
  "40m": 30,
  "1h": 45,
  "3h": 135,
};

type BucketState = {
  t80_ms: number | null;
  points: Sp10[];
};

type SymbolState = {
  pointBucket: BucketState;
  windows: Record<WindowKey, Marker80s[]>;
};

type SpKey = string;
const store = new Map<SpKey, SymbolState>();

export function pushPoint(badge: string, symbol: string, point: Sp10): Marker80s | null {
  const key = buildKey(badge, symbol);
  const state = store.get(key) ?? createState();
  store.set(key, state);

  const bucket = state.pointBucket;
  const t80 = Math.floor(point.t10_ms / 80_000) * 80_000;
  if (bucket.t80_ms == null || bucket.t80_ms !== t80) {
    const marker = bucket.points.length === 8 ? buildMarker(bucket.t80_ms!, bucket.points) : null;
    bucket.t80_ms = t80;
    bucket.points = [point];
    if (marker) {
      pushMarkerToWindows(state, marker);
      return marker;
    }
    return null;
  }

  if (bucket.points.length >= 8) return null;
  bucket.points.push(point);
  if (bucket.points.length === 8) {
    const marker = buildMarker(bucket.t80_ms, bucket.points);
    pushMarkerToWindows(state, marker);
    return marker;
  }
  return null;
}

export function getWindowState(badge: string, symbol: string) {
  const key = buildKey(badge, symbol);
  const state = store.get(key);
  if (!state) {
    return {
      windows: {
        "40m": { size: 0, capacity: WINDOW_SIZES["40m"] },
        "1h": { size: 0, capacity: WINDOW_SIZES["1h"] },
        "3h": { size: 0, capacity: WINDOW_SIZES["3h"] },
      },
      currentBucketCount: 0,
      currentBucketTs: null,
    };
  }
  return {
    windows: {
      "40m": { size: state.windows["40m"].length, capacity: WINDOW_SIZES["40m"] },
      "1h": { size: state.windows["1h"].length, capacity: WINDOW_SIZES["1h"] },
      "3h": { size: state.windows["3h"].length, capacity: WINDOW_SIZES["3h"] },
    },
    currentBucketCount: state.pointBucket.points.length,
    currentBucketTs: state.pointBucket.t80_ms,
  };
}

function createState(): SymbolState {
  return {
    pointBucket: { t80_ms: null, points: [] },
    windows: { "40m": [], "1h": [], "3h": [] },
  };
}

function buildMarker(t80_ms: number, points: Sp10[]): Marker80s {
  return {
    t80_ms,
    points,
    markerSpread50: computeMarkerSpread50(points),
    markerConc50: computeMarkerConc50(points),
  };
}

function pushMarkerToWindows(state: SymbolState, marker: Marker80s) {
  for (const key of Object.keys(WINDOW_SIZES) as WindowKey[]) {
    const win = state.windows[key];
    win.push(marker);
    while (win.length > WINDOW_SIZES[key]) win.shift();
  }
}

function buildKey(badge: string, symbol: string): SpKey {
  const b = String(badge ?? "").trim() || "default";
  const s = String(symbol ?? "").trim().toUpperCase();
  return `${b}:${s}`;
}
