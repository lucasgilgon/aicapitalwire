import Link from 'next/link';
import Logo from '@/components/Logo';
import { categories, legalNav, site, studio } from '@/lib/site';
import { getInfra } from '@/lib/infra';

export default async function Footer() {
  // The AI-infrastructure tracker is linked once it holds a verified project.
  const infra = (await getInfra()).proyectos.length > 0;
  return (
    <footer className="mt-20 border-t-2 border-rule-strong bg-paper-2">
      <div className="mx-auto max-w-6xl px-5 py-12">
        <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <Logo />
            <p className="mt-4 max-w-xs text-sm leading-relaxed text-ink-mute">{site.tagline}</p>
          </div>

          <nav aria-label="Sections">
            <p className="eyebrow">Sections</p>
            <ul className="mt-4 space-y-2 text-sm text-ink-soft">
              {categories.map((c) => (
                <li key={c.slug}>
                  <Link href={`/${c.slug}`} className="hover:text-ink hover:underline">
                    {c.name}
                  </Link>
                </li>
              ))}
              <li>
                <Link href="/trackers" className="hover:text-ink hover:underline">
                  Trackers
                </Link>
              </li>
              {infra && (
                <li>
                  <Link href="/ai-infrastructure" className="hover:text-ink hover:underline">
                    AI infrastructure
                  </Link>
                </li>
              )}
              <li>
                <Link href="/archive" className="hover:text-ink hover:underline">
                  Archive
                </Link>
              </li>
            </ul>
          </nav>

          <nav aria-label="About this site">
            <p className="eyebrow">The publication</p>
            <ul className="mt-4 space-y-2 text-sm text-ink-soft">
              {legalNav.map((item) => (
                <li key={item.href}>
                  <Link href={item.href} className="hover:text-ink hover:underline">
                    {item.label}
                  </Link>
                </li>
              ))}
              <li>
                <a href="/feed.xml" className="hover:text-ink hover:underline">
                  RSS
                </a>
              </li>
            </ul>
          </nav>

          <div>
            <p className="eyebrow">Get in touch</p>
            <p className="mt-4 text-sm leading-relaxed text-ink-soft">
              Tips, corrections and advertising enquiries go to one inbox.
            </p>
            <a
              href={`mailto:${site.email}`}
              className="mt-2 inline-block text-sm font-semibold text-ink underline underline-offset-2 decoration-accent"
            >
              {site.email}
            </a>
          </div>
        </div>

        <div className="mt-12 flex flex-col gap-4 border-t border-rule pt-6 text-xs leading-relaxed text-ink-mute md:flex-row md:items-start md:justify-between md:gap-10">
          <p className="max-w-3xl">
            © {new Date().getFullYear()} {site.name}. All rights reserved. Nothing on this site is
            investment advice or a recommendation to buy or sell any security. Investing involves
            the risk of losing capital. See our{' '}
            <Link href="/disclaimer" className="text-accent underline underline-offset-2">
              full disclaimer
            </Link>
            .
          </p>
          <p className="shrink-0">
            Site by{' '}
            <a
              href={studio.url}
              rel="noopener"
              target="_blank"
              className="font-semibold text-ink-soft underline underline-offset-2 decoration-accent hover:text-ink"
            >
              {studio.name}
            </a>
          </p>
        </div>
      </div>
    </footer>
  );
}
