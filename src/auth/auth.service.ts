import { HttpStatus, Inject, Injectable, forwardRef } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { compare, hash } from 'bcrypt';
import { SignInAuthDto } from './dto/sign-in-auth.dto';
import { UserService } from 'src/user/user.service';
import { JwtService } from '@nestjs/jwt';
import { FastifyReply, FastifyRequest } from 'fastify';
import { z, ZodObject } from 'zod';
import { ForgotPasswordAuthDto } from './dto/forgot-password-auth.dto';
import { Repository } from 'typeorm';
import { OneTimePassword } from 'src/user/entities/one-time-password.entity';
import { InjectRepository } from '@nestjs/typeorm';
import { User } from 'src/user/entities/user.entity';
import * as crypto from 'crypto';
import { ChangePasswordAuthDto } from './dto/change-password-auth.dto';
@Injectable()
export class AuthService {
  constructor(
    @Inject(forwardRef(() => UserService))
    private userService: UserService,
    @InjectRepository(OneTimePassword)
    private temporaryPasswordRepository: Repository<OneTimePassword>,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {}
  async hashPassword(password: string): Promise<string> {
    return await hash(password, 10);
  }

  async comparePassword(
    data: SignInAuthDto | ChangePasswordAuthDto,
    user: SignInAuthDto,
  ) {
    return await compare(data.password, user.password);
  }

  async findUser(signInAuthDto?: SignInAuthDto, id?: string) {
    const column = id ? 'id' : 'username';
    const value = id ? id : signInAuthDto.username;
    return await this.userService.findByColumn(column, value);
  }

  async generateAccessToken(payload: any) {
    return this.jwtService.sign(payload);
  }
  async generateRefreshToken(payload: any) {
    return this.jwtService.sign(
      {
        sub: payload,
      },
      {
        privateKey: process.env.JWT_PRIVATE_REFRESH_TOKEN,
        expiresIn: '7d',
      },
    );
  }

  async clearTokensInCookie(res: FastifyReply) {
    res.clearCookie('accessToken').clearCookie('refreshToken');
  }

  async setTokensInCookie(
    res: FastifyReply,
    accessToken: string,
    refreshToken: string,
  ) {
    res.setCookie('accessToken', accessToken, {
      httpOnly: true,
      secure: true,
      sameSite: 'strict',
      path: '/',
      expires: new Date(Date.now() + 1000 * 60 * 60 * 24),
    });
    res.setCookie('refreshToken', refreshToken, {
      httpOnly: true,
      secure: true,
      sameSite: 'strict',
      path: '/',
      expires: new Date(Date.now() + 1000 * 60 * 60 * 24 * 7),
    });
  }

  async getRefreshTokenFromCookie(res: FastifyRequest) {
    return res.cookies.refreshToken;
  }
  async verifyRefreshToken(refreshToken: string) {
    return await this.jwtService.verifyAsync(refreshToken, {
      publicKey: process.env.JWT_PUBLIC_REFRESH_TOKEN,
    });
  }

  isValidForgotPasswordDto(forgotPasswordAuthDto: ForgotPasswordAuthDto) {
    const baseForgotPasswordAuthDtoSchema = z.object({
      property: z.enum(['email', 'username']),
      value: z.string().min(4).max(50),
    });
    let forgotPasswordAuthDtoSchema: ZodObject<any, any>;
    if (forgotPasswordAuthDto.property === 'email')
      forgotPasswordAuthDtoSchema = baseForgotPasswordAuthDtoSchema.extend({
        value: z.string().email(),
      });
    else forgotPasswordAuthDtoSchema = baseForgotPasswordAuthDtoSchema;
    return forgotPasswordAuthDtoSchema.parse(forgotPasswordAuthDto) && true;
  }
  async findExistingUser(forgotPasswordAuthDto: ForgotPasswordAuthDto) {
    return await this.userService.findExistingUser(
      forgotPasswordAuthDto.value,
      forgotPasswordAuthDto.value,
    );
  }

  async generateOTP() {
    const otp = crypto
      .randomBytes(Math.floor(Math.random() * (12 - 8 + 1)) + 8)
      .toString('base64url');
    return otp;
  }

  async findUserForForgotPassword(
    forgotPasswordAuthDto: ForgotPasswordAuthDto,
  ) {
    return await this.userService.findByColumn(
      forgotPasswordAuthDto.property,
      forgotPasswordAuthDto.value,
      ['id', 'email', 'isActive'],
    );
  }

  async createTemporaryPassword(data: User) {
    const ttlMinutes = this.configService.getOrThrow<number>('OTP_TTL_MINUTES');
    const expiresAt = new Date(Date.now() + ttlMinutes * 60_000);
    const temporaryPassword = this.temporaryPasswordRepository.create({
      user: data,
      password: data.password,
      isActive: true,
      expiresAt,
    });

    if (await this.temporaryPasswordRepository.save(temporaryPassword))
      return { statusCode: HttpStatus.CREATED, message: temporaryPassword.id };
    return { statusCode: HttpStatus.INTERNAL_SERVER_ERROR };
  }
  async getUserIdAndEmail(forgotPasswordAuthDto: ForgotPasswordAuthDto) {
    return await this.userService.findByColumn(
      forgotPasswordAuthDto.property,
      forgotPasswordAuthDto.value,
      ['id', 'email'],
    );
  }
  async findTemporaryPassword(user: User) {
    const temporaryPassword = await this.temporaryPasswordRepository.findOne({
      select: ['password', 'id', 'expiresAt'],
      where: {
        user: {
          id: user.id,
        },
        isActive: true,
      },
    });
    if (!temporaryPassword) return { statusCode: HttpStatus.NOT_FOUND };
    if (temporaryPassword.expiresAt.getTime() <= Date.now())
      return { statusCode: HttpStatus.GONE };
    return { statusCode: HttpStatus.OK, message: temporaryPassword.password };
  }

  async deactivateActiveTemporaryPasswords(user: User): Promise<void> {
    await this.temporaryPasswordRepository.update(
      { user: { id: user.id }, isActive: true },
      { isActive: false, deletedAt: new Date() },
    );
  }

  async deleteTemporaryPassword(user: User) {
    const response = await this.temporaryPasswordRepository.update(
      { user, isActive: true },
      { isActive: false, deletedAt: new Date() },
    );
    if (response.affected) return { statusCode: HttpStatus.NO_CONTENT };
    return { statusCode: HttpStatus.INTERNAL_SERVER_ERROR };
  }

  async findUserById(id: string) {
    const response = await this.userService.findOne(id);
    if (response.statusCode === HttpStatus.OK)
      return { statusCode: HttpStatus.OK, user: response.data };
    return { statusCode: HttpStatus.NOT_FOUND };
  }

  async changePassword(user: User, newPassword: string) {
    return await this.userService.patch(user.id, 'password', newPassword);
  }
}
