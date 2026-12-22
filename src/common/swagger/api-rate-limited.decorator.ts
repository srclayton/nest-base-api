import { applyDecorators, HttpStatus } from '@nestjs/common';
import { ApiResponse } from '@nestjs/swagger';
import { HeaderObject } from '@nestjs/swagger/dist/interfaces/open-api-spec.interface';
import { ErrorCommonDto } from '../dto/error-common.dto';

export const RETRY_AFTER_HEADER: HeaderObject = {
  description: 'Seconds to wait before retrying the request',
  schema: {
    type: 'integer',
    minimum: 1,
    example: 60,
  },
};

export function ApiRateLimited(): MethodDecorator & ClassDecorator {
  return applyDecorators(
    ApiResponse({
      status: HttpStatus.TOO_MANY_REQUESTS,
      description: 'Too many requests',
      type: ErrorCommonDto,
      headers: {
        'Retry-After': RETRY_AFTER_HEADER,
      },
    }),
  );
}
