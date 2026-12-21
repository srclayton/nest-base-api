import { randomUUID } from 'crypto';
import {
  CallHandler,
  ExecutionContext,
  HttpException,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Observable, catchError, tap, throwError } from 'rxjs';
import { StructuredLoggerService } from '../../logging/structured-logger.service';

const REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

interface HttpRequestLike {
  headers?: Record<string, string | string[] | undefined>;
  method?: string;
  url?: string;
}

interface HttpResponseLike {
  statusCode?: number;
  header(name: string, value: string): unknown;
}

export function resolveRequestId(
  headerValue: string | string[] | undefined,
): string {
  if (typeof headerValue === 'string') {
    const trimmed = headerValue.trim();
    if (REQUEST_ID_PATTERN.test(trimmed)) {
      return trimmed;
    }
  }
  return randomUUID();
}

export function stripQueryString(url: string | undefined): string {
  if (!url) {
    return '/';
  }
  const queryIndex = url.indexOf('?');
  return queryIndex === -1 ? url : url.slice(0, queryIndex);
}

@Injectable()
export class LoggingInterceptor implements NestInterceptor {
  constructor(private readonly logger: StructuredLoggerService) {}

  intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Observable<unknown> {
    const http = context.switchToHttp();
    const request = http.getRequest<HttpRequestLike>();
    const response = http.getResponse<HttpResponseLike>();

    const requestId = resolveRequestId(request.headers?.['x-request-id']);
    const method = request.method ?? 'UNKNOWN';
    const path = stripQueryString(request.url);
    const startedAt = Date.now();

    response.header('x-request-id', requestId);

    return next.handle().pipe(
      tap(() => {
        this.logger.emit('info', 'HTTP request completed', 'HTTP', {
          requestId,
          method,
          path,
          statusCode: response.statusCode ?? 200,
          durationMs: Date.now() - startedAt,
        });
      }),
      catchError((error: unknown) => {
        const statusCode =
          error instanceof HttpException ? error.getStatus() : 500;
        this.logger.emit('error', 'HTTP request failed', 'HTTP', {
          requestId,
          method,
          path,
          statusCode,
          durationMs: Date.now() - startedAt,
        });
        return throwError(() => error);
      }),
    );
  }
}
