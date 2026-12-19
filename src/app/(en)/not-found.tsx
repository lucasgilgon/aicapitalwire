import type { Metadata } from 'next';
import Link from 'next/link';
import { getArticles } from '@/lib/articles';
import { categories } from '@/lib/site';
import { ArticleRow } from '@/components/ArticleListing';

export const metadata: Metadata = {
  title: 'Page not found',
  robots: { index: false, follow: true },
};

/**
 * A 404 that helps: say plainly that the page is not here, then offer the
 * three ways a reader usually recovers — the sections, the archive and the
 * newest analysis. Next.js serves it with a 404 status and `noindex`.
 */
export default async function NotFound() {
  const latest = (await getArticles()).slice(0, 3);

  return (
    <div className="mx-auto w-full max-w-page px-5 py-12 md:py-16">
      <div className="max-w-3xl">
        <p className="eyebrow">Error 404</p>
        <h1 className="t-h1 mt-2">This page is not here.</h1>
        <p className="dek mt-4">
          The address may be mistyped, or the piece may have moved. Everything currently published
          is listed in the{' '}
          <Link href="/archive" className="text-link">
            archive
          </Link>
          .
        </p>
      </div>

      <div className="mt-12 grid gap-12 lg:grid-cols-12">
        <section aria-labelledby="nf-sections" className="lg:col-span-4">
          <h2 id="nf-sections" className="section-label">
            Sections
          </h2>
          <ul className="mt-2 divide-y divide-rule">
            {categories.map((c) => (
              <li key={c.slug} className="py-3">
                <Link href={`/${c.slug}`} className="headline-link t-h6">
                  {c.name}
                </Link>
                <p className="meta mt-0.5">{c.blurb}</p>
              </li>
            ))}
            <li className="py-3">
              <Link href="/trackers" className="headline-link t-h6">
                Trackers
              </Link>
              <p className="meta mt-0.5">Data series with their sources and methods</p>
            </li>
          </ul>
        </section>

        {latest.length > 0 && (
          <section aria-labelledby="nf-latest" className="lg:col-span-8">
            <h2 id="nf-latest" className="section-label">
              Most recent
            </h2>
            <ul className="divide-y divide-rule">
              {latest.map((article) => (
                <li key={article.slug} className="py-6">
                  <ArticleRow article={article} />
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}
