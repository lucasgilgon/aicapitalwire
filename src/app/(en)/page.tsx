import type { Metadata } from 'next';
import Link from 'next/link';
import { getArticles, getArticulos, getFeatured, lastChanged, type Article } from '@/lib/articles';
import { corrections } from '@/lib/corrections';
import { edicion } from '@/lib/es';
import { getTrackers } from '@/lib/trackers';
import { pageMetadata } from '@/lib/seo';
import { author, categories, homeTrackers, site } from '@/lib/site';
import { plural } from '@/lib/format';
import ArticleListing, { ArticleRow } from '@/components/ArticleListing';
import TrackerSummary from '@/components/TrackerSummary';
import TerminalBand from '@/components/TerminalBand';
import TerminalCard from '@/components/TerminalCard';

const LATEST = 6;
const GUIDES = 6;

/** The two front pages are the two editions of one publication; once the Spanish one has content, each points at the other. */
export async function generateMetadata(): Promise<Metadata> {
  const spanish = (await getArticulos()).length >= edicion.minimoParaIndexar;
  return pageMetadata({
    description: site.description,
    path: '/',
    languages: spanish ? { en: '/', es: '/es/', 'x-default': '/' } : undefined,
  });
}

/**
 * The front page, in the order a reader needs it: what this is, what the desk
 * thinks matters most, what the numbers are doing, what is new, what to keep,
 * and why any of it should be trusted.
 *
 * Editorial selection and chronology are kept apart. Featured pieces are
 * chosen in the frontmatter (`featured: 1–3`) and may be older than the
 * latest; the latest list is strictly by publication date. No article appears
 * in two blocks.
 */
export default async function HomePage() {
  const articles = await getArticles();
  const trackers = await getTrackers();

  const shown = new Set<string>();
  const take = (list: Article[], n: number) => {
    const picked = list.filter((a) => !shown.has(a.slug)).slice(0, n);
    picked.forEach((a) => shown.add(a.slug));
    return picked;
  };

  const [lead, ...secondary] = take(getFeatured(articles), 3);
  const latest = take(
    articles.filter((a) => a.format === 'analysis'),
    LATEST,
  );
  const guides = take(
    articles
      .filter((a) => a.format !== 'analysis')
      .sort((a, b) => Date.parse(lastChanged(b)) - Date.parse(lastChanged(a))),
    GUIDES,
  );

  const watch = homeTrackers
    .map((slug) => trackers.find((t) => t.slug === slug))
    .filter((t) => t !== undefined);

  return (
    <div className="mx-auto w-full max-w-page px-5">
      {/* 1. What this is ------------------------------------------------- */}
      <section
        aria-labelledby="intro-heading"
        className="grid gap-8 border-b border-rule py-8 md:py-10 lg:grid-cols-12 lg:gap-10"
      >
        <div className="lg:col-span-8">
          <h1 id="intro-heading" className="t-h2 max-w-[20ch]">
            {site.headline}
          </h1>
          <p className="dek mt-4 max-w-2xl">{site.standfirst}</p>
        </div>
        <div className="hidden md:block lg:col-span-4 lg:border-l lg:border-rule lg:pl-8">
          <h2 className="eyebrow text-ink-soft">What we cover</h2>
          <ul className="mt-3 grid gap-x-8 md:grid-cols-2 lg:grid-cols-1">
            {categories.map((c) => (
              <li key={c.slug} className="border-b border-rule py-2 last:border-0">
                <Link href={`/${c.slug}`} className="headline-link text-sm font-semibold text-ink">
                  {c.short}
                </Link>
                <span className="block text-sm text-ink-mute">{c.blurb}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* 2. Featured analysis ------------------------------------------ */}
      {lead && (
        <section aria-labelledby="featured-heading" className="pt-8 pb-12 md:pt-10">
          <h2 id="featured-heading" className="section-label">
            Featured analysis
          </h2>
          <div className="mt-6 grid gap-10 lg:grid-cols-12">
            <div className="lg:col-span-8 lg:border-r lg:border-rule lg:pr-10">
              <ArticleListing article={lead} size="lead" showAuthor />
            </div>
            <div className="lg:col-span-4">
              {secondary.length > 0 && (
                <ul className="divide-y divide-rule border-t border-rule lg:border-t-0">
                  {secondary.map((article) => (
                    <li key={article.slug} className="py-6 first:pt-6 lg:first:pt-0">
                      <ArticleListing article={article} size="feature" showAuthor />
                    </li>
                  ))}
                </ul>
              )}
              {/* Desktop only: below lg the band further down carries the same figures. */}
              <div className="mt-8 hidden lg:block">
                <TerminalCard />
              </div>
            </div>
          </div>
        </section>
      )}

      {/* 3. What to watch: real series only ------------------------------ */}
      {watch.length > 0 && (
        <section aria-labelledby="watch-heading" className="pb-12">
          <h2 id="watch-heading" className="section-label">
            What to watch
            <Link href="/trackers">All {trackers.length} trackers</Link>
          </h2>
          <p className="meta mt-2 max-w-3xl">
            Series rebuilt from official data — the Federal Reserve, the BLS and the EIA via FRED,
            and the companies&rsquo; own SEC filings. Each shows the date of its latest
            observation separately from the date we last checked the source.
          </p>
          <ul className="mt-6 grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
            {watch.map((tracker) => (
              <li key={tracker.slug}>
                <TrackerSummary tracker={tracker} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Markets, live from ACW://TERMINAL ------------------------------- */}
      <TerminalBand />

      {/* 4. Latest analysis, by date ------------------------------------- */}
      {latest.length > 0 && (
        <section aria-labelledby="latest-heading" className="pb-12">
          <h2 id="latest-heading" className="section-label">
            Latest analysis
            <Link href="/archive">Full archive ({plural(articles.length, 'article')})</Link>
          </h2>
          <ul className="mt-2 divide-y divide-rule">
            {latest.map((article) => (
              <li key={article.slug} className="py-6">
                <ArticleRow article={article} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* 5. Reference material ------------------------------------------ */}
      {guides.length > 0 && (
        <section
          aria-labelledby="guides-heading"
          className="-mx-5 mb-12 bg-paper-2 px-5 py-10 sm:mx-0 sm:px-8"
        >
          <h2 id="guides-heading" className="section-label">
            Investor guides
          </h2>
          <p className="meta mt-2 max-w-3xl">
            Frameworks, comparisons and reference pieces, written to stay useful beyond the news
            cycle. The date shown is when each was last revised.
          </p>
          <ol className="mt-6 grid gap-x-10 gap-y-8 md:grid-cols-2 lg:grid-cols-3">
            {guides.map((article) => (
              <li key={article.slug} className="border-t border-rule pt-4">
                <ArticleListing article={article} size="compact" />
              </li>
            ))}
          </ol>
        </section>
      )}

      {/* 6. Why trust it, and what to do next ----------------------------- */}
      <section
        aria-labelledby="about-heading"
        className="grid gap-10 border-t-2 border-rule-strong pt-8 lg:grid-cols-12"
      >
        <div className="lg:col-span-7">
          <h2 id="about-heading" className="t-h4">
            About this publication
          </h2>
          <p className="mt-3 max-w-2xl leading-relaxed text-ink-soft">
            {site.name} is an independent publication, written and edited by{' '}
            <Link href="/about/#author" className="text-link">
              {author.name}
            </Link>{' '}
            and published since {site.foundedLabel}. It is free to read, funded by display
            advertising and, in a small number of articles, affiliate commissions. Neither buys
            coverage. Nothing here is investment advice.
          </p>
          <ul className="mt-6 grid gap-x-8 gap-y-3 text-sm sm:grid-cols-2">
            <li>
              <Link href="/editorial-policy" className="text-link">
                Editorial policy
              </Link>
              <span className="block text-ink-mute">Sourcing, conflicts and the use of AI</span>
            </li>
            <li>
              <Link href="/corrections" className="text-link">
                Corrections log
              </Link>
              <span className="block text-ink-mute">
                {corrections.length === 0
                  ? 'No corrections issued yet'
                  : `${plural(corrections.length, 'material correction')}, published in full`}
              </span>
            </li>
            <li>
              <Link href="/trackers" className="text-link">
                Tracker methods
              </Link>
              <span className="block text-ink-mute">Every series cites its source and method</span>
            </li>
            <li>
              <Link href="/disclaimer" className="text-link">
                Disclaimer
              </Link>
              <span className="block text-ink-mute">Risk warning and affiliate disclosure</span>
            </li>
          </ul>
        </div>

        <div className="lg:col-span-5 lg:border-l lg:border-rule lg:pl-10">
          <h2 className="t-h4">Follow new analysis</h2>
          <p className="mt-3 leading-relaxed text-ink-soft">
            Every new piece is added to the RSS feed when it is published. There is no email
            newsletter at the moment.
          </p>
          <p className="mt-5 flex flex-wrap gap-3">
            <a href="/feed.xml" className="btn btn-primary">
              Subscribe via RSS
            </a>
            <Link href="/archive" className="btn btn-secondary">
              Browse the archive
            </Link>
          </p>
        </div>
      </section>
    </div>
  );
}
