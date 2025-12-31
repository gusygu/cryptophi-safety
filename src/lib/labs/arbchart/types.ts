export type Coin = string;

export type MarketEdge = {
  from: Coin;
  to: Coin;
  symbol: string;            // e.g. "ETHUSDT"
  side: "BUY" | "SELL";      // direction as executed
  feeBps: number;            // total fee in basis points
  slipBps: number;           // slippage assumption in bps
  rate: number;              // effective rate (after fee/slip if you decide)
  liquidityScore?: number;   // optional
};

export type MarketGraph = {
  coins: Coin[];
  edges: MarketEdge[];
  // quick lookup adjacency
  out: Record<Coin, MarketEdge[]>;
};

export type RouteHop = {
  from: Coin;
  to: Coin;
  symbol: string;
  side: "BUY" | "SELL";
};

export type ArbRoute = {
  origin: Coin;
  terminal: Coin;
  hops: RouteHop[];
  metrics: {
    grossReturn: number;     // multiplicative (e.g. 1.0123)
    netReturn: number;       // multiplicative after costs
    profitBps: number;       // (netReturn-1)*10000
    maxDrawdownBps?: number; // optional
    liquidityScore?: number; // optional aggregate
  };
  explain?: string[];        // human-readable reasons/notes
};

export type ComputeRequest = {
  origins: Coin[];           // allow multi-origin
  terminals?: Coin[];        // optional allowed terminals
  maxHops: number;
  topK: number;
  minProfitBps: number;
  // anti-concentration: cap the fraction of origins that can share same terminal
  terminalCapRatio?: number; // e.g. 0.35
};

export type ComputeResponse = {
  graphMeta: {
    coinCount: number;
    edgeCount: number;
    asOf: string;            // ISO timestamp
    source: "live" | "cache" | "mock";
  };
  routes: ArbRoute[];
};

export type ExecuteRequest = {
  route: ArbRoute;
  amountIn: number;          // in origin coin units
  dryRun: boolean;
  // safety
  maxTotalNotionalUSD?: number;
  maxSlipBps?: number;
  clientOrderId?: string;
};

export type ExecuteResponse = {
  ok: boolean;
  dryRun: boolean;
  startedAt: string;
  steps: Array<{
    hopIndex: number;
    symbol: string;
    side: "BUY" | "SELL";
    amountIn: number;
    amountOut?: number;
    status: "PLANNED" | "SUBMITTED" | "FILLED" | "FAILED" | "SKIPPED";
    error?: string;
  }>;
  summary?: {
    amountOut?: number;
    estProfitBps?: number;
  };
};
