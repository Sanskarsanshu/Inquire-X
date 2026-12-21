import { Body, Controller, Get, Module, Patch, Req, UseGuards } from '@nestjs/common';
import { AuditService } from '../audit/audit.module';
import { UpdateProfileDto } from '../auth/auth.dto';
import {
  type AuthenticatedRequest,
  JwtCookieAuthGuard,
  RbacGuard,
  RequirePermissions,
  RequireRoles,
} from '../auth/auth.guards';
import { AuthModule } from '../auth/auth.module';
import { PrismaService } from '../prisma/prisma.module';

@Controller('users')
@UseGuards(JwtCookieAuthGuard)
export class UsersController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  @Get('me')
  async getMe(@Req() req: AuthenticatedRequest) {
    const p = req.principal!;
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: p.userId },
      include: { profile: true },
    });
    return {
      success: true,
      data: {
        id: user.id,
        email: user.email,
        displayName: user.displayName,
        preferredLanguage: user.preferredLanguage,
        emailVerified: Boolean(user.emailVerifiedAt),
        accountStatus: user.accountStatus,
        city: user.profile?.city ?? null,
        stateCode: user.profile?.stateCode ?? null,
        roles: p.roles,
        advocateVerificationStatus: p.advocateVerificationStatus,
        createdAt: user.createdAt.toISOString(),
      },
      meta: { requestId: req.requestId },
    };
  }

  @Patch('me')
  async updateMe(@Body() dto: UpdateProfileDto, @Req() req: AuthenticatedRequest) {
    const p = req.principal!;
    await this.prisma.$transaction(async (tx) => {
      if (dto.displayName !== undefined || dto.preferredLanguage !== undefined) {
        await tx.user.update({
          where: { id: p.userId },
          data: {
            ...(dto.displayName !== undefined ? { displayName: dto.displayName.trim() } : {}),
            ...(dto.preferredLanguage !== undefined
              ? { preferredLanguage: dto.preferredLanguage }
              : {}),
          },
        });
      }
      if (dto.city !== undefined || dto.stateCode !== undefined) {
        await tx.userProfile.upsert({
          where: { userId: p.userId },
          create: {
            userId: p.userId,
            city: dto.city?.trim() || null,
            stateCode: dto.stateCode?.trim() || null,
          },
          update: {
            ...(dto.city !== undefined ? { city: dto.city.trim() || null } : {}),
            ...(dto.stateCode !== undefined ? { stateCode: dto.stateCode.trim() || null } : {}),
          },
        });
      }
    });

    await this.audit.record({
      actorUserId: p.userId,
      actorRoleSnapshot: p.roles[0] ?? 'USER',
      action: 'PROFILE_UPDATED',
      resourceType: 'USER',
      resourceId: p.userId,
      outcome: 'SUCCESS',
      requestId: req.requestId,
      ip: req.ip,
      userAgent: req.header('user-agent') || undefined,
    });

    return this.getMe(req);
  }
}

@Controller('admin')
@UseGuards(JwtCookieAuthGuard, RbacGuard)
export class AdminOpsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('audit-logs')
  @RequireRoles('ADMIN')
  @RequirePermissions('audit.view')
  async listAuditLogs(@Req() req: AuthenticatedRequest) {
    const logs = await this.prisma.auditLog.findMany({
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: {
        id: true,
        actorUserId: true,
        actorRoleSnapshot: true,
        action: true,
        resourceType: true,
        resourceId: true,
        outcome: true,
        reasonCode: true,
        requestId: true,
        createdAt: true,
      },
    });
    return {
      success: true,
      data: logs,
      meta: { requestId: req.requestId },
    };
  }

  @Get('feature-flags')
  @RequireRoles('ADMIN')
  @RequirePermissions('platform.settings.manage')
  async listFlags(@Req() req: AuthenticatedRequest) {
    const flags = await this.prisma.featureFlag.findMany({
      orderBy: { key: 'asc' },
    });
    return {
      success: true,
      data: flags,
      meta: { requestId: req.requestId },
    };
  }
}

@Module({
  imports: [AuthModule],
  controllers: [UsersController, AdminOpsController],
})
export class UsersModule {}
