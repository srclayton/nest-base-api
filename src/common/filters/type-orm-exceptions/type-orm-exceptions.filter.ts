import {
  ArgumentsHost,
  BadRequestException,
  Catch,
  ConflictException,
  ExceptionFilter,
  HttpStatus,
  InternalServerErrorException,
} from '@nestjs/common';
import { FastifyRequest } from 'fastify';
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

  catch(
    exception: TypeORMError | QueryFailedError,
    host: ArgumentsHost,
  ): never {
    const http = host.switchToHttp();
    const request = http.getRequest<FastifyRequest>();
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
          : HttpStatus.INTERNAL_SERVER_ERROR;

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
    throw new InternalServerErrorException('Internal server error');
  }
}
