import {
  orderSymbolsClustered,
  orderSymbolsDistributive,
  orderSymbolsPathGreedy,
  reorderMatrix,
} from "@/lib/arbchart/ordering";

describe("arbchart ordering", () => {
  it("is deterministic for repeated runs", () => {
    const symbols = ["A", "B", "C"];
    const matrix = [
      [null, 2, -1],
      [1, null, 0.5],
      [0, 4, null],
    ];

    expect(orderSymbolsDistributive(symbols, matrix)).toEqual(
      orderSymbolsDistributive(symbols, matrix)
    );
    expect(orderSymbolsPathGreedy(symbols, matrix)).toEqual(
      orderSymbolsPathGreedy(symbols, matrix)
    );
    expect(orderSymbolsClustered(symbols, matrix)).toEqual(
      orderSymbolsClustered(symbols, matrix)
    );
  });

  it("reorderMatrix preserves exact values", () => {
    const symbols = ["A", "B", "C"];
    const matrix = [
      [null, 1.2345, 2],
      [3, null, 4.5],
      [5.25, 6, null],
    ];
    const orderedSymbols = ["C", "A", "B"];
    const ordered = reorderMatrix(symbols, matrix, orderedSymbols);

    for (let i = 0; i < orderedSymbols.length; i++) {
      for (let j = 0; j < orderedSymbols.length; j++) {
        const origI = symbols.indexOf(orderedSymbols[i]!);
        const origJ = symbols.indexOf(orderedSymbols[j]!);
        expect(ordered[i]?.[j]).toBe(matrix[origI]?.[origJ]);
      }
    }
  });

  it("orders distributive correctly on a small matrix", () => {
    const symbols = ["A", "B", "C"];
    const matrix = [
      [null, 2, -1],
      [1, null, 0.5],
      [0, 4, null],
    ];
    expect(orderSymbolsDistributive(symbols, matrix)).toEqual(["C", "A", "B"]);
  });

  it("path_greedy produces the expected path", () => {
    const symbols = ["A", "B", "C", "D"];
    const matrix = [
      [null, 5, 1, 0],
      [0, null, 4, 2],
      [0, 0, null, 3],
      [1, 0, 0, null],
    ];
    expect(orderSymbolsPathGreedy(symbols, matrix)).toEqual(["A", "B", "C", "D"]);
  });

  it("clustered returns a permutation of all symbols", () => {
    const symbols = ["A", "B", "C", "D"];
    const matrix = [
      [null, 1, 0, 2],
      [3, null, 4, 0],
      [0, 2, null, 1],
      [5, 0, 1, null],
    ];
    const ordered = orderSymbolsClustered(symbols, matrix);
    expect(ordered).toHaveLength(symbols.length);
    expect(new Set(ordered)).toEqual(new Set(symbols));
  });
});
