import { computeBeamRoutes, BeamRoute } from "./beam_routes";
import { arbInputFromMatrices, ArbMatrixAdapter } from "./adapters/fromMatrices";

export type MatValues = Record<string, Record<string, number | null>>;

export type ArbChartInput = {
  coins: string[];
  coinUniverse: string[];
  matricesByKind: Record<string, MatValues>;
  pct_ref: MatValues;
  id_pct: MatValues;
  balances: Record<string, number>;
  matrixKind?: string;
  maxHops?: number;
  beamWidth?: number;
  topKOut?: number;
  routeCountPerOrigin?: number;
};

export type ArbChartResult = {
  coins: string[];
  coinUniverse: string[];
  coinIndex: Record<string, number>;
  matricesByKind: Record<string, number[][]>;
  availableMatrixKinds: string[];
  selectedMatrixKind: string;
  wWallet: number[];
  wRef: number[];
  DI: number[];
  routesByOrigin: Record<string, BeamRoute[]>;
  plan: {
    rankedRoutes: BeamRoute[];
    weights: {
      before: number[];
      target: number[];
      after: number[];
    };
    distribution: {
      DI: number[];
      DI_global: number;
    };
    concentrationReport: {
      topHalfSum: number;
      maxCoinShare: number;
      ok: boolean;
    };
  };
};

export function toDenseMatrix(coins: string[], values?: MatValues | null): number[][] {
  const n = coins.length;
  const grid: number[][] = Array.from({ length: n }, () => Array(n).fill(0));
  const coinIndex = new Map<string, number>();
  for (let i = 0; i < n; i += 1) {
    coinIndex.set(coins[i]!, i);
  }

  if (!values) return grid;
  for (const [base, row] of Object.entries(values)) {
    const i = coinIndex.get(base.toUpperCase());
    if (i == null) continue;
    for (const [quote, raw] of Object.entries(row ?? {})) {
      const j = coinIndex.get(quote.toUpperCase());
      if (j == null) continue;
      const num = Number(raw);
      grid[i][j] = Number.isFinite(num) ? num : 0;
    }
  }
  return grid;
}

export function runArbChart(input: ArbChartInput): ArbChartResult {
  const coins = input.coins.map((c) => c.toUpperCase());
  const matricesByKindGrid = buildMatricesByKind(coins, input.matricesByKind);
  const availableMatrixKinds = Object.keys(matricesByKindGrid);
  const selectedMatrixKind =
    (input.matrixKind && availableMatrixKinds.includes(input.matrixKind))
      ? input.matrixKind
      : availableMatrixKinds.includes("ref")
        ? "ref"
        : availableMatrixKinds[0] ?? "ref";
  const selectedMatrix = matricesByKindGrid[selectedMatrixKind] ?? matricesByKindGrid.ref ?? [];

  const numeraire = pickNumeraire(coins);
  const pctRefVec = vectorFromValues(coins, input.pct_ref, numeraire);
  const idPctVec = vectorFromValues(coins, input.id_pct, numeraire);
  const wRef = computeReferenceWeights(pctRefVec, idPctVec, coins.length);

  const values = resolveValuations(matricesByKindGrid, coins, numeraire);
  const balances = coins.map((coin) => normalizeNumber(input.balances[coin] ?? input.balances[coin.toUpperCase()] ?? 0));
  const wWallet = computeWalletWeights(balances, values);
  const DI = coins.map((_, i) => wWallet[i] - (wRef[i] ?? 0));

  const routesByOrigin = computeBeamRoutes({
    coins,
    matrix: selectedMatrix,
    wRef,
    DI,
    wWallet,
    maxHops: input.maxHops,
    beamWidth: input.beamWidth,
    topKOut: input.topKOut,
    routeCountPerOrigin: input.routeCountPerOrigin,
  });

  const flattened = Object.values(routesByOrigin).flat();
  const rankedRoutes = [...flattened]
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.path.join(">").localeCompare(b.path.join(">"));
    })
    .slice(0, 20);

  const DI_global = 0.5 * DI.reduce((sum, d) => sum + Math.abs(d), 0);
  const concentrationReport = {
    topHalfSum: topHalfWeightSum(wWallet),
    maxCoinShare: Math.max(...wWallet, 0),
    ok: topHalfWeightSum(wWallet) < 0.4,
  };

  const plan = {
    rankedRoutes,
    weights: {
      before: wWallet,
      target: wRef,
      after: wWallet,
    },
    distribution: {
      DI,
      DI_global,
    },
    concentrationReport,
  };

  return {
    coins,
    coinUniverse: input.coinUniverse,
    coinIndex: Object.fromEntries(coins.map((c, i) => [c, i])),
    matricesByKind: matricesByKindGrid,
    availableMatrixKinds,
    selectedMatrixKind,
    wWallet,
    wRef,
    DI,
    routesByOrigin,
    plan,
  };
}

function buildMatricesByKind(coins: string[], data: Record<string, MatValues>): Record<string, number[][]> {
  const out: Record<string, number[][]> = {};
  for (const [kind, values] of Object.entries(data)) {
    out[kind] = toDenseMatrix(coins, values);
  }
  return out;
}

function vectorFromValues(coins: string[], values: MatValues, numeraire: string): number[] {
  return coins.map((base) => {
    const row = values?.[base] ?? {};
    const num = Number(row[numeraire]);
    return Number.isFinite(num) ? num : 0;
  });
}

function resolveValuations(matrices: Record<string, number[][]>, coins: string[], numeraire: string): number[] {
  const benchmark = matrices.benchmark;
  const ref = matrices.ref;
  const idx = coins.findIndex((c) => c === numeraire);
  if (benchmark && idx >= 0) {
    return benchmark.map((row) => {
      const v = Number(row[idx]);
      return Number.isFinite(v) && v > 0 ? v : 1;
    });
  }
  const fallbackIdx = idx >= 0 ? idx : 0;
  const source = ref ?? benchmark ?? [];
  return source.map((row) => {
    const v = Number(row[fallbackIdx]);
    return Number.isFinite(v) && v > 0 ? v : 1;
  });
}

function computeReferenceWeights(pctRef: number[], idPct: number[], n: number): number[] {
  const raw = new Array(n).fill(0).map((_, i) => {
    const pref = normalizeNumber(pctRef[i]);
    const idp = normalizeNumber(idPct[i]);
    const value = pref * (1 - idp);
    return value > 0 ? value : 0;
  });
  const sum = raw.reduce((total, value) => total + value, 0);
  if (!Number.isFinite(sum) || sum <= 0) {
    return new Array(n).fill(1 / Math.max(1, n));
  }
  return raw.map((value) => value / sum);
}

function computeWalletWeights(balances: number[], values: number[]): number[] {
  const total = balances.reduce((sum, balance, idx) => sum + balance * values[idx], 0);
  if (!Number.isFinite(total) || total <= 0) {
    return balances.map(() => 0);
  }
  return balances.map((balance, idx) => (balance * values[idx]) / total);
}

function normalizeNumber(value: number | undefined | null): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function topHalfWeightSum(weights: number[]): number {
  const sorted = [...weights].sort((a, b) => b - a);
  const count = Math.ceil(weights.length / 2);
  let sum = 0;
  for (let i = 0; i < count; i += 1) sum += sorted[i] ?? 0;
  return sum;
}

function pickNumeraire(coins: string[]): string {
  const found = coins.find((c) => c === "USDT");
  return found ?? coins[0] ?? "USDT";
}
