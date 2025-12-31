// Canonical VisChart coloring references.
// Converters use these to map normalized metrics → actual colors.

export type VisChartVSwapTier =
  | "strongNegative"
  | "mildNegative"
  | "neutral"
  | "mildPositive"
  | "strongPositive";

export type VisChartInflationTier =
  | "deflation"
  | "neutral"
  | "inflation";

export type VisChartAnchorColors = {
  negative: string;
  neutral: string;
  positive: string;
};

/**
 * Thresholds are in normalized vSwap space: [-1, 1].
 * Keep these stable; tweak later when you calibrate stats.
 */
export const VSWAP_TIER_THRESHOLDS = {
  strong: 0.65,
  mild: 0.25,
} as const;

/**
 * Palette for vSwap tiers.
 * (Tiered now; continuous palette later if needed.)
 */
export const VSWAP_TIER_COLORS: Record<VisChartVSwapTier, string> = {
  strongNegative: "#ef4444",
  mildNegative: "#fb923c",
  neutral: "#9ca3af",
  mildPositive: "#67e8f9",
  strongPositive: "#22c55e",
};

// Diverging anchors (blue-neutral, green-positive, red-negative) for continuous mapping.
export const VSWAP_ANCHOR_COLORS: VisChartAnchorColors = {
  neutral: "#1E5BFF", // vivid blue (neutral)
  positive: "#1CFF6A", // green/cyan
  negative: "#FF2A2A", // warm red
};

/**
 * Palette for inflation tiers (node coloring).
 * This is a placeholder; later can be cluster-driven.
 */
export const INFLATION_TIER_COLORS: Record<VisChartInflationTier, string> = {
  deflation: "#ef4444",
  neutral: "#9ca3af",
  inflation: "#22c55e",
};

export function tierVSwap(vSwapNorm: number): VisChartVSwapTier {
  const v = vSwapNorm;

  if (v >= VSWAP_TIER_THRESHOLDS.strong) return "strongPositive";
  if (v >= VSWAP_TIER_THRESHOLDS.mild) return "mildPositive";
  if (v <= -VSWAP_TIER_THRESHOLDS.strong) return "strongNegative";
  if (v <= -VSWAP_TIER_THRESHOLDS.mild) return "mildNegative";
  return "neutral";
}

export function colorFromVSwap(vSwapNorm: number): string {
  return VSWAP_TIER_COLORS[tierVSwap(vSwapNorm)];
}

/* ---------- Continuous diverging helpers ---------- */

function clamp01(v: number) {
  return Math.max(0, Math.min(1, v));
}

function hexToRgb(hex: string): [number, number, number] {
  const normalized = hex.replace("#", "");
  const bigint = parseInt(normalized, 16);
  return [(bigint >> 16) & 255, (bigint >> 8) & 255, bigint & 255];
}

function clamp255(v: number) {
  return Math.max(0, Math.min(255, v));
}

function rgbToHex(rgb: [number, number, number]) {
  return (
    "#" +
    rgb
      .map((c) => clamp255(Math.round(c)))
      .map((c) => c.toString(16).padStart(2, "0"))
      .join("")
  );
}

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

function lerpColorHex(a: string, b: string, t: number) {
  const ca = hexToRgb(a);
  const cb = hexToRgb(b);
  const rgb: [number, number, number] = [
    lerp(ca[0], cb[0], t),
    lerp(ca[1], cb[1], t),
    lerp(ca[2], cb[2], t),
  ];
  return rgbToHex(rgb);
}

/**
 * Continuous diverging map for vSwap in [-1, 1].
 *  v >= 0: blue -> green
 *  v < 0:  blue -> red
 */
export function colorFromVSwapDiverging(
  vSwapNorm: number,
  anchors: VisChartAnchorColors = VSWAP_ANCHOR_COLORS
): string {
  const v = Math.max(-1, Math.min(1, vSwapNorm));
  if (!isFinite(v)) return anchors.neutral;
  if (v >= 0) {
    return lerpColorHex(anchors.neutral, anchors.positive, v);
  }
  return lerpColorHex(anchors.neutral, anchors.negative, Math.abs(v));
}
