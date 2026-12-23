# Inquire-X — Hybrid Legal Retrieval Engine (`RAG_RETRIEVAL.md`)

## 1. Retrieval Architecture

Implemented in `apps/api/src/rag/hybrid-retrieval.service.ts` and `apps/api/src/rag/query-understanding.util.ts`.

Every Knowledge Base query executes four distinct stages with authorization enforced **inside PostgreSQL SQL** before any candidate leaves the database:

### Stage 1 — Query Understanding
- Preserves the original multilingual query (no destructive rewriting; BGE-M3 handles English, Hindi, and Hinglish directly).
- Detects conversation language (`en`, `hi`, `mixed`).
- Extracts explicit Indian statutory identifiers (`Section 138`, `Article 21`, `धारा 10`, Act names such as NI Act, BNSS, Model Tenancy Act, Consumer Protection Act, RTI Act, BCI Rules), years, and jurisdiction hints.
- Flags brief ambiguous queries so generation can request missing facts when needed.
- Generates sanitized PostgreSQL `tsquery` lexemes for exact keyword lookup.

### Stage 2 — Channel A: Dense Semantic Search (`pgvector`)
- Generates a 1024-dimensional query embedding via `POST /v1/embeddings` (`BAAI/bge-m3`).
- Queries `inquire_x.knowledge_base_chunks` using PostgreSQL `pgvector` cosine distance operator `OPERATOR(public.<=>)` (similarity = `1.0 - distance`).
- Filters in SQL:
  - `d.status = 'PUBLISHED'`
  - `d.active_version_id = c.version_id` (zero stale/superseded chunks)
  - `d.audience::text = ANY($allowedAudiences)` AND `c.audience::text = ANY($allowedAudiences)`
  - `c.embedding_1024 IS NOT NULL` AND `c.embedding_model = $activeModel` (never compares mismatched models or dimensions)
- Default candidate count: `RAG_DENSE_TOP_K = 30`.

### Stage 3 — Channel B: Keyword Full-Text Search (PostgreSQL FTS)
- Queries `c.search_tsv` (indexed with GIN `idx_kb_chunks_search_tsv_gin`, built using the `'simple'` dictionary so Indian legal terms, numbers like `138` / `498A`, and Devanagari Hindi words are preserved verbatim).
- Ranks via PostgreSQL `ts_rank_cd` plus exact statutory section-reference boost (`+0.75` when an extracted section number matches `content` or `section_heading`).
- Note: This channel uses PostgreSQL `ts_rank_cd` (not BM25) and reports that transparently.
- Default candidate count: `RAG_KEYWORD_TOP_K = 30`.

### Stage 4 — Channel C: Reciprocal Rank Fusion (RRF) & Channel D: Reranking
- Deduplicates candidates by `chunk_id` and fuses ranks via standard RRF:
  $$\text{RRF}(d) = \sum_{c \in \{\text{dense}, \text{keyword}\}} \frac{1}{k + \text{rank}_c(d)}, \quad k = \text{RAG\_RRF\_K}\ (60)$$
- Applies a small authority tie-breaker favoring verified official legislation/judgments over general material and gently demoting superseded records.
- Sends top `RAG_RERANK_TOP_K` (default `30`) fused candidates to `BAAI/bge-reranker-v2-m3` (`POST /v1/rerank`), selecting `RAG_FINAL_TOP_K` (default `6`) final evidence chunks.
- If the reranker is disabled or temporarily unavailable, transparently falls back to RRF rankings and logs `rerankerUsed = false` in `rag_retrieval_logs`.

## 2. Private Per-Chat Hybrid Retrieval
`HybridRetrievalService.retrievePrivateDocuments()` queries `inquire_x.user_document_chunks` with mandatory SQL ownership & chat-scope predicates (`c.owner_user_id = $ownerUserId::uuid AND c.document_id = ANY($documentIds::uuid[])`), using `pgvector` `embedding_1024` + `search_tsv` FTS + RRF, and is **never** cached across users or mixed into the global Knowledge Base.

## 3. Scope-Aware Caching & Observability
- Public Knowledge Base results use a 60-second in-memory cache keyed by `sha256(normalizedQuery + sortedAudiences + jurisdiction + category + embeddingModel + activeDocumentVersionFingerprint + topK)`.
- Any Admin publish, disable, archive, metadata update, delete, or migration immediately invalidates the cache.
- Every KB query logs non-sensitive telemetry to `rag_retrieval_logs` (`queryId`, `actorRole`, `allowedAudiences`, `denseCount`, `keywordCount`, `fusedCount`, `rerankedCount`, `rerankerUsed`, `selectedChunkIds`, `embeddingModel`, `llmProvider`, and per-stage latencies).
