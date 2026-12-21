import { SimplePageShell } from '@/components/layout/SimplePageShell';

export default function PrivacyPolicyPage() {
  return (
    <SimplePageShell
      eyebrow="Legal & Privacy"
      title="Privacy Policy (Draft Engineering Notice)"
      subtitle="Inquire-X is designed around privacy by default, data minimization, and applicable Indian data-protection principles."
    >
      <div className="space-y-6 rounded-2xl border border-[#e5e5e0] bg-white p-6 sm:p-8 text-sm text-[#52524e] leading-relaxed">
        <section>
          <h2 className="text-base font-medium text-[#111111]">1. Data Minimization</h2>
          <p className="mt-2">
            Inquire-X collects only personal information required to operate user accounts, legal
            information conversations, document explanations, and personal matters.
          </p>
        </section>
        <section>
          <h2 className="text-base font-medium text-[#111111]">2. Confidential Documents</h2>
          <p className="mt-2">
            Uploaded documents are stored in private object storage with server-enforced access
            control and are not used to train general AI models by default.
          </p>
        </section>
        <section>
          <h2 className="text-base font-medium text-[#111111]">3. Data Principal Rights</h2>
          <p className="mt-2">
            Users will have access, correction, consent withdrawal, and deletion-request workflows
            aligned with applicable provisions of the Digital Personal Data Protection Act, 2023
            and notified rules prior to public launch.
          </p>
        </section>
      </div>
    </SimplePageShell>
  );
}
