import crypto from 'node:crypto';
import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  forwardRef,
  Get,
  Global,
  HttpCode,
  HttpStatus,
  Injectable,
  Logger,
  Module,
  NotFoundException,
  OnModuleInit,
  Param,
  Post,
  Req,
  ServiceUnavailableException,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import { AuditService } from '../audit/audit.module';
import {
  type AuthenticatedRequest,
  JwtCookieAuthGuard,
  RbacGuard,
  RequireRoles,
} from '../auth/auth.guards';
import { AuthModule } from '../auth/auth.module';
import {
  decryptSecret,
  sha256Hex,
  timingSafeEqualStr,
  verifyPassword,
  verifyTotpCode,
} from '../common/crypto.util';
import { PrismaService } from '../prisma/prisma.module';
import { ApiUsageService } from '../telemetry/api-usage.module';
import {
  SARVAM_DEFAULT_ENDPOINT,
  SARVAM_DEFAULT_MODEL,
} from '../tts/tts.constants';

export type ManagedAiProviderId = 'SARVAM_AI';

export type ProviderErrorCategory =
  | 'AUTH_FAILED'
  | 'INSUFFICIENT_CREDITS'
  | 'RATE_LIMITED'
  | 'PROVIDER_DOWN'
  | 'NETWORK_ERROR'
  | 'BAD_REQUEST'
  | 'UNKNOWN_ERROR';

interface ProviderRegistryMeta {
  id: ManagedAiProviderId;
  displayName: string;
  description: string;
  envFallbackKey: string;
  services: string[];
}

const PROVIDER_REGISTRY: Record<ManagedAiProviderId, ProviderRegistryMeta> = {
  SARVAM_AI: {
    id: 'SARVAM_AI',
    displayName: 'Sarvam AI (Voice & LLM)',
    description:
      'Powers multilingual Indian Text-to-Speech (Bulbul v4 Flash), automatic EN/HI Speech-to-Text (Saaras v4), legal chat completions (Sarvam-105B), and Mayura translation.',
    envFallbackKey: 'SARVAM_API_KEY',
    services: ['TTS (bulbul:v4-flash)', 'LLM (sarvam-105b-conversations)', 'STT (saaras:v4)'],
  },
};

const SARVAM_OFFICIAL_CHAT_URL = 'https://api.sarvam.ai/v1/chat/completions';
const SARVAM_OFFICIAL_TTS_URL = SARVAM_DEFAULT_ENDPOINT; // https://api.sarvam.ai/text-to-speech
const VALIDATION_TOKEN_TTL_MS = 5 * 60 * 1000;
const ENCRYPTION_VERSION = 'aes-256-gcm-v1';

interface PendingValidationEntry {
  token: string;
  adminUserId: string;
  provider: ManagedAiProviderId;
  keySha256: string;
  ttsAvailable: boolean;
  llmAvailable: boolean;
  sttAvailable: boolean;
  summary: string;
  expiresAt: number;
}

interface RuntimeCredentialCacheEntry {
  managedInDb: boolean;
  isEnabled: boolean;
  plainKey: string | null;
  maskedKey: string | null;
  version: number | null;
  activeVersionId: string | null;
}

export interface ProviderValidationResult {
  valid: boolean;
  provider: ManagedAiProviderId;
  maskedKey: string;
  ttsAvailable: boolean;
  llmAvailable: boolean;
  sttAvailable: boolean;
  ttsLatencyMs: number;
  llmLatencyMs: number;
  errorCategory: ProviderErrorCategory | null;
  message: string;
  validationToken: string | null;
  expiresInSeconds: number | null;
}

/* ── DTOs (strictly whitelisted by global ValidationPipe) ──────────────── */
class ValidateProviderKeyDto {
  @IsString()
  @MinLength(10)
  @MaxLength(512)
  apiKey!: string;
}

class ActivateProviderKeyDto {
  @IsString()
  @MinLength(10)
  @MaxLength(512)
  apiKey!: string;

  @IsString()
  @MinLength(24)
  @MaxLength(200)
  validationToken!: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  adminPassword?: string;

  @IsOptional()
  @IsString()
  @MaxLength(12)
  totpCode?: string;
}

class AdminReauthDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  adminPassword?: string;

  @IsOptional()
  @IsString()
  @MaxLength(12)
  totpCode?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string;
}

class RollbackProviderKeyDto extends AdminReauthDto {
  @IsUUID()
  targetVersionId!: string;
}

/* ── Security & Encryption Utilities ───────────────────────────────────── */
function maskApiKey(raw: string | null | undefined): string | null {
  const clean = (raw || '').trim();
  if (!clean) return null;
  if (clean.length <= 10) return '••••••••';
  return `${clean.slice(0, 6)}••••••${clean.slice(-4)}`;
}

/**
 * Strictly validates an untrusted API key string:
 * - Only printable ASCII non-whitespace characters (0x21..0x7E)
 * - 10..512 chars
 * - Blocks control chars, URLs/schemes (SSRF defense), HTML/script tags, SQL/shell metachars
 */
function assertSafeApiKeyInput(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new BadRequestException({
      code: 'INVALID_API_KEY_FORMAT',
      message: 'API key must be a valid string.',
    });
  }
  if (raw.length > 512) {
    throw new BadRequestException({
      code: 'API_KEY_TOO_LONG',
      message: 'API key exceeds the maximum allowed length of 512 characters.',
    });
  }
  if (/[\x00-\x1F\x7F]/.test(raw)) {
    throw new BadRequestException({
      code: 'INVALID_API_KEY_CHARACTERS',
      message: 'API key contains disallowed control characters.',
    });
  }
  const trimmed = raw.trim();
  if (trimmed.length < 10) {
    throw new BadRequestException({
      code: 'API_KEY_TOO_SHORT',
      message: 'API key is too short to be valid.',
    });
  }
  if (/\s/.test(trimmed)) {
    throw new BadRequestException({
      code: 'INVALID_API_KEY_CHARACTERS',
      message: 'API key must not contain spaces or line breaks.',
    });
  }
  if (/^(https?|ftp|file|ws|wss|javascript|data):/i.test(trimmed) || trimmed.includes('://')) {
    throw new BadRequestException({
      code: 'URLS_NOT_ALLOWED',
      message: 'URLs are not accepted in the API key field. Only provider API keys are allowed.',
    });
  }
  if (/[<>'"`;$|\\]/.test(trimmed) || !/^[\x21-\x7E]+$/.test(trimmed)) {
    throw new BadRequestException({
      code: 'INVALID_API_KEY_CHARACTERS',
      message: 'API key contains invalid characters.',
    });
  }
  return trimmed;
}

function classifyHttpFailure(status: number | null): {
  category: ProviderErrorCategory;
  message: string;
} {
  if (status === 401 || status === 403) {
    return {
      category: 'AUTH_FAILED',
      message: 'Provider rejected the API key (HTTP 401/403). Please verify the key is correct and active.',
    };
  }
  if (status === 402) {
    return {
      category: 'INSUFFICIENT_CREDITS',
      message: 'Provider reported insufficient credits (HTTP 402). Top up credits or use a funded API key.',
    };
  }
  if (status === 429) {
    return {
      category: 'RATE_LIMITED',
      message: 'Provider rate limit exceeded (HTTP 429). Wait briefly and try again.',
    };
  }
  if (status !== null && status >= 500) {
    return {
      category: 'PROVIDER_DOWN',
      message: `Provider service is currently experiencing an outage (HTTP ${status}).`,
    };
  }
  if (status === 400 || status === 422) {
    return {
      category: 'BAD_REQUEST',
      message: `Provider rejected the validation request (HTTP ${status}).`,
    };
  }
  return {
    category: 'NETWORK_ERROR',
    message: 'Unable to reach the provider API (network timeout or connection error).',
  };
}

function encryptProviderSecret(plain: string, hexKey: string): {
  encryptedSecret: string;
  ivHex: string;
  authTagHex: string;
} {
  const key = Buffer.from(hexKey, 'hex');
  if (key.length !== 32) {
    throw new ServiceUnavailableException({
      code: 'ENCRYPTION_KEY_MISCONFIGURED',
      message:
        'AI_CREDENTIALS_ENCRYPTION_KEY must be a 64-character hex string (32 bytes) provided outside the database.',
    });
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    encryptedSecret: enc.toString('hex'),
    ivHex: iv.toString('hex'),
    authTagHex: tag.toString('hex'),
  };
}

function decryptProviderSecret(
  encryptedSecret: string,
  ivHex: string,
  authTagHex: string,
  hexKey: string,
): string {
  const key = Buffer.from(hexKey, 'hex');
  if (key.length !== 32) {
    throw new Error('Invalid AI_CREDENTIALS_ENCRYPTION_KEY length');
  }
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(authTagHex, 'hex'));
  const dec = Buffer.concat([
    decipher.update(Buffer.from(encryptedSecret, 'hex')),
    decipher.final(),
  ]);
  return dec.toString('utf8');
}

/* ── Centralized Runtime Configuration Manager ────────────────────────── */
@Injectable()
export class AiProviderConfigService implements OnModuleInit {
  private readonly logger = new Logger(AiProviderConfigService.name);
  private readonly runtimeCache = new Map<ManagedAiProviderId, RuntimeCredentialCacheEntry>();
  private readonly pendingValidations = new Map<string, PendingValidationEntry>();
  private readonly lastRuntimeErrorWrite = new Map<string, number>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly apiUsage: ApiUsageService,
  ) {}

  async onModuleInit() {
    await this.refreshAllRuntimeCache().catch((err) => {
      this.logger.warn(
        `Initial AI provider cache load skipped: ${err instanceof Error ? err.message : 'unknown'}`,
      );
    });
  }

  private getMasterEncryptionKey(): string {
    const dedicated = (process.env.AI_CREDENTIALS_ENCRYPTION_KEY || '').trim();
    if (/^[0-9a-fA-F]{64}$/.test(dedicated)) return dedicated;
    throw new ServiceUnavailableException({
      code: 'ENCRYPTION_KEY_MISSING',
      message:
        'AI_CREDENTIALS_ENCRYPTION_KEY (64-hex-char 32-byte key) must be configured in the server environment or KMS before managing provider keys.',
    });
  }

  private resolveProviderMeta(raw: string): ProviderRegistryMeta {
    const normalized = (raw || '').trim().toUpperCase() as ManagedAiProviderId;
    const meta = PROVIDER_REGISTRY[normalized];
    if (!meta) {
      throw new BadRequestException({
        code: 'UNSUPPORTED_AI_PROVIDER',
        message: `Unsupported AI provider "${raw}". Supported: ${Object.keys(PROVIDER_REGISTRY).join(', ')}.`,
      });
    }
    return meta;
  }

  /**
   * Loads active encrypted credentials from PostgreSQL into the process memory cache.
   * Called on startup and atomically after every activation, deactivation, or rollback.
   */
  async refreshProviderCache(provider: ManagedAiProviderId): Promise<void> {
    const cfg = await this.prisma.aiProviderConfig.findUnique({
      where: { provider },
      include: {
        versions: {
          where: { isActive: true },
          take: 1,
        },
      },
    });

    if (!cfg) {
      this.runtimeCache.delete(provider);
      return;
    }

    const activeVer = cfg.versions[0] ?? null;
    if (!cfg.isEnabled || !activeVer) {
      this.runtimeCache.set(provider, {
        managedInDb: true,
        isEnabled: false,
        plainKey: null,
        maskedKey: activeVer?.maskedKey ?? null,
        version: activeVer?.version ?? null,
        activeVersionId: activeVer?.id ?? null,
      });
      return;
    }

    try {
      const masterKey = this.getMasterEncryptionKey();
      const plainKey = decryptProviderSecret(
        activeVer.encryptedSecret,
        activeVer.ivHex,
        activeVer.authTagHex,
        masterKey,
      );
      this.runtimeCache.set(provider, {
        managedInDb: true,
        isEnabled: true,
        plainKey,
        maskedKey: activeVer.maskedKey,
        version: activeVer.version,
        activeVersionId: activeVer.id,
      });
    } catch (err) {
      this.logger.error(
        `Failed to decrypt active credential for ${provider}: ${err instanceof Error ? err.message : 'decrypt error'}`,
      );
      this.runtimeCache.set(provider, {
        managedInDb: true,
        isEnabled: false,
        plainKey: null,
        maskedKey: activeVer.maskedKey,
        version: activeVer.version,
        activeVersionId: activeVer.id,
      });
    }
  }

  async refreshAllRuntimeCache(): Promise<void> {
    for (const id of Object.keys(PROVIDER_REGISTRY) as ManagedAiProviderId[]) {
      await this.refreshProviderCache(id);
    }
  }

  /**
   * Centralized runtime key retrieval used by TtsService, RagService, and ApiUsageService.
   * - If managed in DB and explicitly deactivated -> returns '' (never silently falls back to .env).
   * - If managed in DB and active -> returns decrypted runtime key immediately (zero restart).
   * - If not yet managed in DB -> falls back to server environment variable dynamically.
   */
  getActiveKey(provider: ManagedAiProviderId): string {
    const cached = this.runtimeCache.get(provider);
    if (cached?.managedInDb) {
      return cached.isEnabled && cached.plainKey ? cached.plainKey : '';
    }
    const meta = PROVIDER_REGISTRY[provider];
    return (process.env[meta.envFallbackKey] || '').trim();
  }

  getActiveSource(provider: ManagedAiProviderId): {
    source: 'VAULT_DB' | 'ENV_FALLBACK' | 'DEACTIVATED' | 'UNCONFIGURED';
    maskedKey: string | null;
    version: number | null;
  } {
    const cached = this.runtimeCache.get(provider);
    if (cached?.managedInDb) {
      if (!cached.isEnabled) {
        return {
          source: 'DEACTIVATED',
          maskedKey: cached.maskedKey,
          version: cached.version,
        };
      }
      return {
        source: 'VAULT_DB',
        maskedKey: cached.maskedKey,
        version: cached.version,
      };
    }
    const meta = PROVIDER_REGISTRY[provider];
    const envVal = (process.env[meta.envFallbackKey] || '').trim();
    if (envVal) {
      return {
        source: 'ENV_FALLBACK',
        maskedKey: maskApiKey(envVal),
        version: null,
      };
    }
    return { source: 'UNCONFIGURED', maskedKey: null, version: null };
  }

  /**
   * Called fire-and-forget by TTS/RAG when an upstream runtime failure (401/402/429/5xx) occurs
   * so Admin never sees a false "Connected" status after a key stops working.
   */
  reportRuntimeError(provider: ManagedAiProviderId, statusCode: number | null): void {
    const now = Date.now();
    const lastWrite = this.lastRuntimeErrorWrite.get(provider) ?? 0;
    if (now - lastWrite < 15_000) return; // debounce DB writes under heavy traffic
    this.lastRuntimeErrorWrite.set(provider, now);

    const { category, message } = classifyHttpFailure(statusCode);
    void this.prisma.aiProviderConfig
      .updateMany({
        where: { provider, isEnabled: true },
        data: {
          connectionStatus: 'ERROR',
          lastErrorCategory: category,
          lastErrorMessage: message.slice(0, 300),
          lastErrorAt: new Date(),
          ...(category === 'AUTH_FAILED' || category === 'INSUFFICIENT_CREDITS'
            ? { ttsAvailable: false, llmAvailable: false, sttAvailable: false }
            : {}),
        },
      })
      .catch(() => undefined);
  }

  /**
   * Verifies Admin reauthentication via Argon2id password OR RFC 6238 TOTP code.
   */
  async assertAdminReauthenticated(
    req: AuthenticatedRequest,
    reauth: { adminPassword?: string; totpCode?: string },
    actionLabel: string,
  ): Promise<void> {
    const actor = req.principal!;
    const hasPassword = Boolean(reauth.adminPassword && reauth.adminPassword.trim().length > 0);
    const hasTotp = Boolean(reauth.totpCode && reauth.totpCode.trim().length > 0);

    if (!hasPassword && !hasTotp) {
      await this.audit.record({
        actorUserId: actor.userId,
        actorRoleSnapshot: 'ADMIN',
        action: `${actionLabel}_REAUTH_MISSING`,
        resourceType: 'AI_PROVIDER',
        outcome: 'DENIED',
        reasonCode: 'REAUTHENTICATION_REQUIRED',
        requestId: req.requestId,
        ip: req.ip,
        userAgent: req.header('user-agent') || undefined,
      });
      throw new UnauthorizedException({
        code: 'REAUTHENTICATION_REQUIRED',
        message:
          'Administrator reauthentication is required. Enter your admin password or 6-digit authenticator code.',
      });
    }

    const admin = await this.prisma.user.findUnique({
      where: { id: actor.userId },
      select: { id: true, passwordHash: true, mfaEnabled: true, mfaSecretEncrypted: true },
    });
    if (!admin) {
      throw new UnauthorizedException({ code: 'AUTH_INVALID', message: 'Administrator account not found.' });
    }

    let verified = false;
    if (hasTotp && admin.mfaEnabled && admin.mfaSecretEncrypted) {
      const mfaKey = process.env.MFA_ENCRYPTION_KEY || '';
      if (mfaKey.length === 64) {
        try {
          const base32 = decryptSecret(admin.mfaSecretEncrypted, mfaKey);
          verified = verifyTotpCode(base32, reauth.totpCode!.trim());
        } catch {
          verified = false;
        }
      }
    }

    if (!verified && hasPassword && admin.passwordHash) {
      verified = await verifyPassword(admin.passwordHash, reauth.adminPassword!);
    }

    if (!verified) {
      await this.audit.record({
        actorUserId: actor.userId,
        actorRoleSnapshot: 'ADMIN',
        action: `${actionLabel}_REAUTH_FAILED`,
        resourceType: 'AI_PROVIDER',
        outcome: 'DENIED',
        reasonCode: 'INVALID_REAUTH_CREDENTIALS',
        requestId: req.requestId,
        ip: req.ip,
        userAgent: req.header('user-agent') || undefined,
      });
      throw new UnauthorizedException({
        code: 'REAUTHENTICATION_FAILED',
        message: 'Administrator password or authenticator code was incorrect.',
      });
    }
  }

  /**
   * Live provider validation against official hardcoded Sarvam LLM + TTS endpoints.
   * Never retries infinitely; never accepts custom URLs; never logs raw credentials.
   */
  private async runLiveSarvamValidation(candidateKey: string): Promise<{
    valid: boolean;
    ttsAvailable: boolean;
    llmAvailable: boolean;
    sttAvailable: boolean;
    ttsLatencyMs: number;
    llmLatencyMs: number;
    errorCategory: ProviderErrorCategory | null;
    message: string;
  }> {
    const checkLlm = async () => {
      const t0 = Date.now();
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12_000);
      try {
        const res = await fetch(SARVAM_OFFICIAL_CHAT_URL, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'api-subscription-key': candidateKey,
          },
          body: JSON.stringify({
            model: (process.env.SARVAM_CHAT_MODEL || 'sarvam-105b-conversations').trim(),
            messages: [{ role: 'user', content: 'ok' }],
            max_tokens: 4,
          }),
          signal: controller.signal,
        });
        return { ok: res.ok, status: res.status, latencyMs: Date.now() - t0 };
      } catch {
        return { ok: false, status: null, latencyMs: Date.now() - t0 };
      } finally {
        clearTimeout(timer);
      }
    };

    const checkTts = async () => {
      const t0 = Date.now();
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12_000);
      try {
        const res = await fetch(SARVAM_OFFICIAL_TTS_URL, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'api-subscription-key': candidateKey,
          },
          body: JSON.stringify({
            text: 'OK',
            language_code: 'en-IN',
            model: (process.env.SARVAM_TTS_MODEL || SARVAM_DEFAULT_MODEL).trim(),
            speaker: (process.env.SARVAM_TTS_SPEAKER || 'simran_en_customer').trim(),
            output_audio_codec: 'mp3',
          }),
          signal: controller.signal,
        });
        return { ok: res.ok, status: res.status, latencyMs: Date.now() - t0 };
      } catch {
        return { ok: false, status: null, latencyMs: Date.now() - t0 };
      } finally {
        clearTimeout(timer);
      }
    };

    const [llm, tts] = await Promise.all([checkLlm(), checkTts()]);

    // Record usage telemetry (without raw key)
    this.apiUsage.record({
      provider: 'SARVAM_AI',
      service: 'chat',
      envKeyName: 'SARVAM_API_KEY',
      model: (process.env.SARVAM_CHAT_MODEL || 'sarvam-105b-conversations').trim(),
      statusCode: llm.status,
      success: llm.ok,
      latencyMs: llm.latencyMs,
      inputUnits: 2,
      outputUnits: llm.ok ? 4 : 0,
      unitType: 'tokens',
      errorCode: llm.ok ? null : `HTTP_${llm.status ?? 'NET'}`,
      actorRole: 'ADMIN',
    });
    this.apiUsage.record({
      provider: 'SARVAM_AI',
      service: 'tts',
      envKeyName: 'SARVAM_API_KEY',
      model: (process.env.SARVAM_TTS_MODEL || SARVAM_DEFAULT_MODEL).trim(),
      statusCode: tts.status,
      success: tts.ok,
      latencyMs: tts.latencyMs,
      inputUnits: 2,
      unitType: 'chars',
      errorCode: tts.ok ? null : `HTTP_${tts.status ?? 'NET'}`,
      actorRole: 'ADMIN',
    });

    const valid = llm.ok && tts.ok;
    if (valid) {
      return {
        valid: true,
        ttsAvailable: true,
        llmAvailable: true,
        sttAvailable: true,
        ttsLatencyMs: tts.latencyMs,
        llmLatencyMs: llm.latencyMs,
        errorCategory: null,
        message: `Verified live: Sarvam LLM (${llm.latencyMs}ms) and TTS (${tts.latencyMs}ms) responded HTTP 200.`,
      };
    }

    const failedStatus = !llm.ok ? llm.status : tts.status;
    const classified = classifyHttpFailure(failedStatus);
    return {
      valid: false,
      ttsAvailable: tts.ok,
      llmAvailable: llm.ok,
      sttAvailable: llm.ok && tts.ok,
      ttsLatencyMs: tts.latencyMs,
      llmLatencyMs: llm.latencyMs,
      errorCategory: classified.category,
      message: classified.message,
    };
  }

  private pruneExpiredValidations() {
    const now = Date.now();
    for (const [tok, entry] of this.pendingValidations.entries()) {
      if (entry.expiresAt <= now) this.pendingValidations.delete(tok);
    }
  }

  async listProviders() {
    const configs = await this.prisma.aiProviderConfig.findMany({
      include: {
        versions: {
          orderBy: { version: 'desc' },
          take: 12,
          select: {
            id: true,
            version: true,
            maskedKey: true,
            encryptionVersion: true,
            isActive: true,
            validatedAt: true,
            validationStatus: true,
            validationMessage: true,
            activatedAt: true,
            deactivatedAt: true,
            createdAt: true,
          },
        },
      },
    });

    const recentAudits = await this.prisma.auditLog.findMany({
      where: { resourceType: 'AI_PROVIDER' },
      orderBy: { createdAt: 'desc' },
      take: 25,
      select: {
        id: true,
        actorUserId: true,
        actorRoleSnapshot: true,
        action: true,
        resourceId: true,
        outcome: true,
        reasonCode: true,
        createdAt: true,
      },
    });

    const configMap = new Map(configs.map((c) => [c.provider, c]));
    const encryptionKeyConfigured = /^[0-9a-fA-F]{64}$/.test(
      (process.env.AI_CREDENTIALS_ENCRYPTION_KEY || '').trim(),
    );

    const providers = (Object.values(PROVIDER_REGISTRY) as ProviderRegistryMeta[]).map((meta) => {
      const cfg = configMap.get(meta.id);
      const activeSource = this.getActiveSource(meta.id);

      const connectionStatus = cfg
        ? cfg.connectionStatus
        : activeSource.source === 'ENV_FALLBACK'
          ? 'CONNECTED'
          : 'DISCONNECTED';

      return {
        provider: meta.id,
        displayName: meta.displayName,
        description: meta.description,
        services: meta.services,
        isEnabled: cfg ? cfg.isEnabled : activeSource.source === 'ENV_FALLBACK',
        source: activeSource.source,
        connectionStatus,
        maskedKey: activeSource.maskedKey,
        activeVersion: activeSource.version,
        activeVersionId: cfg?.activeVersionId ?? null,
        ttsAvailable: cfg ? cfg.ttsAvailable : activeSource.source === 'ENV_FALLBACK',
        llmAvailable: cfg ? cfg.llmAvailable : activeSource.source === 'ENV_FALLBACK',
        sttAvailable: cfg ? cfg.sttAvailable : activeSource.source === 'ENV_FALLBACK',
        lastValidatedAt: cfg?.lastValidatedAt?.toISOString() ?? null,
        lastValidationResult: cfg?.lastValidationResult ?? null,
        lastErrorCategory: cfg?.lastErrorCategory ?? null,
        lastErrorMessage: cfg?.lastErrorMessage ?? null,
        lastErrorAt: cfg?.lastErrorAt?.toISOString() ?? null,
        versions: (cfg?.versions ?? []).map((v) => ({
          id: v.id,
          version: v.version,
          maskedKey: v.maskedKey,
          encryptionVersion: v.encryptionVersion,
          isActive: v.isActive,
          validatedAt: v.validatedAt?.toISOString() ?? null,
          validationStatus: v.validationStatus,
          validationMessage: v.validationMessage,
          activatedAt: v.activatedAt?.toISOString() ?? null,
          deactivatedAt: v.deactivatedAt?.toISOString() ?? null,
          createdAt: v.createdAt.toISOString(),
        })),
      };
    });

    return {
      encryptionKeyConfigured,
      encryptionAlgorithm: ENCRYPTION_VERSION,
      providers,
      auditHistory: recentAudits.map((a) => ({
        id: a.id,
        actorRole: a.actorRoleSnapshot,
        actorUserId: a.actorUserId,
        action: a.action,
        provider: a.resourceId,
        outcome: a.outcome,
        reason: a.reasonCode,
        createdAt: a.createdAt.toISOString(),
      })),
    };
  }

  async validateCandidateKey(
    rawProvider: string,
    rawApiKey: unknown,
    req: AuthenticatedRequest,
  ): Promise<ProviderValidationResult> {
    const meta = this.resolveProviderMeta(rawProvider);
    const cleanKey = assertSafeApiKeyInput(rawApiKey);
    const masked = maskApiKey(cleanKey) || '••••••••';
    const keyHash = sha256Hex(cleanKey);

    this.pruneExpiredValidations();
    const result = await this.runLiveSarvamValidation(cleanKey);

    let validationToken: string | null = null;
    if (result.valid) {
      validationToken = crypto.randomBytes(28).toString('hex');
      this.pendingValidations.set(validationToken, {
        token: validationToken,
        adminUserId: req.principal!.userId,
        provider: meta.id,
        keySha256: keyHash,
        ttsAvailable: result.ttsAvailable,
        llmAvailable: result.llmAvailable,
        sttAvailable: result.sttAvailable,
        summary: result.message,
        expiresAt: Date.now() + VALIDATION_TOKEN_TTL_MS,
      });
    }

    await this.audit.record({
      actorUserId: req.principal!.userId,
      actorRoleSnapshot: 'ADMIN',
      action: result.valid
        ? 'AI_PROVIDER_KEY_VALIDATION_PASSED'
        : 'AI_PROVIDER_KEY_VALIDATION_FAILED',
      resourceType: 'AI_PROVIDER',
      resourceId: meta.id,
      outcome: result.valid ? 'SUCCESS' : 'FAILURE',
      reasonCode: result.errorCategory || 'LIVE_LLM_AND_TTS_OK',
      requestId: req.requestId,
      ip: req.ip,
      userAgent: req.header('user-agent') || undefined,
      metadata: {
        maskedKey: masked,
        llmAvailable: result.llmAvailable,
        ttsAvailable: result.ttsAvailable,
      },
    });

    return {
      valid: result.valid,
      provider: meta.id,
      maskedKey: masked,
      ttsAvailable: result.ttsAvailable,
      llmAvailable: result.llmAvailable,
      sttAvailable: result.sttAvailable,
      ttsLatencyMs: result.ttsLatencyMs,
      llmLatencyMs: result.llmLatencyMs,
      errorCategory: result.errorCategory,
      message: result.message,
      validationToken,
      expiresInSeconds: result.valid ? Math.floor(VALIDATION_TOKEN_TTL_MS / 1000) : null,
    };
  }

  async activateValidatedKey(
    rawProvider: string,
    dto: ActivateProviderKeyDto,
    req: AuthenticatedRequest,
  ) {
    const meta = this.resolveProviderMeta(rawProvider);
    const cleanKey = assertSafeApiKeyInput(dto.apiKey);

    // 1. Require administrator reauthentication before sensitive credential mutation
    await this.assertAdminReauthenticated(
      req,
      { adminPassword: dto.adminPassword, totpCode: dto.totpCode },
      'AI_PROVIDER_ACTIVATE',
    );

    // 2. Enforce that the key passed live server-side validation first (cannot bypass!)
    this.pruneExpiredValidations();
    const pending = this.pendingValidations.get(dto.validationToken);
    const keyHash = sha256Hex(cleanKey);

    if (
      !pending ||
      pending.provider !== meta.id ||
      pending.adminUserId !== req.principal!.userId ||
      !timingSafeEqualStr(pending.keySha256, keyHash) ||
      pending.expiresAt <= Date.now()
    ) {
      await this.audit.record({
        actorUserId: req.principal!.userId,
        actorRoleSnapshot: 'ADMIN',
        action: 'AI_PROVIDER_UNVALIDATED_ACTIVATION_BLOCKED',
        resourceType: 'AI_PROVIDER',
        resourceId: meta.id,
        outcome: 'DENIED',
        reasonCode: 'VALIDATION_TOKEN_INVALID_OR_EXPIRED',
        requestId: req.requestId,
        ip: req.ip,
        userAgent: req.header('user-agent') || undefined,
      });
      throw new BadRequestException({
        code: 'KEY_VALIDATION_REQUIRED',
        message:
          'This API key has not been validated or the validation expired. Click "Validate Key" first.',
      });
    }

    // Single-use token consumption
    this.pendingValidations.delete(dto.validationToken);

    // 3. Encrypt with AES-256-GCM using dedicated external master key
    const masterKey = this.getMasterEncryptionKey();
    const { encryptedSecret, ivHex, authTagHex } = encryptProviderSecret(cleanKey, masterKey);
    const masked = maskApiKey(cleanKey) || '••••••••';
    const now = new Date();

    // 4. Atomic database transaction preserving prior versions for controlled rollback
    const saved = await this.prisma.$transaction(async (tx) => {
      const cfg = await tx.aiProviderConfig.upsert({
        where: { provider: meta.id },
        create: {
          provider: meta.id,
          displayName: meta.displayName,
          isEnabled: true,
          connectionStatus: 'CONNECTED',
        },
        update: {},
      });

      const latest = await tx.aiProviderCredentialVersion.findFirst({
        where: { providerConfigId: cfg.id },
        orderBy: { version: 'desc' },
        select: { version: true },
      });
      const nextVersion = (latest?.version ?? 0) + 1;

      await tx.aiProviderCredentialVersion.updateMany({
        where: { providerConfigId: cfg.id, isActive: true },
        data: { isActive: false, deactivatedAt: now },
      });

      const created = await tx.aiProviderCredentialVersion.create({
        data: {
          providerConfigId: cfg.id,
          provider: meta.id,
          version: nextVersion,
          encryptedSecret,
          ivHex,
          authTagHex,
          encryptionVersion: ENCRYPTION_VERSION,
          maskedKey: masked,
          keySha256: keyHash,
          isActive: true,
          validatedAt: now,
          validationStatus: 'VALID',
          validationMessage: pending.summary.slice(0, 300),
          createdByUserId: req.principal!.userId,
          activatedAt: now,
        },
      });

      await tx.aiProviderConfig.update({
        where: { id: cfg.id },
        data: {
          isEnabled: true,
          connectionStatus: 'CONNECTED',
          activeVersionId: created.id,
          ttsAvailable: pending.ttsAvailable,
          llmAvailable: pending.llmAvailable,
          sttAvailable: pending.sttAvailable,
          lastValidatedAt: now,
          lastValidationResult: pending.summary.slice(0, 300),
          lastErrorCategory: null,
          lastErrorMessage: null,
          lastErrorAt: null,
        },
      });

      return created;
    });

    // 5. Instant runtime hot-reload (zero server restart required!)
    await this.refreshProviderCache(meta.id);

    await this.audit.record({
      actorUserId: req.principal!.userId,
      actorRoleSnapshot: 'ADMIN',
      action:
        saved.version === 1 ? 'AI_PROVIDER_KEY_ADDED' : 'AI_PROVIDER_KEY_REPLACED',
      resourceType: 'AI_PROVIDER',
      resourceId: meta.id,
      outcome: 'SUCCESS',
      reasonCode: `ACTIVATED_V${saved.version}`,
      requestId: req.requestId,
      ip: req.ip,
      userAgent: req.header('user-agent') || undefined,
      metadata: {
        version: saved.version,
        maskedKey: masked,
        encryptionVersion: ENCRYPTION_VERSION,
      },
    });

    return {
      provider: meta.id,
      version: saved.version,
      maskedKey: masked,
      connectionStatus: 'CONNECTED',
      activatedAt: saved.activatedAt?.toISOString() ?? now.toISOString(),
    };
  }

  async testActiveConnection(rawProvider: string, req: AuthenticatedRequest) {
    const meta = this.resolveProviderMeta(rawProvider);
    const activeKey = this.getActiveKey(meta.id);
    const src = this.getActiveSource(meta.id);
    const now = new Date();

    if (!activeKey) {
      await this.prisma.aiProviderConfig.updateMany({
        where: { provider: meta.id },
        data: {
          connectionStatus: 'DISCONNECTED',
          ttsAvailable: false,
          llmAvailable: false,
          sttAvailable: false,
          lastValidationResult: 'No active credential configured or provider is deactivated.',
        },
      });

      return {
        provider: meta.id,
        connected: false,
        connectionStatus: 'DISCONNECTED',
        maskedKey: src.maskedKey,
        ttsAvailable: false,
        llmAvailable: false,
        sttAvailable: false,
        errorCategory: 'AUTH_FAILED' as ProviderErrorCategory,
        message: 'Provider has no active key or is currently deactivated.',
      };
    }

    const result = await this.runLiveSarvamValidation(activeKey);
    const nextStatus = result.valid ? 'CONNECTED' : 'ERROR';

    await this.prisma.aiProviderConfig.upsert({
      where: { provider: meta.id },
      create: {
        provider: meta.id,
        displayName: meta.displayName,
        isEnabled: true,
        connectionStatus: nextStatus,
        ttsAvailable: result.ttsAvailable,
        llmAvailable: result.llmAvailable,
        sttAvailable: result.sttAvailable,
        lastValidatedAt: result.valid ? now : null,
        lastValidationResult: result.message.slice(0, 300),
        lastErrorCategory: result.errorCategory,
        lastErrorMessage: result.valid ? null : result.message.slice(0, 300),
        lastErrorAt: result.valid ? null : now,
      },
      update: {
        connectionStatus: nextStatus,
        ttsAvailable: result.ttsAvailable,
        llmAvailable: result.llmAvailable,
        sttAvailable: result.sttAvailable,
        ...(result.valid ? { lastValidatedAt: now } : {}),
        lastValidationResult: result.message.slice(0, 300),
        lastErrorCategory: result.errorCategory,
        lastErrorMessage: result.valid ? null : result.message.slice(0, 300),
        lastErrorAt: result.valid ? null : now,
      },
    });

    await this.audit.record({
      actorUserId: req.principal!.userId,
      actorRoleSnapshot: 'ADMIN',
      action: 'AI_PROVIDER_CONNECTION_TESTED',
      resourceType: 'AI_PROVIDER',
      resourceId: meta.id,
      outcome: result.valid ? 'SUCCESS' : 'FAILURE',
      reasonCode: result.errorCategory || 'CONNECTED',
      requestId: req.requestId,
      ip: req.ip,
      userAgent: req.header('user-agent') || undefined,
      metadata: {
        maskedKey: src.maskedKey,
        llmAvailable: result.llmAvailable,
        ttsAvailable: result.ttsAvailable,
      },
    });

    return {
      provider: meta.id,
      connected: result.valid,
      connectionStatus: nextStatus,
      maskedKey: src.maskedKey,
      ttsAvailable: result.ttsAvailable,
      llmAvailable: result.llmAvailable,
      sttAvailable: result.sttAvailable,
      ttsLatencyMs: result.ttsLatencyMs,
      llmLatencyMs: result.llmLatencyMs,
      errorCategory: result.errorCategory,
      message: result.message,
    };
  }

  async deactivateProvider(rawProvider: string, dto: AdminReauthDto, req: AuthenticatedRequest) {
    const meta = this.resolveProviderMeta(rawProvider);
    await this.assertAdminReauthenticated(req, dto, 'AI_PROVIDER_DEACTIVATE');

    const now = new Date();
    await this.prisma.aiProviderConfig.upsert({
      where: { provider: meta.id },
      create: {
        provider: meta.id,
        displayName: meta.displayName,
        isEnabled: false,
        connectionStatus: 'DISCONNECTED',
        ttsAvailable: false,
        llmAvailable: false,
        sttAvailable: false,
        lastValidationResult: 'Deactivated by Administrator.',
      },
      update: {
        isEnabled: false,
        connectionStatus: 'DISCONNECTED',
        ttsAvailable: false,
        llmAvailable: false,
        sttAvailable: false,
        lastValidationResult: dto.reason?.trim()
          ? `Deactivated: ${dto.reason.trim().slice(0, 240)}`
          : 'Deactivated by Administrator.',
      },
    });

    await this.refreshProviderCache(meta.id);

    await this.audit.record({
      actorUserId: req.principal!.userId,
      actorRoleSnapshot: 'ADMIN',
      action: 'AI_PROVIDER_DEACTIVATED',
      resourceType: 'AI_PROVIDER',
      resourceId: meta.id,
      outcome: 'SUCCESS',
      reasonCode: (dto.reason?.trim() || 'ADMIN_DEACTIVATED').slice(0, 96),
      requestId: req.requestId,
      ip: req.ip,
      userAgent: req.header('user-agent') || undefined,
    });

    return {
      provider: meta.id,
      isEnabled: false,
      connectionStatus: 'DISCONNECTED',
      deactivatedAt: now.toISOString(),
    };
  }

  async enableProvider(rawProvider: string, dto: AdminReauthDto, req: AuthenticatedRequest) {
    const meta = this.resolveProviderMeta(rawProvider);
    await this.assertAdminReauthenticated(req, dto, 'AI_PROVIDER_ENABLE');

    const cfg = await this.prisma.aiProviderConfig.findUnique({
      where: { provider: meta.id },
      include: {
        versions: { where: { isActive: true }, take: 1 },
      },
    });

    const activeVer = cfg?.versions[0] ?? null;
    let keyToValidate = '';
    if (activeVer) {
      const masterKey = this.getMasterEncryptionKey();
      keyToValidate = decryptProviderSecret(
        activeVer.encryptedSecret,
        activeVer.ivHex,
        activeVer.authTagHex,
        masterKey,
      );
    } else {
      keyToValidate = (process.env[meta.envFallbackKey] || '').trim();
    }

    if (!keyToValidate) {
      throw new BadRequestException({
        code: 'NO_CREDENTIAL_TO_ENABLE',
        message: 'No stored credential exists to activate. Add and validate an API key first.',
      });
    }

    // Re-validate live before re-activating (never blindly activate a dead/exhausted key)
    const validation = await this.runLiveSarvamValidation(keyToValidate);
    if (!validation.valid) {
      throw new BadRequestException({
        code: validation.errorCategory || 'VALIDATION_FAILED',
        message: `Cannot activate provider: ${validation.message}`,
      });
    }

    const now = new Date();
    await this.prisma.aiProviderConfig.upsert({
      where: { provider: meta.id },
      create: {
        provider: meta.id,
        displayName: meta.displayName,
        isEnabled: true,
        connectionStatus: 'CONNECTED',
        ttsAvailable: validation.ttsAvailable,
        llmAvailable: validation.llmAvailable,
        sttAvailable: validation.sttAvailable,
        lastValidatedAt: now,
        lastValidationResult: validation.message.slice(0, 300),
      },
      update: {
        isEnabled: true,
        connectionStatus: 'CONNECTED',
        ttsAvailable: validation.ttsAvailable,
        llmAvailable: validation.llmAvailable,
        sttAvailable: validation.sttAvailable,
        lastValidatedAt: now,
        lastValidationResult: validation.message.slice(0, 300),
        lastErrorCategory: null,
        lastErrorMessage: null,
        lastErrorAt: null,
      },
    });

    await this.refreshProviderCache(meta.id);

    await this.audit.record({
      actorUserId: req.principal!.userId,
      actorRoleSnapshot: 'ADMIN',
      action: 'AI_PROVIDER_ACTIVATED',
      resourceType: 'AI_PROVIDER',
      resourceId: meta.id,
      outcome: 'SUCCESS',
      reasonCode: 'REVALIDATED_AND_ENABLED',
      requestId: req.requestId,
      ip: req.ip,
      userAgent: req.header('user-agent') || undefined,
    });

    return {
      provider: meta.id,
      isEnabled: true,
      connectionStatus: 'CONNECTED',
      message: validation.message,
    };
  }

  async rollbackToVersion(
    rawProvider: string,
    dto: RollbackProviderKeyDto,
    req: AuthenticatedRequest,
  ) {
    const meta = this.resolveProviderMeta(rawProvider);
    await this.assertAdminReauthenticated(req, dto, 'AI_PROVIDER_ROLLBACK');

    const target = await this.prisma.aiProviderCredentialVersion.findFirst({
      where: { id: dto.targetVersionId, provider: meta.id },
    });
    if (!target) {
      throw new NotFoundException({
        code: 'CREDENTIAL_VERSION_NOT_FOUND',
        message: 'Requested credential version was not found.',
      });
    }

    const masterKey = this.getMasterEncryptionKey();
    const decrypted = decryptProviderSecret(
      target.encryptedSecret,
      target.ivHex,
      target.authTagHex,
      masterKey,
    );

    // Safe rollback: verify the target historical key is STILL valid & funded before switching!
    const validation = await this.runLiveSarvamValidation(decrypted);
    if (!validation.valid) {
      await this.audit.record({
        actorUserId: req.principal!.userId,
        actorRoleSnapshot: 'ADMIN',
        action: 'AI_PROVIDER_ROLLBACK_BLOCKED',
        resourceType: 'AI_PROVIDER',
        resourceId: meta.id,
        outcome: 'FAILURE',
        reasonCode: validation.errorCategory || 'TARGET_KEY_INVALID',
        requestId: req.requestId,
        ip: req.ip,
        userAgent: req.header('user-agent') || undefined,
        metadata: { targetVersion: target.version, maskedKey: target.maskedKey },
      });
      throw new BadRequestException({
        code: validation.errorCategory || 'ROLLBACK_VALIDATION_FAILED',
        message: `Rollback blocked because v${target.version} (${target.maskedKey}) failed live validation: ${validation.message}`,
      });
    }

    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.aiProviderCredentialVersion.updateMany({
        where: { providerConfigId: target.providerConfigId, isActive: true },
        data: { isActive: false, deactivatedAt: now },
      });
      await tx.aiProviderCredentialVersion.update({
        where: { id: target.id },
        data: {
          isActive: true,
          activatedAt: now,
          deactivatedAt: null,
          validatedAt: now,
          validationStatus: 'VALID',
          validationMessage: validation.message.slice(0, 300),
        },
      });
      await tx.aiProviderConfig.update({
        where: { id: target.providerConfigId },
        data: {
          isEnabled: true,
          connectionStatus: 'CONNECTED',
          activeVersionId: target.id,
          ttsAvailable: validation.ttsAvailable,
          llmAvailable: validation.llmAvailable,
          sttAvailable: validation.sttAvailable,
          lastValidatedAt: now,
          lastValidationResult: `Rolled back to v${target.version}: ${validation.message}`.slice(
            0,
            300,
          ),
          lastErrorCategory: null,
          lastErrorMessage: null,
          lastErrorAt: null,
        },
      });
    });

    await this.refreshProviderCache(meta.id);

    await this.audit.record({
      actorUserId: req.principal!.userId,
      actorRoleSnapshot: 'ADMIN',
      action: 'AI_PROVIDER_KEY_ROLLED_BACK',
      resourceType: 'AI_PROVIDER',
      resourceId: meta.id,
      outcome: 'SUCCESS',
      reasonCode: `ROLLED_BACK_TO_V${target.version}`,
      requestId: req.requestId,
      ip: req.ip,
      userAgent: req.header('user-agent') || undefined,
      metadata: {
        version: target.version,
        maskedKey: target.maskedKey,
      },
    });

    return {
      provider: meta.id,
      activeVersion: target.version,
      maskedKey: target.maskedKey,
      connectionStatus: 'CONNECTED',
      message: `Safely rolled back to v${target.version} (${target.maskedKey}).`,
    };
  }
}

/* ── Admin AI Provider Management Controller ──────────────────────────── */
@Controller('admin/ai-providers')
@UseGuards(JwtCookieAuthGuard, RbacGuard)
export class AdminAiProvidersController {
  constructor(private readonly aiProviders: AiProviderConfigService) {}

  @Get()
  @RequireRoles('ADMIN')
  async list(@Req() req: AuthenticatedRequest) {
    const data = await this.aiProviders.listProviders();
    return {
      success: true,
      data,
      meta: { requestId: req.requestId },
    };
  }

  @Post(':provider/validate')
  @RequireRoles('ADMIN')
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @HttpCode(HttpStatus.OK)
  async validate(
    @Param('provider') provider: string,
    @Body() dto: ValidateProviderKeyDto,
    @Req() req: AuthenticatedRequest,
  ) {
    const data = await this.aiProviders.validateCandidateKey(provider, dto.apiKey, req);
    return {
      success: true,
      data,
      meta: { requestId: req.requestId },
    };
  }

  @Post(':provider/activate')
  @RequireRoles('ADMIN')
  @Throttle({ default: { ttl: 60_000, limit: 6 } })
  @HttpCode(HttpStatus.OK)
  async activate(
    @Param('provider') provider: string,
    @Body() dto: ActivateProviderKeyDto,
    @Req() req: AuthenticatedRequest,
  ) {
    const data = await this.aiProviders.activateValidatedKey(provider, dto, req);
    return {
      success: true,
      data,
      meta: { requestId: req.requestId },
    };
  }

  @Post(':provider/test')
  @RequireRoles('ADMIN')
  @Throttle({ default: { ttl: 60_000, limit: 12 } })
  @HttpCode(HttpStatus.OK)
  async test(@Param('provider') provider: string, @Req() req: AuthenticatedRequest) {
    const data = await this.aiProviders.testActiveConnection(provider, req);
    return {
      success: true,
      data,
      meta: { requestId: req.requestId },
    };
  }

  @Post(':provider/deactivate')
  @RequireRoles('ADMIN')
  @Throttle({ default: { ttl: 60_000, limit: 6 } })
  @HttpCode(HttpStatus.OK)
  async deactivate(
    @Param('provider') provider: string,
    @Body() dto: AdminReauthDto,
    @Req() req: AuthenticatedRequest,
  ) {
    const data = await this.aiProviders.deactivateProvider(provider, dto, req);
    return {
      success: true,
      data,
      meta: { requestId: req.requestId },
    };
  }

  @Post(':provider/enable')
  @RequireRoles('ADMIN')
  @Throttle({ default: { ttl: 60_000, limit: 6 } })
  @HttpCode(HttpStatus.OK)
  async enable(
    @Param('provider') provider: string,
    @Body() dto: AdminReauthDto,
    @Req() req: AuthenticatedRequest,
  ) {
    const data = await this.aiProviders.enableProvider(provider, dto, req);
    return {
      success: true,
      data,
      meta: { requestId: req.requestId },
    };
  }

  @Post(':provider/rollback')
  @RequireRoles('ADMIN')
  @Throttle({ default: { ttl: 60_000, limit: 6 } })
  @HttpCode(HttpStatus.OK)
  async rollback(
    @Param('provider') provider: string,
    @Body() dto: RollbackProviderKeyDto,
    @Req() req: AuthenticatedRequest,
  ) {
    const data = await this.aiProviders.rollbackToVersion(provider, dto, req);
    return {
      success: true,
      data,
      meta: { requestId: req.requestId },
    };
  }
}

@Global()
@Module({
  imports: [forwardRef(() => AuthModule)],
  controllers: [AdminAiProvidersController],
  providers: [AiProviderConfigService],
  exports: [AiProviderConfigService],
})
export class AiProvidersModule {}
