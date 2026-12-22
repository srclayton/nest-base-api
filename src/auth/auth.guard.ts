import {
  CanActivate,
  ExecutionContext,
  Injectable,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { FastifyRequest } from 'fastify';
import { RequestContextService } from 'src/common/logging/request-context.service';
import { UserService } from 'src/user/user.service';

type jwtPayload = {
  sub: string;
  iat: number;
  exp: number;
};

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly userService: UserService,
    @Optional() private readonly requestContext?: RequestContextService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<FastifyRequest>();

    const token =
      request.routeOptions.url === '/auth/refreshToken'
        ? request.cookies.refreshToken
        : request.cookies.accessToken;
    if (!token) {
      throw new UnauthorizedException('No token provided');
    }
    const payload: jwtPayload = await this.jwtService.verifyAsync(token, {
      publicKey:
        request.routeOptions.url === '/auth/refreshToken'
          ? process.env.JWT_PUBLIC_REFRESH_TOKEN
          : process.env.JWT_PUBLIC_ACCESS_TOKEN,
    });
    const access = await this.userService.findAccessById(payload.sub);
    if (!access || !access.isActive) {
      throw new UnauthorizedException('Account is not active');
    }
    request.user = { id: access.id, role: access.role };
    this.requestContext?.setActor({
      type: 'user',
      id: access.id,
      role: access.role,
      auth_method: 'jwt_cookie',
    });
    return true;
  }
}
