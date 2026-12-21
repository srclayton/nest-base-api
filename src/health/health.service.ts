import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { StructuredLoggerService } from '../common/logging/structured-logger.service';

export interface LivenessResponse {
  status: 'ok';
  uptimeSeconds: number;
  timestamp: string;
}

export interface ReadinessResponse {
  status: 'ok';
  checks: {
    database: 'up';
  };
}

const TIMEOUT_ERROR_MESSAGE = 'Database readiness check timed out';

@Injectable()
export class HealthService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly configService: ConfigService,
    private readonly logger: StructuredLoggerService,
  ) {}

  getLiveness(): LivenessResponse {
    return {
      status: 'ok',
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    };
  }

  async checkReadiness(): Promise<ReadinessResponse> {
    const timeoutMs = this.configService.getOrThrow<number>(
      'HEALTH_CHECK_TIMEOUT_MS',
    );
    let timer: NodeJS.Timeout | undefined;

    try {
      const queryPromise = this.dataSource.query('SELECT 1');
      queryPromise.catch(() => undefined);

      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(TIMEOUT_ERROR_MESSAGE)),
          timeoutMs,
        );
      });

      await Promise.race([queryPromise, timeoutPromise]);
      return {
        status: 'ok',
        checks: {
          database: 'up',
        },
      };
    } catch (error) {
      const reason =
        error instanceof Error && error.message === TIMEOUT_ERROR_MESSAGE
          ? 'timeout'
          : 'database_error';

      this.logger.error('Database readiness check failed', 'HealthService', {
        reason,
      });

      throw new ServiceUnavailableException({
        status: 'error',
        checks: {
          database: 'down',
        },
      });
    } finally {
      if (timer) {
        clearTimeout(timer);
      }
    }
  }
}
