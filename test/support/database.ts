import 'dotenv/config';
import { ConfigService } from '@nestjs/config';
import { SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { fastifyCookie } from '@fastify/cookie';
import { DataSource } from 'typeorm';
import { RequestContextService } from '../../src/common/logging/request-context.service';
import { registerRequestLoggingHooks } from '../../src/common/logging/request-logging.hooks';
import { StructuredLoggerService } from '../../src/common/logging/structured-logger.service';
import { TypeOrmExceptionsFilter } from '../../src/common/filters/type-orm-exceptions/type-orm-exceptions.filter';
import { ZodExceptionsFilter } from '../../src/common/filters/zod-exceptions/zod-exceptions.filter';
import { JwtExceptionsFilter } from '../../src/common/filters/jwt-exceptions/jwt-exceptions.filter';
import { NotFoundExceptionsFilter } from '../../src/common/filters/not-found-exceptions/not-found-exceptions.filter';
import { buildSwaggerDocument } from '../../src/config/swagger';

const TEST_DATABASE = process.env.DB_TEST_DATABASE || 'esquadri_test';

/**
 * Point the process at the test database before any module reads DB_DATABASE.
 */
export function useTestDatabase(): void {
  process.env.DB_DATABASE = TEST_DATABASE;
  if (!process.env.EMAIL_USER?.trim()) process.env.EMAIL_USER = 'test-user';
  if (!process.env.EMAIL_PASS?.trim()) process.env.EMAIL_PASS = 'test-pass';
  if (!process.env.REDIS_HOST?.trim()) process.env.REDIS_HOST = '127.0.0.1';
  if (!process.env.REDIS_PORT?.trim()) process.env.REDIS_PORT = '6379';
  if (!process.env.REDIS_ROLE_CACHE_TTL_SECONDS?.trim())
    process.env.REDIS_ROLE_CACHE_TTL_SECONDS = '60';
  if (!process.env.REDIS_COMMAND_TIMEOUT_MS?.trim())
    process.env.REDIS_COMMAND_TIMEOUT_MS = '500';
  if (!process.env.LOG_LEVEL?.trim()) process.env.LOG_LEVEL = 'info';
  if (!process.env.HEALTH_CHECK_TIMEOUT_MS?.trim())
    process.env.HEALTH_CHECK_TIMEOUT_MS = '2000';
  if (!process.env.SERVICE_NAME?.trim())
    process.env.SERVICE_NAME = 'nest-base-api';
  if (!process.env.NODE_ENV?.trim()) process.env.NODE_ENV = 'test';
  if (!process.env.TRUST_PROXY?.trim()) process.env.TRUST_PROXY = 'false';
  if (!process.env.DB_LOGGING?.trim()) process.env.DB_LOGGING = 'false';
}

export async function getTestDataSource(): Promise<DataSource> {
  useTestDatabase();
  const { AppDataSource } = await import('../../src/database/data-source');
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();
  return AppDataSource;
}

/**
 * Drop the public schema and rebuild it from migrations only.
 */
export async function resetDatabase(): Promise<DataSource> {
  const dataSource = await getTestDataSource();
  await dataSource.query('DROP SCHEMA IF EXISTS public CASCADE');
  await dataSource.query('CREATE SCHEMA public');
  await dataSource.runMigrations();
  return dataSource;
}

/**
 * Remove every row from the tables created by the initial migration.
 */
export async function truncate(): Promise<void> {
  const dataSource = await getTestDataSource();
  await dataSource.query(
    'TRUNCATE TABLE "user", "one_time_password" RESTART IDENTITY CASCADE',
  );
}

/**
 * Boot the Nest app against the test database, faithfully to main.ts.
 */
export async function createTestApp(): Promise<NestFastifyApplication> {
  useTestDatabase();
  const { AppModule } = await import('../../src/app.module');
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  const app = moduleRef.createNestApplication<NestFastifyApplication>(
    new FastifyAdapter({
      trustProxy: process.env.TRUST_PROXY?.trim() === 'true',
    }),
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
  await app.register(fastifyCookie);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  return app;
}
