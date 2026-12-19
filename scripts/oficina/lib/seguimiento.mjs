/**
 * Editor de seguimiento — what we already published, filed or promised on a
 * subject, so that today's document is a new story, an update of ours, or a
 * date to come back to.
 *
 * Code: it scores the archive, the company sheets and the previous files
 * («expedientes») against the candidates by shared names, tickers and words,
 * and keeps the list of follow-ups the office set itself (`state.seguimientos`).
 * The planner reads the result and decides; an update keeps the old text and
 * its sources and adds a dated note that links the new piece.
 */

import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ROOT } from './config.mjs';
import { terminosDe } from './evidencia.mjs';

const MAX_SEGUIMIENTOS = 40;

/** The previous files, newest first: what each piece was about and what it said would come next. */
export async function cargarExpedientes(dir = join(ROOT, 'oficina/expedientes')) {
  let files = [];
  try {
    files = (await readdir(dir)).filter((f) => f.endsWith('.json'));
  } catch {
    return [];
  }
  const out = [];
  for (const f of files) {
    try {
      const e = JSON.parse(await readFile(join(dir, f), 'utf8'));
      out.push({
        slug: e.slug,
        creado: e.creado,
        titulo: e.plan?.titulo_provisional ?? e.slug,
        tickers: e.plan?.tickers ?? [],
        proximo_dato: e.plan?.proximo_dato ?? '',
        edicion: e.plan?.edicion ?? 'en',
      });
    } catch {
      // A file that does not parse is skipped, not fatal: old files keep working.
    }
  }
  return out.sort((a, b) => String(b.creado).localeCompare(String(a.creado)));
}

function overlap(a, b) {
  const A = terminosDe(a);
  const B = new Set([...terminosDe(b).palabras, ...terminosDe(b).numeros]);
  return A.palabras.filter((w) => B.has(w)).length + 2 * A.numeros.filter((n) => B.has(n) && n.length >= 3).length;
}

/**
 * Our earlier coverage related to some candidates: articles, company sheets
 * and files, each with why it matched. Returns at most `max` entries.
 */
export function antecedentesDe({ candidatos, articles = [], expedientes = [], entidades = [], max = 8 }) {
  const text = candidatos.map((c) => `${c.titulo} ${c.resumen ?? ''}`).join(' ');
  const tickers = new Set(candidatos.flatMap((c) => c.tickers ?? []));
  const scored = [];
  for (const a of articles.filter((x) => !x.draft)) {
    const t = (a.tickers ?? []).filter((x) => tickers.has(x));
    const s = overlap(`${a.title} ${(a.tags ?? []).join(' ')}`, text) + 3 * t.length;
    if (s >= 4) scored.push({ tipo: 'articulo', ref: `${a.edicion === 'es' ? '/es' : ''}/${a.slug}/`, titulo: a.title, fecha: String(a.pubDate ?? '').slice(0, 10), puntos: s });
  }
  for (const e of expedientes) {
    const t = e.tickers.filter((x) => tickers.has(x));
    const s = overlap(e.titulo, text) + 3 * t.length;
    if (s >= 4) scored.push({ tipo: 'expediente', ref: e.slug, titulo: e.titulo, fecha: String(e.creado ?? '').slice(0, 10), proximo_dato: e.proximo_dato, puntos: s });
  }
  for (const en of entidades) {
    if (tickers.has(en.ticker) || overlap(en.nombre, text) >= 2) {
      scored.push({ tipo: 'ficha', ref: `/companies/${en.id}/`, titulo: en.nombre, fecha: '', puntos: tickers.has(en.ticker) ? 6 : 3 });
    }
  }
  return scored.sort((a, b) => b.puntos - a.puntos).slice(0, max);
}

export function antecedentesParaPlan(list) {
  return list
    .map((a) => `- [${a.tipo}] ${a.ref} «${a.titulo}»${a.fecha ? ` (${a.fecha})` : ''}${a.proximo_dato ? ` — we said the next datum was: ${a.proximo_dato}` : ''}`)
    .join('\n');
}

/** Follow-ups, due first; those more than 30 days past are dropped. */
export function seguimientosVigentes(state, now = new Date()) {
  const today = now.toISOString().slice(0, 10);
  const cutoff = new Date(now.getTime() - 30 * 864e5).toISOString().slice(0, 10);
  return (state.seguimientos ?? [])
    .filter((s) => !s.fecha || s.fecha >= cutoff)
    .sort((a, b) => (a.fecha || '9999').localeCompare(b.fecha || '9999'))
    .map((s) => ({ ...s, vence: Boolean(s.fecha && s.fecha <= today) }));
}

/**
 * Records a follow-up: the subject, the next datum and its date, and the
 * sources and values we had, so the next piece can say what changed. The same
 * key replaces its entry; the values it had are kept as «antes».
 */
export function apuntarSeguimiento(state, { clave, tema, proximo_dato, fecha = '', fuentes = [], valores = [], now = new Date() }) {
  state.seguimientos ??= [];
  const prev = state.seguimientos.find((s) => s.clave === clave);
  const entry = {
    clave,
    tema: tema.slice(0, 200),
    proximo_dato: proximo_dato.slice(0, 300),
    fecha,
    fuentes: fuentes.slice(0, 4),
    valores: valores.slice(0, 6),
    ...(prev ? { antes: { valores: prev.valores, fuentes: prev.fuentes, t: prev.t } } : {}),
    t: now.toISOString(),
  };
  state.seguimientos = [...state.seguimientos.filter((s) => s.clave !== clave), entry].slice(-MAX_SEGUIMIENTOS);
  return entry;
}

/**
 * The dated note an update adds to the top of our earlier article: the old
 * text stays as it was, with its sources; the note says what changed and
 * links the new piece.
 */
export function notaDeActualizacion({ markdown, fecha, que_cambia, nuevaRuta, edicion = 'en' }) {
  const es = edicion === 'es';
  const note = `<div class="update-note"><p><strong>${es ? 'Actualización' : 'Update'} (${fecha}):</strong> ${escapeHtml(que_cambia)} <a href="${nuevaRuta}">${es ? 'Lo nuevo, aquí' : 'The latest, here'}</a>.</p></div>\n\n`;
  const m = /^---\n[\s\S]*?\n---\n\n?/.exec(markdown);
  if (!m) return note + markdown;
  let front = m[0];
  front = /\nupdatedDate:/.test(front)
    ? front.replace(/\nupdatedDate:.*\n/, `\nupdatedDate: "${fecha}T00:00:00.000Z"\n`)
    : front.replace(/\n---\n\n?$/, `\nupdatedDate: "${fecha}T00:00:00.000Z"\n---\n\n`);
  return front + note + markdown.slice(m[0].length);
}

const escapeHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
