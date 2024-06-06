import {
  Body,
  Controller,
  ForbiddenException,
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
import { ApiCookieAuth, ApiResponse, ApiTags } from '@nestjs/swagger';
import { FastifyReply, FastifyRequest } from 'fastify';
import { AuthGuard } from './auth.guard';

@Controller('auth')
@ApiTags('auth')
@ApiResponse({ status: 500, description: 'Internal server error' })
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('login')
  @ApiResponse({ status: 200, description: 'Login successful' })
  @ApiResponse({ status: 403, description: 'Invalid credentials' })
  @ApiResponse({ status: 404, description: 'User not found' })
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
      throw new ForbiddenException('Invalid credentials');

    const payload = { sub: user.id };

    const accessToken = await this.authService.generateAccessToken(payload);
    const refreshToken = await this.authService.generateRefreshToken(user.id);
    this.authService.setTokensInCookie(res, accessToken, refreshToken);
    return res.status(HttpStatus.OK).send();
  }

  @UseGuards(AuthGuard)
  @ApiCookieAuth()
  @Post('logout')
  @ApiResponse({ status: 200, description: 'Logout successful' })
  @ApiResponse({ status: 401, description: 'No token provide' })
  @ApiResponse({ status: 403, description: 'Invalid token' })
  async logout(@Res() res: FastifyReply) {
    this.authService.clearTokensInCookie(res);
    return res.status(HttpStatus.OK).send();
  }

  @UseGuards(AuthGuard)
  @ApiCookieAuth()
  @Post('refreshToken')
  @ApiResponse({ status: 200, description: 'Refresh token successful' })
  @ApiResponse({ status: 401, description: 'No token provide' })
  @ApiResponse({ status: 403, description: 'Invalid token' })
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
  @ApiCookieAuth()
  @Post('whoIAm')
  @ApiResponse({ status: 200, description: 'Who I am successful' })
  @ApiResponse({ status: 401, description: 'No token provide' })
  @ApiResponse({ status: 403, description: 'Invalid token' })
  async whoIAm(@Res() res: FastifyReply) {
    return res.status(HttpStatus.OK).send({
      statusCode: HttpStatus.OK,
      message: res.request.headers.user,
    });
  }
}
