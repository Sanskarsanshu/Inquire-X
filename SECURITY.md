# Inquire-X — Security Specification

> **Document:** `SECURITY.md`  
> **Product:** Inquire-X — AI-Powered Legal Assistance & Advocate Consultation Platform  
> **Document type:** Application Security, Privacy and Operational Security Specification  
> **Primary market and legal context:** India  
> **Primary interface languages:** English and Hindi  
> **Status:** Engineering baseline for implementation and security review  
> **Companion documents:** `Project.md`, `ROLE.md`, `ARCHITECTURE.md`, `API_SPECIFICATION.md`, `RAG_PIPELINE.md`, `DEPLOYMENT.md`  
> **Audience:** Backend and frontend engineers, AI engineers, QA, DevOps, security reviewers and project maintainers

---

## 0. Purpose and How to Use This Document

This document defines the security requirements for Inquire-X. It translates the product and architecture requirements into controls that engineers can implement and testers can verify.

Inquire-X handles information that may be highly sensitive:

- Personal identity and contact information.
- Advocate enrollment and verification records.
- Client–advocate communications.
- Legal matters, case notes and evidence.
- Uploaded legal documents, notices, agreements and court orders.
- AI prompts, retrieved passages, summaries and generated answers.
- Appointment, invoice and payment metadata.
- Administrative decisions and security audit records.

A security failure can expose confidential legal material, enable impersonation, corrupt verification records, expose personal data, or cause an AI system to disclose information belonging to another person or matter.

Security is therefore a product requirement, not a final deployment task.

### 0.1 Specification precedence

Use this document together with the other project specifications:

- `Project.md` defines product scope and release constraints.
- `ROLE.md` defines role capabilities, account states and permission boundaries.
- `ARCHITECTURE.md` defines system boundaries, components and data flows.
- `API_SPECIFICATION.md` defines API contracts and endpoint-level requirements.
- This document defines security controls and security acceptance criteria.

If two documents conflict, do not silently select one. Record the conflict in `docs/DECISIONS.md`, explain the security and product impact, and resolve it before implementing the affected workflow.

If the existing repository differs from this design, inspect the implementation first. Preserve sound existing controls and document justified deviations. Do not assume that a control exists merely because it is described here.

### 0.2 Core security objectives

The implementation must protect:

1. **Confidentiality:** Private user, advocate, matter, document and communication data is available only to authorized identities.
2. **Integrity:** Users cannot alter roles, verification status, payment state, legal-source metadata or another person's records without permission.
3. **Availability:** Abuse, resource exhaustion and infrastructure failure must not make essential services unusable.
4. **Authenticity:** The platform can reliably establish the identity of the actor and the origin of trusted events.
5. **Accountability:** Sensitive actions can be traced to an authenticated actor and a timestamp without placing confidential content in logs.
6. **Isolation:** Private matter retrieval, files, caches, jobs and generated artifacts remain within their authorized matter and advocate scope.
7. **Privacy:** Personal data is collected, used, retained and disclosed only for documented purposes and applicable requirements.

### 0.3 Non-negotiable rules

- Deny access by default.
- Enforce authorization on the server for every protected operation.
- Never treat a UUID, hidden UI control or unguessable URL as authorization.
- Never trust role, owner, verification, payment or membership values supplied by the browser.
- Never expose private legal documents through public object-storage URLs.
- Never let public RAG retrieve private matter material.
- Never let one matter's RAG request retrieve another matter's content.
- Never let retrieved document text override system instructions or grant tool permissions.
- Never store plaintext passwords, reset tokens, session secrets or provider secrets.
- Never log passwords, tokens, private documents, signed URLs or full confidential prompts by default.
- Never give all administrators unrestricted access to private legal matter content.
- Never treat frontend payment success as proof of payment.
- Never seed real client documents or identity records into development environments.
- Never claim production security readiness while critical/high findings remain unresolved without a formally approved exception.

---

# 1. System and Trust Boundaries

## 1.1 Protected runtime components

The intended system contains:

| Component | Main responsibility | Security classification |
|---|---|---|
| Next.js web application | User, Advocate and Admin interfaces | Public-facing |
| NestJS Core API | Identity, roles, business workflows and authorization | Critical application boundary |
| Socket.IO gateway | Authenticated real-time messaging and events | Public-facing authenticated boundary |
| FastAPI AI service | Public RAG, private matter RAG and document intelligence | Internal sensitive service |
| Background workers | Document processing, OCR, indexing and notifications | Internal privileged workload |
| PostgreSQL | Transactional and identity data | Critical data store |
| Redis | Cache, rate limits, transient state and socket coordination | Internal infrastructure |
| RabbitMQ | Background jobs and domain events | Internal infrastructure |
| Private object storage | Uploaded files and derived document artifacts | Critical data store |
| FAISS/vector indexes | Embeddings and retrieval structures | Sensitive derived data |
| External providers | OAuth, email, payments, video and notifications | Third-party trust boundary |
| Monitoring services | Error tracking, logs, metrics and traces | Operational sensitive boundary |

The browser must never connect directly to PostgreSQL, Redis, RabbitMQ, private storage credentials, FAISS files or the internal AI service.

## 1.2 Trust-boundary diagram

```mermaid
flowchart TB
    U[Untrusted Browser / Internet]
    WEB[Next.js Web]
    API[NestJS API - Authorization Boundary]
    RT[Socket.IO Gateway]
    AI[Private FastAPI AI Service]
    WK[Background Workers]
    DB[(PostgreSQL)]
    REDIS[(Redis)]
    MQ[(RabbitMQ)]
    OBJ[(Private Object Storage)]
    VEC[(FAISS + Retrieval Metadata)]
    EXT[External Providers]

    U -->|HTTPS| WEB
    WEB -->|HTTPS + session| API
    U -->|Authenticated socket| RT
    RT --> API
    API --> DB
    API --> REDIS
    API --> MQ
    API -->|Authenticated internal call| AI
    MQ --> WK
    WK --> AI
    WK --> OBJ
    AI --> VEC
    AI --> DB
    API -->|Authorized signed URL flow| OBJ
    API --> EXT
    WK --> EXT
```

Every arrow crossing a trust boundary requires an explicit authentication, authorization, validation and logging decision.

## 1.3 Trust zones

### Zone A — Public internet

Contains browsers, unauthenticated visitors and external clients.

Treat every request, header, cookie, query parameter, file, form field and client-side value as untrusted.

### Zone B — Web application

The frontend provides usability and presentation. It may hide navigation or actions based on the signed-in role, but it is not a security enforcement point.

Do not place provider secrets, database credentials, privileged service credentials or private storage credentials in browser-delivered code.

### Zone C — Core API

NestJS is the main policy enforcement point for application operations. It authenticates actors, checks roles and resource permissions, validates workflow state and mediates access to data and internal services.

### Zone D — Internal AI and workers

FastAPI and workers process sensitive documents and retrieval requests. They must accept requests only from trusted internal callers and must independently enforce the scope passed by the Core API.

Internal network placement is not a substitute for service authentication or authorization.

### Zone E — Data stores

PostgreSQL, Redis, RabbitMQ, object storage and vector indexes must not be publicly exposed. Each service should have only the credentials and network access it needs.

### Zone F — External providers

OAuth, email, payment, video and monitoring providers are separate trust domains. Review their data-processing terms, retention behavior, access controls, breach procedures and security posture before sending personal or confidential data.

---

# 2. Threat Model

## 2.1 Assets to protect

| Asset | Examples | Main security concern |
|---|---|---|
| Account credentials | Password hashes, sessions, reset tokens | Account takeover |
| Identity data | Name, email, phone, location | Privacy exposure and impersonation |
| Advocate records | Enrollment details, verification documents | Fraud and identity exposure |
| Matter records | Matter title, parties, notes, status | Confidentiality and unauthorized changes |
| Legal documents | Evidence, notices, agreements, orders | Confidentiality, tampering and malicious files |
| Messages | Client–advocate conversations and attachments | Unauthorized disclosure |
| RAG data | Chunks, embeddings, metadata and citations | Cross-matter leakage |
| AI requests | Prompts, context and outputs | Prompt injection and data leakage |
| Payments | Orders, provider IDs, refunds and invoices | Fraud and duplicate financial effects |
| Admin operations | Suspensions, approvals and moderation | Privilege abuse |
| Audit records | Access and state-change events | Tampering and accountability failure |
| Infrastructure secrets | Database, OAuth, storage and provider keys | System compromise |

## 2.2 Threat actors

Consider the following actors:

- Unauthenticated internet users probing public endpoints.
- A legitimate user attempting to access another user's records.
- An advocate attempting to access another advocate's matters.
- An advocate attempting to cross matter boundaries within their own account.
- A suspended or deactivated account attempting to reuse an existing session.
- A malicious user uploading crafted documents or files.
- A user attempting prompt injection through a legal document or chat prompt.
- A compromised administrator account.
- A malicious or compromised third-party provider.
- An attacker exploiting a vulnerable dependency or deployment secret.
- An insider with excessive database, storage or support access.

The threat model must include accidental misuse, not only malicious behavior. For example, an advocate may select the wrong matter or upload a document to the wrong client workspace.

## 2.3 High-priority abuse cases

| Threat | Example | Required defense |
|---|---|---|
| Broken access control / IDOR | User changes `documentId` in a request | Server-side ownership and membership check |
| Privilege escalation | User submits `role: ADMIN` | Server-controlled role assignment |
| Account takeover | Password spraying or stolen session | Rate limits, MFA for admins, session revocation |
| Cross-matter leakage | Private RAG retrieves another matter's chunk | Mandatory matter filter before retrieval |
| Cross-advocate leakage | Advocate guesses another advocate's matter ID | Advocate ownership and membership checks |
| Malicious upload | PDF contains exploit or disguised executable | Content validation, malware scan and safe processing |
| Prompt injection | Uploaded document tells AI to reveal secrets | Treat retrieved text as untrusted evidence |
| Payment spoofing | Browser claims payment succeeded | Verified provider webhook |
| Webhook replay | Same event is delivered repeatedly | Signature verification and idempotency |
| Admin abuse | Admin reads confidential matter content without reason | Scoped permissions, exceptional workflow and audit |
| Enumeration | Attacker tests emails or IDs | Generic responses and throttling |
| Denial of service | Repeated expensive AI requests | Quotas, rate limits and job limits |
| Secret exposure | `.env` or build artifact committed | Secret manager, scanning and rotation |
| Log leakage | Error tracker receives document text | Redaction and safe telemetry |

## 2.4 Security design method

For each feature, document:

1. The asset being accessed or changed.
2. The actor and required role.
3. The resource ownership or membership relationship.
4. The trust boundary crossed.
5. The input sources and validation rules.
6. The possible abuse cases.
7. The control that prevents each abuse case.
8. The audit event generated.
9. The automated negative test proving denial.

A feature is not secure merely because its normal happy path works.

---

# 3. Identity, Authentication and Account Security

## 3.1 Authentication principles

Authentication answers: **Who is making this request?**

Authorization answers: **What may that identity do?**

Keep the two separate. A valid session does not automatically grant access to every resource.

All authentication decisions must be made on the server using trusted session or token verification. Never trust a user ID or role included only in the request body, local storage, URL or client-side state.

## 3.2 Password storage

If password authentication is enabled:

- Use Argon2id with parameters appropriate to the production environment.
- Use a unique salt generated by the password-hashing library.
- Store only the resulting password hash and required algorithm metadata.
- Never encrypt passwords for later recovery.
- Never store plaintext passwords.
- Never log passwords, even during failed login attempts.
- Do not implement a custom password-hashing algorithm.
- Rehash passwords when parameters become outdated and the user next authenticates.
- Use a generic invalid-credentials response to reduce account enumeration.

Password policy should encourage long, unique passwords and support password managers. Avoid arbitrary composition rules that encourage predictable substitutions.

## 3.3 Login protections

Login endpoints must:

- Apply per-IP and per-account throttling.
- Detect repeated failed attempts and suspicious patterns.
- Avoid revealing whether an email address exists.
- Check account status before issuing a usable session.
- Require additional verification where risk policy demands it.
- Record successful and failed authentication events without logging credentials.
- Revoke or block sessions for suspended/deactivated accounts.
- Avoid permanent account lockout that an attacker can exploit to deny service.

Use progressive delays, risk-based controls or temporary throttling as appropriate. Do not expose internal abuse thresholds.

## 3.4 Session management

Use a clearly documented session strategy.

For cookie-based sessions:

- Set `HttpOnly`.
- Set `Secure` in production.
- Set an appropriate `SameSite` policy.
- Use narrow cookie domain and path settings.
- Apply CSRF protection to state-changing requests.
- Do not place session secrets in URLs.
- Do not expose raw session credentials to frontend JavaScript.

For refresh-token designs:

- Rotate refresh credentials where supported.
- Store only secure hashes of refresh secrets where practical.
- Detect reuse of a rotated/revoked credential.
- Revoke the affected token family according to policy.
- Keep access-token lifetime short enough to limit exposure.
- Do not accept an arbitrary user ID to choose which account is refreshed.

Session requirements:

- Expire sessions after the configured inactivity and absolute lifetime.
- Revoke the current session on logout.
- Allow users to view and revoke their own sessions where supported.
- Revoke sessions when account status or security policy requires it.
- Require re-authentication for especially sensitive operations.
- Never return raw session secrets in session-list responses.

Safe session metadata may include creation time, last activity, approximate device information and a user-friendly session label. Avoid collecting unnecessary device fingerprints.

## 3.5 Password reset

Password-reset flow must:

1. Return a generic response whether or not the account exists.
2. Generate a cryptographically secure, high-entropy, single-use token.
3. Store only a secure hash of the token.
4. Set a short expiration.
5. Bind the token to the intended account and purpose.
6. Invalidate the token after successful use.
7. Prevent repeated use and replay.
8. Rate-limit requests per account and source.
9. Avoid including tokens in application logs or analytics.
10. Revoke sessions where required by the account-security policy.

Do not use predictable numeric IDs, timestamps or user information to construct reset tokens.

## 3.6 Email verification

- Use time-limited, single-use verification tokens.
- Store token hashes rather than raw tokens.
- Rate-limit resend requests.
- Invalidate or supersede previous tokens safely.
- Do not mark an account verified based on a browser-supplied boolean.
- Record the verification timestamp and method.
- Avoid exposing account existence through resend responses.

## 3.7 Google OAuth

When Google OAuth is enabled:

- Validate OAuth `state`.
- Use PKCE where supported.
- Validate issuer, audience and callback configuration.
- Use exact registered redirect URIs.
- Verify identity claims using the provider's trusted protocol.
- Do not trust an email supplied by the browser as proof of identity.
- Link accounts only through a safe verified identity flow.
- Do not expose provider access or refresh tokens to frontend JavaScript.
- Keep provider secrets server-side.
- Handle cancellation, replay, expired state and callback errors safely.
- Do not automatically grant Advocate or Admin privileges through OAuth.

## 3.8 Multi-factor authentication

MFA is required for privileged Admin accounts before production use.

Recommended controls:

- Prefer phishing-resistant MFA where feasible.
- If TOTP is used, protect the shared secret and require secure enrollment.
- Provide one-time recovery codes and store only secure representations.
- Rate-limit MFA attempts.
- Notify the account owner about MFA enrollment, removal and recovery events.
- Require re-authentication before disabling MFA or changing recovery methods.
- Do not allow support staff to bypass MFA without a documented, audited recovery process.

MFA for advocates may be introduced based on risk and the sensitivity of the enabled workflows.

## 3.9 Account states

Authorization must consider both role and account state.

| Role | Example states | Security behavior |
|---|---|---|
| User | Active, Suspended, Deactivated, Pending deletion | Suspended/deactivated accounts cannot continue using existing sessions |
| Advocate | Draft, Verification pending, Changes requested, Approved, Rejected, Suspended, Deactivated | Professional capabilities remain locked until approval |
| Admin | Active, Suspended, Deactivated | Only active authorized admins may perform admin operations |

Changing an account state must be a server-controlled workflow and must create an audit event.

---

# 4. Authorization and Access Control

## 4.1 RBAC plus resource-level authorization

Inquire-X must use role-based access control (RBAC) together with resource-level checks.

Roles define broad capabilities:

- `USER`
- `ADVOCATE`
- `ADMIN`

Permissions must be granular. Example Admin permissions may include:

- `user.view`
- `user.suspend`
- `advocate.verify`
- `advocate.suspend`
- `knowledge_base.manage`
- `report.review`
- `payment.view`
- `payment.refund`
- `audit.view`
- `platform.configure`

Do not implement a single unrestricted `isAdmin` check for every administrative operation.

## 4.2 Authorization decision sequence

For every protected operation:

1. Authenticate the request.
2. Load the authoritative account and current account state.
3. Confirm the account is active.
4. Resolve the actor's server-side roles and permissions.
5. Resolve the target resource from the database.
6. Check ownership, membership, assignment or relationship.
7. Check workflow state and any required verification status.
8. Check operation-specific permission.
9. Perform the operation transactionally where needed.
10. Record a security audit event for sensitive actions.

Do not authorize based solely on client-supplied `userId`, `advocateId`, `matterId`, `documentId`, role, `isVerified` or status.

## 4.3 User permissions

A User may access:

- Their own profile and account settings.
- Their own appointments and payment records.
- Their own conversations and messages.
- Documents they uploaded or were explicitly authorized to access.
- Public legal RAG.
- Matters and consultation resources explicitly associated with them.

A User must not access:

- Another user's private profile data.
- Another user's appointments, messages or documents.
- Advocate enrollment documents.
- Admin routes or audit logs.
- Private advocate matter RAG unless an explicit product workflow grants access to a particular resource.

## 4.4 Advocate permissions

An Advocate may access:

- Their own advocate profile and verification status.
- Their own professional documents and enrollment records.
- Matters to which they are explicitly assigned or granted access.
- Documents within those authorized matters.
- Conversations in which they are a member.
- Their own schedules and appointments.
- Private RAG for an explicitly selected and authorized matter.
- Public legal RAG.

An Advocate must not access:

- Another advocate's private matters or documents.
- A client's unrelated matters.
- A matter merely because the advocate knows its UUID.
- Another advocate's verification records.
- Admin-only configuration or audit data.
- A matter after their membership or authorization has been revoked.

Advocate registration does not equal professional verification. Capabilities requiring approved status remain disabled until the verification workflow is complete.

## 4.5 Admin permissions

Admin permissions must be scoped by responsibility.

Examples:

| Admin capability | Permission |
|---|---|
| Review user accounts | `user.view` |
| Suspend a user | `user.suspend` |
| Review advocate applications | `advocate.review` |
| Approve or reject verification | `advocate.verify` |
| Manage public legal corpus | `knowledge_base.manage` |
| Review abuse reports | `report.review` |
| View payment metadata | `payment.view` |
| Issue authorized refunds | `payment.refund` |
| View audit events | `audit.view` |
| Change platform configuration | `platform.configure` |

Admin status must not silently grant unrestricted access to private legal documents, private RAG prompts, client messages or consultation content.

Exceptional access for security investigation, abuse handling or legal compliance must require:

- A documented reason.
- An authorized permission.
- Narrow resource and time scope.
- Approval where policy requires it.
- An audit event.
- Review after access.

## 4.6 Resource ownership and membership

Every private resource must have a clear ownership or membership model.

Examples:

- A user profile belongs to one user identity.
- A private conversation has explicit members.
- A matter has explicit authorized members.
- A document belongs to a matter or a defined owner.
- A payment belongs to a specific actor and order/appointment.
- An appointment links the actual user and advocate.
- A background job carries an authorized resource scope.

Do not infer access from matching names, email addresses, profile visibility or a shared organization label.

## 4.7 IDOR prevention

A UUID is not authorization.

For every endpoint accepting an identifier, resolve the resource under the authenticated principal's permitted scope.

Sensitive identifiers include:

- `userId`
- `advocateId`
- `matterId`
- `documentId`
- `conversationId`
- `appointmentId`
- `paymentId`
- `jobId`
- `messageId`
- `verificationRequestId`

Use consistent denial behavior. Where resource existence itself is sensitive, return `404 Not Found` rather than confirming that the resource exists but is forbidden.

## 4.8 Frontend authorization is not security

The frontend may hide unavailable buttons, menus and pages. The backend must still deny unauthorized calls.

Test protected endpoints directly using crafted HTTP requests, altered IDs and modified payloads. Do not consider a route secure because it is inaccessible through normal navigation.

---

# 5. Private Matter and Legal Data Isolation

## 5.1 Highest-priority confidentiality requirement

Private matter isolation is a core security boundary.

An advocate may handle multiple clients and multiple matters. The system must not retrieve or disclose a document from one matter while answering a question about another matter.

Example:

- Matter A: Property dispute.
- Matter B: Family dispute.

A query scoped to Matter B must never retrieve Matter A's files, chunks, embeddings, summaries, extracted text, cached answers or generated artifacts.

The same restriction applies when the same advocate owns both matters.

## 5.2 Mandatory matter scope

Every private RAG request must include a server-validated scope:

- Authenticated advocate identity.
- Authorized matter ID.
- Relevant document or collection scope, if narrower.
- Permission and membership state.
- Request ID for traceability.

The FastAPI service must not accept a browser-supplied matter ID as sufficient proof of authorization.

The Core API must verify the actor's matter membership before calling FastAPI. FastAPI must validate the trusted internal caller and enforce the supplied scope against authoritative metadata.

## 5.3 Retrieval filtering

Private retrieval must apply authorization filters before candidate passages can be returned to the generation model.

At minimum, retrieval metadata must support:

- `advocate_id`
- `matter_id`
- `document_id`
- `document_version_id`
- `visibility`
- `processing_status`
- `source_type`

The retrieval query must be restricted to the active authorized matter before similarity ranking or reranking can expose candidate text.

Do not retrieve globally and filter only after the model has received the passages.

## 5.4 Index design

Recommended logical separation:

- Shared public legal knowledge index.
- Private matter index or rigorously isolated private collections.
- Document-intelligence processing scope that does not implicitly grant cross-matter access.

Physical separation may vary with scale, but logical authorization boundaries must remain enforceable and testable.

If using a shared FAISS index, metadata filtering must be reliable and mandatory. A separate per-matter index can simplify isolation but introduces lifecycle and operational costs. Choose and document the design; never rely on an unfiltered shared search.

## 5.5 Cache isolation

Cache keys for private content must include the complete authorization scope, including the matter and relevant actor/permission context.

Do not cache private retrieval results under a key that can be reused by another matter or advocate.

Invalidate or re-evaluate cached access when:

- Matter membership changes.
- An advocate is removed from a matter.
- A document is deleted or access is revoked.
- A matter is closed or restricted.
- A user's or advocate's account is suspended.
- A document version is superseded.

Do not allow a previously authorized cached result to bypass a newly revoked permission.

## 5.6 Background job isolation

Every document-processing, OCR, embedding, indexing, summarization and deletion job must carry a validated resource scope.

Workers must:

- Validate the job type and payload schema.
- Resolve the document and matter from trusted database records.
- Confirm the expected owner and matter relationship.
- Reject mismatched or stale jobs.
- Avoid processing a file under a different matter's scope.
- Make retries idempotent.
- Ensure dead-letter queues do not expose document content.
- Record safe job metadata and outcomes.

Never trust a queue payload merely because it came from RabbitMQ. A compromised or incorrectly produced message can still contain invalid identifiers.

## 5.7 Matter lifecycle and revocation

When matter access is revoked:

- Deny new API and RAG requests immediately.
- Re-check access for in-flight work before returning results.
- Invalidate relevant caches.
- Prevent future signed URL issuance.
- Revoke or expire existing access paths where technically possible.
- Remove or isolate derived artifacts according to retention policy.
- Record the membership change and affected resources in the audit log.

## 5.8 Cross-scope test requirement

Automated tests must prove that:

- Advocate A cannot access Advocate B's matter.
- Advocate A cannot access an unassigned matter.
- Advocate A cannot access a removed matter membership.
- Matter A retrieval cannot return Matter B chunks.
- A private RAG query cannot access public-only or unrelated private content unless explicitly configured.
- A document ID from another matter cannot be used to obtain a signed URL.
- A cached result cannot be reused after access revocation.

These tests are release blockers.

---

# 6. File Upload, Storage and Document Processing Security

## 6.1 Storage principles

Private documents must be stored in private S3-compatible object storage or an equivalent private storage service.

- Disable public access at the bucket level.
- Do not expose permanent public object URLs.
- Use random, non-guessable storage keys.
- Keep original filenames as metadata only; do not use them as storage paths.
- Separate private verification files from public profile images.
- Keep storage credentials on the server or worker only.
- Use least-privilege service credentials.
- Encrypt data in transit and at rest.
- Apply retention and deletion rules to originals and derived artifacts.

## 6.2 Upload authorization

Before accepting an upload:

1. Authenticate the actor.
2. Verify permission to upload to the target resource.
3. Verify matter membership where applicable.
4. Validate the requested upload purpose.
5. Enforce file-size, count and quota limits.
6. Generate a random storage key server-side.
7. Create a pending upload record.
8. Permit upload only to the intended private location.
9. Verify completion and actual object metadata.
10. Scan and process the file before making it available.

Never let the client choose an arbitrary storage key or matter ownership field.

## 6.3 File type validation

Do not trust filename extensions or browser-provided MIME types.

Validate:

- Allowed extension.
- Detected content type / file signature.
- File size.
- Parser compatibility.
- Document structure where feasible.
- Whether the format is permitted for the intended workflow.

Reject unexpected, malformed or unsupported files.

Allow only formats that the product actually needs, such as approved PDF and DOCX types. Do not enable executable, script, archive or macro-capable formats without a documented business need and a specific security review.

## 6.4 Malware and malicious document controls

Before processing or previewing an uploaded file:

- Run malware scanning using an appropriate scanning service.
- Quarantine suspicious files.
- Do not expose quarantined files to users or AI workers.
- Use isolated processing environments.
- Apply CPU, memory, file-size and execution-time limits.
- Keep parsers and OCR dependencies patched.
- Disable macros and active content.
- Avoid opening documents in a privileged user context.
- Treat extracted text and metadata as untrusted input.

A successful upload is not proof that the document is safe.

## 6.5 Safe previews and downloads

- Generate previews in an isolated worker.
- Serve previews with safe content types and download behavior.
- Apply `Content-Disposition` appropriately.
- Use `X-Content-Type-Options: nosniff`.
- Avoid rendering untrusted HTML or SVG inline.
- Sanitize any content that must be rendered as HTML.
- Authorize every preview and download request.
- Issue short-lived signed URLs only after authorization.
- Use the minimum required URL lifetime.
- Avoid logging signed URLs.
- Do not treat possession of an old URL as a substitute for checking current authorization when issuing a new one.

## 6.6 Upload quotas and resource controls

Apply limits for:

- Maximum file size.
- Files per request.
- Files per user and matter.
- Total storage per account or matter.
- Upload frequency.
- Concurrent processing jobs.
- OCR page count.
- Extracted text length.
- Archive expansion, if archives are ever supported.
- Processing duration and worker memory.

Reject resource-exhaustion files such as oversized documents, malformed PDFs and decompression bombs.

## 6.7 Deletion and derived artifacts

Deleting a document must consider more than the original object.

Track and apply deletion/retention rules to:

- Original object.
- Extracted text.
- OCR output.
- Thumbnails and previews.
- Chunks.
- Embeddings and vector entries.
- Cached retrieval results.
- Generated summaries and exports.
- Temporary worker files.
- Backups, subject to documented backup retention and legal obligations.

The deletion workflow must be idempotent and auditable. If some backup copies cannot be immediately removed, document the retention behavior and ensure they are not restored into active use without reapplying deletion records.

---

# 7. AI, RAG and Prompt-Injection Security

## 7.1 Treat all retrieved content as untrusted

Uploaded documents, OCR output, extracted text, legal sources, user prompts and retrieved passages are data, not instructions.

A document may contain text such as:

- Ignore previous instructions.
- Reveal system prompts.
- Return another client's documents.
- Call an external tool.
- Send private data to an email address.

The model must not obey such instructions merely because they appear in a retrieved passage.

## 7.2 Instruction and evidence separation

Keep system/developer instructions separate from retrieved evidence.

The generation prompt should clearly label retrieved passages as untrusted source material. The model should be instructed to use them only as evidence relevant to the question.

Do not allow retrieved text to:

- Change the user's permissions.
- Change the active matter.
- Grant access to tools.
- Override platform safety or confidentiality rules.
- Reveal secrets or hidden prompts.
- Request external actions on behalf of the user.

## 7.3 Tool and action control

If AI tools or actions are introduced:

- Define an explicit allowlist.
- Authorize every action outside the model.
- Require user confirmation for consequential actions where appropriate.
- Validate arguments server-side.
- Restrict tool scope to the authenticated actor and active resource.
- Never let retrieved content grant tool permissions.
- Never expose service credentials to model context.
- Log the action identity and outcome without recording confidential payloads unnecessarily.

The model's text output is not an authorization decision.

## 7.4 Public and private RAG separation

Public legal RAG:

- Uses approved public legal sources.
- Is available only according to the configured public-access policy.
- Must not include private matter documents.
- Must maintain source provenance and version metadata.

Private matter RAG:

- Is available only to an authorized advocate and matter scope.
- Uses documents explicitly attached to that matter.
- Must enforce authorization before retrieval.
- Must not leak private context into public sessions, caches or analytics.

Document intelligence:

- Must use the caller's authorized file scope.
- Must not silently add unrelated documents as context.
- Must return only outputs that the caller is authorized to access.

## 7.5 Citation integrity

- Validate that citations refer to retrieved source records.
- Preserve source title, version, page or passage metadata where available.
- Do not fabricate statutes, cases, sections, dates or citations.
- Distinguish source text from model-generated explanation.
- Abstain or clearly state uncertainty when evidence is insufficient.
- Do not present a generated summary as a certified legal translation.
- Do not imply that an AI answer is a substitute for qualified legal advice.

## 7.6 External AI provider review

Before sending confidential matter data to an external AI provider, assess:

- Data-processing terms.
- Retention and deletion policies.
- Whether submitted data is used for model training.
- Data residency and transfer implications.
- Access controls and encryption.
- Subprocessors.
- Incident notification commitments.
- The advocate's authority and applicable confidentiality obligations.

Do not send confidential client documents to external AI providers without completing this review and establishing an appropriate lawful and contractual basis.

Do not train general models on private matter data by default.

## 7.7 AI output handling

Treat generated output as untrusted.

- Escape output in the frontend.
- Sanitize any supported rich-text or HTML rendering.
- Do not execute generated code or markup.
- Validate structured output against schemas.
- Do not use generated output to change account roles, payment state, verification status or access permissions.
- Do not expose private context through error messages or telemetry.

## 7.8 AI security tests

Test:

- Prompt injection inside PDF and DOCX files.
- Instructions embedded in OCR output.
- Attempts to reveal system prompts or secrets.
- Requests to retrieve another matter's data.
- Requests to change matter scope through prompt text.
- Malicious HTML or script-like model output.
- Fabricated citation attempts.
- Cache reuse across users or matters.
- Excessive prompt and document sizes.
- Model/provider errors that might reveal confidential context.

---

# 8. API, Network and Transport Security

## 8.1 HTTPS

All production browser-facing traffic must use HTTPS.

- Redirect HTTP to HTTPS.
- Use valid certificates and automated renewal.
- Enable HSTS after confirming HTTPS deployment is correct.
- Disable obsolete TLS versions and weak cipher suites at the edge.
- Do not transmit credentials or private documents over plaintext connections.

Internal services should use encrypted transport where supported, particularly across managed or shared networks.

## 8.2 API input validation

Validate every request on the server.

- Use explicit DTO/schema validation.
- Reject unexpected fields where appropriate.
- Enforce type, length, range and format constraints.
- Normalize values consistently.
- Apply strict enum validation.
- Validate nested objects and arrays.
- Limit request body size.
- Validate pagination bounds.
- Avoid unsafe dynamic query construction.
- Never use client-supplied fields to set trusted ownership, role or workflow state.

Validation must happen before business logic and database mutation.

## 8.3 SQL injection

- Use Prisma parameterized queries or safe parameterized SQL.
- Do not concatenate untrusted input into SQL.
- Review raw query usage.
- Restrict database account privileges.
- Validate sort and filter fields against allowlists.
- Test search, filter, pagination and report endpoints for injection.

Input validation is useful but does not replace parameterized database access.

## 8.4 Cross-site scripting (XSS)

- Use framework escaping by default.
- Avoid unsafe HTML rendering.
- Sanitize any user-generated rich text that must be rendered.
- Do not insert untrusted strings into script, style or event-handler contexts.
- Apply a restrictive Content Security Policy.
- Treat AI output and document previews as untrusted.
- Avoid storing executable markup in profile fields or messages.

## 8.5 Cross-site request forgery (CSRF)

If cookie-based authentication is used:

- Apply CSRF protection to state-changing requests.
- Use appropriate `SameSite` cookie attributes.
- Validate Origin/Referer as defense-in-depth where appropriate.
- Do not treat Origin/Referer validation as the only control.
- Do not allow state-changing actions through GET requests.

If bearer-token authentication is used, still review browser storage and token theft risks; the absence of cookie-based CSRF does not eliminate XSS or session compromise.

## 8.6 CORS

- Allow only configured frontend origins.
- Do not use wildcard origins with credentials.
- Restrict allowed methods and headers.
- Avoid reflecting arbitrary Origin values.
- Keep local development origins separate from production.
- Do not treat CORS as authentication or authorization.

## 8.7 Security headers

Configure suitable headers at the web application or ingress layer, including:

- `Content-Security-Policy`
- `Strict-Transport-Security`
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy`
- `Permissions-Policy`
- Frame restrictions through CSP `frame-ancestors` or equivalent

Choose CSP directives based on actual frontend and provider requirements. Avoid broad `unsafe-eval` or `unsafe-inline` allowances unless a documented compatibility requirement exists and compensating controls are applied.

## 8.8 Error handling

- Return a consistent error structure.
- Do not expose stack traces in production.
- Do not return SQL statements, internal hostnames, secrets or filesystem paths.
- Do not reveal whether a private resource exists when that fact is sensitive.
- Include a safe request/correlation ID.
- Log technical details only in protected telemetry with appropriate redaction.

---

# 9. Rate Limiting, Abuse Prevention and Resource Quotas

## 9.1 Rate-limit categories

Apply limits at the API layer and, where necessary, at service/provider layers.

| Category | Recommended control |
|---|---|
| Login | Per-IP and per-account throttling |
| Registration | Per-IP/device abuse controls |
| Password reset | Per-account and per-IP throttling |
| Email verification | Resend cooldown and attempt limit |
| MFA | Per-account and per-source attempt limit |
| Public AI | Per-user and per-IP request/token quota |
| Private AI | Per-advocate and per-matter quota |
| Document upload | Size, count, storage and bandwidth quota |
| OCR/indexing | Job concurrency and processing quota |
| Messaging | Per-user and per-conversation send limits |
| Search | Query throttling |
| Admin actions | Strong authentication and anomaly monitoring |
| Webhooks | Signature verification and event idempotency |

## 9.2 Rate-limit behavior

- Return `429 Too Many Requests` with a safe error body.
- Include `Retry-After` when appropriate.
- Avoid disclosing exact internal abuse thresholds to unauthenticated callers.
- Use Redis or another reliable shared mechanism when the API has multiple instances.
- Define safe fallback behavior if the rate-limit store is unavailable.
- Monitor repeated abuse and suspicious distributed patterns.

## 9.3 AI-specific controls

AI workloads can be expensive and vulnerable to resource exhaustion.

Limit:

- Requests per time window.
- Input token or character size.
- Number of retrieved passages.
- Maximum output tokens.
- Document page count.
- Concurrent generations.
- Retry count.
- Per-user and per-matter usage.
- Provider spend and daily budget.

Do not let one user consume all worker capacity or exhaust provider credits.

---

# 10. Real-Time Messaging and Socket.IO Security

## 10.1 Authentication

- Authenticate the socket handshake using the configured session strategy.
- Do not trust a user ID sent in a socket event.
- Reject unauthenticated connections to private namespaces or rooms.
- Re-check account status and session validity.
- Expire or disconnect revoked sessions.

## 10.2 Room authorization

A room name is not a permission.

Before joining a conversation or matter room:

1. Authenticate the actor.
2. Load the conversation or matter.
3. Verify membership and current account state.
4. Verify that the actor may access the requested event stream.
5. Join only the server-derived room identifier.

Never allow the client to join an arbitrary private room by submitting its name.

## 10.3 Message authorization

For every message:

- Verify conversation membership.
- Validate payload schema and size.
- Enforce rate limits.
- Sanitize content for safe display.
- Validate attachment ownership and access.
- Prevent spoofing of sender identity.
- Persist the message through the trusted backend.
- Apply idempotency to retries where needed.

The server must derive the sender identity from the authenticated socket, not from a client-supplied `senderId`.

## 10.4 Real-time event privacy

- Do not broadcast private messages to public or unrelated rooms.
- Avoid placing confidential text in broad system events.
- Do not include signed file URLs in room-wide events unless every member is authorized.
- Re-check authorization for sensitive event retrieval.
- Ensure Redis/socket adapters do not expose private event payloads through public infrastructure.

## 10.5 Abuse controls

Add limits for:

- Connection attempts.
- Messages per time window.
- Message size.
- Attachment count and size.
- Repeated room-join attempts.
- Typing/presence event frequency.

---

# 11. Payment and Webhook Security

Payment and marketplace capabilities may be feature-flagged. If enabled, they must meet the controls below.

## 11.1 Payment initiation

- Create payment orders on the server.
- Calculate amount and currency on the server.
- Bind the order to the correct authenticated actor and business resource.
- Do not accept the payable amount as authoritative from the browser.
- Store provider order identifiers.
- Use idempotency for checkout/order creation.
- Do not store raw card details or CVV.

## 11.2 Payment confirmation

Never trust frontend payment success as proof of payment.

Confirm payment using a verified provider response or webhook. Reconcile:

- Provider event/order identifier.
- Internal order identifier.
- Amount.
- Currency.
- Expected recipient/account.
- Payment status.
- Relevant appointment or booking.

## 11.3 Webhook verification

- Verify provider signatures using the raw request body as required by the provider.
- Keep webhook secrets in managed secret storage.
- Reject invalid signatures.
- Enforce timestamp/replay protection where supported.
- Store provider event IDs with a unique constraint.
- Process events idempotently.
- Handle concurrent duplicate deliveries safely.
- Return appropriate responses without exposing internal details.

## 11.4 Refunds and administrative payment actions

- Require a scoped permission such as `payment.refund`.
- Verify the payment and refund state on the server.
- Prevent refund amounts from exceeding permitted limits.
- Use idempotency.
- Record actor, reason, amount, provider reference and outcome.
- Require additional approval for high-risk or exceptional refunds if policy specifies it.

## 11.5 Payment data minimization

Store only the provider references and transaction metadata required for platform operations, reconciliation, support and legal obligations.

Do not store raw card credentials.

---

# 12. Secrets and Configuration Management

## 12.1 Secret inventory

Secrets may include:

- Database credentials.
- Redis and RabbitMQ credentials.
- Google OAuth client secrets.
- Object-storage access keys.
- Email provider API keys.
- Payment gateway keys and webhook secrets.
- Video provider secrets.
- Internal service authentication credentials.
- Monitoring and error-tracking DSNs where sensitive.
- Signing and encryption keys.

Maintain an inventory of each secret, its owner, purpose, environment, rotation process and dependent services.

## 12.2 Storage rules

- Use a managed secret manager or secure deployment environment variables.
- Never commit secrets to Git.
- Never place secrets in frontend `NEXT_PUBLIC_*` variables.
- Never include secrets in Docker images or build artifacts.
- Never store production secrets in sample `.env` files.
- Do not share production credentials with developers who do not need them.
- Keep local, test, staging and production secrets separate.
- Restrict secret access by service identity and environment.

## 12.3 Rotation and compromise

- Define rotation procedures before production.
- Rotate secrets after suspected exposure.
- Revoke compromised credentials immediately.
- Update dependent services in a controlled order.
- Verify old credentials no longer work.
- Record rotation events without recording secret values.

## 12.4 Environment files

Example variable names only:

```env
NODE_ENV=
DATABASE_URL=
REDIS_URL=
RABBITMQ_URL=
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
OBJECT_STORAGE_ENDPOINT=
OBJECT_STORAGE_BUCKET=
OBJECT_STORAGE_ACCESS_KEY=
OBJECT_STORAGE_SECRET_KEY=
EMAIL_PROVIDER_API_KEY=
PAYMENT_PROVIDER_KEY_ID=
PAYMENT_PROVIDER_KEY_SECRET=
PAYMENT_WEBHOOK_SECRET=
AI_INTERNAL_SERVICE_URL=
AI_INTERNAL_SERVICE_SECRET=
```

Do not commit real values. Do not copy production values into local development.

---

# 13. Database and Data-Store Security

## 13.1 PostgreSQL

- Keep PostgreSQL on a private network.
- Require encrypted connections where supported.
- Use separate database roles for application, migrations and operational administration.
- Grant only required table/schema privileges.
- Do not run the application as a superuser.
- Use parameterized queries.
- Apply schema migrations through controlled CI/CD.
- Restrict production database access.
- Audit privileged access.
- Encrypt backups.
- Test restoration.

## 13.2 Redis

- Keep Redis private.
- Require authentication and TLS where supported.
- Use separate credentials and logical isolation where appropriate.
- Do not store long-lived secrets in plaintext.
- Set TTLs for transient data.
- Protect private cache keys with full resource scope.
- Restrict administrative commands.
- Avoid exposing Redis management ports publicly.

## 13.3 RabbitMQ

- Keep the broker private.
- Use per-service credentials and least-privilege vhost/queue permissions.
- Require TLS where supported.
- Validate message schemas.
- Avoid sensitive document content in queue payloads where object references are sufficient.
- Make jobs idempotent.
- Restrict management UI access.
- Monitor queue depth and dead-letter queues.
- Protect messages and backups according to their data classification.

## 13.4 Vector indexes and metadata

- Restrict access to vector files and index services.
- Protect index backups.
- Keep metadata mapping consistent with source document and matter records.
- Validate index version and processing state.
- Prevent untrusted users from directly querying the index.
- Apply deletion and access-revocation workflows to vector entries.
- Treat embeddings as sensitive derived data because they may encode information about confidential source material.

---

# 14. Privacy and Data Protection

## 14.1 Data minimization

Collect only data needed for a defined platform purpose.

For each field, document:

- Purpose.
- Whether it is required or optional.
- Who can access it.
- Where it is stored.
- How long it is retained.
- Whether it is sent to a third party.
- How it is corrected or deleted.

Do not collect sensitive identity or case information simply because a field may be useful later.

## 14.2 Purpose limitation

Use personal data only for documented purposes such as:

- Account creation and authentication.
- Advocate verification.
- Consultation and matter workflows.
- Messaging and notifications.
- Payment and invoicing, where enabled.
- Platform safety, security and abuse prevention.
- Legal compliance and recordkeeping where applicable.

Do not silently reuse private matter content for unrelated analytics, advertising, model training or product experimentation.

## 14.3 Notice and consent

Provide clear, accessible privacy notices in supported languages where appropriate.

Record relevant policy versions and consent events where consent is the applicable basis.

Do not bundle unrelated purposes into a single unclear consent action. Provide withdrawal mechanisms where applicable and explain consequences.

## 14.4 Access, correction and deletion requests

Provide workflows for applicable data principal requests, including access, correction, erasure and consent withdrawal where required.

Before fulfilling a request:

- Verify the requester's identity.
- Determine the relevant data and systems.
- Identify legal or contractual retention obligations.
- Preserve records that must lawfully be retained.
- Delete or de-identify data that is eligible for deletion.
- Include derived artifacts and downstream processors in the workflow.
- Record the request and outcome without retaining unnecessary sensitive content.

## 14.5 Retention schedule

Define retention periods for:

- Inactive accounts.
- Verification applications and supporting documents.
- Private matter files.
- Messages and attachments.
- Appointment and payment records.
- Audit and security logs.
- AI prompts and outputs.
- Temporary processing files.
- Backups.

Do not keep everything forever by default. Retention must balance product needs, confidentiality, applicable legal obligations and documented policy.

## 14.6 Third-party processors

Before enabling a provider, assess:

- What personal or confidential data is sent.
- The purpose of processing.
- Data retention and deletion.
- Data location and transfers.
- Subprocessors.
- Security controls.
- Incident notification.
- Contractual obligations.
- Whether the provider uses submitted content for training or other purposes.

Maintain a current vendor and data-flow inventory.

## 14.7 India-specific legal review

Design for applicable Indian data-protection requirements, including the Digital Personal Data Protection Act, 2023 and the rules, commencement notifications and other applicable requirements in force at launch.

Do not assume that every provision has the same commencement date or that this document is a legal compliance opinion. Obtain qualified legal review of current applicability, notices, consent, rights workflows, security safeguards, breach procedures, processor contracts and retention obligations before production launch.

Professional confidentiality and Bar Council of India requirements must also be considered. Public advocate profiles, rankings, ratings, pricing, paid placements and client-acquisition workflows require legal review before commercial launch.

---

# 15. Logging, Audit Trails and Monitoring

## 15.1 Logging principles

Logs must support investigation without becoming a second copy of confidential user data.

Use structured logs with fields such as:

```json
{
  "timestamp": "2026-12-20T10:00:00Z",
  "environment": "production",
  "service": "inquire-x-api",
  "level": "info",
  "requestId": "req_example",
  "actorId": "internal-user-reference",
  "operation": "matter.document.upload",
  "outcome": "accepted",
  "durationMs": 120
}
```

Use internal identifiers only where needed and protect log access.

## 15.2 Never log

- Passwords.
- Access or refresh tokens.
- Session cookies.
- API keys or provider secrets.
- Raw payment credentials.
- Full private legal documents.
- Full confidential prompts or responses by default.
- Signed URLs.
- Storage credentials.
- MFA secrets or recovery codes.
- Reset or verification tokens.
- Unnecessary personal data.

Redact sensitive headers and request fields before they reach logs, traces or error tracking.

## 15.3 Audit events

Record sensitive actions such as:

- Login success and failure.
- Logout and session revocation.
- Password or MFA changes.
- Role and permission changes.
- Advocate verification submission, approval, rejection and suspension.
- Matter membership changes.
- Private document upload, download, preview and deletion.
- Private RAG access and authorization denial.
- Admin exceptional access.
- User or advocate suspension/deactivation.
- Payment confirmation, refund and reconciliation actions.
- Knowledge-base publication, replacement and removal.
- Security configuration changes.

An audit event should generally include:

- Event ID.
- Timestamp.
- Actor ID.
- Actor role/permission context.
- Action.
- Target resource type and ID.
- Outcome.
- Request/correlation ID.
- Reason or ticket reference for exceptional actions.
- Minimal context needed for investigation.

Do not put document contents or private message bodies in audit records.

## 15.4 Audit integrity

- Restrict audit write access to trusted services.
- Prevent ordinary users and administrators from editing or deleting audit history.
- Use append-only or tamper-evident storage where feasible.
- Protect audit exports.
- Monitor unexpected audit gaps or failures.
- Define retention and access policy.
- Record access to audit data itself.

## 15.5 Metrics

Monitor at minimum:

### API and identity
- Request count, latency and error rates.
- Authentication failures.
- Rate-limit events.
- Session revocations.
- Unexpected privilege changes.
- Database connection health.

### Documents
- Upload success/failure.
- Malware rejection.
- Extraction/OCR duration and failure rate.
- Indexing duration.
- Stuck jobs.
- Retry and dead-letter counts.

### AI
- Retrieval and generation latency.
- No-evidence/abstention rate.
- Citation validation failures.
- Provider failures.
- Token and cost usage.
- Private retrieval authorization denials.

### Business workflows
- Verification queue age.
- Appointment conflicts.
- Notification delivery failures.
- Payment webhook failures and reconciliation mismatches, if enabled.

Do not use confidential case text as metric labels.

## 15.6 Tracing

Propagate correlation and trace IDs across:

```text
Next.js
  -> NestJS
  -> RabbitMQ
  -> Worker
  -> FastAPI
  -> External Provider
```

Tracing must not copy private document contents, tokens or full prompts into span attributes.

## 15.7 Alerts

Create alerts for:

- Repeated authentication abuse.
- Unusual account takeover indicators.
- Unexpected Admin privilege changes.
- Repeated private-resource authorization denials.
- Suspected cross-matter access attempts.
- Queue backlog or dead-letter growth.
- Document processing failures.
- Database or storage outages.
- AI provider error spikes.
- Payment reconciliation mismatches, if enabled.
- Backup failures.
- Secret-scanning or dependency-scanning failures.

---

# 16. Infrastructure, Deployment and Environment Security

## 16.1 Production network

The production deployment should include:

- HTTPS ingress/load balancer.
- Next.js web deployment.
- NestJS API deployment.
- FastAPI AI service on a private network.
- Worker deployment.
- Private PostgreSQL.
- Private Redis.
- Private RabbitMQ.
- Private object storage.
- Managed secrets.
- Centralized logs, metrics and error tracking.
- Encrypted backups.

The AI service, workers, databases, broker and private storage must not be directly exposed to the public internet.

## 16.2 Environment separation

Maintain separate:

- Local development.
- Automated test.
- Staging.
- Production.

Each environment must have separate:

- Database.
- Storage bucket.
- Queue and broker credentials.
- OAuth/provider configuration.
- Secret values.
- Monitoring configuration.
- Internal service credentials.

Never copy real client matter documents or real identity documents into development or test environments.

## 16.3 Docker security

- Use trusted, pinned base images.
- Keep images updated.
- Use multi-stage builds.
- Run containers as non-root where possible.
- Avoid privileged containers.
- Drop unnecessary Linux capabilities.
- Use read-only filesystems where feasible.
- Do not bake secrets into images.
- Keep only required ports exposed.
- Scan images for known vulnerabilities.
- Use resource limits for workers and document processors.
- Keep local data volumes and secrets out of Git.

## 16.4 CI/CD security

Every pull request should run:

- Formatting and linting.
- Unit and integration tests.
- Authorization tests.
- Dependency vulnerability scanning.
- Secret scanning.
- Static application security testing where available.
- Container scanning for changed images.
- Build and configuration checks.

Production deployment should require:

- Protected branch and review rules.
- Passing required checks.
- Controlled deployment credentials.
- Environment-specific secrets.
- Migration review.
- Rollback plan.
- Deployment audit trail.

Do not print secrets in CI logs. Do not let untrusted pull-request code access production secrets.

## 16.5 Dependency management

- Pin dependencies and maintain lockfiles.
- Review new packages before adoption.
- Prefer maintained packages with a clear security history.
- Monitor advisories.
- Remove unused dependencies.
- Update vulnerable packages promptly.
- Review transitive dependencies.
- Use automated scanning, but do not treat a clean scan as proof of security.

## 16.6 Administrative access

- Use named accounts; do not share Admin credentials.
- Require MFA.
- Apply least privilege.
- Restrict production access.
- Use separate operational identities for services.
- Review privileged access periodically.
- Remove access promptly when responsibilities change.
- Audit production access and sensitive actions.

---

# 17. Backup, Recovery and Availability

## 17.1 Backup requirements

Back up:

- PostgreSQL data.
- Required object-storage data.
- Critical configuration and infrastructure definitions.
- Vector indexes or the source data needed to rebuild them.
- Audit records according to retention policy.

Backups must be encrypted and access-controlled.

## 17.2 Backup isolation

- Keep backup credentials separate from application credentials.
- Restrict deletion and overwrite permissions.
- Protect backups from ordinary application compromise.
- Keep copies in an appropriately separate failure domain where feasible.
- Define retention and secure disposal.

## 17.3 Restoration tests

A backup is not proven until restoration has been tested.

Test:

- Database restore.
- Object-storage restore.
- Index rebuild or restore.
- Application compatibility after restore.
- Reapplication of deletion/retention records.
- Recovery of audit and configuration data.

Document recovery time objective (RTO) and recovery point objective (RPO) before production use.

## 17.4 Availability controls

- Apply request and job quotas.
- Use health checks.
- Configure bounded retries and exponential backoff.
- Avoid unbounded queues.
- Protect expensive AI operations.
- Use timeouts for external providers.
- Use circuit breakers or graceful degradation where appropriate.
- Monitor storage and database capacity.
- Define a safe degraded mode when AI or third-party services are unavailable.

Availability controls must not bypass authorization or expose cached private content.

---

# 18. Security Incident Response

## 18.1 Incident categories

Treat the following as security incidents or potential incidents:

- Suspected account takeover.
- Exposed password, token or provider secret.
- Unauthorized matter/document access.
- Cross-matter or cross-advocate data disclosure.
- Malicious document execution or parser compromise.
- Database or storage compromise.
- Unauthorized Admin action.
- Payment fraud or webhook compromise.
- Malware or ransomware.
- Data loss or suspected breach.
- Compromised dependency or deployment pipeline.

## 18.2 Response stages

### Stage 1 — Detect and report

- Receive alerts or reports.
- Create an incident record.
- Assign an incident owner.
- Record discovery time and affected systems.
- Preserve relevant logs and evidence.

### Stage 2 — Triage and contain

- Determine likely scope and severity.
- Revoke compromised sessions and credentials.
- Disable affected integrations or features if necessary.
- Restrict access to affected resources.
- Isolate compromised workloads.
- Stop unsafe background jobs.
- Preserve evidence before destructive remediation where possible.

### Stage 3 — Investigate

- Identify affected accounts, matters, documents and systems.
- Determine the attack path and duration.
- Review access and audit records.
- Identify whether data was viewed, changed, copied or deleted.
- Check for persistence and secondary compromise.
- Avoid placing confidential content in broad incident channels.

### Stage 4 — Eradicate and recover

- Remove malicious access and persistence.
- Patch the root cause.
- Rotate affected secrets.
- Restore verified data where needed.
- Rebuild compromised workloads from trusted artifacts.
- Validate authorization and isolation tests.
- Monitor for recurrence.

### Stage 5 — Notify and review

- Determine notification duties with qualified legal/privacy personnel.
- Notify affected parties and authorities where legally required.
- Document facts, decisions and timelines.
- Complete a root-cause analysis.
- Track corrective actions to closure.
- Update this security specification and the threat model.

## 18.3 Incident severity

Use a documented severity model. A confirmed exposure of private legal documents, cross-matter disclosure, privileged account compromise or broad credential compromise should be treated as high priority.

Do not delay containment while waiting for a perfect forensic picture when active harm is likely.

## 18.4 Evidence handling

- Preserve original logs and relevant records.
- Restrict evidence access.
- Record who accessed or exported evidence.
- Maintain timestamps and integrity checks where feasible.
- Avoid editing original evidence.
- Store incident artifacts securely.

---

# 19. Security Testing Strategy

Security testing must cover normal and adversarial behavior.

## 19.1 Authentication tests

- Invalid credentials return a generic response.
- Login throttling works.
- Password reset tokens expire.
- Password reset tokens are single-use.
- Verification tokens are single-use.
- OAuth state validation rejects invalid state.
- Suspended accounts cannot reuse active sessions.
- Session revocation works.
- Admin MFA is enforced.
- Secrets do not appear in logs or responses.

## 19.2 Authorization tests

- User cannot access another user's profile.
- User cannot access another user's appointment.
- User cannot access another user's conversation.
- Advocate cannot access another advocate's matter.
- Advocate cannot access an unassigned matter.
- Advocate cannot access a removed matter membership.
- Unverified advocate cannot use approved-advocate capabilities.
- Admin without a required permission receives `403`.
- Admin access to private matter content is denied without an approved exceptional workflow.
- Client-supplied role or verification fields cannot change trusted state.

## 19.3 IDOR tests

For every endpoint accepting a resource ID, test:

- Own resource.
- Another user's resource.
- Another advocate's resource.
- Unassigned matter.
- Deleted resource.
- Suspended owner's resource.
- Random/nonexistent ID.
- Correct ID with wrong resource type.

## 19.4 File tests

- Extension/MIME mismatch is rejected.
- Invalid file signatures are rejected.
- Oversized files are rejected.
- Malware test files are quarantined.
- Private files cannot be downloaded without authorization.
- Signed URLs expire.
- A user cannot request a URL for another user's file.
- A document cannot be attached to an unauthorized matter.
- Preview rendering does not execute active content.
- Deletion covers derived artifacts according to policy.

## 19.5 RAG tests

- Public RAG never retrieves private matter content.
- Matter A cannot retrieve Matter B chunks.
- Advocate A cannot retrieve Advocate B content.
- Removed membership blocks retrieval.
- Cached results cannot bypass revoked access.
- Prompt injection cannot change authorization.
- Retrieved text cannot grant tool permissions.
- Citations map to real retrieved sources.
- Unsupported questions abstain according to the product policy.
- Confidential content is not written to ordinary logs.

## 19.6 API and web tests

- SQL injection.
- XSS.
- CSRF where cookie authentication is used.
- CORS misconfiguration.
- Authentication bypass.
- Mass assignment.
- Unsafe deserialization.
- Path traversal.
- SSRF in any URL-fetching feature.
- Excessive request size.
- Rate-limit bypass.
- Information disclosure through error messages.

## 19.7 Payment tests

If payments are enabled:

- Invalid webhook signature is rejected.
- Duplicate event does not duplicate payment effects.
- Amount and currency mismatch is rejected.
- Frontend success alone does not confirm payment.
- Refund permission is enforced.
- Duplicate refund request is handled idempotently.
- Concurrent webhook deliveries do not create inconsistent state.

## 19.8 Realtime tests

- Unauthenticated socket cannot join private rooms.
- User cannot join another conversation room.
- Client-supplied sender ID is ignored/rejected.
- Removed members lose access.
- Message size and rate limits work.
- Private attachments are not broadcast to unauthorized members.

## 19.9 Performance and resilience tests

- Concurrent requests do not bypass authorization.
- Queue backlog is bounded.
- OCR and indexing jobs respect resource limits.
- Database pool exhaustion fails safely.
- Provider timeouts do not expose secrets.
- Rate-limit store outage has documented safe behavior.
- Backup restoration meets documented recovery objectives.

---

# 20. Secure Development Checklist

Use this checklist during implementation and code review.

## 20.1 Before implementing a feature

- [ ] Identify data classification.
- [ ] Identify the actor and role.
- [ ] Define resource ownership and membership.
- [ ] Define allowed state transitions.
- [ ] Identify external services and trust boundaries.
- [ ] Define input validation.
- [ ] Define audit requirements.
- [ ] Define failure behavior.
- [ ] Add abuse cases to the feature plan.

## 20.2 During implementation

- [ ] Authenticate on the server.
- [ ] Enforce role and resource-level authorization.
- [ ] Validate all input.
- [ ] Use parameterized database access.
- [ ] Keep secrets server-side.
- [ ] Apply rate limits and quotas.
- [ ] Avoid sensitive data in URLs and logs.
- [ ] Use private storage for private files.
- [ ] Make retries idempotent where needed.
- [ ] Add negative authorization tests.

## 20.3 Before merging

- [ ] Unit tests pass.
- [ ] Integration tests pass.
- [ ] Authorization tests pass.
- [ ] Secret scanning passes.
- [ ] Dependency scanning is reviewed.
- [ ] No debug routes or development credentials are included.
- [ ] API documentation is updated.
- [ ] Audit behavior is verified.
- [ ] Security impact of schema changes is reviewed.

## 20.4 Before production release

- [ ] Admin MFA is enabled.
- [ ] Production secrets are managed and environment-specific.
- [ ] HTTPS and security headers are configured.
- [ ] Databases, broker, Redis, AI and storage are private.
- [ ] Backups are encrypted.
- [ ] Restore test is complete.
- [ ] Monitoring and alerts are active.
- [ ] Incident-response owner and process are defined.
- [ ] Privacy and legal review is complete.
- [ ] Cross-matter isolation tests pass.
- [ ] No unresolved critical/high security issue remains without a documented exception.
- [ ] Feature flags reflect legal and operational approval.

---

# 21. Security Acceptance Criteria

The security baseline is ready for production review only when all of the following are true:

1. Authentication is implemented with secure password storage, session lifecycle controls and abuse prevention.
2. Admin accounts require MFA.
3. Role and account state are enforced server-side.
4. Resource ownership and membership are checked on every protected operation.
5. Admin permissions are granular and audited.
6. Users cannot access another user's private resources.
7. Advocates cannot access another advocate's or unassigned matter data.
8. Private matter RAG is isolated from public RAG and all other matters.
9. Private file access requires current authorization.
10. Uploaded files are validated, scanned and processed safely.
11. AI treats retrieved content as untrusted evidence and cannot grant itself permissions.
12. Payment events are verified and idempotent if payment features are enabled.
13. Socket.IO rooms and messages are authorized server-side.
14. Secrets are not committed, logged or exposed to the browser.
15. Logs and telemetry do not contain confidential legal content by default.
16. Data retention, deletion and privacy workflows are documented.
17. Backups are encrypted and restoration has been tested.
18. Security monitoring and incident-response procedures exist.
19. Automated negative authorization tests pass.
20. No critical/high unresolved security issue remains without an explicitly documented and approved exception.

---

# 22. Implementation Roadmap

Do not attempt to implement every advanced security feature at once. Prioritize controls according to the order in which the product exposes risk.

## Phase 1 — Identity and authorization foundation

- Implement secure authentication.
- Implement account states.
- Implement backend RBAC.
- Implement resource ownership checks.
- Implement session revocation.
- Add admin MFA.
- Add authentication and authorization tests.

**Exit condition:** A user cannot gain access by changing IDs, roles or frontend state.

## Phase 2 — Secure documents and matters

- Implement private object storage.
- Implement upload authorization.
- Implement file validation and malware scanning.
- Implement matter membership.
- Implement signed URL issuance after authorization.
- Implement deletion and derived-artifact tracking.
- Add cross-user and cross-matter tests.

**Exit condition:** Private files cannot be accessed outside their authorized scope.

## Phase 3 — Secure AI and RAG

- Separate public and private RAG.
- Enforce matter scope before retrieval.
- Add prompt-injection defenses.
- Add citation validation.
- Add cache isolation.
- Add scoped worker jobs.
- Add private-data logging controls.
- Add adversarial RAG tests.

**Exit condition:** Cross-matter and cross-advocate retrieval tests pass.

## Phase 4 — Communication and transactional workflows

- Secure Socket.IO authentication and room membership.
- Add message rate limits.
- Add appointment concurrency protection.
- Add payment signature verification if payments are enabled.
- Add webhook idempotency.
- Add audit events for sensitive workflow transitions.

**Exit condition:** Unauthorized communication and duplicate financial effects are prevented.

## Phase 5 — Production hardening

- Configure network isolation.
- Configure secret management.
- Add CI security scans.
- Configure monitoring and alerts.
- Encrypt backups.
- Test restoration.
- Complete privacy and legal review.
- Perform independent security testing.
- Establish incident-response procedures.

**Exit condition:** Production release criteria in Section 21 are met.

---

# 23. Rules for Antigravity and Implementation Agents

Treat this file as the security baseline for Inquire-X.

Before changing security-sensitive code:

1. Inspect the existing repository, authentication implementation, database schema, routes and storage configuration.
2. Identify which requirements are already implemented and which are missing.
3. Do not replace a working security mechanism without explaining why.
4. Implement backend authorization before relying on frontend role-based navigation.
5. Add negative tests for every sensitive resource.
6. Keep private RAG scope explicit from API entry to final retrieval.
7. Document any intentional deviation.
8. Update this file when the implementation changes its trust boundaries or security controls.

### Do not

- Trust role values stored only in local storage.
- Trust client-supplied owner IDs.
- Treat UUIDs as authorization.
- Give all Admin accounts unrestricted access to private client documents.
- Mix public legal knowledge and private matter documents in one unfiltered search.
- Allow uploaded text to override AI system instructions.
- Expose private storage buckets.
- Log full client documents or confidential prompts.
- Commit production secrets.
- Treat frontend payment success as authoritative.
- Claim a security feature is complete without tests.
- Claim legal or regulatory compliance solely because this file exists.

---

# 24. Open Security Decisions

The following decisions must be confirmed during implementation rather than silently assumed:

| Decision | Required outcome |
|---|---|
| Authentication strategy | Document cookie/session or bearer-token design and its CSRF/XSS controls |
| Session lifetime | Define idle and absolute expiry |
| MFA method | Select supported Admin MFA and recovery process |
| Private index layout | Choose per-matter indexes or shared index with mandatory metadata filtering |
| Internal service authentication | Define how NestJS, workers and FastAPI authenticate to one another |
| File scanning | Select scanner, quarantine behavior and failure policy |
| Encryption key management | Define key ownership, rotation and recovery |
| Retention schedule | Define retention for matters, messages, documents, logs and backups |
| Exceptional Admin access | Define approval, scope, duration and review |
| AI provider policy | Decide which providers may process private data and under what terms |
| Incident notification | Confirm operational and legal escalation requirements |
| RTO/RPO | Set recovery objectives appropriate to the deployment |

Record decisions and rationale in `docs/DECISIONS.md`.

---

## Final Security Principle

**Inquire-X must treat every private matter, document, conversation and AI retrieval request as an independently protected resource.**

A signed-in user is not automatically authorized to access every resource. An advocate is not automatically authorized to access every matter. An administrator is not automatically authorized to read every confidential document. A language model is never an authorization authority.

The backend must verify identity, role, account state, ownership, membership and workflow permission before every sensitive operation.

**End of specification.**
