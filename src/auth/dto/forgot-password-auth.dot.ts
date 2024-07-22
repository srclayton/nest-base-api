import { ApiProperty } from '@nestjs/swagger';
enum Property {
  USERNAME = 'username',
  EMAIL = 'email',
}
export class ForgotPasswordAuthDto {
  @ApiProperty({
    description: 'The property to update',
    enum: Property,
    example: Property.USERNAME,
  })
  readonly property: Property;
  @ApiProperty({
    description: 'The username or email of the user',
    example: 'john_doe',
  })
  readonly value: string;
}
