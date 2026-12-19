import Link from 'next/link';
import { Isotype } from '@/components/Logo';
import MarketTicker from '@/components/MarketTicker';
import { getArticulos } from '@/lib/articles';
import { edicion, fechaLarga, navEs } from '@/lib/es';
import { site } from '@/lib/site';

/** The masthead of the Spanish edition: the same printed masthead, in Spanish, linking home to /es/. */
export default async function Cabecera() {
  const articulos = await getArticulos();
  const ultima = articulos[0]?.pubDate;

  return (
    <header className="border-b-2 border-rule-strong bg-paper">
      <div className="mx-auto w-full max-w-6xl px-5">
        <div className="flex items-center justify-between gap-4 border-b border-rule py-2">
          <p className="meta">
            {ultima ? (
              <>
                Actualizado el <time dateTime={ultima}>{fechaLarga(ultima)}</time>
              </>
            ) : (
              edicion.tagline
            )}
          </p>
          <p className="meta flex items-center gap-4">
            <Link href="/es/politica-editorial" className="hover:text-ink">
              Cómo trabajamos
            </Link>
            <a href="/es/feed.xml" className="hover:text-ink">
              RSS
            </a>
            <Link href="/" hrefLang="en" lang="en" className="font-semibold hover:text-ink">
              English
            </Link>
          </p>
        </div>

        <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3 py-5">
          <Link href="/es" className="flex items-center gap-2.5 text-ink" aria-label={`${site.name}, portada en español`}>
            <Isotype className="h-8 w-8" />
            <span className="font-display text-xl font-semibold tracking-[-0.02em] sm:text-2xl">
              AI Capital Wire
            </span>
            <span className="eyebrow self-end pb-1 text-accent">ES</span>
          </Link>
          <p className="meta max-w-xs text-right sm:text-left">{edicion.tagline}</p>
        </div>

        <nav aria-label="Secciones" className="border-t border-rule">
          <ul className="-mx-3 flex flex-wrap items-center py-2">
            {navEs.map((item) => (
              <li key={item.href}>
                {item.href === '/terminal' ? (
                  // The terminal is a static app in public/, outside the router: a plain link, full page load.
                  // eslint-disable-next-line @next/next/no-html-link-for-pages
                  <a
                    href="/terminal/"
                    className="block px-3 py-1 text-sm font-semibold text-ink-soft transition-colors hover:text-accent"
                  >
                    {item.label}
                  </a>
                ) : (
                  <Link
                    href={item.href}
                    className="block px-3 py-1 text-sm font-semibold text-ink-soft transition-colors hover:text-accent"
                  >
                    {item.label}
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </nav>
      </div>
      <MarketTicker lang="es" />
    </header>
  );
}
