import { ApiProperty } from '@nestjs/swagger';

export class ChangePasswordAuthDto {
  @ApiProperty({
    description: 'The one time password',
    example: 'password123',
  })
  readonly password: string;
  @ApiProperty({
    description: 'The new password',
    example: 'password',
  })
  readonly newPassword: string;
}
