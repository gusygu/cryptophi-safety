import type { PoolClient } from "pg";
import { getEffectiveSettings } from "@/lib/settings/server";
import { runArbChart } from "@/core/features/arb/engine";
import type { MatValues } from "@/core/features/arb/engine";
import { fetchLatestMatricesFromDb } from "@/core/labs/arbchart/data";

export type ArbChartDbState = {
  matricesByKind: Record<string, MatValues>;
  coins: string[];
  matrixSource: "session" | "global";
  run: ReturnType<typeof runArbChart>;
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
  if (!seen.has("USDT")) out.push("USDT");
  return out;
}

export async function buildArbChartState(args: {
  client: PoolClient;
  userId: string;
  badge: string;
  matrixKind?: string;
  maxHops?: number;
}): Promise<ArbChartDbState> {
  const settings = await getEffectiveSettings({
    userId: args.userId,
    badge: args.badge,
    client: args.client,
  });
  const allowedCoins = normalizeCoins(settings.coinUniverse);

  const { matricesByKind, coins, matrixSource } = await fetchLatestMatricesFromDb({
    client: args.client,
    coins: allowedCoins,
    appSessionId: args.badge,
  });

  const balances = await readBalancesFromLedger(allowedCoins, args.userId, args.client);
  const balancesByCoin = Object.fromEntries(
    allowedCoins.map((coin, idx) => [coin, balances[idx] ?? 0]),
  );

  const run = runArbChart({
    coins: allowedCoins,
    coinUniverse: coins,
    matricesByKind,
    pct_ref: matricesByKind.pct_ref ?? {},
    id_pct: matricesByKind.id_pct ?? {},
    balances: balancesByCoin,
    matrixKind: args.matrixKind,
    maxHops: args.maxHops,
  });

  return { matricesByKind, coins, matrixSource, run };
}

async function readBalancesFromLedger(
  coins: string[],
  ownerUserId: string | null,
  client: PoolClient,
) {
  if (!coins.length) return [];
  const zeros = coins.map(() => 0);
  try {
    const { rows } = await client.query<{ asset: string; amount: string | number }>(
      `SELECT DISTINCT ON (asset) asset, amount
         FROM wallet_balances_latest
        WHERE asset = ANY($1::text[])
          AND ($2::uuid IS NULL OR owner_user_id = $2::uuid)
        ORDER BY asset`,
      [coins, ownerUserId],
    );
    if (rows?.length) {
      const map = new Map<string, number>();
      for (const row of rows) {
        const asset = String(row.asset ?? "").toUpperCase();
        const amt = Number(row.amount);
        if (asset) map.set(asset, Number.isFinite(amt) ? amt : 0);
      }
      return coins.map((c) => map.get(c) ?? 0);
    }
  } catch {
    // fall through
  }

  try {
    const { rows } = await client.query<{ asset: string; amount: string | number }>(
      `SELECT DISTINCT ON (asset) asset, amount
         FROM balances
        WHERE asset = ANY($1::text[])
          AND ($2::uuid IS NULL OR owner_user_id = $2::uuid)
        ORDER BY asset, ts_epoch_ms DESC`,
      [coins, ownerUserId],
    );
    if (rows?.length) {
      const map = new Map<string, number>();
      for (const row of rows) {
        const asset = String(row.asset ?? "").toUpperCase();
        const amt = Number(row.amount);
        if (asset) map.set(asset, Number.isFinite(amt) ? amt : 0);
      }
      return coins.map((c) => map.get(c) ?? 0);
    }
  } catch {
    // fall through
  }

  return zeros;
}
