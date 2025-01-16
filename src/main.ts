import { NestFactory } from '@nestjs/core';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { AppModule } from './app.module';
import { LoggingInterceptor } from './common/interceptors/logging/logging.interceptor';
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
  app.useGlobalInterceptors(new LoggingInterceptor());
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
  app.enableCors({
    origin: JSON.parse(process.env.API_CORS_ORIGIN),
    credentials: true,
  });
  app.register(fastifyCookie);
  await app.listen(process.env.PORT || 8080, '0.0.0.0');
}
bootstrap();
