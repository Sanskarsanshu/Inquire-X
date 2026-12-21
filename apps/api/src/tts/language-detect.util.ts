import { LANGUAGE_ALIAS_MAP, SUPPORTED_TTS_LANGUAGES } from './tts.constants';

const MARATHI_HINT_RE =
  /ळ|(?:^|[\s,.;:!?।])(आहे|आहेत|नाही|तुम्ही|मला|माझ्या|त्यांना|करून|साठी|झाले|असेल)(?=$|[\s,.;:!?।])/;

const ROMAN_HINDI_TOKENS = new Set([
  'namaste', 'namaskar', 'hoon', 'aapko', 'aapka', 'aapke', 'nahi', 'nahin',
  'kya', 'kaise', 'kyun', 'mujhe', 'mera', 'meri', 'apne', 'apna', 'baare',
  'mein', 'sakta', 'sakte', 'sakti', 'chahiye', 'batao', 'bataiye', 'samjhao',
  'kanoon', 'kanooni', 'dastavez', 'shikayat', 'wapas', 'karun', 'karo', 'hain',
  'hota', 'hoti', 'raha', 'rahi', 'baatein', 'bhasha', 'toh', 'aur', 'lekin',
]);

/**
 * Normalizes a requested language code (e.g. "hi", "hi-IN", "kn-IN", "en") into
 * a supported Sarvam BCP-47 code, or returns null if unsupported.
 */
export function resolveSupportedLanguage(raw?: string | null): string | null {
  if (!raw) return null;
  const key = raw.trim().toLowerCase();
  if (!key || key === 'auto') return null;
  const mapped = LANGUAGE_ALIAS_MAP[key];
  if (!mapped) return null;
  return SUPPORTED_TTS_LANGUAGES.some((l) => l.code === mapped) ? mapped : null;
}

/**
 * Strips Markdown formatting noise (bold, headings, inline code fences) so TTS
 * reads clean natural prose WITHOUT translating or altering the language.
 */
export function sanitizeTextForTts(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/(^|\n)#{1,6}\s+/g, '$1')
    .replace(/(^|\n)\s*[-*•]\s+/g, '$1')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '$1')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Detects the dominant spoken language from Unicode script distribution.
 *
 * Mixed-language handling:
 * - Preserves original text untouched (never translates).
 * - If Indic script characters represent >= 20% of all alphabetic characters
 *   (accounting for English legal/technical terms like "FIR", "Section 420",
 *   "Supreme Court", "OTP", "PDF" embedded inside Hindi/Kannada sentences),
 *   the dominant Indic language is chosen instead of misclassifying as English.
 */
export function detectDominantLanguage(text: string, fallback = 'en-IN'): string {
  const counts: Record<string, number> = {
    'hi-IN': 0, // Devanagari (refined below for Marathi)
    'kn-IN': 0, // Kannada
    'ta-IN': 0, // Tamil
    'te-IN': 0, // Telugu
    'ml-IN': 0, // Malayalam
    'bn-IN': 0, // Bengali
    'gu-IN': 0, // Gujarati
    'pa-IN': 0, // Gurmukhi (Punjabi)
    'od-IN': 0, // Odia
    'en-IN': 0, // Latin
  };

  for (let i = 0; i < text.length; i++) {
    const cp = text.charCodeAt(i);
    if (cp >= 0x0900 && cp <= 0x097f) counts['hi-IN']++;
    else if (cp >= 0x0c80 && cp <= 0x0cff) counts['kn-IN']++;
    else if (cp >= 0x0b80 && cp <= 0x0bff) counts['ta-IN']++;
    else if (cp >= 0x0c00 && cp <= 0x0c7f) counts['te-IN']++;
    else if (cp >= 0x0d00 && cp <= 0x0d7f) counts['ml-IN']++;
    else if (cp >= 0x0980 && cp <= 0x09ff) counts['bn-IN']++;
    else if (cp >= 0x0a80 && cp <= 0x0aff) counts['gu-IN']++;
    else if (cp >= 0x0a00 && cp <= 0x0a7f) counts['pa-IN']++;
    else if (cp >= 0x0b00 && cp <= 0x0b7f) counts['od-IN']++;
    else if ((cp >= 0x41 && cp <= 0x5a) || (cp >= 0x61 && cp <= 0x7a)) counts['en-IN']++;
  }

  let bestIndicCode: string | null = null;
  let bestIndicCount = 0;
  let totalIndic = 0;

  for (const [code, count] of Object.entries(counts)) {
    if (code === 'en-IN') continue;
    totalIndic += count;
    if (count > bestIndicCount) {
      bestIndicCount = count;
      bestIndicCode = code;
    }
  }

  const totalAlpha = totalIndic + counts['en-IN'];
  if (totalAlpha === 0) {
    return resolveSupportedLanguage(fallback) ?? 'en-IN';
  }

  // Prefer the dominant Indic script whenever it is meaningfully present (>= 20% of letters)
  if (bestIndicCode && bestIndicCount >= 3 && bestIndicCount / totalAlpha >= 0.2) {
    if (bestIndicCode === 'hi-IN' && MARATHI_HINT_RE.test(text)) {
      return 'mr-IN';
    }
    return bestIndicCode;
  }

  if (counts['en-IN'] > 0) {
    // Catch Romanized Hindi / Hinglish text so Sarvam TTS pronounces it naturally in hi-IN
    const words = text.toLowerCase().match(/[a-z]+/g) ?? [];
    let hiHits = 0;
    for (const w of words) {
      if (ROMAN_HINDI_TOKENS.has(w)) hiHits++;
    }
    if (hiHits >= 3) return 'hi-IN';
    return 'en-IN';
  }
  return bestIndicCode ?? resolveSupportedLanguage(fallback) ?? 'en-IN';
}
