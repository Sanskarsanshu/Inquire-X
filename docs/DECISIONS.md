# Inquire-X — Architecture Decision Records (ADRs)

## ADR-0001: Modular Monolith + Separate Python AI Service
- **Status:** Accepted
- **Date:** 2026-12-20
- **Decision:** Use a pnpm monorepo with `apps/web` (Next.js App Router), `apps/api` (NestJS modular monolith + Socket.IO), and `apps/ai-service` (Python FastAPI) backed by PostgreSQL, Redis, RabbitMQ, private S3-compatible storage, and FAISS.
- **Rationale:** Keeps transactional authorization and business rules cohesive in NestJS while giving Python/FastAPI direct access to PyMuPDF, Tesseract/OpenCV, Sentence Transformers, and FAISS without premature microservices overhead.

## ADR-0002: Browser Authentication Strategy (Adapted from Connectly)
- **Status:** Accepted
- **Date:** 2026-12-20
- **Decision:** Use HTTP-only, `Secure`, `SameSite` access + refresh cookies with server-side SHA-256 hashed refresh sessions, refresh-token rotation with reuse detection, double-submit CSRF protection (`x-csrf-token` + origin allowlist), Argon2id password hashing, Google OAuth (state + PKCE), and mandatory MFA for privileged Admin accounts.
- **Rationale:** Proven working pattern in Connectly while satisfying `ARCHITECTURE.md` §5.2 and `SECURITY.md` §3.

## ADR-0003: Canonical Role, Permission & Feature Flag Naming Reconciliation
- **Status:** Accepted
- **Date:** 2026-12-20
- **Context:** Minor naming variations existed across `Inquire-x Project.md`, `ROLE.md`, `DATABASE_SCHEMA.md`, `API_SPECIFICATION.md`, and `SECURITY.md`.
- **Decision:**
  - Base roles: `USER`, `ADVOCATE`, `ADMIN` (with separate `account_status` and `advocate_verification_status` enums) plus granular `permissions` (e.g., `advocate.verification.view`, `advocate.verification.review`, `advocate.verification.approve`, `advocate.verification.reject`, `advocate.suspend`, `users.view`, `users.suspend`, `legal_sources.manage`, `moderation.review`, `payments.view`, `payments.refund`, `audit.view`, `platform.settings.manage`, `matter.exceptional_access.request`, `matter.exceptional_access.approve`).
  - Local API port: `4000` (configured via `API_PORT` / `API_URL`).
  - Feature flag keys: `UPPER_SNAKE_CASE` in environment & DB (`PUBLIC_ADVOCATE_DIRECTORY_ENABLED`, `ADVOCATE_PUBLIC_PROFILES_ENABLED`, `ADVOCATE_RATINGS_ENABLED`, `CONSULTATION_BOOKING_ENABLED`, `ONLINE_PAYMENTS_ENABLED`, `VIDEO_CONSULTATIONS_ENABLED`, `DEMO_VERIFICATION_MODE`), defaulting to `false` for all gated marketplace/commercial features until Indian legal review (BCI Rule 36 & DPDP Act 2023/Rules 2025).
  - Internal FastAPI prefix: `/internal/v1/rag/public/query` and `/internal/v1/rag/matter/query`, authenticated via short-lived signed internal service tokens (never browser-exposed).

## ADR-0004: Separate User, Advocate, and Admin Portals
- **Status:** Accepted
- **Date:** 2026-12-20
- **Decision:** Keep the public landing page (`/`) strictly focused on the **User Side** (bilingual legal assistance, document explanation, personal matters, and free legal aid discovery). Advocate onboarding/workspace (`/advocate/*`) and Admin Console (`/admin/*`) are separated into distinct dedicated experiences and route groups.
