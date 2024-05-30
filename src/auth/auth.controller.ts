import {
  Body,
  Controller,
  HttpStatus,
  NotFoundException,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { AuthService } from './auth.service';
import { SignInAuthDto } from './dto/sign-in-auth.dto';
import { z } from 'zod';
import { ApiTags } from '@nestjs/swagger';
import { FastifyReply, FastifyRequest } from 'fastify';
import { AuthGuard } from './auth.guard';

@Controller('auth')
@ApiTags('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('login')
  async login(@Body() signInAuthDto: SignInAuthDto, @Res() res: FastifyReply) {
    const signInAuthSchema = z.object({
      username: z.string().min(4).max(50),
      password: z.string().min(1).max(24),
    });

    signInAuthSchema.parse(signInAuthDto);
    const user = await this.authService.findUser(signInAuthDto);
    if (!user) throw new NotFoundException('Invalid credentials');

    const isUserAndPasswordValid = await this.authService.comparePassword(
      signInAuthDto,
      user,
    );

    if (!isUserAndPasswordValid)
      throw new UnauthorizedException('Invalid credentials');

    const payload = { sub: user.id };

    const accessToken = await this.authService.generateAccessToken(payload);
    const refreshToken = await this.authService.generateRefreshToken(user.id);
    this.authService.setTokensInCookie(res, accessToken, refreshToken);
    return res.status(HttpStatus.OK).send();
  }

  @UseGuards(AuthGuard)
  @Post('logout')
  async logout(@Res() res: FastifyReply) {
    this.authService.clearTokensInCookie(res);
    return res.status(HttpStatus.OK).send();
  }

  @UseGuards(AuthGuard)
  @Post('refreshToken')
  async refreshToken(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    const refreshToken = await this.authService.getRefreshTokenFromCookie(req);
    if (!refreshToken) throw new UnauthorizedException('No token provided');

    const payload = await this.authService.verifyRefreshToken(refreshToken);
    const accessToken = await this.authService.generateAccessToken({
      sub: payload.sub,
    });
    this.authService.clearTokensInCookie(res);
    this.authService.setTokensInCookie(res, accessToken, refreshToken);
    return res.status(HttpStatus.OK).send();
  }

  @UseGuards(AuthGuard)
  @Post('whoIAm')
  async whoIAm(@Res() res: FastifyReply) {
    return res.status(HttpStatus.OK).send({
      statusCode: HttpStatus.OK,
      message: res.request.headers.user,
    });
  }
}
