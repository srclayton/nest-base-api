import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { RedisService } from './redis.service';

const mockOn = jest.fn();
const mockGet = jest.fn();
const mockSet = jest.fn();
const mockDel = jest.fn();
const mockEval = jest.fn();
const mockScan = jest.fn();
const mockQuit = jest.fn();
const mockDisconnect = jest.fn();

jest.mock('ioredis', () => {
  return {
    __esModule: true,
    default: jest.fn().mockImplementation(() => ({
      on: mockOn,
      get: mockGet,
      set: mockSet,
      del: mockDel,
      eval: mockEval,
      scan: mockScan,
      quit: mockQuit,
      disconnect: mockDisconnect,
    })),
  };
});

function createConfig(overrides: Record<string, unknown> = {}): ConfigService {
  const values: Record<string, unknown> = {
    REDIS_HOST: '127.0.0.1',
    REDIS_PORT: 6379,
    REDIS_COMMAND_TIMEOUT_MS: 500,
    ...overrides,
  };
  return {
    get: jest.fn((key: string) => values[key]),
  } as unknown as ConfigService;
}

describe('RedisService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('configures commandTimeout and omits blank password', () => {
    new RedisService(createConfig({ REDIS_PASSWORD: '   ' }));

    expect(Redis).toHaveBeenCalledWith({
      host: '127.0.0.1',
      port: 6379,
      commandTimeout: 500,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
    });

    new RedisService(createConfig({ REDIS_PASSWORD: ' secret-pass ' }));

    expect(Redis).toHaveBeenLastCalledWith({
      host: '127.0.0.1',
      port: 6379,
      commandTimeout: 500,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      password: 'secret-pass',
    });
  });

  it('logs client error events without throwing', () => {
    const errorSpy = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);

    new RedisService(createConfig());

    const errorCall = mockOn.mock.calls.find(([event]) => event === 'error');
    expect(errorCall).toBeDefined();
    const handler = errorCall[1] as (err: Error) => void;

    expect(() => handler(new Error('connection reset'))).not.toThrow();
    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining('connection reset'),
    );

    errorSpy.mockRestore();
  });

  it('delegates get, set with EX, del, and eval to ioredis', async () => {
    mockGet.mockResolvedValue('cached');
    mockSet.mockResolvedValue('OK');
    mockDel.mockResolvedValue(2);
    mockEval.mockResolvedValue([1, 0]);

    const service = new RedisService(createConfig());

    await expect(service.get('k1')).resolves.toBe('cached');
    expect(mockGet).toHaveBeenCalledWith('k1');

    await service.set('k1', 'v1', 60);
    expect(mockSet).toHaveBeenCalledWith('k1', 'v1', 'EX', 60);

    await service.del();
    expect(mockDel).not.toHaveBeenCalled();

    await service.del('k1', 'k2');
    expect(mockDel).toHaveBeenCalledWith('k1', 'k2');

    await expect(
      service.eval('return {1, 0}', ['rl:1'], [5, 60000]),
    ).resolves.toEqual([1, 0]);
    expect(mockEval).toHaveBeenCalledWith('return {1, 0}', 1, 'rl:1', 5, 60000);
  });

  it('scans and deletes keys in batches for deleteByPattern', async () => {
    mockScan
      .mockResolvedValueOnce(['42', ['rate-limit:a', 'rate-limit:b']])
      .mockResolvedValueOnce(['0', []]);
    mockDel.mockResolvedValue(2);

    const service = new RedisService(createConfig());
    await service.deleteByPattern('rate-limit:*');

    expect(mockScan).toHaveBeenNthCalledWith(
      1,
      '0',
      'MATCH',
      'rate-limit:*',
      'COUNT',
      100,
    );
    expect(mockScan).toHaveBeenNthCalledWith(
      2,
      '42',
      'MATCH',
      'rate-limit:*',
      'COUNT',
      100,
    );
    expect(mockDel).toHaveBeenCalledTimes(1);
    expect(mockDel).toHaveBeenCalledWith('rate-limit:a', 'rate-limit:b');
  });

  it('calls quit on destroy and falls back to disconnect on error', async () => {
    const service = new RedisService(createConfig());
    mockQuit.mockResolvedValueOnce('OK');

    await service.onModuleDestroy();
    expect(mockQuit).toHaveBeenCalledTimes(1);
    expect(mockDisconnect).not.toHaveBeenCalled();

    const errorSpy = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    mockQuit.mockRejectedValueOnce(new Error('already closed'));

    await expect(service.onModuleDestroy()).resolves.toBeUndefined();
    expect(mockDisconnect).toHaveBeenCalledTimes(1);
    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining('already closed'),
    );

    errorSpy.mockRestore();
  });
});
