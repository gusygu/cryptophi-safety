// src/scripts/jobs/str-aux-runner.ts
// STR-AUX worker: full-depth sampling (L=10) with 10s points, 80s markers, 40m windows.

import "dotenv/config";
import { fetchOrderBook } from "@/core/sources/binance";
import { getAuxCoins } from "@/core/features/str-aux/context";
import { DEFAULT_DEPTH } from "@/lib/str-aux/obConstants";
import { buildSamplingPointFromSnapshot, getSamplingStore } from "@/core/features/str-aux/sampling/store";
import { DEFAULT_SAMPLER_CONFIG } from "@/core/features/str-aux/sampling/utils";
import { startPersistenceLoop } from "@/core/features/str-aux/sampling/persistence";

const POINT_INTERVAL_MS = DEFAULT_SAMPLER_CONFIG.pointIntervalMs;
const DEPTH_L = DEFAULT_DEPTH;
const SESSION_ID = process.env.STR_AUX_RUNNER_SESSION_ID ?? "str-aux-runner";

let shouldStop = false;
const loggedDepthShort = new Set<string>();

async function fetchSymbols(): Promise<string[]> {
  const coins = await getAuxCoins();
  const bases = coins.map((c) => c.toUpperCase()).filter((c) => c !== "USDT");
  return bases.map((c) => `${c}USDT`);
}

async function sampleSymbol(symbol: string) {
  const snapshot = await fetchOrderBook(symbol, 10);
  const bids = snapshot?.depth?.bids ?? [];
  const asks = snapshot?.depth?.asks ?? [];
  if (bids.length < DEPTH_L || asks.length < DEPTH_L) {
    if (!loggedDepthShort.has(symbol)) {
      loggedDepthShort.add(symbol);
      console.warn(
        `[str-aux-runner] depth too shallow for ${symbol}: bids=${bids.length} asks=${asks.length}`
      );
    }
    return;
  }
  const store = getSamplingStore(DEFAULT_SAMPLER_CONFIG);
  const point = buildSamplingPointFromSnapshot(
    {
      symbol,
      ts: snapshot.ts ?? Date.now(),
      depth: { bids, asks },
      mid: snapshot.mid,
      bestBid: snapshot.bestBid,
      bestAsk: snapshot.bestAsk,
      bidVolume: snapshot.bidVol,
      askVolume: snapshot.askVol,
    },
    store.config,
  );
  await store.collect(symbol, { force: true, point });
}

async function runOnce() {
  const symbols = await fetchSymbols();
  if (!symbols.length) return;
  await Promise.all(
    symbols.map(async (symbol) => {
      try {
        await sampleSymbol(symbol);
      } catch (err) {
        console.warn("[str-aux-runner] sample failed", symbol, err);
      }
    })
  );
}

function nextTickDelay(): number {
  const now = Date.now();
  const next = Math.floor(now / POINT_INTERVAL_MS) * POINT_INTERVAL_MS + POINT_INTERVAL_MS;
  return Math.max(250, next - now);
}

async function main() {
  console.log(
    `[str-aux-runner] booting with interval=${POINT_INTERVAL_MS}ms session=${SESSION_ID}`,
  );
  process.env.STR_AUX_SAMPLER_BADGE = SESSION_ID;
  startPersistenceLoop();

  while (!shouldStop) {
    try {
      await runOnce();
    } catch (err) {
      console.error("[str-aux-runner] tick failed:", err);
    }
    await new Promise((resolve) => setTimeout(resolve, nextTickDelay()));
  }

  console.log("[str-aux-runner] stopped");
}

// --- NEW: shutdown handlers (Koyeb/containers will send SIGTERM)
process.on("SIGTERM", () => {
  console.log("[str-aux-runner] SIGTERM received, stopping...");
  shouldStop = true;
});
process.on("SIGINT", () => {
  console.log("[str-aux-runner] SIGINT received, stopping...");
  shouldStop = true;
});

// --- NEW: crash visibility (don’t silently exit)
process.on("unhandledRejection", (reason) => {
  console.error("[str-aux-runner] unhandledRejection:", reason);
});
process.on("uncaughtException", (err) => {
  console.error("[str-aux-runner] uncaughtException:", err);
  process.exit(1);
});

// --- REPLACE: entrypoint detection
function isEntrypoint(): boolean {
  // If you set this env var, we always run (useful for workers)
  if (process.env.STR_AUX_RUNNER_AUTOSTART === "1") return true;

  // Node ESM robust check
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { pathToFileURL } = require("node:url");
    const entry = process.argv[1];
    if (!entry) return false;
    const entryHref = pathToFileURL(entry).href;
    return typeof import.meta !== "undefined" && import.meta.url === entryHref;
  } catch {
    // If require() isn't available (pure ESM), fall back to import.meta.main if present
    return Boolean((import.meta as any)?.main);
  }
}

if (isEntrypoint()) {
  main().catch((err) => {
    console.error("[str-aux-runner] fatal error:", err);
    process.exit(1);
  });
}
