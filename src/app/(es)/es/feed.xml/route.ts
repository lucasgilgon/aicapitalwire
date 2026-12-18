import { getArticulos } from '@/lib/articles';
import { edicion, seccionMap } from '@/lib/es';
import { author, site } from '@/lib/site';

export const dynamic = 'force-static';

const escape = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The Spanish edition's RSS, at /es/feed.xml. */
export async function GET() {
  const articulos = (await getArticulos()).slice(0, 30);
  const updated = articulos[0]?.pubDate ?? new Date().toISOString();

  const items = articulos
    .map((a) => {
      const url = `${site.url}/es/${a.slug}/`;
      return `    <item>
      <title>${escape(a.title)}</title>
      <link>${url}</link>
      <guid isPermaLink="true">${url}</guid>
      <description>${escape(a.description)}</description>
      <pubDate>${new Date(a.pubDate).toUTCString()}</pubDate>
      <dc:creator>${escape(a.author || author.name)}</dc:creator>
      <category>${escape(seccionMap[a.category]?.name ?? '')}</category>
    </item>`;
    })
    .join('\n');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${escape(`${site.name} en español`)}</title>
    <link>${site.url}/es/</link>
    <description>${escape(edicion.description)}</description>
    <language>${edicion.language}</language>
    <lastBuildDate>${new Date(updated).toUTCString()}</lastBuildDate>
    <atom:link href="${site.url}/es/feed.xml" rel="self" type="application/rss+xml"/>
${items}
  </channel>
</rss>`;

  return new Response(xml, { headers: { 'content-type': 'application/rss+xml; charset=utf-8' } });
}
