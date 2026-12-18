import type { Metadata } from 'next';
import Link from 'next/link';
import Image from 'next/image';
import { notFound } from 'next/navigation';
import { chartHtml } from '@/lib/chart';
import TradingViewEmbeds from '@/components/TradingViewEmbeds';
import { getTrackers, type Tracker } from '@/lib/trackers';
import {
  extractFaq,
  getArticle,
  getArticles,
  getTags,
  renderBody,
  tagSlug,
  type Article,
} from '@/lib/articles';
import {
  articleDisclaimer,
  author,
  dataDesk,
  categories,
  categoryMap,
  isCategorySlug,
  site,
  type CategorySlug,
} from '@/lib/site';
import ArticleListing, { formatDate } from '@/components/ArticleListing';
import JsonLd from '@/components/JsonLd';
import '@/styles/article.css';

export const dynamicParams = false;

/** `/[slug]` resolves an article or a category archive, exactly as WordPress did. */
export async function generateStaticParams() {
  const articles = await getArticles();
  return [
    ...categories.map((c) => ({ slug: c.slug })),
    ...articles.map((a) => ({ slug: a.slug })),
  ];
}

export async function generateMetadata(props: PageProps<'/[slug]'>): Promise<Metadata> {
  const { slug } = await props.params;

  if (isCategorySlug(slug)) {
    const category = categoryMap[slug];
    return {
      title: category.name,
      description: category.description,
      alternates: { canonical: `/${slug}/` },
      openGraph: { type: 'website', title: category.name, description: category.description },
    };
  }

  const article = await getArticle(slug);
  if (!article) return {};

  return {
    title: article.title,
    description: article.description,
    keywords: article.tags,
    alternates: { canonical: `/${article.slug}/` },
    openGraph: {
      type: 'article',
      title: article.title,
      description: article.description,
      url: `${site.url}/${article.slug}/`,
      publishedTime: article.pubDate,
      modifiedTime: article.updatedDate ?? article.pubDate,
      authors: [article.author],
      section: categoryMap[article.category]?.name,
      tags: article.tags,
      images: article.image ? [{ url: article.image, width: 1200, height: 630 }] : undefined,
    },
    twitter: {
      card: 'summary_large_image',
      title: article.title,
      description: article.description,
      images: article.image ? [article.image] : undefined,
    },
  };
}

export default async function SlugPage(props: PageProps<'/[slug]'>) {
  const { slug } = await props.params;
  if (isCategorySlug(slug)) return <CategoryArchive slug={slug} />;

  const article = await getArticle(slug);
  if (!article) notFound();
  return <ArticleView article={article} />;
}

// --- Category archive ----------------------------------------------------

async function CategoryArchive({ slug }: { slug: CategorySlug }) {
  const category = categoryMap[slug];
  const articles = (await getArticles()).filter((a) => a.category === slug);

  return (
    <div className="mx-auto w-full max-w-4xl px-5 py-12">
      <header className="border-b-2 border-rule-strong pb-6">
        <p className="eyebrow">Section</p>
        <h1 className="t-h2 mt-2">{category.name}</h1>
        <p className="mt-3 max-w-2xl text-lg leading-relaxed text-ink-soft">
          {category.description}
        </p>
        <p className="meta mt-4">{articles.length} articles</p>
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
          name: category.name,
          description: category.description,
          url: `${site.url}/${slug}/`,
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

// --- Article -------------------------------------------------------------

/**
 * Replaces `[chart:tracker-slug]` in the body with the tracker's own chart.
 *
 * Splicing HTML rather than interleaving React keeps the article's children
 * as direct descendants of `.article`, which is what the `> * + *` spacing and
 * the full-bleed rules in article.css select on. An unknown slug is dropped
 * rather than left as literal text.
 */
function embedCharts(html: string, trackers: Map<string, Tracker>): string {
  return html.replace(/<p>\s*\[chart:([a-z0-9-]+)\]\s*<\/p>/g, (_match, slug: string) => {
    const tracker = trackers.get(slug);
    if (!tracker) return '';

    return (
      `<p class="eyebrow">${tracker.title}</p>` +
      chartHtml({
        series: tracker.series,
        unit: tracker.unit,
        label: tracker.title,
        reference: tracker.reference,
        referenceLabel: tracker.referenceLabel,
      }) +
      `<p class="meta">Source: ${tracker.source.name}. ` +
      `<a href="/trackers/${tracker.slug}/">See the method and the full series</a>.</p>`
    );
  });
}

/**
 * Replaces `[tv:EXCHANGE:SYMBOL]` with a live TradingView chart the reader has
 * to ask for.
 *
 * Nothing from tradingview.com is fetched until the button is pressed, so the
 * embed cannot set third-party storage on a reader who never wanted it, and it
 * stays off the critical path. Without JavaScript the placeholder degrades to
 * a link to the symbol on TradingView, which also satisfies the attribution
 * their terms require.
 */
function embedTradingView(html: string): string {
  return html.replace(
    /<p>\s*\[tv:([A-Z0-9]+:[A-Z0-9._-]+)\]\s*<\/p>/g,
    (_match, symbol: string) => {
      const href = `https://www.tradingview.com/symbols/${symbol.replace(':', '-')}/`;

      return (
        `<figure class="tv" data-tv-symbol="${symbol}">` +
        `<div class="tv-slot" data-tv-slot>` +
        `<p class="eyebrow">Live chart · ${symbol}</p>` +
        `<p class="tv-note">Interactive daily chart from TradingView. It loads only when you ` +
        `ask for it, because doing so sets cookies from tradingview.com.</p>` +
        `<button type="button" class="tv-load" data-tv-load>Load live chart</button>` +
        `</div>` +
        `<figcaption class="meta">Chart by ` +
        `<a href="${href}" target="_blank" rel="noopener">TradingView</a>. ` +
        `Prices are indicative and may be delayed.</figcaption>` +
        `</figure>`
      );
    },
  );
}

async function ArticleView({ article }: { article: Article }) {
  const category = categoryMap[article.category];
  const trackers = new Map((await getTrackers()).map((t) => [t.slug, t]));
  const html = embedTradingView(embedCharts(renderBody(article.body), trackers));
  const faq = extractFaq(html);

  const related = (await getArticles())
    .filter((a) => a.slug !== article.slug && a.category === article.category)
    .slice(0, 3);

  // Only tags that earned a page of their own get linked.
  const linkedTags = (await getTags()).filter((t) => article.tags.some((a) => tagSlug(a) === t.slug));

  const url = `${site.url}/${article.slug}/`;

  return (
    <div className="mx-auto w-full max-w-3xl px-5 py-12">
      <nav aria-label="Breadcrumb" className="meta mb-8">
        <Link href="/" className="hover:text-ink">
          Home
        </Link>
        {category && (
          <>
            <span className="mx-1.5 text-rule">/</span>
            <Link href={`/${category.slug}`} className="hover:text-ink">
              {category.name}
            </Link>
          </>
        )}
      </nav>

      <article>
        <header>
          {category && <p className="eyebrow">{category.name}</p>}
          <h1 className="t-h2 mt-3 text-balance">{article.title}</h1>
          <p className="mt-5 font-display text-xl leading-relaxed text-ink-soft">
            {article.description}
          </p>
          <p className="meta mt-6 border-t border-rule pt-5">
            By{' '}
            <Link
              href={article.automated ? '/editorial-policy/#data-desk' : '/about'}
              className="font-semibold text-ink hover:underline"
            >
              {article.author}
            </Link>
            <span className="mx-1.5 text-rule">·</span>
            <time dateTime={article.pubDate}>{formatDate(article.pubDate)}</time>
            {article.updatedDate && (
              <>
                <span className="mx-1.5 text-rule">·</span>
                Updated{' '}
                <time dateTime={article.updatedDate}>{formatDate(article.updatedDate)}</time>
              </>
            )}
            <span className="mx-1.5 text-rule">·</span>
            {article.readingMinutes} min read
          </p>
          {/*
            Said where the reader starts, not in a footnote: which parts a machine
            did, and whether a person read it before it went out.
          */}
          {(article.aiAssisted || article.automated) && (
            <p className="meta mt-3">
              {article.automated
                ? 'Written and checked by software from our tracker data and published without an editor’s review.'
                : `Drafted with AI from the sources listed at the end, checked against them, then reviewed and published by ${author.name}.`}{' '}
              <Link href="/editorial-policy/#use-of-ai" className="text-accent underline underline-offset-2">
                How we use AI
              </Link>
            </p>
          )}
        </header>

        {/*
          The archive's art is synthetic, so it says so. An unattributed
          illustration that a reader later recognises as generated costs more
          trust than the picture was ever worth. Covers made since carry their
          own credit (`imageCredit`).
        */}
        {article.image && (
          <figure className="mt-8">
            <Image
              src={article.image}
              alt={article.imageAlt ?? ''}
              width={1200}
              height={630}
              priority
              className="aspect-[2/1] w-full border border-rule object-cover"
            />
            <figcaption className="meta mt-2">
              {article.imageCredit ?? `Illustration: AI-generated · ${site.name}`}
            </figcaption>
          </figure>
        )}

        {/* Our own Markdown, compiled at build time. */}
        <div className="article mt-8" dangerouslySetInnerHTML={{ __html: html }} />
        <TradingViewEmbeds />
      </article>

      {linkedTags.length > 0 && (
        <ul className="mt-10 flex flex-wrap gap-2">
          {linkedTags.map((tag) => (
            <li key={tag.slug}>
              <Link href={`/tag/${tag.slug}`} className="pill">
                {tag.name}
              </Link>
            </li>
          ))}
        </ul>
      )}

      {article.automated ? (
        <aside className="mt-12 border-t-2 border-rule-strong pt-5">
          <p className="eyebrow">Published by</p>
          <h2 className="t-h6 mt-2">{dataDesk.name}</h2>
          <p className="meta">{dataDesk.role}</p>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-ink-soft">{dataDesk.bio}</p>
          <p className="meta mt-4">
            <Link href="/editorial-policy/#use-of-ai" className="font-semibold text-ink hover:underline">
              How we use AI
            </Link>
            <span className="mx-1.5 text-rule">·</span>
            <Link href="/corrections" className="font-semibold text-ink hover:underline">
              Corrections
            </Link>
          </p>
        </aside>
      ) : (
        <aside className="mt-12 border-t-2 border-rule-strong pt-5">
          <p className="eyebrow">
            {article.aiAssisted ? 'Reviewed and published by' : 'Written by'}
          </p>
          <h2 className="t-h6 mt-2">{author.name}</h2>
          <p className="meta">{author.role}</p>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-ink-soft">{author.bio}</p>
          <p className="meta mt-4">
            <a
              href={author.linkedin}
              rel="noopener noreferrer"
              target="_blank"
              className="font-semibold text-ink hover:underline"
            >
              LinkedIn
            </a>
            <span className="mx-1.5 text-rule">·</span>
            <Link href="/editorial-policy" className="font-semibold text-ink hover:underline">
              How we report
            </Link>
          </p>
        </aside>
      )}

      <p className="mt-6 text-xs leading-relaxed text-ink-mute">
        {articleDisclaimer}{' '}
        <Link href="/disclaimer" className="text-accent underline underline-offset-2">
          Read the full disclaimer
        </Link>
        .
      </p>

      {related.length > 0 && (
        <section className="mt-14 border-t-2 border-rule-strong pt-6">
          <h2 className="eyebrow mb-5">More in {category?.name}</h2>
          <ul className="divide-y divide-rule border-t border-rule">
            {related.map((a) => (
              <li key={a.slug} className="py-4">
                <Link href={`/${a.slug}`} className="t-h6 headline-link">
                  {a.title}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@graph': [
            {
              '@type': 'NewsArticle',
              headline: article.title,
              description: article.description,
              url,
              mainEntityOfPage: { '@type': 'WebPage', '@id': url },
              datePublished: article.pubDate,
              dateModified: article.updatedDate ?? article.pubDate,
              // A data note has no human author: the publication is credited, not a person.
              author: article.automated
                ? { '@id': `${site.url}/#organization` }
                : { '@id': `${site.url}/#author` },
              publisher: { '@id': `${site.url}/#organization` },
              articleSection: category?.name,
              keywords: article.tags.join(', '),
              inLanguage: site.language,
              isAccessibleForFree: true,
              image: article.image ? [`${site.url}${article.image}`] : undefined,
            },
            {
              '@type': 'BreadcrumbList',
              itemListElement: [
                { '@type': 'ListItem', position: 1, name: 'Home', item: `${site.url}/` },
                category && {
                  '@type': 'ListItem',
                  position: 2,
                  name: category.name,
                  item: `${site.url}/${category.slug}/`,
                },
                { '@type': 'ListItem', position: 3, name: article.title, item: url },
              ].filter(Boolean),
            },
            ...(faq.length
              ? [
                  {
                    '@type': 'FAQPage',
                    mainEntity: faq.map((f) => ({
                      '@type': 'Question',
                      name: f.question,
                      acceptedAnswer: { '@type': 'Answer', text: f.answer },
                    })),
                  },
                ]
              : []),
          ],
        }}
      />
    </div>
  );
}
