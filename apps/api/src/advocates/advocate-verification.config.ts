import crypto from 'node:crypto';
import { AdvocateDocumentType } from '@prisma/client';

export interface DocumentRequirementConfig {
  type: AdvocateDocumentType;
  section: 'PERSONAL' | 'EDUCATION' | 'BAR_COUNCIL' | 'RESUME';
  label: string;
  description: string;
  required: boolean;
  alternativeGroup?: 'LLB_CREDENTIAL';
  allowedFormat: 'PDF' | 'IMAGE';
  maxBytes: number;
}

export const ADVOCATE_DOC_MAX_PDF_BYTES = 10 * 1024 * 1024; // 10 MB
export const ADVOCATE_DOC_MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

/**
 * Configurable verification requirements so eligibility rules can be updated cleanly
 * as Bar Council / regulatory standards evolve.
 */
export const ADVOCATE_VERIFICATION_REQUIREMENTS: DocumentRequirementConfig[] = [
  {
    type: AdvocateDocumentType.PROFILE_PHOTO,
    section: 'PERSONAL',
    label: 'Profile Photograph',
    description: 'Clear professional portrait (PNG, JPG, or WEBP up to 5 MB). Optional.',
    required: false,
    allowedFormat: 'IMAGE',
    maxBytes: ADVOCATE_DOC_MAX_IMAGE_BYTES,
  },
  {
    type: AdvocateDocumentType.LLB_DEGREE_CERTIFICATE,
    section: 'EDUCATION',
    label: 'LL.B. Degree Certificate',
    description:
      'Final LL.B. degree certificate issued by a BCI-recognized university (PDF). Required unless Provisional Certificate is uploaded.',
    required: true,
    alternativeGroup: 'LLB_CREDENTIAL',
    allowedFormat: 'PDF',
    maxBytes: ADVOCATE_DOC_MAX_PDF_BYTES,
  },
  {
    type: AdvocateDocumentType.LLB_PROVISIONAL_CERTIFICATE,
    section: 'EDUCATION',
    label: 'LL.B. Provisional Certificate',
    description:
      'Accepted alternative where the final degree certificate is pending, subject to administrative verification (PDF).',
    required: false,
    alternativeGroup: 'LLB_CREDENTIAL',
    allowedFormat: 'PDF',
    maxBytes: ADVOCATE_DOC_MAX_PDF_BYTES,
  },
  {
    type: AdvocateDocumentType.LLB_MARKSHEETS,
    section: 'EDUCATION',
    label: 'LL.B. Marksheets',
    description: 'Supporting semester or final-year marksheets (PDF, optional).',
    required: false,
    allowedFormat: 'PDF',
    maxBytes: ADVOCATE_DOC_MAX_PDF_BYTES,
  },
  {
    type: AdvocateDocumentType.PRIOR_GRADUATION_CERTIFICATE,
    section: 'EDUCATION',
    label: 'Previous Graduation Certificate',
    description: 'Applicable for 3-Year LL.B. applicants (PDF, optional).',
    required: false,
    allowedFormat: 'PDF',
    maxBytes: ADVOCATE_DOC_MAX_PDF_BYTES,
  },
  {
    type: AdvocateDocumentType.BAR_COUNCIL_ENROLLMENT_CERTIFICATE,
    section: 'BAR_COUNCIL',
    label: 'State Bar Council Enrollment Certificate',
    description:
      'Official State Bar Council enrollment certificate bearing your Advocate Enrollment Number (PDF, required).',
    required: true,
    allowedFormat: 'PDF',
    maxBytes: ADVOCATE_DOC_MAX_PDF_BYTES,
  },
  {
    type: AdvocateDocumentType.AIBE_PASS_CERTIFICATE,
    section: 'BAR_COUNCIL',
    label: 'AIBE Pass Certificate',
    description: 'All India Bar Examination pass proof where applicable (PDF, optional).',
    required: false,
    allowedFormat: 'PDF',
    maxBytes: ADVOCATE_DOC_MAX_PDF_BYTES,
  },
  {
    type: AdvocateDocumentType.CERTIFICATE_OF_PRACTICE,
    section: 'BAR_COUNCIL',
    label: 'Certificate of Practice (COP)',
    description: 'Certificate of Practice issued by BCI / State Bar Council where applicable (PDF, optional).',
    required: false,
    allowedFormat: 'PDF',
    maxBytes: ADVOCATE_DOC_MAX_PDF_BYTES,
  },
  {
    type: AdvocateDocumentType.RESUME_CV,
    section: 'RESUME',
    label: 'Professional Resume / CV',
    description:
      'Upload your professional resume to help us understand your legal education, professional experience, practice areas and achievements. This document is optional but recommended.',
    required: false,
    allowedFormat: 'PDF',
    maxBytes: ADVOCATE_DOC_MAX_PDF_BYTES,
  },
];

export const STATE_BAR_COUNCILS = [
  'Bar Council of Andhra Pradesh',
  'Bar Council of Assam, Nagaland, Mizoram, Arunachal Pradesh & Sikkim',
  'Bar Council of Bihar',
  'Bar Council of Chhattisgarh',
  'Bar Council of Delhi',
  'Bar Council of Gujarat',
  'Bar Council of Himachal Pradesh',
  'Bar Council of Jammu & Kashmir and Ladakh',
  'Bar Council of Jharkhand',
  'Bar Council of Karnataka',
  'Bar Council of Kerala',
  'Bar Council of Madhya Pradesh',
  'Bar Council of Maharashtra & Goa',
  'Bar Council of Manipur',
  'Bar Council of Meghalaya',
  'Bar Council of Odisha',
  'Bar Council of Punjab & Haryana',
  'Bar Council of Rajasthan',
  'Bar Council of Tamil Nadu & Puducherry',
  'Bar Council of Telangana',
  'Bar Council of Tripura',
  'Bar Council of Uttar Pradesh',
  'Bar Council of Uttarakhand',
  'Bar Council of West Bengal',
] as const;

export const PRACTICE_AREA_OPTIONS = [
  'Criminal Law',
  'Civil Law',
  'Family Law',
  'Property Law',
  'Corporate Law',
  'Consumer Law',
  'Cyber Law',
  'Labour Law',
  'Constitutional Law',
  'Taxation Law',
  'Intellectual Property',
  'Immigration Law',
  'Other',
] as const;

export function getRequirementByType(
  type: AdvocateDocumentType,
): DocumentRequirementConfig | undefined {
  return ADVOCATE_VERIFICATION_REQUIREMENTS.find((r) => r.type === type);
}

/**
 * Validates actual PDF binary header (%PDF-) to prevent renamed executables or spoofing.
 */
export function isValidPdfBuffer(buf: Buffer): boolean {
  if (!buf || buf.length < 8) return false;
  const header = buf.subarray(0, 5).toString('ascii');
  if (header !== '%PDF-') return false;
  // Also confirm EOF marker exists somewhere in the last 2KB (tolerant of trailing whitespace)
  const tail = buf.subarray(Math.max(0, buf.length - 2048)).toString('latin1');
  return tail.includes('%%EOF');
}

/**
 * Validates actual PNG / JPEG / WEBP magic bytes for profile photographs.
 */
export function detectImageExtensionFromMagic(buf: Buffer): 'png' | 'jpg' | 'webp' | null {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

let ephemeralDevSigningSecret: string | null = null;

function getSigningSecret(): string {
  const configured = (
    process.env.DOCUMENT_SIGNING_SECRET ||
    process.env.MFA_ENCRYPTION_KEY ||
    process.env.JWT_ACCESS_SECRET ||
    ''
  ).trim();

  if (configured.length >= 32) {
    return configured;
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'DOCUMENT_SIGNING_SECRET (or MFA_ENCRYPTION_KEY / JWT_ACCESS_SECRET) must be configured (>= 32 chars) in production.',
    );
  }

  // Non-production dev fallback: ephemeral per-process secret (never a hardcoded static string)
  if (!ephemeralDevSigningSecret) {
    ephemeralDevSigningSecret = crypto.randomBytes(32).toString('hex');
  }
  return ephemeralDevSigningSecret;
}

export interface SignedDocumentTokenPayload {
  docId: string;
  userId: string;
  role: 'ADVOCATE' | 'ADMIN';
  sid: string;
  exp: number;
}

/**
 * Mints a short-lived HMAC-SHA256 signed token (default 180 seconds) bound to a specific
 * authenticated user and active session for confidential verification document access.
 */
export function signDocumentAccessToken(
  payload: Omit<SignedDocumentTokenPayload, 'exp'>,
  ttlSeconds = 180,
): { token: string; expiresAt: string } {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const body: SignedDocumentTokenPayload = { ...payload, exp };
  const encoded = Buffer.from(JSON.stringify(body), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(encoded)
    .digest('base64url');
  return {
    token: `${encoded}.${sig}`,
    expiresAt: new Date(exp * 1000).toISOString(),
  };
}

export function verifyDocumentAccessToken(token: string): SignedDocumentTokenPayload | null {
  if (!token || !token.includes('.')) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, providedSig] = parts;
  let secret: string;
  try {
    secret = getSigningSecret();
  } catch {
    return null;
  }
  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(encoded)
    .digest('base64url');

  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8'),
    ) as SignedDocumentTokenPayload;
    if (!parsed.docId || !parsed.userId || !parsed.sid || !parsed.exp) return null;
    if (parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}
