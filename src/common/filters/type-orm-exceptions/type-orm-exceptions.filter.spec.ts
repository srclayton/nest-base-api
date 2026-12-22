import {
  ArgumentsHost,
  BadRequestException,
  ConflictException,
  InternalServerErrorException,
} from '@nestjs/common';
import { QueryFailedError, TypeORMError } from 'typeorm';
import { StructuredLoggerService } from '../../logging/structured-logger.service';
import { TypeOrmExceptionsFilter } from './type-orm-exceptions.filter';

function createHost(
  url: string,
  method = 'POST',
  statusCode = 200,
): ArgumentsHost {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ url, method }),
      getResponse: () => ({ statusCode }),
    }),
  } as unknown as ArgumentsHost;
}

describe('TypeOrmExceptionsFilter', () => {
  let stderrSpy: jest.SpyInstance;
  let filter: TypeOrmExceptionsFilter;

  beforeEach(() => {
    stderrSpy = jest
      .spyOn(process.stderr, 'write')
      .mockImplementation(() => true);
    filter = new TypeOrmExceptionsFilter(new StructuredLoggerService('debug'));
  });

  afterEach(() => {
    stderrSpy.mockRestore();
  });

  it('emits query-stripped structured JSON and throws mapped or 500 HTTP exceptions', () => {
    expect(Object.prototype.hasOwnProperty.call(filter, 'msg')).toBe(false);

    const duplicateError = new QueryFailedError(
      'INSERT INTO "user"',
      ['secret-param'],
      Object.assign(new Error('duplicate key value'), { code: '23505' }),
    );
    const tooLongError = new QueryFailedError(
      'INSERT INTO "user"',
      ['secret-param'],
      Object.assign(new Error('value too long for type character varying'), {
        code: '22001',
      }),
    );
    const unmappedPgError = new QueryFailedError(
      'SELECT * FROM "user"',
      ['secret-param'],
      Object.assign(new Error('relation "user" does not exist'), {
        code: '42P01',
      }),
    );
    const missingDriverError = new QueryFailedError(
      'SELECT 1',
      undefined,
      new Error('driver missing'),
    );
    (missingDriverError as { driverError: unknown }).driverError = undefined;
    const genericError = new TypeORMError('connection lost');

    expect(() =>
      filter.catch(duplicateError, createHost('/user?token=secret-1', 'POST')),
    ).toThrow(new ConflictException('Duplicate record'));

    expect(() =>
      filter.catch(tooLongError, createHost('/user?token=secret-2', 'PATCH')),
    ).toThrow(
      new BadRequestException('value too long for type character varying'),
    );

    expect(() =>
      filter.catch(
        unmappedPgError,
        createHost('/user?token=secret-3', 'GET', 200),
      ),
    ).toThrow(new InternalServerErrorException('Internal server error'));

    expect(() =>
      filter.catch(
        missingDriverError,
        createHost('/user?token=secret-4', 'GET', 200),
      ),
    ).toThrow(new InternalServerErrorException('Internal server error'));

    expect(() =>
      filter.catch(
        genericError,
        createHost('/user?token=secret-5', 'GET', 200),
      ),
    ).toThrow(new InternalServerErrorException('Internal server error'));

    expect(Object.prototype.hasOwnProperty.call(filter, 'msg')).toBe(false);
    expect(stderrSpy).toHaveBeenCalledTimes(5);

    const entries = stderrSpy.mock.calls.map((call) => {
      const raw = String(call[0]);
      expect(raw.trim().split('\n')).toHaveLength(1);
      expect(raw).not.toContain('secret-1');
      expect(raw).not.toContain('secret-2');
      expect(raw).not.toContain('secret-3');
      expect(raw).not.toContain('secret-4');
      expect(raw).not.toContain('secret-5');
      return JSON.parse(raw) as Record<string, unknown>;
    });

    expect(entries[0]).toMatchObject({
      level: 'warn',
      category: 'operational',
      event: 'db.exception',
      outcome: 'failure',
      context: 'TypeOrmExceptionsFilter',
      method: 'POST',
      path: '/user',
      status_code: 409,
      code: '23505',
    });
    expect(entries[1]).toMatchObject({
      level: 'warn',
      category: 'operational',
      event: 'db.exception',
      outcome: 'failure',
      context: 'TypeOrmExceptionsFilter',
      method: 'PATCH',
      path: '/user',
      status_code: 400,
      code: '22001',
    });
    expect(entries[2]).toMatchObject({
      level: 'warn',
      category: 'operational',
      event: 'db.exception',
      outcome: 'failure',
      context: 'TypeOrmExceptionsFilter',
      method: 'GET',
      path: '/user',
      status_code: 500,
      code: '42P01',
    });
    expect(entries[3]).toMatchObject({
      level: 'warn',
      category: 'operational',
      event: 'db.exception',
      outcome: 'failure',
      context: 'TypeOrmExceptionsFilter',
      method: 'GET',
      path: '/user',
      status_code: 500,
    });
    expect(entries[4]).toMatchObject({
      level: 'warn',
      category: 'operational',
      event: 'db.exception',
      outcome: 'failure',
      context: 'TypeOrmExceptionsFilter',
      method: 'GET',
      path: '/user',
      status_code: 500,
      message: 'connection lost',
    });
  });
});
