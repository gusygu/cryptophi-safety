import type { PoolClient } from "pg";
import { normalizeSessionId } from "@/core/db/db";

export type MatValues = Record<string, Record<string, number | null>>;

export const MATRIX_TYPES = [
  "benchmark",
  "pct24h",
  "id_pct",
  "pct_drv",
  "pct_ref",
  "ref",
  "delta",
  "pct_snap",
  "snap",
  "pct_traded",
  "traded",
] as const;

export type MatrixType = (typeof MATRIX_TYPES)[number];

export type LatestMatricesFromDb = {
  coins: string[];
  matricesByKind: Record<string, MatValues>;
  tsByKind: Record<string, number | null>;
  matrixSource: "session" | "global";
};

function normalizeCoins(xs: readonly string[]) {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const x of xs) {
    const up = String(x ?? "").trim().toUpperCase();
    if (!up || seen.has(up)) continue;
    seen.add(up);
    out.push(up);
  }
  return out;
}

function emptyMatrices(types: readonly MatrixType[]): Record<string, MatValues> {
  const out: Record<string, MatValues> = {};
  for (const type of types) out[type] = {};
  return out;
}

export async function fetchLatestMatricesFromDb(args: {
  client: PoolClient;
  coins: readonly string[];
  appSessionId: string | null;
  matrixTypes?: readonly MatrixType[];
}): Promise<LatestMatricesFromDb> {
  const types = args.matrixTypes ?? MATRIX_TYPES;
  const coins = normalizeCoins(args.coins);
  const sessionKey = await normalizeSessionId(args.appSessionId);

  if (!coins.length) {
    return {
      coins,
      matricesByKind: emptyMatrices(types),
      tsByKind: {},
      matrixSource: sessionKey === "global" ? "global" : "session",
    };
  }

  const fetchSession = async (key: string) => {
    const { rows } = await args.client.query<{
      matrix_type: string;
      base: string;
      quote: string;
      value: number;
      ts_ms: number;
    }>(
      `
        with latest as (
          select matrix_type, max(ts_ms) as ts_ms
            from matrices.dyn_values
           where matrix_type = any($2::text[])
             and coalesce(meta->>'app_session_id','global') = $1
           group by matrix_type
        )
        select dv.matrix_type, dv.base, dv.quote, dv.value, dv.ts_ms
          from matrices.dyn_values dv
          join latest l
            on l.matrix_type = dv.matrix_type
           and l.ts_ms = dv.ts_ms
         where dv.base = any($3::text[])
           and dv.quote = any($3::text[])
           and coalesce(dv.meta->>'app_session_id','global') = $1
      `,
      [key, types, coins],
    );

    const matricesByKind = emptyMatrices(types);
    const tsByKind: Record<string, number | null> = {};

    for (const row of rows) {
      const kind = row.matrix_type;
      if (!matricesByKind[kind]) matricesByKind[kind] = {};
      const base = String(row.base ?? "").toUpperCase();
      const quote = String(row.quote ?? "").toUpperCase();
      if (!base || !quote) continue;
      const value = Number(row.value);
      if (!matricesByKind[kind][base]) matricesByKind[kind][base] = {};
      matricesByKind[kind][base][quote] = Number.isFinite(value) ? value : null;
      tsByKind[kind] = Number(row.ts_ms);
    }

    for (const type of types) {
      if (!(type in tsByKind)) tsByKind[type] = null;
    }

    return { rows, matricesByKind, tsByKind };
  };

  const sessionResult = await fetchSession(sessionKey);
  const hasRows = sessionResult.rows.length > 0;
  if (!hasRows && sessionKey !== "global") {
    const globalResult = await fetchSession("global");
    return {
      coins,
      matricesByKind: globalResult.matricesByKind,
      tsByKind: globalResult.tsByKind,
      matrixSource: "global",
    };
  }

  return {
    coins,
    matricesByKind: sessionResult.matricesByKind,
    tsByKind: sessionResult.tsByKind,
    matrixSource: sessionKey === "global" ? "global" : "session",
  };
}
