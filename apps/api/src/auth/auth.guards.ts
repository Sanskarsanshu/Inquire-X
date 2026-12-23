import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import jwt from 'jsonwebtoken';
import { ACCESS_COOKIE } from '../common/cookies.util';
import { PrismaService } from '../prisma/prisma.module';

export interface AuthenticatedPrincipal {
  userId: string;
  email: string;
  displayName: string;
  preferredLanguage: string;
  accountStatus: string;
  emailVerified: boolean;
  mfaEnabled: boolean;
  sessionId: string;
  roles: string[];
  permissions: string[];
  advocateVerificationStatus: string | null;
}

export interface AuthenticatedRequest extends Request {
  requestId?: string;
  principal?: AuthenticatedPrincipal;
}

export const ROLES_KEY = 'inquirex_roles';
export const PERMS_KEY = 'inquirex_permissions';

export const RequireRoles = (...roles: string[]) => SetMetadata(ROLES_KEY, roles);
export const RequirePermissions = (...perms: string[]) => SetMetadata(PERMS_KEY, perms);

interface AccessJwtPayload {
  sub: string;
  sid: string;
  typ: string;
}

@Injectable()
export class JwtCookieAuthGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = req.cookies?.[ACCESS_COOKIE];
    if (!token || typeof token !== 'string') {
      throw new UnauthorizedException({
        code: 'AUTHENTICATION_REQUIRED',
        message: 'Authentication required.',
      });
    }

    const secret = process.env.JWT_ACCESS_SECRET;
    if (!secret) {
      throw new UnauthorizedException({
        code: 'AUTHENTICATION_REQUIRED',
        message: 'Authentication service is not configured.',
      });
    }

    let payload: AccessJwtPayload;
    try {
      payload = jwt.verify(token, secret, {
        issuer: process.env.JWT_ISSUER || 'https://api.inquirex.local',
        audience: process.env.JWT_AUDIENCE || 'inquirex-api',
      }) as AccessJwtPayload;
    } catch {
      throw new UnauthorizedException({
        code: 'SESSION_EXPIRED',
        message: 'Session expired or invalid. Please sign in again.',
      });
    }

    if (payload.typ !== 'access' || !payload.sub || !payload.sid) {
      throw new UnauthorizedException({
        code: 'SESSION_EXPIRED',
        message: 'Invalid access token.',
      });
    }

    // Verify session is not revoked/expired AND account is active in PostgreSQL
    const session = await this.prisma.userSession.findUnique({
      where: { id: payload.sid },
      include: {
        user: {
          include: {
            advocateProfile: { select: { verificationStatus: true } },
            roleAssignments: {
              where: { revokedAt: null },
              include: {
                role: {
                  include: {
                    rolePermissions: {
                      include: { permission: true },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });

    if (
      !session ||
      session.revokedAt !== null ||
      session.expiresAt.getTime() <= Date.now() ||
      session.userId !== payload.sub
    ) {
      throw new UnauthorizedException({
        code: 'SESSION_REVOKED',
        message: 'Session has been revoked or expired.',
      });
    }

    const user = session.user;
    if (user.accountStatus === 'SUSPENDED' || user.accountStatus === 'DEACTIVATED') {
      throw new ForbiddenException({
        code: user.accountStatus === 'SUSPENDED' ? 'ACCOUNT_SUSPENDED' : 'ACCOUNT_DEACTIVATED',
        message: 'Your account is not active.',
      });
    }

    const roles = user.roleAssignments.map((ra) => ra.role.code);
    const permissions = Array.from(
      new Set(
        user.roleAssignments.flatMap((ra) =>
          ra.role.rolePermissions.map((rp) => rp.permission.code),
        ),
      ),
    );

    req.principal = {
      userId: user.id,
      email: user.email,
      displayName: user.displayName,
      preferredLanguage: user.preferredLanguage,
      accountStatus: user.accountStatus,
      emailVerified: Boolean(user.emailVerifiedAt),
      mfaEnabled: user.mfaEnabled,
      sessionId: session.id,
      roles,
      permissions,
      advocateVerificationStatus: user.advocateProfile?.verificationStatus ?? null,
    };

    return true;
  }
}

@Injectable()
export class RbacGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const principal = req.principal;
    if (!principal) {
      throw new UnauthorizedException({
        code: 'AUTHENTICATION_REQUIRED',
        message: 'Authentication required.',
      });
    }

    const requiredRoles = this.reflector.getAllAndOverride<string[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (requiredRoles && requiredRoles.length > 0) {
      const hasRole = requiredRoles.some((r) => principal.roles.includes(r));
      if (!hasRole) {
        throw new ForbiddenException({
          code: 'ROLE_NOT_ALLOWED',
          message: 'Your role is not permitted to perform this action.',
        });
      }

      // Defense-in-depth for ADMIN endpoints: enforce single-Admin email & active MFA
      if (requiredRoles.includes('ADMIN') && principal.roles.includes('ADMIN')) {
        const singleAdminEmail = process.env.INITIAL_ADMIN_EMAIL?.trim().toLowerCase();
        if (singleAdminEmail && principal.email.toLowerCase() !== singleAdminEmail) {
          throw new ForbiddenException({
            code: 'ROLE_NOT_ALLOWED',
            message: 'Access restricted to the single authorized Administrator.',
          });
        }
        if (!principal.mfaEnabled) {
          throw new ForbiddenException({
            code: 'MFA_REQUIRED',
            message: 'Administrator multi-factor authentication is required.',
          });
        }
      }
    }

    const requiredPerms = this.reflector.getAllAndOverride<string[]>(PERMS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (requiredPerms && requiredPerms.length > 0) {
      const hasAll = requiredPerms.every((p) => principal.permissions.includes(p));
      if (!hasAll) {
        throw new ForbiddenException({
          code: 'PERMISSION_DENIED',
          message: 'You do not have the required permission.',
        });
      }
    }

    return true;
  }
}
