import type { Metadata } from 'next';
import Link from 'next/link';
import { getArticles, getTags } from '@/lib/articles';
import { categoryMap, site } from '@/lib/site';
import { formatDate } from '@/components/ArticleListing';
import JsonLd from '@/components/JsonLd';

export const metadata: Metadata = {
  title: 'Archive',
  description: `Every article published by ${site.name}, newest first.`,
  alternates: { canonical: '/archive/' },
};

export default async function ArchivePage() {
  const articles = await getArticles();
  const tags = await getTags();

  const byYear = new Map<string, typeof articles>();
  for (const article of articles) {
    const year = article.pubDate.slice(0, 4);
    byYear.set(year, [...(byYear.get(year) ?? []), article]);
  }

  return (
    <div className="mx-auto w-full max-w-4xl px-5 py-14">
      <header className="border-b-2 border-rule-strong pb-6">
        <p className="eyebrow">Everything we have published</p>
        <h1 className="t-h2 mt-2">Archive</h1>
        <p className="mt-3 text-lg leading-relaxed text-ink-soft">
          All {articles.length} articles from {site.name}, newest first.
        </p>
      </header>

      {[...byYear.entries()].map(([year, list]) => (
        <section key={year} className="mt-12">
          <h2 className="eyebrow">{year}</h2>
          <ul className="mt-4 divide-y divide-rule border-t border-rule">
            {list.map((article) => (
              <li key={article.slug} className="py-4">
                <Link href={`/${article.slug}`} className="t-h6 headline-link">
                  {article.title}
                </Link>
                <p className="meta mt-1.5">
                  <time dateTime={article.pubDate}>{formatDate(article.pubDate)}</time>
                  {categoryMap[article.category] && ` · ${categoryMap[article.category].name}`}
                  {` · ${article.readingMinutes} min read`}
                </p>
              </li>
            ))}
          </ul>
        </section>
      ))}

      {tags.length > 0 && (
        <section className="mt-14 border-t-2 border-rule-strong pt-6">
          <h2 className="eyebrow">Topics</h2>
          <ul className="mt-4 flex flex-wrap gap-2">
            {tags.map((tag) => (
              <li key={tag.slug}>
                <Link href={`/tag/${tag.slug}`} className="pill">
                  {tag.name} <span className="text-ink-mute">{tag.count}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'CollectionPage',
          name: `${site.name} archive`,
          url: `${site.url}/archive/`,
          isPartOf: { '@id': `${site.url}/#website` },
          hasPart: articles.map((a) => ({
            '@type': 'NewsArticle',
            headline: a.title,
            url: `${site.url}/${a.slug}/`,
            datePublished: a.pubDate,
          })),
        }}
      />
    </div>
  );
}
