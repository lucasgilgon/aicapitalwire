import type { MetadataRoute } from 'next';
import { getArticles, getTags } from '@/lib/articles';
import { getTrackers } from '@/lib/trackers';
import { categories, legalNav, site } from '@/lib/site';

export const dynamic = 'force-static';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const articles = await getArticles();
  const tags = await getTags();
  const trackers = await getTrackers();
  const newest = articles[0]?.pubDate ?? new Date().toISOString();

  return [
    { url: `${site.url}/`, lastModified: newest, changeFrequency: 'daily', priority: 1 },
    { url: `${site.url}/archive/`, lastModified: newest, changeFrequency: 'daily', priority: 0.5 },
    ...(trackers.length
      ? [
          {
            url: `${site.url}/trackers/`,
            lastModified: trackers[0].updated,
            changeFrequency: 'weekly' as const,
            priority: 0.8,
          },
        ]
      : []),
    ...trackers.map((t) => ({
      url: `${site.url}/trackers/${t.slug}/`,
      lastModified: t.updated,
      changeFrequency: 'weekly' as const,
      priority: 0.8,
    })),
    ...categories.map((c) => ({
      url: `${site.url}/${c.slug}/`,
      lastModified: newest,
      changeFrequency: 'daily' as const,
      priority: 0.8,
    })),
    ...articles.map((a) => ({
      url: `${site.url}/${a.slug}/`,
      lastModified: a.updatedDate ?? a.pubDate,
      changeFrequency: a.type === 'evergreen' ? ('monthly' as const) : ('weekly' as const),
      priority: a.type === 'evergreen' ? 0.9 : 0.7,
    })),
    ...tags.map((t) => ({
      url: `${site.url}/tag/${t.slug}/`,
      lastModified: newest,
      changeFrequency: 'weekly' as const,
      priority: 0.4,
    })),
    ...legalNav.map((l) => ({
      url: `${site.url}${l.href}/`,
      lastModified: newest,
      changeFrequency: 'yearly' as const,
      priority: 0.3,
    })),
  ];
}
