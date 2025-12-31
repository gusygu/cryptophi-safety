import { createHash } from "node:crypto";

export type StrAuxBucketCacheEntry = {
  badge: string;
  symbol: string;
  kind: string;
  bucketTs: number;
  payload: Buffer;
  createdAt: number;
  bytes: number;
  sha256: string;
};

const DEFAULT_TTL_MS = 120_000;
const DEFAULT_MAX_BYTES = 128 * 1024 * 1024;
const LOG_INTERVAL_MS = 60_000;

type CacheStats = {
  items: number;
  totalBytes: number;
  maxBytes: number;
  ttlMs: number;
};

class StrAuxBucketCache {
  private store = new Map<string, StrAuxBucketCacheEntry>();
  private totalBytes = 0;
  private lastLogAt = 0;

  put(input: {
    badge: string;
    symbol: string;
    kind: string;
    bucketTs: number;
    payload: Buffer;
  }): StrAuxBucketCacheEntry {
    const now = Date.now();
    const ttlMs = this.ttlMs();
    this.evictExpired(now, ttlMs);

    const key = makeKey(input.badge, input.symbol, input.kind, input.bucketTs);
    const prev = this.store.get(key);
    if (prev) {
      this.totalBytes -= prev.bytes;
    }

    const payload = input.payload;
    const bytes = payload.byteLength;
    const sha256 = createHash("sha256").update(payload).digest("hex");
    const entry: StrAuxBucketCacheEntry = {
      badge: input.badge,
      symbol: input.symbol,
      kind: input.kind,
      bucketTs: input.bucketTs,
      payload,
      createdAt: now,
      bytes,
      sha256,
    };
    this.store.set(key, entry);
    this.totalBytes += bytes;

    this.evictToBudget();
    this.maybeLog();
    return entry;
  }

  get(badge: string, symbol: string, kind: string, bucketTs: number): StrAuxBucketCacheEntry | null {
    const key = makeKey(badge, symbol, kind, bucketTs);
    const entry = this.store.get(key);
    if (!entry) return null;
    const ttlMs = this.ttlMs();
    if (Date.now() - entry.createdAt > ttlMs) {
      this.delByKey(key);
      return null;
    }
    return entry;
  }

  del(badge: string, symbol: string, kind: string, bucketTs: number) {
    const key = makeKey(badge, symbol, kind, bucketTs);
    this.delByKey(key);
  }

  stats(): CacheStats {
    return {
      items: this.store.size,
      totalBytes: this.totalBytes,
      maxBytes: this.maxBytes(),
      ttlMs: this.ttlMs(),
    };
  }

  private delByKey(key: string) {
    const entry = this.store.get(key);
    if (!entry) return;
    this.totalBytes -= entry.bytes;
    this.store.delete(key);
  }

  private evictExpired(now: number, ttlMs: number) {
    for (const [key, entry] of this.store.entries()) {
      if (now - entry.createdAt > ttlMs) {
        this.delByKey(key);
      }
    }
  }

  private evictToBudget() {
    const maxBytes = this.maxBytes();
    if (this.totalBytes <= maxBytes) return;
    const entries = Array.from(this.store.entries()).sort(
      (a, b) => a[1].createdAt - b[1].createdAt
    );
    for (const [key] of entries) {
      if (this.totalBytes <= maxBytes) break;
      this.delByKey(key);
    }
  }

  private maxBytes(): number {
    const raw = Number(process.env.STR_AUX_BUCKET_CACHE_MAX_BYTES ?? DEFAULT_MAX_BYTES);
    return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_MAX_BYTES;
  }

  private ttlMs(): number {
    const raw = Number(process.env.STR_AUX_BUCKET_CACHE_TTL_MS ?? DEFAULT_TTL_MS);
    return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_TTL_MS;
  }

  private maybeLog() {
    const now = Date.now();
    if (now - this.lastLogAt < LOG_INTERVAL_MS) return;
    this.lastLogAt = now;
    const stats = this.stats();
    console.debug(
      `[str-aux bucket cache] items=${stats.items} bytes=${stats.totalBytes} max=${stats.maxBytes}`
    );
  }
}

export const strAuxBucketCache = new StrAuxBucketCache();

export function makeKey(badge: string, symbol: string, kind: string, bucketTs: number): string {
  const b = String(badge ?? "").trim() || "global";
  const s = String(symbol ?? "").trim().toUpperCase();
  const k = String(kind ?? "").trim() || "bucket";
  return `${b}::${s}::${k}::${bucketTs}`;
}
