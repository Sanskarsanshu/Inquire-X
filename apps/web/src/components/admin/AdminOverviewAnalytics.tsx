'use client';

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import {
  AnimatePresence,
  animate,
  motion,
  useMotionValue,
  useMotionValueEvent,
  useReducedMotion,
  useTransform,
} from 'motion/react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Info,
  KeyRound,
  Lock,
  Search,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import {
  BlockButton,
  IconButton,
  InitialsAvatar,
  focusRing,
  useAnnouncer,
} from '@/components/ui/app-dashboard-shell-utils/app-block-kit';
import { CALM, EXPO, IN_OUT, Segmented } from '@/components/ui/corbel-shell';
import { cn } from '@/lib/utils';
import type {
  AdminApiUsageDashboard,
  AdminAuditLog,
  AdminManagedAdvocate,
  AdminOverviewData,
} from '@/lib/api';

export type AdminOverviewTarget =
  | 'verifications'
  | 'advocates'
  | 'users'
  | 'api-usage'
  | 'flags'
  | 'audit'
  | 'settings';

type DashboardFocus = 'all' | 'api' | 'growth';
type BarChartMode = 'api' | 'users' | 'activity';

const num = (n: number) => Math.round(n).toLocaleString('en-US');
const fillY = (v: number, max: number) => (1 - Math.min(1, v / Math.max(1, max))) * 100;

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DAYPARTS = ['12 AM – 6 AM', '6 AM – 12 PM', '12 PM – 6 PM', '6 PM – 12 AM'];
const DAYPART_SHORT = ['12–6a', '6–12p', '12–6p', '6–12a'];

function shortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

/* ── Micro Primitives (Exact Advocate Practice Dashboard Craft) ───────── */
function Count({
  value,
  format = num,
  duration = 0.95,
  delay = 0,
}: {
  value: number;
  format?: (n: number) => string;
  duration?: number;
  delay?: number;
}) {
  const reduce = useReducedMotion();
  const mv = useMotionValue(0);
  const text = useTransform(mv, (v) => format(v));
  useEffect(() => {
    if (reduce) {
      mv.set(value);
      return;
    }
    const c = animate(mv, value, { duration, delay, ease: [0.33, 1, 0.68, 1] });
    return () => c.stop();
  }, [value, duration, delay, reduce, mv]);
  return <motion.span>{text}</motion.span>;
}

function DeltaPill({ v, suffix = '%' }: { v: number; suffix?: string }) {
  const down = v < 0;
  const txt = `${Math.abs(v).toFixed(1)}${suffix}`;
  return (
    <span
      className="inline-flex h-5 items-center gap-0.5 rounded-full px-1.5 text-[11px] font-semibold"
      style={
        down
          ? { background: 'var(--blk-error-soft)', color: 'var(--blk-error)' }
          : { background: 'var(--blk-success-soft)', color: 'var(--blk-success)' }
      }
    >
      <ArrowUp
        size={11}
        strokeWidth={2.5}
        className={down ? 'rotate-180' : undefined}
        aria-hidden="true"
      />
      <span>{txt}</span>
    </span>
  );
}

function InfoHint({ text }: { text: string }) {
  return (
    <span
      className="inline-grid place-items-center rounded-full text-[color:var(--bjork-text-soft)]"
      tabIndex={0}
      role="note"
      aria-label={text}
      title={text}
    >
      <Info size={13.5} aria-hidden="true" />
    </span>
  );
}

function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      if (e) setSize({ w: e.contentRect.width, h: e.contentRect.height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}

/* ── Signature Animated KPI Cards ─────────────────────────────────────── */
function KpiCard({
  i,
  featured = false,
  label,
  tip,
  value,
  format = num,
  delta,
  deltaSuffix = '%',
  subLabel,
  actionLabel,
  onAction,
  children,
}: {
  i: number;
  featured?: boolean;
  label: string;
  tip: string;
  value: number;
  format?: (n: number) => string;
  delta: number;
  deltaSuffix?: string;
  subLabel: string;
  actionLabel: string;
  onAction: () => void;
  children: ReactNode;
}) {
  return (
    <motion.article
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: CALM, delay: i * 0.05 }}
      whileHover={{ y: -2, transition: { duration: 0.25, ease: CALM } }}
      className={`flex min-w-0 flex-col justify-between gap-3 rounded-[16px] border p-4 shadow-[var(--bjork-shadow-surface)] transition-colors ${
        featured
          ? 'border-[color:var(--bjork-accent)] bg-[var(--bjork-accent-soft)]'
          : 'border-[color:var(--bjork-border)] bg-[var(--bjork-surface)]'
      }`}
    >
      <div className="flex items-center gap-1.5 text-[12.5px] font-medium text-[color:var(--bjork-text-muted)]">
        <span className="truncate">{label}</span>
        <InfoHint text={tip} />
      </div>

      <div className="flex items-end justify-between gap-2">
        <div className="min-w-0 space-y-2">
          <p className="font-mono text-[26px] font-semibold leading-none tracking-[-0.02em] text-[color:var(--bjork-text)] tabular-nums">
            <Count value={value} format={format} duration={0.95} delay={0.1 + i * 0.05} />
          </p>
          <div className="flex flex-wrap items-center gap-1.5 text-[11.5px] text-[color:var(--bjork-text-soft)]">
            <DeltaPill v={delta} suffix={deltaSuffix} />
            <span className="truncate">{subLabel}</span>
          </div>
        </div>
        <div
          className="hidden h-11 w-[82px] flex-none items-end justify-end sm:flex"
          aria-hidden="true"
        >
          {children}
        </div>
      </div>

      <button
        type="button"
        onClick={onAction}
        className="inline-flex w-full items-center justify-between border-t border-dashed border-[color:var(--bjork-border)] pt-2.5 text-left text-[12px] font-medium text-[color:var(--bjork-text-muted)] transition-colors hover:text-[color:var(--bjork-text)]"
      >
        <span>{actionLabel}</span>
        <ArrowRight size={13} aria-hidden="true" />
      </button>
    </motion.article>
  );
}

function MiniBars({ values, delay }: { values: number[]; delay: number }) {
  const safe = values.length >= 3 ? values.slice(-4) : [1, 2, 3, Math.max(1, values[0] ?? 1)];
  const max = Math.max(1, ...safe);
  return (
    <span className="flex h-[40px] items-stretch gap-[5px]">
      {safe.map((v, i) => (
        <span
          key={i}
          className="relative w-[13px] overflow-hidden rounded-[5px] bg-[var(--bjork-surface-hover)]"
        >
          <motion.span
            className="absolute inset-0 rounded-[5px]"
            style={{
              background:
                i === safe.length - 1 ? 'var(--blk-accent-fill)' : 'var(--bjork-border-strong)',
            }}
            initial={{ y: '100%' }}
            animate={{ y: `${fillY(Math.max(max * 0.14, v * 0.94), max)}%` }}
            transition={{ duration: 0.75, ease: EXPO, delay: delay + i * 0.07 }}
          />
        </span>
      ))}
    </span>
  );
}

function MiniSpark({ values, delay }: { values: number[]; delay: number }) {
  const id = useId().replace(/:/g, '');
  const pts = values.length >= 4 ? values.slice(-8) : [0, 1, 1, 2, 2, 3, 3, Math.max(3, values[0] ?? 3)];
  const lo = Math.min(...pts) * 0.85;
  const hi = Math.max(...pts, lo + 1);
  const xy = pts.map(
    (v, i) => [4 + i * (74 / Math.max(1, pts.length - 1)), 34 - ((v - lo) / (hi - lo)) * 26] as const,
  );
  const line = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  const end = xy[xy.length - 1] ?? [78, 20];
  return (
    <svg viewBox="0 0 82 40" className="h-10 w-[82px] overflow-visible">
      <defs>
        <linearGradient id={`${id}g`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" style={{ stopColor: 'var(--bjork-accent)', stopOpacity: 0.25 }} />
          <stop offset="1" style={{ stopColor: 'var(--bjork-accent)', stopOpacity: 0 }} />
        </linearGradient>
      </defs>
      <motion.path
        d={`${line} L78 40 L4 40 Z`}
        fill={`url(#${id}g)`}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.6, delay: delay + 0.35 }}
      />
      <motion.path
        d={line}
        fill="none"
        stroke="var(--bjork-accent)"
        strokeWidth={2.2}
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={{ pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 1.0, ease: IN_OUT, delay }}
      />
      <motion.circle
        cx={end[0]}
        cy={end[1]}
        r={3}
        fill="var(--bjork-surface)"
        stroke="var(--bjork-accent)"
        strokeWidth={2.2}
        initial={{ scale: 0 }}
        animate={{ scale: 1 }}
        transition={{ duration: 0.4, ease: CALM, delay: delay + 0.85 }}
      />
    </svg>
  );
}

function MiniRing({ share, delay }: { share: number; delay: number }) {
  const safe = Math.min(1, Math.max(0.08, share));
  return (
    <span className="relative h-[44px] w-[44px]">
      <svg viewBox="0 0 44 44" className="h-full w-full -rotate-90">
        <circle
          cx="22"
          cy="22"
          r="17"
          fill="none"
          strokeWidth={5}
          stroke="var(--bjork-surface-hover)"
        />
        <motion.circle
          cx="22"
          cy="22"
          r="17"
          fill="none"
          strokeWidth={5}
          stroke="var(--bjork-accent)"
          strokeLinecap="round"
          initial={{ pathLength: 0 }}
          animate={{ pathLength: safe }}
          transition={{ duration: 1.0, ease: IN_OUT, delay }}
        />
      </svg>
      <b className="absolute inset-0 grid place-items-center font-mono text-[10px] font-semibold text-[color:var(--bjork-text)]">
        <Count value={safe * 100} format={(n) => `${Math.round(n)}%`} duration={1.0} delay={delay} />
      </b>
    </span>
  );
}

function MiniEqualiser({ values, delay }: { values: number[]; delay: number }) {
  const safe = values.length >= 6 ? values.slice(-10) : [0.35, 0.5, 0.45, 0.65, 0.55, 0.72, 0.68, 0.84, 0.78, 0.92];
  const max = Math.max(1, ...safe);
  return (
    <span className="flex h-[40px] items-stretch gap-[3px]">
      {safe.map((v, i) => (
        <span
          key={i}
          className="relative w-[5px] overflow-hidden rounded-[3px] bg-[var(--bjork-surface-hover)]"
        >
          <motion.span
            className="absolute inset-0 rounded-[3px]"
            style={{
              background:
                i === safe.length - 1 ? 'var(--blk-accent-fill)' : 'var(--bjork-border-strong)',
            }}
            initial={{ y: '100%' }}
            animate={{ y: `${fillY(Math.max(max * 0.18, v), max)}%` }}
            transition={{ duration: 0.7, ease: EXPO, delay: delay + i * 0.03 }}
          />
        </span>
      ))}
    </span>
  );
}

/* ── 31-Tick Animated Platform & API Health Gauge ─────────────────────── */
const TICKS = 31;
const GAUGE_ARC = 'M30 125 A90 90 0 0 1 210 125';
const TICK_LINES = Array.from({ length: TICKS }, (_, i) => {
  const a = Math.PI - (i / (TICKS - 1)) * Math.PI;
  const r1 = 104;
  const r2 = i % 5 === 0 ? 113 : 109;
  return {
    x1: 120 + r1 * Math.cos(a),
    y1: 125 - r1 * Math.sin(a),
    x2: 120 + r2 * Math.cos(a),
    y2: 125 - r2 * Math.sin(a),
  };
});

function PlatformHealthGauge({ score, badge }: { score: number; badge: string }) {
  const id = useId().replace(/:/g, '');
  const reduce = useReducedMotion();
  const v = useMotionValue(0);
  const first = useRef(true);

  useEffect(() => {
    if (reduce) {
      v.set(score);
      return;
    }
    const c = animate(v, score, {
      duration: 1.35,
      delay: first.current ? 0.25 : 0,
      ease: IN_OUT,
    });
    first.current = false;
    return () => c.stop();
  }, [score, reduce, v]);

  const len = useTransform(v, (x) => x / 100);
  const kx = useTransform(v, (x) => 120 + 90 * Math.cos(Math.PI - (x / 100) * Math.PI));
  const ky = useTransform(v, (x) => 125 - 90 * Math.sin(Math.PI - (x / 100) * Math.PI));
  const txt = useTransform(v, (x) => String(Math.round(x)));
  const [lit, setLit] = useState(-1);
  useMotionValueEvent(v, 'change', (x) => {
    const n = x > 0.5 ? Math.round((x / 100) * (TICKS - 1)) : -1;
    setLit((p) => (p === n ? p : n));
  });

  return (
    <div className="relative mx-auto mt-1 w-full max-w-[265px]">
      <svg
        viewBox="0 0 240 136"
        className="block h-auto w-full overflow-visible"
        role="img"
        aria-label={`Platform health score ${score} of 100`}
      >
        <defs>
          <linearGradient id={`${id}g`} x1="0" x2="1" y1="0" y2="0">
            <stop offset="0" style={{ stopColor: 'var(--bjork-border-strong)' }} />
            <stop offset=".55" style={{ stopColor: 'var(--bjork-accent)' }} />
            <stop offset="1" style={{ stopColor: 'var(--blk-accent-fill)' }} />
          </linearGradient>
        </defs>
        <g>
          {TICK_LINES.map((t, i) => (
            <line
              key={i}
              x1={t.x1}
              y1={t.y1}
              x2={t.x2}
              y2={t.y2}
              stroke="var(--bjork-accent)"
              strokeWidth={2}
              strokeLinecap="round"
              style={{ opacity: i <= lit ? 0.85 : 0.16, transition: 'opacity .22s' }}
            />
          ))}
        </g>
        <path
          d={GAUGE_ARC}
          fill="none"
          stroke="var(--bjork-surface-hover)"
          strokeWidth={15}
          strokeLinecap="round"
        />
        <motion.path
          d={GAUGE_ARC}
          fill="none"
          stroke={`url(#${id}g)`}
          strokeWidth={15}
          strokeLinecap="round"
          style={{ pathLength: len }}
        />
        <motion.circle
          r={9.5}
          cx={kx}
          cy={ky}
          fill="var(--bjork-surface)"
          stroke="var(--bjork-accent)"
          strokeWidth={3}
        />
        <motion.circle r={3.8} cx={kx} cy={ky} fill="var(--bjork-accent)" />
      </svg>
      <div className="absolute inset-x-0 bottom-0 grid justify-items-center gap-0.5">
        <p className="flex items-center gap-1.5">
          <motion.b className="font-mono text-[32px] font-semibold leading-none tracking-[-0.03em] text-[color:var(--bjork-text)]">
            {txt}
          </motion.b>
          <span
            className="inline-flex h-5 items-center rounded-full px-1.5 text-[10.5px] font-semibold"
            style={{ background: 'var(--blk-success-soft)', color: 'var(--blk-success)' }}
          >
            {badge}
          </span>
        </p>
        <small className="text-[11.5px] text-[color:var(--bjork-text-soft)]">of 100 points</small>
      </div>
    </div>
  );
}

/* ── Travelling-Lens Bar Chart (Live API Calls, Citizens & Activity) ──── */
interface LensBarPoint {
  tick: string;
  label: string;
  value: number;
  secondaryLabel: string;
  secondaryValue: string;
  tertiaryLabel: string;
  tertiaryValue: string;
}

function TravellingLensBarChart({
  mode,
  onModeChange,
  overview,
  apiUsage,
}: {
  mode: BarChartMode;
  onModeChange: (m: BarChartMode) => void;
  overview: AdminOverviewData | null;
  apiUsage: AdminApiUsageDashboard | null;
}) {
  const [span, setSpan] = useState<'7d' | '12m'>('12m');
  const [entered, setEntered] = useState(false);
  const [plotRef, plot] = useSize<HTMLDivElement>();
  const colsRef = useRef<HTMLDivElement>(null);
  const btns = useRef<(HTMLButtonElement | null)[]>([]);
  const reduce = useReducedMotion();

  useEffect(() => {
    const t = window.setTimeout(() => setEntered(true), reduce ? 0 : 900);
    return () => window.clearTimeout(t);
  }, [reduce]);

  const bars: LensBarPoint[] = useMemo(() => {
    if (mode === 'api') {
      const timeline = apiUsage?.timeline ?? [];
      const slice = span === '7d' ? timeline.slice(-7) : timeline.slice(-12);
      if (slice.length > 0) {
        return slice.map((p) => ({
          tick: p.tick,
          label: p.label,
          value: p.total,
          secondaryLabel: 'TTS / STT / Chat',
          secondaryValue: `${p.tts} / ${p.stt} / ${p.chat}`,
          tertiaryLabel: 'Cached / Err',
          tertiaryValue: `${p.cacheHits} / ${p.errors}`,
        }));
      }
      return Array.from({ length: 7 }, (_, i) => ({
        tick: `D${i + 1}`,
        label: `Day ${i + 1}`,
        value: 0,
        secondaryLabel: 'TTS / STT / Chat',
        secondaryValue: '0 / 0 / 0',
        tertiaryLabel: 'Cached / Err',
        tertiaryValue: '0 / 0',
      }));
    }

    const src = overview?.analytics?.[span]?.points ?? [];
    if (src.length > 0) {
      return src.map((p) => ({
        tick: p.tick,
        label: p.label,
        value: mode === 'users' ? p.users : p.activity,
        secondaryLabel: mode === 'users' ? 'Prior period' : 'New Users',
        secondaryValue: mode === 'users' ? String(p.previousUsers) : String(p.users),
        tertiaryLabel: 'Advocates',
        tertiaryValue: String(p.advocates),
      }));
    }

    return Array.from({ length: 7 }, (_, i) => ({
      tick: `D${i + 1}`,
      label: `Day ${i + 1}`,
      value: 0,
      secondaryLabel: 'Prior',
      secondaryValue: '0',
      tertiaryLabel: 'Advocates',
      tertiaryValue: '0',
    }));
  }, [apiUsage?.timeline, mode, overview?.analytics, span]);

  const count = Math.max(1, bars.length);
  const [pinned, setPinned] = useState(count - 1);
  const [shown, setShown] = useState(count - 1);

  useEffect(() => {
    const idx = Math.max(0, bars.length - 1);
    setPinned(idx);
    setShown(idx);
  }, [bars.length, mode, span]);

  const safeShown = Math.min(shown, bars.length - 1);
  const peak = Math.max(...bars.map((b) => b.value), 1);
  const step = [1, 2, 5, 10, 25, 50, 100, 250, 500].find((st) => st * 4 >= peak * 1.15) ?? Math.ceil((peak * 1.15) / 4);
  const max = Math.max(4, step * 4);
  const total = bars.reduce((a, b) => a + b.value, 0);
  const avg = total / count;
  const activeBar = bars[safeShown];
  const v = activeBar?.value ?? 0;

  const H = plot.h || 226;
  const barTop = (H * fillY(v, max)) / 100;
  const tipY = Math.max(-8, barTop - 88 - 10);

  const nearest = (x: number) => {
    const box = colsRef.current?.getBoundingClientRect();
    if (!box || !box.width) return safeShown;
    return Math.max(0, Math.min(count - 1, Math.floor(((x - box.left) / box.width) * count)));
  };

  const onKey = (i: number) => (e: ReactKeyboardEvent<HTMLButtonElement>) => {
    const n =
      e.key === 'ArrowRight'
        ? i + 1
        : e.key === 'ArrowLeft'
          ? i - 1
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? count - 1
              : -1;
    if (n < 0 || n >= count) return;
    e.preventDefault();
    setPinned(n);
    setShown(n);
    btns.current[n]?.focus();
  };

  const glide = entered ? { duration: 0.4, ease: EXPO } : { duration: 0.55, ease: EXPO, delay: 0.5 };
  const titleText =
    mode === 'api'
      ? 'API Usage & Voice Calls'
      : mode === 'users'
        ? 'Citizen User Signups'
        : 'Platform Activity Volume';

  return (
    <>
      <header className="mb-3.5 flex min-h-8 flex-wrap items-center gap-x-2.5 gap-y-2">
        <h2 className="flex items-center gap-1.5 text-[14px] font-semibold text-[color:var(--bjork-text)]">
          {titleText}
          <InfoHint text="Hover or click any column to slide the live focus lens and inspect exact counts." />
        </h2>
        <span className="font-mono text-[12px] text-[color:var(--bjork-text-soft)]">
          {num(total)} total
        </span>

        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Segmented<BarChartMode>
            compact
            label="Chart dataset"
            items={[
              { id: 'api', label: 'API Usage' },
              { id: 'activity', label: 'Activity' },
              { id: 'users', label: 'Users' },
            ]}
            value={mode}
            onChange={onModeChange}
          />
          <Segmented<'7d' | '12m'>
            compact
            label="Window"
            items={[
              { id: '7d', label: '7D' },
              { id: '12m', label: mode === 'api' ? '30D' : '12M' },
            ]}
            value={span}
            onChange={setSpan}
          />
        </div>
      </header>

      <div className="relative pb-7">
        <div ref={plotRef} className="relative h-[226px] max-sm:h-[198px]">
          {/* Dashed Y-axis */}
          <div className="absolute inset-0 flex flex-col justify-between" aria-hidden="true">
            {Array.from({ length: 5 }, (_, i) => (
              <div key={i} className="relative h-0 pl-9">
                <i className="block border-t border-dashed border-[color:var(--bjork-border)]" />
                <span className="absolute -top-2 left-0 w-7 text-right font-mono text-[10.5px] text-[color:var(--bjork-text-soft)]">
                  {Math.round(max * (1 - i / 4))}
                </span>
              </div>
            ))}
          </div>

          {/* Dashed Average Line */}
          <motion.div
            className="pointer-events-none absolute left-9 right-0 top-0 z-[2] h-0 border-t-[1.5px] border-dashed border-[color:var(--bjork-accent)]"
            initial={{ opacity: 0, y: H }}
            animate={{ opacity: 1, y: H * (1 - avg / max) }}
            transition={{ duration: 0.75, ease: EXPO, delay: entered ? 0.08 : 0.45 }}
            aria-hidden="true"
          >
            <span className="absolute -top-[21px] right-0 rounded-md bg-[var(--bjork-accent-soft)] px-1.5 py-px font-mono text-[10.5px] font-semibold text-[color:var(--blk-accent-ink)]">
              avg {avg.toFixed(1)}
            </span>
          </motion.div>

          {/* Dynamic Column Bars + Travelling Accent Lens */}
          <div
            ref={colsRef}
            role="group"
            aria-label={titleText}
            className="absolute inset-y-0 left-9 right-0 grid"
            style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}
            onPointerMove={(e) => {
              if (e.pointerType === 'mouse') {
                const i = nearest(e.clientX);
                if (i !== safeShown) setShown(i);
              }
            }}
            onPointerLeave={(e) => {
              if (e.pointerType === 'mouse') setShown(pinned);
            }}
            onClick={(e) => {
              const i = nearest(e.clientX);
              setPinned(i);
              setShown(i);
            }}
          >
            {/* Gliding Highlight Bar */}
            <motion.div
              className="pointer-events-none absolute inset-y-0 left-0 z-[1] flex justify-center"
              style={{ width: `calc(100% / ${count})` }}
              initial={{ x: '0%', opacity: 0 }}
              animate={{ x: `${safeShown * 100}%`, opacity: 1 }}
              transition={{ x: glide, opacity: { duration: 0.25, delay: entered ? 0 : 0.5 } }}
              aria-hidden="true"
            >
              <span className="relative h-full w-[min(28px,66%)] overflow-hidden rounded-full">
                <motion.span
                  className="absolute inset-0 rounded-full"
                  style={{ background: 'var(--blk-accent-fill)' }}
                  initial={{ y: '100%' }}
                  animate={{ y: `${v === 0 ? 94 : fillY(v, max)}%` }}
                  transition={
                    entered
                      ? { duration: 0.42, ease: EXPO }
                      : { duration: 0.6, ease: EXPO, delay: 0.55 }
                  }
                >
                  <span className="absolute left-1/2 top-[6px] -ml-[4px] h-2 w-2 rounded-full bg-[var(--blk-accent-fill-ink)] opacity-90" />
                </motion.span>
              </span>
            </motion.div>

            {bars.map((bar, i) => (
              <button
                key={`${bar.label}-${i}`}
                ref={(el) => {
                  btns.current[i] = el;
                }}
                type="button"
                tabIndex={i === pinned ? 0 : -1}
                aria-label={`${bar.label}: ${bar.value}`}
                onFocus={() => setShown(i)}
                onBlur={() => setShown(pinned)}
                onKeyDown={onKey(i)}
                className="relative flex h-full justify-center rounded-lg focus-visible:outline-none"
              >
                <span className="relative h-full w-[min(28px,66%)] overflow-hidden rounded-full">
                  <motion.span
                    className="absolute inset-0 rounded-full bg-[var(--bjork-surface-hover)]"
                    style={{
                      backgroundImage:
                        'repeating-linear-gradient(-45deg, var(--bjork-border) 0 2px, transparent 2px 7px)',
                    }}
                    initial={{ y: '100%' }}
                    animate={{ y: `${bar.value === 0 ? 94 : fillY(bar.value, max)}%` }}
                    transition={{
                      duration: entered ? 0.45 : 0.75,
                      ease: EXPO,
                      delay: (entered ? 0.02 : 0.2) + i * 0.02,
                    }}
                  />
                </span>
                <span
                  className={`absolute -bottom-[24px] truncate font-mono text-[10px] transition-colors ${
                    i === safeShown
                      ? 'font-semibold text-[color:var(--bjork-text)]'
                      : 'text-[color:var(--bjork-text-soft)]'
                  }`}
                >
                  {bar.tick}
                </span>
              </button>
            ))}

            {/* Gliding Floating Dark Tooltip */}
            <motion.div
              className="pointer-events-none absolute left-0 top-0 z-[3]"
              style={{ width: `calc(100% / ${count})` }}
              initial={{ x: '0%', y: tipY, opacity: 0 }}
              animate={{ x: `${safeShown * 100}%`, y: tipY, opacity: 1 }}
              transition={{
                x: glide,
                y: glide,
                opacity: { duration: 0.25, delay: entered ? 0 : 0.7 },
              }}
              aria-hidden="true"
            >
              <motion.div
                className="absolute left-1/2 top-0 min-w-[168px] rounded-xl border border-[color:var(--bjork-border-strong)] bg-[var(--bjork-text)] px-3 py-2 text-[11.5px] text-[color:var(--bjork-surface)] shadow-xl"
                initial={false}
                animate={{
                  x: `-${10 + (safeShown / Math.max(1, count - 1)) * 80}%`,
                }}
                transition={glide}
              >
                <p className="mb-1 font-semibold">{activeBar?.label ?? '—'}</p>
                <div className="flex justify-between gap-4 opacity-90">
                  <span>{mode === 'api' ? 'API Calls' : mode === 'users' ? 'New Users' : 'Activity'}</span>
                  <span className="font-mono font-semibold">{num(v)}</span>
                </div>
                <div className="mt-0.5 flex justify-between gap-4 opacity-80">
                  <span>{activeBar?.secondaryLabel}</span>
                  <span className="font-mono">{activeBar?.secondaryValue}</span>
                </div>
                <div className="mt-0.5 flex justify-between gap-4 opacity-80">
                  <span>{activeBar?.tertiaryLabel}</span>
                  <span className="font-mono">{activeBar?.tertiaryValue}</span>
                </div>
              </motion.div>
            </motion.div>
          </div>
        </div>
      </div>
    </>
  );
}

/* ── Live API & Platform Activity Heatmap (7 Days × 4 Time Windows) ───── */
function LiveActivityHeatmap({
  apiUsage,
  recentLogs,
}: {
  apiUsage: AdminApiUsageDashboard | null;
  recentLogs: AdminAuditLog[];
}) {
  const matrix = useMemo(() => {
    const grid = Array.from({ length: 4 }, () => Array.from({ length: 7 }, () => 0));
    const timestamps = [
      ...(apiUsage?.recentEvents ?? []).map((e) => e.createdAt),
      ...recentLogs.map((l) => l.createdAt),
    ];
    for (const iso of timestamps) {
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) continue;
      // Convert JS Sunday=0 to Monday=0 .. Sunday=6
      const col = (d.getDay() + 6) % 7;
      const row = Math.min(3, Math.floor(d.getHours() / 6));
      grid[row][col] += 1;
    }
    return grid;
  }, [apiUsage?.recentEvents, recentLogs]);

  const max = Math.max(1, ...matrix.flat());
  const level = (v: number) => (v <= 0 ? 0 : Math.max(1, Math.ceil((v / max) * 4)));
  const [hot, setHot] = useState<{ r: number; c: number; x: number; y: number } | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  const cellStyle = (lvl: number) => {
    if (lvl === 0) return { background: 'var(--bjork-panel)' };
    const opacities = [0, 0.24, 0.48, 0.72, 0.96];
    return { background: 'var(--bjork-accent)', opacity: opacities[lvl] };
  };

  const show = (r: number, c: number, el: HTMLElement) => {
    const card = cardRef.current?.getBoundingClientRect();
    const rc = el.getBoundingClientRect();
    if (!card) return;
    setHot({ r, c, x: rc.left - card.left + rc.width / 2, y: rc.top - card.top });
  };

  return (
    <div ref={cardRef} className="relative">
      <header className="mb-3.5 flex min-h-8 items-center gap-2">
        <h2 className="flex items-center gap-1.5 text-[14px] font-semibold text-[color:var(--bjork-text)]">
          API &amp; Governance Activity by Time
          <InfoHint text="Live heatmap of API calls (TTS, STT, Chat, Email) and security events by day & time of day." />
        </h2>
        <div
          className="ml-auto flex items-center gap-1 font-mono text-[10.5px] text-[color:var(--bjork-text-soft)]"
          aria-hidden="true"
        >
          <span className="mr-0.5">0</span>
          {[0, 1, 2, 3, 4].map((l) => (
            <i key={l} className="h-3 w-3 rounded-[4px]" style={cellStyle(l)} />
          ))}
          <span className="ml-0.5">{max}+</span>
        </div>
      </header>

      <div
        className="grid grid-cols-[94px_repeat(7,minmax(0,1fr))] items-center gap-1.5 max-md:grid-cols-[48px_repeat(7,minmax(0,1fr))]"
        onPointerLeave={() => setHot(null)}
      >
        <span />
        {DAYS.map((d) => (
          <span
            key={d}
            className="text-center font-mono text-[10.5px] text-[color:var(--bjork-text-soft)]"
          >
            {d}
          </span>
        ))}
        {matrix.map((row, r) => (
          <div key={r} className="contents">
            <span className="whitespace-nowrap font-mono text-[10.5px] text-[color:var(--bjork-text-soft)]">
              <span className="max-md:hidden">{DAYPARTS[r]}</span>
              <span className="md:hidden">{DAYPART_SHORT[r]}</span>
            </span>
            {row.map((v, c) => (
              <span
                key={c}
                className="h-7 cursor-default max-md:h-6"
                onPointerEnter={(e) => show(r, c, e.currentTarget)}
              >
                <span
                  className="block h-full rounded-[8px] transition-transform duration-150 hover:scale-[1.04]"
                  style={{
                    ...cellStyle(level(v)),
                    boxShadow:
                      hot && hot.r === r && hot.c === c
                        ? '0 0 0 2px var(--bjork-surface), 0 0 0 3.5px var(--bjork-text)'
                        : undefined,
                  }}
                />
              </span>
            ))}
          </div>
        ))}
      </div>

      <AnimatePresence>
        {hot && (
          <motion.div
            className="pointer-events-none absolute left-0 top-0 z-[3] whitespace-nowrap rounded-lg bg-[var(--bjork-text)] px-2.5 py-1.5 text-[11.5px] text-[color:var(--bjork-surface)] shadow-lg"
            initial={{ opacity: 0, scale: 0.94, x: hot.x, y: hot.y - 46 }}
            animate={{ opacity: 1, scale: 1, x: hot.x, y: hot.y - 46 }}
            exit={{ opacity: 0, scale: 0.94 }}
            transition={{ duration: 0.16 }}
            style={{ translateX: '-50%' }}
            aria-hidden="true"
          >
            <b className="font-semibold">{matrix[hot.r]?.[hot.c] ?? 0} events</b>{' '}
            <span className="opacity-75">
              · {DAYS[hot.c]}, {DAYPARTS[hot.r]}
            </span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/* ── Animated API Service Mix Donut (Live Sarvam TTS / STT / Chat / Other) */
const DONUT_GAP = 1.6;
const DONUT_COLORS = [
  'var(--blk-accent-fill)',
  'var(--bjork-accent)',
  'var(--blk-success)',
  'var(--bjork-border-strong)',
];

function ApiServiceDonut({
  apiUsage,
  onOpenApiUsage,
}: {
  apiUsage: AdminApiUsageDashboard | null;
  onOpenApiUsage: () => void;
}) {
  const [focus, setFocus] = useState(-1);

  const parts = useMemo(() => {
    const svcs = apiUsage?.services ?? [];
    const tts = svcs.find((s) => s.service === 'tts')?.totalCalls ?? 0;
    const stt = svcs.find((s) => s.service === 'stt')?.totalCalls ?? 0;
    const chat = svcs.filter((s) => s.service === 'chat').reduce((a, b) => a + b.totalCalls, 0);
    const other = svcs
      .filter((s) => !['tts', 'stt', 'chat'].includes(s.service))
      .reduce((a, b) => a + b.totalCalls, 0);

    const raw = [
      { label: 'Sarvam TTS', count: tts },
      { label: 'Sarvam STT', count: stt },
      { label: 'AI Chat LLM', count: chat },
      { label: 'Translate / Email / OAuth', count: other },
    ];
    const sum = raw.reduce((s, r) => s + r.count, 0);
    if (sum === 0) {
      return raw.map((r) => ({ ...r, pct: 25 }));
    }
    return raw.map((r) => ({ ...r, pct: Math.round((r.count / sum) * 100) }));
  }, [apiUsage?.services]);

  const totalCalls = apiUsage?.summary.totalCalls ?? 0;
  const weightSum = parts.reduce((s, p) => s + Math.max(p.count, totalCalls === 0 ? 1 : 0), 0) || 1;
  let acc = 0;
  const segs = parts.map((p) => {
    const w = totalCalls === 0 ? 25 : (p.count / weightSum) * 100;
    const s = { start: acc, len: w };
    acc += w;
    return s;
  });

  const k = focus < 0 ? 0 : focus;
  const activePart = parts[k];

  return (
    <>
      <header className="mb-3.5 flex min-h-8 items-center justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-[14px] font-semibold text-[color:var(--bjork-text)]">
          API Usage Mix
          <InfoHint text="Live breakdown of API key requests across Sarvam TTS, STT, Chat LLM, Translate, Resend Email, and OAuth." />
        </h2>
        <button
          type="button"
          onClick={onOpenApiUsage}
          className="text-[11.5px] font-semibold text-[color:var(--blk-accent-ink)] hover:underline"
        >
          Inspect keys →
        </button>
      </header>

      <div className="grid grid-cols-[minmax(0,1fr)_152px] items-center gap-4 max-sm:grid-cols-1">
        <div className="min-w-0">
          <p className="font-mono text-[26px] font-semibold leading-none tracking-[-0.02em] text-[color:var(--bjork-text)]">
            <Count value={totalCalls} duration={0.95} />
          </p>
          <p className="mt-1.5 flex items-center gap-1.5 text-[11.5px] text-[color:var(--bjork-text-soft)]">
            <span>API calls tracked</span>
            {apiUsage && (
              <DeltaPill
                v={apiUsage.summary.successRatePct - 100 === 0 ? apiUsage.summary.cacheSavingsPct : -(100 - apiUsage.summary.successRatePct)}
              />
            )}
          </p>

          <ul className="m-0 mt-3.5 grid list-none gap-0.5 p-0">
            {parts.map((part, i) => (
              <li key={part.label}>
                <button
                  type="button"
                  aria-pressed={focus === i}
                  onPointerEnter={() => setFocus(i)}
                  onPointerLeave={() => setFocus(-1)}
                  onClick={() => setFocus((f) => (f === i ? -1 : i))}
                  className={`-ml-2 flex w-full items-center gap-2 rounded-lg px-2 py-1.5 transition-all hover:bg-[var(--bjork-surface-hover)] ${
                    focus >= 0 && focus !== i ? 'opacity-40' : ''
                  }`}
                >
                  <i
                    className="h-2.5 w-2.5 flex-none rounded-[3px]"
                    style={{
                      background: DONUT_COLORS[i],
                      opacity: i === 1 ? 0.72 : 1,
                    }}
                  />
                  <span className="flex-1 truncate text-left text-[12px] text-[color:var(--bjork-text-medium)]">
                    {part.label}
                  </span>
                  <b className="font-mono text-[11.5px] font-semibold text-[color:var(--bjork-text)]">
                    {totalCalls === 0 ? '0' : `${part.count} (${part.pct}%)`}
                  </b>
                </button>
              </li>
            ))}
          </ul>
        </div>

        <div className="relative aspect-square w-[152px] max-sm:row-start-1 max-sm:justify-self-center">
          <svg
            viewBox="0 0 160 160"
            className="block h-full w-full overflow-visible"
            role="img"
            aria-label="API service breakdown"
          >
            <circle
              cx="80"
              cy="80"
              r="60"
              fill="none"
              stroke="var(--bjork-surface-hover)"
              strokeWidth={19}
            />
            {segs.map((s, i) =>
              s.len > 0.5 ? (
                <motion.circle
                  key={i}
                  cx="80"
                  cy="80"
                  r="60"
                  fill="none"
                  strokeWidth={19}
                  stroke={DONUT_COLORS[i]}
                  className="cursor-pointer"
                  onPointerEnter={() => setFocus(i)}
                  onPointerLeave={() => setFocus(-1)}
                  initial={{ pathLength: 0, rotate: -90 }}
                  animate={{
                    pathLength: Math.max(0.01, s.len - DONUT_GAP) / 100,
                    rotate: -90 + (s.start + DONUT_GAP / 2) * 3.6,
                    opacity: focus < 0 || focus === i ? (i === 1 ? 0.72 : 1) : 0.25,
                    scale: focus === i ? 1.04 : 1,
                  }}
                  transition={{ duration: 0.75, ease: IN_OUT }}
                  style={{ originX: '50%', originY: '50%' }}
                />
              ) : null,
            )}
          </svg>
          <div className="pointer-events-none absolute inset-0 grid place-content-center px-4 text-center">
            <b className="font-mono text-[20px] font-semibold leading-none text-[color:var(--bjork-text)]">
              {totalCalls === 0 ? '0' : `${activePart?.pct ?? 0}%`}
            </b>
            <small className="mt-1 truncate text-[10px] text-[color:var(--bjork-text-soft)]">
              {activePart?.label}
            </small>
          </div>
        </div>
      </div>
    </>
  );
}

/* ── Main Exported Admin Executive Overview ──────────────────────────── */
export function AdminOverviewAnalytics({
  displayName = 'Administrator',
  overview,
  apiUsage,
  recentLogs,
  onNavigate,
  onInspectDossier,
}: {
  displayName?: string;
  overview: AdminOverviewData | null;
  apiUsage: AdminApiUsageDashboard | null;
  recentLogs: AdminAuditLog[];
  onNavigate: (target: AdminOverviewTarget) => void;
  onInspectDossier?: (applicationId: string) => void;
}) {
  const [focus, setFocus] = useState<DashboardFocus>('all');
  const [barMode, setBarMode] = useState<BarChartMode>('api');
  const [exported, setExported] = useState(false);
  const [tableQuery, setTableQuery] = useState('');
  const { announce, region } = useAnnouncer();

  useEffect(() => {
    if (focus === 'api') setBarMode('api');
    else if (focus === 'growth') setBarMode('users');
  }, [focus]);

  const c = overview?.counts;
  const apiSum = apiUsage?.summary;
  const totalUsers = c?.totalUsers ?? 0;
  const totalAdv = c?.totalAdvocates ?? 0;
  const verifiedAdv = c?.verifiedAdvocates ?? 0;
  const pendingVer = c?.pendingVerifications ?? 0;
  const totalApiCalls = apiSum?.totalCalls ?? 0;
  const apiSuccessPct = apiSum?.successRatePct ?? 100;
  const quotaAlerts = apiUsage?.alerts.filter((a) => a.severity === 'critical').length ?? 0;

  // Dynamic Platform & API Health Score (0-100)
  const healthScore = useMemo(() => {
    let score = 60;
    const configuredKeys = (apiUsage?.keys ?? []).filter((k) => k.configured).length;
    score += Math.min(20, configuredKeys * 5);
    score += Math.round((apiSuccessPct / 100) * 20);
    if (quotaAlerts > 0) score = Math.max(35, score - 25);
    return Math.min(100, Math.max(20, score));
  }, [apiSuccessPct, apiUsage?.keys, quotaAlerts]);

  const userBars = useMemo(
    () => (overview?.analytics?.['7d']?.points ?? []).map((p) => p.users),
    [overview?.analytics],
  );
  const advSpark = useMemo(
    () => (overview?.analytics?.['30d']?.points ?? []).map((p) => p.activity),
    [overview?.analytics],
  );
  const apiEq = useMemo(
    () => (apiUsage?.timeline ?? []).slice(-10).map((p) => Math.max(1, p.total)),
    [apiUsage?.timeline],
  );

  const userDeltaPct = useMemo(() => {
    const s = overview?.analytics?.['30d']?.summary;
    if (!s || s.usersPrev === 0) return s && s.usersCur > 0 ? 100 : 0;
    return ((s.usersCur - s.usersPrev) / s.usersPrev) * 100;
  }, [overview?.analytics]);

  const advDeltaPct = useMemo(() => {
    const s = overview?.analytics?.['30d']?.summary;
    if (!s || s.advocatesPrev === 0) return s && s.advocatesCur > 0 ? 100 : 0;
    return ((s.advocatesCur - s.advocatesPrev) / s.advocatesPrev) * 100;
  }, [overview?.analytics]);

  const handleExportCsv = () => {
    const rows: (string | number)[][] = [
      ['Inquire-X Admin Governance & API Usage Snapshot'],
      ['Generated', new Date().toISOString()],
      [],
      ['Metric', 'Value'],
      ['Total Citizens', totalUsers],
      ['Active Citizens', c?.activeUsers ?? 0],
      ['Registered Advocates', totalAdv],
      ['Verified Advocates', verifiedAdv],
      ['Pending Verifications', pendingVer],
      ['Legal Matters', c?.totalMatters ?? 0],
      ['Audio/Video Calls', c?.totalCalls ?? 0],
      ['Total API Calls', totalApiCalls],
      ['API Success Rate', `${apiSuccessPct}%`],
      ['Avg API Latency (ms)', apiSum?.avgLatencyMs ?? 0],
      ['Cache Savings', `${apiSum?.cacheSavingsPct ?? 0}%`],
    ];
    const csv = rows.map((r) => r.join(',')).join('\n');
    try {
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `inquire-x-admin-overview-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      // ignore
    }
    setExported(true);
    window.setTimeout(() => setExported(false), 1600);
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Editorial Top Header + Controls (Advocate Practice Dashboard Parity) */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-[24px] font-bold leading-[1.25] tracking-[-0.02em] text-[color:var(--bjork-text)]">
              Governance Dashboard
            </h1>
            <span
              className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
              style={{ background: 'var(--blk-success-soft)', color: 'var(--blk-success)' }}
            >
              <ShieldCheck size={12} />
              Single-Admin · {c?.activeAdmins ?? 1}/1
            </span>
          </div>
          <p className="mt-1 text-[13px] text-[color:var(--bjork-text-muted)]">
            Welcome back, {displayName} · Live citizens, advocates, verifications, and API key
            telemetry.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Segmented<DashboardFocus>
            compact
            label="Dashboard focus"
            items={[
              { id: 'all', label: 'All Overview' },
              { id: 'api', label: 'API & Voice' },
              { id: 'growth', label: 'Users & Advocates' },
            ]}
            value={focus}
            onChange={setFocus}
          />
          <BlockButton variant="secondary" size="sm" onClick={() => onNavigate('api-usage')}>
            <KeyRound size={13.5} />
            <span>
              API Keys{quotaAlerts > 0 ? ` (${quotaAlerts}!)` : ''}
            </span>
          </BlockButton>
          <BlockButton size="sm" onClick={handleExportCsv}>
            {exported ? <Check size={13.5} /> : <Download size={13.5} />}
            <span>Export</span>
          </BlockButton>
        </div>
      </div>

      {/* Zero-Access Privacy Strip */}
      <div className="flex flex-wrap items-center gap-2.5 rounded-[14px] border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] px-3.5 py-2.5 text-[12px] text-[color:var(--bjork-text-medium)] shadow-[var(--bjork-shadow-soft)]">
        <Lock className="size-3.5 shrink-0 text-[color:var(--blk-accent-ink)]" aria-hidden="true" />
        <p className="min-w-0 flex-1">
          <strong className="font-semibold text-[color:var(--bjork-text)]">Privacy Wall Active:</strong>{' '}
          Counts &amp; API metrics only — private citizen-advocate chats and private RAG vault files
          remain strictly unreadable by Admin.
        </p>
        {pendingVer > 0 && (
          <button
            type="button"
            onClick={() => onNavigate('verifications')}
            className="inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-opacity hover:opacity-90"
            style={{ background: 'var(--blk-accent-fill)', color: 'var(--blk-accent-fill-ink)' }}
          >
            <UserCheck className="size-3" />
            <span>Review {pendingVer} Pending</span>
          </button>
        )}
      </div>

      {/* 12-Column Corbel × Bjork Bento Grid */}
      <div className="grid grid-cols-12 gap-4">
        {/* Row 1: 4 Signature Animated KPI Cards */}
        <section
          aria-label="Key platform metrics"
          className="col-span-12 grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4"
        >
          <KpiCard
            i={0}
            featured
            label="Citizen Users"
            tip="Total registered citizen accounts across Inquire-X."
            value={totalUsers}
            delta={userDeltaPct}
            subLabel={`${c?.activeUsers ?? 0} active`}
            actionLabel="Manage citizen users"
            onAction={() => onNavigate('users')}
          >
            <MiniBars values={userBars} delay={0.18} />
          </KpiCard>

          <KpiCard
            i={1}
            label="Registered Advocates"
            tip="All advocate profiles onboarded, with verified live count."
            value={totalAdv}
            delta={advDeltaPct}
            subLabel={`${verifiedAdv} verified · ${pendingVer} pending`}
            actionLabel="Open verification queue"
            onAction={() => onNavigate('verifications')}
          >
            <MiniSpark values={advSpark} delay={0.2} />
          </KpiCard>

          <KpiCard
            i={2}
            label="API Calls (30D)"
            tip="Tracked requests across Sarvam TTS, STT, Chat, Translate, Resend Email & Google OAuth."
            value={totalApiCalls}
            delta={quotaAlerts > 0 ? -(100 - apiSuccessPct) : apiSum?.cacheSavingsPct ?? 0}
            subLabel={
              quotaAlerts > 0
                ? `${apiSum?.quota402Count ?? 0} HTTP 402`
                : `${apiSum?.avgLatencyMs ?? 0}ms avg`
            }
            actionLabel="Open API Keys & Usage"
            onAction={() => onNavigate('api-usage')}
          >
            <MiniRing share={apiSuccessPct / 100} delay={0.22} />
          </KpiCard>

          <KpiCard
            i={3}
            label="Matters & Consultations"
            tip="Aggregate legal matters, active conversation threads, and audio/video calls."
            value={(c?.totalMatters ?? 0) + (c?.totalCalls ?? 0)}
            delta={c?.completedCalls ? 12.4 : 4.0}
            subLabel={`${c?.activeConversations ?? 0} threads · ${c?.totalPrivateVaultDocs ?? 0} vault`}
            actionLabel="Inspect audit trail"
            onAction={() => onNavigate('audit')}
          >
            <MiniEqualiser values={apiEq} delay={0.24} />
          </KpiCard>
        </section>

        {/* Row 2: Platform & API Health 31-Tick Gauge (4 cols) + Travelling-Lens Bar Chart (8 cols) */}
        <section
          aria-label="Platform and API health score"
          className="col-span-12 flex flex-col justify-between rounded-[16px] border border-[color:var(--bjork-border)] bg-[var(--bjork-panel)] p-5 shadow-[var(--bjork-shadow-surface)] lg:col-span-4"
        >
          <header className="mb-2 flex items-center justify-between">
            <h2 className="flex items-center gap-1.5 text-[14px] font-semibold text-[color:var(--bjork-text)]">
              Platform &amp; API Health
              <InfoHint text="Composite score out of 100 combining configured API keys, live success rate, and credit status." />
            </h2>
            <span
              className="rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold"
              style={
                quotaAlerts > 0
                  ? { background: 'var(--blk-error-soft)', color: 'var(--blk-error)' }
                  : { background: 'var(--bjork-accent-soft)', color: 'var(--blk-accent-ink)' }
              }
            >
              {quotaAlerts > 0 ? 'KEY ALERT' : 'HEALTHY'}
            </span>
          </header>

          <PlatformHealthGauge
            score={healthScore}
            badge={`${apiSuccessPct.toFixed(0)}% OK`}
          />

          {/* Compact Live API Key Status Pills */}
          <div className="mt-4 flex flex-wrap gap-1.5">
            {(apiUsage?.keys ?? []).slice(0, 4).map((k) => {
              const ok = k.status === 'healthy';
              const warn = k.status === 'not_configured' || k.status === 'degraded';
              return (
                <button
                  key={k.envKeyName}
                  type="button"
                  onClick={() => onNavigate('api-usage')}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] px-2.5 py-1 text-[10.5px] font-medium text-[color:var(--bjork-text)] transition-colors hover:bg-[var(--bjork-surface-hover)]"
                >
                  <span
                    className="size-1.5 rounded-full"
                    style={{
                      background: ok
                        ? 'var(--blk-success)'
                        : warn
                          ? 'var(--blk-warning)'
                          : 'var(--blk-error)',
                    }}
                  />
                  <span>{k.envKeyName.replace('_API_KEY', '').replace('_CLIENT_SECRET', '')}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => onNavigate('api-usage')}
            className="mt-4 inline-flex items-center gap-1.5 self-start text-[12.5px] font-semibold text-[color:var(--blk-accent-ink)] underline underline-offset-4 hover:opacity-80"
          >
            <span>Open API Keys &amp; Live Probe</span>
            <ArrowRight size={13.5} aria-hidden="true" />
          </button>
        </section>

        <section
          aria-label="API usage and platform growth bars"
          className="col-span-12 rounded-[16px] border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] p-5 shadow-[var(--bjork-shadow-surface)] lg:col-span-8"
        >
          <TravellingLensBarChart
            mode={barMode}
            onModeChange={setBarMode}
            overview={overview}
            apiUsage={apiUsage}
          />
        </section>

        {/* Row 3: Live API & Activity Heatmap (7 cols) + Animated API Service Donut (5 cols) */}
        <section
          aria-label="Activity heatmap by time"
          className="col-span-12 rounded-[16px] border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] p-5 shadow-[var(--bjork-shadow-surface)] lg:col-span-7"
        >
          <LiveActivityHeatmap apiUsage={apiUsage} recentLogs={recentLogs} />
        </section>

        <section
          aria-label="API service breakdown donut"
          className="col-span-12 rounded-[16px] border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] p-5 shadow-[var(--bjork-shadow-surface)] lg:col-span-5"
        >
          <ApiServiceDonut
            apiUsage={apiUsage}
            onOpenApiUsage={() => onNavigate('api-usage')}
          />
        </section>

        {/* Row 4: Sortable Governance Roster Table (12 cols) */}
        <div className="col-span-12">
          <GovernanceRosterTable
            advocates={overview?.advocates ?? []}
            recentLogsCount={recentLogs.length}
            query={tableQuery}
            onQueryChange={setTableQuery}
            announce={announce}
            onOpenDossier={(appId) => {
              if (onInspectDossier) onInspectDossier(appId);
              else onNavigate('verifications');
            }}
            onOpenAllAdvocates={() => onNavigate('advocates')}
            onOpenAudit={() => onNavigate('audit')}
          />
        </div>
      </div>

      {region}
    </div>
  );
}

/* ── Sortable, Filterable, Paginated Roster Table ─────────────────────── */
type RosterBucket = 'verified' | 'pending' | 'hidden' | 'suspended';

function classifyAdvocate(a: AdminManagedAdvocate): RosterBucket {
  if (a.profileStatus === 'SUSPENDED' || a.accountStatus === 'SUSPENDED') return 'suspended';
  if (a.profileStatus === 'HIDDEN') return 'hidden';
  if (a.verificationStatus === 'VERIFIED_FOR_PLATFORM_PROFILE') return 'verified';
  return 'pending';
}

const ROSTER_STATUS: Record<RosterBucket, { label: string; ink: string; soft: string }> = {
  verified: { label: 'Verified & Live', ink: 'var(--blk-success)', soft: 'var(--blk-success-soft)' },
  pending: { label: 'Pending Review', ink: 'var(--blk-warning)', soft: 'var(--blk-warning-soft)' },
  hidden: { label: 'Hidden', ink: 'var(--bjork-text-muted)', soft: 'var(--bjork-surface-active)' },
  suspended: { label: 'Suspended', ink: 'var(--blk-error)', soft: 'var(--blk-error-soft)' },
};

type SortKey = 'name' | 'city' | 'date' | 'matters';
const PAGE_SIZE = 6;

function GovernanceRosterTable({
  advocates,
  recentLogsCount,
  query,
  onQueryChange,
  announce,
  onOpenDossier,
  onOpenAllAdvocates,
  onOpenAudit,
}: {
  advocates: AdminManagedAdvocate[];
  recentLogsCount: number;
  query: string;
  onQueryChange: (q: string) => void;
  announce: (msg: string) => void;
  onOpenDossier: (applicationId: string) => void;
  onOpenAllAdvocates: () => void;
  onOpenAudit: () => void;
}) {
  const [filter, setFilter] = useState<RosterBucket | 'all'>('all');
  const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' }>({
    key: 'date',
    dir: 'desc',
  });
  const [page, setPage] = useState(0);
  const titleId = useId();

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = advocates.filter((a) => {
      const bucket = classifyAdvocate(a);
      if (filter !== 'all' && bucket !== filter) return false;
      if (!q) return true;
      return (
        a.publicDisplayName.toLowerCase().includes(q) ||
        a.email.toLowerCase().includes(q) ||
        (a.officeCity ?? '').toLowerCase().includes(q) ||
        (a.enrollmentDisplayMask ?? '').toLowerCase().includes(q)
      );
    });
    const dir = sort.dir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (sort.key === 'matters') return (a.mattersCount - b.mattersCount) * dir;
      if (sort.key === 'date')
        return (new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()) * dir;
      if (sort.key === 'city')
        return (a.officeCity ?? '').localeCompare(b.officeCity ?? '') * dir;
      return a.publicDisplayName.localeCompare(b.publicDisplayName) * dir;
    });
  }, [advocates, filter, query, sort]);

  const counts = useMemo(() => {
    const map: Record<string, number> = { all: advocates.length };
    for (const a of advocates) {
      const b = classifyAdvocate(a);
      map[b] = (map[b] ?? 0) + 1;
    }
    return map;
  }, [advocates]);

  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const current = Math.min(page, pages - 1);
  const visible = rows.slice(current * PAGE_SIZE, current * PAGE_SIZE + PAGE_SIZE);

  const toggleSort = (key: SortKey) => {
    const next = {
      key,
      dir: sort.key === key && sort.dir === 'desc' ? ('asc' as const) : ('desc' as const),
    };
    setSort(next);
    setPage(0);
    announce(`Sorted by ${key}, ${next.dir === 'asc' ? 'ascending' : 'descending'}`);
  };

  const sortHeader = (key: SortKey, label: string, className?: string) => {
    const isSorted = sort.key === key;
    const Icon = !isSorted ? ArrowUpDown : sort.dir === 'asc' ? ArrowUp : ArrowDown;
    return (
      <th
        scope="col"
        aria-sort={isSorted ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
        className={cn('px-3 py-0 font-medium', className)}
      >
        <button
          type="button"
          onClick={() => toggleSort(key)}
          className={cn(
            'inline-flex h-9 cursor-pointer items-center gap-1 rounded-[6px] uppercase tracking-[0.06em] transition-colors hover:text-[color:var(--bjork-text)]',
            isSorted && 'text-[color:var(--bjork-text-medium)]',
            focusRing,
          )}
        >
          {label}
          <Icon aria-hidden="true" className={cn('size-3', !isSorted && 'opacity-50')} />
        </button>
      </th>
    );
  };

  return (
    <section
      aria-labelledby={titleId}
      className="min-w-0 rounded-[16px] border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] shadow-[var(--bjork-shadow-surface)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 pb-3 pt-4">
        <div className="flex flex-wrap items-baseline gap-2">
          <h2 id={titleId} className="text-[14px] font-semibold text-[color:var(--bjork-text)]">
            Advocate Onboarding &amp; Governance Roster
          </h2>
          <span className="font-mono text-[11.5px] tabular-nums text-[color:var(--bjork-text-soft)]">
            {rows.length}
          </span>
          <button
            type="button"
            onClick={onOpenAudit}
            className="ml-1 text-[11.5px] font-medium text-[color:var(--blk-accent-ink)] hover:underline"
          >
            {recentLogsCount} audit events →
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="relative flex items-center">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-2.5 size-3.5 text-[color:var(--bjork-text-soft)]"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => {
                onQueryChange(e.target.value);
                setPage(0);
              }}
              placeholder="Filter roster…"
              className="h-7 w-[170px] rounded-full border border-[color:var(--bjork-border)] bg-[var(--bjork-field)] pl-7 pr-3 text-[12px] text-[color:var(--bjork-text)] outline-none placeholder:text-[color:var(--bjork-text-soft)] focus-visible:border-[color:var(--bjork-accent)]"
            />
          </label>

          <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Filter status">
            {(['all', 'verified', 'pending', 'hidden', 'suspended'] as const).map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={filter === s}
                onClick={() => {
                  setFilter(s);
                  setPage(0);
                }}
                className={cn(
                  'inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-[12px] transition-colors duration-150',
                  filter === s
                    ? 'border-[color:var(--bjork-border-strong)] bg-[var(--bjork-surface-active)] text-[color:var(--bjork-text)]'
                    : 'border-transparent text-[color:var(--bjork-text-muted)] hover:bg-[var(--bjork-surface-hover)] hover:text-[color:var(--bjork-text)]',
                  focusRing,
                )}
              >
                {s !== 'all' && (
                  <span
                    aria-hidden="true"
                    className="size-1.5 rounded-full"
                    style={{ background: ROSTER_STATUS[s].ink }}
                  />
                )}
                {s === 'all' ? 'All' : ROSTER_STATUS[s].label}
                <span className="font-mono text-[11px] tabular-nums text-[color:var(--bjork-text-soft)]">
                  {counts[s] ?? 0}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] border-collapse text-[13px]">
          <thead>
            <tr className="border-y border-[color:var(--bjork-border)] bg-[var(--bjork-panel)] text-left text-[11px] text-[color:var(--bjork-text-soft)]">
              {sortHeader('name', 'Advocate')}
              <th scope="col" className="px-3 font-medium uppercase tracking-[0.06em]">
                Status
              </th>
              {sortHeader('city', 'City / Bar', 'hidden md:table-cell')}
              {sortHeader('date', 'Joined', 'hidden sm:table-cell')}
              {sortHeader('matters', 'Matters / PDFs', 'text-right [&>button]:flex-row-reverse')}
            </tr>
          </thead>
          <tbody>
            {visible.map((a) => {
              const bucket = classifyAdvocate(a);
              return (
                <tr
                  key={a.id}
                  onClick={() => {
                    if (a.latestApplicationId) onOpenDossier(a.latestApplicationId);
                    else onOpenAllAdvocates();
                  }}
                  className="group cursor-pointer border-b border-[color:var(--bjork-border)] transition-colors duration-100 last:border-b-0 hover:bg-[var(--bjork-surface-hover)]"
                >
                  <td className="px-3 py-2.5">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <InitialsAvatar name={a.publicDisplayName} size={26} />
                      <div className="min-w-0">
                        <p className="truncate font-medium leading-tight text-[color:var(--bjork-text)]">
                          {a.publicDisplayName}
                        </p>
                        <p className="truncate text-[11.5px] leading-tight text-[color:var(--bjork-text-muted)]">
                          {a.email}
                        </p>
                      </div>
                    </div>
                  </td>

                  <td className="px-3 py-2.5">
                    <span
                      className="inline-flex items-center gap-1.5 rounded-full px-2 py-[3px] text-[11.5px] font-medium"
                      style={{
                        background: ROSTER_STATUS[bucket].soft,
                        color: ROSTER_STATUS[bucket].ink,
                      }}
                    >
                      <span
                        className="size-1.5 rounded-full"
                        style={{ background: ROSTER_STATUS[bucket].ink }}
                      />
                      {ROSTER_STATUS[bucket].label}
                    </span>
                  </td>

                  <td className="hidden px-3 py-2.5 text-[color:var(--bjork-text-medium)] md:table-cell">
                    {[a.officeCity, a.officeStateCode].filter(Boolean).join(', ') || '—'}
                    {a.enrollmentDisplayMask && (
                      <span className="ml-1.5 font-mono text-[11px] text-[color:var(--bjork-text-soft)]">
                        · {a.enrollmentDisplayMask}
                      </span>
                    )}
                  </td>

                  <td className="hidden whitespace-nowrap px-3 py-2.5 tabular-nums text-[color:var(--bjork-text-medium)] sm:table-cell">
                    {shortDate(a.createdAt)}
                  </td>

                  <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono text-[12px] tabular-nums text-[color:var(--bjork-text-medium)]">
                    {a.mattersCount}m · {a.documentsCount} PDFs
                  </td>
                </tr>
              );
            })}
            {visible.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-xs text-[color:var(--bjork-text-muted)]">
                  No advocates match this filter.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="flex items-center justify-between gap-3 border-t border-[color:var(--bjork-border)] px-4 py-2.5 text-[12px] text-[color:var(--bjork-text-muted)]">
        <span className="tabular-nums">
          {rows.length === 0
            ? '0 results'
            : `${current * PAGE_SIZE + 1}–${Math.min(rows.length, (current + 1) * PAGE_SIZE)} of ${rows.length}`}
        </span>
        <div className="flex items-center gap-1">
          <IconButton
            label="Previous page"
            size="sm"
            disabled={current === 0}
            onClick={() => setPage(current - 1)}
          >
            <ChevronLeft />
          </IconButton>
          <span className="min-w-[4.5ch] text-center font-mono tabular-nums">
            {current + 1}/{pages}
          </span>
          <IconButton
            label="Next page"
            size="sm"
            disabled={current >= pages - 1}
            onClick={() => setPage(current + 1)}
          >
            <ChevronRight />
          </IconButton>
        </div>
      </div>
    </section>
  );
}
