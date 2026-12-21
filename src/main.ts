import { NestFactory } from '@nestjs/core';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { ConfigService } from '@nestjs/config';
import { AppModule } from './app.module';
import { LoggingInterceptor } from './common/interceptors/logging/logging.interceptor';
import { StructuredLoggerService } from './common/logging/structured-logger.service';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { TypeOrmExceptionsFilter } from './common/filters/type-orm-exceptions/type-orm-exceptions.filter';
import { ZodExceptionsFilter } from './common/filters/zod-exceptions/zod-exceptions.filter';
import { fastifyCookie } from '@fastify/cookie';
import { JwtExceptionsFilter } from './common/filters/jwt-exceptions/jwt-exceptions.filter';
import { NotFoundExceptionsFilter } from './common/filters/not-found-exceptions/not-found-exceptions.filter';

async function bootstrap() {
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter({
      // logger: true,
    }),
    {
      logger: ['error', 'warn', 'log'],
    },
  );
  app.useGlobalInterceptors(
    new LoggingInterceptor(new StructuredLoggerService('info')),
  );
  app.useGlobalFilters(new TypeOrmExceptionsFilter());
  app.useGlobalFilters(new ZodExceptionsFilter());
  app.useGlobalFilters(new JwtExceptionsFilter());
  app.useGlobalFilters(new NotFoundExceptionsFilter());
  const swaggerConfig = new DocumentBuilder()
    .setTitle('NestJS API')
    .setDescription('API Documentation')
    .build();
  const swaggerDocument = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('api', app, swaggerDocument);
  const configService = app.get(ConfigService);
  app.enableCors({
    origin: JSON.parse(configService.getOrThrow<string>('API_CORS_ORIGIN')),
    credentials: true,
  });
  app.register(fastifyCookie);
  await app.listen(configService.getOrThrow<number>('PORT'), '0.0.0.0');
}
bootstrap();
