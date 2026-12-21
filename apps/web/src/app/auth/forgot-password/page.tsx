'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { SimplePageShell } from '@/components/layout/SimplePageShell';
import { authApi } from '@/lib/api';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setResult(null);
    setSubmitting(true);
    try {
      const res = await authApi.forgotPassword(email.trim());
      setResult(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send reset instructions.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SimplePageShell
      eyebrow="Account Recovery"
      title="Reset your password"
      subtitle="Enter your email address to receive a single-use password reset link valid for 1 hour."
    >
      <div className="max-w-md rounded-2xl border border-[#e5e5e0] bg-white p-6 sm:p-8 space-y-4">
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="forgot-email" className="block text-xs font-medium text-[#40403d]">
              Email address
            </label>
            <input
              id="forgot-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="mt-1.5 w-full rounded-xl border border-[#dfdfd9] bg-[#f7f7f5] px-3.5 py-2.5 text-sm"
            />
          </div>

          {error && (
            <p role="alert" className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-900">
              {error}
            </p>
          )}
          {result && (
            <p role="status" className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs text-emerald-900">
              {result}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-full bg-[#111111] px-5 py-2.5 text-sm font-medium text-white disabled:opacity-50"
          >
            {submitting ? 'Sending…' : 'Send Reset Link'}
          </button>
        </form>

        <p className="text-center text-xs text-[#666662]">
          <Link href="/auth/login" className="font-medium text-[#111111] underline">
            Back to Sign In
          </Link>
        </p>
      </div>
    </SimplePageShell>
  );
}
