'use client';

import { useParams } from 'next/navigation';
import { AuthGuard } from '@/components/auth/AuthGuard';
import CorbelUserPortal from '@/components/ui/corbel-user-portal';

export default function UserAdvocateDetailPage() {
  const params = useParams<{ id: string }>();
  const advocateId = typeof params?.id === 'string' ? params.id : '';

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
