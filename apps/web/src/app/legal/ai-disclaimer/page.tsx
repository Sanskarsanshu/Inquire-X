import { SimplePageShell } from '@/components/layout/SimplePageShell';

export default function AiDisclaimerPage() {
  return (
    <SimplePageShell
      eyebrow="Legal & Privacy"
      title="AI Legal Information Disclaimer"
      subtitle="Important boundaries regarding AI-generated legal information and document explanations."
    >
      <div className="space-y-6 rounded-2xl border border-[#e5e5e0] bg-white p-6 sm:p-8 text-sm text-[#52524e] leading-relaxed">
        <p>
          Inquire-X provides general legal information and AI-assisted document explanations. AI
          outputs may be incomplete or incorrect and are not a substitute for advice from a
          qualified advocate.
        </p>
        <p>
          Laws may be amended, repealed, or brought into force on different dates. Verify important
          information against official sources (such as India Code, official Gazettes, and court
          repositories) and consult a qualified advocate for advice about your specific
          circumstances.
        </p>
        <p>
          AI-generated translations or summaries in English or Hindi are not certified legal
          translations and do not validate the authenticity, signatures, or enforceability of any
          uploaded document.
        </p>
      </div>
    </SimplePageShell>
  );
}
