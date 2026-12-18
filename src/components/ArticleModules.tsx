import Link from 'next/link';
import { renderInline, type Article, type Heading } from '@/lib/articles';
import type { Correction } from '@/lib/corrections';
import { formatDate, formatDateLong } from '@/lib/format';

/*
 * The optional, structured parts of an article. Every one of them renders
 * only when its frontmatter field has content: an empty module is never
 * shown, and none is ever filled in automatically.
 */

const Inline = ({ text }: { text: string }) => (
  <span dangerouslySetInnerHTML={{ __html: renderInline(text) }} />
);

export function AffiliateDisclosure({ text }: { text?: string }) {
  if (!text) return null;
  return (
    <p className="module-note mt-6">
      <strong>Disclosure.</strong> {text}{' '}
      <Link href="/disclaimer" className="text-link font-normal">
        How we handle commercial links
      </Link>
      .
    </p>
  );
}

export function KeyTakeaways({ items }: { items: string[] }) {
  if (!items.length) return null;
  return (
    <section aria-labelledby="key-takeaways" className="module mt-8">
      <h2 id="key-takeaways" className="module-label">
        Key takeaways
      </h2>
      <ul className="module-list">
        {items.map((item) => (
          <li key={item}>
            <Inline text={item} />
          </li>
        ))}
      </ul>
    </section>
  );
}

const listModules = [
  { key: 'investmentImplications', id: 'investment-implications', label: 'Investment implications' },
  { key: 'risks', id: 'risks-and-counterarguments', label: 'Risks and counterarguments' },
  { key: 'watchNext', id: 'what-to-watch-next', label: 'What to watch next' },
] as const;

/** The closing apparatus of an analysis: implications, the case against, signposts. */
export function ClosingModules({ article }: { article: Article }) {
  const present = listModules.filter((m) => article[m.key].length > 0);
  if (!present.length) return null;
  return (
    <div className="mt-12 space-y-8">
      {present.map((m) => (
        <section key={m.key} aria-labelledby={m.id} className={`module module-${m.key}`}>
          <h2 id={m.id} className="module-label">
            {m.label}
          </h2>
          <ul className="module-list">
            {article[m.key].map((item) => (
              <li key={item}>
                <Inline text={item} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

export function Sources({ sources }: { sources: Article['sources'] }) {
  if (!sources.length) return null;
  return (
    <section aria-labelledby="sources" className="mt-12 border-t border-rule pt-5">
      <h2 id="sources" className="module-label">
        Sources
      </h2>
      <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm leading-relaxed text-ink-soft marker:text-ink-mute">
        {sources.map((s, i) => (
          <li key={`${s.title}-${i}`}>
            {s.url ? (
              <a href={s.url} rel="noopener noreferrer" className="text-link font-normal">
                {s.title}
              </a>
            ) : (
              s.title
            )}
            {s.publisher && <>, {s.publisher}</>}
            {s.date && (
              <>
                , <time dateTime={s.date}>{formatDate(s.date)}</time>
              </>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}

/**
 * Corrections from the public log and the article's own update notes, in one
 * dated list at the foot of the piece. The byline links here.
 */
export function Revisions({
  notes,
  corrections,
}: {
  notes: Article['updateNotes'];
  corrections: Correction[];
}) {
  if (!notes.length && !corrections.length) return null;
  return (
    <section aria-labelledby="revisions" className="mt-12 border-t border-rule pt-5">
      <h2 id="revisions" className="module-label">
        {corrections.length ? 'Corrections and updates' : 'Updates'}
      </h2>
      <ul className="mt-3 space-y-4 text-sm leading-relaxed text-ink-soft">
        {corrections.map((c) => (
          <li key={`c-${c.date}`}>
            <p className="meta">
              <span className="font-semibold text-flag">Correction</span>
              <span className="sep" aria-hidden="true">·</span>
              <time dateTime={c.date}>{formatDateLong(c.date)}</time>
            </p>
            <p className="mt-1">
              {c.what}{' '}
              <Link href="/corrections" className="text-link font-normal">
                Corrections log
              </Link>
            </p>
          </li>
        ))}
        {notes.map((n) => (
          <li key={`n-${n.date}-${n.note.slice(0, 20)}`}>
            <p className="meta">
              <span className="font-semibold text-ink">Update</span>
              <span className="sep" aria-hidden="true">·</span>
              <time dateTime={n.date}>{formatDateLong(n.date)}</time>
            </p>
            <p className="mt-1">
              <Inline text={n.note} />
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * The in-page contents list. On wide screens it sits in the margin and stays
 * in view; on narrow ones it collapses into a disclosure above the body, so
 * it never pushes the opening of the piece below the fold.
 */
export function Contents({ headings, variant }: { headings: Heading[]; variant: 'rail' | 'inline' }) {
  const list = (
    <ol className="toc-list">
      {headings.map((h) => (
        <li key={h.id}>
          <a href={`#${h.id}`}>{h.text}</a>
        </li>
      ))}
    </ol>
  );

  if (variant === 'rail') {
    return (
      <nav aria-label="In this article" className="toc">
        <p className="module-label">In this article</p>
        {list}
      </nav>
    );
  }

  return (
    <details className="toc toc-inline mt-8">
      <summary>
        <span className="module-label">In this article</span>
        <span className="meta">{headings.length} sections</span>
      </summary>
      <nav aria-label="In this article">{list}</nav>
    </details>
  );
}
