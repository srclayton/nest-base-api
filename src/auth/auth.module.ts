import { Module, forwardRef } from '@nestjs/common';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { UserModule } from 'src/user/user.module';
import { JwtModule, JwtModuleOptions } from '@nestjs/jwt';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OneTimePassword } from 'src/user/entities/one-time-password.entity';
import { EmailService } from 'src/email/email.service';
@Module({
  imports: [
    TypeOrmModule.forFeature([OneTimePassword]),
    forwardRef(() => UserModule),
    ConfigModule,
    JwtModule.registerAsync({
      imports: [ConfigModule],
      useFactory: async (configService: ConfigService) => {
        const options: JwtModuleOptions = {
          privateKey: configService.get('JWT_PRIVATE_ACCESS_TOKEN'),
          publicKey: configService.get('JWT_PUBLIC_ACCESS_TOKEN'),
          signOptions: {
            expiresIn: '1d',
            algorithm: 'RS256',
          },
          global: true,
        };
        return options;
      },
      inject: [ConfigService],
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, EmailService],
  exports: [AuthService],
})
export class AuthModule {}
