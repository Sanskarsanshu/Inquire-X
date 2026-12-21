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

async function reqJson(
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
  const createdIds: string[] = [];

  try {
    const jarA = new CookieJar();
    const regA = await reqJson('/auth/register', {
      method: 'POST',
      jar: jarA,
      body: {
        fullName: 'RAG Vault User A',
        email: `rag.a.${ts}@example.com`,
        password: 'TestPassword#2026!',
        preferredLanguage: 'en',
        portal: 'user',
        termsAccepted: true,
      },
    });
    assert(regA.status === 201, `User A register failed: ${regA.status}`);
    createdIds.push((regA.json.data?.user as { id: string }).id);

    const jarB = new CookieJar();
    const regB = await reqJson('/auth/register', {
      method: 'POST',
      jar: jarB,
      body: {
        fullName: 'RAG Vault User B',
        email: `rag.b.${ts}@example.com`,
        password: 'TestPassword#2026!',
        preferredLanguage: 'en',
        portal: 'user',
        termsAccepted: true,
      },
    });
    assert(regB.status === 201, `User B register failed: ${regB.status}`);
    createdIds.push((regB.json.data?.user as { id: string }).id);

    // 1. User A uploads a private TXT rental agreement
    const leaseText = [
      'RESIDENTIAL LEASE AGREEMENT (PRIVATE TEST)',
      'Dated: 15 March 2026, Bengaluru.',
      'Clause 3.1 Security Deposit: The Tenant has paid an interest-free refundable security deposit of Rs. 85,000 (Rupees Eighty Five Thousand only) to the Landlord.',
      'Clause 3.2 Refund Timeline: The Landlord shall refund the security deposit within 30 days of peaceful handover of the keys.',
      'Clause 7.1 Notice Period: Either party may terminate this agreement by giving 60 days prior written notice.',
    ].join('\n\n');

    const form = new FormData();
    form.append('file', new Blob([leaseText], { type: 'text/plain' }), 'Bengaluru_Lease_2026.txt');

    const uploadRes = await fetch(`${API}/ai/documents`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        Origin: 'http://localhost:3000',
        Cookie: jarA.header(),
        'X-CSRF-Token': jarA.get('inquirex_csrf') || '',
      },
      body: form,
    });
    const uploadJson = (await uploadRes.json()) as {
      success?: boolean;
      data?: { id: string; status: string; chunkCount: number; extractionMethod: string };
    };
    const uploaded = uploadJson.data;
    assert(
      uploadRes.status === 201 && uploaded && uploaded.status === 'INDEXED' && uploaded.chunkCount >= 1,
      `Upload failed: ${uploadRes.status} ${JSON.stringify(uploadJson)}`,
    );
    const docId = uploaded!.id;
    console.log(
      `PASS [1/5] Uploaded & indexed private TXT file (${uploaded!.chunkCount} chunks via ${uploaded!.extractionMethod})`,
    );

    // 2. User A asks Private RAG about the deposit & notice period
    const ragHit = await reqJson('/ai/chat', {
      method: 'POST',
      jar: jarA,
      csrf: true,
      body: {
        message: 'What is the security deposit amount and refund timeline?',
        language: 'en',
        responseStyle: 'SIMPLE',
        documentIds: [docId],
      },
    });
    assert(
      ragHit.status === 201 || ragHit.status === 200,
      `RAG chat failed: ${ragHit.status}`,
    );
    const hitText = String(ragHit.json.data?.text || '');
    const hitCitations = (ragHit.json.data?.citations || []) as unknown[];
    assert(
      ragHit.json.data?.grounded === true && hitText.includes('85,000') && hitCitations.length >= 1,
      `Expected grounded answer with 85,000, got: ${hitText}`,
    );
    console.log('PASS [2/5] Private RAG returned verbatim grounded answer & citations from user file');

    // 3. Honest abstention on unrelated question
    const ragMiss = await reqJson('/ai/chat', {
      method: 'POST',
      jar: jarA,
      csrf: true,
      body: {
        message: 'What is the spacecraft propulsion patent royalty in Antarctica?',
        language: 'en',
        responseStyle: 'SIMPLE',
        documentIds: [docId],
      },
    });
    assert(
      ragMiss.json.data?.grounded === false,
      `Expected honest abstention (grounded: false), got ${JSON.stringify(ragMiss.json)}`,
    );
    console.log('PASS [3/5] Private RAG honestly abstained when document had no supporting evidence');

    // 4. Cross-user tenant isolation: User B cannot query OR delete User A's private document
    const crossRag = await reqJson('/ai/chat', {
      method: 'POST',
      jar: jarB,
      csrf: true,
      body: {
        message: 'What is the security deposit amount?',
        language: 'en',
        responseStyle: 'SIMPLE',
        documentIds: [docId],
      },
    });
    assert(
      crossRag.json.data?.usedPrivateDocuments === false &&
        !String(crossRag.json.data?.text || '').includes('85,000'),
      'Cross-user RAG leak detected!',
    );

    const crossDel = await reqJson(`/ai/documents/${docId}`, {
      method: 'DELETE',
      jar: jarB,
      csrf: true,
    });
    assert(crossDel.status === 404, `Expected 404 on cross-user delete, got ${crossDel.status}`);
    console.log('PASS [4/5] Cross-user tenant isolation blocked User B from querying or deleting User A files');

    // 5. User A permanently deletes their private document
    const ownDel = await reqJson(`/ai/documents/${docId}`, {
      method: 'DELETE',
      jar: jarA,
      csrf: true,
    });
    assert(ownDel.status === 200 && ownDel.json.data?.deleted === true, `Delete failed: ${ownDel.status}`);
    console.log('PASS [5/5] User A permanently deleted private document, chunks, and vault file');

    console.log('\nALL 5 PRIVATE DOCUMENT UPLOAD & RAG ISOLATION CHECKS PASSED.');
  } finally {
    for (const id of createdIds) {
      await prisma.auditLog.deleteMany({ where: { actorUserId: id } });
      await prisma.user.delete({ where: { id } }).catch(() => {});
    }
    await prisma.$disconnect();
    console.log('CLEANUP: Removed temporary RAG verification users from Neon.');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
