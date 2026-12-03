export interface RateLimitConfig {
  enabled: boolean;
  windowMs: number;
  maxRequests: number;
}

export interface RateLimitDecision {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetUnixSeconds: number;
  retryAfterSeconds: number;
}

interface BucketEntry {
  count: number;
  resetAtMs: number;
}

export class SlidingWindowRateLimiter {
  private readonly cfg: RateLimitConfig;
  private readonly buckets = new Map<string, BucketEntry>();
  private readonly maxBuckets = 10_000;

  constructor(cfg: Partial<RateLimitConfig> = {}) {
    this.cfg = {
      enabled: cfg.enabled ?? true,
      windowMs: Math.max(1000, cfg.windowMs ?? 60_000),
      maxRequests: Math.max(1, cfg.maxRequests ?? 120),
    };
  }

  check(key: string, nowMs = Date.now()): RateLimitDecision {
    if (!this.cfg.enabled) {
      return {
        allowed: true,
        limit: this.cfg.maxRequests,
        remaining: this.cfg.maxRequests,
        resetUnixSeconds: Math.ceil((nowMs + this.cfg.windowMs) / 1000),
        retryAfterSeconds: 0,
      };
    }

    if (this.buckets.size > this.maxBuckets) {
      for (const [k, entry] of this.buckets.entries()) {
        if (entry.resetAtMs <= nowMs) this.buckets.delete(k);
      }
      if (this.buckets.size > this.maxBuckets) {
        const firstKey = this.buckets.keys().next().value;
        if (firstKey !== undefined) this.buckets.delete(firstKey);
      }
    }

    const existing = this.buckets.get(key);
    if (!existing || existing.resetAtMs <= nowMs) {
      const resetAtMs = nowMs + this.cfg.windowMs;
      this.buckets.set(key, { count: 1, resetAtMs });
      return {
        allowed: true,
        limit: this.cfg.maxRequests,
        remaining: Math.max(0, this.cfg.maxRequests - 1),
        resetUnixSeconds: Math.ceil(resetAtMs / 1000),
        retryAfterSeconds: 0,
      };
    }

    existing.count++;
    const remaining = Math.max(0, this.cfg.maxRequests - existing.count);
    const allowed = existing.count <= this.cfg.maxRequests;
    const retryAfterSeconds = allowed
      ? 0
      : Math.max(1, Math.ceil((existing.resetAtMs - nowMs) / 1000));

    return {
      allowed,
      limit: this.cfg.maxRequests,
      remaining,
      resetUnixSeconds: Math.ceil(existing.resetAtMs / 1000),
      retryAfterSeconds,
    };
  }
}
