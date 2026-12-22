import {
  Body,
  Controller,
  ForbiddenException,
  HttpCode,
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
import {
  ResponseForgotPasswordDto,
  ResponseStatusDto,
  ResponseWhoIAmDto,
} from './dto/response-auth.dto';
import { ErrorCommonDto } from 'src/common/dto/error-common.dto';
import { ApiRateLimited } from 'src/common/swagger/api-rate-limited.decorator';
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
@ApiRateLimited()
@ApiResponse({
  status: HttpStatus.INTERNAL_SERVER_ERROR,
  description: 'Internal server error',
  type: ErrorCommonDto,
})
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
  @HttpCode(HttpStatus.OK)
  @RateLimit('login')
  @ApiOperation({
    summary: 'Login',
    description:
      'Authenticate with username and password (or active OTP) and set httpOnly auth cookies.',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    description: 'Login successful',
    type: ResponseLoginAuthDto,
    headers: {
      'Set-Cookie': {
        description: 'Sets httpOnly accessToken and refreshToken cookies.',
        schema: { type: 'string' },
      },
    },
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'Invalid credentials',
    type: ErrorCommonDto,
  })
  @ApiResponse({
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    description: 'Zod validation error',
    type: ErrorCommonDto,
  })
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
  @ApiCookieAuth('accessToken')
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Logout',
    description: 'Clears authentication cookies.',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    description: 'Logout successful (empty body)',
    headers: {
      'Set-Cookie': {
        description: 'Clears accessToken and refreshToken cookies.',
        schema: { type: 'string' },
      },
    },
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'No token provided or account is not active',
    type: ErrorCommonDto,
  })
  @ApiResponse({
    status: HttpStatus.FORBIDDEN,
    description: 'Invalid token',
    type: ErrorCommonDto,
  })
  async logout(@Res() res: FastifyReply) {
    this.authService.clearTokensInCookie(res);
    return res.status(HttpStatus.OK).send();
  }

  @UseGuards(AuthGuard)
  @ApiCookieAuth('refreshToken')
  @Post('refreshToken')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Refresh access token',
    description:
      'Issues a new access token cookie using the refreshToken httpOnly cookie.',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    description: 'Refresh token successful (empty body)',
    headers: {
      'Set-Cookie': {
        description: 'Rotates accessToken and re-sets refreshToken cookies.',
        schema: { type: 'string' },
      },
    },
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'No token provided or account is not active',
    type: ErrorCommonDto,
  })
  @ApiResponse({
    status: HttpStatus.FORBIDDEN,
    description: 'Invalid token',
    type: ErrorCommonDto,
  })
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
  @ApiCookieAuth('accessToken')
  @Post('whoIAm')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Get current user identity',
    description: 'Returns the authenticated user id and role.',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    description: 'Who I am successful',
    type: ResponseWhoIAmDto,
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'No token provided or account is not active',
    type: ErrorCommonDto,
  })
  @ApiResponse({
    status: HttpStatus.FORBIDDEN,
    description: 'Invalid token',
    type: ErrorCommonDto,
  })
  async whoIAm(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return res.status(HttpStatus.OK).send({
      statusCode: HttpStatus.OK,
      message: { id: req.user.id, role: req.user.role },
    });
  }

  @Post('forgotPassword')
  @HttpCode(HttpStatus.ACCEPTED)
  @RateLimit('forgotPassword')
  @ApiOperation({
    summary: 'Request temporary password',
    description:
      'Accepts a password reset request without revealing whether the account exists.',
  })
  @ApiResponse({
    status: HttpStatus.ACCEPTED,
    description: 'Request accepted if the account exists',
    type: ResponseForgotPasswordDto,
  })
  @ApiResponse({
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    description: 'Zod validation error',
    type: ErrorCommonDto,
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
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthGuard)
  @ApiCookieAuth('accessToken')
  @ApiOperation({
    summary: 'Delete active OTP',
    description:
      'Deletes the active temporary one-time password for the authenticated user.',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    description: 'OTP deleted',
    type: ResponseStatusDto,
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'No token provided or account is not active',
    type: ErrorCommonDto,
  })
  @ApiResponse({
    status: HttpStatus.FORBIDDEN,
    description: 'Invalid token',
    type: ErrorCommonDto,
  })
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
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthGuard)
  @ApiCookieAuth('accessToken')
  @ApiOperation({
    summary: 'Change password',
    description:
      'Changes the authenticated user password using either the current password or an active OTP.',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    description: 'Password changed',
    type: ResponseStatusDto,
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description:
      'No token provided, account is not active, or expired OTP (Invalid credentials)',
    type: ErrorCommonDto,
  })
  @ApiResponse({
    status: HttpStatus.FORBIDDEN,
    description: 'Invalid token or non-matching active OTP',
    type: ErrorCommonDto,
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'User not found or invalid credentials with no active OTP',
    type: ErrorCommonDto,
  })
  @ApiResponse({
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    description: 'Zod validation error',
    type: ErrorCommonDto,
  })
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
