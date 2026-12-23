import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import 'dotenv/config';
import { BgeEmbeddingClientService } from '../rag/bge-embedding-client.service';
import { ObjectStorageService } from '../rag/storage.service';

interface CheckResult {
  name: string;
  status: 'PASS' | 'FAIL' | 'SKIPPED_MISSING_CREDENTIALS';
  detail: string;
}

const results: CheckResult[] = [];

async function runCheck(
  name: string,
  fn: () => Promise<{ status?: 'PASS' | 'SKIPPED_MISSING_CREDENTIALS'; detail: string }>,
) {
  try {
    const res = await fn();
    results.push({ name, status: res.status ?? 'PASS', detail: res.detail });
  } catch (err) {
    results.push({
      name,
      status: 'FAIL',
      detail: err instanceof Error ? err.message : String(err),
    });
  }
}

async function main() {
  // 1. Render Free Blueprint validation
  await runCheck('render.yaml Free Blueprint compliance', async () => {
    const yamlPath = path.resolve(process.cwd(), '../../render.yaml');
    const yaml = await fs.readFile(yamlPath, 'utf8');
    assert.match(yaml, /\bplan:\s*free\b/, 'Must use plan: free');
    assert.doesNotMatch(yaml, /\bplan:\s*(starter|standard|pro)\b/i, 'Paid Render plan found');
    assert.doesNotMatch(yaml, /\btype:\s*pserv\b/i, 'Paid private service (pserv) found');
    assert.doesNotMatch(yaml, /\btype:\s*redis\b/i, 'Paid Redis service found');
    assert.doesNotMatch(yaml, /^\s*disk:/m, 'Paid persistent disk found');
    assert.doesNotMatch(yaml, /^\s*preDeployCommand:/m, 'Paid-only preDeployCommand found');
    assert.match(yaml, /--max-old-space-size=384/, 'Missing 384 MB V8 heap cap');
    assert.match(yaml, /key:\s*KB_WORKER_CONCURRENCY\s*\n\s*value:\s*"1"/, 'KB_WORKER_CONCURRENCY must be 1');
    assert.match(yaml, /key:\s*PRIVATE_IMAGE_OCR_ENABLED\s*\n\s*value:\s*"false"/, 'PRIVATE_IMAGE_OCR_ENABLED must be false');
    assert.doesNotMatch(yaml, /key:\s*CLAMAV_HOST/, 'CLAMAV_HOST must not be set on Free tier');
    return { detail: 'Zero paid directives, heap cap 384 MB, DB_WORKER concurrency=1, ClamAV unset.' };
  });

  // 2. Cloudflare Workers AI client configuration, retries, quota handling & 1024-dim validation
  await runCheck('Cloudflare Workers AI client config, validation & quota handling', async () => {
    const prevEnv = { ...process.env };
    try {
      process.env.EMBEDDING_PROVIDER = 'cloudflare-workers-ai';
      process.env.EMBEDDING_MODEL = '@cf/baai/bge-m3';
      process.env.EMBEDDING_SERVICE_URL = '';
      process.env.CLOUDFLARE_ACCOUNT_ID = 'test-acct';
      process.env.CLOUDFLARE_API_TOKEN = 'test-token';
      process.env.RERANKER_ENABLED = 'true';

      const client = new BgeEmbeddingClientService();
      const cfg = client.getConfiguredModel();
      assert.equal(cfg.provider, 'cloudflare-workers-ai');
      assert.equal(cfg.model, '@cf/baai/bge-m3');
      assert.equal(cfg.dimension, 1024);
      assert.equal(client.isRerankerEnabled(), false, 'Reranker must stay disabled without Python service');

      const t0 = Date.now();
      const ext = await client.tryStructuredExtract(Buffer.from('hello'), 'a.txt', 'text/plain');
      assert.equal(ext, null);
      assert.ok(Date.now() - t0 < 200, 'tryStructuredExtract must skip immediately without network call');

      const origFetch = globalThis.fetch;
      let attempts = 0;

      // 2a. Verify 1024-dim payload & vector normalization + transient 503 retry
      globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
        attempts += 1;
        assert.match(String(url), /^https:\/\/api\.cloudflare\.com\/client\/v4\/accounts\/test-acct\/ai\/run\/@cf\/baai\/bge-m3$/);
        const body = JSON.parse(String(init?.body || '{}')) as { text: string[]; truncate_inputs: boolean };
        assert.equal(body.truncate_inputs, true);
        if (attempts === 1) {
          return new Response('Service Unavailable', { status: 503 });
        }
        const vec = Array.from({ length: 1024 }, (_, i) => (i === 0 ? 3 : i === 1 ? 4 : 0));
        return new Response(JSON.stringify({ success: true, result: { data: [vec] } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }) as typeof fetch;

      try {
        const res = await client.embedTexts(['Indian Contract Act Section 73'], 'query');
        assert.equal(attempts, 2, 'Should retry once after transient 503');
        assert.equal(res.vectors.length, 1);
        assert.equal(res.vectors[0].length, 1024);
        assert.equal(res.model, '@cf/baai/bge-m3');
        const norm = Math.sqrt(res.vectors[0].reduce((a, b) => a + b * b, 0));
        assert.ok(Math.abs(norm - 1.0) < 1e-5, `Expected unit L2 norm, got ${norm}`);

        // 2b. Verify daily quota 429 fails fast without retrying
        let quotaAttempts = 0;
        globalThis.fetch = (async () => {
          quotaAttempts += 1;
          return new Response(
            JSON.stringify({ success: false, errors: [{ message: 'Daily neuron quota exceeded' }] }),
            { status: 429 },
          );
        }) as typeof fetch;

        await assert.rejects(
          () => client.embedTexts(['Another unique text for quota test'], 'query'),
          /CLOUDFLARE_AI_QUOTA_EXCEEDED/,
        );
        assert.equal(quotaAttempts, 1, 'Daily quota exhaustion must not retry');
      } finally {
        globalThis.fetch = origFetch;
      }

      return { detail: '1024-dim L2-norm verified, 503 retry verified, daily quota fail-fast verified, 0ms Python skip verified.' };
    } finally {
      process.env = prevEnv;
    }
  });

  // 3. Live Cloudflare Workers AI check (only if credentials exist in env)
  await runCheck('Live Cloudflare Workers AI @cf/baai/bge-m3 API call', async () => {
    const acct = (process.env.CLOUDFLARE_ACCOUNT_ID || '').trim();
    const token = (process.env.CLOUDFLARE_API_TOKEN || '').trim();
    if (!acct || !token) {
      return {
        status: 'SKIPPED_MISSING_CREDENTIALS',
        detail: 'Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN to run live @cf/baai/bge-m3 API test.',
      };
    }
    const prevProvider = process.env.EMBEDDING_PROVIDER;
    const prevModel = process.env.EMBEDDING_MODEL;
    process.env.EMBEDDING_PROVIDER = 'cloudflare-workers-ai';
    process.env.EMBEDDING_MODEL = '@cf/baai/bge-m3';
    try {
      const client = new BgeEmbeddingClientService();
      const res = await client.embedTexts(
        ['Section 73 of the Indian Contract Act 1872', 'भारतीय संविदा अधिनियम धारा 73'],
        'document',
      );
      assert.equal(res.vectors.length, 2);
      assert.equal(res.vectors[0].length, 1024);
      assert.equal(res.vectors[1].length, 1024);
      const dot = res.vectors[0].reduce((sum, v, i) => sum + v * res.vectors[1][i], 0);
      assert.ok(dot > 0.5, `Expected high EN/HI cross-lingual cosine similarity, got ${dot.toFixed(4)}`);
      return {
        detail: `Live 1024d vectors verified (${res.latencyMs}ms), EN<->HI cosine similarity=${dot.toFixed(4)}.`,
      };
    } finally {
      process.env.EMBEDDING_PROVIDER = prevProvider;
      process.env.EMBEDDING_MODEL = prevModel;
    }
  });

  // 4. Security: Malware status honest UNAVAILABLE_HEURISTIC_ONLY + fail-closed prod storage
  await runCheck('Security: Honest UNAVAILABLE_HEURISTIC_ONLY & fail-closed prod storage', async () => {
    const prevEnv = { ...process.env };
    try {
      delete process.env.CLAMAV_HOST;
      delete process.env.OBJECT_STORAGE_BUCKET;
      delete process.env.S3_BUCKET;
      delete process.env.ALLOW_EPHEMERAL_LOCAL_STORAGE;
      process.env.NODE_ENV = 'production';

      const storage = new ObjectStorageService();
      storage.onModuleInit();

      const scan = await storage.scanBufferWithClamAv(Buffer.from('%PDF-1.4\nhello'));
      assert.equal(scan.status, 'UNAVAILABLE_HEURISTIC_ONLY', 'Must NEVER report CLAMAV_CLEAN without ClamAV');
      assert.equal(storage.getStorageStatus(), 'MISCONFIGURED_S3_REQUIRED');

      await assert.rejects(
        () => storage.putPrivateUserDocument('u1', 'f1', Buffer.from('test'), 'text/plain'),
        /OBJECT_STORAGE_NOT_CONFIGURED|Durable S3/,
      );
      return { detail: 'Unscanned files strictly report UNAVAILABLE_HEURISTIC_ONLY; missing S3 fails closed in production.' };
    } finally {
      process.env = prevEnv;
    }
  });

  // 5. Live Supabase S3 upload/download/delete check (only if credentials exist in env)
  await runCheck('Live Supabase Storage S3 private upload/download/delete', async () => {
    const bucket = (process.env.OBJECT_STORAGE_BUCKET || process.env.S3_BUCKET || '').trim();
    const key = (process.env.OBJECT_STORAGE_ACCESS_KEY || process.env.S3_ACCESS_KEY_ID || '').trim();
    const secret = (process.env.OBJECT_STORAGE_SECRET_KEY || process.env.S3_SECRET_ACCESS_KEY || '').trim();
    if (!bucket || !key || !secret) {
      return {
        status: 'SKIPPED_MISSING_CREDENTIALS',
        detail: 'Set OBJECT_STORAGE_ENDPOINT, OBJECT_STORAGE_REGION, OBJECT_STORAGE_BUCKET, OBJECT_STORAGE_ACCESS_KEY, OBJECT_STORAGE_SECRET_KEY to run live Supabase S3 test.',
      };
    }

    const storage = new ObjectStorageService();
    storage.onModuleInit();
    assert.equal(storage.isS3Configured(), true);

    const payload = Buffer.from(`inquirex-smoke-${crypto.randomUUID()}`);
    const ref = await storage.putPrivateUserDocument(
      'smoke-test',
      `probe-${Date.now()}`,
      payload,
      'text/plain',
    );
    assert.equal(ref.storageProvider, 'S3');
    try {
      const downloaded = await storage.getPrivateObject(ref);
      assert.equal(
        crypto.createHash('sha256').update(downloaded).digest('hex'),
        crypto.createHash('sha256').update(payload).digest('hex'),
        'Downloaded S3 bytes must match uploaded SHA-256 exactly',
      );
    } finally {
      await storage.deletePrivateObject(ref);
    }
    return { detail: `Private S3 upload/download/SHA-256/delete verified on bucket=${bucket}.` };
  });

  // 6. Embedding model isolation static & SQL check
  await runCheck('Strict active embedding_model isolation in Public KB & Private RAG SQL', async () => {
    const retrievalSrc = await fs.readFile(
      path.resolve(process.cwd(), 'src/rag/hybrid-retrieval.service.ts'),
      'utf8',
    );
    const matches = retrievalSrc.match(/AND c\.embedding_model = \$\{activeEmbeddingModel\}/g) ?? [];
    assert.ok(
      matches.length >= 2,
      `Expected activeEmbeddingModel filter in both public KB and private RAG queries, found ${matches.length}`,
    );
    return { detail: `Verified ${matches.length} SQL embedding_model filters (public KB + private RAG).` };
  });

  // 7. DB_WORKER concurrency=1 enforcement test
  await runCheck('DB_WORKER concurrency strictly capped to 1', async () => {
    const prevConc = process.env.KB_WORKER_CONCURRENCY;
    process.env.KB_WORKER_CONCURRENCY = '1';
    try {
      const { IngestionQueueService } = await import('../rag/ingestion-queue.service');
      const fakePrisma = {
        knowledgeBaseIngestionJob: {
          findUnique: async ({ where }: { where: { id: string } }) => ({
            id: where.id,
            status: 'QUEUED',
            attempts: 0,
            maxAttempts: 3,
            startedAt: null,
          }),
          update: async () => ({}),
        },
      } as never;

      const q = new IngestionQueueService(fakePrisma);
      let active = 0;
      let maxActive = 0;
      let completed = 0;

      q.registerExecutor(async () => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        await new Promise((r) => setTimeout(r, 80));
        active -= 1;
        completed += 1;
      });

      const sched = (q as unknown as {
        scheduleLocalExecution: (p: Record<string, unknown>, delay: number) => void;
      }).scheduleLocalExecution.bind(q);

      sched({ jobId: 'j1' }, 0);
      sched({ jobId: 'j2' }, 0);
      sched({ jobId: 'j3' }, 0);

      await new Promise((r) => setTimeout(r, 420));
      assert.equal(completed, 3, `Expected 3 jobs completed, got ${completed}`);
      assert.equal(maxActive, 1, `Expected max concurrent DB_WORKER jobs = 1, observed ${maxActive}`);
      return { detail: '3 simultaneous DB_WORKER jobs ran sequentially (maxObservedConcurrency=1).' };
    } finally {
      process.env.KB_WORKER_CONCURRENCY = prevConc;
    }
  });

  // Print report
  let failed = 0;
  for (const r of results) {
    console.log(`[${r.status}] ${r.name}: ${r.detail}`);
    if (r.status === 'FAIL') failed += 1;
  }
  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
