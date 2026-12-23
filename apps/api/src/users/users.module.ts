import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Module,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import type { Response } from 'express';
import { AuditService } from '../audit/audit.module';
import { DeactivateAccountDto, DeleteAccountDto, UpdateProfileDto } from '../auth/auth.dto';
import {
  type AuthenticatedRequest,
  JwtCookieAuthGuard,
  RbacGuard,
  RequirePermissions,
  RequireRoles,
} from '../auth/auth.guards';
import { AuthModule } from '../auth/auth.module';
import { clearAuthCookies } from '../common/cookies.util';
import { verifyPassword } from '../common/crypto.util';
import { PrismaService } from '../prisma/prisma.module';
import { ObjectStorageService } from '../rag/storage.service';

@Controller('users')
@UseGuards(JwtCookieAuthGuard)
export class UsersController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly storage: ObjectStorageService,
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

  @Post('me/deactivate')
  @HttpCode(HttpStatus.OK)
  async deactivateMe(
    @Body() dto: DeactivateAccountDto,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const p = req.principal!;
    if (p.roles.includes('ADMIN')) {
      throw new ForbiddenException({
        code: 'ADMIN_SELF_DEACTIVATE_FORBIDDEN',
        message: 'The platform Administrator account cannot be deactivated.',
      });
    }

    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: p.userId },
      select: { id: true, passwordHash: true, advocateProfile: { select: { id: true } } },
    });

    if (user.passwordHash) {
      if (!dto.password || !(await verifyPassword(user.passwordHash, dto.password))) {
        throw new UnauthorizedException({
          code: 'INVALID_CREDENTIALS',
          message: 'Please enter your current password to deactivate your account.',
        });
      }
    }

    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: p.userId },
        data: { accountStatus: 'DEACTIVATED' },
      });
      if (user.advocateProfile) {
        await tx.advocateProfile.update({
          where: { id: user.advocateProfile.id },
          data: {
            profileStatus: 'HIDDEN',
            availabilityStatus: 'UNAVAILABLE',
          },
        });
      }
      await tx.userSession.updateMany({
        where: { userId: p.userId, revokedAt: null },
        data: { revokedAt: now },
      });
    });

    clearAuthCookies(res);

    await this.audit.record({
      actorUserId: p.userId,
      actorRoleSnapshot: p.roles[0] ?? 'USER',
      action: 'ACCOUNT_DEACTIVATED',
      resourceType: 'USER',
      resourceId: p.userId,
      outcome: 'SUCCESS',
      requestId: req.requestId,
      ip: req.ip,
      userAgent: req.header('user-agent') || undefined,
      metadata: dto.reason ? { reason: dto.reason.trim().slice(0, 300) } : undefined,
    });

    return {
      success: true,
      data: { deactivated: true },
      meta: { requestId: req.requestId },
    };
  }

  @Post('me/delete')
  @HttpCode(HttpStatus.OK)
  async deleteMe(
    @Body() dto: DeleteAccountDto,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const p = req.principal!;
    if (p.roles.includes('ADMIN')) {
      throw new ForbiddenException({
        code: 'ADMIN_SELF_DELETE_FORBIDDEN',
        message: 'The platform Administrator account cannot be permanently deleted.',
      });
    }

    if ((dto.confirmation || '').trim().toUpperCase() !== 'DELETE') {
      throw new BadRequestException({
        code: 'CONFIRMATION_REQUIRED',
        message: 'Type DELETE to confirm permanent account deletion.',
      });
    }

    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: p.userId },
      select: { id: true, passwordHash: true, advocateProfile: { select: { id: true } } },
    });

    if (user.passwordHash) {
      if (!dto.password || !(await verifyPassword(user.passwordHash, dto.password))) {
        throw new UnauthorizedException({
          code: 'INVALID_CREDENTIALS',
          message: 'Please enter your current password to permanently delete your account.',
        });
      }
    }

    // Purge all private RAG files from private object storage (S3/R2 or local fallback) & database
    const userDocs = await this.prisma.userDocument.findMany({
      where: { ownerUserId: p.userId },
      select: { id: true, storageProvider: true, storageKey: true, storagePath: true },
    });
    for (const d of userDocs) {
      await this.storage.deletePrivateObject({
        storageProvider: d.storageProvider,
        storageKey: d.storageKey,
        storagePath: d.storagePath,
      });
    }
    await this.storage.removeLocalUserVaultDirectory(p.userId);

    const now = new Date();
    const anonEmail = `deleted-${p.userId}@deleted.inquirex.local`;

    await this.prisma.$transaction(async (tx) => {
      await tx.userDocument.deleteMany({ where: { ownerUserId: p.userId } });
      await tx.authIdentity.deleteMany({ where: { userId: p.userId } });
      await tx.emailVerificationToken.deleteMany({ where: { userId: p.userId } });
      await tx.passwordResetToken.deleteMany({ where: { userId: p.userId } });
      await tx.userSession.updateMany({
        where: { userId: p.userId, revokedAt: null },
        data: { revokedAt: now },
      });
      await tx.userProfile.updateMany({
        where: { userId: p.userId },
        data: { city: null, stateCode: null },
      });
      if (user.advocateProfile) {
        await tx.advocateProfile.update({
          where: { id: user.advocateProfile.id },
          data: {
            publicDisplayName: 'Former Advocate',
            professionalBio: null,
            officeCity: null,
            officeStateCode: null,
            practiceAreas: [],
            courtsOfPractice: [],
            languages: [],
            profileStatus: 'HIDDEN',
            availabilityStatus: 'UNAVAILABLE',
            verificationStatus: 'SUSPENDED',
          },
        });
      }
      await tx.user.update({
        where: { id: p.userId },
        data: {
          email: anonEmail,
          phoneE164: null,
          displayName: 'Deleted Account',
          passwordHash: null,
          mfaEnabled: false,
          mfaSecretEncrypted: null,
          accountStatus: 'DELETION_PENDING',
          deletedAt: now,
        },
      });
    });

    clearAuthCookies(res);

    await this.audit.record({
      actorUserId: p.userId,
      actorRoleSnapshot: p.roles[0] ?? 'USER',
      action: 'ACCOUNT_DELETED',
      resourceType: 'USER',
      resourceId: p.userId,
      outcome: 'SUCCESS',
      requestId: req.requestId,
      ip: req.ip,
      userAgent: req.header('user-agent') || undefined,
      metadata: {
        purgedPrivateDocs: userDocs.length,
        ...(dto.reason ? { reason: dto.reason.trim().slice(0, 300) } : {}),
      },
    });

    return {
      success: true,
      data: { deleted: true, purgedPrivateDocs: userDocs.length },
      meta: { requestId: req.requestId },
    };
  }
}

class AdminUpdateUserStatusDto {
  @IsIn(['ACTIVE', 'SUSPENDED'])
  status!: 'ACTIVE' | 'SUSPENDED';

  @IsString()
  @MinLength(5)
  @MaxLength(400)
  reason!: string;
}

class AdminRevokeSessionsDto {
  @IsOptional()
  @IsString()
  @MaxLength(400)
  reason?: string;
}

class AdminUpdateAdvocateStatusDto {
  @IsIn(['SHOW', 'HIDE', 'SUSPEND', 'RESTORE'])
  action!: 'SHOW' | 'HIDE' | 'SUSPEND' | 'RESTORE';

  @IsString()
  @MinLength(5)
  @MaxLength(400)
  reason!: string;
}

class AdminNotifyAdvocateDto {
  @IsString()
  @MinLength(3)
  @MaxLength(160)
  title!: string;

  @IsString()
  @MinLength(6)
  @MaxLength(1000)
  body!: string;

  @IsOptional()
  @IsIn(['VERIFICATION', 'COMPLIANCE', 'PLATFORM'])
  category?: 'VERIFICATION' | 'COMPLIANCE' | 'PLATFORM';
}

const ANALYTICS_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];
const DAY_MS = 86_400_000;

type AdminRangeKey = '7d' | '30d' | '90d' | '12m';

interface AdminAnalyticsBucket {
  label: string;
  tick: string;
  users: number;
  previousUsers: number;
  advocates: number;
  previousAdvocates: number;
  activity: number;
  previousActivity: number;
}

function buildRangeSeries(
  range: AdminRangeKey,
  nowMs: number,
  userDates: number[],
  advocateDates: number[],
  activityDates: number[],
): {
  points: AdminAnalyticsBucket[];
  summary: {
    usersCur: number;
    usersPrev: number;
    advocatesCur: number;
    advocatesPrev: number;
    activityCur: number;
    activityPrev: number;
  };
} {
  const countInWindow = (arr: number[], start: number, end: number) => {
    let n = 0;
    for (let i = 0; i < arr.length; i++) {
      if (arr[i] >= start && arr[i] < end) n += 1;
    }
    return n;
  };

  const endAnchor = new Date(nowMs);
  endAnchor.setUTCHours(23, 59, 59, 999);
  const endMs = endAnchor.getTime() + 1;

  const points: AdminAnalyticsBucket[] = [];

  if (range === '12m') {
    const curYear = endAnchor.getUTCFullYear();
    const curMonth = endAnchor.getUTCMonth();
    for (let i = 11; i >= 0; i--) {
      const mStart = Date.UTC(curYear, curMonth - i, 1);
      const mEnd = Date.UTC(curYear, curMonth - i + 1, 1);
      const prevStart = Date.UTC(curYear - 1, curMonth - i, 1);
      const prevEnd = Date.UTC(curYear - 1, curMonth - i + 1, 1);
      const d = new Date(mStart);
      const label = `${ANALYTICS_MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
      const tick = ANALYTICS_MONTHS[d.getUTCMonth()];
      points.push({
        label,
        tick,
        users: countInWindow(userDates, mStart, mEnd),
        previousUsers: countInWindow(userDates, prevStart, prevEnd),
        advocates: countInWindow(advocateDates, mStart, mEnd),
        previousAdvocates: countInWindow(advocateDates, prevStart, prevEnd),
        activity: countInWindow(activityDates, mStart, mEnd),
        previousActivity: countInWindow(activityDates, prevStart, prevEnd),
      });
    }
  } else {
    const bucketCount = range === '7d' ? 7 : range === '30d' ? 30 : 13;
    const stepDays = range === '90d' ? 7 : 1;
    const stepMs = stepDays * DAY_MS;
    const spanMs = bucketCount * stepMs;

    for (let i = bucketCount - 1; i >= 0; i--) {
      const bEnd = endMs - i * stepMs;
      const bStart = bEnd - stepMs;
      const pEnd = bEnd - spanMs;
      const pStart = bStart - spanMs;
      const d = new Date(bStart);
      const mon = ANALYTICS_MONTHS[d.getUTCMonth()];
      const day = d.getUTCDate();
      const yr = d.getUTCFullYear();
      const label =
        stepDays === 7 ? `Week of ${mon} ${day}` : `${mon} ${day}, ${yr}`;
      const tick = `${mon} ${day}`;

      points.push({
        label,
        tick,
        users: countInWindow(userDates, bStart, bEnd),
        previousUsers: countInWindow(userDates, pStart, pEnd),
        advocates: countInWindow(advocateDates, bStart, bEnd),
        previousAdvocates: countInWindow(advocateDates, pStart, pEnd),
        activity: countInWindow(activityDates, bStart, bEnd),
        previousActivity: countInWindow(activityDates, pStart, pEnd),
      });
    }
  }

  const summary = points.reduce(
    (acc, p) => {
      acc.usersCur += p.users;
      acc.usersPrev += p.previousUsers;
      acc.advocatesCur += p.advocates;
      acc.advocatesPrev += p.previousAdvocates;
      acc.activityCur += p.activity;
      acc.activityPrev += p.previousActivity;
      return acc;
    },
    {
      usersCur: 0,
      usersPrev: 0,
      advocatesCur: 0,
      advocatesPrev: 0,
      activityCur: 0,
      activityPrev: 0,
    },
  );

  return { points, summary };
}

@Controller('admin')
@UseGuards(JwtCookieAuthGuard, RbacGuard)
export class AdminOpsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  @Get('overview')
  @RequireRoles('ADMIN')
  async overview(@Req() req: AuthenticatedRequest) {
    const twoYearsAgo = new Date(Date.now() - 730 * DAY_MS);

    const [
      totalUsers,
      activeUsers,
      suspendedUsers,
      deactivatedUsers,
      totalAdvocates,
      verifiedAdvocates,
      activePublicAdvocates,
      suspendedAdvocates,
      pendingVerifications,
      docsRequiredVerifications,
      activeAdmins,
      totalMatters,
      activeConversations,
      totalCalls,
      completedCalls,
      totalPrivateVaultDocs,
      enabledFlagsCount,
      totalFlagsCount,
      advocates,
      userTimestamps,
      advocateTimestamps,
      matterTimestamps,
      callTimestamps,
      auditTimestamps,
    ] = await Promise.all([
      this.prisma.userRoleAssignment.count({
        where: { revokedAt: null, role: { code: 'USER' } },
      }),
      this.prisma.user.count({
        where: {
          accountStatus: 'ACTIVE',
          roleAssignments: { some: { revokedAt: null, role: { code: 'USER' } } },
        },
      }),
      this.prisma.user.count({
        where: {
          accountStatus: 'SUSPENDED',
          roleAssignments: { some: { revokedAt: null, role: { code: 'USER' } } },
        },
      }),
      this.prisma.user.count({
        where: {
          accountStatus: { in: ['DEACTIVATED', 'DELETION_PENDING'] },
          roleAssignments: { some: { revokedAt: null, role: { code: 'USER' } } },
        },
      }),
      this.prisma.advocateProfile.count(),
      this.prisma.advocateProfile.count({
        where: { verificationStatus: 'VERIFIED_FOR_PLATFORM_PROFILE' },
      }),
      this.prisma.advocateProfile.count({
        where: {
          verificationStatus: 'VERIFIED_FOR_PLATFORM_PROFILE',
          profileStatus: 'ACTIVE',
          publicListingEnabled: true,
        },
      }),
      this.prisma.advocateProfile.count({
        where: { OR: [{ profileStatus: 'SUSPENDED' }, { verificationStatus: 'SUSPENDED' }] },
      }),
      this.prisma.advocateVerificationApplication.count({
        where: { status: { in: ['SUBMITTED', 'RESUBMITTED', 'UNDER_REVIEW'] } },
      }),
      this.prisma.advocateVerificationApplication.count({
        where: { status: 'ADDITIONAL_INFORMATION_REQUIRED' },
      }),
      this.prisma.userRoleAssignment.count({
        where: { revokedAt: null, role: { code: 'ADMIN' } },
      }),
      this.prisma.legalMatter.count(),
      this.prisma.conversation.count({ where: { status: 'ACTIVE' } }),
      this.prisma.callSession.count(),
      this.prisma.callSession.count({ where: { status: 'COMPLETED' } }),
      this.prisma.userDocument.count(),
      this.prisma.featureFlag.count({ where: { enabled: true } }),
      this.prisma.featureFlag.count(),
      this.prisma.advocateProfile.findMany({
        orderBy: { createdAt: 'desc' },
        take: 150,
        include: {
          user: {
            select: {
              id: true,
              email: true,
              displayName: true,
              accountStatus: true,
              lastLoginAt: true,
            },
          },
          verificationApplications: {
            orderBy: { createdAt: 'desc' },
            take: 1,
            select: { id: true, status: true, stateBarCouncil: true, enrollmentDisplayMask: true },
          },
          _count: {
            select: {
              matters: true,
              conversations: true,
              documents: true,
            },
          },
        },
      }),
      this.prisma.user.findMany({
        where: {
          createdAt: { gte: twoYearsAgo },
          roleAssignments: { some: { revokedAt: null, role: { code: 'USER' } } },
        },
        select: { createdAt: true },
      }),
      this.prisma.advocateProfile.findMany({
        where: { createdAt: { gte: twoYearsAgo } },
        select: { createdAt: true },
      }),
      this.prisma.legalMatter.findMany({
        where: { createdAt: { gte: twoYearsAgo } },
        select: { createdAt: true },
      }),
      this.prisma.callSession.findMany({
        where: { createdAt: { gte: twoYearsAgo } },
        select: { createdAt: true },
      }),
      this.prisma.auditLog.findMany({
        where: { createdAt: { gte: twoYearsAgo } },
        select: { createdAt: true },
        take: 5000,
      }),
    ]);

    const nowMs = Date.now();
    const userMs = userTimestamps.map((r) => r.createdAt.getTime());
    const advocateMs = advocateTimestamps.map((r) => r.createdAt.getTime());
    const activityMs = [
      ...userMs,
      ...advocateMs,
      ...matterTimestamps.map((r) => r.createdAt.getTime()),
      ...callTimestamps.map((r) => r.createdAt.getTime()),
      ...auditTimestamps.map((r) => r.createdAt.getTime()),
    ];

    const analytics = {
      '7d': buildRangeSeries('7d', nowMs, userMs, advocateMs, activityMs),
      '30d': buildRangeSeries('30d', nowMs, userMs, advocateMs, activityMs),
      '90d': buildRangeSeries('90d', nowMs, userMs, advocateMs, activityMs),
      '12m': buildRangeSeries('12m', nowMs, userMs, advocateMs, activityMs),
    };

    return {
      success: true,
      data: {
        counts: {
          totalUsers,
          activeUsers,
          suspendedUsers,
          deactivatedUsers,
          totalAdvocates,
          verifiedAdvocates,
          activePublicAdvocates,
          suspendedAdvocates,
          pendingVerifications,
          docsRequiredVerifications,
          activeAdmins,
          totalMatters,
          activeConversations,
          totalCalls,
          completedCalls,
          totalPrivateVaultDocs,
          enabledFlagsCount,
          totalFlagsCount,
        },
        analytics,
        advocates: advocates.map((a) => ({
          id: a.id,
          userId: a.userId,
          publicDisplayName: a.publicDisplayName,
          email: a.user.email,
          accountStatus: a.user.accountStatus,
          profileStatus: a.profileStatus,
          publicListingEnabled: a.publicListingEnabled,
          isDemoProfile: a.isDemoProfile,
          officeCity: a.officeCity,
          officeStateCode: a.officeStateCode,
          stateBarCouncil: a.stateBarCouncil,
          practiceAreas: a.practiceAreas,
          languages: a.languages,
          availabilityStatus: a.availabilityStatus,
          verificationStatus: a.verificationStatus,
          latestApplicationId: a.verificationApplications[0]?.id ?? null,
          enrollmentDisplayMask: a.verificationApplications[0]?.enrollmentDisplayMask ?? null,
          mattersCount: a._count.matters,
          conversationsCount: a._count.conversations,
          documentsCount: a._count.documents,
          lastLoginAt: a.user.lastLoginAt?.toISOString() ?? null,
          createdAt: a.createdAt.toISOString(),
        })),
      },
      meta: { requestId: req.requestId },
    };
  }

  /**
   * User Account Governance — returns strictly safe account metadata & aggregate counts.
   * NEVER exposes private chat bodies, private attachments, or private RAG document titles/contents.
   */
  @Get('users')
  @RequireRoles('ADMIN')
  async listUsers(
    @Query('q') q: string | undefined,
    @Query('status') status: string | undefined,
    @Req() req: AuthenticatedRequest,
  ) {
    const cleanQ = (q || '').trim();
    const allowedStatuses = new Set([
      'ACTIVE',
      'PENDING_VERIFICATION',
      'SUSPENDED',
      'DEACTIVATED',
      'DELETION_PENDING',
    ]);
    const filterStatus = status && allowedStatuses.has(status) ? status : undefined;

    const users = await this.prisma.user.findMany({
      where: {
        roleAssignments: {
          some: { revokedAt: null, role: { code: 'USER' } },
          none: { revokedAt: null, role: { code: 'ADMIN' } },
        },
        ...(filterStatus
          ? { accountStatus: filterStatus as 'ACTIVE' | 'PENDING_VERIFICATION' | 'SUSPENDED' | 'DEACTIVATED' | 'DELETION_PENDING' }
          : {}),
        ...(cleanQ
          ? {
              OR: [
                { displayName: { contains: cleanQ, mode: 'insensitive' } },
                { email: { contains: cleanQ, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 150,
      select: {
        id: true,
        email: true,
        displayName: true,
        preferredLanguage: true,
        accountStatus: true,
        emailVerifiedAt: true,
        lastLoginAt: true,
        createdAt: true,
        profile: { select: { city: true, stateCode: true } },
        roleAssignments: {
          where: { revokedAt: null },
          select: { role: { select: { code: true } } },
        },
        _count: {
          select: {
            clientMatters: true,
            clientConversations: true,
            privateDocuments: true,
            sessions: true,
          },
        },
      },
    });

    const activeSessionCounts = await this.prisma.userSession.groupBy({
      by: ['userId'],
      where: {
        userId: { in: users.map((u) => u.id) },
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      _count: { _all: true },
    });
    const sessionCountMap = new Map(activeSessionCounts.map((s) => [s.userId, s._count._all]));

    return {
      success: true,
      data: users.map((u) => ({
        id: u.id,
        email: u.email,
        displayName: u.displayName,
        preferredLanguage: u.preferredLanguage,
        accountStatus: u.accountStatus,
        emailVerified: Boolean(u.emailVerifiedAt),
        city: u.profile?.city ?? null,
        stateCode: u.profile?.stateCode ?? null,
        roles: u.roleAssignments.map((r) => r.role.code),
        mattersCount: u._count.clientMatters,
        conversationsCount: u._count.clientConversations,
        privateDocsCount: u._count.privateDocuments,
        activeSessionsCount: sessionCountMap.get(u.id) ?? 0,
        lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
        createdAt: u.createdAt.toISOString(),
      })),
      meta: { requestId: req.requestId },
    };
  }

  @Patch('users/:userId/status')
  @RequireRoles('ADMIN')
  async updateUserStatus(
    @Param('userId', new ParseUUIDPipe()) userId: string,
    @Body() dto: AdminUpdateUserStatusDto,
    @Req() req: AuthenticatedRequest,
  ) {
    const actor = req.principal!;
    const target = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        roleAssignments: {
          where: { revokedAt: null },
          include: { role: { select: { code: true } } },
        },
        advocateProfile: { select: { id: true } },
      },
    });

    if (!target) {
      throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'User account not found.' });
    }
    if (target.roleAssignments.some((r) => r.role.code === 'ADMIN')) {
      throw new ForbiddenException({
        code: 'ADMIN_PROTECTED',
        message: 'Administrator accounts cannot be suspended or modified here.',
      });
    }
    if (target.accountStatus === 'DELETION_PENDING') {
      throw new BadRequestException({
        code: 'ACCOUNT_DELETED',
        message: 'Permanently deleted accounts cannot be reactivated.',
      });
    }

    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: { accountStatus: dto.status },
      });
      if (dto.status === 'SUSPENDED') {
        await tx.userSession.updateMany({
          where: { userId, revokedAt: null },
          data: { revokedAt: now },
        });
        if (target.advocateProfile) {
          await tx.advocateProfile.update({
            where: { id: target.advocateProfile.id },
            data: { profileStatus: 'SUSPENDED', availabilityStatus: 'UNAVAILABLE' },
          });
        }
      }
    });

    await this.audit.record({
      actorUserId: actor.userId,
      actorRoleSnapshot: 'ADMIN',
      action: dto.status === 'SUSPENDED' ? 'ADMIN_USER_SUSPENDED' : 'ADMIN_USER_RESTORED',
      resourceType: 'USER',
      resourceId: userId,
      outcome: 'SUCCESS',
      reasonCode: dto.reason.trim().slice(0, 96),
      requestId: req.requestId,
      ip: req.ip,
      userAgent: req.header('user-agent') || undefined,
      metadata: { nextStatus: dto.status, reason: dto.reason.trim() },
    });

    return {
      success: true,
      data: { userId, accountStatus: dto.status },
      meta: { requestId: req.requestId },
    };
  }

  @Post('users/:userId/revoke-sessions')
  @RequireRoles('ADMIN')
  @HttpCode(HttpStatus.OK)
  async revokeUserSessions(
    @Param('userId', new ParseUUIDPipe()) userId: string,
    @Body() dto: AdminRevokeSessionsDto,
    @Req() req: AuthenticatedRequest,
  ) {
    const actor = req.principal!;
    const target = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        roleAssignments: {
          where: { revokedAt: null },
          include: { role: { select: { code: true } } },
        },
      },
    });
    if (!target) {
      throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'User account not found.' });
    }
    if (target.roleAssignments.some((r) => r.role.code === 'ADMIN') && userId !== actor.userId) {
      throw new ForbiddenException({ code: 'ADMIN_PROTECTED', message: 'Cannot revoke admin sessions.' });
    }

    const res = await this.prisma.userSession.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    await this.audit.record({
      actorUserId: actor.userId,
      actorRoleSnapshot: 'ADMIN',
      action: 'ADMIN_USER_SESSIONS_REVOKED',
      resourceType: 'USER',
      resourceId: userId,
      outcome: 'SUCCESS',
      reasonCode: (dto.reason?.trim() || 'Admin forced session sign-out').slice(0, 96),
      requestId: req.requestId,
      ip: req.ip,
      userAgent: req.header('user-agent') || undefined,
      metadata: { revokedCount: res.count },
    });

    return {
      success: true,
      data: { userId, revokedCount: res.count },
      meta: { requestId: req.requestId },
    };
  }

  @Post('users/:userId/verify-email')
  @RequireRoles('ADMIN')
  @HttpCode(HttpStatus.OK)
  async manuallyVerifyUserEmail(
    @Param('userId', new ParseUUIDPipe()) userId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const actor = req.principal!;
    const target = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, accountStatus: true, emailVerifiedAt: true },
    });
    if (!target) {
      throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'User account not found.' });
    }
    if (target.accountStatus === 'DELETION_PENDING') {
      throw new BadRequestException({ code: 'ACCOUNT_DELETED', message: 'Account is deleted.' });
    }

    await this.prisma.user.update({
      where: { id: userId },
      data: {
        emailVerifiedAt: target.emailVerifiedAt ?? new Date(),
        ...(target.accountStatus === 'PENDING_VERIFICATION' ? { accountStatus: 'ACTIVE' } : {}),
      },
    });

    await this.audit.record({
      actorUserId: actor.userId,
      actorRoleSnapshot: 'ADMIN',
      action: 'ADMIN_USER_EMAIL_VERIFIED',
      resourceType: 'USER',
      resourceId: userId,
      outcome: 'SUCCESS',
      reasonCode: 'MANUAL_ADMIN_VERIFICATION',
      requestId: req.requestId,
      ip: req.ip,
      userAgent: req.header('user-agent') || undefined,
    });

    return {
      success: true,
      data: { userId, emailVerified: true },
      meta: { requestId: req.requestId },
    };
  }

  @Patch('advocates/:profileId/status')
  @RequireRoles('ADMIN')
  async updateAdvocateStatus(
    @Param('profileId', new ParseUUIDPipe()) profileId: string,
    @Body() dto: AdminUpdateAdvocateStatusDto,
    @Req() req: AuthenticatedRequest,
  ) {
    const actor = req.principal!;
    const profile = await this.prisma.advocateProfile.findUnique({
      where: { id: profileId },
      include: { user: { select: { id: true, accountStatus: true } } },
    });
    if (!profile) {
      throw new NotFoundException({
        code: 'ADVOCATE_NOT_FOUND',
        message: 'Advocate profile not found.',
      });
    }

    if (
      dto.action === 'SHOW' &&
      profile.verificationStatus !== 'VERIFIED_FOR_PLATFORM_PROFILE'
    ) {
      throw new BadRequestException({
        code: 'ADVOCATE_NOT_VERIFIED',
        message: 'Only verified advocates can be published in the public directory.',
      });
    }

    const now = new Date();
    let nextProfileStatus = profile.profileStatus;
    let nextVerificationStatus = profile.verificationStatus;
    let nextAccountStatus = profile.user.accountStatus;
    let notifTitle = 'Profile Governance Update';
    let notifBody = dto.reason.trim();

    if (dto.action === 'SHOW') {
      nextProfileStatus = 'ACTIVE';
      notifTitle = 'Public Directory Listing Activated';
      notifBody = `Your advocate profile is now visible in the Inquire-X public directory. Note: ${dto.reason.trim()}`;
    } else if (dto.action === 'HIDE') {
      nextProfileStatus = 'HIDDEN';
      notifTitle = 'Public Directory Listing Hidden by Admin';
      notifBody = `Your advocate profile has been temporarily hidden from public discovery. Reason: ${dto.reason.trim()}`;
    } else if (dto.action === 'SUSPEND') {
      nextProfileStatus = 'SUSPENDED';
      nextVerificationStatus = 'SUSPENDED';
      nextAccountStatus = 'SUSPENDED';
      notifTitle = 'Advocate Account Suspended';
      notifBody = `Your advocate account and public profile have been suspended. Reason: ${dto.reason.trim()}`;
    } else if (dto.action === 'RESTORE') {
      const wasVerified = Boolean(profile.verifiedAt);
      nextProfileStatus = wasVerified ? 'ACTIVE' : 'PENDING_REVIEW';
      nextVerificationStatus = wasVerified ? 'VERIFIED_FOR_PLATFORM_PROFILE' : 'UNDER_REVIEW';
      nextAccountStatus = 'ACTIVE';
      notifTitle = 'Advocate Account Restored';
      notifBody = `Your advocate account has been restored by the platform administrator. Note: ${dto.reason.trim()}`;
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.advocateProfile.update({
        where: { id: profileId },
        data: {
          profileStatus: nextProfileStatus,
          verificationStatus: nextVerificationStatus,
          ...(dto.action === 'SHOW' ? { publicListingEnabled: true } : {}),
          ...(dto.action === 'SUSPEND' ? { availabilityStatus: 'UNAVAILABLE' } : {}),
          ...(dto.action === 'RESTORE' ? { availabilityStatus: 'AVAILABLE' } : {}),
        },
      });
      if (nextAccountStatus !== profile.user.accountStatus) {
        await tx.user.update({
          where: { id: profile.userId },
          data: { accountStatus: nextAccountStatus },
        });
      }
      if (dto.action === 'SUSPEND') {
        await tx.userSession.updateMany({
          where: { userId: profile.userId, revokedAt: null },
          data: { revokedAt: now },
        });
      }
      await tx.advocateNotification.create({
        data: {
          userId: profile.userId,
          category: 'COMPLIANCE',
          title: notifTitle,
          body: notifBody,
        },
      });
    });

    await this.audit.record({
      actorUserId: actor.userId,
      actorRoleSnapshot: 'ADMIN',
      action: `ADMIN_ADVOCATE_${dto.action}`,
      resourceType: 'ADVOCATE_PROFILE',
      resourceId: profileId,
      outcome: 'SUCCESS',
      reasonCode: dto.reason.trim().slice(0, 96),
      requestId: req.requestId,
      ip: req.ip,
      userAgent: req.header('user-agent') || undefined,
      metadata: {
        action: dto.action,
        profileStatus: nextProfileStatus,
        verificationStatus: nextVerificationStatus,
        accountStatus: nextAccountStatus,
      },
    });

    return {
      success: true,
      data: {
        id: profileId,
        profileStatus: nextProfileStatus,
        verificationStatus: nextVerificationStatus,
        accountStatus: nextAccountStatus,
      },
      meta: { requestId: req.requestId },
    };
  }

  @Post('advocates/:profileId/notify')
  @RequireRoles('ADMIN')
  @HttpCode(HttpStatus.OK)
  async notifyAdvocate(
    @Param('profileId', new ParseUUIDPipe()) profileId: string,
    @Body() dto: AdminNotifyAdvocateDto,
    @Req() req: AuthenticatedRequest,
  ) {
    const actor = req.principal!;
    const profile = await this.prisma.advocateProfile.findUnique({
      where: { id: profileId },
      select: { id: true, userId: true },
    });
    if (!profile) {
      throw new NotFoundException({
        code: 'ADVOCATE_NOT_FOUND',
        message: 'Advocate profile not found.',
      });
    }

    const notification = await this.prisma.advocateNotification.create({
      data: {
        userId: profile.userId,
        category: dto.category || 'COMPLIANCE',
        title: dto.title.trim(),
        body: dto.body.trim(),
      },
    });

    await this.audit.record({
      actorUserId: actor.userId,
      actorRoleSnapshot: 'ADMIN',
      action: 'ADMIN_ADVOCATE_NOTIFIED',
      resourceType: 'ADVOCATE_PROFILE',
      resourceId: profileId,
      outcome: 'SUCCESS',
      reasonCode: dto.title.trim().slice(0, 96),
      requestId: req.requestId,
      ip: req.ip,
      userAgent: req.header('user-agent') || undefined,
    });

    return {
      success: true,
      data: { id: notification.id, sent: true },
      meta: { requestId: req.requestId },
    };
  }

  @Get('audit-logs')
  @RequireRoles('ADMIN')
  @RequirePermissions('audit.view')
  async listAuditLogs(
    @Query('q') q: string | undefined,
    @Query('outcome') outcome: string | undefined,
    @Query('role') role: string | undefined,
    @Query('limit') limitRaw: string | undefined,
    @Req() req: AuthenticatedRequest,
  ) {
    const cleanQ = (q || '').trim();
    const limit = Math.min(200, Math.max(10, Number(limitRaw) || 100));
    const allowedOutcomes = new Set(['SUCCESS', 'DENIED', 'FAILURE']);
    const filterOutcome = outcome && allowedOutcomes.has(outcome) ? outcome : undefined;
    const filterRole = role && role !== 'ALL' ? role.trim().toUpperCase() : undefined;

    const logs = await this.prisma.auditLog.findMany({
      where: {
        ...(filterOutcome ? { outcome: filterOutcome as 'SUCCESS' | 'DENIED' | 'FAILURE' } : {}),
        ...(filterRole ? { actorRoleSnapshot: filterRole } : {}),
        ...(cleanQ
          ? {
              OR: [
                { action: { contains: cleanQ, mode: 'insensitive' } },
                { resourceType: { contains: cleanQ, mode: 'insensitive' } },
                { reasonCode: { contains: cleanQ, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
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
