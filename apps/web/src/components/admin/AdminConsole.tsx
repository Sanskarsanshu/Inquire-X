'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { adminApi, authApi, type AuthUser } from '@/lib/api';
import {
  BookOpen,
  CheckCircle2,
  ClipboardList,
  Database,
  Flag,
  LayoutDashboard,
  Lock,
  LogOut,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  XCircle,
} from 'lucide-react';

type AdminTab = 'overview' | 'verifications' | 'knowledge' | 'flags' | 'audit';

type VerificationStatus =
  | 'SUBMITTED'
  | 'UNDER_REVIEW'
  | 'ADDITIONAL_INFORMATION_REQUIRED'
  | 'VERIFIED_FOR_PLATFORM_PROFILE'
  | 'REJECTED';

interface VerificationApp {
  id: string;
  applicantName: string;
  stateBarCouncil: string;
  enrollmentRef: string;
  submittedAt: string;
  status: VerificationStatus;
  checklistVerified: boolean;
}

interface AuditEntry {
  id: string;
  timestamp: string;
  actor: string;
  action: string;
  target: string;
  outcome: 'SUCCESS' | 'DENIED';
  reason: string;
}

const INITIAL_APPS: VerificationApp[] = [
  {
    id: 'ver-demo-01',
    applicantName: 'Adv. Meera Nair (Demo)',
    stateBarCouncil: 'Karnataka State Bar Council',
    enrollmentRef: 'KAR/DEMO/2019/001',
    submittedAt: '2026-12-20 09:15 IST',
    status: 'UNDER_REVIEW',
    checklistVerified: true,
  },
  {
    id: 'ver-demo-02',
    applicantName: 'Adv. Rohan Kulkarni (Demo)',
    stateBarCouncil: 'Bar Council of Maharashtra & Goa',
    enrollmentRef: 'MAH/DEMO/2021/042',
    submittedAt: '2026-12-19 16:40 IST',
    status: 'SUBMITTED',
    checklistVerified: false,
  },
];

const LEGAL_SOURCES = [
  {
    id: 'src-1',
    title: 'Bharatiya Nyaya Sanhita, 2023 (Target Corpus Entry)',
    authority: 'Parliament of India · India Code',
    published: '2023-12-25',
    commenced: '2024-07-01',
    version: 'v1.0-planned',
    status: 'STAGED',
  },
  {
    id: 'src-2',
    title: 'Consumer Protection Act, 2019 (Target Corpus Entry)',
    authority: 'Parliament of India · India Code',
    published: '2019-08-09',
    commenced: '2020-07-20',
    version: 'v1.0-planned',
    status: 'STAGED',
  },
  {
    id: 'src-3',
    title: 'Digital Personal Data Protection Act, 2023 (Target Corpus Entry)',
    authority: 'MeitY · India Code',
    published: '2023-08-11',
    commenced: 'Phased Commencement',
    version: 'v1.0-planned',
    status: 'STAGED',
  },
];

const INITIAL_FLAGS = [
  {
    key: 'PUBLIC_ADVOCATE_DIRECTORY_ENABLED',
    enabled: false,
    note: 'Gated pending Indian legal review under BCI Rule 36.',
  },
  {
    key: 'ADVOCATE_PUBLIC_PROFILES_ENABLED',
    enabled: false,
    note: 'Gated pending BCI website/directory compliance confirmation.',
  },
  {
    key: 'ADVOCATE_RATINGS_ENABLED',
    enabled: false,
    note: 'Disabled until public review moderation & legal policy approved.',
  },
  {
    key: 'CONSULTATION_BOOKING_ENABLED',
    enabled: false,
    note: 'Requires transactional slot locking + BCI compliance approval.',
  },
  {
    key: 'ONLINE_PAYMENTS_ENABLED',
    enabled: false,
    note: 'Requires Razorpay verification + legal/tax model sign-off.',
  },
  {
    key: 'VIDEO_CONSULTATIONS_ENABLED',
    enabled: false,
    note: 'Requires LiveKit credentials + consultation booking approval.',
  },
  {
    key: 'DEMO_VERIFICATION_MODE',
    enabled: true,
    note: 'Active for local development; visibly labels demo records.',
  },
];

const INITIAL_AUDIT: AuditEntry[] = [
  {
    id: 'aud-1',
    timestamp: '2026-12-20 10:02 IST',
    actor: 'admin.demo (SUPER_ADMIN · MFA)',
    action: 'VERIFICATION_ASSIGNED',
    target: 'ver-demo-01',
    outcome: 'SUCCESS',
    reason: 'Assigned for authority enrollment check.',
  },
  {
    id: 'aud-2',
    timestamp: '2026-12-20 09:45 IST',
    actor: 'admin.verification',
    action: 'MATTER_DOCUMENT_READ',
    target: 'PX-DEMO-101',
    outcome: 'DENIED',
    reason: 'Routine admin access to private client matters is blocked by default.',
  },
];

const ADMIN_NAV: { id: AdminTab; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'verifications', label: 'Verification Queue', icon: UserCheck },
  { id: 'knowledge', label: 'Legal Knowledge Base', icon: BookOpen },
  { id: 'flags', label: 'Feature Flags', icon: Flag },
  { id: 'audit', label: 'Audit Logs', icon: ClipboardList },
];

export function AdminConsole({ authUser }: { authUser?: AuthUser }) {
  const router = useRouter();
  const [tab, setTab] = useState<AdminTab>('overview');
  const [apps, setApps] = useState<VerificationApp[]>(INITIAL_APPS);
  const [selectedAppId, setSelectedAppId] = useState<string | null>(INITIAL_APPS[0].id);
  const [decisionReason, setDecisionReason] = useState('');
  const [flags, setFlags] = useState(INITIAL_FLAGS);
  const [auditLogs, setAuditLogs] = useState<AuditEntry[]>(INITIAL_AUDIT);
  const [liveDataLoaded, setLiveDataLoaded] = useState(false);
  const [savingDecision, setSavingDecision] = useState(false);
  const [togglingFlagKey, setTogglingFlagKey] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  const loadLiveAdminData = async () => {
    const [liveLogs, liveFlags, liveApps] = await Promise.all([
      adminApi.auditLogs(),
      adminApi.featureFlags(),
      adminApi.verifications(),
    ]);
    if (liveLogs.length > 0) {
      setAuditLogs(
        liveLogs.map((l) => ({
          id: l.id,
          timestamp: new Date(l.createdAt).toLocaleString(),
          actor: `${l.actorRoleSnapshot}${l.actorUserId ? ` (${l.actorUserId.slice(0, 8)})` : ''}`,
          action: l.action,
          target: `${l.resourceType}${l.resourceId ? ` · ${l.resourceId.slice(0, 12)}` : ''}`,
          outcome: l.outcome === 'DENIED' ? 'DENIED' : 'SUCCESS',
          reason: l.reasonCode || 'Recorded by server audit log',
        })),
      );
    }
    if (liveFlags.length > 0) {
      setFlags(
        liveFlags.map((f) => ({
          key: f.key,
          enabled: f.enabled,
          note: f.description,
        })),
      );
    }
    if (liveApps.length > 0) {
      setApps(
        liveApps.map((a) => ({
          id: a.id,
          applicantName: a.applicantName,
          stateBarCouncil: a.stateBarCouncil,
          enrollmentRef: a.enrollmentRef,
          submittedAt: new Date(a.submittedAt).toLocaleString(),
          status: a.status,
          checklistVerified: a.status === 'VERIFIED_FOR_PLATFORM_PROFILE',
        })),
      );
      setSelectedAppId((prev) =>
        prev && liveApps.some((a) => a.id === prev) ? prev : liveApps[0].id,
      );
    }
    setLiveDataLoaded(true);
  };

  useEffect(() => {
    if (!authUser) return;
    let active = true;
    loadLiveAdminData().catch(() => {
      if (active) setLiveDataLoaded(false);
    });
    return () => {
      active = false;
    };
  }, [authUser]);

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await authApi.logout();
    } catch {
      // Ignore already-expired session
    } finally {
      router.replace('/admin/login');
    }
  };

  const selectedApp = apps.find((a) => a.id === selectedAppId) ?? null;

  const appendAudit = (action: string, target: string, reason: string) => {
    setAuditLogs((prev) => [
      {
        id: `aud-${Date.now()}`,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + ' IST',
        actor: 'admin.demo (MFA Verified)',
        action,
        target,
        outcome: 'SUCCESS',
        reason,
      },
      ...prev,
    ]);
  };

  const handleDecision = async (
    appId: string,
    nextStatus: VerificationStatus,
    actionLabel: string,
  ) => {
    const reason = decisionReason.trim();
    if (reason.length < 6 || savingDecision) {
      return;
    }
    if (authUser && liveDataLoaded && nextStatus !== 'SUBMITTED') {
      setSavingDecision(true);
      try {
        await adminApi.decideVerification(appId, nextStatus, reason);
        await loadLiveAdminData();
        setDecisionReason('');
      } finally {
        setSavingDecision(false);
      }
      return;
    }
    setApps((prev) =>
      prev.map((a) => (a.id === appId ? { ...a, status: nextStatus } : a)),
    );
    appendAudit(actionLabel, appId, reason);
    setDecisionReason('');
  };

  const toggleFlag = async (key: string) => {
    const target = flags.find((f) => f.key === key);
    if (!target || togglingFlagKey) return;
    const nextVal = !target.enabled;
    if (authUser && liveDataLoaded) {
      setTogglingFlagKey(key);
      try {
        await adminApi.updateFeatureFlag(
          key,
          nextVal,
          `Admin console toggled ${key} to ${String(nextVal)}`,
        );
        await loadLiveAdminData();
      } finally {
        setTogglingFlagKey(null);
      }
      return;
    }
    setFlags((prev) =>
      prev.map((f) => (f.key === key ? { ...f, enabled: nextVal } : f)),
    );
    appendAudit(
      'FEATURE_FLAG_UPDATED',
      key,
      `Preview flag toggled to ${String(nextVal)} (local state only).`,
    );
  };

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-[#f7f8fa] text-[#17212f]">
      {/* ADMIN SIDEBAR */}
      <aside className="flex flex-col bg-[#101c2c] text-[#f7f8fa] lg:w-64 lg:shrink-0 border-b lg:border-b-0 lg:border-r border-[#1f3149]">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <Link href="/" className="inline-flex items-center gap-2.5">
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-[#c7a66a] text-[#101c2c]">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <p className="text-sm font-semibold tracking-tight">Inquire-X</p>
              <p className="text-[11px] text-[#c7a66a]">Admin Governance</p>
            </div>
          </Link>
        </div>

        <nav
          aria-label="Admin console navigation"
          className="flex gap-1 overflow-x-auto px-3 py-3 lg:flex-1 lg:flex-col lg:overflow-visible"
        >
          {ADMIN_NAV.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`flex shrink-0 items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-left text-xs font-medium transition-colors ${
                  active
                    ? 'bg-[#315b91] text-white'
                    : 'text-slate-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="hidden lg:block border-t border-white/10 p-4 space-y-3">
          <div className="rounded-xl bg-[#17263a] p-3 text-[11px] text-slate-300 space-y-1">
            <p className="font-semibold text-[#e8d5b0] truncate">
              {authUser?.displayName || 'Scoped Admin Operator'}
            </p>
            {authUser?.email && <p className="text-slate-400 truncate">{authUser.email}</p>}
            <p className="text-slate-400">
              {authUser?.mfaEnabled ? 'MFA Verified · ' : ''}
              {authUser?.permissions.length
                ? `${authUser.permissions.length} scoped permissions`
                : 'advocate.verification.* · audit.view'}
            </p>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            disabled={signingOut}
            className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs text-slate-300 hover:bg-white/10 hover:text-white"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            <span>{signingOut ? 'Signing out…' : 'Sign Out'}</span>
          </button>
        </div>
      </aside>

      {/* MAIN ADMIN CONTENT */}
      <main className="flex-1 min-w-0 p-5 sm:p-8 space-y-6">
        {/* Privacy & Scope Banner */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#315b91]/30 bg-[#315b91]/5 px-4 py-3 text-xs">
          <div className="flex items-center gap-2">
            <Lock className="h-4 w-4 text-[#315b91] shrink-0" aria-hidden="true" />
            <span>
              <strong>
                {liveDataLoaded ? 'LIVE GOVERNANCE CONSOLE (NEON POSTGRESQL):' : 'GOVERNANCE CONSOLE:'}
              </strong>{' '}
              Admins have <strong>no routine access</strong> to confidential client matters, private
              chats, or private matter RAG. All actions write to append-only audit logs.
            </span>
          </div>
        </div>

        {/* OVERVIEW */}
        {tab === 'overview' && (
          <div className="space-y-6">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">Operations Overview</h1>
              <p className="mt-1 text-sm text-slate-600">
                Real-time PostgreSQL metrics connect in Phase 1–3; cards below display seeded demo
                records.
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {[
                {
                  label: 'Pending Verifications',
                  value: String(
                    apps.filter(
                      (a) => a.status === 'SUBMITTED' || a.status === 'UNDER_REVIEW',
                    ).length,
                  ),
                  sub: 'Demo queue',
                },
                { label: 'Staged Legal Sources', value: String(LEGAL_SOURCES.length), sub: 'Awaiting Phase 3 ingestion' },
                {
                  label: 'Gated Flags Off',
                  value: `${flags.filter((f) => !f.enabled).length}/${flags.length}`,
                  sub: 'BCI Rule 36 protected',
                },
                { label: 'Audit Events', value: String(auditLogs.length), sub: 'Append-only log' },
              ].map((k) => (
                <div key={k.label} className="rounded-2xl border border-slate-200 bg-white p-5">
                  <p className="text-xs font-medium text-slate-500">{k.label}</p>
                  <p className="mt-2 text-2xl font-semibold">{k.value}</p>
                  <p className="mt-1 text-xs text-slate-500">{k.sub}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* VERIFICATION QUEUE */}
        {tab === 'verifications' && (
          <div className="space-y-5">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">Advocate Verification Queue</h1>
              <p className="mt-1 text-sm text-slate-600">
                Record independent authority checks and approve/reject with mandatory reason. Every
                decision creates an audit log entry.
              </p>
            </div>

            <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
              <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="py-3 pl-5 pr-3 font-semibold">Applicant</th>
                      <th className="px-3 py-3 font-semibold">State Bar Council</th>
                      <th className="py-3 pl-3 pr-5 font-semibold">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {apps.map((app) => (
                      <tr
                        key={app.id}
                        onClick={() => setSelectedAppId(app.id)}
                        className={`cursor-pointer hover:bg-slate-50 ${
                          selectedApp?.id === app.id ? 'bg-[#315b91]/5' : ''
                        }`}
                      >
                        <td className="py-3.5 pl-5 pr-3">
                          <p className="font-semibold text-sm">{app.applicantName}</p>
                          <p className="font-mono text-[11px] text-slate-500">
                            {app.enrollmentRef}
                          </p>
                        </td>
                        <td className="px-3 py-3.5 text-slate-600">{app.stateBarCouncil}</td>
                        <td className="py-3.5 pl-3 pr-5">
                          <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-0.5 font-semibold text-slate-800">
                            {app.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Decision Panel */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
                {selectedApp ? (
                  <>
                    <div>
                      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                        Review Application · {selectedApp.id}
                      </p>
                      <h2 className="mt-1 text-base font-semibold">{selectedApp.applicantName}</h2>
                      <p className="text-xs text-slate-600 mt-0.5">
                        {selectedApp.stateBarCouncil} · {selectedApp.enrollmentRef}
                      </p>
                    </div>

                    <div className="rounded-xl bg-slate-50 p-3 text-xs space-y-1">
                      <p>
                        <strong>Current Status:</strong> {selectedApp.status}
                      </p>
                      <p>
                        <strong>Submitted:</strong> {selectedApp.submittedAt}
                      </p>
                      <p className="text-slate-500">
                        Private evidence files are served only via short-lived signed URLs after
                        permission checks.
                      </p>
                    </div>

                    <label className="block space-y-1.5">
                      <span className="text-xs font-semibold">
                        Mandatory Decision / Audit Reason (min 6 chars)
                      </span>
                      <textarea
                        rows={3}
                        value={decisionReason}
                        onChange={(e) => setDecisionReason(e.target.value)}
                        placeholder="Record authority source checked and rationale…"
                        className="w-full rounded-xl border border-slate-300 p-3 text-xs"
                      />
                    </label>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={decisionReason.trim().length < 6}
                        onClick={() =>
                          handleDecision(
                            selectedApp.id,
                            'VERIFIED_FOR_PLATFORM_PROFILE',
                            'ADVOCATE_VERIFICATION_APPROVED',
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-full bg-emerald-700 px-4 py-2 text-xs font-semibold text-white disabled:opacity-40"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Approve (Demo)</span>
                      </button>
                      <button
                        type="button"
                        disabled={decisionReason.trim().length < 6}
                        onClick={() =>
                          handleDecision(
                            selectedApp.id,
                            'ADDITIONAL_INFORMATION_REQUIRED',
                            'ADVOCATE_INFO_REQUESTED',
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-full bg-amber-600 px-4 py-2 text-xs font-semibold text-white disabled:opacity-40"
                      >
                        <span>Request Info</span>
                      </button>
                      <button
                        type="button"
                        disabled={decisionReason.trim().length < 6}
                        onClick={() =>
                          handleDecision(
                            selectedApp.id,
                            'REJECTED',
                            'ADVOCATE_VERIFICATION_REJECTED',
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-full bg-rose-700 px-4 py-2 text-xs font-semibold text-white disabled:opacity-40"
                      >
                        <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Reject</span>
                      </button>
                    </div>
                  </>
                ) : (
                  <p className="text-xs text-slate-500">Select an application to review.</p>
                )}
              </div>
            </div>
          </div>
        )}

        {/* LEGAL KNOWLEDGE BASE */}
        {tab === 'knowledge' && (
          <div className="space-y-5">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">
                Public Legal Knowledge Base
              </h1>
              <p className="mt-1 text-sm text-slate-600">
                Track official provenance, publication dates, and commencement dates separately.
                Never infer current applicability from upload order.
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-3 pl-5 pr-3 font-semibold">Official Source</th>
                    <th className="px-3 py-3 font-semibold">Publication Date</th>
                    <th className="px-3 py-3 font-semibold">Commencement</th>
                    <th className="px-3 py-3 font-semibold">Version</th>
                    <th className="py-3 pl-3 pr-5 font-semibold">Ingestion State</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {LEGAL_SOURCES.map((s) => (
                    <tr key={s.id}>
                      <td className="py-3.5 pl-5 pr-3">
                        <p className="font-semibold text-sm flex items-center gap-2">
                          <Database className="h-3.5 w-3.5 text-[#315b91]" aria-hidden="true" />
                          <span>{s.title}</span>
                        </p>
                        <p className="text-slate-500 mt-0.5">{s.authority}</p>
                      </td>
                      <td className="px-3 py-3.5 font-mono">{s.published}</td>
                      <td className="px-3 py-3.5 font-mono">{s.commenced}</td>
                      <td className="px-3 py-3.5 font-mono">{s.version}</td>
                      <td className="py-3.5 pl-3 pr-5">
                        <span className="rounded-full bg-amber-100 px-2.5 py-0.5 font-semibold text-amber-900">
                          {s.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* FEATURE FLAGS */}
        {tab === 'flags' && (
          <div className="space-y-5 max-w-4xl">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">
                Server-Enforced Feature Flags
              </h1>
              <p className="mt-1 text-sm text-slate-600">
                Disabled capabilities reject API calls server-side—never rely solely on hidden UI.
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white divide-y divide-slate-200">
              {flags.map((f) => (
                <div key={f.key} className="flex flex-wrap items-center justify-between gap-4 p-4">
                  <div>
                    <p className="font-mono text-xs font-bold">{f.key}</p>
                    <p className="text-xs text-slate-600 mt-0.5">{f.note}</p>
                  </div>
                  <button
                    type="button"
                    disabled={togglingFlagKey === f.key}
                    onClick={() => void toggleFlag(f.key)}
                    className={`rounded-full px-4 py-1.5 text-xs font-semibold disabled:opacity-50 ${
                      f.enabled
                        ? 'bg-emerald-700 text-white'
                        : 'bg-slate-200 text-slate-700'
                    }`}
                  >
                    {togglingFlagKey === f.key
                      ? 'Saving…'
                      : f.enabled
                        ? liveDataLoaded
                          ? 'ENABLED (Live)'
                          : 'ENABLED (Demo)'
                        : 'DISABLED'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* AUDIT LOGS */}
        {tab === 'audit' && (
          <div className="space-y-5">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">Append-Only Audit Logs</h1>
              <p className="mt-1 text-sm text-slate-600">
                Captures actor, action, target, outcome, and rationale—never stores passwords,
                tokens, or private legal document contents.
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-3 pl-5 pr-3 font-semibold">Time</th>
                    <th className="px-3 py-3 font-semibold">Actor</th>
                    <th className="px-3 py-3 font-semibold">Action</th>
                    <th className="px-3 py-3 font-semibold">Target</th>
                    <th className="px-3 py-3 font-semibold">Outcome</th>
                    <th className="py-3 pl-3 pr-5 font-semibold">Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {auditLogs.map((log) => (
                    <tr key={log.id}>
                      <td className="py-3 pl-5 pr-3 font-mono whitespace-nowrap">
                        {log.timestamp}
                      </td>
                      <td className="px-3 py-3 font-medium">{log.actor}</td>
                      <td className="px-3 py-3 font-mono">{log.action}</td>
                      <td className="px-3 py-3 font-mono">{log.target}</td>
                      <td className="px-3 py-3">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-semibold ${
                            log.outcome === 'SUCCESS'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-rose-100 text-rose-800'
                          }`}
                        >
                          {log.outcome === 'DENIED' && <ShieldAlert className="h-3 w-3" />}
                          {log.outcome}
                        </span>
                      </td>
                      <td className="py-3 pl-3 pr-5 text-slate-600">{log.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
