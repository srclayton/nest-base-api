import { ApiProperty } from '@nestjs/swagger';

enum UserProperty {
  NAME = 'name',
  EMAIL = 'email',
  ROLE = 'role',
}

export class PatchUserDto {
  @ApiProperty({
    description: 'The property to update',
    enum: UserProperty,
    example: UserProperty.NAME,
  })
  readonly property: UserProperty;
  @ApiProperty({
    description: 'The value to update',
    type: String,
    example: 'new value',
  })
  readonly value: string;
}
