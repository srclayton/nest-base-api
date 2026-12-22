import { randomUUID } from 'node:crypto';
import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { FastifyReply, FastifyRequest } from 'fastify';
import {
  resolveRequestId,
  stripQueryString,
} from '../interceptors/logging/logging.interceptor';
import {
  RequestContext,
  RequestContextService,
} from './request-context.service';
import { LogLevel } from '../../config/env';
import {
  LogOutcome,
  StructuredLoggerService,
} from './structured-logger.service';

const ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const CRLF_PATTERN = /[\r\n]/;

interface RequestMeta {
  startNs: bigint;
  context: RequestContext;
}

export interface RequestLoggingDefaults {
  service: string;
  environment: string;
}

function resolveSafeRequestId(
  headerValue: string | string[] | undefined,
): string {
  if (typeof headerValue !== 'string' || CRLF_PATTERN.test(headerValue)) {
    return randomUUID();
  }
  return resolveRequestId(headerValue);
}

export function resolveCorrelationId(
  headerValue: string | string[] | undefined,
  fallbackRequestId: string,
): string {
  if (typeof headerValue !== 'string' || CRLF_PATTERN.test(headerValue)) {
    return fallbackRequestId;
  }
  const trimmed = headerValue.trim();
  return ID_PATTERN.test(trimmed) ? trimmed : fallbackRequestId;
}

export function resolveOrigin(
  headerValue: string | string[] | undefined,
): string | null {
  if (typeof headerValue !== 'string') {
    return null;
  }
  const trimmed = headerValue.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function accessLogLevelForStatus(statusCode: number): LogLevel {
  if (statusCode >= 500) {
    return 'error';
  }
  if (statusCode >= 400) {
    return 'warn';
  }
  return 'info';
}

export function registerRequestLoggingHooks(
  app: NestFastifyApplication,
  logger: StructuredLoggerService,
  requestContext: RequestContextService,
  defaults: RequestLoggingDefaults,
): void {
  const fastify = app.getHttpAdapter().getInstance();
  const requestMeta = new WeakMap<FastifyRequest, RequestMeta>();

  fastify.addHook(
    'onRequest',
    (request: FastifyRequest, reply: FastifyReply, done: () => void) => {
      const requestId = resolveSafeRequestId(request.headers['x-request-id']);
      const correlationId = resolveCorrelationId(
        request.headers['x-correlation-id'],
        requestId,
      );
      const origin = resolveOrigin(request.headers.origin);
      const ip = request.ip ?? '';

      const context: RequestContext = {
        request_id: requestId,
        correlation_id: correlationId,
        service: defaults.service,
        environment: defaults.environment,
        origin,
        ip,
        actor: { type: 'anonymous' },
      };

      requestMeta.set(request, {
        startNs: process.hrtime.bigint(),
        context,
      });

      reply.header('x-request-id', requestId);
      reply.header('x-correlation-id', correlationId);

      requestContext.runWithContext(context, done);
    },
  );

  fastify.addHook(
    'onResponse',
    (request: FastifyRequest, reply: FastifyReply, done: () => void) => {
      const meta = requestMeta.get(request);
      const startNs = meta?.startNs;
      const durationMs =
        startNs === undefined
          ? 0
          : Math.max(0, Number(process.hrtime.bigint() - startNs) / 1_000_000);

      const statusCode = reply.statusCode;
      const level = accessLogLevelForStatus(statusCode);
      const outcome: LogOutcome = statusCode >= 400 ? 'failure' : 'success';
      const method = request.method ?? 'UNKNOWN';
      const path = stripQueryString(request.url);
      const ctx = requestContext.getContext() ?? meta?.context;

      const payload: Record<string, unknown> = {
        category: 'operational',
        event: 'http.request',
        outcome,
        method,
        path,
        status_code: statusCode,
        duration_ms: durationMs,
        statusCode,
        durationMs,
      };

      if (ctx) {
        payload.request_id = ctx.request_id;
        payload.correlation_id = ctx.correlation_id;
        payload.origin = ctx.origin;
        payload.ip = ctx.ip;
        payload.actor = ctx.actor;
        payload.requestId = ctx.request_id;
      }

      logger.emit(
        level,
        statusCode >= 400 ? 'HTTP request failed' : 'HTTP request completed',
        'HTTP',
        payload,
      );
      done();
    },
  );
}
