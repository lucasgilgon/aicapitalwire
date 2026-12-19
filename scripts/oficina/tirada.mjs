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
 * GitHub can drop a scheduled run, so the workflow has backup hours; with
 * OFICINA_PROGRAMADA=true a run that finds today's already done does nothing.
 *
 * The Vigía (vigia.mjs) calls `tirada({ urgente })` for a breaking piece: the
 * same newsroom, with the story it flagged instead of the Radar's list.
 *
 * Every outcome is recorded on the board, including "nothing worth writing
 * today", "no key" and "spending cap reached": those are states, not
 * failures, and the run exits 0. Only an unexpected error exits 1, so a red
 * run in Actions always means something to look at.
 */

import { readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { isOn, loadConfig, MODEL_STEPS, modeloDe, ROOT } from './lib/config.mjs';
import { addSpend, markSeen, openState, record, spentThisMonth } from './lib/estado.mjs';
import { Budget, BudgetError } from './lib/gasto.mjs';
import { git, github } from './lib/github.mjs';
import { articlePath, contentDir, loadAllArticles, loadTrackers } from './lib/contenido.mjs';
import { clip, todayIso } from './lib/texto.mjs';
import { aprobar, huellaEditorial, puertaDePublicacion } from './lib/evidencia.mjs';
import { estadoHistoria, fase, guardia, historia } from './lib/historias.mjs';
import { puntos, puntoVigente } from './lib/punto.mjs';
import { bloqueDif } from './lib/diff.mjs';
import { conDuplicados } from './lib/dedupe.mjs';
import { cargarEntidades } from './lib/entidades.mjs';
import { aplicarPropuestas, cargarInfra, confirmarPropuestas, lineasDeCambios, placeInfra, validarInfra } from './lib/infra.mjs';
import {
  antecedentesDe,
  antecedentesDeHistoria,
  antecedentesParaPlan,
  apuntarSeguimiento,
  cargarExpedientes,
  notaDeActualizacion,
  seguimientosVigentes,
} from './lib/seguimiento.mjs';
import { apuntarPendiente, mesaDeEvidencias, quitarPendiente } from './mesa.mjs';
import { analizar, hechosDocumentales, visualFile } from './analisis.mjs';
import { compararVersiones } from './lib/documental.mjs';
import { RefusalError, TruncatedError } from './lib/llm.mjs';
import { bajarSerie } from './lib/series.mjs';
import { refrescarLectores } from './lib/lectores.mjs';
import { radar } from './radar.mjs';
import { insigniaPermitida, planificar, withinPace } from './planificacion.mjs';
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
 * Whether today's considered run already happened for real, so a scheduled
 * backup hour has nothing to do. A dry run, one that errored and one that never
 * finished (cut by the timeout) do not count: the next hour retries.
 */
export function tiradaHecha(state, now = new Date()) {
  const u = state?.tirada_real;
  return Boolean(u && u.t?.slice(0, 10) === todayIso(now) && u.resultado && u.resultado !== 'error');
}

/**
 * @param {object} o
 * @param {boolean} [o.programada]  started by the schedule: skip if today's run is already done
 * @param {{candidatos: object[]}} [o.urgente]  a story the Vigía flagged, best candidate first
 */
export async function tirada({ seco = false, tema = '', forzar = false, urgente = null, programada = false } = {}) {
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
  // The story this run carries, and the phase a failure would resume from.
  let h = null;
  let puntoGuardado = '';
  // Recovery points: only for the considered desk's real runs. A breaking piece a day late is not worth resuming.
  const recovery = puntos(dry || urgente ? null : gh, store.issue?.number);
  const guardarPunto = async (datos) => {
    const ok = await recovery
      .guardar({
        v: 1,
        clave: datos.plan.clave,
        edicion: datos.plan.edicion,
        titulo: datos.plan.titulo_provisional,
        t: new Date().toISOString(),
        intentos: 0,
        gastado: Math.round((budget?.spentRun ?? 0) * 1e4) / 1e4,
        ...datos,
        research: undefined,
        urls: [...datos.research.urls],
        notas: clip(datos.research.notas ?? '', 6000),
        // The documents' texts stay out: Research has used them, and they would not fit.
        mesa: { estado: datos.mesa.estado, motivo: datos.mesa.motivo, falta: datos.mesa.falta, agencia: Boolean(datos.mesa.agencia), evidencias: datos.mesa.evidencias, documentos: [] },
      })
      .catch(() => false);
    return ok ? datos.siguiente : puntoGuardado;
  };
  let budget = null;
  const summary = [`# ${urgente ? 'Última hora' : 'Tirada'} ${today}${dry ? ' (en seco)' : ''}`, ''];
  const note = (line) => {
    summary.push(line);
    console.log(line);
  };

  // A backup hour after the day's run: nothing to do, and nothing written to the board.
  if (programada && !urgente && tiradaHecha(state, now)) {
    note(`La tirada de hoy ya se hizo (${state.tirada_real.resultado}, ${state.tirada_real.t.slice(11, 16)} UTC): esta hora de reserva no hace nada.`);
    await stepSummary(summary.join('\n'));
    return { ok: true, stop: 'hecha' };
  }

  if (!urgente) state.ultima = { t: now.toISOString(), seco: dry, sin_clave: !process.env.ANTHROPIC_API_KEY };
  // How this run ended, for the backup hours: 'error' until it ends otherwise.
  let resultado = 'error';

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
      // Open PRs, and ready articles GitHub left as an issue: both wait for Lucas.
      pendientes = await gh.porRevisar(LABEL);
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
      const dup = found.descartes?.length ?? 0;
      record(state, {
        dep: 'radar',
        tipo: broken.length ? 'aviso' : 'ok',
        msg: `${found.candidatos.length} candidatos nuevos${dup ? ` (${dup} duplicados o ya cubiertos fuera)` : ''}${broken.length ? `; fallan: ${broken.join(', ')}` : ''}.`,
      });
      note(`Radar: ${found.candidatos.length} candidatos nuevos (de ${found.total}).`);
    }

    const hayPunto = !urgente && !tema && puntoVigente(await recovery.leer().catch(() => null), now);
    if (!found.candidatos.length && !tema && !hayPunto) throw new Stop('planificacion', 'nada', 'El Radar no ha encontrado nada nuevo.');
    if (!process.env.ANTHROPIC_API_KEY) {
      throw new Stop('planificacion', 'parado', 'Falta el secreto ANTHROPIC_API_KEY: el Radar ha mirado las fuentes pero no se escribe.');
    }

    budget = new Budget({
      monthlyCap: config.gasto.tope_mensual_usd,
      runCap: config.gasto.tope_por_articulo_usd,
      spentMonth: spentThisMonth(state, now),
      onSpend: (usd, o) => {
        addSpend(state, usd, now, o);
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
    if (!tema && !hayPunto && !pace.ok) {
      throw new Stop(
        'planificacion',
        'nada',
        `Vamos por delante del ritmo del mes: ${budget.spentMonth.toFixed(2)} $ gastados el día ${now.getUTCDate()} (el ritmo permite ${pace.ritmo.toFixed(2)} $). Se escribe cuando el mes alcance al gasto.`,
      );
    }

    // Don't start an article the month can no longer pay for: planning and
    // research would be spent and nothing written.
    const entero = hayPunto ? ['redaccion', 'verificacion'] : ['planificacion', 'investigacion', 'ficha', 'redaccion', 'verificacion'];
    if (config.gasto.tope_mensual_usd > 0 && !budget.canAfford(...entero)) {
      const falta = entero.reduce((n, p) => n + budget.share(p), 0);
      throw new Stop(
        'planificacion',
        'parado',
        `Quedan ${Math.max(0, config.gasto.tope_mensual_usd - budget.spentMonth).toFixed(2)} $ del tope mensual y un artículo puede necesitar ${falta.toFixed(2)} $: no se empieza.`,
      );
    }

    // A run that failed after the expensive phases left a recovery point: resume from it.
    let punto = null;
    if (!urgente && !tema) {
      punto = await recovery.leer().catch(() => null);
      if (punto && !puntoVigente(punto, now)) {
        await recovery.borrar().catch(() => {});
        punto = null;
      }
    }

    if (!isOn(config, 'planificacion')) throw new Stop('planificacion', 'parado', 'Planificación apagada.');
    if (!isOn(config, 'mesa')) throw new Stop('mesa', 'parado', 'Mesa de evidencias apagada: sin ella no se encarga ninguna pieza.');
    let plan;
    let ficha;
    let research;
    let grafico = null;
    let mesa;
    let analisis = null;
    const entidades = await cargarEntidades();
    const infra = await cargarInfra();
    if (punto) {
      ({ plan, ficha, grafico, mesa } = punto);
      analisis = punto.analisis ?? null;
      research = { ficha, urls: new Set(punto.urls ?? []), notas: punto.notas ?? '', usd: 0 };
      // The per-article cap counts what the failed attempt already spent on this piece.
      budget.spentRun = punto.gastado ?? 0;
      punto.intentos = (punto.intentos ?? 0) + 1;
      await recovery.guardar(punto).catch(() => {});
      h = historia(state, { id: plan.clave, titulo: plan.titulo_provisional, edicion: plan.edicion, tipo: plan.tipo, encargo: plan.encargo, ejecucion }, now);
      // Recovery points are only for real runs.
      delete h.seco;
      estadoHistoria(h, 'en_curso', { siguiente: `Retomar en ${punto.siguiente}`, motivo: '' });
      record(state, {
        dep: 'planificacion',
        tipo: 'ok',
        msg: `Retomo «${plan.titulo_provisional}» desde ${punto.siguiente === 'seo' ? 'el borrador aprobado' : 'la ficha'} que dejó la tirada anterior (intento ${punto.intentos}); no se repiten las fases ya pagadas.`,
        titulo: plan.titulo_provisional,
        edicion: plan.edicion,
      });
      note(`Recuperación: «${plan.titulo_provisional}», desde ${punto.siguiente}.`);
    } else {
      // Planificación, with what the Editor de seguimiento found: our earlier coverage, the follow-ups we set, the stories waiting for evidence.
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
      const expedientes = await cargarExpedientes();
      const antecedentes = antecedentesDe({ candidatos: found.candidatos, articles, expedientes, entidades });
      const planned = await planificar({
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
        antecedentes: antecedentesParaPlan(antecedentes),
        seguimientos: urgente ? [] : seguimientosVigentes(state, now),
        pendientesEvidencia: urgente ? [] : (state.pendientes_evidencia ?? []),
        insignia: !urgente && insigniaPermitida(state, config, { now, spent: spentThisMonth(state, now) }),
      });
      plan = planned.plan;
      // A breaking story the desk turned down may still be tomorrow's considered piece: only the daily desk discards.
      if (!dry && !urgente) markSeen(state, conDuplicados(plan.descartadas, found.candidatos));
      if (plan.decision === 'skip') throw new Stop(urgente ? 'vigia' : 'planificacion', 'nada', `${urgente ? 'Última hora descartada: ' : ''}${plan.motivo_es}`);
      // One story, one pull request: a story whose PR is still open is not written again.
      const abierta = (state.historias ?? []).find((x) => x.id === plan.clave && x.pr && (pendientes ?? []).some((p) => p.number === x.pr));
      if (abierta && plan.clave !== 'manual' && plan.clave !== 'propio') {
        throw new Stop('planificacion', 'nada', `«${plan.titulo_provisional}» ya tiene su PR abierto (#${abierta.pr}); no se abre otro.`);
      }
      h = historia(state, { id: plan.clave, titulo: plan.titulo_provisional, edicion: plan.edicion, tipo: plan.tipo, encargo: plan.encargo, ejecucion }, now);
      // A real run on a story tried earlier in a dry run is no longer a test.
      if (dry) h.seco = true;
      else delete h.seco;
      estadoHistoria(h, 'en_curso', { siguiente: 'Mesa de evidencias', motivo: '' });
      fase(h, 'radar', { nota: urgente ? 'Señalada por la Vigía.' : `${found.candidatos.length} candidatos nuevos.`, now });
      fase(h, 'planificacion', {
        nota: `${plan.puntuacion.total}/25 · ${plan.seguimiento}${plan.encargo ? ' · encargo de Lucas' : ''}${plan.insignia ? ' · insignia de la semana' : ''}${plan.reintentos ? ' · respuesta cortada, reintentada con la mitad de candidatos' : ''}. ${plan.motivo_es}`,
        usd: planned.usd,
        now,
      });
      // The story's own antecedents (not the whole Radar's): what its phase card says.
      const suyos = antecedentesDeHistoria(plan, { articles, expedientes, entidades });
      fase(h, 'seguimiento', { nota: suyos.length ? suyos.map((a) => `${a.tipo} ${a.ref}`).join(' · ') : 'Nada nuestro sobre esto en el archivo: historia nueva.', now });
      record(state, {
        dep: 'planificacion',
        tipo: 'ok',
        msg: `${plan.motivo_es} (${plan.puntuacion.total}/25)`,
        titulo: plan.titulo_provisional,
        edicion: plan.edicion,
        ...(urgente ? { urgente: true } : {}),
        usd: planned.usd,
      });
      note(`Planificación: «${plan.titulo_provisional}» (${plan.tipo}, edición ${plan.edicion}, ${plan.puntuacion.total}/25, ${plan.seguimiento}). ${plan.motivo_es}`);

      // Seguimiento: nothing new today, only a date to come back to.
      if (plan.seguimiento === 'seguimiento_futuro') {
        if (!dry) {
          apuntarSeguimiento(state, {
            clave: plan.clave,
            tema: plan.titulo_provisional,
            proximo_dato: plan.proximo_dato || plan.por_que_ahora,
            fecha: plan.proximo_dato_fecha,
            fuentes: plan.fuentes_primarias,
            now,
          });
          markSeen(state, conDuplicados([plan.clave], found.candidatos));
        }
        estadoHistoria(h, 'seguimiento', { siguiente: `Volver ${plan.proximo_dato_fecha ? `el ${plan.proximo_dato_fecha}` : 'cuando salga el dato'}: ${plan.proximo_dato}`, motivo: plan.que_cambia || plan.motivo_es });
        throw new Stop('planificacion', 'nada', `Seguimiento, no artículo: «${plan.titulo_provisional}» vuelve con ${plan.proximo_dato || 'el próximo dato'}${plan.proximo_dato_fecha ? ` (${plan.proximo_dato_fecha})` : ''}.`);
      }

      // Mesa de evidencias: the headline's primary document, opened before anything is commissioned.
      enCurso = 'mesa';
      mesa = await mesaDeEvidencias({ plan, trackers, now, agencias: config.mesa.agencias_en_ultima_hora });
      fase(h, 'mesa', { estado: mesa.estado === 'pendiente' ? 'pendiente' : 'ok', nota: mesa.estado === 'pendiente' ? mesa.falta : mesa.motivo, now });
      if (mesa.estado === 'pendiente') {
        if (!dry && apuntarPendiente(state, { plan, falta: mesa.falta, now })) markSeen(state, conDuplicados([plan.clave], found.candidatos));
        estadoHistoria(h, 'pendiente_evidencia', { siguiente: 'Esperar el documento del emisor, o pasar su URL con «tema»', motivo: mesa.falta });
        throw new Stop('mesa', 'aviso', `Pendiente de fuente: «${plan.titulo_provisional}». ${mesa.falta}`);
      }
      if (!dry) quitarPendiente(state, plan.clave);
      record(state, { dep: 'mesa', tipo: 'ok', msg: mesa.motivo, titulo: plan.titulo_provisional });
      note(`Mesa de evidencias: ${mesa.motivo}`);

      // The official series the planner chose, downloaded now so that the text
      // and the chart come from the same readings. Without it the piece goes on.
      if (plan.grafico) {
        try {
          grafico = await bajarSerie(plan.grafico, { edicion: plan.edicion, now });
          note(`Gráfico: «${grafico.titulo}», ${grafico.puntos.length} datos de ${grafico.fuente.nombre} hasta ${grafico.puntos.at(-1).date}.`);
        } catch (err) {
          note(`Gráfico: no se ha podido bajar «${plan.grafico}» (${err.message}); la pieza va sin él.`);
        }
      }

      // Investigación, from the documents the Mesa already opened.
      if (!isOn(config, 'investigacion')) throw new Stop('investigacion', 'parado', 'Investigación apagada.');
      enCurso = 'investigacion';
      research = await investigar({ config, budget, plan, trackers, today, grafico, documentos: mesa.documentos?.length ? mesa.documentos : null });
      ({ ficha } = research);
      if (!enoughFacts(ficha)) {
        if (!dry) markSeen(state, conDuplicados([plan.clave], found.candidatos));
        estadoHistoria(h, 'bloqueada', { siguiente: 'Nada: no se escribe salvo que pases más fuentes con «tema»', motivo: `Solo ${ficha.hechos.length} hechos con fuente comprobable (mínimo ${MIN_FACTS}).` });
        throw new Stop(
          'investigacion',
          'bloqueado',
          `«${plan.titulo_provisional}»: solo ${ficha.hechos.length} hechos con fuente comprobable (mínimo ${MIN_FACTS}); no se escribe.`,
        );
      }
      fase(h, 'investigacion', { nota: `${ficha.hechos.length} hechos, ${ficha.calculos.length} cálculos.`, usd: research.usd, now });
      record(state, {
        dep: 'investigacion',
        tipo: 'ok',
        msg: `${ficha.hechos.length} hechos, ${ficha.calculos.length} cálculos${ficha.descartados ? `, ${ficha.descartados} descartados sin fuente` : ''}.`,
        usd: research.usd,
      });
      note(`Investigación: ${ficha.hechos.length} hechos.`);

      // Investigación documental: the earlier version of the document, compared by code.
      const documental = plan.tipo === 'nota-de-datos' ? null : await compararVersiones(plan, mesa.documentos).catch(() => null);
      if (documental) fase(h, 'documental', { nota: `${documental.cambios.length} cambios con cifras frente a la versión del ${documental.anterior.fecha}.`, now });

      // Análisis: impact, amounts, supply chain, the case against and the visual. Without it the piece goes on.
      if (plan.tipo !== 'nota-de-datos' && isOn(config, 'analisis') && budget.canAfford('analisis', 'redaccion', 'verificacion')) {
        enCurso = 'analisis';
        try {
          const r = await analizar({ config, budget, plan, ficha, entidades, documental, proyectos: infra.proyectos });
          analisis = r.analisis;
          if (analisis.cambios_documento.length) {
            ficha.hechos.push(...hechosDocumentales(analisis.cambios_documento));
            for (const c of analisis.cambios_documento) for (const u of [c.antes?.url, c.despues.url]) if (u) research.urls.add(u);
            fase(h, 'documental', { nota: `${analisis.cambios_documento.length} cambios materiales: ${analisis.cambios_documento.map((c) => c.por_que).join('; ')}`, now });
          }
          const docu = analisis.impacto.filter((i) => i.base === 'documentado').length;
          fase(h, 'impacto', { nota: `${analisis.impacto.length} empresas (${docu} documentadas, ${analisis.impacto.length - docu} hipótesis o pendientes).`, usd: r.usd, now });
          fase(h, 'capex', { estado: analisis.avisos.length ? 'pendiente' : 'ok', nota: `${analisis.importes.length} importes${analisis.avisos.length ? `; ${analisis.avisos[0]}` : ''}`, now });
          fase(h, 'cadena', { nota: `${analisis.relaciones.length} relaciones (${analisis.relaciones.filter((x) => x.estado === 'contrato_firmado').length} contratos firmados).`, now });
          if (analisis.contraste) fase(h, 'contraste', { nota: `Certeza ${analisis.contraste.certeza}. ${analisis.contraste.dato_decisivo}`, now });
          fase(h, 'visual', { estado: analisis.visual ? 'ok' : 'omitido', nota: analisis.visual ? `${analisis.visual.tipo}: «${analisis.visual.titulo}»` : 'Sin visual.', now });
          if (analisis.infra.length) fase(h, 'tracker', { estado: 'pendiente', nota: `${analisis.infra.length} datos propuestos para el tracker; se reabren sus documentos antes del PR.`, now });
          record(state, { dep: 'analisis', tipo: 'ok', msg: `${analisis.impacto.length} empresas, ${analisis.importes.length} importes, ${analisis.relaciones.length} relaciones${analisis.visual ? `, visual (${analisis.visual.tipo})` : ''}.`, usd: r.usd });
        } catch (err) {
          if (!(err instanceof BudgetError) && !(err instanceof TruncatedError) && !(err instanceof RefusalError)) throw err;
          fase(h, 'impacto', { estado: 'omitido', nota: `Sin análisis: ${err.message}`, now });
          note(`Análisis: ${err.message}; la pieza sigue sin él.`);
        }
      }
      // Paid for: a failure from here on resumes from this sheet.
      puntoGuardado = await guardarPunto({ siguiente: 'redaccion', plan, ficha, research, grafico, mesa, analisis });
    }

    // Redacción + Verificación, with the correction rounds.
    if (!isOn(config, 'verificacion')) throw new Stop('verificacion', 'parado', 'Verificación apagada: sin ella la oficina no entrega artículos.');
    const ctx = { config, budget, plan, ficha, articles, today, grafico, analisis, mesa };
    let borrador;
    let verificacion;
    let rondas = 0;
    let sinPresupuesto = false;
    let aprobacion;
    // What writing and checking cost, so the story's card adds up to the run's cost.
    const usdFase = { redaccion: 0, verificacion: 0 };
    const pagado = async (paso, fn) => {
      const antes = budget.spentRun;
      try {
        return await fn();
      } finally {
        usdFase[paso] += budget.spentRun - antes;
      }
    };
    if (punto?.siguiente === 'seo') {
      ({ borrador, verificacion, rondas, aprobacion } = punto);
    } else {
      enCurso = 'redaccion';
      ({ borrador } = await pagado('redaccion', () => redactar(ctx)));
      enCurso = 'verificacion';
      verificacion = await pagado('verificacion', () => verificar({ ...ctx, borrador, urls: research.urls, trackers }));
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
        ({ borrador } = await pagado('redaccion', () => corregir({ ...ctx, borrador, problemas: verificacion.problemas })));
        enCurso = 'verificacion';
        verificacion = await pagado('verificacion', () => verificar({ ...ctx, borrador, urls: research.urls, trackers }));
      }
      // Verification approves one exact text: any later change to what the reader reads voids it.
      aprobacion = aprobar({ borrador, verificacion, now });
      fase(h, 'redaccion', { nota: `«${borrador.titulo}»${rondas ? `, ${rondas} ronda de corrección` : ''}.`, usd: usdFase.redaccion, now });
      fase(h, 'verificacion', {
        estado: aprobacion.aprobada ? 'ok' : 'bloqueado',
        nota: aprobacion.aprobada ? `Aprobada la versión ${aprobacion.huella}; ${verificacion.problemas.length} avisos.` : `${verificacion.graves.length} graves: ${verificacion.graves[0].regla}.`,
        usd: usdFase.verificacion,
        now,
      });
      record(state, {
        dep: 'redaccion',
        tipo: 'ok',
        msg: `Borrador «${borrador.titulo}»${rondas ? ` (${rondas} ronda de corrección)` : ''}.`,
        titulo: borrador.titulo,
      });
      record(state, {
        dep: 'verificacion',
        tipo: aprobacion.aprobada ? 'ok' : 'bloqueado',
        msg: aprobacion.aprobada
          ? `Sin problemas graves, ${verificacion.problemas.length} avisos. Aprobada la versión ${aprobacion.huella}.`
          : `${verificacion.graves.length} problemas graves sin resolver: ${verificacion.graves[0].regla}.${sinPresupuesto ? ' No quedaba presupuesto para corregir.' : ''}`,
      });
      puntoGuardado = await guardarPunto({
        siguiente: 'seo',
        plan,
        ficha,
        research,
        grafico,
        mesa,
        borrador,
        verificacion: { problemas: verificacion.problemas, graves: verificacion.graves, verificador: verificacion.verificador, informe: verificacion.informe },
        rondas,
        aprobacion,
        analisis,
      });
    }

    // Autopublication is decided before SEO, because it changes the byline.
    let streak = 0;
    if (gh && plan.tipo === 'nota-de-datos' && config.autopublicacion.notas_de_datos) streak = await cleanStreak(gh);
    const provisional = mayAutopublish({ config, plan, verificacion, build: { ok: true }, streak });

    // SEO, files and the build.
    if (!isOn(config, 'seo')) throw new Stop('seo', 'parado', 'SEO apagado.');
    enCurso = 'seo';
    const s = await seo({ borrador, plan, articles, now, automated: provisional.ok && !dry, ejecucion, grafico: Boolean(grafico), visual: Boolean(analisis?.visual) });
    // The chart and visual files are kept only if the article shows them.
    const graficoFile = s.body.includes(`[grafico:${s.slug}]`) ? grafico : null;
    const visual = s.body.includes(`[visual:${s.slug}]`) ? visualFile(analisis, { slug: s.slug, edicion: plan.edicion, now }) : null;
    const files = filesFor(s.slug, plan.edicion);
    // What the reader will read, as it leaves SEO: the gate compares it with what Verification approved.
    const final = { titulo: s.data.title, descripcion: s.data.description, cuerpo: s.body };

    // An update of one of ours: the old piece keeps its text and sources and gets a dated note
    // linking the new one. Written before the build, so the build covers it too.
    let actualizacion = null;
    if (plan.seguimiento === 'actualizacion' && plan.pisa_a) {
      const old = articles.find((a) => a.slug === plan.pisa_a);
      if (old) {
        const ruta = `${contentDir(old.edicion)}/${old.slug}.md`;
        const antes = await readFile(join(ROOT, ruta), 'utf8');
        const despues = notaDeActualizacion({
          markdown: antes,
          fecha: today,
          que_cambia: old.edicion === 'es' ? `Hay información nueva sobre este asunto: «${final.titulo}».` : `There is newer reporting on this: “${final.titulo}”.`,
          nuevaRuta: articlePath(s.slug, plan.edicion),
          edicion: old.edicion,
        });
        actualizacion = { ruta, antes, despues };
        await writeFile(join(ROOT, ruta), despues, 'utf8');
      }
    }
    // The tracker: the analysis desk's proposals, reopened in their own documents by code,
    // go into the same PR as reviewable changes, each keeping the value it replaces.
    let infraCambio = null;
    if (analisis?.infra?.length) {
      const { confirmadas, fuera } = await confirmarPropuestas(analisis.infra, { now });
      for (const f of fuera) note(`Tracker: ${f.propuesta.campo} de «${f.propuesta.nombre}» se queda fuera: ${f.motivo}.`);
      const { infra: nuevo, cambios } = aplicarPropuestas(infra, confirmadas, { now, slug: plan.edicion === 'es' ? `es/${s.slug}` : s.slug });
      const { graves: malos } = validarInfra(nuevo, { entidades });
      if (malos.length) {
        note(`Tracker: no se toca (${malos[0]}).`);
        fase(h, 'tracker', { estado: 'bloqueado', nota: malos[0], now });
      } else if (cambios.length) {
        const ruta = 'content/infra/proyectos.json';
        const antes = await readFile(join(ROOT, ruta), 'utf8').catch(() => null);
        const despues = `${JSON.stringify(nuevo, null, 2)}\n`;
        await writeFile(join(ROOT, ruta), despues, 'utf8');
        infraCambio = { ruta, antes, despues, cambios };
        // The article shows the project's card from the same file the tracker and Terminal read.
        s.body = placeInfra(s.body, cambios[0].proyecto);
        final.cuerpo = s.body;
        fase(h, 'tracker', { nota: `${cambios.length} cambios confirmados en su documento${fuera.length ? `; ${fuera.length} fuera` : ''}.`, now });
      } else {
        fase(h, 'tracker', { estado: 'omitido', nota: fuera.length ? `Ningún dato confirmado: ${fuera[0].motivo}.` : 'Nada nuevo para el tracker.', now });
      }
    }
    const restaurar = async () => {
      if (actualizacion) await writeFile(join(ROOT, actualizacion.ruta), actualizacion.antes, 'utf8');
      if (infraCambio) {
        if (infraCambio.antes === null) await rm(join(ROOT, infraCambio.ruta), { force: true });
        else await writeFile(join(ROOT, infraCambio.ruta), infraCambio.antes, 'utf8');
      }
    };

    let puerta = null;
    const exp = () =>
      expediente({
        slug: s.slug,
        plan,
        ficha,
        verificacion,
        rondas,
        coste: budget.spentRun,
        modelo: config.modelo,
        modelos: modelosUsados(config),
        ejecucion,
        notas: research.notas,
        now,
        grafico: graficoFile,
        mesa,
        aprobacion,
        puerta,
        analisis,
        historia: h,
      });
    const write = () =>
      writeArticleFiles({ slug: s.slug, markdown: toMarkdown(s.body, s.data), expedienteJson: exp(), edicion: plan.edicion, grafico: graficoFile, visual });
    await write();
    const build = buildSite();
    puerta = puertaDePublicacion({ aprobacion, final, build });
    if (!puerta.listo && aprobacion.aprobada && huellaEditorial(final) !== aprobacion.huella) {
      // A relevant change after the approval: this version is checked again, or it does not go out ready.
      if (budget.canAfford('verificacion')) {
        enCurso = 'verificacion';
        note('El texto cambió después de verificarse: se verifica esta versión.');
        verificacion = await pagado('verificacion', () =>
          verificar({ ...ctx, borrador: { ...borrador, titulo: final.titulo, descripcion: final.descripcion, cuerpo: final.cuerpo }, urls: research.urls, trackers }),
        );
        aprobacion = aprobar({ borrador: final, verificacion, now });
        puerta = puertaDePublicacion({ aprobacion, final, build });
        fase(h, 'verificacion', { estado: aprobacion.aprobada ? 'ok' : 'bloqueado', nota: `Reverificada la versión ${aprobacion.huella}: ${puerta.motivo}`, usd: usdFase.verificacion, now });
      }
    }
    const bloqueado = !puerta.listo;
    if (bloqueado) {
      s.data.draft = true;
      s.data.author = EDITOR;
      delete s.data.automated;
      // A blocked piece does not touch the published one, nor the tracker.
      await restaurar();
      actualizacion = null;
      if (infraCambio) {
        s.body = placeInfra(s.body, null);
        final.cuerpo = s.body;
      }
      infraCambio = null;
    }
    const modifica = [];
    if (actualizacion) modifica.push({ ruta: actualizacion.ruta, que: 'una nota de actualización en el artículo anterior', dif: bloqueDif(actualizacion.antes, actualizacion.despues) });
    if (graficoFile) modifica.push({ ruta: files.grafico, que: 'los datos del gráfico', dif: '' });
    if (visual) modifica.push({ ruta: files.visual, que: `el visual «${visual.titulo}»`, dif: '' });
    if (infraCambio) {
      modifica.push({
        ruta: infraCambio.ruta,
        que: `el tracker de infraestructura de IA (${infraCambio.cambios.length} cambios)`,
        dif: [...lineasDeCambios(infraCambio.cambios), '', bloqueDif(infraCambio.antes ?? '', infraCambio.despues, { max: 80 })].join('\n'),
      });
    }
    fase(h, 'seo', { estado: build.ok ? 'ok' : 'bloqueado', nota: build.ok ? `${articlePath(s.slug, plan.edicion)} compila.` : 'El build falla con el artículo.', now });
    await write();
    record(state, {
      dep: 'seo',
      tipo: build.ok ? 'ok' : 'bloqueado',
      msg: build.ok ? `${plan.edicion === 'es' ? '/es' : ''}/${s.slug}/ compila.` : 'El build falla con el artículo.',
    });

    const auto = !bloqueado && mayAutopublish({ config, plan, verificacion, build, streak });
    const body = prBody({
      borrador: { ...borrador, titulo: final.titulo, descripcion: final.descripcion, cuerpo: final.cuerpo },
      plan,
      ficha,
      verificacion,
      coste: budget.spentRun,
      slug: s.slug,
      bloqueado,
      build,
      ejecucionUrl: ejecucion,
      automated: Boolean(auto?.ok) && !dry,
      mesa,
      puerta,
      modifica,
      analisis,
    });

    // Publicación.
    if (dry || !isOn(config, 'publicacion')) {
      const dir = await writeDryRun({ slug: s.slug, markdown: toMarkdown(s.body, s.data), expedienteJson: exp(), body, coverPath: s.image, grafico: graficoFile, visual });
      if (actualizacion) await writeFile(join(dir, `actualiza-${plan.pisa_a}.md`), actualizacion.despues, 'utf8');
      if (infraCambio) await writeFile(join(dir, 'infra-proyectos.json'), infraCambio.despues, 'utf8');
      for (const f of Object.values(files)) await rm(join(ROOT, f), { force: true });
      await restaurar();
      estadoHistoria(h, 'en_seco', { siguiente: 'Nada: era una prueba', motivo: puerta.motivo, slug: s.slug, huella: aprobacion.huella });
      fase(h, 'publicacion', { estado: 'omitido', nota: `En seco: ${puerta.listo ? 'saldría listo para revisar' : `saldría bloqueado (${puerta.motivo})`}.`, now });
      record(state, {
        dep: 'publicacion',
        tipo: 'ok',
        msg: `En seco: «${borrador.titulo}» guardado en ${dir.replace(`${ROOT}/`, '')} (no se abre PR). ${puerta.listo ? 'Saldría listo.' : `Saldría bloqueado: ${puerta.motivo}`}`,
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
      resultado = 'seco';
      return { ok: true, slug: s.slug, dry: true, puerta };
    }

    enCurso = 'publicacion';
    if (actualizacion) files.actualiza = actualizacion.ruta;
    if (infraCambio) files.infra = infraCambio.ruta;
    const opened = await openPull({
      gh,
      config,
      slug: s.slug,
      files,
      borrador: { ...borrador, titulo: final.titulo },
      body,
      bloqueado,
      nota: plan.tipo === 'nota-de-datos',
      edicion: plan.edicion,
      urgente: plan.tipo === 'urgente',
    });
    markSeen(state, conDuplicados([plan.clave, ...(urgente ? urgente.candidatos.map((c) => c.clave) : [])], found.candidatos));
    if (urgente && !opened.reutilizado) vigiaHoy(state, now).piezas += 1;
    // The week's flagship counts from the day its PR opens, blocked or not: one attempt a week.
    if (plan.insignia && !opened.reutilizado) state.insignias = [...(state.insignias ?? []), now.toISOString()].slice(-8);
    const target = opened.pull ?? opened.issue;
    estadoHistoria(h, bloqueado ? 'bloqueada' : 'lista', {
      siguiente: !opened.pull
        ? `GitHub no dejó abrir el PR: ábrelo desde la incidencia #${target.number} (un clic) y revísalo`
        : bloqueado
          ? 'Leer el motivo en el PR: arreglarlo a mano o cerrarlo'
          : 'Revisar y fusionar (publicar) o cerrar (descartar)',
      motivo: puerta.motivo,
      pr: target.number,
      url: target.html_url,
      slug: s.slug,
      huella: aprobacion.huella,
    });
    fase(h, 'publicacion', { estado: bloqueado ? 'bloqueado' : 'ok', nota: `${opened.reutilizado ? 'Ya existía' : 'Abierto'} #${target.number}.`, now });
    record(state, {
      dep: 'publicacion',
      tipo: bloqueado ? 'bloqueado' : 'ok',
      msg: opened.reutilizado
        ? `«${borrador.titulo}» ya tenía su PR (#${target.number}); no se abre otro.`
        : `${opened.pull ? 'PR' : 'Issue (Actions no puede abrir PR)'}${plan.tipo === 'urgente' ? ' de última hora' : ''} «${borrador.titulo}»${bloqueado ? ` — bloqueado: ${puerta.motivo}` : ''}.`,
      titulo: borrador.titulo,
      edicion: plan.edicion,
      pr: target.number,
      url: target.html_url,
      usd: coste,
    });
    note(`Publicación: ${target.html_url}`);
    await recovery.borrar().catch(() => {});
    puntoGuardado = '';

    if (opened.pull && !opened.reutilizado && auto?.ok) {
      await autopublish({ gh, pull: opened.pull, title: borrador.titulo });
      record(state, { dep: 'publicacion', tipo: 'ok', msg: `Nota de datos autopublicada (${auto.motivo}).`, pr: opened.pull.number, url: opened.pull.html_url });
      // A merge made with the Actions token does not trigger other workflows: distribute here.
      git(['pull', '--ff-only', 'origin', opened.pull.base.ref]);
      await distribuir({ config, gh, state, slugs: [s.slug], recienPublicados: [s.slug] });
    }
    resultado = 'pr';
    return { ok: true, slug: s.slug, pr: opened.pull?.number, puerta };
  } catch (err) {
    if (h?.estado === 'en_curso') {
      const recuperable = Boolean(puntoGuardado);
      if (err instanceof Stop) estadoHistoria(h, err.tipo === 'nada' ? 'descartada' : 'bloqueada', { siguiente: '', motivo: err.message });
      else if (err instanceof BudgetError) {
        estadoHistoria(h, 'bloqueada', { siguiente: recuperable ? `La próxima tirada la retoma en ${puntoGuardado} si el tope lo permite` : 'Esperar a que el tope lo permita', motivo: err.message });
      } else {
        estadoHistoria(h, 'error', { siguiente: recuperable ? `La próxima tirada la retoma en ${puntoGuardado}, sin repetir lo pagado` : 'Relanzar la tirada', motivo: `${err.name}: ${err.message}`.slice(0, 300) });
      }
      fase(h, enCurso, { estado: err instanceof Stop ? (err.tipo === 'nada' ? 'omitido' : 'bloqueado') : 'error', nota: err.message, now: new Date() });
    }
    if (err instanceof Stop) {
      record(state, { dep: err.dep, tipo: err.tipo, msg: err.message, ...(coste ? { usd: coste } : {}) });
      note(`${err.tipo === 'nada' ? 'Nada que hacer' : 'Parado'}: ${err.message}`);
      resultado = err.tipo;
      return { ok: true, stop: err.message };
    }
    if (err instanceof BudgetError) {
      record(state, { dep: enCurso, tipo: 'parado', msg: err.message, ...(coste ? { usd: coste } : {}) });
      note(`Gasto: ${err.message}`);
      resultado = 'parado';
      return { ok: true, stop: err.message };
    }
    record(state, { dep: enCurso, tipo: 'error', msg: `${err.name}: ${err.message}`.slice(0, 400), ...(coste ? { usd: coste } : {}) });
    note(`Error: ${err.stack ?? err.message}`);
    return { ok: false, error: err };
  } finally {
    // Only a real run answers for the day: a dry run afterwards must not reopen it.
    if (!urgente && !dry) state.tirada_real = { t: now.toISOString(), resultado };
    if (dry) for (const e of state.eventos.slice(desde)) e.seco = true;
    if (gh && pendientes !== null) pendientes = await gh.porRevisar(LABEL).catch(() => pendientes);
    // The Editor de guardia: what needs Lucas, and why.
    state.guardia = guardia(state, { pendientes, spent: spentThisMonth(state, new Date()), cap: config.gasto.tope_mensual_usd, now: new Date() });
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
  const result = await tirada({
    ...values,
    seco: values.seco || process.env.OFICINA_SECO === 'true',
    tema: values.tema || process.env.OFICINA_TEMA || '',
    programada: process.env.OFICINA_PROGRAMADA === 'true',
  });
  if (!result.ok) process.exitCode = 1;
}
