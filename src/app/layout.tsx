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
  // No canonical here. Set at the root it is inherited by every page that
  // forgets its own, which pointed the 404 page at the home page. Each page
  // declares its canonical through `pageMetadata`.
  alternates: {
    types: { 'application/rss+xml': `${site.url}/feed.xml` },
  },
  openGraph: {
    type: 'website',
    siteName: site.name,
    locale: site.locale,
    // No `url`: inherited, it would give every page the home page's og:url.
    images: [{ url: site.ogImage, width: 1200, height: 630, alt: site.name }],
  },
  twitter: { card: 'summary_large_image', site: '@AICapitalWire' },
  // Pages that carry no image of their own inherit this one. Without it a
  // shared link renders as a bare URL, and the same card is what several AI
  // search surfaces show beside a citation.
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true, 'max-image-preview': 'large', 'max-snippet': -1 },
  },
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
        {/*
          Consent Mode v2 defaults. Google has required a certified CMP for ad
          traffic in the EEA and the UK since January 2024, and the CMP is what
          calls `gtag('consent', 'update', ...)` once the reader answers. This
          only sets the starting position: nothing is stored until they do.
          It has to run before the ad script, hence `beforeInteractive`.
          `wait_for_update` gives the banner time to load before any tag
          decides it was never going to hear back.
        */}
        {adsenseId && (
          <Script id="consent-default" strategy="beforeInteractive">
            {`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}` +
              `gtag('consent','default',{ad_storage:'denied',ad_user_data:'denied',` +
              `ad_personalization:'denied',analytics_storage:'denied',wait_for_update:500});`}
          </Script>
        )}
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-brand-md focus:bg-ink focus:px-4 focus:py-3 focus:font-semibold focus:text-paper"
        >
          Skip to content
        </a>
        <Header />
        <main id="main" tabIndex={-1} className="flex-1 focus:outline-none">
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
                // Google reads `logo` to decide what mark to put beside the
                // publisher name. It has to be a raster URL it can fetch, so
                // the inline SVG in the masthead is no use to it.
                logo: {
                  '@type': 'ImageObject',
                  '@id': `${site.url}/#logo`,
                  url: `${site.url}${site.logo}`,
                  contentUrl: `${site.url}${site.logo}`,
                  width: 512,
                  height: 512,
                  caption: site.name,
                },
                image: { '@id': `${site.url}/#logo` },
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
