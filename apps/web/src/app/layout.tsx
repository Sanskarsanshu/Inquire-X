import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Inquire-X — Understand Your Rights. Make Informed Decisions.',
  description:
    'Bilingual AI-powered Indian legal information assistant, legal document explainer, and personal matter workspace in English and Hindi.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Newsreader:ital,opsz,wght@0,6..72,400;0,6..72,500;0,6..72,600;1,6..72,400;1,6..72,500&family=Noto+Sans+Devanagari:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="font-sans bg-[#f7f7f5] text-[#111111] antialiased">{children}</body>
    </html>
  );
}
