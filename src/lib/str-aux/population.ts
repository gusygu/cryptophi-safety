import { clamp01 } from "./metrics";
import type { DensityArrays } from "./types";

const EPS = 1e-12;
const SUB_BINS_PER_SUPER = 16;

export function mapSuperBinsToSubBins(
  topB: number[],
  totalBins = 256,
  subBinsPerSuper = SUB_BINS_PER_SUPER
): number[] {
  const out: number[] = [];
  const maxSuper = Math.ceil(totalBins / subBinsPerSuper);
  const clean = topB.filter((b) => Number.isFinite(b)).map((b) => Math.max(0, Math.min(maxSuper - 1, Math.floor(b))));
  for (const superIdx of clean) {
    const start = superIdx * subBinsPerSuper;
    const end = Math.min(totalBins, start + subBinsPerSuper);
    for (let j = start; j < end; j += 1) out.push(j);
  }
  return out;
}

export function selectTopSuperBins(
  density: number[],
  topN = 8,
  subBinsPerSuper = SUB_BINS_PER_SUPER
): number[] {
  if (!density.length) return [];
  const ranked = density
    .map((v, i) => ({ v: Number(v) || 0, i }))
    .sort((a, b) => (b.v - a.v) || (a.i - b.i));
  const superBins: number[] = [];
  const maxSuper = Math.ceil(density.length / subBinsPerSuper);
  for (const entry of ranked) {
    const superIdx = Math.floor(entry.i / subBinsPerSuper);
    if (!superBins.includes(superIdx)) {
      superBins.push(superIdx);
      if (superBins.length === topN) break;
    }
  }
  if (superBins.length < topN) {
    for (let i = 0; i < maxSuper && superBins.length < topN; i += 1) {
      if (!superBins.includes(i)) superBins.push(i);
    }
  }
  return superBins.slice(0, topN);
}

export type PopulationWeights = {
  pO: number[];
  pV: number[];
  wO: number[];
  wV: number[];
  wPair: number[];
};

export function computePopulationWeights(
  perMarker: DensityArrays[],
  topB_O: number[],
  topB_V: number[],
  bins = 256
): PopulationWeights {
  const indicesO = mapSuperBinsToSubBins(topB_O, bins);
  const indicesV = mapSuperBinsToSubBins(topB_V, bins);
  const pO: number[] = [];
  const pV: number[] = [];
  const wO: number[] = [];
  const wV: number[] = [];
  const wPair: number[] = [];

  for (let t = 0; t < perMarker.length; t += 1) {
    const dO = perMarker[t]?.orders ?? [];
    const dV = perMarker[t]?.volume ?? [];
    let sumO = 0;
    let sumV = 0;
    for (let j = 0; j < dO.length; j += 1) sumO += dO[j] ?? 0;
    for (let j = 0; j < dV.length; j += 1) sumV += dV[j] ?? 0;
    let popO = 0;
    let popV = 0;
    for (const j of indicesO) popO += dO[j] ?? 0;
    for (const j of indicesV) popV += dV[j] ?? 0;
    const pOVal = popO / (sumO + EPS);
    const pVVal = popV / (sumV + EPS);
    const wOVal = clamp01(pOVal);
    const wVVal = clamp01(pVVal);
    pO.push(pOVal);
    pV.push(pVVal);
    wO.push(wOVal);
    wV.push(wVVal);
    if (t === 0) {
      wPair.push(0);
    } else {
      wPair.push(Math.min(wOVal, wO[t - 1]));
    }
  }

  return { pO, pV, wO, wV, wPair };
}
