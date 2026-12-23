'use client';

import Link from 'next/link';
import { useState } from 'react';
import {
  ArrowRight,
  BadgeCheck,
  ClipboardList,
  Lock,
  MessageSquare,
  Scale,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { DotMatrixHandsCanvas } from './DotMatrixHandsCanvas';

type Lang = 'en' | 'hi';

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
    case 'advocates':
      return (
        <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
          <path d="M3 15c0-7 5-12 14-12-1 9-6 14-13 13l-1 2-2-1z" />
        </svg>
      );
    case 'verification':
      return (
        <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
          <path d="M10 1l8 4.5v9L10 19l-8-4.5v-9zM10 6l-4 2.3v4.4L10 15l4-2.3V8.3z" />
        </svg>
      );
    case 'rag':
      return (
        <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
          <path d="M1 5q4.5-3 9 0t9 0v3q-4.5 3-9 0t-9 0zm0 7q4.5-3 9 0t9 0v3q-4.5 3-9 0t-9 0z" />
        </svg>
      );
    case 'realtime':
      return (
        <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
          <path d="M10 1a9 9 0 110 18 9 9 0 010-18zm0 3a6 6 0 100 12 6 6 0 000-12zm0 3a3 3 0 110 6 3 3 0 010-6z" />
        </svg>
      );
    case 'governance':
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

const PORTAL_COPY = {
  en: {
    brandSub: 'Operations',
    nav: {
      advocateWorkspace: 'Advocate Workspace',
      adminGovernance: 'Admin Governance',
      security: 'Access Policy',
      advocateLogin: 'Advocate Login',
      adminLogin: 'Admin Login',
      langSwitch: 'हिन्दी',
    },
    hero: {
      line1: 'Advocate & Admin',
      line2: 'Access Portal.',
      subline:
        'Dedicated entry point for registered Advocates and the single platform Administrator—completely separate from the public User portal.',
      advocateBtn: 'Advocate Login',
      adminBtn: 'Admin Login',
      pillars: [
        { id: 'advocates', label: 'Unlimited Advocates' },
        { id: 'verification', label: 'Bar Verification' },
        { id: 'rag', label: 'Private Matter AI' },
        { id: 'realtime', label: 'Client Chat & Calls' },
        { id: 'governance', label: 'Single Admin' },
        { id: 'audit', label: 'MFA & Audit Logs' },
      ],
    },
    cardsEyebrow: 'SEPARATE ROLE WORKSPACES',
    cardsTitle: 'Two dedicated dashboards, strict role boundaries.',
    cardsSubtitle:
      'Advocates manage their own practice and verified client consultations, while platform governance is restricted exclusively to one authorized Administrator.',
    advocateCard: {
      badge: 'Unlimited Accounts · Open Registration',
      title: 'Advocate Workspace',
      description:
        'Register or sign in as an Advocate to manage your profile, submit Bar Council enrollment for verification, handle real-time client messages and audio/video calls, and run private matter AI.',
      bullets: [
        'Any number of verified Advocates can onboard via email or Google.',
        'Dedicated dashboard with real-time client inbox, voice notes & calls.',
        'Matter-isolated AI research and Bar Council verification tracking.',
      ],
      primaryCta: 'Advocate Login',
      secondaryCta: 'Apply as Advocate',
    },
    adminCard: {
      badge: 'Single Admin Only · MFA Mandatory',
      title: 'Admin Governance Console',
      description:
        'Restricted strictly to the single authorized platform Administrator. Review advocate credentials, approve or reject verifications, control feature flags, and inspect append-only audit logs.',
      bullets: [
        'Strictly enforced 1-Admin architecture — no public Admin signup.',
        'Mandatory TOTP multi-factor authentication on every privileged login.',
        'Full visibility over registered Advocates with zero access to private client files.',
      ],
      primaryCta: 'Admin Login',
    },
    footer: {
      note: 'Inquire-X · Dedicated Advocate & Admin Access Portal',
      privacy: 'Privacy Policy',
      terms: 'Terms of Use',
    },
  },
  hi: {
    brandSub: 'ऑपरेशंस',
    nav: {
      advocateWorkspace: 'अधिवक्ता कार्यक्षेत्र',
      adminGovernance: 'एडमिन शासन',
      security: 'पहुँच नीति',
      advocateLogin: 'अधिवक्ता लॉगिन',
      adminLogin: 'एडमिन लॉगिन',
      langSwitch: 'English',
    },
    hero: {
      line1: 'अधिवक्ता और एडमिन',
      line2: 'एक्सेस पोर्टल।',
      subline:
        'पंजीकृत अधिवक्ताओं और एकमात्र अधिकृत प्लेटफ़ॉर्म एडमिन के लिए समर्पित पोर्टल—सार्वजनिक उपयोगकर्ता पोर्टल से पूर्णतः पृथक।',
      advocateBtn: 'अधिवक्ता लॉगिन',
      adminBtn: 'एडमिन लॉगिन',
      pillars: [
        { id: 'advocates', label: 'असीमित अधिवक्ता' },
        { id: 'verification', label: 'बार सत्यापन' },
        { id: 'rag', label: 'निजी केस AI' },
        { id: 'realtime', label: 'क्लाइंट चैट व कॉल' },
        { id: 'governance', label: 'एकल एडमिन' },
        { id: 'audit', label: 'MFA व ऑडिट लॉग' },
      ],
    },
    cardsEyebrow: 'पृथक भूमिका कार्यक्षेत्र',
    cardsTitle: 'दो समर्पित डैशबोर्ड, कठोर भूमिका सीमाएँ।',
    cardsSubtitle:
      'अधिवक्ता अपने अभ्यास और क्लाइंट परामर्श का प्रबंधन करते हैं, जबकि प्लेटफ़ॉर्म शासन केवल एक अधिकृत एडमिन तक सीमित है।',
    advocateCard: {
      badge: 'असीमित खाते · खुला पंजीकरण',
      title: 'अधिवक्ता कार्यक्षेत्र',
      description:
        'अधिवक्ता के रूप में लॉगिन या आवेदन करें—अपनी प्रोफ़ाइल प्रबंधित करें, बार काउंसिल सत्यापन जमा करें, क्लाइंट संदेश व ऑडियो/वीडियो कॉल संभालें और निजी केस AI का उपयोग करें।',
      bullets: [
        'कितने भी अधिवक्ता ईमेल या Google के माध्यम से जुड़ सकते हैं।',
        'रियल-टाइम क्लाइंट इनबॉक्स, वॉइस नोट और कॉल के साथ समर्पित डैशबोर्ड।',
        'मामला-पृथक AI अनुसंधान और बार काउंसिल सत्यापन ट्रैकिंग।',
      ],
      primaryCta: 'अधिवक्ता लॉगिन',
      secondaryCta: 'अधिवक्ता के रूप में आवेदन',
    },
    adminCard: {
      badge: 'केवल एक एडमिन · MFA अनिवार्य',
      title: 'एडमिन शासन कंसोल',
      description:
        'केवल एकमात्र अधिकृत प्लेटफ़ॉर्म एडमिन तक सीमित। अधिवक्ता प्रमाणपत्रों की समीक्षा करें, सत्यापन स्वीकृत या अस्वीकृत करें, फ़ीचर फ़्लैग नियंत्रित करें और ऑडिट लॉग देखें।',
      bullets: [
        'कठोर 1-एडमिन नीति — कोई सार्वजनिक एडमिन पंजीकरण नहीं।',
        'प्रत्येक एडमिन लॉगिन पर अनिवार्य TOTP मल्टी-फ़ैक्टर प्रमाणीकरण।',
        'सभी पंजीकृत अधिवक्ताओं पर नियंत्रण, निजी क्लाइंट फ़ाइलों से पूर्ण सुरक्षा।',
      ],
      primaryCta: 'एडमिन लॉगिन',
    },
    footer: {
      note: 'Inquire-X · समर्पित अधिवक्ता एवं एडमिन एक्सेस पोर्टल',
      privacy: 'गोपनीयता नीति',
      terms: 'उपयोग की शर्तें',
    },
  },
} as const;

export function PortalLandingPage() {
  const [lang, setLang] = useState<Lang>('en');
  const copy = PORTAL_COPY[lang];

  return (
    <div className="min-h-screen bg-[#f7f7f5] text-[#111111]">
      {/* SAME DOT-MATRIX HANDS HERO — DEDICATED TO ADVOCATE & ADMIN ONLY */}
      <section className="hero-section" aria-label="Inquire-X Advocate and Admin Portal Hero">
        <DotMatrixHandsCanvas />

        <nav className="hero-nav" aria-label="Advocate and Admin navigation">
          <Link href="/portal" className="hero-brand">
            <InquireXMark />
            <span>Inquire-X</span>
            <span className="rounded-full border border-[#d8d8d0] bg-white/80 px-2 py-0.5 text-[10.5px] font-medium text-[#5a5a55]">
              {copy.brandSub}
            </span>
          </Link>

          <div className="hero-nav-links">
            <a href="#workspaces" className="hero-nav-link">
              {copy.nav.advocateWorkspace}
            </a>
            <a href="#workspaces" className="hero-nav-link">
              {copy.nav.adminGovernance}
            </a>
            <a href="#security-policy" className="hero-nav-link">
              {copy.nav.security}
            </a>
          </div>

          <div className="hero-nav-actions">
            <button
              type="button"
              onClick={() => setLang((prev) => (prev === 'en' ? 'hi' : 'en'))}
              className="hero-lang-btn"
            >
              {copy.nav.langSwitch}
            </button>
            <Link
              href="/advocate/login"
              className="hero-portal-pill hero-nav-portal-desktop"
            >
              <Scale className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{copy.nav.advocateLogin}</span>
            </Link>
            <Link href="/admin/login" className="hero-signin-pill">
              <ShieldCheck className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
              <span>{copy.nav.adminLogin}</span>
            </Link>
          </div>
        </nav>

        <div className="hero-copy">
          <h1 className={`hero-headline ${lang === 'hi' ? 'hero-headline-hi' : ''}`}>
            <span className="hero-headline-muted">{copy.hero.line1}</span>
            {copy.hero.line2}
          </h1>

          <p className="hero-subline">{copy.hero.subline}</p>

          {/* TWO PRIMARY PORTAL BUTTONS (ADVOCATE LOGIN + ADMIN LOGIN) */}
          <div className="mt-9 flex flex-wrap items-center justify-center gap-3.5">
            <div className="hero-cta-wrap !mt-0">
              <Link href="/advocate/login" className="hero-cta-pill">
                <Scale className="h-4 w-4" aria-hidden="true" />
                <span>{copy.hero.advocateBtn}</span>
              </Link>
            </div>

            <Link
              href="/admin/login"
              className="relative z-[1] inline-flex items-center justify-center gap-2 rounded-full border border-[#111111] bg-white/95 px-6 py-[11px] text-[13.5px] font-medium text-[#111111] shadow-sm backdrop-blur-sm transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#111111] hover:text-white"
            >
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              <span>{copy.hero.adminBtn}</span>
            </Link>
          </div>
        </div>

        <div className="hero-logos" aria-label="Portal capabilities">
          {copy.hero.pillars.map((pillar) => (
            <div key={pillar.id} className="hero-logo-item">
              <PillarIcon id={pillar.id} />
              <span>{pillar.label}</span>
            </div>
          ))}
        </div>
      </section>

      {/* BELOW THE FOLD — ADVOCATE & ADMIN WORKSPACE OVERVIEW */}
      <main>
        <section
          id="workspaces"
          className="border-t border-[#e5e5e0] bg-[#f7f7f5] py-20 sm:py-24"
        >
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <div className="max-w-2xl">
              <p className="text-xs font-semibold tracking-[0.14em] text-[#7b7b7b] uppercase">
                {copy.cardsEyebrow}
              </p>
              <h2 className="mt-3 text-3xl sm:text-4xl font-medium tracking-[-0.03em] text-[#111111] leading-tight">
                {copy.cardsTitle}
              </h2>
              <p className="mt-4 text-base text-[#666662] leading-relaxed">
                {copy.cardsSubtitle}
              </p>
            </div>

            <div className="mt-12 grid gap-6 lg:grid-cols-2">
              {/* ADVOCATE CARD */}
              <div className="flex flex-col justify-between rounded-2xl border border-[#dfdfd8] bg-white p-7 sm:p-8 shadow-sm">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-[#101c2c] text-[#c7a66a]">
                      <Scale className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <span className="rounded-full border border-[#e5e5e0] bg-[#f7f7f5] px-3 py-1 text-[11px] font-medium text-[#52524e]">
                      {copy.advocateCard.badge}
                    </span>
                  </div>

                  <h3 className="mt-5 text-2xl font-medium tracking-[-0.02em] text-[#111111]">
                    {copy.advocateCard.title}
                  </h3>
                  <p className="mt-2.5 text-sm text-[#666662] leading-relaxed">
                    {copy.advocateCard.description}
                  </p>

                  <ul className="mt-5 space-y-2.5 text-sm text-[#40403d]">
                    {copy.advocateCard.bullets.map((b) => (
                      <li key={b} className="flex items-start gap-2.5">
                        <BadgeCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#315b91]" />
                        <span>{b}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="mt-7 flex flex-wrap items-center gap-3 border-t border-[#ecece7] pt-5">
                  <Link
                    href="/advocate/login"
                    className="inline-flex items-center gap-2 rounded-full bg-[#111111] px-5 py-2.5 text-xs font-medium text-white transition-transform hover:-translate-y-0.5 hover:bg-black"
                  >
                    <span>{copy.advocateCard.primaryCta}</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                  <Link
                    href="/advocate/apply"
                    className="inline-flex items-center gap-2 rounded-full border border-[#d6d6ce] bg-[#f7f7f5] px-5 py-2.5 text-xs font-medium text-[#111111] transition-colors hover:border-[#111111] hover:bg-white"
                  >
                    <span>{copy.advocateCard.secondaryCta}</span>
                  </Link>
                </div>
              </div>

              {/* ADMIN CARD */}
              <div className="flex flex-col justify-between rounded-2xl border border-[#1f3149] bg-[#101c2c] p-7 sm:p-8 text-[#f7f7f5] shadow-sm">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-[#c7a66a] text-[#101c2c]">
                      <ShieldCheck className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <span className="rounded-full border border-[#c7a66a]/35 bg-[#17263a] px-3 py-1 text-[11px] font-medium text-[#e8d5b0]">
                      {copy.adminCard.badge}
                    </span>
                  </div>

                  <h3 className="mt-5 text-2xl font-medium tracking-[-0.02em] text-white">
                    {copy.adminCard.title}
                  </h3>
                  <p className="mt-2.5 text-sm text-[#cbd5e1] leading-relaxed">
                    {copy.adminCard.description}
                  </p>

                  <ul className="mt-5 space-y-2.5 text-sm text-[#e2e8f0]">
                    {copy.adminCard.bullets.map((b) => (
                      <li key={b} className="flex items-start gap-2.5">
                        <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[#c7a66a]" />
                        <span>{b}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="mt-7 flex flex-wrap items-center gap-3 border-t border-white/10 pt-5">
                  <Link
                    href="/admin/login"
                    className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-xs font-semibold text-[#101c2c] transition-transform hover:-translate-y-0.5 hover:bg-[#f1f5f9]"
                  >
                    <span>{copy.adminCard.primaryCta}</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ISOLATION & GOVERNANCE SUMMARY */}
        <section
          id="security-policy"
          className="border-t border-[#e5e5e0] bg-[#f1f1ed] py-16"
        >
          <div className="mx-auto max-w-6xl px-5 sm:px-8 grid gap-6 md:grid-cols-3">
            {[
              {
                icon: Sparkles,
                title: 'Isolated from User Portal',
                desc: 'Public Users only interact with the User landing page and User workspace; Advocate and Admin entry points stay completely separated here.',
              },
              {
                icon: MessageSquare,
                title: 'Multi-Advocate Practice Scale',
                desc: 'Unlimited Advocates can create accounts, verify their Bar Council enrollment, and run independent client conversations and calls.',
              },
              {
                icon: ClipboardList,
                title: 'Single-Admin Governance',
                desc: 'Only one authorized Administrator holds ADMIN privileges, enforced server-side and in PostgreSQL with mandatory MFA and audit logging.',
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="rounded-2xl border border-[#dfdfd8] bg-white/90 p-6"
                >
                  <Icon className="h-5 w-5 text-[#315b91]" aria-hidden="true" />
                  <h3 className="mt-4 text-base font-medium text-[#111111]">{item.title}</h3>
                  <p className="mt-2 text-sm text-[#666662] leading-relaxed">{item.desc}</p>
                </div>
              );
            })}
          </div>
        </section>
      </main>

      <footer className="border-t border-[#e5e5e0] bg-[#f7f7f5] py-8">
        <div className="mx-auto max-w-6xl px-5 sm:px-8 flex flex-wrap items-center justify-between gap-4 text-xs text-[#7b7b7b]">
          <div className="flex items-center gap-2 text-[#111111] font-medium">
            <InquireXMark />
            <span>{copy.footer.note}</span>
          </div>
          <div className="flex items-center gap-5">
            <Link href="/advocate/login" className="hover:text-[#111111]">
              {copy.nav.advocateLogin}
            </Link>
            <Link href="/admin/login" className="hover:text-[#111111]">
              {copy.nav.adminLogin}
            </Link>
            <Link href="/legal/privacy" className="hover:text-[#111111]">
              {copy.footer.privacy}
            </Link>
            <Link href="/legal/terms" className="hover:text-[#111111]">
              {copy.footer.terms}
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
