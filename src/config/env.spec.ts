import { parseDbLogging, validateEnv } from './env';

function buildValidEnv(): Record<string, string> {
  return {
    DB_TYPE: 'postgres',
    DB_HOST: 'localhost',
    DB_PORT: '5432',
    DB_USER: 'postgres',
    DB_PASSWORD: 'super-secret-db-password',
    DB_DATABASE: 'app',
    PORT: '3000',
    API_CORS_ORIGIN: '["http://localhost:3000"]',
    EMAIL_FROM_NAME: 'Nest API',
    EMAIL_FROM_ADDRESS: 'no-reply@example.com',
    EMAIL_HOST: 'smtp.example.com',
    EMAIL_PORT: '465',
    EMAIL_SECURE: 'true',
    EMAIL_USER: 'mailer',
    EMAIL_PASS: 'super-secret-email-password',
    JWT_PUBLIC_ACCESS_TOKEN: 'public-access-key',
    JWT_PRIVATE_ACCESS_TOKEN: 'private-access-secret',
    JWT_PUBLIC_REFRESH_TOKEN: 'public-refresh-key',
    JWT_PRIVATE_REFRESH_TOKEN: 'private-refresh-secret',
    OTP_TTL_MINUTES: '15',
    RATE_LIMIT_GLOBAL_MAX: '100',
    RATE_LIMIT_GLOBAL_WINDOW_SECONDS: '60',
    LOGIN_RATE_LIMIT_MAX: '5',
    LOGIN_RATE_LIMIT_WINDOW_SECONDS: '60',
    FORGOT_PASSWORD_RATE_LIMIT_MAX: '3',
    FORGOT_PASSWORD_RATE_LIMIT_WINDOW_SECONDS: '60',
    REDIS_HOST: '127.0.0.1',
    REDIS_PORT: '6379',
    REDIS_ROLE_CACHE_TTL_SECONDS: '60',
    REDIS_COMMAND_TIMEOUT_MS: '500',
    LOG_LEVEL: 'info',
    HEALTH_CHECK_TIMEOUT_MS: '2000',
    SERVICE_NAME: 'nest-base-api',
    NODE_ENV: 'test',
    TRUST_PROXY: 'false',
    DB_LOGGING: 'false',
  };
}

describe('validateEnv', () => {
  it('parses a complete valid environment', () => {
    const parsed = validateEnv(buildValidEnv());

    expect(parsed.DB_PORT).toBe(5432);
    expect(parsed.PORT).toBe(3000);
    expect(parsed.EMAIL_PORT).toBe(465);
    expect(parsed.OTP_TTL_MINUTES).toBe(15);
    expect(parsed.RATE_LIMIT_GLOBAL_MAX).toBe(100);
    expect(parsed.RATE_LIMIT_GLOBAL_WINDOW_SECONDS).toBe(60);
    expect(parsed.LOGIN_RATE_LIMIT_MAX).toBe(5);
    expect(parsed.LOGIN_RATE_LIMIT_WINDOW_SECONDS).toBe(60);
    expect(parsed.FORGOT_PASSWORD_RATE_LIMIT_MAX).toBe(3);
    expect(parsed.FORGOT_PASSWORD_RATE_LIMIT_WINDOW_SECONDS).toBe(60);
    expect(parsed.REDIS_HOST).toBe('127.0.0.1');
    expect(parsed.REDIS_PORT).toBe(6379);
    expect(parsed.REDIS_ROLE_CACHE_TTL_SECONDS).toBe(60);
    expect(parsed.REDIS_COMMAND_TIMEOUT_MS).toBe(500);
    expect(parsed.REDIS_PASSWORD).toBeUndefined();
    expect(parsed.EMAIL_CCO_ADDRESS).toBeUndefined();
  });

  it('throws listing missing keys without exposing values', () => {
    const env = buildValidEnv();
    delete env.OTP_TTL_MINUTES;
    env.JWT_PRIVATE_ACCESS_TOKEN = '   ';

    let thrown: Error | undefined;
    try {
      validateEnv(env);
    } catch (error) {
      thrown = error as Error;
    }

    expect(thrown).toBeDefined();
    expect(thrown?.message).toContain('OTP_TTL_MINUTES');
    expect(thrown?.message).toContain('JWT_PRIVATE_ACCESS_TOKEN');
    expect(thrown?.message).not.toContain('super-secret-db-password');
    expect(thrown?.message).not.toContain('super-secret-email-password');
    expect(thrown?.message).not.toContain('private-refresh-secret');
  });

  it('throws naming non-positive integer keys', () => {
    const env = buildValidEnv();
    env.PORT = '0';
    env.OTP_TTL_MINUTES = '-5';
    env.LOGIN_RATE_LIMIT_MAX = '1.5';
    env.RATE_LIMIT_GLOBAL_WINDOW_SECONDS = 'abc';
    env.FORGOT_PASSWORD_RATE_LIMIT_MAX = '9007199254740993';

    let thrown: Error | undefined;
    try {
      validateEnv(env);
    } catch (error) {
      thrown = error as Error;
    }

    expect(thrown).toBeDefined();
    expect(thrown?.message).toContain('PORT');
    expect(thrown?.message).toContain('OTP_TTL_MINUTES');
    expect(thrown?.message).toContain('LOGIN_RATE_LIMIT_MAX');
    expect(thrown?.message).toContain('RATE_LIMIT_GLOBAL_WINDOW_SECONDS');
    expect(thrown?.message).toContain('FORGOT_PASSWORD_RATE_LIMIT_MAX');

    const overflowEnv = buildValidEnv();
    overflowEnv.OTP_TTL_MINUTES = '9007199254740991';
    expect(() => validateEnv(overflowEnv)).toThrow('OTP_TTL_MINUTES');
  });

  it('throws listing invalid or out-of-range Redis keys without exposing values', () => {
    const env = buildValidEnv();
    env.REDIS_HOST = '   ';
    env.REDIS_PORT = '65536';
    env.REDIS_ROLE_CACHE_TTL_SECONDS = '2147483648';
    env.REDIS_COMMAND_TIMEOUT_MS = '0';
    env.REDIS_PASSWORD = 'super-secret-redis-password';

    let thrown: Error | undefined;
    try {
      validateEnv(env);
    } catch (error) {
      thrown = error as Error;
    }

    expect(thrown).toBeDefined();
    expect(thrown?.message).toContain('REDIS_HOST');
    expect(thrown?.message).toContain('REDIS_PORT');
    expect(thrown?.message).toContain('REDIS_ROLE_CACHE_TTL_SECONDS');
    expect(thrown?.message).toContain('REDIS_COMMAND_TIMEOUT_MS');
    expect(thrown?.message).not.toContain('REDIS_PASSWORD');
    expect(thrown?.message).not.toContain('super-secret-redis-password');
    expect(thrown?.message).not.toContain('65536');
    expect(thrown?.message).not.toContain('2147483648');

    const missingEnv = buildValidEnv();
    delete missingEnv.REDIS_HOST;
    delete missingEnv.REDIS_PORT;
    delete missingEnv.REDIS_ROLE_CACHE_TTL_SECONDS;
    delete missingEnv.REDIS_COMMAND_TIMEOUT_MS;
    expect(() => validateEnv(missingEnv)).toThrow(
      /REDIS_HOST.*REDIS_PORT.*REDIS_ROLE_CACHE_TTL_SECONDS.*REDIS_COMMAND_TIMEOUT_MS/,
    );
  });

  it('allows omitted or empty REDIS_PASSWORD', () => {
    const omitted = buildValidEnv();
    expect(validateEnv(omitted).REDIS_PASSWORD).toBeUndefined();

    const empty = buildValidEnv();
    empty.REDIS_PASSWORD = '';
    expect(validateEnv(empty).REDIS_PASSWORD).toBe('');

    const whitespace = buildValidEnv();
    whitespace.REDIS_PASSWORD = '   ';
    expect(validateEnv(whitespace).REDIS_PASSWORD).toBe('   ');
  });

  it('rejects missing or invalid LOG_LEVEL without exposing secrets', () => {
    const missingEnv = buildValidEnv();
    delete missingEnv.LOG_LEVEL;

    let missingError: Error | undefined;
    try {
      validateEnv(missingEnv);
    } catch (error) {
      missingError = error as Error;
    }

    expect(missingError).toBeDefined();
    expect(missingError?.message).toContain('LOG_LEVEL');
    expect(missingError?.message).not.toContain('super-secret-db-password');
    expect(missingError?.message).not.toContain('super-secret-email-password');
    expect(missingError?.message).not.toContain('private-access-secret');

    for (const invalidLevel of ['', '   ', 'verbose', 'trace', 'INFO']) {
      const invalidEnv = buildValidEnv();
      invalidEnv.LOG_LEVEL = invalidLevel;

      let invalidError: Error | undefined;
      try {
        validateEnv(invalidEnv);
      } catch (error) {
        invalidError = error as Error;
      }

      expect(invalidError).toBeDefined();
      expect(invalidError?.message).toContain('LOG_LEVEL');
      expect(invalidError?.message).not.toContain('super-secret-db-password');
      expect(invalidError?.message).not.toContain('private-refresh-secret');
    }
  });

  it('rejects invalid HEALTH_CHECK_TIMEOUT_MS values', () => {
    const missingEnv = buildValidEnv();
    delete missingEnv.HEALTH_CHECK_TIMEOUT_MS;

    let missingError: Error | undefined;
    try {
      validateEnv(missingEnv);
    } catch (error) {
      missingError = error as Error;
    }

    expect(missingError).toBeDefined();
    expect(missingError?.message).toContain('HEALTH_CHECK_TIMEOUT_MS');
    expect(missingError?.message).not.toContain('super-secret-db-password');

    for (const invalidValue of [
      '',
      '0',
      '-100',
      '150.5',
      'abc',
      '9007199254740993',
    ]) {
      const invalidEnv = buildValidEnv();
      invalidEnv.HEALTH_CHECK_TIMEOUT_MS = invalidValue;

      let invalidError: Error | undefined;
      try {
        validateEnv(invalidEnv);
      } catch (error) {
        invalidError = error as Error;
      }

      expect(invalidError).toBeDefined();
      expect(invalidError?.message).toContain('HEALTH_CHECK_TIMEOUT_MS');
      expect(invalidError?.message).not.toContain('super-secret-db-password');
    }
  });

  it('parses valid LOG_LEVEL and HEALTH_CHECK_TIMEOUT_MS', () => {
    for (const level of ['debug', 'info', 'warn', 'error'] as const) {
      const env = buildValidEnv();
      env.LOG_LEVEL = `  ${level}  `;
      env.HEALTH_CHECK_TIMEOUT_MS = ' 2500 ';

      const parsed = validateEnv(env);

      expect(parsed.LOG_LEVEL).toBe(level);
      expect(parsed.HEALTH_CHECK_TIMEOUT_MS).toBe(2500);
    }
  });

  it('parses SERVICE_NAME and NODE_ENV and rejects invalid values without exposing secrets', () => {
    for (const envName of ['development', 'test', 'production'] as const) {
      const env = buildValidEnv();
      env.SERVICE_NAME = '  esquadri-api  ';
      env.NODE_ENV = `  ${envName}  `;

      const parsed = validateEnv(env);

      expect(parsed.SERVICE_NAME).toBe('esquadri-api');
      expect(parsed.NODE_ENV).toBe(envName);
    }

    const missingEnv = buildValidEnv();
    delete missingEnv.SERVICE_NAME;
    delete missingEnv.NODE_ENV;

    let missingError: Error | undefined;
    try {
      validateEnv(missingEnv);
    } catch (error) {
      missingError = error as Error;
    }

    expect(missingError?.message).toContain('SERVICE_NAME');
    expect(missingError?.message).toContain('NODE_ENV');
    expect(missingError?.message).not.toContain('super-secret-db-password');
    expect(missingError?.message).not.toContain('private-access-secret');

    for (const badServiceName of ['', '   ']) {
      const invalidEnv = buildValidEnv();
      invalidEnv.SERVICE_NAME = badServiceName;
      expect(() => validateEnv(invalidEnv)).toThrow('SERVICE_NAME');
    }

    for (const badNodeEnv of ['', '   ', 'staging', 'PRODUCTION', 'dev']) {
      const invalidEnv = buildValidEnv();
      invalidEnv.NODE_ENV = badNodeEnv;

      let invalidError: Error | undefined;
      try {
        validateEnv(invalidEnv);
      } catch (error) {
        invalidError = error as Error;
      }

      expect(invalidError?.message).toContain('NODE_ENV');
      expect(invalidError?.message).not.toContain('super-secret-db-password');
      expect(invalidError?.message).not.toContain('private-refresh-secret');
    }
  });

  it('parses TRUST_PROXY and DB_LOGGING and rejects invalid values', () => {
    const trueEnv = buildValidEnv();
    trueEnv.TRUST_PROXY = '  true  ';
    trueEnv.DB_LOGGING = '  query, error, query, warn, migration  ';
    const parsedTrue = validateEnv(trueEnv);
    expect(parsedTrue.TRUST_PROXY).toBe(true);
    expect(parsedTrue.DB_LOGGING).toEqual([
      'query',
      'error',
      'warn',
      'migration',
    ]);

    const falseEnv = buildValidEnv();
    falseEnv.TRUST_PROXY = '  false  ';
    falseEnv.DB_LOGGING = '  none  ';
    const parsedFalse = validateEnv(falseEnv);
    expect(parsedFalse.TRUST_PROXY).toBe(false);
    expect(parsedFalse.DB_LOGGING).toBe(false);

    const allLevelsEnv = buildValidEnv();
    allLevelsEnv.DB_LOGGING = 'query,error,schema,warn,info,log,migration';
    expect(validateEnv(allLevelsEnv).DB_LOGGING).toEqual([
      'query',
      'error',
      'schema',
      'warn',
      'info',
      'log',
      'migration',
    ]);

    expect(parseDbLogging(' false ')).toBe(false);
    expect(parseDbLogging(' none ')).toBe(false);

    const missingEnv = buildValidEnv();
    delete missingEnv.TRUST_PROXY;
    delete missingEnv.DB_LOGGING;

    let missingError: Error | undefined;
    try {
      validateEnv(missingEnv);
    } catch (error) {
      missingError = error as Error;
    }

    expect(missingError?.message).toContain('TRUST_PROXY');
    expect(missingError?.message).toContain('DB_LOGGING');
    expect(missingError?.message).not.toContain('super-secret-db-password');

    for (const badTrustProxy of ['', '   ', '1', '0', 'yes', 'TRUE', 'FALSE']) {
      const invalidEnv = buildValidEnv();
      invalidEnv.TRUST_PROXY = badTrustProxy;

      let invalidError: Error | undefined;
      try {
        validateEnv(invalidEnv);
      } catch (error) {
        invalidError = error as Error;
      }

      expect(invalidError?.message).toContain('TRUST_PROXY');
      expect(invalidError?.message).not.toContain('super-secret-db-password');
    }

    for (const badDbLogging of [
      '',
      '   ',
      'true',
      'debug',
      'QUERY',
      'query,',
      ',query',
      'query,,error',
      'false,query',
      'none,error',
    ]) {
      const invalidEnv = buildValidEnv();
      invalidEnv.DB_LOGGING = badDbLogging;

      let invalidError: Error | undefined;
      try {
        validateEnv(invalidEnv);
      } catch (error) {
        invalidError = error as Error;
      }

      expect(invalidError?.message).toContain('DB_LOGGING');
      expect(invalidError?.message).not.toContain('super-secret-db-password');
      expect(invalidError?.message).not.toContain('private-access-secret');
    }
  });
});
