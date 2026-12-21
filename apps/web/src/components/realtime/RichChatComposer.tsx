'use client';

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type KeyboardEvent,
} from 'react';
import {
  ArrowUp,
  FileText,
  Loader2,
  Mic,
  Paperclip,
  Trash2,
  X,
} from 'lucide-react';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatTimer(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

import { UI_TEXT, type AppLang } from '@/lib/i18n';

export interface RichChatComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSendText: (text: string) => Promise<void> | void;
  onSendFile: (file: File, caption: string) => Promise<void> | void;
  onSendVoice: (blob: Blob, durationSeconds: number, mimeType: string) => Promise<void> | void;
  onError?: (msg: string) => void;
  disabled?: boolean;
  sending?: boolean;
  placeholder?: string;
  lang?: AppLang;
  variant?: 'bjork' | 'advocate';
  dark?: boolean;
}

export function RichChatComposer({
  value,
  onChange,
  onSendText,
  onSendFile,
  onSendVoice,
  onError,
  disabled = false,
  sending = false,
  placeholder = 'Write a message…',
  lang = 'en',
  variant = 'bjork',
  dark = false,
}: RichChatComposerProps) {
  const mt = UI_TEXT[lang].messages;
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [stagedFile, setStagedFile] = useState<File | null>(null);
  const [stagedPreviewUrl, setStagedPreviewUrl] = useState<string | null>(null);

  // Voice recording state
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordStartRef = useRef<number>(0);
  const timerRef = useRef<number | null>(null);
  const cancelVoiceRef = useRef<boolean>(false);

  // Auto-grow textarea up to 140px
  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, [value]);

  // Clean up preview URL & mic on unmount
  useEffect(() => {
    return () => {
      if (stagedPreviewUrl) URL.revokeObjectURL(stagedPreviewUrl);
      if (timerRef.current) window.clearInterval(timerRef.current);
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const clearStaged = () => {
    if (stagedPreviewUrl) URL.revokeObjectURL(stagedPreviewUrl);
    setStagedFile(null);
    setStagedPreviewUrl(null);
  };

  const stagePickedFile = (file: File) => {
    if (file.size > 20 * 1024 * 1024) {
      onError?.('File exceeds the 20 MB chat limit.');
      return;
    }
    clearStaged();
    setStagedFile(file);
    if (file.type.startsWith('image/')) {
      setStagedPreviewUrl(URL.createObjectURL(file));
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    if (picked) stagePickedFile(picked);
    e.target.value = '';
  };

  const handlePaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const plain = e.clipboardData?.getData('text/plain');
    if (plain && plain.length > 0) {
      // Let native text paste work cleanly (including long multi-line text from Word/Docs/Web)
      return;
    }
    const items = Array.from(e.clipboardData?.items ?? []);
    const imgItem = items.find((it) => it.type.startsWith('image/'));
    if (imgItem) {
      const f = imgItem.getAsFile();
      if (f) {
        e.preventDefault();
        stagePickedFile(f);
      }
    }
  };

  const canSend = !disabled && !sending && (value.trim().length > 0 || Boolean(stagedFile));

  const submit = async () => {
    if (!canSend) return;
    const text = value.trim();
    if (stagedFile) {
      const fileToSend = stagedFile;
      clearStaged();
      await onSendFile(fileToSend, text);
      return;
    }
    if (text) {
      await onSendText(text);
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter sends; Shift + Enter inserts a new line cleanly!
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void submit();
    }
  };

  const stopTracks = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  };

  const startVoiceRecording = async () => {
    if (disabled || sending || recording) return;
    if (typeof window === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      onError?.('Microphone recording is not supported in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      cancelVoiceRef.current = false;

      const preferredTypes = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/ogg;codecs=opus',
        'audio/mp4',
      ];
      const mimeType =
        preferredTypes.find(
          (t) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t),
        ) || '';

      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = () => {
        const elapsed = Math.max(1, Math.round((Date.now() - recordStartRef.current) / 1000));
        const finalMime = recorder.mimeType || mimeType || 'audio/webm';
        const wasCancelled = cancelVoiceRef.current;
        const blob = new Blob(chunksRef.current, { type: finalMime });
        chunksRef.current = [];
        stopTracks();
        setRecording(false);
        setRecordSeconds(0);

        if (!wasCancelled && blob.size > 0) {
          void onSendVoice(blob, elapsed, finalMime);
        }
      };

      recordStartRef.current = Date.now();
      setRecordSeconds(0);
      setRecording(true);
      recorder.start(200);
      timerRef.current = window.setInterval(() => {
        setRecordSeconds(Math.floor((Date.now() - recordStartRef.current) / 1000));
      }, 250);
    } catch {
      stopTracks();
      setRecording(false);
      onError?.('Microphone permission denied. Please allow mic access to send voice messages.');
    }
  };

  const finishVoiceRecording = (cancel: boolean) => {
    cancelVoiceRef.current = cancel;
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      rec.stop();
    } else {
      stopTracks();
      setRecording(false);
      setRecordSeconds(0);
    }
  };

  const isAdvocate = variant === 'advocate';

  const containerClass = isAdvocate
    ? dark
      ? 'rounded-3xl border border-white/15 bg-[#0b131e] text-white'
      : 'rounded-3xl border border-slate-300 bg-[#f7f8fa] text-slate-900'
    : 'rounded-3xl border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] text-[color:var(--bjork-text)] shadow-[var(--bjork-shadow-soft)] focus-within:border-[color:var(--bjork-accent)]';

  const iconBtnClass = isAdvocate
    ? 'inline-flex size-9 shrink-0 items-center justify-center rounded-full opacity-75 transition hover:bg-current/10 hover:opacity-100 disabled:opacity-40'
    : 'inline-flex size-9 shrink-0 items-center justify-center rounded-full text-[color:var(--bjork-text-muted)] transition-colors hover:bg-[var(--bjork-surface-hover)] hover:text-[color:var(--bjork-text)] disabled:opacity-40';

  const sendActiveClass = isAdvocate
    ? 'bg-[#101c2c] text-white hover:opacity-90'
    : 'bg-[var(--blk-accent-fill)] text-[color:var(--blk-accent-fill-ink)] hover:opacity-90';

  const sendDisabledClass = isAdvocate
    ? 'bg-current/10 opacity-45 cursor-not-allowed'
    : 'bg-[var(--bjork-surface-active)] text-[color:var(--bjork-text-soft)] cursor-not-allowed';

  return (
    <div className={`w-full transition-all ${containerClass}`}>
      {/* Staged Image / File Preview */}
      {stagedFile && !recording && (
        <div className="flex items-center gap-3 px-3.5 pb-1 pt-3">
          <div
            className={`relative flex max-w-full items-center gap-2.5 rounded-2xl border px-2.5 py-2 text-xs ${
              isAdvocate
                ? dark
                  ? 'border-white/15 bg-white/5'
                  : 'border-slate-200 bg-white'
                : 'border-[color:var(--bjork-border)] bg-[var(--bjork-panel)]'
            }`}
          >
            {stagedPreviewUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={stagedPreviewUrl}
                alt={stagedFile.name}
                className="size-11 rounded-xl object-cover"
              />
            ) : (
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[var(--bjork-surface-active)]">
                <FileText size={16} />
              </span>
            )}
            <div className="min-w-0 pr-1">
              <p className="max-w-[180px] truncate font-semibold">{stagedFile.name}</p>
              <p className="opacity-65">{formatBytes(stagedFile.size)}</p>
            </div>
            <button
              type="button"
              onClick={clearStaged}
              aria-label="Remove attachment"
              className="grid size-6 shrink-0 place-items-center rounded-full opacity-70 hover:bg-current/10 hover:opacity-100"
            >
              <X size={13} />
            </button>
          </div>
        </div>
      )}

      {/* Voice Recording Bar OR Multi-Line Input Bar */}
      {recording ? (
        <div className="flex items-center gap-2.5 px-3 py-2">
          <button
            type="button"
            onClick={() => finishVoiceRecording(true)}
            aria-label="Cancel voice recording"
            title="Cancel recording"
            className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-rose-500/15 text-rose-500 transition hover:bg-rose-500/25"
          >
            <Trash2 size={16} />
          </button>

          <div className="flex min-w-0 flex-1 items-center gap-2.5 px-1">
            <span className="size-2.5 shrink-0 rounded-full bg-rose-500 animate-pulse" />
            <span className="font-mono text-[13.5px] font-semibold tabular-nums">
              {formatTimer(recordSeconds)}
            </span>
            <span className="truncate text-xs opacity-70">{mt.recordingVoice}</span>
          </div>

          <button
            type="button"
            onClick={() => finishVoiceRecording(false)}
            aria-label="Send voice message"
            title="Send voice message"
            className={`inline-flex size-9 shrink-0 items-center justify-center rounded-full transition-all ${sendActiveClass}`}
          >
            <ArrowUp size={17} strokeWidth={2.4} />
          </button>
        </div>
      ) : (
        <div className="flex items-end gap-1.5 px-2 py-1.5">
          <input
            ref={fileInputRef}
            type="file"
            hidden
            accept="image/*,.pdf,.doc,.docx,.txt,.csv,.xls,.xlsx,.zip"
            onChange={handleFileChange}
          />
          <button
            type="button"
            disabled={disabled || sending}
            onClick={() => fileInputRef.current?.click()}
            aria-label="Attach photo or document"
            title="Attach photo or file"
            className={iconBtnClass}
          >
            <Paperclip size={18} />
          </button>

          <textarea
            ref={textareaRef}
            rows={1}
            value={value}
            disabled={disabled || sending}
            placeholder={stagedFile ? mt.captionPlaceholder : placeholder}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            className="max-h-[140px] min-w-0 flex-1 resize-none overflow-y-auto bg-transparent py-2 text-[14.5px] leading-[1.45] outline-none placeholder:opacity-55 disabled:opacity-60"
          />

          {/* Show Mic when no text/file is staged; show Send button when content is ready (or keep Mic + Send!) */}
          {!canSend && !sending ? (
            <button
              type="button"
              disabled={disabled}
              onClick={() => void startVoiceRecording()}
              aria-label="Record voice message"
              title="Record voice message"
              className={iconBtnClass}
            >
              <Mic size={18} />
            </button>
          ) : (
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={disabled || sending}
                onClick={() => void startVoiceRecording()}
                aria-label="Record voice message"
                title="Record voice message"
                className={iconBtnClass}
              >
                <Mic size={17} />
              </button>
              <button
                type="button"
                aria-label="Send message"
                disabled={!canSend}
                onClick={() => void submit()}
                className={`inline-flex size-9 shrink-0 items-center justify-center rounded-full transition-all ${
                  canSend ? sendActiveClass : sendDisabledClass
                }`}
              >
                {sending ? (
                  <Loader2 size={16} className="animate-spin" />
                ) : (
                  <ArrowUp size={17} strokeWidth={2.4} />
                )}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
