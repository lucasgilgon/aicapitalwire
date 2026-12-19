import type { Metadata } from 'next';
import Link from 'next/link';
import StaticPage from '@/components/StaticPage';
import { pageMetadata } from '@/lib/seo';
import { corrections } from '@/lib/corrections';
import { site } from '@/lib/site';

export const metadata: Metadata = pageMetadata({
  title: 'Corrections',
  description: `Every material error ${site.name} has corrected, with the date and what changed.`,
  path: '/corrections/',
});

const fmt = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

export default function CorrectionsPage() {
  return (
    <StaticPage
      title="Corrections"
      intro="Every material error we have corrected, in one place, permanently."
    >
      <p>
        When we get something wrong we fix the article and record it here, with the date and a plain
        description of what changed. Entries are never removed. A publication that corrects nothing
        is not careful, it is unchecked, and a log that quietly empties itself is worth less than no
        log at all.
      </p>
      <p>
        Typographical fixes and dead links are not logged. Anything that changed the meaning of a
        sentence — a wrong figure, a misattributed quote, a mistaken claim about a company — is.
      </p>
      <p>
        Found an error? Email <a href={`mailto:${site.email}`}>{site.email}</a> with the link and
        the specific claim, and we will check it against the source.
      </p>

      <h2>The log</h2>

      {corrections.length === 0 ? (
        <p className="muted">
          No corrections have been issued yet. {site.name} began publishing in {site.foundedLabel},
          so this is a short record rather than a clean one — treat it as a commitment, not a
          credential.
        </p>
      ) : (
        <dl className="faq">
          {corrections.map((correction) => (
            <div key={`${correction.date}-${correction.href}`}>
              <dt>
                <Link href={correction.href}>{correction.title}</Link>
              </dt>
              <dd>
                <span className="muted">{fmt(correction.date)}</span> — {correction.what}
              </dd>
            </div>
          ))}
        </dl>
      )}

      <p>
        Our full standards, including how we source and how we handle conflicts of interest, are set
        out in the <Link href="/editorial-policy">editorial policy</Link>.
      </p>
    </StaticPage>
  );
}
