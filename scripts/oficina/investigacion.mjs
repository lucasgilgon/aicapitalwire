/**
 * Investigación — builds the fact sheet the article is written from, and
 * nothing else. Two calls:
 *
 *   1. Research, with a few web searches and page fetches, starting from the
 *      primary documents the Radar found (which we download ourselves, free,
 *      and hand over trimmed).
 *   2. Structuring: the notes become a list of facts, each with the URL it
 *      came from and the exact words that support it. The documents are not
 *      sent again: the notes carry the quotes.
 *
 * Then the deterministic part: a fact whose URL the research never actually
 * retrieved is dropped, whatever the model says. Tracker readings are added
 * from our own files, not from the model. Fewer than five facts and the story
 * is not written.
 */

import { comoTracker } from './lib/series.mjs';
import { modeloDe } from './lib/config.mjs';
import { filingText, get } from './lib/fuentes.mjs';
import { arr, ask, bool, obj, str, WEB_FETCH, WEB_SEARCH } from './lib/llm.mjs';
import { clip, htmlToText, normalizeUrl } from './lib/texto.mjs';
import { valueAt } from './lib/contenido.mjs';

const MIN_FACTS = 5;
// Kept short on purpose: in a web-tool turn the whole prompt is re-read on
// every search and every page, so each character here is paid several times.
const PRIMARY_CHARS = 16000;
const OTHER_PRIMARY_CHARS = 6000;
const SEARCHES = 3;
const PAGES = 2;

const RESEARCH_SYSTEM = `
You are the research desk of AI Capital Wire, an investor publication on AI, markets and geopolitics. You do not write the article. You gather the facts a writer will need, from the best sources, and you record exactly where each came from.

Order of preference: the primary document itself (filing, regulator's notice, official statistics, the company's own release) > other primary sources (the regulator's or company's own pages, earnings materials, official data such as FRED series for yields) > established news organisations for context, reaction and market prices (Reuters, AP, Bloomberg, the Financial Times, the Wall Street Journal, CNBC, the major national papers), read at the original rather than a site that reposts it. Never use newsletters or personal blogs (Substack, Medium, Beehiiv and the like), content farms, forums, or AI-written summaries; if a figure only appears there, leave it out.

For each fact, note: the claim, the figure with its unit and the date it refers to, the URL, and the sentence from the page that supports it, quoted exactly. Market prices, market capitalisations and multiples must carry the date they were taken.

Look deliberately for the case against: who disputes the obvious reading, what could make it wrong, what the risks and costs are. A one-sided file is a failed file.

Do not speculate. Do not make up numbers, quotes, probabilities or consensus estimates. If something the brief asks cannot be found, say so — that is useful.
`.trim();

/** What changes when the piece is for the Spanish edition. */
const RESEARCH_ES = `
This piece is for the Spanish edition, for readers in Spain. Write your notes in Spanish; quotes stay in the language of the source, word for word.

Sources in Spain, in the same order of preference: the BOE, La Moncloa and the ministries, the Congreso and the Senado, the courts, the INE, the Banco de España, the CNMV, the European Commission and the ECB > established outlets for context and reaction: EFE, Europa Press, RTVE, El País, El Mundo, ABC, La Vanguardia, elDiario.es, El Confidencial, Expansión, Cinco Días, and the international ones above. A poll only if published by a pollster or the CIS, attributed and dated.

Politics without a side: for a political story, find the stated position of the Government and of each main party concerned (PSOE, PP, Vox, Sumar and the others the story involves: partners, regional governments, unions, employers), each from their own statements or from an established outlet that reports them, with the person's name and post. If a side has said nothing yet, note that.

Social posts: a post on X or Bluesky is the record of what its author said, and may be quoted as that (its URL is the source); it is never the source of a fact about the world. Confirm the facts behind it in the document or in established outlets.
`.trim();

const STRUCTURE_SYSTEM = `
You turn a researcher's notes into the fact sheet of AI Capital Wire. Every fact you list must be in the notes, with the URL the notes give for it, and "cita" must be the supporting passage copied from the notes, word for word: the shortest exact sentence or part of a sentence that carries the fact, 40 words at most. Do not add facts that are not in the notes. Do not round figures: keep them exactly as the source states them.

Keep the sheet to what an article needs: 18 facts at most, the strongest and most specific first; merge duplicates.

"calculos" are simple, checkable calculations from facts you listed (a percentage change, a ratio, a sum), with the formula written out and the ids of the facts used. Only include a calculation if every input is a listed fact.

"en_contra" holds the arguments against the obvious reading, each tied to the facts that support it.

"lagunas" lists, in English, what the brief asked for that the research could not establish.
`.trim();

const factSchema = (edicion) => obj({
  id: str('f1, f2, …'),
  afirmacion: str(edicion === 'es' ? 'El hecho, en una frase en español' : 'The fact, in one English sentence'),
  cifra: str('The figure with its unit exactly as the source gives it, or ""'),
  fecha_dato: str('Date the fact or figure refers to, YYYY-MM-DD or YYYY-MM or ""'),
  fuente_url: str(),
  fuente_nombre: str('e.g. "Nvidia 8-K, exhibit 99.1" or "Reuters"'),
  primaria: bool('True for filings, regulators, official statistics, the company itself'),
  cita: str('Supporting sentence, verbatim'),
});

export const fichaSchema = (edicion = 'en') => obj({
  hechos: arr(factSchema(edicion)),
  calculos: arr(
    obj({
      id: str('c1, c2, …'),
      descripcion: str(),
      formula: str('e.g. "(39.3 - 35.1) / 35.1"'),
      resultado: str('The result with its unit, e.g. "12.0%"'),
      basado_en: arr(str()),
    }),
  ),
  en_contra: arr(obj({ argumento: str(), basado_en: arr(str()) })),
  lagunas: arr(str()),
  fecha_precios: str('Date of the market prices used, YYYY-MM-DD, or ""'),
});
export const FICHA_SCHEMA = fichaSchema('en');

/** A social post as a document: we read it through the network's API, so it is the record of what its author said. */
export function postDocument(c) {
  const s = c.social;
  return {
    url: c.post_url,
    titulo: `Post de @${s.cuenta} en ${s.red === 'x' ? 'X' : 'Bluesky'}`,
    texto: `${c.fuente}, ${c.t ?? c.fecha}:\n\n${c.resumen}\n\n(${s.likes} me gusta, ${s.reposts} compartidos${c.url !== c.post_url ? `; enlaza a ${c.url}` : ''})`,
  };
}

/**
 * Downloads what the Radar pointed at, so research starts from the document,
 * not a search result. The Mesa de evidencias opens them first; Research then
 * gets the same copies instead of downloading them twice.
 */
export async function primaryDocuments(plan, { fetchText = (u) => get(u) } = {}) {
  const docs = [];
  const c = plan.candidato;
  if (c?.social) {
    docs.push(postDocument(c));
    // What the post links to: usually the outlet's own story.
    if (c.url !== c.post_url) {
      try {
        docs.push({ url: c.url, titulo: c.titulo, texto: clip(htmlToText(await fetchText(c.url)), OTHER_PRIMARY_CHARS) });
      } catch (err) {
        docs.push({ url: c.url, titulo: c.titulo, texto: '', error: err.message });
      }
    }
  } else if (c && c.tipo !== 'nota-de-datos') {
    try {
      let text;
      if (c.clave.startsWith('sec:')) text = await filingText(c);
      else if (c.texto_url) text = await fetchText(c.texto_url);
      else text = htmlToText(await fetchText(c.url));
      docs.push({ url: c.url, titulo: c.titulo, texto: clip(text, PRIMARY_CHARS) });
    } catch (err) {
      docs.push({ url: c.url, titulo: c.titulo, texto: '', error: err.message });
    }
  }
  for (const url of (plan.fuentes_primarias ?? []).filter((u) => u !== c?.url && u !== c?.post_url).slice(0, 2)) {
    try {
      docs.push({ url, titulo: url, texto: clip(htmlToText(await fetchText(url)), OTHER_PRIMARY_CHARS) });
    } catch (err) {
      docs.push({ url, titulo: url, texto: '', error: err.message });
    }
  }
  return docs;
}

/** A tracker's own readings, as facts with our file as their source. */
export function trackerFacts(tracker, { prefix = 't', via = 'tracker' } = {}) {
  if (!tracker?.series?.length) return [];
  const s = tracker.series;
  const last = s.at(-1);
  const prev = s.at(-2);
  const yearAgo = valueAt(s, new Date(Date.parse(last.date) - 365 * 864e5).toISOString());
  const values = s.map((p) => p.value);
  const min = s.find((p) => p.value === Math.min(...values));
  const max = s.find((p) => p.value === Math.max(...values));
  const url = tracker.source?.url ?? '';
  const name = via === 'tracker' ? `${tracker.source?.name ?? 'Source'} via AI Capital Wire tracker «${tracker.title}»` : `${tracker.source?.name ?? 'Source'}: «${tracker.title}»`;
  const f = (id, afirmacion, p) => ({
    id: `${prefix}${id}`,
    afirmacion,
    cifra: `${p.value} ${tracker.unit}`,
    fecha_dato: p.date,
    fuente_url: url,
    fuente_nombre: name,
    primaria: true,
    cita: `${p.date}: ${p.value} ${tracker.unit}`,
  });
  const out = [f(1, `Latest reading of ${tracker.title}.`, last)];
  if (prev) out.push(f(2, `Previous reading of ${tracker.title}.`, prev));
  if (yearAgo && yearAgo !== last) out.push(f(3, `Reading of ${tracker.title} about a year before the latest.`, yearAgo));
  if (s.length > 2) {
    out.push(f(4, `Lowest reading in our ${tracker.title} series since ${s[0].date}.`, min));
    out.push(f(5, `Highest reading in our ${tracker.title} series since ${s[0].date}.`, max));
  }
  return out;
}

/**
 * Deterministic change figures, so the writer never has to compute one: the
 * last move, the change on a year, and how far the reading sits from the
 * series' high and low (first tirada, 18-dic-2026: «1.25 points below the
 * 2023 high» was right but blocked, because nobody had done the sum).
 */
export function trackerCalcs(tracker, { prefix = 't' } = {}) {
  const s = tracker?.series ?? [];
  if (s.length < 2) return [];
  const last = s.at(-1);
  const prev = s.at(-2);
  const unit = tracker.unit;
  const round = (x, n = 2) => Math.round(x * 10 ** n) / 10 ** n;
  const d = last.value - prev.value;
  const out = [
    {
      id: `${prefix}c1`,
      descripcion: `Change in ${tracker.title} between the last two readings`,
      formula: `${last.value} - ${prev.value}`,
      resultado: `${round(d)} ${unit}`,
      basado_en: [`${prefix}1`, `${prefix}2`],
    },
  ];
  if (prev.value !== 0) {
    out.push({
      id: `${prefix}c2`,
      descripcion: `Percentage change in ${tracker.title} between the last two readings`,
      formula: `(${last.value} - ${prev.value}) / ${prev.value}`,
      resultado: `${round((d / Math.abs(prev.value)) * 100, 1)}%`,
      basado_en: [`${prefix}1`, `${prefix}2`],
    });
  }
  // The same readings trackerFacts lists as t3 (a year ago), t4 (low) and t5 (high).
  const yearAgo = valueAt(s, new Date(Date.parse(last.date) - 365 * 864e5).toISOString());
  if (yearAgo && yearAgo !== last) {
    out.push({
      id: `${prefix}c3`,
      descripcion: `Change in ${tracker.title} over the year to the latest reading (${yearAgo.date} to ${last.date})`,
      formula: `${last.value} - ${yearAgo.value}`,
      resultado: `${round(last.value - yearAgo.value)} ${unit}`,
      basado_en: [`${prefix}1`, `${prefix}3`],
    });
  }
  if (s.length > 2) {
    const values = s.map((p) => p.value);
    const min = s.find((p) => p.value === Math.min(...values));
    const max = s.find((p) => p.value === Math.max(...values));
    if (max.value !== last.value) {
      out.push({
        id: `${prefix}c4`,
        descripcion: `How far the latest reading is below the series high of ${max.date}`,
        formula: `${max.value} - ${last.value}`,
        resultado: `${round(max.value - last.value)} ${unit}`,
        basado_en: [`${prefix}1`, `${prefix}5`],
      });
    }
    if (min.value !== last.value) {
      out.push({
        id: `${prefix}c5`,
        descripcion: `How far the latest reading is above the series low of ${min.date}`,
        formula: `${last.value} - ${min.value}`,
        resultado: `${round(last.value - min.value)} ${unit}`,
        basado_en: [`${prefix}1`, `${prefix}4`],
      });
    }
  }
  return out;
}

/**
 * Keeps only facts whose source the research really retrieved (or that we
 * downloaded ourselves), and calculations whose inputs all survived.
 */
export function keepVerifiable(ficha, allowedUrls) {
  const allowed = new Set([...allowedUrls].map(normalizeUrl));
  const kept = ficha.hechos.filter((h) => h.fuente_url && allowed.has(normalizeUrl(h.fuente_url)));
  const ids = new Set(kept.map((h) => h.id));
  return {
    ...ficha,
    hechos: kept,
    calculos: ficha.calculos.filter((c) => c.basado_en.length && c.basado_en.every((id) => ids.has(id))),
    en_contra: ficha.en_contra.map((e) => ({ ...e, basado_en: e.basado_en.filter((id) => ids.has(id)) })),
    descartados: ficha.hechos.length - kept.length,
  };
}

export async function investigar({ config, budget, plan, trackers, today, grafico = null, documentos = null }) {
  const tracker = trackers.find((t) => t.slug === plan.tracker);
  // The official series to chart, downloaded by tirada.mjs: its readings are facts like a tracker's.
  const serie = grafico ? comoTracker(grafico) : null;
  // The documents the Mesa de evidencias already opened, when it did.
  const docs = plan.tipo === 'nota-de-datos' ? [] : (documentos ?? (await primaryDocuments(plan)));
  const ownUrls = new Set([...docs.filter((d) => d.texto).map((d) => d.url), tracker?.source?.url, serie?.source?.url].filter(Boolean));
  let usd = 0;

  // A data note is written from our own series alone: no web research.
  if (plan.tipo === 'nota-de-datos') {
    const ficha = {
      hechos: trackerFacts(tracker),
      calculos: trackerCalcs(tracker),
      en_contra: [],
      lagunas: [],
      fecha_precios: '',
      descartados: 0,
    };
    return { ficha, urls: ownUrls, docs, usd, notas: '' };
  }

  const brief = [
    `Today is ${today}.`,
    `Story: ${plan.titulo_provisional}`,
    `Angle: ${plan.angulo}`,
    `Why now: ${plan.por_que_ahora}`,
    plan.tickers.length ? `Companies: ${plan.tickers.join(', ')}` : '',
    `Questions to answer:\n${plan.preguntas.map((q) => `- ${q}`).join('\n')}`,
    tracker ? `Our tracker on this, latest readings: ${tracker.series.slice(-4).map((p) => `${p.date} ${p.value} ${tracker.unit}`).join('; ')}` : '',
    serie
      ? `The article will carry a chart of «${serie.title}» (${serie.source.name}), already downloaded: ${serie.series.slice(-6).map((p) => `${p.date} ${p.value} ${serie.unit}`).join('; ')}. Do not research these readings again; use them for context.`
      : '',
    docs.length
      ? `Primary documents, downloaded for you (you may also fetch them):\n\n${docs
          .map((d) => `<document url="${d.url}">\n${d.texto || `(could not download: ${d.error})`}\n</document>`)
          .join('\n\n')}`
      : '',
    `Research the story. You have ${SEARCHES} web searches and ${PAGES} page fetches at most: start from the documents above, and spend them on what the documents cannot give you (market reaction, the other side, figures for context). Finish with your notes: a numbered list of facts, each with its figure, the date it refers to, the URL and the exact supporting sentence (copy it word for word, the fact-sheet editor will not see the documents); then the case against; then what you could not find.`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const es = plan.edicion === 'es';
  const research = await ask({
    label: 'Investigación',
    model: modeloDe(config, 'investigacion'),
    budget,
    system: es ? `${RESEARCH_SYSTEM}\n\n${RESEARCH_ES}` : RESEARCH_SYSTEM,
    user: brief,
    effort: 'medium',
    tools: [WEB_SEARCH(SEARCHES), WEB_FETCH(PAGES)],
    maxUsd: budget.share('investigacion'),
    minOutputTokens: 4000,
    maxTokens: 16000,
    // What has to be left for the fact sheet, the draft and one verification.
    reserveAfter: budget.share('ficha') + budget.share('redaccion') + budget.share('verificacion'),
  });
  usd += research.usd;

  const allowed = new Set([...research.urls, ...ownUrls]);
  const structured = await ask({
    label: 'Investigación (ficha)',
    model: modeloDe(config, 'ficha'),
    budget,
    system: es
      ? `${STRUCTURE_SYSTEM.replace('"lagunas" lists, in English,', '"lagunas" lists, in Spanish,')}\n\nThe piece is for the Spanish edition: write each "afirmacion" and each "descripcion" in Spanish. "cita" stays word for word, in the language of the source.`
      : STRUCTURE_SYSTEM,
    user: [
      `Brief: ${plan.titulo_provisional} — ${plan.angulo}`,
      `URLs actually retrieved during research (a fact may only cite one of these):\n${[...allowed].join('\n')}`,
      `Researcher's notes:\n\n${research.text}`,
    ]
      .filter(Boolean)
      .join('\n\n'),
    effort: 'low',
    schema: fichaSchema(plan.edicion),
    maxUsd: budget.share('ficha'),
    minOutputTokens: 3000,
  });
  usd += structured.usd;

  const ficha = keepVerifiable(structured.json, allowed);
  if (tracker) {
    ficha.hechos.push(...trackerFacts(tracker));
    ficha.calculos.push(...trackerCalcs(tracker));
  }
  if (serie) {
    ficha.hechos.push(...trackerFacts(serie, { prefix: 'g', via: 'serie' }));
    // A percentage change of a rate (inflation up «20 %») misleads: for rates only the change in points.
    ficha.calculos.push(...trackerCalcs(serie, { prefix: 'g' }).filter((c) => !(serie.unit.startsWith('%') && c.id === 'gc2')));
  }
  return { ficha, urls: allowed, docs, usd, notas: research.text };
}

export const enoughFacts = (ficha) => ficha.hechos.length >= MIN_FACTS;
export { MIN_FACTS };

/** Everything a figure in the article may be checked against. */
export function evidenceOf(ficha) {
  return [
    ...ficha.hechos.flatMap((h) => [h.afirmacion, h.cifra, h.cita, h.fecha_dato]),
    ...ficha.calculos.flatMap((c) => [c.descripcion, c.resultado]),
    ficha.fecha_precios,
  ].filter(Boolean);
}
