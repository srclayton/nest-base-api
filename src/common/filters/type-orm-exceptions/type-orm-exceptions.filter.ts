import {
  ArgumentsHost,
  BadRequestException,
  Catch,
  ConflictException,
  ExceptionFilter,
  HttpStatus,
} from '@nestjs/common';
import { FastifyReply, FastifyRequest } from 'fastify';
import { QueryFailedError, TypeORMError } from 'typeorm';
import { stripQueryString } from '../../interceptors/logging/logging.interceptor';
import { StructuredLoggerService } from '../../logging/structured-logger.service';

interface PgDriverError {
  code?: string;
  message?: string;
}

@Catch(TypeORMError, QueryFailedError)
export class TypeOrmExceptionsFilter implements ExceptionFilter {
  constructor(private readonly logger: StructuredLoggerService) {}

  catch(exception: TypeORMError | QueryFailedError, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<FastifyRequest>();
    const reply = http.getResponse<FastifyReply>();
    const path = stripQueryString(request.url);

    const driverError =
      exception instanceof QueryFailedError
        ? (exception.driverError as PgDriverError | undefined)
        : undefined;
    const code = driverError?.code;
    const statusCode =
      code === '23505'
        ? HttpStatus.CONFLICT
        : code === '22001'
          ? HttpStatus.BAD_REQUEST
          : reply.statusCode;

    this.logger.emit('warn', exception.message, 'TypeOrmExceptionsFilter', {
      category: 'operational',
      event: 'db.exception',
      outcome: 'failure',
      method: request.method ?? 'UNKNOWN',
      path,
      status_code: statusCode,
      ...(code ? { code } : {}),
    });

    if (code === '23505') {
      throw new ConflictException('Duplicate record');
    }
    if (code === '22001') {
      throw new BadRequestException(driverError?.message);
    }
  }
}
