import crypto from "crypto";
import Redis from "ioredis";
import { isPostgresConfigured, pgQuery } from "../db/postgresPool";
import { logger } from "../utils/logger";

export interface RateWindowCheckResult {
  allowed: boolean;
  count: number;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
  backend: "redis" | "memory";
}

interface LocalCounter {
  count: number;
  expiresAt: number;
}

const ATOMIC_INCR_EXPIRE_LUA = `
local current = redis.call("INCRBY", KEYS[1], tonumber(ARGV[1]))
local ttl = redis.call("PTTL", KEYS[1])
if ttl < 0 then
  redis.call("PEXPIRE", KEYS[1], tonumber(ARGV[2]))
  ttl = tonumber(ARGV[2])
end
return {current, ttl}
`;

class DistributedRateLimiterImpl {
  private redis: Redis | null = null;
  private redisReady = false;
  private initAttempted = false;
  private localCounters = new Map<string, LocalCounter>();
  private localLocks = new Map<string, { token: string; expiresAt: number }>();

  private ensureRedis(): Redis | null {
    const redisUrl = (process.env.REDIS_URL || "").trim();
    if (!redisUrl) return null;
    if (this.redis) return this.redis;
    if (this.initAttempted) return null;

    this.initAttempted = true;
    try {
      const client = new Redis(redisUrl, {
        maxRetriesPerRequest: 1,
        enableReadyCheck: true,
        connectTimeout: 2500,
        lazyConnect: false,
        retryStrategy: (times) => Math.min(times * 500, 5000),
      });

      client.on("ready", () => {
        this.redisReady = true;
      });
      client.on("error", () => {
        this.redisReady = false;
      });
      client.on("close", () => {
        this.redisReady = false;
      });

      this.redis = client;
      return client;
    } catch {
      this.redisReady = false;
      return null;
    }
  }

  public getBackendInfo(): { backend: "redis" | "memory"; configured: boolean; connected: boolean } {
    const configured = Boolean((process.env.REDIS_URL || "").trim());
    if (configured) this.ensureRedis();
    return {
      backend: configured && this.redisReady ? "redis" : "memory",
      configured,
      connected: this.redisReady,
    };
  }

  private checkLocal(
    key: string,
    incrementBy: number,
    windowMs: number,
    limit: number
  ): RateWindowCheckResult {
    const now = Date.now();
    const existing = this.localCounters.get(key);

    if (!existing || now >= existing.expiresAt) {
      if (incrementBy > limit) {
        return {
          allowed: false,
          count: 0,
          limit,
          remaining: limit,
          retryAfterSeconds: Math.max(1, Math.ceil(windowMs / 1000)),
          backend: "memory",
        };
      }
      const nextCount = incrementBy;
      this.localCounters.set(key, { count: nextCount, expiresAt: now + windowMs });
      return {
        allowed: true,
        count: nextCount,
        limit,
        remaining: Math.max(0, limit - nextCount),
        retryAfterSeconds: Math.max(1, Math.ceil(windowMs / 1000)),
        backend: "memory",
      };
    }

    if (existing.count + incrementBy > limit) {
      return {
        allowed: false,
        count: existing.count,
        limit,
        remaining: Math.max(0, limit - existing.count),
        retryAfterSeconds: Math.max(1, Math.ceil((existing.expiresAt - now) / 1000)),
        backend: "memory",
      };
    }

    existing.count += incrementBy;
    return {
      allowed: true,
      count: existing.count,
      limit,
      remaining: Math.max(0, limit - existing.count),
      retryAfterSeconds: Math.max(1, Math.ceil((existing.expiresAt - now) / 1000)),
      backend: "memory",
    };
  }

  public async consumeWindow(
    namespace: string,
    identifier: string,
    incrementBy: number,
    windowMs: number,
    limit: number
  ): Promise<RateWindowCheckResult> {
    const safeIncrement = Math.max(1, Math.floor(incrementBy));
    const safeLimit = Math.max(1, Math.floor(limit));
    const fullKey = `vivexa:rl:${namespace}:${identifier}`;

    const redis = this.ensureRedis();
    if (redis && this.redisReady) {
      try {
        const res = (await redis.eval(
          ATOMIC_INCR_EXPIRE_LUA,
          1,
          fullKey,
          String(safeIncrement),
          String(windowMs)
        )) as [number, number];

        const current = Number(res?.[0] ?? 0);
        const ttlMs = Math.max(1000, Number(res?.[1] ?? windowMs));

        if (current > safeLimit) {
          // Roll back speculative overage so remaining stays accurate
          await redis.decrby(fullKey, safeIncrement).catch((err) => {
            logger.warn({ err: err?.message || err, fullKey }, "rate_limiter_redis_decrby_rollback_failed");
          });
          const prev = Math.max(0, current - safeIncrement);
          return {
            allowed: false,
            count: prev,
            limit: safeLimit,
            remaining: Math.max(0, safeLimit - prev),
            retryAfterSeconds: Math.max(1, Math.ceil(ttlMs / 1000)),
            backend: "redis",
          };
        }

        return {
          allowed: true,
          count: current,
          limit: safeLimit,
          remaining: Math.max(0, safeLimit - current),
          retryAfterSeconds: Math.max(1, Math.ceil(ttlMs / 1000)),
          backend: "redis",
        };
      } catch {
        this.redisReady = false;
      }
    }

    return this.checkLocal(fullKey, safeIncrement, windowMs, safeLimit);
  }

  public async getCounter(namespace: string, identifier: string): Promise<number> {
    const fullKey = `vivexa:rl:${namespace}:${identifier}`;
    const redis = this.ensureRedis();
    if (redis && this.redisReady) {
      try {
        const val = await redis.get(fullKey);
        return val ? Math.max(0, parseInt(val, 10) || 0) : 0;
      } catch {
        this.redisReady = false;
      }
    }
    const local = this.localCounters.get(fullKey);
    if (!local || Date.now() >= local.expiresAt) return 0;
    return local.count;
  }

  public async resetCounter(namespace: string, identifier: string): Promise<void> {
    const fullKey = `vivexa:rl:${namespace}:${identifier}`;
    this.localCounters.delete(fullKey);
    const redis = this.ensureRedis();
    if (redis && this.redisReady) {
      await redis.del(fullKey).catch((err) => {
        logger.warn({ err: err?.message || err, fullKey }, "rate_limiter_redis_del_failed");
      });
    }
  }

  public async setTempJson<T>(
    namespace: string,
    key: string,
    value: T,
    ttlSeconds: number
  ): Promise<boolean> {
    const fullKey = `vivexa:tmp:${namespace}:${key}`;
    const safeTtl = Math.max(5, Math.min(3600, Math.floor(ttlSeconds)));
    const redis = this.ensureRedis();
    if (redis && this.redisReady) {
      try {
        await redis.set(fullKey, JSON.stringify(value), "EX", safeTtl);
        return true;
      } catch {
        this.redisReady = false;
      }
    }
    return false;
  }

  public async consumeTempJson<T>(namespace: string, key: string): Promise<T | null> {
    const fullKey = `vivexa:tmp:${namespace}:${key}`;
    const redis = this.ensureRedis();
    if (redis && this.redisReady) {
      try {
        const raw = (await redis.eval(
          `local v = redis.call("GET", KEYS[1]); if v then redis.call("DEL", KEYS[1]) end; return v`,
          1,
          fullKey
        )) as string | null;
        if (!raw) return null;
        return JSON.parse(raw) as T;
      } catch {
        this.redisReady = false;
      }
    }
    return null;
  }

  /**
   * Acquires a multi-replica distributed lease lock (`Redis SET NX PX` -> PostgreSQL
   * atomic `vivexa_distributed_locks` upsert -> single-process Map fallback).
   * Returns a unique ownership token if acquired, or `null` if another replica holds the lock.
   */
  public async acquireDistributedLock(lockKey: string, ttlMs: number = 60_000): Promise<string | null> {
    const safeKey = `vivexa:lock:${lockKey.replace(/[^a-zA-Z0-9:_-]/g, "").slice(0, 120)}`;
    const safeTtl = Math.max(1000, Math.min(3_600_000, Math.floor(ttlMs)));
    const token = crypto.randomBytes(16).toString("hex");

    const redis = this.ensureRedis();
    if (redis && this.redisReady) {
      try {
        const res = await redis.set(safeKey, token, "PX", safeTtl, "NX");
        return res === "OK" ? token : null;
      } catch {
        this.redisReady = false;
      }
    }

    if (isPostgresConfigured()) {
      try {
        const expiresAtIso = new Date(Date.now() + safeTtl).toISOString();
        const res = await pgQuery<{ owner_token: string }>(
          `INSERT INTO vivexa_distributed_locks (lock_key, owner_token, expires_at)
           VALUES ($1, $2, $3::timestamptz)
           ON CONFLICT (lock_key) DO UPDATE
             SET owner_token = EXCLUDED.owner_token,
                 expires_at = EXCLUDED.expires_at
           WHERE vivexa_distributed_locks.expires_at < NOW()
           RETURNING owner_token`,
          [safeKey, token, expiresAtIso]
        );
        if (res && res.rows.length > 0 && res.rows[0].owner_token === token) {
          return token;
        }
        if (res) {
          return null;
        }
      } catch {
        // Fall through to local lock if table not yet bootstrapped
      }
    }

    const now = Date.now();
    const existing = this.localLocks.get(safeKey);
    if (existing && existing.expiresAt > now) {
      return null;
    }
    this.localLocks.set(safeKey, { token, expiresAt: now + safeTtl });
    return token;
  }

  public async releaseDistributedLock(lockKey: string, token: string): Promise<boolean> {
    if (!token) return false;
    const safeKey = `vivexa:lock:${lockKey.replace(/[^a-zA-Z0-9:_-]/g, "").slice(0, 120)}`;

    const redis = this.ensureRedis();
    if (redis && this.redisReady) {
      try {
        const released = (await redis.eval(
          `if redis.call("GET", KEYS[1]) == ARGV[1] then return redis.call("DEL", KEYS[1]) else return 0 end`,
          1,
          safeKey,
          token
        )) as number;
        return Number(released) === 1;
      } catch {
        this.redisReady = false;
      }
    }

    if (isPostgresConfigured()) {
      try {
        const res = await pgQuery(
          `DELETE FROM vivexa_distributed_locks WHERE lock_key = $1 AND owner_token = $2`,
          [safeKey, token]
        );
        if (res) return (res.rowCount || 0) > 0;
      } catch {
        // fall through
      }
    }

    const existing = this.localLocks.get(safeKey);
    if (existing && existing.token === token) {
      this.localLocks.delete(safeKey);
      return true;
    }
    return false;
  }
}

export const distributedRateLimiter = new DistributedRateLimiterImpl();
