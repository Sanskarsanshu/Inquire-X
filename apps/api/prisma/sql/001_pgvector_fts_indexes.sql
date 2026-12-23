-- Inquire-X Production Legal RAG Migration: pgvector(1024) + Full-Text Search (tsvector + GIN)
-- Safe, idempotent, non-destructive (preserves legacy 256-dim Float[] embedding column for shadow migration & rollback).

-- 1. Enable required PostgreSQL extensions (in database default/public schema so vector type resolves globally)
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS unaccent;

-- 2. Ensure schema search_path covers both inquire_x and public (where pgvector types live)
SET search_path TO inquire_x, public;

-- 3. Populate FTS tsvector for any existing rows
UPDATE inquire_x.knowledge_base_chunks
SET search_tsv = to_tsvector(
  'simple',
  coalesce(parent_heading, '') || ' ' ||
  coalesce(chapter, '') || ' ' ||
  coalesce(section, '') || ' ' ||
  coalesce(subsection, '') || ' ' ||
  coalesce(clause, '') || ' ' ||
  coalesce(section_heading, '') || ' ' ||
  coalesce(content, '')
)
WHERE search_tsv IS NULL;

UPDATE inquire_x.user_document_chunks
SET search_tsv = to_tsvector(
  'simple',
  coalesce(section_heading, '') || ' ' || coalesce(content, '')
)
WHERE search_tsv IS NULL;

-- 4. Full-Text Search GIN indexes for fast exact legal term, Act name, and section-number keyword search
CREATE INDEX IF NOT EXISTS idx_kb_chunks_search_tsv_gin
  ON inquire_x.knowledge_base_chunks
  USING GIN (search_tsv);

CREATE INDEX IF NOT EXISTS idx_user_doc_chunks_search_tsv_gin
  ON inquire_x.user_document_chunks
  USING GIN (search_tsv);

-- 5. Trigram GIN index on section/heading for exact statutory identifier lookups (e.g. "Section 138", "498A")
CREATE INDEX IF NOT EXISTS idx_kb_chunks_section_heading_trgm
  ON inquire_x.knowledge_base_chunks
  USING GIN (section_heading public.gin_trgm_ops);

-- 6. pgvector HNSW cosine indexes for 1024-dimensional BGE-M3 embeddings
-- Note: For small datasets (< 5,000 chunks), PostgreSQL query planner may choose exact sequential scan when selective filters apply;
-- HNSW index accelerates larger corpora while preserving high recall (m=16, ef_construction=64).
CREATE INDEX IF NOT EXISTS idx_kb_chunks_embedding_1024_hnsw
  ON inquire_x.knowledge_base_chunks
  USING hnsw (embedding_1024 public.vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);

CREATE INDEX IF NOT EXISTS idx_user_doc_chunks_embedding_1024_hnsw
  ON inquire_x.user_document_chunks
  USING hnsw (embedding_1024 public.vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);
