import { Injectable } from '@nestjs/common';

type BucketEntry = {
  count: number;
  resetAt: number;
};

export type RateLimitResult = {
  allowed: boolean;
  retryAfterSeconds: number;
};

@Injectable()
export class RateLimitService {
  private readonly buckets = new Map<string, BucketEntry>();

  consume(
    bucket: string,
    ip: string,
    max: number,
    windowSeconds: number,
    now = Date.now(),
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
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((existing.resetAt - now) / 1000),
      );
      return { allowed: false, retryAfterSeconds };
    }

    existing.count += 1;
    return { allowed: true, retryAfterSeconds: 0 };
  }

  reset(): void {
    this.buckets.clear();
  }

  private pruneExpired(now: number): void {
    for (const [key, entry] of this.buckets.entries()) {
      if (now >= entry.resetAt) {
        this.buckets.delete(key);
      }
    }
  }
}
