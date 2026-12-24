import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import QRCode from 'qrcode';
import { AuditService } from '../audit/audit.module';
import {
  base64Url,
  buildTotpOtpAuthUri,
  decryptSecret,
  encryptSecret,
  generateBase32Secret,
  generateOpaqueToken,
  generateTotpCode,
  hashPassword,
  sha256Hex,
  timingSafeEqualStr,
  verifyPassword,
} from '../common/crypto.util';
import { EmailService } from '../common/email.module';
import { ApiUsageService } from '../telemetry/api-usage.module';
import { PrismaService } from '../prisma/prisma.module';
import type {
  ChangePasswordDto,
  LoginDto,
  RegisterDto,
  ResetPasswordDto,
  VerifyAdminMfaDto,
} from './auth.dto';

export interface SessionBundle {
  accessToken: string;
  refreshToken: string;
  csrfToken: string;
  accessTtlMs: number;
  refreshTtlMs: number;
  sessionId: string;
  expiresAt: string;
}

export interface UserSummaryDto {
  id: string;
  email: string;
  displayName: string;
  preferredLanguage: string;
  accountStatus: string;
  emailVerified: boolean;
  mfaEnabled: boolean;
  roles: string[];
  permissions: string[];
  advocateVerificationStatus: string | null;
}

interface RequestContextMeta {
  requestId?: string;
  ip?: string;
  userAgent?: string;
}

interface MfaChallengePayload {
  sub: string;
  typ: 'admin_mfa_challenge';
  pendingSecret?: string;
}

@Injectable()
export class AuthService {
  private readonly failedAttempts = new Map<string, { count: number; firstAt: number; lockedUntil: number }>();
  private readonly lastUsedTotpStep = new Map<string, number>();

  private static readonly MAX_FAILED_ATTEMPTS = 5;
  private static readonly ATTEMPT_WINDOW_MS = 15 * 60 * 1000;
  private static readonly LOCKOUT_MS = 15 * 60 * 1000;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly email: EmailService,
    private readonly apiUsage: ApiUsageService,
  ) {}

  private checkLockout(key: string): void {
    const entry = this.failedAttempts.get(key);
    if (!entry) return;
    const now = Date.now();
    if (entry.lockedUntil > now) {
      const minsLeft = Math.max(1, Math.ceil((entry.lockedUntil - now) / 60_000));
      throw new HttpException(
        {
          code: 'ACCOUNT_LOCKED',
          message: `Too many failed sign-in attempts. Try again in ${minsLeft} minute${minsLeft > 1 ? 's' : ''}.`,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    if (now - entry.firstAt > AuthService.ATTEMPT_WINDOW_MS) {
      this.failedAttempts.delete(key);
    }
  }

  private recordFailure(key: string): boolean {
    const now = Date.now();
    const prev = this.failedAttempts.get(key);
    if (!prev || now - prev.firstAt > AuthService.ATTEMPT_WINDOW_MS) {
      this.failedAttempts.set(key, { count: 1, firstAt: now, lockedUntil: 0 });
      return false;
    }
    const nextCount = prev.count + 1;
    const lockedUntil = nextCount >= AuthService.MAX_FAILED_ATTEMPTS ? now + AuthService.LOCKOUT_MS : 0;
    this.failedAttempts.set(key, { count: nextCount, firstAt: prev.firstAt, lockedUntil });
    return lockedUntil > 0;
  }

  private clearFailures(key: string): void {
    this.failedAttempts.delete(key);
  }

  /** RFC 6238 TOTP check with single-use step replay prevention */
  private verifyAndConsumeTotp(userId: string, base32Secret: string, inputCode: string): boolean {
    const trimmed = inputCode.trim();
    if (!/^\d{6}$/.test(trimmed)) return false;
    const baseStep = Math.floor(Date.now() / 1000 / 30);
    const lastStep = this.lastUsedTotpStep.get(userId) ?? -Infinity;

    for (let offset = -1; offset <= 1; offset++) {
      const candidateStep = baseStep + offset;
      if (candidateStep <= lastStep) continue;
      const expected = generateTotpCode(base32Secret, offset);
      if (timingSafeEqualStr(expected, trimmed)) {
        this.lastUsedTotpStep.set(userId, candidateStep);
        return true;
      }
    }
    return false;
  }

  extractOAuthPortalFromState(stateCookie: string | undefined): 'user' | 'advocate' {
    if (!stateCookie) return 'user';
    try {
      const decoded = jwt.verify(stateCookie, this.accessSecret()) as { portal?: string };
      return decoded.portal === 'advocate' ? 'advocate' : 'user';
    } catch {
      return 'user';
    }
  }

  private accessSecret(): string {
    const s = process.env.JWT_ACCESS_SECRET;
    if (!s) throw new Error('JWT_ACCESS_SECRET is required');
    return s;
  }

  private mfaKey(): string {
    const k = process.env.MFA_ENCRYPTION_KEY;
    if (!k) throw new Error('MFA_ENCRYPTION_KEY is required');
    return k;
  }

  private refreshTtlDays(): number {
    const parsed = Number(process.env.REFRESH_TOKEN_TTL_DAYS || '14');
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 14;
  }

  private accessTtlMs(): number {
    return 10 * 60 * 1000; // 10 minutes
  }

  private signAccessToken(userId: string, sessionId: string): string {
    return jwt.sign({ sub: userId, sid: sessionId, typ: 'access' }, this.accessSecret(), {
      expiresIn: (process.env.JWT_ACCESS_TTL || '10m') as jwt.SignOptions['expiresIn'],
      issuer: process.env.JWT_ISSUER || 'https://api.inquirex.local',
      audience: process.env.JWT_AUDIENCE || 'inquirex-api',
    });
  }

  private async ensureRole(code: 'USER' | 'ADVOCATE' | 'ADMIN') {
    const names = {
      USER: 'Platform User',
      ADVOCATE: 'Legal Advocate',
      ADMIN: 'Platform Administrator',
    };
    return this.prisma.role.upsert({
      where: { code },
      update: {},
      create: { code, name: names[code], isSystem: true },
    });
  }

  async loadUserSummary(userId: string): Promise<UserSummaryDto> {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      include: {
        advocateProfile: { select: { verificationStatus: true } },
        roleAssignments: {
          where: { revokedAt: null },
          include: {
            role: {
              include: {
                rolePermissions: { include: { permission: true } },
              },
            },
          },
        },
      },
    });

    const roles = user.roleAssignments.map((ra) => ra.role.code);
    const permissions = Array.from(
      new Set(
        user.roleAssignments.flatMap((ra) =>
          ra.role.rolePermissions.map((rp) => rp.permission.code),
        ),
      ),
    );

    return {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      preferredLanguage: user.preferredLanguage,
      accountStatus: user.accountStatus,
      emailVerified: Boolean(user.emailVerifiedAt),
      mfaEnabled: user.mfaEnabled,
      roles,
      permissions,
      advocateVerificationStatus: user.advocateProfile?.verificationStatus ?? null,
    };
  }

  private async issueSession(userId: string, meta: RequestContextMeta): Promise<SessionBundle> {
    const refreshToken = generateOpaqueToken(32);
    const csrfToken = generateOpaqueToken(24);
    const refreshTtlMs = this.refreshTtlDays() * 24 * 60 * 60 * 1000;
    const expiresAt = new Date(Date.now() + refreshTtlMs);

    const session = await this.prisma.userSession.create({
      data: {
        userId,
        sessionTokenHash: sha256Hex(refreshToken),
        ipHash: meta.ip ? sha256Hex(meta.ip) : null,
        userAgentSummary: meta.userAgent ? meta.userAgent.slice(0, 200) : null,
        expiresAt,
        lastSeenAt: new Date(),
      },
    });

    const accessToken = this.signAccessToken(userId, session.id);

    return {
      accessToken,
      refreshToken,
      csrfToken,
      accessTtlMs: this.accessTtlMs(),
      refreshTtlMs,
      sessionId: session.id,
      expiresAt: expiresAt.toISOString(),
    };
  }

  async register(
    dto: RegisterDto,
    meta: RequestContextMeta,
  ): Promise<{ user: UserSummaryDto; session: SessionBundle; verificationEmailSent: boolean }> {
    if (!dto.termsAccepted) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'You must accept the Terms of Use and Privacy Policy.',
      });
    }

    const email = dto.email.trim().toLowerCase();
    const existing = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true },
    });

    if (existing) {
      throw new ConflictException({
        code: 'DUPLICATE_RESOURCE',
        message: 'Unable to complete registration with those details. Try signing in instead.',
      });
    }

    const passwordHash = await hashPassword(dto.password);
    const isAdvocateApplicant = dto.portal === 'advocate';
    const userRole = await this.ensureRole('USER');
    const advocateRole = isAdvocateApplicant ? await this.ensureRole('ADVOCATE') : null;

    const created = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email,
          passwordHash,
          displayName: dto.fullName.trim(),
          preferredLanguage: dto.preferredLanguage ?? 'en',
          accountStatus: 'ACTIVE',
          lastLoginAt: new Date(),
          profile: { create: { countryCode: 'IN' } },
          consentRecords: {
            create: {
              consentType: 'TERMS_AND_PRIVACY',
              policyVersion: dto.privacyPolicyVersion || '2026-12',
              captureMethod: 'WEB_REGISTRATION',
              ipHash: meta.ip ? sha256Hex(meta.ip) : null,
            },
          },
        },
      });

      await tx.userRoleAssignment.create({
        data: {
          userId: user.id,
          roleId: isAdvocateApplicant && advocateRole ? advocateRole.id : userRole.id,
        },
      });

      if (isAdvocateApplicant) {
        await tx.advocateProfile.create({
          data: {
            userId: user.id,
            publicDisplayName: dto.fullName.trim(),
            officeCity: dto.officeCity?.trim() || null,
            profileStatus: 'DRAFT',
            verificationStatus: 'NOT_SUBMITTED',
          },
        });
      }

      return user;
    });

    // Generate single-use hashed email verification token
    const rawVerifyToken = generateOpaqueToken(32);
    await this.prisma.emailVerificationToken.create({
      data: {
        userId: created.id,
        tokenHash: sha256Hex(rawVerifyToken),
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      },
    });

    const webUrl = (process.env.WEB_URL || 'http://localhost:3000')
      .split(',')[0]
      .trim()
      .replace(/\/+$/, '');
    const verifyUrl = `${webUrl}/auth/verify-email?token=${rawVerifyToken}`;
    const emailRes = await this.email.sendTransactionalEmail({
      to: email,
      subject: 'Verify your Inquire-X email address',
      html: `<p>Welcome to <strong>Inquire-X</strong>, ${created.displayName}.</p><p>Click the link below to verify your email address (valid for 24 hours):</p><p><a href="${verifyUrl}">Verify Email Address</a></p><p>If you did not create this account, you can safely ignore this email.</p>`,
    });

    const session = await this.issueSession(created.id, meta);
    const summary = await this.loadUserSummary(created.id);

    await this.audit.record({
      actorUserId: created.id,
      actorRoleSnapshot: isAdvocateApplicant ? 'ADVOCATE' : 'USER',
      action: isAdvocateApplicant ? 'ADVOCATE_APPLICANT_REGISTERED' : 'USER_REGISTERED',
      resourceType: 'USER',
      resourceId: created.id,
      outcome: 'SUCCESS',
      requestId: meta.requestId,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });

    return { user: summary, session, verificationEmailSent: emailRes.sent };
  }

  async login(
    dto: LoginDto,
    meta: RequestContextMeta,
  ): Promise<
    | { mfaRequired: false; user: UserSummaryDto; session: SessionBundle }
    | {
        mfaRequired: true;
        mfaEnrollmentRequired: boolean;
        challengeToken: string;
        totpSecret?: string;
        otpauthUri?: string;
        qrCodeDataUrl?: string;
      }
  > {
    const email = dto.email.trim().toLowerCase();
    const lockKey = `login:${email}`;
    this.checkLockout(lockKey);

    const user = await this.prisma.user.findUnique({
      where: { email },
      include: {
        roleAssignments: {
          where: { revokedAt: null },
          include: { role: true },
        },
      },
    });

    const valid = await verifyPassword(user?.passwordHash ?? null, dto.password);
    if (!user || !valid) {
      const lockedNow = this.recordFailure(lockKey);
      await this.audit.record({
        actorUserId: user?.id ?? null,
        actorRoleSnapshot: 'ANONYMOUS',
        action: lockedNow ? 'LOGIN_LOCKED_OUT' : 'LOGIN_FAILED',
        resourceType: 'AUTH_SESSION',
        outcome: 'DENIED',
        reasonCode: lockedNow ? 'TOO_MANY_FAILED_ATTEMPTS' : 'INVALID_CREDENTIALS',
        requestId: meta.requestId,
        ip: meta.ip,
        userAgent: meta.userAgent,
      });
      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid email or password.',
      });
    }

    if (
      user.accountStatus === 'SUSPENDED' ||
      user.accountStatus === 'DEACTIVATED' ||
      user.accountStatus === 'DELETION_PENDING'
    ) {
      throw new ForbiddenException({
        code:
          user.accountStatus === 'SUSPENDED'
            ? 'ACCOUNT_SUSPENDED'
            : user.accountStatus === 'DELETION_PENDING'
              ? 'ACCOUNT_DELETED'
              : 'ACCOUNT_DEACTIVATED',
        message:
          user.accountStatus === 'DELETION_PENDING'
            ? 'This account has been permanently deleted.'
            : 'This account is currently inactive. Contact support if needed.',
      });
    }

    const roles = user.roleAssignments.map((ra) => ra.role.code);
    const portal = dto.portal ?? 'user';

    // STRICT 3-PORTAL BOUNDARY + SINGLE-ADMIN INVARIANT
    const configuredSingleAdmin = process.env.INITIAL_ADMIN_EMAIL?.trim().toLowerCase();
    if (roles.includes('ADMIN') && portal !== 'admin') {
      await this.audit.record({
        actorUserId: user.id,
        actorRoleSnapshot: 'ADMIN',
        action: 'ADMIN_WRONG_PORTAL_BLOCKED',
        resourceType: 'AUTH_SESSION',
        outcome: 'DENIED',
        reasonCode: 'ADMIN_PORTAL_REQUIRED',
        requestId: meta.requestId,
        ip: meta.ip,
        userAgent: meta.userAgent,
      });
      throw new ForbiddenException({
        code: 'ADMIN_PORTAL_REQUIRED',
        message: 'Administrator accounts must sign in through the dedicated Admin Console.',
      });
    }

    if (portal === 'admin') {
      const isAuthorizedSingleAdmin =
        roles.includes('ADMIN') &&
        (!configuredSingleAdmin || user.email.toLowerCase() === configuredSingleAdmin);

      if (!isAuthorizedSingleAdmin) {
        await this.audit.record({
          actorUserId: user.id,
          actorRoleSnapshot: roles[0] ?? 'USER',
          action: 'ADMIN_LOGIN_DENIED',
          resourceType: 'ADMIN_CONSOLE',
          outcome: 'DENIED',
          reasonCode: 'ROLE_NOT_ALLOWED',
          requestId: meta.requestId,
          ip: meta.ip,
          userAgent: meta.userAgent,
        });
        throw new ForbiddenException({
          code: 'ROLE_NOT_ALLOWED',
          message:
            'Access restricted: only the single authorized platform Administrator can sign in here.',
        });
      }
    }

    if (portal === 'advocate' && !roles.includes('ADVOCATE')) {
      throw new ForbiddenException({
        code: 'ROLE_NOT_ALLOWED',
        message:
          'This account is not registered as an Advocate. Switch to the Apply tab to create an Advocate account.',
      });
    }

    // Mandatory MFA enforcement for the single ADMIN account
    if (roles.includes('ADMIN')) {
      if (!user.mfaEnabled || !user.mfaSecretEncrypted) {
        const pendingSecret = generateBase32Secret(20);
        const otpauthUri = buildTotpOtpAuthUri(user.email, pendingSecret);
        const qrCodeDataUrl = await QRCode.toDataURL(otpauthUri, {
          width: 220,
          margin: 1,
          color: { dark: '#101c2c', light: '#ffffff' },
        });
        const challengeToken = jwt.sign(
          { sub: user.id, typ: 'admin_mfa_challenge', pendingSecret } satisfies MfaChallengePayload,
          this.accessSecret(),
          { expiresIn: '10m' },
        );
        return {
          mfaRequired: true,
          mfaEnrollmentRequired: true,
          challengeToken,
          totpSecret: pendingSecret,
          otpauthUri,
          qrCodeDataUrl,
        };
      }

      const decryptedSecret = decryptSecret(user.mfaSecretEncrypted, this.mfaKey());
      if (!dto.mfaCode) {
        const challengeToken = jwt.sign(
          { sub: user.id, typ: 'admin_mfa_challenge' } satisfies MfaChallengePayload,
          this.accessSecret(),
          { expiresIn: '5m' },
        );
        return {
          mfaRequired: true,
          mfaEnrollmentRequired: false,
          challengeToken,
        };
      }

      if (!this.verifyAndConsumeTotp(user.id, decryptedSecret, dto.mfaCode)) {
        this.recordFailure(lockKey);
        await this.audit.record({
          actorUserId: user.id,
          actorRoleSnapshot: 'ADMIN',
          action: 'ADMIN_MFA_FAILED',
          resourceType: 'ADMIN_CONSOLE',
          outcome: 'DENIED',
          reasonCode: 'INVALID_MFA_CODE',
          requestId: meta.requestId,
          ip: meta.ip,
          userAgent: meta.userAgent,
        });
        throw new UnauthorizedException({
          code: 'INVALID_MFA_CODE',
          message: 'Invalid or already-used 6-digit authenticator code.',
        });
      }
    }

    this.clearFailures(lockKey);

    await this.prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    const session = await this.issueSession(user.id, meta);
    const summary = await this.loadUserSummary(user.id);

    await this.audit.record({
      actorUserId: user.id,
      actorRoleSnapshot: roles[0] ?? 'USER',
      action: roles.includes('ADMIN') ? 'ADMIN_LOGIN_SUCCESS' : 'LOGIN_SUCCESS',
      resourceType: 'AUTH_SESSION',
      resourceId: session.sessionId,
      outcome: 'SUCCESS',
      requestId: meta.requestId,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });

    return { mfaRequired: false, user: summary, session };
  }

  async verifyAdminMfa(
    dto: VerifyAdminMfaDto,
    meta: RequestContextMeta,
  ): Promise<{ user: UserSummaryDto; session: SessionBundle }> {
    let payload: MfaChallengePayload;
    try {
      payload = jwt.verify(dto.challengeToken, this.accessSecret()) as MfaChallengePayload;
    } catch {
      throw new UnauthorizedException({
        code: 'MFA_CHALLENGE_EXPIRED',
        message: 'MFA verification window expired. Please sign in again.',
      });
    }

    if (payload.typ !== 'admin_mfa_challenge' || !payload.sub) {
      throw new UnauthorizedException({
        code: 'MFA_CHALLENGE_INVALID',
        message: 'Invalid MFA challenge.',
      });
    }

    const user = await this.prisma.user.findUnique({ where: { id: payload.sub } });
    if (!user || user.accountStatus !== 'ACTIVE') {
      throw new UnauthorizedException({
        code: 'AUTHENTICATION_REQUIRED',
        message: 'Account is not active.',
      });
    }

    const mfaLockKey = `mfa:${user.id}`;
    this.checkLockout(mfaLockKey);

    const secretToCheck = payload.pendingSecret
      ? payload.pendingSecret
      : user.mfaSecretEncrypted
        ? decryptSecret(user.mfaSecretEncrypted, this.mfaKey())
        : null;

    if (!secretToCheck || !this.verifyAndConsumeTotp(user.id, secretToCheck, dto.code)) {
      this.recordFailure(mfaLockKey);
      await this.audit.record({
        actorUserId: user.id,
        actorRoleSnapshot: 'ADMIN',
        action: 'ADMIN_MFA_FAILED',
        resourceType: 'ADMIN_CONSOLE',
        outcome: 'DENIED',
        reasonCode: 'INVALID_MFA_CODE',
        requestId: meta.requestId,
        ip: meta.ip,
        userAgent: meta.userAgent,
      });
      throw new UnauthorizedException({
        code: 'INVALID_MFA_CODE',
        message: 'Invalid or already-used 6-digit authenticator code.',
      });
    }

    this.clearFailures(mfaLockKey);
    this.clearFailures(`login:${user.email.toLowerCase()}`);

    if (payload.pendingSecret) {
      await this.prisma.user.update({
        where: { id: user.id },
        data: {
          mfaEnabled: true,
          mfaSecretEncrypted: encryptSecret(payload.pendingSecret, this.mfaKey()),
          lastLoginAt: new Date(),
        },
      });
      await this.audit.record({
        actorUserId: user.id,
        actorRoleSnapshot: 'ADMIN',
        action: 'ADMIN_MFA_ENROLLED',
        resourceType: 'USER',
        resourceId: user.id,
        outcome: 'SUCCESS',
        requestId: meta.requestId,
        ip: meta.ip,
        userAgent: meta.userAgent,
      });
    } else {
      await this.prisma.user.update({
        where: { id: user.id },
        data: { lastLoginAt: new Date() },
      });
    }

    const session = await this.issueSession(user.id, meta);
    const summary = await this.loadUserSummary(user.id);

    await this.audit.record({
      actorUserId: user.id,
      actorRoleSnapshot: 'ADMIN',
      action: 'ADMIN_LOGIN_SUCCESS',
      resourceType: 'AUTH_SESSION',
      resourceId: session.sessionId,
      outcome: 'SUCCESS',
      requestId: meta.requestId,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });

    return { user: summary, session };
  }

  async refresh(
    rawRefreshToken: string | undefined,
    meta: RequestContextMeta,
  ): Promise<{ user: UserSummaryDto; session: SessionBundle }> {
    if (!rawRefreshToken) {
      throw new UnauthorizedException({
        code: 'AUTHENTICATION_REQUIRED',
        message: 'Refresh session is missing.',
      });
    }

    const tokenHash = sha256Hex(rawRefreshToken);
    const existing = await this.prisma.userSession.findUnique({
      where: { sessionTokenHash: tokenHash },
      include: { user: true },
    });

    if (!existing) {
      throw new UnauthorizedException({
        code: 'SESSION_EXPIRED',
        message: 'Session is invalid.',
      });
    }

    // Reuse detection: if an already-revoked refresh token is replayed, revoke ALL sessions!
    if (existing.revokedAt !== null) {
      await this.prisma.userSession.updateMany({
        where: { userId: existing.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await this.audit.record({
        actorUserId: existing.userId,
        actorRoleSnapshot: 'USER',
        action: 'REFRESH_TOKEN_REUSE_DETECTED',
        resourceType: 'AUTH_SESSION',
        resourceId: existing.id,
        outcome: 'DENIED',
        reasonCode: 'ALL_SESSIONS_REVOKED',
        requestId: meta.requestId,
        ip: meta.ip,
        userAgent: meta.userAgent,
      });
      throw new UnauthorizedException({
        code: 'SESSION_REVOKED',
        message: 'Session was revoked for security. Please sign in again.',
      });
    }

    if (existing.expiresAt.getTime() <= Date.now()) {
      throw new UnauthorizedException({
        code: 'SESSION_EXPIRED',
        message: 'Session expired. Please sign in again.',
      });
    }

    if (
      existing.user.accountStatus === 'SUSPENDED' ||
      existing.user.accountStatus === 'DEACTIVATED' ||
      existing.user.accountStatus === 'DELETION_PENDING'
    ) {
      await this.prisma.userSession.update({
        where: { id: existing.id },
        data: { revokedAt: new Date() },
      });
      throw new ForbiddenException({
        code: 'ACCOUNT_SUSPENDED',
        message: 'Account is not active.',
      });
    }

    // Rotate: revoke old session and issue fresh one
    await this.prisma.userSession.update({
      where: { id: existing.id },
      data: { revokedAt: new Date() },
    });

    const session = await this.issueSession(existing.userId, meta);
    const summary = await this.loadUserSummary(existing.userId);
    return { user: summary, session };
  }

  async logout(rawRefreshToken: string | undefined, meta: RequestContextMeta): Promise<void> {
    if (!rawRefreshToken) return;
    const tokenHash = sha256Hex(rawRefreshToken);
    const found = await this.prisma.userSession.findUnique({
      where: { sessionTokenHash: tokenHash },
      select: { id: true, userId: true, revokedAt: true },
    });
    if (!found || found.revokedAt) return;

    await this.prisma.userSession.update({
      where: { id: found.id },
      data: { revokedAt: new Date() },
    });

    await this.audit.record({
      actorUserId: found.userId,
      actorRoleSnapshot: 'USER',
      action: 'LOGOUT',
      resourceType: 'AUTH_SESSION',
      resourceId: found.id,
      outcome: 'SUCCESS',
      requestId: meta.requestId,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });
  }

  async verifyEmail(rawToken: string, meta: RequestContextMeta): Promise<void> {
    const tokenHash = sha256Hex(rawToken);
    const record = await this.prisma.emailVerificationToken.findUnique({
      where: { tokenHash },
    });

    if (!record || record.usedAt !== null || record.expiresAt.getTime() <= Date.now()) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'Verification link is invalid or has expired.',
      });
    }

    await this.prisma.$transaction([
      this.prisma.emailVerificationToken.update({
        where: { id: record.id },
        data: { usedAt: new Date() },
      }),
      this.prisma.user.update({
        where: { id: record.userId },
        data: { emailVerifiedAt: new Date() },
      }),
    ]);

    await this.audit.record({
      actorUserId: record.userId,
      actorRoleSnapshot: 'USER',
      action: 'EMAIL_VERIFIED',
      resourceType: 'USER',
      resourceId: record.userId,
      outcome: 'SUCCESS',
      requestId: meta.requestId,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });
  }

  async forgotPassword(rawEmail: string, meta: RequestContextMeta): Promise<void> {
    const email = rawEmail.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email },
      include: {
        roleAssignments: {
          where: { revokedAt: null },
          include: { role: true },
        },
      },
    });

    // Always return generic success to prevent account enumeration.
    // Never issue self-service email password resets for the single ADMIN account.
    if (!user || user.accountStatus !== 'ACTIVE') return;
    const isAdmin = user.roleAssignments.some((ra) => ra.role.code === 'ADMIN');
    if (isAdmin) {
      await this.audit.record({
        actorUserId: user.id,
        actorRoleSnapshot: 'ADMIN',
        action: 'ADMIN_PASSWORD_RESET_BLOCKED',
        resourceType: 'USER',
        resourceId: user.id,
        outcome: 'DENIED',
        reasonCode: 'ADMIN_SELF_RESET_DISABLED',
        requestId: meta.requestId,
        ip: meta.ip,
        userAgent: meta.userAgent,
      });
      return;
    }

    const rawResetToken = generateOpaqueToken(32);
    await this.prisma.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash: sha256Hex(rawResetToken),
        expiresAt: new Date(Date.now() + 60 * 60 * 1000), // 1 hour
      },
    });

    const webUrl = (process.env.WEB_URL || 'http://localhost:3000')
      .split(',')[0]
      .trim()
      .replace(/\/+$/, '');
    const resetUrl = `${webUrl}/auth/reset-password?token=${rawResetToken}`;
    await this.email.sendTransactionalEmail({
      to: email,
      subject: 'Reset your Inquire-X password',
      html: `<p>Hello ${user.displayName},</p><p>Use this single-use link to reset your password (expires in 1 hour):</p><p><a href="${resetUrl}">Reset Password</a></p><p>If you did not request a password reset, you can safely ignore this message.</p>`,
    });

    await this.audit.record({
      actorUserId: user.id,
      actorRoleSnapshot: 'USER',
      action: 'PASSWORD_RESET_REQUESTED',
      resourceType: 'USER',
      resourceId: user.id,
      outcome: 'SUCCESS',
      requestId: meta.requestId,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });
  }

  async resetPassword(dto: ResetPasswordDto, meta: RequestContextMeta): Promise<void> {
    const tokenHash = sha256Hex(dto.token);
    const record = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash },
    });

    if (!record || record.usedAt !== null || record.expiresAt.getTime() <= Date.now()) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'Password reset link is invalid or has expired.',
      });
    }

    const passwordHash = await hashPassword(dto.newPassword);

    await this.prisma.$transaction([
      this.prisma.passwordResetToken.update({
        where: { id: record.id },
        data: { usedAt: new Date() },
      }),
      this.prisma.user.update({
        where: { id: record.userId },
        data: { passwordHash },
      }),
      // Revoke all active sessions after password reset
      this.prisma.userSession.updateMany({
        where: { userId: record.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);

    await this.audit.record({
      actorUserId: record.userId,
      actorRoleSnapshot: 'USER',
      action: 'PASSWORD_RESET_COMPLETED',
      resourceType: 'USER',
      resourceId: record.userId,
      outcome: 'SUCCESS',
      requestId: meta.requestId,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });
  }

  async changePassword(
    userId: string,
    currentSessionId: string,
    dto: ChangePasswordDto,
    meta: RequestContextMeta,
  ): Promise<{ revokedOtherSessions: number }> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        roleAssignments: { where: { revokedAt: null }, include: { role: true } },
      },
    });
    if (!user || user.accountStatus !== 'ACTIVE') {
      throw new UnauthorizedException({
        code: 'AUTHENTICATION_REQUIRED',
        message: 'Account is not active.',
      });
    }

    const ok = await verifyPassword(user.passwordHash, dto.currentPassword);
    if (!ok) {
      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: 'Current password is incorrect.',
      });
    }

    if (dto.currentPassword === dto.newPassword) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'New password must be different from your current password.',
      });
    }

    const nextHash = await hashPassword(dto.newPassword);
    const [, revoked] = await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        data: { passwordHash: nextHash },
      }),
      this.prisma.userSession.updateMany({
        where: {
          userId,
          id: { not: currentSessionId },
          revokedAt: null,
        },
        data: { revokedAt: new Date() },
      }),
    ]);

    const primaryRole = user.roleAssignments[0]?.role.code ?? 'USER';
    await this.audit.record({
      actorUserId: userId,
      actorRoleSnapshot: primaryRole,
      action: 'PASSWORD_CHANGED',
      resourceType: 'USER',
      resourceId: userId,
      outcome: 'SUCCESS',
      requestId: meta.requestId,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });

    return { revokedOtherSessions: revoked.count };
  }

  async resendVerificationEmail(
    userId: string,
    meta: RequestContextMeta,
  ): Promise<{ sent: boolean; alreadyVerified: boolean }> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, displayName: true, emailVerifiedAt: true },
    });
    if (!user) {
      throw new UnauthorizedException({
        code: 'AUTHENTICATION_REQUIRED',
        message: 'Account not found.',
      });
    }
    if (user.emailVerifiedAt) {
      return { sent: false, alreadyVerified: true };
    }

    await this.prisma.emailVerificationToken.updateMany({
      where: { userId, usedAt: null },
      data: { usedAt: new Date() },
    });

    const rawVerifyToken = generateOpaqueToken(32);
    await this.prisma.emailVerificationToken.create({
      data: {
        userId,
        tokenHash: sha256Hex(rawVerifyToken),
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      },
    });

    const webUrl = (process.env.WEB_URL || 'http://localhost:3000')
      .split(',')[0]
      .trim()
      .replace(/\/+$/, '');
    const verifyUrl = `${webUrl}/auth/verify-email?token=${rawVerifyToken}`;
    const emailRes = await this.email.sendTransactionalEmail({
      to: user.email,
      subject: 'Verify your Inquire-X email address',
      html: `<p>Hello ${user.displayName},</p><p>Click the link below to verify your Inquire-X email address (valid for 24 hours):</p><p><a href="${verifyUrl}">Verify Email Address</a></p>`,
    });

    await this.audit.record({
      actorUserId: userId,
      actorRoleSnapshot: 'ADVOCATE',
      action: 'EMAIL_VERIFICATION_RESENT',
      resourceType: 'USER',
      resourceId: userId,
      outcome: 'SUCCESS',
      requestId: meta.requestId,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });

    return { sent: emailRes.sent, alreadyVerified: false };
  }

  async revokeOtherSessions(
    userId: string,
    currentSessionId: string,
    roleSnapshot: string,
    meta: RequestContextMeta,
  ): Promise<{ revokedCount: number }> {
    const res = await this.prisma.userSession.updateMany({
      where: {
        userId,
        id: { not: currentSessionId },
        revokedAt: null,
      },
      data: { revokedAt: new Date() },
    });

    await this.audit.record({
      actorUserId: userId,
      actorRoleSnapshot: roleSnapshot,
      action: 'OTHER_SESSIONS_REVOKED',
      resourceType: 'AUTH_SESSION',
      resourceId: currentSessionId,
      outcome: 'SUCCESS',
      requestId: meta.requestId,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });

    return { revokedCount: res.count };
  }

  /** Google OAuth 2.0 with PKCE (S256) + signed state cookie */
  buildGoogleAuthUrl(portal: 'user' | 'advocate'): { url: string; stateCookieValue: string } {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    const redirectUri = process.env.GOOGLE_CALLBACK_URL;
    if (!clientId || !redirectUri) {
      throw new BadRequestException({
        code: 'OAUTH_NOT_CONFIGURED',
        message: 'Google OAuth credentials are not configured.',
      });
    }

    const state = generateOpaqueToken(20);
    const codeVerifier = base64Url(crypto.randomBytes(32));
    const codeChallenge = base64Url(crypto.createHash('sha256').update(codeVerifier).digest());

    const stateCookieValue = jwt.sign(
      { state, codeVerifier, portal },
      this.accessSecret(),
      { expiresIn: '10m' },
    );

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      prompt: 'select_account',
    });

    return {
      url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
      stateCookieValue,
    };
  }

  async handleGoogleCallback(
    code: string,
    state: string,
    stateCookie: string | undefined,
    meta: RequestContextMeta,
  ): Promise<{ user: UserSummaryDto; session: SessionBundle; redirectPath: string }> {
    if (!stateCookie) {
      throw new UnauthorizedException({
        code: 'OAUTH_STATE_INVALID',
        message: 'OAuth state cookie missing or expired.',
      });
    }

    let stored: { state: string; codeVerifier: string; portal: 'user' | 'advocate' };
    try {
      stored = jwt.verify(stateCookie, this.accessSecret()) as {
        state: string;
        codeVerifier: string;
        portal: 'user' | 'advocate';
      };
    } catch {
      throw new UnauthorizedException({
        code: 'OAUTH_STATE_INVALID',
        message: 'OAuth state expired. Please try signing in again.',
      });
    }

    if (stored.state !== state) {
      throw new UnauthorizedException({
        code: 'OAUTH_STATE_MISMATCH',
        message: 'OAuth state mismatch.',
      });
    }

    const oauthStartMs = Date.now();
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: process.env.GOOGLE_CLIENT_ID || '',
        client_secret: process.env.GOOGLE_CLIENT_SECRET || '',
        redirect_uri: process.env.GOOGLE_CALLBACK_URL || '',
        grant_type: 'authorization_code',
        code_verifier: stored.codeVerifier,
      }),
    });

    this.apiUsage.record({
      provider: 'GOOGLE_OAUTH',
      service: 'oauth_token',
      envKeyName: 'GOOGLE_CLIENT_SECRET',
      model: 'oauth2-pkce',
      statusCode: tokenRes.status,
      success: tokenRes.ok,
      latencyMs: Date.now() - oauthStartMs,
      inputUnits: 1,
      unitType: 'logins',
      errorCode: tokenRes.ok ? null : `HTTP_${tokenRes.status}`,
    });

    if (!tokenRes.ok) {
      throw new UnauthorizedException({
        code: 'OAUTH_EXCHANGE_FAILED',
        message: 'Unable to exchange Google OAuth authorization code.',
      });
    }

    const tokenJson = (await tokenRes.json()) as { access_token?: string };
    if (!tokenJson.access_token) {
      throw new UnauthorizedException({
        code: 'OAUTH_EXCHANGE_FAILED',
        message: 'Google OAuth did not return an access token.',
      });
    }

    const userInfoRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: `Bearer ${tokenJson.access_token}` },
    });

    if (!userInfoRes.ok) {
      throw new UnauthorizedException({
        code: 'OAUTH_PROFILE_FAILED',
        message: 'Unable to verify Google profile.',
      });
    }

    const profile = (await userInfoRes.json()) as {
      sub?: string;
      email?: string;
      email_verified?: boolean;
      name?: string;
    };

    if (!profile.sub || !profile.email || !profile.email_verified) {
      throw new UnauthorizedException({
        code: 'EMAIL_NOT_VERIFIED',
        message: 'Google account must have a verified email address.',
      });
    }

    const email = profile.email.trim().toLowerCase();
    const displayName = (profile.name || email.split('@')[0]).slice(0, 120);

    // 1. Check existing AuthIdentity
    const existingIdentity = await this.prisma.authIdentity.findUnique({
      where: {
        provider_providerSubject: { provider: 'GOOGLE', providerSubject: profile.sub },
      },
      include: { user: true },
    });

    let userId: string;

    if (existingIdentity) {
      if (
        existingIdentity.user.accountStatus === 'SUSPENDED' ||
        existingIdentity.user.accountStatus === 'DEACTIVATED' ||
        existingIdentity.user.accountStatus === 'DELETION_PENDING'
      ) {
        throw new ForbiddenException({
          code: 'ACCOUNT_SUSPENDED',
          message: 'Account is not active.',
        });
      }
      userId = existingIdentity.userId;
      await this.prisma.authIdentity.update({
        where: { id: existingIdentity.id },
        data: { lastUsedAt: new Date() },
      });
      await this.prisma.user.update({
        where: { id: userId },
        data: { lastLoginAt: new Date(), emailVerifiedAt: existingIdentity.user.emailVerifiedAt ?? new Date() },
      });
    } else {
      // 2. Link by verified email or create new account (NEVER auto-grant ADMIN!)
      const existingUser = await this.prisma.user.findUnique({
        where: { email },
        include: {
          roleAssignments: { where: { revokedAt: null }, include: { role: true } },
        },
      });
      if (existingUser) {
        if (
          existingUser.accountStatus === 'SUSPENDED' ||
          existingUser.accountStatus === 'DEACTIVATED' ||
          existingUser.accountStatus === 'DELETION_PENDING'
        ) {
          throw new ForbiddenException({
            code: 'ACCOUNT_SUSPENDED',
            message: 'Account is not active.',
          });
        }

        // Block ADMIN accounts BEFORE creating any authIdentity or mutating credentials
        const existingRoles = existingUser.roleAssignments.map((ra) => ra.role.code);
        if (existingRoles.includes('ADMIN')) {
          throw new ForbiddenException({
            code: 'ADMIN_OAUTH_FORBIDDEN',
            message:
              'Administrator accounts must sign in with email, password, and MFA at /admin/login.',
          });
        }

        userId = existingUser.id;
        const wasUnverifiedPasswordAccount =
          !existingUser.emailVerifiedAt && Boolean(existingUser.passwordHash);

        await this.prisma.$transaction(async (tx) => {
          await tx.authIdentity.create({
            data: {
              userId,
              provider: 'GOOGLE',
              providerSubject: profile.sub!,
              providerEmail: email,
              providerEmailVerified: true,
              lastUsedAt: new Date(),
            },
          });

          if (wasUnverifiedPasswordAccount) {
            // Prevent pre-account-takeover: clear unverified attacker-set password and revoke active sessions
            await tx.user.update({
              where: { id: userId },
              data: {
                passwordHash: null,
                emailVerifiedAt: new Date(),
                lastLoginAt: new Date(),
              },
            });
            await tx.userSession.updateMany({
              where: { userId, revokedAt: null },
              data: { revokedAt: new Date() },
            });
            await tx.passwordResetToken.updateMany({
              where: { userId, usedAt: null },
              data: { usedAt: new Date() },
            });
            await tx.emailVerificationToken.updateMany({
              where: { userId, usedAt: null },
              data: { usedAt: new Date() },
            });
          } else {
            await tx.user.update({
              where: { id: userId },
              data: {
                lastLoginAt: new Date(),
                emailVerifiedAt: existingUser.emailVerifiedAt ?? new Date(),
              },
            });
          }
        });

        if (wasUnverifiedPasswordAccount) {
          await this.audit.record({
            actorUserId: userId,
            actorRoleSnapshot: existingRoles[0] ?? 'USER',
            action: 'GOOGLE_OAUTH_UNVERIFIED_PASSWORD_CLEARED',
            resourceType: 'AUTH_SESSION',
            resourceId: userId,
            outcome: 'SUCCESS',
            reasonCode: 'PRE_TAKEOVER_MITIGATION',
            requestId: meta.requestId,
            ip: meta.ip,
            userAgent: meta.userAgent,
          });
        }
      } else {
        const isAdvocate = stored.portal === 'advocate';
        const userRole = await this.ensureRole('USER');
        const advocateRole = isAdvocate ? await this.ensureRole('ADVOCATE') : null;

        const created = await this.prisma.$transaction(async (tx) => {
          const u = await tx.user.create({
            data: {
              email,
              displayName,
              preferredLanguage: 'en',
              accountStatus: 'ACTIVE',
              emailVerifiedAt: new Date(),
              lastLoginAt: new Date(),
              profile: { create: { countryCode: 'IN' } },
              authIdentities: {
                create: {
                  provider: 'GOOGLE',
                  providerSubject: profile.sub!,
                  providerEmail: email,
                  providerEmailVerified: true,
                  lastUsedAt: new Date(),
                },
              },
              consentRecords: {
                create: {
                  consentType: 'TERMS_AND_PRIVACY',
                  policyVersion: '2026-12',
                  captureMethod: 'GOOGLE_OAUTH',
                  ipHash: meta.ip ? sha256Hex(meta.ip) : null,
                },
              },
            },
          });

          await tx.userRoleAssignment.create({
            data: {
              userId: u.id,
              roleId: isAdvocate && advocateRole ? advocateRole.id : userRole.id,
            },
          });

          if (isAdvocate) {
            await tx.advocateProfile.create({
              data: {
                userId: u.id,
                publicDisplayName: displayName,
                profileStatus: 'DRAFT',
                verificationStatus: 'NOT_SUBMITTED',
              },
            });
          }

          return u;
        });

        userId = created.id;
      }
    }

    const existingSummary = await this.loadUserSummary(userId);

    // Block ADMIN accounts from bypassing MFA via Google OAuth
    if (existingSummary.roles.includes('ADMIN')) {
      throw new ForbiddenException({
        code: 'ADMIN_OAUTH_FORBIDDEN',
        message: 'Administrator accounts must sign in with email, password, and MFA at /admin/login.',
      });
    }

    // Allow any existing non-admin User signing in via /advocate/login to onboard as an Advocate
    if (stored.portal === 'advocate' && !existingSummary.roles.includes('ADVOCATE')) {
      const advocateRole = await this.ensureRole('ADVOCATE');
      await this.prisma.$transaction(async (tx) => {
        await tx.userRoleAssignment.upsert({
          where: { userId_roleId: { userId, roleId: advocateRole.id } },
          update: { revokedAt: null },
          create: { userId, roleId: advocateRole.id },
        });
        await tx.advocateProfile.upsert({
          where: { userId },
          update: {},
          create: {
            userId,
            publicDisplayName: existingSummary.displayName,
            profileStatus: 'DRAFT',
            verificationStatus: 'NOT_SUBMITTED',
          },
        });
      });
    }

    const session = await this.issueSession(userId, meta);
    const summary = await this.loadUserSummary(userId);

    await this.audit.record({
      actorUserId: userId,
      actorRoleSnapshot: summary.roles[0] ?? 'USER',
      action: 'GOOGLE_OAUTH_LOGIN_SUCCESS',
      resourceType: 'AUTH_SESSION',
      resourceId: session.sessionId,
      outcome: 'SUCCESS',
      requestId: meta.requestId,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });

    const redirectPath =
      stored.portal === 'advocate' && summary.roles.includes('ADVOCATE')
        ? '/advocate/dashboard'
        : '/user/dashboard';

    return { user: summary, session, redirectPath };
  }
}
