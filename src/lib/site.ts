/**
 * Single source of truth for everything that is "the publication".
 * Change it here and it changes across the whole site, the RSS feed,
 * the sitemap and every piece of structured data.
 */

export const site = {
  name: 'AI Capital Wire',
  tagline: 'AI, capital and geopolitics — decoded for investors.',
  description:
    'Independent analysis at the intersection of artificial intelligence, global markets ' +
    'and geopolitics. Written for investors who want the trade, not the headline.',
  // No trailing slash. Override in production with NEXT_PUBLIC_SITE_URL.
  url: process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, '') || 'https://aicapitalwire.com',
  locale: 'en_US',
  language: 'en',
  foundedLabel: 'March 2026',
  email: 'giladvisory@proton.me',
  /** Square mark for Organization.logo. Regenerate with scripts/generate-brand-assets.mjs. */
  logo: '/images/logo.png',
  /** Link-preview card for any page that has no image of its own. */
  ogImage: '/images/og-default.png',
} as const;

export const author = {
  name: 'Lucas Gil Gonzalez',
  role: 'Founder & Editor',
  bio:
    'Lucas Gil Gonzalez founded AI Capital Wire in 2026. He is reading International ' +
    'Relations, taught in English, at Universidad Camilo José Cela in Madrid, where his ' +
    'coursework centres on macroeconomic analysis and international political economy, and ' +
    'he holds a higher vocational diploma in International Trade from IES Clara del Rey. ' +
    'Since 2024 he has traded his own capital in FX and physical commodity arbitrage, ' +
    'sizing positions off macro releases — inflation prints, central-bank decisions — and ' +
    'geopolitical risk, with drawdown control as the first constraint. He writes about the ' +
    'markets he actually trades, and says so when he holds a position.',
  linkedin: 'https://www.linkedin.com/in/lucasgilgonzalez/',
  twitter: 'https://x.com/AICapitalWire',
} as const;

/**
 * Byline of the data notes the editorial office may publish without an
 * editor's review (switched off until it has earned it). A desk, not a
 * person: no invented journalist signs machine-written text.
 */
export const dataDesk = {
  name: 'AI Capital Wire Data Desk',
  role: 'Automated data notes',
  bio:
    'Short notes published when one of our data trackers moves sharply. Every figure comes ' +
    'from the tracker, which reads its primary source directly — FRED, the EIA, company ' +
    'filings. The note is written and checked by software and published without an ' +
    'editor’s review; errors are corrected in public like everything else we publish.',
} as const;

/** The studio that built the site. Credited in the footer. */
export const studio = {
  name: 'ROIBlaze',
  url: 'https://roiblaze.com',
} as const;

/**
 * Google AdSense publisher ID. Drives the verification meta tag, the ad
 * script and /ads.txt. Set it to an empty string to serve the site with no
 * advertising at all.
 */
export const adsenseId = process.env.NEXT_PUBLIC_ADSENSE_ID || 'ca-pub-4807129804077752';

export type CategorySlug =
  | 'artificial-intelligence'
  | 'finance-markets'
  | 'geopolitics-markets'
  | 'ai-tools-reviews';

export interface Category {
  slug: CategorySlug;
  name: string;
  short: string;
  description: string;
}

export const categories: Category[] = [
  {
    slug: 'artificial-intelligence',
    name: 'Artificial Intelligence',
    short: 'AI',
    description:
      'Semiconductors, model economics and the capital cycle behind artificial intelligence — ' +
      'from Nvidia and AMD to the foundries and power grids that make them possible.',
  },
  {
    slug: 'finance-markets',
    name: 'Finance & Markets',
    short: 'Markets',
    description:
      'Central banks, rates, earnings and sector rotation. What actually moves portfolios, ' +
      'with the tickers and the numbers attached.',
  },
  {
    slug: 'geopolitics-markets',
    name: 'Geopolitics & Markets',
    short: 'Geopolitics',
    description:
      'Taiwan, the Gulf, the Red Sea, defense budgets and export controls — translated into ' +
      'supply chains, commodity prices and equity exposure.',
  },
  {
    slug: 'ai-tools-reviews',
    name: 'AI Tools & Reviews',
    short: 'Tools',
    description:
      'Hands-on reviews of the brokers, screeners and research platforms serious investors ' +
      'actually use, with the trade-offs stated plainly.',
  },
];

export const categoryMap = Object.fromEntries(
  categories.map((c) => [c.slug, c]),
) as Record<CategorySlug, Category>;

export const isCategorySlug = (slug: string): slug is CategorySlug => slug in categoryMap;

export const nav = [
  ...categories.map((c) => ({ href: `/${c.slug}`, label: c.short })),
  { href: '/trackers', label: 'Trackers' },
  { href: '/terminal', label: 'Terminal' },
  { href: '/archive', label: 'Archive' },
];

/** Linked from the footer. AdSense requires these to be reachable site-wide. */
export const legalNav = [
  { href: '/about', label: 'About' },
  { href: '/contact', label: 'Contact' },
  { href: '/editorial-policy', label: 'Editorial Policy' },
  { href: '/corrections', label: 'Corrections' },
  { href: '/disclaimer', label: 'Disclaimer' },
  { href: '/privacy', label: 'Privacy & Cookies' },
];

/** Shown under every article. Financial content must not read as advice. */
export const articleDisclaimer =
  'This article is journalism and analysis, not investment advice. It does not account for ' +
  'your objectives or financial situation. Investing carries the risk of losing capital. ' +
  'Do your own research and consider speaking to a licensed adviser before you trade.';
