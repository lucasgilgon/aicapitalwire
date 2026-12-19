import Link from 'next/link';
import Logo from '@/components/Logo';
import { author, categories, legalNav, site, studio } from '@/lib/site';
import { getInfra } from '@/lib/infra';

const linkClass = 'inline-block py-1 hover:text-ink hover:underline';

export default async function Footer() {
  // The AI-infrastructure tracker is linked once it holds a verified project.
  const infra = (await getInfra()).proyectos.length > 0;
  return (
    <footer className="mt-20 border-t-2 border-rule-strong bg-paper-2">
      <div className="mx-auto max-w-page px-5 py-12">
        <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-[1.3fr_1fr_1fr_1fr]">
          <div>
            <Logo />
            <p className="mt-4 max-w-xs text-sm leading-relaxed text-ink-soft">{site.description}</p>
          </div>

          <nav aria-label="Sections" id="footer-nav">
            <h2 className="eyebrow">Sections</h2>
            <ul className="mt-3 text-sm text-ink-soft">
              {categories.map((c) => (
                <li key={c.slug}>
                  <Link href={`/${c.slug}`} className={linkClass}>
                    {c.name}
                  </Link>
                </li>
              ))}
              <li>
                <Link href="/trackers" className={linkClass}>
                  Trackers
                </Link>
              </li>
              {infra && (
                <li>
                  <Link href="/ai-infrastructure" className={linkClass}>
                    AI infrastructure
                  </Link>
                </li>
              )}
              <li>
                <Link href="/archive" className={linkClass}>
                  Archive
                </Link>
              </li>
            </ul>
          </nav>

          <nav aria-label="The publication">
            <h2 className="eyebrow">The publication</h2>
            <ul className="mt-3 text-sm text-ink-soft">
              {legalNav.map((item) => (
                <li key={item.href}>
                  <Link href={item.href} className={linkClass}>
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          <div>
            <h2 className="eyebrow">Contact &amp; follow</h2>
            <p className="mt-3 text-sm leading-relaxed text-ink-soft">
              Tips, corrections and advertising enquiries go to one inbox:
            </p>
            <a href={`mailto:${site.email}`} className="text-link mt-1 inline-block text-sm">
              {site.email}
            </a>
            <ul className="mt-4 text-sm text-ink-soft">
              <li>
                <a href="/feed.xml" className={linkClass}>
                  RSS feed
                </a>
              </li>
              <li>
                <a href={author.twitter} rel="noopener noreferrer" className={linkClass}>
                  X (Twitter)
                </a>
              </li>
              <li>
                <a href={author.linkedin} rel="noopener noreferrer" className={linkClass}>
                  LinkedIn
                </a>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-12 flex flex-col gap-4 border-t border-rule pt-6 text-xs leading-relaxed text-ink-mute md:flex-row md:items-start md:justify-between md:gap-10">
          <p className="max-w-3xl">
            © {new Date().getFullYear()} {site.name}. Published independently since{' '}
            {site.foundedLabel}. Nothing on this site is investment advice or a recommendation to
            buy or sell any security, and investing involves the risk of losing capital. Read the{' '}
            <Link href="/disclaimer" className="text-link font-normal">
              disclaimer
            </Link>
            .
          </p>
          <p className="shrink-0">
            Site by{' '}
            <a href={studio.url} rel="noopener" className="text-link font-normal">
              {studio.name}
            </a>
          </p>
        </div>
      </div>
    </footer>
  );
}
