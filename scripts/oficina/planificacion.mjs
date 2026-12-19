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
import { TruncatedError, arr, ask, bool, int, obj, oneOf, str } from './lib/llm.mjs';
import { lectoresParaPlan } from './lib/lectores.mjs';
import { SERIES_IDS, catalogoParaPlan } from './lib/series.mjs';

const EDITIONS = `
AI Capital Wire has two editions, and the English one comes first.

The English edition (aicapitalwire.com) is the main edition: artificial intelligence, markets and geopolitics for investors who want the trade, not the headline. Every story that is not specifically Spanish or European belongs here. Its sections: artificial-intelligence (semiconductors, model economics, the AI capital cycle), finance-markets (central banks, rates, earnings, rotation), geopolitics-markets (export controls, sanctions, tariffs, defence, energy supply), ai-tools-reviews (research tools for investors).

The Spanish edition (aicapitalwire.com/es/) is the smaller one, and only for news of national or European interest: what happens in Spain and in the European Union, for readers in Spain, told from the source. Its sections: inteligencia-artificial (only Spanish or European AI: EU rules such as the AI Act, Spanish and European AI agencies, programmes and companies), politica (Spanish politics: the Government, the Cortes, the parties, the laws, the BOE), economia (Spain and the euro area: prices, jobs, pensions, housing, taxes, the ECB), internacional (the European Union and Europe's place in the world, as it affects Spain).

Each candidate carries a hint, edicion: "en", "es" or "ambas". Spanish politics, the BOE, the Spanish Government, the INE, the Banco de España and the European Union's decisions as they affect Spain belong to the Spanish edition. Everything else belongs to the English edition: US filings, the Fed, trade, defence, energy, China, AI labs, models and chips, global markets and the big international stories. For "ambas", the test is the story's subject: Spain or the EU goes to the Spanish edition, anything else to the English one.

Social posts (alerta: true) are alarms, not sources: an outlet's or a public figure's own account says something may be happening. Choose one only if the story behind it can be established from a primary document or from established outlets — list in fuentes_primarias the URLs of the candidates that tell the same story (each candidate's "grupo" names them) and the link the post carries — or if what the person said is itself the news, and then the post is the record of their words. Never plan a story whose only source is a post by someone other than the person involved. "puntos" is a rough score by rule (what the document is, how many outlets tell the same story at once): a hint, not a verdict.

For the Spanish edition, write titulo_provisional, angulo, por_que_ahora and preguntas in Spanish; for the English edition, in English. In a Spanish political story, the questions must ask for the stated positions of the Government and of the main parties concerned, each from their own statements or established outlets, so the piece can give each side its due.
`.trim();

const SYSTEM = `
You are the planning editor of AI Capital Wire.

${EDITIONS}

Each working day you choose at most one article for the newsroom, for one edition, from what the Radar found. Choose the story that will most make that edition's reader stop and read: new, consequential, specific, established by a primary document. For the English edition: a development with a clear, specific consequence for named companies, sectors, commodities or rates. For the Spanish edition, only Spanish or European news: what changes for people in Spain, what the Government, the Cortes, a court or the European Union decided, told with the figure or the line that makes it news.

Skip routine material: insider forms, routine anti-dumping reviews, procedural notices, appointments, subsidies to named bodies, holiday closures, minor personnel news, local crime, celebrity news, anything with no consequence for the edition's reader. Do not choose a story the site already covered unless the new document changes the picture — then say which article it overlaps (pisa_a). Never choose something that is already waiting for review.

A data note (nota-de-datos, English edition only) is for one of our trackers moving meaningfully, and it is written from that tracker's series alone: no web research, no documents. Its angle can only describe what the series shows — the latest reading, the previous one, the change, a year ago, the series high and low. Choose it only when that is the whole story. If the story needs anything else — why it moved, who decided, a vote, a statement, the market reaction, other prices — plan it as news instead: take the primary document behind the move if the Radar found it (a central bank's statement, an agency's release), otherwise the tracker candidate itself, and set the tracker so it is embedded. Research then goes to the web for the rest. A central-bank rate decision is always news.
Score the chosen story (puntuacion, 1 to 5 each): fit with the publication, novelty, value for the reader, quality of the evidence and follow-up potential. Be strict: a 3 is ordinary. When nothing scores well, skip: «no story today» is a valid and cheap answer.
Write afirmacion_central in the language of the primary document, close to its own words, with the figure: the evidence desk opens that document and looks for it before the piece is commissioned. A headline that only a post, a tracker or the press supports waits until the issuer's document says it.
Follow-up: when the archive or the follow-up list already covers the subject, decide whether today's document makes a new story (nueva), updates our piece (actualizacion, with pisa_a set: the update is linked from the old piece) or only sets a date to come back (seguimiento_futuro: no article today). Say what changed (que_cambia) and the next datum that could change the reading (proximo_dato).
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

export function planSchema(trackerSlugs, { urgente = false, insignia = false } = {}) {
  return obj({
    decision: oneOf(['write', 'skip']),
    motivo_es: str('Por qué, en español, para Lucas'),
    clave: str('clave of the chosen candidate, "propio" for your own evergreen idea, "manual" for the editor\'s request, "" when skipping'),
    edicion: oneOf(EDICIONES, 'en: the English edition; es: the Spanish edition, /es/'),
    tipo: oneOf(urgente ? ['urgente'] : ['news', 'evergreen', 'nota-de-datos']),
    categoria: oneOf([...CATEGORIES, ...SECCIONES], 'A section of the chosen edition'),
    titulo_provisional: str(),
    afirmacion_central: str('The one factual claim the headline rests on, in the language of its primary document and in its words: the figure, the names, the decision. The evidence desk looks for it in that document before the piece is commissioned. "" when skipping'),
    puntuacion: obj({
      encaje: int('1-5: fit with AI Capital Wire (AI, capital markets, geopolitics; for /es/, Spanish current affairs) and with what our readers come for'),
      novedad: int('1-5: new information, not covered by us or already known'),
      valor: int('1-5: what the reader can do or understand with it'),
      evidencia: int('1-5: quality of the evidence: 5 = the issuer\'s own document says it; 1 = posts or press only'),
      seguimiento: int('1-5: follow-up potential: a story we can come back to as the next figure lands'),
    }),
    seguimiento: oneOf(['nueva', 'actualizacion', 'seguimiento_futuro'], 'nueva: a new story; actualizacion: it updates an article we have (pisa_a) and the new piece links it; seguimiento_futuro: nothing new to write today, come back when the next figure lands'),
    que_cambia: str('What changed since our last piece on this, with the figures before and after, or ""'),
    proximo_dato: str('The next figure, decision or document that could change the reading, with its date if known'),
    proximo_dato_fecha: str('YYYY-MM-DD of that next datum, or ""'),
    angulo: str('The specific angle, in one paragraph'),
    por_que_ahora: str(),
    tickers: arr(str()),
    tracker: oneOf(['', ...trackerSlugs], 'Tracker to embed, or ""'),
    grafico: oneOf(['', ...SERIES_IDS], 'Official data series to chart in the article, or ""'),
    fuentes_primarias: arr(str(), 'URLs of the primary documents to research, taken from the candidates'),
    preguntas: arr(str(), 'Questions the research must answer'),
    enlaces_internos: arr(str(), 'Slugs of existing articles worth linking'),
    ...(insignia && !urgente ? { insignia: bool("true only for the week's flagship: a long, reusable investigation with evidence score 4 or 5") } : {}),
    pisa_a: str('Slug of an existing article covering the same ground, or ""'),
    descartadas: arr(str()),
  });
}

const clip = (text, n) => {
  const t = String(text ?? '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t;
};

/** A candidate as the planner reads it: short fields, empty ones left out, so 40 of them fit with room to answer. */
const forPrompt = ({ clave, fuente, titulo, url, fecha, t, resumen, tickers, categoria, tipo, tracker, edicion, alerta, puntos, motivo, grupo, post_url, tambien_en }) => {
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
    // Outlets telling the same story, merged into this candidate by the Radar.
    ...(tambien_en?.length ? { tambien_en: tambien_en.map((x) => x.fuente).slice(0, 4) } : {}),
  };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined && v !== null && v !== ''));
};

/** How many articles each edition published in the last 30 days, for the share the planner aims at. */
export function editionMix(articles, now = new Date()) {
  const since = now.getTime() - 30 * 864e5;
  const recent = articles.filter((a) => !a.draft && Date.parse(a.pubDate) >= since);
  return { en: recent.filter((a) => a.edicion !== 'es').length, es: recent.filter((a) => a.edicion === 'es').length };
}

export async function planificar({
  config,
  budget,
  candidatos,
  articles,
  trackers,
  pendientes,
  recientes,
  tema,
  today,
  urgente = false,
  now = new Date(),
  lectores = null,
  antecedentes = '',
  seguimientos = [],
  pendientesEvidencia = [],
  insignia = false,
}) {
  const trackerSlugs = trackers.map((t) => t.slug);
  const coverage = articles
    .filter((a) => !a.draft)
    .slice(0, 100)
    .map((a) => `- ${a.edicion ?? 'en'} | ${a.slug} | ${a.category} | ${a.pubDate.slice(0, 10)} | ${clip(a.title, 110)} | ${a.tags.slice(0, 4).join(', ')}`)
    .join('\n');
  const mix = editionMix(articles, now);
  const spanishOn = config.ediciones?.es === true;

  const userFor = (lista) => [
    `Today is ${today}${urgente ? `, ${now.toISOString().slice(11, 16)} UTC` : ''}.`,
    // At weekends the markets are shut: a market wrap has nothing new, current affairs and considered pieces do.
    !urgente && [0, 6].includes(now.getUTCDay())
      ? `It is ${now.getUTCDay() === 6 ? 'Saturday' : 'Sunday'}: markets are closed, so prefer AI, geopolitics or a considered evergreen piece for the English edition over a market move; a Spanish or European story only if it is clearly the best of the day.`
      : '',
    spanishOn
      ? `Last 30 days: ${mix.en} articles in English, ${mix.es} in Spanish. The English edition comes first: keep Spanish to at most about ${Math.round((config.ediciones.parte_es ?? 0.25) * 100)} % of the month's articles, and only for Spanish or European news; when an English and a Spanish story are close, choose the English one.`
      : 'The Spanish edition is switched off: plan for the English edition only.',
    tema
      ? `The editor has asked for this story today. Choose it (clave "manual") unless it is impossible to source, and plan it properly:\n${tema}`
      : '',
    `${urgente ? 'The flagged story, and the candidates that tell the same story' : 'Candidates from the Radar, best scored first'} (JSON, one per line):\n${lista.map((c) => JSON.stringify(forPrompt(c))).join('\n')}`,
    `Our trackers: ${trackers.map((t) => `${t.slug} (${t.title}, ${t.category})`).join('; ')}`,
    // Breaking news is chosen for being new, not for search demand.
    urgente ? '' : lectoresParaPlan(lectores),
    `Official data series we can chart (grafico):\n${catalogoParaPlan(spanishOn ? 'es' : 'en')}`,
    antecedentes ? `Our earlier coverage related to the candidates (archive, company sheets, previous files):\n${antecedentes}` : '',
    seguimientos?.length ? `Follow-ups we set ourselves (due first):\n${seguimientos.map((s) => `- ${s.fecha || 'sin fecha'}: ${s.tema} — next datum: ${s.proximo_dato}`).join('\n')}` : '',
    insignia && !urgente
      ? "No flagship yet this week. If today's best story deserves it, mark it as the week's flagship (insignia: true): a long, reusable investigation, ideally on who finances and builds AI infrastructure and who gets paid, or a major policy or regulatory document, with the issuer's own documents (evidence 4 or 5). Otherwise false: a short daily piece is fine."
      : '',
    pendientesEvidencia?.length ? `Stories waiting for their primary evidence (choose one again only if a candidate now brings that document):\n${pendientesEvidencia.map((p) => `- ${p.clave}: ${p.titulo} — falta: ${p.falta}`).join('\n')}` : '',
    `Already waiting for review — do not duplicate:\n${pendientes.length ? pendientes.map((t) => `- ${t}`).join('\n') : '(nothing)'}`,
    `Recent office work:\n${recientes.length ? recientes.map((r) => `- ${r}`).join('\n') : '(none yet)'}`,
    `The archive (edition | slug | section | date | title | tags):\n${coverage}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  // A cut-off answer is retried once with half the candidates and less
  // thinking, inside what is left of the step's share: the first attempt is
  // paid for and counts. The best-scored half stays.
  let lista = candidatos;
  let usd = 0;
  let json;
  let reintentos = 0;
  for (;;) {
    try {
      const r = await ask({
        label: urgente ? 'Planificación (última hora)' : 'Planificación',
        model: modeloDe(config, 'planificacion'),
        budget,
        system: urgente ? SYSTEM_URGENTE : SYSTEM,
        user: userFor(lista),
        effort: reintentos ? 'low' : 'medium',
        schema: planSchema(trackerSlugs, { urgente, insignia }),
        maxUsd: budget.share('planificacion') - usd,
        maxTokens: 8000,
      });
      usd += r.usd;
      json = r.json;
      break;
    } catch (err) {
      if (!(err instanceof TruncatedError) || reintentos >= 1 || lista.length < 2) throw err;
      usd += err.usd ?? 0;
      reintentos += 1;
      lista = lista.slice(0, Math.ceil(lista.length / 2));
    }
  }

  const plan = validatePlan(json, { candidatos: lista, articles, trackerSlugs, tema, urgente, spanishOn, umbral: config.planificacion?.umbral ?? 0, insignia });
  return { plan: reintentos ? { ...plan, reintentos } : plan, usd };
}

/**
 * Whether this run may propose the week's flagship: switched on in the config,
 * none in the last seven days (state.insignias, the dates flagships opened as
 * PRs), and at most 70 % of the month's budget spent, so the long piece never
 * eats the daily ones.
 */
export function insigniaPermitida(state, config, { now = new Date(), spent = 0 } = {}) {
  if (!config.planificacion?.insignia_semanal) return false;
  const cap = config.gasto?.tope_mensual_usd ?? 0;
  if (cap <= 0 || spent > cap * 0.7) return false;
  const semana = now.getTime() - 7 * 864e5;
  return !(state.insignias ?? []).some((t) => Date.parse(t) > semana);
}

/** The five scores, clamped to 1–5, and their total out of 25. */
export function puntuar(p = {}) {
  const keys = ['encaje', 'novedad', 'valor', 'evidencia', 'seguimiento'];
  const out = Object.fromEntries(keys.map((k) => [k, Math.min(5, Math.max(1, Math.round(Number(p?.[k]) || 1)))]));
  return { ...out, total: keys.reduce((n, k) => n + out[k], 0) };
}

/** The model proposes; these rules decide what of the proposal stands. */
export function validatePlan(plan, { candidatos, articles, trackerSlugs, tema, urgente = false, spanishOn = true, umbral = 0, insignia = false }) {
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
  out.puntuacion = puntuar(plan.puntuacion);
  // Lucas's own requests are marked as his and go through the same fact-checking.
  out.encargo = Boolean(tema) && out.clave === 'manual' ? 'lucas' : '';
  out.seguimiento = ['nueva', 'actualizacion', 'seguimiento_futuro'].includes(plan.seguimiento) ? plan.seguimiento : 'nueva';
  if (out.seguimiento === 'actualizacion' && !out.pisa_a) out.seguimiento = 'nueva';
  out.proximo_dato_fecha = /^\d{4}-\d{2}-\d{2}$/.test(plan.proximo_dato_fecha ?? '') ? plan.proximo_dato_fecha : '';
  // One flagship a week, and only on strong evidence: the code decides, not the proposal.
  out.insignia = Boolean(insignia && !urgente && plan.insignia === true && ['news', 'evergreen'].includes(out.tipo) && out.puntuacion.evidencia >= 4);
  if (out.decision === 'skip') return out;
  if (!urgente && !out.encargo && umbral > 0 && out.puntuacion.total < umbral) {
    return { ...out, decision: 'skip', motivo_es: `Sin historia: la mejor candidata puntúa ${out.puntuacion.total} de 25 y el mínimo es ${umbral}. ${out.motivo_es}` };
  }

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
