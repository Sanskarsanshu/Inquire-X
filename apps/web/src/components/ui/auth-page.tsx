'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AtSignIcon,
  ChevronLeftIcon,
  CopyIcon,
  EyeIcon,
  EyeOffIcon,
  KeyRoundIcon,
  LockIcon,
  ScaleIcon,
  ShieldCheckIcon,
  UserIcon,
} from 'lucide-react';
import { Button } from './button';
import { Input } from './input';
import { cn } from '@/lib/utils';
import { ApiClientError, authApi } from '@/lib/api';

export type AuthPortal = 'user' | 'advocate' | 'admin';
export type AuthMode = 'login' | 'register';

export interface AuthPageProps {
  portal?: AuthPortal;
  initialMode?: AuthMode;
}

interface PortalMeta {
  badge: string;
  quote: string;
  quoteAttribution: string;
  loginTitle: string;
  loginSubtitle: string;
  registerTitle: string;
  registerSubtitle: string;
  allowRegister: boolean;
  allowGoogle: boolean;
  requireMfa: boolean;
  darkLeftPanel: boolean;
  registerCta: string;
  loginCta: string;
  policyNote: string;
  successRedirect: string;
}

const PORTAL_META: Record<AuthPortal, PortalMeta> = {
  user: {
    badge: 'User Portal',
    quote:
      'Plain-language Indian legal guidance in English and Hindi—grounded in official sources, built so everyone can understand their rights with clarity.',
    quoteAttribution: 'Inquire-X · Bilingual Legal Assistance',
    loginTitle: 'Sign in to Inquire-X',
    loginSubtitle: 'Access your AI legal assistant, document explanations, and personal matters.',
    registerTitle: 'Create your User account',
    registerSubtitle: 'Get started with bilingual legal guidance and private matter organization.',
    allowRegister: true,
    allowGoogle: true,
    requireMfa: false,
    darkLeftPanel: false,
    loginCta: 'Sign In with Email',
    registerCta: 'Create User Account',
    policyNote:
      'Public registration assigns the standard USER role only. Your documents and matters stay private by default.',
    successRedirect: '/user/dashboard',
  },
  advocate: {
    badge: 'Advocate Workspace',
    quote:
      'A private, matter-isolated legal workspace—organize client documents, research official statutes, and manage consultations under strict confidentiality.',
    quoteAttribution: 'Inquire-X · Verified Legal Practice Workspace',
    loginTitle: 'Advocate Workspace Sign In',
    loginSubtitle: 'Sign in to manage verified matters, private document RAG, and client schedules.',
    registerTitle: 'Apply as an Advocate',
    registerSubtitle:
      'Create an advocate applicant account to submit your Bar Council enrollment for admin verification.',
    allowRegister: true,
    allowGoogle: true,
    requireMfa: false,
    darkLeftPanel: true,
    loginCta: 'Sign In to Workspace',
    registerCta: 'Start Advocate Application',
    policyNote:
      'Submitting an application enters the Admin verification pipeline. Professional features and public listing remain locked until verified.',
    successRedirect: '/advocate/dashboard',
  },
  admin: {
    badge: 'Admin Console · Restricted',
    quote:
      'Accountable platform governance—verify advocate credentials with documented evidence, curate official legal sources, and maintain tamper-evident audit logs.',
    quoteAttribution: 'Inquire-X · Trust & Governance Operations',
    loginTitle: 'Administrator Sign In',
    loginSubtitle: 'Authorized platform operators only. Multi-factor authentication is mandatory.',
    registerTitle: 'Administrator Sign In',
    registerSubtitle: 'Authorized platform operators only.',
    allowRegister: false,
    allowGoogle: false,
    requireMfa: true,
    darkLeftPanel: true,
    loginCta: 'Continue to MFA Verification',
    registerCta: 'Verify & Sign In',
    policyNote:
      'No public registration exists for Admin accounts. All privileged sessions require MFA and are recorded in append-only audit logs.',
    successRedirect: '/admin/dashboard',
  },
};

function InquireXMark({ className }: { className?: string }) {
  return (
    <svg
      width="18"
      height="20"
      viewBox="0 0 16 18"
      fill="currentColor"
      className={className}
      aria-hidden="true"
    >
      <path d="M1.5 1.5h3.2v15H1.5zM6.5 9c2.7-1 4.6-3.7 5.7-7.5h2.6c-1 4.2-2.8 6.8-5.4 7.5 2.6.7 4.4 3.3 5.4 7.5h-2.6c-1.1-3.8-3-6.5-5.7-7.5z" />
    </svg>
  );
}

interface CurveSpec {
  path: Path2D;
  width: number;
  baseOpacity: number;
  duration: number;
  phase: number;
}

function FloatingPathsCanvas({ dark }: { dark: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    let disposed = false;
    let rafId = 0;
    let W = 0;
    let H = 0;
    let DPR = 1;

    const curves: CurveSpec[] = [];
    for (const position of [1, -1] as const) {
      for (let i = 0; i < 36; i++) {
        const d = `M-${380 - i * 5 * position} -${189 + i * 6}C-${380 - i * 5 * position} -${
          189 + i * 6
        } -${312 - i * 5 * position} ${216 - i * 6} ${152 - i * 5 * position} ${343 - i * 6}C${
          616 - i * 5 * position
        } ${470 - i * 6} ${684 - i * 5 * position} ${875 - i * 6} ${684 - i * 5 * position} ${
          875 - i * 6
        }`;
        curves.push({
          path: new Path2D(d),
          width: 0.5 + i * 0.03,
          baseOpacity: dark ? 0.05 + i * 0.011 : 0.08 + i * 0.018,
          duration: 20 + ((i * 7) % 10),
          phase: (i * 0.37) % 1,
        });
      }
    }

    const strokeRgb = dark ? '199, 166, 106' : '15, 23, 42';
    const DASH_LEN = 900;
    const GAP_LEN = 520;
    const CYCLE_LEN = DASH_LEN + GAP_LEN;

    const resize = () => {
      const parent = canvas.parentElement;
      const nextW = parent ? parent.clientWidth : 720;
      const nextH = parent ? parent.clientHeight : 900;
      if (nextW <= 0 || nextH <= 0) return;

      W = nextW;
      H = nextH;
      DPR = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(W * DPR);
      canvas.height = Math.round(H * DPR);
    };

    const drawFrame = (sec: number) => {
      if (W <= 0 || H <= 0) return;

      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
      ctx.clearRect(0, 0, W, H);

      const scale = Math.max(W / 696, H / 316);
      const offsetX = (W - 696 * scale) * 0.5;
      const offsetY = (H - 316 * scale) * 0.5;

      ctx.save();
      ctx.translate(offsetX, offsetY);
      ctx.scale(scale, scale);
      ctx.lineCap = 'round';
      ctx.setLineDash([DASH_LEN, GAP_LEN]);

      for (let idx = 0; idx < curves.length; idx++) {
        const c = curves[idx];
        const progress = (sec / c.duration + c.phase) % 1;
        const pulse = 0.65 + 0.35 * Math.sin(progress * Math.PI * 2);

        ctx.strokeStyle = `rgba(${strokeRgb}, ${(c.baseOpacity * pulse).toFixed(3)})`;
        ctx.lineWidth = c.width;
        ctx.lineDashOffset = -progress * CYCLE_LEN;
        ctx.stroke(c.path);
      }

      ctx.restore();
    };

    resize();

    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReducedMotion) {
      drawFrame(0);
      return;
    }

    const t0 = performance.now();
    const tick = (now: number) => {
      if (disposed) return;
      if (!document.hidden) {
        drawFrame((now - t0) / 1000);
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);

    let resizeTimer = 0;
    const onResize = () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        resize();
        drawFrame((performance.now() - t0) / 1000);
      }, 100);
    };
    window.addEventListener('resize', onResize);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      window.clearTimeout(resizeTimer);
    };
  }, [dark]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full"
    />
  );
}

export function AuthPage({ portal = 'user', initialMode = 'login' }: AuthPageProps) {
  const router = useRouter();
  const meta = PORTAL_META[portal];
  const [mode, setMode] = useState<AuthMode>(meta.allowRegister ? initialMode : 'login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [preferredLanguage, setPreferredLanguage] = useState<'en' | 'hi'>('en');
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'error' | 'success' | 'info';
    text: string;
  } | null>(null);

  // Admin MFA enrollment / challenge state
  const [mfaChallenge, setMfaChallenge] = useState<{
    challengeToken: string;
    enrollmentRequired: boolean;
    totpSecret?: string;
    otpauthUri?: string;
  } | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const errParam = new URLSearchParams(window.location.search).get('error');
    if (errParam === 'oauth_cancelled') {
      setStatusMessage({ type: 'info', text: 'Google sign-in was cancelled.' });
    } else if (errParam === 'oauth_failed') {
      setStatusMessage({
        type: 'error',
        text: 'Unable to complete Google sign-in. Please verify your account or use email/password.',
      });
    }
  }, []);

  const isRegister = mode === 'register' && meta.allowRegister;

  const handleGoogleClick = () => {
    if (portal === 'admin') return;
    window.location.href = authApi.googleLoginUrl(portal);
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setStatusMessage(null);

    // Step 2: Admin MFA verification submission
    if (mfaChallenge) {
      if (!/^\d{6}$/.test(mfaCode.trim())) {
        setStatusMessage({
          type: 'error',
          text: 'Enter the 6-digit code from your authenticator app.',
        });
        return;
      }
      setSubmitting(true);
      try {
        await authApi.verifyAdminMfa({
          challengeToken: mfaChallenge.challengeToken,
          code: mfaCode.trim(),
        });
        router.push(meta.successRedirect);
      } catch (err) {
        setStatusMessage({
          type: 'error',
          text: err instanceof ApiClientError ? err.message : 'MFA verification failed.',
        });
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (isRegister && fullName.trim().length < 2) {
      setStatusMessage({
        type: 'error',
        text: 'Please enter your full name (at least 2 characters).',
      });
      return;
    }

    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setStatusMessage({ type: 'error', text: 'Please enter a valid email address.' });
      return;
    }

    if (password.length < 8) {
      setStatusMessage({
        type: 'error',
        text: 'Password must be at least 8 characters long.',
      });
      return;
    }

    if (isRegister && !termsAccepted) {
      setStatusMessage({
        type: 'error',
        text: 'Please accept the Terms of Use and Privacy Policy to continue.',
      });
      return;
    }

    setSubmitting(true);
    try {
      if (isRegister && portal !== 'admin') {
        const res = await authApi.register({
          fullName: fullName.trim(),
          email: email.trim().toLowerCase(),
          password,
          preferredLanguage,
          portal,
          termsAccepted: true,
        });
        setStatusMessage({
          type: 'success',
          text: res.verificationEmailSent
            ? 'Account created! A verification email was sent—redirecting to your workspace…'
            : 'Account created! Redirecting to your workspace…',
        });
        router.push(meta.successRedirect);
        return;
      }

      const res = await authApi.login({
        email: email.trim().toLowerCase(),
        password,
        portal,
        ...(meta.requireMfa && /^\d{6}$/.test(mfaCode.trim()) ? { mfaCode: mfaCode.trim() } : {}),
      });

      if (res.mfaRequired) {
        setMfaChallenge({
          challengeToken: res.challengeToken,
          enrollmentRequired: res.mfaEnrollmentRequired,
          totpSecret: res.totpSecret,
          otpauthUri: res.otpauthUri,
        });
        setMfaCode('');
        setStatusMessage({
          type: 'info',
          text: res.mfaEnrollmentRequired
            ? 'First-time Admin sign-in: add the secret key below to Google Authenticator / Authy and enter the 6-digit code to activate MFA.'
            : 'Enter the 6-digit code from your authenticator app to complete sign-in.',
        });
        return;
      }

      router.push(meta.successRedirect);
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text:
          err instanceof ApiClientError
            ? err.message
            : 'Unable to reach the authentication server. Confirm the API is running on port 4000.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="relative min-h-screen lg:h-screen lg:overflow-hidden lg:grid lg:grid-cols-2 bg-background text-foreground">
      {/* Left Decorative & Editorial Panel */}
      <div
        className={cn(
          'relative hidden h-full flex-col border-r p-10 lg:flex overflow-hidden',
          meta.darkLeftPanel
            ? 'bg-[#101c2c] text-[#f7f7f5] border-[#1e2f46]'
            : 'bg-muted/60 text-foreground border-border',
        )}
      >
        <div className="absolute inset-0">
          <FloatingPathsCanvas dark={meta.darkLeftPanel} />
        </div>

        <div
          className={cn(
            'absolute inset-0 z-10 bg-gradient-to-t via-transparent to-transparent pointer-events-none',
            meta.darkLeftPanel ? 'from-[#101c2c]' : 'from-background',
          )}
        />

        <div className="z-20 flex items-center justify-between gap-3">
          <Link href="/" className="inline-flex items-center gap-2.5">
            <InquireXMark className={meta.darkLeftPanel ? 'text-[#c7a66a]' : 'text-[#111111]'} />
            <span className="text-xl font-semibold tracking-tight">Inquire-X</span>
          </Link>

          <span
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium',
              meta.darkLeftPanel
                ? 'border-[#c7a66a]/35 bg-[#17263a]/90 text-[#e8d5b0]'
                : 'border-border bg-background/90 text-muted-foreground',
            )}
          >
            {portal === 'admin' ? (
              <ShieldCheckIcon className="size-3.5" aria-hidden="true" />
            ) : (
              <ScaleIcon className="size-3.5" aria-hidden="true" />
            )}
            <span>{meta.badge}</span>
          </span>
        </div>

        <div className="z-20 mt-auto max-w-lg space-y-4">
          <blockquote className="space-y-3">
            <p
              className={cn(
                'text-xl leading-relaxed font-normal',
                meta.darkLeftPanel ? 'text-[#f1f5f9]' : 'text-foreground',
              )}
            >
              &ldquo;{meta.quote}&rdquo;
            </p>
            <footer
              className={cn(
                'font-mono text-xs font-semibold tracking-wide',
                meta.darkLeftPanel ? 'text-[#c7a66a]' : 'text-muted-foreground',
              )}
            >
              — {meta.quoteAttribution}
            </footer>
          </blockquote>

          <p
            className={cn(
              'text-xs leading-relaxed border-t pt-4',
              meta.darkLeftPanel
                ? 'border-white/10 text-slate-300'
                : 'border-border text-muted-foreground',
            )}
          >
            {meta.policyNote}
          </p>
        </div>
      </div>

      {/* Right Authentication Column */}
      <div className="relative flex min-h-screen lg:min-h-0 lg:h-full flex-col justify-center overflow-y-auto px-5 py-16 sm:p-8">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-10 overflow-hidden opacity-60"
        >
          <div className="absolute top-0 right-0 h-[44rem] w-[28rem] -translate-y-32 rounded-full bg-[radial-gradient(68.54%_68.72%_at_55.02%_31.46%,rgba(17,17,17,0.06)_0%,rgba(140,140,140,0.02)_50%,rgba(17,17,17,0.01)_80%)]" />
          <div className="absolute top-0 right-0 h-[36rem] w-[14rem] translate-x-4 -translate-y-36 rounded-full bg-[radial-gradient(50%_50%_at_50%_50%,rgba(49,91,145,0.05)_0%,rgba(17,17,17,0.01)_80%,transparent_100%)]" />
        </div>

        <Button variant="ghost" size="sm" className="absolute top-6 left-5" asChild>
          <Link href="/">
            <ChevronLeftIcon className="size-4 me-1.5" aria-hidden="true" />
            Home
          </Link>
        </Button>

        <div className="mx-auto w-full max-w-sm space-y-5">
          {/* Mobile Brand Header */}
          <div className="flex items-center justify-between lg:hidden">
            <Link href="/" className="inline-flex items-center gap-2">
              <InquireXMark className="text-foreground" />
              <span className="text-lg font-semibold tracking-tight">Inquire-X</span>
            </Link>
            <span className="rounded-full border border-border bg-muted/60 px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground">
              {meta.badge}
            </span>
          </div>

          {/* Heading */}
          <div className="flex flex-col space-y-1.5">
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">
              {mfaChallenge
                ? mfaChallenge.enrollmentRequired
                  ? 'Set Up Admin MFA'
                  : 'Verify Authenticator Code'
                : isRegister
                  ? meta.registerTitle
                  : meta.loginTitle}
            </h1>
            <p className="text-sm text-muted-foreground leading-relaxed">
              {mfaChallenge
                ? 'Privileged Admin accounts require TOTP multi-factor authentication.'
                : isRegister
                  ? meta.registerSubtitle
                  : meta.loginSubtitle}
            </p>
          </div>

          {/* Mode Switcher (User & Advocate only — NEVER Admin) */}
          {meta.allowRegister && !mfaChallenge && (
            <div
              role="tablist"
              aria-label="Authentication mode"
              className="grid grid-cols-2 rounded-lg border border-border bg-muted/60 p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={!isRegister}
                onClick={() => {
                  setMode('login');
                  setStatusMessage(null);
                }}
                className={cn(
                  'rounded-md py-1.5 text-xs font-medium transition-colors',
                  !isRegister
                    ? 'bg-background text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                Sign In
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={isRegister}
                onClick={() => {
                  setMode('register');
                  setStatusMessage(null);
                }}
                className={cn(
                  'rounded-md py-1.5 text-xs font-medium transition-colors',
                  isRegister
                    ? 'bg-background text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {portal === 'advocate' ? 'Apply' : 'Create Account'}
              </button>
            </div>
          )}

          {/* Google OAuth (User & Advocate only — NEVER Admin) */}
          {meta.allowGoogle && !mfaChallenge && (
            <>
              <Button
                type="button"
                size="lg"
                variant="outline"
                className="w-full bg-white hover:bg-[#f1f1ed] text-foreground border-border"
                onClick={handleGoogleClick}
              >
                <GoogleIcon className="size-4 me-2.5" aria-hidden="true" />
                Continue with Google
              </Button>
              <AuthSeparator />
            </>
          )}

          {/* Form */}
          <form className="space-y-3" onSubmit={handleSubmit} noValidate>
            {mfaChallenge ? (
              <>
                {mfaChallenge.enrollmentRequired && mfaChallenge.totpSecret && (
                  <div className="rounded-xl border border-border bg-white p-4 space-y-2.5 text-xs">
                    <p className="font-semibold text-foreground">
                      1. Add this setup key to Google Authenticator or Authy:
                    </p>
                    <div className="flex items-center justify-between gap-2 rounded-lg bg-muted/70 px-3 py-2 font-mono text-[12px] tracking-wider break-all">
                      <span>{mfaChallenge.totpSecret}</span>
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(mfaChallenge.totpSecret || '');
                          setStatusMessage({ type: 'info', text: 'Copied MFA setup key.' });
                        }}
                        className="shrink-0 p-1 hover:text-foreground text-muted-foreground"
                        aria-label="Copy MFA secret key"
                      >
                        <CopyIcon className="size-3.5" />
                      </button>
                    </div>
                    <p className="text-muted-foreground">
                      Account: <code>{email}</code> · Time-based (30s, 6 digits)
                    </p>
                  </div>
                )}

                <div className="space-y-1">
                  <label htmlFor="auth-mfa-step" className="block text-xs font-medium text-foreground">
                    6-digit authenticator code
                  </label>
                  <div className="relative">
                    <Input
                      id="auth-mfa-step"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      placeholder="000000"
                      value={mfaCode}
                      onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      className="peer ps-9 bg-white font-mono tracking-[0.25em]"
                      required
                    />
                    <div className="text-muted-foreground pointer-events-none absolute inset-y-0 start-0 flex items-center justify-center ps-3">
                      <KeyRoundIcon className="size-4" aria-hidden="true" />
                    </div>
                  </div>
                </div>
              </>
            ) : (
              <>
                {isRegister && (
                  <div className="space-y-1">
                    <label
                      htmlFor="auth-fullname"
                      className="block text-xs font-medium text-foreground"
                    >
                      {portal === 'advocate' ? 'Full legal name' : 'Full name'}
                    </label>
                    <div className="relative">
                      <Input
                        id="auth-fullname"
                        name="fullName"
                        type="text"
                        autoComplete="name"
                        placeholder={portal === 'advocate' ? 'Adv. Full Name' : 'Your full name'}
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        className="peer ps-9 bg-white"
                        required
                      />
                      <div className="text-muted-foreground pointer-events-none absolute inset-y-0 start-0 flex items-center justify-center ps-3">
                        <UserIcon className="size-4" aria-hidden="true" />
                      </div>
                    </div>
                  </div>
                )}

                <div className="space-y-1">
                  <label htmlFor="auth-email" className="block text-xs font-medium text-foreground">
                    Email address
                  </label>
                  <div className="relative">
                    <Input
                      id="auth-email"
                      name="email"
                      type="email"
                      autoComplete="email"
                      placeholder="your.email@example.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="peer ps-9 bg-white"
                      required
                    />
                    <div className="text-muted-foreground pointer-events-none absolute inset-y-0 start-0 flex items-center justify-center ps-3">
                      <AtSignIcon className="size-4" aria-hidden="true" />
                    </div>
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="auth-password"
                      className="block text-xs font-medium text-foreground"
                    >
                      Password
                    </label>
                    {!isRegister && portal !== 'admin' && (
                      <Link
                        href="/auth/forgot-password"
                        className="text-xs text-muted-foreground hover:text-foreground underline underline-offset-4"
                      >
                        Forgot password?
                      </Link>
                    )}
                  </div>
                  <div className="relative">
                    <Input
                      id="auth-password"
                      name="password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete={isRegister ? 'new-password' : 'current-password'}
                      placeholder="••••••••••••"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="peer ps-9 pe-10 bg-white"
                      required
                    />
                    <div className="text-muted-foreground pointer-events-none absolute inset-y-0 start-0 flex items-center justify-center ps-3">
                      <LockIcon className="size-4" aria-hidden="true" />
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="text-muted-foreground hover:text-foreground absolute inset-y-0 end-0 flex items-center justify-center pe-3"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? (
                        <EyeOffIcon className="size-4" aria-hidden="true" />
                      ) : (
                        <EyeIcon className="size-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                {meta.requireMfa && (
                  <div className="space-y-1">
                    <label htmlFor="auth-mfa" className="block text-xs font-medium text-foreground">
                      Authenticator code (optional on first setup)
                    </label>
                    <div className="relative">
                      <Input
                        id="auth-mfa"
                        name="mfaCode"
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        placeholder="000000"
                        value={mfaCode}
                        onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        className="peer ps-9 bg-white font-mono tracking-[0.25em]"
                      />
                      <div className="text-muted-foreground pointer-events-none absolute inset-y-0 start-0 flex items-center justify-center ps-3">
                        <KeyRoundIcon className="size-4" aria-hidden="true" />
                      </div>
                    </div>
                  </div>
                )}

                {isRegister && portal === 'user' && (
                  <div className="space-y-1">
                    <span className="block text-xs font-medium text-foreground">
                      Preferred language
                    </span>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setPreferredLanguage('en')}
                        className={cn(
                          'rounded-md border py-2 text-xs font-medium transition-colors',
                          preferredLanguage === 'en'
                            ? 'border-foreground bg-foreground text-background'
                            : 'border-border bg-white text-muted-foreground hover:text-foreground',
                        )}
                      >
                        English
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreferredLanguage('hi')}
                        className={cn(
                          'rounded-md border py-2 text-xs font-medium transition-colors',
                          preferredLanguage === 'hi'
                            ? 'border-foreground bg-foreground text-background'
                            : 'border-border bg-white text-muted-foreground hover:text-foreground',
                        )}
                      >
                        हिन्दी (Hindi)
                      </button>
                    </div>
                  </div>
                )}

                {isRegister && (
                  <label className="flex items-start gap-2.5 pt-1 text-xs text-muted-foreground cursor-pointer">
                    <input
                      type="checkbox"
                      checked={termsAccepted}
                      onChange={(e) => setTermsAccepted(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-input accent-[#111111]"
                    />
                    <span className="leading-relaxed">
                      I agree to the{' '}
                      <Link
                        href="/legal/terms"
                        className="text-foreground underline underline-offset-4 hover:text-[#315b91]"
                      >
                        Terms of Use
                      </Link>{' '}
                      and{' '}
                      <Link
                        href="/legal/privacy"
                        className="text-foreground underline underline-offset-4 hover:text-[#315b91]"
                      >
                        Privacy Policy
                      </Link>
                      .
                    </span>
                  </label>
                )}
              </>
            )}

            {statusMessage && (
              <div
                role="alert"
                className={cn(
                  'rounded-lg border px-3.5 py-2.5 text-xs leading-relaxed',
                  statusMessage.type === 'error'
                    ? 'border-red-300 bg-red-50 text-red-900'
                    : statusMessage.type === 'success'
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                      : 'border-amber-300 bg-amber-50/90 text-amber-950',
                )}
              >
                {statusMessage.text}
              </div>
            )}

            <Button type="submit" size="lg" className="w-full mt-1" disabled={submitting}>
              <span>
                {submitting
                  ? 'Authenticating…'
                  : mfaChallenge
                    ? 'Verify MFA & Sign In'
                    : isRegister
                      ? meta.registerCta
                      : meta.loginCta}
              </span>
            </Button>

            {mfaChallenge && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="w-full"
                onClick={() => {
                  setMfaChallenge(null);
                  setMfaCode('');
                  setStatusMessage(null);
                }}
              >
                Cancel and start over
              </Button>
            )}
          </form>

          {!isRegister && !mfaChallenge && (
            <p className="text-muted-foreground pt-2 text-xs leading-relaxed">
              By continuing, you agree to Inquire-X&apos;s{' '}
              <Link
                href="/legal/terms"
                className="hover:text-foreground underline underline-offset-4"
              >
                Terms of Use
              </Link>
              ,{' '}
              <Link
                href="/legal/privacy"
                className="hover:text-foreground underline underline-offset-4"
              >
                Privacy Policy
              </Link>
              , and{' '}
              <Link
                href="/legal/ai-disclaimer"
                className="hover:text-foreground underline underline-offset-4"
              >
                AI Disclaimer
              </Link>
              .
            </p>
          )}
        </div>
      </div>
    </main>
  );
}

const GoogleIcon = (props: React.ComponentProps<'svg'>) => (
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" {...props}>
    <path d="M12.479,14.265v-3.279h11.049c0.108,0.571,0.164,1.247,0.164,1.979c0,2.46-0.672,5.502-2.84,7.669C18.744,22.829,16.051,24,12.483,24C5.869,24,0.308,18.613,0.308,12S5.869,0,12.483,0c3.659,0,6.265,1.436,8.223,3.307L18.392,5.62c-1.404-1.317-3.307-2.341-5.913-2.341C7.65,3.279,3.873,7.171,3.873,12s3.777,8.721,8.606,8.721c3.132,0,4.916-1.258,6.059-2.401c0.927-0.927,1.537-2.251,1.777-4.059L12.479,14.265z" />
  </svg>
);

const AuthSeparator = () => {
  return (
    <div className="flex w-full items-center justify-center">
      <div className="bg-border h-px w-full" />
      <span className="text-muted-foreground px-2.5 text-xs">OR</span>
      <div className="bg-border h-px w-full" />
    </div>
  );
};
