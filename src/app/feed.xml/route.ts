import { getArticles } from '@/lib/articles';
import { author, categoryMap, site } from '@/lib/site';

export const dynamic = 'force-static';

const escape = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export async function GET() {
  const articles = (await getArticles()).slice(0, 30);
  const updated = articles[0]?.pubDate ?? new Date().toISOString();

  const items = articles
    .map((a) => {
      const url = `${site.url}/${a.slug}/`;
      return `    <item>
      <title>${escape(a.title)}</title>
      <link>${url}</link>
      <guid isPermaLink="true">${url}</guid>
      <description>${escape(a.description)}</description>
      <pubDate>${new Date(a.pubDate).toUTCString()}</pubDate>
      <dc:creator>${escape(a.author || author.name)}</dc:creator>
      <category>${escape(categoryMap[a.category]?.name ?? '')}</category>
    </item>`;
    })
    .join('\n');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${escape(site.name)}</title>
    <link>${site.url}/</link>
    <description>${escape(site.description)}</description>
    <language>${site.language}</language>
    <lastBuildDate>${new Date(updated).toUTCString()}</lastBuildDate>
    <atom:link href="${site.url}/feed.xml" rel="self" type="application/rss+xml"/>
${items}
  </channel>
</rss>`;

  return new Response(xml, {
    headers: { 'content-type': 'application/rss+xml; charset=utf-8' },
  });
}
