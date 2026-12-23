# Inquire-X — Production Legal RAG Architecture (`RAG_ARCHITECTURE.md`)

## 1. System Overview

Inquire-X implements a modular, multilingual (English, Hindi, Hinglish) Legal Retrieval-Augmented Generation (RAG) architecture integrated into the existing NestJS Core API (`apps/api`), Next.js 15 frontend (`apps/web`), PostgreSQL 18 + `pgvector` database, and a dedicated private Python FastAPI service (`services/embedding-service/`).

```text
                USERS / ADVOCATES / ADMIN
                           |
                     HTTPS (Next.js)
                     Vercel Frontend
                           |
                    Cookie JWT + CSRF
                           v
              Render NestJS Core API (:4000)
      +--------------------+--------------------+--------------------+
      |                    |                    |                    |
      v                    v                    v                    v
PostgreSQL 18        Redis + BullMQ      Private S3 / R2      Encrypted AI Vault
+ pgvector(1024)     (DB_WORKER          Object Storage       (Sarvam-105B LLM /
+ FTS tsvector GIN    fallback in dev)   (LOCAL_PRIVATE dev)   Gemini fallback)
      ^
      |  Internal Bearer Auth (Private Network)
      v
Python FastAPI Embedding & Extraction Service (:8001)
  - BAAI/bge-m3 (1024-dim dense multilingual embeddings, loaded once at startup)
  - BAAI/bge-reranker-v2-m3 (optional cross-encoder reranker with honest fallback)
  - PyMuPDF + python-docx + optional Docling & Tesseract OCR extraction
```

## 2. Service Responsibilities & Boundaries

| Component | Path | Responsibility |
|---|---|---|
| **Frontend (Next.js 15)** | `apps/web` | User AI Assistant, Advocate Matter AI, Admin Knowledge Base Manager, Citation Inspection UI. Never contacts BGE-M3 or holds AI credentials. |
| **Core API (NestJS)** | `apps/api/src/rag/` | Auth/RBAC, Knowledge Base CRUD & versioning, ingestion orchestration, query understanding, SQL-scoped hybrid retrieval, RRF fusion, reranker orchestration, context building, LLM synthesis, citation validation, audit logging, and retrieval telemetry. |
| **Private Embedding Service (FastAPI)** | `services/embedding-service/` | Hosts `BAAI/bge-m3` (1024-dim), optional `BAAI/bge-reranker-v2-m3`, and structured PDF/DOCX/TXT extraction (`PyMuPDF`, `python-docx`, optional `Docling` & `Tesseract`). |
| **PostgreSQL + pgvector** | `apps/api/prisma/` | Relational metadata, versions, legal authority provenance, 1024-dim `public.vector(1024)` embeddings + HNSW cosine indexes, `tsvector` + GIN FTS indexes, persistent ingestion job table, retrieval logs, and immutable audit logs. |
| **Private Object Storage** | `apps/api/src/rag/storage.service.ts` | S3 / Cloudflare R2 private storage for uploaded PDF/DOCX/TXT originals (with private local fallback `.private_vault/knowledge_base` in local development). |
| **Background Queue** | `apps/api/src/rag/ingestion-queue.service.ts` | Persistent job tracking in `knowledge_base_ingestion_jobs`, backed by BullMQ + Redis when `REDIS_URL` is configured or a crash-recovering PostgreSQL `DB_WORKER` with exponential backoff otherwise. |

## 3. Clear Separation of Pipeline Stages

1. **Storage & Security Scan**: `ObjectStorageService` (`storage.service.ts`) + signature/heuristic/ClamAV checks in `KnowledgeBaseService`.
2. **Structured Extraction**: `services/embedding-service/app/extraction_service.py` (Docling if installed, PyMuPDF page/table/OCR extraction, python-docx, UTF-8 TXT) with Node fallback (`pdf-parse` / `mammoth`).
3. **Legal-Aware Hierarchical Chunking**: `legal-chunker.util.ts` (`legal-v2` preserving Part/Chapter/Section/Subsection/Clause/Proviso/Tables and page ranges).
4. **Embedding Generation**: `BgeEmbeddingClientService` → `POST /v1/embeddings` (`BAAI/bge-m3`, 1024 finite floats validated).
5. **Vector & Keyword Storage**: Parameterized SQL updating `embedding_1024::public.vector` and `search_tsv` (`to_tsvector('simple', ...)`).
6. **Query Understanding**: `query-understanding.util.ts` (language detection, Indian statute/section/Act extraction, jurisdiction hints, ambiguity detection, safe FTS query building).
7. **Hybrid Retrieval & Reranking**: `HybridRetrievalService` (pgvector `<=>` + PostgreSQL FTS `ts_rank_cd` + RRF `k=60` + `BAAI/bge-reranker-v2-m3`).
8. **Context Construction & LLM Synthesis**: `RagService` (complete-passage budget selection, strict XML data isolation `<KNOWLEDGE_BASE_EXCERPTS>` / `<PRIVATE_DOCUMENT_EXCERPTS>`, Sarvam-105B primary + Gemini fallback + extractive zero-hallucination fallback).
9. **Citation Construction**: Backend-assembled citations strictly bound to retrieved chunk IDs, versions, sections, pages, and verified URLs.
10. **Evaluation**: `apps/api/src/scripts/rag-eval/` (55-question bilingual Indian legal benchmark comparing 256-dim baseline vs BGE-M3 hybrid pipeline).
