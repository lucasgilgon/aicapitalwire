import type { Metadata } from 'next';
import Link from 'next/link';
import StaticPage from '@/components/StaticPage';
import { pageMetadata } from '@/lib/seo';
import { site } from '@/lib/site';

export const metadata: Metadata = pageMetadata({
  title: 'Disclaimer',
  description: `${site.name} publishes financial journalism and analysis, not investment advice. Read the full risk warning and affiliate disclosure.`,
  path: '/disclaimer/',
});

export default function DisclaimerPage() {
  return (
    <StaticPage
      title="Disclaimer"
      intro="Read this before you act on anything published here."
      updated="6 September 2026"
    >
      <div className="warning">
        <p>
          <strong>Nothing on this site is investment advice.</strong> {site.name} publishes
          journalism and analysis for a general audience. We are not a registered investment
          adviser, broker-dealer or financial planner in any jurisdiction, and nothing we publish
          is a personal recommendation to buy, sell or hold any security.
        </p>
      </div>

      <h2>No advice, no suitability assessment</h2>
      <p>
        Our articles do not take account of your objectives, financial situation, tax position or
        risk tolerance, because we do not know them. A position that is sensible for one investor
        can be ruinous for another. Before you act, do your own research and consider taking advice
        from a professional licensed in your country.
      </p>

      <h2>Risk warning</h2>
      <p>
        Investing carries the risk of losing some or all of your capital. Equities, exchange-traded
        funds, commodities and derivatives can fall sharply and without warning. Past performance
        is not a reliable indicator of future results. Leveraged and derivative products can produce
        losses that exceed the amount you deposit. Currency movements can amplify losses on foreign
        assets.
      </p>

      <h2>Accuracy and timeliness</h2>
      <p>
        Prices, valuations, forecasts and analyst targets quoted in our articles were accurate to
        the best of our knowledge on the date of publication and go stale quickly. Figures sourced
        from third parties may contain errors we cannot detect. We correct material mistakes openly,
        as described in our <Link href="/editorial-policy">editorial policy</Link>, but we make no
        warranty that any content is current, complete or error-free.
      </p>

      <h2>Forward-looking statements</h2>
      <p>
        Analysis of what may happen to a company, a sector or a market is opinion, not fact. It
        depends on assumptions that may prove wrong. Treat every scenario, target and projection on
        this site as one view among many.
      </p>

      <h2>Affiliate disclosure</h2>
      <p>
        Some articles contain affiliate links. If you sign up for a product through one of them, we
        may earn a commission at no additional cost to you. We only write about tools we consider
        genuinely useful, and a commercial relationship never buys a favourable review. Any article
        containing affiliate links says so at the top.
      </p>

      <h2>Advertising</h2>
      <p>
        This site carries third-party advertising. Advertisers have no influence over what we
        publish and no advance sight of it. See our <Link href="/privacy">privacy policy</Link> for
        how advertising cookies work and how to opt out.
      </p>

      <h2>Holdings and conflicts</h2>
      <p>
        Our author may hold positions in securities discussed on this site. Where a position is
        material to an article, it is disclosed within that article. We do not accept payment to
        cover a specific company or security.
      </p>

      <h2>Limitation of liability</h2>
      <p>
        To the fullest extent permitted by law, {site.name} and its author accept no liability for
        any loss or damage arising from reliance on anything published here. You use this site, and
        make investment decisions, entirely at your own risk.
      </p>

      <h2>Questions</h2>
      <p>
        Write to <a href={`mailto:${site.email}`}>{site.email}</a>.
      </p>
    </StaticPage>
  );
}
