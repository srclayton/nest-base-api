import { ArgumentsHost, ForbiddenException } from '@nestjs/common';
import { JsonWebTokenError } from '@nestjs/jwt';
import { StructuredLoggerService } from '../../logging/structured-logger.service';
import { JwtExceptionsFilter } from './jwt-exceptions.filter';

function createHost(url: string, method = 'GET'): ArgumentsHost {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ url, method }),
    }),
  } as unknown as ArgumentsHost;
}

describe('JwtExceptionsFilter', () => {
  let stderrSpy: jest.SpyInstance;
  let filter: JwtExceptionsFilter;

  beforeEach(() => {
    stderrSpy = jest
      .spyOn(process.stderr, 'write')
      .mockImplementation(() => true);
    filter = new JwtExceptionsFilter(new StructuredLoggerService('debug'));
  });

  afterEach(() => {
    stderrSpy.mockRestore();
  });

  it('emits query-stripped structured JSON without mutable state', () => {
    expect(Object.prototype.hasOwnProperty.call(filter, 'msg')).toBe(false);

    const firstError = new JsonWebTokenError('jwt expired');
    const secondError = new JsonWebTokenError('invalid signature');

    expect(() =>
      filter.catch(
        firstError,
        createHost('/auth/whoIAm?token=secret-a', 'GET'),
      ),
    ).toThrow(new ForbiddenException('jwt expired'));

    expect(() =>
      filter.catch(
        secondError,
        createHost('/auth/refreshToken?token=secret-b', 'POST'),
      ),
    ).toThrow(new ForbiddenException('invalid signature'));

    expect(Object.prototype.hasOwnProperty.call(filter, 'msg')).toBe(false);
    expect(stderrSpy).toHaveBeenCalledTimes(2);

    const firstLine = String(stderrSpy.mock.calls[0][0]);
    const secondLine = String(stderrSpy.mock.calls[1][0]);
    expect(firstLine.trim().split('\n')).toHaveLength(1);
    expect(secondLine.trim().split('\n')).toHaveLength(1);
    expect(firstLine).not.toContain('secret-a');
    expect(secondLine).not.toContain('secret-b');

    expect(JSON.parse(firstLine)).toMatchObject({
      level: 'warn',
      category: 'operational',
      event: 'auth.jwt_error',
      outcome: 'failure',
      context: 'JwtExceptionsFilter',
      method: 'GET',
      path: '/auth/whoIAm',
      status_code: 403,
      message: 'jwt expired',
    });

    expect(JSON.parse(secondLine)).toMatchObject({
      level: 'warn',
      category: 'operational',
      event: 'auth.jwt_error',
      outcome: 'failure',
      context: 'JwtExceptionsFilter',
      method: 'POST',
      path: '/auth/refreshToken',
      status_code: 403,
      message: 'invalid signature',
    });
  });
});
