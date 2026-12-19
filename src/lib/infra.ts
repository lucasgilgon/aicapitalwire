import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { site } from '@/lib/site';

/**
 * The AI-infrastructure tracker as the site reads it: the tracker page (both
 * editions), its JSON endpoint, `[infra:id]` cards in articles and the INFRA
 * panel of ACW://TERMINAL all load this one file, so they never disagree.
 * Written by the office in reviewable PRs (scripts/oficina/lib/infra.mjs,
 * where the contract is spelled out).
 *
 * Development only: with ACW_INFRA_SINTETICO=1 outside production the page
 * reads content/infra/fixtures/proyectos.sinteticos.json instead, and says
 * on every card that the data is synthetic. A production build never reads it.
 */

const INFRA_DIR = join(process.cwd(), 'content/infra');

export interface Fuente {
  url: string;
  emisor: string;
  fecha: string;
  pasaje: string;
  referencia?: string;
  consultado?: string;
}

/**
 * What qualifies one value, kept with it (and with each history entry):
 * `minimo` reads «more than», `nota`/`nota_en` say the scope in each edition
 * («first facility only»), `valor_en` is a text value in English.
 */
export interface Calificadores {
  moneda?: string;
  tipo?: string;
  minimo?: boolean;
  nota?: string;
  nota_en?: string;
  valor_en?: string;
}

export interface Dato<T> extends Calificadores {
  valor: T | null;
  fuente: Fuente | null;
  historial?: ({ valor: T | null; fuente: Fuente | null; hasta: string } & Calificadores)[];
}

export type EstadoProyecto = 'anunciado' | 'en_construccion' | 'operativo' | 'pausado' | 'cancelado';

export interface Relacion {
  entidad: string | null;
  nombre: string;
  rol: string;
  estado: 'contrato_firmado' | 'acuerdo_preliminar' | 'inferencia';
  fecha: string | null;
  fuente: Fuente | null;
}

export interface Proyecto {
  id: string;
  nombre: string;
  operador: Dato<string>;
  ubicacion: Dato<string> & { pais?: string };
  potencia_mw: Dato<number>;
  inversion: Dato<number>;
  financiacion: Dato<string>;
  estado: Dato<EstadoProyecto>;
  fecha_anuncio: Dato<string>;
  operacion_prevista: Dato<string>;
  relacionadas: Relacion[];
  articulos: string[];
  sintetico?: boolean;
}

export interface Entidad {
  id: string;
  nombre: string;
  ticker: string | null;
  cik: string | null;
  tipo: string;
  pais: string;
}

export interface Infra {
  actualizado: string;
  proyectos: Proyecto[];
  entidades: Entidad[];
  sintetico: boolean;
}

async function readJson<T>(file: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(join(INFRA_DIR, file), 'utf8')) as T;
  } catch {
    return null;
  }
}

const conFixture = () => process.env.NODE_ENV !== 'production' && process.env.ACW_INFRA_SINTETICO === '1';

const CAMPOS = ['operador', 'ubicacion', 'potencia_mw', 'inversion', 'financiacion', 'estado', 'fecha_anuncio', 'operacion_prevista'] as const;

/** A value without a source is shown as unknown: the page never states what no document says. */
export function sinFuenteDesconocido(p: Proyecto): Proyecto {
  const out = { ...p, relacionadas: Array.isArray(p.relacionadas) ? p.relacionadas : [], articulos: Array.isArray(p.articulos) ? p.articulos : [] };
  for (const c of CAMPOS) {
    const d = (out[c] ?? { valor: null, fuente: null }) as Dato<unknown>;
    (out as Record<string, unknown>)[c] = d.fuente?.url ? d : { valor: null, fuente: null, ...(d.historial ? { historial: d.historial } : {}), ...(c === 'ubicacion' && (d as { pais?: string }).pais ? { pais: (d as { pais?: string }).pais } : {}) };
  }
  out.relacionadas = out.relacionadas.filter((r) => r.estado === 'inferencia' || r.fuente?.url);
  return out;
}

export async function getInfra(): Promise<Infra> {
  const fixture = conFixture();
  const data = await readJson<{ actualizado?: string; proyectos?: Proyecto[] }>(fixture ? 'fixtures/proyectos.sinteticos.json' : 'proyectos.json');
  const reg = await readJson<{ entidades?: Entidad[] } | Entidad[]>('entidades.json');
  const entidades = Array.isArray(reg) ? reg : (reg?.entidades ?? []);
  const proyectos = (data?.proyectos ?? [])
    // The real file never shows a synthetic project, whatever it contains.
    .filter((p) => fixture || !p.sintetico)
    .map((p) => sinFuenteDesconocido(fixture ? { ...p, sintetico: true } : p));
  return { actualizado: data?.actualizado ?? '', proyectos, entidades, sintetico: fixture };
}

export async function getProyecto(id: string): Promise<Proyecto | null> {
  return (await getInfra()).proyectos.find((p) => p.id === id) ?? null;
}

/** The projects `[infra:id]` markers ask for in an article body, and the company registry to name them. */
export async function getProyectosFor(body: string): Promise<{ proyectos: Map<string, Proyecto>; entidades: Entidad[] }> {
  const ids = new Set([...body.matchAll(/\[infra:([a-z0-9-]+)\]/g)].map((m) => m[1]));
  if (!ids.size) return { proyectos: new Map(), entidades: [] };
  const { proyectos, entidades } = await getInfra();
  return { proyectos: new Map(proyectos.filter((p) => ids.has(p.id)).map((p) => [p.id, p])), entidades };
}

/** The filter values present in the data, for the page's controls. */
export function facetas(infra: Infra) {
  const estados = [...new Set(infra.proyectos.map((p) => p.estado.valor ?? 'desconocido'))];
  const paises = [...new Set(infra.proyectos.map((p) => p.ubicacion.pais ?? 'desconocido'))].sort();
  const empresas = new Map<string, string>();
  for (const p of infra.proyectos) {
    for (const r of p.relacionadas) {
      const id = r.entidad ?? r.nombre;
      empresas.set(id, infra.entidades.find((e) => e.id === r.entidad)?.nombre ?? r.nombre);
    }
    if (p.operador.valor) {
      const e = infra.entidades.find((x) => x.id === p.operador.valor || x.nombre === p.operador.valor);
      empresas.set(e?.id ?? p.operador.valor, e?.nombre ?? p.operador.valor);
    }
  }
  return { estados, paises, empresas: [...empresas].sort((a, b) => a[1].localeCompare(b[1])) };
}

/** Every company a project touches (operator and related), by registry id or name: what the company filter matches. */
export function empresasDe(p: Proyecto, entidades: Entidad[]): string[] {
  const out = new Set<string>();
  for (const r of p.relacionadas) out.add(r.entidad ?? r.nombre);
  if (p.operador.valor) out.add(entidades.find((e) => e.id === p.operador.valor || e.nombre === p.operador.valor)?.id ?? p.operador.valor);
  return [...out];
}

/**
 * /terminal/data/infra.json: the tracker exactly as the page shows it (unknowns
 * included), plus the companies it names, for ACW Terminal and anyone reusing it.
 */
export async function infraJson() {
  const infra = await getInfra();
  const usadas = new Set(infra.proyectos.flatMap((p) => empresasDe(p, infra.entidades)));
  return {
    version: 1,
    actualizado: infra.actualizado,
    sintetico: infra.sintetico,
    pagina: { en: `${site.url}/ai-infrastructure/`, es: `${site.url}/es/infraestructura-ia/` },
    nota: 'Every value carries the document that states it (fuente: url, emisor, fecha, pasaje). valor null means no document states it: read it as unknown. historial keeps each replaced value with its source and the date it stopped holding.',
    proyectos: infra.proyectos,
    entidades: infra.entidades.filter((e) => usadas.has(e.id)),
  };
}
