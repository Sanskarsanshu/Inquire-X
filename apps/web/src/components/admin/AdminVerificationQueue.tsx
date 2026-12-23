'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Clock,
  Download,
  ExternalLink,
  FileText,
  Loader2,
  PlayCircle,
  RefreshCw,
  Search,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  ApiClientError,
  adminApi,
  advocateSelfApi,
  type AdminVerificationDetail,
  type AdminVerificationItem,
  type AdvocateDocumentType,
} from '@/lib/api';

const DOC_LABELS: Record<AdvocateDocumentType, string> = {
  LLB_DEGREE_CERTIFICATE: 'LL.B. Degree Certificate',
  LLB_PROVISIONAL_CERTIFICATE: 'LL.B. Provisional Certificate',
  LLB_MARKSHEETS: 'LL.B. Marksheets',
  PRIOR_GRADUATION_CERTIFICATE: 'Previous Graduation Certificate',
  BAR_COUNCIL_ENROLLMENT_CERTIFICATE: 'State Bar Council Enrollment Certificate',
  AIBE_PASS_CERTIFICATE: 'AIBE Pass Certificate',
  CERTIFICATE_OF_PRACTICE: 'Certificate of Practice (COP)',
  RESUME_CV: 'Professional Resume / CV',
  PROFILE_PHOTO: 'Profile Photograph',
};

const STATUS_FILTERS = [
  { id: 'ALL', label: 'All' },
  { id: 'SUBMITTED', label: 'Submitted' },
  { id: 'RESUBMITTED', label: 'Resubmitted' },
  { id: 'UNDER_REVIEW', label: 'Under Review' },
  { id: 'ADDITIONAL_INFORMATION_REQUIRED', label: 'Docs Required' },
  { id: 'VERIFIED_FOR_PLATFORM_PROFILE', label: 'Approved' },
  { id: 'REJECTED', label: 'Rejected' },
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function statusPillClass(status: string): string {
  switch (status) {
    case 'VERIFIED':
    case 'VERIFIED_FOR_PLATFORM_PROFILE':
      return 'bg-[var(--blk-success-soft)] text-[color:var(--blk-success)]';
    case 'REJECTED':
    case 'REPLACEMENT_REQUIRED':
    case 'ADDITIONAL_INFORMATION_REQUIRED':
      return 'bg-[var(--blk-error-soft)] text-[color:var(--blk-error)]';
    case 'UNDER_REVIEW':
    case 'SUBMITTED':
    case 'RESUBMITTED':
    case 'UPLOADED':
      return 'bg-[var(--blk-warning-soft)] text-[color:var(--blk-warning)]';
    default:
      return 'bg-[var(--bjork-surface-active)] text-[color:var(--bjork-text-medium)]';
  }
}

export function AdminVerificationQueue({
  onAuditRefresh,
  initialApplicationId,
}: {
  onAuditRefresh?: () => void;
  initialApplicationId?: string | null;
}) {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [items, setItems] = useState<AdminVerificationItem[]>([]);
  const [loadingList, setLoadingList] = useState(true);

  const [selectedId, setSelectedId] = useState<string | null>(initialApplicationId ?? null);
  const [detail, setDetail] = useState<AdminVerificationDetail | null>(null);

  useEffect(() => {
    if (initialApplicationId) {
      setSelectedId(initialApplicationId);
    }
  }, [initialApplicationId]);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const [docRemarks, setDocRemarks] = useState<Record<string, string>>({});
  const [busyDocId, setBusyDocId] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState(false);
  const [decisionReason, setDecisionReason] = useState('');
  const [confirmApproveOpen, setConfirmApproveOpen] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadList = useCallback(async () => {
    setLoadingList(true);
    try {
      const list = await adminApi.verifications({
        q: query.trim() || undefined,
        status: statusFilter,
      });
      setItems(list);
      setSelectedId((prev) => {
        if (prev && list.some((i) => i.id === prev)) return prev;
        return list[0]?.id ?? null;
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiClientError ? err.message : 'Unable to load verification queue.',
      });
    } finally {
      setLoadingList(false);
    }
  }, [query, statusFilter]);

  const loadDetail = useCallback(async (appId: string) => {
    setLoadingDetail(true);
    try {
      const d = await adminApi.verificationDetail(appId);
      setDetail(d);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiClientError ? err.message : 'Unable to load applicant dossier.',
      });
    } finally {
      setLoadingDetail(false);
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => void loadList(), 150);
    return () => window.clearTimeout(t);
  }, [loadList]);

  useEffect(() => {
    if (selectedId) {
      void loadDetail(selectedId);
    } else {
      setDetail(null);
    }
  }, [selectedId, loadDetail]);

  const openDocument = async (docId: string, download = false) => {
    try {
      const access = await adminApi.getDocumentAccess(docId);
      const url = advocateSelfApi.resolveFileUrl(
        download ? access.downloadUrl : access.previewUrl,
      );
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiClientError ? err.message : 'Unable to open confidential PDF.',
      });
    }
  };

  const handleStartReview = async () => {
    if (!detail || busyAction) return;
    setBusyAction(true);
    setFeedback(null);
    try {
      await adminApi.startVerificationReview(detail.id);
      setFeedback({ type: 'ok', text: 'Review started. Advocate notified.' });
      await Promise.all([loadList(), loadDetail(detail.id)]);
      onAuditRefresh?.();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiClientError ? err.message : 'Could not start review.',
      });
    } finally {
      setBusyAction(false);
    }
  };

  const handleReviewDoc = async (
    docId: string,
    status: 'VERIFIED' | 'REPLACEMENT_REQUIRED' | 'REJECTED',
  ) => {
    if (!detail || busyDocId) return;
    const remark = (docRemarks[docId] || '').trim();
    if ((status === 'REJECTED' || status === 'REPLACEMENT_REQUIRED') && remark.length < 5) {
      setFeedback({
        type: 'err',
        text: 'Enter an Admin Remark (min 5 chars) before rejecting or requesting replacement.',
      });
      return;
    }

    setBusyDocId(docId);
    setFeedback(null);
    try {
      await adminApi.reviewVerificationDocument(detail.id, docId, status, remark || undefined);
      setDocRemarks((prev) => ({ ...prev, [docId]: '' }));
      setFeedback({
        type: 'ok',
        text:
          status === 'VERIFIED'
            ? 'Document marked Verified.'
            : status === 'REPLACEMENT_REQUIRED'
              ? 'Replacement requested. Advocate notified with your remark.'
              : 'Document rejected. Advocate notified.',
      });
      await Promise.all([loadList(), loadDetail(detail.id)]);
      onAuditRefresh?.();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiClientError ? err.message : 'Document review failed.',
      });
    } finally {
      setBusyDocId(null);
    }
  };

  const handleFinalDecision = async (
    nextStatus:
      | 'ADDITIONAL_INFORMATION_REQUIRED'
      | 'VERIFIED_FOR_PLATFORM_PROFILE'
      | 'REJECTED',
  ) => {
    if (!detail || busyAction) return;
    const reason = decisionReason.trim();
    if (reason.length < 6) {
      setFeedback({
        type: 'err',
        text: 'Provide a mandatory decision / audit reason (at least 6 characters).',
      });
      return;
    }

    setBusyAction(true);
    setFeedback(null);
    try {
      await adminApi.decideVerification(detail.id, nextStatus, reason);
      setConfirmApproveOpen(false);
      setDecisionReason('');
      setFeedback({
        type: 'ok',
        text:
          nextStatus === 'VERIFIED_FOR_PLATFORM_PROFILE'
            ? 'Application Approved! Public listing activated and Advocate notified.'
            : nextStatus === 'REJECTED'
              ? 'Application Rejected. Advocate notified and audit logged.'
              : 'Additional documents requested. Advocate notified.',
      });
      await Promise.all([loadList(), loadDetail(detail.id)]);
      onAuditRefresh?.();
    } catch (err) {
      setConfirmApproveOpen(false);
      setFeedback({
        type: 'err',
        text: err instanceof ApiClientError ? err.message : 'Decision failed.',
      });
    } finally {
      setBusyAction(false);
    }
  };

  const currentDocs = (detail?.documents ?? []).filter((d) => d.isCurrent);
  const previousDocs = (detail?.documents ?? []).filter((d) => !d.isCurrent);

  return (
    <div className="space-y-5">
      {/* Header + Refresh */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[color:var(--bjork-text)]">
            Advocate Verification Queue
          </h1>
          <p className="mt-1 text-[13px] text-[color:var(--bjork-text-muted)]">
            Inspect uploaded LL.B. &amp; Bar Council PDFs via short-lived signed URLs, verify
            credentials individually, and approve eligible advocates for public directory listing.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadList()}
          className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--bjork-border)] bg-[var(--bjork-surface)] px-4 text-xs font-medium text-[color:var(--bjork-text)] transition-colors hover:bg-[var(--bjork-surface-hover)]"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loadingList ? 'animate-spin' : ''}`} />
          <span>Refresh Queue</span>
        </button>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          role="status"
          className={`rounded-2xl border px-4 py-2.5 text-xs font-medium ${
            feedback.type === 'ok'
              ? 'border-[var(--blk-success)]/30 bg-[var(--blk-success-soft)] text-[color:var(--blk-success)]'
              : 'border-[var(--blk-error)]/30 bg-[var(--blk-error-soft)] text-[color:var(--blk-error)]'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Search & Status Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--bjork-border)] bg-[var(--bjork-surface)] p-3.5 shadow-[var(--bjork-shadow-soft)]">
        <label className="relative min-w-[240px] flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[color:var(--bjork-text-subtle)]" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by advocate name, email, Bar Council, or enrollment ref…"
            className="h-9 w-full rounded-xl border border-[var(--bjork-border)] bg-[var(--bjork-surface-muted)] pl-9 pr-3 text-xs text-[color:var(--bjork-text)] placeholder:text-[color:var(--bjork-text-subtle)] outline-none focus:border-[var(--bjork-accent)]"
          />
        </label>

        <div className="flex flex-wrap gap-1.5">
          {STATUS_FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setStatusFilter(f.id)}
              className={`rounded-full px-3 py-1.5 text-[11px] font-medium transition-colors ${
                statusFilter === f.id
                  ? 'bg-[var(--bjork-text)] text-[color:var(--bjork-inverted-text)]'
                  : 'bg-[var(--bjork-surface-muted)] text-[color:var(--bjork-text-medium)] hover:bg-[var(--bjork-surface-hover)] hover:text-[color:var(--bjork-text)]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Split Workspace: Queue Table + Full Dossier Inspector */}
      <div className="grid items-start gap-5 xl:grid-cols-[360px_minmax(0,1fr)]">
        {/* LEFT: Applications List */}
        <div className="overflow-hidden rounded-2xl border border-[var(--bjork-border)] bg-[var(--bjork-surface)] shadow-[var(--bjork-shadow-soft)]">
          <div className="border-b border-[var(--bjork-border)] bg-[var(--bjork-surface-muted)] px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-[color:var(--bjork-text-muted)]">
            Applications ({items.length})
          </div>
          {loadingList && items.length === 0 ? (
            <div className="p-6 text-center text-xs text-[color:var(--bjork-text-muted)]">
              Loading applications…
            </div>
          ) : items.length === 0 ? (
            <div className="p-6 text-center text-xs text-[color:var(--bjork-text-muted)]">
              No verification applications match the current filter.
            </div>
          ) : (
            <ul className="max-h-[720px] divide-y divide-[var(--bjork-border)] overflow-y-auto">
              {items.map((app) => {
                const active = selectedId === app.id;
                return (
                  <li key={app.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedId(app.id)}
                      className={`w-full px-4 py-3.5 text-left transition-colors ${
                        active
                          ? 'bg-[var(--bjork-accent-soft)]'
                          : 'hover:bg-[var(--bjork-surface-hover)]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-[13.5px] font-semibold text-[color:var(--bjork-text)]">
                            {app.applicantName}
                          </p>
                          <p className="truncate font-mono text-[11px] text-[color:var(--bjork-text-muted)]">
                            {app.enrollmentRef} · #{app.submissionNumber}
                          </p>
                        </div>
                        <span
                          className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${statusPillClass(app.status)}`}
                        >
                          {app.status.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <p className="mt-1 truncate text-[11.5px] text-[color:var(--bjork-text-medium)]">
                        {app.stateBarCouncil}
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-2 text-[10.5px] text-[color:var(--bjork-text-muted)]">
                        <span>
                          Docs: {app.documentsVerified}/{app.documentsTotal} verified
                        </span>
                        {app.documentsActionRequired > 0 && (
                          <span className="font-semibold text-[color:var(--blk-error)]">
                            · {app.documentsActionRequired} action needed
                          </span>
                        )}
                        <span className="ml-auto">
                          {new Date(app.submittedAt).toLocaleDateString()}
                        </span>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* RIGHT: Full Dossier & Individual Document Review */}
        <div className="space-y-4 rounded-2xl border border-[var(--bjork-border)] bg-[var(--bjork-surface)] p-5 shadow-[var(--bjork-shadow-soft)]">
          {loadingDetail && !detail ? (
            <div className="flex items-center justify-center gap-2 py-12 text-xs text-[color:var(--bjork-text-muted)]">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Loading applicant dossier…</span>
            </div>
          ) : !detail ? (
            <div className="py-12 text-center text-xs text-[color:var(--bjork-text-muted)]">
              Select an advocate application from the list to inspect credentials and PDFs.
            </div>
          ) : (
            <>
              {/* Top Dossier Header */}
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--bjork-border)] pb-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-lg font-semibold text-[color:var(--bjork-text)]">
                      {detail.personal.publicDisplayName}
                    </h2>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${statusPillClass(detail.status)}`}
                    >
                      {detail.status.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-[color:var(--bjork-text-muted)]">
                    Legal Name: <strong className="text-[color:var(--bjork-text)]">{detail.personal.fullLegalName}</strong> ·{' '}
                    {detail.personal.email} · Submission #{detail.submissionNumber}
                  </p>
                </div>

                {(detail.status === 'SUBMITTED' || detail.status === 'RESUBMITTED') && (
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => void handleStartReview()}
                    className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[var(--blk-accent-fill)] px-4 text-xs font-semibold text-[color:var(--blk-accent-fill-ink)] transition-opacity hover:opacity-90 disabled:opacity-50"
                  >
                    <PlayCircle className="h-3.5 w-3.5" />
                    <span>Start Admin Review</span>
                  </button>
                )}
              </div>

              {/* Structured Profile Summary Cards */}
              <div className="grid gap-3 md:grid-cols-3 text-xs text-[color:var(--bjork-text-medium)]">
                <div className="rounded-xl border border-[var(--bjork-border)] bg-[var(--bjork-surface-muted)] p-3.5 space-y-1">
                  <p className="text-[10.5px] font-bold uppercase tracking-wider text-[color:var(--bjork-text-muted)]">
                    Personal &amp; Contact (Private)
                  </p>
                  <p>
                    <strong className="text-[color:var(--bjork-text)]">Mobile:</strong>{' '}
                    {detail.personal.mobileNumber || '—'}
                  </p>
                  <p>
                    <strong className="text-[color:var(--bjork-text)]">DOB:</strong>{' '}
                    {detail.personal.dateOfBirth || '—'}
                  </p>
                  <p>
                    <strong className="text-[color:var(--bjork-text)]">City/State:</strong>{' '}
                    {[detail.personal.officeCity, detail.personal.officeStateCode, detail.personal.pinCode]
                      .filter(Boolean)
                      .join(', ') || '—'}
                  </p>
                  <p className="text-[color:var(--bjork-text-muted)]">
                    <strong className="text-[color:var(--bjork-text)]">Residential:</strong>{' '}
                    {detail.personal.residentialAddress || '—'}
                  </p>
                </div>

                <div className="rounded-xl border border-[var(--bjork-border)] bg-[var(--bjork-surface-muted)] p-3.5 space-y-1">
                  <p className="text-[10.5px] font-bold uppercase tracking-wider text-[color:var(--bjork-text-muted)]">
                    Educational Qualifications
                  </p>
                  <p>
                    <strong className="text-[color:var(--bjork-text)]">Degree:</strong>{' '}
                    {detail.education.lawDegree} (
                    {detail.education.llbCourseType === 'FIVE_YEAR_INTEGRATED'
                      ? '5-Year Integrated'
                      : '3-Year LL.B.'}
                    )
                  </p>
                  <p>
                    <strong className="text-[color:var(--bjork-text)]">University:</strong>{' '}
                    {detail.education.universityName || '—'}
                  </p>
                  <p>
                    <strong className="text-[color:var(--bjork-text)]">College:</strong>{' '}
                    {detail.education.collegeName || '—'}
                  </p>
                  <p>
                    <strong className="text-[color:var(--bjork-text)]">Years:</strong>{' '}
                    {detail.education.admissionYear || '—'} – {detail.education.passingYear || '—'}
                  </p>
                  {detail.education.degreeRegistrationNumber && (
                    <p>
                      <strong className="text-[color:var(--bjork-text)]">Reg No.:</strong>{' '}
                      {detail.education.degreeRegistrationNumber}
                    </p>
                  )}
                </div>

                <div className="rounded-xl border border-[var(--bjork-border)] bg-[var(--bjork-surface-muted)] p-3.5 space-y-1">
                  <p className="text-[10.5px] font-bold uppercase tracking-wider text-[color:var(--bjork-text-muted)]">
                    Bar Council &amp; Practice
                  </p>
                  <p>
                    <strong className="text-[color:var(--bjork-text)]">Bar Council:</strong>{' '}
                    {detail.barCouncil.stateBarCouncil}
                  </p>
                  <p className="font-mono">
                    <strong className="text-[color:var(--bjork-text)]">Enrollment:</strong>{' '}
                    {detail.barCouncil.enrollmentDisplayMask} ({detail.barCouncil.enrollmentYear || '—'})
                  </p>
                  <p>
                    <strong className="text-[color:var(--bjork-text)]">AIBE:</strong>{' '}
                    {detail.barCouncil.aibeStatus || '—'}{' '}
                    {detail.barCouncil.aibeRollNumber ? `(${detail.barCouncil.aibeRollNumber})` : ''}
                  </p>
                  <p>
                    <strong className="text-[color:var(--bjork-text)]">COP:</strong>{' '}
                    {detail.barCouncil.copStatus || '—'}{' '}
                    {detail.barCouncil.copDetails ? `· ${detail.barCouncil.copDetails}` : ''}
                  </p>
                  <p>
                    <strong className="text-[color:var(--bjork-text)]">Practice Areas:</strong>{' '}
                    {detail.professional.practiceAreas.join(', ') || '—'}
                  </p>
                </div>
              </div>

              {/* INDIVIDUAL DOCUMENT REVIEW LIST */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-[color:var(--bjork-text)]">
                    Uploaded Documents ({currentDocs.length})
                  </h3>
                  <span className="text-[11px] text-[color:var(--bjork-text-muted)]">
                    Served via 180s signed URLs · Admin views are audit-logged
                  </span>
                </div>

                {currentDocs.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-[var(--bjork-border-strong)] p-4 text-center text-xs text-[color:var(--bjork-text-muted)]">
                    No documents uploaded by this applicant yet.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {currentDocs.map((doc) => {
                      const isBusy = busyDocId === doc.id;
                      return (
                        <div
                          key={doc.id}
                          className="rounded-xl border border-[var(--bjork-border)] bg-[var(--bjork-surface-muted)] p-3.5 space-y-2.5"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="flex items-center gap-1.5 text-xs font-semibold text-[color:var(--bjork-text)]">
                                <FileText className="h-3.5 w-3.5 text-[color:var(--blk-accent-ink)]" />
                                <span>{DOC_LABELS[doc.documentType] || doc.documentType}</span>
                                <span className="font-mono text-[10px] text-[color:var(--bjork-text-muted)]">
                                  v{doc.version}
                                </span>
                              </p>
                              <p className="mt-0.5 text-[11px] text-[color:var(--bjork-text-muted)]">
                                {doc.fileName} · {formatBytes(doc.sizeBytes)} · Uploaded{' '}
                                {new Date(doc.uploadedAt).toLocaleString()}
                              </p>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold ${statusPillClass(doc.status)}`}
                              >
                                {doc.status.replace(/_/g, ' ')}
                              </span>
                              <button
                                type="button"
                                onClick={() => void openDocument(doc.id, false)}
                                className="inline-flex items-center gap-1 rounded-lg border border-[var(--bjork-border)] bg-[var(--bjork-surface)] px-2.5 py-1 text-[11px] font-medium text-[color:var(--bjork-text)] hover:bg-[var(--bjork-surface-hover)]"
                              >
                                <ExternalLink className="h-3 w-3" />
                                <span>Preview PDF</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => void openDocument(doc.id, true)}
                                className="inline-flex items-center gap-1 rounded-lg border border-[var(--bjork-border)] bg-[var(--bjork-surface)] px-2.5 py-1 text-[11px] font-medium text-[color:var(--bjork-text)] hover:bg-[var(--bjork-surface-hover)]"
                              >
                                <Download className="h-3 w-3" />
                                <span>Download</span>
                              </button>
                            </div>
                          </div>

                          {doc.adminRemark && (
                            <p className="rounded-lg border border-[var(--bjork-border)] bg-[var(--bjork-surface)] px-3 py-1.5 text-[11.5px] text-[color:var(--bjork-text-medium)]">
                              <strong className="text-[color:var(--bjork-text)]">Previous Remark:</strong>{' '}
                              {doc.adminRemark}
                            </p>
                          )}

                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              value={docRemarks[doc.id] ?? ''}
                              onChange={(e) =>
                                setDocRemarks((prev) => ({ ...prev, [doc.id]: e.target.value }))
                              }
                              placeholder="Admin remark (required for replacement / rejection)…"
                              className="h-8 min-w-[200px] flex-1 rounded-lg border border-[var(--bjork-border)] bg-[var(--bjork-surface)] px-2.5 text-xs text-[color:var(--bjork-text)] placeholder:text-[color:var(--bjork-text-subtle)] outline-none focus:border-[var(--bjork-accent)]"
                            />
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleReviewDoc(doc.id, 'VERIFIED')}
                              className="inline-flex h-8 items-center gap-1 rounded-lg bg-emerald-700 px-3 text-[11px] font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                            >
                              <CheckCircle2 className="h-3 w-3" />
                              <span>Verify</span>
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleReviewDoc(doc.id, 'REPLACEMENT_REQUIRED')}
                              className="inline-flex h-8 items-center gap-1 rounded-lg bg-amber-600 px-3 text-[11px] font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                            >
                              <AlertTriangle className="h-3 w-3" />
                              <span>Request Replacement</span>
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleReviewDoc(doc.id, 'REJECTED')}
                              className="inline-flex h-8 items-center gap-1 rounded-lg bg-rose-700 px-3 text-[11px] font-semibold text-white hover:bg-rose-800 disabled:opacity-50"
                            >
                              <XCircle className="h-3 w-3" />
                              <span>Reject</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {previousDocs.length > 0 && (
                  <details className="rounded-xl border border-[var(--bjork-border)] bg-[var(--bjork-surface-muted)] px-3.5 py-2 text-xs">
                    <summary className="cursor-pointer font-semibold text-[color:var(--bjork-text-medium)]">
                      Replaced / Historical Document Versions ({previousDocs.length})
                    </summary>
                    <ul className="mt-2 space-y-1 text-[11px] text-[color:var(--bjork-text-muted)]">
                      {previousDocs.map((h) => (
                        <li key={h.id} className="flex flex-wrap justify-between gap-2">
                          <span>
                            {DOC_LABELS[h.documentType]} v{h.version} · {h.fileName} ({h.status})
                          </span>
                          {h.adminRemark && <span>Remark: {h.adminRemark}</span>}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </div>

              {/* FINAL APPLICATION DECISION PANEL */}
              <div className="space-y-3 rounded-xl border border-[var(--bjork-border)] bg-[var(--bjork-surface-muted)] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-[color:var(--bjork-text)]">
                    Final Application Decision
                  </h3>
                  <div className="flex flex-wrap gap-1.5 text-[11px]">
                    <span
                      className={`rounded-full px-2.5 py-0.5 font-semibold ${
                        detail.approvalReadiness.hasVerifiedLlb
                          ? 'bg-[var(--blk-success-soft)] text-[color:var(--blk-success)]'
                          : 'bg-[var(--blk-warning-soft)] text-[color:var(--blk-warning)]'
                      }`}
                    >
                      LL.B. PDF: {detail.approvalReadiness.hasVerifiedLlb ? 'Verified' : 'Pending'}
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 font-semibold ${
                        detail.approvalReadiness.hasVerifiedBar
                          ? 'bg-[var(--blk-success-soft)] text-[color:var(--blk-success)]'
                          : 'bg-[var(--blk-warning-soft)] text-[color:var(--blk-warning)]'
                      }`}
                    >
                      Bar Council PDF:{' '}
                      {detail.approvalReadiness.hasVerifiedBar ? 'Verified' : 'Pending'}
                    </span>
                  </div>
                </div>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[color:var(--bjork-text-medium)]">
                    Mandatory Decision / Audit Reason (min 6 chars)
                  </span>
                  <textarea
                    rows={2}
                    value={decisionReason}
                    onChange={(e) => setDecisionReason(e.target.value)}
                    placeholder="Record verification check details, authority source, or reason for rejection/request…"
                    className="w-full rounded-xl border border-[var(--bjork-border)] bg-[var(--bjork-surface)] p-2.5 text-xs text-[color:var(--bjork-text)] placeholder:text-[color:var(--bjork-text-subtle)] outline-none focus:border-[var(--bjork-accent)]"
                  />
                </label>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={
                      busyAction ||
                      decisionReason.trim().length < 6 ||
                      !detail.approvalReadiness.canApprove
                    }
                    onClick={() => setConfirmApproveOpen(true)}
                    title={
                      !detail.approvalReadiness.canApprove
                        ? 'Verify required LL.B. and State Bar Council PDFs first'
                        : 'Approve application and activate public directory listing'
                    }
                    className="inline-flex items-center gap-1.5 rounded-full bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-40"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    <span>Approve &amp; Activate Public Listing</span>
                  </button>

                  <button
                    type="button"
                    disabled={busyAction || decisionReason.trim().length < 6}
                    onClick={() =>
                      void handleFinalDecision('ADDITIONAL_INFORMATION_REQUIRED')
                    }
                    className="inline-flex items-center gap-1.5 rounded-full bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-40"
                  >
                    <Clock className="h-3.5 w-3.5" />
                    <span>Request Additional Documents</span>
                  </button>

                  <button
                    type="button"
                    disabled={busyAction || decisionReason.trim().length < 6}
                    onClick={() => void handleFinalDecision('REJECTED')}
                    className="inline-flex items-center gap-1.5 rounded-full bg-rose-700 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-800 disabled:opacity-40"
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    <span>Reject Application</span>
                  </button>
                </div>
              </div>

              {/* AUDIT & APPLICATION HISTORY */}
              <div className="grid gap-3 md:grid-cols-2">
                <div className="rounded-xl border border-[var(--bjork-border)] p-3.5 text-xs">
                  <p className="mb-2 flex items-center gap-1.5 font-semibold text-[color:var(--bjork-text)]">
                    <ClipboardList className="h-3.5 w-3.5 text-[color:var(--blk-accent-ink)]" />
                    <span>Submission History ({detail.applicationHistory.length})</span>
                  </p>
                  <ul className="space-y-1.5 text-[11px] text-[color:var(--bjork-text-muted)]">
                    {detail.applicationHistory.map((h) => (
                      <li key={h.id} className="rounded-lg bg-[var(--bjork-surface-muted)] px-2.5 py-1.5">
                        <span className="font-semibold text-[color:var(--bjork-text)]">
                          #{h.submissionNumber} · {h.status}
                        </span>{' '}
                        · {new Date(h.createdAt).toLocaleDateString()}
                        {h.decisionReason && <p className="mt-0.5">Note: {h.decisionReason}</p>}
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-xl border border-[var(--bjork-border)] p-3.5 text-xs">
                  <p className="mb-2 flex items-center gap-1.5 font-semibold text-[color:var(--bjork-text)]">
                    <ShieldCheck className="h-3.5 w-3.5 text-[color:var(--blk-accent-ink)]" />
                    <span>Applicant Audit Trail ({detail.auditHistory.length})</span>
                  </p>
                  <ul className="max-h-44 space-y-1 overflow-y-auto text-[11px] text-[color:var(--bjork-text-muted)]">
                    {detail.auditHistory.map((log) => (
                      <li key={log.id} className="rounded-lg bg-[var(--bjork-surface-muted)] px-2.5 py-1.5">
                        <span className="font-mono font-semibold text-[color:var(--bjork-text)]">{log.action}</span>{' '}
                        ({log.actorRoleSnapshot}) · {new Date(log.createdAt).toLocaleString()}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* FINAL APPROVAL CONFIRMATION DIALOG */}
      {confirmApproveOpen && detail && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Final Advocate Approval"
          className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-md space-y-4 rounded-2xl border border-[var(--bjork-border)] bg-[var(--bjork-surface)] p-6 shadow-2xl">
            <div className="flex items-start gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[var(--blk-success-soft)] text-[color:var(--blk-success)]">
                <ShieldCheck className="h-5 w-5" />
              </span>
              <div>
                <h3 className="text-base font-semibold text-[color:var(--bjork-text)]">
                  Confirm Advocate Approval
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-[color:var(--bjork-text-muted)]">
                  You are approving <strong className="text-[color:var(--bjork-text)]">{detail.personal.publicDisplayName}</strong> (
                  <code>{detail.barCouncil.enrollmentDisplayMask}</code>). Their verified public
                  profile will immediately become discoverable in the User Advocates directory.
                </p>
              </div>
            </div>

            <div className="rounded-xl bg-[var(--bjork-surface-muted)] p-3 text-xs text-[color:var(--bjork-text-medium)] space-y-1">
              <p>
                <strong className="text-[color:var(--bjork-text)]">Audit Reason:</strong>{' '}
                {decisionReason.trim()}
              </p>
              <p>
                <strong className="text-[color:var(--bjork-text)]">Mandatory PDFs Verified:</strong>{' '}
                LL.B. Credential &amp; State Bar Council Enrollment Certificate
              </p>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={busyAction}
                onClick={() => setConfirmApproveOpen(false)}
                className="rounded-full border border-[var(--bjork-border)] bg-[var(--bjork-surface)] px-4 py-2 text-xs font-semibold text-[color:var(--bjork-text)] hover:bg-[var(--bjork-surface-hover)]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyAction}
                onClick={() => void handleFinalDecision('VERIFIED_FOR_PLATFORM_PROFILE')}
                className="inline-flex items-center gap-1.5 rounded-full bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>{busyAction ? 'Approving…' : 'Confirm Approval'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
