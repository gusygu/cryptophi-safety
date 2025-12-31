import type { Individual, SamplePoint } from "./types";

export type SamplePointInput = {
  bids: Individual[];
  asks: Individual[];
  mid?: number;
};

export function midFromBook(bids: Individual[], asks: Individual[]): number {
  if (!bids.length || !asks.length) {
    throw new Error("midFromBook requires at least one bid and one ask");
  }
  let bestBid = bids[0].px;
  let bestAsk = asks[0].px;
  for (let i = 1; i < bids.length; i += 1) {
    const px = bids[i].px;
    if (px > bestBid) bestBid = px;
  }
  for (let i = 1; i < asks.length; i += 1) {
    const px = asks[i].px;
    if (px < bestAsk) bestAsk = px;
  }
  return (bestBid + bestAsk) / 2;
}

export function createSamplePoint(input: SamplePointInput): SamplePoint {
  const mid = input.mid ?? midFromBook(input.bids, input.asks);
  return {
    bids: input.bids,
    asks: input.asks,
    mid,
  };
}
