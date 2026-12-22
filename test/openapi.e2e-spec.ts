import { ConfigService } from '@nestjs/config';
import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { OpenAPIObject } from '@nestjs/swagger';
import {
  HeaderObject,
  OperationObject,
  ParameterObject,
  ResponseObject,
} from '@nestjs/swagger/dist/interfaces/open-api-spec.interface';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DataSource } from 'typeorm';
import { createTestApp, resetDatabase } from './support/database';

const HTTP_METHODS = [
  'get',
  'put',
  'post',
  'delete',
  'options',
  'head',
  'patch',
  'trace',
] as const;

const CORRELATION_ID_PATTERN = '^[A-Za-z0-9_-]{1,128}$';

function getOperation(
  document: OpenAPIObject,
  path: string,
  method: (typeof HTTP_METHODS)[number],
): OperationObject {
  const pathItem = document.paths?.[path];
  expect(pathItem).toBeDefined();
  const operation = pathItem?.[method];
  expect(operation).toBeDefined();
  return operation as OperationObject;
}

describe('openapi contract (e2e)', () => {
  let app: NestFastifyApplication;
  let dataSource: DataSource;
  let configService: ConfigService;
  let document: OpenAPIObject;

  beforeAll(async () => {
    dataSource = await resetDatabase();
    app = await createTestApp();
    configService = app.get(ConfigService);

    const response = await app.inject({
      method: 'GET',
      url: '/api-json',
    });

    expect(response.statusCode).toBe(200);
    document = response.json<OpenAPIObject>();
  });

  afterAll(async () => {
    if (app) await app.close();
    if (dataSource?.isInitialized) await dataSource.destroy();
  });

  it('defines accessToken and refreshToken cookie security schemes', () => {
    const schemes = document.components?.securitySchemes;
    expect(schemes).toBeDefined();
    expect(schemes?.accessToken).toMatchObject({
      type: 'apiKey',
      in: 'cookie',
      name: 'accessToken',
    });
    expect(schemes?.refreshToken).toMatchObject({
      type: 'apiKey',
      in: 'cookie',
      name: 'refreshToken',
    });
  });

  it('sets info.title to SERVICE_NAME and info.version to package.json version', () => {
    const pkg = JSON.parse(
      readFileSync(resolve(__dirname, '../package.json'), 'utf8'),
    ) as { version: string };

    expect(document.info.title).toBe(
      configService.getOrThrow<string>('SERVICE_NAME'),
    );
    expect(document.info.version).toBe(pkg.version);
  });

  it('documents x-request-id and x-correlation-id request and response headers globally', () => {
    const operations: OperationObject[] = [];
    for (const pathItem of Object.values(document.paths ?? {})) {
      if (!pathItem) continue;
      for (const method of HTTP_METHODS) {
        const operation = pathItem[method];
        if (operation) operations.push(operation);
      }
    }

    expect(operations.length).toBe(14);
    for (const operation of operations) {
      const params = (operation.parameters ?? []) as ParameterObject[];
      for (const headerName of ['x-request-id', 'x-correlation-id']) {
        const param = params.find(
          (item) => item.in === 'header' && item.name === headerName,
        );
        expect(param).toBeDefined();
        expect(param?.required).toBe(false);
        expect(param?.schema).toMatchObject({
          type: 'string',
          pattern: CORRELATION_ID_PATTERN,
        });
      }

      const responses = operation.responses ?? {};
      expect(Object.keys(responses).length).toBeGreaterThan(0);
      for (const response of Object.values(responses)) {
        if (!response || '$ref' in response) continue;
        const headers = response.headers as
          Record<string, HeaderObject> | undefined;
        for (const headerName of ['x-request-id', 'x-correlation-id']) {
          expect(headers?.[headerName]).toMatchObject({
            schema: {
              type: 'string',
              pattern: CORRELATION_ID_PATTERN,
            },
          });
        }
      }
    }

    expect(getOperation(document, '/health', 'get')).toBeDefined();
  });

  it('documents GET / with app tag, summary, and 429 Retry-After', () => {
    const op = getOperation(document, '/', 'get');

    expect(op.tags).toEqual(['app']);
    expect(op.summary?.trim().length).toBeGreaterThan(0);
    expect(op.security).toBeUndefined();

    const okResponse = op.responses?.['200'] as ResponseObject | undefined;
    expect(okResponse).toBeDefined();
    expect(okResponse?.content?.['application/json']?.schema).toMatchObject({
      type: 'string',
      example: 'Hello World!',
    });

    const tooMany = op.responses?.['429'] as ResponseObject | undefined;
    expect(tooMany).toBeDefined();
    expect(tooMany?.content?.['application/json']?.schema).toEqual({
      $ref: '#/components/schemas/ErrorCommonDto',
    });
    expect(tooMany?.headers?.['Retry-After']).toMatchObject({
      schema: { type: 'integer', minimum: 1 },
    });
  });

  it('documents health probes with health tag, summaries, 503 schema, and no 429', () => {
    const liveness = getOperation(document, '/health', 'get');
    expect(liveness.tags).toEqual(['health']);
    expect(liveness.summary?.trim().length).toBeGreaterThan(0);
    expect(liveness.security).toBeUndefined();
    expect(liveness.responses?.['429']).toBeUndefined();
    expect(
      (liveness.responses?.['200'] as ResponseObject)?.content?.[
        'application/json'
      ]?.schema,
    ).toEqual({ $ref: '#/components/schemas/HealthLivenessDto' });

    const readiness = getOperation(document, '/health/ready', 'get');
    expect(readiness.tags).toEqual(['health']);
    expect(readiness.summary?.trim().length).toBeGreaterThan(0);
    expect(readiness.security).toBeUndefined();
    expect(readiness.responses?.['429']).toBeUndefined();
    expect(
      (readiness.responses?.['200'] as ResponseObject)?.content?.[
        'application/json'
      ]?.schema,
    ).toEqual({ $ref: '#/components/schemas/HealthReadinessDto' });
    expect(
      (readiness.responses?.['503'] as ResponseObject)?.content?.[
        'application/json'
      ]?.schema,
    ).toEqual({ $ref: '#/components/schemas/HealthReadinessErrorDto' });

    expect(document.components?.schemas?.HealthLivenessDto).toMatchObject({
      properties: {
        status: { enum: ['ok'] },
        uptimeSeconds: { type: 'number' },
        timestamp: { type: 'string', format: 'date-time' },
      },
    });
    expect(document.components?.schemas?.HealthReadinessErrorDto).toMatchObject(
      {
        properties: {
          status: { enum: ['error'] },
          checks: {
            allOf: [
              { $ref: '#/components/schemas/HealthDatabaseCheckDownDto' },
            ],
          },
        },
      },
    );
  });

  it('documents all /auth routes with accurate security, status codes, headers, and schemas', () => {
    const errorRef = { $ref: '#/components/schemas/ErrorCommonDto' };
    const authPaths = [
      '/auth/login',
      '/auth/logout',
      '/auth/refreshToken',
      '/auth/whoIAm',
      '/auth/forgotPassword',
      '/auth/deleteOTP',
      '/auth/changePassword',
    ] as const;

    for (const path of authPaths) {
      const op = getOperation(document, path, 'post');
      expect(op.tags).toEqual(['auth']);
      expect(op.summary?.trim().length).toBeGreaterThan(0);

      const res429 = op.responses?.['429'] as ResponseObject | undefined;
      expect(res429?.content?.['application/json']?.schema).toEqual(errorRef);
      expect(res429?.headers?.['Retry-After']).toMatchObject({
        schema: { type: 'integer', minimum: 1 },
      });

      const res500 = op.responses?.['500'] as ResponseObject | undefined;
      expect(res500?.content?.['application/json']?.schema).toEqual(errorRef);

      for (const response of Object.values(op.responses ?? {})) {
        if (!response || '$ref' in response) continue;
        expect(response.description).not.toMatch(/No token provide(?!d)/);
      }
    }

    const login = getOperation(document, '/auth/login', 'post');
    expect(login.security).toBeUndefined();
    expect(login.responses?.['201']).toBeUndefined();
    expect(
      (login.responses?.['200'] as ResponseObject)?.content?.[
        'application/json'
      ]?.schema,
    ).toEqual({ $ref: '#/components/schemas/ResponseLoginAuthDto' });
    expect(
      (login.responses?.['200'] as ResponseObject)?.headers?.['Set-Cookie'],
    ).toBeDefined();
    expect(
      (login.responses?.['401'] as ResponseObject)?.content?.[
        'application/json'
      ]?.schema,
    ).toEqual(errorRef);
    const login422 = login.responses?.['422'] as ResponseObject | undefined;
    expect(login422?.content?.['application/json']?.schema).toEqual(errorRef);
    expect(login422?.description).toMatch(/Zod/i);
    expect(login422?.description).not.toMatch(/User not found/i);

    const logout = getOperation(document, '/auth/logout', 'post');
    expect(logout.security).toEqual([{ accessToken: [] }]);
    expect(logout.responses?.['201']).toBeUndefined();
    expect(
      (logout.responses?.['200'] as ResponseObject)?.content,
    ).toBeUndefined();
    expect(
      (logout.responses?.['200'] as ResponseObject)?.headers?.['Set-Cookie'],
    ).toBeDefined();
    expect(
      (logout.responses?.['401'] as ResponseObject)?.description,
    ).toContain('No token provided');
    expect(
      (logout.responses?.['403'] as ResponseObject)?.content?.[
        'application/json'
      ]?.schema,
    ).toEqual(errorRef);

    const refreshToken = getOperation(document, '/auth/refreshToken', 'post');
    expect(refreshToken.security).toEqual([{ refreshToken: [] }]);
    expect(refreshToken.responses?.['201']).toBeUndefined();
    expect(
      (refreshToken.responses?.['200'] as ResponseObject)?.content,
    ).toBeUndefined();
    expect(
      (refreshToken.responses?.['200'] as ResponseObject)?.headers?.[
        'Set-Cookie'
      ],
    ).toBeDefined();
    expect(
      (refreshToken.responses?.['401'] as ResponseObject)?.description,
    ).toContain('No token provided');
    expect(
      (refreshToken.responses?.['403'] as ResponseObject)?.content?.[
        'application/json'
      ]?.schema,
    ).toEqual(errorRef);

    const whoIAm = getOperation(document, '/auth/whoIAm', 'post');
    expect(whoIAm.security).toEqual([{ accessToken: [] }]);
    expect(whoIAm.responses?.['201']).toBeUndefined();
    expect(
      (whoIAm.responses?.['200'] as ResponseObject)?.content?.[
        'application/json'
      ]?.schema,
    ).toEqual({ $ref: '#/components/schemas/ResponseWhoIAmDto' });
    expect(
      (whoIAm.responses?.['401'] as ResponseObject)?.description,
    ).toContain('No token provided');

    const forgotPassword = getOperation(
      document,
      '/auth/forgotPassword',
      'post',
    );
    expect(forgotPassword.security).toBeUndefined();
    expect(forgotPassword.responses?.['201']).toBeUndefined();
    expect(
      (forgotPassword.responses?.['202'] as ResponseObject)?.content?.[
        'application/json'
      ]?.schema,
    ).toEqual({ $ref: '#/components/schemas/ResponseForgotPasswordDto' });
    const forgot422 = forgotPassword.responses?.['422'] as
      ResponseObject | undefined;
    expect(forgot422?.content?.['application/json']?.schema).toEqual(errorRef);
    expect(forgot422?.description).toMatch(/Zod/i);
    expect(forgot422?.description).not.toMatch(/User not found/i);

    const deleteOTP = getOperation(document, '/auth/deleteOTP', 'post');
    expect(deleteOTP.security).toEqual([{ accessToken: [] }]);
    expect(deleteOTP.responses?.['201']).toBeUndefined();
    expect(
      (deleteOTP.responses?.['200'] as ResponseObject)?.content?.[
        'application/json'
      ]?.schema,
    ).toEqual({ $ref: '#/components/schemas/ResponseStatusDto' });
    expect(
      (deleteOTP.responses?.['401'] as ResponseObject)?.description,
    ).toContain('No token provided');
    expect(
      (deleteOTP.responses?.['403'] as ResponseObject)?.content?.[
        'application/json'
      ]?.schema,
    ).toEqual(errorRef);

    const changePassword = getOperation(
      document,
      '/auth/changePassword',
      'post',
    );
    expect(changePassword.security).toEqual([{ accessToken: [] }]);
    expect(changePassword.responses?.['201']).toBeUndefined();
    expect(
      (changePassword.responses?.['200'] as ResponseObject)?.content?.[
        'application/json'
      ]?.schema,
    ).toEqual({ $ref: '#/components/schemas/ResponseStatusDto' });
    for (const status of ['401', '403', '404', '422'] as const) {
      expect(
        (changePassword.responses?.[status] as ResponseObject)?.content?.[
          'application/json'
        ]?.schema,
      ).toEqual(errorRef);
    }
    const changePassword422 = changePassword.responses?.['422'] as
      ResponseObject | undefined;
    expect(changePassword422?.description).toMatch(/Zod/i);
    expect(changePassword422?.description).not.toMatch(/User not found/i);
    expect(
      (changePassword.responses?.['401'] as ResponseObject)?.description,
    ).toContain('No token provided');
  });

  it('documents all /user routes with 403, accurate 404/409/422, soft-delete, and 429 Retry-After', () => {
    const errorRef = { $ref: '#/components/schemas/ErrorCommonDto' };
    const userRoutes: Array<{
      path: string;
      method: 'post' | 'get' | 'patch' | 'delete';
      has404: boolean;
      has409: boolean;
    }> = [
      { path: '/user', method: 'post', has404: false, has409: true },
      { path: '/user/{id}', method: 'get', has404: true, has409: false },
      { path: '/user/{id}', method: 'patch', has404: true, has409: true },
      { path: '/user/{id}', method: 'delete', has404: true, has409: true },
    ];

    for (const route of userRoutes) {
      const op = getOperation(document, route.path, route.method);
      expect(op.tags).toEqual(['user']);
      expect(op.security).toEqual([{ accessToken: [] }]);
      expect(op.summary?.trim().length).toBeGreaterThan(0);

      for (const status of ['401', '403', '422', '429', '500'] as const) {
        expect(
          (op.responses?.[status] as ResponseObject)?.content?.[
            'application/json'
          ]?.schema,
        ).toEqual(errorRef);
      }

      expect(
        (op.responses?.['429'] as ResponseObject)?.headers?.['Retry-After'],
      ).toMatchObject({ schema: { type: 'integer', minimum: 1 } });

      const desc422 = (op.responses?.['422'] as ResponseObject)?.description;
      expect(desc422).toMatch(/Zod/i);
      expect(desc422).not.toMatch(/User not found/i);

      if (route.has404) {
        expect(
          (op.responses?.['404'] as ResponseObject)?.content?.[
            'application/json'
          ]?.schema,
        ).toEqual(errorRef);
      } else {
        expect(op.responses?.['404']).toBeUndefined();
      }

      if (route.has409) {
        expect(
          (op.responses?.['409'] as ResponseObject)?.content?.[
            'application/json'
          ]?.schema,
        ).toEqual(errorRef);
      } else {
        expect(op.responses?.['409']).toBeUndefined();
      }
    }

    const del = getOperation(document, '/user/{id}', 'delete');
    expect(del.description).toMatch(/soft-delete/i);
    expect(del.description).toContain('isActive: false');
    expect(del.description).not.toMatch(/permanently remove/i);
  });

  it('aligns CreateUserDto, UserDto, and auth/user request DTO schemas with Zod', () => {
    const schemas = document.components?.schemas ?? {};

    const createUser = schemas.CreateUserDto as {
      required?: string[];
      properties?: Record<string, Record<string, unknown>>;
    };
    expect(createUser.required ?? []).not.toContain('username');
    expect(createUser.required ?? []).not.toContain('role');
    expect(createUser.properties?.username).toMatchObject({
      type: 'string',
      nullable: true,
      minLength: 3,
      maxLength: 50,
    });
    expect(createUser.properties?.name).toMatchObject({
      type: 'string',
      minLength: 3,
      maxLength: 100,
    });
    expect(createUser.properties?.password).toMatchObject({
      type: 'string',
      minLength: 8,
      maxLength: 24,
    });
    expect(createUser.properties?.email).toMatchObject({
      type: 'string',
      format: 'email',
    });
    expect(createUser.properties?.role).toMatchObject({
      default: 'user',
      example: 'user',
    });
    expect((createUser.properties?.role?.enum as string[]).sort()).toEqual([
      'admin',
      'user',
    ]);
    expect(createUser.properties?.role?.example).not.toBe('Admin|User');

    const userDto = schemas.UserDto as {
      properties?: Record<string, Record<string, unknown>>;
    };
    expect((userDto.properties?.role?.enum as string[]).sort()).toEqual([
      'admin',
      'user',
    ]);

    const signIn = schemas.SignInAuthDto as {
      properties?: Record<string, Record<string, unknown>>;
    };
    expect(signIn.properties?.username).toMatchObject({
      minLength: 4,
      maxLength: 50,
    });
    expect(signIn.properties?.password).toMatchObject({
      minLength: 1,
      maxLength: 24,
    });

    const forgot = schemas.ForgotPasswordAuthDto as {
      properties?: Record<string, Record<string, unknown>>;
    };
    expect(String(forgot.properties?.property?.description)).not.toMatch(
      /property to update/i,
    );
    expect(forgot.properties?.value).toMatchObject({
      minLength: 4,
      maxLength: 50,
    });
    expect(String(forgot.properties?.value?.description)).toMatch(/email/i);

    const changePassword = schemas.ChangePasswordAuthDto as {
      properties?: Record<string, Record<string, unknown>>;
    };
    expect(changePassword.properties?.password).toMatchObject({
      minLength: 8,
      maxLength: 24,
    });
    expect(String(changePassword.properties?.password?.description)).toMatch(
      /OTP/i,
    );
    expect(changePassword.properties?.newPassword).toMatchObject({
      minLength: 8,
      maxLength: 24,
    });

    const patchUser = schemas.PatchUserDto as {
      properties?: Record<string, Record<string, unknown>>;
    };
    expect((patchUser.properties?.property?.enum as string[]).sort()).toEqual([
      'email',
      'name',
      'role',
    ]);
    expect(String(patchUser.properties?.property?.description)).toMatch(
      /admin/i,
    );
    expect(patchUser.properties?.value).toMatchObject({
      minLength: 3,
      maxLength: 100,
    });
    expect(String(patchUser.properties?.value?.description)).toMatch(/email/i);
    expect(String(patchUser.properties?.value?.description)).toMatch(/role/i);

    const responseUser = schemas.ResponseUserDto as {
      properties?: Record<string, Record<string, unknown>>;
    };
    expect(responseUser.properties?.message?.example).toBe('User updated');
  });

  it('assigns at least one tag and non-empty summary to all 14 routes', () => {
    const operations: OperationObject[] = [];
    for (const pathItem of Object.values(document.paths ?? {})) {
      if (!pathItem) continue;
      for (const method of HTTP_METHODS) {
        const op = pathItem[method];
        if (op) operations.push(op);
      }
    }

    expect(operations).toHaveLength(14);
    for (const op of operations) {
      expect(op.tags?.length).toBeGreaterThanOrEqual(1);
      expect(op.summary?.trim().length).toBeGreaterThan(0);
    }
  });
});
