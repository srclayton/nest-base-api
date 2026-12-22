import { QueryFailedError } from 'typeorm';
import { StructuredLoggerService } from '../common/logging/structured-logger.service';
import { TypeOrmNdjsonLogger } from './typeorm-ndjson.logger';

describe('TypeOrmNdjsonLogger', () => {
  let stdoutSpy: jest.SpyInstance;
  let stderrSpy: jest.SpyInstance;

  beforeEach(() => {
    stdoutSpy = jest
      .spyOn(process.stdout, 'write')
      .mockImplementation(() => true);
    stderrSpy = jest
      .spyOn(process.stderr, 'write')
      .mockImplementation(() => true);
  });

  afterEach(() => {
    stdoutSpy.mockRestore();
    stderrSpy.mockRestore();
  });

  const parseWrites = (spy: jest.SpyInstance): Record<string, unknown>[] =>
    spy.mock.calls.map(([chunk]) => {
      const line = String(chunk);
      expect(line.endsWith('\n')).toBe(true);
      expect(line.slice(0, -1)).not.toContain('\n');
      return JSON.parse(line.trim()) as Record<string, unknown>;
    });

  it('routes enabled TypeORM events as single-line NDJSON without raw parameters', () => {
    const structured = new StructuredLoggerService('debug', undefined, {
      service: 'nest-base-api',
      environment: 'test',
    });
    const adapter = new TypeOrmNdjsonLogger(structured, [
      'query',
      'error',
      'schema',
      'migration',
      'log',
      'info',
      'warn',
    ]);

    adapter.logQuery('SELECT * FROM "user" WHERE email = $1', [
      'secret-email@example.com',
      'secret-hash',
    ]);
    adapter.logQueryError(
      new Error('syntax error'),
      'UPDATE "user" SET password = $1',
      ['super-secret-password'],
    );
    const queryFailedQuery =
      'INSERT INTO "user" (email, password) VALUES ($1, $2)';
    const queryFailedParams = ['alice@example.com', 'secret-param-value-123'];
    adapter.logQueryError(
      new QueryFailedError(
        queryFailedQuery,
        queryFailedParams,
        Object.assign(new Error('duplicate key'), {
          code: '23505',
          detail: 'Key (email)=(alice@example.com) already exists.',
        }),
      ),
      queryFailedQuery,
      queryFailedParams,
    );
    adapter.logSchemaBuild('creating table user');
    adapter.logMigration('InitMigration123 executed');
    adapter.log('log', 'driver log message');
    adapter.log('info', 'driver info message');
    adapter.log('warn', 'driver warn message');

    const stdoutEntries = parseWrites(stdoutSpy);
    const stderrEntries = parseWrites(stderrSpy);

    expect(stdoutEntries).toHaveLength(5);
    expect(stderrEntries).toHaveLength(3);

    expect(stdoutEntries[0]).toMatchObject({
      level: 'debug',
      category: 'operational',
      context: 'TypeORM',
      event: 'db.query',
      message: 'SELECT * FROM "user" WHERE email = $1',
      parameter_count: 2,
    });
    expect(stdoutEntries[1]).toMatchObject({
      level: 'info',
      category: 'operational',
      context: 'TypeORM',
      event: 'db.schema_build',
      message: 'creating table user',
    });
    expect(stdoutEntries[2]).toMatchObject({
      level: 'info',
      category: 'operational',
      context: 'TypeORM',
      event: 'db.migration',
      message: 'InitMigration123 executed',
    });
    expect(stdoutEntries[3]).toMatchObject({
      level: 'debug',
      category: 'operational',
      context: 'TypeORM',
      event: 'db.log',
      message: 'driver log message',
    });
    expect(stdoutEntries[4]).toMatchObject({
      level: 'info',
      category: 'operational',
      context: 'TypeORM',
      event: 'db.log',
      message: 'driver info message',
    });

    expect(stderrEntries[0]).toMatchObject({
      level: 'error',
      category: 'operational',
      context: 'TypeORM',
      event: 'db.query_error',
      message: 'UPDATE "user" SET password = $1',
      parameter_count: 1,
      error: {
        name: 'Error',
        message: 'syntax error',
      },
    });
    expect(stderrEntries[1]).toMatchObject({
      level: 'error',
      category: 'operational',
      context: 'TypeORM',
      event: 'db.query_error',
      message: queryFailedQuery,
      parameter_count: 2,
      error: {
        name: 'QueryFailedError',
        message: 'duplicate key',
        code: '23505',
      },
    });
    const qfeError = stderrEntries[1].error as Record<string, unknown>;
    expect(qfeError).not.toHaveProperty('parameters');
    expect(qfeError).not.toHaveProperty('query');
    expect(qfeError).not.toHaveProperty('detail');
    expect(qfeError).not.toHaveProperty('driverError');
    expect(stderrEntries[2]).toMatchObject({
      level: 'warn',
      category: 'operational',
      context: 'TypeORM',
      event: 'db.log',
      message: 'driver warn message',
    });

    const allOutput = JSON.stringify([...stdoutEntries, ...stderrEntries]);
    expect(allOutput).not.toContain('secret-email@example.com');
    expect(allOutput).not.toContain('secret-hash');
    expect(allOutput).not.toContain('super-secret-password');
    expect(allOutput).not.toContain('alice@example.com');
    expect(allOutput).not.toContain('secret-param-value-123');
    expect(allOutput).not.toContain('"parameters"');
    expect(allOutput).not.toContain('"detail"');
    expect(allOutput).not.toContain('"driverError"');
  });

  it('suppresses disabled levels and logs slow queries with duration_ms', () => {
    const structured = new StructuredLoggerService('debug', undefined, {
      service: 'nest-base-api',
      environment: 'test',
    });
    const disabledAdapter = new TypeOrmNdjsonLogger(structured, false);

    disabledAdapter.logQuery('SELECT 1', ['hidden']);
    disabledAdapter.logQueryError('boom', 'SELECT 2', ['hidden']);
    disabledAdapter.logSchemaBuild('schema build');
    disabledAdapter.logMigration('migration run');
    disabledAdapter.log('log', 'log msg');
    disabledAdapter.log('info', 'info msg');
    disabledAdapter.log('warn', 'warn msg');

    expect(stdoutSpy).not.toHaveBeenCalled();
    expect(stderrSpy).not.toHaveBeenCalled();

    disabledAdapter.logQuerySlow(245, 'SELECT pg_sleep(1) WHERE id = $1', [
      'sensitive-param',
    ]);

    expect(stdoutSpy).not.toHaveBeenCalled();
    const stderrEntries = parseWrites(stderrSpy);
    expect(stderrEntries).toHaveLength(1);
    expect(stderrEntries[0]).toMatchObject({
      level: 'warn',
      category: 'operational',
      context: 'TypeORM',
      event: 'db.query_slow',
      message: 'SELECT pg_sleep(1) WHERE id = $1',
      duration_ms: 245,
      parameter_count: 1,
    });
    expect(JSON.stringify(stderrEntries[0])).not.toContain('sensitive-param');
    expect(JSON.stringify(stderrEntries[0])).not.toContain('"parameters"');

    stdoutSpy.mockClear();
    stderrSpy.mockClear();

    const errorOnlyAdapter = new TypeOrmNdjsonLogger(structured, ['error']);
    errorOnlyAdapter.logQuery('SELECT 1');
    errorOnlyAdapter.logSchemaBuild('schema');
    errorOnlyAdapter.logMigration('migration');
    errorOnlyAdapter.log('info', 'info');
    errorOnlyAdapter.logQueryError('db down', 'SELECT 1');

    expect(stdoutSpy).not.toHaveBeenCalled();
    const errorOnlyEntries = parseWrites(stderrSpy);
    expect(errorOnlyEntries).toHaveLength(1);
    expect(errorOnlyEntries[0]).toMatchObject({
      level: 'error',
      event: 'db.query_error',
      parameter_count: 0,
      error: {
        message: 'db down',
      },
    });
  });
});
