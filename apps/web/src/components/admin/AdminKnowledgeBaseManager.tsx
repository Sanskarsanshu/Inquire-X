'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
} from 'react';
import {
  AlertTriangle,
  Archive,
  BookOpen,
  CheckCircle2,
  Clock,
  Cpu,
  Database,
  Eye,
  FileText,
  FileUp,
  History,
  Layers,
  Loader2,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  RotateCcw,
  Scale,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import {
  ApiClientError,
  adminApi,
  type KnowledgeBaseAudience,
  type KnowledgeBaseDiagnosticsDTO,
  type KnowledgeBaseDocumentDetailDTO,
  type KnowledgeBaseDocumentItemDTO,
  type KnowledgeBaseDocumentStatus,
  type KnowledgeBaseListResponseDTO,
  type LegalAuthorityType,
} from '@/lib/api';

const AUTHORITY_OPTIONS: { id: LegalAuthorityType; label: string }[] = [
  { id: 'OFFICIAL_LEGISLATION', label: 'Official Legislation / Act' },
  { id: 'GOVERNMENT_NOTIFICATION', label: 'Government Notification / Gazette' },
  { id: 'OFFICIAL_RULES_REGULATIONS', label: 'Official Rules & Regulations' },
  { id: 'COURT_JUDGMENT', label: 'Court Judgment / Precedent' },
  { id: 'GOVERNMENT_PUBLICATION', label: 'Official Court / Govt Publication' },
  { id: 'VERIFIED_SECONDARY_REFERENCE', label: 'Verified Secondary Reference' },
  { id: 'INTERNAL_REFERENCE', label: 'Internal Reference Material' },
  { id: 'GENERAL_EDUCATIONAL', label: 'General Educational Material' },
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function statusPillClasses(status: string): string {
  switch (status) {
    case 'PUBLISHED':
      return 'bg-[var(--blk-success-soft)] text-[color:var(--blk-success)]';
    case 'INDEXED':
      return 'bg-[var(--bjork-accent-soft)] text-[color:var(--blk-accent-ink)]';
    case 'PROCESSING':
      return 'bg-[var(--blk-warning-soft)] text-[color:var(--blk-warning)]';
    case 'FAILED':
      return 'bg-[var(--blk-error-soft)] text-[color:var(--blk-error)]';
    case 'DISABLED':
    case 'ARCHIVED':
    case 'SUPERSEDED':
    default:
      return 'bg-[var(--bjork-surface-active)] text-[color:var(--bjork-text-medium)]';
  }
}

function audienceLabel(audience: KnowledgeBaseAudience): string {
  if (audience === 'USER') return 'Users Only';
  if (audience === 'ADVOCATE') return 'Advocates Only';
  return 'Both (Users & Advocates)';
}

function audiencePillClasses(audience: KnowledgeBaseAudience): string {
  if (audience === 'USER') {
    return 'bg-[var(--bjork-accent-soft)] text-[color:var(--blk-accent-ink)]';
  }
  if (audience === 'ADVOCATE') {
    return 'bg-[var(--blk-warning-soft)] text-[color:var(--blk-warning)]';
  }
  return 'bg-[var(--blk-success-soft)] text-[color:var(--blk-success)]';
}

export function AdminKnowledgeBaseManager({
  onToast,
  onSummaryChange,
}: {
  onToast: (type: 'ok' | 'err', text: string) => void;
  onSummaryChange?: (publishedCount: number) => void;
}) {
  const [data, setData] = useState<KnowledgeBaseListResponseDTO | null>(null);
  const [diagnostics, setDiagnostics] = useState<KnowledgeBaseDiagnosticsDTO | null>(null);
  const [migratingEmbeddings, setMigratingEmbeddings] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Filters
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [audienceFilter, setAudienceFilter] = useState<'ALL' | KnowledgeBaseAudience>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | KnowledgeBaseDocumentStatus>('ALL');

  // Upload modal state
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadDesc, setUploadDesc] = useState('');
  const [uploadCategory, setUploadCategory] = useState('Indian Statutes & Acts');
  const [uploadTags, setUploadTags] = useState('');
  const [uploadAudience, setUploadAudience] = useState<KnowledgeBaseAudience>('BOTH');
  const [uploadJurisdiction, setUploadJurisdiction] = useState('India');
  const [uploadAuthorityType, setUploadAuthorityType] =
    useState<LegalAuthorityType>('OFFICIAL_LEGISLATION');
  const [uploadSourceAuthority, setUploadSourceAuthority] = useState('');
  const [uploadSourceUrl, setUploadSourceUrl] = useState('');
  const [uploadEffectiveDate, setUploadEffectiveDate] = useState('');
  const [uploading, setUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Detail & version drawer state
  const [detailDoc, setDetailDoc] = useState<KnowledgeBaseDocumentDetailDTO | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [editTags, setEditTags] = useState('');
  const [editAudience, setEditAudience] = useState<KnowledgeBaseAudience>('BOTH');
  const [editJurisdiction, setEditJurisdiction] = useState('India');
  const [editAuthorityType, setEditAuthorityType] =
    useState<LegalAuthorityType>('GENERAL_EDUCATIONAL');
  const [editSourceAuthority, setEditSourceAuthority] = useState('');
  const [editSourceUrl, setEditSourceUrl] = useState('');
  const [editEffectiveDate, setEditEffectiveDate] = useState('');
  const [savingMeta, setSavingMeta] = useState(false);

  // Replace file input inside detail modal
  const [replaceFile, setReplaceFile] = useState<File | null>(null);
  const [replacing, setReplacing] = useState(false);
  const replaceInputRef = useRef<HTMLInputElement>(null);

  // Destructive confirmation dialog
  const [confirmModal, setConfirmModal] = useState<
    | null
    | {
        kind: 'delete' | 'disable' | 'archive';
        doc: KnowledgeBaseDocumentItemDTO;
      }
  >(null);
  const [confirmReason, setConfirmReason] = useState('');

  const loadList = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const [res, diag] = await Promise.all([
          adminApi.knowledgeBaseList({
            q: query.trim() || undefined,
            category: categoryFilter,
            audience: audienceFilter,
            status: statusFilter,
          }),
          adminApi.knowledgeBaseDiagnostics().catch(() => null),
        ]);
        setData(res);
        if (diag) setDiagnostics(diag);
        onSummaryChange?.(res.summary.publishedCount);
      } catch (err) {
        if (!silent) {
          onToast(
            'err',
            err instanceof ApiClientError ? err.message : 'Unable to load Knowledge Base.',
          );
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [audienceFilter, categoryFilter, onSummaryChange, onToast, query, statusFilter],
  );

  useEffect(() => {
    const t = window.setTimeout(() => void loadList(false), 120);
    return () => window.clearTimeout(t);
  }, [loadList]);

  // Auto-poll every 2.5s while any document or replacement version is PROCESSING
  const hasProcessingJob = Boolean(
    data?.documents.some(
      (d) => d.status === 'PROCESSING' || d.latestVersion?.status === 'PROCESSING',
    ),
  );

  useEffect(() => {
    if (!hasProcessingJob) return;
    const interval = window.setInterval(() => {
      void loadList(true);
      if (detailDoc) {
        void adminApi
          .knowledgeBaseDetail(detailDoc.id)
          .then((fresh) => setDetailDoc(fresh))
          .catch(() => {});
      }
    }, 2500);
    return () => window.clearInterval(interval);
  }, [detailDoc, hasProcessingJob, loadList]);

  const openDetail = async (docId: string) => {
    setLoadingDetail(true);
    setReplaceFile(null);
    try {
      const detail = await adminApi.knowledgeBaseDetail(docId);
      setDetailDoc(detail);
      setEditTitle(detail.title);
      setEditDesc(detail.description ?? '');
      setEditCategory(detail.category);
      setEditTags(detail.tags.join(', '));
      setEditAudience(detail.audience);
      setEditJurisdiction(detail.jurisdiction ?? 'India');
      setEditAuthorityType(detail.authorityType ?? 'GENERAL_EDUCATIONAL');
      setEditSourceAuthority(detail.sourceAuthority ?? '');
      setEditSourceUrl(detail.sourceUrl ?? '');
      setEditEffectiveDate(detail.effectiveDate ? detail.effectiveDate.slice(0, 10) : '');
    } catch (err) {
      onToast(
        'err',
        err instanceof ApiClientError ? err.message : 'Unable to load document details.',
      );
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleFileSelected = (file: File | null) => {
    if (!file) return;
    setUploadFile(file);
    if (!uploadTitle.trim()) {
      const inferred = file.name.replace(/\.(pdf|docx|txt)$/i, '').replace(/[_-]+/g, ' ');
      setUploadTitle(inferred);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    const dropped = e.dataTransfer.files?.[0] ?? null;
    if (dropped) handleFileSelected(dropped);
  };

  const handleUploadSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!uploadFile) {
      onToast('err', 'Please choose a PDF, DOCX, or TXT file first.');
      return;
    }
    if (uploadTitle.trim().length < 2) {
      onToast('err', 'Document title must be at least 2 characters.');
      return;
    }
    setUploading(true);
    try {
      const created = await adminApi.knowledgeBaseUpload({
        file: uploadFile,
        title: uploadTitle.trim(),
        description: uploadDesc.trim() || undefined,
        category: uploadCategory,
        tags: uploadTags.trim() || undefined,
        audience: uploadAudience,
        jurisdiction: uploadJurisdiction.trim() || 'India',
        authorityType: uploadAuthorityType,
        sourceAuthority: uploadSourceAuthority.trim() || undefined,
        sourceUrl: uploadSourceUrl.trim() || undefined,
        effectiveDate: uploadEffectiveDate || undefined,
      });
      onToast(
        'ok',
        `"${created.title}" uploaded securely and queued for BGE-M3 + pgvector indexing. Publish it once indexed.`,
      );
      setUploadOpen(false);
      setUploadFile(null);
      setUploadTitle('');
      setUploadDesc('');
      setUploadTags('');
      setUploadAudience('BOTH');
      setUploadJurisdiction('India');
      setUploadAuthorityType('OFFICIAL_LEGISLATION');
      setUploadSourceAuthority('');
      setUploadSourceUrl('');
      setUploadEffectiveDate('');
      await loadList(false);
    } catch (err) {
      onToast('err', err instanceof ApiClientError ? err.message : 'Document upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const handlePublish = async (docId: string, versionId?: string) => {
    setBusyId(versionId ?? docId);
    try {
      const res = versionId
        ? await adminApi.knowledgeBasePublishVersion(docId, versionId)
        : await adminApi.knowledgeBasePublish(docId);
      onToast(
        'ok',
        `Published v${res.activeVersionNumber} live to authorized chatbot RAG retrieval.`,
      );
      await loadList(true);
      if (detailDoc?.id === docId) {
        const fresh = await adminApi.knowledgeBaseDetail(docId);
        setDetailDoc(fresh);
      }
    } catch (err) {
      onToast('err', err instanceof ApiClientError ? err.message : 'Unable to publish document.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRollback = async (docId: string, versionId: string) => {
    setBusyId(versionId);
    try {
      const res = await adminApi.knowledgeBaseRollbackVersion(docId, versionId);
      onToast('ok', `Safely rolled back active RAG retrieval to v${res.activeVersionNumber}.`);
      await loadList(true);
      if (detailDoc?.id === docId) {
        const fresh = await adminApi.knowledgeBaseDetail(docId);
        setDetailDoc(fresh);
      }
    } catch (err) {
      onToast('err', err instanceof ApiClientError ? err.message : 'Rollback failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleReprocess = async (docId: string) => {
    setBusyId(docId);
    try {
      const res = await adminApi.knowledgeBaseReprocess(docId);
      onToast(
        'ok',
        `Reprocessing v${res.versionNumber} (attempt #${res.retryCount}) in background.`,
      );
      await loadList(true);
      if (detailDoc?.id === docId) {
        const fresh = await adminApi.knowledgeBaseDetail(docId);
        setDetailDoc(fresh);
      }
    } catch (err) {
      onToast('err', err instanceof ApiClientError ? err.message : 'Reprocess trigger failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveMetadata = async (e: FormEvent) => {
    e.preventDefault();
    if (!detailDoc) return;
    setSavingMeta(true);
    try {
      await adminApi.knowledgeBaseUpdateMetadata(detailDoc.id, {
        title: editTitle.trim(),
        description: editDesc.trim(),
        category: editCategory,
        tags: editTags
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        audience: editAudience,
        jurisdiction: editJurisdiction.trim() || 'India',
        authorityType: editAuthorityType,
        sourceAuthority: editSourceAuthority.trim(),
        sourceUrl: editSourceUrl.trim(),
        effectiveDate: editEffectiveDate || '',
      });
      onToast('ok', 'Document metadata and audience permissions updated atomically.');
      const fresh = await adminApi.knowledgeBaseDetail(detailDoc.id);
      setDetailDoc(fresh);
      await loadList(true);
    } catch (err) {
      onToast('err', err instanceof ApiClientError ? err.message : 'Failed to update metadata.');
    } finally {
      setSavingMeta(false);
    }
  };

  const handleReplaceSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!detailDoc || !replaceFile) return;
    setReplacing(true);
    try {
      const res = await adminApi.knowledgeBaseReplace(detailDoc.id, replaceFile);
      onToast(
        'ok',
        res.previousVersionKeptLive
          ? `Uploaded v${res.version.versionNumber} for background indexing. Current published version remains live until you publish v${res.version.versionNumber}.`
          : `Uploaded v${res.version.versionNumber} and queued for indexing.`,
      );
      setReplaceFile(null);
      if (replaceInputRef.current) replaceInputRef.current.value = '';
      const fresh = await adminApi.knowledgeBaseDetail(detailDoc.id);
      setDetailDoc(fresh);
      await loadList(true);
    } catch (err) {
      onToast(
        'err',
        err instanceof ApiClientError ? err.message : 'Replacement upload failed.',
      );
    } finally {
      setReplacing(false);
    }
  };

  const handleConfirmDestructive = async (e: FormEvent) => {
    e.preventDefault();
    if (!confirmModal) return;
    const { kind, doc } = confirmModal;
    setBusyId(doc.id);
    try {
      if (kind === 'disable') {
        await adminApi.knowledgeBaseDisable(doc.id, confirmReason.trim() || undefined);
        onToast('ok', `"${doc.title}" disabled and immediately excluded from chatbot retrieval.`);
      } else if (kind === 'archive') {
        await adminApi.knowledgeBaseArchive(doc.id, confirmReason.trim() || undefined);
        onToast('ok', `"${doc.title}" archived.`);
      } else {
        await adminApi.knowledgeBaseDelete(doc.id);
        onToast('ok', `"${doc.title}" and all indexed chunks permanently deleted.`);
        if (detailDoc?.id === doc.id) setDetailDoc(null);
      }
      setConfirmModal(null);
      setConfirmReason('');
      await loadList(true);
      if (kind !== 'delete' && detailDoc?.id === doc.id) {
        const fresh = await adminApi.knowledgeBaseDetail(doc.id);
        setDetailDoc(fresh);
      }
    } catch (err) {
      onToast('err', err instanceof ApiClientError ? err.message : 'Operation failed.');
    } finally {
      setBusyId(null);
    }
  };

  const summary = data?.summary;
  const docs = data?.documents ?? [];
  const categories = data?.categories ?? [
    'Indian Statutes & Acts',
    'Property & Tenancy Law',
    'Family & Matrimonial Law',
    'Consumer Protection',
    'Labour & Employment Law',
    'Criminal Procedure (BNSS / BNS)',
    'Civil Procedure & Contracts',
    'Corporate & Startup Compliance',
    'Court Procedures & Filing Guides',
    'Legal Aid & Citizen Rights',
    'Advocate Practice & Ethics',
    'General Legal Reference',
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[color:var(--bjork-text)]">
            Knowledge Base Management
          </h1>
          <p className="mt-1 text-[13px] text-[color:var(--bjork-text-muted)]">
            Upload, index, version, and publish authoritative legal documents into the shared RAG
            pipeline with strict User &amp; Advocate audience isolation.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadList(false)}
            disabled={loading}
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--bjork-border)] bg-[var(--bjork-surface)] px-3.5 text-xs font-medium text-[color:var(--bjork-text)] transition-colors hover:bg-[var(--bjork-surface-hover)] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={() => setUploadOpen(true)}
            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[var(--bjork-text)] px-4 text-xs font-semibold text-[color:var(--bjork-inverted-text)] transition-opacity hover:opacity-90"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Upload Legal Document</span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-[var(--bjork-border)] bg-[var(--bjork-surface)] p-4 shadow-[var(--bjork-shadow-soft)]">
          <div className="flex items-center justify-between text-xs text-[color:var(--bjork-text-muted)]">
            <span>Total Documents</span>
            <BookOpen className="h-4 w-4 text-[color:var(--blk-accent-ink)]" />
          </div>
          <p className="mt-2 text-2xl font-semibold tracking-tight text-[color:var(--bjork-text)]">
            {summary?.totalDocuments ?? 0}
          </p>
          <p className="mt-1 text-[11px] text-[color:var(--bjork-text-muted)]">
            {summary?.indexedCount ?? 0} ready to publish · {summary?.failedCount ?? 0} failed
          </p>
        </div>

        <div className="rounded-2xl border border-[var(--bjork-border)] bg-[var(--bjork-surface)] p-4 shadow-[var(--bjork-shadow-soft)]">
          <div className="flex items-center justify-between text-xs text-[color:var(--bjork-text-muted)]">
            <span>Published (Live in RAG)</span>
            <CheckCircle2 className="h-4 w-4 text-[color:var(--blk-success)]" />
          </div>
          <p className="mt-2 text-2xl font-semibold tracking-tight text-[color:var(--bjork-text)]">
            {summary?.publishedCount ?? 0}
          </p>
          <p className="mt-1 text-[11px] text-[color:var(--bjork-text-muted)]">
            Users: {summary?.audienceBreakdown.user ?? 0} · Advocates:{' '}
            {summary?.audienceBreakdown.advocate ?? 0} · Both:{' '}
            {summary?.audienceBreakdown.both ?? 0}
          </p>
        </div>

        <div className="rounded-2xl border border-[var(--bjork-border)] bg-[var(--bjork-surface)] p-4 shadow-[var(--bjork-shadow-soft)]">
          <div className="flex items-center justify-between text-xs text-[color:var(--bjork-text-muted)]">
            <span>Indexed Live Chunks</span>
            <Database className="h-4 w-4 text-[color:var(--blk-accent-ink)]" />
          </div>
          <p className="mt-2 text-2xl font-semibold tracking-tight text-[color:var(--bjork-text)]">
            {(summary?.totalLiveChunks ?? 0).toLocaleString()}
          </p>
          <p className="mt-1 text-[11px] text-[color:var(--bjork-text-muted)]">
            Active published versions only (zero stale vectors)
          </p>
        </div>

        <div className="rounded-2xl border border-[var(--bjork-border)] bg-[var(--bjork-surface)] p-4 shadow-[var(--bjork-shadow-soft)]">
          <div className="flex items-center justify-between text-xs text-[color:var(--bjork-text-muted)]">
            <span>BGE-M3 &amp; pgvector Engine</span>
            <Cpu className="h-4 w-4 text-[color:var(--blk-accent-ink)]" />
          </div>
          <p className="mt-2 truncate font-mono text-sm font-semibold text-[color:var(--bjork-text)]">
            {diagnostics?.embeddingService.embeddingModel ?? summary?.embeddingModel ?? 'BAAI/bge-m3'}
          </p>
          <p className="mt-1 text-[11px] text-[color:var(--bjork-text-muted)]">
            {diagnostics?.embeddingService.embeddingDimension ?? summary?.embeddingDimensions ?? 1024}
            d pgvector + FTS + RRF ·{' '}
            {diagnostics?.embeddingService.ready ? 'Service Ready' : 'Initializing / Standby'}
          </p>
        </div>
      </div>

      {/* RAG Infrastructure Diagnostics & Migration Status */}
      {diagnostics && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--bjork-border)] bg-[var(--bjork-surface)] px-4 py-3 text-xs shadow-[var(--bjork-shadow-soft)]">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[color:var(--bjork-text-medium)]">
            <span className="inline-flex items-center gap-1.5">
              <span
                className={`h-2 w-2 rounded-full ${
                  diagnostics.embeddingService.ready
                    ? 'bg-[var(--blk-success)]'
                    : 'bg-[var(--blk-warning)]'
                }`}
              />
              <strong>BGE-M3:</strong>{' '}
              {diagnostics.embeddingService.ready
                ? `Online (${diagnostics.embeddingService.device.toUpperCase()})`
                : 'Offline'}
            </span>
            <span>
              <strong>Reranker:</strong>{' '}
              {diagnostics.embeddingService.rerankerEnabled
                ? diagnostics.embeddingService.rerankerLoaded
                  ? 'bge-reranker-v2-m3 Active'
                  : 'Lazy / Standby'
                : 'Disabled'}
            </span>
            <span>
              <strong>Storage:</strong> {diagnostics.storage.provider}
            </span>
            <span>
              <strong>Queue:</strong> {diagnostics.queue.backend} ({diagnostics.queue.queued} queued,{' '}
              {diagnostics.queue.failed + diagnostics.queue.deadLetter} failed)
            </span>
            {diagnostics.retrievalMetrics.sampleCount > 0 && (
              <span>
                <strong>Avg Retrieval:</strong> {diagnostics.retrievalMetrics.avgRetrievalLatencyMs}ms
              </span>
            )}
          </div>

          {diagnostics.vectorMigration.legacy256Chunks > 0 && (
            <button
              type="button"
              disabled={migratingEmbeddings || !diagnostics.embeddingService.ready}
              onClick={async () => {
                setMigratingEmbeddings(true);
                try {
                  const res = await adminApi.knowledgeBaseMigrateEmbeddings();
                  onToast('ok', res.message);
                  await loadList(true);
                } catch (err) {
                  onToast(
                    'err',
                    err instanceof ApiClientError ? err.message : 'Embedding migration failed.',
                  );
                } finally {
                  setMigratingEmbeddings(false);
                }
              }}
              className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--bjork-text)] px-3.5 text-[11px] font-semibold text-[color:var(--bjork-inverted-text)] disabled:opacity-50"
            >
              {migratingEmbeddings ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              <span>
                Migrate {diagnostics.vectorMigration.legacy256Chunks} Legacy Chunks to BGE-M3
              </span>
            </button>
          )}
        </div>
      )}

      {/* Security Policy Callout */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--bjork-border)] bg-[var(--bjork-surface-muted)] px-4 py-3 text-xs text-[color:var(--bjork-text-medium)]">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 shrink-0 text-[color:var(--blk-success)]" />
          <span>
            <strong>Explicit Publish Gate &amp; Backend RBAC:</strong> Uploaded PDF, DOCX, and TXT
            files are signature-checked, malware-scanned, and prompt-injection sanitized before
            indexing. Only <strong>Published</strong> versions matching the caller&apos;s role are
            served to chatbots.
          </span>
        </div>
        {hasProcessingJob && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--blk-warning-soft)] px-2.5 py-1 text-[11px] font-semibold text-[color:var(--blk-warning)]">
            <Loader2 className="h-3 w-3 animate-spin" />
            <span>Indexing jobs active…</span>
          </span>
        )}
      </div>

      {/* Filters Bar */}
      <div className="flex flex-wrap items-center gap-2.5 rounded-2xl border border-[var(--bjork-border)] bg-[var(--bjork-surface)] p-3 shadow-[var(--bjork-shadow-soft)]">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[color:var(--bjork-text-subtle)]" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by title, category, tag, or file name…"
            className="h-9 w-full rounded-xl border border-[var(--bjork-border)] bg-[var(--bjork-surface-muted)] pl-9 pr-3 text-xs text-[color:var(--bjork-text)] outline-none focus:border-[var(--bjork-accent)]"
          />
        </div>

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          aria-label="Filter by category"
          className="h-9 rounded-xl border border-[var(--bjork-border)] bg-[var(--bjork-surface-muted)] px-3 text-xs text-[color:var(--bjork-text)] outline-none"
        >
          <option value="ALL">All Categories</option>
          {categories.map((cat) => (
            <option key={cat} value={cat}>
              {cat}
            </option>
          ))}
        </select>

        <select
          value={audienceFilter}
          onChange={(e) =>
            setAudienceFilter(e.target.value as 'ALL' | KnowledgeBaseAudience)
          }
          aria-label="Filter by audience"
          className="h-9 rounded-xl border border-[var(--bjork-border)] bg-[var(--bjork-surface-muted)] px-3 text-xs text-[color:var(--bjork-text)] outline-none"
        >
          <option value="ALL">All Audiences</option>
          <option value="USER">Users Only</option>
          <option value="ADVOCATE">Advocates Only</option>
          <option value="BOTH">Both (Users &amp; Advocates)</option>
        </select>

        <select
          value={statusFilter}
          onChange={(e) =>
            setStatusFilter(e.target.value as 'ALL' | KnowledgeBaseDocumentStatus)
          }
          aria-label="Filter by status"
          className="h-9 rounded-xl border border-[var(--bjork-border)] bg-[var(--bjork-surface-muted)] px-3 text-xs text-[color:var(--bjork-text)] outline-none"
        >
          <option value="ALL">All Statuses</option>
          <option value="PUBLISHED">Published</option>
          <option value="INDEXED">Indexed (Ready)</option>
          <option value="PROCESSING">Processing</option>
          <option value="FAILED">Failed</option>
          <option value="DISABLED">Disabled</option>
          <option value="ARCHIVED">Archived</option>
          <option value="DRAFT">Draft</option>
        </select>
      </div>

      {/* Knowledge Document Table */}
      <div className="overflow-hidden rounded-2xl border border-[var(--bjork-border)] bg-[var(--bjork-surface)] shadow-[var(--bjork-shadow-soft)]">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[920px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--bjork-border)] bg-[var(--bjork-surface-muted)] text-[11px] font-semibold uppercase tracking-wider text-[color:var(--bjork-text-muted)]">
                <th className="px-4 py-3">Document &amp; Category</th>
                <th className="px-4 py-3">Audience</th>
                <th className="px-4 py-3">Status &amp; Progress</th>
                <th className="px-4 py-3">Version &amp; Index</th>
                <th className="px-4 py-3">Uploaded By &amp; Dates</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--bjork-border)]">
              {loading && docs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center text-[color:var(--bjork-text-muted)]">
                    <Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin" />
                    Loading Knowledge Base documents…
                  </td>
                </tr>
              ) : docs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-14 text-center">
                    <BookOpen className="mx-auto mb-2.5 h-8 w-8 text-[color:var(--bjork-text-subtle)]" />
                    <p className="text-sm font-semibold text-[color:var(--bjork-text)]">
                      No Knowledge Base documents yet
                    </p>
                    <p className="mt-1 text-xs text-[color:var(--bjork-text-muted)]">
                      Upload a PDF, DOCX, or TXT legal document to ground User and Advocate RAG
                      chatbots.
                    </p>
                    <button
                      type="button"
                      onClick={() => setUploadOpen(true)}
                      className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-full bg-[var(--bjork-text)] px-4 text-xs font-semibold text-[color:var(--bjork-inverted-text)]"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      <span>Upload First Document</span>
                    </button>
                  </td>
                </tr>
              ) : (
                docs.map((doc) => {
                  const displayVer = doc.activeVersion ?? doc.latestVersion;
                  const isBusy = busyId === doc.id;
                  const canPublish =
                    doc.status === 'INDEXED' ||
                    doc.status === 'DISABLED' ||
                    doc.status === 'ARCHIVED' ||
                    doc.status === 'DRAFT';

                  return (
                    <tr
                      key={doc.id}
                      className="transition-colors hover:bg-[var(--bjork-surface-hover)]/60"
                    >
                      <td className="px-4 py-3.5 align-top">
                        <div className="flex items-start gap-2.5">
                          <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-[var(--bjork-surface-active)] text-[color:var(--blk-accent-ink)]">
                            <FileText className="h-4 w-4" />
                          </span>
                          <div className="min-w-0">
                            <button
                              type="button"
                              onClick={() => void openDetail(doc.id)}
                              className="text-left text-[13px] font-semibold text-[color:var(--bjork-text)] hover:underline"
                            >
                              {doc.title}
                            </button>
                            <p className="mt-0.5 text-[11px] text-[color:var(--bjork-text-muted)]">
                              {doc.category}
                              {displayVer ? ` · ${displayVer.fileName}` : ''}
                            </p>
                            {doc.tags.length > 0 && (
                              <div className="mt-1.5 flex flex-wrap gap-1">
                                {doc.tags.slice(0, 4).map((tag) => (
                                  <span
                                    key={tag}
                                    className="rounded-md bg-[var(--bjork-surface-muted)] px-1.5 py-0.5 text-[10px] text-[color:var(--bjork-text-medium)]"
                                  >
                                    #{tag}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>

                      <td className="px-4 py-3.5 align-top">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10.5px] font-semibold ${audiencePillClasses(doc.audience)}`}
                        >
                          {doc.audience === 'ADVOCATE' ? (
                            <Scale className="h-3 w-3" />
                          ) : (
                            <Users className="h-3 w-3" />
                          )}
                          <span>{audienceLabel(doc.audience)}</span>
                        </span>
                      </td>

                      <td className="px-4 py-3.5 align-top">
                        <div className="space-y-1.5">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold ${statusPillClasses(doc.status)}`}
                          >
                            {doc.status === 'PROCESSING' && (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            )}
                            {doc.status === 'PUBLISHED' && <CheckCircle2 className="h-3 w-3" />}
                            {doc.status === 'FAILED' && <AlertTriangle className="h-3 w-3" />}
                            <span>{doc.status}</span>
                          </span>

                          {doc.latestVersion?.status === 'PROCESSING' && (
                            <div className="w-36 space-y-1">
                              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bjork-surface-active)]">
                                <div
                                  className="h-full rounded-full bg-[var(--bjork-accent)] transition-all duration-300"
                                  style={{ width: `${doc.latestVersion.progressPct}%` }}
                                />
                              </div>
                              <p className="text-[10px] text-[color:var(--bjork-text-muted)]">
                                {doc.latestVersion.processingStage} ({doc.latestVersion.progressPct}
                                %)
                              </p>
                            </div>
                          )}

                          {doc.hasPendingReplacement &&
                            doc.latestVersion &&
                            doc.latestVersion.status === 'INDEXED' && (
                              <p className="text-[10.5px] font-medium text-[color:var(--blk-accent-ink)]">
                                v{doc.latestVersion.versionNumber} indexed &amp; ready to swap
                              </p>
                            )}

                          {doc.latestVersion?.status === 'FAILED' &&
                            doc.latestVersion.errorMessage && (
                              <p className="max-w-[220px] text-[10.5px] text-[color:var(--blk-error)]">
                                {doc.latestVersion.errorMessage}
                              </p>
                            )}
                        </div>
                      </td>

                      <td className="px-4 py-3.5 align-top">
                        <div className="space-y-0.5 font-mono text-[11px] text-[color:var(--bjork-text)]">
                          <p>
                            {doc.activeVersion
                              ? `Live: v${doc.activeVersion.versionNumber}`
                              : `Latest: v${doc.latestVersionNumber}`}
                            {doc.versionCount > 1 ? ` (${doc.versionCount} vers)` : ''}
                          </p>
                          <p className="font-sans text-[11px] text-[color:var(--bjork-text-muted)]">
                            {displayVer
                              ? `${displayVer.chunkCount} chunks · ${displayVer.pageCount} pg · ${formatBytes(displayVer.sizeBytes)}`
                              : 'Pending'}
                          </p>
                        </div>
                      </td>

                      <td className="px-4 py-3.5 align-top text-[11px] text-[color:var(--bjork-text-muted)]">
                        <p className="font-medium text-[color:var(--bjork-text)]">
                          {doc.uploadedBy.displayName}
                        </p>
                        <p>Up: {new Date(doc.createdAt).toLocaleDateString()}</p>
                        <p>Mod: {new Date(doc.updatedAt).toLocaleString()}</p>
                      </td>

                      <td className="px-4 py-3.5 align-top">
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => void openDetail(doc.id)}
                            className="inline-flex h-7 items-center gap-1 rounded-lg border border-[var(--bjork-border)] bg-[var(--bjork-surface-muted)] px-2.5 text-[11px] font-medium text-[color:var(--bjork-text)] hover:bg-[var(--bjork-surface-hover)]"
                            title="Inspect metadata, chunks, versions, and replace file"
                          >
                            <Eye className="h-3 w-3" />
                            <span>Inspect</span>
                          </button>

                          {canPublish && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handlePublish(doc.id)}
                              className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--blk-success-soft)] px-2.5 text-[11px] font-semibold text-[color:var(--blk-success)] hover:opacity-85 disabled:opacity-50"
                            >
                              <PlayCircle className="h-3 w-3" />
                              <span>Publish</span>
                            </button>
                          )}

                          {doc.status === 'PUBLISHED' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => {
                                setConfirmReason('');
                                setConfirmModal({ kind: 'disable', doc });
                              }}
                              className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--blk-warning-soft)] px-2.5 text-[11px] font-semibold text-[color:var(--blk-warning)] hover:opacity-85 disabled:opacity-50"
                            >
                              <PauseCircle className="h-3 w-3" />
                              <span>Disable</span>
                            </button>
                          )}

                          {(doc.status === 'FAILED' ||
                            doc.latestVersion?.status === 'FAILED') && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleReprocess(doc.id)}
                              className="inline-flex h-7 items-center gap-1 rounded-lg border border-[var(--bjork-border)] px-2.5 text-[11px] font-medium text-[color:var(--bjork-text)] hover:bg-[var(--bjork-surface-hover)] disabled:opacity-50"
                            >
                              <RefreshCw className="h-3 w-3" />
                              <span>Retry</span>
                            </button>
                          )}

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => {
                              setConfirmReason('');
                              setConfirmModal({ kind: 'delete', doc });
                            }}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--bjork-border)] text-[color:var(--blk-error)] hover:bg-[var(--blk-error-soft)] disabled:opacity-50"
                            title="Delete document and all vectors"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Recent Knowledge Base Audit Trail */}
      {data && data.recentAudits.length > 0 && (
        <div className="rounded-2xl border border-[var(--bjork-border)] bg-[var(--bjork-surface)] p-4 shadow-[var(--bjork-shadow-soft)]">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[color:var(--bjork-text-muted)]">
              <History className="h-3.5 w-3.5" />
              <span>Recent Knowledge Base Governance Audit Trail</span>
            </h2>
            <span className="text-[11px] text-[color:var(--bjork-text-subtle)]">
              Immutable server records · zero raw document content logged
            </span>
          </div>
          <div className="grid gap-1.5 sm:grid-cols-2">
            {data.recentAudits.slice(0, 8).map((a) => (
              <div
                key={a.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-[var(--bjork-border)] bg-[var(--bjork-surface-muted)] px-3 py-2 text-[11px]"
              >
                <div className="min-w-0">
                  <p className="truncate font-mono font-semibold text-[color:var(--bjork-text)]">
                    {a.action}
                  </p>
                  <p className="truncate text-[10px] text-[color:var(--bjork-text-muted)]">
                    {a.reasonCode || a.resourceId?.slice(0, 12) || 'Recorded'}
                  </p>
                </div>
                <span className="shrink-0 text-[10px] text-[color:var(--bjork-text-subtle)]">
                  {new Date(a.createdAt).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* UPLOAD DOCUMENT MODAL */}
      {uploadOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]">
          <div className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-[var(--bjork-border)] bg-[var(--bjork-surface)] p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-[color:var(--bjork-text)]">
                  Upload Legal Knowledge Document
                </h2>
                <p className="mt-0.5 text-xs text-[color:var(--bjork-text-muted)]">
                  PDF, DOCX, or TXT up to 20 MB. Indexed asynchronously; stays unpublished until
                  you explicitly publish it.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setUploadOpen(false)}
                className="rounded-lg p-1 text-[color:var(--bjork-text-muted)] hover:bg-[var(--bjork-surface-hover)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleUploadSubmit} className="mt-4 space-y-4">
              {/* Drag & drop dropzone */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                className={`cursor-pointer rounded-2xl border-2 border-dashed p-5 text-center transition-colors ${
                  dragActive
                    ? 'border-[var(--bjork-accent)] bg-[var(--bjork-accent-soft)]'
                    : 'border-[var(--bjork-border)] bg-[var(--bjork-surface-muted)] hover:border-[var(--bjork-accent)]'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.docx,.txt,application/pdf,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                  className="hidden"
                  onChange={(e) => handleFileSelected(e.target.files?.[0] ?? null)}
                />
                <FileUp className="mx-auto mb-2 h-6 w-6 text-[color:var(--blk-accent-ink)]" />
                {uploadFile ? (
                  <div>
                    <p className="text-xs font-semibold text-[color:var(--bjork-text)]">
                      {uploadFile.name}
                    </p>
                    <p className="mt-0.5 text-[11px] text-[color:var(--bjork-text-muted)]">
                      {formatBytes(uploadFile.size)} · Click or drop to replace
                    </p>
                  </div>
                ) : (
                  <div>
                    <p className="text-xs font-medium text-[color:var(--bjork-text)]">
                      Drop a PDF, DOCX, or TXT file here, or click to browse
                    </p>
                    <p className="mt-0.5 text-[11px] text-[color:var(--bjork-text-muted)]">
                      Magic-byte signature check + malware &amp; prompt-injection sanitization
                    </p>
                  </div>
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block space-y-1 sm:col-span-2">
                  <span className="text-xs font-medium text-[color:var(--bjork-text-medium)]">
                    Document Title *
                  </span>
                  <input
                    required
                    value={uploadTitle}
                    onChange={(e) => setUploadTitle(e.target.value)}
                    placeholder="e.g., Model Tenancy Act 2021 — Citizen Rights Summary"
                    className="h-9 w-full rounded-xl border border-[var(--bjork-border)] bg-[var(--bjork-surface-muted)] px-3 text-xs text-[color:var(--bjork-text)] outline-none focus:border-[var(--bjork-accent)]"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[color:var(--bjork-text-medium)]">
                    Legal Category *
                  </span>
                  <select
                    value={uploadCategory}
                    onChange={(e) => setUploadCategory(e.target.value)}
                    className="h-9 w-full rounded-xl border border-[var(--bjork-border)] bg-[var(--bjork-surface-muted)] px-3 text-xs text-[color:var(--bjork-text)] outline-none"
                  >
                    {categories.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[color:var(--bjork-text-medium)]">
                    Optional Tags (comma-separated)
                  </span>
                  <input
                    value={uploadTags}
                    onChange={(e) => setUploadTags(e.target.value)}
                    placeholder="tenancy, deposit, rera, notice"
                    className="h-9 w-full rounded-xl border border-[var(--bjork-border)] bg-[var(--bjork-surface-muted)] px-3 text-xs text-[color:var(--bjork-text)] outline-none focus:border-[var(--bjork-accent)]"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[color:var(--bjork-text-medium)]">
                    Jurisdiction
                  </span>
                  <input
                    value={uploadJurisdiction}
                    onChange={(e) => setUploadJurisdiction(e.target.value)}
                    placeholder="India / Delhi / Maharashtra"
                    className="h-9 w-full rounded-xl border border-[var(--bjork-border)] bg-[var(--bjork-surface-muted)] px-3 text-xs text-[color:var(--bjork-text)] outline-none focus:border-[var(--bjork-accent)]"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[color:var(--bjork-text-medium)]">
                    Authority Classification
                  </span>
                  <select
                    value={uploadAuthorityType}
                    onChange={(e) =>
                      setUploadAuthorityType(e.target.value as LegalAuthorityType)
                    }
                    className="h-9 w-full rounded-xl border border-[var(--bjork-border)] bg-[var(--bjork-surface-muted)] px-3 text-xs text-[color:var(--bjork-text)] outline-none"
                  >
                    {AUTHORITY_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[color:var(--bjork-text-medium)]">
                    Issuing / Source Authority
                  </span>
                  <input
                    value={uploadSourceAuthority}
                    onChange={(e) => setUploadSourceAuthority(e.target.value)}
                    placeholder="e.g., Ministry of Law & Justice / Supreme Court"
                    className="h-9 w-full rounded-xl border border-[var(--bjork-border)] bg-[var(--bjork-surface-muted)] px-3 text-xs text-[color:var(--bjork-text)] outline-none focus:border-[var(--bjork-accent)]"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[color:var(--bjork-text-medium)]">
                    Effective Date (Optional)
                  </span>
                  <input
                    type="date"
                    value={uploadEffectiveDate}
                    onChange={(e) => setUploadEffectiveDate(e.target.value)}
                    className="h-9 w-full rounded-xl border border-[var(--bjork-border)] bg-[var(--bjork-surface-muted)] px-3 text-xs text-[color:var(--bjork-text)] outline-none"
                  />
                </label>

                <label className="block space-y-1 sm:col-span-2">
                  <span className="text-xs font-medium text-[color:var(--bjork-text-medium)]">
                    Official Source URL (Optional, Verified Only)
                  </span>
                  <input
                    type="url"
                    value={uploadSourceUrl}
                    onChange={(e) => setUploadSourceUrl(e.target.value)}
                    placeholder="https://www.indiacode.nic.in/..."
                    className="h-9 w-full rounded-xl border border-[var(--bjork-border)] bg-[var(--bjork-surface-muted)] px-3 text-xs text-[color:var(--bjork-text)] outline-none focus:border-[var(--bjork-accent)]"
                  />
                </label>

                <label className="block space-y-1 sm:col-span-2">
                  <span className="text-xs font-medium text-[color:var(--bjork-text-medium)]">
                    Description
                  </span>
                  <textarea
                    rows={2}
                    value={uploadDesc}
                    onChange={(e) => setUploadDesc(e.target.value)}
                    placeholder="Brief scope, jurisdiction, or statute version note…"
                    className="w-full rounded-xl border border-[var(--bjork-border)] bg-[var(--bjork-surface-muted)] p-2.5 text-xs text-[color:var(--bjork-text)] outline-none focus:border-[var(--bjork-accent)]"
                  />
                </label>
              </div>

              {/* Audience selector */}
              <div className="space-y-1.5">
                <span className="text-xs font-medium text-[color:var(--bjork-text-medium)]">
                  Target Chatbot Audience *
                </span>
                <div className="grid gap-2 sm:grid-cols-3">
                  {(
                    [
                      {
                        id: 'USER' as const,
                        title: 'Users Only',
                        sub: 'Citizen AI Assistant only',
                      },
                      {
                        id: 'ADVOCATE' as const,
                        title: 'Advocates Only',
                        sub: 'Advocate Matter AI only',
                      },
                      {
                        id: 'BOTH' as const,
                        title: 'Both Sides',
                        sub: 'Shared across User & Advocate AI',
                      },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setUploadAudience(opt.id)}
                      className={`rounded-xl border p-2.5 text-left transition-colors ${
                        uploadAudience === opt.id
                          ? 'border-[var(--bjork-accent)] bg-[var(--bjork-accent-soft)]'
                          : 'border-[var(--bjork-border)] bg-[var(--bjork-surface-muted)] hover:bg-[var(--bjork-surface-hover)]'
                      }`}
                    >
                      <p className="text-xs font-semibold text-[color:var(--bjork-text)]">
                        {opt.title}
                      </p>
                      <p className="mt-0.5 text-[10.5px] text-[color:var(--bjork-text-muted)]">
                        {opt.sub}
                      </p>
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setUploadOpen(false)}
                  className="h-9 rounded-full border border-[var(--bjork-border)] px-4 text-xs font-medium text-[color:var(--bjork-text)] hover:bg-[var(--bjork-surface-hover)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={uploading || !uploadFile}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[var(--bjork-text)] px-4 text-xs font-semibold text-[color:var(--bjork-inverted-text)] hover:opacity-90 disabled:opacity-50"
                >
                  {uploading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  <span>{uploading ? 'Validating & Queuing…' : 'Upload & Index'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* DOCUMENT DETAILS, VERSION HISTORY & REPLACEMENT MODAL */}
      {(detailDoc || loadingDetail) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]">
          <div className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-[var(--bjork-border)] bg-[var(--bjork-surface)] p-6 shadow-2xl">
            {loadingDetail && !detailDoc ? (
              <div className="py-16 text-center text-xs text-[color:var(--bjork-text-muted)]">
                <Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin" />
                Loading document metadata and version history…
              </div>
            ) : detailDoc ? (
              <div className="space-y-6">
                {/* Modal header */}
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--bjork-border)] pb-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold ${statusPillClasses(detailDoc.status)}`}
                      >
                        {detailDoc.status}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold ${audiencePillClasses(detailDoc.audience)}`}
                      >
                        {audienceLabel(detailDoc.audience)}
                      </span>
                    </div>
                    <h2 className="mt-2 text-lg font-semibold text-[color:var(--bjork-text)]">
                      {detailDoc.title}
                    </h2>
                    <p className="mt-0.5 text-xs text-[color:var(--bjork-text-muted)]">
                      Uploaded by {detailDoc.uploadedBy.displayName} ({detailDoc.uploadedBy.email})
                      · Created {new Date(detailDoc.createdAt).toLocaleString()}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busyId === detailDoc.id}
                      onClick={() => void handleReprocess(detailDoc.id)}
                      className="inline-flex h-8 items-center gap-1 rounded-full border border-[var(--bjork-border)] px-3 text-xs font-medium text-[color:var(--bjork-text)] hover:bg-[var(--bjork-surface-hover)]"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      <span>Reprocess</span>
                    </button>
                    {detailDoc.status !== 'ARCHIVED' && (
                      <button
                        type="button"
                        onClick={() => {
                          const match = docs.find((d) => d.id === detailDoc.id);
                          if (match) {
                            setConfirmReason('');
                            setConfirmModal({ kind: 'archive', doc: match });
                          }
                        }}
                        className="inline-flex h-8 items-center gap-1 rounded-full border border-[var(--bjork-border)] px-3 text-xs font-medium text-[color:var(--bjork-text-muted)] hover:bg-[var(--bjork-surface-hover)]"
                      >
                        <Archive className="h-3.5 w-3.5" />
                        <span>Archive</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setDetailDoc(null)}
                      className="rounded-lg p-1.5 text-[color:var(--bjork-text-muted)] hover:bg-[var(--bjork-surface-hover)]"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {/* Metadata Edit Form */}
                <form
                  onSubmit={handleSaveMetadata}
                  className="rounded-2xl border border-[var(--bjork-border)] bg-[var(--bjork-surface-muted)] p-4 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-[color:var(--bjork-text-muted)]">
                      Metadata &amp; Audience Permissions
                    </h3>
                    <button
                      type="submit"
                      disabled={savingMeta}
                      className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--bjork-text)] px-3.5 text-xs font-semibold text-[color:var(--bjork-inverted-text)] disabled:opacity-50"
                    >
                      {savingMeta ? 'Saving…' : 'Save Changes'}
                    </button>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <label className="block space-y-1 sm:col-span-2">
                      <span className="text-[11px] font-medium text-[color:var(--bjork-text-medium)]">
                        Title
                      </span>
                      <input
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        className="h-9 w-full rounded-xl border border-[var(--bjork-border)] bg-[var(--bjork-surface)] px-3 text-xs text-[color:var(--bjork-text)]"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[11px] font-medium text-[color:var(--bjork-text-medium)]">
                        Audience
                      </span>
                      <select
                        value={editAudience}
                        onChange={(e) =>
                          setEditAudience(e.target.value as KnowledgeBaseAudience)
                        }
                        className="h-9 w-full rounded-xl border border-[var(--bjork-border)] bg-[var(--bjork-surface)] px-3 text-xs text-[color:var(--bjork-text)]"
                      >
                        <option value="USER">Users Only</option>
                        <option value="ADVOCATE">Advocates Only</option>
                        <option value="BOTH">Both (Users &amp; Advocates)</option>
                      </select>
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[11px] font-medium text-[color:var(--bjork-text-medium)]">
                        Category
                      </span>
                      <select
                        value={editCategory}
                        onChange={(e) => setEditCategory(e.target.value)}
                        className="h-9 w-full rounded-xl border border-[var(--bjork-border)] bg-[var(--bjork-surface)] px-3 text-xs text-[color:var(--bjork-text)]"
                      >
                        {categories.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block space-y-1 sm:col-span-2">
                      <span className="text-[11px] font-medium text-[color:var(--bjork-text-medium)]">
                        Tags (comma-separated)
                      </span>
                      <input
                        value={editTags}
                        onChange={(e) => setEditTags(e.target.value)}
                        className="h-9 w-full rounded-xl border border-[var(--bjork-border)] bg-[var(--bjork-surface)] px-3 text-xs text-[color:var(--bjork-text)]"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[11px] font-medium text-[color:var(--bjork-text-medium)]">
                        Jurisdiction
                      </span>
                      <input
                        value={editJurisdiction}
                        onChange={(e) => setEditJurisdiction(e.target.value)}
                        className="h-9 w-full rounded-xl border border-[var(--bjork-border)] bg-[var(--bjork-surface)] px-3 text-xs text-[color:var(--bjork-text)]"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[11px] font-medium text-[color:var(--bjork-text-medium)]">
                        Authority Type
                      </span>
                      <select
                        value={editAuthorityType}
                        onChange={(e) =>
                          setEditAuthorityType(e.target.value as LegalAuthorityType)
                        }
                        className="h-9 w-full rounded-xl border border-[var(--bjork-border)] bg-[var(--bjork-surface)] px-3 text-xs text-[color:var(--bjork-text)]"
                      >
                        {AUTHORITY_OPTIONS.map((opt) => (
                          <option key={opt.id} value={opt.id}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[11px] font-medium text-[color:var(--bjork-text-medium)]">
                        Effective Date
                      </span>
                      <input
                        type="date"
                        value={editEffectiveDate}
                        onChange={(e) => setEditEffectiveDate(e.target.value)}
                        className="h-9 w-full rounded-xl border border-[var(--bjork-border)] bg-[var(--bjork-surface)] px-3 text-xs text-[color:var(--bjork-text)]"
                      />
                    </label>
                    <label className="block space-y-1 sm:col-span-1">
                      <span className="text-[11px] font-medium text-[color:var(--bjork-text-medium)]">
                        Issuing Authority
                      </span>
                      <input
                        value={editSourceAuthority}
                        onChange={(e) => setEditSourceAuthority(e.target.value)}
                        className="h-9 w-full rounded-xl border border-[var(--bjork-border)] bg-[var(--bjork-surface)] px-3 text-xs text-[color:var(--bjork-text)]"
                      />
                    </label>
                    <label className="block space-y-1 sm:col-span-2">
                      <span className="text-[11px] font-medium text-[color:var(--bjork-text-medium)]">
                        Official Source URL
                      </span>
                      <input
                        type="url"
                        value={editSourceUrl}
                        onChange={(e) => setEditSourceUrl(e.target.value)}
                        className="h-9 w-full rounded-xl border border-[var(--bjork-border)] bg-[var(--bjork-surface)] px-3 text-xs text-[color:var(--bjork-text)]"
                      />
                    </label>
                    <label className="block space-y-1 sm:col-span-3">
                      <span className="text-[11px] font-medium text-[color:var(--bjork-text-medium)]">
                        Description
                      </span>
                      <textarea
                        rows={2}
                        value={editDesc}
                        onChange={(e) => setEditDesc(e.target.value)}
                        className="w-full rounded-xl border border-[var(--bjork-border)] bg-[var(--bjork-surface)] p-2.5 text-xs text-[color:var(--bjork-text)]"
                      />
                    </label>
                  </div>
                </form>

                {/* Replace File (Create New Version) */}
                <form
                  onSubmit={handleReplaceSubmit}
                  className="rounded-2xl border border-[var(--bjork-border)] bg-[var(--bjork-surface-muted)] p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[color:var(--bjork-text-muted)]">
                        <Layers className="h-3.5 w-3.5" />
                        <span>Upload Replacement Version (Safe Zero-Downtime Swap)</span>
                      </h3>
                      <p className="mt-0.5 text-[11px] text-[color:var(--bjork-text-muted)]">
                        Creates v{detailDoc.latestVersionNumber + 1}. Any currently published
                        version stays live until the new version finishes indexing and you click
                        Publish.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        ref={replaceInputRef}
                        type="file"
                        accept=".pdf,.docx,.txt"
                        onChange={(e) => setReplaceFile(e.target.files?.[0] ?? null)}
                        className="max-w-[230px] text-xs text-[color:var(--bjork-text-muted)] file:mr-2 file:rounded-full file:border-0 file:bg-[var(--bjork-surface-active)] file:px-3 file:py-1 file:text-xs file:font-medium file:text-[color:var(--bjork-text)]"
                      />
                      <button
                        type="submit"
                        disabled={!replaceFile || replacing}
                        className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--bjork-text)] px-3.5 text-xs font-semibold text-[color:var(--bjork-inverted-text)] disabled:opacity-50"
                      >
                        {replacing ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Upload className="h-3.5 w-3.5" />
                        )}
                        <span>{replacing ? 'Uploading…' : 'Upload New Version'}</span>
                      </button>
                    </div>
                  </div>
                </form>

                {/* Version History */}
                <div className="space-y-2.5">
                  <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[color:var(--bjork-text-muted)]">
                    <Clock className="h-3.5 w-3.5" />
                    <span>Version History ({detailDoc.versions.length})</span>
                  </h3>
                  <div className="space-y-2">
                    {detailDoc.versions.map((v) => {
                      const isActive = detailDoc.activeVersionId === v.id;
                      const isVerBusy = busyId === v.id;
                      return (
                        <div
                          key={v.id}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--bjork-border)] bg-[var(--bjork-surface-muted)] px-4 py-3 text-xs"
                        >
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono font-semibold text-[color:var(--bjork-text)]">
                                v{v.versionNumber}
                              </span>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${statusPillClasses(v.status)}`}
                              >
                                {v.status}
                              </span>
                              {isActive && detailDoc.status === 'PUBLISHED' && (
                                <span className="rounded-full bg-[var(--blk-success-soft)] px-2 py-0.5 text-[10px] font-semibold text-[color:var(--blk-success)]">
                                  ACTIVE IN RAG
                                </span>
                              )}
                              <span className="text-[11px] font-medium text-[color:var(--bjork-text)]">
                                {v.fileName}
                              </span>
                            </div>
                            <p className="text-[11px] text-[color:var(--bjork-text-muted)]">
                              {v.extractionMethod} · {v.pageCount} pg · {v.chunkCount} chunks ·{' '}
                              {formatBytes(v.sizeBytes)} · {v.embeddingModel} (
                              {v.embeddingDimensions}d) · Chunking: {v.chunkingVersion ?? 'legal-v2'} ·
                              OCR: {v.ocrStatus ?? 'NOT_NEEDED'}
                              {v.ocrConfidence ? ` (${v.ocrConfidence}%)` : ''} · Storage:{' '}
                              {v.storageProvider ?? 'LOCAL_PRIVATE'} · AV: {v.malwareScanStatus}
                              {v.promptInjectionCount > 0
                                ? ` · ${v.promptInjectionCount} injection signals flagged`
                                : ''}
                            </p>
                            {v.errorMessage && (
                              <p className="text-[11px] text-[color:var(--blk-error)]">
                                Error: {v.errorMessage}
                              </p>
                            )}
                          </div>

                          <div className="flex items-center gap-2">
                            {v.status === 'INDEXED' && (
                              <button
                                type="button"
                                disabled={isVerBusy}
                                onClick={() => void handlePublish(detailDoc.id, v.id)}
                                className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--blk-success-soft)] px-3 text-[11px] font-semibold text-[color:var(--blk-success)] hover:opacity-85 disabled:opacity-50"
                              >
                                <PlayCircle className="h-3 w-3" />
                                <span>Publish v{v.versionNumber}</span>
                              </button>
                            )}
                            {v.status === 'SUPERSEDED' && v.chunkCount > 0 && (
                              <button
                                type="button"
                                disabled={isVerBusy}
                                onClick={() => void handleRollback(detailDoc.id, v.id)}
                                className="inline-flex h-7 items-center gap-1 rounded-full border border-[var(--bjork-border)] px-3 text-[11px] font-medium text-[color:var(--bjork-text)] hover:bg-[var(--bjork-surface-hover)] disabled:opacity-50"
                              >
                                <RotateCcw className="h-3 w-3" />
                                <span>Rollback to v{v.versionNumber}</span>
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Indexed Chunk Preview */}
                {detailDoc.sampleChunks.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-[color:var(--bjork-text-muted)]">
                      Indexed Chunk Sample Preview (First {detailDoc.sampleChunks.length})
                    </h3>
                    <div className="grid gap-2">
                      {detailDoc.sampleChunks.map((c) => (
                        <div
                          key={c.id}
                          className="rounded-xl border border-[var(--bjork-border)] bg-[var(--bjork-surface-muted)] p-3 text-xs"
                        >
                          <div className="mb-1 flex items-center justify-between text-[10.5px] text-[color:var(--bjork-text-muted)]">
                            <span className="font-mono font-semibold text-[color:var(--bjork-text)]">
                              Chunk #{c.chunkIndex + 1} · Page {c.pageNumber}
                              {c.sectionHeading ? ` · ${c.sectionHeading}` : ''}
                            </span>
                            <span>{c.tokenCount} tokens</span>
                          </div>
                          <p className="text-[11.5px] leading-relaxed text-[color:var(--bjork-text-medium)]">
                            {c.preview}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : null}
          </div>
        </div>
      )}

      {/* CONFIRMATION DIALOG FOR DESTRUCTIVE / LIFECYCLE ACTIONS */}
      {confirmModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]">
          <form
            onSubmit={handleConfirmDestructive}
            className="w-full max-w-md rounded-2xl border border-[var(--bjork-border)] bg-[var(--bjork-surface)] p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-[color:var(--bjork-text)]">
                  {confirmModal.kind === 'delete'
                    ? 'Permanently Delete Document?'
                    : confirmModal.kind === 'disable'
                      ? 'Disable Document from Chatbots?'
                      : 'Archive Knowledge Base Document?'}
                </h3>
                <p className="mt-1 text-xs text-[color:var(--bjork-text-muted)]">
                  {confirmModal.kind === 'delete'
                    ? `"${confirmModal.doc.title}" and all its indexed vector chunks and stored files will be permanently deleted.`
                    : confirmModal.kind === 'disable'
                      ? `"${confirmModal.doc.title}" will be immediately excluded from User and Advocate RAG retrieval until re-published.`
                      : `"${confirmModal.doc.title}" will be moved to Archived status and removed from active chatbot retrieval.`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConfirmModal(null)}
                className="rounded-lg p-1 text-[color:var(--bjork-text-muted)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {confirmModal.kind !== 'delete' && (
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[color:var(--bjork-text-medium)]">
                  Optional Audit Reason
                </span>
                <input
                  value={confirmReason}
                  onChange={(e) => setConfirmReason(e.target.value)}
                  placeholder="e.g., Superseded by updated statutory notification"
                  className="h-9 w-full rounded-xl border border-[var(--bjork-border)] bg-[var(--bjork-surface-muted)] px-3 text-xs text-[color:var(--bjork-text)]"
                />
              </label>
            )}

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmModal(null)}
                className="h-9 rounded-full border border-[var(--bjork-border)] px-4 text-xs font-medium text-[color:var(--bjork-text)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyId === confirmModal.doc.id}
                className={`inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-xs font-semibold disabled:opacity-50 ${
                  confirmModal.kind === 'delete'
                    ? 'bg-[var(--blk-error)] text-white'
                    : 'bg-[var(--bjork-text)] text-[color:var(--bjork-inverted-text)]'
                }`}
              >
                {busyId === confirmModal.doc.id && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                )}
                <span>
                  {confirmModal.kind === 'delete'
                    ? 'Delete Permanently'
                    : confirmModal.kind === 'disable'
                      ? 'Disable Now'
                      : 'Archive'}
                </span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
