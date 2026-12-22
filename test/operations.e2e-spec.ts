import { ConfigService } from '@nestjs/config';
import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { DataSource } from 'typeorm';
import { StructuredLoggerService } from '../src/common/logging/structured-logger.service';
import { RateLimitService } from '../src/common/rate-limit/rate-limit.service';
import { createTestApp, resetDatabase } from './support/database';

const UUID_V4_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function parseJsonLines(chunks: string[]): Array<Record<string, unknown>> {
  return chunks
    .join('')
    .split('\n')
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

describe('operations (e2e)', () => {
  let app: NestFastifyApplication;
  let dataSource: DataSource;
  let appDataSource: DataSource;
  let configService: ConfigService;
  let rateLimitService: RateLimitService;
  let logger: StructuredLoggerService;

  beforeAll(async () => {
    dataSource = await resetDatabase();
    app = await createTestApp();
    appDataSource = app.get(DataSource);
    configService = app.get(ConfigService);
    rateLimitService = app.get(RateLimitService);
    logger = app.get(StructuredLoggerService);
  });

  afterAll(async () => {
    if (app) await app.close();
    if (dataSource?.isInitialized) await dataSource.destroy();
  });

  beforeEach(async () => {
    await rateLimitService.reset();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('GET /health returns 200 liveness payload without querying the database', async () => {
    const querySpy = jest.spyOn(appDataSource, 'query');

    const response = await app.inject({
      method: 'GET',
      url: '/health',
      remoteAddress: '10.2.0.1',
    });

    expect(response.statusCode).toBe(200);
    const body = response.json<{
      status: string;
      uptimeSeconds: number;
      timestamp: string;
    }>();
    expect(body.status).toBe('ok');
    expect(Number.isInteger(body.uptimeSeconds)).toBe(true);
    expect(body.uptimeSeconds).toBeGreaterThanOrEqual(0);
    expect(Number.isNaN(Date.parse(body.timestamp))).toBe(false);
    expect(new Date(body.timestamp).toISOString()).toBe(body.timestamp);
    expect(querySpy).not.toHaveBeenCalled();
  });

  it('GET /health/ready returns 200 when database responds', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/health/ready',
      remoteAddress: '10.2.0.2',
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      status: 'ok',
      checks: { database: 'up' },
    });
  });

  it('GET /health/ready returns 503 without leaking secrets on database failure or timeout', async () => {
    const stderrChunks: string[] = [];
    jest
      .spyOn(process.stderr, 'write')
      .mockImplementation((chunk: string | Uint8Array) => {
        stderrChunks.push(String(chunk));
        return true;
      });

    jest
      .spyOn(appDataSource, 'query')
      .mockRejectedValueOnce(
        new Error('postgres://secret-user:secret-pass@db-host:5432/prod'),
      );

    const failureResponse = await app.inject({
      method: 'GET',
      url: '/health/ready',
      remoteAddress: '10.2.0.3',
    });

    expect(failureResponse.statusCode).toBe(503);
    expect(failureResponse.json()).toEqual({
      status: 'error',
      checks: { database: 'down' },
    });
    expect(failureResponse.body).not.toContain('secret-user');
    expect(failureResponse.body).not.toContain('secret-pass');
    expect(failureResponse.body).not.toContain('postgres://');

    const originalGetOrThrow = configService.getOrThrow.bind(configService);
    jest
      .spyOn(configService, 'getOrThrow')
      .mockImplementation((key: string) => {
        if (key === 'HEALTH_CHECK_TIMEOUT_MS') {
          return 30;
        }
        return originalGetOrThrow(key);
      });

    let resolveHangingQuery: ((value: unknown) => void) | undefined;
    jest.spyOn(appDataSource, 'query').mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveHangingQuery = resolve;
        }),
    );

    try {
      const timeoutResponse = await app.inject({
        method: 'GET',
        url: '/health/ready',
        remoteAddress: '10.2.0.4',
      });

      expect(timeoutResponse.statusCode).toBe(503);
      expect(timeoutResponse.json()).toEqual({
        status: 'error',
        checks: { database: 'down' },
      });
    } finally {
      resolveHangingQuery?.([]);
    }

    const stderrOutput = stderrChunks.join('');
    expect(stderrOutput).not.toContain('secret-user');
    expect(stderrOutput).not.toContain('secret-pass');
    expect(stderrOutput).not.toContain('postgres://');
  });

  it('exempts health endpoints from global rate limiting', async () => {
    const max = configService.getOrThrow<number>('RATE_LIMIT_GLOBAL_MAX');

    for (let i = 0; i < max; i += 1) {
      const allowed = await app.inject({
        method: 'GET',
        url: '/',
        remoteAddress: '10.2.0.5',
      });
      expect(allowed.statusCode).toBe(200);
    }

    const blocked = await app.inject({
      method: 'GET',
      url: '/',
      remoteAddress: '10.2.0.5',
    });
    expect(blocked.statusCode).toBe(429);

    const liveness = await app.inject({
      method: 'GET',
      url: '/health',
      remoteAddress: '10.2.0.5',
    });
    expect(liveness.statusCode).toBe(200);

    const readiness = await app.inject({
      method: 'GET',
      url: '/health/ready',
      remoteAddress: '10.2.0.5',
    });
    expect(readiness.statusCode).toBe(200);
  });

  it('echoes a valid x-request-id header and includes it in the access log', async () => {
    const stdoutChunks: string[] = [];
    jest
      .spyOn(process.stdout, 'write')
      .mockImplementation((chunk: string | Uint8Array) => {
        stdoutChunks.push(String(chunk));
        return true;
      });

    const response = await app.inject({
      method: 'GET',
      url: '/health',
      remoteAddress: '10.2.0.6',
      headers: {
        'x-request-id': '  trace_abc-123  ',
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['x-request-id']).toBe('trace_abc-123');

    const logs = parseJsonLines(stdoutChunks);
    const accessLog = logs.find((entry) => entry.context === 'HTTP');
    expect(accessLog).toBeDefined();
    expect(accessLog?.requestId).toBe('trace_abc-123');
    expect(accessLog?.method).toBe('GET');
    expect(accessLog?.path).toBe('/health');
    expect(accessLog?.statusCode).toBe(200);
  });

  it('generates a UUID v4 when x-request-id is missing or invalid', async () => {
    const stdoutChunks: string[] = [];
    jest
      .spyOn(process.stdout, 'write')
      .mockImplementation((chunk: string | Uint8Array) => {
        stdoutChunks.push(String(chunk));
        return true;
      });

    const missingResponse = await app.inject({
      method: 'GET',
      url: '/health',
      remoteAddress: '10.2.0.7',
    });

    const missingId = String(missingResponse.headers['x-request-id'] ?? '');
    expect(missingResponse.statusCode).toBe(200);
    expect(missingId).toMatch(UUID_V4_PATTERN);

    const oversizedResponse = await app.inject({
      method: 'GET',
      url: '/health',
      remoteAddress: '10.2.0.8',
      headers: {
        'x-request-id': 'a'.repeat(129),
      },
    });

    const oversizedId = String(oversizedResponse.headers['x-request-id'] ?? '');
    expect(oversizedResponse.statusCode).toBe(200);
    expect(oversizedId).toMatch(UUID_V4_PATTERN);
    expect(oversizedId).not.toBe('a'.repeat(129));

    const invalidCharsResponse = await app.inject({
      method: 'GET',
      url: '/health',
      remoteAddress: '10.2.0.9',
      headers: {
        'x-request-id': 'bad id/with spaces',
      },
    });

    const invalidCharsId = String(
      invalidCharsResponse.headers['x-request-id'] ?? '',
    );
    expect(invalidCharsResponse.statusCode).toBe(200);
    expect(invalidCharsId).toMatch(UUID_V4_PATTERN);
    expect(invalidCharsId).not.toBe('bad id/with spaces');

    const logs = parseJsonLines(stdoutChunks).filter(
      (entry) => entry.context === 'HTTP',
    );
    expect(logs.map((entry) => entry.requestId)).toEqual([
      missingId,
      oversizedId,
      invalidCharsId,
    ]);
  });

  it('logs structured info JSON access entry with query-stripped path', async () => {
    const stdoutChunks: string[] = [];
    jest
      .spyOn(process.stdout, 'write')
      .mockImplementation((chunk: string | Uint8Array) => {
        stdoutChunks.push(String(chunk));
        return true;
      });

    const response = await app.inject({
      method: 'GET',
      url: '/health?token=secret-query-value',
      remoteAddress: '10.2.0.10',
      headers: {
        'x-request-id': 'query-strip-check',
      },
    });

    expect(response.statusCode).toBe(200);

    const rawLines = stdoutChunks
      .join('')
      .split('\n')
      .filter((line) => line.trim().length > 0);
    expect(rawLines.join('\n')).not.toContain('secret-query-value');

    const logs = rawLines.map(
      (line) => JSON.parse(line) as Record<string, unknown>,
    );
    const accessLog = logs.find(
      (entry) =>
        entry.context === 'HTTP' && entry.requestId === 'query-strip-check',
    );
    expect(accessLog).toBeDefined();
    expect(typeof accessLog?.timestamp).toBe('string');
    expect(Number.isNaN(Date.parse(String(accessLog?.timestamp)))).toBe(false);
    expect(accessLog?.level).toBe('info');
    expect(accessLog?.context).toBe('HTTP');
    expect(typeof accessLog?.message).toBe('string');
    expect(accessLog?.requestId).toBe('query-strip-check');
    expect(accessLog?.method).toBe('GET');
    expect(accessLog?.path).toBe('/health');
    expect(accessLog?.statusCode).toBe(200);
    expect(typeof accessLog?.durationMs).toBe('number');
    expect(Number(accessLog?.durationMs)).toBeGreaterThanOrEqual(0);
  });

  it('redacts sensitive metadata via the DI-registered StructuredLoggerService', () => {
    const stdoutChunks: string[] = [];
    jest
      .spyOn(process.stdout, 'write')
      .mockImplementation((chunk: string | Uint8Array) => {
        stdoutChunks.push(String(chunk));
        return true;
      });

    logger.log('auth event', 'AuthService', {
      Authorization: 'Bearer super-secret-jwt',
      nested: { password: 'super-secret-password', otp: '123456' },
    });

    const raw = stdoutChunks.join('');
    expect(raw).not.toContain('super-secret-jwt');
    expect(raw).not.toContain('super-secret-password');
    expect(raw).not.toContain('123456');

    const [entry] = parseJsonLines(stdoutChunks);
    expect(entry.Authorization).toBe('[REDACTED]');
    expect(entry.nested).toEqual({
      password: '[REDACTED]',
      otp: '[REDACTED]',
    });
  });
});
