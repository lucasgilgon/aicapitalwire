#!/usr/bin/env node
/**
 * Radar — watches the primary sources and the social radar and lists what is
 * new since the last few days, minus anything the office has already looked
 * at, best first by the criba's score (lib/criba.mjs). Free: no model, only
 * public APIs and feeds; X, the one paid source, has its own cap
 * (lib/social.mjs).
 *
 *   node scripts/oficina/radar.mjs        prints today's candidates
 */

import { pathToFileURL } from 'node:url';
import { loadConfig } from './lib/config.mjs';
import { loadTrackers } from './lib/contenido.mjs';
import { SOURCES } from './lib/fuentes.mjs';
import { wasSeen } from './lib/estado.mjs';
import { cribar, paraPlanificar } from './lib/criba.mjs';

/**
 * @param {object} o
 * @param {number} [o.horas]  look back this many hours instead of radar.dias_atras (the Vigía)
 */
export async function radar({ config, state, trackers, now = new Date(), horas, todos = false }) {
  const since = new Date(now.getTime() - (horas ? horas * 3600e3 : config.radar.dias_atras * 864e5));
  const ctx = { config, state, trackers, since, now };
  const salud = {};
  const all = [];

  await Promise.all(
    Object.entries(SOURCES).map(async ([name, fetchSource]) => {
      if (!config.radar.fuentes[name]) {
        salud[name] = { ok: null, n: 0, nota: 'apagada' };
        return;
      }
      try {
        const found = await fetchSource(ctx);
        all.push(...found);
        salud[name] = { ok: true, n: found.length, ...(found.nota ? { nota: found.nota.slice(0, 200) } : {}) };
      } catch (err) {
        // Switched off on purpose (no key, cap reached) is a state, not a failure.
        salud[name] = { ok: err.apagada ? null : false, n: 0, nota: err.message.slice(0, 200) };
      }
    }),
  );

  const unseen = [...new Map(all.map((c) => [c.clave, c])).values()].filter((c) => !state || !wasSeen(state, c.clave));
  const cribados = cribar(unseen);
  const fresh = (todos ? cribados : paraPlanificar(cribados, { minimoSocial: config.radar.social_minimo ?? 5 })).slice(
    0,
    todos ? Infinity : config.radar.max_candidatos,
  );

  return { candidatos: fresh, salud, total: all.length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const config = await loadConfig();
  const trackers = await loadTrackers();
  const { candidatos, salud, total } = await radar({ config, state: null, trackers });
  console.log('Fuentes:');
  for (const [k, v] of Object.entries(salud)) console.log(`  ${k.padEnd(17)} ${v.ok === false ? 'FALLA' : v.ok ? 'ok' : '—'}  ${v.n}  ${v.nota ?? ''}`);
  console.log(`\n${candidatos.length} candidatos (de ${total}):`);
  for (const c of candidatos) {
    console.log(`  ${String(c.puntos).padStart(4)}  ${c.fecha}  [${c.edicion}] ${c.fuente}: ${c.titulo}\n                    ${c.motivo} · ${c.url}`);
  }
}
