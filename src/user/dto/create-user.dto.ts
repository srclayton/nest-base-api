import { ApiProperty } from '@nestjs/swagger';

export class CreateUserDto {
  @ApiProperty()
  readonly username: string;
  @ApiProperty()
  readonly name: string;
  @ApiProperty()
  readonly password: string;
  @ApiProperty()
  readonly email: string;
  @ApiProperty()
  readonly role: string;
}
