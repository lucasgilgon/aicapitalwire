import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import matter from 'gray-matter';
import { Marked } from 'marked';
import * as cheerio from 'cheerio';
import type { CategorySlug } from './site';
import type { SeccionSlug } from './es';

const ARTICLES_DIR = join(process.cwd(), 'content/articles');
/** The Spanish edition's articles, served under /es/. A folder of their own, so they can never leak into the English listings. */
const ARTICULOS_DIR = join(process.cwd(), 'content/es');

export interface Article {
  slug: string;
  title: string;
  description: string;
  pubDate: string;
  updatedDate?: string;
  category: CategorySlug;
  type: 'evergreen' | 'news';
  tags: string[];
  image?: string;
  imageAlt?: string;
  /** Credit under the cover. Without it the page says the art is AI-generated, as the archive's is. */
  imageCredit?: string;
  author: string;
  draft: boolean;
  /** Drafted by the AI editorial office and reviewed by the editor before publication. */
  aiAssisted: boolean;
  /** Published by the office without an editor's review: data notes only, byline Data Desk. */
  automated: boolean;
  /** Breaking news: the listings flag it, and the Spanish front page leads its rail with it. */
  breaking: boolean;
  /** Whole minutes at 220wpm. Shown on listings and above every article. */
  readingMinutes: number;
  /** Markdown body, mixing prose with the design-system HTML blocks. */
  body: string;
}

function parse(slug: string, raw: string): Article {
  const { data, content } = matter(raw);
  const words = content.replace(/<[^>]+>/g, ' ').match(/\S+/g)?.length ?? 0;
  return {
    slug,
    title: data.title ?? slug,
    description: data.description ?? '',
    pubDate: data.pubDate ?? new Date(0).toISOString(),
    updatedDate: data.updatedDate,
    category: data.category ?? 'finance-markets',
    type: data.type === 'evergreen' ? 'evergreen' : 'news',
    tags: data.tags ?? [],
    image: data.image,
    imageAlt: data.imageAlt,
    imageCredit: data.imageCredit,
    author: data.author ?? '',
    draft: data.draft === true,
    aiAssisted: data.aiAssisted === true,
    automated: data.automated === true,
    breaking: data.breaking === true,
    readingMinutes: Math.max(1, Math.round(words / 220)),
    body: content,
  };
}

async function readAll(dir: string): Promise<Article[]> {
  let files: string[];
  try {
    files = await readdir(dir);
  } catch {
    return [];
  }
  const articles = await Promise.all(
    files
      .filter((f) => f.endsWith('.md'))
      .map(async (f) => parse(f.replace(/\.md$/, ''), await readFile(join(dir, f), 'utf8'))),
  );
  return articles
    .filter((a) => !a.draft || process.env.NODE_ENV === 'development')
    .sort((a, b) => Date.parse(b.pubDate) - Date.parse(a.pubDate));
}

async function readOne(dir: string, slug: string): Promise<Article | null> {
  try {
    return parse(slug, await readFile(join(dir, `${slug}.md`), 'utf8'));
  } catch {
    return null;
  }
}

/** Newest first. Drafts are visible in dev and dropped from the build. */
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

export function tagSlug(tag: string): string {
  return tag
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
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
 * Its own instance rather than the shared `marked` singleton, so adding a
 * renderer here cannot change how anything else on the site parses Markdown.
 *
 * Headings get ids so sections can be linked directly, both from other articles
 * and from search results that deep-link into a page.
 */
const articleMarkdown = new Marked({
  async: false,
  gfm: true,
  renderer: {
    heading({ tokens, depth }) {
      const text = this.parser.parseInline(tokens);
      return `<h${depth} id="${headingId(text)}">${text}</h${depth}>\n`;
    },
  },
});

export function renderBody(body: string): string {
  return articleMarkdown.parse(body, { async: false }) as string;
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
