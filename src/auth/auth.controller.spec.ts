import { HttpStatus, Logger } from '@nestjs/common';
import { FastifyReply, FastifyRequest } from 'fastify';
import { RequestContextService } from 'src/common/logging/request-context.service';
import { StructuredLoggerService } from 'src/common/logging/structured-logger.service';
import { EmailService } from 'src/email/email.service';
import { UserService } from 'src/user/user.service';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { ForgotPasswordAuthDto } from './dto/forgot-password-auth.dto';

interface ParsedLog {
  [key: string]: unknown;
}

function parseJsonLines(chunks: string[]): ParsedLog[] {
  return chunks
    .join('')
    .split('\n')
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line) as ParsedLog);
}

function createReply(): {
  reply: FastifyReply;
  status: jest.Mock;
  send: jest.Mock;
} {
  const send = jest.fn().mockImplementation((body: unknown) => body);
  const status = jest.fn().mockReturnValue({ send });
  return {
    reply: { status } as unknown as FastifyReply,
    status,
    send,
  };
}

describe('AuthController audit', () => {
  let stdoutChunks: string[];
  let stderrChunks: string[];
  let contextService: RequestContextService;
  let structuredLogger: StructuredLoggerService;
  let authService: Record<string, jest.Mock>;
  let emailService: Record<string, jest.Mock>;
  let userService: Record<string, jest.Mock>;
  let controller: AuthController;

  beforeEach(() => {
    stdoutChunks = [];
    stderrChunks = [];
    jest
      .spyOn(process.stdout, 'write')
      .mockImplementation((chunk: string | Uint8Array) => {
        stdoutChunks.push(String(chunk));
        return true;
      });
    jest
      .spyOn(process.stderr, 'write')
      .mockImplementation((chunk: string | Uint8Array) => {
        stderrChunks.push(String(chunk));
        return true;
      });

    contextService = new RequestContextService();
    structuredLogger = new StructuredLoggerService('info', contextService, {
      service: 'nest-base-api',
      environment: 'test',
    });

    authService = {
      findUser: jest.fn(),
      comparePassword: jest.fn(),
      findTemporaryPassword: jest.fn(),
      generateAccessToken: jest.fn().mockResolvedValue('secret-access-token'),
      generateRefreshToken: jest.fn().mockResolvedValue('secret-refresh-token'),
      setTokensInCookie: jest.fn(),
      isValidForgotPasswordDto: jest.fn().mockReturnValue(true),
      findUserForForgotPassword: jest.fn(),
      deactivateActiveTemporaryPasswords: jest
        .fn()
        .mockResolvedValue(undefined),
      generateOTP: jest.fn().mockResolvedValue('998877'),
      hashPassword: jest.fn().mockResolvedValue('hashed-secret-value'),
      createTemporaryPassword: jest
        .fn()
        .mockResolvedValue({ statusCode: HttpStatus.CREATED }),
      deleteTemporaryPassword: jest
        .fn()
        .mockResolvedValue({ statusCode: HttpStatus.NO_CONTENT }),
      changePassword: jest
        .fn()
        .mockResolvedValue({ statusCode: HttpStatus.OK }),
    };

    emailService = {
      sendEmail: jest
        .fn()
        .mockResolvedValue({ statusCode: HttpStatus.CREATED, messageId: 'm1' }),
    };

    userService = {
      touchLastLogin: jest.fn().mockResolvedValue(undefined),
    };

    controller = new AuthController(
      authService as unknown as AuthService,
      emailService as unknown as EmailService,
      userService as unknown as UserService,
      structuredLogger,
    );
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  function allLogs(): ParsedLog[] {
    return [...parseJsonLines(stdoutChunks), ...parseJsonLines(stderrChunks)];
  }

  function rawOutput(): string {
    return stdoutChunks.join('') + stderrChunks.join('');
  }

  it('emits PII-free audit events for login, forgotPassword, and changePassword', async () => {
    const activeUser = {
      id: 'user-uuid-1',
      username: 'alice_secret',
      name: 'Alice Secret',
      email: 'alice@example.com',
      password: 'hashed-password-value',
      role: 'user',
      isActive: true,
    };

    // 1. Login success (password)
    authService.findUser.mockResolvedValueOnce(activeUser);
    authService.comparePassword.mockResolvedValueOnce(true);
    const loginPasswordRes = createReply();
    await controller.login(
      { username: 'alice_secret', password: 'plain-password-1' },
      loginPasswordRes.reply,
    );
    expect(loginPasswordRes.status).toHaveBeenCalledWith(HttpStatus.OK);

    // 2. Login success (otp)
    authService.findUser.mockResolvedValueOnce(activeUser);
    authService.comparePassword.mockResolvedValueOnce(false);
    authService.findTemporaryPassword.mockResolvedValueOnce({
      statusCode: HttpStatus.OK,
      message: 'hashed-otp-value',
    });
    authService.comparePassword.mockResolvedValueOnce(true);
    const loginOtpRes = createReply();
    await controller.login(
      { username: 'alice_secret', password: 'plain-otp-998877' },
      loginOtpRes.reply,
    );
    expect(loginOtpRes.status).toHaveBeenCalledWith(HttpStatus.OK);

    // 3. Login failure (all 4 branches emit identical enumeration-safe entry)
    // Branch a: absent user
    authService.findUser.mockResolvedValueOnce(null);
    await controller.login(
      { username: 'ghost_user', password: 'plain-password-2' },
      createReply().reply,
    );

    // Branch b: inactive user
    authService.findUser.mockResolvedValueOnce({
      ...activeUser,
      isActive: false,
    });
    await controller.login(
      { username: 'alice_secret', password: 'plain-password-3' },
      createReply().reply,
    );

    // Branch c: wrong password and no active OTP
    authService.findUser.mockResolvedValueOnce(activeUser);
    authService.comparePassword.mockResolvedValueOnce(false);
    authService.findTemporaryPassword.mockResolvedValueOnce({
      statusCode: HttpStatus.NOT_FOUND,
    });
    await controller.login(
      { username: 'alice_secret', password: 'plain-password-4' },
      createReply().reply,
    );

    // Branch d: wrong password and invalid OTP
    authService.findUser.mockResolvedValueOnce(activeUser);
    authService.comparePassword.mockResolvedValueOnce(false);
    authService.findTemporaryPassword.mockResolvedValueOnce({
      statusCode: HttpStatus.OK,
      message: 'hashed-otp-value',
    });
    authService.comparePassword.mockResolvedValueOnce(false);
    await controller.login(
      { username: 'alice_secret', password: 'wrong-otp-value' },
      createReply().reply,
    );

    // 4. forgotPassword (absent, inactive, active)
    authService.findUserForForgotPassword.mockResolvedValueOnce(null);
    await controller.forgotPassword(createReply().reply, {
      property: 'email',
      value: 'absent@example.com',
    } as ForgotPasswordAuthDto);

    authService.findUserForForgotPassword.mockResolvedValueOnce({
      ...activeUser,
      isActive: false,
    });
    await controller.forgotPassword(createReply().reply, {
      property: 'email',
      value: 'alice@example.com',
    } as ForgotPasswordAuthDto);

    authService.findUserForForgotPassword.mockResolvedValueOnce(activeUser);
    await controller.forgotPassword(createReply().reply, {
      property: 'email',
      value: 'alice@example.com',
    } as ForgotPasswordAuthDto);

    // 5. changePassword success (password) inside active ALS context
    await contextService.runWithContext(
      {
        request_id: 'req-chg-1',
        correlation_id: 'corr-chg-1',
        service: 'nest-base-api',
        environment: 'test',
        origin: null,
        ip: '127.0.0.1',
        actor: {
          type: 'user',
          id: 'user-uuid-1',
          role: 'user',
          auth_method: 'jwt_cookie',
        },
      },
      async () => {
        authService.findUser.mockResolvedValueOnce(activeUser);
        authService.comparePassword.mockResolvedValueOnce(true);
        const res = createReply();
        await controller.changePassword(
          { user: { id: 'user-uuid-1', role: 'user' } } as FastifyRequest,
          res.reply,
          { password: 'old-password-1', newPassword: 'new-password-1' },
        );
        expect(res.status).toHaveBeenCalledWith(HttpStatus.OK);
      },
    );

    // 6. changePassword success (otp)
    authService.findUser.mockResolvedValueOnce(activeUser);
    authService.comparePassword.mockResolvedValueOnce(false);
    authService.findTemporaryPassword.mockResolvedValueOnce({
      statusCode: HttpStatus.OK,
      message: 'hashed-otp-value',
    });
    authService.comparePassword.mockResolvedValueOnce(true);
    const changeOtpRes = createReply();
    await controller.changePassword(
      { user: { id: 'user-uuid-1', role: 'user' } } as FastifyRequest,
      changeOtpRes.reply,
      { password: 'otp-password-1', newPassword: 'new-password-2' },
    );
    expect(changeOtpRes.status).toHaveBeenCalledWith(HttpStatus.OK);

    const auditLogs = allLogs().filter((entry) => entry.category === 'audit');
    const loginSuccesses = auditLogs.filter(
      (entry) => entry.event === 'auth.login' && entry.outcome === 'success',
    );
    expect(loginSuccesses).toHaveLength(2);
    expect(loginSuccesses[0]).toMatchObject({
      level: 'info',
      category: 'audit',
      event: 'auth.login',
      outcome: 'success',
      target_user_id: 'user-uuid-1',
      auth_method: 'password',
    });
    expect(loginSuccesses[1]).toMatchObject({
      level: 'info',
      category: 'audit',
      event: 'auth.login',
      outcome: 'success',
      target_user_id: 'user-uuid-1',
      auth_method: 'otp',
    });

    const loginFailures = auditLogs.filter(
      (entry) => entry.event === 'auth.login' && entry.outcome === 'failure',
    );
    expect(loginFailures).toHaveLength(4);
    for (const entry of loginFailures) {
      expect(entry).toMatchObject({
        level: 'warn',
        category: 'audit',
        event: 'auth.login',
        outcome: 'failure',
        reason: 'invalid_credentials',
      });
      expect(entry).not.toHaveProperty('target_user_id');
      expect(entry).not.toHaveProperty('auth_method');
    }

    const forgotEvents = auditLogs.filter(
      (entry) => entry.event === 'auth.forgot_password_requested',
    );
    expect(forgotEvents).toHaveLength(3);
    for (const entry of forgotEvents) {
      expect(entry).toMatchObject({
        level: 'info',
        category: 'audit',
        event: 'auth.forgot_password_requested',
        outcome: 'success',
      });
      expect(entry).not.toHaveProperty('target_user_id');
      expect(entry).not.toHaveProperty('value');
      expect(entry).not.toHaveProperty('email');
      expect(entry).not.toHaveProperty('username');
    }

    const passwordChanges = auditLogs.filter(
      (entry) => entry.event === 'auth.password_changed',
    );
    expect(passwordChanges).toHaveLength(2);
    expect(passwordChanges[0]).toMatchObject({
      level: 'info',
      category: 'audit',
      event: 'auth.password_changed',
      outcome: 'success',
      target_user_id: 'user-uuid-1',
      auth_method: 'password',
      actor: {
        type: 'user',
        id: 'user-uuid-1',
        role: 'user',
        auth_method: 'jwt_cookie',
      },
    });
    expect(passwordChanges[1]).toMatchObject({
      level: 'info',
      category: 'audit',
      event: 'auth.password_changed',
      outcome: 'success',
      target_user_id: 'user-uuid-1',
      auth_method: 'otp',
    });

    const combined = rawOutput();
    for (const forbidden of [
      'alice_secret',
      'ghost_user',
      'Alice Secret',
      'alice@example.com',
      'absent@example.com',
      'plain-password-1',
      'plain-password-2',
      'plain-password-3',
      'plain-password-4',
      'plain-otp-998877',
      'wrong-otp-value',
      '998877',
      'old-password-1',
      'new-password-1',
      'otp-password-1',
      'new-password-2',
      'secret-access-token',
      'secret-refresh-token',
      'hashed-password-value',
      'hashed-otp-value',
      'hashed-secret-value',
    ]) {
      expect(combined).not.toContain(forbidden);
    }
  });

  it('emits auth.forgot_password_requested even when OTP persistence fails', async () => {
    const loggerSpy = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    authService.findUserForForgotPassword.mockResolvedValueOnce({
      id: 'user-uuid-2',
      username: 'bob_user',
      name: 'Bob',
      email: 'bob@example.com',
      isActive: true,
    });
    authService.createTemporaryPassword.mockResolvedValueOnce({
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
    });

    const res = createReply();
    await controller.forgotPassword(res.reply, {
      property: 'email',
      value: 'bob@example.com',
    } as ForgotPasswordAuthDto);

    expect(res.status).toHaveBeenCalledWith(HttpStatus.ACCEPTED);
    const forgotEvents = allLogs().filter(
      (entry) =>
        entry.category === 'audit' &&
        entry.event === 'auth.forgot_password_requested',
    );
    expect(forgotEvents).toHaveLength(1);
    expect(forgotEvents[0]).toMatchObject({
      category: 'audit',
      event: 'auth.forgot_password_requested',
      outcome: 'success',
    });
    expect(rawOutput()).not.toContain('bob@example.com');
    loggerSpy.mockRestore();
  });
});
