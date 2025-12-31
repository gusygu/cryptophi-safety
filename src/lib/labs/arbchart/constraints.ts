import { ArbRoute, ComputeRequest } from "./types";

export function passesMinProfit(route: ArbRoute, minProfitBps: number): boolean {
  return route.metrics.profitBps >= minProfitBps;
}

/**
 * Enforces: "algorithm cannot result in wealth concentration in a single coin"
 * Simple form: at most terminalCapRatio of selected routes can share the same terminal.
 * More advanced variants later: entropy / HHI constraints, per-origin diversification, etc.
 */
export function enforceTerminalCap(
  routes: ArbRoute[],
  req: ComputeRequest
): ArbRoute[] {
  const capRatio = req.terminalCapRatio ?? 1;
  if (capRatio >= 1) return routes;

  const maxPerTerminal = Math.max(1, Math.floor(req.origins.length * capRatio));
  const counts: Record<string, number> = {};
  const kept: ArbRoute[] = [];

  for (const r of routes) {
    const t = r.terminal;
    const c = counts[t] ?? 0;
    if (c >= maxPerTerminal) continue;
    counts[t] = c + 1;
    kept.push(r);
  }
  return kept;
}
