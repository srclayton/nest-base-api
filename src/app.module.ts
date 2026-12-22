import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { UserModule } from './user/user.module';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmLogLevel, validateEnv } from './config/env';
import { RateLimitGuard } from './common/rate-limit/rate-limit.guard';
import { RateLimitModule } from './common/rate-limit/rate-limit.module';
import { RedisModule } from './common/redis/redis.module';
import { LoggerModule } from './common/logging/logger.module';
import { StructuredLoggerService } from './common/logging/structured-logger.service';
import { HealthModule } from './health/health.module';
import { AuthModule } from './auth/auth.module';
import { JwtModule } from '@nestjs/jwt';
import { EmailService } from './email/email.service';
import { MailerModule } from '@nestjs-modules/mailer';
import { AppDataSource } from './database/data-source';
import { TypeOrmNdjsonLogger } from './database/typeorm-ndjson.logger';

@Module({
  imports: [
    UserModule,
    AuthModule,
    JwtModule,
    LoggerModule,
    HealthModule,
    RateLimitModule,
    ConfigModule.forRoot({
      isGlobal: true,
      validate: validateEnv,
    }),
    RedisModule,
    MailerModule.forRoot({
      transport: {
        host: process.env.EMAIL_HOST,
        port: parseInt(process.env.EMAIL_PORT),
        secure: Boolean(process.env.EMAIL_SECURE),
        auth: {
          user: process.env.EMAIL_USER,
          pass: process.env.EMAIL_PASS,
        },
      },
    }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService, StructuredLoggerService],
      useFactory: (
        configService: ConfigService,
        structuredLogger: StructuredLoggerService,
      ) => {
        const dbLogging = configService.getOrThrow<TypeOrmLogLevel[] | false>(
          'DB_LOGGING',
        );
        return {
          ...AppDataSource.options,
          autoLoadEntities: true,
          logging: dbLogging,
          logger: new TypeOrmNdjsonLogger(structuredLogger, dbLogging),
        };
      },
    }),
  ],
  controllers: [AppController],
  providers: [
    AppService,
    EmailService,
    {
      provide: APP_GUARD,
      useClass: RateLimitGuard,
    },
  ],
})
export class AppModule {}
