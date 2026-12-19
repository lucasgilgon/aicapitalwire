#!/usr/bin/env node
/**
 * Vigía — the breaking-news watch. Every hour, between `ultima_hora.desde`
 * and `hasta` (Madrid time), it runs the Radar over the last day and a half,
 * keeps what has just appeared, and scores it with the criba. If a story
 * reaches `ultima_hora.umbral`, it hands it to the newsroom as a breaking
 * piece: the planning desk can still turn it down; if it does not, the piece
 * is researched, written, checked and opened as a pull request titled
 * «🔴 Última hora: …», assigned to Lucas, so GitHub's app rings his phone.
 * Merging it publishes it, as always.
 *
 * Free until a story fires: the Radar costs nothing (X has its own cap). At
 * most `max_al_dia` pieces a day, and a few more planning calls than that,
 * inside the same monthly cap as everything else.
 *
 *   node scripts/oficina/vigia.mjs          one watch
 *   node scripts/oficina/vigia.mjs --seco   writes the piece to oficina-salida/, opens nothing
 */

import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { isOn, loadConfig } from './lib/config.mjs';
import { openState, record } from './lib/estado.mjs';
import { github } from './lib/github.mjs';
import { loadTrackers } from './lib/contenido.mjs';
import { radar } from './radar.mjs';
import { tirada, vigiaHoy } from './tirada.mjs';
import { renderDashboard, runUrl } from './direccion.mjs';
import { LABEL } from './publicacion.mjs';
import { esProgramada, reciente, VENTANAS } from './lib/reloj.mjs';

/** How long a timed item stays "just in", and how long the Vigía remembers what it has looked at. */
const FRESH_HOURS = 4;
const MEMORY_HOURS = 72;

export const madridHour = (now = new Date()) =>
  Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', hour: '2-digit', hourCycle: 'h23' }).format(now));
export const madridDay = (now = new Date()) => now.toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' });

/** Just in: published in the last few hours, or dated today when the source gives only a day. */
export function isFresh(c, now = new Date()) {
  if (c.t) return now.getTime() - Date.parse(c.t) <= FRESH_HOURS * 3600e3;
  return c.fecha === madridDay(now);
}

/**
 * The story to write about now, if any: the best-scored fresh candidate over
 * the threshold whose story the Vigía has not already looked at. Returns the
 * candidate the piece starts from — a document rather than a post when the
 * story has one — and the others that tell the same story.
 */
export function pickBreaking(cribados, { umbral, vistos = {}, now = new Date() }) {
  const byKey = new Map(cribados.map((c) => [c.clave, c]));
  for (const c of cribados) {
    if (c.puntos < umbral) break;
    if (!isFresh(c, now)) continue;
    const story = (c.grupo.length ? c.grupo : [c.clave]).map((k) => byKey.get(k)).filter(Boolean);
    if (story.some((s) => vistos[s.clave])) continue;
    // Start from the primary document when the story has one; posts point at it.
    const lead = story.find((s) => !s.social) ?? c;
    return { lead, story: [lead, ...story.filter((s) => s !== lead)] };
  }
  return null;
}

/** Forgets what it looked at more than three days ago, so the board stays small. */
export function rememberSeen(state, claves, now = new Date()) {
  state.vigia ??= {};
  const cutoff = now.getTime() - MEMORY_HOURS * 3600e3;
  const kept = Object.entries(state.vigia.vistos ?? {}).filter(([, t]) => Date.parse(t) >= cutoff);
  state.vigia.vistos = Object.fromEntries([...kept, ...claves.map((k) => [k, now.toISOString()])]);
}

export async function vigia({ seco = false, now = new Date(), programada = false } = {}) {
  const config = await loadConfig();
  const u = config.ultima_hora;
  const hour = madridHour(now);
  const off = config.pausa
    ? 'la oficina está en pausa'
    : !isOn(config, 'vigia') || !u.activo
      ? 'el Vigía está apagado'
      : hour < u.desde || hour >= u.hasta
        ? `son las ${hour} en Madrid, fuera de su horario (${u.desde}–${u.hasta})`
        : null;
  if (off) {
    console.log(`Vigía: nada, ${off}.`);
    return { ok: true, stop: off };
  }

  const gh = github();
  const dry = seco || !gh;
  const store = await openState(gh, { assignee: config.revisor });
  const { state } = store;
  // The other clock already looked this hour: nothing to do, and nothing written to the board.
  if (programada && reciente(state.vigia?.ultima?.t, VENTANAS.vigia, now)) {
    const msg = `ya miró a las ${state.vigia.ultima.t.slice(11, 16)} UTC`;
    console.log(`Vigía: nada, ${msg}.`);
    return { ok: true, stop: msg };
  }
  const hoy = vigiaHoy(state, now);
  let story = null;
  let note = '';

  try {
    const trackers = await loadTrackers();
    // Thirty hours: today's and yesterday's BOE, and every post since the last watch.
    const found = await radar({ config, state, trackers, now, horas: 30, todos: true });
    state.salud = found.salud;
    state.vigia.ultima = { t: now.toISOString(), candidatos: found.candidatos.length };

    const best = found.candidatos.find((c) => isFresh(c, now));
    state.vigia.ultima.mejor = best ? { puntos: best.puntos, titulo: best.titulo.slice(0, 140), motivo: best.motivo } : null;

    const pick = pickBreaking(found.candidatos, { umbral: u.umbral, vistos: state.vigia.vistos, now });
    const what = pick ? `«${pick.lead.titulo.slice(0, 120)}» (${pick.lead.puntos} puntos)` : '';
    if (!pick) {
      note = best ? `lo más alto ahora puntúa ${best.puntos} de ${u.umbral}: «${best.titulo.slice(0, 100)}»` : 'nada nuevo en las últimas horas';
    } else if (hoy.piezas >= u.max_al_dia) {
      note = `${what} llegaría, pero ya van ${hoy.piezas} piezas de última hora hoy (máximo ${u.max_al_dia})`;
    } else if (hoy.intentos >= u.max_al_dia + 3) {
      note = `${what} llegaría, pero hoy ya se han estudiado ${hoy.intentos} historias de última hora`;
    } else if (!process.env.ANTHROPIC_API_KEY) {
      note = `${what} llegaría, pero falta el secreto ANTHROPIC_API_KEY`;
    } else {
      story = pick;
      rememberSeen(state, story.story.map((s) => s.clave), now);
      record(state, {
        dep: 'vigia',
        tipo: 'ok',
        msg: `Posible última hora (${story.lead.puntos} puntos: ${story.lead.motivo}): «${story.lead.titulo.slice(0, 160)}». Pasa a Planificación.`,
      });
    }
    if (!story) rememberSeen(state, [], now);
  } finally {
    // The X cursor and its spend change every watch: they must be saved even when nothing fires.
    const pendientes = gh ? await gh.porRevisar(LABEL).catch(() => null) : null;
    await store.save(renderDashboard(state, config, { pendientes, ejecucionUrl: runUrl(), now: new Date() }));
  }

  if (!story) {
    console.log(`Vigía: nada que escribir; ${note}.`);
    return { ok: true, stop: note };
  }
  console.log(`Vigía: «${story.lead.titulo}» (${story.lead.puntos} puntos). A la redacción.`);
  return tirada({ seco: dry, urgente: { candidatos: story.story } });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values } = parseArgs({ options: { seco: { type: 'boolean', default: false } } });
  const result = await vigia({ seco: values.seco || process.env.OFICINA_SECO === 'true', programada: esProgramada() });
  if (!result.ok) process.exitCode = 1;
}
