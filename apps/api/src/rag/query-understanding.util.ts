export interface AnalyzedLegalQuery {
  originalQuery: string;
  normalizedQuery: string;
  language: 'en' | 'hi' | 'mixed';
  sectionRefs: string[];
  actRefs: string[];
  years: string[];
  jurisdictionHint: string | null;
  isAmbiguous: boolean;
  ambiguityReason: string | null;
  ftsKeywords: string[];
}

const SECTION_REF_RE =
  /\b(?:section|sec\.?|article|art\.?|clause|rule|order|schedule)\s+\d+[A-Za-z0-9()\-]*|(?:धारा|अनुच्छेद)\s+\d+[A-Za-z0-9()\-]*/gi;

const ACT_PATTERNS: { re: RegExp; canonical: string }[] = [
  { re: /\b(?:model\s+tenancy\s+act)\b/i, canonical: 'Model Tenancy Act' },
  { re: /\b(?:negotiable\s+instruments?\s+act|ni\s+act)\b/i, canonical: 'Negotiable Instruments Act' },
  { re: /\b(?:indian\s+contract\s+act)\b|भारतीय\s+अनुबंध\s+अधिनियम/i, canonical: 'Indian Contract Act' },
  { re: /\b(?:consumer\s+protection\s+act|cpa\s+2019)\b/i, canonical: 'Consumer Protection Act' },
  { re: /\b(?:bharatiya\s+nyaya\s+sanhita|bns)\b/i, canonical: 'Bharatiya Nyaya Sanhita (BNS)' },
  { re: /\b(?:bharatiya\s+nagarik\s+suraksha\s+sanhita|bnss)\b/i, canonical: 'Bharatiya Nagarik Suraksha Sanhita (BNSS)' },
  { re: /\b(?:bharatiya\s+sakshya\s+adhiniyam|bsa)\b/i, canonical: 'Bharatiya Sakshya Adhiniyam (BSA)' },
  { re: /\b(?:indian\s+penal\s+code|ipc)\b/i, canonical: 'Indian Penal Code (IPC)' },
  { re: /\b(?:code\s+of\s+criminal\s+procedure|cr\.?p\.?c\.?)\b/i, canonical: 'Code of Criminal Procedure (CrPC)' },
  { re: /\b(?:code\s+of\s+civil\s+procedure|c\.?p\.?c\.?)\b/i, canonical: 'Code of Civil Procedure (CPC)' },
  { re: /\b(?:rera|real\s+estate\s+\(regulation)\b/i, canonical: 'RERA' },
  { re: /\b(?:hindu\s+marriage\s+act|hma)\b/i, canonical: 'Hindu Marriage Act' },
  { re: /\b(?:special\s+marriage\s+act|sma)\b/i, canonical: 'Special Marriage Act' },
  { re: /\b(?:transfer\s+of\s+property\s+act|tpa)\b/i, canonical: 'Transfer of Property Act' },
  { re: /\b(?:right\s+to\s+information|rti\s+act)\b/i, canonical: 'RTI Act' },
  { re: /\b(?:information\s+technology\s+act|it\s+act)\b/i, canonical: 'Information Technology Act' },
  { re: /\b(?:dpdp\s+act|digital\s+personal\s+data\s+protection)\b/i, canonical: 'DPDP Act' },
  { re: /\b(?:constitution\s+of\s+india)\b|भारतीय\s+संविधान/i, canonical: 'Constitution of India' },
  { re: /\b(?:bar\s+council\s+of\s+india|advocates?\s+act)\b/i, canonical: 'Advocates Act' },
];

const INDIAN_STATES = [
  'Delhi', 'Maharashtra', 'Karnataka', 'Tamil Nadu', 'Uttar Pradesh', 'Gujarat',
  'Rajasthan', 'West Bengal', 'Telangana', 'Andhra Pradesh', 'Kerala', 'Punjab',
  'Haryana', 'Madhya Pradesh', 'Bihar', 'Odisha', 'Assam', 'Goa', 'Supreme Court',
];

const FTS_STOPWORDS = new Set([
  'the', 'is', 'at', 'which', 'on', 'and', 'a', 'an', 'in', 'to', 'of', 'for', 'by', 'with',
  'as', 'from', 'that', 'this', 'it', 'be', 'are', 'was', 'were', 'or', 'if', 'can', 'will',
  'my', 'me', 'i', 'you', 'your', 'we', 'our', 'about', 'what', 'when', 'where', 'who', 'how',
  'please', 'tell', 'give', 'does', 'do', 'did', 'has', 'have', 'had', 'explain', 'say',
  // Ultra-generic legal structural words that cause false FTS hits across unrelated statutes
  // (exact references like "Section 138" are preserved separately in sectionRefs + numeric token "138")
  'section', 'sec', 'act', 'article', 'art', 'clause', 'rule', 'rules', 'law', 'laws',
  'legal', 'india', 'indian', 'under', 'provision', 'provisions',
  'का', 'के', 'की', 'को', 'में', 'से', 'है', 'हैं', 'और', 'यह', 'वह', 'पर', 'एक', 'क्या', 'कैसे',
  'धारा', 'अधिनियम', 'कानून', 'के', 'तहत', 'अनुसार',
]);

/**
 * Extracts normalized numeric/alphanumeric section tokens from parsed section references
 * (e.g., ["Section 999Z", "धारा 10", "Sec. 138(1)"] -> ["999z", "10", "138"]).
 */
export function extractSectionIdentifiers(sectionRefs: string[]): string[] {
  const ids: string[] = [];
  for (const ref of sectionRefs) {
    const m = ref.match(/(\d+[A-Za-z0-9]*)/);
    if (m?.[1]) {
      ids.push(m[1].toLowerCase());
    }
  }
  return Array.from(new Set(ids));
}

export function analyzeLegalQuery(
  rawQuery: string,
  detectedLanguage: 'en' | 'hi' | 'mixed',
): AnalyzedLegalQuery {
  const originalQuery = rawQuery.trim();
  const normalizedQuery = originalQuery
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim();

  const sectionRefs = Array.from(
    new Set((normalizedQuery.match(SECTION_REF_RE) ?? []).map((s) => s.trim())),
  );

  const actRefs: string[] = [];
  for (const p of ACT_PATTERNS) {
    if (p.re.test(normalizedQuery)) actRefs.push(p.canonical);
  }

  const years = Array.from(
    new Set(normalizedQuery.match(/\b(?:19|20)\d{2}\b/g) ?? []),
  );

  let jurisdictionHint: string | null = null;
  for (const state of INDIAN_STATES) {
    if (new RegExp(`\\b${state}\\b`, 'i').test(normalizedQuery)) {
      jurisdictionHint = state;
      break;
    }
  }

  const rawTokens = normalizedQuery.toLowerCase().match(/[\p{L}\p{N}\-]{2,}/gu) ?? [];
  const ftsKeywords = Array.from(
    new Set(rawTokens.filter((t) => !FTS_STOPWORDS.has(t) && t.length >= 2)),
  ).slice(0, 18);

  const wordCount = normalizedQuery.split(/\s+/).filter(Boolean).length;
  const isAmbiguous =
    wordCount <= 3 &&
    sectionRefs.length === 0 &&
    actRefs.length === 0 &&
    !/^(hi|hello|namaste|नमस्ते)/i.test(normalizedQuery);

  return {
    originalQuery,
    normalizedQuery,
    language: detectedLanguage,
    sectionRefs,
    actRefs,
    years,
    jurisdictionHint,
    isAmbiguous,
    ambiguityReason: isAmbiguous
      ? 'Query is very brief and lacks jurisdiction, Act/section, or factual context.'
      : null,
    ftsKeywords,
  };
}

/**
 * Builds a safe parameterized PostgreSQL tsquery string (using OR-joined sanitized lexemes)
 * so exact legal terms, codes (e.g. "498a", "138"), and multi-word queries match cleanly.
 */
export function buildSafeTsQueryString(analyzed: AnalyzedLegalQuery): string {
  const lexemes = analyzed.ftsKeywords
    .map((k) => k.replace(/[^a-zA-Z0-9\u0900-\u097F]/g, '').trim())
    .filter((k) => k.length >= 2);
  if (lexemes.length === 0) return '';
  return lexemes.slice(0, 16).join(' | ');
}

export interface CrossLingualFallbackDecision {
  trigger: boolean;
  targetLanguage: 'en' | 'hi' | null;
  reason:
    | 'PRIMARY_CONTEXT_SUFFICIENT'
    | 'NO_OTHER_LANGUAGE_BOOKS'
    | 'INSUFFICIENT_HITS'
    | 'LOW_DENSE_SIMILARITY'
    | 'ZERO_KEYWORD_MATCH';
}

/**
 * Adaptive token-saving gate for cross-lingual query translation.
 * Only triggers translation + second-pass retrieval when:
 *   1. Published/private documents actually exist in the opposite language, AND
 *   2. First-pass retrieval was weak/incomplete (too few hits, low cosine similarity, or zero FTS match).
 *
 * When a same-language book already yields strong context (e.g. >=3 hits, dense >=0.62, keyword >0),
 * or when no opposite-language document exists, this returns trigger=false (ZERO extra API tokens).
 */
export function shouldTriggerCrossLingualFallback(params: {
  queryLanguage: 'en' | 'hi' | 'mixed';
  hitCount: number;
  bestDenseScore: number;
  keywordHitCount: number;
  otherLanguageContentExists: boolean;
  minHits?: number;
  minStrongDense?: number;
}): CrossLingualFallbackDecision {
  const targetLanguage: 'en' | 'hi' =
    params.queryLanguage === 'hi' || params.queryLanguage === 'mixed' ? 'en' : 'hi';
  const minHits = params.minHits ?? Math.max(1, Number(process.env.RAG_CROSSLINGUAL_MIN_HITS || 3));
  const minStrongDense =
    params.minStrongDense ?? Number(process.env.RAG_CROSSLINGUAL_STRONG_DENSE || 0.62);

  // Fast exit 1: Same-language retrieval already produced strong, complete context -> 0 extra tokens
  if (
    params.hitCount >= minHits &&
    params.bestDenseScore >= minStrongDense &&
    params.keywordHitCount > 0
  ) {
    return {
      trigger: false,
      targetLanguage: null,
      reason: 'PRIMARY_CONTEXT_SUFFICIENT',
    };
  }

  // Fast exit 2: No documents exist in the opposite language -> translating cannot help -> 0 extra tokens
  if (!params.otherLanguageContentExists) {
    return {
      trigger: false,
      targetLanguage: null,
      reason: 'NO_OTHER_LANGUAGE_BOOKS',
    };
  }

  if (params.hitCount < minHits) {
    return { trigger: true, targetLanguage, reason: 'INSUFFICIENT_HITS' };
  }
  if (params.keywordHitCount === 0) {
    return { trigger: true, targetLanguage, reason: 'ZERO_KEYWORD_MATCH' };
  }
  return { trigger: true, targetLanguage, reason: 'LOW_DENSE_SIMILARITY' };
}
