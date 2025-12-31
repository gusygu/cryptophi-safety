// src/core/labs/vischart/adapters/normal.adapter.ts

/**
 * Utilities for metrics assumed to follow a roughly normal distribution.
 * These functions DO NOT assume exact Gaussianity — only central tendency.
 */

/**
 * Clamp helper.
 */
function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export type StandardizeAmpVSwapOpts = {
  k?: number;
};

// k controls the steepness of the amp sigmoid. Higher k = sharper curve.
const DEFAULT_AMP_SIGMOID_K = 8;

/**
 * Stable standardization for amp (thickness) and vSwap (color).
 *  - amp: raw, null/NaN -> 0, then sigmoid
 *  - vSwap: clamp to [-1, 1]
 */
export function standardizeAmpVSwap(
  amp: number | null | undefined,
  vSwap: number | null | undefined,
  opts: StandardizeAmpVSwapOpts = {}
): { ampIndex: number; vSwapIndex: number } {
  const k = Number.isFinite(opts.k) ? (opts.k as number) : DEFAULT_AMP_SIGMOID_K;

  const ampRaw = typeof amp === "number" && isFinite(amp) ? amp : 0;
  const ampIndex = 1 / (1 + Math.exp(-k * ampRaw));

  const vRaw = typeof vSwap === "number" && isFinite(vSwap) ? vSwap : 0;
  const vSwapIndex = clamp(vRaw, -1, 1);

  return { ampIndex, vSwapIndex };
}

/**
 * Maps a positive metric to [0,1], assuming values cluster around a mean.
 *
 * Interpretation:
 * - mean ≈ 0.5
 * - values below mean → < 0.5
 * - values above mean → > 0.5
 *
 * This is intentionally soft and monotonic.
 */
export function normalizeNormal01(params: {
  value: number;
  mean: number;
  spread: number; // analogous to std dev, but not strict
}): number {
  const { value, mean, spread } = params;

  if (!isFinite(value) || spread <= 0) return 0.5;

  // z-like score
  const z = (value - mean) / spread;

  // squash to (0,1) using tanh
  const s = 0.5 * (1 + Math.tanh(z));

  return clamp(s, 0, 1);
}

/**
 * Maps a signed metric to [-1,1], symmetric around zero.
 *
 * Interpretation:
 * - value ≈ 0 → neutral
 * - positive → direction A
 * - negative → direction B
 */
export function normalizeNormalSigned(params: {
  value: number;
  spread: number;
}): number {
  const { value, spread } = params;

  if (!isFinite(value) || spread <= 0) return 0;

  const z = value / spread;

  // symmetric squash
  const s = Math.tanh(z);

  return clamp(s, -1, 1);
}

// Dev-only smoke checks for the amp/vSwap standardizer.
if (typeof process !== "undefined" && process.env?.NODE_ENV === "development") {
  const zero = standardizeAmpVSwap(null, 0);
  console.assert(
    zero.ampIndex < 0.51 && zero.vSwapIndex === 0,
    "standardizeAmpVSwap(null,0) baseline failed"
  );

  const pos = standardizeAmpVSwap(1, 1);
  console.assert(
    pos.ampIndex > 0.7 && pos.vSwapIndex === 1,
    "standardizeAmpVSwap(1,1) high/positive failed"
  );

  const neg = standardizeAmpVSwap(1, -1);
  console.assert(
    neg.ampIndex > 0.7 && neg.vSwapIndex === -1,
    "standardizeAmpVSwap(1,-1) high/negative failed"
  );
}
