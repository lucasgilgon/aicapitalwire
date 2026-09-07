import type { Metadata } from 'next';
import Script from 'next/script';
import { Inter, Source_Serif_4 } from 'next/font/google';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import JsonLd from '@/components/JsonLd';
import { adsenseId, author, site } from '@/lib/site';
import './globals.css';

// Serif sets the journalism, sans sets the furniture — kickers, bylines,
// datelines, navigation. A single geometric sans doing both is what makes a
// publication read as a product page.
const serif = Source_Serif_4({
  variable: '--font-serif',
  subsets: ['latin'],
  display: 'swap',
  style: ['normal', 'italic'],
});

const inter = Inter({ variable: '--font-inter', subsets: ['latin'], display: 'swap' });

export const metadata: Metadata = {
  metadataBase: new URL(site.url),
  title: {
    default: `${site.name} — ${site.tagline}`,
    template: `%s — ${site.name}`,
  },
  description: site.description,
  applicationName: site.name,
  authors: [{ name: author.name, url: author.linkedin }],
  publisher: site.name,
  alternates: {
    canonical: '/',
    types: { 'application/rss+xml': `${site.url}/feed.xml` },
  },
  openGraph: {
    type: 'website',
    siteName: site.name,
    locale: site.locale,
    url: site.url,
  },
  twitter: { card: 'summary_large_image', site: '@AICapitalWire' },
  robots: { index: true, follow: true },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang={site.language}
      className={`${serif.variable} ${inter.variable} h-full antialiased`}
    >
      <head>
        <meta name="theme-color" content="#fbf9f5" />
        {adsenseId && <meta name="google-adsense-account" content={adsenseId} />}
      </head>
      <body className="flex min-h-full flex-col">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:m-2 focus:rounded-brand-md focus:bg-ink focus:px-3 focus:py-2 focus:font-semibold focus:text-paper"
        >
          Skip to content
        </a>
        <Header />
        <main id="main" className="flex-1">
          {children}
        </main>
        <Footer />

        <JsonLd
          data={{
            '@context': 'https://schema.org',
            '@graph': [
              {
                '@type': 'NewsMediaOrganization',
                '@id': `${site.url}/#organization`,
                name: site.name,
                url: site.url,
                description: site.description,
                email: site.email,
                foundingDate: '2026-03',
                founder: { '@id': `${site.url}/#author` },
                sameAs: [author.twitter, author.linkedin],
              },
              {
                '@type': 'Person',
                '@id': `${site.url}/#author`,
                name: author.name,
                jobTitle: author.role,
                description: author.bio,
                url: `${site.url}/about/`,
                sameAs: [author.linkedin, author.twitter],
              },
              {
                '@type': 'WebSite',
                '@id': `${site.url}/#website`,
                name: site.name,
                url: site.url,
                publisher: { '@id': `${site.url}/#organization` },
                inLanguage: site.language,
              },
            ],
          }}
        />

        {adsenseId && (
          <Script
            id="adsense"
            async
            strategy="afterInteractive"
            crossOrigin="anonymous"
            src={`https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${adsenseId}`}
          />
        )}
      </body>
    </html>
  );
}
