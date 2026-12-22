import {
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  Optional,
  forwardRef,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { InjectRepository } from '@nestjs/typeorm';
import { FindOneOptions, Repository } from 'typeorm';
import { User } from './entities/user.entity';
import { AuthService } from 'src/auth/auth.service';
import { RedisService } from 'src/common/redis/redis.service';
import { ZodObject, z } from 'zod';
import { PatchUserDto } from './dto/patch-user.dto';
import { StructuredLoggerService } from 'src/common/logging/structured-logger.service';

export type UserAccess = {
  id: string;
  role: string;
  isActive: boolean;
};

function accessCacheKey(id: string): string {
  return `user:access:${id}`;
}

function parseCachedAccess(raw: string, expectedId: string): UserAccess | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      Array.isArray(parsed)
    ) {
      return null;
    }
    const candidate = parsed as Record<string, unknown>;
    if (
      candidate.id !== expectedId ||
      typeof candidate.role !== 'string' ||
      typeof candidate.isActive !== 'boolean'
    ) {
      return null;
    }
    return {
      id: candidate.id,
      role: candidate.role,
      isActive: candidate.isActive,
    };
  } catch {
    return null;
  }
}

@Injectable()
export class UserService {
  private readonly logger = new Logger(UserService.name);

  constructor(
    @InjectRepository(User)
    private userRepository: Repository<User>,
    @Inject(forwardRef(() => AuthService))
    private authService: AuthService,
    private redisService: RedisService,
    private configService: ConfigService,
    @Optional()
    private readonly structuredLogger?: StructuredLoggerService,
  ) {}
  async create(createUserDto: CreateUserDto) {
    const user = this.userRepository.create(createUserDto);
    const saved = await this.userRepository.save(user);
    if (saved) {
      this.structuredLogger?.audit(
        'user.created',
        'success',
        UserService.name,
        {
          target_user_id: saved.id ?? user.id,
          assigned_role: saved.role ?? user.role,
        },
      );
      return { statusCode: HttpStatus.CREATED, id: saved.id ?? user.id };
    }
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
    const key = accessCacheKey(id);
    try {
      const cached = await this.redisService.get(key);
      if (cached !== null) {
        const parsed = parseCachedAccess(cached, id);
        if (parsed) return parsed;
        this.logger.warn(`Ignoring malformed cached user access for ${id}`);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(
        `Redis get failed for user access ${id}, falling back to DB: ${message}`,
      );
    }

    const row = await this.userRepository.findOne({
      select: ['id', 'role', 'isActive'],
      where: { id },
    });
    if (!row) return null;

    const access: UserAccess = {
      id: row.id,
      role: row.role,
      isActive: row.isActive,
    };
    const ttlSeconds = this.configService.get<number>(
      'REDIS_ROLE_CACHE_TTL_SECONDS',
    );
    try {
      await this.redisService.set(key, JSON.stringify(access), ttlSeconds);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`Redis set failed for user access ${id}: ${message}`);
    }
    return access;
  }

  private async invalidateAccessCache(id: string): Promise<void> {
    try {
      await this.redisService.del(accessCacheKey(id));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`Redis del failed for user access ${id}: ${message}`);
    }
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

  async patch(
    id: string,
    column: string,
    value: string,
    previousRole?: string,
  ) {
    const user = await this.userRepository
      .createQueryBuilder()
      .update(User)
      .set({ [column]: value, updatedAt: new Date() })
      .where({ id })
      .execute();
    if (user.affected === 0)
      return { statusCode: HttpStatus.INTERNAL_SERVER_ERROR };
    if (column === 'role') {
      await this.invalidateAccessCache(id);
      if ((user.affected ?? 0) > 0) {
        const auditMeta: Record<string, unknown> = {
          target_user_id: id,
          new_role: value,
        };
        if (previousRole !== undefined) {
          auditMeta.previous_role = previousRole;
        }
        this.structuredLogger?.audit(
          'user.role_changed',
          'success',
          UserService.name,
          auditMeta,
        );
      }
    }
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
    await this.invalidateAccessCache(id);
    if ((response.affected ?? 0) > 0) {
      this.structuredLogger?.audit(
        'user.deleted',
        'success',
        UserService.name,
        {
          target_user_id: id,
        },
      );
    }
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
