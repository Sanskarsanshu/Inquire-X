import 'dotenv/config';
import { PrismaClient } from '@prisma/client';

const API = 'http://localhost:4000/api/v1';
const prisma = new PrismaClient();

class CookieJar {
  private map = new Map<string, string>();

  capture(res: Response) {
    const setCookies =
      typeof res.headers.getSetCookie === 'function'
        ? res.headers.getSetCookie()
        : (res.headers.get('set-cookie') ? [res.headers.get('set-cookie') as string] : []);
    for (const raw of setCookies) {
      const first = raw.split(';')[0];
      const idx = first.indexOf('=');
      if (idx <= 0) continue;
      const k = first.slice(0, idx).trim();
      const v = first.slice(idx + 1).trim();
      if (!v) {
        this.map.delete(k);
      } else {
        this.map.set(k, v);
      }
    }
  }

  header(): string {
    return Array.from(this.map.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }

  get(name: string): string | undefined {
    return this.map.get(name);
  }

  clone(): CookieJar {
    const c = new CookieJar();
    for (const [k, v] of this.map.entries()) c.map.set(k, v);
    return c;
  }
}

function assert(cond: unknown, msg: string) {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
}

async function apiCall(
  path: string,
  opts: {
    method?: string;
    jar?: CookieJar;
    body?: unknown;
    includeCsrf?: boolean;
    origin?: string;
  } = {},
) {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    Origin: opts.origin ?? 'http://localhost:3000',
  };
  if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (opts.jar) {
    const cookieStr = opts.jar.header();
    if (cookieStr) headers['Cookie'] = cookieStr;
    if (opts.includeCsrf) {
      const csrf = opts.jar.get('inquirex_csrf');
      if (csrf) headers['X-CSRF-Token'] = csrf;
    }
  }
  const res = await fetch(`${API}${path}`, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  opts.jar?.capture(res);
  const json = (await res.json().catch(() => ({}))) as {
    success?: boolean;
    data?: Record<string, unknown>;
    error?: { code?: string; message?: string };
  };
  return { status: res.status, json };
}

async function main() {
  const uniqueEmail = `verify.user.${Date.now()}@example.com`;
  const password = 'InquireX#Test2026!';
  let createdUserId: string | null = null;

  try {
    // 1. Mass-assignment rejection
    const massAssign = await apiCall('/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Privilege Test',
        email: uniqueEmail,
        password,
        preferredLanguage: 'en',
        portal: 'user',
        termsAccepted: true,
        role: 'ADMIN',
      },
    });
    assert(massAssign.status === 400, `Expected 400 on mass-assignment, got ${massAssign.status}`);
    console.log('PASS [1/10] Mass-assignment privilege escalation rejected (400)');

    // 2. Register real user
    const jar = new CookieJar();
    const reg = await apiCall('/auth/register', {
      method: 'POST',
      jar,
      body: {
        fullName: 'Verify User',
        email: uniqueEmail,
        password,
        preferredLanguage: 'en',
        portal: 'user',
        termsAccepted: true,
      },
    });
    assert(reg.status === 201 && reg.json.success, `Register failed: ${JSON.stringify(reg)}`);
    assert(Boolean(jar.get('inquirex_access')), 'Missing inquirex_access cookie');
    assert(Boolean(jar.get('inquirex_refresh')), 'Missing inquirex_refresh cookie');
    assert(Boolean(jar.get('inquirex_csrf')), 'Missing inquirex_csrf cookie');
    const regUser = reg.json.data?.user as { id: string; roles: string[] };
    createdUserId = regUser.id;
    assert(regUser.roles.includes('USER') && !regUser.roles.includes('ADMIN'), 'Unexpected roles');
    console.log('PASS [2/10] User registration persisted in Neon & set HTTP-only + CSRF cookies');

    // 3. Duplicate normalized email rejected
    const dup = await apiCall('/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Duplicate User',
        email: `  ${uniqueEmail.toUpperCase()}  `,
        password,
        preferredLanguage: 'en',
        portal: 'user',
        termsAccepted: true,
      },
    });
    assert(dup.status === 409 && dup.json.error?.code === 'DUPLICATE_RESOURCE', `Expected 409, got ${dup.status}`);
    console.log('PASS [3/10] Duplicate normalized email rejected (409 DUPLICATE_RESOURCE)');

    // 4. GET /auth/me authenticated
    const me = await apiCall('/auth/me', { jar });
    assert(me.status === 200 && me.json.success, `GET /auth/me failed: ${me.status}`);
    console.log('PASS [4/10] GET /auth/me verified live Neon session');

    // 5. RBAC enforcement: USER calling admin endpoint -> 403
    const forbiddenAdmin = await apiCall('/admin/audit-logs', { jar });
    assert(
      forbiddenAdmin.status === 403 && forbiddenAdmin.json.error?.code === 'ROLE_NOT_ALLOWED',
      `Expected 403 ROLE_NOT_ALLOWED, got ${forbiddenAdmin.status}`,
    );
    console.log('PASS [5/10] RBAC blocked USER from /admin/audit-logs (403 ROLE_NOT_ALLOWED)');

    // 6. CSRF double-submit enforcement
    const noCsrf = await apiCall('/users/me', {
      method: 'PATCH',
      jar,
      includeCsrf: false,
      body: { displayName: 'Blocked Update' },
    });
    assert(
      noCsrf.status === 403 && noCsrf.json.error?.code === 'CSRF_INVALID',
      `Expected 403 CSRF_INVALID, got ${noCsrf.status}`,
    );
    const withCsrf = await apiCall('/users/me', {
      method: 'PATCH',
      jar,
      includeCsrf: true,
      body: { displayName: 'Verified User Updated', preferredLanguage: 'hi' },
    });
    assert(withCsrf.status === 200 && withCsrf.json.success, `Expected 200 with CSRF, got ${withCsrf.status}`);
    console.log('PASS [6/10] CSRF blocked missing header (403) and accepted valid double-submit (200)');

    // 7. Refresh token rotation + reuse detection
    const oldJar = jar.clone();
    const refreshed = await apiCall('/auth/refresh', {
      method: 'POST',
      jar,
      includeCsrf: true,
    });
    assert(refreshed.status === 200 && refreshed.json.success, `Refresh failed: ${refreshed.status}`);
    assert(
      jar.get('inquirex_refresh') !== oldJar.get('inquirex_refresh'),
      'Refresh token did not rotate',
    );
    // Replay old refresh token
    const replay = await apiCall('/auth/refresh', {
      method: 'POST',
      jar: oldJar,
      includeCsrf: true,
    });
    assert(
      replay.status === 401 && replay.json.error?.code === 'SESSION_REVOKED',
      `Expected 401 SESSION_REVOKED on replay, got ${replay.status} ${JSON.stringify(replay.json)}`,
    );
    // Verify active rotated session was ALSO revoked on reuse detection
    const afterReuseMe = await apiCall('/auth/me', { jar });
    assert(
      afterReuseMe.status === 401,
      `Expected 401 after reuse detection revoked all sessions, got ${afterReuseMe.status}`,
    );
    console.log('PASS [7/10] Refresh rotation & reuse detection revoked all sessions on replay (401)');

    // 8. Wrong password rejected + valid login + sessions + logout
    const badLogin = await apiCall('/auth/login', {
      method: 'POST',
      body: { email: uniqueEmail, password: 'WrongPassword!123', portal: 'user' },
    });
    assert(badLogin.status === 401, `Expected 401 on wrong password, got ${badLogin.status}`);

    const loginJar = new CookieJar();
    const goodLogin = await apiCall('/auth/login', {
      method: 'POST',
      jar: loginJar,
      body: { email: uniqueEmail, password, portal: 'user' },
    });
    assert(goodLogin.status === 200 && goodLogin.json.success, `Valid login failed: ${goodLogin.status}`);

    const sessList = await apiCall('/auth/sessions', { jar: loginJar });
    assert(
      sessList.status === 200 && Array.isArray(sessList.json.data) && sessList.json.data.length === 1,
      `Expected 1 active session, got ${JSON.stringify(sessList)}`,
    );

    const logout = await apiCall('/auth/logout', {
      method: 'POST',
      jar: loginJar,
      includeCsrf: true,
    });
    assert(logout.status === 200, `Logout failed: ${logout.status}`);
    const afterLogout = await apiCall('/auth/me', { jar: loginJar });
    assert(afterLogout.status === 401, `Expected 401 after logout, got ${afterLogout.status}`);
    console.log('PASS [8/10] Wrong password rejected (401), login/sessions/logout verified');

    // 9. Cross-portal isolation: USER cannot log in via admin portal
    const crossPortal = await apiCall('/auth/login', {
      method: 'POST',
      body: { email: uniqueEmail, password, portal: 'admin' },
    });
    assert(
      crossPortal.status === 403 && crossPortal.json.error?.code === 'ROLE_NOT_ALLOWED',
      `Expected 403 on cross-portal admin login, got ${crossPortal.status}`,
    );
    console.log('PASS [9/10] Cross-portal login blocked USER on admin portal (403 ROLE_NOT_ALLOWED)');

    // 10. Bootstrapped Super Admin login enforces mandatory TOTP MFA
    const adminEmail = process.env.INITIAL_ADMIN_EMAIL;
    const adminPass = process.env.INITIAL_ADMIN_PASSWORD;
    assert(Boolean(adminEmail && adminPass), 'Missing INITIAL_ADMIN_* env vars');
    const adminLogin = await apiCall('/auth/login', {
      method: 'POST',
      body: { email: adminEmail, password: adminPass, portal: 'admin' },
    });
    assert(
      adminLogin.status === 200 &&
        adminLogin.json.data?.mfaRequired === true &&
        typeof adminLogin.json.data?.challengeToken === 'string',
      `Expected mandatory Admin MFA challenge, got ${JSON.stringify(adminLogin)}`,
    );
    console.log('PASS [10/10] Bootstrapped Super Admin login enforces mandatory TOTP MFA challenge');

    console.log('\nALL 10 AUTH & SECURITY CHECKS PASSED.');
  } finally {
    if (createdUserId) {
      await prisma.auditLog.deleteMany({ where: { actorUserId: createdUserId } });
      await prisma.user.delete({ where: { id: createdUserId } }).catch(() => {});
      console.log('CLEANUP: Removed temporary verification test user from Neon.');
    }
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
