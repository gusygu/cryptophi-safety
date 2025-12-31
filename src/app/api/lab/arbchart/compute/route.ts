import { NextRequest } from "next/server";
import { computeArb } from "@/lib/arbchart/solve";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);

  const origins = (searchParams.get("origins") ?? "USDT").split(",").filter(Boolean);
  const maxHops = Number(searchParams.get("maxHops") ?? 3);
  const topK = Number(searchParams.get("topK") ?? 10);
  const minProfitBps = Number(searchParams.get("minProfitBps") ?? 5);
  const terminalCapRatio = searchParams.get("terminalCapRatio");
  const terminals = (searchParams.get("terminals") ?? "").split(",").filter(Boolean);

  const out = computeArb({
    origins,
    terminals: terminals.length ? terminals : undefined,
    maxHops,
    topK,
    minProfitBps,
    terminalCapRatio: terminalCapRatio ? Number(terminalCapRatio) : undefined,
  });

  return Response.json(out, {
    headers: { "cache-control": "no-store" },
  });
}
