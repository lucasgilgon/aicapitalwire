/**
 * Imports the live WordPress site into content/articles/*.md.
 *
 * The posts were written over time in three different shapes: clean semantic
 * HTML, HTML with bespoke component markup, and complete standalone HTML
 * documents carrying their own <style> block. This script normalises all
 * three onto the single design system in src/styles/article.css, then
 * converts what is left to Markdown.
 *
 *   node scripts/import-wordpress.mjs
 *   node scripts/import-wordpress.mjs --overwrite
 */

import { mkdir, writeFile, access } from 'node:fs/promises';
import { join, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as cheerio from 'cheerio';
import TurndownService from 'turndown';
import { gfm } from 'turndown-plugin-gfm';

const API = 'https://aicapitalwire.com/wp-json/wp/v2';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ARTICLES_DIR = join(ROOT, 'content/articles');
const IMAGES_DIR = join(ROOT, 'public/images');
const OVERWRITE = process.argv.includes('--overwrite');

/** Blocks the site itself renders, so they must not survive inside the body. */
const DROP_SELECTORS = [
  'script', 'style', 'link', 'meta', 'title', 'noscript',
  'h1',
  '.toc-block',
  '.author-box', '.author', '.author-info',
  '.related',
  '.newsletter-cta', '.cta-box', '.cta-btn', '.btn',
  '.signoff',
  '.featured-img',
  '.tradingview-widget-container', '.chart-placeholder',
  '.breaking-badge', '.meta-bar', '.np-header', '.meta',
  '.sep', '.stack-connector',
];

/** Layout-only wrappers: drop the element, keep the children. */
const UNWRAP_SELECTORS = [
  '.article-wrap', '.main', 'main', 'article', 'body', 'html', 'head',
  '.score-panel', '.matrix-wrap', '.matrix-table', '.action-stack',
  '.alloc-bars', '.spending-bars', '.cost-grid', '.stack-diagram',
  '.bb-body', '.faq-q-text', '.lead', '.stat-body',
];

/** Purely decorative markers with no content of their own. */
const DECORATION_SELECTORS = ['.li-arrow', '.h2-mark', '.faq-q-icon'];

/** Inline colour classes collapsed onto three semantic ones. */
const INLINE_CLASS_MAP = {
  good: 'good', up: 'good', green: 'good', 't-gold': 'good', 'mlr-green': 'good',
  bad: 'bad', down: 'bad', red: 'bad', 't-red': 'bad', 'mlr-red': 'bad',
  't-dim': 'muted', sub: 'muted', mid: 'muted', amber: 'muted',
};

/** Old badge/tag vocabulary collapsed onto badge + one optional modifier. */
const BADGE_CLASS_MAP = {
  'tag-buy': 'badge-buy', 'tag-low': 'badge-buy', 'badge-buy': 'badge-buy',
  'tag-high': 'badge-sell', 'tag-vhigh': 'badge-sell', 'badge-risk-high': 'badge-sell',
  'tag-hold': '', 'tag-watch': '', 'tag-med': '', 'badge-hold': '',
  'badge-risk-med': '', 'badge-price': 'badge-price', 'badge-sector': 'badge-sector',
  'meta-badge': '', 'meta-badge-deep': '', 'np-badge': '', 'cc-badge': '',
  'mlr-tag': '', 'mlr-blue': '', 'ctag': '', 'cc-tag': '', 'vc-tag': '', 'meta-tag': '',
};

/** Blocks kept verbatim as HTML rather than converted to Markdown. */
const KEEP_CLASSES = new Set([
  'takeaways', 'stat-callout', 'metrics', 'stock-card', 'bullbear',
  'bar', 'step', 'verdict', 'warning', 'disclosure', 'pullquote',
  'sources', 'faq',
]);

const unmapped = new Map();

function note(slug, cls) {
  if (!unmapped.has(cls)) unmapped.set(cls, new Set());
  unmapped.get(cls).add(slug);
}

// --- HTML normalisation --------------------------------------------------

/** Rewrites one family of bespoke progress bars onto `.bar`. */
function normaliseBars($, row, { label, track, fill, value }) {
  $(row).each((_, el) => {
    const $el = $(el);
    const text = (sel) => (sel ? $el.find(sel).first().text().trim() : '');
    const $fill = $el.find(fill).first();
    const width =
      $fill.attr('data-width') ||
      ($fill.attr('style') || '').match(/width:\s*([\d.]+)%/)?.[1] ||
      '';
    const tone = /red|bad|down/.test($fill.attr('class') || '')
      ? ' bad'
      : /green|good|up/.test($fill.attr('class') || '')
        ? ' good'
        : '';

    const parts = [`<span class="bar-label">${text(label)}</span>`];
    parts.push(
      `<span class="bar-track"><span class="bar-fill${tone}"${
        width ? ` style="width:${width}%"` : ''
      }></span></span>`,
    );
    const val = text(value);
    if (val) parts.push(`<span class="bar-value">${val}</span>`);

    $el.replaceWith(`<div class="bar">${parts.join('')}</div>`);
  });
  void track;
}

/** Rewrites one family of numbered steps onto `.step`. */
function normaliseSteps($, row, num, body) {
  $(row).each((_, el) => {
    const $el = $(el);
    const n = $el.find(num).first().text().trim();
    const $body = $el.find(body).first();
    const inner = $body.length ? $body.html() : $el.html();
    $el.replaceWith(
      `<div class="step"><span class="step-num">${n}</span><div class="step-body">${inner}</div></div>`,
    );
  });
}

/** Rewrites one family of two-column bull/bear blocks onto `.bullbear`. */
function normaliseBullBear($, container, bull, bear, head) {
  $(container).each((_, el) => {
    const $el = $(el);
    const side = (sel, name) => {
      const $side = $el.find(sel).first();
      if (!$side.length) return '';
      const $head = head ? $side.find(head).first() : $side.find('h3, h4').first();
      const label = $head.text().trim();
      if ($head.length) $head.remove();
      return `<div class="${name}">${
        label ? `<p class="bb-head">${label}</p>` : ''
      }${$side.html()}</div>`;
    };
    $el.replaceWith(
      `<div class="bullbear">${side(bull, 'bull')}${side(bear, 'bear')}</div>`,
    );
  });
}

/**
 * Five posts were pasted in as complete HTML documents, so WordPress derived
 * their excerpt from the embedded <title> rather than the prose. Where that
 * happened the embedded <meta name="description"> is the author's real one.
 */
function embeddedDescription(html) {
  return cheerio.load(html, null, false)('meta[name="description"]').attr('content') || '';
}

function normalise(html, slug) {
  const $ = cheerio.load(html, null, false);

  // 1. Drop everything the site chrome renders on its own.
  $(DROP_SELECTORS.join(',')).remove();
  $(DECORATION_SELECTORS.join(',')).remove();

  // 2. The numbered lead-in panel is the key-takeaways block.
  $('.numbers-panel').each((_, el) => {
    const $el = $(el);
    const items = $el
      .find('.num-row')
      .map((__, row) => `<li>${$(row).find('.num-body').first().html()}</li>`)
      .get();
    $el.replaceWith(
      `<div class="takeaways"><p class="takeaways-label">Key Takeaways</p><ol>${items.join('')}</ol></div>`,
    );
  });

  // 3. FAQ accordions -> a definition list, which becomes FAQPage schema.
  const faqParents = new Set();
  $('.faq-item').each((_, el) => faqParents.add($(el).parent()[0]));
  for (const parent of faqParents) {
    const $parent = $(parent);
    const rows = [];
    $parent.children('.faq-item').each((_, item) => {
      const $item = $(item);
      const q = $item.find('.faq-q, .faq-q-text, .faq-question').first().text().trim();
      const $a = $item.find('.faq-a, .faq-answer').first();
      const a = ($a.length ? $a.html() : '').trim();
      if (q && a) rows.push(`<dt>${q}</dt><dd>${a}</dd>`);
    });
    $parent.children('.faq-item').remove();
    if (rows.length) $parent.append(`<dl class="faq">${rows.join('')}</dl>`);
  }

  // 4. Two-column comparison blocks, in each of their four historical shapes.
  normaliseBullBear($, '.bull-bear', '.bull-box', '.bear-box', null);
  normaliseBullBear($, '.bb-grid', '.bb-card.bull', '.bb-card.bear', '.bb-head');
  normaliseBullBear($, '.pros-cons', '.pros', '.cons', '.pros-label, .cons-label');
  normaliseBullBear($, '.vs-grid', '.vs-card.green', '.vs-card.red', '.vc-tag, h3, h4');

  // 5. Progress bars, in each of their five historical shapes.
  normaliseBars($, '.score-row', {
    label: '.score-lbl', track: '.score-track', fill: '.score-fill', value: '.score-val',
  });
  normaliseBars($, '.analyst-bar', {
    label: '.analyst-bar-label', track: '.analyst-bar-track', fill: '.analyst-bar-fill', value: null,
  });
  normaliseBars($, '.alloc-row', {
    label: '.alloc-label', track: '.alloc-bar-wrap', fill: '.alloc-bar-fill', value: '.alloc-pct',
  });
  normaliseBars($, '.spending-row', {
    label: '.spending-label', track: '.spending-track', fill: '.spending-fill', value: '.spending-pct',
  });
  normaliseBars($, '.cc-bar-wrap', {
    label: '.cc-bar-lbl', track: '.cc-bar-track', fill: '.cc-bar-fill', value: null,
  });

  // 6. Numbered steps, in each of their four historical shapes.
  normaliseSteps($, '.step-box', '.step-num', '.step-body');
  normaliseSteps($, '.num-row', '.num-idx', '.num-body');
  normaliseSteps($, '.action-item, .action-block', '.aw-num', '.action-body');
  normaliseSteps($, '.stack-layer', '.layer-num', '.layer-title, .layer-tickers');

  // 7. Renames that are one-to-one.
  $('.stock-metrics').removeClass('stock-metrics').addClass('metrics');
  $('.disclaimer').removeClass('disclaimer').addClass('disclosure');
  $('.stat-accent').remove();
  $('.stat-lbl, .stat-desc').each((_, el) => {
    const $el = $(el);
    $el.replaceWith(`<span class="stat-desc">${$el.html()}</span>`);
  });
  $('.alert-box, .alert-banner, .alert-grid').each((_, el) =>
    $(el).removeClass('alert-box alert-banner alert-grid').addClass('warning'),
  );
  $('.cost-card.winner').removeClass('cost-card winner').addClass('verdict');
  $('.takeaways-label, .sources-head, .alert-label, .alert-head').each((_, el) => {
    const $el = $(el);
    const cls = $el.hasClass('takeaways-label')
      ? 'takeaways-label'
      : $el.hasClass('sources-head')
        ? 'sources-head'
        : 'bb-head';
    $el.replaceWith(`<p class="${cls}">${$el.html()}</p>`);
  });

  // 8. Loose metric boxes get a grid wrapper so they lay out.
  $('.metric-box').each((_, el) => {
    const $el = $(el);
    if ($el.parent().hasClass('metrics')) return;
    const group = [$el];
    let $next = $el.next();
    while ($next.hasClass('metric-box')) {
      group.push($next);
      $next = $next.next();
    }
    $el.before('<div class="metrics"></div>');
    const $grid = $el.prev();
    group.forEach(($m) => $grid.append($m));
  });
  $('.metric-value.up').removeClass('up').addClass('good');
  $('.metric-value.down').removeClass('down').addClass('bad');

  // 9. Collapse the badge and inline-colour vocabularies.
  $('[class]').each((_, el) => {
    const $el = $(el);
    const classes = ($el.attr('class') || '').split(/\s+/).filter(Boolean);
    const out = new Set();
    for (const c of classes) {
      if (/^(wp-|has-|is-)/.test(c) || c === 'reveal') continue;
      if (c === 'badge' || c in BADGE_CLASS_MAP) {
        out.add('badge');
        if (BADGE_CLASS_MAP[c]) out.add(BADGE_CLASS_MAP[c]);
      } else if (c in INLINE_CLASS_MAP) {
        out.add(INLINE_CLASS_MAP[c]);
      } else {
        out.add(c);
      }
    }
    if (out.size) $el.attr('class', [...out].join(' '));
    else $el.removeAttr('class');
  });

  // 10. Unwrap layout-only containers, innermost first.
  for (const sel of UNWRAP_SELECTORS) {
    $(sel).each((_, el) => {
      const $el = $(el);
      $el.replaceWith($el.contents());
    });
  }

  // 11. Strip presentational and schema attributes; the site emits its own
  //     JSON-LD, so inline microdata would duplicate it.
  $('[onclick], [itemprop], [itemscope], [itemtype], [id], [data-width], [style]').each((_, el) => {
    const $el = $(el);
    for (const attr of ['onclick', 'itemprop', 'itemscope', 'itemtype', 'id', 'data-width']) {
      $el.removeAttr(attr);
    }
    if (!$el.hasClass('bar-fill')) $el.removeAttr('style');
  });
  $('button').each((_, el) => {
    const $el = $(el);
    $el.replaceWith(`<p><strong>${$el.html()}</strong></p>`);
  });

  // 12. Anything left with a class outside the design system loses the class
  //     but keeps its content, and is reported at the end of the run.
  $('[class]').each((_, el) => {
    const $el = $(el);
    const classes = ($el.attr('class') || '').split(/\s+/).filter(Boolean);
    const known = classes.filter(
      (c) =>
        KEEP_CLASSES.has(c) ||
        /^(bar|step|stock|metric|takeaways|stat|bb|badge|faq|sources)-/.test(c) ||
        ['good', 'bad', 'muted', 'bull', 'bear', 'badge'].includes(c),
    );
    classes.filter((c) => !known.includes(c)).forEach((c) => note(slug, c));
    if (known.length) $el.attr('class', known.join(' '));
    else $el.removeAttr('class');
  });

  // 13. Divs that no longer carry meaning become plain content.
  $('div:not([class])').each((_, el) => {
    const $el = $(el);
    const html = ($el.html() || '').trim();
    if (!html) return $el.remove();
    $el.replaceWith(/<(p|ul|ol|div|h[2-6]|table|dl)\b/i.test(html) ? html : `<p>${html}</p>`);
  });
  $('span:not([class])').each((_, el) => {
    const $el = $(el);
    $el.replaceWith($el.contents());
  });

  return $.html();
}

// --- Markdown conversion -------------------------------------------------

const turndown = new TurndownService({
  headingStyle: 'atx',
  codeBlockStyle: 'fenced',
  bulletListMarker: '-',
  emDelimiter: '_',
});
turndown.use(gfm);
turndown.keep((node) => {
  if (node.nodeName === 'DETAILS' || node.nodeName === 'SUMMARY') return true;
  const cls = (node.getAttribute?.('class') || '').split(/\s+/);
  return cls.some((c) => KEEP_CLASSES.has(c));
});

// --- Frontmatter ---------------------------------------------------------

const decode = (s = '') =>
  cheerio.load(`<x>${s}</x>`, null, false)('x').text().replace(/\s+/g, ' ').trim();

const yamlString = (s) => JSON.stringify(String(s));

const EVERGREEN = /^(best|how|what|why)-|-vs-|guide|glossary|review|explained/;

function frontmatter(fields) {
  const lines = ['---'];
  for (const [k, v] of Object.entries(fields)) {
    if (v === undefined || v === null || v === '') continue;
    if (Array.isArray(v)) {
      if (!v.length) continue;
      lines.push(`${k}: [${v.map(yamlString).join(', ')}]`);
    } else if (typeof v === 'boolean') {
      lines.push(`${k}: ${v}`);
    } else {
      lines.push(`${k}: ${yamlString(v)}`);
    }
  }
  lines.push('---');
  return lines.join('\n');
}

// --- Fetching ------------------------------------------------------------

async function fetchAll(resource, params = '') {
  const out = [];
  for (let page = 1; ; page++) {
    const res = await fetch(`${API}/${resource}?per_page=100&page=${page}${params}`);
    if (!res.ok) break;
    const batch = await res.json();
    out.push(...batch);
    if (batch.length < 100) break;
  }
  return out;
}

async function downloadImage(url) {
  const name = basename(new URL(url).pathname);
  const dest = join(IMAGES_DIR, name);
  try {
    await access(dest);
    return `/images/${name}`;
  } catch {
    // not cached yet
  }
  const res = await fetch(url);
  if (!res.ok) return null;
  await writeFile(dest, Buffer.from(await res.arrayBuffer()));
  return `/images/${name}`;
}

// --- Main ----------------------------------------------------------------

async function main() {
  await mkdir(ARTICLES_DIR, { recursive: true });
  await mkdir(IMAGES_DIR, { recursive: true });

  const [posts, categories, tags] = await Promise.all([
    fetchAll('posts', '&status=publish'),
    fetchAll('categories'),
    fetchAll('tags'),
  ]);

  const categoryBySlug = new Map(categories.map((c) => [c.id, c.slug]));
  const tagById = new Map(tags.map((t) => [t.id, decode(t.name)]));
  const mediaIds = [...new Set(posts.map((p) => p.featured_media).filter(Boolean))];
  const media = new Map();
  for (const id of mediaIds) {
    const res = await fetch(`${API}/media/${id}?_fields=source_url,alt_text`);
    if (res.ok) media.set(id, await res.json());
  }

  let written = 0;
  let skipped = 0;

  for (const post of posts) {
    const file = join(ARTICLES_DIR, `${post.slug}.md`);
    if (!OVERWRITE) {
      try {
        await access(file);
        skipped++;
        continue;
      } catch {
        // not imported yet
      }
    }

    const asset = media.get(post.featured_media);
    const image = asset?.source_url ? await downloadImage(asset.source_url) : null;

    const body = turndown
      .turndown(normalise(post.content.rendered, post.slug))
      .replace(/\n{3,}/g, '\n\n')
      .trim();

    const modified = new Date(`${post.modified_gmt}Z`);
    const published = new Date(`${post.date_gmt}Z`);
    const updated = modified - published > 864e5 ? modified.toISOString() : undefined;

    const meta = frontmatter({
      title: decode(post.title.rendered),
      description:
        decode(embeddedDescription(post.content.rendered)) ||
        decode(post.excerpt.rendered),
      pubDate: published.toISOString(),
      updatedDate: updated,
      category: categoryBySlug.get(post.categories[0]) ?? 'finance-markets',
      type: EVERGREEN.test(post.slug) ? 'evergreen' : 'news',
      tags: post.tags.map((id) => tagById.get(id)).filter(Boolean),
      image,
      imageAlt: asset?.alt_text ? decode(asset.alt_text) : undefined,
      author: 'Lucas Gil Gonzalez',
      draft: false,
      legacyId: String(post.id),
    });

    await writeFile(file, `${meta}\n\n${body}\n`);
    written++;
  }

  console.log(`\n${written} written, ${skipped} skipped (pass --overwrite to replace).`);

  if (unmapped.size) {
    console.log(`\nClasses dropped because they are outside the design system:`);
    [...unmapped.entries()]
      .sort((a, b) => b[1].size - a[1].size)
      .forEach(([cls, slugs]) => {
        console.log(`  ${cls.padEnd(24)} ${slugs.size} article(s): ${[...slugs].slice(0, 3).join(', ')}`);
      });
  }
}

main();
