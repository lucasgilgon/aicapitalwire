import { existsSync, readdirSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import matter from 'gray-matter';
import { Marked } from 'marked';
import * as cheerio from 'cheerio';
import { isCategorySlug, type CategorySlug } from './site';
import { isSeccionSlug, type SeccionSlug } from './es';

const ARTICLES_DIR = join(process.cwd(), 'content/articles');
/** The Spanish edition's articles, served under /es/. A folder of their own, so they can never leak into the English listings. */
const ARTICULOS_DIR = join(process.cwd(), 'content/es');

/**
 * What kind of piece this is. It changes how the page is framed, not what it
 * says: an analysis is dated and argues a view, a guide is reference material
 * meant to outlive the news cycle, a review compares products.
 *
 * Set explicitly with `format:` in the frontmatter. When absent it is derived
 * from data the archive already has — see `deriveFormat`.
 */
export type ArticleFormat = 'analysis' | 'guide' | 'review';

export const formatLabel: Record<ArticleFormat, string> = {
  analysis: 'Analysis',
  guide: 'Guide',
  review: 'Review',
};

export interface ArticleSource {
  title: string;
  url?: string;
  publisher?: string;
  /** ISO date of the document cited, not the date we read it. */
  date?: string;
}

export interface UpdateNote {
  /** ISO date the change was made. */
  date: string;
  /** What changed, written for a reader. */
  note: string;
}

export interface Article {
  slug: string;
  title: string;
  description: string;
  pubDate: string;
  updatedDate?: string;
  category: CategorySlug;
  type: 'evergreen' | 'news';
  format: ArticleFormat;
  /**
   * Editorial selection for the front page. 1 is the lead, 2 and 3 the
   * secondary slots. Independent of the publication date on purpose: the most
   * important piece is not always the newest one.
   */
  featured?: number;
  tags: string[];
  image?: string;
  imageAlt?: string;
  /** Credit under the cover. Without it the page says the art is AI-generated, as the archive's is. */
  imageCredit?: string;
  /**
   * Set when an illustration must not be shown, with the reason — e.g. a
   * generated image that prints invented ticker prices. The file and the
   * `image` field are kept; the page renders as if there were no image.
   */
  imageWithheld?: string;
  author: string;
  draft: boolean;
  /** Drafted by the AI editorial office and reviewed by the editor before publication. */
  aiAssisted: boolean;
  /** Published by the office without an editor's review: data notes only, byline Data Desk. */
  automated: boolean;
  /** Breaking news: the listings flag it, and the Spanish front page leads its rail with it. */
  breaking: boolean;
  /** Whole minutes at 220wpm, counted from the body text with markup removed. */
  readingMinutes: number;
  /** Markdown body, mixing prose with the design-system HTML blocks. */
  body: string;

  /*
   * Optional structured modules. Each renders only when the frontmatter
   * supplies it — none is ever generated or inferred from the body, because a
   * summary or an investment implication nobody wrote is exactly the kind of
   * claim this publication should not make. Strings accept inline Markdown.
   */
  keyTakeaways: string[];
  investmentImplications: string[];
  risks: string[];
  watchNext: string[];
  sources: ArticleSource[];
  /** Shown at the top of the article. `true` uses the standard wording. */
  affiliateDisclosure?: string;
  updateNotes: UpdateNote[];
}

export const standardAffiliateDisclosure =
  'This article contains affiliate links. If you sign up for a product through one of them, ' +
  'we may earn a commission at no extra cost to you. It does not change what we write.';

/** Trimmed, non-empty strings only. Anything else in the list is dropped. */
function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((v): v is string => typeof v === 'string')
    .map((v) => v.trim())
    .filter(Boolean);
}

function sourceList(value: unknown): ArticleSource[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((v) => (typeof v === 'string' ? { title: v } : v))
    .filter((v): v is ArticleSource => !!v && typeof v.title === 'string' && v.title.trim() !== '');
}

function noteList(value: unknown): UpdateNote[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(
      (v): v is UpdateNote =>
        !!v && typeof v.note === 'string' && v.note.trim() !== '' && !Number.isNaN(Date.parse(v.date)),
    )
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
}

/**
 * The format, when the frontmatter does not state one. A piece in the tools
 * section is a review; a piece the archive already marks as evergreen is a
 * guide; everything else is dated analysis.
 */
function deriveFormat(data: Record<string, unknown>): ArticleFormat {
  if (data.format === 'analysis' || data.format === 'guide' || data.format === 'review') {
    return data.format;
  }
  if (data.category === 'ai-tools-reviews') return 'review';
  return data.type === 'evergreen' ? 'guide' : 'analysis';
}

/**
 * Keeps a figure and its sign on one line. Spanish style puts a space before
 * "%" and "€" ("3,5 %", "1.200 €"); a plain space lets a headline break
 * there and leave the sign alone at the start of the next line.
 */
export const glueUnits = (text: string) => text.replace(/(\d)[ \u00a0]([%€])/g, '$1\u00a0$2');

function parse(slug: string, raw: string): Article {
  const { data, content } = matter(raw);
  const words = content.replace(/<[^>]+>/g, ' ').match(/\S+/g)?.length ?? 0;
  const featured = Number(data.featured);

  return {
    slug,
    title: glueUnits(data.title ?? slug),
    description: glueUnits(data.description ?? ''),
    pubDate: data.pubDate ?? new Date(0).toISOString(),
    updatedDate: data.updatedDate,
    category: data.category ?? 'finance-markets',
    type: data.type === 'evergreen' ? 'evergreen' : 'news',
    format: deriveFormat(data),
    featured: Number.isInteger(featured) && featured > 0 ? featured : undefined,
    tags: stringList(data.tags),
    image: data.imageWithheld ? undefined : data.image,
    imageAlt: data.imageWithheld ? undefined : data.imageAlt,
    imageCredit: data.imageWithheld || typeof data.imageCredit !== 'string' ? undefined : data.imageCredit,
    imageWithheld: typeof data.imageWithheld === 'string' ? data.imageWithheld : undefined,
    author: data.author ?? '',
    draft: data.draft === true,
    aiAssisted: data.aiAssisted === true,
    automated: data.automated === true,
    breaking: data.breaking === true,
    readingMinutes: Math.max(1, Math.round(words / 220)),
    body: content,
    keyTakeaways: stringList(data.keyTakeaways),
    investmentImplications: stringList(data.investmentImplications),
    risks: stringList(data.risks),
    watchNext: stringList(data.watchNext),
    sources: sourceList(data.sources),
    affiliateDisclosure:
      data.affiliateDisclosure === true
        ? standardAffiliateDisclosure
        : typeof data.affiliateDisclosure === 'string' && data.affiliateDisclosure.trim()
          ? data.affiliateDisclosure.trim()
          : undefined,
    updateNotes: noteList(data.updateNotes),
  };
}

const isDev = process.env.NODE_ENV === 'development';

/**
 * Whether an article is part of the published site.
 *
 * Drafts are never published. An article dated in the future is treated as
 * scheduled: it stays out of the build — listings, sitemap, feed and its own
 * URL — until a build runs on or after its date. Its file and its date are
 * left exactly as written. Both are visible in `next dev` so they can be
 * previewed.
 */
export function isPublished(article: Article, now = Date.now()): boolean {
  if (isDev) return true;
  return !article.draft && Date.parse(article.pubDate) <= now;
}

const warnedScheduled = new Set<string>();

/** Published articles in one edition's folder, newest first by publication date. */
async function readAll(dir: string): Promise<Article[]> {
  let files: string[];
  try {
    files = await readdir(dir);
  } catch {
    return [];
  }
  const all = await Promise.all(
    files
      .filter((f) => f.endsWith('.md'))
      .map(async (f) => parse(f.replace(/\.md$/, ''), await readFile(join(dir, f), 'utf8'))),
  );
  const now = Date.now();

  if (!warnedScheduled.has(dir) && !isDev) {
    const scheduled = all.filter((a) => !a.draft && Date.parse(a.pubDate) > now);
    if (scheduled.length) {
      warnedScheduled.add(dir);
      console.warn(
        `[articles] ${scheduled.length} article(s) dated in the future were left out of this ` +
          `build as scheduled: ${scheduled.map((a) => `${a.slug} (${a.pubDate})`).join(', ')}`,
      );
    }
  }

  return all
    .filter((a) => isPublished(a, now))
    .sort((a, b) => Date.parse(b.pubDate) - Date.parse(a.pubDate));
}

async function readOne(dir: string, slug: string): Promise<Article | null> {
  try {
    const article = parse(slug, await readFile(join(dir, `${slug}.md`), 'utf8'));
    return isPublished(article) ? article : null;
  } catch {
    return null;
  }
}

/** Published articles, newest first by publication date. */
export async function getArticles(): Promise<Article[]> {
  return readAll(ARTICLES_DIR);
}

export async function getArticle(slug: string): Promise<Article | null> {
  return readOne(ARTICLES_DIR, slug);
}

/** An article of the Spanish edition: the same shape, with its own sections. */
export type Articulo = Omit<Article, 'category'> & { category: SeccionSlug };

export async function getArticulos(): Promise<Articulo[]> {
  return (await readAll(ARTICULOS_DIR)) as unknown as Articulo[];
}

export async function getArticulo(slug: string): Promise<Articulo | null> {
  return (await readOne(ARTICULOS_DIR, slug)) as unknown as Articulo | null;
}

/** The most recent date the piece changed: its update date if it has one. */
export const lastChanged = (a: Pick<Article, 'pubDate' | 'updatedDate'>) => a.updatedDate ?? a.pubDate;

/**
 * The front-page selection: articles with an explicit `featured` rank, in
 * rank order. When nothing is marked, fall back to the newest pieces rather
 * than leaving the slot empty — the page still works, it just is not curated.
 */
export function getFeatured(articles: Article[], limit = 3): Article[] {
  const ranked = articles
    .filter((a) => a.featured !== undefined)
    .sort((a, b) => a.featured! - b.featured! || Date.parse(b.pubDate) - Date.parse(a.pubDate));
  return (ranked.length ? ranked : articles).slice(0, limit);
}

export function tagSlug(tag: string): string {
  return tag
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/**
 * Related reading, scored on what the pieces actually share: topic tags count
 * most, the section counts once, and recency only breaks ties. A piece with
 * nothing in common scores zero and is not offered at all.
 */
export function getRelated(article: Article, articles: Article[], limit = 3): Article[] {
  const own = new Set(article.tags.map(tagSlug));
  return articles
    .filter((a) => a.slug !== article.slug)
    .map((a) => {
      const shared = a.tags.filter((t) => own.has(tagSlug(t))).length;
      const score = shared * 2 + (a.category === article.category ? 1.5 : 0);
      return { a, score };
    })
    .filter(({ score }) => score > 0)
    .sort((x, y) => y.score - x.score || Date.parse(y.a.pubDate) - Date.parse(x.a.pubDate))
    .slice(0, limit)
    .map(({ a }) => a);
}

/**
 * Tags worth a page of their own. A tag with one or two articles produces a
 * near-empty archive, which reads as thin content, so we require three.
 */
export async function getTags(min = 3): Promise<{ slug: string; name: string; count: number }[]> {
  const seen = new Map<string, { name: string; count: number }>();

  for (const article of await getArticles()) {
    for (const tag of article.tags) {
      const slug = tagSlug(tag);
      if (!slug) continue;
      const entry = seen.get(slug);
      if (entry) entry.count += 1;
      else seen.set(slug, { name: tag, count: 1 });
    }
  }

  return [...seen.entries()]
    .filter(([, t]) => t.count >= min)
    .map(([slug, t]) => ({ slug, ...t }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

/** "What Happened Next, and What We Got Wrong" -> "what-happened-next-and-what-we-got-wrong" */
function headingId(text: string): string {
  return text
    .replace(/<[^>]+>/g, '')
    .toLowerCase()
    // Curly quotes, em dashes and accents would otherwise survive into the
    // fragment and make the URL unreadable once encoded.
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Ids already issued in the document being rendered. `parse` runs
 * synchronously, so resetting this before each call is enough to keep two
 * documents from sharing it.
 */
let issuedIds = new Map<string, number>();

/**
 * An image on our own domain that is not in `public/` would render as a
 * broken box. Several articles still point at `/wp-content/uploads/…` from
 * the old WordPress site; those files were never carried over, and the host
 * now refuses that path outright. Rather than ship a broken image, the
 * renderer leaves it out and says so in the build log, so the gap is visible
 * to whoever can restore the file. The Markdown is left untouched.
 */
const attr = (value: string) =>
  value.replace(/&(?!#?\w+;)/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/*
 * The checks below run while pages are prerendered, never at request time
 * (every route is static), so their paths are kept out of Turbopack's file
 * tracing: a path built from a variable would otherwise pull the whole
 * project into the trace.
 */
const OWN_ORIGIN = /^https?:\/\/(www\.)?aicapitalwire\.com(?=\/)/i;
const reportedMissing = new Set<string>();

function missingLocalImage(href: string): boolean {
  const path = href.replace(OWN_ORIGIN, '');
  if (!path.startsWith('/') || path.startsWith('//')) return false;
  const file = join(
    /*turbopackIgnore: true*/ process.cwd(),
    'public',
    decodeURIComponent(path.split(/[?#]/)[0]),
  );
  if (existsSync(file)) return false;
  if (!reportedMissing.has(href)) {
    reportedMissing.add(href);
    console.warn(`[articles] Image not in public/, left out of the page: ${href}`);
  }
  return true;
}

/** Old addresses next.config.ts redirects, which are therefore safe to link. */
const REDIRECTED = new Set(['about-us', 'privacy-policy', 'track-record', 'newsletter']);

let articleSlugs: Set<string> | undefined;
let articuloSlugs: Set<string> | undefined;
let trackerSlugs: Set<string> | undefined;
let appRoots: string[] | undefined;

const fromRoot = (...parts: string[]) => join(/*turbopackIgnore: true*/ process.cwd(), ...parts);

const slugsIn = (dir: string) => {
  try {
    return new Set(
      readdirSync(fromRoot(dir))
        .filter((f) => f.endsWith('.md'))
        .map((f) => f.replace(/\.md$/, '')),
    );
  } catch {
    return new Set<string>();
  }
};

/**
 * Where routes live: `src/app` itself and each route group in it, such as
 * `(en)` and `(es)`. A group's name is not part of the URL.
 */
const routeRoots = () =>
  (appRoots ??= [
    'src/app',
    ...readdirSync(fromRoot('src/app'), { withFileTypes: true })
      .filter((d) => d.isDirectory() && /^\(.+\)$/.test(d.name))
      .map((d) => `src/app/${d.name}`),
  ]);

/** A page or route handler for this path, in any route group. */
const hasRoute = (pathname: string) =>
  routeRoots().some(
    (root) =>
      existsSync(fromRoot(root, pathname, 'page.tsx')) ||
      existsSync(fromRoot(root, pathname, 'route.ts')),
  );

/** Whether a root-relative path is something this site serves. */
function servesPath(pathname: string): boolean {
  if (pathname === '/') return true;
  if (/\.[a-z0-9]+$/i.test(pathname)) {
    // A file in public/, an app file such as icon.png, or a route like feed.xml/.
    return (
      existsSync(fromRoot('public', pathname)) ||
      routeRoots().some((root) => existsSync(fromRoot(root, pathname)))
    );
  }
  const parts = pathname.split('/').filter(Boolean);
  articleSlugs ??= slugsIn('content/articles');
  articuloSlugs ??= slugsIn('content/es');
  trackerSlugs ??= slugsIn('content/trackers');
  if (parts[0] === 'es') {
    // The Spanish edition: its front page, its sections, its articles and its own pages.
    if (parts.length === 1) return hasRoute('es');
    if (parts.length === 2) {
      const [, slug] = parts;
      return articuloSlugs.has(slug) || isSeccionSlug(slug) || hasRoute(`es/${slug}`);
    }
    return false;
  }
  if (parts.length === 1) {
    const [slug] = parts;
    return (
      articleSlugs.has(slug) ||
      isCategorySlug(slug) ||
      REDIRECTED.has(slug) ||
      hasRoute(slug) ||
      // A static app in public/, such as the terminal, served from its index.html.
      existsSync(fromRoot('public', slug, 'index.html'))
    );
  }
  if (parts.length === 2 && parts[0] === 'trackers') return trackerSlugs.has(parts[1]);
  // Tag pages and anything deeper are not checked here.
  return parts[0] === 'tag';
}

const DEAD_OPEN = '\u0000dead\u0000';
const DEAD_CLOSE = '\u0000/dead\u0000';
const reportedDead = new Set<string>();

/**
 * Internal links, checked at build time. Links to our own domain become
 * root-relative, so they do not bounce through the www redirect. A link to a
 * page that does not exist keeps its words but loses the link, and the build
 * log names it. A line or list item that was nothing but such a link is dropped, since
 * a "Related:" pointer with nowhere to go is not reading matter.
 *
 * The Markdown itself is untouched: restoring the missing piece, or
 * rewording the sentence, is an editorial decision.
 */
function checkInternalLinks(html: string): string {
  const linked = html.replace(
    /<a\s([^>]*?)href="([^"]*)"([^>]*)>([\s\S]*?)<\/a>/g,
    (match, before: string, href: string, after: string, inner: string) => {
      const local = href.replace(OWN_ORIGIN, '');
      if (!local.startsWith('/') || local.startsWith('//')) return match;
      const [rawPath, fragment] = local.split('#');
      const pathname = rawPath.split('?')[0] || '/';
      if (!servesPath(pathname)) {
        if (!reportedDead.has(href)) {
          reportedDead.add(href);
          console.warn(`[articles] Link to a page that does not exist, unlinked: ${href}`);
        }
        return `${DEAD_OPEN}${inner}${DEAD_CLOSE}`;
      }
      const target = fragment ? `${pathname}#${fragment}` : pathname;
      return `<a ${before}href="${target}"${after}>${inner}</a>`;
    },
  );
  if (!linked.includes(DEAD_OPEN)) return linked;

  const dead = `${DEAD_OPEN}[\\s\\S]*?${DEAD_CLOSE}`;
  return linked
    .replace(new RegExp(`<li>\\s*(?:<p>)?\\s*${dead}\\s*\\.?\\s*(?:</p>)?\\s*</li>\\n?`, 'g'), '')
    .replace(
      new RegExp(`<p>\\s*(?:<(strong|em)>[^<]*</\\1>\\s*)?${dead}\\s*\\.?\\s*</p>\\n?`, 'g'),
      '',
    )
    .replaceAll(DEAD_OPEN, '')
    .replaceAll(DEAD_CLOSE, '');
}

/**
 * Its own instance rather than the shared `marked` singleton, so adding a
 * renderer here cannot change how anything else on the site parses Markdown.
 *
 * Headings get ids so sections can be linked directly, both from other articles
 * and from search results that deep-link into a page. A repeated heading gets
 * a numbered id; the first keeps the plain one, so existing links still land.
 */
const articleMarkdown = new Marked({
  async: false,
  gfm: true,
  renderer: {
    image({ href, title, text }) {
      if (missingLocalImage(href)) return '';
      const titleAttr = title ? ` title="${attr(title)}"` : '';
      return `<img src="${attr(href)}" alt="${attr(text)}"${titleAttr} loading="lazy" decoding="async">`;
    },
    heading({ tokens, depth }) {
      const text = this.parser.parseInline(tokens);
      const base = headingId(text) || 'section';
      const n = issuedIds.get(base) ?? 0;
      issuedIds.set(base, n + 1);
      const id = n === 0 ? base : `${base}-${n + 1}`;
      return `<h${depth} id="${id}">${text}</h${depth}>\n`;
    },
  },
});

/**
 * Wide tables scroll inside their own box instead of widening the page. The
 * box is focusable so a keyboard user can scroll it too, and labelled so a
 * screen reader announces what the tab stop is.
 */
function wrapTables(html: string): string {
  return html
    .replace(
      /<table>/g,
      '<div class="table-scroll" role="region" aria-label="Data table" tabindex="0"><table>',
    )
    .replace(/<\/table>/g, '</table></div>');
}

export function renderBody(body: string): string {
  issuedIds = new Map();
  const html = articleMarkdown.parse(body, { async: false }) as string;
  // A paragraph that held only a left-out image would leave an empty gap.
  return glueUnits(wrapTables(checkInternalLinks(html.replace(/<p>\s*<\/p>\n?/g, ''))));
}

/** Inline Markdown for the short strings in structured frontmatter fields. */
export function renderInline(text: string): string {
  return articleMarkdown.parseInline(text, { async: false }) as string;
}

export interface Heading {
  id: string;
  text: string;
}

const MANUAL_TOC = /^(table of )?contents$/i;

/**
 * The article's second-level sections, for the in-page contents list. Returns
 * nothing for an article that already carries its own table of contents, so
 * the reader is not handed two.
 */
export function extractHeadings(html: string): Heading[] {
  const $ = cheerio.load(html, null, false);
  const headings: Heading[] = [];
  let manual = false;

  $('h2[id]').each((_, el) => {
    const text = $(el).text().replace(/\s+/g, ' ').trim();
    if (MANUAL_TOC.test(text)) manual = true;
    headings.push({ id: $(el).attr('id')!, text });
  });

  // Some older pieces set their contents list under a bold line rather than a
  // heading. A second, generated list beside it would only repeat it.
  $('p > strong:only-child').each((_, el) => {
    if (MANUAL_TOC.test($(el).text().trim())) manual = true;
  });

  return manual ? [] : headings;
}

interface FaqEntry {
  question: string;
  answer: string;
}

const FAQ_HEADING = /^(faq|frequently asked questions|preguntas frecuentes)\b/i;

/**
 * Pulls the question/answer pairs out of an article so the page can emit
 * FAQPage structured data. Returns an empty array when the article has no FAQ.
 *
 * Two shapes are recognised, because the archive contains both: an explicit
 * `<dl class="faq">`, and the ordinary Markdown convention of an `## FAQ`
 * heading followed by an `### question` for each entry. Rewriting sixteen
 * articles into definition lists to satisfy the parser would be the wrong way
 * round.
 */
export function extractFaq(html: string): FaqEntry[] {
  const $ = cheerio.load(html, null, false);
  const faq: FaqEntry[] = [];

  $('dl.faq').each((_, list) => {
    const $children = $(list).children();
    $children.each((i, el) => {
      if (el.tagName !== 'dt') return;
      const next = $children.get(i + 1);
      if (!next || next.tagName !== 'dd') return;
      const question = $(el).text().trim();
      const answer = $(next).text().replace(/\s+/g, ' ').trim();
      if (question && answer) faq.push({ question, answer });
    });
  });

  $('h2').each((_, section) => {
    if (!FAQ_HEADING.test($(section).text().trim())) return;

    let question = '';
    let answer: string[] = [];
    const flush = () => {
      const text = answer.join(' ').replace(/\s+/g, ' ').trim();
      if (question && text) faq.push({ question, answer: text });
      question = '';
      answer = [];
    };

    $(section)
      .nextAll()
      .each((_, el) => {
        // The FAQ ends where the next top-level section begins.
        if (el.tagName === 'h2') return false;
        if (el.tagName === 'h3') {
          flush();
          question = $(el).text().trim();
          return;
        }
        if (question) answer.push($(el).text());
      });

    flush();
  });

  return faq;
}
