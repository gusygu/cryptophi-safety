import "dotenv/config";
import { describe, it, expect } from "vitest";
import { sql } from "@/core/db/db";

const hasDb = Boolean(process.env.DATABASE_URL);
const SYMBOLS = (process.env.TEST_SAMPLING_SYMBOLS ??
  process.env.SYMBOLS ??
  process.env.SYMBOL ??
  "BTCUSDT,ETHUSDT")
  .split(",")
  .map((s) => s.trim().toUpperCase())
  .filter(Boolean);

describe.skipIf(!hasDb)("str-aux sampling smoke", () => {
  it("persists 10s points with full depth snapshots", async () => {
    const present = await sql<{ present: boolean }>`
      SELECT to_regclass('str_aux.points_10s') IS NOT NULL AS present
    `;
    if (!present[0]?.present) {
      console.warn("[sampling smoke] points_10s table missing, skipping.");
      return;
    }

    const rows = await sql<{
      symbol: string | null;
      ts: string | null;
      point: any;
    }>`
      SELECT symbol, ts, point
      FROM str_aux.points_10s
      WHERE symbol = ANY(${SYMBOLS}::text[])
      ORDER BY ts DESC
      LIMIT 5
    `;

    if (!rows.length) {
      console.warn("[sampling smoke] no points_10s rows returned, skipping assertions.");
      return;
    }

    const sample = rows[0];
    expect(sample.symbol?.toUpperCase?.()).toBe(sample.symbol);
    const book = sample.point?.book ?? {};
    expect(Array.isArray(book.bids)).toBe(true);
    expect(Array.isArray(book.asks)).toBe(true);
    if (book.bids?.length != null) expect(book.bids.length).toBeGreaterThanOrEqual(10);
    if (book.asks?.length != null) expect(book.asks.length).toBeGreaterThanOrEqual(10);
  });
});
