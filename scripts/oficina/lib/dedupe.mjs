/**
 * Deduplication before any model sees the candidates, by code and for free:
 *
 *   - by document: two candidates pointing at the same URL are one;
 *   - by event: outlets telling the same story at once (the criba's group)
 *     become one candidate, the strongest, listing where else it is told;
 *   - by previous story: a document one of our pieces was already built on
 *     is not offered again as news (the follow-up editor may still bring it
 *     back as an update).
 *
 * What is merged is not lost: the kept candidate lists the merged keys in
 * `duplicados`, so marking it seen marks them too.
 */

import { normalizeUrl } from './texto.mjs';

const docOf = (c) => (c.url && c.url !== c.post_url ? normalizeUrl(c.url) : '');

/**
 * @param {object[]} cribados  candidates scored by the criba, best first
 * @param {object} o
 * @param {Map<string,string>} [o.previas]  normalised document URL → the piece of ours built on it
 * @param {boolean} [o.eventos]  collapse the criba's groups (off for the Vigía, which counts them)
 * @returns {{ candidatos: object[], descartes: {clave:string, motivo:string, en:string}[] }}
 */
export function deduplicar(cribados, { previas = new Map(), eventos = true } = {}) {
  const kept = [];
  const descartes = [];
  const byDoc = new Map();
  const byKey = new Map();
  const merge = (into, c, motivo) => {
    into.duplicados = [...new Set([...(into.duplicados ?? []), c.clave, ...(c.duplicados ?? [])])];
    if (c.url && into.url !== c.url && (into.tambien_en?.length ?? 0) < 4) into.tambien_en = [...(into.tambien_en ?? []), { fuente: c.fuente, url: c.post_url ?? c.url }];
    descartes.push({ clave: c.clave, motivo, en: into.clave });
  };
  for (const original of cribados) {
    const c = { ...original };
    const doc = docOf(c);
    if (doc && previas.has(doc)) {
      descartes.push({ clave: c.clave, motivo: 'historia previa', en: previas.get(doc) });
      continue;
    }
    if (doc && byDoc.has(doc)) {
      merge(byDoc.get(doc), c, 'mismo documento');
      continue;
    }
    if (eventos) {
      // Best first: an earlier kept candidate of the same group is the stronger telling of this event.
      const into = (c.grupo ?? []).map((k) => byKey.get(k)).find(Boolean);
      if (into) {
        merge(into, c, 'mismo suceso');
        continue;
      }
    }
    kept.push(c);
    byKey.set(c.clave, c);
    if (doc) byDoc.set(doc, c);
  }
  return { candidatos: kept, descartes };
}

/** The keys to mark seen for some kept candidates: theirs and those merged into them. */
export function conDuplicados(claves, candidatos) {
  const byKey = new Map(candidatos.map((c) => [c.clave, c]));
  return [...new Set(claves.flatMap((k) => [k, ...(byKey.get(k)?.duplicados ?? [])]))];
}

/** Our previous pieces by the documents they were built on (from the expedientes). */
export function documentosPrevios(expedientes, { now = new Date(), dias = 90 } = {}) {
  const cutoff = new Date(now.getTime() - dias * 864e5).toISOString();
  const out = new Map();
  for (const e of expedientes) {
    if (String(e.creado ?? '') < cutoff) continue;
    for (const u of e.urls ?? []) if (u) out.set(normalizeUrl(u), e.slug);
  }
  return out;
}

/**
 * A source's state on this reading: consulted with news, consulted without,
 * failed, or switched off; and when it last answered.
 */
export function estadoFuente({ ok, nuevos, nota = '', antes = null, now = new Date() }) {
  const estado = ok === null ? 'desactivada' : ok === false ? 'fallo' : nuevos > 0 ? 'con_novedades' : 'sin_novedades';
  const ultima_valida = ok ? now.toISOString() : (antes?.ultima_valida ?? null);
  return { estado, ultima_valida, ...(nota ? { nota: nota.slice(0, 200) } : {}) };
}

export const ESTADOS_FUENTE = {
  con_novedades: 'consultada, con novedades',
  sin_novedades: 'consultada, sin novedades',
  fallo: 'falla',
  desactivada: 'desactivada',
};
