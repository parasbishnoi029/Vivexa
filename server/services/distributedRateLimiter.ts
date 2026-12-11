import Redis from "ioredis";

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
          await redis.decrby(fullKey, safeIncrement).catch(() => {});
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
      await redis.del(fullKey).catch(() => {});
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
}

export const distributedRateLimiter = new DistributedRateLimiterImpl();
