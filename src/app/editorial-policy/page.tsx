import type { Metadata } from 'next';
import Link from 'next/link';
import StaticPage from '@/components/StaticPage';
import { getArticles } from '@/lib/articles';
import { pageMetadata } from '@/lib/seo';
import { author, dataDesk, site } from '@/lib/site';

export const metadata: Metadata = pageMetadata({
  title: 'Editorial Policy',
  description: `How ${site.name} sources, verifies, corrects and funds its reporting.`,
  path: '/editorial-policy/',
});

export default async function EditorialPolicyPage() {
  // The data-desk paragraph describes something that exists, not a plan: it
  // appears once the first unreviewed note has been published.
  const automated = (await getArticles()).some((a) => a.automated);

  return (
    <StaticPage
      title="Editorial Policy"
      intro="The standards every article on this site is held to."
      updated="18 December 2026"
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

      <h2 id="use-of-ai">Use of AI</h2>
      <p>
        Since December 2026, some of our articles are drafted with AI. An editorial pipeline built
        on Anthropic’s Claude watches primary sources — company filings with the SEC, the Federal
        Register, the Federal Reserve, the U.S. Energy Information Administration, the U.S. Trade
        Representative and our own data trackers — and proposes a story when one of them publishes
        something that matters for investors.
      </p>
      <p>
        The draft is written from a fact sheet in which every fact is tied to the document it came
        from, and from nothing else. Before anyone sees it, software checks every figure in the
        draft against that fact sheet and every link against the sources actually consulted, and a
        separate AI check reads it claim by claim for anything unsupported, overstated or one-sided.
        A draft that fails reaches the editor marked as blocked and cannot run as it stands. One
        that passes still goes to {author.name}, who reads
        it, edits it where needed and decides whether it runs; nothing drafted this way reaches the
        site without that decision. These articles say so at the top, and their sources are listed
        at the end.
      </p>
      <p>
        Their covers are typographic cards with the headline, not generated pictures. The
        illustrations on our older articles are AI-generated and are labelled as such.
      </p>
      {automated ? (
        <p id="data-desk">
          The one exception is the {dataDesk.name}: short notes published when one of our data
          trackers moves sharply. Every figure in them comes from the tracker, which reads its
          primary source directly. They are written and checked by software and published without an
          editor’s review, under the desk’s name rather than a person’s, and they say so at the top.
          We switched this on only after a long run of drafts that needed no editing. Everything
          else on the site has been read and approved by {author.name}.
        </p>
      ) : (
        <p id="data-desk">
          We do not publish machine-generated text without an editor’s review, and we do not publish
          articles with no named author.
        </p>
      )}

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
