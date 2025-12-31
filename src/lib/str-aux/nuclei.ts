import type { DensityArrays, NucleiConfig, NucleiResult } from "./types";

const DEFAULT_TOP_N = 8;
const DEFAULT_SUB_BINS_PER_SUPER = 16;

function topSubBins(density: number[], topN: number): number[] {
  if (density.length < topN) {
    throw new Error("topSubBins requires density length >= topN");
  }
  const ranked = density
    .map((v, i) => ({ i, v }))
    .sort((a, b) => (b.v - a.v) || (a.i - b.i))
    .slice(0, topN)
    .map((entry) => entry.i);
  return ranked;
}

export function promoteToSuperBins(subBins: number[], subBinsPerSuper = DEFAULT_SUB_BINS_PER_SUPER): number[] {
  if (subBinsPerSuper <= 0) throw new Error("promoteToSuperBins requires subBinsPerSuper > 0");
  return subBins.map((i) => Math.floor(i / subBinsPerSuper));
}

export function selectNuclei(density: DensityArrays, config: NucleiConfig = {}): NucleiResult {
  const topN = config.topN ?? DEFAULT_TOP_N;
  const subBinsPerSuper = config.subBinsPerSuper ?? DEFAULT_SUB_BINS_PER_SUPER;
  const volumeSubBins = topSubBins(density.volume, topN);
  const ordersSubBins = topSubBins(density.orders, topN);
  return {
    volume: {
      subBins: volumeSubBins,
      superBins: promoteToSuperBins(volumeSubBins, subBinsPerSuper),
    },
    orders: {
      subBins: ordersSubBins,
      superBins: promoteToSuperBins(ordersSubBins, subBinsPerSuper),
    },
  };
}
