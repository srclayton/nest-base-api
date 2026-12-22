import { Injectable } from '@nestjs/common';
import { AsyncLocalStorage } from 'node:async_hooks';

export type Actor =
  | { type: 'anonymous' }
  | { type: 'system'; id: string }
  | { type: 'user'; id: string; role: string; auth_method: 'jwt_cookie' };

export interface RequestContext {
  request_id: string;
  correlation_id: string;
  service: string;
  environment: string;
  origin: string | null;
  ip: string;
  actor: Actor;
}

@Injectable()
export class RequestContextService {
  private readonly storage = new AsyncLocalStorage<RequestContext>();

  runWithContext<T>(context: RequestContext, fn: () => T): T {
    return this.storage.run(context, fn);
  }

  getContext(): RequestContext | undefined {
    return this.storage.getStore();
  }

  setActor(actor: Actor): void {
    const store = this.storage.getStore();
    if (!store) {
      return;
    }
    store.actor = actor;
  }
}
