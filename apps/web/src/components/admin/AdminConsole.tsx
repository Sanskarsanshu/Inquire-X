'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { MotionConfig } from 'motion/react';
import {
  Ban,
  Bell,
  BookOpen,
  CheckCircle2,
  ClipboardList,
  Download,
  Eye,
  EyeOff,
  FileSearch,
  Flag,
  KeyRound,
  LayoutDashboard,
  Loader2,
  Lock,
  LogOut,
  MailCheck,
  RefreshCw,
  RotateCcw,
  Scale,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  AppDashboardShell,
  type DashboardNavGroup,
  type DashboardNavItem,
} from '@/components/ui/app-dashboard-shell';
import {
  BjorkPalettePicker,
  type AppBlockTheme,
  type BjorkPalette,
} from '@/components/ui/app-dashboard-shell-utils/app-block-kit';
import { CorbelSwitch } from '@/components/ui/corbel-shell';
import { AccountSecurityPanel } from '@/components/auth/AccountSecurityPanel';
import { clearAuthGuardCache } from '@/components/auth/AuthGuard';
import { AdminVerificationQueue } from '@/components/admin/AdminVerificationQueue';
import { AdminOverviewAnalytics } from '@/components/admin/AdminOverviewAnalytics';
import { AdminApiUsageMonitor } from '@/components/admin/AdminApiUsageMonitor';
import { AdminAiProviderManagement } from '@/components/admin/AdminAiProviderManagement';
import { AdminKnowledgeBaseManager } from '@/components/admin/AdminKnowledgeBaseManager';
import {
  ApiClientError,
  adminApi,
  authApi,
  usersApi,
  type AdminApiUsageDashboard,
  type AdminAuditLog,
  type AdminFeatureFlag,
  type AdminManagedAdvocate,
  type AdminManagedUser,
  type AdminOverviewData,
  type AuthUser,
} from '@/lib/api';

type AdminView =
  | 'overview'
  | 'verifications'
  | 'knowledge-base'
  | 'advocates'
  | 'users'
  | 'api-usage'
  | 'flags'
  | 'audit'
  | 'appearance'
  | 'profile'
  | 'settings';

const ADMIN_VIEWS: readonly AdminView[] = [
  'overview',
  'verifications',
  'knowledge-base',
  'advocates',
  'users',
  'api-usage',
  'flags',
  'audit',
  'appearance',
  'profile',
  'settings',
];

const THEME_KEY = 'inquirex_theme';
const PALETTE_KEY = 'inquirex_palette';

function badgeTone(status: string): string {
  switch (status) {
    case 'ACTIVE':
    case 'VERIFIED_FOR_PLATFORM_PROFILE':
    case 'SUCCESS':
      return 'bg-[var(--blk-success-soft)] text-[color:var(--blk-success)]';
    case 'SUSPENDED':
    case 'REJECTED':
    case 'DENIED':
    case 'FAILURE':
    case 'DELETION_PENDING':
      return 'bg-[var(--blk-error-soft)] text-[color:var(--blk-error)]';
    case 'SUBMITTED':
    case 'RESUBMITTED':
    case 'UNDER_REVIEW':
    case 'ADDITIONAL_INFORMATION_REQUIRED':
    case 'PENDING_VERIFICATION':
    case 'PENDING_REVIEW':
    case 'HIDDEN':
      return 'bg-[var(--blk-warning-soft)] text-[color:var(--blk-warning)]';
    default:
      return 'bg-[var(--bjork-surface-active)] text-[color:var(--bjork-text-medium)]';
  }
}

function escapeCsvCell(v: string | null | undefined): string {
  const s = (v ?? '').replace(/"/g, '""');
  return `"${s}"`;
}

export function AdminConsole({ authUser }: { authUser?: AuthUser }) {
  const router = useRouter();

  const [view, setView] = useState<AdminView>('overview');
  const [theme, setTheme] = useState<AppBlockTheme>('light');
  const [palette, setPalette] = useState<BjorkPalette>('bjork');
  const [displayName, setDisplayName] = useState(authUser?.displayName || 'Platform Administrator');
  const [profileNameDraft, setProfileNameDraft] = useState(
    authUser?.displayName || 'Platform Administrator',
  );
  const [savingProfile, setSavingProfile] = useState(false);

  // Live backend state
  const [overview, setOverview] = useState<AdminOverviewData | null>(null);
  const [apiUsageSummary, setApiUsageSummary] = useState<AdminApiUsageDashboard | null>(null);
  const [kbPublishedCount, setKbPublishedCount] = useState<number | null>(null);
  const [users, setUsers] = useState<AdminManagedUser[]>([]);
  const [flags, setFlags] = useState<AdminFeatureFlag[]>([]);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLog[]>([]);
  const [loadingCore, setLoadingCore] = useState(true);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [loadingLogs, setLoadingLogs] = useState(false);

  // Filters & targeted jumps
  const [advQuery, setAdvQuery] = useState('');
  const [advFilter, setAdvFilter] = useState<'ALL' | 'LIVE' | 'HIDDEN' | 'PENDING' | 'SUSPENDED'>(
    'ALL',
  );
  const [focusedApplicationId, setFocusedApplicationId] = useState<string | null>(null);

  const [userQuery, setUserQuery] = useState('');
  const [userStatusFilter, setUserStatusFilter] = useState<string>('ALL');

  const [auditQuery, setAuditQuery] = useState('');
  const [auditOutcomeFilter, setAuditOutcomeFilter] = useState<'ALL' | 'SUCCESS' | 'DENIED' | 'FAILURE'>('ALL');
  const [auditRoleFilter, setAuditRoleFilter] = useState<'ALL' | 'ADMIN' | 'ADVOCATE' | 'USER'>('ALL');

  // Interactive modals & feedback
  const [togglingFlagKey, setTogglingFlagKey] = useState<string | null>(null);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [reasonModal, setReasonModal] = useState<
    | null
    | {
        kind: 'user-status';
        user: AdminManagedUser;
        nextStatus: 'ACTIVE' | 'SUSPENDED';
      }
    | {
        kind: 'advocate-status';
        advocate: AdminManagedAdvocate;
        action: 'SHOW' | 'HIDE' | 'SUSPEND' | 'RESTORE';
      }
  >(null);
  const [reasonDraft, setReasonDraft] = useState('');

  const [notifyModal, setNotifyModal] = useState<AdminManagedAdvocate | null>(null);
  const [notifyTitle, setNotifyTitle] = useState('');
  const [notifyBody, setNotifyBody] = useState('');
  const [notifyCategory, setNotifyCategory] = useState<'COMPLIANCE' | 'VERIFICATION' | 'PLATFORM'>(
    'COMPLIANCE',
  );

  const pushToast = useCallback((type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4200);
    return () => window.clearTimeout(t);
  }, [toast]);

  // Restore saved Bjork theme & palette (shared across User, Advocate, Admin)
  useEffect(() => {
    try {
      const savedTheme = window.localStorage.getItem(THEME_KEY);
      if (savedTheme === 'light' || savedTheme === 'dark') setTheme(savedTheme);
      const savedPalette = window.localStorage.getItem(PALETTE_KEY) as BjorkPalette | null;
      if (savedPalette && ['bjork', 'mono', 'pastel', 'ocean', 'sage'].includes(savedPalette)) {
        setPalette(savedPalette);
      }
    } catch {
      // ignore
    }
  }, []);

  // Sync URL hash <-> active view
  useEffect(() => {
    const syncFromHash = () => {
      const raw = window.location.hash.replace(/^#/, '') as AdminView;
      if (ADMIN_VIEWS.includes(raw)) setView(raw);
    };
    syncFromHash();
    window.addEventListener('hashchange', syncFromHash);
    return () => window.removeEventListener('hashchange', syncFromHash);
  }, []);

  const navigate = useCallback((next: AdminView) => {
    setView(next);
    if (typeof window !== 'undefined' && window.location.hash !== `#${next}`) {
      window.history.replaceState(null, '', `#${next}`);
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next: AppBlockTheme = prev === 'dark' ? 'light' : 'dark';
      try {
        window.localStorage.setItem(THEME_KEY, next);
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const selectPalette = useCallback((next: BjorkPalette) => {
    setPalette(next);
    try {
      window.localStorage.setItem(PALETTE_KEY, next);
    } catch {
      // ignore
    }
  }, []);

  const loadCore = useCallback(async () => {
    if (!authUser) return;
    setLoadingCore(true);
    try {
      const [ov, fl, logs, usage, kb] = await Promise.all([
        adminApi.overview(),
        adminApi.featureFlags(),
        adminApi.auditLogs({ limit: 120 }),
        adminApi.apiUsage('30d').catch(() => null),
        adminApi.knowledgeBaseList().catch(() => null),
      ]);
      setOverview(ov);
      setFlags(fl);
      setAuditLogs(logs);
      if (usage) setApiUsageSummary(usage);
      if (kb) setKbPublishedCount(kb.summary.publishedCount);
    } catch (err) {
      pushToast(
        'err',
        err instanceof ApiClientError ? err.message : 'Unable to load admin governance data.',
      );
    } finally {
      setLoadingCore(false);
    }
  }, [authUser, pushToast]);

  const loadUsers = useCallback(async () => {
    if (!authUser) return;
    setLoadingUsers(true);
    try {
      const list = await adminApi.users({
        q: userQuery.trim() || undefined,
        status: userStatusFilter,
      });
      setUsers(list);
    } catch (err) {
      pushToast(
        'err',
        err instanceof ApiClientError ? err.message : 'Unable to load citizen accounts.',
      );
    } finally {
      setLoadingUsers(false);
    }
  }, [authUser, pushToast, userQuery, userStatusFilter]);

  const loadFilteredLogs = useCallback(async () => {
    if (!authUser) return;
    setLoadingLogs(true);
    try {
      const logs = await adminApi.auditLogs({
        q: auditQuery.trim() || undefined,
        outcome: auditOutcomeFilter,
        role: auditRoleFilter,
        limit: 200,
      });
      setAuditLogs(logs);
    } catch (err) {
      pushToast(
        'err',
        err instanceof ApiClientError ? err.message : 'Unable to load audit logs.',
      );
    } finally {
      setLoadingLogs(false);
    }
  }, [auditOutcomeFilter, auditQuery, auditRoleFilter, authUser, pushToast]);

  useEffect(() => {
    void loadCore();
  }, [loadCore]);

  useEffect(() => {
    if (view !== 'users') return;
    const t = window.setTimeout(() => void loadUsers(), 160);
    return () => window.clearTimeout(t);
  }, [view, loadUsers]);

  useEffect(() => {
    if (view !== 'audit') return;
    const t = window.setTimeout(() => void loadFilteredLogs(), 160);
    return () => window.clearTimeout(t);
  }, [view, loadFilteredLogs]);

  const handleSignOut = async () => {
    try {
      await authApi.logout();
    } catch {
      // ignore
    } finally {
      clearAuthGuardCache();
      router.replace('/admin/login');
    }
  };

  const handleToggleFlag = async (flag: AdminFeatureFlag) => {
    if (togglingFlagKey) return;
    setTogglingFlagKey(flag.key);
    try {
      const next = !flag.enabled;
      await adminApi.updateFeatureFlag(
        flag.key,
        next,
        `Admin console set ${flag.key} to ${String(next)}`,
      );
      pushToast('ok', `${flag.key} ${next ? 'enabled' : 'disabled'} and logged.`);
      await loadCore();
    } catch (err) {
      pushToast(
        'err',
        err instanceof ApiClientError ? err.message : 'Failed to update feature flag.',
      );
    } finally {
      setTogglingFlagKey(null);
    }
  };

  const handleConfirmReasonAction = async (e: FormEvent) => {
    e.preventDefault();
    if (!reasonModal) return;
    const reason = reasonDraft.trim();
    if (reason.length < 5) {
      pushToast('err', 'Please enter a brief audit reason (at least 5 characters).');
      return;
    }

    const key =
      reasonModal.kind === 'user-status' ? reasonModal.user.id : reasonModal.advocate.id;
    setBusyActionId(key);
    try {
      if (reasonModal.kind === 'user-status') {
        await adminApi.updateUserStatus(reasonModal.user.id, reasonModal.nextStatus, reason);
        pushToast(
          'ok',
          reasonModal.nextStatus === 'SUSPENDED'
            ? `${reasonModal.user.displayName} suspended and all active sessions revoked.`
            : `${reasonModal.user.displayName} restored to Active.`,
        );
        setReasonModal(null);
        setReasonDraft('');
        await Promise.all([loadUsers(), loadCore()]);
      } else {
        await adminApi.updateAdvocateStatus(reasonModal.advocate.id, reasonModal.action, reason);
        const verb =
          reasonModal.action === 'SHOW'
            ? 'published to the public directory'
            : reasonModal.action === 'HIDE'
              ? 'hidden from the public directory'
              : reasonModal.action === 'SUSPEND'
                ? 'suspended and signed out'
                : 'restored';
        pushToast('ok', `${reasonModal.advocate.publicDisplayName} ${verb}. Advocate notified.`);
        setReasonModal(null);
        setReasonDraft('');
        await loadCore();
      }
    } catch (err) {
      pushToast('err', err instanceof ApiClientError ? err.message : 'Governance action failed.');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleSendAdvocateNotice = async (e: FormEvent) => {
    e.preventDefault();
    if (!notifyModal) return;
    if (notifyTitle.trim().length < 3 || notifyBody.trim().length < 6) {
      pushToast('err', 'Enter both a subject (min 3 chars) and message (min 6 chars).');
      return;
    }
    setBusyActionId(notifyModal.id);
    try {
      await adminApi.notifyAdvocate(notifyModal.id, {
        title: notifyTitle.trim(),
        body: notifyBody.trim(),
        category: notifyCategory,
      });
      pushToast('ok', `Governance notice sent to ${notifyModal.publicDisplayName}.`);
      setNotifyModal(null);
      setNotifyTitle('');
      setNotifyBody('');
      await loadCore();
    } catch (err) {
      pushToast('err', err instanceof ApiClientError ? err.message : 'Could not send notice.');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleRevokeUserSessions = async (u: AdminManagedUser) => {
    setBusyActionId(u.id);
    try {
      const res = await adminApi.revokeUserSessions(u.id, 'Admin forced sign-out from console');
      pushToast(
        'ok',
        `Revoked ${res.revokedCount} active session${res.revokedCount === 1 ? '' : 's'} for ${u.displayName}.`,
      );
      await Promise.all([loadUsers(), loadCore()]);
    } catch (err) {
      pushToast('err', err instanceof ApiClientError ? err.message : 'Unable to revoke sessions.');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleVerifyUserEmail = async (u: AdminManagedUser) => {
    setBusyActionId(u.id);
    try {
      await adminApi.verifyUserEmail(u.id);
      pushToast('ok', `Marked ${u.email} as email-verified.`);
      await Promise.all([loadUsers(), loadCore()]);
    } catch (err) {
      pushToast('err', err instanceof ApiClientError ? err.message : 'Unable to verify email.');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleSaveAdminProfile = async (e: FormEvent) => {
    e.preventDefault();
    const clean = profileNameDraft.trim();
    if (clean.length < 2) {
      pushToast('err', 'Display name must be at least 2 characters.');
      return;
    }
    setSavingProfile(true);
    try {
      const updated = await usersApi.updateMe({ displayName: clean });
      setDisplayName(updated.displayName);
      setProfileNameDraft(updated.displayName);
      pushToast('ok', 'Administrator profile name updated.');
    } catch (err) {
      pushToast('err', err instanceof ApiClientError ? err.message : 'Unable to update profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleExportAuditCsv = () => {
    const header = ['Timestamp', 'Role', 'ActorId', 'Action', 'ResourceType', 'ResourceId', 'Outcome', 'Reason'];
    const rows = auditLogs.map((l) =>
      [
        escapeCsvCell(l.createdAt),
        escapeCsvCell(l.actorRoleSnapshot),
        escapeCsvCell(l.actorUserId ?? ''),
        escapeCsvCell(l.action),
        escapeCsvCell(l.resourceType),
        escapeCsvCell(l.resourceId ?? ''),
        escapeCsvCell(l.outcome),
        escapeCsvCell(l.reasonCode ?? ''),
      ].join(','),
    );
    const csv = [header.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `inquire-x-audit-logs-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast('ok', `Exported ${auditLogs.length} audit events to CSV.`);
  };

  const filteredAdvocates = useMemo(() => {
    const list = overview?.advocates ?? [];
    const q = advQuery.trim().toLowerCase();
    return list.filter((a) => {
      if (advFilter === 'LIVE') {
        if (
          a.verificationStatus !== 'VERIFIED_FOR_PLATFORM_PROFILE' ||
          a.profileStatus !== 'ACTIVE'
        ) {
          return false;
        }
      } else if (advFilter === 'HIDDEN') {
        if (a.profileStatus !== 'HIDDEN') return false;
      } else if (advFilter === 'PENDING') {
        if (
          a.verificationStatus === 'VERIFIED_FOR_PLATFORM_PROFILE' ||
          a.verificationStatus === 'SUSPENDED'
        ) {
          return false;
        }
      } else if (advFilter === 'SUSPENDED') {
        if (a.profileStatus !== 'SUSPENDED' && a.accountStatus !== 'SUSPENDED') return false;
      }

      if (!q) return true;
      return (
        a.publicDisplayName.toLowerCase().includes(q) ||
        a.email.toLowerCase().includes(q) ||
        (a.officeCity ?? '').toLowerCase().includes(q) ||
        (a.stateBarCouncil ?? '').toLowerCase().includes(q)
      );
    });
  }, [advFilter, advQuery, overview?.advocates]);

  // Unified Bjork Sidebar Navigation (matches User & Advocate layout)
  const pinnedNav: DashboardNavItem[] = useMemo(
    () => [
      { id: 'overview', label: 'Operations Overview', icon: LayoutDashboard },
      {
        id: 'verifications',
        label: 'Verification Queue',
        icon: UserCheck,
        badge:
          overview && overview.counts.pendingVerifications > 0
            ? String(overview.counts.pendingVerifications)
            : undefined,
      },
    ],
    [kbPublishedCount, overview],
  );

  const navGroups: DashboardNavGroup[] = useMemo(
    () => [
      {
        label: 'Governance',
        items: [
          {
            id: 'knowledge-base',
            label: 'Knowledge Base',
            icon: BookOpen,
            badge: kbPublishedCount !== null ? String(kbPublishedCount) : undefined,
          },
          {
            id: 'advocates',
            label: 'Advocates',
            icon: Scale,
            badge: overview ? String(overview.counts.totalAdvocates) : undefined,
          },
          {
            id: 'users',
            label: 'Users',
            icon: Users,
            badge: overview ? String(overview.counts.totalUsers) : undefined,
          },
          {
            id: 'api-usage',
            label: 'API Keys & Usage',
            icon: KeyRound,
            badge: 'Live',
          },
          {
            id: 'flags',
            label: 'Feature Flags',
            icon: Flag,
            badge: overview
              ? `${overview.counts.enabledFlagsCount}/${overview.counts.totalFlagsCount}`
              : undefined,
          },
          {
            id: 'audit',
            label: 'Audit Logs',
            icon: ClipboardList,
          },
        ],
      },
    ],
    [kbPublishedCount, overview],
  );

  return (
    <MotionConfig reducedMotion="user">
      <AppDashboardShell
        workspace={{ name: 'Inquire-X', plan: 'Admin Governance' }}
        user={{
          name: displayName,
          email: authUser?.email || 'admin@inquire-x.in',
        }}
        pinnedNav={pinnedNav}
        nav={navGroups}
        activeId={view}
        onNavigate={(id) => {
          if (ADMIN_VIEWS.includes(id as AdminView)) {
            navigate(id as AdminView);
          }
        }}
        theme={theme}
        onToggleTheme={toggleTheme}
        palette={palette}
        onAccountClick={() => navigate('profile')}
        onOpenAppearance={() => navigate('appearance')}
        onOpenSettings={() => navigate('settings')}
        onSignOut={() => void handleSignOut()}
        headerRight={
          <div className="flex items-center gap-2">
            <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-[var(--bjork-border)] bg-[var(--bjork-surface-muted)] px-2.5 py-1 text-[11px] font-medium text-[color:var(--bjork-text-medium)]">
              <ShieldCheck className="h-3.5 w-3.5 text-[color:var(--blk-success)]" />
              <span>{authUser?.mfaEnabled ? 'MFA Active' : 'Admin Session'}</span>
            </span>
            <button
              type="button"
              onClick={() => {
                void loadCore();
                if (view === 'users') void loadUsers();
                if (view === 'audit') void loadFilteredLogs();
              }}
              aria-label="Refresh admin data"
              title="Refresh data"
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--bjork-border)] bg-[var(--bjork-surface)] text-[color:var(--bjork-text-medium)] transition-colors hover:bg-[var(--bjork-surface-hover)] hover:text-[color:var(--bjork-text)]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingCore ? 'animate-spin' : ''}`} />
            </button>
          </div>
        }
      >
        <div className="mx-auto w-full max-w-[1320px] px-4 py-6 sm:px-7">
          {/* Global Toast */}
          {toast && (
            <div
              role="status"
              className={`mb-5 flex items-center justify-between gap-3 rounded-2xl border px-4 py-2.5 text-xs font-medium shadow-[var(--bjork-shadow-soft)] ${
                toast.type === 'ok'
                  ? 'border-[var(--blk-success)]/30 bg-[var(--blk-success-soft)] text-[color:var(--blk-success)]'
                  : 'border-[var(--blk-error)]/30 bg-[var(--blk-error-soft)] text-[color:var(--blk-error)]'
              }`}
            >
              <span>{toast.text}</span>
              <button
                type="button"
                onClick={() => setToast(null)}
                aria-label="Dismiss message"
                className="opacity-70 hover:opacity-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* 1. OPERATIONS OVERVIEW */}
          {view === 'overview' && (
            <AdminOverviewAnalytics
              displayName={displayName}
              overview={overview}
              apiUsage={apiUsageSummary}
              recentLogs={auditLogs}
              onNavigate={(target) => navigate(target)}
              onInspectDossier={(appId) => {
                setFocusedApplicationId(appId);
                navigate('verifications');
              }}
            />
          )}

          {/* 2. ADVOCATE VERIFICATION QUEUE */}
          {view === 'verifications' && (
            <AdminVerificationQueue
              initialApplicationId={focusedApplicationId}
              onAuditRefresh={() => void loadCore()}
            />
          )}

          {/* 3. ADVOCATES GOVERNANCE */}
          {view === 'advocates' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[color:var(--bjork-text)]">
                    Advocates Governance ({filteredAdvocates.length})
                  </h1>
                  <p className="mt-1 text-[13px] text-[color:var(--bjork-text-muted)]">
                    Control public directory visibility, suspend or restore accounts, inspect
                    verification dossiers, or dispatch formal governance notices.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('verifications')}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[var(--bjork-text)] px-4 text-xs font-semibold text-[color:var(--bjork-inverted-text)] transition-opacity hover:opacity-90"
                >
                  <UserCheck className="h-3.5 w-3.5" />
                  <span>Open Verification Queue</span>
                </button>
              </div>

              {/* Filter Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--bjork-border)] bg-[var(--bjork-surface)] p-3.5 shadow-[var(--bjork-shadow-soft)]">
                <label className="relative min-w-[240px] flex-1 max-w-md">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[color:var(--bjork-text-subtle)]" />
                  <input
                    value={advQuery}
                    onChange={(e) => setAdvQuery(e.target.value)}
                    placeholder="Search advocate name, email, city, or Bar Council…"
                    className="h-9 w-full rounded-xl border border-[var(--bjork-border)] bg-[var(--bjork-surface-muted)] pl-9 pr-3 text-xs text-[color:var(--bjork-text)] placeholder:text-[color:var(--bjork-text-subtle)] outline-none focus:border-[var(--bjork-accent)]"
                  />
                </label>

                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      { id: 'ALL', label: 'All' },
                      { id: 'LIVE', label: 'Verified & Live' },
                      { id: 'HIDDEN', label: 'Hidden' },
                      { id: 'PENDING', label: 'Pending / Draft' },
                      { id: 'SUSPENDED', label: 'Suspended' },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setAdvFilter(f.id)}
                      className={`rounded-full px-3 py-1.5 text-[11px] font-medium transition-colors ${
                        advFilter === f.id
                          ? 'bg-[var(--bjork-text)] text-[color:var(--bjork-inverted-text)]'
                          : 'bg-[var(--bjork-surface-muted)] text-[color:var(--bjork-text-medium)] hover:bg-[var(--bjork-surface-hover)] hover:text-[color:var(--bjork-text)]'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Advocates Table */}
              <div className="overflow-x-auto rounded-2xl border border-[var(--bjork-border)] bg-[var(--bjork-surface)] shadow-[var(--bjork-shadow-soft)]">
                <table className="w-full min-w-[860px] text-left text-xs">
                  <thead className="border-b border-[var(--bjork-border)] bg-[var(--bjork-surface-muted)] text-[11px] uppercase tracking-wider text-[color:var(--bjork-text-muted)]">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Advocate</th>
                      <th className="px-4 py-3 font-semibold">Location &amp; Bar</th>
                      <th className="px-4 py-3 font-semibold">Verification &amp; Listing</th>
                      <th className="px-4 py-3 font-semibold">Activity (Metadata)</th>
                      <th className="px-4 py-3 text-right font-semibold">Governance Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--bjork-border)]">
                    {filteredAdvocates.length === 0 ? (
                      <tr>
                        <td
                          colSpan={5}
                          className="px-4 py-10 text-center text-xs text-[color:var(--bjork-text-muted)]"
                        >
                          No advocates match this filter.
                        </td>
                      </tr>
                    ) : (
                      filteredAdvocates.map((adv) => {
                        const isVerified =
                          adv.verificationStatus === 'VERIFIED_FOR_PLATFORM_PROFILE';
                        const isSuspended =
                          adv.profileStatus === 'SUSPENDED' || adv.accountStatus === 'SUSPENDED';
                        const isHidden = adv.profileStatus === 'HIDDEN';
                        const isBusy = busyActionId === adv.id;
                        return (
                          <tr
                            key={adv.id}
                            className="transition-colors hover:bg-[var(--bjork-surface-hover)]/60"
                          >
                            <td className="px-4 py-3.5 align-top">
                              <div className="flex items-center gap-1.5">
                                <p className="font-semibold text-[color:var(--bjork-text)]">
                                  {adv.publicDisplayName}
                                </p>
                                {adv.isDemoProfile && (
                                  <span className="rounded-full bg-[var(--bjork-surface-muted)] px-2 py-0.5 text-[9.5px] font-semibold text-[color:var(--bjork-text-muted)]">
                                    DEMO
                                  </span>
                                )}
                              </div>
                              <p className="mt-0.5 text-[11px] text-[color:var(--bjork-text-muted)]">
                                {adv.email}
                              </p>
                              {adv.enrollmentDisplayMask && (
                                <p className="mt-0.5 font-mono text-[10.5px] text-[color:var(--bjork-text-subtle)]">
                                  {adv.enrollmentDisplayMask}
                                </p>
                              )}
                            </td>

                            <td className="px-4 py-3.5 align-top text-[color:var(--bjork-text-medium)]">
                              <p>
                                {[adv.officeCity, adv.officeStateCode].filter(Boolean).join(', ') ||
                                  'Location pending'}
                              </p>
                              <p className="mt-0.5 text-[11px] text-[color:var(--bjork-text-muted)]">
                                {adv.stateBarCouncil || 'Bar council not set'}
                              </p>
                            </td>

                            <td className="px-4 py-3.5 align-top">
                              <div className="flex flex-wrap gap-1.5">
                                <span
                                  className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold ${badgeTone(adv.verificationStatus)}`}
                                >
                                  {adv.verificationStatus.replace(/_/g, ' ')}
                                </span>
                                <span
                                  className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold ${badgeTone(adv.profileStatus)}`}
                                >
                                  Listing: {adv.profileStatus}
                                </span>
                              </div>
                            </td>

                            <td className="px-4 py-3.5 align-top text-[11px] text-[color:var(--bjork-text-muted)]">
                              <p>
                                {adv.mattersCount} matters · {adv.conversationsCount} threads
                              </p>
                              <p className="mt-0.5">
                                {adv.documentsCount} verification PDFs
                              </p>
                            </td>

                            <td className="px-4 py-3.5 align-top">
                              <div className="flex flex-wrap justify-end gap-1.5">
                                {adv.latestApplicationId && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setFocusedApplicationId(adv.latestApplicationId);
                                      navigate('verifications');
                                    }}
                                    className="inline-flex h-7 items-center gap-1 rounded-lg border border-[var(--bjork-border)] bg-[var(--bjork-surface)] px-2.5 text-[11px] font-medium text-[color:var(--bjork-text)] hover:bg-[var(--bjork-surface-hover)]"
                                  >
                                    <FileSearch className="h-3 w-3" />
                                    <span>Dossier</span>
                                  </button>
                                )}

                                {isVerified && !isSuspended && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => {
                                      setReasonDraft('');
                                      setReasonModal({
                                        kind: 'advocate-status',
                                        advocate: adv,
                                        action: isHidden ? 'SHOW' : 'HIDE',
                                      });
                                    }}
                                    className="inline-flex h-7 items-center gap-1 rounded-lg border border-[var(--bjork-border)] bg-[var(--bjork-surface)] px-2.5 text-[11px] font-medium text-[color:var(--bjork-text)] hover:bg-[var(--bjork-surface-hover)] disabled:opacity-50"
                                  >
                                    {isHidden ? (
                                      <>
                                        <Eye className="h-3 w-3" />
                                        <span>Publish</span>
                                      </>
                                    ) : (
                                      <>
                                        <EyeOff className="h-3 w-3" />
                                        <span>Hide</span>
                                      </>
                                    )}
                                  </button>
                                )}

                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => {
                                    setNotifyTitle('');
                                    setNotifyBody('');
                                    setNotifyCategory('COMPLIANCE');
                                    setNotifyModal(adv);
                                  }}
                                  className="inline-flex h-7 items-center gap-1 rounded-lg border border-[var(--bjork-border)] bg-[var(--bjork-surface)] px-2.5 text-[11px] font-medium text-[color:var(--bjork-text)] hover:bg-[var(--bjork-surface-hover)] disabled:opacity-50"
                                >
                                  <Bell className="h-3 w-3" />
                                  <span>Notice</span>
                                </button>

                                {isSuspended ? (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => {
                                      setReasonDraft('');
                                      setReasonModal({
                                        kind: 'advocate-status',
                                        advocate: adv,
                                        action: 'RESTORE',
                                      });
                                    }}
                                    className="inline-flex h-7 items-center gap-1 rounded-lg bg-emerald-700 px-2.5 text-[11px] font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                                  >
                                    <RotateCcw className="h-3 w-3" />
                                    <span>Restore</span>
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => {
                                      setReasonDraft('');
                                      setReasonModal({
                                        kind: 'advocate-status',
                                        advocate: adv,
                                        action: 'SUSPEND',
                                      });
                                    }}
                                    className="inline-flex h-7 items-center gap-1 rounded-lg bg-rose-700 px-2.5 text-[11px] font-semibold text-white hover:bg-rose-800 disabled:opacity-50"
                                  >
                                    <Ban className="h-3 w-3" />
                                    <span>Suspend</span>
                                  </button>
                                )}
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
          )}

          {/* 4. USER ACCOUNT GOVERNANCE */}
          {view === 'users' && (
            <div className="space-y-5">
              <div>
                <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[color:var(--bjork-text)]">
                  Citizen User Accounts ({users.length})
                </h1>
                <p className="mt-1 text-[13px] text-[color:var(--bjork-text-muted)]">
                  Manage citizen account status, email verification, and active sessions. Private
                  chats and uploaded vault documents remain strictly inaccessible to Admin.
                </p>
              </div>

              {/* Filter Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--bjork-border)] bg-[var(--bjork-surface)] p-3.5 shadow-[var(--bjork-shadow-soft)]">
                <label className="relative min-w-[240px] flex-1 max-w-md">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[color:var(--bjork-text-subtle)]" />
                  <input
                    value={userQuery}
                    onChange={(e) => setUserQuery(e.target.value)}
                    placeholder="Search user name or email…"
                    className="h-9 w-full rounded-xl border border-[var(--bjork-border)] bg-[var(--bjork-surface-muted)] pl-9 pr-3 text-xs text-[color:var(--bjork-text)] placeholder:text-[color:var(--bjork-text-subtle)] outline-none focus:border-[var(--bjork-accent)]"
                  />
                </label>

                <div className="flex flex-wrap gap-1.5">
                  {[
                    { id: 'ALL', label: 'All' },
                    { id: 'ACTIVE', label: 'Active' },
                    { id: 'PENDING_VERIFICATION', label: 'Pending Email' },
                    { id: 'SUSPENDED', label: 'Suspended' },
                    { id: 'DEACTIVATED', label: 'Deactivated' },
                  ].map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setUserStatusFilter(f.id)}
                      className={`rounded-full px-3 py-1.5 text-[11px] font-medium transition-colors ${
                        userStatusFilter === f.id
                          ? 'bg-[var(--bjork-text)] text-[color:var(--bjork-inverted-text)]'
                          : 'bg-[var(--bjork-surface-muted)] text-[color:var(--bjork-text-medium)] hover:bg-[var(--bjork-surface-hover)] hover:text-[color:var(--bjork-text)]'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Users Table */}
              <div className="overflow-x-auto rounded-2xl border border-[var(--bjork-border)] bg-[var(--bjork-surface)] shadow-[var(--bjork-shadow-soft)]">
                <table className="w-full min-w-[820px] text-left text-xs">
                  <thead className="border-b border-[var(--bjork-border)] bg-[var(--bjork-surface-muted)] text-[11px] uppercase tracking-wider text-[color:var(--bjork-text-muted)]">
                    <tr>
                      <th className="px-4 py-3 font-semibold">User</th>
                      <th className="px-4 py-3 font-semibold">Status &amp; Email</th>
                      <th className="px-4 py-3 font-semibold">Safe Metadata</th>
                      <th className="px-4 py-3 font-semibold">Sessions &amp; Activity</th>
                      <th className="px-4 py-3 text-right font-semibold">Account Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--bjork-border)]">
                    {loadingUsers && users.length === 0 ? (
                      <tr>
                        <td
                          colSpan={5}
                          className="px-4 py-10 text-center text-xs text-[color:var(--bjork-text-muted)]"
                        >
                          <Loader2 className="mx-auto mb-1.5 h-4 w-4 animate-spin" />
                          Loading citizen accounts…
                        </td>
                      </tr>
                    ) : users.length === 0 ? (
                      <tr>
                        <td
                          colSpan={5}
                          className="px-4 py-10 text-center text-xs text-[color:var(--bjork-text-muted)]"
                        >
                          No citizen accounts match this filter.
                        </td>
                      </tr>
                    ) : (
                      users.map((u) => {
                        const isBusy = busyActionId === u.id;
                        const isDeleted = u.accountStatus === 'DELETION_PENDING';
                        return (
                          <tr
                            key={u.id}
                            className="transition-colors hover:bg-[var(--bjork-surface-hover)]/60"
                          >
                            <td className="px-4 py-3.5 align-top">
                              <p className="font-semibold text-[color:var(--bjork-text)]">
                                {u.displayName}
                              </p>
                              <p className="mt-0.5 text-[11px] text-[color:var(--bjork-text-muted)]">
                                {u.email}
                              </p>
                              <p className="mt-0.5 text-[10.5px] text-[color:var(--bjork-text-subtle)]">
                                {[u.city, u.stateCode].filter(Boolean).join(', ') || 'India'} ·{' '}
                                {u.preferredLanguage === 'hi' ? 'हिन्दी' : 'English'}
                              </p>
                            </td>

                            <td className="px-4 py-3.5 align-top">
                              <div className="flex flex-wrap gap-1.5">
                                <span
                                  className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold ${badgeTone(u.accountStatus)}`}
                                >
                                  {u.accountStatus.replace(/_/g, ' ')}
                                </span>
                                <span
                                  className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold ${
                                    u.emailVerified
                                      ? 'bg-[var(--blk-success-soft)] text-[color:var(--blk-success)]'
                                      : 'bg-[var(--blk-warning-soft)] text-[color:var(--blk-warning)]'
                                  }`}
                                >
                                  {u.emailVerified ? 'Email Verified' : 'Unverified'}
                                </span>
                              </div>
                            </td>

                            <td className="px-4 py-3.5 align-top text-[11px] text-[color:var(--bjork-text-muted)]">
                              <p>
                                {u.mattersCount} matters · {u.conversationsCount} threads
                              </p>
                              <p className="mt-0.5">{u.privateDocsCount} private vault docs</p>
                            </td>

                            <td className="px-4 py-3.5 align-top text-[11px] text-[color:var(--bjork-text-muted)]">
                              <p>{u.activeSessionsCount} active sessions</p>
                              <p className="mt-0.5">
                                Last login:{' '}
                                {u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleDateString() : '—'}
                              </p>
                            </td>

                            <td className="px-4 py-3.5 align-top">
                              {isDeleted ? (
                                <span className="block text-right text-[11px] text-[color:var(--bjork-text-subtle)]">
                                  Deleted (anonymized)
                                </span>
                              ) : (
                                <div className="flex flex-wrap justify-end gap-1.5">
                                  {!u.emailVerified && (
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => void handleVerifyUserEmail(u)}
                                      className="inline-flex h-7 items-center gap-1 rounded-lg border border-[var(--bjork-border)] bg-[var(--bjork-surface)] px-2.5 text-[11px] font-medium text-[color:var(--bjork-text)] hover:bg-[var(--bjork-surface-hover)] disabled:opacity-50"
                                    >
                                      <MailCheck className="h-3 w-3" />
                                      <span>Verify Email</span>
                                    </button>
                                  )}

                                  {u.activeSessionsCount > 0 && (
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => void handleRevokeUserSessions(u)}
                                      className="inline-flex h-7 items-center gap-1 rounded-lg border border-[var(--bjork-border)] bg-[var(--bjork-surface)] px-2.5 text-[11px] font-medium text-[color:var(--bjork-text)] hover:bg-[var(--bjork-surface-hover)] disabled:opacity-50"
                                    >
                                      <LogOut className="h-3 w-3" />
                                      <span>Sign Out</span>
                                    </button>
                                  )}

                                  {u.accountStatus === 'ACTIVE' ||
                                  u.accountStatus === 'PENDING_VERIFICATION' ? (
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => {
                                        setReasonDraft('');
                                        setReasonModal({
                                          kind: 'user-status',
                                          user: u,
                                          nextStatus: 'SUSPENDED',
                                        });
                                      }}
                                      className="inline-flex h-7 items-center gap-1 rounded-lg bg-rose-700 px-2.5 text-[11px] font-semibold text-white hover:bg-rose-800 disabled:opacity-50"
                                    >
                                      <Ban className="h-3 w-3" />
                                      <span>Suspend</span>
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => {
                                        setReasonDraft('');
                                        setReasonModal({
                                          kind: 'user-status',
                                          user: u,
                                          nextStatus: 'ACTIVE',
                                        });
                                      }}
                                      className="inline-flex h-7 items-center gap-1 rounded-lg bg-emerald-700 px-2.5 text-[11px] font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                                    >
                                      <RotateCcw className="h-3 w-3" />
                                      <span>Restore</span>
                                    </button>
                                  )}
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 4.5. API KEYS & USAGE TELEMETRY */}
          {view === 'api-usage' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--bjork-border)] bg-[var(--bjork-surface)] px-4 py-3 text-xs shadow-[var(--bjork-shadow-soft)]">
                <div className="flex items-center gap-2 text-[color:var(--bjork-text-medium)]">
                  <KeyRound className="h-4 w-4 text-[color:var(--blk-accent-ink)]" />
                  <span>
                    Need to rotate, validate, or roll back your <strong>Sarvam AI</strong> key without
                    restarting the server?
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('settings')}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--bjork-text)] px-3.5 text-[11.5px] font-semibold text-[color:var(--bjork-inverted-text)] hover:opacity-90"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>Manage AI Provider Keys</span>
                </button>
              </div>
              <AdminApiUsageMonitor onAuditRefresh={() => void loadCore()} />
            </div>
          )}

          {/* 5. COMPLIANCE & FEATURE FLAGS */}
          {view === 'flags' && (
            <div className="space-y-5">
              <div>
                <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[color:var(--bjork-text)]">
                  Platform Controls &amp; Feature Flags
                </h1>
                <p className="mt-1 text-[13px] text-[color:var(--bjork-text-muted)]">
                  Compliance-sensitive public directory, consultation, and payment controls persisted
                  in PostgreSQL and recorded to audit logs.
                </p>
              </div>

              <div className="divide-y divide-[var(--bjork-border)] overflow-hidden rounded-2xl border border-[var(--bjork-border)] bg-[var(--bjork-surface)] shadow-[var(--bjork-shadow-soft)]">
                {flags.length === 0 ? (
                  <div className="p-8 text-center text-xs text-[color:var(--bjork-text-muted)]">
                    No feature flags configured in database.
                  </div>
                ) : (
                  flags.map((f) => (
                    <div
                      key={f.key}
                      className="flex flex-wrap items-center justify-between gap-4 px-5 py-4"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="font-mono text-xs font-semibold text-[color:var(--bjork-text)]">
                          {f.key}
                        </p>
                        <p className="mt-1 text-xs text-[color:var(--bjork-text-muted)]">
                          {f.description}
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold ${
                            f.enabled
                              ? 'bg-[var(--blk-success-soft)] text-[color:var(--blk-success)]'
                              : 'bg-[var(--bjork-surface-active)] text-[color:var(--bjork-text-muted)]'
                          }`}
                        >
                          {f.enabled ? 'ENABLED' : 'DISABLED'}
                        </span>
                        <CorbelSwitch
                          on={f.enabled}
                          onChange={() => {
                            if (togglingFlagKey !== f.key) void handleToggleFlag(f);
                          }}
                          label={`Toggle ${f.key}`}
                        />
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* 6. APPEND-ONLY AUDIT LOGS */}
          {view === 'audit' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[color:var(--bjork-text)]">
                    Security &amp; Governance Audit Logs
                  </h1>
                  <p className="mt-1 text-[13px] text-[color:var(--bjork-text-muted)]">
                    Immutable record of authentication, document reviews, account actions, and
                    compliance toggles.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleExportAuditCsv}
                  disabled={auditLogs.length === 0}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--bjork-border)] bg-[var(--bjork-surface)] px-4 text-xs font-medium text-[color:var(--bjork-text)] hover:bg-[var(--bjork-surface-hover)] disabled:opacity-40"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Export CSV ({auditLogs.length})</span>
                </button>
              </div>

              {/* Filters */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--bjork-border)] bg-[var(--bjork-surface)] p-3.5 shadow-[var(--bjork-shadow-soft)]">
                <label className="relative min-w-[220px] flex-1 max-w-sm">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[color:var(--bjork-text-subtle)]" />
                  <input
                    value={auditQuery}
                    onChange={(e) => setAuditQuery(e.target.value)}
                    placeholder="Filter by action, resource, or reason…"
                    className="h-9 w-full rounded-xl border border-[var(--bjork-border)] bg-[var(--bjork-surface-muted)] pl-9 pr-3 text-xs text-[color:var(--bjork-text)] placeholder:text-[color:var(--bjork-text-subtle)] outline-none focus:border-[var(--bjork-accent)]"
                  />
                </label>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Filter by role"
                    value={auditRoleFilter}
                    onChange={(e) =>
                      setAuditRoleFilter(e.target.value as 'ALL' | 'ADMIN' | 'ADVOCATE' | 'USER')
                    }
                    className="h-9 rounded-xl border border-[var(--bjork-border)] bg-[var(--bjork-surface-muted)] px-3 text-xs text-[color:var(--bjork-text)] outline-none"
                  >
                    <option value="ALL">All Roles</option>
                    <option value="ADMIN">Admin</option>
                    <option value="ADVOCATE">Advocate</option>
                    <option value="USER">User</option>
                  </select>

                  <select
                    aria-label="Filter by outcome"
                    value={auditOutcomeFilter}
                    onChange={(e) =>
                      setAuditOutcomeFilter(
                        e.target.value as 'ALL' | 'SUCCESS' | 'DENIED' | 'FAILURE',
                      )
                    }
                    className="h-9 rounded-xl border border-[var(--bjork-border)] bg-[var(--bjork-surface-muted)] px-3 text-xs text-[color:var(--bjork-text)] outline-none"
                  >
                    <option value="ALL">All Outcomes</option>
                    <option value="SUCCESS">Success</option>
                    <option value="DENIED">Denied</option>
                    <option value="FAILURE">Failure</option>
                  </select>
                </div>
              </div>

              {/* Logs Table */}
              <div className="overflow-x-auto rounded-2xl border border-[var(--bjork-border)] bg-[var(--bjork-surface)] shadow-[var(--bjork-shadow-soft)]">
                <table className="w-full min-w-[780px] text-left text-xs">
                  <thead className="border-b border-[var(--bjork-border)] bg-[var(--bjork-surface-muted)] text-[11px] uppercase tracking-wider text-[color:var(--bjork-text-muted)]">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Timestamp</th>
                      <th className="px-4 py-3 font-semibold">Actor</th>
                      <th className="px-4 py-3 font-semibold">Action</th>
                      <th className="px-4 py-3 font-semibold">Resource</th>
                      <th className="px-4 py-3 font-semibold">Outcome</th>
                      <th className="px-4 py-3 font-semibold">Reason / Context</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--bjork-border)]">
                    {loadingLogs && auditLogs.length === 0 ? (
                      <tr>
                        <td
                          colSpan={6}
                          className="px-4 py-10 text-center text-xs text-[color:var(--bjork-text-muted)]"
                        >
                          Loading audit events…
                        </td>
                      </tr>
                    ) : auditLogs.length === 0 ? (
                      <tr>
                        <td
                          colSpan={6}
                          className="px-4 py-10 text-center text-xs text-[color:var(--bjork-text-muted)]"
                        >
                          No audit events match your filter.
                        </td>
                      </tr>
                    ) : (
                      auditLogs.map((log) => (
                        <tr
                          key={log.id}
                          className="transition-colors hover:bg-[var(--bjork-surface-hover)]/60"
                        >
                          <td className="whitespace-nowrap px-4 py-3 text-[11px] text-[color:var(--bjork-text-muted)]">
                            {new Date(log.createdAt).toLocaleString()}
                          </td>
                          <td className="px-4 py-3 font-medium text-[color:var(--bjork-text)]">
                            {log.actorRoleSnapshot}
                            {log.actorUserId && (
                              <span className="ml-1 font-mono text-[10px] text-[color:var(--bjork-text-subtle)]">
                                {log.actorUserId.slice(0, 8)}
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 font-mono text-[11px] font-semibold text-[color:var(--bjork-text)]">
                            {log.action}
                          </td>
                          <td className="px-4 py-3 text-[11px] text-[color:var(--bjork-text-medium)]">
                            {log.resourceType}
                            {log.resourceId ? ` · ${log.resourceId.slice(0, 10)}` : ''}
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold ${badgeTone(log.outcome)}`}
                            >
                              {log.outcome === 'DENIED' || log.outcome === 'FAILURE' ? (
                                <ShieldAlert className="h-3 w-3" />
                              ) : (
                                <CheckCircle2 className="h-3 w-3" />
                              )}
                              {log.outcome}
                            </span>
                          </td>
                          <td className="max-w-[260px] truncate px-4 py-3 text-[11px] text-[color:var(--bjork-text-muted)]">
                            {log.reasonCode || 'Recorded by server audit log'}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 2B. KNOWLEDGE BASE MANAGEMENT */}
          {view === 'knowledge-base' && (
            <AdminKnowledgeBaseManager
              onToast={pushToast}
              onSummaryChange={(count) => setKbPublishedCount(count)}
            />
          )}

          {/* 7. APPEARANCE & PALETTE (Profile Popover Page) */}
          {view === 'appearance' && (
            <div className="max-w-3xl space-y-5">
              <div>
                <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[color:var(--bjork-text)]">
                  Appearance &amp; Palette
                </h1>
                <p className="mt-1 text-[13px] text-[color:var(--bjork-text-muted)]">
                  Customize your Admin Governance Console with the exact same visual themes used
                  across User and Advocate workspaces.
                </p>
              </div>

              <div className="rounded-2xl border border-[var(--bjork-border)] bg-[var(--bjork-surface)] p-5 shadow-[var(--bjork-shadow-soft)] space-y-5">
                <div className="flex items-center justify-between gap-4 border-b border-[var(--bjork-border)] pb-4">
                  <div>
                    <p className="text-sm font-semibold text-[color:var(--bjork-text)]">
                      Dark Mode
                    </p>
                    <p className="text-xs text-[color:var(--bjork-text-muted)]">
                      Switch between warm editorial light surfaces and low-glare dark surfaces.
                    </p>
                  </div>
                  <CorbelSwitch
                    on={theme === 'dark'}
                    onChange={() => toggleTheme()}
                    label="Toggle dark mode"
                  />
                </div>

                <div>
                  <p className="mb-3 text-sm font-semibold text-[color:var(--bjork-text)]">
                    Color Palette
                  </p>
                  <BjorkPalettePicker value={palette} onChange={selectPalette} />
                </div>
              </div>
            </div>
          )}

          {/* 8. ADMIN PROFILE (Profile Popover Page) */}
          {view === 'profile' && (
            <div className="max-w-3xl space-y-5">
              <div>
                <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[color:var(--bjork-text)]">
                  Administrator Profile
                </h1>
                <p className="mt-1 text-[13px] text-[color:var(--bjork-text-muted)]">
                  Single-Admin governance identity, scoped permissions, and privacy boundary
                  attestation.
                </p>
              </div>

              <form
                onSubmit={handleSaveAdminProfile}
                className="rounded-2xl border border-[var(--bjork-border)] bg-[var(--bjork-surface)] p-5 shadow-[var(--bjork-shadow-soft)] space-y-4"
              >
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="block space-y-1.5">
                    <span className="text-xs font-medium text-[color:var(--bjork-text-medium)]">
                      Display Name
                    </span>
                    <input
                      value={profileNameDraft}
                      onChange={(e) => setProfileNameDraft(e.target.value)}
                      className="h-10 w-full rounded-xl border border-[var(--bjork-border)] bg-[var(--bjork-surface-muted)] px-3 text-sm text-[color:var(--bjork-text)] outline-none focus:border-[var(--bjork-accent)]"
                    />
                  </label>
                  <label className="block space-y-1.5">
                    <span className="text-xs font-medium text-[color:var(--bjork-text-medium)]">
                      Administrator Email (Fixed)
                    </span>
                    <input
                      disabled
                      value={authUser?.email || ''}
                      className="h-10 w-full rounded-xl border border-[var(--bjork-border)] bg-[var(--bjork-surface-muted)] px-3 text-sm text-[color:var(--bjork-text-muted)] opacity-75"
                    />
                  </label>
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={savingProfile}
                    className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[var(--bjork-text)] px-4 text-xs font-semibold text-[color:var(--bjork-inverted-text)] hover:opacity-90 disabled:opacity-50"
                  >
                    <span>{savingProfile ? 'Saving…' : 'Save Name'}</span>
                  </button>
                </div>
              </form>

              <div className="rounded-2xl border border-[var(--bjork-border)] bg-[var(--bjork-surface)] p-5 shadow-[var(--bjork-shadow-soft)] space-y-3">
                <p className="flex items-center gap-2 text-sm font-semibold text-[color:var(--bjork-text)]">
                  <KeyRound className="h-4 w-4 text-[color:var(--blk-accent-ink)]" />
                  <span>Active Governance Permissions ({authUser?.permissions.length ?? 0})</span>
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {(authUser?.permissions ?? []).map((perm) => (
                    <span
                      key={perm}
                      className="rounded-full border border-[var(--bjork-border)] bg-[var(--bjork-surface-muted)] px-2.5 py-1 font-mono text-[11px] text-[color:var(--bjork-text-medium)]"
                    >
                      {perm}
                    </span>
                  ))}
                </div>
                <p className="flex items-center gap-1.5 pt-2 text-xs text-[color:var(--bjork-text-muted)]">
                  <Lock className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    Single-Admin Policy: Exactly one platform administrator account is permitted.
                    Self-deactivation and self-deletion are disabled by server policy.
                  </span>
                </p>
              </div>
            </div>
          )}

          {/* 9. SETTINGS & SECURITY (Profile Popover Page) */}
          {view === 'settings' && (
            <div className="max-w-4xl space-y-8">
              <div>
                <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[color:var(--bjork-text)]">
                  Settings &amp; Security
                </h1>
                <p className="mt-1 text-[13px] text-[color:var(--bjork-text-muted)]">
                  Manage encrypted AI provider credentials at runtime, update your administrator
                  password, and control active MFA sessions.
                </p>
              </div>

              {/* AI Provider Management (Dynamic Encrypted Key Rotation & Rollback) */}
              <AdminAiProviderManagement onProviderChanged={() => void loadCore()} />

              <hr className="border-[var(--bjork-border)]" />

              <div className="space-y-3">
                <div>
                  <h2 className="text-[18px] font-semibold tracking-[-0.015em] text-[color:var(--bjork-text)]">
                    Account Security &amp; Active Sessions
                  </h2>
                  <p className="mt-0.5 text-xs text-[color:var(--bjork-text-muted)]">
                    Manage your TOTP MFA-protected administrator password and revoke active sessions
                    across devices.
                  </p>
                </div>
                {authUser && <AccountSecurityPanel authUser={authUser} portal="admin" />}
              </div>
            </div>
          )}
        </div>

        {/* MANDATORY AUDIT REASON MODAL (User / Advocate Governance Action) */}
        {reasonModal && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Confirm Governance Action"
            className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4 backdrop-blur-sm"
          >
            <form
              onSubmit={handleConfirmReasonAction}
              className="w-full max-w-md space-y-4 rounded-2xl border border-[var(--bjork-border)] bg-[var(--bjork-surface)] p-6 shadow-2xl"
            >
              <div>
                <h3 className="text-base font-semibold text-[color:var(--bjork-text)]">
                  {reasonModal.kind === 'user-status'
                    ? reasonModal.nextStatus === 'SUSPENDED'
                      ? `Suspend ${reasonModal.user.displayName}?`
                      : `Restore ${reasonModal.user.displayName}?`
                    : reasonModal.action === 'SUSPEND'
                      ? `Suspend ${reasonModal.advocate.publicDisplayName}?`
                      : reasonModal.action === 'HIDE'
                        ? `Hide ${reasonModal.advocate.publicDisplayName} from Directory?`
                        : reasonModal.action === 'SHOW'
                          ? `Publish ${reasonModal.advocate.publicDisplayName} to Directory?`
                          : `Restore ${reasonModal.advocate.publicDisplayName}?`}
                </h3>
                <p className="mt-1 text-xs text-[color:var(--bjork-text-muted)]">
                  {reasonModal.kind === 'user-status' && reasonModal.nextStatus === 'SUSPENDED'
                    ? 'This immediately blocks sign-in and revokes all active sessions for this user.'
                    : reasonModal.kind === 'advocate-status' && reasonModal.action === 'SUSPEND'
                      ? 'This suspends the advocate account, hides their public profile, revokes active sessions, and sends a compliance notice.'
                      : 'This change takes effect immediately and is written to the immutable audit log.'}
                </p>
              </div>

              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-[color:var(--bjork-text-medium)]">
                  Mandatory Audit Reason (min 5 chars)
                </span>
                <textarea
                  rows={3}
                  required
                  minLength={5}
                  value={reasonDraft}
                  onChange={(e) => setReasonDraft(e.target.value)}
                  placeholder="Document the exact compliance or moderation reason…"
                  className="w-full rounded-xl border border-[var(--bjork-border)] bg-[var(--bjork-surface-muted)] p-3 text-xs text-[color:var(--bjork-text)] placeholder:text-[color:var(--bjork-text-subtle)] outline-none focus:border-[var(--bjork-accent)]"
                />
              </label>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setReasonModal(null)}
                  className="rounded-full border border-[var(--bjork-border)] bg-[var(--bjork-surface)] px-4 py-2 text-xs font-semibold text-[color:var(--bjork-text)] hover:bg-[var(--bjork-surface-hover)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyActionId !== null || reasonDraft.trim().length < 5}
                  className={`rounded-full px-4 py-2 text-xs font-semibold text-white disabled:opacity-40 ${
                    (reasonModal.kind === 'user-status' && reasonModal.nextStatus === 'SUSPENDED') ||
                    (reasonModal.kind === 'advocate-status' && reasonModal.action === 'SUSPEND')
                      ? 'bg-rose-700 hover:bg-rose-800'
                      : 'bg-emerald-700 hover:bg-emerald-800'
                  }`}
                >
                  {busyActionId ? 'Applying…' : 'Confirm Action'}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* SEND ADVOCATE GOVERNANCE NOTICE MODAL */}
        {notifyModal && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Send Governance Notice to Advocate"
            className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4 backdrop-blur-sm"
          >
            <form
              onSubmit={handleSendAdvocateNotice}
              className="w-full max-w-md space-y-4 rounded-2xl border border-[var(--bjork-border)] bg-[var(--bjork-surface)] p-6 shadow-2xl"
            >
              <div>
                <h3 className="text-base font-semibold text-[color:var(--bjork-text)]">
                  Send Notice to {notifyModal.publicDisplayName}
                </h3>
                <p className="mt-1 text-xs text-[color:var(--bjork-text-muted)]">
                  Delivered directly to the advocate&apos;s in-app notification center and logged in
                  the audit trail.
                </p>
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-[color:var(--bjork-text-medium)]">
                  Category
                </span>
                <select
                  value={notifyCategory}
                  onChange={(e) =>
                    setNotifyCategory(
                      e.target.value as 'COMPLIANCE' | 'VERIFICATION' | 'PLATFORM',
                    )
                  }
                  className="h-9 w-full rounded-xl border border-[var(--bjork-border)] bg-[var(--bjork-surface-muted)] px-3 text-xs text-[color:var(--bjork-text)] outline-none"
                >
                  <option value="COMPLIANCE">Compliance Notice</option>
                  <option value="VERIFICATION">Verification Update</option>
                  <option value="PLATFORM">Platform Announcement</option>
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-[color:var(--bjork-text-medium)]">
                  Subject
                </span>
                <input
                  required
                  minLength={3}
                  value={notifyTitle}
                  onChange={(e) => setNotifyTitle(e.target.value)}
                  placeholder="e.g. BCI Rule 36 Profile Compliance Reminder"
                  className="h-9 w-full rounded-xl border border-[var(--bjork-border)] bg-[var(--bjork-surface-muted)] px-3 text-xs text-[color:var(--bjork-text)] placeholder:text-[color:var(--bjork-text-subtle)] outline-none focus:border-[var(--bjork-accent)]"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-[color:var(--bjork-text-medium)]">
                  Message
                </span>
                <textarea
                  rows={3}
                  required
                  minLength={6}
                  value={notifyBody}
                  onChange={(e) => setNotifyBody(e.target.value)}
                  placeholder="Write your formal notice to the advocate…"
                  className="w-full rounded-xl border border-[var(--bjork-border)] bg-[var(--bjork-surface-muted)] p-3 text-xs text-[color:var(--bjork-text)] placeholder:text-[color:var(--bjork-text-subtle)] outline-none focus:border-[var(--bjork-accent)]"
                />
              </label>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setNotifyModal(null)}
                  className="rounded-full border border-[var(--bjork-border)] bg-[var(--bjork-surface)] px-4 py-2 text-xs font-semibold text-[color:var(--bjork-text)] hover:bg-[var(--bjork-surface-hover)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyActionId !== null}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bjork-text)] px-4 py-2 text-xs font-semibold text-[color:var(--bjork-inverted-text)] hover:opacity-90 disabled:opacity-40"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>{busyActionId ? 'Sending…' : 'Send Notice'}</span>
                </button>
              </div>
            </form>
          </div>
        )}
      </AppDashboardShell>
    </MotionConfig>
  );
}
