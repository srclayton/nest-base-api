import { UnauthorizedException } from '@nestjs/common';
import { ExecutionContext } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { FastifyRequest } from 'fastify';
import {
  RequestContext,
  RequestContextService,
} from 'src/common/logging/request-context.service';
import { AuthGuard } from './auth.guard';
import { UserService } from 'src/user/user.service';

function contextFor(request: unknown): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
}

function requestWith(accessToken?: string): FastifyRequest {
  return {
    routeOptions: { url: '/auth/whoIAm' },
    cookies: accessToken ? { accessToken } : {},
    headers: {},
  } as unknown as FastifyRequest;
}

function makeRequestContext(id: string): RequestContext {
  return {
    request_id: `req-${id}`,
    correlation_id: `corr-${id}`,
    service: 'nest-base-api',
    environment: 'test',
    origin: null,
    ip: '127.0.0.1',
    actor: { type: 'anonymous' },
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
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

  it('isolates concurrent requests and sets PII-minimal actor only on active users', async () => {
    const requestContext = new RequestContextService();
    const setActorSpy = jest.spyOn(requestContext, 'setActor');
    const guardWithContext = new AuthGuard(
      jwtService as unknown as JwtService,
      userService as unknown as UserService,
      requestContext,
    );

    expect(
      Object.prototype.hasOwnProperty.call(guardWithContext, 'request'),
    ).toBe(false);

    const firstVerify = deferred<{ sub: string }>();
    const secondVerify = deferred<{ sub: string }>();
    const firstAccess = deferred<{
      id: string;
      role: string;
      isActive: boolean;
      email: string;
      name: string;
      username: string;
    }>();
    const secondAccess = deferred<{
      id: string;
      role: string;
      isActive: boolean;
      email: string;
      name: string;
      username: string;
    }>();

    jwtService.verifyAsync.mockImplementation((token: string) => {
      if (token === 'token-a') return firstVerify.promise;
      if (token === 'token-b') return secondVerify.promise;
      return Promise.resolve({ sub: token });
    });

    userService.findAccessById.mockImplementation((sub: string) => {
      if (sub === 'user-a') return firstAccess.promise;
      if (sub === 'user-b') return secondAccess.promise;
      if (sub === 'missing') return Promise.resolve(null);
      return Promise.resolve({ id: 'inactive', role: 'user', isActive: false });
    });

    const reqA = requestWith('token-a');
    const reqB = requestWith('token-b');
    const ctxA = makeRequestContext('a');
    const ctxB = makeRequestContext('b');

    const runA = requestContext.runWithContext(ctxA, () =>
      guardWithContext.canActivate(contextFor(reqA)),
    );
    const runB = requestContext.runWithContext(ctxB, () =>
      guardWithContext.canActivate(contextFor(reqB)),
    );

    secondVerify.resolve({ sub: 'user-b' });
    firstVerify.resolve({ sub: 'user-a' });
    secondAccess.resolve({
      id: 'user-b',
      role: 'user',
      isActive: true,
      email: 'b@example.com',
      name: 'User B',
      username: 'userb',
    });
    firstAccess.resolve({
      id: 'user-a',
      role: 'admin',
      isActive: true,
      email: 'a@example.com',
      name: 'User A',
      username: 'usera',
    });

    await expect(Promise.all([runA, runB])).resolves.toEqual([true, true]);

    expect(reqA.user).toEqual({ id: 'user-a', role: 'admin' });
    expect(reqB.user).toEqual({ id: 'user-b', role: 'user' });
    expect(ctxA.actor).toEqual({
      type: 'user',
      id: 'user-a',
      role: 'admin',
      auth_method: 'jwt_cookie',
    });
    expect(ctxB.actor).toEqual({
      type: 'user',
      id: 'user-b',
      role: 'user',
      auth_method: 'jwt_cookie',
    });
    expect(Object.keys(ctxA.actor).sort()).toEqual([
      'auth_method',
      'id',
      'role',
      'type',
    ]);
    expect(Object.keys(ctxB.actor).sort()).toEqual([
      'auth_method',
      'id',
      'role',
      'type',
    ]);

    setActorSpy.mockClear();

    const noTokenCtx = makeRequestContext('no-token');
    await expect(
      requestContext.runWithContext(noTokenCtx, () =>
        guardWithContext.canActivate(contextFor(requestWith())),
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(noTokenCtx.actor).toEqual({ type: 'anonymous' });

    const missingCtx = makeRequestContext('missing');
    await expect(
      requestContext.runWithContext(missingCtx, () =>
        guardWithContext.canActivate(contextFor(requestWith('missing'))),
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(missingCtx.actor).toEqual({ type: 'anonymous' });

    const inactiveCtx = makeRequestContext('inactive');
    await expect(
      requestContext.runWithContext(inactiveCtx, () =>
        guardWithContext.canActivate(contextFor(requestWith('inactive'))),
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(inactiveCtx.actor).toEqual({ type: 'anonymous' });

    expect(setActorSpy).not.toHaveBeenCalled();
  });
});
