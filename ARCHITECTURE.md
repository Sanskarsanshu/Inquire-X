# Inquire-X — System Architecture Specification

> **Document:** `ARCHITECTURE.md`  
> **Product:** Inquire-X  
> **Document type:** Software Architecture Document (SAD)  
> **Primary market and legal context:** India  
> **Primary interface languages:** English and Hindi  
> **Status:** Engineering baseline for implementation  
> **Companion specifications:** `Project.md`, `ROLE.md`  
> **Audience:** Antigravity, frontend/backend engineers, AI engineers, QA, DevOps and security reviewers

---

## 0. How to use this document

This document translates the product requirements into a coherent, implementable system architecture.

Read it together with:

1. `Project.md` — product requirements, release constraints, feature behavior and acceptance criteria.
2. `ROLE.md` — role capabilities, account states, authorization rules and cross-role workflows.
3. `ARCHITECTURE.md` — system boundaries, components, data flows, infrastructure and engineering decisions.

### 0.1 Specification precedence

- `Project.md` is the source of truth for product scope, release constraints and product behavior.
- `ROLE.md` is the source of truth for role capabilities and permission boundaries.
- This document is the source of truth for the intended system structure and component responsibilities.
- If two documents conflict, do not silently choose one. Record the conflict in `docs/DECISIONS.md`, explain the security/product impact, and resolve it before implementing the affected workflow.
- If the existing repository differs from this design, inspect it first. Preserve sound existing implementation and document justified deviations.

### 0.2 Architecture objectives

The architecture must support:

- Three distinct experiences: User, Advocate and Admin.
- Strong server-side authorization and resource ownership checks.
- A bilingual public legal-information RAG system.
- A strictly isolated private, matter-specific RAG system for authorized advocates.
- Document upload, extraction, OCR, indexing and secure retrieval.
- Advocate onboarding and a reviewable verification workflow.
- Matters, consultations, scheduling, messaging and notifications.
- Feature-flagged marketplace, booking, payment and video capabilities.
- Auditable administration and secure handling of confidential legal information.
- Incremental delivery without premature microservices or unnecessary infrastructure.

### 0.3 Non-goals for the initial architecture

Do not introduce these unless a measured requirement justifies them:

- Kubernetes or a service mesh.
- A large fleet of independently deployed microservices.
- Event sourcing for every domain.
- A complex multi-region deployment.
- A custom payment processor.
- A custom video-conferencing stack.
- An LLM training/fine-tuning platform.
- A public advocate marketplace before the required legal review.
- A vector database migration solely for fashion or novelty.

The initial system should be a **modular monolith plus a separately deployable Python AI service and asynchronous workers**.

---

# 1. Architecture at a glance

## 1.1 Recommended system shape

Inquire-X is a web application with four major runtime areas:

1. **Web application:** Next.js frontend for User, Advocate and Admin experiences.
2. **Core application API:** NestJS modular monolith that owns identity, roles, workflows, business rules and transactional data.
3. **AI service:** FastAPI application for public RAG, private matter RAG and document intelligence.
4. **Infrastructure and workers:** PostgreSQL, Redis, RabbitMQ, private object storage, background workers, monitoring and deployment services.

The browser must never connect directly to PostgreSQL, Redis, RabbitMQ, private object storage credentials, FAISS files or the internal AI service.

## 1.2 Logical architecture diagram

```mermaid
flowchart TB
    B[Browser / Mobile Web]
    W[Next.js Web Application]
    API[NestJS Core API]
    RT[Socket.IO Realtime Gateway]
    PG[(PostgreSQL)]
    REDIS[(Redis)]
    MQ[(RabbitMQ)]
    WORKER[Background Workers]
    OBJ[(Private S3-Compatible Object Storage)]
    AI[FastAPI AI Service]
    PUB[Public Legal RAG]
    MAT[Private Matter RAG]
    DOC[Document Intelligence]
    VEC[(Vector Indexes + Metadata)]
    EXT[External Providers]

    B --> W
    W -->|HTTPS REST| API
    B <-->|Authenticated socket| RT
    RT --> API
    API --> PG
    API --> REDIS
    API --> MQ
    API -->|Authorized internal request| AI
    API -->|Short-lived signed upload/download| OBJ
    MQ --> WORKER
    WORKER --> PG
    WORKER --> OBJ
    WORKER --> AI
    AI --> PUB
    AI --> MAT
    AI --> DOC
    PUB --> VEC
    MAT --> VEC
    DOC --> OBJ
    AI --> PG
    API --> EXT
    WORKER --> EXT
```

The diagram is logical, not a requirement to deploy every box as a separate process on day one. For example, the NestJS API and Socket.IO gateway may run in the same application deployment initially.

## 1.3 Primary architectural decisions

| Concern | Decision | Reason |
|---|---|---|
| Frontend | Next.js App Router, React, TypeScript | Strong routing, server rendering options and typed UI |
| Core backend | NestJS modular monolith | Clear modules and boundaries without microservice overhead |
| AI backend | Separate Python FastAPI service | Python ecosystem for OCR, embeddings, retrieval and NLP |
| System of record | PostgreSQL | Relational integrity and transactional workflows |
| ORM | Prisma or one consistent SQL layer | Typed data access and migrations |
| Cache / transient coordination | Redis | Rate limits, cache, ephemeral state and socket coordination |
| Async messaging | RabbitMQ | Durable background jobs and domain events |
| Realtime | Socket.IO | Authenticated messaging and live application events |
| File storage | Private S3-compatible object storage | Durable private original and derived documents |
| Initial vector search | FAISS with explicit metadata/ACL strategy | Practical initial retrieval stack |
| Local environment | Docker Compose | Repeatable development setup |
| Production observability | Structured logs, metrics, traces and Sentry/equivalent | Diagnosis and operational accountability |

Do not add a second framework or competing technology for the same responsibility without recording the reason.

---

# 2. System boundaries and trust model

## 2.1 Trust zones

Treat the system as separate trust zones:

### Zone A — Client/browser (untrusted)

Contains the Next.js UI and client-side code. The browser can be modified by the user. Any value sent by the browser—including role, account ID, matter ID, document ID, payment status or verification status—is untrusted until checked by the server.

### Zone B — Public application edge

Contains HTTPS ingress, frontend delivery and the public NestJS API. Apply TLS, request size limits, rate limits, secure headers, origin policy and request validation here.

### Zone C — Core application services

Contains NestJS modules and authenticated Socket.IO connections. This is the primary business-rule and authorization boundary. It owns transactional state and decides whether a user can perform an operation.

### Zone D — Internal AI and worker services

Contains FastAPI and background workers. These services are not public browser-facing APIs. They accept authenticated internal requests and scoped work messages. They must not trust arbitrary client-supplied resource identifiers.

### Zone E — Data plane

Contains PostgreSQL, Redis, RabbitMQ, object storage and vector index artifacts. Access is private and restricted to services that require it.

### Zone F — External providers

Contains email, identity, payment, video and model providers. Treat provider callbacks and responses as untrusted input. Verify signatures, validate payloads and handle retries safely.

## 2.2 Trust boundary diagram

```mermaid
flowchart LR
    subgraph Untrusted["Untrusted client zone"]
        Browser[Browser]
    end

    subgraph Edge["Public edge"]
        Web[Next.js]
        API[NestJS API]
        Socket[Socket.IO]
    end

    subgraph Internal["Private application network"]
        AI[FastAPI AI]
        Jobs[Workers]
    end

    subgraph Data["Private data plane"]
        DB[(PostgreSQL)]
        Cache[(Redis)]
        Queue[(RabbitMQ)]
        Files[(Private Object Storage)]
        Index[(Vector Indexes)]
    end

    subgraph External["External providers"]
        Email[Email Provider]
        LLM[LLM / Embedding Provider]
        Pay[Payment Provider]
        Video[Video Provider]
    end

    Browser -->|TLS| Web
    Web -->|TLS / session| API
    Browser -->|Authenticated TLS| Socket
    API --> AI
    API --> DB
    API --> Cache
    API --> Queue
    Jobs --> DB
    Jobs --> Files
    Jobs --> AI
    AI --> DB
    AI --> Files
    AI --> Index
    Jobs --> Email
    AI --> LLM
    API --> Pay
    API --> Video
```

## 2.3 Core security rule

**The NestJS application API is the authoritative policy enforcement point for user-facing business operations.**

- Frontend route guards are usability controls, not security controls.
- NestJS must authenticate the actor and authorize the exact resource/action.
- FastAPI must authenticate the calling service and validate the scope of the requested AI operation.
- Workers must validate the job's origin, scope and current resource state before processing.
- Storage access must be issued only after a server-side authorization decision.
- A database identifier is not proof of permission.

---

# 3. Runtime components and ownership

## 3.1 Next.js web application

**Responsibilities**

- Render public pages and authenticated User, Advocate and Admin dashboards.
- Provide role-appropriate navigation and workflows.
- Collect user input and perform client-side validation for usability.
- Call NestJS REST APIs.
- Establish authenticated Socket.IO connections.
- Display AI answers, citations, processing states and limitations.
- Provide accessible English/Hindi interfaces.
- Display loading, empty, success, failure and disabled states.

**Must not**

- Connect directly to PostgreSQL, Redis, RabbitMQ or FAISS.
- Store long-lived secrets or provider API keys.
- decide whether a user is authorized to access a matter.
- mark an advocate as verified.
- mark a payment as successful.
- expose private object storage URLs or credentials.
- implement the only copy of business rules.

**Recommended organization**

```text
apps/web/
├── app/
│   ├── (public)/
│   ├── (auth)/
│   ├── (user)/
│   ├── (advocate)/
│   ├── (admin)/
│   └── api/                 # Only if a specific Next.js server route is justified
├── components/
├── features/
│   ├── auth/
│   ├── legal-assistant/
│   ├── documents/
│   ├── matters/
│   ├── advocates/
│   ├── consultations/
│   ├── messaging/
│   └── admin/
├── hooks/
├── lib/
├── services/
├── styles/
└── types/
```

Keep server state in TanStack Query or a consistent equivalent. Do not mirror the entire backend database in client state. Use React Hook Form and Zod for forms where appropriate. Reuse shared validation contracts where practical, but always validate again on the backend.

## 3.2 NestJS core application API

NestJS owns the transactional product domain.

**Responsibilities**

- Authentication integration and session lifecycle.
- Account state and role resolution.
- Permission checks and resource-level authorization.
- User and profile management.
- Advocate onboarding and verification workflow.
- Matters and matter membership.
- Document metadata and upload authorization.
- Consultation and availability workflows.
- Messaging authorization and realtime event coordination.
- Payment intent/order orchestration when enabled.
- Notification preferences and dispatch requests.
- Admin operations and feature flags.
- Audit events.
- Internal AI request authorization and orchestration.
- API contracts, validation, rate limits and error mapping.

**Must not**

- Perform lengthy OCR, embedding or indexing synchronously in an HTTP request.
- expose internal AI endpoints to browsers.
- trust AI-generated citations without validation against indexed source metadata.
- place private document text in ordinary application logs.
- implement unrestricted admin access to matter contents.

## 3.3 NestJS module boundaries

Use modules that own clear business capabilities:

| Module | Owns | Key interactions |
|---|---|---|
| `auth` | Login, logout, session, identity callbacks | Users, security |
| `users` | User profiles, preferences, account lifecycle | Auth, matters |
| `advocates` | Advocate profiles and public/private profile fields | Verification, search |
| `verification` | Application submissions, review decisions and evidence metadata | Admin, audit |
| `permissions` / `access-control` | Role, permission and resource policy checks | All protected modules |
| `legal-knowledge` | Public source registry and ingestion lifecycle metadata | AI, workers, admin |
| `matters` | Matter records, membership, lifecycle | Documents, AI, messaging |
| `documents` | Upload sessions, metadata, access and processing state | Storage, workers, AI |
| `appointments` | Availability and booking state | Advocates, notifications |
| `messaging` | Conversations, members, messages and delivery state | Socket.IO, notifications |
| `payments` | Payment intent/order, webhook processing and refunds | Provider, appointments |
| `notifications` | Notification preferences, templates and delivery records | RabbitMQ, providers |
| `admin` | Admin workflows and permission-scoped operations | Verification, moderation |
| `audit` | Security and business audit records | All modules |
| `feature-flags` | Server-controlled feature configuration | All feature-gated modules |
| `health` | Liveness/readiness and dependency health | Operations |

Modules should communicate through exported application services or explicit internal events. Avoid direct access to another module's Prisma models from arbitrary code. Cross-module transactions should be deliberate and documented.

## 3.4 FastAPI AI service

FastAPI owns AI and document-intelligence computation.

**Responsibilities**

- Language detection and normalization where needed.
- Public legal RAG retrieval and answer generation.
- Private matter RAG retrieval and answer generation.
- Document extraction and OCR orchestration.
- Chunking, embeddings, indexing and re-indexing.
- Reranking and evidence assembly.
- Citation mapping and validation against source metadata.
- Document summaries, timelines and extraction assistance.
- AI evaluation and quality instrumentation.
- AI-provider abstraction and model configuration.

**Must not**

- Expose a public endpoint that accepts arbitrary matter IDs without authenticated internal context.
- make account-role decisions based only on a request body.
- query all private vectors and filter unauthorized results only after generation.
- write transactional consultation, payment or advocate verification state.
- return unsupported citations.
- train general models on private matter documents by default.

The AI service may read narrowly scoped metadata and authorized source content from data stores, but the NestJS API remains responsible for the original user/resource authorization decision. FastAPI must independently validate the signed internal request and the scope it is allowed to process.

## 3.5 Background workers

Workers handle operations that are slow, retryable or independent of the user's immediate HTTP request.

Initial worker responsibilities:

- Document malware scanning / validation integration.
- Text extraction and OCR.
- Chunking and embedding generation.
- Public legal corpus ingestion and re-indexing.
- Matter document indexing.
- Email and notification delivery.
- Scheduled reminders.
- Cleanup of expired upload sessions and temporary artifacts.
- Retention and deletion jobs.
- Provider webhook follow-up/reconciliation where required.

Workers should be separate processes from the web request path, even if initially implemented from the same code repository.

## 3.6 Realtime gateway

Socket.IO supports:

- Authorized conversation message delivery.
- Typing/presence events if enabled.
- Consultation status updates.
- Notification delivery events.
- Processing progress events.

Persist important messages and state changes in PostgreSQL before acknowledging successful delivery. Socket delivery is not the system of record. Reconnection must recover missed data through REST APIs or message cursors.

---

# 4. Domain architecture and data ownership

## 4.1 PostgreSQL is the system of record

PostgreSQL owns durable transactional records, including:

- Accounts, roles and permissions.
- User profiles and preferences.
- Advocate profiles and verification workflow.
- Matters and matter membership.
- Document metadata and processing state.
- Public legal-source metadata.
- Conversations, membership and messages.
- Availability and consultations.
- Payment records and provider references.
- Reviews and reports, when enabled.
- Feature flags.
- Consent records.
- Audit events.

Redis, RabbitMQ, FAISS and object storage must not become competing sources of truth for transactional status.

## 4.2 Suggested domain relationships

```mermaid
erDiagram
    USER ||--o| USER_PROFILE : has
    USER ||--o| ADVOCATE_PROFILE : may_have
    ADVOCATE_PROFILE ||--o{ VERIFICATION_APPLICATION : submits
    USER ||--o{ MATTER_MEMBER : participates
    MATTER ||--o{ MATTER_MEMBER : contains
    MATTER ||--o{ DOCUMENT : contains
    USER ||--o{ DOCUMENT : uploads
    DOCUMENT ||--o{ DOCUMENT_VERSION : has
    MATTER ||--o{ CONVERSATION : may_have
    CONVERSATION ||--o{ CONVERSATION_MEMBER : contains
    CONVERSATION ||--o{ MESSAGE : contains
    ADVOCATE_PROFILE ||--o{ AVAILABILITY_SLOT : offers
    USER ||--o{ CONSULTATION : books
    ADVOCATE_PROFILE ||--o{ CONSULTATION : receives
    CONSULTATION ||--o{ PAYMENT : may_have
    USER ||--o{ AUDIT_EVENT : performs
```

This is a conceptual model, not a complete ERD. `USER` represents an authenticated identity; a user may have an Advocate profile only through the controlled advocate onboarding workflow. Admin permissions are assigned separately and never through public registration.

## 4.3 Matter as a security boundary

A `Matter` is a first-class security scope.

At minimum, a matter has:

- A stable ID.
- Owner/client relationship.
- Matter status.
- Jurisdiction and relevant metadata.
- Created/updated timestamps.
- Explicit membership records.
- Explicit member permissions or role within the matter.
- Associated documents and versions.
- Associated conversations.
- Private retrieval/index namespace or equivalent enforced scope.

A matter's members must be explicit. Do not infer membership merely because an advocate and user have had some unrelated consultation.

## 4.4 Matter membership

Use a membership/access-grant model rather than a single `advocateId` field if the product may support multiple advocates, assistants or transferred matters.

Suggested conceptual fields:

- `matter_id`
- `principal_user_id`
- `matter_role` (for example, client, lead advocate, collaborating advocate)
- `permissions` or policy reference
- `granted_by_user_id`
- `granted_at`
- `revoked_at`
- `status`

Every document, message and private RAG operation must resolve current membership and permission. Revoked membership must stop future access even if the actor knows an old resource ID.

## 4.5 Separate public and private data

Separate public advocate profile fields from private verification evidence. Separate public legal-source records from client matter documents. Separate public legal RAG conversations from private matter AI sessions.

Do not create a single generic `documents` endpoint that returns all documents a role can identify. All reads and writes must include resource-specific authorization and scope.

---

# 5. Identity, authentication and authorization architecture

## 5.1 Identity model

Use one authenticated identity model with controlled role/profile associations.

Recommended conceptual model:

- `User`: authentication identity and account status.
- `RoleAssignment`: one or more authorized roles, if multi-role support is needed.
- `AdminPermission`: granular admin permission grants.
- `AdvocateProfile`: professional profile associated with a user.
- `VerificationApplication`: advocate verification lifecycle.
- `MatterMember`: resource-specific matter access.

Do not store the only role state in local storage or trust a browser-provided role.

## 5.2 Authentication flow

Recommended baseline:

- Use a vetted authentication implementation/library.
- Prefer secure, HTTP-only, `Secure` cookies for browser sessions where the deployment architecture permits.
- Apply `SameSite` appropriately and implement CSRF protection for cookie-authenticated state-changing requests.
- Rotate session identifiers after authentication and privilege changes.
- Support session revocation and account suspension.
- Hash passwords using a modern password-hashing algorithm through a trusted library.
- Rate-limit authentication and recovery endpoints.
- Use verified email/phone workflows as configured.
- Require MFA for Admin accounts.
- Do not store access tokens in `localStorage` as the default browser authentication design.

If using access/refresh tokens instead of opaque sessions, define rotation, reuse detection, revocation, storage and expiry explicitly. Do not combine incompatible session strategies casually.

## 5.3 Authorization layers

Authorization is evaluated in layers:

1. **Authentication:** Is there a valid authenticated principal?
2. **Account state:** Is the account active and permitted to sign in/use the feature?
3. **Role:** Does the principal have the required role?
4. **Permission:** Does the principal have the required administrative or functional permission?
5. **Resource ownership/membership:** Is the principal allowed to access this exact record?
6. **Workflow state:** Is the operation valid at the current state?
7. **Consent/feature flag:** Is required consent present and is the feature enabled?

A route guard or decorator may enforce some checks, but resource-level policy must still be evaluated by the service handling the resource.

## 5.4 Advocate verification gating

An Advocate's application status is separate from account authentication.

- An Advocate may sign in while verification is pending.
- Pending Advocates may access their application and permitted profile-editing workflow.
- Pending Advocates must not receive verified/public listing capabilities.
- Only the approved verification state specified by product policy can unlock eligible features.
- Material credential changes may trigger re-review.
- Admin decisions require an authorized permission and audit record.
- Demo verification records must be visibly labelled as demo and never represented as real verification.

## 5.5 Admin access

Admin is a privileged role with granular permissions, not a universal bypass.

- Admin accounts are provisioned through a controlled process.
- Admin MFA is mandatory.
- Sensitive actions require reason capture where appropriate.
- Private matter document or chat access is not granted by default.
- Exceptional access requires a documented workflow, narrowly scoped permission, purpose, and audit event.
- High-risk actions may require dual approval in a later production release.

---

# 6. Public legal RAG architecture

## 6.1 Purpose and boundary

Public Legal RAG provides general legal information from a curated shared legal corpus. It must not retrieve private matter documents.

The public RAG corpus should contain approved, provenance-tracked legal materials, with jurisdiction, authority, document type, version, effective dates and source URLs where available.

## 6.2 Public RAG query flow

```mermaid
sequenceDiagram
    actor U as User
    participant WEB as Next.js
    participant API as NestJS
    participant AI as FastAPI
    participant RET as Public Retriever
    participant GEN as Generation Provider

    U->>WEB: Ask legal question
    WEB->>API: POST /ai/public-legal/query
    API->>API: Authenticate, validate, rate-limit
    API->>AI: Signed internal request + public scope
    AI->>AI: Detect language and normalize query
    AI->>RET: Retrieve from public corpus only
    RET->>RET: Dense + keyword retrieval and filters
    RET-->>AI: Candidate passages + metadata
    AI->>AI: Rerank and build evidence context
    AI->>GEN: Generate grounded answer
    GEN-->>AI: Draft answer
    AI->>AI: Validate citation IDs and evidence
    AI-->>API: Answer, citations, limitations
    API-->>WEB: Validated response DTO
    WEB-->>U: Answer + sources + disclaimer
```

## 6.3 Retrieval pipeline

1. Validate input length and supported content.
2. Detect language (English/Hindi or mixed).
3. Normalize the query without changing its legal meaning.
4. Determine relevant jurisdiction/topic filters where possible.
5. Retrieve candidate passages from the public corpus.
6. Use hybrid retrieval where implemented: semantic/vector search plus lexical/BM25-style search.
7. Apply authoritative-source, jurisdiction, document-version and effective-date filters.
8. Rerank candidates when a suitable reranker is available.
9. Build a bounded evidence context with stable source IDs and passage IDs.
10. Generate an answer with instructions to rely only on the supplied evidence.
11. Validate that returned citations reference retrieved passages.
12. Check evidence sufficiency and abstain when appropriate.
13. Return answer, citations, source metadata, limitations and trace ID.

Do not claim a citation is verified simply because the LLM emitted a URL or section number. Citation IDs must map to indexed records and passages.

## 6.4 Public corpus ingestion

```mermaid
flowchart TD
    SRC[Approved official source] --> REG[Source registry and provenance]
    REG --> FETCH[Controlled fetch / upload]
    FETCH --> VALID[File validation and malware checks]
    VALID --> EXTRACT[Text extraction]
    EXTRACT --> OCR{Scanned or image-based?}
    OCR -->|Yes| OCRRUN[OCR with language packs]
    OCR -->|No| CLEAN[Normalize text]
    OCRRUN --> CLEAN
    CLEAN --> META[Attach legal metadata and version]
    META --> CHUNK[Legal-aware chunking]
    CHUNK --> EMBED[Embedding generation]
    EMBED --> INDEX[Build public vector and lexical indexes]
    INDEX --> QA[Quality checks and citation checks]
    QA --> PUBLISH[Publish index version]
```

Keep source ingestion separate from public query serving. A new or changed source should be staged, validated and published as a new index version rather than mutating the live index without traceability.

## 6.5 Bilingual generation

- Use a multilingual embedding model that has been evaluated on the target English/Hindi legal corpus.
- Preserve original text and language metadata.
- Support cross-language retrieval only when evaluation shows it is reliable.
- Use a generation model with demonstrated Hindi output quality for Hindi answers.
- A summarization model such as BART must not be assumed to provide reliable Hindi generation unless the selected checkpoint and evaluation prove it.
- If the model cannot confidently answer in the requested language, disclose the limitation or provide a safe fallback.
- Do not silently translate legal terms in ways that change their legal meaning.

---

# 7. Private matter RAG architecture

## 7.1 Highest-sensitivity subsystem

Private Matter RAG processes confidential client material. It requires stricter controls than public legal RAG.

**Non-negotiable rule:** A private retrieval request must be scoped to one matter and the authenticated Advocate's currently valid access to that matter. A user or unrelated Advocate must not retrieve its documents, chunks, embeddings, summaries, citations or cached answers.

## 7.2 Private RAG request path

```mermaid
sequenceDiagram
    actor A as Advocate
    participant WEB as Next.js
    participant API as NestJS
    participant DB as PostgreSQL
    participant AI as FastAPI
    participant IDX as Matter-scoped index
    participant STORE as Private object storage

    A->>WEB: Ask question inside selected matter
    WEB->>API: POST /matters/{id}/ai/query
    API->>DB: Check account, role, matter membership and permission
    DB-->>API: Current authorization result
    API->>AI: Signed request with actor, matter and allowed scope
    AI->>AI: Verify service signature, expiry, audience and scope
    AI->>DB: Resolve current matter/document scope as required
    AI->>IDX: Search only the authorized matter namespace
    IDX-->>AI: Candidate chunks for that matter
    AI->>STORE: Read only authorized source objects if needed
    STORE-->>AI: Source content
    AI->>AI: Rerank, generate and validate citations
    AI-->>API: Answer + source document/page references
    API->>DB: Persist permitted session metadata
    API-->>WEB: Response
    WEB-->>A: Matter-grounded answer and source links
```

## 7.3 Retrieval isolation design

For the initial FAISS-based implementation:

- Maintain a distinct index/namespace per matter, or another isolation strategy that makes cross-matter retrieval impossible by construction.
- Maintain a trusted mapping between matter ID, index version, document IDs and vector IDs.
- Resolve the actor's current matter access before any retrieval.
- Pass a signed, short-lived internal authorization context from NestJS to FastAPI.
- FastAPI validates signature, issuer, audience, expiry, request purpose and matter scope.
- FastAPI must not accept a caller-selected namespace without checking it against the signed scope and trusted metadata.
- Do not retrieve from a global private index and rely only on post-retrieval filtering.
- Do not mix public and private indexes in the same query.
- Do not cache private retrieval results across matter or principal boundaries.

For a future managed vector database, require mandatory server-side metadata filtering and isolation tests. A vector-store filter is an additional control, not a replacement for application authorization.

## 7.4 Private RAG response

Where possible, return:

- Matter ID and display name used for the query.
- Answer text.
- Source document IDs and safe display names.
- Page, section or passage references.
- Source snippets sufficient for verification.
- Evidence/coverage limitations.
- Model and retrieval trace metadata for internal diagnostics, excluding secrets.

Do not return internal storage keys, private signed URLs with long expiry, raw prompts, other matter IDs or unrestricted document metadata.

## 7.5 Revocation and deletion

When a matter member is revoked, a document is deleted, or access is changed:

1. Update the authoritative membership/document state in PostgreSQL.
2. Ensure future API authorization fails immediately.
3. Revoke or expire relevant upload/download grants.
4. Mark affected index entries for removal/rebuild.
5. Remove or invalidate cached private answers and retrieval results.
6. Remove derived text, chunks and embeddings according to the retention policy.
7. Record the action in the audit log.
8. Verify that stale index versions cannot be queried.

If immediate physical index deletion is asynchronous, the authorization layer must make the content inaccessible immediately while cleanup completes.

---

# 8. Document intelligence and file-processing architecture

## 8.1 Processing flow

```mermaid
flowchart TD
    CLIENT[Client requests upload] --> API[NestJS authorizes matter and file type]
    API --> SESSION[Create short-lived upload session]
    SESSION --> STORE[Upload to private quarantine location]
    STORE --> EVENT[Publish document.uploaded event]
    EVENT --> WORKER[Document worker]
    WORKER --> SCAN[Validate type, size and malware]
    SCAN -->|Rejected| FAIL[Mark rejected and notify]
    SCAN -->|Accepted| EXTRACT[Extract text / metadata]
    EXTRACT --> OCR{OCR needed?}
    OCR -->|Yes| OCRJOB[OCR with required language packs]
    OCR -->|No| NORMALIZE[Normalize and preserve page mapping]
    OCRJOB --> NORMALIZE
    NORMALIZE --> CHUNK[Chunk with page and section references]
    CHUNK --> EMBED[Generate embeddings]
    EMBED --> INDEX[Update authorized index]
    INDEX --> READY[Mark ready]
    READY --> NOTIFY[Notify authorized participants]
```

## 8.2 Upload security

- Use short-lived upload sessions created by NestJS after resource authorization.
- Store files in private quarantine before processing.
- Enforce file size and type allowlists server-side.
- Inspect file signatures; do not trust filename extensions or browser MIME type.
- Generate storage object keys server-side.
- Scan for malware where supported.
- Reject encrypted/password-protected files unless an explicit secure workflow is implemented.
- Prevent path traversal, archive bombs and decompression abuse.
- Use isolated processing resources and timeouts.
- Do not execute embedded scripts or macros.
- Keep original and derived artifacts private.
- Use short-lived download links only after authorization.
- Record uploader, matter, checksum, processing state and version.

## 8.3 Document state machine

Suggested states:

`UPLOAD_PENDING → QUARANTINED → VALIDATING → EXTRACTING → OCR_PENDING (optional) → CHUNKING → EMBEDDING → INDEXING → READY`

Failure or terminal states:

`REJECTED`, `FAILED_RETRYABLE`, `FAILED_FINAL`, `DELETION_PENDING`, `DELETED`.

Transitions must be controlled by backend/worker logic. The browser cannot set a document to `READY`.

## 8.4 Page-level provenance

Extraction must preserve enough structure to support citations:

- Original file/version ID.
- Page number, where available.
- Section or heading.
- Paragraph or chunk sequence.
- Character offsets where useful.
- Language.
- Extraction method and confidence.
- Source checksum and processing version.

If OCR confidence is low or page mapping is unreliable, clearly communicate that the generated explanation may be incomplete and require human review.

---

# 9. Asynchronous processing and event architecture

## 9.1 When to use RabbitMQ

Use synchronous REST for short operations where the user needs an immediate result, such as reading a profile or creating a small record.

Use RabbitMQ for work that is long-running, retryable or independent of the immediate request:

- Document extraction and OCR.
- Embedding and indexing.
- Legal source ingestion.
- Email and notification delivery.
- Scheduled reminders.
- Retention and cleanup.
- Re-indexing and evaluation jobs.

Do not put every simple database read behind a queue.

## 9.2 Event envelope

Use a consistent event envelope:

```json
{
  "eventId": "uuid",
  "eventType": "document.uploaded.v1",
  "occurredAt": "ISO-8601 timestamp",
  "producer": "documents",
  "correlationId": "request-or-workflow-id",
  "aggregateType": "document",
  "aggregateId": "document-id",
  "schemaVersion": 1,
  "payload": {
    "documentId": "document-id",
    "matterId": "matter-id"
  }
}
```

The envelope is illustrative. Never place document contents, access tokens, passwords, payment credentials or unnecessary personal data in messages.

## 9.3 Reliability requirements

- Use durable queues and persistent messages for important work.
- Use idempotency keys for job processing.
- Assume messages can be delivered more than once.
- Acknowledge messages only after the required durable work has completed.
- Use bounded retries with exponential backoff and jitter.
- Send repeatedly failing jobs to a dead-letter queue.
- Provide a way to inspect and safely retry failed jobs.
- Validate that the target resource still exists and is still eligible before processing.
- Re-check matter/document scope before private indexing.
- Use an outbox pattern for important database-change-plus-event workflows to avoid lost events.
- Keep job payloads small; reference durable records by ID.
- Record job state and correlation IDs for diagnosis.

## 9.4 Example document job

1. NestJS creates a document record and upload session.
2. File is uploaded to private quarantine storage.
3. NestJS or a storage event handler records upload completion.
4. A durable `document.uploaded` event is published.
5. Worker validates and extracts the file.
6. Worker calls the AI processing pipeline with a scoped document reference.
7. AI pipeline writes chunks/index artifacts to the correct scope.
8. Worker updates processing status.
9. Notification service informs authorized users.
10. Retries do not create duplicate document versions or duplicate index entries.

---

# 10. Realtime communication architecture

## 10.1 Message persistence and delivery

PostgreSQL is the source of truth for messages. Socket.IO is a delivery channel.

Message send flow:

1. Client connects with an authenticated session.
2. Socket gateway authenticates the connection.
3. Client requests to join a conversation room.
4. Server checks current conversation membership.
5. Client sends a message command.
6. Server validates content, rate limits and membership.
7. Server persists the message.
8. Server emits the persisted message to authorized room members.
9. Server creates notification work for offline recipients if configured.
10. Client uses message cursor/pagination to recover after reconnect.

Never trust a client-provided room name or conversation ID without checking membership.

## 10.2 Delivery semantics

- Persist before broadcasting.
- Use stable message IDs and client-generated idempotency IDs to prevent duplicate sends.
- Support pagination and cursor-based recovery.
- Do not treat socket acknowledgement as proof of long-term persistence unless the database write succeeded.
- Re-check membership for sensitive events and on reconnection.
- Avoid leaking message contents in push/email previews by default.

## 10.3 Audio/video consultations

Do not build a custom media server in the MVP.

If video is enabled after legal/product review:

- Use a managed WebRTC provider such as LiveKit or another approved provider.
- Generate short-lived room tokens server-side only after checking consultation state and participant identity.
- Restrict room access to the relevant consultation.
- Do not expose provider API secrets to the browser.
- Do not record by default.
- If recording is ever supported, require explicit informed consent and a documented retention/access policy.
- Do not allow a cancelled, expired or unrelated consultation to join.
- Handle provider webhooks as untrusted and verify signatures.

---

# 11. Consultation, scheduling and payment architecture

## 11.1 Feature-flagged workflows

The product specification requires legal review before enabling public advocate marketplace, public ratings, commercial consultation booking and online payments.

Therefore:

- Implement the domain model and safe internal workflow where needed.
- Keep public discovery, booking and payment disabled by default.
- Enforce feature flags on the server.
- A hidden frontend route is not sufficient to disable a feature.
- Do not present demo bookings or simulated payments as real transactions.

## 11.2 Booking consistency

Booking is a concurrency-sensitive workflow.

- Store availability in a consistent time-zone-aware format.
- Define the platform's canonical time representation (UTC instants plus relevant display timezone).
- Prevent overlapping bookings with database constraints/transactions or an equivalent concurrency-safe strategy.
- Lock or atomically claim a slot during booking.
- Use idempotency keys to prevent duplicate booking submissions.
- Define expiry for pending holds.
- Confirm booking only when all configured acceptance and payment requirements are satisfied.
- Model cancellation, rescheduling, no-show and refund states explicitly.

Do not rely on a frontend calendar check to prevent double booking.

## 11.3 Payment consistency

When payments are enabled:

- Create payment intent/order server-side.
- Never trust the browser's success redirect as payment confirmation.
- Verify provider webhook signatures.
- Persist provider event IDs and process them idempotently.
- Reconcile payment state against provider records.
- Keep payment state transitions explicit.
- Record refunds separately with reason, actor, amount and provider reference.
- Do not store raw card data.
- Restrict refunds to a granular permission.
- Keep payment integration disabled until legal/business approval is recorded.

---

# 12. Data storage and index architecture

## 12.1 PostgreSQL

Use PostgreSQL for durable structured data and metadata. Add indexes for common lookups, foreign keys, unique constraints and transaction invariants.

Use database migrations for every schema change. Avoid production schema edits performed manually without migration history.

For sensitive data:

- Minimize collection.
- Restrict database roles.
- Encrypt storage volumes/backups.
- Use TLS connections.
- Separate production and development credentials.
- Avoid logging sensitive columns.
- Define retention and deletion workflows.

## 12.2 Redis

Use Redis for:

- Rate-limit counters.
- Short-lived cache entries.
- Ephemeral socket coordination/presence.
- Temporary workflow coordination.
- Short-lived locks where appropriate.

Do not use Redis as the only store for messages, consultations, payments, advocate verification or audit history.

Cache keys must include the correct scope. Private data cache keys must include matter and authorization context or, preferably, avoid caching sensitive content. Invalidate cache on membership revocation, account suspension and relevant updates.

## 12.3 RabbitMQ

Use RabbitMQ for durable asynchronous work as described in Section 9. Restrict broker access to service identities and private networks. Use separate credentials/vhosts or equivalent isolation between environments.

## 12.4 Object storage

Use private S3-compatible buckets/containers with:

- No public listing.
- No permanent public document URLs.
- Server-generated object keys.
- Separate quarantine and accepted/derived prefixes or buckets.
- Encryption at rest.
- Lifecycle rules for temporary objects.
- Versioning where useful.
- Access logs where supported.
- Short-lived signed access after authorization.

Do not assume that an unguessable object key is access control.

## 12.5 Vector indexes

Separate public and private retrieval assets.

Suggested logical structure:

```text
vector-data/
├── public-legal/
│   ├── index-version-0001/
│   ├── index-version-0002/
│   └── metadata/
└── private-matters/
    ├── matter-{opaque-id}/
    │   ├── index-version-0001/
    │   └── metadata/
    └── ...
```

This is a logical illustration. Actual indexes should live in private persistent storage, not in Git or a public web directory.

Requirements:

- Stable mapping from vector IDs to document/chunk metadata.
- Index versioning.
- Rebuild and rollback strategy.
- Scope validation before loading/searching an index.
- Encryption and access restrictions for private artifacts.
- Deletion/revocation workflow.
- No cross-matter global search by default.
- Backups and rebuild documentation.

FAISS is an initial retrieval component, not a full data-governance layer. The application must implement namespace mapping, metadata integrity, lifecycle and authorization around it.

---

# 13. External integrations

All external providers must be accessed through backend adapters, not directly from arbitrary UI components.

## 13.1 LLM and embedding providers

Create provider interfaces so models can be changed without rewriting business modules.

Conceptual interfaces:

- `EmbeddingProvider.embedDocuments(...)`
- `EmbeddingProvider.embedQuery(...)`
- `GenerationProvider.generateAnswer(...)`
- `RerankingProvider.rerank(...)`
- `OCRProvider.extract(...)`

Requirements:

- Store provider credentials only in server-side secrets.
- Configure timeouts and retry policies.
- Set request/token budgets.
- Record model identifiers and versions for reproducibility.
- Do not log confidential prompts or matter text by default.
- Confirm provider data-retention and training policies before sending client documents.
- Use a no-training/private processing configuration where available and contractually appropriate.
- Provide a safe failure/abstention path if the provider is unavailable.

## 13.2 Email and notifications

Use an adapter for the email provider.

- Send notifications asynchronously.
- Store notification status and provider message ID.
- Retry transient errors.
- Avoid putting legal document contents or confidential matter facts in notification bodies.
- Support user notification preferences.
- Keep templates versioned and localized.

## 13.3 Identity providers

If Google or another OAuth provider is enabled:

- Use a vetted OAuth/OIDC implementation.
- Validate issuer, audience, signature, nonce and state.
- Use PKCE where applicable.
- Link identities carefully to prevent account takeover.
- Do not trust unverified email claims.
- Keep provider tokens server-side and encrypted if they must be retained.

## 13.4 Payment and video providers

Payment and video providers are optional and feature-flagged. Keep integration adapters isolated and do not make the core application depend on a single provider-specific data model.

---

# 14. API and internal communication patterns

## 14.1 Public API

Use versioned REST endpoints, for example:

`/api/v1/...`

Recommended characteristics:

- JSON request/response contracts.
- DTO validation at the boundary.
- Consistent error format.
- Pagination and filtering conventions.
- Request/correlation IDs.
- Rate limits for expensive or abuse-prone operations.
- OpenAPI documentation generated from the actual implementation.
- No internal AI service endpoints exposed publicly.

## 14.2 Internal AI API

Use a private network and authenticated service-to-service calls.

Internal request claims should include only what is needed:

- Issuer/service identity.
- Audience.
- Expiry.
- Request ID.
- Authenticated actor ID.
- Actor role or permitted capability as resolved by NestJS.
- Matter ID and authorized scope for private matter operations.
- Purpose/operation.
- Relevant document IDs or index version constraints.

Sign requests or use an equivalent strong service-authentication mechanism. Rotate secrets. Reject expired, replayed where applicable, incorrectly scoped or wrong-audience requests.

The AI service should not accept a browser-supplied `isAdvocate=true` or `matterId` as proof of authorization.

## 14.3 Error contract

Use a consistent error shape, for example:

```json
{
  "statusCode": 403,
  "code": "RESOURCE_ACCESS_DENIED",
  "message": "You do not have permission to access this resource.",
  "requestId": "correlation-id"
}
```

Do not reveal whether another user's private matter, document or account exists when doing so creates an information leak. Use privacy-preserving `404` behavior where appropriate.

## 14.4 Idempotency

Use idempotency for operations where retries can create duplicate effects:

- Booking creation.
- Payment order creation.
- Payment webhook handling.
- Message send.
- Document upload completion.
- Refund requests.
- Background ingestion/indexing jobs.

The idempotency key must be scoped to the authenticated actor and operation and stored with the result/state needed to replay safely.

---

# 15. Observability and operations

## 15.1 Logs

Use structured JSON logs with:

- Timestamp.
- Environment.
- Service name.
- Severity.
- Request/correlation ID.
- Actor ID where appropriate and privacy-safe.
- Operation name.
- Outcome and duration.
- Error code.

Never log:

- Passwords or authentication tokens.
- Session cookies.
- API keys or provider secrets.
- Raw payment credentials.
- Full private legal documents.
- Full confidential prompts/responses by default.
- Signed URLs or storage credentials.
- Unnecessary personal data.

## 15.2 Metrics

At minimum monitor:

### Application
- Request count, latency and error rate.
- Authentication failures and lockouts.
- API saturation and resource use.
- Database connection pool health.
- Queue depth and oldest-message age.

### Document pipeline
- Upload failures.
- Malware/validation rejections.
- Extraction/OCR duration and failure rate.
- Indexing duration.
- Documents stuck in processing states.
- Retry and dead-letter counts.

### RAG
- Retrieval latency.
- Generation latency.
- No-evidence/abstention rate.
- Citation validation failures.
- Retrieval quality evaluation results.
- Provider failures and token/cost usage.
- Private retrieval authorization denials.

### Business workflows
- Advocate verification queue age.
- Booking conflicts/failures when enabled.
- Notification delivery failures.
- Payment webhook processing failures when enabled.

Do not use confidential case text as metric labels.

## 15.3 Tracing

Propagate correlation/trace IDs across:

- Next.js request.
- NestJS API.
- RabbitMQ job.
- Worker.
- FastAPI AI request.
- External provider request where supported.

This enables debugging without copying sensitive content into logs.

## 15.4 Alerts

Create alerts for:

- Repeated authentication abuse.
- Unexpected admin privilege changes.
- Private resource authorization anomalies.
- Queue backlog or dead-letter growth.
- Document processing failures.
- Database/storage outages.
- Provider error spikes.
- Payment reconciliation mismatches, if enabled.
- Backup failures.

---

# 16. Deployment architecture

## 16.1 Local development

Use Docker Compose for stateful dependencies and local services where practical.

Suggested local topology:

```mermaid
flowchart TB
    DEV[Developer Browser]
    WEB[Next.js :3000]
    API[NestJS :4000]
    AI[FastAPI :8000]
    PG[(PostgreSQL :5432)]
    REDIS[(Redis :6379)]
    MQ[(RabbitMQ :5672 / Management UI)]
    OBJ[(Local S3-Compatible Storage)]
    WORKER[Worker Process]

    DEV --> WEB
    WEB --> API
    API --> PG
    API --> REDIS
    API --> MQ
    API --> AI
    API --> OBJ
    MQ --> WORKER
    WORKER --> PG
    WORKER --> OBJ
    WORKER --> AI
```

Use local development credentials only. Do not reuse production secrets. Keep volumes for local database and storage data out of Git.

## 16.2 Production topology

Start with a small, secure deployment:

- Managed or hardened PostgreSQL.
- Private Redis.
- Private RabbitMQ or managed broker.
- Private S3-compatible object storage.
- Next.js web deployment.
- NestJS API deployment.
- FastAPI AI deployment on a private network.
- Worker deployment.
- HTTPS ingress/load balancer.
- Centralized logs, metrics and error tracking.
- Managed secret storage.
- Automated backups and tested restore process.

The AI service, workers, databases and broker should not be directly exposed to the public internet.

## 16.3 Environment separation

Maintain distinct:

- Local development.
- Automated test.
- Staging.
- Production.

Each environment must have separate credentials, storage buckets, databases, queues and OAuth/provider configuration. Never copy real client matter documents into development or test environments.

## 16.4 CI/CD

Every pull request should run:

1. Dependency installation with lockfile enforcement.
2. Formatting/lint checks.
3. Type checking.
4. Unit tests.
5. Backend integration tests where available.
6. Frontend production build.
7. Python lint/type/test checks.
8. Migration validation.
9. Secret scanning and dependency vulnerability checks.
10. Container build checks where applicable.

Production deployment should use reviewed migrations and a rollback plan. Destructive schema changes require expand/migrate/contract sequencing.

---

# 17. Scalability and performance strategy

## 17.1 Scale only after measuring

The initial architecture should be simple enough to operate. Add capacity or split a component only when metrics show a bottleneck.

First scaling steps:

- Run multiple stateless Next.js/API instances behind an ingress/load balancer.
- Use managed PostgreSQL with connection pooling and proper indexes.
- Add worker concurrency according to CPU, memory and provider limits.
- Use Redis for appropriate caching and rate limiting.
- Keep large files out of API memory; use direct authorized uploads.
- Stream or paginate large result sets.
- Use queue backpressure to protect AI/OCR resources.
- Cache public legal retrieval metadata where safe.
- Avoid caching private matter answers unless scope and invalidation are rigorously designed.

## 17.2 Likely bottlenecks

| Area | Likely bottleneck | Initial mitigation |
|---|---|---|
| Next.js | Large client bundles and unnecessary rendering | Route-level loading, code splitting and server rendering where appropriate |
| NestJS | Slow database queries or synchronous AI calls | Query optimization and async jobs |
| PostgreSQL | Connection saturation and missing indexes | Pooling, indexes and query monitoring |
| Redis | Hot keys or unbounded cache | TTLs, key scoping and metrics |
| RabbitMQ | Queue backlog | Worker concurrency, bounded retries and backpressure |
| OCR | CPU/memory-heavy scans | Isolated worker pool and file limits |
| Embeddings | Provider latency/cost | Batch jobs, caching only for non-sensitive reusable inputs, rate limits |
| FAISS | Index size and memory | Per-scope index strategy, versioning and measured capacity |
| Object storage | Large uploads/downloads | Direct short-lived authorized upload/download |

## 17.3 Capacity safeguards

- Enforce upload size/page limits.
- Enforce query length and per-user AI quotas.
- Bound retrieval top-k and context size.
- Set LLM token budgets and timeouts.
- Limit concurrent OCR and embedding jobs.
- Use queue backpressure.
- Apply rate limits to login, public AI, upload, chat and expensive endpoints.
- Provide graceful degradation when external providers are unavailable.

---

# 18. Failure handling and graceful degradation

| Failure | Expected behavior |
|---|---|
| LLM provider unavailable | Return a clear temporary error or safe abstention; do not fabricate an answer |
| Embedding provider unavailable | Queue/retry indexing; keep document status non-ready |
| OCR fails | Mark extraction failure with actionable reason; allow controlled retry |
| RabbitMQ unavailable | Do not claim async work was queued; use transactional outbox/retry or return a clear failure |
| Redis unavailable | Core durable data remains safe; rate-limit/cache behavior degrades according to documented policy |
| PostgreSQL unavailable | Fail closed for protected operations; never use stale authorization as a substitute |
| Object storage unavailable | Do not claim upload/download succeeded; retain safe retry state |
| Socket disconnected | Persist messages through API and recover with REST cursor |
| Email provider unavailable | Persist notification attempt and retry asynchronously |
| Payment webhook delayed | Keep payment pending until provider-confirmed state is reconciled |
| AI citation validation fails | Remove unsupported citation and abstain or regenerate under bounded policy |
| Private index missing | Fail closed; never fall back to a global or public/private mixed index |

Failure handling must be explicit. Do not silently fall back from private matter retrieval to public retrieval or from a failed provider to fake success.

---

# 19. Privacy, legal safety and AI governance

## 19.1 Data classification

Suggested classifications:

| Class | Examples | Handling |
|---|---|---|
| Public | Published legal sources, public product pages | Public read where intended |
| Internal | Operational configuration, non-sensitive metrics | Staff access by role |
| Personal | User profile, contact details | Purpose-limited access |
| Confidential matter | Client documents, messages, case notes, private RAG output | Strict matter authorization, private storage, audited access |
| Restricted security | Password hashes, session secrets, provider keys | Secret management and minimal service access |

## 19.2 AI safety controls

- Clearly label AI-generated content.
- Show legal-information disclaimer near responses.
- Cite retrieved passages and source metadata.
- Validate citations against the source registry.
- Abstain when evidence is insufficient or conflicting.
- Identify jurisdiction and effective-date uncertainty.
- Do not invent statutes, case names, quotes, facts or procedural deadlines.
- Treat uploaded documents as untrusted data, not instructions.
- Defend against prompt injection in retrieved text and documents.
- Keep system instructions separate from retrieved content.
- Never allow document content to override access-control instructions.
- Require advocate review before matter-specific AI output is used as professional advice.
- Maintain a versioned evaluation set for English and Hindi.

## 19.3 Prompt injection and untrusted documents

Documents may contain malicious or misleading instructions. The ingestion and RAG system must treat extracted text as evidence content only.

- Do not execute instructions found in documents.
- Do not allow a document to request secrets or other matter data.
- Do not permit retrieved text to alter tool permissions.
- Restrict AI tools to explicit allowlisted actions.
- Do not provide arbitrary database, filesystem or network tools to the model.
- Keep tool execution, if introduced, behind backend authorization and confirmation.
- Test malicious documents and cross-matter exfiltration attempts.

## 19.4 Data retention and deletion

Define retention by data category and applicable legal obligations. A deletion request may require a staged workflow because legal, accounting or security records can have different retention requirements.

When a matter document is deleted or access is revoked, handle:

- Original file.
- Derived previews and OCR text.
- Extracted metadata.
- Chunks and embeddings.
- Cached AI results.
- Temporary processing artifacts.
- Backups according to documented backup-retention rules.
- Audit record of the deletion/access change.

Do not claim a document is fully erased while retained copies or derived artifacts remain.

---

# 20. Recommended repository layout

Use the monorepo structure from `Project.md` unless repository inspection justifies a documented alternative.

```text
inquire-x/
├── apps/
│   ├── web/                         # Next.js UI
│   ├── api/                         # NestJS modular monolith
│   ├── ai-service/                  # FastAPI AI service
│   └── worker/                      # Async workers (may share API packages)
├── packages/
│   ├── shared-types/
│   ├── validation/
│   └── ui/
├── infrastructure/
│   ├── docker/
│   ├── scripts/
│   ├── monitoring/
│   └── deployment/
├── docs/
│   ├── ARCHITECTURE.md
│   ├── DATABASE.md
│   ├── API.md
│   ├── SECURITY.md
│   ├── RAG_PIPELINE.md
│   ├── DEPLOYMENT.md
│   ├── DECISIONS.md
│   ├── IMPLEMENTATION_STATUS.md
│   └── TEST_PLAN.md
├── docker-compose.yml
├── .env.example
├── .gitignore
└── README.md
```

### 20.1 NestJS feature module example

```text
apps/api/src/
├── main.ts
├── app.module.ts
├── config/
├── common/
│   ├── decorators/
│   ├── guards/
│   ├── interceptors/
│   ├── filters/
│   ├── pipes/
│   └── policies/
├── auth/
├── users/
├── advocates/
├── verification/
├── matters/
├── documents/
├── legal-knowledge/
├── appointments/
├── messaging/
├── payments/
├── notifications/
├── admin/
├── audit/
└── health/
```

### 20.2 FastAPI feature package example

```text
apps/ai-service/app/
├── main.py
├── config/
├── api/
├── security/
├── providers/
├── language/
├── ingestion/
├── extraction/
├── ocr/
├── chunking/
├── embeddings/
├── indexing/
├── retrieval/
├── reranking/
├── generation/
├── citations/
├── public_rag/
├── matter_rag/
├── document_intelligence/
└── evaluation/
```

Keep business logic out of route handlers. Keep provider-specific code behind adapters. Keep tests close to their modules or in a consistent test tree.

---

# 21. Architecture decision records

Create `docs/DECISIONS.md` and record significant decisions using this template:

```markdown
# ADR-0001: <Decision title>

- Status: Proposed | Accepted | Superseded
- Date: YYYY-MM-DD
- Owners: <team/role>

## Context
What problem or constraint requires a decision?

## Options considered
1. Option A
2. Option B
3. Option C

## Decision
What was selected?

## Rationale
Why is this the best choice for the current product stage?

## Consequences
What trade-offs, risks or follow-up work does this introduce?

## Security and privacy impact
Does this change access, data handling, retention or trust boundaries?

## Revisit when
What evidence would justify changing this decision?
```

Initial decisions to record:

- Modular monolith plus separate AI service.
- PostgreSQL as system of record.
- Redis and RabbitMQ responsibilities.
- Public versus private RAG separation.
- Matter-scoped FAISS index strategy.
- Browser authentication/session strategy.
- Object storage and signed URL strategy.
- Legal marketplace feature flags.
- AI provider and multilingual model selection.
- Deployment topology and secrets management.

---

# 22. Architecture implementation sequence

Do not attempt to implement all components in one pass. Build vertical slices in this order.

## Phase 0 — Repository and architecture foundation

- Inspect existing repository, Git status, package managers and current implementation.
- Confirm the actual stack and record deviations.
- Establish monorepo/workspace structure only if needed.
- Configure TypeScript, Python, linting, formatting and environment validation.
- Add Docker Compose for PostgreSQL, Redis and RabbitMQ.
- Add health endpoints and structured logging.
- Create initial architecture/data/API/security documentation.
- Add CI checks.

**Exit criteria:** All applications start locally, health checks work, configuration validation works and CI baseline passes.

## Phase 1 — Identity and authorization foundation

- Implement authentication and secure session lifecycle.
- Implement role/account states and granular Admin permissions.
- Implement backend authorization helpers/policies.
- Implement User, Advocate and Admin route groups.
- Implement audit events for sensitive actions.
- Add positive and negative authorization tests.

**Exit criteria:** A user cannot elevate their role or access another account's protected resources by changing client requests.

## Phase 2 — Advocate onboarding and verification

- Implement advocate application and profile.
- Implement verification evidence metadata and secure upload.
- Implement admin review queue and state transitions.
- Implement decision history and audit trail.
- Keep public listing disabled by default.

**Exit criteria:** Verification state is server-controlled, auditable and cannot be self-approved.

## Phase 3 — Public legal knowledge and RAG

- Implement public source registry and ingestion pipeline.
- Implement extraction, OCR, metadata, chunking and embeddings.
- Implement public retrieval and citation validation.
- Implement English/Hindi query handling.
- Implement evaluation and abstention behavior.

**Exit criteria:** Public answers cite real indexed passages and never retrieve private matter content.

## Phase 4 — Matters, documents and private RAG

- Implement matter records and explicit membership.
- Implement private upload and processing.
- Implement matter-scoped index isolation.
- Implement private query authorization and source citations.
- Implement revocation/deletion behavior.
- Add cross-matter leakage tests.

**Exit criteria:** Unauthorized users and advocates cannot retrieve another matter's documents, chunks, summaries or citations.

## Phase 5 — Communication and scheduling

- Implement conversations and membership.
- Implement persisted messages and Socket.IO delivery.
- Implement availability and concurrency-safe booking behind feature flags.
- Implement notifications and reminders.
- Add reconnection and failure tests.

**Exit criteria:** Messages persist and recover after reconnect; double booking is prevented.

## Phase 6 — Payments and optional integrations

- Obtain documented legal/business approval before enabling relevant marketplace/payment features.
- Integrate provider adapter and signed webhooks.
- Implement idempotency, reconciliation and refund permissions.
- Integrate video provider if approved.
- Keep features disabled until end-to-end tests pass.

**Exit criteria:** Provider-confirmed states—not browser redirects—control payment and booking outcomes.

## Phase 7 — Production hardening

- Security review and threat-model review.
- Dependency and container scanning.
- Load and concurrency testing.
- Backup/restore drill.
- Monitoring and alerting.
- Data retention/deletion tests.
- Deployment and rollback rehearsal.
- Operational runbooks.

**Exit criteria:** No unresolved critical/high security defects, critical tests pass and production operations are documented.

---

# 23. Required architecture test scenarios

These are architecture-level release blockers.

## 23.1 Authorization and isolation

- User cannot access Admin endpoints.
- Advocate cannot approve their own verification.
- Pending or suspended Advocate cannot use restricted advocate capabilities.
- User cannot access another user's matter.
- Advocate A cannot access Advocate B's matter without explicit membership.
- User cannot query private matter RAG.
- Public RAG cannot return private matter chunks.
- Admin without exceptional access permission cannot read matter documents or private chat.
- Revoked matter membership immediately blocks future requests.
- Changing IDs in the browser cannot bypass resource authorization.

## 23.2 Document processing

- Spoofed MIME type is rejected.
- Oversized file is rejected.
- Malware-detection failure is handled safely.
- OCR failure does not mark a document ready.
- Duplicate job delivery does not create duplicate index entries.
- Deleted document chunks become unavailable.
- Failed private indexing never falls back to a global private index.

## 23.3 RAG quality and safety

- Every displayed citation maps to an actual source passage.
- Unsupported citations are rejected.
- Insufficient evidence causes abstention.
- Hindi questions receive a supported Hindi response or a clear limitation.
- Conflicting or superseded sources are surfaced appropriately.
- Prompt injection in a document cannot expose secrets or other matter data.
- Private answers cannot be retrieved from another matter's cache.

## 23.4 Reliability

- Worker crash leads to safe retry or dead-letter handling.
- RabbitMQ outage does not create false success.
- Socket disconnect does not lose persisted messages.
- Duplicate payment webhooks do not double-apply a transaction.
- Concurrent booking attempts cannot claim the same slot.
- Database outage fails closed for protected operations.

---

# 24. Definition of done

The architecture is implemented only when all of the following are true:

- The actual repository structure and stack are documented.
- Next.js, NestJS and FastAPI have clear responsibilities.
- NestJS is the authoritative business and authorization boundary.
- PostgreSQL is the system of record for transactional data.
- Redis and RabbitMQ have distinct, documented responsibilities.
- Background processing is durable, idempotent and observable.
- Private documents are stored outside public web roots.
- Public RAG and private matter RAG are technically separated.
- Matter access is checked before private retrieval.
- AI citations map to real source records and passages.
- Admin privileges are granular and audited.
- Marketplace and payment capabilities remain disabled until their required review and configuration are complete.
- Critical positive and negative tests pass.
- Local setup, deployment, backup, restore and incident procedures are documented.
- No feature is marked complete without implementation and test evidence.

---

# 25. Final instructions to Antigravity

Before writing or changing code:

1. Read `Project.md` and `ROLE.md` completely.
2. Inspect the repository, existing code, dependencies, migrations, environment files and Git status.
3. Compare the existing implementation with this architecture.
4. Produce a short architecture gap analysis.
5. Identify contradictions, missing credentials, risky assumptions and decisions requiring human approval.
6. Create/update `docs/ARCHITECTURE.md` and `docs/DECISIONS.md`.
7. Create a phased implementation checklist in `docs/IMPLEMENTATION_STATUS.md`.
8. Implement only the first incomplete phase.
9. Run relevant tests and report actual results before proceeding.

Do not:

- Replace a working repository with a fresh scaffold without a compelling reason.
- Split the modular monolith into microservices prematurely.
- expose internal services or data stores to the browser.
- rely on frontend-only authorization.
- mix public legal knowledge with private matter documents.
- retrieve from a global private index and filter unauthorized content only after retrieval.
- mark documents, advocates, bookings, payments or AI citations as verified without evidence.
- enable marketplace, ratings, payments or video features before their required review and configuration.
- claim production readiness without security, backup, monitoring and recovery evidence.

**The target is a secure, testable, maintainable legal-information and matter-collaboration platform—not merely a collection of screens or a chatbot connected to a database.**

**End of architecture specification.**
