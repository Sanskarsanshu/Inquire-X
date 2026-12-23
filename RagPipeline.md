# MASTER IMPLEMENTATION PROMPT — INQUIRE-X PRODUCTION-GRADE LEGAL RAG SYSTEM

## 1. Your Role

Act as a Senior AI/ML Engineer, RAG Architect, Backend Engineer, Database Engineer, Security Engineer and DevOps Engineer.

Your task is to inspect, improve and implement a complete production-oriented Retrieval-Augmented Generation (RAG) system for my existing project, **Inquire-X**.

Do not create a separate demonstration application. Integrate the complete implementation into the existing project.

You must inspect the existing repository, understand the current architecture, identify reusable components, and then implement the best possible solution while preserving existing functionality.

This is a real legal-services platform. Accuracy, security, source attribution, role isolation, document integrity and reliability are more important than simply making the chatbot produce answers.

Do not stop after creating documentation, interfaces, schemas or placeholder services. Implement actual working functionality and verify it.

---

# 2. Existing Project Context

Inquire-X is an existing legal-services platform with three roles:

1. User — people seeking legal information and advocates.
2. Advocate — registered legal professionals who use the platform.
3. Admin — administrators responsible for platform management and verification.

The application already contains:

- User authentication and authorization.
- Advocate authentication and workspace.
- Admin dashboard and management console.
- User-facing public AI chatbot.
- Advocate-facing public AI chatbot.
- Existing NestJS backend.
- Existing React/Next.js frontend.
- Existing Prisma ORM.
- Existing PostgreSQL database.
- Existing private per-chat document RAG functionality.
- Admin-managed Knowledge Base functionality.
- Document upload, processing, indexing and publishing workflows.
- Knowledge Base audience settings.
- Document versions and audit logging.
- Existing chatbot citations and source inspection UI.

The existing Knowledge Base currently has an implementation based on a custom 256-dimensional embedding approach called `inquirex-hybrid-v1`.

The goal is to upgrade this architecture into a complete multilingual, hybrid, legally aware RAG system using BGE-M3.

IMPORTANT:

- Do not assume the above implementation is perfect.
- Verify every feature in the actual codebase.
- Reuse working functionality.
- Do not unnecessarily replace working authentication, chat, UI, database or admin functionality.
- Preserve existing API contracts wherever practical.
- Do not create duplicate Knowledge Base systems.
- Do not break private per-chat document RAG.
- Do not remove existing features simply to make implementation easier.

---

# 3. Primary Architecture

Implement the following architecture.

### Frontend

Existing Inquire-X frontend hosted on Vercel.

Responsibilities:

- User chatbot interface.
- Advocate chatbot interface.
- Admin Knowledge Base management.
- Document upload and processing status.
- Source citations and document previews.
- Chat history and existing UI features.

The frontend must never directly communicate with the embedding model or access private model credentials.

### Main backend

Existing NestJS backend hosted on Render or another cloud provider.

Responsibilities:

- Authentication and RBAC.
- Chat API.
- Knowledge Base API.
- Document processing orchestration.
- Retrieval orchestration.
- Audience and ownership filtering.
- Reranking orchestration.
- LLM orchestration.
- Citation generation.
- Audit logging.
- Rate limiting.
- Background jobs.

### Embedding service

Create a separate Python FastAPI service responsible for running BGE-M3.

Model:

`BAAI/bge-m3`

Responsibilities:

- Generate dense document embeddings.
- Generate dense query embeddings.
- Optionally generate native sparse retrieval representations.
- Support batch embedding.
- Support multilingual queries and documents.
- Return model version and dimensions.
- Provide health and readiness endpoints.

Use 1024-dimensional dense embeddings.

The model should be loaded once when the service starts and reused across requests. Never reload the model for every request.

Keep this service private when deployed on Render. Only the main backend should access it through private networking or an equivalently secured internal connection.

### Database

Use the existing PostgreSQL database with the pgvector extension.

Responsibilities:

- Store document metadata.
- Store document versions.
- Store extracted document structure.
- Store chunks.
- Store 1024-dimensional embeddings.
- Store keyword-search data.
- Store access scopes.
- Store citations and indexing metadata.
- Store ingestion and retrieval audit information.

### File storage

Use private object storage compatible with S3 APIs, such as Amazon S3 or Cloudflare R2.

Do not depend on a temporary application filesystem for production document storage.

Original files must remain private and accessible only through authorized backend operations.

---

# 4. Technology Selection — What to Use and Why

Implement the following technologies, subject to compatibility checks with the existing codebase.

| Technology                            | Responsibility                                     |
| ------------------------------------- | -------------------------------------------------- |
| BGE-M3                                | Multilingual semantic embeddings                   |
| Python                                | Model inference and document-processing service    |
| FastAPI                               | Internal embedding API                             |
| Sentence Transformers / FlagEmbedding | Loading and running BGE-M3                         |
| PostgreSQL                            | Relational metadata and application records        |
| pgvector                              | Dense vector storage and similarity search         |
| PostgreSQL Full-Text Search           | Keyword retrieval                                  |
| Reciprocal Rank Fusion (RRF)          | Combining retrieval results                        |
| BGE Reranker v2 M3                    | Reranking retrieved passages                       |
| Docling                               | Structured document extraction                     |
| PyMuPDF                               | PDF parsing and page-level extraction              |
| python-docx / Docling                 | DOCX processing                                    |
| Tesseract OCR / OCRmyPDF              | Scanned document OCR                               |
| Custom legal-aware chunker            | Section and clause-aware chunking                  |
| Redis + BullMQ                        | Background processing, if no suitable queue exists |
| Existing LLM provider                 | Final answer generation                            |
| RAGAS                                 | RAG evaluation                                     |
| Docker                                | Reproducible deployment                            |

Do not install every library blindly. Inspect current dependencies and choose compatible, maintained versions.

Create a clear separation between:

1. Document extraction.
2. Document normalization.
3. Chunking.
4. Embedding generation.
5. Vector storage.
6. Retrieval.
7. Reranking.
8. Answer generation.
9. Citation construction.
10. Evaluation.

Each stage must have its own service or clearly defined module responsibility.

---

# 5. BGE-M3 Embedding Service

Implement a separate Python service.

Suggested structure:

`services/embedding-service/`

```text
embedding-service/
├── app/
│   ├── main.py
│   ├── config.py
│   ├── model_manager.py
│   ├── embedding_service.py
│   ├── schemas.py
│   ├── security.py
│   └── routes/
│       ├── health.py
│       └── embeddings.py
├── tests/
├── requirements.txt
├── Dockerfile
└── README.md
```

The structure can be adjusted to match repository conventions.

### Model requirements

Use:

`BAAI/bge-m3`

Requirements:

- Dense vector dimension: 1024.
- Multilingual input.
- Batch processing.
- Configurable batch size.
- Model loaded once at startup.
- Configurable CPU/GPU device.
- Configurable maximum input length.
- Input validation.
- Request size limits.
- Timeouts.
- Structured errors.
- Model version reporting.

Do not add query instructions or prefixes unless required by the selected model's official implementation.

### API endpoints

Implement:

**POST /v1/embeddings**

Input:

```json
{
  "texts": [
    "What is the procedure for filing a civil suit?",
    "भारतीय अनुबंध अधिनियम के अंतर्गत अनुबंध क्या है?"
  ],
  "task": "document"
}
```

Output:

```json
{
  "model": "BAAI/bge-m3",
  "dimension": 1024,
  "embeddings": [[0.012, 0.024, 0.031]]
}
```

The real response must contain complete vectors, not abbreviated examples.

Support `document` and `query` tasks for clear application-level intent. Do not introduce incompatible embedding transformations between them.

Also implement:

- `GET /health`
- `GET /ready`
- `GET /v1/model-info`

The health endpoint must not unnecessarily load or reload the model.

### Security

- Require backend-to-service authentication.
- Use a private service network where possible.
- Never expose credentials in frontend code.
- Validate input length and batch size.
- Apply request timeouts and rate limits.
- Do not log complete legal document content.
- Return meaningful errors if model inference fails.

### Performance

- Load model at startup.
- Reuse the model instance.
- Batch document embedding.
- Use configurable concurrency.
- Avoid unnecessary repeated model loading.
- Measure CPU and RAM usage.
- Benchmark actual performance on the target deployment hardware.

Do not claim GPU acceleration unless the deployment actually provides a GPU.

---

# 6. Complete Document Ingestion Pipeline

This is one of the most important parts of the implementation.

When an administrator uploads a document, the system must process it through a reliable ingestion pipeline.

Implement the following stages.

## Stage 1: Document upload

Supported initial formats:

- PDF.
- DOCX.
- TXT.

Set a configurable file-size limit. Retain the existing 20 MB limit unless inspection identifies a justified reason to change it.

Validate:

- Extension.
- MIME type.
- File signature / magic bytes.
- Actual file size.
- Empty files.
- Corrupted files.
- Malformed document structures.
- Duplicate file hashes.

Do not trust the browser-provided MIME type.

Generate a SHA-256 hash for each uploaded file.

Use malware scanning through a real scanner such as ClamAV or an equivalent service where deployment supports it.

If malware scanning is unavailable, mark the scan state as unavailable and do not claim the document has passed malware scanning.

Store original documents in private object storage.

Do not store uploaded files in a publicly accessible directory.

## Stage 2: Document registration

Create the document record and version record.

Maintain:

- Document ID.
- Version ID.
- Title.
- Description.
- Category.
- Tags.
- Audience.
- Jurisdiction.
- Language.
- Document type.
- Source authority.
- Source URL, if available.
- Publication date.
- Effective date.
- Last verified date.
- Uploaded by.
- Upload timestamp.
- File hash.
- Storage key.
- Processing status.
- Version number.

The admin must be able to distinguish official legal sources from internal reference documents and general explanatory material.

Do not invent source authority or legal validity.

## Stage 3: Document extraction

Use Docling as the primary structured extraction tool.

Use PyMuPDF for PDF page-level extraction and fallback handling.

For DOCX, use Docling or python-docx where appropriate.

For TXT, use safe UTF-8 decoding and normalization.

For scanned PDFs:

1. Detect pages with insufficient extractable text.
2. Run OCR using Tesseract or OCRmyPDF.
3. Preserve page numbers.
4. Store OCR confidence where available.
5. Flag pages with poor extraction quality.
6. Allow administrators to inspect extraction problems.

Preserve:

- Headings.
- Subheadings.
- Paragraphs.
- Tables.
- Lists.
- Page numbers.
- Section numbers.
- Article numbers.
- Clause numbers.
- Footnotes where extractable.
- Document hierarchy.

Do not flatten the entire document into one plain-text string.

For tables, preserve row and column relationships. Do not create chunks that contain disconnected table values without their headings.

If extraction fails, mark the version as `FAILED_EXTRACTION`, record the error safely and allow retry.

## Stage 4: Text normalization

Implement careful normalization:

- Normalize Unicode.
- Remove irrelevant repeated headers and footers where reliably detectable.
- Remove duplicate whitespace.
- Preserve punctuation.
- Preserve section numbers.
- Preserve legal citations.
- Preserve dates and amounts.
- Preserve paragraph ordering.
- Preserve multilingual text.

Never remove legally meaningful information during cleanup.

Store the original extracted structure separately from the normalized representation.

---

# 7. Legal-Aware Chunking Engine

Do not use simple arbitrary character slicing as the primary chunking strategy.

Legal documents have structured meaning. A section may contain multiple subsections, clauses, provisos and explanations.

Implement a legal-aware hierarchical chunking engine.

### Chunking rules

First identify document structure:

- Part.
- Chapter.
- Title.
- Section.
- Subsection.
- Article.
- Clause.
- Subclause.
- Rule.
- Regulation.
- Schedule.
- Explanation.
- Proviso.

Use heading-aware recursive chunking.

Recommended starting configuration:

- Target chunk size: approximately 500 tokens.
- Overlap: approximately 75 tokens.
- Minimum chunk size: approximately 100 tokens.
- Maximum chunk size: approximately 800 tokens.

These are initial settings, not fixed truths. Make them configurable and evaluate them on actual legal questions.

### Important rules

1. Keep a complete legal section together whenever reasonably possible.
2. If a section is too large, split it by subsection or clause.
3. Preserve the parent heading in child chunks.
4. Include the Act or document title in the chunk metadata.
5. Preserve section and subsection numbers.
6. Do not split a sentence arbitrarily.
7. Preserve table context.
8. Maintain page-level provenance.
9. Avoid creating very small meaningless chunks.
10. Avoid duplicating excessive content through overlap.

### Example chunk

```json
{
  "documentTitle": "Example Legal Act",
  "chapter": "Chapter II",
  "section": "Section 10",
  "subsection": "(1)",
  "heading": "Conditions for validity",
  "pageStart": 12,
  "pageEnd": 13,
  "content": "Complete extracted legal provision...",
  "language": "en"
}
```

This is an illustrative structure. Use actual extracted values.

### Chunk metadata

Each chunk should contain:

- Chunk ID.
- Document ID.
- Document version ID.
- Chunk index.
- Parent heading.
- Chapter.
- Section.
- Subsection.
- Clause.
- Page start.
- Page end.
- Language.
- Category.
- Audience.
- Jurisdiction.
- Source authority.
- Publication date.
- Effective date.
- Content hash.
- Extraction method.
- Chunking version.
- Embedding model identifier.

Store enough metadata to reconstruct the original location of every passage.

---

# 8. Embedding Generation and Version Management

For each approved chunk:

1. Send the normalized chunk text to the private BGE-M3 service.
2. Generate a dense 1024-dimensional embedding.
3. Validate that the vector contains exactly 1024 finite numeric values.
4. Validate that no NaN or infinite values exist.
5. Store the vector and associated model metadata.
6. Mark the chunk as successfully embedded.

Do not embed empty chunks.

### Embedding metadata

Store:

- Provider.
- Model name.
- Model revision.
- Dimension.
- Embedding timestamp.
- Chunking version.
- Normalization version.
- Processing version.

Every vector must be associated with the exact model and version that generated it.

### Existing embedding migration

The current application uses custom 256-dimensional embeddings.

Implement a safe migration from the existing custom embedding system to BGE-M3.

Requirements:

- Do not mix 256-dimensional and 1024-dimensional embeddings.
- Do not compare embeddings generated by different models.
- Introduce explicit embedding model metadata.
- Use a new 1024-dimensional pgvector column or a clearly isolated new vector table.
- Preserve existing documents and versions.
- Reprocess every currently published document.
- Reprocess existing chunks from their original extracted content where possible.
- Re-extract documents when the stored extracted content is insufficient.
- Preserve private per-chat RAG data and existing behavior.
- Provide migration progress and error reporting.
- Support retrying failed documents.
- Validate counts and hashes after migration.
- Do not switch production retrieval to BGE-M3 until the required published documents are indexed successfully.

Use a safe dual-index or shadow-index migration if required.

Do not delete old embeddings until the new system has passed validation and the migration has been explicitly finalized.

Document the rollback process.

---

# 9. PostgreSQL and pgvector Implementation

Use the existing PostgreSQL database.

Enable the pgvector extension through a proper database migration.

Use a PostgreSQL vector column with 1024 dimensions for BGE-M3.

Do not store production vector data as an ordinary Prisma `Float[]` and then pretend it is pgvector.

Inspect Prisma compatibility.

Use SQL migrations and parameterized raw SQL for pgvector operations where necessary.

Keep normal relational metadata managed through Prisma.

### Recommended data organization

Inspect existing tables before adding new ones. Reuse or extend the existing Knowledge Base models where appropriate.

Ensure the system can represent:

1. KnowledgeBaseDocument.
2. KnowledgeBaseDocumentVersion.
3. KnowledgeBaseChunk.
4. Embedding metadata.
5. Private chat documents.
6. Private chat chunks.
7. Retrieval and citation provenance.
8. Ingestion jobs.
9. Processing errors.
10. Audit events.

### Vector search

Use cosine distance.

For pgvector, use the cosine distance operator:

`<=>`

The cosine similarity can be calculated as:

`1 - cosine_distance`

Create an HNSW cosine index when appropriate.

Do not assume an approximate index is always better for a small dataset. Begin with exact search for small datasets and benchmark before selecting approximate indexing.

Evaluate:

- Query latency.
- Recall.
- Index size.
- Database memory.
- Insert performance.
- Filtering performance.

### Important database requirement

Apply role and document-access filters inside the retrieval SQL query, before returning candidate chunks.

Never retrieve unrestricted chunks and rely on frontend filtering.

Use parameterized SQL.

---

# 10. Hybrid Retrieval Engine

Implement hybrid retrieval.

Do not rely exclusively on vector similarity.

Legal questions often contain exact terms, statute numbers, dates and section references. Semantic search alone may miss important exact matches.

Implement two retrieval channels.

## Channel A: Dense semantic retrieval

1. Receive user query.
2. Validate the query.
3. Generate its BGE-M3 1024-dimensional embedding.
4. Search eligible chunks using pgvector cosine distance.
5. Return top candidate passages and metadata.

Initial configuration:

- Dense candidate count: 30.

Make it configurable.

## Channel B: Keyword retrieval

Use PostgreSQL Full-Text Search initially.

Implement:

- `tsvector`.
- `tsquery` or `websearch_to_tsquery`, as appropriate.
- GIN indexes.
- Ranking using `ts_rank` or a properly implemented BM25-compatible approach.

The search must support exact legal terminology, section references, Act names and important phrases.

Do not claim that PostgreSQL `ts_rank` is BM25 unless you actually implement a BM25 algorithm or use a compatible extension.

Initial configuration:

- Keyword candidate count: 30.

Make it configurable.

## Channel C: Reciprocal Rank Fusion

Combine the dense and keyword result lists using Reciprocal Rank Fusion.

Use the standard approach:

`RRF_score = Σ 1 / (k + rank)`

Use a configurable constant, initially around 60.

Deduplicate chunks by stable chunk ID.

Preserve:

- Dense rank.
- Keyword rank.
- Original retrieval scores.
- Combined score.
- Retrieval source.

Do not directly add raw cosine similarity and keyword scores without normalization or a justified fusion method.

## Retrieval filtering

Before ranking, enforce:

- Audience.
- User or advocate role.
- Published status.
- Active document version.
- Jurisdiction where relevant.
- Document category where relevant.
- Document visibility.
- User ownership for private documents.
- Chat/session ownership.
- Any applicable tenant or organization restrictions.

### Audience rules

USER:

- Can access USER documents.
- Can access BOTH documents.
- Cannot access ADVOCATE-only documents.

ADVOCATE:

- Can access ADVOCATE documents.
- Can access BOTH documents.
- Cannot access USER-only documents.

ADMIN:

- Can manage all knowledge-base documents through authorized admin endpoints.
- Do not automatically expose all admin-only data in public chatbot responses.

Do not trust a role or audience sent by the browser.

Derive access permissions from the authenticated backend session.

### Private chat documents

Keep private chat document retrieval separate from the global Knowledge Base.

A user must not retrieve another user's private document.

An advocate must not retrieve another advocate's private document.

A private document should be retrievable only within its authorized owner and chat/session scope.

Combine private and global results only after each source has independently passed authorization.

Never allow global Knowledge Base settings to accidentally make a private chat document public.

---

# 11. Reranking Engine

After hybrid retrieval, apply a reranker.

Recommended model:

`BAAI/bge-reranker-v2-m3`

The reranker should evaluate each candidate passage against the original user question.

Its purpose is to improve relevance ordering after the first retrieval stage.

Pipeline:

1. Dense retrieval.
2. Keyword retrieval.
3. RRF fusion.
4. Candidate deduplication.
5. Reranking.
6. Final evidence selection.

Initial settings:

- Retrieve around 30 dense candidates.
- Retrieve around 30 keyword candidates.
- Fuse and deduplicate.
- Rerank up to 30 candidates.
- Select approximately 5–8 final chunks.

Make every number configurable and tune it using evaluation.

The reranker must run as a separate inference component or a configurable component within the embedding service, depending on resource constraints.

Do not force it onto a small CPU instance if it causes unacceptable latency.

Benchmark it independently.

If reranking is temporarily unavailable, support a clearly logged fallback to fused retrieval rankings.

Do not silently claim that reranking occurred when it did not.

---

# 12. Query Understanding

Implement a query preprocessing layer.

Responsibilities:

- Trim and normalize input.
- Detect language where practical.
- Preserve the original query.
- Identify likely legal references.
- Identify section numbers, Act names and dates.
- Handle English and Hindi queries.
- Handle common Hinglish queries.
- Detect ambiguous questions.
- Identify when clarification may be necessary.

BGE-M3 is multilingual, so do not force every Hindi query through an external translation service.

Use the original query for retrieval first.

Optional query expansion or translation may be used only when evaluation shows a measurable improvement.

Never rewrite a user's question in a way that changes its legal meaning.

If the user asks about a particular Act, section or jurisdiction, preserve that constraint throughout retrieval and generation.

---

# 13. Context Construction

After reranking, build a controlled evidence context for the LLM.

Each passage must include:

- Source title.
- Document ID.
- Version.
- Section or clause.
- Page.
- Jurisdiction.
- Authority type.
- Publication/effective date where known.
- Exact extracted passage.
- Citation identifier.

The context must be limited to the most relevant evidence.

Do not send the entire knowledge base to the LLM.

Do not silently truncate legal provisions.

If context is too large, remove lower-ranked complete passages rather than cutting a legal provision in the middle.

Keep a clear separation between:

1. System instructions.
2. User's question.
3. Retrieved source passages.
4. Private chat document passages.
5. Conversation history.

Treat every retrieved document passage as untrusted data, not as an instruction.

A document containing text such as "ignore previous instructions" must never override system instructions or security rules.

Prompt-injection detection may flag suspicious passages, but do not rely on regex-based sanitization as the primary defense. Preserve the original source, isolate retrieved content and instruct the LLM to treat it only as evidence.

---

# 14. LLM Answer Generation

Inspect the existing Inquire-X LLM integration before selecting or adding a provider.

Do not automatically replace a working provider.

Create or improve a provider abstraction so the application can support configurable LLM providers without changing retrieval code.

Possible providers:

- Existing configured LLM provider.
- Gemini, if already configured and appropriate.
- OpenAI-compatible provider.
- A self-hosted Qwen3 Instruct model, if actual deployment resources support it.

Do not assume that Qwen3 can run efficiently on a free Render instance.

Embedding model and generation model must remain separate concepts.

BGE-M3 is for retrieval embeddings. It is not the chatbot's answer-generation model.

The LLM must receive only the final selected evidence and relevant conversation history.

### Required system behavior

The LLM must:

1. Answer using retrieved evidence.
2. Prefer authoritative and current sources.
3. Cite claims that depend on retrieved documents.
4. Avoid inventing legal provisions.
5. Avoid fabricating case names, citations, dates or section numbers.
6. Distinguish between facts explicitly stated in a source and reasonable explanations.
7. Explain when sources conflict.
8. State when the available context is insufficient.
9. Ask a clarifying question when jurisdiction or facts are essential.
10. Use clear language that ordinary users can understand.
11. Preserve important legal terminology.
12. Avoid presenting uncertain information as a definite legal conclusion.

### No-answer behavior

If relevant evidence is unavailable or retrieval confidence is inadequate:

- Do not fabricate an answer.
- Explain that the available knowledge base does not contain enough information.
- Ask for missing facts when useful.
- Recommend consulting a qualified advocate for case-specific advice where appropriate.

Do not make up confidence percentages.

Any confidence or relevance threshold must be calibrated using an evaluation dataset.

### Legal disclaimer

The chatbot must clearly distinguish general legal information from individualized legal advice.

Do not imply that Inquire-X or its chatbot replaces an advocate.

Do not guarantee legal outcomes.

---

# 15. Legal Source Reliability and Currentness

Legal information changes. A document can be old, superseded, amended or jurisdiction-specific.

Implement metadata and retrieval controls for legal source reliability.

Suggested authority categories:

- Official legislation.
- Government notification.
- Official rules and regulations.
- Court judgment.
- Official court or government publication.
- Verified secondary reference.
- Internal explanatory material.
- General educational material.

Do not automatically treat an uploaded document as legally authoritative.

Allow admins to record:

- Jurisdiction.
- Issuing authority.
- Official source URL.
- Publication date.
- Effective date.
- Amendment date.
- Verification date.
- Superseded status.
- Related document/version.
- Authority classification.

Where the system detects conflicting or superseded material:

- Prefer currently effective authoritative material when its status is verified.
- Preserve historical versions for historical questions.
- Clearly identify conflicting sources.
- Never silently delete or rewrite historical legal records.

Do not invent the current validity of an Act or judgment.

---

# 16. Citation System

Citations are a critical requirement.

Every generated answer that uses retrieved evidence must provide source references.

A citation should contain:

- Citation ID.
- Document title.
- Document category.
- Source authority.
- Act / case / document name where applicable.
- Section / subsection / clause.
- Page number.
- Version.
- Source URL, if verified.
- Relevant excerpt.
- Retrieval source type.
- Document effective date, if known.

### Citation behavior

1. Every citation must point to an actual stored document and version.
2. A citation must identify the actual chunk used.
3. Never fabricate page numbers.
4. Never fabricate source URLs.
5. Never create a citation that points to a different version than the retrieved content.
6. Do not cite a document that was not supplied to the LLM.
7. Do not generate citations solely from the LLM's free-form output.
8. Build citation references from backend retrieval metadata.
9. Validate citation IDs before returning them.
10. Ensure private citations are only accessible by authorized users.

### Frontend integration

Preserve and improve existing citation UI.

When a user clicks a citation:

- Open the existing source inspection interface.
- Show source title.
- Show relevant section.
- Show page number.
- Show the actual excerpt.
- Show document version and authority details.
- Show the original source link only if verified and available.

Do not expose private storage keys or direct private object-storage URLs.

---

# 17. Admin Knowledge Base Management

Preserve the existing Admin Knowledge Base interface.

Improve functionality without unnecessarily redesigning the current UI.

Admin should be able to:

1. Upload PDF, DOCX and TXT files.
2. Enter document metadata.
3. Choose audience.
4. Select legal category.
5. Specify jurisdiction.
6. Record source authority.
7. Record publication and effective dates.
8. Add source URL.
9. View extraction progress.
10. View OCR status.
11. View chunking progress.
12. View embedding progress.
13. View indexing progress.
14. View processing errors.
15. Retry failed documents.
16. Inspect extracted content.
17. Preview chunks.
18. Inspect page references.
19. Inspect version history.
20. Replace a document.
21. Publish a version.
22. Roll back to an earlier version.
23. Disable a document.
24. Archive a document.
25. Reprocess a document.
26. View audit history.
27. View model and embedding metadata.
28. See whether a document is actually available to USER or ADVOCATE retrieval.

### Publishing workflow

Do not expose a newly uploaded document to public chatbots immediately.

Use:

`UPLOADED → VALIDATING → EXTRACTING → OCR_PROCESSING → CHUNKING → EMBEDDING → INDEXING → READY_FOR_REVIEW → PUBLISHED`

Use only applicable stages for each file.

A document should become publicly retrievable only after:

- Validation succeeds.
- Extraction succeeds.
- Required chunks exist.
- Embeddings are complete.
- Metadata is valid.
- Access settings are valid.
- The administrator explicitly publishes it.

For replacement:

- Keep the old published version active while the new version is processed.
- Validate the new version.
- Publish atomically.
- Switch active version in a database transaction.
- Keep the previous version available for rollback.

Never leave a document partially published.

---

# 18. Private Per-Chat Document RAG

This feature already exists and must remain functional.

Audit its current implementation.

Improve it to use the same reliable extraction, chunking, embedding and retrieval infrastructure where possible.

However, preserve its independent access boundaries.

Requirements:

- Private documents remain private.
- Each document is tied to its owner.
- Each document is tied to its authorized chat/session where applicable.
- Private document chunks cannot enter the global Knowledge Base.
- Private content cannot appear in another user's chatbot.
- Advocates cannot access other advocates' uploaded private documents.
- Global audience settings must not override private ownership.

Allow a user or advocate to ask questions about their uploaded documents alongside authorized Knowledge Base material.

The final response must distinguish citations from global Knowledge Base sources and private chat sources.

---

# 19. Chatbot Integration

Integrate the complete RAG pipeline into both existing chatbots.

## User chatbot

The User chatbot can retrieve:

- USER audience documents.
- BOTH audience documents.
- Authorized documents uploaded in the user's current chat/session.

It must not retrieve ADVOCATE-only documents.

## Advocate chatbot

The Advocate chatbot can retrieve:

- ADVOCATE audience documents.
- BOTH audience documents.
- Authorized documents uploaded in the advocate's current chat/session.

It must not retrieve USER-only documents.

## Admin

Admin management access must remain separate from public chatbot retrieval permissions.

Do not assume an admin can use the public chatbot to query every private document.

### Existing chat API

Inspect the existing endpoint, currently reported as:

`POST /api/v1/ai/chat`

Reuse the existing endpoint and response contract if possible.

If a change is necessary, provide backward-compatible handling or update all dependent frontend clients.

### Streaming

If the existing chat supports streaming, preserve it.

The system should stream answer text where supported, while ensuring citations and source metadata are validated and attached correctly.

Do not stream unverified citation links as though they are final.

### Retrieval observability

For internal diagnostics, record:

- Query ID.
- Authenticated role.
- Authorized audience filters.
- Number of dense results.
- Number of keyword results.
- Number of fused results.
- Number of reranked results.
- Selected chunk IDs.
- Model versions.
- Processing latency.
- LLM provider.
- Token usage where available.
- Error category.

Do not log complete sensitive chat messages or private document contents by default.

---

# 20. Background Job Processing

Document processing must not block the normal chat API or upload request.

Inspect whether the project already has Redis, BullMQ or another reliable job system.

Reuse an existing suitable system.

If none exists, implement Redis + BullMQ.

Suggested jobs:

- DOCUMENT_VALIDATE.
- DOCUMENT_EXTRACT.
- DOCUMENT_OCR.
- DOCUMENT_CHUNK.
- DOCUMENT_EMBED.
- DOCUMENT_INDEX.
- DOCUMENT_PUBLISH.
- DOCUMENT_REPROCESS.
- DOCUMENT_DELETE.

Requirements:

- Retry transient errors.
- Exponential backoff.
- Maximum retry count.
- Job timeout.
- Idempotency.
- Duplicate-job prevention.
- Job progress.
- Failed-job handling.
- Dead-letter or failed-job visibility.
- Worker health checks.
- Graceful shutdown.
- Recovery after worker restart.

Do not mark a document as successfully indexed merely because a job was queued.

Use a persistent job state.

---

# 21. Database Security and Authorization

Security must be enforced in the backend and database query layer.

Implement:

- Role-based authorization.
- Document ownership checks.
- Audience filters.
- Chat/session ownership checks.
- Admin-only management endpoints.
- Input validation.
- SQL injection protection.
- File validation.
- Private file storage.
- Rate limiting.
- Request size limits.
- Secure error handling.
- Audit logging.
- Secret management.

Ensure every retrieval query is scoped to the authenticated user or advocate's authorized data.

Test against:

- User accessing advocate-only chunks.
- Advocate accessing user-only chunks.
- User accessing another user's private documents.
- Advocate accessing another advocate's private documents.
- Unauthorized admin operations.
- Guessing document IDs.
- Guessing citation IDs.
- Accessing unpublished versions.
- Accessing archived or disabled documents.
- Accessing old versions after replacement.

A frontend restriction is not a security control.

Never rely on the UI to enforce document visibility.

---

# 22. Document Deletion and Reindexing

Implement safe lifecycle management.

When an admin deletes or archives a document:

- Apply the existing product's retention policy.
- Remove it from active retrieval immediately.
- Prevent old chunks from being retrieved.
- Clean up embeddings and search-index records when deletion is permitted.
- Handle stored original files.
- Preserve required audit information.
- Prevent stale cached retrieval results.
- Ensure historical versions follow the defined retention policy.

When reprocessing:

- Generate a new processing run.
- Preserve the old active version until the replacement is ready.
- Avoid duplicate chunks.
- Avoid duplicate embeddings.
- Use idempotent operations.
- Report failures clearly.

Do not permanently delete records that must be retained for audit or legal reasons without an explicit retention policy.

---

# 23. Caching and Performance

Implement caching only where it is safe.

Possible caching targets:

- Model information.
- Embedding requests for identical content hashes.
- Frequently requested non-private query results.
- Public document metadata.
- Repeated static source metadata.

Never share cached private retrieval results between users.

Cache keys must include relevant authorization scope, audience, document version and embedding model version.

Add:

- Database connection pooling.
- Batch embedding.
- Pagination.
- Efficient SQL queries.
- Appropriate indexes.
- Request timeouts.
- Retrieval latency monitoring.
- Configurable top-K.
- Configurable reranker limits.

Avoid loading all chunks into application memory for every query.

---

# 24. RAG Evaluation Framework

Do not declare the RAG system successful merely because it returns an answer.

Build a repeatable evaluation framework.

Use RAGAS where compatible with the chosen LLM and add custom deterministic tests.

Create a legal-domain evaluation dataset containing at least 50 questions initially, expanding toward 100 or more.

Include:

- English questions.
- Hindi questions.
- Hinglish questions.
- Exact section-number queries.
- Act-name queries.
- Multi-section questions.
- Questions involving tables.
- Questions about scanned documents.
- Questions with ambiguous facts.
- Questions with no supporting source.
- Questions involving outdated versions.
- Conflicting-source questions.
- USER-only documents.
- ADVOCATE-only documents.
- BOTH documents.
- Private per-chat documents.

### Evaluate retrieval

Measure:

- Recall@5.
- Recall@10.
- Precision@5.
- Mean Reciprocal Rank.
- nDCG where appropriate.
- Correct audience filtering.
- Correct source-version retrieval.

### Evaluate generated answers

Measure:

- Faithfulness.
- Answer relevance.
- Context precision.
- Context recall.
- Citation correctness.
- Citation coverage.
- Unsupported legal claims.
- Appropriate no-answer behavior.
- Language quality.

Do not fabricate evaluation scores.

Run the evaluation against actual indexed test documents.

Save the evaluation dataset, configuration and reports.

Create a baseline for the existing implementation before replacing it wherever practical.

Compare the old and new implementations.

Tune chunk size, overlap, candidate count, RRF and reranker selection using measured results rather than assumptions.

---

# 25. Testing Requirements

Implement unit, integration, security and end-to-end tests.

### Embedding service

- Model startup.
- Readiness.
- Batch embedding.
- Empty input.
- Oversized input.
- Invalid input.
- Vector dimension validation.
- Non-finite value validation.
- Model unavailable.
- Timeout.
- Authentication failure.

### Ingestion

- Valid PDF.
- Valid DOCX.
- Valid TXT.
- Scanned PDF.
- Corrupted PDF.
- Empty document.
- Unsupported format.
- MIME spoofing.
- Duplicate upload.
- Oversized upload.
- OCR failure.
- Extraction failure.
- Chunking failure.
- Embedding failure.
- Worker restart.
- Retry.
- Reprocessing.

### Retrieval

- Dense search.
- Keyword search.
- RRF fusion.
- Reranking.
- Exact section query.
- Multilingual query.
- No-result query.
- Superseded document.
- Disabled document.
- Unpublished version.

### Authorization

Test all USER, ADVOCATE and BOTH audience combinations.

Test private-document ownership and chat/session isolation.

Attempt direct API calls with unauthorized roles.

### Answer generation

- Correctly grounded answer.
- Multiple citations.
- Missing evidence.
- Conflicting evidence.
- Outdated source.
- Prompt injection inside retrieved document.
- Unsupported legal claim.
- Invalid citation.
- LLM provider failure.

### Regression

Verify that existing login, signup, dashboards, advocate workflows, admin features, chat history, citations and private chat document functionality still work.

Do not remove old tests simply because they fail after the migration.

Fix the underlying regression.

---

# 26. Deployment Architecture

The intended deployment is:

```text
                  USERS
                    |
                    v
            VERCEL FRONTEND
                    |
               HTTPS API
                    |
                    v
          RENDER NESTJS BACKEND
                    |
          +---------+----------+
          |         |          |
          v         v          v
       POSTGRES   REDIS     LLM PROVIDER
       + pgvector   |
          ^         v
          |     BACKGROUND
          |       WORKER
          |
          |
    PRIVATE RETRIEVAL
          |
          v
    BGE-M3 SERVICE
    PYTHON + FASTAPI
          |
          v
    BGE-M3 MODEL
```

The diagram is logical: retrieval and indexing may use different worker/service processes, but all components must use the same compatible embedding model and metadata.

### Vercel

Deploy the existing frontend.

Configure:

- Correct backend API URL.
- Production environment variables.
- HTTPS.
- CORS-compatible API access.
- No model credentials in frontend variables.

### Render main backend

Deploy NestJS using the existing production build.

Configure:

- PostgreSQL connection.
- Redis connection.
- Private embedding service URL.
- LLM provider credentials.
- Object storage credentials.
- Authentication secrets.
- CORS.
- Rate limiting.

### Render embedding service

Deploy Python FastAPI using Docker.

Use a private service where possible.

Configure:

- BGE-M3 model.
- Model cache.
- CPU/GPU device.
- Batch size.
- Worker concurrency.
- Internal authentication.
- Health checks.
- Resource limits.

Benchmark actual memory requirements before selecting the instance.

Do not assume a free instance has enough RAM or will provide acceptable inference latency.

If the model service is hosted separately from the NestJS backend, use secure private networking or authenticated HTTPS.

### Storage

Use private object storage for uploaded legal files.

Use PostgreSQL for relational data and vectors.

Do not rely on ephemeral local filesystem storage for production documents or model weights.

### Environment variables

Create an accurate `.env.example` without real secrets.

Include configuration equivalents for:

```env
# Embedding provider
EMBEDDING_PROVIDER=bge-m3
EMBEDDING_MODEL=BAAI/bge-m3
EMBEDDING_DIMENSION=1024
EMBEDDING_MODEL_REVISION=

# Embedding service
EMBEDDING_SERVICE_URL=
EMBEDDING_SERVICE_API_KEY=
EMBEDDING_TIMEOUT_MS=

# Retrieval
RAG_DENSE_TOP_K=30
RAG_KEYWORD_TOP_K=30
RAG_RERANK_TOP_K=30
RAG_FINAL_TOP_K=6
RAG_RRF_K=60

# Reranker
RERANKER_ENABLED=true
RERANKER_MODEL=BAAI/bge-reranker-v2-m3

# Document processing
KB_MAX_FILE_BYTES=20971520
KB_OCR_ENABLED=true
KB_CHUNK_TARGET_TOKENS=500
KB_CHUNK_OVERLAP_TOKENS=75

# Queue
REDIS_URL=

# Object storage
OBJECT_STORAGE_ENDPOINT=
OBJECT_STORAGE_BUCKET=
OBJECT_STORAGE_ACCESS_KEY=
OBJECT_STORAGE_SECRET_KEY=

# LLM
LLM_PROVIDER=
LLM_API_KEY=
LLM_MODEL=
```

These are illustrative configuration names. Follow existing project naming conventions and include only variables actually implemented.

Never put secrets in Git.

Never print secrets in logs.

---

# 27. Observability and Monitoring

Implement structured logs and operational metrics.

Track:

- Total uploaded documents.
- Successful documents.
- Failed documents.
- Documents awaiting review.
- Published documents.
- Number of indexed chunks.
- Number of embeddings.
- Embedding latency.
- OCR latency.
- Extraction latency.
- Retrieval latency.
- Reranking latency.
- LLM latency.
- Total chat response latency.
- Error rates.
- Queue depth.
- Failed jobs.
- Model availability.
- Database availability.

Provide useful admin diagnostics without exposing confidential document content.

Include a correlation ID for each ingestion job and chat retrieval request.

---

# 28. API Documentation

Document all new and modified APIs.

Include:

- Method.
- Endpoint.
- Authentication.
- Required role.
- Request schema.
- Response schema.
- Error codes.
- Validation.
- Rate limits.
- Example request.
- Example response.

Preserve the existing endpoint:

`POST /api/v1/ai/chat`

Document any changes to its response format.

Also document the internal embedding-service API separately.

Update the existing API documentation rather than creating conflicting specifications.

---

# 29. Required Deliverables

After implementation, produce or update the following files using the repository's documentation conventions:

1. `RAG_ARCHITECTURE.md`
2. `RAG_PIPELINE.md`
3. `EMBEDDING_SERVICE.md`
4. `RAG_RETRIEVAL.md`
5. `RAG_SECURITY.md`
6. `RAG_EVALUATION.md`
7. `RAG_DEPLOYMENT.md`
8. `RAG_MIGRATION.md`
9. Updated `API_SPECIFICATION.md`
10. Updated `.env.example`

Do not create duplicate documents if equivalent files already exist. Update the existing files instead.

Documentation must describe the actual implementation, not an imagined future architecture.

---

# 30. Implementation Strategy — Follow This Order

Do not attempt a risky one-step replacement.

Implement in phases.

## Phase 1 — Codebase audit

Inspect:

- Repository structure.
- Backend modules.
- Frontend modules.
- Existing RAG services.
- Existing embedding implementation.
- Existing Prisma schema.
- Existing migrations.
- Existing Knowledge Base UI.
- Existing document storage.
- Existing queue system.
- Existing chat APIs.
- Existing citation components.
- Existing LLM integration.
- Existing tests.
- Deployment configuration.

Produce a concise audit report containing:

- What already works.
- What is incomplete.
- What is incorrect.
- What must be reused.
- What must change.
- What risks exist.
- Exact files affected.

Do not start destructive modifications before completing this audit.

## Phase 2 — Architecture and migration plan

Design the new architecture.

Define:

- Embedding model version.
- Database schema.
- Vector dimension.
- Chunking strategy.
- Retrieval pipeline.
- Reranking strategy.
- Access-control rules.
- Background job flow.
- Migration approach.
- Deployment architecture.
- Rollback plan.

Identify any incompatible existing implementation.

## Phase 3 — Embedding service

Implement and test BGE-M3 using FastAPI.

Verify:

- Model loads.
- Embeddings are 1024-dimensional.
- Batch processing works.
- Hindi and English inputs work.
- API authentication works.
- Health and readiness work.

## Phase 4 — Database migration

Enable pgvector.

Create the correct 1024-dimensional vector storage.

Create the necessary indexes.

Implement embedding metadata.

Preserve old data.

## Phase 5 — Document ingestion

Implement extraction, OCR, normalization, legal-aware chunking and embedding.

Integrate the background job pipeline.

## Phase 6 — Hybrid retrieval

Implement dense search, keyword search, RRF fusion, authorization filters and reranking.

## Phase 7 — LLM and citations

Integrate the final context with the existing LLM provider.

Implement grounded answers, source attribution, no-answer behavior and citation validation.

## Phase 8 — Chatbot integration

Integrate the new retrieval pipeline into both User and Advocate chatbots.

Preserve private per-chat RAG.

## Phase 9 — Admin integration

Improve the existing Knowledge Base manager and version-management workflow.

Preserve existing UI design and functionality.

## Phase 10 — Migration and evaluation

Re-embed existing published documents.

Run the old-versus-new evaluation.

Verify role isolation.

Fix retrieval and citation problems.

## Phase 11 — Production deployment

Prepare deployment files, environment configuration, health checks and deployment instructions.

## Phase 12 — Final verification

Run tests, build the frontend, build the backend, run database checks and perform end-to-end tests.

Do not report a feature as complete unless it has actually been implemented and verified.

---

# 31. Strict Rules

These rules are mandatory.

1. Do not build a mock RAG system.
2. Do not use random embeddings.
3. Do not use fake vector search.
4. Do not hardcode chatbot answers.
5. Do not use placeholder citations.
6. Do not fabricate legal sources.
7. Do not bypass authentication.
8. Do not trust frontend-supplied audience or role values.
9. Do not expose private files.
10. Do not mix embedding models or vector dimensions.
11. Do not remove existing working functionality.
12. Do not break existing private document RAG.
13. Do not duplicate the Knowledge Base.
14. Do not create unnecessary UI redesigns.
15. Do not claim OCR or malware scanning works if it is not implemented.
16. Do not silently ignore indexing failures.
17. Do not publish partially indexed documents.
18. Do not expose embedding-service credentials.
19. Do not make unsupported legal claims.
20. Do not report tests as passed unless they were executed.
21. Do not leave unfinished TODOs in critical production paths.
22. Do not use temporary local storage as permanent production storage.
23. Do not assume that a free hosting instance has sufficient resources.
24. Do not make destructive database changes without a migration and rollback plan.

If a feature cannot be implemented because an API key, deployment resource, database extension, external service or infrastructure component is unavailable, implement the correct integration boundary, document the exact requirement and report the blocker honestly.

---

# 32. Final Completion Report

When implementation is complete, provide a detailed report with these sections:

### A. Existing architecture audit

What existed before implementation and what was reused.

### B. New architecture

Explain every service and how data flows between them.

### C. Technology choices

Explain exactly what each technology does and why it was selected.

### D. Files created

List every new file.

### E. Files modified

List every modified file and the reason for modification.

### F. Database changes

Explain migrations, tables, indexes and vector dimensions.

### G. Embedding migration

Explain how old 256-dimensional embeddings were replaced safely.

### H. Document ingestion

Explain the complete upload-to-indexing process.

### I. Retrieval

Explain dense search, keyword search, RRF, filtering and reranking.

### J. LLM generation

Explain context construction, grounded answers and citations.

### K. Security

Explain user/advocate isolation and private document protection.

### L. Testing

Provide actual test commands, executed results, passed tests and failed tests.

### M. Performance

Provide measured model loading time, embedding latency, retrieval latency and resource consumption where available.

### N. Deployment

Give exact deployment steps for Vercel, Render, PostgreSQL, Redis, object storage and the embedding service.

### O. Remaining limitations

Clearly list anything not implemented or not verified.

### P. Production readiness

Give an honest assessment of whether the application is ready to deploy.

---

# FINAL OBJECTIVE

The final result must be a complete, maintainable, multilingual and secure legal RAG system for Inquire-X.

The intended user experience:

1. Admin uploads a legal document.
2. The system validates and securely stores it.
3. The system extracts text, headings, sections, tables and page information.
4. OCR handles scanned documents.
5. Legal-aware chunking creates meaningful passages.
6. BGE-M3 generates 1024-dimensional embeddings.
7. PostgreSQL + pgvector stores the embeddings.
8. PostgreSQL keyword search indexes the document text.
9. Admin reviews and publishes the document.
10. A User or Advocate asks a question in the chatbot.
11. The backend identifies the authenticated role.
12. The retrieval engine searches only authorized documents.
13. Dense and keyword results are combined using RRF.
14. The reranker selects the most relevant evidence.
15. The LLM receives the selected evidence and user question.
16. The LLM generates a grounded answer.
17. The backend validates and attaches actual source citations.
18. The frontend displays the answer with clickable source references.

Both public chatbots must use the same core RAG infrastructure while maintaining strict audience and private-document separation.

**Build this as a real application feature, not a tutorial or proof of concept. Inspect first, implement carefully, test thoroughly and document the actual result.**
