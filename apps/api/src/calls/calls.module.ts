import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { IsIn } from 'class-validator';
import { CallStatus, CallType } from '@prisma/client';
import type { Request } from 'express';
import { PrismaService } from '../prisma/prisma.module';
import { AuditService } from '../audit/audit.module';
import { RealtimeService } from '../realtime/realtime.module';
import { JwtCookieAuthGuard, type AuthenticatedRequest } from '../auth/auth.guards';

const CALL_RING_TIMEOUT_MS = 45_000;

export class StartCallDto {
  @IsIn(['AUDIO', 'VIDEO'])
  callType: 'AUDIO' | 'VIDEO';
}

function getClientIp(req: Request): string {
  // Rely strictly on Express hop-validated req.ip (configured via TRUST_PROXY_HOPS),
  // never raw client-spoofable x-forwarded-for headers.
  return req.ip || req.socket?.remoteAddress || '127.0.0.1';
}

export interface CallDTO {
  id: string;
  conversationId: string;
  matterId: string;
  matterReferenceCode: string;
  matterTitle: string;
  callType: 'AUDIO' | 'VIDEO';
  status: CallStatus;
  transport: string;
  caller: { id: string; displayName: string };
  callee: { id: string; displayName: string };
  startedAt: string | null;
  endedAt: string | null;
  durationSeconds: number | null;
  createdAt: string;
}

@Injectable()
export class CallsService {
  private readonly ringTimers = new Map<string, NodeJS.Timeout>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly realtime: RealtimeService,
  ) {}

  private clearRingTimer(callId: string) {
    const t = this.ringTimers.get(callId);
    if (t) {
      clearTimeout(t);
      this.ringTimers.delete(callId);
    }
  }

  private scheduleRingTimeout(callId: string) {
    this.clearRingTimer(callId);
    const timer = setTimeout(() => {
      this.ringTimers.delete(callId);
      void this.expireRingingCall(callId).catch(() => {});
    }, CALL_RING_TIMEOUT_MS);
    timer.unref();
    this.ringTimers.set(callId, timer);
  }

  private async toCallDTO(callId: string): Promise<CallDTO> {
    const c = await this.prisma.callSession.findUnique({
      where: { id: callId },
      include: {
        caller: { select: { id: true, displayName: true } },
        callee: { select: { id: true, displayName: true } },
        conversation: {
          include: {
            matter: { select: { referenceCode: true, title: true } },
          },
        },
      },
    });
    if (!c) {
      throw new NotFoundException({ code: 'CALL_NOT_FOUND', message: 'Call session not found.' });
    }
    return {
      id: c.id,
      conversationId: c.conversationId,
      matterId: c.matterId,
      matterReferenceCode: c.conversation.matter.referenceCode,
      matterTitle: c.conversation.matter.title,
      callType: c.callType,
      status: c.status,
      transport: c.transport,
      caller: c.caller,
      callee: c.callee,
      startedAt: c.startedAt?.toISOString() ?? null,
      endedAt: c.endedAt?.toISOString() ?? null,
      durationSeconds: c.durationSeconds ?? null,
      createdAt: c.createdAt.toISOString(),
    };
  }

  private formatCallPreview(callType: CallType, status: CallStatus, durationSeconds: number | null): string {
    const kind = callType === CallType.VIDEO ? 'Video call' : 'Voice call';
    if (status === CallStatus.COMPLETED) {
      const secs = Math.max(1, durationSeconds ?? 0);
      const h = Math.floor(secs / 3600);
      const m = Math.floor((secs % 3600) / 60);
      const s = secs % 60;
      const dur =
        h > 0
          ? `${h}h ${m}m ${s}s`
          : m > 0
            ? `${m}m ${s}s`
            : `${s}s`;
      return `${kind} · ${dur}`;
    }
    if (status === CallStatus.MISSED) return `Missed ${kind.toLowerCase()}`;
    if (status === CallStatus.DECLINED) return `Declined ${kind.toLowerCase()}`;
    return `Cancelled ${kind.toLowerCase()}`;
  }

  private async touchConversationAfterCall(
    conversationId: string,
    callType: CallType,
    status: CallStatus,
    durationSeconds: number | null,
    at: Date,
  ) {
    const preview = this.formatCallPreview(callType, status, durationSeconds);
    await this.prisma.conversation
      .update({
        where: { id: conversationId },
        data: {
          lastMessageAt: at,
          lastMessagePreview: preview,
        },
      })
      .catch(() => {});
  }

  private async expireRingingCall(callId: string) {
    const existing = await this.prisma.callSession.findUnique({ where: { id: callId } });
    if (!existing || existing.status !== CallStatus.RINGING) return;
    const now = new Date();
    await this.prisma.callSession.update({
      where: { id: callId },
      data: { status: CallStatus.MISSED, endedAt: now },
    });
    await this.touchConversationAfterCall(
      existing.conversationId,
      existing.callType,
      CallStatus.MISSED,
      null,
      now,
    );
    const dto = await this.toCallDTO(callId);
    this.realtime.emitToUsers([dto.caller.id, dto.callee.id], 'call:ended', {
      callId,
      reason: 'ring_timeout',
      call: dto,
    });
  }

  async startCall(
    conversationId: string,
    callerUserId: string,
    dto: StartCallDto,
    req: Request,
  ) {
    const conv = await this.prisma.conversation.findUnique({
      where: { id: conversationId },
      select: {
        id: true,
        matterId: true,
        clientUserId: true,
        advocateUserId: true,
      },
    });
    if (!conv) {
      throw new NotFoundException({
        code: 'CONVERSATION_NOT_FOUND',
        message: 'Conversation not found.',
      });
    }
    if (conv.clientUserId !== callerUserId && conv.advocateUserId !== callerUserId) {
      throw new ForbiddenException({
        code: 'ACCESS_DENIED',
        message: 'Only conversation participants can initiate a call.',
      });
    }

    const calleeUserId =
      conv.clientUserId === callerUserId ? conv.advocateUserId : conv.clientUserId;

    // End any stale ringing calls on the same conversation
    await this.prisma.callSession.updateMany({
      where: { conversationId: conv.id, status: CallStatus.RINGING },
      data: { status: CallStatus.CANCELLED, endedAt: new Date() },
    });

    const created = await this.prisma.callSession.create({
      data: {
        conversationId: conv.id,
        matterId: conv.matterId,
        callerUserId,
        calleeUserId,
        callType: dto.callType === 'VIDEO' ? CallType.VIDEO : CallType.AUDIO,
        status: CallStatus.RINGING,
        transport: 'WEBRTC',
      },
    });

    const callDto = await this.toCallDTO(created.id);
    const peerOnline = this.realtime.isOnline(calleeUserId);
    this.scheduleRingTimeout(created.id);

    this.realtime.emitToUser(calleeUserId, 'call:incoming', {
      call: callDto,
      caller: callDto.caller,
    });

    await this.audit.record({
      actorUserId: callerUserId,
      actorRoleSnapshot: conv.clientUserId === callerUserId ? 'USER' : 'ADVOCATE',
      action: 'CALL_STARTED',
      resourceType: 'call_session',
      resourceId: created.id,
      outcome: 'SUCCESS',
      requestId: (req as AuthenticatedRequest).requestId,
      ip: getClientIp(req),
      metadata: {
        conversationId: conv.id,
        callType: dto.callType,
        peerOnline,
      },
    });

    return { call: callDto, peerOnline };
  }

  async acceptCall(callId: string, userId: string) {
    const call = await this.prisma.callSession.findUnique({ where: { id: callId } });
    if (!call) {
      throw new NotFoundException({ code: 'CALL_NOT_FOUND', message: 'Call not found.' });
    }
    if (call.calleeUserId !== userId) {
      throw new ForbiddenException({
        code: 'ACCESS_DENIED',
        message: 'Only the invited recipient can accept this call.',
      });
    }
    if (call.status !== CallStatus.RINGING) {
      throw new BadRequestException({
        code: 'CALL_NOT_RINGING',
        message: `Call cannot be accepted (current state: ${call.status}).`,
      });
    }

    this.clearRingTimer(callId);
    await this.prisma.callSession.update({
      where: { id: callId },
      data: { status: CallStatus.ACTIVE, startedAt: new Date() },
    });

    const dto = await this.toCallDTO(callId);
    this.realtime.emitToUsers([dto.caller.id, dto.callee.id], 'call:accepted', {
      callId,
      acceptedBy: userId,
      call: dto,
    });
    return { call: dto };
  }

  async declineCall(callId: string, userId: string) {
    const call = await this.prisma.callSession.findUnique({ where: { id: callId } });
    if (!call) {
      throw new NotFoundException({ code: 'CALL_NOT_FOUND', message: 'Call not found.' });
    }
    if (call.calleeUserId !== userId) {
      throw new ForbiddenException({
        code: 'ACCESS_DENIED',
        message: 'Only the invited recipient can decline this call.',
      });
    }
    this.clearRingTimer(callId);
    const now = new Date();
    await this.prisma.callSession.update({
      where: { id: callId },
      data: { status: CallStatus.DECLINED, endedAt: now },
    });
    await this.touchConversationAfterCall(
      call.conversationId,
      call.callType,
      CallStatus.DECLINED,
      null,
      now,
    );

    const dto = await this.toCallDTO(callId);
    this.realtime.emitToUsers([dto.caller.id, dto.callee.id], 'call:declined', {
      callId,
      declinedBy: userId,
      call: dto,
    });
    return { call: dto };
  }

  async cancelCall(callId: string, userId: string) {
    const call = await this.prisma.callSession.findUnique({ where: { id: callId } });
    if (!call) {
      throw new NotFoundException({ code: 'CALL_NOT_FOUND', message: 'Call not found.' });
    }
    if (call.callerUserId !== userId) {
      throw new ForbiddenException({
        code: 'ACCESS_DENIED',
        message: 'Only the caller can cancel a ringing call.',
      });
    }
    this.clearRingTimer(callId);
    const now = new Date();
    await this.prisma.callSession.update({
      where: { id: callId },
      data: { status: CallStatus.CANCELLED, endedAt: now },
    });
    await this.touchConversationAfterCall(
      call.conversationId,
      call.callType,
      CallStatus.CANCELLED,
      null,
      now,
    );

    const dto = await this.toCallDTO(callId);
    this.realtime.emitToUsers([dto.caller.id, dto.callee.id], 'call:cancelled', {
      callId,
      cancelledBy: userId,
      call: dto,
    });
    return { call: dto };
  }

  async endCall(callId: string, userId: string, req: Request) {
    const call = await this.prisma.callSession.findUnique({ where: { id: callId } });
    if (!call) {
      throw new NotFoundException({ code: 'CALL_NOT_FOUND', message: 'Call not found.' });
    }
    if (call.callerUserId !== userId && call.calleeUserId !== userId) {
      throw new ForbiddenException({
        code: 'ACCESS_DENIED',
        message: 'Only call participants can end this call.',
      });
    }

    this.clearRingTimer(callId);
    const now = new Date();
    const wasAnswered = call.status === CallStatus.ACTIVE || Boolean(call.startedAt);
    const durationSeconds =
      wasAnswered && call.startedAt
        ? Math.max(1, Math.round((now.getTime() - call.startedAt.getTime()) / 1000))
        : 0;
    const finalStatus = wasAnswered ? CallStatus.COMPLETED : CallStatus.CANCELLED;

    await this.prisma.callSession.update({
      where: { id: callId },
      data: {
        status: finalStatus,
        endedAt: now,
        durationSeconds,
      },
    });
    await this.touchConversationAfterCall(
      call.conversationId,
      call.callType,
      finalStatus,
      durationSeconds,
      now,
    );

    const dto = await this.toCallDTO(callId);
    this.realtime.emitToUsers([dto.caller.id, dto.callee.id], 'call:ended', {
      callId,
      reason: 'ended_by_participant',
      endedBy: userId,
      call: dto,
    });

    await this.audit.record({
      actorUserId: userId,
      actorRoleSnapshot: 'PARTICIPANT',
      action: 'CALL_ENDED',
      resourceType: 'call_session',
      resourceId: callId,
      outcome: 'SUCCESS',
      requestId: (req as AuthenticatedRequest).requestId,
      ip: getClientIp(req),
      metadata: { durationSeconds, finalStatus },
    });

    return { call: dto };
  }

  async listConversationCalls(conversationId: string, userId: string) {
    const conv = await this.prisma.conversation.findUnique({
      where: { id: conversationId },
      select: { clientUserId: true, advocateUserId: true },
    });
    if (!conv) {
      throw new NotFoundException({
        code: 'CONVERSATION_NOT_FOUND',
        message: 'Conversation not found.',
      });
    }
    if (conv.clientUserId !== userId && conv.advocateUserId !== userId) {
      throw new ForbiddenException({
        code: 'ACCESS_DENIED',
        message: 'You are not a participant in this conversation.',
      });
    }

    const calls = await this.prisma.callSession.findMany({
      where: { conversationId },
      orderBy: { createdAt: 'asc' },
      take: 100,
      include: {
        caller: { select: { id: true, displayName: true } },
        callee: { select: { id: true, displayName: true } },
      },
    });

    return calls.map((c) => ({
      id: c.id,
      callType: c.callType,
      status: c.status,
      caller: c.caller,
      callee: c.callee,
      startedAt: c.startedAt?.toISOString() ?? null,
      endedAt: c.endedAt?.toISOString() ?? null,
      durationSeconds: c.durationSeconds,
      createdAt: c.createdAt.toISOString(),
    }));
  }

  async getActiveCall(userId: string) {
    const call = await this.prisma.callSession.findFirst({
      where: {
        OR: [{ callerUserId: userId }, { calleeUserId: userId }],
        status: { in: [CallStatus.RINGING, CallStatus.ACTIVE] },
      },
      orderBy: { createdAt: 'desc' },
    });
    if (!call) return { call: null };
    return { call: await this.toCallDTO(call.id) };
  }
}

@Controller()
@UseGuards(JwtCookieAuthGuard)
export class CallsController {
  constructor(
    private readonly calls: CallsService,
    private readonly realtime: RealtimeService,
  ) {}

  @Post('conversations/:id/calls')
  async start(
    @Req() req: AuthenticatedRequest,
    @Param('id') conversationId: string,
    @Body() dto: StartCallDto,
  ) {
    const data = await this.calls.startCall(conversationId, req.principal!.userId, dto, req);
    return { success: true, data };
  }

  @Get('conversations/:id/calls')
  async list(@Req() req: AuthenticatedRequest, @Param('id') conversationId: string) {
    const data = await this.calls.listConversationCalls(conversationId, req.principal!.userId);
    return { success: true, data };
  }

  @Get('calls/active')
  async active(@Req() req: AuthenticatedRequest) {
    const data = await this.calls.getActiveCall(req.principal!.userId);
    return { success: true, data };
  }

  @Post('calls/:id/accept')
  async accept(@Req() req: AuthenticatedRequest, @Param('id') callId: string) {
    const data = await this.calls.acceptCall(callId, req.principal!.userId);
    return { success: true, data };
  }

  @Post('calls/:id/decline')
  async decline(@Req() req: AuthenticatedRequest, @Param('id') callId: string) {
    const data = await this.calls.declineCall(callId, req.principal!.userId);
    return { success: true, data };
  }

  @Post('calls/:id/cancel')
  async cancel(@Req() req: AuthenticatedRequest, @Param('id') callId: string) {
    const data = await this.calls.cancelCall(callId, req.principal!.userId);
    return { success: true, data };
  }

  @Post('calls/:id/end')
  async end(@Req() req: AuthenticatedRequest, @Param('id') callId: string) {
    const data = await this.calls.endCall(callId, req.principal!.userId, req);
    return { success: true, data };
  }

  @Get('realtime/presence')
  async presence(@Query('userIds') userIdsRaw?: string) {
    const ids = (userIdsRaw ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 50);
    return { success: true, data: this.realtime.getPresenceMap(ids) };
  }
}

@Module({
  controllers: [CallsController],
  providers: [CallsService],
})
export class CallsModule {}
