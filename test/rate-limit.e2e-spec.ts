import { ConfigService } from '@nestjs/config';
import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { DataSource } from 'typeorm';
import { RateLimitService } from '../src/common/rate-limit/rate-limit.service';
import { createTestApp, resetDatabase } from './support/database';

describe('rate limiting (e2e)', () => {
  let app: NestFastifyApplication;
  let dataSource: DataSource;
  let configService: ConfigService;
  let rateLimitService: RateLimitService;

  beforeAll(async () => {
    dataSource = await resetDatabase();
    app = await createTestApp();
    configService = app.get(ConfigService);
    rateLimitService = app.get(RateLimitService);
  });

  afterAll(async () => {
    if (app) await app.close();
    if (dataSource?.isInitialized) await dataSource.destroy();
  });

  beforeEach(() => {
    rateLimitService.reset();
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
    const rawRetryAfter = String(blocked.headers['retry-after'] ?? '');
    expect(rawRetryAfter).toMatch(/^[1-9]\d*$/);
    const retryAfter = Number(rawRetryAfter);
    expect(retryAfter).toBeGreaterThanOrEqual(1);
    expect(retryAfter).toBeLessThanOrEqual(windowSeconds);
  });
});
