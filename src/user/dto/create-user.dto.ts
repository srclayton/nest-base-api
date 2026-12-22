import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
export enum userRole {
  ADMIN = 'admin',
  USER = 'user',
}

export class CreateUserDto {
  @ApiPropertyOptional({
    description: 'The username of a user',
    type: String,
    nullable: true,
    minLength: 3,
    maxLength: 50,
    example: 'john_doe',
  })
  readonly username?: string | null;

  @ApiProperty({
    description: 'The name of a user',
    type: String,
    minLength: 3,
    maxLength: 100,
    example: 'John Doe',
  })
  readonly name: string;

  @ApiProperty({
    description: 'The password of a user',
    type: String,
    minLength: 8,
    maxLength: 24,
    example: 'password123',
  })
  readonly password: string;

  @ApiProperty({
    description: 'The email of a user',
    type: String,
    format: 'email',
    example: 'john.doe@example.com',
  })
  readonly email: string;

  @ApiPropertyOptional({
    description: 'The role of a user',
    enum: userRole,
    default: userRole.USER,
    example: userRole.USER,
  })
  readonly role?: userRole;
}
