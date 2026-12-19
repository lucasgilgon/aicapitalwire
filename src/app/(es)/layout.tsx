import type { Metadata } from 'next';
import Script from 'next/script';
import Cabecera from '@/components/es/Cabecera';
import Pie from '@/components/es/Pie';
import JsonLd from '@/components/JsonLd';
import { getArticulos } from '@/lib/articles';
import { edicion } from '@/lib/es';
import { inter, serif } from '@/lib/fonts';
import { adsenseId, author, site } from '@/lib/site';
import '../globals.css';

/**
 * Root layout of the Spanish edition, /es/. A root layout of its own (see
 * app/(en)/layout.tsx) so that every Spanish page is served as
 * <html lang="es">, which screen readers and search engines read.
 */

export async function generateMetadata(): Promise<Metadata> {
  // An edition with almost nothing in it reads as thin content: it is kept
  // out of search until it has something to show.
  const indexar = (await getArticulos()).length >= edicion.minimoParaIndexar;
  return {
    metadataBase: new URL(site.url),
    title: {
      default: `${site.name} en español — ${edicion.tagline}`,
      template: `%s — ${site.name}`,
    },
    description: edicion.description,
    applicationName: site.name,
    authors: [{ name: author.name, url: author.linkedin }],
    publisher: site.name,
    alternates: {
      canonical: '/es/',
      types: { 'application/rss+xml': `${site.url}/es/feed.xml` },
    },
    openGraph: {
      type: 'website',
      siteName: site.name,
      locale: edicion.locale,
      url: `${site.url}/es/`,
      images: [{ url: site.ogImage, width: 1200, height: 630, alt: site.name }],
    },
    twitter: { card: 'summary_large_image', site: '@AICapitalWire' },
    robots: indexar
      ? {
          index: true,
          follow: true,
          googleBot: { index: true, follow: true, 'max-image-preview': 'large', 'max-snippet': -1 },
        }
      : { index: false, follow: true },
  };
}

export default function RootLayoutEs({ children }: { children: React.ReactNode }) {
  return (
    <html lang={edicion.language} className={`${serif.variable} ${inter.variable} h-full antialiased`}>
      <head>
        <meta name="theme-color" content="#fbf9f5" />
        {adsenseId && <meta name="google-adsense-account" content={adsenseId} />}
      </head>
      <body className="flex min-h-full flex-col">
        {/* Consent Mode v2 defaults, as in the English layout: nothing is stored until the reader answers. */}
        {adsenseId && (
          <Script id="consent-default" strategy="beforeInteractive">
            {`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}` +
              `gtag('consent','default',{ad_storage:'denied',ad_user_data:'denied',` +
              `ad_personalization:'denied',analytics_storage:'denied',wait_for_update:500});`}
          </Script>
        )}
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:m-2 focus:rounded-brand-md focus:bg-ink focus:px-3 focus:py-2 focus:font-semibold focus:text-paper"
        >
          Saltar al contenido
        </a>
        <Cabecera />
        <main id="main" className="flex-1">
          {children}
        </main>
        <Pie />

        <JsonLd
          data={{
            '@context': 'https://schema.org',
            '@graph': [
              {
                '@type': 'NewsMediaOrganization',
                '@id': `${site.url}/#organization`,
                name: site.name,
                url: site.url,
                email: site.email,
                foundingDate: '2026-03',
                founder: { '@id': `${site.url}/#author` },
                sameAs: [author.twitter, author.linkedin],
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
                url: `${site.url}/about/`,
                sameAs: [author.linkedin, author.twitter],
              },
              {
                '@type': 'WebSite',
                '@id': `${site.url}/es/#website`,
                name: `${site.name} en español`,
                url: `${site.url}/es/`,
                description: edicion.description,
                publisher: { '@id': `${site.url}/#organization` },
                inLanguage: edicion.language,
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
