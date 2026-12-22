import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { DataSource } from 'typeorm';
import { RateLimitService } from '../src/common/rate-limit/rate-limit.service';
import { RedisService } from '../src/common/redis/redis.service';
import { createTestApp, resetDatabase } from './support/database';

describe('rate limiting (e2e)', () => {
  let app: NestFastifyApplication;
  let dataSource: DataSource;
  let configService: ConfigService;
  let rateLimitService: RateLimitService;
  let redisService: RedisService;

  beforeAll(async () => {
    dataSource = await resetDatabase();
    app = await createTestApp();
    configService = app.get(ConfigService);
    rateLimitService = app.get(RateLimitService);
    redisService = app.get(RedisService);
  });

  afterAll(async () => {
    if (rateLimitService) await rateLimitService.reset();
    if (app) await app.close();
    if (dataSource?.isInitialized) await dataSource.destroy();
  });

  beforeEach(async () => {
    await rateLimitService.reset();
  });

  it('allows login requests within the configured window without 429', async () => {
    const max = configService.getOrThrow<number>('LOGIN_RATE_LIMIT_MAX');

    for (let i = 0; i < max; i += 1) {
      const response = await app.inject({
        method: 'POST',
        url: '/auth/login',
        remoteAddress: '10.1.0.1',
        payload: { username: 'nobody', password: 'wrong-password' },
      });
      expect(response.statusCode).toBe(401);
    }
  });

  it('returns 429 with Retry-After after exceeding login limit', async () => {
    const max = configService.getOrThrow<number>('LOGIN_RATE_LIMIT_MAX');
    const windowSeconds = configService.getOrThrow<number>(
      'LOGIN_RATE_LIMIT_WINDOW_SECONDS',
    );

    for (let i = 0; i < max; i += 1) {
      const allowed = await app.inject({
        method: 'POST',
        url: '/auth/login',
        remoteAddress: '10.1.0.2',
        payload: { username: 'nobody', password: 'wrong-password' },
      });
      expect(allowed.statusCode).toBe(401);
    }

    const blocked = await app.inject({
      method: 'POST',
      url: '/auth/login',
      remoteAddress: '10.1.0.2',
      payload: { username: 'nobody', password: 'wrong-password' },
    });
    expect(blocked.statusCode).toBe(429);
    expect(JSON.parse(blocked.body)).toEqual({
      statusCode: 429,
      error: 'Too Many Requests',
      message: 'Too many requests',
    });
    const rawRetryAfter = String(blocked.headers['retry-after'] ?? '');
    expect(rawRetryAfter).toMatch(/^[1-9]\d*$/);
    const retryAfter = Number(rawRetryAfter);
    expect(retryAfter).toBeGreaterThanOrEqual(1);
    expect(retryAfter).toBeLessThanOrEqual(windowSeconds);
  });

  it('returns 429 with Retry-After after exceeding forgotPassword limit', async () => {
    const max = configService.getOrThrow<number>(
      'FORGOT_PASSWORD_RATE_LIMIT_MAX',
    );
    const windowSeconds = configService.getOrThrow<number>(
      'FORGOT_PASSWORD_RATE_LIMIT_WINDOW_SECONDS',
    );

    for (let i = 0; i < max; i += 1) {
      const allowed = await app.inject({
        method: 'POST',
        url: '/auth/forgotPassword',
        remoteAddress: '10.1.0.3',
        payload: { property: 'email', value: 'missing@example.com' },
      });
      expect(allowed.statusCode).toBe(202);
    }

    const blocked = await app.inject({
      method: 'POST',
      url: '/auth/forgotPassword',
      remoteAddress: '10.1.0.3',
      payload: { property: 'email', value: 'missing@example.com' },
    });
    expect(blocked.statusCode).toBe(429);
    expect(JSON.parse(blocked.body)).toEqual({
      statusCode: 429,
      error: 'Too Many Requests',
      message: 'Too many requests',
    });
    const rawRetryAfter = String(blocked.headers['retry-after'] ?? '');
    expect(rawRetryAfter).toMatch(/^[1-9]\d*$/);
    const retryAfter = Number(rawRetryAfter);
    expect(retryAfter).toBeGreaterThanOrEqual(1);
    expect(retryAfter).toBeLessThanOrEqual(windowSeconds);
  });

  it('keeps accepting requests from a different IP while one IP is throttled', async () => {
    const max = configService.getOrThrow<number>('LOGIN_RATE_LIMIT_MAX');

    for (let i = 0; i < max; i += 1) {
      await app.inject({
        method: 'POST',
        url: '/auth/login',
        remoteAddress: '10.1.0.4',
        payload: { username: 'nobody', password: 'wrong-password' },
      });
    }

    const blocked = await app.inject({
      method: 'POST',
      url: '/auth/login',
      remoteAddress: '10.1.0.4',
      payload: { username: 'nobody', password: 'wrong-password' },
    });
    expect(blocked.statusCode).toBe(429);

    const otherIp = await app.inject({
      method: 'POST',
      url: '/auth/login',
      remoteAddress: '10.1.0.5',
      payload: { username: 'nobody', password: 'wrong-password' },
    });
    expect(otherIp.statusCode).toBe(401);
  });

  it('returns 429 with Retry-After after exceeding global limit', async () => {
    const max = configService.getOrThrow<number>('RATE_LIMIT_GLOBAL_MAX');
    const windowSeconds = configService.getOrThrow<number>(
      'RATE_LIMIT_GLOBAL_WINDOW_SECONDS',
    );

    for (let i = 0; i < max; i += 1) {
      const allowed = await app.inject({
        method: 'GET',
        url: '/',
        remoteAddress: '10.1.0.6',
      });
      expect(allowed.statusCode).toBe(200);
    }

    const blocked = await app.inject({
      method: 'GET',
      url: '/',
      remoteAddress: '10.1.0.6',
    });
    expect(blocked.statusCode).toBe(429);
    expect(JSON.parse(blocked.body)).toEqual({
      statusCode: 429,
      error: 'Too Many Requests',
      message: 'Too many requests',
    });
    const rawRetryAfter = String(blocked.headers['retry-after'] ?? '');
    expect(rawRetryAfter).toMatch(/^[1-9]\d*$/);
    const retryAfter = Number(rawRetryAfter);
    expect(retryAfter).toBeGreaterThanOrEqual(1);
    expect(retryAfter).toBeLessThanOrEqual(windowSeconds);
  });

  it('shares rate-limit counters across two RateLimitService instances via Redis', async () => {
    const secondRedis = new RedisService(configService);
    const secondLimiter = new RateLimitService(secondRedis);
    const windowSeconds = 60;
    const max = 3;

    try {
      const deadline = Date.now() + 2_000;
      let ready = false;
      while (Date.now() < deadline) {
        try {
          await secondRedis.get('rate-limit:__ready__');
          ready = true;
          break;
        } catch {
          await new Promise((resolve) => setTimeout(resolve, 10));
        }
      }
      expect(ready).toBe(true);

      await expect(
        rateLimitService.consume('shared', '10.2.0.1', max, windowSeconds),
      ).resolves.toEqual({ allowed: true, retryAfterSeconds: 0 });
      await expect(
        secondLimiter.consume('shared', '10.2.0.1', max, windowSeconds),
      ).resolves.toEqual({ allowed: true, retryAfterSeconds: 0 });
      await expect(
        rateLimitService.consume('shared', '10.2.0.1', max, windowSeconds),
      ).resolves.toEqual({ allowed: true, retryAfterSeconds: 0 });

      expect(await redisService.get('rate-limit:shared:10.2.0.1')).toBe('3');

      const blocked = await secondLimiter.consume(
        'shared',
        '10.2.0.1',
        max,
        windowSeconds,
      );
      expect(blocked.allowed).toBe(false);
      expect(String(blocked.retryAfterSeconds)).toMatch(/^[1-9]\d*$/);
      expect(blocked.retryAfterSeconds).toBeGreaterThanOrEqual(1);
      expect(blocked.retryAfterSeconds).toBeLessThanOrEqual(windowSeconds);
    } finally {
      await secondRedis.onModuleDestroy();
    }
  });

  it('falls back to in-memory rate limiting when Redis fails', async () => {
    const max = configService.getOrThrow<number>('LOGIN_RATE_LIMIT_MAX');
    const windowSeconds = configService.getOrThrow<number>(
      'LOGIN_RATE_LIMIT_WINDOW_SECONDS',
    );
    const errorSpy = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    const evalSpy = jest
      .spyOn(redisService, 'eval')
      .mockRejectedValue(new Error('redis down'));

    try {
      for (let i = 0; i < max; i += 1) {
        const allowed = await app.inject({
          method: 'POST',
          url: '/auth/login',
          remoteAddress: '10.1.0.7',
          payload: { username: 'nobody', password: 'wrong-password' },
        });
        expect(allowed.statusCode).toBe(401);
      }

      const blocked = await app.inject({
        method: 'POST',
        url: '/auth/login',
        remoteAddress: '10.1.0.7',
        payload: { username: 'nobody', password: 'wrong-password' },
      });
      expect(blocked.statusCode).toBe(429);
      const rawRetryAfter = String(blocked.headers['retry-after'] ?? '');
      expect(rawRetryAfter).toMatch(/^[1-9]\d*$/);
      const retryAfter = Number(rawRetryAfter);
      expect(retryAfter).toBeGreaterThanOrEqual(1);
      expect(retryAfter).toBeLessThanOrEqual(windowSeconds);
      expect(errorSpy).toHaveBeenCalled();
    } finally {
      evalSpy.mockRestore();
      errorSpy.mockRestore();
    }
  });

  it('resets only rate-limit keys while preserving user access cache keys', async () => {
    const cacheKey = 'user:access:rate-limit-reset-test';
    const cacheValue = JSON.stringify({
      id: 'rate-limit-reset-test',
      role: 'user',
      isActive: true,
    });
    const rateLimitKey = 'rate-limit:login:10.1.0.8';

    await redisService.set(cacheKey, cacheValue, 60);

    try {
      await rateLimitService.consume('login', '10.1.0.8', 5, 60);
      expect(await redisService.get(rateLimitKey)).not.toBeNull();

      await rateLimitService.reset();

      expect(await redisService.get(rateLimitKey)).toBeNull();
      expect(await redisService.get(cacheKey)).toBe(cacheValue);
    } finally {
      await redisService.del(cacheKey);
    }
  });
});
