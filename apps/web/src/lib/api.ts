function resolveApiBaseUrl(): string {
  const configured = (process.env.NEXT_PUBLIC_API_URL || '').trim().replace(/\/+$/, '');
  if (configured === 'same-origin') {
    return '/api/v1';
  }
  if (configured) {
    return /\/api\/v1$/i.test(configured) ? configured : `${configured}/api/v1`;
  }
  // In production without an explicit external API URL, default to same-origin Worker proxy (/api/v1)
  if (process.env.NODE_ENV === 'production') {
    return '/api/v1';
  }
  return 'http://localhost:4000/api/v1';
}

export const API_BASE_URL = resolveApiBaseUrl();

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  preferredLanguage: 'en' | 'hi' | string;
  accountStatus: string;
  emailVerified: boolean;
  mfaEnabled: boolean;
  roles: string[];
  permissions: string[];
  advocateVerificationStatus: string | null;
}

export interface SessionInfo {
  id: string;
  userAgentSummary: string | null;
  createdAt: string;
  lastSeenAt: string | null;
  expiresAt: string;
  isCurrent: boolean;
}

export interface AdminAuditLog {
  id: string;
  actorUserId: string | null;
  actorRoleSnapshot: string;
  action: string;
  resourceType: string;
  resourceId: string | null;
  outcome: 'SUCCESS' | 'DENIED' | 'FAILURE';
  reasonCode: string | null;
  requestId: string | null;
  createdAt: string;
}

export interface AdminFeatureFlag {
  id: string;
  key: string;
  description: string;
  enabled: boolean;
  environment: string;
}

export class ApiClientError extends Error {
  status: number;
  code: string;
  details: unknown[];

  constructor(status: number, code: string, message: string, details: unknown[] = []) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const parts = document.cookie.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

async function ensureCsrfToken(): Promise<string | null> {
  const existing = readCookie('inquirex_csrf');
  if (existing) return existing;
  try {
    const res = await fetch(`${API_BASE_URL}/auth/csrf`, {
      method: 'GET',
      credentials: 'include',
    });
    const json = (await res.json()) as { success?: boolean; data?: { csrfToken?: string } };
    return json.data?.csrfToken ?? readCookie('inquirex_csrf');
  } catch {
    return null;
  }
}

async function request<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
    body?: unknown;
    retryOn401?: boolean;
  } = {},
): Promise<T> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  if (method !== 'GET') {
    const csrf = await ensureCsrfToken();
    if (csrf) headers['X-CSRF-Token'] = csrf;
  }

  const res = await fetch(`${API_BASE_URL}${path}`, {
    method,
    credentials: 'include',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  if (res.status === 401 && options.retryOn401 !== false && path !== '/auth/refresh') {
    const refreshRes = await fetch(`${API_BASE_URL}/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
    });
    if (refreshRes.ok) {
      return request<T>(path, { ...options, retryOn401: false });
    }
  }

  const json = (await res.json().catch(() => ({}))) as {
    success?: boolean;
    data?: T;
    error?: { code?: string; message?: string; details?: unknown[] };
  };

  if (!res.ok || json.success === false) {
    throw new ApiClientError(
      res.status,
      json.error?.code || 'REQUEST_ERROR',
      json.error?.message || `Request failed (${res.status})`,
      json.error?.details || [],
    );
  }

  return json.data as T;
}

export const authApi = {
  googleLoginUrl(portal: 'user' | 'advocate'): string {
    return `${API_BASE_URL}/auth/google?portal=${portal}`;
  },

  register(input: {
    fullName: string;
    email: string;
    password: string;
    preferredLanguage: 'en' | 'hi';
    portal: 'user' | 'advocate';
    termsAccepted: boolean;
    officeCity?: string;
  }) {
    return request<{
      user: AuthUser;
      session: { expiresAt: string };
      verificationRequired: boolean;
      verificationEmailSent: boolean;
    }>('/auth/register', { method: 'POST', body: input, retryOn401: false });
  },

  login(input: {
    email: string;
    password: string;
    portal: 'user' | 'advocate' | 'admin';
    mfaCode?: string;
  }) {
    return request<
      | { mfaRequired: false; user: AuthUser; session: { expiresAt: string } }
      | {
          mfaRequired: true;
          mfaEnrollmentRequired: boolean;
          challengeToken: string;
          totpSecret?: string;
          otpauthUri?: string;
          qrCodeDataUrl?: string;
        }
    >('/auth/login', { method: 'POST', body: input, retryOn401: false });
  },

  verifyAdminMfa(input: { challengeToken: string; code: string }) {
    return request<{ user: AuthUser; session: { expiresAt: string } }>('/auth/admin/mfa/verify', {
      method: 'POST',
      body: input,
      retryOn401: false,
    });
  },

  me() {
    return request<{ user: AuthUser; sessionId: string }>('/auth/me');
  },

  logout() {
    return request<{ loggedOut: boolean }>('/auth/logout', {
      method: 'POST',
      retryOn401: false,
    });
  },

  sessions() {
    return request<SessionInfo[]>('/auth/sessions');
  },

  revokeSession(sessionId: string) {
    return request<{ revoked: boolean; sessionId: string }>(`/auth/sessions/${sessionId}`, {
      method: 'DELETE',
    });
  },

  revokeOtherSessions() {
    return request<{ revokedCount: number }>('/auth/sessions/revoke-others', {
      method: 'POST',
    });
  },

  changePassword(input: { currentPassword: string; newPassword: string }) {
    return request<{ changed: boolean; revokedOtherSessions: number }>('/auth/change-password', {
      method: 'POST',
      body: input,
    });
  },

  resendVerification() {
    return request<{ sent: boolean; alreadyVerified: boolean }>('/auth/resend-verification', {
      method: 'POST',
    });
  },

  verifyEmail(token: string) {
    return request<{ verified: boolean }>('/auth/verify-email', {
      method: 'POST',
      body: { token },
      retryOn401: false,
    });
  },

  forgotPassword(email: string) {
    return request<{ message: string }>('/auth/forgot-password', {
      method: 'POST',
      body: { email },
      retryOn401: false,
    });
  },

  resetPassword(token: string, newPassword: string) {
    return request<{ reset: boolean }>('/auth/reset-password', {
      method: 'POST',
      body: { token, newPassword },
      retryOn401: false,
    });
  },
};

export const usersApi = {
  getMe() {
    return request<{
      id: string;
      email: string;
      displayName: string;
      preferredLanguage: string;
      emailVerified: boolean;
      city: string | null;
      stateCode: string | null;
      roles: string[];
    }>('/users/me');
  },

  updateMe(input: {
    displayName?: string;
    preferredLanguage?: 'en' | 'hi';
    city?: string;
    stateCode?: string;
  }) {
    return request<{
      id: string;
      email: string;
      displayName: string;
      preferredLanguage: string;
    }>('/users/me', { method: 'PATCH', body: input });
  },

  deactivateAccount(input: { password?: string; reason?: string }) {
    return request<{ deactivated: boolean }>('/users/me/deactivate', {
      method: 'POST',
      body: input,
    });
  },

  deleteAccount(input: { confirmation: string; password?: string; reason?: string }) {
    return request<{ deleted: boolean; purgedPrivateDocs: number }>('/users/me/delete', {
      method: 'POST',
      body: input,
    });
  },
};

export interface PublicAdvocate {
  id: string;
  publicDisplayName: string;
  professionalBio: string | null;
  yearsOfExperience: number | null;
  primaryLanguage: string | null;
  languages: string[];
  practiceAreas: string[];
  courtsOfPractice: string[];
  officeCity: string | null;
  officeStateCode: string | null;
  availabilityStatus: 'AVAILABLE' | 'BY_APPOINTMENT' | 'UNAVAILABLE' | string;
  verificationStatus: string;
  verifiedAt: string | null;
  isDemoProfile: boolean;
  existingConversation: {
    conversationId: string;
    status: 'ACTIVE' | 'COMPLETED' | 'ARCHIVED';
    lastMessageAt: string | null;
  } | null;
}

export interface ConversationSummary {
  id: string;
  status: 'ACTIVE' | 'COMPLETED' | 'ARCHIVED';
  lastMessagePreview: string | null;
  lastMessageAt: string;
  unreadCount: number;
  messageCount: number;
  peerUserId: string;
  peerOnline: boolean;
  matter: {
    id: string;
    referenceCode: string;
    title: string;
    category: string;
    status: string;
  };
  advocate: {
    id: string;
    publicDisplayName: string;
    officeCity: string | null;
    officeStateCode: string | null;
    practiceAreas: string[];
    languages: string[];
    availabilityStatus: string;
    isDemoProfile: boolean;
    verificationStatus: string;
  };
  client: {
    id: string;
    displayName: string;
  };
  viewerRole: 'USER' | 'ADVOCATE';
}

export interface ConversationAttachment {
  name: string;
  mimeType: string;
  sizeBytes: number;
  kind: 'IMAGE' | 'VOICE' | 'FILE';
  durationSeconds: number | null;
  url: string;
}

export interface ConversationMessageItem {
  id: string;
  senderUserId: string;
  senderName: string;
  senderRole: string;
  isMine: boolean;
  body: string;
  attachment?: ConversationAttachment | null;
  readAt?: string | null;
  createdAt: string;
}

export interface CallSessionDTO {
  id: string;
  conversationId: string;
  matterId: string;
  matterReferenceCode: string;
  matterTitle: string;
  callType: 'AUDIO' | 'VIDEO';
  status: 'RINGING' | 'ACTIVE' | 'COMPLETED' | 'DECLINED' | 'MISSED' | 'CANCELLED';
  transport: string;
  caller: { id: string; displayName: string };
  callee: { id: string; displayName: string };
  startedAt: string | null;
  endedAt: string | null;
  durationSeconds: number | null;
  createdAt: string;
}

export interface ConversationCallItem {
  id: string;
  callType: 'AUDIO' | 'VIDEO';
  status: 'RINGING' | 'ACTIVE' | 'COMPLETED' | 'DECLINED' | 'MISSED' | 'CANCELLED';
  caller: { id: string; displayName: string };
  callee: { id: string; displayName: string };
  startedAt?: string | null;
  endedAt?: string | null;
  durationSeconds: number | null;
  createdAt: string;
}

export type AdvocateDocumentType =
  | 'LLB_DEGREE_CERTIFICATE'
  | 'LLB_PROVISIONAL_CERTIFICATE'
  | 'LLB_MARKSHEETS'
  | 'PRIOR_GRADUATION_CERTIFICATE'
  | 'BAR_COUNCIL_ENROLLMENT_CERTIFICATE'
  | 'AIBE_PASS_CERTIFICATE'
  | 'CERTIFICATE_OF_PRACTICE'
  | 'RESUME_CV'
  | 'PROFILE_PHOTO';

export type AdvocateDocumentReviewStatus =
  | 'UPLOADED'
  | 'UNDER_REVIEW'
  | 'VERIFIED'
  | 'REJECTED'
  | 'REPLACEMENT_REQUIRED';

export interface AdvocateVerificationDocumentDTO {
  id: string;
  documentType: AdvocateDocumentType;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  version: number;
  isCurrent: boolean;
  status: AdvocateDocumentReviewStatus;
  adminRemark: string | null;
  reviewedAt: string | null;
  uploadedAt: string;
}

export interface AdvocateDocumentRequirement {
  type: AdvocateDocumentType;
  section: 'PERSONAL' | 'EDUCATION' | 'BAR_COUNCIL' | 'RESUME';
  label: string;
  description: string;
  required: boolean;
  alternativeGroup?: 'LLB_CREDENTIAL';
  allowedFormat: 'PDF' | 'IMAGE';
  maxBytes: number;
}

export interface SignedDocumentAccessDTO {
  documentId: string;
  fileName: string;
  mimeType: string;
  expiresAt: string;
  previewUrl: string;
  downloadUrl: string;
}

export interface AdminVerificationItem {
  id: string;
  advocateProfileId: string;
  submissionNumber: number;
  applicantName: string;
  fullLegalName: string | null;
  email: string;
  officeCity: string | null;
  officeStateCode: string | null;
  practiceAreas: string[];
  stateBarCouncil: string;
  enrollmentRef: string;
  enrollmentYear: number | null;
  status:
    | 'SUBMITTED'
    | 'UNDER_REVIEW'
    | 'ADDITIONAL_INFORMATION_REQUIRED'
    | 'RESUBMITTED'
    | 'VERIFIED_FOR_PLATFORM_PROFILE'
    | 'REJECTED';
  decisionReason: string | null;
  submittedAt: string;
  reviewStartedAt: string | null;
  reviewedAt: string | null;
  documentsTotal: number;
  documentsVerified: number;
  documentsActionRequired: number;
}

export interface AdminVerificationDetail {
  id: string;
  advocateProfileId: string;
  submissionNumber: number;
  status: AdminVerificationItem['status'];
  decisionReason: string | null;
  submittedAt: string;
  reviewStartedAt: string | null;
  reviewedAt: string | null;
  approvalReadiness: {
    canApprove: boolean;
    hasVerifiedLlb: boolean;
    hasVerifiedBar: boolean;
    hasUnresolvedBadDoc: boolean;
    accountActive: boolean;
  };
  personal: {
    fullLegalName: string;
    publicDisplayName: string;
    email: string;
    mobileNumber: string | null;
    dateOfBirth: string | null;
    residentialAddress: string | null;
    officeAddress: string | null;
    officeCity: string | null;
    officeStateCode: string | null;
    pinCode: string | null;
    accountStatus: string;
  };
  education: {
    lawDegree: string;
    llbCourseType: string | null;
    universityName: string | null;
    collegeName: string | null;
    admissionYear: number | null;
    passingYear: number | null;
    degreeRegistrationNumber: string | null;
  };
  barCouncil: {
    stateBarCouncil: string;
    enrollmentDisplayMask: string;
    enrollmentDate: string | null;
    enrollmentYear: number | null;
    currentPlaceOfPractice: string | null;
    aibeStatus: string | null;
    aibeRollNumber: string | null;
    copStatus: string | null;
    copDetails: string | null;
  };
  professional: {
    yearsOfExperience: number | null;
    primaryPracticeArea: string | null;
    practiceAreas: string[];
    courtsOfPractice: string[];
    languages: string[];
    professionalBio: string | null;
    lawFirmName: string | null;
    consultationFeeInr: number | null;
    onlineConsultationEnabled: boolean;
    inPersonConsultationEnabled: boolean;
    availabilityStatus: string;
    publicListingEnabled: boolean;
    profileStatus: string;
  };
  documents: AdvocateVerificationDocumentDTO[];
  applicationHistory: {
    id: string;
    submissionNumber: number;
    stateBarCouncil: string;
    enrollmentDisplayMask: string;
    status: string;
    decisionReason: string | null;
    createdAt: string;
    reviewedAt: string | null;
  }[];
  auditHistory: {
    id: string;
    action: string;
    actorRoleSnapshot: string;
    outcome: string;
    reasonCode: string | null;
    createdAt: string;
  }[];
}

export interface OwnAdvocateProfile {
  id: string;
  publicDisplayName: string;
  professionalBio: string | null;
  yearsOfExperience: number | null;
  primaryLanguage: string | null;
  languages: string[];
  practiceAreas: string[];
  courtsOfPractice: string[];
  officeCity: string | null;
  officeStateCode: string | null;
  availabilityStatus: 'AVAILABLE' | 'BY_APPOINTMENT' | 'UNAVAILABLE' | string;
  profileStatus: string;
  verificationStatus: string;
  verifiedAt: string | null;
  latestApplication: {
    id: string;
    submissionNumber: number;
    stateBarCouncil: string;
    enrollmentDisplayMask: string;
    enrollmentDate: string | null;
    enrollmentYear: number | null;
    currentPlaceOfPractice: string | null;
    aibeStatus: string | null;
    aibeRollNumber: string | null;
    copStatus: string | null;
    copDetails: string | null;
    status: string;
    decisionReason: string | null;
    reviewStartedAt: string | null;
    createdAt: string;
    reviewedAt: string | null;
  } | null;
  personal: {
    fullLegalName: string;
    publicDisplayName: string;
    dateOfBirth: string | null;
    email: string;
    mobileNumber: string | null;
    residentialAddress: string | null;
    officeAddress: string | null;
    officeCity: string | null;
    officeStateCode: string | null;
    pinCode: string | null;
    profilePhotoDocId: string | null;
  };
  education: {
    lawDegree: string;
    llbCourseType: 'THREE_YEAR' | 'FIVE_YEAR_INTEGRATED' | string;
    universityName: string | null;
    collegeName: string | null;
    admissionYear: number | null;
    passingYear: number | null;
    degreeRegistrationNumber: string | null;
  };
  barCouncil: {
    stateBarCouncil: string;
    enrollmentDisplayMask: string | null;
    hasStoredEnrollment: boolean;
    enrollmentDate: string;
    enrollmentYear: number | null;
    currentPlaceOfPractice: string;
    aibeStatus: 'PASSED' | 'AWAITING_RESULT' | 'NOT_APPLICABLE' | string;
    aibeRollNumber: string;
    copStatus: 'ISSUED' | 'PENDING' | 'NOT_APPLICABLE' | string;
    copDetails: string;
  };
  professional: {
    yearsOfExperience: number | null;
    primaryPracticeArea: string;
    practiceAreas: string[];
    courtsOfPractice: string[];
    languages: string[];
    professionalBio: string | null;
    lawFirmName: string | null;
    officeAddress: string | null;
    consultationFeeInr: number | null;
    onlineConsultationEnabled: boolean;
    inPersonConsultationEnabled: boolean;
    availabilityStatus: 'AVAILABLE' | 'BY_APPOINTMENT' | 'UNAVAILABLE' | string;
    publicListingEnabled: boolean;
  };
  documents: AdvocateVerificationDocumentDTO[];
  documentHistory: AdvocateVerificationDocumentDTO[];
  applications: {
    id: string;
    submissionNumber: number;
    stateBarCouncil: string;
    enrollmentDisplayMask: string;
    enrollmentYear: number | null;
    status: string;
    decisionReason: string | null;
    createdAt: string;
    reviewStartedAt: string | null;
    reviewedAt: string | null;
  }[];
  notifications: {
    id: string;
    category: string;
    title: string;
    body: string;
    readAt: string | null;
    createdAt: string;
  }[];
  unreadNotificationsCount: number;
  summary: {
    applicationStatus: string;
    profileStatus: string;
    publicListingActive: boolean;
    progressPercent: number;
    totalUploaded: number;
    verifiedCount: number;
    pendingCount: number;
    replacementRequiredCount: number;
    rejectedCount: number;
    canSubmit: boolean;
    missingForSubmission: string[];
    timeline: {
      key: string;
      label: string;
      state: 'DONE' | 'CURRENT' | 'ACTION_REQUIRED' | 'PENDING';
      timestamp: string | null;
    }[];
  };
  requirements: AdvocateDocumentRequirement[];
}

export interface AdvocateVerificationCertificate {
  certificateId: string;
  stateBarCouncil: string;
  enrollmentDisplayMask: string;
  enrollmentYear: number;
  verifiedAt: string;
  status: string;
  isDemoProfile: boolean;
  verificationMethod: string;
  checks: {
    id: string;
    label: string;
    labelHi: string;
    verified: boolean;
  }[];
}

export interface PublicAdvocateDetail extends Omit<PublicAdvocate, 'existingConversation'> {
  peerOnline: boolean;
  existingConversation: {
    conversationId: string;
    status: 'ACTIVE' | 'COMPLETED' | 'ARCHIVED';
    lastMessageAt: string | null;
    matterReferenceCode: string | null;
    matterTitle: string | null;
  } | null;
  verificationCertificate: AdvocateVerificationCertificate;
}

export const advocatesApi = {
  list(params?: {
    q?: string;
    practiceArea?: string;
    language?: string;
    city?: string;
    availability?: string;
  }) {
    const sp = new URLSearchParams();
    if (params?.q) sp.set('q', params.q);
    if (params?.practiceArea && params.practiceArea !== 'ALL') {
      sp.set('practiceArea', params.practiceArea);
    }
    if (params?.language && params.language !== 'ALL') {
      sp.set('language', params.language);
    }
    if (params?.city && params.city !== 'ALL') sp.set('city', params.city);
    if (params?.availability && params.availability !== 'ALL') {
      sp.set('availability', params.availability);
    }
    const qs = sp.toString();
    return request<{
      demoVerificationMode: boolean;
      total: number;
      advocates: PublicAdvocate[];
    }>(`/advocates${qs ? `?${qs}` : ''}`);
  },

  detail(advocateProfileId: string) {
    return request<{
      demoVerificationMode: boolean;
      advocate: PublicAdvocateDetail;
    }>(`/advocates/${encodeURIComponent(advocateProfileId)}`);
  },

  startConversation(
    advocateProfileId: string,
    input: { matterTitle: string; category: string; initialMessage?: string },
  ) {
    return request<{
      conversationId: string;
      matterId: string;
      matterReferenceCode: string;
      reused: boolean;
    }>(`/advocates/${advocateProfileId}/conversations`, {
      method: 'POST',
      body: input,
    });
  },
};

export const conversationsApi = {
  list() {
    return request<ConversationSummary[]>('/conversations');
  },

  messages(conversationId: string) {
    return request<{
      conversation: {
        id: string;
        status: 'ACTIVE' | 'COMPLETED' | 'ARCHIVED';
        peerUserId: string;
        peerOnline: boolean;
        matter: { id: string; referenceCode: string; title: string; category: string };
        advocate: {
          id: string;
          publicDisplayName: string;
          officeCity: string | null;
          practiceAreas: string[];
          isDemoProfile: boolean;
        };
      };
      messages: ConversationMessageItem[];
    }>(`/conversations/${conversationId}/messages`);
  },

  send(conversationId: string, body: string) {
    return request<ConversationMessageItem>(`/conversations/${conversationId}/messages`, {
      method: 'POST',
      body: { body },
    });
  },

  async sendAttachment(
    conversationId: string,
    file: File | Blob,
    options?: {
      fileName?: string;
      body?: string;
      kind?: 'IMAGE' | 'VOICE' | 'FILE';
      durationSeconds?: number;
    },
  ): Promise<ConversationMessageItem> {
    const csrf = await ensureCsrfToken();
    const form = new FormData();
    if (file instanceof File) {
      form.append('file', file);
    } else {
      form.append('file', file, options?.fileName || 'voice-message.webm');
    }
    if (options?.body) form.append('body', options.body);
    if (options?.kind) form.append('kind', options.kind);
    if (options?.durationSeconds !== undefined) {
      form.append('durationSeconds', String(Math.round(options.durationSeconds)));
    }

    const headers: Record<string, string> = { Accept: 'application/json' };
    if (csrf) headers['X-CSRF-Token'] = csrf;

    const res = await fetch(`${API_BASE_URL}/conversations/${conversationId}/attachments`, {
      method: 'POST',
      credentials: 'include',
      headers,
      body: form,
    });
    const json = (await res.json().catch(() => ({}))) as {
      success?: boolean;
      data?: ConversationMessageItem;
      error?: { code?: string; message?: string };
    };
    if (!res.ok || !json.success || !json.data) {
      throw new ApiClientError(
        res.status,
        json.error?.code || 'ATTACHMENT_UPLOAD_FAILED',
        json.error?.message || 'Unable to send attachment.',
      );
    }
    return json.data;
  },

  attachmentUrl(relativeUrl: string) {
    if (relativeUrl.startsWith('http://') || relativeUrl.startsWith('https://')) {
      return relativeUrl;
    }
    const origin = API_BASE_URL.replace(/\/api\/v1\/?$/, '');
    return `${origin}${relativeUrl}`;
  },

  updateStatus(conversationId: string, status: 'ACTIVE' | 'COMPLETED') {
    return request<{ id: string; status: 'ACTIVE' | 'COMPLETED' }>(
      `/conversations/${conversationId}/status`,
      {
        method: 'PATCH',
        body: { status },
      },
    );
  },

  remove(conversationId: string) {
    return request<{ deleted: boolean; id: string }>(`/conversations/${conversationId}`, {
      method: 'DELETE',
    });
  },
};

export const callsApi = {
  start(conversationId: string, callType: 'AUDIO' | 'VIDEO') {
    return request<{ call: CallSessionDTO; peerOnline: boolean }>(
      `/conversations/${conversationId}/calls`,
      {
        method: 'POST',
        body: { callType },
      },
    );
  },
  listForConversation(conversationId: string) {
    return request<ConversationCallItem[]>(`/conversations/${conversationId}/calls`);
  },
  active() {
    return request<{ call: CallSessionDTO | null }>('/calls/active');
  },
  accept(callId: string) {
    return request<{ call: CallSessionDTO }>(`/calls/${callId}/accept`, { method: 'POST' });
  },
  decline(callId: string) {
    return request<{ call: CallSessionDTO }>(`/calls/${callId}/decline`, { method: 'POST' });
  },
  cancel(callId: string) {
    return request<{ call: CallSessionDTO }>(`/calls/${callId}/cancel`, { method: 'POST' });
  },
  end(callId: string) {
    return request<{ call: CallSessionDTO }>(`/calls/${callId}/end`, { method: 'POST' });
  },
};

export interface UpdateAdvocateProfileInput {
  publicDisplayName: string;
  fullLegalName?: string;
  dateOfBirth?: string;
  mobileNumber?: string;
  residentialAddress?: string;
  officeAddress?: string;
  officeCity?: string;
  officeStateCode?: string;
  pinCode?: string;
  lawDegree?: string;
  llbCourseType?: 'THREE_YEAR' | 'FIVE_YEAR_INTEGRATED';
  universityName?: string;
  collegeName?: string;
  admissionYear?: number;
  passingYear?: number;
  degreeRegistrationNumber?: string;
  stateBarCouncil?: string;
  enrollmentDate?: string;
  enrollmentYear?: number;
  currentPlaceOfPractice?: string;
  aibeStatus?: 'PASSED' | 'AWAITING_RESULT' | 'NOT_APPLICABLE';
  aibeRollNumber?: string;
  copStatus?: 'ISSUED' | 'PENDING' | 'NOT_APPLICABLE';
  copDetails?: string;
  professionalBio?: string;
  yearsOfExperience?: number;
  primaryPracticeArea?: string;
  primaryLanguage?: string;
  languages?: string[];
  practiceAreas?: string[];
  courtsOfPractice?: string[];
  lawFirmName?: string;
  consultationFeeInr?: number;
  onlineConsultationEnabled?: boolean;
  inPersonConsultationEnabled?: boolean;
  publicListingEnabled?: boolean;
  availabilityStatus?: 'AVAILABLE' | 'BY_APPOINTMENT' | 'UNAVAILABLE';
}

export const advocateSelfApi = {
  me() {
    return request<OwnAdvocateProfile>('/advocate/me');
  },
  updateProfile(input: UpdateAdvocateProfileInput) {
    return request<OwnAdvocateProfile>('/advocate/profile', {
      method: 'PUT',
      body: input,
    });
  },
  async uploadDocument(
    documentType: AdvocateDocumentType,
    file: File,
    onProgress?: (pct: number) => void,
  ): Promise<AdvocateVerificationDocumentDTO> {
    const csrf = await ensureCsrfToken();
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `${API_BASE_URL}/advocate/documents`);
      xhr.withCredentials = true;
      xhr.setRequestHeader('Accept', 'application/json');
      if (csrf) xhr.setRequestHeader('X-CSRF-Token', csrf);

      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && onProgress) {
          onProgress(Math.round((ev.loaded / ev.total) * 100));
        }
      };

      xhr.onerror = () =>
        reject(new ApiClientError(0, 'NETWORK_ERROR', 'Network error while uploading document.'));

      xhr.onload = () => {
        let json: {
          success?: boolean;
          data?: AdvocateVerificationDocumentDTO;
          error?: { code?: string; message?: string };
          message?: string;
        } = {};
        try {
          json = JSON.parse(xhr.responseText || '{}') as typeof json;
        } catch {
          // ignore
        }
        if (xhr.status >= 200 && xhr.status < 300 && json.success && json.data) {
          resolve(json.data);
        } else {
          reject(
            new ApiClientError(
              xhr.status,
              json.error?.code || 'DOCUMENT_UPLOAD_FAILED',
              json.error?.message ||
                (typeof json.message === 'string' ? json.message : 'Unable to upload document.'),
            ),
          );
        }
      };

      const form = new FormData();
      form.append('documentType', documentType);
      form.append('file', file);
      xhr.send(form);
    });
  },
  deleteDocument(docId: string) {
    return request<{ deleted: boolean; id: string }>(`/advocate/documents/${docId}`, {
      method: 'DELETE',
    });
  },
  getDocumentAccess(docId: string) {
    return request<SignedDocumentAccessDTO>(`/advocate/documents/${docId}/token`);
  },
  resolveFileUrl(relativeUrl: string) {
    if (relativeUrl.startsWith('http://') || relativeUrl.startsWith('https://')) {
      return relativeUrl;
    }
    const origin = API_BASE_URL.replace(/\/api\/v1\/?$/, '');
    return `${origin}${relativeUrl}`;
  },
  markNotificationsRead() {
    return request<{ updated: boolean }>('/advocate/notifications/read', {
      method: 'PATCH',
    });
  },
  submitVerification(input: {
    stateBarCouncil: string;
    enrollmentNumber?: string;
    enrollmentDate?: string;
    enrollmentYear?: number;
    currentPlaceOfPractice?: string;
    aibeStatus?: 'PASSED' | 'AWAITING_RESULT' | 'NOT_APPLICABLE';
    aibeRollNumber?: string;
    copStatus?: 'ISSUED' | 'PENDING' | 'NOT_APPLICABLE';
    copDetails?: string;
  }) {
    return request<{
      applicationId: string;
      submissionNumber: number;
      status: string;
      enrollmentDisplayMask: string;
    }>('/advocate/verification', {
      method: 'POST',
      body: input,
    });
  },
};

export interface PrivateRagDocument {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  extractionMethod: string;
  extractedCharCount: number;
  pageCount: number;
  chunkCount: number;
  status: 'INDEXED' | 'OCR_EMPTY' | 'FAILED';
  createdAt: string;
}

export interface RagCitationItem {
  id: string;
  title: string;
  authority: string;
  section: string;
  page: number;
  documentType: string;
  excerpt: string;
  statusNote: string;
  sourceUrl: string;
  documentId?: string;
}

export interface RagChatResponse {
  grounded: boolean;
  usedPrivateDocuments: boolean;
  usedKnowledgeBase?: boolean;
  language: 'en' | 'hi' | 'mixed';
  responseStyle: 'SIMPLE' | 'STANDARD' | 'DETAILED';
  text: string;
  citations: RagCitationItem[];
  disclaimer: string;
}

export const ragApi = {
  listDocuments() {
    return request<PrivateRagDocument[]>('/ai/documents');
  },

  async uploadDocument(file: File): Promise<PrivateRagDocument> {
    const csrf = await ensureCsrfToken();
    const form = new FormData();
    form.append('file', file);

    const headers: Record<string, string> = { Accept: 'application/json' };
    if (csrf) headers['X-CSRF-Token'] = csrf;

    const res = await fetch(`${API_BASE_URL}/ai/documents`, {
      method: 'POST',
      credentials: 'include',
      headers,
      body: form,
    });

    const json = (await res.json().catch(() => ({}))) as {
      success?: boolean;
      data?: PrivateRagDocument;
      error?: { code?: string; message?: string; details?: unknown[] };
    };

    if (!res.ok || json.success === false) {
      throw new ApiClientError(
        res.status,
        json.error?.code || 'UPLOAD_ERROR',
        json.error?.message || `Upload failed (${res.status})`,
        json.error?.details || [],
      );
    }
    return json.data as PrivateRagDocument;
  },

  deleteDocument(documentId: string) {
    return request<{ deleted: boolean; id: string }>(`/ai/documents/${documentId}`, {
      method: 'DELETE',
    });
  },

  chat(input: {
    message: string;
    language?: 'auto' | 'en' | 'hi' | 'mixed';
    responseStyle: 'SIMPLE' | 'STANDARD' | 'DETAILED';
    documentIds?: string[];
  }) {
    return request<RagChatResponse>('/ai/chat', {
      method: 'POST',
      body: input,
    });
  },

  translate(text: string, targetLanguage: 'en' | 'hi') {
    return request<{
      translatedText: string;
      targetLanguage: 'en' | 'hi';
      cached: boolean;
    }>('/ai/translate', {
      method: 'POST',
      body: { text, targetLanguage },
    });
  },
};

export interface TtsLanguageOption {
  code: string;
  shortCode: string;
  label: string;
  nativeLabel: string;
  primary: boolean;
}

export interface TtsSpeakerOption {
  id: string;
  label: string;
  gender: 'female' | 'male';
  style: string;
  model: string;
}

export interface TtsConfigResponse {
  configured: boolean;
  provider: string;
  model: string;
  defaultLanguage: string;
  defaultSpeaker: string;
  maxTextLength: number;
  languages: TtsLanguageOption[];
  speakers: TtsSpeakerOption[];
}

export interface TtsTranscribeResponse {
  transcript: string;
  languageCode: string;
  language: 'en' | 'hi' | 'mixed';
  languageProbability: number | null;
  model: string;
}

export const ttsApi = {
  config() {
    return request<TtsConfigResponse>('/tts/config');
  },

  async transcribe(
    audioBlob: Blob,
    fileName = 'speech.webm',
    signal?: AbortSignal,
    retryOn401 = true,
  ): Promise<TtsTranscribeResponse> {
    const csrf = await ensureCsrfToken();
    const form = new FormData();
    form.append('file', audioBlob, fileName);

    const headers: Record<string, string> = { Accept: 'application/json' };
    if (csrf) headers['X-CSRF-Token'] = csrf;

    const res = await fetch(`${API_BASE_URL}/tts/transcribe`, {
      method: 'POST',
      credentials: 'include',
      headers,
      body: form,
      signal,
    });

    if (res.status === 401 && retryOn401) {
      const refreshRes = await fetch(`${API_BASE_URL}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
      });
      if (refreshRes.ok) {
        return ttsApi.transcribe(audioBlob, fileName, signal, false);
      }
    }

    const json = (await res.json().catch(() => ({}))) as {
      success?: boolean;
      data?: TtsTranscribeResponse;
      error?: { code?: string; message?: string };
      message?: string;
    };

    if (!res.ok || json.success === false || !json.data) {
      const message =
        json.error?.message ||
        (typeof json.message === 'string'
          ? json.message
          : 'Unable to transcribe speech audio.');
      throw new ApiClientError(res.status, json.error?.code || 'STT_ERROR', message);
    }

    return json.data;
  },

  async speak(input: {
    text: string;
    language?: string;
    speaker?: string;
    pace?: number;
    signal?: AbortSignal;
  }): Promise<{ blob: Blob; language: string; cacheHit: boolean }> {
    const csrf = await ensureCsrfToken();
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'audio/mpeg, audio/wav, application/json',
    };
    if (csrf) headers['X-CSRF-Token'] = csrf;

    const res = await fetch(`${API_BASE_URL}/tts/speak`, {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify({
        text: input.text,
        language: input.language,
        speaker: input.speaker,
        pace: input.pace,
      }),
      signal: input.signal,
    });

    if (!res.ok) {
      const json = (await res.json().catch(() => ({}))) as {
        error?: { code?: string; message?: string };
        message?: string;
      };
      const message =
        json.error?.message ||
        (typeof json.message === 'string' ? json.message : 'Unable to generate speech audio.');
      throw new ApiClientError(res.status, json.error?.code || 'TTS_ERROR', message);
    }

    const blob = await res.blob();
    if (!blob || blob.size < 32) {
      throw new ApiClientError(502, 'TTS_EMPTY_AUDIO', 'Received empty audio from server.');
    }

    return {
      blob,
      language: res.headers.get('X-TTS-Language') || input.language || 'en-IN',
      cacheHit: res.headers.get('X-TTS-Cache') === 'HIT',
    };
  },
};

export interface AdminManagedAdvocate {
  id: string;
  userId: string;
  publicDisplayName: string;
  email: string;
  accountStatus: string;
  profileStatus: string;
  publicListingEnabled: boolean;
  isDemoProfile: boolean;
  officeCity: string | null;
  officeStateCode: string | null;
  stateBarCouncil: string | null;
  practiceAreas: string[];
  languages: string[];
  availabilityStatus: string;
  verificationStatus: string;
  latestApplicationId: string | null;
  enrollmentDisplayMask: string | null;
  mattersCount: number;
  conversationsCount: number;
  documentsCount: number;
  lastLoginAt: string | null;
  createdAt: string;
}

export type AdminRangeKey = '7d' | '30d' | '90d' | '12m';

export interface AdminAnalyticsBucket {
  label: string;
  tick: string;
  users: number;
  previousUsers: number;
  advocates: number;
  previousAdvocates: number;
  activity: number;
  previousActivity: number;
}

export interface AdminRangeSeries {
  points: AdminAnalyticsBucket[];
  summary: {
    usersCur: number;
    usersPrev: number;
    advocatesCur: number;
    advocatesPrev: number;
    activityCur: number;
    activityPrev: number;
  };
}

export interface AdminOverviewData {
  counts: {
    totalUsers: number;
    activeUsers: number;
    suspendedUsers: number;
    deactivatedUsers: number;
    totalAdvocates: number;
    verifiedAdvocates: number;
    activePublicAdvocates: number;
    suspendedAdvocates: number;
    pendingVerifications: number;
    docsRequiredVerifications: number;
    activeAdmins: number;
    totalMatters: number;
    activeConversations: number;
    totalCalls: number;
    completedCalls: number;
    totalPrivateVaultDocs: number;
    enabledFlagsCount: number;
    totalFlagsCount: number;
  };
  analytics?: Record<AdminRangeKey, AdminRangeSeries>;
  advocates: AdminManagedAdvocate[];
}

export interface AdminManagedUser {
  id: string;
  email: string;
  displayName: string;
  preferredLanguage: string;
  accountStatus: string;
  emailVerified: boolean;
  city: string | null;
  stateCode: string | null;
  roles: string[];
  mattersCount: number;
  conversationsCount: number;
  privateDocsCount: number;
  activeSessionsCount: number;
  lastLoginAt: string | null;
  createdAt: string;
}

export type AdminApiUsageRange = '24h' | '7d' | '30d' | 'all';

export interface LiveKeyProbeDTO {
  envKeyName: string;
  provider: string;
  configured: boolean;
  ok: boolean;
  statusCode: number | null;
  latencyMs: number;
  message: string;
  checkedAt: string;
}

export interface AdminApiUsageDashboard {
  range: AdminApiUsageRange;
  generatedAt: string;
  summary: {
    totalCalls: number;
    liveUpstreamCalls: number;
    cacheHits: number;
    cacheSavingsPct: number;
    successCalls: number;
    failedCalls: number;
    quota402Count: number;
    rateLimit429Count: number;
    successRatePct: number;
    avgLatencyMs: number;
    p95LatencyMs: number;
    totalChars: number;
    totalTokens: number;
    totalAudioBytes: number;
    totalEmails: number;
  };
  alerts: {
    severity: 'critical' | 'warning';
    envKeyName: string;
    provider: string;
    title: string;
    detail: string;
    lastSeenAt: string;
  }[];
  keys: {
    envKeyName: string;
    label: string;
    provider: string;
    configured: boolean;
    maskedKey: string | null;
    status: 'healthy' | 'quota_exhausted' | 'auth_error' | 'degraded' | 'not_configured';
    services: string[];
    totalCalls: number;
    liveCalls: number;
    cacheHits: number;
    failedCalls: number;
    quota402Count: number;
    avgLatencyMs: number;
    lastUsedAt: string | null;
    lastStatusCode: number | null;
    lastErrorCode: string | null;
    lastProbe: LiveKeyProbeDTO | null;
  }[];
  services: {
    id: string;
    label: string;
    provider: string;
    service: string;
    envKeyName: string;
    totalCalls: number;
    liveCalls: number;
    cacheHits: number;
    failedCalls: number;
    successRatePct: number;
    avgLatencyMs: number;
    inputUnits: number;
    outputUnits: number;
    unitType: string;
    modelsUsed: string[];
    lastUsedAt: string | null;
  }[];
  timeline: {
    label: string;
    tick: string;
    total: number;
    tts: number;
    stt: number;
    chat: number;
    other: number;
    errors: number;
    cacheHits: number;
  }[];
  recentEvents: {
    id: string;
    provider: string;
    service: string;
    envKeyName: string;
    model: string | null;
    statusCode: number | null;
    success: boolean;
    cacheHit: boolean;
    latencyMs: number;
    inputUnits: number;
    outputUnits: number;
    unitType: string;
    errorCode: string | null;
    actorRole: string | null;
    createdAt: string;
  }[];
}

export interface AiProviderVersionDTO {
  id: string;
  version: number;
  maskedKey: string;
  encryptionVersion: string;
  isActive: boolean;
  validatedAt: string | null;
  validationStatus: 'VALID' | 'INVALID' | 'REVOKED';
  validationMessage: string | null;
  activatedAt: string | null;
  deactivatedAt: string | null;
  createdAt: string;
}

export interface ManagedAiProviderDTO {
  provider: 'SARVAM_AI';
  displayName: string;
  description: string;
  services: string[];
  isEnabled: boolean;
  source: 'VAULT_DB' | 'ENV_FALLBACK' | 'DEACTIVATED' | 'UNCONFIGURED';
  connectionStatus: 'CONNECTED' | 'DISCONNECTED' | 'ERROR';
  maskedKey: string | null;
  activeVersion: number | null;
  activeVersionId: string | null;
  ttsAvailable: boolean;
  llmAvailable: boolean;
  sttAvailable: boolean;
  lastValidatedAt: string | null;
  lastValidationResult: string | null;
  lastErrorCategory: string | null;
  lastErrorMessage: string | null;
  lastErrorAt: string | null;
  versions: AiProviderVersionDTO[];
}

export interface AiProvidersDashboardDTO {
  encryptionKeyConfigured: boolean;
  encryptionAlgorithm: string;
  providers: ManagedAiProviderDTO[];
  auditHistory: {
    id: string;
    actorRole: string;
    actorUserId: string | null;
    action: string;
    provider: string | null;
    outcome: string;
    reason: string | null;
    createdAt: string;
  }[];
}

export interface AiProviderValidationResultDTO {
  valid: boolean;
  provider: string;
  maskedKey: string;
  ttsAvailable: boolean;
  llmAvailable: boolean;
  sttAvailable: boolean;
  ttsLatencyMs: number;
  llmLatencyMs: number;
  errorCategory: string | null;
  message: string;
  validationToken: string | null;
  expiresInSeconds: number | null;
}

export type KnowledgeBaseAudience = 'USER' | 'ADVOCATE' | 'BOTH';
export type KnowledgeBaseDocumentStatus =
  | 'DRAFT'
  | 'PROCESSING'
  | 'INDEXED'
  | 'PUBLISHED'
  | 'FAILED'
  | 'DISABLED'
  | 'ARCHIVED';
export type KnowledgeBaseVersionStatus =
  | 'PROCESSING'
  | 'INDEXED'
  | 'PUBLISHED'
  | 'SUPERSEDED'
  | 'FAILED'
  | 'ARCHIVED';

export type LegalAuthorityType =
  | 'OFFICIAL_LEGISLATION'
  | 'GOVERNMENT_NOTIFICATION'
  | 'OFFICIAL_RULES_REGULATIONS'
  | 'COURT_JUDGMENT'
  | 'GOVERNMENT_PUBLICATION'
  | 'VERIFIED_SECONDARY_REFERENCE'
  | 'INTERNAL_REFERENCE'
  | 'GENERAL_EDUCATIONAL';

export interface KnowledgeBaseVersionDTO {
  id: string;
  versionNumber: number;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256Short: string;
  storageProvider?: string;
  extractionMethod: string;
  extractedCharCount: number;
  pageCount: number;
  chunkCount: number;
  embeddingProvider?: string;
  embeddingModel: string;
  embeddingModelRevision?: string | null;
  embeddingDimensions: number;
  chunkingVersion?: string;
  normalizationVersion?: string;
  ocrStatus?: string;
  ocrConfidence?: number | null;
  lowQualityPages?: number[];
  status: KnowledgeBaseVersionStatus;
  progressPct: number;
  processingStage: string;
  retryCount: number;
  errorMessage: string | null;
  malwareScanStatus: string;
  promptInjectionCount: number;
  indexedAt: string | null;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface KnowledgeBaseDocumentItemDTO {
  id: string;
  title: string;
  description: string | null;
  category: string;
  tags: string[];
  audience: KnowledgeBaseAudience;
  jurisdiction?: string;
  language?: string;
  documentType?: string;
  authorityType?: LegalAuthorityType;
  sourceAuthority?: string | null;
  sourceUrl?: string | null;
  publicationDate?: string | null;
  effectiveDate?: string | null;
  amendmentDate?: string | null;
  lastVerifiedDate?: string | null;
  isSuperseded?: boolean;
  status: KnowledgeBaseDocumentStatus;
  activeVersionId: string | null;
  latestVersionNumber: number;
  hasPendingReplacement: boolean;
  uploadedBy: {
    id: string;
    displayName: string;
    email: string;
  };
  publishedAt: string | null;
  disabledAt: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  activeVersion: KnowledgeBaseVersionDTO | null;
  latestVersion: KnowledgeBaseVersionDTO | null;
  versionCount: number;
}

export interface KnowledgeBaseListResponseDTO {
  summary: {
    totalDocuments: number;
    publishedCount: number;
    processingCount: number;
    indexedCount: number;
    failedCount: number;
    disabledCount: number;
    totalLiveChunks: number;
    audienceBreakdown: {
      user: number;
      advocate: number;
      both: number;
    };
    embeddingModel: string;
    embeddingDimensions: number;
    embeddingServiceReady?: boolean;
    rerankerEnabled?: boolean;
    rerankerModel?: string;
    storageProvider?: string;
    queueBackend?: string;
    maxFileBytes: number;
  };
  categories: string[];
  documents: KnowledgeBaseDocumentItemDTO[];
  recentAudits: {
    id: string;
    actorUserId: string | null;
    actorRoleSnapshot: string;
    action: string;
    resourceId: string | null;
    outcome: string;
    reasonCode: string | null;
    createdAt: string;
  }[];
}

export interface KnowledgeBaseDiagnosticsDTO {
  embeddingService: {
    available: boolean;
    ready: boolean;
    embeddingModel: string;
    embeddingRevision: string;
    embeddingDimension: number;
    device: string;
    rerankerEnabled: boolean;
    rerankerModel: string;
    rerankerLoaded: boolean;
    doclingAvailable: boolean;
    pymupdfAvailable: boolean;
    pythonDocxAvailable: boolean;
    tesseractAvailable: boolean;
    embeddingLoadTimeSeconds: number | null;
  };
  storage: {
    provider: string;
    clamAvConfigured: boolean;
  };
  queue: {
    backend: string;
    queued: number;
    running: number;
    completed: number;
    failed: number;
    deadLetter: number;
  };
  vectorMigration: {
    totalChunks: number;
    bge1024Chunks: number;
    legacy256Chunks: number;
    migrationComplete: boolean;
  };
  retrievalMetrics: {
    sampleCount: number;
    avgEmbeddingLatencyMs: number;
    avgRetrievalLatencyMs: number;
    avgRerankLatencyMs: number;
    rerankerUsageRate: number;
  };
}

export interface KnowledgeBaseDocumentDetailDTO {
  id: string;
  title: string;
  description: string | null;
  category: string;
  tags: string[];
  audience: KnowledgeBaseAudience;
  jurisdiction?: string;
  language?: string;
  documentType?: string;
  authorityType?: LegalAuthorityType;
  sourceAuthority?: string | null;
  sourceUrl?: string | null;
  publicationDate?: string | null;
  effectiveDate?: string | null;
  amendmentDate?: string | null;
  lastVerifiedDate?: string | null;
  isSuperseded?: boolean;
  status: KnowledgeBaseDocumentStatus;
  activeVersionId: string | null;
  latestVersionNumber: number;
  uploadedBy: {
    id: string;
    displayName: string;
    email: string;
  };
  publishedAt: string | null;
  disabledAt: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  versions: KnowledgeBaseVersionDTO[];
  jobs?: {
    id: string;
    correlationId: string;
    jobType: string;
    status: string;
    queueBackend: string;
    attempts: number;
    maxAttempts: number;
    progressPct: number;
    stage: string;
    errorMessage: string | null;
    createdAt: string;
    completedAt: string | null;
  }[];
  sampleChunks: {
    id: string;
    chunkIndex: number;
    pageNumber: number;
    pageStart?: number;
    pageEnd?: number;
    chapter?: string | null;
    section?: string | null;
    subsection?: string | null;
    sectionHeading: string | null;
    tokenCount: number;
    embeddingModel?: string;
    preview: string;
  }[];
  audits: {
    id: string;
    actorRoleSnapshot: string;
    action: string;
    outcome: string;
    reasonCode: string | null;
    createdAt: string;
  }[];
}

export const adminApi = {
  knowledgeBaseDiagnostics() {
    return request<KnowledgeBaseDiagnosticsDTO>('/admin/knowledge-base/diagnostics');
  },
  knowledgeBaseMigrateEmbeddings() {
    return request<{
      migratedChunks: number;
      failedChunks: number;
      embeddingModel?: string;
      dimension?: number;
      message: string;
    }>('/admin/knowledge-base/migrate-embeddings', { method: 'POST', body: {} });
  },
  knowledgeBaseList(params?: {
    q?: string;
    category?: string;
    audience?: string;
    status?: string;
  }) {
    const sp = new URLSearchParams();
    if (params?.q) sp.set('q', params.q);
    if (params?.category && params.category !== 'ALL') sp.set('category', params.category);
    if (params?.audience && params.audience !== 'ALL') sp.set('audience', params.audience);
    if (params?.status && params.status !== 'ALL') sp.set('status', params.status);
    const qs = sp.toString();
    return request<KnowledgeBaseListResponseDTO>(
      `/admin/knowledge-base${qs ? `?${qs}` : ''}`,
    );
  },
  knowledgeBaseDetail(documentId: string) {
    return request<KnowledgeBaseDocumentDetailDTO>(
      `/admin/knowledge-base/${encodeURIComponent(documentId)}`,
    );
  },
  async knowledgeBaseUpload(input: {
    file: File;
    title: string;
    description?: string;
    category: string;
    tags?: string;
    audience: KnowledgeBaseAudience;
    jurisdiction?: string;
    authorityType?: LegalAuthorityType;
    sourceAuthority?: string;
    sourceUrl?: string;
    effectiveDate?: string;
  }) {
    const csrf = await ensureCsrfToken();
    const form = new FormData();
    form.append('file', input.file);
    form.append('title', input.title);
    if (input.description) form.append('description', input.description);
    form.append('category', input.category);
    if (input.tags) form.append('tags', input.tags);
    form.append('audience', input.audience);
    if (input.jurisdiction) form.append('jurisdiction', input.jurisdiction);
    if (input.authorityType) form.append('authorityType', input.authorityType);
    if (input.sourceAuthority) form.append('sourceAuthority', input.sourceAuthority);
    if (input.sourceUrl) form.append('sourceUrl', input.sourceUrl);
    if (input.effectiveDate) form.append('effectiveDate', input.effectiveDate);

    const headers: Record<string, string> = { Accept: 'application/json' };
    if (csrf) headers['X-CSRF-Token'] = csrf;

    const res = await fetch(`${API_BASE_URL}/admin/knowledge-base/upload`, {
      method: 'POST',
      credentials: 'include',
      headers,
      body: form,
    });
    const json = (await res.json().catch(() => ({}))) as {
      success?: boolean;
      data?: {
        id: string;
        title: string;
        audience: KnowledgeBaseAudience;
        status: KnowledgeBaseDocumentStatus;
        version: KnowledgeBaseVersionDTO;
      };
      error?: { code?: string; message?: string; details?: unknown[] };
    };
    if (!res.ok || json.success === false) {
      throw new ApiClientError(
        res.status,
        json.error?.code || 'KB_UPLOAD_ERROR',
        json.error?.message || `Upload failed (${res.status})`,
        json.error?.details || [],
      );
    }
    return json.data!;
  },
  async knowledgeBaseReplace(documentId: string, file: File) {
    const csrf = await ensureCsrfToken();
    const form = new FormData();
    form.append('file', file);

    const headers: Record<string, string> = { Accept: 'application/json' };
    if (csrf) headers['X-CSRF-Token'] = csrf;

    const res = await fetch(
      `${API_BASE_URL}/admin/knowledge-base/${encodeURIComponent(documentId)}/replace`,
      {
        method: 'POST',
        credentials: 'include',
        headers,
        body: form,
      },
    );
    const json = (await res.json().catch(() => ({}))) as {
      success?: boolean;
      data?: {
        documentId: string;
        previousVersionKeptLive: boolean;
        version: KnowledgeBaseVersionDTO;
      };
      error?: { code?: string; message?: string; details?: unknown[] };
    };
    if (!res.ok || json.success === false) {
      throw new ApiClientError(
        res.status,
        json.error?.code || 'KB_REPLACE_ERROR',
        json.error?.message || `Replacement upload failed (${res.status})`,
        json.error?.details || [],
      );
    }
    return json.data!;
  },
  knowledgeBaseUpdateMetadata(
    documentId: string,
    input: {
      title?: string;
      description?: string;
      category?: string;
      tags?: string[];
      audience?: KnowledgeBaseAudience;
      jurisdiction?: string;
      authorityType?: LegalAuthorityType;
      sourceAuthority?: string;
      sourceUrl?: string;
      effectiveDate?: string;
      isSuperseded?: boolean;
    },
  ) {
    return request<{
      id: string;
      title: string;
      description: string | null;
      category: string;
      tags: string[];
      audience: KnowledgeBaseAudience;
      status: KnowledgeBaseDocumentStatus;
      updatedAt: string;
    }>(`/admin/knowledge-base/${encodeURIComponent(documentId)}`, {
      method: 'PATCH',
      body: input,
    });
  },
  knowledgeBasePublish(documentId: string) {
    return request<{
      documentId: string;
      status: string;
      activeVersionId: string;
      activeVersionNumber: number;
      publishedAt: string;
    }>(`/admin/knowledge-base/${encodeURIComponent(documentId)}/publish`, {
      method: 'POST',
      body: {},
    });
  },
  knowledgeBasePublishVersion(documentId: string, versionId: string) {
    return request<{
      documentId: string;
      status: string;
      activeVersionId: string;
      activeVersionNumber: number;
      publishedAt: string;
    }>(
      `/admin/knowledge-base/${encodeURIComponent(documentId)}/versions/${encodeURIComponent(versionId)}/publish`,
      { method: 'POST', body: {} },
    );
  },
  knowledgeBaseRollbackVersion(documentId: string, versionId: string) {
    return request<{
      documentId: string;
      status: string;
      activeVersionId: string;
      activeVersionNumber: number;
      publishedAt: string;
    }>(
      `/admin/knowledge-base/${encodeURIComponent(documentId)}/versions/${encodeURIComponent(versionId)}/rollback`,
      { method: 'POST', body: {} },
    );
  },
  knowledgeBaseDisable(documentId: string, reason?: string) {
    return request<{ documentId: string; status: string; disabledAt: string }>(
      `/admin/knowledge-base/${encodeURIComponent(documentId)}/disable`,
      { method: 'POST', body: reason ? { reason } : {} },
    );
  },
  knowledgeBaseArchive(documentId: string, reason?: string) {
    return request<{ documentId: string; status: string; archivedAt: string }>(
      `/admin/knowledge-base/${encodeURIComponent(documentId)}/archive`,
      { method: 'POST', body: reason ? { reason } : {} },
    );
  },
  knowledgeBaseReprocess(documentId: string) {
    return request<{
      documentId: string;
      versionId: string;
      versionNumber: number;
      retryCount: number;
      status: string;
    }>(`/admin/knowledge-base/${encodeURIComponent(documentId)}/reprocess`, {
      method: 'POST',
      body: {},
    });
  },
  knowledgeBaseDelete(documentId: string) {
    return request<{ deleted: boolean; id: string }>(
      `/admin/knowledge-base/${encodeURIComponent(documentId)}`,
      { method: 'DELETE' },
    );
  },
  overview() {
    return request<AdminOverviewData>('/admin/overview');
  },
  aiProviders() {
    return request<AiProvidersDashboardDTO>('/admin/ai-providers');
  },
  validateAiProviderKey(provider: string, apiKey: string) {
    return request<AiProviderValidationResultDTO>(
      `/admin/ai-providers/${encodeURIComponent(provider)}/validate`,
      { method: 'POST', body: { apiKey } },
    );
  },
  activateAiProviderKey(
    provider: string,
    input: {
      apiKey: string;
      validationToken: string;
      adminPassword?: string;
      totpCode?: string;
    },
  ) {
    return request<{
      provider: string;
      version: number;
      maskedKey: string;
      connectionStatus: string;
      activatedAt: string;
    }>(`/admin/ai-providers/${encodeURIComponent(provider)}/activate`, {
      method: 'POST',
      body: input,
    });
  },
  testAiProviderConnection(provider: string) {
    return request<{
      provider: string;
      connected: boolean;
      connectionStatus: string;
      maskedKey: string | null;
      ttsAvailable: boolean;
      llmAvailable: boolean;
      sttAvailable: boolean;
      ttsLatencyMs?: number;
      llmLatencyMs?: number;
      errorCategory: string | null;
      message: string;
    }>(`/admin/ai-providers/${encodeURIComponent(provider)}/test`, {
      method: 'POST',
      body: {},
    });
  },
  deactivateAiProvider(
    provider: string,
    input: { adminPassword?: string; totpCode?: string; reason?: string },
  ) {
    return request<{ provider: string; isEnabled: boolean; connectionStatus: string }>(
      `/admin/ai-providers/${encodeURIComponent(provider)}/deactivate`,
      { method: 'POST', body: input },
    );
  },
  enableAiProvider(
    provider: string,
    input: { adminPassword?: string; totpCode?: string },
  ) {
    return request<{ provider: string; isEnabled: boolean; connectionStatus: string; message: string }>(
      `/admin/ai-providers/${encodeURIComponent(provider)}/enable`,
      { method: 'POST', body: input },
    );
  },
  rollbackAiProvider(
    provider: string,
    input: { targetVersionId: string; adminPassword?: string; totpCode?: string },
  ) {
    return request<{
      provider: string;
      activeVersion: number;
      maskedKey: string;
      connectionStatus: string;
      message: string;
    }>(`/admin/ai-providers/${encodeURIComponent(provider)}/rollback`, {
      method: 'POST',
      body: input,
    });
  },
  apiUsage(range: AdminApiUsageRange = '7d') {
    return request<AdminApiUsageDashboard>(`/admin/api-usage?range=${encodeURIComponent(range)}`);
  },
  probeApiKeys() {
    return request<LiveKeyProbeDTO[]>('/admin/api-usage/probe', {
      method: 'POST',
      body: {},
    });
  },
  users(params?: { q?: string; status?: string }) {
    const sp = new URLSearchParams();
    if (params?.q) sp.set('q', params.q);
    if (params?.status && params.status !== 'ALL') sp.set('status', params.status);
    const qs = sp.toString();
    return request<AdminManagedUser[]>(`/admin/users${qs ? `?${qs}` : ''}`);
  },
  updateUserStatus(userId: string, status: 'ACTIVE' | 'SUSPENDED', reason: string) {
    return request<{ userId: string; accountStatus: string }>(
      `/admin/users/${encodeURIComponent(userId)}/status`,
      { method: 'PATCH', body: { status, reason } },
    );
  },
  revokeUserSessions(userId: string, reason?: string) {
    return request<{ userId: string; revokedCount: number }>(
      `/admin/users/${encodeURIComponent(userId)}/revoke-sessions`,
      { method: 'POST', body: reason ? { reason } : {} },
    );
  },
  verifyUserEmail(userId: string) {
    return request<{ userId: string; emailVerified: boolean }>(
      `/admin/users/${encodeURIComponent(userId)}/verify-email`,
      { method: 'POST', body: {} },
    );
  },
  updateAdvocateStatus(
    profileId: string,
    action: 'SHOW' | 'HIDE' | 'SUSPEND' | 'RESTORE',
    reason: string,
  ) {
    return request<{
      id: string;
      profileStatus: string;
      verificationStatus: string;
      accountStatus: string;
    }>(`/admin/advocates/${encodeURIComponent(profileId)}/status`, {
      method: 'PATCH',
      body: { action, reason },
    });
  },
  notifyAdvocate(
    profileId: string,
    input: { title: string; body: string; category?: 'VERIFICATION' | 'COMPLIANCE' | 'PLATFORM' },
  ) {
    return request<{ id: string; sent: boolean }>(
      `/admin/advocates/${encodeURIComponent(profileId)}/notify`,
      { method: 'POST', body: input },
    );
  },
  auditLogs(params?: { q?: string; outcome?: string; role?: string; limit?: number }) {
    const sp = new URLSearchParams();
    if (params?.q) sp.set('q', params.q);
    if (params?.outcome && params.outcome !== 'ALL') sp.set('outcome', params.outcome);
    if (params?.role && params.role !== 'ALL') sp.set('role', params.role);
    if (params?.limit) sp.set('limit', String(params.limit));
    const qs = sp.toString();
    return request<AdminAuditLog[]>(`/admin/audit-logs${qs ? `?${qs}` : ''}`);
  },
  featureFlags() {
    return request<AdminFeatureFlag[]>('/admin/feature-flags');
  },
  updateFeatureFlag(key: string, enabled: boolean, reason?: string) {
    return request<AdminFeatureFlag>(`/admin/feature-flags/${encodeURIComponent(key)}`, {
      method: 'PATCH',
      body: { enabled, reason },
    });
  },
  verifications(params?: { q?: string; status?: string }) {
    const sp = new URLSearchParams();
    if (params?.q) sp.set('q', params.q);
    if (params?.status && params.status !== 'ALL') sp.set('status', params.status);
    const qs = sp.toString();
    return request<AdminVerificationItem[]>(`/admin/verifications${qs ? `?${qs}` : ''}`);
  },
  verificationDetail(applicationId: string) {
    return request<AdminVerificationDetail>(`/admin/verifications/${applicationId}`);
  },
  startVerificationReview(applicationId: string) {
    return request<{ id: string; status: string }>(
      `/admin/verifications/${applicationId}/start-review`,
      { method: 'PATCH' },
    );
  },
  reviewVerificationDocument(
    applicationId: string,
    docId: string,
    status: 'UNDER_REVIEW' | 'VERIFIED' | 'REJECTED' | 'REPLACEMENT_REQUIRED',
    remark?: string,
  ) {
    return request<{
      id: string;
      status: AdvocateDocumentReviewStatus;
      adminRemark: string | null;
      reviewedAt: string | null;
    }>(`/admin/verifications/${applicationId}/documents/${docId}`, {
      method: 'PATCH',
      body: { status, remark },
    });
  },
  getDocumentAccess(docId: string) {
    return request<SignedDocumentAccessDTO>(`/admin/documents/${docId}/token`);
  },
  decideVerification(
    applicationId: string,
    status:
      | 'UNDER_REVIEW'
      | 'ADDITIONAL_INFORMATION_REQUIRED'
      | 'VERIFIED_FOR_PLATFORM_PROFILE'
      | 'REJECTED',
    reason: string,
  ) {
    return request<{
      id: string;
      status: string;
      profileStatus?: string;
      reviewedAt: string | null;
    }>(`/admin/verifications/${applicationId}/decision`, {
      method: 'PATCH',
      body: { status, reason },
    });
  },
};
