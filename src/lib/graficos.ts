import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { TrackerPoint } from './trackers';

const GRAFICOS_DIR = join(process.cwd(), 'content/graficos');

/**
 * An official data series as it stood when an article was written: the
 * office downloads it from the institution that publishes it (INE, Eurostat,
 * the ECB) and keeps this snapshot next to the article, so the chart shows
 * the numbers the text was written from.
 */
export interface Grafico {
  serie: string;
  titulo: string;
  unidad: string;
  frecuencia: 'M' | 'Q' | 'B';
  fuente: { nombre: string; url: string };
  /** YYYY-MM-DD, when the office downloaded it. */
  consultado: string;
  puntos: TrackerPoint[];
}

export async function getGrafico(slug: string): Promise<Grafico | null> {
  if (!/^[a-z0-9-]+$/.test(slug)) return null;
  try {
    const g = JSON.parse(await readFile(join(GRAFICOS_DIR, `${slug}.json`), 'utf8')) as Grafico;
    return g.puntos?.length >= 2 ? g : null;
  } catch {
    return null;
  }
}

/** The charts an article body asks for with `[grafico:slug]`. */
export async function getGraficosFor(body: string): Promise<Map<string, Grafico>> {
  const slugs = [...new Set([...body.matchAll(/\[grafico:([a-z0-9-]+)\]/g)].map((m) => m[1]))];
  const found = await Promise.all(slugs.map(async (s) => [s, await getGrafico(s)] as const));
  return new Map(found.filter((e): e is readonly [string, Grafico] => e[1] !== null));
}
