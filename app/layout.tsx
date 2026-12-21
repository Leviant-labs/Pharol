import type { Metadata } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import './globals.css';

const geist = Geist({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-geist',
  display: 'swap',
});

const geistMono = Geist_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-geist-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Pharol — Private Metasearch',
  description:
    'Pharol is a high-performance, privacy-focused metasearch engine with keyless multi-source aggregation, unified synthesis, and zero server retention.',
  openGraph: {
    title: 'Pharol — Private Metasearch',
    description:
      'Pharol is a high-performance, privacy-focused metasearch engine with keyless multi-source aggregation, unified synthesis, and zero server retention.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Pharol — Private Metasearch',
    description:
      'Pharol is a high-performance, privacy-focused metasearch engine with keyless multi-source aggregation, unified synthesis, and zero server retention.',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`dark ${geist.variable} ${geistMono.variable}`}
      suppressHydrationWarning
    >
      <head>
        <meta name="color-scheme" content="dark light" />
        <link
          rel="search"
          type="application/opensearchdescription+xml"
          title="Pharol"
          href="/opensearch.xml"
        />
      </head>
      <body
        className="min-h-screen font-sans pharol-canvas text-neutral-900 dark:text-[#eef3f8] antialiased transition-colors duration-150"
        suppressHydrationWarning
      >
        {children}
      </body>
    </html>
  );
}
