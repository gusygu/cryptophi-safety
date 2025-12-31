/* ============================================================================
 * ArbChart Engine — v0.1
 * CryptoPhi / Phase 2
 *
 * Deterministic arbitrage path engine with:
 * - signed value steps
 * - two-negative termination rule
 * - neutral (bridging) steps
 * - terminal coin distribution harmonization
 * ========================================================================== */

export type CoinId = string;

/* ---------------------------------- */
/* Step and Path Types                */
/* ---------------------------------- */

export interface Step {
  from: CoinId;
  to: CoinId;
  value: number; // signed: positive, zero, or negative
}

export interface PathState {
  origin: CoinId;
  current: CoinId;
  steps: Step[];
  profit: number;
  negStreak: number;
}

export interface CandidatePath {
  origin: CoinId;
  terminal: CoinId;
  profit: number;
  neutralCount: number;
  negativeCount: number;
  steps: Step[];
}

/* ---------------------------------- */
/* Value Matrix Interface              */
/* ---------------------------------- */

export interface ValueMatrix {
  coins: CoinId[];
  getValue(from: CoinId, to: CoinId): number | null;
}

/* ---------------------------------- */
/* Engine Parameters                   */
/* ---------------------------------- */

export interface ArbEngineConfig {
  maxDepth: number;
  topK: number;
  lambda: number; // distribution penalty coefficient
}

/* ---------------------------------- */
/* Path Exploration                    */
/* ---------------------------------- */

export function explorePaths(
  matrix: ValueMatrix,
  origin: CoinId,
  config: ArbEngineConfig
): CandidatePath[] {
  const results: CandidatePath[] = [];

  let frontier: PathState[] = [{
    origin,
    current: origin,
    steps: [],
    profit: 0,
    negStreak: 0
  }];

  for (let depth = 0; depth < config.maxDepth; depth++) {
    const nextFrontier: PathState[] = [];

    for (const state of frontier) {
      const from = state.current;

      const candidates = matrix.coins
        .filter(to => to !== from)
        .map(to => {
          const v = matrix.getValue(from, to);
          return v === null ? null : { from, to, value: v };
        })
        .filter(Boolean) as Step[];

      candidates
        .sort((a, b) => b.value - a.value)
        .slice(0, config.topK)
        .forEach(step => {
          let negStreak = state.negStreak;
          let profit = state.profit;

          if (step.value < 0) {
            negStreak += 1;
          } else {
            negStreak = 0;
          }

          if (step.value > 0) {
            profit += step.value;
          }

          // Two-negative termination rule
          if (negStreak >= 2) {
            results.push({
              origin: state.origin,
              terminal: state.current,
              profit: state.profit,
              neutralCount: state.steps.filter(s => s.value === 0).length,
              negativeCount: state.steps.filter(s => s.value < 0).length + 1,
              steps: state.steps
            });
            return;
          }

          nextFrontier.push({
            origin: state.origin,
            current: step.to,
            steps: [...state.steps, step],
            profit,
            negStreak
          });
        });
    }

    frontier = nextFrontier;
  }

  // Finalize surviving paths
  frontier.forEach(state => {
    results.push({
      origin: state.origin,
      terminal: state.current,
      profit: state.profit,
      neutralCount: state.steps.filter(s => s.value === 0).length,
      negativeCount: state.steps.filter(s => s.value < 0).length,
      steps: state.steps
    });
  });

  return results;
}

/* ---------------------------------- */
/* Distribution-Aware Allocation       */
/* ---------------------------------- */

export function allocatePaths(
  candidates: CandidatePath[],
  origins: CoinId[],
  config: ArbEngineConfig
): CandidatePath[] {
  const selected: CandidatePath[] = [];
  const distribution: Record<CoinId, number> = {};

  for (const origin of origins) {
    const paths = candidates.filter(p => p.origin === origin);

    let best: CandidatePath | null = null;
    let bestScore = -Infinity;

    for (const p of paths) {
      const count = distribution[p.terminal] ?? 0;
      const distIndex = count / origins.length;
      const penalty = config.lambda * distIndex * distIndex;
      const score = p.profit - penalty;

      if (score > bestScore) {
        bestScore = score;
        best = p;
      }
    }

    if (best) {
      selected.push(best);
      distribution[best.terminal] =
        (distribution[best.terminal] ?? 0) + 1;
    }
  }

  // Enforce diversity invariant
  const uniqueTerminals = new Set(selected.map(p => p.terminal));
  const minRequired = Math.ceil(origins.length / 2);

  if (uniqueTerminals.size < minRequired) {
    throw new Error(
      `Distribution constraint violated: ${uniqueTerminals.size} < ${minRequired}`
    );
  }

  return selected;
}

/* ---------------------------------- */
/* End of ArbChart Engine              */
/* ---------------------------------- */
