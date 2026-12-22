import { ExecutionContext, HttpException, HttpStatus } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { RedisService } from '../redis/redis.service';
import {
  RateLimit,
  RATE_LIMIT_SCOPE_KEY,
  SKIP_RATE_LIMIT_KEY,
  SkipRateLimit,
} from './rate-limit.decorator';
import { RateLimitGuard } from './rate-limit.guard';
import { RateLimitService } from './rate-limit.service';

function createHttpContext(
  handler: (...args: unknown[]) => unknown,
  controllerClass: new () => unknown,
  ip = '127.0.0.1',
): {
  context: ExecutionContext;
  headerSpy: jest.Mock;
} {
  const headerSpy = jest.fn();
  const context = {
    getHandler: () => handler,
    getClass: () => controllerClass,
    switchToHttp: () => ({
      getRequest: () => ({ ip }),
      getResponse: () => ({ header: headerSpy }),
    }),
  } as unknown as ExecutionContext;
  return { context, headerSpy };
}

function createConfigService(values: Record<string, number>): ConfigService {
  return {
    getOrThrow: jest.fn((key: string) => {
      if (!(key in values)) {
        throw new Error(`Missing config key: ${key}`);
      }
      return values[key];
    }),
  } as unknown as ConfigService;
}

function createRateLimitService(): RateLimitService {
  const redisService = {
    eval: jest.fn().mockRejectedValue(new Error('redis unavailable in unit')),
    deleteByPattern: jest.fn().mockResolvedValue(undefined),
  } as unknown as RedisService;
  return new RateLimitService(redisService);
}

describe('RateLimitGuard', () => {
  const configValues = {
    RATE_LIMIT_GLOBAL_MAX: 1,
    RATE_LIMIT_GLOBAL_WINDOW_SECONDS: 60,
    LOGIN_RATE_LIMIT_MAX: 1,
    LOGIN_RATE_LIMIT_WINDOW_SECONDS: 60,
    FORGOT_PASSWORD_RATE_LIMIT_MAX: 1,
    FORGOT_PASSWORD_RATE_LIMIT_WINDOW_SECONDS: 60,
  };

  it('bypasses rate limiting when handler is decorated with @SkipRateLimit()', async () => {
    class HealthController {
      @SkipRateLimit()
      liveness() {
        return { status: 'ok' };
      }
    }

    const rateLimitService = createRateLimitService();
    const consumeSpy = jest.spyOn(rateLimitService, 'consume');
    const guard = new RateLimitGuard(
      new Reflector(),
      createConfigService(configValues),
      rateLimitService,
    );

    const { context } = createHttpContext(
      HealthController.prototype.liveness,
      HealthController,
      '10.0.0.1',
    );

    await expect(guard.canActivate(context)).resolves.toBe(true);
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(consumeSpy).not.toHaveBeenCalled();
    expect(
      Reflect.getMetadata(
        SKIP_RATE_LIMIT_KEY,
        HealthController.prototype.liveness,
      ),
    ).toBe(true);
  });

  it('bypasses rate limiting when class is decorated with @SkipRateLimit()', async () => {
    @SkipRateLimit()
    class ProbeController {
      check() {
        return { status: 'ok' };
      }
    }

    const rateLimitService = createRateLimitService();
    const consumeSpy = jest.spyOn(rateLimitService, 'consume');
    const guard = new RateLimitGuard(
      new Reflector(),
      createConfigService(configValues),
      rateLimitService,
    );

    const { context } = createHttpContext(
      ProbeController.prototype.check,
      ProbeController,
      '10.0.0.2',
    );

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(consumeSpy).not.toHaveBeenCalled();
  });

  it('enforces global rate limit for non-decorated handlers', async () => {
    class DefaultController {
      index() {
        return 'ok';
      }
    }

    const rateLimitService = createRateLimitService();
    const guard = new RateLimitGuard(
      new Reflector(),
      createConfigService(configValues),
      rateLimitService,
    );

    const { context, headerSpy } = createHttpContext(
      DefaultController.prototype.index,
      DefaultController,
      '10.0.0.3',
    );

    await expect(guard.canActivate(context)).resolves.toBe(true);

    let thrown: HttpException | undefined;
    try {
      await guard.canActivate(context);
    } catch (error) {
      thrown = error as HttpException;
    }

    expect(thrown).toBeInstanceOf(HttpException);
    expect(thrown?.getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
    expect(thrown?.getResponse()).toEqual({
      statusCode: HttpStatus.TOO_MANY_REQUESTS,
      error: 'Too Many Requests',
      message: 'Too many requests',
    });
    expect(headerSpy).toHaveBeenCalledWith(
      'Retry-After',
      expect.stringMatching(/^[1-9]\d*$/),
    );
  });

  it('enforces scoped rate limit for @RateLimit() handlers', async () => {
    class AuthController {
      @RateLimit('login')
      login() {
        return 'ok';
      }
    }

    const rateLimitService = createRateLimitService();
    const guard = new RateLimitGuard(
      new Reflector(),
      createConfigService(configValues),
      rateLimitService,
    );

    const { context, headerSpy } = createHttpContext(
      AuthController.prototype.login,
      AuthController,
      '10.0.0.4',
    );

    expect(
      Reflect.getMetadata(RATE_LIMIT_SCOPE_KEY, AuthController.prototype.login),
    ).toBe('login');
    await expect(guard.canActivate(context)).resolves.toBe(true);

    let thrown: HttpException | undefined;
    try {
      await guard.canActivate(context);
    } catch (error) {
      thrown = error as HttpException;
    }

    expect(thrown).toBeInstanceOf(HttpException);
    expect(thrown?.getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
    expect(thrown?.getResponse()).toEqual({
      statusCode: HttpStatus.TOO_MANY_REQUESTS,
      error: 'Too Many Requests',
      message: 'Too many requests',
    });
    expect(headerSpy).toHaveBeenCalledWith(
      'Retry-After',
      expect.stringMatching(/^[1-9]\d*$/),
    );
  });
});
