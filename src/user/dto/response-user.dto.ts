import { ApiProperty } from '@nestjs/swagger';

export class ResponseUserDto {
  @ApiProperty({
    description: 'The status code',
    example: 200,
  })
  readonly statusCode: number;

  @ApiProperty({
    description: 'The message',
    example: 'Something worked',
  })
  readonly message: string;
}
