import { ApiProperty } from '@nestjs/swagger';

export class HealthLivenessDto {
  @ApiProperty({
    description: 'Liveness status of the service',
    enum: ['ok'],
    example: 'ok',
  })
  status: 'ok';

  @ApiProperty({
    description: 'Process uptime in whole seconds',
    type: Number,
    example: 120,
  })
  uptimeSeconds: number;

  @ApiProperty({
    description: 'Current server timestamp in ISO 8601 format',
    type: String,
    format: 'date-time',
    example: '2026-12-22T12:00:00.000Z',
  })
  timestamp: string;
}

export class HealthDatabaseCheckUpDto {
  @ApiProperty({
    description: 'Database connectivity status',
    enum: ['up'],
    example: 'up',
  })
  database: 'up';
}

export class HealthReadinessDto {
  @ApiProperty({
    description: 'Readiness status of the service',
    enum: ['ok'],
    example: 'ok',
  })
  status: 'ok';

  @ApiProperty({
    description: 'Dependency readiness checks',
    type: HealthDatabaseCheckUpDto,
  })
  checks: HealthDatabaseCheckUpDto;
}

export class HealthDatabaseCheckDownDto {
  @ApiProperty({
    description: 'Database connectivity status',
    enum: ['down'],
    example: 'down',
  })
  database: 'down';
}

export class HealthReadinessErrorDto {
  @ApiProperty({
    description: 'Readiness status when one or more dependencies fail',
    enum: ['error'],
    example: 'error',
  })
  status: 'error';

  @ApiProperty({
    description: 'Dependency readiness checks',
    type: HealthDatabaseCheckDownDto,
  })
  checks: HealthDatabaseCheckDownDto;
}
