import { Controller, Get } from '@nestjs/common';
import { SkipRateLimit } from '../common/rate-limit/rate-limit.decorator';
import {
  HealthService,
  LivenessResponse,
  ReadinessResponse,
} from './health.service';

@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @SkipRateLimit()
  @Get()
  getLiveness(): LivenessResponse {
    return this.healthService.getLiveness();
  }

  @SkipRateLimit()
  @Get('ready')
  checkReadiness(): Promise<ReadinessResponse> {
    return this.healthService.checkReadiness();
  }
}
