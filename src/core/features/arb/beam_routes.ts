const DEFAULTS = {
  maxHops: 3,
  beamWidth: 40,
  topKOut: 8,
  routeCountPerOrigin: 3,
  almostNullRefPct: 0.003,
  bridgeGainMin: 0.002,
  kOut: 0.15,
  kIn: 0.15,
  kOw: 0.2,
};

export type BeamEdge = {
  from: string;
  to: string;
  base: number;
  distTerm: number;
  edgeScore: number;
};

export type BeamRoute = {
  path: string[];
  score: number;
  edges: BeamEdge[];
  flags: string[];
  expectedReturn: number;
};

type BeamArgs = {
  coins: string[];
  matrix: number[][];
  wRef: number[];
  DI: number[];
  wWallet: number[];
  maxHops?: number;
  beamWidth?: number;
  topKOut?: number;
  routeCountPerOrigin?: number;
  almostNullRefPct?: number;
  bridgeGainMin?: number;
  kOut?: number;
  kIn?: number;
  kOw?: number;
};

type BeamState = {
  path: number[];
  edges: BeamEdge[];
  score: number;
  negStreak: number;
  usedBridge: boolean;
};

export function computeBeamRoutes(args: BeamArgs): Record<string, BeamRoute[]> {
  const {
    coins,
    matrix,
    wRef,
    DI,
    wWallet,
    maxHops = DEFAULTS.maxHops,
    beamWidth = DEFAULTS.beamWidth,
    topKOut = DEFAULTS.topKOut,
    routeCountPerOrigin = DEFAULTS.routeCountPerOrigin,
    almostNullRefPct = DEFAULTS.almostNullRefPct,
    bridgeGainMin = DEFAULTS.bridgeGainMin,
    kOut = DEFAULTS.kOut,
    kIn = DEFAULTS.kIn,
    kOw = DEFAULTS.kOw,
  } = args;
  const n = coins.length;
  const almostNull = wRef.map((v) => v < almostNullRefPct);
  const routes: Record<string, BeamRoute[]> = {};
  const stateKey = (state: BeamState) => state.path.map((idx) => coins[idx]).join(">");

  for (let origin = 0; origin < n; origin += 1) {
    const originSymbol = coins[origin];
    let beam: BeamState[] = [
      { path: [origin], edges: [], score: 0, negStreak: 0, usedBridge: false },
    ];
    const finalStates: BeamState[] = [];

    for (let depth = 0; depth < maxHops; depth += 1) {
      const nextBeam: BeamState[] = [];
      for (const state of beam) {
        const last = state.path[state.path.length - 1];
        const neighbors = collectTopNeighbors(last, state.path, matrix, topKOut, coins);
        for (const candidate of neighbors) {
          const { to, base } = candidate;
          const newNeg = base < 0 ? state.negStreak + 1 : 0;
          if (newNeg >= 2) continue;
          if (almostNull[to]) {
            if (state.usedBridge) continue;
            if (base < bridgeGainMin) continue;
          }
          const diFrom = DI[last] ?? 0;
          const diTo = DI[to] ?? 0;
          const distTerm = kOut * Math.max(diFrom, 0) + kIn * Math.max(-diTo, 0) - kOw * Math.max(diTo, 0);
          const edgeScore = base + distTerm;
          const edge: BeamEdge = {
            from: coins[last],
            to: coins[to],
            base,
            distTerm,
            edgeScore,
          };
          const nextState: BeamState = {
            path: [...state.path, to],
            edges: [...state.edges, edge],
            score: state.score + edgeScore,
            negStreak: newNeg,
            usedBridge: state.usedBridge || almostNull[to],
          };
          nextBeam.push(nextState);
          if (nextState.path.length > 1 && !almostNull[to]) {
            finalStates.push(nextState);
          }
        }
      }
      if (!nextBeam.length) break;
      nextBeam.sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return stateKey(a).localeCompare(stateKey(b));
      });
      beam = nextBeam.slice(0, beamWidth);
    }

    const uniqueRoutes = dedupeRoutes(finalStates);
    const selected = uniqueRoutes
      .sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return stateKey(a).localeCompare(stateKey(b));
      })
      .slice(0, routeCountPerOrigin)
      .map((state) => toBeamRoute(state, coins));

    routes[originSymbol] = selected;
  }

  return routes;
}

function collectTopNeighbors(
  node: number,
  path: number[],
  matrix: number[][],
  limit: number,
  coins: string[]
) {
  const row = matrix[node] ?? [];
  const candidates: { to: number; base: number }[] = [];
  for (let j = 0; j < row.length; j += 1) {
    if (j === node || path.includes(j)) continue;
    const value = row[j];
    if (!Number.isFinite(value)) continue;
    candidates.push({ to: j, base: value });
  }
  return candidates
    .sort((a, b) => {
      if (b.base !== a.base) return b.base - a.base;
      return coins[a.to]?.localeCompare(coins[b.to] ?? "") ?? 0;
    })
    .slice(0, limit);
}

function dedupeRoutes(states: BeamState[]) {
  const seen = new Set<string>();
  const out: BeamState[] = [];
  for (const state of states) {
    const key = state.path.join("|");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(state);
  }
  return out;
}

function toBeamRoute(state: BeamState, coins: string[]): BeamRoute {
  const path = state.path.map((idx) => coins[idx]);
  const expectedReturn = state.edges.reduce((prod, edge) => prod * edge.base, 1) - 1;
  const flags: string[] = [];
  if (state.usedBridge) flags.push("uses_bridge");
  if (state.edges.some((edge) => edge.base < 0)) flags.push("has_negative_edge");
  return {
    path,
    score: state.score,
    edges: state.edges,
    flags,
    expectedReturn,
  };
}
