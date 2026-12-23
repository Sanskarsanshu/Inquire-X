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
  ArrowRight,
  ArrowUp,
  Check,
  Clock,
  Download,
  Info,
  MessageSquare,
} from 'lucide-react';
import { BlockButton } from '@/components/ui/app-dashboard-shell-utils/app-block-kit';
import { CALM, EXPO, IN_OUT, Segmented } from '@/components/ui/corbel-shell';
import type { ConversationSummary } from '@/lib/api';

export type PracticeScope = 'all' | 'online' | 'chamber';

export interface AdvocateOverviewAnalyticsProps {
  displayName: string;
  conversations: ConversationSummary[];
  clientConversationsCount: number;
  unreadCount: number;
  openMattersCount: number;
  totalMattersCount: number;
  privateDocsCount: number;
  isVerified: boolean;
  verificationStatus: string;
  profileScore: number;
  practiceAreas: string[];
  onNavigate: (view: 'messages' | 'matters' | 'verification' | 'ai') => void;
  onToast: (msg: string) => void;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DAYPARTS = ['8 AM – 11 AM', '11 AM – 2 PM', '2 PM – 6 PM', '6 PM – 10 PM'];
const DAYPART_SHORT = ['8–11a', '11–2p', '2–6p', '6–10p'];

function buildMonthlySeries(
  conversations: ConversationSummary[],
  targetYear: number,
  scope: PracticeScope,
): number[] {
  const counts = Array.from({ length: 12 }, () => 0);
  if (scope === 'chamber') return counts; // All platform threads are online unless chamber records exist
  for (const c of conversations) {
    const dt = new Date(c.lastMessageAt);
    if (Number.isNaN(dt.getTime())) continue;
    if (dt.getFullYear() === targetYear) {
      counts[dt.getMonth()] += 1;
    }
  }
  return counts;
}

function axisMaxForSeries(cur: number[], prev: number[]): number {
  const top = Math.max(4, ...cur, ...prev) * 1.2;
  const step = [1, 2, 5, 10, 15, 20, 25].find((st) => st * 4 >= top) ?? Math.ceil(top / 4);
  return step * 4;
}

function buildHeatMatrix(conversations: ConversationSummary[], scope: PracticeScope): number[][] {
  const grid = Array.from({ length: 4 }, () => Array.from({ length: 7 }, () => 0));
  if (scope === 'chamber') return grid;
  for (const c of conversations) {
    const dt = new Date(c.lastMessageAt);
    if (Number.isNaN(dt.getTime())) continue;
    const dayIdx = (dt.getDay() + 6) % 7; // Mon=0 .. Sun=6
    const hr = dt.getHours();
    const row = hr < 11 ? 0 : hr < 14 ? 1 : hr < 18 ? 2 : 3;
    grid[row][dayIdx] += 1;
  }
  return grid;
}

function buildEqBars(profileScore: number): number[] {
  const ratio = Math.max(0.08, Math.min(1, profileScore / 100));
  return Array.from({ length: 10 }, (_, i) =>
    Number(Math.min(1, Math.max(0.1, ratio * (0.65 + (i / 10) * 0.4))).toFixed(2)),
  );
}

const fillY = (v: number, max: number) => (1 - Math.min(1, v / Math.max(1, max))) * 100;
const num = (n: number) => Math.round(n).toLocaleString('en-US');

/* ── Micro Primitives (Styled natively in Bjork tokens) ───────────────── */
function Count({
  value,
  format = num,
  duration = 1.0,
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

function DeltaPill({ v, points = false }: { v: number; points?: boolean }) {
  const down = v < 0;
  const txt = points ? `${Math.abs(v * 100).toFixed(1)} pt` : `${Math.abs(v * 100).toFixed(1)}%`;
  return (
    <span
      className={`inline-flex h-5 items-center gap-0.5 rounded-full px-1.5 text-[11px] font-semibold ${
        down
          ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
          : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
      }`}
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

/* ── KPI Card with Mini Chart ─────────────────────────────────────────── */
function KpiCard({
  i,
  featured = false,
  label,
  tip,
  value,
  format = num,
  delta,
  points,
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
  points?: boolean;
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
            <Count value={value} format={format} duration={0.95} delay={0.12 + i * 0.05} />
          </p>
          <div className="flex flex-wrap items-center gap-1.5 text-[11.5px] text-[color:var(--bjork-text-soft)]">
            <DeltaPill v={delta} points={points} />
            <span className="hidden sm:inline">vs last month</span>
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
  const max = Math.max(1, ...values);
  return (
    <span className="flex h-[40px] items-stretch gap-[5px]">
      {values.map((v, i) => (
        <span
          key={i}
          className="relative w-[13px] overflow-hidden rounded-[5px] bg-[var(--bjork-surface-hover)]"
        >
          <motion.span
            className="absolute inset-0 rounded-[5px]"
            style={{
              background:
                i === values.length - 1 ? 'var(--blk-accent-fill)' : 'var(--bjork-border-strong)',
            }}
            initial={{ y: '100%' }}
            animate={{ y: `${fillY(v * 0.92, max)}%` }}
            transition={{ duration: 0.75, ease: EXPO, delay: delay + i * 0.07 }}
          />
        </span>
      ))}
    </span>
  );
}

function MiniSpark({ series, curMonth, delay }: { series: number[]; curMonth: number; delay: number }) {
  const id = useId().replace(/:/g, '');
  const pts = Array.from({ length: 8 }, (_, i) => series[(curMonth - 7 + i + 12) % 12] ?? 0);
  const lo = Math.min(...pts) * 0.85;
  const hi = Math.max(...pts, lo + 1);
  const xy = pts.map((v, i) => [4 + i * (74 / 7), 34 - ((v - lo) / (hi - lo)) * 26] as const);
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
      <b className="absolute inset-0 grid place-items-center font-mono text-[10.5px] font-semibold">
        <Count value={safe * 100} format={(n) => `${Math.round(n)}%`} duration={1.0} delay={delay} />
      </b>
    </span>
  );
}

function MiniEqualiser({ values, delay }: { values: number[]; delay: number }) {
  return (
    <span className="flex h-[40px] items-stretch gap-[3px]">
      {values.map((v, i) => (
        <span
          key={i}
          className="relative w-[5px] overflow-hidden rounded-[3px] bg-[var(--bjork-surface-hover)]"
        >
          <motion.span
            className="absolute inset-0 rounded-[3px]"
            style={{
              background:
                i === values.length - 1 ? 'var(--blk-accent-fill)' : 'var(--bjork-border-strong)',
            }}
            initial={{ y: '100%' }}
            animate={{ y: `${fillY(v, 1)}%` }}
            transition={{ duration: 0.7, ease: EXPO, delay: delay + i * 0.03 }}
          />
        </span>
      ))}
    </span>
  );
}

/* ── Practice Readiness 31-Tick Gauge ─────────────────────────────────── */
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

function PracticeGauge({ score, delta }: { score: number; delta: number }) {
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
        aria-label={`Practice readiness score ${score} of 100`}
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
          <span className="inline-flex h-5 items-center gap-0.5 rounded-full bg-emerald-500/15 px-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
            +{delta}
          </span>
        </p>
        <small className="text-[11.5px] text-[color:var(--bjork-text-soft)]">of 100 points</small>
      </div>
    </div>
  );
}

/* ── Monthly Consultations Travelling-Lens Bar Chart ──────────────────── */
function ConsultationsBarChart({
  scope,
  conversations,
  currentYear,
  currentMonth,
}: {
  scope: PracticeScope;
  conversations: ConversationSummary[];
  currentYear: number;
  currentMonth: number;
}) {
  const [year, setYear] = useState<'cur' | 'prev'>('cur');
  const [pinned, setPinned] = useState(currentMonth);
  const [shown, setShown] = useState(currentMonth);
  const [entered, setEntered] = useState(false);
  const [plotRef, plot] = useSize<HTMLDivElement>();
  const colsRef = useRef<HTMLDivElement>(null);
  const btns = useRef<(HTMLButtonElement | null)[]>([]);
  const reduce = useReducedMotion();

  useEffect(() => {
    const t = window.setTimeout(() => setEntered(true), reduce ? 0 : 950);
    return () => window.clearTimeout(t);
  }, [reduce]);

  const cur = useMemo(() => buildMonthlySeries(conversations, currentYear, scope), [conversations, currentYear, scope]);
  const prev = useMemo(() => buildMonthlySeries(conversations, currentYear - 1, scope), [conversations, currentYear, scope]);
  const data = year === 'cur' ? cur : prev;
  const max = axisMaxForSeries(cur, prev);
  const isFc = (i: number) => year === 'cur' && i > currentMonth;
  const done = data.filter((_, i) => !isFc(i));
  const avg = done.reduce((a, b) => a + b, 0) / Math.max(1, done.length);
  const total = done.reduce((a, b) => a + b, 0);
  const yr = year === 'cur' ? currentYear : currentYear - 1;
  const v = data[shown] ?? 0;
  const prevVal = prev[shown] ?? 0;
  const yoy = year === 'cur' && prevVal > 0 ? ((cur[shown] ?? 0) - prevVal) / prevVal : null;

  const H = plot.h || 226;
  const barTop = (H * fillY(v, max)) / 100;
  const tipY = Math.max(-8, barTop - 86 - 12);

  const nearest = (x: number) => {
    const box = colsRef.current?.getBoundingClientRect();
    if (!box || !box.width) return shown;
    return Math.max(0, Math.min(11, Math.floor(((x - box.left) / box.width) * 12)));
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
              ? 11
              : -1;
    if (n < 0 || n > 11) return;
    e.preventDefault();
    setPinned(n);
    setShown(n);
    btns.current[n]?.focus();
  };

  const glide = entered ? { duration: 0.42, ease: EXPO } : { duration: 0.6, ease: EXPO, delay: 0.85 };

  return (
    <>
      <header className="mb-3.5 flex min-h-8 flex-wrap items-center gap-x-2.5 gap-y-1.5">
        <h2 className="flex items-center gap-1.5 text-[14px] font-semibold text-[color:var(--bjork-text)]">
          Monthly Consultations
          <InfoHint
            text={`Real client consultation threads by month in ${yr}.`}
          />
        </h2>
        <span className="font-mono text-[12px] text-[color:var(--bjork-text-soft)]">
          {num(total)} {year === 'cur' ? 'YTD' : `in ${currentYear - 1}`}
        </span>
        <div className="ml-auto">
          <Segmented<'prev' | 'cur'>
            compact
            label="Year"
            items={[
              { id: 'prev', label: String(currentYear - 1) },
              { id: 'cur', label: String(currentYear) },
            ]}
            value={year}
            onChange={setYear}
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

          {/* Dashed average line */}
          <motion.div
            className="pointer-events-none absolute left-9 right-0 top-0 z-[2] h-0 border-t-[1.5px] border-dashed border-[color:var(--bjork-accent)]"
            initial={{ opacity: 0, y: H }}
            animate={{ opacity: 1, y: H * (1 - avg / max) }}
            transition={{ duration: 0.8, ease: EXPO, delay: entered ? 0.1 : 0.7 }}
            aria-hidden="true"
          >
            <span className="absolute -top-[21px] right-0 rounded-md bg-[var(--bjork-accent-soft)] px-1.5 py-px font-mono text-[10.5px] font-semibold text-[color:var(--blk-accent-ink)]">
              avg {avg.toFixed(1)}/mo
            </span>
          </motion.div>

          {/* 12 Month Bars + Travelling Accent Lens */}
          <div
            ref={colsRef}
            role="group"
            aria-label={`Monthly consultations, ${yr}`}
            className="absolute inset-y-0 left-9 right-0 grid grid-cols-12"
            onPointerMove={(e) => {
              if (e.pointerType === 'mouse') {
                const i = nearest(e.clientX);
                if (i !== shown) setShown(i);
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
              style={{ width: 'calc(100% / 12)' }}
              initial={{ x: '0%', opacity: 0 }}
              animate={{ x: `${shown * 100}%`, opacity: 1 }}
              transition={{ x: glide, opacity: { duration: 0.25, delay: entered ? 0 : 0.8 } }}
              aria-hidden="true"
            >
              <span className="relative h-full w-[min(28px,66%)] overflow-hidden rounded-full">
                <motion.span
                  className="absolute inset-0 rounded-full"
                  style={{
                    background: isFc(shown)
                      ? 'repeating-linear-gradient(-45deg, rgba(255,255,255,0.28) 0 2px, transparent 2px 7px), var(--blk-accent-fill)'
                      : 'var(--blk-accent-fill)',
                  }}
                  initial={{ y: '100%' }}
                  animate={{ y: `${fillY(v, max)}%` }}
                  transition={
                    entered
                      ? { duration: 0.45, ease: EXPO }
                      : { duration: 0.65, ease: EXPO, delay: 0.85 }
                  }
                >
                  <span className="absolute left-1/2 top-[6px] -ml-[4px] h-2 w-2 rounded-full bg-[var(--blk-accent-fill-ink)] opacity-90" />
                </motion.span>
              </span>
            </motion.div>

            {MONTHS.map((m, i) => (
              <button
                key={m}
                ref={(el) => {
                  btns.current[i] = el;
                }}
                type="button"
                tabIndex={i === pinned ? 0 : -1}
                aria-label={`${m} ${yr}: ${data[i] ?? 0} consultations${isFc(i) ? ' projected' : ''}`}
                onFocus={() => setShown(i)}
                onBlur={() => setShown(pinned)}
                onKeyDown={onKey(i)}
                className="relative flex h-full justify-center rounded-lg focus-visible:outline-none"
              >
                <span className="relative h-full w-[min(28px,66%)] overflow-hidden rounded-full">
                  <motion.span
                    className={`absolute inset-0 rounded-full ${
                      isFc(i)
                        ? 'border border-dashed border-[color:var(--bjork-border-strong)] bg-[var(--bjork-panel)]'
                        : 'bg-[var(--bjork-surface-hover)]'
                    }`}
                    style={{
                      backgroundImage: isFc(i)
                        ? undefined
                        : 'repeating-linear-gradient(-45deg, var(--bjork-border) 0 2px, transparent 2px 7px)',
                    }}
                    initial={{ y: '100%' }}
                    animate={{ y: `${fillY(data[i] ?? 0, max)}%` }}
                    transition={{
                      duration: entered ? 0.5 : 0.8,
                      ease: EXPO,
                      delay: (entered ? 0.03 : 0.25) + i * 0.025,
                    }}
                  />
                </span>
                <span
                  className={`absolute -bottom-[24px] font-mono text-[10.5px] transition-colors ${
                    i === shown
                      ? 'font-semibold text-[color:var(--bjork-text)]'
                      : 'text-[color:var(--bjork-text-soft)]'
                  }`}
                >
                  {m}
                </span>
              </button>
            ))}

            {/* Floating Tooltip */}
            <motion.div
              className="pointer-events-none absolute left-0 top-0 z-[3]"
              style={{ width: 'calc(100% / 12)' }}
              initial={{ x: '0%', y: tipY, opacity: 0 }}
              animate={{ x: `${shown * 100}%`, y: tipY, opacity: 1 }}
              transition={{
                x: glide,
                y: glide,
                opacity: { duration: 0.25, delay: entered ? 0 : 1.05 },
              }}
              aria-hidden="true"
            >
              <motion.div
                className="absolute left-1/2 top-0 min-w-[154px] rounded-xl border border-[color:var(--bjork-border-strong)] bg-[var(--bjork-text)] px-3 py-2 text-[11.5px] text-[color:var(--bjork-surface)] shadow-xl"
                initial={false}
                animate={{ x: `-${10 + (shown / 11) * 80}%` }}
                transition={glide}
              >
                <p className="mb-1 flex items-center justify-between gap-2 font-semibold">
                  <span>
                    {MONTHS[shown]} {yr}
                  </span>
                  {isFc(shown) && (
                    <span className="rounded bg-white/15 px-1.5 py-px text-[10px]">Proj.</span>
                  )}
                </p>
                <div className="flex justify-between gap-4 opacity-85">
                  <span>Consultations</span>
                  <span className="font-mono font-semibold">{v}</span>
                </div>
                <div className="mt-0.5 flex justify-between gap-4 opacity-85">
                  <span>vs last year</span>
                  <span className="font-mono font-semibold">
                    {yoy === null ? '—' : `${yoy >= 0 ? '+' : '−'}${Math.abs(yoy * 100).toFixed(1)}%`}
                  </span>
                </div>
              </motion.div>
            </motion.div>
          </div>
        </div>
      </div>
    </>
  );
}

/* ── Client Inquiry Heatmap (Adapts to all 5 Bjork Palettes!) ─────────── */
function InquiryHeatmap({
  scope,
  conversations,
}: {
  scope: PracticeScope;
  conversations: ConversationSummary[];
}) {
  const h = useMemo(() => buildHeatMatrix(conversations, scope), [conversations, scope]);
  const max = Math.max(1, ...h.flat());
  const level = (v: number) => (v <= 0 ? 0 : Math.max(1, Math.ceil((v / max) * 4)));
  const [hot, setHot] = useState<{ r: number; c: number; x: number; y: number } | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  const cellStyle = (lvl: number) => {
    if (lvl === 0) return { background: 'var(--bjork-panel)' };
    const opacities = [0, 0.22, 0.44, 0.7, 0.95];
    return {
      background: 'var(--bjork-accent)',
      opacity: opacities[lvl],
    };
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
          Client Inquiries by Time
          <InfoHint text="Peak hours when clients message or request audio/video consultations." />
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
        className="grid grid-cols-[90px_repeat(7,minmax(0,1fr))] items-center gap-1.5 max-md:grid-cols-[48px_repeat(7,minmax(0,1fr))]"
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
        {h.map((row, r) => (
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
            <b className="font-semibold">{h[hot.r]?.[hot.c] ?? 0} inquiries</b>{' '}
            <span className="opacity-75">
              · {DAYS[hot.c]}, {DAYPARTS[hot.r]}
            </span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/* ── Practice Mix Interactive Donut ───────────────────────────────────── */
const DONUT_GAP = 1.6;
const DONUT_COLORS = ['var(--blk-accent-fill)', 'var(--bjork-accent)', 'var(--bjork-border-strong)'];

function PracticeDonut({
  scope,
  areas,
  conversations,
}: {
  scope: PracticeScope;
  areas: string[];
  conversations: ConversationSummary[];
}) {
  const [focus, setFocus] = useState(-1);
  const { parts, total } = useMemo(() => {
    const filtered = scope === 'chamber' ? [] : conversations;
    const counts = new Map<string, number>();
    for (const c of filtered) {
      const cat = c.matter.category || areas[0] || 'General Legal';
      counts.set(cat, (counts.get(cat) ?? 0) + 1);
    }
    const sorted = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
    const totalCount = filtered.length;
    if (totalCount === 0) {
      return {
        total: 0,
        parts: [
          { label: areas[0] || 'Property / Tenancy', count: 0, value: 0 },
          { label: areas[1] || 'Civil / Contract', count: 0, value: 0 },
          { label: areas[2] || 'Consumer & Family', count: 0, value: 0 },
        ],
      };
    }
    const top2 = sorted.slice(0, 2);
    const restCount = sorted.slice(2).reduce((s, [, n]) => s + n, 0);
    const items = top2.map(([label, count]) => ({
      label,
      count,
      value: Math.round((count / totalCount) * 100),
    }));
    if (restCount > 0) {
      items.push({
        label: sorted.length === 3 ? sorted[2][0] : 'Other Practice Areas',
        count: restCount,
        value: Math.max(0, 100 - items.reduce((s, x) => s + x.value, 0)),
      });
    }
    return { total: totalCount, parts: items };
  }, [scope, areas, conversations]);
  let acc = 0;
  const segs =
    total > 0
      ? parts.map((p) => {
          const s = { start: acc, len: p.value };
          acc += s.len;
          return s;
        })
      : [];
  const k = focus < 0 ? 0 : focus;
  const activePart = parts[k];

  return (
    <>
      <header className="mb-3.5 flex min-h-8 items-center">
        <h2 className="flex items-center gap-1.5 text-[14px] font-semibold text-[color:var(--bjork-text)]">
          Practice Mix
          <InfoHint text="Share of live client inquiries across your practice areas." />
        </h2>
      </header>

      <div className="grid grid-cols-[minmax(0,1fr)_152px] items-center gap-4 max-sm:grid-cols-1">
        <div className="min-w-0">
          <p className="font-mono text-[26px] font-semibold leading-none tracking-[-0.02em] text-[color:var(--bjork-text)]">
            <Count value={total} duration={0.95} />
          </p>
          <p className="mt-1.5 flex items-center gap-1.5 text-[11.5px] text-[color:var(--bjork-text-soft)]">
            {total === 1 ? 'live client inquiry' : 'live client inquiries'}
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
                      opacity: i === 1 ? 0.65 : 1,
                    }}
                  />
                  <span className="flex-1 truncate text-left text-[12.5px] text-[color:var(--bjork-text-medium)]">
                    {part.label}
                  </span>
                  <b className="font-mono text-[12px] font-semibold text-[color:var(--bjork-text)]">
                    {part.value}%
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
            aria-label="Practice mix breakdown"
          >
            <circle
              cx="80"
              cy="80"
              r="60"
              fill="none"
              stroke="var(--bjork-surface-hover)"
              strokeWidth={19}
            />
            {segs.map((s, i) => (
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
                  pathLength: Math.max(0, s.len - DONUT_GAP) / 100,
                  rotate: -90 + (s.start + DONUT_GAP / 2) * 3.6,
                  opacity: focus < 0 || focus === i ? (i === 1 ? 0.68 : 1) : 0.25,
                  scale: focus === i ? 1.04 : 1,
                }}
                transition={{ duration: 0.75, ease: IN_OUT }}
                style={{ originX: '50%', originY: '50%' }}
              />
            ))}
          </svg>
          <div className="pointer-events-none absolute inset-0 grid place-content-center px-4 text-center">
            <b className="font-mono text-[22px] font-semibold leading-none text-[color:var(--bjork-text)]">
              {activePart?.value ?? 0}%
            </b>
            <small className="mt-1 truncate text-[10.5px] text-[color:var(--bjork-text-soft)]">
              {activePart?.label}
            </small>
          </div>
        </div>
      </div>
    </>
  );
}

/* ── Main Exported Overview View ──────────────────────────────────────── */
export function AdvocateOverviewAnalytics({
  displayName,
  conversations,
  clientConversationsCount,
  unreadCount,
  openMattersCount,
  totalMattersCount,
  privateDocsCount,
  isVerified,
  verificationStatus,
  profileScore,
  practiceAreas,
  onNavigate,
  onToast,
}: AdvocateOverviewAnalyticsProps) {
  const [scope, setScope] = useState<PracticeScope>('all');
  const [exported, setExported] = useState(false);

  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth();
  const series = useMemo(
    () => buildMonthlySeries(conversations, currentYear, scope),
    [conversations, currentYear, scope],
  );
  const curMonth = series[currentMonth] ?? 0;
  const prevMonth = currentMonth > 0 ? (series[currentMonth - 1] ?? 0) : 0;
  const last3 = [
    series[(currentMonth - 2 + 12) % 12] ?? 0,
    prevMonth,
    curMonth,
  ];
  const monthDelta = prevMonth > 0 ? (curMonth - prevMonth) / prevMonth : 0;
  const eqBars = useMemo(() => buildEqBars(profileScore), [profileScore]);

  const handleExportCsv = () => {
    const rows: (string | number)[][] = [
      [displayName, `Practice Analytics (${scope})`],
      [],
      ['Metric', 'Value'],
      ['Client Conversations', clientConversationsCount],
      ['Open Matters', openMattersCount],
      ['Private Matter Files', privateDocsCount],
      ['Profile Readiness', `${profileScore}%`],
      ['Verification Status', verificationStatus],
      [],
      ['Month', `Consultations ${currentYear}`],
      ...MONTHS.map((m, i) => [m, series[i] ?? 0]),
    ];
    const csv = rows.map((row) => row.join(',')).join('\n');
    try {
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `inquirex-practice-${scope}-${currentYear}.csv`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      // ignore sandbox block
    }
    setExported(true);
    window.setTimeout(() => setExported(false), 1600);
    onToast(`Exported inquirex-practice-${scope}-${currentYear}.csv`);
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Editorial Top Header + Controls */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[24px] font-bold leading-[1.25] tracking-[-0.02em]">
            Practice Dashboard
          </h1>
          <p className="mt-1 text-[13px] text-[color:var(--bjork-text-muted)]">
            Welcome back, {displayName} · Live consultations, inquiries, and verification readiness.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Segmented<PracticeScope>
            compact
            label="Practice channel"
            items={[
              { id: 'all', label: 'All Practice' },
              { id: 'online', label: 'Online' },
              { id: 'chamber', label: 'Chamber' },
            ]}
            value={scope}
            onChange={setScope}
          />
          <p className="hidden items-center gap-1.5 px-1 text-[12px] text-[color:var(--bjork-text-soft)] xl:flex">
            <Clock size={13.5} aria-hidden="true" />
            <span>
              {MONTHS[currentMonth]} {currentYear}
            </span>
          </p>
          <BlockButton variant="secondary" size="sm" onClick={() => onNavigate('messages')}>
            <MessageSquare size={13.5} />
            <span>
              Inbox{unreadCount > 0 ? ` (${unreadCount})` : ''}
            </span>
          </BlockButton>
          <BlockButton size="sm" onClick={handleExportCsv}>
            {exported ? <Check size={13.5} /> : <Download size={13.5} />}
            <span>Export</span>
          </BlockButton>
        </div>
      </div>

      {/* 12-Column Analytics Grid */}
      <div className="grid grid-cols-12 gap-4">
        {/* 4 Animated KPI Cards */}
        <section
          aria-label="Key practice metrics"
          className="col-span-12 grid grid-cols-2 gap-3.5 lg:grid-cols-4"
        >
          <KpiCard
            i={0}
            featured
            label="Client Threads"
            tip="Active real-time client conversations in your inbox."
            value={clientConversationsCount}
            delta={monthDelta}
            actionLabel="Open messages & calls"
            onAction={() => onNavigate('messages')}
          >
            <MiniBars values={last3} delay={0.2} />
          </KpiCard>

          <KpiCard
            i={1}
            label="Consultations (MTD)"
            tip="Live client consultations active this month."
            value={curMonth}
            delta={monthDelta}
            actionLabel="Open client matters"
            onAction={() => onNavigate('matters')}
          >
            <MiniSpark series={series} curMonth={currentMonth} delay={0.2} />
          </KpiCard>

          <KpiCard
            i={2}
            label="Open Matters"
            tip="Active legal matters progressing through intake, drafting, or filing."
            value={openMattersCount}
            delta={0}
            actionLabel="Manage matter queue"
            onAction={() => onNavigate('matters')}
          >
            <MiniRing share={openMattersCount / Math.max(1, totalMattersCount)} delay={0.2} />
          </KpiCard>

          <KpiCard
            i={3}
            label="Profile Readiness"
            tip="Completeness of your Advocate profile and Bar Council verification."
            value={profileScore}
            format={(n) => `${Math.round(n)}%`}
            delta={0}
            points
            actionLabel={isVerified ? 'Verified profile' : 'Complete verification'}
            onAction={() => onNavigate('verification')}
          >
            <MiniEqualiser values={eqBars} delay={0.2} />
          </KpiCard>
        </section>

        {/* Row 2: Practice Readiness Gauge (4 cols) + Monthly Consultations Chart (8 cols) */}
        <section
          aria-label="Practice readiness score"
          className="col-span-12 flex flex-col justify-between rounded-[16px] border border-[color:var(--bjork-border)] bg-[var(--bjork-panel)] p-5 shadow-[var(--bjork-shadow-surface)] lg:col-span-4"
        >
          <header className="mb-2 flex items-center justify-between">
            <h2 className="flex items-center gap-1.5 text-[14px] font-semibold text-[color:var(--bjork-text)]">
              Practice Readiness
              <InfoHint text="Score out of 100 combining Bar verification, profile completeness, and availability." />
            </h2>
            <span className="rounded-full bg-[var(--bjork-accent-soft)] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[color:var(--blk-accent-ink)]">
              {isVerified ? 'VERIFIED' : 'PENDING'}
            </span>
          </header>

          <PracticeGauge score={profileScore} delta={0} />

          <div className="mt-4 space-y-1">
            <h3 className="text-[13.5px] font-semibold text-[color:var(--bjork-text)]">
              {isVerified ? 'Directory & Consultation Ready' : 'Complete Bar Verification'}
            </h3>
            <p className="text-[12.5px] leading-relaxed text-[color:var(--bjork-text-muted)]">
              {isVerified
                ? 'Your Bar Council credentials are verified and your Verification Certificate is live for clients.'
                : 'Submit your State Bar Council enrollment so the Admin can approve your public certificate.'}
            </p>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('verification')}
            className="mt-4 inline-flex items-center gap-1.5 self-start text-[12.5px] font-semibold text-[color:var(--blk-accent-ink)] underline underline-offset-4 hover:opacity-80"
          >
            <span>{isVerified ? 'Manage public profile' : 'Go to Bar Verification'}</span>
            <ArrowRight size={13.5} aria-hidden="true" />
          </button>
        </section>

        <section
          aria-label="Monthly consultations"
          className="col-span-12 rounded-[16px] border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] p-5 shadow-[var(--bjork-shadow-surface)] lg:col-span-8"
        >
          <ConsultationsBarChart
            scope={scope}
            conversations={conversations}
            currentYear={currentYear}
            currentMonth={currentMonth}
          />
        </section>

        {/* Row 3: Inquiry Heatmap (7 cols) + Practice Mix Donut (5 cols) */}
        <section
          aria-label="Client inquiries by time"
          className="col-span-12 rounded-[16px] border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] p-5 shadow-[var(--bjork-shadow-surface)] lg:col-span-7"
        >
          <InquiryHeatmap scope={scope} conversations={conversations} />
        </section>

        <section
          aria-label="Practice mix"
          className="col-span-12 rounded-[16px] border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] p-5 shadow-[var(--bjork-shadow-surface)] lg:col-span-5"
        >
          <PracticeDonut scope={scope} areas={practiceAreas} conversations={conversations} />
        </section>
      </div>
    </div>
  );
}
