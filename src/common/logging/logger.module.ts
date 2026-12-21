import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LogLevel } from '../../config/env';
import { StructuredLoggerService } from './structured-logger.service';

@Global()
@Module({
  providers: [
    {
      provide: StructuredLoggerService,
      inject: [ConfigService],
      useFactory: (configService: ConfigService) =>
        new StructuredLoggerService(
          configService.getOrThrow<LogLevel>('LOG_LEVEL'),
        ),
    },
  ],
  exports: [StructuredLoggerService],
})
export class LoggerModule {}
