import { validateEnv } from './env';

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
    LOG_LEVEL: 'info',
    HEALTH_CHECK_TIMEOUT_MS: '2000',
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
});
