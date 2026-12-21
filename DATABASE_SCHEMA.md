# Inquire-X — Database Schema Specification

> **Document:** `DATABASE_SCHEMA.md`  
> **Product:** Inquire-X  
> **Database:** PostgreSQL  
> **Primary market:** India  
> **Languages:** English and Hindi  
> **Architecture:** Next.js + NestJS modular monolith + FastAPI AI service + background workers  
> **Companion documents:** `Project.md`, `ROLE.md`, `ARCHITECTURE.md`  
> **Status:** Proposed logical schema and implementation baseline

---

# 0. Purpose and implementation rules

This document defines the relational data model for Inquire-X. It is intended to guide the initial PostgreSQL schema, Prisma models (or the repository's existing ORM), migrations, API DTOs, authorization policies and tests.

It covers:

- User identities, roles, sessions and permissions.
- User and Advocate profiles.
- Advocate verification and private evidence.
- Matters, matter membership and client/advocate relationships.
- Documents, versions, processing jobs and private RAG metadata.
- Public legal sources, corpus versions and legal passages.
- Public AI conversations and private matter AI sessions.
- Appointments, availability, consultations and payments.
- Conversations, messages and attachments.
- Notifications, reviews, reports, consents and audit logs.
- Feature flags, retention and administrative operations.

## 0.1 Critical rules

1. **PostgreSQL is the source of truth** for all transactional and authorization state.
2. The browser never connects directly to PostgreSQL.
3. Never trust a client-supplied `role`, `isAdmin`, `isVerified`, `ownerId`, `matterId`, `paymentStatus` or similar security-sensitive value without server-side validation.
4. A UUID or opaque ID is an identifier, not authorization.
5. Every matter-scoped read/write must validate current matter membership and permission.
6. Public legal knowledge and confidential matter content must be represented separately.
7. Public RAG conversations and private matter RAG sessions must be separate data domains.
8. Private document chunks, embeddings and AI outputs must carry matter scope and must never be globally retrievable.
9. Admin is not a universal backdoor into confidential matters.
10. Every sensitive state transition must be attributable to an actor and timestamp.
11. Payment status must be based on verified provider events, not a frontend success redirect.
12. Do not hard-delete records that must be retained for legal, financial, audit or referential reasons. Apply a documented retention policy.
13. Use migrations for every schema change. Do not make undocumented production schema edits.
14. Do not implement every table in one unreviewed migration. Deliver the schema in phases and test each phase.

## 0.2 Scope and launch gating

The schema can support advocate profiles, appointments, reviews and payments, but their public/commercial use must remain independently feature-flagged until the operating model has received appropriate Indian legal review. The schema must not be interpreted as approval to advertise, rank, solicit, charge or transact in a way that is not permitted.

Verification is a platform review record, not a guarantee of legal competence or case outcome. The exact credential checklist must be configurable and reviewed against current applicable requirements.

## 0.3 Specification precedence

- `Project.md`: product requirements and launch constraints.
- `ROLE.md`: role capabilities and permissions.
- `ARCHITECTURE.md`: component boundaries and system architecture.
- `DATABASE_SCHEMA.md`: relational entities, constraints and data ownership.

If an inconsistency is found, record it in `docs/DECISIONS.md` before implementing the affected workflow.

---

# 1. Database conventions

## 1.1 Naming

Use consistent `snake_case` names in PostgreSQL:

- Tables: plural `snake_case`, e.g. `matter_members`.
- Columns: `snake_case`, e.g. `created_at`.
- Primary keys: `id`.
- Foreign keys: `<referenced_table_singular>_id`, e.g. `matter_id`.
- Unique constraints: `uq_<table>_<columns>`.
- Indexes: `idx_<table>_<columns>`.
- Check constraints: `ck_<table>_<purpose>`.

If Prisma is used, map model and field names explicitly with `@@map` and `@map` if necessary.

## 1.2 Primary keys

Use UUID primary keys for application records. Generate IDs in the application or database using a consistent UUID strategy.

Do not use sequential public identifiers for sensitive resources. UUIDs still require authorization checks.

## 1.3 Timestamps

Use `timestamptz` for timestamps.

Recommended standard fields:

```sql
id           uuid primary key,
created_at   timestamptz not null default now(),
updated_at   timestamptz not null default now()
```

For records with lifecycle changes, add the relevant fields such as `submitted_at`, `approved_at`, `revoked_at`, `deleted_at` or `completed_at`.

Do not use a timestamp without timezone for globally relevant events.

## 1.4 Soft deletion

Use `deleted_at` only where recovery, user-facing deletion or retention policy requires it. Do not add soft deletion to every table by default.

Authorization queries must exclude deleted/revoked records. A soft-deleted row must not remain accessible because a query forgot to filter it.

For confidential document deletion, also remove or invalidate derived OCR text, chunks, embeddings, caches and temporary files according to the retention policy.

## 1.5 Money

Store monetary amounts as integer minor units (for INR, paise) or `numeric(12,2)` consistently. Prefer integer minor units for provider-facing transaction amounts.

- `amount_minor`: integer/bigint.
- `currency`: ISO 4217 code, default `INR`.
- Never use floating-point values for money.
- Persist the amount/currency snapshot charged at booking time; do not recalculate historical transactions from a changed advocate fee.

## 1.6 Enumerations

Use PostgreSQL enums for stable, small lifecycle states, or constrained text fields where values must be configured dynamically. Avoid enums for frequently changing admin-managed categories.

Never reuse a state name to mean different things in separate workflows.

## 1.7 JSONB

Use JSONB only for genuinely variable metadata or provider payloads with strict size and access controls. Do not use JSONB as a substitute for relational tables for users, roles, memberships, payments, messages or documents.

Do not store large document bodies, embeddings, secrets or full confidential prompts in ordinary JSONB records.

## 1.8 Encryption and secrets

- Passwords: store only a strong password hash, never plaintext.
- Provider secrets: use a secrets manager/environment injection, not database plaintext.
- Sensitive identity/verification fields: minimize and encrypt at application or storage layer as appropriate.
- Do not log sensitive values.
- Encrypt backups and object storage.
- Restrict database roles by service responsibility.

---

# 2. High-level entity relationship diagram

The diagram below is a logical overview. It is not a replacement for the detailed tables and constraints in later sections.

```mermaid
erDiagram
    USERS ||--o{ USER_ROLE_ASSIGNMENTS : has
    ROLES ||--o{ USER_ROLE_ASSIGNMENTS : assigned
    USERS ||--o| USER_PROFILES : owns
    USERS ||--o| ADVOCATE_PROFILES : may_have
    ADVOCATE_PROFILES ||--o{ ADVOCATE_VERIFICATION_APPLICATIONS : submits
    ADVOCATE_VERIFICATION_APPLICATIONS ||--o{ VERIFICATION_EVIDENCE : includes
    USERS ||--o{ MATTERS : creates
    MATTERS ||--o{ MATTER_MEMBERS : contains
    USERS ||--o{ MATTER_MEMBERS : participates
    MATTERS ||--o{ DOCUMENTS : contains
    DOCUMENTS ||--o{ DOCUMENT_VERSIONS : has
    DOCUMENT_VERSIONS ||--o{ DOCUMENT_PROCESSING_JOBS : processes
    MATTERS ||--o{ PRIVATE_RAG_SESSIONS : scopes
    PRIVATE_RAG_SESSIONS ||--o{ PRIVATE_RAG_MESSAGES : contains
    USERS ||--o{ PUBLIC_AI_CONVERSATIONS : owns
    PUBLIC_AI_CONVERSATIONS ||--o{ PUBLIC_AI_MESSAGES : contains
    LEGAL_SOURCES ||--o{ LEGAL_SOURCE_VERSIONS : versions
    LEGAL_SOURCE_VERSIONS ||--o{ LEGAL_PASSAGES : contains
    ADVOCATE_PROFILES ||--o{ ADVOCATE_AVAILABILITY_SLOTS : offers
    USERS ||--o{ CONSULTATIONS : books
    ADVOCATE_PROFILES ||--o{ CONSULTATIONS : receives
    CONSULTATIONS ||--o{ PAYMENTS : has
    MATTERS ||--o{ CONVERSATIONS : may_have
    CONVERSATIONS ||--o{ CONVERSATION_MEMBERS : contains
    CONVERSATIONS ||--o{ MESSAGES : contains
    USERS ||--o{ NOTIFICATIONS : receives
    CONSULTATIONS ||--o| REVIEWS : may_generate
    USERS ||--o{ AUDIT_LOGS : performs
```

---

# 3. Identity, accounts and authorization

## 3.1 `users`

**Purpose:** One authenticated identity per person or platform operator.

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `email` | citext / varchar | Nullable only if phone-only login is supported; unique when present |
| `phone_e164` | varchar(20) | Nullable; unique when present |
| `password_hash` | text | Nullable for OAuth-only accounts |
| `display_name` | varchar(160) | Required |
| `avatar_object_key` | text | Private/public profile policy applies |
| `preferred_language` | varchar(10) | `en` or `hi` initially |
| `account_status` | enum | `PENDING_VERIFICATION`, `ACTIVE`, `SUSPENDED`, `DEACTIVATED`, `DELETION_PENDING` |
| `email_verified_at` | timestamptz | Nullable |
| `phone_verified_at` | timestamptz | Nullable |
| `last_login_at` | timestamptz | Nullable |
| `created_at` | timestamptz | Required |
| `updated_at` | timestamptz | Required |
| `deleted_at` | timestamptz | Nullable |

**Constraints and indexes**

- Unique normalized email where not null.
- Unique normalized E.164 phone where not null.
- Index `(account_status, created_at)`.
- Never permit public registration to assign the Admin role.
- Do not let profile update DTOs modify `account_status`, `password_hash`, or role assignments.

## 3.2 `roles`

Seeded system roles:

- `USER`
- `ADVOCATE`
- `ADMIN`

Do not allow users to create roles from the client.

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `code` | varchar(40) | Unique |
| `name` | varchar(80) | Required |
| `description` | text | Nullable |
| `is_system` | boolean | Default true |
| `created_at` | timestamptz | Required |

## 3.3 `user_role_assignments`

Allows one identity to have one or more approved roles if the product supports multi-role accounts.

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `user_id` | UUID | FK → users |
| `role_id` | UUID | FK → roles |
| `assigned_by_user_id` | UUID | FK → users, nullable for controlled system bootstrap |
| `assigned_at` | timestamptz | Required |
| `revoked_at` | timestamptz | Nullable |

Unique active assignment per `(user_id, role_id)`. Role changes must be audited. Admin role assignment must be performed only through a controlled operator/bootstrap process.

## 3.4 `permissions`

Granular Admin permissions and any other capability permissions.

Examples:

- `advocate.verification.view`
- `advocate.verification.review`
- `advocate.verification.approve`
- `advocate.verification.reject`
- `users.view`
- `users.suspend`
- `legal_sources.view`
- `legal_sources.manage`
- `moderation.review`
- `audit.view`
- `platform.settings.manage`
- `payments.view`
- `payments.refund`
- `support.case.manage`
- `matter.exceptional_access.request`
- `matter.exceptional_access.approve`

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `code` | varchar(100) | Unique |
| `description` | text | Required |
| `created_at` | timestamptz | Required |

## 3.5 `role_permissions`

| Column | Type | Rules |
|---|---|---|
| `role_id` | UUID | FK → roles |
| `permission_id` | UUID | FK → permissions |
| `created_at` | timestamptz | Required |

Composite primary key `(role_id, permission_id)`.

For especially sensitive permissions, consider direct grants with expiry and approval workflow rather than assigning them broadly to every Admin.

## 3.6 `user_profiles`

User-specific profile data separate from authentication identity.

| Column | Type | Rules |
|---|---|---|
| `user_id` | UUID | PK and FK → users |
| `first_name` | varchar(100) | Nullable |
| `last_name` | varchar(100) | Nullable |
| `date_of_birth` | date | Nullable; collect only if needed |
| `address_line_1` | varchar(255) | Nullable |
| `address_line_2` | varchar(255) | Nullable |
| `city` | varchar(100) | Nullable |
| `state_code` | varchar(10) | Nullable |
| `postal_code` | varchar(12) | Nullable |
| `country_code` | char(2) | Default `IN` |
| `created_at` | timestamptz | Required |
| `updated_at` | timestamptz | Required |

Do not collect date of birth or full address without a product/legal purpose. Restrict profile fields to the minimum needed for the workflow.

## 3.7 `auth_identities`

Supports Google OAuth and future OIDC providers without storing provider secrets in the user row.

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `user_id` | UUID | FK → users |
| `provider` | varchar(40) | e.g. `GOOGLE` |
| `provider_subject` | varchar(255) | Stable OIDC subject |
| `provider_email` | citext | Nullable |
| `provider_email_verified` | boolean | Nullable |
| `created_at` | timestamptz | Required |
| `last_used_at` | timestamptz | Nullable |

Unique `(provider, provider_subject)`. Do not link accounts solely because an unverified provider email matches.

## 3.8 `user_sessions`

Use this table only if the chosen authentication strategy stores server-managed sessions in PostgreSQL. If the selected auth provider owns sessions, document that and do not duplicate session state unnecessarily.

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `user_id` | UUID | FK → users |
| `session_token_hash` | text | Unique; never store raw session token |
| `ip_hash` | text | Optional privacy-preserving hash |
| `user_agent_summary` | text | Optional, bounded |
| `expires_at` | timestamptz | Required |
| `revoked_at` | timestamptz | Nullable |
| `created_at` | timestamptz | Required |
| `last_seen_at` | timestamptz | Nullable |

Index `(user_id, expires_at)` and `(expires_at)`. Expired/revoked sessions must not authenticate.

---

# 4. Advocate profiles and verification

## 4.1 `advocate_profiles`

One advocate profile per user identity.

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `user_id` | UUID | Unique FK → users |
| `public_display_name` | varchar(160) | Required |
| `professional_bio` | text | Nullable |
| `years_of_experience` | smallint | Nullable; non-negative |
| `primary_language` | varchar(10) | Nullable |
| `languages` | text[] | Default empty |
| `practice_area_summary` | text | Nullable |
| `office_city` | varchar(100) | Nullable |
| `office_state_code` | varchar(10) | Nullable |
| `public_contact_policy` | varchar(30) | Controlled enum/string |
| `profile_status` | enum | `DRAFT`, `PENDING_REVIEW`, `ACTIVE`, `HIDDEN`, `SUSPENDED` |
| `verification_status` | enum | See below |
| `verified_at` | timestamptz | Nullable |
| `verification_expires_at` | timestamptz | Nullable |
| `created_at` | timestamptz | Required |
| `updated_at` | timestamptz | Required |

Verification status values:

- `NOT_SUBMITTED`
- `SUBMITTED`
- `UNDER_REVIEW`
- `ADDITIONAL_INFORMATION_REQUIRED`
- `AUTHORITY_CHECK_PENDING`
- `VERIFIED_FOR_PLATFORM_PROFILE`
- `REJECTED`
- `SUSPENDED`
- `REVERIFICATION_REQUIRED`

Do not use a generic boolean `is_verified`. The explicit status and verification history are required.

Public profile data must not contain private identity numbers, document object keys or admin review notes.

## 4.2 `advocate_enrollment_details`

Keep sensitive professional enrollment details separate from public profile data.

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `advocate_profile_id` | UUID | FK → advocate_profiles |
| `state_bar_council_name` | varchar(180) | Required when applicable |
| `enrollment_number_encrypted` | bytea/text | Encrypted at application layer |
| `enrollment_year` | smallint | Nullable |
| `certificate_of_practice_status` | varchar(40) | Nullable/configurable |
| `aibe_status` | varchar(40) | Nullable/configurable |
| `enrolling_authority_reference` | text | Nullable |
| `created_at` | timestamptz | Required |
| `updated_at` | timestamptz | Required |

Do not assume all listed fields are universally mandatory. Make the evidence checklist configurable and reviewed against current requirements.

## 4.3 `advocate_verification_applications`

Each resubmission is a distinct application/revision. Do not overwrite the entire review history.

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `advocate_profile_id` | UUID | FK → advocate_profiles |
| `application_number` | integer | Sequential per profile |
| `status` | enum | `DRAFT`, `SUBMITTED`, `UNDER_REVIEW`, `ADDITIONAL_INFORMATION_REQUIRED`, `AUTHORITY_CHECK_PENDING`, `APPROVED`, `REJECTED`, `WITHDRAWN` |
| `submitted_at` | timestamptz | Nullable |
| `review_started_at` | timestamptz | Nullable |
| `decided_at` | timestamptz | Nullable |
| `decision_reason_code` | varchar(80) | Nullable |
| `decision_summary` | text | Restricted admin/applicant visibility policy |
| `reviewed_by_user_id` | UUID | FK → users, nullable |
| `created_at` | timestamptz | Required |
| `updated_at` | timestamptz | Required |

Unique `(advocate_profile_id, application_number)`. Enforce valid state transitions in the service layer and audit all decisions.

## 4.4 `verification_evidence`

References privately stored evidence files; never store the file bytes in PostgreSQL.

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `application_id` | UUID | FK → advocate_verification_applications |
| `document_type` | varchar(80) | Configurable evidence type |
| `document_id` | UUID | FK → documents, if shared document pipeline is used |
| `storage_object_key` | text | Private reference; optional if document_id is authoritative |
| `original_filename` | varchar(255) | Sanitized |
| `mime_type_detected` | varchar(120) | Server detected |
| `checksum_sha256` | char(64) | Required |
| `uploaded_by_user_id` | UUID | FK → users |
| `review_status` | enum | `PENDING`, `ACCEPTED`, `REJECTED`, `REPLACEMENT_REQUIRED` |
| `reviewed_by_user_id` | UUID | FK → users, nullable |
| `reviewed_at` | timestamptz | Nullable |
| `created_at` | timestamptz | Required |

If the generic `documents` table is used, enforce a distinct `document_purpose = ADVOCATE_VERIFICATION` and access policy. Verification evidence must not become a client matter document.

## 4.5 `advocate_verification_events`

Append-only timeline of submissions, review actions and decisions.

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `application_id` | UUID | FK → advocate_verification_applications |
| `actor_user_id` | UUID | FK → users |
| `event_type` | varchar(80) | Required |
| `from_status` | varchar(60) | Nullable |
| `to_status` | varchar(60) | Nullable |
| `reason_code` | varchar(80) | Nullable |
| `reason_text` | text | Restricted |
| `metadata` | jsonb | Non-sensitive metadata only |
| `created_at` | timestamptz | Required |

Do not permit ordinary update/delete of historical events.

---

# 5. Matters, clients and access grants

## 5.1 `matters`

A Matter is the primary confidentiality and authorization boundary for client work.

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `reference_code` | varchar(40) | Unique, non-guessable or opaque reference |
| `created_by_user_id` | UUID | FK → users |
| `title` | varchar(200) | Required |
| `description` | text | Nullable; confidential |
| `matter_type` | varchar(80) | Configurable category |
| `jurisdiction_country` | char(2) | Default `IN` |
| `jurisdiction_state_code` | varchar(10) | Nullable |
| `court_or_authority` | varchar(180) | Nullable |
| `external_case_number_encrypted` | text | Nullable, encrypted if sensitive |
| `status` | enum | `DRAFT`, `OPEN`, `ON_HOLD`, `CLOSED`, `ARCHIVED`, `DELETION_PENDING` |
| `opened_at` | timestamptz | Required |
| `closed_at` | timestamptz | Nullable |
| `created_at` | timestamptz | Required |
| `updated_at` | timestamptz | Required |
| `deleted_at` | timestamptz | Nullable |

A matter must not be accessible solely because the requester knows its ID. Matter membership is mandatory.

## 5.2 `matter_members`

Defines explicit access to a matter.

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `matter_id` | UUID | FK → matters |
| `user_id` | UUID | FK → users |
| `member_type` | enum | `CLIENT`, `LEAD_ADVOCATE`, `COLLABORATING_ADVOCATE`, `AUTHORIZED_ASSISTANT` |
| `status` | enum | `INVITED`, `ACTIVE`, `SUSPENDED`, `REVOKED` |
| `granted_by_user_id` | UUID | FK → users |
| `granted_at` | timestamptz | Required |
| `accepted_at` | timestamptz | Nullable |
| `revoked_at` | timestamptz | Nullable |
| `revocation_reason` | text | Nullable |
| `created_at` | timestamptz | Required |
| `updated_at` | timestamptz | Required |

Constraints:

- Unique active membership per `(matter_id, user_id)` using a partial unique index.
- A lead advocate membership must reference an eligible Advocate account/profile.
- A client must explicitly accept an invitation where the workflow requires consent.
- Revocation blocks future reads/writes immediately.
- Never infer matter membership from consultation history alone.

## 5.3 `matter_member_permissions`

Use only if a fixed member type is not sufficient. Avoid storing arbitrary client-provided permission arrays.

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `matter_member_id` | UUID | FK → matter_members |
| `permission_code` | varchar(100) | Server-defined permission |
| `granted_by_user_id` | UUID | FK → users |
| `granted_at` | timestamptz | Required |
| `expires_at` | timestamptz | Nullable |
| `revoked_at` | timestamptz | Nullable |

Examples: `matter.view`, `matter.update`, `document.read`, `document.upload`, `document.delete_own`, `private_rag.query`, `conversation.read`, `conversation.send`.

## 5.4 `matter_events`

Timeline of matter lifecycle and permitted activity metadata.

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `matter_id` | UUID | FK → matters |
| `actor_user_id` | UUID | FK → users, nullable for system events |
| `event_type` | varchar(80) | Required |
| `title` | varchar(180) | Required |
| `description` | text | Confidential, optional |
| `occurred_at` | timestamptz | Required |
| `visibility` | enum | `CLIENT_AND_ADVOCATE`, `ADVOCATE_ONLY`, `SYSTEM_ONLY` |
| `created_at` | timestamptz | Required |

Visibility is enforced server-side. Do not return advocate-only or system-only events to a client.

---

# 6. Documents and processing pipeline

## 6.1 `documents`

Metadata record for uploaded files. The file itself lives in private object storage.

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `matter_id` | UUID | FK → matters, nullable only for non-matter documents |
| `uploaded_by_user_id` | UUID | FK → users |
| `document_purpose` | enum | `MATTER_DOCUMENT`, `ADVOCATE_VERIFICATION`, `PUBLIC_LEGAL_SOURCE`, `PROFILE_IMAGE`, `OTHER` |
| `visibility` | enum | `MATTER_MEMBERS`, `UPLOADER_ONLY`, `ADMIN_RESTRICTED`, `PUBLIC_CORPUS_INTERNAL` |
| `display_name` | varchar(255) | Sanitized |
| `original_filename` | varchar(255) | Sanitized |
| `detected_mime_type` | varchar(120) | Server-detected |
| `file_extension` | varchar(20) | Derived, not trusted |
| `size_bytes` | bigint | Positive and within configured limit |
| `checksum_sha256` | char(64) | Required |
| `storage_provider` | varchar(40) | Internal provider key |
| `storage_object_key` | text | Private key |
| `status` | enum | See processing states |
| `current_version_id` | UUID | Nullable FK → document_versions; add after table creation |
| `created_at` | timestamptz | Required |
| `updated_at` | timestamptz | Required |
| `deleted_at` | timestamptz | Nullable |

`document_purpose` and `visibility` must be checked together. For example, a verification document must not be accessible through ordinary matter document APIs.

## 6.2 `document_versions`

Preserves version history when a document is replaced or re-uploaded.

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `document_id` | UUID | FK → documents |
| `version_number` | integer | Positive |
| `storage_object_key` | text | Private object key |
| `checksum_sha256` | char(64) | Required |
| `size_bytes` | bigint | Required |
| `detected_mime_type` | varchar(120) | Required |
| `uploaded_by_user_id` | UUID | FK → users |
| `status` | enum | `QUARANTINED`, `VALIDATING`, `PROCESSING`, `READY`, `REJECTED`, `FAILED`, `DELETION_PENDING`, `DELETED` |
| `created_at` | timestamptz | Required |
| `ready_at` | timestamptz | Nullable |

Unique `(document_id, version_number)`.

## 6.3 `document_processing_jobs`

Tracks extraction, OCR, chunking, embedding and indexing jobs.

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `document_version_id` | UUID | FK → document_versions |
| `job_type` | enum | `VALIDATE`, `MALWARE_SCAN`, `EXTRACT`, `OCR`, `CHUNK`, `EMBED`, `INDEX`, `DELETE_DERIVED_DATA` |
| `status` | enum | `QUEUED`, `RUNNING`, `RETRYING`, `SUCCEEDED`, `FAILED`, `DEAD_LETTER`, `CANCELLED` |
| `attempt_count` | integer | Default 0 |
| `max_attempts` | integer | Configured |
| `idempotency_key` | varchar(180) | Unique |
| `queue_message_id` | varchar(180) | Nullable |
| `error_code` | varchar(100) | Nullable |
| `error_summary` | text | Sanitized; no document text |
| `started_at` | timestamptz | Nullable |
| `completed_at` | timestamptz | Nullable |
| `created_at` | timestamptz | Required |
| `updated_at` | timestamptz | Required |

## 6.4 `document_extractions`

Stores extracted text references and extraction metadata. For confidential content, prefer encrypted object storage for large extracted text rather than a plaintext database column.

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `document_version_id` | UUID | FK → document_versions |
| `extraction_version` | integer | Positive |
| `extraction_method` | varchar(60) | e.g. `PDF_TEXT`, `DOCX`, `OCR` |
| `language_detected` | varchar(10) | Nullable |
| `page_count` | integer | Nullable |
| `text_object_key` | text | Private extracted-text object |
| `metadata` | jsonb | Bounded, non-secret extraction metadata |
| `quality_score` | numeric(5,4) | Nullable, 0–1 |
| `status` | enum | `SUCCEEDED`, `PARTIAL`, `FAILED` |
| `created_at` | timestamptz | Required |

Unique `(document_version_id, extraction_version)`.

## 6.5 `document_pages`

Page mapping for citation and source navigation.

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `document_version_id` | UUID | FK → document_versions |
| `page_number` | integer | Positive |
| `text_object_key` | text | Optional private page-text object |
| `ocr_confidence` | numeric(5,4) | Nullable, 0–1 |
| `language_detected` | varchar(10) | Nullable |
| `created_at` | timestamptz | Required |

Unique `(document_version_id, page_number)`.

## 6.6 `document_chunks`

Metadata for retrieval chunks. The vector itself may live in FAISS; this table stores authoritative mapping and scope.

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `document_version_id` | UUID | FK → document_versions |
| `matter_id` | UUID | Nullable FK → matters; required for matter documents |
| `chunk_number` | integer | Non-negative |
| `page_start` | integer | Nullable |
| `page_end` | integer | Nullable |
| `section_path` | text | Nullable |
| `language` | varchar(10) | Nullable |
| `content_object_key` | text | Private text object; do not expose directly |
| `content_hash` | char(64) | Required |
| `embedding_model` | varchar(120) | Required |
| `embedding_dimensions` | integer | Required |
| `vector_namespace` | text | Server-generated trusted namespace |
| `vector_id` | varchar(180) | Stable vector identifier |
| `index_version` | varchar(80) | Required |
| `status` | enum | `PENDING`, `INDEXED`, `INVALIDATED`, `DELETED` |
| `created_at` | timestamptz | Required |
| `updated_at` | timestamptz | Required |

Constraints:

- Unique `(document_version_id, chunk_number, index_version)`.
- Unique `(vector_namespace, vector_id)`.
- Matter documents must have `matter_id` equal to the parent document's matter.
- Private namespaces must be assigned by backend code, never accepted from a browser.
- Every private retrieval must validate current matter membership before searching.

## 6.7 `document_access_events`

Append-only record for sensitive document access actions.

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `document_id` | UUID | FK → documents |
| `document_version_id` | UUID | Nullable FK → document_versions |
| `actor_user_id` | UUID | FK → users |
| `matter_id` | UUID | Nullable FK → matters |
| `action` | varchar(60) | `VIEW`, `DOWNLOAD`, `SHARE`, `DELETE`, `RESTORE`, `AI_RETRIEVE` |
| `purpose` | varchar(180) | Required for exceptional access |
| `request_id` | varchar(100) | Nullable |
| `ip_hash` | text | Optional |
| `created_at` | timestamptz | Required |

Do not log document contents or signed URLs.

---

# 7. Public legal knowledge base

Public legal materials are not client matter documents. Keep their provenance, versions and publication lifecycle separate.

## 7.1 `legal_sources`

One logical legal source, such as an Act, Rule, judgment or official publication.

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `title` | varchar(500) | Required |
| `source_type` | enum | `ACT`, `RULE`, `REGULATION`, `JUDGMENT`, `ORDER`, `OFFICIAL_GUIDANCE`, `OTHER` |
| `jurisdiction_country` | char(2) | Required |
| `jurisdiction_state_code` | varchar(10) | Nullable |
| `issuing_authority` | varchar(200) | Nullable |
| `citation` | varchar(500) | Nullable |
| `canonical_url` | text | Nullable |
| `language` | varchar(10) | Required |
| `authority_level` | varchar(40) | Controlled ranking/metadata |
| `status` | enum | `DRAFT`, `STAGED`, `PUBLISHED`, `SUPERSEDED`, `WITHDRAWN` |
| `created_by_user_id` | UUID | FK → users |
| `created_at` | timestamptz | Required |
| `updated_at` | timestamptz | Required |

## 7.2 `legal_source_versions`

Immutable versions of the source text and metadata.

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `legal_source_id` | UUID | FK → legal_sources |
| `version_label` | varchar(120) | Required |
| `effective_from` | date | Nullable |
| `effective_to` | date | Nullable |
| `published_on` | date | Nullable |
| `retrieved_at` | timestamptz | Required |
| `source_url` | text | Required where available |
| `checksum_sha256` | char(64) | Required |
| `document_version_id` | UUID | Nullable FK → document_versions |
| `supersedes_version_id` | UUID | Nullable self-FK |
| `is_current` | boolean | Default false |
| `ingestion_status` | enum | `STAGED`, `PROCESSING`, `VALIDATING`, `PUBLISHED`, `FAILED`, `RETIRED` |
| `created_at` | timestamptz | Required |

Enforce only one current version per logical source using a partial unique index.

## 7.3 `legal_passages`

Passage/section metadata for precise citations.

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `legal_source_version_id` | UUID | FK → legal_source_versions |
| `parent_passage_id` | UUID | Nullable self-FK |
| `passage_type` | varchar(40) | `SECTION`, `SUBSECTION`, `ARTICLE`, `PARAGRAPH`, `PAGE`, `CHUNK` |
| `citation_label` | varchar(180) | e.g. section/article/paragraph label |
| `heading` | text | Nullable |
| `page_start` | integer | Nullable |
| `page_end` | integer | Nullable |
| `sequence_number` | integer | Required |
| `language` | varchar(10) | Required |
| `content_object_key` | text | Private corpus object reference |
| `content_hash` | char(64) | Required |
| `created_at` | timestamptz | Required |

Unique `(legal_source_version_id, sequence_number)`.

## 7.4 `legal_index_versions`

Tracks published public retrieval index builds.

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `index_name` | varchar(120) | Required |
| `version` | varchar(80) | Unique |
| `embedding_model` | varchar(120) | Required |
| `embedding_dimensions` | integer | Required |
| `index_object_key` | text | Private storage reference |
| `passage_count` | integer | Default 0 |
| `status` | enum | `BUILDING`, `VALIDATING`, `ACTIVE`, `RETIRED`, `FAILED` |
| `activated_at` | timestamptz | Nullable |
| `created_at` | timestamptz | Required |

Only one active index per configured corpus/language scope unless a documented design supports multiple active partitions.

## 7.5 `legal_passage_index_entries`

Maps passages to vector/lexical index identifiers.

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `legal_index_version_id` | UUID | FK → legal_index_versions |
| `legal_passage_id` | UUID | FK → legal_passages |
| `vector_id` | varchar(180) | Required |
| `lexical_document_id` | varchar(180) | Nullable |
| `created_at` | timestamptz | Required |

Unique `(legal_index_version_id, legal_passage_id)` and `(legal_index_version_id, vector_id)`.

## 7.6 `legal_ingestion_jobs`

Tracks source fetch, extraction, OCR, chunking, embedding, validation and publication.

Fields should include: `id`, `legal_source_version_id`, `job_type`, `status`, `attempt_count`, `idempotency_key`, `error_code`, `error_summary`, `started_at`, `completed_at`, `created_at`, `updated_at`.

Use the same retry/idempotency principles as document processing jobs.

---

# 8. AI conversations and RAG records

## 8.1 Separation principle

Use separate tables for public legal-assistant conversations and private matter RAG sessions. Do not create a generic AI conversation table that allows public and private content to be mixed by an optional `matter_id`.

## 8.2 `public_ai_conversations`

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `user_id` | UUID | FK → users |
| `title` | varchar(180) | Nullable |
| `language` | varchar(10) | `en` or `hi` |
| `status` | enum | `ACTIVE`, `ARCHIVED`, `DELETED` |
| `created_at` | timestamptz | Required |
| `updated_at` | timestamptz | Required |

A User may read only their own public AI conversations. Admins have no routine content access.

## 8.3 `public_ai_messages`

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `conversation_id` | UUID | FK → public_ai_conversations |
| `sequence_number` | bigint | Monotonic within conversation |
| `role` | enum | `USER`, `ASSISTANT`, `SYSTEM_NOTICE` |
| `content_object_key` | text | Optional encrypted content reference |
| `content_text` | text | Optional; apply retention/encryption policy |
| `language` | varchar(10) | Nullable |
| `model_provider` | varchar(80) | Nullable |
| `model_name` | varchar(120) | Nullable |
| `prompt_version` | varchar(80) | Nullable |
| `status` | enum | `PENDING`, `COMPLETED`, `FAILED`, `ABSTAINED` |
| `request_id` | varchar(100) | Nullable |
| `created_at` | timestamptz | Required |

Unique `(conversation_id, sequence_number)`. Do not store hidden chain-of-thought. Store only user-visible answer, operational metadata and permitted evidence.

## 8.4 `public_ai_citations`

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `message_id` | UUID | FK → public_ai_messages |
| `legal_passage_id` | UUID | FK → legal_passages |
| `citation_order` | smallint | Positive |
| `display_label` | varchar(250) | Snapshot for UI if required |
| `relevance_score` | numeric(8,6) | Nullable |
| `created_at` | timestamptz | Required |

Unique `(message_id, citation_order)`. Citations must point to real published or otherwise permitted legal passage records. Validate before returning the answer.

## 8.5 `private_rag_sessions`

A session belongs to exactly one matter and one authorized Advocate principal.

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `matter_id` | UUID | FK → matters |
| `advocate_user_id` | UUID | FK → users |
| `created_by_user_id` | UUID | FK → users |
| `title` | varchar(180) | Nullable |
| `status` | enum | `ACTIVE`, `ARCHIVED`, `REVOKED`, `DELETED` |
| `created_at` | timestamptz | Required |
| `updated_at` | timestamptz | Required |

Before every read or query, verify current active matter membership and `private_rag.query` permission. A session record does not grant access after membership is revoked.

## 8.6 `private_rag_messages`

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `session_id` | UUID | FK → private_rag_sessions |
| `sequence_number` | bigint | Monotonic within session |
| `role` | enum | `ADVOCATE`, `ASSISTANT`, `SYSTEM_NOTICE` |
| `content_object_key` | text | Encrypted private object reference preferred |
| `content_text` | text | Optional; encrypted/retention-controlled |
| `status` | enum | `PENDING`, `COMPLETED`, `FAILED`, `ABSTAINED` |
| `model_provider` | varchar(80) | Nullable |
| `model_name` | varchar(120) | Nullable |
| `prompt_version` | varchar(80) | Nullable |
| `retrieval_trace_id` | varchar(100) | Nullable |
| `created_at` | timestamptz | Required |

Unique `(session_id, sequence_number)`. Do not store private prompts/responses in ordinary application logs.

## 8.7 `private_rag_citations`

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `message_id` | UUID | FK → private_rag_messages |
| `document_chunk_id` | UUID | FK → document_chunks |
| `citation_order` | smallint | Positive |
| `page_start` | integer | Nullable |
| `page_end` | integer | Nullable |
| `excerpt_object_key` | text | Optional encrypted excerpt |
| `created_at` | timestamptz | Required |

The cited chunk's matter must equal the session's matter. Enforce this in service logic and add database-level composite constraints or triggers where feasible. Never expose citations from a different matter.

## 8.8 `ai_request_events`

Operational record for AI requests without storing sensitive prompt content.

Fields: `id`, `request_id` unique, `actor_user_id`, `request_type` (`PUBLIC_RAG`, `PRIVATE_MATTER_RAG`, `DOCUMENT_SUMMARY`), nullable `matter_id`, `status`, `language`, `model_provider`, `model_name`, `retrieval_count`, `citation_count`, `latency_ms`, `input_token_count`, `output_token_count`, `error_code`, `created_at`.

Do not store raw prompt text, confidential document contents or provider secrets in this table. Apply access controls to AI telemetry.

---

# 9. Appointments, availability and consultations

These tables may be implemented behind feature flags. Do not enable public advocate marketplace or commercial booking until the operating model has received the required review.

## 9.1 `advocate_services`

Defines a service an Advocate may offer, if permitted.

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `advocate_profile_id` | UUID | FK → advocate_profiles |
| `name` | varchar(160) | Required |
| `description` | text | Nullable |
| `duration_minutes` | smallint | Positive |
| `fee_amount_minor` | bigint | Nullable; non-negative |
| `currency` | char(3) | Default `INR` |
| `consultation_mode` | enum | `ONLINE`, `IN_PERSON`, `PHONE` |
| `is_active` | boolean | Default false |
| `created_at` | timestamptz | Required |
| `updated_at` | timestamptz | Required |

Snapshot fee and terms onto a consultation when booked. Do not rely on current service price to interpret a historical booking.

## 9.2 `advocate_availability_rules`

Recurring availability definitions.

Fields: `id`, `advocate_profile_id`, `weekday`, `start_local_time`, `end_local_time`, `timezone`, `valid_from`, `valid_until`, `is_active`, `created_at`, `updated_at`.

Validate end time after start time and require a valid IANA timezone.

## 9.3 `advocate_availability_exceptions`

One-off blocks or overrides.

Fields: `id`, `advocate_profile_id`, `starts_at`, `ends_at`, `exception_type` (`BLOCK`, `AVAILABLE_OVERRIDE`), `reason`, `created_at`.

Ensure start is before end. Do not allow a block to be bypassed by a stale frontend calendar.

## 9.4 `consultations`

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `reference_code` | varchar(40) | Unique |
| `user_id` | UUID | FK → users |
| `advocate_profile_id` | UUID | FK → advocate_profiles |
| `service_id` | UUID | Nullable FK → advocate_services |
| `matter_id` | UUID | Nullable FK → matters |
| `status` | enum | `REQUESTED`, `PENDING_CONFIRMATION`, `CONFIRMED`, `RESCHEDULE_REQUESTED`, `CANCELLED`, `COMPLETED`, `NO_SHOW`, `EXPIRED` |
| `starts_at` | timestamptz | Required |
| `ends_at` | timestamptz | Required |
| `display_timezone` | varchar(80) | Required |
| `fee_amount_minor_snapshot` | bigint | Nullable |
| `currency_snapshot` | char(3) | Default `INR` |
| `service_name_snapshot` | varchar(160) | Required |
| `consultation_mode_snapshot` | varchar(30) | Required |
| `cancellation_reason` | text | Nullable |
| `created_at` | timestamptz | Required |
| `updated_at` | timestamptz | Required |
| `completed_at` | timestamptz | Nullable |

Prevent overlapping confirmed consultations for the same Advocate using a database exclusion constraint on a `tstzrange` where practical, or a transaction-safe slot-locking design. A simple frontend availability check is not sufficient.

## 9.5 `consultation_events`

Append-only lifecycle events:

`id`, `consultation_id`, `actor_user_id`, `event_type`, `from_status`, `to_status`, `reason`, `metadata`, `created_at`.

## 9.6 `consultation_participants`

Optional if consultations can include additional authorized participants.

Fields: `id`, `consultation_id`, `user_id`, `participant_role`, `status`, `invited_by_user_id`, `joined_at`, `revoked_at`, `created_at`.

Do not allow an arbitrary user to join a consultation by guessing its ID.

## 9.7 `consultation_video_sessions`

Store provider metadata only; never store provider secrets.

Fields: `id`, `consultation_id` unique, `provider`, `provider_room_id`, `status`, `scheduled_start_at`, `expires_at`, `created_at`, `ended_at`.

Room access tokens are generated just-in-time by the backend after checking consultation status and participant identity. Do not persist long-lived room tokens.

---

# 10. Payments and refunds

Payment tables remain inactive until payment integration and the operating model are approved.

## 10.1 `payment_orders`

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `consultation_id` | UUID | FK → consultations |
| `payer_user_id` | UUID | FK → users |
| `provider` | varchar(60) | Required |
| `provider_order_id` | varchar(180) | Nullable |
| `amount_minor` | bigint | Positive |
| `currency` | char(3) | Required |
| `status` | enum | `CREATED`, `PENDING`, `AUTHORIZED`, `CAPTURED`, `FAILED`, `CANCELLED`, `PARTIALLY_REFUNDED`, `REFUNDED` |
| `idempotency_key` | varchar(180) | Required |
| `created_at` | timestamptz | Required |
| `updated_at` | timestamptz | Required |

Unique `(provider, provider_order_id)` when provider ID is present. Unique idempotency key scoped to payer/operation.

## 10.2 `payment_transactions`

Provider payment attempts and captured transaction references.

Fields: `id`, `payment_order_id`, `provider_payment_id`, `transaction_type`, `amount_minor`, `currency`, `status`, `provider_event_id`, `processed_at`, `created_at`.

Do not store card numbers, CVV, raw banking credentials or unnecessary payment instrument data.

## 10.3 `payment_webhook_events`

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `provider` | varchar(60) | Required |
| `provider_event_id` | varchar(180) | Required |
| `event_type` | varchar(120) | Required |
| `signature_verified` | boolean | Required |
| `processing_status` | enum | `RECEIVED`, `PROCESSING`, `PROCESSED`, `IGNORED`, `FAILED` |
| `payload_redacted` | jsonb | Redacted and bounded |
| `received_at` | timestamptz | Required |
| `processed_at` | timestamptz | Nullable |

Unique `(provider, provider_event_id)`. Verify signatures before processing. Process idempotently.

## 10.4 `refunds`

Fields: `id`, `payment_order_id`, `payment_transaction_id`, `requested_by_user_id`, `approved_by_user_id`, `amount_minor`, `currency`, `reason_code`, `reason_text`, `provider_refund_id`, `status`, `created_at`, `updated_at`, `completed_at`.

Refund approval must require a granular permission. Keep refund history immutable except controlled state transitions.

---

# 11. Conversations, messages and attachments

## 11.1 `conversations`

A conversation may be linked to a matter and/or consultation. It must not be a general route to all client/advocate communications.

Fields:

- `id` UUID PK
- `matter_id` UUID nullable FK → matters
- `consultation_id` UUID nullable FK → consultations
- `conversation_type` enum: `MATTER`, `CONSULTATION`, `SUPPORT`
- `status` enum: `ACTIVE`, `ARCHIVED`, `CLOSED`
- `created_by_user_id` FK → users
- `created_at`, `updated_at`

Define a check constraint so required parent relationships are present for each conversation type.

## 11.2 `conversation_members`

Fields:

- `id` UUID PK
- `conversation_id` FK → conversations
- `user_id` FK → users
- `member_role` varchar(40)
- `status` enum: `ACTIVE`, `LEFT`, `REVOKED`
- `joined_at`, `left_at`, `revoked_at`

Unique active membership per `(conversation_id, user_id)`.

## 11.3 `messages`

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `conversation_id` | UUID | FK → conversations |
| `sender_user_id` | UUID | FK → users |
| `client_message_id` | varchar(120) | Client idempotency identifier |
| `sequence_number` | bigint | Monotonic per conversation |
| `message_type` | enum | `TEXT`, `ATTACHMENT`, `SYSTEM_EVENT` |
| `body_text` | text | Nullable |
| `status` | enum | `SENT`, `EDITED`, `DELETED`, `REDACTED` |
| `created_at` | timestamptz | Required |
| `edited_at` | timestamptz | Nullable |
| `deleted_at` | timestamptz | Nullable |

Unique `(conversation_id, sequence_number)` and unique `(conversation_id, sender_user_id, client_message_id)` where client ID is present.

Persist before broadcasting over Socket.IO. The socket is a delivery channel, not the message source of truth.

## 11.4 `message_attachments`

Fields: `id`, `message_id`, `document_id`, `document_version_id`, `created_at`.

Attachment access requires both conversation membership and document/matter authorization. Do not assume that being able to read a message automatically grants access to every referenced file.

## 11.5 `message_read_cursors`

Fields: `conversation_id`, `user_id`, `last_read_sequence`, `updated_at`.

Composite primary key `(conversation_id, user_id)`.

---

# 12. Reviews, reports and moderation

These tables can exist while public review display remains disabled.

## 12.1 `reviews`

Fields:

- `id` UUID PK
- `consultation_id` UUID unique FK → consultations
- `reviewer_user_id` FK → users
- `advocate_profile_id` FK → advocate_profiles
- `rating` smallint, check 1–5
- `review_text` text nullable
- `status` enum: `PENDING_MODERATION`, `PUBLISHED`, `HIDDEN`, `REMOVED`
- `created_at`, `updated_at`, `published_at`

Only an eligible completed consultation may create a review. Enforce one review per consultation. Do not allow an Advocate to write a review for themselves.

## 12.2 `content_reports`

Fields: `id`, `reporter_user_id`, `target_type`, `target_id`, `reason_code`, `details`, `status`, `assigned_to_user_id`, `resolved_by_user_id`, `resolution_note`, `created_at`, `updated_at`, `resolved_at`.

Because `target_id` may refer to different tables, validate target existence and authorization in the service layer. Avoid a polymorphic foreign key without a documented integrity strategy.

## 12.3 `moderation_actions`

Append-only records of hide/remove/restore/decision actions.

Fields: `id`, `report_id`, `moderator_user_id`, `action`, `reason`, `created_at`.

---

# 13. Notifications and user preferences

## 13.1 `notification_preferences`

One row per user and channel/event preference, or a normalized preference model.

Fields: `id`, `user_id`, `channel` (`IN_APP`, `EMAIL`, `SMS`, `PUSH`), `event_type`, `enabled`, `created_at`, `updated_at`.

Unique `(user_id, channel, event_type)`.

## 13.2 `notifications`

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `recipient_user_id` | UUID | FK → users |
| `notification_type` | varchar(100) | Required |
| `title` | varchar(180) | Required |
| `body` | text | Must not reveal confidential matter content |
| `resource_type` | varchar(60) | Nullable |
| `resource_id` | UUID | Nullable |
| `read_at` | timestamptz | Nullable |
| `created_at` | timestamptz | Required |

Resource navigation must perform authorization again when opened.

## 13.3 `notification_deliveries`

Tracks external delivery attempts.

Fields: `id`, `notification_id`, `channel`, `provider`, `provider_message_id`, `status`, `attempt_count`, `last_error_code`, `sent_at`, `delivered_at`, `created_at`, `updated_at`.

Retry transient errors. Do not put confidential document text, private AI answers or detailed case facts into email/SMS/push content by default.

---

# 14. Consent, privacy and data-subject requests

## 14.1 `consent_records`

Store consent as an auditable event/version, not just a boolean on the user.

Fields:

- `id` UUID PK
- `user_id` FK → users
- `consent_type` varchar(80)
- `policy_version` varchar(80)
- `status` enum: `GRANTED`, `WITHDRAWN`, `EXPIRED`
- `granted_at`, `withdrawn_at`
- `capture_method`
- `ip_hash` nullable
- `metadata` jsonb bounded and non-sensitive

Examples: privacy notice acknowledgement, optional processing consent, AI document-processing consent where required, call recording consent if recording is ever implemented.

## 14.2 `data_subject_requests`

Tracks access/correction/deletion or other applicable privacy requests.

Fields: `id`, `user_id`, `request_type`, `status`, `submitted_at`, `due_at`, `assigned_to_user_id`, `completed_at`, `resolution_summary`, `created_at`, `updated_at`.

Do not promise immediate deletion if statutory, legal-hold, financial or security retention obligations apply. Record the decision and scope.

## 14.3 `retention_policies`

Configurable retention policy metadata by data category.

Fields: `id`, `data_category`, `retention_period_days`, `legal_basis_or_reason`, `enabled`, `effective_from`, `effective_to`, `created_at`, `updated_at`.

Actual retention must be reviewed against applicable Indian law and contractual duties. Do not assume one retention period fits every category.

---

# 15. Exceptional Admin access to confidential matters

Admin access to private matter contents is denied by default. Operational support needs must use a controlled, purpose-limited process.

## 15.1 `exceptional_access_requests`

Fields:

- `id` UUID PK
- `requested_by_user_id` FK → users
- `matter_id` FK → matters
- `requested_scope` jsonb restricted to server-defined scopes
- `purpose_code`
- `business_justification`
- `status` enum: `PENDING`, `APPROVED`, `REJECTED`, `EXPIRED`, `REVOKED`
- `approved_by_user_id` FK → users nullable
- `approved_at`, `expires_at`, `revoked_at`
- `created_at`, `updated_at`

## 15.2 `exceptional_access_events`

Append-only record for access grant, use, revocation and expiry.

Fields: `id`, `request_id`, `actor_user_id`, `event_type`, `resource_type`, `resource_id`, `purpose`, `created_at`.

Require granular permissions, a legitimate purpose, a narrow scope and an audit trail. Consider dual approval for production. Approval does not create permanent membership.

---

# 16. Audit logging

## 16.1 `audit_logs`

Append-only security and business audit trail.

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `actor_user_id` | UUID | Nullable FK → users for system events |
| `actor_role_snapshot` | varchar(40) | Required |
| `action` | varchar(120) | Required |
| `resource_type` | varchar(80) | Required |
| `resource_id` | UUID | Nullable |
| `matter_id` | UUID | Nullable FK → matters |
| `result` | enum | `SUCCESS`, `DENIED`, `FAILURE` |
| `reason_code` | varchar(100) | Nullable |
| `request_id` | varchar(120) | Nullable |
| `ip_hash` | text | Optional |
| `user_agent_summary` | text | Optional, bounded |
| `metadata_redacted` | jsonb | Non-sensitive metadata only |
| `created_at` | timestamptz | Required |

Audit at least:

- Login failures, session revocation and security changes.
- Role/permission assignments.
- Advocate verification submission and decisions.
- Matter membership grants/revocations.
- Sensitive document reads/downloads/deletions.
- Private RAG requests and authorization denials (metadata only).
- Admin exceptional access requests and use.
- Account suspension/deactivation.
- Payment/refund state changes.
- Legal corpus publication/withdrawal.
- Platform setting/feature-flag changes.

Do not store passwords, tokens, raw document contents, full prompts, full AI answers or payment credentials in audit metadata. Restrict audit read access and protect logs from modification.

---

# 17. Platform settings and feature flags

## 17.1 `feature_flags`

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `key` | varchar(120) | Unique |
| `description` | text | Required |
| `enabled` | boolean | Default false for gated capabilities |
| `environment` | varchar(30) | Required |
| `config` | jsonb | Bounded, validated |
| `updated_by_user_id` | UUID | FK → users |
| `created_at` | timestamptz | Required |
| `updated_at` | timestamptz | Required |

Initial flags:

- `public_advocate_directory`
- `advocate_public_profiles`
- `consultation_booking`
- `consultation_payments`
- `public_reviews`
- `paid_profile_promotion` — must remain disabled; do not implement unless legal review explicitly approves.
- `video_consultations`
- `private_matter_rag`
- `public_legal_rag`
- `document_uploads`

Feature flags must be checked on the server. A hidden UI control does not disable a backend capability.

## 17.2 `platform_settings`

Store non-secret platform configuration only. Secrets belong in a secrets manager.

Fields: `id`, `key` unique, `value` jsonb, `description`, `updated_by_user_id`, `created_at`, `updated_at`.

---

# 18. Key relationships and cardinality

| Parent | Child | Relationship | Rule |
|---|---|---|---|
| User | User profile | 1:0..1 | One personal profile |
| User | Advocate profile | 1:0..1 | Advocate profile only through controlled onboarding |
| User | Role assignments | 1:N | Admin role cannot be self-assigned |
| Advocate profile | Verification applications | 1:N | Each resubmission preserves history |
| Verification application | Evidence | 1:N | Private, review-scoped evidence |
| User | Matters created | 1:N | Creator does not automatically retain all future access |
| Matter | Matter members | 1:N | Explicit access boundary |
| Matter | Documents | 1:N | Matter-scoped files |
| Document | Versions | 1:N | Version history preserved |
| Document version | Processing jobs | 1:N | Retryable and idempotent |
| Document version | Chunks | 1:N | Chunk metadata and vector mapping |
| Legal source | Source versions | 1:N | Immutable source versions |
| Source version | Legal passages | 1:N | Citation targets |
| User | Public AI conversations | 1:N | User-owned history |
| Matter | Private RAG sessions | 1:N | Matter-scoped only |
| Consultation | Payment orders | 1:N | Supports attempts/retries |
| Conversation | Members | 1:N | Membership controls access |
| Conversation | Messages | 1:N | Persisted message history |
| Consultation | Review | 0..1 | Only eligible completed consultation |

---

# 19. Critical database constraints and indexes

The following are minimum requirements. Antigravity must add indexes based on actual query plans and measured access patterns.

## 19.1 Uniqueness

- `users.email` unique when non-null (case-insensitive normalized).
- `users.phone_e164` unique when non-null.
- `roles.code` unique.
- `(user_id, role_id)` unique for active role assignments.
- `advocate_profiles.user_id` unique.
- `(advocate_profile_id, application_number)` unique.
- `(matter_id, user_id)` unique for active matter membership.
- `(document_id, version_number)` unique.
- `(document_version_id, chunk_number, index_version)` unique.
- `(legal_source_id, version_label)` unique where applicable.
- One current legal source version per logical source.
- `(conversation_id, sequence_number)` unique.
- `(conversation_id, sender_user_id, client_message_id)` unique when client ID is present.
- One review per consultation.
- `(provider, provider_event_id)` unique for payment webhooks.
- `(user_id, channel, event_type)` unique for notification preferences.

## 19.2 Common indexes

Create indexes for:

```text
users(account_status, created_at)
user_role_assignments(user_id, revoked_at)
advocate_profiles(verification_status, profile_status)
advocate_verification_applications(status, submitted_at)
matters(created_by_user_id, status, updated_at)
matter_members(user_id, status, matter_id)
matter_members(matter_id, status, member_type)
documents(matter_id, status, created_at)
document_versions(document_id, version_number)
document_processing_jobs(status, created_at)
document_chunks(matter_id, status, index_version)
legal_sources(status, source_type, jurisdiction_country)
legal_source_versions(legal_source_id, is_current)
legal_passages(legal_source_version_id, sequence_number)
public_ai_conversations(user_id, updated_at)
private_rag_sessions(matter_id, advocate_user_id, status)
consultations(advocate_profile_id, starts_at, status)
consultations(user_id, starts_at, status)
payment_orders(consultation_id, status)
conversations(matter_id, created_at)
conversation_members(user_id, status, conversation_id)
messages(conversation_id, sequence_number)
notifications(recipient_user_id, read_at, created_at)
audit_logs(actor_user_id, created_at)
audit_logs(resource_type, resource_id, created_at)
```

Use partial indexes for active/non-deleted rows where beneficial. Confirm index usefulness with `EXPLAIN ANALYZE`; do not index every column indiscriminately.

## 19.3 Referential integrity

- Use foreign keys for relational ownership and parent-child relationships.
- Prefer `RESTRICT`/`NO ACTION` for legal, financial and audit records.
- Use `CASCADE` only for child records whose deletion is explicitly safe and consistent with retention requirements.
- Do not cascade-delete matters, payment history, verification decisions or audit logs.
- For user deletion, use a controlled anonymization/deactivation workflow after legal and retention review.
- Use database transactions for multi-row state transitions.

## 19.4 State transition validation

Use service-layer transition functions and, for especially sensitive invariants, database constraints/triggers. Do not permit arbitrary status updates from generic CRUD endpoints.

Examples:

- Advocate verification cannot jump from `SUBMITTED` directly to `APPROVED` without a permitted review action.
- A document cannot become `READY` before required validation/extraction/indexing succeeds.
- A consultation cannot become `COMPLETED` from `CANCELLED`.
- A payment cannot become `CAPTURED` from a browser callback alone.
- A review cannot be published if the consultation is not eligible.
- A revoked matter member cannot query private RAG.

---

# 20. Data lifecycle and deletion behavior

## 20.1 Account deactivation

- Revoke active sessions.
- Disable new authenticated operations.
- Preserve records required for audit, disputes, financial/legal retention or active matters as required.
- Reassign or close active workflows through explicit processes.
- Avoid destructive cascading deletion.

## 20.2 Matter closure

- Mark matter closed; do not automatically delete its documents.
- Define whether members retain read-only access.
- Stop new uploads or private AI queries if policy requires.
- Preserve relevant audit history.
- Apply the configured retention policy.

## 20.3 Matter membership revocation

Immediately:

- Set membership to `REVOKED`.
- Reject new API and socket operations.
- Re-check authorization for downloads and signed URL generation.
- Revoke active ephemeral access where possible.
- Invalidate matter-scoped caches.
- Prevent private RAG access.
- Record an audit event.

Asynchronously:

- Remove temporary artifacts and stale derived access grants.
- Clean up index data if document access/retention requires it.

## 20.4 Document deletion

A deletion workflow must address:

1. Original object.
2. All document versions.
3. Extracted text and OCR output.
4. Page-level text and previews.
5. Chunks and vector index entries.
6. Private RAG cached results and citations.
7. Temporary processing files.
8. Backups according to retention schedule.
9. Audit evidence that deletion was requested and processed.

A database `deleted_at` field alone is not document deletion.

---

# 21. Example Prisma model conventions

The following is illustrative, not a complete generated Prisma schema. Antigravity must adapt it to the installed Prisma version and existing repository.

```prisma
model User {
  id                String        @id @default(uuid()) @db.Uuid
  email             String?       @unique
  phoneE164         String?       @unique @map("phone_e164")
  passwordHash      String?       @map("password_hash")
  displayName       String        @map("display_name")
  preferredLanguage String        @default("en") @map("preferred_language")
  accountStatus     AccountStatus @default(PENDING_VERIFICATION) @map("account_status")
  createdAt         DateTime      @default(now()) @map("created_at") @db.Timestamptz
  updatedAt         DateTime      @updatedAt @map("updated_at") @db.Timestamptz

  profile           UserProfile?
  advocateProfile   AdvocateProfile?
  roleAssignments   UserRoleAssignment[]
  matterMemberships MatterMember[]

  @@map("users")
}

model Matter {
  id              String       @id @default(uuid()) @db.Uuid
  referenceCode   String       @unique @map("reference_code")
  createdByUserId String       @map("created_by_user_id") @db.Uuid
  title           String
  status          MatterStatus @default(DRAFT)
  createdAt       DateTime     @default(now()) @map("created_at") @db.Timestamptz
  updatedAt       DateTime     @updatedAt @map("updated_at") @db.Timestamptz

  members         MatterMember[]
  documents       Document[]

  @@index([createdByUserId, status, updatedAt])
  @@map("matters")
}

model MatterMember {
  id              String             @id @default(uuid()) @db.Uuid
  matterId        String             @map("matter_id") @db.Uuid
  userId          String             @map("user_id") @db.Uuid
  memberType      MatterMemberType   @map("member_type")
  status          MatterMemberStatus @default(INVITED)
  grantedByUserId String             @map("granted_by_user_id") @db.Uuid
  grantedAt       DateTime           @default(now()) @map("granted_at") @db.Timestamptz
  revokedAt       DateTime?          @map("revoked_at") @db.Timestamptz

  matter          Matter             @relation(fields: [matterId], references: [id], onDelete: Restrict)
  user            User               @relation(fields: [userId], references: [id], onDelete: Restrict)

  @@index([userId, status, matterId])
  @@index([matterId, status, memberType])
  @@map("matter_members")
}
```

Important: Prisma's schema alone may not express every required partial unique index, exclusion constraint, trigger or advanced check. Add those in reviewed SQL migrations and test them against PostgreSQL.

---

# 22. Suggested initial PostgreSQL enums

Keep enum definitions in migrations and ensure application enums match them.

```sql
CREATE TYPE account_status AS ENUM (
  'PENDING_VERIFICATION',
  'ACTIVE',
  'SUSPENDED',
  'DEACTIVATED',
  'DELETION_PENDING'
);

CREATE TYPE advocate_profile_status AS ENUM (
  'DRAFT',
  'PENDING_REVIEW',
  'ACTIVE',
  'HIDDEN',
  'SUSPENDED'
);

CREATE TYPE advocate_verification_status AS ENUM (
  'NOT_SUBMITTED',
  'SUBMITTED',
  'UNDER_REVIEW',
  'ADDITIONAL_INFORMATION_REQUIRED',
  'AUTHORITY_CHECK_PENDING',
  'VERIFIED_FOR_PLATFORM_PROFILE',
  'REJECTED',
  'SUSPENDED',
  'REVERIFICATION_REQUIRED'
);

CREATE TYPE matter_status AS ENUM (
  'DRAFT',
  'OPEN',
  'ON_HOLD',
  'CLOSED',
  'ARCHIVED',
  'DELETION_PENDING'
);

CREATE TYPE matter_member_type AS ENUM (
  'CLIENT',
  'LEAD_ADVOCATE',
  'COLLABORATING_ADVOCATE',
  'AUTHORIZED_ASSISTANT'
);

CREATE TYPE matter_member_status AS ENUM (
  'INVITED',
  'ACTIVE',
  'SUSPENDED',
  'REVOKED'
);

CREATE TYPE document_status AS ENUM (
  'UPLOAD_PENDING',
  'QUARANTINED',
  'VALIDATING',
  'EXTRACTING',
  'OCR_PENDING',
  'CHUNKING',
  'EMBEDDING',
  'INDEXING',
  'READY',
  'REJECTED',
  'FAILED_RETRYABLE',
  'FAILED_FINAL',
  'DELETION_PENDING',
  'DELETED'
);

CREATE TYPE processing_job_status AS ENUM (
  'QUEUED',
  'RUNNING',
  'RETRYING',
  'SUCCEEDED',
  'FAILED',
  'DEAD_LETTER',
  'CANCELLED'
);

CREATE TYPE consultation_status AS ENUM (
  'REQUESTED',
  'PENDING_CONFIRMATION',
  'CONFIRMED',
  'RESCHEDULE_REQUESTED',
  'CANCELLED',
  'COMPLETED',
  'NO_SHOW',
  'EXPIRED'
);

CREATE TYPE payment_status AS ENUM (
  'CREATED',
  'PENDING',
  'AUTHORIZED',
  'CAPTURED',
  'FAILED',
  'CANCELLED',
  'PARTIALLY_REFUNDED',
  'REFUNDED'
);
```

Do not blindly paste this block into a live database. Review naming, migration order and existing enum definitions first.

---

# 23. Migration and implementation sequence

Build the database in vertical slices. Each phase includes schema, migration, API, authorization and tests.

## Phase DB-0 — Foundation

Tables:

- `users`
- `roles`
- `user_role_assignments`
- `permissions`
- `role_permissions`
- `user_profiles`
- `auth_identities`
- `user_sessions` only if needed
- `audit_logs`
- `feature_flags`

Acceptance:

- User can register/login using configured auth.
- Role assignment is server-controlled.
- Admin is not publicly self-registerable.
- Suspended users cannot continue using old sessions.
- Sensitive actions produce audit events.

## Phase DB-1 — Advocate onboarding

Tables:

- `advocate_profiles`
- `advocate_enrollment_details`
- `advocate_verification_applications`
- `verification_evidence`
- `advocate_verification_events`

Acceptance:

- Advocate can submit an application.
- Admin reviewer permissions are enforced.
- Every decision has actor, time and reason.
- Evidence is private.
- No applicant can approve themselves.
- Re-submission preserves history.

## Phase DB-2 — Matters and documents

Tables:

- `matters`
- `matter_members`
- `matter_member_permissions` if required
- `matter_events`
- `documents`
- `document_versions`
- `document_processing_jobs`
- `document_extractions`
- `document_pages`
- `document_chunks`
- `document_access_events`

Acceptance:

- Matter access is explicit.
- User cannot access another user's matter.
- Advocate can access only assigned matters.
- Document state is worker-controlled.
- Revoked membership blocks file access and private indexing.

## Phase DB-3 — Public legal knowledge and RAG

Tables:

- `legal_sources`
- `legal_source_versions`
- `legal_passages`
- `legal_index_versions`
- `legal_passage_index_entries`
- `legal_ingestion_jobs`
- `public_ai_conversations`
- `public_ai_messages`
- `public_ai_citations`
- `ai_request_events`

Acceptance:

- Legal source provenance and versions are preserved.
- Public AI citations resolve to actual passages.
- Public RAG cannot access matter documents.
- English/Hindi language metadata is retained.
- No-evidence queries can abstain.

## Phase DB-4 — Private matter RAG

Tables:

- `private_rag_sessions`
- `private_rag_messages`
- `private_rag_citations`

Acceptance:

- Every session belongs to one matter.
- Only currently authorized advocates can query it.
- Cross-matter citations are rejected.
- Membership revocation blocks future access.
- Private prompts and outputs are not placed in ordinary logs.

## Phase DB-5 — Communication and consultations

Tables:

- `conversations`
- `conversation_members`
- `messages`
- `message_attachments`
- `message_read_cursors`
- `advocate_services`
- `advocate_availability_rules`
- `advocate_availability_exceptions`
- `consultations`
- `consultation_events`
- `consultation_participants`
- `consultation_video_sessions`

Acceptance:

- Only conversation members can read/send.
- Messages persist before socket broadcast.
- Attachments require independent document authorization.
- Concurrent booking cannot double-book an Advocate.

## Phase DB-6 — Payments, reviews and governance

Tables:

- `payment_orders`
- `payment_transactions`
- `payment_webhook_events`
- `refunds`
- `reviews`
- `content_reports`
- `moderation_actions`
- `notifications`
- `notification_preferences`
- `notification_deliveries`
- `consent_records`
- `data_subject_requests`
- `retention_policies`
- `exceptional_access_requests`
- `exceptional_access_events`

Acceptance:

- Payment state derives from verified provider events.
- Duplicate webhook delivery is idempotent.
- Refunds require permission and audit.
- Reviews require eligible completed consultations.
- Admin exceptional access is purpose-limited and auditable.
- Consent and privacy requests have durable histories.

---

# 24. Mandatory database and authorization tests

These tests are release blockers, not optional polish.

## 24.1 Identity and role tests

- User cannot assign themselves `ADMIN`.
- User cannot set `is_verified` or verification status through profile update.
- Advocate cannot approve their own verification.
- Pending Advocate cannot access approved-only capabilities.
- Suspended user cannot access protected APIs using an old session.
- Admin without the required permission receives `403`.

## 24.2 Matter isolation tests

- User A cannot read User B's matter.
- Advocate A cannot read Advocate B's matter without explicit membership.
- A client cannot read advocate-only matter events.
- Revoked member cannot access matter, messages, documents or private RAG.
- Changing a UUID in a request does not bypass access control.
- A matter ID supplied to FastAPI without a valid signed internal scope is rejected.

## 24.3 Document and RAG tests

- Verification evidence is not returned by matter-document endpoints.
- Matter A retrieval cannot return chunks from Matter B.
- Public RAG cannot retrieve private matter chunks.
- Deleted/revoked documents cannot be retrieved from stale indexes.
- A document cannot be marked ready before required processing succeeds.
- Every citation references an existing authorized source.
- A private RAG session cannot cite a chunk belonging to another matter.
- Private caches cannot leak results across matters or principals.

## 24.4 Consultation and payment tests

- Two concurrent bookings cannot claim the same Advocate/time slot.
- A cancelled consultation cannot be marked completed through a generic update.
- A payment redirect cannot mark an order as captured.
- Duplicate payment webhook does not duplicate a transaction.
- Refund is denied without `payments.refund`.
- Review creation fails for cancelled or incomplete consultation.

## 24.5 Audit and privacy tests

- Sensitive actions create audit records.
- Audit records cannot be modified by ordinary application roles.
- Audit metadata does not contain tokens, full prompts or document contents.
- Exceptional Admin access expires and is revoked as configured.
- User deletion does not cascade-delete required financial/audit records.

---

# 25. Database access patterns and service ownership

| Data domain | Owning NestJS module | AI/worker access |
|---|---|---|
| Users, roles, sessions | Auth / Users | Read only through scoped internal contracts where needed |
| Advocate profile | Advocates | No direct write |
| Verification | Verification | Workers may process evidence; decisions remain NestJS/Admin workflow |
| Matters and membership | Matters / Access Control | AI reads only authorized scope; no independent membership grants |
| Documents | Documents | Workers process authorized document versions |
| Public legal corpus | Legal Knowledge | AI reads published source/index metadata |
| Public AI conversations | Legal Assistant | AI returns output; NestJS persists user-visible history |
| Private RAG sessions | Matter AI | AI receives signed scoped request; NestJS owns session authorization |
| Consultations | Appointments | No AI write access |
| Payments | Payments | Provider adapter/webhook handler only |
| Messages | Messaging | Socket gateway coordinates delivery; PostgreSQL persists |
| Audit | Audit | Append-only writes from trusted services |

Do not let the FastAPI service or generic workers write arbitrary business state directly. Use narrowly scoped internal APIs or carefully designed database roles for required operations.

---

# 26. Final instructions to Antigravity

Before implementing the schema:

1. Read `Project.md`, `ROLE.md`, `ARCHITECTURE.md` and this file completely.
2. Inspect the existing repository and current database/ORM/migrations.
3. Do not assume the database is empty.
4. Compare existing tables with this proposed schema.
5. Produce a schema gap analysis and list all conflicts/duplicates.
6. Identify which tables are essential for the first working vertical slice and which are future/feature-flagged.
7. Create an ERD and a migration plan.
8. Implement Phase DB-0 only first.
9. Generate migrations; do not rely on ORM schema push as the production migration strategy.
10. Add authorization and integration tests with both allowed and denied cases.
11. Run migrations against a clean local database and an existing-data test database.
12. Update `docs/IMPLEMENTATION_STATUS.md`, `docs/DATABASE.md` and `docs/DECISIONS.md`.

### Do not

- Create every table in one massive unreviewed migration.
- Store document binaries or embeddings directly in ordinary relational rows.
- Use one generic AI chat table for public and private RAG without strict domain separation.
- Treat `matter_id` as permission.
- Use a boolean `is_verified` as the only advocate verification state.
- Store payment amounts as floating-point values.
- Trust browser payment callbacks.
- Cascade-delete matters, payments, verification history or audit logs.
- Give Admin unrestricted access to client matter contents.
- Use JSONB for the entire application data model.
- Mark an integration complete when it is only mocked.
- Claim production readiness before isolation, migration, backup and restore tests pass.

**The schema must make the secure path the easy path. If the database design permits cross-matter access, self-verification, fake payment success or untraceable administrative changes, the design is not complete.**

**End of database schema specification.**
