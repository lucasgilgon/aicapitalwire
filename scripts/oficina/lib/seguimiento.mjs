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
import { createHash } from 'node:crypto';
import { abrirFuente, localizarPasaje, pasajeEn, terminosDe } from './evidencia.mjs';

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
        // The documents the piece was built on: the Radar does not offer them again as news.
        urls: [e.plan?.candidato?.url, ...(e.plan?.fuentes_primarias ?? [])].filter(Boolean),
        // The passages the headline rested on (files from version 2 on): Mantenimiento opens them again.
        evidencias: (e.mesa?.evidencias ?? [])
          .filter((ev) => ev.estado === 'confirmada' && ev.url && ev.pasaje)
          .map(({ id, url, emisor, fecha, afirmacion, referencia, pasaje, abierta }) => ({ id, url, emisor, fecha, afirmacion, referencia, pasaje, abierta })),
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

/**
 * The coverage behind the story the desk chose, not behind the whole Radar:
 * what its «seguimiento» phase says. The planner reads `antecedentesDe` over
 * every candidate to decide; the story's card names only what matches it.
 */
export function antecedentesDeHistoria(plan, { articles = [], expedientes = [], entidades = [], max = 3 } = {}) {
  const c = plan?.candidato ?? {};
  const tickers = [...new Set([...(c.tickers ?? []), ...(plan?.tickers ?? [])])];
  const titulo = [c.titulo, plan?.titulo_provisional].filter(Boolean).join(' ');
  if (!titulo && !tickers.length) return [];
  return antecedentesDe({ candidatos: [{ titulo, resumen: c.resumen ?? '', tickers }], articles, expedientes, entidades, max });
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

const cifras = (t) => [...new Set(terminosDe(t ?? '').numeros)].sort();

/**
 * Mantenimiento's use of the follow-up desk: the documents our published
 * pieces rest on, opened again. For each passage the Mesa recorded, either it
 * is still there, or the document now says something else at that point
 * (before and after, each with its date, passage and reference), or the
 * document does not open. A change is material when the figures differ or
 * the passage is gone; reworded text with the same figures is not.
 *
 * @param {object} o
 * @param {Array} o.expedientes  from cargarExpedientes (with `evidencias`)
 * @param {Set<string>} o.publicados  "edicion:slug" of the articles live on the site
 * @returns {Promise<{ revisadas: number, cambios: Array, sinAbrir: Array }>}
 */
export async function revisarFuentes({ expedientes, publicados, fetchText, now = new Date(), dias = 120, max = 12, porPieza = 3 }) {
  const desde = new Date(now.getTime() - dias * 864e5).toISOString();
  const abiertas = new Map();
  const abrir = async (url) => {
    if (!abiertas.has(url)) abiertas.set(url, await abrirFuente(url, { ...(fetchText ? { fetchText } : {}), now }));
    return abiertas.get(url);
  };
  const cambios = [];
  const sinAbrir = [];
  let revisadas = 0;
  for (const e of expedientes) {
    if (revisadas >= max) break;
    if (!e.evidencias?.length || String(e.creado ?? '') < desde) continue;
    if (publicados && !publicados.has(`${e.edicion}:${e.slug}`)) continue;
    for (const ev of e.evidencias.slice(0, porPieza)) {
      if (revisadas >= max) break;
      revisadas += 1;
      const doc = await abrir(ev.url);
      if (!doc.ok) {
        sinAbrir.push({ slug: e.slug, edicion: e.edicion, titulo: e.titulo, url: ev.url, nota: doc.error });
        continue;
      }
      if (pasajeEn(doc.texto, ev.pasaje)) continue;
      const hit = localizarPasaje(doc.texto, ev.afirmacion);
      const antes = { fecha: String(ev.abierta || ev.fecha || '').slice(0, 10), pasaje: ev.pasaje, referencia: ev.referencia, url: ev.url };
      const despues = hit ? { fecha: now.toISOString().slice(0, 10), pasaje: hit.pasaje, referencia: hit.referencia, url: ev.url } : null;
      const [ca, cd] = [cifras(antes.pasaje), cifras(despues?.pasaje)];
      const material = !despues || ca.join('|') !== cd.join('|');
      if (!material) continue;
      const huella = createHash('sha256').update(despues?.pasaje ?? 'gone').digest('hex').slice(0, 10);
      cambios.push({
        clave: `fuente:${e.edicion}:${e.slug}:${huella}`,
        slug: e.slug,
        edicion: e.edicion,
        titulo: e.titulo,
        afirmacion: ev.afirmacion,
        emisor: ev.emisor,
        antes,
        despues,
        cifras_antes: ca,
        cifras_despues: cd,
      });
    }
  }
  return { revisadas, cambios, sinAbrir };
}

/** The reviewable proposal for one changed source: before and after, and what Lucas can do. */
export function propuestaDeRevision(c, { siteUrl = 'https://aicapitalwire.com' } = {}) {
  const ruta = `${c.edicion === 'es' ? '/es' : ''}/${c.slug}/`;
  const bloque = (v) => (v ? [`- **Fecha:** ${v.fecha || 'desconocida'}`, `- **Dónde:** ${v.referencia || 'sin referencia'}`, `- **Documento:** ${v.url}`, '', ...v.pasaje.split('\n').map((l) => `> ${l}`)] : ['El pasaje ya no está en el documento, y nada en él sostiene ahora la afirmación.']);
  return [
    `La fuente en la que se apoya [${c.titulo}](${siteUrl}${ruta}) ya no dice lo mismo. Mantenimiento la ha vuelto a abrir; nada se ha cambiado en la web.`,
    '',
    `**Lo que afirma la pieza:** ${c.afirmacion}`,
    `**Emisor:** ${c.emisor || 'desconocido'}`,
    '',
    '### Antes (cuando se verificó)',
    '',
    ...bloque(c.antes),
    '',
    '### Ahora',
    '',
    ...bloque(c.despues),
    '',
    `**Cifras:** antes ${c.cifras_antes.join(', ') || 'ninguna'} · ahora ${c.cifras_despues.join(', ') || 'ninguna'}.`,
    '',
    '### Qué puedes hacer',
    '',
    '- **Corrección**, si la pieza decía algo que el documento nunca dijo o que se corrigió en origen: se cambia el texto y se añade la nota de corrección.',
    '- **Actualización**, si el dato es nuevo y lo anterior era cierto en su fecha: se mantiene el texto con su fuente y se añade una nota fechada con el dato nuevo y las dos fuentes.',
    `- Para encargarla, lanza «Oficina · Redacción» con el tema: \`Actualización de ${ruta}: ${c.afirmacion.slice(0, 120).replace(/`/g, "'")}\`. Pasa por la Mesa y por Verificación como cualquier otra pieza.`,
    '- Si no afecta, cierra el issue.',
  ].join('\n');
}

