import { ApiProperty } from '@nestjs/swagger';

export class ResponseLoginAuthDto {
  @ApiProperty({
    description: 'Status code of the response',
    example: 200,
  })
  statusCode: number;
  @ApiProperty({
    description: 'If the user logged in with OTP',
    example: true,
  })
  otp: boolean;
}
