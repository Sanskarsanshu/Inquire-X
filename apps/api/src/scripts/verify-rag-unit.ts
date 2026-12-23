/**
 * Deterministic unit tests for Legal-Aware Chunker, Query Understanding, and FTS Query Builder.
 */
import assert from 'node:assert/strict';
import { chunkLegalDocument, estimateTokens } from '../rag/legal-chunker.util';
import {
  analyzeLegalQuery,
  buildSafeTsQueryString,
  extractSectionIdentifiers,
} from '../rag/query-understanding.util';

// 1. Legal-aware hierarchical chunking preserves Chapters, Sections, Subsections, Tables, and Page Ranges
const legalSample = [
  {
    pageNumber: 1,
    text: [
      'CHAPTER II TENANCY',
      '',
      'SECTION 11 SECURITY DEPOSIT',
      '(1) The security deposit for residential premises shall not exceed two months rent.',
      '(2) The security deposit shall be refunded on vacant possession.',
      '',
      '| Tier | Limit | Appeal |',
      '| --- | --- | --- |',
      '| District | Rs 50 lakh | 45 days |',
      '| State | Rs 2 crore | 30 days |',
    ].join('\n'),
  },
  {
    pageNumber: 2,
    text: [
      'SECTION 21 EVICTION',
      '(1) Eviction requires Rent Court order on specified grounds.',
      'Proviso: Tenant shall receive written notice prior to filing.',
    ].join('\n'),
  },
];

const chunks = chunkLegalDocument(legalSample, 'Model Tenancy Act 2021', {
  targetTokens: 120,
  overlapTokens: 20,
  minTokens: 30,
  maxTokens: 220,
});

assert.ok(chunks.length >= 2, `Expected >=2 section-aware chunks, got ${chunks.length}`);
assert.equal(chunks[0].chapter, 'CHAPTER II TENANCY');
assert.equal(chunks[0].section, 'SECTION 11 SECURITY DEPOSIT');
assert.equal(chunks[0].pageStart, 1);
assert.ok(chunks[0].content.includes('| Tier | Limit | Appeal |'), 'Table header preserved');
assert.ok(chunks[0].contentHash.length === 64, 'SHA-256 content hash generated');
assert.ok(chunks.some((c) => c.section === 'SECTION 21 EVICTION' && c.pageStart === 2), 'Page 2 section preserved');

// 2. Oversized table preserves header row across splits
const bigTableRows = Array.from({ length: 45 }, (_, i) => `| Row ${i + 1} | Provision ${i + 100} | Penalty INR ${(i + 1) * 1000} |`);
const bigTable = ['| Item | Provision | Penalty |', '| --- | --- | --- |', ...bigTableRows].join('\n');
const tableChunks = chunkLegalDocument([{ pageNumber: 5, text: bigTable }], 'Fee Schedule', {
  targetTokens: 140,
  overlapTokens: 20,
  minTokens: 30,
  maxTokens: 180,
});
assert.ok(tableChunks.length >= 2, 'Large table split cleanly');
for (const tc of tableChunks) {
  assert.ok(tc.content.includes('| Item | Provision | Penalty |'), 'Every split table chunk retains header row');
  assert.equal(tc.pageStart, 5);
}

// 3. Query Understanding extracts Indian legal sections, Acts, Hindi/Hinglish, and safe FTS tsquery
const q1 = analyzeLegalQuery('What is punishment under Section 138 of the Negotiable Instruments Act in Delhi?', 'en');
assert.ok(q1.sectionRefs.some((s) => /138/.test(s)));
assert.ok(q1.actRefs.includes('Negotiable Instruments Act'));
assert.equal(q1.jurisdictionHint, 'Delhi');
assert.equal(q1.isAmbiguous, false);
const tsq1 = buildSafeTsQueryString(q1);
assert.ok(tsq1.includes('138') && tsq1.includes('negotiable'));

const qHi = analyzeLegalQuery('भारतीय अनुबंध अधिनियम की धारा 10 क्या कहती है?', 'hi');
assert.equal(qHi.language, 'hi');
assert.ok(qHi.sectionRefs.some((s) => s.includes('10')));
assert.ok(qHi.actRefs.includes('Indian Contract Act'));

const qAmb = analyzeLegalQuery('divorce help', 'en');
assert.equal(qAmb.isAmbiguous, true);

// 4. Generic structural words ("section", "act") must NOT pollute FTS query while exact section IDs remain extractable
const qTax = analyzeLegalQuery('What is Section 80C of the Income Tax Act 1961?', 'en');
const tsqTax = buildSafeTsQueryString(qTax);
assert.ok(tsqTax.includes('80c') && tsqTax.includes('income') && tsqTax.includes('tax'));
assert.ok(!tsqTax.split(' | ').includes('section'), 'Generic word "section" stripped from FTS lexemes');
assert.ok(!tsqTax.split(' | ').includes('act'), 'Generic word "act" stripped from FTS lexemes');
assert.deepEqual(extractSectionIdentifiers(qTax.sectionRefs), ['80c']);

const qFake = analyzeLegalQuery('Explain Section 999Z of the Model Tenancy Act 2021', 'en');
assert.deepEqual(extractSectionIdentifiers(qFake.sectionRefs), ['999z']);

assert.ok(estimateTokens('Section 138 Negotiable Instruments Act 1881') >= 5);

console.log('ALL RAG UNIT TESTS PASSED (Legal Chunker + Table Preservation + Query Understanding + FTS Builder)!');
