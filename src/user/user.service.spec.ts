import { HttpStatus, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Repository } from 'typeorm';
import { RedisService } from 'src/common/redis/redis.service';
import { StructuredLoggerService } from 'src/common/logging/structured-logger.service';
import { User } from './entities/user.entity';
import { UserService } from './user.service';
import { CreateUserDto } from './dto/create-user.dto';

describe('UserService.findAccessById', () => {
  let repository: {
    findOne: jest.Mock;
    update: jest.Mock;
    createQueryBuilder: jest.Mock;
  };
  let redisService: { get: jest.Mock; set: jest.Mock; del: jest.Mock };
  let configService: { get: jest.Mock };
  let service: UserService;

  function mockUpdateAffected(affected: number): jest.Mock {
    const execute = jest.fn().mockResolvedValue({ affected });
    const qb = {
      update: jest.fn().mockReturnThis(),
      set: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      execute,
    };
    repository.createQueryBuilder.mockReturnValue(qb);
    return execute;
  }

  beforeEach(() => {
    repository = {
      findOne: jest.fn(),
      update: jest.fn(),
      createQueryBuilder: jest.fn(),
    };
    redisService = {
      get: jest.fn().mockResolvedValue(null),
      set: jest.fn().mockResolvedValue(undefined),
      del: jest.fn().mockResolvedValue(undefined),
    };
    configService = {
      get: jest.fn().mockReturnValue(60),
    };
    service = new UserService(
      repository as unknown as Repository<User>,
      {} as never,
      redisService as unknown as RedisService,
      configService as unknown as ConfigService,
    );
  });

  it('returns the access record for an existing user', async () => {
    repository.findOne.mockResolvedValue({
      id: 'user-1',
      role: 'admin',
      isActive: true,
    });

    const access = await service.findAccessById('user-1');

    expect(access).toEqual({ id: 'user-1', role: 'admin', isActive: true });
    expect(repository.findOne).toHaveBeenCalledWith({
      select: ['id', 'role', 'isActive'],
      where: { id: 'user-1' },
    });
    expect(redisService.set).toHaveBeenCalledWith(
      'user:access:user-1',
      JSON.stringify({ id: 'user-1', role: 'admin', isActive: true }),
      60,
    );
  });

  it('returns null when the user does not exist', async () => {
    repository.findOne.mockResolvedValue(null);

    await expect(service.findAccessById('missing')).resolves.toBeNull();
    expect(redisService.set).not.toHaveBeenCalled();
  });

  it('returns cached user access without querying PostgreSQL on hit', async () => {
    redisService.get.mockResolvedValue(
      JSON.stringify({
        id: 'user-1',
        role: 'admin',
        isActive: true,
        password: 'should-not-be-returned',
      }),
    );

    const access = await service.findAccessById('user-1');

    expect(access).toEqual({ id: 'user-1', role: 'admin', isActive: true });
    expect(repository.findOne).not.toHaveBeenCalled();
    expect(redisService.set).not.toHaveBeenCalled();
  });

  it('queries PostgreSQL on miss or malformed JSON and does not cache null', async () => {
    const warnSpy = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);

    redisService.get.mockResolvedValueOnce('{bad-json');
    repository.findOne.mockResolvedValueOnce({
      id: 'user-1',
      role: 'user',
      isActive: true,
    });

    await expect(service.findAccessById('user-1')).resolves.toEqual({
      id: 'user-1',
      role: 'user',
      isActive: true,
    });
    expect(redisService.set).toHaveBeenCalledWith(
      'user:access:user-1',
      JSON.stringify({ id: 'user-1', role: 'user', isActive: true }),
      60,
    );

    redisService.set.mockClear();
    redisService.get.mockResolvedValueOnce(
      JSON.stringify({ id: 'other-user', role: 'admin', isActive: true }),
    );
    repository.findOne.mockResolvedValueOnce(null);

    await expect(service.findAccessById('user-1')).resolves.toBeNull();
    expect(redisService.set).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledTimes(2);

    warnSpy.mockRestore();
  });

  it('invalidates cache only on affected role patch and remove', async () => {
    mockUpdateAffected(1);
    await expect(service.patch('user-1', 'name', 'New Name')).resolves.toEqual({
      statusCode: HttpStatus.OK,
    });
    expect(redisService.del).not.toHaveBeenCalled();

    mockUpdateAffected(0);
    await expect(service.patch('user-1', 'role', 'admin')).resolves.toEqual({
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
    });
    expect(redisService.del).not.toHaveBeenCalled();

    mockUpdateAffected(1);
    await expect(service.patch('user-1', 'role', 'admin')).resolves.toEqual({
      statusCode: HttpStatus.OK,
    });
    expect(redisService.del).toHaveBeenCalledWith('user:access:user-1');

    redisService.del.mockClear();
    repository.update.mockResolvedValueOnce({ affected: 0 });
    await expect(service.remove('user-1')).resolves.toEqual({
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
    });
    expect(redisService.del).not.toHaveBeenCalled();

    repository.update.mockResolvedValueOnce({ affected: 1 });
    await expect(service.remove('user-1')).resolves.toEqual({
      statusCode: HttpStatus.OK,
    });
    expect(redisService.del).toHaveBeenCalledWith('user:access:user-1');
  });

  it('falls back to DB and preserves writes when Redis fails', async () => {
    const errorSpy = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);

    redisService.get.mockRejectedValueOnce(new Error('get timeout'));
    redisService.set.mockRejectedValueOnce(new Error('set timeout'));
    repository.findOne.mockResolvedValueOnce({
      id: 'user-1',
      role: 'user',
      isActive: true,
    });

    await expect(service.findAccessById('user-1')).resolves.toEqual({
      id: 'user-1',
      role: 'user',
      isActive: true,
    });

    mockUpdateAffected(1);
    redisService.del.mockRejectedValueOnce(new Error('del timeout'));
    await expect(service.patch('user-1', 'role', 'admin')).resolves.toEqual({
      statusCode: HttpStatus.OK,
    });

    repository.update.mockResolvedValueOnce({ affected: 1 });
    redisService.del.mockRejectedValueOnce(new Error('del timeout'));
    await expect(service.remove('user-1')).resolves.toEqual({
      statusCode: HttpStatus.OK,
    });

    expect(errorSpy).toHaveBeenCalledTimes(4);
    errorSpy.mockRestore();
  });
});

describe('UserService audit', () => {
  let stdoutChunks: string[];
  let repository: {
    create: jest.Mock;
    save: jest.Mock;
    update: jest.Mock;
    createQueryBuilder: jest.Mock;
  };
  let redisService: { get: jest.Mock; set: jest.Mock; del: jest.Mock };
  let configService: { get: jest.Mock };
  let structuredLogger: StructuredLoggerService;
  let service: UserService;

  function mockUpdateAffected(affected: number): jest.Mock {
    const execute = jest.fn().mockResolvedValue({ affected });
    const qb = {
      update: jest.fn().mockReturnThis(),
      set: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      execute,
    };
    repository.createQueryBuilder.mockReturnValue(qb);
    return execute;
  }

  function parsedStdout(): Array<Record<string, unknown>> {
    return stdoutChunks
      .join('')
      .split('\n')
      .filter((line) => line.trim().length > 0)
      .map((line) => JSON.parse(line) as Record<string, unknown>);
  }

  beforeEach(() => {
    stdoutChunks = [];
    jest
      .spyOn(process.stdout, 'write')
      .mockImplementation((chunk: string | Uint8Array) => {
        stdoutChunks.push(String(chunk));
        return true;
      });
    repository = {
      create: jest.fn((dto: Record<string, unknown>) => ({
        id: 'created-user-1',
        role: dto.role ?? 'user',
        ...dto,
      })),
      save: jest.fn(async (entity: Record<string, unknown>) => entity),
      update: jest.fn(),
      createQueryBuilder: jest.fn(),
    };
    redisService = {
      get: jest.fn().mockResolvedValue(null),
      set: jest.fn().mockResolvedValue(undefined),
      del: jest.fn().mockResolvedValue(undefined),
    };
    configService = { get: jest.fn().mockReturnValue(60) };
    structuredLogger = new StructuredLoggerService('info', undefined, {
      service: 'nest-base-api',
      environment: 'test',
    });
    service = new UserService(
      repository as unknown as Repository<User>,
      {} as never,
      redisService as unknown as RedisService,
      configService as unknown as ConfigService,
      structuredLogger,
    );
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('emits PII-free audit events on create, affected role change, and affected delete', async () => {
    // 1. create() emits user.created
    await expect(
      service.create({
        username: 'secret_username',
        name: 'Secret Name',
        email: 'secret@example.com',
        password: 'hashed-secret-password',
        role: 'admin',
      } as CreateUserDto),
    ).resolves.toEqual({
      statusCode: HttpStatus.CREATED,
      id: 'created-user-1',
    });

    // 2. patch for non-role does not emit user.role_changed
    mockUpdateAffected(1);
    await service.patch('created-user-1', 'name', 'Other Name');
    await service.patch('created-user-1', 'email', 'other@example.com');
    await service.patch('created-user-1', 'password', 'other-password');

    // 3. patch for role with affected === 0 does not emit user.role_changed
    mockUpdateAffected(0);
    await service.patch('created-user-1', 'role', 'user', 'admin');

    // 4. patch for role with affected > 0 emits user.role_changed (with and without previous_role)
    mockUpdateAffected(1);
    await service.patch('created-user-1', 'role', 'user', 'admin');

    mockUpdateAffected(1);
    await service.patch('created-user-1', 'role', 'admin');

    // 5. remove with affected === 0 does not emit user.deleted
    repository.update.mockResolvedValueOnce({ affected: 0 });
    await service.remove('created-user-1');

    // 6. remove with affected > 0 emits user.deleted
    repository.update.mockResolvedValueOnce({ affected: 1 });
    await service.remove('created-user-1');

    const auditLogs = parsedStdout().filter(
      (entry) => entry.category === 'audit',
    );
    expect(auditLogs).toHaveLength(4);

    expect(auditLogs[0]).toMatchObject({
      level: 'info',
      category: 'audit',
      event: 'user.created',
      outcome: 'success',
      target_user_id: 'created-user-1',
      assigned_role: 'admin',
    });
    expect(auditLogs[1]).toMatchObject({
      level: 'info',
      category: 'audit',
      event: 'user.role_changed',
      outcome: 'success',
      target_user_id: 'created-user-1',
      previous_role: 'admin',
      new_role: 'user',
    });
    expect(auditLogs[2]).toMatchObject({
      level: 'info',
      category: 'audit',
      event: 'user.role_changed',
      outcome: 'success',
      target_user_id: 'created-user-1',
      new_role: 'admin',
    });
    expect(auditLogs[2]).not.toHaveProperty('previous_role');
    expect(auditLogs[3]).toMatchObject({
      level: 'info',
      category: 'audit',
      event: 'user.deleted',
      outcome: 'success',
      target_user_id: 'created-user-1',
    });

    const raw = stdoutChunks.join('');
    for (const forbidden of [
      'secret_username',
      'Secret Name',
      'secret@example.com',
      'hashed-secret-password',
      'Other Name',
      'other@example.com',
      'other-password',
    ]) {
      expect(raw).not.toContain(forbidden);
    }
  });
});
