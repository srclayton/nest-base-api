import {
  CallHandler,
  ExecutionContext,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { lastValueFrom, of, throwError } from 'rxjs';
import { StructuredLoggerService } from '../../logging/structured-logger.service';
import {
  LoggingInterceptor,
  resolveRequestId,
  stripQueryString,
} from './logging.interceptor';

const UUID_V4_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function createMockContext(params: {
  method?: string;
  url?: string;
  headers?: Record<string, string | string[] | undefined>;
  statusCode?: number;
}) {
  const responseHeaders: Record<string, string> = {};
  const request = {
    method: params.method ?? 'GET',
    url: params.url ?? '/health',
    headers: params.headers ?? {},
  };
  const response = {
    statusCode: params.statusCode ?? 200,
    header(name: string, value: string) {
      responseHeaders[name.toLowerCase()] = value;
    },
  };
  const context = {
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => response,
    }),
  } as unknown as ExecutionContext;

  return { context, responseHeaders };
}

describe('LoggingInterceptor', () => {
  let stdoutSpy: jest.SpyInstance;
  let stderrSpy: jest.SpyInstance;
  let interceptor: LoggingInterceptor;

  beforeEach(() => {
    stdoutSpy = jest
      .spyOn(process.stdout, 'write')
      .mockImplementation(() => true);
    stderrSpy = jest
      .spyOn(process.stderr, 'write')
      .mockImplementation(() => true);
    interceptor = new LoggingInterceptor(new StructuredLoggerService('debug'));
  });

  afterEach(() => {
    stdoutSpy.mockRestore();
    stderrSpy.mockRestore();
  });

  it('reuses a valid trimmed x-request-id and logs query-stripped info JSON', async () => {
    const { context, responseHeaders } = createMockContext({
      method: 'POST',
      url: '/auth/login?token=secret-value&foo=bar',
      headers: { 'x-request-id': '  req_abc-123  ' },
      statusCode: 201,
    });
    const handler: CallHandler = { handle: () => of({ ok: true }) };

    const result = await lastValueFrom(interceptor.intercept(context, handler));

    expect(result).toEqual({ ok: true });
    expect(responseHeaders['x-request-id']).toBe('req_abc-123');
    expect(stdoutSpy).toHaveBeenCalledTimes(1);
    const entry = JSON.parse(String(stdoutSpy.mock.calls[0][0]).trim());
    expect(entry).toMatchObject({
      level: 'info',
      context: 'HTTP',
      requestId: 'req_abc-123',
      method: 'POST',
      path: '/auth/login',
      statusCode: 201,
    });
    expect(typeof entry.timestamp).toBe('string');
    expect(typeof entry.durationMs).toBe('number');
    expect(entry.durationMs).toBeGreaterThanOrEqual(0);
    expect(JSON.stringify(entry)).not.toContain('secret-value');
  });

  it('replaces missing, array, empty, oversized, or invalid x-request-id values with UUID v4', () => {
    const invalidValues: Array<string | string[] | undefined> = [
      undefined,
      '',
      '   ',
      ['req-1', 'req-2'],
      'a'.repeat(129),
      'bad\r\nheader',
      'bad value',
      'path/traversal',
    ];

    for (const value of invalidValues) {
      const id = resolveRequestId(value);
      expect(id).toMatch(UUID_V4_PATTERN);
    }

    expect(resolveRequestId('a'.repeat(128))).toBe('a'.repeat(128));
    expect(stripQueryString(undefined)).toBe('/');
    expect(stripQueryString('/health?token=abc')).toBe('/health');
  });

  it('logs structured error JSON with derived statusCode and rethrows', async () => {
    const httpError = new HttpException(
      { status: 'error', checks: { database: 'down' } },
      HttpStatus.SERVICE_UNAVAILABLE,
    );
    const first = createMockContext({
      method: 'GET',
      url: '/health/ready?token=leaked-query',
      headers: { 'x-request-id': 'req-err-503' },
    });

    await expect(
      lastValueFrom(
        interceptor.intercept(first.context, {
          handle: () => throwError(() => httpError),
        }),
      ),
    ).rejects.toBe(httpError);

    expect(first.responseHeaders['x-request-id']).toBe('req-err-503');

    const unknownError = new Error('unexpected failure');
    const second = createMockContext({
      method: 'GET',
      url: '/boom?password=hidden',
    });

    await expect(
      lastValueFrom(
        interceptor.intercept(second.context, {
          handle: () => throwError(() => unknownError),
        }),
      ),
    ).rejects.toBe(unknownError);

    expect(second.responseHeaders['x-request-id']).toMatch(UUID_V4_PATTERN);
    expect(stderrSpy).toHaveBeenCalledTimes(2);

    const firstEntry = JSON.parse(String(stderrSpy.mock.calls[0][0]).trim());
    expect(firstEntry).toMatchObject({
      level: 'error',
      context: 'HTTP',
      requestId: 'req-err-503',
      method: 'GET',
      path: '/health/ready',
      statusCode: 503,
    });
    expect(typeof firstEntry.durationMs).toBe('number');
    expect(JSON.stringify(firstEntry)).not.toContain('leaked-query');

    const secondEntry = JSON.parse(String(stderrSpy.mock.calls[1][0]).trim());
    expect(secondEntry).toMatchObject({
      level: 'error',
      context: 'HTTP',
      requestId: second.responseHeaders['x-request-id'],
      method: 'GET',
      path: '/boom',
      statusCode: 500,
    });
    expect(typeof secondEntry.durationMs).toBe('number');
    expect(JSON.stringify(secondEntry)).not.toContain('hidden');
  });
});
