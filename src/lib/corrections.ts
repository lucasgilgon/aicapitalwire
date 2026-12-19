/**
 * The public corrections log.
 *
 * Add an entry whenever a material error is fixed: a wrong number, a
 * misattributed quote, a mistaken claim about a company. Newest first. The
 * entry stays even after the article is fixed — that is the whole point of
 * keeping a log rather than a changelog nobody can see.
 *
 * Typos and broken links are not logged. Anything that changed the meaning is.
 */

export interface Correction {
  /** ISO date the correction was published. */
  date: string;
  /** Slug of the article corrected, or a tracker path. */
  href: string;
  /** Headline of the piece, as it reads now. */
  title: string;
  /** What was wrong, and what it says now. Written for a reader, not a lawyer. */
  what: string;
}

export const corrections: Correction[] = [
  {
    date: '2026-09-07',
    href: '/iran-war-drives-oil-to-120-how-to-protect-your-portfolio-in-2026/',
    title: 'Iran War Drives Oil to $120 — How to Protect Your Portfolio in 2026',
    what:
      'Published 24 March 2026, this article argued that Brent crude near $120 was “not a ' +
      'short-term aberration.” It was. Brent closed March at $126.69 and fell to $70.46 by the ' +
      'end of June — a 44% round trip in three months, taking it below its pre-escalation ' +
      'February level of $71.32. We mistook an interruption in the flow of barrels for a loss of ' +
      'supply, and we published a level where the defensible claim was about volatility. ' +
      'The original text has been left unedited and a dated section added setting out the full ' +
      'price path, what we got wrong and the one thing we got right — that the durable damage ' +
      'was to European gas, not to crude.',
  },
];

/** Corrections logged against one article, newest first. */
export function correctionsFor(slug: string): Correction[] {
  return corrections
    .filter((c) => c.href.replace(/^\/|\/$/g, '') === slug)
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
}
