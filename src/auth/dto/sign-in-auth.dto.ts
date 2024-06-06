import { ApiProperty } from '@nestjs/swagger';

export class SignInAuthDto {
  @ApiProperty({
    example: 'john.doe',
    required: true,
    description: 'The username of the user',
    name: 'username',
    type: 'string',
  })
  readonly username: string;
  @ApiProperty({
    example: 'password123',
    required: true,
    description: 'The password of the user',
    name: 'password',
    type: 'string',
  })
  readonly password: string;
}
