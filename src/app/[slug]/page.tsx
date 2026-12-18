import type { Metadata } from 'next';
import Link from 'next/link';
import Image from 'next/image';
import { notFound } from 'next/navigation';
import { chartHtml } from '@/lib/chart';
import TradingViewEmbeds from '@/components/TradingViewEmbeds';
import { getTrackers, latestChange, observationFormatter, type Tracker } from '@/lib/trackers';
import {
  extractFaq,
  extractHeadings,
  formatLabel,
  getArticle,
  getArticles,
  getRelated,
  getTags,
  renderBody,
  tagSlug,
  type Article,
} from '@/lib/articles';
import { correctionsFor } from '@/lib/corrections';
import { daysSince, differentDay, formatDate, formatDateLong, plural } from '@/lib/format';
import { pageMetadata } from '@/lib/seo';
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
import ArticleListing, { ArticleRow, FormatLabel } from '@/components/ArticleListing';
import {
  AffiliateDisclosure,
  ClosingModules,
  Contents,
  KeyTakeaways,
  Revisions,
  Sources,
} from '@/components/ArticleModules';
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

/** The latest of the update date and any dated update note. */
function revisedDate(article: Article): string | undefined {
  const dates = [article.updatedDate, ...article.updateNotes.map((n) => n.date)].filter(
    (d): d is string => !!d && differentDay(d, article.pubDate),
  );
  return dates.sort((a, b) => Date.parse(b) - Date.parse(a))[0];
}

export async function generateMetadata(props: PageProps<'/[slug]'>): Promise<Metadata> {
  const { slug } = await props.params;

  if (isCategorySlug(slug)) {
    const category = categoryMap[slug];
    return pageMetadata({
      title: category.name,
      description: category.description,
      path: `/${slug}/`,
    });
  }

  const article = await getArticle(slug);
  if (!article) return {};

  return {
    ...pageMetadata({
      title: article.title,
      description: article.description,
      path: `/${article.slug}/`,
      type: 'article',
      image: article.image,
      imageAlt: article.imageAlt,
      article: {
        publishedTime: article.pubDate,
        modifiedTime: revisedDate(article) ?? article.pubDate,
        authors: [article.automated ? `${site.url}/editorial-policy/#data-desk` : `${site.url}/about/`],
        section: categoryMap[article.category]?.name,
        tags: article.tags,
      },
    }),
    keywords: article.tags,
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
  const trackers = (await getTrackers()).filter((t) => t.category === slug);
  const others = categories.filter((c) => c.slug !== slug);

  return (
    <div className="mx-auto w-full max-w-page px-5 py-10">
      <nav aria-label="Breadcrumb" className="meta mb-6">
        <Link href="/" className="hover:text-ink">
          Home
        </Link>
        <span className="sep" aria-hidden="true">/</span>
        <span aria-current="page">{category.name}</span>
      </nav>

      <header className="border-b-2 border-rule-strong pb-8">
        <p className="eyebrow">Section</p>
        <h1 className="t-h1 mt-2">{category.name}</h1>
        <p className="dek mt-4 max-w-3xl">{category.description}</p>
        <p className="meta mt-4">
          {plural(articles.length, 'article')}
          {articles[0] && (
            <>
              <span className="sep" aria-hidden="true">·</span>
              Most recent{' '}
              <time dateTime={articles[0].pubDate}>{formatDateLong(articles[0].pubDate)}</time>
            </>
          )}
        </p>
      </header>

      <div className="grid gap-12 lg:grid-cols-12">
        <div className="lg:col-span-8">
          {articles.length === 0 ? (
            <p className="py-10 text-ink-mute">
              Nothing has been published in this section yet. The{' '}
              <Link href="/archive" className="text-link">
                archive
              </Link>{' '}
              lists everything we have published.
            </p>
          ) : (
            <ul className="divide-y divide-rule">
              {articles.map((article) => (
                <li key={article.slug} className="py-7">
                  <ArticleRow article={article} as="h2" showCategory={false} />
                </li>
              ))}
            </ul>
          )}
        </div>

        <aside className="space-y-10 pt-7 lg:col-span-4" aria-label="More in this section">
          {trackers.length > 0 && (
            <section aria-labelledby="section-data">
              <h2 id="section-data" className="section-label">
                Data for this section
              </h2>
              <ul className="mt-3 divide-y divide-rule">
                {trackers.map((t) => {
                  const { latest } = latestChange(t.series);
                  const observed = observationFormatter(t.series);
                  return (
                    <li key={t.slug} className="py-3">
                      <Link href={`/trackers/${t.slug}`} className="headline-link t-h6">
                        {t.title}
                      </Link>
                      <p className="meta mt-1">
                        <span className="font-semibold text-ink tabular-nums">{latest.value}</span>{' '}
                        {t.unit}
                        <span className="sep" aria-hidden="true">·</span>
                        data to <time dateTime={latest.date}>{observed(latest.date)}</time>
                      </p>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          <section aria-labelledby="other-sections">
            <h2 id="other-sections" className="section-label">
              Other sections
            </h2>
            <ul className="mt-3 divide-y divide-rule">
              {others.map((c) => (
                <li key={c.slug} className="py-3">
                  <Link href={`/${c.slug}`} className="headline-link t-h6">
                    {c.name}
                  </Link>
                  <p className="meta mt-0.5">{c.blurb}</p>
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>

      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@graph': [
            {
              '@type': 'CollectionPage',
              name: category.name,
              description: category.description,
              url: `${site.url}/${slug}/`,
              isPartOf: { '@id': `${site.url}/#website` },
              hasPart: articles.map((a) => ({
                '@type': a.format === 'analysis' ? 'NewsArticle' : 'Article',
                headline: a.title,
                url: `${site.url}/${a.slug}/`,
                datePublished: a.pubDate,
              })),
            },
            {
              '@type': 'BreadcrumbList',
              itemListElement: [
                { '@type': 'ListItem', position: 1, name: 'Home', item: `${site.url}/` },
                {
                  '@type': 'ListItem',
                  position: 2,
                  name: category.name,
                  item: `${site.url}/${slug}/`,
                },
              ],
            },
          ],
        }}
      />
    </div>
  );
}

// --- Article -------------------------------------------------------------

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * Replaces `[chart:tracker-slug]` in the body with the tracker's own chart.
 *
 * Splicing HTML rather than interleaving React keeps the article's children
 * as direct descendants of `.article`, which is what the `> * + *` spacing and
 * the full-bleed rules in article.css select on. An unknown slug is dropped
 * rather than left as literal text.
 *
 * The chart is live: it carries the tracker's current series, not the one the
 * author saw. When its data runs past the article's publication date the
 * caption says so, so a reader does not take a December number for a figure
 * the March text was written against.
 */
function embedCharts(html: string, trackers: Map<string, Tracker>, pubDate: string): string {
  return html.replace(/<p>\s*\[chart:([a-z0-9-]+)\]\s*<\/p>/g, (_match, slug: string) => {
    const tracker = trackers.get(slug);
    if (!tracker) return '';
    const last = tracker.series[tracker.series.length - 1];
    const observed = observationFormatter(tracker.series);
    const live =
      Date.parse(last.date) > Date.parse(pubDate)
        ? ` The chart updates with the tracker: its data runs to ${observed(last.date)}, ` +
          `after this article was published on ${formatDate(pubDate)}.`
        : ` Data to ${observed(last.date)}.`;

    return (
      `<div class="chart-block">` +
      `<p class="eyebrow">${escapeHtml(tracker.title)}</p>` +
      chartHtml({
        series: tracker.series,
        unit: tracker.unit,
        label: tracker.title,
        reference: tracker.reference,
        referenceLabel: tracker.referenceLabel,
      }) +
      `<p class="meta">Source: ${escapeHtml(tracker.source.name)}.${live} ` +
      `<a href="/trackers/${tracker.slug}/">Method and full series</a>.</p>` +
      `</div>`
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

/** An analysis this old is still worth reading, but its prices are not today's. */
const DATED_AFTER_DAYS = 90;

async function ArticleView({ article }: { article: Article }) {
  const category = categoryMap[article.category];
  const trackers = new Map((await getTrackers()).map((t) => [t.slug, t]));
  const html = embedTradingView(embedCharts(renderBody(article.body), trackers, article.pubDate));
  const faq = extractFaq(html);
  const headings = extractHeadings(html);
  const showContents = headings.length >= 4 && article.readingMinutes >= 6;
  const corrections = correctionsFor(article.slug);
  const revised = revisedDate(article);

  const related = getRelated(article, await getArticles());

  // Only tags that earned a page of their own get linked.
  const linkedTags = (await getTags()).filter((t) => article.tags.some((a) => tagSlug(a) === t.slug));

  const url = `${site.url}/${article.slug}/`;
  const dated =
    article.format === 'analysis' && daysSince(revised ?? article.pubDate) > DATED_AFTER_DAYS;

  return (
    <div className="mx-auto w-full max-w-page px-5 py-10">
      <nav aria-label="Breadcrumb" className="meta mb-8">
        <Link href="/" className="hover:text-ink">
          Home
        </Link>
        {category && (
          <>
            <span className="sep" aria-hidden="true">/</span>
            <Link href={`/${category.slug}`} className="hover:text-ink">
              {category.name}
            </Link>
          </>
        )}
      </nav>

      <article className="lg:grid lg:grid-cols-[minmax(0,1fr)_14rem] lg:gap-x-14 xl:grid-cols-[minmax(0,1fr)_16rem]">
        <div className="min-w-0">
          <header className="max-w-[46rem]">
            <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <FormatLabel format={article.format} always />
              {category && (
                <>
                  <span className="text-rule" aria-hidden="true">
                    ·
                  </span>
                  <Link href={`/${category.slug}`} className="eyebrow hover:underline">
                    {category.name}
                  </Link>
                </>
              )}
            </p>
            <h1 className="t-h1 mt-3">{article.title}</h1>
            <p className="dek mt-5">{article.description}</p>

            <p className="meta mt-6 border-t border-rule pt-4">
              By{' '}
              <Link
                href={article.automated ? '/editorial-policy/#data-desk' : '/about/#author'}
                className="font-semibold text-ink hover:underline"
              >
                {article.author || (article.automated ? dataDesk.name : author.name)}
              </Link>
              <span className="sep" aria-hidden="true">·</span>
              Published <time dateTime={article.pubDate}>{formatDateLong(article.pubDate)}</time>
              {revised && (
                <>
                  <span className="sep" aria-hidden="true">·</span>
                  {article.updateNotes.length ? (
                    <a href="#revisions" className="underline decoration-rule underline-offset-2 hover:text-ink">
                      Updated <time dateTime={revised}>{formatDateLong(revised)}</time>
                    </a>
                  ) : (
                    <>
                      Updated <time dateTime={revised}>{formatDateLong(revised)}</time>
                    </>
                  )}
                </>
              )}
              {corrections[0] && (
                <>
                  <span className="sep" aria-hidden="true">·</span>
                  <a href="#revisions" className="font-semibold text-flag underline underline-offset-2">
                    Corrected {formatDateLong(corrections[0].date)}
                  </a>
                </>
              )}
              <span className="sep" aria-hidden="true">·</span>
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

            {dated && (
              <p className="module-note mt-4">
                This {formatLabel[article.format].toLowerCase()} was published on{' '}
                {formatDateLong(article.pubDate)}. Prices, forecasts and positions in it are as of
                that date unless the text says otherwise.
              </p>
            )}

            <AffiliateDisclosure text={article.affiliateDisclosure} />
          </header>

          {/*
            The archive's art is synthetic, so it says so. An unattributed
            illustration that a reader later recognises as generated costs more
            trust than the picture was ever worth. Covers made since carry their
            own credit (`imageCredit`).
          */}
          {article.image && (
            <figure className="mt-8 max-w-[46rem]">
              <Image
                src={article.image}
                alt={article.imageAlt ?? ''}
                width={1200}
                height={630}
                preload
                sizes="(min-width: 1024px) 736px, 100vw"
                className="aspect-[2/1] w-full border border-rule object-cover"
              />
              <figcaption className="meta mt-2">
                {article.imageCredit ?? `Illustration: AI-generated · ${site.name}`}
              </figcaption>
            </figure>
          )}

          {/* Modules share the body's measure, so the column reads as one. */}
          <div className="max-w-measure">
            <KeyTakeaways items={article.keyTakeaways} />
            {showContents && (
              <div className="lg:hidden">
                <Contents headings={headings} variant="inline" />
              </div>
            )}
          </div>

          {/* Our own Markdown, compiled at build time. */}
          <div className="article mt-8" dangerouslySetInnerHTML={{ __html: html }} />
          <TradingViewEmbeds />

          <div className="max-w-measure">
            <ClosingModules article={article} />
            <Sources sources={article.sources} />
            <Revisions notes={article.updateNotes} corrections={corrections} />

            {linkedTags.length > 0 && (
              <section aria-labelledby="topics" className="mt-12">
                <h2 id="topics" className="module-label">
                  Topics
                </h2>
                <ul className="mt-3 flex flex-wrap gap-2">
                  {linkedTags.map((tag) => (
                    <li key={tag.slug}>
                      <Link href={`/tag/${tag.slug}`} className="pill">
                        {tag.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {article.automated ? (
              <aside aria-labelledby="author-box" className="mt-12 border-t-2 border-rule-strong pt-5">
                <p className="module-label">Published by</p>
                <h2 id="author-box" className="t-h5 mt-2">
                  <Link href="/editorial-policy/#data-desk" className="headline-link">
                    {dataDesk.name}
                  </Link>
                </h2>
                <p className="meta">{dataDesk.role}</p>
                <p className="mt-3 text-sm leading-relaxed text-ink-soft">{dataDesk.bio}</p>
                <p className="meta mt-4">
                  <Link href="/editorial-policy/#use-of-ai" className="font-semibold text-ink hover:underline">
                    How we use AI
                  </Link>
                  <span className="sep" aria-hidden="true">·</span>
                  <Link href="/corrections" className="font-semibold text-ink hover:underline">
                    Corrections
                  </Link>
                </p>
              </aside>
            ) : (
              <aside aria-labelledby="author-box" className="mt-12 border-t-2 border-rule-strong pt-5">
                <p className="module-label">{article.aiAssisted ? 'Reviewed and published by' : 'Written by'}</p>
                <h2 id="author-box" className="t-h5 mt-2">
                  <Link href="/about/#author" className="headline-link">
                    {author.name}
                  </Link>
                </h2>
                <p className="meta">{author.role}</p>
                <p className="mt-3 text-sm leading-relaxed text-ink-soft">{author.bio}</p>
                <p className="meta mt-4">
                  <a href={author.linkedin} rel="noopener noreferrer" className="font-semibold text-ink hover:underline">
                    LinkedIn
                  </a>
                  <span className="sep" aria-hidden="true">·</span>
                  <Link href="/editorial-policy" className="font-semibold text-ink hover:underline">
                    How we report
                  </Link>
                  <span className="sep" aria-hidden="true">·</span>
                  <Link href="/corrections" className="font-semibold text-ink hover:underline">
                    Corrections
                  </Link>
                </p>
              </aside>
            )}

            <p className="mt-6 border-t border-rule pt-4 text-xs leading-relaxed text-ink-mute">
              {articleDisclaimer}{' '}
              <Link href="/disclaimer" className="text-link font-normal">
                Read the full disclaimer
              </Link>
              .
            </p>
          </div>
        </div>

        {showContents && (
          <div className="hidden lg:block">
            <div className="sticky top-6">
              <Contents headings={headings} variant="rail" />
            </div>
          </div>
        )}
      </article>

      {related.length > 0 && (
        <section aria-labelledby="related" className="mt-16">
          <h2 id="related" className="section-label">
            Related reading
          </h2>
          <ul className="mt-6 grid gap-x-10 gap-y-8 md:grid-cols-3">
            {related.map((a) => (
              <li key={a.slug}>
                <ArticleListing article={a} size="compact" />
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
              // Dated analysis is news; guides and reviews are reference
              // articles. No Review type: we publish no ratings, so we claim none.
              '@type': article.format === 'analysis' ? 'NewsArticle' : 'Article',
              headline: article.title,
              description: article.description,
              url,
              mainEntityOfPage: { '@type': 'WebPage', '@id': url },
              datePublished: article.pubDate,
              dateModified: revised ?? article.pubDate,
              // A data note has no human author: the publication is credited, not a person.
              author: article.automated
                ? { '@id': `${site.url}/#organization` }
                : {
                    '@type': 'Person',
                    '@id': `${site.url}/#author`,
                    name: article.author || author.name,
                    url: `${site.url}/about/`,
                  },
              publisher: {
                '@type': 'NewsMediaOrganization',
                '@id': `${site.url}/#organization`,
                name: site.name,
                logo: { '@type': 'ImageObject', url: `${site.url}${site.logo}` },
              },
              articleSection: category?.name,
              keywords: article.tags.join(', '),
              inLanguage: site.language,
              isAccessibleForFree: true,
              image: [`${site.url}${article.image ?? site.ogImage}`],
              ...(article.sources.length
                ? {
                    citation: article.sources
                      .filter((s) => s.url)
                      .map((s) => ({ '@type': 'CreativeWork', name: s.title, url: s.url })),
                  }
                : {}),
            },
            {
              '@type': 'BreadcrumbList',
              itemListElement: [
                { '@type': 'ListItem', position: 1, name: 'Home', item: `${site.url}/` },
                ...(category
                  ? [
                      {
                        '@type': 'ListItem',
                        position: 2,
                        name: category.name,
                        item: `${site.url}/${category.slug}/`,
                      },
                    ]
                  : []),
                {
                  '@type': 'ListItem',
                  position: category ? 3 : 2,
                  name: article.title,
                  item: url,
                },
              ],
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
