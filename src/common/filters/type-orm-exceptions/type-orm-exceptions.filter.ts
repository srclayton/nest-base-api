import {
  ArgumentsHost,
  BadRequestException,
  Catch,
  ConflictException,
  ExceptionFilter,
  Logger,
} from '@nestjs/common';
import { QueryFailedError, TypeORMError } from 'typeorm';
import { FastifyRequest, FastifyReply } from 'fastify';

@Catch(TypeORMError, QueryFailedError)
export class TypeOrmExceptionsFilter implements ExceptionFilter {
  private msg: string;

  catch(exception: TypeORMError | QueryFailedError, host: ArgumentsHost): void {
    const request: FastifyRequest = host.switchToHttp().getRequest();
    this.msg = exception.message;

    if (exception instanceof QueryFailedError) {
      if (exception.driverError.code === '23505')
        throw new ConflictException('Duplicate record');
      else if (exception.driverError.code === '22001')
        throw new BadRequestException(exception.driverError.message);
    }
    this.loggingError(request, host.switchToHttp().getResponse());
  }

  loggingError(request: FastifyRequest, reply: FastifyReply): void {
    Logger.warn(
      `[RESPONSE] {${request.url}, ${request.method}} statusCode [${reply.statusCode}]
[message: {${this.msg}}]`,
    );
  }
}
