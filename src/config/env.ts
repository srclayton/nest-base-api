import { z } from 'zod';

const nonEmptyString = () => z.string().trim().min(1);

const positiveInt = () =>
  z
    .union([z.string(), z.number()])
    .transform((value) =>
      typeof value === 'string' ? value.trim() : String(value),
    )
    .refine(
      (value) =>
        /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value)),
      {
        message: 'must be a safe positive integer',
      },
    )
    .transform((value) => Number.parseInt(value, 10));

export const LOG_LEVELS = ['debug', 'info', 'warn', 'error'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

const logLevel = () => z.string().trim().pipe(z.enum(LOG_LEVELS));

const envSchema = z.object({
  DB_TYPE: nonEmptyString(),
  DB_HOST: nonEmptyString(),
  DB_PORT: positiveInt(),
  DB_USER: nonEmptyString(),
  DB_PASSWORD: nonEmptyString(),
  DB_DATABASE: nonEmptyString(),
  PORT: positiveInt(),
  API_CORS_ORIGIN: nonEmptyString(),
  EMAIL_FROM_NAME: nonEmptyString(),
  EMAIL_FROM_ADDRESS: nonEmptyString(),
  EMAIL_HOST: nonEmptyString(),
  EMAIL_PORT: positiveInt(),
  EMAIL_SECURE: nonEmptyString(),
  EMAIL_USER: nonEmptyString(),
  EMAIL_PASS: nonEmptyString(),
  EMAIL_CCO_ADDRESS: z.string().optional(),
  JWT_PUBLIC_ACCESS_TOKEN: nonEmptyString(),
  JWT_PRIVATE_ACCESS_TOKEN: nonEmptyString(),
  JWT_PUBLIC_REFRESH_TOKEN: nonEmptyString(),
  JWT_PRIVATE_REFRESH_TOKEN: nonEmptyString(),
  OTP_TTL_MINUTES: positiveInt().refine(
    (minutes) =>
      Number.isFinite(new Date(Date.now() + minutes * 60_000).getTime()),
    { message: 'exceeds valid date range' },
  ),
  RATE_LIMIT_GLOBAL_MAX: positiveInt(),
  RATE_LIMIT_GLOBAL_WINDOW_SECONDS: positiveInt(),
  LOGIN_RATE_LIMIT_MAX: positiveInt(),
  LOGIN_RATE_LIMIT_WINDOW_SECONDS: positiveInt(),
  FORGOT_PASSWORD_RATE_LIMIT_MAX: positiveInt(),
  FORGOT_PASSWORD_RATE_LIMIT_WINDOW_SECONDS: positiveInt(),
  REDIS_HOST: nonEmptyString(),
  REDIS_PORT: positiveInt().refine((port) => port <= 65_535, {
    message: 'must be at most 65535',
  }),
  REDIS_PASSWORD: z.string().optional(),
  REDIS_ROLE_CACHE_TTL_SECONDS: positiveInt().refine(
    (seconds) => seconds <= 2_147_483_647,
    { message: 'must be at most 2147483647' },
  ),
  REDIS_COMMAND_TIMEOUT_MS: positiveInt().refine((ms) => ms <= 2_147_483_647, {
    message: 'must be at most 2147483647',
  }),
  LOG_LEVEL: logLevel(),
  HEALTH_CHECK_TIMEOUT_MS: positiveInt(),
});

export type EnvConfig = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): EnvConfig {
  const result = envSchema.safeParse(config);
  if (!result.success) {
    const keys = Array.from(
      new Set(result.error.issues.map((issue) => String(issue.path[0]))),
    );
    throw new Error(`Invalid environment configuration: ${keys.join(', ')}`);
  }
  return result.data;
}
