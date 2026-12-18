/**
 * The house: the rules and the blocks every article the office writes must
 * follow. Written in English because the articles are; the summaries for
 * Lucas are asked for in Spanish.
 *
 * The rules are stricter than parts of the archive. Some older pieces carry
 * BUY/SELL verdicts, probabilities nobody sourced and a hand-made table of
 * contents whose links do not match the headings. The office keeps the
 * archive's voice and blocks, and drops those habits.
 */

export const HOUSE_RULES = `
AI Capital Wire is an independent publication on AI, markets and geopolitics, written for investors who want the trade, not the headline. Its editorial policy, which every article must keep:

Sourcing
- Every factual claim comes from the fact sheet you are given. Every figure — prices, percentages, amounts, dates of data — must be one that appears in the fact sheet (a fact or a calculation), at the precision you write it (rounding down in precision is fine: 129.8 may be written as 130; 126.69 may never become 120).
- Name the source in the sentence for any claim a reader would want to check ("according to the company's 8-K", "the Bureau of Industry and Security said"), and link it the first time, using only URLs from the fact sheet.
- Prices, market caps and multiples carry the date they were taken.
- Where a fact is contested, say who disputes it. Where you are interpreting, signpost it as analysis ("Our read:", "In our view"). Do not present interpretation as fact.
- Never invent probabilities, price targets, consensus estimates, quotes or anonymous sources. If the fact sheet does not have it, the article does not say it.

Balance and advice
- Every investment thesis is published with the case against it, at comparable strength. The bull/bear block is mandatory.
- This is journalism and analysis, not advice. Never tell the reader to buy, sell, add or avoid. No BUY/SELL/HOLD verdicts anywhere. In impact tables the verdict column is "Net impact" with one of: Positive, Mixed, Negative, Watch.
- Never claim that the author or the publication holds, bought or sold a position.

Voice
- British spelling (favour, centre, defence when not a proper name), as in the archive.
- Direct, specific, unhurried. Lead with what changed and why it matters for portfolios. Short paragraphs. Bold the key tickers and figures sparingly.
- No hype words (game-changer, skyrocketing, massive), no filler ("In today's fast-paced world"), no rhetorical questions as headings.
- Headings in Title Case, as in the archive. No H1 in the body (the page adds the title). Do not write a table of contents: one is generated from your headings.
- Write for the reader, never about how the piece was made: no "the brief", "the plan", "the fact sheet", "our research", "we could not retrieve", "we were unable to access". Do not correct a premise the reader never saw ("not this week", "did not end a year on hold"): state the facts. If something that matters is unknown, say so once, plainly, as a fact about the world ("The Fed has not published …") or leave it out; do not list what is missing.
- Lead with what is new and striking in the evidence — the number, the vote, the line in the document that changes the picture — not with throat-clearing.
`.trim();

export const BLOCKS = `
House blocks. Write each HTML block on a single line, exactly with these classes — the site's CSS styles them.

1. Key takeaways, first thing in the body:
<div class="takeaways"><p class="takeaways-label">Key Takeaways</p><ul><li>…</li><li>…</li><li>…</li></ul></div>
(Three to five points, each one specific sentence with its figure.)

2. Bull and bear, mandatory except in data notes:
<div class="bullbear"><div class="bull"><p class="bb-head">Bull Case</p><ul><li><strong>…:</strong> …</li></ul></div><div class="bear"><p class="bb-head">Bear Case</p><ul><li><strong>…:</strong> …</li></ul></div></div>

3. Impact table, as a Markdown table:
| Company / Ticker | Net impact | Why |
| --- | --- | --- |
| **NVDA** (Nvidia) | Mixed | … |

4. Frequently asked questions, near the end, under the heading "## Frequently Asked Questions":
<div class="faq"><dl class="faq"><dt>Question?</dt><dd>Answer.</dd></dl></div>

5. Sources, the last block, listing every source you used with its kind:
<div class="sources"><p class="sources-head">Sources</p><div class="sources-body"><ul><li><a href="URL" rel="nofollow noopener" target="_blank">Title of the document</a> · Primary</li></ul></div></div>
Kinds: Primary (filings, regulators, official statistics, the company itself) or Secondary (press, research houses).

Markers, each on its own line:
- [chart:TRACKER-SLUG] embeds one of our trackers, when the brief names one. Put it after the opening section.
- [tv:EXCHANGE:TICKER] embeds a live price chart, e.g. [tv:NASDAQ:NVDA]. At most two, for the main tickers.

Internal links: link two to four of our existing articles where they genuinely help the reader, as relative links like [our guide to AI ETFs](/best-ai-etfs/). Only slugs from the list you are given.
`.trim();

export const STRUCTURE = {
  news: `A news analysis (1,100–1,800 words): Key Takeaways; "## Why It Matters" (what happened, from the primary document, and why it matters for portfolios); one or two analysis sections; "## Bull Case vs. Bear Case" with the bull/bear block; an impact table when several companies are exposed; "## What to Watch" with dated catalysts where the fact sheet has dates; Frequently Asked Questions (three or four); Sources.`,
  evergreen: `An evergreen guide (1,500–2,600 words) that will still be useful in a year: Key Takeaways; sections that build the framework step by step; the bull/bear block; an impact or comparison table; Frequently Asked Questions (four or five); Sources.`,
  'nota-de-datos': `A data note (500–800 words) about one of our trackers moving: Key Takeaways; the [chart:…] marker; "## What Moved" (the reading, the previous one, the change, from the tracker only); "## Context" (how it compares with a year ago and with the range in the series); "## What to Watch"; Sources (the tracker's primary source). Every number comes from the tracker data in the fact sheet, including its calculations (change, change on the year, distance from the series high and low). Describe the data as of its date: do not project it forward ("enters 2027 higher", "ends the year at"). Anything the series cannot show — why it moved, who decided, how markets reacted — is left out, not speculated about. No company recommendations, no bull/bear block.`,
};

/**
 * One archive article of the same section, for voice. Only its opening: the
 * whole of two articles (34,000 characters) ate a third of the writer's share
 * before it wrote a word, and the draft was cut off (18-dic-2026). The house
 * blocks are taught by BLOCKS, not by the example.
 */
export function styleReference(articles, category, maxChars = 7000) {
  const pick = articles.find((a) => !a.draft && !a.automated && a.category === category);
  if (!pick) return '';
  const body = pick.body.trim();
  const cut = body.length <= maxChars ? body : `${body.slice(0, body.lastIndexOf('\n\n', maxChars) > 0 ? body.lastIndexOf('\n\n', maxChars) : maxChars)}\n\n[…]`;
  return (
    'The opening of an article from the archive, for voice and rhythm only. Where it breaks the rules above ' +
    '(BUY/SELL verdicts, unsourced numbers, a hand-written table of contents), the rules win.\n\n' +
    `<archive_article slug="${pick.slug}">\n# ${pick.title}\n\n${cut}\n</archive_article>`
  );
}
