import { Logger } from 'typeorm';
import { TypeOrmLogLevel } from '../config/env';
import {
  EffectiveLogLevel,
  StructuredLoggerService,
} from '../common/logging/structured-logger.service';

const CONTEXT = 'TypeORM';

export interface SanitizedDbError {
  name?: string;
  message: string;
  code?: string;
  stack?: string;
}

function sanitizeDbError(error: string | Error): SanitizedDbError {
  if (typeof error === 'string') {
    return { message: error };
  }

  const candidate = error as Error & {
    code?: unknown;
    driverError?: { code?: unknown } | null;
  };
  const rawCode =
    typeof candidate.driverError?.code === 'string'
      ? candidate.driverError.code
      : typeof candidate.code === 'string'
        ? candidate.code
        : undefined;

  return {
    name: error.name,
    message: error.message,
    ...(rawCode !== undefined ? { code: rawCode } : {}),
    ...(error.stack ? { stack: error.stack } : {}),
  };
}

export class TypeOrmNdjsonLogger implements Logger {
  private readonly enabledLevels: Set<TypeOrmLogLevel>;

  constructor(
    private readonly logger: StructuredLoggerService,
    dbLogging: TypeOrmLogLevel[] | false,
  ) {
    this.enabledLevels = new Set(dbLogging === false ? [] : dbLogging);
  }

  logQuery(query: string, parameters?: unknown[]): void {
    if (!this.enabledLevels.has('query')) {
      return;
    }

    this.logger.emit('debug', query, CONTEXT, {
      category: 'operational',
      event: 'db.query',
      parameter_count: parameters?.length ?? 0,
    });
  }

  logQueryError(
    error: string | Error,
    query: string,
    parameters?: unknown[],
  ): void {
    if (!this.enabledLevels.has('error')) {
      return;
    }

    this.logger.emit('error', query, CONTEXT, {
      category: 'operational',
      event: 'db.query_error',
      error: sanitizeDbError(error),
      parameter_count: parameters?.length ?? 0,
    });
  }

  logQuerySlow(time: number, query: string, parameters?: unknown[]): void {
    this.logger.emit('warn', query, CONTEXT, {
      category: 'operational',
      event: 'db.query_slow',
      duration_ms: time,
      parameter_count: parameters?.length ?? 0,
    });
  }

  logSchemaBuild(message: string): void {
    if (!this.enabledLevels.has('schema')) {
      return;
    }

    this.logger.emit('info', message, CONTEXT, {
      category: 'operational',
      event: 'db.schema_build',
    });
  }

  logMigration(message: string): void {
    if (!this.enabledLevels.has('migration')) {
      return;
    }

    this.logger.emit('info', message, CONTEXT, {
      category: 'operational',
      event: 'db.migration',
    });
  }

  log(level: 'log' | 'info' | 'warn', message: unknown): void {
    if (!this.enabledLevels.has(level)) {
      return;
    }

    const mappedLevel: EffectiveLogLevel = level === 'log' ? 'debug' : level;
    this.logger.emit(mappedLevel, message, CONTEXT, {
      category: 'operational',
      event: 'db.log',
    });
  }
}
