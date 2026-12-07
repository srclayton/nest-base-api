import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { FastifyRequest } from 'fastify';
import { RolesGuard } from './roles.guard';

function contextFor(request: unknown): ExecutionContext {
  return {
    getHandler: () => undefined,
    getClass: () => undefined,
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
}

describe('RolesGuard', () => {
  let reflector: { getAllAndOverride: jest.Mock };
  let guard: RolesGuard;

  beforeEach(() => {
    reflector = { getAllAndOverride: jest.fn() };
    guard = new RolesGuard(reflector as unknown as Reflector);
  });

  it('allows a matching role', () => {
    reflector.getAllAndOverride.mockReturnValue(['admin']);
    const request = { user: { id: 'user-1', role: 'admin' } };

    expect(guard.canActivate(contextFor(request))).toBe(true);
  });

  it('forbids a non-matching role with 403', () => {
    reflector.getAllAndOverride.mockReturnValue(['admin']);
    const request = { user: { id: 'user-1', role: 'user' } };

    expect(() => guard.canActivate(contextFor(request))).toThrow(
      ForbiddenException,
    );
  });

  it('allows a handler without roles metadata', () => {
    reflector.getAllAndOverride.mockReturnValue(undefined);
    const request = { user: { id: 'user-1', role: 'user' } };

    expect(guard.canActivate(contextFor(request))).toBe(true);
  });
});
