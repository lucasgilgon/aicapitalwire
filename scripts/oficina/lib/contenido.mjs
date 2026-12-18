/**
 * Reads the publication as it stands: every article and every tracker, in
 * the shape the departments need. Mirrors `src/lib/articles.ts` and
 * `src/lib/trackers.ts`, which are TypeScript behind Next's path aliases and
 * so cannot be imported from a plain Node script.
 */

import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import matter from 'gray-matter';
import { ROOT } from './config.mjs';

export const ARTICLES_DIR = join(ROOT, 'content/articles');
export const TRACKERS_DIR = join(ROOT, 'content/trackers');

export const CATEGORIES = [
  'artificial-intelligence',
  'finance-markets',
  'geopolitics-markets',
  'ai-tools-reviews',
];

export const SITE_URL = 'https://aicapitalwire.com';

export async function loadArticles(dir = ARTICLES_DIR) {
  const files = (await readdir(dir)).filter((f) => f.endsWith('.md'));
  const articles = await Promise.all(
    files.map(async (f) => {
      const raw = await readFile(join(dir, f), 'utf8');
      const { data, content } = matter(raw);
      const slug = f.replace(/\.md$/, '');
      return {
        slug,
        path: join(dir, f),
        raw,
        title: data.title ?? slug,
        description: data.description ?? '',
        category: data.category ?? 'finance-markets',
        type: data.type === 'evergreen' ? 'evergreen' : 'news',
        tags: data.tags ?? [],
        pubDate: data.pubDate ?? '1970-01-01T00:00:00.000Z',
        updatedDate: data.updatedDate,
        draft: data.draft === true,
        oficina: data.oficina ?? null,
        automated: data.automated === true,
        data,
        body: content,
        charts: [...content.matchAll(/\[chart:([a-z0-9-]+)\]/g)].map((m) => m[1]),
      };
    }),
  );
  return articles.sort((a, b) => Date.parse(b.pubDate) - Date.parse(a.pubDate));
}

export async function loadTrackers(dir = TRACKERS_DIR) {
  let files = [];
  try {
    files = (await readdir(dir)).filter((f) => f.endsWith('.md'));
  } catch {
    return [];
  }
  return Promise.all(
    files.map(async (f) => {
      const { data, content } = matter(await readFile(join(dir, f), 'utf8'));
      const series = (data.series ?? [])
        .map(([date, value]) => ({ date, value }))
        .sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
      return {
        slug: f.replace(/\.md$/, ''),
        title: data.title,
        question: data.question,
        unit: data.unit,
        category: data.category,
        updated: data.updated,
        method: data.method,
        source: data.source,
        series,
        body: content,
      };
    }),
  );
}

/** The tags already in use, with their spelling, most used first. */
export function tagIndex(articles) {
  const byKey = new Map();
  for (const a of articles) {
    for (const t of a.tags) {
      const k = t.toLowerCase();
      const e = byKey.get(k) ?? { tag: t, count: 0 };
      e.count += 1;
      byKey.set(k, e);
    }
  }
  return [...byKey.values()].sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

/** Last observation on or before a date, for "what did the tracker say when this was written". */
export function valueAt(series, isoDate) {
  const t = Date.parse(isoDate);
  let found = null;
  for (const p of series) if (Date.parse(p.date) <= t) found = p;
  return found;
}
