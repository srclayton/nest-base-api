import { HttpStatus } from '@nestjs/common';
import { ApiProperty } from '@nestjs/swagger';
import { userRole } from './create-user.dto';

// Define uma classe para os detalhes do usuário
export class UserDto {
  @ApiProperty({
    description: 'The user username',
    example: 'johndoe',
  })
  readonly username: string;

  @ApiProperty({
    description: 'The user name',
    example: 'John Doe',
  })
  readonly name: string;

  @ApiProperty({
    description: 'The user email',
    example: 'example@example.com',
  })
  readonly email: string;

  @ApiProperty({
    description: 'The user role',
    enum: userRole,
    example: userRole.ADMIN,
  })
  readonly role: userRole;

  @ApiProperty({
    description: 'The user status',
    example: true,
  })
  readonly isActive: boolean;
}

// Define a classe para a resposta completa
export class ResponseGetByIdUserDto {
  @ApiProperty({
    description: 'The HTTP status code',
    example: HttpStatus.OK,
  })
  readonly statusCode: number;

  @ApiProperty({
    description: 'User details',
    type: UserDto,
  })
  readonly data: UserDto;
}
