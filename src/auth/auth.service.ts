import { Inject, Injectable, forwardRef } from '@nestjs/common';
import { compare, hash } from 'bcrypt';
import { SignInAuthDto } from './dto/sign-in-auth.dto';
import { UserService } from 'src/user/user.service';
import { JwtService } from '@nestjs/jwt';
import { FastifyReply, FastifyRequest } from 'fastify';

@Injectable()
export class AuthService {
  constructor(
    @Inject(forwardRef(() => UserService))
    private userService: UserService,
    private readonly jwtService: JwtService,
  ) {}
  async hashPassword(password: string): Promise<string> {
    return await hash(password, 10);
  }

  async comparePassword(signInAuthDto: SignInAuthDto, user: SignInAuthDto) {
    return await compare(signInAuthDto.password, user.password);
  }

  async findUser(signInAuthDto: SignInAuthDto) {
    return await this.userService.findByColumn(
      'username',
      signInAuthDto.username,
    );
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
    });
    res.setCookie('refreshToken', refreshToken, {
      httpOnly: true,
      secure: true,
      sameSite: 'strict',
      path: '/',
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
}
