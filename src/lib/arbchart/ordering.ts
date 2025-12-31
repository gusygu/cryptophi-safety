export type OrderMode = "distributive" | "path_greedy" | "clustered";

export type FlowStats = {
  out: number[];
  in: number[];
  score: number[];
  strength: number[];
};

function profitValue(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.max(num, 0);
}

export function buildProfitMatrix(
  matrix: Array<Array<number | null | undefined>>
): number[][] {
  const n = matrix.length;
  const out: number[][] = Array.from({ length: n }, () => Array(n).fill(0));
  for (let i = 0; i < n; i++) {
    const row = matrix[i] ?? [];
    for (let j = 0; j < n; j++) {
      out[i][j] = profitValue(row[j]);
    }
  }
  return out;
}

export function computeFlowStats(profit: number[][]): FlowStats {
  const n = profit.length;
  const out = Array(n).fill(0);
  const inn = Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const v = profit[i][j] ?? 0;
      out[i] += v;
      inn[j] += v;
    }
  }
  const score = out.map((val, i) => val - inn[i]);
  const strength = out.map((val, i) => val + inn[i]);
  return { out, in: inn, score, strength };
}

function sortByScore(
  symbols: readonly string[],
  score: number[],
  strength?: number[]
): string[] {
  return symbols
    .map((symbol, idx) => ({
      symbol,
      idx,
      score: score[idx] ?? 0,
      strength: strength?.[idx] ?? 0,
    }))
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.strength !== a.strength) return b.strength - a.strength;
      return a.symbol.localeCompare(b.symbol);
    })
    .map((entry) => entry.symbol);
}

export function orderSymbolsDistributive(
  symbols: readonly string[],
  matrix: Array<Array<number | null | undefined>>
): string[] {
  const profit = buildProfitMatrix(matrix);
  const stats = computeFlowStats(profit);
  return sortByScore(symbols, stats.score, stats.strength);
}

export function orderSymbolsPathGreedy(
  symbols: readonly string[],
  matrix: Array<Array<number | null | undefined>>
): string[] {
  const profit = buildProfitMatrix(matrix);
  const stats = computeFlowStats(profit);
  const indexBySymbol = new Map<string, number>();
  for (let i = 0; i < symbols.length; i++) {
    indexBySymbol.set(symbols[i]!, i);
  }
  const unused = new Set(symbols);
  if (symbols.length === 0) return [];

  let start = symbols[0]!;
  let bestOut = stats.out[0] ?? 0;
  for (let i = 0; i < symbols.length; i++) {
    const sym = symbols[i]!;
    const outVal = stats.out[i] ?? 0;
    if (
      outVal > bestOut ||
      (outVal === bestOut && sym.localeCompare(start) < 0)
    ) {
      bestOut = outVal;
      start = sym;
    }
  }

  const ordered: string[] = [];
  let current = start;
  while (unused.size) {
    ordered.push(current);
    unused.delete(current);
    if (!unused.size) break;
    const curIdx = indexBySymbol.get(current) ?? -1;
    let bestNext: string | null = null;
    let bestValue = -Infinity;
    for (const candidate of unused) {
      const candIdx = indexBySymbol.get(candidate) ?? -1;
      const val = profit[curIdx]?.[candIdx] ?? 0;
      if (
        val > bestValue ||
        (val === bestValue && candidate.localeCompare(bestNext ?? candidate) < 0)
      ) {
        bestValue = val;
        bestNext = candidate;
      }
    }
    current = bestNext ?? Array.from(unused).sort()[0]!;
  }
  return ordered;
}

function buildAffinity(profit: number[][]): number[][] {
  const n = profit.length;
  const affinity: number[][] = Array.from({ length: n }, () => Array(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const val = (profit[i][j] ?? 0) + (profit[j][i] ?? 0);
      affinity[i][j] = val;
      affinity[j][i] = val;
    }
  }
  return affinity;
}

function buildLaplacian(affinity: number[][]): number[][] {
  const n = affinity.length;
  const lap: number[][] = Array.from({ length: n }, () => Array(n).fill(0));
  for (let i = 0; i < n; i++) {
    let degree = 0;
    for (let j = 0; j < n; j++) {
      degree += affinity[i][j] ?? 0;
    }
    lap[i][i] = degree;
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      lap[i][j] = -affinity[i][j];
    }
  }
  return lap;
}

function dot(a: number[], b: number[]): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    sum += (a[i] ?? 0) * (b[i] ?? 0);
  }
  return sum;
}

function normalize(vec: number[]): number[] {
  const norm = Math.sqrt(dot(vec, vec));
  if (!Number.isFinite(norm) || norm === 0) return vec.slice();
  return vec.map((v) => v / norm);
}

function multiplyLaplacian(laplacian: number[][], vec: number[]): number[] {
  const n = laplacian.length;
  const out = Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    const row = laplacian[i] ?? [];
    for (let j = 0; j < n; j++) {
      sum += (row[j] ?? 0) * (vec[j] ?? 0);
    }
    out[i] = sum;
  }
  return out;
}

function approximateFiedlerVector(laplacian: number[][], iterations: number): number[] {
  const n = laplacian.length;
  if (n === 0) return [];
  const ones = normalize(Array(n).fill(1));
  let maxDegree = 0;
  for (let i = 0; i < n; i++) {
    maxDegree = Math.max(maxDegree, laplacian[i]?.[i] ?? 0);
  }
  const alpha = maxDegree > 0 ? 1 / maxDegree : 1;

  let vec = normalize(Array.from({ length: n }, (_, i) => i + 1));
  let proj = dot(vec, ones);
  vec = normalize(vec.map((v, i) => v - proj * (ones[i] ?? 0)));

  for (let iter = 0; iter < iterations; iter++) {
    const lap = multiplyLaplacian(laplacian, vec);
    const next = vec.map((v, i) => v - alpha * (lap[i] ?? 0));
    proj = dot(next, ones);
    const ortho = next.map((v, i) => v - proj * (ones[i] ?? 0));
    vec = normalize(ortho);
  }
  return vec;
}

export function orderSymbolsClustered(
  symbols: readonly string[],
  matrix: Array<Array<number | null | undefined>>
): string[] {
  if (symbols.length === 0) return [];
  if (symbols.length === 1) return symbols.slice();

  const profit = buildProfitMatrix(matrix);
  const affinity = buildAffinity(profit);
  const laplacian = buildLaplacian(affinity);
  const iterations = Math.max(25, symbols.length * 5);
  const fiedlerVec = approximateFiedlerVector(laplacian, iterations);
  const sum = fiedlerVec.reduce((acc, val) => acc + val, 0);
  const sign = sum < 0 ? -1 : 1;
  const allZero = fiedlerVec.every((val) => Math.abs(val) < 1e-12);
  if (allZero) {
    return symbols.slice().sort((a, b) => a.localeCompare(b));
  }

  return symbols
    .map((symbol, idx) => ({
      symbol,
      key: (fiedlerVec[idx] ?? 0) * sign,
    }))
    .sort((a, b) => {
      if (a.key !== b.key) return a.key - b.key;
      return a.symbol.localeCompare(b.symbol);
    })
    .map((entry) => entry.symbol);
}

export function reorderMatrix<T>(
  symbols: readonly string[],
  matrix: readonly (readonly T[])[],
  orderedSymbols: readonly string[]
): T[][] {
  const index = new Map<string, number>();
  for (let i = 0; i < symbols.length; i++) {
    index.set(symbols[i]!, i);
  }

  return orderedSymbols.map((rowSymbol) => {
    const i = index.get(rowSymbol);
    return orderedSymbols.map((colSymbol) => {
      const j = index.get(colSymbol);
      if (i == null || j == null) return null as T;
      return (matrix[i]?.[j] ?? null) as T;
    });
  });
}

export function computeDiagonalConcentration(
  profitMatrix: number[][],
  bandSize: number
): number {
  let diag = 0;
  let total = 0;
  const n = profitMatrix.length;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const val = profitMatrix[i][j] ?? 0;
      total += val;
      if (Math.abs(i - j) <= bandSize) diag += val;
    }
  }
  return total > 0 ? diag / total : 0;
}
