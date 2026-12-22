import { Logger } from '@nestjs/common';
import { RedisService } from '../redis/redis.service';
import { RATE_LIMIT_LUA_SCRIPT, RateLimitService } from './rate-limit.service';

describe('RateLimitService', () => {
  function createMockRedis() {
    return {
      eval: jest.fn(),
      deleteByPattern: jest.fn().mockResolvedValue(undefined),
    } as unknown as jest.Mocked<Pick<RedisService, 'eval' | 'deleteByPattern'>>;
  }

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('executes atomic Lua script and clamps Retry-After within window bounds', async () => {
    const redis = createMockRedis();
    const service = new RateLimitService(redis as unknown as RedisService);

    redis.eval
      .mockResolvedValueOnce([1, 0])
      .mockResolvedValueOnce([0, 12_300])
      .mockResolvedValueOnce([0, -1])
      .mockResolvedValueOnce([0, 0])
      .mockResolvedValueOnce([0, 120_000]);

    await expect(service.consume('login', '10.0.0.1', 2, 60)).resolves.toEqual({
      allowed: true,
      retryAfterSeconds: 0,
    });
    expect(redis.eval).toHaveBeenCalledWith(
      RATE_LIMIT_LUA_SCRIPT,
      ['rate-limit:login:10.0.0.1'],
      [2, 60_000],
    );

    await expect(service.consume('login', '10.0.0.1', 2, 60)).resolves.toEqual({
      allowed: false,
      retryAfterSeconds: 13,
    });
    await expect(service.consume('login', '10.0.0.1', 2, 60)).resolves.toEqual({
      allowed: false,
      retryAfterSeconds: 1,
    });
    await expect(service.consume('login', '10.0.0.1', 2, 60)).resolves.toEqual({
      allowed: false,
      retryAfterSeconds: 1,
    });
    await expect(service.consume('login', '10.0.0.1', 2, 60)).resolves.toEqual({
      allowed: false,
      retryAfterSeconds: 60,
    });
  });

  it('enforces max requests per window and computes Retry-After', async () => {
    const errorSpy = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    const redis = createMockRedis();
    redis.eval.mockRejectedValue(new Error('redis unavailable'));
    const service = new RateLimitService(redis as unknown as RedisService);
    const start = 1_000_000;

    await expect(
      service.consume('login', '10.0.0.1', 2, 60, start),
    ).resolves.toEqual({
      allowed: true,
      retryAfterSeconds: 0,
    });
    await expect(
      service.consume('login', '10.0.0.1', 2, 60, start + 5_000),
    ).resolves.toEqual({
      allowed: true,
      retryAfterSeconds: 0,
    });
    await expect(
      service.consume('login', '10.0.0.1', 2, 60, start + 10_000),
    ).resolves.toEqual({
      allowed: false,
      retryAfterSeconds: 50,
    });
    expect(errorSpy).toHaveBeenCalledTimes(3);
  });

  it('keeps independent counters per IP and per bucket', async () => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const redis = createMockRedis();
    redis.eval.mockRejectedValue(new Error('redis timeout'));
    const service = new RateLimitService(redis as unknown as RedisService);
    const start = 1_000_000;

    expect(
      (await service.consume('login', '10.0.0.1', 1, 60, start)).allowed,
    ).toBe(true);
    expect(
      (await service.consume('login', '10.0.0.1', 1, 60, start)).allowed,
    ).toBe(false);
    expect(
      (await service.consume('login', '10.0.0.2', 1, 60, start)).allowed,
    ).toBe(true);
    expect(
      (await service.consume('forgotPassword', '10.0.0.1', 1, 60, start))
        .allowed,
    ).toBe(true);
  });

  it('resets counters after the window expires or reset() is called', async () => {
    const errorSpy = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    const redis = createMockRedis();
    redis.eval.mockRejectedValue(new Error('redis down'));
    const service = new RateLimitService(redis as unknown as RedisService);
    const start = 1_000_000;

    expect(
      (await service.consume('login', '10.0.0.1', 1, 60, start)).allowed,
    ).toBe(true);
    expect(
      (await service.consume('login', '10.0.0.1', 1, 60, start)).allowed,
    ).toBe(false);
    expect(
      (await service.consume('login', '10.0.0.1', 1, 60, start + 60_000))
        .allowed,
    ).toBe(true);

    await service.reset();
    expect(redis.deleteByPattern).toHaveBeenCalledWith('rate-limit:*');
    expect(
      (await service.consume('login', '10.0.0.1', 1, 60, start + 60_000))
        .allowed,
    ).toBe(true);

    redis.deleteByPattern.mockRejectedValueOnce(new Error('scan failed'));
    await expect(service.reset()).resolves.toBeUndefined();
    expect(
      (await service.consume('login', '10.0.0.1', 1, 60, start + 60_000))
        .allowed,
    ).toBe(true);
    expect(errorSpy).toHaveBeenCalled();
  });
});
