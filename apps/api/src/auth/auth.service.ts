import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { AuditService } from '../audit/audit.module';
import {
  base64Url,
  buildTotpOtpAuthUri,
  decryptSecret,
  encryptSecret,
  generateBase32Secret,
  generateOpaqueToken,
  hashPassword,
  sha256Hex,
  verifyPassword,
  verifyTotpCode,
} from '../common/crypto.util';
import { EmailService } from '../common/email.module';
import { PrismaService } from '../prisma/prisma.module';
import type { LoginDto, RegisterDto, ResetPasswordDto, VerifyAdminMfaDto } from './auth.dto';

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
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly email: EmailService,
  ) {}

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

    const webUrl = process.env.WEB_URL || 'http://localhost:3000';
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
      }
  > {
    const email = dto.email.trim().toLowerCase();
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
      await this.audit.record({
        actorUserId: user?.id ?? null,
        actorRoleSnapshot: 'ANONYMOUS',
        action: 'LOGIN_FAILED',
        resourceType: 'AUTH_SESSION',
        outcome: 'DENIED',
        reasonCode: 'INVALID_CREDENTIALS',
        requestId: meta.requestId,
        ip: meta.ip,
        userAgent: meta.userAgent,
      });
      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid email or password.',
      });
    }

    if (user.accountStatus === 'SUSPENDED' || user.accountStatus === 'DEACTIVATED') {
      throw new ForbiddenException({
        code: user.accountStatus === 'SUSPENDED' ? 'ACCOUNT_SUSPENDED' : 'ACCOUNT_DEACTIVATED',
        message: 'This account is currently inactive. Contact support if needed.',
      });
    }

    const roles = user.roleAssignments.map((ra) => ra.role.code);

    // Enforce portal boundary
    if (dto.portal === 'admin' && !roles.includes('ADMIN')) {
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
        message: 'This account does not have administrator privileges.',
      });
    }

    if (dto.portal === 'advocate' && !roles.includes('ADVOCATE')) {
      throw new ForbiddenException({
        code: 'ROLE_NOT_ALLOWED',
        message: 'This account is not registered as an Advocate. Use the User sign-in or apply as an Advocate.',
      });
    }

    // Mandatory MFA enforcement for ADMIN accounts
    if (roles.includes('ADMIN')) {
      if (!user.mfaEnabled || !user.mfaSecretEncrypted) {
        const pendingSecret = generateBase32Secret(20);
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
          otpauthUri: buildTotpOtpAuthUri(user.email, pendingSecret),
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

      if (!verifyTotpCode(decryptedSecret, dto.mfaCode)) {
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
          message: 'Invalid 6-digit authenticator code.',
        });
      }
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    const session = await this.issueSession(user.id, meta);
    const summary = await this.loadUserSummary(user.id);

    await this.audit.record({
      actorUserId: user.id,
      actorRoleSnapshot: roles[0] ?? 'USER',
      action: 'LOGIN_SUCCESS',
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

    const secretToCheck = payload.pendingSecret
      ? payload.pendingSecret
      : user.mfaSecretEncrypted
        ? decryptSecret(user.mfaSecretEncrypted, this.mfaKey())
        : null;

    if (!secretToCheck || !verifyTotpCode(secretToCheck, dto.code)) {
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
        message: 'Invalid 6-digit authenticator code.',
      });
    }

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
      existing.user.accountStatus === 'DEACTIVATED'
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
      select: { id: true, displayName: true, accountStatus: true },
    });

    // Always return generic success to prevent account enumeration
    if (!user || user.accountStatus !== 'ACTIVE') return;

    const rawResetToken = generateOpaqueToken(32);
    await this.prisma.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash: sha256Hex(rawResetToken),
        expiresAt: new Date(Date.now() + 60 * 60 * 1000), // 1 hour
      },
    });

    const webUrl = process.env.WEB_URL || 'http://localhost:3000';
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
        existingIdentity.user.accountStatus === 'DEACTIVATED'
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
      const existingUser = await this.prisma.user.findUnique({ where: { email } });
      if (existingUser) {
        if (
          existingUser.accountStatus === 'SUSPENDED' ||
          existingUser.accountStatus === 'DEACTIVATED'
        ) {
          throw new ForbiddenException({
            code: 'ACCOUNT_SUSPENDED',
            message: 'Account is not active.',
          });
        }
        userId = existingUser.id;
        await this.prisma.authIdentity.create({
          data: {
            userId,
            provider: 'GOOGLE',
            providerSubject: profile.sub,
            providerEmail: email,
            providerEmailVerified: true,
            lastUsedAt: new Date(),
          },
        });
        await this.prisma.user.update({
          where: { id: userId },
          data: { lastLoginAt: new Date(), emailVerifiedAt: existingUser.emailVerifiedAt ?? new Date() },
        });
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
