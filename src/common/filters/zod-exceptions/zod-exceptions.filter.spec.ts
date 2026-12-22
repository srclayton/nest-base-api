import { ArgumentsHost, UnprocessableEntityException } from '@nestjs/common';
import { ZodError } from 'zod';
import { StructuredLoggerService } from '../../logging/structured-logger.service';
import { ZodExceptionsFilter } from './zod-exceptions.filter';

function createHost(url: string, method = 'POST'): ArgumentsHost {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ url, method }),
    }),
  } as unknown as ArgumentsHost;
}

describe('ZodExceptionsFilter', () => {
  let stderrSpy: jest.SpyInstance;
  let filter: ZodExceptionsFilter;

  beforeEach(() => {
    stderrSpy = jest
      .spyOn(process.stderr, 'write')
      .mockImplementation(() => true);
    filter = new ZodExceptionsFilter(new StructuredLoggerService('debug'));
  });

  afterEach(() => {
    stderrSpy.mockRestore();
  });

  it('emits query-stripped structured JSON and handles empty errors safely', () => {
    expect(Object.prototype.hasOwnProperty.call(filter, 'msg')).toBe(false);

    const validationError = new ZodError([
      {
        code: 'custom',
        path: ['password'],
        message: 'Too short',
      },
    ]);
    const emptyError = new ZodError([]);

    expect(() =>
      filter.catch(
        validationError,
        createHost('/user?secret=query-secret', 'POST'),
      ),
    ).toThrow(new UnprocessableEntityException('password Too short'));

    expect(() =>
      filter.catch(emptyError, createHost('/user?token=another-secret', 'PUT')),
    ).toThrow(new UnprocessableEntityException('Validation failed'));

    expect(Object.prototype.hasOwnProperty.call(filter, 'msg')).toBe(false);
    expect(stderrSpy).toHaveBeenCalledTimes(2);

    const firstLine = String(stderrSpy.mock.calls[0][0]);
    const secondLine = String(stderrSpy.mock.calls[1][0]);
    expect(firstLine.trim().split('\n')).toHaveLength(1);
    expect(secondLine.trim().split('\n')).toHaveLength(1);
    expect(firstLine).not.toContain('query-secret');
    expect(secondLine).not.toContain('another-secret');

    expect(JSON.parse(firstLine)).toMatchObject({
      level: 'warn',
      category: 'operational',
      event: 'http.validation_error',
      outcome: 'failure',
      context: 'ZodExceptionsFilter',
      method: 'POST',
      path: '/user',
      status_code: 422,
      message: 'password Too short',
    });

    expect(JSON.parse(secondLine)).toMatchObject({
      level: 'warn',
      category: 'operational',
      event: 'http.validation_error',
      outcome: 'failure',
      context: 'ZodExceptionsFilter',
      method: 'PUT',
      path: '/user',
      status_code: 422,
      message: 'Validation failed',
    });
  });
});
