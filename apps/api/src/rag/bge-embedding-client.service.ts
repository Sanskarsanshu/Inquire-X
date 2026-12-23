import crypto from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';

export interface BgeEmbedBatchResult {
  vectors: number[][];
  model: string;
  revision: string;
  dimension: number;
  latencyMs: number;
  provider: 'bge-m3';
}

export interface BgeRerankItem {
  id: string;
  score: number;
  rank: number;
}

export interface BgeRerankResult {
  model: string;
  reranked: boolean;
  latencyMs: number;
  results: BgeRerankItem[];
}

export interface PythonExtractionPage {
  page_number: number;
  text: string;
  headings: string[];
  tables: {
    page_number: number;
    headers: string[];
    rows: string[][];
    markdown: string;
  }[];
  used_ocr: boolean;
  ocr_confidence: number | null;
  low_quality_warning: string | null;
}

export interface PythonExtractionResponse {
  file_name: string;
  detected_kind: 'PDF' | 'DOCX' | 'TXT';
  extraction_method: string;
  page_count: number;
  extracted_char_count: number;
  used_ocr: boolean;
  ocr_pages: number[];
  low_quality_pages: number[];
  latency_ms: number;
  pages: PythonExtractionPage[];
}

export interface EmbeddingServiceModelInfo {
  available: boolean;
  ready: boolean;
  serviceUrlConfigured: boolean;
  embeddingModel: string;
  embeddingRevision: string;
  embeddingDimension: number;
  device: string;
  rerankerEnabled: boolean;
  rerankerModel: string;
  rerankerLoaded: boolean;
  doclingAvailable: boolean;
  pymupdfAvailable: boolean;
  pythonDocxAvailable: boolean;
  tesseractAvailable: boolean;
  embeddingLoadTimeSeconds: number | null;
}

const EXPECTED_BGE_DIMENSION = 1024;
const EMBED_CACHE_MAX = 2000;

@Injectable()
export class BgeEmbeddingClientService {
  private readonly logger = new Logger(BgeEmbeddingClientService.name);
  private readonly embedCache = new Map<string, number[]>();
  private cachedInfo: { fetchedAt: number; data: EmbeddingServiceModelInfo } | null = null;

  private getBaseUrl(): string {
    const raw = (process.env.EMBEDDING_SERVICE_URL || 'http://127.0.0.1:8001')
      .trim()
      .replace(/\/+$/, '');
    if (!raw) return 'http://127.0.0.1:8001';
    // Render private services (`property: hostport`) inject "host:port" without a URL scheme.
    return /^https?:\/\//i.test(raw) ? raw : `http://${raw}`;
  }

  private getApiKey(): string {
    return (process.env.EMBEDDING_SERVICE_API_KEY || '').trim();
  }

  private getTimeoutMs(): number {
    return Math.max(5000, Number(process.env.EMBEDDING_TIMEOUT_MS || 45_000));
  }

  private authHeaders(): Record<string, string> {
    const key = this.getApiKey();
    return key ? { Authorization: `Bearer ${key}` } : {};
  }

  getConfiguredModel(): {
    provider: 'bge-m3';
    model: string;
    revision: string;
    dimension: number;
  } {
    return {
      provider: 'bge-m3',
      model: (process.env.EMBEDDING_MODEL || 'BAAI/bge-m3').trim(),
      revision: (process.env.EMBEDDING_MODEL_REVISION || 'main').trim(),
      dimension: Number(process.env.EMBEDDING_DIMENSION || EXPECTED_BGE_DIMENSION),
    };
  }

  isRerankerEnabled(): boolean {
    return (process.env.RERANKER_ENABLED ?? 'true').trim().toLowerCase() !== 'false';
  }

  private validateVector1024(vec: unknown, index: number): number[] {
    if (!Array.isArray(vec) || vec.length !== EXPECTED_BGE_DIMENSION) {
      throw new Error(
        `Embedding vector #${index} has invalid dimension (${Array.isArray(vec) ? vec.length : 'non-array'} != ${EXPECTED_BGE_DIMENSION}).`,
      );
    }
    for (let i = 0; i < vec.length; i++) {
      if (typeof vec[i] !== 'number' || !Number.isFinite(vec[i])) {
        throw new Error(`Embedding vector #${index} contains non-finite value at index ${i}.`);
      }
    }
    return vec as number[];
  }

  async getServiceInfo(forceRefresh = false): Promise<EmbeddingServiceModelInfo> {
    if (
      !forceRefresh &&
      this.cachedInfo &&
      Date.now() - this.cachedInfo.fetchedAt < 15_000
    ) {
      return this.cachedInfo.data;
    }

    const base = this.getBaseUrl();
    const cfg = this.getConfiguredModel();
    const fallback: EmbeddingServiceModelInfo = {
      available: false,
      ready: false,
      serviceUrlConfigured: Boolean(process.env.EMBEDDING_SERVICE_URL),
      embeddingModel: cfg.model,
      embeddingRevision: cfg.revision,
      embeddingDimension: cfg.dimension,
      device: 'cpu',
      rerankerEnabled: this.isRerankerEnabled(),
      rerankerModel: (process.env.RERANKER_MODEL || 'BAAI/bge-reranker-v2-m3').trim(),
      rerankerLoaded: false,
      doclingAvailable: false,
      pymupdfAvailable: false,
      pythonDocxAvailable: false,
      tesseractAvailable: false,
      embeddingLoadTimeSeconds: null,
    };

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3000);
      try {
        const res = await fetch(`${base}/v1/model-info`, { signal: controller.signal });
        if (!res.ok) return fallback;
        const j = (await res.json()) as Record<string, unknown>;
        const data: EmbeddingServiceModelInfo = {
          available: true,
          ready: Boolean(j.embedding_loaded),
          serviceUrlConfigured: true,
          embeddingModel: String(j.embedding_model || cfg.model),
          embeddingRevision: String(j.embedding_revision || cfg.revision),
          embeddingDimension: Number(j.embedding_dimension || EXPECTED_BGE_DIMENSION),
          device: String(j.device || 'cpu'),
          rerankerEnabled: Boolean(j.reranker_enabled) && this.isRerankerEnabled(),
          rerankerModel: String(j.reranker_model || fallback.rerankerModel),
          rerankerLoaded: Boolean(j.reranker_loaded),
          doclingAvailable: Boolean(j.docling_available),
          pymupdfAvailable: Boolean(j.pymupdf_available),
          pythonDocxAvailable: Boolean(j.python_docx_available),
          tesseractAvailable: Boolean(j.tesseract_available),
          embeddingLoadTimeSeconds:
            typeof j.embedding_load_time_seconds === 'number'
              ? j.embedding_load_time_seconds
              : null,
        };
        this.cachedInfo = { fetchedAt: Date.now(), data };
        return data;
      } finally {
        clearTimeout(timer);
      }
    } catch {
      return fallback;
    }
  }

  /**
   * Calls private Python FastAPI BGE-M3 service to compute 1024-dim dense embeddings.
   * Uses safe content-hash caching keyed by model + revision + sha256(text).
   */
  async embedTexts(
    texts: string[],
    task: 'document' | 'query',
  ): Promise<BgeEmbedBatchResult> {
    if (texts.length === 0) {
      const cfg = this.getConfiguredModel();
      return {
        vectors: [],
        model: cfg.model,
        revision: cfg.revision,
        dimension: cfg.dimension,
        latencyMs: 0,
        provider: 'bge-m3',
      };
    }

    const cfg = this.getConfiguredModel();
    const cleaned = texts.map((t) => t.trim().slice(0, 15_000));
    const cacheKeys = cleaned.map(
      (t) =>
        `${cfg.model}:${cfg.revision}:${crypto.createHash('sha256').update(t).digest('hex')}`,
    );

    const vectors: (number[] | null)[] = cacheKeys.map(
      (k) => this.embedCache.get(k) ?? null,
    );
    const missingIndices: number[] = [];
    for (let i = 0; i < vectors.length; i++) {
      if (!vectors[i]) missingIndices.push(i);
    }

    if (missingIndices.length === 0) {
      return {
        vectors: vectors as number[][],
        model: cfg.model,
        revision: cfg.revision,
        dimension: EXPECTED_BGE_DIMENSION,
        latencyMs: 0,
        provider: 'bge-m3',
      };
    }

    const batchSize = Math.max(1, Math.min(32, Number(process.env.EMBEDDING_BATCH_SIZE || 16)));
    let totalLatency = 0;
    let resolvedModel = cfg.model;
    let resolvedRevision = cfg.revision;
    const base = this.getBaseUrl();

    for (let start = 0; start < missingIndices.length; start += batchSize) {
      const idxSlice = missingIndices.slice(start, start + batchSize);
      const batchTexts = idxSlice.map((idx) => cleaned[idx]);

      const t0 = Date.now();
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.getTimeoutMs());
      try {
        const res = await fetch(`${base}/v1/embeddings`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...this.authHeaders(),
          },
          body: JSON.stringify({ texts: batchTexts, task }),
          signal: controller.signal,
        });

        if (!res.ok) {
          const errText = await res.text().catch(() => '');
          throw new Error(
            `BGE-M3 embedding service returned HTTP ${res.status}${errText ? `: ${errText.slice(0, 180)}` : ''}`,
          );
        }

        const json = (await res.json()) as {
          model?: string;
          model_revision?: string;
          dimension?: number;
          embeddings?: unknown[];
          latency_ms?: number;
        };

        if (json.dimension !== EXPECTED_BGE_DIMENSION) {
          throw new Error(
            `BGE-M3 service dimension mismatch: got ${json.dimension}, expected ${EXPECTED_BGE_DIMENSION}.`,
          );
        }
        if (!Array.isArray(json.embeddings) || json.embeddings.length !== batchTexts.length) {
          throw new Error('BGE-M3 service returned mismatched embedding batch count.');
        }

        resolvedModel = json.model || resolvedModel;
        resolvedRevision = json.model_revision || resolvedRevision;
        totalLatency += typeof json.latency_ms === 'number' ? json.latency_ms : Date.now() - t0;

        for (let j = 0; j < idxSlice.length; j++) {
          const validVec = this.validateVector1024(json.embeddings[j], idxSlice[j]);
          vectors[idxSlice[j]] = validVec;

          if (this.embedCache.size >= EMBED_CACHE_MAX) {
            const oldestKey = this.embedCache.keys().next().value;
            if (oldestKey) this.embedCache.delete(oldestKey);
          }
          this.embedCache.set(cacheKeys[idxSlice[j]], validVec);
        }
      } finally {
        clearTimeout(timer);
      }
    }

    return {
      vectors: vectors as number[][],
      model: resolvedModel,
      revision: resolvedRevision,
      dimension: EXPECTED_BGE_DIMENSION,
      latencyMs: Math.round(totalLatency),
      provider: 'bge-m3',
    };
  }

  /**
   * Calls BGE-Reranker-v2-M3 on the private Python service.
   * Honestly returns `reranked: false` on timeout/unavailability so callers log fallback transparently.
   */
  async rerankCandidates(
    query: string,
    candidates: { id: string; text: string }[],
    topK: number,
  ): Promise<BgeRerankResult> {
    const model = (process.env.RERANKER_MODEL || 'BAAI/bge-reranker-v2-m3').trim();
    if (!this.isRerankerEnabled() || candidates.length === 0) {
      return { model, reranked: false, latencyMs: 0, results: [] };
    }

    const base = this.getBaseUrl();
    const timeoutMs = Math.max(4000, Number(process.env.RERANKER_TIMEOUT_MS || 20_000));
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const t0 = Date.now();
    try {
      const res = await fetch(`${base}/v1/rerank`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...this.authHeaders(),
        },
        body: JSON.stringify({
          query: query.slice(0, 3800),
          candidates: candidates.slice(0, 30).map((c) => ({
            id: c.id,
            text: c.text.slice(0, 4000),
          })),
          top_k: topK,
        }),
        signal: controller.signal,
      });
      if (!res.ok) {
        this.logger.warn(`BGE reranker returned HTTP ${res.status}; falling back to RRF ranking.`);
        return { model, reranked: false, latencyMs: Date.now() - t0, results: [] };
      }
      const json = (await res.json()) as {
        model?: string;
        reranked?: boolean;
        latency_ms?: number;
        results?: BgeRerankItem[];
      };
      return {
        model: json.model || model,
        reranked: Boolean(json.reranked) && Array.isArray(json.results) && json.results.length > 0,
        latencyMs: Math.round(json.latency_ms ?? Date.now() - t0),
        results: Array.isArray(json.results) ? json.results : [],
      };
    } catch (err) {
      this.logger.warn(
        `BGE reranker unavailable (${err instanceof Error ? err.message : String(err)}); falling back to RRF ranking.`,
      );
      return { model, reranked: false, latencyMs: Date.now() - t0, results: [] };
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Calls the Python extraction endpoint (Docling / PyMuPDF / python-docx / Tesseract OCR).
   * Returns null if Python service is temporarily unavailable so caller can cleanly fall back.
   */
  async tryStructuredExtract(
    buffer: Buffer,
    fileName: string,
    mimeType: string,
    ocrEnabled = true,
  ): Promise<PythonExtractionResponse | null> {
    const base = this.getBaseUrl();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 60_000);
    try {
      const form = new FormData();
      form.append(
        'file',
        new Blob([new Uint8Array(buffer)], { type: mimeType || 'application/octet-stream' }),
        fileName,
      );
      form.append('ocr_enabled', ocrEnabled ? 'true' : 'false');

      const res = await fetch(`${base}/v1/extract`, {
        method: 'POST',
        headers: this.authHeaders(),
        body: form,
        signal: controller.signal,
      });
      if (!res.ok) return null;
      return (await res.json()) as PythonExtractionResponse;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  /** Formats a validated 1024-dim float vector into PostgreSQL pgvector literal `[v1,v2,...]` */
  toPgVectorLiteral(vec: number[]): string {
    return `[${vec.map((n) => (Number.isFinite(n) ? Number(n.toFixed(6)) : 0)).join(',')}]`;
  }
}
