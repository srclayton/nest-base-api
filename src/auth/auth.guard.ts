import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { FastifyRequest } from 'fastify';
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
  ) {}
  private request: FastifyRequest;
  async canActivate(context: ExecutionContext): Promise<boolean> {
    this.request = context.switchToHttp().getRequest<FastifyRequest>();

    const token =
      this.request.routeOptions.url === '/auth/refreshToken'
        ? this.request.cookies.refreshToken
        : this.request.cookies.accessToken;
    if (!token) {
      throw new UnauthorizedException('No token provided');
    }
    const payload: jwtPayload = await this.jwtService.verifyAsync(token, {
      publicKey:
        this.request.routeOptions.url === '/auth/refreshToken'
          ? process.env.JWT_PUBLIC_REFRESH_TOKEN
          : process.env.JWT_PUBLIC_ACCESS_TOKEN,
    });
    const access = await this.userService.findAccessById(payload.sub);
    if (!access || !access.isActive) {
      throw new UnauthorizedException('Account is not active');
    }
    this.request.user = { id: access.id, role: access.role };
    this.request.headers.user = payload.sub;
    return true;
  }
}
