import Link from 'next/link';
import type { Article } from '@/lib/articles';
import { categoryMap } from '@/lib/site';

export const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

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
  size = 'default',
}: {
  article: Article;
  /** `lead` is the front-page splash; `compact` is a headline-only river. */
  size?: 'lead' | 'default' | 'compact';
}) {
  const category = categoryMap[article.category];

  return (
    <article>
      {category && (
        <p className="eyebrow">
          <Link href={`/${category.slug}`} className="hover:underline">
            {category.name}
          </Link>
        </p>
      )}

      <h3
        className={
          size === 'lead' ? 't-h2 mt-2 text-balance' : size === 'compact' ? 't-h6 mt-2' : 't-h4 mt-2'
        }
      >
        <Link href={`/${article.slug}`} className="headline-link">
          {article.title}
        </Link>
      </h3>

      {size !== 'compact' && (
        <p
          className={
            size === 'lead'
              ? 'mt-3 max-w-2xl text-lg leading-relaxed text-ink-soft'
              : 'mt-2 text-[0.9375rem] leading-relaxed text-ink-soft'
          }
        >
          {article.description}
        </p>
      )}

      <p className="meta mt-3">
        {article.author && <>By {article.author} &middot; </>}
        <time dateTime={article.pubDate}>{formatDate(article.pubDate)}</time>
        {' · '}
        {article.readingMinutes} min read
        {article.type === 'evergreen' && (
          <>
            {' · '}
            <span className="font-semibold uppercase tracking-wider text-accent">Guide</span>
          </>
        )}
      </p>
    </article>
  );
}
