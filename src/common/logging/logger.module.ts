import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LogLevel, NodeEnv } from '../../config/env';
import { RequestContextService } from './request-context.service';
import { StructuredLoggerService } from './structured-logger.service';

@Global()
@Module({
  providers: [
    RequestContextService,
    {
      provide: StructuredLoggerService,
      inject: [ConfigService, RequestContextService],
      useFactory: (
        configService: ConfigService,
        requestContextService: RequestContextService,
      ) =>
        new StructuredLoggerService(
          configService.getOrThrow<LogLevel>('LOG_LEVEL'),
          requestContextService,
          {
            service: configService.getOrThrow<string>('SERVICE_NAME'),
            environment: configService.getOrThrow<NodeEnv>('NODE_ENV'),
          },
        ),
    },
  ],
  exports: [RequestContextService, StructuredLoggerService],
})
export class LoggerModule {}
