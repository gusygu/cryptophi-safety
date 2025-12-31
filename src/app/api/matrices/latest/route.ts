import { NextRequest, NextResponse } from "next/server";
import { resolveBadgeRequestContext } from "@/app/(server)/auth/session";
import { getEffectiveSettings } from "@/lib/settings/server";
import { getPool, type PoolClient } from "@/core/db/pool_server";
import {
  buildMatricesLatestPayload,
  type MatricesLatestPayload,
} from "@/app/api/[badge]/matrices/latest/route";

const DEBUG_ARB = process.env.DEBUG_ARB === "true";

const ALLOWED_WINDOWS = new Set(["15m", "30m", "1h"] as const);
type MatrixWindow = "15m" | "30m" | "1h";
type MatValues = Record<string, Record<string, number | null>>;
type MatricesLatestSuccessPayload = Extract<MatricesLatestPayload, { ok: true }>;

const normalizeCoins = (xs: readonly string[]) =>
  Array.from(new Set(xs.map((s) => s.trim().toUpperCase()).filter(Boolean)));

function parseCoinsCSV(csv: string | null | undefined): string[] | null {
  if (!csv) return null;
  return normalizeCoins(csv.split(","));
}

function ensureWindow(win: string | null | undefined): MatrixWindow {
  if (!win) return "30m";
  const lc = win.toLowerCase();
  return ALLOWED_WINDOWS.has(lc as MatrixWindow)
    ? (lc as MatrixWindow)
    : "30m";
}

function pickDebugMatrixKey(mats: MatricesLatestSuccessPayload["matrices"]): string | null {
  if (!mats) return null;
  if (mats.pct_ref) return "pct_ref";
  if (mats.id_pct) return "id_pct";
  if (mats.ref) return "ref";
  const keys = Object.keys(mats);
  return keys[0] ?? null;
}

function summarizeValues(values: MatValues, limit = 5) {
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  const samples: Array<{ pair: string; value: number }> = [];
  for (const [base, row] of Object.entries(values)) {
    for (const [quote, value] of Object.entries(row ?? {})) {
      const num = Number(value);
      if (!Number.isFinite(num)) continue;
      if (num < min) min = num;
      if (num > max) max = num;
      if (samples.length < limit) {
        samples.push({ pair: `${base}/${quote}`, value: num });
      }
    }
  }
  return {
    min: Number.isFinite(min) ? min : null,
    max: Number.isFinite(max) ? max : null,
    samples,
  };
}

function hasAnyValues(mats: MatricesLatestSuccessPayload["matrices"]): boolean {
  for (const payload of Object.values(mats)) {
    const values = payload?.values ?? {};
    for (const row of Object.values(values)) {
      for (const value of Object.values(row ?? {})) {
        if (Number.isFinite(Number(value))) return true;
      }
    }
  }
  return false;
}

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(req: NextRequest) {
  let client: PoolClient | null = null;
  let badge: string | null = null;
  let userId: string | null = null;
  let resolvedFromSessionMap = false;
  try {
    const resolved = await resolveBadgeRequestContext(req, {});
    if (!resolved.ok) {
      return NextResponse.json(resolved.body, { status: resolved.status });
    }

    badge = resolved.badge;
    userId = resolved.session.userId;
    resolvedFromSessionMap = (resolved.session as any)?.resolvedFromSessionMap ?? false;

    const url = new URL(req.url);
    const coins = parseCoinsCSV(url.searchParams.get("coins"));
    const quote = (url.searchParams.get("quote") || "USDT").toUpperCase();
    const window = ensureWindow(url.searchParams.get("window"));
    const requestedSource = url.searchParams.get("source")?.toLowerCase();
    const liveSource =
      requestedSource === "db" || requestedSource === "entrypoint"
        ? requestedSource
        : "db";

    client = await getPool().connect();
    await client.query("BEGIN");
    await client.query("select auth.set_request_context($1,$2,$3)", [
      userId,
      resolved.session.isAdmin ?? false,
      badge,
    ]);

    const effective = await getEffectiveSettings({ userId, badge, client });
    const allowedCoins = normalizeCoins(effective.coinUniverse);

    const payload = await buildMatricesLatestPayload({
      coins,
      quote,
      window,
      appSessionId: badge,
      userId,
      badge,
      allowedCoins,
      resolvedFromSessionMap,
      client,
      liveSource,
    });

    await client.query("COMMIT");

    const asOf = payload.ok ? new Date(payload.ts).toISOString() : new Date().toISOString();
    const ready = payload.ok ? hasAnyValues(payload.matrices) : false;
    const reason = payload.ok && !ready ? "no_live_matrices" : null;

    if (DEBUG_ARB && payload.ok) {
      const key = pickDebugMatrixKey(payload.matrices);
      const values = key ? payload.matrices[key]?.values ?? {} : {};
      const stats = summarizeValues(values);
      console.info(
        JSON.stringify({
          tag: "arb_matrices_latest",
          badge,
          asOf,
          window,
          matrixKey: key,
          min: stats.min,
          max: stats.max,
          samples: stats.samples,
          ready,
        }),
      );
    }

    const status = payload.ok ? 200 : 500;
    const headers = new Headers();
    if (userId) headers.set("x-user-uuid", userId);
    if (badge) headers.set("x-session-id", badge);
    if (payload.ok) headers.set("x-universe", payload.meta.universe.join(","));
    headers.set("Cache-Control", "no-store, max-age=0");

    const responseBody = {
      ...payload,
      asOf,
      windowId: payload.ok ? payload.window : null,
      ready,
      reason,
      badge,
      sessionId: badge,
      resolved: { badge, userId, sessionId: badge },
      coinsUsed: payload.ok ? payload.meta.universe : [],
      resolvedFromSessionMap,
    };

    return NextResponse.json(responseBody, { status, headers });
  } catch (err: any) {
    if (client) {
      try {
        await client.query("ROLLBACK");
      } catch {}
    }
    const headers = new Headers();
    if (userId) headers.set("x-user-uuid", userId);
    if (badge) headers.set("x-session-id", badge);
    headers.set("Cache-Control", "no-store, max-age=0");
    return NextResponse.json(
      {
        ok: false,
        error: "internal_error",
        route: "matrices/latest",
        badge,
        userId,
        message: String(err?.message ?? err),
        resolved: { badge, userId, sessionId: badge },
        coinsUsed: [],
        resolvedFromSessionMap,
        asOf: new Date().toISOString(),
        windowId: null,
      },
      { status: 500, headers },
    );
  } finally {
    client?.release?.();
  }
}
