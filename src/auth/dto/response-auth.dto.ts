import { HttpStatus } from '@nestjs/common';
import { ApiProperty } from '@nestjs/swagger';
import { userRole } from '../../user/dto/create-user.dto';

export class ResponseWhoIAmDataDto {
  @ApiProperty({
    description: 'Authenticated user identifier',
    type: String,
    format: 'uuid',
    example: '550e8400-e29b-41d4-a716-446655440000',
  })
  id: string;

  @ApiProperty({
    description: 'Authenticated user role',
    enum: userRole,
    example: userRole.ADMIN,
  })
  role: userRole;
}

export class ResponseWhoIAmDto {
  @ApiProperty({
    description: 'HTTP status code',
    type: Number,
    enum: [HttpStatus.OK],
    example: HttpStatus.OK,
  })
  statusCode: number;

  @ApiProperty({
    description: 'Authenticated user identity',
    type: ResponseWhoIAmDataDto,
  })
  message: ResponseWhoIAmDataDto;
}

export class ResponseForgotPasswordDto {
  @ApiProperty({
    description: 'HTTP status code',
    type: Number,
    enum: [HttpStatus.ACCEPTED],
    example: HttpStatus.ACCEPTED,
  })
  statusCode: number;

  @ApiProperty({
    description: 'Generic confirmation message',
    type: String,
    example: 'If the account exists, a temporary password has been sent.',
  })
  message: string;
}

export class ResponseStatusDto {
  @ApiProperty({
    description: 'HTTP status code',
    type: Number,
    enum: [HttpStatus.OK],
    example: HttpStatus.OK,
  })
  statusCode: number;
}
