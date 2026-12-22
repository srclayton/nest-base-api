import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { FastifyReply, FastifyRequest } from 'fastify';
import { RequestContextService } from './request-context.service';
import {
  registerRequestLoggingHooks,
  resolveCorrelationId,
  resolveOrigin,
} from './request-logging.hooks';
import { StructuredLoggerService } from './structured-logger.service';

const UUID_V4_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type HookFn = (
  request: FastifyRequest,
  reply: FastifyReply,
  done: () => void,
) => void;

function createMockApp() {
  const hooks: Record<string, HookFn> = {};
  const fastify = {
    addHook: jest.fn((name: string, fn: HookFn) => {
      hooks[name] = fn;
    }),
  };
  const app = {
    getHttpAdapter: () => ({
      getInstance: () => fastify,
    }),
  } as unknown as NestFastifyApplication;

  return { app, hooks };
}

function createMockRequest(params: {
  method?: string;
  url?: string;
  ip?: string;
  headers?: Record<string, string | string[] | undefined>;
}): FastifyRequest {
  return {
    method: params.method ?? 'GET',
    url: params.url ?? '/test',
    ip: params.ip ?? '127.0.0.1',
    headers: params.headers ?? {},
  } as unknown as FastifyRequest;
}

function createMockReply(statusCode: number) {
  const headers: Record<string, string> = {};
  const reply = {
    statusCode,
    header: jest.fn((name: string, value: string) => {
      headers[name.toLowerCase()] = value;
      return reply;
    }),
  } as unknown as FastifyReply;

  return { reply, headers };
}

function runHook(
  hook: HookFn,
  request: FastifyRequest,
  reply: FastifyReply,
  onDone?: () => void,
): Promise<void> {
  return new Promise((resolve) => {
    hook(request, reply, () => {
      onDone?.();
      resolve();
    });
  });
}

describe('request-logging.hooks', () => {
  let stdoutSpy: jest.SpyInstance;
  let stderrSpy: jest.SpyInstance;
  let requestContext: RequestContextService;
  let logger: StructuredLoggerService;

  beforeEach(() => {
    stdoutSpy = jest
      .spyOn(process.stdout, 'write')
      .mockImplementation(() => true);
    stderrSpy = jest
      .spyOn(process.stderr, 'write')
      .mockImplementation(() => true);
    requestContext = new RequestContextService();
    logger = new StructuredLoggerService('debug', requestContext, {
      service: 'nest-base-api',
      environment: 'test',
    });
  });

  afterEach(() => {
    stdoutSpy.mockRestore();
    stderrSpy.mockRestore();
  });

  it('binds ALS context and emits one monotonic access log across status codes', async () => {
    const { app, hooks } = createMockApp();
    registerRequestLoggingHooks(app, logger, requestContext, {
      service: 'nest-base-api',
      environment: 'test',
    });

    const cases = [
      { status: 200, expectedLevel: 'info', expectedOutcome: 'success' },
      { status: 401, expectedLevel: 'warn', expectedOutcome: 'failure' },
      { status: 403, expectedLevel: 'warn', expectedOutcome: 'failure' },
      { status: 429, expectedLevel: 'warn', expectedOutcome: 'failure' },
      { status: 500, expectedLevel: 'error', expectedOutcome: 'failure' },
    ];

    const dateNowSpy = jest.spyOn(Date, 'now').mockReturnValue(1000);

    for (const testCase of cases) {
      stdoutSpy.mockClear();
      stderrSpy.mockClear();

      const request = createMockRequest({
        method: 'GET',
        url: `/items?token=secret-${testCase.status}`,
        ip: '10.0.0.12',
        headers: {
          'x-request-id': `  req_${testCase.status}  `,
          'x-correlation-id': `  corr_${testCase.status}  `,
          origin: ' https://app.example.com ',
        },
      });
      const { reply, headers } = createMockReply(testCase.status);

      let capturedContext;
      await runHook(hooks.onRequest, request, reply, () => {
        capturedContext = requestContext.getContext();
      });

      expect(headers['x-request-id']).toBe(`req_${testCase.status}`);
      expect(headers['x-correlation-id']).toBe(`corr_${testCase.status}`);
      expect(capturedContext).toEqual({
        request_id: `req_${testCase.status}`,
        correlation_id: `corr_${testCase.status}`,
        service: 'nest-base-api',
        environment: 'test',
        origin: 'https://app.example.com',
        ip: '10.0.0.12',
        actor: { type: 'anonymous' },
      });

      // Simulate wall-clock jumping backwards; monotonic hrtime must stay >= 0.
      dateNowSpy.mockReturnValue(500);

      await runHook(hooks.onResponse, request, reply);

      const targetSpy = testCase.status >= 400 ? stderrSpy : stdoutSpy;
      const otherSpy = testCase.status >= 400 ? stdoutSpy : stderrSpy;
      expect(targetSpy).toHaveBeenCalledTimes(1);
      expect(otherSpy).toHaveBeenCalledTimes(0);

      const rawLine = String(targetSpy.mock.calls[0][0]);
      expect(rawLine.endsWith('\n')).toBe(true);
      expect(rawLine.trim().split('\n')).toHaveLength(1);
      expect(rawLine).not.toContain(`secret-${testCase.status}`);

      const entry = JSON.parse(rawLine) as Record<string, unknown>;
      expect(entry).toMatchObject({
        level: testCase.expectedLevel,
        service: 'nest-base-api',
        environment: 'test',
        category: 'operational',
        context: 'HTTP',
        event: 'http.request',
        outcome: testCase.expectedOutcome,
        request_id: `req_${testCase.status}`,
        correlation_id: `corr_${testCase.status}`,
        method: 'GET',
        path: '/items',
        status_code: testCase.status,
        origin: 'https://app.example.com',
        ip: '10.0.0.12',
        actor: { type: 'anonymous' },
        requestId: `req_${testCase.status}`,
        statusCode: testCase.status,
      });
      expect(typeof entry.duration_ms).toBe('number');
      expect(Number(entry.duration_ms)).toBeGreaterThanOrEqual(0);
      expect(entry.durationMs).toBe(entry.duration_ms);
    }

    dateNowSpy.mockRestore();
  });

  it('rejects missing, oversized, array, invalid, or edge-CRLF IDs', async () => {
    const { app, hooks } = createMockApp();
    registerRequestLoggingHooks(app, logger, requestContext, {
      service: 'nest-base-api',
      environment: 'test',
    });

    const invalidIds: Array<string | string[] | undefined> = [
      undefined,
      '',
      '   ',
      ['req-1', 'req-2'],
      'a'.repeat(129),
      'bad id/with spaces',
      'req_123\r\n',
      '\r\nreq_123',
      'req\n123',
      'req\r123',
    ];

    for (const invalid of invalidIds) {
      const request = createMockRequest({
        headers: {
          'x-request-id': invalid,
          'x-correlation-id': invalid,
        },
      });
      const { reply, headers } = createMockReply(200);

      await runHook(hooks.onRequest, request, reply);

      expect(headers['x-request-id']).toMatch(UUID_V4_PATTERN);
      expect(headers['x-correlation-id']).toBe(headers['x-request-id']);
      expect(resolveCorrelationId(invalid, 'fallback-id')).toBe('fallback-id');
    }

    expect(resolveCorrelationId('  corr_ok-1  ', 'fallback-id')).toBe(
      'corr_ok-1',
    );
    expect(resolveCorrelationId('corr_ok-1\r\n', 'fallback-id')).toBe(
      'fallback-id',
    );
    expect(resolveCorrelationId('a'.repeat(128), 'fallback-id')).toBe(
      'a'.repeat(128),
    );
  });

  it('resolveOrigin returns null for missing, empty, whitespace, or array values', () => {
    expect(resolveOrigin(undefined)).toBeNull();
    expect(resolveOrigin('')).toBeNull();
    expect(resolveOrigin('   ')).toBeNull();
    expect(resolveOrigin(['https://a.test', 'https://b.test'])).toBeNull();
    expect(resolveOrigin(' https://valid.test ')).toBe('https://valid.test');
  });

  it('reflects actor mutated during request inside onResponse log', async () => {
    const { app, hooks } = createMockApp();
    registerRequestLoggingHooks(app, logger, requestContext, {
      service: 'nest-base-api',
      environment: 'test',
    });

    const request = createMockRequest({ method: 'GET', url: '/auth/whoIAm' });
    const { reply } = createMockReply(200);

    await runHook(hooks.onRequest, request, reply, () => {
      requestContext.setActor({
        type: 'user',
        id: 'user-42',
        role: 'admin',
        auth_method: 'jwt_cookie',
      });
    });

    await runHook(hooks.onResponse, request, reply);

    expect(stdoutSpy).toHaveBeenCalledTimes(1);
    const entry = JSON.parse(String(stdoutSpy.mock.calls[0][0])) as Record<
      string,
      unknown
    >;
    expect(entry.actor).toEqual({
      type: 'user',
      id: 'user-42',
      role: 'admin',
      auth_method: 'jwt_cookie',
    });
  });

  it('keeps access log duration monotonic and ignores Date.now rollback', async () => {
    const { app, hooks } = createMockApp();
    registerRequestLoggingHooks(app, logger, requestContext, {
      service: 'nest-base-api',
      environment: 'test',
    });

    const request = createMockRequest({ method: 'GET', url: '/health' });
    const { reply } = createMockReply(200);

    const hrtimeSpy = jest
      .spyOn(process.hrtime, 'bigint')
      .mockReturnValueOnce(BigInt(5_000_000))
      .mockReturnValueOnce(BigInt(4_000_000));

    await runHook(hooks.onRequest, request, reply);
    await runHook(hooks.onResponse, request, reply);

    expect(stdoutSpy).toHaveBeenCalledTimes(1);
    const entry = JSON.parse(String(stdoutSpy.mock.calls[0][0])) as Record<
      string,
      unknown
    >;
    expect(entry.duration_ms).toBe(0);
    expect(entry.durationMs).toBe(0);
    hrtimeSpy.mockRestore();
  });
});
