import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { FastifyReply, FastifyRequest } from 'fastify';
import {
  RATE_LIMIT_SCOPE_KEY,
  RateLimitScope,
  SKIP_RATE_LIMIT_KEY,
} from './rate-limit.decorator';
import { RateLimitService } from './rate-limit.service';

const SCOPE_ENV_KEYS: Record<
  RateLimitScope,
  { max: string; windowSeconds: string }
> = {
  global: {
    max: 'RATE_LIMIT_GLOBAL_MAX',
    windowSeconds: 'RATE_LIMIT_GLOBAL_WINDOW_SECONDS',
  },
  login: {
    max: 'LOGIN_RATE_LIMIT_MAX',
    windowSeconds: 'LOGIN_RATE_LIMIT_WINDOW_SECONDS',
  },
  forgotPassword: {
    max: 'FORGOT_PASSWORD_RATE_LIMIT_MAX',
    windowSeconds: 'FORGOT_PASSWORD_RATE_LIMIT_WINDOW_SECONDS',
  },
};

@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly configService: ConfigService,
    private readonly rateLimitService: RateLimitService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const skipRateLimit = this.reflector.getAllAndOverride<boolean>(
      SKIP_RATE_LIMIT_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (skipRateLimit) {
      return true;
    }
    const scope =
      this.reflector.getAllAndOverride<RateLimitScope>(RATE_LIMIT_SCOPE_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? 'global';

    const keys = SCOPE_ENV_KEYS[scope];
    const max = this.configService.getOrThrow<number>(keys.max);
    const windowSeconds = this.configService.getOrThrow<number>(
      keys.windowSeconds,
    );

    const request = context.switchToHttp().getRequest<FastifyRequest>();
    const response = context.switchToHttp().getResponse<FastifyReply>();
    const ip = request.ip || 'unknown';

    const result = await this.rateLimitService.consume(
      scope,
      ip,
      max,
      windowSeconds,
    );
    if (!result.allowed) {
      response.header('Retry-After', String(result.retryAfterSeconds));
      throw new HttpException(
        {
          statusCode: HttpStatus.TOO_MANY_REQUESTS,
          error: 'Too Many Requests',
          message: 'Too many requests',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    return true;
  }
}
