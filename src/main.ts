import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { ConfigService } from '@nestjs/config';
import { SwaggerModule } from '@nestjs/swagger';
import { fastifyCookie } from '@fastify/cookie';
import { AppModule } from './app.module';
import { validateEnv } from './config/env';
import { buildSwaggerDocument } from './config/swagger';
import { RequestContextService } from './common/logging/request-context.service';
import { registerRequestLoggingHooks } from './common/logging/request-logging.hooks';
import { StructuredLoggerService } from './common/logging/structured-logger.service';
import { TypeOrmExceptionsFilter } from './common/filters/type-orm-exceptions/type-orm-exceptions.filter';
import { ZodExceptionsFilter } from './common/filters/zod-exceptions/zod-exceptions.filter';
import { JwtExceptionsFilter } from './common/filters/jwt-exceptions/jwt-exceptions.filter';
import { NotFoundExceptionsFilter } from './common/filters/not-found-exceptions/not-found-exceptions.filter';

async function bootstrap() {
  const env = validateEnv(process.env);
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter({
      trustProxy: env.TRUST_PROXY,
    }),
    {
      bufferLogs: true,
    },
  );
  const logger = app.get(StructuredLoggerService);
  const requestContext = app.get(RequestContextService);
  const configService = app.get(ConfigService);

  app.useLogger(logger);
  registerRequestLoggingHooks(app, logger, requestContext, {
    service: configService.getOrThrow<string>('SERVICE_NAME'),
    environment: configService.getOrThrow<string>('NODE_ENV'),
  });
  app.useGlobalFilters(new TypeOrmExceptionsFilter(logger));
  app.useGlobalFilters(new ZodExceptionsFilter(logger));
  app.useGlobalFilters(new JwtExceptionsFilter(logger));
  app.useGlobalFilters(new NotFoundExceptionsFilter());
  SwaggerModule.setup('api', app, buildSwaggerDocument(app, configService));
  app.enableCors({
    origin: JSON.parse(configService.getOrThrow<string>('API_CORS_ORIGIN')),
    credentials: true,
  });
  app.register(fastifyCookie);
  await app.listen(configService.getOrThrow<number>('PORT'), '0.0.0.0');
}
bootstrap();
