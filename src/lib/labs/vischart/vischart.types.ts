// src/lib/labs/vischart/vischart.types.ts

export type Vec3 = [number, number, number];
export type VisChartSymbol = string;

/* ---------- VISUAL FRAME ---------- */

export type VisChartNode = {
  id: VisChartSymbol;
  position: Vec3;
  size: number;
  color: string;
  walletFrac?: number; // optional normalized weight for display
  wallet?: VisChartNodeInput["wallet"];
};

export type VisChartEdge = {
  from: VisChartSymbol;
  to: VisChartSymbol;
  width: number;
  color: string;
  reactiveColor?: string; // optional runtime override (e.g., hover/alerts)
};

export type VisChartFrame = {
  nodes: VisChartNode[];
  edges: VisChartEdge[];
  t?: number;
};

/* ---------- RAW SNAPSHOT INPUTS (pre-normalization) ---------- */

export type VisChartNodeInput = {
  id: VisChartSymbol;
  position?: Vec3;
  walletFrac?: number; // optional pre-computed fraction of total wallet
  color?: string;
  wallet?: {
    valueUsd?: number;
    amount?: number;
    balance?: number;
    frac?: number;
  };
  inflation?: {
    value?: number;
    tier?: "deflation" | "neutral" | "inflation";
    clusterId?: string;
  };
};

export type VisChartEdgeInput = {
  from: VisChartSymbol;
  to: VisChartSymbol;
  amp?: number;
  vSwap?: number;
  meta?: Record<string, unknown>;
};

export type VisChartStatsSnapshot = {
  t?: number;
  nodes: VisChartNodeInput[];
  edges: VisChartEdgeInput[];
  previewSymbols?: VisChartSymbol[];
  meta?: {
    error?: string;
    coinUniverse?: string[];
    statsTimestamp?: number;
    vectorsTimestamp?: number;
  };
};

export type VisChartBuild = {
  badge: string;
  coins: {
    symbol: string;
    walletValue: number; // normalized
    nodeSize: number; // final visual size
  }[];
  edges: {
    from: string;
    to: string;
    ampIndex: number; // sigmoid-scaled [0..1]
    vSwapIndex: number; // normalized [-1..1]
    width: number; // derived from ampIndex
    color: string; // derived from vSwapIndex (RGB ring)
  }[];
  meta: {
    coinUniverse: string[];
    walletTotal: number;
    statsTimestamp: number;
    vectorsTimestamp: number;
  };
};
