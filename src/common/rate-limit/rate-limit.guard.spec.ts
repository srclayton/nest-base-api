import { ExecutionContext, HttpException, HttpStatus } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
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

describe('RateLimitGuard', () => {
  const configValues = {
    RATE_LIMIT_GLOBAL_MAX: 1,
    RATE_LIMIT_GLOBAL_WINDOW_SECONDS: 60,
    LOGIN_RATE_LIMIT_MAX: 1,
    LOGIN_RATE_LIMIT_WINDOW_SECONDS: 60,
    FORGOT_PASSWORD_RATE_LIMIT_MAX: 1,
    FORGOT_PASSWORD_RATE_LIMIT_WINDOW_SECONDS: 60,
  };

  it('bypasses rate limiting when handler is decorated with @SkipRateLimit()', () => {
    class HealthController {
      @SkipRateLimit()
      liveness() {
        return { status: 'ok' };
      }
    }

    const rateLimitService = new RateLimitService();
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

    expect(guard.canActivate(context)).toBe(true);
    expect(guard.canActivate(context)).toBe(true);
    expect(consumeSpy).not.toHaveBeenCalled();
    expect(
      Reflect.getMetadata(
        SKIP_RATE_LIMIT_KEY,
        HealthController.prototype.liveness,
      ),
    ).toBe(true);
  });

  it('bypasses rate limiting when class is decorated with @SkipRateLimit()', () => {
    @SkipRateLimit()
    class ProbeController {
      check() {
        return { status: 'ok' };
      }
    }

    const rateLimitService = new RateLimitService();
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

    expect(guard.canActivate(context)).toBe(true);
    expect(consumeSpy).not.toHaveBeenCalled();
  });

  it('enforces global rate limit for non-decorated handlers', () => {
    class DefaultController {
      index() {
        return 'ok';
      }
    }

    const rateLimitService = new RateLimitService();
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

    expect(guard.canActivate(context)).toBe(true);

    let thrown: HttpException | undefined;
    try {
      guard.canActivate(context);
    } catch (error) {
      thrown = error as HttpException;
    }

    expect(thrown).toBeInstanceOf(HttpException);
    expect(thrown?.getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
    expect(headerSpy).toHaveBeenCalledWith(
      'Retry-After',
      expect.stringMatching(/^[1-9]\d*$/),
    );
  });

  it('enforces scoped rate limit for @RateLimit() handlers', () => {
    class AuthController {
      @RateLimit('login')
      login() {
        return 'ok';
      }
    }

    const rateLimitService = new RateLimitService();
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
    expect(guard.canActivate(context)).toBe(true);

    let thrown: HttpException | undefined;
    try {
      guard.canActivate(context);
    } catch (error) {
      thrown = error as HttpException;
    }

    expect(thrown).toBeInstanceOf(HttpException);
    expect(thrown?.getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
    expect(headerSpy).toHaveBeenCalledWith(
      'Retry-After',
      expect.stringMatching(/^[1-9]\d*$/),
    );
  });
});
