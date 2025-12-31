import type { BinningConfig, BinningResult, DensityArrays, Individual, PriceAxis, QuantileRange } from "./types";

export const DEFAULT_BINS = 256;
export const DEFAULT_QUANTILES: QuantileRange = { lo: 0.02, hi: 0.98 };

function quantileSorted(sorted: number[], q: number): number {
  if (!sorted.length) {
    throw new Error("quantileSorted requires a non-empty array");
  }
  const clamped = Math.min(1, Math.max(0, q));
  const pos = (sorted.length - 1) * clamped;
  const lower = Math.floor(pos);
  const upper = Math.ceil(pos);
  if (lower === upper) return sorted[lower];
  const weight = pos - lower;
  return sorted[lower] * (1 - weight) + sorted[upper] * weight;
}

export function buildPriceAxis(individuals: Individual[], config: BinningConfig = {}): PriceAxis {
  const bins = config.bins ?? DEFAULT_BINS;
  const range = config.quantiles ?? DEFAULT_QUANTILES;
  if (bins <= 0) throw new Error("buildPriceAxis requires bins > 0");
  if (range.lo >= range.hi) throw new Error("buildPriceAxis requires quantiles lo < hi");
  const prices = individuals.map((i) => i.px).sort((a, b) => a - b);
  if (!prices.length) {
    throw new Error("buildPriceAxis requires at least one individual");
  }
  const lo = quantileSorted(prices, range.lo);
  const hi = quantileSorted(prices, range.hi);
  const step = (hi - lo) / bins;
  return { lo, hi, bins, step };
}

export function binIndex(price: number, axis: PriceAxis): number {
  if (axis.bins <= 1) return 0;
  if (axis.step <= 0) return 0;
  const raw = Math.floor((price - axis.lo) / axis.step);
  if (raw < 0) return 0;
  if (raw >= axis.bins) return axis.bins - 1;
  return raw;
}

export function accumulateDensities(individuals: Individual[], axis: PriceAxis): DensityArrays {
  const volume = new Array(axis.bins).fill(0);
  const orders = new Array(axis.bins).fill(0);
  for (const individual of individuals) {
    const idx = binIndex(individual.px, axis);
    const wV = individual.px * individual.qty;
    const wO =
      typeof individual.n_orders === "number" && Number.isFinite(individual.n_orders)
        ? individual.n_orders
        : 1;
    volume[idx] += wV;
    orders[idx] += wO;
  }
  return { volume, orders };
}

export function binIndividuals(individuals: Individual[], config: BinningConfig = {}): BinningResult {
  const axis = buildPriceAxis(individuals, config);
  const density = accumulateDensities(individuals, axis);
  return { axis, density };
}
