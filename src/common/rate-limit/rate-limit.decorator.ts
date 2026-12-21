import { SetMetadata } from '@nestjs/common';

export type RateLimitScope = 'global' | 'login' | 'forgotPassword';

export const RATE_LIMIT_SCOPE_KEY = 'rateLimitScope';

export const RateLimit = (scope: RateLimitScope) =>
  SetMetadata(RATE_LIMIT_SCOPE_KEY, scope);
