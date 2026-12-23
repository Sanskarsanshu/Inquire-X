'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  BadgeCheck,
  Bell,
  Briefcase,
  CheckCircle2,
  FileText,
  GraduationCap,
  Lock,
  Save,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { BlockButton } from '@/components/ui/app-dashboard-shell-utils/app-block-kit';
import { CorbelSwitch } from '@/components/ui/corbel-shell';
import { AdvocateDocumentUploadCard } from '@/components/advocate/AdvocateDocumentUploadCard';
import {
  ApiClientError,
  advocateSelfApi,
  type AdvocateDocumentType,
  type OwnAdvocateProfile,
} from '@/lib/api';

const STATE_BAR_COUNCILS = [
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
];

const PRACTICE_AREA_OPTIONS = [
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
];

function statusBadge(status: string): { label: string; className: string } {
  switch (status) {
    case 'VERIFIED_FOR_PLATFORM_PROFILE':
      return {
        label: 'Verified & Approved',
        className: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400',
      };
    case 'UNDER_REVIEW':
      return {
        label: 'Under Admin Review',
        className: 'bg-amber-500/15 text-amber-800 dark:text-amber-300',
      };
    case 'SUBMITTED':
      return {
        label: 'Submitted · Pending Review',
        className: 'bg-amber-500/15 text-amber-800 dark:text-amber-300',
      };
    case 'RESUBMITTED':
      return {
        label: 'Resubmitted · Pending Review',
        className: 'bg-amber-500/15 text-amber-800 dark:text-amber-300',
      };
    case 'ADDITIONAL_INFORMATION_REQUIRED':
      return {
        label: 'Replacement / Info Required',
        className: 'bg-rose-500/15 text-rose-700 dark:text-rose-400',
      };
    case 'REJECTED':
      return {
        label: 'Rejected · Update & Resubmit',
        className: 'bg-rose-500/15 text-rose-700 dark:text-rose-400',
      };
    default:
      return {
        label: 'Draft · Not Submitted',
        className: 'bg-[var(--bjork-surface-active)] text-[color:var(--bjork-text-muted)]',
      };
  }
}

export interface AdvocateVerificationWorkspaceProps {
  profile: OwnAdvocateProfile | null;
  fallbackEmail: string;
  fallbackName: string;
  onProfileUpdated: (fresh: OwnAdvocateProfile) => void;
  onToast: (msg: string) => void;
}

export function AdvocateVerificationWorkspace({
  profile,
  fallbackEmail,
  fallbackName,
  onProfileUpdated,
  onToast,
}: AdvocateVerificationWorkspaceProps) {
  // Streamlined Profile + Education + Bar Council fields
  const [fullLegalName, setFullLegalName] = useState(fallbackName);
  const [publicDisplayName, setPublicDisplayName] = useState(fallbackName);
  const [mobileNumber, setMobileNumber] = useState('');
  const [officeCity, setOfficeCity] = useState('');
  const [officeStateCode, setOfficeStateCode] = useState('');

  const [llbCourseType, setLlbCourseType] = useState<'THREE_YEAR' | 'FIVE_YEAR_INTEGRATED'>(
    'THREE_YEAR',
  );
  const [universityName, setUniversityName] = useState('');
  const [passingYear, setPassingYear] = useState('');

  const [stateBarCouncil, setStateBarCouncil] = useState('');
  const [enrollmentNumber, setEnrollmentNumber] = useState('');
  const [enrollmentYear, setEnrollmentYear] = useState('');

  const [yearsOfExperience, setYearsOfExperience] = useState('');
  const [primaryPracticeArea, setPrimaryPracticeArea] = useState('Civil Law');
  const [secondaryAreas, setSecondaryAreas] = useState<string[]>([]);
  const [courtsOfPractice, setCourtsOfPractice] = useState('');
  const [languages, setLanguages] = useState('English, Hindi');
  const [professionalBio, setProfessionalBio] = useState('');
  const [consultationFeeInr, setConsultationFeeInr] = useState('');
  const [onlineConsultationEnabled, setOnlineConsultationEnabled] = useState(true);
  const [inPersonConsultationEnabled, setInPersonConsultationEnabled] = useState(true);
  const [availabilityStatus, setAvailabilityStatus] = useState<
    'AVAILABLE' | 'BY_APPOINTMENT' | 'UNAVAILABLE'
  >('AVAILABLE');
  const [publicListingEnabled, setPublicListingEnabled] = useState(true);

  const [savingDraft, setSavingDraft] = useState(false);
  const [submittingApp, setSubmittingApp] = useState(false);
  const [markingRead, setMarkingRead] = useState(false);

  useEffect(() => {
    if (!profile) return;
    setFullLegalName(profile.personal?.fullLegalName || profile.publicDisplayName || fallbackName);
    setPublicDisplayName(profile.publicDisplayName || fallbackName);
    setMobileNumber(profile.personal?.mobileNumber || '');
    setOfficeCity(profile.personal?.officeCity || profile.officeCity || '');
    setOfficeStateCode(profile.personal?.officeStateCode || profile.officeStateCode || '');

    setLlbCourseType(
      profile.education?.llbCourseType === 'FIVE_YEAR_INTEGRATED'
        ? 'FIVE_YEAR_INTEGRATED'
        : 'THREE_YEAR',
    );
    setUniversityName(profile.education?.universityName || '');
    setPassingYear(profile.education?.passingYear ? String(profile.education.passingYear) : '');

    setStateBarCouncil(
      profile.barCouncil?.stateBarCouncil || profile.latestApplication?.stateBarCouncil || '',
    );
    setEnrollmentYear(
      profile.barCouncil?.enrollmentYear ? String(profile.barCouncil.enrollmentYear) : '',
    );

    setYearsOfExperience(
      profile.professional?.yearsOfExperience != null
        ? String(profile.professional.yearsOfExperience)
        : '',
    );
    const prim = profile.professional?.primaryPracticeArea || profile.practiceAreas[0] || '';
    setPrimaryPracticeArea(prim || 'Civil Law');
    setSecondaryAreas(profile.practiceAreas.filter((a) => a !== prim));
    setCourtsOfPractice((profile.courtsOfPractice || []).join(', '));
    setLanguages((profile.languages || ['English', 'Hindi']).join(', '));
    setProfessionalBio(profile.professionalBio || '');
    setConsultationFeeInr(
      profile.professional?.consultationFeeInr != null
        ? String(profile.professional.consultationFeeInr)
        : '',
    );
    setOnlineConsultationEnabled(profile.professional?.onlineConsultationEnabled ?? true);
    setInPersonConsultationEnabled(profile.professional?.inPersonConsultationEnabled ?? true);
    setPublicListingEnabled(profile.professional?.publicListingEnabled ?? true);
    if (
      profile.availabilityStatus === 'AVAILABLE' ||
      profile.availabilityStatus === 'BY_APPOINTMENT' ||
      profile.availabilityStatus === 'UNAVAILABLE'
    ) {
      setAvailabilityStatus(profile.availabilityStatus);
    }
  }, [profile, fallbackName]);

  const docsByType = useMemo(() => {
    const map = new Map<AdvocateDocumentType, OwnAdvocateProfile['documents'][number]>();
    for (const d of profile?.documents ?? []) {
      map.set(d.documentType, d);
    }
    return map;
  }, [profile?.documents]);

  const historyByType = useMemo(() => {
    const map = new Map<AdvocateDocumentType, OwnAdvocateProfile['documentHistory']>();
    for (const d of profile?.documentHistory ?? []) {
      const list = map.get(d.documentType) ?? [];
      list.push(d);
      map.set(d.documentType, list);
    }
    return map;
  }, [profile?.documentHistory]);

  const refreshProfile = async () => {
    const fresh = await advocateSelfApi.me();
    onProfileUpdated(fresh);
    return fresh;
  };

  const buildPayload = () => {
    const allAreas = Array.from(
      new Set([primaryPracticeArea, ...secondaryAreas].map((s) => s.trim()).filter(Boolean)),
    );
    return {
      publicDisplayName: publicDisplayName.trim() || fallbackName,
      fullLegalName: fullLegalName.trim() || undefined,
      mobileNumber: mobileNumber.trim() || undefined,
      officeCity: officeCity.trim() || undefined,
      officeStateCode: officeStateCode.trim() || undefined,
      lawDegree: 'LL.B.',
      llbCourseType,
      universityName: universityName.trim() || undefined,
      passingYear: passingYear ? Number(passingYear) : undefined,
      stateBarCouncil: stateBarCouncil.trim() || undefined,
      enrollmentYear: enrollmentYear ? Number(enrollmentYear) : undefined,
      yearsOfExperience: yearsOfExperience !== '' ? Number(yearsOfExperience) : undefined,
      primaryPracticeArea: primaryPracticeArea.trim() || undefined,
      practiceAreas: allAreas,
      courtsOfPractice: courtsOfPractice
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      languages: languages
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      professionalBio: professionalBio.trim() || undefined,
      consultationFeeInr: consultationFeeInr !== '' ? Number(consultationFeeInr) : undefined,
      onlineConsultationEnabled,
      inPersonConsultationEnabled,
      publicListingEnabled,
      availabilityStatus,
    };
  };

  const handleSaveDraft = async (e?: FormEvent) => {
    e?.preventDefault();
    if (savingDraft) return;
    setSavingDraft(true);
    try {
      const updated = await advocateSelfApi.updateProfile(buildPayload());
      onProfileUpdated(updated);
      onToast('Profile saved');
    } catch (err) {
      onToast(err instanceof ApiClientError ? err.message : 'Unable to save profile.');
    } finally {
      setSavingDraft(false);
    }
  };

  const llbDoc =
    docsByType.get('LLB_DEGREE_CERTIFICATE') || docsByType.get('LLB_PROVISIONAL_CERTIFICATE');
  const barDoc = docsByType.get('BAR_COUNCIL_ENROLLMENT_CERTIFICATE');
  const resumeDoc = docsByType.get('RESUME_CV');

  const missingItems = useMemo(() => {
    const missing: string[] = [];
    if (!fullLegalName.trim()) missing.push('Full Legal Name');
    if (!publicDisplayName.trim()) missing.push('Public Display Name');
    if (!officeCity.trim()) missing.push('City');
    if (!universityName.trim()) missing.push('LL.B. University');
    if (!passingYear.trim()) missing.push('Passing Year');
    if (!stateBarCouncil.trim()) missing.push('State Bar Council');
    if (!enrollmentNumber.trim() && !profile?.barCouncil?.hasStoredEnrollment) {
      missing.push('Enrollment Number');
    }
    if (!llbDoc || llbDoc.status === 'REJECTED' || llbDoc.status === 'REPLACEMENT_REQUIRED') {
      missing.push('LL.B. Degree Certificate PDF');
    }
    if (!barDoc || barDoc.status === 'REJECTED' || barDoc.status === 'REPLACEMENT_REQUIRED') {
      missing.push('Bar Council Enrollment Certificate PDF');
    }
    return missing;
  }, [
    barDoc,
    enrollmentNumber,
    fullLegalName,
    llbDoc,
    officeCity,
    passingYear,
    profile?.barCouncil?.hasStoredEnrollment,
    publicDisplayName,
    stateBarCouncil,
    universityName,
  ]);

  const handleSubmit = async () => {
    if (submittingApp) return;
    if (missingItems.length > 0) {
      onToast(`Please complete: ${missingItems[0]}`);
      return;
    }

    setSubmittingApp(true);
    try {
      await advocateSelfApi.updateProfile(buildPayload());
      const res = await advocateSelfApi.submitVerification({
        stateBarCouncil: stateBarCouncil.trim(),
        enrollmentNumber: enrollmentNumber.trim() || undefined,
        enrollmentYear: enrollmentYear ? Number(enrollmentYear) : undefined,
      });
      setEnrollmentNumber('');
      await refreshProfile();
      onToast(
        res.status === 'RESUBMITTED'
          ? `Resubmitted (#${res.submissionNumber}) for Admin verification`
          : `Submitted (${res.enrollmentDisplayMask}) for Admin verification`,
      );
    } catch (err) {
      onToast(err instanceof ApiClientError ? err.message : 'Unable to submit verification.');
    } finally {
      setSubmittingApp(false);
    }
  };

  const handleMarkRead = async () => {
    if (markingRead) return;
    setMarkingRead(true);
    try {
      await advocateSelfApi.markNotificationsRead();
      await refreshProfile();
    } catch {
      // ignore
    } finally {
      setMarkingRead(false);
    }
  };

  const toggleSecondaryArea = (area: string) => {
    if (area === primaryPracticeArea) return;
    setSecondaryAreas((prev) =>
      prev.includes(area) ? prev.filter((a) => a !== area) : [...prev, area],
    );
  };

  const summary = profile?.summary;
  const badge = statusBadge(
    summary?.applicationStatus || profile?.verificationStatus || 'NOT_SUBMITTED',
  );
  const unreadNotifs = (profile?.notifications ?? []).filter((n) => !n.readAt);
  const isResubmit =
    profile?.verificationStatus === 'ADDITIONAL_INFORMATION_REQUIRED' ||
    profile?.verificationStatus === 'REJECTED';

  const inputCls =
    'h-9 w-full rounded-[10px] border border-[color:var(--bjork-border)] bg-[var(--bjork-field)] px-3 text-[13px] text-[color:var(--bjork-text)] outline-none transition-colors focus:border-[color:var(--bjork-accent)]';
  const labelCls = 'text-[11.5px] font-medium text-[color:var(--bjork-text-muted)]';

  return (
    <div className="flex flex-col gap-5">
      {/* HEADER */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[24px] font-bold leading-[1.25] tracking-[-0.02em]">
            Verification &amp; Public Profile
          </h1>
          <p className="mt-1 text-[13px] text-[color:var(--bjork-text-muted)]">
            Fill in your profile details and upload your 2 required PDFs (+ optional resume). Your
            public listing goes live once approved by Admin.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <BlockButton
            variant="secondary"
            size="sm"
            disabled={savingDraft}
            onClick={() => void handleSaveDraft()}
          >
            <Save size={14} />
            <span>{savingDraft ? 'Saving…' : 'Save Draft'}</span>
          </BlockButton>
          <BlockButton
            size="sm"
            disabled={submittingApp || missingItems.length > 0}
            onClick={() => void handleSubmit()}
          >
            <Send size={14} />
            <span>
              {submittingApp
                ? 'Submitting…'
                : isResubmit
                  ? 'Resubmit Application'
                  : 'Submit for Verification'}
            </span>
          </BlockButton>
        </div>
      </div>

      {/* COMPACT STATUS BAR */}
      <section className="space-y-3 rounded-[16px] border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] p-4 shadow-[var(--bjork-shadow-surface)]">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${badge.className}`}
            >
              <ShieldCheck size={14} />
              <span>{badge.label}</span>
            </span>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                summary?.publicListingActive
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                  : 'bg-[var(--bjork-panel)] text-[color:var(--bjork-text-muted)]'
              }`}
            >
              {summary?.publicListingActive ? 'Public Listing: Live' : 'Hidden Until Approved'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[12px] text-[color:var(--bjork-text-muted)]">
            <span>
              Uploaded: <strong className="text-[color:var(--bjork-text)]">{summary?.totalUploaded ?? 0}</strong>
            </span>
            <span>
              Verified:{' '}
              <strong className="text-emerald-600 dark:text-emerald-400">
                {summary?.verifiedCount ?? 0}
              </strong>
            </span>
            {((summary?.replacementRequiredCount ?? 0) + (summary?.rejectedCount ?? 0)) > 0 && (
              <span className="font-semibold text-rose-600 dark:text-rose-400">
                Action Needed:{' '}
                {(summary?.replacementRequiredCount ?? 0) + (summary?.rejectedCount ?? 0)}
              </span>
            )}
            <span className="font-mono font-semibold text-[color:var(--bjork-text)]">
              {summary?.progressPercent ?? 12}%
            </span>
          </div>
        </div>

        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bjork-surface-hover)]">
          <div
            className="h-full rounded-full bg-[var(--bjork-accent)] transition-all duration-300"
            style={{ width: `${summary?.progressPercent ?? 12}%` }}
          />
        </div>

        {profile?.latestApplication?.decisionReason && (
          <div
            className={`rounded-xl border px-3 py-2 text-xs ${
              profile.latestApplication.status === 'VERIFIED_FOR_PLATFORM_PROFILE'
                ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'
                : 'border-rose-500/35 bg-rose-500/10 text-rose-800 dark:text-rose-300'
            }`}
          >
            <strong>Admin Note: </strong>
            {profile.latestApplication.decisionReason}
          </div>
        )}

        {unreadNotifs.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[color:var(--bjork-accent)] bg-[var(--bjork-accent-soft)] px-3 py-2 text-xs">
            <div className="flex min-w-0 items-center gap-2 text-[color:var(--blk-accent-ink)]">
              <Bell size={13.5} className="shrink-0" />
              <span className="truncate font-medium">
                {unreadNotifs[0].title} — {unreadNotifs[0].body}
              </span>
            </div>
            <button
              type="button"
              disabled={markingRead}
              onClick={() => void handleMarkRead()}
              className="shrink-0 text-[11px] font-semibold text-[color:var(--blk-accent-ink)] underline underline-offset-2"
            >
              Dismiss
            </button>
          </div>
        )}
      </section>

      {/* CLEAN 2-COLUMN WORKSPACE */}
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)]">
        {/* LEFT COLUMN: PROFILE + CREDENTIALS DETAILS */}
        <form
          onSubmit={handleSaveDraft}
          className="space-y-5 rounded-[16px] border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] p-5 shadow-[var(--bjork-shadow-surface)]"
        >
          {/* 1. Identity & Practice Info */}
          <div className="space-y-3.5">
            <div className="flex items-center justify-between gap-2 border-b border-[color:var(--bjork-border)] pb-2.5">
              <h2 className="flex items-center gap-2 text-[14.5px] font-semibold">
                <Briefcase size={15} className="text-[color:var(--blk-accent-ink)]" />
                <span>Personal &amp; Practice Profile</span>
              </h2>
              <span className="inline-flex items-center gap-1 text-[11px] text-[color:var(--bjork-text-soft)]">
                <Lock size={11} />
                Private fields stay hidden
              </span>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1">
                <span className={labelCls}>Full Legal Name * (Private)</span>
                <input
                  value={fullLegalName}
                  onChange={(e) => setFullLegalName(e.target.value)}
                  placeholder="As on LL.B. & Bar certificate"
                  className={inputCls}
                />
              </label>

              <label className="grid gap-1">
                <span className={labelCls}>Public Display Name *</span>
                <input
                  value={publicDisplayName}
                  onChange={(e) => setPublicDisplayName(e.target.value)}
                  placeholder="e.g. Adv. Priya Sharma"
                  className={inputCls}
                />
              </label>

              <label className="grid gap-1">
                <span className={labelCls}>Account Email</span>
                <input
                  value={profile?.personal?.email || fallbackEmail}
                  readOnly
                  className={`${inputCls} opacity-70`}
                />
              </label>

              <label className="grid gap-1">
                <span className={labelCls}>Mobile Number (Private)</span>
                <input
                  value={mobileNumber}
                  onChange={(e) => setMobileNumber(e.target.value)}
                  placeholder="+91 98XXXXXXXX"
                  className={inputCls}
                />
              </label>

              <label className="grid gap-1">
                <span className={labelCls}>Office City *</span>
                <input
                  value={officeCity}
                  onChange={(e) => setOfficeCity(e.target.value)}
                  placeholder="e.g. New Delhi"
                  className={inputCls}
                />
              </label>

              <label className="grid gap-1">
                <span className={labelCls}>State</span>
                <input
                  value={officeStateCode}
                  onChange={(e) => setOfficeStateCode(e.target.value)}
                  placeholder="e.g. Delhi / MH / KA"
                  className={inputCls}
                />
              </label>

              <label className="grid gap-1">
                <span className={labelCls}>Primary Practice Area *</span>
                <select
                  value={primaryPracticeArea}
                  onChange={(e) => {
                    const next = e.target.value;
                    setPrimaryPracticeArea(next);
                    setSecondaryAreas((prev) => prev.filter((a) => a !== next));
                  }}
                  className={inputCls}
                >
                  {PRACTICE_AREA_OPTIONS.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
              </label>

              <div className="grid grid-cols-2 gap-2">
                <label className="grid gap-1">
                  <span className={labelCls}>Experience (Yrs)</span>
                  <input
                    type="number"
                    min={0}
                    max={70}
                    value={yearsOfExperience}
                    onChange={(e) => setYearsOfExperience(e.target.value)}
                    placeholder="5"
                    className={inputCls}
                  />
                </label>
                <label className="grid gap-1">
                  <span className={labelCls}>Consult Fee (₹)</span>
                  <input
                    type="number"
                    min={0}
                    max={500000}
                    value={consultationFeeInr}
                    onChange={(e) => setConsultationFeeInr(e.target.value)}
                    placeholder="1500"
                    className={inputCls}
                  />
                </label>
              </div>

              <label className="grid gap-1">
                <span className={labelCls}>Courts Practised In</span>
                <input
                  value={courtsOfPractice}
                  onChange={(e) => setCourtsOfPractice(e.target.value)}
                  placeholder="e.g. Delhi High Court, Saket Court"
                  className={inputCls}
                />
              </label>

              <label className="grid gap-1">
                <span className={labelCls}>Languages Known</span>
                <input
                  value={languages}
                  onChange={(e) => setLanguages(e.target.value)}
                  placeholder="English, Hindi"
                  className={inputCls}
                />
              </label>
            </div>

            <div className="space-y-1.5">
              <span className={labelCls}>Additional Practice Areas (optional)</span>
              <div className="flex flex-wrap gap-1.5">
                {PRACTICE_AREA_OPTIONS.filter((a) => a !== primaryPracticeArea).map((area) => {
                  const on = secondaryAreas.includes(area);
                  return (
                    <button
                      key={area}
                      type="button"
                      onClick={() => toggleSecondaryArea(area)}
                      className={`rounded-full border px-2.5 py-0.5 text-[11.5px] font-medium transition-colors ${
                        on
                          ? 'border-[color:var(--bjork-accent)] bg-[var(--bjork-accent-soft)] text-[color:var(--blk-accent-ink)]'
                          : 'border-[color:var(--bjork-border)] bg-[var(--bjork-panel)] text-[color:var(--bjork-text-muted)] hover:bg-[var(--bjork-surface-hover)]'
                      }`}
                    >
                      {area}
                    </button>
                  );
                })}
              </div>
            </div>

            <label className="grid gap-1">
              <span className={labelCls}>Short Professional Bio</span>
              <textarea
                rows={2}
                value={professionalBio}
                onChange={(e) => setProfessionalBio(e.target.value)}
                placeholder="Brief factual summary of your courts and practice focus…"
                className="w-full rounded-[10px] border border-[color:var(--bjork-border)] bg-[var(--bjork-field)] p-2.5 text-[13px] text-[color:var(--bjork-text)] outline-none focus:border-[color:var(--bjork-accent)]"
              />
            </label>
          </div>

          {/* 2. Education & Bar Council Details */}
          <div className="space-y-3.5 border-t border-[color:var(--bjork-border)] pt-4">
            <h2 className="flex items-center gap-2 text-[14.5px] font-semibold">
              <GraduationCap size={15} className="text-[color:var(--blk-accent-ink)]" />
              <span>LL.B. Education &amp; Bar Council Details</span>
            </h2>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1">
                <span className={labelCls}>University Name *</span>
                <input
                  value={universityName}
                  onChange={(e) => setUniversityName(e.target.value)}
                  placeholder="e.g. University of Delhi"
                  className={inputCls}
                />
              </label>

              <div className="grid grid-cols-2 gap-2">
                <label className="grid gap-1">
                  <span className={labelCls}>LL.B. Type</span>
                  <select
                    value={llbCourseType}
                    onChange={(e) =>
                      setLlbCourseType(e.target.value as 'THREE_YEAR' | 'FIVE_YEAR_INTEGRATED')
                    }
                    className={inputCls}
                  >
                    <option value="THREE_YEAR">3-Year LL.B.</option>
                    <option value="FIVE_YEAR_INTEGRATED">5-Year LL.B.</option>
                  </select>
                </label>
                <label className="grid gap-1">
                  <span className={labelCls}>Passing Year *</span>
                  <input
                    type="number"
                    min={1950}
                    max={2035}
                    value={passingYear}
                    onChange={(e) => setPassingYear(e.target.value)}
                    placeholder="2020"
                    className={inputCls}
                  />
                </label>
              </div>

              <label className="grid gap-1 sm:col-span-2">
                <span className={labelCls}>State Bar Council *</span>
                <select
                  value={stateBarCouncil}
                  onChange={(e) => setStateBarCouncil(e.target.value)}
                  className={inputCls}
                >
                  <option value="">Select your State Bar Council…</option>
                  {STATE_BAR_COUNCILS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>

              <label className="grid gap-1">
                <span className={labelCls}>
                  Enrollment Number *
                  {profile?.barCouncil?.enrollmentDisplayMask && (
                    <span className="ml-1 font-mono text-[10.5px] text-[color:var(--blk-accent-ink)]">
                      ({profile.barCouncil.enrollmentDisplayMask})
                    </span>
                  )}
                </span>
                <input
                  value={enrollmentNumber}
                  onChange={(e) => setEnrollmentNumber(e.target.value)}
                  placeholder={
                    profile?.barCouncil?.hasStoredEnrollment
                      ? 'Leave blank to keep stored'
                      : 'e.g. D/2419/2018'
                  }
                  className={`${inputCls} font-mono`}
                />
              </label>

              <label className="grid gap-1">
                <span className={labelCls}>Enrollment Year</span>
                <input
                  type="number"
                  min={1950}
                  max={2035}
                  value={enrollmentYear}
                  onChange={(e) => setEnrollmentYear(e.target.value)}
                  placeholder="2020"
                  className={inputCls}
                />
              </label>
            </div>
          </div>

          {/* 3. Availability & Visibility */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[color:var(--bjork-border)] pt-4">
            <div className="flex flex-wrap items-center gap-4 text-xs">
              <select
                aria-label="Availability"
                value={availabilityStatus}
                onChange={(e) =>
                  setAvailabilityStatus(
                    e.target.value as 'AVAILABLE' | 'BY_APPOINTMENT' | 'UNAVAILABLE',
                  )
                }
                className="h-8 rounded-lg border border-[color:var(--bjork-border)] bg-[var(--bjork-field)] px-2.5 text-xs text-[color:var(--bjork-text)] outline-none"
              >
                <option value="AVAILABLE">Available</option>
                <option value="BY_APPOINTMENT">By Appointment</option>
                <option value="UNAVAILABLE">Unavailable</option>
              </select>

              <label className="inline-flex items-center gap-1.5">
                <CorbelSwitch
                  on={onlineConsultationEnabled}
                  label="Online consultations"
                  onChange={setOnlineConsultationEnabled}
                />
                <span>Online</span>
              </label>

              <label className="inline-flex items-center gap-1.5">
                <CorbelSwitch
                  on={inPersonConsultationEnabled}
                  label="In-person consultations"
                  onChange={setInPersonConsultationEnabled}
                />
                <span>In-Person</span>
              </label>

              <label className="inline-flex items-center gap-1.5">
                <CorbelSwitch
                  on={publicListingEnabled}
                  label="Public directory listing"
                  onChange={setPublicListingEnabled}
                />
                <span>Public Listing</span>
              </label>
            </div>

            <BlockButton type="submit" variant="secondary" size="sm" disabled={savingDraft}>
              <Save size={13.5} />
              <span>{savingDraft ? 'Saving…' : 'Save Draft'}</span>
            </BlockButton>
          </div>
        </form>

        {/* RIGHT COLUMN: ONLY 3 CLEAR PDF UPLOADS + SUBMIT */}
        <div className="flex flex-col gap-4">
          <section className="space-y-3.5 rounded-[16px] border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] p-5 shadow-[var(--bjork-shadow-surface)]">
            <div className="flex items-center justify-between gap-2 border-b border-[color:var(--bjork-border)] pb-3">
              <div className="flex items-center gap-2">
                <FileText size={16} className="text-[color:var(--blk-accent-ink)]" />
                <div>
                  <h2 className="text-[15px] font-semibold">Verification Documents (3 PDFs)</h2>
                  <p className="text-[11.5px] text-[color:var(--bjork-text-muted)]">
                    Stored privately. Only you and the platform Administrator can preview them.
                  </p>
                </div>
              </div>
              <BadgeCheck size={17} className="shrink-0 text-[color:var(--blk-accent-ink)]" />
            </div>

            <AdvocateDocumentUploadCard
              documentType="LLB_DEGREE_CERTIFICATE"
              label="1. LL.B. Degree / Provisional Certificate"
              description="Upload your final LL.B. degree or provisional certificate from your university."
              badgeText="Required"
              currentDoc={llbDoc}
              historyDocs={historyByType.get('LLB_DEGREE_CERTIFICATE')}
              onUploaded={() => void refreshProfile()}
              onDeleted={() => void refreshProfile()}
              onToast={onToast}
            />

            <AdvocateDocumentUploadCard
              documentType="BAR_COUNCIL_ENROLLMENT_CERTIFICATE"
              label="2. State Bar Council Enrollment Certificate"
              description="Official enrollment certificate showing your Advocate Enrollment Number."
              badgeText="Required"
              currentDoc={barDoc}
              historyDocs={historyByType.get('BAR_COUNCIL_ENROLLMENT_CERTIFICATE')}
              onUploaded={() => void refreshProfile()}
              onDeleted={() => void refreshProfile()}
              onToast={onToast}
            />

            <AdvocateDocumentUploadCard
              documentType="RESUME_CV"
              label="3. Professional Resume / CV"
              description="Optional — helps Admin understand your legal education, courts, and experience."
              badgeText="Optional"
              currentDoc={resumeDoc}
              historyDocs={historyByType.get('RESUME_CV')}
              onUploaded={() => void refreshProfile()}
              onDeleted={() => void refreshProfile()}
              onToast={onToast}
            />

            {/* Submit Readiness & Action */}
            <div className="space-y-2.5 border-t border-[color:var(--bjork-border)] pt-3.5">
              {missingItems.length > 0 ? (
                <p className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[12px] text-amber-900 dark:text-amber-200">
                  <strong>Still needed:</strong> {missingItems.join(' · ')}
                </p>
              ) : (
                <p className="flex items-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-[12px] font-medium text-emerald-800 dark:text-emerald-300">
                  <CheckCircle2 size={14} className="shrink-0" />
                  <span>Ready to submit for manual Admin verification.</span>
                </p>
              )}

              <BlockButton
                className="w-full"
                disabled={submittingApp || missingItems.length > 0}
                onClick={() => void handleSubmit()}
              >
                <Send size={14} />
                <span>
                  {submittingApp
                    ? 'Submitting…'
                    : isResubmit
                      ? 'Resubmit for Admin Verification'
                      : 'Submit Verification Application'}
                </span>
              </BlockButton>
            </div>
          </section>

          {/* Compact Submission History (only appears after first submission) */}
          {(profile?.applications ?? []).length > 0 && (
            <details className="rounded-[14px] border border-[color:var(--bjork-border)] bg-[var(--bjork-panel)] px-4 py-3 text-xs">
              <summary className="cursor-pointer font-semibold text-[color:var(--bjork-text-muted)]">
                Submission History ({profile!.applications.length})
              </summary>
              <div className="mt-2.5 space-y-1.5">
                {profile!.applications.map((a) => (
                  <div
                    key={a.id}
                    className="rounded-xl border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] px-3 py-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold">
                        #{a.submissionNumber} · {a.enrollmentDisplayMask}
                      </span>
                      <span className="font-mono text-[10px] text-[color:var(--bjork-text-muted)]">
                        {a.status.replace(/_/g, ' ')}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-[color:var(--bjork-text-muted)]">
                      {a.stateBarCouncil} · {new Date(a.createdAt).toLocaleDateString()}
                    </p>
                    {a.decisionReason && (
                      <p className="mt-1 text-[11.5px]">Note: {a.decisionReason}</p>
                    )}
                  </div>
                ))}
              </div>
            </details>
          )}
        </div>
      </div>
    </div>
  );
}
