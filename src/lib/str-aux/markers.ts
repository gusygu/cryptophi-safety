import type { Marker, SamplePoint } from "./types";
import { MARKER_SAMPLES } from "./types";

export function buildMarker(samples: SamplePoint[], expectedSamples = MARKER_SAMPLES): Marker {
  if (samples.length !== expectedSamples) {
    throw new Error(`buildMarker expects ${expectedSamples} samples`);
  }
  const bids: Marker["bids"] = [];
  const asks: Marker["asks"] = [];
  for (const sample of samples) {
    bids.push(...sample.bids);
    asks.push(...sample.asks);
  }
  const ref40 = samples[samples.length - 1].mid;
  return { bids, asks, ref40 };
}
