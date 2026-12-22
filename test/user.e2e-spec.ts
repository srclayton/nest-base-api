import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { hash } from 'bcrypt';
import * as request from 'supertest';
import { DataSource, Repository } from 'typeorm';
import { User } from '../src/user/entities/user.entity';
import { RateLimitService } from '../src/common/rate-limit/rate-limit.service';
import { createTestApp, resetDatabase, truncate } from './support/database';

const PASSWORD = 'password123';

describe('user authorization (e2e)', () => {
  let app: NestFastifyApplication;
  let dataSource: DataSource;
  let users: Repository<User>;
  let admin: User;
  let alice: User;
  let bob: User;

  beforeAll(async () => {
    dataSource = await resetDatabase();
    users = dataSource.getRepository(User);
    app = await createTestApp();
  });

  afterAll(async () => {
    if (app) await app.close();
    if (dataSource?.isInitialized) await dataSource.destroy();
  });

  beforeEach(async () => {
    await truncate();
    await app.get(RateLimitService).reset();
    admin = await createUser('admin', 'admin@example.com', 'admin');
    alice = await createUser('alice', 'alice@example.com', 'user');
    bob = await createUser('bob', 'bob@example.com', 'user');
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

  it('lets an admin create a user and rejects a duplicate email with 409', async () => {
    const agent = await login('admin');

    await agent
      .post('/user')
      .send({
        username: 'carol',
        name: 'Carol',
        password: PASSWORD,
        email: 'carol@example.com',
        role: 'user',
      })
      .expect(201);

    expect(
      await users.findOne({ where: { username: 'carol' } }),
    ).not.toBeNull();

    await agent
      .post('/user')
      .send({
        username: 'carol-2',
        name: 'Carol Two',
        password: PASSWORD,
        email: 'carol@example.com',
        role: 'user',
      })
      .expect(409);

    expect(await users.count({ where: { email: 'carol@example.com' } })).toBe(
      1,
    );
  });

  it('defaults the role to user when no role is provided', async () => {
    const agent = await login('admin');

    await agent
      .post('/user')
      .send({
        username: 'dave',
        name: 'Dave',
        password: PASSWORD,
        email: 'dave@example.com',
      })
      .expect(201);

    const created = await users.findOne({ where: { username: 'dave' } });
    expect(created?.role).toBe('user');
  });

  it('rejects a create with a role outside the enum domain and creates no user', async () => {
    const agent = await login('admin');

    await agent
      .post('/user')
      .send({
        username: 'dave',
        name: 'Dave',
        password: PASSWORD,
        email: 'dave@example.com',
        role: 'manager',
      })
      .expect(422);

    expect(await users.findOne({ where: { username: 'dave' } })).toBeNull();
  });

  it('forbids a non-admin from creating a user', async () => {
    const agent = await login('alice');

    await agent
      .post('/user')
      .send({
        username: 'mallory',
        name: 'Mallory',
        password: PASSWORD,
        email: 'mallory@example.com',
        role: 'user',
      })
      .expect(403);

    expect(await users.count({ where: { username: 'mallory' } })).toBe(0);
  });

  it('lets an admin change a role, rejects a missing target with 404, and applies a self-demotion on the next request', async () => {
    const agent = await login('admin');

    await agent
      .patch(`/user/${bob.id}`)
      .send({ property: 'role', value: 'admin' })
      .expect(200);

    expect((await users.findOne({ where: { id: bob.id } })).role).toBe('admin');

    await agent
      .patch('/user/3daff1e0-faba-4a39-b937-dde0238b0962')
      .send({ property: 'role', value: 'user' })
      .expect(404);

    await agent
      .patch(`/user/${admin.id}`)
      .send({ property: 'role', value: 'user' })
      .expect(200);

    expect((await users.findOne({ where: { id: admin.id } })).role).toBe(
      'user',
    );

    await agent
      .post('/user')
      .send({
        username: 'mallory',
        name: 'Mallory',
        password: PASSWORD,
        email: 'mallory@example.com',
        role: 'user',
      })
      .expect(403);
  });

  it('forbids a non-admin from changing a role and rejects an unknown property with 422', async () => {
    const agent = await login('alice');

    await agent
      .patch(`/user/${alice.id}`)
      .send({ property: 'role', value: 'admin' })
      .expect(403);

    expect((await users.findOne({ where: { id: alice.id } })).role).toBe(
      'user',
    );

    await agent
      .patch(`/user/${alice.id}`)
      .send({ property: 'status', value: 'disabled' })
      .expect(422);
  });

  it('lets a user update their own name', async () => {
    const agent = await login('alice');

    await agent
      .patch(`/user/${alice.id}`)
      .send({ property: 'name', value: 'Alice Updated' })
      .expect(200);

    expect((await users.findOne({ where: { id: alice.id } })).name).toBe(
      'Alice Updated',
    );
  });

  it('forbids a user from updating another profile', async () => {
    const agent = await login('alice');

    await agent
      .patch(`/user/${bob.id}`)
      .send({ property: 'name', value: 'Hacked' })
      .expect(403);

    expect((await users.findOne({ where: { id: bob.id } })).name).toBe('bob');
  });

  it('lets an admin soft-delete a user', async () => {
    const agent = await login('admin');

    await agent.delete(`/user/${bob.id}`).expect(200);

    const deleted = await users.findOne({ where: { id: bob.id } });
    expect(deleted.isActive).toBe(false);
    expect(deleted.deletedAt).not.toBeNull();
  });

  it('forbids a non-admin from deleting a user', async () => {
    const agent = await login('alice');

    await agent.delete(`/user/${bob.id}`).expect(403);

    expect((await users.findOne({ where: { id: bob.id } })).isActive).toBe(
      true,
    );
  });

  it('lets a user read their own profile', async () => {
    const agent = await login('alice');

    const response = await agent.get(`/user/${alice.id}`).expect(200);

    expect(response.body.data.email).toBe('alice@example.com');
    expect(response.body.data.role).toBe('user');
    expect(response.body.data).not.toHaveProperty('password');
  });

  it('forbids a non-admin from reading another profile', async () => {
    const agent = await login('alice');

    await agent.get(`/user/${bob.id}`).expect(403);
  });

  it('rejects an inactive user on a guarded endpoint with 401', async () => {
    const agent = await login('alice');

    await users.update(alice.id, { isActive: false });

    await agent.get(`/user/${alice.id}`).expect(401);
  });

  it('rejects a token whose user no longer exists with 401', async () => {
    const agent = await login('alice');

    await users.delete(alice.id);

    await agent.get(`/user/${alice.id}`).expect(401);
  });
});
