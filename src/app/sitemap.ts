import type { MetadataRoute } from 'next';
import { getArticles, getArticulos, getTags, lastChanged, tagSlug } from '@/lib/articles';
import { edicion, secciones } from '@/lib/es';
import { getTrackers } from '@/lib/trackers';
import { getInfra } from '@/lib/infra';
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
  // The infrastructure tracker is listed once it holds a verified project (never the development fixture).
  const infra = await getInfra();
  const infraListed = infra.proyectos.length > 0 && !infra.sintetico;
  // The Spanish edition is listed once it has enough in it to be worth a visit (the same rule its pages use for noindex).
  const articulos = await getArticulos();
  const es = articulos.length >= edicion.minimoParaIndexar;
  const newestEs = articulos[0]?.pubDate;

  return [
    { url: `${site.url}/`, lastModified: home, changeFrequency: 'daily', priority: 1 },
    { url: `${site.url}/archive/`, lastModified: newestArticle, changeFrequency: 'weekly', priority: 0.5 },
    { url: `${site.url}/terminal/`, changeFrequency: 'daily', priority: 0.7 },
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
    ...(infraListed
      ? [
          {
            url: `${site.url}/ai-infrastructure/`,
            ...(infra.actualizado ? { lastModified: infra.actualizado } : {}),
            changeFrequency: 'weekly' as const,
            priority: 0.8,
          },
          {
            url: `${site.url}/es/infraestructura-ia/`,
            ...(infra.actualizado ? { lastModified: infra.actualizado } : {}),
            changeFrequency: 'weekly' as const,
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
    ...(es
      ? [
          { url: `${site.url}/es/`, lastModified: newestEs, changeFrequency: 'hourly' as const, priority: 1 },
          { url: `${site.url}/es/archivo/`, lastModified: newestEs, changeFrequency: 'daily' as const, priority: 0.5 },
          { url: `${site.url}/es/politica-editorial/`, changeFrequency: 'yearly' as const, priority: 0.3 },
          ...secciones.map((s) => ({
            url: `${site.url}/es/${s.slug}/`,
            lastModified: articulos.find((a) => a.category === s.slug)?.pubDate,
            changeFrequency: 'daily' as const,
            priority: 0.8,
          })),
          ...articulos.map((a) => ({
            url: `${site.url}/es/${a.slug}/`,
            lastModified: newestOf([lastChanged(a), ...a.updateNotes.map((n) => n.date)]),
            changeFrequency: a.type === 'evergreen' ? ('monthly' as const) : ('weekly' as const),
            priority: a.type === 'evergreen' ? 0.9 : 0.7,
          })),
        ]
      : []),
    ...legalNav.map((l) => ({
      url: `${site.url}${l.href}/`,
      changeFrequency: 'yearly' as const,
      priority: 0.3,
    })),
  ];
}
