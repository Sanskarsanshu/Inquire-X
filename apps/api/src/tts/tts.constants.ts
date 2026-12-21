export interface SupportedTtsLanguage {
  code: string;
  shortCode: string;
  label: string;
  nativeLabel: string;
  primary: boolean;
}

export interface VerifiedTtsSpeaker {
  id: string;
  label: string;
  gender: 'female' | 'male';
  style: string;
  model: 'bulbul:v4-flash' | 'bulbul:v3';
}

export const SARVAM_DEFAULT_ENDPOINT = 'https://api.sarvam.ai/text-to-speech';
export const SARVAM_DEFAULT_MODEL = 'bulbul:v4-flash';
export const SARVAM_STT_DEFAULT_ENDPOINT = 'https://api.sarvam.ai/speech-to-text';
export const SARVAM_STT_DEFAULT_MODEL = 'saaras:v4';
export const SARVAM_STT_FALLBACK_MODEL = 'saaras:v3';
export const SARVAM_STT_MAX_BYTES = 10 * 1024 * 1024; // 10 MB
export const SARVAM_MAX_TEXT_LENGTH = 2500;
export const SARVAM_DEFAULT_TIMEOUT_MS = 25_000;
export const SARVAM_DEFAULT_SAMPLE_RATE = 22050;
export const SARVAM_DEFAULT_CODEC = 'mp3' as const;

/**
 * Officially supported Sarvam AI Bulbul BCP-47 language codes.
 * Primary launch languages: en-IN, hi-IN, kn-IN.
 * Extensible across all 11 official Sarvam languages.
 */
export const SUPPORTED_TTS_LANGUAGES: readonly SupportedTtsLanguage[] = [
  { code: 'en-IN', shortCode: 'en', label: 'English (India)', nativeLabel: 'English', primary: true },
  { code: 'hi-IN', shortCode: 'hi', label: 'Hindi', nativeLabel: 'हिन्दी', primary: true },
  { code: 'kn-IN', shortCode: 'kn', label: 'Kannada', nativeLabel: 'ಕನ್ನಡ', primary: true },
  { code: 'ta-IN', shortCode: 'ta', label: 'Tamil', nativeLabel: 'தமிழ்', primary: false },
  { code: 'te-IN', shortCode: 'te', label: 'Telugu', nativeLabel: 'తెలుగు', primary: false },
  { code: 'ml-IN', shortCode: 'ml', label: 'Malayalam', nativeLabel: 'മലയാളം', primary: false },
  { code: 'bn-IN', shortCode: 'bn', label: 'Bengali', nativeLabel: 'বাংলা', primary: false },
  { code: 'mr-IN', shortCode: 'mr', label: 'Marathi', nativeLabel: 'मराठी', primary: false },
  { code: 'gu-IN', shortCode: 'gu', label: 'Gujarati', nativeLabel: 'ગુજરાતી', primary: false },
  { code: 'pa-IN', shortCode: 'pa', label: 'Punjabi', nativeLabel: 'ਪੰਜਾਬੀ', primary: false },
  { code: 'od-IN', shortCode: 'or', label: 'Odia', nativeLabel: 'ଓଡ଼ିଆ', primary: false },
];

export const LANGUAGE_ALIAS_MAP: Record<string, string> = {
  en: 'en-IN',
  'en-in': 'en-IN',
  'en-us': 'en-IN',
  'en-gb': 'en-IN',
  hi: 'hi-IN',
  'hi-in': 'hi-IN',
  kn: 'kn-IN',
  'kn-in': 'kn-IN',
  ta: 'ta-IN',
  'ta-in': 'ta-IN',
  te: 'te-IN',
  'te-in': 'te-IN',
  ml: 'ml-IN',
  'ml-in': 'ml-IN',
  bn: 'bn-IN',
  'bn-in': 'bn-IN',
  mr: 'mr-IN',
  'mr-in': 'mr-IN',
  gu: 'gu-IN',
  'gu-in': 'gu-IN',
  pa: 'pa-IN',
  'pa-in': 'pa-IN',
  or: 'od-IN',
  od: 'od-IN',
  'or-in': 'od-IN',
  'od-in': 'od-IN',
};

/**
 * Verified Sarvam AI speaker IDs strictly grouped by model family.
 * Note: bulbul:v4-flash requires persona IDs (<name>_<lang>_<style>) whereas
 * bulbul:v3 uses flat speaker names. Mixing them causes HTTP 400 from Sarvam.
 */
export const VERIFIED_SARVAM_SPEAKERS: readonly VerifiedTtsSpeaker[] = [
  // bulbul:v4-flash personas (verified from docs.sarvam.ai)
  {
    id: 'simran_en_customer',
    label: 'Simran (Assistant)',
    gender: 'female',
    style: 'Clear, calm support voice',
    model: 'bulbul:v4-flash',
  },
  {
    id: 'shubh_hi_customer',
    label: 'Shubh (Assistant)',
    gender: 'male',
    style: 'Warm, conversational voice',
    model: 'bulbul:v4-flash',
  },
  {
    id: 'kavya_hi_conversational',
    label: 'Kavya (Conversational)',
    gender: 'female',
    style: 'Natural conversational tone',
    model: 'bulbul:v4-flash',
  },
  {
    id: 'ishita_hi_devotional',
    label: 'Ishita (Calm & Expressive)',
    gender: 'female',
    style: 'Gentle, serene narration voice',
    model: 'bulbul:v4-flash',
  },
  {
    id: 'aditya_hi_conversational',
    label: 'Aditya (Conversational)',
    gender: 'male',
    style: 'Steady, clear tone',
    model: 'bulbul:v4-flash',
  },
  {
    id: 'shubh_enhi_ads',
    label: 'Shubh (Default v4)',
    gender: 'male',
    style: 'Sarvam v4-flash default voice',
    model: 'bulbul:v4-flash',
  },
  // bulbul:v3 speakers (for deployments configured with SARVAM_TTS_MODEL=bulbul:v3)
  {
    id: 'simran',
    label: 'Simran',
    gender: 'female',
    style: 'Natural female voice (v3)',
    model: 'bulbul:v3',
  },
  {
    id: 'shubh',
    label: 'Shubh',
    gender: 'male',
    style: 'Default male voice (v3)',
    model: 'bulbul:v3',
  },
  {
    id: 'priya',
    label: 'Priya',
    gender: 'female',
    style: 'Clear female voice (v3)',
    model: 'bulbul:v3',
  },
  {
    id: 'aditya',
    label: 'Aditya',
    gender: 'male',
    style: 'Clear male voice (v3)',
    model: 'bulbul:v3',
  },
];

export const CODEC_MIME_MAP: Record<string, string> = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  opus: 'audio/ogg; codecs=opus',
  flac: 'audio/flac',
  aac: 'audio/aac',
};
