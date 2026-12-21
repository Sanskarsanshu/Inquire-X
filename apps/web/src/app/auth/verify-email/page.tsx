'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { SimplePageShell } from '@/components/layout/SimplePageShell';
import { authApi } from '@/lib/api';

function VerifyEmailInner() {
  const params = useSearchParams();
  const token = params.get('token') || '';
  const [state, setState] = useState<'verifying' | 'ok' | 'error'>('verifying');
  const [msg, setMsg] = useState('Verifying your email address…');

  useEffect(() => {
    if (!token) {
      setState('error');
      setMsg('Verification token is missing.');
      return;
    }
    authApi
      .verifyEmail(token)
      .then(() => {
        setState('ok');
        setMsg('Your email address has been verified.');
      })
      .catch((err) => {
        setState('error');
        setMsg(err instanceof Error ? err.message : 'Verification link is invalid or expired.');
      });
  }, [token]);

  return (
    <div className="max-w-md rounded-2xl border border-[#e5e5e0] bg-white p-6 sm:p-8 space-y-4">
      <p
        className={`text-sm font-medium ${
          state === 'ok'
            ? 'text-emerald-800'
            : state === 'error'
              ? 'text-red-800'
              : 'text-[#52524e]'
        }`}
      >
        {msg}
      </p>
      <Link
        href="/user/dashboard"
        className="inline-flex rounded-full bg-[#111111] px-5 py-2.5 text-xs font-medium text-white"
      >
        Continue to User Portal
      </Link>
    </div>
  );
}

export default function VerifyEmailPage() {
  return (
    <SimplePageShell
      eyebrow="Email Verification"
      title="Verify your Inquire-X email"
      subtitle="Single-use email verification linked to your account."
    >
      <Suspense fallback={<p className="text-sm text-[#666662]">Loading…</p>}>
        <VerifyEmailInner />
      </Suspense>
    </SimplePageShell>
  );
}
