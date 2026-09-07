#!/usr/bin/env node
/**
 * Inserts a `[chart:slug]` marker into each article that has a tracker worth
 * showing, immediately before the article's second `##` heading — i.e. once
 * the opening section has set up the question, and before the analysis starts.
 *
 * Idempotent: an article that already contains a chart marker is skipped.
 * Pass `--write` to apply; the default is a dry run.
 */

import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const ARTICLES = join(process.cwd(), 'content/articles');
const TRACKERS = join(process.cwd(), 'content/trackers');
const write = process.argv.includes('--write');

/** Article slug -> tracker slug. Articles with no relevant series are absent. */
const CHARTS = {
  'iran-war-drives-oil-to-120-how-to-protect-your-portfolio-in-2026': 'brent-crude',
  'hormuz-oil-supply-crisis-2026': 'brent-crude',
  'geopolitical-risk-premium-oil': 'brent-crude',
  'best-oil-stocks': 'brent-crude',
  'red-sea-shipping-crisis-2026': 'brent-crude',
  'dow-enters-correction-as-irans-hormuz-blockade-hits-a-breaking-point-what-the-april-6-trump-deadline-means-for-your-portfolio':
    'brent-crude',
  'how-to-use-geopolitics-as-a-market-signal-the-investors-framework-for-2026-and-beyond':
    'eu-natural-gas',
  'federal-reserve-investments': 'fed-funds-target',
  'stock-market-recession-2026': 'yield-curve-10y-2y',
  'best-defense-stocks': 'nato-europe-defence-spending',
  'us-defense-budget-2027-lmt-rtx-gd-stocks': 'nato-europe-defence-spending',
  'lockheed-martin-vs-rtx-vs-northrop-grumman': 'nato-europe-defence-spending',
  'best-ai-etfs': 'hyperscaler-capex',
  'how-to-invest-in-artificial-intelligence': 'hyperscaler-capex',
  'nvidia-vs-amd': 'hyperscaler-capex',
  '2026-the-ai-inflection-year-why-wedbush-nvidia-and-alphabet-are-all-saying-the-same-thing':
    'hyperscaler-capex',
  'how-to-build-an-ai-investment-portfolio-in-2026-the-complete-framework-for-serious-investors':
    'hyperscaler-capex',
  'best-ai-stocks-under-10': 'hyperscaler-capex',
  'us-china-ai-chip-war-2026-new-tariffs-export-controls-and-what-it-means-for-your-portfolio':
    'hyperscaler-capex',
  'trump-h200-export-tariff-nvda-amd-2026': 'hyperscaler-capex',
};

const known = new Set(
  (await readdir(TRACKERS)).filter((f) => f.endsWith('.md')).map((f) => f.replace(/\.md$/, '')),
);

for (const [article, tracker] of Object.entries(CHARTS)) {
  if (!known.has(tracker)) throw new Error(`No tracker named "${tracker}" (for ${article})`);
}

let changed = 0;
let skipped = 0;

for (const file of (await readdir(ARTICLES)).filter((f) => f.endsWith('.md'))) {
  const slug = file.replace(/\.md$/, '');
  const tracker = CHARTS[slug];
  if (!tracker) continue;

  const path = join(ARTICLES, file);
  const raw = await readFile(path, 'utf8');

  if (raw.includes('[chart:')) {
    skipped += 1;
    continue;
  }

  // Second top-level heading. Anchored to the start of a line so a "##"
  // appearing inside a code block or mid-sentence cannot match.
  const headings = [...raw.matchAll(/^## .*$/gm)];
  if (headings.length < 2) {
    console.warn(`  ${slug}: fewer than two H2s, skipped`);
    continue;
  }

  const at = headings[1].index;
  const updated = `${raw.slice(0, at)}[chart:${tracker}]\n\n${raw.slice(at)}`;

  if (write) await writeFile(path, updated, 'utf8');
  changed += 1;
  console.log(`  ${slug}  <-  ${tracker}  (before "${headings[1][0].slice(0, 48)}")`);
}

console.log(`\n${changed} articles ${write ? 'updated' : 'would change'}, ${skipped} already had a chart.`);
if (!write) console.log('Dry run. Re-run with --write to apply.');
