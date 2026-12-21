import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

interface SimplePageShellProps {
  eyebrow: string;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}

export function SimplePageShell({ eyebrow, title, subtitle, children }: SimplePageShellProps) {
  return (
    <div className="min-h-screen bg-[#f7f7f5] text-[#111111]">
      <header className="border-b border-[#e5e5e0] bg-[#f7f7f5]/90 backdrop-blur-sm">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-5 py-4 sm:px-8">
          <Link href="/" className="hero-brand !mr-0">
            <svg width="16" height="18" viewBox="0 0 16 18" fill="currentColor" aria-hidden="true">
              <path d="M1.5 1.5h3.2v15H1.5zM6.5 9c2.7-1 4.6-3.7 5.7-7.5h2.6c-1 4.2-2.8 6.8-5.4 7.5 2.6.7 4.4 3.3 5.4 7.5h-2.6c-1.1-3.8-3-6.5-5.7-7.5z" />
            </svg>
            <span>Inquire-X</span>
          </Link>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#52524e] hover:text-[#111111]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back to Home</span>
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-5 py-12 sm:px-8 sm:py-16">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#7b7b7b]">
          {eyebrow}
        </p>
        <h1 className="mt-3 text-3xl sm:text-4xl font-medium tracking-[-0.03em] text-[#111111]">
          {title}
        </h1>
        {subtitle && (
          <p className="mt-3 max-w-2xl text-sm sm:text-base text-[#666662] leading-relaxed">
            {subtitle}
          </p>
        )}
        <div className="mt-8">{children}</div>
      </main>
    </div>
  );
}
