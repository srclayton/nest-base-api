import {
  CanActivate,
  ExecutionContext,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { FastifyRequest } from 'fastify';

type jwtPayload = {
  sub: string;
  iat: number;
  exp: number;
};

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly jwtService: JwtService) {}
  private request: FastifyRequest;
  async canActivate(context: ExecutionContext): Promise<boolean> {
    try {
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
      this.request.headers.user = payload.sub;
      return true;
    } catch (error) {
      Logger.warn(
        `[REQUEST] {${this.request.url}, ${this.request.method}} hostname [${this.request.hostname}] ip [${this.request.ip}] statusCode [401] [message: {${error.message}}]`,
      );
      throw new UnauthorizedException(error.message);
    }
  }
}
