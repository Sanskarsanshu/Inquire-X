import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import {
  clearAuthCookies,
  clearOAuthStateCookie,
  OAUTH_STATE_COOKIE,
  REFRESH_COOKIE,
  setAuthCookies,
  setCsrfCookie,
  setOAuthStateCookie,
} from '../common/cookies.util';
import { generateOpaqueToken } from '../common/crypto.util';
import type { RequestWithMeta } from '../common/http.filter';
import { PrismaService } from '../prisma/prisma.module';
import {
  ChangePasswordDto,
  ForgotPasswordDto,
  LoginDto,
  RegisterDto,
  ResetPasswordDto,
  VerifyAdminMfaDto,
  VerifyEmailDto,
} from './auth.dto';
import { type AuthenticatedRequest, JwtCookieAuthGuard } from './auth.guards';
import { AuthService } from './auth.service';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly prisma: PrismaService,
  ) {}

  private reqMeta(req: RequestWithMeta) {
    return {
      requestId: req.requestId,
      ip: req.ip,
      userAgent: req.header('user-agent') || undefined,
    };
  }

  @Get('csrf')
  getCsrf(@Req() req: RequestWithMeta, @Res({ passthrough: true }) res: Response) {
    const token = generateOpaqueToken(24);
    setCsrfCookie(res, token);
    return {
      success: true,
      data: { csrfToken: token },
      meta: { requestId: req.requestId },
    };
  }

  @Post('register')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async register(
    @Body() dto: RegisterDto,
    @Req() req: RequestWithMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { user, session, verificationEmailSent } = await this.auth.register(
      dto,
      this.reqMeta(req),
    );
    setAuthCookies(res, session);
    return {
      success: true,
      data: {
        user,
        session: { expiresAt: session.expiresAt },
        verificationRequired: !user.emailVerified,
        verificationEmailSent,
      },
      meta: { requestId: req.requestId },
    };
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 12, ttl: 60_000 } })
  async login(
    @Body() dto: LoginDto,
    @Req() req: RequestWithMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.auth.login(dto, this.reqMeta(req));

    if (result.mfaRequired) {
      return {
        success: true,
        data: {
          mfaRequired: true,
          mfaEnrollmentRequired: result.mfaEnrollmentRequired,
          challengeToken: result.challengeToken,
          totpSecret: result.totpSecret,
          otpauthUri: result.otpauthUri,
          qrCodeDataUrl: result.qrCodeDataUrl,
        },
        meta: { requestId: req.requestId },
      };
    }

    setAuthCookies(res, result.session);
    return {
      success: true,
      data: {
        mfaRequired: false,
        user: result.user,
        session: { expiresAt: result.session.expiresAt },
      },
      meta: { requestId: req.requestId },
    };
  }

  @Post('admin/mfa/verify')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async verifyAdminMfa(
    @Body() dto: VerifyAdminMfaDto,
    @Req() req: RequestWithMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { user, session } = await this.auth.verifyAdminMfa(dto, this.reqMeta(req));
    setAuthCookies(res, session);
    return {
      success: true,
      data: {
        user,
        session: { expiresAt: session.expiresAt },
      },
      meta: { requestId: req.requestId },
    };
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(@Req() req: RequestWithMeta, @Res({ passthrough: true }) res: Response) {
    const rawRefresh = req.cookies?.[REFRESH_COOKIE];
    const { user, session } = await this.auth.refresh(rawRefresh, this.reqMeta(req));
    setAuthCookies(res, session);
    return {
      success: true,
      data: {
        user,
        session: { expiresAt: session.expiresAt },
      },
      meta: { requestId: req.requestId },
    };
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(@Req() req: RequestWithMeta, @Res({ passthrough: true }) res: Response) {
    const rawRefresh = req.cookies?.[REFRESH_COOKIE];
    await this.auth.logout(rawRefresh, this.reqMeta(req));
    clearAuthCookies(res);
    return {
      success: true,
      data: { loggedOut: true },
      meta: { requestId: req.requestId },
    };
  }

  @Get('me')
  @UseGuards(JwtCookieAuthGuard)
  me(@Req() req: AuthenticatedRequest) {
    const p = req.principal!;
    return {
      success: true,
      data: {
        user: {
          id: p.userId,
          email: p.email,
          displayName: p.displayName,
          preferredLanguage: p.preferredLanguage,
          accountStatus: p.accountStatus,
          emailVerified: p.emailVerified,
          mfaEnabled: p.mfaEnabled,
          roles: p.roles,
          permissions: p.permissions,
          advocateVerificationStatus: p.advocateVerificationStatus,
        },
        sessionId: p.sessionId,
      },
      meta: { requestId: req.requestId },
    };
  }

  @Get('sessions')
  @UseGuards(JwtCookieAuthGuard)
  async listSessions(@Req() req: AuthenticatedRequest) {
    const p = req.principal!;
    const sessions = await this.prisma.userSession.findMany({
      where: {
        userId: p.userId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        userAgentSummary: true,
        createdAt: true,
        lastSeenAt: true,
        expiresAt: true,
      },
    });
    return {
      success: true,
      data: sessions.map((s) => ({
        ...s,
        isCurrent: s.id === p.sessionId,
      })),
      meta: { requestId: req.requestId },
    };
  }

  @Delete('sessions/:sessionId')
  @UseGuards(JwtCookieAuthGuard)
  async revokeSession(
    @Param('sessionId') sessionId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const p = req.principal!;
    await this.prisma.userSession.updateMany({
      where: { id: sessionId, userId: p.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return {
      success: true,
      data: { revoked: true, sessionId },
      meta: { requestId: req.requestId },
    };
  }

  @Post('sessions/revoke-others')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtCookieAuthGuard)
  async revokeOtherSessions(@Req() req: AuthenticatedRequest) {
    const p = req.principal!;
    const data = await this.auth.revokeOtherSessions(
      p.userId,
      p.sessionId,
      p.roles[0] ?? 'USER',
      this.reqMeta(req),
    );
    return {
      success: true,
      data,
      meta: { requestId: req.requestId },
    };
  }

  @Post('change-password')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtCookieAuthGuard)
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  async changePassword(@Body() dto: ChangePasswordDto, @Req() req: AuthenticatedRequest) {
    const p = req.principal!;
    const data = await this.auth.changePassword(p.userId, p.sessionId, dto, this.reqMeta(req));
    return {
      success: true,
      data: { changed: true, ...data },
      meta: { requestId: req.requestId },
    };
  }

  @Post('resend-verification')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtCookieAuthGuard)
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  async resendVerification(@Req() req: AuthenticatedRequest) {
    const p = req.principal!;
    const data = await this.auth.resendVerificationEmail(p.userId, this.reqMeta(req));
    return {
      success: true,
      data,
      meta: { requestId: req.requestId },
    };
  }

  @Post('verify-email')
  @HttpCode(HttpStatus.OK)
  async verifyEmail(@Body() dto: VerifyEmailDto, @Req() req: RequestWithMeta) {
    await this.auth.verifyEmail(dto.token, this.reqMeta(req));
    return {
      success: true,
      data: { verified: true },
      meta: { requestId: req.requestId },
    };
  }

  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  async forgotPassword(@Body() dto: ForgotPasswordDto, @Req() req: RequestWithMeta) {
    await this.auth.forgotPassword(dto.email, this.reqMeta(req));
    return {
      success: true,
      data: {
        message: 'If an active account matches that email, password reset instructions have been sent.',
      },
      meta: { requestId: req.requestId },
    };
  }

  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  async resetPassword(@Body() dto: ResetPasswordDto, @Req() req: RequestWithMeta) {
    await this.auth.resetPassword(dto, this.reqMeta(req));
    return {
      success: true,
      data: { reset: true },
      meta: { requestId: req.requestId },
    };
  }

  @Get('google')
  googleStart(@Query('portal') portal: string | undefined, @Res() res: Response) {
    const safePortal = portal === 'advocate' ? 'advocate' : 'user';
    const { url, stateCookieValue } = this.auth.buildGoogleAuthUrl(safePortal);
    setOAuthStateCookie(res, stateCookieValue);
    res.redirect(url);
  }

  @Get('google/callback')
  async googleCallback(
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Query('error') oauthError: string | undefined,
    @Req() req: RequestWithMeta,
    @Res() res: Response,
  ) {
    const webUrl = (process.env.WEB_URL || 'http://localhost:3000')
      .split(',')[0]
      .trim()
      .replace(/\/+$/, '');
    const stateCookie = req.cookies?.[OAUTH_STATE_COOKIE];
    const originPortal = this.auth.extractOAuthPortalFromState(stateCookie);
    const loginPath = originPortal === 'advocate' ? '/advocate/login' : '/auth/login';
    clearOAuthStateCookie(res);

    if (oauthError || !code || !state) {
      res.redirect(`${webUrl}${loginPath}?error=oauth_cancelled`);
      return;
    }

    try {
      const { session, redirectPath } = await this.auth.handleGoogleCallback(
        code,
        state,
        stateCookie,
        this.reqMeta(req),
      );
      setAuthCookies(res, session);
      res.redirect(`${webUrl}${redirectPath}`);
    } catch {
      res.redirect(`${webUrl}${loginPath}?error=oauth_failed`);
    }
  }
}
