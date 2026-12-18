/**
 * La criba — how big each candidate looks, worked out by rule, for free,
 * before any model sees it. Two things go into the score:
 *
 *   - what the document is: a new law in the BOE weighs more than a royal
 *     decree on a professional body; a central bank's rate decision more than
 *     a speech; a lab's model launch more than a blog post; a post shared
 *     thousands of times more than one nobody read;
 *   - how many different outlets are telling the same story at once: when
 *     EFE, Europa Press and Reuters all post about the same thing within the
 *     same day and a half, something is happening.
 *
 * The daily planner sees the candidates best first, and the Vigía writes a
 * breaking piece only for a story that reaches `ultima_hora.umbral`. Neither
 * is the last word: Planificación can still say a story is not worth it.
 */

import { engagement } from './social.mjs';

/** Words that say nothing about which story it is: stopwords and the vocabulary of every headline. */
const STOP = new Set(
  `para como sobre este esta estos estas pero tras desde entre hasta donde cuando porque todo todos toda todas mucho
  muchos sus unos unas otro otra otros otras ante contra segun hace dice dicen anos nuevo nueva nuevos nuevas hoy ayer
  manana semana mes millones euros dolares gobierno presidente presidenta ministro ministra espana espanol espanola
  espanoles pais paises puede pueden tiene tienen sera seran esta estan hemos han habia ultima hora urgente directo video
  foto fotos aqui alli asi bien solo cada parte primer primera dos tres cuatro cinco seis siete ocho nueve diez
  that this with from have will your about after into over more than what when where which their they them says said
  year years news today first just could would should been were being also here there other some only very like make
  made government president minister breaking live watch video photos week month report reports latest update amid
  announces announced announcing introducing introduces using inside these those while most many much
  real decreto decretoley ministerio jefatura estado medidas materia regula regulan publica publicas publico publicos
  urgentes orden resolucion disposicion concesion directa subvenciones relacionadas diversos ambitos interes actuaciones
  aprueba aprobado aprobada consejo ministros comunicado nota prensa rueda
  federal register notice action department bureau office united states statement press release trade policy`
    .split(/\s+/)
    .filter(Boolean),
);

const fold = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/** The words of a title that identify the story: names, places, things. */
export function palabras(text) {
  const out = new Set();
  const folded = fold(text).replace(/([a-z])-(\d)/g, '$1$2');
  for (const w of folded.split(/[^a-z0-9]+/)) {
    if (STOP.has(w)) continue;
    if (/^\d+$/.test(w)) continue;
    if (w.length >= 4 || (/\d/.test(w) && /[a-z]/.test(w))) out.add(w);
  }
  return out;
}

/**
 * Who is telling it: one account, one institution. Two posts from EFE are one
 * outlet, and so are Google's blog and Google DeepMind's.
 */
export function medio(c) {
  if (c.social) return `${c.social.red}:${c.social.cuenta.toLowerCase()}`;
  const name = String(c.fuente).split(' — ')[0].split(',')[0];
  return c.clave.startsWith('ia:') ? name.split(' ')[0] : name;
}

const when = (c) => Date.parse(c.t ?? `${c.fecha}T12:00:00Z`);

/**
 * For each candidate, the others that tell the same story: they share at
 * least two identifying words and are no more than `horas` apart. Only direct
 * neighbours count, so one item that happens to share words with two
 * unrelated stories cannot chain them into one. Words that a fifth of the
 * batch uses do not link anything.
 */
export function agrupar(candidatos, { horas = 36 } = {}) {
  const words = candidatos.map((c) => palabras(`${c.titulo} ${c.social ? c.resumen : ''}`));
  const df = new Map();
  for (const ws of words) for (const w of ws) df.set(w, (df.get(w) ?? 0) + 1);
  const tooCommon = Math.max(4, Math.ceil(candidatos.length * 0.2));
  const useful = words.map((ws) => new Set([...ws].filter((w) => df.get(w) <= tooCommon)));
  const span = horas * 3600e3;

  const near = candidatos.map(() => []);
  for (let i = 0; i < candidatos.length; i++) {
    for (let j = i + 1; j < candidatos.length; j++) {
      if (Math.abs(when(candidatos[i]) - when(candidatos[j])) > span) continue;
      let shared = 0;
      for (const w of useful[i]) if (useful[j].has(w) && ++shared >= 2) break;
      if (shared >= 2) {
        near[i].push(j);
        near[j].push(i);
      }
    }
  }
  const byKey = new Map();
  candidatos.forEach((c, i) => {
    const members = [i, ...near[i]];
    byKey.set(c.clave, {
      claves: members.map((k) => candidatos[k].clave),
      medios: [...new Set(members.map((k) => medio(candidatos[k])))],
    });
  });
  return byKey;
}

// How an outlet flags that something has just happened…
const BREAKING = /última hora|\burgente\b|\bbreaking\b|just in|❗|🔴|🚨/i;
// …and the events that usually are news, flagged or not.
const EVENTO =
  /dimite|dimisión|ha muerto|fallece|atentado|terremoto|moción de censura|elecciones anticipadas|adelanto electoral|estado de alarma|apagón|\bresigns?\b|ceasefire|alto el fuego|declares war|declara la guerra/i;

const LAUNCH_VERB = /introduc|launch|announc|release|unveil|presenta|now available|rolling out/i;
const MODEL_NAME = /\b(?:GPT|o\d|Gemini|Gemma|Claude|Llama|Grok|Sora|Veo|Imagen|Codex)\b|\bGPT-|model|modelo/i;
const VERSIONED = /\b(?:GPT|Gemini|Gemma|Claude|Llama|Grok|Sora|Veo|Imagen|Codex)\b[\w .-]{0,24}?\d/i;

/** Points for what the candidate is, before counting who else tells it. */
export function puntosBase(c) {
  const t = `${c.titulo ?? ''}`;
  const both = `${t} ${c.resumen ?? ''}`;
  switch (c.clave.split(':')[0]) {
    // A law reaches the BOE after the vote that was the news; the BOE is the
    // document, and the story is breaking only if others are telling it too.
    case 'boe':
      return [{ 'Ley Orgánica': 8, Ley: 7, 'Real Decreto-ley': 7, 'Real Decreto Legislativo': 4, 'Real Decreto': 3 }[c.rango] ?? 3, `BOE: ${c.rango ?? 'disposición'}`];
    case 'moncloa':
      return /Consejo de Ministros/i.test(t) || /consejodeministros/i.test(c.url ?? '') ? [6, 'Consejo de Ministros'] : [3, 'La Moncloa'];
    case 'fed':
      return /FOMC statement|federal funds rate|Federal Open Market Committee/i.test(both) ? [9, 'decisión de tipos de la Fed'] : [3, 'Reserva Federal'];
    case 'bde':
      return /BCE/.test(c.fuente) && /tipos de interés|política monetaria/i.test(t) ? [9, 'decisión de tipos del BCE'] : [3, c.fuente];
    case 'ine':
      return /Índice de Precios de Consumo|\bIPC\b|Población Activa|\bEPA\b|\bPIB\b|Contabilidad Nacional/i.test(t) ? [7, `INE: ${t}`] : [4, 'INE'];
    case 'ce':
      return [3, 'Comisión Europea'];
    // The labs launch something most weeks: a launch alone does not make a
    // breaking piece, a launch the press is also posting about does.
    case 'ia':
      if ((LAUNCH_VERB.test(t) && MODEL_NAME.test(t)) || (VERSIONED.test(t) && /model|frontier/i.test(t))) return [7, `lanzamiento de ${c.fuente}`];
      return LAUNCH_VERB.test(t) ? [5, `anuncio de ${c.fuente}`] : [4, c.fuente];
    case 'paper': {
      const v = c.votos ?? 0;
      return [v >= 400 ? 7 : v >= 250 ? 6 : v >= 150 ? 5 : 4, `paper con ${v} votos`];
    }
    case 'sec':
      return /acquisition|restatement|cybersecurity|material agreement|delisting|impairment/i.test(both) ? [6, 'hecho relevante en la SEC'] : [3, 'SEC'];
    case 'fr':
      return /Executive Order|export control|Entity List|tariff/i.test(both) ? [6, 'Federal Register: orden o control'] : [4, 'Federal Register'];
    case 'ustr':
      return /tariff|Section 301|Section 232/i.test(both) ? [6, 'aranceles (USTR)'] : [4, 'USTR'];
    case 'dod':
      return [4, 'contrato de defensa'];
    case 'eia':
      return [2, 'EIA'];
    case 'tracker':
      return [3, 'movimiento de un tracker'];
    case 'bsky':
    case 'x': {
      const e = engagement(c.social);
      let p = 1 + Math.min(4, Math.log10(1 + e) * 1.3);
      const why = [`${c.social.red === 'x' ? 'X' : 'Bluesky'} @${c.social.cuenta} (${e} interacciones)`];
      if (c.social.oficial) p += 1;
      if (BREAKING.test(both)) {
        p += 3;
        why.push('lo marca como última hora');
      } else if (EVENTO.test(both)) {
        p += 1;
        why.push('cuenta un suceso de los que son noticia');
      }
      return [Math.round(p * 10) / 10, why.join(', ')];
    }
    default:
      return [3, c.fuente];
  }
}

/**
 * Every candidate with its score: `puntos`, `motivo` (in Spanish, for the
 * board and the planner) and `contado_por` (the outlets telling the same
 * story). Best first.
 */
export function cribar(candidatos) {
  const groups = agrupar(candidatos);
  return candidatos
    .map((c) => {
      const [base, why] = puntosBase(c);
      const g = groups.get(c.clave);
      const others = g ? g.medios.length - 1 : 0;
      const bonus = Math.min(6, 2 * others);
      return {
        ...c,
        puntos: Math.round((base + bonus) * 10) / 10,
        motivo: others ? `${why}; lo cuentan ${others + 1} medios o fuentes a la vez` : why,
        contado_por: g && others ? g.medios : [],
        grupo: g && others ? g.claves : [],
      };
    })
    .sort((a, b) => b.puntos - a.puntos || when(b) - when(a));
}

/**
 * What the daily planner sees: documents always, and of the posts only those
 * that score or that other outlets are also telling. A quiet post is noise.
 */
export function paraPlanificar(cribados, { minimoSocial = 5, maxSocial = 15 } = {}) {
  let posts = 0;
  return cribados.filter((c) => {
    if (!c.social) return true;
    if (c.puntos < minimoSocial && c.contado_por.length < 2) return false;
    return ++posts <= maxSocial;
  });
}
