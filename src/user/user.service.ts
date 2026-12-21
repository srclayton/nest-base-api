import { HttpStatus, Inject, Injectable, forwardRef } from '@nestjs/common';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { InjectRepository } from '@nestjs/typeorm';
import { FindOneOptions, Repository } from 'typeorm';
import { User } from './entities/user.entity';
import { AuthService } from 'src/auth/auth.service';
import { ZodObject, z } from 'zod';
import { PatchUserDto } from './dto/patch-user.dto';

export type UserAccess = {
  id: string;
  role: string;
  isActive: boolean;
};

@Injectable()
export class UserService {
  constructor(
    @InjectRepository(User)
    private userRepository: Repository<User>,
    @Inject(forwardRef(() => AuthService))
    private authService: AuthService,
  ) {}
  async create(createUserDto: CreateUserDto) {
    const user = this.userRepository.create(createUserDto);
    if (await this.userRepository.save(user))
      return { statusCode: HttpStatus.CREATED, id: user.id };
    return { statusCode: HttpStatus.INTERNAL_SERVER_ERROR };
  }

  findAll() {
    return this.userRepository.find();
  }

  async findOne(id: string) {
    const data = await this.userRepository.findOne({
      select: ['username', 'name', 'email', 'role', 'isActive'],
      where: { id },
    });
    if (!data) return { statusCode: HttpStatus.NOT_FOUND };
    return { statusCode: HttpStatus.OK, data: data };
  }
  async findAccessById(id: string): Promise<UserAccess | null> {
    return await this.userRepository.findOne({
      select: ['id', 'role', 'isActive'],
      where: { id },
    });
  }

  async findExistingUser(user?: string, email?: string) {
    return (await this.userRepository.count({
      where: [{ username: user }, { email: email }],
    })) > 0
      ? true
      : false;
  }

  async findByColumn(
    column: string,
    value: string,
    select?: FindOneOptions<User>['select'],
  ) {
    return await this.userRepository.findOne({
      select: select,
      where: { [column]: value },
    });
  }

  update(id: number, updateUserDto: UpdateUserDto) {
    return `This action updates a #${id} ${updateUserDto} user`;
  }

  async patch(id: string, column: string, value: string) {
    const user = await this.userRepository
      .createQueryBuilder()
      .update(User)
      .set({ [column]: value, updatedAt: new Date() })
      .where({ id })
      .execute();
    if (user.affected === 0)
      return { statusCode: HttpStatus.INTERNAL_SERVER_ERROR };
    return { statusCode: HttpStatus.OK };
  }

  async touchLastLogin(userId: string): Promise<void> {
    const now = new Date();
    await this.userRepository
      .createQueryBuilder()
      .update(User)
      .set({ lastLoginAt: now, updatedAt: now })
      .where({ id: userId })
      .execute();
  }

  async remove(id: string) {
    const response = await this.userRepository.update(id, {
      isActive: false,
      deletedAt: new Date(),
    });
    if (response.affected === 0)
      return { statusCode: HttpStatus.INTERNAL_SERVER_ERROR };
    return { statusCode: HttpStatus.OK };
  }

  isUuid(id: string): boolean {
    const idSchema = z.string().uuid();
    return idSchema.parse(id) && true;
  }
  isValidePathUserDto(patchUserDto: PatchUserDto): boolean {
    const basePatchUserDtoSchema = z.object({
      property: z.enum(['name', 'email', 'role']),
      value: z
        .string()
        .min(3)
        .max(
          patchUserDto.property === 'role'
            ? 20
            : patchUserDto.property === 'name'
              ? 100
              : 50,
        ),
    });
    let patchUserDtoSchema: ZodObject<any, any>;
    switch (patchUserDto.property) {
      case 'role':
        patchUserDtoSchema = basePatchUserDtoSchema.extend({
          value: z.enum(['user', 'admin']),
        });
        break;
      case 'email':
        patchUserDtoSchema = basePatchUserDtoSchema.extend({
          value: z.string().email(),
        });
        break;
      default:
        patchUserDtoSchema = basePatchUserDtoSchema;
    }

    return patchUserDtoSchema.parse(patchUserDto) && true;
  }
}
