/** Text utilities shared by the departments. */

import * as cheerio from 'cheerio';

/**
 * Same rule as `headingId` in src/lib/articles.ts, so a table of contents we
 * generate links to the ids the site actually renders.
 */
export function headingId(text) {
  return text
    .replace(/<[^>]+>/g, '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** A URL slug of at most `max` characters, cut at a word boundary. */
export function slugify(text, max = 80) {
  const full = headingId(text.replace(/[’']/g, ''));
  if (full.length <= max) return full;
  const cut = full.slice(0, max);
  return cut.slice(0, cut.lastIndexOf('-') > 20 ? cut.lastIndexOf('-') : max).replace(/-+$/, '');
}

export function htmlToText(html) {
  const $ = cheerio.load(html);
  $('script, style, noscript, svg').remove();
  $('br').replaceWith('\n');
  $('p, div, li, tr, h1, h2, h3, h4, h5, h6, table').each((_, el) => {
    $(el).append('\n');
  });
  return $.root()
    .text()
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n\n')
    .trim();
}

/** Markdown + embedded HTML -> plain text, for counting words and numbers. */
export function articleText(markdown) {
  return htmlToText(
    markdown
      .replace(/\[(chart|tv):[^\]]+\]/g, ' ')
      // Markdown links: keep the anchor text, drop the URL.
      .replace(/\[([^\]]+)\]\((?:[^()\s]+|\([^)]*\))+\)/g, '$1')
      .replace(/^#{1,6}\s+/gm, '')
      .replace(/[*_`]/g, ''),
  );
}

export const wordCount = (markdown) => articleText(markdown).match(/\S+/g)?.length ?? 0;

/**
 * Cuts a document for a prompt, and says so in the text itself, so the model
 * knows it is reading part of the document and not the whole of it.
 */
export function clip(text, maxChars) {
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars)}\n\n[… documento recortado aquí: ${text.length - maxChars} caracteres más que no se han enviado]`;
}

/** Canonical form for comparing URLs: no fragment, no tracking parameters, no trailing slash. */
export function normalizeUrl(url) {
  try {
    const u = new URL(url);
    u.hash = '';
    for (const k of [...u.searchParams.keys()]) if (/^utm_|^ref$|^fbclid$|^gclid$/.test(k)) u.searchParams.delete(k);
    u.hostname = u.hostname.replace(/^www\./, '');
    const s = u.toString().replace(/\/$/, '');
    return s.replace(/^http:/, 'https:');
  } catch {
    return url;
  }
}

/** Every link in an article body: Markdown `[x](url)` and HTML `href="url"`. */
export function linksIn(markdown) {
  const out = [];
  for (const m of markdown.matchAll(/\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) out.push(m[1]);
  for (const m of markdown.matchAll(/href="([^"]+)"/g)) out.push(m[1]);
  return [...new Set(out)];
}

export function todayIso(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

export function longDate(date = new Date()) {
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}
