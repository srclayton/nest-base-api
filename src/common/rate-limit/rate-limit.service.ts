import { Injectable, Logger } from '@nestjs/common';
import { RedisService } from '../redis/redis.service';

type BucketEntry = {
  count: number;
  resetAt: number;
};

export type RateLimitResult = {
  allowed: boolean;
  retryAfterSeconds: number;
};

const RATE_LIMIT_KEY_PREFIX = 'rate-limit:';

export const RATE_LIMIT_LUA_SCRIPT = `
local key = KEYS[1]
local max = tonumber(ARGV[1])
local windowMs = tonumber(ARGV[2])

local current = tonumber(redis.call('GET', key) or '0')
if current >= max then
  local pttl = redis.call('PTTL', key)
  if pttl <= 0 then
    redis.call('PEXPIRE', key, windowMs)
    pttl = windowMs
  end
  return {0, pttl}
end

local nextCount = redis.call('INCR', key)
if nextCount == 1 or redis.call('PTTL', key) < 0 then
  redis.call('PEXPIRE', key, windowMs)
end
return {1, 0}
`.trim();

function clampRetryAfter(pttlMs: number, windowSeconds: number): number {
  return Math.min(windowSeconds, Math.max(1, Math.ceil(pttlMs / 1000)));
}

@Injectable()
export class RateLimitService {
  private readonly logger = new Logger(RateLimitService.name);
  private readonly buckets = new Map<string, BucketEntry>();

  constructor(private readonly redisService: RedisService) {}

  async consume(
    bucket: string,
    ip: string,
    max: number,
    windowSeconds: number,
    now = Date.now(),
  ): Promise<RateLimitResult> {
    const key = `${RATE_LIMIT_KEY_PREFIX}${bucket}:${ip}`;
    const windowMs = windowSeconds * 1000;

    try {
      const [allowedFlag, pttlMs] = (await this.redisService.eval(
        RATE_LIMIT_LUA_SCRIPT,
        [key],
        [max, windowMs],
      )) as [number, number];

      if (Number(allowedFlag) === 1) {
        return { allowed: true, retryAfterSeconds: 0 };
      }

      return {
        allowed: false,
        retryAfterSeconds: clampRetryAfter(Number(pttlMs), windowSeconds),
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(
        `Redis rate-limit failed, using in-memory fallback: ${message}`,
      );
      return this.consumeInMemory(bucket, ip, max, windowSeconds, now);
    }
  }

  async reset(): Promise<void> {
    this.buckets.clear();
    try {
      await this.redisService.deleteByPattern(`${RATE_LIMIT_KEY_PREFIX}*`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`Redis rate-limit reset failed: ${message}`);
    }
  }

  private consumeInMemory(
    bucket: string,
    ip: string,
    max: number,
    windowSeconds: number,
    now: number,
  ): RateLimitResult {
    this.pruneExpired(now);

    const key = `${bucket}:${ip}`;
    const existing = this.buckets.get(key);
    const windowMs = windowSeconds * 1000;

    if (!existing || now >= existing.resetAt) {
      this.buckets.set(key, { count: 1, resetAt: now + windowMs });
      return { allowed: true, retryAfterSeconds: 0 };
    }

    if (existing.count >= max) {
      return {
        allowed: false,
        retryAfterSeconds: clampRetryAfter(
          existing.resetAt - now,
          windowSeconds,
        ),
      };
    }

    existing.count += 1;
    return { allowed: true, retryAfterSeconds: 0 };
  }

  private pruneExpired(now: number): void {
    for (const [key, entry] of this.buckets.entries()) {
      if (now >= entry.resetAt) {
        this.buckets.delete(key);
      }
    }
  }
}
