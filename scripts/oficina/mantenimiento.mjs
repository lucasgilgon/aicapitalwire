#!/usr/bin/env node
/**
 * Mantenimiento — once a week, looks after what is already published.
 *
 *   1. Stale data: an article that embeds one of our trackers, written when
 *      the tracker said X, while the tracker now says something far from X.
 *      The office proposes a dated update, in the archive's own way (see the
 *      Iran/oil piece): a note at the top, a section "Update, <date>" before
 *      the FAQ, the original text left as it was. Every number in the update
 *      comes from the tracker or from the article itself. One per week, as a
 *      pull request; Lucas merges or closes it.
 *   2. Dead links: every external link of the archive is fetched; the ones
 *      that are gone (404/410) are listed on the board for fixing by hand.
 *   3. Changed sources (the follow-up desk, lib/seguimiento.mjs): the
 *      passages the Mesa recorded for recent pieces are opened again. When a
 *      document now says something else (other figures, or the passage is
 *      gone), an issue proposes a correction or an update, with before and
 *      after, each dated and referenced. Nothing changes on the site until
 *      Lucas commissions it, and the commission goes through the Mesa and
 *      Verification like any piece. Follow-ups that fall due are listed too.
 *
 *   node scripts/oficina/mantenimiento.mjs [--seco]
 */

import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { isOn, loadConfig, modeloDe, ROOT } from './lib/config.mjs';
import { addSpend, markSeen, openState, record, spentThisMonth, wasSeen } from './lib/estado.mjs';
import { Budget, BudgetError } from './lib/gasto.mjs';
import { configureBotIdentity, git, github } from './lib/github.mjs';
import { loadAllArticles, loadArticles, loadTrackers, SITE_URL, valueAt } from './lib/contenido.mjs';
import { cargarExpedientes, propuestaDeRevision, revisarFuentes, seguimientosVigentes } from './lib/seguimiento.mjs';
import { thresholdFor } from './lib/fuentes.mjs';
import { ask, bool, obj, str } from './lib/llm.mjs';
import { unsupportedFigures } from './lib/cifras.mjs';
import { articleText, linksIn, longDate, normalizeUrl } from './lib/texto.mjs';
import { LABEL } from './publicacion.mjs';
import { renderDashboard, runUrl, stepSummary } from './direccion.mjs';
import { trackerFacts } from './investigacion.mjs';
import { HOUSE_RULES } from './lib/formato.mjs';
import { esProgramada, reciente, VENTANAS } from './lib/reloj.mjs';

export const LABEL_MAINT = 'oficina:mantenimiento';
export const LABEL_FUENTE = 'oficina:fuente-cambiada';
const MAX_PROPUESTAS = 2;

/**
 * How far each embedded tracker has moved since the article was written or
 * last updated. Relative move for level series; for series the config
 * thresholds in points (rates, inflation), twice that threshold.
 */
export function staleness({ articles, trackers, config, now = new Date() }) {
  const bySlug = new Map(trackers.map((t) => [t.slug, t]));
  const minDays = config.mantenimiento.dias_desde_ultima_revision;
  const out = [];
  for (const a of articles) {
    if (a.draft || a.automated || !a.charts.length) continue;
    const ref = a.updatedDate ?? a.pubDate;
    const days = (now - new Date(ref)) / 864e5;
    if (days < minDays) continue;
    const moves = [];
    for (const slug of new Set(a.charts)) {
      const t = bySlug.get(slug);
      if (!t?.series.length) continue;
      const then = valueAt(t.series, ref);
      const latest = t.series.at(-1);
      if (!then || then.date === latest.date) continue;
      const delta = latest.value - then.value;
      const rel = then.value === 0 ? Infinity : Math.abs(delta / then.value);
      const u = thresholdFor(config, slug);
      const moved = u.absoluto !== undefined ? Math.abs(delta) >= 2 * u.absoluto : rel >= config.mantenimiento.umbral_cambio;
      if (moved) moves.push({ tracker: t, then, latest, delta, rel });
    }
    if (moves.length) {
      out.push({
        article: a,
        moves,
        score: Math.max(...moves.map((m) => (Number.isFinite(m.rel) ? m.rel : 1))),
        motivo: moves
          .map((m) => `${m.tracker.title} ${m.then.value} → ${m.latest.value} ${m.tracker.unit} (${m.then.date} → ${m.latest.date})`)
          .join('; '),
      });
    }
  }
  return out.sort((x, y) => y.score - x.score);
}

/** Every external link of the archive, fetched once, eight at a time. */
export async function deadLinks(articles, { concurrency = 8, max = 400 } = {}) {
  const where = new Map();
  for (const a of articles.filter((x) => !x.draft)) {
    for (const href of linksIn(a.body)) {
      if (!/^https?:\/\//.test(href) || href.startsWith(SITE_URL)) continue;
      const k = normalizeUrl(href);
      if (!where.has(k)) where.set(k, { url: href, slugs: [] });
      where.get(k).slugs.push(a.slug);
    }
  }
  const queue = [...where.values()].slice(0, max);
  const dead = [];
  async function worker() {
    while (queue.length) {
      const item = queue.shift();
      try {
        const res = await fetch(item.url, {
          redirect: 'follow',
          signal: AbortSignal.timeout(15000),
          headers: { 'User-Agent': 'Mozilla/5.0 (compatible; AICapitalWireLinkCheck/1.0)' },
        });
        res.body?.cancel?.();
        if (res.status === 404 || res.status === 410) for (const slug of item.slugs) dead.push({ slug, url: item.url, status: res.status });
      } catch {
        // Timeouts and refusals are not proof a page is gone.
      }
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));
  return { dead, checked: Math.min(where.size, max) };
}

/** One dated update of one article: the article goes in whole, the answer is a short section. */
const MAX_USD_PER_UPDATE = 0.25;

const UPDATE_SCHEMA = obj({
  nota_superior: str('One or two sentences for the top of the article, starting with what changed; no heading'),
  titulo_seccion: str('Heading for the update section, without the date, e.g. "What the Data Shows Now"'),
  seccion: str('The update section body in Markdown, 150–400 words, no heading'),
  cambia_la_tesis: bool('True if the new data undercuts the article\'s main argument'),
  resumen_para_revisor: str('En español, 2–4 frases para Lucas'),
});

const UPDATE_SYSTEM = `
You maintain the archive of AI Capital Wire. An article embeds one of our data trackers, and the data has moved a long way since it was written. Write a dated update, as the publication does: a short note for the top and a section that sets out what the data says now against what the article said.

${HOUSE_RULES}

Specific to updates:
- The original text stays as it was; you only add. Do not rewrite the argument.
- Every figure you write comes from the tracker readings given or is quoted from the article itself.
- If the data now contradicts the article's argument, say so plainly, as the archive does ("That call was wrong"). If it does not, say what still holds.
- No links except, optionally, our tracker page given to you.
`.trim();

export function insertUpdate(body, { dateLabel, nota, titulo, seccion }) {
  const top = `**Update, ${dateLabel}.** ${nota.trim()}\n\n* * *\n\n`;
  const section = `## Update, ${dateLabel}: ${titulo.trim()}\n\n${seccion.trim()}\n\n`;
  const lines = body.replace(/^\n+/, '').split('\n');
  let at = lines.findIndex((l) => /^##\s+(?:FAQ|Frequently Asked Questions)\b/i.test(l));
  if (at < 0) at = lines.findIndex((l) => l.includes('class="sources"'));
  if (at < 0) at = lines.findIndex((l) => l.includes('class="disclosure"'));
  const withSection = at < 0 ? `${lines.join('\n').trimEnd()}\n\n${section}` : [...lines.slice(0, at), section.trimEnd(), '', ...lines.slice(at)].join('\n');
  return `\n${top}${withSection.trim()}\n`;
}

/**
 * The article file with the update in it. The front matter is edited as text —
 * one `updatedDate` line — so the pull request shows only what changed, not
 * the whole header re-serialised.
 */
export function withUpdate(raw, { iso, dateLabel, nota, titulo, seccion }) {
  const m = /^---\n([\s\S]*?)\n---\n/.exec(raw);
  if (!m) throw new Error('El artículo no tiene front matter');
  let fm = m[1];
  if (/^updatedDate:.*$/m.test(fm)) fm = fm.replace(/^updatedDate:.*$/m, `updatedDate: "${iso}"`);
  else if (/^pubDate:.*$/m.test(fm)) fm = fm.replace(/^(pubDate:.*)$/m, `$1\nupdatedDate: "${iso}"`);
  else fm = `${fm}\nupdatedDate: "${iso}"`;
  const body = raw.slice(m[0].length);
  return `---\n${fm}\n---\n${insertUpdate(body, { dateLabel, nota, titulo, seccion })}`;
}

async function proposeUpdate({ config, budget, gh, item, now, seco }) {
  const a = item.article;
  const facts = item.moves.flatMap((m, i) => trackerFacts(m.tracker, { prefix: `t${i}_` }).concat([
    {
      id: `t${i}_ref`,
      afirmacion: `Reading of ${m.tracker.title} when the article was written or last updated.`,
      cifra: `${m.then.value} ${m.tracker.unit}`,
      fecha_dato: m.then.date,
      fuente_url: m.tracker.source?.url ?? '',
      fuente_nombre: m.tracker.source?.name ?? '',
      primaria: true,
      cita: `${m.then.date}: ${m.then.value}`,
    },
  ]));
  const { json, usd } = await ask({
    label: 'Mantenimiento',
    model: modeloDe(config, 'mantenimiento'),
    budget,
    system: UPDATE_SYSTEM,
    user: [
      `Today is ${now.toISOString().slice(0, 10)}.`,
      `Tracker readings (JSON):\n${JSON.stringify(facts, null, 1)}`,
      `Our tracker pages: ${item.moves.map((m) => `/trackers/${m.tracker.slug}/`).join(', ')}`,
      `<article slug="${a.slug}" written="${(a.updatedDate ?? a.pubDate).slice(0, 10)}">\n# ${a.title}\n\n${a.body}\n</article>`,
    ].join('\n\n'),
    effort: 'medium',
    schema: UPDATE_SCHEMA,
    maxUsd: MAX_USD_PER_UPDATE,
    minOutputTokens: 3000,
    maxTokens: 12000,
  });

  // Deterministic check: numbers from the tracker or the article only, links only to our tracker pages.
  const evidence = [...facts.flatMap((f) => [f.cifra, f.cita, f.fecha_dato]), articleText(a.body)];
  const added = `${json.nota_superior}\n\n${json.seccion}`;
  const problems = unsupportedFigures(articleText(added), evidence).map((f) => `cifra sin fuente: ${f.cifra} — «${f.contexto}»`);
  for (const href of linksIn(added)) if (!/^\/trackers\/[a-z0-9-]+\/$/.test(href)) problems.push(`enlace no permitido: ${href}`);
  if (problems.length) return { blocked: problems, usd };

  const dateLabel = longDate(now);
  const markdown = withUpdate(a.raw, {
    iso: now.toISOString(),
    dateLabel,
    nota: json.nota_superior,
    titulo: json.titulo_seccion,
    seccion: json.seccion,
  });
  if (seco) return { markdown, json, usd };

  const branch = `oficina/mantenimiento-${a.slug}`.slice(0, 120);
  const current = git(['rev-parse', '--abbrev-ref', 'HEAD']);
  const base = current !== 'HEAD' ? current : process.env.GITHUB_REF_NAME || 'main';
  configureBotIdentity();
  git(['checkout', '-b', branch]);
  await writeFile(a.path, markdown, 'utf8');
  git(['add', a.path]);
  git(['commit', '-m', `Mantenimiento: actualización de ${a.slug}`]);
  git(['push', '-u', 'origin', branch]);
  git(['checkout', base]);

  await gh.ensureLabel(LABEL, 'a6ff00', 'Propuesto por la oficina editorial');
  await gh.ensureLabel(LABEL_MAINT, 'fbca04', 'Actualización de un artículo publicado');
  const pull = await gh.createPull({
    title: `Actualización: ${a.title}`,
    head: branch,
    base,
    body: [
      `Los datos de este artículo se han movido desde que se escribió: ${item.motivo}.`,
      '',
      json.resumen_para_revisor,
      '',
      json.cambia_la_tesis ? '> ⚠️ El redactor cree que los datos nuevos **contradicen la tesis** del artículo. Si es así y era una afirmación material, añade también una entrada en `src/lib/corrections.ts`.' : '',
      '',
      `Se añade una nota arriba y una sección «Update, ${dateLabel}» antes de las preguntas frecuentes; el texto original no se toca. \`updatedDate\` pasa a hoy.`,
      '',
      `Fusionar = publicar la actualización. Cerrar = dejarlo como está (no se volverá a proponer hasta que el dato vuelva a moverse).`,
    ].join('\n'),
  });
  await gh.addLabels(pull.number, [LABEL, LABEL_MAINT]);
  return { pull, json, usd };
}

/**
 * The documents recent pieces rest on, opened again; a material change opens
 * one reviewable issue (two per run at most, each once).
 */
export async function fuentesCambiadas({ gh, state, now = new Date(), dry = false, fetchText, expedientes, articulos }) {
  expedientes ??= await cargarExpedientes();
  articulos ??= await loadAllArticles();
  const publicados = new Set(articulos.filter((a) => !a.draft).map((a) => `${a.edicion}:${a.slug}`));
  const r = await revisarFuentes({ expedientes, publicados, fetchText, now });
  const vencen = seguimientosVigentes(state, now).filter((x) => x.vence);
  state.mantenimiento = { ...(state.mantenimiento ?? {}), fuentes: { revisadas: r.revisadas, cambiadas: r.cambios.length, sin_abrir: r.sinAbrir.slice(0, 8) }, seguimientos_vencidos: vencen.map((x) => ({ tema: x.tema, proximo_dato: x.proximo_dato, fecha: x.fecha })) };
  record(state, {
    dep: 'mantenimiento',
    tipo: r.cambios.length ? 'aviso' : 'ok',
    msg: `Fuentes reabiertas: ${r.revisadas}; cambiadas: ${r.cambios.length}; sin abrir: ${r.sinAbrir.length}.${vencen.length ? ` Seguimientos que vencen: ${vencen.length}.` : ''}`,
  });
  const abiertas = [];
  for (const c of r.cambios.filter((x) => !wasSeen(state, x.clave)).slice(0, MAX_PROPUESTAS)) {
    const body = propuestaDeRevision(c, { siteUrl: SITE_URL });
    const title = `Revisar ${c.edicion === 'es' ? '/es' : ''}/${c.slug}/: la fuente ya no dice lo mismo`;
    if (dry || !gh) {
      await mkdir(join(ROOT, 'oficina-salida'), { recursive: true });
      await writeFile(join(ROOT, 'oficina-salida', `fuente-cambiada-${c.slug}.md`), `# ${title}\n\n${body}\n`, 'utf8');
      abiertas.push({ titulo: title });
      continue;
    }
    await gh.ensureLabel(LABEL_FUENTE, 'd93f0b', 'Una fuente de un artículo publicado cambió: corrección o actualización');
    const issue = await gh.createIssue({ title, body, labels: [LABEL, LABEL_MAINT, LABEL_FUENTE] });
    markSeen(state, [c.clave]);
    record(state, { dep: 'mantenimiento', tipo: 'aviso', msg: `Fuente cambiada en «${c.titulo}»: propuesta de revisión.`, pr: issue.number, url: issue.html_url });
    abiertas.push({ titulo: title, numero: issue.number, url: issue.html_url });
    state.revisiones = [...(state.revisiones ?? []), { numero: issue.number, titulo: c.titulo, url: issue.html_url, t: now.toISOString() }].slice(-10);
  }
  return { ...r, abiertas, vencen };
}

export async function mantenimiento({ seco = false, programada = false } = {}) {
  const config = await loadConfig();
  const gh = github();
  const dry = seco || !gh;
  const store = await openState(gh, { assignee: config.revisor });
  const { state } = store;
  const now = new Date();
  // The other clock already ran this week's review: nothing to do, and nothing written to the board.
  if (programada && reciente(state.mantenimiento?.t, VENTANAS.mantenimiento, now)) {
    console.log(`Mantenimiento: nada, ya revisó a las ${state.mantenimiento.t.slice(11, 16)} UTC del ${state.mantenimiento.t.slice(0, 10)}.`);
    return { ok: true };
  }
  let pendientes = null;
  let ok = true;

  try {
    if (!isOn(config, 'mantenimiento')) {
      record(state, { dep: 'mantenimiento', tipo: 'parado', msg: config.pausa ? 'Oficina en pausa.' : 'Mantenimiento apagado.' });
      return { ok };
    }
    const [articles, trackers] = await Promise.all([loadArticles(), loadTrackers()]);
    const stale = staleness({ articles, trackers, config, now });
    const links = await deadLinks(articles);
    state.mantenimiento = {
      ...(state.mantenimiento ?? {}),
      t: now.toISOString(),
      obsoletos: stale.map((s) => ({ slug: s.article.slug, titulo: s.article.title, motivo: s.motivo })),
      enlaces_rotos: links.dead,
    };
    record(state, {
      dep: 'mantenimiento',
      tipo: 'ok',
      msg: `${stale.length} artículos con datos desfasados; ${links.dead.length} enlaces rotos de ${links.checked} comprobados.`,
    });

    await fuentesCambiadas({ gh, state, now, dry });

    if (gh) pendientes = await gh.openPullsWithLabel(LABEL);
    const openMaint = (pendientes ?? []).filter((p) => p.labels.some((l) => l.name === LABEL_MAINT));
    const key = (s) => `mant:${s.article.slug}:${s.moves.map((m) => m.latest.date).join(',')}`;
    const next = stale.find((s) => !wasSeen(state, key(s)));
    if (!next) return { ok };
    if (openMaint.length && !dry) {
      record(state, { dep: 'mantenimiento', tipo: 'nada', msg: 'Ya hay una actualización esperando revisión.' });
      return { ok };
    }
    if (!process.env.ANTHROPIC_API_KEY) {
      record(state, { dep: 'mantenimiento', tipo: 'parado', msg: `Sin ANTHROPIC_API_KEY: no se redacta la actualización de /${next.article.slug}/.` });
      return { ok };
    }
    const budget = new Budget({
      monthlyCap: config.gasto.tope_mensual_usd,
      runCap: Math.min(config.gasto.tope_por_articulo_usd, 1),
      spentMonth: spentThisMonth(state, now),
      onSpend: (usd, o) => addSpend(state, usd, now, o),
    });
    const r = await proposeUpdate({ config, budget, gh, item: next, now, seco: dry });
    if (r.blocked) {
      record(state, { dep: 'mantenimiento', tipo: 'bloqueado', msg: `Actualización de /${next.article.slug}/ descartada: ${r.blocked[0]}`, usd: r.usd });
    } else if (dry) {
      await mkdir(join(ROOT, 'oficina-salida'), { recursive: true });
      await writeFile(join(ROOT, 'oficina-salida', `mantenimiento-${next.article.slug}.md`), r.markdown, 'utf8');
      record(state, { dep: 'mantenimiento', tipo: 'ok', msg: `En seco: actualización de /${next.article.slug}/ en oficina-salida/.`, usd: r.usd });
    } else {
      markSeen(state, [key(next)]);
      record(state, { dep: 'mantenimiento', tipo: 'ok', msg: `PR de actualización: «${next.article.title}».`, pr: r.pull.number, url: r.pull.html_url, usd: r.usd });
    }
  } catch (err) {
    if (err instanceof BudgetError) record(state, { dep: 'mantenimiento', tipo: 'parado', msg: err.message });
    else {
      ok = false;
      record(state, { dep: 'mantenimiento', tipo: 'error', msg: err.message.slice(0, 300) });
      console.error(err);
    }
  } finally {
    if (gh) pendientes = await gh.porRevisar(LABEL).catch(() => pendientes);
    await store.save(renderDashboard(state, config, { pendientes, ejecucionUrl: runUrl() }));
    const m = state.mantenimiento;
    if (m) {
      await stepSummary(
        `# Mantenimiento\n\nDatos desfasados:\n${m.obsoletos.map((o) => `- ${o.slug}: ${o.motivo}`).join('\n') || '- ninguno'}\n\nEnlaces rotos:\n${m.enlaces_rotos.map((e) => `- ${e.slug}: ${e.url} (${e.status})`).join('\n') || '- ninguno'}`,
      );
    }
  }
  return { ok };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values } = parseArgs({ options: { seco: { type: 'boolean', default: false } } });
  const r = await mantenimiento({ seco: values.seco || process.env.OFICINA_SECO === 'true', programada: esProgramada() });
  if (!r.ok) process.exitCode = 1;
}
