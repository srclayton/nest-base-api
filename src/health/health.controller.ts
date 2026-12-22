import { Controller, Get, HttpStatus } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { SkipRateLimit } from '../common/rate-limit/rate-limit.decorator';
import {
  HealthLivenessDto,
  HealthReadinessDto,
  HealthReadinessErrorDto,
} from './dto/health-response.dto';
import {
  HealthService,
  LivenessResponse,
  ReadinessResponse,
} from './health.service';

@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @SkipRateLimit()
  @Get()
  @ApiOperation({
    summary: 'Liveness probe',
    description:
      'Reports process liveness and uptime without checking external dependencies.',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    description: 'Service is alive',
    type: HealthLivenessDto,
  })
  getLiveness(): LivenessResponse {
    return this.healthService.getLiveness();
  }

  @SkipRateLimit()
  @Get('ready')
  @ApiOperation({
    summary: 'Readiness probe',
    description:
      'Checks database connectivity to verify the service is ready to accept traffic.',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    description: 'Service is ready',
    type: HealthReadinessDto,
  })
  @ApiResponse({
    status: HttpStatus.SERVICE_UNAVAILABLE,
    description: 'Service dependencies are unavailable',
    type: HealthReadinessErrorDto,
  })
  checkReadiness(): Promise<ReadinessResponse> {
    return this.healthService.checkReadiness();
  }
}
