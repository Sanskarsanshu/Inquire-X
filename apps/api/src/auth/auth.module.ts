import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { JwtCookieAuthGuard, RbacGuard } from './auth.guards';
import { AuthService } from './auth.service';

@Module({
  controllers: [AuthController],
  providers: [AuthService, JwtCookieAuthGuard, RbacGuard],
  exports: [AuthService, JwtCookieAuthGuard, RbacGuard],
})
export class AuthModule {}
