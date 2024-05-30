import { ApiProperty } from '@nestjs/swagger';

export class SignInAuthDto {
  @ApiProperty()
  readonly username: string;
  @ApiProperty()
  readonly password: string;
}
