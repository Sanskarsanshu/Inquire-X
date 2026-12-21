'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ArrowRight, ArrowUpRight, FileText, FolderKanban, Scale, ShieldCheck, Sparkles } from 'lucide-react';
import { DotMatrixHandsCanvas } from './DotMatrixHandsCanvas';
import { LANDING_COPY, type Lang } from './landingContent';

function InquireXMark() {
  return (
    <svg
      width="16"
      height="18"
      viewBox="0 0 16 18"
      fill="currentColor"
      aria-hidden="true"
    >
      <path d="M1.5 1.5h3.2v15H1.5zM6.5 9c2.7-1 4.6-3.7 5.7-7.5h2.6c-1 4.2-2.8 6.8-5.4 7.5 2.6.7 4.4 3.3 5.4 7.5h-2.6c-1.1-3.8-3-6.5-5.7-7.5z" />
    </svg>
  );
}

function PillarIcon({ id }: { id: string }) {
  switch (id) {
    case 'bilingual':
      return (
        <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
          <path d="M3 15c0-7 5-12 14-12-1 9-6 14-13 13l-1 2-2-1z" />
        </svg>
      );
    case 'citations':
      return (
        <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
          <path d="M10 1l8 4.5v9L10 19l-8-4.5v-9zM10 6l-4 2.3v4.4L10 15l4-2.3V8.3z" />
        </svg>
      );
    case 'ocr':
      return (
        <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
          <path d="M1 5q4.5-3 9 0t9 0v3q-4.5 3-9 0t-9 0zm0 7q4.5-3 9 0t9 0v3q-4.5 3-9 0t-9 0z" />
        </svg>
      );
    case 'matters':
      return (
        <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
          <path d="M10 1a9 9 0 110 18 9 9 0 010-18zm0 3a6 6 0 100 12 6 6 0 000-12zm0 3a3 3 0 110 6 3 3 0 010-6z" />
        </svg>
      );
    case 'legalaid':
      return (
        <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
          <path d="M1 17L7 6l3 5 3-7 6 13z" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
          <path d="M10 1l9 4-9 4-9-4zm-9 8l9 4 9-4v3l-9 4-9-4zm0 5l9 4 9-4v2l-9 4-9-4z" />
        </svg>
      );
  }
}

export function UserLandingPage() {
  const [lang, setLang] = useState<Lang>('en');
  const [selectedSampleId, setSelectedSampleId] = useState<string>('salary');

  const copy = LANDING_COPY[lang];
  const activeSample =
    copy.preview.samples.find((s) => s.id === selectedSampleId) ?? copy.preview.samples[0];

  return (
    <div className="min-h-screen bg-[#f7f7f5] text-[#111111]">
      {/* FULL-VIEWPORT DOT-MATRIX HANDS HERO (USER SIDE) */}
      <section className="hero-section" aria-label="Inquire-X User Hero">
        <DotMatrixHandsCanvas />

        <nav className="hero-nav" aria-label="Primary user navigation">
          <Link href="/" className="hero-brand">
            <InquireXMark />
            <span>Inquire-X</span>
          </Link>

          <div className="hero-nav-links">
            <a href="#ai-assistant" className="hero-nav-link">
              {copy.nav.aiAssistant}
            </a>
            <a href="#documents" className="hero-nav-link">
              {copy.nav.documents}
            </a>
            <a href="#how-it-works" className="hero-nav-link">
              {copy.nav.howItWorks}
            </a>
            <a href="#matters" className="hero-nav-link">
              {copy.nav.matters}
            </a>
            <a href="#legal-aid" className="hero-nav-link">
              {copy.nav.legalAid}
            </a>
          </div>

          <div className="hero-nav-actions">
            <button
              type="button"
              onClick={() => setLang((prev) => (prev === 'en' ? 'hi' : 'en'))}
              className="hero-lang-btn"
              aria-label={copy.nav.langSwitchAria}
            >
              {copy.nav.langSwitchLabel}
            </button>
            <Link href="/auth/login" className="hero-signin-pill">
              {copy.nav.signIn}
            </Link>
          </div>
        </nav>

        <div className="hero-copy">
          <h1 className={`hero-headline ${lang === 'hi' ? 'hero-headline-hi' : ''}`}>
            <span className="hero-headline-muted">{copy.hero.line1}</span>
            {copy.hero.line2}
          </h1>

          <p className="hero-subline">{copy.hero.subline}</p>

          <div className="hero-cta-wrap">
            <Link href="/user/ai-assistant" className="hero-cta-pill">
              <span>{copy.hero.cta}</span>
            </Link>
          </div>
        </div>

        <div className="hero-logos" aria-label="Core user capabilities">
          {copy.hero.pillars.map((pillar) => (
            <div key={pillar.id} className="hero-logo-item">
              <PillarIcon id={pillar.id} />
              <span>{pillar.label}</span>
            </div>
          ))}
        </div>
      </section>

      {/* BELOW THE FOLD — CALM EDITORIAL USER SECTIONS */}
      <main>
        {/* 1. How It Works */}
        <section
          id="how-it-works"
          className="border-t border-[#e5e5e0] bg-[#f7f7f5] py-20 sm:py-28"
        >
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <div className="max-w-2xl">
              <p className="text-xs font-semibold tracking-[0.14em] text-[#7b7b7b] uppercase">
                {copy.journey.eyebrow}
              </p>
              <h2 className="mt-3 text-3xl sm:text-4xl font-medium tracking-[-0.03em] text-[#111111] leading-tight">
                {copy.journey.title}
              </h2>
              <p className="mt-4 text-base text-[#666662] leading-relaxed">
                {copy.journey.subtitle}
              </p>
            </div>

            <div className="mt-14 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {copy.journey.steps.map((step) => (
                <div
                  key={step.number}
                  className="flex flex-col justify-between rounded-2xl border border-[#e5e5e0] bg-white/80 p-6 transition-colors hover:border-[#cfcfc8]"
                >
                  <div>
                    <span className="inline-block font-mono text-xs font-medium tracking-wider text-[#8d8d8d]">
                      {step.number}
                    </span>
                    <h3 className="mt-4 text-lg font-medium tracking-[-0.015em] text-[#111111]">
                      {step.title}
                    </h3>
                    <p className="mt-2.5 text-sm text-[#666662] leading-relaxed">
                      {step.description}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 2. Interactive Illustrative AI Preview */}
        <section
          id="ai-assistant"
          className="border-t border-[#e5e5e0] bg-[#f1f1ed] py-20 sm:py-28"
        >
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
              <div className="max-w-2xl">
                <p className="text-xs font-semibold tracking-[0.14em] text-[#7b7b7b] uppercase">
                  {copy.preview.eyebrow}
                </p>
                <h2 className="mt-3 text-3xl sm:text-4xl font-medium tracking-[-0.03em] text-[#111111] leading-tight">
                  {copy.preview.title}
                </h2>
                <p className="mt-4 text-base text-[#666662] leading-relaxed">
                  {copy.preview.subtitle}
                </p>
              </div>

              <div className="inline-flex items-center gap-2 self-start rounded-full border border-[#d8d8d2] bg-white px-3.5 py-1.5 text-xs font-medium text-[#52524e]">
                <Sparkles className="h-3.5 w-3.5 text-[#315b91]" aria-hidden="true" />
                <span>{copy.preview.badge}</span>
              </div>
            </div>

            <div className="mt-10 grid gap-6 lg:grid-cols-[260px_1fr]">
              {/* Question selector */}
              <div
                className="flex flex-row gap-2 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible"
                role="tablist"
                aria-label="Sample legal questions"
              >
                {copy.preview.samples.map((sample) => {
                  const isActive = sample.id === activeSample.id;
                  return (
                    <button
                      key={sample.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => setSelectedSampleId(sample.id)}
                      className={`shrink-0 rounded-xl border px-4 py-3 text-left text-sm transition-all ${
                        isActive
                          ? 'border-[#111111] bg-[#111111] text-white font-medium'
                          : 'border-[#dfdfd9] bg-white text-[#40403d] hover:border-[#b8b8b0]'
                      }`}
                    >
                      <span className="block">{sample.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Preview Response Card */}
              <div
                role="tabpanel"
                className="rounded-2xl border border-[#dfdfd9] bg-white p-6 sm:p-8 shadow-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ecece7] pb-4">
                  <span className="text-xs font-medium uppercase tracking-wider text-[#7b7b7b]">
                    Inquire-X AI Legal Assistant
                  </span>
                  <span className="rounded-full bg-[#f4f4f0] px-2.5 py-0.5 text-[11px] font-medium text-[#52524e]">
                    {lang === 'en' ? 'English · Sources enabled' : 'हिन्दी · स्रोत सक्षम'}
                  </span>
                </div>

                <p className="mt-5 text-lg font-medium tracking-[-0.015em] text-[#111111]">
                  {activeSample.question}
                </p>

                <p className="mt-3 text-sm sm:text-[15px] text-[#454542] leading-relaxed">
                  {activeSample.summary}
                </p>

                <ul className="mt-4 space-y-2">
                  {activeSample.keyPoints.map((point) => (
                    <li
                      key={point}
                      className="flex items-start gap-2.5 text-sm text-[#52524e] leading-relaxed"
                    >
                      <span
                        className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#111111]"
                        aria-hidden="true"
                      />
                      <span>{point}</span>
                    </li>
                  ))}
                </ul>

                {/* Source Card */}
                <div className="mt-6 rounded-xl border border-[#e5e5e0] bg-[#f7f7f5] p-4">
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#315b91]">
                    <Scale className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{copy.preview.sourcesLabel}</span>
                  </div>
                  <p className="mt-1.5 text-sm font-medium text-[#111111]">
                    {activeSample.sourceTitle}
                  </p>
                  <p className="mt-0.5 text-xs text-[#666662]">{activeSample.sourceMeta}</p>
                  <p className="mt-2 text-xs text-[#7b7b7b]">{activeSample.sourceNote}</p>
                </div>

                <div className="mt-6 flex flex-col gap-4 border-t border-[#ecece7] pt-5 sm:flex-row sm:items-center sm:justify-between">
                  <p className="max-w-lg text-xs text-[#7b7b7b] leading-relaxed">
                    {copy.preview.disclaimer}
                  </p>
                  <Link
                    href="/user/ai-assistant"
                    className="inline-flex shrink-0 items-center justify-center gap-2 rounded-full bg-[#111111] px-5 py-2.5 text-xs font-medium text-white transition-transform hover:-translate-y-0.5 hover:bg-black"
                  >
                    <span>{copy.preview.ctaLabel}</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 3. User Capabilities (Documents & Matters) */}
        <section
          id="documents"
          className="border-t border-[#e5e5e0] bg-[#f7f7f5] py-20 sm:py-28"
        >
          <div id="matters" className="mx-auto max-w-6xl px-5 sm:px-8">
            <div className="max-w-2xl">
              <p className="text-xs font-semibold tracking-[0.14em] text-[#7b7b7b] uppercase">
                {copy.capabilities.eyebrow}
              </p>
              <h2 className="mt-3 text-3xl sm:text-4xl font-medium tracking-[-0.03em] text-[#111111] leading-tight">
                {copy.capabilities.title}
              </h2>
              <p className="mt-4 text-base text-[#666662] leading-relaxed">
                {copy.capabilities.subtitle}
              </p>
            </div>

            <div className="mt-12 grid gap-6 md:grid-cols-3">
              {copy.capabilities.cards.map((card) => {
                const Icon =
                  card.id === 'assistant'
                    ? Sparkles
                    : card.id === 'documents'
                      ? FileText
                      : FolderKanban;

                return (
                  <div
                    key={card.id}
                    className="flex flex-col justify-between rounded-2xl border border-[#e5e5e0] bg-white p-6 sm:p-7 transition-colors hover:border-[#c8c8c0]"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[#f4f4f0] text-[#111111]">
                          <Icon className="h-5 w-5" aria-hidden="true" />
                        </span>
                        <span className="rounded-full border border-[#e5e5e0] px-2.5 py-0.5 text-[11px] font-medium text-[#666662]">
                          {card.tag}
                        </span>
                      </div>
                      <h3 className="mt-5 text-xl font-medium tracking-[-0.02em] text-[#111111]">
                        {card.title}
                      </h3>
                      <p className="mt-2.5 text-sm text-[#666662] leading-relaxed">
                        {card.description}
                      </p>
                    </div>

                    <div className="mt-6 pt-4 border-t border-[#f0f0eb]">
                      <Link
                        href={card.href}
                        className="inline-flex items-center gap-1.5 text-sm font-medium text-[#111111] hover:text-[#315b91] transition-colors"
                      >
                        <span>{card.actionLabel}</span>
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* 4. Free Legal Aid (NALSA) */}
        <section
          id="legal-aid"
          className="border-t border-[#e5e5e0] bg-[#101c2c] text-[#f7f7f5] py-16 sm:py-20"
        >
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <div className="flex flex-col gap-8 lg:flex-row lg:items-center lg:justify-between">
              <div className="max-w-2xl">
                <p className="text-xs font-semibold tracking-[0.14em] text-[#c7a66a] uppercase">
                  {copy.legalAid.eyebrow}
                </p>
                <h2 className="mt-3 text-2xl sm:text-3xl font-medium tracking-[-0.025em] text-white">
                  {copy.legalAid.title}
                </h2>
                <p className="mt-3 text-sm sm:text-base text-[#cbd5e1] leading-relaxed">
                  {copy.legalAid.description}
                </p>
                <p className="mt-4 text-xs text-[#94a3b8]">{copy.legalAid.note}</p>
              </div>

              <div className="flex flex-wrap gap-3">
                <a
                  href="https://nalsa.gov.in/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-medium text-[#101c2c] transition-transform hover:-translate-y-0.5"
                >
                  <span>{copy.legalAid.nalsaLabel}</span>
                  <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                </a>
                <a
                  href="https://www.indiacode.nic.in/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 rounded-full border border-white/25 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-white/10"
                >
                  <span>{copy.legalAid.indiaCodeLabel}</span>
                  <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                </a>
              </div>
            </div>
          </div>
        </section>

        {/* 5. Trust, Privacy & Contextual Legal Disclaimer */}
        <section className="border-t border-[#e5e5e0] bg-[#f7f7f5] py-20 sm:py-24">
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <div className="max-w-2xl">
              <p className="text-xs font-semibold tracking-[0.14em] text-[#7b7b7b] uppercase">
                {copy.trust.eyebrow}
              </p>
              <h2 className="mt-3 text-3xl font-medium tracking-[-0.03em] text-[#111111]">
                {copy.trust.title}
              </h2>
            </div>

            <div className="mt-10 grid gap-6 md:grid-cols-3">
              {copy.trust.items.map((item) => (
                <div
                  key={item.title}
                  className="rounded-2xl border border-[#e5e5e0] bg-white/80 p-6"
                >
                  <ShieldCheck className="h-5 w-5 text-[#315b91]" aria-hidden="true" />
                  <h3 className="mt-4 text-base font-medium text-[#111111]">{item.title}</h3>
                  <p className="mt-2 text-sm text-[#666662] leading-relaxed">{item.description}</p>
                </div>
              ))}
            </div>

            <div className="mt-10 rounded-2xl border border-[#e2e1da] bg-[#f1f1ed] p-6">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#40403d]">
                {copy.trust.disclaimerTitle}
              </p>
              <p className="mt-2 text-xs sm:text-sm text-[#595955] leading-relaxed">
                {copy.trust.disclaimerBody}
              </p>
            </div>
          </div>
        </section>
      </main>

      {/* USER-SIDE FOOTER */}
      <footer className="border-t border-[#e5e5e0] bg-[#f7f7f5] py-12">
        <div className="mx-auto max-w-6xl px-5 sm:px-8">
          <div className="flex flex-col gap-10 md:flex-row md:items-start md:justify-between">
            <div className="max-w-sm">
              <Link href="/" className="hero-brand">
                <InquireXMark />
                <span>Inquire-X</span>
              </Link>
              <p className="mt-3 text-sm text-[#666662]">{copy.footer.tagline}</p>
              <div className="mt-5">
                <Link
                  href="/auth/register"
                  className="inline-flex items-center gap-2 rounded-full bg-[#111111] px-4 py-2 text-xs font-medium text-white transition-transform hover:-translate-y-0.5"
                >
                  <span>{copy.footer.getStarted}</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-10 text-sm">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-[#7b7b7b]">
                  {copy.footer.userLinksTitle}
                </p>
                <ul className="mt-3 space-y-2.5 text-[#40403d]">
                  <li>
                    <Link href="/user/ai-assistant" className="hover:text-[#111111]">
                      {copy.nav.aiAssistant}
                    </Link>
                  </li>
                  <li>
                    <Link href="/user/documents" className="hover:text-[#111111]">
                      {copy.nav.documents}
                    </Link>
                  </li>
                  <li>
                    <Link href="/user/matters" className="hover:text-[#111111]">
                      {copy.nav.matters}
                    </Link>
                  </li>
                  <li>
                    <Link href="/auth/login" className="hover:text-[#111111]">
                      {copy.nav.signIn}
                    </Link>
                  </li>
                </ul>
              </div>

              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-[#7b7b7b]">
                  {copy.footer.legalLinksTitle}
                </p>
                <ul className="mt-3 space-y-2.5 text-[#40403d]">
                  <li>
                    <Link href="/legal/privacy" className="hover:text-[#111111]">
                      {copy.footer.privacy}
                    </Link>
                  </li>
                  <li>
                    <Link href="/legal/terms" className="hover:text-[#111111]">
                      {copy.footer.terms}
                    </Link>
                  </li>
                  <li>
                    <Link href="/legal/ai-disclaimer" className="hover:text-[#111111]">
                      {copy.footer.aiDisclaimer}
                    </Link>
                  </li>
                  <li>
                    <Link href="/legal/grievance" className="hover:text-[#111111]">
                      {copy.footer.grievance}
                    </Link>
                  </li>
                </ul>
              </div>
            </div>
          </div>

          <div className="mt-10 border-t border-[#e5e5e0] pt-6 text-xs text-[#8d8d8d] flex flex-wrap items-center justify-between gap-3">
            <span>{copy.footer.copyright}</span>
            <span>English · हिन्दी</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
