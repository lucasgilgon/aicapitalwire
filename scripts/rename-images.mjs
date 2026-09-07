#!/usr/bin/env node
/**
 * One-off: renames the imported artwork from its generator's filenames
 * (`Gemini_Generated_Image_*`, `ChatGPT-Image-*`) to descriptive slugs, and
 * rewrites the `image:` frontmatter that points at them.
 *
 * The old names leaked "this was machine-generated" into every `<img src>`,
 * the sitemap and the indexed HTML. The pictures are still AI-generated and
 * the caption on each article still says so — the point is to state that in
 * prose we control, not in a filename Google parses.
 *
 * Safe to re-run: a file that has already been renamed is skipped.
 */

import { readdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const ARTICLES = join(process.cwd(), 'content/articles');
const IMAGES = join(process.cwd(), 'public/images');

/** Article slug -> image basename. Long slugs are shortened by hand. */
const NAMES = {
  '2026-the-ai-inflection-year-why-wedbush-nvidia-and-alphabet-are-all-saying-the-same-thing':
    'ai-inflection-year-2026',
  'best-ai-etfs': 'best-ai-etfs',
  'best-ai-stocks-under-10': 'best-ai-stocks-under-10',
  'best-defense-stocks': 'best-defense-stocks',
  'best-oil-stocks': 'best-oil-stocks',
  'dow-enters-correction-as-irans-hormuz-blockade-hits-a-breaking-point-what-the-april-6-trump-deadline-means-for-your-portfolio':
    'dow-correction-hormuz-blockade-2026',
  'federal-reserve-investments': 'federal-reserve-investments',
  'geopolitical-risk-premium-oil': 'geopolitical-risk-premium-oil',
  'hormuz-oil-supply-crisis-2026': 'hormuz-oil-supply-crisis-2026',
  'how-to-build-an-ai-investment-portfolio-in-2026-the-complete-framework-for-serious-investors':
    'ai-investment-portfolio-framework-2026',
  'how-to-invest-in-artificial-intelligence': 'how-to-invest-in-artificial-intelligence',
  'how-to-use-geopolitics-as-a-market-signal-the-investors-framework-for-2026-and-beyond':
    'geopolitics-as-a-market-signal',
  'iran-war-drives-oil-to-120-how-to-protect-your-portfolio-in-2026': 'iran-war-oil-120-portfolio',
  'lockheed-martin-vs-rtx-vs-northrop-grumman': 'lockheed-martin-vs-rtx-vs-northrop-grumman',
  'nvidia-vs-amd': 'nvidia-vs-amd',
  'red-sea-shipping-crisis-2026': 'red-sea-shipping-crisis-2026',
  'stock-market-recession-2026': 'stock-market-recession-2026',
  'taiwan-14b-arms-deal-trump-xi-summit-lmt-rtx-tsm': 'taiwan-arms-deal-lmt-rtx-tsm',
  'trump-h200-export-tariff-nvda-amd-2026': 'trump-h200-export-tariff-nvda-amd',
  'us-china-ai-chip-war-2026-new-tariffs-export-controls-and-what-it-means-for-your-portfolio':
    'us-china-ai-chip-war-2026',
  'us-defense-budget-2027-lmt-rtx-gd-stocks': 'us-defense-budget-2027',
};

const existing = new Set(await readdir(IMAGES));
let renamed = 0;
let rewritten = 0;

for (const file of await readdir(ARTICLES)) {
  if (!file.endsWith('.md')) continue;

  const slug = file.replace(/\.md$/, '');
  const path = join(ARTICLES, file);
  const raw = await readFile(path, 'utf8');

  const current = raw.match(/^image: *"?([^"\n]*)"?/m)?.[1];
  if (!current) continue;

  const oldName = current.replace('/images/', '');
  const target = NAMES[slug];
  if (!target) continue;

  const ext = oldName.slice(oldName.lastIndexOf('.'));
  const newName = `${target}${ext}`;
  if (oldName === newName) continue;

  if (existing.has(oldName)) {
    await rename(join(IMAGES, oldName), join(IMAGES, newName));
    renamed += 1;
  } else if (!existing.has(newName)) {
    console.warn(`  missing on disk: ${oldName} (${slug})`);
    continue;
  }

  await writeFile(path, raw.replace(current, `/images/${newName}`), 'utf8');
  rewritten += 1;
  console.log(`  ${oldName}  ->  ${newName}`);
}

console.log(`\n${renamed} files renamed, ${rewritten} articles updated.`);
