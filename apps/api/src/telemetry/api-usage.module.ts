import {
  Controller,
  forwardRef,
  Get,
  Global,
  HttpCode,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  Module,
  Optional,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AiProviderConfigService } from '../ai-providers/ai-providers.module';
import { AuditService } from '../audit/audit.module';
import {
  type AuthenticatedRequest,
  JwtCookieAuthGuard,
  RbacGuard,
  RequireRoles,
} from '../auth/auth.guards';
import { AuthModule } from '../auth/auth.module';
import { PrismaService } from '../prisma/prisma.module';

export type ApiUsageProvider =
  | 'SARVAM_AI'
  | 'GEMINI'
  | 'RESEND'
  | 'GOOGLE_OAUTH'
  | 'NEON_DB';

export type ApiUsageServiceId =
  | 'tts'
  | 'stt'
  | 'chat'
  | 'translate'
  | 'email'
  | 'oauth_token'
  | 'db_health';

export interface RecordApiUsageInput {
  provider: ApiUsageProvider;
  service: ApiUsageServiceId;
  envKeyName: string;
  model?: string | null;
  statusCode?: number | null;
  success: boolean;
  cacheHit?: boolean;
  latencyMs?: number;
  inputUnits?: number;
  outputUnits?: number;
  unitType?: 'chars' | 'bytes' | 'tokens' | 'emails' | 'logins' | 'requests';
  errorCode?: string | null;
  actorRole?: string | null;
}

export interface LiveKeyProbeResult {
  envKeyName: string;
  provider: ApiUsageProvider;
  configured: boolean;
  ok: boolean;
  statusCode: number | null;
  latencyMs: number;
  message: string;
  checkedAt: string;
}

type UsageRange = '24h' | '7d' | '30d' | 'all';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

function maskSecret(raw?: string): string | null {
  const clean = (raw || '').trim();
  if (!clean) return null;
  if (clean.length <= 10) return '••••••••';
  return `${clean.slice(0, 6)}••••••${clean.slice(-4)}`;
}

interface KeyMetaDef {
  envKeyName: string;
  label: string;
  provider: ApiUsageProvider;
  services: string[];
  required: boolean;
  isConfigured: () => boolean;
  getMasked: () => string | null;
}

const TRACKED_KEYS: KeyMetaDef[] = [
  {
    envKeyName: 'SARVAM_API_KEY',
    label: 'Sarvam AI (Voice & LLM)',
    provider: 'SARVAM_AI',
    services: ['TTS (bulbul:v4-flash)', 'STT (saaras:v4)', 'Chat (sarvam-105b)', 'Translate (mayura:v1)'],
    required: true,
    isConfigured: () => Boolean((process.env.SARVAM_API_KEY || '').trim()),
    getMasked: () => maskSecret(process.env.SARVAM_API_KEY),
  },
  {
    envKeyName: 'RESEND_API_KEY',
    label: 'Resend Transactional Email',
    provider: 'RESEND',
    services: ['Email Verification', 'Password Reset', 'Security Alerts'],
    required: true,
    isConfigured: () => Boolean((process.env.RESEND_API_KEY || '').trim()),
    getMasked: () => maskSecret(process.env.RESEND_API_KEY),
  },
  {
    envKeyName: 'GOOGLE_CLIENT_SECRET',
    label: 'Google OAuth 2.0',
    provider: 'GOOGLE_OAUTH',
    services: ['Sign in with Google', 'OpenID Profile Sync'],
    required: false,
    isConfigured: () =>
      Boolean(
        (process.env.GOOGLE_CLIENT_ID || '').trim() &&
          (process.env.GOOGLE_CLIENT_SECRET || '').trim(),
      ),
    getMasked: () => maskSecret(process.env.GOOGLE_CLIENT_SECRET || process.env.GOOGLE_CLIENT_ID),
  },
  {
    envKeyName: 'GEMINI_API_KEY',
    label: 'Google Gemini (Optional LLM Fallback)',
    provider: 'GEMINI',
    services: ['Private Document RAG Fallback (gemini-2.0-flash)'],
    required: false,
    isConfigured: () => Boolean((process.env.GEMINI_API_KEY || '').trim()),
    getMasked: () => maskSecret(process.env.GEMINI_API_KEY),
  },
  {
    envKeyName: 'DATABASE_URL',
    label: 'Neon PostgreSQL Database',
    provider: 'NEON_DB',
    services: ['Primary Relational Store', 'Audit Logs', 'RAG Chunks'],
    required: true,
    isConfigured: () => Boolean((process.env.DATABASE_URL || '').trim()),
    getMasked: () => {
      const raw = (process.env.DATABASE_URL || '').trim();
      if (!raw) return null;
      try {
        const u = new URL(raw);
        return `${u.hostname}${u.pathname}`;
      } catch {
        return 'postgresql://••••';
      }
    },
  },
];

const SERVICE_DISPLAY: Record<
  string,
  { label: string; provider: ApiUsageProvider; envKeyName: string; defaultUnit: string }
> = {
  'SARVAM_AI:tts': {
    label: 'Sarvam TTS (Read Aloud & Voice)',
    provider: 'SARVAM_AI',
    envKeyName: 'SARVAM_API_KEY',
    defaultUnit: 'chars',
  },
  'SARVAM_AI:stt': {
    label: 'Sarvam STT (Voice Recognition)',
    provider: 'SARVAM_AI',
    envKeyName: 'SARVAM_API_KEY',
    defaultUnit: 'bytes',
  },
  'SARVAM_AI:chat': {
    label: 'Sarvam Chat (Legal AI Assistant)',
    provider: 'SARVAM_AI',
    envKeyName: 'SARVAM_API_KEY',
    defaultUnit: 'tokens',
  },
  'SARVAM_AI:translate': {
    label: 'Sarvam Translate (EN ↔ HI)',
    provider: 'SARVAM_AI',
    envKeyName: 'SARVAM_API_KEY',
    defaultUnit: 'chars',
  },
  'RESEND:email': {
    label: 'Resend Email Delivery',
    provider: 'RESEND',
    envKeyName: 'RESEND_API_KEY',
    defaultUnit: 'emails',
  },
  'GOOGLE_OAUTH:oauth_token': {
    label: 'Google OAuth Sign-In',
    provider: 'GOOGLE_OAUTH',
    envKeyName: 'GOOGLE_CLIENT_SECRET',
    defaultUnit: 'logins',
  },
  'GEMINI:chat': {
    label: 'Gemini RAG Fallback',
    provider: 'GEMINI',
    envKeyName: 'GEMINI_API_KEY',
    defaultUnit: 'tokens',
  },
};

@Injectable()
export class ApiUsageService {
  private readonly logger = new Logger(ApiUsageService.name);
  private readonly lastProbes = new Map<string, LiveKeyProbeResult>();

  constructor(
    private readonly prisma: PrismaService,
    @Optional()
    @Inject(forwardRef(() => AiProviderConfigService))
    private readonly aiProviders?: AiProviderConfigService,
  ) {}

  private getActiveSarvamKey(): string {
    if (this.aiProviders) return this.aiProviders.getActiveKey('SARVAM_AI');
    return (process.env.SARVAM_API_KEY || '').trim();
  }

  /**
   * Fire-and-forget usage recorder — NEVER blocks or throws into calling services.
   */
  record(input: RecordApiUsageInput): void {
    void this.prisma.apiKeyUsageEvent
      .create({
        data: {
          provider: input.provider,
          service: input.service,
          envKeyName: input.envKeyName,
          model: input.model ? input.model.slice(0, 80) : null,
          statusCode:
            typeof input.statusCode === 'number' && Number.isFinite(input.statusCode)
              ? Math.round(input.statusCode)
              : null,
          success: Boolean(input.success),
          cacheHit: Boolean(input.cacheHit),
          latencyMs: Math.max(0, Math.round(input.latencyMs ?? 0)),
          inputUnits: Math.max(0, Math.round(input.inputUnits ?? 0)),
          outputUnits: Math.max(0, Math.round(input.outputUnits ?? 0)),
          unitType: input.unitType || 'requests',
          errorCode: input.errorCode ? input.errorCode.slice(0, 80) : null,
          actorRole: input.actorRole ? input.actorRole.slice(0, 30) : null,
        },
      })
      .catch((err) => {
        this.logger.debug(
          `Skipped usage telemetry insert: ${err instanceof Error ? err.message : String(err)}`,
        );
      });
  }

  async getDashboard(rangeRaw?: string) {
    const range: UsageRange =
      rangeRaw === '24h' || rangeRaw === '7d' || rangeRaw === '30d' || rangeRaw === 'all'
        ? rangeRaw
        : '7d';

    const nowMs = Date.now();
    const sinceDate =
      range === '24h'
        ? new Date(nowMs - 24 * HOUR_MS)
        : range === '7d'
          ? new Date(nowMs - 7 * DAY_MS)
          : range === '30d'
            ? new Date(nowMs - 30 * DAY_MS)
            : new Date(nowMs - 365 * DAY_MS);

    const events = await this.prisma.apiKeyUsageEvent.findMany({
      where: { createdAt: { gte: sinceDate } },
      orderBy: { createdAt: 'desc' },
      take: 5000,
    });

    const totalCalls = events.length;
    let cacheHits = 0;
    let successCalls = 0;
    let failedCalls = 0;
    let quota402Count = 0;
    let rateLimit429Count = 0;
    let totalChars = 0;
    let totalTokens = 0;
    let totalAudioBytes = 0;
    let totalEmails = 0;
    const liveLatencies: number[] = [];

    for (const ev of events) {
      if (ev.cacheHit) cacheHits += 1;
      if (ev.success) successCalls += 1;
      else failedCalls += 1;
      if (ev.statusCode === 402) quota402Count += 1;
      if (ev.statusCode === 429) rateLimit429Count += 1;
      if (!ev.cacheHit && ev.latencyMs > 0) liveLatencies.push(ev.latencyMs);
      if (ev.unitType === 'chars') totalChars += ev.inputUnits;
      if (ev.unitType === 'tokens') totalTokens += ev.inputUnits + ev.outputUnits;
      if (ev.unitType === 'bytes') totalAudioBytes += ev.inputUnits;
      if (ev.service === 'tts' && ev.outputUnits > 0) totalAudioBytes += ev.outputUnits;
      if (ev.unitType === 'emails' && ev.success) totalEmails += ev.inputUnits;
    }

    liveLatencies.sort((a, b) => a - b);
    const avgLatencyMs =
      liveLatencies.length > 0
        ? Math.round(liveLatencies.reduce((s, n) => s + n, 0) / liveLatencies.length)
        : 0;
    const p95LatencyMs =
      liveLatencies.length > 0
        ? liveLatencies[Math.min(liveLatencies.length - 1, Math.floor(liveLatencies.length * 0.95))]
        : 0;

    const liveUpstreamCalls = totalCalls - cacheHits;
    const successRatePct = totalCalls > 0 ? Number(((successCalls / totalCalls) * 100).toFixed(1)) : 100;
    const cacheSavingsPct = totalCalls > 0 ? Number(((cacheHits / totalCalls) * 100).toFixed(1)) : 0;

    // Build per-key telemetry cards
    const alerts: {
      severity: 'critical' | 'warning';
      envKeyName: string;
      provider: ApiUsageProvider;
      title: string;
      detail: string;
      lastSeenAt: string;
    }[] = [];

    const keys = TRACKED_KEYS.map((meta) => {
      const activeSarvam =
        meta.envKeyName === 'SARVAM_API_KEY' ? this.getActiveSarvamKey() : null;
      const configured =
        meta.envKeyName === 'SARVAM_API_KEY'
          ? Boolean(activeSarvam)
          : meta.isConfigured();
      const maskedKey =
        meta.envKeyName === 'SARVAM_API_KEY'
          ? maskSecret(activeSarvam ?? undefined)
          : meta.getMasked();
      const keyEvents = events.filter((e) => e.envKeyName === meta.envKeyName);
      const latest = keyEvents[0] ?? null;
      const keyFailed = keyEvents.filter((e) => !e.success).length;
      const keyCacheHits = keyEvents.filter((e) => e.cacheHit).length;
      const key402 = keyEvents.filter((e) => e.statusCode === 402).length;
      const key401 = keyEvents.filter((e) => e.statusCode === 401 || e.statusCode === 403).length;
      const key429 = keyEvents.filter((e) => e.statusCode === 429).length;
      const keyLiveLat = keyEvents.filter((e) => !e.cacheHit && e.latencyMs > 0).map((e) => e.latencyMs);
      const keyAvgLat =
        keyLiveLat.length > 0
          ? Math.round(keyLiveLat.reduce((s, n) => s + n, 0) / keyLiveLat.length)
          : 0;
      const probe = this.lastProbes.get(meta.envKeyName) ?? null;

      let status: 'healthy' | 'quota_exhausted' | 'auth_error' | 'degraded' | 'not_configured' =
        'healthy';
      if (!configured) {
        status = 'not_configured';
      } else if (
        (probe && probe.statusCode === 402) ||
        (latest && latest.statusCode === 402)
      ) {
        status = 'quota_exhausted';
      } else if (
        (probe && (probe.statusCode === 401 || probe.statusCode === 403)) ||
        (latest && (latest.statusCode === 401 || latest.statusCode === 403))
      ) {
        status = 'auth_error';
      } else if (
        (probe && !probe.ok) ||
        (keyEvents.length >= 3 && keyFailed / keyEvents.length >= 0.35)
      ) {
        status = 'degraded';
      }

      if (status === 'quota_exhausted') {
        alerts.push({
          severity: 'critical',
          envKeyName: meta.envKeyName,
          provider: meta.provider,
          title: `${meta.label}: Out of Credits (HTTP 402)`,
          detail: `${key402} failed call${key402 === 1 ? '' : 's'} with HTTP 402 in the selected window. Top up credits or rotate ${meta.envKeyName}.`,
          lastSeenAt: probe?.checkedAt || latest?.createdAt.toISOString() || new Date().toISOString(),
        });
      } else if (status === 'auth_error') {
        alerts.push({
          severity: 'critical',
          envKeyName: meta.envKeyName,
          provider: meta.provider,
          title: `${meta.label}: Authentication Rejected (HTTP 401/403)`,
          detail: `${key401} authentication error${key401 === 1 ? '' : 's'} detected. Verify ${meta.envKeyName} in apps/api/.env.`,
          lastSeenAt: probe?.checkedAt || latest?.createdAt.toISOString() || new Date().toISOString(),
        });
      } else if (key429 > 0) {
        alerts.push({
          severity: 'warning',
          envKeyName: meta.envKeyName,
          provider: meta.provider,
          title: `${meta.label}: Rate Limit Hit (HTTP 429)`,
          detail: `${key429} rate-limited call${key429 === 1 ? '' : 's'} in the selected window.`,
          lastSeenAt: latest?.createdAt.toISOString() || new Date().toISOString(),
        });
      } else if (!configured && meta.required) {
        alerts.push({
          severity: 'warning',
          envKeyName: meta.envKeyName,
          provider: meta.provider,
          title: `${meta.label}: Key Not Configured`,
          detail: `${meta.envKeyName} is missing from apps/api/.env.`,
          lastSeenAt: new Date().toISOString(),
        });
      }

      return {
        envKeyName: meta.envKeyName,
        label: meta.label,
        provider: meta.provider,
        configured,
        maskedKey,
        status,
        services: meta.services,
        totalCalls: keyEvents.length,
        liveCalls: keyEvents.length - keyCacheHits,
        cacheHits: keyCacheHits,
        failedCalls: keyFailed,
        quota402Count: key402,
        avgLatencyMs: probe ? probe.latencyMs : keyAvgLat,
        lastUsedAt: latest ? latest.createdAt.toISOString() : null,
        lastStatusCode: probe?.statusCode ?? latest?.statusCode ?? null,
        lastErrorCode: latest && !latest.success ? latest.errorCode : null,
        lastProbe: probe,
      };
    });

    // Build per-service breakdown
    const serviceKeys = Object.keys(SERVICE_DISPLAY);
    const services = serviceKeys.map((sk) => {
      const def = SERVICE_DISPLAY[sk];
      const [prov, svc] = sk.split(':');
      const svcEvents = events.filter((e) => e.provider === prov && e.service === svc);
      const svcCache = svcEvents.filter((e) => e.cacheHit).length;
      const svcOk = svcEvents.filter((e) => e.success).length;
      const svcErr = svcEvents.length - svcOk;
      const svcLat = svcEvents.filter((e) => !e.cacheHit && e.latencyMs > 0).map((e) => e.latencyMs);
      const svcAvgLat =
        svcLat.length > 0 ? Math.round(svcLat.reduce((s, n) => s + n, 0) / svcLat.length) : 0;
      const inputUnits = svcEvents.reduce((s, e) => s + e.inputUnits, 0);
      const outputUnits = svcEvents.reduce((s, e) => s + e.outputUnits, 0);
      const modelsUsed = Array.from(
        new Set(svcEvents.map((e) => e.model).filter((m): m is string => Boolean(m))),
      );

      return {
        id: sk,
        label: def.label,
        provider: def.provider,
        service: svc,
        envKeyName: def.envKeyName,
        totalCalls: svcEvents.length,
        liveCalls: svcEvents.length - svcCache,
        cacheHits: svcCache,
        failedCalls: svcErr,
        successRatePct:
          svcEvents.length > 0 ? Number(((svcOk / svcEvents.length) * 100).toFixed(1)) : 100,
        avgLatencyMs: svcAvgLat,
        inputUnits,
        outputUnits,
        unitType: def.defaultUnit,
        modelsUsed,
        lastUsedAt: svcEvents[0] ? svcEvents[0].createdAt.toISOString() : null,
      };
    });

    // Build timeline buckets for interactive Halcyon area chart
    const timeline: {
      label: string;
      tick: string;
      total: number;
      tts: number;
      stt: number;
      chat: number;
      other: number;
      errors: number;
      cacheHits: number;
    }[] = [];

    const fillBucket = (startMs: number, endMs: number, label: string, tick: string) => {
      let total = 0;
      let tts = 0;
      let stt = 0;
      let chat = 0;
      let other = 0;
      let errors = 0;
      let hits = 0;
      for (const e of events) {
        const ts = e.createdAt.getTime();
        if (ts >= startMs && ts < endMs) {
          total += 1;
          if (e.service === 'tts') tts += 1;
          else if (e.service === 'stt') stt += 1;
          else if (e.service === 'chat') chat += 1;
          else other += 1;
          if (!e.success) errors += 1;
          if (e.cacheHit) hits += 1;
        }
      }
      timeline.push({ label, tick, total, tts, stt, chat, other, errors, cacheHits: hits });
    };

    if (range === '24h') {
      const endAnchor = Math.ceil(nowMs / HOUR_MS) * HOUR_MS;
      for (let i = 23; i >= 0; i--) {
        const bStart = endAnchor - (i + 1) * HOUR_MS;
        const bEnd = endAnchor - i * HOUR_MS;
        const d = new Date(bStart);
        const hh = `${String(d.getHours()).padStart(2, '0')}:00`;
        fillBucket(bStart, bEnd, `${MONTHS[d.getMonth()]} ${d.getDate()} · ${hh}`, hh);
      }
    } else if (range === 'all') {
      const nowD = new Date(nowMs);
      for (let i = 11; i >= 0; i--) {
        const mStart = Date.UTC(nowD.getUTCFullYear(), nowD.getUTCMonth() - i, 1);
        const mEnd = Date.UTC(nowD.getUTCFullYear(), nowD.getUTCMonth() - i + 1, 1);
        const d = new Date(mStart);
        fillBucket(
          mStart,
          mEnd,
          `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`,
          MONTHS[d.getUTCMonth()],
        );
      }
    } else {
      const days = range === '7d' ? 7 : 30;
      const endAnchor = new Date(nowMs);
      endAnchor.setUTCHours(23, 59, 59, 999);
      const endMs = endAnchor.getTime() + 1;
      for (let i = days - 1; i >= 0; i--) {
        const bEnd = endMs - i * DAY_MS;
        const bStart = bEnd - DAY_MS;
        const d = new Date(bStart);
        const mon = MONTHS[d.getUTCMonth()];
        const day = d.getUTCDate();
        fillBucket(bStart, bEnd, `${mon} ${day}, ${d.getUTCFullYear()}`, `${mon} ${day}`);
      }
    }

    return {
      range,
      generatedAt: new Date().toISOString(),
      summary: {
        totalCalls,
        liveUpstreamCalls,
        cacheHits,
        cacheSavingsPct,
        successCalls,
        failedCalls,
        quota402Count,
        rateLimit429Count,
        successRatePct,
        avgLatencyMs,
        p95LatencyMs,
        totalChars,
        totalTokens,
        totalAudioBytes,
        totalEmails,
      },
      alerts,
      keys,
      services,
      timeline,
      recentEvents: events.slice(0, 80).map((e) => ({
        id: e.id,
        provider: e.provider,
        service: e.service,
        envKeyName: e.envKeyName,
        model: e.model,
        statusCode: e.statusCode,
        success: e.success,
        cacheHit: e.cacheHit,
        latencyMs: e.latencyMs,
        inputUnits: e.inputUnits,
        outputUnits: e.outputUnits,
        unitType: e.unitType,
        errorCode: e.errorCode,
        actorRole: e.actorRole,
        createdAt: e.createdAt.toISOString(),
      })),
    };
  }

  /**
   * Live on-demand health & credit probe across all configured external API keys.
   */
  async probeAllKeys(): Promise<LiveKeyProbeResult[]> {
    const checkedAt = new Date().toISOString();

    const probeDb = async (): Promise<LiveKeyProbeResult> => {
      const t0 = Date.now();
      try {
        await this.prisma.$queryRaw`SELECT 1`;
        return {
          envKeyName: 'DATABASE_URL',
          provider: 'NEON_DB',
          configured: true,
          ok: true,
          statusCode: 200,
          latencyMs: Date.now() - t0,
          message: 'Neon PostgreSQL connected and responsive.',
          checkedAt,
        };
      } catch {
        return {
          envKeyName: 'DATABASE_URL',
          provider: 'NEON_DB',
          configured: Boolean(process.env.DATABASE_URL),
          ok: false,
          statusCode: 503,
          latencyMs: Date.now() - t0,
          message: 'Database health check failed.',
          checkedAt,
        };
      }
    };

    const probeSarvam = async (): Promise<LiveKeyProbeResult> => {
      const key = this.getActiveSarvamKey();
      if (!key) {
        return {
          envKeyName: 'SARVAM_API_KEY',
          provider: 'SARVAM_AI',
          configured: false,
          ok: false,
          statusCode: null,
          latencyMs: 0,
          message: 'SARVAM_API_KEY is not configured.',
          checkedAt,
        };
      }
      const t0 = Date.now();
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10_000);
      try {
        const res = await fetch('https://api.sarvam.ai/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'api-subscription-key': key,
          },
          body: JSON.stringify({
            model: 'sarvam-105b-conversations',
            messages: [{ role: 'user', content: 'ok' }],
            max_tokens: 4,
          }),
          signal: controller.signal,
        });
        const latencyMs = Date.now() - t0;
        const ok = res.ok;
        const message =
          res.status === 200
            ? 'Sarvam AI active — credits available (TTS, STT, Chat ready).'
            : res.status === 402
              ? 'HTTP 402 — Sarvam AI credits exhausted. Top up or replace key.'
              : res.status === 401 || res.status === 403
                ? 'HTTP 401/403 — Invalid Sarvam API key.'
                : `Sarvam returned HTTP ${res.status}.`;
        this.record({
          provider: 'SARVAM_AI',
          service: 'chat',
          envKeyName: 'SARVAM_API_KEY',
          model: 'sarvam-105b-conversations',
          statusCode: res.status,
          success: ok,
          latencyMs,
          inputUnits: 2,
          outputUnits: ok ? 4 : 0,
          unitType: 'tokens',
          errorCode: ok ? null : `HTTP_${res.status}`,
          actorRole: 'ADMIN',
        });
        return {
          envKeyName: 'SARVAM_API_KEY',
          provider: 'SARVAM_AI',
          configured: true,
          ok,
          statusCode: res.status,
          latencyMs,
          message,
          checkedAt,
        };
      } catch {
        return {
          envKeyName: 'SARVAM_API_KEY',
          provider: 'SARVAM_AI',
          configured: true,
          ok: false,
          statusCode: 504,
          latencyMs: Date.now() - t0,
          message: 'Sarvam API unreachable or timed out.',
          checkedAt,
        };
      } finally {
        clearTimeout(timer);
      }
    };

    const probeResend = async (): Promise<LiveKeyProbeResult> => {
      const key = (process.env.RESEND_API_KEY || '').trim();
      if (!key) {
        return {
          envKeyName: 'RESEND_API_KEY',
          provider: 'RESEND',
          configured: false,
          ok: false,
          statusCode: null,
          latencyMs: 0,
          message: 'RESEND_API_KEY is not configured.',
          checkedAt,
        };
      }
      const t0 = Date.now();
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      try {
        const res = await fetch('https://api.resend.com/domains', {
          headers: { Authorization: `Bearer ${key}` },
          signal: controller.signal,
        });
        const latencyMs = Date.now() - t0;
        const ok = res.ok || res.status === 403; // send-only Resend keys return 403 on /domains (key is valid)
        const message = res.ok
          ? 'Resend API key verified & healthy.'
          : res.status === 403
            ? 'Resend send-only API key accepted (restricted to email sending).'
            : res.status === 401
              ? 'HTTP 401 — Invalid Resend API key.'
              : `Resend returned HTTP ${res.status}.`;
        return {
          envKeyName: 'RESEND_API_KEY',
          provider: 'RESEND',
          configured: true,
          ok,
          statusCode: res.status,
          latencyMs,
          message,
          checkedAt,
        };
      } catch {
        return {
          envKeyName: 'RESEND_API_KEY',
          provider: 'RESEND',
          configured: true,
          ok: false,
          statusCode: 504,
          latencyMs: Date.now() - t0,
          message: 'Resend API unreachable.',
          checkedAt,
        };
      } finally {
        clearTimeout(timer);
      }
    };

    const probeGemini = async (): Promise<LiveKeyProbeResult> => {
      const key = (process.env.GEMINI_API_KEY || '').trim();
      if (!key) {
        return {
          envKeyName: 'GEMINI_API_KEY',
          provider: 'GEMINI',
          configured: false,
          ok: true,
          statusCode: null,
          latencyMs: 0,
          message: 'Optional key not set (Sarvam AI is primary).',
          checkedAt,
        };
      }
      const t0 = Date.now();
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`,
          { signal: controller.signal },
        );
        const latencyMs = Date.now() - t0;
        return {
          envKeyName: 'GEMINI_API_KEY',
          provider: 'GEMINI',
          configured: true,
          ok: res.ok,
          statusCode: res.status,
          latencyMs,
          message: res.ok ? 'Gemini API key verified & active.' : `Gemini returned HTTP ${res.status}.`,
          checkedAt,
        };
      } catch {
        return {
          envKeyName: 'GEMINI_API_KEY',
          provider: 'GEMINI',
          configured: true,
          ok: false,
          statusCode: 504,
          latencyMs: Date.now() - t0,
          message: 'Gemini API unreachable.',
          checkedAt,
        };
      } finally {
        clearTimeout(timer);
      }
    };

    const probeGoogleOauth = async (): Promise<LiveKeyProbeResult> => {
      const configured = Boolean(
        (process.env.GOOGLE_CLIENT_ID || '').trim() &&
          (process.env.GOOGLE_CLIENT_SECRET || '').trim(),
      );
      if (!configured) {
        return {
          envKeyName: 'GOOGLE_CLIENT_SECRET',
          provider: 'GOOGLE_OAUTH',
          configured: false,
          ok: false,
          statusCode: null,
          latencyMs: 0,
          message: 'Google OAuth credentials are not configured.',
          checkedAt,
        };
      }
      const t0 = Date.now();
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      try {
        const res = await fetch('https://accounts.google.com/.well-known/openid-configuration', {
          signal: controller.signal,
        });
        const latencyMs = Date.now() - t0;
        return {
          envKeyName: 'GOOGLE_CLIENT_SECRET',
          provider: 'GOOGLE_OAUTH',
          configured: true,
          ok: res.ok,
          statusCode: res.status,
          latencyMs,
          message: res.ok
            ? 'Google OAuth credentials configured & OpenID endpoint reachable.'
            : `Google OpenID endpoint returned HTTP ${res.status}.`,
          checkedAt,
        };
      } catch {
        return {
          envKeyName: 'GOOGLE_CLIENT_SECRET',
          provider: 'GOOGLE_OAUTH',
          configured: true,
          ok: false,
          statusCode: 504,
          latencyMs: Date.now() - t0,
          message: 'Google OpenID discovery endpoint unreachable.',
          checkedAt,
        };
      } finally {
        clearTimeout(timer);
      }
    };

    const results = await Promise.all([
      probeSarvam(),
      probeResend(),
      probeGoogleOauth(),
      probeGemini(),
      probeDb(),
    ]);

    for (const r of results) {
      this.lastProbes.set(r.envKeyName, r);
    }

    return results;
  }
}

@Controller('admin/api-usage')
@UseGuards(JwtCookieAuthGuard, RbacGuard)
export class AdminApiUsageController {
  constructor(
    private readonly usage: ApiUsageService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  @RequireRoles('ADMIN')
  async getDashboard(@Query('range') range: string | undefined, @Req() req: AuthenticatedRequest) {
    const data = await this.usage.getDashboard(range);
    return {
      success: true,
      data,
      meta: { requestId: req.requestId },
    };
  }

  @Post('probe')
  @RequireRoles('ADMIN')
  @HttpCode(HttpStatus.OK)
  async probeKeys(@Req() req: AuthenticatedRequest) {
    const results = await this.usage.probeAllKeys();
    await this.audit.record({
      actorUserId: req.principal!.userId,
      actorRoleSnapshot: 'ADMIN',
      action: 'ADMIN_API_KEYS_PROBED',
      resourceType: 'API_KEYS',
      outcome: 'SUCCESS',
      reasonCode: 'LIVE_HEALTH_CHECK',
      requestId: req.requestId,
      ip: req.ip,
      userAgent: req.header('user-agent') || undefined,
      metadata: {
        probedCount: results.length,
        healthyCount: results.filter((r) => r.ok).length,
        summary: results
          .map((r) => `${r.envKeyName}:${r.ok ? 'OK' : 'FAIL'}(${r.statusCode ?? 'N/A'})`)
          .join(', '),
      },
    });

    return {
      success: true,
      data: results,
      meta: { requestId: req.requestId },
    };
  }
}

@Global()
@Module({
  imports: [forwardRef(() => AuthModule)],
  controllers: [AdminApiUsageController],
  providers: [ApiUsageService],
  exports: [ApiUsageService],
})
export class ApiUsageModule {}
