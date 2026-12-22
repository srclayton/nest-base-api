import { Injectable, LoggerService, Optional } from '@nestjs/common';
import { LogLevel } from '../../config/env';
import { RequestContextService } from './request-context.service';

export type LogCategory = 'operational' | 'audit' | 'business';
export type LogOutcome = 'success' | 'failure';
export type EffectiveLogLevel = LogLevel | 'fatal';

export interface StructuredLoggerDefaults {
  service?: string;
  environment?: string;
}

const REDACTED = '[REDACTED]';
const CIRCULAR = '[Circular]';

const LEVEL_ORDER: Record<EffectiveLogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
  fatal: 50,
};

export const SENSITIVE_KEYS = new Set([
  'password',
  'newpassword',
  'authorization',
  'cookie',
  'set-cookie',
  'accesstoken',
  'refreshtoken',
  'access_token',
  'refresh_token',
  'otp',
  'token',
  'secret',
  'apikey',
  'x-api-key',
  'sessionid',
  'email',
  'cpf',
  'cnpj',
]);

const RESERVED_KEYS = new Set([
  'timestamp',
  'level',
  'context',
  'message',
  'service',
  'environment',
]);

export function redactSensitive(
  value: unknown,
  seen: WeakSet<object> = new WeakSet(),
): unknown {
  if (value === null || typeof value !== 'object') {
    return value;
  }

  if (seen.has(value)) {
    return CIRCULAR;
  }

  seen.add(value);
  try {
    if (value instanceof Date) {
      return value.toISOString();
    }

    if (value instanceof Error) {
      const errorRecord: Record<string, unknown> = {
        name: value.name,
        message: value.message,
        stack: value.stack,
      };
      for (const [key, propValue] of Object.entries(value)) {
        errorRecord[key] = SENSITIVE_KEYS.has(key.toLowerCase())
          ? REDACTED
          : redactSensitive(propValue, seen);
      }
      return errorRecord;
    }

    if (Array.isArray(value)) {
      return value.map((item) => redactSensitive(item, seen));
    }

    const sanitized: Record<string, unknown> = {};
    for (const [key, propValue] of Object.entries(value)) {
      sanitized[key] = SENSITIVE_KEYS.has(key.toLowerCase())
        ? REDACTED
        : redactSensitive(propValue, seen);
    }
    return sanitized;
  } finally {
    seen.delete(value);
  }
}

export function normalizeContextAndMeta(optionalParams: unknown[]): {
  context?: string;
  meta?: Record<string, unknown>;
} {
  let context: string | undefined;
  const meta: Record<string, unknown> = {};
  const strings: string[] = [];

  for (const param of optionalParams) {
    if (typeof param === 'string') {
      strings.push(param);
    } else if (param instanceof Error) {
      meta.error = param;
    } else if (
      param !== null &&
      typeof param === 'object' &&
      !Array.isArray(param)
    ) {
      Object.assign(meta, param);
    } else if (param !== undefined) {
      meta.detail = param;
    }
  }

  if (strings.length === 1) {
    context = strings[0];
  } else if (strings.length >= 2) {
    meta.stack = strings[0];
    context = strings[strings.length - 1];
  }

  return {
    context,
    meta: Object.keys(meta).length > 0 ? meta : undefined,
  };
}

@Injectable()
export class StructuredLoggerService implements LoggerService {
  private readonly defaultService: string;
  private readonly defaultEnvironment: string;

  constructor(
    private readonly level: LogLevel = 'info',
    @Optional() private readonly contextService?: RequestContextService,
    defaults?: StructuredLoggerDefaults,
  ) {
    this.defaultService = defaults?.service ?? 'unknown';
    this.defaultEnvironment = defaults?.environment ?? 'unknown';
  }

  emit(
    level: EffectiveLogLevel,
    message: unknown,
    context?: string,
    meta?: Record<string, unknown>,
  ): void {
    if (LEVEL_ORDER[level] < LEVEL_ORDER[this.level]) {
      return;
    }

    const activeContext = this.contextService?.getContext();
    const entry: Record<string, unknown> = {
      timestamp: new Date().toISOString(),
      level,
      service: activeContext?.service ?? this.defaultService,
      environment: activeContext?.environment ?? this.defaultEnvironment,
      category: 'operational' as LogCategory,
      context: context ?? 'Application',
      message: redactSensitive(message),
    };

    if (meta) {
      const sanitizedMeta = redactSensitive(meta) as Record<string, unknown>;
      for (const [key, value] of Object.entries(sanitizedMeta)) {
        if (!RESERVED_KEYS.has(key)) {
          entry[key] = value;
        }
      }
    }

    if (activeContext) {
      entry.request_id = activeContext.request_id;
      entry.correlation_id = activeContext.correlation_id;
      entry.origin = activeContext.origin;
      entry.ip = activeContext.ip;
      entry.actor = activeContext.actor;
    }

    const line = `${JSON.stringify(entry, (_key, val) =>
      typeof val === 'bigint' ? val.toString() : val,
    )}\n`;
    if (level === 'warn' || level === 'error' || level === 'fatal') {
      process.stderr.write(line);
    } else {
      process.stdout.write(line);
    }
  }

  audit(
    event: string,
    outcome: LogOutcome,
    context: string,
    meta?: Record<string, unknown>,
  ): void {
    const level: LogLevel = outcome === 'success' ? 'info' : 'warn';
    this.emit(level, event, context, {
      ...meta,
      category: 'audit',
      event,
      outcome,
    });
  }

  log(message: unknown, ...optionalParams: unknown[]): void {
    const { context, meta } = normalizeContextAndMeta(optionalParams);
    this.emit('info', message, context, meta);
  }

  error(message: unknown, ...optionalParams: unknown[]): void {
    const { context, meta } = normalizeContextAndMeta(optionalParams);
    this.emit('error', message, context, meta);
  }

  warn(message: unknown, ...optionalParams: unknown[]): void {
    const { context, meta } = normalizeContextAndMeta(optionalParams);
    this.emit('warn', message, context, meta);
  }

  debug(message: unknown, ...optionalParams: unknown[]): void {
    const { context, meta } = normalizeContextAndMeta(optionalParams);
    this.emit('debug', message, context, meta);
  }

  verbose(message: unknown, ...optionalParams: unknown[]): void {
    const { context, meta } = normalizeContextAndMeta(optionalParams);
    this.emit('debug', message, context, meta);
  }

  fatal(message: unknown, ...optionalParams: unknown[]): void {
    const { context, meta } = normalizeContextAndMeta(optionalParams);
    this.emit('fatal', message, context, meta);
  }
}
