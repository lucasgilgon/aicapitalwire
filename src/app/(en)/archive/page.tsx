import type { Metadata } from 'next';
import Link from 'next/link';
import { getArticles, getTags } from '@/lib/articles';
import { categoryMap, site } from '@/lib/site';
import { formatDate, plural } from '@/lib/format';
import { pageMetadata } from '@/lib/seo';
import { FormatLabel } from '@/components/ArticleListing';
import JsonLd from '@/components/JsonLd';

export const metadata: Metadata = pageMetadata({
  title: 'Archive',
  description: `Every article published by ${site.name}, newest first, with topics.`,
  path: '/archive/',
});

const monthName = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });

/**
 * Everything, by month. Grouping by month rather than by year makes the
 * rhythm of publication visible — including the gaps, which a reader is
 * entitled to see.
 */
export default async function ArchivePage() {
  const articles = await getArticles();
  const tags = await getTags();

  const byMonth = new Map<string, typeof articles>();
  for (const article of articles) {
    const month = article.pubDate.slice(0, 7);
    byMonth.set(month, [...(byMonth.get(month) ?? []), article]);
  }

  return (
    <div className="mx-auto w-full max-w-page px-5 py-10">
      <header className="border-b-2 border-rule-strong pb-8">
        <p className="eyebrow">Everything we have published</p>
        <h1 className="t-h1 mt-2">Archive</h1>
        <p className="dek mt-4 max-w-3xl">
          All {plural(articles.length, 'article')} from {site.name}, newest first. Guides and
          reviews are labelled; everything else is dated analysis.
        </p>
      </header>

      <div className="grid gap-12 lg:grid-cols-12">
        <div className="lg:col-span-8">
          {[...byMonth.entries()].map(([month, list]) => (
            <section key={month} aria-labelledby={`m-${month}`} className="mt-10">
              <h2 id={`m-${month}`} className="section-label">
                {monthName(`${month}-01`)}
                <span className="meta font-normal normal-case tracking-normal">
                  {plural(list.length, 'article')}
                </span>
              </h2>
              <ul className="divide-y divide-rule">
                {list.map((article) => (
                  <li key={article.slug} className="grid gap-x-8 py-4 md:grid-cols-[7rem_1fr]">
                    <p className="meta">
                      <time dateTime={article.pubDate}>{formatDate(article.pubDate)}</time>
                    </p>
                    <div>
                      <h3 className="t-h6">
                        <Link href={`/${article.slug}`} className="headline-link">
                          {article.title}
                        </Link>
                      </h3>
                      <p className="meta mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                        <FormatLabel format={article.format} />
                        {categoryMap[article.category] && (
                          <Link href={`/${article.category}`} className="hover:text-ink">
                            {categoryMap[article.category].name}
                          </Link>
                        )}
                        <span aria-hidden="true" className="text-rule">
                          ·
                        </span>
                        {article.readingMinutes} min read
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>

        {tags.length > 0 && (
          <aside aria-labelledby="topics" className="lg:col-span-4 lg:pt-10">
            <div className="lg:sticky lg:top-6">
              <h2 id="topics" className="section-label">
                Topics
              </h2>
              <p className="meta mt-2">Topics with at least three articles.</p>
              <ul className="mt-4 flex flex-wrap gap-2">
                {tags.map((tag) => (
                  <li key={tag.slug}>
                    <Link href={`/tag/${tag.slug}`} className="pill">
                      {tag.name} <span className="text-ink-mute">{tag.count}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          </aside>
        )}
      </div>

      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'CollectionPage',
          name: `${site.name} archive`,
          url: `${site.url}/archive/`,
          isPartOf: { '@id': `${site.url}/#website` },
          hasPart: articles.map((a) => ({
            '@type': a.format === 'analysis' ? 'NewsArticle' : 'Article',
            headline: a.title,
            url: `${site.url}/${a.slug}/`,
            datePublished: a.pubDate,
          })),
        }}
      />
    </div>
  );
}
