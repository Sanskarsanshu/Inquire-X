import crypto from 'node:crypto';
import {
  BadGatewayException,
  BadRequestException,
  Body,
  Controller,
  GatewayTimeoutException,
  Get,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  Module,
  Optional,
  Post,
  Res,
  ServiceUnavailableException,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { JwtCookieAuthGuard } from '../auth/auth.guards';
import { UploadMemoryGuardInterceptor } from '../common/upload-guard.util';
import { AiProviderConfigService } from '../ai-providers/ai-providers.module';
import { ApiUsageService } from '../telemetry/api-usage.module';
import {
  CODEC_MIME_MAP,
  SARVAM_DEFAULT_CODEC,
  SARVAM_DEFAULT_ENDPOINT,
  SARVAM_DEFAULT_MODEL,
  SARVAM_DEFAULT_SAMPLE_RATE,
  SARVAM_DEFAULT_TIMEOUT_MS,
  SARVAM_MAX_TEXT_LENGTH,
  SARVAM_STT_DEFAULT_ENDPOINT,
  SARVAM_STT_DEFAULT_MODEL,
  SARVAM_STT_FALLBACK_MODEL,
  SARVAM_STT_MAX_BYTES,
  SUPPORTED_TTS_LANGUAGES,
  VERIFIED_SARVAM_SPEAKERS,
} from './tts.constants';
import {
  detectDominantLanguage,
  resolveSupportedLanguage,
  sanitizeTextForTts,
} from './language-detect.util';
import { SpeakRequestDto } from './tts.dto';

export interface TranscribedSpeechResult {
  transcript: string;
  languageCode: string;
  language: 'en' | 'hi' | 'mixed';
  languageProbability: number | null;
  model: string;
}

const MIME_EXT_MAP: Record<string, string> = {
  'audio/webm': 'webm',
  'video/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/opus': 'opus',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/wave': 'wav',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/aac': 'aac',
  'audio/flac': 'flac',
};

interface CachedAudioEntry {
  buffer: Buffer;
  mimeType: string;
  language: string;
  model: string;
  speaker: string;
  createdAt: number;
}

export interface SynthesizedSpeechResult {
  buffer: Buffer;
  mimeType: string;
  language: string;
  model: string;
  speaker: string;
  cacheHit: boolean;
}

const CACHE_MAX_ENTRIES = 100;
const CACHE_MAX_TOTAL_BYTES = Math.max(
  2 * 1024 * 1024,
  Number(process.env.TTS_CACHE_MAX_BYTES || 30 * 1024 * 1024),
); // Default 30 MB (8 MB on Render Free)
const CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes

@Injectable()
export class TtsService {
  private readonly logger = new Logger(TtsService.name);
  private readonly cache = new Map<string, CachedAudioEntry>();
  private cacheBytes = 0;

  constructor(
    @Optional() private readonly apiUsage?: ApiUsageService,
    @Optional() private readonly aiProviders?: AiProviderConfigService,
  ) {}

  private getApiKey(): string {
    if (this.aiProviders) {
      return this.aiProviders.getActiveKey('SARVAM_AI');
    }
    return (process.env.SARVAM_API_KEY || '').trim();
  }

  private getEndpoint(): string {
    // Only read from server environment — never accept arbitrary URLs from clients
    const configured = (process.env.SARVAM_TTS_API_URL || '').trim();
    return configured || SARVAM_DEFAULT_ENDPOINT;
  }

  private getModel(): string {
    const raw = (process.env.SARVAM_TTS_MODEL || '').trim();
    return raw || SARVAM_DEFAULT_MODEL;
  }

  private getCodec(): string {
    const raw = (process.env.SARVAM_TTS_CODEC || SARVAM_DEFAULT_CODEC).trim().toLowerCase();
    return CODEC_MIME_MAP[raw] ? raw : SARVAM_DEFAULT_CODEC;
  }

  private getSampleRate(): number {
    const parsed = Number(process.env.SARVAM_TTS_SAMPLE_RATE || SARVAM_DEFAULT_SAMPLE_RATE);
    const allowed = [8000, 16000, 22050, 24000, 32000, 44100, 48000];
    return allowed.includes(parsed) ? parsed : SARVAM_DEFAULT_SAMPLE_RATE;
  }

  private getTimeoutMs(): number {
    const parsed = Number(process.env.SARVAM_TTS_TIMEOUT_MS || SARVAM_DEFAULT_TIMEOUT_MS);
    return Number.isFinite(parsed) && parsed >= 3000 && parsed <= 120_000
      ? parsed
      : SARVAM_DEFAULT_TIMEOUT_MS;
  }

  private getMaxTextLength(): number {
    const parsed = Number(process.env.SARVAM_TTS_MAX_TEXT_LENGTH || SARVAM_MAX_TEXT_LENGTH);
    return Number.isFinite(parsed) && parsed >= 50 && parsed <= SARVAM_MAX_TEXT_LENGTH
      ? Math.floor(parsed)
      : SARVAM_MAX_TEXT_LENGTH;
  }

  private getSpeakersForModel(model: string) {
    return VERIFIED_SARVAM_SPEAKERS.filter((s) => s.model === model);
  }

  private getDefaultSpeaker(model: string): string {
    const envSpeaker = (process.env.SARVAM_TTS_SPEAKER || '').trim();
    const valid = this.getSpeakersForModel(model);
    if (envSpeaker && (valid.length === 0 || valid.some((s) => s.id === envSpeaker))) {
      return envSpeaker;
    }
    if (model === 'bulbul:v4-flash') return 'simran_en_customer';
    if (model === 'bulbul:v3') return 'simran';
    return valid[0]?.id || 'simran_en_customer';
  }

  private getSttEndpoint(): string {
    const configured = (process.env.SARVAM_STT_API_URL || '').trim();
    return configured || SARVAM_STT_DEFAULT_ENDPOINT;
  }

  private getSttModel(): string {
    const configured = (process.env.SARVAM_STT_MODEL || '').trim();
    return configured || SARVAM_STT_DEFAULT_MODEL;
  }

  private normalizeAudioMime(rawMime?: string, originalName?: string): { mime: string; ext: string } {
    const baseMime = (rawMime || '').split(';')[0].trim().toLowerCase();
    if (baseMime && MIME_EXT_MAP[baseMime]) {
      // Normalize video/webm -> audio/webm for cleanest Sarvam STT parsing
      const normalized = baseMime === 'video/webm' ? 'audio/webm' : baseMime;
      return { mime: normalized, ext: MIME_EXT_MAP[baseMime] };
    }
    const ext = (originalName || '').split('.').pop()?.toLowerCase() || '';
    if (ext === 'wav') return { mime: 'audio/wav', ext: 'wav' };
    if (ext === 'mp3') return { mime: 'audio/mpeg', ext: 'mp3' };
    if (ext === 'ogg' || ext === 'opus') return { mime: 'audio/ogg', ext: 'ogg' };
    if (ext === 'm4a' || ext === 'mp4') return { mime: 'audio/mp4', ext: 'm4a' };
    if (ext === 'flac') return { mime: 'audio/flac', ext: 'flac' };
    if (ext === 'aac') return { mime: 'audio/aac', ext: 'aac' };
    return { mime: 'audio/webm', ext: 'webm' };
  }

  /**
   * Automatic Speech-to-Text with spoken language detection via Sarvam AI Saaras.
   * Always sends language_code="unknown" and mode="transcribe" so spoken English stays English
   * and spoken Hindi stays Devanagari Hindi without any manual language selection.
   */
  async transcribe(file: Express.Multer.File | undefined): Promise<TranscribedSpeechResult> {
    if (!file || !file.buffer || file.buffer.length < 128) {
      throw new BadRequestException({
        code: 'INVALID_AUDIO',
        message: 'Recorded audio file is missing or too short.',
      });
    }
    if (file.buffer.length > SARVAM_STT_MAX_BYTES) {
      throw new BadRequestException({
        code: 'AUDIO_TOO_LARGE',
        message: 'Audio recording exceeds the 10 MB limit.',
      });
    }

    const apiKey = this.getApiKey();
    if (!apiKey) {
      throw new ServiceUnavailableException({
        code: 'STT_NOT_CONFIGURED',
        message: 'Sarvam AI Speech-to-Text is not configured on the server (missing SARVAM_API_KEY).',
      });
    }

    const { mime, ext } = this.normalizeAudioMime(file.mimetype, file.originalname);
    const primaryModel = this.getSttModel();
    const modelsToTry =
      primaryModel === SARVAM_STT_FALLBACK_MODEL
        ? [primaryModel]
        : [primaryModel, SARVAM_STT_FALLBACK_MODEL];

    const callSarvamStt = async (model: string) => {
      const form = new FormData();
      const audioBytes = Uint8Array.from(file.buffer);
      const blob = new Blob([audioBytes], { type: mime });
      form.append('file', blob, `speech.${ext}`);
      form.append('model', model);
      form.append('mode', 'transcribe');
      form.append('language_code', 'unknown');

      const controller = new AbortController();
      const timeoutMs = this.getTimeoutMs();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        return await fetch(this.getSttEndpoint(), {
          method: 'POST',
          headers: {
            'api-subscription-key': apiKey,
          },
          body: form,
          signal: controller.signal,
        });
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          this.logger.warn(`Sarvam STT request timed out after ${timeoutMs}ms (model=${model})`);
          throw new GatewayTimeoutException({
            code: 'STT_PROVIDER_TIMEOUT',
            message: 'Speech recognition timed out. Please try speaking again.',
          });
        }
        this.logger.error(`Sarvam STT network error (model=${model})`);
        throw new BadGatewayException({
          code: 'STT_PROVIDER_UNREACHABLE',
          message: 'Unable to reach the speech recognition service right now.',
        });
      } finally {
        clearTimeout(timer);
      }
    };

    const sttStartMs = Date.now();
    let res: globalThis.Response | null = null;
    let usedModel = primaryModel;
    for (let i = 0; i < modelsToTry.length; i++) {
      usedModel = modelsToTry[i];
      res = await callSarvamStt(usedModel);
      if (res.ok) break;
      // Only fall back to secondary model if primary model ID is rejected (400/404/422)
      if ((res.status === 400 || res.status === 404 || res.status === 422) && i + 1 < modelsToTry.length) {
        this.logger.warn(`Sarvam STT model ${usedModel} returned HTTP ${res.status}; retrying with ${modelsToTry[i + 1]}`);
        continue;
      }
      break;
    }

    const sttLatencyMs = Date.now() - sttStartMs;
    if (!res || !res.ok) {
      const status = res?.status ?? 502;
      this.apiUsage?.record({
        provider: 'SARVAM_AI',
        service: 'stt',
        envKeyName: 'SARVAM_API_KEY',
        model: usedModel,
        statusCode: status,
        success: false,
        latencyMs: sttLatencyMs,
        inputUnits: file.buffer.length,
        unitType: 'bytes',
        errorCode: `HTTP_${status}`,
      });
      if (status === 401 || status === 402 || status === 403 || status === 429 || status >= 500) {
        this.aiProviders?.reportRuntimeError('SARVAM_AI', status);
      }
      this.logger.warn(`Sarvam STT returned HTTP ${status} (model=${usedModel})`);
      if (status === 401 || status === 403) {
        throw new BadGatewayException({
          code: 'STT_PROVIDER_AUTH_ERROR',
          message: 'Speech recognition authentication failed. Please check server configuration.',
        });
      }
      if (status === 429) {
        throw new HttpException(
          {
            code: 'STT_PROVIDER_RATE_LIMITED',
            message: 'Speech recognition is temporarily busy. Please try again in a moment.',
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      throw new BadGatewayException({
        code: 'STT_PROVIDER_ERROR',
        message: 'Speech recognition could not process that audio clip. Please try again.',
      });
    }

    let json: {
      transcript?: unknown;
      language_code?: unknown;
      language_probability?: unknown;
    };
    try {
      json = (await res.json()) as {
        transcript?: unknown;
        language_code?: unknown;
        language_probability?: unknown;
      };
    } catch {
      throw new BadGatewayException({
        code: 'STT_INVALID_RESPONSE',
        message: 'Received an unexpected response from the speech recognition service.',
      });
    }

    const transcript = typeof json.transcript === 'string' ? json.transcript.trim() : '';
    this.apiUsage?.record({
      provider: 'SARVAM_AI',
      service: 'stt',
      envKeyName: 'SARVAM_API_KEY',
      model: usedModel,
      statusCode: res.status,
      success: true,
      latencyMs: sttLatencyMs,
      inputUnits: file.buffer.length,
      outputUnits: transcript.length,
      unitType: 'bytes',
    });
    const rawLangCode = typeof json.language_code === 'string' ? json.language_code.trim() : '';
    const languageProbability =
      typeof json.language_probability === 'number' && Number.isFinite(json.language_probability)
        ? json.language_probability
        : null;

    if (!transcript) {
      return {
        transcript: '',
        languageCode: resolveSupportedLanguage(rawLangCode) || 'en-IN',
        language: 'en',
        languageProbability,
        model: usedModel,
      };
    }

    const devChars = (transcript.match(/[\u0900-\u097F]/g) ?? []).length;
    const latChars = (transcript.match(/[A-Za-z]/g) ?? []).length;
    const lowerCode = rawLangCode.toLowerCase();

    let languageCode = resolveSupportedLanguage(rawLangCode) || detectDominantLanguage(transcript, 'en-IN');
    let language: 'en' | 'hi' | 'mixed' = 'en';

    if (lowerCode.startsWith('en')) {
      // Sarvam acoustic language ID detected spoken English
      if (devChars >= 3 && devChars >= latChars * 0.4) {
        language = 'mixed';
        languageCode = 'hi-IN';
      } else {
        language = 'en';
        languageCode = 'en-IN';
      }
    } else if (lowerCode.startsWith('hi')) {
      // Sarvam acoustic language ID detected spoken Hindi / Hinglish
      language = devChars > 0 && latChars > devChars * 2.2 ? 'mixed' : 'hi';
      languageCode = 'hi-IN';
    } else if (devChars >= 3) {
      language = latChars > devChars * 2.2 ? 'mixed' : 'hi';
      languageCode = 'hi-IN';
    } else {
      const detected = detectDominantLanguage(transcript, languageCode);
      languageCode = detected;
      language = detected === 'hi-IN' ? 'hi' : 'en';
    }

    return {
      transcript,
      languageCode,
      language,
      languageProbability,
      model: usedModel,
    };
  }

  getPublicConfig() {
    const model = this.getModel();
    const speakers = this.getSpeakersForModel(model);
    return {
      configured: Boolean(this.getApiKey()),
      provider: 'sarvam',
      model,
      defaultLanguage: 'en-IN',
      defaultSpeaker: this.getDefaultSpeaker(model),
      maxTextLength: this.getMaxTextLength(),
      languages: SUPPORTED_TTS_LANGUAGES,
      speakers,
    };
  }

  private readCache(key: string): CachedAudioEntry | null {
    const entry = this.cache.get(key);
    if (!entry) return null;
    if (Date.now() - entry.createdAt > CACHE_TTL_MS) {
      this.cache.delete(key);
      this.cacheBytes -= entry.buffer.length;
      return null;
    }
    // Refresh LRU recency
    this.cache.delete(key);
    this.cache.set(key, entry);
    return entry;
  }

  private writeCache(key: string, entry: CachedAudioEntry) {
    if (entry.buffer.length > CACHE_MAX_TOTAL_BYTES / 4) return;
    if (this.cache.has(key)) {
      const old = this.cache.get(key)!;
      this.cacheBytes -= old.buffer.length;
      this.cache.delete(key);
    }
    while (
      this.cache.size >= CACHE_MAX_ENTRIES ||
      this.cacheBytes + entry.buffer.length > CACHE_MAX_TOTAL_BYTES
    ) {
      const oldestKey = this.cache.keys().next().value;
      if (!oldestKey) break;
      const oldest = this.cache.get(oldestKey);
      if (oldest) this.cacheBytes -= oldest.buffer.length;
      this.cache.delete(oldestKey);
    }
    this.cache.set(key, entry);
    this.cacheBytes += entry.buffer.length;
  }

  async synthesize(dto: SpeakRequestDto): Promise<SynthesizedSpeechResult> {
    const cleaned = sanitizeTextForTts(dto.text || '');
    if (!cleaned) {
      throw new BadRequestException({
        code: 'INVALID_TEXT',
        message: 'Text to synthesize cannot be empty.',
      });
    }

    const maxLen = this.getMaxTextLength();
    if (cleaned.length > maxLen) {
      throw new BadRequestException({
        code: 'TEXT_TOO_LONG',
        message: `Text exceeds maximum allowed length of ${maxLen} characters.`,
      });
    }

    // Validate language (or auto-detect when omitted / "auto")
    let language: string;
    if (dto.language && dto.language.trim().toLowerCase() !== 'auto') {
      const resolved = resolveSupportedLanguage(dto.language);
      if (!resolved) {
        throw new BadRequestException({
          code: 'UNSUPPORTED_LANGUAGE',
          message: `Unsupported TTS language "${dto.language}". Supported codes: ${SUPPORTED_TTS_LANGUAGES.map((l) => l.code).join(', ')}.`,
        });
      }
      language = resolved;
    } else {
      language = detectDominantLanguage(cleaned, 'en-IN');
    }

    const model = this.getModel();
    const modelSpeakers = this.getSpeakersForModel(model);
    let speaker = this.getDefaultSpeaker(model);
    if (dto.speaker && dto.speaker.trim()) {
      const reqSpeaker = dto.speaker.trim();
      if (modelSpeakers.length > 0 && !modelSpeakers.some((s) => s.id === reqSpeaker)) {
        throw new BadRequestException({
          code: 'UNSUPPORTED_SPEAKER',
          message: `Voice "${reqSpeaker}" is not compatible with model "${model}".`,
        });
      }
      speaker = reqSpeaker;
    }

    const pace =
      typeof dto.pace === 'number' && Number.isFinite(dto.pace)
        ? Math.min(2.0, Math.max(0.5, Number(dto.pace.toFixed(2))))
        : 1.0;

    const codec = this.getCodec();
    const sampleRate = this.getSampleRate();
    const mimeType = CODEC_MIME_MAP[codec] || 'audio/mpeg';

    // Check API key before hitting provider (return 503 if unconfigured)
    const apiKey = this.getApiKey();
    if (!apiKey) {
      throw new ServiceUnavailableException({
        code: 'TTS_NOT_CONFIGURED',
        message:
          'Sarvam AI Text-to-Speech is not configured on the server (missing SARVAM_API_KEY).',
      });
    }

    const cacheKey = crypto
      .createHash('sha256')
      .update(`${model}|${language}|${speaker}|${pace}|${codec}|${sampleRate}|${cleaned}`)
      .digest('hex');

    const cached = this.readCache(cacheKey);
    if (cached) {
      this.apiUsage?.record({
        provider: 'SARVAM_AI',
        service: 'tts',
        envKeyName: 'SARVAM_API_KEY',
        model: cached.model,
        statusCode: 200,
        success: true,
        cacheHit: true,
        latencyMs: 1,
        inputUnits: cleaned.length,
        outputUnits: cached.buffer.length,
        unitType: 'chars',
      });
      return {
        buffer: cached.buffer,
        mimeType: cached.mimeType,
        language: cached.language,
        model: cached.model,
        speaker: cached.speaker,
        cacheHit: true,
      };
    }

    // Official Sarvam AI POST /text-to-speech payload (verified against docs.sarvam.ai)
    const payload = {
      text: cleaned,
      language_code: language,
      model,
      speaker,
      pace,
      speech_sample_rate: sampleRate,
      output_audio_codec: codec,
    };

    const ttsStartMs = Date.now();
    const controller = new AbortController();
    const timeoutMs = this.getTimeoutMs();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    let res: globalThis.Response;
    try {
      res = await fetch(this.getEndpoint(), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'api-subscription-key': apiKey,
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
    } catch (err) {
      clearTimeout(timer);
      const isAbort = err instanceof Error && err.name === 'AbortError';
      this.apiUsage?.record({
        provider: 'SARVAM_AI',
        service: 'tts',
        envKeyName: 'SARVAM_API_KEY',
        model,
        statusCode: isAbort ? 504 : 502,
        success: false,
        latencyMs: Date.now() - ttsStartMs,
        inputUnits: cleaned.length,
        unitType: 'chars',
        errorCode: isAbort ? 'TTS_PROVIDER_TIMEOUT' : 'TTS_PROVIDER_UNREACHABLE',
      });
      if (isAbort) {
        this.logger.warn(`Sarvam TTS request timed out after ${timeoutMs}ms (lang=${language})`);
        throw new GatewayTimeoutException({
          code: 'TTS_PROVIDER_TIMEOUT',
          message: 'Speech generation timed out. Please try again.',
        });
      }
      this.logger.error(`Sarvam TTS network error (lang=${language})`);
      throw new BadGatewayException({
        code: 'TTS_PROVIDER_UNREACHABLE',
        message: 'Unable to reach the speech generation service. Please try again later.',
      });
    } finally {
      clearTimeout(timer);
    }

    const ttsLatencyMs = Date.now() - ttsStartMs;
    if (!res.ok) {
      this.apiUsage?.record({
        provider: 'SARVAM_AI',
        service: 'tts',
        envKeyName: 'SARVAM_API_KEY',
        model,
        statusCode: res.status,
        success: false,
        latencyMs: ttsLatencyMs,
        inputUnits: cleaned.length,
        unitType: 'chars',
        errorCode: `HTTP_${res.status}`,
      });
      if (
        res.status === 401 ||
        res.status === 402 ||
        res.status === 403 ||
        res.status === 429 ||
        res.status >= 500
      ) {
        this.aiProviders?.reportRuntimeError('SARVAM_AI', res.status);
      }
      this.logger.warn(`Sarvam TTS returned HTTP ${res.status} (lang=${language}, model=${model})`);
      if (res.status === 401 || res.status === 403) {
        throw new BadGatewayException({
          code: 'TTS_PROVIDER_AUTH_ERROR',
          message: 'Speech service authentication failed. Please check server configuration.',
        });
      }
      if (res.status === 429) {
        throw new HttpException(
          {
            code: 'TTS_PROVIDER_RATE_LIMITED',
            message: 'Speech service is temporarily busy. Please wait a moment and retry.',
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      if (res.status === 400 || res.status === 422) {
        throw new BadRequestException({
          code: 'TTS_PROVIDER_REJECTED',
          message: 'Speech service could not synthesize this text or language combination.',
        });
      }
      throw new BadGatewayException({
        code: 'TTS_PROVIDER_ERROR',
        message: 'Speech generation service encountered an error. Please try again.',
      });
    }

    let json: { request_id?: string; audios?: unknown };
    try {
      json = (await res.json()) as { request_id?: string; audios?: unknown };
    } catch {
      throw new BadGatewayException({
        code: 'TTS_INVALID_RESPONSE',
        message: 'Received an unexpected response from the speech service.',
      });
    }

    const firstAudio =
      Array.isArray(json.audios) && typeof json.audios[0] === 'string'
        ? json.audios[0].trim()
        : '';

    if (!firstAudio) {
      throw new BadGatewayException({
        code: 'TTS_EMPTY_AUDIO',
        message: 'Speech service did not return playable audio.',
      });
    }

    // Strip optional data URI prefix if present, then decode base64 safely
    const base64Clean = firstAudio.includes(',') ? firstAudio.split(',').pop() || '' : firstAudio;
    const buffer = Buffer.from(base64Clean, 'base64');
    if (buffer.length < 32) {
      throw new BadGatewayException({
        code: 'TTS_INVALID_AUDIO',
        message: 'Generated audio payload was invalid or truncated.',
      });
    }

    this.writeCache(cacheKey, {
      buffer,
      mimeType,
      language,
      model,
      speaker,
      createdAt: Date.now(),
    });

    this.apiUsage?.record({
      provider: 'SARVAM_AI',
      service: 'tts',
      envKeyName: 'SARVAM_API_KEY',
      model,
      statusCode: res.status,
      success: true,
      cacheHit: false,
      latencyMs: ttsLatencyMs,
      inputUnits: cleaned.length,
      outputUnits: buffer.length,
      unitType: 'chars',
    });

    return {
      buffer,
      mimeType,
      language,
      model,
      speaker,
      cacheHit: false,
    };
  }
}

@Controller('tts')
@UseGuards(JwtCookieAuthGuard)
export class TtsController {
  constructor(private readonly tts: TtsService) {}

  @Get('config')
  config() {
    return {
      success: true,
      data: this.tts.getPublicConfig(),
    };
  }

  @Post('speak')
  @Throttle({ default: { ttl: 60_000, limit: 25 } })
  async speak(@Body() dto: SpeakRequestDto, @Res() res: Response) {
    const audio = await this.tts.synthesize(dto);
    res.setHeader('Content-Type', audio.mimeType);
    res.setHeader('Content-Length', String(audio.buffer.length));
    res.setHeader('X-TTS-Language', audio.language);
    res.setHeader('X-TTS-Model', audio.model);
    res.setHeader('X-TTS-Speaker', audio.speaker);
    res.setHeader('X-TTS-Cache', audio.cacheHit ? 'HIT' : 'MISS');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=1800');
    res.status(200).send(audio.buffer);
  }

  @Post('transcribe')
  @Throttle({ default: { ttl: 60_000, limit: 35 } })
  @UseInterceptors(
    UploadMemoryGuardInterceptor,
    FileInterceptor('file', {
      limits: { fileSize: SARVAM_STT_MAX_BYTES },
    }),
  )
  async transcribe(@UploadedFile() file: Express.Multer.File) {
    const data = await this.tts.transcribe(file);
    return {
      success: true,
      data,
    };
  }
}

@Module({
  controllers: [TtsController],
  providers: [TtsService],
  exports: [TtsService],
})
export class TtsModule {}
