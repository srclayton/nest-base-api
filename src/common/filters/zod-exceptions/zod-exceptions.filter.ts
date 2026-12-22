import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpStatus,
  UnprocessableEntityException,
} from '@nestjs/common';
import { FastifyRequest } from 'fastify';
import { ZodError } from 'zod';
import { stripQueryString } from '../../interceptors/logging/logging.interceptor';
import { StructuredLoggerService } from '../../logging/structured-logger.service';

@Catch(ZodError)
export class ZodExceptionsFilter implements ExceptionFilter {
  constructor(private readonly logger: StructuredLoggerService) {}

  catch(exception: ZodError, host: ArgumentsHost): never {
    const request = host.switchToHttp().getRequest<FastifyRequest>();
    const firstIssue = exception.errors[0];
    const message = firstIssue
      ? `${firstIssue.path.join('.')} ${firstIssue.message}`.trim()
      : 'Validation failed';
    const path = stripQueryString(request.url);

    this.logger.emit('warn', message, 'ZodExceptionsFilter', {
      category: 'operational',
      event: 'http.validation_error',
      outcome: 'failure',
      method: request.method ?? 'UNKNOWN',
      path,
      status_code: HttpStatus.UNPROCESSABLE_ENTITY,
    });

    throw new UnprocessableEntityException(message);
  }
}
