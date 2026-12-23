import { Injectable, Logger } from '@nestjs/common';

const LOCAL_MODEL = 'inquirex-hybrid-v1';
const LOCAL_DIMENSIONS = 256;
const GEMINI_EMBED_MODEL = 'text-embedding-004';

const EMBED_STOPWORDS = new Set([
  'the', 'is', 'at', 'which', 'on', 'and', 'a', 'an', 'in', 'to', 'of', 'for', 'by', 'with',
  'as', 'from', 'that', 'this', 'it', 'be', 'are', 'was', 'were', 'or', 'if', 'can', 'will',
  'का', 'के', 'की', 'को', 'में', 'से', 'है', 'हैं', 'और', 'यह', 'वह', 'पर', 'एक',
]);

/** Fast deterministic FNV-1a 32-bit hash for multilingual feature hashing */
function fnv1a32(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function l2Normalize(vec: number[]): number[] {
  let sumSq = 0;
  for (let i = 0; i < vec.length; i++) sumSq += vec[i] * vec[i];
  const norm = Math.sqrt(sumSq);
  if (norm < 1e-12) return vec;
  const out = new Array<number>(vec.length);
  for (let i = 0; i < vec.length; i++) {
    out[i] = Math.round((vec[i] / norm) * 1_000_000) / 1_000_000;
  }
  return out;
}

/**
 * Deterministic multilingual dense embedding (256-dim L2-normalized):
 * combines word unigrams, word bigrams, and character 3-grams (supports Latin + Devanagari Hindi)
 * via signed feature hashing so semantic/morphological overlap scores smoothly with cosine similarity.
 */
function computeLocalDenseEmbedding(rawText: string): number[] {
  const vec = new Array<number>(LOCAL_DIMENSIONS).fill(0);
  const cleaned = rawText.toLowerCase().replace(/\s+/g, ' ').trim();
  if (!cleaned) return vec;

  const tokens = (cleaned.match(/[\p{L}\p{N}]+/gu) ?? []).filter(
    (t) => t.length >= 2 && !EMBED_STOPWORDS.has(t),
  );

  const addFeature = (feat: string, weight: number) => {
    const h = fnv1a32(feat);
    const idx = h % LOCAL_DIMENSIONS;
    const sign = ((h >>> 16) & 1) === 0 ? 1 : -1;
    vec[idx] += sign * weight;
  };

  // Word unigrams (strong semantic signal)
  for (const tok of tokens) {
    addFeature(`w:${tok}`, 2.0);
    // Stem prefix for inflection matching (e.g. tenant/tenants, notice/notices)
    if (tok.length >= 5) {
      addFeature(`s:${tok.slice(0, tok.length - 1)}`, 0.9);
      addFeature(`s:${tok.slice(0, Math.max(4, tok.length - 2))}`, 0.6);
    }
    // Character 3-grams for fuzzy + Indic script morphology
    if (tok.length >= 4) {
      const padded = `^${tok}$`;
      for (let i = 0; i <= padded.length - 3; i++) {
        addFeature(`c:${padded.slice(i, i + 3)}`, 0.35);
      }
    }
  }

  // Word bigrams for legal phrases ("security deposit", "rent control", "section 138")
  for (let i = 0; i < tokens.length - 1; i++) {
    addFeature(`b:${tokens[i]}_${tokens[i + 1]}`, 1.6);
  }

  return l2Normalize(vec);
}

@Injectable()
export class EmbeddingService {
  private readonly logger = new Logger(EmbeddingService.name);

  getConfiguredModel(): { model: string; dimensions: number; provider: 'local' | 'gemini' } {
    const useGemini =
      (process.env.KB_EMBEDDING_PROVIDER || '').trim().toLowerCase() === 'gemini' &&
      Boolean((process.env.GEMINI_API_KEY || '').trim());
    if (useGemini) {
      return { model: GEMINI_EMBED_MODEL, dimensions: 768, provider: 'gemini' };
    }
    return { model: LOCAL_MODEL, dimensions: LOCAL_DIMENSIONS, provider: 'local' };
  }

  private async tryGeminiEmbedding(text: string): Promise<number[] | null> {
    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey) return null;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12_000);
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_EMBED_MODEL}:embedContent?key=${encodeURIComponent(apiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              model: `models/${GEMINI_EMBED_MODEL}`,
              content: { parts: [{ text: text.slice(0, 6000) }] },
            }),
            signal: controller.signal,
          },
        );
        if (!res.ok) return null;
        const json = (await res.json()) as { embedding?: { values?: number[] } };
        const values = json.embedding?.values;
        return Array.isArray(values) && values.length > 0 ? values : null;
      } finally {
        clearTimeout(timer);
      }
    } catch (err) {
      this.logger.warn(
        `Gemini embedding fallback to local model: ${err instanceof Error ? err.message : String(err)}`,
      );
      return null;
    }
  }

  async embedText(
    text: string,
    targetModel?: string,
  ): Promise<{ vector: number[]; model: string; dimensions: number }> {
    const cfg = this.getConfiguredModel();
    const wantGemini =
      targetModel === GEMINI_EMBED_MODEL ||
      (!targetModel && cfg.provider === 'gemini');

    if (wantGemini) {
      const vec = await this.tryGeminiEmbedding(text);
      if (vec) {
        return { vector: vec, model: GEMINI_EMBED_MODEL, dimensions: vec.length };
      }
    }

    const localVec = computeLocalDenseEmbedding(text);
    return { vector: localVec, model: LOCAL_MODEL, dimensions: LOCAL_DIMENSIONS };
  }

  async embedBatch(
    texts: string[],
  ): Promise<{ vectors: number[][]; model: string; dimensions: number }> {
    if (texts.length === 0) {
      const cfg = this.getConfiguredModel();
      return { vectors: [], model: cfg.model, dimensions: cfg.dimensions };
    }

    const cfg = this.getConfiguredModel();
    if (cfg.provider === 'gemini') {
      const vectors: number[][] = [];
      let allGemini = true;
      for (const t of texts) {
        const vec = await this.tryGeminiEmbedding(t);
        if (!vec) {
          allGemini = false;
          break;
        }
        vectors.push(vec);
      }
      if (allGemini && vectors.length === texts.length) {
        return {
          vectors,
          model: GEMINI_EMBED_MODEL,
          dimensions: vectors[0].length,
        };
      }
    }

    return {
      vectors: texts.map((t) => computeLocalDenseEmbedding(t)),
      model: LOCAL_MODEL,
      dimensions: LOCAL_DIMENSIONS,
    };
  }

  cosineSimilarity(a: number[], b: number[]): number {
    if (!a.length || a.length !== b.length) return 0;
    let dot = 0;
    let magA = 0;
    let magB = 0;
    for (let i = 0; i < a.length; i++) {
      dot += a[i] * b[i];
      magA += a[i] * a[i];
      magB += b[i] * b[i];
    }
    const denom = Math.sqrt(magA) * Math.sqrt(magB);
    return denom > 1e-12 ? dot / denom : 0;
  }
}
