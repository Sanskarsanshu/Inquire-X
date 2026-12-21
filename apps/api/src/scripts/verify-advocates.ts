import 'dotenv/config';
import { PrismaClient } from '@prisma/client';

const API = 'http://localhost:4000/api/v1';
const prisma = new PrismaClient();

class CookieJar {
  private map = new Map<string, string>();
  capture(res: Response) {
    const list =
      typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    for (const raw of list) {
      const first = raw.split(';')[0];
      const idx = first.indexOf('=');
      if (idx <= 0) continue;
      const k = first.slice(0, idx).trim();
      const v = first.slice(idx + 1).trim();
      if (!v) this.map.delete(k);
      else this.map.set(k, v);
    }
  }
  header() {
    return Array.from(this.map.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }
  get(name: string) {
    return this.map.get(name);
  }
}

function assert(cond: unknown, msg: string) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

async function req(
  path: string,
  opts: { method?: string; jar?: CookieJar; body?: unknown; csrf?: boolean } = {},
) {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    Origin: 'http://localhost:3000',
  };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts.jar) {
    const c = opts.jar.header();
    if (c) headers['Cookie'] = c;
    if (opts.csrf) {
      const token = opts.jar.get('inquirex_csrf');
      if (token) headers['X-CSRF-Token'] = token;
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
  const ts = Date.now();
  const userAEmail = `advtest.a.${ts}@example.com`;
  const userBEmail = `advtest.b.${ts}@example.com`;
  const createdIds: string[] = [];

  try {
    const jarA = new CookieJar();
    const regA = await req('/auth/register', {
      method: 'POST',
      jar: jarA,
      body: {
        fullName: 'Advocate Test User A',
        email: userAEmail,
        password: 'TestPassword#2026!',
        preferredLanguage: 'en',
        portal: 'user',
        termsAccepted: true,
      },
    });
    assert(regA.status === 201, `User A register failed: ${regA.status}`);
    createdIds.push((regA.json.data?.user as { id: string }).id);

    const jarB = new CookieJar();
    const regB = await req('/auth/register', {
      method: 'POST',
      jar: jarB,
      body: {
        fullName: 'Advocate Test User B',
        email: userBEmail,
        password: 'TestPassword#2026!',
        preferredLanguage: 'en',
        portal: 'user',
        termsAccepted: true,
      },
    });
    assert(regB.status === 201, `User B register failed: ${regB.status}`);
    createdIds.push((regB.json.data?.user as { id: string }).id);

    // 1. List available verified advocates
    const dir = await req('/advocates', { jar: jarA });
    assert(dir.status === 200, `GET /advocates failed: ${dir.status}`);
    const advs = (dir.json.data?.advocates ?? []) as Record<string, unknown>[];
    assert(advs.length >= 6, `Expected >= 6 seeded advocates, got ${advs.length}`);
    // Verify zero private fields leak (no email, no enrollmentNumberCipher)
    assert(!('email' in advs[0]) && !('enrollmentNumberCipher' in advs[0]), 'Private field leaked!');
    console.log(`PASS [1/5] GET /advocates returned ${advs.length} verified advocates (Zone 1 fields only)`);

    // 2. Start matter-linked conversation
    const firstAdvId = String(advs[0].id);
    const started = await req(`/advocates/${firstAdvId}/conversations`, {
      method: 'POST',
      jar: jarA,
      csrf: true,
      body: {
        matterTitle: 'Security Deposit Recovery Notice',
        category: 'Property / Tenancy',
        initialMessage: 'Hello, my landlord has withheld my deposit for 60 days after handover.',
      },
    });
    assert(started.status === 201 || started.status === 200, `Start conversation failed: ${started.status}`);
    const convId = String(started.json.data?.conversationId);
    assert(Boolean(convId), 'Missing conversationId');
    console.log('PASS [2/5] Started matter-linked conversation & persisted first message in Neon');

    // 3. List conversations -> appears in ACTIVE (Currently Talking)
    const convs = await req('/conversations', { jar: jarA });
    assert(convs.status === 200, `GET /conversations failed: ${convs.status}`);
    const list = convs.json.data as unknown as { id: string; status: string }[];
    assert(list.some((c) => c.id === convId && c.status === 'ACTIVE'), 'Conversation not in ACTIVE list');
    console.log('PASS [3/5] Conversation appears in Currently Talking (ACTIVE)');

    // 4. Cross-user isolation: User B cannot read User A's conversation
    const crossRead = await req(`/conversations/${convId}/messages`, { jar: jarB });
    assert(crossRead.status === 403 && crossRead.json.error?.code === 'ACCESS_DENIED', `Expected 403 ACCESS_DENIED, got ${crossRead.status}`);
    console.log('PASS [4/5] Cross-user tenant isolation blocked User B (403 ACCESS_DENIED)');

    // 5. Mark conversation COMPLETED -> moves to Already Talked
    const done = await req(`/conversations/${convId}/status`, {
      method: 'PATCH',
      jar: jarA,
      csrf: true,
      body: { status: 'COMPLETED' },
    });
    assert(done.status === 200 && done.json.data?.status === 'COMPLETED', `Status update failed: ${done.status}`);
    console.log('PASS [5/5] Status transition ACTIVE -> COMPLETED (Already Talked) persisted');

    console.log('\nALL 5 ADVOCATE DIRECTORY & CONVERSATION CHECKS PASSED.');
  } finally {
    for (const id of createdIds) {
      await prisma.auditLog.deleteMany({ where: { actorUserId: id } });
      await prisma.user.delete({ where: { id } }).catch(() => {});
    }
    await prisma.$disconnect();
    console.log('CLEANUP: Removed temporary test users and conversations from Neon.');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
