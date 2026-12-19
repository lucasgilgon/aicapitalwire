import Link from 'next/link';
import Logo from '@/components/Logo';
import MarketTicker from '@/components/MarketTicker';
import { getArticles, getArticulos } from '@/lib/articles';
import { edicion } from '@/lib/es';
import { nav, site } from '@/lib/site';

/**
 * The masthead block: dateline, publication name, section rule.
 *
 * Deliberately not sticky and not blurred. A translucent bar that follows you
 * down the page is an app chrome pattern; a masthead is printed once at the
 * top and then gets out of the way of the reading.
 */
export default async function Header() {
  const articles = await getArticles();
  // The Spanish edition is linked once it has something to read.
  const spanish = (await getArticulos()).length >= edicion.minimoParaIndexar;

  // A dateline has to be true. This is the last time the desk actually
  // published, not the build date dressed up as "today".
  const lastPublished = articles[0]?.pubDate;

  return (
    <header className="border-b-2 border-rule-strong bg-paper">
      <div className="mx-auto w-full max-w-6xl px-5">
        <div className="flex items-center justify-between gap-4 border-b border-rule py-2">
          <p className="meta">
            {lastPublished ? (
              <>
                Last updated{' '}
                <time dateTime={lastPublished}>
                  {new Date(lastPublished).toLocaleDateString('en-GB', {
                    day: 'numeric',
                    month: 'long',
                    year: 'numeric',
                    timeZone: 'UTC',
                  })}
                </time>
              </>
            ) : (
              site.tagline
            )}
          </p>
          <p className="meta flex items-center gap-4">
            <Link href="/about" className="hover:text-ink">
              About
            </Link>
            <Link href="/contact" className="hover:text-ink">
              Contact
            </Link>
            <a href="/feed.xml" className="hover:text-ink">
              RSS
            </a>
            {spanish && (
              <Link href="/es" hrefLang="es" lang="es" className="font-semibold hover:text-ink">
                Español
              </Link>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3 py-5">
          <Logo />
          <p className="meta max-w-xs text-right sm:text-left">{site.tagline}</p>
        </div>

        <nav aria-label="Sections" className="border-t border-rule">
          <ul className="-mx-3 flex flex-wrap items-center py-2">
            {nav.map((item) => (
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
      <MarketTicker />
    </header>
  );
}
