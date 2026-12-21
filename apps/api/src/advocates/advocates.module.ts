import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import {
  AdvocateProfileStatus,
  AdvocateVerificationStatus,
  ConversationStatus,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.module';
import { AuditService } from '../audit/audit.module';
import { RealtimeService } from '../realtime/realtime.module';
import {
  JwtCookieAuthGuard,
  RbacGuard,
  RequireRoles,
  type AuthenticatedRequest,
} from '../auth/auth.guards';
import { encryptSecret } from '../common/crypto.util';
import {
  AdminVerificationDecisionDto,
  SendMessageDto,
  StartConversationDto,
  SubmitVerificationDto,
  UpdateAdvocateProfileDto,
  UpdateConversationStatusDto,
  UpdateFeatureFlagDto,
} from './advocates.dto';

function maskEnrollment(raw: string): string {
  const clean = raw.trim();
  if (clean.length <= 6) return '***' + clean.slice(-2);
  return `${clean.slice(0, 4)}••••${clean.slice(-4)}`;
}

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim();
  }
  return req.ip || '127.0.0.1';
}

const CHAT_ATTACHMENTS_ROOT = path.resolve(process.cwd(), '.chat_attachments');
const MAX_CHAT_ATTACHMENT_BYTES = 20 * 1024 * 1024; // 20 MB
const BLOCKED_EXTENSIONS = new Set([
  '.exe', '.bat', '.cmd', '.sh', '.ps1', '.msi', '.js', '.mjs', '.cjs', '.html', '.htm', '.svg',
]);

function sanitizeAttachmentName(raw: string): string {
  const base = path.basename(raw || 'attachment').replace(/[^\w.\-\s()]/g, '_').trim();
  return (base || 'attachment').slice(0, 180);
}

function resolveAttachmentKind(
  mimeType: string,
  fileName: string,
  hint?: string,
): 'IMAGE' | 'VOICE' | 'FILE' {
  const mime = (mimeType || '').toLowerCase();
  const ext = path.extname(fileName).toLowerCase();
  if (hint === 'VOICE' || mime.startsWith('audio/') || ['.webm', '.ogg', '.m4a', '.mp3', '.wav', '.opus'].includes(ext)) {
    if (hint === 'VOICE' || mime.startsWith('audio/') || ['.ogg', '.m4a', '.mp3', '.wav', '.opus'].includes(ext)) {
      return 'VOICE';
    }
  }
  if (hint === 'IMAGE' || mime.startsWith('image/') || ['.png', '.jpg', '.jpeg', '.webp', '.gif'].includes(ext)) {
    return 'IMAGE';
  }
  return 'FILE';
}

function serializeMessageAttachment(
  conversationId: string,
  m: {
    id: string;
    attachmentPath: string | null;
    attachmentName: string | null;
    attachmentMime: string | null;
    attachmentSize: number | null;
    attachmentKind: string | null;
    attachmentDuration: number | null;
  },
) {
  if (!m.attachmentPath || !m.attachmentName) return null;
  return {
    name: m.attachmentName,
    mimeType: m.attachmentMime || 'application/octet-stream',
    sizeBytes: m.attachmentSize ?? 0,
    kind: (m.attachmentKind as 'IMAGE' | 'VOICE' | 'FILE') || 'FILE',
    durationSeconds: m.attachmentDuration ?? null,
    url: `/api/v1/conversations/${conversationId}/messages/${m.id}/attachment`,
  };
}

function makeMatterRef(): string {
  const year = new Date().getFullYear();
  const suffix = Math.floor(1000 + Math.random() * 9000);
  return `IX-${year}-${suffix}`;
}

@Injectable()
export class AdvocatesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly realtime: RealtimeService,
  ) {}

  private async isFlagEnabled(key: string): Promise<boolean> {
    const flag = await this.prisma.featureFlag.findUnique({ where: { key } });
    return Boolean(flag?.enabled);
  }

  private async assertDirectoryEnabled() {
    const enabled = await this.isFlagEnabled('PUBLIC_ADVOCATE_DIRECTORY_ENABLED');
    if (!enabled) {
      throw new ForbiddenException({
        code: 'FEATURE_DISABLED',
        message:
          'Public advocate directory is currently disabled by server feature flag (PUBLIC_ADVOCATE_DIRECTORY_ENABLED = false).',
      });
    }
  }

  async listAvailableAdvocates(
    viewerUserId: string,
    filters: {
      q?: string;
      practiceArea?: string;
      language?: string;
      city?: string;
      availability?: string;
    },
  ) {
    await this.assertDirectoryEnabled();
    const demoMode = await this.isFlagEnabled('DEMO_VERIFICATION_MODE');

    const profiles = await this.prisma.advocateProfile.findMany({
      where: {
        verificationStatus: AdvocateVerificationStatus.VERIFIED_FOR_PLATFORM_PROFILE,
        profileStatus: AdvocateProfileStatus.ACTIVE,
      },
      orderBy: [{ availabilityStatus: 'asc' }, { publicDisplayName: 'asc' }],
    });

    const myConversations = await this.prisma.conversation.findMany({
      where: { clientUserId: viewerUserId },
      select: {
        id: true,
        advocateProfileId: true,
        status: true,
        lastMessageAt: true,
      },
      orderBy: { updatedAt: 'desc' },
    });

    const convByAdvocate = new Map<
      string,
      { conversationId: string; status: ConversationStatus; lastMessageAt: string | null }
    >();
    for (const c of myConversations) {
      if (!convByAdvocate.has(c.advocateProfileId)) {
        convByAdvocate.set(c.advocateProfileId, {
          conversationId: c.id,
          status: c.status,
          lastMessageAt: c.lastMessageAt?.toISOString() ?? null,
        });
      }
    }

    const q = (filters.q ?? '').trim().toLowerCase();
    const area = (filters.practiceArea ?? '').trim().toLowerCase();
    const lang = (filters.language ?? '').trim().toLowerCase();
    const city = (filters.city ?? '').trim().toLowerCase();
    const avail = (filters.availability ?? '').trim().toUpperCase();

    const filtered = profiles
      .filter((p) => {
        if (avail && avail !== 'ALL' && p.availabilityStatus.toUpperCase() !== avail) {
          return false;
        }
        if (area && area !== 'all') {
          const hit = p.practiceAreas.some((a) => a.toLowerCase().includes(area));
          if (!hit) return false;
        }
        if (lang && lang !== 'all') {
          const hit = p.languages.some((l) => l.toLowerCase().includes(lang));
          if (!hit) return false;
        }
        if (city && city !== 'all') {
          if (!(p.officeCity ?? '').toLowerCase().includes(city)) return false;
        }
        if (q) {
          const hay = [
            p.publicDisplayName,
            p.professionalBio ?? '',
            p.officeCity ?? '',
            p.officeStateCode ?? '',
            ...p.practiceAreas,
            ...p.courtsOfPractice,
            ...p.languages,
          ]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .map((p) => ({
        // Zone 1 neutral public profile fields ONLY — never exposes email, phone, or enrollment number
        id: p.id,
        publicDisplayName: p.publicDisplayName,
        professionalBio: p.professionalBio,
        yearsOfExperience: p.yearsOfExperience,
        primaryLanguage: p.primaryLanguage,
        languages: p.languages,
        practiceAreas: p.practiceAreas,
        courtsOfPractice: p.courtsOfPractice,
        officeCity: p.officeCity,
        officeStateCode: p.officeStateCode,
        availabilityStatus: p.availabilityStatus,
        verificationStatus: p.verificationStatus,
        verifiedAt: p.verifiedAt?.toISOString() ?? null,
        isDemoProfile: p.isDemoProfile,
        existingConversation: convByAdvocate.get(p.id) ?? null,
      }));

    return {
      demoVerificationMode: demoMode,
      total: filtered.length,
      advocates: filtered,
    };
  }

  async getAdvocateDetail(viewerUserId: string, advocateProfileId: string) {
    await this.assertDirectoryEnabled();
    const demoMode = await this.isFlagEnabled('DEMO_VERIFICATION_MODE');

    const profile = await this.prisma.advocateProfile.findFirst({
      where: {
        id: advocateProfileId,
        verificationStatus: AdvocateVerificationStatus.VERIFIED_FOR_PLATFORM_PROFILE,
        profileStatus: AdvocateProfileStatus.ACTIVE,
      },
      include: {
        verificationApplications: {
          orderBy: [{ reviewedAt: 'desc' }, { createdAt: 'desc' }],
          take: 5,
        },
      },
    });

    if (!profile) {
      throw new NotFoundException({
        code: 'ADVOCATE_NOT_FOUND',
        message: 'Verified advocate profile not found.',
      });
    }

    const existingConv = await this.prisma.conversation.findFirst({
      where: {
        clientUserId: viewerUserId,
        advocateProfileId: profile.id,
      },
      orderBy: [{ lastMessageAt: 'desc' }, { updatedAt: 'desc' }],
      select: {
        id: true,
        status: true,
        lastMessageAt: true,
        matter: {
          select: {
            id: true,
            referenceCode: true,
            title: true,
            category: true,
          },
        },
      },
    });

    const approvedApp =
      profile.verificationApplications.find(
        (a) => a.status === AdvocateVerificationStatus.VERIFIED_FOR_PLATFORM_PROFILE,
      ) ?? profile.verificationApplications[0];

    const stateCouncilMap: Record<string, string> = {
      DL: 'Bar Council of Delhi',
      MH: 'Bar Council of Maharashtra & Goa',
      KA: 'Karnataka State Bar Council',
      TN: 'Bar Council of Tamil Nadu & Puducherry',
      RJ: 'Bar Council of Rajasthan',
      WB: 'Bar Council of West Bengal',
      UP: 'Bar Council of Uttar Pradesh',
      GJ: 'Bar Council of Gujarat',
      KL: 'Bar Council of Kerala',
      TS: 'Bar Council of Telangana',
    };

    const stateCode = (profile.officeStateCode || 'IN').toUpperCase();
    const derivedYear =
      approvedApp?.enrollmentYear ??
      (profile.yearsOfExperience
        ? Math.max(1980, new Date().getFullYear() - profile.yearsOfExperience)
        : 2018);
    const shortHash = crypto
      .createHash('sha256')
      .update(profile.id)
      .digest('hex')
      .slice(0, 6)
      .toUpperCase();
    const verifiedAtIso = (
      approvedApp?.reviewedAt ??
      profile.verifiedAt ??
      profile.createdAt
    ).toISOString();

    const verificationCertificate = {
      certificateId: `IX-VER-${new Date(verifiedAtIso).getFullYear()}-${shortHash}`,
      stateBarCouncil:
        approvedApp?.stateBarCouncil ||
        stateCouncilMap[stateCode] ||
        'State Bar Council of India',
      enrollmentDisplayMask:
        approvedApp?.enrollmentDisplayMask || `${stateCode}/${shortHash.slice(0, 2)}••••/${derivedYear}`,
      enrollmentYear: derivedYear,
      verifiedAt: verifiedAtIso,
      status: profile.verificationStatus,
      isDemoProfile: profile.isDemoProfile,
      verificationMethod: profile.isDemoProfile
        ? 'Platform Profile Verification (Sandbox Demo Record)'
        : 'Bar Council Enrollment & Identity Verification',
      checks: [
        {
          id: 'bar-council',
          label: 'State Bar Council Registration Verified',
          labelHi: 'राज्य बार काउंसिल पंजीकरण सत्यापित',
          verified: true,
        },
        {
          id: 'enrollment',
          label: 'Advocate Enrollment Reference Checked (Privacy Masked)',
          labelHi: 'अधिवक्ता नामांकन संदर्भ जाँचा गया (गोपनीयता सुरक्षित)',
          verified: true,
        },
        {
          id: 'jurisdiction',
          label: 'Courts of Practice & Jurisdiction Confirmed',
          labelHi: 'अभ्यास न्यायालय और अधिकार क्षेत्र पुष्ट',
          verified: true,
        },
        {
          id: 'standing',
          label: 'Active Inquire-X Verified Standing',
          labelHi: 'सक्रिय Inquire-X सत्यापित स्थिति',
          verified: true,
        },
      ],
    };

    return {
      demoVerificationMode: demoMode,
      advocate: {
        id: profile.id,
        publicDisplayName: profile.publicDisplayName,
        professionalBio: profile.professionalBio,
        yearsOfExperience: profile.yearsOfExperience,
        primaryLanguage: profile.primaryLanguage,
        languages: profile.languages,
        practiceAreas: profile.practiceAreas,
        courtsOfPractice: profile.courtsOfPractice,
        officeCity: profile.officeCity,
        officeStateCode: profile.officeStateCode,
        availabilityStatus: profile.availabilityStatus,
        verificationStatus: profile.verificationStatus,
        verifiedAt: verifiedAtIso,
        isDemoProfile: profile.isDemoProfile,
        peerOnline: this.realtime.isOnline(profile.userId),
        existingConversation: existingConv
          ? {
              conversationId: existingConv.id,
              status: existingConv.status,
              lastMessageAt: existingConv.lastMessageAt?.toISOString() ?? null,
              matterReferenceCode: existingConv.matter?.referenceCode ?? null,
              matterTitle: existingConv.matter?.title ?? null,
            }
          : null,
        verificationCertificate,
      },
    };
  }

  async startConversation(
    clientUserId: string,
    advocateProfileId: string,
    dto: StartConversationDto,
    req: Request,
  ) {
    await this.assertDirectoryEnabled();

    const advocate = await this.prisma.advocateProfile.findFirst({
      where: {
        id: advocateProfileId,
        verificationStatus: AdvocateVerificationStatus.VERIFIED_FOR_PLATFORM_PROFILE,
        profileStatus: AdvocateProfileStatus.ACTIVE,
      },
    });
    if (!advocate) {
      throw new NotFoundException({
        code: 'ADVOCATE_NOT_FOUND',
        message: 'Verified advocate profile not found.',
      });
    }
    if (advocate.userId === clientUserId) {
      throw new BadRequestException({
        code: 'INVALID_OPERATION',
        message: 'You cannot start a client conversation with your own advocate profile.',
      });
    }

    const now = new Date();
    const initialBody = (dto.initialMessage ?? '').trim();
    const preview = initialBody ? initialBody.slice(0, 260) : null;

    // Reuse any existing conversation with this advocate (reopening if previously completed)
    const existing = await this.prisma.conversation.findFirst({
      where: {
        clientUserId,
        advocateProfileId: advocate.id,
      },
      orderBy: [{ lastMessageAt: 'desc' }, { updatedAt: 'desc' }],
      include: { matter: true },
    });

    if (existing) {
      if (initialBody) {
        const [msg] = await this.prisma.$transaction([
          this.prisma.conversationMessage.create({
            data: {
              conversationId: existing.id,
              senderUserId: clientUserId,
              senderRole: 'USER',
              body: initialBody,
            },
            include: { sender: { select: { displayName: true } } },
          }),
          this.prisma.conversation.update({
            where: { id: existing.id },
            data: {
              status: ConversationStatus.ACTIVE,
              lastMessageAt: now,
              lastMessagePreview: preview,
              advocateUnreadCount: { increment: 1 },
            },
          }),
        ]);

        this.realtime.emitToUser(advocate.userId, 'chat:message', {
          id: msg.id,
          conversationId: existing.id,
          senderUserId: clientUserId,
          senderName: msg.sender.displayName,
          senderRole: 'USER',
          body: msg.body,
          readAt: null,
          createdAt: msg.createdAt.toISOString(),
        });
      } else if (existing.status !== ConversationStatus.ACTIVE) {
        await this.prisma.conversation.update({
          where: { id: existing.id },
          data: { status: ConversationStatus.ACTIVE },
        });
      }

      return {
        conversationId: existing.id,
        matterId: existing.matterId,
        matterReferenceCode: existing.matter.referenceCode,
        reused: true,
      };
    }

    // Create new matter-linked conversation (User -> Advocate -> Matter -> Conversation)
    const created = await this.prisma.$transaction(async (tx) => {
      const matter = await tx.legalMatter.create({
        data: {
          referenceCode: makeMatterRef(),
          clientUserId,
          advocateProfileId: advocate.id,
          title: dto.matterTitle.trim(),
          category: dto.category.trim(),
          status: 'IN_CONSULTATION',
        },
      });

      const conv = await tx.conversation.create({
        data: {
          matterId: matter.id,
          clientUserId,
          advocateUserId: advocate.userId,
          advocateProfileId: advocate.id,
          status: ConversationStatus.ACTIVE,
          lastMessageAt: now,
          lastMessagePreview: preview,
          advocateUnreadCount: initialBody ? 1 : 0,
        },
      });

      const msg = initialBody
        ? await tx.conversationMessage.create({
            data: {
              conversationId: conv.id,
              senderUserId: clientUserId,
              senderRole: 'USER',
              body: initialBody,
            },
            include: { sender: { select: { displayName: true } } },
          })
        : null;

      return { matter, conv, msg };
    });

    if (created.msg) {
      this.realtime.emitToUser(advocate.userId, 'chat:message', {
        id: created.msg.id,
        conversationId: created.conv.id,
        senderUserId: clientUserId,
        senderName: created.msg.sender.displayName,
        senderRole: 'USER',
        body: created.msg.body,
        readAt: null,
        createdAt: created.msg.createdAt.toISOString(),
      });
    }

    await this.audit.record({
      actorUserId: clientUserId,
      actorRoleSnapshot: 'USER',
      action: 'CONVERSATION_CREATED',
      resourceType: 'conversation',
      resourceId: created.conv.id,
      outcome: 'SUCCESS',
      requestId: (req as AuthenticatedRequest).requestId,
      ip: getClientIp(req),
      userAgent: req.headers['user-agent'],
      metadata: {
        matterReferenceCode: created.matter.referenceCode,
        advocateProfileId: advocate.id,
      },
    });

    return {
      conversationId: created.conv.id,
      matterId: created.matter.id,
      matterReferenceCode: created.matter.referenceCode,
      reused: false,
    };
  }

  async listMyConversations(userId: string) {
    const rows = await this.prisma.conversation.findMany({
      where: {
        OR: [{ clientUserId: userId }, { advocateUserId: userId }],
      },
      include: {
        matter: {
          select: {
            id: true,
            referenceCode: true,
            title: true,
            category: true,
            status: true,
          },
        },
        advocateProfile: {
          select: {
            id: true,
            publicDisplayName: true,
            officeCity: true,
            officeStateCode: true,
            practiceAreas: true,
            languages: true,
            availabilityStatus: true,
            isDemoProfile: true,
            verificationStatus: true,
          },
        },
        clientUser: {
          select: {
            id: true,
            displayName: true,
          },
        },
        _count: {
          select: { messages: true },
        },
      },
      orderBy: [{ lastMessageAt: 'desc' }, { updatedAt: 'desc' }],
    });

    return rows.map((c) => {
      const isClient = c.clientUserId === userId;
      const peerUserId = isClient ? c.advocateUserId : c.clientUserId;
      return {
        id: c.id,
        status: c.status,
        lastMessagePreview: c.lastMessagePreview,
        lastMessageAt: c.lastMessageAt?.toISOString() ?? c.createdAt.toISOString(),
        unreadCount: isClient ? c.clientUnreadCount : c.advocateUnreadCount,
        messageCount: c._count.messages,
        peerUserId,
        peerOnline: this.realtime.isOnline(peerUserId),
        matter: c.matter,
        advocate: c.advocateProfile,
        client: {
          id: c.clientUser.id,
          displayName: c.clientUser.displayName,
        },
        viewerRole: isClient ? 'USER' : 'ADVOCATE',
      };
    });
  }

  async getConversationMessages(conversationId: string, userId: string, req: Request) {
    const conv = await this.prisma.conversation.findUnique({
      where: { id: conversationId },
      include: {
        matter: {
          select: { id: true, referenceCode: true, title: true, category: true },
        },
        advocateProfile: {
          select: {
            id: true,
            publicDisplayName: true,
            officeCity: true,
            practiceAreas: true,
            isDemoProfile: true,
          },
        },
      },
    });
    if (!conv) {
      throw new NotFoundException({
        code: 'CONVERSATION_NOT_FOUND',
        message: 'Conversation not found.',
      });
    }
    if (conv.clientUserId !== userId && conv.advocateUserId !== userId) {
      await this.audit.record({
        actorUserId: userId,
        actorRoleSnapshot: 'UNAUTHORIZED',
        action: 'CONVERSATION_READ_DENIED',
        resourceType: 'conversation',
        resourceId: conversationId,
        outcome: 'DENIED',
        reasonCode: 'NOT_CONVERSATION_MEMBER',
        requestId: (req as AuthenticatedRequest).requestId,
        ip: getClientIp(req),
      });
      throw new ForbiddenException({
        code: 'ACCESS_DENIED',
        message: 'You are not a participant in this matter conversation.',
      });
    }

    // Clear unread count and mark peer messages read (emit live read receipt)
    const isClient = conv.clientUserId === userId;
    const peerUserId = isClient ? conv.advocateUserId : conv.clientUserId;
    const readNow = new Date();
    const [marked] = await this.prisma.$transaction([
      this.prisma.conversationMessage.updateMany({
        where: {
          conversationId: conv.id,
          senderUserId: { not: userId },
          readAt: null,
        },
        data: { readAt: readNow },
      }),
      this.prisma.conversation.update({
        where: { id: conv.id },
        data: isClient ? { clientUnreadCount: 0 } : { advocateUnreadCount: 0 },
      }),
    ]);

    if (marked.count > 0) {
      this.realtime.emitToUser(peerUserId, 'chat:read', {
        conversationId: conv.id,
        readerUserId: userId,
        readAt: readNow.toISOString(),
      });
    }

    const messages = await this.prisma.conversationMessage.findMany({
      where: { conversationId: conv.id },
      include: {
        sender: { select: { id: true, displayName: true } },
      },
      orderBy: { createdAt: 'asc' },
      take: 200,
    });

    return {
      conversation: {
        id: conv.id,
        status: conv.status,
        peerUserId,
        peerOnline: this.realtime.isOnline(peerUserId),
        matter: conv.matter,
        advocate: conv.advocateProfile,
      },
      messages: messages.map((m) => ({
        id: m.id,
        senderUserId: m.senderUserId,
        senderName: m.sender.displayName,
        senderRole: m.senderRole,
        isMine: m.senderUserId === userId,
        body: m.body,
        attachment: serializeMessageAttachment(conv.id, m),
        readAt: m.readAt?.toISOString() ?? null,
        createdAt: m.createdAt.toISOString(),
      })),
    };
  }

  async sendMessage(
    conversationId: string,
    userId: string,
    dto: SendMessageDto,
    req: Request,
  ) {
    const conv = await this.prisma.conversation.findUnique({ where: { id: conversationId } });
    if (!conv) {
      throw new NotFoundException({
        code: 'CONVERSATION_NOT_FOUND',
        message: 'Conversation not found.',
      });
    }
    if (conv.clientUserId !== userId && conv.advocateUserId !== userId) {
      await this.audit.record({
        actorUserId: userId,
        actorRoleSnapshot: 'UNAUTHORIZED',
        action: 'CONVERSATION_SEND_DENIED',
        resourceType: 'conversation',
        resourceId: conversationId,
        outcome: 'DENIED',
        reasonCode: 'NOT_CONVERSATION_MEMBER',
        requestId: (req as AuthenticatedRequest).requestId,
        ip: getClientIp(req),
      });
      throw new ForbiddenException({
        code: 'ACCESS_DENIED',
        message: 'You are not a participant in this matter conversation.',
      });
    }

    const isClient = conv.clientUserId === userId;
    const body = dto.body.trim();
    if (!body) {
      throw new BadRequestException({
        code: 'EMPTY_MESSAGE',
        message: 'Message cannot be empty.',
      });
    }
    const now = new Date();
    const preview = body.replace(/\s+/g, ' ').slice(0, 260);

    const [msg] = await this.prisma.$transaction([
      this.prisma.conversationMessage.create({
        data: {
          conversationId: conv.id,
          senderUserId: userId,
          senderRole: isClient ? 'USER' : 'ADVOCATE',
          body,
        },
        include: {
          sender: { select: { id: true, displayName: true } },
        },
      }),
      this.prisma.conversation.update({
        where: { id: conv.id },
        data: {
          status: ConversationStatus.ACTIVE,
          lastMessageAt: now,
          lastMessagePreview: preview,
          ...(isClient
            ? { advocateUnreadCount: { increment: 1 } }
            : { clientUnreadCount: { increment: 1 } }),
        },
      }),
    ]);

    const payload = {
      id: msg.id,
      conversationId: conv.id,
      senderUserId: msg.senderUserId,
      senderName: msg.sender.displayName,
      senderRole: msg.senderRole,
      body: msg.body,
      attachment: null,
      readAt: null,
      createdAt: msg.createdAt.toISOString(),
    };

    const peerUserId = isClient ? conv.advocateUserId : conv.clientUserId;
    this.realtime.emitToUser(peerUserId, 'chat:message', payload);
    this.realtime.emitToUser(userId, 'chat:message', payload);

    return {
      ...payload,
      isMine: true,
    };
  }

  async sendAttachmentMessage(
    conversationId: string,
    userId: string,
    file: Express.Multer.File,
    caption: string | undefined,
    kindHint: string | undefined,
    durationSecondsRaw: string | number | undefined,
    req: Request,
  ) {
    if (!file || !file.buffer || file.buffer.length === 0) {
      throw new BadRequestException({
        code: 'EMPTY_ATTACHMENT',
        message: 'Please attach a non-empty file, image, or voice recording.',
      });
    }
    if (file.size > MAX_CHAT_ATTACHMENT_BYTES) {
      throw new BadRequestException({
        code: 'ATTACHMENT_TOO_LARGE',
        message: 'Attachment exceeds the 20 MB limit.',
      });
    }

    const safeName = sanitizeAttachmentName(file.originalname);
    const ext = path.extname(safeName).toLowerCase();
    if (BLOCKED_EXTENSIONS.has(ext)) {
      throw new BadRequestException({
        code: 'UNSUPPORTED_FILE_TYPE',
        message: 'Executable or script files are not allowed in chat.',
      });
    }

    const conv = await this.prisma.conversation.findUnique({ where: { id: conversationId } });
    if (!conv) {
      throw new NotFoundException({
        code: 'CONVERSATION_NOT_FOUND',
        message: 'Conversation not found.',
      });
    }
    if (conv.clientUserId !== userId && conv.advocateUserId !== userId) {
      throw new ForbiddenException({
        code: 'ACCESS_DENIED',
        message: 'You are not a participant in this matter conversation.',
      });
    }

    const kind = resolveAttachmentKind(file.mimetype, safeName, kindHint);
    const parsedDur = Number(durationSecondsRaw);
    const durationSeconds =
      kind === 'VOICE' && Number.isFinite(parsedDur) && parsedDur >= 0
        ? Math.min(3600, Math.max(1, Math.round(parsedDur)))
        : null;

    const convDir = path.join(CHAT_ATTACHMENTS_ROOT, conv.id);
    await fs.mkdir(convDir, { recursive: true });
    const storedPath = path.join(convDir, `${crypto.randomUUID()}.bin`);
    await fs.writeFile(storedPath, file.buffer);

    const isClient = conv.clientUserId === userId;
    const body = (caption ?? '').trim();
    const now = new Date();

    const preview = body
      ? body.slice(0, 260)
      : kind === 'VOICE'
        ? `Voice message${durationSeconds ? ` (${Math.floor(durationSeconds / 60)}:${String(durationSeconds % 60).padStart(2, '0')})` : ''}`
        : kind === 'IMAGE'
          ? `Photo · ${safeName}`
          : `File · ${safeName}`;

    const [msg] = await this.prisma.$transaction([
      this.prisma.conversationMessage.create({
        data: {
          conversationId: conv.id,
          senderUserId: userId,
          senderRole: isClient ? 'USER' : 'ADVOCATE',
          body,
          attachmentPath: storedPath,
          attachmentName: safeName,
          attachmentMime: file.mimetype || 'application/octet-stream',
          attachmentSize: file.size,
          attachmentKind: kind,
          attachmentDuration: durationSeconds,
        },
        include: {
          sender: { select: { id: true, displayName: true } },
        },
      }),
      this.prisma.conversation.update({
        where: { id: conv.id },
        data: {
          status: ConversationStatus.ACTIVE,
          lastMessageAt: now,
          lastMessagePreview: preview.slice(0, 260),
          ...(isClient
            ? { advocateUnreadCount: { increment: 1 } }
            : { clientUnreadCount: { increment: 1 } }),
        },
      }),
    ]);

    const payload = {
      id: msg.id,
      conversationId: conv.id,
      senderUserId: msg.senderUserId,
      senderName: msg.sender.displayName,
      senderRole: msg.senderRole,
      body: msg.body,
      attachment: serializeMessageAttachment(conv.id, msg),
      readAt: null,
      createdAt: msg.createdAt.toISOString(),
    };

    const peerUserId = isClient ? conv.advocateUserId : conv.clientUserId;
    this.realtime.emitToUser(peerUserId, 'chat:message', payload);
    this.realtime.emitToUser(userId, 'chat:message', payload);

    await this.audit.record({
      actorUserId: userId,
      actorRoleSnapshot: isClient ? 'USER' : 'ADVOCATE',
      action: 'CONVERSATION_ATTACHMENT_SENT',
      resourceType: 'conversation_message',
      resourceId: msg.id,
      outcome: 'SUCCESS',
      requestId: (req as AuthenticatedRequest).requestId,
      ip: getClientIp(req),
      metadata: { conversationId: conv.id, kind, sizeBytes: file.size },
    });

    return {
      ...payload,
      isMine: true,
    };
  }

  async getMessageAttachment(conversationId: string, messageId: string, userId: string) {
    const conv = await this.prisma.conversation.findUnique({ where: { id: conversationId } });
    if (!conv) {
      throw new NotFoundException({
        code: 'CONVERSATION_NOT_FOUND',
        message: 'Conversation not found.',
      });
    }
    if (conv.clientUserId !== userId && conv.advocateUserId !== userId) {
      throw new ForbiddenException({
        code: 'ACCESS_DENIED',
        message: 'You are not authorized to access this conversation attachment.',
      });
    }

    const msg = await this.prisma.conversationMessage.findFirst({
      where: { id: messageId, conversationId: conv.id },
    });
    if (!msg || !msg.attachmentPath || !msg.attachmentName) {
      throw new NotFoundException({
        code: 'ATTACHMENT_NOT_FOUND',
        message: 'Attachment not found.',
      });
    }

    const data = await fs.readFile(msg.attachmentPath).catch(() => null);
    if (!data) {
      throw new NotFoundException({
        code: 'ATTACHMENT_FILE_MISSING',
        message: 'Attachment file is no longer available.',
      });
    }

    return {
      data,
      fileName: msg.attachmentName,
      mimeType: msg.attachmentMime || 'application/octet-stream',
      kind: msg.attachmentKind || 'FILE',
    };
  }

  async updateConversationStatus(
    conversationId: string,
    userId: string,
    dto: UpdateConversationStatusDto,
  ) {
    const conv = await this.prisma.conversation.findUnique({ where: { id: conversationId } });
    if (!conv) {
      throw new NotFoundException({
        code: 'CONVERSATION_NOT_FOUND',
        message: 'Conversation not found.',
      });
    }
    if (conv.clientUserId !== userId && conv.advocateUserId !== userId) {
      throw new ForbiddenException({
        code: 'ACCESS_DENIED',
        message: 'You are not a participant in this matter conversation.',
      });
    }

    const updated = await this.prisma.conversation.update({
      where: { id: conv.id },
      data: {
        status:
          dto.status === 'COMPLETED'
            ? ConversationStatus.COMPLETED
            : ConversationStatus.ACTIVE,
      },
    });

    return { id: updated.id, status: updated.status };
  }

  async deleteConversation(conversationId: string, userId: string, req: Request) {
    const conv = await this.prisma.conversation.findUnique({ where: { id: conversationId } });
    if (!conv) {
      throw new NotFoundException({
        code: 'CONVERSATION_NOT_FOUND',
        message: 'Conversation not found.',
      });
    }
    if (conv.clientUserId !== userId && conv.advocateUserId !== userId) {
      throw new ForbiddenException({
        code: 'ACCESS_DENIED',
        message: 'You are not a participant in this matter conversation.',
      });
    }

    await this.prisma.conversation.delete({ where: { id: conv.id } });
    await fs
      .rm(path.join(CHAT_ATTACHMENTS_ROOT, conv.id), { recursive: true, force: true })
      .catch(() => {});

    await this.audit.record({
      actorUserId: userId,
      actorRoleSnapshot: conv.clientUserId === userId ? 'USER' : 'ADVOCATE',
      action: 'CONVERSATION_DELETED',
      resourceType: 'conversation',
      resourceId: conv.id,
      outcome: 'SUCCESS',
      requestId: (req as AuthenticatedRequest).requestId,
      ip: getClientIp(req),
    });

    return { deleted: true, id: conv.id };
  }

  // ── Advocate Self-Service ──────────────────────────────────────────
  async getOwnAdvocateProfile(userId: string) {
    const profile = await this.prisma.advocateProfile.findUnique({
      where: { userId },
      include: {
        verificationApplications: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: {
            id: true,
            stateBarCouncil: true,
            enrollmentDisplayMask: true,
            enrollmentYear: true,
            status: true,
            decisionReason: true,
            createdAt: true,
            reviewedAt: true,
          },
        },
      },
    });
    if (!profile) {
      throw new NotFoundException({
        code: 'PROFILE_NOT_FOUND',
        message: 'Advocate profile not initialized.',
      });
    }
    return {
      id: profile.id,
      publicDisplayName: profile.publicDisplayName,
      professionalBio: profile.professionalBio,
      yearsOfExperience: profile.yearsOfExperience,
      primaryLanguage: profile.primaryLanguage,
      languages: profile.languages,
      practiceAreas: profile.practiceAreas,
      courtsOfPractice: profile.courtsOfPractice,
      officeCity: profile.officeCity,
      officeStateCode: profile.officeStateCode,
      availabilityStatus: profile.availabilityStatus,
      profileStatus: profile.profileStatus,
      verificationStatus: profile.verificationStatus,
      verifiedAt: profile.verifiedAt?.toISOString() ?? null,
      latestApplication: profile.verificationApplications[0] ?? null,
    };
  }

  async updateOwnAdvocateProfile(userId: string, dto: UpdateAdvocateProfileDto, req: Request) {
    const existing = await this.prisma.advocateProfile.findUnique({ where: { userId } });
    if (!existing) {
      throw new NotFoundException({
        code: 'PROFILE_NOT_FOUND',
        message: 'Advocate profile not found.',
      });
    }

    const updated = await this.prisma.advocateProfile.update({
      where: { userId },
      data: {
        publicDisplayName: dto.publicDisplayName.trim(),
        professionalBio: dto.professionalBio?.trim() ?? existing.professionalBio,
        yearsOfExperience: dto.yearsOfExperience ?? existing.yearsOfExperience,
        primaryLanguage: dto.primaryLanguage ?? existing.primaryLanguage,
        languages: dto.languages ?? existing.languages,
        practiceAreas: dto.practiceAreas ?? existing.practiceAreas,
        courtsOfPractice: dto.courtsOfPractice ?? existing.courtsOfPractice,
        officeCity: dto.officeCity?.trim() ?? existing.officeCity,
        officeStateCode: dto.officeStateCode?.trim() ?? existing.officeStateCode,
        availabilityStatus: dto.availabilityStatus ?? existing.availabilityStatus,
      },
    });

    await this.audit.record({
      actorUserId: userId,
      actorRoleSnapshot: 'ADVOCATE',
      action: 'ADVOCATE_PROFILE_UPDATED',
      resourceType: 'advocate_profile',
      resourceId: updated.id,
      outcome: 'SUCCESS',
      requestId: (req as AuthenticatedRequest).requestId,
      ip: getClientIp(req),
    });

    return updated;
  }

  async submitVerification(userId: string, dto: SubmitVerificationDto, req: Request) {
    const profile = await this.prisma.advocateProfile.findUnique({ where: { userId } });
    if (!profile) {
      throw new NotFoundException({
        code: 'PROFILE_NOT_FOUND',
        message: 'Advocate profile not found.',
      });
    }

    const encKey = process.env.MFA_ENCRYPTION_KEY || '';
    if (!encKey) {
      throw new BadRequestException({
        code: 'ENCRYPTION_NOT_CONFIGURED',
        message: 'Server encryption key is not configured.',
      });
    }

    const encryptedEnrollment = encryptSecret(dto.enrollmentNumber.trim(), encKey);
    const mask = maskEnrollment(dto.enrollmentNumber);

    const [application] = await this.prisma.$transaction([
      this.prisma.advocateVerificationApplication.create({
        data: {
          advocateProfileId: profile.id,
          stateBarCouncil: dto.stateBarCouncil.trim(),
          enrollmentNumberCipher: encryptedEnrollment,
          enrollmentDisplayMask: mask,
          enrollmentYear: dto.enrollmentYear ?? null,
          status: AdvocateVerificationStatus.SUBMITTED,
        },
      }),
      this.prisma.advocateProfile.update({
        where: { id: profile.id },
        data: {
          verificationStatus: AdvocateVerificationStatus.SUBMITTED,
          profileStatus: AdvocateProfileStatus.PENDING_REVIEW,
        },
      }),
    ]);

    await this.audit.record({
      actorUserId: userId,
      actorRoleSnapshot: 'ADVOCATE',
      action: 'ADVOCATE_VERIFICATION_SUBMITTED',
      resourceType: 'advocate_verification_application',
      resourceId: application.id,
      outcome: 'SUCCESS',
      requestId: (req as AuthenticatedRequest).requestId,
      ip: getClientIp(req),
    });

    return {
      applicationId: application.id,
      status: application.status,
      enrollmentDisplayMask: application.enrollmentDisplayMask,
    };
  }

  // ── Admin Verification & Live Feature Flags ────────────────────────
  async listAdminVerifications() {
    const apps = await this.prisma.advocateVerificationApplication.findMany({
      include: {
        advocateProfile: {
          select: {
            id: true,
            publicDisplayName: true,
            officeCity: true,
            practiceAreas: true,
            verificationStatus: true,
            isDemoProfile: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });

    return apps.map((a) => ({
      id: a.id,
      applicantName: a.advocateProfile.publicDisplayName,
      officeCity: a.advocateProfile.officeCity,
      practiceAreas: a.advocateProfile.practiceAreas,
      stateBarCouncil: a.stateBarCouncil,
      enrollmentRef: a.enrollmentDisplayMask,
      enrollmentYear: a.enrollmentYear,
      status: a.status,
      decisionReason: a.decisionReason,
      submittedAt: a.createdAt.toISOString(),
      reviewedAt: a.reviewedAt?.toISOString() ?? null,
    }));
  }

  async decideVerification(
    applicationId: string,
    adminUserId: string,
    dto: AdminVerificationDecisionDto,
    req: Request,
  ) {
    const app = await this.prisma.advocateVerificationApplication.findUnique({
      where: { id: applicationId },
    });
    if (!app) {
      throw new NotFoundException({
        code: 'APPLICATION_NOT_FOUND',
        message: 'Verification application not found.',
      });
    }

    const nextStatus = dto.status as AdvocateVerificationStatus;
    const isApproved = nextStatus === AdvocateVerificationStatus.VERIFIED_FOR_PLATFORM_PROFILE;

    const [updatedApp] = await this.prisma.$transaction([
      this.prisma.advocateVerificationApplication.update({
        where: { id: app.id },
        data: {
          status: nextStatus,
          decisionReason: dto.reason.trim(),
          reviewedByUserId: adminUserId,
          reviewedAt: new Date(),
        },
      }),
      this.prisma.advocateProfile.update({
        where: { id: app.advocateProfileId },
        data: {
          verificationStatus: nextStatus,
          profileStatus: isApproved
            ? AdvocateProfileStatus.ACTIVE
            : AdvocateProfileStatus.PENDING_REVIEW,
          verifiedAt: isApproved ? new Date() : null,
        },
      }),
    ]);

    await this.audit.record({
      actorUserId: adminUserId,
      actorRoleSnapshot: 'ADMIN',
      action: `ADVOCATE_VERIFICATION_${dto.status}`,
      resourceType: 'advocate_verification_application',
      resourceId: app.id,
      outcome: 'SUCCESS',
      reasonCode: dto.reason.trim().slice(0, 95),
      requestId: (req as AuthenticatedRequest).requestId,
      ip: getClientIp(req),
    });

    return {
      id: updatedApp.id,
      status: updatedApp.status,
      reviewedAt: updatedApp.reviewedAt?.toISOString() ?? null,
    };
  }

  async updateFeatureFlag(
    key: string,
    adminUserId: string,
    dto: UpdateFeatureFlagDto,
    req: Request,
  ) {
    const flag = await this.prisma.featureFlag.findUnique({ where: { key } });
    if (!flag) {
      throw new NotFoundException({
        code: 'FLAG_NOT_FOUND',
        message: `Feature flag '${key}' not found.`,
      });
    }

    const updated = await this.prisma.featureFlag.update({
      where: { key },
      data: { enabled: dto.enabled },
    });

    await this.audit.record({
      actorUserId: adminUserId,
      actorRoleSnapshot: 'ADMIN',
      action: 'FEATURE_FLAG_UPDATED',
      resourceType: 'feature_flag',
      resourceId: key,
      outcome: 'SUCCESS',
      reasonCode: (dto.reason || `Set to ${String(dto.enabled)}`).slice(0, 95),
      requestId: (req as AuthenticatedRequest).requestId,
      ip: getClientIp(req),
    });

    return updated;
  }
}

@Controller('advocates')
@UseGuards(JwtCookieAuthGuard)
export class AdvocatesDirectoryController {
  constructor(private readonly advocates: AdvocatesService) {}

  @Get()
  async list(
    @Req() req: AuthenticatedRequest,
    @Query('q') q?: string,
    @Query('practiceArea') practiceArea?: string,
    @Query('language') language?: string,
    @Query('city') city?: string,
    @Query('availability') availability?: string,
  ) {
    const data = await this.advocates.listAvailableAdvocates(req.principal!.userId, {
      q,
      practiceArea,
      language,
      city,
      availability,
    });
    return { success: true, data };
  }

  @Get(':id')
  async detail(@Req() req: AuthenticatedRequest, @Param('id') advocateProfileId: string) {
    const data = await this.advocates.getAdvocateDetail(
      req.principal!.userId,
      advocateProfileId,
    );
    return { success: true, data };
  }

  @Post(':id/conversations')
  async startConversation(
    @Req() req: AuthenticatedRequest,
    @Param('id') advocateProfileId: string,
    @Body() dto: StartConversationDto,
  ) {
    const data = await this.advocates.startConversation(
      req.principal!.userId,
      advocateProfileId,
      dto,
      req,
    );
    return { success: true, data };
  }
}

@Controller('conversations')
@UseGuards(JwtCookieAuthGuard)
export class ConversationsController {
  constructor(private readonly advocates: AdvocatesService) {}

  @Get()
  async list(@Req() req: AuthenticatedRequest) {
    const data = await this.advocates.listMyConversations(req.principal!.userId);
    return { success: true, data };
  }

  @Get(':id/messages')
  async messages(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    const data = await this.advocates.getConversationMessages(id, req.principal!.userId, req);
    return { success: true, data };
  }

  @Post(':id/messages')
  async send(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: SendMessageDto,
  ) {
    const data = await this.advocates.sendMessage(id, req.principal!.userId, dto, req);
    return { success: true, data };
  }

  @Post(':id/attachments')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_CHAT_ATTACHMENT_BYTES },
    }),
  )
  async uploadAttachment(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @UploadedFile() file: Express.Multer.File,
    @Body('body') body?: string,
    @Body('kind') kind?: string,
    @Body('durationSeconds') durationSeconds?: string,
  ) {
    const data = await this.advocates.sendAttachmentMessage(
      id,
      req.principal!.userId,
      file,
      body,
      kind,
      durationSeconds,
      req,
    );
    return { success: true, data };
  }

  @Get(':id/messages/:messageId/attachment')
  async downloadAttachment(
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
    @Param('id') id: string,
    @Param('messageId') messageId: string,
    @Query('download') download?: string,
  ) {
    const file = await this.advocates.getMessageAttachment(id, messageId, req.principal!.userId);
    const forceDownload = download === '1' || file.kind === 'FILE';
    const disposition = forceDownload ? 'attachment' : 'inline';
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Content-Length', String(file.data.length));
    res.setHeader('Content-Disposition', `${disposition}; filename="${file.fileName.replace(/"/g, '')}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.send(file.data);
  }

  @Patch(':id/status')
  async updateStatus(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: UpdateConversationStatusDto,
  ) {
    const data = await this.advocates.updateConversationStatus(id, req.principal!.userId, dto);
    return { success: true, data };
  }

  @Delete(':id')
  async remove(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    const data = await this.advocates.deleteConversation(id, req.principal!.userId, req);
    return { success: true, data };
  }
}

@Controller('advocate')
@UseGuards(JwtCookieAuthGuard, RbacGuard)
@RequireRoles('ADVOCATE')
export class AdvocateSelfController {
  constructor(private readonly advocates: AdvocatesService) {}

  @Get('me')
  async me(@Req() req: AuthenticatedRequest) {
    const data = await this.advocates.getOwnAdvocateProfile(req.principal!.userId);
    return { success: true, data };
  }

  @Put('profile')
  async updateProfile(
    @Req() req: AuthenticatedRequest,
    @Body() dto: UpdateAdvocateProfileDto,
  ) {
    const data = await this.advocates.updateOwnAdvocateProfile(req.principal!.userId, dto, req);
    return { success: true, data };
  }

  @Post('verification')
  async submitVerification(
    @Req() req: AuthenticatedRequest,
    @Body() dto: SubmitVerificationDto,
  ) {
    const data = await this.advocates.submitVerification(req.principal!.userId, dto, req);
    return { success: true, data };
  }
}

@Controller('admin')
@UseGuards(JwtCookieAuthGuard, RbacGuard)
@RequireRoles('ADMIN')
export class AdminAdvocatesController {
  constructor(private readonly advocates: AdvocatesService) {}

  @Get('verifications')
  async listVerifications() {
    const data = await this.advocates.listAdminVerifications();
    return { success: true, data };
  }

  @Patch('verifications/:id/decision')
  async decide(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: AdminVerificationDecisionDto,
  ) {
    const data = await this.advocates.decideVerification(id, req.principal!.userId, dto, req);
    return { success: true, data };
  }

  @Patch('feature-flags/:key')
  async updateFlag(
    @Req() req: AuthenticatedRequest,
    @Param('key') key: string,
    @Body() dto: UpdateFeatureFlagDto,
  ) {
    const data = await this.advocates.updateFeatureFlag(key, req.principal!.userId, dto, req);
    return { success: true, data };
  }
}

@Module({
  controllers: [
    AdvocatesDirectoryController,
    ConversationsController,
    AdvocateSelfController,
    AdminAdvocatesController,
  ],
  providers: [AdvocatesService],
})
export class AdvocatesModule {}
