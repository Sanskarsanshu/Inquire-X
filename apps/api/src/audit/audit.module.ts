import { Global, Injectable, Module } from '@nestjs/common';
import type { AuditOutcome, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.module';
import { sha256Hex } from '../common/crypto.util';

export interface AuditInput {
  actorUserId?: string | null;
  actorRoleSnapshot: string;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  outcome: AuditOutcome;
  reasonCode?: string | null;
  requestId?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  metadata?: Record<string, string | number | boolean | null>;
}

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async record(input: AuditInput): Promise<void> {
    try {
      await this.prisma.auditLog.create({
        data: {
          actorUserId: input.actorUserId ?? null,
          actorRoleSnapshot: input.actorRoleSnapshot,
          action: input.action,
          resourceType: input.resourceType,
          resourceId: input.resourceId ?? null,
          outcome: input.outcome,
          reasonCode: input.reasonCode ?? null,
          requestId: input.requestId ?? null,
          ipHash: input.ip ? sha256Hex(input.ip) : null,
          userAgentSummary: input.userAgent ? input.userAgent.slice(0, 200) : null,
          metadataRedacted: (input.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
        },
      });
    } catch {
      // Never leak audit errors into auth responses
    }
  }
}

@Global()
@Module({
  providers: [AuditService],
  exports: [AuditService],
})
export class AuditModule {}
