'use client';

import { AuthGuard } from '@/components/auth/AuthGuard';
import { AdvocateWorkspace } from '@/components/advocate/AdvocateWorkspace';

export default function AdvocateDashboardPage() {
  return (
    <AuthGuard requiredRole="ADVOCATE" loginPath="/advocate/login">
      {(user) => <AdvocateWorkspace authUser={user} />}
    </AuthGuard>
  );
}
