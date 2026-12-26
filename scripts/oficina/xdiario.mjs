#!/usr/bin/env node
/**
 * X diario — lo que sale en X además del hilo de cada artículo nuevo.
 * Un tipo por ejecución (lo elige el workflow según la hora):
 *
 *   viral     un post suelto, SIN enlace (0,015 $ en vez de 0,20 $), con el dato
 *             más llamativo del último artículo sin usar.
 *   tema      un hilo de datos del momento que NO es de un artículo: sale de un
 *             tracker (FRED, EIA… leídos de la fuente primaria) que se ha movido,
 *             y acaba en un enlace a su gráfico en la web. El primer post va sin
 *             enlace: el gancho tiene que leerse solo.
 *   roiblaze  un post de ROIBlaze, el estudio de diseño web de Lucas, escrito por
 *             Claude solo con lo que dice oficina/roiblaze.md.
 *
 * Nada de esto sale sin pasar por el mismo filtro: cada cifra tiene que estar en
 * la fuente que se le dio a Claude, ni una frase prohibida del verificador, sin
 * enlaces donde no toca. Si el texto no pasa dos intentos, ese día no hay post:
 * es mejor callar que publicar algo sin comprobar.
 *
 * Solo con el envío en «automatico»: con «manual» la oficina no publica nada sola.
 *
 *   node scripts/oficina/xdiario.mjs --tipo viral|tema|roiblaze
 */

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { loadConfig, modeloDe, ROOT } from './lib/config.mjs';
import { addSpend, openState, record, spentThisMonth } from './lib/estado.mjs';
import { Budget, BudgetError } from './lib/gasto.mjs';
import { github } from './lib/github.mjs';
import { loadAllArticles, loadTrackers, SITE_URL } from './lib/contenido.mjs';
import { arr, ask, int, obj, str } from './lib/llm.mjs';
import { extractFigures, unsupportedFigures } from './lib/cifras.mjs';
import { clip } from './lib/texto.mjs';
import { FORBIDDEN, FORBIDDEN_ES } from './lib/verificar.mjs';
import { hiloX, X_SECRETS, xAccessToken, xCosteHilo, xCosteImagenes, xLength, xPostThread, xSubirImagen } from './lib/redes.mjs';
import { cupoX } from './lib/xcupo.mjs';
import { envioManual } from './distribucion.mjs';
import { LABEL } from './publicacion.mjs';
import { renderDashboard, runUrl, stepSummary } from './direccion.mjs';

export const TIPOS = ['viral', 'tema', 'roiblaze'];
/** Under X's 280, with room. */
export const MAX_POST = 270;
/** With a link in the post: X counts it as 23, plus the blank line before it. */
export const MAX_POST_CON_ENLACE = 250;
/** More figures than this in a post is a pile of statistics (the first real post had six and nobody cared). */
export const MAX_CIFRAS_VIRAL = 3;
export const MAX_CIFRAS_GANCHO = 3;
export const MAX_CIFRAS_POST = 4;
const ROIBLAZE_URL = 'https://www.roiblaze.com/';

// ---------------------------------------------------------------------------
// What may be said
// ---------------------------------------------------------------------------

/** No link and no bare domain (X turns "roiblaze.com" into a link, and a link costs 13 times more). */
export const sinEnlace = (texto) => !/https?:\/\/|\bwww\.|\b[a-z0-9-]+\.(?:com|es|net|org|io|ai|eu|co|dev|app)\b/i.test(texto);

/** What ROIBlaze may never be heard saying, whatever Claude writes. */
export const PROHIBIDAS_ROIBLAZE = [
  [/\bgratis\b|\bgratuit[oa]s?\b/i, 'dice «gratis»'],
  [/\b(?:el|la|lo|los|las) mejor(?:es)?\b|\bl[íi]der(?:es)?\b|\bn[úu]mero (?:1|uno)\b|\bn\.º ?1\b/i, 'superlativo que nadie puede comprobar'],
  [/\bprimer[oa]s? (?:en|de|puesto en) google\b|\bposicion(?:ar|amos|arte|amiento)\b/i, 'promete posiciones en Google'],
  [/\bgarantiz(?:o|amos|ar|ado|ada|ados|adas)\b/i, 'promete algo que la web no garantiza'],
  [/\bm[aá]s (?:clientes|ventas|visitas|llamadas|reservas)\b|\bduplica\w*|\bmultiplica\w*/i, 'promete resultados'],
  [/\b(?:rese[ñn]as?|estrellas|valoraci(?:ón|ones)|testimonios?|opiniones)\b/i, 'usa reseñas o valoraciones'],
  [/\b\d{3}[ .-]?\d{3}[ .-]?\d{3}\b/, 'escribe un teléfono'],
  [/\blucas\b/i, 'dice el nombre de la persona: habla ROIBlaze, sin nombres'],
  [/\balcorc[oó]n\b/i, 'dice de qué ciudad es: no se dice'],
  [/(?=[^]*\blanding\b)(?=[^]*\bbaj(?:a|an|ar|ará|arán|aría)\b)/i, 'dice que la cuota baja y en la Landing no baja (pasa de 79 € a 80 € en el mes 13)'],
];

/**
 * Why a post cannot go out, in the words Claude is shown to correct itself.
 * @param {string} texto
 * @param {object} o
 * @param {string[]} o.evidencia   every string the figures may come from
 * @param {'en'|'es'} [o.locale]
 * @param {number} [o.max]
 * @param {boolean} [o.enlace]     the post may carry a link
 * @param {number} [o.maxCifras]    more figures than this is a pile of statistics, not a post
 * @param {RegExp} [o.marca]       a word the post must contain
 * @param {Array<[RegExp, string]>} [o.extra] more forbidden phrases
 * @returns {string[]}
 */
export function problemasDePost(texto, { evidencia, locale = 'en', max = MAX_POST, enlace = false, marca = null, maxCifras = null, extra = [] }) {
  const t = String(texto ?? '').trim();
  if (!t) return ['el post está vacío'];
  const problemas = [];
  if (xLength(t) > max) problemas.push(`pasa de ${max} caracteres (${xLength(t)})`);
  if (!enlace && !sinEnlace(t)) problemas.push('lleva un enlace o un dominio y tiene que ir sin ninguno');
  if (/(^|[\s(])@\w/.test(t)) problemas.push('menciona una cuenta con @');
  if ((t.match(/#\w/g) ?? []).length > 2) problemas.push('lleva más de dos etiquetas');
  if (marca && !marca.test(t)) problemas.push(`no dice «${marca.source.replace(/\\/g, '')}»`);
  if (maxCifras != null) {
    const n = extractFigures(t, { locale }).length;
    if (n > maxCifras) problemas.push(`lleva ${n} cifras y el máximo son ${maxCifras}: es un volcado de datos, no un post; quédate con la cifra que sostiene la idea y cuéntala con palabras`);
  }
  for (const [re, porque] of [...(locale === 'es' ? [...FORBIDDEN_ES, ...FORBIDDEN] : FORBIDDEN), ...extra]) {
    if (re.test(t)) problemas.push(`frase prohibida: ${porque}`);
  }
  for (const f of unsupportedFigures(t, evidencia, { locale })) {
    if (f.gravedad === 'grave') problemas.push(`la cifra «${f.cifra}» no está en la fuente (…${f.contexto}…)`);
  }
  return problemas;
}

// ---------------------------------------------------------------------------
// What to write about
// ---------------------------------------------------------------------------

/** The newest published article of the last `dias` days that no post has used yet. */
export function elegirArticulo(articulos, { state, now = new Date(), dias = 10, ediciones = ['en'] }) {
  const usados = new Set(state.redes?.postdia?.usados ?? []);
  const desde = now.getTime() - dias * 864e5;
  return (
    articulos
      .filter((a) => !a.draft && ediciones.includes(a.edicion))
      .filter((a) => {
        const t = Date.parse(a.pubDate);
        return t <= now.getTime() && t >= desde && !usados.has(`${a.edicion}:${a.slug}`);
      })
      .sort((a, b) => Date.parse(b.pubDate) - Date.parse(a.pubDate))[0] ?? null
  );
}

const redondea = (n, d = 2) => Number(n.toFixed(d));

/** The numbers a thread may use: the tracker's own and the few derived from them here, so Claude never has to calculate. */
export function resumenTracker(t) {
  const serie = t.series ?? [];
  if (serie.length < 2) return null;
  const ult = serie.at(-1);
  const ant = serie.at(-2);
  const cambio = redondea(ult.value - ant.value);
  const pct = ant.value ? redondea(((ult.value - ant.value) / Math.abs(ant.value)) * 100, 1) : null;
  const max = serie.reduce((m, p) => (p.value > m.value ? p : m));
  const min = serie.reduce((m, p) => (p.value < m.value ? p : m));
  return { ult, ant, cambio, pct, max, min, primero: serie[0], recientes: serie.slice(-8) };
}

/** The tracker that moved most between its last two points and has not had a thread lately. */
export function elegirTracker(trackers, { state, now = new Date(), diasSinRepetir = 14, maxAntiguedadDias = 40 }) {
  const usados = state.redes?.temas?.usados ?? {};
  const candidatos = [];
  for (const t of trackers) {
    const actualizado = Date.parse(String(t.updated));
    if (!Number.isFinite(actualizado) || now.getTime() - actualizado > maxAntiguedadDias * 864e5) continue;
    const ultimoUso = usados[t.slug] ? Date.parse(usados[t.slug]) : 0;
    if (now.getTime() - ultimoUso < diasSinRepetir * 864e5) continue;
    const r = resumenTracker(t);
    if (!r || r.pct == null) continue;
    candidatos.push({ tracker: t, resumen: r });
  }
  candidatos.sort((a, b) => Math.abs(b.resumen.pct) - Math.abs(a.resumen.pct));
  return candidatos[0] ?? null;
}

/** The facts of a thread about a tracker, as text: this is what Claude reads and what its figures are checked against. */
export function hechosTracker(t, r) {
  const unidad = t.unit ? ` (${t.unit})` : '';
  return [
    `Tracker: ${t.title}${unidad}`,
    `Question it answers: ${t.question ?? ''}`,
    `Source: ${t.source?.name ?? ''}, retrieved ${t.source?.retrieved ?? t.updated}`,
    `Method: ${t.method ?? ''}`,
    `Last value: ${r.ult.value} on ${r.ult.date}`,
    `Previous value: ${r.ant.value} on ${r.ant.date}`,
    `Change between the last two values: ${r.cambio > 0 ? '+' : ''}${r.cambio}${r.pct != null ? ` (${r.pct > 0 ? '+' : ''}${r.pct}%)` : ''}`,
    `Highest value in the series: ${r.max.value} on ${r.max.date}`,
    `Lowest value in the series: ${r.min.value} on ${r.min.date}`,
    `First value in the series: ${r.primero.value} on ${r.primero.date}`,
    `Most recent values: ${r.recientes.map((p) => `${p.date}: ${p.value}`).join('; ')}`,
    t.body ? `Notes:\n${clip(t.body, 3000)}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export const enlaceTracker = (slug, campana) => `${SITE_URL}/trackers/${slug}/?utm_source=x&utm_medium=social&utm_campaign=${encodeURIComponent(campana)}`;

/** One angle a day, in turn, so two ROIBlaze posts in a row never make the same point. */
export const ANGULOS_ROIBLAZE = [
  'el precio desde el que empieza una web (la Landing) y lo que lleva',
  'el plazo: cuántos días tarda una web y qué pasa en cada tramo',
  'la garantía: qué pasa si el diseño no te convence',
  'pago único o cuota mensual: qué lleva cada uno',
  'el mes 13: la web pasa a ser tuya y la cuota pasa a la de mantenimiento (baja en Presencia Online, Negocio Digital y Tienda Online; en la Landing no baja)',
  'trabajar con una sola persona y un máximo de 3 proyectos al mes',
  'el presupuesto cerrado y por escrito en menos de 24 horas laborables',
  'la tienda online: qué incluye y cuánto cuesta',
  'Presencia Online: la web completa de un negocio local',
  'sin permanencia: irte cuando quieras y llevarte la web',
  'la primera reunión: dónde, cuánto cuesta y en qué zonas',
  'una de las webs en producción (Panda Cars, Shizukesa o Reformas Quiñones) y lo que se hizo',
  'la hora de cambios al mes y el mantenimiento',
  'Recepción IA 24/7: un agente que atiende cuando no puedes coger el teléfono',
  'el SEO local sin promesas: qué incluye cada plan y qué no se promete',
  'cómo se trabaja: los cuatro pasos desde la llamada hasta la publicación',
];

/** While the offer runs, ROIBlaze talks only about paying once: no angle about monthly fees, the 13th month or leaving. */
export const angulosDe = (sinCuota = false) => (sinCuota ? ANGULOS_ROIBLAZE.filter((a) => !/cuota|permanencia|mes 13/i.test(a)) : ANGULOS_ROIBLAZE);

export const anguloDe = (n, sinCuota = false) => {
  const lista = angulosDe(sinCuota);
  return lista[n % lista.length];
};

// ---------------------------------------------------------------------------
// The limited-time offer (config: distribucion.redes.x.diario.roiblaze.oferta)
// ---------------------------------------------------------------------------

/** The real webs whose photos (their roiblaze.com screenshots) go in the offer thread. */
export const FOTOS_ROIBLAZE = {
  'panda-cars': { archivo: 'oficina/fotos/roiblaze/panda-cars.webp', nombre: /panda/i },
  shizukesa: { archivo: 'oficina/fotos/roiblaze/shizukesa.webp', nombre: /shizukesa/i },
  'reformas-quinones': { archivo: 'oficina/fotos/roiblaze/reformas-quinones.webp', nombre: /qui[ñn]ones/i },
};

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
/** «2027-01-10» → «10 de enero». */
export const fechaEs = (iso) => {
  const [, m, d] = String(iso).split('-').map(Number);
  return `${d} de ${MESES[m - 1]}`;
};
/** Today's date in Madrid as «2027-01-10»: the offer lasts until the end of that day there. */
export const diaMadrid = (now) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' }).format(now);

/** The offer, if it is on and its last day has not passed; null otherwise (it expires by itself). */
export function ofertaVigente(config, now = new Date()) {
  const o = config.distribucion?.redes?.x?.diario?.roiblaze?.oferta;
  return o?.activa && diaMadrid(now) <= o.hasta ? o : null;
}

/** Whether it is time for the offer thread: never sent, or `hilo_cada_dias` days since the last one (0 = once). */
export function hiloDebido(state, oferta, now = new Date()) {
  const ultimo = state.redes?.roiblaze?.oferta_hilo;
  if (!ultimo) return true;
  if (!oferta.hilo_cada_dias) return false;
  return (Date.parse(diaMadrid(now)) - Date.parse(ultimo)) / 864e5 >= oferta.hilo_cada_dias;
}

/** What Claude is told about the offer: it goes under the fact sheet and wins over its price table. */
export const textoOferta = (o) =>
  `## OFERTA VIGENTE (manda sobre la tabla de planes de arriba)\n\nHasta el ${fechaEs(o.hasta)} de ${o.hasta.slice(0, 4)}, incluido, la Landing cuesta ${o.precio_eur} € en pago único, en vez de ${o.precio_normal_eur} €. ${o.texto ?? ''}`.trim();

/** Only paying once is offered for now, so nothing about monthly fees goes out (the Landing's 79 € is one). */
export const PROHIBIDAS_OFERTA = [[/\bcuotas?\b|\bmensualidad(?:es)?\b|\b79\b/i, 'habla de cuotas mensuales y ahora solo se ofrece el pago único']];

/** Every `cada` posts one carries the link (0 = never). */
export const llevaEnlace = (n, cada) => cada > 0 && n % cada === cada - 1;

// ---------------------------------------------------------------------------
// Claude
// ---------------------------------------------------------------------------

/** Where the model is told to aim: models miscount characters, so leave room under the real limit. */
export const MARGEN = (max) => max - 40;

const POST_SCHEMA = obj({ post: str('The post, ready to publish') });
const HILO_SCHEMA = obj({ posts: arr(str(), '4 to 6 posts; the first is the hook') });

/** One shape a day, in turn, so the account never sounds like a template. */
export const FORMAS_VIRAL = [
  'a contrast: two things that should go together and do not',
  'an irony: the people who do or build something cannot do the obvious thing with it',
  'plain English: the hard result put the way a smart friend would say it over dinner',
  'a consequence: what changes, and for whom, because of the fact',
  'a question the facts answer: ask it, then answer in one line',
  'one number only, in context, and what it means in human terms',
];

export const formaDe = (n) => FORMAS_VIRAL[n % FORMAS_VIRAL.length];

const VIRAL_SYSTEM = `
You write ONE standalone post for X from the AI Capital Wire account (AI, capital and geopolitics, for investors), built from a single article. Its only job: make a stranger stop scrolling, think "wait, really?", and share it or follow.

How:
- Take ONE idea from the article, the most surprising or the most consequential, and drop everything else. Never summarise the article and never line up findings.
- The first line carries the tension in plain words (an irony, a contradiction, a consequence), not a statistic. Someone who has never heard of the topic must understand it at once and want the next line.
- At most 2 figures in the whole post (3 only if the idea cannot work without), each one carrying the point and with enough context to mean something. Never put statistics one after another. A figure can be said in words when that is clearer ("less than half", "one in three") as long as it follows directly from a figure in the article.
- Short sentences, usually one per line with a blank line between them. The last line lands the "so what" for an investor or a builder, using only what follows directly from the facts: no new facts, no prediction, no advice.
- A human voice, plain words, no jargon. Never open with "Here's", "Thread", "Breaking" or a count of what was found.

Hard rules: only facts and figures that are in the article; no hype, no clickbait, no teaser the post does not pay off; never tell anyone to buy or sell. NO link, no domain name, no @ mentions, no hashtags, at most one emoji. British spelling. Aim for 150 to ${MARGEN(MAX_POST)} characters and never go over ${MAX_POST}: a post over the limit is thrown away and you count characters badly, so leave room.

What NOT to do, a pile of statistics with no idea in it (this one was published and fell flat): "OpenAI asked 94 of its own researchers what their Codex agents had decided. They got 45% right, and said they were unsure 43% of the time. On decisions rated most important, accuracy was 51% against 33% for random guessing. Codex disclosed only 60% of those decisions."

The shape that works (placeholders, not words to copy):
[The irony or the consequence, in one plain sentence.]

[The one figure that proves it, with its context.]

[The so-what, in one line.]
`.trim();

const TEMA_SYSTEM = `
You write a thread for X from the AI Capital Wire account about ONE data tracker. The goal: make strangers stop, read to the end and click through to the full chart on the site.

Post 1 (the hook) must work alone: the one thing in the data that makes a smart person think "wait, really?", the surprise or the consequence in plain words, with at most 3 figures. Never open with the name of the tracker or with a list of numbers. No link.
Posts 2 to 4: one idea per post. Each starts with the point in plain words and then gives the figure that proves it, with at most 4 figures per post. Say what moved and by how much; give a cause only if the notes state it. Short sentences, a human voice, no jargon.
The last post tells the reader, in one short sentence, that the full chart is on AI Capital Wire. Do NOT write any link or domain: it is added after it.

Hard rules: use only the numbers in the facts you are given and quote them as they are, never calculate a new one; no hype, no clickbait, no advice to buy or sell. No @ mentions, no hashtags beyond two, at most one emoji in the whole thread. British spelling. Aim for about ${MARGEN(MAX_POST)} characters per post and never go over ${MAX_POST} (a post over the limit is thrown away and you count characters badly, so leave room); 4 to 6 posts.
`.trim();

const roiblazeSystem = (max) =>
  `
Escribes UN post para X, en español de España, de ROIBlaze, un estudio de diseño web. Sale desde la cuenta de AI Capital Wire, así que el post tiene que dejar claro que habla ROIBlaze: nómbralo al menos una vez. Usa solo lo que dice la hoja <datos>: ninguna cifra, precio, plazo, condición, zona ni proyecto que no esté ahí. Habla en primera persona del singular, como quien lleva ROIBlaze (trabaja solo), sin decir nunca su nombre ni de qué ciudad es, con tono directo y sin adornos, a un dueño de negocio que no sabe de webs. Tiene que parar a quien hace scroll: abre con el dato concreto (un precio, un plazo, una condición que sorprenda), no con un saludo ni con una pregunta retórica. Nada de promesas de resultados ni de posiciones en Google, nada de reseñas ni valoraciones, no digas «gratis», sin teléfono, sin correo, sin etiquetas ni menciones, como mucho un emoji. Cada día se te da un ángulo distinto y los posts recientes: no repitas su arranque ni su frase final. Apunta a unos ${MARGEN(max)} caracteres y no pases nunca de ${max}: un post que se pasa se descarta y se te da mal contar caracteres, así que deja margen. Si hay una línea de enlace al final, no la escribas: se añade después.
`.trim();

/** Up to three tries: each one is told what was wrong with the last (a few cents at most). */
export async function conReintento(intento) {
  let aviso = '';
  let ultimo = null;
  for (let i = 0; i < 3; i += 1) {
    ultimo = await intento(aviso);
    if (!ultimo.problemas.length) return ultimo;
    aviso = `\n\nYour previous attempt was rejected for: ${ultimo.problemas.join('; ')}. Fix every one of them (if it was too long, cut words until it is clearly under the limit) and answer again. / Tu intento anterior se rechazó por: ${ultimo.problemas.join('; ')}.`;
  }
  return ultimo;
}

const preguntar = ({ config, budget, system, user, schema, maxTokens, effort = 'low' }) =>
  ask({
    label: 'X diario',
    model: modeloDe(config, 'distribucion'),
    budget,
    system,
    user,
    effort,
    schema,
    maxUsd: budget.share('distribucion'),
    minOutputTokens: 500,
    maxTokens,
  });

async function generarViral({ config, state, now, budget }) {
  const d = config.distribucion.redes.x.diario.viral;
  const a = elegirArticulo(await loadAllArticles(), { state, now, dias: d.dias, ediciones: ['en'] });
  if (!a) return { nada: `no hay un artículo en inglés de los últimos ${d.dias} días sin usar` };
  const evidencia = [a.title, a.description, a.body];
  const n = state.redes?.postdia?.n ?? 0;
  const r = await conReintento(async (aviso) => {
    const { json, usd } = await preguntar({
      config,
      budget,
      system: VIRAL_SYSTEM,
      user: `Today's shape: ${formaDe(n)}.\n\n<article>\n# ${a.title}\n\n${a.description}\n\n${clip(a.body, 8000)}\n</article>${aviso}`,
      schema: POST_SCHEMA,
      maxTokens: 2000,
      effort: 'medium',
    });
    const post = String(json.post ?? '').trim();
    return { posts: [post], usd, problemas: problemasDePost(post, { evidencia, locale: a.edicion, maxCifras: MAX_CIFRAS_VIRAL }) };
  });
  return {
    ...r,
    etiqueta: a.title,
    marcar: (s) => {
      s.redes.postdia = { usados: [...(s.redes.postdia?.usados ?? []), `${a.edicion}:${a.slug}`].slice(-40), n: n + 1 };
    },
  };
}

async function generarTema({ config, state, now, budget }) {
  const d = config.distribucion.redes.x.diario.tema;
  const elegido = elegirTracker(await loadTrackers(), { state, now, diasSinRepetir: d.dias_sin_repetir });
  if (!elegido) return { nada: `ningún tracker actualizado en los últimos 40 días y sin hilo en los últimos ${d.dias_sin_repetir}` };
  const { tracker: t, resumen } = elegido;
  const hechos = hechosTracker(t, resumen);
  const r = await conReintento(async (aviso) => {
    const { json, usd } = await preguntar({
      config,
      budget,
      system: TEMA_SYSTEM,
      user: `<facts>\n${hechos}\n</facts>${aviso}`,
      schema: HILO_SCHEMA,
      maxTokens: 4000,
      effort: 'medium',
    });
    const posts = (json.posts ?? []).map((p) => String(p ?? '').trim()).filter(Boolean);
    const problemas = [];
    if (posts.length < 3) problemas.push('el hilo necesita al menos 3 posts');
    if (posts.length > 6) problemas.push('el hilo tiene más de 6 posts');
    posts.forEach((p, i) => problemas.push(...problemasDePost(p, { evidencia: [hechos], locale: 'en', maxCifras: i === 0 ? MAX_CIFRAS_GANCHO : MAX_CIFRAS_POST }).map((x) => `post ${i + 1}: ${x}`)));
    return { posts, usd, problemas };
  });
  const enlace = enlaceTracker(t.slug, config.distribucion.utm_campaign);
  // The link goes in the last post, added here: the hook post stays free of it.
  if (!r.problemas.length) r.posts = [...r.posts.slice(0, -1), `${r.posts.at(-1)}\n\n${enlace}`];
  return {
    ...r,
    etiqueta: t.title,
    marcar: (s) => {
      const usados = { ...(s.redes.temas?.usados ?? {}), [t.slug]: now.toISOString().slice(0, 10) };
      const corte = now.getTime() - 60 * 864e5;
      s.redes.temas = { usados: Object.fromEntries(Object.entries(usados).filter(([, f]) => Date.parse(f) >= corte)) };
    },
  };
}

const HILO_ROIBLAZE_SCHEMA = obj({
  posts: arr(str(), '4 to 6 posts; the first is the hook with the offer'),
  post_de_los_proyectos: int('1-based number of the post that names Panda Cars, Shizukesa and Reformas Quiñones; the three photos are attached to it'),
});

const roiblazeHiloSystem = () =>
  `
Escribes un HILO de X, en español de España, de ROIBlaze, un estudio de diseño web. Sale desde la cuenta de AI Capital Wire, así que tiene que quedar claro que habla ROIBlaze: nómbralo en el primer o el segundo post. Anuncia la OFERTA VIGENTE de <datos>, con su precio y su fecha límite tal como están allí, y cuenta por qué merece la pena usando solo lo que dice <datos>: ninguna cifra, precio, plazo, condición ni proyecto que no esté ahí.

Forma del hilo, de 4 a 6 posts:
1. El gancho: la oferta con su precio y su fecha límite en una o dos frases, que se entienda sin leer nada más. Sin saludo, sin pregunta retórica, sin escribir «hilo».
2. Qué lleva la Landing y para quién es: un dueño de negocio que no sabe de webs.
3. El plazo y cómo se trabaja, en palabras llanas.
4. Tres webs reales entregadas: Panda Cars, Shizukesa y Reformas Quiñones, una frase de cada una con lo que se hizo. Es el post de los proyectos: se le adjuntan las tres fotos, así que no las describas.
5. (opcional) La garantía, y que trabajas solo con un máximo de 3 proyectos al mes.
6. El último termina con una frase corta que invita a pedir presupuesto y acaba en dos puntos: el enlace se añade debajo, no lo escribas.

Primera persona del singular, como quien lleva ROIBlaze (trabaja solo), sin decir nunca su nombre ni de qué ciudad es, tono directo y sin adornos. Un post, una idea. Nada de promesas de resultados ni de posiciones en Google, nada de reseñas ni valoraciones, no digas «gratis», sin teléfono, sin correo, sin enlaces, sin etiquetas ni menciones, como mucho un emoji en todo el hilo. Nada de urgencia inventada: la única fecha es la de la oferta. No hables de cuotas mensuales ni de mensualidades: solo del pago único. Cada post apunta a unos ${MARGEN(MAX_POST)} caracteres y no pasa nunca de ${MAX_POST} (el último, de ${MAX_POST_CON_ENLACE}); se te da mal contar caracteres, deja margen.
`.trim();

/** Why an offer thread cannot go out. `proyectos` is the post Claude says carries the three webs. */
export function problemasDeHiloRoiblaze(posts, { datos, oferta, proyectos }) {
  const problemas = [];
  if (posts.length < 4) problemas.push('el hilo necesita al menos 4 posts');
  if (posts.length > 6) problemas.push('el hilo tiene más de 6 posts');
  const ultimo = oferta.enlace === false ? MAX_POST : MAX_POST_CON_ENLACE;
  posts.forEach((p, i) => {
    const max = i === posts.length - 1 ? ultimo : MAX_POST;
    problemas.push(...problemasDePost(p, { evidencia: [datos], locale: 'es', max, maxCifras: MAX_CIFRAS_POST, extra: [...PROHIBIDAS_ROIBLAZE, ...PROHIBIDAS_OFERTA] }).map((x) => `post ${i + 1}: ${x}`));
  });
  if (!posts.some((p) => /roiblaze/i.test(p))) problemas.push('ningún post nombra ROIBlaze');
  if (posts[0] && !new RegExp(`\\b${oferta.precio_eur}\\b`).test(posts[0])) problemas.push(`el primer post no dice el precio de la oferta (${oferta.precio_eur} €)`);
  const fecha = fechaEs(oferta.hasta);
  if (!posts.some((p) => p.toLowerCase().includes(fecha))) problemas.push(`ningún post dice hasta cuándo dura la oferta («${fecha}»)`);
  const k = Number(proyectos);
  if (!Number.isInteger(k) || k < 2 || k > posts.length) {
    problemas.push('post_de_los_proyectos tiene que ser el número de un post del hilo, del 2 al último');
  } else {
    for (const [clave, f] of Object.entries(FOTOS_ROIBLAZE)) {
      if (!f.nombre.test(posts[k - 1])) problemas.push(`el post de los proyectos (${k}) no nombra a ${clave}`);
    }
  }
  return problemas;
}

const urlRoiblaze = (config) => `${ROIBLAZE_URL}?utm_source=x&utm_medium=social&utm_campaign=${encodeURIComponent(config.distribucion.utm_campaign)}`;

/** The offer thread: the three photos on the post about real webs, the link to roiblaze.com under the last one. */
async function generarHiloOferta({ config, state, now, budget, oferta, datos }) {
  const recientes = state.redes?.roiblaze?.recientes ?? [];
  const r = await conReintento(async (aviso) => {
    const { json, usd } = await preguntar({
      config,
      budget,
      system: roiblazeHiloSystem(),
      user: `Posts recientes (no repitas su arranque ni su cierre):\n${recientes.map((p) => `- ${p}`).join('\n') || '- (ninguno)'}\n\n<datos>\n${datos}\n</datos>${aviso}`,
      schema: HILO_ROIBLAZE_SCHEMA,
      maxTokens: 4000,
      effort: 'medium',
    });
    const posts = (json.posts ?? []).map((p) => String(p ?? '').trim()).filter(Boolean);
    return { posts, usd, proyectos: json.post_de_los_proyectos, problemas: problemasDeHiloRoiblaze(posts, { datos, oferta, proyectos: json.post_de_los_proyectos }) };
  });
  const primero = r.posts[0];
  const salida = { posts: r.posts, usd: r.usd, problemas: r.problemas, etiqueta: `hilo de la oferta de la Landing (${oferta.precio_eur} €)` };
  if (!r.problemas.length) {
    if (oferta.enlace !== false) salida.posts = [...r.posts.slice(0, -1), `${r.posts.at(-1)}\n\n${urlRoiblaze(config)}`];
    salida.medios = r.posts.map((_, i) => (i === Number(r.proyectos) - 1 ? Object.keys(FOTOS_ROIBLAZE) : []));
  }
  return {
    ...salida,
    marcar: (s) => {
      s.redes.roiblaze = { ...s.redes.roiblaze, recientes: [...recientes, primero].slice(-8), oferta_hilo: diaMadrid(now) };
    },
  };
}

async function generarRoiblaze({ config, state, now = new Date(), budget, hiloOferta = false }) {
  const d = config.distribucion.redes.x.diario.roiblaze;
  const oferta = ofertaVigente(config, now);
  const n = state.redes?.roiblaze?.n ?? 0;
  const recientes = state.redes?.roiblaze?.recientes ?? [];
  const hoja = await readFile(join(ROOT, 'oficina/roiblaze.md'), 'utf8');
  const datos = oferta ? `${hoja}\n\n${textoOferta(oferta)}` : hoja;
  if (oferta && hiloOferta) return generarHiloOferta({ config, state, now, budget, oferta, datos });
  const conEnlace = llevaEnlace(n, d.enlace_cada);
  const max = conEnlace ? MAX_POST_CON_ENLACE : MAX_POST;
  const angulo = anguloDe(n, Boolean(oferta));
  const extra = [...PROHIBIDAS_ROIBLAZE, ...(oferta ? PROHIBIDAS_OFERTA : [])];
  const r = await conReintento(async (aviso) => {
    const { json, usd } = await preguntar({
      config,
      budget,
      system: roiblazeSystem(max),
      user: `Ángulo de hoy: ${angulo}\n\nPosts recientes (no repitas su arranque ni su cierre):\n${recientes.map((p) => `- ${p}`).join('\n') || '- (ninguno)'}\n\n<datos>\n${datos}\n</datos>${aviso}`,
      schema: POST_SCHEMA,
      maxTokens: 1500,
    });
    const post = String(json.post ?? '').trim();
    return { posts: [post], usd, problemas: problemasDePost(post, { evidencia: [datos], locale: 'es', max, marca: /roiblaze/i, extra }) };
  });
  const texto = r.posts[0];
  if (!r.problemas.length && conEnlace) r.posts = [`${texto}\n\n${urlRoiblaze(config)}`];
  return {
    ...r,
    etiqueta: angulo,
    marcar: (s) => {
      s.redes.roiblaze = { ...s.redes.roiblaze, n: n + 1, recientes: [...recientes, texto].slice(-8) };
    },
  };
}

export const generarReal = (tipo, ctx) => ({ viral: generarViral, tema: generarTema, roiblaze: generarRoiblaze })[tipo](ctx);

// ---------------------------------------------------------------------------
// Publishing
// ---------------------------------------------------------------------------

/**
 * Posts one of today's X posts if the config, the allowance and the month's
 * money allow it. `generar` is how the text is made (Claude, in production).
 *
 * @returns {Promise<string[]>} what happened, for the run's summary
 */
export async function publicarDiario({ tipo, config, state, env = process.env, fetchFn = fetch, now = new Date(), persistir = async () => {}, generar = generarReal, budget = null }) {
  const x = config.distribucion.redes.x;
  const d = x.diario?.[tipo];
  if (config.pausa) return [`${tipo}: la oficina está en pausa`];
  if (!x.activo || !d?.activo) return [`${tipo}: apagado en la configuración`];
  if (envioManual(config)) return [`${tipo}: el envío está en «manual»; la oficina no publica nada sola`];
  const faltan = X_SECRETS.filter((k) => !env[k]);
  if (faltan.length) return [`${tipo}: faltan los secretos ${faltan.join(', ')}`];

  state.redes ??= {};
  const cupo = cupoX({ state, config, tipo, now });
  if (cupo.lleno) return [`${tipo}: hoy ya van ${cupo.hechos} de ${cupo.alDia}`];
  const separacion = d.separacion_horas ?? 4;
  if (cupo.muyPronto(separacion)) return [`${tipo}: el último salió hace menos de ${separacion} horas`];
  const aviso = (msg) => {
    record(state, { dep: 'distribucion', tipo: 'aviso', msg: `X (${tipo}): ${msg}`.slice(0, 300) });
    return [`${tipo}: ${msg}`];
  };
  // The cheapest post still has to fit before any money goes on writing it.
  const conEnlace = tipo === 'tema' || (tipo === 'roiblaze' && llevaEnlace(state.redes.roiblaze?.n ?? 0, d.enlace_cada));
  const minimo = cupo.admite(conEnlace ? ['x\n\nhttps://aicapitalwire.com/x'] : ['x']);
  if (!minimo.ok) return aviso(minimo.motivo);

  // The offer thread carries photos, and a token authorised before X's «media» permission cannot upload them:
  // ask X what this authorisation covers before spending Claude on a thread that could not go out.
  const oferta = tipo === 'roiblaze' ? ofertaVigente(config, now) : null;
  const tocaHilo = Boolean(oferta) && hiloDebido(state, oferta, now);
  let accessToken = null;
  let hiloOferta = false;
  if (tocaHilo) {
    const info = {};
    accessToken = await xAccessToken({ state, env, fetchFn, now, persistir, info });
    hiloOferta = /(^|\s)media(\s|$)/.test(info.scope);
    const hoy = diaMadrid(now);
    if (!hiloOferta && state.redes.roiblaze?.aviso_media !== hoy) {
      state.redes.roiblaze = { ...state.redes.roiblaze, aviso_media: hoy };
      record(state, { dep: 'distribucion', tipo: 'aviso', msg: 'X (roiblaze): el hilo de la oferta espera: al permiso de X le falta «media» (fotos). Ejecuta x-autorizar.mjs en tu ordenador y pon el refresh token nuevo en el secreto X_REFRESH_TOKEN; mientras, sale un post normal.' });
    }
  }

  let g;
  try {
    g = await generar(tipo, { config, state, now, budget, env, hiloOferta });
  } catch (err) {
    // The articles may have used up Claude's month: that is a day without this post, not a failed run.
    if (err instanceof BudgetError) return aviso(`sin presupuesto de Claude para escribirlo: ${err.message}`);
    throw err;
  }
  if (g.nada) return [`${tipo}: ${g.nada}`];
  if (g.problemas?.length) return aviso(`no publico «${g.etiqueta}»: ${g.problemas.join('; ')}`);
  const hilo = hiloX(g.posts);
  if (hilo.problema) return aviso(`no publico «${g.etiqueta}»: ${hilo.problema}`);
  const fotos = (g.medios ?? []).flat();
  const admitido = cupo.admite(hilo.posts, fotos.length);
  if (!admitido.ok) return aviso(`«${g.etiqueta}» sin publicar: ${admitido.motivo}`);

  accessToken ??= await xAccessToken({ state, env, fetchFn, now, persistir });
  cupo.empezar();
  // Photos first: a thread that cannot get its photos does not go out half dressed.
  let subidas = 0;
  const medios = [];
  try {
    for (const claves of g.medios ?? []) {
      const ids = [];
      for (const clave of claves) {
        const bytes = await readFile(join(ROOT, FOTOS_ROIBLAZE[clave].archivo));
        ids.push(await xSubirImagen({ accessToken, bytes, nombre: `${clave}.webp`, fetchFn }));
        subidas += 1;
      }
      medios.push(ids);
    }
  } catch (err) {
    cupo.cancelar();
    if (subidas) cupo.cobrar(xCosteImagenes(subidas, x));
    return aviso(`no publico «${g.etiqueta}»: no puedo subir las fotos (${err.message})`);
  }
  let url;
  try {
    url = await xPostThread({ accessToken, posts: hilo.posts, medios, usuario: x.usuario, fetchFn });
  } catch (err) {
    if (!err.url) {
      cupo.cancelar(); // nothing went out: it is not today's post
      if (subidas) cupo.cobrar(xCosteImagenes(subidas, x));
      throw err;
    }
    // The first post is out: it counts, and it is never posted again. Only what went out is charged.
    cupo.cobrar(xCosteHilo(hilo.posts.slice(0, err.hechos), x, subidas));
    g.marcar(state);
    return aviso(`el hilo de «${g.etiqueta}» quedó a medias (${err.hechos} de ${err.total}) en ${err.url}: ${err.message}`);
  }
  cupo.cobrar(admitido.coste);
  g.marcar(state);
  record(state, { dep: 'distribucion', tipo: 'ok', msg: `X (${tipo}): «${g.etiqueta}» publicado (${admitido.coste.toFixed(3)} $).`.slice(0, 300), url });
  const conFotos = subidas ? ` con ${subidas} foto${subidas > 1 ? 's' : ''}` : '';
  return [`${tipo}: publicado «${g.etiqueta}» (${hilo.posts.length} post${hilo.posts.length > 1 ? 's' : ''}${conFotos}, ${admitido.coste.toFixed(3)} $): ${url}`];
}

async function main() {
  const { values } = parseArgs({ options: { tipo: { type: 'string', default: '' } } });
  const tipo = values.tipo || process.env.TIPO || '';
  if (!TIPOS.includes(tipo)) {
    console.error(`Uso: node scripts/oficina/xdiario.mjs --tipo ${TIPOS.join('|')}`);
    process.exitCode = 2;
    return;
  }
  const config = await loadConfig();
  const gh = github();
  const store = await openState(gh, { assignee: config.revisor });
  const { state } = store;
  // The board is written now, mid-run: X's refresh token is single use, so the new one is saved before it is relied on.
  const persistir = () => store.save(renderDashboard(state, config, { pendientes: null, ejecucionUrl: runUrl() }));
  const budget = new Budget({
    monthlyCap: config.gasto.tope_mensual_usd,
    runCap: config.gasto.tope_por_articulo_usd,
    spentMonth: spentThisMonth(state),
    onSpend: (usd, o) => addSpend(state, usd, new Date(), o),
  });
  let exitCode = 0;
  try {
    const notas = await publicarDiario({ tipo, config, state, persistir, budget });
    console.log(notas.join('\n'));
    await stepSummary(`# X diario · ${tipo}\n\n${notas.join('\n')}`);
  } catch (err) {
    record(state, { dep: 'distribucion', tipo: 'error', msg: `X (${tipo}): ${err.message}`.slice(0, 300) });
    console.error(err);
    exitCode = 1;
  } finally {
    const pendientes = gh ? await gh.porRevisar(LABEL).catch(() => null) : null;
    await store.save(renderDashboard(state, config, { pendientes, ejecucionUrl: runUrl() }));
  }
  process.exitCode = exitCode;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
