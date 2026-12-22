import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  ForbiddenException,
  HttpStatus,
} from '@nestjs/common';
import { JsonWebTokenError } from '@nestjs/jwt';
import { FastifyRequest } from 'fastify';
import { stripQueryString } from '../../interceptors/logging/logging.interceptor';
import { StructuredLoggerService } from '../../logging/structured-logger.service';

@Catch(JsonWebTokenError)
export class JwtExceptionsFilter implements ExceptionFilter {
  constructor(private readonly logger: StructuredLoggerService) {}

  catch(exception: JsonWebTokenError, host: ArgumentsHost): never {
    const request = host.switchToHttp().getRequest<FastifyRequest>();
    const path = stripQueryString(request.url);

    this.logger.emit('warn', exception.message, 'JwtExceptionsFilter', {
      category: 'operational',
      event: 'auth.jwt_error',
      outcome: 'failure',
      method: request.method ?? 'UNKNOWN',
      path,
      status_code: HttpStatus.FORBIDDEN,
    });

    throw new ForbiddenException(exception.message);
  }
}
