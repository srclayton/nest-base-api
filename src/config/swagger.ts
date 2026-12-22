import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import {
  HeaderObject,
  OperationObject,
  ParameterObject,
} from '@nestjs/swagger/dist/interfaces/open-api-spec.interface';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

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

const CORRELATION_REQUEST_HEADERS: readonly ParameterObject[] = [
  {
    name: 'x-request-id',
    in: 'header',
    required: false,
    description:
      'Optional client-supplied request identifier (1-128 chars: A-Za-z0-9_-). Generated as UUID when omitted or invalid.',
    schema: {
      type: 'string',
      pattern: CORRELATION_ID_PATTERN,
    },
  },
  {
    name: 'x-correlation-id',
    in: 'header',
    required: false,
    description:
      'Optional correlation identifier propagated across requests (1-128 chars: A-Za-z0-9_-). Falls back to x-request-id when omitted or invalid.',
    schema: {
      type: 'string',
      pattern: CORRELATION_ID_PATTERN,
    },
  },
];

const CORRELATION_RESPONSE_HEADERS: Readonly<Record<string, HeaderObject>> = {
  'x-request-id': {
    description: 'Unique identifier assigned to this request.',
    schema: {
      type: 'string',
      pattern: CORRELATION_ID_PATTERN,
    },
  },
  'x-correlation-id': {
    description: 'Correlation identifier echoed for request tracing.',
    schema: {
      type: 'string',
      pattern: CORRELATION_ID_PATTERN,
    },
  },
};

export function readPackageVersion(): string {
  const packageJsonPath = resolve(__dirname, '../../package.json');
  const raw = readFileSync(packageJsonPath, 'utf8');
  const pkg = JSON.parse(raw) as { version: string };
  return pkg.version;
}

export function applyCorrelationHeaders(
  document: OpenAPIObject,
): OpenAPIObject {
  for (const pathItem of Object.values(document.paths ?? {})) {
    if (!pathItem) continue;

    for (const method of HTTP_METHODS) {
      const operation: OperationObject | undefined = pathItem[method];
      if (!operation) continue;

      const parameters = operation.parameters ?? [];
      for (const headerParam of CORRELATION_REQUEST_HEADERS) {
        const exists = parameters.some(
          (param) =>
            'in' in param &&
            'name' in param &&
            param.in === 'header' &&
            param.name.toLowerCase() === headerParam.name.toLowerCase(),
        );
        if (!exists) {
          parameters.push(headerParam);
        }
      }
      operation.parameters = parameters;

      for (const response of Object.values(operation.responses ?? {})) {
        if (!response || '$ref' in response) continue;
        const headers = response.headers ?? {};
        const existingHeaderNames = new Set(
          Object.keys(headers).map((key) => key.toLowerCase()),
        );
        for (const [headerName, headerObject] of Object.entries(
          CORRELATION_RESPONSE_HEADERS,
        )) {
          if (!existingHeaderNames.has(headerName.toLowerCase())) {
            headers[headerName] = headerObject;
            existingHeaderNames.add(headerName.toLowerCase());
          }
        }
        response.headers = headers;
      }
    }
  }

  return document;
}

export function buildSwaggerDocument(
  app: INestApplication,
  configService: ConfigService,
): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle(configService.getOrThrow<string>('SERVICE_NAME'))
    .setDescription(
      'REST API base template providing cookie-based RS256 authentication, RBAC user management, Redis-backed rate limiting, and health probes.',
    )
    .setVersion(readPackageVersion())
    .addCookieAuth(
      'accessToken',
      {
        type: 'apiKey',
        in: 'cookie',
        name: 'accessToken',
        description: 'RS256 access token httpOnly cookie',
      },
      'accessToken',
    )
    .addCookieAuth(
      'refreshToken',
      {
        type: 'apiKey',
        in: 'cookie',
        name: 'refreshToken',
        description: 'RS256 refresh token httpOnly cookie',
      },
      'refreshToken',
    )
    .addTag('app', 'Service root endpoint')
    .addTag('health', 'Liveness and readiness probes')
    .addTag('auth', 'Cookie-based authentication and password recovery')
    .addTag('user', 'User management and profile updates')
    .build();

  const document = SwaggerModule.createDocument(app, config);
  return applyCorrelationHeaders(document);
}
