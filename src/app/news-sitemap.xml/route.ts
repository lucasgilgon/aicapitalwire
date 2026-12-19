import { getArticles, getArticulos } from '@/lib/articles';
import { edicion } from '@/lib/es';
import { site } from '@/lib/site';

// Built with each deploy, and every published article is a deploy (merging the PR).
export const dynamic = 'force-static';

/** Google News reads only the last two days; older pieces stay in /sitemap.xml. */
const WINDOW_MS = 48 * 3600 * 1000;

const escape = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

/**
 * The Google News sitemap: news pieces of both editions published in the 48
 * hours before the build. Evergreen guides are not news and are left out; the
 * Spanish edition joins once it is indexed (the rule its pages follow).
 */
export async function GET() {
  const since = Date.now() - WINDOW_MS;
  const recent = <T extends { type: string; pubDate: string }>(list: T[]) =>
    list.filter((a) => a.type === 'news' && Date.parse(a.pubDate) >= since);

  const en = recent(await getArticles()).map((a) => ({ ...a, url: `${site.url}/${a.slug}/`, lang: site.language }));
  const articulos = await getArticulos();
  const es =
    articulos.length >= edicion.minimoParaIndexar
      ? recent(articulos).map((a) => ({ ...a, url: `${edicion.url}/${a.slug}/`, lang: edicion.language }))
      : [];

  const urls = [...en, ...es]
    .sort((a, b) => Date.parse(b.pubDate) - Date.parse(a.pubDate))
    .slice(0, 1000)
    .map(
      (a) => `  <url>
    <loc>${a.url}</loc>
    <news:news>
      <news:publication>
        <news:name>${escape(site.name)}</news:name>
        <news:language>${a.lang}</news:language>
      </news:publication>
      <news:publication_date>${new Date(a.pubDate).toISOString()}</news:publication_date>
      <news:title>${escape(a.title)}</news:title>
    </news:news>
  </url>`,
    )
    .join('\n');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">
${urls}
</urlset>`;

  return new Response(xml, {
    headers: { 'content-type': 'application/xml; charset=utf-8' },
  });
}
