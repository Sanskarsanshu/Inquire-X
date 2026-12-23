'use client';

import { useRef, useState, type DragEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  History,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import {
  ApiClientError,
  advocateSelfApi,
  type AdvocateDocumentReviewStatus,
  type AdvocateDocumentType,
  type AdvocateVerificationDocumentDTO,
} from '@/lib/api';

export interface AdvocateDocumentUploadCardProps {
  documentType: AdvocateDocumentType;
  label: string;
  description: string;
  badgeText: 'Required' | 'Alternative' | 'Optional' | 'Recommended' | 'Where Applicable';
  allowedFormat?: 'PDF' | 'IMAGE';
  maxMb?: number;
  currentDoc?: AdvocateVerificationDocumentDTO | null;
  historyDocs?: AdvocateVerificationDocumentDTO[];
  onUploaded: (doc: AdvocateVerificationDocumentDTO) => void;
  onDeleted?: (docId: string) => void;
  onToast: (msg: string) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function statusBadgeMeta(status?: AdvocateDocumentReviewStatus): {
  label: string;
  className: string;
  icon: typeof CheckCircle2;
} {
  switch (status) {
    case 'VERIFIED':
      return {
        label: 'Verified',
        className: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400',
        icon: CheckCircle2,
      };
    case 'UNDER_REVIEW':
      return {
        label: 'Under Review',
        className: 'bg-amber-500/15 text-amber-800 dark:text-amber-300',
        icon: Clock,
      };
    case 'UPLOADED':
      return {
        label: 'Uploaded · Awaiting Review',
        className: 'bg-amber-500/15 text-amber-800 dark:text-amber-300',
        icon: Clock,
      };
    case 'REPLACEMENT_REQUIRED':
      return {
        label: 'Replacement Required',
        className: 'bg-rose-500/15 text-rose-700 dark:text-rose-400',
        icon: AlertTriangle,
      };
    case 'REJECTED':
      return {
        label: 'Rejected',
        className: 'bg-rose-500/15 text-rose-700 dark:text-rose-400',
        icon: XCircle,
      };
    default:
      return {
        label: 'Not Uploaded',
        className: 'bg-[var(--bjork-surface-active)] text-[color:var(--bjork-text-muted)]',
        icon: FileText,
      };
  }
}

export function AdvocateDocumentUploadCard({
  documentType,
  label,
  description,
  badgeText,
  allowedFormat = 'PDF',
  maxMb = 10,
  currentDoc,
  historyDocs = [],
  onUploaded,
  onDeleted,
  onToast,
}: AdvocateDocumentUploadCardProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [previewing, setPreviewing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);

  const accept = allowedFormat === 'PDF' ? '.pdf,application/pdf' : '.png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp';
  const badge = statusBadgeMeta(currentDoc?.status);
  const StatusIcon = badge.icon;
  const isLockedVerified = currentDoc?.status === 'VERIFIED' && badgeText === 'Required';
  const canRemove = Boolean(currentDoc && currentDoc.status !== 'VERIFIED');
  const needsAction =
    currentDoc?.status === 'REPLACEMENT_REQUIRED' || currentDoc?.status === 'REJECTED';

  const processFile = async (file: File) => {
    setErrorText(null);
    const maxBytes = maxMb * 1024 * 1024;
    if (file.size > maxBytes) {
      setErrorText(`File exceeds the ${maxMb} MB limit.`);
      return;
    }
    if (allowedFormat === 'PDF' && !file.name.toLowerCase().endsWith('.pdf')) {
      setErrorText('Only PDF files (.pdf) are accepted for this document.');
      return;
    }

    setUploading(true);
    setProgress(8);
    try {
      const uploaded = await advocateSelfApi.uploadDocument(documentType, file, (pct) => {
        setProgress(Math.max(12, pct));
      });
      onUploaded(uploaded);
      onToast(`${label} uploaded securely`);
    } catch (err) {
      const msg =
        err instanceof ApiClientError ? err.message : 'Unable to upload document. Please retry.';
      setErrorText(msg);
      onToast(msg);
    } finally {
      setUploading(false);
      setProgress(0);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOver(false);
    if (uploading || isLockedVerified) return;
    const f = e.dataTransfer.files?.[0];
    if (f) void processFile(f);
  };

  const handlePreview = async () => {
    if (!currentDoc || previewing) return;
    setPreviewing(true);
    try {
      const access = await advocateSelfApi.getDocumentAccess(currentDoc.id);
      const url = advocateSelfApi.resolveFileUrl(access.previewUrl);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      onToast(err instanceof ApiClientError ? err.message : 'Could not open secure preview.');
    } finally {
      setPreviewing(false);
    }
  };

  const handleDelete = async () => {
    if (!currentDoc || deleting || !canRemove) return;
    setDeleting(true);
    setErrorText(null);
    try {
      await advocateSelfApi.deleteDocument(currentDoc.id);
      onDeleted?.(currentDoc.id);
      onToast(`Removed ${label}`);
    } catch (err) {
      setErrorText(err instanceof ApiClientError ? err.message : 'Could not remove file.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        if (!isLockedVerified) setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={handleDrop}
      className={`rounded-[13px] border p-3.5 transition-colors ${
        needsAction
          ? 'border-rose-500/50 bg-rose-500/[0.04]'
          : dragOver
            ? 'border-[color:var(--bjork-accent)] bg-[var(--bjork-accent-soft)]'
            : 'border-[color:var(--bjork-border)] bg-[var(--bjork-panel)]'
      }`}
    >
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void processFile(f);
        }}
      />

      {/* Header row */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <h4 className="text-[13px] font-semibold text-[color:var(--bjork-text)]">{label}</h4>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                badgeText === 'Required'
                  ? 'bg-[var(--bjork-accent-soft)] text-[color:var(--blk-accent-ink)]'
                  : 'bg-[var(--bjork-surface-active)] text-[color:var(--bjork-text-muted)]'
              }`}
            >
              {badgeText}
            </span>
            <span className="font-mono text-[10px] text-[color:var(--bjork-text-soft)]">
              {allowedFormat} · Max {maxMb} MB
            </span>
          </div>
          <p className="mt-0.5 text-[11.5px] leading-snug text-[color:var(--bjork-text-muted)]">
            {description}
          </p>
        </div>

        <span
          className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${badge.className}`}
        >
          <StatusIcon size={12} aria-hidden="true" />
          <span>{badge.label}</span>
        </span>
      </div>

      {/* Admin Remark callout when Rejected or Replacement Required */}
      {needsAction && currentDoc?.adminRemark && (
        <div className="mt-2.5 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-[12px] text-rose-700 dark:text-rose-300">
          <p className="font-semibold">Admin Remark:</p>
          <p className="mt-0.5 leading-snug">{currentDoc.adminRemark}</p>
        </div>
      )}

      {/* Upload progress bar */}
      {uploading && (
        <div className="mt-2.5 space-y-1">
          <div className="flex items-center justify-between text-[11px] text-[color:var(--bjork-text-muted)]">
            <span className="inline-flex items-center gap-1.5">
              <Loader2 size={12} className="animate-spin" />
              Validating &amp; uploading privately…
            </span>
            <span className="font-mono">{progress}%</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bjork-surface-active)]">
            <div
              className="h-full rounded-full bg-[var(--bjork-accent)] transition-all duration-150"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>
      )}

      {/* Uploaded file info or Dropzone */}
      {currentDoc ? (
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] px-3 py-2">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            {allowedFormat === 'IMAGE' ? (
              <ImageIcon size={15} className="shrink-0 text-[color:var(--blk-accent-ink)]" />
            ) : (
              <FileText size={15} className="shrink-0 text-[color:var(--blk-accent-ink)]" />
            )}
            <div className="min-w-0">
              <p className="truncate text-[12.5px] font-medium text-[color:var(--bjork-text)]">
                {currentDoc.fileName}
              </p>
              <p className="font-mono text-[10.5px] text-[color:var(--bjork-text-soft)]">
                {formatBytes(currentDoc.sizeBytes)} · v{currentDoc.version} ·{' '}
                {new Date(currentDoc.uploadedAt).toLocaleDateString()}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={previewing}
              onClick={() => void handlePreview()}
              className="inline-flex h-7 items-center gap-1 rounded-lg border border-[color:var(--bjork-border)] bg-[var(--bjork-panel)] px-2.5 text-[11.5px] font-medium text-[color:var(--bjork-text)] hover:bg-[var(--bjork-surface-hover)] disabled:opacity-50"
            >
              {previewing ? <Loader2 size={12} className="animate-spin" /> : <ExternalLink size={12} />}
              <span>Preview</span>
            </button>

            {!isLockedVerified && (
              <button
                type="button"
                disabled={uploading}
                onClick={() => inputRef.current?.click()}
                className="inline-flex h-7 items-center gap-1 rounded-lg border border-[color:var(--bjork-border)] bg-[var(--bjork-panel)] px-2.5 text-[11.5px] font-medium text-[color:var(--bjork-text)] hover:bg-[var(--bjork-surface-hover)] disabled:opacity-50"
              >
                <RefreshCw size={12} />
                <span>{needsAction ? 'Upload Replacement' : 'Replace'}</span>
              </button>
            )}

            {canRemove && (
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleDelete()}
                aria-label={`Remove ${label}`}
                title="Remove file"
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[color:var(--bjork-border)] bg-[var(--bjork-panel)] text-[color:var(--bjork-text-muted)] hover:border-rose-500/40 hover:text-rose-600 disabled:opacity-50"
              >
                {deleting ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-dashed border-[color:var(--bjork-border-strong)] bg-[var(--bjork-surface)] px-3 py-2.5">
          <p className="text-[12px] text-[color:var(--bjork-text-muted)]">
            Drag &amp; drop your {allowedFormat} here, or browse from device
          </p>
          <button
            type="button"
            disabled={uploading}
            onClick={() => inputRef.current?.click()}
            className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-[var(--blk-accent-fill)] px-3 text-[11.5px] font-semibold text-[color:var(--blk-accent-fill-ink)] transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            <Upload size={12.5} />
            <span>Upload {allowedFormat}</span>
          </button>
        </div>
      )}

      {errorText && (
        <p role="alert" className="mt-2 text-[11.5px] font-medium text-[color:var(--blk-error)]">
          {errorText}
        </p>
      )}

      {/* Previous review versions history */}
      {historyDocs.length > 0 && (
        <div className="mt-2 border-t border-[color:var(--bjork-border)] pt-2">
          <button
            type="button"
            onClick={() => setShowHistory((v) => !v)}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-[color:var(--bjork-text-soft)] hover:text-[color:var(--bjork-text)]"
          >
            <History size={11.5} />
            <span>
              {showHistory ? 'Hide' : 'View'} previous versions ({historyDocs.length})
            </span>
          </button>
          {showHistory && (
            <ul className="mt-1.5 space-y-1 text-[11px] text-[color:var(--bjork-text-muted)]">
              {historyDocs.map((h) => (
                <li
                  key={h.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--bjork-surface)] px-2.5 py-1.5"
                >
                  <span className="truncate">
                    v{h.version} · {h.fileName} ({h.status.replace(/_/g, ' ')})
                  </span>
                  {h.adminRemark && (
                    <span className="text-rose-600 dark:text-rose-400">“{h.adminRemark}”</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
