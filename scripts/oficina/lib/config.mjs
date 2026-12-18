/**
 * The office's switches live in `oficina/config.json`, a file Lucas can edit
 * from the GitHub web editor on his phone. Everything else reads them through
 * here, so a typo in that file stops the run with a message that says which
 * field is wrong instead of failing three departments later.
 */

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

export const ROOT = process.cwd();
export const CONFIG_PATH = process.env.OFICINA_CONFIG || join(ROOT, 'oficina/config.json');

export const DEPARTMENTS = [
  'radar',
  'planificacion',
  'investigacion',
  'redaccion',
  'verificacion',
  'seo',
  'publicacion',
  'mantenimiento',
  'distribucion',
  'direccion',
];

/** Display names, used in the dashboard, the PR bodies and the log. */
export const DEPARTMENT_NAMES = {
  radar: 'Radar',
  planificacion: 'Planificación',
  investigacion: 'Investigación',
  redaccion: 'Redacción',
  verificacion: 'Verificación',
  seo: 'SEO',
  publicacion: 'Publicación',
  mantenimiento: 'Mantenimiento',
  distribucion: 'Distribución',
  direccion: 'Dirección',
};

export class ConfigError extends Error {}

function need(condition, message) {
  if (!condition) throw new ConfigError(`oficina/config.json: ${message}`);
}

const isNumber = (v) => typeof v === 'number' && Number.isFinite(v);

export function validateConfig(c) {
  need(c && typeof c === 'object', 'no es un objeto JSON');
  need(typeof c.pausa === 'boolean', '«pausa» tiene que ser true o false');
  need(typeof c.modelo === 'string' && c.modelo.startsWith('claude-'), '«modelo» tiene que ser un modelo de Claude');
  need(typeof c.revisor === 'string' && c.revisor.length > 0, '«revisor» es tu usuario de GitHub');

  need(c.gasto && isNumber(c.gasto.tope_mensual_usd) && c.gasto.tope_mensual_usd >= 0,
    '«gasto.tope_mensual_usd» tiene que ser un número (0 = no gastar nada)');
  need(isNumber(c.gasto.tope_por_articulo_usd) && c.gasto.tope_por_articulo_usd > 0,
    '«gasto.tope_por_articulo_usd» tiene que ser un número mayor que 0');

  need(c.departamentos && typeof c.departamentos === 'object', 'falta «departamentos»');
  for (const d of DEPARTMENTS) {
    need(typeof c.departamentos[d] === 'boolean', `«departamentos.${d}» tiene que ser true o false`);
  }

  const r = c.redaccion;
  need(r && Array.isArray(r.dias) && r.dias.every((d) => Number.isInteger(d) && d >= 0 && d <= 6),
    '«redaccion.dias» son los días de la semana (0 domingo … 6 sábado)');
  need(Number.isInteger(r.max_prs_abiertos) && r.max_prs_abiertos >= 1, '«redaccion.max_prs_abiertos» mínimo 1');
  need(Number.isInteger(r.rondas_de_correccion) && r.rondas_de_correccion >= 0, '«redaccion.rondas_de_correccion» mínimo 0');

  need(c.radar && Number.isInteger(c.radar.dias_atras) && c.radar.dias_atras >= 1, '«radar.dias_atras» mínimo 1');
  need(Array.isArray(c.radar.tickers) && c.radar.tickers.every((t) => t.ticker && t.bolsa && t.nombre),
    '«radar.tickers»: cada uno con ticker, bolsa y nombre');

  for (const [slug, u] of Object.entries({ _defecto: c.trackers?.umbral_por_defecto, ...c.trackers?.umbral })) {
    need(u && (isNumber(u.relativo) || isNumber(u.absoluto)), `«trackers.umbral.${slug}» necesita «relativo» o «absoluto»`);
  }

  need(c.mantenimiento && isNumber(c.mantenimiento.umbral_cambio), '«mantenimiento.umbral_cambio» tiene que ser un número');
  need(typeof c.autopublicacion?.notas_de_datos === 'boolean', '«autopublicacion.notas_de_datos» tiene que ser true o false');
  need(Number.isInteger(c.autopublicacion.racha_minima) && c.autopublicacion.racha_minima >= 5,
    '«autopublicacion.racha_minima» mínimo 5');
  need(typeof c.distribucion?.utm_campaign === 'string', '«distribucion.utm_campaign» tiene que ser texto');

  return c;
}

export async function loadConfig(path = CONFIG_PATH) {
  let raw;
  try {
    raw = JSON.parse(await readFile(path, 'utf8'));
  } catch (err) {
    throw new ConfigError(`oficina/config.json no se puede leer: ${err.message}`);
  }
  return validateConfig(raw);
}

/** Whether a department may work today. The pause stops everything. */
export function isOn(config, department) {
  return !config.pausa && config.departamentos[department] === true;
}
