import { ApiProperty } from '@nestjs/swagger';
export enum userRole {
  ADMIN = 'admin',
  USER = 'user',
}

export class CreateUserDto {
  @ApiProperty({
    description: 'The username of a user',
    type: String,
    required: true,
    example: 'john_doe',
  })
  readonly username: string;

  @ApiProperty({
    description: 'The name of a user',
    type: String,
    example: 'John Doe',
  })
  readonly name: string;

  @ApiProperty({
    description: 'The password of a user',
    type: String,
    example: 'password',
  })
  readonly password: string;

  @ApiProperty({
    description: 'The email of a user',
    type: String,
    example: 'john.doe@example.com',
  })
  readonly email: string;

  @ApiProperty({
    description: 'The role of a user',
    type: String,
    example: 'Admin|User',
  })
  readonly role: userRole;
}
