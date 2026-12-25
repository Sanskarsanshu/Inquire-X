import crypto from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { KnowledgeBaseAudience, LegalAuthorityType, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.module';
import { BgeEmbeddingClientService } from './bge-embedding-client.service';
import {
  analyzeLegalQuery,
  buildSafeTsQueryString,
  type AnalyzedLegalQuery,
} from './query-understanding.util';

export interface HybridKbChunkHit {
  chunkId: string;
  documentId: string;
  versionId: string;
  versionNumber: number;
  title: string;
  category: string;
  audience: KnowledgeBaseAudience;
  jurisdiction: string;
  authorityType: LegalAuthorityType;
  sourceAuthority: string | null;
  sourceUrl: string | null;
  effectiveDate: string | null;
  pageStart: number;
  pageEnd: number;
  chapter: string | null;
  section: string | null;
  subsection: string | null;
  clause: string | null;
  sectionHeading: string | null;
  chunkIndex: number;
  content: string;
  embeddingModel: string;
  denseRank: number | null;
  denseScore: number | null;
  keywordRank: number | null;
  keywordScore: number | null;
  rrfScore: number;
  rerankScore: number | null;
  finalScore: number;
  channels: ('dense' | 'keyword')[];
}

export interface HybridRetrievalResult {
  queryId: string;
  analyzed: AnalyzedLegalQuery;
  hits: HybridKbChunkHit[];
  totalPublishedDocs: number;
  denseCount: number;
  keywordCount: number;
  fusedCount: number;
  rerankedCount: number;
  rerankerUsed: boolean;
  embeddingModel: string;
  embeddingLatencyMs: number;
  retrievalLatencyMs: number;
  rerankLatencyMs: number;
  cacheHit: boolean;
}

export interface PrivateChunkHit {
  chunkId: string;
  documentId: string;
  fileName: string;
  extractionMethod: string;
  chunkIndex: number;
  pageNumber: number;
  sectionHeading: string | null;
  content: string;
  score: number;
  denseScore?: number;
  channels: ('dense' | 'keyword')[];
}

interface RawKbRow {
  chunk_id: string;
  document_id: string;
  version_id: string;
  version_number: number;
  title: string;
  category: string;
  audience: KnowledgeBaseAudience;
  jurisdiction: string;
  authority_type: LegalAuthorityType;
  source_authority: string | null;
  source_url: string | null;
  effective_date: Date | null;
  is_superseded: boolean;
  page_start: number;
  page_end: number;
  chapter: string | null;
  section: string | null;
  subsection: string | null;
  clause: string | null;
  section_heading: string | null;
  chunk_index: number;
  content: string;
  embedding_model: string;
  score: number;
}

const AUTHORITY_TIE_BONUS: Record<string, number> = {
  OFFICIAL_LEGISLATION: 0.0025,
  COURT_JUDGMENT: 0.0022,
  GOVERNMENT_NOTIFICATION: 0.002,
  OFFICIAL_RULES_REGULATIONS: 0.0018,
  GOVERNMENT_PUBLICATION: 0.0014,
  VERIFIED_SECONDARY_REFERENCE: 0.0008,
  INTERNAL_REFERENCE: 0.0003,
  GENERAL_EDUCATIONAL: 0.0,
};

const KB_CACHE_TTL_MS = 60_000;
const KB_CACHE_MAX = 200;

@Injectable()
export class HybridRetrievalService {
  private readonly logger = new Logger(HybridRetrievalService.name);
  private readonly publicQueryCache = new Map<
    string,
    { expiresAt: number; result: HybridRetrievalResult }
  >();

  constructor(
    private readonly prisma: PrismaService,
    private readonly bgeClient: BgeEmbeddingClientService,
  ) {}

  invalidatePublicCache(): void {
    this.publicQueryCache.clear();
  }

  /**
   * Fast 1-row indexed SQL check: verifies whether any active PUBLISHED KB chunks exist
   * in the opposite language before ever spending a translation API call.
   */
  async hasPublishedChunksInLanguage(
    allowedAudiences: KnowledgeBaseAudience[],
    targetLanguage: 'en' | 'hi',
  ): Promise<boolean> {
    if (allowedAudiences.length === 0) return false;
    const audienceLiterals = allowedAudiences.map((a) => String(a));
    const langList = targetLanguage === 'en' ? ['en', 'mixed'] : ['hi', 'mixed'];
    try {
      const rows = await this.prisma.$queryRaw<{ found: number }[]>(Prisma.sql`
        SELECT 1 AS found
        FROM inquire_x.knowledge_base_chunks c
        INNER JOIN inquire_x.knowledge_base_documents d
          ON d.id = c.document_id
         AND d.active_version_id = c.version_id
        WHERE d.status = 'PUBLISHED'
          AND d.audience::text = ANY(${audienceLiterals}::text[])
          AND c.audience::text = ANY(${audienceLiterals}::text[])
          AND c.language = ANY(${langList}::text[])
        LIMIT 1
      `);
      return rows.length > 0;
    } catch {
      return false;
    }
  }

  /**
   * Checks whether any attached private document chunks contain text in the opposite script
   * (Devanagari for 'hi', Latin letters for 'en') — scoped strictly to ownerUserId & documentIds.
   */
  async hasPrivateChunksInLanguage(
    ownerUserId: string,
    documentIds: string[],
    targetLanguage: 'en' | 'hi',
  ): Promise<boolean> {
    if (documentIds.length === 0) return false;
    const regex = targetLanguage === 'hi' ? '[\\u0900-\\u097F]{3,}' : '[A-Za-z]{4,}';
    try {
      const rows = await this.prisma.$queryRaw<{ found: number }[]>(Prisma.sql`
        SELECT 1 AS found
        FROM inquire_x.user_document_chunks c
        WHERE c.owner_user_id = ${ownerUserId}::uuid
          AND c.document_id = ANY(${documentIds}::uuid[])
          AND c.content ~ ${regex}
        LIMIT 1
      `);
      return rows.length > 0;
    } catch {
      return false;
    }
  }

  /**
   * Merges primary-language and cross-lingual mirror retrieval hits, deduplicating by chunkId
   * and preserving the strongest dense/keyword/RRF evidence across both languages.
   */
  mergeHybridResults(
    primary: HybridRetrievalResult,
    mirror: HybridRetrievalResult,
    topKOverride?: number,
  ): HybridRetrievalResult {
    const finalTopK = topKOverride ?? this.getConfig().finalTopK;
    const merged = new Map<string, HybridKbChunkHit>();

    const absorb = (hit: HybridKbChunkHit) => {
      const existing = merged.get(hit.chunkId);
      if (!existing) {
        merged.set(hit.chunkId, { ...hit, channels: [...hit.channels] });
        return;
      }
      const bestDense = Math.max(existing.denseScore ?? 0, hit.denseScore ?? 0);
      const bestKeyword = Math.max(existing.keywordScore ?? 0, hit.keywordScore ?? 0);
      const channels = Array.from(new Set([...existing.channels, ...hit.channels])) as (
        | 'dense'
        | 'keyword'
      )[];
      const combinedScore = Math.max(existing.finalScore, hit.finalScore) + 0.005;
      merged.set(hit.chunkId, {
        ...(hit.finalScore > existing.finalScore ? hit : existing),
        denseScore: bestDense > 0 ? bestDense : null,
        keywordScore: bestKeyword > 0 ? bestKeyword : null,
        rrfScore: Math.max(existing.rrfScore, hit.rrfScore),
        finalScore: combinedScore,
        channels,
      });
    };

    primary.hits.forEach(absorb);
    mirror.hits.forEach(absorb);

    const hits = Array.from(merged.values())
      .sort((a, b) => {
        if (Math.abs(b.finalScore - a.finalScore) > 1e-6) return b.finalScore - a.finalScore;
        return (b.denseScore ?? 0) - (a.denseScore ?? 0);
      })
      .slice(0, finalTopK);

    return {
      ...primary,
      hits,
      denseCount: Math.max(primary.denseCount, mirror.denseCount),
      keywordCount: primary.keywordCount + mirror.keywordCount,
      fusedCount: merged.size,
      rerankedCount: Math.max(primary.rerankedCount, mirror.rerankedCount),
      rerankerUsed: primary.rerankerUsed || mirror.rerankerUsed,
      embeddingLatencyMs: primary.embeddingLatencyMs + mirror.embeddingLatencyMs,
      retrievalLatencyMs: primary.retrievalLatencyMs + mirror.retrievalLatencyMs,
      rerankLatencyMs: primary.rerankLatencyMs + mirror.rerankLatencyMs,
      cacheHit: primary.cacheHit && mirror.cacheHit,
    };
  }

  private getConfig() {
    return {
      denseTopK: Math.max(5, Number(process.env.RAG_DENSE_TOP_K || 30)),
      keywordTopK: Math.max(5, Number(process.env.RAG_KEYWORD_TOP_K || 30)),
      rerankTopK: Math.max(5, Number(process.env.RAG_RERANK_TOP_K || 30)),
      finalTopK: Math.max(2, Number(process.env.RAG_FINAL_TOP_K || 6)),
      rrfK: Math.max(10, Number(process.env.RAG_RRF_K || 60)),
    };
  }

  /**
   * Production Hybrid Retrieval for Admin-Managed Published Knowledge Base:
   * Channel A: pgvector 1024-dim cosine distance (`OPERATOR(public.<=>)`)
   * Channel B: PostgreSQL Full-Text Search (`tsvector` + GIN + `ts_rank_cd`)
   * Channel C: Reciprocal Rank Fusion (`Σ 1 / (k + rank)`)
   * Channel D: BGE-Reranker-v2-M3 cross-encoder reranking (with transparent RRF fallback)
   *
   * Authorization (`status = 'PUBLISHED'`, `version_id = active_version_id`, `audience = ANY(...)`)
   * is enforced INSIDE EVERY SQL QUERY before any candidate leaves PostgreSQL.
   */
  async retrieveKnowledgeBase(params: {
    query: string;
    detectedLanguage: 'en' | 'hi' | 'mixed';
    allowedAudiences: KnowledgeBaseAudience[];
    actorRole: string;
    jurisdiction?: string;
    category?: string;
    topKOverride?: number;
    skipCache?: boolean;
  }): Promise<HybridRetrievalResult> {
    const queryId = `q_${crypto.randomUUID().slice(0, 12)}`;
    const cfg = this.getConfig();
    const finalTopK = params.topKOverride ?? cfg.finalTopK;
    const analyzed = analyzeLegalQuery(params.query, params.detectedLanguage);
    const modelCfg = this.bgeClient.getConfiguredModel();

    // Fast count & active-version fingerprint for cache scoping (ensures cache invalidates immediately on publish/disable/replace)
    const publishedMeta = await this.prisma.knowledgeBaseDocument.findMany({
      where: {
        status: 'PUBLISHED',
        audience: { in: params.allowedAudiences },
        activeVersionId: { not: null },
      },
      select: { id: true, activeVersionId: true, updatedAt: true },
      orderBy: { id: 'asc' },
    });

    if (publishedMeta.length === 0) {
      return {
        queryId,
        analyzed,
        hits: [],
        totalPublishedDocs: 0,
        denseCount: 0,
        keywordCount: 0,
        fusedCount: 0,
        rerankedCount: 0,
        rerankerUsed: false,
        embeddingModel: modelCfg.model,
        embeddingLatencyMs: 0,
        retrievalLatencyMs: 0,
        rerankLatencyMs: 0,
        cacheHit: false,
      };
    }

    const versionFingerprint = crypto
      .createHash('sha256')
      .update(
        publishedMeta
          .map((d) => `${d.id}:${d.activeVersionId}:${d.updatedAt.getTime()}`)
          .join('|'),
      )
      .digest('hex')
      .slice(0, 16);

    const cacheKey = crypto
      .createHash('sha256')
      .update(
        JSON.stringify({
          q: analyzed.normalizedQuery.toLowerCase(),
          aud: [...params.allowedAudiences].sort(),
          jur: params.jurisdiction || '',
          cat: params.category || '',
          model: modelCfg.model,
          fp: versionFingerprint,
          k: finalTopK,
        }),
      )
      .digest('hex');

    if (!params.skipCache) {
      const cached = this.publicQueryCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        return { ...cached.result, queryId, cacheHit: true };
      }
    }

    const tRetrievalStart = Date.now();
    const audienceLiterals = params.allowedAudiences.map((a) => String(a));

    // Channel A: Dense Semantic Search via BGE-M3 + pgvector
    let denseRows: RawKbRow[] = [];
    let denseChannelRan = false;
    const denseScoreByChunkId = new Map<string, number>();
    let embeddingLatencyMs = 0;
    let activeEmbeddingModel = modelCfg.model;

    try {
      const embedRes = await this.bgeClient.embedTexts([analyzed.originalQuery], 'query');
      embeddingLatencyMs = embedRes.latencyMs;
      activeEmbeddingModel = embedRes.model;

      if (embedRes.vectors.length === 1) {
        denseChannelRan = true;
        const vecLiteral = this.bgeClient.toPgVectorLiteral(embedRes.vectors[0]);
        denseRows = await this.prisma.$queryRaw<RawKbRow[]>(Prisma.sql`
          SELECT
            c.id AS chunk_id,
            d.id AS document_id,
            c.version_id,
            c.version_number,
            d.title,
            d.category,
            d.audience,
            d.jurisdiction,
            d.authority_type,
            d.source_authority,
            d.source_url,
            d.effective_date,
            d.is_superseded,
            c.page_start,
            c.page_end,
            c.chapter,
            c.section,
            c.subsection,
            c.clause,
            c.section_heading,
            c.chunk_index,
            c.content,
            c.embedding_model,
            (1.0 - (c.embedding_1024 OPERATOR(public.<=>) ${vecLiteral}::public.vector))::float8 AS score
          FROM inquire_x.knowledge_base_chunks c
          INNER JOIN inquire_x.knowledge_base_documents d
            ON d.id = c.document_id
           AND d.active_version_id = c.version_id
          WHERE d.status = 'PUBLISHED'
            AND d.audience::text = ANY(${audienceLiterals}::text[])
            AND c.audience::text = ANY(${audienceLiterals}::text[])
            AND c.embedding_1024 IS NOT NULL
            AND c.embedding_model = ${activeEmbeddingModel}
            ${params.category ? Prisma.sql`AND d.category = ${params.category}` : Prisma.empty}
            ${params.jurisdiction ? Prisma.sql`AND LOWER(d.jurisdiction) = LOWER(${params.jurisdiction})` : Prisma.empty}
          ORDER BY c.embedding_1024 OPERATOR(public.<=>) ${vecLiteral}::public.vector ASC
          LIMIT ${cfg.denseTopK}
        `);
        for (const r of denseRows) {
          denseScoreByChunkId.set(r.chunk_id, Number(r.score));
        }
      }
    } catch (err) {
      this.logger.warn(
        `Dense pgvector channel unavailable (${err instanceof Error ? err.message : String(err)}); continuing with PostgreSQL FTS keyword channel.`,
      );
    }

    // Channel B: Keyword Full-Text Search (tsvector + GIN + ts_rank_cd + exact statutory match)
    let keywordRows: RawKbRow[] = [];
    const safeTsQuery = buildSafeTsQueryString(analyzed);
    if (safeTsQuery) {
      try {
        const exactSection = analyzed.sectionRefs[0] || '';
        const titleHint =
          analyzed.actRefs[0] ||
          analyzed.ftsKeywords.find((k) => k.length >= 4 && !/^\d+$/.test(k)) ||
          '';
        keywordRows = await this.prisma.$queryRaw<RawKbRow[]>(Prisma.sql`
          SELECT
            c.id AS chunk_id,
            d.id AS document_id,
            c.version_id,
            c.version_number,
            d.title,
            d.category,
            d.audience,
            d.jurisdiction,
            d.authority_type,
            d.source_authority,
            d.source_url,
            d.effective_date,
            d.is_superseded,
            c.page_start,
            c.page_end,
            c.chapter,
            c.section,
            c.subsection,
            c.clause,
            c.section_heading,
            c.chunk_index,
            c.content,
            c.embedding_model,
            (
              ts_rank_cd(
                COALESCE(c.search_tsv, to_tsvector('simple', c.content)),
                to_tsquery('simple', ${safeTsQuery})
              )
              + CASE
                  WHEN ${exactSection} <> '' AND (
                    c.content ILIKE ('%' || ${exactSection} || '%')
                    OR COALESCE(c.section_heading, '') ILIKE ('%' || ${exactSection} || '%')
                  ) THEN 0.75
                  ELSE 0.0
                END
              + CASE
                  WHEN ${titleHint} <> '' AND d.title ILIKE ('%' || ${titleHint} || '%') THEN 0.15
                  ELSE 0.0
                END
            )::float8 AS score
          FROM inquire_x.knowledge_base_chunks c
          INNER JOIN inquire_x.knowledge_base_documents d
            ON d.id = c.document_id
           AND d.active_version_id = c.version_id
          WHERE d.status = 'PUBLISHED'
            AND d.audience::text = ANY(${audienceLiterals}::text[])
            AND c.audience::text = ANY(${audienceLiterals}::text[])
            AND (
              COALESCE(c.search_tsv, to_tsvector('simple', c.content)) @@ to_tsquery('simple', ${safeTsQuery})
              OR (${exactSection} <> '' AND c.content ILIKE ('%' || ${exactSection} || '%'))
            )
            ${params.category ? Prisma.sql`AND d.category = ${params.category}` : Prisma.empty}
            ${params.jurisdiction ? Prisma.sql`AND LOWER(d.jurisdiction) = LOWER(${params.jurisdiction})` : Prisma.empty}
          ORDER BY score DESC
          LIMIT ${cfg.keywordTopK}
        `);
      } catch (err) {
        this.logger.warn(
          `Keyword FTS query warning: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    const retrievalLatencyMs = Date.now() - tRetrievalStart;

    // Channel C: Reciprocal Rank Fusion (RRF: Σ 1 / (k + rank)) + Deduplication by chunkId
    const fusedMap = new Map<string, HybridKbChunkHit>();

    const upsertRow = (
      row: RawKbRow,
      channel: 'dense' | 'keyword',
      rank1Based: number,
    ) => {
      const minDenseFloor = Number(process.env.RAG_MIN_DENSE_SCORE || 0.48);
      const minKeywordFloor = Number(process.env.RAG_MIN_KEYWORD_SCORE || 0.05);
      if (channel === 'dense' && row.score < minDenseFloor) return;
      if (channel === 'keyword' && row.score < minKeywordFloor) return;

      const rrfDelta = 1.0 / (cfg.rrfK + rank1Based);
      const existing = fusedMap.get(row.chunk_id);
      if (existing) {
        if (channel === 'dense') {
          existing.denseRank = rank1Based;
          existing.denseScore = Number(row.score);
        } else {
          existing.keywordRank = rank1Based;
          existing.keywordScore = Number(row.score);
        }
        if (!existing.channels.includes(channel)) existing.channels.push(channel);
        existing.rrfScore += rrfDelta;
        return;
      }

      const authBonus = row.is_superseded
        ? -0.001
        : AUTHORITY_TIE_BONUS[row.authority_type] ?? 0;

      fusedMap.set(row.chunk_id, {
        chunkId: row.chunk_id,
        documentId: row.document_id,
        versionId: row.version_id,
        versionNumber: row.version_number,
        title: row.title,
        category: row.category,
        audience: row.audience,
        jurisdiction: row.jurisdiction,
        authorityType: row.authority_type,
        sourceAuthority: row.source_authority,
        sourceUrl: row.source_url,
        effectiveDate: row.effective_date ? new Date(row.effective_date).toISOString() : null,
        pageStart: row.page_start,
        pageEnd: row.page_end,
        chapter: row.chapter,
        section: row.section,
        subsection: row.subsection,
        clause: row.clause,
        sectionHeading: row.section_heading,
        chunkIndex: row.chunk_index,
        content: row.content,
        embeddingModel: row.embedding_model,
        denseRank: channel === 'dense' ? rank1Based : null,
        denseScore: channel === 'dense' ? Number(row.score) : null,
        keywordRank: channel === 'keyword' ? rank1Based : null,
        keywordScore: channel === 'keyword' ? Number(row.score) : null,
        rrfScore: rrfDelta + authBonus,
        rerankScore: null,
        finalScore: rrfDelta + authBonus,
        channels: [channel],
      });
    };

    denseRows.forEach((row, i) => upsertRow(row, 'dense', i + 1));
    keywordRows.forEach((row, i) => upsertRow(row, 'keyword', i + 1));

    const minDenseWithKw = Number(process.env.RAG_MIN_DENSE_WITH_KEYWORD || 0.44);
    const minDenseExactSection = Number(process.env.RAG_MIN_DENSE_EXACT_SECTION || 0.36);
    const minDenseSolo = Number(process.env.RAG_MIN_DENSE_SOLO || 0.50);
    const fusedList = Array.from(fusedMap.values())
      .filter((hit) => {
        // When BGE-M3 dense channel ran, ALWAYS require calibrated semantic relevance so generic
        // keyword hits (or unrelated Acts like Income Tax Act against a Tenancy Act KB) cannot bypass
        // the dense similarity floor and produce false citations.
        if (denseChannelRan && denseRows.length > 0) {
          const dense = hit.denseScore ?? denseScoreByChunkId.get(hit.chunkId) ?? 0;
          if (hit.denseScore === null && dense > 0) {
            hit.denseScore = dense;
          }
          if (hit.keywordRank !== null) {
            const hay = `${hit.sectionHeading ?? ''} ${hit.content}`.toLowerCase();
            const hasExactSectionMatch =
              analyzed.sectionRefs.length > 0 &&
              analyzed.sectionRefs.some((ref) => hay.includes(ref.toLowerCase()));
            return (
              dense >= minDenseWithKw ||
              (hasExactSectionMatch && dense >= minDenseExactSection)
            );
          }
          return dense >= minDenseSolo;
        }
        return (hit.keywordScore ?? 0) >= 0.12;
      })
      .sort((a, b) => b.rrfScore - a.rrfScore);

    // Channel D: Optional BGE-Reranker-v2-M3 Cross-Encoder Reranking (with transparent fallback)
    const rerankPool = fusedList.slice(0, cfg.rerankTopK);
    let finalHits = fusedList.slice(0, finalTopK);
    let rerankerUsed = false;
    let rerankLatencyMs = 0;

    if (rerankPool.length > 1 && this.bgeClient.isRerankerEnabled()) {
      const rr = await this.bgeClient.rerankCandidates(
        analyzed.originalQuery,
        rerankPool.map((h) => ({
          id: h.chunkId,
          text: h.sectionHeading ? `${h.title} — ${h.sectionHeading}\n${h.content}` : `${h.title}\n${h.content}`,
        })),
        finalTopK,
      );
      rerankLatencyMs = rr.latencyMs;
      if (rr.reranked && rr.results.length > 0) {
        rerankerUsed = true;
        const hitById = new Map(rerankPool.map((h) => [h.chunkId, h]));
        const reordered: HybridKbChunkHit[] = [];
        for (const item of rr.results) {
          const hit = hitById.get(item.id);
          if (!hit) continue;
          // Exclude clearly irrelevant passages if reranker assigns very strong negative logit and no keyword match
          if (item.score < -6.0 && hit.keywordRank === null && (hit.denseScore ?? 0) < 0.48) {
            continue;
          }
          hit.rerankScore = item.score;
          hit.finalScore = item.score;
          reordered.push(hit);
        }
        if (reordered.length > 0) {
          finalHits = reordered;
        }
      }
    }

    const result: HybridRetrievalResult = {
      queryId,
      analyzed,
      hits: finalHits,
      totalPublishedDocs: publishedMeta.length,
      denseCount: denseRows.length,
      keywordCount: keywordRows.length,
      fusedCount: fusedList.length,
      rerankedCount: rerankerUsed ? finalHits.length : 0,
      rerankerUsed,
      embeddingModel: activeEmbeddingModel,
      embeddingLatencyMs,
      retrievalLatencyMs,
      rerankLatencyMs,
      cacheHit: false,
    };

    if (!params.skipCache) {
      if (this.publicQueryCache.size >= KB_CACHE_MAX) {
        const oldest = this.publicQueryCache.keys().next().value;
        if (oldest) this.publicQueryCache.delete(oldest);
      }
      this.publicQueryCache.set(cacheKey, {
        expiresAt: Date.now() + KB_CACHE_TTL_MS,
        result,
      });
    }

    return result;
  }

  /**
   * Private Per-Chat Hybrid Retrieval (strictly isolated by `owner_user_id` AND `document_id` inside SQL).
   * NEVER touches `knowledge_base_chunks` and NEVER caches across users.
   */
  async retrievePrivateDocuments(params: {
    ownerUserId: string;
    documentIds: string[];
    query: string;
    detectedLanguage: 'en' | 'hi' | 'mixed';
    topK?: number;
  }): Promise<PrivateChunkHit[]> {
    if (params.documentIds.length === 0) return [];
    const topK = params.topK ?? 5;
    const cfg = this.getConfig();
    const analyzed = analyzeLegalQuery(params.query, params.detectedLanguage);

    interface RawPrivRow {
      chunk_id: string;
      document_id: string;
      file_name: string;
      extraction_method: string;
      chunk_index: number;
      page_number: number;
      section_heading: string | null;
      content: string;
      score: number;
    }

    let denseRows: RawPrivRow[] = [];
    let denseChannelRan = false;
    const denseScoreByChunkId = new Map<string, number>();
    try {
      const embedRes = await this.bgeClient.embedTexts([analyzed.originalQuery], 'query');
      if (embedRes.vectors.length === 1) {
        denseChannelRan = true;
        const activeEmbeddingModel = embedRes.model;
        const vecLit = this.bgeClient.toPgVectorLiteral(embedRes.vectors[0]);
        denseRows = await this.prisma.$queryRaw<RawPrivRow[]>(Prisma.sql`
          SELECT
            c.id AS chunk_id,
            c.document_id,
            d.file_name,
            d.extraction_method,
            c.chunk_index,
            c.page_number,
            c.section_heading,
            c.content,
            (1.0 - (c.embedding_1024 OPERATOR(public.<=>) ${vecLit}::public.vector))::float8 AS score
          FROM inquire_x.user_document_chunks c
          INNER JOIN inquire_x.user_documents d
            ON d.id = c.document_id
           AND d.owner_user_id = c.owner_user_id
          WHERE c.owner_user_id = ${params.ownerUserId}::uuid
            AND d.owner_user_id = ${params.ownerUserId}::uuid
            AND c.document_id = ANY(${params.documentIds}::uuid[])
            AND c.embedding_1024 IS NOT NULL
            AND c.embedding_model = ${activeEmbeddingModel}
          ORDER BY c.embedding_1024 OPERATOR(public.<=>) ${vecLit}::public.vector ASC
          LIMIT 20
        `);
        for (const r of denseRows) {
          denseScoreByChunkId.set(r.chunk_id, Number(r.score));
        }
      }
    } catch {
      // Fall back cleanly to FTS/lexical when embedding service unavailable or model vectors not yet populated
    }

    let kwRows: RawPrivRow[] = [];
    const tsq = buildSafeTsQueryString(analyzed);
    if (tsq) {
      try {
        kwRows = await this.prisma.$queryRaw<RawPrivRow[]>(Prisma.sql`
          SELECT
            c.id AS chunk_id,
            c.document_id,
            d.file_name,
            d.extraction_method,
            c.chunk_index,
            c.page_number,
            c.section_heading,
            c.content,
            ts_rank_cd(
              COALESCE(c.search_tsv, to_tsvector('simple', c.content)),
              to_tsquery('simple', ${tsq})
            )::float8 AS score
          FROM inquire_x.user_document_chunks c
          INNER JOIN inquire_x.user_documents d
            ON d.id = c.document_id
           AND d.owner_user_id = c.owner_user_id
          WHERE c.owner_user_id = ${params.ownerUserId}::uuid
            AND d.owner_user_id = ${params.ownerUserId}::uuid
            AND c.document_id = ANY(${params.documentIds}::uuid[])
            AND COALESCE(c.search_tsv, to_tsvector('simple', c.content)) @@ to_tsquery('simple', ${tsq})
          ORDER BY score DESC
          LIMIT 20
        `);
      } catch {
        // ignore FTS syntax edge cases
      }
    }

    const map = new Map<string, PrivateChunkHit>();
    const addRow = (r: RawPrivRow, channel: 'dense' | 'keyword', rank1: number) => {
      if (channel === 'dense' && r.score < 0.42) return;
      if (channel === 'keyword' && r.score < 0.04) return;
      const rrf = 1.0 / (cfg.rrfK + rank1);
      const ex = map.get(r.chunk_id);
      if (ex) {
        ex.score += rrf;
        if (channel === 'dense') {
          ex.denseScore = Math.max(ex.denseScore ?? 0, Number(r.score));
        }
        if (!ex.channels.includes(channel)) ex.channels.push(channel);
      } else {
        map.set(r.chunk_id, {
          chunkId: r.chunk_id,
          documentId: r.document_id,
          fileName: r.file_name,
          extractionMethod: r.extraction_method,
          chunkIndex: r.chunk_index,
          pageNumber: r.page_number,
          sectionHeading: r.section_heading,
          content: r.content,
          score: rrf,
          denseScore: channel === 'dense' ? Number(r.score) : denseScoreByChunkId.get(r.chunk_id),
          channels: [channel],
        });
      }
    };

    denseRows.forEach((r, i) => addRow(r, 'dense', i + 1));
    kwRows.forEach((r, i) => addRow(r, 'keyword', i + 1));

    return Array.from(map.values())
      .filter((hit) => {
        if (denseChannelRan && denseRows.length > 0) {
          const dense = denseScoreByChunkId.get(hit.chunkId) ?? 0;
          return hit.channels.includes('keyword') ? dense >= 0.36 : dense >= 0.44;
        }
        return true;
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, topK);
  }

  async recordRetrievalTelemetry(input: {
    queryId: string;
    actorRole: string;
    allowedAudiences: string[];
    detectedLanguage: string;
    denseCount: number;
    keywordCount: number;
    fusedCount: number;
    rerankedCount: number;
    rerankerUsed: boolean;
    selectedChunkIds: string[];
    embeddingModel: string;
    llmProvider: string | null;
    embeddingLatencyMs: number;
    retrievalLatencyMs: number;
    rerankLatencyMs: number;
    llmLatencyMs: number;
    totalLatencyMs: number;
    errorCategory?: string | null;
  }): Promise<void> {
    await this.prisma.ragRetrievalLog
      .create({
        data: {
          queryId: input.queryId,
          actorRole: input.actorRole,
          allowedAudiences: input.allowedAudiences,
          detectedLanguage: input.detectedLanguage,
          denseCount: input.denseCount,
          keywordCount: input.keywordCount,
          fusedCount: input.fusedCount,
          rerankedCount: input.rerankedCount,
          rerankerUsed: input.rerankerUsed,
          selectedChunkIds: input.selectedChunkIds.slice(0, 20),
          embeddingModel: input.embeddingModel,
          llmProvider: input.llmProvider,
          embeddingLatencyMs: input.embeddingLatencyMs,
          retrievalLatencyMs: input.retrievalLatencyMs,
          rerankLatencyMs: input.rerankLatencyMs,
          llmLatencyMs: input.llmLatencyMs,
          totalLatencyMs: input.totalLatencyMs,
          errorCategory: input.errorCategory ?? null,
        },
      })
      .catch(() => {});
  }
}
