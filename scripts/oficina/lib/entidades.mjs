/**
 * The entity registry: the listed companies (and the few unlisted operators
 * and financiers) the office follows, with stable ids. Analysis, the supply
 * chain and the infrastructure tracker refer to entities only by these ids, so
 * the article, the tracker page and ACW Terminal name the same company the
 * same way.
 *
 *   content/infra/entidades.json: [{ id, nombre, ticker, cik?, tipo, pais, sitio? }]
 *
 * A missing file is an empty registry, not an error.
 */

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ROOT } from './config.mjs';

export const INFRA_DIR = join(ROOT, 'content/infra');

export async function cargarEntidades(dir = INFRA_DIR) {
  try {
    const list = JSON.parse(await readFile(join(dir, 'entidades.json'), 'utf8'));
    return Array.isArray(list) ? list : (list.entidades ?? []);
  } catch {
    return [];
  }
}

/** The entity for a ticker or an id, or null. */
export function entidadDe(entidades, ref) {
  const r = String(ref ?? '').trim();
  if (!r) return null;
  const lower = r.toLowerCase();
  return (
    entidades.find((e) => e.id === r || (e.ticker && e.ticker.toUpperCase() === r.toUpperCase())) ??
    // The exact company name (any case) is also a match; a partial one is not.
    entidades.find((e) => e.nombre && e.nombre.toLowerCase() === lower) ??
    null
  );
}
