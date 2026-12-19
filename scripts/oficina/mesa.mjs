/**
 * Mesa de evidencias — before a factual story is commissioned, the desk
 * opens its primary source and records the passage that carries the
 * headline. Trackers and social posts are leads: they say where to look, and
 * the desk confirms it in the issuer's own document. When the document that
 * the headline needs cannot be opened, or does not say it, the story waits
 * («pendiente») with a description of the evidence that is missing.
 *
 * Code, not a model: it opens URLs, searches the text for the claim's figures
 * and words, and writes the evidence records (lib/evidencia.mjs). The planner
 * wrote the claim («afirmacion_central») in the document's own language, so
 * the words can be found.
 */

import { abrirFuente, emisorDe, esRedSocial, evidenciaDe, validarEvidencia } from './lib/evidencia.mjs';
import { get } from './lib/fuentes.mjs';
import { primaryDocuments } from './investigacion.mjs';

/** How many times a story may come back pending before the Radar stops offering it. */
export const MAX_INTENTOS_PENDIENTE = 2;

const fredId = (tracker) => /\(([A-Z0-9]{3,20})\)\s*$/.exec(tracker?.source?.name ?? '')?.[1] ?? '';

/**
 * A tracker reading, confirmed in the series file of the institution that
 * publishes it. Our trackers are monthly: the reading is the month's last
 * observation, so the row with the tracker's date must carry its value.
 */
export async function confirmarTracker(tracker, { fetchText, now = new Date() } = {}) {
  fetchText ??= (u) => get(u);
  const last = tracker.series.at(-1);
  const afirmacion = `${tracker.title}: ${last.value} ${tracker.unit} (${last.date})`;
  const id = fredId(tracker);
  if (!id) {
    return {
      id: 'm1',
      url: tracker.source?.url ?? '',
      emisor: tracker.source?.name ?? '',
      fecha: last.date,
      afirmacion,
      primaria: true,
      abierta: now.toISOString(),
      estado: 'no_abre',
      referencia: '',
      pasaje: '',
      nota: 'La serie de este tracker no se puede abrir por código todavía.',
    };
  }
  const url = `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}`;
  const doc = await abrirFuente(url, { fetchText, now });
  const base = { id: 'm1', url, emisor: tracker.source.name, fecha: last.date, afirmacion, primaria: true, abierta: doc.abierta };
  if (!doc.ok) return { ...base, estado: 'no_abre', referencia: '', pasaje: '', nota: doc.error };
  const row = doc.texto
    .split('\n')
    .map((l) => l.split(','))
    .find(([d]) => d === last.date);
  const value = row ? Number.parseFloat(row[1]) : Number.NaN;
  // The tracker keeps two decimals; the file may carry more.
  const ok = Number.isFinite(value) && Math.abs(value - last.value) <= 0.006 * Math.max(1, Math.abs(last.value));
  return ok
    ? { ...base, estado: 'confirmada', referencia: `fila ${last.date} de la serie ${id}`, pasaje: row.join(',') }
    : { ...base, estado: 'no_encontrada', referencia: '', pasaje: '', nota: row ? `la fuente da ${row[1]}` : `no hay fila ${last.date}` };
}

/** What the headline needs, in words Lucas can act on. */
function faltaPara(plan, evidencias) {
  const tried = evidencias.map((e) => `${e.url} (${e.estado === 'no_abre' ? `no abre${e.nota ? `: ${e.nota}` : ''}` : 'no lo dice'})`);
  const claim = plan.afirmacion_central || plan.titulo_provisional;
  if (!tried.length) {
    return `Falta el documento primario (comunicado, registro, ley o informe del emisor) que diga: «${claim}». Las redes y la prensa solo sirven de pista.`;
  }
  return `Ningún documento primario abierto dice: «${claim}». Probado: ${tried.join('; ')}.`;
}

/**
 * @returns {Promise<{ estado: 'confirmada'|'pendiente'|'no_aplica', evidencias: object[], falta: string, documentos: object[], motivo: string }>}
 */
/** News agencies whose own wire may stand in, in breaking news only and only when switched on, for the issuer's document. */
const AGENCIAS = /(^|\.)(reuters\.com|apnews\.com|efe\.com|europapress\.es|afp\.com)$/;
const esAgencia = (url) => {
  try {
    return AGENCIAS.test(new URL(url).hostname.toLowerCase());
  } catch {
    return false;
  }
};

export async function mesaDeEvidencias({ plan, trackers = [], fetchText, now = new Date(), documentos: given, agencias = false } = {}) {
  // An evergreen of our own rests on many sources, not one headline: Research and Verification carry it.
  if (plan.tipo === 'evergreen' && plan.clave === 'propio') {
    return { estado: 'no_aplica', evidencias: [], falta: '', documentos: [], motivo: 'Pieza de fondo propia: no hay un titular que acreditar con un documento.' };
  }

  if (plan.tipo === 'nota-de-datos') {
    const t = trackers.find((x) => x.slug === (plan.tracker || plan.candidato?.tracker));
    if (!t) return { estado: 'pendiente', evidencias: [], falta: 'La nota de datos no nombra un tracker que exista.', documentos: [], motivo: 'sin tracker' };
    const e = await confirmarTracker(t, { fetchText, now });
    return e.estado === 'confirmada'
      ? { estado: 'confirmada', evidencias: [e], falta: '', documentos: [], motivo: `La lectura del tracker está en la serie oficial (${e.emisor}).` }
      : { estado: 'pendiente', evidencias: [e], falta: `El tracker marca ${e.afirmacion}, pero la serie oficial no lo confirma (${e.nota ?? e.estado}).`, documentos: [], motivo: 'tracker sin confirmar' };
  }

  const documentos = given ?? (await primaryDocuments(plan, fetchText ? { fetchText } : {}));
  const claim = plan.afirmacion_central || plan.titulo_provisional;
  const evidencias = [];
  let n = 0;
  for (const d of documentos) {
    // A post is the record of what its author said, not of the fact: it never confirms a headline.
    if (!d.url || esRedSocial(d.url)) continue;
    n += 1;
    const doc = d.error ? { ok: false, url: d.url, texto: '', error: d.error, abierta: now.toISOString() } : { ok: true, url: d.url, texto: d.texto, abierta: now.toISOString() };
    const candidateDoc = d.url === plan.candidato?.url;
    const primaria = Boolean(emisorDe(d.url)) || (candidateDoc && plan.candidato?.primaria === true);
    const agencia = agencias && plan.tipo === 'urgente' && !primaria && esAgencia(d.url);
    evidencias.push({
      ...evidenciaDe({
        id: `m${n}`,
        doc,
        afirmacion: claim,
        emisor: candidateDoc && primaria ? plan.candidato?.fuente ?? '' : '',
        fecha: candidateDoc ? plan.candidato?.fecha ?? '' : '',
        primaria,
      }),
      ...(agencia ? { agencia: true } : {}),
    });
  }
  // A tracker the story leans on is checked too: its reading must be the official series'. It is
  // supporting evidence; the headline still needs the issuer's document.
  const t = plan.tracker ? trackers.find((x) => x.slug === plan.tracker) : null;
  if (t) evidencias.push({ ...(await confirmarTracker(t, { fetchText, now })), id: `m${n + 1}` });
  const ok = evidencias.filter((e) => e.primaria && e.estado === 'confirmada' && validarEvidencia(e).length === 0 && !e.referencia.startsWith('fila '));
  const wire = evidencias.filter((e) => e.agencia && e.estado === 'confirmada' && validarEvidencia(e).length === 0);
  if (!ok.length && wire.length) {
    return {
      estado: 'confirmada',
      agencia: true,
      evidencias,
      falta: 'Todavía no hay documento del emisor: la pieza se apoya en la nota de una agencia.',
      documentos,
      motivo: `Última hora acreditada por ${wire.map((e) => e.emisor).join(', ')} (${wire[0].referencia}), a falta del documento del emisor.`,
    };
  }
  if (ok.length) {
    return {
      estado: 'confirmada',
      evidencias,
      falta: '',
      documentos,
      motivo: `Titular acreditado en ${ok.map((e) => e.emisor).join(', ')} (${ok[0].referencia}).`,
    };
  }
  return { estado: 'pendiente', evidencias, falta: faltaPara(plan, evidencias.filter((e) => e.primaria || !emisorDe(e.url))), documentos, motivo: 'sin fuente primaria' };
}

/**
 * Keeps the list of stories waiting for evidence: one entry per candidate key,
 * with how many times it came back. Returns whether the Radar should stop
 * offering it.
 */
export function apuntarPendiente(state, { plan, falta, now = new Date() }) {
  state.pendientes_evidencia ??= [];
  const list = state.pendientes_evidencia;
  let e = list.find((p) => p.clave === plan.clave);
  if (!e) {
    e = { clave: plan.clave, titulo: plan.titulo_provisional, edicion: plan.edicion, desde: now.toISOString(), intentos: 0 };
    list.push(e);
  }
  e.intentos += 1;
  e.falta = falta.slice(0, 400);
  e.t = now.toISOString();
  state.pendientes_evidencia = list.slice(-30);
  return e.intentos >= MAX_INTENTOS_PENDIENTE;
}

/** A pending story that now has its evidence leaves the list. */
export function quitarPendiente(state, clave) {
  if (state.pendientes_evidencia) state.pendientes_evidencia = state.pendientes_evidencia.filter((p) => p.clave !== clave);
}
