export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';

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

export interface AdminVerificationItem {
  id: string;
  applicantName: string;
  officeCity: string | null;
  practiceAreas: string[];
  stateBarCouncil: string;
  enrollmentRef: string;
  enrollmentYear: number | null;
  status:
    | 'SUBMITTED'
    | 'UNDER_REVIEW'
    | 'ADDITIONAL_INFORMATION_REQUIRED'
    | 'VERIFIED_FOR_PLATFORM_PROFILE'
    | 'REJECTED';
  decisionReason: string | null;
  submittedAt: string;
  reviewedAt: string | null;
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
    stateBarCouncil: string;
    enrollmentDisplayMask: string;
    enrollmentYear: number | null;
    status: string;
    decisionReason: string | null;
    createdAt: string;
    reviewedAt: string | null;
  } | null;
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

export const advocateSelfApi = {
  me() {
    return request<OwnAdvocateProfile>('/advocate/me');
  },
  updateProfile(input: {
    publicDisplayName: string;
    professionalBio?: string;
    yearsOfExperience?: number;
    primaryLanguage?: string;
    languages?: string[];
    practiceAreas?: string[];
    courtsOfPractice?: string[];
    officeCity?: string;
    officeStateCode?: string;
    availabilityStatus?: 'AVAILABLE' | 'BY_APPOINTMENT' | 'UNAVAILABLE';
  }) {
    return request<OwnAdvocateProfile>('/advocate/profile', {
      method: 'PUT',
      body: input,
    });
  },
  submitVerification(input: {
    stateBarCouncil: string;
    enrollmentNumber: string;
    enrollmentYear?: number;
  }) {
    return request<{
      applicationId: string;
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

export const adminApi = {
  auditLogs() {
    return request<AdminAuditLog[]>('/admin/audit-logs');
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
  verifications() {
    return request<AdminVerificationItem[]>('/admin/verifications');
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
    return request<{ id: string; status: string; reviewedAt: string | null }>(
      `/admin/verifications/${applicationId}/decision`,
      {
        method: 'PATCH',
        body: { status, reason },
      },
    );
  },
};
