import {
  Body,
  Controller,
  ForbiddenException,
  HttpStatus,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  Optional,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
  Inject,
  forwardRef,
} from '@nestjs/common';
import { AuthService } from './auth.service';
import { SignInAuthDto } from './dto/sign-in-auth.dto';
import { z } from 'zod';
import {
  ApiCookieAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { FastifyReply, FastifyRequest } from 'fastify';
import { AuthGuard } from './auth.guard';
import { ForgotPasswordAuthDto } from './dto/forgot-password-auth.dto';
import { EmailService } from 'src/email/email.service';
import { RateLimit } from 'src/common/rate-limit/rate-limit.decorator';
import { User } from 'src/user/entities/user.entity';
import { UserService } from 'src/user/user.service';
import { ChangePasswordAuthDto } from './dto/change-password-auth.dto';
import { ResponseLoginAuthDto } from './dto/response-login-auth.dto';
import { StructuredLoggerService } from 'src/common/logging/structured-logger.service';

const INVALID_CREDENTIALS_BODY = {
  statusCode: HttpStatus.UNAUTHORIZED,
  error: 'Unauthorized',
  message: 'Invalid credentials',
};

const FORGOT_PASSWORD_ACCEPTED_BODY = {
  statusCode: HttpStatus.ACCEPTED,
  message: 'If the account exists, a temporary password has been sent.',
};

@Controller('auth')
@ApiTags('auth')
@ApiResponse({ status: 500, description: 'Internal server error' })
export class AuthController {
  private readonly logger = new Logger(AuthController.name);

  constructor(
    private readonly authService: AuthService,
    private readonly emailService: EmailService,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    @Optional()
    private readonly structuredLogger?: StructuredLoggerService,
  ) {}

  private auditLoginFailure(): void {
    this.structuredLogger?.audit('auth.login', 'failure', AuthController.name, {
      reason: 'invalid_credentials',
    });
  }

  @Post('login')
  @RateLimit('login')
  @ApiOperation({
    summary: 'Login',
    description: 'Login with username and password',
  })
  @ApiResponse({
    status: 200,
    description: 'Login successful',
    type: ResponseLoginAuthDto,
  })
  @ApiResponse({ status: 401, description: 'Invalid credentials' })
  async login(@Body() signInAuthDto: SignInAuthDto, @Res() res: FastifyReply) {
    const signInAuthSchema = z.object({
      username: z.string().min(4).max(50),
      password: z.string().min(1).max(24),
    });

    signInAuthSchema.parse(signInAuthDto);
    const user = await this.authService.findUser(signInAuthDto);
    if (!user || !user.isActive) {
      this.auditLoginFailure();
      return res.status(HttpStatus.UNAUTHORIZED).send(INVALID_CREDENTIALS_BODY);
    }

    const isUserAndPasswordValid = await this.authService.comparePassword(
      signInAuthDto,
      user,
    );
    if (!isUserAndPasswordValid) {
      const otp = await this.authService.findTemporaryPassword(user);
      if (otp.statusCode !== HttpStatus.OK) {
        this.auditLoginFailure();
        return res
          .status(HttpStatus.UNAUTHORIZED)
          .send(INVALID_CREDENTIALS_BODY);
      }
      const isUserAndOtpValid = await this.authService.comparePassword(
        signInAuthDto,
        {
          ...user,
          password: otp.message,
        },
      );
      if (!isUserAndOtpValid) {
        this.auditLoginFailure();
        return res
          .status(HttpStatus.UNAUTHORIZED)
          .send(INVALID_CREDENTIALS_BODY);
      }
    }

    await this.userService.touchLastLogin(user.id);

    const payload = { sub: user.id };
    //@TODO - Implementar redirecionamento para a página de troca de senha
    const accessToken = await this.authService.generateAccessToken(payload);
    const refreshToken = await this.authService.generateRefreshToken(user.id);
    this.authService.setTokensInCookie(res, accessToken, refreshToken);
    this.structuredLogger?.audit('auth.login', 'success', AuthController.name, {
      target_user_id: user.id,
      auth_method: isUserAndPasswordValid ? 'password' : 'otp',
    });
    return res.status(HttpStatus.OK).send({
      statusCode: HttpStatus.OK,
      otp: !isUserAndPasswordValid ? true : false,
    });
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
  async whoIAm(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return res.status(HttpStatus.OK).send({
      statusCode: HttpStatus.OK,
      message: { id: req.user.id, role: req.user.role },
    });
  }

  @Post('forgotPassword')
  @RateLimit('forgotPassword')
  @ApiResponse({
    status: 202,
    description: 'Request accepted if the account exists',
  })
  async forgotPassword(
    @Res() res: FastifyReply,
    @Body() forgotPasswordAuthDto: ForgotPasswordAuthDto,
  ) {
    this.authService.isValidForgotPasswordDto(forgotPasswordAuthDto);
    const user = await this.authService.findUserForForgotPassword(
      forgotPasswordAuthDto,
    );
    if (!user || !user.isActive) {
      this.structuredLogger?.audit(
        'auth.forgot_password_requested',
        'success',
        AuthController.name,
      );
      return res
        .status(HttpStatus.ACCEPTED)
        .send(FORGOT_PASSWORD_ACCEPTED_BODY);
    }

    try {
      await this.authService.deactivateActiveTemporaryPasswords(user);
      const oneTimePassword = await this.authService.generateOTP();
      const hashedPassword =
        await this.authService.hashPassword(oneTimePassword);
      const response = await this.authService.createTemporaryPassword({
        ...user,
        password: hashedPassword,
      });
      if (response.statusCode !== HttpStatus.CREATED) {
        this.logger.error('Temporary password could not be created');
        this.structuredLogger?.audit(
          'auth.forgot_password_requested',
          'success',
          AuthController.name,
        );
        return res
          .status(HttpStatus.ACCEPTED)
          .send(FORGOT_PASSWORD_ACCEPTED_BODY);
      }
      const email = await this.emailService.sendEmail(
        user.email,
        process.env.EMAIL_CCO_ADDRESS || null,
        'Solicitação de Troca de Senha - One Time Password',
        oneTimePassword,
      );
      if (email.statusCode !== HttpStatus.CREATED) {
        this.logger.error('OTP email could not be sent');
      }
    } catch (error) {
      this.logger.error(
        'Failed to process forgotPassword request',
        error instanceof Error ? error.stack : undefined,
      );
    }

    this.structuredLogger?.audit(
      'auth.forgot_password_requested',
      'success',
      AuthController.name,
    );
    return res.status(HttpStatus.ACCEPTED).send(FORGOT_PASSWORD_ACCEPTED_BODY);
  }

  @Post('deleteOTP')
  @UseGuards(AuthGuard)
  async deleteOTP(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    const userId = req.user.id;
    const response = await this.authService.deleteTemporaryPassword({
      id: userId,
    } as User);
    if (response.statusCode !== HttpStatus.NO_CONTENT)
      throw new InternalServerErrorException('Temporary password not deleted');
    return res.status(HttpStatus.OK).send({
      statusCode: HttpStatus.OK,
    });
  }

  @Post('changePassword')
  @UseGuards(AuthGuard)
  async changePassword(
    @Req() req: FastifyRequest,
    @Res() res: FastifyReply,
    @Body() changePasswordDto: ChangePasswordAuthDto,
  ) {
    const changePasswordDtoSchema = z.object({
      password: z.string().min(8).max(24),
      newPassword: z.string().min(8).max(24),
    });
    changePasswordDtoSchema.parse(changePasswordDto);
    const userId = req.user.id;
    const user = await this.authService.findUser(null, userId as string);
    if (!user) throw new NotFoundException('User not found');
    const isPasswordValid = await this.authService.comparePassword(
      changePasswordDto,
      user,
    );
    let isOtpValid;
    if (!isPasswordValid) {
      const otp = await this.authService.findTemporaryPassword(user);
      if (otp.statusCode === HttpStatus.GONE)
        return res
          .status(HttpStatus.UNAUTHORIZED)
          .send(INVALID_CREDENTIALS_BODY);
      if (otp.statusCode !== HttpStatus.OK)
        throw new NotFoundException('Invalid credentials');
      isOtpValid = await this.authService.comparePassword(changePasswordDto, {
        ...user,
        password: otp.message,
      });
      if (!isOtpValid) throw new ForbiddenException('Invalid password');
    }

    const hashedPassword = await this.authService.hashPassword(
      changePasswordDto.newPassword,
    );
    if (isOtpValid) {
      const response = await this.authService.deleteTemporaryPassword(user);
      if (response.statusCode !== HttpStatus.NO_CONTENT)
        throw new InternalServerErrorException(
          'Temporary password not deleted',
        );
    }
    const response = await this.authService.changePassword(
      user,
      hashedPassword,
    );
    if (response.statusCode !== HttpStatus.OK)
      throw new InternalServerErrorException('Password not changed');

    this.structuredLogger?.audit(
      'auth.password_changed',
      'success',
      AuthController.name,
      {
        target_user_id: user.id,
        auth_method: isPasswordValid ? 'password' : 'otp',
      },
    );

    return res.status(HttpStatus.OK).send({
      statusCode: HttpStatus.OK,
    });
  }
}
