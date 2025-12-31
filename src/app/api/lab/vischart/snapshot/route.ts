import { NextResponse } from "next/server";

import { buildVisChartFramePayload } from "@/core/labs/vischart/vischart.build";
import { fetchVisChartSnapshot } from "@/lib/labs/vischart/adapters/vischart.fetcher";

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const badge = url.searchParams.get("badge") ?? "main";
    const snapshot = await fetchVisChartSnapshot({ badge });
    const payload = buildVisChartFramePayload(snapshot, { badge });

    return NextResponse.json({
      ok: true,
      badge,
      snapshot,
      frame: payload.frame,
      context: payload.context,
    });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: String(err?.message ?? err) },
      { status: 500 }
    );
  }
}
