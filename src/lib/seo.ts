import type { Metadata } from 'next';
import { site } from './site';

/**
 * Per-page metadata with the shared fields filled in.
 *
 * Next.js merges metadata shallowly: a page that sets `openGraph` at all
 * replaces the layout's `openGraph` wholesale, image and URL included. Left to
 * each page, that silently dropped the preview image from every section page
 * and gave the About page the home page's `og:url`. Building every page's
 * metadata here makes the complete set the default rather than something each
 * page has to remember.
 */
export function pageMetadata({
  title,
  description,
  path,
  type = 'website',
  image,
  imageAlt,
  article,
  languages,
  noindex = false,
}: {
  title?: string;
  description: string;
  /** Site-relative path with trailing slash, e.g. `/about/`. */
  path: string;
  type?: 'website' | 'article';
  image?: string;
  imageAlt?: string;
  article?: {
    publishedTime: string;
    modifiedTime: string;
    authors: string[];
    section?: string;
    tags?: string[];
  };
  /** The same page in each edition, for hreflang: e.g. `{ en: '/', es: '/es/' }`. */
  languages?: Record<string, string>;
  noindex?: boolean;
}): Metadata {
  const url = `${site.url}${path}`;
  const images = [
    image
      ? { url: image, width: 1200, height: 630, alt: imageAlt ?? title ?? site.name }
      : { url: site.ogImage, width: 1200, height: 630, alt: site.name },
  ];

  return {
    // The layout appends " — AI Capital Wire". On a headline that already
    // fills a results line, the suffix only pushes the words that matter past
    // the cut, so long titles stand alone.
    ...(title ? { title: title.length > 55 ? { absolute: title } : title } : {}),
    description,
    // `alternates` is replaced wholesale too, so the feed link is restated.
    alternates: {
      canonical: path,
      ...(languages ? { languages } : {}),
      types: { 'application/rss+xml': `${site.url}/feed.xml` },
    },
    openGraph: {
      type,
      siteName: site.name,
      locale: site.locale,
      url,
      title: title ?? `${site.name} — ${site.tagline}`,
      description,
      images,
      ...(article ?? {}),
    },
    twitter: {
      card: 'summary_large_image',
      site: '@AICapitalWire',
      title: title ?? site.name,
      description,
      images: images.map((i) => i.url),
    },
    ...(noindex ? { robots: { index: false, follow: true } } : {}),
  };
}
