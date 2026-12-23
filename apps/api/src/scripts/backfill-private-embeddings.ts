/**
 * Backfills 1024-dimensional BGE-M3 embeddings (`embedding_1024`) and `search_tsv`
 * for any existing private per-chat chunks in `inquire_x.user_document_chunks`
 * that were indexed before BGE-M3 pgvector was enabled.
 *
 * Non-destructive & idempotent: only updates rows where `embedding_1024 IS NULL`.
 *
 * Usage:
 *   pnpm --filter @inquire-x/api exec tsx src/scripts/backfill-private-embeddings.ts
 */
import path from 'node:path';
import dotenv from 'dotenv';
import { Prisma, PrismaClient } from '@prisma/client';
import { BgeEmbeddingClientService } from '../rag/bge-embedding-client.service';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

async function main() {
  const prisma = new PrismaClient();
  const bge = new BgeEmbeddingClientService();

  try {
    const missing = await prisma.$queryRaw<
      { id: string; document_id: string; section_heading: string | null; content: string }[]
    >(Prisma.sql`
      SELECT id, document_id, section_heading, content
      FROM inquire_x.user_document_chunks
      WHERE embedding_1024 IS NULL
      ORDER BY created_at ASC
    `);

    if (missing.length === 0) {
      console.log('[Private Backfill] All user_document_chunks already have 1024-dim BGE-M3 embeddings.');
      return;
    }

    console.log(`[Private Backfill] Found ${missing.length} private chunks without embedding_1024. Generating BGE-M3 embeddings...`);

    const batchSize = 32;
    let updated = 0;
    let modelName = '';
    for (let i = 0; i < missing.length; i += batchSize) {
      const batch = missing.slice(i, i + batchSize);
      const texts = batch.map((r) =>
        r.section_heading ? `${r.section_heading}\n${r.content}` : r.content,
      );
      const embedRes = await bge.embedTexts(texts, 'document');
      modelName = embedRes.model;

      for (let j = 0; j < batch.length; j++) {
        const row = batch[j];
        const vecLit = bge.toPgVectorLiteral(embedRes.vectors[j]);
        await prisma.$executeRaw(Prisma.sql`
          UPDATE inquire_x.user_document_chunks
          SET
            embedding_1024 = ${vecLit}::public.vector,
            embedding_model = ${embedRes.model},
            search_tsv = COALESCE(search_tsv, to_tsvector('simple', coalesce(section_heading, '') || ' ' || content))
          WHERE id = ${row.id}::uuid
        `);
        updated++;
      }
    }

    const verify = await prisma.$queryRaw<
      { total: bigint; with_vec: bigint; with_tsv: bigint }[]
    >(Prisma.sql`
      SELECT
        COUNT(*)::bigint AS total,
        COUNT(embedding_1024)::bigint AS with_vec,
        COUNT(search_tsv)::bigint AS with_tsv
      FROM inquire_x.user_document_chunks
    `);

    console.log(
      `[Private Backfill] Completed: updated ${updated} chunks using ${modelName} (1024d).`,
    );
    console.log(
      `[Private Backfill] DB verification: total=${verify[0]?.total}, embedding_1024=${verify[0]?.with_vec}, search_tsv=${verify[0]?.with_tsv}`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('[Private Backfill] FAILED:', err instanceof Error ? err.message : err);
  process.exit(1);
});
