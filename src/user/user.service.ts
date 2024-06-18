import { HttpStatus, Inject, Injectable, forwardRef } from '@nestjs/common';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from './entities/user.entity';
import { AuthService } from 'src/auth/auth.service';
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
  async findExistingUser(user: string, email: string) {
    return (await this.userRepository.count({
      where: [{ username: user }, { email: email }],
    })) > 0
      ? true
      : false;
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
