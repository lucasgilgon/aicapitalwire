/**
 * Publicación — hands the finished article to Lucas. It never publishes on
 * its own (with one narrow, switched-off exception: data notes, below).
 *
 * The hand-over is a pull request: the article, its cover and its file
 * ("expediente": plan, fact sheet, verification) on a branch, with a body in
 * Spanish that says what the piece is, where it comes from and what
 * Verification found. Merge = publish; close = discard. Vercel builds a
 * preview of the branch, so the article can be read as it will look.
 *
 * A blocked article (a grave problem left after the correction round, or a
 * failed build) still goes up, with `draft: true` in its front matter so that
 * merging it by mistake publishes nothing, and the list of problems on top.
 *
 * Dry runs ("en seco") write the same files to `oficina-salida/` and stop.
 */

import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ROOT } from './lib/config.mjs';
import { configureBotIdentity, git, isBotCommit } from './lib/github.mjs';
import { clip } from './lib/texto.mjs';
import { articleUrl, contentDir } from './lib/contenido.mjs';

export const LABEL = 'oficina';
export const LABEL_BLOCKED = 'oficina:bloqueado';
export const LABEL_AUTO = 'oficina:autopublicado';
export const LABEL_DATA = 'oficina:nota-de-datos';
export const LABEL_ES = 'oficina:es';
export const LABEL_URGENT = 'oficina:urgente';

/** Paths of the files one article adds, relative to the repo root. */
export const filesFor = (slug, edicion = 'en') => ({
  article: `${contentDir(edicion)}/${slug}.md`,
  cover: `public/images/${slug}.webp`,
  expediente: `oficina/expedientes/${slug}.json`,
  // Only when the piece has an official-data chart.
  grafico: `content/graficos/${slug}.json`,
});

/** The pull request's title: what Lucas sees in the notification. */
export function pullTitle({ titulo, bloqueado, urgente, edicion }) {
  if (bloqueado) return `⛔ [bloqueado] ${titulo}`;
  if (urgente) return `🔴 ${edicion === 'es' ? 'Última hora' : 'Breaking'}: ${titulo}`;
  return titulo;
}

export function expediente({ slug, plan, ficha, verificacion, rondas, coste, modelo, modelos = null, ejecucion, notas, now, grafico = null }) {
  return {
    version: 1,
    slug,
    creado: now.toISOString(),
    modelo,
    ...(modelos ? { modelos } : {}),
    ejecucion,
    coste_usd: Math.round(coste * 100) / 100,
    plan: { ...plan, candidato: plan.candidato ?? null },
    ficha,
    verificacion: {
      graves: verificacion.graves,
      problemas: verificacion.problemas,
      verificador: verificacion.verificador,
      rondas_de_correccion: rondas,
    },
    grafico: grafico ? { serie: grafico.serie, fuente: grafico.fuente, consultado: grafico.consultado, ultimo: grafico.puntos.at(-1) } : null,
    notas_de_investigacion: clip(notas ?? '', 30000),
  };
}

export async function writeArticleFiles({ slug, markdown, expedienteJson, edicion = 'en', grafico = null }) {
  const f = filesFor(slug, edicion);
  await mkdir(join(ROOT, 'oficina/expedientes'), { recursive: true });
  await mkdir(join(ROOT, contentDir(edicion)), { recursive: true });
  await writeFile(join(ROOT, f.article), markdown, 'utf8');
  await writeFile(join(ROOT, f.expediente), `${JSON.stringify(expedienteJson, null, 2)}\n`, 'utf8');
  if (grafico) {
    await mkdir(join(ROOT, 'content/graficos'), { recursive: true });
    await writeFile(join(ROOT, f.grafico), `${JSON.stringify(grafico, null, 2)}\n`, 'utf8');
  }
  return f;
}

/** `next build` on the tree with the new article in it. The site must still build. */
export function buildSite() {
  try {
    execFileSync('npm', ['run', 'build'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });
    return { ok: true, log: '' };
  } catch (err) {
    const log = `${err.stdout ?? ''}\n${err.stderr ?? ''}`.trim();
    return { ok: false, log: log.slice(-4000) };
  }
}

const icon = (gravedad) => (gravedad === 'grave' ? '⛔' : '⚠️');

export function prBody({ borrador, plan, ficha, verificacion, coste, slug, bloqueado, build, ejecucionUrl, automated }) {
  const primarias = ficha.hechos.filter((h) => h.primaria).length;
  const fuentes = [...new Map(ficha.hechos.map((h) => [h.fuente_url, h.fuente_nombre])).entries()];
  const problemas = verificacion.problemas;
  const urgente = plan.tipo === 'urgente';
  const lines = [
    urgente && !bloqueado
      ? '> 🔴 **Última hora.** Una pieza corta sobre algo que acaba de pasar: cuanto antes la fusiones, más vale. Si llega tarde o no te convence, ciérrala.\n'
      : '',
    bloqueado
      ? '> ⛔ **Bloqueado.** Verificación ha encontrado problemas graves que la ronda de corrección no ha resuelto. El artículo lleva `draft: true`: aunque lo fusiones, no se publica. Si lo arreglas tú, cambia `draft: true` por `draft: false` antes de fusionar, o cierra el PR.'
      : automated
        ? '> 🤖 **Nota de datos autopublicada** (interruptor `autopublicacion.notas_de_datos`). La oficina la ha fusionado sola; si algo está mal, revierte el commit.'
        : '> ✅ **Listo para revisar.** Fusionar (Squash and merge) = publicar. Cerrar = descartar.',
    '',
    `## ${borrador.titulo}`,
    '',
    `_${borrador.descripcion}_`,
    '',
    borrador.resumen_para_revisor,
    '',
    '| | |',
    '| --- | --- |',
    `| Tipo | ${plan.tipo} · ${plan.categoria} · edición ${plan.edicion === 'es' ? 'española (/es/)' : 'inglesa'} |`,
    plan.candidato
      ? `| Lo disparó | [${plan.candidato.titulo.replace(/\|/g, '/')}](${plan.candidato.post_url ?? plan.candidato.url}) (${plan.candidato.fuente})${plan.candidato.motivo ? ` — ${plan.candidato.motivo.replace(/\|/g, '/')}` : ''} |`
      : `| Lo disparó | ${plan.clave === 'manual' ? 'Tema pedido a mano' : 'Idea propia de Planificación'} |`,
    `| Por qué hoy | ${plan.motivo_es.replace(/\|/g, '/')} |`,
    `| Ficha | ${ficha.hechos.length} hechos (${primarias} de fuente primaria), ${ficha.calculos.length} cálculos${ficha.descartados ? `, ${ficha.descartados} descartados por no tener fuente comprobable` : ''} |`,
    `| Verificación | ${verificacion.graves.length ? `⛔ ${verificacion.graves.length} graves` : '✅ sin graves'}, ${problemas.length - verificacion.graves.length} avisos |`,
    `| Build | ${build.ok ? '✅ compila' : '⛔ no compila'} |`,
    `| Coste | ${coste.toFixed(2)} $ |`,
    `| URL al publicar | ${articleUrl(slug, plan.edicion)} |`,
    '',
  ];
  if (!bloqueado && !automated) {
    lines.push(
      '### Antes de fusionar',
      '',
      '- [ ] Léelo en la vista previa de Vercel (el enlace aparece en este PR cuando Vercel termina) o en «Files changed».',
      '- [ ] Mira las cifras de los avisos de abajo, si hay.',
      '- [ ] Si quieres cambiar algo, edítalo aquí mismo (lápiz en «Files changed»). La oficina no vuelve a tocar este PR.',
      '',
    );
  }
  if (problemas.length) {
    lines.push('### Lo que ha encontrado Verificación', '');
    for (const p of problemas) lines.push(`- ${icon(p.gravedad)} **${p.regla}**: ${p.detalle}`);
    lines.push('');
  }
  if (!build.ok) lines.push('### Error de build', '', '```', build.log.slice(-3000), '```', '');
  if (ficha.lagunas.length) {
    lines.push('### Lo que la investigación no pudo confirmar', '', ...ficha.lagunas.map((l) => `- ${l}`), '');
  }
  lines.push(
    '<details><summary>Fuentes de la ficha</summary>',
    '',
    ...fuentes.map(([url, name]) => `- [${name}](${url})`),
    '',
    '</details>',
    '',
    `Expediente completo (plan, ficha, verificación): \`oficina/expedientes/${slug}.json\`.` +
      (ejecucionUrl ? ` Ejecución: ${ejecucionUrl}` : ''),
    '',
    '<sub>Escrito por la oficina editorial con Claude. Lo publica quien lo fusiona.</sub>',
  );
  return lines.join('\n');
}

/**
 * Commits the article to its own branch and opens the pull request. If the
 * repository does not let Actions open pull requests, opens an issue with the
 * link to open it by hand instead — the branch is pushed either way.
 */
export async function openPull({ gh, config, slug, files, borrador, body, bloqueado, nota, edicion = 'en', urgente = false }) {
  const branch = `oficina/${slug}`;
  // Actions checks out the branch the workflow ran on; locally, whatever is checked out.
  const current = git(['rev-parse', '--abbrev-ref', 'HEAD']);
  const base = current !== 'HEAD' ? current : process.env.GITHUB_REF_NAME || 'main';
  configureBotIdentity();
  git(['checkout', '-b', branch]);
  git(['add', ...Object.values(files).filter((f) => existsSync(join(ROOT, f)))]);
  git(['commit', '-m', `${bloqueado ? '[bloqueado] ' : ''}Oficina: ${borrador.titulo}`]);
  git(['push', '-u', 'origin', branch]);
  git(['checkout', base]);

  await gh.ensureLabel(LABEL, 'a6ff00', 'Propuesto por la oficina editorial');
  const labels = [LABEL];
  if (bloqueado) {
    await gh.ensureLabel(LABEL_BLOCKED, 'b60205', 'La oficina lo ha bloqueado: no publicar tal cual');
    labels.push(LABEL_BLOCKED);
  }
  if (nota) {
    await gh.ensureLabel(LABEL_DATA, '0e8a16', 'Nota de datos de un tracker');
    labels.push(LABEL_DATA);
  }
  if (edicion === 'es') {
    await gh.ensureLabel(LABEL_ES, 'c60b1e', 'Edición en español (/es/)');
    labels.push(LABEL_ES);
  }
  if (urgente) {
    await gh.ensureLabel(LABEL_URGENT, 'ff4d4d', 'Última hora: cuanto antes, mejor');
    labels.push(LABEL_URGENT);
  }

  const title = pullTitle({ titulo: borrador.titulo, bloqueado, urgente, edicion });
  let pull;
  try {
    pull = await gh.createPull({ title, head: branch, base, body, draft: bloqueado, maintainer_can_modify: true });
  } catch (err) {
    // Draft PRs are not available on private repos of a free account.
    if (err.status === 422 && bloqueado) {
      pull = await gh.createPull({ title, head: branch, base, body });
    } else if (err.status === 403) {
      const compare = `${gh.webUrl}/compare/${base}...${encodeURIComponent(branch)}?expand=1`;
      const issue = await gh.createIssue({
        title: `Artículo listo: ${borrador.titulo}`,
        body:
          `GitHub no deja a la oficina abrir pull requests (Settings → Actions → General → Workflow permissions → «Allow GitHub Actions to create and approve pull requests»).\n\n` +
          `La rama está subida. Ábrelo tú aquí: ${compare}\n\n---\n\n${body}`,
        labels,
      });
      return { pull: null, issue, branch };
    } else {
      throw err;
    }
  }
  await gh.addLabels(pull.number, labels);
  if (config.revisor) {
    try {
      await gh.requestReviewers(pull.number, [config.revisor]);
    } catch {
      // The author of the repo cannot always be requested as reviewer of a bot PR; the label is enough.
    }
    // Assigned as well: an assignment notifies even where a review request
    // cannot be made, which is what makes the phone ring for breaking news.
    try {
      await gh.addAssignees(pull.number, [config.revisor]);
    } catch {
      // Not fatal: the review request and the label are still there.
    }
  }
  return { pull, issue: null, branch };
}

/** The dry-run equivalent: the same files and the PR body, in a folder the workflow uploads. */
export async function writeDryRun({ slug, markdown, expedienteJson, body, coverPath, grafico = null }) {
  const dir = join(ROOT, 'oficina-salida', slug);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, `${slug}.md`), markdown, 'utf8');
  await writeFile(join(dir, 'expediente.json'), `${JSON.stringify(expedienteJson, null, 2)}\n`, 'utf8');
  await writeFile(join(dir, 'PR.md'), body, 'utf8');
  if (grafico) await writeFile(join(dir, 'grafico.json'), `${JSON.stringify(grafico, null, 2)}\n`, 'utf8');
  if (coverPath) execFileSync('cp', [join(ROOT, 'public', coverPath), join(dir, 'portada.webp')]);
  return dir;
}

/**
 * How many of the office's most recent pull requests Lucas merged exactly as
 * the office wrote them: no commit of his own on the branch. Counting stops at
 * the first one he edited or closed without merging. Pull requests the office
 * merged itself neither count nor break the streak.
 */
export async function cleanStreak(gh) {
  const closed = await gh.recentClosedPulls(LABEL, 2);
  const ordered = closed
    .filter((p) => !p.labels.some((l) => l.name === LABEL_AUTO || l.name === LABEL_BLOCKED))
    .sort((a, b) => Date.parse(b.closed_at) - Date.parse(a.closed_at));
  let streak = 0;
  for (const p of ordered) {
    if (!p.merged_at) break;
    const commits = await gh.pullCommits(p.number);
    if (!commits.every(isBotCommit)) break;
    streak += 1;
  }
  return streak;
}

/**
 * Data notes only, and only when the switch is on, the streak is long enough
 * and the note passed every check without a single warning.
 */
export function mayAutopublish({ config, plan, verificacion, build, streak }) {
  if (plan.tipo !== 'nota-de-datos') return { ok: false, motivo: 'solo las notas de datos se autopublican' };
  if (!config.autopublicacion.notas_de_datos) return { ok: false, motivo: 'el interruptor está apagado' };
  if (streak < config.autopublicacion.racha_minima) {
    return { ok: false, motivo: `racha de ${streak} de ${config.autopublicacion.racha_minima} PR fusionados sin tocar` };
  }
  if (!build.ok || verificacion.problemas.length) return { ok: false, motivo: 'tiene avisos o problemas' };
  return { ok: true, motivo: `racha de ${streak}` };
}

export async function autopublish({ gh, pull, title }) {
  await gh.ensureLabel(LABEL_AUTO, '5319e7', 'Fusionado por la oficina sin revisión humana');
  await gh.addLabels(pull.number, [LABEL_AUTO]);
  return gh.mergePull(pull.number, `${title} (#${pull.number})`);
}
