'use client';

import { useParams, usePathname } from 'next/navigation';
import { AuthGuard } from '@/components/auth/AuthGuard';
import CorbelUserPortal from '@/components/ui/corbel-user-portal';

export function AdvocateDetailClient() {
  const params = useParams<{ id: string }>();
  const pathname = usePathname();

  const paramId = typeof params?.id === 'string' && params.id !== '_' ? params.id : '';
  const pathSegment = pathname?.startsWith('/user/advocates/')
    ? decodeURIComponent(pathname.slice('/user/advocates/'.length).split('/')[0] || '')
    : '';
  const advocateId = paramId || (pathSegment && pathSegment !== '_' ? pathSegment : '');

  return (
    <AuthGuard requiredRole="USER" loginPath="/auth/login">
      {(user) => (
        <CorbelUserPortal
          authUser={user}
          initialView="advocate-detail"
          initialAdvocateId={advocateId}
        />
      )}
    </AuthGuard>
  );
}
