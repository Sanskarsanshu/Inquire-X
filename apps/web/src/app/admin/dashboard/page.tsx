'use client';

import { AuthGuard } from '@/components/auth/AuthGuard';
import { AdminConsole } from '@/components/admin/AdminConsole';

export default function AdminDashboardPage() {
  return (
    <AuthGuard requiredRole="ADMIN" loginPath="/admin/login">
      {(user) => <AdminConsole authUser={user} />}
    </AuthGuard>
  );
}
