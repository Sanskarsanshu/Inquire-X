# Inquire-X — API Specification

> **Document:** `API_SPECIFICATION.md`  
> **Product:** Inquire-X  
> **Document type:** API Contract and Backend Integration Specification  
> **Primary market:** India  
> **Primary languages:** English and Hindi  
> **API style:** Versioned REST/JSON, with authenticated Socket.IO for realtime messaging  
> **Core API:** NestJS modular monolith  
> **AI service:** Private Python FastAPI service  
> **Database:** PostgreSQL  
> **Status:** Proposed engineering baseline — implementation must be reconciled with the existing repository, migrations and approved product decisions.  
> **Companion documents:** `Inquire-x Project.md`, `Project.md`, `ROLE.md`, `DATABASE_SCHEMA.md`, `ARCHITECTURE.md`

---

# 0. Purpose and How to Use This Document

This document defines the external and internal API contracts for Inquire-X. It translates product workflows, role permissions, database ownership and system architecture into implementable HTTP endpoints and realtime events.

It is intended for:

- Frontend engineers implementing the Next.js application.
- Backend engineers implementing NestJS modules and controllers.
- AI engineers implementing the FastAPI service.
- QA engineers writing API, integration and authorization tests.
- DevOps engineers configuring service communication and observability.
- Antigravity or other coding agents implementing the project.

This specification covers:

1. API conventions and versioning.
2. Authentication and session management.
3. User profile and account lifecycle.
4. Advocate onboarding, profiles and verification.
5. Admin operations and moderation.
6. Public legal knowledge management.
7. Public bilingual legal AI assistant.
8. Private advocate matter AI.
9. Matters, memberships and case organization.
10. Documents, uploads, downloads and processing.
11. Advocate availability, appointments and consultations.
12. Conversations, messages and realtime events.
13. Notifications and preferences.
14. Payments, webhooks, invoices and refunds.
15. Audit logs, feature flags and health checks.
16. Internal NestJS-to-FastAPI contracts.
17. Background jobs and asynchronous processing.
18. Security, rate limiting, idempotency and validation.
19. Testing, acceptance criteria and implementation order.

## 0.1 Specification authority

Use the companion documents according to their responsibilities:

| Document | Authority |
|---|---|
| `Inquire-x Project.md` | Master product constraints, security principles and release restrictions |
| `Project.md` | Product scope, user journeys, feature behavior and roadmap |
| `ROLE.md` | Role capabilities, account states and permission boundaries |
| `DATABASE_SCHEMA.md` | Data entities, relationships, constraints and ownership |
| `ARCHITECTURE.md` | Runtime components, service boundaries and infrastructure |
| `API_SPECIFICATION.md` | HTTP contracts, request/response behavior and API integration rules |

If these documents conflict:

1. Do not silently choose an interpretation.
2. Identify the affected endpoint, workflow and security boundary.
3. Record the conflict in `docs/DECISIONS.md`.
4. Resolve it before implementing the affected workflow.
5. Update the relevant documents together.

The master product constraints and security requirements must not be weakened by an API implementation decision.

## 0.2 Implementation status terminology

Use these labels in implementation tracking:

- **MVP:** Required for the first functional release.
- **Release 2:** Collaboration functionality planned after the MVP.
- **Release 3:** Advanced or commercial functionality.
- **Gated:** Must remain unavailable unless its server-side feature flag and required legal/business approval are active.
- **Internal:** Service-to-service only; never exposed as a browser-facing endpoint.
- **Optional:** May be deferred without breaking the initial release.

An endpoint appearing in this document does not mean that it is already implemented, externally integrated, legally approved or enabled in production.

---

# 1. System and API Architecture

## 1.1 Runtime components

Inquire-X uses the following system shape:

```text
Browser / Mobile Web
        |
        | HTTPS REST / JSON
        v
Next.js Web Application
        |
        | Authenticated API requests
        v
NestJS Core API (Modular Monolith)
        |
        +------ PostgreSQL
        |
        +------ Redis
        |
        +------ RabbitMQ / Outbox
        |
        +------ Private Object Storage
        |
        +------ External Providers
        |
        +------ Authenticated Internal Requests
                         |
                         v
                  FastAPI AI Service
                         |
              +----------+----------+
              |          |          |
           Public     Private     Document
            RAG        Matter     Intelligence
                       RAG
```

The NestJS API is the system's transactional and authorization authority. FastAPI performs AI and document-intelligence computation.

## 1.2 Responsibility boundaries

### Next.js frontend

The frontend may:

- Collect and validate input for usability.
- Call public NestJS APIs.
- Display account, verification and processing states.
- Display AI answers and their citations.
- Request authorized upload/download URLs.
- Establish authenticated Socket.IO connections.
- Display loading, empty, success, disabled and failure states.

The frontend must not:

- Connect directly to PostgreSQL, Redis, RabbitMQ or FAISS.
- Decide whether a user is authorized to access a matter.
- mark an advocate as verified.
- mark a payment as successful.
- call private FastAPI endpoints.
- store long-lived provider credentials.
- treat a hidden button as an authorization control.

### NestJS core API

NestJS owns:

- Authentication and session lifecycle.
- Account state and role resolution.
- Permission and resource-ownership checks.
- Advocate onboarding and verification decisions.
- Matter and membership state.
- Document metadata and access authorization.
- Public legal-source administration.
- AI request authorization and orchestration.
- Appointment and consultation workflows.
- Messaging persistence and access.
- Payment orchestration and webhook processing.
- Notification dispatch requests.
- Audit events and feature flags.

### FastAPI AI service

FastAPI owns:

- Language detection and normalization.
- Public legal RAG retrieval and generation.
- Private matter RAG retrieval and generation.
- Extraction and OCR orchestration.
- Chunking, embedding and indexing.
- Retrieval and reranking.
- Evidence assembly and citation mapping.
- Document summaries and structured extraction.
- AI evaluation and model/provider adapters.

FastAPI must not independently grant matter membership, approve advocates, change payment state or make transactional account decisions.

### Workers

Workers own long-running operations, including:

- Malware scanning.
- Text extraction and OCR.
- Chunking, embedding and indexing.
- Document preview generation.
- Email and notification delivery.
- Reminder scheduling.
- Legal-source ingestion.
- Reindexing and cleanup.
- Retention and deletion tasks.

Do not perform lengthy OCR, embedding, indexing or provider calls synchronously inside ordinary HTTP request handlers.

---

# 2. Base URL, Versioning and Transport

## 2.1 Base URL

Production base URL is environment-specific:

```text
https://<api-domain>/api/v1
```

Local development example:

```text
http://localhost:3001/api/v1
```

The domain and port must be configured through environment variables. Do not hardcode deployment URLs in application code.

## 2.2 Versioning

All public REST endpoints must use the `/api/v1` prefix.

Examples:

```text
GET  /api/v1/users/me
POST /api/v1/ai/legal-chat
GET  /api/v1/matters
```

Breaking changes require a new API version or a documented migration strategy. Additive, backward-compatible fields may be introduced within the current version.

Do not silently change the meaning of an existing field or enum value.

## 2.3 Transport and content types

- Production traffic must use HTTPS.
- JSON request and response bodies use `application/json`.
- File bytes are transferred directly to authorized object storage upload URLs where supported.
- Multipart upload may be used only where the chosen storage or deployment architecture requires it.
- Webhook content types must follow the provider's documented contract.
- Internal AI requests use authenticated service-to-service transport.

## 2.4 Common request headers

| Header | Required | Purpose |
|---|---:|---|
| `Authorization` | When bearer authentication is selected | Access credential |
| `Content-Type` | For JSON body | Request representation |
| `Accept` | Recommended | Expected response |
| `X-Request-ID` | Optional client value; server always creates one if absent | Correlation |
| `Idempotency-Key` | Required on designated operations | Safe retry |
| `Accept-Language` | Optional | Preferred response language |
| `Origin` | Browser-controlled | CORS and CSRF policy context |

The server must not trust a client-provided request ID as an identity or authorization claim. Validate its format and length, or replace invalid values.

## 2.5 Authentication transport decision

The browser authentication implementation must use one documented strategy consistently.

Recommended browser strategy:

- Secure, HttpOnly, SameSite cookies for session/refresh credentials.
- CSRF protection for state-changing cookie-authenticated requests.
- Short-lived access/session credentials where applicable.
- Server-side session revocation.

If a bearer-token strategy is used for a non-browser client, document its storage, refresh, rotation and revocation rules separately.

Never place access tokens, refresh tokens, passwords or session secrets in URLs.

---

# 3. Standard API Response Conventions

## 3.1 Successful response

Use a consistent response envelope for JSON endpoints:

```json
{
  "success": true,
  "data": {
    "id": "uuid",
    "status": "ACTIVE"
  },
  "meta": {
    "requestId": "req_01HXYZ"
  }
}
```

For list endpoints:

```json
{
  "success": true,
  "data": [
    {
      "id": "uuid",
      "name": "Example"
    }
  ],
  "meta": {
    "requestId": "req_01HXYZ",
    "pagination": {
      "page": 1,
      "limit": 20,
      "totalItems": 42,
      "totalPages": 3,
      "hasNextPage": true,
      "hasPreviousPage": false
    }
  }
}
```

The envelope is the recommended baseline. If the existing codebase already uses a different consistent envelope, inspect and preserve it or document the migration in an ADR.

## 3.2 Response rules

- Return only fields the caller is authorized to see.
- Do not expose password hashes, token hashes, internal storage credentials or private verification evidence in ordinary profile responses.
- Use ISO 8601 timestamps with timezone information.
- Use UUID or the repository's consistent opaque ID type.
- Return stable machine-readable enum values.
- Do not return internal stack traces.
- Do not expose database query details.
- Do not return private object-store keys as public download links.

## 3.3 HTTP status codes

| Status | Meaning | Typical use |
|---:|---|---|
| `200` | OK | Successful read or update |
| `201` | Created | Resource created |
| `202` | Accepted | Asynchronous job accepted |
| `204` | No Content | Successful deletion/revocation without body |
| `400` | Bad Request | Invalid request structure |
| `401` | Unauthorized | Missing, invalid or expired authentication |
| `403` | Forbidden | Authenticated identity lacks permission |
| `404` | Not Found | Missing resource or privacy-preserving denial |
| `409` | Conflict | State conflict, duplicate or booking conflict |
| `410` | Gone | Expired or permanently unavailable resource where appropriate |
| `413` | Payload Too Large | Upload exceeds configured size |
| `415` | Unsupported Media Type | Unsupported content type |
| `422` | Unprocessable Entity | Field validation or semantic input failure |
| `429` | Too Many Requests | Rate limit exceeded |
| `500` | Internal Server Error | Unexpected server failure |
| `502` | Bad Gateway | Invalid upstream provider/service response |
| `503` | Service Unavailable | Temporarily unavailable dependency |
| `504` | Gateway Timeout | Upstream timeout |

Use status codes consistently. Do not return `200` with a hidden error object for failed operations.

## 3.4 Standard error response

```json
{
  "success": false,
  "error": {
    "code": "RESOURCE_ACCESS_DENIED",
    "message": "You do not have permission to access this resource.",
    "details": [],
    "requestId": "req_01HXYZ"
  }
}
```

Validation example:

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "One or more fields are invalid.",
    "details": [
      {
        "field": "email",
        "code": "INVALID_EMAIL",
        "message": "Enter a valid email address."
      }
    ],
    "requestId": "req_01HXYZ"
  }
}
```

Error details must be safe to show to users. Never reveal another person's private resource existence when a privacy-preserving `404` is appropriate.

## 3.5 Error code conventions

Use stable uppercase snake-case codes. Examples:

```text
AUTHENTICATION_REQUIRED
INVALID_CREDENTIALS
SESSION_EXPIRED
SESSION_REVOKED
ACCOUNT_SUSPENDED
ACCOUNT_DEACTIVATED
EMAIL_NOT_VERIFIED
ROLE_NOT_ALLOWED
PERMISSION_DENIED
RESOURCE_NOT_FOUND
RESOURCE_ACCESS_DENIED
VALIDATION_ERROR
DUPLICATE_RESOURCE
INVALID_STATE_TRANSITION
FEATURE_DISABLED
RATE_LIMIT_EXCEEDED
IDEMPOTENCY_KEY_REUSED
UPLOAD_TOO_LARGE
UNSUPPORTED_FILE_TYPE
FILE_SCAN_FAILED
DOCUMENT_PROCESSING_FAILED
AI_SERVICE_UNAVAILABLE
AI_INSUFFICIENT_EVIDENCE
CITATION_VALIDATION_FAILED
BOOKING_SLOT_UNAVAILABLE
PAYMENT_VERIFICATION_FAILED
WEBHOOK_SIGNATURE_INVALID
INTERNAL_SERVER_ERROR
```

Do not make clients parse human-readable error messages to decide application behavior. Branch on stable error codes.

---

# 4. Pagination, Filtering, Sorting and Search

## 4.1 Pagination

For ordinary administrative and user-facing lists, use:

```text
?page=1&limit=20
```

Recommended defaults:

- Default `page`: `1`.
- Default `limit`: `20`.
- Maximum `limit`: `100`, unless a stricter endpoint-specific limit applies.
- Reject negative page values and invalid limits.
- Use cursor pagination for large or frequently changing message/event collections where offset pagination becomes inefficient.

Example:

```http
GET /api/v1/matters?page=1&limit=20
```

## 4.2 Filtering

Use explicit allowlisted query parameters.

Example:

```http
GET /api/v1/admin/verifications?status=PENDING&createdFrom=2026-01-01
```

Never accept arbitrary database column names, raw SQL fragments or unrestricted filter expressions from the client.

## 4.3 Sorting

Use allowlisted values:

```text
?sortBy=createdAt&sortOrder=desc
```

The server must validate `sortBy` and `sortOrder`.

## 4.4 Search

- Trim and normalize user input.
- Enforce query length and rate limits.
- Use parameterized database queries.
- Apply role and resource scope before returning results.
- Do not reveal private resource names through search suggestions.
- Search results must use the same authorization policy as direct resource retrieval.

---

# 5. Authentication and Session APIs

**Module owner:** `auth`

**Primary role:** Public authentication endpoints, with authenticated session operations.

## 5.1 Endpoint summary

| Method | Endpoint | Purpose | Access |
|---|---|---|---|
| `POST` | `/auth/register` | Register a user account | Public |
| `POST` | `/auth/login` | Sign in | Public |
| `POST` | `/auth/logout` | End current session | Authenticated |
| `POST` | `/auth/refresh` | Rotate/refresh session credentials | Valid refresh session |
| `GET` | `/auth/me` | Get authenticated identity summary | Authenticated |
| `GET` | `/auth/google` | Start Google OAuth | Public |
| `GET` | `/auth/google/callback` | Handle OAuth callback | OAuth state validated |
| `POST` | `/auth/forgot-password` | Request reset email | Public |
| `POST` | `/auth/reset-password` | Reset password | Valid reset token |
| `POST` | `/auth/verify-email` | Verify email | Valid verification token |
| `POST` | `/auth/resend-verification` | Resend verification | Public/authenticated with abuse controls |
| `GET` | `/auth/sessions` | List active sessions | Authenticated |
| `DELETE` | `/auth/sessions/:sessionId` | Revoke one session | Session owner |
| `DELETE` | `/auth/sessions` | Revoke other/all sessions according to policy | Authenticated |

## 5.2 Register

```http
POST /api/v1/auth/register
```

Request:

```json
{
  "fullName": "Example User",
  "email": "user@example.com",
  "password": "StrongPassword",
  "preferredLanguage": "en",
  "termsAccepted": true,
  "privacyPolicyVersion": "2026-01"
}
```

Rules:

- Normalize email before uniqueness checks.
- Validate password strength server-side.
- Hash passwords using a modern password-hashing algorithm.
- Never store or log plaintext passwords.
- Create the account with the default public-user role only.
- Do not permit client-selected `ADMIN` or `ADVOCATE` role assignment.
- Record accepted policy version and timestamp.
- Send email verification through the configured provider.
- Do not treat an unverified email as verified.

Response: `201 Created`

```json
{
  "success": true,
  "data": {
    "user": {
      "id": "uuid",
      "fullName": "Example User",
      "email": "user@example.com",
      "emailVerified": false,
      "roles": ["USER"],
      "accountStatus": "ACTIVE"
    },
    "verificationRequired": true
  }
}
```

## 5.3 Login

```http
POST /api/v1/auth/login
```

Request:

```json
{
  "email": "user@example.com",
  "password": "StrongPassword"
}
```

Rules:

- Apply rate limiting and abuse detection.
- Use a generic invalid-credentials response to avoid account enumeration.
- Check account state.
- Apply MFA when required by the account policy.
- Issue session credentials using the configured authentication strategy.
- Record security-relevant login events without logging credentials.

Response:

```json
{
  "success": true,
  "data": {
    "user": {
      "id": "uuid",
      "roles": ["USER"],
      "accountStatus": "ACTIVE"
    },
    "session": {
      "expiresAt": "2026-12-20T18:00:00Z"
    }
  }
}
```

If cookie authentication is used, set credentials through secure `Set-Cookie` headers rather than returning raw secrets in JSON.

## 5.4 Logout

```http
POST /api/v1/auth/logout
```

Revoke the current session and clear the relevant cookies. A logout must be safe to retry.

## 5.5 Refresh

```http
POST /api/v1/auth/refresh
```

- Validate refresh/session credential.
- Rotate refresh credentials where supported.
- Detect reuse of a revoked rotated token.
- Revoke compromised token families according to session policy.
- Never accept an arbitrary user ID in the request body to select the account.

## 5.6 Google OAuth

```http
GET /api/v1/auth/google
GET /api/v1/auth/google/callback
```

Requirements:

- Validate OAuth `state`.
- Use PKCE where supported.
- Validate issuer, audience and callback configuration.
- Link accounts only through a safe verified identity flow.
- Never trust an email supplied by the browser as proof of OAuth identity.
- Do not expose provider tokens to frontend JavaScript.
- Handle cancelled or failed callbacks safely.

## 5.7 Password reset

```http
POST /api/v1/auth/forgot-password
```

Request:

```json
{
  "email": "user@example.com"
}
```

Return a generic success response whether or not the account exists.

```http
POST /api/v1/auth/reset-password
```

Request:

```json
{
  "token": "single-use-reset-token",
  "newPassword": "NewStrongPassword"
}
```

Store only a secure hash of reset tokens. Tokens must expire and be single-use. Revoke sessions when required by the security policy.

## 5.8 Email verification

```http
POST /api/v1/auth/verify-email
```

Request:

```json
{
  "token": "single-use-verification-token"
}
```

Verification tokens must be time-limited and single-use. Re-sending a verification email must invalidate or safely supersede older tokens according to policy.

## 5.9 Session management

```http
GET    /api/v1/auth/sessions
DELETE /api/v1/auth/sessions/:sessionId
DELETE /api/v1/auth/sessions
```

A user can revoke only sessions belonging to their authenticated identity unless a separately authorized security-admin operation applies.

Never return raw session secrets. Show safe metadata such as creation time, last activity and approximate device information where available and appropriate.

---

# 6. User Profile and Account APIs

**Module owner:** `users`

## 6.1 Endpoint summary

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/users/me` | Read own profile |
| `PATCH` | `/users/me` | Update own profile |
| `GET` | `/users/me/preferences` | Read preferences |
| `PATCH` | `/users/me/preferences` | Update preferences |
| `POST` | `/users/me/data-request` | Request personal-data access/export workflow |
| `POST` | `/users/me/deletion-request` | Request account deletion |
| `GET` | `/users/me/deletion-request` | Read deletion-request status |
| `POST` | `/users/me/deletion-request/cancel` | Cancel request if policy permits |

## 6.2 Get own profile

```http
GET /api/v1/users/me
```

Response:

```json
{
  "success": true,
  "data": {
    "id": "uuid",
    "fullName": "Example User",
    "email": "user@example.com",
    "emailVerified": true,
    "phone": null,
    "preferredLanguage": "en",
    "city": null,
    "state": null,
    "profileImage": null,
    "roles": ["USER"],
    "accountStatus": "ACTIVE",
    "createdAt": "2026-12-01T10:00:00Z"
  }
}
```

Only return the authenticated user's own profile.

## 6.3 Update profile

```http
PATCH /api/v1/users/me
```

Request:

```json
{
  "fullName": "Updated Name",
  "preferredLanguage": "hi",
  "city": "Hubballi",
  "state": "Karnataka"
}
```

Rules:

- Use an allowlist of editable fields.
- Do not allow role or account-state changes through this endpoint.
- Email and phone changes require their own verification workflow.
- Validate and normalize location fields.
- Do not collect unnecessary sensitive personal information.

## 6.4 Preferences

```http
GET   /api/v1/users/me/preferences
PATCH /api/v1/users/me/preferences
```

Example update:

```json
{
  "language": "hi",
  "emailNotifications": true,
  "appointmentReminders": true,
  "securityAlerts": true
}
```

The server must distinguish mandatory security/transactional notifications from optional marketing or informational preferences.

## 6.5 Data access and deletion requests

```http
POST /api/v1/users/me/data-request
POST /api/v1/users/me/deletion-request
GET  /api/v1/users/me/deletion-request
```

A deletion request must trigger a controlled workflow, not an immediate unconditional cascade delete.

Consider:

- Legal and financial retention requirements.
- Active matter relationships.
- Required audit records.
- Pending payments or refunds.
- Derived document data, OCR text, chunks and embeddings.
- Backups and documented backup retention.

Return a request ID and status. Do not claim that data has been fully erased while retained copies remain.

---

# 7. Advocate Onboarding, Profile and Verification APIs

**Module owners:** `advocates`, `verification`

An advocate application is not equivalent to an approved advocate account.

The backend must distinguish applicant status from approved professional privileges.

## 7.1 Endpoint summary

| Method | Endpoint | Purpose | Access |
|---|---|---|---|
| `POST` | `/advocate-applications` | Submit application | Authenticated eligible user |
| `GET` | `/advocate-applications/me` | Read own application | Applicant |
| `PATCH` | `/advocate-applications/me` | Update permitted application fields | Applicant, allowed states |
| `POST` | `/advocate-applications/me/documents` | Add verification evidence | Applicant |
| `GET` | `/advocate/verification-status` | Read verification status | Applicant/advocate |
| `GET` | `/advocate/profile` | Read own private profile | Advocate |
| `PATCH` | `/advocate/profile` | Update own editable profile | Approved/eligible advocate |
| `GET` | `/advocate/dashboard` | Advocate dashboard summary | Advocate |
| `GET` | `/advocate/clients` | List authorized clients | Advocate with access |
| `GET` | `/advocate/clients/:clientId` | Read permitted client details | Assigned advocate |

## 7.2 Submit application

```http
POST /api/v1/advocate-applications
```

Request:

```json
{
  "fullName": "Advocate Example",
  "enrollmentNumber": "STATE-BAR-EXAMPLE",
  "enrollmentState": "Karnataka",
  "enrollmentYear": 2020,
  "practiceAreas": ["CIVIL", "FAMILY"],
  "languages": ["en", "hi"],
  "professionalLocation": {
    "city": "Hubballi",
    "state": "Karnataka"
  },
  "declarationAccepted": true
}
```

The fields above are illustrative. The actual verification checklist must be configurable and reviewed against applicable current requirements.

Rules:

- The server derives the applicant identity from the authenticated session.
- Do not accept an arbitrary `userId` as applicant identity.
- Prevent duplicate active applications according to policy.
- Store the checklist/policy version used at submission.
- Store evidence in private storage.
- Create an audit event.
- Set an appropriate initial state such as `SUBMITTED` or `PENDING_REVIEW`.
- Do not grant approved advocate permissions until the review workflow approves the application.

## 7.3 Application status model

Suggested states:

```text
DRAFT
SUBMITTED
UNDER_REVIEW
INFORMATION_REQUESTED
RESUBMITTED
APPROVED
REJECTED
WITHDRAWN
```

State transitions must be explicit and validated server-side.

Examples:

- `DRAFT -> SUBMITTED`
- `SUBMITTED -> UNDER_REVIEW`
- `UNDER_REVIEW -> INFORMATION_REQUESTED`
- `INFORMATION_REQUESTED -> RESUBMITTED`
- `UNDER_REVIEW -> APPROVED`
- `UNDER_REVIEW -> REJECTED`

Do not permit an applicant to call an endpoint that directly changes their application to `APPROVED`.

## 7.4 Verification status

```http
GET /api/v1/advocate/verification-status
```

Return the applicant's own status and safe feedback. Do not expose internal reviewer-only notes or another applicant's evidence.

## 7.5 Advocate profile

```http
GET   /api/v1/advocate/profile
PATCH /api/v1/advocate/profile
```

Keep public-profile fields separate from private verification and identity evidence.

A public profile, if enabled, must be built from explicitly approved public fields. Do not return private enrollment evidence, identity documents, internal review notes or private contact details.

---

# 8. Admin and Verification Operations

**Module owner:** `admin` and `verification`

Admin is not one unrestricted permission. Use scoped admin permissions.

Examples of permission names:

```text
verification.read
verification.assign
verification.review
verification.approve
verification.reject
users.read
users.suspend
advocates.read
advocates.suspend
knowledge.read
knowledge.write
knowledge.publish
reports.review
audit.read
feature_flags.read
feature_flags.write
payments.read
payments.refund
```

MFA must be required for privileged admin roles according to the security policy.

## 8.1 Verification admin endpoints

| Method | Endpoint | Required permission |
|---|---|---|
| `GET` | `/admin/verifications` | `verification.read` |
| `GET` | `/admin/verifications/:id` | `verification.read` |
| `POST` | `/admin/verifications/:id/assign` | `verification.assign` |
| `POST` | `/admin/verifications/:id/request-information` | `verification.review` |
| `POST` | `/admin/verifications/:id/record-check` | `verification.review` |
| `POST` | `/admin/verifications/:id/approve` | `verification.approve` |
| `POST` | `/admin/verifications/:id/reject` | `verification.reject` |
| `POST` | `/admin/advocates/:id/suspend` | `advocates.suspend` |
| `POST` | `/admin/advocates/:id/reverify` | `verification.review` |

Every review and decision must create an audit event.

## 8.2 List verification applications

```http
GET /api/v1/admin/verifications?status=UNDER_REVIEW&page=1&limit=20
```

Support allowlisted filters such as status, submission date and assignment.

Return only information required by the caller's scoped admin permission.

## 8.3 Read an application

```http
GET /api/v1/admin/verifications/:id
```

Access to private evidence must be separately authorized and audited. A reviewer should receive only the evidence needed for the assigned review.

## 8.4 Assign reviewer

```http
POST /api/v1/admin/verifications/:id/assign
```

Request:

```json
{
  "reviewerAdminId": "uuid",
  "reason": "Assigned for verification review."
}
```

The server must validate that the target reviewer is active and has the required permission. Do not trust the caller-supplied reviewer identity without checking the admin record.

## 8.5 Request additional information

```http
POST /api/v1/admin/verifications/:id/request-information
```

Request:

```json
{
  "message": "Please provide the missing supporting document.",
  "requiredItems": ["ADDITIONAL_ENROLLMENT_EVIDENCE"]
}
```

The request must be stored in the verification history and communicated through an approved notification channel.

## 8.6 Record a verification check

```http
POST /api/v1/admin/verifications/:id/record-check
```

Request:

```json
{
  "checkType": "ENROLLMENT_DETAILS",
  "result": "MATCHED",
  "sourceDescription": "Approved verification source",
  "reviewerNotes": "Evidence matched the configured checklist."
}
```

Do not hardcode a universal checklist as law. The configured checklist must be versioned and reviewed.

## 8.7 Approve

```http
POST /api/v1/admin/verifications/:id/approve
```

Request:

```json
{
  "decisionReason": "Required checks completed.",
  "checklistVersion": "verification-policy-v1"
}
```

Approval must:

- Verify the current application state.
- Verify the acting admin's permission.
- Verify required checks are complete.
- Apply the approved advocate account state.
- Record actor, timestamp, policy version and reason.
- Create an audit event.
- Trigger notifications through the outbox/worker flow.

## 8.8 Reject

```http
POST /api/v1/admin/verifications/:id/reject
```

Request:

```json
{
  "reasonCode": "INSUFFICIENT_EVIDENCE",
  "message": "The submitted evidence did not satisfy the configured checklist."
}
```

Return a safe explanation to the applicant. Keep sensitive reviewer-only notes private.

## 8.9 User and advocate administration

Suggested endpoints:

```text
GET   /api/v1/admin/users
GET   /api/v1/admin/users/:id
POST  /api/v1/admin/users/:id/suspend
POST  /api/v1/admin/users/:id/reactivate

GET   /api/v1/admin/advocates
GET   /api/v1/admin/advocates/:id
POST  /api/v1/admin/advocates/:id/suspend
POST  /api/v1/admin/advocates/:id/reverify
```

All state-changing operations require scoped permissions, reason capture where appropriate and audit logging.

Do not create a generic admin endpoint that accepts arbitrary account fields or roles.

---

# 9. Public Legal Knowledge Base APIs

**Module owner:** `legal-knowledge`

These endpoints are admin-only. They manage the public legal corpus used by the public legal assistant and any explicitly authorized public research mode.

## 9.1 Endpoint summary

| Method | Endpoint | Purpose |
|---|---|---|
| `POST` | `/admin/legal-documents` | Register a legal document |
| `GET` | `/admin/legal-documents` | List legal documents |
| `GET` | `/admin/legal-documents/:id` | Read document metadata |
| `POST` | `/admin/legal-documents/:id/versions` | Add a version |
| `POST` | `/admin/legal-documents/:id/ingest` | Start ingestion |
| `POST` | `/admin/legal-documents/:id/reindex` | Rebuild index |
| `POST` | `/admin/legal-documents/:id/approve` | Approve publication |
| `POST` | `/admin/legal-documents/:id/disable` | Disable retrieval |
| `GET` | `/admin/ingestion-jobs` | List ingestion jobs |
| `GET` | `/admin/ingestion-jobs/:jobId` | Inspect job status |

## 9.2 Register a legal document

```http
POST /api/v1/admin/legal-documents
```

Request:

```json
{
  "title": "Example Act",
  "documentType": "STATUTE",
  "jurisdiction": "IN",
  "language": "en",
  "issuingAuthority": "Example Authority",
  "sourceUrl": "https://example.gov.in/source",
  "publicationDate": "2025-01-01",
  "effectiveDate": "2025-01-01",
  "metadata": {
    "sourceReference": "EXAMPLE-2025"
  }
}
```

The example values are placeholders, not a claim that the source exists or is authoritative.

Rules:

- Validate and store source provenance.
- Record source retrieval and publication metadata where available.
- Keep original files in controlled storage.
- Do not publish an unreviewed source into public retrieval.
- Record the source reviewer and approval state.

## 9.3 Add a version

```http
POST /api/v1/admin/legal-documents/:id/versions
```

A new version must not silently overwrite the historical version. Preserve source version history and index-version relationships.

## 9.4 Start ingestion

```http
POST /api/v1/admin/legal-documents/:id/ingest
```

Request:

```json
{
  "versionId": "uuid",
  "language": "en",
  "forceReprocess": false
}
```

Response: `202 Accepted`

```json
{
  "success": true,
  "data": {
    "jobId": "uuid",
    "status": "QUEUED"
  }
}
```

Ingestion should run asynchronously. A successful request means the job was accepted, not that indexing has completed.

## 9.5 Approve or disable a source

```http
POST /api/v1/admin/legal-documents/:id/approve
POST /api/v1/admin/legal-documents/:id/disable
```

Approval and disable actions require appropriate permissions and audit records. Disabling a source must prevent future retrieval from the affected active index and trigger the documented cache/index invalidation process.

## 9.6 Ingestion job states

Suggested states:

```text
QUEUED
DOWNLOADING
VALIDATING
EXTRACTING
OCR_PROCESSING
NORMALIZING
CHUNKING
EMBEDDING
INDEXING
AWAITING_REVIEW
COMPLETED
FAILED
CANCELLED
```

Expose safe progress and error codes. Do not expose internal file paths, stack traces or credentials.

---

# 10. Public Bilingual Legal AI APIs

**Module owner:** `legal-assistant` / AI orchestration in NestJS.

Public AI APIs are available to authenticated users according to product policy. If anonymous use is later approved, it must have a separate rate-limit and privacy policy.

## 10.1 Endpoint summary

| Method | Endpoint | Purpose |
|---|---|---|
| `POST` | `/ai/legal-chat` | Ask a public legal question |
| `GET` | `/ai/conversations` | List own AI conversations |
| `GET` | `/ai/conversations/:id` | Read own conversation |
| `DELETE` | `/ai/conversations/:id` | Delete/archive according to retention policy |
| `POST` | `/ai/conversations/:id/feedback` | Submit answer feedback |
| `POST` | `/ai/document-analysis` | Start authorized document analysis |
| `GET` | `/ai/jobs/:jobId` | Read own AI job status |

## 10.2 Ask a legal question

```http
POST /api/v1/ai/legal-chat
```

Request:

```json
{
  "conversationId": null,
  "question": "Explain the general legal meaning of this provision.",
  "language": "en",
  "responseStyle": "SIMPLE",
  "includeCitations": true
}
```

Supported language values:

```text
en
hi
auto
```

Suggested response-style values:

```text
SIMPLE
DETAILED
STEP_BY_STEP
```

The exact supported values must be validated by the server.

Response:

```json
{
  "success": true,
  "data": {
    "conversationId": "uuid",
    "messageId": "uuid",
    "answer": {
      "text": "The retrieved legal materials indicate ...",
      "language": "en",
      "status": "ANSWERED",
      "disclaimer": "This is general legal information, not a substitute for advice from a qualified advocate."
    },
    "citations": [
      {
        "sourceId": "uuid",
        "documentId": "uuid",
        "documentVersionId": "uuid",
        "title": "Example Legal Source",
        "sourceUrl": "https://example.gov.in/source",
        "page": 12,
        "section": "Example Section",
        "snippet": "Short supporting passage from the source."
      }
    ],
    "createdAt": "2026-12-20T10:00:00Z"
  }
}
```

All source values in this example are illustrative.

## 10.3 AI behavior requirements

The backend must:

1. Validate the question and request size.
2. Resolve the authenticated user.
3. Create or validate ownership of the conversation.
4. Determine the requested/appropriate language.
5. Retrieve from the approved public legal corpus.
6. Apply retrieval filters before generation.
7. Rerank evidence where configured.
8. Generate an answer grounded in retrieved material.
9. Validate citation identifiers and source metadata.
10. Return an abstention when evidence is insufficient.
11. Persist the conversation and response according to retention policy.
12. Record safe evaluation and operational metadata.

The model must not invent case names, statute sections, judgments, source URLs or quotations.

The AI response must distinguish:

- Retrieved source content.
- Model-generated explanation.
- Uncertainty or missing evidence.
- General legal information versus individualized legal advice.

Display the legal disclaimer near the answer, not only in terms and conditions.

## 10.4 Abstention response

When reliable evidence is insufficient:

```json
{
  "success": true,
  "data": {
    "conversationId": "uuid",
    "answer": {
      "text": "I could not find sufficient reliable material in the available legal sources to answer this confidently.",
      "status": "INSUFFICIENT_EVIDENCE",
      "disclaimer": "Please verify important information with an official source or qualified advocate."
    },
    "citations": []
  }
}
```

Do not treat an abstention as an HTTP server failure.

## 10.5 Conversation list and detail

```http
GET /api/v1/ai/conversations?page=1&limit=20
GET /api/v1/ai/conversations/:id
```

Only return conversations owned by the authenticated user.

A guessed or modified conversation ID must not grant access to another user's conversation.

## 10.6 Feedback

```http
POST /api/v1/ai/conversations/:id/feedback
```

Request:

```json
{
  "messageId": "uuid",
  "rating": "HELPFUL",
  "reason": "The explanation was clear."
}
```

Suggested rating values:

```text
HELPFUL
NOT_HELPFUL
INCORRECT
MISSING_CITATION
```

Feedback must be associated with the authenticated user's own conversation and message.

## 10.7 Public document analysis

```http
POST /api/v1/ai/document-analysis
```

Request:

```json
{
  "documentId": "uuid",
  "analysisType": "EXPLAIN",
  "language": "auto"
}
```

Suggested analysis types:

```text
EXPLAIN
SUMMARIZE
KEY_POINTS
IDENTIFY_DATES
EXTRACT_PARTIES
```

The endpoint must authorize access to the document before scheduling processing. Do not accept raw file paths or arbitrary object-store URLs.

Return `202 Accepted` when processing is asynchronous:

```json
{
  "success": true,
  "data": {
    "jobId": "uuid",
    "status": "QUEUED"
  }
}
```

---

# 11. Matters and Matter Membership APIs

**Module owner:** `matters`

A matter is a private collaboration boundary. Every matter-scoped operation must validate membership, role within the matter and action-specific permission.

## 11.1 Endpoint summary

| Method | Endpoint | Purpose |
|---|---|---|
| `POST` | `/matters` | Create a matter |
| `GET` | `/matters` | List matters visible to caller |
| `GET` | `/matters/:matterId` | Read authorized matter |
| `PATCH` | `/matters/:matterId` | Update permitted matter fields |
| `POST` | `/matters/:matterId/close` | Close matter |
| `POST` | `/matters/:matterId/reopen` | Reopen if policy permits |
| `GET` | `/matters/:matterId/members` | List authorized members |
| `POST` | `/matters/:matterId/members` | Invite/add a member |
| `PATCH` | `/matters/:matterId/members/:memberId` | Change member permissions |
| `DELETE` | `/matters/:matterId/members/:memberId` | Revoke membership |
| `GET` | `/matters/:matterId/timeline` | Read timeline |
| `POST` | `/matters/:matterId/timeline` | Add permitted event |
| `GET` | `/matters/:matterId/notes` | Read authorized notes |
| `POST` | `/matters/:matterId/notes` | Create note |
| `PATCH` | `/matters/:matterId/notes/:noteId` | Update own/permitted note |
| `DELETE` | `/matters/:matterId/notes/:noteId` | Delete/archive permitted note |

## 11.2 Create matter

```http
POST /api/v1/matters
```

Request:

```json
{
  "title": "Property documentation matter",
  "description": "Private matter description",
  "matterType": "PROPERTY",
  "preferredLanguage": "en"
}
```

The server derives the creator from the authenticated identity. Do not accept a client-supplied owner ID as proof of ownership.

## 11.3 List matters

```http
GET /api/v1/matters?page=1&limit=20&status=ACTIVE
```

Return only matters where the authenticated principal has current membership and the necessary read permission.

## 11.4 Matter membership

```http
POST /api/v1/matters/:matterId/members
```

Request:

```json
{
  "userId": "uuid",
  "matterRole": "CLIENT",
  "permissions": ["matter.read", "document.read_shared"]
}
```

The server must validate:

- Caller can manage matter membership.
- Target identity is eligible.
- Requested matter role is allowed.
- Requested permissions are within the caller's grantable scope.
- Membership does not create an unauthorized privilege escalation.

Do not let a client assign themselves an advocate, admin or matter-owner role.

## 11.5 Matter access requirements

- Validate membership on every read and write.
- Validate document-level sharing separately.
- Revocation must take effect immediately for new requests.
- Revoke or invalidate relevant signed links and caches where possible.
- Private RAG retrieval must use the same matter scope.
- Do not rely only on UUID secrecy.
- Do not allow an advocate to access a matter merely because they know its ID.

## 11.6 Matter timeline

Timeline entries may include:

- Matter created.
- Member added or removed.
- Document uploaded or shared.
- Consultation scheduled or completed.
- Important manually entered event.
- Matter status changed.

Timeline visibility must be permission-aware. Do not expose private internal notes as client-visible timeline events.

---

# 12. Documents, Uploads and Downloads

**Module owner:** `documents`

Document handling is a security-sensitive subsystem. A document's existence, metadata, contents and derived artifacts must follow the same authorization boundary.

## 12.1 Endpoint summary

| Method | Endpoint | Purpose |
|---|---|---|
| `POST` | `/documents/upload-sessions` | Create authorized upload session |
| `POST` | `/documents/upload-sessions/:id/complete` | Confirm upload completion |
| `GET` | `/documents` | List documents visible to caller |
| `GET` | `/documents/:documentId` | Read document metadata |
| `PATCH` | `/documents/:documentId` | Update permitted metadata |
| `POST` | `/documents/:documentId/download-url` | Request short-lived download URL |
| `POST` | `/documents/:documentId/share` | Share document within authorized scope |
| `DELETE` | `/documents/:documentId/share/:permissionId` | Revoke document sharing |
| `GET` | `/documents/:documentId/versions` | List authorized versions |
| `POST` | `/documents/:documentId/versions` | Add new version |
| `GET` | `/documents/:documentId/processing-status` | Read processing state |
| `POST` | `/documents/:documentId/reprocess` | Request permitted reprocessing |
| `DELETE` | `/documents/:documentId` | Request deletion/retention workflow |

## 12.2 Create upload session

```http
POST /api/v1/documents/upload-sessions
```

Request:

```json
{
  "fileName": "agreement.pdf",
  "contentType": "application/pdf",
  "sizeBytes": 245000,
  "matterId": "uuid",
  "documentCategory": "CONTRACT",
  "visibility": "PRIVATE"
}
```

Rules:

- Authenticate caller.
- Validate matter membership and upload permission.
- Validate extension, MIME type and content signature.
- Enforce size and quota limits.
- Generate a random storage key on the server.
- Never accept an arbitrary storage key from the client.
- Use private object storage.
- Return a short-lived upload URL or multipart instructions.
- Record an upload session with expiry.

Response:

```json
{
  "success": true,
  "data": {
    "uploadSessionId": "uuid",
    "documentId": "uuid",
    "uploadUrl": "https://private-storage.example/signed-upload",
    "expiresAt": "2026-12-20T10:15:00Z",
    "requiredHeaders": {
      "Content-Type": "application/pdf"
    }
  }
}
```

The URL above is illustrative. Actual signed URLs are generated by the configured storage provider and must never be hardcoded.

## 12.3 Complete upload

```http
POST /api/v1/documents/upload-sessions/:id/complete
```

Request:

```json
{
  "uploadReference": "provider-upload-reference"
}
```

The server must verify the upload session, expected object, ownership, size and storage state. Do not trust a frontend claim that a file was uploaded successfully.

Response: `202 Accepted`

```json
{
  "success": true,
  "data": {
    "documentId": "uuid",
    "processingStatus": "QUEUED"
  }
}
```

## 12.4 Document processing states

```text
UPLOADED
VALIDATING
SCANNING
EXTRACTING
OCR_PROCESSING
CHUNKING
EMBEDDING
INDEXING
READY
FAILED
DELETION_PENDING
DELETED
```

The exact transition graph must be enforced server-side. A document must not be marked `READY` before required processing succeeds.

## 12.5 Document metadata

```http
GET /api/v1/documents/:documentId
```

Return metadata appropriate to the caller's permissions. Do not return private OCR text or extracted content unless the endpoint and permission explicitly allow it.

## 12.6 Download URL

```http
POST /api/v1/documents/:documentId/download-url
```

Request:

```json
{
  "versionId": "uuid"
}
```

Rules:

- Authorize the caller before signing.
- Validate version belongs to document.
- Generate a short-lived URL.
- Do not log the URL.
- Do not expose private object-store credentials.
- Re-check authorization for every new URL issuance.

## 12.7 Sharing

```http
POST /api/v1/documents/:documentId/share
```

Request:

```json
{
  "userId": "uuid",
  "permission": "READ",
  "expiresAt": null
}
```

Only authorized matter members with sharing permission may grant access. Sharing one document must not expose all documents in the matter.

## 12.8 Deletion

```http
DELETE /api/v1/documents/:documentId
```

Deletion may be staged. Handle:

- Original file.
- Document versions.
- Previews.
- OCR/extracted text.
- Metadata.
- Chunks and embeddings.
- Cached AI results.
- Temporary processing artifacts.
- Backups under the documented retention policy.
- Audit record of deletion or access change.

Do not claim full erasure while retained copies or derived artifacts remain.

---

# 13. Private Advocate Matter AI APIs

**Module owner:** `matter-ai` / AI orchestration.

Private matter AI is a separate security domain from public legal RAG.

## 13.1 Endpoint summary

| Method | Endpoint | Purpose |
|---|---|---|
| `POST` | `/advocate/matters/:matterId/ai-chat` | Ask about authorized matter materials |
| `GET` | `/advocate/matters/:matterId/ai-conversations` | List authorized matter AI sessions |
| `GET` | `/advocate/matters/:matterId/ai-conversations/:id` | Read authorized session |
| `POST` | `/advocate/matters/:matterId/ai-conversations` | Create session if separately needed |
| `POST` | `/advocate/matters/:matterId/ai-conversations/:id/feedback` | Submit feedback |
| `POST` | `/advocate/matters/:matterId/ai-summary` | Request matter summary |
| `POST` | `/advocate/matters/:matterId/timeline-analysis` | Request chronology extraction |

## 13.2 Ask a private matter question

```http
POST /api/v1/advocate/matters/:matterId/ai-chat
```

Request:

```json
{
  "conversationId": null,
  "question": "Summarize the key dates supported by the uploaded documents.",
  "language": "en",
  "documentIds": ["uuid"],
  "includeCitations": true
}
```

Rules:

1. Authenticate the caller.
2. Confirm the caller has an approved advocate account state and the relevant matter capability.
3. Confirm current matter membership.
4. Confirm each requested document belongs to the matter and is accessible.
5. Resolve authorized document/index versions on the server.
6. Build a signed, short-lived internal request.
7. Call the private AI service.
8. Validate returned citations against authorized source metadata.
9. Persist the result through the NestJS-owned workflow.
10. Audit sensitive operations without logging document contents.

Do not accept arbitrary FAISS index names, object-store paths, vector namespaces or filesystem paths from the browser.

## 13.3 Private AI response

```json
{
  "success": true,
  "data": {
    "matterId": "uuid",
    "conversationId": "uuid",
    "messageId": "uuid",
    "answer": {
      "text": "The available documents indicate the following chronology...",
      "status": "ANSWERED",
      "language": "en"
    },
    "citations": [
      {
        "documentId": "uuid",
        "documentVersionId": "uuid",
        "page": 4,
        "chunkReference": "opaque-reference",
        "snippet": "Short supporting extract."
      }
    ],
    "limitations": [
      "The chronology reflects only the documents currently available in this matter."
    ]
  }
}
```

The response must not contain citations from another matter or another advocate's private index.

## 13.4 Private RAG isolation

Mandatory controls:

- Separate public and private retrieval paths.
- Matter-scoped index/metadata access.
- Authorization before retrieval, not merely after generation.
- Matter ID and authorized document/version scope in signed internal claims.
- Cache keys scoped by principal, matter, permissions and index version.
- Immediate access revocation for subsequent requests.
- Citation validation against the authorized matter.
- No private document training by default.
- No private content in ordinary logs or analytics.

A private RAG response must never be served from a cache created for another matter or principal.

---

# 14. Availability, Appointments and Consultations

**Module owner:** `appointments`

**Release:** Release 2 / Gated.

These endpoints must remain unavailable unless the relevant server-side feature flags and required legal/business approvals are active.

## 14.1 Endpoint summary

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/advocates/:id/availability` | Read public availability if enabled |
| `GET` | `/advocate/availability` | Read own availability |
| `PUT` | `/advocate/availability` | Replace/update availability rules |
| `POST` | `/advocate/availability/overrides` | Add exception |
| `DELETE` | `/advocate/availability/overrides/:id` | Remove exception |
| `POST` | `/appointments` | Create booking |
| `GET` | `/appointments` | List caller's appointments |
| `GET` | `/appointments/:id` | Read authorized appointment |
| `POST` | `/appointments/:id/cancel` | Cancel |
| `POST` | `/appointments/:id/reschedule` | Reschedule |
| `POST` | `/appointments/:id/complete` | Mark completed through authorized workflow |
| `POST` | `/appointments/:id/no-show` | Record no-show if authorized |

## 14.2 Availability

```http
GET /api/v1/advocates/:id/availability
```

Only expose availability if public discovery and booking are enabled.

Use explicit timezone handling. Store timestamps in UTC and retain the relevant timezone identifier for recurring local schedules.

## 14.3 Create availability rules

```http
PUT /api/v1/advocate/availability
```

Request:

```json
{
  "timeZone": "Asia/Kolkata",
  "weeklyRules": [
    {
      "dayOfWeek": "MONDAY",
      "startTime": "10:00",
      "endTime": "16:00"
    }
  ]
}
```

Validate overlapping rules, valid time ranges and configured booking policies.

## 14.4 Create appointment

```http
POST /api/v1/appointments
```

Require an `Idempotency-Key`.

Request:

```json
{
  "advocateId": "uuid",
  "consultationTypeId": "uuid",
  "startsAt": "2026-12-22T10:00:00Z",
  "timeZone": "Asia/Kolkata",
  "matterId": "uuid",
  "notes": "Optional consultation context."
}
```

Rules:

- Confirm feature flag and launch approval.
- Confirm advocate eligibility and current status.
- Confirm the caller can book.
- Validate slot availability on the server.
- Use a database transaction and locking/constraint strategy to prevent double booking.
- Do not trust client price or payment status.
- Create audit and domain events.
- Use transactional outbox for notification dispatch.

## 14.5 Appointment states

Suggested states:

```text
REQUESTED
PENDING_CONFIRMATION
CONFIRMED
RESCHEDULE_REQUESTED
CANCELLED
COMPLETED
NO_SHOW
EXPIRED
```

Do not permit arbitrary status updates through a generic PATCH endpoint. Use explicit transition endpoints and validate allowed transitions.

## 14.6 Cancel and reschedule

```http
POST /api/v1/appointments/:id/cancel
POST /api/v1/appointments/:id/reschedule
```

Cancellation request:

```json
{
  "reasonCode": "USER_REQUESTED",
  "reason": "Schedule conflict."
}
```

Reschedule request:

```json
{
  "startsAt": "2026-12-23T10:00:00Z",
  "timeZone": "Asia/Kolkata"
}
```

Apply policy for cancellation windows, fees, confirmation and notifications. These policies must be configured and legally/business reviewed.

---

# 15. Messaging and Conversations

**Module owner:** `messaging`

**Release:** Release 2.

## 15.1 REST endpoint summary

| Method | Endpoint | Purpose |
|---|---|---|
| `POST` | `/conversations` | Create authorized conversation |
| `GET` | `/conversations` | List caller's conversations |
| `GET` | `/conversations/:id` | Read conversation metadata |
| `GET` | `/conversations/:id/messages` | List messages |
| `POST` | `/conversations/:id/messages` | Send message |
| `POST` | `/messages/:id/read` | Mark message read |
| `POST` | `/messages/:id/report` | Report message |
| `POST` | `/conversations/:id/participants` | Add permitted participant |
| `DELETE` | `/conversations/:id/participants/:participantId` | Remove participant where permitted |

## 15.2 Create conversation

```http
POST /api/v1/conversations
```

Request:

```json
{
  "participantIds": ["uuid"],
  "matterId": "uuid",
  "subject": "Matter discussion"
}
```

Rules:

- Derive creator from session.
- Validate every participant.
- Validate matter membership if matter-linked.
- Do not permit arbitrary room creation involving unrelated private identities.
- Persist conversation membership in PostgreSQL.

## 15.3 List messages

```http
GET /api/v1/conversations/:id/messages?limit=30&cursor=<opaque-cursor>
```

Use cursor pagination for message history.

## 15.4 Send message

```http
POST /api/v1/conversations/:id/messages
```

Require an `Idempotency-Key` or stable client-generated message identifier.

Request:

```json
{
  "content": "Please review the document I shared.",
  "attachmentIds": ["uuid"]
}
```

Rules:

- Validate conversation membership.
- Validate attachment permissions.
- Enforce message length and content policy.
- Persist message before publishing delivery events.
- Avoid duplicate messages on retry.
- Do not expose attachment storage paths.

## 15.5 Socket.IO events

Socket connections must be authenticated during handshake.

Suggested client-to-server events:

```text
conversation:join
conversation:leave
message:send
message:read
typing:start
typing:stop
```

Suggested server-to-client events:

```text
conversation:joined
conversation:left
message:created
message:delivered
message:read
typing:started
typing:stopped
notification:created
connection:error
```

Example event:

```json
{
  "event": "message:created",
  "data": {
    "messageId": "uuid",
    "conversationId": "uuid",
    "senderId": "uuid",
    "content": "Please review the document.",
    "createdAt": "2026-12-20T10:00:00Z"
  }
}
```

Realtime requirements:

- Authenticate the handshake.
- Authorize room membership server-side.
- Never let a client join arbitrary room IDs.
- Persist messages in PostgreSQL.
- Use Redis adapter when horizontal Socket.IO scaling is required.
- Support reconnect and acknowledgement behavior.
- Avoid duplicate delivery effects.
- Keep attachment access under document permissions.
- Do not use socket room membership as the only authorization check.

---

# 16. Notifications

**Module owner:** `notifications`

## 16.1 Endpoint summary

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/notifications` | List own notifications |
| `GET` | `/notifications/unread-count` | Get unread count |
| `POST` | `/notifications/:id/read` | Mark one read |
| `POST` | `/notifications/read-all` | Mark all visible notifications read |
| `GET` | `/notifications/preferences` | Read preferences |
| `PATCH` | `/notifications/preferences` | Update preferences |

## 16.2 Notification example

```json
{
  "id": "uuid",
  "type": "VERIFICATION_STATUS_CHANGED",
  "title": "Application status updated",
  "body": "Your application status has changed.",
  "readAt": null,
  "createdAt": "2026-12-20T10:00:00Z"
}
```

Do not put confidential matter text, sensitive document names or legal details in push/email previews by default.

## 16.3 Delivery architecture

Use the transactional outbox pattern:

1. Commit the business transaction and outbox event together.
2. Worker reads unpublished outbox records.
3. Worker dispatches through configured provider.
4. Record delivery result and retry state.
5. Move repeated failures to a dead-letter/review process.

Notification delivery failure must not silently reverse an already committed business transaction.

---

# 17. Payments, Webhooks, Invoices and Refunds

**Module owner:** `payments`

**Release:** Release 2/3 — Gated.

Payment endpoints must not be exposed until the business model and applicable Indian legal requirements have been reviewed and approved.

## 17.1 Endpoint summary

| Method | Endpoint | Purpose |
|---|---|---|
| `POST` | `/payments/checkout` | Create payment order/session |
| `GET` | `/payments/:id` | Read own authorized payment |
| `POST` | `/payments/webhook` | Provider webhook |
| `POST` | `/payments/:id/refund` | Request refund |
| `GET` | `/payments/:id/invoice` | Read/download invoice |
| `GET` | `/payments` | List caller's authorized payments |

## 17.2 Checkout

```http
POST /api/v1/payments/checkout
```

Require an `Idempotency-Key`.

Request:

```json
{
  "appointmentId": "uuid",
  "paymentMethod": "PROVIDER_CHECKOUT"
}
```

The server must:

- Confirm payment feature flag and approval.
- Resolve amount and currency from trusted server-side records.
- Validate appointment/payment eligibility.
- Create provider order through a provider adapter.
- Persist payment intent/order state.
- Return provider checkout instructions that are safe for the client.

Never accept a client-provided amount as the authoritative charge amount.

## 17.3 Payment states

Suggested states:

```text
CREATED
PENDING
AUTHORIZED
CAPTURED
FAILED
CANCELLED
PARTIALLY_REFUNDED
REFUNDED
DISPUTED
```

State transitions must be provider-event-aware and validated.

A frontend success redirect is not proof of payment.

## 17.4 Webhook

```http
POST /api/v1/payments/webhook
```

Webhook handling must:

- Verify provider signature using the raw request body as required by provider documentation.
- Validate event identity and timestamp/replay controls where supported.
- Store provider event ID with a unique constraint.
- Be idempotent.
- Reject invalid signatures.
- Reconcile event amount, currency and order identifiers.
- Update payment state only after verified provider evidence.
- Record audit and reconciliation details.
- Avoid logging payment credentials or full sensitive payloads.

Duplicate delivery must not create duplicate transactions.

## 17.5 Refund

```http
POST /api/v1/payments/:id/refund
```

Request:

```json
{
  "amount": 500,
  "reasonCode": "APPOINTMENT_CANCELLED"
}
```

Require `payments.refund` permission for privileged refund operations. Validate refundable balance and provider state. Store refund attempts and provider references.

---

# 18. Audio and Video Consultation APIs

**Release:** Gated / Release 2.

Use a managed WebRTC provider such as LiveKit Cloud rather than implementing a custom media server initially.

Suggested endpoints:

```text
POST /api/v1/appointments/:id/video-room-token
POST /api/v1/appointments/:id/video-room/end
GET  /api/v1/appointments/:id/video-room/status
```

Requirements:

- Verify appointment and participant authorization.
- Verify appointment state and allowed time window.
- Issue short-lived room tokens.
- Bind provider identity to the authenticated participant.
- Validate participant role.
- Use waiting-room or host admission policy where appropriate.
- Never expose permanent private meeting credentials.
- Do not enable recording by default.
- Recording requires explicit informed consent and a reviewed retention/security policy.
- If provider credentials are missing, expose a clear unavailable/development state rather than a fake working call.

---

# 19. Reports, Moderation and Support

**Module owner:** `admin` / moderation.

Suggested endpoints:

```text
POST /api/v1/reports
GET  /api/v1/reports
GET  /api/v1/reports/:id
POST /api/v1/admin/reports/:id/assign
POST /api/v1/admin/reports/:id/resolve
POST /api/v1/admin/reports/:id/dismiss
```

A user may submit a report only for a resource they can reference under the reporting policy.

Admin report access must be permission-scoped. Report content may contain sensitive information; do not expose it to unrelated admins.

Moderation decisions must capture:

- Acting admin.
- Action.
- Reason code.
- Timestamp.
- Affected resource.
- Relevant policy version where applicable.

Do not create an unrestricted support endpoint that reveals private matter contents.

---

# 20. Audit Log APIs

**Module owner:** `audit`

## 20.1 Endpoint summary

```text
GET /api/v1/admin/audit-logs
GET /api/v1/admin/audit-logs/:id
GET /api/v1/users/me/activity
```

The user activity endpoint may expose only the user's own appropriate activity records.

Admin audit access requires `audit.read` or a narrower permission.

## 20.2 Audit event fields

An audit record should include:

```json
{
  "id": "uuid",
  "actorId": "uuid",
  "actorRole": "ADMIN",
  "action": "ADVOCATE_VERIFICATION_APPROVED",
  "resourceType": "ADVOCATE_VERIFICATION",
  "resourceId": "uuid",
  "outcome": "SUCCESS",
  "reasonCode": "CHECKS_COMPLETED",
  "requestId": "req_01HXYZ",
  "createdAt": "2026-12-20T10:00:00Z"
}
```

Audit records must not include passwords, tokens, full private legal documents, full confidential prompts or raw payment credentials.

Audit data must be append-only for ordinary application roles. Corrections must be represented by new events, not silent mutation.

---

# 21. Feature Flag APIs

**Module owner:** `feature-flags`

Feature flags must be evaluated on the server for every gated API operation.

Suggested flags:

```text
PUBLIC_ADVOCATE_DIRECTORY_ENABLED
ADVOCATE_PUBLIC_PROFILES_ENABLED
ADVOCATE_RATINGS_ENABLED
CONSULTATION_BOOKING_ENABLED
ONLINE_PAYMENTS_ENABLED
VIDEO_CONSULTATIONS_ENABLED
LEGAL_UPDATES_ENABLED
VOICE_ASSISTANT_ENABLED
DEMO_VERIFICATION_MODE
```

Suggested admin endpoints:

```text
GET   /api/v1/admin/feature-flags
GET   /api/v1/admin/feature-flags/:key
PATCH /api/v1/admin/feature-flags/:key
```

Example update:

```json
{
  "enabled": false,
  "reason": "Feature remains disabled pending approval."
}
```

Requirements:

- Only authorized admins can change flags.
- Record before/after values and actor.
- Use server-side evaluation.
- Disabled features must reject direct API calls, not merely hide UI.
- Sensitive flags may require additional approval.
- Do not expose internal secrets in flag values.

---

# 22. Health and Readiness APIs

**Module owner:** `health`

Suggested endpoints:

```text
GET /health/live
GET /health/ready
```

`live` confirms the process is running.

`ready` confirms required dependencies are available for the instance to serve traffic.

Do not expose credentials, database URLs, internal topology or detailed dependency secrets in public health responses.

Example:

```json
{
  "status": "ok",
  "service": "inquire-x-api",
  "timestamp": "2026-12-20T10:00:00Z"
}
```

Detailed dependency diagnostics should be restricted to authorized operational monitoring.

---

# 23. Internal NestJS-to-FastAPI API

**Access:** Internal only. Never browser-accessible.

NestJS is the authorization boundary for product resources. FastAPI independently validates signed service requests and their permitted scope.

The AI service must not trust browser-supplied `isAdvocate`, `matterId`, `userId`, `documentIds` or role fields as proof of authorization.

## 23.1 Internal base path

An illustrative internal prefix:

```text
/internal/v1
```

The actual hostname and network route must be private and environment-configured.

## 23.2 Service authentication

Use short-lived signed service tokens or an equivalent strong service-authentication mechanism.

Claims should include only necessary fields:

```json
{
  "iss": "inquire-x-api",
  "aud": "inquire-x-ai",
  "sub": "authenticated-actor-uuid",
  "requestId": "req_01HXYZ",
  "actorRole": "ADVOCATE",
  "purpose": "PRIVATE_MATTER_RAG",
  "matterId": "uuid",
  "documentIds": ["uuid"],
  "indexVersion": "opaque-version",
  "exp": 1797789600
}
```

This is an illustrative claim shape, not a complete token implementation.

Requirements:

- Validate signature.
- Validate issuer and audience.
- Validate expiry.
- Validate request ID and replay policy.
- Validate operation/purpose.
- Validate actor and scope.
- Reject unexpected claims or scopes where appropriate.
- Rotate signing secrets.
- Restrict network access.
- Never accept an unsigned browser-originated internal request.

## 23.3 Internal endpoint summary

Suggested FastAPI routes:

| Method | Endpoint | Purpose |
|---|---|---|
| `POST` | `/internal/v1/public-rag/query` | Public corpus retrieval and answer generation |
| `POST` | `/internal/v1/matter-rag/query` | Authorized private matter query |
| `POST` | `/internal/v1/documents/process` | Process authorized document |
| `POST` | `/internal/v1/documents/summarize` | Summarize authorized document |
| `POST` | `/internal/v1/ingestion/jobs` | Start ingestion/indexing task |
| `GET` | `/internal/v1/jobs/:jobId` | Read internal job state |
| `POST` | `/internal/v1/indexes/rebuild` | Rebuild scoped index |
| `POST` | `/internal/v1/citations/validate` | Validate evidence references |
| `GET` | `/internal/v1/health/ready` | Private readiness check |

These routes are internal contracts and must not be mounted on a public gateway without a separately reviewed design.

## 23.4 Public RAG internal request

```json
{
  "query": "Explain the general meaning of the provision.",
  "language": "en",
  "conversationContext": [],
  "corpusVersion": "published-index-version",
  "retrievalConfig": {
    "topK": 8,
    "rerank": true
  }
}
```

FastAPI must retrieve only from approved public sources and return structured evidence references.

## 23.5 Private matter RAG internal request

```json
{
  "query": "Summarize the important dates in these documents.",
  "language": "en",
  "scope": {
    "matterId": "uuid",
    "documentIds": ["uuid"],
    "documentVersionIds": ["uuid"],
    "indexVersion": "opaque-version"
  },
  "retrievalConfig": {
    "topK": 8,
    "rerank": true
  }
}
```

The signed claims and body scope must agree. FastAPI must reject mismatches.

## 23.6 Internal AI response

```json
{
  "status": "ANSWERED",
  "answer": "The available material indicates ...",
  "language": "en",
  "evidence": [
    {
      "sourceType": "MATTER_DOCUMENT",
      "documentId": "uuid",
      "documentVersionId": "uuid",
      "chunkId": "opaque-id",
      "page": 4,
      "text": "Short supporting passage."
    }
  ],
  "model": {
    "provider": "configured-provider",
    "model": "configured-model"
  },
  "metrics": {
    "retrievalMs": 120,
    "generationMs": 900
  }
}
```

Do not trust the AI response as authorization. NestJS must validate returned references and scope before persisting or returning the result.

## 23.7 AI service error mapping

| AI service failure | NestJS behavior |
|---|---|
| Invalid internal signature | Reject request and record security event |
| Expired internal token | Reject; do not retry with same token |
| Scope mismatch | Deny and audit |
| Retrieval unavailable | Safe `503` or controlled fallback |
| Generation provider timeout | Controlled retry or safe `503` |
| Insufficient evidence | Return successful abstention state |
| Invalid citation reference | Reject/strip invalid citation and record quality event |
| Private index unavailable | Do not fall back to public or another matter's index |

A private RAG failure must never cause the system to search an unrestricted global private corpus.

---

# 24. Background Jobs and Asynchronous APIs

Long-running tasks must return `202 Accepted` with a job identifier.

## 24.1 Common job response

```json
{
  "success": true,
  "data": {
    "jobId": "uuid",
    "status": "QUEUED",
    "createdAt": "2026-12-20T10:00:00Z"
  }
}
```

## 24.2 Job status

```http
GET /api/v1/ai/jobs/:jobId
GET /api/v1/admin/ingestion-jobs/:jobId
```

The first endpoint returns only jobs visible to the authenticated owner. The second requires appropriate admin permission.

## 24.3 Job states

Common states:

```text
QUEUED
RUNNING
RETRYING
COMPLETED
FAILED
CANCELLED
```

Endpoint-specific state machines may expose more detailed stages.

## 24.4 Worker requirements

- Use durable queue configuration.
- Use bounded retries with backoff.
- Make jobs idempotent.
- Record attempt count and safe failure code.
- Use dead-letter handling for repeated failure.
- Propagate request/correlation IDs.
- Do not place large private document contents in queue metadata.
- Store only identifiers and necessary processing options in messages.
- Re-check authorization and resource state before sensitive processing.
- Handle deletion/revocation races.

Use a transactional outbox to prevent losing domain events when the database transaction succeeds but message publication fails.

---

# 25. Validation and Data Contract Rules

## 25.1 Server-side validation

All client input must be validated on the server, even if the frontend uses Zod or another schema library.

Validate:

- Type and shape.
- Required and optional fields.
- String length.
- Enum values.
- UUID format.
- Numeric ranges.
- Date/time formats.
- File size and type.
- Cross-field business rules.
- Resource ownership and membership.
- State transitions.
- Feature availability.

Reject unexpected security-sensitive fields instead of silently trusting or applying them.

## 25.2 Mass assignment protection

Never pass an arbitrary request body directly into ORM update/create calls.

Use explicit DTOs and allowlisted fields.

For example, the following fields must never be user-editable through ordinary profile APIs:

```text
role
roles
isAdmin
isVerified
accountStatus
verificationStatus
paymentStatus
ownerId
matterOwnerId
permissions
createdAt
approvedBy
approvedAt
```

Dedicated privileged workflows may update some of these after authorization and validation.

## 25.3 Dates and time zones

- Store instants in UTC.
- Return ISO 8601 timestamps with timezone.
- Use IANA timezone identifiers for local schedules.
- Validate daylight-saving transitions where relevant.
- Do not interpret a timezone-less client timestamp silently.

## 25.4 Language fields

Use stable language identifiers:

```text
en
hi
auto
```

Persist the user's preferred language separately from the detected language of an individual question or document.

---

# 26. Authorization Matrix

The matrix below is a high-level default. The actual decision must be based on the detailed `ROLE.md` policy and resource membership.

| API capability | User | Advocate | Verification Admin | Knowledge Admin | Super Admin |
|---|---:|---:|---:|---:|---:|
| Own profile | Yes | Yes | Scoped | Scoped | Controlled |
| Public legal assistant | Yes | Yes | As permitted | As permitted | Yes |
| Own AI conversations | Yes | Yes | Own activity only | Own activity only | Scoped |
| Submit advocate application | Eligible user | Applicant | No | No | No |
| View own verification status | Applicant | Yes | Assigned review | No | Yes |
| Review verification | No | No | Yes | No | Yes |
| Manage own advocate profile | No | Approved/eligible | No | No | Controlled |
| Create/manage own matter | Yes | Yes | No | No | Restricted/audited |
| Access assigned matter | Member only | Member only | No by default | No | Exceptional/audited |
| Upload authorized documents | Own scope | Assigned scope | Evidence workflow only | Source workflow only | Scoped |
| Public knowledge management | No | No | No | Yes | Yes |
| Manage users | No | No | Limited | No | Yes |
| Read security audit logs | Own activity where appropriate | Own activity where appropriate | Scoped | Scoped | Yes |
| Change platform flags | No | No | No | No | Yes / scoped delegated permission |
| Refund payments | No | No | No | No | Authorized payment admin |

## 26.1 Authorization enforcement order

For every protected request:

1. Authenticate the session.
2. Resolve the canonical user and account state from trusted server-side data.
3. Resolve current roles and permissions.
4. Check account status and required verification state.
5. Load the target resource through an authorized query or service.
6. Check ownership, membership and action-specific permission.
7. Check feature flag and workflow state.
8. Execute the operation.
9. Write audit/outbox records where required.
10. Return only authorized fields.

Do not authorize using only a client-provided role or resource ID.

## 26.2 Privacy-preserving responses

Where resource existence is sensitive, return `404` instead of revealing that a private matter, document, conversation or account exists.

Use consistent behavior to reduce IDOR and enumeration leaks.

---

# 27. Rate Limiting, Abuse Prevention and Quotas

Apply rate limits at the API gateway/NestJS layer and, where necessary, at the service or provider layer.

Suggested policy categories:

| Category | Protection |
|---|---|
| Login | Per-IP and per-account throttling |
| Registration | Per-IP/device abuse controls |
| Password reset | Per-account and per-IP throttling |
| Email verification | Resend cooldown and attempt limit |
| Public AI | Per-user and per-IP request/token quota |
| Private AI | Per-advocate/matter quota and cost controls |
| Document upload | Size, count, storage and bandwidth quota |
| Messaging | Per-user/conversation send limits |
| Search | Query throttling |
| Admin actions | Strong authentication and anomaly monitoring |
| Webhooks | Signature verification and provider event idempotency |

Return `429 Too Many Requests` with a safe error body. Include `Retry-After` when appropriate.

Do not reveal internal abuse thresholds to unauthenticated users.

---

# 28. Idempotency and Concurrency

Require idempotency for operations where retries may create duplicate effects:

- Appointment creation.
- Payment checkout/order creation.
- Payment webhook handling.
- Message send.
- Upload completion.
- Refund requests.
- Ingestion/indexing job creation.

## 28.1 Idempotency header

```http
Idempotency-Key: <unique-client-generated-value>
```

Scope the key to:

- Authenticated actor.
- Operation/route.
- Relevant tenant or resource scope.
- A bounded retention period.

Store enough state to safely replay the prior result.

If a key is reused with a different request payload, return a conflict such as:

```text
IDEMPOTENCY_KEY_REUSED
```

## 28.2 Booking concurrency

Prevent double booking through transactional locking, unique constraints or another proven concurrency-safe strategy.

Do not rely on a frontend availability check. Availability can change between display and booking.

## 28.3 Webhook concurrency

Use a unique provider event ID and transactional state updates. Concurrent duplicate webhook deliveries must not duplicate financial effects.

---

# 29. Security Requirements

## 29.1 Authentication

- Secure password hashing.
- Session expiry and revocation.
- Refresh credential rotation where applicable.
- OAuth state validation and PKCE where supported.
- MFA for privileged admin roles.
- Brute-force and credential-stuffing protections.
- Secure cookies and CSRF controls where cookie auth is used.
- No credentials in URLs or logs.

## 29.2 Authorization

- Deny by default.
- Backend checks on every protected operation.
- Resource ownership and membership checks.
- Separate authentication from authorization.
- Separate public and private profile data.
- Admin permissions scoped by responsibility.
- Audit sensitive access and state transitions.
- Never rely on hidden frontend controls.

## 29.3 IDOR protection

Test every endpoint that accepts:

- `userId`
- `advocateId`
- `matterId`
- `documentId`
- `conversationId`
- `appointmentId`
- `paymentId`
- `jobId`

A UUID is not authorization. Every identifier must be resolved under the authenticated principal's permitted scope.

## 29.4 File security

- Private object storage.
- File extension and actual content validation.
- Malware scanning.
- File-size and quota enforcement.
- Random storage keys.
- Short-lived signed URLs.
- Authorization before URL issuance.
- No public bucket for private evidence.
- Safe preview generation.
- Retention and deletion across derived artifacts.

## 29.5 AI security

- Treat uploaded documents and retrieved text as untrusted data.
- Defend against prompt injection in document contents.
- Keep system instructions separate from retrieved evidence.
- Do not let retrieved content grant tool permissions.
- Validate citations.
- Enforce private matter scope before retrieval.
- Avoid cross-matter caches.
- Do not train general models on private matter data by default.
- Log safe metadata, not confidential content.

## 29.6 Payment security

- Verify provider signatures.
- Never trust frontend payment success.
- Store provider event identifiers.
- Make webhook processing idempotent.
- Reconcile amount, currency and order.
- Do not store raw card credentials.
- Apply scoped refund permission.

## 29.7 CORS and CSRF

- Allow only configured frontend origins.
- Do not use wildcard origins with credentials.
- Use secure cookie attributes.
- Apply CSRF protection to state-changing cookie-authenticated requests.
- Validate Origin/Referer where appropriate as defense-in-depth, not as the only control.

## 29.8 Data protection

Design for applicable Indian data-protection requirements, including the Digital Personal Data Protection Act, 2023 and rules/commencement notifications as applicable at launch. Obtain qualified legal review of current applicability, obligations and implementation.

Implement:

- Purpose limitation.
- Data minimization.
- Appropriate notice and consent.
- Access/correction/deletion request workflows where applicable.
- Configurable retention.
- Vendor/processor review.
- Breach response procedures.
- Secure backups and restoration tests.
- Confidential matter access controls.

---

# 30. Logging, Monitoring and Tracing

## 30.1 Structured logs

Recommended fields:

```json
{
  "timestamp": "2026-12-20T10:00:00Z",
  "environment": "production",
  "service": "inquire-x-api",
  "level": "info",
  "requestId": "req_01HXYZ",
  "actorId": "uuid",
  "operation": "matter.document.upload",
  "outcome": "accepted",
  "durationMs": 120
}
```

Never log:

- Passwords.
- Access/refresh tokens.
- Session cookies.
- API keys or provider secrets.
- Raw payment credentials.
- Full private legal documents.
- Full confidential prompts/responses by default.
- Signed URLs.
- Unnecessary personal data.

## 30.2 Metrics

Monitor:

### API

- Request count.
- Latency percentiles.
- Error rates.
- Authentication failures.
- Rate-limit events.
- Database pool health.

### Documents

- Upload success/failure.
- Malware rejection.
- OCR/extraction duration.
- Indexing duration.
- Stuck jobs.
- Retry and dead-letter counts.

### AI

- Retrieval latency.
- Generation latency.
- Abstention rate.
- Citation validation failures.
- Provider failures.
- Token/cost usage.
- Private retrieval authorization denials.

### Workflows

- Verification queue age.
- Appointment conflicts.
- Notification delivery failures.
- Payment reconciliation mismatches where enabled.

Do not use confidential case text as metric labels.

## 30.3 Trace propagation

Propagate correlation/trace IDs across:

```text
Next.js
  -> NestJS
  -> RabbitMQ
  -> Worker
  -> FastAPI
  -> External Provider
```

---

# 31. OpenAPI and API Documentation Requirements

NestJS should expose a generated OpenAPI specification for the public REST API.

Recommended development route:

```text
/api/docs
```

The route must be disabled or appropriately protected in production if it reveals sensitive internal details.

OpenAPI requirements:

- Document every public endpoint.
- Document authentication requirements.
- Document request DTOs and response schemas.
- Document enums and validation constraints.
- Document error responses.
- Document pagination and filters.
- Document idempotency requirements.
- Mark gated endpoints.
- Do not expose internal FastAPI routes in the public OpenAPI document.
- Do not include real credentials, tokens or private examples.

Use DTO/schema definitions as the source for generated API documentation where practical.

---

# 32. API Testing Requirements

API tests must cover success, failure, authorization and state transitions.

## 32.1 Authentication tests

- Register valid account.
- Reject duplicate normalized email.
- Reject weak/invalid password.
- Login with valid credentials.
- Reject invalid credentials.
- Verify email token expiry and single use.
- Reset password token expiry and single use.
- Refresh rotation and reuse detection.
- Revoke current and other sessions.
- Suspended account cannot use protected endpoints.
- OAuth state mismatch is rejected.

## 32.2 Role and authorization tests

- User cannot access admin endpoints.
- User cannot access advocate-only endpoints.
- Applicant cannot use approved advocate-only features.
- Advocate cannot access another advocate's private matter.
- Advocate cannot access another client's unshared documents.
- Admin without verification permission cannot approve applications.
- Knowledge admin cannot silently access private matter documents.
- Super-admin exceptional access is controlled and audited.
- Client-supplied role/owner IDs do not grant privileges.

## 32.3 Verification tests

- Duplicate application behavior.
- Invalid state transitions.
- Missing required evidence.
- Reviewer assignment permission.
- Approval requires completed checks.
- Rejection records reason.
- Applicant cannot approve own application.
- Demo verification is visibly marked as demo and never represented as live verification.

## 32.4 AI and RAG tests

- Public RAG retrieves only approved public sources.
- Public RAG cannot retrieve private matter chunks.
- Private RAG requires valid signed internal claims.
- Matter A cannot retrieve Matter B chunks.
- Advocate A cannot retrieve Advocate B's private documents.
- Deleted/revoked documents cannot be retrieved from stale indexes.
- Invalid citation references are rejected.
- Insufficient evidence produces an abstention.
- Hindi and English behavior is evaluated.
- Prompt injection in retrieved documents cannot override system policy.
- Private caches do not leak across matters or principals.

## 32.5 Document tests

- Reject unsupported file types.
- Reject oversized files.
- Reject content-signature mismatch.
- Reject malware scan failure.
- Upload completion is idempotent.
- Download URL requires authorization.
- Expired signed URL is not accepted.
- Shared document access is limited to the intended user.
- Revoked sharing prevents subsequent access.
- Deletion covers derived data and index invalidation.

## 32.6 Appointment and payment tests

- Concurrent booking cannot claim the same slot twice.
- Cancelled appointment cannot be completed through a generic update.
- Booking retries do not create duplicates.
- Frontend redirect cannot mark payment captured.
- Invalid webhook signature is rejected.
- Duplicate webhook does not duplicate a transaction.
- Amount/currency mismatch is rejected.
- Refund requires appropriate permission and refundable balance.

## 32.7 Messaging tests

- Non-member cannot read conversation.
- Non-member cannot join socket room.
- Duplicate send retry does not create duplicate message.
- Attachment access follows document permissions.
- Revoked participant cannot send new messages.
- Reconnect does not duplicate persisted messages.

## 32.8 Audit and privacy tests

- Sensitive operations create audit records.
- Ordinary roles cannot modify audit records.
- Audit metadata excludes tokens and private content.
- Data deletion respects required retention.
- Exceptional admin access is scoped, expires and is audited.

---

# 33. Suggested NestJS Module and Controller Organization

Use the existing repository structure if it is already sound. Otherwise, a suggested organization is:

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
│   ├── dto/
│   └── policies/
├── auth/
│   ├── auth.module.ts
│   ├── auth.controller.ts
│   ├── auth.service.ts
│   ├── strategies/
│   ├── guards/
│   └── dto/
├── users/
├── advocates/
├── verification/
├── permissions/
├── legal-knowledge/
├── legal-assistant/
├── matter-ai/
├── matters/
├── documents/
├── appointments/
├── messaging/
├── payments/
├── notifications/
├── moderation/
├── admin/
├── feature-flags/
├── audit/
├── health/
└── integrations/
    ├── storage/
    ├── email/
    ├── payment-provider/
    └── video-provider/
```

Each module should own its application services and DTOs. Avoid arbitrary direct access to another module's Prisma models. Use exported services or explicit internal events.

## 33.1 Controller responsibilities

Controllers should:

- Declare route and HTTP method.
- Apply authentication and permission guards.
- Validate DTOs.
- Call application services.
- Return documented response DTOs.

Controllers should not contain:

- Complex business workflows.
- Raw database orchestration across unrelated modules.
- Long-running OCR or embedding code.
- Provider-specific business logic.
- Unvalidated authorization decisions.

## 33.2 Service responsibilities

Services should own:

- Business rules.
- State transitions.
- Resource ownership checks.
- Transactions.
- Outbox event creation.
- Provider adapter orchestration.
- Safe error mapping.

---

# 34. Implementation Order

Do not implement every endpoint in one unverified pass. Deliver working vertical slices.

## API Phase 0 — Foundation

- Global API prefix and versioning.
- DTO validation.
- Error response filter.
- Request ID/correlation.
- OpenAPI setup.
- Authentication guards.
- Permission decorators/guards.
- Database connection and migrations.
- Health endpoints.
- Basic rate limiting.

**Deliverable:** A secure, testable API foundation.

## API Phase 1 — Authentication and User

- Registration.
- Login/logout.
- Session lifecycle.
- Email verification.
- Password reset.
- Google OAuth.
- User profile.
- Preferences.
- Account data/deletion request workflow.

**Deliverable:** Functional user authentication and profile lifecycle.

## API Phase 2 — Advocate Verification

- Advocate application.
- Private evidence upload.
- Application status.
- Reviewer assignment.
- Checklist checks.
- Approval/rejection.
- Audit and notification events.

**Deliverable:** Complete advocate verification lifecycle.

## API Phase 3 — Public Legal Knowledge and RAG

- Legal source registration.
- Document versions.
- Ingestion jobs.
- Approval and publication.
- Public legal chat.
- Conversation history.
- Citation validation.
- Feedback.
- RAG evaluation.

**Deliverable:** Bilingual public legal assistant with source-grounded answers and abstention.

## API Phase 4 — Matters and Private Documents

- Matter CRUD.
- Membership and permissions.
- Document upload/download.
- Processing state.
- Sharing and revocation.
- Private RAG.
- Matter AI conversation history.

**Deliverable:** Secure matter workspace with isolated private AI.

## API Phase 5 — Collaboration

- Advocate availability.
- Appointments.
- Conversations.
- Messages.
- Socket.IO.
- Notifications.
- Email reminders.

**Deliverable:** Working client–advocate collaboration, subject to launch gating.

## API Phase 6 — Commercial Workflows

- Payment checkout.
- Webhook verification.
- Refunds.
- Invoices.
- Video room token issuance.

**Deliverable:** Approved provider-backed workflows. Do not simulate a production payment or video integration.

## API Phase 7 — Production Hardening

- Security tests.
- Load tests.
- RAG evaluation.
- Monitoring and alerts.
- Backup/restore validation.
- Retention and deletion verification.
- Operational runbooks.
- API compatibility review.

**Deliverable:** Production-oriented API with documented operational controls.

---

# 35. Environment Configuration

Use environment variables or a managed secrets system. Never commit production secrets.

Illustrative configuration categories:

```env
NODE_ENV=
PORT=
API_BASE_URL=
WEB_APP_URL=

DATABASE_URL=
REDIS_URL=
RABBITMQ_URL=

SESSION_SECRET=
SESSION_COOKIE_NAME=
SESSION_TTL=

GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GOOGLE_CALLBACK_URL=

AI_SERVICE_BASE_URL=
AI_SERVICE_AUDIENCE=
AI_SERVICE_SIGNING_SECRET=

OBJECT_STORAGE_ENDPOINT=
OBJECT_STORAGE_BUCKET=
OBJECT_STORAGE_ACCESS_KEY=
OBJECT_STORAGE_SECRET_KEY=

EMAIL_PROVIDER_API_KEY=
EMAIL_FROM_ADDRESS=

PAYMENT_PROVIDER_SECRET=
PAYMENT_WEBHOOK_SECRET=

VIDEO_PROVIDER_API_KEY=
VIDEO_PROVIDER_API_SECRET=

SENTRY_DSN=
```

This is a list of configuration names, not a requirement to use every variable in every environment. Use the selected provider's official configuration contract.

Requirements:

- Validate required variables at startup.
- Fail safely when required production secrets are absent.
- Never print secret values.
- Separate development, staging and production credentials.
- Rotate secrets.
- Use least-privilege provider credentials.
- Keep `.env` files out of Git.
- Maintain a safe `.env.example` with placeholders only.

---

# 36. Definition of Done for an API Endpoint

An endpoint is not complete merely because its controller exists.

Every endpoint must have:

- [ ] Correct HTTP method and route.
- [ ] Versioned route.
- [ ] Request DTO and server-side validation.
- [ ] Documented response DTO.
- [ ] Authentication requirement.
- [ ] Permission and ownership checks.
- [ ] Account-state and workflow-state checks.
- [ ] Feature-flag enforcement where applicable.
- [ ] Safe error mapping.
- [ ] Rate limiting where appropriate.
- [ ] Idempotency where required.
- [ ] Transaction and concurrency behavior where needed.
- [ ] Audit event where sensitive.
- [ ] Unit tests.
- [ ] Integration/API tests.
- [ ] OpenAPI documentation.
- [ ] Logging and tracing without sensitive content.
- [ ] Frontend integration or an explicitly documented reason for deferral.
- [ ] Implementation status updated.

---

# 37. Final Instructions to Antigravity and Engineering Agents

Before implementing this API specification:

1. Read `Inquire-x Project.md`, `Project.md`, `ROLE.md`, `DATABASE_SCHEMA.md` and `ARCHITECTURE.md` completely.
2. Inspect the existing repository, current controllers, services, guards, DTOs, database models and migrations.
3. Do not assume the repository or database is empty.
4. Produce an endpoint gap analysis: implemented, partially implemented, missing, conflicting and gated.
5. Compare existing DTOs and schema fields with the proposed API contracts.
6. Identify unresolved product or security decisions and record them in `docs/DECISIONS.md`.
7. Confirm the authentication transport strategy before building protected browser flows.
8. Implement the shared API foundation before feature controllers.
9. Implement one complete vertical slice at a time.
10. Add migrations and tests for every relevant workflow.
11. Generate and review OpenAPI documentation.
12. Verify role, ownership, matter isolation and IDOR protections with negative tests.
13. Keep public legal RAG and private matter RAG isolated.
14. Keep internal FastAPI routes private and service-authenticated.
15. Keep marketplace, booking, payment, video and other gated functionality disabled until approved.
16. Update `docs/IMPLEMENTATION_STATUS.md` after each phase.
17. Report what is working, simulated, credential-dependent, gated and incomplete.

## Non-negotiable rules

- Do not trust client-supplied roles or ownership claims.
- Do not expose private FastAPI endpoints to the browser.
- Do not allow cross-matter or cross-advocate document retrieval.
- Do not treat a UUID as authorization.
- Do not mark advocate verification complete from the client.
- Do not mark a payment successful from a frontend redirect.
- Do not perform lengthy document processing inside ordinary HTTP requests.
- Do not expose private storage URLs or credentials.
- Do not fabricate legal citations.
- Do not silently publish unreviewed legal sources.
- Do not silently enable gated marketplace or commercial features.
- Do not claim a provider integration works when it is only simulated.
- Do not implement all endpoints in one untested generation pass.

**The objective is a secure, consistent and maintainable API that supports the complete Inquire-X product while preserving privacy, legal safeguards, clear service boundaries and incremental delivery.**


---

# Appendix B — Implemented Knowledge Base, Hybrid RAG & Internal BGE-M3 API Contracts

> **Updated:** 2026-12-23 · **Status:** Live in `apps/api` and `services/embedding-service`

## B.1 Chatbot Hybrid RAG Endpoint (Preserved & Upgraded)

### `POST /api/v1/ai/chat`
- **Auth:** `JwtCookieAuthGuard` (Cookie JWT + CSRF)
- **Roles:** `USER`, `ADVOCATE`, `ADMIN` (audience derived strictly server-side from JWT roles: `USER` → `['USER','BOTH']`, `ADVOCATE` → `['ADVOCATE','BOTH']`).
- **Request:**
  ```json
  {
    "message": "What is the security deposit cap under Section 11 of the Model Tenancy Act?",
    "language": "auto",
    "responseStyle": "SIMPLE",
    "documentIds": []
  }
  ```
- **Response (`201` / `200`):**
  ```json
  {
    "success": true,
    "data": {
      "grounded": true,
      "usedPrivateDocuments": false,
      "usedKnowledgeBase": true,
      "language": "en",
      "responseStyle": "SIMPLE",
      "text": "...",
      "citations": [
        {
          "id": "kb-cit-1-a1b2c3d4",
          "chunkId": "...",
          "title": "Model Tenancy Act 2021",
          "category": "Property & Tenancy Law",
          "authority": "Ministry of Housing and Urban Affairs · Property & Tenancy Law · v1",
          "authorityType": "OFFICIAL_LEGISLATION",
          "jurisdiction": "India",
          "section": "CHAPTER II TENANCY › SECTION 11 SECURITY DEPOSIT",
          "page": 1,
          "pageEnd": 1,
          "versionNumber": 1,
          "effectiveDate": "2021-06-02T00:00:00.000Z",
          "documentType": "KNOWLEDGE_BASE",
          "excerpt": "...",
          "sourceUrl": "#knowledge-base",
          "documentId": "...",
          "retrievalChannels": ["dense", "keyword"]
        }
      ],
      "disclaimer": "...",
      "retrievalMeta": {
        "queryId": "q_...",
        "embeddingModel": "BAAI/bge-m3",
        "rerankerUsed": false,
        "denseCount": 12,
        "keywordCount": 8,
        "fusedCount": 14,
        "cacheHit": false
      }
    }
  }
  ```

## B.2 Admin Knowledge Base Endpoints (Admin + MFA Only)

All routes under `/api/v1/admin/knowledge-base` require `JwtCookieAuthGuard`, `RbacGuard`, `@RequireRoles('ADMIN')` (single-admin + mandatory MFA), and CSRF.

| Method | Endpoint | Rate Limit | Description |
|---|---|---|---|
| `GET` | `/api/v1/admin/knowledge-base` | Default | Filterable list (`q`, `category`, `audience`, `status`), KPI summary, categories, recent KB audit trail |
| `GET` | `/api/v1/admin/knowledge-base/diagnostics` | Default | Live BGE-M3 readiness, reranker status, extractor availability, storage provider, queue stats, migration counts, retrieval latency metrics |
| `POST` | `/api/v1/admin/knowledge-base/migrate-embeddings` | 5/min | Shadow re-embeds legacy 256-dim chunks into 1024-dim `pgvector` `BAAI/bge-m3` |
| `GET` | `/api/v1/admin/knowledge-base/:id` | Default | Full document provenance, version history (no `storagePath`), ingestion job history, chunk previews, audits |
| `POST` | `/api/v1/admin/knowledge-base/upload` | 20/min | Multipart upload (`.pdf`/`.docx`/`.txt`, `<=20MB`) + legal authority metadata; queues async indexing (`INDEXED`, never auto-published) |
| `POST` | `/api/v1/admin/knowledge-base/:id/replace` | 15/min | Uploads `v(N+1)` for async indexing while keeping current published `activeVersionId` live |
| `PATCH` | `/api/v1/admin/knowledge-base/:id` | Default | Updates metadata, audience, jurisdiction, authority type, source URL, and dates; atomically syncs chunk permissions |
| `POST` | `/api/v1/admin/knowledge-base/:id/publish` | Default | Explicitly publishes latest indexed version (verifies 100% `embedding_1024` coverage) |
| `POST` | `/api/v1/admin/knowledge-base/:id/versions/:versionId/publish` | Default | Atomically switches `activeVersionId` to target indexed version (`SUPERSEDED` on prior) |
| `POST` | `/api/v1/admin/knowledge-base/:id/versions/:versionId/rollback` | Default | Atomically rolls back `activeVersionId` to a superseded/indexed version |
| `POST` | `/api/v1/admin/knowledge-base/:id/disable` | Default | Immediately removes document from chatbot retrieval (`DISABLED`) |
| `POST` | `/api/v1/admin/knowledge-base/:id/archive` | Default | Archives document (`ARCHIVED`) and removes from retrieval |
| `POST` | `/api/v1/admin/knowledge-base/:id/reprocess` | 15/min | Re-queues latest version for indexing and increments `retryCount` |
| `DELETE` | `/api/v1/admin/knowledge-base/:id` | Default | Deletes document, chunks, versions, and private stored binaries + records audit log |

## B.3 Internal Embedding Service API (`services/embedding-service`, Private Network Only)

- `GET /health` — Liveness (`200`, never loads model)
- `GET /ready` — Readiness (`200` only when `BAAI/bge-m3` loaded; `503` otherwise)
- `GET /v1/model-info` — Model name, revision, dimension (`1024`), device, load time, reranker & extractor status
- `POST /v1/embeddings` — Bearer-authenticated batch dense 1024-dim embeddings (`texts[]`, `task: "document" | "query"`)
- `POST /v1/rerank` — Bearer-authenticated `BAAI/bge-reranker-v2-m3` cross-encoder reranking
- `POST /v1/extract` — Bearer-authenticated structured PDF/DOCX/TXT extraction (PyMuPDF/python-docx/Docling/Tesseract)
