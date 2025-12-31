import { BIN_COUNT, DEFAULT_DEPTH, TOP16 } from "./obConstants";

export type Level = { px: number; qty: number; side: "bid" | "ask" };
export type BinIndex = number;
export type SparseBinTuple = readonly [BinIndex, number];
export type SparseDist = readonly SparseBinTuple[];

export type Sp10 = {
  t10_ms: number;
  depth: { bids: Level[]; asks: Level[] };
  axis: { lo: number; hi: number; step: number };
  top16Count: SparseDist;
  top16Vol: SparseDist;
  packCount: { bids: Level[]; asks: Level[] };
  packVol: { bids: Level[]; asks: Level[] };
};

export function buildSp10FromOrderbook(
  input: { bids: [number, number][]; asks: [number, number][]; ts_ms: number },
  opts?: { L?: number }
): Sp10 {
  const depth = Number.isFinite(opts?.L) ? Math.max(1, Math.floor(opts?.L as number)) : DEFAULT_DEPTH;
  if (!Array.isArray(input?.bids) || !Array.isArray(input?.asks)) {
    throw new Error("invalid_orderbook");
  }
  if (input.bids.length < depth || input.asks.length < depth) {
    throw new Error("depth_too_shallow");
  }

  const bids = parseLevels(input.bids.slice(0, depth), "bid");
  const asks = parseLevels(input.asks.slice(0, depth), "ask");
  if (bids.length < depth || asks.length < depth) {
    throw new Error("depth_too_shallow");
  }

  bids.sort((a, b) => b.px - a.px);
  asks.sort((a, b) => a.px - b.px);

  const levels = [...bids, ...asks];
  const axis = buildAxis(levels);
  const countMass = new Array(BIN_COUNT).fill(0);
  const volMass = new Array(BIN_COUNT).fill(0);
  const binMap = new Map<Level, number>();

  for (const lvl of levels) {
    const j = binIndex(lvl.px, axis);
    binMap.set(lvl, j);
    countMass[j] += 1;
    volMass[j] += lvl.px * lvl.qty;
  }

  const top16Count = selectTop16(countMass);
  const top16Vol = selectTop16(volMass);

  const topCountSet = new Set(top16Count.map(([j]) => j));
  const topVolSet = new Set(top16Vol.map(([j]) => j));

  const packCount = {
    bids: bids.filter((lvl) => topCountSet.has(binMap.get(lvl) ?? -1)),
    asks: asks.filter((lvl) => topCountSet.has(binMap.get(lvl) ?? -1)),
  };
  const packVol = {
    bids: bids.filter((lvl) => topVolSet.has(binMap.get(lvl) ?? -1)),
    asks: asks.filter((lvl) => topVolSet.has(binMap.get(lvl) ?? -1)),
  };

  return {
    t10_ms: Math.floor(Number(input.ts_ms) / 10_000) * 10_000,
    depth: { bids, asks },
    axis,
    top16Count,
    top16Vol,
    packCount,
    packVol,
  };
}

export function buildAxis(levels: Level[]): { lo: number; hi: number; step: number } {
  if (!levels.length) {
    throw new Error("empty_levels");
  }
  let lo = Number.POSITIVE_INFINITY;
  let hi = Number.NEGATIVE_INFINITY;
  for (const lvl of levels) {
    if (!Number.isFinite(lvl.px)) continue;
    lo = Math.min(lo, lvl.px);
    hi = Math.max(hi, lvl.px);
  }
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
    throw new Error("invalid_prices");
  }
  if (hi === lo) {
    return { lo, hi, step: 1 };
  }
  return { lo, hi, step: (hi - lo) / BIN_COUNT };
}

export function binIndex(px: number, axis: { lo: number; step: number }): number {
  if (!Number.isFinite(px)) return 0;
  if (!Number.isFinite(axis.step) || axis.step <= 0) return 0;
  const raw = Math.floor((px - axis.lo) / axis.step);
  if (raw < 0) return 0;
  if (raw >= BIN_COUNT) return BIN_COUNT - 1;
  return raw;
}

export function selectTop16(mass: number[]): SparseDist {
  const ranked = mass
    .map((v, j) => ({ j, v: Number(v) || 0 }))
    .filter((row) => row.v > 0)
    .sort((a, b) => (b.v - a.v) || (a.j - b.j));

  const out: SparseBinTuple[] = [];
  const used = new Set<number>();
  for (const row of ranked) {
    out.push([row.j, row.v]);
    used.add(row.j);
    if (out.length === TOP16) break;
  }
  for (let j = 0; j < BIN_COUNT && out.length < TOP16; j += 1) {
    if (used.has(j)) continue;
    out.push([j, 0]);
    used.add(j);
  }
  return out;
}

function parseLevels(rows: [number, number][], side: "bid" | "ask"): Level[] {
  const out: Level[] = [];
  for (const row of rows) {
    const px = Number(row?.[0]);
    const qty = Number(row?.[1]);
    if (!Number.isFinite(px) || !Number.isFinite(qty) || qty <= 0) continue;
    out.push({ px, qty, side });
  }
  return out;
}
