'use client';

import {
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  Video,
  VideoOff,
} from 'lucide-react';
import type { ConversationCallItem } from '@/lib/api';
import type { AppLang } from '@/lib/i18n';

export function formatCallDuration(
  seconds: number | null | undefined,
  lang: AppLang = 'en',
): string {
  const secs = Math.max(0, Math.round(seconds ?? 0));
  if (secs <= 0) return lang === 'hi' ? '0 सेकंड' : '0 sec';
  const hrs = Math.floor(secs / 3600);
  const mins = Math.floor((secs % 3600) / 60);
  const rem = secs % 60;
  if (lang === 'hi') {
    if (hrs > 0) {
      return `${hrs} घंटा ${mins} मिनट${rem > 0 ? ` ${rem} सेकंड` : ''}`;
    }
    if (mins > 0) {
      return rem > 0 ? `${mins} मिनट ${rem} सेकंड` : `${mins} मिनट`;
    }
    return `${rem} सेकंड`;
  }
  if (hrs > 0) {
    return `${hrs} hr ${mins} min${rem > 0 ? ` ${rem} sec` : ''}`;
  }
  if (mins > 0) {
    return rem > 0 ? `${mins} min ${rem} sec` : `${mins} min`;
  }
  return `${rem} sec${rem === 1 ? '' : 's'}`;
}

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  } catch {
    return '';
  }
}

export interface CallEventCardProps {
  call: ConversationCallItem;
  currentUserId: string;
  onCallBack?: (callType: 'AUDIO' | 'VIDEO') => void;
  disabled?: boolean;
  /** Optional variant for the Advocate portal (Tailwind slate palette) vs User Bjork tokens */
  variant?: 'bjork' | 'advocate';
  dark?: boolean;
  lang?: AppLang;
}

export function CallEventCard({
  call,
  currentUserId,
  onCallBack,
  disabled = false,
  variant = 'bjork',
  dark = false,
  lang = 'en',
}: CallEventCardProps) {
  const isHi = lang === 'hi';
  const isOutgoing = call.caller.id === currentUserId;
  const isVideo = call.callType === 'VIDEO';
  const kindLabel = isHi
    ? isVideo
      ? 'वीडियो कॉल'
      : 'वॉइस कॉल'
    : isVideo
      ? 'Video call'
      : 'Voice call';

  const isAnswered = call.status === 'COMPLETED';
  const isLive = call.status === 'RINGING' || call.status === 'ACTIVE';
  const isMissedForViewer =
    !isOutgoing &&
    (call.status === 'MISSED' || call.status === 'CANCELLED' || call.status === 'DECLINED');
  const isUnansweredOutgoing =
    isOutgoing &&
    (call.status === 'MISSED' || call.status === 'CANCELLED' || call.status === 'DECLINED');

  // WhatsApp-accurate title & subtitle
  let title = kindLabel;
  let subtitle = '';

  if (isLive) {
    title = isHi
      ? isOutgoing
        ? `आउटगोइंग ${kindLabel}`
        : `इनकमिंग ${kindLabel}`
      : isOutgoing
        ? `Outgoing ${kindLabel.toLowerCase()}`
        : `Incoming ${kindLabel.toLowerCase()}`;
    subtitle = isHi
      ? call.status === 'ACTIVE'
        ? 'जारी है…'
        : 'घंटी बज रही है…'
      : call.status === 'ACTIVE'
        ? 'In progress…'
        : 'Ringing…';
  } else if (isAnswered) {
    title = kindLabel;
    subtitle = formatCallDuration(call.durationSeconds, lang);
  } else if (isMissedForViewer) {
    title = isHi
      ? call.status === 'DECLINED'
        ? `अस्वीकृत ${kindLabel}`
        : `मिस्ड ${kindLabel}`
      : call.status === 'DECLINED'
        ? `Declined ${kindLabel.toLowerCase()}`
        : `Missed ${kindLabel.toLowerCase()}`;
    subtitle = onCallBack
      ? isHi
        ? 'वापस कॉल करने के लिए टैप करें'
        : 'Tap to call back'
      : isHi
        ? 'मिस्ड'
        : 'Missed';
  } else {
    // Outgoing unanswered
    title = kindLabel;
    subtitle = isHi
      ? call.status === 'DECLINED'
        ? 'अस्वीकृत'
        : call.status === 'MISSED'
          ? 'कोई उत्तर नहीं'
          : 'रद्द किया गया'
      : call.status === 'DECLINED'
        ? 'Declined'
        : call.status === 'MISSED'
          ? 'No answer'
          : 'Cancelled';
  }

  const isRed = isMissedForViewer || (isUnansweredOutgoing && call.status === 'DECLINED');

  const Icon = isVideo
    ? isRed
      ? VideoOff
      : Video
    : isMissedForViewer
      ? PhoneMissed
      : isOutgoing
        ? PhoneOutgoing
        : PhoneIncoming;

  const isAdvocate = variant === 'advocate';

  const cardClass = isAdvocate
    ? dark
      ? 'border-white/10 bg-white/[0.06] text-slate-100 hover:bg-white/[0.1]'
      : 'border-slate-200 bg-slate-50 text-slate-900 hover:bg-slate-100'
    : 'border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] text-[color:var(--bjork-text)] hover:border-[color:var(--bjork-border-strong)] hover:bg-[var(--bjork-surface-hover)]';

  const iconStyle = isRed
    ? isAdvocate
      ? 'bg-rose-500/15 text-rose-500'
      : 'bg-[var(--blk-error-soft)] text-[color:var(--blk-error)]'
    : isAnswered
      ? isAdvocate
        ? 'bg-emerald-500/15 text-emerald-500'
        : 'bg-[var(--blk-success-soft)] text-[color:var(--blk-success)]'
      : isAdvocate
        ? 'bg-slate-500/15 text-slate-400'
        : 'bg-[var(--bjork-surface-active)] text-[color:var(--bjork-text-muted)]';

  const subTextClass = isRed
    ? isAdvocate
      ? 'text-rose-500'
      : 'text-[color:var(--blk-error)]'
    : isAdvocate
      ? 'opacity-70'
      : 'text-[color:var(--bjork-text-muted)]';

  return (
    <div className={`flex flex-col ${isOutgoing ? 'items-end' : 'items-start'}`}>
      <button
        type="button"
        disabled={disabled || !onCallBack}
        onClick={() => onCallBack?.(call.callType)}
        title={onCallBack ? `Start ${kindLabel.toLowerCase()}` : undefined}
        className={`group flex min-w-[230px] max-w-[300px] items-center gap-3 rounded-2xl border px-3.5 py-2.5 text-left transition-all ${
          isOutgoing ? 'rounded-br-md' : 'rounded-bl-md'
        } ${cardClass} ${onCallBack ? 'cursor-pointer' : 'cursor-default'} disabled:opacity-70`}
      >
        <span
          className={`relative grid size-10 shrink-0 place-items-center rounded-full ${iconStyle}`}
        >
          <Icon size={17} aria-hidden="true" />
          {isLive && (
            <span className="absolute -right-0.5 -top-0.5 size-2.5 rounded-full bg-emerald-500 animate-ping" />
          )}
        </span>

        <div className="min-w-0 flex-1">
          <p className="truncate text-[13.5px] font-semibold leading-snug">{title}</p>
          <p className={`mt-0.5 truncate text-[12px] font-medium ${subTextClass}`}>
            {subtitle}
          </p>
        </div>

        <span
          className={`self-end text-[10.5px] tabular-nums ${
            isAdvocate ? 'opacity-55' : 'text-[color:var(--bjork-text-soft)]'
          }`}
        >
          {formatTime(call.createdAt)}
        </span>
      </button>
    </div>
  );
}
