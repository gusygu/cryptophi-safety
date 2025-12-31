import { NextResponse, type NextRequest } from "next/server";
import { withDbContext } from "@/core/db/db_server";
import { fetchCoinUniverseEntries } from "@/lib/settings/coin-universe";
import { resolveBadgeRequestContext } from "@/app/(server)/auth/session";
import { resolveBadgeScope } from "@/lib/server/badge-scope";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Timing model (canonical):
 *  - point = 10s (fixed)
 *  - marker = 80s (8 points)
 *  - window = 40m (30 markers)
 */

function windowSeconds(label: string): number {
  const l = label.toLowerCase();
  if (l === "40m" || l === "40min" || l === "40") return 40 * 60;
  if (l === "1h" || l === "60m") return 60 * 60;
  if (l === "3h") return 3 * 60 * 60;
  // fallback: parse like "15m", "4h", "2d" if needed
  const m = l.match(/^(\d+)([mhd])$/);
  if (!m) return 60; // default 1m
  const n = parseInt(m[1], 10);
  if (m[2] === "m") return n * 60;
  if (m[2] === "h") return n * 3600;
  if (m[2] === "d") return n * 86400;
  return 60;
}

export async function GET(
  req: NextRequest,
  context: { params: { badge?: string } } | { params: Promise<{ badge?: string }> },
) {
  try {
    const params =
      typeof (context as any)?.params?.then === "function"
        ? await (context as { params: Promise<{ badge?: string }> }).params
        : (context as { params: { badge?: string } }).params;
    const badgeScope = resolveBadgeScope(req, { badge: params?.badge ?? null });
    const badge = badgeScope.effectiveBadge;
    const resolved = await resolveBadgeRequestContext(req, { badge });
    if (!resolved.ok) {
      return NextResponse.json(resolved.body, { status: resolved.status });
    }
    const session = resolved.session;
    if (!badge) {
      return NextResponse.json({ ok: false, error: "missing_session_badge" }, { status: 401 });
    }

    const response = await withDbContext(
      { userId: session.userId, sessionId: badge, isAdmin: session.isAdmin, path: req.nextUrl.pathname, badgeParam: badgeScope.badgeParam },
      async (client) => {
        const entries = await fetchCoinUniverseEntries({ onlyEnabled: true }, client);
        const symbols = entries.map((entry) => entry.symbol);
        if (!symbols.length) {
          return NextResponse.json(
            { ok: false, error: "coin universe is empty" },
            { status: 400 }
          );
        }

        // 3) Canonical window labels present (we'll try to pull the three primary ones if they exist)
        const wins = await client.query<{ window_label: string }>(
          `select window_label from settings.windows where window_label in ('40m','1h','3h') order by duration_ms`
        );
        const labels = wins.rows.length ? wins.rows.map(r => r.window_label) : ["40m", "1h", "3h"];

        const point_sec = 10;
        const cycle_sec = 80;

        const windows = labels.map(label => {
          const secs = windowSeconds(label);
          const cycles_per_window = Math.max(1, Math.round(secs / cycle_sec));

          return {
            label,
            seconds: secs,
            cycles_per_window,
          };
        });

        return NextResponse.json({
          ok: true,
          ts: Date.now(),
          symbols,
          timing: {
            point_sec,          // 10
            cycle_sec,          // 80
            windows,            // [{label:'40m', seconds:2400, cycles_per_window:30}, ...]
          },
        }, { headers: { "Cache-Control": "no-store" } });
      },
    );
    return response;

  } catch (err: any) {
    return NextResponse.json({ ok: false, error: String(err?.message ?? err) }, { status: 500 });
  }
}
