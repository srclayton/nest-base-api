import { ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { StructuredLoggerService } from '../common/logging/structured-logger.service';
import { HealthService } from './health.service';

function createConfigService(timeoutMs: number): ConfigService {
  return {
    getOrThrow: jest.fn((key: string) => {
      if (key === 'HEALTH_CHECK_TIMEOUT_MS') {
        return timeoutMs;
      }
      throw new Error(`Unexpected config key: ${key}`);
    }),
  } as unknown as ConfigService;
}

describe('HealthService', () => {
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('returns liveness payload with non-negative integer uptime and ISO timestamp without querying DB', () => {
    const querySpy = jest.fn();
    const dataSource = { query: querySpy } as unknown as DataSource;
    const logger = new StructuredLoggerService('error');
    const service = new HealthService(
      dataSource,
      createConfigService(2000),
      logger,
    );

    const result = service.getLiveness();

    expect(result.status).toBe('ok');
    expect(Number.isInteger(result.uptimeSeconds)).toBe(true);
    expect(result.uptimeSeconds).toBeGreaterThanOrEqual(0);
    expect(Number.isNaN(Date.parse(result.timestamp))).toBe(false);
    expect(new Date(result.timestamp).toISOString()).toBe(result.timestamp);
    expect(querySpy).not.toHaveBeenCalled();
  });

  it('returns readiness ok payload when SELECT 1 succeeds within timeout', async () => {
    const querySpy = jest.fn().mockResolvedValue([{ '?column?': 1 }]);
    const dataSource = { query: querySpy } as unknown as DataSource;
    const logger = new StructuredLoggerService('error');
    const clearTimeoutSpy = jest.spyOn(global, 'clearTimeout');
    const service = new HealthService(
      dataSource,
      createConfigService(2000),
      logger,
    );

    const result = await service.checkReadiness();

    expect(result).toEqual({
      status: 'ok',
      checks: { database: 'up' },
    });
    expect(querySpy).toHaveBeenCalledWith('SELECT 1');
    expect(clearTimeoutSpy).toHaveBeenCalled();
  });

  it('throws 503 and logs sanitized reason when database query rejects', async () => {
    const secretError = new Error(
      'connection failed: postgres://admin:super-secret-pass@db.internal:5432/prod',
    );
    const querySpy = jest.fn().mockRejectedValue(secretError);
    const dataSource = { query: querySpy } as unknown as DataSource;
    const logger = new StructuredLoggerService('error');
    const loggerErrorSpy = jest.spyOn(logger, 'error').mockImplementation();
    const clearTimeoutSpy = jest.spyOn(global, 'clearTimeout');
    const service = new HealthService(
      dataSource,
      createConfigService(2000),
      logger,
    );

    let thrown: ServiceUnavailableException | undefined;
    try {
      await service.checkReadiness();
    } catch (error) {
      thrown = error as ServiceUnavailableException;
    }

    expect(thrown).toBeInstanceOf(ServiceUnavailableException);
    expect(thrown?.getStatus()).toBe(503);
    expect(thrown?.getResponse()).toEqual({
      status: 'error',
      checks: { database: 'down' },
    });
    expect(JSON.stringify(thrown?.getResponse())).not.toContain(
      'super-secret-pass',
    );
    expect(loggerErrorSpy).toHaveBeenCalledWith(
      'Database readiness check failed',
      'HealthService',
      { reason: 'database_error' },
    );
    expect(clearTimeoutSpy).toHaveBeenCalled();
  });

  it('clears timeout handle and throws 503 when database query times out', async () => {
    jest.useFakeTimers();

    const querySpy = jest.fn(() => new Promise<never>(() => undefined));
    const dataSource = { query: querySpy } as unknown as DataSource;
    const logger = new StructuredLoggerService('error');
    const loggerErrorSpy = jest.spyOn(logger, 'error').mockImplementation();
    const clearTimeoutSpy = jest.spyOn(global, 'clearTimeout');
    const service = new HealthService(
      dataSource,
      createConfigService(50),
      logger,
    );

    const checkPromise = service.checkReadiness();
    jest.advanceTimersByTime(50);

    let thrown: ServiceUnavailableException | undefined;
    try {
      await checkPromise;
    } catch (error) {
      thrown = error as ServiceUnavailableException;
    }

    expect(thrown).toBeInstanceOf(ServiceUnavailableException);
    expect(thrown?.getStatus()).toBe(503);
    expect(thrown?.getResponse()).toEqual({
      status: 'error',
      checks: { database: 'down' },
    });
    expect(loggerErrorSpy).toHaveBeenCalledWith(
      'Database readiness check failed',
      'HealthService',
      { reason: 'timeout' },
    );
    expect(clearTimeoutSpy).toHaveBeenCalled();
  });
});
