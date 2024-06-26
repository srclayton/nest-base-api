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
  Get,
  NotFoundException,
  Res,
  BadRequestException,
} from '@nestjs/common';

import { UserService } from './user.service';
import { CreateUserDto } from './dto/create-user.dto';
import { ApiParam, ApiTags } from '@nestjs/swagger';
import { AuthGuard } from 'src/auth/auth.guard';
import { z } from 'zod';
import { AuthService } from 'src/auth/auth.service';
import { FastifyReply } from 'fastify';
import { PatchUserDto } from './dto/patch-user.dto';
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
  async create(@Body() createUserDto: CreateUserDto, @Res() res: FastifyReply) {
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
    const response = await this.userService.create(
      createUserWithHashedPasswordDto,
    );
    if (response.statusCode !== HttpStatus.CREATED)
      return new InternalServerErrorException('User not created');
    return res.status(HttpStatus.CREATED).send(response);
  }

  @Get(':id')
  @ApiParam({
    name: 'id',
    description: 'UUID of the user',
    example: '3daff1e0-faba-4a39-b937-dde0238b0962',
  })
  async findOne(@Param('id') id: string, @Res() res: FastifyReply) {
    this.userService.isUuid(id);

    const response = await this.userService.findOne(id);

    if (response.statusCode === HttpStatus.NOT_FOUND)
      throw new NotFoundException('User not found');
    return res.status(HttpStatus.OK).send(response);
  }

  @Patch(':id')
  @ApiParam({
    name: 'id',
    description: 'UUID of the user',
    example: '3daff1e0-faba-4a39-b937-dde0238b0962',
  })
  async update(
    @Param('id') id: string,
    @Body() patchUserDto: PatchUserDto,
    @Res() res: FastifyReply,
  ) {
    this.userService.isUuid(id);
    const response = await this.userService.findOne(id);
    if (response.statusCode === HttpStatus.NOT_FOUND)
      throw new NotFoundException('User not found');
    this.userService.isValidePathUserDto(patchUserDto);
    const result = await this.userService.patch(
      id,
      patchUserDto.property,
      patchUserDto.value,
    );
    if (result.statusCode === HttpStatus.INTERNAL_SERVER_ERROR)
      throw new InternalServerErrorException('User not updated');
    return res.status(HttpStatus.OK).send();
  }

  @Delete(':id')
  @ApiParam({
    name: 'id',
    description: 'UUID of the user',
    example: '3daff1e0-faba-4a39-b937-dde0238b0962',
  })
  async remove(@Param('id') id: string, @Res() res: FastifyReply) {
    this.userService.isUuid(id);
    const response = await this.userService.findByColumn('id', id, [
      'isActive',
    ]);
    if (!response) throw new NotFoundException('User not found');
    if (!response.isActive)
      throw new ConflictException('User is already inactive');
    const result = await this.userService.patch(id, 'isActive', 'false');
    if (result.statusCode === HttpStatus.NOT_FOUND)
      throw new InternalServerErrorException('User not deleted');
    return res
      .status(HttpStatus.NO_CONTENT)
      .send({ statusCode: HttpStatus.NO_CONTENT });
  }
}
