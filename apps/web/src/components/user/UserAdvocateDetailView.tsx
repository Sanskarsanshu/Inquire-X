'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  BadgeCheck,
  Briefcase,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  FileCheck2,
  Globe,
  Lock,
  MapPin,
  Maximize2,
  MessageSquare,
  PhoneCall,
  Printer,
  Scale,
  Send,
  ShieldCheck,
  Video,
  X,
} from 'lucide-react';
import { BlockButton } from '@/components/ui/app-dashboard-shell-utils/app-block-kit';
import { CorbelAvatar, initialsOf } from '@/components/ui/corbel-shell';
import {
  ApiClientError,
  advocatesApi,
  type PublicAdvocateDetail,
} from '@/lib/api';
import { UI_TEXT, type AppLang } from '@/lib/i18n';

const PRACTICE_AREAS = [
  'Property / Tenancy',
  'Family',
  'Consumer',
  'Labour / Employment',
  'Civil / Contract',
  'Criminal Defense',
  'Corporate',
  'Cyber & Privacy',
];

const detailCache = new Map<string, PublicAdvocateDetail>();

function hueFromText(text: string): number {
  let h = 0;
  for (let i = 0; i < text.length; i++) {
    h = (h * 31 + text.charCodeAt(i)) % 360;
  }
  return h;
}

function formatDate(iso: string, lang: AppLang): string {
  try {
    return new Date(iso).toLocaleDateString(lang === 'hi' ? 'hi-IN' : 'en-IN', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  } catch {
    return iso.slice(0, 10);
  }
}

export interface UserAdvocateDetailViewProps {
  advocateId: string;
  lang?: AppLang;
  onBack: () => void;
  onOpenConversation: (conversationId: string, callType?: 'AUDIO' | 'VIDEO') => void;
  onToast: (text: string) => void;
}

export function UserAdvocateDetailView({
  advocateId,
  lang = 'en',
  onBack,
  onOpenConversation,
  onToast,
}: UserAdvocateDetailViewProps) {
  const isHi = lang === 'hi';
  const t = UI_TEXT[lang].advocates;

  const [detail, setDetail] = useState<PublicAdvocateDetail | null>(
    () => detailCache.get(advocateId) ?? null,
  );
  const [loading, setLoading] = useState<boolean>(() => !detailCache.has(advocateId));
  const [error, setError] = useState<string | null>(null);

  const [matterTitle, setMatterTitle] = useState('');
  const [matterCategory, setMatterCategory] = useState('Property / Tenancy');
  const [initialMessage, setInitialMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [connectingMode, setConnectingMode] = useState<'CHAT' | 'AUDIO' | 'VIDEO' | null>(null);
  const [certModalOpen, setCertModalOpen] = useState(false);

  const loadDetail = useCallback(async () => {
    if (!detailCache.has(advocateId)) setLoading(true);
    setError(null);
    try {
      const res = await advocatesApi.detail(advocateId);
      detailCache.set(advocateId, res.advocate);
      setDetail(res.advocate);
      setMatterCategory(res.advocate.practiceAreas[0] || 'Civil / Contract');
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : isHi
            ? 'अधिवक्ता का विवरण लोड नहीं हो सका।'
            : 'Could not load advocate profile.',
      );
    } finally {
      setLoading(false);
    }
  }, [advocateId, isHi]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const handleQuickAction = async (mode: 'CHAT' | 'AUDIO' | 'VIDEO') => {
    if (!detail || connectingMode || submitting) return;
    if (detail.existingConversation?.conversationId) {
      onOpenConversation(
        detail.existingConversation.conversationId,
        mode === 'CHAT' ? undefined : mode,
      );
      return;
    }
    setConnectingMode(mode);
    try {
      const res = await advocatesApi.startConversation(detail.id, {
        matterTitle: `Consultation with ${detail.publicDisplayName}`,
        category: detail.practiceAreas[0] || 'Civil / Contract',
      });
      onOpenConversation(res.conversationId, mode === 'CHAT' ? undefined : mode);
    } catch (err) {
      onToast(err instanceof ApiClientError ? err.message : 'Could not connect with advocate.');
    } finally {
      setConnectingMode(null);
    }
  };

  const handleSubmitInquiry = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail || submitting) return;
    if (!matterTitle.trim() || !initialMessage.trim()) return;

    setSubmitting(true);
    try {
      const res = await advocatesApi.startConversation(detail.id, {
        matterTitle: matterTitle.trim(),
        category: matterCategory,
        initialMessage: initialMessage.trim(),
      });
      onToast(
        isHi
          ? `${detail.publicDisplayName} के साथ निजी चैट शुरू हुई`
          : `Started private conversation with ${detail.publicDisplayName}`,
      );
      onOpenConversation(res.conversationId);
    } catch (err) {
      onToast(err instanceof ApiClientError ? err.message : 'Could not start conversation.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading && !detail) {
    return (
      <div className="space-y-5">
        <div className="h-9 w-40 animate-pulse rounded-xl bg-[var(--bjork-surface)]" />
        <div className="h-44 animate-pulse rounded-2xl border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)]" />
        <div className="grid gap-5 lg:grid-cols-12">
          <div className="h-96 animate-pulse rounded-2xl border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] lg:col-span-7" />
          <div className="h-96 animate-pulse rounded-2xl border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] lg:col-span-5" />
        </div>
      </div>
    );
  }

  if (error || !detail) {
    return (
      <div className="space-y-4">
        <BlockButton variant="secondary" size="sm" onClick={onBack}>
          <ArrowLeft />
          <span>{isHi ? 'अधिवक्ता सूची पर लौटें' : 'Back to Advocates'}</span>
        </BlockButton>
        <div className="rounded-2xl border border-[color:var(--blk-error)]/25 bg-[var(--blk-error-soft)] p-6 text-[color:var(--blk-error)]">
          <p className="flex items-center gap-2 text-sm font-semibold">
            <AlertTriangle size={16} />
            <span>{error || (isHi ? 'अधिवक्ता प्रोफ़ाइल नहीं मिली' : 'Advocate profile not found')}</span>
          </p>
        </div>
      </div>
    );
  }

  const cert = detail.verificationCertificate;
  const hasExistingChat = Boolean(detail.existingConversation);

  return (
    <div className="flex flex-col gap-6">
      {/* TOP NAVIGATION BAR */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <BlockButton variant="secondary" size="sm" onClick={onBack}>
          <ArrowLeft />
          <span>{isHi ? 'सभी अधिवक्ता' : 'Back to Advocates'}</span>
        </BlockButton>

        <span
          className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold"
          style={{
            background: 'var(--blk-success-soft)',
            color: 'var(--blk-success)',
          }}
        >
          <ShieldCheck size={14} />
          <span>
            {isHi
              ? 'Inquire-X सत्यापित अधिवक्ता प्रोफ़ाइल'
              : 'Inquire-X Verified Advocate Profile'}
          </span>
        </span>
      </div>

      {/* HERO ADVOCATE PROFILE HEADER */}
      <section className="rounded-2xl border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] p-5 shadow-[var(--bjork-shadow-surface)] sm:p-6">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-4">
            <div className="relative shrink-0">
              <CorbelAvatar
                initials={initialsOf(detail.publicDisplayName)}
                hue={hueFromText(detail.publicDisplayName)}
                size={68}
              />
              <span
                title={detail.peerOnline ? (isHi ? 'ऑनलाइन' : 'Online') : (isHi ? 'ऑफ़लाइन' : 'Offline')}
                className={`absolute bottom-0.5 right-0.5 size-3.5 rounded-full ring-2 ring-[color:var(--bjork-surface)] ${
                  detail.peerOnline
                    ? 'bg-[var(--blk-success)]'
                    : detail.availabilityStatus === 'AVAILABLE'
                      ? 'bg-[var(--blk-success)]/65'
                      : 'bg-[var(--bjork-text-faint)]'
                }`}
              />
            </div>

            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-bold tracking-tight text-[color:var(--bjork-text)] sm:text-2xl">
                  {detail.publicDisplayName}
                </h1>
                <BadgeCheck
                  size={20}
                  className="shrink-0 text-[color:var(--blk-success)]"
                  aria-label="Verified Advocate"
                />
                <span
                  className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                  style={
                    detail.availabilityStatus === 'AVAILABLE'
                      ? { background: 'var(--blk-success-soft)', color: 'var(--blk-success)' }
                      : {
                          background: 'var(--bjork-surface-active)',
                          color: 'var(--bjork-text-muted)',
                        }
                  }
                >
                  {detail.availabilityStatus === 'AVAILABLE' ? t.availableBadge : t.byApptBadge}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-[color:var(--bjork-text-muted)]">
                <span className="inline-flex items-center gap-1.5">
                  <MapPin size={14} className="opacity-70" />
                  {detail.officeCity || 'India'}
                  {detail.officeStateCode ? `, ${detail.officeStateCode}` : ''}
                </span>
                {detail.yearsOfExperience && (
                  <span className="inline-flex items-center gap-1.5">
                    <Clock size={14} className="opacity-70" />
                    {detail.yearsOfExperience}{' '}
                    {isHi ? 'वर्षों का अनुभव' : 'years of practice'}
                  </span>
                )}
                <span className="inline-flex items-center gap-1.5">
                  <Building2 size={14} className="opacity-70" />
                  {cert.stateBarCouncil}
                </span>
              </div>

              <div className="flex flex-wrap gap-1.5 pt-1">
                {detail.practiceAreas.map((area) => (
                  <span
                    key={area}
                    className="rounded-full bg-[var(--bjork-surface-active)] px-2.5 py-0.5 text-[11.5px] font-medium text-[color:var(--bjork-text-medium)]"
                  >
                    {area}
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* DIRECT COMMUNICATION ACTIONS */}
          <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
            <BlockButton
              variant="secondary"
              disabled={connectingMode !== null}
              onClick={() => void handleQuickAction('CHAT')}
            >
              <MessageSquare />
              <span>
                {hasExistingChat
                  ? isHi
                    ? 'चैट खोलें'
                    : 'Open Chat'
                  : t.message}
              </span>
            </BlockButton>
            <BlockButton
              variant="secondary"
              disabled={connectingMode !== null}
              onClick={() => void handleQuickAction('AUDIO')}
            >
              <PhoneCall />
              <span>{t.audio}</span>
            </BlockButton>
            <BlockButton
              variant="primary"
              disabled={connectingMode !== null}
              onClick={() => void handleQuickAction('VIDEO')}
            >
              <Video />
              <span>{t.video}</span>
            </BlockButton>
          </div>
        </div>
      </section>

      {/* TWO-COLUMN BODY: LEFT = DETAILS + VERIFICATION CERTIFICATE PROOF, RIGHT = PRIVATE INQUIRY */}
      <div className="grid items-start gap-6 lg:grid-cols-12">
        {/* LEFT COLUMN */}
        <div className="space-y-6 lg:col-span-7">
          {/* PRACTICE OVERVIEW & COURTS */}
          <section className="space-y-4 rounded-2xl border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] p-5 shadow-[var(--bjork-shadow-surface)] sm:p-6">
            <div>
              <h2 className="text-[15px] font-semibold text-[color:var(--bjork-text)]">
                {t.practiceOverview}
              </h2>
              <p className="mt-2 text-[14px] leading-relaxed text-[color:var(--bjork-text-medium)]">
                {detail.professionalBio ||
                  (isHi
                    ? 'भारतीय न्यायालयों में सत्यापित अधिवक्ता।'
                    : 'Verified advocate practicing across Indian courts.')}
              </p>
            </div>

            <div className="grid gap-3 border-t border-[color:var(--bjork-border)] pt-4 sm:grid-cols-2">
              <div className="rounded-xl border border-[color:var(--bjork-border)] bg-[var(--bjork-panel)] p-3.5">
                <p className="flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-[color:var(--bjork-text-soft)]">
                  <Briefcase size={12} />
                  <span>{t.courtsOfPractice}</span>
                </p>
                <ul className="mt-2 space-y-1 text-[13px] font-medium text-[color:var(--bjork-text)]">
                  {(detail.courtsOfPractice.length > 0
                    ? detail.courtsOfPractice
                    : ['Indian Courts']
                  ).map((court) => (
                    <li key={court} className="flex items-start gap-1.5">
                      <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-[var(--bjork-accent)]" />
                      <span>{court}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="rounded-xl border border-[color:var(--bjork-border)] bg-[var(--bjork-panel)] p-3.5">
                <p className="flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-[color:var(--bjork-text-soft)]">
                  <Globe size={12} />
                  <span>{t.languages}</span>
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {(detail.languages.length > 0 ? detail.languages : ['English']).map((l) => (
                    <span
                      key={l}
                      className="rounded-full border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] px-2.5 py-0.5 text-[12px] font-medium text-[color:var(--bjork-text)]"
                    >
                      {l}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </section>

          {/* USER-VISIBLE VERIFICATION CERTIFICATE & CREDENTIALS PROOF */}
          <section className="space-y-4 rounded-2xl border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] p-5 shadow-[var(--bjork-shadow-surface)] sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileCheck2 size={18} className="text-[color:var(--blk-success)]" />
                <div>
                  <h2 className="text-[15px] font-semibold text-[color:var(--bjork-text)]">
                    {isHi
                      ? 'सत्यापन प्रमाणपत्र और प्रमाण (Verification Proof)'
                      : 'Verification Certificate & Proof'}
                  </h2>
                  <p className="text-xs text-[color:var(--bjork-text-muted)]">
                    {isHi
                      ? 'उपयोगकर्ता सुरक्षा के लिए सत्यापित बार काउंसिल और पहचान प्रमाण।'
                      : 'Verified Bar Council & platform credential proof visible to users.'}
                  </p>
                </div>
              </div>

              <BlockButton
                variant="secondary"
                size="sm"
                onClick={() => setCertModalOpen(true)}
              >
                <Maximize2 />
                <span>{isHi ? 'प्रमाणपत्र देखें' : 'Inspect Certificate'}</span>
              </BlockButton>
            </div>

            {/* FORMAL EMBEDDED CERTIFICATE CARD */}
            <div className="relative overflow-hidden rounded-2xl border-2 border-[color:var(--blk-success)]/30 bg-[var(--bjork-panel)] p-5 sm:p-6">
              {/* Subtle Seal Watermark */}
              <Scale
                aria-hidden="true"
                size={130}
                className="pointer-events-none absolute -bottom-6 -right-4 opacity-[0.045]"
              />

              <div className="relative space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[color:var(--bjork-border)] pb-3.5">
                  <div className="flex items-center gap-2.5">
                    <span
                      className="grid size-10 place-items-center rounded-xl"
                      style={{
                        background: 'var(--blk-success-soft)',
                        color: 'var(--blk-success)',
                      }}
                    >
                      <Award size={20} />
                    </span>
                    <div>
                      <p className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[color:var(--blk-success)]">
                        {isHi
                          ? 'Inquire-X सत्यापन प्रमाणपत्र'
                          : 'Inquire-X Certificate of Profile Verification'}
                      </p>
                      <p className="text-[15px] font-bold text-[color:var(--bjork-text)]">
                        {detail.publicDisplayName}
                      </p>
                    </div>
                  </div>

                  <div className="text-left sm:text-right">
                    <p className="font-mono text-[10px] uppercase tracking-wider text-[color:var(--bjork-text-soft)]">
                      {isHi ? 'प्रमाणपत्र आईडी' : 'Certificate ID'}
                    </p>
                    <p className="font-mono text-xs font-semibold text-[color:var(--bjork-text)]">
                      {cert.certificateId}
                    </p>
                  </div>
                </div>

                {/* KEY CREDENTIAL FIELDS */}
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] p-3">
                    <p className="font-mono text-[10px] uppercase tracking-wider text-[color:var(--bjork-text-soft)]">
                      {isHi ? 'राज्य बार काउंसिल' : 'State Bar Council'}
                    </p>
                    <p className="mt-1 text-[13px] font-semibold text-[color:var(--bjork-text)]">
                      {cert.stateBarCouncil}
                    </p>
                  </div>

                  <div className="rounded-xl border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] p-3">
                    <p className="font-mono text-[10px] uppercase tracking-wider text-[color:var(--bjork-text-soft)]">
                      {isHi ? 'नामांकन संदर्भ (मास्क किया गया)' : 'Enrollment Reference (Masked)'}
                    </p>
                    <p className="mt-1 font-mono text-[13px] font-semibold text-[color:var(--bjork-text)]">
                      {cert.enrollmentDisplayMask}
                    </p>
                  </div>

                  <div className="rounded-xl border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] p-3">
                    <p className="font-mono text-[10px] uppercase tracking-wider text-[color:var(--bjork-text-soft)]">
                      {isHi ? 'नामांकन वर्ष' : 'Year of Enrollment'}
                    </p>
                    <p className="mt-1 inline-flex items-center gap-1.5 text-[13px] font-semibold text-[color:var(--bjork-text)]">
                      <Calendar size={13} className="opacity-70" />
                      <span>{cert.enrollmentYear}</span>
                    </p>
                  </div>

                  <div className="rounded-xl border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] p-3">
                    <p className="font-mono text-[10px] uppercase tracking-wider text-[color:var(--bjork-text-soft)]">
                      {isHi ? 'सत्यापन तिथि' : 'Verified On'}
                    </p>
                    <p className="mt-1 text-[13px] font-semibold text-[color:var(--bjork-text)]">
                      {formatDate(cert.verifiedAt, lang)}
                    </p>
                  </div>
                </div>

                {/* VERIFIED CHECKS LIST */}
                <div className="space-y-1.5 pt-1">
                  {cert.checks.map((chk) => (
                    <div
                      key={chk.id}
                      className="flex items-center gap-2 text-[12.5px] text-[color:var(--bjork-text-medium)]"
                    >
                      <CheckCircle2
                        size={15}
                        className="shrink-0 text-[color:var(--blk-success)]"
                      />
                      <span>{isHi ? chk.labelHi : chk.label}</span>
                    </div>
                  ))}
                </div>

                {/* TRANSPARENCY FOOTNOTE */}
                <p className="flex items-start gap-2 rounded-xl border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] px-3 py-2 text-[11.5px] leading-relaxed text-[color:var(--bjork-text-muted)]">
                  <Lock size={13} className="mt-0.5 shrink-0 opacity-75" />
                  <span>
                    {cert.isDemoProfile
                      ? isHi
                        ? 'यह सैंडबॉक्स डेमो सत्यापन प्रमाणपत्र है। पूर्ण नामांकन संख्या और व्यक्तिगत दस्तावेज़ गोपनीयता नियमों के तहत सर्वर पर सुरक्षित रखे जाते हैं।'
                        : 'Sandbox demo verification certificate. Sensitive raw enrollment numbers and identity documents remain encrypted server-side for advocate privacy.'
                      : isHi
                        ? 'गोपनीयता सुरक्षा हेतु नामांकन संख्या का आंशिक रूप प्रदर्शित है। यह सत्यापन केवल प्लेटफ़ॉर्म प्रोफ़ाइल की प्रामाणिकता की पुष्टि करता है।'
                        : 'Enrollment number is partially masked for advocate privacy. Platform verification confirms profile credentials without constituting solicitation or endorsement.'}
                  </span>
                </p>
              </div>
            </div>
          </section>
        </div>

        {/* RIGHT COLUMN: SOLID, CLEAN PRIVATE MATTER INQUIRY CARD */}
        <aside className="space-y-4 lg:sticky lg:top-5 lg:col-span-5">
          {hasExistingChat && detail.existingConversation && (
            <section className="rounded-2xl border border-[color:var(--bjork-accent)]/35 bg-[var(--bjork-accent-soft)] p-5">
              <p className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[color:var(--blk-accent-ink)]">
                {isHi ? 'सक्रिय बातचीत उपलब्ध' : 'Active Conversation Found'}
              </p>
              <p className="mt-1 text-sm font-semibold text-[color:var(--bjork-text)]">
                {detail.existingConversation.matterTitle ||
                  (isHi
                    ? `${detail.publicDisplayName} के साथ चैट`
                    : `Thread with ${detail.publicDisplayName}`)}
              </p>
              {detail.existingConversation.matterReferenceCode && (
                <p className="mt-0.5 font-mono text-xs text-[color:var(--bjork-text-muted)]">
                  {detail.existingConversation.matterReferenceCode}
                </p>
              )}
              <div className="mt-3.5 flex flex-wrap gap-2">
                <BlockButton
                  size="sm"
                  onClick={() =>
                    onOpenConversation(detail.existingConversation!.conversationId)
                  }
                >
                  <MessageSquare />
                  <span>{isHi ? 'बातचीत जारी रखें' : 'Continue Conversation'}</span>
                </BlockButton>
                <BlockButton
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    onOpenConversation(detail.existingConversation!.conversationId, 'VIDEO')
                  }
                >
                  <Video />
                  <span>{t.video}</span>
                </BlockButton>
              </div>
            </section>
          )}

          <section className="rounded-2xl border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] p-5 shadow-[var(--bjork-shadow-surface)] sm:p-6">
            <h2 className="text-[16px] font-semibold text-[color:var(--bjork-text)]">
              {t.startInquiryTitle}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-[color:var(--bjork-text-muted)]">
              {t.startInquirySub}
            </p>

            <form onSubmit={handleSubmitInquiry} className="mt-4 space-y-3.5">
              <label className="grid gap-1.5">
                <span className="text-xs font-semibold text-[color:var(--bjork-text-medium)]">
                  {t.matterTitle}
                </span>
                <input
                  type="text"
                  value={matterTitle}
                  onChange={(e) => setMatterTitle(e.target.value)}
                  placeholder={t.matterTitlePlaceholder}
                  required
                  minLength={3}
                  className="h-10 w-full rounded-xl border border-[color:var(--bjork-border)] bg-[var(--bjork-field)] px-3.5 text-[13.5px] text-[color:var(--bjork-text)] outline-none transition-colors placeholder:text-[color:var(--bjork-text-soft)] focus:border-[color:var(--bjork-accent)]"
                />
              </label>

              <label className="grid gap-1.5">
                <span className="text-xs font-semibold text-[color:var(--bjork-text-medium)]">
                  {t.category}
                </span>
                <select
                  value={matterCategory}
                  onChange={(e) => setMatterCategory(e.target.value)}
                  className="h-10 w-full rounded-xl border border-[color:var(--bjork-border)] bg-[var(--bjork-field)] px-3 text-[13.5px] text-[color:var(--bjork-text)] outline-none transition-colors focus:border-[color:var(--bjork-accent)]"
                >
                  {PRACTICE_AREAS.map((area) => (
                    <option key={area} value={area}>
                      {area}
                    </option>
                  ))}
                </select>
              </label>

              <label className="grid gap-1.5">
                <span className="text-xs font-semibold text-[color:var(--bjork-text-medium)]">
                  {t.firstMessage}
                </span>
                <textarea
                  rows={5}
                  value={initialMessage}
                  onChange={(e) => setInitialMessage(e.target.value)}
                  placeholder={t.firstMessagePlaceholder}
                  required
                  className="w-full resize-none rounded-xl border border-[color:var(--bjork-border)] bg-[var(--bjork-field)] px-3.5 py-2.5 text-[13.5px] leading-relaxed text-[color:var(--bjork-text)] outline-none transition-colors placeholder:text-[color:var(--bjork-text-soft)] focus:border-[color:var(--bjork-accent)]"
                />
              </label>

              <BlockButton type="submit" disabled={submitting} className="w-full justify-center">
                <Send />
                <span>{submitting ? t.startingConv : t.sendMessage}</span>
              </BlockButton>
            </form>
          </section>
        </aside>
      </div>

      {/* FULL-SCREEN CERTIFICATE PROOF MODAL */}
      {certModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={isHi ? 'सत्यापन प्रमाणपत्र' : 'Advocate Verification Certificate'}
          onClick={() => setCertModalOpen(false)}
          className="fixed inset-0 z-[95] grid place-items-center bg-black/70 p-4 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-2xl overflow-hidden rounded-3xl border-2 border-[color:var(--blk-success)]/40 bg-[var(--bjork-surface)] p-6 text-[color:var(--bjork-text)] shadow-2xl sm:p-8"
          >
            <div className="flex items-start justify-between gap-3 border-b border-[color:var(--bjork-border)] pb-4">
              <div className="flex items-center gap-3">
                <span
                  className="grid size-12 place-items-center rounded-2xl"
                  style={{
                    background: 'var(--blk-success-soft)',
                    color: 'var(--blk-success)',
                  }}
                >
                  <ShieldCheck size={24} />
                </span>
                <div>
                  <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[color:var(--blk-success)]">
                    Inquire-X Official Verification Record
                  </p>
                  <h2 className="text-xl font-bold">{detail.publicDisplayName}</h2>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <BlockButton
                  variant="secondary"
                  size="sm"
                  onClick={() => window.print()}
                >
                  <Printer />
                  <span>{isHi ? 'प्रिंट / PDF' : 'Print / PDF'}</span>
                </BlockButton>
                <button
                  type="button"
                  onClick={() => setCertModalOpen(false)}
                  aria-label="Close certificate"
                  className="grid size-9 place-items-center rounded-full text-[color:var(--bjork-text-muted)] hover:bg-[var(--bjork-surface-hover)] hover:text-[color:var(--bjork-text)]"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-[color:var(--bjork-border)] bg-[var(--bjork-panel)] p-3.5">
                <p className="font-mono text-[10px] uppercase tracking-wider text-[color:var(--bjork-text-soft)]">
                  Certificate ID
                </p>
                <p className="mt-1 font-mono text-sm font-bold">{cert.certificateId}</p>
              </div>
              <div className="rounded-xl border border-[color:var(--bjork-border)] bg-[var(--bjork-panel)] p-3.5">
                <p className="font-mono text-[10px] uppercase tracking-wider text-[color:var(--bjork-text-soft)]">
                  Verification Status
                </p>
                <p className="mt-1 text-sm font-bold text-[color:var(--blk-success)]">
                  Verified for Platform Profile
                </p>
              </div>
              <div className="rounded-xl border border-[color:var(--bjork-border)] bg-[var(--bjork-panel)] p-3.5">
                <p className="font-mono text-[10px] uppercase tracking-wider text-[color:var(--bjork-text-soft)]">
                  State Bar Council
                </p>
                <p className="mt-1 text-sm font-semibold">{cert.stateBarCouncil}</p>
              </div>
              <div className="rounded-xl border border-[color:var(--bjork-border)] bg-[var(--bjork-panel)] p-3.5">
                <p className="font-mono text-[10px] uppercase tracking-wider text-[color:var(--bjork-text-soft)]">
                  Masked Enrollment Reference
                </p>
                <p className="mt-1 font-mono text-sm font-semibold">
                  {cert.enrollmentDisplayMask} ({cert.enrollmentYear})
                </p>
              </div>
            </div>

            <div className="mt-5 rounded-xl border border-[color:var(--bjork-border)] bg-[var(--bjork-panel)] p-4">
              <p className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[color:var(--bjork-text-soft)]">
                {isHi ? 'सत्यापित जाँच बिंदु' : 'Verified Credential Checks'}
              </p>
              <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
                {cert.checks.map((chk) => (
                  <p key={chk.id} className="flex items-start gap-2 text-xs font-medium">
                    <CheckCircle2
                      size={15}
                      className="mt-0.5 shrink-0 text-[color:var(--blk-success)]"
                    />
                    <span>{isHi ? chk.labelHi : chk.label}</span>
                  </p>
                ))}
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-[color:var(--bjork-border)] pt-4 text-xs text-[color:var(--bjork-text-muted)]">
              <span>
                {isHi ? 'सत्यापन विधि:' : 'Method:'} {cert.verificationMethod}
              </span>
              <span>
                {isHi ? 'सत्यापित तिथि:' : 'Verified:'} {formatDate(cert.verifiedAt, lang)}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
