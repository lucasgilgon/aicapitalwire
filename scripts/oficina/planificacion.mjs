/**
 * Planificación — the editor's desk. Reads what the Radar found against what
 * the site already covers and what is already waiting for Lucas, and picks at
 * most one story. "Nothing today" is a valid answer and costs one small call.
 */

import { CATEGORIES } from './lib/contenido.mjs';
import { arr, ask, obj, oneOf, str } from './lib/llm.mjs';

const SYSTEM = `
You are the planning editor of AI Capital Wire, an independent publication on artificial intelligence, markets and geopolitics for investors. Its sections: artificial-intelligence (semiconductors, model economics, the AI capital cycle), finance-markets (central banks, rates, earnings, rotation), geopolitics-markets (export controls, sanctions, tariffs, defence, energy supply), ai-tools-reviews (research tools for investors).

Each working day you choose at most one article for the newsroom, from primary-source developments the Radar found. Choose what a serious investor in these themes would want explained today: a development with a clear, specific consequence for named companies, sectors, commodities or rates. Prefer the primary document over anything else.

Skip routine material: insider forms, routine anti-dumping reviews, procedural notices, holiday closures, minor personnel news, anything with no market consequence. Do not choose a story the site already covered unless the new document changes the picture — then say which article it overlaps (pisa_a). Never choose something that is already waiting for review.

A data note (nota-de-datos) is for one of our trackers moving meaningfully, and it is written from that tracker's series alone: no web research, no documents. Its angle can only describe what the series shows — the latest reading, the previous one, the change, a year ago, the series high and low. Choose it only when that is the whole story. If the story needs anything else — why it moved, who decided, a vote, a statement, the market reaction, other prices — plan it as news instead: take the primary document behind the move if the Radar found it (a central bank's statement, an agency's release), otherwise the tracker candidate itself, and set the tracker so it is embedded. Research then goes to the web for the rest. A central-bank rate decision is always news.
An evergreen piece of your own (clave "propio") only when no news candidate is worth it and the archive has a clear gap; not more than one a week (see the recent office work).

It is fine — often right — to publish nothing. Then decision is "skip".

Answer in JSON. motivo_es is for Lucas, the editor, in Spanish, one or two sentences. Everything else in English. List in descartadas the claves of candidates you considered and judged not worth an article, so they are not proposed again.
`.trim();

export function planSchema(trackerSlugs) {
  return obj({
    decision: oneOf(['write', 'skip']),
    motivo_es: str('Por qué, en español, para Lucas'),
    clave: str('clave of the chosen candidate, "propio" for your own evergreen idea, "manual" for the editor\'s request, "" when skipping'),
    tipo: oneOf(['news', 'evergreen', 'nota-de-datos']),
    categoria: oneOf(CATEGORIES),
    titulo_provisional: str(),
    angulo: str('The specific angle, in one paragraph'),
    por_que_ahora: str(),
    tickers: arr(str()),
    tracker: oneOf(['', ...trackerSlugs], 'Tracker to embed, or ""'),
    fuentes_primarias: arr(str(), 'URLs of the primary documents to research, taken from the candidates'),
    preguntas: arr(str(), 'Questions the research must answer'),
    enlaces_internos: arr(str(), 'Slugs of existing articles worth linking'),
    pisa_a: str('Slug of an existing article covering the same ground, or ""'),
    descartadas: arr(str()),
  });
}

export async function planificar({ config, budget, candidatos, articles, trackers, pendientes, recientes, tema, today }) {
  const trackerSlugs = trackers.map((t) => t.slug);
  const coverage = articles
    .filter((a) => !a.draft)
    .map((a) => `- ${a.slug} | ${a.category} | ${a.pubDate.slice(0, 10)} | ${a.title} | ${a.tags.slice(0, 6).join(', ')}`)
    .join('\n');

  const user = [
    `Today is ${today}.`,
    tema
      ? `The editor has asked for this story today. Choose it (clave "manual") unless it is impossible to source, and plan it properly:\n${tema}`
      : '',
    `Candidates from the Radar (JSON):\n${JSON.stringify(
      candidatos.map(({ clave, fuente, titulo, url, fecha, resumen, tickers, categoria, tipo, tracker }) => ({
        clave, fuente, titulo, url, fecha, resumen, tickers, categoria, tipo, tracker,
      })),
      null,
      1,
    )}`,
    `Our trackers: ${trackers.map((t) => `${t.slug} (${t.title}, ${t.category})`).join('; ')}`,
    `Already waiting for review — do not duplicate:\n${pendientes.length ? pendientes.map((t) => `- ${t}`).join('\n') : '(nothing)'}`,
    `Recent office work:\n${recientes.length ? recientes.map((r) => `- ${r}`).join('\n') : '(none yet)'}`,
    `The archive (slug | section | date | title | tags):\n${coverage}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const { json, usd } = await ask({
    label: 'Planificación',
    model: config.modelo,
    budget,
    system: SYSTEM,
    user,
    effort: 'medium',
    schema: planSchema(trackerSlugs),
    maxUsd: budget.share('planificacion'),
    maxTokens: 8000,
  });

  return { plan: validatePlan(json, { candidatos, articles, trackerSlugs, tema }), usd };
}

/** The model proposes; these rules decide what of the proposal stands. */
export function validatePlan(plan, { candidatos, articles, trackerSlugs, tema }) {
  const slugs = new Set(articles.map((a) => a.slug));
  const byKey = new Map(candidatos.map((c) => [c.clave, c]));
  const candidateUrls = new Set(candidatos.map((c) => c.url));
  const known = new Set(candidatos.map((c) => c.clave));

  const out = {
    ...plan,
    descartadas: plan.descartadas.filter((k) => known.has(k)),
    enlaces_internos: plan.enlaces_internos.filter((s) => slugs.has(s)),
    tracker: trackerSlugs.includes(plan.tracker) ? plan.tracker : '',
    pisa_a: slugs.has(plan.pisa_a) ? plan.pisa_a : '',
  };
  if (out.decision === 'skip') return out;

  const manual = Boolean(tema) && out.clave === 'manual';
  if (!manual && out.clave !== 'propio' && !byKey.has(out.clave)) {
    return { ...out, decision: 'skip', motivo_es: `La planificación eligió una clave que no existe (${out.clave}); hoy no se escribe.` };
  }
  out.candidato = byKey.get(out.clave) ?? null;
  // Research starts from documents the Radar found, plus any the editor pasted.
  const pasted = manual ? [...(tema.match(/https?:\/\/\S+/g) ?? [])] : [];
  out.fuentes_primarias = [
    ...new Set([...(out.candidato ? [out.candidato.url] : []), ...out.fuentes_primarias.filter((u) => candidateUrls.has(u)), ...pasted]),
  ];
  if (out.tipo === 'nota-de-datos') {
    out.tracker = out.candidato?.tracker ?? out.tracker;
    if (!out.tracker) return { ...out, decision: 'skip', motivo_es: 'Una nota de datos necesita un tracker y no lo tiene.' };
  }
  return out;
}
