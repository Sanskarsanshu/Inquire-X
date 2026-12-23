
<div align="center">

# Inquire-X

### AI-Powered Bilingual Indian Legal Intelligence, Private Document RAG & Advocate Collaboration Platform

**Understand Your Rights. Grounded in Law. Connected with Verified Advocates.**

[![Next.js](https://img.shields.io/badge/Next.js-15-black?logo=next.js)](https://nextjs.org/)
[![NestJS](https://img.shields.io/badge/NestJS-11-E0234E?logo=nestjs&logoColor=white)](https://nestjs.com/)
[![FastAPI](https://img.shields.io/badge/FastAPI-BGE--M3_1024d-009688?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-18_+_pgvector-336791?logo=postgresql&logoColor=white)](https://github.com/pgvector/pgvector)
[![Prisma](https://img.shields.io/badge/Prisma-ORM-2D3748?logo=prisma)](https://www.prisma.io/)
[![Socket.IO](https://img.shields.io/badge/Socket.IO-Live_Chat_&_Calls-010101?logo=socket.io)](https://socket.io/)
[![Sarvam AI](https://img.shields.io/badge/Sarvam_AI-EN%2FHI_Voice_&_LLM-FF6B35)](https://www.sarvam.ai/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)

<br />

<img src="./docs/screenshots/01-landing-page.png" alt="Inquire-X Landing Page — Understanding Your Legal Rights" width="100%" />

</div>

---

## Table of Contents

- [Overview](#overview)
- [Visual Tour of Inquire-X](#visual-tour-of-inquire-x)
  - [1. Citizen / User Workspace](#1-citizen--user-workspace)
  - [2. Real-Time Voice Mode (WebGL Particle Agent)](#2-real-time-voice-mode-webgl-particle-agent)
  - [3. Verified Advocates Directory & Live Messaging / Calls](#3-verified-advocates-directory--live-messaging--calls)
  - [4. Advocate Practice Workspace](#4-advocate-practice-workspace)
  - [5. Single-Admin Governance Console](#5-single-admin-governance-console)
- [System Architecture](#system-architecture)
- [Production BGE-M3 Legal RAG Pipeline & Benchmarks](#production-bge-m3-legal-rag-pipeline--benchmarks)
- [Security, Privacy & Isolation Architecture](#security-privacy--isolation-architecture)
- [Tech Stack](#tech-stack)
- [Repository Structure](#repository-structure)
- [Local Setup & Running All Services](#local-setup--running-all-services)
- [Verification & Evaluation Commands](#verification--evaluation-commands)
- [Cloud Deployment Topology](#cloud-deployment-topology)
- [Engineering Documentation Index](#engineering-documentation-index)
- [Legal Disclaimer](#legal-disclaimer)

---

## Overview

**Inquire-X** is a full-stack, three-role Indian legal-services platform (**Citizen / User**, **Verified Advocate**, and **Single-Admin Governance**) designed to make Indian legal information accessible in **English, Hindi (हिन्दी), and Hinglish** without sacrificing accuracy, source attribution, or strict client privacy.

### What Sets Inquire-X Apart
- **Bilingual Legal RAG Powered by `BAAI/bge-m3` (1024-dim) + PostgreSQL `pgvector` + FTS + RRF:** Combines dense multilingual semantic retrieval, PostgreSQL `tsvector` full-text search, Reciprocal Rank Fusion, legal-aware structural chunking (Chapters, Sections, Subsections, Provisos, Tables), and deterministic abstention to prevent fabricated statutory citations.
- **Strictly Isolated Private Per-Chat Document Vault:** Upload private PDFs, DOCX, TXT files, or photos into any chat thread. Chunks are embedded with `BAAI/bge-m3`, isolated strictly to `owner_user_id` and active chat `document_id` inside SQL, and never cross-contaminate other chats or other accounts.
- **ChatGPT-Style Conversational Voice Mode (EN / हिन्दी Auto-Detect):** Interactive plain-WebGL 3D Particle Agent backed by Sarvam AI automatic speech recognition (`saaras:v4`), `sarvam-105b-conversations`, and synchronized natural multilingual TTS (`bulbul:v4-flash`).
- **Independent UI Language vs. Conversation Language:** Switch the entire dashboard interface between English and Hindi instantly without ever translating or mutating historical conversations, while the chatbot automatically replies in the language of each incoming question.
- **End-to-End Advocate Verification & Real-Time Consultations:** Advocates submit LL.B. & State Bar Council certificates for per-document Admin review (served via 180-second signed URLs) before becoming discoverable for real-time Socket.IO messaging, voice notes, attachments, and WebRTC audio/video calls.
- **Single-Admin Governance with Privacy Wall & Dynamic AI Key Vault:** Mandatory TOTP MFA, strict Privacy Wall (Admin sees counts & telemetry only — never private citizen-advocate chats or private vault files), Admin-managed Knowledge Base versioning/publishing/rollback, and an AES-256-GCM encrypted runtime API key vault for zero-downtime key rotation.

---

## Visual Tour of Inquire-X

### 1. Citizen / User Workspace

A distraction-free ChatGPT-style workspace with unified pinned navigation + scrollable chat history, floating `Simple / Detailed / Steps` response-style controls, per-chat private file vault, and bilingual English/Hindi switching.

| AI Legal Assistant Workspace | Structured Bilingual Legal Response & TTS |
| :---: | :---: |
| <img src="./docs/screenshots/02-user-ai-assistant.png" alt="User AI Legal Assistant Workspace" width="100%" /> | <img src="./docs/screenshots/06-ai-legal-response.png" alt="AI Legal Assistant IPC/BNS Response with Listen Controls" width="100%" /> |
| *Clean chat canvas with floating style controls, private file attachment vault, and instant `Start voice` launcher.* | *Structured Indian legal explanations (including IPC → BNS mapping) with built-in Sarvam AI `Listen` TTS playback, copy, save, and feedback controls.* |

---

### 2. Real-Time Voice Mode (WebGL Particle Agent)

Full-screen conversational voice interface featuring a custom zero-dependency WebGL particle bust synchronized to speech state (`listening`, `thinking`, `speaking`), automatic English / Hindi detection (`Auto · EN / हिन्दी`), and live voice selection (`Shubh`, `Simran`, and more).

<p align="center">
  <img src="./docs/screenshots/03-voice-mode-webgl.png" alt="Inquire-X Interactive WebGL Particle Agent Voice Mode" width="92%" />
</p>

---

### 3. Verified Advocates Directory & Live Messaging / Calls

Citizens discover Admin-verified advocates filtered by practice area, city, court, and language, and launch direct matter-linked chats, voice notes, document/photo sharing, and live audio/video consultations with WhatsApp-style call history records.

| Verified Advocates Directory | Live Messaging, Audio & Video Call Logs |
| :---: | :---: |
| <img src="./docs/screenshots/04-advocates-directory.png" alt="Verified Advocates Directory" width="100%" /> | <img src="./docs/screenshots/05-messages-and-calls.png" alt="Real-Time Messages, Audio and Video Calls" width="100%" /> |
| *Search and filter verified Indian advocates across Family, Property/Tenancy, Consumer, Labour, Corporate, Criminal, and Cyber law.* | *Real-time Socket.IO messaging with online presence, call duration/status records, voice messages, and file attachments.* |

---

### 4. Advocate Practice Workspace

Dedicated workspace (`/advocate/dashboard`) sharing the cohesive Inquire-X design language with:
- **Practice Overview Dashboard:** Live analytics on active clients, unread inquiries, consultations, and matter distribution.
- **Private Matter AI (Advocate RAG):** Queries both Advocate-audience published Knowledge Base documents (`ADVOCATE` + `BOTH`) and strictly private client case files uploaded per thread.
- **Client Messages & Calls:** Real-time two-way messaging, media attachments, voice notes, and audio/video call signaling with clients.
- **Credential Onboarding & Verification:** Upload LL.B. Degree Certificate, State Bar Council Enrollment Certificate, and supporting credentials with per-document review status tracking, resubmission, and public profile management.
- **Settings, Security & Account Lifecycle:** Password & session management, TTS voice preferences, appearance palettes, and deactivation/deletion controls.

---

### 5. Single-Admin Governance Console

Restricted exclusively to a single MFA-enforced platform Administrator (`/admin/dashboard`) with an architectural **Privacy Wall** ensuring zero Admin visibility into private user-advocate conversations or private vault files.

<p align="center">
  <img src="./docs/screenshots/07-admin-governance-dashboard.jpg" alt="Admin Governance Dashboard — Operations Overview" width="95%" />
</p>

| Advocate Verification Queue (Signed PDF Review) | Live API Keys, Health Probes & Usage Monitor |
| :---: | :---: |
| <img src="./docs/screenshots/08-admin-verification-queue.png" alt="Admin Advocate Verification Queue" width="100%" /> | <img src="./docs/screenshots/09-admin-api-keys-usage.png" alt="Admin API Keys and Live Usage Monitor" width="100%" /> |
| *Inspect LL.B. & Bar Council PDFs via short-lived 180-second signed URLs with audit-logged per-document Verify, Request Replacement, or Reject decisions.* | *Real-time API telemetry (calls, success rate, p95 latency, cache hits) across Sarvam AI, Resend, Google OAuth, Gemini, and Neon DB with masked keys and live key rotation.* |

- **Admin Knowledge Base Management (`#knowledge-base`):** Upload PDF, DOCX, and TXT legal documents with category, jurisdiction, authority type, and `USER` / `ADVOCATE` / `BOTH` audience targeting; track async indexing progress; publish atomically; replace files with zero-downtime versioning; and roll back to prior versions.
- **Dynamic AI Provider Vault (`#settings`):** Validate, encrypt (`AES-256-GCM`), activate, deactivate, or roll back third-party AI API keys directly from the Admin Panel without editing `.env` files or redeploying.

---

## System Architecture

```mermaid
flowchart TD
  subgraph Client["Frontend — Next.js 15 (Vercel)"]
    WebUser["User Workspace & Voice Mode (WebGL)"]
    WebAdv["Advocate Workspace & Matter AI"]
    WebAdmin["Admin Governance, KB & Key Vault"]
  end

  subgraph Backend["Core API — NestJS 11 + Socket.IO (Render Web Service)"]
    Auth["Auth, RBAC, CSRF, TOTP MFA & Cookies"]
    RagOrch["Hybrid RAG Orchestrator & Citation Validator"]
    KbSvc["Knowledge Base Lifecycle & BullMQ / DB Worker"]
    Realtime["Socket.IO Messaging & WebRTC Signaling"]
    Vault["AES-256-GCM AI Provider Vault & Telemetry"]
  end

  subgraph PrivateAI["Private Embedding & Extraction Service (Render pserv)"]
    Bge["FastAPI + BAAI/bge-m3 (1024-dim) + PyMuPDF / DOCX / OCR"]
  end

  subgraph DataInfra["Data, Storage & External AI"]
    Neon[("Neon PostgreSQL 18 + pgvector HNSW + tsvector GIN")]
    ObjStore[("Cloudflare R2 / AWS S3 Private Storage")]
    Redis[("Managed Redis (BullMQ)")]
    Clam["ClamAV Malware Scanner"]
    Sarvam["Sarvam AI (LLM, Bulbul v4 TTS, Saaras v4 STT, Mayura)"]
  end

  WebUser & WebAdv & WebAdmin -->|"HTTPS + HttpOnly Cookies + CSRF + WSS"| Backend
  RagOrch -->|"Bearer Token (Internal Only)"| Bge
  KbSvc -->|"Extract + Batch 1024d Embed"| Bge
  KbSvc -->|"Private Binaries (Fail-Closed in Prod)"| ObjStore
  KbSvc -->|"Async Jobs"| Redis
  KbSvc -->|"INSTREAM Scan"| Clam
  Auth & RagOrch & KbSvc & Realtime & Vault --> Neon
  RagOrch & Vault --> Sarvam
```

---

## Production BGE-M3 Legal RAG Pipeline & Benchmarks

Inquire-X uses a multi-stage hybrid retrieval pipeline engineered specifically for Indian statutory and case-law accuracy:

1. **Ingestion & Legal-Aware Chunking (`legal-v2`):** Extracts text, headings, and Markdown tables via PyMuPDF (`fitz`), `python-docx`, UTF-8 text, and optional Tesseract OCR (`eng+hin`). Preserves **Chapters, Sections, Subsections, Provisos, Illustrations, and Table headers** across chunk boundaries with 500-token targets and 75-token overlap.
2. **Multilingual 1024-Dim Embeddings (`BAAI/bge-m3`):** Unit-normalized 1024-dim dense vectors stored in PostgreSQL `public.vector(1024)` with HNSW cosine indexes (`idx_kb_chunks_embedding_1024_hnsw`, `idx_user_doc_chunks_embedding_1024_hnsw`).
3. **Dual-Channel Hybrid Retrieval + RRF:**
   - **Channel A (Dense Semantic):** `pgvector` cosine distance (`OPERATOR(public.<=>)`), enforcing `status = 'PUBLISHED'`, `version_id = active_version_id`, and `audience = ANY($allowed)` **inside SQL before rows leave PostgreSQL**.
   - **Channel B (Lexical FTS):** PostgreSQL `tsvector` + GIN + `ts_rank_cd` with generic legal structural stopword filtering (`section`, `act`, `धारा`, `अधिनियम`) and exact statutory reference boosting (`Section 138`, `धारा 10`).
   - **Channel C (Fusion & Calibration):** Reciprocal Rank Fusion ($\sum \frac{1}{k + \text{rank}}$) with calibrated dense similarity floors so unindexed statutes (e.g., Income Tax Act against a Tenancy Act corpus) cannot bypass semantic gating.
4. **Deterministic Abstention & Citation Validation:** Prompt-level abstention tokens (`[INSUFFICIENT_KB_EVIDENCE]`, `[INSUFFICIENT_PRIVATE_EVIDENCE]`), statutory section ID verification against retrieved passages, citation ID whitelisting, and honest `grounded: false` labeling whenever evidence is absent or general LLM fallback is used.

### Verified 55-Question Bilingual Legal Evaluation Results

Executed live against Neon PostgreSQL (`pgvector 0.8.7`) and `BAAI/bge-m3` via `pnpm --filter @inquire-x/api exec tsx src/scripts/rag-eval/run-eval.ts` (report saved at [latest-report.json](./apps/api/src/scripts/rag-eval/latest-report.json)):

| Metric | Legacy 256d Baseline (`inquirex-hybrid-v1`) | Production Hybrid (`BAAI/bge-m3` + `pgvector` + FTS + RRF) |
| :--- | :---: | :---: |
| **Recall@5** (46 answerable questions) | `50.0%` | **`100.0%`** |
| **Recall@10** | `50.0%` | **`100.0%`** |
| **Precision@5** | `44.57%` | **`70.51%`** |
| **MRR (Mean Reciprocal Rank)** | `0.5000` | **`1.0000`** |
| **NDCG@5** | `0.5000` | **`1.0000`** |
| **English / Hindi / Hinglish Recall@5** | `59.4%` / `33.3%` / `20.0%` | **`100%` / `100%` / `100%`** |
| **User vs. Advocate Audience Isolation** | `100%` (0 violations) | **`100%` (0 violations)** |
| **Unanswerable Query Abstention Accuracy** | `100%` | **`100%`** |
| **Latency (Avg / p95 on CPU)** | — | **`586 ms` / `649 ms`** |

---

## Security, Privacy & Isolation Architecture

- **Authentication & Session Security:** Argon2id password hashing, JWT access tokens + rotating refresh tokens stored exclusively in `HttpOnly` cookies, automatic cross-site `SameSite=None; Secure` detection for Vercel ↔ Render, Double-Submit `X-CSRF-Token` validation, Google OAuth 2.0, and mandatory TOTP MFA for the single platform Admin.
- **Role-Based Access Control (RBAC) & Tenant Isolation:**
  - Server-side `JwtCookieAuthGuard` + `RbacGuard` on all protected endpoints.
  - Knowledge Base audience permissions (`USER`, `ADVOCATE`, `BOTH`) derived strictly from the authenticated principal on the backend and enforced inside SQL `WHERE` clauses.
  - Private per-chat document chunks filtered by both `owner_user_id` and active chat `document_id` inside every SQL query (`0` cross-user and `0` cross-advocate leakage verified).
- **Fail-Closed Production Guardrails:**
  - `services/embedding-service` fails closed (`HTTP 503`) in production if `EMBEDDING_SERVICE_API_KEY` is missing, enforces concurrency semaphores (`MAX_CONCURRENT_INFERENCES`), bounded rate limiting, and request timeouts.
  - `ObjectStorageService` fails closed (`HTTP 503 OBJECT_STORAGE_NOT_CONFIGURED`) in production if S3/R2 credentials are missing rather than silently writing to ephemeral container disk.
- **Secret Protection & Prompt-Injection Defense:** Dynamic AI keys encrypted at rest with `AES-256-GCM` (master key outside DB), strict masking on all API responses, untrusted-data XML delimiters (`<KNOWLEDGE_BASE_EXCERPTS>`, `<PRIVATE_DOCUMENT_EXCERPTS>`) in LLM prompts, magic-byte file verification, and `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true })` against mass assignment.

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend (`apps/web`)** | Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS, Lucide Icons, Motion, Custom WebGL Particle Agent |
| **Backend API (`apps/api`)** | NestJS 11, TypeScript, Prisma ORM 6, Express, Socket.IO 4, Helmet, Argon2id, Multer, BullMQ + IORedis, AWS SDK v3 (S3/R2) |
| **Embedding & Extraction (`services/embedding-service`)** | Python 3.12+, FastAPI, Uvicorn, `sentence-transformers` (`BAAI/bge-m3`), PyTorch, PyMuPDF, `python-docx`, Tesseract OCR (`eng+hin`) |
| **Database & Search** | PostgreSQL 18 (Neon) with `pgvector` (HNSW cosine), `pg_trgm`, `unaccent`, and native `tsvector` GIN Full-Text Search |
| **Voice & LLM AI** | Sarvam AI (`sarvam-105b-conversations`, `bulbul:v4-flash` TTS, `saaras:v4` STT, `mayura:v1` Translate), optional Gemini fallback |
| **Infrastructure (Zero-Cost Tier)** | Cloudflare Workers Free (Static Export + Same-Origin API/WebSocket Proxy), Render Free Web Service (`render.yaml`), Neon Free PostgreSQL + `pgvector`, Cloudflare Workers AI (`@cf/baai/bge-m3`), Supabase Storage Free (S3), Resend Free |

---

## Repository Structure

```text
Inquire-X/
├── apps/
│   ├── web/                          # Next.js 15 App Router frontend
│   │   └── src/
│   │       ├── app/                  # Routes: /, /portal, /auth/*, /user/*, /advocate/*, /admin/*
│   │       ├── components/           # User, Advocate, Admin, Voice Mode, Realtime Messaging & UI kits
│   │       └── lib/                  # Typed API client, Socket.IO hook, centralized EN/HI i18n
│   └── api/                          # NestJS 11 backend API + Socket.IO server
│       ├── prisma/
│       │   ├── schema.prisma         # Full relational + pgvector(1024) + tsvector schema
│       │   └── sql/                  # 001_pgvector_fts_indexes.sql (HNSW + GIN + trigram)
│       └── src/
│           ├── auth/                 # Cookies, CSRF, RBAC, Google OAuth, TOTP MFA
│           ├── rag/                  # HybridRetrieval, KnowledgeBase, BGE client, LegalChunker, ObjectStorage, Queue
│           ├── advocates/            # Directory, Verification onboarding, Signed PDFs, Matter messaging
│           ├── ai-providers/         # AES-256-GCM dynamic AI API key vault & live validation
│           ├── realtime/             # Socket.IO messaging & WebRTC audio/video call signaling
│           ├── tts/                  # Sarvam AI Bulbul v4 TTS & Saaras v4 auto-detect STT
│           ├── telemetry/            # Live API key usage & latency monitoring
│           └── scripts/              # db:migrate:deploy, backfill-private-embeddings, verify-rag-unit, rag-eval/
├── services/
│   └── embedding-service/            # Private Python FastAPI BAAI/bge-m3 + Document Extraction service
│       ├── app/                      # Config, fail-closed security, model manager, routes (/v1/embeddings, /v1/extract)
│       ├── tests/                    # Pytest integration suite
│       └── Dockerfile                # Production Docker image with tesseract-ocr (eng + hin)
├── docs/
│   └── screenshots/                  # Application screenshots featured in this README
├── render.yaml                       # Render Free Blueprint (API + DB_WORKER + memory safeguards)
├── .env.example                      # Complete environment variable reference
└── RAG_*.md / EMBEDDING_SERVICE.md   # Architecture, Retrieval, Security, Evaluation & Deployment guides
```

---

## Local Setup & Running All Services

### Prerequisites
- **Node.js** `>= 20.x` and **pnpm** `>= 10.x`
- **Python** `3.12` or `3.13` (for the local `BAAI/bge-m3` embedding service)
- **PostgreSQL 16+** (or Neon) with `pgvector`, `pg_trgm`, and `unaccent` extensions available

### 1. Install Workspace Dependencies
```bash
pnpm install
```

### 2. Configure Environment Variables
Copy `.env.example` into `apps/api/.env` and configure `apps/web/.env.local`:
```bash
# apps/web/.env.local
NEXT_PUBLIC_API_URL=http://localhost:4000/api/v1
```
Fill in `DATABASE_URL`, `JWT_ACCESS_SECRET`, `MFA_ENCRYPTION_KEY`, `AI_CREDENTIALS_ENCRYPTION_KEY` (64 hex chars), `EMBEDDING_SERVICE_API_KEY`, and `SARVAM_API_KEY` in `apps/api/.env` (never commit `.env` files).

### 3. Run Database Extensions, Schema & pgvector HNSW/GIN Migrations
```bash
pnpm --filter @inquire-x/api run db:migrate:deploy
pnpm --filter @inquire-x/api run prisma:generate
```

### 4. Start the Python BGE-M3 Embedding Service (`http://127.0.0.1:8001`)
```powershell
cd services/embedding-service
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt

# Optional: keep HuggingFace model cache inside the repo (ignored by .gitignore)
$env:HF_HOME = "$PWD\.hf_cache"
$env:EMBEDDING_SERVICE_API_KEY = "<same-key-as-apps-api-env>"
$env:RERANKER_ENABLED = "false"
uvicorn app.main:app --host 127.0.0.1 --port 8001
```

### 5. Start the NestJS API (`http://localhost:4000`) & Next.js Frontend (`http://localhost:3000`)
```bash
# Terminal 1 — NestJS API + Socket.IO
pnpm dev:api

# Terminal 2 — Next.js 15 Frontend
pnpm dev:web
```

---

## Verification & Evaluation Commands

```bash
# Typecheck & production builds
pnpm typecheck:api && pnpm build:api
pnpm typecheck:web && pnpm build:web

# Deterministic RAG unit tests (legal chunker, tables, query analyzer, FTS stopwords)
pnpm --filter @inquire-x/api exec tsx src/scripts/verify-rag-unit.ts

# Python BGE-M3 embedding & security pytest suite (6 tests incl. fail-closed prod auth)
cd services/embedding-service && pytest tests/test_service.py -v

# 55-question bilingual Indian legal RAG evaluation harness
pnpm --filter @inquire-x/api exec tsx src/scripts/rag-eval/run-eval.ts

# Backfill legacy private chat chunks with 1024-dim BGE-M3 vectors
pnpm --filter @inquire-x/api run rag:backfill-private
```

---

## Cloud Deployment Topology (Zero-Cost Tier vs. Production)

### Zero-Cost Deployment Architecture ($0/month — Suitable for Academic Demonstration & Evaluation)

Configured in [render.yaml](./render.yaml) and [apps/web/wrangler.jsonc](./apps/web/wrangler.jsonc) with **no paid subscriptions, no credit card requirements, and no automatic paid upgrades**:

- **Cloudflare Workers Free (`apps/web`):** Serves the Next.js 15 static export (`output: 'export'`) directly from Cloudflare's edge `ASSETS` (0 ms Worker CPU for static pages/assets) and uses [apps/web/worker.ts](./apps/web/worker.ts) (`~1.4 KiB` gzipped) to handle `/user/advocates/:id` deep links and proxy `/api/*` + `/socket.io/*` same-origin to Render. This keeps `HttpOnly` auth cookies strictly first-party (`SameSite=Lax; Secure`), avoiding Safari/Brave third-party cookie blocking.
- **Render Free Web Service (`inquire-x-api`):** Runs NestJS + Socket.IO + Neon-backed `DB_WORKER` (`KB_WORKER_CONCURRENCY=1`, `NODE_OPTIONS=--max-old-space-size=384`, `10 MB` upload caps, `MAX_CONCURRENT_UPLOADS=2`, `PDF_MAX_PAGES=80`, `TTS_CACHE_MAX_BYTES=8 MB`). Runs additive-only idempotent `db:migrate:deploy` in `buildCommand` with a destructive-SQL pre-check.
- **Neon Free PostgreSQL (`pgvector`):** Stores relational data, 1024-dim dense vectors (HNSW), PostgreSQL `tsvector` GIN FTS indexes, and persistent `DB_WORKER` ingestion jobs (use pooled `-pooler` URL with `?schema=inquire_x&connection_limit=5`).
- **Cloudflare Workers AI Free (`@cf/baai/bge-m3`):** Generates 1024-dim L2-normalized multilingual embeddings (10,000 Neurons/day free; strict `embedding_model` SQL isolation prevents mixing vectors across models).
- **Supabase Storage Free (S3-Compatible Private Bucket):** Durable private storage for Knowledge Base documents, private chat files, advocate verification certificates, and chat attachments (1 GB storage, 50 MB max/file, 5 GB egress/mo; fail-closed in production if unset).
- **Sarvam AI & Resend Free:** Sarvam AI powers chat, STT, and TTS using finite prepaid/signup credits (not unlimited free); Resend Free provides 3,000 transactional emails/month (100/day).

#### Known Free-Tier Limitations (Why This Tier Is NOT Ready for Real Public Production)

- **Cold Starts & Availability:** Render Free spins down after 15 minutes of inactivity (~30–50s wake latency, dropping active Socket.IO/WebRTC sessions) and suspends at 750 instance hrs/month or 100 GB egress/month; Neon Free suspends after 5 minutes idle; **Supabase Free auto-pauses after 7 consecutive days of inactivity** until manually restored in the Dashboard.
- **512 MB Memory Ceiling:** Concurrent large file uploads are bounded (`HTTP 503 UPLOAD_BUSY`), private image OCR (`tesseract.js`) is disabled (`PRIVATE_IMAGE_OCR_ENABLED=false`), and cross-encoder reranking is disabled (`RERANKER_ENABLED=false`).
- **No Scanned-PDF OCR or Live Antivirus:** Without the self-hosted Python container and ClamAV daemon, scanned image-only PDFs fail ingestion honestly (`ocrStatus: 'UNAVAILABLE'`), and uploaded documents permanently record `malwareScanStatus: 'UNAVAILABLE_HEURISTIC_ONLY'` (heuristic signature inspection only — never labeled malware-free).
- **Quota Caps:** Cloudflare Workers Free enforces 100,000 Worker requests/day (including proxied API calls) and 10 ms CPU/request; Cloudflare Workers AI enforces 10,000 Neurons/day; Sarvam AI calls stop once credits reach ₹0.

### Real Public Production Upgrade Path

For live public legal-services deployment with real clients and confidential documents, upgrade to dedicated paid infrastructure: always-on backend containers (≥ 2–4 GB RAM) with paid `preDeployCommand` migrations, a private self-hosted `services/embedding-service` container (4–8 GB RAM for `BAAI/bge-m3` + Tesseract OCR + optional reranker), managed Redis for BullMQ, a private ClamAV TCP `INSTREAM` scanner, non-pausing S3/R2 object storage, and a custom domain.

---

## Engineering Documentation Index

| Document | Contents |
| :--- | :--- |
| [RAG_ARCHITECTURE.md](./RAG_ARCHITECTURE.md) | End-to-end BGE-M3 hybrid RAG system design & data flow |
| [EMBEDDING_SERVICE.md](./EMBEDDING_SERVICE.md) | Private FastAPI `BAAI/bge-m3` service API, sizing & auth |
| [RAG_RETRIEVAL.md](./RAG_RETRIEVAL.md) | Dense `pgvector`, PostgreSQL FTS, RRF fusion & abstention rules |
| [RAG_SECURITY.md](./RAG_SECURITY.md) | RBAC, audience isolation, prompt-injection & storage security |
| [RAG_EVALUATION.md](./RAG_EVALUATION.md) | 55-question bilingual benchmark methodology & metrics |
| [RAG_DEPLOYMENT.md](./RAG_DEPLOYMENT.md) | Render + Vercel + Neon + R2/S3 deployment runbook |
| [RAG_MIGRATION.md](./RAG_MIGRATION.md) | Migrating from 256d legacy vectors to 1024d `BAAI/bge-m3` |
| [API_SPECIFICATION.md](./API_SPECIFICATION.md) | Backend REST & WebSocket API specification |

---

## Legal Disclaimer

> **Inquire-X provides general Indian legal information and AI-assisted document explanations grounded in uploaded or published reference materials. AI-generated outputs do not constitute formal legal advice and do not create an attorney–client relationship. For case-specific advice or representation, consult a qualified advocate enrolled with a State Bar Council.**
