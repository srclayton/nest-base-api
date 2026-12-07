import { ApiProperty } from '@nestjs/swagger';

export class ResponseLoginForbiddenAuthDto {
  @ApiProperty({
    description: 'Status code of the response',
    example: 403,
  })
  statusCode: number;
  @ApiProperty({
    description: 'Message of the response',
    example: 'Invalid credentials',
  })
  message: string;
}
