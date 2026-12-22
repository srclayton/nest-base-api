import { Controller, Get, HttpStatus } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ApiRateLimited } from './common/swagger/api-rate-limited.decorator';
import { AppService } from './app.service';

@ApiTags('app')
@ApiRateLimited()
@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get()
  @ApiOperation({
    summary: 'Service greeting',
    description: 'Returns a greeting string confirming the API is reachable.',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    description: 'Greeting returned',
    schema: { type: 'string', example: 'Hello World!' },
  })
  getHello(): string {
    return this.appService.getHello();
  }
}
