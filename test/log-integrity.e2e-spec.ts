import { HttpStatus } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { hash } from 'bcrypt';
import { DataSource, QueryFailedError, Repository } from 'typeorm';
import { RateLimitService } from '../src/common/rate-limit/rate-limit.service';
import { EmailService } from '../src/email/email.service';
import { User } from '../src/user/entities/user.entity';
import { UserService } from '../src/user/user.service';
import { createTestApp, resetDatabase, truncate } from './support/database';

interface ParsedLog {
  [key: string]: unknown;
}

const ADMIN_PASSWORD = 'AdminPassword123!';
const NEW_ADMIN_PASSWORD = 'NewAdminPassword456!';
const USER_PASSWORD = 'UserPassword123!';
const CREATED_PASSWORD = 'CreatedPassword123!';

function extractCookie(headers: Record<string, unknown>): string {
  const raw = headers['set-cookie'];
  const values = Array.isArray(raw) ? raw : raw ? [raw] : [];
  return values.map((value) => String(value).split(';')[0]).join('; ');
}

function parseNdjsonStrict(chunks: string[], streamName: string): ParsedLog[] {
  const raw = chunks.join('');
  if (raw.trim().length === 0) {
    return [];
  }
  const lines = raw.split('\n').filter((line) => line.trim().length > 0);
  return lines.map((line, index) => {
    try {
      const parsed: unknown = JSON.parse(line);
      if (
        typeof parsed !== 'object' ||
        parsed === null ||
        Array.isArray(parsed)
      ) {
        throw new Error('Line did not parse to a JSON object');
      }
      return parsed as ParsedLog;
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new Error(
        `Non-JSON line in ${streamName} at index ${index}: ${detail} | line=${line}`,
      );
    }
  });
}

describe('log-integrity (e2e)', () => {
  const previousDbLogging = process.env.DB_LOGGING;
  let app: NestFastifyApplication;
  let dataSource: DataSource;
  let users: Repository<User>;
  let configService: ConfigService;
  let rateLimitService: RateLimitService;
  let emailService: EmailService;

  beforeAll(async () => {
    process.env.DB_LOGGING = 'error,warn';
    dataSource = await resetDatabase();
    users = dataSource.getRepository(User);
    app = await createTestApp();
    configService = app.get(ConfigService);
    rateLimitService = app.get(RateLimitService);
    emailService = app.get(EmailService);
  });

  afterAll(async () => {
    if (app) await app.close();
    if (dataSource?.isInitialized) await dataSource.destroy();
    if (previousDbLogging === undefined) {
      delete process.env.DB_LOGGING;
    } else {
      process.env.DB_LOGGING = previousDbLogging;
    }
  });

  beforeEach(async () => {
    await truncate();
    await rateLimitService.reset();
    jest.restoreAllMocks();
    jest
      .spyOn(emailService, 'sendEmail')
      .mockResolvedValue({ statusCode: HttpStatus.CREATED, messageId: 'm1' });
  });

  it('emits valid single-line NDJSON with context, single guard rejection logs, and all seven audit events', async () => {
    const admin = await users.save(
      users.create({
        username: 'audit_admin_login',
        name: 'Audit Admin Person',
        password: await hash(ADMIN_PASSWORD, 10),
        email: 'audit-admin@example.com',
        role: 'admin',
        isActive: true,
      }),
    );

    const member = await users.save(
      users.create({
        username: 'audit_member_login',
        name: 'Audit Member Person',
        password: await hash(USER_PASSWORD, 10),
        email: 'audit-member@example.com',
        role: 'user',
        isActive: true,
      }),
    );

    const stdoutChunks: string[] = [];
    const stderrChunks: string[] = [];
    const stdoutSpy = jest
      .spyOn(process.stdout, 'write')
      .mockImplementation((chunk: string | Uint8Array) => {
        stdoutChunks.push(String(chunk));
        return true;
      });
    const stderrSpy = jest
      .spyOn(process.stderr, 'write')
      .mockImplementation((chunk: string | Uint8Array) => {
        stderrChunks.push(String(chunk));
        return true;
      });

    try {
      // 1. 200 OK with trustProxy: false, correlation_id, origin, query-stripped path
      const healthRes = await app.inject({
        method: 'GET',
        url: '/health?token=health-query-secret',
        remoteAddress: '10.9.0.1',
        headers: {
          'x-request-id': 'req-health-1',
          'x-correlation-id': 'corr-health-1',
          origin: 'https://app.example.com',
          'x-forwarded-for': '203.0.113.42',
        },
      });
      expect(healthRes.statusCode).toBe(200);
      expect(healthRes.headers['x-request-id']).toBe('req-health-1');
      expect(healthRes.headers['x-correlation-id']).toBe('corr-health-1');

      // 2. 401 guard rejection (no token)
      const unauthRes = await app.inject({
        method: 'POST',
        url: '/auth/whoIAm?token=unauth-query-secret',
        remoteAddress: '10.9.0.2',
        headers: { 'x-request-id': 'req-401-1' },
      });
      expect(unauthRes.statusCode).toBe(401);

      // 3. JwtExceptionsFilter 403 with query secret
      const jwtFailRes = await app.inject({
        method: 'POST',
        url: '/auth/whoIAm?token=jwt-query-secret',
        remoteAddress: '10.9.0.3',
        headers: {
          'x-request-id': 'req-jwt-403',
          cookie: 'accessToken=not-a-valid-jwt-token',
        },
      });
      expect(jwtFailRes.statusCode).toBe(403);

      // 4. ZodExceptionsFilter 422 with query secret
      const zodFailRes = await app.inject({
        method: 'POST',
        url: '/auth/login?token=zod-query-secret',
        remoteAddress: '10.9.0.4',
        headers: { 'x-request-id': 'req-zod-422' },
        payload: { username: 'ab', password: '' },
      });
      expect(zodFailRes.statusCode).toBe(422);

      // 5. Audit: auth.login failure (wrong password)
      const badLoginRes = await app.inject({
        method: 'POST',
        url: '/auth/login',
        remoteAddress: '10.9.0.5',
        headers: { 'x-request-id': 'req-login-fail' },
        payload: { username: admin.username, password: 'WrongPassword999!' },
      });
      expect(badLoginRes.statusCode).toBe(401);

      // 6. Audit: auth.login success (admin & member)
      const adminLoginRes = await app.inject({
        method: 'POST',
        url: '/auth/login',
        remoteAddress: '10.9.0.6',
        headers: { 'x-request-id': 'req-login-admin' },
        payload: { username: admin.username, password: ADMIN_PASSWORD },
      });
      expect(adminLoginRes.statusCode).toBe(200);
      const adminCookie = extractCookie(adminLoginRes.headers);

      const memberLoginRes = await app.inject({
        method: 'POST',
        url: '/auth/login',
        remoteAddress: '10.9.0.7',
        headers: { 'x-request-id': 'req-login-member' },
        payload: { username: member.username, password: USER_PASSWORD },
      });
      expect(memberLoginRes.statusCode).toBe(200);
      const memberCookie = extractCookie(memberLoginRes.headers);

      // 7. 403 RolesGuard rejection (member attempts admin POST /user)
      const forbiddenRes = await app.inject({
        method: 'POST',
        url: '/user?token=roles-query-secret',
        remoteAddress: '10.9.0.8',
        headers: {
          'x-request-id': 'req-roles-403',
          cookie: memberCookie,
        },
        payload: {
          username: 'blocked_user',
          name: 'Blocked User',
          email: 'blocked@example.com',
          password: CREATED_PASSWORD,
        },
      });
      expect(forbiddenRes.statusCode).toBe(403);

      // 8. Concurrent AuthGuard actor isolation without PII
      const [c1, c2, c3, c4] = await Promise.all([
        app.inject({
          method: 'POST',
          url: '/auth/whoIAm',
          remoteAddress: '10.9.0.9',
          headers: { 'x-request-id': 'req-conc-a1', cookie: adminCookie },
        }),
        app.inject({
          method: 'POST',
          url: '/auth/whoIAm',
          remoteAddress: '10.9.0.9',
          headers: { 'x-request-id': 'req-conc-m1', cookie: memberCookie },
        }),
        app.inject({
          method: 'POST',
          url: '/auth/whoIAm',
          remoteAddress: '10.9.0.9',
          headers: { 'x-request-id': 'req-conc-a2', cookie: adminCookie },
        }),
        app.inject({
          method: 'POST',
          url: '/auth/whoIAm',
          remoteAddress: '10.9.0.9',
          headers: { 'x-request-id': 'req-conc-m2', cookie: memberCookie },
        }),
      ]);
      expect(c1.json().message).toEqual({ id: admin.id, role: 'admin' });
      expect(c2.json().message).toEqual({ id: member.id, role: 'user' });
      expect(c3.json().message).toEqual({ id: admin.id, role: 'admin' });
      expect(c4.json().message).toEqual({ id: member.id, role: 'user' });

      // 9. Audit: auth.forgot_password_requested
      const forgotRes = await app.inject({
        method: 'POST',
        url: '/auth/forgotPassword',
        remoteAddress: '10.9.0.10',
        headers: { 'x-request-id': 'req-forgot-1' },
        payload: { property: 'email', value: 'missing-audit@example.com' },
      });
      expect(forgotRes.statusCode).toBe(202);

      // 10. Audit: auth.password_changed
      const changePassRes = await app.inject({
        method: 'POST',
        url: '/auth/changePassword',
        remoteAddress: '10.9.0.11',
        headers: { 'x-request-id': 'req-chg-pass', cookie: adminCookie },
        payload: { password: ADMIN_PASSWORD, newPassword: NEW_ADMIN_PASSWORD },
      });
      expect(changePassRes.statusCode).toBe(200);

      // 11. Audit: user.created
      const createUserRes = await app.inject({
        method: 'POST',
        url: '/user',
        remoteAddress: '10.9.0.12',
        headers: { 'x-request-id': 'req-user-create', cookie: adminCookie },
        payload: {
          username: 'created_audit_user',
          name: 'Created Audit Person',
          email: 'created-audit@example.com',
          password: CREATED_PASSWORD,
          role: 'user',
        },
      });
      expect(createUserRes.statusCode).toBe(201);
      const createdId = createUserRes.json<{ id: string }>().id;

      // 12. TypeOrmExceptionsFilter 409 duplicate email with query secret
      const dupEmailRes = await app.inject({
        method: 'PATCH',
        url: `/user/${createdId}?token=db-query-secret`,
        remoteAddress: '10.9.0.13',
        headers: { 'x-request-id': 'req-typeorm-409', cookie: adminCookie },
        payload: { property: 'email', value: member.email },
      });
      expect(dupEmailRes.statusCode).toBe(409);

      // 13. Audit: user.role_changed (with previous_role)
      const roleRes = await app.inject({
        method: 'PATCH',
        url: `/user/${createdId}`,
        remoteAddress: '10.9.0.14',
        headers: { 'x-request-id': 'req-user-role', cookie: adminCookie },
        payload: { property: 'role', value: 'admin' },
      });
      expect(roleRes.statusCode).toBe(200);

      // 14. Audit: user.deleted
      const deleteRes = await app.inject({
        method: 'DELETE',
        url: `/user/${createdId}`,
        remoteAddress: '10.9.0.15',
        headers: { 'x-request-id': 'req-user-delete', cookie: adminCookie },
      });
      expect(deleteRes.statusCode).toBe(200);

      // 15. 429 rate-limit rejection (single access log)
      const max = configService.getOrThrow<number>('RATE_LIMIT_GLOBAL_MAX');
      for (let i = 0; i < max; i += 1) {
        const ok = await app.inject({
          method: 'GET',
          url: '/',
          remoteAddress: '10.9.0.99',
        });
        expect(ok.statusCode).toBe(200);
      }
      const rateLimitedRes = await app.inject({
        method: 'GET',
        url: '/?token=ratelimit-query-secret',
        remoteAddress: '10.9.0.99',
        headers: { 'x-request-id': 'req-429-1' },
      });
      expect(rateLimitedRes.statusCode).toBe(429);
    } finally {
      stdoutSpy.mockRestore();
      stderrSpy.mockRestore();
    }

    const stdoutLogs = parseNdjsonStrict(stdoutChunks, 'stdout');
    const stderrLogs = parseNdjsonStrict(stderrChunks, 'stderr');
    const allLogs = [...stdoutLogs, ...stderrLogs];

    // Check zero password/token/username/name/query-secret leakage across the entire stream
    const rawCombined = stdoutChunks.join('') + stderrChunks.join('');
    for (const secret of [
      ADMIN_PASSWORD,
      NEW_ADMIN_PASSWORD,
      USER_PASSWORD,
      CREATED_PASSWORD,
      'WrongPassword999!',
      'audit_admin_login',
      'Audit Admin Person',
      'audit_member_login',
      'Audit Member Person',
      'created_audit_user',
      'Created Audit Person',
      'health-query-secret',
      'unauth-query-secret',
      'jwt-query-secret',
      'zod-query-secret',
      'roles-query-secret',
      'db-query-secret',
      'ratelimit-query-secret',
      'not-a-valid-jwt-token',
    ]) {
      expect(rawCombined).not.toContain(secret);
    }

    // Check zero email leakage across ALL emitted logs (including db.query_error)
    const allLogsJson = JSON.stringify(allLogs);
    for (const email of [
      'audit-admin@example.com',
      'audit-member@example.com',
      'created-audit@example.com',
      'missing-audit@example.com',
    ]) {
      expect(allLogsJson).not.toContain(email);
    }

    // Verify db.query_error omits raw bind parameters, detail, and driverError anywhere in the entry
    const hasKeyRecursive = (value: unknown, targetKey: string): boolean => {
      if (value === null || typeof value !== 'object') {
        return false;
      }
      if (Array.isArray(value)) {
        return value.some((item) => hasKeyRecursive(item, targetKey));
      }
      return Object.entries(value as Record<string, unknown>).some(
        ([key, nested]) =>
          key === targetKey || hasKeyRecursive(nested, targetKey),
      );
    };

    const dbQueryErrorLogs = stderrLogs.filter(
      (entry) => entry.event === 'db.query_error',
    );
    expect(dbQueryErrorLogs.length).toBeGreaterThanOrEqual(1);
    for (const entry of dbQueryErrorLogs) {
      expect(hasKeyRecursive(entry, 'parameters')).toBe(false);
      expect(hasKeyRecursive(entry, 'detail')).toBe(false);
      expect(hasKeyRecursive(entry, 'driverError')).toBe(false);
      const serialized = JSON.stringify(entry);
      expect(serialized).not.toContain('"parameters"');
      expect(serialized).not.toContain('"detail"');
      expect(serialized).not.toContain('"driverError"');
    }

    const dbQueryErrorLog = dbQueryErrorLogs[0];
    expect(dbQueryErrorLog).toMatchObject({
      category: 'operational',
      context: 'TypeORM',
      event: 'db.query_error',
      parameter_count: 3,
      request_id: 'req-typeorm-409',
      error: {
        name: 'error',
        code: '23505',
      },
    });

    const accessLogs = allLogs.filter(
      (entry) => entry.context === 'HTTP' && entry.event === 'http.request',
    );
    const byReqId = (reqId: string) =>
      accessLogs.filter((entry) => entry.request_id === reqId);

    // 200 OK with trustProxy: false ignores x-forwarded-for
    const healthLogs = byReqId('req-health-1');
    expect(healthLogs).toHaveLength(1);
    expect(healthLogs[0]).toMatchObject({
      level: 'info',
      service: 'nest-base-api',
      environment: 'test',
      category: 'operational',
      event: 'http.request',
      outcome: 'success',
      request_id: 'req-health-1',
      correlation_id: 'corr-health-1',
      origin: 'https://app.example.com',
      ip: '10.9.0.1',
      path: '/health',
      status_code: 200,
      statusCode: 200,
      requestId: 'req-health-1',
      actor: { type: 'anonymous' },
    });
    expect(Number(healthLogs[0].duration_ms)).toBeGreaterThanOrEqual(0);
    expect(Number(healthLogs[0].durationMs)).toBeGreaterThanOrEqual(0);

    // Single access log for 401, 403, 429
    for (const [reqId, status, expectedPath] of [
      ['req-401-1', 401, '/auth/whoIAm'],
      ['req-roles-403', 403, '/user'],
      ['req-429-1', 429, '/'],
    ] as const) {
      const entries = byReqId(reqId);
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({
        level: 'warn',
        category: 'operational',
        event: 'http.request',
        outcome: 'failure',
        status_code: status,
        path: expectedPath,
      });
      expect(Number(entries[0].duration_ms)).toBeGreaterThanOrEqual(0);
    }
    expect(byReqId('req-401-1')[0].actor).toEqual({ type: 'anonymous' });
    expect(byReqId('req-429-1')[0].actor).toEqual({ type: 'anonymous' });

    // Concurrent AuthGuard actor isolation (no PII keys)
    for (const [reqId, expectedActor] of [
      [
        'req-conc-a1',
        {
          type: 'user',
          id: admin.id,
          role: 'admin',
          auth_method: 'jwt_cookie',
        },
      ],
      [
        'req-conc-m1',
        {
          type: 'user',
          id: member.id,
          role: 'user',
          auth_method: 'jwt_cookie',
        },
      ],
      [
        'req-conc-a2',
        {
          type: 'user',
          id: admin.id,
          role: 'admin',
          auth_method: 'jwt_cookie',
        },
      ],
      [
        'req-conc-m2',
        {
          type: 'user',
          id: member.id,
          role: 'user',
          auth_method: 'jwt_cookie',
        },
      ],
    ] as const) {
      const entries = byReqId(reqId);
      expect(entries).toHaveLength(1);
      expect(entries[0].actor).toEqual(expectedActor);
    }

    // Filter structured JSON logs with query-stripped paths
    expect(
      stderrLogs.find((entry) => entry.event === 'auth.jwt_error'),
    ).toMatchObject({
      level: 'warn',
      category: 'operational',
      event: 'auth.jwt_error',
      outcome: 'failure',
      status_code: 403,
      path: '/auth/whoIAm',
    });
    expect(
      stderrLogs.find((entry) => entry.event === 'http.validation_error'),
    ).toMatchObject({
      level: 'warn',
      category: 'operational',
      event: 'http.validation_error',
      outcome: 'failure',
      status_code: 422,
      path: '/auth/login',
    });
    expect(
      stderrLogs.find((entry) => entry.event === 'db.exception'),
    ).toMatchObject({
      level: 'warn',
      category: 'operational',
      event: 'db.exception',
      outcome: 'failure',
      path: expect.stringMatching(/^\/user\/[0-9a-f-]+$/),
    });

    // All 7 audit events
    const auditLogs = allLogs.filter((entry) => entry.category === 'audit');
    expect(
      auditLogs.find(
        (entry) =>
          entry.event === 'auth.login' &&
          entry.outcome === 'success' &&
          entry.target_user_id === admin.id,
      ),
    ).toMatchObject({
      level: 'info',
      category: 'audit',
      event: 'auth.login',
      outcome: 'success',
      target_user_id: admin.id,
      auth_method: 'password',
    });
    expect(
      auditLogs.find(
        (entry) => entry.event === 'auth.login' && entry.outcome === 'failure',
      ),
    ).toMatchObject({
      level: 'warn',
      category: 'audit',
      event: 'auth.login',
      outcome: 'failure',
      reason: 'invalid_credentials',
    });
    expect(
      auditLogs.find(
        (entry) => entry.event === 'auth.forgot_password_requested',
      ),
    ).toMatchObject({
      level: 'info',
      category: 'audit',
      event: 'auth.forgot_password_requested',
      outcome: 'success',
    });
    expect(
      auditLogs.find((entry) => entry.event === 'auth.password_changed'),
    ).toMatchObject({
      level: 'info',
      category: 'audit',
      event: 'auth.password_changed',
      outcome: 'success',
      target_user_id: admin.id,
      auth_method: 'password',
      actor: {
        type: 'user',
        id: admin.id,
        role: 'admin',
        auth_method: 'jwt_cookie',
      },
    });
    expect(
      auditLogs.find((entry) => entry.event === 'user.created'),
    ).toMatchObject({
      level: 'info',
      category: 'audit',
      event: 'user.created',
      outcome: 'success',
      assigned_role: 'user',
      actor: {
        type: 'user',
        id: admin.id,
        role: 'admin',
        auth_method: 'jwt_cookie',
      },
    });
    expect(
      auditLogs.find((entry) => entry.event === 'user.role_changed'),
    ).toMatchObject({
      level: 'info',
      category: 'audit',
      event: 'user.role_changed',
      outcome: 'success',
      previous_role: 'user',
      new_role: 'admin',
      actor: {
        type: 'user',
        id: admin.id,
        role: 'admin',
        auth_method: 'jwt_cookie',
      },
    });
    expect(
      auditLogs.find((entry) => entry.event === 'user.deleted'),
    ).toMatchObject({
      level: 'info',
      category: 'audit',
      event: 'user.deleted',
      outcome: 'success',
      actor: {
        type: 'user',
        id: admin.id,
        role: 'admin',
        auth_method: 'jwt_cookie',
      },
    });
  });

  it('honors x-forwarded-for when TRUST_PROXY=true and emits NDJSON DB queries when DB_LOGGING=query', async () => {
    const previousTrustProxy = process.env.TRUST_PROXY;
    const previousDbLogging = process.env.DB_LOGGING;
    const previousLogLevel = process.env.LOG_LEVEL;
    process.env.TRUST_PROXY = 'true';
    process.env.DB_LOGGING = 'query';
    process.env.LOG_LEVEL = 'debug';

    let proxyApp: NestFastifyApplication | undefined;
    const stdoutChunks: string[] = [];
    const stderrChunks: string[] = [];
    const stdoutSpy = jest
      .spyOn(process.stdout, 'write')
      .mockImplementation((chunk: string | Uint8Array) => {
        stdoutChunks.push(String(chunk));
        return true;
      });
    const stderrSpy = jest
      .spyOn(process.stderr, 'write')
      .mockImplementation((chunk: string | Uint8Array) => {
        stderrChunks.push(String(chunk));
        return true;
      });

    try {
      jest.resetModules();
      const freshSupport = await import('./support/database');
      proxyApp = await freshSupport.createTestApp();
      const response = await proxyApp.inject({
        method: 'GET',
        url: '/health/ready',
        remoteAddress: '10.9.0.50',
        headers: {
          'x-request-id': 'req-trust-proxy-1',
          'x-forwarded-for': '203.0.113.42',
        },
      });
      expect(response.statusCode).toBe(200);
    } finally {
      stdoutSpy.mockRestore();
      stderrSpy.mockRestore();
      if (proxyApp) await proxyApp.close();
      process.env.TRUST_PROXY = previousTrustProxy;
      process.env.DB_LOGGING = previousDbLogging;
      process.env.LOG_LEVEL = previousLogLevel;
    }

    const stdoutLogs = parseNdjsonStrict(stdoutChunks, 'stdout');
    parseNdjsonStrict(stderrChunks, 'stderr');

    const accessLog = stdoutLogs.find(
      (entry) =>
        entry.context === 'HTTP' && entry.request_id === 'req-trust-proxy-1',
    );
    expect(accessLog).toBeDefined();
    expect(accessLog?.ip).toBe('203.0.113.42');

    const dbQueryLog = stdoutLogs.find(
      (entry) =>
        entry.context === 'TypeORM' &&
        entry.event === 'db.query' &&
        entry.request_id === 'req-trust-proxy-1',
    );
    expect(dbQueryLog).toBeDefined();
    expect(dbQueryLog).toMatchObject({
      category: 'operational',
      context: 'TypeORM',
      event: 'db.query',
      request_id: 'req-trust-proxy-1',
      parameter_count: 0,
    });
    expect(dbQueryLog).not.toHaveProperty('parameters');
  });

  it('returns HTTP 500 without hanging or leaking SQL on unmapped TypeORM errors (42P01)', async () => {
    const userService = app.get(UserService);
    const unmappedError = new QueryFailedError(
      'SELECT "id", "password" FROM "user" WHERE "username" = $1',
      ['secret-param'],
      Object.assign(new Error('relation "user" does not exist'), {
        code: '42P01',
      }),
    );
    jest
      .spyOn(userService, 'findByColumn')
      .mockRejectedValueOnce(unmappedError);

    const stderrChunks: string[] = [];
    const stderrSpy = jest
      .spyOn(process.stderr, 'write')
      .mockImplementation((chunk: string | Uint8Array) => {
        stderrChunks.push(String(chunk));
        return true;
      });

    let response;
    try {
      response = await app.inject({
        method: 'POST',
        url: '/auth/login?token=unmapped-db-secret',
        remoteAddress: '10.9.0.60',
        headers: { 'x-request-id': 'req-typeorm-500' },
        payload: { username: 'any_valid_user', password: 'AnyPassword123!' },
      });
    } finally {
      stderrSpy.mockRestore();
    }

    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({
      statusCode: 500,
      error: 'Internal Server Error',
      message: 'Internal server error',
    });
    expect(response.body).not.toContain('SELECT');
    expect(response.body).not.toContain('relation "user"');
    expect(response.body).not.toContain('42P01');
    expect(response.body).not.toContain('secret-param');

    const stderrLogs = parseNdjsonStrict(stderrChunks, 'stderr');
    expect(
      stderrLogs.find((entry) => entry.event === 'db.exception'),
    ).toMatchObject({
      level: 'warn',
      category: 'operational',
      event: 'db.exception',
      outcome: 'failure',
      context: 'TypeOrmExceptionsFilter',
      method: 'POST',
      path: '/auth/login',
      status_code: 500,
      code: '42P01',
    });
    expect(
      stderrLogs.find(
        (entry) =>
          entry.event === 'http.request' &&
          entry.request_id === 'req-typeorm-500',
      ),
    ).toMatchObject({
      status_code: 500,
      outcome: 'failure',
      path: '/auth/login',
    });
    expect(stderrChunks.join('')).not.toContain('unmapped-db-secret');
  });
});
