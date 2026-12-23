import type { CookieOptions, Response } from 'express';

export const ACCESS_COOKIE = 'inquirex_access';
export const REFRESH_COOKIE = 'inquirex_refresh';
export const CSRF_COOKIE = 'inquirex_csrf';
export const OAUTH_STATE_COOKIE = 'inquirex_oauth_state';

function resolveSameSite(): 'lax' | 'none' | 'strict' {
  const configured = (process.env.COOKIE_SAME_SITE || '').trim().toLowerCase();
  if (configured === 'none' || configured === 'lax' || configured === 'strict') {
    return configured;
  }
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) return 'lax';

  // Auto-detect cross-site Vercel <-> Render deployments when WEB_URL and API_URL differ
  const webUrl = (process.env.WEB_URL || '').split(',')[0]?.trim();
  const apiUrl = (process.env.API_URL || '').trim();
  if (webUrl && apiUrl) {
    try {
      const webHost = new URL(webUrl).hostname;
      const apiHost = new URL(apiUrl).hostname;
      const rootOf = (h: string) => h.split('.').slice(-2).join('.');
      if (rootOf(webHost) !== rootOf(apiHost)) {
        return 'none';
      }
    } catch {
      // fall through
    }
  }
  return 'lax';
}

function baseOptions(): CookieOptions {
  const isProd = process.env.NODE_ENV === 'production';
  const sameSite = resolveSameSite();
  const secure = sameSite === 'none' ? true : isProd;
  const domain = (process.env.COOKIE_DOMAIN || '').trim() || undefined;
  return {
    secure,
    sameSite,
    path: '/',
    ...(domain ? { domain } : {}),
  };
}

export function setAuthCookies(
  res: Response,
  tokens: {
    accessToken: string;
    refreshToken: string;
    csrfToken: string;
    accessTtlMs: number;
    refreshTtlMs: number;
  },
): void {
  const base = baseOptions();
  res.cookie(ACCESS_COOKIE, tokens.accessToken, {
    ...base,
    httpOnly: true,
    maxAge: tokens.accessTtlMs,
  });
  res.cookie(REFRESH_COOKIE, tokens.refreshToken, {
    ...base,
    httpOnly: true,
    maxAge: tokens.refreshTtlMs,
  });
  res.cookie(CSRF_COOKIE, tokens.csrfToken, {
    ...base,
    httpOnly: false,
    maxAge: tokens.refreshTtlMs,
  });
}

export function setCsrfCookie(res: Response, csrfToken: string): void {
  res.cookie(CSRF_COOKIE, csrfToken, {
    ...baseOptions(),
    httpOnly: false,
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

export function setOAuthStateCookie(res: Response, value: string): void {
  res.cookie(OAUTH_STATE_COOKIE, value, {
    ...baseOptions(),
    httpOnly: true,
    maxAge: 10 * 60 * 1000,
  });
}

export function clearOAuthStateCookie(res: Response): void {
  res.clearCookie(OAUTH_STATE_COOKIE, { ...baseOptions(), httpOnly: true });
}

export function clearAuthCookies(res: Response): void {
  const base = baseOptions();
  res.clearCookie(ACCESS_COOKIE, { ...base, httpOnly: true });
  res.clearCookie(REFRESH_COOKIE, { ...base, httpOnly: true });
  res.clearCookie(CSRF_COOKIE, { ...base, httpOnly: false });
}
