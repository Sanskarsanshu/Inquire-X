'use client';

import { Suspense, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { SimplePageShell } from '@/components/layout/SimplePageShell';
import { authApi } from '@/lib/api';

function ResetPasswordInner() {
  const params = useSearchParams();
  const token = params.get('token') || '';
  const [newPassword, setNewPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!token) {
      setError('Missing password reset token.');
      return;
    }
    if (newPassword.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirm) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      await authApi.resetPassword(token, newPassword);
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reset password.');
    } finally {
      setSubmitting(false);
    }
  };

  if (done) {
    return (
      <div className="max-w-md rounded-2xl border border-emerald-200 bg-white p-6 sm:p-8 space-y-4">
        <h2 className="text-base font-semibold text-emerald-900">Password updated</h2>
        <p className="text-sm text-[#52524e]">
          Your password has been reset and all previous sessions have been revoked for security.
        </p>
        <Link
          href="/auth/login"
          className="inline-flex rounded-full bg-[#111111] px-5 py-2.5 text-xs font-medium text-white"
        >
          Sign In with New Password
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-md rounded-2xl border border-[#e5e5e0] bg-white p-6 sm:p-8">
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="reset-pw" className="block text-xs font-medium text-[#40403d]">
            New password (min 8 characters)
          </label>
          <input
            id="reset-pw"
            type="password"
            required
            minLength={8}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className="mt-1.5 w-full rounded-xl border border-[#dfdfd9] bg-[#f7f7f5] px-3.5 py-2.5 text-sm"
          />
        </div>
        <div>
          <label htmlFor="reset-pw-confirm" className="block text-xs font-medium text-[#40403d]">
            Confirm new password
          </label>
          <input
            id="reset-pw-confirm"
            type="password"
            required
            minLength={8}
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            className="mt-1.5 w-full rounded-xl border border-[#dfdfd9] bg-[#f7f7f5] px-3.5 py-2.5 text-sm"
          />
        </div>

        {error && (
          <p role="alert" className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-900">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="w-full rounded-full bg-[#111111] px-5 py-2.5 text-sm font-medium text-white disabled:opacity-50"
        >
          {submitting ? 'Updating…' : 'Update Password'}
        </button>
      </form>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <SimplePageShell
      eyebrow="Account Recovery"
      title="Choose a new password"
      subtitle="Completing a reset revokes all existing sessions automatically."
    >
      <Suspense fallback={<p className="text-sm text-[#666662]">Loading…</p>}>
        <ResetPasswordInner />
      </Suspense>
    </SimplePageShell>
  );
}
