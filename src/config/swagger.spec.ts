import { OpenAPIObject } from '@nestjs/swagger';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { applyCorrelationHeaders, readPackageVersion } from './swagger';

describe('swagger config helpers', () => {
  it('reads version from package.json', () => {
    const pkg = JSON.parse(
      readFileSync(resolve(__dirname, '../../package.json'), 'utf8'),
    ) as { version: string };

    expect(readPackageVersion()).toBe(pkg.version);
    expect(readPackageVersion()).toMatch(/^\d+\.\d+\.\d+/);
  });

  it('adds correlation request and response headers without duplication', () => {
    const doc: OpenAPIObject = {
      openapi: '3.0.0',
      info: { title: 'test-service', version: '1.0.0' },
      paths: {
        '/health': {
          get: {
            responses: {
              '200': {
                description: 'OK',
              },
              '503': {
                description: 'Service Unavailable',
              },
            },
          },
        },
        '/items': {
          post: {
            parameters: [
              {
                name: 'x-request-id',
                in: 'header',
                required: false,
                schema: { type: 'string' },
              },
            ],
            responses: {
              '201': {
                description: 'Created',
                headers: {
                  'x-request-id': {
                    description: 'Existing request ID header',
                    schema: { type: 'string' },
                  },
                },
              },
            },
          },
        },
        '/mixed-case': {
          get: {
            responses: {
              '200': {
                description: 'OK',
                headers: {
                  'X-Correlation-Id': {
                    description: 'Existing mixed-case correlation ID header',
                    schema: { type: 'string' },
                  },
                },
              },
            },
          },
        },
      },
    };

    const firstPass = applyCorrelationHeaders(doc);
    const secondPass = applyCorrelationHeaders(firstPass);

    const healthParams = secondPass.paths['/health'].get?.parameters ?? [];
    const healthHeaderNames = healthParams
      .filter((param) => 'in' in param && param.in === 'header')
      .map((param) => ('name' in param ? param.name : ''));
    expect(healthHeaderNames).toEqual(['x-request-id', 'x-correlation-id']);

    for (const param of healthParams) {
      expect('required' in param && param.required).toBe(false);
    }

    for (const status of ['200', '503']) {
      const response = secondPass.paths['/health'].get?.responses?.[status];
      expect(response && 'headers' in response).toBe(true);
      const headers = response && 'headers' in response ? response.headers : {};
      expect(Object.keys(headers ?? {})).toEqual(
        expect.arrayContaining(['x-request-id', 'x-correlation-id']),
      );
    }

    const itemsParams = secondPass.paths['/items'].post?.parameters ?? [];
    const itemsHeaderNames = itemsParams
      .filter((param) => 'in' in param && param.in === 'header')
      .map((param) => ('name' in param ? param.name : ''));
    expect(itemsHeaderNames).toEqual(['x-request-id', 'x-correlation-id']);

    const createdResponse = secondPass.paths['/items'].post?.responses?.['201'];
    const createdHeaders =
      createdResponse && 'headers' in createdResponse
        ? createdResponse.headers
        : {};
    expect(Object.keys(createdHeaders ?? {})).toEqual([
      'x-request-id',
      'x-correlation-id',
    ]);
    expect(
      createdHeaders?.['x-request-id'] &&
        'description' in createdHeaders['x-request-id']
        ? createdHeaders['x-request-id'].description
        : undefined,
    ).toBe('Existing request ID header');

    const mixedCaseResponse =
      secondPass.paths['/mixed-case'].get?.responses?.['200'];
    const mixedCaseHeaders =
      mixedCaseResponse && 'headers' in mixedCaseResponse
        ? mixedCaseResponse.headers
        : {};
    expect(Object.keys(mixedCaseHeaders ?? {})).toEqual([
      'X-Correlation-Id',
      'x-request-id',
    ]);
    expect(
      mixedCaseHeaders?.['X-Correlation-Id'] &&
        'description' in mixedCaseHeaders['X-Correlation-Id']
        ? mixedCaseHeaders['X-Correlation-Id'].description
        : undefined,
    ).toBe('Existing mixed-case correlation ID header');
  });
});
