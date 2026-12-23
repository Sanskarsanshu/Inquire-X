/**
 * Inquire-X Repeatable RAG Evaluation Harness (55 Legal Questions)
 *
 * Compares:
 *   1) Legacy 256-dim local hashed embeddings (`inquirex-hybrid-v1`)
 *   2) Production Hybrid RAG (`BAAI/bge-m3` 1024-dim pgvector + PostgreSQL FTS + RRF + optional BGE Reranker v2 M3)
 *
 * Measures actual Recall@5, Recall@10, Precision@5, MRR, nDCG@5, Audience Isolation Accuracy,
 * Abstention Accuracy, and per-stage latency without fabricating any numbers.
 */
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import dotenv from 'dotenv';
import {
  KnowledgeBaseAudience,
  KnowledgeBaseDocumentStatus,
  KnowledgeBaseVersionStatus,
  LegalAuthorityType,
  Prisma,
  PrismaClient,
} from '@prisma/client';
import { BgeEmbeddingClientService } from '../../rag/bge-embedding-client.service';
import { EmbeddingService } from '../../rag/embedding.service';
import { HybridRetrievalService } from '../../rag/hybrid-retrieval.service';
import { chunkLegalDocument, LEGAL_CHUNKING_VERSION } from '../../rag/legal-chunker.util';

dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

interface EvalDocSpec {
  key: string;
  title: string;
  category: string;
  audience: KnowledgeBaseAudience;
  jurisdiction: string;
  authorityType: LegalAuthorityType;
  sourceAuthority: string;
  effectiveDate: string;
  content: string;
}

interface EvalQuestion {
  id: string;
  role: 'USER' | 'ADVOCATE';
  lang: 'en' | 'hi' | 'mixed';
  category: string;
  query: string;
  expectedDocKey: string | null;
  forbiddenDocKey?: string;
}

interface EvalMetrics {
  engine: string;
  totalQuestions: number;
  answerableQuestions: number;
  recallAt5: number;
  recallAt10: number;
  precisionAt5: number;
  mrr: number;
  ndcgAt5: number;
  audienceIsolationPassRate: number;
  isolationViolations: number;
  abstentionAccuracy: number;
  avgLatencyMs: number;
  p95LatencyMs: number;
  englishRecallAt5: number;
  hindiRecallAt5: number;
  hinglishRecallAt5: number;
}

function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return Math.round(sorted[idx]);
}

async function main() {
  const prisma = new PrismaClient();
  const legacyEmbed = new EmbeddingService();
  const bgeClient = new BgeEmbeddingClientService();
  const hybridRetrieval = new HybridRetrievalService(prisma as never, bgeClient);

  const raw = await fs.readFile(path.resolve(__dirname, 'dataset.json'), 'utf8');
  const dataset = JSON.parse(raw) as {
    version: string;
    corpusDocuments: EvalDocSpec[];
    questions: EvalQuestion[];
  };

  const serviceInfo = await bgeClient.getServiceInfo(true);
  console.log(
    `[Eval] BGE-M3 Service ready=${serviceInfo.ready}, model=${serviceInfo.embeddingModel}, dim=${serviceInfo.embeddingDimension}, rerankerEnabled=${serviceInfo.rerankerEnabled}`,
  );

  // Locate admin user to own temporary eval docs
  const admin = await prisma.user.findFirst({
    where: { email: (process.env.INITIAL_ADMIN_EMAIL || '').trim() || undefined },
  });
  if (!admin) throw new Error('Admin user required in DB to seed temporary evaluation corpus.');

  const keyToDocId = new Map<string, string>();
  const docIdToKey = new Map<string, string>();
  const createdDocIds: string[] = [];

  try {
    console.log(`[Eval] Seeding ${dataset.corpusDocuments.length} legal evaluation documents...`);
    for (const spec of dataset.corpusDocuments) {
      const docId = crypto.randomUUID();
      const verId = crypto.randomUUID();
      const chunks = chunkLegalDocument(
        [{ pageNumber: 1, text: spec.content }],
        spec.title,
      );

      // Compute BOTH legacy 256-dim embeddings AND real BGE-M3 1024-dim embeddings (when service is ready)
      const legacyBatch = await legacyEmbed.embedBatch(
        chunks.map((c) => (c.sectionHeading ? `${c.sectionHeading}\n${c.content}` : c.content)),
      );
      let bgeBatch: { vectors: number[][]; model: string; revision: string } | null = null;
      if (serviceInfo.ready) {
        const res = await bgeClient.embedTexts(
          chunks.map((c) => `${spec.title} — ${c.sectionHeading ?? ''}\n${c.content}`),
          'document',
        );
        bgeBatch = { vectors: res.vectors, model: res.model, revision: res.revision };
      }

      const now = new Date();
      await prisma.$transaction(async (tx) => {
        await tx.knowledgeBaseDocument.create({
          data: {
            id: docId,
            title: `[EVAL] ${spec.title}`,
            category: spec.category,
            audience: spec.audience,
            jurisdiction: spec.jurisdiction,
            authorityType: spec.authorityType,
            sourceAuthority: spec.sourceAuthority,
            effectiveDate: new Date(spec.effectiveDate),
            status: KnowledgeBaseDocumentStatus.PUBLISHED,
            activeVersionId: verId,
            latestVersionNumber: 1,
            uploadedByUserId: admin.id,
            publishedAt: now,
          },
        });
        await tx.knowledgeBaseDocumentVersion.create({
          data: {
            id: verId,
            documentId: docId,
            versionNumber: 1,
            fileName: `${spec.key}.txt`,
            mimeType: 'text/plain',
            sizeBytes: Buffer.byteLength(spec.content, 'utf8'),
            sha256: crypto.createHash('sha256').update(spec.content).digest('hex'),
            storageProvider: 'LOCAL_PRIVATE',
            storagePath: `eval://${spec.key}`,
            extractionMethod: 'EVAL_CORPUS',
            extractedCharCount: spec.content.length,
            pageCount: 1,
            chunkCount: chunks.length,
            embeddingModel: bgeBatch?.model ?? 'inquirex-hybrid-v1',
            embeddingDimensions: bgeBatch ? 1024 : 256,
            chunkingVersion: LEGAL_CHUNKING_VERSION,
            status: KnowledgeBaseVersionStatus.PUBLISHED,
            progressPct: 100,
            processingStage: 'PUBLISHED',
            uploadedByUserId: admin.id,
            indexedAt: now,
            publishedAt: now,
          },
        });

        for (let i = 0; i < chunks.length; i++) {
          const c = chunks[i];
          const cid = crypto.randomUUID();
          await tx.knowledgeBaseChunk.create({
            data: {
              id: cid,
              documentId: docId,
              versionId: verId,
              versionNumber: 1,
              chunkIndex: c.chunkIndex,
              pageNumber: c.pageNumber,
              pageStart: c.pageStart,
              pageEnd: c.pageEnd,
              parentHeading: c.parentHeading,
              chapter: c.chapter,
              section: c.section,
              subsection: c.subsection,
              clause: c.clause,
              sectionHeading: c.sectionHeading,
              content: c.content,
              contentHash: c.contentHash,
              tokenCount: c.tokenCount,
              language: c.language,
              category: spec.category,
              audience: spec.audience,
              jurisdiction: spec.jurisdiction,
              authorityType: spec.authorityType,
              sourceAuthority: spec.sourceAuthority,
              effectiveDate: new Date(spec.effectiveDate),
              embeddingModel: bgeBatch?.model ?? 'inquirex-hybrid-v1',
              embeddingRevision: bgeBatch?.revision ?? 'local',
              embeddedAt: now,
              embedding: legacyBatch.vectors[i] ?? [],
            },
          });

          if (bgeBatch) {
            const vecLit = bgeClient.toPgVectorLiteral(bgeBatch.vectors[i]);
            await tx.$executeRaw(Prisma.sql`
              UPDATE inquire_x.knowledge_base_chunks
              SET
                embedding_1024 = ${vecLit}::public.vector,
                search_tsv = to_tsvector('simple', coalesce(parent_heading,'') || ' ' || coalesce(chapter,'') || ' ' || coalesce(section,'') || ' ' || coalesce(section_heading,'') || ' ' || content)
              WHERE id = ${cid}::uuid
            `);
          } else {
            await tx.$executeRaw(Prisma.sql`
              UPDATE inquire_x.knowledge_base_chunks
              SET search_tsv = to_tsvector('simple', coalesce(parent_heading,'') || ' ' || coalesce(chapter,'') || ' ' || coalesce(section,'') || ' ' || coalesce(section_heading,'') || ' ' || content)
              WHERE id = ${cid}::uuid
            `);
          }
        }
      });

      keyToDocId.set(spec.key, docId);
      docIdToKey.set(docId, spec.key);
      createdDocIds.push(docId);
    }

    // Helper to score a ranked list of docKeys for all 55 questions
    const evaluateRunner = async (
      engineName: string,
      queryFn: (q: EvalQuestion) => Promise<{ docKeys: string[]; latencyMs: number }>,
    ): Promise<EvalMetrics> => {
      let answerable = 0;
      let hit5 = 0;
      let hit10 = 0;
      let prec5Sum = 0;
      let mrrSum = 0;
      let ndcg5Sum = 0;
      let isolationChecks = 0;
      let isolationViolations = 0;
      let abstentionChecks = 0;
      let abstentionCorrect = 0;
      let enTotal = 0, enHit5 = 0;
      let hiTotal = 0, hiHit5 = 0;
      let mixTotal = 0, mixHit5 = 0;
      const latencies: number[] = [];

      for (const q of dataset.questions) {
        const res = await queryFn(q);
        latencies.push(res.latencyMs);
        const top5 = res.docKeys.slice(0, 5);
        const top10 = res.docKeys.slice(0, 10);

        if (q.forbiddenDocKey) {
          isolationChecks++;
          if (top10.includes(q.forbiddenDocKey)) {
            isolationViolations++;
          }
        }

        if (q.expectedDocKey === null) {
          if (!q.forbiddenDocKey) {
            abstentionChecks++;
            if (top5.length === 0) abstentionCorrect++;
          }
          continue;
        }

        answerable++;
        const firstRank = top10.indexOf(q.expectedDocKey);
        const in5 = firstRank >= 0 && firstRank < 5;
        const in10 = firstRank >= 0;
        if (in5) hit5++;
        if (in10) hit10++;
        if (firstRank >= 0) mrrSum += 1 / (firstRank + 1);
        if (in5) ndcg5Sum += 1 / Math.log2(firstRank + 2);
        const relIn5 = top5.filter((k) => k === q.expectedDocKey).length;
        prec5Sum += relIn5 / Math.max(1, Math.min(5, top5.length || 5));

        if (q.lang === 'en') {
          enTotal++;
          if (in5) enHit5++;
        } else if (q.lang === 'hi') {
          hiTotal++;
          if (in5) hiHit5++;
        } else {
          mixTotal++;
          if (in5) mixHit5++;
        }
      }

      const avg = latencies.reduce((a, b) => a + b, 0) / Math.max(1, latencies.length);
      return {
        engine: engineName,
        totalQuestions: dataset.questions.length,
        answerableQuestions: answerable,
        recallAt5: Number((hit5 / Math.max(1, answerable)).toFixed(4)),
        recallAt10: Number((hit10 / Math.max(1, answerable)).toFixed(4)),
        precisionAt5: Number((prec5Sum / Math.max(1, answerable)).toFixed(4)),
        mrr: Number((mrrSum / Math.max(1, answerable)).toFixed(4)),
        ndcgAt5: Number((ndcg5Sum / Math.max(1, answerable)).toFixed(4)),
        audienceIsolationPassRate: Number(
          ((isolationChecks - isolationViolations) / Math.max(1, isolationChecks)).toFixed(4),
        ),
        isolationViolations,
        abstentionAccuracy: Number((abstentionCorrect / Math.max(1, abstentionChecks)).toFixed(4)),
        avgLatencyMs: Math.round(avg),
        p95LatencyMs: percentile(latencies, 95),
        englishRecallAt5: Number((enHit5 / Math.max(1, enTotal)).toFixed(4)),
        hindiRecallAt5: Number((hiHit5 / Math.max(1, hiTotal)).toFixed(4)),
        hinglishRecallAt5: Number((mixHit5 / Math.max(1, mixTotal)).toFixed(4)),
      };
    };

    // 1. Run Baseline (Legacy 256-dim cosine-only over loaded chunks)
    const allEvalChunks = await prisma.knowledgeBaseChunk.findMany({
      where: { documentId: { in: createdDocIds } },
    });

    const baselineMetrics = await evaluateRunner('legacy-256d-inquirex-hybrid-v1', async (q) => {
      const t0 = Date.now();
      const allowed =
        q.role === 'ADVOCATE'
          ? new Set<KnowledgeBaseAudience>(['ADVOCATE', 'BOTH'])
          : new Set<KnowledgeBaseAudience>(['USER', 'BOTH']);
      const qv = (await legacyEmbed.embedText(q.query)).vector;
      const scored = allEvalChunks
        .filter((c) => allowed.has(c.audience))
        .map((c) => ({
          docKey: docIdToKey.get(c.documentId) || '',
          score: legacyEmbed.cosineSimilarity(qv, c.embedding),
        }))
        .filter((x) => x.score >= 0.28)
        .sort((a, b) => b.score - a.score)
        .slice(0, 10);
      return { docKeys: scored.map((s) => s.docKey), latencyMs: Date.now() - t0 };
    });

    // 2. Run New Production Hybrid Pipeline (pgvector BGE-M3 + PostgreSQL FTS + RRF + Optional Reranker)
    const engineLabel = serviceInfo.ready
      ? `bge-m3-1024d-pgvector-fts-rrf${serviceInfo.rerankerEnabled ? '+reranker' : ''}`
      : 'pg-fts-rrf-fallback (bge-m3 offline)';

    const productionMetrics = await evaluateRunner(engineLabel, async (q) => {
      const t0 = Date.now();
      const allowed: KnowledgeBaseAudience[] =
        q.role === 'ADVOCATE' ? ['ADVOCATE', 'BOTH'] : ['USER', 'BOTH'];
      const res = await hybridRetrieval.retrieveKnowledgeBase({
        query: q.query,
        detectedLanguage: q.lang,
        allowedAudiences: allowed,
        actorRole: q.role,
        topKOverride: 10,
        skipCache: true,
      });
      const docKeys = res.hits
        .filter((h) => docIdToKey.has(h.documentId))
        .map((h) => docIdToKey.get(h.documentId)!);
      return { docKeys, latencyMs: Date.now() - t0 };
    });

    const report = {
      generatedAt: new Date().toISOString(),
      datasetVersion: dataset.version,
      bgeM3ServiceReady: serviceInfo.ready,
      rerankerEnabled: serviceInfo.rerankerEnabled,
      baseline: baselineMetrics,
      production: productionMetrics,
    };

    const outPath = path.resolve(__dirname, 'latest-report.json');
    await fs.writeFile(outPath, JSON.stringify(report, null, 2), 'utf8');
    console.log('\n=== INQUIRE-X 55-QUESTION LEGAL RAG EVALUATION REPORT ===');
    console.table([baselineMetrics, productionMetrics]);
    console.log(`Saved report to ${outPath}`);
  } finally {
    for (const id of createdDocIds) {
      await prisma.knowledgeBaseDocument.deleteMany({ where: { id } }).catch(() => {});
    }
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('Evaluation failed:', err);
  process.exit(1);
});
