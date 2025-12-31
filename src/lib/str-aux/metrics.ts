import { STR_AUX_PARAMS } from "./params";

const EPS = 1e-12;

export type RegimeEnergy = {
  static: number;
  growth: number;
  face: "static" | "growth";
  regime_energy_internal: number;
};

export function clamp(value: number, lo: number, hi: number): number {
  if (!Number.isFinite(value)) return lo;
  return Math.max(lo, Math.min(hi, value));
}

export function clamp01(value: number): number {
  return clamp(value, 0, 1);
}

export function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = values
    .map((v, i) => ({ v, i }))
    .sort((a, b) => (a.v - b.v) || (a.i - b.i));
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2) return sorted[mid].v;
  return (sorted[mid - 1].v + sorted[mid].v) / 2;
}

export function mad(values: number[]): number {
  if (!values.length) return 0;
  const med = median(values);
  const deviations = values.map((v) => Math.abs(v - med));
  return median(deviations);
}

export function robustSigma(values: number[]): number {
  return 1.4826 * mad(values);
}

export function efficiencyFromDensity(density: number[], indices: number[]): number {
  let total = 0;
  for (const idx of indices) total += density[idx] ?? 0;
  if (!(total > 0)) return 0;
  let hhi = 0;
  for (const idx of indices) {
    const share = (density[idx] ?? 0) / total;
    hhi += share * share;
  }
  return clamp01(1 - hhi);
}

export function zAbsFromReturns(window: number[], value: number): number {
  if (!window.length) return 0;
  const mu = median(window);
  const spr = mad(window);
  return Math.abs(value - mu) / (spr + EPS);
}

export function disruptionFromReturns(window: number[], value: number, gamma = STR_AUX_PARAMS.gamma): number {
  if (!window.length) return 0;
  const mu = median(window);
  const spr = mad(window);
  const z = Math.abs(value - mu) / (spr + EPS);
  return 100 * clamp01(Math.tanh(gamma * z));
}

export function sign(value: number): number {
  if (value > 0) return 1;
  if (value < 0) return -1;
  return 0;
}

export function inertiaFromReturns(returns: number[], weights: number[]): number {
  if (!returns.length || returns.length !== weights.length) return 0;
  let num = 0;
  let den = 0;
  for (let i = 1; i < returns.length; i += 1) {
    const w = weights[i] ?? 0;
    if (!(w > 0)) continue;
    const s0 = sign(returns[i - 1]);
    const s1 = sign(returns[i]);
    if (s0 === 0 || s1 === 0) {
      den += w;
      continue;
    }
    num += w * s0 * s1;
    den += w;
  }
  return num / (den + EPS);
}

export function weightedFracFlips(returns: number[], weights: number[]): number {
  if (!returns.length || returns.length !== weights.length) return 0;
  let flips = 0;
  let total = 0;
  for (let i = 1; i < returns.length; i += 1) {
    const w = weights[i] ?? 0;
    if (!(w > 0)) continue;
    const s0 = sign(returns[i - 1]);
    const s1 = sign(returns[i]);
    if (s0 === 0 || s1 === 0) {
      total += w;
      continue;
    }
    if (s0 * s1 === -1) flips += w;
    total += w;
  }
  return flips / (total + EPS);
}

export function ampInternal(
  swing: number,
  flips: number,
  sigmaRef: number,
  etaA = STR_AUX_PARAMS.etaA,
  etaF = STR_AUX_PARAMS.etaF
): number {
  const uA = Math.tanh(etaA * swing / (sigmaRef + EPS));
  const uF = Math.tanh(etaF * flips);
  return 100 * clamp01(uA * uF);
}

export function regimeEnergy(window: number[]): RegimeEnergy {
  if (!window.length) {
    return { static: 0, growth: 0, face: "static", regime_energy_internal: 0 };
  }
  const mu = median(window);
  const spread = mad(window);
  const staticU =
    Math.tanh(STR_AUX_PARAMS.beta_s * (1 / (1 + spread))) *
    Math.tanh(STR_AUX_PARAMS.beta_m * (STR_AUX_PARAMS.tau0 / (Math.abs(mu) + EPS)));
  const growthU = Math.tanh(STR_AUX_PARAMS.beta_g * (Math.abs(mu) / (spread + EPS)));
  const staticScore = 100 * clamp01(staticU);
  const growthScore = 100 * clamp01(growthU);
  const face = growthScore > staticScore ? "growth" : "static";
  return {
    static: staticScore,
    growth: growthScore,
    face,
    regime_energy_internal: Math.max(staticScore, growthScore),
  };
}

export function emaLast(values: number[], alpha: number): number {
  if (!values.length) return 0;
  let ema = values[0];
  const a = clamp(alpha, 0, 1);
  for (let i = 1; i < values.length; i += 1) {
    ema = a * values[i] + (1 - a) * ema;
  }
  return ema;
}

export function safeNumber(value: number): number {
  return Number.isFinite(value) ? value : 0;
}
