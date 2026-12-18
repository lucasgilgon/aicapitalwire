import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getArticles, getTags, tagSlug } from '@/lib/articles';
import { site } from '@/lib/site';
import ArticleListing from '@/components/ArticleListing';
import JsonLd from '@/components/JsonLd';

export const dynamicParams = false;

export async function generateStaticParams() {
  return (await getTags()).map((t) => ({ tag: t.slug }));
}

export async function generateMetadata(props: PageProps<'/tag/[tag]'>): Promise<Metadata> {
  const { tag } = await props.params;
  const match = (await getTags()).find((t) => t.slug === tag);
  if (!match) return {};

  const description = `${match.count} articles from ${site.name} on ${match.name}.`;
  return {
    title: match.name,
    description,
    alternates: { canonical: `/tag/${tag}/` },
    openGraph: { type: 'website', title: match.name, description },
  };
}

export default async function TagPage(props: PageProps<'/tag/[tag]'>) {
  const { tag } = await props.params;
  const match = (await getTags()).find((t) => t.slug === tag);
  if (!match) notFound();

  const articles = (await getArticles()).filter((a) => a.tags.some((t) => tagSlug(t) === tag));

  return (
    <div className="mx-auto w-full max-w-4xl px-5 py-14">
      <header className="border-b-2 border-rule-strong pb-6">
        <p className="eyebrow">Topic</p>
        <h1 className="t-h2 mt-2">{match.name}</h1>
        <p className="mt-3 text-lg leading-relaxed text-ink-soft">
          {articles.length} articles on {match.name}.
        </p>
      </header>

      <div className="divide-y divide-rule">
        {articles.map((article) => (
          <div key={article.slug} className="py-7">
            <ArticleListing article={article} />
          </div>
        ))}
      </div>

      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'CollectionPage',
          name: match.name,
          url: `${site.url}/tag/${tag}/`,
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
