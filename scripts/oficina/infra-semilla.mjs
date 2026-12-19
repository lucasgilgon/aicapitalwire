#!/usr/bin/env node
/**
 * Puts projects into the AI-infrastructure tracker from a list of documents,
 * keeping only what the documents themselves say.
 *
 *   node scripts/oficina/infra-semilla.mjs scripts/oficina/semillas/infra-2026-12.json [--seco]
 *
 * The list (see the file above) gives, per project, each datum with the
 * issuer's document and the passage that states it. For every document the
 * script opens it (PDFs through pdftotext), and a datum enters only when
 *   - its passage is in the document,
 *   - a power or an amount is the figure the passage gives (and «more than»
 *     in the passage is «más de» in the datum),
 *   - a date's year is in the passage or is the document's own date,
 * and the result passes validarInfra. Data for one field go in in date order:
 * the newest is the value, the older ones its history, each with its
 * document. What does not pass is listed with the reason and left out: an
 * unknown stays unknown. --seco prints the result without writing.
 *
 * Documents are data: they are only searched for words. Set OFICINA_UA to
 * open them with another User-Agent than the office's.
 */

import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { USER_AGENT } from './lib/fuentes.mjs';
import { abrirFuente, pasajeEn, esRedSocial } from './lib/evidencia.mjs';
import { cargarInfra, cambiarDato, proyectoVacio, validarInfra, megavatios, CAMPOS, CALIFICADORES, ROLES, ESTADOS_RELACION } from './lib/infra.mjs';
import { cargarEntidades, INFRA_DIR } from './lib/entidades.mjs';
import { leerImporte } from './lib/importes.mjs';

const MAS = /(more than|over|exceeding|in excess of|at least|más de|superior a)\s*$/i;

/** Every amount in a text, each with whether «more than» goes before it. */
export function importesEn(texto) {
  const out = [];
  let rest = String(texto ?? '');
  let before = '';
  for (let i = 0; i < 20; i++) {
    const a = leerImporte(rest);
    if (!a) break;
    const at = rest.indexOf(a.texto);
    out.push({ ...a, minimo: MAS.test((before + rest.slice(0, at)).slice(-24)) });
    before = rest.slice(0, at + a.texto.length);
    rest = rest.slice(at + a.texto.length);
  }
  return out;
}

/** Every power figure in a text, in MW, each with whether «more than» goes before it. */
export function potenciasEn(texto) {
  const out = [];
  const re = /(\d[\d.,]*)\s*(gw|gigawatts?|mw|megawatts?)\b/gi;
  for (const m of String(texto ?? '').matchAll(re)) {
    out.push({ mw: megavatios(m[0]), minimo: MAS.test(String(texto).slice(Math.max(0, m.index - 24), m.index)) });
  }
  return out;
}

/** Why one datum of the list cannot enter, or '' when it can (the document is checked apart). */
export function problemaDeDato(d) {
  const p = d.fuente?.pasaje ?? '';
  if (!CAMPOS.includes(d.campo)) return `campo «${d.campo}» desconocido`;
  if (!/^https?:\/\//.test(d.fuente?.url ?? '') || esRedSocial(d.fuente.url)) return 'la fuente no es un documento del emisor';
  if (d.campo === 'potencia_mw') {
    const hit = potenciasEn(p).find((x) => x.mw === d.valor);
    if (!hit) return `${d.valor} MW no es una potencia que dé el pasaje`;
    if (hit.minimo !== Boolean(d.minimo)) return hit.minimo ? 'el pasaje dice «más de» y el dato no' : 'el dato dice «más de» y el pasaje no';
  }
  if (d.campo === 'inversion') {
    const hit = importesEn(p).find((x) => x.moneda === d.moneda && Math.abs(x.valor - d.valor) <= 0.005 * d.valor);
    if (!hit) return `${d.valor} ${d.moneda} no es un importe que dé el pasaje`;
    if (hit.minimo !== Boolean(d.minimo)) return hit.minimo ? 'el pasaje dice «más de» y el dato no' : 'el dato dice «más de» y el pasaje no';
  }
  if (d.campo === 'fecha_anuncio' || d.campo === 'operacion_prevista') {
    const y = String(d.valor).slice(0, 4);
    if (!/^\d{4}/.test(y)) return 'la fecha no es AAAA, AAAA-MM o AAAA-MM-DD';
    if (!p.includes(y) && d.valor !== d.fuente.fecha) return `el año ${y} no está en el pasaje ni es la fecha del documento`;
  }
  return '';
}

async function abrir(url) {
  const ua = process.env.OFICINA_UA || USER_AGENT;
  return abrirFuente(url, {
    fetchText: async (u) => {
      const res = await fetch(u, { headers: { 'User-Agent': ua }, signal: AbortSignal.timeout(30000) });
      if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
      if (!/pdf/i.test(res.headers.get('content-type') ?? '') && !/\.pdf(?:$|\?)/i.test(u)) return res.text();
      const dir = await mkdtemp(join(tmpdir(), 'semilla-'));
      try {
        const f = join(dir, 'doc.pdf');
        await writeFile(f, Buffer.from(await res.arrayBuffer()));
        return execFileSync('pdftotext', ['-layout', f, '-'], { encoding: 'utf8', maxBuffer: 64e6 });
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
  });
}

/**
 * The tracker with the list applied. `abrirDoc(url)` returns abrirFuente's
 * result (tests pass their own); nothing is written here.
 */
export async function sembrar(infra, lista, { entidades = [], abrirDoc = abrir, now = new Date() } = {}) {
  const out = structuredClone(infra);
  const docs = new Map();
  const fuera = [];
  const dentro = [];
  const hoy = now.toISOString().slice(0, 10);
  const confirmar = async (fuente) => {
    if (!docs.has(fuente.url)) docs.set(fuente.url, await abrirDoc(fuente.url));
    const doc = docs.get(fuente.url);
    if (!doc.ok) return `el documento no abre (${doc.error})`;
    if (!pasajeEn(doc.texto, fuente.pasaje)) return 'el pasaje no está en el documento';
    return '';
  };
  for (const sp of lista.proyectos ?? []) {
    let p = out.proyectos.find((x) => x.id === sp.id);
    if (!p) {
      p = proyectoVacio(sp.id, sp.nombre);
      out.proyectos.push(p);
    }
    const datos = (sp.datos ?? []).map((d, i) => ({ ...d, i })).sort((a, b) => (a.fuente?.fecha ?? '').localeCompare(b.fuente?.fecha ?? '') || a.i - b.i);
    for (const d of datos) {
      const at = `${sp.id} · ${d.campo} = ${d.valor}`;
      const motivo = problemaDeDato(d) || (await confirmar(d.fuente));
      if (motivo) { fuera.push({ dato: at, motivo }); continue; }
      const extra = Object.fromEntries(CALIFICADORES.filter((k) => d[k] != null).map((k) => [k, d[k]]));
      cambiarDato(p, d.campo, { valor: d.valor, fuente: { ...d.fuente, consultado: hoy }, extra }, { now });
      if (d.campo === 'ubicacion' && d.pais) p.ubicacion.pais = d.pais;
      dentro.push(at);
    }
    for (const r of sp.relacionadas ?? []) {
      const at = `${sp.id} · ${r.nombre} (${r.rol})`;
      const motivo = !ROLES.includes(r.rol) ? `papel «${r.rol}» desconocido`
        : !ESTADOS_RELACION.includes(r.estado) ? `estado «${r.estado}» desconocido`
        : await confirmar(r.fuente);
      if (motivo) { fuera.push({ dato: at, motivo }); continue; }
      p.relacionadas = p.relacionadas.filter((x) => !((x.entidad ?? x.nombre) === (r.entidad ?? r.nombre) && x.rol === r.rol));
      p.relacionadas.push({ entidad: r.entidad ?? null, nombre: r.nombre, rol: r.rol, estado: r.estado, fecha: r.fecha ?? r.fuente.fecha, fuente: { ...r.fuente, consultado: hoy }, ...(r.nota ? { nota: r.nota } : {}), ...(r.nota_en ? { nota_en: r.nota_en } : {}) });
      dentro.push(at);
    }
  }
  // A project nothing could be confirmed for does not enter.
  out.proyectos = out.proyectos.filter((p) => CAMPOS.some((c) => p[c]?.valor != null) || p.relacionadas.length);
  const { graves, avisos } = validarInfra(out, { entidades });
  if (dentro.length) out.actualizado = now.toISOString().slice(0, 10);
  return { infra: out, dentro, fuera, graves, avisos, documentos: [...docs.values()].map((d) => ({ url: d.url, ok: d.ok, error: d.error })) };
}

async function main() {
  const [file, ...flags] = process.argv.slice(2);
  if (!file) throw new Error('uso: node scripts/oficina/infra-semilla.mjs <lista.json> [--seco]');
  const lista = JSON.parse(await readFile(file, 'utf8'));
  const infra = await cargarInfra();
  const entidades = await cargarEntidades();
  const r = await sembrar(infra, lista, { entidades });
  for (const d of r.documentos) console.log(`${d.ok ? 'abre   ' : 'NO ABRE'} ${d.url}${d.ok ? '' : ` (${d.error})`}`);
  console.log(`\n${r.dentro.length} datos confirmados; ${r.fuera.length} fuera.`);
  for (const f of r.fuera) console.log(`  fuera: ${f.dato}: ${f.motivo}`);
  for (const a of r.avisos) console.log(`  aviso: ${a}`);
  if (r.graves.length) {
    for (const g of r.graves) console.log(`  GRAVE: ${g}`);
    process.exitCode = 1;
    return;
  }
  if (flags.includes('--seco')) {
    console.log('\nEn seco: no se escribe nada.');
    return;
  }
  const { _lee_esto } = JSON.parse(await readFile(join(INFRA_DIR, 'proyectos.json'), 'utf8').catch(() => '{}'));
  await writeFile(join(INFRA_DIR, 'proyectos.json'), `${JSON.stringify({ version: 1, actualizado: r.infra.actualizado, ...(_lee_esto ? { _lee_esto } : {}), proyectos: r.infra.proyectos }, null, 2)}\n`);
  console.log(`\nEscrito content/infra/proyectos.json: ${r.infra.proyectos.length} proyectos.`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
