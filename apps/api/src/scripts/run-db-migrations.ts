/**
 * Idempotent Production Database Migration & Verification Runner
 *
 * Runs cleanly on Render `preDeployCommand` or locally via:
 *   pnpm --filter @inquire-x/api run db:migrate:deploy
 *
 * Steps:
 *   1. Enables PostgreSQL extensions (vector, pg_trgm, unaccent) in `public` schema.
 *   2. Syncs Prisma schema (`prisma db push --skip-generate`) safely without destructive reset.
 *   3. Executes `apps/api/prisma/sql/001_pgvector_fts_indexes.sql` (HNSW cosine + GIN FTS + trigram).
 *   4. Verifies extensions, vector(1024) columns, tsvector columns, and all 5 expected indexes.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { PrismaClient } from '@prisma/client';

const apiRoot = path.resolve(__dirname, '../..');
dotenv.config({ path: path.join(apiRoot, '.env') });

async function main() {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is required to run db:migrate:deploy.');
  }

  const prisma = new PrismaClient();
  try {
    console.log('[DB Migrate] Step 1/4: Enabling PostgreSQL extensions (vector, pg_trgm, unaccent)...');
    await prisma.$executeRawUnsafe('CREATE EXTENSION IF NOT EXISTS vector SCHEMA public');
    await prisma.$executeRawUnsafe('CREATE EXTENSION IF NOT EXISTS pg_trgm SCHEMA public');
    await prisma.$executeRawUnsafe('CREATE EXTENSION IF NOT EXISTS unaccent SCHEMA public');
  } finally {
    await prisma.$disconnect();
  }

  console.log('[DB Migrate] Step 2/4: Applying Prisma schema changes...');
  const prismaCliPath = require.resolve('prisma/build/index.js', { paths: [apiRoot] });
  execFileSync(process.execPath, [prismaCliPath, 'db', 'push', '--skip-generate'], {
    cwd: apiRoot,
    stdio: 'inherit',
    env: process.env,
  });

  const prisma2 = new PrismaClient();
  try {
    console.log('[DB Migrate] Step 3/4: Applying pgvector HNSW & Full-Text Search GIN indexes...');
    const sqlPath = path.join(apiRoot, 'prisma/sql/001_pgvector_fts_indexes.sql');
    const sql = fs.readFileSync(sqlPath, 'utf8');
    const statements = sql
      .split(/;\s*\r?\n/)
      .map((s) => s.replace(/^--.*$/gm, '').trim())
      .filter(Boolean);

    for (const stmt of statements) {
      await prisma2.$executeRawUnsafe(stmt);
    }

    console.log('[DB Migrate] Step 4/4: Verifying extensions, vector(1024) columns, and indexes...');
    const exts = await prisma2.$queryRawUnsafe<{ extname: string; extversion: string }[]>(
      `SELECT extname, extversion FROM pg_extension WHERE extname IN ('vector', 'pg_trgm', 'unaccent') ORDER BY extname`,
    );
    const cols = await prisma2.$queryRawUnsafe<{ table_name: string; column_name: string; full_type: string }[]>(
      `SELECT c.table_name, c.column_name, format_type(a.atttypid, a.atttypmod) AS full_type
       FROM information_schema.columns c
       JOIN pg_class cl ON cl.relname = c.table_name
       JOIN pg_namespace ns ON ns.oid = cl.relnamespace AND ns.nspname = c.table_schema
       JOIN pg_attribute a ON a.attrelid = cl.oid AND a.attname = c.column_name
       WHERE c.table_schema = 'inquire_x'
         AND c.table_name IN ('knowledge_base_chunks', 'user_document_chunks')
         AND c.column_name IN ('embedding_1024', 'search_tsv')
       ORDER BY c.table_name, c.column_name`,
    );
    const idxs = await prisma2.$queryRawUnsafe<{ indexname: string }[]>(
      `SELECT indexname FROM pg_indexes WHERE schemaname = 'inquire_x' AND indexname LIKE 'idx_%chunks_%' ORDER BY indexname`,
    );

    if (exts.length < 3) {
      throw new Error(`Expected 3 extensions (vector, pg_trgm, unaccent); found ${exts.map((e) => e.extname).join(', ')}`);
    }
    if (cols.length < 4 || !cols.every((c) => c.full_type === 'vector(1024)' || c.full_type === 'tsvector')) {
      throw new Error(`Vector/FTS column verification failed: ${JSON.stringify(cols)}`);
    }
    if (idxs.length < 5) {
      throw new Error(`Expected 5 pgvector/FTS indexes; found ${idxs.map((i) => i.indexname).join(', ')}`);
    }

    console.log('[DB Migrate] Verified extensions:', exts.map((e) => `${e.extname}@${e.extversion}`).join(', '));
    console.log('[DB Migrate] Verified columns:', cols.map((c) => `${c.table_name}.${c.column_name}:${c.full_type}`).join(', '));
    console.log('[DB Migrate] Verified indexes:', idxs.map((i) => i.indexname).join(', '));
  } finally {
    await prisma2.$disconnect();
  }
}

main().catch((err) => {
  console.error('[DB Migrate] FAILED:', err instanceof Error ? err.message : err);
  process.exit(1);
});
