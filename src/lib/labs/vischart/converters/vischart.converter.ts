// src/core/labs/vischart/converters/vischart.convert.ts

import { VISCHART_DIMENSIONS } from "../fixtures/dimensions.frame";
import type { VisChartBuild, VisChartNodeInput, VisChartStatsSnapshot } from "../vischart.types";
import { buildVisChartCoins, NODE_NEUTRAL_COLOR, normalizeWalletValues } from "./nodes.converter";
import { buildVisChartEdges } from "./edges.converter";

/*
Data flow:
fetchVisChartSnapshot -> buildVisChartBuild (normalize + validate) -> convertVisChartStatsToFrame
Only build outputs (node size + edge width/color) are passed to core.
*/

function normalizeSymbol(id: string) {
  return String(id ?? "").toUpperCase();
}

function extractWalletValue(node?: VisChartNodeInput) {
  const wallet = node?.wallet;
  const raw =
    typeof wallet?.valueUsd === "number"
      ? wallet.valueUsd
      : typeof wallet?.balance === "number"
      ? wallet.balance
      : typeof (wallet as any)?.amount === "number"
      ? (wallet as any).amount
      : 0;
  return Number.isFinite(raw) ? Math.max(0, raw) : 0;
}

function resolveCoinUniverse(snapshot: VisChartStatsSnapshot) {
  const metaCoins = snapshot.meta?.coinUniverse ?? [];
  if (Array.isArray(metaCoins) && metaCoins.length) {
    return metaCoins.map(normalizeSymbol).filter(Boolean);
  }
  return (snapshot.nodes ?? []).map((n) => normalizeSymbol(n.id)).filter(Boolean);
}

function emptyBuild(badge: string, meta?: VisChartStatsSnapshot["meta"]): VisChartBuild {
  return {
    badge,
    coins: [],
    edges: [],
    meta: {
      coinUniverse: [],
      walletTotal: 0,
      statsTimestamp: Number(meta?.statsTimestamp ?? 0) || 0,
      vectorsTimestamp: Number(meta?.vectorsTimestamp ?? 0) || 0,
    },
  };
}

export function buildVisChartBuild(
  snapshot: VisChartStatsSnapshot,
  opts: { badge?: string } = {}
): VisChartBuild {
  const badge = opts.badge ?? "";
  const coinUniverse = resolveCoinUniverse(snapshot);
  if (!coinUniverse.length) {
    const debug = {
      where: "vischart.build",
      badge,
      error: "coinUniverse empty",
      nodes: snapshot.nodes?.length ?? 0,
      edges: snapshot.edges?.length ?? 0,
    };
    console.error("[vischart] invalid_build", debug);
    throw new Error("coinUniverse empty");
  }

  const nodeMap = new Map<string, VisChartNodeInput>();
  for (const node of snapshot.nodes ?? []) {
    nodeMap.set(normalizeSymbol(node.id), node);
  }

  const walletValues = coinUniverse.map((symbol) => extractWalletValue(nodeMap.get(symbol)));
  const { normalized: walletShares, total: walletTotal } = normalizeWalletValues(walletValues);
  if (!walletTotal) {
    console.warn("[vischart] wallet total is 0; node sizes will use minimum radius.");
  }

  const coins = buildVisChartCoins({
    coinUniverse,
    walletShares,
    dimensions: VISCHART_DIMENSIONS.node,
  });
  if (coins.length < coinUniverse.length) {
    const debug = {
      where: "vischart.build",
      badge,
      error: "nodes short of coinUniverse",
      coinUniverse: coinUniverse.length,
      coins: coins.length,
    };
    console.error("[vischart] invalid_build", debug);
    throw new Error("nodes length < coinUniverse length");
  }

  const { edges, missingAmp, missingVSwap } = buildVisChartEdges({
    edges: snapshot.edges ?? [],
    coinUniverse,
    dimensions: VISCHART_DIMENSIONS.edge,
  });

  if (!(snapshot.edges ?? []).length) {
    console.warn("[vischart] no edges in snapshot; vectors/stats may be missing.");
  }
  if (missingAmp) {
    console.warn(`[vischart] amp missing on ${missingAmp} edge(s); defaulted to 0.`);
  }
  if (missingVSwap) {
    console.warn(`[vischart] vSwap missing on ${missingVSwap} edge(s); defaulted to 0.`);
  }
  if ((snapshot.edges ?? []).length && !edges.length) {
    console.warn("[vischart] no edges built from vectors/stats; check inputs.");
  }

  return {
    badge,
    coins,
    edges,
    meta: {
      coinUniverse,
      walletTotal,
      statsTimestamp: Number(snapshot.meta?.statsTimestamp ?? 0) || 0,
      vectorsTimestamp: Number(snapshot.meta?.vectorsTimestamp ?? 0) || 0,
    },
  };
}

/**
 * Convert normalized build output into a render-ready frame for VisChart.
 * Maps wallet -> node size, amp -> edge width, vSwap -> edge color.
 */
export function convertVisChartStatsToFrame(snapshot: VisChartStatsSnapshot) {
  const build = buildVisChartBuild(snapshot);
  const nodeMap = new Map<string, VisChartNodeInput>();
  for (const node of snapshot.nodes ?? []) {
    nodeMap.set(normalizeSymbol(node.id), node);
  }

  const nodes = build.coins.map((coin) => {
    const raw = nodeMap.get(coin.symbol);
    return {
      id: coin.symbol,
      symbol: coin.symbol,
      position: raw?.position,
      size: coin.nodeSize,
      color: NODE_NEUTRAL_COLOR,
      walletFrac: coin.walletValue,
      wallet: raw?.wallet,
    };
  });

  const edges = build.edges.map((edge) => ({
    from: edge.from,
    to: edge.to,
    width: edge.width,
    color: edge.color,
  }));

  return { nodes, edges };
}
