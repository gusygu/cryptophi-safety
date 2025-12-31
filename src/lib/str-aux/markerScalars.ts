import { BIN_COUNT, EPS, K_SPREAD } from "./obConstants";
import { binIndex, type Sp10 } from "./sp10";

export function computeMarkerSpread50(points: Sp10[], kSpread = K_SPREAD): number {
  const prices: number[] = [];
  for (const point of points) {
    for (const lvl of point.packCount.bids) prices.push(lvl.px);
    for (const lvl of point.packCount.asks) prices.push(lvl.px);
  }
  if (!prices.length) return 0;
  let lo = Number.POSITIVE_INFINITY;
  let hi = Number.NEGATIVE_INFINITY;
  for (const px of prices) {
    if (!Number.isFinite(px)) continue;
    lo = Math.min(lo, px);
    hi = Math.max(hi, px);
  }
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return 0;
  const mid = (lo + hi) / 2;
  const spreadRatio = (hi - lo) / (Math.abs(mid) + EPS);
  const u = Math.tanh(kSpread * spreadRatio);
  return 50 * clamp01(u);
}

export function computeMarkerConc50(points: Sp10[]): number {
  const counts = new Array(BIN_COUNT).fill(0);
  for (const point of points) {
    const levels = [...point.depth.bids, ...point.depth.asks];
    for (const lvl of levels) {
      const j = binIndex(lvl.px, point.axis);
      counts[j] += 1;
    }
  }
  let sum = 0;
  for (const v of counts) sum += v;
  if (sum <= 0) return 0;
  let hhi = 0;
  for (const v of counts) {
    const p = v / sum;
    hhi += p * p;
  }
  const base = 1 / BIN_COUNT;
  const raw = (hhi - base) / (1 - base);
  return 50 * clamp01(raw);
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}
