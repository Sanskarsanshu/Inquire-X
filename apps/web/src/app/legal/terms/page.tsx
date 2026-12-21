import { SimplePageShell } from '@/components/layout/SimplePageShell';

export default function TermsPage() {
  return (
    <SimplePageShell
      eyebrow="Legal & Privacy"
      title="Terms of Use (Draft Engineering Notice)"
      subtitle="Rules governing use of the Inquire-X User Portal."
    >
      <div className="space-y-6 rounded-2xl border border-[#e5e5e0] bg-white p-6 sm:p-8 text-sm text-[#52524e] leading-relaxed">
        <section>
          <h2 className="text-base font-medium text-[#111111]">1. Informational Purpose</h2>
          <p className="mt-2">
            Inquire-X provides general Indian legal information and document organization tools. It
            does not establish an advocate–client relationship and does not provide legal
            representation.
          </p>
        </section>
        <section>
          <h2 className="text-base font-medium text-[#111111]">2. Responsible Use</h2>
          <p className="mt-2">
            Users must not upload unlawful content, attempt unauthorized access to other users&apos;
            records, or rely solely on AI-generated summaries for filing deadlines or court
            proceedings.
          </p>
        </section>
      </div>
    </SimplePageShell>
  );
}
