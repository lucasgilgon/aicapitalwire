#!/usr/bin/env node
/**
 * One run of the newsroom: Radar → Planificación → Investigación → Redacción
 * → Verificación (with one correction round) → SEO → build → Publicación.
 *
 *   node scripts/oficina/tirada.mjs                 the daily run
 *   node scripts/oficina/tirada.mjs --seco          dry run: writes to oficina-salida/, opens nothing
 *   node scripts/oficina/tirada.mjs --tema "…"      write about this today (paste URLs in it)
 *   node scripts/oficina/tirada.mjs --forzar        also on a day not in redaccion.dias
 *
 * The Vigía (vigia.mjs) calls `tirada({ urgente })` for a breaking piece: the
 * same newsroom, with the story it flagged instead of the Radar's list.
 *
 * Every outcome is recorded on the board, including "nothing worth writing
 * today", "no key" and "spending cap reached": those are states, not
 * failures, and the run exits 0. Only an unexpected error exits 1, so a red
 * run in Actions always means something to look at.
 */

import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { isOn, loadConfig, MODEL_STEPS, modeloDe, ROOT } from './lib/config.mjs';
import { addSpend, markSeen, openState, record, spentThisMonth } from './lib/estado.mjs';
import { Budget, BudgetError } from './lib/gasto.mjs';
import { git, github } from './lib/github.mjs';
import { loadAllArticles, loadTrackers } from './lib/contenido.mjs';
import { todayIso } from './lib/texto.mjs';
import { bajarSerie } from './lib/series.mjs';
import { refrescarLectores } from './lib/lectores.mjs';
import { radar } from './radar.mjs';
import { planificar, withinPace } from './planificacion.mjs';
import { enoughFacts, investigar, MIN_FACTS } from './investigacion.mjs';
import { corregir, redactar } from './redaccion.mjs';
import { verificar } from './verificacion.mjs';
import { EDITOR, seo, toMarkdown } from './seo.mjs';
import {
  autopublish,
  buildSite,
  cleanStreak,
  expediente,
  filesFor,
  LABEL,
  mayAutopublish,
  openPull,
  prBody,
  writeArticleFiles,
  writeDryRun,
} from './publicacion.mjs';
import { renderDashboard, runUrl, stepSummary } from './direccion.mjs';
import { distribuir } from './distribucion.mjs';

class Stop extends Error {
  constructor(dep, tipo, msg) {
    super(msg);
    this.dep = dep;
    this.tipo = tipo;
  }
}

/** Which model each step of the run used, for the file that travels with the article. */
export const modelosUsados = (config) =>
  Object.fromEntries(MODEL_STEPS.filter((p) => p !== 'mantenimiento' && p !== 'distribucion').map((p) => [p, modeloDe(config, p)]));

/** The Vigía's counters for today: breaking pieces planned and written. */
export function vigiaHoy(state, now = new Date()) {
  const dia = now.toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' });
  state.vigia ??= {};
  if (state.vigia.hoy?.dia !== dia) state.vigia.hoy = { dia, intentos: 0, piezas: 0 };
  return state.vigia.hoy;
}

/**
 * @param {object} o
 * @param {{candidatos: object[]}} [o.urgente]  a story the Vigía flagged, best candidate first
 */
export async function tirada({ seco = false, tema = '', forzar = false, urgente = null } = {}) {
  const config = await loadConfig();
  const gh = github();
  const dry = seco || !gh;
  const store = await openState(gh, { assignee: config.revisor });
  const { state } = store;
  const now = new Date();
  const today = todayIso(now);
  const ejecucion = runUrl();
  let pendientes = null;
  let coste = 0;
  const summary = [`# ${urgente ? 'Última hora' : 'Tirada'} ${today}${dry ? ' (en seco)' : ''}`, ''];
  const note = (line) => {
    summary.push(line);
    console.log(line);
  };

  if (!urgente) state.ultima = { t: now.toISOString(), seco: dry, sin_clave: !process.env.ANTHROPIC_API_KEY };

  // The department at work, so an error lands on the right desk of the board.
  let enCurso = 'radar';
  // Events from here on belong to this run; a dry run's are marked so they never count as work done.
  const desde = state.eventos.length;
  try {
    if (config.pausa) throw new Stop('redaccion', 'parado', 'Oficina en pausa.');
    if (!isOn(config, 'redaccion')) throw new Stop('redaccion', 'parado', 'Redacción apagada en oficina/config.json.');
    if (!urgente && !forzar && !tema && !config.redaccion.dias.includes(now.getUTCDay())) {
      throw new Stop('redaccion', 'nada', 'Hoy no es día de redacción.');
    }

    if (gh) {
      pendientes = await gh.openPullsWithLabel(LABEL);
      // Breaking news does not wait for the queue; the Vigía's daily cap bounds it.
      if (!dry && !urgente && pendientes.length >= config.redaccion.max_prs_abiertos) {
        throw new Stop(
          'redaccion',
          'nada',
          `Hay ${pendientes.length} artículos esperando tu revisión (máximo ${config.redaccion.max_prs_abiertos}); hoy no se escribe otro.`,
        );
      }
    }

    // Radar: free, so it runs even when nothing can be written, and keeps the board's source health current.
    // A breaking piece starts from what the Vigía flagged instead.
    const [articles, trackers] = await Promise.all([loadAllArticles(), loadTrackers()]);
    let found;
    if (urgente) {
      found = { candidatos: urgente.candidatos, total: urgente.candidatos.length };
      enCurso = 'vigia';
    } else {
      if (!isOn(config, 'radar')) throw new Stop('radar', 'parado', 'Radar apagado.');
      enCurso = 'radar';
      found = await radar({ config, state, trackers, now });
      state.salud = found.salud;
      const broken = Object.entries(found.salud).filter(([, v]) => v.ok === false).map(([k]) => k);
      record(state, {
        dep: 'radar',
        tipo: broken.length ? 'aviso' : 'ok',
        msg: `${found.candidatos.length} candidatos nuevos${broken.length ? `; fallan: ${broken.join(', ')}` : ''}.`,
      });
      note(`Radar: ${found.candidatos.length} candidatos nuevos (de ${found.total}).`);
    }

    if (!found.candidatos.length && !tema) throw new Stop('planificacion', 'nada', 'El Radar no ha encontrado nada nuevo.');
    if (!process.env.ANTHROPIC_API_KEY) {
      throw new Stop('planificacion', 'parado', 'Falta el secreto ANTHROPIC_API_KEY: el Radar ha mirado las fuentes pero no se escribe.');
    }

    const budget = new Budget({
      monthlyCap: config.gasto.tope_mensual_usd,
      runCap: config.gasto.tope_por_articulo_usd,
      spentMonth: spentThisMonth(state, now),
      onSpend: (usd) => {
        addSpend(state, usd, now);
        coste += usd;
      },
    });

    // Keep to the month's pace, so the cap lasts to the end of it. An article
    // Lucas asked for by hand is his call.
    const pace = withinPace({
      spent: budget.spentMonth,
      monthlyCap: config.gasto.tope_mensual_usd,
      perArticle: config.gasto.tope_por_articulo_usd,
      now,
      urgente: Boolean(urgente),
    });
    if (!tema && !pace.ok) {
      throw new Stop(
        'planificacion',
        'nada',
        `Vamos por delante del ritmo del mes: ${budget.spentMonth.toFixed(2)} $ gastados el día ${now.getUTCDate()} (el ritmo permite ${pace.ritmo.toFixed(2)} $). Se escribe cuando el mes alcance al gasto.`,
      );
    }

    // Don't start an article the month can no longer pay for: planning and
    // research would be spent and nothing written.
    const entero = ['planificacion', 'investigacion', 'ficha', 'redaccion', 'verificacion'];
    if (config.gasto.tope_mensual_usd > 0 && !budget.canAfford(...entero)) {
      const falta = entero.reduce((n, p) => n + budget.share(p), 0);
      throw new Stop(
        'planificacion',
        'parado',
        `Quedan ${Math.max(0, config.gasto.tope_mensual_usd - budget.spentMonth).toFixed(2)} $ del tope mensual y un artículo puede necesitar ${falta.toFixed(2)} $: no se empieza.`,
      );
    }

    // Planificación.
    if (!isOn(config, 'planificacion')) throw new Stop('planificacion', 'parado', 'Planificación apagada.');
    const recientes = state.eventos
      .filter((e) => e.titulo && !e.seco)
      .slice(-20)
      .map((e) => `${e.t.slice(0, 10)} ${e.tipo}${e.edicion ? ` [${e.edicion}]` : ''}: ${e.titulo}`);
    enCurso = 'planificacion';
    if (urgente) vigiaHoy(state, now).intentos += 1;
    // What readers come for, from Search Console: at most once a day, and only for the considered desk.
    if (!urgente) {
      const lectura = await refrescarLectores({ state, articles, now });
      if (lectura) note(lectura);
    }
    const { plan, usd: planUsd } = await planificar({
      config,
      budget,
      candidatos: found.candidatos,
      articles,
      trackers,
      pendientes: (pendientes ?? []).map((p) => p.title),
      recientes,
      tema,
      today,
      urgente: Boolean(urgente),
      now,
      lectores: state.lectores ?? null,
    });
    // A breaking story the desk turned down may still be tomorrow's considered piece: only the daily desk discards.
    if (!dry && !urgente) markSeen(state, plan.descartadas);
    if (plan.decision === 'skip') throw new Stop(urgente ? 'vigia' : 'planificacion', 'nada', `${urgente ? 'Última hora descartada: ' : ''}${plan.motivo_es}`);
    record(state, {
      dep: 'planificacion',
      tipo: 'ok',
      msg: plan.motivo_es,
      titulo: plan.titulo_provisional,
      edicion: plan.edicion,
      ...(urgente ? { urgente: true } : {}),
      usd: planUsd,
    });
    note(`Planificación: «${plan.titulo_provisional}» (${plan.tipo}, edición ${plan.edicion}). ${plan.motivo_es}`);

    // The official series the planner chose, downloaded now so that the text
    // and the chart come from the same readings. Without it the piece goes on.
    let grafico = null;
    if (plan.grafico) {
      try {
        grafico = await bajarSerie(plan.grafico, { edicion: plan.edicion, now });
        note(`Gráfico: «${grafico.titulo}», ${grafico.puntos.length} datos de ${grafico.fuente.nombre} hasta ${grafico.puntos.at(-1).date}.`);
      } catch (err) {
        note(`Gráfico: no se ha podido bajar «${plan.grafico}» (${err.message}); la pieza va sin él.`);
      }
    }

    // Investigación.
    if (!isOn(config, 'investigacion')) throw new Stop('investigacion', 'parado', 'Investigación apagada.');
    enCurso = 'investigacion';
    const research = await investigar({ config, budget, plan, trackers, today, grafico });
    const { ficha } = research;
    if (!enoughFacts(ficha)) {
      if (!dry) markSeen(state, [plan.clave]);
      throw new Stop(
        'investigacion',
        'bloqueado',
        `«${plan.titulo_provisional}»: solo ${ficha.hechos.length} hechos con fuente comprobable (mínimo ${MIN_FACTS}); no se escribe.`,
      );
    }
    record(state, {
      dep: 'investigacion',
      tipo: 'ok',
      msg: `${ficha.hechos.length} hechos, ${ficha.calculos.length} cálculos${ficha.descartados ? `, ${ficha.descartados} descartados sin fuente` : ''}.`,
      usd: research.usd,
    });
    note(`Investigación: ${ficha.hechos.length} hechos.`);

    // Redacción + Verificación, with the correction rounds.
    if (!isOn(config, 'verificacion')) throw new Stop('verificacion', 'parado', 'Verificación apagada: sin ella la oficina no entrega artículos.');
    const ctx = { config, budget, plan, ficha, articles, today, grafico };
    enCurso = 'redaccion';
    let { borrador } = await redactar(ctx);
    enCurso = 'verificacion';
    let verificacion = await verificar({ ...ctx, borrador, urls: research.urls, trackers });
    let rondas = 0;
    let sinPresupuesto = false;
    while (verificacion.graves.length && rondas < config.redaccion.rondas_de_correccion) {
      // A correction is a rewrite plus a second check. If the article's cap
      // cannot pay for both, it is not started: the draft reaches Lucas
      // blocked, with the problems listed, instead of the run going over.
      if (!budget.canAfford('correccion', 'verificacion')) {
        sinPresupuesto = true;
        note(`Sin presupuesto para corregir dentro del tope de ${budget.runCap} $ por artículo: llega bloqueado.`);
        break;
      }
      rondas += 1;
      note(`Verificación: ${verificacion.graves.length} problemas graves; ronda de corrección ${rondas}.`);
      enCurso = 'redaccion';
      ({ borrador } = await corregir({ ...ctx, borrador, problemas: verificacion.problemas }));
      enCurso = 'verificacion';
      verificacion = await verificar({ ...ctx, borrador, urls: research.urls, trackers });
    }
    let bloqueado = verificacion.graves.length > 0;
    record(state, {
      dep: 'redaccion',
      tipo: 'ok',
      msg: `Borrador «${borrador.titulo}»${rondas ? ` (${rondas} ronda de corrección)` : ''}.`,
      titulo: borrador.titulo,
    });
    record(state, {
      dep: 'verificacion',
      tipo: bloqueado ? 'bloqueado' : 'ok',
      msg: bloqueado
        ? `${verificacion.graves.length} problemas graves sin resolver: ${verificacion.graves[0].regla}.${sinPresupuesto ? ' No quedaba presupuesto para corregir.' : ''}`
        : `Sin problemas graves, ${verificacion.problemas.length} avisos.`,
    });

    // Autopublication is decided before SEO, because it changes the byline.
    let streak = 0;
    if (gh && plan.tipo === 'nota-de-datos' && config.autopublicacion.notas_de_datos) streak = await cleanStreak(gh);
    const provisional = mayAutopublish({ config, plan, verificacion, build: { ok: true }, streak });

    // SEO, files and the build.
    if (!isOn(config, 'seo')) throw new Stop('seo', 'parado', 'SEO apagado.');
    enCurso = 'seo';
    const s = await seo({ borrador, plan, articles, now, automated: provisional.ok && !dry, ejecucion, grafico: Boolean(grafico) });
    // The chart file is kept only if the article shows it.
    const graficoFile = s.body.includes(`[grafico:${s.slug}]`) ? grafico : null;
    const files = filesFor(s.slug, plan.edicion);
    const exp = () =>
      expediente({ slug: s.slug, plan, ficha, verificacion, rondas, coste, modelo: config.modelo, modelos: modelosUsados(config), ejecucion, notas: research.notas, now, grafico: graficoFile });
    const write = () =>
      writeArticleFiles({ slug: s.slug, markdown: toMarkdown(s.body, s.data), expedienteJson: exp(), edicion: plan.edicion, grafico: graficoFile });
    await write();
    const build = buildSite();
    if (!build.ok) bloqueado = true;
    if (bloqueado) {
      s.data.draft = true;
      s.data.author = EDITOR;
      delete s.data.automated;
    }
    await write();
    record(state, {
      dep: 'seo',
      tipo: build.ok ? 'ok' : 'bloqueado',
      msg: build.ok ? `${plan.edicion === 'es' ? '/es' : ''}/${s.slug}/ compila.` : 'El build falla con el artículo.',
    });

    const auto = !bloqueado && mayAutopublish({ config, plan, verificacion, build, streak });
    const body = prBody({
      borrador,
      plan,
      ficha,
      verificacion,
      coste,
      slug: s.slug,
      bloqueado,
      build,
      ejecucionUrl: ejecucion,
      automated: Boolean(auto?.ok) && !dry,
    });

    // Publicación.
    if (dry || !isOn(config, 'publicacion')) {
      const dir = await writeDryRun({ slug: s.slug, markdown: toMarkdown(s.body, s.data), expedienteJson: exp(), body, coverPath: s.image, grafico: graficoFile });
      for (const f of Object.values(files)) await rm(join(ROOT, f), { force: true });
      record(state, {
        dep: 'publicacion',
        tipo: 'ok',
        msg: `En seco: «${borrador.titulo}» guardado en ${dir.replace(`${ROOT}/`, '')} (no se abre PR).`,
        titulo: borrador.titulo,
        usd: coste,
      });
      note(`En seco: resultado en ${dir}.`);
      summary.push(
        '',
        body,
        '',
        '<details><summary>El artículo tal como se publicaría</summary>',
        '',
        '```markdown',
        toMarkdown(s.body, s.data),
        '```',
        '',
        '</details>',
      );
      return { ok: true, slug: s.slug, dry: true };
    }

    enCurso = 'publicacion';
    const opened = await openPull({
      gh,
      config,
      slug: s.slug,
      files,
      borrador,
      body,
      bloqueado,
      nota: plan.tipo === 'nota-de-datos',
      edicion: plan.edicion,
      urgente: plan.tipo === 'urgente',
    });
    markSeen(state, [plan.clave, ...(urgente ? urgente.candidatos.map((c) => c.clave) : [])]);
    if (urgente) vigiaHoy(state, now).piezas += 1;
    const target = opened.pull ?? opened.issue;
    record(state, {
      dep: 'publicacion',
      tipo: bloqueado ? 'bloqueado' : 'ok',
      msg: `${opened.pull ? 'PR' : 'Issue (Actions no puede abrir PR)'}${plan.tipo === 'urgente' ? ' de última hora' : ''} «${borrador.titulo}»${bloqueado ? ' — bloqueado' : ''}.`,
      titulo: borrador.titulo,
      edicion: plan.edicion,
      pr: target.number,
      url: target.html_url,
      usd: coste,
    });
    note(`Publicación: ${target.html_url}`);

    if (opened.pull && auto?.ok) {
      await autopublish({ gh, pull: opened.pull, title: borrador.titulo });
      record(state, { dep: 'publicacion', tipo: 'ok', msg: `Nota de datos autopublicada (${auto.motivo}).`, pr: opened.pull.number, url: opened.pull.html_url });
      // A merge made with the Actions token does not trigger other workflows: distribute here.
      git(['pull', '--ff-only', 'origin', opened.pull.base.ref]);
      await distribuir({ config, gh, state, slugs: [s.slug], recienPublicados: [s.slug] });
    }
    return { ok: true, slug: s.slug, pr: opened.pull?.number };
  } catch (err) {
    if (err instanceof Stop) {
      record(state, { dep: err.dep, tipo: err.tipo, msg: err.message, ...(coste ? { usd: coste } : {}) });
      note(`${err.tipo === 'nada' ? 'Nada que hacer' : 'Parado'}: ${err.message}`);
      return { ok: true, stop: err.message };
    }
    if (err instanceof BudgetError) {
      record(state, { dep: enCurso, tipo: 'parado', msg: err.message, ...(coste ? { usd: coste } : {}) });
      note(`Gasto: ${err.message}`);
      return { ok: true, stop: err.message };
    }
    record(state, { dep: enCurso, tipo: 'error', msg: `${err.name}: ${err.message}`.slice(0, 400), ...(coste ? { usd: coste } : {}) });
    note(`Error: ${err.stack ?? err.message}`);
    return { ok: false, error: err };
  } finally {
    if (dry) for (const e of state.eventos.slice(desde)) e.seco = true;
    if (gh && pendientes !== null) pendientes = await gh.openPullsWithLabel(LABEL).catch(() => pendientes);
    await store.save(renderDashboard(state, config, { pendientes, ejecucionUrl: ejecucion, now: new Date() }));
    summary.push('', `Coste de la tirada: ${coste.toFixed(2)} $.`);
    await stepSummary(summary.join('\n'));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values } = parseArgs({
    options: {
      seco: { type: 'boolean', default: false },
      tema: { type: 'string', default: '' },
      forzar: { type: 'boolean', default: false },
    },
  });
  const result = await tirada({ ...values, seco: values.seco || process.env.OFICINA_SECO === 'true', tema: values.tema || process.env.OFICINA_TEMA || '' });
  if (!result.ok) process.exitCode = 1;
}
