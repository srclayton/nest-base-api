import { UnauthorizedException } from '@nestjs/common';
import { ExecutionContext } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { FastifyRequest } from 'fastify';
import { AuthGuard } from './auth.guard';
import { UserService } from 'src/user/user.service';

function contextFor(request: unknown): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
}

function requestWith(accessToken: string): FastifyRequest {
  return {
    routeOptions: { url: '/auth/whoIAm' },
    cookies: { accessToken },
    headers: {},
  } as unknown as FastifyRequest;
}

describe('AuthGuard', () => {
  let jwtService: { verifyAsync: jest.Mock };
  let userService: { findAccessById: jest.Mock };
  let guard: AuthGuard;

  beforeEach(() => {
    jwtService = { verifyAsync: jest.fn() };
    userService = { findAccessById: jest.fn() };
    guard = new AuthGuard(
      jwtService as unknown as JwtService,
      userService as unknown as UserService,
    );
  });

  it('passes an active user and sets request.user', async () => {
    const request = requestWith('token');
    jwtService.verifyAsync.mockResolvedValue({ sub: 'user-1' });
    userService.findAccessById.mockResolvedValue({
      id: 'user-1',
      role: 'admin',
      isActive: true,
    });

    await expect(guard.canActivate(contextFor(request))).resolves.toBe(true);

    expect(request.user).toEqual({ id: 'user-1', role: 'admin' });
    expect(userService.findAccessById).toHaveBeenCalledWith('user-1');
  });

  it('rejects an absent user with 401', async () => {
    const request = requestWith('token');
    jwtService.verifyAsync.mockResolvedValue({ sub: 'missing' });
    userService.findAccessById.mockResolvedValue(null);

    await expect(guard.canActivate(contextFor(request))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(request.user).toBeUndefined();
  });

  it('rejects an inactive user with 401', async () => {
    const request = requestWith('token');
    jwtService.verifyAsync.mockResolvedValue({ sub: 'user-2' });
    userService.findAccessById.mockResolvedValue({
      id: 'user-2',
      role: 'user',
      isActive: false,
    });

    await expect(guard.canActivate(contextFor(request))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(request.user).toBeUndefined();
  });
});
