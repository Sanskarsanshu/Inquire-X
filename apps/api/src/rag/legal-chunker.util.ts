import crypto from 'node:crypto';

export const LEGAL_CHUNKING_VERSION = 'legal-v2';

export interface StructuredExtractedPage {
  pageNumber: number;
  text: string;
  headings?: string[];
  usedOcr?: boolean;
  ocrConfidence?: number | null;
}

export interface LegalChunkOutput {
  chunkIndex: number;
  pageNumber: number;
  pageStart: number;
  pageEnd: number;
  parentHeading: string | null;
  chapter: string | null;
  section: string | null;
  subsection: string | null;
  clause: string | null;
  sectionHeading: string | null;
  content: string;
  contentHash: string;
  tokenCount: number;
  language: 'en' | 'hi' | 'mixed';
}

export interface LegalChunkerConfig {
  targetTokens: number;
  overlapTokens: number;
  minTokens: number;
  maxTokens: number;
}

export function getLegalChunkerConfig(): LegalChunkerConfig {
  return {
    targetTokens: Math.max(150, Number(process.env.KB_CHUNK_TARGET_TOKENS || 500)),
    overlapTokens: Math.max(0, Number(process.env.KB_CHUNK_OVERLAP_TOKENS || 75)),
    minTokens: Math.max(20, Number(process.env.KB_CHUNK_MIN_TOKENS || 100)),
    maxTokens: Math.max(300, Number(process.env.KB_CHUNK_MAX_TOKENS || 800)),
  };
}

/** Word/subword approximate token estimator supporting English + Devanagari Hindi */
export function estimateTokens(text: string): number {
  const words = text.trim().match(/[\p{L}\p{N}]+|[^\s\p{L}\p{N}]/gu) ?? [];
  return Math.max(0, Math.round(words.length * 1.15));
}

export function detectChunkLanguage(text: string): 'en' | 'hi' | 'mixed' {
  const dev = (text.match(/[\u0900-\u097F]/g) ?? []).length;
  const lat = (text.match(/[A-Za-z]/g) ?? []).length;
  if (dev === 0) return 'en';
  if (lat === 0 || dev > lat * 2) return 'hi';
  return 'mixed';
}

const CHAPTER_RE =
  /^(?:#{1,4}\s*)?(?:PART|CHAPTER|TITLE|SCHEDULE|APPENDIX|अध्याय|भाग)\s+[0-9IVXLCDM]+[\w.:\-\s()]{0,120}$/i;
const SECTION_RE =
  /^(?:#{1,4}\s*)?(?:SECTION|SEC\.|ARTICLE|ART\.|RULE|REGULATION|ORDER|धारा|अनुच्छेद)\s+[0-9A-Za-z]+[\w.:\-\s()]{0,140}$/i;
const SUBSECTION_RE = /^\(\d+[A-Za-z]?\)\s+/;
const CLAUSE_RE = /^(?:\([a-z]{1,3}\)|Clause\s+\d+[\w.]*|Proviso|Provided\s+that|Explanation\s*\d*)/i;
const MD_HEADING_RE = /^#{1,4}\s+(.{2,150})$/;
const NUMBERED_HEADING_RE = /^\d+(?:\.\d+){0,2}[.)]\s+[A-Z][\w\s,&()\-/]{3,110}$/;

interface HierarchyState {
  parentHeading: string | null;
  chapter: string | null;
  section: string | null;
  subsection: string | null;
  clause: string | null;
}

interface AtomicBlock {
  pageNumber: number;
  text: string;
  isTable: boolean;
  isMajorBoundary: boolean;
  hierarchy: HierarchyState;
}

function normalizeLegalText(raw: string): string {
  return raw
    .normalize('NFC')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\u0000/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function parsePageIntoBlocks(
  pages: StructuredExtractedPage[],
): AtomicBlock[] {
  const blocks: AtomicBlock[] = [];
  const state: HierarchyState = {
    parentHeading: null,
    chapter: null,
    section: null,
    subsection: null,
    clause: null,
  };

  for (const page of pages) {
    const norm = normalizeLegalText(page.text);
    if (!norm) continue;

    // Split by blank lines while keeping contiguous Markdown tables intact
    const rawParas = norm.split(/\n{2,}/);
    for (const para of rawParas) {
      const trimmed = para.trim();
      if (!trimmed) continue;

      const lines = trimmed.split('\n').map((l) => l.trim()).filter(Boolean);
      const isTable =
        lines.length >= 2 &&
        lines[0].startsWith('|') &&
        lines[1].includes('---');

      let isMajorBoundary = false;
      const firstLine = lines[0] || '';

      if (!isTable) {
        if (CHAPTER_RE.test(firstLine)) {
          state.chapter = firstLine.replace(/^#{1,4}\s*/, '').slice(0, 155);
          state.parentHeading = state.chapter;
          state.section = null;
          state.subsection = null;
          state.clause = null;
          isMajorBoundary = true;
        } else if (SECTION_RE.test(firstLine)) {
          state.section = firstLine.replace(/^#{1,4}\s*/, '').slice(0, 155);
          if (!state.parentHeading) state.parentHeading = state.section;
          state.subsection = null;
          state.clause = null;
          isMajorBoundary = true;
        } else if (MD_HEADING_RE.test(firstLine)) {
          const h = firstLine.replace(/^#{1,4}\s+/, '').trim().slice(0, 180);
          state.parentHeading = h;
          isMajorBoundary = true;
        } else if (
          NUMBERED_HEADING_RE.test(firstLine) &&
          !firstLine.endsWith('.')
        ) {
          state.section = firstLine.slice(0, 155);
          if (!state.parentHeading) state.parentHeading = state.section;
          isMajorBoundary = true;
        } else if (SUBSECTION_RE.test(firstLine)) {
          const m = firstLine.match(/^(\(\d+[A-Za-z]?\))/);
          if (m) state.subsection = m[1];
          state.clause = null;
        } else if (CLAUSE_RE.test(firstLine)) {
          const m = firstLine.match(
            /^(\([a-z]{1,3}\)|Clause\s+\d+[\w.]*|Proviso|Explanation\s*\d*)/i,
          );
          if (m) state.clause = m[1].slice(0, 115);
        }
      }

      blocks.push({
        pageNumber: page.pageNumber,
        text: trimmed,
        isTable,
        isMajorBoundary,
        hierarchy: { ...state },
      });
    }
  }

  return blocks;
}

function splitOversizedTextBySentence(text: string, maxTokens: number, overlapTokens: number): string[] {
  // Never break a Markdown table mid-row without repeating its header
  const lines = text.split('\n');
  if (lines.length >= 3 && lines[0].startsWith('|') && lines[1].includes('---')) {
    const header = `${lines[0]}\n${lines[1]}`;
    const bodyRows = lines.slice(2);
    const pieces: string[] = [];
    let current = header;
    for (const row of bodyRows) {
      const candidate = `${current}\n${row}`;
      if (estimateTokens(candidate) > maxTokens && current !== header) {
        pieces.push(current.trim());
        current = `${header}\n${row}`;
      } else {
        current = candidate;
      }
    }
    if (current.trim()) pieces.push(current.trim());
    return pieces;
  }

  // Split cleanly on sentence / legal punctuation boundaries (never mid-word or mid-sentence arbitrarily)
  const sentences = text
    .replace(/\b(Sec|Art|No|Rs|Dr|Adv|Mr|Mrs|Ms|vs|v|St)\.\s+/g, '$1__DOT__ ')
    .split(/(?<=[.!?।])\s+|\n+/)
    .map((s) => s.replace(/__DOT__/g, '.').trim())
    .filter(Boolean);

  if (sentences.length <= 1) {
    // Fallback word boundary split only if a single sentence exceeds maxTokens
    const words = text.split(/\s+/);
    const approxWordsPerChunk = Math.max(40, Math.floor(maxTokens / 1.2));
    const approxOverlapWords = Math.min(Math.floor(overlapTokens / 1.2), Math.floor(approxWordsPerChunk / 3));
    const out: string[] = [];
    let idx = 0;
    while (idx < words.length) {
      const slice = words.slice(idx, idx + approxWordsPerChunk).join(' ').trim();
      if (slice) out.push(slice);
      if (idx + approxWordsPerChunk >= words.length) break;
      idx += Math.max(1, approxWordsPerChunk - approxOverlapWords);
    }
    return out;
  }

  const chunks: string[] = [];
  let buf: string[] = [];
  let bufTokens = 0;

  for (const sent of sentences) {
    const st = estimateTokens(sent);
    if (buf.length > 0 && bufTokens + st > maxTokens) {
      chunks.push(buf.join(' ').trim());
      // Carry overlap tail sentences up to overlapTokens
      const tail: string[] = [];
      let tailTok = 0;
      for (let i = buf.length - 1; i >= 0; i--) {
        const t = estimateTokens(buf[i]);
        if (tailTok + t > overlapTokens) break;
        tail.unshift(buf[i]);
        tailTok += t;
      }
      buf = [...tail, sent];
      bufTokens = tailTok + st;
    } else {
      buf.push(sent);
      bufTokens += st;
    }
  }
  if (buf.length > 0) chunks.push(buf.join(' ').trim());
  return chunks;
}

/**
 * Legal-aware hierarchical chunking engine:
 * - Preserves legal document structure (Part / Chapter / Section / Subsection / Clause / Proviso / Tables)
 * - Keeps complete sections together up to `maxTokens`
 * - Splits oversized sections along subsection/paragraph/sentence boundaries with parent-heading carry-over
 * - Maintains pageStart..pageEnd provenance and deterministic SHA-256 content hashes
 */
export function chunkLegalDocument(
  pages: StructuredExtractedPage[],
  documentTitle?: string,
  config: LegalChunkerConfig = getLegalChunkerConfig(),
): LegalChunkOutput[] {
  const blocks = parsePageIntoBlocks(pages);
  if (blocks.length === 0) return [];

  const rawChunks: {
    pageStart: number;
    pageEnd: number;
    hierarchy: HierarchyState;
    parts: string[];
    tokens: number;
  }[] = [];

  let current: {
    pageStart: number;
    pageEnd: number;
    hierarchy: HierarchyState;
    parts: string[];
    tokens: number;
  } | null = null;

  const flushCurrent = () => {
    if (!current || current.parts.length === 0) return;
    rawChunks.push(current);
    current = null;
  };

  for (const block of blocks) {
    const blockTokens = estimateTokens(block.text);

    // If a single block exceeds maxTokens, flush current and split cleanly by sentence/table rows
    if (blockTokens > config.maxTokens) {
      flushCurrent();
      const splitPieces = splitOversizedTextBySentence(
        block.text,
        config.targetTokens,
        config.overlapTokens,
      );
      const headingPrefix =
        block.hierarchy.section || block.hierarchy.chapter || block.hierarchy.parentHeading;
      for (let i = 0; i < splitPieces.length; i++) {
        const piece =
          i > 0 && headingPrefix && !splitPieces[i].includes(headingPrefix)
            ? `[${headingPrefix}]\n${splitPieces[i]}`
            : splitPieces[i];
        rawChunks.push({
          pageStart: block.pageNumber,
          pageEnd: block.pageNumber,
          hierarchy: { ...block.hierarchy },
          parts: [piece],
          tokens: estimateTokens(piece),
        });
      }
      continue;
    }

    // Start a fresh chunk at major legal section boundaries once current chunk meets minTokens
    const shouldBreakForBoundary =
      Boolean(current) &&
      block.isMajorBoundary &&
      current!.tokens >= config.minTokens;

    const wouldExceedTarget =
      Boolean(current) &&
      current!.tokens + blockTokens > config.targetTokens &&
      current!.tokens >= config.minTokens;

    if (shouldBreakForBoundary || wouldExceedTarget) {
      const prevParts: string[] = current!.parts;
      const prevHierarchy: HierarchyState = current!.hierarchy;
      flushCurrent();

      // Carry small overlap only within the SAME section (never bleed across different sections)
      const overlapParts: string[] = [];
      let overlapTok = 0;
      if (!block.isMajorBoundary && config.overlapTokens > 0 && prevParts.length > 0) {
        const lastPart = prevParts[prevParts.length - 1];
        const lastTok = estimateTokens(lastPart);
        if (lastTok <= config.overlapTokens * 1.4 && lastTok <= config.targetTokens * 0.35) {
          overlapParts.push(lastPart);
          overlapTok = lastTok;
        }
      }

      const inheritedHeading: string | null =
        !block.isMajorBoundary &&
        (prevHierarchy.section || prevHierarchy.chapter) &&
        !block.text.includes(prevHierarchy.section || prevHierarchy.chapter || '')
          ? `[${prevHierarchy.section || prevHierarchy.chapter}]`
          : null;

      const initialParts: string[] = [
        ...(inheritedHeading && overlapParts.length === 0 ? [inheritedHeading] : []),
        ...overlapParts,
        block.text,
      ];

      current = {
        pageStart: block.pageNumber,
        pageEnd: block.pageNumber,
        hierarchy: { ...block.hierarchy },
        parts: initialParts,
        tokens: overlapTok + blockTokens,
      };
      continue;
    }

    if (!current) {
      current = {
        pageStart: block.pageNumber,
        pageEnd: block.pageNumber,
        hierarchy: { ...block.hierarchy },
        parts: [block.text],
        tokens: blockTokens,
      };
    } else {
      current.parts.push(block.text);
      current.pageEnd = Math.max(current.pageEnd, block.pageNumber);
      current.tokens += blockTokens;
      // Preserve earliest section/chapter heading on the chunk, update if previously null
      if (!current.hierarchy.chapter && block.hierarchy.chapter) {
        current.hierarchy.chapter = block.hierarchy.chapter;
      }
      if (!current.hierarchy.section && block.hierarchy.section) {
        current.hierarchy.section = block.hierarchy.section;
      }
      if (!current.hierarchy.parentHeading && block.hierarchy.parentHeading) {
        current.hierarchy.parentHeading = block.hierarchy.parentHeading;
      }
    }
  }
  flushCurrent();

  // Merge tiny trailing chunks (< minTokens/2) into previous chunk if within maxTokens
  const merged: typeof rawChunks = [];
  for (const ch of rawChunks) {
    if (
      merged.length > 0 &&
      ch.tokens < Math.floor(config.minTokens * 0.5) &&
      merged[merged.length - 1].tokens + ch.tokens <= config.maxTokens
    ) {
      const prev = merged[merged.length - 1];
      prev.parts.push(...ch.parts);
      prev.pageEnd = Math.max(prev.pageEnd, ch.pageEnd);
      prev.tokens += ch.tokens;
    } else {
      merged.push(ch);
    }
  }

  return merged.map((ch, idx) => {
    const content = ch.parts.join('\n\n').trim();
    const sectionHeading =
      [ch.hierarchy.chapter, ch.hierarchy.section, ch.hierarchy.subsection]
        .filter(Boolean)
        .join(' › ')
        .slice(0, 195) ||
      ch.hierarchy.parentHeading ||
      (documentTitle ? documentTitle.slice(0, 180) : null);

    return {
      chunkIndex: idx,
      pageNumber: ch.pageStart,
      pageStart: ch.pageStart,
      pageEnd: ch.pageEnd,
      parentHeading: ch.hierarchy.parentHeading,
      chapter: ch.hierarchy.chapter,
      section: ch.hierarchy.section,
      subsection: ch.hierarchy.subsection,
      clause: ch.hierarchy.clause,
      sectionHeading,
      content,
      contentHash: crypto.createHash('sha256').update(content).digest('hex'),
      tokenCount: estimateTokens(content),
      language: detectChunkLanguage(content),
    };
  });
}
