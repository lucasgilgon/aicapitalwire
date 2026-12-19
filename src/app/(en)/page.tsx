import type { Metadata } from "next";
import Link from "next/link";
import { getArticles, getArticulos } from "@/lib/articles";
import { edicion } from "@/lib/es";
import { categories, site } from "@/lib/site";
import ArticleListing from "@/components/ArticleListing";
import TerminalBand from "@/components/TerminalBand";
import TerminalCard from "@/components/TerminalCard";

/** The two front pages are the two editions of one publication; once the Spanish one has content, each points at the other. */
export async function generateMetadata(): Promise<Metadata> {
  const spanish = (await getArticulos()).length >= edicion.minimoParaIndexar;
  return {
    alternates: {
      canonical: "/",
      ...(spanish
        ? { languages: { en: "/", es: "/es/", "x-default": "/" } }
        : {}),
      types: { "application/rss+xml": `${site.url}/feed.xml` },
    },
  };
}

/**
 * The front page.
 *
 * No hero, no claim, no pair of call-to-action buttons — the first thing on
 * the page is the lead story, because that is the product. The hierarchy is
 * carried by headline size and hairline rules rather than by a grid of
 * identically-weighted cards, so the reader can tell at a glance which piece
 * the desk thinks matters most.
 */
export default async function HomePage() {
  const articles = await getArticles();
  const [lead, ...rest] = articles;
  const secondary = rest.slice(0, 2);
  const rail = rest.slice(2, 8);
  const guides = articles.filter((a) => a.type === "evergreen").slice(0, 4);

  return (
    <div className="mx-auto w-full max-w-6xl px-5">
      <section className="py-10 lg:grid lg:grid-cols-12 lg:gap-10">
        <div className="lg:col-span-8 lg:border-r lg:border-rule lg:pr-10">
          {lead && <ArticleListing article={lead} size="lead" />}

          {secondary.length > 0 && (
            <div className="mt-10 grid gap-8 border-t border-rule pt-8 sm:grid-cols-2 sm:gap-x-8">
              {secondary.map((article) => (
                <ArticleListing key={article.slug} article={article} />
              ))}
            </div>
          )}
        </div>

        <aside className="mt-12 lg:col-span-4 lg:mt-0">
          <div className="mb-10 hidden lg:block">
            <TerminalCard />
          </div>
          {rail.length > 0 && (
            <>
              <h2 className="section-head eyebrow">Also this month</h2>
              <ul className="mt-4 divide-y divide-rule border-t border-rule">
                {rail.map((article) => (
                  <li key={article.slug} className="py-4">
                    <ArticleListing article={article} size="compact" />
                  </li>
                ))}
              </ul>
            </>
          )}
        </aside>
      </section>

      <TerminalBand />

      {guides.length > 0 && (
        <section className="border-t-2 border-rule-strong py-10">
          <h2 className="eyebrow">Investor guides</h2>
          <p className="meta mt-1">Reference pieces we keep current.</p>
          <ul className="mt-6 grid gap-x-10 gap-y-6 sm:grid-cols-2">
            {guides.map((article) => (
              <li key={article.slug} className="border-t border-rule pt-4">
                <Link href={`/${article.slug}`} className="t-h6 headline-link">
                  {article.title}
                </Link>
                <p className="mt-1.5 line-clamp-2 text-sm text-ink-mute">
                  {article.description}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="border-t-2 border-rule-strong py-10">
        <h2 className="eyebrow">Sections</h2>
        <div className="mt-6 grid gap-x-10 gap-y-8 sm:grid-cols-2">
          {categories.map((category) => (
            <div key={category.slug} className="border-t border-rule pt-4">
              <h3 className="t-h6">
                <Link href={`/${category.slug}`} className="headline-link">
                  {category.name}
                </Link>
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-ink-mute">
                {category.description}
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
