#!/usr/bin/env node
/**
 * Dirección — the board and the weekly report.
 *
 * `renderDashboard` draws the pinned issue every run of every workflow
 * rewrites: the mode of each department, the spend against the cap, what is
 * waiting for Lucas, the health of each source and the latest movements. It
 * only shows what the office recorded; where there is nothing, it says so.
 *
 * Run on its own (Mondays) it also writes the weekly report as a comment on
 * the board: what was proposed, published, discarded and blocked, what it
 * cost, and — if Search Console is connected — how the office's articles do
 * in search against the rest of the site.
 *
 *   node scripts/oficina/direccion.mjs           weekly report
 */

import { existsSync } from 'node:fs';
import { appendFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DEPARTMENT_NAMES, DEPARTMENTS, isOn, loadConfig } from './lib/config.mjs';
import { ESTADOS, guardia, sincronizarHistorias } from './lib/historias.mjs';
import { ESTADOS_FUENTE } from './lib/dedupe.mjs';
import { openState, record, spentThisMonth } from './lib/estado.mjs';
import { github } from './lib/github.mjs';
import { ARTICLES_DIR, ARTICULOS_DIR, articleUrl, destinoDe, loadAllArticles, SITE_URL } from './lib/contenido.mjs';
import { LABEL, LABEL_AUTO, LABEL_BLOCKED, LABEL_ES, LABEL_URGENT, cleanStreak } from './publicacion.mjs';
import { xAllowance } from './lib/social.mjs';
import { estadoRedes } from './lib/redes.mjs';
import { techoDeRitmo } from './lib/xcupo.mjs';
import { claveArticulo, deUrl, googleToken, gscQuery, lectoresLine, ventana } from './lib/lectores.mjs';
import { esProgramada, reciente, VENTANAS } from './lib/reloj.mjs';

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const MONTHS_LONG = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

export const shortTime = (iso) => {
  const d = new Date(iso);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
};

const EVENT_ICON = { ok: '✅', nada: '·', bloqueado: '⛔', error: '❌', parado: '⏸️', aviso: '⚠️' };

/** What each department is doing, from the switches and its last recorded event. */
export function departmentMode(config, dep, last) {
  if (config.pausa) return '⏸️ en pausa';
  if (!config.departamentos[dep]) return '⚪ apagado';
  if (last?.tipo === 'error') return '🟠 te necesita';
  if (last?.tipo === 'parado') return '🟠 parado';
  if (!last) return '🟢 encendido';
  return '🟢 trabaja solo';
}

/** X is paid apart from Claude, with its own cap: one line, only once it is in use. */
export function xSpendLine(state, config, now = new Date()) {
  const cfg = config.radar?.x;
  if (!cfg || !config.radar.fuentes?.x) return [];
  if (!state.x) {
    return [`**X:** apagado hasta que exista el secreto \`X_BEARER_TOKEN\` (tope ${cfg.tope_mensual_usd} $ al mes, aparte de Claude).`, ''];
  }
  const a = xAllowance(state, cfg, now);
  const aviso = state.x.aviso?.texto ? ` ⚠️ **${state.x.aviso.texto}.**` : '';
  return [
    `**X (aparte de Claude):** ${a.mes.toFixed(2)} $ de ${a.tope} $ este mes · hoy ${a.hoy.toFixed(2)} $, quedan ${a.quedaHoy.toFixed(2)} $ para hoy. La cifra buena está en la consola de desarrollador de X.${aviso}`,
    '',
  ];
}

/** Where Distribución can post, and whether it waits for Lucas: what the last distribution saw, or the config alone before it. */
export function redesLine(state, config) {
  if (!config.distribucion?.redes) return [];
  const estado = state.redes?.estado ?? estadoRedes(config, null);
  const conX = Boolean(config.distribucion.redes.x?.activo);
  const parts = estado.map((e) => `${e.edicion === 'es' ? 'español' : 'inglés'}: Bluesky ${e.bluesky}, Telegram ${e.telegram}${conX && e.x ? `, X ${e.x}` : ''}`);
  const resto = conX ? 'LinkedIn lo publicas tú' : 'X y LinkedIn los publicas tú';
  const xc = config.distribucion.redes.x;
  const gastoX = conX
    ? ` **X, publicar:** ${(state.redes?.x_gasto?.[new Date().toISOString().slice(0, 7)] ?? 0).toFixed(2)} $ de ${xc.max_usd_al_mes ?? 10} $ este mes, hasta ${xc.max_hilos_al_dia ?? 4} hilos al día${xc.ritmo?.activo ? `; al ritmo del mes, los posts con enlace llegan hoy hasta ${techoDeRitmo(xc).toFixed(2)} $` : ''} (la cifra buena está en la consola de X).`
    : '';
  const manual = (config.distribucion.redes.envio ?? 'manual') !== 'automatico';
  return manual
    ? [`**Redes (se envían cuando pones la etiqueta oficina:enviar en su issue «Para redes»):** ${parts.join(' · ')}. ${resto} desde el mismo issue.${gastoX}`, '']
    : [`**Redes que publica sola:** ${parts.join(' · ')}. ${conX ? 'LinkedIn va' : 'X y LinkedIn van'} en el issue «Para redes».${gastoX}`, ''];
}

/** The breaking-news watch: when it last looked and what scored highest. */
export function vigiaLine(state, config) {
  const v = state.vigia;
  const u = config.ultima_hora;
  if (!u?.activo || !config.departamentos?.vigia) return [];
  if (!v?.ultima) return [`**Vigía de última hora:** encendido (cada hora de ${u.desde} a ${u.hasta}, hora de Madrid); aún no ha mirado.`, ''];
  const hoy = v.hoy ? ` · hoy ${v.hoy.piezas} de ${u.max_al_dia} piezas` : '';
  const best = v.ultima.mejor
    ? ` Lo más alto ahora: ${v.ultima.mejor.puntos} de ${u.umbral} puntos, «${v.ultima.mejor.titulo.replace(/\|/g, '/')}».`
    : ' Nada reciente.';
  return [`**Vigía de última hora:** miró ${shortTime(v.ultima.t)} UTC${hoy}.${best}`, ''];
}

/**
 * @param {object} state
 * @param {object} config
 * @param {object} extra  { pendientes: [{number,title,html_url,created_at,labels}], ejecucionUrl, now }
 */
const GUARDIA_ICON = { saldo: '💳', bloqueada: '⛔', revisar: '📝', redes: '📣', fallo: '❌', fuente: '🔎', seguimiento: '🗓️', gasto: '💶' };

/** What needs Lucas first (the Editor de guardia), then the stories in flight, each with its state and next step. */
export function atencionLines(state) {
  const out = [];
  const g = state.guardia ?? [];
  out.push('## Lo que necesita tu decisión', '');
  if (!g.length) out.push('Nada ahora mismo.');
  for (const x of g) out.push(`- ${GUARDIA_ICON[x.tipo] ?? '•'} ${x.enlace ? `[${x.que}](${x.enlace})` : x.que}${x.porque ? ` — ${x.porque}` : ''}`);
  const hs = (state.historias ?? []).filter((x) => !x.seco).slice(-8).reverse();
  if (hs.length) {
    out.push('', '## Historias', '', '| Historia | Estado | Siguiente paso |', '| --- | --- | --- |');
    for (const x of hs) {
      const titulo = x.titulo.replace(/\|/g, '/').slice(0, 90);
      out.push(`| ${(x.articulo || x.url) ? `[${titulo}](${x.articulo || x.url})` : titulo}${x.edicion === 'es' ? ' · 🇪🇸' : ''} | ${ESTADOS[x.estado] ?? x.estado}${x.motivo ? `: ${x.motivo.replace(/\|/g, '/').slice(0, 120)}` : ''} | ${(x.siguiente || '—').replace(/\|/g, '/')} |`);
    }
  }
  out.push('');
  return out;
}

export function renderDashboard(state, config, { pendientes = null, ejecucionUrl = '', now = new Date() } = {}) {
  const spent = spentThisMonth(state, now);
  const cap = config.gasto.tope_mensual_usd;
  // Whoever redraws the board with the open PRs in hand also refreshes what needs Lucas
  // (the state is saved right after, with the board).
  if (pendientes !== null) {
    // What Lucas did with what was waiting: published (the article is on main) or closed.
    sincronizarHistorias(state, {
      pendientes,
      publicado: (slug, edicion) => existsSync(join(edicion === 'es' ? ARTICULOS_DIR : ARTICLES_DIR, `${slug}.md`)),
      url: articleUrl,
      movida: (slug, edicion) => destinoDe(slug, edicion),
    });
    state.guardia = guardia(state, { pendientes, spent, cap, now });
  }
  const calls = state.gasto[now.toISOString().slice(0, 7)]?.llamadas ?? 0;
  const estimado = state.gasto[now.toISOString().slice(0, 7)]?.estimado ?? 0;
  const keyMissing = state.ultima?.sin_clave === true;

  let status = '🟢 Trabajando';
  if (config.pausa) status = '⏸️ En pausa (`pausa: true` en oficina/config.json)';
  else if (cap <= 0) status = '💤 Tope mensual a 0 $: la oficina mira las fuentes pero no escribe. Súbelo en oficina/config.json.';
  else if (keyMissing) status = '🔌 Falta el secreto ANTHROPIC_API_KEY: la oficina mira las fuentes pero no escribe.';
  else if (state.sin_saldo) status = `💳 La cuenta de Anthropic está sin saldo desde el ${shortTime(state.sin_saldo.desde)} UTC: la oficina mira las fuentes pero no escribe. Recárgala en platform.claude.com → Settings → Billing.`;

  const lastBy = {};
  for (const e of state.eventos) lastBy[e.dep] = e;

  const lines = [
    '# Oficina editorial — tablero',
    '',
    `_Actualizado ${shortTime(now.toISOString())} UTC${ejecucionUrl ? ` · [última ejecución](${ejecucionUrl})` : ''}. Lo reescribe la oficina en cada tirada: no lo edites (debajo va su memoria)._`,
    '',
    `**Estado:** ${status}`,
    '',
    `**Gasto de ${MONTHS_LONG[now.getUTCMonth()]}:** ${spent.toFixed(2)} $ de ${cap} $${cap > 0 ? ` (${Math.round((spent / cap) * 100)} %)` : ''} · ${calls} respuestas de Claude. Calculado con el uso que devuelve la API${estimado > 0 ? `; ${estimado.toFixed(2)} $ son estimación (llamadas que fallaron sin devolverlo)` : ''}. La factura está en la consola de Anthropic.`,
    '',
    ...xSpendLine(state, config, now),
    ...vigiaLine(state, config),
    ...redesLine(state, config),
    ...lectoresLine(state),
    ...atencionLines(state),
    '## Departamentos',
    '',
    '| Departamento | Modo | Último trabajo |',
    '| --- | --- | --- |',
    ...DEPARTMENTS.map((d) => {
      const last = lastBy[d];
      return `| ${DEPARTMENT_NAMES[d]} | ${departmentMode(config, d, last)} | ${last ? `${shortTime(last.t)} · ${EVENT_ICON[last.tipo] ?? ''} ${last.msg.replace(/\|/g, '/').slice(0, 160)}` : 'sin datos todavía'} |`;
    }),
    '',
    '## Esperando tu revisión',
    '',
  ];

  if (pendientes === null) lines.push('_Sin datos (ejecución local)._');
  else if (!pendientes.length) lines.push('Nada. Cuando la oficina tenga un artículo, aparece aquí como pull request.');
  else {
    for (const p of pendientes) {
      const tags = p.labels.map((l) => l.name);
      const days = Math.floor((now - new Date(p.created_at)) / 864e5);
      const icon = tags.includes(LABEL_BLOCKED) ? '⛔' : tags.includes(LABEL_URGENT) ? '🔴' : '📝';
      lines.push(
        `- ${icon} [#${p.number} ${p.title.replace(/^⛔ \[bloqueado\] /, '')}](${p.html_url})${tags.includes(LABEL_ES) ? ' · 🇪🇸' : ''} · ${days === 0 ? 'hoy' : `hace ${days} d`}${p.head ? '' : ' · GitHub no dejó abrir el PR: ábrelo desde la incidencia (un clic)'}`,
      );
    }
  }

  const salud = state.salud ?? {};
  lines.push('', '## Fuentes del Radar', '');
  if (!Object.keys(salud).length) lines.push('_Sin datos todavía._');
  else {
    lines.push('| Fuente | Estado | Leídos (nuevos) | Última lectura válida |', '| --- | --- | --- | --- |');
    for (const [k, v] of Object.entries(salud)) {
      // Boards written before the four states read from `ok`.
      const estado = v.estado ?? (v.ok === false ? 'fallo' : v.ok ? 'sin_novedades' : 'desactivada');
      const icon = { con_novedades: '🟢', sin_novedades: '✅', fallo: '❌', desactivada: '⚪' }[estado];
      const nota = estado === 'fallo' || estado === 'desactivada' ? ` ${(v.nota ?? '').replace(/\|/g, '/')}` : '';
      lines.push(`| ${k} | ${icon} ${ESTADOS_FUENTE[estado]}${nota} | ${v.n}${v.nuevos != null ? ` (${v.nuevos})` : ''} | ${v.ultima_valida ? shortTime(v.ultima_valida) : '—'} |`);
    }
  }

  const m = state.mantenimiento;
  if (m) {
    lines.push('', '## Mantenimiento', '', `_Última revisión ${shortTime(m.t)}._`, '');
    if (m.obsoletos?.length) {
      lines.push('Artículos cuyos datos se han movido desde que se escribieron:', '');
      for (const o of m.obsoletos.slice(0, 8)) lines.push(`- [${o.titulo}](${SITE_URL}/${o.slug}/): ${o.motivo}`);
    } else lines.push('Ningún artículo con datos desfasados por encima del umbral.');
    if (m.enlaces_rotos?.length) {
      lines.push('', 'Enlaces que ya no existen (404/410) — se arreglan a mano:', '');
      for (const e of m.enlaces_rotos.slice(0, 15)) lines.push(`- \`${e.slug}\` → ${e.url} (${e.status})`);
    }
  }

  if (state.metricas) {
    const g = state.metricas;
    lines.push('', '## Búsqueda (Search Console, últimos 28 días)', '', `_A ${g.hasta}._`, '');
    lines.push(
      '| | Artículos | Clics | Impresiones | Clics por artículo |',
      '| --- | --- | --- | --- | --- |',
      `| De la oficina | ${g.oficina.n} | ${g.oficina.clics} | ${g.oficina.impresiones} | ${g.oficina.n ? (g.oficina.clics / g.oficina.n).toFixed(1) : '—'} |`,
      `| El resto | ${g.resto.n} | ${g.resto.clics} | ${g.resto.impresiones} | ${g.resto.n ? (g.resto.clics / g.resto.n).toFixed(1) : '—'} |`,
    );
  }

  lines.push('', '## Últimos movimientos', '');
  const recent = state.eventos.slice(-15).reverse();
  if (!recent.length) lines.push('_Sin datos todavía._');
  for (const e of recent) {
    lines.push(
      `- ${shortTime(e.t)} · ${DEPARTMENT_NAMES[e.dep] ?? e.dep} · ${EVENT_ICON[e.tipo] ?? ''} ${e.msg}${e.pr ? ` ([#${e.pr}](${e.url ?? '#'}))` : ''}${e.usd ? ` · ${e.usd.toFixed(2)} $` : ''}`,
    );
  }

  lines.push(
    '',
    '---',
    '',
    '<sub>Cómo se maneja: interruptores en `oficina/config.json` (se edita desde el móvil con el lápiz de GitHub). Explicación completa en `OFICINA.md`. Publicar = fusionar el PR del artículo.</sub>',
  );
  return lines.join('\n');
}

/** Markdown for the Actions run page. */
export async function stepSummary(markdown) {
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, `${markdown}\n`);
}

export const runUrl = () =>
  process.env.GITHUB_RUN_ID
    ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`
    : '';

// --- Search Console (optional) ---------------------------------------------

export async function searchMetrics({ articles, env = process.env, now = new Date(), fetchFn = fetch }) {
  if (!env.GSC_SERVICE_ACCOUNT_JSON || !env.GSC_SITE) return null;
  const token = await googleToken(env.GSC_SERVICE_ACCOUNT_JSON, fetchFn);
  const win = ventana(now);
  const rows = await gscQuery({ token, site: env.GSC_SITE, fetchFn, body: { ...win, dimensions: ['page'], rowLimit: 1000 } });
  const bySlug = new Map();
  for (const r of rows) {
    const { slug, edicion } = deUrl(r.keys[0]);
    const key = claveArticulo(slug, edicion);
    const e = bySlug.get(key) ?? { clics: 0, impresiones: 0 };
    e.clics += r.clicks;
    e.impresiones += r.impressions;
    bySlug.set(key, e);
  }
  const sum = (list) =>
    list.reduce(
      (acc, a) => {
        const e = bySlug.get(claveArticulo(a.slug, a.edicion));
        return { n: acc.n + 1, clics: acc.clics + (e?.clics ?? 0), impresiones: acc.impresiones + (e?.impresiones ?? 0) };
      },
      { n: 0, clics: 0, impresiones: 0 },
    );
  const live = articles.filter((a) => !a.draft);
  return {
    hasta: win.endDate,
    oficina: sum(live.filter((a) => a.oficina)),
    resto: sum(live.filter((a) => !a.oficina)),
  };
}

// --- Weekly report ------------------------------------------------------------

export function weeklyReport({ state, closed, pendientes, streak, config, now = new Date() }) {
  const since = now.getTime() - 7 * 864e5;
  const week = closed.filter((p) => Date.parse(p.closed_at) >= since);
  const merged = week.filter((p) => p.merged_at);
  const discarded = week.filter((p) => !p.merged_at);
  const auto = merged.filter((p) => p.labels.some((l) => l.name === LABEL_AUTO));
  const events = state.eventos.filter((e) => Date.parse(e.t) >= since);
  const spentWeek = events.reduce((s, e) => s + (e.usd ?? 0), 0);
  const count = (tipo) => events.filter((e) => e.tipo === tipo).length;

  const lines = [
    `## Informe semanal · ${now.toISOString().slice(0, 10)}`,
    '',
    `- Publicados: **${merged.length}**${auto.length ? ` (${auto.length} notas de datos autopublicadas)` : ''}`,
    `- Descartados (cerrados sin fusionar): **${discarded.length}**`,
    `- Esperando revisión: **${pendientes.length}**`,
    `- Tiradas sin artículo: ${count('nada')} · bloqueadas: ${count('bloqueado')} · con error: ${count('error')}`,
    `- Coste de la semana: **${spentWeek.toFixed(2)} $** · del mes: ${spentThisMonth(state, now).toFixed(2)} $ de ${config.gasto.tope_mensual_usd} $`,
    `- Racha de PR fusionados sin tocar: **${streak}** de ${config.autopublicacion.racha_minima} para poder encender la autopublicación de notas de datos${config.autopublicacion.notas_de_datos ? ' (encendida)' : ' (apagada)'}`,
  ];
  if (merged.length) lines.push('', 'Publicados:', ...merged.map((p) => `- #${p.number} ${p.title}`));
  if (discarded.length) lines.push('', 'Descartados:', ...discarded.map((p) => `- #${p.number} ${p.title}`));
  const errors = events.filter((e) => e.tipo === 'error');
  if (errors.length) lines.push('', 'Errores:', ...errors.slice(-5).map((e) => `- ${shortTime(e.t)} ${DEPARTMENT_NAMES[e.dep] ?? e.dep}: ${e.msg}`));
  if (discarded.length >= 3 && merged.length === 0) {
    lines.push('', '> Esta semana no has publicado nada de lo que ha propuesto la oficina. Si no te convence lo que elige, cambia las fuentes o los tickers en `oficina/config.json`, o apaga Redacción.');
  }
  return lines.join('\n');
}

async function main() {
  const config = await loadConfig();
  const gh = github();
  const store = await openState(gh, { assignee: config.revisor });
  const { state } = store;
  const now = new Date();
  let pendientes = null;
  let exitCode = 0;
  // The other clock already wrote this week's report: nothing to do, and nothing written to the board.
  if (esProgramada() && reciente(state.direccion?.informe, VENTANAS.direccion, now)) {
    console.log(`Dirección: nada, el informe de la semana ya salió a las ${state.direccion.informe.slice(11, 16)} UTC.`);
    return;
  }

  try {
    if (!isOn(config, 'direccion')) {
      record(state, { dep: 'direccion', tipo: 'parado', msg: config.pausa ? 'Oficina en pausa.' : 'Dirección apagada.' });
    } else {
      const articles = await loadAllArticles();
      try {
        const metrics = await searchMetrics({ articles, now });
        if (metrics) state.metricas = metrics;
      } catch (err) {
        record(state, { dep: 'direccion', tipo: 'aviso', msg: `Search Console no responde: ${err.message}` });
      }
      if (gh) {
        pendientes = await gh.porRevisar(LABEL);
        const closed = await gh.recentClosedPulls(LABEL, 2);
        const streak = await cleanStreak(gh);
        const report = weeklyReport({ state, closed, pendientes, streak, config, now });
        await store.save(renderDashboard(state, config, { pendientes, ejecucionUrl: runUrl(), now }));
        await gh.comment(store.issue.number, report);
        state.direccion = { ...(state.direccion ?? {}), informe: now.toISOString() };
        await stepSummary(report);
        record(state, { dep: 'direccion', tipo: 'ok', msg: 'Informe semanal publicado en el tablero.' });
      } else {
        console.log(weeklyReport({ state, closed: [], pendientes: [], streak: 0, config, now }));
        record(state, { dep: 'direccion', tipo: 'ok', msg: 'Informe semanal (local).' });
      }
    }
  } catch (err) {
    record(state, { dep: 'direccion', tipo: 'error', msg: err.message.slice(0, 300) });
    console.error(err);
    exitCode = 1;
  }
  await store.save(renderDashboard(state, config, { pendientes, ejecucionUrl: runUrl(), now }));
  process.exitCode = exitCode;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
