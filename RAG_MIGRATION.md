# Inquire-X — Safe Embedding Migration Guide (`RAG_MIGRATION.md`)

## 1. Migration Objective

Safely migrate Inquire-X Knowledge Base and Private Chat RAG embeddings from the legacy 256-dimensional local feature-hashed model (`inquirex-hybrid-v1`, stored in `Float[]`) to **1024-dimensional `BAAI/bge-m3`** dense vectors stored in PostgreSQL **`pgvector` (`public.vector(1024)`)**.

## 2. Non-Destructive Dual-Column Architecture

1. **Zero Mixing of Dimensions:** Legacy 256-dim embeddings remain isolated in `knowledge_base_chunks.embedding` (`Float[]`). New 1024-dim BGE-M3 vectors are stored in `knowledge_base_chunks.embedding_1024` (`public.vector(1024)`), tagged with `embedding_model = 'BAAI/bge-m3'`, `embedding_revision`, and `embedded_at`.
2. **SQL Model Guard:** Dense retrieval (`HybridRetrievalService`) strictly filters `WHERE c.embedding_1024 IS NOT NULL AND c.embedding_model = $activeModel`, making it impossible to compare vectors from different models or dimensions.
3. **Publish Gate:** `publishDocument()` verifies that `100%` of chunks in the target version have non-null `embedding_1024` before allowing publication.

## 3. Step-by-Step Migration Procedure

1. **Enable PostgreSQL extensions and schema updates (idempotent):**
   ```powershell
   pnpm --filter @inquire-x/api run prisma:push
   # Apply apps/api/prisma/sql/001_pgvector_fts_indexes.sql
   ```
   Creates `vector`, `pg_trgm`, `unaccent`, GIN FTS indexes (`idx_kb_chunks_search_tsv_gin`, `idx_user_doc_chunks_search_tsv_gin`), trigram heading index (`idx_kb_chunks_section_heading_trgm`), and HNSW cosine indexes (`idx_kb_chunks_embedding_1024_hnsw`, `idx_user_doc_chunks_embedding_1024_hnsw`).

2. **Start & verify the private BGE-M3 service:**
   Confirm `GET /ready` returns `200` (`embedding_loaded: true`, `dimension: 1024`).

3. **Check migration status via Admin UI or Diagnostics API:**
   `GET /api/v1/admin/knowledge-base/diagnostics` returns:
   - `vectorMigration.totalChunks`
   - `vectorMigration.bge1024Chunks`
   - `vectorMigration.legacy256Chunks`
   - `vectorMigration.migrationComplete`

4. **Execute shadow re-embedding migration:**
   Click **Migrate Legacy Chunks to BGE-M3** in Admin Panel → Knowledge Base, or call:
   `POST /api/v1/admin/knowledge-base/migrate-embeddings`
   - Re-embeds chunks where `embedding_1024 IS NULL` in batches via `BAAI/bge-m3`.
   - Backfills `search_tsv` where missing.
   - Updates version metadata (`embeddingProvider`, `embeddingModel`, `embeddingDimensions = 1024`).
   - Invalidates public retrieval cache and records `KB_EMBEDDINGS_MIGRATED_TO_BGE_M3` in `audit_logs`.

5. **Validate counts & run evaluation:**
   Confirm `legacy256Chunks === 0` and execute `pnpm --filter @inquire-x/api exec tsx src/scripts/rag-eval/run-eval.ts`.

## 4. Rollback Plan

Because the legacy `embedding Float[]` column and `EmbeddingService` (`inquirex-hybrid-v1`) are preserved untouched during shadow migration:
- **Version-level rollback:** Any replaced document version can be rolled back atomically via `POST /api/v1/admin/knowledge-base/:id/versions/:versionId/rollback`.
- **Service-level fallback:** If the BGE-M3 Python service becomes unreachable at runtime, `HybridRetrievalService` logs a warning and continues serving authorized published documents through Channel B (PostgreSQL Full-Text Search GIN + `ts_rank_cd`) without crashing chat.
- **Finalizing legacy column removal:** Only drop `knowledge_base_chunks.embedding` (`Float[]`) in a future release after production monitoring confirms 100% `embedding_1024` coverage and stable recall metrics.
