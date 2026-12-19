import type { Metadata } from 'next';
import StaticPage from '@/components/StaticPage';
import { pageMetadata } from '@/lib/seo';
import JsonLd from '@/components/JsonLd';
import { author, site } from '@/lib/site';

export const metadata: Metadata = pageMetadata({
  title: 'Contact',
  description: `How to reach ${site.name} about corrections, tips, advertising or press enquiries.`,
  path: '/contact/',
});

export default function ContactPage() {
  return (
    <>
      <StaticPage title="Contact" intro="One inbox, read by the person who writes the site.">
        <p>
          Email <a href={`mailto:${site.email}`}>{site.email}</a>. You can also reach {author.name}{' '}
          on{' '}
          <a href={author.linkedin} rel="noopener noreferrer" target="_blank">
            LinkedIn
          </a>
          .
        </p>

        <h2>Corrections</h2>
        <p>
          If you believe something we published is wrong, send the article link and the specific
          claim you are disputing, with a source if you have one. We check every report and correct
          material errors on the record, as set out in our editorial policy.
        </p>

        <h2>Story tips</h2>
        <p>
          Documents, filings and data are welcome. Tell us what you are sending and why it matters.
          We do not publish anything on the strength of a single anonymous claim, and we will say so
          if we cannot verify it.
        </p>

        <h2>Advertising</h2>
        <p>
          For display advertising or sponsorship, write with the word &ldquo;advertising&rdquo; in
          the subject line. Advertisers get no influence over editorial and no advance sight of what
          we publish.
        </p>

        <h2>Press and permissions</h2>
        <p>
          Quote us with a link. For syndication, republication or interview requests, email us
          first.
        </p>

        <h2>Privacy and data requests</h2>
        <p>
          Access, correction and erasure requests go to the same address and are handled as
          described in our privacy policy.
        </p>

        <h2>What we do not do</h2>
        <p>
          We do not give personal investment advice, review portfolios, or answer questions about
          whether to buy or sell a specific security. Nothing we publish is a recommendation.
        </p>
      </StaticPage>

      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'ContactPage',
          url: `${site.url}/contact/`,
          name: `Contact ${site.name}`,
          mainEntity: {
            '@type': 'Organization',
            '@id': `${site.url}/#organization`,
            email: site.email,
          },
        }}
      />
    </>
  );
}
