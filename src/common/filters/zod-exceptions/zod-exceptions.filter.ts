import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpStatus,
  Logger,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ZodError } from 'zod';
import { FastifyRequest } from 'fastify';

@Catch(ZodError)
export class ZodExceptionsFilter implements ExceptionFilter {
  msg: string;

  catch(exception: ZodError, host: ArgumentsHost) {
    const request: FastifyRequest = host.switchToHttp().getRequest();
    this.msg = exception.errors[0].path + ' ' + exception.errors[0].message;

    this.loggingError(request);

    throw new UnprocessableEntityException(this.msg);
  }

  loggingError(request: FastifyRequest): void {
    Logger.warn(
      `[RESPONSE] {${request.url}, ${request.method}} statusCode [${HttpStatus.UNPROCESSABLE_ENTITY}] 
[message: {${this.msg}}]`,
    );
  }
}
