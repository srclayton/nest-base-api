import { ApiProperty } from '@nestjs/swagger';

enum UserProperty {
  NAME = 'name',
  EMAIL = 'email',
  ROLE = 'role',
}

export class PatchUserDto {
  @ApiProperty({
    description:
      "The property to update ('name', 'email', or 'role'). Updating 'role' is restricted to admins.",
    enum: UserProperty,
    example: UserProperty.NAME,
  })
  readonly property: UserProperty;
  @ApiProperty({
    description:
      "The new value for the property. Validation depends on property: 'name' requires 3-100 chars; 'email' requires a valid email address (3-50 chars); 'role' accepts 'user' or 'admin' (admin-only).",
    type: String,
    minLength: 3,
    maxLength: 100,
    example: 'John Doe',
  })
  readonly value: string;
}
