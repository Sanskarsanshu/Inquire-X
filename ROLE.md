# Inquire-X — Role & Permission Specification

**Document:** `ROLE.md`  
**Product:** Inquire-X  
**Purpose:** Define the responsibilities, capabilities, permissions, restrictions, and workflows for the three platform roles: User, Advocate, and Admin.

---

## 1. Purpose and Core Access Principles

Inquire-X has three primary roles:

1. **User** — a person seeking legal information, discovering advocates, and managing legal consultations.
2. **Advocate** — a verified legal professional who manages their professional profile, consultations, client matters, and private matter-specific knowledge.
3. **Admin** — an authorized platform operator responsible for verification, moderation, platform configuration, safety, and operational oversight.

The role system must be enforced by the backend. Hiding a button or page in the frontend is not authorization.

### 1.1 Non-negotiable authorization principles

- Apply **deny by default**: a role may perform only actions explicitly granted to it.
- Enforce authorization on every protected API endpoint and resource operation.
- Never trust a role, user ID, advocate ID, matter ID, or ownership claim supplied by the client without checking it against the authenticated session and database.
- Users must never access another user's private profile data, consultations, messages, or documents.
- Advocates must access only matters and client data to which they have been explicitly assigned or granted access.
- Admin access must be permission-scoped and audited. Admin status must not silently grant unrestricted access to private legal documents or consultation content.
- Separate **authentication** (who is signed in) from **authorization** (what that identity may do).
- Use server-side checks for ownership, matter membership, verification status, payment state, and workflow state.
- Record security-sensitive actions in an audit log.
- Do not expose private information in logs, analytics, error messages, URLs, or notification previews.

### 1.2 Role and account states

A role describes what an account is allowed to do. An account state describes whether it may currently use those capabilities.

Suggested states:

| Role | Possible states |
|---|---|
| User | Active, Suspended, Deactivated, Pending deletion |
| Advocate | Draft, Verification pending, Changes requested, Approved, Rejected, Suspended, Deactivated |
| Admin | Active, Suspended, Deactivated |

An advocate account must not receive public advocate privileges merely because registration is complete. Advocate capabilities that depend on professional status remain locked until verification is approved.

---

# 2. User Role

## 2.1 Role objective

The User is the client or public visitor who wants to understand a legal issue, find an appropriate advocate, and obtain professional help.

The platform should make it easy for a user to:

- Ask general legal-information questions in English or Hindi.
- Understand AI-generated answers with relevant legal sources and limitations.
- Find advocates by practice area, location, language, experience, availability, and price.
- Request and manage consultations.
- Communicate with an advocate after a consultation or matter relationship is established.
- Share relevant documents securely.
- Review completed consultations.

The User role is not a legal professional role and must not be able to publish or manage advocate credentials.

## 2.2 Registration and profile

A User can:

- Register using supported authentication methods.
- Verify their email address and/or phone number, where configured.
- Sign in, sign out, and securely reset their password.
- Add and edit their name, profile photo, preferred language, city/state, and contact details.
- Set notification preferences.
- View and manage active sessions, where supported.
- Request account deactivation or deletion, subject to legal retention obligations and platform policy.

A User cannot:

- Mark their own account as an Advocate or Admin.
- Change their own role through profile settings or API requests.
- Access another user's account or private profile.
- Bypass required identity or contact verification.

Collect only the personal information required for the service. Do not require a user to disclose sensitive case facts during basic registration.

## 2.3 Public legal-information assistant (RAG)

A User can:

- Ask legal-information questions in English or Hindi.
- Select or change the response language.
- Ask follow-up questions within the same conversation.
- View relevant legal provisions, source references, citations, and source links returned by retrieval.
- See when the system cannot find sufficiently reliable information.
- Receive a clear recommendation to consult a qualified advocate when the issue is complex, urgent, fact-specific, or high-risk.
- View and manage their own conversation history, subject to retention settings.
- Delete conversations where supported by the platform's retention policy.

The legal assistant must:

- Clearly label its responses as **general legal information, not a substitute for advice from a qualified advocate**.
- Avoid claiming that an answer guarantees a legal outcome.
- Distinguish retrieved legal text from AI-generated explanation.
- Prefer primary and authoritative legal sources.
- Display source metadata such as title, court/authority, section or case reference, jurisdiction, publication/effective date where available, and link.
- State when the jurisdiction is unknown or when the available sources may not apply.
- Avoid inventing case names, section numbers, quotations, citations, or legal rules.
- Communicate uncertainty and abstain when reliable supporting material is unavailable.
- Not expose private advocate matter documents or another user's information in public answers.

The public RAG knowledge base is separate from advocate-private matter knowledge bases. A User's public question must never retrieve from a private matter corpus.

## 2.4 Advocate discovery

A User can:

- Browse approved and publicly listed advocates.
- Search and filter by practice area, location, language, experience, consultation type, availability, and fee range.
- View an advocate's approved public profile.
- View publicly displayable qualifications, enrollment details, experience, services, languages, consultation fees, and ratings.
- View available appointment slots.
- Save or shortlist advocates, if the feature is enabled.
- Report a profile or raise a platform concern.

A User must only see advocates whose profiles have been approved and whose listing is currently enabled. Verification-pending, rejected, or suspended advocates must not appear as bookable public listings.

A User cannot view private verification documents, internal admin notes, or another advocate's private client information.

## 2.5 Consultation booking and management

A User can:

- Select an advocate and an available consultation service.
- View the service description, duration, fee, cancellation terms, and consultation mode before booking.
- Request or book an available time slot, according to the booking policy.
- Complete payment through the configured payment provider.
- View booking status and payment status.
- Reschedule or cancel within the applicable policy.
- Join an authorized online consultation using a secure, time-limited joining mechanism.
- View past and upcoming consultations.
- Raise a payment, booking, or service issue with platform support.

Suggested consultation states:

`Requested → Accepted → Payment pending → Confirmed → In progress → Completed`

Alternative terminal or exception states may include:

`Declined`, `Cancelled by user`, `Cancelled by advocate`, `Payment failed`, `No-show`, `Refund pending`, `Refunded`, and `Disputed`.

The implementation must define valid state transitions and enforce them on the server. A client must not be able to mark a consultation as completed, paid, refunded, or accepted by changing a request payload.

## 2.6 Chat and document sharing

A User can:

- Start or access a conversation only when permitted by the consultation or matter workflow.
- Send and receive messages in an authorized conversation.
- Share supported documents with the assigned advocate.
- View, download, or remove their own uploaded documents where policy permits.
- See document upload status and basic file metadata.
- Receive notifications about new messages, appointment changes, and document requests.

Security requirements:

- Verify conversation membership for every message read/write.
- Verify matter membership and document permissions for every file operation.
- Use private object storage and short-lived signed download URLs.
- Validate file type and size; do not trust the filename or browser-provided MIME type.
- Scan uploaded files for malware where supported.
- Prevent public indexing and predictable public file URLs.
- Do not include document contents in email, push, or SMS notifications.
- Keep document access logs for sensitive operations.

A User cannot access an advocate's private notes, internal matter analysis, other clients' files, or documents shared in unrelated matters.

## 2.7 Ratings and reviews

A User can:

- Submit a rating and review only for an eligible completed consultation.
- Edit or remove a review within the review policy.
- Report abusive or inappropriate content.

The platform must prevent:

- Reviews for consultations that did not occur or are not eligible.
- Duplicate reviews for the same consultation.
- Advocates reviewing themselves or manipulating their own ratings.
- Public display of confidential case facts in reviews without appropriate moderation and privacy controls.

## 2.8 User dashboard

The User dashboard should provide:

- Profile and account settings.
- Recent legal-assistant conversations.
- Upcoming and past consultations.
- Booking and payment history.
- Messages and notifications.
- Shared documents.
- Saved advocates, if enabled.
- Reviews and support requests.

## 2.9 User permissions summary

| Capability | User |
|---|---|
| Manage own profile | Yes |
| Ask public legal RAG questions | Yes |
| View public legal sources | Yes |
| Browse approved advocates | Yes |
| Book consultations | Yes |
| Pay consultation fees | Yes |
| Access own consultations | Yes |
| Access authorized chat | Yes |
| Upload documents to own authorized matter | Yes |
| Access another user's matter | No |
| Access advocate-private notes or RAG | No |
| Approve advocate profiles | No |
| Manage platform users or settings | No |

---

# 3. Advocate Role

## 3.1 Role objective

The Advocate is a legal professional who uses Inquire-X to present an approved professional profile, receive consultation requests, communicate with clients, manage assigned matters, and use private AI-assisted research over documents they are authorized to access.

An Advocate is not automatically verified when they register. The platform must distinguish an advocate's submitted claims from credentials that have been reviewed and approved.

Inquire-X should not imply that platform verification guarantees the quality of legal advice or the outcome of a case.

## 3.2 Advocate registration and verification

An Advocate can:

- Create an advocate account.
- Submit professional and contact information.
- Submit required enrollment and identity details.
- Upload the documents required by the platform's verification policy.
- Provide practice areas, jurisdictions served, languages, experience, office location, consultation modes, and professional biography.
- Submit the profile for review.
- View verification status and admin feedback.
- Correct information and resubmit when changes are requested.
- Update non-sensitive profile information after approval, subject to re-review rules.

Potential verification information may include:

- Full legal name.
- State Bar Council and enrollment number.
- Enrollment certificate or other accepted proof.
- Identity and contact verification.
- Additional professional evidence required by the platform's policy.

The exact verification checklist and legal acceptance criteria must be confirmed against applicable Bar Council rules and current Indian requirements. Do not treat an uploaded document as verified merely because it exists.

### Verification workflow

`Draft → Submitted → Under review → Approved`

Possible alternate states:

- `Changes requested`
- `Rejected`
- `Suspended`
- `Expired / Re-verification required`

Only an `Approved` and active Advocate may access public listing and client-facing professional features. If a material credential expires or is challenged, the platform may restrict listing or require re-verification.

## 3.3 Professional profile management

An approved Advocate can:

- Create and update a public professional profile.
- Add a professional photo, biography, practice areas, languages, experience, and service locations.
- Define consultation types, durations, fees, and modes.
- Set availability and working hours.
- Block unavailable time slots.
- View their public profile as users see it.
- Request changes to fields that require admin approval.

The Advocate cannot:

- Approve their own verification.
- Change verification status.
- Falsify ratings, completed consultation counts, or platform badges.
- View internal verification notes or another advocate's submitted documents.
- Publish claims or credentials that violate platform policy.

Material changes to enrollment details or credentials should trigger re-verification or admin review.

## 3.4 Availability and consultation management

An Advocate can:

- Configure available appointment slots.
- Set consultation duration, service type, fee, and online/offline mode.
- Receive consultation requests.
- Accept or decline requests within the allowed workflow.
- View confirmed upcoming consultations.
- Request rescheduling or cancellation according to policy.
- Mark a consultation as completed or report a no-show, subject to server-side rules and any required client confirmation.
- View their own consultation and payout/payment summaries, according to the payment model.

The platform must prevent double booking and enforce slot locking/transactional booking logic. The Advocate must not be able to change payment records or issue refunds directly unless a separately authorized financial workflow explicitly permits it.

## 3.5 Client and matter management

An Advocate can:

- View clients associated with their authorized consultations or matters.
- Create or access a matter when permitted by the product workflow.
- Add matter title, category, jurisdiction, status, and relevant dates.
- Maintain matter-specific notes.
- Request documents from the client.
- Upload documents to the matter.
- Organize documents into folders or categories, if supported.
- Track matter activity and consultation history.
- Close or archive a matter according to policy.

An Advocate must only see a client's information after a valid relationship or explicit access grant has been established.

Matter membership must be checked for every request. Knowing a matter ID must never be sufficient to access it.

If multiple advocates are assigned to a matter, access must be explicitly granted and revocable. The system must record who granted access, who received it, when it was granted, and when it was revoked.

## 3.6 Private matter-specific RAG assistant

This is a key Advocate capability and must be implemented as a separate, access-controlled knowledge system.

An Advocate can, for a matter they are authorized to access:

- Upload or select matter documents.
- Trigger document ingestion and processing.
- View document processing status and extraction errors.
- Ask questions grounded in that matter's permitted documents.
- Retrieve relevant passages with document name, page/section, and source references where available.
- Generate summaries, timelines, issue lists, and draft research notes for professional review.
- Ask follow-up questions within the same matter context.
- Remove or exclude documents from future retrieval, subject to retention and audit policy.

### Private RAG isolation requirements

- Each matter's documents and embeddings must be scoped to that matter and its authorized members.
- Retrieval must apply authorization filters before or during retrieval, not merely after generating an answer.
- Public legal RAG must not retrieve private matter documents.
- One advocate's matter RAG must never retrieve another advocate's matter documents unless explicit matter access has been granted.
- A User must never access the Advocate's private RAG interface, prompts, notes, or retrieval results.
- Admins must not have routine unrestricted access to private matter content. Any exceptional access for support, security, or legal compliance must require a defined permission, legitimate purpose, and audit trail.
- Private matter content must not be used to train general models by default.
- Deleting or revoking a document must also address extracted text, chunks, embeddings, cached results, and derived artifacts according to the retention policy.
- AI output must be treated as an aid for professional review, not as a verified legal conclusion.

### Private RAG output requirements

For every answer, where possible:

- Identify the matter context used.
- Cite the source document and page/section or passage.
- Distinguish facts found in documents from AI-generated interpretation.
- State when a fact is missing, inconsistent, or unsupported.
- Avoid inventing facts, dates, parties, evidence, or legal citations.
- Allow the Advocate to inspect source passages before relying on the result.

The Advocate remains responsible for reviewing AI-generated work before communicating it as professional advice.

## 3.7 Client communication

An Advocate can:

- Message clients in authorized conversations.
- Respond to document requests and client questions.
- Share permitted documents and consultation details.
- Receive notifications about bookings, messages, and matter activity.
- Conduct online consultations using the platform's authorized joining workflow.

An Advocate cannot:

- Read unrelated users' conversations.
- Access another advocate's client conversations without explicit assignment.
- Export or share client data outside permitted workflows.
- Use client information for unrelated purposes.
- Record calls by default. If recording is ever supported, it requires clear consent, policy controls, and applicable legal review.

## 3.8 Ratings and professional performance

An Advocate can:

- View ratings and reviews associated with their eligible consultations.
- Respond publicly to reviews if the platform supports responses.
- Report a review for moderation.
- View aggregate performance metrics that do not expose confidential client information.

An Advocate cannot:

- Create or edit a client's review.
- Delete a legitimate review directly.
- Manipulate ratings or mark an uncompleted consultation as eligible.
- Access the identity of a reviewer where the platform's privacy policy does not permit it.

## 3.9 Advocate dashboard

The Advocate dashboard should provide:

- Verification status and profile completeness.
- Public profile management.
- Availability calendar.
- Consultation requests and appointment schedule.
- Client and matter list.
- Matter-specific documents and private RAG workspace.
- Authorized client conversations.
- Reviews and aggregate performance.
- Earnings, payment, and payout information where applicable.
- Notifications and support requests.

## 3.10 Advocate permissions summary

| Capability | Advocate |
|---|---|
| Manage own professional profile | Yes |
| Submit credentials for verification | Yes |
| Approve own verification | No |
| Appear in public search | Only when approved and active |
| Manage own availability | Yes |
| Accept/decline eligible bookings | Yes |
| View assigned clients and matters | Yes |
| Access matter documents | Only with matter authorization |
| Use private matter RAG | Only for authorized matters |
| View another advocate's private matters | No, unless explicitly assigned |
| View public legal RAG | Yes |
| Access another user's unrelated account | No |
| Change ratings or payment records | No |
| Manage platform-wide users/settings | No |

---

# 4. Admin Role

## 4.1 Role objective

The Admin is responsible for the safe and reliable operation of Inquire-X. Admin capabilities include advocate verification, user and advocate account administration, moderation, platform configuration, support, and operational monitoring.

Admin is a privileged role. It must not be treated as an ordinary user account with a single unrestricted `isAdmin` flag.

## 4.2 Admin account security

Admin accounts must:

- Be created or promoted only through a controlled, auditable process.
- Require multi-factor authentication.
- Use strong session controls and short-lived privileged sessions where practical.
- Have rate limits and protections against brute-force login attempts.
- Record sensitive administrative actions in an immutable or tamper-evident audit log.
- Support immediate session revocation when an account is suspended or compromised.

Never allow public registration to create an Admin account. Never allow a User or Advocate to promote themselves to Admin.

## 4.3 Admin permission model

Use granular permissions rather than assuming every Admin needs every capability.

Suggested permission groups:

- `advocate.review`
- `advocate.approve`
- `advocate.reject`
- `advocate.suspend`
- `user.view_limited`
- `user.suspend`
- `user.restore`
- `content.moderate`
- `support.manage`
- `legal_sources.manage`
- `platform.settings.manage`
- `payments.view`
- `payments.refund`
- `audit.view`
- `security.manage`

The exact permission names can be adapted to the implementation, but authorization must remain granular.

For a small initial release, a single Super Admin may hold all administrative permissions. The architecture should still support narrower roles later.

## 4.4 Advocate verification management

An Admin with the required permissions can:

- View the advocate verification queue.
- Review submitted profile information and verification documents.
- Check completeness and consistency against the platform's verification checklist.
- Approve an advocate.
- Reject an application with a reason.
- Request additional information or corrected documents.
- Suspend or disable a listing when a credible issue requires review.
- Require re-verification after material profile or credential changes.
- View the history of verification decisions.

Every decision must record:

- Admin identity.
- Advocate account.
- Action taken.
- Timestamp.
- Reason or review note.
- Relevant document/version references, without copying sensitive contents into general logs.

The platform must not describe its own review as a guarantee of professional competence or legal outcome.

## 4.5 User and Advocate account administration

An Admin with the relevant permissions can:

- Search accounts using permitted identifiers.
- View limited account and status information needed for support or safety.
- Suspend or restore accounts under documented policy.
- Review user-submitted reports.
- Handle account access and verification support requests.
- Initiate account deletion workflows where policy and law permit.
- View relevant security events and account status history.

Admin account access should follow least privilege. Routine support should not require access to private legal documents, private RAG content, or full message bodies.

## 4.6 Content and platform moderation

An Admin with moderation permissions can:

- Review reported public profiles, reviews, and other user-generated public content.
- Remove or restrict content that violates platform policy.
- Request edits or issue warnings.
- Handle abuse, impersonation, spam, fraud, and harassment reports.
- Record moderation reasons and appeal status.
- Apply proportionate sanctions.

Private client-advocate communications must not be routinely monitored. Access to private content, if exceptionally necessary to investigate a serious report or meet a legal obligation, must follow a documented process, be narrowly scoped, and be audited.

## 4.7 Legal knowledge-base administration

If the product allows Admins to manage the public legal corpus, authorized Admins can:

- Add or register trusted legal-source documents.
- Review source metadata and provenance.
- Trigger ingestion, re-indexing, or removal.
- Correct metadata and document version information.
- Monitor ingestion failures and stale sources.
- Maintain source categories, jurisdictions, and effective dates.
- Review retrieval quality and report incorrect or unsupported answers.

Controls must include:

- Source provenance and traceability.
- Version history.
- Effective-date and jurisdiction metadata.
- A way to mark superseded or repealed material.
- Review before a source is promoted to the production corpus, where appropriate.
- Audit logs for additions, modifications, and removals.

An Admin managing the public corpus must not thereby gain access to advocate-private matter corpora.

## 4.8 Consultation, payment, and dispute support

An Admin with the relevant permissions can:

- View booking status and non-sensitive transaction metadata.
- Investigate booking conflicts and payment failures.
- Handle support tickets and disputes.
- Initiate refunds only through an authorized payment workflow.
- Review cancellation and refund policy compliance.
- Reconcile platform transaction records with the payment provider, where supported.

An Admin must not directly edit payment-provider records or mark a payment successful without verified provider confirmation. Refunds and financial adjustments must be recorded with actor, reason, amount, transaction reference, and timestamp.

## 4.9 Platform configuration and operations

An Admin with configuration permissions can manage:

- Supported languages and localization settings.
- Practice-area categories and searchable filters.
- Consultation types and platform policies.
- Notification templates and delivery settings.
- Public legal-source configuration.
- Feature flags and maintenance mode.
- Rate limits and abuse controls.
- Operational dashboards and service health indicators.

Secrets, API keys, database credentials, and model-provider credentials must be stored in a secure secrets manager or environment configuration, never exposed in the Admin UI or client bundle.

High-impact configuration changes should require confirmation and be logged. Critical changes may require two-person approval in a later production version.

## 4.10 Audit and security oversight

An Admin with audit/security permissions can:

- View administrative audit events.
- Investigate suspicious sign-in and access patterns.
- Revoke compromised sessions.
- Review rate-limit and abuse alerts.
- Track privileged actions.
- Export permitted operational reports.

Audit logs should capture at least:

- Actor and role.
- Action and target resource.
- Timestamp.
- Outcome.
- Reason or ticket reference where applicable.
- Request/correlation ID.
- Relevant before/after metadata for administrative changes, excluding secrets and unnecessary sensitive content.

Audit logs must not store passwords, authentication tokens, full payment credentials, or unnecessary copies of legal documents and message bodies.

## 4.11 Admin dashboard

The Admin dashboard should provide:

- Advocate verification queue and status overview.
- User and Advocate account administration.
- Report and moderation queue.
- Support and dispute queue.
- Consultation and payment operational summaries.
- Public legal-source ingestion and health status.
- Platform configuration.
- Security and audit events.
- Service health and error monitoring.

Dashboard data must be filtered by the Admin's permissions. Sensitive details should be hidden unless a specific permission and workflow require them.

## 4.12 Admin permissions summary

| Capability | Admin |
|---|---|
| Review advocate applications | With `advocate.review` |
| Approve/reject advocates | With corresponding permission |
| Suspend advocate listings | With `advocate.suspend` |
| View limited user account data | With `user.view_limited` |
| Suspend/restore accounts | With corresponding permission |
| Moderate public reviews/profiles | With `content.moderate` |
| Manage public legal corpus | With `legal_sources.manage` |
| View payment metadata | With `payments.view` |
| Issue refunds | With `payments.refund` |
| Change platform settings | With `platform.settings.manage` |
| View audit logs | With `audit.view` |
| Read private matter documents by default | No |
| Use an Advocate's private RAG by default | No |
| Read all private chats by default | No |
| Promote own account to Super Admin | No |

---

# 5. Cross-Role Workflows

## 5.1 Advocate onboarding

1. Advocate registers and verifies required contact details.
2. Advocate completes professional profile and submits required credentials.
3. Account enters `Verification pending`.
4. Admin reviews the submission.
5. Admin approves, rejects, or requests changes.
6. On approval, the advocate's public listing and eligible professional capabilities become available.
7. Material credential changes may trigger re-verification.

## 5.2 User-to-Advocate consultation

1. User searches approved advocates.
2. User views the advocate's public profile, service, fee, and cancellation terms.
3. User selects an available slot.
4. Backend validates slot availability and creates a booking in the correct initial state.
5. Payment is processed through the configured provider, if prepayment is required.
6. Booking becomes confirmed only after the required acceptance and verified payment conditions are satisfied.
7. User and Advocate receive appropriate notifications.
8. Both parties access the consultation through authorized routes.
9. Consultation is completed or moved to an exception state.
10. User may submit an eligible review.

## 5.3 Matter creation and private document access

1. A valid consultation or explicit workflow establishes the client-advocate relationship.
2. An authorized Advocate creates or opens a matter.
3. User and Advocate receive only the access appropriate to their relationship.
4. User uploads documents to the authorized matter.
5. Backend validates the upload, stores it privately, and records ownership and matter association.
6. The ingestion pipeline extracts text, performs OCR if required, and creates matter-scoped chunks and embeddings.
7. Only authorized matter members can retrieve those chunks.
8. Access changes, document deletion, or matter closure trigger the appropriate retrieval and retention controls.

## 5.4 Admin handling of a reported issue

1. User or Advocate submits a report.
2. Report enters a restricted moderation/support queue.
3. Admin reviews the minimum information necessary.
4. If private content access is exceptionally required, the system requires a specific permission, reason, and audit event.
5. Admin records the decision and any action.
6. Relevant parties receive an appropriate notification without exposing confidential information.
7. Appeal or follow-up is handled under platform policy.

---

# 6. Data Ownership and Visibility Matrix

This matrix is a product-level baseline. Implement resource-level checks in addition to role checks.

| Resource | User | Advocate | Admin |
|---|---|---|---|
| Own profile | Read/write | Read/write own profile | Limited, permission-based |
| Other user's private profile | No | No, unless needed for assigned matter | Limited, permission-based |
| Public approved advocate profile | Read | Read | Manage, permission-based |
| Advocate verification documents | No | Own submission/status | Review permission only |
| Public legal RAG | Query/read results | Query/read results | Manage corpus, permission-based |
| Public RAG conversation history | Own only | Own only | No routine access |
| Consultation | Own bookings | Assigned bookings | Metadata/support access by permission |
| Chat | Authorized conversations | Authorized conversations | No routine access |
| User-uploaded matter documents | Own authorized matter | Authorized matter only | No routine access |
| Advocate private notes | No | Own authorized matters | No routine access |
| Private matter RAG | No | Authorized matter only | No routine access |
| Ratings/reviews | Submit eligible own review | View/respond/report own reviews | Moderate, permission-based |
| Payment details | Own transaction summary | Own permitted earnings/payout summary | Limited transaction metadata |
| Audit logs | No | No | `audit.view` permission |
| Platform configuration | No | No | `platform.settings.manage` permission |

**Important:** Admin is not synonymous with unrestricted access. Administrative permissions should allow platform operations without creating a universal backdoor into confidential legal matters.

---

# 7. Backend Authorization Requirements

Implement authorization in a centralized, testable layer. Do not scatter inconsistent role checks across frontend components.

## 7.1 Recommended authorization checks

For every protected operation, evaluate the relevant combination of:

1. Authenticated identity.
2. Active account state.
3. Role.
4. Specific permission, where applicable.
5. Resource ownership.
6. Matter or conversation membership.
7. Advocate verification state.
8. Booking/payment/workflow state.
9. Tenant or matter scope.
10. Any required consent or time-limited access grant.

Examples:

- `GET /matters/:matterId/documents` must verify that the signed-in user is an authorized member of that matter.
- `POST /matters/:matterId/ask` must verify Advocate role, active account, matter membership, and access to the matter's private RAG corpus.
- `POST /admin/advocates/:id/approve` must verify an Admin identity with `advocate.approve`.
- `POST /consultations/:id/complete` must verify that the caller is a valid participant and that the consultation is in a completable state.
- `GET /conversations/:id/messages` must verify conversation membership before returning messages.

## 7.2 Prevent privilege escalation

- Never accept `role`, `isAdmin`, `isVerified`, `paymentStatus`, `ownerId`, or similar security-sensitive fields from an ordinary client update.
- Use dedicated backend workflows for role assignment and advocate verification.
- Protect admin routes with both authentication and permission checks.
- Validate object ownership and membership to prevent insecure direct object reference (IDOR) vulnerabilities.
- Avoid relying on frontend route guards as the security boundary.
- Re-check permissions when generating signed file URLs and when serving downloads.
- Invalidate or refresh authorization when an account is suspended or matter access is revoked.

## 7.3 Suggested data model concepts

The final schema may differ, but should represent these concepts explicitly:

- `User`
- `Role` or role claims
- `AdminPermission`
- `AdvocateProfile`
- `AdvocateVerification`
- `Consultation`
- `AvailabilitySlot`
- `Matter`
- `MatterMember` or matter access grant
- `Conversation`
- `ConversationMember`
- `Message`
- `Document`
- `DocumentProcessingJob`
- `MatterEmbedding` or a vector-store record with matter scope
- `Review`
- `Payment`
- `Refund`
- `SupportTicket` / `Report`
- `AuditLog`
- `ConsentRecord`

Do not use a single generic `userId` check for every resource. The relationship between the actor and the specific resource must be explicit.

---

# 8. Minimum Role-Based Test Matrix

These tests are release blockers, not optional polish.

| Test | Expected result |
|---|---|
| User calls an Admin approval endpoint | `403 Forbidden` |
| Advocate attempts to approve own profile | `403 Forbidden` |
| Pending Advocate attempts to accept client bookings | Denied |
| Unapproved Advocate appears in public search | Must not appear |
| User requests another user's matter by guessing its ID | `403` or privacy-preserving `404` |
| Advocate requests a matter they are not assigned to | `403` or privacy-preserving `404` |
| Advocate A queries Advocate B's private matter RAG | Denied; no data leakage |
| Public RAG query attempts to retrieve private matter chunks | No private chunks returned |
| User attempts to call private matter RAG endpoint | `403 Forbidden` |
| User downloads a document from an unrelated matter | Denied |
| Revoked matter member reuses an old signed URL | Access expires or is denied according to the short TTL and storage policy |
| Admin without `payments.refund` attempts a refund | `403 Forbidden` |
| Admin without `audit.view` requests audit logs | `403 Forbidden` |
| Client submits `role: "Admin"` during profile update | Role remains unchanged; request rejected or field ignored safely |
| Client submits `isVerified: true` for an Advocate | Verification remains unchanged |
| User tries to review an uncompleted consultation | Review rejected |
| Two users attempt to book the same slot concurrently | Only one valid booking succeeds |
| Suspended account reuses an existing session | Access is denied or session is revoked |
| Admin accesses private matter content without an approved exceptional workflow | Denied and no content disclosed |

Also test authorization at the service/repository layer where possible, not only through UI or route tests.

---

# 9. UX Rules by Role

- Show navigation and actions relevant to the signed-in role, but treat this only as a usability layer.
- If an Advocate is awaiting verification, show verification progress and the exact next action; do not show active client-management features as if they are usable.
- Explain why an action is unavailable without exposing internal security details.
- Keep User, Advocate, and Admin dashboards clearly separated.
- Do not mix public legal-assistant conversations with private matter workspaces.
- Make the active matter visible in the Advocate's private RAG interface to reduce accidental cross-matter use.
- Require confirmation before destructive actions such as deleting documents, closing matters, suspending accounts, or issuing refunds.
- Use accessible labels, keyboard navigation, responsive layouts, and consistent English/Hindi localization where applicable.

---

# 10. Implementation Guidance for Antigravity

Treat this file as the authoritative role and permission specification for Inquire-X. Before implementing role-dependent pages or APIs:

1. Inspect the existing authentication, database schema, API routes, and frontend routing.
2. Map the current implementation to the three roles and the account states defined here.
3. Identify missing authorization checks and resource ownership relationships.
4. Implement backend authorization before relying on frontend role-based navigation.
5. Implement advocate verification as a real workflow with persistent states and audit history.
6. Implement matter membership and strict private RAG isolation before enabling document-based AI features.
7. Add automated positive and negative authorization tests for every sensitive resource.
8. Document any intentional deviation from this specification in the project implementation notes.

### Do not

- Build three dashboards that only differ visually while sharing unrestricted APIs.
- Trust role values stored only in local storage or supplied by the browser.
- Give every Admin automatic access to private client documents.
- Mix public legal knowledge with private matter documents in one unfiltered vector search.
- Treat advocate registration as professional verification.
- Allow fake bookings, fake payment success, fake reviews, or fake verification badges.
- Use placeholder permissions in production code.
- Claim a feature is complete until its backend authorization, persistence, error handling, and tests work.

---

## 11. Definition of Done

The role system is ready for production review only when:

- Each of the three roles has a separate, clearly defined experience.
- Role and account state are enforced server-side.
- Admin permissions are granular and audited.
- Advocate verification is a persistent, reviewable workflow.
- Users can access only their own resources and explicitly authorized conversations/matters.
- Advocates can access only assigned matters and their own professional data.
- Private matter RAG is isolated from public RAG and from other matters.
- Sensitive document access is private, authorized, and auditable.
- Payment, booking, review, and moderation actions follow valid state transitions.
- Negative authorization tests pass.
- No critical feature depends solely on frontend visibility or client-supplied security fields.

**End of specification.**
