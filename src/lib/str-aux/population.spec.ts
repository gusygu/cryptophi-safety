import { describe, it, expect } from "vitest";
import { computePopulationWeights, mapSuperBinsToSubBins } from "./population";

describe("population mapping", () => {
  it("maps super bins to sub-bin indices", () => {
    const indices = mapSuperBinsToSubBins([1, 3], 64, 16);
    expect(indices[0]).toBe(16);
    expect(indices[15]).toBe(31);
    expect(indices[16]).toBe(48);
    expect(indices[indices.length - 1]).toBe(63);
  });

  it("computes pO and pV for sparse densities", () => {
    const makeArray = (len: number, fill = 1) => Array.from({ length: len }, () => fill);
    const perMarker = [
      { orders: makeArray(32, 1), volume: makeArray(32, 2) },
      { orders: makeArray(32, 2), volume: makeArray(32, 1) },
    ];
    const { pO, pV, wPair } = computePopulationWeights(perMarker, [0], [1], 32);
    expect(pO[0]).toBeCloseTo(0.5, 6);
    expect(pV[0]).toBeCloseTo(0.5, 6);
    expect(pO[1]).toBeCloseTo(0.5, 6);
    expect(pV[1]).toBeCloseTo(0.5, 6);
    expect(wPair[1]).toBeCloseTo(0.5, 6);
  });
});
