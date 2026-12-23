'use client';

import { useEffect, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  KeyRound,
  Laptop,
  Mail,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { ApiClientError, authApi, type AuthUser, type SessionInfo } from '@/lib/api';

export interface AccountSecurityPanelProps {
  authUser: AuthUser;
  portal: 'advocate' | 'admin';
  dark?: boolean;
}

export function AccountSecurityPanel({
  authUser,
  portal,
  dark = false,
}: AccountSecurityPanelProps) {
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(true);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [revokingOthers, setRevokingOthers] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);
  const [resendingEmail, setResendingEmail] = useState(false);

  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadSessions = async () => {
    setLoadingSessions(true);
    try {
      const list = await authApi.sessions();
      setSessions(list);
    } catch {
      // ignore
    } finally {
      setLoadingSessions(false);
    }
  };

  useEffect(() => {
    void loadSessions();
  }, []);

  const handleRevoke = async (sessionId: string) => {
    setRevokingId(sessionId);
    setNotice(null);
    try {
      await authApi.revokeSession(sessionId);
      setSessions((prev) => prev.filter((s) => s.id !== sessionId));
      setNotice({ type: 'success', text: 'Session revoked.' });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof ApiClientError ? err.message : 'Unable to revoke session.',
      });
    } finally {
      setRevokingId(null);
    }
  };

  const handleRevokeOthers = async () => {
    setRevokingOthers(true);
    setNotice(null);
    try {
      const res = await authApi.revokeOtherSessions();
      await loadSessions();
      setNotice({
        type: 'success',
        text:
          res.revokedCount > 0
            ? `Signed out ${res.revokedCount} other active session${res.revokedCount > 1 ? 's' : ''}.`
            : 'No other active sessions found.',
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof ApiClientError ? err.message : 'Unable to revoke other sessions.',
      });
    } finally {
      setRevokingOthers(false);
    }
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    setNotice(null);
    if (newPassword.length < 8) {
      setNotice({ type: 'error', text: 'New password must be at least 8 characters.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setNotice({ type: 'error', text: 'New password and confirmation do not match.' });
      return;
    }
    setChangingPassword(true);
    try {
      const res = await authApi.changePassword({ currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      await loadSessions();
      setNotice({
        type: 'success',
        text: `Password updated securely.${res.revokedOtherSessions > 0 ? ` Revoked ${res.revokedOtherSessions} other session(s).` : ''}`,
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof ApiClientError ? err.message : 'Unable to update password.',
      });
    } finally {
      setChangingPassword(false);
    }
  };

  const handleResendVerification = async () => {
    setResendingEmail(true);
    setNotice(null);
    try {
      const res = await authApi.resendVerification();
      setNotice({
        type: 'success',
        text: res.alreadyVerified
          ? 'Your email address is already verified.'
          : res.sent
            ? 'Verification link sent to your email address.'
            : 'Verification token generated (configure RESEND_API_KEY for live email delivery).',
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof ApiClientError ? err.message : 'Unable to resend verification email.',
      });
    } finally {
      setResendingEmail(false);
    }
  };

  const cardClass = dark
    ? 'rounded-2xl border border-white/10 bg-[#142032] p-5'
    : 'rounded-2xl border border-slate-200 bg-white p-5';

  const inputClass = dark
    ? 'w-full rounded-xl border border-white/15 bg-[#0f1a29] px-3 py-2 text-xs text-white placeholder:text-slate-400'
    : 'w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400';

  const otherSessionsCount = sessions.filter((s) => !s.isCurrent).length;

  return (
    <div className="space-y-5">
      {notice && (
        <div
          role="status"
          className={`rounded-xl border px-4 py-3 text-xs font-medium ${
            notice.type === 'success'
              ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
              : 'border-rose-300 bg-rose-50 text-rose-900'
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* IDENTITY & AUTH POSTURE */}
      <div className={cardClass}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-600" aria-hidden="true" />
              <span>Authentication &amp; Account Security</span>
            </h2>
            <p className="text-xs opacity-70">
              {authUser.displayName} · {authUser.email}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 ${
                authUser.emailVerified
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-amber-100 text-amber-900'
              }`}
            >
              <Mail className="h-3 w-3" aria-hidden="true" />
              <span>{authUser.emailVerified ? 'Email Verified' : 'Email Unverified'}</span>
            </span>

            {portal === 'admin' && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#101c2c] px-2.5 py-1 text-[#e8d5b0]">
                <KeyRound className="h-3 w-3" aria-hidden="true" />
                <span>{authUser.mfaEnabled ? 'TOTP MFA Active · Single Admin' : 'MFA Required'}</span>
              </span>
            )}
          </div>
        </div>

        {!authUser.emailVerified && portal === 'advocate' && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300/60 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-950">
            <span>Verify your email address to strengthen account recovery and notifications.</span>
            <button
              type="button"
              onClick={handleResendVerification}
              disabled={resendingEmail}
              className="rounded-full bg-amber-900 px-3 py-1 text-[11px] font-semibold text-white hover:bg-amber-950 disabled:opacity-50"
            >
              {resendingEmail ? 'Sending…' : 'Resend Verification Email'}
            </button>
          </div>
        )}
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        {/* ACTIVE SESSIONS */}
        <div className={`${cardClass} space-y-4`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold flex items-center gap-2">
                <Laptop className="h-4 w-4 text-[#315b91]" aria-hidden="true" />
                <span>Active Sessions ({sessions.length})</span>
              </h3>
              <p className="text-xs opacity-65 mt-0.5">
                HttpOnly JWT + rotating refresh sessions persisted in PostgreSQL.
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void loadSessions()}
                className="rounded-lg border border-current/15 p-1.5 text-xs hover:bg-current/5"
                aria-label="Refresh active sessions"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingSessions ? 'animate-spin' : ''}`} />
              </button>
              {otherSessionsCount > 0 && (
                <button
                  type="button"
                  onClick={handleRevokeOthers}
                  disabled={revokingOthers}
                  className="rounded-full border border-rose-500/40 px-3 py-1 text-[11px] font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                >
                  {revokingOthers ? 'Revoking…' : `Sign Out Others (${otherSessionsCount})`}
                </button>
              )}
            </div>
          </div>

          <div className="space-y-2.5">
            {loadingSessions ? (
              <p className="text-xs opacity-60">Loading sessions…</p>
            ) : sessions.length === 0 ? (
              <p className="text-xs opacity-60">No active sessions found.</p>
            ) : (
              sessions.map((s) => (
                <div
                  key={s.id}
                  className={`flex items-start justify-between gap-3 rounded-xl border p-3 text-xs ${
                    dark ? 'border-white/10 bg-[#0f1a29]' : 'border-slate-200 bg-slate-50/70'
                  }`}
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold truncate">
                        {s.userAgentSummary?.slice(0, 48) || 'Web Browser Session'}
                      </span>
                      {s.isCurrent && (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                          <CheckCircle2 className="h-2.5 w-2.5" />
                          Current
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] opacity-65">
                      Started {new Date(s.createdAt).toLocaleString()} · Expires{' '}
                      {new Date(s.expiresAt).toLocaleDateString()}
                    </p>
                  </div>

                  {!s.isCurrent && (
                    <button
                      type="button"
                      disabled={revokingId === s.id}
                      onClick={() => void handleRevoke(s.id)}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-rose-400/40 px-2.5 py-1 text-[11px] font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                    >
                      <Trash2 className="h-3 w-3" />
                      <span>{revokingId === s.id ? '…' : 'Revoke'}</span>
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>

        {/* CHANGE PASSWORD */}
        <form onSubmit={handleChangePassword} className={`${cardClass} space-y-3.5`}>
          <div>
            <h3 className="text-sm font-semibold flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-[#315b91]" aria-hidden="true" />
              <span>Rotate Password</span>
            </h3>
            <p className="text-xs opacity-65 mt-0.5">
              Changing your password hashes with Argon2id and signs out all other devices.
            </p>
          </div>

          <label className="block space-y-1">
            <span className="text-xs font-medium">Current Password</span>
            <input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Enter current password"
              className={inputClass}
              required
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-medium">New Password (min 8 chars)</span>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Create a strong new password"
              className={inputClass}
              minLength={8}
              required
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-medium">Confirm New Password</span>
            <input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter new password"
              className={inputClass}
              minLength={8}
              required
            />
          </label>

          <button
            type="submit"
            disabled={changingPassword}
            className="inline-flex items-center justify-center rounded-full bg-[#101c2c] px-5 py-2 text-xs font-semibold text-white hover:bg-[#1a2c44] disabled:opacity-50"
          >
            {changingPassword ? 'Updating…' : 'Update Password'}
          </button>
        </form>
      </div>
    </div>
  );
}
