import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { hash } from 'bcrypt';
import * as request from 'supertest';
import { DataSource, Repository } from 'typeorm';
import { User } from '../src/user/entities/user.entity';
import { createTestApp, resetDatabase, truncate } from './support/database';

const PASSWORD = 'password123';

describe('auth whoIAm (e2e)', () => {
  let app: NestFastifyApplication;
  let dataSource: DataSource;
  let users: Repository<User>;
  let admin: User;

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
    admin = await users.save(
      users.create({
        username: 'admin',
        name: 'Admin',
        password: await hash(PASSWORD, 10),
        email: 'admin@example.com',
        role: 'admin',
        isActive: true,
      }),
    );
  });

  it('returns the caller id and role from whoIAm', async () => {
    const agent = request.agent(app.getHttpServer());
    const authentication = await agent
      .post('/auth/login')
      .send({ username: 'admin', password: PASSWORD })
      .expect(200);
    const cookie = (authentication.headers['set-cookie'] as unknown as string[])
      .map((value) => value.split(';')[0])
      .join('; ');

    const response = await agent
      .post('/auth/whoIAm')
      .set('Cookie', cookie)
      .send({})
      .expect(200);

    expect(response.body).toEqual({
      statusCode: 200,
      message: { id: admin.id, role: 'admin' },
    });
  });

  it('records lastLoginAt on a successful login', async () => {
    const agent = request.agent(app.getHttpServer());
    await agent
      .post('/auth/login')
      .send({ username: 'admin', password: PASSWORD })
      .expect(200);

    const user = await users.findOne({ where: { username: 'admin' } });
    expect(user?.lastLoginAt).not.toBeNull();
  });

  it('leaves lastLoginAt unchanged on a failed login', async () => {
    const agent = request.agent(app.getHttpServer());
    await agent
      .post('/auth/login')
      .send({ username: 'admin', password: PASSWORD })
      .expect(200);

    const before = await users.findOne({ where: { username: 'admin' } });
    expect(before?.lastLoginAt).not.toBeNull();

    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ username: 'admin', password: 'wrong-password' })
      .expect(403);

    const after = await users.findOne({ where: { username: 'admin' } });
    expect(after?.lastLoginAt).toEqual(before?.lastLoginAt);
  });
});
