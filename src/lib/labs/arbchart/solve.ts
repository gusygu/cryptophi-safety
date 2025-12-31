import { ComputeRequest, ComputeResponse, ArbRoute } from "./types";
import { enforceTerminalCap, passesMinProfit } from "./constraints";

export function computeArb(req: ComputeRequest): ComputeResponse {
  // Sprint 0: mocked routes so UI/route plumbing can be built & tested.
  const now = new Date().toISOString();

  const mocked: ArbRoute[] = (req.origins ?? ["USDT"]).slice(0, 3).map((o, i) => ({
    origin: o,
    terminal: i % 2 === 0 ? "BTC" : "USDT",
    hops: [
      { from: o, to: "ETH", symbol: "ETHUSDT", side: "BUY" },
      { from: "ETH", to: "BTC", symbol: "ETHBTC", side: "SELL" },
    ],
    metrics: {
      grossReturn: 1.004,
      netReturn: 1.002 + i * 0.0003,
      profitBps: 20 + i * 3,
      liquidityScore: 0.8,
    },
    explain: ["mock route (replace in Sprint 2)"],
  }));

  let routes = mocked
    .filter(r => passesMinProfit(r, req.minProfitBps))
    .slice(0, req.topK);

  routes = enforceTerminalCap(routes, req);

  return {
    graphMeta: { coinCount: 0, edgeCount: 0, asOf: now, source: "mock" },
    routes,
  };
}
