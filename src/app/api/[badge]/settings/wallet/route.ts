import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { verifyBinanceAccount } from "@/app/api/engine/market/providers/binance/account/test/verify";
import { clearWalletCache } from "@/core/sources/binanceAccount";
import { deleteWallet, getWallet, maskKey, setWallet } from "@/lib/wallet/registry";
import { resolveEffectiveSessionEmail } from "@/lib/auth/sessionEmail";
import { resolveBadgeRequestContext } from "@/app/(server)/auth/session";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const DEV_LOG = process.env.NODE_ENV !== "production";

async function readSessionEmail(): Promise<{ email: string | null; usedDevFallback: boolean; source: string }> {
  const resolved = await resolveEffectiveSessionEmail();
  if (DEV_LOG) {
    console.info("[settings/wallet] resolved session email", {
      email: resolved.email,
      source: resolved.source,
      usedDevFallback: resolved.usedDevFallback,
    });
  }
  return { email: resolved.email, usedDevFallback: resolved.usedDevFallback, source: resolved.source };
}

async function resolveParams(
  context: { params: { badge?: string } } | { params: Promise<{ badge?: string }> },
): Promise<{ badge?: string }> {
  const params =
    typeof (context as any)?.params?.then === "function"
      ? await (context as { params: Promise<{ badge?: string }> }).params
      : (context as { params: { badge?: string } }).params;
  return params ?? {};
}

async function requireWalletContext(
  req: NextRequest,
  context: { params: { badge?: string } } | { params: Promise<{ badge?: string }> },
) {
  const { email, source } = await readSessionEmail();
  if (!email) {
    return { ok: false as const, response: NextResponse.json({ ok: false, error: "Not signed in" }, { status: 401 }) };
  }
  if (source !== "dev") {
    const params = await resolveParams(context);
    const auth = await resolveBadgeRequestContext(req, params);
    if (!auth.ok) {
      return { ok: false as const, response: NextResponse.json(auth.body, { status: auth.status }) };
    }
  }
  return { ok: true as const, email };
}

export async function GET(
  req: NextRequest,
  context: { params: { badge?: string } } | { params: Promise<{ badge?: string }> },
) {
  const ctx = await requireWalletContext(req, context);
  if (!ctx.ok) return ctx.response;
  const email = ctx.email;

  const wallet = getWallet(email);
  if (!wallet) {
    return NextResponse.json({ ok: true, email, linked: false }, { headers: { "Cache-Control": "no-store" } });
  }

  return NextResponse.json(
    {
      ok: true,
      email,
      linked: true,
      keyHint: maskKey(wallet.apiKey),
      linkedAt: new Date(wallet.linkedAt).toISOString(),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

type WalletPayload = { apiKey?: string; apiSecret?: string };

export async function POST(
  req: NextRequest,
  context: { params: { badge?: string } } | { params: Promise<{ badge?: string }> },
) {
  const ctx = await requireWalletContext(req, context);
  if (!ctx.ok) return ctx.response;
  const email = ctx.email;

  const { apiKey, apiSecret } = (await req.json()) as WalletPayload;
  if (!apiKey || !apiSecret) {
    return NextResponse.json({ ok: false, error: "Missing apiKey or apiSecret" }, { status: 400 });
  }

  const result = await verifyBinanceAccount(apiKey, apiSecret);
  if (DEV_LOG) {
    console.info("[settings/wallet] binance verification", {
      ok: result.ok,
      status: result.status ?? 0,
    });
  }
  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: result.error ?? "Verification failed", status: result.status ?? 0 },
      { status: 200 }
    );
  }

  const record = setWallet(email, { apiKey, apiSecret, linkedAt: Date.now() });
  clearWalletCache(email);

  return NextResponse.json(
    {
      ok: true,
      email,
      linked: true,
      keyHint: maskKey(record.apiKey),
      linkedAt: new Date(record.linkedAt).toISOString(),
      account: {
        accountType: result.accountType ?? null,
        canTrade: result.canTrade ?? false,
        balancesCount: result.balancesCount ?? 0,
        updateTime: result.updateTime ?? null,
      },
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function DELETE(
  req: NextRequest,
  context: { params: { badge?: string } } | { params: Promise<{ badge?: string }> },
) {
  const ctx = await requireWalletContext(req, context);
  if (!ctx.ok) return ctx.response;
  const email = ctx.email;

  deleteWallet(email);
  clearWalletCache(email);

  return NextResponse.json({ ok: true, email, linked: false }, { headers: { "Cache-Control": "no-store" } });
}
