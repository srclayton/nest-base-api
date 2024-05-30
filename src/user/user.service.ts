import { HttpStatus, Inject, Injectable, forwardRef } from '@nestjs/common';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from './entities/user.entity';
import { z } from 'zod';
import { AuthService } from 'src/auth/auth.service';
@Injectable()
export class UserService {
  // private readonly authService: AuthService = new AuthService();
  constructor(
    @InjectRepository(User)
    private userRepository: Repository<User>,
    @Inject(forwardRef(() => AuthService))
    private authService: AuthService,
  ) {}
  async create(createUserDto: CreateUserDto) {
    const userSchema = z.object({
      username: z.string().min(3).max(50),
      name: z.string().min(3).max(100),
      password: z.string().min(3).max(24),
      email: z.string().email(),
      role: z.string().nullable().optional(),
    });
    userSchema.parse(createUserDto);
    const hashedPassword = await this.authService.hashPassword(
      createUserDto.password,
    );
    const createUserDtoWithHashedPassword = {
      ...createUserDto,
      password: hashedPassword,
    };
    const user = this.userRepository.create(createUserDtoWithHashedPassword);
    if (await this.userRepository.save(user))
      return { statusCode: HttpStatus.CREATED, id: user.id };
    return { statusCode: HttpStatus.INTERNAL_SERVER_ERROR };
  }

  findAll() {
    return this.userRepository.find();
  }

  findOne(id: number) {
    return `This action returns a #${id} user`;
  }

  findByColumn(column: string, value: string) {
    return this.userRepository.findOne({ where: { [column]: value } });
  }

  update(id: number, updateUserDto: UpdateUserDto) {
    return `This action updates a #${id} ${updateUserDto} user`;
  }

  remove(id: number) {
    return `This action removes a #${id} user`;
  }
}
