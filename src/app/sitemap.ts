import type { MetadataRoute } from 'next';
import { getArticles, getArticulos, getTags } from '@/lib/articles';
import { edicion, secciones } from '@/lib/es';
import { getTrackers } from '@/lib/trackers';
import { getInfra } from '@/lib/infra';
import { categories, legalNav, site } from '@/lib/site';

export const dynamic = 'force-static';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const articles = await getArticles();
  const tags = await getTags();
  const trackers = await getTrackers();
  // The infrastructure tracker is listed once it holds a verified project (never the development fixture).
  const infra = await getInfra();
  const infraListed = infra.proyectos.length > 0 && !infra.sintetico;
  const newest = articles[0]?.pubDate ?? new Date().toISOString();
  // The Spanish edition is listed once it has enough in it to be worth a visit (the same rule its pages use for noindex).
  const articulos = await getArticulos();
  const es = articulos.length >= edicion.minimoParaIndexar;
  const newestEs = articulos[0]?.pubDate ?? newest;

  return [
    { url: `${site.url}/`, lastModified: newest, changeFrequency: 'daily', priority: 1 },
    { url: `${site.url}/archive/`, lastModified: newest, changeFrequency: 'daily', priority: 0.5 },
    { url: `${site.url}/terminal/`, changeFrequency: 'daily', priority: 0.7 },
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
    ...(es
      ? [
          { url: `${site.url}/es/`, lastModified: newestEs, changeFrequency: 'hourly' as const, priority: 1 },
          { url: `${site.url}/es/archivo/`, lastModified: newestEs, changeFrequency: 'daily' as const, priority: 0.5 },
          { url: `${site.url}/es/politica-editorial/`, lastModified: newestEs, changeFrequency: 'yearly' as const, priority: 0.3 },
          ...secciones.map((s) => ({
            url: `${site.url}/es/${s.slug}/`,
            lastModified: newestEs,
            changeFrequency: 'daily' as const,
            priority: 0.8,
          })),
          ...articulos.map((a) => ({
            url: `${site.url}/es/${a.slug}/`,
            lastModified: a.updatedDate ?? a.pubDate,
            changeFrequency: a.type === 'evergreen' ? ('monthly' as const) : ('weekly' as const),
            priority: a.type === 'evergreen' ? 0.9 : 0.7,
          })),
        ]
      : []),
    ...legalNav.map((l) => ({
      url: `${site.url}${l.href}/`,
      lastModified: newest,
      changeFrequency: 'yearly' as const,
      priority: 0.3,
    })),
  ];
}
