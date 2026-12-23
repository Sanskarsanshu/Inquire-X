import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../common/crypto.util';

const prisma = new PrismaClient();

const SYSTEM_ROLES = [
  { code: 'USER', name: 'Platform User', description: 'Public legal information and personal matters' },
  { code: 'ADVOCATE', name: 'Legal Advocate', description: 'Advocate onboarding, verification, and legal workspace' },
  { code: 'ADMIN', name: 'Platform Administrator', description: 'Scoped governance, verification, knowledge base, and audit' },
] as const;

const SYSTEM_PERMISSIONS = [
  { code: 'advocate.verification.view', description: 'View advocate verification applications' },
  { code: 'advocate.verification.review', description: 'Record verification checks and request information' },
  { code: 'advocate.verification.approve', description: 'Approve advocate verification applications' },
  { code: 'advocate.verification.reject', description: 'Reject advocate verification applications' },
  { code: 'advocate.suspend', description: 'Suspend advocate accounts or listings' },
  { code: 'users.view', description: 'View limited user account metadata' },
  { code: 'users.suspend', description: 'Suspend or restore user accounts' },
  { code: 'legal_sources.manage', description: 'Manage public legal knowledge base sources and ingestion' },
  { code: 'moderation.review', description: 'Review and moderate abuse reports' },
  { code: 'payments.view', description: 'View non-sensitive payment metadata' },
  { code: 'payments.refund', description: 'Approve authorized payment refunds' },
  { code: 'audit.view', description: 'Read append-only security and governance audit logs' },
  { code: 'platform.settings.manage', description: 'Manage non-secret platform configuration and feature flags' },
] as const;

const DEFAULT_FLAGS = [
  { key: 'PUBLIC_ADVOCATE_DIRECTORY_ENABLED', description: 'Gated pending BCI Rule 36 legal review', enabled: false },
  { key: 'ADVOCATE_PUBLIC_PROFILES_ENABLED', description: 'Gated pending BCI website/directory review', enabled: false },
  { key: 'ADVOCATE_RATINGS_ENABLED', description: 'Disabled until moderation & legal policy approved', enabled: false },
  { key: 'CONSULTATION_BOOKING_ENABLED', description: 'Gated pending BCI compliance and Phase 5 scheduling', enabled: false },
  { key: 'ONLINE_PAYMENTS_ENABLED', description: 'Gated pending Razorpay & legal/tax review', enabled: false },
  { key: 'VIDEO_CONSULTATIONS_ENABLED', description: 'Gated pending LiveKit & consultation booking approval', enabled: false },
  { key: 'DEMO_VERIFICATION_MODE', description: 'Development verification mode clearly labeled DEMO', enabled: false },
] as const;

async function main() {
  console.log('Seeding Inquire-X roles, granular permissions, and feature flags...');

  const roleMap = new Map<string, string>();
  for (const r of SYSTEM_ROLES) {
    const saved = await prisma.role.upsert({
      where: { code: r.code },
      update: { name: r.name, description: r.description },
      create: { code: r.code, name: r.name, description: r.description, isSystem: true },
    });
    roleMap.set(r.code, saved.id);
  }

  const adminRoleId = roleMap.get('ADMIN')!;
  for (const p of SYSTEM_PERMISSIONS) {
    const perm = await prisma.permission.upsert({
      where: { code: p.code },
      update: { description: p.description },
      create: { code: p.code, description: p.description },
    });

    await prisma.rolePermission.upsert({
      where: { roleId_permissionId: { roleId: adminRoleId, permissionId: perm.id } },
      update: {},
      create: { roleId: adminRoleId, permissionId: perm.id },
    });
  }

  for (const flag of DEFAULT_FLAGS) {
    await prisma.featureFlag.upsert({
      where: { key: flag.key },
      update: { description: flag.description },
      create: {
        key: flag.key,
        description: flag.description,
        enabled: flag.enabled,
        environment: process.env.NODE_ENV || 'development',
      },
    });
  }

  // Bootstrap Initial Super Admin from gitignored env vars (never hardcoded)
  const adminEmail = process.env.INITIAL_ADMIN_EMAIL?.trim().toLowerCase();
  const adminName = process.env.INITIAL_ADMIN_NAME?.trim() || 'Super Admin';
  const adminPassword = process.env.INITIAL_ADMIN_PASSWORD;
  const resetMfa = process.argv.includes('--reset-mfa');

  if (adminEmail && adminPassword) {
    const passwordHash = await hashPassword(adminPassword);
    const adminUser = await prisma.user.upsert({
      where: { email: adminEmail },
      update: {
        displayName: adminName,
        passwordHash,
        accountStatus: 'ACTIVE',
        emailVerifiedAt: new Date(),
        ...(resetMfa ? { mfaEnabled: false, mfaSecretEncrypted: null } : {}),
      },
      create: {
        email: adminEmail,
        displayName: adminName,
        passwordHash,
        preferredLanguage: 'en',
        accountStatus: 'ACTIVE',
        emailVerifiedAt: new Date(),
        profile: { create: { countryCode: 'IN' } },
      },
    });

    // Enforce STRICT SINGLE-ADMIN policy: revoke ADMIN role from any other user
    await prisma.userRoleAssignment.updateMany({
      where: {
        roleId: adminRoleId,
        userId: { not: adminUser.id },
        revokedAt: null,
      },
      data: { revokedAt: new Date() },
    });

    // Keep the single Admin strictly isolated to the ADMIN role
    await prisma.userRoleAssignment.updateMany({
      where: {
        userId: adminUser.id,
        roleId: { not: adminRoleId },
        revokedAt: null,
      },
      data: { revokedAt: new Date() },
    });

    await prisma.userRoleAssignment.upsert({
      where: { userId_roleId: { userId: adminUser.id, roleId: adminRoleId } },
      update: { revokedAt: null },
      create: { userId: adminUser.id, roleId: adminRoleId },
    });

    if (resetMfa) {
      await prisma.userSession.updateMany({
        where: { userId: adminUser.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }

    await prisma.auditLog.create({
      data: {
        actorUserId: adminUser.id,
        actorRoleSnapshot: 'SYSTEM_BOOTSTRAP',
        action: resetMfa ? 'ADMIN_MFA_RESET_AND_BOOTSTRAPPED' : 'INITIAL_ADMIN_BOOTSTRAPPED',
        resourceType: 'USER',
        resourceId: adminUser.id,
        outcome: 'SUCCESS',
      },
    });

    console.log(
      `Single Super Admin enforced for ${adminEmail} (all other ADMIN assignments revoked${resetMfa ? ', MFA & sessions reset for fresh QR enrollment' : ''}).`,
    );
  } else {
    console.log('INITIAL_ADMIN_EMAIL / INITIAL_ADMIN_PASSWORD not set; skipped admin bootstrap.');
  }

  console.log('Bootstrap complete.');
}

main()
  .catch((err) => {
    console.error('Bootstrap failed:', err instanceof Error ? err.message : err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
