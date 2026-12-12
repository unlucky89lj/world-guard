import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import './globals.css';
import { BASE } from '../lib/format.ts';

// Zelf gehost en vooraf geladen; de terugvalletter krijgt dezelfde maten, zodat niets verspringt
const body = localFont({
  src: [
    { path: './fonts/barlow-latin-400-normal.woff2', weight: '400' },
    { path: './fonts/barlow-latin-500-normal.woff2', weight: '500' },
    { path: './fonts/barlow-latin-600-normal.woff2', weight: '600' },
  ],
  variable: '--font-body', display: 'swap', adjustFontFallback: 'Arial',
});
const cond = localFont({
  src: [
    { path: './fonts/barlow-condensed-latin-500-normal.woff2', weight: '500' },
    { path: './fonts/barlow-condensed-latin-600-normal.woff2', weight: '600' },
    { path: './fonts/barlow-condensed-latin-700-normal.woff2', weight: '700' },
  ],
  variable: '--font-cond', display: 'swap', adjustFontFallback: 'Arial',
});

export const metadata: Metadata = {
  metadataBase: new URL(process.env.SITE_URL || 'http://localhost:3000'),
  alternates: { canonical: '/' },
  title: 'Situation Room: live rampen, wereld- en technieuws',
  description: 'Live rampen, wereldnieuws en tech- en AI-nieuws op één scherm.',
  applicationName: 'Situation Room',
  appleWebApp: { capable: true, title: 'Situation Room', statusBarStyle: 'black-translucent' },
  icons: { icon: `${BASE}/icons/icon-192.png`, apple: `${BASE}/icons/apple-touch-icon.png` },
  formatDetection: { telephone: false },
  openGraph: { title: 'Situation Room', description: 'Live rampen, wereldnieuws en tech- en AI-nieuws op één scherm.', type: 'website', locale: 'nl_NL', images: [{ url: `${BASE}/icons/icon-512.png`, width: 512, height: 512 }] },
  twitter: { card: 'summary', title: 'Situation Room', description: 'Live rampen, wereldnieuws en tech- en AI-nieuws op één scherm.' },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: '#08090B',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="nl" className={`${body.variable} ${cond.variable}`}>
      <body>
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify({ '@context': 'https://schema.org', '@type': 'WebSite', name: 'Situation Room', inLanguage: 'nl', description: 'Live rampen, wereldnieuws en tech- en AI-nieuws op één scherm.' }) }} />
        {children}
      </body>
    </html>
  );
}
