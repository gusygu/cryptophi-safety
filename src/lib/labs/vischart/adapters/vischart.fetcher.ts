import type {
  VisChartStatsSnapshot,
  VisChartNodeInput,
  VisChartEdgeInput,
} from "../vischart.types";

function normalizeSymbol(value: unknown): string {
  return String(value ?? "").toUpperCase().trim();
}

function extractCoinUniverse(payload: any, badge: string): string[] {
  const tryArray = (value: unknown): string[] => {
    if (!Array.isArray(value)) return [];
    const normalized = value.map(normalizeSymbol).filter(Boolean);
    return Array.from(new Set(normalized));
  };

  return (
    tryArray(payload?.settings?.[badge]?.coinUniverse) ||
    tryArray(payload?.settings?.[badge]?.coinUniverseSymbols) ||
    tryArray(payload?.coinUniverse) ||
    tryArray(payload?.settings?.coinUniverse) ||
    tryArray(payload?.data?.settings?.[badge]?.coinUniverse) ||
    []
  );
}

function resolvePairFromSymbol(
  symbol: string,
  coinSet: Set<string>,
  coinCandidates: string[]
): { base: string; quote: string } | null {
  const sym = normalizeSymbol(symbol);
  if (!sym) return null;
  for (const quote of coinCandidates) {
    if (!sym.endsWith(quote)) continue;
    const base = sym.slice(0, -quote.length);
    if (base && coinSet.has(base)) return { base, quote };
  }
  return null;
}

function resolvePair(
  params: { symbol?: unknown; base?: unknown; quote?: unknown },
  coinSet: Set<string>,
  coinCandidates: string[]
): { base: string; quote: string } | null {
  const base = normalizeSymbol(params.base);
  const quote = normalizeSymbol(params.quote);
  if (base && quote && coinSet.has(base) && coinSet.has(quote)) {
    return { base, quote };
  }
  const symbol = normalizeSymbol(params.symbol);
  return symbol ? resolvePairFromSymbol(symbol, coinSet, coinCandidates) : null;
}

/**
 * Canonical VisChart fetcher.
 * Fetches raw inflow from:
 *  - /api/[badge]/settings
 *  - /api/[badge]/settings/wallet
 *  - /api/[badge]/str-aux/vectors
 *  - /api/[badge]/str-aux/stats
 *
 * IMPORTANT:
 *  - No normalization here.
 *  - coinUniverse is read strictly from settings.[badge].coinUniverse
 */
export async function fetchVisChartSnapshot(params: {
  badge: string;
  previewSymbols?: string[];
}): Promise<VisChartStatsSnapshot> {
  const { badge, previewSymbols } = params;

  const [settingsRes, walletRes, vectorsRes, statsRes] = await Promise.all([
    fetch(`/api/${badge}/settings`, { credentials: "include" }),
    fetch(`/api/${badge}/settings/wallet`, { credentials: "include" }),
    fetch(`/api/${badge}/str-aux/vectors`, { credentials: "include" }),
    fetch(`/api/${badge}/str-aux/stats`, { credentials: "include" }),
  ]);

  let coinUniverse: string[] = [];
  let metaError: string | undefined;
  let statsTimestamp = 0;
  let vectorsTimestamp = 0;

  try {
    if (settingsRes.ok) {
      const settingsJson = await settingsRes.json();
      coinUniverse = extractCoinUniverse(settingsJson, badge);
      if (!coinUniverse.length) {
        metaError = "settings.coinUniverse missing or empty";
      }
    } else {
      metaError = `[settings ${settingsRes.status}] ${await settingsRes
        .text()
        .catch(() => "")}`;
    }
  } catch (err: any) {
    metaError = String(err?.message ?? err);
  }

  if (!coinUniverse.length) {
    let settingsKeys: string[] = [];
    let nestedSettingsKeys: string[] = [];
    try {
      const cloned = await settingsRes.clone().json();
      settingsKeys = Object.keys(cloned ?? {});
      nestedSettingsKeys = Object.keys(cloned?.settings ?? {});
    } catch {
      // ignore
    }
    const debug = {
      where: "vischart.fetcher",
      badge,
      error: metaError ?? "coinUniverse empty",
      settingsStatus: settingsRes.status,
      settingsKeys,
      nestedSettingsKeys,
    };
    console.error("[vischart] invalid_settings", debug);
    throw new Error(metaError ?? "coinUniverse empty");
  }

  const coinSet = new Set(coinUniverse.map(normalizeSymbol));
  const coinCandidates = [...coinSet].sort((a, b) => b.length - a.length);

  // ---- wallet nodes ----
  let walletBySymbol = new Map<string, number>();
  try {
    if (walletRes.ok) {
      const walletJson = await walletRes.json();
      if (Array.isArray(walletJson)) {
        for (const w of walletJson) {
          const sym = normalizeSymbol(w?.symbol ?? w?.asset);
          if (!sym) continue;
          const valueUsd = Number(
            w?.value_usd ?? w?.valueUsd ?? w?.total_usd ?? w?.totalUsd
          );
          const amount = Number(w?.balance ?? w?.amount ?? w?.free ?? 0);
          const locked = Number(w?.locked ?? 0);
          const numeric = Number.isFinite(valueUsd)
            ? valueUsd
            : Number.isFinite(amount + locked)
            ? amount + locked
            : 0;
          walletBySymbol.set(sym, numeric);
        }
      }
    } else {
      console.warn(`[vischart] wallet fetch failed: ${walletRes.status}`);
    }
  } catch (err: any) {
    console.warn("[vischart] wallet parsing failed:", err?.message ?? err);
    walletBySymbol = new Map();
  }

  const nodes: VisChartNodeInput[] = coinUniverse.map((sym) => {
    const id = normalizeSymbol(sym);
    return {
      id,
      wallet: { valueUsd: walletBySymbol.get(id) },
    };
  });

  // ---- edges: merge amp + vSwap ----
  const edgeMap = new Map<string, VisChartEdgeInput>();

  const putEdge = (from: string, to: string, patch: Partial<VisChartEdgeInput>) => {
    const a = normalizeSymbol(from);
    const b = normalizeSymbol(to);
    if (!a || !b) return;
    const key = a < b ? `${a}:${b}` : `${b}:${a}`;
    const prev = edgeMap.get(key) ?? { from: a, to: b };
    edgeMap.set(key, { ...prev, ...patch, from: prev.from, to: prev.to });
  };

  // ---- vectors -> amp ----
  try {
    if (vectorsRes.ok) {
      const vectorsJson = await vectorsRes.json();
      vectorsTimestamp = Number(vectorsJson?.ts ?? 0) || 0;
      const list = Array.isArray(vectorsJson?.vectors)
        ? vectorsJson.vectors
        : Array.isArray(vectorsJson)
        ? vectorsJson
        : [];

      for (const v of list) {
        const resolved = resolvePair(
          { symbol: v?.symbol, base: v?.base, quote: v?.quote },
          coinSet,
          coinCandidates
        );
        if (!resolved) continue;

        const amp =
          typeof v?.payload?.vInner === "number"
            ? v.payload.vInner
            : typeof v?.payload?.amp === "number"
            ? v.payload.amp
            : typeof v?.amp === "number"
            ? v.amp
            : undefined;

        if (typeof amp === "number") {
          putEdge(resolved.base, resolved.quote, { amp });
        }
      }
    } else {
      console.warn(`[vischart] vectors fetch failed: ${vectorsRes.status}`);
    }
  } catch (err: any) {
    console.warn("[vischart] vectors parsing failed:", err?.message ?? err);
  }

  // ---- stats -> vSwap (and amp if present) ----
  try {
    if (statsRes.ok) {
      const statsJson = await statsRes.json();
      statsTimestamp = Number(statsJson?.ts ?? 0) || 0;
      const out = statsJson?.out ?? {};

      for (const key of Object.keys(out ?? {})) {
        const row = out[key];
        if (!row) continue;
        const resolved = resolvePair(
          { symbol: key, base: row?.base, quote: row?.quote },
          coinSet,
          coinCandidates
        );
        if (!resolved) continue;

        const vSwap =
          row?.metrics?.intrinsic?.vSwap ??
          row?.metrics?.vSwap ??
          row?.stats?.vSwap ??
          row?.vSwap ??
          undefined;

        if (typeof vSwap === "number") {
          putEdge(resolved.base, resolved.quote, { vSwap });
        }

        const amp =
          row?.metrics?.intrinsic?.amp ??
          row?.stats?.amp ??
          row?.amp ??
          undefined;

        if (typeof amp === "number") {
          const keyId =
            resolved.base < resolved.quote
              ? `${resolved.base}:${resolved.quote}`
              : `${resolved.quote}:${resolved.base}`;
          const prev = edgeMap.get(keyId);
          if (!prev?.amp) putEdge(resolved.base, resolved.quote, { amp });
        }
      }
    } else {
      console.warn(`[vischart] stats fetch failed: ${statsRes.status}`);
    }
  } catch (err: any) {
    console.warn("[vischart] stats parsing failed:", err?.message ?? err);
  }

  return {
    t: Date.now(),
    nodes,
    edges: Array.from(edgeMap.values()),
    previewSymbols,
    meta: {
      error: metaError,
      coinUniverse,
      statsTimestamp,
      vectorsTimestamp,
    },
  };
}
