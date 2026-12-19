/**
 * Reads the publication as it stands: every article and every tracker, in
 * the shape the departments need. Mirrors `src/lib/articles.ts` and
 * `src/lib/trackers.ts`, which are TypeScript behind Next's path aliases and
 * so cannot be imported from a plain Node script.
 */

import { readFileSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import matter from 'gray-matter';
import { ROOT } from './config.mjs';

export const ARTICLES_DIR = join(ROOT, 'content/articles');
/** The Spanish edition, served under /es/ (src/lib/articles.ts reads the same folder). */
export const ARTICULOS_DIR = join(ROOT, 'content/es');
export const TRACKERS_DIR = join(ROOT, 'content/trackers');

export const CATEGORIES = [
  'artificial-intelligence',
  'finance-markets',
  'geopolitics-markets',
  'ai-tools-reviews',
];

/** The Spanish edition's sections (src/lib/es.ts). */
export const SECCIONES = ['inteligencia-artificial', 'politica', 'economia', 'internacional'];

/** Paths the Spanish edition already uses: an article may not take them as its slug. */
export const RESERVADOS_ES = [...SECCIONES, 'archivo', 'politica-editorial', 'feed-xml'];

export const EDICIONES = ['en', 'es'];

/** The nearest section of the other edition, for a plan that names the wrong one. */
export const SECCION_EQUIVALENTE = {
  'artificial-intelligence': 'inteligencia-artificial',
  'ai-tools-reviews': 'inteligencia-artificial',
  'finance-markets': 'economia',
  'geopolitics-markets': 'internacional',
  'inteligencia-artificial': 'artificial-intelligence',
  economia: 'finance-markets',
  internacional: 'geopolitics-markets',
  politica: 'geopolitics-markets',
};

export const categoriasDe = (edicion) => (edicion === 'es' ? SECCIONES : CATEGORIES);

export const SITE_URL = 'https://aicapitalwire.com';

/** "/slug/" in English, "/es/slug/" in Spanish. */
export const articlePath = (slug, edicion = 'en') => `${edicion === 'es' ? '/es' : ''}/${slug}/`;
export const articleUrl = (slug, edicion = 'en') => `${SITE_URL}${articlePath(slug, edicion)}`;

/** Folder of an article file, relative to the repo root. */
export const contentDir = (edicion = 'en') => (edicion === 'es' ? 'content/es' : 'content/articles');

/** Articles that changed address: content/redirecciones.json, which next.config.ts turns into 308s. */
export const REDIRECCIONES = join(ROOT, 'content/redirecciones.json');
let redireccionesCache = null;

/** [{ edicion, de, a }]: each old slug and the one it moved to. */
export function redirecciones(file = REDIRECCIONES) {
  if (file !== REDIRECCIONES) return JSON.parse(readFileSync(file, 'utf8')).articulos ?? [];
  if (!redireccionesCache) {
    try {
      redireccionesCache = JSON.parse(readFileSync(file, 'utf8')).articulos ?? [];
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
      redireccionesCache = [];
    }
  }
  return redireccionesCache;
}

/** Where a moved article lives now (its current slug), or null if it never moved. */
export function destinoDe(slug, edicion = 'en', lista = redirecciones()) {
  let actual = slug;
  for (let saltos = 0; saltos < 10; saltos++) {
    const r = lista.find((x) => x.de === actual && (x.edicion ?? 'en') === (edicion ?? 'en'));
    if (!r) break;
    actual = r.a;
  }
  return actual === slug ? null : actual;
}

export async function loadArticles(dir = ARTICLES_DIR, edicion = dir === ARTICULOS_DIR ? 'es' : 'en') {
  let files;
  try {
    files = (await readdir(dir)).filter((f) => f.endsWith('.md'));
  } catch {
    // The Spanish edition starts empty; a missing folder is an empty edition.
    return [];
  }
  const articles = await Promise.all(
    files.map(async (f) => {
      const raw = await readFile(join(dir, f), 'utf8');
      const { data, content } = matter(raw);
      const slug = f.replace(/\.md$/, '');
      return {
        slug,
        edicion,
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

/** Both editions, newest first. Each article carries `edicion`. */
export async function loadAllArticles() {
  const [en, es] = await Promise.all([loadArticles(ARTICLES_DIR, 'en'), loadArticles(ARTICULOS_DIR, 'es')]);
  return [...en, ...es].sort((a, b) => Date.parse(b.pubDate) - Date.parse(a.pubDate));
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
