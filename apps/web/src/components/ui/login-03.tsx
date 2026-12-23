// Adapted from Login 3 (Hirael · MIT · Mohammad Shehadeh)
// Wired to Inquire-X multi-portal auth (User, Advocate, Single-Admin + MFA)
// Uses 60fps Path2D canvas for FloatingPaths to prevent multi-path SVG jank.

'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  AtSign,
  CheckCircle2,
  ChevronLeft,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  MapPin,
  Scale,
  ShieldCheck,
  User,
} from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';

import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ApiClientError, authApi, type AuthUser } from '@/lib/api';
import { clearAuthGuardCache } from '@/components/auth/AuthGuard';

export type AuthPortal = 'user' | 'advocate' | 'admin';
export type AuthMode = 'login' | 'register';

export interface Login03Props {
  portal?: AuthPortal;
  initialMode?: AuthMode;
}

interface PortalSpec {
  badge: string;
  backHref: string;
  backLabel: string;
  quoteLead: string;
  quoteItalic: string;
  quoteTail: string;
  attributionLeft: string;
  attributionRight: string;
  policyNote: string;
  loginTitle: string;
  loginSubtitle: string;
  registerTitle: string;
  registerSubtitle: string;
  allowRegister: boolean;
  allowGoogle: boolean;
  requireMfa: boolean;
  darkAside: boolean;
  loginCta: string;
  registerCta: string;
  successRedirect: string;
}

const PORTAL_SPECS: Record<AuthPortal, PortalSpec> = {
  user: {
    badge: 'User Portal',
    backHref: '/',
    backLabel: 'Home',
    quoteLead: 'Understand your legal rights in English and Hindi, ',
    quoteItalic: 'grounded in official sources',
    quoteTail: '—private by default and clear at every step.',
    attributionLeft: 'Bilingual Legal Assistant',
    attributionRight: 'Inquire-X',
    policyNote:
      'Standard User accounts keep uploaded documents and personal matters strictly private.',
    loginTitle: 'Sign in or join.',
    loginSubtitle:
      'Access your bilingual AI legal assistant, private document RAG, and verified advocates.',
    registerTitle: 'Create your account.',
    registerSubtitle:
      'Start with plain-language Indian legal guidance in English and Hindi.',
    allowRegister: true,
    allowGoogle: true,
    requireMfa: false,
    darkAside: false,
    loginCta: 'Sign in with Email',
    registerCta: 'Create User Account',
    successRedirect: '/user/dashboard',
  },
  advocate: {
    badge: 'Advocate Workspace',
    backHref: '/portal',
    backLabel: 'Portal Home',
    quoteLead: 'A private, matter-isolated legal workspace—',
    quoteItalic: 'built for verified advocates',
    quoteTail: ' managing client consultations, documents, and calls under strict confidentiality.',
    attributionLeft: 'Legal Practice Workspace',
    attributionRight: 'Inquire-X',
    policyNote:
      'Open to all qualified Advocates. Public directory listing activates after Admin Bar Council verification.',
    loginTitle: 'Advocate workspace.',
    loginSubtitle:
      'Sign in to manage verified client conversations, audio/video calls, and private matters.',
    registerTitle: 'Apply as an advocate.',
    registerSubtitle:
      'Create your Advocate account and submit your State Bar Council enrollment for review.',
    allowRegister: true,
    allowGoogle: true,
    requireMfa: false,
    darkAside: true,
    loginCta: 'Sign in to Workspace',
    registerCta: 'Create Advocate Account',
    successRedirect: '/advocate/dashboard',
  },
  admin: {
    badge: 'Single Admin · MFA',
    backHref: '/portal',
    backLabel: 'Portal Home',
    quoteLead: 'Accountable platform governance—',
    quoteItalic: 'single administrator only',
    quoteTail: ', verifying advocate credentials with documented evidence and append-only audit logs.',
    attributionLeft: 'Trust & Governance',
    attributionRight: 'Inquire-X',
    policyNote:
      'Strictly enforced 1-Admin architecture. No public Admin signup exists and TOTP MFA is mandatory.',
    loginTitle: 'Administrator.',
    loginSubtitle:
      'Restricted exclusively to the single authorized platform Administrator with mandatory MFA.',
    registerTitle: 'Administrator.',
    registerSubtitle: 'Authorized platform Administrator only.',
    allowRegister: false,
    allowGoogle: false,
    requireMfa: true,
    darkAside: true,
    loginCta: 'Continue to MFA',
    registerCta: 'Verify & Sign In',
    successRedirect: '/admin/dashboard',
  },
};

const EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

const InquireXMark = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 16 18" fill="currentColor" aria-hidden className={className}>
    <path d="M1.5 1.5h3.2v15H1.5zM6.5 9c2.7-1 4.6-3.7 5.7-7.5h2.6c-1 4.2-2.8 6.8-5.4 7.5 2.6.7 4.4 3.3 5.4 7.5h-2.6c-1.1-3.8-3-6.5-5.7-7.5z" />
  </svg>
);

const GoogleIcon = (props: React.SVGProps<SVGSVGElement>) => (
  <svg viewBox="0 0 24 24" aria-hidden {...props}>
    <path
      fill="currentColor"
      d="M12.479,14.265v-3.279h11.049c0.108,0.571,0.164,1.247,0.164,1.979c0,2.46-0.672,5.502-2.84,7.669C18.744,22.829,16.051,24,12.483,24C5.869,24,0.308,18.613,0.308,12S5.869,0,12.483,0c3.659,0,6.265,1.436,8.223,3.307L18.392,5.62c-1.404-1.317-3.307-2.341-5.913-2.341C7.65,3.279,3.873,7.171,3.873,12s3.777,8.721,8.606,8.721c3.132,0,4.916-1.258,6.059-2.401c0.927-0.927,1.537-2.251,1.777-4.059L12.479,14.265z"
    />
  </svg>
);

const jitter = (i: number) => {
  const value = Math.sin(i + 1) * 10_000;
  return value - Math.floor(value);
};

interface CurveSpec {
  path: Path2D;
  width: number;
  baseOpacity: number;
  duration: number;
  phase: number;
}

/** Smooth 60fps Path2D canvas rendition of Login03's dual FloatingPaths geometry */
function FloatingPathsCanvas({ dark }: { dark: boolean }) {
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const reduceMotion = useReducedMotion();

  React.useEffect(() => {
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
        const d = `M-${380 - i * 5 * position} -${189 + i * 6}C-${
          380 - i * 5 * position
        } -${189 + i * 6} -${312 - i * 5 * position} ${216 - i * 6} ${
          152 - i * 5 * position
        } ${343 - i * 6}C${616 - i * 5 * position} ${470 - i * 6} ${
          684 - i * 5 * position
        } ${875 - i * 6} ${684 - i * 5 * position} ${875 - i * 6}`;
        curves.push({
          path: new Path2D(d),
          width: 0.5 + i * 0.03,
          baseOpacity: (0.1 + i * 0.03) * (dark ? 0.34 : 0.45),
          duration: 20 + jitter(i) * 10,
          phase: jitter(i + (position === 1 ? 0 : 40)),
        });
      }
    }

    const strokeRgb = dark ? '199, 166, 106' : '17, 17, 17';
    const DASH_LEN = 920;
    const GAP_LEN = 540;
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
        ctx.strokeStyle = `rgba(${strokeRgb}, ${c.baseOpacity.toFixed(3)})`;
        ctx.lineWidth = c.width;
        ctx.lineDashOffset = -progress * CYCLE_LEN;
        ctx.stroke(c.path);
      }

      ctx.restore();
    };

    resize();

    if (reduceMotion) {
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
  }, [dark, reduceMotion]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      className="pointer-events-none absolute inset-0 h-full w-full"
    />
  );
}

export function Login03({ portal = 'user', initialMode = 'login' }: Login03Props) {
  const router = useRouter();
  const reduceMotion = useReducedMotion();
  const spec = PORTAL_SPECS[portal];

  const [mode, setMode] = React.useState<AuthMode>(spec.allowRegister ? initialMode : 'login');
  const [fullName, setFullName] = React.useState('');
  const [officeCity, setOfficeCity] = React.useState('');
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [mfaCode, setMfaCode] = React.useState('');
  const [preferredLanguage, setPreferredLanguage] = React.useState<'en' | 'hi'>('en');
  const [termsAccepted, setTermsAccepted] = React.useState(false);
  const [showPassword, setShowPassword] = React.useState(false);
  const [redirectingGoogle, setRedirectingGoogle] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [existingSession, setExistingSession] = React.useState<AuthUser | null>(null);
  const [statusMessage, setStatusMessage] = React.useState<{
    type: 'error' | 'success' | 'info';
    text: string;
  } | null>(null);

  const [mfaChallenge, setMfaChallenge] = React.useState<{
    challengeToken: string;
    enrollmentRequired: boolean;
    totpSecret?: string;
    otpauthUri?: string;
    qrCodeDataUrl?: string;
  } | null>(null);

  // Detect if the user is already signed in with a matching role for this portal
  React.useEffect(() => {
    let active = true;
    authApi
      .me()
      .then(({ user }) => {
        if (!active) return;
        const matchesPortal =
          (portal === 'admin' && user.roles.includes('ADMIN')) ||
          (portal === 'advocate' && user.roles.includes('ADVOCATE')) ||
          (portal === 'user' && user.roles.includes('USER'));
        if (matchesPortal) {
          setExistingSession(user);
        }
      })
      .catch(() => {
        // Not signed in — normal state
      });
    return () => {
      active = false;
    };
  }, [portal]);

  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    const errParam = new URLSearchParams(window.location.search).get('error');
    if (errParam === 'oauth_cancelled') {
      setStatusMessage({ type: 'info', text: 'Google sign-in was cancelled.' });
    } else if (errParam === 'oauth_failed') {
      setStatusMessage({
        type: 'error',
        text: 'Unable to complete Google sign-in. Please verify your account or use email & password.',
      });
    }
  }, []);

  const isRegister = mode === 'register' && spec.allowRegister;

  const enterProps = (step: number) =>
    reduceMotion
      ? {}
      : {
          initial: { opacity: 0, y: 12 },
          animate: { opacity: 1, y: 0 },
          transition: { duration: 0.45, delay: step * 0.06, ease: EASE },
        };

  const handleGoogleContinue = () => {
    if (portal === 'admin' || redirectingGoogle) return;
    setRedirectingGoogle(true);
    window.location.href = authApi.googleLoginUrl(portal);
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setStatusMessage(null);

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
        clearAuthGuardCache();
        router.push(spec.successRedirect);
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
          ...(portal === 'advocate' && officeCity.trim() ? { officeCity: officeCity.trim() } : {}),
        });
        setStatusMessage({
          type: 'success',
          text: res.verificationEmailSent
            ? 'Account created! A verification email was sent—redirecting…'
            : 'Account created! Redirecting to your workspace…',
        });
        clearAuthGuardCache();
        router.push(spec.successRedirect);
        return;
      }

      const res = await authApi.login({
        email: email.trim().toLowerCase(),
        password,
        portal,
        ...(spec.requireMfa && /^\d{6}$/.test(mfaCode.trim()) ? { mfaCode: mfaCode.trim() } : {}),
      });

      if (res.mfaRequired) {
        setMfaChallenge({
          challengeToken: res.challengeToken,
          enrollmentRequired: res.mfaEnrollmentRequired,
          totpSecret: res.totpSecret,
          otpauthUri: res.otpauthUri,
          qrCodeDataUrl: res.qrCodeDataUrl,
        });
        setMfaCode('');
        setStatusMessage({
          type: 'info',
          text: res.mfaEnrollmentRequired
            ? 'First-time Admin sign-in: scan the QR code (or copy the key) in Google Authenticator / Authy and enter the 6-digit code.'
            : 'Enter the 6-digit code from your authenticator app to complete sign-in.',
        });
        return;
      }

      clearAuthGuardCache();
      router.push(spec.successRedirect);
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
    <section
      data-slot="login"
      className="relative min-h-svh overflow-hidden bg-background text-foreground lg:grid lg:grid-cols-2"
    >
      {/* LEFT EDITORIAL ASIDE (Hirael Login 3 aesthetic) */}
      <aside
        data-slot="login-aside"
        className={cn(
          'relative hidden h-full flex-col overflow-hidden border-e p-10 lg:flex',
          spec.darkAside
            ? 'border-[#1f3149] bg-[#101c2c] text-[#f7f7f5]'
            : 'border-border bg-card text-foreground',
        )}
      >
        <div className="absolute inset-0">
          <FloatingPathsCanvas dark={spec.darkAside} />
        </div>

        <div
          aria-hidden
          className="pointer-events-none absolute inset-0"
          style={{
            background: spec.darkAside
              ? 'linear-gradient(to bottom, transparent 15%, rgba(16,28,44,0.35) 60%, #101c2c 100%)'
              : 'linear-gradient(to bottom, transparent 15%, transparent 55%, hsl(var(--background)) 100%)',
          }}
        />

        <motion.div
          {...enterProps(0)}
          className="relative z-10 flex items-center justify-between gap-3"
        >
          <Link href={spec.backHref} className="inline-flex items-center gap-2.5">
            <InquireXMark
              className={cn('size-5', spec.darkAside ? 'text-[#c7a66a]' : 'text-foreground')}
            />
            <span className="text-base font-semibold tracking-[-0.025em]">Inquire-X</span>
          </Link>

          <span
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-medium',
              spec.darkAside
                ? 'border-[#c7a66a]/35 bg-[#17263a]/90 text-[#e8d5b0]'
                : 'border-border bg-background/90 text-muted-foreground',
            )}
          >
            {portal === 'admin' ? (
              <ShieldCheck className="size-3.5" aria-hidden />
            ) : (
              <Scale className="size-3.5" aria-hidden />
            )}
            <span>{spec.badge}</span>
          </span>
        </motion.div>

        <motion.figure
          {...enterProps(4)}
          className="relative z-10 mt-auto flex max-w-lg flex-col gap-3.5"
        >
          <blockquote className="font-serif text-2xl leading-[1.25] tracking-tight md:text-[1.9rem]">
            {spec.quoteLead}
            <span
              className={cn(
                'italic',
                spec.darkAside ? 'text-[#e8d5b0]' : 'text-foreground',
              )}
            >
              {spec.quoteItalic}
            </span>
            {spec.quoteTail}
          </blockquote>

          <figcaption
            className={cn(
              'flex items-center gap-2 text-xs uppercase tracking-wider',
              spec.darkAside ? 'text-slate-400' : 'text-muted-foreground',
            )}
          >
            <span>{spec.attributionLeft}</span>
            <span aria-hidden className={spec.darkAside ? 'text-white/20' : 'text-border'}>
              |
            </span>
            <span>{spec.attributionRight}</span>
          </figcaption>

          <p
            className={cn(
              'border-t pt-3.5 text-xs leading-relaxed',
              spec.darkAside
                ? 'border-white/10 text-slate-300'
                : 'border-border text-muted-foreground',
            )}
          >
            {spec.policyNote}
          </p>
        </motion.figure>
      </aside>

      {/* RIGHT AUTHENTICATION MAIN COLUMN */}
      <div
        data-slot="login-main"
        className="relative flex min-h-svh flex-col justify-center overflow-y-auto px-6 py-20 sm:px-8 lg:min-h-0"
      >
        {/* Subtle Login03 Ambient Radial Glow */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 z-0 overflow-hidden opacity-60"
        >
          <div
            className="absolute end-0 top-0 h-[44rem] w-[28rem] -translate-y-44 rounded-full"
            style={{
              background:
                'radial-gradient(68.54% 68.72% at 55.02% 31.46%, rgba(17,17,17,0.06) 0%, rgba(17,17,17,0.02) 50%, rgba(17,17,17,0.01) 80%)',
            }}
          />
          <div
            className="absolute end-0 top-0 h-[38rem] w-[15rem] translate-x-[5%] -translate-y-1/2 rounded-full"
            style={{
              background:
                'radial-gradient(50% 50% at 50% 50%, rgba(49,91,145,0.05) 0%, rgba(17,17,17,0.01) 80%, transparent 100%)',
            }}
          />
        </div>

        <Button
          asChild
          variant="ghost"
          size="sm"
          className="absolute start-5 top-7 z-10 gap-1.5"
        >
          <Link href={spec.backHref}>
            <ChevronLeft className="size-4 rtl:rotate-180" aria-hidden />
            {spec.backLabel}
          </Link>
        </Button>

        <div
          data-slot="login-panel"
          className="relative z-10 mx-auto w-full space-y-5 sm:max-w-sm"
        >
          {/* Mobile Brand Header */}
          <motion.div
            {...enterProps(0)}
            className="flex items-center justify-between lg:hidden"
          >
            <Link href={spec.backHref} className="inline-flex items-center gap-2">
              <InquireXMark className="size-5 text-foreground" />
              <span className="text-base font-semibold tracking-[-0.025em]">Inquire-X</span>
            </Link>
            <span className="rounded-full border border-border bg-card px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground">
              {spec.badge}
            </span>
          </motion.div>

          {/* Editorial Serif Heading */}
          <div data-slot="login-header" className="flex flex-col gap-1.5">
            <motion.h1
              {...enterProps(1)}
              className="font-serif text-4xl font-medium leading-[1.08] tracking-tight text-foreground sm:text-[2.75rem]"
            >
              {mfaChallenge
                ? mfaChallenge.enrollmentRequired
                  ? 'Set up MFA.'
                  : 'Verify code.'
                : isRegister
                  ? spec.registerTitle
                  : spec.loginTitle}
            </motion.h1>
            <motion.p
              {...enterProps(2)}
              className="text-sm leading-relaxed text-muted-foreground"
            >
              {mfaChallenge
                ? 'Privileged Admin sessions require 6-digit TOTP authenticator verification.'
                : isRegister
                  ? spec.registerSubtitle
                  : spec.loginSubtitle}
            </motion.p>
          </div>

          {/* Already Signed-In Quick Resume Banner */}
          {existingSession && !mfaChallenge && (
            <motion.div
              {...enterProps(2.2)}
              className="rounded-xl border border-emerald-300/70 bg-emerald-50/80 p-3.5 text-xs text-emerald-950 space-y-2.5"
            >
              <div className="flex items-center gap-2 font-medium">
                <CheckCircle2 className="size-4 shrink-0 text-emerald-700" aria-hidden />
                <span className="truncate">
                  Active session: <strong>{existingSession.displayName}</strong> ({existingSession.email})
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  className="h-8 gap-1.5 text-xs"
                  onClick={() => router.push(spec.successRedirect)}
                >
                  <span>Open Dashboard</span>
                  <ArrowRight className="size-3.5" aria-hidden />
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-8 text-xs text-emerald-900 hover:bg-emerald-100"
                  onClick={async () => {
                    try {
                      await authApi.logout();
                    } catch {
                      // ignore
                    }
                    clearAuthGuardCache();
                    setExistingSession(null);
                  }}
                >
                  Sign out &amp; switch
                </Button>
              </div>
            </motion.div>
          )}

          {/* Mode Switcher (User & Advocate only — NEVER Admin) */}
          {spec.allowRegister && !mfaChallenge && (
            <motion.div
              {...enterProps(2.5)}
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
                    ? 'bg-card text-foreground shadow-sm'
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
                    ? 'bg-card text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {portal === 'advocate' ? 'Apply' : 'Create Account'}
              </button>
            </motion.div>
          )}

          {/* Primary One-Click Google OAuth Button (User & Advocate only — NEVER Admin) */}
          {spec.allowGoogle && !mfaChallenge && (
            <motion.div {...enterProps(3)} className="space-y-4">
              <Button
                type="button"
                variant="default"
                size="lg"
                disabled={redirectingGoogle}
                onClick={handleGoogleContinue}
                className="w-full gap-2.5"
              >
                {redirectingGoogle ? (
                  <Loader2 aria-hidden className="size-4 animate-spin" />
                ) : (
                  <GoogleIcon className="size-4" />
                )}
                <span>
                  {redirectingGoogle ? 'Redirecting to Google…' : 'Continue with Google'}
                </span>
              </Button>
              <span role="status" className="sr-only">
                {redirectingGoogle ? 'Redirecting to Google' : ''}
              </span>

              <div className="flex w-full items-center justify-center">
                <div className="h-px w-full bg-border" />
                <span className="px-2.5 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                  or email
                </span>
                <div className="h-px w-full bg-border" />
              </div>
            </motion.div>
          )}

          {/* Email / Password / MFA Form */}
          <motion.form
            {...enterProps(3.5)}
            className="space-y-3"
            onSubmit={handleSubmit}
            noValidate
          >
            {mfaChallenge ? (
              <>
                {mfaChallenge.enrollmentRequired && mfaChallenge.totpSecret && (
                  <div className="space-y-3 rounded-xl border border-border bg-card p-4 text-xs">
                    <p className="font-semibold text-foreground">
                      1. Scan this QR code in Google Authenticator or Authy:
                    </p>
                    {mfaChallenge.qrCodeDataUrl && (
                      <div className="flex justify-center rounded-xl border border-border bg-white p-3">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={mfaChallenge.qrCodeDataUrl}
                          alt="Scan QR code with authenticator app"
                          className="size-44 rounded-md"
                        />
                      </div>
                    )}
                    <p className="text-[11px] text-muted-foreground">
                      Or enter this Base32 setup key manually:
                    </p>
                    <div className="flex items-center justify-between gap-2 rounded-lg bg-muted/70 px-3 py-2 font-mono text-[12px] tracking-wider break-all">
                      <span>{mfaChallenge.totpSecret}</span>
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(mfaChallenge.totpSecret || '');
                          setStatusMessage({ type: 'info', text: 'Copied MFA setup key.' });
                        }}
                        className="shrink-0 p-1 text-muted-foreground hover:text-foreground"
                        aria-label="Copy MFA secret key"
                      >
                        <Copy className="size-3.5" />
                      </button>
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      Account: <code>{email}</code> · TOTP (30s, 6 digits)
                    </p>
                  </div>
                )}

                <div className="space-y-1">
                  <label
                    htmlFor="login03-mfa-step"
                    className="block text-xs font-medium text-foreground"
                  >
                    6-digit authenticator code
                  </label>
                  <div className="relative">
                    <Input
                      id="login03-mfa-step"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      placeholder="000000"
                      value={mfaCode}
                      onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      className="peer bg-card ps-9 font-mono tracking-[0.25em]"
                      required
                    />
                    <div className="pointer-events-none absolute inset-y-0 start-0 flex items-center justify-center ps-3 text-muted-foreground">
                      <KeyRound className="size-4" aria-hidden />
                    </div>
                  </div>
                </div>
              </>
            ) : (
              <>
                {isRegister && (
                  <div className="space-y-1">
                    <label
                      htmlFor="login03-fullname"
                      className="block text-xs font-medium text-foreground"
                    >
                      {portal === 'advocate' ? 'Full legal name' : 'Full name'}
                    </label>
                    <div className="relative">
                      <Input
                        id="login03-fullname"
                        name="fullName"
                        type="text"
                        autoComplete="name"
                        placeholder={portal === 'advocate' ? 'Adv. Full Name' : 'Your full name'}
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        className="peer bg-card ps-9"
                        required
                      />
                      <div className="pointer-events-none absolute inset-y-0 start-0 flex items-center justify-center ps-3 text-muted-foreground">
                        <User className="size-4" aria-hidden />
                      </div>
                    </div>
                  </div>
                )}

                {isRegister && portal === 'advocate' && (
                  <div className="space-y-1">
                    <label
                      htmlFor="login03-city"
                      className="block text-xs font-medium text-foreground"
                    >
                      Practice city (optional)
                    </label>
                    <div className="relative">
                      <Input
                        id="login03-city"
                        name="officeCity"
                        type="text"
                        placeholder="e.g. New Delhi, Bengaluru, Mumbai"
                        value={officeCity}
                        onChange={(e) => setOfficeCity(e.target.value)}
                        className="peer bg-card ps-9"
                      />
                      <div className="pointer-events-none absolute inset-y-0 start-0 flex items-center justify-center ps-3 text-muted-foreground">
                        <MapPin className="size-4" aria-hidden />
                      </div>
                    </div>
                  </div>
                )}

                <div className="space-y-1">
                  <label
                    htmlFor="login03-email"
                    className="block text-xs font-medium text-foreground"
                  >
                    Email address
                  </label>
                  <div className="relative">
                    <Input
                      id="login03-email"
                      name="email"
                      type="email"
                      autoComplete="email"
                      placeholder="your.email@example.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="peer bg-card ps-9"
                      required
                    />
                    <div className="pointer-events-none absolute inset-y-0 start-0 flex items-center justify-center ps-3 text-muted-foreground">
                      <AtSign className="size-4" aria-hidden />
                    </div>
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="login03-password"
                      className="block text-xs font-medium text-foreground"
                    >
                      Password
                    </label>
                    {!isRegister && portal !== 'admin' && (
                      <Link
                        href="/auth/forgot-password"
                        className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                      >
                        Forgot password?
                      </Link>
                    )}
                  </div>
                  <div className="relative">
                    <Input
                      id="login03-password"
                      name="password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete={isRegister ? 'new-password' : 'current-password'}
                      placeholder="••••••••••••"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="peer bg-card pe-10 ps-9"
                      required
                    />
                    <div className="pointer-events-none absolute inset-y-0 start-0 flex items-center justify-center ps-3 text-muted-foreground">
                      <Lock className="size-4" aria-hidden />
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute inset-y-0 end-0 flex items-center justify-center pe-3 text-muted-foreground hover:text-foreground"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? (
                        <EyeOff className="size-4" aria-hidden />
                      ) : (
                        <Eye className="size-4" aria-hidden />
                      )}
                    </button>
                  </div>
                  {isRegister && password.length > 0 && (
                    <div className="flex items-center gap-2 pt-1">
                      <div className="flex flex-1 gap-1">
                        {[0, 1, 2].map((idx) => {
                          const score =
                            (password.length >= 8 ? 1 : 0) +
                            (/[A-Z]/.test(password) && /[a-z]/.test(password) ? 1 : 0) +
                            (/[\d\W]/.test(password) && password.length >= 10 ? 1 : 0);
                          const active = idx < score;
                          return (
                            <span
                              key={idx}
                              className={cn(
                                'h-1 flex-1 rounded-full transition-colors',
                                !active
                                  ? 'bg-border'
                                  : score === 1
                                    ? 'bg-rose-500'
                                    : score === 2
                                      ? 'bg-amber-500'
                                      : 'bg-emerald-600',
                              )}
                            />
                          );
                        })}
                      </div>
                      <span className="text-[11px] text-muted-foreground">
                        {password.length < 8
                          ? 'Min 8 chars'
                          : /[A-Z]/.test(password) && /[\d\W]/.test(password) && password.length >= 10
                            ? 'Strong'
                            : 'Fair'}
                      </span>
                    </div>
                  )}
                </div>

                {spec.requireMfa && (
                  <div className="space-y-1">
                    <label
                      htmlFor="login03-mfa"
                      className="block text-xs font-medium text-foreground"
                    >
                      Authenticator code (optional on first setup)
                    </label>
                    <div className="relative">
                      <Input
                        id="login03-mfa"
                        name="mfaCode"
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        placeholder="000000"
                        value={mfaCode}
                        onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        className="peer bg-card ps-9 font-mono tracking-[0.25em]"
                      />
                      <div className="pointer-events-none absolute inset-y-0 start-0 flex items-center justify-center ps-3 text-muted-foreground">
                        <KeyRound className="size-4" aria-hidden />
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
                            : 'border-border bg-card text-muted-foreground hover:text-foreground',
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
                            : 'border-border bg-card text-muted-foreground hover:text-foreground',
                        )}
                      >
                        हिन्दी (Hindi)
                      </button>
                    </div>
                  </div>
                )}

                {isRegister && (
                  <label className="flex cursor-pointer items-start gap-2.5 pt-1 text-xs text-muted-foreground">
                    <input
                      type="checkbox"
                      checked={termsAccepted}
                      onChange={(e) => setTermsAccepted(e.target.checked)}
                      className="mt-0.5 size-4 rounded border-input accent-[#111111]"
                    />
                    <span className="leading-relaxed">
                      I agree to the{' '}
                      <Link
                        href="/legal/terms"
                        className="text-foreground underline-offset-4 hover:underline"
                      >
                        terms
                      </Link>{' '}
                      and{' '}
                      <Link
                        href="/legal/privacy"
                        className="text-foreground underline-offset-4 hover:underline"
                      >
                        privacy policy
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

            <Button
              type="submit"
              variant={spec.allowGoogle && !mfaChallenge ? 'outline' : 'default'}
              size="lg"
              disabled={submitting}
              className={cn(
                'mt-1 w-full gap-2',
                spec.allowGoogle && !mfaChallenge && 'border-foreground/20 bg-card hover:bg-muted/70',
              )}
            >
              {submitting && <Loader2 aria-hidden className="size-4 animate-spin" />}
              <span>
                {submitting
                  ? 'Authenticating…'
                  : mfaChallenge
                    ? 'Verify MFA & Sign In'
                    : isRegister
                      ? spec.registerCta
                      : spec.loginCta}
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
          </motion.form>

          {/* Portal Cross-Link ONLY between Advocate <-> Admin (strictly separated from User!) */}
          {!mfaChallenge && portal !== 'user' && (
            <motion.div
              {...enterProps(4)}
              className="flex items-center justify-center gap-3 border-t border-border pt-3.5 text-xs text-muted-foreground"
            >
              {portal !== 'advocate' && (
                <Link
                  href="/advocate/login"
                  className="text-foreground underline-offset-4 hover:underline"
                >
                  Advocate Login
                </Link>
              )}
              {portal !== 'admin' && (
                <Link
                  href="/admin/login"
                  className="text-foreground underline-offset-4 hover:underline"
                >
                  Admin Login
                </Link>
              )}
            </motion.div>
          )}

          {!isRegister && !mfaChallenge && (
            <motion.p
              {...enterProps(4.5)}
              className="text-xs leading-relaxed text-muted-foreground"
            >
              By continuing, you agree to the{' '}
              <Link
                href="/legal/terms"
                className="text-foreground underline-offset-4 hover:underline"
              >
                terms
              </Link>
              ,{' '}
              <Link
                href="/legal/privacy"
                className="text-foreground underline-offset-4 hover:underline"
              >
                privacy policy
              </Link>
              , and{' '}
              <Link
                href="/legal/ai-disclaimer"
                className="text-foreground underline-offset-4 hover:underline"
              >
                AI disclaimer
              </Link>
              .
            </motion.p>
          )}
        </div>
      </div>
    </section>
  );
}

export default Login03;
