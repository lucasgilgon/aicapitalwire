import type { Metadata } from 'next';
import Link from 'next/link';
import StaticPage from '@/components/StaticPage';
import { pageMetadata } from '@/lib/seo';
import { adsenseId, site } from '@/lib/site';

export const metadata: Metadata = pageMetadata({
  title: 'Privacy & Cookies',
  description: `How ${site.name} handles personal data, cookies and third-party advertising, including Google AdSense.`,
  path: '/privacy/',
});

export default function PrivacyPage() {
  return (
    <StaticPage
      title="Privacy & Cookies"
      intro={`What ${site.name} collects, why, and how to opt out.`}
      updated="8 September 2026"
    >
      <h2>Who we are</h2>
      <p>
        {site.name} is an independent financial analysis publication operating at{' '}
        <a href={site.url}>{site.url.replace(/^https?:\/\//, '')}</a>. For any privacy question,
        including a request to access or delete your data, write to{' '}
        <a href={`mailto:${site.email}`}>{site.email}</a>. We are the data controller for the
        purposes of the GDPR.
      </p>

      <h2>What we collect</h2>
      <p>
        We do not ask you to create an account and we do not collect names, addresses or payment
        details. Two categories of data reach us:
      </p>
      <ul>
        <li>
          <strong>Server logs.</strong> Our hosting provider records the IP address, browser type,
          referring page and timestamp of each request. These logs exist to keep the site running
          and to detect abuse, and are retained for a short period before deletion.
        </li>
        <li>
          <strong>Data collected by third parties.</strong> Advertising and analytics vendors set
          their own cookies and identifiers when you load a page. That data goes to them, not to
          us, and is governed by their own privacy policies.
        </li>
      </ul>

      <h2>Cookies and advertising</h2>
      {adsenseId ? (
        <>
          <p>
            This site is monetised with <strong>Google AdSense</strong>. Google is a third-party
            vendor and uses cookies to serve advertising.
          </p>
          <ul>
            <li>
              Google&rsquo;s use of advertising cookies, including the DoubleClick DART cookie,
              enables it and its partners to serve ads to you based on your visit to this site and
              other sites on the internet.
            </li>
            <li>
              Third-party vendors and ad networks may also serve ads on this site and may use
              cookies or web beacons to measure their effectiveness.
            </li>
            <li>
              We do not control these cookies, and we never pass personally identifiable
              information to advertisers.
            </li>
          </ul>
          <p>
            You can turn off personalised advertising in{' '}
            <a
              href="https://www.google.com/settings/ads"
              rel="noopener noreferrer nofollow"
              target="_blank"
            >
              Google Ads Settings
            </a>
            , opt out of participating vendors at{' '}
            <a
              href="https://www.aboutads.info/choices/"
              rel="noopener noreferrer nofollow"
              target="_blank"
            >
              aboutads.info
            </a>
            , and read how Google uses data at{' '}
            <a
              href="https://policies.google.com/technologies/partner-sites"
              rel="noopener noreferrer nofollow"
              target="_blank"
            >
              Google&rsquo;s partner sites policy
            </a>
            . Blocking cookies in your browser also works; the site remains fully readable without
            them.
          </p>
          <p>
            Advertising and analytics storage are set to denied by default on every page load, for
            every visitor, before any Google script runs. If you are in the European Economic Area
            or the United Kingdom you will see Google&rsquo;s consent message on your first visit;
            nothing is stored on your device for advertising purposes unless and until you accept
            it, and you can change your answer at any time from the link in that message.
          </p>
        </>
      ) : (
        <p>
          This site currently serves no advertising and sets no advertising cookies. If that
          changes, this page will be updated before any ad script is loaded.
        </p>
      )}

      <h2>Embedded charts</h2>
      <p>
        Some articles offer an interactive price chart supplied by{' '}
        <a href="https://www.tradingview.com/" rel="noopener noreferrer nofollow" target="_blank">
          TradingView
        </a>
        . It is not loaded with the page. Nothing is requested from tradingview.com, and no cookie
        of theirs is set, unless you press the button that says so. If you never press it, the
        embed never runs. Once loaded, the chart is governed by{' '}
        <a
          href="https://www.tradingview.com/policies/"
          rel="noopener noreferrer nofollow"
          target="_blank"
        >
          TradingView&rsquo;s own privacy policy
        </a>
        , not ours. Reloading the page returns it to the unloaded state.
      </p>

      <h2>Your rights</h2>
      <p>
        Under the GDPR you may request access to, correction of, or erasure of your personal data,
        object to processing, and lodge a complaint with your national supervisory authority. Under
        the CCPA, California residents may request disclosure of the categories of personal
        information collected and may opt out of its sale — we do not sell personal information.
        Exercise any of these rights by emailing{' '}
        <a href={`mailto:${site.email}`}>{site.email}</a>.
      </p>

      <h2>Children</h2>
      <p>
        This site is written for adult investors and is not directed at children under 16. We do not
        knowingly collect data from them.
      </p>

      <h2>External links</h2>
      <p>
        Articles link to regulators, filings, data providers and occasionally to commercial products.
        We are not responsible for the privacy practices of any external site. Where a link is
        commercial, it is disclosed in the article and in our{' '}
        <Link href="/disclaimer">disclaimer</Link>.
      </p>

      <h2>Changes</h2>
      <p>
        We revise this policy when our processing changes. The revision date at the top always
        reflects the current version.
      </p>
    </StaticPage>
  );
}
