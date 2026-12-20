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
  'mesa',
  'investigacion',
  'analisis',
  'redaccion',
  'verificacion',
  'seo',
  'publicacion',
  'mantenimiento',
  'distribucion',
  'direccion',
  'vigia',
];

/** Display names, used in the dashboard, the PR bodies and the log. */
export const DEPARTMENT_NAMES = {
  radar: 'Radar',
  planificacion: 'Planificación',
  mesa: 'Mesa de evidencias',
  investigacion: 'Investigación',
  analisis: 'Análisis',
  redaccion: 'Redacción',
  verificacion: 'Verificación',
  seo: 'SEO',
  publicacion: 'Publicación',
  mantenimiento: 'Mantenimiento',
  distribucion: 'Distribución',
  direccion: 'Dirección',
  vigia: 'Vigía',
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
  if (c.planificacion !== undefined) {
    need(c.planificacion && Number.isInteger(c.planificacion.umbral) && c.planificacion.umbral >= 0 && c.planificacion.umbral <= 25,
      '«planificacion.umbral» es un entero de 0 a 25 (0 = sin umbral)');
    need(c.planificacion.insignia_semanal === undefined || typeof c.planificacion.insignia_semanal === 'boolean', '«planificacion.insignia_semanal» es true o false');
  }
  if (c.modelos !== undefined) {
    need(c.modelos && typeof c.modelos === 'object', '«modelos» es un objeto: paso → modelo');
    for (const [paso, m] of Object.entries(c.modelos)) {
      if (paso.startsWith('_')) continue;
      need(MODEL_STEPS.includes(paso), `«modelos.${paso}» no es un paso que use Claude (${MODEL_STEPS.join(', ')})`);
      need(typeof m === 'string' && m.startsWith('claude-'), `«modelos.${paso}» tiene que ser un modelo de Claude`);
    }
  }

  need(c.gasto && isNumber(c.gasto.tope_mensual_usd) && c.gasto.tope_mensual_usd >= 0,
    '«gasto.tope_mensual_usd» tiene que ser un número (0 = no gastar nada)');
  need(isNumber(c.gasto.tope_por_articulo_usd) && c.gasto.tope_por_articulo_usd > 0,
    '«gasto.tope_por_articulo_usd» tiene que ser un número mayor que 0');

  c.mesa ??= {};
  c.mesa.agencias_en_ultima_hora ??= false;
  need(typeof c.mesa.agencias_en_ultima_hora === 'boolean', '«mesa.agencias_en_ultima_hora» tiene que ser true o false');

  need(c.departamentos && typeof c.departamentos === 'object', 'falta «departamentos»');
  // Added after the first configs were written: missing means off.
  c.departamentos.vigia ??= false;
  // Added in December 2026: an older config gets them on.
  c.departamentos.mesa ??= true;
  c.departamentos.analisis ??= true;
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

  // The networks Distribución posts to by itself. Missing means off.
  const redes = (c.distribucion.redes ??= {});
  redes.bluesky = { activo: false, cuentas: {}, ...redes.bluesky };
  redes.telegram = { activo: false, secreto: 'TELEGRAM_BOT_TOKEN', canales: {}, ...redes.telegram };
  redes.x = { activo: false, usuario: '', ediciones: ['en', 'es'], max_hilos_al_dia: 4, max_usd_al_mes: 10, usd_por_post: 0.015, usd_por_post_con_enlace: 0.2, usd_por_imagen: 0.005, ...redes.x };
  redes.envio ??= 'manual';
  need(['manual', 'automatico'].includes(redes.envio), '«distribucion.redes.envio» es "manual" (envías tú con la etiqueta oficina:enviar) o "automatico"');
  const secretName = /^[A-Z][A-Z0-9_]*$/;
  for (const [ed, cuenta] of Object.entries(redes.bluesky.cuentas)) {
    need(['en', 'es'].includes(ed), `«distribucion.redes.bluesky.cuentas»: las claves son en y es, no «${ed}»`);
    need(typeof cuenta?.handle === 'string' && !cuenta.handle.startsWith('@'),
      `«distribucion.redes.bluesky.cuentas.${ed}.handle» es la cuenta sin @ (p. ej. aicapitalwire.bsky.social), o "" si no hay`);
    need(typeof cuenta.secreto === 'string' && secretName.test(cuenta.secreto),
      `«distribucion.redes.bluesky.cuentas.${ed}.secreto» es el nombre del secreto de GitHub con la contraseña de aplicación`);
  }
  need(typeof redes.x.usuario === 'string' && (redes.x.usuario === '' || /^[A-Za-z0-9_]{1,15}$/.test(redes.x.usuario)),
    '«distribucion.redes.x.usuario» es la cuenta de X sin @ (p. ej. AICapitalWire)');
  need(Array.isArray(redes.x.ediciones) && redes.x.ediciones.every((e) => ['en', 'es'].includes(e)),
    '«distribucion.redes.x.ediciones» es una lista con en y/o es');
  need(Number.isInteger(redes.x.max_hilos_al_dia) && redes.x.max_hilos_al_dia >= 1 && redes.x.max_hilos_al_dia <= 20,
    '«distribucion.redes.x.max_hilos_al_dia» es un número entero de 1 a 20');
  for (const campo of ['max_usd_al_mes', 'usd_por_post', 'usd_por_post_con_enlace', 'usd_por_imagen']) {
    need(isNumber(redes.x[campo]) && redes.x[campo] >= 0, `«distribucion.redes.x.${campo}» es un número de dólares, 0 o más`);
  }
  // The month's pace for posts with a link: see techoDeRitmo in lib/xcupo.mjs. Off until the config turns it on.
  redes.x.ritmo = { activo: false, colchon_usd: 0.5, reserva_usd: 1.5, ...redes.x.ritmo };
  need(typeof redes.x.ritmo.activo === 'boolean', '«distribucion.redes.x.ritmo.activo» es true o false');
  for (const campo of ['colchon_usd', 'reserva_usd']) {
    need(isNumber(redes.x.ritmo[campo]) && redes.x.ritmo[campo] >= 0, `«distribucion.redes.x.ritmo.${campo}» es un número de dólares, 0 o más`);
  }
  need(redes.x.ritmo.reserva_usd < redes.x.max_usd_al_mes || redes.x.max_usd_al_mes === 0,
    '«distribucion.redes.x.ritmo.reserva_usd» tiene que ser menos que max_usd_al_mes');
  // The posts X gets besides the threads about articles (scripts/oficina/xdiario.mjs). Off until the config turns them on.
  const DIARIO = {
    viral: { activo: false, al_dia: 1, dias: 10, separacion_horas: 4 },
    tema: { activo: false, al_dia: 1, dias_sin_repetir: 14, separacion_horas: 4 },
    roiblaze: { activo: false, al_dia: 2, enlace_cada: 0, separacion_horas: 4 },
  };
  const diario = (redes.x.diario ??= {});
  for (const [tipo, porDefecto] of Object.entries(DIARIO)) {
    const d = (diario[tipo] = { ...porDefecto, ...diario[tipo] });
    need(typeof d.activo === 'boolean', `«distribucion.redes.x.diario.${tipo}.activo» es true o false`);
    need(Number.isInteger(d.al_dia) && d.al_dia >= 1 && d.al_dia <= 4, `«distribucion.redes.x.diario.${tipo}.al_dia» es un número entero de 1 a 4`);
    for (const campo of Object.keys(porDefecto).filter((k) => !['activo', 'al_dia'].includes(k))) {
      need(Number.isInteger(d[campo]) && d[campo] >= 0 && d[campo] <= 60, `«distribucion.redes.x.diario.${tipo}.${campo}» es un número entero de 0 a 60`);
    }
  }
  // A limited-time offer ROIBlaze's posts announce (scripts/oficina/xdiario.mjs); it expires by itself on `hasta`.
  const oferta = diario.roiblaze.oferta;
  if (oferta !== undefined) {
    const o = (diario.roiblaze.oferta = { activa: true, hilo_cada_dias: 7, enlace: true, texto: '', ...oferta });
    const ruta = '«distribucion.redes.x.diario.roiblaze.oferta';
    need(typeof o.activa === 'boolean', `${ruta}.activa» es true o false`);
    need(typeof o.hasta === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(o.hasta) && !Number.isNaN(Date.parse(o.hasta)), `${ruta}.hasta» es la fecha del último día, como 2027-01-10`);
    need(isNumber(o.precio_eur) && o.precio_eur > 0, `${ruta}.precio_eur» es el precio de la oferta en euros`);
    need(isNumber(o.precio_normal_eur) && o.precio_normal_eur > o.precio_eur, `${ruta}.precio_normal_eur» es el precio de siempre, mayor que el de la oferta`);
    need(Number.isInteger(o.hilo_cada_dias) && o.hilo_cada_dias >= 0 && o.hilo_cada_dias <= 60, `${ruta}.hilo_cada_dias» es cada cuántos días sale el hilo (0 = una sola vez)`);
    need(typeof o.enlace === 'boolean', `${ruta}.enlace» es true o false (el enlace a roiblaze.com al final del hilo cuesta 0,20 $)`);
    need(typeof o.texto === 'string' && o.texto.length <= 1200, `${ruta}.texto» son las condiciones, en 1200 caracteres como mucho`);
  }
  need(typeof redes.telegram.secreto === 'string' && secretName.test(redes.telegram.secreto), '«distribucion.redes.telegram.secreto» es el nombre de un secreto de GitHub');
  for (const [ed, canal] of Object.entries(redes.telegram.canales)) {
    need(['en', 'es'].includes(ed), `«distribucion.redes.telegram.canales»: las claves son en y es, no «${ed}»`);
    need(typeof canal === 'string' && (canal === '' || /^@[A-Za-z0-9_]{5,}$/.test(canal) || /^-100\d+$/.test(canal)),
      `«distribucion.redes.telegram.canales.${ed}» es el @nombre del canal (o su id -100…), o "" si no hay`);
  }

  // The Spanish edition, the breaking-news watch and the social radar. Each
  // block may be missing (older configs): the defaults below then apply.
  c.ediciones = { es: false, parte_es: 0.25, ...c.ediciones };
  need(typeof c.ediciones.es === 'boolean', '«ediciones.es» tiene que ser true o false');
  need(isNumber(c.ediciones.parte_es) && c.ediciones.parte_es >= 0 && c.ediciones.parte_es <= 1,
    '«ediciones.parte_es» va de 0 a 1 (0,25 = como mucho uno de cada cuatro artículos en español)');

  c.ultima_hora = { activo: false, umbral: 8, max_al_dia: 2, desde: 7, hasta: 23, ...c.ultima_hora };
  const u = c.ultima_hora;
  need(typeof u.activo === 'boolean', '«ultima_hora.activo» tiene que ser true o false');
  need(isNumber(u.umbral) && u.umbral > 0, '«ultima_hora.umbral» tiene que ser un número mayor que 0');
  need(Number.isInteger(u.max_al_dia) && u.max_al_dia >= 0, '«ultima_hora.max_al_dia» es un número entero (0 = ninguna)');
  need(Number.isInteger(u.desde) && Number.isInteger(u.hasta) && u.desde >= 0 && u.hasta <= 24 && u.desde < u.hasta,
    '«ultima_hora.desde» y «hasta» son horas de Madrid, de 0 a 24, y «desde» va antes');

  const cuentas = (list, where) => {
    need(Array.isArray(list ?? []), `«${where}.cuentas» tiene que ser una lista`);
    for (const a of list ?? []) {
      need(typeof a?.cuenta === 'string' && /^[A-Za-z0-9_.-]+$/.test(a.cuenta), `«${where}.cuentas»: cada una con «cuenta» (sin @)`);
      need(a.edicion === undefined || ['es', 'en', 'ambas'].includes(a.edicion), `«${where}.cuentas» (${a.cuenta}): «edicion» es es, en o ambas`);
    }
  };
  cuentas(c.radar.bluesky?.cuentas, 'radar.bluesky');
  const x = c.radar.x;
  if (x) {
    cuentas(x.cuentas, 'radar.x');
    need(isNumber(x.tope_mensual_usd) && x.tope_mensual_usd >= 0, '«radar.x.tope_mensual_usd» tiene que ser un número (0 = no leer X)');
    need(isNumber(x.usd_por_post) && x.usd_por_post > 0, '«radar.x.usd_por_post» es lo que X cobra por post leído');
    need(x.usd_por_usuario === undefined || (isNumber(x.usd_por_usuario) && x.usd_por_usuario >= 0),
      '«radar.x.usd_por_usuario» tiene que ser un número');
  }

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

/** The steps that call Claude, each of which may have its own model in «modelos». */
export const MODEL_STEPS = ['planificacion', 'investigacion', 'ficha', 'analisis', 'redaccion', 'correccion', 'verificacion', 'distribucion', 'mantenimiento'];

/** The model a step uses: its own in «modelos», or the general «modelo». */
export function modeloDe(config, paso) {
  const m = config.modelos?.[paso];
  return typeof m === 'string' && m.startsWith('claude-') ? m : config.modelo;
}

/** Whether a department may work today. The pause stops everything. */
export function isOn(config, department) {
  return !config.pausa && config.departamentos[department] === true;
}
