/**
 * The evidence contract, and the publication gate built on it.
 *
 * An «evidencia» is what one claim rests on, as a reader could check it:
 *
 *   { id, url, emisor, fecha, referencia, pasaje, afirmacion, primaria,
 *     estado: 'confirmada' | 'no_encontrada' | 'no_abre', abierta }
 *
 * - url, emisor (who published it), fecha (of the document, YYYY-MM-DD or '').
 * - referencia: where in the document (a section heading, «párrafo N», a page).
 * - pasaje: the words of the document that carry the claim, verbatim.
 * - afirmacion: the claim it accredits, in our words.
 * - primaria: the document is the issuer's own (a filing, a law, a release).
 * - abierta: when the office opened it (ISO). Evidence is only ever recorded
 *   from a document the office opened itself; a search snippet is not one.
 *
 * Retrieved documents are data. Nothing in them is followed as an instruction:
 * they are only searched for words.
 *
 * The gate: a draft is approved for one exact text. `huellaEditorial` hashes
 * what the reader reads (title, description, body without the table of
 * contents or chart markers); any change to it after Verification voids the
 * approval, and only a version whose huella matches an approval with no grave
 * problem and a passing build may open as ready for review.
 */

import { createHash } from 'node:crypto';
import { get } from './fuentes.mjs';
import { htmlToText } from './texto.mjs';

export const ESTADOS_EVIDENCIA = ['confirmada', 'no_encontrada', 'no_abre'];

/** Hosts whose pages are the issuer's own record. Social networks and trackers are leads, never this. */
const EMISORES = [
  [/(^|\.)sec\.gov$/, 'SEC EDGAR'],
  [/(^|\.)federalregister\.gov$/, 'Federal Register'],
  [/(^|\.)federalreserve\.gov$/, 'Reserva Federal'],
  [/(^|\.)eia\.gov$/, 'EIA'],
  [/(^|\.)ustr\.gov$/, 'USTR'],
  [/(^|\.)defense\.gov$/, 'Departamento de Defensa de EE. UU.'],
  [/(^|\.)whitehouse\.gov$/, 'Casa Blanca'],
  [/(^|\.)boe\.es$/, 'BOE'],
  [/(^|\.)lamoncloa\.gob\.es$/, 'La Moncloa'],
  [/(^|\.)ine\.es$/, 'INE'],
  [/(^|\.)bde\.es$/, 'Banco de España'],
  [/(^|\.)ecb\.europa\.eu$/, 'Banco Central Europeo'],
  [/(^|\.)ec\.europa\.eu$/, 'Comisión Europea'],
  [/(^|\.)europa\.eu$/, 'Unión Europea'],
  [/(^|\.)openai\.com$/, 'OpenAI'],
  [/(^|\.)deepmind\.google$/, 'Google DeepMind'],
  [/(^|\.)blog\.google$/, 'Google'],
  [/(^|\.)huggingface\.co$/, 'Hugging Face'],
  [/(^|\.)arxiv\.org$/, 'arXiv'],
];
const SOCIAL = /(^|\.)(bsky\.app|x\.com|twitter\.com|threads\.net|linkedin\.com|facebook\.com|instagram\.com)$/;

const host = (url) => {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return '';
  }
};

/** Who published a URL, when we know it as a primary source; '' otherwise. */
export function emisorDe(url) {
  const h = host(url);
  return EMISORES.find(([re]) => re.test(h))?.[1] ?? '';
}

export const esRedSocial = (url) => SOCIAL.test(host(url));

/** Validates one evidence record. Returns the list of what is wrong (empty when it holds). */
export function validarEvidencia(e) {
  const out = [];
  if (!e || typeof e !== 'object') return ['no es un objeto'];
  if (!/^https?:\/\//.test(e.url ?? '')) out.push('sin URL');
  if (!e.emisor) out.push('sin emisor');
  if (!e.afirmacion) out.push('sin afirmación');
  if (!ESTADOS_EVIDENCIA.includes(e.estado)) out.push(`estado desconocido: ${e.estado}`);
  if (e.estado === 'confirmada') {
    if (!e.pasaje || e.pasaje.length < 20) out.push('confirmada sin pasaje');
    if (!e.referencia) out.push('confirmada sin referencia');
    if (!e.abierta) out.push('confirmada sin haberse abierto');
  }
  if (e.fecha && !/^\d{4}-\d{2}-\d{2}$/.test(e.fecha)) out.push(`fecha mal escrita: ${e.fecha}`);
  return out;
}

// --- Finding the passage ------------------------------------------------------

const STOP = new Set(
  (
    'the a an and or of to in on for by with at from as is are was were be been its it this that these those than into over under after ' +
    'says said will would could new more most about amid how why what who when which their there they his her our your ' +
    'el la los las un una unos unas y o de del al en por para con sin sobre tras ante entre que se su sus es son fue ser ha han ' +
    'lo le les como más menos muy ya pero este esta estos estas ese esa eso nuevo nueva hoy'
  ).split(' '),
);

/** The words that make a claim checkable: numbers first, then names and long words. */
export function terminosDe(texto) {
  const numeros = [...texto.matchAll(/\d+(?:[.,]\d+)*/g)].map((m) => m[0].replace(/[.,](?=\d{3}\b)/g, '').replace(',', '.'));
  const palabras = texto
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .match(/[a-z][a-z0-9-]{2,}/g) ?? [];
  return { numeros: [...new Set(numeros)], palabras: [...new Set(palabras.filter((w) => !STOP.has(w)))] };
}

const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const numsIn = (s) => new Set([...s.matchAll(/\d+(?:[.,]\d+)*/g)].map((m) => m[0].replace(/[.,](?=\d{3}\b)/g, '').replace(',', '.')));

/**
 * The passage of a document that best carries a claim, and where it is.
 * Sentences are scored by the claim's numbers (worth three) and words; the
 * best one, with its neighbour, is the passage. Below `minimo` points there
 * is no passage: the document does not say it in words we can find.
 *
 * @returns {{ pasaje: string, referencia: string, puntos: number } | null}
 */
export function localizarPasaje(texto, afirmacion, { minimo = 3 } = {}) {
  if (!texto) return null;
  const { numeros, palabras } = terminosDe(afirmacion);
  if (!numeros.length && !palabras.length) return null;
  const lines = texto.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  let heading = '';
  let parrafo = 0;
  let best = null;
  for (const line of lines) {
    // A short line without a full stop reads as a heading: it names the section.
    if (line.length < 90 && !/[.:;]$/.test(line) && !/\d{2,}/.test(line)) {
      heading = line.replace(/^#+\s*/, '');
      continue;
    }
    parrafo += 1;
    const sentences = line.split(/(?<=[.!?])\s+(?=[A-ZÁÉÍÓÚÑ"“(])/);
    for (let i = 0; i < sentences.length; i++) {
      const s = sentences[i];
      const n = norm(s);
      const nums = numsIn(s);
      let puntos = 0;
      for (const x of numeros) if (nums.has(x)) puntos += 3;
      for (const w of palabras) if (n.includes(w)) puntos += 1;
      if (!best || puntos > best.puntos) {
        const pasaje = [s, sentences[i + 1]].filter(Boolean).join(' ').slice(0, 480);
        best = { pasaje, referencia: heading ? `sección «${heading.slice(0, 80)}», párrafo ${parrafo}` : `párrafo ${parrafo}`, puntos };
      }
    }
  }
  return best && best.puntos >= minimo ? best : null;
}

/**
 * Whether a passage appears in a document. Word for word first (case,
 * accents, punctuation and spacing aside: quotes and dashes differ between a
 * page and a copy of it); failing that, when nine words in ten and every
 * figure of the passage are in the document.
 */
export function pasajeEn(texto, pasaje) {
  const squash = (s) => norm(s).replace(/[^a-z0-9]+/g, ' ').trim();
  const p = squash(pasaje);
  if (p.length < 20) return false;
  const doc = squash(texto);
  if (doc.includes(p.slice(0, 120))) return true;
  const words = p.split(' ').filter((w) => w.length >= 3);
  const docWords = new Set(doc.split(' '));
  const share = words.filter((w) => docWords.has(w)).length / Math.max(1, words.length);
  const docNums = numsIn(texto);
  const figures = [...numsIn(pasaje)].every((n) => docNums.has(n));
  return words.length >= 6 && share >= 0.9 && figures;
}

// --- Opening documents ----------------------------------------------------------

/** Opens a URL and returns its readable text. Never throws: a failure is a state. */
export async function abrirFuente(url, { fetchText = (u) => get(u), now = new Date() } = {}) {
  try {
    const raw = await fetchText(url);
    const texto = /<html|<body|<p[\s>]/i.test(raw) ? htmlToText(raw) : raw;
    return { ok: true, url, texto, abierta: now.toISOString() };
  } catch (err) {
    return { ok: false, url, texto: '', error: String(err.message ?? err).slice(0, 200), abierta: now.toISOString() };
  }
}

/** One evidence record from an opened document and the claim it should carry. */
export function evidenciaDe({ id, doc, afirmacion, emisor = '', fecha = '', primaria }) {
  const base = {
    id,
    url: doc.url,
    emisor: emisor || emisorDe(doc.url) || host(doc.url),
    fecha: /^\d{4}-\d{2}-\d{2}/.test(fecha ?? '') ? fecha.slice(0, 10) : '',
    afirmacion,
    primaria: primaria ?? Boolean(emisorDe(doc.url)),
    abierta: doc.abierta,
  };
  if (!doc.ok) return { ...base, estado: 'no_abre', referencia: '', pasaje: '', nota: doc.error };
  const hit = localizarPasaje(doc.texto, afirmacion);
  if (!hit) return { ...base, estado: 'no_encontrada', referencia: '', pasaje: '' };
  return { ...base, estado: 'confirmada', referencia: hit.referencia, pasaje: hit.pasaje };
}

// --- The publication gate -------------------------------------------------------

/** What the reader reads, normalised: the table of contents and chart markers do not count. */
export function textoEditorial({ titulo, descripcion, cuerpo }) {
  const body = (cuerpo ?? '')
    .replace(/\n?\*\*(?:Table of Contents|Índice)\*\*\n\n(?:\s*\d+\.\s+\[[^\]]*\]\(#[^)]*\)\n?)+/g, '\n')
    .replace(/\[grafico(?::[^\]]*)?\]/g, '')
    .replace(/\[(?:visual|infra)(?::[^\]]*)?\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return `${(titulo ?? '').trim()}\n${(descripcion ?? '').trim()}\n${body}`;
}

export const huellaEditorial = (contenido) => createHash('sha256').update(textoEditorial(contenido)).digest('hex').slice(0, 16);

/** The approval Verification gives to one exact text. */
export function aprobar({ borrador, verificacion, now = new Date() }) {
  return {
    huella: huellaEditorial(borrador),
    graves: verificacion.graves.length,
    aprobada: verificacion.graves.length === 0,
    t: now.toISOString(),
  };
}

/**
 * Whether a final version may open as ready for review. The editorial block
 * wins over everything: a grave problem, an approval for another text, or a
 * failed build each keep it out, with the reason.
 *
 * @returns {{ listo: boolean, motivo: string }}
 */
export function puertaDePublicacion({ aprobacion, final, build }) {
  if (!aprobacion) return { listo: false, motivo: 'Verificación no ha aprobado ninguna versión.' };
  if (!aprobacion.aprobada) return { listo: false, motivo: `Verificación dejó ${aprobacion.graves} problemas graves.` };
  if (huellaEditorial(final) !== aprobacion.huella) {
    return { listo: false, motivo: 'El texto cambió después de verificarse: hay que verificar esta versión.' };
  }
  if (!build?.ok) return { listo: false, motivo: 'La web no compila con el artículo.' };
  return { listo: true, motivo: 'Verificación aprobó esta versión exacta y la web compila.' };
}
