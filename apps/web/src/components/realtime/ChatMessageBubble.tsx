'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Check,
  CheckCheck,
  Download,
  ExternalLink,
  Languages,
  Pause,
  Play,
  X,
} from 'lucide-react';
import { conversationsApi, ragApi, type ConversationMessageItem } from '@/lib/api';
import { UI_TEXT, type AppLang } from '@/lib/i18n';

const bubbleTranslationCache = new Map<string, string>();

/* -------------------------------------------------------------------------- */
/* Authenticated Media & PDF Page-1 Thumbnail Caches                          */
/* -------------------------------------------------------------------------- */

const blobUrlCache = new Map<string, string>();
const pdfMetaCache = new Map<string, { previewUrl: string | null; pageCount: number | null }>();

type PdfJsLib = {
  GlobalWorkerOptions: { workerSrc: string };
  getDocument: (src: { data: ArrayBuffer }) => {
    promise: Promise<{
      numPages: number;
      getPage: (n: number) => Promise<{
        getViewport: (opts: { scale: number }) => { width: number; height: number };
        render: (opts: {
          canvasContext: CanvasRenderingContext2D;
          viewport: { width: number; height: number };
        }) => { promise: Promise<void> };
      }>;
      destroy: () => Promise<void>;
    }>;
  };
};

let pdfJsPromise: Promise<PdfJsLib | null> | null = null;

function loadPdfJs(): Promise<PdfJsLib | null> {
  if (typeof window === 'undefined') return Promise.resolve(null);
  if (!pdfJsPromise) {
    pdfJsPromise = (async () => {
      try {
        // Dynamic runtime ESM import from /public/pdfjs so Next.js webpack never bundles pdfjs
        const dynamicImport = new Function('u', 'return import(u)') as (
          url: string,
        ) => Promise<PdfJsLib>;
        const lib = await dynamicImport('/pdfjs/pdf.min.mjs');
        lib.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.mjs';
        return lib;
      } catch {
        return null;
      }
    })();
  }
  return pdfJsPromise;
}

function useAuthBlobUrl(relativeUrl: string | null | undefined): string | null {
  const fullUrl = relativeUrl ? conversationsApi.attachmentUrl(relativeUrl) : null;
  const [blobUrl, setBlobUrl] = useState<string | null>(() =>
    fullUrl ? blobUrlCache.get(fullUrl) ?? null : null,
  );

  useEffect(() => {
    if (!fullUrl) {
      setBlobUrl(null);
      return;
    }
    const cached = blobUrlCache.get(fullUrl);
    if (cached) {
      setBlobUrl(cached);
      return;
    }
    let cancelled = false;
    fetch(fullUrl, { credentials: 'include' })
      .then((res) => (res.ok ? res.blob() : null))
      .then((blob) => {
        if (!blob || cancelled) return;
        const objUrl = URL.createObjectURL(blob);
        blobUrlCache.set(fullUrl, objUrl);
        setBlobUrl(objUrl);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [fullUrl]);

  return blobUrl;
}

function usePdfPreview(relativeUrl: string | null | undefined, enabled: boolean) {
  const fullUrl = relativeUrl ? conversationsApi.attachmentUrl(relativeUrl) : null;
  const cached = fullUrl ? pdfMetaCache.get(fullUrl) : undefined;
  const [state, setState] = useState<{
    loading: boolean;
    previewUrl: string | null;
    pageCount: number | null;
  }>(() =>
    cached
      ? { loading: false, previewUrl: cached.previewUrl, pageCount: cached.pageCount }
      : { loading: enabled, previewUrl: null, pageCount: null },
  );

  useEffect(() => {
    if (!enabled || !fullUrl) return;
    const hit = pdfMetaCache.get(fullUrl);
    if (hit) {
      setState({ loading: false, previewUrl: hit.previewUrl, pageCount: hit.pageCount });
      return;
    }

    let cancelled = false;
    setState((s) => ({ ...s, loading: true }));

    void (async () => {
      try {
        const [pdfjs, res] = await Promise.all([
          loadPdfJs(),
          fetch(fullUrl, { credentials: 'include' }),
        ]);
        if (!res.ok || cancelled) {
          if (!cancelled) setState({ loading: false, previewUrl: null, pageCount: null });
          return;
        }
        const blob = await res.blob();
        if (!blobUrlCache.has(fullUrl)) {
          blobUrlCache.set(fullUrl, URL.createObjectURL(blob));
        }

        if (!pdfjs) {
          pdfMetaCache.set(fullUrl, { previewUrl: null, pageCount: null });
          if (!cancelled) setState({ loading: false, previewUrl: null, pageCount: null });
          return;
        }

        const arrayBuf = await blob.arrayBuffer();
        const doc = await pdfjs.getDocument({ data: arrayBuf }).promise;
        const pageCount = doc.numPages || 1;
        let previewUrl: string | null = null;

        try {
          const page = await doc.getPage(1);
          const baseVp = page.getViewport({ scale: 1 });
          const targetWidth = 720;
          const scale = Math.min(2.2, Math.max(1.1, targetWidth / Math.max(1, baseVp.width)));
          const viewport = page.getViewport({ scale });

          const canvas = document.createElement('canvas');
          canvas.width = Math.round(viewport.width);
          // Render top portion for crisp WhatsApp-style header thumbnail
          canvas.height = Math.min(Math.round(viewport.height), Math.round(viewport.width * 0.65));
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            await page.render({ canvasContext: ctx, viewport }).promise;
            previewUrl = canvas.toDataURL('image/png');
          }
        } finally {
          await doc.destroy().catch(() => {});
        }

        pdfMetaCache.set(fullUrl, { previewUrl, pageCount });
        if (!cancelled) {
          setState({ loading: false, previewUrl, pageCount });
        }
      } catch {
        pdfMetaCache.set(fullUrl, { previewUrl: null, pageCount: null });
        if (!cancelled) setState({ loading: false, previewUrl: null, pageCount: null });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [enabled, fullUrl]);

  return state;
}

/* -------------------------------------------------------------------------- */
/* Helpers                                                                    */
/* -------------------------------------------------------------------------- */

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} kB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatClock(sec: number): string {
  const total = Math.max(0, Math.floor(sec));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function formatMessageTime(iso: string): string {
  try {
    return new Date(iso)
      .toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true })
      .toLowerCase();
  } catch {
    return '';
  }
}

function fileExtLabel(name: string, mime: string): { label: string; color: string } {
  const lower = name.toLowerCase();
  if (lower.endsWith('.pdf') || mime === 'application/pdf') {
    return { label: 'PDF', color: '#e11d48' };
  }
  if (lower.endsWith('.doc') || lower.endsWith('.docx')) {
    return { label: 'DOC', color: '#2563eb' };
  }
  if (lower.endsWith('.xls') || lower.endsWith('.xlsx') || lower.endsWith('.csv')) {
    return { label: 'XLS', color: '#059669' };
  }
  if (lower.endsWith('.zip') || lower.endsWith('.rar')) {
    return { label: 'ZIP', color: '#d97706' };
  }
  const ext = lower.includes('.') ? lower.split('.').pop()?.toUpperCase().slice(0, 4) : 'FILE';
  return { label: ext || 'FILE', color: '#475569' };
}

async function triggerAuthenticatedDownload(relativeUrl: string, fileName: string) {
  const fullUrl = conversationsApi.attachmentUrl(relativeUrl);
  let href = blobUrlCache.get(fullUrl);
  if (!href) {
    try {
      const res = await fetch(fullUrl, { credentials: 'include' });
      if (res.ok) {
        const blob = await res.blob();
        href = URL.createObjectURL(blob);
        blobUrlCache.set(fullUrl, href);
      }
    } catch {
      // fallback below
    }
  }
  const a = document.createElement('a');
  a.href = href || `${fullUrl}?download=1`;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/* Folded-corner PDF / Document Badge Icon (exact WhatsApp style) */
function DocBadgeIcon({ label, color }: { label: string; color: string }) {
  return (
    <div
      className="relative grid h-11 w-9 shrink-0 place-items-center rounded-[7px] shadow-sm"
      style={{ backgroundColor: color }}
      aria-hidden="true"
    >
      <span
        className="absolute right-0 top-0 h-2.5 w-2.5 rounded-bl-[3px]"
        style={{ backgroundColor: 'rgba(255,255,255,0.34)' }}
      />
      <span className="mt-1 text-[10px] font-extrabold tracking-tight text-white">
        {label}
      </span>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* WhatsApp-Style Expandable Text (> 30 lines -> "Read more")                 */
/* -------------------------------------------------------------------------- */

const MAX_COLLAPSED_LINES = 30;
const CHARS_PER_VISUAL_LINE = 68;

function truncateToMaxLines(text: string): { truncated: string; isLong: boolean } {
  const rawLines = text.split('\n');
  const outLines: string[] = [];
  let visualLines = 0;

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];
    const needed = Math.max(1, Math.ceil(line.length / CHARS_PER_VISUAL_LINE));

    if (visualLines + needed > MAX_COLLAPSED_LINES) {
      const remaining = MAX_COLLAPSED_LINES - visualLines;
      if (remaining > 0) {
        const maxChars = remaining * CHARS_PER_VISUAL_LINE;
        let slice = line.slice(0, maxChars);
        const lastSpace = slice.lastIndexOf(' ');
        if (lastSpace > maxChars * 0.65) {
          slice = slice.slice(0, lastSpace);
        }
        outLines.push(slice.trimEnd());
      }
      return {
        truncated: `${outLines.join('\n').trimEnd()}…`,
        isLong: true,
      };
    }

    outLines.push(line);
    visualLines += needed;
  }

  return { truncated: text, isLong: false };
}

function ExpandableMessageText({
  text,
  isMine: _isMine,
  isAdvocate,
  readMoreLabel = 'Read more',
  showLessLabel = 'Show less',
  className = 'text-[14.5px] leading-relaxed',
}: {
  text: string;
  isMine: boolean;
  isAdvocate: boolean;
  readMoreLabel?: string;
  showLessLabel?: string;
  className?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const { truncated, isLong } = truncateToMaxLines(text);

  if (!isLong) {
    return (
      <p className={`whitespace-pre-wrap break-words [overflow-wrap:anywhere] ${className}`}>
        {text}
      </p>
    );
  }

  return (
    <div>
      <p className={`whitespace-pre-wrap break-words [overflow-wrap:anywhere] ${className}`}>
        {expanded ? text : truncated}
      </p>
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className={`mt-1.5 inline-flex items-center text-[13px] font-semibold underline-offset-2 hover:underline ${
          isAdvocate
            ? 'text-sky-600 dark:text-sky-400'
            : 'text-[color:var(--blk-accent-ink)]'
        }`}
      >
        {expanded ? showLessLabel : readMoreLabel}
      </button>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Voice Note Player                                                          */
/* -------------------------------------------------------------------------- */

const WAVE_BARS = [
  0.35, 0.65, 0.45, 0.85, 0.55, 0.95, 0.6, 0.4, 0.8, 0.7, 0.5, 0.9,
  0.65, 0.45, 0.75, 0.88, 0.52, 0.68, 0.92, 0.58, 0.42, 0.76, 0.5, 0.35,
];

function VoiceNotePlayer({
  url,
  initialDuration,
  isMine,
}: {
  url: string;
  initialDuration: number | null;
  isMine: boolean;
}) {
  const src = useAuthBlobUrl(url);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState<number>(initialDuration ?? 0);

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el || !src) return;
    if (playing) el.pause();
    else void el.play().catch(() => {});
  };

  const progress = duration > 0 ? Math.min(1, current / duration) : 0;

  return (
    <div className="flex min-w-[230px] max-w-[290px] items-center gap-2.5 py-0.5">
      {src && (
        <audio
          ref={audioRef}
          src={src}
          preload="metadata"
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration;
            if (Number.isFinite(d) && d > 0) setDuration(d);
          }}
          onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime)}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => {
            setPlaying(false);
            setCurrent(0);
          }}
        />
      )}

      <button
        type="button"
        onClick={togglePlay}
        disabled={!src}
        aria-label={playing ? 'Pause voice message' : 'Play voice message'}
        className={`grid size-9 shrink-0 place-items-center rounded-full transition-opacity hover:opacity-90 disabled:opacity-50 ${
          isMine
            ? 'bg-[var(--bjork-accent-muted)] text-[color:var(--bjork-text)]'
            : 'bg-[var(--bjork-surface-active)] text-[color:var(--bjork-text)]'
        }`}
      >
        {playing ? (
          <Pause size={15} fill="currentColor" />
        ) : (
          <Play size={15} fill="currentColor" className="ml-0.5" />
        )}
      </button>

      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div
          className="flex h-6 cursor-pointer items-center gap-[2.5px]"
          onClick={(e) => {
            const el = audioRef.current;
            if (!el || duration <= 0) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
            el.currentTime = ratio * duration;
            setCurrent(el.currentTime);
          }}
          role="slider"
          aria-label="Voice message progress"
          aria-valuemin={0}
          aria-valuemax={Math.round(duration)}
          aria-valuenow={Math.round(current)}
          tabIndex={0}
        >
          {WAVE_BARS.map((h, i) => {
            const filled = i / WAVE_BARS.length <= progress;
            return (
              <span
                key={i}
                style={{ height: `${Math.round(h * 20)}px` }}
                className={`w-[3px] flex-1 rounded-full transition-opacity ${
                  filled ? 'bg-current opacity-100' : 'bg-current opacity-30'
                }`}
              />
            );
          })}
        </div>
        <div className="flex items-center justify-between text-[10.5px] opacity-80 tabular-nums">
          <span>{playing || current > 0 ? formatClock(current) : formatClock(duration)}</span>
          <span>Voice</span>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Main ChatMessageBubble (WhatsApp-grade Image, PDF/File, Voice & Text)      */
/* -------------------------------------------------------------------------- */

export interface ChatMessageBubbleProps {
  message: ConversationMessageItem;
  variant?: 'bjork' | 'advocate';
  dark?: boolean;
  lang?: AppLang;
}

export function ChatMessageBubble({
  message: m,
  variant = 'bjork',
  dark = false,
  lang = 'en',
}: ChatMessageBubbleProps) {
  const mt = UI_TEXT[lang].messages;
  const att = m.attachment;
  const isImage = att?.kind === 'IMAGE';
  const isFile = att?.kind === 'FILE';
  const isVoice = att?.kind === 'VOICE';
  const isPdf = Boolean(
    isFile &&
      att &&
      (att.mimeType === 'application/pdf' || att.name.toLowerCase().endsWith('.pdf')),
  );

  const imageSrc = useAuthBlobUrl(isImage ? att?.url : null);
  const fileBlobUrl = useAuthBlobUrl(isFile ? att?.url : null);
  const pdfPreview = usePdfPreview(isPdf ? att?.url : null, isPdf);

  const [imageLightboxOpen, setImageLightboxOpen] = useState(false);
  const [pdfViewerOpen, setPdfViewerOpen] = useState(false);
  const [translatedBody, setTranslatedBody] = useState<string | null>(null);
  const [showOriginal, setShowOriginal] = useState(false);
  const [translatingBubble, setTranslatingBubble] = useState(false);

  // Auto-translate incoming text messages in Advocate chat when user switches UI to Hindi/English
  useEffect(() => {
    const raw = m.body?.trim();
    if (!raw || m.isMine) {
      setTranslatedBody(null);
      return;
    }
    const devCount = (raw.match(/[\u0900-\u097F]/g) ?? []).length;
    const latCount = (raw.match(/[A-Za-z]/g) ?? []).length;
    const needsHi = lang === 'hi' && !(devCount > latCount && devCount >= 4) && latCount >= 3;
    const needsEn = lang === 'en' && devCount >= 4;
    if (!needsHi && !needsEn) {
      setTranslatedBody(null);
      return;
    }

    const cacheKey = `${m.id}:${lang}`;
    const hit = bubbleTranslationCache.get(cacheKey);
    if (hit) {
      setTranslatedBody(hit);
      setShowOriginal(false);
      return;
    }

    let cancelled = false;
    setTranslatingBubble(true);
    void ragApi
      .translate(raw, lang)
      .then((res) => {
        if (cancelled) return;
        bubbleTranslationCache.set(cacheKey, res.translatedText);
        setTranslatedBody(res.translatedText);
        setShowOriginal(false);
      })
      .catch(() => {
        if (!cancelled) setTranslatedBody(null);
      })
      .finally(() => {
        if (!cancelled) setTranslatingBubble(false);
      });

    return () => {
      cancelled = true;
    };
  }, [m.id, m.body, m.isMine, lang]);

  const effectiveTextBody =
    translatedBody && !showOriginal ? translatedBody : m.body;

  const isAdvocate = variant === 'advocate';
  const timeStr = formatMessageTime(m.createdAt);

  // Soft, light, airy bubble surfaces across all 5 Bjork palettes & Advocate light/dark modes
  const bubbleSurface = m.isMine
    ? isAdvocate
      ? dark
        ? 'border border-sky-400/20 bg-sky-500/15 text-slate-100'
        : 'border border-sky-200/80 bg-sky-50 text-slate-900'
      : 'border border-[color:var(--bjork-accent-muted)] bg-[var(--bjork-accent-soft)] text-[color:var(--bjork-text)]'
    : isAdvocate
      ? dark
        ? 'border border-white/10 bg-white/[0.06] text-slate-100'
        : 'border border-slate-200 bg-white text-slate-900'
      : 'border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] text-[color:var(--bjork-text)]';

  const renderChecks = (onOverlay = false) => {
    if (!m.isMine) return null;
    if (m.readAt) {
      return (
        <CheckCheck
          size={14}
          className={
            onOverlay
              ? 'text-sky-300'
              : isAdvocate
                ? 'text-sky-500'
                : 'text-[color:var(--blk-accent-ink)]'
          }
          aria-label="Seen"
        />
      );
    }
    return <Check size={13} className="opacity-65" aria-label="Sent" />;
  };

  /* ── 1. WHATSAPP-STYLE IMAGE BUBBLE ────────────────────────────────────── */
  if (isImage && att) {
    return (
      <>
        <div className={`flex flex-col ${m.isMine ? 'items-end' : 'items-start'}`}>
          <div
            className={`max-w-[min(86%,390px)] overflow-hidden rounded-2xl p-[4px] shadow-sm ${
              m.isMine ? 'rounded-br-md' : 'rounded-bl-md'
            } ${bubbleSurface}`}
          >
            <button
              type="button"
              onClick={() => imageSrc && setImageLightboxOpen(true)}
              className="group relative block w-full overflow-hidden rounded-xl bg-black/5 text-left focus:outline-none"
            >
              {!imageSrc ? (
                <div className="h-52 w-72 animate-pulse bg-black/15" />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={imageSrc}
                  alt={att.name}
                  className="block max-h-[340px] w-full min-w-[220px] object-cover transition-transform duration-200 group-hover:scale-[1.01]"
                />
              )}

              {/* Bottom-right overlay timestamp + checkmarks when there is no caption */}
              {!m.body && (
                <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-end gap-1 bg-gradient-to-t from-black/75 via-black/30 to-transparent px-2.5 pb-1.5 pt-7 text-[11px] font-medium text-white">
                  <span className="tabular-nums drop-shadow">{timeStr}</span>
                  {renderChecks(true)}
                </div>
              )}
            </button>

            {m.body && (
              <div className="px-2.5 pb-1.5 pt-2">
                <ExpandableMessageText
                  text={m.body}
                  isMine={m.isMine}
                  isAdvocate={isAdvocate}
                  readMoreLabel={mt.readMore}
                  showLessLabel={mt.showLess}
                  className="text-[14.5px] leading-relaxed"
                />
                <div className="mt-1 flex items-center justify-end gap-1 text-[11px] opacity-80">
                  <span className="tabular-nums">{timeStr}</span>
                  {renderChecks()}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Full-screen Image Lightbox */}
        {imageLightboxOpen && imageSrc && (
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm"
            onClick={() => setImageLightboxOpen(false)}
          >
            <div
              className="relative max-h-[90vh] max-w-[92vw]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="absolute -top-11 right-0 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void triggerAuthenticatedDownload(att.url, att.name)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3.5 py-1.5 text-xs font-medium text-white backdrop-blur hover:bg-white/25"
                >
                  <Download size={14} />
                  <span>Save as...</span>
                </button>
                <button
                  type="button"
                  onClick={() => setImageLightboxOpen(false)}
                  aria-label="Close preview"
                  className="grid size-8 place-items-center rounded-full bg-white/15 text-white backdrop-blur hover:bg-white/25"
                >
                  <X size={16} />
                </button>
              </div>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={imageSrc}
                alt={att.name}
                className="max-h-[85vh] max-w-[90vw] rounded-2xl object-contain shadow-2xl"
              />
            </div>
          </div>
        )}
      </>
    );
  }

  /* ── 2. WHATSAPP-STYLE PDF & DOCUMENT CARD ─────────────────────────────── */
  if (isFile && att) {
    const badge = fileExtLabel(att.name, att.mimeType);
    const metaParts: string[] = [];
    if (isPdf && pdfPreview.pageCount) {
      metaParts.push(`${pdfPreview.pageCount} page${pdfPreview.pageCount === 1 ? '' : 's'}`);
    }
    metaParts.push(badge.label);
    metaParts.push(formatBytes(att.sizeBytes));

    const handleViewDoc = () => {
      if (isPdf) {
        setPdfViewerOpen(true);
        return;
      }
      if (fileBlobUrl) {
        window.open(fileBlobUrl, '_blank', 'noopener,noreferrer');
      } else {
        window.open(conversationsApi.attachmentUrl(att.url), '_blank', 'noopener,noreferrer');
      }
    };

    const dividerClass = m.isMine
      ? isAdvocate
        ? dark
          ? 'border-sky-400/20 divide-sky-400/20'
          : 'border-sky-200/80 divide-sky-200/80'
        : 'border-[color:var(--bjork-accent-muted)] divide-[color:var(--bjork-accent-muted)]'
      : isAdvocate
        ? dark
          ? 'border-white/10 divide-white/10'
          : 'border-slate-200 divide-slate-200'
        : 'border-[color:var(--bjork-border)] divide-[color:var(--bjork-border)]';

    const actionBtnClass = m.isMine
      ? isAdvocate
        ? dark
          ? 'text-sky-300 hover:bg-sky-400/10'
          : 'text-sky-700 hover:bg-sky-100/80'
        : 'text-[color:var(--blk-accent-ink)] hover:bg-[var(--bjork-accent-muted)]/40'
      : isAdvocate
        ? dark
          ? 'text-sky-300 hover:bg-white/5'
          : 'text-sky-700 hover:bg-slate-50'
        : 'text-[color:var(--blk-accent-ink)] hover:bg-[var(--bjork-surface-hover)]';

    return (
      <>
        <div className={`flex flex-col ${m.isMine ? 'items-end' : 'items-start'}`}>
          <div
            className={`w-[min(86vw,345px)] overflow-hidden rounded-2xl shadow-sm ${
              m.isMine ? 'rounded-br-md' : 'rounded-bl-md'
            } ${bubbleSurface}`}
          >
            {/* Top Live Page-1 White Preview Strip (for PDFs) */}
            {isPdf && (
              <div className="p-[4px] pb-0">
                <button
                  type="button"
                  onClick={handleViewDoc}
                  title={`View ${att.name}`}
                  className="relative block h-[138px] w-full overflow-hidden rounded-t-xl bg-white text-left focus:outline-none"
                >
                  {pdfPreview.loading ? (
                    <div className="flex h-full w-full flex-col justify-center gap-2.5 bg-white px-6">
                      <div className="mx-auto h-3.5 w-28 animate-pulse rounded bg-slate-200" />
                      <div className="mx-auto h-2.5 w-48 animate-pulse rounded bg-slate-100" />
                      <div className="h-2.5 w-full animate-pulse rounded bg-slate-100" />
                      <div className="h-2.5 w-5/6 animate-pulse rounded bg-slate-100" />
                    </div>
                  ) : pdfPreview.previewUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={pdfPreview.previewUrl}
                      alt={`First page preview of ${att.name}`}
                      className="h-full w-full object-cover object-top"
                    />
                  ) : (
                    <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-slate-50 text-slate-500">
                      <DocBadgeIcon label={badge.label} color={badge.color} />
                      <span className="text-[11px] font-medium">PDF Document Preview</span>
                    </div>
                  )}
                </button>
              </div>
            )}

            {/* Middle File Info + Inline Timestamp & Checkmarks */}
            <div className="px-3.5 pb-2.5 pt-3">
              <div className="flex items-start gap-3">
                <DocBadgeIcon label={badge.label} color={badge.color} />
                <div className="min-w-0 flex-1 pt-0.5">
                  <p className="truncate text-[14.5px] font-semibold leading-snug">{att.name}</p>
                  <p className="mt-0.5 text-[12px] opacity-75">{metaParts.join(' · ')}</p>
                </div>
              </div>

              {m.body && (
                <div className="mt-2.5">
                  <ExpandableMessageText
                    text={m.body}
                    isMine={m.isMine}
                    isAdvocate={isAdvocate}
                    readMoreLabel={mt.readMore}
                    showLessLabel={mt.showLess}
                    className="text-[14px] leading-relaxed"
                  />
                </div>
              )}

              <div className="mt-1 flex items-center justify-end gap-1 text-[11px] opacity-80">
                <span className="tabular-nums">{timeStr}</span>
                {renderChecks()}
              </div>
            </div>

            {/* Bottom Split Action Bar: View | Save as... (Exact WhatsApp Desktop layout) */}
            <div className={`grid grid-cols-2 divide-x border-t ${dividerClass}`}>
              <button
                type="button"
                onClick={handleViewDoc}
                className={`py-2.5 text-center text-[13.5px] font-semibold transition-colors ${actionBtnClass}`}
              >
                {mt.view}
              </button>
              <button
                type="button"
                onClick={() => void triggerAuthenticatedDownload(att.url, att.name)}
                className={`py-2.5 text-center text-[13.5px] font-semibold transition-colors ${actionBtnClass}`}
              >
                {mt.saveAs}
              </button>
            </div>
          </div>
        </div>

        {/* Full-Screen In-App PDF Viewer Modal */}
        {pdfViewerOpen && (
          <div
            className="fixed inset-0 z-[100] flex flex-col bg-black/80 p-3 backdrop-blur-sm sm:p-6"
            onClick={() => setPdfViewerOpen(false)}
          >
            <div
              className="mx-auto flex h-full w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#12161c] text-white shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <DocBadgeIcon label={badge.label} color={badge.color} />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{att.name}</p>
                    <p className="text-xs text-white/60">{metaParts.join(' · ')}</p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {fileBlobUrl && (
                    <a
                      href={fileBlobUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-xs font-medium hover:bg-white/20"
                    >
                      <ExternalLink size={13} />
                      <span className="hidden sm:inline">Open tab</span>
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => void triggerAuthenticatedDownload(att.url, att.name)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3.5 py-1.5 text-xs font-semibold hover:bg-white/25"
                  >
                    <Download size={13} />
                    <span>Save as...</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPdfViewerOpen(false)}
                    aria-label="Close document viewer"
                    className="grid size-8 place-items-center rounded-full bg-white/10 hover:bg-white/20"
                  >
                    <X size={16} />
                  </button>
                </div>
              </div>

              <div className="flex-1 bg-white">
                {fileBlobUrl ? (
                  <iframe
                    src={fileBlobUrl}
                    title={att.name}
                    className="h-full w-full border-0"
                  />
                ) : (
                  <div className="grid h-full place-items-center text-sm text-slate-500">
                    Loading PDF…
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </>
    );
  }

  /* ── 3. VOICE MESSAGE & TEXT BUBBLES ───────────────────────────────────── */
  return (
    <div className={`flex flex-col ${m.isMine ? 'items-end' : 'items-start'}`}>
      <div
        className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-[14.5px] leading-relaxed shadow-sm ${
          m.isMine ? 'rounded-br-md' : 'rounded-bl-md'
        } ${bubbleSurface}`}
      >
        {isVoice && att && (
          <div className={m.body ? 'mb-2' : ''}>
            <VoiceNotePlayer
              url={att.url}
              initialDuration={att.durationSeconds}
              isMine={m.isMine}
            />
          </div>
        )}

        {effectiveTextBody && (
          <ExpandableMessageText
            text={effectiveTextBody}
            isMine={m.isMine}
            isAdvocate={isAdvocate}
            readMoreLabel={mt.readMore}
            showLessLabel={mt.showLess}
            className="text-[14.5px] leading-relaxed"
          />
        )}

        <div className="mt-1 flex items-center justify-between gap-2 text-[10.5px] opacity-75">
          <div className="flex items-center gap-1">
            {translatingBubble && (
              <span className="inline-flex items-center gap-1 text-[10px]">
                <Languages size={11} />
                <span>{lang === 'hi' ? 'अनुवाद…' : 'Translating…'}</span>
              </span>
            )}
            {!translatingBubble && translatedBody && (
              <button
                type="button"
                onClick={() => setShowOriginal((v) => !v)}
                className="inline-flex items-center gap-1 text-[10px] underline underline-offset-2 hover:opacity-100"
              >
                <Languages size={11} />
                <span>
                  {showOriginal
                    ? lang === 'hi'
                      ? 'हिन्दी देखें'
                      : 'Show English'
                    : lang === 'hi'
                      ? 'मूल देखें'
                      : 'Original'}
                </span>
              </button>
            )}
          </div>
          <div className="flex items-center gap-1">
            <span className="tabular-nums">{timeStr}</span>
            {renderChecks()}
          </div>
        </div>
      </div>
    </div>
  );
}
