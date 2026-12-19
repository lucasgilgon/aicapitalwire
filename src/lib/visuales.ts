import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const VISUALES_DIR = join(process.cwd(), 'content/visuales');

/**
 * The one table, bar list, relations map or timeline an article carries,
 * written by the office's analysis step from facts it opened: every row keeps
 * the figure, the date and the link of the document it came from, and a field
 * nobody could document stays null so the page says "unknown" instead of
 * guessing. Written by scripts/oficina/analisis.mjs (`visualFile`).
 */
export type TipoVisual = 'tabla' | 'barras' | 'relaciones' | 'cronologia';

export interface FilaVisual {
  etiqueta: string;
  /** The figure as the source wrote it, e.g. "$40bn" or "1.200 MW". */
  valor: string | null;
  /** The same figure as a number, read by code; null when there is none. */
  numero?: number | null;
  /** YYYY-MM-DD or whatever precision the source gives. */
  fecha: string | null;
  fuente_url: string | null;
  /** Id in content/infra/entidades.json, when the row is a known company. */
  entidad: string | null;
}

export interface RelacionVisual {
  de: string;
  a: string;
  tipo: string;
  estado: string;
  fecha: string | null;
  fuente_url: string | null;
}

export interface Visual {
  slug: string;
  edicion: 'en' | 'es';
  tipo: TipoVisual;
  titulo: string;
  unidad: string;
  nota: string;
  filas: FilaVisual[];
  relaciones: RelacionVisual[];
  generado: string;
  /** True for development fixtures: the page labels them as synthetic. */
  sintetico?: boolean;
}

const TIPOS: TipoVisual[] = ['tabla', 'barras', 'relaciones', 'cronologia'];

export async function getVisual(slug: string): Promise<Visual | null> {
  if (!/^[a-z0-9-]+$/.test(slug)) return null;
  try {
    const v = JSON.parse(await readFile(join(VISUALES_DIR, `${slug}.json`), 'utf8')) as Visual;
    if (!TIPOS.includes(v.tipo)) return null;
    v.filas = Array.isArray(v.filas) ? v.filas : [];
    v.relaciones = Array.isArray(v.relaciones) ? v.relaciones : [];
    const rows = v.tipo === 'relaciones' ? v.relaciones.length || v.filas.length : v.filas.length;
    return rows >= 1 ? v : null;
  } catch {
    return null;
  }
}

/** The visuals an article body asks for with `[visual:slug]`. */
export async function getVisualesFor(body: string): Promise<Map<string, Visual>> {
  const slugs = [...new Set([...body.matchAll(/\[visual:([a-z0-9-]+)\]/g)].map((m) => m[1]))];
  const found = await Promise.all(slugs.map(async (s) => [s, await getVisual(s)] as const));
  return new Map(found.filter((e): e is readonly [string, Visual] => e[1] !== null));
}
