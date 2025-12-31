import { STR_AUX_PARAMS } from "./params";
import {
  ampInternal,
  clamp,
  disruptionFromReturns,
  efficiencyFromDensity,
  emaLast,
  inertiaFromReturns,
  mad,
  regimeEnergy,
  robustSigma,
  weightedFracFlips,
  zAbsFromReturns,
} from "./metrics";
import { computePopulationWeights, mapSuperBinsToSubBins, selectTopSuperBins } from "./population";
import type { DensityArrays } from "./types";

const EPS = 1e-12;

export type StrAuxWindowInputs = {
  ref40: number[];
  perMarker: DensityArrays[];
  windowDensity: DensityArrays;
  topB_O?: number[];
  topB_V?: number[];
  asOf?: string;
};

export type StrAuxStatsResult = {
  window: { markerCount: number; asOf: string | null };
  population: { topB_O: number[]; topB_V: number[]; pO: number[]; pV: number[] };
  metrics: {
    amp_internal: number;
    volt_internal: number;
    disruption_internal: number;
    regime_energy_internal: number;
    efficiency_O: number;
    inertia: number;
    sigma: number;
    zAbs: number;
    bfm: number;
    volt_note?: string;
  };
  debug: {
    r: number[];
    rO: number[];
    rV: number[];
    wO: number[];
    wV: number[];
    wPair: number[];
    topB_O_bins: number[];
    topB_V_bins: number[];
    swing: number;
    flips: number;
    sigma_ref: number;
    regime: ReturnType<typeof regimeEnergy>;
  };
};

export function computeStrAuxStats(inputs: StrAuxWindowInputs): StrAuxStatsResult {
  const markerCount = inputs.ref40.length;
  const asOf = inputs.asOf ?? null;
  const topB_O = inputs.topB_O ?? selectTopSuperBins(inputs.windowDensity.orders);
  const topB_V = inputs.topB_V ?? selectTopSuperBins(inputs.windowDensity.volume);
  const binsO = mapSuperBinsToSubBins(topB_O, inputs.windowDensity.orders.length);
  const binsV = mapSuperBinsToSubBins(topB_V, inputs.windowDensity.volume.length);

  const population = computePopulationWeights(inputs.perMarker, topB_O, topB_V, inputs.windowDensity.orders.length);

  const r: number[] = [];
  const rO: number[] = [];
  const rV: number[] = [];
  for (let t = 0; t < markerCount; t += 1) {
    const prev = t > 0 ? inputs.ref40[t - 1] : inputs.ref40[t];
    const cur = inputs.ref40[t];
    const raw = prev > 0 && cur > 0 ? Math.log(cur / prev) : 0;
    r.push(raw);
    rO.push((population.wO[t] ?? 0) * raw);
    rV.push((population.wV[t] ?? 0) * raw);
  }

  const rWindow = r.slice(1);
  const rOWindow = rO.slice(1);
  const rVWindow = rV.slice(1);

  const efficiency_O = efficiencyFromDensity(inputs.windowDensity.orders, binsO);
  const sigma = robustSigma(rWindow);
  const zAbs = zAbsFromReturns(rOWindow, rOWindow[rOWindow.length - 1] ?? 0);
  const disruption_internal = disruptionFromReturns(rOWindow, rOWindow[rOWindow.length - 1] ?? 0);
  const inertia = inertiaFromReturns(r, population.wPair);

  const swing = mad(rOWindow);
  const sigma_ref = Math.max(swing, EPS);
  const flips = weightedFracFlips(rWindow, population.wPair);
  const amp_internal = ampInternal(swing, flips, sigma_ref);

  const regime = regimeEnergy(rOWindow);
  const regime_energy_internal = regime.regime_energy_internal;

  const bfm = emaLast(rVWindow, STR_AUX_PARAMS.alpha_slow);

  const volt_internal = 0;
  const volt_note = "market reference missing";

  return {
    window: { markerCount, asOf },
    population: {
      topB_O,
      topB_V,
      pO: population.pO.map((v) => clamp(v, 0, 1)),
      pV: population.pV.map((v) => clamp(v, 0, 1)),
    },
    metrics: {
      amp_internal,
      volt_internal,
      disruption_internal,
      regime_energy_internal,
      efficiency_O,
      inertia,
      sigma,
      zAbs,
      bfm,
      volt_note,
    },
    debug: {
      r,
      rO,
      rV,
      wO: population.wO,
      wV: population.wV,
      wPair: population.wPair,
      topB_O_bins: binsO,
      topB_V_bins: binsV,
      swing,
      flips,
      sigma_ref,
      regime,
    },
  };
}
