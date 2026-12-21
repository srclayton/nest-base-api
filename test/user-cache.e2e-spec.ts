import { getRepositoryToken } from '@nestjs/typeorm';
import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { hash } from 'bcrypt';
import Redis from 'ioredis';
import * as request from 'supertest';
import { DataSource, Repository } from 'typeorm';
import { Logger } from '@nestjs/common';
import { RateLimitService } from '../src/common/rate-limit/rate-limit.service';
import { RedisService } from '../src/common/redis/redis.service';
import { User } from '../src/user/entities/user.entity';
import { createTestApp, resetDatabase, truncate } from './support/database';

const PASSWORD = 'password123';

describe('user role cache (e2e)', () => {
  let app: NestFastifyApplication;
  let dataSource: DataSource;
  let users: Repository<User>;
  let redisService: RedisService;
  let redisClient: Redis;
  let admin: User;
  let alice: User;

  beforeAll(async () => {
    dataSource = await resetDatabase();
    users = dataSource.getRepository(User);
    app = await createTestApp();
    redisService = app.get(RedisService);
    const password = process.env.REDIS_PASSWORD?.trim();
    redisClient = new Redis({
      host: process.env.REDIS_HOST,
      port: Number(process.env.REDIS_PORT),
      ...(password ? { password } : {}),
    });
  });

  afterAll(async () => {
    if (redisService) await redisService.deleteByPattern('user:access:*');
    if (redisClient) await redisClient.quit();
    if (app) await app.close();
    if (dataSource?.isInitialized) await dataSource.destroy();
  });

  beforeEach(async () => {
    await truncate();
    await app.get(RateLimitService).reset();
    await redisService.deleteByPattern('user:access:*');
    admin = await createUser('admin', 'admin@example.com', 'admin');
    alice = await createUser('alice', 'alice@example.com', 'user');
  });

  async function createUser(
    username: string,
    email: string,
    role: string,
  ): Promise<User> {
    return users.save(
      users.create({
        username,
        name: username,
        password: await hash(PASSWORD, 10),
        email,
        role,
        isActive: true,
      }),
    );
  }

  type Client = {
    get(url: string): request.Test;
    post(url: string): request.Test;
    patch(url: string): request.Test;
    delete(url: string): request.Test;
  };

  async function login(username: string): Promise<Client> {
    const agent = request.agent(app.getHttpServer());
    const response = await agent
      .post('/auth/login')
      .send({ username, password: PASSWORD })
      .expect(200);
    const cookie = (response.headers['set-cookie'] as unknown as string[])
      .map((value) => value.split(';')[0])
      .join('; ');
    return {
      get: (url) => agent.get(url).set('Cookie', cookie),
      post: (url) => agent.post(url).set('Cookie', cookie),
      patch: (url) => agent.patch(url).set('Cookie', cookie),
      delete: (url) => agent.delete(url).set('Cookie', cookie),
    };
  }

  it('serves cached user access from Redis without querying PostgreSQL', async () => {
    const agent = await login('alice');
    const appUsersRepo = app.get<Repository<User>>(getRepositoryToken(User));
    const findOneSpy = jest.spyOn(appUsersRepo, 'findOne');

    await agent.get(`/user/${alice.id}`).expect(200);
    const missQueries = findOneSpy.mock.calls.filter(
      ([options]) =>
        Array.isArray(options?.select) &&
        options.select.length === 3 &&
        options.select.includes('id') &&
        options.select.includes('role') &&
        options.select.includes('isActive'),
    );
    expect(missQueries).toHaveLength(1);
    const cachedRaw = await redisClient.get(`user:access:${alice.id}`);
    expect(cachedRaw).not.toBeNull();

    findOneSpy.mockClear();
    await agent.get(`/user/${alice.id}`).expect(200);

    const accessQueries = findOneSpy.mock.calls.filter(
      ([options]) =>
        Array.isArray(options?.select) &&
        options.select.length === 3 &&
        options.select.includes('id') &&
        options.select.includes('role') &&
        options.select.includes('isActive'),
    );
    expect(accessQueries).toHaveLength(0);

    findOneSpy.mockRestore();
  });

  it('stores only id, role, and isActive in Redis with TTL', async () => {
    const agent = await login('alice');
    await agent.get(`/user/${alice.id}`).expect(200);

    const key = `user:access:${alice.id}`;
    const raw = await redisClient.get(key);
    expect(raw).not.toBeNull();

    const parsed = JSON.parse(raw as string) as Record<string, unknown>;
    expect(Object.keys(parsed).sort()).toEqual(['id', 'isActive', 'role']);
    expect(parsed).toEqual({
      id: alice.id,
      role: 'user',
      isActive: true,
    });

    const ttl = await redisClient.ttl(key);
    const configuredTtl = Number(process.env.REDIS_ROLE_CACHE_TTL_SECONDS);
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(configuredTtl);
  });

  it('invalidates cached access on role change so demoted admin gets 403', async () => {
    const agent = await login('admin');

    // Warm the cache for admin
    await agent.get(`/user/${admin.id}`).expect(200);
    expect(await redisClient.get(`user:access:${admin.id}`)).not.toBeNull();

    // Non-role patch keeps cached access intact
    await agent
      .patch(`/user/${admin.id}`)
      .send({ property: 'name', value: 'Admin Renamed' })
      .expect(200);
    expect(await redisClient.get(`user:access:${admin.id}`)).not.toBeNull();

    // Role change invalidates cache immediately
    await agent
      .patch(`/user/${admin.id}`)
      .send({ property: 'role', value: 'user' })
      .expect(200);
    expect(await redisClient.get(`user:access:${admin.id}`)).toBeNull();

    // Next admin-only request fails with 403
    await agent
      .post('/user')
      .send({
        username: 'blocked',
        name: 'Blocked User',
        password: PASSWORD,
        email: 'blocked@example.com',
        role: 'user',
      })
      .expect(403);
  });

  it('invalidates cached access on deactivation so next request gets 401', async () => {
    const adminClient = await login('admin');
    const aliceClient = await login('alice');

    // Warm alice's access cache
    await aliceClient.get(`/user/${alice.id}`).expect(200);
    expect(await redisClient.get(`user:access:${alice.id}`)).not.toBeNull();

    // Admin deactivates alice
    await adminClient.delete(`/user/${alice.id}`).expect(200);
    expect(await redisClient.get(`user:access:${alice.id}`)).toBeNull();

    // Next request by alice is rejected with 401
    await aliceClient.get(`/user/${alice.id}`).expect(401);
  });

  it('falls back to PostgreSQL and keeps DB writes working when Redis fails', async () => {
    const errorSpy = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    const adminClient = await login('admin');

    const getSpy = jest
      .spyOn(redisService, 'get')
      .mockRejectedValue(new Error('redis get down'));
    const setSpy = jest
      .spyOn(redisService, 'set')
      .mockRejectedValue(new Error('redis set down'));
    const delSpy = jest
      .spyOn(redisService, 'del')
      .mockRejectedValue(new Error('redis del down'));

    try {
      await adminClient.get(`/user/${admin.id}`).expect(200);

      await adminClient
        .patch(`/user/${alice.id}`)
        .send({ property: 'role', value: 'admin' })
        .expect(200);

      expect((await users.findOne({ where: { id: alice.id } }))?.role).toBe(
        'admin',
      );

      await adminClient.delete(`/user/${alice.id}`).expect(200);
      expect((await users.findOne({ where: { id: alice.id } }))?.isActive).toBe(
        false,
      );
      expect(errorSpy).toHaveBeenCalled();
    } finally {
      getSpy.mockRestore();
      setSpy.mockRestore();
      delSpy.mockRestore();
      errorSpy.mockRestore();
    }
  });
});
