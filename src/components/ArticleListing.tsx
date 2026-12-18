import Link from 'next/link';
import { formatLabel, lastChanged, type Article, type ArticleFormat } from '@/lib/articles';
import { formatDate, differentDay } from '@/lib/format';
import { categoryMap } from '@/lib/site';

/** Kept for the pages that imported it from here. */
export { formatDate };

/**
 * The format of a piece, as a label. Analysis is the default and reads as
 * plain text; guides and reviews are boxed so they stand apart in a list.
 */
export function FormatLabel({ format, always = false }: { format: ArticleFormat; always?: boolean }) {
  if (format === 'analysis' && !always) return null;
  return <span className={`format format-${format}`}>{formatLabel[format]}</span>;
}

/**
 * Section kicker plus, for guides and reviews, the format label. On a
 * section's own page the section name would repeat on every row, so it can be
 * left out; the kicker then renders only if there is a format to show.
 */
export function Kicker({
  article,
  link = true,
  showCategory = true,
}: {
  article: Article;
  link?: boolean;
  showCategory?: boolean;
}) {
  const category = showCategory ? categoryMap[article.category] : undefined;
  if (!category && article.format === 'analysis') return null;
  return (
    <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
      {category &&
        (link ? (
          <Link href={`/${category.slug}`} className="eyebrow hover:underline">
            {category.name}
          </Link>
        ) : (
          <span className="eyebrow">{category.name}</span>
        ))}
      <FormatLabel format={article.format} />
    </p>
  );
}

/**
 * Date line for a listing. Guides are reference pieces, so the date that
 * matters is when they last changed; analysis is dated by publication.
 */
function Dateline({ article, author }: { article: Article; author?: boolean }) {
  const revised = article.format !== 'analysis' && differentDay(lastChanged(article), article.pubDate);
  return (
    <p className="meta mt-3">
      {author && article.author && (
        <>
          {article.author}
          <span className="sep" aria-hidden="true">·</span>
        </>
      )}
      {revised ? (
        <>
          Updated <time dateTime={lastChanged(article)}>{formatDate(lastChanged(article))}</time>
        </>
      ) : (
        <time dateTime={article.pubDate}>{formatDate(article.pubDate)}</time>
      )}
      <span className="sep" aria-hidden="true">·</span>
      {article.readingMinutes} min read
    </p>
  );
}

type Size = 'lead' | 'feature' | 'standard' | 'compact';

const titleClass: Record<Size, string> = {
  lead: 't-h1 mt-3',
  feature: 't-h4 mt-2',
  standard: 't-h4 mt-2',
  compact: 't-h6 mt-1.5',
};

/**
 * A listing entry, set as type on paper rather than as a card.
 *
 * There is deliberately no thumbnail. The archive's art is AI-generated, and
 * a wall of synthetic imagery is the single loudest signal that a publication
 * is automated — so the front page argues with headlines, which is also what
 * every serious analysis desk does.
 */
export default function ArticleListing({
  article,
  size = 'standard',
  as: Heading = 'h3',
  showAuthor = false,
}: {
  article: Article;
  size?: Size;
  /** The heading level, so every page keeps an unbroken outline. */
  as?: 'h2' | 'h3';
  showAuthor?: boolean;
}) {
  return (
    <article>
      <Kicker article={article} />
      <Heading className={titleClass[size]}>
        <Link href={`/${article.slug}`} className="headline-link">
          {article.title}
        </Link>
      </Heading>

      {size !== 'compact' && (
        <p
          className={
            size === 'lead'
              ? 'dek mt-4 max-w-2xl'
              : 'mt-2 text-[0.9375rem] leading-relaxed text-ink-soft'
          }
        >
          {article.description}
        </p>
      )}

      <Dateline article={article} author={showAuthor} />
    </article>
  );
}

/**
 * A row in a chronological list: the date set apart in its own column, so the
 * order of the list is legible at a glance and a gap in publishing is not
 * disguised.
 */
export function ArticleRow({
  article,
  as: Heading = 'h3',
  showCategory = true,
}: {
  article: Article;
  as?: 'h2' | 'h3';
  /** False on a section page, where every row shares the section. */
  showCategory?: boolean;
}) {
  return (
    <article className="grid gap-x-8 gap-y-1 md:grid-cols-[8rem_1fr]">
      <p className="meta pt-0.5">
        <time dateTime={article.pubDate}>{formatDate(article.pubDate)}</time>
      </p>
      <div className="max-w-2xl">
        <Kicker article={article} showCategory={showCategory} />
        <Heading className="t-h5 mt-1.5 first:mt-0">
          <Link href={`/${article.slug}`} className="headline-link">
            {article.title}
          </Link>
        </Heading>
        <p className="mt-1.5 line-clamp-3 text-[0.9375rem] leading-relaxed text-ink-soft md:line-clamp-2">
          {article.description}
        </p>
        <p className="meta mt-2">{article.readingMinutes} min read</p>
      </div>
    </article>
  );
}
