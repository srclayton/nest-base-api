import { ApiProperty } from '@nestjs/swagger';

export class ChangePasswordAuthDto {
  @ApiProperty({
    description: 'Current password or active one-time password (OTP)',
    minLength: 8,
    maxLength: 24,
    example: 'password123',
  })
  readonly password: string;
  @ApiProperty({
    description: 'The new password',
    minLength: 8,
    maxLength: 24,
    example: 'newPassword123',
  })
  readonly newPassword: string;
}
