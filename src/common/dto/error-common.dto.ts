import { ApiProperty } from '@nestjs/swagger';

export enum ErrorCodes {
  INTERNAL_SERVER_ERROR = 500,
  NOT_FOUND = 404,
  UNAUTHORIZED = 401,
  FORBIDDEN = 403,
  CONFLICT = 409,
  UNPROCESSABLE_ENTITY = 422,
  TOO_MANY_REQUESTS = 429,
}

export class ErrorCommonDto {
  @ApiProperty({
    description: 'The error code',
    enum: ErrorCodes,
    example: ErrorCodes.UNAUTHORIZED,
  })
  statusCode: ErrorCodes;

  @ApiProperty({
    description: 'The error name',
    type: String,
    example: 'Unauthorized',
  })
  error: string;

  @ApiProperty({
    description: 'The error message',
    type: String,
    example: 'Something went wrong',
  })
  message: string;
}
