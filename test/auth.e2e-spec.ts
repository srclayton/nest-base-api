import { HttpStatus, Logger } from '@nestjs/common';
import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { compare, hash } from 'bcrypt';
import * as request from 'supertest';
import { DataSource, Repository } from 'typeorm';
import { EmailService } from '../src/email/email.service';
import { RateLimitService } from '../src/common/rate-limit/rate-limit.service';
import { OneTimePassword } from '../src/user/entities/one-time-password.entity';
import { User } from '../src/user/entities/user.entity';
import { createTestApp, resetDatabase, truncate } from './support/database';

const PASSWORD = 'password123';
const GENERIC_FORGOT_BODY = {
  statusCode: 202,
  message: 'If the account exists, a temporary password has been sent.',
};
const INVALID_CREDENTIALS_BODY = {
  statusCode: 401,
  error: 'Unauthorized',
  message: 'Invalid credentials',
};

describe('auth (e2e)', () => {
  let app: NestFastifyApplication;
  let dataSource: DataSource;
  let users: Repository<User>;
  let otps: Repository<OneTimePassword>;
  let emailService: EmailService;
  let sendEmailSpy: jest.SpyInstance;
  let admin: User;

  beforeAll(async () => {
    dataSource = await resetDatabase();
    users = dataSource.getRepository(User);
    otps = dataSource.getRepository(OneTimePassword);
    app = await createTestApp();
    emailService = app.get(EmailService);
  });

  afterAll(async () => {
    if (app) await app.close();
    if (dataSource?.isInitialized) await dataSource.destroy();
  });

  beforeEach(async () => {
    await truncate();
    await app.get(RateLimitService).reset();
    jest.restoreAllMocks();
    sendEmailSpy = jest
      .spyOn(emailService, 'sendEmail')
      .mockResolvedValue({ statusCode: HttpStatus.CREATED, messageId: 'm1' });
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

  async function loginAs(username: string, password: string): Promise<string> {
    const authentication = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ username, password })
      .expect(200);
    return (authentication.headers['set-cookie'] as unknown as string[])
      .map((value) => value.split(';')[0])
      .join('; ');
  }

  it('returns the caller id and role from whoIAm', async () => {
    const cookie = await loginAs('admin', PASSWORD);

    const response = await request(app.getHttpServer())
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
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ username: 'admin', password: PASSWORD })
      .expect(200);

    const user = await users.findOne({ where: { username: 'admin' } });
    expect(user?.lastLoginAt).not.toBeNull();
  });

  it('leaves lastLoginAt unchanged on a failed login', async () => {
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ username: 'admin', password: PASSWORD })
      .expect(200);

    const before = await users.findOne({ where: { username: 'admin' } });
    expect(before?.lastLoginAt).not.toBeNull();

    const response = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ username: 'admin', password: 'wrong-password' })
      .expect(401);

    expect(response.body).toEqual(INVALID_CREDENTIALS_BODY);
    const after = await users.findOne({ where: { username: 'admin' } });
    expect(after?.lastLoginAt).toEqual(before?.lastLoginAt);
  });

  it('returns 401 Invalid credentials for an unknown username', async () => {
    const response = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ username: 'missing-user', password: PASSWORD })
      .expect(401);

    expect(response.body).toEqual(INVALID_CREDENTIALS_BODY);
  });

  it('returns 401 Invalid credentials for an inactive user without updating lastLoginAt', async () => {
    const inactive = await users.save(
      users.create({
        username: 'inactive',
        name: 'Inactive',
        password: await hash(PASSWORD, 10),
        email: 'inactive@example.com',
        role: 'user',
        isActive: false,
      }),
    );

    const response = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ username: 'inactive', password: PASSWORD })
      .expect(401);

    expect(response.body).toEqual(INVALID_CREDENTIALS_BODY);
    const reloaded = await users.findOne({ where: { id: inactive.id } });
    expect(reloaded?.lastLoginAt).toBeNull();
  });

  it('returns generic 202 without IDs for an existing active user', async () => {
    const response = await request(app.getHttpServer())
      .post('/auth/forgotPassword')
      .send({ property: 'email', value: admin.email })
      .expect(202);

    expect(response.body).toEqual(GENERIC_FORGOT_BODY);
    expect(response.body.message).not.toHaveProperty('oneTimePasswordId');
    expect(response.body.message).not.toHaveProperty('emailId');
    expect(sendEmailSpy).toHaveBeenCalledTimes(1);
    expect(await otps.count({ where: { user: { id: admin.id } } })).toBe(1);
  });

  it('returns generic 202 without creating OTP or sending email for a missing user', async () => {
    const response = await request(app.getHttpServer())
      .post('/auth/forgotPassword')
      .send({ property: 'email', value: 'nobody@example.com' })
      .expect(202);

    expect(response.body).toEqual(GENERIC_FORGOT_BODY);
    expect(sendEmailSpy).not.toHaveBeenCalled();
    expect(await otps.count()).toBe(0);
  });

  it('returns generic 202 without creating OTP or sending email for an inactive user', async () => {
    await users.save(
      users.create({
        username: 'inactive-fp',
        name: 'Inactive FP',
        password: await hash(PASSWORD, 10),
        email: 'inactive-fp@example.com',
        role: 'user',
        isActive: false,
      }),
    );

    const response = await request(app.getHttpServer())
      .post('/auth/forgotPassword')
      .send({ property: 'email', value: 'inactive-fp@example.com' })
      .expect(202);

    expect(response.body).toEqual(GENERIC_FORGOT_BODY);
    expect(sendEmailSpy).not.toHaveBeenCalled();
    expect(await otps.count()).toBe(0);
  });

  it('deactivates an existing OTP and creates a fresh one on forgotPassword', async () => {
    const previous = await otps.save(
      otps.create({
        user: admin,
        password: await hash('oldOtp1234', 10),
        isActive: true,
        expiresAt: new Date(Date.now() - 60_000),
      }),
    );

    const response = await request(app.getHttpServer())
      .post('/auth/forgotPassword')
      .send({ property: 'email', value: admin.email })
      .expect(202);

    expect(response.body).toEqual(GENERIC_FORGOT_BODY);
    const oldReloaded = await otps.findOne({ where: { id: previous.id } });
    expect(oldReloaded?.isActive).toBe(false);
    expect(oldReloaded?.deletedAt).not.toBeNull();

    const activeOtps = await otps.find({
      where: { user: { id: admin.id }, isActive: true },
    });
    expect(activeOtps).toHaveLength(1);
    expect(activeOtps[0].id).not.toBe(previous.id);
    expect(new Date(activeOtps[0].expiresAt).getTime()).toBeGreaterThan(
      Date.now(),
    );
  });

  it('keeps returning 404 on changePassword when password is wrong and no OTP exists', async () => {
    const cookie = await loginAs('admin', PASSWORD);

    await request(app.getHttpServer())
      .post('/auth/changePassword')
      .set('Cookie', cookie)
      .send({ password: 'wrongPassword1', newPassword: 'newPassword123' })
      .expect(404);
  });

  it('returns generic 202 when sending the OTP email fails', async () => {
    const errorSpy = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    sendEmailSpy.mockRejectedValueOnce(new Error('smtp down'));

    const response = await request(app.getHttpServer())
      .post('/auth/forgotPassword')
      .send({ property: 'username', value: admin.username })
      .expect(202);

    expect(response.body).toEqual(GENERIC_FORGOT_BODY);
    expect(errorSpy).toHaveBeenCalled();
  });

  it('persists OTP expiresAt using OTP_TTL_MINUTES', async () => {
    const ttlMinutes = Number.parseInt(process.env.OTP_TTL_MINUTES || '', 10);
    const before = Date.now();

    await request(app.getHttpServer())
      .post('/auth/forgotPassword')
      .send({ property: 'email', value: admin.email })
      .expect(202);

    const after = Date.now();
    const otp = await otps.findOne({
      where: { user: { id: admin.id }, isActive: true },
    });
    expect(otp).not.toBeNull();
    const expectedMin = before + ttlMinutes * 60_000 - 1000;
    const expectedMax = after + ttlMinutes * 60_000 + 1000;
    const actual = new Date(otp!.expiresAt).getTime();
    expect(actual).toBeGreaterThanOrEqual(expectedMin);
    expect(actual).toBeLessThanOrEqual(expectedMax);
  });

  it('rejects an expired OTP on login with 401', async () => {
    const plainOtp = 'tempOtp123';
    await otps.save(
      otps.create({
        user: admin,
        password: await hash(plainOtp, 10),
        isActive: true,
        expiresAt: new Date(Date.now() - 60_000),
      }),
    );

    const response = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ username: admin.username, password: plainOtp })
      .expect(401);

    expect(response.body).toEqual(INVALID_CREDENTIALS_BODY);
  });

  it('rejects an expired OTP on changePassword with 401 and keeps password unchanged', async () => {
    const cookie = await loginAs('admin', PASSWORD);
    const plainOtp = 'expiredOtp1';
    await otps.save(
      otps.create({
        user: admin,
        password: await hash(plainOtp, 10),
        isActive: true,
        expiresAt: new Date(Date.now() - 60_000),
      }),
    );

    const response = await request(app.getHttpServer())
      .post('/auth/changePassword')
      .set('Cookie', cookie)
      .send({ password: plainOtp, newPassword: 'newPassword123' })
      .expect(401);

    expect(response.body).toEqual(INVALID_CREDENTIALS_BODY);
    const reloaded = await users.findOne({ where: { id: admin.id } });
    expect(await compare(PASSWORD, reloaded!.password)).toBe(true);
  });

  it('logs in with valid OTP, keeps it active, and deletes it on changePassword', async () => {
    const plainOtp = 'validOtp123';
    await otps.save(
      otps.create({
        user: admin,
        password: await hash(plainOtp, 10),
        isActive: true,
        expiresAt: new Date(Date.now() + 10 * 60_000),
      }),
    );

    const loginRes = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ username: admin.username, password: plainOtp })
      .expect(200);

    expect(loginRes.body).toEqual({ statusCode: 200, otp: true });
    const cookie = (loginRes.headers['set-cookie'] as unknown as string[])
      .map((value) => value.split(';')[0])
      .join('; ');

    const activeAfterLogin = await otps.findOne({
      where: { user: { id: admin.id }, isActive: true },
    });
    expect(activeAfterLogin).not.toBeNull();

    await request(app.getHttpServer())
      .post('/auth/changePassword')
      .set('Cookie', cookie)
      .send({ password: plainOtp, newPassword: 'newPassword123' })
      .expect(200);

    const activeAfterChange = await otps.findOne({
      where: { user: { id: admin.id }, isActive: true },
    });
    expect(activeAfterChange).toBeNull();

    const reloaded = await users.findOne({ where: { id: admin.id } });
    expect(await compare('newPassword123', reloaded!.password)).toBe(true);
  });
});
