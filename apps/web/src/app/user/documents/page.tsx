'use client';

import { AuthGuard } from '@/components/auth/AuthGuard';
import CorbelUserPortal from '@/components/ui/corbel-user-portal';

export default function UserDocumentsPage() {
  return (
    <AuthGuard requiredRole="USER" loginPath="/auth/login">
      {(user) => <CorbelUserPortal authUser={user} initialView="assistant" />}
    </AuthGuard>
  );
}
