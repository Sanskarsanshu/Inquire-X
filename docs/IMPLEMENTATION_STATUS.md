# Inquire-X — Implementation Status

> Last updated: 2026-12-20

## Completed
- **Monorepo & Web Foundation (`apps/web`)**: Initialized pnpm workspace (`package.json`, `pnpm-workspace.yaml`, `.gitignore`) and Next.js 15 App Router + TypeScript + Tailwind CSS web application with Inter and Noto Sans Devanagari fonts.
- **User-Side Landing Page (`/`)**:
  - Full-viewport live `<canvas>` **Dot-Matrix Hands Hero** (`DotMatrixHandsCanvas.tsx`) with pre-rendered DPR circle sprites, precomputed masks, `IntersectionObserver` pausing, 5-level LED halftone quantization, counter-phase drift/scale/roll, glitch-dissolve pose switching, 7fps horizontal row glitch, copy quiet zone, centre fade, and `window.__render` hook.
  - User-side editorial navigation (`AI Assistant`, `Documents`, `How It Works`, `My Matters`, `Legal Aid`, bilingual `EN / हिन्दी` toggle, `Sign In` pill) and rainbow-underglow CTA pill.
  - Below-the-fold User-side sections: 4-step legal journey, interactive bilingual illustrative AI preview, User capabilities cards, Free Legal Aid / NALSA official links, privacy & contextual legal disclaimer, and User-side footer.
- **Phase 1 — Full-Stack Authentication, RBAC, MFA & Sessions (`apps/api` + `apps/web` + Neon PostgreSQL)**:
  - **Database (`apps/api/prisma/schema.prisma`)**: Pushed `DB-0` schema to Neon PostgreSQL under an isolated `inquire_x` schema (`users`, `user_profiles`, `roles`, `permissions`, `role_permissions`, `user_roles`, `auth_sessions`, `oauth_accounts`, `email_verification_tokens`, `password_reset_tokens`, `mfa_challenges`, `advocate_profiles`, `feature_flags`, `audit_logs`).
  - **Bootstrap (`apps/api/src/scripts/bootstrap-admin.ts`)**: Seeded `USER`, `ADVOCATE`, `ADMIN` roles, 13 granular permissions, 7 server-side feature flags (all BCI-gated marketplace flags `false` by default), and the initial Super Admin account with mandatory first-login TOTP MFA enrollment.
  - **NestJS API (`apps/api`, `http://localhost:4000/api/v1`)**:
    - Argon2id password hashing + constant-time dummy hash against user enumeration.
    - HTTP-only cookies (`inquirex_access`, `inquirex_refresh`) + double-submit CSRF cookie/header (`inquirex_csrf` / `X-CSRF-Token`) + origin allowlist.
    - Refresh token rotation with **reuse detection** (replaying a rotated token revokes all user sessions).
    - Strict DTO validation (`whitelist: true, forbidNonWhitelisted: true`) preventing mass-assignment privilege escalation.
    - Live DB-verified `JwtCookieAuthGuard` + `RbacGuard` (`@RequireRoles`, `@RequirePermissions`).
    - Mandatory RFC 6238 TOTP MFA enrollment & verification for Admin login (`AES-256-GCM` encrypted secret at rest).
    - Google OAuth 2.0 Authorization Code + PKCE + state flow (`/api/v1/auth/google`, `/api/v1/auth/google/callback`) for User & Advocate portals (explicitly disabled for Admin).
    - Email verification and password reset workflows wired to Resend transactional email (`/auth/verify-email`, `/auth/forgot-password`, `/auth/reset-password`).
    - Append-only `audit_logs` writer (`AuditService`) + live admin endpoints (`GET /api/v1/admin/audit-logs`, `GET /api/v1/admin/feature-flags`) + health endpoints (`/health/live`, `/health/ready`).
  - **Frontend Auth & Protected Portals (`apps/web`, `http://localhost:3000`)**:
    - Typed cookie/CSRF/auto-refresh API client (`apps/web/src/lib/api.ts`) and `<AuthGuard>` (`apps/web/src/components/auth/AuthGuard.tsx`) enforcing server-verified role routing.
    - Live `<AuthPage>` (Canvas2D `Path2D` background paths) powering `/auth/login`, `/auth/register`, `/advocate/login`, `/advocate/apply`, `/admin/login` (with inline TOTP MFA enrollment + 6-digit verification step), plus `/auth/forgot-password`, `/auth/reset-password`, and `/auth/verify-email`.
    - **User Portal (`/user/dashboard`, `/user/ai-assistant`, `/user/documents`, `/user/matters`)**: Corbel glassmorphic shell opening directly onto the Bilingual AI Legal Assistant Chatbot, hydrated with live `authUser`, real Sign Out, profile updates (`PATCH /api/v1/users/me`), and Active Sessions listing/revocation.
    - **Advocate Workspace (`/advocate/dashboard`)**: Hydrated with live `authUser` and verification status, real Sign Out, Private Matter AI preview, Matters, and 3-zone Verification/Profile separation.
    - **Admin Console (`/admin/dashboard`)**: Hydrated with live `authUser` (MFA verified), live Neon `audit_logs` and `feature_flags`, real Sign Out, and Verification Queue preview.
  - **Verified Live Tests (`apps/api/src/scripts/verify-auth.ts`)**: 10/10 automated checks passed against live NestJS API + Neon PostgreSQL (mass-assignment rejection, registration, duplicate email normalization, session verification, RBAC 403, CSRF 403/200, refresh rotation + reuse-detection full revocation, invalid password 401 + logout revocation, cross-portal blocking, and Super Admin mandatory MFA challenge).

## Planned Next (In Order)
- **Phase 2**: Advocate Onboarding, Private Verification Evidence (S3/R2 signed URLs), and Live Admin Verification Queue mutations.
- **Phase 3**: `apps/ai-service` (FastAPI), Public Legal Knowledge Base & Bilingual Hybrid RAG (FAISS + PostgreSQL FTS + RRF + Reranker + Citation Validation).
- **Phase 4**: Private Advocate Matter Workspace & Strictly Isolated Matter RAG.
- **Phase 5**: Matter-Linked Realtime Messaging (Socket.IO) & Feature-Flagged Consultations / LiveKit Audio-Video (natively adapted from Connectly).
- **Phase 6**: Feature-Flagged Payments (Razorpay + Idempotent Webhooks) & Moderation.
- **Phase 7**: Security Hardening, Load/Isolation Tests, and Deployment Readiness.
