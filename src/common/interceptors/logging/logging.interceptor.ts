import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
} from '@nestjs/common';
import { Observable, tap } from 'rxjs';

@Injectable()
export class LoggingInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const request = context.switchToHttp().getRequest();
    const response = context.switchToHttp().getResponse();
    const now = Date.now();
    Logger.log(
      `[REQUEST] {${request.url}, ${request.method}} hostname [${request.hostname}] ip [${request.ip}]`,
    );

    return next.handle().pipe(
      tap(() => {
        Logger.log(
          `[RESPONSE] {${request.url}, ${request.method}} statusCode [${response.statusCode}] [${Date.now() - now}ms]`,
        );
      }),
    );
  }
}
