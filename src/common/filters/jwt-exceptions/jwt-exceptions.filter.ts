import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  ForbiddenException,
  Logger,
} from '@nestjs/common';
import { JsonWebTokenError } from '@nestjs/jwt';
import { FastifyRequest } from 'fastify';
@Catch(JsonWebTokenError)
export class JwtExceptionsFilter implements ExceptionFilter {
  private msg: string;
  catch(exception: JsonWebTokenError, host: ArgumentsHost) {
    const request: FastifyRequest = host.switchToHttp().getRequest();
    this.msg = exception.message;
    this.loggingError(request);

    if (exception instanceof JsonWebTokenError)
      throw new ForbiddenException(exception.message);
  }

  loggingError(request: FastifyRequest): void {
    Logger.warn(
      `[RESPONSE] {${request.url}, ${request.method}} statusCode [403]
[message: {${this.msg}}]`,
    );
  }
}
