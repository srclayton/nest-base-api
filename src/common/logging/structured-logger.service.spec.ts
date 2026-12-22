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
      level: 'error',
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
});
