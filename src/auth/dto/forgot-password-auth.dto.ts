import { ApiProperty } from '@nestjs/swagger';
enum Property {
  USERNAME = 'username',
  EMAIL = 'email',
}
export class ForgotPasswordAuthDto {
  @ApiProperty({
    description: 'Lookup field used to find the account',
    enum: Property,
    example: Property.USERNAME,
  })
  readonly property: Property;
  @ApiProperty({
    description:
      "The username or email used to look up the account. Must be a valid email address when property is 'email'.",
    minLength: 4,
    maxLength: 50,
    example: 'john_doe',
  })
  readonly value: string;
}
