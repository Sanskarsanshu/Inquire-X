import { SimplePageShell } from '@/components/layout/SimplePageShell';

export default function GrievancePage() {
  return (
    <SimplePageShell
      eyebrow="Legal & Privacy"
      title="Grievance Redressal"
      subtitle="How users can report privacy concerns, inaccurate legal information, or platform issues."
    >
      <div className="space-y-4 rounded-2xl border border-[#e5e5e0] bg-white p-6 sm:p-8 text-sm text-[#52524e] leading-relaxed">
        <p>
          Prior to public launch, Inquire-X will publish designated Grievance Officer contact
          details, response timelines, and an authenticated support &amp; grievance tracking
          workflow.
        </p>
        <p>
          During local development, grievance and data-subject request workflows are tracked as
          part of the Phase 1–6 implementation plan.
        </p>
      </div>
    </SimplePageShell>
  );
}
