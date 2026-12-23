# Inquire-X — Production RAG Deployment Guide (`RAG_DEPLOYMENT.md`)

## 1. Topology

- **Frontend (`apps/web`):** Vercel (Next.js 15 App Router)
- **Main Backend (`apps/api`):** Render Web Service (NestJS + Prisma + Socket.IO + BullMQ worker)
- **Private Embedding Service (`services/embedding-service`):** Render Private Service (`type: pserv`, Docker, never exposed publicly)
- **Database:** Managed PostgreSQL 16+ / Neon PostgreSQL with `pgvector` (`>= 0.7`), `pg_trgm`, `unaccent`
- **Queue:** Managed Redis (`REDIS_URL`) powering BullMQ (`inquirex-kb-ingestion`)
- **File Storage:** Private S3-compatible bucket (Amazon S3 or Cloudflare R2 via `OBJECT_STORAGE_*`)

A ready-to-deploy Render Blueprint is provided at [`render.yaml`](render.yaml).

## 2. Resource Sizing (Honest Hardware Requirements)

| Service | Minimum Recommended Spec | Reason |
|---|---|---|
| `inquire-x-embedding-service` | **4 GB RAM / 2 vCPU** (Render Standard/Pro) + **10 GB persistent disk** mounted at `/var/cache/huggingface` | `BAAI/bge-m3` FP32 weights (~2.27 GB) + PyTorch runtime require ~3.0–3.5 GB RAM; optional `BAAI/bge-reranker-v2-m3` adds ~2.2 GB RAM (use 8 GB RAM if enabling reranker on CPU, or deploy on a GPU instance). Free-tier 512 MB instances will OOM immediately. |
| `inquire-x-api` | 1 GB RAM / 1 vCPU (Render Starter+) | NestJS API, Socket.IO, Prisma pool, BullMQ worker. |
| `inquire-x-redis` | Render Redis Starter (256 MB+) | BullMQ job persistence, retries, exponential backoff. |
| PostgreSQL + `pgvector` | Neon / Render Postgres with `pgvector` enabled | Stores relational tables, 1024-dim HNSW cosine index, and GIN `tsvector` indexes. |

## 3. Exact Deployment Steps

### Step 1 — Database Setup
1. Provision PostgreSQL with `pgvector` available.
2. Run:
   ```bash
   pnpm --filter @inquire-x/api run prisma:push
   # Execute apps/api/prisma/sql/001_pgvector_fts_indexes.sql against DATABASE_URL
   ```

### Step 2 — Private Object Storage (Cloudflare R2 or AWS S3)
1. Create a private bucket (block all public access).
2. Configure backend env vars: `OBJECT_STORAGE_ENDPOINT`, `OBJECT_STORAGE_REGION`, `OBJECT_STORAGE_BUCKET`, `OBJECT_STORAGE_ACCESS_KEY`, `OBJECT_STORAGE_SECRET_KEY`.

### Step 3 — Deploy Backend + Private BGE-M3 Service + Redis on Render
1. Connect the repository to Render using [`render.yaml`](render.yaml).
2. Set secret sync variables (`DATABASE_URL`, `OBJECT_STORAGE_*`, `AI_CREDENTIALS_ENCRYPTION_KEY`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `MFA_ENCRYPTION_KEY`, `WEB_URL`).
3. Note: `render.yaml` automatically wires `EMBEDDING_SERVICE_URL` over Render's private network and shares a generated `EMBEDDING_SERVICE_API_KEY` between `inquire-x-api` and `inquire-x-embedding-service`.
4. Verify `GET https://<api-host>/health/ready` returns `200` and `GET /api/v1/admin/knowledge-base/diagnostics` shows `embeddingService.ready = true`.

### Step 4 — Deploy Frontend on Vercel
1. Import `apps/web` as root directory in Vercel.
2. Set `NEXT_PUBLIC_API_URL=https://<api-host>/api/v1` and `NEXT_PUBLIC_SOCKET_URL=https://<api-host>`.
3. Never place `EMBEDDING_SERVICE_API_KEY`, `SARVAM_API_KEY`, `AI_CREDENTIALS_ENCRYPTION_KEY`, or `OBJECT_STORAGE_SECRET_KEY` in any `NEXT_PUBLIC_*` variable.
4. Set `WEB_URL=https://<your-vercel-domain>` on Render for strict CORS & cookie origin enforcement.
