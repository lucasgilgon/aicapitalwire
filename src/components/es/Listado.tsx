import Link from 'next/link';
import type { Articulo } from '@/lib/articles';
import { fechaCorta, horaMadrid, seccionMap } from '@/lib/es';

/** A listing entry of the Spanish edition; the same typography as ArticleListing. */
export default function Listado({
  articulo,
  size = 'default',
}: {
  articulo: Articulo;
  size?: 'lead' | 'default' | 'compact';
}) {
  const seccion = seccionMap[articulo.category];

  return (
    <article>
      <p className="eyebrow">
        {articulo.breaking && <span className="mr-2 text-accent">Última hora</span>}
        {seccion && (
          <Link href={`/es/${seccion.slug}`} className="hover:underline">
            {seccion.name}
          </Link>
        )}
      </p>

      <h3
        className={
          size === 'lead' ? 't-h2 mt-2 text-balance' : size === 'compact' ? 't-h6 mt-2' : 't-h4 mt-2'
        }
      >
        <Link href={`/es/${articulo.slug}`} className="headline-link">
          {articulo.title}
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
          {articulo.description}
        </p>
      )}

      <p className="meta mt-3">
        {articulo.author && <>Por {articulo.author} &middot; </>}
        <time dateTime={articulo.pubDate}>
          {fechaCorta(articulo.pubDate)}
          {articulo.breaking && <>, {horaMadrid(articulo.pubDate)}</>}
        </time>
        {' · '}
        {articulo.readingMinutes} min de lectura
        {articulo.type === 'evergreen' && (
          <>
            {' · '}
            <span className="font-semibold uppercase tracking-wider text-accent">Guía</span>
          </>
        )}
      </p>
    </article>
  );
}
