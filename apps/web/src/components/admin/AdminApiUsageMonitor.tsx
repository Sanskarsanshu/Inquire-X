'use client';

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import {
  Activity,
  AlertTriangle,
  ChartArea,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  KeyRound,
  Loader2,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  Table2,
  Zap,
} from 'lucide-react';
import {
  BlockButton,
  IconButton,
  focusRing,
  useBlockReducedMotion,
  useElementWidth,
} from '@/components/ui/app-dashboard-shell-utils/app-block-kit';
import { cn } from '@/lib/utils';
import {
  ApiClientError,
  adminApi,
  type AdminApiUsageDashboard,
  type AdminApiUsageRange,
} from '@/lib/api';

type UsageMetricKey = 'total' | 'tts' | 'stt' | 'chat' | 'errors';

const RANGES: { id: AdminApiUsageRange; label: string; long: string }[] = [
  { id: '24h', label: '24H', long: 'Last 24 hours' },
  { id: '7d', label: '7D', long: 'Last 7 days' },
  { id: '30d', label: '30D', long: 'Last 30 days' },
  { id: 'all', label: '12M', long: 'Last 12 months' },
];

const METRICS: { id: UsageMetricKey; label: string }[] = [
  { id: 'total', label: 'All Calls' },
  { id: 'tts', label: 'TTS' },
  { id: 'stt', label: 'STT' },
  { id: 'chat', label: 'Chat' },
  { id: 'errors', label: 'Errors' },
];

function fmtNum(v: number): string {
  return Math.round(v).toLocaleString('en-US');
}

function fmtBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function fmtUnits(input: number, output: number, unitType: string): string {
  if (unitType === 'bytes') return `${fmtBytes(input)}${output > 0 ? ` → ${fmtNum(output)} ch` : ''}`;
  if (unitType === 'chars') return `${fmtNum(input)} chars${output > 0 ? ` (${fmtBytes(output)})` : ''}`;
  if (unitType === 'tokens') return `${fmtNum(input + output)} tok`;
  if (unitType === 'emails') return `${fmtNum(input)} email${input === 1 ? '' : 's'}`;
  if (unitType === 'logins') return `${fmtNum(input)} login${input === 1 ? '' : 's'}`;
  return `${fmtNum(input)} req`;
}

function smoothPath(pts: number[][]): string {
  if (pts.length < 2) return '';
  const n = pts.length;
  const dx: number[] = [];
  const slope: number[] = [];
  for (let i = 0; i < n - 1; i += 1) {
    dx.push(pts[i + 1][0] - pts[i][0]);
    slope.push((pts[i + 1][1] - pts[i][1]) / (dx[i] || 1));
  }
  const m: number[] = [slope[0]];
  for (let i = 1; i < n - 1; i += 1) {
    m.push(
      slope[i - 1] * slope[i] <= 0
        ? 0
        : (3 * (dx[i - 1] + dx[i])) /
            ((2 * dx[i] + dx[i - 1]) / slope[i - 1] + (dx[i] + 2 * dx[i - 1]) / slope[i]),
    );
  }
  m.push(slope[n - 2]);
  let d = `M ${pts[0][0].toFixed(2)} ${pts[0][1].toFixed(2)}`;
  for (let i = 0; i < n - 1; i += 1) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[i + 1];
    const h = dx[i] / 3;
    d += ` C ${(x0 + h).toFixed(2)} ${(y0 + m[i] * h).toFixed(2)}, ${(x1 - h).toFixed(2)} ${(y1 - m[i + 1] * h).toFixed(2)}, ${x1.toFixed(2)} ${y1.toFixed(2)}`;
  }
  return d;
}

function niceMax(value: number): number {
  if (value <= 4) return 4;
  const exp = Math.pow(10, Math.floor(Math.log10(value)));
  const f = value / exp;
  const nice = f <= 1 ? 1 : f <= 2 ? 2 : f <= 4 ? 4 : f <= 5 ? 5 : f <= 8 ? 8 : 10;
  return nice * exp;
}

function keyStatusMeta(status: AdminApiUsageDashboard['keys'][number]['status']) {
  switch (status) {
    case 'healthy':
      return { label: 'Healthy', ink: 'var(--blk-success)', soft: 'var(--blk-success-soft)' };
    case 'quota_exhausted':
      return { label: 'Out of Credits (402)', ink: 'var(--blk-error)', soft: 'var(--blk-error-soft)' };
    case 'auth_error':
      return { label: 'Invalid Key (401/403)', ink: 'var(--blk-error)', soft: 'var(--blk-error-soft)' };
    case 'degraded':
      return { label: 'Degraded', ink: 'var(--blk-warning)', soft: 'var(--blk-warning-soft)' };
    default:
      return {
        label: 'Not Set',
        ink: 'var(--bjork-text-muted)',
        soft: 'var(--bjork-surface-active)',
      };
  }
}

export function AdminApiUsageMonitor({
  onAuditRefresh,
}: {
  onAuditRefresh?: () => void;
}) {
  const [range, setRange] = useState<AdminApiUsageRange>('7d');
  const [metric, setMetric] = useState<UsageMetricKey>('total');
  const [data, setData] = useState<AdminApiUsageDashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [probing, setProbing] = useState(false);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Feed filters
  const [feedQuery, setFeedQuery] = useState('');
  const [serviceFilter, setServiceFilter] = useState<string>('all');
  const [outcomeFilter, setOutcomeFilter] = useState<'all' | 'ok' | 'err' | 'cache'>('all');
  const [page, setPage] = useState(0);

  const loadUsage = useCallback(async (targetRange: AdminApiUsageRange) => {
    setLoading(true);
    try {
      const res = await adminApi.apiUsage(targetRange);
      setData(res);
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof ApiClientError ? err.message : 'Unable to load API usage metrics.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadUsage(range);
  }, [loadUsage, range]);

  const handleRunLiveProbe = async () => {
    if (probing) return;
    setProbing(true);
    setBanner(null);
    try {
      const probes = await adminApi.probeApiKeys();
      const failed = probes.filter((p) => p.configured && !p.ok);
      if (failed.length === 0) {
        setBanner({
          type: 'ok',
          text: `Live check passed — all configured API keys (${probes.filter((p) => p.configured).length}) are healthy and responsive.`,
        });
      } else {
        setBanner({
          type: 'err',
          text: `${failed.map((f) => `${f.envKeyName}: ${f.message}`).join(' · ')}`,
        });
      }
      await loadUsage(range);
      onAuditRefresh?.();
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof ApiClientError ? err.message : 'Live key probe failed.',
      });
    } finally {
      setProbing(false);
    }
  };

  const handleExportCsv = () => {
    if (!data) return;
    const header = [
      'Timestamp',
      'Provider',
      'Service',
      'EnvKey',
      'Model',
      'Status',
      'Success',
      'CacheHit',
      'LatencyMs',
      'InputUnits',
      'OutputUnits',
      'UnitType',
      'ErrorCode',
    ];
    const rows = data.recentEvents.map((e) =>
      [
        `"${e.createdAt}"`,
        `"${e.provider}"`,
        `"${e.service}"`,
        `"${e.envKeyName}"`,
        `"${e.model ?? ''}"`,
        e.statusCode ?? '',
        e.success,
        e.cacheHit,
        e.latencyMs,
        e.inputUnits,
        e.outputUnits,
        `"${e.unitType}"`,
        `"${e.errorCode ?? ''}"`,
      ].join(','),
    );
    const csv = [header.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `inquire-x-api-usage-${range}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const filteredEvents = useMemo(() => {
    const list = data?.recentEvents ?? [];
    const q = feedQuery.trim().toLowerCase();
    return list.filter((e) => {
      if (serviceFilter !== 'all' && e.service !== serviceFilter) return false;
      if (outcomeFilter === 'ok' && !e.success) return false;
      if (outcomeFilter === 'err' && e.success) return false;
      if (outcomeFilter === 'cache' && !e.cacheHit) return false;
      if (!q) return true;
      return (
        e.envKeyName.toLowerCase().includes(q) ||
        e.provider.toLowerCase().includes(q) ||
        e.service.toLowerCase().includes(q) ||
        (e.model ?? '').toLowerCase().includes(q) ||
        (e.errorCode ?? '').toLowerCase().includes(q)
      );
    });
  }, [data?.recentEvents, feedQuery, outcomeFilter, serviceFilter]);

  const PAGE_SIZE = 10;
  const pages = Math.max(1, Math.ceil(filteredEvents.length / PAGE_SIZE));
  const curPage = Math.min(page, pages - 1);
  const visibleEvents = filteredEvents.slice(curPage * PAGE_SIZE, curPage * PAGE_SIZE + PAGE_SIZE);

  const summary = data?.summary;
  const timeline = data?.timeline ?? [];
  const rangeLong = RANGES.find((r) => r.id === range)?.long ?? 'Last 7 days';

  const sparkTotal = timeline.map((p) => p.total);
  const sparkErr = timeline.map((p) => p.errors);
  const sparkCache = timeline.map((p) => p.cacheHits);
  const sparkTtsStt = timeline.map((p) => p.tts + p.stt);

  return (
    <div className="flex flex-col gap-5">
      {/* Top Header + RangeControl + Live Probe + Export */}
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h1 className="font-bjork-display text-[26px] font-bold italic leading-none tracking-[-0.02em] text-[color:var(--bjork-text)] sm:text-[30px]">
            API Keys &amp; Usage
          </h1>
          <p className="mt-2 text-[13px] text-[color:var(--bjork-text-muted)]">
            {rangeLong} · live monitoring across Sarvam TTS, STT, Chat, Translate, Resend Email,
            Google OAuth &amp; Neon DB (keys are always masked)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <UsageRangeControl
            value={range}
            onChange={(next) => {
              setRange(next);
              setPage(0);
            }}
          />
          <button
            type="button"
            disabled={probing}
            onClick={() => void handleRunLiveProbe()}
            className="inline-flex h-8 items-center gap-1.5 rounded-[10px] px-3 text-[12px] font-semibold transition-opacity hover:opacity-90 disabled:opacity-50"
            style={{
              background: 'var(--blk-accent-fill)',
              color: 'var(--blk-accent-fill-ink)',
            }}
          >
            {probing ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <Zap className="size-3.5" />
            )}
            <span>{probing ? 'Checking Keys…' : 'Run Live Key Check'}</span>
          </button>
          <BlockButton variant="secondary" size="sm" onClick={handleExportCsv} disabled={!data}>
            <Download aria-hidden="true" />
            Export
          </BlockButton>
          <IconButton
            label="Refresh usage data"
            size="sm"
            onClick={() => void loadUsage(range)}
          >
            <RefreshCw className={cn('size-3.5', loading && 'animate-spin')} />
          </IconButton>
        </div>
      </div>

      {/* Probe / Status Banner */}
      {banner && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-[14px] border px-4 py-2.5 text-xs font-medium"
          style={
            banner.type === 'ok'
              ? {
                  background: 'var(--blk-success-soft)',
                  color: 'var(--blk-success)',
                  borderColor: 'var(--blk-success)',
                }
              : {
                  background: 'var(--blk-error-soft)',
                  color: 'var(--blk-error)',
                  borderColor: 'var(--blk-error)',
                }
          }
        >
          {banner.type === 'ok' ? (
            <CheckCircle2 className="size-4 shrink-0" />
          ) : (
            <ShieldAlert className="size-4 shrink-0" />
          )}
          <span>{banner.text}</span>
        </div>
      )}

      {/* Automatic Quota / Error Alerts */}
      {data && data.alerts.length > 0 && (
        <div className="space-y-2">
          {data.alerts.map((al, idx) => (
            <div
              key={`${al.envKeyName}-${idx}`}
              className="flex flex-wrap items-start justify-between gap-2 rounded-[14px] border px-4 py-3 text-xs"
              style={
                al.severity === 'critical'
                  ? {
                      background: 'var(--blk-error-soft)',
                      color: 'var(--blk-error)',
                      borderColor: 'var(--blk-error)',
                    }
                  : {
                      background: 'var(--blk-warning-soft)',
                      color: 'var(--blk-warning)',
                      borderColor: 'var(--blk-warning)',
                    }
              }
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                <div>
                  <p className="font-semibold">{al.title}</p>
                  <p className="mt-0.5 opacity-90">{al.detail}</p>
                </div>
              </div>
              <span className="font-mono text-[11px] opacity-80">{al.envKeyName}</span>
            </div>
          ))}
        </div>
      )}

      {/* 4 Sparkline KPI Cards */}
      <section
        aria-label="API usage key metrics"
        className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4"
      >
        <UsageKpiCard
          label="Total API calls"
          value={fmtNum(summary?.totalCalls ?? 0)}
          pill={`${fmtNum(summary?.liveUpstreamCalls ?? 0)} upstream`}
          pillGood={true}
          sub={`${fmtNum(summary?.cacheHits ?? 0)} served free from cache`}
          spark={sparkTotal}
        />
        <UsageKpiCard
          label="Success rate"
          value={`${(summary?.successRatePct ?? 100).toFixed(1)}%`}
          pill={
            (summary?.quota402Count ?? 0) > 0
              ? `${summary?.quota402Count} HTTP 402`
              : `${summary?.failedCalls ?? 0} errors`
          }
          pillGood={(summary?.failedCalls ?? 0) === 0}
          sub={`${summary?.rateLimit429Count ?? 0} rate limits (429) in window`}
          spark={sparkErr.map((e) => Math.max(0, 100 - e * 10))}
        />
        <UsageKpiCard
          label="Avg / p95 latency"
          value={`${fmtNum(summary?.avgLatencyMs ?? 0)} ms`}
          pill={`p95 ${fmtNum(summary?.p95LatencyMs ?? 0)} ms`}
          pillGood={(summary?.avgLatencyMs ?? 0) < 2500}
          sub="Live upstream response time (excludes cache)"
          spark={sparkTtsStt}
        />
        <UsageKpiCard
          label="Cache savings & volume"
          value={`${(summary?.cacheSavingsPct ?? 0).toFixed(1)}%`}
          pill={`${fmtNum(summary?.totalChars ?? 0)} ch`}
          pillGood={true}
          sub={`${fmtNum(summary?.totalTokens ?? 0)} tok · ${fmtBytes(summary?.totalAudioBytes ?? 0)} audio`}
          spark={sparkCache}
        />
      </section>

      {/* Configured API Keys Vault Grid */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-[14px] font-semibold text-[color:var(--bjork-text)]">
            <KeyRound className="size-4 text-[color:var(--blk-accent-ink)]" />
            <span>Monitored API Keys ({data?.keys.length ?? 5})</span>
          </h2>
          <span className="text-[11.5px] text-[color:var(--bjork-text-muted)]">
            Raw secrets are never stored in the database or sent to the browser
          </span>
        </div>

        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {(data?.keys ?? []).map((k) => {
            const st = keyStatusMeta(k.status);
            return (
              <article
                key={k.envKeyName}
                className="flex flex-col justify-between rounded-[16px] border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] p-4 shadow-[var(--bjork-shadow-surface)]"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-[13.5px] font-semibold text-[color:var(--bjork-text)]">
                        {k.label}
                      </p>
                      <p className="mt-0.5 font-mono text-[11px] text-[color:var(--bjork-text-muted)]">
                        {k.envKeyName}
                      </p>
                    </div>
                    <span
                      className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold"
                      style={{ background: st.soft, color: st.ink }}
                    >
                      <span className="size-1.5 rounded-full" style={{ background: st.ink }} />
                      {st.label}
                    </span>
                  </div>

                  <div className="mt-3 flex items-center justify-between rounded-[10px] border border-[color:var(--bjork-border)] bg-[var(--bjork-panel)] px-2.5 py-1.5 font-mono text-[11px] text-[color:var(--bjork-text-medium)]">
                    <span className="truncate">{k.maskedKey ?? 'Not configured'}</span>
                    {k.avgLatencyMs > 0 && (
                      <span className="ml-2 shrink-0 text-[10.5px] text-[color:var(--bjork-text-soft)]">
                        {k.avgLatencyMs} ms
                      </span>
                    )}
                  </div>

                  <div className="mt-2.5 flex flex-wrap gap-1">
                    {k.services.map((svc) => (
                      <span
                        key={svc}
                        className="rounded-md bg-[var(--bjork-surface-muted)] px-2 py-0.5 text-[10.5px] text-[color:var(--bjork-text-medium)]"
                      >
                        {svc}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="mt-3.5 border-t border-[color:var(--bjork-border)] pt-2.5 text-[11px] text-[color:var(--bjork-text-muted)]">
                  <div className="flex items-center justify-between">
                    <span>
                      <strong className="text-[color:var(--bjork-text)]">
                        {fmtNum(k.totalCalls)}
                      </strong>{' '}
                      calls ({k.cacheHits} cached · {k.failedCalls} err)
                    </span>
                    <span>
                      {k.lastUsedAt
                        ? new Date(k.lastUsedAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })
                        : 'Idle'}
                    </span>
                  </div>
                  {k.lastProbe && (
                    <p
                      className="mt-1 truncate text-[10.5px]"
                      style={{ color: k.lastProbe.ok ? 'var(--blk-success)' : 'var(--blk-error)' }}
                    >
                      Probe: {k.lastProbe.message}
                    </p>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* Main Usage Area Chart + Per-Service Breakdown */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <ApiTrafficChart
          key={`${range}-${metric}`}
          timeline={timeline}
          metric={metric}
          onMetricChange={setMetric}
          rangeLabel={rangeLong}
        />

        <section className="flex min-w-0 flex-col rounded-[16px] border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] p-4 shadow-[var(--bjork-shadow-surface)]">
          <div className="flex items-baseline justify-between">
            <h2 className="text-[13.5px] font-semibold text-[color:var(--bjork-text)]">
              Usage by service
            </h2>
            <span className="font-mono text-[11.5px] tabular-nums text-[color:var(--bjork-text-muted)]">
              {fmtNum(summary?.totalCalls ?? 0)} calls
            </span>
          </div>

          <ul className="mt-3.5 flex flex-1 flex-col gap-3">
            {(data?.services ?? []).map((svc, idx) => {
              const peak = Math.max(1, ...(data?.services ?? []).map((s) => s.totalCalls));
              const barPct = svc.totalCalls > 0 ? Math.max(5, (svc.totalCalls / peak) * 100) : 0;
              return (
                <li key={svc.id} className="space-y-1">
                  <div className="flex items-baseline justify-between gap-2 text-[12px]">
                    <span className="truncate font-medium text-[color:var(--bjork-text)]">
                      {svc.label}
                    </span>
                    <span className="shrink-0 font-mono text-[11px] tabular-nums text-[color:var(--bjork-text-medium)]">
                      {fmtNum(svc.totalCalls)}
                      {svc.failedCalls > 0 && (
                        <span className="ml-1" style={{ color: 'var(--blk-error)' }}>
                          ({svc.failedCalls} err)
                        </span>
                      )}
                    </span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-[var(--bjork-surface-active)]">
                    <div
                      className="h-full rounded-full transition-all duration-500"
                      style={{
                        width: `${barPct}%`,
                        background: 'var(--bjork-accent)',
                        opacity: Math.max(0.32, 1 - idx * 0.1),
                      }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[10.5px] text-[color:var(--bjork-text-muted)]">
                    <span>{fmtUnits(svc.inputUnits, svc.outputUnits, svc.unitType)}</span>
                    <span>
                      {svc.avgLatencyMs > 0 ? `${svc.avgLatencyMs} ms` : '—'}
                      {svc.cacheHits > 0 ? ` · ${svc.cacheHits} cached` : ''}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      </div>

      {/* Live API Call Feed Table */}
      <section className="min-w-0 rounded-[16px] border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] shadow-[var(--bjork-shadow-surface)]">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 pb-3 pt-4">
          <div className="flex items-baseline gap-2">
            <h2 className="flex items-center gap-1.5 text-[13.5px] font-semibold text-[color:var(--bjork-text)]">
              <Activity className="size-3.5 text-[color:var(--blk-accent-ink)]" />
              <span>Recent API Calls</span>
            </h2>
            <span className="font-mono text-[11.5px] tabular-nums text-[color:var(--bjork-text-soft)]">
              {filteredEvents.length}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="relative flex items-center">
              <Search className="pointer-events-none absolute left-2.5 size-3.5 text-[color:var(--bjork-text-soft)]" />
              <input
                type="search"
                value={feedQuery}
                onChange={(e) => {
                  setFeedQuery(e.target.value);
                  setPage(0);
                }}
                placeholder="Search model, key, error…"
                className="h-7 w-[180px] rounded-full border border-[color:var(--bjork-border)] bg-[var(--bjork-field)] pl-7 pr-3 text-[12px] text-[color:var(--bjork-text)] outline-none placeholder:text-[color:var(--bjork-text-soft)] focus-visible:border-[color:var(--bjork-accent)]"
              />
            </label>

            <select
              aria-label="Filter by service"
              value={serviceFilter}
              onChange={(e) => {
                setServiceFilter(e.target.value);
                setPage(0);
              }}
              className="h-7 rounded-full border border-[color:var(--bjork-border)] bg-[var(--bjork-field)] px-2.5 text-[12px] text-[color:var(--bjork-text)] outline-none"
            >
              <option value="all">All Services</option>
              <option value="tts">TTS</option>
              <option value="stt">STT</option>
              <option value="chat">Chat LLM</option>
              <option value="translate">Translate</option>
              <option value="email">Resend Email</option>
              <option value="oauth_token">Google OAuth</option>
            </select>

            <div className="flex items-center gap-1" role="group" aria-label="Filter outcome">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'ok', label: 'OK' },
                  { id: 'err', label: 'Errors' },
                  { id: 'cache', label: 'Cached' },
                ] as const
              ).map((o) => (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => {
                    setOutcomeFilter(o.id);
                    setPage(0);
                  }}
                  className={cn(
                    'h-7 rounded-full border px-2.5 text-[11.5px] transition-colors',
                    outcomeFilter === o.id
                      ? 'border-[color:var(--bjork-border-strong)] bg-[var(--bjork-surface-active)] text-[color:var(--bjork-text)]'
                      : 'border-transparent text-[color:var(--bjork-text-muted)] hover:bg-[var(--bjork-surface-hover)]',
                  )}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse text-[12.5px]">
            <thead>
              <tr className="border-y border-[color:var(--bjork-border)] bg-[var(--bjork-panel)] text-left text-[11px] uppercase tracking-[0.06em] text-[color:var(--bjork-text-soft)]">
                <th className="px-3 py-2 font-medium">Timestamp</th>
                <th className="px-3 py-2 font-medium">Service &amp; Model</th>
                <th className="px-3 py-2 font-medium">API Key</th>
                <th className="px-3 py-2 font-medium">Status</th>
                <th className="px-3 py-2 font-medium">Usage</th>
                <th className="px-3 py-2 text-right font-medium">Latency</th>
              </tr>
            </thead>
            <tbody>
              {visibleEvents.map((ev) => (
                <tr
                  key={ev.id}
                  className="border-b border-[color:var(--bjork-border)] last:border-b-0 hover:bg-[var(--bjork-surface-hover)]"
                >
                  <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11.5px] text-[color:var(--bjork-text-muted)]">
                    {new Date(ev.createdAt).toLocaleString()}
                  </td>
                  <td className="px-3 py-2.5">
                    <span className="font-semibold uppercase text-[color:var(--bjork-text)]">
                      {ev.service}
                    </span>
                    {ev.model && (
                      <span className="ml-1.5 font-mono text-[11px] text-[color:var(--bjork-text-muted)]">
                        {ev.model}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[11.5px] text-[color:var(--bjork-text-medium)]">
                    {ev.envKeyName}
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className="inline-flex items-center rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold"
                        style={
                          ev.success
                            ? { background: 'var(--blk-success-soft)', color: 'var(--blk-success)' }
                            : { background: 'var(--blk-error-soft)', color: 'var(--blk-error)' }
                        }
                      >
                        {ev.statusCode ?? (ev.success ? 200 : 'ERR')}
                      </span>
                      {ev.cacheHit && (
                        <span
                          className="inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[10.5px] font-medium"
                          style={{
                            background: 'var(--bjork-accent-soft)',
                            color: 'var(--blk-accent-ink)',
                          }}
                        >
                          <Sparkles className="size-2.5" />
                          CACHE
                        </span>
                      )}
                      {ev.errorCode && (
                        <span className="font-mono text-[10.5px]" style={{ color: 'var(--blk-error)' }}>
                          {ev.errorCode}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[11.5px] text-[color:var(--bjork-text-medium)]">
                    {fmtUnits(ev.inputUnits, ev.outputUnits, ev.unitType)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono text-[11.5px] tabular-nums text-[color:var(--bjork-text-medium)]">
                    {ev.cacheHit ? '1 ms' : `${fmtNum(ev.latencyMs)} ms`}
                  </td>
                </tr>
              ))}
              {visibleEvents.length === 0 && (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-10 text-center text-xs text-[color:var(--bjork-text-muted)]"
                  >
                    {loading
                      ? 'Loading API usage events…'
                      : 'No API calls recorded in this window yet. Click "Run Live Key Check" or use Voice/Chat/TTS to see live telemetry appear instantly.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-[color:var(--bjork-border)] px-4 py-2.5 text-[12px] text-[color:var(--bjork-text-muted)]">
          <span className="tabular-nums">
            {filteredEvents.length === 0
              ? '0 calls'
              : `${curPage * PAGE_SIZE + 1}–${Math.min(filteredEvents.length, (curPage + 1) * PAGE_SIZE)} of ${filteredEvents.length}`}
          </span>
          <div className="flex items-center gap-1">
            <IconButton
              label="Previous page"
              size="sm"
              disabled={curPage === 0}
              onClick={() => setPage(curPage - 1)}
            >
              <ChevronLeft />
            </IconButton>
            <span className="min-w-[4.5ch] text-center font-mono tabular-nums">
              {curPage + 1}/{pages}
            </span>
            <IconButton
              label="Next page"
              size="sm"
              disabled={curPage >= pages - 1}
              onClick={() => setPage(curPage + 1)}
            >
              <ChevronRight />
            </IconButton>
          </div>
        </div>
      </section>
    </div>
  );
}

/* ── Subcomponents (RangeControl, Sparkline KPI, Interactive Area Chart) ─ */
function UsageRangeControl({
  value,
  onChange,
}: {
  value: AdminApiUsageRange;
  onChange: (r: AdminApiUsageRange) => void;
}) {
  const index = RANGES.findIndex((r) => r.id === value);
  return (
    <div
      role="radiogroup"
      aria-label="Usage date range"
      className="relative inline-grid grid-cols-4 rounded-[11px] border border-[color:var(--bjork-border)] bg-[var(--bjork-field-inset)] p-[3px] shadow-[var(--bjork-shadow-inset)]"
    >
      <span
        aria-hidden="true"
        className="absolute inset-y-[3px] left-[3px] w-[calc((100%-6px)/4)] rounded-[8px] bg-[var(--bjork-surface)] shadow-[var(--bjork-shadow-surface),0_0_0_1px_var(--bjork-border)] transition-transform duration-[220ms] ease-[cubic-bezier(0.23,1,0.32,1)]"
        style={{ transform: `translateX(${index * 100}%)` }}
      />
      {RANGES.map((r) => (
        <button
          key={r.id}
          type="button"
          role="radio"
          aria-checked={r.id === value}
          onClick={() => onChange(r.id)}
          className={cn(
            'relative z-10 h-7 min-w-[44px] cursor-pointer rounded-[8px] px-2 font-mono text-[11.5px] font-medium tabular-nums transition-colors',
            r.id === value
              ? 'text-[color:var(--bjork-text)]'
              : 'text-[color:var(--bjork-text-muted)] hover:text-[color:var(--bjork-text)]',
            focusRing,
          )}
        >
          {r.label}
        </button>
      ))}
    </div>
  );
}

function UsageKpiCard({
  label,
  value,
  pill,
  pillGood,
  sub,
  spark,
}: {
  label: string;
  value: string;
  pill: string;
  pillGood: boolean;
  sub: string;
  spark: number[];
}) {
  const w = 74;
  const h = 30;
  const safe = spark.length >= 2 ? spark : [0, spark[0] ?? 0];
  const min = Math.min(...safe);
  const max = Math.max(...safe);
  const pts = safe.map((v, i) => [
    (i / (safe.length - 1)) * (w - 4) + 2,
    h - 4 - ((v - min) / (max - min || 1)) * (h - 8),
  ]);
  const d = smoothPath(pts);
  const last = pts[pts.length - 1];
  const gid = useId();

  return (
    <article className="flex min-w-0 flex-col rounded-[16px] border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] p-4 shadow-[var(--bjork-shadow-surface)]">
      <h3 className="text-[12.5px] font-medium text-[color:var(--bjork-text-muted)]">{label}</h3>
      <div className="mt-3 flex items-end justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-[24px] font-semibold leading-none tracking-[-0.03em] tabular-nums text-[color:var(--bjork-text)]">
            {value}
          </p>
          <span
            className="mt-2 inline-flex rounded-[6px] px-1.5 py-[2px] font-mono text-[10.5px] font-medium tabular-nums"
            style={{
              background: pillGood ? 'var(--blk-success-soft)' : 'var(--blk-error-soft)',
              color: pillGood ? 'var(--blk-success)' : 'var(--blk-error)',
            }}
          >
            {pill}
          </span>
        </div>
        <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="shrink-0 overflow-visible" aria-hidden="true">
          <defs>
            <linearGradient id={gid} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="var(--bjork-text)" stopOpacity="0.1" />
              <stop offset="1" stopColor="var(--bjork-text)" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d={`${d} L ${last[0]} ${h} L ${pts[0][0]} ${h} Z`} fill={`url(#${gid})`} />
          <path d={d} fill="none" stroke="var(--bjork-text-soft)" strokeWidth="1.5" strokeLinecap="round" />
          <circle
            cx={last[0]}
            cy={last[1]}
            r="2.6"
            fill={pillGood ? 'var(--blk-success)' : 'var(--blk-error)'}
            stroke="var(--bjork-surface)"
            strokeWidth="1.4"
          />
        </svg>
      </div>
      <p className="mt-2 truncate text-[11px] text-[color:var(--bjork-text-muted)]">{sub}</p>
    </article>
  );
}

const TRAFFIC_H = 236;
const TRAFFIC_PAD = { top: 16, right: 14, bottom: 28, left: 44 };

function ApiTrafficChart({
  timeline,
  metric,
  onMetricChange,
  rangeLabel,
}: {
  timeline: AdminApiUsageDashboard['timeline'];
  metric: UsageMetricKey;
  onMetricChange: (m: UsageMetricKey) => void;
  rangeLabel: string;
}) {
  const [mode, setMode] = useState<'chart' | 'table'>('chart');
  const [hover, setHover] = useState<number | null>(null);
  const plotRef = useRef<HTMLDivElement>(null);
  const width = useElementWidth(plotRef);
  const reduce = useBlockReducedMotion();
  const [revealed, setRevealed] = useState(false);
  const gradId = useId();
  const clipId = useId();

  useEffect(() => {
    if (reduce) return;
    const id = window.requestAnimationFrame(() => setRevealed(true));
    return () => window.cancelAnimationFrame(id);
  }, [reduce]);
  const shown = revealed || reduce;

  const safePoints =
    timeline.length > 0
      ? timeline
      : [{ label: 'Now', tick: 'Now', total: 0, tts: 0, stt: 0, chat: 0, other: 0, errors: 0, cacheHits: 0 }];

  const values = safePoints.map((p) => p[metric]);
  const total = values.reduce((s, v) => s + v, 0);
  const max = niceMax(Math.max(1, ...values) * 1.15);

  const w = Math.max(width, 280);
  const innerW = w - TRAFFIC_PAD.left - TRAFFIC_PAD.right;
  const innerH = TRAFFIC_H - TRAFFIC_PAD.top - TRAFFIC_PAD.bottom;
  const x = useCallback(
    (i: number) =>
      TRAFFIC_PAD.left +
      (safePoints.length === 1 ? innerW / 2 : (i / (safePoints.length - 1)) * innerW),
    [innerW, safePoints.length],
  );
  const y = (v: number) => TRAFFIC_PAD.top + innerH - (v / max) * innerH;

  const pts = values.map((v, i) => [x(i), y(v)]);
  const lineD = smoothPath(pts);
  const areaD = `${lineD} L ${x(safePoints.length - 1)} ${TRAFFIC_PAD.top + innerH} L ${x(0)} ${TRAFFIC_PAD.top + innerH} Z`;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => Math.round(t * max));
  const labelEvery = Math.ceil(safePoints.length / Math.max(2, Math.floor(innerW / 62)));

  const strokeColor = metric === 'errors' ? 'var(--blk-error)' : 'var(--bjork-accent)';

  const pickIndex = (clientX: number) => {
    const rect = plotRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const px = clientX - rect.left - TRAFFIC_PAD.left;
    return Math.max(
      0,
      Math.min(safePoints.length - 1, Math.round((px / innerW) * (safePoints.length - 1))),
    );
  };

  const onKeyDown = (event: ReactKeyboardEvent) => {
    const last = safePoints.length - 1;
    const at = hover ?? last;
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      setHover(Math.min(last, hover === null ? last : at + 1));
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      setHover(Math.max(0, hover === null ? last : at - 1));
    } else if (event.key === 'Escape') {
      setHover(null);
    }
  };

  const active = hover !== null ? safePoints[hover] : null;
  const tipLeft = hover !== null ? x(hover) : 0;
  const tipFlip = tipLeft > w - 190;

  return (
    <section className="flex min-w-0 flex-col rounded-[16px] border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] shadow-[var(--bjork-shadow-surface)]">
      <div className="flex flex-wrap items-start justify-between gap-3 px-4 pt-4">
        <div>
          <h2 className="text-[13.5px] font-semibold text-[color:var(--bjork-text)]">
            API Traffic &amp; Errors
          </h2>
          <p className="mt-1 flex items-baseline gap-2 text-[12px] text-[color:var(--bjork-text-muted)]">
            <span className="text-[20px] font-semibold tracking-[-0.025em] tabular-nums text-[color:var(--bjork-text)]">
              {fmtNum(total)}
            </span>
            <span>
              {METRICS.find((m) => m.id === metric)?.label} · {rangeLabel}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Traffic metric"
            className="flex items-center rounded-[9px] border border-[color:var(--bjork-border)] bg-[var(--bjork-panel)] p-[2px]"
          >
            {METRICS.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => onMetricChange(m.id)}
                className={cn(
                  'rounded-[7px] px-2 py-1 text-[11px] font-medium transition-colors',
                  metric === m.id
                    ? 'bg-[var(--bjork-surface)] text-[color:var(--bjork-text)] shadow-[var(--bjork-shadow-soft)]'
                    : 'text-[color:var(--bjork-text-muted)] hover:text-[color:var(--bjork-text)]',
                )}
              >
                {m.label}
              </button>
            ))}
          </div>

          <div className="flex rounded-[9px] border border-[color:var(--bjork-border)] p-[2px]">
            <IconButton
              label="Chart view"
              size="sm"
              pressed={mode === 'chart'}
              onClick={() => setMode('chart')}
              className="size-6 rounded-[7px] aria-pressed:bg-[var(--bjork-surface-active)]"
            >
              <ChartArea />
            </IconButton>
            <IconButton
              label="Table view"
              size="sm"
              pressed={mode === 'table'}
              onClick={() => setMode('table')}
              className="size-6 rounded-[7px] aria-pressed:bg-[var(--bjork-surface-active)]"
            >
              <Table2 />
            </IconButton>
          </div>
        </div>
      </div>

      {mode === 'chart' ? (
        <div
          ref={plotRef}
          tabIndex={0}
          role="img"
          aria-label="API usage traffic chart"
          onKeyDown={onKeyDown}
          onPointerMove={(e) => setHover(pickIndex(e.clientX))}
          onPointerLeave={() => setHover(null)}
          onBlur={() => setHover(null)}
          className="relative mx-1 mb-2 mt-2 cursor-crosshair rounded-[12px] outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--bjork-accent)]"
          style={{ height: TRAFFIC_H }}
        >
          {width > 0 && (
            <svg width={w} height={TRAFFIC_H} className="block overflow-visible" aria-hidden="true">
              <defs>
                <linearGradient id={gradId} x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0" stopColor={strokeColor} stopOpacity="0.24" />
                  <stop offset="1" stopColor={strokeColor} stopOpacity="0" />
                </linearGradient>
                <clipPath id={clipId}>
                  <rect
                    x={0}
                    y={0}
                    width={w}
                    height={TRAFFIC_H}
                    style={{
                      transformOrigin: `${TRAFFIC_PAD.left}px 0`,
                      transform: shown ? 'scaleX(1)' : 'scaleX(0)',
                      transition: !reduce
                        ? 'transform 700ms cubic-bezier(0.23,1,0.32,1)'
                        : 'none',
                    }}
                  />
                </clipPath>
              </defs>

              {ticks.map((t, idx) => (
                <g key={`${t}-${idx}`}>
                  <line
                    x1={TRAFFIC_PAD.left}
                    x2={w - TRAFFIC_PAD.right}
                    y1={y(t)}
                    y2={y(t)}
                    stroke="var(--bjork-border)"
                    strokeDasharray={t === 0 ? undefined : '2 4'}
                  />
                  <text
                    x={TRAFFIC_PAD.left - 8}
                    y={y(t)}
                    dy="0.32em"
                    textAnchor="end"
                    className="fill-[color:var(--bjork-text-soft)] font-mono text-[11px]"
                  >
                    {t}
                  </text>
                </g>
              ))}

              {safePoints.map((p, i) => {
                const last = safePoints.length - 1;
                const show =
                  i === last || (i % labelEvery === 0 && last - i >= labelEvery * 0.7);
                if (!show) return null;
                return (
                  <text
                    key={`${p.label}-${i}`}
                    x={x(i)}
                    y={TRAFFIC_H - 8}
                    textAnchor={i === 0 ? 'start' : i === last ? 'end' : 'middle'}
                    className="fill-[color:var(--bjork-text-soft)] font-mono text-[11px]"
                  >
                    {p.tick}
                  </text>
                );
              })}

              <g clipPath={`url(#${clipId})`}>
                <path d={areaD} fill={`url(#${gradId})`} />
                <path
                  d={lineD}
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </g>

              {hover !== null && (
                <g>
                  <line
                    x1={x(hover)}
                    x2={x(hover)}
                    y1={TRAFFIC_PAD.top}
                    y2={TRAFFIC_PAD.top + innerH}
                    stroke="var(--bjork-border-strong)"
                  />
                  <circle
                    cx={x(hover)}
                    cy={y(values[hover])}
                    r="4.5"
                    fill={strokeColor}
                    stroke="var(--bjork-surface)"
                    strokeWidth="2"
                  />
                </g>
              )}
            </svg>
          )}

          {active && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-2 z-10 w-[184px] rounded-[12px] border border-[color:var(--bjork-border)] bg-[var(--bjork-menu)] p-2.5 text-[11.5px] shadow-[var(--bjork-shadow-menu)] backdrop-blur-xl"
              style={{ left: tipFlip ? Math.max(8, tipLeft - 184 - 12) : tipLeft + 12 }}
            >
              <p className="font-medium text-[color:var(--bjork-text-muted)]">{active.label}</p>
              <dl className="mt-1.5 space-y-0.5 font-mono">
                <div className="flex justify-between">
                  <dt className="text-[color:var(--bjork-text-medium)]">Total</dt>
                  <dd className="text-[color:var(--bjork-text)]">{active.total}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[color:var(--bjork-text-medium)]">TTS / STT</dt>
                  <dd className="text-[color:var(--bjork-text)]">
                    {active.tts} / {active.stt}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[color:var(--bjork-text-medium)]">Chat / Other</dt>
                  <dd className="text-[color:var(--bjork-text)]">
                    {active.chat} / {active.other}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[color:var(--bjork-text-medium)]">Cached / Err</dt>
                  <dd>
                    <span style={{ color: 'var(--blk-success)' }}>{active.cacheHits}</span> /{' '}
                    <span style={{ color: active.errors > 0 ? 'var(--blk-error)' : undefined }}>
                      {active.errors}
                    </span>
                  </dd>
                </div>
              </dl>
            </div>
          )}
        </div>
      ) : (
        <div className="mx-1 mb-2 mt-2 max-h-[236px] overflow-auto rounded-[12px]">
          <table className="w-full text-[12px]">
            <thead className="sticky top-0 bg-[var(--bjork-surface)]">
              <tr className="text-left text-[10.5px] uppercase tracking-[0.06em] text-[color:var(--bjork-text-soft)]">
                <th className="px-3 py-2 font-medium">Bucket</th>
                <th className="px-2 py-2 text-right font-medium">Total</th>
                <th className="px-2 py-2 text-right font-medium">TTS</th>
                <th className="px-2 py-2 text-right font-medium">STT</th>
                <th className="px-2 py-2 text-right font-medium">Chat</th>
                <th className="px-2 py-2 text-right font-medium">Err</th>
              </tr>
            </thead>
            <tbody>
              {safePoints.map((p, i) => (
                <tr key={`${p.label}-${i}`} className="border-t border-[color:var(--bjork-border)]">
                  <td className="px-3 py-1.5 text-[color:var(--bjork-text-medium)]">{p.label}</td>
                  <td className="px-2 py-1.5 text-right font-mono">{p.total}</td>
                  <td className="px-2 py-1.5 text-right font-mono">{p.tts}</td>
                  <td className="px-2 py-1.5 text-right font-mono">{p.stt}</td>
                  <td className="px-2 py-1.5 text-right font-mono">{p.chat}</td>
                  <td
                    className="px-2 py-1.5 text-right font-mono"
                    style={{ color: p.errors > 0 ? 'var(--blk-error)' : undefined }}
                  >
                    {p.errors}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
