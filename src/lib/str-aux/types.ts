export type Individual = {
  px: number;
  qty: number;
  n_orders?: number;
};

export type SamplePoint = {
  bids: Individual[];
  asks: Individual[];
  mid: number;
};

export const SAMPLE_INTERVAL_MS = 10_000;
export const MARKER_INTERVAL_MS = 80_000;
export const MARKER_SAMPLES = 8;
export const WINDOW_MARKERS = 30;

export type Marker = {
  bids: Individual[];
  asks: Individual[];
  ref40: number;
};

export type Window = {
  markers: Marker[];
  individuals: Individual[];
};

export type QuantileRange = {
  lo: number;
  hi: number;
};

export type BinningConfig = {
  bins?: number;
  quantiles?: QuantileRange;
};

export type PriceAxis = {
  lo: number;
  hi: number;
  bins: number;
  step: number;
};

export type DensityArrays = {
  volume: number[];
  orders: number[];
};

export type BinningResult = {
  axis: PriceAxis;
  density: DensityArrays;
};

export type NucleiSelection = {
  subBins: number[];
  superBins: number[];
};

export type NucleiResult = {
  volume: NucleiSelection;
  orders: NucleiSelection;
};

export type NucleiConfig = {
  topN?: number;
  subBinsPerSuper?: number;
};
