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
  ForbiddenException,
  InternalServerErrorException,
  HttpStatus,
  Get,
  NotFoundException,
  Req,
  Res,
} from '@nestjs/common';

import { UserService } from './user.service';
import { CreateUserDto } from './dto/create-user.dto';
import {
  ApiCookieAuth,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { AuthGuard } from 'src/auth/auth.guard';
import { Roles, RolesGuard } from 'src/auth/roles.guard';
import { canPatchUser } from './user.policy';
import { z } from 'zod';
import { AuthService } from 'src/auth/auth.service';
import { FastifyReply, FastifyRequest } from 'fastify';
import { PatchUserDto } from './dto/patch-user.dto';
import { ErrorCommonDto } from 'src/common/dto/error-common.dto';
import { ResponseCreateUserDto } from './dto/response-create-user.dto';
import { ResponseGetByIdUserDto } from './dto/response-get-by-id-user.dto';
import { ResponseUserDto } from './dto/response-user.dto';
@UseGuards(AuthGuard)
@ApiCookieAuth()
@Controller('user')
@ApiTags('user')
@ApiResponse({
  status: HttpStatus.UNPROCESSABLE_ENTITY,
  description:
    'User not found. The response schema follows the same format as other error responses.',
})
@ApiResponse({
  status: HttpStatus.CONFLICT,
  description:
    'User already exists. The response schema follows the same format as other error responses.',
})
@ApiResponse({
  status: HttpStatus.INTERNAL_SERVER_ERROR,
  description:
    'User not created. The response schema follows the same format as other error responses.',
})
@ApiResponse({
  status: HttpStatus.NOT_FOUND,
  description:
    'User not found. The response schema follows the same format as other error responses.',
})
@ApiResponse({
  status: HttpStatus.UNAUTHORIZED,
  description: 'Unauthorized',
  type: ErrorCommonDto,
})
export class UserController {
  constructor(
    @Inject(forwardRef(() => AuthService))
    private authService: AuthService,
    private userService: UserService,
  ) {}

  @Post()
  @Roles('admin')
  @UseGuards(RolesGuard)
  @ApiOperation({
    summary: 'Create a New User',
    description:
      'Endpoint for creating a new user in the system. This operation allows you to add a new user with specified details and roles.',
  })
  @ApiResponse({
    status: HttpStatus.CREATED,
    description: 'User created',
    type: ResponseCreateUserDto,
  })
  async create(@Body() createUserDto: CreateUserDto, @Res() res: FastifyReply) {
    const userSchema = z.object({
      username: z.string().min(3).max(50).nullable().optional(),
      name: z.string().min(3).max(100),
      password: z.string().min(8).max(24),
      email: z.string().email(),
      role: z.enum(['user', 'admin']).optional(),
    });
    userSchema.parse(createUserDto);
    const existingUser = await this.userService.findExistingUser(
      createUserDto.username,
      createUserDto.email,
    );
    if (existingUser) throw new ConflictException('User already exists');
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
      throw new InternalServerErrorException('User not created');
    return res.status(HttpStatus.CREATED).send(response);
  }

  @Get(':id')
  @ApiParam({
    name: 'id',
    description: 'UUID of the user',
    example: 'f8e4c4af-e09b-4f62-b9a9-3555357fefa9',
  })
  @ApiOperation({
    summary: 'Retrieve User Details',
    description:
      'Fetches the details of a specific user by their unique identifier. This operation returns information such as user name, email, and other relevant details.',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    description: 'User found',
    type: ResponseGetByIdUserDto,
  })
  async findOne(
    @Param('id') id: string,
    @Req() req: FastifyRequest,
    @Res() res: FastifyReply,
  ) {
    this.userService.isUuid(id);
    if (req.user.role !== 'admin' && req.user.id !== id)
      throw new ForbiddenException('Forbidden resource');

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
  @ApiOperation({
    summary: 'Update User Information',
    description:
      'Updates the details of a specific user identified by their unique ID. You can modify user attributes such as email, name, or other fields based on the provided data.',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    description: 'User updated',
    type: ResponseUserDto,
  })
  async update(
    @Param('id') id: string,
    @Body() patchUserDto: PatchUserDto,
    @Req() req: FastifyRequest,
    @Res() res: FastifyReply,
  ) {
    this.userService.isValidePathUserDto(patchUserDto);
    if (!canPatchUser(req.user, id, patchUserDto.property))
      throw new ForbiddenException('Forbidden resource');
    this.userService.isUuid(id);
    const response = await this.userService.findOne(id);
    if (response.statusCode === HttpStatus.NOT_FOUND)
      throw new NotFoundException('User not found');
    const previousRole =
      patchUserDto.property === 'role' ? response.data.role : undefined;
    const result = await this.userService.patch(
      id,
      patchUserDto.property,
      patchUserDto.value,
      previousRole,
    );
    if (result.statusCode === HttpStatus.INTERNAL_SERVER_ERROR)
      throw new InternalServerErrorException('User not updated');
    return res.status(HttpStatus.OK).send({
      statusCode: HttpStatus.OK,
      message: 'User updated',
    });
  }

  @Delete(':id')
  @Roles('admin')
  @UseGuards(RolesGuard)
  @ApiParam({
    name: 'id',
    description: 'UUID of the user',
    example: '3daff1e0-faba-4a39-b937-dde0238b0962',
  })
  @ApiOperation({
    summary: 'Remove User',
    description:
      'Deletes a specific user from the system based on the provided user ID. This operation is irreversible and will permanently remove the user from the system.',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    description: 'User deleted',
    type: ResponseUserDto,
  })
  async remove(@Param('id') id: string, @Res() res: FastifyReply) {
    this.userService.isUuid(id);
    const response = await this.userService.findByColumn('id', id, [
      'isActive',
    ]);
    if (!response) throw new NotFoundException('User not found');
    if (!response.isActive)
      throw new ConflictException('User is already inactive');
    const result = await this.userService.remove(id);
    if (result.statusCode === HttpStatus.INTERNAL_SERVER_ERROR)
      throw new InternalServerErrorException('User not deleted');
    return res
      .status(HttpStatus.OK)
      .send({ statusCode: HttpStatus.OK, message: 'User deleted' });
  }
}
