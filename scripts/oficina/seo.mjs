/**
 * SEO — everything about the article that is not the writing, done by rule
 * rather than by model, so it costs nothing and never surprises:
 *
 *   - the slug, unique against the archive;
 *   - the tags, in the spelling the site already uses;
 *   - a table of contents whose links match the ids the site renders (several
 *     archive pieces carry hand-made ones that point nowhere);
 *   - a cover: a typographic card in the house colours, not a synthetic
 *     illustration. The listings deliberately show no thumbnails because a
 *     wall of generated imagery reads as automated; the covers follow suit;
 *   - the front matter, with the disclosure fields the page reads.
 */

import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import matter from 'gray-matter';
import { Marked } from 'marked';
import { ROOT } from './lib/config.mjs';
import { RESERVADOS_ES, redirecciones, tagIndex } from './lib/contenido.mjs';
import { headingId, longDate, shortSlug } from './lib/texto.mjs';

export const DATA_DESK = 'AI Capital Wire Data Desk';
export const EDITOR = 'Lucas Gil Gonzalez';

/**
 * The article's address: the writer's 3–6 keywords ("pensiones-2027-subida")
 * if they survive the rules, otherwise the same rules applied to the title.
 * Never the whole headline: a URL that long is cut in search results and
 * reads worse when shared. Unique across both editions.
 */
export function uniqueSlug(title, articles, reserved = [], propuesta = '') {
  const taken = new Set([...articles.map((a) => a.slug), ...reserved]);
  const deLaPropuesta = shortSlug(propuesta);
  const base = (deLaPropuesta.split('-').length >= 2 ? deLaPropuesta : shortSlug(title)) || 'article';
  if (!taken.has(base)) return base;
  for (let i = 2; ; i++) if (!taken.has(`${base}-${i}`)) return `${base}-${i}`;
}

/** Reuses the archive's spelling of a tag when one matches, case aside. */
export function normaliseTags(tags, articles) {
  const known = new Map(tagIndex(articles).map((t) => [t.tag.toLowerCase(), t.tag]));
  const out = new Map();
  for (const t of tags) {
    const clean = t.trim().replace(/\s+/g, ' ');
    if (!clean) continue;
    const k = clean.toLowerCase();
    if (!out.has(k)) out.set(k, known.get(k) ?? clean);
  }
  return [...out.values()].slice(0, 8);
}

const inline = new Marked({ gfm: true });

/**
 * The id the site gives a heading: it runs the heading through marked first
 * (so "S&P" becomes "S&amp;P" and the id "s-amp-p"), then `headingId`.
 */
export const siteHeadingId = (heading) => headingId(inline.parseInline(heading));

/**
 * A "**Table of Contents**" list ("**Índice**" in Spanish), as the archive
 * writes it, after the key takeaways — only for pieces with four or more
 * sections. Replaces any contents list the writer produced despite being told
 * not to.
 */
export function withToc(body, edicion = 'en') {
  const stripped = body.replace(/\n\*\*(?:Table of Contents|Índice)\*\*\n\n(?:\s*\d+\.\s+\[[^\]]*\]\(#[^)]*\)\n)+/g, '\n');
  const headings = [...stripped.matchAll(/^## (.+)$/gm)].map((m) => m[1].trim());
  if (headings.length < 4) return stripped;
  const toc =
    `**${edicion === 'es' ? 'Índice' : 'Table of Contents'}**\n\n` +
    headings.map((h, i) => `${i + 1}.  [${h.replace(/\*\*/g, '')}](#${siteHeadingId(h)})`).join('\n') +
    '\n';
  const afterTakeaways = /(<div class="takeaways">.*<\/div>\n)/;
  if (afterTakeaways.test(stripped)) return stripped.replace(afterTakeaways, `$1\n${toc}`);
  return `${toc}\n${stripped}`;
}

// --- Cover ----------------------------------------------------------------

const INK = '#14181f';
const PAPER = '#fbf9f5';
const LIME = '#a6ff00';
const MUTED = '#9aa0a8';
const RED = '#ff4d4d';
const OUTER = 'M18.6 2h10.8L48 42H36.4L24 14.2 11.6 42H0L18.6 2Z';
const COUNTER = 'M24 22.6 32.6 42H15.4L24 22.6Z';
const W = 1600;
const H = 800; // 2:1, the crop the article page applies

const escapeXml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Greedy wrap by an average glyph width; SVG text does not wrap by itself. */
export function wrap(text, maxChars) {
  const lines = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    if (!line) line = word;
    else if (`${line} ${word}`.length <= maxChars) line = `${line} ${word}`;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export function coverSvg({ title, section, date, breaking = false }) {
  // Fit the title in at most four lines, shrinking the type if it must.
  // DejaVu Serif, the serif an Ubuntu runner has, is wide: ~0.6em a glyph.
  let size = 80;
  let lines = wrap(title, 26);
  while (lines.length > 4 && size > 56) {
    size -= 8;
    lines = wrap(title, Math.round((26 * 80) / size));
  }
  if (lines.length > 4) lines = [...lines.slice(0, 3), `${lines.slice(3).join(' ').slice(0, 40)}…`];
  const lead = size * 1.18;
  const top = H / 2 - ((lines.length - 1) * lead) / 2 + size * 0.3;

  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">` +
      `<rect width="${W}" height="${H}" fill="${INK}"/>` +
      `<rect x="0" y="0" width="${W}" height="10" fill="${LIME}"/>` +
      `<svg x="120" y="96" width="65" height="60" viewBox="0 0 48 44"><path d="${OUTER}" fill="${PAPER}"/><path d="${COUNTER}" fill="${LIME}"/></svg>` +
      `<text x="210" y="140" font-family="Helvetica, Arial, sans-serif" font-size="26" font-weight="700" letter-spacing="4">` +
      (breaking ? `<tspan fill="${RED}">${escapeXml(breaking === true ? 'BREAKING' : breaking)} · </tspan>` : '') +
      `<tspan fill="${LIME}">${escapeXml(section.toUpperCase())}</tspan></text>` +
      lines
        .map(
          (l, i) =>
            `<text x="120" y="${Math.round(top + i * lead)}" fill="${PAPER}" font-family="Georgia, 'DejaVu Serif', 'Times New Roman', serif" font-size="${size}" font-weight="600" letter-spacing="-1">${escapeXml(l)}</text>`,
        )
        .join('') +
      `<text x="120" y="${H - 80}" fill="${MUTED}" font-family="Helvetica, Arial, sans-serif" font-size="28">AI Capital Wire · ${escapeXml(date)}</text>` +
      `</svg>`,
  );
}

export async function renderCover({ slug, title, section, date, breaking = false }) {
  const webp = await sharp(coverSvg({ title, section, date, breaking }), { density: 144 })
    .resize(W, H, { fit: 'fill' })
    .webp({ quality: 82 })
    .toBuffer();
  const rel = `/images/${slug}.webp`;
  await mkdir(join(ROOT, 'public/images'), { recursive: true });
  await writeFile(join(ROOT, 'public', rel), webp);
  return rel;
}

// --- Front matter -----------------------------------------------------------

/** Markdown file text. No line folding, so the front matter reads like the archive's. */
export const toMarkdown = (body, data) => matter.stringify(`\n${body.trim()}\n`, data, { lineWidth: -1 });


const SECTION_NAMES = {
  'artificial-intelligence': 'Artificial Intelligence',
  'finance-markets': 'Finance & Markets',
  'geopolitics-markets': 'Geopolitics & Markets',
  'ai-tools-reviews': 'AI Tools & Reviews',
  // The Spanish edition (src/lib/es.ts).
  'inteligencia-artificial': 'Inteligencia artificial',
  politica: 'Política',
  economia: 'Economía',
  internacional: 'Internacional',
};

/** "18 de diciembre de 2026", as the Spanish edition dates its pieces. */
export const fechaLarga = (date = new Date()) =>
  date.toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Madrid' });

/**
 * The cover is always the same kind of card: the section, the headline and
 * the date on the house background. The alt text says exactly that, never a
 * scene the writer imagined.
 */
export function coverAlt({ titulo, categoria, es, urgente = false }) {
  const section = SECTION_NAMES[categoria] ?? (es ? 'Actualidad' : 'Markets');
  if (es) return `Portada de AI Capital Wire, sección ${section}${urgente ? ', última hora' : ''}, con el titular: ${titulo}`;
  return `AI Capital Wire cover, ${section} section${urgente ? ', breaking' : ''}, with the headline: ${titulo}`;
}

/**
 * @param {object} o
 * @param {boolean} o.automated  published without a human review (data notes only)
 */
export function frontMatter({ slug, borrador, plan, articles, image, now, automated, ejecucion }) {
  const es = plan.edicion === 'es';
  return {
    title: borrador.titulo,
    description: borrador.descripcion,
    // Provisional: Distribution rewrites it to the moment the PR is merged.
    pubDate: now.toISOString(),
    category: plan.categoria,
    type: plan.tipo === 'evergreen' ? 'evergreen' : 'news',
    tags: normaliseTags(borrador.tags, articles.filter((a) => (a.edicion ?? 'en') === (es ? 'es' : 'en'))),
    image,
    imageAlt: coverAlt({ titulo: borrador.titulo, categoria: plan.categoria, es, urgente: plan.tipo === 'urgente' }),
    imageCredit: es ? 'Gráfico: AI Capital Wire' : 'Graphic: AI Capital Wire',
    author: automated ? DATA_DESK : EDITOR,
    draft: false,
    aiAssisted: true,
    ...(plan.tipo === 'urgente' ? { breaking: true } : {}),
    ...(automated ? { automated: true } : {}),
    oficina: {
      tipo: plan.tipo,
      clave: plan.clave,
      expediente: `oficina/expedientes/${slug}.json`,
      ejecucion: ejecucion ?? '',
    },
  };
}

/**
 * The writer's `[grafico]` becomes `[grafico:slug]` on a paragraph of its
 * own: the chart file is named after the article. Only the first one stays,
 * and none does when no series was downloaded.
 */
export function placeGrafico(body, slug, grafico) {
  let first = true;
  const out = body.replace(/[ \t]*\[grafico(?::[^\]]*)?\][ \t]*/g, () => {
    if (!grafico || !first) return '';
    first = false;
    return `\n\n[grafico:${slug}]\n\n`;
  });
  return out.replace(/\n{3,}/g, '\n\n').trim();
}

/** The writer's `[visual]` becomes `[visual:slug]` on its own paragraph; only the first stays, none without a spec. */
export function placeVisual(body, slug, visual) {
  let first = true;
  const out = body.replace(/[ \t]*\[visual(?::[^\]]*)?\][ \t]*/g, () => {
    if (!visual || !first) return '';
    first = false;
    return `\n\n[visual:${slug}]\n\n`;
  });
  return out.replace(/\n{3,}/g, '\n\n').trim();
}

export async function seo({ borrador, plan, articles, now, automated = false, ejecucion, grafico = false, visual = false }) {
  const es = plan.edicion === 'es';
  // Unique across both editions: the cover lives in one folder for both.
  // An old address that now redirects is never reused.
  const antiguas = redirecciones().map((r) => r.de);
  const slug = uniqueSlug(borrador.titulo, articles, [...(es ? RESERVADOS_ES : []), ...antiguas], borrador.slug);
  const image = await renderCover({
    slug,
    title: borrador.titulo,
    section: SECTION_NAMES[plan.categoria] ?? (es ? 'Actualidad' : 'Markets'),
    date: es ? fechaLarga(now) : longDate(now),
    breaking: plan.tipo === 'urgente' ? (es ? 'ÚLTIMA HORA' : 'BREAKING') : false,
  });
  const data = frontMatter({ slug, borrador, plan, articles, image, now, automated, ejecucion });
  const body = withToc(placeVisual(placeGrafico(borrador.cuerpo, slug, grafico), slug, visual), es ? 'es' : 'en');
  const markdown = toMarkdown(body, data);
  return { slug, markdown, data, body, image };
}
