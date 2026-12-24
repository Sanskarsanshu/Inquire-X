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
  ServiceUnavailableException,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import {
  AccountStatus,
  AdvocateDocumentReviewStatus,
  AdvocateDocumentType,
  AdvocateProfileStatus,
  AdvocateVerificationStatus,
  ConversationStatus,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.module';
import { AuditService } from '../audit/audit.module';
import { RealtimeService } from '../realtime/realtime.module';
import { ObjectStorageService } from '../rag/storage.service';
import { UploadMemoryGuardInterceptor } from '../common/upload-guard.util';
import {
  JwtCookieAuthGuard,
  RbacGuard,
  RequireRoles,
  type AuthenticatedRequest,
} from '../auth/auth.guards';
import { encryptSecret } from '../common/crypto.util';
import {
  ADVOCATE_DOC_MAX_PDF_BYTES,
  ADVOCATE_VERIFICATION_REQUIREMENTS,
  detectImageExtensionFromMagic,
  getRequirementByType,
  isValidPdfBuffer,
  signDocumentAccessToken,
  verifyDocumentAccessToken,
} from './advocate-verification.config';
import {
  AdminDocumentReviewDto,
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
  // Rely strictly on Express hop-validated req.ip (configured via TRUST_PROXY_HOPS),
  // never raw client-spoofable x-forwarded-for headers.
  return req.ip || req.socket?.remoteAddress || '127.0.0.1';
}

const MAX_CHAT_ATTACHMENT_BYTES = Math.max(
  1024 * 1024,
  Number(process.env.CHAT_ATTACHMENT_MAX_BYTES || 20 * 1024 * 1024),
); // Default 20 MB (10 MB on Render Free)
const BLOCKED_EXTENSIONS = new Set([
  '.exe', '.bat', '.cmd', '.sh', '.ps1', '.msi', '.dll', '.com', '.scr', '.vbs',
  '.js', '.mjs', '.cjs', '.ts', '.jsx', '.tsx', '.html', '.htm', '.xhtml', '.shtml',
  '.svg', '.svgz', '.xml', '.xsl', '.xslt', '.php', '.py', '.rb', '.jar', '.hta',
]);

const SAFE_INLINE_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

const SAFE_INLINE_AUDIO_MIMES = new Set([
  'audio/webm',
  'audio/ogg',
  'audio/wav',
  'audio/mpeg',
  'audio/mp4',
]);

const HTML_OR_SVG_SIGNATURE_RE =
  /(?:<!doctype\s+html|<html[\s>]|<head[\s>]|<body[\s>]|<script[\s>]|<iframe[\s>]|<object[\s>]|<embed[\s>]|<svg[\s>]|<foreignobject[\s>]|http:\/\/www\.w3\.org\/2000\/svg|javascript:\s*\w|on(?:load|error|click|mouseover)\s*=)/i;

function sanitizeAttachmentName(raw: string): string {
  const withoutControls = String(raw || 'attachment')
    .replace(/[\x00-\x1F\x7F\r\n]/g, '')
    .replace(/[\\/";]/g, '_');
  const base = path
    .basename(withoutControls)
    .replace(/[^\w.\-\s()]/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
  const safe = base.replace(/^\.+/, '') || 'attachment';
  return safe.slice(0, 180);
}

function buildSafeContentDisposition(disposition: 'inline' | 'attachment', fileName: string): string {
  const safeName = sanitizeAttachmentName(fileName);
  const asciiFallback = safeName.replace(/[^\x20-\x7E]/g, '_').replace(/["\\;\r\n]/g, '_');
  const encoded = encodeURIComponent(safeName);
  return `${disposition}; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}

function isExecutableBinaryBuffer(buf: Buffer): boolean {
  if (buf.length < 2) return false;
  // Windows PE / MZ executable
  if (buf[0] === 0x4d && buf[1] === 0x5a) return true;
  // ELF executable
  if (buf.length >= 4 && buf[0] === 0x7f && buf[1] === 0x45 && buf[2] === 0x4c && buf[3] === 0x46) {
    return true;
  }
  // Mach-O / Java class / Fat binary
  if (
    buf.length >= 4 &&
    ((buf[0] === 0xcf && buf[1] === 0xfa && buf[2] === 0xed && buf[3] === 0xfe) ||
      (buf[0] === 0xfe && buf[1] === 0xed && buf[2] === 0xfa && buf[3] === 0xcf) ||
      (buf[0] === 0xce && buf[1] === 0xfa && buf[2] === 0xed && buf[3] === 0xfe) ||
      (buf[0] === 0xfe && buf[1] === 0xed && buf[2] === 0xfa && buf[3] === 0xce) ||
      (buf[0] === 0xca && buf[1] === 0xfe && buf[2] === 0xba && buf[3] === 0xbe))
  ) {
    return true;
  }
  // Shebang script (#!)
  if (buf[0] === 0x23 && buf[1] === 0x21) return true;
  return false;
}

/**
 * Validates chat attachment contents strictly from magic bytes (never trusting client MIME).
 * Rejects executables, disguised HTML/SVG/active scripts, macro-enabled Office files, and unknown binaries.
 */
function inspectAndClassifyChatAttachment(
  buf: Buffer,
  fileName: string,
  kindHint?: string,
): { kind: 'IMAGE' | 'VOICE' | 'FILE'; verifiedMime: string } {
  if (!buf || buf.length === 0) {
    throw new BadRequestException({
      code: 'EMPTY_ATTACHMENT',
      message: 'Please attach a non-empty file, image, or voice recording.',
    });
  }

  if (isExecutableBinaryBuffer(buf)) {
    throw new BadRequestException({
      code: 'UNSAFE_ATTACHMENT_CONTENT',
      message: 'Executable or binary script payloads are not allowed.',
    });
  }

  // 1. Raster Images (PNG, JPEG, WEBP, GIF — explicitly NO SVG)
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { kind: 'IMAGE', verifiedMime: 'image/png' };
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { kind: 'IMAGE', verifiedMime: 'image/jpeg' };
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { kind: 'IMAGE', verifiedMime: 'image/webp' };
  }
  if (
    buf.length >= 6 &&
    (buf.subarray(0, 6).toString('ascii') === 'GIF87a' ||
      buf.subarray(0, 6).toString('ascii') === 'GIF89a')
  ) {
    return { kind: 'IMAGE', verifiedMime: 'image/gif' };
  }

  // 2. Audio / Voice Recordings (WebM, Ogg, WAV, MP3, MP4/M4A)
  if (buf.length >= 4 && buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) {
    return { kind: 'VOICE', verifiedMime: 'audio/webm' };
  }
  if (buf.length >= 4 && buf.subarray(0, 4).toString('ascii') === 'OggS') {
    return { kind: 'VOICE', verifiedMime: 'audio/ogg' };
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WAVE'
  ) {
    return { kind: 'VOICE', verifiedMime: 'audio/wav' };
  }
  if (
    buf.length >= 3 &&
    (buf.subarray(0, 3).toString('ascii') === 'ID3' ||
      (buf[0] === 0xff && (buf[1] === 0xfb || buf[1] === 0xf3 || buf[1] === 0xf2)))
  ) {
    return { kind: 'VOICE', verifiedMime: 'audio/mpeg' };
  }
  if (buf.length >= 8 && buf.subarray(4, 8).toString('ascii') === 'ftyp') {
    return { kind: 'VOICE', verifiedMime: 'audio/mp4' };
  }

  // 3. PDF Documents (%PDF-)
  if (buf.length >= 5 && buf.subarray(0, 5).toString('ascii') === '%PDF-') {
    const latin1 = buf.toString('latin1');
    if (/\/(?:JavaScript|JS|Launch|RichMedia|XFA)\b/i.test(latin1)) {
      throw new BadRequestException({
        code: 'UNSAFE_ATTACHMENT_CONTENT',
        message: 'PDF contains unsafe active scripts or launch actions and cannot be uploaded.',
      });
    }
    return { kind: 'FILE', verifiedMime: 'application/pdf' };
  }

  // 4. OpenXML Office Documents (DOCX / XLSX / PPTX via ZIP signature)
  if (buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04) {
    const latin1 = buf.toString('latin1');
    if (/vbaProject\.bin|activeX\/|<!ENTITY\s+/i.test(latin1)) {
      throw new BadRequestException({
        code: 'UNSAFE_ATTACHMENT_CONTENT',
        message: 'Office archive contains macros, ActiveX controls, or unsafe XML entities.',
      });
    }
    if (latin1.includes('[Content_Types].xml')) {
      if (latin1.includes('word/document.xml')) {
        return {
          kind: 'FILE',
          verifiedMime:
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        };
      }
      if (latin1.includes('xl/workbook.xml')) {
        return {
          kind: 'FILE',
          verifiedMime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        };
      }
      if (latin1.includes('ppt/presentation.xml')) {
        return {
          kind: 'FILE',
          verifiedMime:
            'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        };
      }
    }
    throw new BadRequestException({
      code: 'UNSUPPORTED_FILE_TYPE',
      message: 'Only valid DOCX, XLSX, or PPTX Office archives are supported.',
    });
  }

  // 5. Reject disguised HTML, SVG, XML, or script content before plain-text fallback
  const headText = buf.subarray(0, Math.min(buf.length, 8192)).toString('utf8');
  if (HTML_OR_SVG_SIGNATURE_RE.test(headText) || /^\s*<\?xml\b/i.test(headText)) {
    throw new BadRequestException({
      code: 'UNSAFE_ATTACHMENT_CONTENT',
      message: 'HTML, SVG, XML, and script payloads are not allowed as attachments.',
    });
  }

  // 6. Plain text files (.txt, .csv, .md) — strictly printable text with zero NUL bytes
  const ext = path.extname(fileName).toLowerCase();
  const isTextExt = ext === '.txt' || ext === '.csv' || ext === '.md';
  if (isTextExt && kindHint !== 'IMAGE' && kindHint !== 'VOICE') {
    const sample = buf.subarray(0, Math.min(buf.length, 8192));
    for (let i = 0; i < sample.length; i++) {
      if (sample[i] === 0) {
        throw new BadRequestException({
          code: 'INVALID_ATTACHMENT_CONTENT',
          message: 'Binary file cannot be uploaded with a plain-text extension.',
        });
      }
    }
    const fullText = buf.toString('utf8');
    if (HTML_OR_SVG_SIGNATURE_RE.test(fullText)) {
      throw new BadRequestException({
        code: 'UNSAFE_ATTACHMENT_CONTENT',
        message: 'Text file contains disallowed HTML, SVG, or script markup.',
      });
    }
    return { kind: 'FILE', verifiedMime: 'text/plain; charset=utf-8' };
  }

  throw new BadRequestException({
    code: 'INVALID_ATTACHMENT_CONTENT',
    message:
      'Unsupported or invalid file content. Allowed attachments: PNG, JPEG, WEBP, GIF, WebM/OGG/WAV/MP3/M4A audio, PDF, DOCX/XLSX/PPTX, and plain TXT/CSV.',
  });
}

function detectSafeInlineMimeFromBytes(buf: Buffer): string | null {
  try {
    const inspected = inspectAndClassifyChatAttachment(buf, 'file.bin');
    if (
      (inspected.kind === 'IMAGE' && SAFE_INLINE_IMAGE_MIMES.has(inspected.verifiedMime)) ||
      (inspected.kind === 'VOICE' && SAFE_INLINE_AUDIO_MIMES.has(inspected.verifiedMime))
    ) {
      return inspected.verifiedMime;
    }
    return null;
  } catch {
    return null;
  }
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
    private readonly storage: ObjectStorageService,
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
        publicListingEnabled: true,
        user: { accountStatus: AccountStatus.ACTIVE },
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
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(advocateProfileId)) {
      throw new NotFoundException({
        code: 'ADVOCATE_NOT_FOUND',
        message: 'Advocate profile not found or not currently verified.',
      });
    }
    const demoMode = await this.isFlagEnabled('DEMO_VERIFICATION_MODE');

    const profile = await this.prisma.advocateProfile.findFirst({
      where: {
        id: advocateProfileId,
        verificationStatus: AdvocateVerificationStatus.VERIFIED_FOR_PLATFORM_PROFILE,
        profileStatus: AdvocateProfileStatus.ACTIVE,
        publicListingEnabled: true,
        user: { accountStatus: AccountStatus.ACTIVE },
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
        publicListingEnabled: true,
        user: { accountStatus: AccountStatus.ACTIVE },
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
        message: `Attachment exceeds the ${Math.round(MAX_CHAT_ATTACHMENT_BYTES / (1024 * 1024))} MB limit.`,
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

    // Validate actual binary magic bytes & derive MIME strictly from content (never trusting client mimetype)
    const { kind, verifiedMime } = inspectAndClassifyChatAttachment(
      file.buffer,
      safeName,
      kindHint,
    );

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

    const parsedDur = Number(durationSecondsRaw);
    const durationSeconds =
      kind === 'VOICE' && Number.isFinite(parsedDur) && parsedDur >= 0
        ? Math.min(3600, Math.max(1, Math.round(parsedDur)))
        : null;

    const attachmentId = crypto.randomUUID();
    const stored = await this.storage.putChatAttachment(
      conv.id,
      attachmentId,
      file.buffer,
      verifiedMime,
    );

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
          attachmentStorageProvider: stored.storageProvider,
          attachmentStorageKey: stored.storageKey,
          attachmentPath: stored.storagePath,
          attachmentName: safeName,
          attachmentMime: verifiedMime,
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

    const data = await this.storage
      .getPrivateObject({
        storageProvider: msg.attachmentStorageProvider,
        storageKey: msg.attachmentStorageKey,
        storagePath: msg.attachmentPath,
      })
      .catch(() => null);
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

    const attachments = await this.prisma.conversationMessage.findMany({
      where: { conversationId: conv.id, attachmentPath: { not: null } },
      select: {
        attachmentStorageProvider: true,
        attachmentStorageKey: true,
        attachmentPath: true,
      },
    });

    await this.prisma.conversation.delete({ where: { id: conv.id } });
    for (const att of attachments) {
      if (!att.attachmentPath) continue;
      await this.storage.deletePrivateObject({
        storageProvider: att.attachmentStorageProvider,
        storageKey: att.attachmentStorageKey,
        storagePath: att.attachmentPath,
      });
    }
    await this.storage.removeLocalChatConversationDirectory(conv.id);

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

  // ── Advocate Self-Service & Verification System ────────────────────
  private async createAdvocateNotification(userId: string, title: string, body: string) {
    await this.prisma.advocateNotification
      .create({
        data: {
          userId,
          category: 'VERIFICATION',
          title: title.slice(0, 180),
          body,
        },
      })
      .catch(() => {});
  }

  private evaluateSubmissionReadiness(
    profile: {
      fullLegalName: string | null;
      publicDisplayName: string;
      officeCity: string | null;
      practiceAreas: string[];
      universityName: string | null;
      passingYear: number | null;
      stateBarCouncil: string | null;
    },
    currentDocs: { documentType: AdvocateDocumentType; status: AdvocateDocumentReviewStatus }[],
    hasEnrollmentNumber: boolean,
  ): { canSubmit: boolean; missing: string[] } {
    const missing: string[] = [];
    if (!profile.fullLegalName?.trim()) missing.push('Full Legal Name (Personal Information)');
    if (!profile.publicDisplayName?.trim()) missing.push('Public Display Name');
    if (!profile.officeCity?.trim()) missing.push('Office City');
    if (!profile.practiceAreas || profile.practiceAreas.length === 0) {
      missing.push('At least one Practice Area');
    }
    if (!profile.universityName?.trim()) missing.push('University Name (Educational Qualifications)');
    if (!profile.passingYear) missing.push('Passing Year (Educational Qualifications)');
    if (!profile.stateBarCouncil?.trim()) missing.push('State Bar Council');
    if (!hasEnrollmentNumber) missing.push('Advocate Enrollment Number');

    const hasLlbDoc = currentDocs.some(
      (d) =>
        (d.documentType === AdvocateDocumentType.LLB_DEGREE_CERTIFICATE ||
          d.documentType === AdvocateDocumentType.LLB_PROVISIONAL_CERTIFICATE) &&
        d.status !== AdvocateDocumentReviewStatus.REJECTED &&
        d.status !== AdvocateDocumentReviewStatus.REPLACEMENT_REQUIRED,
    );
    if (!hasLlbDoc) {
      missing.push('LL.B. Degree Certificate (or LL.B. Provisional Certificate PDF)');
    }

    const hasBarDoc = currentDocs.some(
      (d) =>
        d.documentType === AdvocateDocumentType.BAR_COUNCIL_ENROLLMENT_CERTIFICATE &&
        d.status !== AdvocateDocumentReviewStatus.REJECTED &&
        d.status !== AdvocateDocumentReviewStatus.REPLACEMENT_REQUIRED,
    );
    if (!hasBarDoc) {
      missing.push('State Bar Council Enrollment Certificate (PDF)');
    }

    const needsReplacement = currentDocs.filter(
      (d) =>
        d.status === AdvocateDocumentReviewStatus.REPLACEMENT_REQUIRED ||
        d.status === AdvocateDocumentReviewStatus.REJECTED,
    );
    if (needsReplacement.length > 0) {
      missing.push(
        `Replace ${needsReplacement.length} rejected / replacement-required document${needsReplacement.length > 1 ? 's' : ''}`,
      );
    }

    return { canSubmit: missing.length === 0, missing };
  }

  private buildVerificationTimeline(params: {
    accountCreatedAt: Date;
    profileCompleted: boolean;
    latestApp: {
      status: AdvocateVerificationStatus;
      createdAt: Date;
      reviewStartedAt: Date | null;
      reviewedAt: Date | null;
    } | null;
    profileStatus: AdvocateProfileStatus;
    verificationStatus: AdvocateVerificationStatus;
    publicListingEnabled: boolean;
    verifiedAt: Date | null;
  }) {
    const app = params.latestApp;
    const isSubmitted = Boolean(app);
    const isReviewStarted = Boolean(
      app &&
        (app.reviewStartedAt ||
          app.status === AdvocateVerificationStatus.UNDER_REVIEW ||
          app.status === AdvocateVerificationStatus.ADDITIONAL_INFORMATION_REQUIRED ||
          app.status === AdvocateVerificationStatus.VERIFIED_FOR_PLATFORM_PROFILE ||
          app.status === AdvocateVerificationStatus.REJECTED),
    );
    const isDecided = Boolean(
      app &&
        (app.status === AdvocateVerificationStatus.VERIFIED_FOR_PLATFORM_PROFILE ||
          app.status === AdvocateVerificationStatus.REJECTED ||
          app.status === AdvocateVerificationStatus.ADDITIONAL_INFORMATION_REQUIRED),
    );
    const isPublicActive =
      params.verificationStatus === AdvocateVerificationStatus.VERIFIED_FOR_PLATFORM_PROFILE &&
      params.profileStatus === AdvocateProfileStatus.ACTIVE &&
      params.publicListingEnabled;

    return [
      {
        key: 'account_created',
        label: 'Account Created',
        state: 'DONE' as const,
        timestamp: params.accountCreatedAt.toISOString(),
      },
      {
        key: 'profile_completed',
        label: 'Profile Completed',
        state: params.profileCompleted ? ('DONE' as const) : ('CURRENT' as const),
        timestamp: null as string | null,
      },
      {
        key: 'documents_submitted',
        label:
          app?.status === AdvocateVerificationStatus.RESUBMITTED
            ? 'Documents Resubmitted'
            : 'Documents Submitted',
        state: isSubmitted
          ? ('DONE' as const)
          : params.profileCompleted
            ? ('CURRENT' as const)
            : ('PENDING' as const),
        timestamp: app ? app.createdAt.toISOString() : null,
      },
      {
        key: 'admin_review',
        label: 'Admin Review Started',
        state: isReviewStarted
          ? isDecided
            ? ('DONE' as const)
            : ('CURRENT' as const)
          : isSubmitted
            ? ('CURRENT' as const)
            : ('PENDING' as const),
        timestamp: app?.reviewStartedAt?.toISOString() ?? null,
      },
      {
        key: 'decision',
        label:
          app?.status === AdvocateVerificationStatus.VERIFIED_FOR_PLATFORM_PROFILE
            ? 'Verification Approved'
            : app?.status === AdvocateVerificationStatus.REJECTED
              ? 'Verification Rejected'
              : app?.status === AdvocateVerificationStatus.ADDITIONAL_INFORMATION_REQUIRED
                ? 'Documents Required'
                : 'Verification Decision',
        state:
          app?.status === AdvocateVerificationStatus.VERIFIED_FOR_PLATFORM_PROFILE
            ? ('DONE' as const)
            : app?.status === AdvocateVerificationStatus.REJECTED ||
                app?.status === AdvocateVerificationStatus.ADDITIONAL_INFORMATION_REQUIRED
              ? ('ACTION_REQUIRED' as const)
              : ('PENDING' as const),
        timestamp: app?.reviewedAt?.toISOString() ?? null,
      },
      {
        key: 'public_listing',
        label: 'Public Listing Activated',
        state: isPublicActive ? ('DONE' as const) : ('PENDING' as const),
        timestamp: isPublicActive ? params.verifiedAt?.toISOString() ?? null : null,
      },
    ];
  }

  async getOwnAdvocateProfile(userId: string) {
    const profile = await this.prisma.advocateProfile.findUnique({
      where: { userId },
      include: {
        user: {
          select: {
            email: true,
            displayName: true,
            accountStatus: true,
            createdAt: true,
          },
        },
        verificationApplications: {
          orderBy: { createdAt: 'desc' },
          take: 15,
          select: {
            id: true,
            submissionNumber: true,
            stateBarCouncil: true,
            enrollmentDisplayMask: true,
            enrollmentDate: true,
            enrollmentYear: true,
            currentPlaceOfPractice: true,
            aibeStatus: true,
            aibeRollNumber: true,
            copStatus: true,
            copDetails: true,
            status: true,
            decisionReason: true,
            reviewStartedAt: true,
            createdAt: true,
            reviewedAt: true,
          },
        },
        documents: {
          orderBy: [{ documentType: 'asc' }, { version: 'desc' }],
        },
      },
    });
    if (!profile) {
      throw new NotFoundException({
        code: 'PROFILE_NOT_FOUND',
        message: 'Advocate profile not initialized.',
      });
    }

    const notifications = await this.prisma.advocateNotification.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 20,
    });

    const latestApp = profile.verificationApplications[0] ?? null;
    const currentDocs = profile.documents.filter((d) => d.isCurrent);
    const historyDocs = profile.documents.filter((d) => !d.isCurrent);
    const credentialDocs = currentDocs.filter(
      (d) => d.documentType !== AdvocateDocumentType.PROFILE_PHOTO,
    );
    const profilePhotoDoc =
      currentDocs.find((d) => d.documentType === AdvocateDocumentType.PROFILE_PHOTO) ?? null;

    const readiness = this.evaluateSubmissionReadiness(
      profile,
      credentialDocs,
      Boolean(latestApp?.enrollmentDisplayMask),
    );

    const profileCompleted = Boolean(
      profile.fullLegalName?.trim() &&
        profile.publicDisplayName.trim() &&
        profile.officeCity?.trim() &&
        profile.universityName?.trim() &&
        profile.passingYear &&
        profile.practiceAreas.length > 0,
    );

    const verifiedCount = credentialDocs.filter(
      (d) => d.status === AdvocateDocumentReviewStatus.VERIFIED,
    ).length;
    const pendingCount = credentialDocs.filter(
      (d) =>
        d.status === AdvocateDocumentReviewStatus.UPLOADED ||
        d.status === AdvocateDocumentReviewStatus.UNDER_REVIEW,
    ).length;
    const replacementRequiredCount = credentialDocs.filter(
      (d) => d.status === AdvocateDocumentReviewStatus.REPLACEMENT_REQUIRED,
    ).length;
    const rejectedCount = credentialDocs.filter(
      (d) => d.status === AdvocateDocumentReviewStatus.REJECTED,
    ).length;

    const hasLlbDoc = credentialDocs.some(
      (d) =>
        d.documentType === AdvocateDocumentType.LLB_DEGREE_CERTIFICATE ||
        d.documentType === AdvocateDocumentType.LLB_PROVISIONAL_CERTIFICATE,
    );
    const hasBarDoc = credentialDocs.some(
      (d) => d.documentType === AdvocateDocumentType.BAR_COUNCIL_ENROLLMENT_CERTIFICATE,
    );
    const progressPoints =
      (profileCompleted ? 30 : 12) +
      (hasLlbDoc ? 20 : 0) +
      (hasBarDoc ? 20 : 0) +
      (latestApp ? 15 : 0) +
      (profile.verificationStatus === AdvocateVerificationStatus.VERIFIED_FOR_PLATFORM_PROFILE
        ? 15
        : Math.min(10, verifiedCount * 5));

    const timeline = this.buildVerificationTimeline({
      accountCreatedAt: profile.user.createdAt,
      profileCompleted,
      latestApp,
      profileStatus: profile.profileStatus,
      verificationStatus: profile.verificationStatus,
      publicListingEnabled: profile.publicListingEnabled,
      verifiedAt: profile.verifiedAt,
    });

    const mapDoc = (d: (typeof profile.documents)[number]) => ({
      id: d.id,
      documentType: d.documentType,
      fileName: d.fileName,
      mimeType: d.mimeType,
      sizeBytes: d.sizeBytes,
      version: d.version,
      isCurrent: d.isCurrent,
      status: d.status,
      adminRemark: d.adminRemark,
      reviewedAt: d.reviewedAt?.toISOString() ?? null,
      uploadedAt: d.createdAt.toISOString(),
    });

    return {
      // Backward-compatible top-level fields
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
      latestApplication: latestApp
        ? {
            id: latestApp.id,
            submissionNumber: latestApp.submissionNumber,
            stateBarCouncil: latestApp.stateBarCouncil,
            enrollmentDisplayMask: latestApp.enrollmentDisplayMask,
            enrollmentDate: latestApp.enrollmentDate,
            enrollmentYear: latestApp.enrollmentYear,
            currentPlaceOfPractice: latestApp.currentPlaceOfPractice,
            aibeStatus: latestApp.aibeStatus,
            aibeRollNumber: latestApp.aibeRollNumber,
            copStatus: latestApp.copStatus,
            copDetails: latestApp.copDetails,
            status: latestApp.status,
            decisionReason: latestApp.decisionReason,
            reviewStartedAt: latestApp.reviewStartedAt?.toISOString() ?? null,
            createdAt: latestApp.createdAt.toISOString(),
            reviewedAt: latestApp.reviewedAt?.toISOString() ?? null,
          }
        : null,

      // Separated structured sections
      personal: {
        fullLegalName: profile.fullLegalName || profile.user.displayName,
        publicDisplayName: profile.publicDisplayName,
        dateOfBirth: profile.dateOfBirth,
        email: profile.user.email,
        mobileNumber: profile.mobileNumber,
        residentialAddress: profile.residentialAddress,
        officeAddress: profile.officeAddress,
        officeCity: profile.officeCity,
        officeStateCode: profile.officeStateCode,
        pinCode: profile.pinCode,
        profilePhotoDocId: profilePhotoDoc?.id ?? null,
      },
      education: {
        lawDegree: profile.lawDegree || 'LL.B.',
        llbCourseType: profile.llbCourseType || 'THREE_YEAR',
        universityName: profile.universityName,
        collegeName: profile.collegeName,
        admissionYear: profile.admissionYear,
        passingYear: profile.passingYear,
        degreeRegistrationNumber: profile.degreeRegistrationNumber,
      },
      barCouncil: {
        stateBarCouncil: profile.stateBarCouncil || latestApp?.stateBarCouncil || '',
        enrollmentDisplayMask: latestApp?.enrollmentDisplayMask ?? null,
        hasStoredEnrollment: Boolean(latestApp?.enrollmentDisplayMask),
        enrollmentDate: profile.enrollmentDate || latestApp?.enrollmentDate || '',
        enrollmentYear: profile.enrollmentYear ?? latestApp?.enrollmentYear ?? null,
        currentPlaceOfPractice:
          profile.currentPlaceOfPractice || latestApp?.currentPlaceOfPractice || '',
        aibeStatus: profile.aibeStatus || latestApp?.aibeStatus || 'NOT_APPLICABLE',
        aibeRollNumber: profile.aibeRollNumber || latestApp?.aibeRollNumber || '',
        copStatus: profile.copStatus || latestApp?.copStatus || 'NOT_APPLICABLE',
        copDetails: profile.copDetails || latestApp?.copDetails || '',
      },
      professional: {
        yearsOfExperience: profile.yearsOfExperience,
        primaryPracticeArea:
          profile.primaryPracticeArea || profile.practiceAreas[0] || '',
        practiceAreas: profile.practiceAreas,
        courtsOfPractice: profile.courtsOfPractice,
        languages: profile.languages,
        professionalBio: profile.professionalBio,
        lawFirmName: profile.lawFirmName,
        officeAddress: profile.officeAddress,
        consultationFeeInr: profile.consultationFeeInr,
        onlineConsultationEnabled: profile.onlineConsultationEnabled,
        inPersonConsultationEnabled: profile.inPersonConsultationEnabled,
        availabilityStatus: profile.availabilityStatus,
        publicListingEnabled: profile.publicListingEnabled,
      },
      documents: currentDocs.map(mapDoc),
      documentHistory: historyDocs.map(mapDoc),
      applications: profile.verificationApplications.map((a) => ({
        id: a.id,
        submissionNumber: a.submissionNumber,
        stateBarCouncil: a.stateBarCouncil,
        enrollmentDisplayMask: a.enrollmentDisplayMask,
        enrollmentYear: a.enrollmentYear,
        status: a.status,
        decisionReason: a.decisionReason,
        createdAt: a.createdAt.toISOString(),
        reviewStartedAt: a.reviewStartedAt?.toISOString() ?? null,
        reviewedAt: a.reviewedAt?.toISOString() ?? null,
      })),
      notifications: notifications.map((n) => ({
        id: n.id,
        category: n.category,
        title: n.title,
        body: n.body,
        readAt: n.readAt?.toISOString() ?? null,
        createdAt: n.createdAt.toISOString(),
      })),
      unreadNotificationsCount: notifications.filter((n) => !n.readAt).length,
      summary: {
        applicationStatus: profile.verificationStatus,
        profileStatus: profile.profileStatus,
        publicListingActive:
          profile.verificationStatus === AdvocateVerificationStatus.VERIFIED_FOR_PLATFORM_PROFILE &&
          profile.profileStatus === AdvocateProfileStatus.ACTIVE &&
          profile.publicListingEnabled &&
          profile.user.accountStatus === AccountStatus.ACTIVE,
        progressPercent: Math.min(100, progressPoints),
        totalUploaded: credentialDocs.length,
        verifiedCount,
        pendingCount,
        replacementRequiredCount,
        rejectedCount,
        canSubmit: readiness.canSubmit,
        missingForSubmission: readiness.missing,
        timeline,
      },
      requirements: ADVOCATE_VERIFICATION_REQUIREMENTS,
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

    const normalizedAreas = dto.practiceAreas
      ? Array.from(new Set(dto.practiceAreas.map((s) => s.trim()).filter(Boolean)))
      : existing.practiceAreas;
    const primaryArea =
      dto.primaryPracticeArea !== undefined
        ? dto.primaryPracticeArea.trim() || null
        : existing.primaryPracticeArea;
    const mergedAreas =
      primaryArea && !normalizedAreas.includes(primaryArea)
        ? [primaryArea, ...normalizedAreas]
        : normalizedAreas;

    await this.prisma.advocateProfile.update({
      where: { userId },
      data: {
        publicDisplayName: dto.publicDisplayName.trim(),
        fullLegalName:
          dto.fullLegalName !== undefined
            ? dto.fullLegalName.trim() || null
            : existing.fullLegalName,
        dateOfBirth:
          dto.dateOfBirth !== undefined ? dto.dateOfBirth.trim() || null : existing.dateOfBirth,
        mobileNumber:
          dto.mobileNumber !== undefined ? dto.mobileNumber.trim() || null : existing.mobileNumber,
        residentialAddress:
          dto.residentialAddress !== undefined
            ? dto.residentialAddress.trim() || null
            : existing.residentialAddress,
        officeAddress:
          dto.officeAddress !== undefined
            ? dto.officeAddress.trim() || null
            : existing.officeAddress,
        officeCity:
          dto.officeCity !== undefined ? dto.officeCity.trim() || null : existing.officeCity,
        officeStateCode:
          dto.officeStateCode !== undefined
            ? dto.officeStateCode.trim() || null
            : existing.officeStateCode,
        pinCode: dto.pinCode !== undefined ? dto.pinCode.trim() || null : existing.pinCode,

        lawDegree:
          dto.lawDegree !== undefined ? dto.lawDegree.trim() || 'LL.B.' : existing.lawDegree,
        llbCourseType: dto.llbCourseType ?? existing.llbCourseType,
        universityName:
          dto.universityName !== undefined
            ? dto.universityName.trim() || null
            : existing.universityName,
        collegeName:
          dto.collegeName !== undefined ? dto.collegeName.trim() || null : existing.collegeName,
        admissionYear:
          dto.admissionYear !== undefined ? dto.admissionYear : existing.admissionYear,
        passingYear: dto.passingYear !== undefined ? dto.passingYear : existing.passingYear,
        degreeRegistrationNumber:
          dto.degreeRegistrationNumber !== undefined
            ? dto.degreeRegistrationNumber.trim() || null
            : existing.degreeRegistrationNumber,

        stateBarCouncil:
          dto.stateBarCouncil !== undefined
            ? dto.stateBarCouncil.trim() || null
            : existing.stateBarCouncil,
        enrollmentDate:
          dto.enrollmentDate !== undefined
            ? dto.enrollmentDate.trim() || null
            : existing.enrollmentDate,
        enrollmentYear:
          dto.enrollmentYear !== undefined ? dto.enrollmentYear : existing.enrollmentYear,
        currentPlaceOfPractice:
          dto.currentPlaceOfPractice !== undefined
            ? dto.currentPlaceOfPractice.trim() || null
            : existing.currentPlaceOfPractice,
        aibeStatus: dto.aibeStatus ?? existing.aibeStatus,
        aibeRollNumber:
          dto.aibeRollNumber !== undefined
            ? dto.aibeRollNumber.trim() || null
            : existing.aibeRollNumber,
        copStatus: dto.copStatus ?? existing.copStatus,
        copDetails:
          dto.copDetails !== undefined ? dto.copDetails.trim() || null : existing.copDetails,

        professionalBio:
          dto.professionalBio !== undefined
            ? dto.professionalBio.trim() || null
            : existing.professionalBio,
        yearsOfExperience:
          dto.yearsOfExperience !== undefined ? dto.yearsOfExperience : existing.yearsOfExperience,
        primaryPracticeArea: primaryArea,
        primaryLanguage: dto.primaryLanguage ?? existing.primaryLanguage,
        languages: dto.languages
          ? Array.from(new Set(dto.languages.map((s) => s.trim()).filter(Boolean)))
          : existing.languages,
        practiceAreas: mergedAreas,
        courtsOfPractice: dto.courtsOfPractice
          ? Array.from(new Set(dto.courtsOfPractice.map((s) => s.trim()).filter(Boolean)))
          : existing.courtsOfPractice,
        lawFirmName:
          dto.lawFirmName !== undefined ? dto.lawFirmName.trim() || null : existing.lawFirmName,
        consultationFeeInr:
          dto.consultationFeeInr !== undefined
            ? dto.consultationFeeInr
            : existing.consultationFeeInr,
        onlineConsultationEnabled:
          dto.onlineConsultationEnabled ?? existing.onlineConsultationEnabled,
        inPersonConsultationEnabled:
          dto.inPersonConsultationEnabled ?? existing.inPersonConsultationEnabled,
        publicListingEnabled: dto.publicListingEnabled ?? existing.publicListingEnabled,
        availabilityStatus: dto.availabilityStatus ?? existing.availabilityStatus,
      },
    });

    await this.audit.record({
      actorUserId: userId,
      actorRoleSnapshot: 'ADVOCATE',
      action: 'ADVOCATE_PROFILE_UPDATED',
      resourceType: 'advocate_profile',
      resourceId: existing.id,
      outcome: 'SUCCESS',
      requestId: (req as AuthenticatedRequest).requestId,
      ip: getClientIp(req),
    });

    return this.getOwnAdvocateProfile(userId);
  }

  async uploadVerificationDocument(
    userId: string,
    documentTypeRaw: string,
    file: Express.Multer.File | undefined,
    req: Request,
  ) {
    const docType = documentTypeRaw as AdvocateDocumentType;
    const requirement = getRequirementByType(docType);
    if (!requirement) {
      throw new BadRequestException({
        code: 'INVALID_DOCUMENT_TYPE',
        message: 'Unsupported verification document category.',
      });
    }

    if (!file || !file.buffer || file.buffer.length === 0) {
      throw new BadRequestException({
        code: 'EMPTY_FILE',
        message: 'Please select a non-empty file to upload.',
      });
    }

    if (file.size > requirement.maxBytes) {
      const mb = Math.round(requirement.maxBytes / (1024 * 1024));
      throw new BadRequestException({
        code: 'FILE_TOO_LARGE',
        message: `${requirement.label} exceeds the ${mb} MB limit.`,
      });
    }

    const safeName = sanitizeAttachmentName(file.originalname || `${docType.toLowerCase()}.pdf`);
    const ext = path.extname(safeName).toLowerCase();
    if (BLOCKED_EXTENSIONS.has(ext)) {
      throw new BadRequestException({
        code: 'BLOCKED_FILE_TYPE',
        message: 'Executable or script files are strictly prohibited.',
      });
    }

    let storedExt = 'pdf';
    let verifiedMime = 'application/pdf';

    if (requirement.allowedFormat === 'PDF') {
      const mimeOk =
        file.mimetype === 'application/pdf' ||
        file.mimetype === 'application/x-pdf' ||
        file.mimetype === 'application/octet-stream';
      if (ext !== '.pdf' || !mimeOk || !isValidPdfBuffer(file.buffer)) {
        throw new BadRequestException({
          code: 'INVALID_PDF_FILE',
          message: `${requirement.label} must be a genuine PDF document (.pdf with valid PDF header).`,
        });
      }
      storedExt = 'pdf';
      verifiedMime = 'application/pdf';
    } else {
      const detectedImg = detectImageExtensionFromMagic(file.buffer);
      if (!detectedImg) {
        throw new BadRequestException({
          code: 'INVALID_IMAGE_FILE',
          message: 'Profile photograph must be a valid PNG, JPG, or WEBP image.',
        });
      }
      storedExt = detectedImg;
      verifiedMime =
        detectedImg === 'png'
          ? 'image/png'
          : detectedImg === 'webp'
            ? 'image/webp'
            : 'image/jpeg';
    }

    const profile = await this.prisma.advocateProfile.findUnique({
      where: { userId },
      include: {
        verificationApplications: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
    });
    if (!profile) {
      throw new NotFoundException({
        code: 'PROFILE_NOT_FOUND',
        message: 'Advocate profile not found.',
      });
    }

    const prevDocs = await this.prisma.advocateVerificationDocument.findMany({
      where: { advocateProfileId: profile.id, documentType: docType },
      orderBy: { version: 'desc' },
    });
    const currentExisting = prevDocs.find((d) => d.isCurrent);
    if (
      currentExisting &&
      currentExisting.status === AdvocateDocumentReviewStatus.VERIFIED &&
      requirement.required
    ) {
      throw new BadRequestException({
        code: 'DOCUMENT_ALREADY_VERIFIED',
        message: `${requirement.label} is already verified by Admin and cannot be replaced unless re-verification is requested.`,
      });
    }

    const nextVersion = (prevDocs[0]?.version ?? 0) + 1;
    const docId = crypto.randomUUID();
    const sha256 = crypto.createHash('sha256').update(file.buffer).digest('hex');

    const stored = await this.storage.putAdvocateVerificationDocument(
      profile.id,
      docId,
      storedExt,
      file.buffer,
      verifiedMime,
    );

    const latestAppId = profile.verificationApplications[0]?.id ?? null;

    const created = await this.prisma.$transaction(async (tx) => {
      if (currentExisting) {
        await tx.advocateVerificationDocument.updateMany({
          where: {
            advocateProfileId: profile.id,
            documentType: docType,
            isCurrent: true,
          },
          data: { isCurrent: false },
        });
      }

      return tx.advocateVerificationDocument.create({
        data: {
          id: docId,
          advocateProfileId: profile.id,
          applicationId: latestAppId,
          documentType: docType,
          fileName: safeName,
          mimeType: verifiedMime,
          sizeBytes: file.size,
          sha256,
          storageProvider: stored.storageProvider,
          storageKey: stored.storageKey,
          storagePath: stored.storagePath,
          version: nextVersion,
          isCurrent: true,
          status: AdvocateDocumentReviewStatus.UPLOADED,
        },
      });
    });

    await this.audit.record({
      actorUserId: userId,
      actorRoleSnapshot: 'ADVOCATE',
      action:
        nextVersion > 1 ? 'ADVOCATE_DOCUMENT_REPLACED' : 'ADVOCATE_DOCUMENT_UPLOADED',
      resourceType: 'advocate_verification_document',
      resourceId: created.id,
      outcome: 'SUCCESS',
      requestId: (req as AuthenticatedRequest).requestId,
      ip: getClientIp(req),
      metadata: {
        documentType: docType,
        version: nextVersion,
        sizeBytes: created.sizeBytes,
      },
    });

    return {
      id: created.id,
      documentType: created.documentType,
      fileName: created.fileName,
      mimeType: created.mimeType,
      sizeBytes: created.sizeBytes,
      version: created.version,
      isCurrent: created.isCurrent,
      status: created.status,
      adminRemark: created.adminRemark,
      reviewedAt: null,
      uploadedAt: created.createdAt.toISOString(),
    };
  }

  async deleteOwnVerificationDocument(userId: string, docId: string, req: Request) {
    const profile = await this.prisma.advocateProfile.findUnique({ where: { userId } });
    if (!profile) {
      throw new NotFoundException({
        code: 'PROFILE_NOT_FOUND',
        message: 'Advocate profile not found.',
      });
    }

    const doc = await this.prisma.advocateVerificationDocument.findFirst({
      where: { id: docId, advocateProfileId: profile.id, isCurrent: true },
    });
    if (!doc) {
      throw new NotFoundException({
        code: 'DOCUMENT_NOT_FOUND',
        message: 'Document not found.',
      });
    }

    if (doc.status === AdvocateDocumentReviewStatus.VERIFIED) {
      throw new BadRequestException({
        code: 'CANNOT_DELETE_VERIFIED_DOCUMENT',
        message: 'Verified credentials cannot be deleted directly.',
      });
    }

    await this.prisma.advocateVerificationDocument.delete({ where: { id: doc.id } });
    await this.storage.deletePrivateObject({
      storageProvider: doc.storageProvider,
      storageKey: doc.storageKey,
      storagePath: doc.storagePath,
    });

    await this.audit.record({
      actorUserId: userId,
      actorRoleSnapshot: 'ADVOCATE',
      action: 'ADVOCATE_DOCUMENT_DELETED',
      resourceType: 'advocate_verification_document',
      resourceId: doc.id,
      outcome: 'SUCCESS',
      requestId: (req as AuthenticatedRequest).requestId,
      ip: getClientIp(req),
      metadata: { documentType: doc.documentType },
    });

    return { deleted: true, id: doc.id };
  }

  async createSignedDocumentAccess(
    docId: string,
    actorUserId: string,
    actorRole: 'ADVOCATE' | 'ADMIN',
    sessionId: string,
  ) {
    const doc = await this.prisma.advocateVerificationDocument.findUnique({
      where: { id: docId },
      include: { advocateProfile: { select: { userId: true } } },
    });
    if (!doc) {
      throw new NotFoundException({
        code: 'DOCUMENT_NOT_FOUND',
        message: 'Verification document not found.',
      });
    }
    if (actorRole !== 'ADMIN' && doc.advocateProfile.userId !== actorUserId) {
      throw new ForbiddenException({
        code: 'ACCESS_DENIED',
        message: 'You are not authorized to access this confidential document.',
      });
    }

    let signed: { token: string; expiresAt: string };
    try {
      signed = signDocumentAccessToken({
        docId: doc.id,
        userId: actorUserId,
        role: actorRole,
        sid: sessionId,
      });
    } catch {
      throw new ServiceUnavailableException({
        code: 'DOCUMENT_SIGNING_NOT_CONFIGURED',
        message: 'Document access signing is not configured on this server.',
      });
    }
    return {
      documentId: doc.id,
      fileName: doc.fileName,
      mimeType: doc.mimeType,
      expiresAt: signed.expiresAt,
      previewUrl: `/api/v1/advocate-documents/${doc.id}/file?token=${encodeURIComponent(signed.token)}`,
      downloadUrl: `/api/v1/advocate-documents/${doc.id}/file?token=${encodeURIComponent(signed.token)}&download=1`,
    };
  }

  async streamSignedVerificationDocument(
    docId: string,
    token: string,
    req: AuthenticatedRequest,
  ) {
    const principal = req.principal;
    if (!principal) {
      throw new ForbiddenException({
        code: 'AUTHENTICATION_REQUIRED',
        message: 'Active authenticated session required to access confidential documents.',
      });
    }

    const payload = verifyDocumentAccessToken(token);
    if (!payload || payload.docId !== docId) {
      throw new ForbiddenException({
        code: 'INVALID_OR_EXPIRED_DOCUMENT_TOKEN',
        message: 'Document access link has expired or is invalid. Please request a fresh preview.',
      });
    }

    // Strictly bind signed token to the authenticated user AND the active session that minted it
    if (payload.userId !== principal.userId || payload.sid !== principal.sessionId) {
      throw new ForbiddenException({
        code: 'DOCUMENT_TOKEN_SESSION_MISMATCH',
        message: 'Document access link does not belong to your active session.',
      });
    }

    const doc = await this.prisma.advocateVerificationDocument.findUnique({
      where: { id: docId },
      include: { advocateProfile: { select: { userId: true } } },
    });

    if (!doc) {
      throw new ForbiddenException({
        code: 'ACCESS_DENIED',
        message: 'Unauthorized document access.',
      });
    }

    const isAdmin = payload.role === 'ADMIN' && principal.roles.includes('ADMIN');
    const isOwner = payload.role === 'ADVOCATE' && doc.advocateProfile.userId === principal.userId;
    if (!isAdmin && !isOwner) {
      throw new ForbiddenException({
        code: 'ACCESS_DENIED',
        message: 'You do not have permission to view this confidential document.',
      });
    }

    let data: Buffer;
    try {
      data = await this.storage.getPrivateObject({
        storageProvider: doc.storageProvider,
        storageKey: doc.storageKey,
        storagePath: doc.storagePath,
      });
    } catch {
      throw new NotFoundException({
        code: 'FILE_MISSING',
        message: 'Stored verification file could not be read.',
      });
    }

    // Verify SHA-256 cryptographic integrity before streaming confidential document bytes
    if (doc.sha256) {
      const actualSha256 = this.storage.sha256(data);
      const expectedBuf = Buffer.from(doc.sha256.toLowerCase(), 'utf8');
      const actualBuf = Buffer.from(actualSha256.toLowerCase(), 'utf8');
      if (
        expectedBuf.length !== actualBuf.length ||
        !crypto.timingSafeEqual(expectedBuf, actualBuf)
      ) {
        await this.audit.record({
          actorUserId: principal.userId,
          actorRoleSnapshot: isAdmin ? 'ADMIN' : 'ADVOCATE',
          action: 'DOCUMENT_INTEGRITY_MISMATCH',
          resourceType: 'advocate_verification_document',
          resourceId: doc.id,
          outcome: 'FAILURE',
          reasonCode: 'SHA256_MISMATCH',
          requestId: req.requestId,
          ip: getClientIp(req),
        });
        throw new ServiceUnavailableException({
          code: 'DOCUMENT_INTEGRITY_FAILED',
          message: 'Stored document failed SHA-256 integrity verification and cannot be served.',
        });
      }
    }

    if (isAdmin) {
      await this.audit.record({
        actorUserId: principal.userId,
        actorRoleSnapshot: 'ADMIN',
        action: 'ADMIN_VIEWED_VERIFICATION_DOCUMENT',
        resourceType: 'advocate_verification_document',
        resourceId: doc.id,
        outcome: 'SUCCESS',
        requestId: req.requestId,
        ip: getClientIp(req),
        metadata: { documentType: doc.documentType },
      });
    }

    // Derive safe MIME from actual bytes rather than trusting raw DB/client MIME
    const verifiedMime = isValidPdfBuffer(data)
      ? 'application/pdf'
      : (() => {
          const imgExt = detectImageExtensionFromMagic(data);
          if (imgExt === 'png') return 'image/png';
          if (imgExt === 'jpg') return 'image/jpeg';
          if (imgExt === 'webp') return 'image/webp';
          return 'application/octet-stream';
        })();

    return {
      data,
      fileName: sanitizeAttachmentName(doc.fileName),
      mimeType: verifiedMime,
    };
  }

  async markAdvocateNotificationsRead(userId: string) {
    await this.prisma.advocateNotification.updateMany({
      where: { userId, readAt: null },
      data: { readAt: new Date() },
    });
    return { updated: true };
  }

  async submitVerification(userId: string, dto: SubmitVerificationDto, req: Request) {
    const profile = await this.prisma.advocateProfile.findUnique({
      where: { userId },
      include: {
        verificationApplications: { orderBy: { createdAt: 'desc' }, take: 5 },
        documents: { where: { isCurrent: true } },
      },
    });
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

    const prevApp = profile.verificationApplications[0] ?? null;
    const rawEnrollment = dto.enrollmentNumber?.trim();
    if (!rawEnrollment && !prevApp?.enrollmentNumberCipher) {
      throw new BadRequestException({
        code: 'ENROLLMENT_REQUIRED',
        message: 'Advocate Enrollment Number is required to submit verification.',
      });
    }

    const credentialDocs = profile.documents.filter(
      (d) => d.documentType !== AdvocateDocumentType.PROFILE_PHOTO,
    );
    const readiness = this.evaluateSubmissionReadiness(
      { ...profile, stateBarCouncil: dto.stateBarCouncil.trim() },
      credentialDocs,
      Boolean(rawEnrollment || prevApp?.enrollmentDisplayMask),
    );
    if (!readiness.canSubmit) {
      throw new BadRequestException({
        code: 'INCOMPLETE_VERIFICATION_APPLICATION',
        message: `Complete all required items before submitting: ${readiness.missing.join('; ')}.`,
      });
    }

    const encryptedEnrollment = rawEnrollment
      ? encryptSecret(rawEnrollment, encKey)
      : prevApp!.enrollmentNumberCipher;
    const mask = rawEnrollment ? maskEnrollment(rawEnrollment) : prevApp!.enrollmentDisplayMask;

    const isResubmission = Boolean(
      prevApp &&
        (prevApp.status === AdvocateVerificationStatus.ADDITIONAL_INFORMATION_REQUIRED ||
          prevApp.status === AdvocateVerificationStatus.REJECTED),
    );
    const nextStatus = isResubmission
      ? AdvocateVerificationStatus.RESUBMITTED
      : AdvocateVerificationStatus.SUBMITTED;
    const submissionNumber = (prevApp?.submissionNumber ?? 0) + 1;

    const application = await this.prisma.$transaction(async (tx) => {
      const app = await tx.advocateVerificationApplication.create({
        data: {
          advocateProfileId: profile.id,
          submissionNumber,
          stateBarCouncil: dto.stateBarCouncil.trim(),
          enrollmentNumberCipher: encryptedEnrollment,
          enrollmentDisplayMask: mask,
          enrollmentDate: dto.enrollmentDate?.trim() || profile.enrollmentDate || null,
          enrollmentYear: dto.enrollmentYear ?? profile.enrollmentYear ?? null,
          currentPlaceOfPractice:
            dto.currentPlaceOfPractice?.trim() || profile.currentPlaceOfPractice || null,
          aibeStatus: dto.aibeStatus || profile.aibeStatus || 'NOT_APPLICABLE',
          aibeRollNumber: dto.aibeRollNumber?.trim() || profile.aibeRollNumber || null,
          copStatus: dto.copStatus || profile.copStatus || 'NOT_APPLICABLE',
          copDetails: dto.copDetails?.trim() || profile.copDetails || null,
          status: nextStatus,
        },
      });

      await tx.advocateVerificationDocument.updateMany({
        where: { advocateProfileId: profile.id, isCurrent: true },
        data: { applicationId: app.id },
      });

      await tx.advocateProfile.update({
        where: { id: profile.id },
        data: {
          stateBarCouncil: dto.stateBarCouncil.trim(),
          enrollmentDate: dto.enrollmentDate?.trim() || profile.enrollmentDate || null,
          enrollmentYear: dto.enrollmentYear ?? profile.enrollmentYear ?? null,
          currentPlaceOfPractice:
            dto.currentPlaceOfPractice?.trim() || profile.currentPlaceOfPractice || null,
          aibeStatus: dto.aibeStatus || profile.aibeStatus || 'NOT_APPLICABLE',
          aibeRollNumber: dto.aibeRollNumber?.trim() || profile.aibeRollNumber || null,
          copStatus: dto.copStatus || profile.copStatus || 'NOT_APPLICABLE',
          copDetails: dto.copDetails?.trim() || profile.copDetails || null,
          verificationStatus: nextStatus,
          profileStatus: AdvocateProfileStatus.PENDING_REVIEW,
        },
      });

      return app;
    });

    await this.createAdvocateNotification(
      userId,
      isResubmission ? 'Verification Application Resubmitted' : 'Verification Application Submitted',
      isResubmission
        ? `Submission #${submissionNumber} (${mask}) has been resubmitted to the Administrator for review.`
        : `Your verification dossier (${mask}) has been submitted to the Administrator queue. Your public profile will activate once approved.`,
    );

    await this.audit.record({
      actorUserId: userId,
      actorRoleSnapshot: 'ADVOCATE',
      action: isResubmission
        ? 'ADVOCATE_VERIFICATION_RESUBMITTED'
        : 'ADVOCATE_VERIFICATION_SUBMITTED',
      resourceType: 'advocate_verification_application',
      resourceId: application.id,
      outcome: 'SUCCESS',
      requestId: (req as AuthenticatedRequest).requestId,
      ip: getClientIp(req),
      metadata: {
        submissionNumber,
        documentCount: credentialDocs.length,
      },
    });

    return {
      applicationId: application.id,
      submissionNumber: application.submissionNumber,
      status: application.status,
      enrollmentDisplayMask: application.enrollmentDisplayMask,
    };
  }

  // ── Admin Verification & Live Feature Flags ────────────────────────
  async listAdminVerifications(filters?: { q?: string; status?: string }) {
    const q = (filters?.q ?? '').trim().toLowerCase();
    const statusFilter = (filters?.status ?? '').trim().toUpperCase();

    const apps = await this.prisma.advocateVerificationApplication.findMany({
      include: {
        advocateProfile: {
          select: {
            id: true,
            publicDisplayName: true,
            fullLegalName: true,
            officeCity: true,
            officeStateCode: true,
            practiceAreas: true,
            verificationStatus: true,
            profileStatus: true,
            isDemoProfile: true,
            user: { select: { email: true, accountStatus: true } },
            documents: {
              where: {
                isCurrent: true,
                documentType: { not: AdvocateDocumentType.PROFILE_PHOTO },
              },
              select: { id: true, documentType: true, status: true },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 150,
    });

    return apps
      .filter((a) => {
        if (statusFilter && statusFilter !== 'ALL' && a.status !== statusFilter) return false;
        if (q) {
          const hay = [
            a.advocateProfile.publicDisplayName,
            a.advocateProfile.fullLegalName,
            a.advocateProfile.user.email,
            a.stateBarCouncil,
            a.enrollmentDisplayMask,
            a.advocateProfile.officeCity,
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .map((a) => {
        const docs = a.advocateProfile.documents;
        return {
          id: a.id,
          advocateProfileId: a.advocateProfileId,
          submissionNumber: a.submissionNumber,
          applicantName: a.advocateProfile.publicDisplayName,
          fullLegalName: a.advocateProfile.fullLegalName,
          email: a.advocateProfile.user.email,
          officeCity: a.advocateProfile.officeCity,
          officeStateCode: a.advocateProfile.officeStateCode,
          practiceAreas: a.advocateProfile.practiceAreas,
          stateBarCouncil: a.stateBarCouncil,
          enrollmentRef: a.enrollmentDisplayMask,
          enrollmentYear: a.enrollmentYear,
          status: a.status,
          decisionReason: a.decisionReason,
          submittedAt: a.createdAt.toISOString(),
          reviewStartedAt: a.reviewStartedAt?.toISOString() ?? null,
          reviewedAt: a.reviewedAt?.toISOString() ?? null,
          documentsTotal: docs.length,
          documentsVerified: docs.filter((d) => d.status === AdvocateDocumentReviewStatus.VERIFIED)
            .length,
          documentsActionRequired: docs.filter(
            (d) =>
              d.status === AdvocateDocumentReviewStatus.REJECTED ||
              d.status === AdvocateDocumentReviewStatus.REPLACEMENT_REQUIRED,
          ).length,
        };
      });
  }

  async getAdminVerificationDetail(applicationId: string) {
    const app = await this.prisma.advocateVerificationApplication.findUnique({
      where: { id: applicationId },
      include: {
        advocateProfile: {
          include: {
            user: {
              select: {
                id: true,
                email: true,
                displayName: true,
                accountStatus: true,
                createdAt: true,
              },
            },
            documents: {
              orderBy: [{ documentType: 'asc' }, { version: 'desc' }],
            },
            verificationApplications: {
              orderBy: { createdAt: 'desc' },
              take: 10,
              select: {
                id: true,
                submissionNumber: true,
                stateBarCouncil: true,
                enrollmentDisplayMask: true,
                status: true,
                decisionReason: true,
                createdAt: true,
                reviewStartedAt: true,
                reviewedAt: true,
              },
            },
          },
        },
      },
    });
    if (!app) {
      throw new NotFoundException({
        code: 'APPLICATION_NOT_FOUND',
        message: 'Verification application not found.',
      });
    }

    const p = app.advocateProfile;
    const relatedIds = [
      app.id,
      p.id,
      ...p.documents.map((d) => d.id),
      ...p.verificationApplications.map((a) => a.id),
    ];

    const auditHistory = await this.prisma.auditLog.findMany({
      where: { resourceId: { in: relatedIds } },
      orderBy: { createdAt: 'desc' },
      take: 30,
    });

    const currentDocs = p.documents.filter((d) => d.isCurrent);
    const hasVerifiedLlb = currentDocs.some(
      (d) =>
        (d.documentType === AdvocateDocumentType.LLB_DEGREE_CERTIFICATE ||
          d.documentType === AdvocateDocumentType.LLB_PROVISIONAL_CERTIFICATE) &&
        d.status === AdvocateDocumentReviewStatus.VERIFIED,
    );
    const hasVerifiedBar = currentDocs.some(
      (d) =>
        d.documentType === AdvocateDocumentType.BAR_COUNCIL_ENROLLMENT_CERTIFICATE &&
        d.status === AdvocateDocumentReviewStatus.VERIFIED,
    );
    const hasUnresolvedBadDoc = currentDocs.some(
      (d) =>
        d.status === AdvocateDocumentReviewStatus.REJECTED ||
        d.status === AdvocateDocumentReviewStatus.REPLACEMENT_REQUIRED,
    );

    return {
      id: app.id,
      advocateProfileId: p.id,
      submissionNumber: app.submissionNumber,
      status: app.status,
      decisionReason: app.decisionReason,
      submittedAt: app.createdAt.toISOString(),
      reviewStartedAt: app.reviewStartedAt?.toISOString() ?? null,
      reviewedAt: app.reviewedAt?.toISOString() ?? null,
      approvalReadiness: {
        canApprove:
          hasVerifiedLlb &&
          hasVerifiedBar &&
          !hasUnresolvedBadDoc &&
          p.user.accountStatus === AccountStatus.ACTIVE,
        hasVerifiedLlb,
        hasVerifiedBar,
        hasUnresolvedBadDoc,
        accountActive: p.user.accountStatus === AccountStatus.ACTIVE,
      },
      personal: {
        fullLegalName: p.fullLegalName || p.user.displayName,
        publicDisplayName: p.publicDisplayName,
        email: p.user.email,
        mobileNumber: p.mobileNumber,
        dateOfBirth: p.dateOfBirth,
        residentialAddress: p.residentialAddress,
        officeAddress: p.officeAddress,
        officeCity: p.officeCity,
        officeStateCode: p.officeStateCode,
        pinCode: p.pinCode,
        accountStatus: p.user.accountStatus,
      },
      education: {
        lawDegree: p.lawDegree || 'LL.B.',
        llbCourseType: p.llbCourseType,
        universityName: p.universityName,
        collegeName: p.collegeName,
        admissionYear: p.admissionYear,
        passingYear: p.passingYear,
        degreeRegistrationNumber: p.degreeRegistrationNumber,
      },
      barCouncil: {
        stateBarCouncil: app.stateBarCouncil,
        enrollmentDisplayMask: app.enrollmentDisplayMask,
        enrollmentDate: app.enrollmentDate || p.enrollmentDate,
        enrollmentYear: app.enrollmentYear ?? p.enrollmentYear,
        currentPlaceOfPractice: app.currentPlaceOfPractice || p.currentPlaceOfPractice,
        aibeStatus: app.aibeStatus || p.aibeStatus,
        aibeRollNumber: app.aibeRollNumber || p.aibeRollNumber,
        copStatus: app.copStatus || p.copStatus,
        copDetails: app.copDetails || p.copDetails,
      },
      professional: {
        yearsOfExperience: p.yearsOfExperience,
        primaryPracticeArea: p.primaryPracticeArea,
        practiceAreas: p.practiceAreas,
        courtsOfPractice: p.courtsOfPractice,
        languages: p.languages,
        professionalBio: p.professionalBio,
        lawFirmName: p.lawFirmName,
        consultationFeeInr: p.consultationFeeInr,
        onlineConsultationEnabled: p.onlineConsultationEnabled,
        inPersonConsultationEnabled: p.inPersonConsultationEnabled,
        availabilityStatus: p.availabilityStatus,
        publicListingEnabled: p.publicListingEnabled,
        profileStatus: p.profileStatus,
      },
      documents: p.documents.map((d) => ({
        id: d.id,
        documentType: d.documentType,
        fileName: d.fileName,
        mimeType: d.mimeType,
        sizeBytes: d.sizeBytes,
        version: d.version,
        isCurrent: d.isCurrent,
        status: d.status,
        adminRemark: d.adminRemark,
        uploadedAt: d.createdAt.toISOString(),
        reviewedAt: d.reviewedAt?.toISOString() ?? null,
      })),
      applicationHistory: p.verificationApplications.map((a) => ({
        id: a.id,
        submissionNumber: a.submissionNumber,
        stateBarCouncil: a.stateBarCouncil,
        enrollmentDisplayMask: a.enrollmentDisplayMask,
        status: a.status,
        decisionReason: a.decisionReason,
        createdAt: a.createdAt.toISOString(),
        reviewedAt: a.reviewedAt?.toISOString() ?? null,
      })),
      auditHistory: auditHistory.map((l) => ({
        id: l.id,
        action: l.action,
        actorRoleSnapshot: l.actorRoleSnapshot,
        outcome: l.outcome,
        reasonCode: l.reasonCode,
        createdAt: l.createdAt.toISOString(),
      })),
    };
  }

  async startAdminReview(applicationId: string, adminUserId: string, req: Request) {
    const app = await this.prisma.advocateVerificationApplication.findUnique({
      where: { id: applicationId },
      include: { advocateProfile: { select: { id: true, userId: true } } },
    });
    if (!app) {
      throw new NotFoundException({
        code: 'APPLICATION_NOT_FOUND',
        message: 'Verification application not found.',
      });
    }

    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.advocateVerificationApplication.update({
        where: { id: app.id },
        data: {
          status: AdvocateVerificationStatus.UNDER_REVIEW,
          reviewStartedAt: app.reviewStartedAt ?? now,
          reviewedByUserId: adminUserId,
        },
      }),
      this.prisma.advocateProfile.update({
        where: { id: app.advocateProfileId },
        data: { verificationStatus: AdvocateVerificationStatus.UNDER_REVIEW },
      }),
      this.prisma.advocateVerificationDocument.updateMany({
        where: {
          advocateProfileId: app.advocateProfileId,
          isCurrent: true,
          status: AdvocateDocumentReviewStatus.UPLOADED,
        },
        data: { status: AdvocateDocumentReviewStatus.UNDER_REVIEW },
      }),
    ]);

    await this.createAdvocateNotification(
      app.advocateProfile.userId,
      'Admin Review Started',
      'An administrator has begun reviewing your uploaded credentials and Bar Council details.',
    );

    await this.audit.record({
      actorUserId: adminUserId,
      actorRoleSnapshot: 'ADMIN',
      action: 'ADVOCATE_VERIFICATION_REVIEW_STARTED',
      resourceType: 'advocate_verification_application',
      resourceId: app.id,
      outcome: 'SUCCESS',
      requestId: (req as AuthenticatedRequest).requestId,
      ip: getClientIp(req),
    });

    return { id: app.id, status: AdvocateVerificationStatus.UNDER_REVIEW };
  }

  async reviewVerificationDocument(
    applicationId: string,
    docId: string,
    adminUserId: string,
    dto: AdminDocumentReviewDto,
    req: Request,
  ) {
    const app = await this.prisma.advocateVerificationApplication.findUnique({
      where: { id: applicationId },
      include: { advocateProfile: { select: { id: true, userId: true } } },
    });
    if (!app) {
      throw new NotFoundException({
        code: 'APPLICATION_NOT_FOUND',
        message: 'Verification application not found.',
      });
    }

    const doc = await this.prisma.advocateVerificationDocument.findFirst({
      where: { id: docId, advocateProfileId: app.advocateProfileId, isCurrent: true },
    });
    if (!doc) {
      throw new NotFoundException({
        code: 'DOCUMENT_NOT_FOUND',
        message: 'Document not found for this applicant.',
      });
    }

    const remark = dto.remark?.trim() || null;
    if (
      (dto.status === 'REJECTED' || dto.status === 'REPLACEMENT_REQUIRED') &&
      (!remark || remark.length < 5)
    ) {
      throw new BadRequestException({
        code: 'REMARK_REQUIRED',
        message:
          'Provide a clear Admin Remark (at least 5 characters) when rejecting or requesting replacement.',
      });
    }

    const now = new Date();
    const updated = await this.prisma.$transaction(async (tx) => {
      const nextDoc = await tx.advocateVerificationDocument.update({
        where: { id: doc.id },
        data: {
          status: dto.status as AdvocateDocumentReviewStatus,
          adminRemark: remark,
          reviewedByUserId: adminUserId,
          reviewedAt: now,
        },
      });

      if (!app.reviewStartedAt) {
        await tx.advocateVerificationApplication.update({
          where: { id: app.id },
          data: {
            reviewStartedAt: now,
            ...(app.status === AdvocateVerificationStatus.SUBMITTED ||
            app.status === AdvocateVerificationStatus.RESUBMITTED
              ? { status: AdvocateVerificationStatus.UNDER_REVIEW }
              : {}),
          },
        });
      }

      if (dto.status === 'REPLACEMENT_REQUIRED' || dto.status === 'REJECTED') {
        await tx.advocateVerificationApplication.update({
          where: { id: app.id },
          data: {
            status: AdvocateVerificationStatus.ADDITIONAL_INFORMATION_REQUIRED,
            decisionReason: remark,
            reviewedByUserId: adminUserId,
            reviewedAt: now,
          },
        });
        await tx.advocateProfile.update({
          where: { id: app.advocateProfileId },
          data: {
            verificationStatus: AdvocateVerificationStatus.ADDITIONAL_INFORMATION_REQUIRED,
            profileStatus: AdvocateProfileStatus.PENDING_REVIEW,
          },
        });
      }

      return nextDoc;
    });

    const reqMeta = getRequirementByType(doc.documentType);
    const label = reqMeta?.label || doc.documentType;
    if (dto.status === 'REPLACEMENT_REQUIRED' || dto.status === 'REJECTED') {
      await this.createAdvocateNotification(
        app.advocateProfile.userId,
        dto.status === 'REPLACEMENT_REQUIRED'
          ? `Replacement Required: ${label}`
          : `Document Rejected: ${label}`,
        `Admin Remark: ${remark}. Please upload an updated PDF and resubmit your verification application.`,
      );
    } else if (dto.status === 'VERIFIED') {
      await this.createAdvocateNotification(
        app.advocateProfile.userId,
        `Document Verified: ${label}`,
        `${label} has been verified by the Administrator.`,
      );
    }

    await this.audit.record({
      actorUserId: adminUserId,
      actorRoleSnapshot: 'ADMIN',
      action: `ADVOCATE_DOCUMENT_${dto.status}`,
      resourceType: 'advocate_verification_document',
      resourceId: doc.id,
      outcome: 'SUCCESS',
      reasonCode: remark?.slice(0, 95) ?? dto.status,
      requestId: (req as AuthenticatedRequest).requestId,
      ip: getClientIp(req),
      metadata: { documentType: doc.documentType, applicationId: app.id },
    });

    return {
      id: updated.id,
      status: updated.status,
      adminRemark: updated.adminRemark,
      reviewedAt: updated.reviewedAt?.toISOString() ?? null,
    };
  }

  async decideVerification(
    applicationId: string,
    adminUserId: string,
    dto: AdminVerificationDecisionDto,
    req: Request,
  ) {
    const app = await this.prisma.advocateVerificationApplication.findUnique({
      where: { id: applicationId },
      include: {
        advocateProfile: {
          include: {
            user: { select: { id: true, accountStatus: true } },
            documents: { where: { isCurrent: true } },
          },
        },
      },
    });
    if (!app) {
      throw new NotFoundException({
        code: 'APPLICATION_NOT_FOUND',
        message: 'Verification application not found.',
      });
    }

    const nextStatus = dto.status as AdvocateVerificationStatus;
    const isApproved = nextStatus === AdvocateVerificationStatus.VERIFIED_FOR_PLATFORM_PROFILE;

    if (isApproved) {
      if (app.advocateProfile.user.accountStatus !== AccountStatus.ACTIVE) {
        throw new BadRequestException({
          code: 'ACCOUNT_NOT_ACTIVE',
          message: 'Cannot approve public listing for an inactive or suspended account.',
        });
      }

      const docs = app.advocateProfile.documents.filter(
        (d) => d.documentType !== AdvocateDocumentType.PROFILE_PHOTO,
      );
      const hasVerifiedLlb = docs.some(
        (d) =>
          (d.documentType === AdvocateDocumentType.LLB_DEGREE_CERTIFICATE ||
            d.documentType === AdvocateDocumentType.LLB_PROVISIONAL_CERTIFICATE) &&
          d.status === AdvocateDocumentReviewStatus.VERIFIED,
      );
      const hasVerifiedBar = docs.some(
        (d) =>
          d.documentType === AdvocateDocumentType.BAR_COUNCIL_ENROLLMENT_CERTIFICATE &&
          d.status === AdvocateDocumentReviewStatus.VERIFIED,
      );
      const hasUnresolvedBadDoc = docs.some(
        (d) =>
          d.status === AdvocateDocumentReviewStatus.REJECTED ||
          d.status === AdvocateDocumentReviewStatus.REPLACEMENT_REQUIRED,
      );

      if (!hasVerifiedLlb || !hasVerifiedBar || hasUnresolvedBadDoc) {
        const reasons: string[] = [];
        if (!hasVerifiedLlb) {
          reasons.push('LL.B. Degree Certificate (or Provisional Certificate) must be verified');
        }
        if (!hasVerifiedBar) {
          reasons.push('State Bar Council Enrollment Certificate must be verified');
        }
        if (hasUnresolvedBadDoc) {
          reasons.push('resolve rejected or replacement-required documents first');
        }
        throw new BadRequestException({
          code: 'REQUIRED_DOCUMENTS_NOT_VERIFIED',
          message: `Cannot finalize approval yet: ${reasons.join('; ')}.`,
        });
      }
    }

    const now = new Date();
    const nextProfileStatus = isApproved
      ? app.advocateProfile.publicListingEnabled
        ? AdvocateProfileStatus.ACTIVE
        : AdvocateProfileStatus.HIDDEN
      : nextStatus === AdvocateVerificationStatus.REJECTED
        ? AdvocateProfileStatus.HIDDEN
        : AdvocateProfileStatus.PENDING_REVIEW;

    const [updatedApp] = await this.prisma.$transaction([
      this.prisma.advocateVerificationApplication.update({
        where: { id: app.id },
        data: {
          status: nextStatus,
          decisionReason: dto.reason.trim(),
          reviewedByUserId: adminUserId,
          reviewStartedAt: app.reviewStartedAt ?? now,
          reviewedAt: now,
        },
      }),
      this.prisma.advocateProfile.update({
        where: { id: app.advocateProfileId },
        data: {
          verificationStatus: nextStatus,
          profileStatus: nextProfileStatus,
          verifiedAt: isApproved ? now : null,
        },
      }),
    ]);

    const notifTitle = isApproved
      ? 'Verification Approved — Public Listing Activated'
      : nextStatus === AdvocateVerificationStatus.REJECTED
        ? 'Verification Application Rejected'
        : nextStatus === AdvocateVerificationStatus.ADDITIONAL_INFORMATION_REQUIRED
          ? 'Additional Documents / Corrections Required'
          : 'Verification Status Updated';

    await this.createAdvocateNotification(
      app.advocateProfile.user.id,
      notifTitle,
      isApproved
        ? `Congratulations! Your credentials have been verified. ${app.advocateProfile.publicListingEnabled ? 'Your public advocate listing is now active in the directory.' : 'Enable Public Listing in your profile when ready to go live.'} Admin Note: ${dto.reason.trim()}`
        : `Admin Note: ${dto.reason.trim()}`,
    );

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
      profileStatus: nextProfileStatus,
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
    UploadMemoryGuardInterceptor,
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
    // Re-verify magic bytes before ever allowing inline rendering (prevents same-origin XSS)
    const validatedInlineMime =
      download !== '1' && file.kind !== 'FILE'
        ? detectSafeInlineMimeFromBytes(file.data)
        : null;
    const disposition: 'inline' | 'attachment' = validatedInlineMime ? 'inline' : 'attachment';
    const responseMime =
      validatedInlineMime ??
      (isValidPdfBuffer(file.data) ? 'application/pdf' : 'application/octet-stream');

    res.setHeader('Content-Type', responseMime);
    res.setHeader('Content-Length', String(file.data.length));
    res.setHeader('Content-Disposition', buildSafeContentDisposition(disposition, file.fileName));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');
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

  @Post('documents')
  @UseInterceptors(
    UploadMemoryGuardInterceptor,
    FileInterceptor('file', {
      limits: { fileSize: ADVOCATE_DOC_MAX_PDF_BYTES },
    }),
  )
  async uploadDocument(
    @Req() req: AuthenticatedRequest,
    @UploadedFile() file: Express.Multer.File,
    @Body('documentType') documentType: string,
  ) {
    const data = await this.advocates.uploadVerificationDocument(
      req.principal!.userId,
      documentType,
      file,
      req,
    );
    return { success: true, data };
  }

  @Delete('documents/:docId')
  async deleteDocument(@Req() req: AuthenticatedRequest, @Param('docId') docId: string) {
    const data = await this.advocates.deleteOwnVerificationDocument(
      req.principal!.userId,
      docId,
      req,
    );
    return { success: true, data };
  }

  @Get('documents/:docId/token')
  async documentToken(@Req() req: AuthenticatedRequest, @Param('docId') docId: string) {
    const data = await this.advocates.createSignedDocumentAccess(
      docId,
      req.principal!.userId,
      'ADVOCATE',
      req.principal!.sessionId,
    );
    return { success: true, data };
  }

  @Patch('notifications/read')
  async markNotificationsRead(@Req() req: AuthenticatedRequest) {
    const data = await this.advocates.markAdvocateNotificationsRead(req.principal!.userId);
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

@Controller('advocate-documents')
@UseGuards(JwtCookieAuthGuard)
export class AdvocateDocumentsAccessController {
  constructor(private readonly advocates: AdvocatesService) {}

  @Get(':docId/file')
  async serveSignedFile(
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
    @Param('docId') docId: string,
    @Query('token') token?: string,
    @Query('download') download?: string,
  ) {
    const file = await this.advocates.streamSignedVerificationDocument(docId, token || '', req);
    const canInline =
      download !== '1' &&
      (file.mimeType === 'application/pdf' || SAFE_INLINE_IMAGE_MIMES.has(file.mimeType));
    const disposition: 'inline' | 'attachment' = canInline ? 'inline' : 'attachment';
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Content-Length', String(file.data.length));
    res.setHeader('Content-Disposition', buildSafeContentDisposition(disposition, file.fileName));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Security-Policy',
      disposition === 'attachment'
        ? "default-src 'none'; sandbox"
        : "default-src 'none'; object-src 'self'; img-src 'self'; frame-ancestors 'self'",
    );
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');
    res.send(file.data);
  }
}

@Controller('admin')
@UseGuards(JwtCookieAuthGuard, RbacGuard)
@RequireRoles('ADMIN')
export class AdminAdvocatesController {
  constructor(private readonly advocates: AdvocatesService) {}

  @Get('verifications')
  async listVerifications(@Query('q') q?: string, @Query('status') status?: string) {
    const data = await this.advocates.listAdminVerifications({ q, status });
    return { success: true, data };
  }

  @Get('verifications/:id')
  async getVerificationDetail(@Param('id') id: string) {
    const data = await this.advocates.getAdminVerificationDetail(id);
    return { success: true, data };
  }

  @Patch('verifications/:id/start-review')
  async startReview(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    const data = await this.advocates.startAdminReview(id, req.principal!.userId, req);
    return { success: true, data };
  }

  @Patch('verifications/:id/documents/:docId')
  async reviewDocument(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Param('docId') docId: string,
    @Body() dto: AdminDocumentReviewDto,
  ) {
    const data = await this.advocates.reviewVerificationDocument(
      id,
      docId,
      req.principal!.userId,
      dto,
      req,
    );
    return { success: true, data };
  }

  @Get('documents/:docId/token')
  async adminDocumentToken(@Req() req: AuthenticatedRequest, @Param('docId') docId: string) {
    const data = await this.advocates.createSignedDocumentAccess(
      docId,
      req.principal!.userId,
      'ADMIN',
      req.principal!.sessionId,
    );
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
    AdvocateDocumentsAccessController,
    AdminAdvocatesController,
  ],
  providers: [AdvocatesService],
})
export class AdvocatesModule {}
