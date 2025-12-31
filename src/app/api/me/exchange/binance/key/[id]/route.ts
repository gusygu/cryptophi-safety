import { NextResponse } from "next/server";
import { getCurrentSession } from "@/app/(server)/auth/session";
import { resolveRequestBadge } from "@/lib/server/badge";
import { ensureAppSessionCookie } from "@/lib/auth/server";
import { withDbContext } from "@/core/db/pool_server";

const EXCHANGE = "binance";

async function requireSessionCtx() {
  const session = await getCurrentSession();
  if (!session) return null;
  const badge =
    (await resolveRequestBadge({ defaultToGlobal: false })) ??
    (await ensureAppSessionCookie(session.userId));
  return { session, badge };
}

export async function DELETE(
  _req: Request,
  ctx: { params: { id: string } },
) {
  const sessionCtx = await requireSessionCtx();
  if (!sessionCtx) {
    return NextResponse.json({ ok: false, error: "Not signed in" }, { status: 401 });
  }

  const id = String(ctx.params.id ?? "").trim();
  if (!id) {
    return NextResponse.json({ ok: false, error: "Missing id" }, { status: 400 });
  }

  const { session, badge } = sessionCtx;
  return withDbContext(
    { userId: session.userId, sessionId: badge, isAdmin: session.isAdmin, path: "/api/me/exchange/binance/key/:id" },
    async (client) => {
      const { rowCount } = await client.query(
        `update settings.exchange_credentials
            set revoked_at = now(), updated_at = now()
          where id = $1
            and user_id = $2
            and exchange = $3
            and revoked_at is null`,
        [id, session.userId, EXCHANGE],
      );
      if (!rowCount) {
        return NextResponse.json({ ok: false, error: "Not found" }, { status: 404 });
      }
      return NextResponse.json({ ok: true });
    },
  );
}
