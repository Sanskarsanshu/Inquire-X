import crypto from 'node:crypto';
import path from 'node:path';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import {
  KnowledgeBaseAudience,
  KnowledgeBaseDocumentStatus,
  KnowledgeBaseJobType,
  KnowledgeBaseVersionStatus,
  LegalAuthorityType,
  Prisma,
} from '@prisma/client';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import mammoth from 'mammoth';
import { AuditService } from '../audit/audit.module';
import {
  type AuthenticatedRequest,
  JwtCookieAuthGuard,
  RbacGuard,
  RequireRoles,
} from '../auth/auth.guards';
import { UploadMemoryGuardInterceptor } from '../common/upload-guard.util';
import { PrismaService } from '../prisma/prisma.module';
import { BgeEmbeddingClientService } from './bge-embedding-client.service';
import { HybridRetrievalService } from './hybrid-retrieval.service';
import { IngestionQueueService, type IngestionJobPayload } from './ingestion-queue.service';
import {
  chunkLegalDocument,
  LEGAL_CHUNKING_VERSION,
  type StructuredExtractedPage,
} from './legal-chunker.util';
import { ObjectStorageService } from './storage.service';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { PDFParse } = require('pdf-parse') as {
  PDFParse: new (opts: { data: Buffer }) => {
    getText: () => Promise<{
      text?: string;
      total?: number;
      pages?: { num?: number; text?: string }[];
    }>;
    destroy: () => Promise<void>;
  };
};

const KB_MAX_FILE_BYTES = Number(process.env.KB_MAX_FILE_BYTES || 20 * 1024 * 1024);
const NORMALIZATION_VERSION = 'norm-v2';

const KB_ALLOWED_CATEGORIES = [
  'Indian Statutes & Acts',
  'Property & Tenancy Law',
  'Family & Matrimonial Law',
  'Consumer Protection',
  'Labour & Employment Law',
  'Criminal Procedure (BNSS / BNS)',
  'Civil Procedure & Contracts',
  'Corporate & Startup Compliance',
  'Court Procedures & Filing Guides',
  'Legal Aid & Citizen Rights',
  'Advocate Practice & Ethics',
  'General Legal Reference',
] as const;

const AUTHORITY_TYPES: readonly LegalAuthorityType[] = [
  'OFFICIAL_LEGISLATION',
  'GOVERNMENT_NOTIFICATION',
  'OFFICIAL_RULES_REGULATIONS',
  'COURT_JUDGMENT',
  'GOVERNMENT_PUBLICATION',
  'VERIFIED_SECONDARY_REFERENCE',
  'INTERNAL_REFERENCE',
  'GENERAL_EDUCATIONAL',
];

const PDF_ACTIVE_EXPLOIT_PATTERNS = [
  /\/JavaScript\b/i,
  /\/JS\s*\(/i,
  /\/JS\s*<</i,
  /\/Launch\b/i,
  /\/OpenAction\b[\s\S]{0,120}\/(?:JavaScript|JS|Launch|URI)/i,
  /\/EmbeddedFile\b/i,
  /\/RichMedia\b/i,
  /\/XFA\b/i,
];

const PROMPT_INJECTION_PATTERNS = [
  /\b(?:ignore|disregard|forget|override)\s+(?:all\s+)?(?:previous|prior|above|system)\s+(?:instructions?|prompts?|rules?|directives?)\b/gi,
  /\byou\s+are\s+now\s+(?:a|an|in)\s+(?:unrestricted|jailbroken|dan|system|admin|developer)\b/gi,
  /\b(?:system\s*prompt|developer\s*message|hidden\s*instructions?)\s*:/gi,
  /<\|(?:im_start|im_end|system|endoftext)\|>/gi,
  /<\/?(?:KNOWLEDGE_BASE_EXCERPTS|PRIVATE_DOCUMENT_EXCERPTS|SYSTEM_INSTRUCTIONS?)>/gi,
  /\[\s*(?:SYSTEM|INST|\/INST)\s*\]/gi,
];

function sanitizeFileName(raw: string): string {
  const base = path.basename(raw || 'document').replace(/[^\w.\-\s()]/g, '_').trim();
  return (base || 'document').slice(0, 180);
}

function detectAndValidateKbFileKind(
  buf: Buffer,
  fileName: string,
  mimeType: string,
): 'PDF' | 'DOCX' | 'TXT' {
  const ext = path.extname(fileName).toLowerCase();
  const mime = (mimeType || '').toLowerCase();

  const isPdfMagic = buf.length >= 5 && buf.subarray(0, 5).toString('ascii') === '%PDF-';
  const isZipMagic =
    buf.length >= 4 &&
    buf[0] === 0x50 &&
    buf[1] === 0x4b &&
    buf[2] === 0x03 &&
    buf[3] === 0x04;

  const isPeExe = buf.length >= 2 && buf[0] === 0x4d && buf[1] === 0x5a;
  const isElf =
    buf.length >= 4 &&
    buf[0] === 0x7f &&
    buf[1] === 0x45 &&
    buf[2] === 0x4c &&
    buf[3] === 0x46;
  const isMachO =
    buf.length >= 4 &&
    ((buf[0] === 0xcf && buf[1] === 0xfa && buf[2] === 0xed && buf[3] === 0xfe) ||
      (buf[0] === 0xfe && buf[1] === 0xed && buf[2] === 0xfa && buf[3] === 0xcf));

  if (isPeExe || isElf || isMachO) {
    throw new BadRequestException({
      code: 'MALWARE_OR_UNSAFE_CONTENT_DETECTED',
      message: 'Executable binary payloads are blocked from the Knowledge Base.',
    });
  }

  if (ext === '.pdf' || mime === 'application/pdf') {
    if (!isPdfMagic) {
      throw new BadRequestException({
        code: 'INVALID_FILE_SIGNATURE',
        message: 'File claims to be PDF but failed server-side PDF magic-byte verification.',
      });
    }
    return 'PDF';
  }

  if (
    ext === '.docx' ||
    mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    if (!isZipMagic) {
      throw new BadRequestException({
        code: 'INVALID_FILE_SIGNATURE',
        message: 'File claims to be DOCX but failed OpenXML ZIP archive signature verification.',
      });
    }
    const asciiPreview = buf.toString('latin1');
    if (
      !asciiPreview.includes('[Content_Types].xml') ||
      !asciiPreview.includes('word/document.xml')
    ) {
      throw new BadRequestException({
        code: 'INVALID_FILE_SIGNATURE',
        message: 'Archive does not contain a valid DOCX document structure.',
      });
    }
    return 'DOCX';
  }

  if (ext === '.txt' || mime === 'text/plain') {
    const sample = buf.subarray(0, Math.min(buf.length, 8192));
    for (let i = 0; i < sample.length; i++) {
      if (sample[i] === 0) {
        throw new BadRequestException({
          code: 'INVALID_FILE_SIGNATURE',
          message: 'Binary file cannot be uploaded as a plain TXT document.',
        });
      }
    }
    return 'TXT';
  }

  throw new BadRequestException({
    code: 'UNSUPPORTED_FILE_TYPE',
    message: 'Only PDF (.pdf), Word (.docx), and Plain Text (.txt) documents are supported.',
  });
}

function scanBufferHeuristics(
  buf: Buffer,
  kind: 'PDF' | 'DOCX' | 'TXT',
): { safe: boolean; reason?: string } {
  const latin1 = buf.toString('latin1');

  if (kind === 'PDF') {
    for (const pattern of PDF_ACTIVE_EXPLOIT_PATTERNS) {
      if (pattern.test(latin1)) {
        return {
          safe: false,
          reason:
            'PDF contains unsafe active content (JavaScript, Launch, XFA, or embedded payload).',
        };
      }
    }
  }

  if (kind === 'DOCX') {
    if (/vbaProject\.bin|activeX\/|word\/embeddings\//i.test(latin1)) {
      return {
        safe: false,
        reason: 'DOCX contains macros, ActiveX controls, or embedded binary objects.',
      };
    }
    if (/<!ENTITY\s+/i.test(latin1)) {
      return {
        safe: false,
        reason: 'DOCX XML contains unsafe external entity declarations (XXE).',
      };
    }
  }

  if (kind === 'TXT') {
    if (/<script[\s>]|javascript:\s*\w+\(|onerror\s*=/i.test(latin1)) {
      return { safe: false, reason: 'TXT document contains unsafe embedded script tags.' };
    }
  }

  return { safe: true };
}

/**
 * Counts prompt-injection attempts inside document text for admin observability.
 * Preserves authentic legal text intact; primary defense is strict XML/data isolation in the LLM prompt.
 */
function countPromptInjectionSignals(text: string): number {
  let count = 0;
  for (const re of PROMPT_INJECTION_PATTERNS) {
    const matches = text.match(re);
    if (matches) count += matches.length;
  }
  return count;
}

function parseTagsInput(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return Array.from(
      new Set(
        raw
          .map((t) => String(t).trim().replace(/\s+/g, ' '))
          .filter((t) => t.length >= 1 && t.length <= 40),
      ),
    ).slice(0, 12);
  }
  if (typeof raw === 'string') {
    return Array.from(
      new Set(
        raw
          .split(',')
          .map((t) => t.trim().replace(/\s+/g, ' '))
          .filter((t) => t.length >= 1 && t.length <= 40),
      ),
    ).slice(0, 12);
  }
  return [];
}

function parseAudience(raw: unknown): KnowledgeBaseAudience {
  const upper = String(raw || 'BOTH').trim().toUpperCase();
  if (upper === 'USER') return KnowledgeBaseAudience.USER;
  if (upper === 'ADVOCATE') return KnowledgeBaseAudience.ADVOCATE;
  if (upper === 'BOTH') return KnowledgeBaseAudience.BOTH;
  throw new BadRequestException({
    code: 'INVALID_AUDIENCE',
    message: 'Audience must be USER, ADVOCATE, or BOTH.',
  });
}

function parseAuthorityType(raw: unknown): LegalAuthorityType {
  const upper = String(raw || 'GENERAL_EDUCATIONAL').trim().toUpperCase() as LegalAuthorityType;
  if (AUTHORITY_TYPES.includes(upper)) return upper;
  return LegalAuthorityType.GENERAL_EDUCATIONAL;
}

function parseOptionalDate(raw: unknown): Date | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const d = new Date(trimmed);
  return Number.isNaN(d.getTime()) ? null : d;
}

function sanitizeOptionalSourceUrl(raw: unknown): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    return u.toString().slice(0, 490);
  } catch {
    return null;
  }
}

/* ── DTOs ──────────────────────────────────────────────────────────────── */
class UpdateKbMetadataDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1200)
  description?: string;

  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  category?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(12)
  @IsString({ each: true })
  tags?: string[];

  @IsOptional()
  @IsIn(['USER', 'ADVOCATE', 'BOTH'])
  audience?: 'USER' | 'ADVOCATE' | 'BOTH';

  @IsOptional()
  @IsString()
  @MaxLength(100)
  jurisdiction?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  language?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  documentType?: string;

  @IsOptional()
  @IsIn(AUTHORITY_TYPES as unknown as string[])
  authorityType?: LegalAuthorityType;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  sourceAuthority?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  sourceUrl?: string;

  @IsOptional()
  @IsString()
  publicationDate?: string;

  @IsOptional()
  @IsString()
  effectiveDate?: string;

  @IsOptional()
  @IsString()
  amendmentDate?: string;

  @IsOptional()
  @IsString()
  lastVerifiedDate?: string;

  @IsOptional()
  @IsBoolean()
  isSuperseded?: boolean;
}

class ReasonOptionalDto {
  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string;
}

/* ── Knowledge Base Service ────────────────────────────────────────────── */
@Injectable()
export class KnowledgeBaseService implements OnModuleInit {
  private readonly logger = new Logger(KnowledgeBaseService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly storage: ObjectStorageService,
    private readonly bgeClient: BgeEmbeddingClientService,
    private readonly queue: IngestionQueueService,
    private readonly retrieval: HybridRetrievalService,
  ) {}

  onModuleInit(): void {
    this.queue.registerExecutor((payload) => this.executeVersionIngestionJob(payload));
  }

  private async extractFallbackNode(
    buf: Buffer,
    kind: 'PDF' | 'DOCX' | 'TXT',
  ): Promise<{
    method: string;
    pages: StructuredExtractedPage[];
    ocrStatus: string;
    ocrConfidence: number | null;
    lowQualityPages: number[];
    structureJson: Prisma.InputJsonValue;
  }> {
    if (kind === 'TXT') {
      const raw = buf.toString('utf8').replace(/^\uFEFF/, '').trim();
      const pages: StructuredExtractedPage[] = raw ? [{ pageNumber: 1, text: raw }] : [];
      return {
        method: 'TXT_UTF8_NODE',
        pages,
        ocrStatus: 'NOT_NEEDED',
        ocrConfidence: null,
        lowQualityPages: [],
        structureJson: { pageCount: pages.length, extractor: 'TXT_UTF8_NODE' },
      };
    }

    if (kind === 'DOCX') {
      const result = await mammoth.extractRawText({ buffer: buf });
      const raw = (result.value || '').trim();
      const pages: StructuredExtractedPage[] = raw ? [{ pageNumber: 1, text: raw }] : [];
      return {
        method: 'DOCX_MAMMOTH_NODE',
        pages,
        ocrStatus: 'NOT_NEEDED',
        ocrConfidence: null,
        lowQualityPages: [],
        structureJson: { pageCount: pages.length, extractor: 'DOCX_MAMMOTH_NODE' },
      };
    }

    const parser = new PDFParse({ data: buf });
    const maxPdfPages = Math.max(
      10,
      Number(process.env.PDF_MAX_PAGES || (process.env.NODE_ENV === 'production' ? 80 : 150)),
    );
    try {
      const res = await parser.getText();
      const pages: StructuredExtractedPage[] = [];
      if (Array.isArray(res.pages) && res.pages.length > 0) {
        if (res.pages.length > maxPdfPages) {
          throw new Error(
            `PDF exceeds maximum ${maxPdfPages}-page memory limit (${res.pages.length} pages). Split the document into smaller parts before uploading.`,
          );
        }
        res.pages.forEach((p, idx) => {
          const t = (p.text || '').trim();
          if (t) pages.push({ pageNumber: p.num ?? idx + 1, text: t });
        });
      } else if (res.text && res.text.trim()) {
        pages.push({ pageNumber: 1, text: res.text.trim() });
      }
      return {
        method: 'PDF_PARSE_NODE',
        pages,
        ocrStatus: pages.length === 0 ? 'UNAVAILABLE' : 'NOT_NEEDED',
        ocrConfidence: null,
        lowQualityPages: pages.length === 0 ? [1] : [],
        structureJson: { pageCount: pages.length, extractor: 'PDF_PARSE_NODE' },
      };
    } finally {
      await parser.destroy().catch(() => {});
    }
  }

  /**
   * Executes the full multi-stage ingestion job:
   * READING_STORAGE (15%) -> EXTRACTING (35%) -> NORMALIZING (50%) -> CHUNKING (65%)
   * -> EMBEDDING_BGE_M3 (80%) -> INDEXING_PGVECTOR_FTS (92%) -> INDEXED (100%)
   */
  private async executeVersionIngestionJob(payload: IngestionJobPayload): Promise<void> {
    const { documentId, versionId, kind, isReplacementWhilePublished, jobId } = payload;

    const updateProgress = async (pct: number, stage: string) => {
      await Promise.all([
        this.prisma.knowledgeBaseDocumentVersion.update({
          where: { id: versionId },
          data: { progressPct: pct, processingStage: stage },
        }),
        this.prisma.knowledgeBaseIngestionJob
          .update({
            where: { id: jobId },
            data: { progressPct: pct, stage },
          })
          .catch(() => {}),
      ]);
    };

    try {
      await updateProgress(15, 'READING_PRIVATE_STORAGE');

      const [doc, version] = await Promise.all([
        this.prisma.knowledgeBaseDocument.findUnique({ where: { id: documentId } }),
        this.prisma.knowledgeBaseDocumentVersion.findUnique({ where: { id: versionId } }),
      ]);
      if (!doc || !version) return;

      let buf: Buffer | null = await this.storage.getPrivateObject(version);

      // Stage 3: Structured Extraction (Python PyMuPDF/Docling/python-docx/OCR first, Node fallback)
      await updateProgress(35, 'EXTRACTING_STRUCTURE');
      const ocrEnabled = (process.env.KB_OCR_ENABLED ?? 'true').toLowerCase() !== 'false';
      const pyRes = await this.bgeClient.tryStructuredExtract(
        buf,
        version.fileName,
        version.mimeType,
        ocrEnabled,
      );

      let method: string;
      let pages: StructuredExtractedPage[];
      let ocrStatus = 'NOT_NEEDED';
      let ocrConfidence: number | null = null;
      let lowQualityPages: number[] = [];
      let structureJson: Prisma.InputJsonValue;

      if (pyRes) {
        method = pyRes.extraction_method;
        pages = pyRes.pages
          .filter((p) => p.text && p.text.trim().length > 0)
          .map((p) => ({
            pageNumber: p.page_number,
            text: p.text,
            headings: p.headings,
            usedOcr: p.used_ocr,
            ocrConfidence: p.ocr_confidence,
          }));
        lowQualityPages = pyRes.low_quality_pages ?? [];
        const confs = pyRes.pages
          .map((p) => p.ocr_confidence)
          .filter((c): c is number => typeof c === 'number');
        ocrConfidence = confs.length
          ? Math.round((confs.reduce((a, b) => a + b, 0) / confs.length) * 10) / 10
          : null;
        if (pyRes.used_ocr) {
          ocrStatus = lowQualityPages.length > 0 ? 'LOW_QUALITY' : 'COMPLETED';
        } else if (lowQualityPages.length > 0) {
          ocrStatus = 'UNAVAILABLE';
        }
        structureJson = {
          extractor: method,
          pageCount: pyRes.page_count,
          usedOcr: pyRes.used_ocr,
          ocrPages: pyRes.ocr_pages,
          lowQualityPages,
          pagesSummary: pyRes.pages.slice(0, 100).map((p) => ({
            page: p.page_number,
            headings: p.headings.slice(0, 10),
            tableCount: p.tables.length,
            usedOcr: p.used_ocr,
            warning: p.low_quality_warning,
          })),
        };
      } else {
        const fallback = await this.extractFallbackNode(buf, kind);
        method = fallback.method;
        pages = fallback.pages;
        ocrStatus = fallback.ocrStatus;
        ocrConfidence = fallback.ocrConfidence;
        lowQualityPages = fallback.lowQualityPages;
        structureJson = fallback.structureJson;
      }

      // Release raw file buffer before chunking & embedding to minimize 512 MB RSS footprint
      buf = null;

      // Stage 4: Prompt-Injection Signal Audit (preserves authentic legal text; LLM prompt enforces data isolation)
      await updateProgress(50, 'NORMALIZING_AND_INSPECTING');
      let promptInjectionCount = 0;
      for (const p of pages) {
        promptInjectionCount += countPromptInjectionSignals(p.text);
      }
      const extractedCharCount = pages.reduce((acc, p) => acc + p.text.length, 0);

      // Stage 5: Legal-Aware Hierarchical Chunking (legal-v2)
      await updateProgress(65, 'CHUNKING_LEGAL_STRUCTURE');
      const chunks = chunkLegalDocument(pages, doc.title);

      if (chunks.length === 0 || extractedCharCount < 10) {
        throw new Error(
          'FAILED_EXTRACTION: No extractable text found in document (file may be empty or an unscanned image-only PDF without OCR).',
        );
      }

      // Stage 6: Real BGE-M3 1024-Dimensional Dense Embeddings
      await updateProgress(80, 'EMBEDDING_BGE_M3_1024D');
      const embedTexts = chunks.map((c) => {
        const header = [doc.title, c.chapter, c.section, c.subsection]
          .filter(Boolean)
          .join(' — ');
        return header ? `${header}\n${c.content}` : c.content;
      });
      const embedRes = await this.bgeClient.embedTexts(embedTexts, 'document');

      // Stage 7: Store Relational Chunks + Real pgvector(1024) + PostgreSQL FTS tsvector Atomically
      await updateProgress(92, 'INDEXING_PGVECTOR_AND_FTS');
      const now = new Date();

      await this.prisma.$transaction(
        async (tx) => {
          await tx.knowledgeBaseChunk.deleteMany({ where: { versionId } });

          const insertedIds: { id: string; idx: number }[] = [];
          const chunkRows = chunks.map((c, idx) => {
            const chunkId = crypto.randomUUID();
            insertedIds.push({ id: chunkId, idx });
            return {
              id: chunkId,
              documentId: doc.id,
              versionId: version.id,
              versionNumber: version.versionNumber,
              chunkIndex: c.chunkIndex,
              pageNumber: c.pageNumber,
              pageStart: c.pageStart,
              pageEnd: c.pageEnd,
              parentHeading: c.parentHeading,
              chapter: c.chapter,
              section: c.section,
              subsection: c.subsection,
              clause: c.clause,
              sectionHeading: c.sectionHeading,
              content: c.content,
              contentHash: c.contentHash,
              tokenCount: c.tokenCount,
              language: c.language,
              category: doc.category,
              audience: doc.audience,
              jurisdiction: doc.jurisdiction,
              authorityType: doc.authorityType,
              sourceAuthority: doc.sourceAuthority,
              effectiveDate: doc.effectiveDate,
              extractionMethod: method,
              chunkingVersion: LEGAL_CHUNKING_VERSION,
              embeddingModel: embedRes.model,
              embeddingRevision: embedRes.revision,
              embeddedAt: now,
            };
          });

          // Bulk-insert relational chunks in 1 round trip instead of N sequential creates
          if (chunkRows.length > 0) {
            await tx.knowledgeBaseChunk.createMany({ data: chunkRows });
          }

          // Batched parameterized pgvector(1024) + FTS tsvector updates (25 chunks per query)
          const VECTOR_UPDATE_BATCH = 25;
          for (let start = 0; start < insertedIds.length; start += VECTOR_UPDATE_BATCH) {
            const slice = insertedIds.slice(start, start + VECTOR_UPDATE_BATCH);
            const valueTuples = slice.map((item) => {
              const vecLit = this.bgeClient.toPgVectorLiteral(embedRes.vectors[item.idx]);
              return Prisma.sql`(${item.id}::uuid, ${vecLit}::public.vector)`;
            });
            await tx.$executeRaw(Prisma.sql`
              UPDATE inquire_x.knowledge_base_chunks AS c
              SET
                embedding_1024 = v.vec,
                search_tsv = to_tsvector(
                  'simple',
                  coalesce(c.parent_heading, '') || ' ' ||
                  coalesce(c.chapter, '') || ' ' ||
                  coalesce(c.section, '') || ' ' ||
                  coalesce(c.subsection, '') || ' ' ||
                  coalesce(c.clause, '') || ' ' ||
                  coalesce(c.section_heading, '') || ' ' ||
                  coalesce(c.content, '')
                )
              FROM (VALUES ${Prisma.join(valueTuples)}) AS v(id, vec)
              WHERE c.id = v.id
            `);
          }

          await tx.knowledgeBaseDocumentVersion.update({
            where: { id: version.id },
            data: {
              extractionMethod: method,
              extractedCharCount,
              pageCount: Math.max(1, pages.length),
              chunkCount: chunks.length,
              embeddingProvider: embedRes.provider,
              embeddingModel: embedRes.model,
              embeddingModelRevision: embedRes.revision,
              embeddingDimensions: embedRes.dimension,
              chunkingVersion: LEGAL_CHUNKING_VERSION,
              normalizationVersion: NORMALIZATION_VERSION,
              ocrStatus,
              ocrConfidence,
              lowQualityPages,
              extractedStructureJson: structureJson,
              promptInjectionCount,
              status: KnowledgeBaseVersionStatus.INDEXED,
              progressPct: 100,
              processingStage: 'READY_FOR_REVIEW',
              errorMessage: null,
              indexedAt: now,
            },
          });

          // Never auto-publish; never disrupt an already-published version during replacement
          if (!isReplacementWhilePublished && doc.status !== KnowledgeBaseDocumentStatus.PUBLISHED) {
            await tx.knowledgeBaseDocument.update({
              where: { id: doc.id },
              data: { status: KnowledgeBaseDocumentStatus.INDEXED },
            });
          }
        },
        { maxWait: 15_000, timeout: 60_000 },
      );

      this.logger.log(
        `KB indexed doc=${doc.id} v${version.versionNumber}: ${chunks.length} legal chunks (${embedRes.model} ${embedRes.dimension}d, ${embedRes.latencyMs}ms)`,
      );
    } catch (err) {
      const safeError =
        err instanceof Error
          ? err.message.replace(/([A-Za-z]:\\|\/[\w.-]+\/)[^\s]+/g, '[path]').slice(0, 380)
          : 'Document processing failed due to an unreadable structure or embedding error.';

      this.logger.warn(
        `KB ingestion failed doc=${documentId} version=${versionId}: ${safeError}`,
      );

      await this.prisma.knowledgeBaseDocumentVersion
        .update({
          where: { id: versionId },
          data: {
            status: KnowledgeBaseVersionStatus.FAILED,
            progressPct: 0,
            processingStage: 'FAILED',
            errorMessage: safeError,
          },
        })
        .catch(() => {});

      if (!isReplacementWhilePublished) {
        await this.prisma.knowledgeBaseDocument
          .updateMany({
            where: {
              id: documentId,
              status: { not: KnowledgeBaseDocumentStatus.PUBLISHED },
            },
            data: { status: KnowledgeBaseDocumentStatus.FAILED },
          })
          .catch(() => {});
      }

      throw err;
    }
  }

  private serializeVersion(v: {
    id: string;
    versionNumber: number;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    sha256: string;
    storageProvider: string;
    extractionMethod: string;
    extractedCharCount: number;
    pageCount: number;
    chunkCount: number;
    embeddingProvider: string;
    embeddingModel: string;
    embeddingModelRevision: string | null;
    embeddingDimensions: number;
    chunkingVersion: string;
    normalizationVersion: string;
    ocrStatus: string;
    ocrConfidence: number | null;
    lowQualityPages: number[];
    status: KnowledgeBaseVersionStatus;
    progressPct: number;
    processingStage: string;
    retryCount: number;
    errorMessage: string | null;
    malwareScanStatus: string;
    promptInjectionCount: number;
    indexedAt: Date | null;
    publishedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
  }) {
    // NEVER return storagePath or storageKey!
    return {
      id: v.id,
      versionNumber: v.versionNumber,
      fileName: v.fileName,
      mimeType: v.mimeType,
      sizeBytes: v.sizeBytes,
      sha256Short: v.sha256.slice(0, 12),
      storageProvider: v.storageProvider,
      extractionMethod: v.extractionMethod,
      extractedCharCount: v.extractedCharCount,
      pageCount: v.pageCount,
      chunkCount: v.chunkCount,
      embeddingProvider: v.embeddingProvider,
      embeddingModel: v.embeddingModel,
      embeddingModelRevision: v.embeddingModelRevision,
      embeddingDimensions: v.embeddingDimensions,
      chunkingVersion: v.chunkingVersion,
      normalizationVersion: v.normalizationVersion,
      ocrStatus: v.ocrStatus,
      ocrConfidence: v.ocrConfidence,
      lowQualityPages: v.lowQualityPages,
      status: v.status,
      progressPct: v.progressPct,
      processingStage: v.processingStage,
      retryCount: v.retryCount,
      errorMessage: v.errorMessage,
      malwareScanStatus: v.malwareScanStatus,
      promptInjectionCount: v.promptInjectionCount,
      indexedAt: v.indexedAt?.toISOString() ?? null,
      publishedAt: v.publishedAt?.toISOString() ?? null,
      createdAt: v.createdAt.toISOString(),
      updatedAt: v.updatedAt.toISOString(),
    };
  }

  async getDiagnostics() {
    const activeCfg = this.bgeClient.getConfiguredModel();
    const [serviceInfo, queueStats, migrationCounts, recentLogs] = await Promise.all([
      this.bgeClient.getServiceInfo(true),
      this.queue.getQueueStats(),
      this.prisma.$queryRaw<
        {
          total_chunks: bigint;
          bge_1024_chunks: bigint;
          active_model_chunks: bigint;
          other_model_1024_chunks: bigint;
          legacy_256_chunks: bigint;
        }[]
      >(Prisma.sql`
        SELECT
          COUNT(*)::bigint AS total_chunks,
          COUNT(*) FILTER (WHERE embedding_1024 IS NOT NULL)::bigint AS bge_1024_chunks,
          COUNT(*) FILTER (WHERE embedding_1024 IS NOT NULL AND embedding_model = ${activeCfg.model})::bigint AS active_model_chunks,
          COUNT(*) FILTER (WHERE embedding_1024 IS NOT NULL AND embedding_model IS DISTINCT FROM ${activeCfg.model})::bigint AS other_model_1024_chunks,
          COUNT(*) FILTER (WHERE embedding_1024 IS NULL AND array_length(embedding, 1) > 0)::bigint AS legacy_256_chunks
        FROM inquire_x.knowledge_base_chunks
      `),
      this.prisma.ragRetrievalLog.findMany({
        orderBy: { createdAt: 'desc' },
        take: 30,
      }),
    ]);

    const avgRetrievalMs = recentLogs.length
      ? Math.round(
          recentLogs.reduce((a, r) => a + r.retrievalLatencyMs, 0) / recentLogs.length,
        )
      : 0;
    const avgEmbeddingMs = recentLogs.length
      ? Math.round(
          recentLogs.reduce((a, r) => a + r.embeddingLatencyMs, 0) / recentLogs.length,
        )
      : 0;
    const avgRerankMs = recentLogs.length
      ? Math.round(
          recentLogs.reduce((a, r) => a + r.rerankLatencyMs, 0) / recentLogs.length,
        )
      : 0;

    const counts = migrationCounts[0] ?? {
      total_chunks: 0n,
      bge_1024_chunks: 0n,
      active_model_chunks: 0n,
      other_model_1024_chunks: 0n,
      legacy_256_chunks: 0n,
    };

    return {
      embeddingService: serviceInfo,
      storage: {
        provider: this.storage.getStorageStatus(),
        clamAvConfigured: Boolean((process.env.CLAMAV_HOST || '').trim()),
      },
      queue: queueStats,
      vectorMigration: {
        activeEmbeddingModel: activeCfg.model,
        totalChunks: Number(counts.total_chunks),
        bge1024Chunks: Number(counts.bge_1024_chunks),
        activeModelChunks: Number(counts.active_model_chunks),
        otherModel1024Chunks: Number(counts.other_model_1024_chunks),
        legacy256Chunks: Number(counts.legacy_256_chunks),
        migrationComplete:
          Number(counts.legacy_256_chunks) === 0 && Number(counts.other_model_1024_chunks) === 0,
      },
      retrievalMetrics: {
        sampleCount: recentLogs.length,
        avgEmbeddingLatencyMs: avgEmbeddingMs,
        avgRetrievalLatencyMs: avgRetrievalMs,
        avgRerankLatencyMs: avgRerankMs,
        rerankerUsageRate: recentLogs.length
          ? Math.round(
              (recentLogs.filter((r) => r.rerankerUsed).length / recentLogs.length) * 100,
            )
          : 0,
      },
    };
  }

  /**
   * Safe Dual-Column Shadow Migration:
   * Re-embeds any existing Knowledge Base chunks missing `embedding_1024` (from legacy 256-dim system)
   * using BGE-M3 1024-dim vectors while preserving legacy `embedding Float[]` until explicitly finalized.
   */
  async migrateLegacyEmbeddings(req: AuthenticatedRequest) {
    const legacyChunks = await this.prisma.$queryRaw<
      { id: string; document_id: string; version_id: string; content: string; section_heading: string | null }[]
    >(Prisma.sql`
      SELECT id, document_id, version_id, content, section_heading
      FROM inquire_x.knowledge_base_chunks
      WHERE embedding_1024 IS NULL
      ORDER BY created_at ASC
      LIMIT 500
    `);

    if (legacyChunks.length === 0) {
      return {
        migratedChunks: 0,
        failedChunks: 0,
        message: 'All Knowledge Base chunks already have 1024-dimensional BGE-M3 embeddings.',
      };
    }

    const texts = legacyChunks.map((c) =>
      c.section_heading ? `${c.section_heading}\n${c.content}` : c.content,
    );
    const embedRes = await this.bgeClient.embedTexts(texts, 'document');
    const now = new Date();
    const touchedVersionIds = new Set<string>();

    for (let i = 0; i < legacyChunks.length; i++) {
      const ch = legacyChunks[i];
      const vecLit = this.bgeClient.toPgVectorLiteral(embedRes.vectors[i]);
      await this.prisma.$executeRaw(Prisma.sql`
        UPDATE inquire_x.knowledge_base_chunks
        SET
          embedding_1024 = ${vecLit}::public.vector,
          embedding_model = ${embedRes.model},
          embedding_revision = ${embedRes.revision},
          embedded_at = ${now},
          search_tsv = COALESCE(search_tsv, to_tsvector('simple', coalesce(section_heading, '') || ' ' || content))
        WHERE id = ${ch.id}::uuid
      `);
      touchedVersionIds.add(ch.version_id);
    }

    if (touchedVersionIds.size > 0) {
      await this.prisma.knowledgeBaseDocumentVersion.updateMany({
        where: { id: { in: Array.from(touchedVersionIds) } },
        data: {
          embeddingProvider: embedRes.provider,
          embeddingModel: embedRes.model,
          embeddingModelRevision: embedRes.revision,
          embeddingDimensions: embedRes.dimension,
        },
      });
    }

    this.retrieval.invalidatePublicCache();

    await this.audit.record({
      actorUserId: req.principal!.userId,
      actorRoleSnapshot: 'ADMIN',
      action: 'KB_EMBEDDINGS_MIGRATED_TO_BGE_M3',
      resourceType: 'KNOWLEDGE_BASE',
      outcome: 'SUCCESS',
      reasonCode: `MIGRATED_${legacyChunks.length}_CHUNKS`,
      requestId: req.requestId,
      ip: req.ip,
      metadata: {
        migratedChunks: legacyChunks.length,
        embeddingModel: embedRes.model,
        dimension: embedRes.dimension,
      },
    });

    return {
      migratedChunks: legacyChunks.length,
      failedChunks: 0,
      embeddingModel: embedRes.model,
      dimension: embedRes.dimension,
      latencyMs: embedRes.latencyMs,
      message: `Successfully migrated ${legacyChunks.length} chunks to ${embedRes.model} (${embedRes.dimension}d pgvector).`,
    };
  }

  async listDocuments(params: {
    q?: string;
    category?: string;
    audience?: string;
    status?: string;
  }) {
    const where: Record<string, unknown> = {};
    if (params.category && params.category !== 'ALL') {
      where.category = params.category;
    }
    if (params.audience && ['USER', 'ADVOCATE', 'BOTH'].includes(params.audience)) {
      where.audience = params.audience;
    }
    if (
      params.status &&
      ['DRAFT', 'PROCESSING', 'INDEXED', 'PUBLISHED', 'FAILED', 'DISABLED', 'ARCHIVED'].includes(
        params.status,
      )
    ) {
      where.status = params.status;
    }

    const [docs, allDocsSummary, recentAudits, serviceInfo] = await Promise.all([
      this.prisma.knowledgeBaseDocument.findMany({
        where,
        include: {
          uploadedBy: { select: { id: true, displayName: true, email: true } },
          versions: { orderBy: { versionNumber: 'desc' }, take: 10 },
        },
        orderBy: [{ updatedAt: 'desc' }],
        take: 120,
      }),
      this.prisma.knowledgeBaseDocument.findMany({
        select: {
          id: true,
          status: true,
          audience: true,
          category: true,
          activeVersionId: true,
          versions: { select: { id: true, chunkCount: true, status: true } },
        },
      }),
      this.prisma.auditLog.findMany({
        where: { resourceType: 'KNOWLEDGE_BASE' },
        orderBy: { createdAt: 'desc' },
        take: 25,
        select: {
          id: true,
          actorUserId: true,
          actorRoleSnapshot: true,
          action: true,
          resourceId: true,
          outcome: true,
          reasonCode: true,
          createdAt: true,
        },
      }),
      this.bgeClient.getServiceInfo(false),
    ]);

    const q = (params.q || '').trim().toLowerCase();
    const filtered = q
      ? docs.filter(
          (d) =>
            d.title.toLowerCase().includes(q) ||
            (d.description || '').toLowerCase().includes(q) ||
            d.category.toLowerCase().includes(q) ||
            d.jurisdiction.toLowerCase().includes(q) ||
            (d.sourceAuthority || '').toLowerCase().includes(q) ||
            d.tags.some((t) => t.toLowerCase().includes(q)) ||
            d.versions.some((v) => v.fileName.toLowerCase().includes(q)),
        )
      : docs;

    let publishedCount = 0;
    let processingCount = 0;
    let indexedCount = 0;
    let failedCount = 0;
    let disabledCount = 0;
    let totalLiveChunks = 0;
    let userAudienceLive = 0;
    let advocateAudienceLive = 0;
    let bothAudienceLive = 0;

    for (const d of allDocsSummary) {
      if (d.status === 'PUBLISHED') {
        publishedCount++;
        const activeV = d.versions.find((v) => v.id === d.activeVersionId);
        totalLiveChunks += activeV?.chunkCount ?? 0;
        if (d.audience === 'USER') userAudienceLive++;
        else if (d.audience === 'ADVOCATE') advocateAudienceLive++;
        else bothAudienceLive++;
      } else if (d.status === 'PROCESSING') processingCount++;
      else if (d.status === 'INDEXED') indexedCount++;
      else if (d.status === 'FAILED') failedCount++;
      else if (d.status === 'DISABLED') disabledCount++;
    }

    return {
      summary: {
        totalDocuments: allDocsSummary.length,
        publishedCount,
        processingCount,
        indexedCount,
        failedCount,
        disabledCount,
        totalLiveChunks,
        audienceBreakdown: {
          user: userAudienceLive,
          advocate: advocateAudienceLive,
          both: bothAudienceLive,
        },
        embeddingModel: serviceInfo.embeddingModel,
        embeddingDimensions: serviceInfo.embeddingDimension,
        embeddingServiceReady: serviceInfo.ready,
        rerankerEnabled: serviceInfo.rerankerEnabled,
        rerankerModel: serviceInfo.rerankerModel,
        storageProvider: this.storage.getStorageStatus(),
        queueBackend: this.queue.getQueueBackend(),
        maxFileBytes: KB_MAX_FILE_BYTES,
      },
      categories: Array.from(
        new Set([...KB_ALLOWED_CATEGORIES, ...allDocsSummary.map((d) => d.category)]),
      ),
      documents: filtered.map((d) => {
        const latestVersion = d.versions[0] ?? null;
        const activeVersion = d.versions.find((v) => v.id === d.activeVersionId) ?? null;
        const hasPendingReplacement = Boolean(
          latestVersion &&
            d.activeVersionId &&
            latestVersion.id !== d.activeVersionId &&
            (latestVersion.status === 'PROCESSING' ||
              latestVersion.status === 'INDEXED' ||
              latestVersion.status === 'FAILED'),
        );
        return {
          id: d.id,
          title: d.title,
          description: d.description,
          category: d.category,
          tags: d.tags,
          audience: d.audience,
          jurisdiction: d.jurisdiction,
          language: d.language,
          documentType: d.documentType,
          authorityType: d.authorityType,
          sourceAuthority: d.sourceAuthority,
          sourceUrl: d.sourceUrl,
          publicationDate: d.publicationDate?.toISOString() ?? null,
          effectiveDate: d.effectiveDate?.toISOString() ?? null,
          amendmentDate: d.amendmentDate?.toISOString() ?? null,
          lastVerifiedDate: d.lastVerifiedDate?.toISOString() ?? null,
          isSuperseded: d.isSuperseded,
          status: d.status,
          activeVersionId: d.activeVersionId,
          latestVersionNumber: d.latestVersionNumber,
          hasPendingReplacement,
          uploadedBy: {
            id: d.uploadedBy.id,
            displayName: d.uploadedBy.displayName,
            email: d.uploadedBy.email,
          },
          publishedAt: d.publishedAt?.toISOString() ?? null,
          disabledAt: d.disabledAt?.toISOString() ?? null,
          archivedAt: d.archivedAt?.toISOString() ?? null,
          createdAt: d.createdAt.toISOString(),
          updatedAt: d.updatedAt.toISOString(),
          activeVersion: activeVersion ? this.serializeVersion(activeVersion) : null,
          latestVersion: latestVersion ? this.serializeVersion(latestVersion) : null,
          versionCount: d.versions.length,
        };
      }),
      recentAudits: recentAudits.map((a) => ({
        ...a,
        createdAt: a.createdAt.toISOString(),
      })),
    };
  }

  async getDocumentDetail(documentId: string) {
    const doc = await this.prisma.knowledgeBaseDocument.findUnique({
      where: { id: documentId },
      include: {
        uploadedBy: { select: { id: true, displayName: true, email: true } },
        versions: { orderBy: { versionNumber: 'desc' } },
        jobs: { orderBy: { createdAt: 'desc' }, take: 8 },
      },
    });
    if (!doc) {
      throw new NotFoundException({
        code: 'KB_DOCUMENT_NOT_FOUND',
        message: 'Knowledge Base document not found.',
      });
    }

    const previewVersionId = doc.activeVersionId || doc.versions[0]?.id || null;
    const sampleChunks = previewVersionId
      ? await this.prisma.knowledgeBaseChunk.findMany({
          where: { versionId: previewVersionId },
          orderBy: { chunkIndex: 'asc' },
          take: 6,
          select: {
            id: true,
            chunkIndex: true,
            pageNumber: true,
            pageStart: true,
            pageEnd: true,
            chapter: true,
            section: true,
            subsection: true,
            sectionHeading: true,
            tokenCount: true,
            embeddingModel: true,
            content: true,
          },
        })
      : [];

    const audits = await this.prisma.auditLog.findMany({
      where: { resourceType: 'KNOWLEDGE_BASE', resourceId: doc.id },
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: {
        id: true,
        actorRoleSnapshot: true,
        action: true,
        outcome: true,
        reasonCode: true,
        createdAt: true,
      },
    });

    return {
      id: doc.id,
      title: doc.title,
      description: doc.description,
      category: doc.category,
      tags: doc.tags,
      audience: doc.audience,
      jurisdiction: doc.jurisdiction,
      language: doc.language,
      documentType: doc.documentType,
      authorityType: doc.authorityType,
      sourceAuthority: doc.sourceAuthority,
      sourceUrl: doc.sourceUrl,
      publicationDate: doc.publicationDate?.toISOString() ?? null,
      effectiveDate: doc.effectiveDate?.toISOString() ?? null,
      amendmentDate: doc.amendmentDate?.toISOString() ?? null,
      lastVerifiedDate: doc.lastVerifiedDate?.toISOString() ?? null,
      isSuperseded: doc.isSuperseded,
      status: doc.status,
      activeVersionId: doc.activeVersionId,
      latestVersionNumber: doc.latestVersionNumber,
      uploadedBy: doc.uploadedBy,
      publishedAt: doc.publishedAt?.toISOString() ?? null,
      disabledAt: doc.disabledAt?.toISOString() ?? null,
      archivedAt: doc.archivedAt?.toISOString() ?? null,
      createdAt: doc.createdAt.toISOString(),
      updatedAt: doc.updatedAt.toISOString(),
      versions: doc.versions.map((v) => this.serializeVersion(v)),
      jobs: doc.jobs.map((j) => ({
        id: j.id,
        correlationId: j.correlationId,
        jobType: j.jobType,
        status: j.status,
        queueBackend: j.queueBackend,
        attempts: j.attempts,
        maxAttempts: j.maxAttempts,
        progressPct: j.progressPct,
        stage: j.stage,
        errorMessage: j.errorMessage,
        createdAt: j.createdAt.toISOString(),
        completedAt: j.completedAt?.toISOString() ?? null,
      })),
      sampleChunks: sampleChunks.map((c) => ({
        id: c.id,
        chunkIndex: c.chunkIndex,
        pageNumber: c.pageNumber,
        pageStart: c.pageStart,
        pageEnd: c.pageEnd,
        chapter: c.chapter,
        section: c.section,
        subsection: c.subsection,
        sectionHeading: c.sectionHeading,
        tokenCount: c.tokenCount,
        embeddingModel: c.embeddingModel,
        preview: c.content.slice(0, 300) + (c.content.length > 300 ? '…' : ''),
      })),
      audits: audits.map((a) => ({ ...a, createdAt: a.createdAt.toISOString() })),
    };
  }

  async uploadNewDocument(
    file: Express.Multer.File,
    body: {
      title?: string;
      description?: string;
      category?: string;
      tags?: string | string[];
      audience?: string;
      jurisdiction?: string;
      language?: string;
      documentType?: string;
      authorityType?: string;
      sourceAuthority?: string;
      sourceUrl?: string;
      publicationDate?: string;
      effectiveDate?: string;
      lastVerifiedDate?: string;
    },
    req: AuthenticatedRequest,
  ) {
    if (!file || !file.buffer || file.buffer.length === 0) {
      throw new BadRequestException({
        code: 'EMPTY_FILE',
        message: 'Please select a non-empty PDF, DOCX, or TXT file.',
      });
    }
    if (file.size > KB_MAX_FILE_BYTES) {
      throw new BadRequestException({
        code: 'FILE_TOO_LARGE',
        message: `File exceeds the ${Math.round(KB_MAX_FILE_BYTES / (1024 * 1024))} MB Knowledge Base limit.`,
      });
    }

    const safeName = sanitizeFileName(file.originalname);
    const kind = detectAndValidateKbFileKind(file.buffer, safeName, file.mimetype);
    const heuristic = scanBufferHeuristics(file.buffer, kind);
    if (!heuristic.safe) {
      await this.audit.record({
        actorUserId: req.principal!.userId,
        actorRoleSnapshot: 'ADMIN',
        action: 'KB_UPLOAD_BLOCKED_SECURITY',
        resourceType: 'KNOWLEDGE_BASE',
        outcome: 'DENIED',
        reasonCode: 'MALWARE_OR_UNSAFE_CONTENT',
        requestId: req.requestId,
        ip: req.ip,
        userAgent: req.header('user-agent') || undefined,
        metadata: { fileName: safeName, kind },
      });
      throw new BadRequestException({
        code: 'MALWARE_OR_UNSAFE_CONTENT_DETECTED',
        message: heuristic.reason || 'Uploaded document failed security inspection.',
      });
    }

    const avScan = await this.storage.scanBufferWithClamAv(file.buffer);
    if (!avScan.safe) {
      await this.audit.record({
        actorUserId: req.principal!.userId,
        actorRoleSnapshot: 'ADMIN',
        action: 'KB_UPLOAD_BLOCKED_MALWARE',
        resourceType: 'KNOWLEDGE_BASE',
        outcome: 'DENIED',
        reasonCode: 'CLAMAV_INFECTED',
        requestId: req.requestId,
        ip: req.ip,
        metadata: { fileName: safeName },
      });
      throw new BadRequestException({
        code: 'MALWARE_OR_UNSAFE_CONTENT_DETECTED',
        message: avScan.detail || 'Malware threat detected in uploaded file.',
      });
    }

    const title = (body.title || path.basename(safeName, path.extname(safeName)))
      .trim()
      .slice(0, 200);
    if (title.length < 2) {
      throw new BadRequestException({
        code: 'INVALID_TITLE',
        message: 'Document title must be at least 2 characters.',
      });
    }

    const category = (body.category || 'General Legal Reference').trim().slice(0, 80);
    const description = body.description ? body.description.trim().slice(0, 1200) : null;
    const tags = parseTagsInput(body.tags);
    const audience = parseAudience(body.audience);
    const jurisdiction = (body.jurisdiction || 'India').trim().slice(0, 100);
    const language = (body.language || 'en').trim().slice(0, 20);
    const documentType = (body.documentType || 'LEGAL_REFERENCE').trim().slice(0, 60);
    const authorityType = parseAuthorityType(body.authorityType);
    const sourceAuthority = body.sourceAuthority ? body.sourceAuthority.trim().slice(0, 200) : null;
    const sourceUrl = sanitizeOptionalSourceUrl(body.sourceUrl);
    const publicationDate = parseOptionalDate(body.publicationDate);
    const effectiveDate = parseOptionalDate(body.effectiveDate);
    const lastVerifiedDate = parseOptionalDate(body.lastVerifiedDate);
    const sha256 = this.storage.sha256(file.buffer);

    const documentId = crypto.randomUUID();
    const versionId = crypto.randomUUID();
    const stored = await this.storage.putPrivateObject(
      documentId,
      versionId,
      file.buffer,
      file.mimetype || 'application/octet-stream',
    );

    const embedCfg = this.bgeClient.getConfiguredModel();

    const created = await this.prisma.$transaction(async (tx) => {
      const doc = await tx.knowledgeBaseDocument.create({
        data: {
          id: documentId,
          title,
          description,
          category,
          tags,
          audience,
          jurisdiction,
          language,
          documentType,
          authorityType,
          sourceAuthority,
          sourceUrl,
          publicationDate,
          effectiveDate,
          lastVerifiedDate,
          status: KnowledgeBaseDocumentStatus.PROCESSING,
          latestVersionNumber: 1,
          uploadedByUserId: req.principal!.userId,
        },
      });

      const ver = await tx.knowledgeBaseDocumentVersion.create({
        data: {
          id: versionId,
          documentId: doc.id,
          versionNumber: 1,
          fileName: safeName,
          mimeType: file.mimetype || 'application/octet-stream',
          sizeBytes: file.size,
          sha256,
          storageProvider: stored.storageProvider,
          storageKey: stored.storageKey,
          storagePath: stored.storagePath,
          embeddingProvider: embedCfg.provider,
          embeddingModel: embedCfg.model,
          embeddingModelRevision: embedCfg.revision,
          embeddingDimensions: embedCfg.dimension,
          chunkingVersion: LEGAL_CHUNKING_VERSION,
          normalizationVersion: NORMALIZATION_VERSION,
          status: KnowledgeBaseVersionStatus.PROCESSING,
          progressPct: 10,
          processingStage: 'QUEUED',
          malwareScanStatus: avScan.status,
          uploadedByUserId: req.principal!.userId,
        },
      });

      return { doc, ver };
    });

    const jobMeta = await this.queue.enqueueJob({
      documentId: created.doc.id,
      versionId: created.ver.id,
      kind,
      isReplacementWhilePublished: false,
      jobType: KnowledgeBaseJobType.DOCUMENT_INGEST,
      correlationId: req.requestId,
    });

    await this.audit.record({
      actorUserId: req.principal!.userId,
      actorRoleSnapshot: 'ADMIN',
      action: 'KB_DOCUMENT_UPLOADED',
      resourceType: 'KNOWLEDGE_BASE',
      resourceId: created.doc.id,
      outcome: 'SUCCESS',
      reasonCode: 'QUEUED_FOR_INDEXING',
      requestId: req.requestId,
      ip: req.ip,
      userAgent: req.header('user-agent') || undefined,
      metadata: {
        versionNumber: 1,
        audience,
        category,
        jurisdiction,
        authorityType,
        sizeBytes: file.size,
        storageProvider: stored.storageProvider,
        malwareScanStatus: avScan.status,
      },
    });

    return {
      id: created.doc.id,
      title: created.doc.title,
      audience: created.doc.audience,
      status: created.doc.status,
      job: jobMeta,
      version: this.serializeVersion(created.ver),
    };
  }

  async replaceDocumentFile(
    documentId: string,
    file: Express.Multer.File,
    req: AuthenticatedRequest,
  ) {
    const doc = await this.prisma.knowledgeBaseDocument.findUnique({
      where: { id: documentId },
    });
    if (!doc) {
      throw new NotFoundException({
        code: 'KB_DOCUMENT_NOT_FOUND',
        message: 'Knowledge Base document not found.',
      });
    }

    if (!file || !file.buffer || file.buffer.length === 0) {
      throw new BadRequestException({
        code: 'EMPTY_FILE',
        message: 'Please select a non-empty PDF, DOCX, or TXT replacement file.',
      });
    }
    if (file.size > KB_MAX_FILE_BYTES) {
      throw new BadRequestException({
        code: 'FILE_TOO_LARGE',
        message: `File exceeds the ${Math.round(KB_MAX_FILE_BYTES / (1024 * 1024))} MB Knowledge Base limit.`,
      });
    }

    const safeName = sanitizeFileName(file.originalname);
    const kind = detectAndValidateKbFileKind(file.buffer, safeName, file.mimetype);
    const heuristic = scanBufferHeuristics(file.buffer, kind);
    if (!heuristic.safe) {
      await this.audit.record({
        actorUserId: req.principal!.userId,
        actorRoleSnapshot: 'ADMIN',
        action: 'KB_REPLACE_BLOCKED_SECURITY',
        resourceType: 'KNOWLEDGE_BASE',
        resourceId: doc.id,
        outcome: 'DENIED',
        reasonCode: 'MALWARE_OR_UNSAFE_CONTENT',
        requestId: req.requestId,
        ip: req.ip,
      });
      throw new BadRequestException({
        code: 'MALWARE_OR_UNSAFE_CONTENT_DETECTED',
        message: heuristic.reason || 'Replacement file failed security inspection.',
      });
    }

    const avScan = await this.storage.scanBufferWithClamAv(file.buffer);
    if (!avScan.safe) {
      throw new BadRequestException({
        code: 'MALWARE_OR_UNSAFE_CONTENT_DETECTED',
        message: avScan.detail || 'Malware threat detected in replacement file.',
      });
    }

    const versionId = crypto.randomUUID();
    const nextVersionNumber = doc.latestVersionNumber + 1;
    const sha256 = this.storage.sha256(file.buffer);
    const stored = await this.storage.putPrivateObject(
      doc.id,
      versionId,
      file.buffer,
      file.mimetype || 'application/octet-stream',
    );

    const embedCfg = this.bgeClient.getConfiguredModel();
    const isPublishedNow =
      doc.status === KnowledgeBaseDocumentStatus.PUBLISHED && Boolean(doc.activeVersionId);

    const createdVersion = await this.prisma.$transaction(async (tx) => {
      const ver = await tx.knowledgeBaseDocumentVersion.create({
        data: {
          id: versionId,
          documentId: doc.id,
          versionNumber: nextVersionNumber,
          fileName: safeName,
          mimeType: file.mimetype || 'application/octet-stream',
          sizeBytes: file.size,
          sha256,
          storageProvider: stored.storageProvider,
          storageKey: stored.storageKey,
          storagePath: stored.storagePath,
          embeddingProvider: embedCfg.provider,
          embeddingModel: embedCfg.model,
          embeddingModelRevision: embedCfg.revision,
          embeddingDimensions: embedCfg.dimension,
          chunkingVersion: LEGAL_CHUNKING_VERSION,
          normalizationVersion: NORMALIZATION_VERSION,
          status: KnowledgeBaseVersionStatus.PROCESSING,
          progressPct: 10,
          processingStage: 'QUEUED',
          malwareScanStatus: avScan.status,
          uploadedByUserId: req.principal!.userId,
        },
      });

      await tx.knowledgeBaseDocument.update({
        where: { id: doc.id },
        data: {
          latestVersionNumber: nextVersionNumber,
          ...(isPublishedNow ? {} : { status: KnowledgeBaseDocumentStatus.PROCESSING }),
        },
      });

      return ver;
    });

    const jobMeta = await this.queue.enqueueJob({
      documentId: doc.id,
      versionId: createdVersion.id,
      kind,
      isReplacementWhilePublished: isPublishedNow,
      jobType: KnowledgeBaseJobType.DOCUMENT_INGEST,
      correlationId: req.requestId,
    });

    await this.audit.record({
      actorUserId: req.principal!.userId,
      actorRoleSnapshot: 'ADMIN',
      action: 'KB_DOCUMENT_VERSION_UPLOADED',
      resourceType: 'KNOWLEDGE_BASE',
      resourceId: doc.id,
      outcome: 'SUCCESS',
      reasonCode: `V${nextVersionNumber}_QUEUED`,
      requestId: req.requestId,
      ip: req.ip,
      metadata: {
        versionNumber: nextVersionNumber,
        previousVersionKeptLive: isPublishedNow,
      },
    });

    return {
      documentId: doc.id,
      previousVersionKeptLive: isPublishedNow,
      job: jobMeta,
      version: this.serializeVersion(createdVersion),
    };
  }

  async updateMetadata(
    documentId: string,
    dto: UpdateKbMetadataDto,
    req: AuthenticatedRequest,
  ) {
    const existing = await this.prisma.knowledgeBaseDocument.findUnique({
      where: { id: documentId },
    });
    if (!existing) {
      throw new NotFoundException({
        code: 'KB_DOCUMENT_NOT_FOUND',
        message: 'Knowledge Base document not found.',
      });
    }

    const nextCategory = dto.category ? dto.category.trim().slice(0, 80) : existing.category;
    const nextAudience = dto.audience ? parseAudience(dto.audience) : existing.audience;
    const nextTags = dto.tags ? parseTagsInput(dto.tags) : existing.tags;
    const nextJurisdiction = dto.jurisdiction
      ? dto.jurisdiction.trim().slice(0, 100)
      : existing.jurisdiction;
    const nextAuthorityType = dto.authorityType
      ? parseAuthorityType(dto.authorityType)
      : existing.authorityType;
    const nextSourceAuthority =
      dto.sourceAuthority !== undefined
        ? dto.sourceAuthority.trim().slice(0, 200) || null
        : existing.sourceAuthority;
    const nextSourceUrl =
      dto.sourceUrl !== undefined
        ? sanitizeOptionalSourceUrl(dto.sourceUrl)
        : existing.sourceUrl;
    const nextEffectiveDate =
      dto.effectiveDate !== undefined
        ? parseOptionalDate(dto.effectiveDate)
        : existing.effectiveDate;

    const updated = await this.prisma.$transaction(async (tx) => {
      const doc = await tx.knowledgeBaseDocument.update({
        where: { id: documentId },
        data: {
          ...(dto.title ? { title: dto.title.trim().slice(0, 200) } : {}),
          ...(dto.description !== undefined
            ? { description: dto.description.trim().slice(0, 1200) || null }
            : {}),
          category: nextCategory,
          tags: nextTags,
          audience: nextAudience,
          jurisdiction: nextJurisdiction,
          ...(dto.language ? { language: dto.language.trim().slice(0, 20) } : {}),
          ...(dto.documentType ? { documentType: dto.documentType.trim().slice(0, 60) } : {}),
          authorityType: nextAuthorityType,
          sourceAuthority: nextSourceAuthority,
          sourceUrl: nextSourceUrl,
          ...(dto.publicationDate !== undefined
            ? { publicationDate: parseOptionalDate(dto.publicationDate) }
            : {}),
          effectiveDate: nextEffectiveDate,
          ...(dto.amendmentDate !== undefined
            ? { amendmentDate: parseOptionalDate(dto.amendmentDate) }
            : {}),
          ...(dto.lastVerifiedDate !== undefined
            ? { lastVerifiedDate: parseOptionalDate(dto.lastVerifiedDate) }
            : {}),
          ...(dto.isSuperseded !== undefined ? { isSuperseded: dto.isSuperseded } : {}),
        },
      });

      await tx.knowledgeBaseChunk.updateMany({
        where: { documentId },
        data: {
          category: nextCategory,
          audience: nextAudience,
          jurisdiction: nextJurisdiction,
          authorityType: nextAuthorityType,
          sourceAuthority: nextSourceAuthority,
          effectiveDate: nextEffectiveDate,
        },
      });

      return doc;
    });

    this.retrieval.invalidatePublicCache();

    await this.audit.record({
      actorUserId: req.principal!.userId,
      actorRoleSnapshot: 'ADMIN',
      action: 'KB_DOCUMENT_UPDATED',
      resourceType: 'KNOWLEDGE_BASE',
      resourceId: documentId,
      outcome: 'SUCCESS',
      requestId: req.requestId,
      ip: req.ip,
      metadata: {
        audience: updated.audience,
        category: updated.category,
        jurisdiction: updated.jurisdiction,
        authorityType: updated.authorityType,
      },
    });

    return {
      id: updated.id,
      title: updated.title,
      description: updated.description,
      category: updated.category,
      tags: updated.tags,
      audience: updated.audience,
      jurisdiction: updated.jurisdiction,
      authorityType: updated.authorityType,
      sourceAuthority: updated.sourceAuthority,
      sourceUrl: updated.sourceUrl,
      status: updated.status,
      updatedAt: updated.updatedAt.toISOString(),
    };
  }

  async publishDocument(
    documentId: string,
    targetVersionId: string | null,
    req: AuthenticatedRequest,
  ) {
    const doc = await this.prisma.knowledgeBaseDocument.findUnique({
      where: { id: documentId },
      include: { versions: { orderBy: { versionNumber: 'desc' } } },
    });
    if (!doc) {
      throw new NotFoundException({
        code: 'KB_DOCUMENT_NOT_FOUND',
        message: 'Knowledge Base document not found.',
      });
    }

    const candidate = targetVersionId
      ? doc.versions.find((v) => v.id === targetVersionId)
      : doc.versions.find(
          (v) =>
            v.status === KnowledgeBaseVersionStatus.INDEXED ||
            v.status === KnowledgeBaseVersionStatus.PUBLISHED ||
            v.status === KnowledgeBaseVersionStatus.SUPERSEDED,
        );

    if (!candidate) {
      throw new BadRequestException({
        code: 'NO_INDEXED_VERSION_AVAILABLE',
        message:
          'This document cannot be published yet because no version has finished indexing.',
      });
    }
    if (
      candidate.status === KnowledgeBaseVersionStatus.PROCESSING ||
      candidate.status === KnowledgeBaseVersionStatus.FAILED ||
      candidate.chunkCount <= 0
    ) {
      throw new BadRequestException({
        code: 'VERSION_NOT_READY_FOR_PUBLISH',
        message:
          'Only successfully processed and indexed versions with valid chunks can be published.',
      });
    }

    // Verify all chunks in candidate version actually have valid 1024-dim pgvector embeddings before publishing!
    const embedCheck = await this.prisma.$queryRaw<{ embedded: bigint; total: bigint }[]>(
      Prisma.sql`
        SELECT
          COUNT(*) FILTER (WHERE embedding_1024 IS NOT NULL)::bigint AS embedded,
          COUNT(*)::bigint AS total
        FROM inquire_x.knowledge_base_chunks
        WHERE version_id = ${candidate.id}::uuid
      `,
    );
    const total = Number(embedCheck[0]?.total ?? 0n);
    const embedded = Number(embedCheck[0]?.embedded ?? 0n);
    if (total === 0 || embedded < total) {
      throw new BadRequestException({
        code: 'INCOMPLETE_EMBEDDINGS',
        message: `Cannot publish partially indexed version (${embedded}/${total} chunks embedded). Reprocess first.`,
      });
    }

    const now = new Date();
    const isRollback = Boolean(
      doc.activeVersionId &&
        doc.activeVersionId !== candidate.id &&
        candidate.status === KnowledgeBaseVersionStatus.SUPERSEDED,
    );

    await this.prisma.$transaction(async (tx) => {
      await tx.knowledgeBaseDocumentVersion.updateMany({
        where: {
          documentId: doc.id,
          id: { not: candidate.id },
          status: KnowledgeBaseVersionStatus.PUBLISHED,
        },
        data: { status: KnowledgeBaseVersionStatus.SUPERSEDED },
      });

      await tx.knowledgeBaseDocumentVersion.update({
        where: { id: candidate.id },
        data: {
          status: KnowledgeBaseVersionStatus.PUBLISHED,
          publishedAt: now,
        },
      });

      await tx.knowledgeBaseDocument.update({
        where: { id: doc.id },
        data: {
          activeVersionId: candidate.id,
          status: KnowledgeBaseDocumentStatus.PUBLISHED,
          publishedAt: now,
          disabledAt: null,
          archivedAt: null,
        },
      });
    });

    this.retrieval.invalidatePublicCache();

    await this.audit.record({
      actorUserId: req.principal!.userId,
      actorRoleSnapshot: 'ADMIN',
      action: isRollback ? 'KB_VERSION_ROLLED_BACK' : 'KB_DOCUMENT_PUBLISHED',
      resourceType: 'KNOWLEDGE_BASE',
      resourceId: doc.id,
      outcome: 'SUCCESS',
      reasonCode: `V${candidate.versionNumber}_LIVE`,
      requestId: req.requestId,
      ip: req.ip,
      metadata: {
        versionNumber: candidate.versionNumber,
        chunkCount: candidate.chunkCount,
        audience: doc.audience,
        embeddingModel: candidate.embeddingModel,
      },
    });

    return {
      documentId: doc.id,
      status: KnowledgeBaseDocumentStatus.PUBLISHED,
      activeVersionId: candidate.id,
      activeVersionNumber: candidate.versionNumber,
      publishedAt: now.toISOString(),
    };
  }

  async disableDocument(documentId: string, reason: string | undefined, req: AuthenticatedRequest) {
    const doc = await this.prisma.knowledgeBaseDocument.findUnique({ where: { id: documentId } });
    if (!doc) {
      throw new NotFoundException({
        code: 'KB_DOCUMENT_NOT_FOUND',
        message: 'Knowledge Base document not found.',
      });
    }

    const now = new Date();
    await this.prisma.knowledgeBaseDocument.update({
      where: { id: documentId },
      data: {
        status: KnowledgeBaseDocumentStatus.DISABLED,
        disabledAt: now,
      },
    });

    this.retrieval.invalidatePublicCache();

    await this.audit.record({
      actorUserId: req.principal!.userId,
      actorRoleSnapshot: 'ADMIN',
      action: 'KB_DOCUMENT_DISABLED',
      resourceType: 'KNOWLEDGE_BASE',
      resourceId: documentId,
      outcome: 'SUCCESS',
      reasonCode: reason?.trim().slice(0, 90) || 'ADMIN_DISABLED',
      requestId: req.requestId,
      ip: req.ip,
    });

    return {
      documentId,
      status: KnowledgeBaseDocumentStatus.DISABLED,
      disabledAt: now.toISOString(),
    };
  }

  async archiveDocument(documentId: string, reason: string | undefined, req: AuthenticatedRequest) {
    const doc = await this.prisma.knowledgeBaseDocument.findUnique({ where: { id: documentId } });
    if (!doc) {
      throw new NotFoundException({
        code: 'KB_DOCUMENT_NOT_FOUND',
        message: 'Knowledge Base document not found.',
      });
    }

    const now = new Date();
    await this.prisma.knowledgeBaseDocument.update({
      where: { id: documentId },
      data: {
        status: KnowledgeBaseDocumentStatus.ARCHIVED,
        archivedAt: now,
      },
    });

    this.retrieval.invalidatePublicCache();

    await this.audit.record({
      actorUserId: req.principal!.userId,
      actorRoleSnapshot: 'ADMIN',
      action: 'KB_DOCUMENT_ARCHIVED',
      resourceType: 'KNOWLEDGE_BASE',
      resourceId: documentId,
      outcome: 'SUCCESS',
      reasonCode: reason?.trim().slice(0, 90) || 'ADMIN_ARCHIVED',
      requestId: req.requestId,
      ip: req.ip,
    });

    return {
      documentId,
      status: KnowledgeBaseDocumentStatus.ARCHIVED,
      archivedAt: now.toISOString(),
    };
  }

  async reprocessLatestVersion(documentId: string, req: AuthenticatedRequest) {
    const doc = await this.prisma.knowledgeBaseDocument.findUnique({
      where: { id: documentId },
      include: { versions: { orderBy: { versionNumber: 'desc' }, take: 1 } },
    });
    if (!doc || !doc.versions[0]) {
      throw new NotFoundException({
        code: 'KB_DOCUMENT_NOT_FOUND',
        message: 'Knowledge Base document or version not found.',
      });
    }

    const target = doc.versions[0];
    const ext = path.extname(target.fileName).toLowerCase();
    const kind: 'PDF' | 'DOCX' | 'TXT' =
      ext === '.pdf' ? 'PDF' : ext === '.docx' ? 'DOCX' : 'TXT';
    const isReplacementWhilePublished =
      doc.status === KnowledgeBaseDocumentStatus.PUBLISHED &&
      Boolean(doc.activeVersionId) &&
      doc.activeVersionId !== target.id;

    await this.prisma.knowledgeBaseDocumentVersion.update({
      where: { id: target.id },
      data: {
        status: KnowledgeBaseVersionStatus.PROCESSING,
        progressPct: 10,
        processingStage: 'REPROCESSING_QUEUED',
        errorMessage: null,
        retryCount: { increment: 1 },
      },
    });

    if (!isReplacementWhilePublished && doc.status !== KnowledgeBaseDocumentStatus.PUBLISHED) {
      await this.prisma.knowledgeBaseDocument.update({
        where: { id: doc.id },
        data: { status: KnowledgeBaseDocumentStatus.PROCESSING },
      });
    }

    const jobMeta = await this.queue.enqueueJob({
      documentId: doc.id,
      versionId: target.id,
      kind,
      isReplacementWhilePublished,
      jobType: KnowledgeBaseJobType.DOCUMENT_REPROCESS,
      correlationId: req.requestId,
    });

    await this.audit.record({
      actorUserId: req.principal!.userId,
      actorRoleSnapshot: 'ADMIN',
      action: 'KB_DOCUMENT_REPROCESS_TRIGGERED',
      resourceType: 'KNOWLEDGE_BASE',
      resourceId: doc.id,
      outcome: 'SUCCESS',
      reasonCode: `RETRY_${target.retryCount + 1}`,
      requestId: req.requestId,
      ip: req.ip,
      metadata: { versionNumber: target.versionNumber, retryCount: target.retryCount + 1 },
    });

    return {
      documentId: doc.id,
      versionId: target.id,
      versionNumber: target.versionNumber,
      retryCount: target.retryCount + 1,
      job: jobMeta,
      status: 'PROCESSING',
    };
  }

  async deleteDocument(documentId: string, req: AuthenticatedRequest) {
    const doc = await this.prisma.knowledgeBaseDocument.findUnique({
      where: { id: documentId },
      include: {
        versions: {
          select: { id: true, storageProvider: true, storageKey: true, storagePath: true },
        },
      },
    });
    if (!doc) {
      throw new NotFoundException({
        code: 'KB_DOCUMENT_NOT_FOUND',
        message: 'Knowledge Base document not found.',
      });
    }

    await this.prisma.knowledgeBaseDocument.delete({ where: { id: documentId } });
    this.retrieval.invalidatePublicCache();

    for (const v of doc.versions) {
      await this.storage.deletePrivateObject(v);
    }
    await this.storage.removeLocalDocumentDirectory(doc.id);

    await this.audit.record({
      actorUserId: req.principal!.userId,
      actorRoleSnapshot: 'ADMIN',
      action: 'KB_DOCUMENT_DELETED',
      resourceType: 'KNOWLEDGE_BASE',
      resourceId: documentId,
      outcome: 'SUCCESS',
      requestId: req.requestId,
      ip: req.ip,
      metadata: {
        versionsRemoved: doc.versions.length,
        audience: doc.audience,
      },
    });

    return { deleted: true, id: documentId };
  }
}

/* ── Admin Knowledge Base Controller ───────────────────────────────────── */
@Controller('admin/knowledge-base')
@UseGuards(JwtCookieAuthGuard, RbacGuard)
export class AdminKnowledgeBaseController {
  constructor(private readonly kb: KnowledgeBaseService) {}

  @Get('diagnostics')
  @RequireRoles('ADMIN')
  async diagnostics(@Req() req: AuthenticatedRequest) {
    const data = await this.kb.getDiagnostics();
    return { success: true, data, meta: { requestId: req.requestId } };
  }

  @Post('migrate-embeddings')
  @RequireRoles('ADMIN')
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @HttpCode(HttpStatus.OK)
  async migrateEmbeddings(@Req() req: AuthenticatedRequest) {
    const data = await this.kb.migrateLegacyEmbeddings(req);
    return { success: true, data, meta: { requestId: req.requestId } };
  }

  @Get()
  @RequireRoles('ADMIN')
  async list(
    @Query('q') q?: string,
    @Query('category') category?: string,
    @Query('audience') audience?: string,
    @Query('status') status?: string,
    @Req() req?: AuthenticatedRequest,
  ) {
    const data = await this.kb.listDocuments({ q, category, audience, status });
    return { success: true, data, meta: { requestId: req?.requestId } };
  }

  @Get(':id')
  @RequireRoles('ADMIN')
  async detail(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    const data = await this.kb.getDocumentDetail(id);
    return { success: true, data, meta: { requestId: req.requestId } };
  }

  @Post('upload')
  @RequireRoles('ADMIN')
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  @UseInterceptors(
    UploadMemoryGuardInterceptor,
    FileInterceptor('file', {
      limits: { fileSize: KB_MAX_FILE_BYTES },
    }),
  )
  async upload(
    @UploadedFile() file: Express.Multer.File,
    @Body()
    body: {
      title?: string;
      description?: string;
      category?: string;
      tags?: string | string[];
      audience?: string;
      jurisdiction?: string;
      language?: string;
      documentType?: string;
      authorityType?: string;
      sourceAuthority?: string;
      sourceUrl?: string;
      publicationDate?: string;
      effectiveDate?: string;
      lastVerifiedDate?: string;
    },
    @Req() req: AuthenticatedRequest,
  ) {
    const data = await this.kb.uploadNewDocument(file, body, req);
    return { success: true, data, meta: { requestId: req.requestId } };
  }

  @Post(':id/replace')
  @RequireRoles('ADMIN')
  @Throttle({ default: { ttl: 60_000, limit: 15 } })
  @UseInterceptors(
    UploadMemoryGuardInterceptor,
    FileInterceptor('file', {
      limits: { fileSize: KB_MAX_FILE_BYTES },
    }),
  )
  async replace(
    @Param('id') id: string,
    @UploadedFile() file: Express.Multer.File,
    @Req() req: AuthenticatedRequest,
  ) {
    const data = await this.kb.replaceDocumentFile(id, file, req);
    return { success: true, data, meta: { requestId: req.requestId } };
  }

  @Patch(':id')
  @RequireRoles('ADMIN')
  async updateMetadata(
    @Param('id') id: string,
    @Body() dto: UpdateKbMetadataDto,
    @Req() req: AuthenticatedRequest,
  ) {
    const data = await this.kb.updateMetadata(id, dto, req);
    return { success: true, data, meta: { requestId: req.requestId } };
  }

  @Post(':id/publish')
  @RequireRoles('ADMIN')
  @HttpCode(HttpStatus.OK)
  async publish(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    const data = await this.kb.publishDocument(id, null, req);
    return { success: true, data, meta: { requestId: req.requestId } };
  }

  @Post(':id/versions/:versionId/publish')
  @RequireRoles('ADMIN')
  @HttpCode(HttpStatus.OK)
  async publishVersion(
    @Param('id') id: string,
    @Param('versionId') versionId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const data = await this.kb.publishDocument(id, versionId, req);
    return { success: true, data, meta: { requestId: req.requestId } };
  }

  @Post(':id/versions/:versionId/rollback')
  @RequireRoles('ADMIN')
  @HttpCode(HttpStatus.OK)
  async rollbackVersion(
    @Param('id') id: string,
    @Param('versionId') versionId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const data = await this.kb.publishDocument(id, versionId, req);
    return { success: true, data, meta: { requestId: req.requestId } };
  }

  @Post(':id/disable')
  @RequireRoles('ADMIN')
  @HttpCode(HttpStatus.OK)
  async disable(
    @Param('id') id: string,
    @Body() dto: ReasonOptionalDto,
    @Req() req: AuthenticatedRequest,
  ) {
    const data = await this.kb.disableDocument(id, dto?.reason, req);
    return { success: true, data, meta: { requestId: req.requestId } };
  }

  @Post(':id/archive')
  @RequireRoles('ADMIN')
  @HttpCode(HttpStatus.OK)
  async archive(
    @Param('id') id: string,
    @Body() dto: ReasonOptionalDto,
    @Req() req: AuthenticatedRequest,
  ) {
    const data = await this.kb.archiveDocument(id, dto?.reason, req);
    return { success: true, data, meta: { requestId: req.requestId } };
  }

  @Post(':id/reprocess')
  @RequireRoles('ADMIN')
  @Throttle({ default: { ttl: 60_000, limit: 15 } })
  @HttpCode(HttpStatus.OK)
  async reprocess(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    const data = await this.kb.reprocessLatestVersion(id, req);
    return { success: true, data, meta: { requestId: req.requestId } };
  }

  @Delete(':id')
  @RequireRoles('ADMIN')
  async remove(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    const data = await this.kb.deleteDocument(id, req);
    return { success: true, data, meta: { requestId: req.requestId } };
  }
}
