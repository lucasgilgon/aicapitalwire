import Logo from '@/components/Logo';
import MarketTicker from '@/components/MarketTicker';
import SiteNav from '@/components/SiteNav';
import { getArticles, getArticulos } from '@/lib/articles';
import { edicion } from '@/lib/es';
import { nav, site, utilityNav } from '@/lib/site';

/**
 * The masthead: publication name, its one-line promise, the sections.
 *
 * Deliberately not sticky and not blurred. A translucent bar that follows you
 * down the page is an app chrome pattern; a masthead is printed once at the
 * top and then gets out of the way of the reading.
 *
 * It carries no date. The previous "Last updated" line was the date of the
 * newest article, which stopped being true the first time a tracker refreshed
 * without a new article — every date on the site now sits beside the thing it
 * describes.
 */
export default async function Header() {
  const articles = await getArticles();
  const sectionOf = Object.fromEntries(articles.map((a) => [a.slug, `/${a.category}`]));
  // The Spanish edition is linked once it has something to read.
  const spanish = (await getArticulos()).length >= edicion.minimoParaIndexar;
  const utility = spanish
    ? [...utilityNav, { href: '/es', label: 'Español', lang: 'es' }]
    : [...utilityNav];

  return (
    <header className="border-b-2 border-rule-strong bg-paper">
      <div className="mx-auto w-full max-w-page px-5">
        <SiteNav
          logo={<Logo />}
          tagline={site.tagline}
          items={nav}
          utility={utility}
          sectionOf={sectionOf}
        />
      </div>
      <MarketTicker />
    </header>
  );
}
