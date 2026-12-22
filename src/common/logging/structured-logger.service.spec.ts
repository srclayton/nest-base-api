import { RequestContextService } from './request-context.service';
import { StructuredLoggerService } from './structured-logger.service';

describe('StructuredLoggerService', () => {
  let stdoutSpy: jest.SpyInstance;
  let stderrSpy: jest.SpyInstance;

  beforeEach(() => {
    stdoutSpy = jest
      .spyOn(process.stdout, 'write')
      .mockImplementation(() => true);
    stderrSpy = jest
      .spyOn(process.stderr, 'write')
      .mockImplementation(() => true);
  });

  afterEach(() => {
    stdoutSpy.mockRestore();
    stderrSpy.mockRestore();
  });

  const parseWrites = (spy: jest.SpyInstance): Record<string, unknown>[] =>
    spy.mock.calls.map(([chunk]) => {
      const line = String(chunk);
      expect(line.endsWith('\n')).toBe(true);
      expect(line.slice(0, -1)).not.toContain('\n');
      return JSON.parse(line.trim()) as Record<string, unknown>;
    });

  it('emits single-line JSON to stdout and stderr by level', () => {
    const logger = new StructuredLoggerService('debug');

    logger.debug('debug msg', 'DebugCtx', { step: 1 });
    logger.verbose('verbose msg', 'VerboseCtx');
    logger.log('info msg', 'InfoCtx', { requestId: 'req-1' });
    logger.warn('warn msg', 'WarnCtx');
    logger.error('error msg', 'ErrorCtx', { reason: 'database_error' });
    logger.fatal('fatal msg', 'FatalCtx');

    const stdoutEntries = parseWrites(stdoutSpy);
    const stderrEntries = parseWrites(stderrSpy);

    expect(stdoutEntries).toHaveLength(3);
    expect(stderrEntries).toHaveLength(3);

    expect(stdoutEntries[0]).toMatchObject({
      level: 'debug',
      context: 'DebugCtx',
      message: 'debug msg',
      step: 1,
    });
    expect(stdoutEntries[1]).toMatchObject({
      level: 'debug',
      context: 'VerboseCtx',
      message: 'verbose msg',
    });
    expect(stdoutEntries[2]).toMatchObject({
      level: 'info',
      context: 'InfoCtx',
      message: 'info msg',
      requestId: 'req-1',
    });

    expect(stderrEntries[0]).toMatchObject({
      level: 'warn',
      context: 'WarnCtx',
      message: 'warn msg',
    });
    expect(stderrEntries[1]).toMatchObject({
      level: 'error',
      context: 'ErrorCtx',
      message: 'error msg',
      reason: 'database_error',
    });
    expect(stderrEntries[2]).toMatchObject({
      level: 'fatal',
      context: 'FatalCtx',
      message: 'fatal msg',
    });

    for (const entry of [...stdoutEntries, ...stderrEntries]) {
      expect(typeof entry.timestamp).toBe('string');
      expect(Number.isNaN(Date.parse(entry.timestamp as string))).toBe(false);
    }
  });

  it('filters log entries strictly below configured LOG_LEVEL', () => {
    const warnLogger = new StructuredLoggerService('warn');

    warnLogger.debug('suppressed debug', 'Ctx');
    warnLogger.log('suppressed info', 'Ctx');
    warnLogger.warn('visible warn', 'Ctx');
    warnLogger.error('visible error', 'Ctx');

    expect(stdoutSpy).not.toHaveBeenCalled();
    const stderrEntries = parseWrites(stderrSpy);
    expect(stderrEntries).toHaveLength(2);
    expect(stderrEntries.map((entry) => entry.level)).toEqual([
      'warn',
      'error',
    ]);

    stdoutSpy.mockClear();
    stderrSpy.mockClear();

    const errorLogger = new StructuredLoggerService('error');
    errorLogger.debug('suppressed debug', 'Ctx');
    errorLogger.log('suppressed info', 'Ctx');
    errorLogger.warn('suppressed warn', 'Ctx');
    errorLogger.error('visible error', 'Ctx');

    expect(stdoutSpy).not.toHaveBeenCalled();
    expect(parseWrites(stderrSpy)).toHaveLength(1);
    expect(parseWrites(stderrSpy)[0].level).toBe('error');
  });

  it('recursively redacts sensitive keys across objects and arrays', () => {
    const logger = new StructuredLoggerService('debug');

    logger.log('auth event', 'AuthService', {
      password: 'plain-password',
      NewPassword: 'new-plain-password',
      headers: {
        Authorization: 'Bearer secret-jwt',
        cookie: 'session=abc',
        'Set-Cookie': 'refresh=xyz',
      },
      tokens: [
        {
          accessToken: 'acc-123',
          RefreshToken: 'ref-456',
          OTP: '654321',
          Token: 'tok-789',
          safeField: 'visible',
        },
      ],
      safe: 'keep-me',
    });

    const [entry] = parseWrites(stdoutSpy);
    expect(entry.password).toBe('[REDACTED]');
    expect(entry.NewPassword).toBe('[REDACTED]');
    expect(entry.safe).toBe('keep-me');
    expect(entry.headers).toEqual({
      Authorization: '[REDACTED]',
      cookie: '[REDACTED]',
      'Set-Cookie': '[REDACTED]',
    });
    expect(entry.tokens).toEqual([
      {
        accessToken: '[REDACTED]',
        RefreshToken: '[REDACTED]',
        OTP: '[REDACTED]',
        Token: '[REDACTED]',
        safeField: 'visible',
      },
    ]);
  });

  it('serializes circular references and Error instances safely', () => {
    const logger = new StructuredLoggerService('debug');

    const circular: Record<string, unknown> = {
      name: 'node',
      token: 'secret-in-cycle',
    };
    circular.self = circular;

    const customError = Object.assign(new Error('boom'), {
      password: 'leaked-error-password',
      code: 'E_FAIL',
    });

    expect(() =>
      logger.error('failure', 'Ctx', { circular, error: customError }),
    ).not.toThrow();

    const [entry] = parseWrites(stderrSpy);
    expect(entry.circular).toEqual({
      name: 'node',
      token: '[REDACTED]',
      self: '[Circular]',
    });
    expect(entry.error).toMatchObject({
      name: 'Error',
      message: 'boom',
      password: '[REDACTED]',
      code: 'E_FAIL',
    });
    expect(typeof (entry.error as Record<string, unknown>).stack).toBe(
      'string',
    );
  });

  it('attaches service, environment, category, event, outcome, and active request context', () => {
    const contextService = new RequestContextService();
    const logger = new StructuredLoggerService('debug', contextService, {
      service: 'default-api',
      environment: 'development',
    });

    logger.emit('info', 'outside context', 'BootCtx', {
      timestamp: 'fake-ts',
      level: 'debug',
      context: 'FakeCtx',
      message: 'fake-msg',
      service: 'fake-svc',
      environment: 'fake-env',
      category: 'business',
      event: 'app.boot',
      outcome: 'success',
    });

    const [outsideEntry] = parseWrites(stdoutSpy);
    expect(outsideEntry).toMatchObject({
      level: 'info',
      service: 'default-api',
      environment: 'development',
      category: 'business',
      context: 'BootCtx',
      message: 'outside context',
      event: 'app.boot',
      outcome: 'success',
    });
    expect(outsideEntry.timestamp).not.toBe('fake-ts');
    expect(outsideEntry.request_id).toBeUndefined();

    stdoutSpy.mockClear();

    contextService.runWithContext(
      {
        request_id: 'req-42',
        correlation_id: 'corr-42',
        service: 'ctx-api',
        environment: 'test',
        origin: 'https://app.example.com',
        ip: '127.0.0.1',
        actor: {
          type: 'user',
          id: 'user-7',
          role: 'ADMIN',
          auth_method: 'jwt_cookie',
        },
      },
      () => {
        logger.emit('info', 'inside context', 'HttpCtx', {
          event: 'user.read',
          outcome: 'success',
          service: 'meta-svc',
          environment: 'meta-env',
        });
      },
    );

    const [insideEntry] = parseWrites(stdoutSpy);
    expect(insideEntry).toMatchObject({
      level: 'info',
      service: 'ctx-api',
      environment: 'test',
      category: 'operational',
      context: 'HttpCtx',
      message: 'inside context',
      event: 'user.read',
      outcome: 'success',
      request_id: 'req-42',
      correlation_id: 'corr-42',
      origin: 'https://app.example.com',
      ip: '127.0.0.1',
      actor: {
        type: 'user',
        id: 'user-7',
        role: 'ADMIN',
        auth_method: 'jwt_cookie',
      },
    });
  });

  it('emits distinct fatal level to stderr regardless of LOG_LEVEL', () => {
    const logger = new StructuredLoggerService('error');

    logger.fatal('unrecoverable error', 'Bootstrap', { code: 'E_FATAL' });

    expect(stdoutSpy).not.toHaveBeenCalled();
    const [entry] = parseWrites(stderrSpy);
    expect(entry).toMatchObject({
      level: 'fatal',
      context: 'Bootstrap',
      message: 'unrecoverable error',
      category: 'operational',
      code: 'E_FATAL',
    });
  });

  it('serializes bigint values as decimal strings', () => {
    const logger = new StructuredLoggerService('debug');

    const errorWithBigInt = Object.assign(new Error('overflow'), {
      rowId: BigInt('9007199254740993123456'),
    });

    expect(() =>
      logger.log({ count: BigInt(42) }, 'BigIntCtx', {
        id: BigInt('123456789012345678901234567890'),
        nested: [{ delta: BigInt(-7) }],
        error: errorWithBigInt,
      }),
    ).not.toThrow();

    const [entry] = parseWrites(stdoutSpy);
    expect(entry.message).toEqual({ count: '42' });
    expect(entry.id).toBe('123456789012345678901234567890');
    expect(entry.nested).toEqual([{ delta: '-7' }]);
    expect(entry.error).toMatchObject({
      rowId: '9007199254740993123456',
    });
  });

  it('recursively redacts all 18 sensitive keys case-insensitively', () => {
    const logger = new StructuredLoggerService('debug');

    logger.log('redaction check', 'SecurityCtx', {
      Password: 'p1',
      newPassword: 'p2',
      AUTHORIZATION: 'Bearer jwt',
      Cookie: 'a=b',
      'Set-Cookie': 'c=d',
      accessToken: 'at1',
      refreshToken: 'rt1',
      ACCESS_TOKEN: 'at2',
      REFRESH_TOKEN: 'rt2',
      nested: {
        OTP: '123456',
        Token: 'tok',
        Secret: 'sec',
        apiKey: 'ak',
        'X-Api-Key': 'xak',
        items: [
          {
            sessionId: 'sid',
            Email: 'user@example.com',
            CPF: '000.000.000-00',
            CNPJ: '00.000.000/0001-00',
            keep: 'visible',
          },
        ],
      },
    });

    const [entry] = parseWrites(stdoutSpy);
    expect(entry.Password).toBe('[REDACTED]');
    expect(entry.newPassword).toBe('[REDACTED]');
    expect(entry.AUTHORIZATION).toBe('[REDACTED]');
    expect(entry.Cookie).toBe('[REDACTED]');
    expect(entry['Set-Cookie']).toBe('[REDACTED]');
    expect(entry.accessToken).toBe('[REDACTED]');
    expect(entry.refreshToken).toBe('[REDACTED]');
    expect(entry.ACCESS_TOKEN).toBe('[REDACTED]');
    expect(entry.REFRESH_TOKEN).toBe('[REDACTED]');
    expect(entry.nested).toEqual({
      OTP: '[REDACTED]',
      Token: '[REDACTED]',
      Secret: '[REDACTED]',
      apiKey: '[REDACTED]',
      'X-Api-Key': '[REDACTED]',
      items: [
        {
          sessionId: '[REDACTED]',
          Email: '[REDACTED]',
          CPF: '[REDACTED]',
          CNPJ: '[REDACTED]',
          keep: 'visible',
        },
      ],
    });
  });

  it('emits audit events at info for success and warn for failure', () => {
    const logger = new StructuredLoggerService('info');

    logger.audit('auth.login', 'success', 'AuthController', {
      target_user_id: 'user-1',
      auth_method: 'password',
      category: 'operational',
      event: 'spoofed',
      outcome: 'failure',
    });
    logger.audit('auth.login', 'failure', 'AuthController', {
      reason: 'invalid_credentials',
      email: 'leaked@example.com',
      password: 'secret-value',
    });

    const [successEntry] = parseWrites(stdoutSpy);
    const [failureEntry] = parseWrites(stderrSpy);

    expect(successEntry).toMatchObject({
      level: 'info',
      category: 'audit',
      event: 'auth.login',
      outcome: 'success',
      context: 'AuthController',
      target_user_id: 'user-1',
      auth_method: 'password',
    });
    expect(failureEntry).toMatchObject({
      level: 'warn',
      category: 'audit',
      event: 'auth.login',
      outcome: 'failure',
      context: 'AuthController',
      reason: 'invalid_credentials',
      email: '[REDACTED]',
      password: '[REDACTED]',
    });
  });
});
