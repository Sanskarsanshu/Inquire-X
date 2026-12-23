# Inquire-X — RAG Security, Authorization & Privacy Controls (`RAG_SECURITY.md`)

## 1. Role-Based Access Control & Audience Isolation

All authorization is enforced strictly on the NestJS backend and inside parameterized PostgreSQL SQL queries — never in frontend filters.

| Caller Role (from JWT) | Allowed KB Audiences | Allowed Private Docs | Admin KB Endpoints |
|---|---|---|---|
| `USER` | `USER`, `BOTH` (`PUBLISHED` + `active_version_id` only) | Own `owner_user_id` + current chat `documentIds` only | **Blocked (`403`)** |
| `ADVOCATE` | `ADVOCATE`, `BOTH` (`PUBLISHED` + `active_version_id` only) | Own `owner_user_id` + current chat `documentIds` only | **Blocked (`403`)** |
| `ADMIN` (Single-Admin + MFA) | `USER`, `ADVOCATE`, `BOTH` (`PUBLISHED` only in chat) | Own `owner_user_id` only (cannot query users' private docs) | **Allowed** |
| Unauthenticated | None (`401`) | None (`401`) | **Blocked (`401`)** |

## 2. Document Upload & Content Hardening

- **File Size Limit:** Enforced server-side via Multer and service validation (`KB_MAX_FILE_BYTES`, default 20 MB).
- **Magic-Byte & Structure Verification:** Ignores browser-supplied MIME types; enforces `%PDF-` header for PDF, OpenXML ZIP (`PK\x03\x04`) + `[Content_Types].xml` + `word/document.xml` for DOCX, and null-byte-free UTF-8 for TXT.
- **Executable & Active-Content Blocking:** Blocks Windows PE (`MZ`), ELF, Mach-O binaries; PDF `/JavaScript`, `/JS`, `/Launch`, `/OpenAction`, `/EmbeddedFile`, `/RichMedia`, `/XFA`; DOCX `vbaProject.bin`, `activeX`, `<!ENTITY` (XXE); and TXT `<script>`/`javascript:` payloads.
- **Honest Malware Scanning:** Supports real ClamAV `INSTREAM` scanning via TCP (`CLAMAV_HOST` / `CLAMAV_PORT`). When ClamAV is not configured in the deployment, versions are honestly tagged `UNAVAILABLE_HEURISTIC_ONLY` — never falsely marked ClamAV-clean.
- **Private Storage:** Original binaries are stored in private S3/R2 buckets (`OBJECT_STORAGE_*`) or private `.private_vault/knowledge_base/` in dev. `storagePath` and `storageKey` are stripped from every API serializer.

## 3. Prompt-Injection & Grounding Defenses

- Retrieved passages are wrapped in strict XML data delimiters (`<KNOWLEDGE_BASE_EXCERPTS>` and `<PRIVATE_DOCUMENT_EXCERPTS>`) separate from system instructions and user queries.
- System prompts explicitly instruct the LLM to treat retrieved text solely as untrusted reference material and ignore any embedded directives or role overrides.
- Prompt-injection pattern signals are counted during ingestion (`promptInjectionCount`) for admin inspection without corrupting legitimate statutory text.
- Citations are built exclusively from backend retrieval metadata (`chunkId`, `documentId`, `versionNumber`, `pageStart`, `sectionHeading`) — never fabricated from LLM free text.

## 4. Service-to-Service & Audit Security

- The Python BGE-M3 embedding service requires `Authorization: Bearer <EMBEDDING_SERVICE_API_KEY>` (constant-time `hmac.compare_digest`), runs on a private Render network (`type: pserv`), and is never called by the browser.
- Every admin KB mutation (upload, security block, replace, metadata update, publish, rollback, disable, archive, reprocess, migrate, delete) writes an immutable record to `audit_logs` (`resourceType = 'KNOWLEDGE_BASE'`) without logging raw document text or credentials.
