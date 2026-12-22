import 'dotenv/config';
import { DataSource } from 'typeorm';
import { LOG_LEVELS, LogLevel, parseDbLogging } from '../config/env';
import { StructuredLoggerService } from '../common/logging/structured-logger.service';
import { User } from '../user/entities/user.entity';
import { OneTimePassword } from '../user/entities/one-time-password.entity';
import { TypeOrmNdjsonLogger } from './typeorm-ndjson.logger';

const dbLogging = process.env.DB_LOGGING
  ? parseDbLogging(process.env.DB_LOGGING)
  : false;
const rawLogLevel = process.env.LOG_LEVEL?.trim();
const logLevel: LogLevel =
  rawLogLevel && (LOG_LEVELS as readonly string[]).includes(rawLogLevel)
    ? (rawLogLevel as LogLevel)
    : 'info';
const dataSourceLogger = new StructuredLoggerService(logLevel, undefined, {
  service: process.env.SERVICE_NAME?.trim() || 'nest-base-api',
  environment: process.env.NODE_ENV?.trim() || 'development',
});

export const AppDataSource = new DataSource({
  type: process.env.DB_TYPE as any,
  host: process.env.DB_HOST,
  port: parseInt(process.env.DB_PORT, 10),
  username: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_DATABASE,
  entities: [User, OneTimePassword],
  migrations: [__dirname + '/migrations/*{.ts,.js}'],
  synchronize: false,
  logging: dbLogging,
  logger: new TypeOrmNdjsonLogger(dataSourceLogger, dbLogging),
});
