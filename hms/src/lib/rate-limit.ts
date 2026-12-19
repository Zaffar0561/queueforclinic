import { db } from '@/lib/db';

export interface RateLimitResult {
  ok: boolean;
  remaining: number;
  retryAfterSec: number;
}

export type SharedWindowIncrement = (
  key: string,
  nowMs: number,
  windowMs: number
) => Promise<{ count: number; resetAtMs: number }>;

interface Bucket {
  timestamps: number[];
  expiresAt: number;
}

const store = new Map<string, Bucket>();
const MAX_BUCKETS = 10_000;
let lastSweepAt = 0;
let tableReady: Promise<void> | null = null;
let lastDbSweepAt = 0;

function sweepExpired(now: number) {
  if (now - lastSweepAt < 60_000 && store.size < MAX_BUCKETS) return;
  lastSweepAt = now;
  for (const [k, b] of store) {
    if (b.expiresAt <= now) store.delete(k);
  }
  if (store.size > MAX_BUCKETS) {
    const excess = store.size - MAX_BUCKETS;
    let removed = 0;
    for (const k of store.keys()) {
      store.delete(k);
      if (++removed >= excess) break;
    }
  }
}

/**
 * Extract client IP preferring trusted proxy headers over client-spoofable first XFF hop.
 */
export function getClientIp(headers: Headers): string {
  const realIp = headers.get('x-real-ip')?.trim() || headers.get('cf-connecting-ip')?.trim();
  if (realIp) return realIp;
  const xff = headers.get('x-forwarded-for');
  if (xff) {
    const parts = xff.split(',').map((p) => p.trim()).filter(Boolean);
    if (parts.length > 0) return parts[parts.length - 1];
  }
  return 'local';
}

/**
 * Bounded in-memory sliding-window rate limiter (local fallback & sync unit tests).
 */
export function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number
): RateLimitResult {
  const now = Date.now();
  sweepExpired(now);
  const cutoff = now - windowMs;
  const bucket = store.get(key) ?? { timestamps: [], expiresAt: now + windowMs };
  bucket.timestamps = bucket.timestamps.filter((t) => t > cutoff);
  bucket.expiresAt = now + windowMs;

  if (bucket.timestamps.length >= limit) {
    const oldest = bucket.timestamps[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    store.set(key, bucket);
    return { ok: false, remaining: 0, retryAfterSec };
  }

  bucket.timestamps.push(now);
  store.set(key, bucket);
  return {
    ok: true,
    remaining: Math.max(0, limit - bucket.timestamps.length),
    retryAfterSec: 0,
  };
}

function ensureRateLimitTable(): Promise<void> {
  if (!tableReady) {
    tableReady = db
      .$executeRawUnsafe(
        `CREATE TABLE IF NOT EXISTS "RateLimitBucket" ("key" TEXT PRIMARY KEY, "count" INTEGER NOT NULL DEFAULT 1, "resetAt" TIMESTAMPTZ NOT NULL)`
      )
      .then(() => undefined)
      .catch((err) => {
        tableReady = null;
        throw err;
      });
  }
  return tableReady;
}

const pgWindowIncrement: SharedWindowIncrement = async (key, nowMs, windowMs) => {
  await ensureRateLimitTable();
  if (nowMs - lastDbSweepAt > 60_000) {
    lastDbSweepAt = nowMs;
    void db.$executeRaw`DELETE FROM "RateLimitBucket" WHERE "resetAt" <= NOW()`.catch(() => undefined);
  }
  const rows = await db.$queryRaw<Array<{ count: number; resetAtMs: number }>>`
    INSERT INTO "RateLimitBucket" ("key", "count", "resetAt")
    VALUES (${key}, 1, to_timestamp((${nowMs}::bigint + ${windowMs}::bigint) / 1000.0))
    ON CONFLICT ("key") DO UPDATE
      SET "count" = CASE
        WHEN "RateLimitBucket"."resetAt" <= to_timestamp(${nowMs}::bigint / 1000.0) THEN 1
        ELSE "RateLimitBucket"."count" + 1
      END,
      "resetAt" = CASE
        WHEN "RateLimitBucket"."resetAt" <= to_timestamp(${nowMs}::bigint / 1000.0)
          THEN to_timestamp((${nowMs}::bigint + ${windowMs}::bigint) / 1000.0)
        ELSE "RateLimitBucket"."resetAt"
      END
    RETURNING "count"::int AS "count", (EXTRACT(EPOCH FROM "resetAt") * 1000)::double precision AS "resetAtMs"
  `;
  return rows[0] ?? { count: 1, resetAtMs: nowMs + windowMs };
};

/**
 * Shared PostgreSQL-backed rate limiter across serverless/multi-instance deployments.
 * Falls back to per-instance memory only if no database URL is configured.
 * Canonical env: DATABASE_URL_DATABASE_URL (Neon/Vercel) or DATABASE_URL.
 */
export async function checkSharedRateLimit(
  key: string,
  limit: number,
  windowMs: number,
  increment: SharedWindowIncrement = pgWindowIncrement
): Promise<RateLimitResult> {
  if (!process.env.DATABASE_URL_DATABASE_URL && !process.env.DATABASE_URL && increment === pgWindowIncrement) {
    return checkRateLimit(key, limit, windowMs);
  }
  const now = Date.now();
  try {
    const { count, resetAtMs } = await increment(key, now, windowMs);
    if (count > limit) {
      return {
        ok: false,
        remaining: 0,
        retryAfterSec: Math.max(1, Math.ceil((resetAtMs - now) / 1000)),
      };
    }
    return {
      ok: true,
      remaining: Math.max(0, limit - count),
      retryAfterSec: 0,
    };
  } catch {
    return checkRateLimit(key, limit, windowMs);
  }
}
