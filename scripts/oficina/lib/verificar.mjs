/**
 * The deterministic checks of Verification. Each returns problems as
 * `{ gravedad: 'grave' | 'aviso', regla, detalle }`. A single `grave` blocks
 * the article: it goes to Lucas as a draft pull request with the list, never
 * as one ready to merge.
 *
 * These encode the editorial policy (sources, the case against, no personal
 * advice) and the house format (the blocks the site's CSS styles), so a draft
 * that passes them reads like the archive and keeps the archive's promises.
 */

import { unsupportedFigures } from './cifras.mjs';
import { articleText, linksIn, normalizeUrl, wordCount } from './texto.mjs';
import { SITE_URL } from './contenido.mjs';

const problem = (gravedad, regla, detalle) => ({ gravedad, regla, detalle });

export const FORBIDDEN = [
  [/\bguaranteed (?:returns?|profits?|gains?)\b/i, 'promete rentabilidad'],
  [/\b(?:can't|cannot|can not) lose\b/i, 'promete que no se pierde'],
  [/\brisk[- ]free\b/i, '«risk-free»'],
  [/\byou should (?:buy|sell|short|add)\b/i, 'consejo personal'],
  [/\b(?:buy|sell) (?:it |the stock |shares )?(?:now|today)\b/i, 'llamada a comprar o vender ya'],
  [/\bstrong (?:buy|sell)\b/i, 'recomendación de compra o venta'],
  [/\|\s*\**\s*(?:BUY|SELL)\b/, 'veredicto BUY/SELL en una tabla'],
  [/\bas an AI\b/i, 'frase de asistente'],
  [/\b(?:I|we) (?:hold|own|am long|are long|bought|sold) (?:shares|a position|positions)\b/i, 'afirma tener posiciones'],
  [/\bnot financial advice\b.*\bbut\b/i, 'descargo seguido de consejo'],
];

// The Spanish edition's rules of tone: the same promises, in Spanish.
export const FORBIDDEN_ES = [
  [/\brentabilidad(?:es)? garantizada/i, 'promete rentabilidad'],
  [/\b(?:no|nunca) (?:se )?(?:puede|puedes|podrás) perder\b/i, 'promete que no se pierde'],
  [/\bsin (?:ningún )?riesgo\b/i, '«sin riesgo»'],
  [/\b(?:deberías|debería|debes|te conviene|le conviene) (?:comprar|vender|invertir)/i, 'consejo personal'],
  [/\b(?:compra|vende|compre|venda|comprad|vended)\s+(?:ya|ahora|hoy)\b/i, 'llamada a comprar o vender ya'],
  [/\b(?:te|le|os|les) (?:recomendamos|aconsejamos) (?:comprar|vender|invertir|votar)/i, 'recomendación al lector'],
  [/(?<!«[^»]{0,200})\b[Vv]ot(?:a|ad|ar|e) (?:a|al|por) (?:el |la |los |las )?(?:PSOE|PP|Vox|Sumar|Podemos|Junts|ERC|PNV|Bildu)\b/, 'pide el voto para un partido'],
  [/\|\s*\**\s*(?:COMPRAR|VENDER|BUY|SELL)\b/, 'veredicto de compra o venta en una tabla'],
  [/\bcomo (?:una )?(?:IA|inteligencia artificial)(?: que soy|,)/i, 'frase de asistente'],
  [/\b(?:tenemos|tengo|hemos comprado|he comprado|hemos vendido) (?:acciones|posiciones|una posición)\b/i, 'afirma tener posiciones'],
  // Trench words: only inside a quotation.
  [/(?<!«[^»]{0,200})\b(?:fachas?|rojos de mierda|golpistas?|ultraderechistas? radicales|filoetarras?|bolivarianos?)\b/i, 'adjetivo de trinchera fuera de una cita'],
];

const LENGTH = {
  news: [900, 2200],
  evergreen: [1200, 3000],
  'nota-de-datos': [350, 1000],
  urgente: [350, 1100],
};

// Spanish is wordier than English and the edition's pieces are shorter.
const LENGTH_ES = {
  news: [600, 1600],
  evergreen: [1100, 2900],
  urgente: [280, 950],
};

/** The paths an article of the Spanish edition may link to inside the site. */
export function internalPathsEs(articles) {
  return new Set([
    '/es/',
    '/es/archivo/',
    '/es/politica-editorial/',
    ...['inteligencia-artificial', 'politica', 'economia', 'internacional'].map((s) => `/es/${s}/`),
    ...articles.filter((a) => a.edicion === 'es').map((a) => `/es/${a.slug}/`),
  ]);
}

/**
 * @param {object} o
 * @param {string} o.body        article Markdown body
 * @param {string} o.title
 * @param {string} o.description
 * @param {'news'|'evergreen'|'nota-de-datos'|'urgente'} o.kind
 * @param {'en'|'es'} [o.edicion]
 * @param {string[]} o.evidence  strings from the fact sheet and trackers
 * @param {Set<string>} o.allowedUrls  sources the research actually retrieved
 * @param {Set<string>} o.internalPaths  "/slug/" paths that exist on the site
 * @param {Set<string>} o.trackerSlugs
 * @param {boolean} [o.grafico]  whether an official series was downloaded for this piece
 */
export function checkDraft({ body, title, description, kind, evidence, allowedUrls, internalPaths, trackerSlugs, edicion = 'en', grafico = false, visual = false }) {
  const problems = [];
  const es = edicion === 'es';
  const text = articleText(stripSources(body));
  const allowed = new Set([...allowedUrls].map(normalizeUrl));
  // A breaking piece carries the two sides only when there already are two sides.
  const needsCaseAgainst = kind !== 'nota-de-datos' && kind !== 'urgente';

  // Structure: the blocks the archive and the policy require.
  if (!/class="takeaways"/.test(body)) {
    problems.push(problem('grave', 'formato', `Falta el bloque «${es ? 'Puntos clave' : 'Key Takeaways'}» (div.takeaways).`));
  }
  if (needsCaseAgainst && !/class="bullbear"/.test(body)) {
    problems.push(
      problem('grave', 'caso en contra', es
        ? 'Falta el bloque «Los argumentos de cada lado»: la política exige dar la otra parte.'
        : 'Falta el bloque bull/bear: la política exige publicar el caso en contra.'),
    );
  }
  if (!/class="sources"/.test(body)) problems.push(problem('grave', 'fuentes', 'Falta el bloque de fuentes (div.sources).'));
  if (needsCaseAgainst && !/class="faq"/.test(body)) problems.push(problem('aviso', 'formato', 'No tiene preguntas frecuentes.'));
  if (/table of contents|^\*\*Índice\*\*/im.test(body)) problems.push(problem('aviso', 'formato', 'Trae índice propio; lo genera SEO.'));
  if (/^#\s/m.test(body)) problems.push(problem('grave', 'formato', 'Usa un H1 dentro del cuerpo; el título ya es el H1.'));

  for (const [re, why] of es ? [...FORBIDDEN_ES, ...FORBIDDEN] : FORBIDDEN) {
    const m = re.exec(text) ?? re.exec(body);
    if (m) problems.push(problem('grave', 'tono', `${why}: «${m[0]}»`));
  }

  // Markers.
  for (const m of body.matchAll(/\[chart:([^\]]+)\]/g)) {
    if (!trackerSlugs.has(m[1])) problems.push(problem('grave', 'gráfico', `[chart:${m[1]}] no es un tracker que exista.`));
  }
  const visuales = [...body.matchAll(/\[visual(?::[^\]]*)?\]/g)];
  if (visuales.length && !visual) problems.push(problem('grave', 'visual', 'Usa [visual], pero el análisis no ha preparado ninguno: no habría nada que ver.'));
  else if (visuales.length > 1) problems.push(problem('aviso', 'visual', `[visual] aparece ${visuales.length} veces; se deja el primero.`));
  const graficos = [...body.matchAll(/\[grafico(?::[^\]]*)?\]/g)];
  if (graficos.length && !grafico) {
    problems.push(problem('grave', 'gráfico', 'Usa [grafico], pero esta pieza no tiene serie oficial descargada: no habría gráfico que ver.'));
  } else if (graficos.length > 1) {
    problems.push(problem('aviso', 'gráfico', `[grafico] aparece ${graficos.length} veces; se deja el primero.`));
  }
  for (const m of body.matchAll(/\[tv:([^\]]+)\]/g)) {
    if (!/^[A-Z0-9]+:[A-Z0-9._-]+$/.test(m[1])) problems.push(problem('grave', 'gráfico', `[tv:${m[1]}] no tiene la forma BOLSA:TICKER.`));
  }

  // Links: external ones must be sources the research retrieved; internal ones must exist.
  for (const href of linksIn(body)) {
    if (href.startsWith('#')) continue;
    const internal = href.startsWith('/') || href.startsWith(SITE_URL);
    if (internal) {
      const path = href.replace(SITE_URL, '').replace(/[#?].*$/, '').replace(/\/?$/, '/');
      if (!internalPaths.has(path)) problems.push(problem('grave', 'enlace interno', `${href} no existe en la web.`));
    } else if (/^https?:\/\//.test(href)) {
      if (!allowed.has(normalizeUrl(href))) {
        problems.push(problem('grave', 'enlace inventado', `${href} no está entre las fuentes que se consultaron.`));
      }
    } else {
      problems.push(problem('aviso', 'enlace', `Enlace raro: ${href}`));
    }
  }
  const internalCount = linksIn(body).filter((h) => h.startsWith('/') || h.startsWith(SITE_URL)).length;
  // The Spanish edition starts with an empty archive: one link is enough.
  const wanted = es ? 1 : 2;
  if (kind !== 'nota-de-datos' && kind !== 'urgente' && internalCount < wanted) {
    problems.push(problem('aviso', 'enlaces internos', `Solo ${internalCount} enlace(s) a otros artículos; se piden ${wanted} o más.`));
  }

  // Every figure must come from the fact sheet.
  for (const f of unsupportedFigures(text, evidence, { locale: es ? 'es' : 'en' })) {
    const strict = kind === 'nota-de-datos' ? 'grave' : f.gravedad;
    problems.push(problem(strict, 'cifra sin fuente', `${f.cifra} — «${f.contexto}»`));
  }

  // Length and metadata.
  const words = wordCount(body);
  const [min, max] = (es ? LENGTH_ES[kind] : LENGTH[kind]) ?? (es ? LENGTH_ES.news : LENGTH.news);
  if (words < min || words > max) problems.push(problem('aviso', 'longitud', `${words} palabras (se piden ${min}–${max}).`));
  if (title.length > 110) problems.push(problem('aviso', 'título', `El título tiene ${title.length} caracteres.`));
  if (description.length < 70 || description.length > 170) {
    problems.push(problem('aviso', 'descripción', `La descripción tiene ${description.length} caracteres (70–170).`));
  }

  return problems;
}

/**
 * The sources block lists titles of documents; their numbers are not claims.
 * House format writes every HTML block on one line, as the archive does.
 */
export function stripSources(body) {
  return body
    .split('\n')
    .filter((line) => !line.includes('class="sources"'))
    .join('\n');
}

/**
 * Fetches each external link once. A 404 or 410 is a dead source and blocks;
 * anything else odd (403, 429, timeouts — sites that refuse bots) is a warning.
 */
export async function checkLinksAlive(urls, { timeoutMs = 15000 } = {}) {
  const problems = [];
  await Promise.all(
    urls.map(async (url) => {
      try {
        const res = await fetch(url, {
          method: 'GET',
          redirect: 'follow',
          signal: AbortSignal.timeout(timeoutMs),
          headers: { 'User-Agent': 'Mozilla/5.0 (compatible; AICapitalWireLinkCheck/1.0)' },
        });
        if (res.status === 404 || res.status === 410) {
          problems.push(problem('grave', 'enlace roto', `${url} devuelve ${res.status}.`));
        } else if (!res.ok) {
          problems.push(problem('aviso', 'enlace', `${url} devuelve ${res.status} (puede que bloquee bots).`));
        }
        res.body?.cancel?.();
      } catch (err) {
        problems.push(problem('aviso', 'enlace', `${url} no responde (${err.name}).`));
      }
    }),
  );
  return problems;
}

export const graves = (problems) => problems.filter((p) => p.gravedad === 'grave');
