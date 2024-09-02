import { HttpStatus } from '@nestjs/common';
import { ApiProperty } from '@nestjs/swagger';

export class ResponseCreateUserDto {
  @ApiProperty({
    description: 'User created',
    type: Number,
    example: HttpStatus.CREATED,
  })
  readonly statusCode: number;
  @ApiProperty({
    description: 'Id of the user',
    type: String,
    example: 'd290f1ee-6c54-4b01-90e6-d701748f0851',
  })
  readonly id: string;
}
