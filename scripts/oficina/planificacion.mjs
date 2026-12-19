/**
 * Planificación — the editor's desk. Reads what the Radar found against what
 * the site already covers and what is already waiting for Lucas, and picks at
 * most one story, and the edition it goes to: the English one or the Spanish
 * one. "Nothing today" is a valid answer and costs one small call.
 *
 * The Vigía calls the same desk for a breaking piece (`urgente`): one story,
 * now or never, judged on its own.
 */

import { CATEGORIES, EDICIONES, SECCION_EQUIVALENTE, SECCIONES, categoriasDe } from './lib/contenido.mjs';
import { modeloDe } from './lib/config.mjs';
import { arr, ask, obj, oneOf, str } from './lib/llm.mjs';
import { lectoresParaPlan } from './lib/lectores.mjs';
import { SERIES_IDS, catalogoParaPlan } from './lib/series.mjs';

const EDITIONS = `
AI Capital Wire has two editions.

The English edition (aicapitalwire.com), on artificial intelligence, markets and geopolitics for investors who want the trade, not the headline. Its sections: artificial-intelligence (semiconductors, model economics, the AI capital cycle), finance-markets (central banks, rates, earnings, rotation), geopolitics-markets (export controls, sanctions, tariffs, defence, energy supply), ai-tools-reviews (research tools for investors).

The Spanish edition (aicapitalwire.com/es/), for readers in Spain who want to understand what is happening right now, told from the source. Its sections: inteligencia-artificial (launches, models, the companies and the rules behind them: the AI stories that make a reader say "I did not know that"), politica (Spanish politics: the Government, the Cortes, the parties, the laws, the BOE), economia (Spain and the euro area: prices, jobs, pensions, housing, taxes, the ECB), internacional (the world as it affects Spain and Europe).

Each candidate carries a hint, edicion: "en", "es" or "ambas". Spanish politics, the BOE, the Spanish Government, the INE and the Banco de España belong to the Spanish edition; US filings, the Fed, US trade and defence to the English one; AI and the big international stories can go to either: choose where it is the better story for that edition's readers.

Social posts (alerta: true) are alarms, not sources: an outlet's or a public figure's own account says something may be happening. Choose one only if the story behind it can be established from a primary document or from established outlets — list in fuentes_primarias the URLs of the candidates that tell the same story (each candidate's "grupo" names them) and the link the post carries — or if what the person said is itself the news, and then the post is the record of their words. Never plan a story whose only source is a post by someone other than the person involved. "puntos" is a rough score by rule (what the document is, how many outlets tell the same story at once): a hint, not a verdict.

For the Spanish edition, write titulo_provisional, angulo, por_que_ahora and preguntas in Spanish; for the English edition, in English. In a Spanish political story, the questions must ask for the stated positions of the Government and of the main parties concerned, each from their own statements or established outlets, so the piece can give each side its due.
`.trim();

const SYSTEM = `
You are the planning editor of AI Capital Wire.

${EDITIONS}

Each working day you choose at most one article for the newsroom, for one edition, from what the Radar found. Choose the story that will most make that edition's reader stop and read: new, consequential, specific, established by a primary document. For the English edition: a development with a clear, specific consequence for named companies, sectors, commodities or rates. For the Spanish edition: what changes for people in Spain, what the Government, the Cortes or a court decided, what an AI lab launched that matters, told with the figure or the line that makes it news.

Skip routine material: insider forms, routine anti-dumping reviews, procedural notices, appointments, subsidies to named bodies, holiday closures, minor personnel news, local crime, celebrity news, anything with no consequence for the edition's reader. Do not choose a story the site already covered unless the new document changes the picture — then say which article it overlaps (pisa_a). Never choose something that is already waiting for review.

A data note (nota-de-datos, English edition only) is for one of our trackers moving meaningfully, and it is written from that tracker's series alone: no web research, no documents. Its angle can only describe what the series shows — the latest reading, the previous one, the change, a year ago, the series high and low. Choose it only when that is the whole story. If the story needs anything else — why it moved, who decided, a vote, a statement, the market reaction, other prices — plan it as news instead: take the primary document behind the move if the Radar found it (a central bank's statement, an agency's release), otherwise the tracker candidate itself, and set the tracker so it is embedded. Research then goes to the web for the rest. A central-bank rate decision is always news.
A chart of official data makes a piece: when one of the series in the catalog below shows what the story is about (inflation for a price story, unemployment for a jobs story, the ECB rate or the Euribor for a mortgage story, public debt for a budget story), set grafico to its id. The office downloads it from the source and puts it in the article. Leave it "" when no series is plainly about the story: a loosely related chart is worse than none.
An evergreen piece of your own (clave "propio") only when no news candidate is worth it and the archive has a clear gap; not more than one a week (see the recent office work).

It is fine — often right — to publish nothing. Then decision is "skip".

Answer in JSON. motivo_es is for Lucas, the editor, in Spanish, one or two sentences. List in descartadas the claves of candidates you considered and judged not worth an article, so they are not proposed again.
`.trim();

const SYSTEM_URGENTE = `
You are the night-and-day editor of AI Capital Wire, and the Vigía, which watches the sources every hour, has flagged a story as possibly breaking.

${EDITIONS}

Decide whether it deserves a breaking piece now (decision "write", tipo "urgente"): a short piece, published within hours, that tells the reader what has just happened, why it matters and what comes next, from the document or the people involved. It does if it is new today, consequential for the edition's readers, and can be established from the documents named (or, for what someone said, from their own post). It does not if it is old news, routine, a rumour, local crime or celebrity news, already covered by our archive or already waiting for review, or if it would be better as a considered piece tomorrow — then decision "skip", and say why in motivo_es.

Answer in JSON. motivo_es is for Lucas, in Spanish, one or two sentences: he gets a phone notification if you write.
`.trim();

export function planSchema(trackerSlugs, { urgente = false } = {}) {
  return obj({
    decision: oneOf(['write', 'skip']),
    motivo_es: str('Por qué, en español, para Lucas'),
    clave: str('clave of the chosen candidate, "propio" for your own evergreen idea, "manual" for the editor\'s request, "" when skipping'),
    edicion: oneOf(EDICIONES, 'en: the English edition; es: the Spanish edition, /es/'),
    tipo: oneOf(urgente ? ['urgente'] : ['news', 'evergreen', 'nota-de-datos']),
    categoria: oneOf([...CATEGORIES, ...SECCIONES], 'A section of the chosen edition'),
    titulo_provisional: str(),
    angulo: str('The specific angle, in one paragraph'),
    por_que_ahora: str(),
    tickers: arr(str()),
    tracker: oneOf(['', ...trackerSlugs], 'Tracker to embed, or ""'),
    grafico: oneOf(['', ...SERIES_IDS], 'Official data series to chart in the article, or ""'),
    fuentes_primarias: arr(str(), 'URLs of the primary documents to research, taken from the candidates'),
    preguntas: arr(str(), 'Questions the research must answer'),
    enlaces_internos: arr(str(), 'Slugs of existing articles worth linking'),
    pisa_a: str('Slug of an existing article covering the same ground, or ""'),
    descartadas: arr(str()),
  });
}

const clip = (text, n) => {
  const t = String(text ?? '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t;
};

/** A candidate as the planner reads it: short fields, empty ones left out, so 40 of them fit with room to answer. */
const forPrompt = ({ clave, fuente, titulo, url, fecha, t, resumen, tickers, categoria, tipo, tracker, edicion, alerta, puntos, motivo, grupo, post_url }) => {
  const out = {
    clave,
    fuente,
    titulo: clip(titulo, 200),
    url,
    fecha: t ?? fecha,
    resumen: clip(resumen, 220),
    tickers: tickers?.length ? tickers.slice(0, 6) : undefined,
    categoria,
    tipo,
    tracker,
    edicion,
    ...(alerta ? { alerta, post_url } : {}),
    ...(puntos !== undefined ? { puntos: Math.round(puntos * 10) / 10, motivo: clip(motivo, 90) } : {}),
    ...(grupo?.length > 1 ? { grupo: grupo.filter((k) => k !== clave).slice(0, 6) } : {}),
  };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined && v !== null && v !== ''));
};

/** How many articles each edition published in the last 30 days, for the share the planner aims at. */
export function editionMix(articles, now = new Date()) {
  const since = now.getTime() - 30 * 864e5;
  const recent = articles.filter((a) => !a.draft && Date.parse(a.pubDate) >= since);
  return { en: recent.filter((a) => a.edicion !== 'es').length, es: recent.filter((a) => a.edicion === 'es').length };
}

export async function planificar({ config, budget, candidatos, articles, trackers, pendientes, recientes, tema, today, urgente = false, now = new Date(), lectores = null }) {
  const trackerSlugs = trackers.map((t) => t.slug);
  const coverage = articles
    .filter((a) => !a.draft)
    .slice(0, 100)
    .map((a) => `- ${a.edicion ?? 'en'} | ${a.slug} | ${a.category} | ${a.pubDate.slice(0, 10)} | ${clip(a.title, 110)} | ${a.tags.slice(0, 4).join(', ')}`)
    .join('\n');
  const mix = editionMix(articles, now);
  const spanishOn = config.ediciones?.es === true;

  const user = [
    `Today is ${today}${urgente ? `, ${now.toISOString().slice(11, 16)} UTC` : ''}.`,
    // At weekends the markets are shut: a market wrap has nothing new, current affairs and considered pieces do.
    !urgente && [0, 6].includes(now.getUTCDay())
      ? `It is ${now.getUTCDay() === 6 ? 'Saturday' : 'Sunday'}: markets are closed, so prefer current affairs (the Spanish edition), AI, or a considered evergreen piece over a market move.`
      : '',
    spanishOn
      ? `Last 30 days: ${mix.en} articles in English, ${mix.es} in Spanish. Aim over the month for about ${Math.round((config.ediciones.parte_es ?? 0.5) * 100)} % in Spanish; on any given day the better story wins.`
      : 'The Spanish edition is switched off: plan for the English edition only.',
    tema
      ? `The editor has asked for this story today. Choose it (clave "manual") unless it is impossible to source, and plan it properly:\n${tema}`
      : '',
    `${urgente ? 'The flagged story, and the candidates that tell the same story' : 'Candidates from the Radar, best scored first'} (JSON, one per line):\n${candidatos.map((c) => JSON.stringify(forPrompt(c))).join('\n')}`,
    `Our trackers: ${trackers.map((t) => `${t.slug} (${t.title}, ${t.category})`).join('; ')}`,
    // Breaking news is chosen for being new, not for search demand.
    urgente ? '' : lectoresParaPlan(lectores),
    `Official data series we can chart (grafico):\n${catalogoParaPlan(spanishOn ? 'es' : 'en')}`,
    `Already waiting for review — do not duplicate:\n${pendientes.length ? pendientes.map((t) => `- ${t}`).join('\n') : '(nothing)'}`,
    `Recent office work:\n${recientes.length ? recientes.map((r) => `- ${r}`).join('\n') : '(none yet)'}`,
    `The archive (edition | slug | section | date | title | tags):\n${coverage}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const { json, usd } = await ask({
    label: urgente ? 'Planificación (última hora)' : 'Planificación',
    model: modeloDe(config, 'planificacion'),
    budget,
    system: urgente ? SYSTEM_URGENTE : SYSTEM,
    user,
    effort: 'medium',
    schema: planSchema(trackerSlugs, { urgente }),
    maxUsd: budget.share('planificacion'),
    maxTokens: 8000,
  });

  return { plan: validatePlan(json, { candidatos, articles, trackerSlugs, tema, urgente, spanishOn }), usd };
}

/** The model proposes; these rules decide what of the proposal stands. */
export function validatePlan(plan, { candidatos, articles, trackerSlugs, tema, urgente = false, spanishOn = true }) {
  const slugs = new Set(articles.map((a) => a.slug));
  const byKey = new Map(candidatos.map((c) => [c.clave, c]));
  const candidateUrls = new Set(candidatos.flatMap((c) => [c.url, c.post_url].filter(Boolean)));
  const known = new Set(candidatos.map((c) => c.clave));

  const edicion = plan.edicion === 'es' && spanishOn ? 'es' : 'en';
  const sections = categoriasDe(edicion);
  const categoria = sections.includes(plan.categoria)
    ? plan.categoria
    : sections.includes(SECCION_EQUIVALENTE[plan.categoria])
      ? SECCION_EQUIVALENTE[plan.categoria]
      : edicion === 'es'
        ? 'politica'
        : 'finance-markets';

  const out = {
    ...plan,
    edicion,
    categoria,
    tipo: urgente ? 'urgente' : plan.tipo,
    descartadas: plan.descartadas.filter((k) => known.has(k)),
    enlaces_internos: plan.enlaces_internos.filter((s) => slugs.has(s)),
    tracker: trackerSlugs.includes(plan.tracker) ? plan.tracker : '',
    grafico: SERIES_IDS.includes(plan.grafico) ? plan.grafico : '',
    pisa_a: slugs.has(plan.pisa_a) ? plan.pisa_a : '',
  };
  if (out.decision === 'skip') return out;

  const manual = Boolean(tema) && out.clave === 'manual';
  if (!manual && out.clave !== 'propio' && !byKey.has(out.clave)) {
    return { ...out, decision: 'skip', motivo_es: `La planificación eligió una clave que no existe (${out.clave}); hoy no se escribe.` };
  }
  if (urgente && !byKey.has(out.clave)) {
    return { ...out, decision: 'skip', motivo_es: 'Una pieza de última hora sale de lo que ha visto el Vigía, no de una idea propia.' };
  }
  out.candidato = byKey.get(out.clave) ?? null;
  // Research starts from documents the Radar found, plus any the editor pasted.
  const pasted = manual ? [...(tema.match(/https?:\/\/\S+/g) ?? [])] : [];
  out.fuentes_primarias = [
    ...new Set([...(out.candidato ? [out.candidato.url] : []), ...out.fuentes_primarias.filter((u) => candidateUrls.has(u)), ...pasted]),
  ];
  if (out.tipo === 'nota-de-datos') {
    // Data notes are written from our English trackers.
    if (out.edicion !== 'en') out.tipo = 'news';
    else {
      out.tracker = out.candidato?.tracker ?? out.tracker;
      out.grafico = ''; // a data note already charts its tracker
      if (!out.tracker) return { ...out, decision: 'skip', motivo_es: 'Una nota de datos necesita un tracker y no lo tiene.' };
    }
  }
  return out;
}

/**
 * Whether the month can still pay for a new article at this point of it: the
 * spend so far against the cap shared out evenly over the days, plus one
 * article of room (two for a breaking piece). Without it a busy first week
 * would leave the last one with nothing.
 */
export function withinPace({ spent, monthlyCap, perArticle, now = new Date(), urgente = false }) {
  if (!(monthlyCap > 0)) return { ok: true, ritmo: 0 };
  const days = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate();
  const ritmo = Math.min(monthlyCap, (monthlyCap * now.getUTCDate()) / days + perArticle * (urgente ? 2 : 1));
  return { ok: spent <= ritmo, ritmo };
}
