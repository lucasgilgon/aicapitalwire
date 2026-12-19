import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getArticles, getTags, tagSlug } from '@/lib/articles';
import { site } from '@/lib/site';
import { plural } from '@/lib/format';
import { pageMetadata } from '@/lib/seo';
import { ArticleRow } from '@/components/ArticleListing';
import JsonLd from '@/components/JsonLd';

export const dynamicParams = false;

export async function generateStaticParams() {
  return (await getTags()).map((t) => ({ tag: t.slug }));
}

export async function generateMetadata(props: PageProps<'/tag/[tag]'>): Promise<Metadata> {
  const { tag } = await props.params;
  const match = (await getTags()).find((t) => t.slug === tag);
  if (!match) return {};

  return pageMetadata({
    // Distinct from a tracker of the same name, e.g. "Brent crude".
    title: `${match.name}: articles`,
    description: `${plural(match.count, 'article')} from ${site.name} on ${match.name}.`,
    path: `/tag/${tag}/`,
  });
}

export default async function TagPage(props: PageProps<'/tag/[tag]'>) {
  const { tag } = await props.params;
  const match = (await getTags()).find((t) => t.slug === tag);
  if (!match) notFound();

  const articles = (await getArticles()).filter((a) => a.tags.some((t) => tagSlug(t) === tag));

  return (
    <div className="mx-auto w-full max-w-page px-5 py-10">
      <nav aria-label="Breadcrumb" className="meta mb-6">
        <Link href="/" className="hover:text-ink">
          Home
        </Link>
        <span className="sep" aria-hidden="true">/</span>
        <Link href="/archive" className="hover:text-ink">
          Archive
        </Link>
      </nav>

      <header className="border-b-2 border-rule-strong pb-8">
        <p className="eyebrow">Topic</p>
        <h1 className="t-h1 mt-2">{match.name}</h1>
        <p className="meta mt-4">{plural(articles.length, 'article')}, newest first</p>
      </header>

      <ul className="max-w-4xl divide-y divide-rule">
        {articles.map((article) => (
          <li key={article.slug} className="py-7">
            <ArticleRow article={article} as="h2" />
          </li>
        ))}
      </ul>

      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'CollectionPage',
          name: match.name,
          url: `${site.url}/tag/${tag}/`,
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
