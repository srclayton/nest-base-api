import { HttpStatus } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Repository } from 'typeorm';
import { OneTimePassword } from 'src/user/entities/one-time-password.entity';
import { User } from 'src/user/entities/user.entity';
import { UserService } from 'src/user/user.service';
import { ForgotPasswordAuthDto } from './dto/forgot-password-auth.dto';
import { AuthService } from './auth.service';

describe('AuthService OTP expiry and lookup', () => {
  const user = { id: 'user-1', email: 'alice@example.com' } as User;

  function makeService(ttlMinutes = 15) {
    const userService = {
      findByColumn: jest.fn(),
    } as unknown as jest.Mocked<UserService>;
    const otpRepository = {
      create: jest.fn((input) => ({ id: 'otp-1', ...input })),
      save: jest.fn(async (input) => input),
      findOne: jest.fn(),
      update: jest.fn(async () => ({ affected: 1 })),
    } as unknown as jest.Mocked<Repository<OneTimePassword>>;
    const jwtService = {} as JwtService;
    const configService = {
      getOrThrow: jest.fn((key: string) => {
        if (key === 'OTP_TTL_MINUTES') return ttlMinutes;
        throw new Error(`Unexpected key: ${key}`);
      }),
    } as unknown as ConfigService;

    return {
      service: new AuthService(
        userService,
        otpRepository,
        jwtService,
        configService,
      ),
      userService,
      otpRepository,
    };
  }

  afterEach(() => {
    jest.useRealTimers();
  });

  it('sets expiresAt to OTP_TTL_MINUTES minutes after creation', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-12-21T12:00:00.000Z'));
    const { service, otpRepository } = makeService(20);

    await service.createTemporaryPassword({ ...user, password: 'hashed' });

    const created = otpRepository.create.mock.calls[0][0] as {
      expiresAt: Date;
    };
    expect(created.expiresAt.toISOString()).toBe('2026-12-21T12:20:00.000Z');
  });

  it('rejects an OTP whose expiresAt equals or precedes now', async () => {
    jest.useFakeTimers();
    const now = new Date('2026-12-21T12:00:00.000Z');
    jest.setSystemTime(now);
    const { service, otpRepository } = makeService();

    otpRepository.findOne.mockResolvedValueOnce({
      id: 'otp-1',
      password: 'hash',
      expiresAt: now,
    } as OneTimePassword);
    await expect(service.findTemporaryPassword(user)).resolves.toEqual({
      statusCode: HttpStatus.GONE,
    });

    otpRepository.findOne.mockResolvedValueOnce({
      id: 'otp-2',
      password: 'hash',
      expiresAt: new Date(now.getTime() - 1000),
    } as OneTimePassword);
    await expect(service.findTemporaryPassword(user)).resolves.toEqual({
      statusCode: HttpStatus.GONE,
    });

    otpRepository.findOne.mockResolvedValueOnce(null);
    await expect(service.findTemporaryPassword(user)).resolves.toEqual({
      statusCode: HttpStatus.NOT_FOUND,
    });
  });

  it('returns an active OTP whose expiresAt is in the future', async () => {
    jest.useFakeTimers();
    const now = new Date('2026-12-21T12:00:00.000Z');
    jest.setSystemTime(now);
    const { service, otpRepository } = makeService();

    otpRepository.findOne.mockResolvedValueOnce({
      id: 'otp-3',
      password: 'hash',
      expiresAt: new Date(now.getTime() + 1000),
    } as OneTimePassword);

    await expect(service.findTemporaryPassword(user)).resolves.toEqual({
      statusCode: HttpStatus.OK,
      message: 'hash',
    });
  });

  it('looks up forgotPassword users strictly by the requested property and value', async () => {
    const { service, userService } = makeService();
    userService.findByColumn.mockResolvedValueOnce(user);

    const found = await service.findUserForForgotPassword({
      property: 'email',
      value: 'alice@example.com',
    } as ForgotPasswordAuthDto);

    expect(found).toBe(user);
    expect(userService.findByColumn).toHaveBeenCalledWith(
      'email',
      'alice@example.com',
      ['id', 'email', 'isActive'],
    );
  });
});
