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
  Post,
  Res,
  ServiceUnavailableException,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { JwtCookieAuthGuard } from '../auth/auth.guards';
import {
  CODEC_MIME_MAP,
  SARVAM_DEFAULT_CODEC,
  SARVAM_DEFAULT_ENDPOINT,
  SARVAM_DEFAULT_MODEL,
  SARVAM_DEFAULT_SAMPLE_RATE,
  SARVAM_DEFAULT_TIMEOUT_MS,
  SARVAM_MAX_TEXT_LENGTH,
  SUPPORTED_TTS_LANGUAGES,
  VERIFIED_SARVAM_SPEAKERS,
} from './tts.constants';
import {
  detectDominantLanguage,
  resolveSupportedLanguage,
  sanitizeTextForTts,
} from './language-detect.util';
import { SpeakRequestDto } from './tts.dto';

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
const CACHE_MAX_TOTAL_BYTES = 30 * 1024 * 1024; // 30 MB
const CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes

@Injectable()
export class TtsService {
  private readonly logger = new Logger(TtsService.name);
  private readonly cache = new Map<string, CachedAudioEntry>();
  private cacheBytes = 0;

  private getApiKey(): string {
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
      if (err instanceof Error && err.name === 'AbortError') {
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

    if (!res.ok) {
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
}

@Module({
  controllers: [TtsController],
  providers: [TtsService],
  exports: [TtsService],
})
export class TtsModule {}
