import type { MetadataRoute } from 'next';
import { getArticles, getTags, lastChanged, tagSlug } from '@/lib/articles';
import { getTrackers } from '@/lib/trackers';
import { categories, legalNav, site } from '@/lib/site';

export const dynamic = 'force-static';

const newestOf = (dates: string[]) =>
  dates.sort((a, b) => Date.parse(b) - Date.parse(a))[0];

/**
 * Canonical, indexable URLs only, each with a last-modified date that is
 * true of that page: an article's own revision date, a section's newest
 * article, a tracker's latest observation. The standing pages carry no date
 * rather than a borrowed one.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const articles = await getArticles();
  const tags = await getTags();
  const trackers = await getTrackers();
  const newestArticle = articles[0]?.pubDate;
  const newestTracker = newestOf(trackers.map((t) => t.series[t.series.length - 1].date));
  const home = newestOf([newestArticle, newestTracker].filter((d): d is string => !!d));

  return [
    { url: `${site.url}/`, lastModified: home, changeFrequency: 'daily', priority: 1 },
    { url: `${site.url}/archive/`, lastModified: newestArticle, changeFrequency: 'weekly', priority: 0.5 },
    ...(trackers.length
      ? [
          {
            url: `${site.url}/trackers/`,
            lastModified: newestTracker,
            changeFrequency: 'daily' as const,
            priority: 0.7,
          },
        ]
      : []),
    ...trackers.map((t) => ({
      url: `${site.url}/trackers/${t.slug}/`,
      lastModified: t.series[t.series.length - 1].date,
      changeFrequency: 'weekly' as const,
      priority: 0.7,
    })),
    ...categories.map((c) => ({
      url: `${site.url}/${c.slug}/`,
      lastModified: articles.find((a) => a.category === c.slug)?.pubDate,
      changeFrequency: 'weekly' as const,
      priority: 0.8,
    })),
    ...articles.map((a) => ({
      url: `${site.url}/${a.slug}/`,
      lastModified: newestOf([
        lastChanged(a),
        ...a.updateNotes.map((n) => n.date),
      ]),
      changeFrequency: a.format === 'analysis' ? ('monthly' as const) : ('weekly' as const),
      priority: a.format === 'analysis' ? 0.7 : 0.8,
    })),
    ...tags.map((t) => ({
      url: `${site.url}/tag/${t.slug}/`,
      lastModified: articles.find((a) => a.tags.some((x) => tagSlug(x) === t.slug))?.pubDate,
      changeFrequency: 'weekly' as const,
      priority: 0.4,
    })),
    ...legalNav.map((l) => ({
      url: `${site.url}${l.href}/`,
      changeFrequency: 'yearly' as const,
      priority: 0.3,
    })),
  ];
}
