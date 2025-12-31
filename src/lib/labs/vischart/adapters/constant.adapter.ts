// src/core/labs/vischart/adapters/constant.adapter.ts

/**
 * Normalizes a set of non-negative values so their sum equals 1.
 */
export function normalizeToSum(values: number[]): number[] {
  const safe = values.map((v) => (isFinite(v) && v > 0 ? v : 0));
  const sum = safe.reduce((a, b) => a + b, 0);
  if (!sum) return safe.map(() => 0);
  return safe.map((v) => v / sum);
}

/**
 * Area-conserving radius mapping.
 *
 * Given:
 * - totalRadius R
 * - fraction f in [0,1]
 *
 * Ensures:
 *   sum(pi * r_i^2) = pi * R^2
 */
export function radiusFromAreaFraction(params: {
  fraction: number;
  totalRadius: number;
  minRadius?: number;
}): number {
  const { fraction, totalRadius, minRadius = 0 } = params;

  if (!isFinite(fraction) || fraction <= 0) return minRadius;

  const r = totalRadius * Math.sqrt(fraction);
  return Math.max(minRadius, r);
}

// Backward compatibility helper used by older converter code.
export function walletFracToRadiusAreaConserving(
  fraction: number,
  totalRadius: number,
  minRadius?: number
): number {
  return radiusFromAreaFraction({ fraction, totalRadius, minRadius });
}
