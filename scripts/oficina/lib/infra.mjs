/**
 * The AI-infrastructure tracker: who finances and builds AI data centres,
 * who gets paid, and what changed. One file the article pages, the tracker
 * page, its JSON endpoint and ACW Terminal all read.
 *
 * Contract (content/infra/proyectos.json, read by src/lib/infra.ts):
 *
 *   { version: 1, actualizado: 'YYYY-MM-DD', proyectos: [Proyecto] }
 *   Proyecto = { id, nombre, operador: Dato<string>, ubicacion: Dato<string> & { pais },
 *                potencia_mw: Dato<number>, inversion: Dato<number> & { moneda, tipo },
 *                financiacion: Dato<string>, estado: Dato<ESTADO>, fecha_anuncio: Dato<string>,
 *                operacion_prevista: Dato<string>, relacionadas: [Relacion],
 *                articulos: [path] }   path = 'slug' (English) or 'es/slug' (Spanish), linked as /path/
 *   Dato<T>  = { valor: T | null, fuente: Fuente | null, ...Calificadores,
 *                historial?: [{ valor, fuente, hasta, ...Calificadores }] }
 *   Calificadores = { moneda?, tipo?, minimo? (true: «más de»), nota? / nota_en? (the scope,
 *                in each edition: «solo la primera nave»), valor_en? (a text value in English) }
 *   Fuente   = { url, emisor, fecha, pasaje, referencia?, consultado }
 *   Relacion = { entidad (id in entidades.json, or null), nombre, rol, estado, fecha, fuente }
 *
 * Rules the code enforces: a value without a source is not shown as a value
 * (null reads "unknown"); a source is the issuer's document with the passage
 * that states the value, never a social post or a tracker; a change keeps the
 * value it replaces, with its source and until when it held. Synthetic
 * projects live only in content/infra/fixtures/ and never in this file.
 */

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { INFRA_DIR, entidadDe } from './entidades.mjs';
import { esRedSocial, abrirFuente, pasajeEn } from './evidencia.mjs';
import { leerImporte } from './importes.mjs';

export const ESTADOS_PROYECTO = ['anunciado', 'en_construccion', 'operativo', 'pausado', 'cancelado'];
export const CAMPOS = ['operador', 'ubicacion', 'potencia_mw', 'inversion', 'financiacion', 'estado', 'fecha_anuncio', 'operacion_prevista'];
export const ROLES = ['opera', 'construye', 'suministra_chips', 'suministra_energia', 'cliente', 'financia', 'arrienda', 'socio'];
export const ESTADOS_RELACION = ['contrato_firmado', 'acuerdo_preliminar', 'inferencia'];
const TIPOS_INVERSION = ['anuncio', 'compromiso', 'financiacion', 'gasto_ejecutado'];
const MAX_HISTORIAL = 12;

export const vacio = () => ({ valor: null, fuente: null });

export function proyectoVacio(id, nombre) {
  return { id, nombre, ...Object.fromEntries(CAMPOS.map((c) => [c, vacio()])), relacionadas: [], articulos: [] };
}

export async function cargarInfra(dir = INFRA_DIR) {
  try {
    const j = JSON.parse(await readFile(join(dir, 'proyectos.json'), 'utf8'));
    return { version: j.version ?? 1, actualizado: j.actualizado ?? '', proyectos: Array.isArray(j.proyectos) ? j.proyectos : [], ...(j._lee_esto ? { _lee_esto: j._lee_esto } : {}) };
  } catch {
    return { version: 1, actualizado: '', proyectos: [] };
  }
}

const esFecha = (s) => typeof s === 'string' && /^\d{4}(-\d{2}(-\d{2})?)?$/.test(s);

/** What is wrong with one source; [] when it is a usable one. */
export function problemasDeFuente(f, donde) {
  if (!f) return [];
  const out = [];
  if (!/^https?:\/\//.test(f.url ?? '')) out.push(`${donde}: la fuente no tiene URL.`);
  else if (esRedSocial(f.url)) out.push(`${donde}: un post no es fuente de un dato (${f.url}).`);
  if (!f.pasaje || String(f.pasaje).trim().length < 20) out.push(`${donde}: la fuente no trae el pasaje que dice el dato.`);
  if (!esFecha(f.fecha)) out.push(`${donde}: la fuente no tiene fecha (AAAA-MM-DD).`);
  if (!f.emisor) out.push(`${donde}: la fuente no dice quién la emite.`);
  return out;
}

/**
 * The tracker checked as a whole. Graves keep the office from writing the file;
 * a reader treats a problem field as unknown.
 */
export function validarInfra({ proyectos }, { entidades = [], sintetico = false } = {}) {
  const graves = [];
  const avisos = [];
  const ids = new Set();
  for (const p of proyectos ?? []) {
    const at = `«${p.nombre ?? p.id}»`;
    if (!/^[a-z0-9-]+$/.test(p.id ?? '')) graves.push(`${at}: id «${p.id}» no vale (minúsculas, números y guiones).`);
    if (ids.has(p.id)) graves.push(`${at}: id repetido.`);
    ids.add(p.id);
    if (p.sintetico && !sintetico) graves.push(`${at}: un proyecto sintético no puede estar en el fichero real.`);
    for (const c of CAMPOS) {
      const d = p[c];
      if (!d) continue;
      if (d.valor != null && !d.fuente) graves.push(`${at} · ${c}: tiene valor y no tiene fuente.`);
      for (const [i, x] of [d, ...(d.historial ?? [])].entries()) {
        const w = i ? `${at} · ${c} (historial ${i})` : `${at} · ${c}`;
        if (x.valor_en != null && (typeof x.valor_en !== 'string' || typeof x.valor !== 'string')) graves.push(`${w}: valor_en es la versión en inglés de un texto.`);
        if (x.minimo != null && x.minimo !== true) graves.push(`${w}: minimo es true («más de») o no está.`);
        for (const k of ['nota', 'nota_en']) if (x[k] != null && (typeof x[k] !== 'string' || x[k].length > 160)) graves.push(`${w}: ${k} es un texto corto (160 caracteres).`);
      }
      graves.push(...problemasDeFuente(d.fuente, `${at} · ${c}`));
      for (const [i, h] of (d.historial ?? []).entries()) graves.push(...problemasDeFuente(h.fuente, `${at} · ${c} (historial ${i + 1})`));
    }
    if (p.estado?.valor != null && !ESTADOS_PROYECTO.includes(p.estado.valor)) graves.push(`${at}: estado «${p.estado.valor}» desconocido.`);
    if (p.potencia_mw?.valor != null && !(typeof p.potencia_mw.valor === 'number' && p.potencia_mw.valor > 0)) graves.push(`${at}: la potencia es un número de MW.`);
    if (p.inversion?.valor != null) {
      if (!(typeof p.inversion.valor === 'number' && p.inversion.valor > 0)) graves.push(`${at}: la inversión es un número en unidades de su moneda.`);
      if (!/^[A-Z]{3}$/.test(p.inversion.moneda ?? '')) graves.push(`${at}: la inversión no dice su moneda.`);
      if (!TIPOS_INVERSION.includes(p.inversion.tipo)) graves.push(`${at}: la inversión no dice si es anuncio, compromiso, financiación o gasto ejecutado.`);
    }
    for (const r of p.relacionadas ?? []) {
      const rt = `${at} · ${r.nombre ?? r.entidad}`;
      if (!ROLES.includes(r.rol)) graves.push(`${rt}: papel «${r.rol}» desconocido.`);
      if (!ESTADOS_RELACION.includes(r.estado)) graves.push(`${rt}: estado «${r.estado}» desconocido.`);
      if (r.estado !== 'inferencia' && !r.fuente) graves.push(`${rt}: una relación que no es inferencia necesita fuente.`);
      graves.push(...problemasDeFuente(r.fuente, rt));
      if (r.entidad && entidades.length && !entidadDe(entidades, r.entidad)) avisos.push(`${rt}: «${r.entidad}» no está en el registro de empresas.`);
    }
  }
  return { graves, avisos };
}

const mismaFuente = (a, b) => (a?.url ?? '') === (b?.url ?? '') && (a?.fecha ?? '') === (b?.fecha ?? '');
const mismoValor = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * Sets one field from a new source. The value it replaces is kept in the
 * field's history with its own source and the day it stopped holding, so a
 * date change shows before and after with both documents.
 *
 * @returns {{ cambiado: boolean, antes: object|null, despues: object }}
 */
export function cambiarDato(proyecto, campo, { valor, fuente, extra = {} }, { now = new Date() } = {}) {
  if (!CAMPOS.includes(campo)) throw new Error(`campo desconocido: ${campo}`);
  const d = (proyecto[campo] ??= vacio());
  const antes = d.valor != null ? { valor: d.valor, fuente: d.fuente, ...calificadores(d) } : null;
  const mismo = mismoValor(d.valor, valor);
  if (mismo && Object.keys(extra).every((k) => d[k] === extra[k])) {
    // Same value: the newer document confirms it; the history does not grow.
    if (fuente && !mismaFuente(d.fuente, fuente) && (fuente.fecha ?? '') >= (d.fuente?.fecha ?? '')) d.fuente = fuente;
    return { cambiado: false, antes, despues: { valor: d.valor, fuente: d.fuente } };
  }
  if (antes) d.historial = [...(d.historial ?? []), { ...antes, hasta: fuente?.fecha || now.toISOString().slice(0, 10) }].slice(-MAX_HISTORIAL);
  // A qualifier describes the value it came with: a new value starts without
  // the old one's (an English rendering of the same text still holds).
  for (const k of CALIFICADORES) if (!(mismo && k === 'valor_en')) delete d[k];
  d.valor = valor;
  d.fuente = fuente;
  Object.assign(d, extra);
  return { cambiado: true, antes, despues: { valor, fuente, ...extra } };
}

/**
 * What qualifies a value and travels with it into the history: currency and
 * kind of an amount, «more than» (minimo), the scope note in each edition and
 * the English rendering of a text value.
 */
export const CALIFICADORES = ['moneda', 'tipo', 'minimo', 'nota', 'nota_en', 'valor_en'];
const calificadores = (d) => Object.fromEntries(CALIFICADORES.filter((k) => d[k] != null).map((k) => [k, d[k]]));

/** A fact of the fact sheet as a tracker source: issuer's document, date and passage. */
export function fuenteDeHecho(h, { now = new Date() } = {}) {
  if (!h?.fuente_url || !h.cita) return null;
  return {
    url: h.fuente_url,
    emisor: h.fuente_nombre || new URL(h.fuente_url).hostname.replace(/^www\./, ''),
    fecha: esFecha(h.fecha_dato) ? h.fecha_dato.slice(0, 10) : now.toISOString().slice(0, 10),
    pasaje: String(h.cita).slice(0, 480),
    consultado: now.toISOString().slice(0, 10),
  };
}

const normEstado = (v) => {
  const s = String(v ?? '').toLowerCase();
  if (/operat|operativ|online|in service|en servicio/.test(s)) return 'operativo';
  if (/construct|construcci|building/.test(s)) return 'en_construccion';
  if (/pause|paus|suspend/.test(s)) return 'pausado';
  if (/cancel/.test(s)) return 'cancelado';
  if (/announc|anunci|plan/.test(s)) return 'anunciado';
  return ESTADOS_PROYECTO.includes(s) ? s : null;
};

/** "1.2 GW" -> 1200; "300 MW" -> 300; null otherwise. */
export function megavatios(texto) {
  const m = /(\d[\d.,]*)\s*(gw|gigawatts?|mw|megawatts?)\b/i.exec(String(texto ?? ''));
  if (!m) return null;
  const raw = m[1];
  const n = /,\d{3}\b/.test(raw) ? Number(raw.replace(/,/g, '')) : Number(raw.replace(',', '.'));
  if (!Number.isFinite(n) || n <= 0) return null;
  return /^g/i.test(m[2]) ? Math.round(n * 1000) : n;
}

/**
 * The analysis desk's proposals for the tracker, checked by code against the
 * fact sheet: the value must be in the fact's own words, from a primary
 * document with its passage. What does not pass is dropped with a reason.
 *
 * @param {object[]} propuestas  [{ proyecto, nombre, campo, valor, moneda?, tipo?, hecho }]
 * @returns {{ validas: object[], descartadas: { propuesta, motivo }[] }}
 */
export function revisarPropuestas(propuestas, { ficha, proyectos = [], now = new Date() }) {
  const facts = new Map((ficha?.hechos ?? []).map((h) => [h.id, h]));
  const known = new Set(proyectos.map((p) => p.id));
  const validas = [];
  const descartadas = [];
  for (const p of propuestas ?? []) {
    const h = facts.get(p.hecho);
    const no = (motivo) => descartadas.push({ propuesta: p, motivo });
    if (!h) { no('el hecho no está en la ficha'); continue; }
    if (!h.primaria || esRedSocial(h.fuente_url)) { no('la fuente no es el documento del emisor'); continue; }
    const fuente = fuenteDeHecho(h, { now });
    if (!fuente) { no('el hecho no trae URL y pasaje'); continue; }
    if (!CAMPOS.includes(p.campo)) { no(`campo «${p.campo}» desconocido`); continue; }
    const id = known.has(p.proyecto) ? p.proyecto : slugDe(p.nombre || p.proyecto);
    if (!id) { no('sin proyecto'); continue; }
    const texto = `${h.cifra ?? ''} ${h.cita} ${h.afirmacion ?? ''}`;
    let valor = p.valor;
    const extra = {};
    if (p.campo === 'potencia_mw') {
      valor = megavatios(p.valor);
      if (valor == null || megavatios(texto) !== valor) { no(`«${p.valor}» no es la potencia que da el hecho`); continue; }
    } else if (p.campo === 'inversion') {
      const a = leerImporte(String(p.valor));
      const b = leerImporte(texto);
      if (!a || !b || a.moneda !== b.moneda || Math.abs(a.valor - b.valor) > 0.005 * a.valor) { no(`«${p.valor}» no es el importe del hecho`); continue; }
      valor = a.valor;
      extra.moneda = a.moneda;
      extra.tipo = TIPOS_INVERSION.includes(p.tipo) ? p.tipo : 'anuncio';
    } else if (p.campo === 'estado') {
      valor = normEstado(p.valor);
      if (!valor) { no(`estado «${p.valor}» no se entiende`); continue; }
    } else {
      valor = String(p.valor ?? '').trim();
      if (!valor) { no('valor vacío'); continue; }
      // Text fields: their key words must be in the fact.
      const words = valor.toLowerCase().split(/[^a-z0-9áéíóúñü]+/).filter((w) => w.length >= 4);
      const t = texto.toLowerCase();
      if (words.length && words.filter((w) => t.includes(w)).length < Math.ceil(words.length / 2)) { no(`«${valor}» no está en el hecho`); continue; }
    }
    validas.push({ proyecto: id, nuevo: !known.has(id), nombre: p.nombre || id, campo: p.campo, valor, extra, fuente, hecho: p.hecho, ...(p.campo === 'ubicacion' && p.pais ? { pais: p.pais } : {}) });
  }
  return { validas, descartadas };
}

export const slugDe = (s) =>
  String(s ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);

/**
 * Reopens each proposal's document and keeps only those whose passage is
 * still there: a tracker datum is confirmed by the primary document, not by
 * the model or by the fact sheet alone.
 */
export async function confirmarPropuestas(validas, { fetchText, now = new Date() } = {}) {
  const pages = new Map();
  const ok = [];
  const fuera = [];
  for (const v of validas) {
    if (!pages.has(v.fuente.url)) pages.set(v.fuente.url, await abrirFuente(v.fuente.url, { ...(fetchText ? { fetchText } : {}), now }));
    const doc = pages.get(v.fuente.url);
    if (doc.ok && pasajeEn(doc.texto, v.fuente.pasaje)) ok.push(v);
    else fuera.push({ propuesta: v, motivo: doc.ok ? 'el pasaje no está en el documento' : `el documento no abre (${doc.error})` });
  }
  return { confirmadas: ok, fuera };
}

/** Applies confirmed proposals to a copy of the tracker; returns it and what changed. */
export function aplicarPropuestas(infra, confirmadas, { now = new Date(), slug = '' } = {}) {
  const out = structuredClone(infra);
  const cambios = [];
  for (const v of confirmadas) {
    let p = out.proyectos.find((x) => x.id === v.proyecto);
    if (!p) {
      p = proyectoVacio(v.proyecto, v.nombre);
      out.proyectos.push(p);
      cambios.push({ proyecto: p.id, nombre: p.nombre, campo: '(nuevo proyecto)', antes: null, despues: null });
    }
    const r = cambiarDato(p, v.campo, { valor: v.valor, fuente: v.fuente, extra: v.extra }, { now });
    if (v.pais && v.campo === 'ubicacion') p.ubicacion.pais = v.pais;
    if (slug && !p.articulos.includes(slug)) p.articulos.push(slug);
    if (r.cambiado) cambios.push({ proyecto: p.id, nombre: p.nombre, campo: v.campo, antes: r.antes, despues: r.despues });
  }
  if (cambios.length) out.actualizado = now.toISOString().slice(0, 10);
  return { infra: out, cambios };
}

const fmt = (campo, d) => {
  if (!d || d.valor == null) return 'desconocido';
  const mas = d.minimo ? 'más de ' : '';
  const nota = d.nota ? ` (${d.nota})` : '';
  if (campo === 'potencia_mw') return `${mas}${d.valor.toLocaleString('es-ES')} MW${nota}`;
  if (campo === 'inversion') return `${mas}${d.valor.toLocaleString('es-ES')} ${d.moneda ?? ''} (${d.tipo ?? 'anuncio'})${nota}`;
  return `${d.valor}${nota}`;
};

/** The tracker changes as the PR lists them: field, before and after, each with its document. */
export function lineasDeCambios(cambios) {
  return cambios.map((c) =>
    c.campo === '(nuevo proyecto)'
      ? `- **${c.nombre}**: proyecto nuevo en el tracker.`
      : `- **${c.nombre}** · ${c.campo}: ${fmt(c.campo, c.antes)}${c.antes?.fuente ? ` ([${c.antes.fuente.emisor}, ${c.antes.fuente.fecha}](${c.antes.fuente.url}))` : ''} → **${fmt(c.campo, c.despues)}** ([${c.despues.fuente.emisor}, ${c.despues.fuente.fecha}](${c.despues.fuente.url}))`,
  );
}

const CIERRE = /^## (?:Sources|Fuentes|What We Do Not Know Yet|Lo que todavía no sabemos|Lo que aún no sabemos)\b/m;

/**
 * `[infra:id]` on its own paragraph: the tracker card in the article. It goes
 * after the analysis visual when there is one, else before the closing
 * sections; id null takes any card out (a blocked piece leaves the tracker alone).
 */
export function placeInfra(body, id) {
  let out = body.replace(/[ \t]*\[infra:[a-z0-9-]+\][ \t]*\n?/g, '');
  if (id) {
    const card = `[infra:${id}]`;
    const visual = /\[visual:[a-z0-9-]+\]/.exec(out);
    const cierre = CIERRE.exec(out);
    if (visual) out = `${out.slice(0, visual.index + visual[0].length)}\n\n${card}\n\n${out.slice(visual.index + visual[0].length)}`;
    else if (cierre) out = `${out.slice(0, cierre.index)}${card}\n\n${out.slice(cierre.index)}`;
    else out = `${out}\n\n${card}`;
  }
  return out.replace(/\n{3,}/g, '\n\n').trim();
}
