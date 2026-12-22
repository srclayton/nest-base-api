import {
  Actor,
  RequestContext,
  RequestContextService,
} from './request-context.service';

function buildContext(overrides: Partial<RequestContext> = {}): RequestContext {
  return {
    request_id: 'req-1',
    correlation_id: 'corr-1',
    service: 'nest-base-api',
    environment: 'test',
    origin: null,
    ip: '127.0.0.1',
    actor: { type: 'anonymous' },
    ...overrides,
  };
}

describe('RequestContextService', () => {
  it('isolates concurrent contexts and mutates active actor safely', async () => {
    const service = new RequestContextService();

    expect(service.getContext()).toBeUndefined();
    expect(() =>
      service.setActor({ type: 'system', id: 'outside' }),
    ).not.toThrow();
    expect(service.getContext()).toBeUndefined();

    const userActor: Actor = {
      type: 'user',
      id: 'user-1',
      role: 'ADMIN',
      auth_method: 'jwt_cookie',
    };
    const systemActor: Actor = {
      type: 'system',
      id: 'scheduler',
    };

    const delay = (ms: number) =>
      new Promise<void>((resolve) => setTimeout(resolve, ms));

    const [first, second, third] = await Promise.all([
      service.runWithContext(
        buildContext({
          request_id: 'req-a',
          correlation_id: 'corr-a',
          origin: 'https://app.example.com',
          ip: '10.0.0.1',
        }),
        async () => {
          await delay(20);
          service.setActor(userActor);
          await delay(5);
          return { ...service.getContext() };
        },
      ),
      service.runWithContext(
        buildContext({
          request_id: 'req-b',
          correlation_id: 'corr-b',
          ip: '10.0.0.2',
          actor: systemActor,
        }),
        async () => {
          await delay(5);
          return { ...service.getContext() };
        },
      ),
      service.runWithContext(
        buildContext({
          request_id: 'req-c',
          correlation_id: 'corr-c',
          ip: '10.0.0.3',
        }),
        async () => {
          await delay(10);
          return { ...service.getContext() };
        },
      ),
    ]);

    expect(first).toEqual({
      request_id: 'req-a',
      correlation_id: 'corr-a',
      service: 'nest-base-api',
      environment: 'test',
      origin: 'https://app.example.com',
      ip: '10.0.0.1',
      actor: {
        type: 'user',
        id: 'user-1',
        role: 'ADMIN',
        auth_method: 'jwt_cookie',
      },
    });
    expect(Object.keys(first.actor ?? {}).sort()).toEqual([
      'auth_method',
      'id',
      'role',
      'type',
    ]);
    expect(second).toEqual({
      request_id: 'req-b',
      correlation_id: 'corr-b',
      service: 'nest-base-api',
      environment: 'test',
      origin: null,
      ip: '10.0.0.2',
      actor: { type: 'system', id: 'scheduler' },
    });
    expect(third).toEqual({
      request_id: 'req-c',
      correlation_id: 'corr-c',
      service: 'nest-base-api',
      environment: 'test',
      origin: null,
      ip: '10.0.0.3',
      actor: { type: 'anonymous' },
    });

    expect(service.getContext()).toBeUndefined();
  });
});
