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

export const NODE_ENVS = ['development', 'test', 'production'] as const;
export type NodeEnv = (typeof NODE_ENVS)[number];

export const TYPEORM_LOG_LEVELS = [
  'query',
  'error',
  'schema',
  'warn',
  'info',
  'log',
  'migration',
] as const;
export type TypeOrmLogLevel = (typeof TYPEORM_LOG_LEVELS)[number];

const TYPEORM_LOG_LEVEL_SET = new Set<string>(TYPEORM_LOG_LEVELS);

export function parseDbLogging(raw: string): TypeOrmLogLevel[] | false {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error('DB_LOGGING must not be empty');
  }

  if (trimmed === 'false' || trimmed === 'none') {
    return false;
  }

  const tokens = trimmed.split(',').map((token) => token.trim());
  const levels: TypeOrmLogLevel[] = [];
  const seen = new Set<string>();

  for (const token of tokens) {
    if (
      !token ||
      token === 'false' ||
      token === 'none' ||
      !TYPEORM_LOG_LEVEL_SET.has(token)
    ) {
      throw new Error('DB_LOGGING contains an invalid level');
    }
    if (!seen.has(token)) {
      seen.add(token);
      levels.push(token as TypeOrmLogLevel);
    }
  }

  return levels;
}

const logLevel = () => z.string().trim().pipe(z.enum(LOG_LEVELS));

const nodeEnv = () => z.string().trim().pipe(z.enum(NODE_ENVS));

const strictBoolean = () =>
  z
    .string()
    .trim()
    .pipe(z.enum(['true', 'false']))
    .transform((value) => value === 'true');

const dbLogging = () =>
  z.string().transform((value, ctx) => {
    try {
      return parseDbLogging(value);
    } catch {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'invalid DB_LOGGING value',
      });
      return z.NEVER;
    }
  });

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
  SERVICE_NAME: nonEmptyString(),
  NODE_ENV: nodeEnv(),
  TRUST_PROXY: strictBoolean(),
  DB_LOGGING: dbLogging(),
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
