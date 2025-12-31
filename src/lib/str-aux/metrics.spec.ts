import { describe, it, expect } from "vitest";
import { inertiaFromReturns, weightedFracFlips } from "./metrics";

describe("metrics helpers", () => {
  it("computes weighted fraction of flips", () => {
    const returns = [1, -1, 1, -1];
    const weights = [0, 1, 1, 1];
    const flips = weightedFracFlips(returns, weights);
    expect(flips).toBeCloseTo(1, 6);
  });

  it("computes inertia with weights and signs", () => {
    const returns = [1, 1, -1, -1];
    const weights = [0, 1, 1, 1];
    const inertia = inertiaFromReturns(returns, weights);
    expect(inertia).toBeCloseTo(1 / 3, 6);
  });
});
