import { describe, expect, it } from "vitest";
import { computeMarkerConc50, computeMarkerSpread50 } from "./markerScalars";
import { buildSp10FromOrderbook, selectTop16 } from "./sp10";

describe("sp10 sampling", () => {
  it("selects top16 deterministically with ties", () => {
    const mass = new Array(256).fill(0);
    mass[5] = 10;
    mass[2] = 10;
    mass[1] = 10;
    mass[3] = 9;
    const top = selectTop16(mass);
    expect(top).toHaveLength(16);
    expect(top[0][0]).toBe(1);
    expect(top[1][0]).toBe(2);
    expect(top[2][0]).toBe(5);
    expect(top[3][0]).toBe(3);
  });

  it("bounds marker scalars to 0..50", () => {
    const bids: [number, number][] = [];
    const asks: [number, number][] = [];
    for (let i = 0; i < 10; i += 1) bids.push([100 + i, 1]);
    for (let i = 0; i < 10; i += 1) asks.push([200 + i, 1]);
    const point = buildSp10FromOrderbook({ bids, asks, ts_ms: 0 }, { L: 10 });
    const points = Array.from({ length: 8 }, () => point);
    const spread = computeMarkerSpread50(points);
    const conc = computeMarkerConc50(points);
    expect(spread).toBeGreaterThanOrEqual(0);
    expect(spread).toBeLessThanOrEqual(50);
    expect(conc).toBeGreaterThanOrEqual(0);
    expect(conc).toBeLessThanOrEqual(50);
  });
});
