import { NextResponse } from "next/server";
import { getCurrentSession } from "@/app/(server)/auth/session";
import { resolveRequestBadge } from "@/lib/server/badge";
import { ensureAppSessionCookie } from "@/lib/auth/server";
import { withDbContext } from "@/core/db/pool_server";
import {
  decryptApiKey,
  encryptApiKey,
  fingerprintApiKey,
  maskApiKey,
} from "@/lib/crypto/exchangeKeyCrypto";

type KeyRow = {
  id: string;
  exchange: string;
  label: string | null;
  api_key_enc: string;
  created_at: string;
};

type ClientKey = {
  id: string;
  exchange: string;
  label: string | null;
  maskedKey: string;
  createdAt: string;
};

const EXCHANGE = "binance";
const MIN_KEY_LEN = 16;
const MAX_KEY_LEN = 256;
const MAX_LABEL_LEN = 80;

async function requireSessionCtx() {
  const session = await getCurrentSession();
  if (!session) return null;
  const badge =
    (await resolveRequestBadge({ defaultToGlobal: false })) ??
    (await ensureAppSessionCookie(session.userId));
  return { session, badge };
}

function toClientRow(row: KeyRow): ClientKey {
  const apiKey = decryptApiKey(row.api_key_enc);
  return {
    id: row.id,
    exchange: row.exchange,
    label: row.label,
    maskedKey: maskApiKey(apiKey),
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export async function GET() {
  const ctx = await requireSessionCtx();
  if (!ctx) {
    return NextResponse.json({ ok: false, error: "Not signed in" }, { status: 401 });
  }

  const { session, badge } = ctx;
  return withDbContext(
    { userId: session.userId, sessionId: badge, isAdmin: session.isAdmin, path: "/api/me/exchange/binance/key" },
    async (client) => {
      const { rows } = await client.query<KeyRow>(
        `select id, exchange, label, api_key_enc, created_at
           from settings.exchange_credentials
          where user_id = $1
            and exchange = $2
            and revoked_at is null
          order by created_at desc`,
        [session.userId, EXCHANGE],
      );

      const keys: ClientKey[] = [];
      for (const row of rows) {
        try {
          keys.push(toClientRow(row));
        } catch {
          keys.push({
            id: row.id,
            exchange: row.exchange,
            label: row.label,
            maskedKey: "****",
            createdAt: new Date(row.created_at).toISOString(),
          });
        }
      }

      return NextResponse.json({ ok: true, keys });
    },
  );
}

export async function POST(req: Request) {
  const ctx = await requireSessionCtx();
  if (!ctx) {
    return NextResponse.json({ ok: false, error: "Not signed in" }, { status: 401 });
  }

  let payload: { apiKey?: string; label?: string } = {};
  try {
    payload = (await req.json()) as { apiKey?: string; label?: string };
  } catch {
    payload = {};
  }

  const apiKey = String(payload.apiKey ?? "").trim();
  const labelRaw = String(payload.label ?? "").trim();
  const label = labelRaw ? labelRaw.slice(0, MAX_LABEL_LEN) : null;

  if (!apiKey || apiKey.length < MIN_KEY_LEN || apiKey.length > MAX_KEY_LEN) {
    return NextResponse.json({ ok: false, error: "Invalid apiKey" }, { status: 400 });
  }

  let apiKeyEnc = "";
  let fingerprint = "";
  try {
    apiKeyEnc = encryptApiKey(apiKey);
    fingerprint = fingerprintApiKey(apiKey);
  } catch {
    return NextResponse.json({ ok: false, error: "Server key configuration missing" }, { status: 500 });
  }

  const { session, badge } = ctx;

  return withDbContext(
    { userId: session.userId, sessionId: badge, isAdmin: session.isAdmin, path: "/api/me/exchange/binance/key" },
    async (client) => {
      try {
        const { rows } = await client.query<KeyRow>(
          `insert into settings.exchange_credentials
             (user_id, exchange, label, api_key_enc, key_fingerprint)
           values ($1,$2,$3,$4,$5)
           returning id, exchange, label, api_key_enc, created_at`,
          [session.userId, EXCHANGE, label, apiKeyEnc, fingerprint],
        );

        const row = rows[0];
        return NextResponse.json({ ok: true, key: toClientRow(row) });
      } catch (err: any) {
        if (err?.code === "23505") {
          const { rows } = await client.query<KeyRow>(
            `select id, exchange, label, api_key_enc, created_at
               from settings.exchange_credentials
              where user_id = $1
                and exchange = $2
                and key_fingerprint = $3
                and revoked_at is null
              order by created_at desc
              limit 1`,
            [session.userId, EXCHANGE, fingerprint],
          );
          const row = rows[0];
          if (row) {
            return NextResponse.json({ ok: true, key: toClientRow(row), deduped: true });
          }
        }
        return NextResponse.json({ ok: false, error: "Unable to store key" }, { status: 500 });
      }
    },
  );
}
