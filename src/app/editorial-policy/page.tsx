import type { Metadata } from 'next';
import Link from 'next/link';
import StaticPage from '@/components/StaticPage';
import { pageMetadata } from '@/lib/seo';
import { author, site } from '@/lib/site';

export const metadata: Metadata = pageMetadata({
  title: 'Editorial Policy',
  description: `How ${site.name} sources, verifies, corrects and funds its reporting.`,
  path: '/editorial-policy/',
});

export default function EditorialPolicyPage() {
  return (
    <StaticPage
      title="Editorial Policy"
      intro="The standards every article on this site is held to."
      updated="6 September 2026"
    >
      <h2>Who decides what we publish</h2>
      <p>
        {site.name} is independently owned and edited. {author.name} makes every editorial decision.
        No advertiser, affiliate partner, company or investor has any say over what we cover or what
        we conclude.
      </p>

      <h2>Sourcing</h2>
      <p>
        We prefer primary sources: company filings, earnings calls and transcripts, regulator and
        central bank publications, official trade and customs data, and named on-the-record
        interviews. Where we rely on a third-party estimate — a broker forecast, a research house
        number — we name the source and the date, so you can judge it yourself.
      </p>
      <p>
        We do not publish claims we cannot attribute. Where a fact is contested, we say who disputes
        it. Where we are speculating, we label it as analysis rather than fact.
      </p>

      <h2>Analysis versus fact</h2>
      <p>
        Much of what we publish is interpretation: what a policy change means for a supply chain,
        which companies are exposed, what a valuation implies. That is opinion, and it is signposted
        as such. Every investment thesis on this site is published with the case against it, because
        an argument you cannot falsify is not analysis.
      </p>

      <h2>Accuracy and review</h2>
      <p>
        Figures are checked against the original document before publication. Prices, market caps
        and multiples are stamped with the date they were taken. Articles that depend on
        fast-moving data carry an update date when they are revised.
      </p>

      <h2>Corrections</h2>
      <p>
        We correct errors openly. A material error — a wrong number, a misattributed quote, a
        mistaken claim about a company — is fixed in the article and noted at the foot of it with
        the date and what changed. We do not silently delete or rewrite published claims. Trivial
        fixes such as typos are made without a note.
      </p>
      <p>
        Every material correction is also published in our public{' '}
        <Link href="/corrections">corrections log</Link>, permanently. Report an error to{' '}
        <a href={`mailto:${site.email}`}>{site.email}</a> with the article link and the specific
        claim.
      </p>

      <h2>Conflicts of interest</h2>
      <p>
        Our author may hold positions in securities we write about. Where a holding is material to
        an article, it is disclosed inside that article. We do not accept payment, equity or any
        other consideration in exchange for covering a company, and we do not trade against a
        position we have just published on.
      </p>

      <h2>Advertising and affiliates</h2>
      <p>
        The site is funded by display advertising and, occasionally, affiliate commissions on tools
        we review. Ad placement is automated and advertisers receive no advance sight of editorial.
        Any article containing affiliate links discloses it at the top. The full commercial position
        is set out in our <Link href="/disclaimer">disclaimer</Link>.
      </p>

      <h2>Use of AI</h2>
      <p>
        Research, drafting and editing are done by a human. We use software for data collection and
        for checking prose, but every published article is read, verified and signed off by{' '}
        {author.name}. We do not publish machine-generated text unreviewed, and we do not publish
        articles with no named author.
      </p>

      <h2>Independence from sources</h2>
      <p>
        We accept no paid travel, gifts or hospitality from companies we cover. Briefings from
        companies are treated as claims to be checked, not as facts.
      </p>

      <h2>What we are not</h2>
      <p>
        {site.name} is journalism, not advice. We are not a registered investment adviser or
        broker-dealer, we do not know your circumstances, and nothing we publish is a personal
        recommendation. See the <Link href="/disclaimer">disclaimer</Link> for the full risk
        warning.
      </p>
    </StaticPage>
  );
}
