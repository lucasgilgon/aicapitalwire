import type { Metadata } from 'next';
import Link from 'next/link';
import StaticPage from '@/components/StaticPage';
import { pageMetadata } from '@/lib/seo';
import JsonLd from '@/components/JsonLd';
import { author, categories, site } from '@/lib/site';

export const metadata: Metadata = pageMetadata({
  title: 'About',
  description: `Who writes ${site.name}, what it covers, and how it makes money.`,
  path: '/about/',
});

export default function AboutPage() {
  return (
    <>
      <StaticPage title={`About ${site.name}`} intro={site.tagline}>
        <h2>What this publication is</h2>
        <p>
          {site.name} covers the point where artificial intelligence, global capital and geopolitics
          meet. Most coverage of these subjects stops at the headline. We carry it through to the
          part that matters to an investor: which companies are exposed, through which part of the
          supply chain, on what timeline, and at what valuation.
        </p>
        <p>
          Every article is written to be useful to someone deciding whether to commit capital. That
          means tickers, numbers and sources, and an explicit bear case alongside the bull case. It
          also means saying when we do not know.
        </p>

        <h2>What we cover</h2>
        <ul>
          {categories.map((c) => (
            <li key={c.slug}>
              <Link href={`/${c.slug}`}>
                <strong>{c.name}</strong>
              </Link>{' '}
              — {c.description}
            </li>
          ))}
        </ul>

        <h2 id="author">Who writes it</h2>
        <p>{author.bio}</p>
        <p>
          Contact him at <a href={`mailto:${site.email}`}>{site.email}</a> or on{' '}
          <a href={author.linkedin} rel="noopener noreferrer" target="_blank">
            LinkedIn
          </a>
          .
        </p>

        <h2>How we make money</h2>
        <p>
          The site is free to read and is funded by display advertising and, in a small number of
          reviews, affiliate commissions. Neither buys editorial influence: advertisers get no
          advance sight of what we publish, and no company can pay to be covered or covered
          favourably. The arrangement is set out in full in our{' '}
          <Link href="/disclaimer">disclaimer</Link>.
        </p>

        <h2>How we work</h2>
        <p>
          Our sourcing standards, correction process and conflict-of-interest rules are published in
          our <Link href="/editorial-policy">editorial policy</Link>. If you find an error, tell us
          and we will fix it on the record.
        </p>

        <h2>Founded</h2>
        <p>
          {site.name} has published independently since {site.foundedLabel}.
        </p>
      </StaticPage>

      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'AboutPage',
          url: `${site.url}/about/`,
          name: `About ${site.name}`,
          mainEntity: { '@id': `${site.url}/#organization` },
        }}
      />
    </>
  );
}
