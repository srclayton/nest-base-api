import {
  Post,
  Body,
  Patch,
  Param,
  Delete,
  UseGuards,
  Controller,
  Inject,
  forwardRef,
  ConflictException,
  InternalServerErrorException,
  HttpStatus,
} from '@nestjs/common';
import { UserService } from './user.service';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { ApiTags } from '@nestjs/swagger';
import { AuthGuard } from 'src/auth/auth.guard';
import { z } from 'zod';
import { AuthService } from 'src/auth/auth.service';
@UseGuards(AuthGuard)
@Controller('user')
@ApiTags('user')
export class UserController {
  constructor(
    @Inject(forwardRef(() => AuthService))
    private authService: AuthService,
    private userService: UserService,
  ) {}

  @Post()
  async create(@Body() createUserDto: CreateUserDto) {
    const userSchema = z.object({
      username: z.string().min(3).max(50).nullable().optional(),
      name: z.string().min(3).max(100),
      password: z.string().min(3).max(24),
      email: z.string().email(),
      role: z.string().max(5).nullable().optional(),
    });
    userSchema.parse(createUserDto);
    const existingUser = await this.userService.findExistingUser(
      createUserDto.username,
      createUserDto.email,
    );
    if (existingUser) return new ConflictException('User already exists');
    const hashedPassword = await this.authService.hashPassword(
      createUserDto.password,
    );
    const createUserWithHashedPasswordDto = {
      ...createUserDto,
      password: hashedPassword,
    };
    const userId = await this.userService.create(
      createUserWithHashedPasswordDto,
    );
    if (userId.statusCode !== HttpStatus.CREATED)
      return new InternalServerErrorException('User not created');
    return userId;
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() updateUserDto: UpdateUserDto) {
    return this.userService.update(+id, updateUserDto);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.userService.remove(+id);
  }
}
