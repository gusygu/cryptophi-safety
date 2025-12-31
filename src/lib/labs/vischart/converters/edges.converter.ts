// src/core/labs/vischart/converters/edges.convert.ts

import { VISCHART_DIMENSIONS } from "../fixtures/dimensions.frame";
import { standardizeAmpVSwap, type StandardizeAmpVSwapOpts } from "../adapters/normal.adapter";
import type { VisChartBuild, VisChartEdgeInput } from "../vischart.types";

const EDGE_COLOR_BLUE = [30, 91, 255] as const;
const EDGE_COLOR_GREEN = [34, 197, 94] as const;
const EDGE_COLOR_RED = [239, 68, 68] as const;

function clamp01(v: number) {
  return Math.max(0, Math.min(1, v));
}

function lerp(a: number, b: number, t: number) {
  return Math.round(a + (b - a) * t);
}

function rgbToCss(rgb: readonly [number, number, number]) {
  return `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
}

function mixRgb(
  from: readonly [number, number, number],
  to: readonly [number, number, number],
  t: number
) {
  return [
    lerp(from[0], to[0], t),
    lerp(from[1], to[1], t),
    lerp(from[2], to[2], t),
  ] as const;
}

export function colorFromVSwapIndex(vSwapIndex: number): string {
  if (!Number.isFinite(vSwapIndex) || vSwapIndex === 0) return rgbToCss(EDGE_COLOR_BLUE);
  if (vSwapIndex > 0) {
    const t = clamp01(vSwapIndex);
    return rgbToCss(mixRgb(EDGE_COLOR_BLUE, EDGE_COLOR_GREEN, t));
  }
  const t = clamp01(Math.abs(vSwapIndex));
  return rgbToCss(mixRgb(EDGE_COLOR_BLUE, EDGE_COLOR_RED, t));
}

export function widthFromAmpIndex(
  ampIndex: number,
  dimensions: typeof VISCHART_DIMENSIONS.edge
) {
  const minWidth = Number.isFinite(dimensions.minWidth) ? dimensions.minWidth : 0.9;
  const maxWidth = Number.isFinite(dimensions.maxWidth) ? dimensions.maxWidth : 6.5;
  return minWidth + clamp01(ampIndex) * (maxWidth - minWidth);
}

export function buildVisChartEdges(params: {
  edges: VisChartEdgeInput[];
  coinUniverse: string[];
  dimensions?: typeof VISCHART_DIMENSIONS.edge;
  opts?: StandardizeAmpVSwapOpts;
}): {
  edges: VisChartBuild["edges"];
  missingAmp: number;
  missingVSwap: number;
} {
  const { edges, coinUniverse, dimensions = VISCHART_DIMENSIONS.edge, opts } = params;
  const coinSet = new Set(coinUniverse.map((c) => String(c).toUpperCase()));
  let missingAmp = 0;
  let missingVSwap = 0;

  const list: VisChartBuild["edges"] = [];
  for (const edge of edges) {
    const from = String(edge.from ?? "").toUpperCase();
    const to = String(edge.to ?? "").toUpperCase();
    if (!from || !to || !coinSet.has(from) || !coinSet.has(to)) continue;

    if (typeof edge.amp !== "number" || !Number.isFinite(edge.amp)) missingAmp += 1;
    if (typeof edge.vSwap !== "number" || !Number.isFinite(edge.vSwap)) missingVSwap += 1;

    const { ampIndex, vSwapIndex } = standardizeAmpVSwap(edge.amp, edge.vSwap, opts);
    const width = widthFromAmpIndex(ampIndex, dimensions);
    const color = colorFromVSwapIndex(vSwapIndex);

    list.push({
      from,
      to,
      ampIndex,
      vSwapIndex,
      width,
      color,
    });
  }

  return { edges: list, missingAmp, missingVSwap };
}
