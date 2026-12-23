'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ShieldAlert } from 'lucide-react';
import { authApi, type AuthUser } from '@/lib/api';

let cachedSessionUser: AuthUser | null = null;

export function clearAuthGuardCache() {
  cachedSessionUser = null;
}

function isRoleAllowed(user: AuthUser, requiredRole: 'USER' | 'ADVOCATE' | 'ADMIN'): boolean {
  return requiredRole === 'USER'
    ? user.roles.includes('USER') ||
        user.roles.includes('ADVOCATE') ||
        user.roles.includes('ADMIN')
    : user.roles.includes(requiredRole);
}

interface AuthGuardProps {
  requiredRole: 'USER' | 'ADVOCATE' | 'ADMIN';
  loginPath: string;
  children: (user: AuthUser) => ReactNode;
}

export function AuthGuard({ requiredRole, loginPath, children }: AuthGuardProps) {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(() => cachedSessionUser);
  const [status, setStatus] = useState<'loading' | 'authorized' | 'forbidden'>(() => {
    if (!cachedSessionUser) return 'loading';
    return isRoleAllowed(cachedSessionUser, requiredRole) ? 'authorized' : 'forbidden';
  });

  useEffect(() => {
    let active = true;
    authApi
      .me()
      .then(({ user: u }) => {
        if (!active) return;
        cachedSessionUser = u;
        if (!isRoleAllowed(u, requiredRole)) {
          setUser(u);
          setStatus('forbidden');
          return;
        }
        setUser(u);
        setStatus('authorized');
      })
      .catch(() => {
        if (!active) return;
        cachedSessionUser = null;
        router.replace(loginPath);
      });

    return () => {
      active = false;
    };
  }, [requiredRole, loginPath, router]);

  if (status === 'loading') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#f7f7f5] text-[#111111] p-6">
        <div className="flex flex-col items-center gap-3">
          <div className="h-7 w-7 animate-spin rounded-full border-2 border-[#111111] border-t-transparent" />
          <p className="text-xs font-medium text-[#666662]">Loading workspace…</p>
        </div>
      </div>
    );
  }

  if (status === 'forbidden' && user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#f7f7f5] text-[#111111] p-6">
        <div className="max-w-md rounded-2xl border border-[#e5e5e0] bg-white p-8 text-center shadow-sm space-y-4">
          <ShieldAlert className="mx-auto h-10 w-10 text-rose-600" aria-hidden="true" />
          <h1 className="text-xl font-semibold">Access Denied (403)</h1>
          <p className="text-sm text-[#666662] leading-relaxed">
            Your signed-in account (<code>{user.email}</code>) has role{' '}
            <code>{user.roles.join(', ')}</code> and cannot open this {requiredRole} workspace.
          </p>
          <div className="flex justify-center gap-2 pt-2">
            <Link
              href={requiredRole === 'USER' ? '/' : '/portal'}
              className="rounded-full bg-[#111111] px-5 py-2 text-xs font-semibold text-white"
            >
              {requiredRole === 'USER' ? 'Back to Home' : 'Portal Home'}
            </Link>
            <Link
              href={loginPath}
              className="rounded-full border border-[#d8d8d2] px-5 py-2 text-xs font-semibold text-[#111111]"
            >
              Switch Account
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (!user) return null;
  return <>{children(user)}</>;
}
