import crypto from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';

export type EmbeddingProviderKind = 'bge-m3' | 'cloudflare-workers-ai';

export interface BgeEmbedBatchResult {
  vectors: number[][];
  model: string;
  revision: string;
  dimension: number;
  latencyMs: number;
  provider: EmbeddingProviderKind;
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
  provider: EmbeddingProviderKind;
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
const CLOUDFLARE_AI_API_BASE = 'https://api.cloudflare.com/client/v4/accounts';

@Injectable()
export class BgeEmbeddingClientService {
  private readonly logger = new Logger(BgeEmbeddingClientService.name);
  private readonly embedCache = new Map<string, number[]>();
  private cachedInfo: { fetchedAt: number; data: EmbeddingServiceModelInfo } | null = null;

  getProvider(): EmbeddingProviderKind {
    const raw = (process.env.EMBEDDING_PROVIDER || 'bge-m3').trim().toLowerCase();
    if (raw === 'cloudflare-workers-ai' || raw === 'cloudflare' || raw === 'workers-ai') {
      return 'cloudflare-workers-ai';
    }
    return 'bge-m3';
  }

  private getCloudflareConfig(): {
    accountId: string;
    apiToken: string;
    model: string;
    configured: boolean;
  } {
    const accountId = (process.env.CLOUDFLARE_ACCOUNT_ID || '').trim();
    const apiToken = (process.env.CLOUDFLARE_API_TOKEN || '').trim();
    const rawModel = (process.env.EMBEDDING_MODEL || '@cf/baai/bge-m3').trim();
    const model = rawModel.startsWith('@cf/') ? rawModel : '@cf/baai/bge-m3';
    return {
      accountId,
      apiToken,
      model,
      configured: Boolean(accountId && apiToken),
    };
  }

  private hasExplicitPythonServiceUrl(): boolean {
    return Boolean((process.env.EMBEDDING_SERVICE_URL || '').trim());
  }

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
    const defaultMs = this.getProvider() === 'cloudflare-workers-ai' ? 25_000 : 45_000;
    return Math.max(5000, Number(process.env.EMBEDDING_TIMEOUT_MS || defaultMs));
  }

  private authHeaders(): Record<string, string> {
    const key = this.getApiKey();
    return key ? { Authorization: `Bearer ${key}` } : {};
  }

  getConfiguredModel(): {
    provider: EmbeddingProviderKind;
    model: string;
    revision: string;
    dimension: number;
  } {
    const provider = this.getProvider();
    if (provider === 'cloudflare-workers-ai') {
      const cf = this.getCloudflareConfig();
      return {
        provider: 'cloudflare-workers-ai',
        model: cf.model,
        revision: (process.env.EMBEDDING_MODEL_REVISION || 'cf-workers-ai').trim(),
        dimension: Number(process.env.EMBEDDING_DIMENSION || EXPECTED_BGE_DIMENSION),
      };
    }
    return {
      provider: 'bge-m3',
      model: (process.env.EMBEDDING_MODEL || 'BAAI/bge-m3').trim(),
      revision: (process.env.EMBEDDING_MODEL_REVISION || 'main').trim(),
      dimension: Number(process.env.EMBEDDING_DIMENSION || EXPECTED_BGE_DIMENSION),
    };
  }

  isRerankerEnabled(): boolean {
    if (this.getProvider() === 'cloudflare-workers-ai' && !this.hasExplicitPythonServiceUrl()) {
      return false;
    }
    return (process.env.RERANKER_ENABLED ?? 'false').trim().toLowerCase() === 'true';
  }

  private validateVector1024(vec: unknown, index: number): number[] {
    if (!Array.isArray(vec) || vec.length !== EXPECTED_BGE_DIMENSION) {
      throw new Error(
        `Embedding vector #${index} has invalid dimension (${Array.isArray(vec) ? vec.length : 'non-array'} != ${EXPECTED_BGE_DIMENSION}).`,
      );
    }
    let sumSq = 0;
    for (let i = 0; i < vec.length; i++) {
      const val = vec[i];
      if (typeof val !== 'number' || !Number.isFinite(val)) {
        throw new Error(`Embedding vector #${index} contains non-finite value at index ${i}.`);
      }
      sumSq += val * val;
    }
    const norm = Math.sqrt(sumSq);
    if (!Number.isFinite(norm) || norm < 1e-8) {
      throw new Error(`Embedding vector #${index} has near-zero norm.`);
    }
    if (Math.abs(norm - 1.0) > 1e-4) {
      return (vec as number[]).map((v) => v / norm);
    }
    return vec as number[];
  }

  async getServiceInfo(forceRefresh = false): Promise<EmbeddingServiceModelInfo> {
    const provider = this.getProvider();
    const cfg = this.getConfiguredModel();

    if (provider === 'cloudflare-workers-ai') {
      const cf = this.getCloudflareConfig();
      return {
        available: cf.configured,
        ready: cf.configured,
        provider: 'cloudflare-workers-ai',
        serviceUrlConfigured: cf.configured,
        embeddingModel: cfg.model,
        embeddingRevision: cfg.revision,
        embeddingDimension: cfg.dimension,
        device: 'cloudflare-workers-ai',
        rerankerEnabled: false,
        rerankerModel: (process.env.RERANKER_MODEL || 'BAAI/bge-reranker-v2-m3').trim(),
        rerankerLoaded: false,
        doclingAvailable: false,
        pymupdfAvailable: false,
        pythonDocxAvailable: false,
        tesseractAvailable: false,
        embeddingLoadTimeSeconds: null,
      };
    }

    if (
      !forceRefresh &&
      this.cachedInfo &&
      Date.now() - this.cachedInfo.fetchedAt < 15_000
    ) {
      return this.cachedInfo.data;
    }

    const base = this.getBaseUrl();
    const fallback: EmbeddingServiceModelInfo = {
      available: false,
      ready: false,
      provider: 'bge-m3',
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
          provider: 'bge-m3',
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

  private async sleep(ms: number): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, ms));
  }

  /**
   * Official Cloudflare Workers AI REST API for @cf/baai/bge-m3 (1024-dim normalized vectors).
   * Handles timeouts, bounded retries on transient errors, and immediate failure on daily neuron quota exhaustion.
   */
  private async embedBatchViaCloudflare(
    batchTexts: string[],
    cfg: { model: string; revision: string },
  ): Promise<{ vectors: number[][]; latencyMs: number }> {
    const cf = this.getCloudflareConfig();
    if (!cf.configured) {
      throw new Error(
        'Cloudflare Workers AI credentials (CLOUDFLARE_ACCOUNT_ID / CLOUDFLARE_API_TOKEN) are not configured.',
      );
    }

    const endpoint = `${CLOUDFLARE_AI_API_BASE}/${encodeURIComponent(cf.accountId)}/ai/run/${cf.model}`;
    const maxRetries = Math.max(0, Math.min(3, Number(process.env.EMBEDDING_MAX_RETRIES || 2)));
    let lastError: Error | null = null;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      const t0 = Date.now();
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.getTimeoutMs());

      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${cf.apiToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            text: batchTexts,
            truncate_inputs: true,
          }),
          signal: controller.signal,
        });

        const rawText = await res.text().catch(() => '');
        if (!res.ok) {
          const isDailyQuota =
            res.status === 429 &&
            /quota|neuron|daily|limit exceeded|allowance/i.test(rawText);
          if (isDailyQuota) {
            throw new Error(
              'CLOUDFLARE_AI_QUOTA_EXCEEDED: Cloudflare Workers AI free daily neuron allowance reached (resets at 00:00 UTC).',
            );
          }

          const isRetryable = res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504;
          const sanitizedMsg = `Cloudflare Workers AI (${cfg.model}) returned HTTP ${res.status}.`;
          if (!isRetryable || attempt === maxRetries) {
            throw new Error(sanitizedMsg);
          }
          lastError = new Error(sanitizedMsg);
          const backoffMs = 500 * Math.pow(3, attempt) + Math.floor(Math.random() * 250);
          await this.sleep(backoffMs);
          continue;
        }

        const json = JSON.parse(rawText) as {
          success?: boolean;
          result?: { data?: unknown[]; shape?: number[] };
          errors?: { code?: number; message?: string }[];
        };

        if (!json.success || !Array.isArray(json.result?.data)) {
          const errCode = json.errors?.[0]?.code;
          const errMsg = json.errors?.[0]?.message || 'Unexpected Cloudflare Workers AI response.';
          if (/quota|neuron|daily/i.test(errMsg)) {
            throw new Error(
              'CLOUDFLARE_AI_QUOTA_EXCEEDED: Cloudflare Workers AI daily neuron limit reached.',
            );
          }
          throw new Error(
            `Cloudflare Workers AI embedding failed${errCode ? ` (code ${errCode})` : ''}: ${errMsg.slice(0, 160)}`,
          );
        }

        if (json.result.data.length !== batchTexts.length) {
          throw new Error(
            `Cloudflare Workers AI returned mismatched vector count (${json.result.data.length} != ${batchTexts.length}).`,
          );
        }

        const validated = json.result.data.map((vec, i) => this.validateVector1024(vec, i));
        return {
          vectors: validated,
          latencyMs: Date.now() - t0,
        };
      } catch (err) {
        const errorObj = err instanceof Error ? err : new Error(String(err));
        const isQuota = /CLOUDFLARE_AI_QUOTA_EXCEEDED/i.test(errorObj.message);
        const isNetworkOrTimeout =
          errorObj.name === 'AbortError' ||
          /fetch failed|network|timeout|ECONNRESET|ETIMEDOUT/i.test(errorObj.message);

        if (isQuota || !isNetworkOrTimeout || attempt === maxRetries) {
          throw errorObj;
        }
        lastError = errorObj;
        const backoffMs = 500 * Math.pow(3, attempt) + Math.floor(Math.random() * 250);
        await this.sleep(backoffMs);
      } finally {
        clearTimeout(timer);
      }
    }

    throw lastError ?? new Error('Cloudflare Workers AI embedding request failed.');
  }

  /**
   * Computes 1024-dim dense embeddings via configured provider:
   * - `cloudflare-workers-ai`: Cloudflare Workers AI `@cf/baai/bge-m3`
   * - `bge-m3`: Private Python FastAPI `BAAI/bge-m3` service
   * Uses safe content-hash caching keyed by provider + model + revision + sha256(text).
   */
  async embedTexts(
    texts: string[],
    task: 'document' | 'query',
  ): Promise<BgeEmbedBatchResult> {
    const cfg = this.getConfiguredModel();
    if (texts.length === 0) {
      return {
        vectors: [],
        model: cfg.model,
        revision: cfg.revision,
        dimension: cfg.dimension,
        latencyMs: 0,
        provider: cfg.provider,
      };
    }

    const cleaned = texts.map((t) => t.trim().slice(0, 15_000));
    const cacheKeys = cleaned.map(
      (t) =>
        `${cfg.provider}:${cfg.model}:${cfg.revision}:${crypto.createHash('sha256').update(t).digest('hex')}`,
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
        provider: cfg.provider,
      };
    }

    const batchSize = Math.max(1, Math.min(32, Number(process.env.EMBEDDING_BATCH_SIZE || 16)));
    let totalLatency = 0;
    let resolvedModel = cfg.model;
    let resolvedRevision = cfg.revision;

    if (cfg.provider === 'cloudflare-workers-ai') {
      for (let start = 0; start < missingIndices.length; start += batchSize) {
        const idxSlice = missingIndices.slice(start, start + batchSize);
        const batchTexts = idxSlice.map((idx) => cleaned[idx]);

        const cfRes = await this.embedBatchViaCloudflare(batchTexts, cfg);
        totalLatency += cfRes.latencyMs;

        for (let j = 0; j < idxSlice.length; j++) {
          const validVec = cfRes.vectors[j];
          vectors[idxSlice[j]] = validVec;

          if (this.embedCache.size >= EMBED_CACHE_MAX) {
            const oldestKey = this.embedCache.keys().next().value;
            if (oldestKey) this.embedCache.delete(oldestKey);
          }
          this.embedCache.set(cacheKeys[idxSlice[j]], validVec);
        }
      }

      return {
        vectors: vectors as number[][],
        model: resolvedModel,
        revision: resolvedRevision,
        dimension: EXPECTED_BGE_DIMENSION,
        latencyMs: Math.round(totalLatency),
        provider: 'cloudflare-workers-ai',
      };
    }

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
   * Immediately returns null in Cloudflare Workers AI mode when no Python service URL is set.
   */
  async tryStructuredExtract(
    buffer: Buffer,
    fileName: string,
    mimeType: string,
    ocrEnabled = true,
  ): Promise<PythonExtractionResponse | null> {
    if (this.getProvider() === 'cloudflare-workers-ai' && !this.hasExplicitPythonServiceUrl()) {
      return null;
    }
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
