#!/usr/bin/env node
/**
 * Radar — watches the primary sources and lists what is new since the last
 * few days, minus anything the office has already looked at. Free: no model,
 * only public APIs and feeds.
 *
 *   node scripts/oficina/radar.mjs        prints today's candidates
 */

import { pathToFileURL } from 'node:url';
import { loadConfig } from './lib/config.mjs';
import { loadTrackers } from './lib/contenido.mjs';
import { SOURCES } from './lib/fuentes.mjs';
import { wasSeen } from './lib/estado.mjs';

export async function radar({ config, state, trackers, now = new Date() }) {
  const since = new Date(now.getTime() - config.radar.dias_atras * 864e5);
  const ctx = { config, trackers, since };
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
        salud[name] = { ok: true, n: found.length };
      } catch (err) {
        salud[name] = { ok: false, n: 0, nota: err.message.slice(0, 200) };
      }
    }),
  );

  const fresh = [...new Map(all.map((c) => [c.clave, c])).values()]
    .filter((c) => !state || !wasSeen(state, c.clave))
    .sort((a, b) => b.fecha.localeCompare(a.fecha))
    .slice(0, config.radar.max_candidatos);

  return { candidatos: fresh, salud, total: all.length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const config = await loadConfig();
  const trackers = await loadTrackers();
  const { candidatos, salud, total } = await radar({ config, state: null, trackers });
  console.log('Fuentes:');
  for (const [k, v] of Object.entries(salud)) console.log(`  ${k.padEnd(17)} ${v.ok === false ? 'FALLA' : v.ok ? 'ok' : '—'}  ${v.n}  ${v.nota ?? ''}`);
  console.log(`\n${candidatos.length} candidatos (de ${total}):`);
  for (const c of candidatos) console.log(`  ${c.fecha}  [${c.tipo}] ${c.fuente}: ${c.titulo}\n             ${c.url}`);
}
