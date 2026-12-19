#!/usr/bin/env node
/**
 * Distribución — runs when articles reach `main` (Lucas merged a pull
 * request), never before:
 *
 *   1. An office article gets its `pubDate` set to the moment it was merged,
 *      not the moment the draft was written: a draft that waited two days
 *      for review is published today, and says so.
 *   2. Once the page answers, IndexNow is told about it (Bing, Yandex and
 *      the other engines that share IndexNow; Google reads the sitemap).
 *   3. An issue "Para redes" with the post for X and for LinkedIn, ready to
 *      copy, with UTM-tagged links: those two Lucas posts by hand.
 *   4. Bluesky and the Telegram channel, which cost nothing, get the article
 *      by themselves once the page answers (lib/redes.mjs), each once, and
 *      only where the account and its secret exist.
 *
 *   node scripts/oficina/distribucion.mjs --antes SHA --despues SHA
 */

import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import matter from 'gray-matter';
import { isOn, loadConfig, modeloDe, ROOT } from './lib/config.mjs';
import { addSpend, openState, record, spentThisMonth } from './lib/estado.mjs';
import { Budget } from './lib/gasto.mjs';
import { configureBotIdentity, git, github } from './lib/github.mjs';
import { articlePath, articleUrl, contentDir, SITE_URL } from './lib/contenido.mjs';
import { arr, ask, obj, str } from './lib/llm.mjs';
import { clip, htmlToText } from './lib/texto.mjs';
import { blueskyPost, clipGraphemes, estadoRedes, redesDe, telegramPost, telegramText } from './lib/redes.mjs';
import { LABEL } from './publicacion.mjs';
import { renderDashboard, runUrl, stepSummary } from './direccion.mjs';

export const LABEL_SOCIAL = 'oficina:redes';
const SOCIAL_BODY_CHARS = 8000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** "content/es/x.md" -> { slug: "x", edicion: "es" } */
export function articleOfPath(path) {
  const m = /^content\/(articles|es)\/([^/]+)\.md$/.exec(path);
  return m ? { slug: m[2], edicion: m[1] === 'es' ? 'es' : 'en' } : null;
}

/** Articles of either edition added (A) or changed (M) between two commits. */
export function changedArticles(before, after) {
  const zero = /^0+$/.test(before ?? '');
  const range = !before || zero ? [`${after}~1`, after] : [before, after];
  const out = git(['diff', '--name-status', '--no-renames', ...range, '--', 'content/articles', 'content/es']);
  return out
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [status, path] = line.split('\t');
      return { status: status[0], path, ...articleOfPath(path) };
    })
    .filter((c) => c.slug && (c.status === 'A' || c.status === 'M'));
}

/** A bare slug is an English article (how tirada.mjs calls this for data notes). */
const asItem = (x) => (typeof x === 'string' ? { slug: x, edicion: 'en' } : x);

export const utm = (slug, source, campaign, edicion = 'en') =>
  `${articleUrl(slug, edicion)}?utm_source=${source}&utm_medium=social&utm_campaign=${encodeURIComponent(campaign)}`;

/** X counts every link as 23 characters, whatever its length. */
export const xLength = (text) => text.replace(/https?:\/\/\S+/g, 'x'.repeat(23)).length;

function takeawaysOf(body) {
  const m = /<div class="takeaways">(.*?)<\/div>/s.exec(body);
  if (!m) return [];
  return [...m[1].matchAll(/<li>(.*?)<\/li>/gs)].map((li) => htmlToText(li[1]));
}

/** The free version: title, description, takeaways, links. Used when Claude is not available. */
export function plainSocial({ slug, data, body, campaign, edicion = 'en' }) {
  const points = takeawaysOf(body).slice(0, 3);
  return {
    x_hilo: [`${data.title}\n\n${utm(slug, 'x', campaign, edicion)}`, ...points.map((p) => p.slice(0, 270))],
    linkedin: `${data.title}\n\n${data.description}\n\n${points.map((p) => `• ${p}`).join('\n')}\n\n${utm(slug, 'linkedin', campaign, edicion)}`,
    bluesky: clipGraphemes(`${data.title}. ${data.description}`, 280),
    claude: false,
  };
}

const SOCIAL_SCHEMA = obj({
  x_hilo: arr(str(), '2 to 4 posts; the first carries the link'),
  linkedin: str(),
  bluesky: str('One post under 280 characters, without any link: the link card under it carries the article'),
});

const SOCIAL_SYSTEM = `
You write the social posts for an AI Capital Wire article: a short thread for X, one LinkedIn post and one Bluesky post. Same rules as the article: only facts and figures that are in the article, no hype, no emojis beyond one at most, no hashtags beyond two, never tell anyone to buy or sell. British spelling. X posts must be under 260 characters each. The first X post and the LinkedIn post must include the exact link given, unchanged. The Bluesky post has no link: lead with the most striking fact of the piece, in a sentence or two.
`.trim();

const SOCIAL_SYSTEM_ES = `
Escribes los posts de redes de un artículo de AI Capital Wire en español: un hilo corto para X, un post para LinkedIn y uno para Bluesky. Las mismas reglas que el artículo: solo hechos y cifras que estén en el artículo, sin bombo, como mucho un emoji, como mucho dos etiquetas, nunca le digas a nadie que compre, venda o vote. En política, sin tomar partido: lo que pasó y quién lo dice. Español de España. Cada post de X por debajo de 260 caracteres. El primer post de X y el de LinkedIn llevan el enlace exacto que se te da, sin cambiarlo. El de Bluesky va sin enlace (debajo sale la tarjeta del artículo): abre con el dato más llamativo de la pieza, en una o dos frases.
`.trim();

export async function socialCopy({ config, budget, slug, data, body, edicion = 'en' }) {
  const campaign = config.distribucion.utm_campaign;
  const linkX = utm(slug, 'x', campaign, edicion);
  const linkIn = utm(slug, 'linkedin', campaign, edicion);
  const { json, usd } = await ask({
    label: 'Distribución',
    model: modeloDe(config, 'distribucion'),
    budget,
    system: edicion === 'es' ? SOCIAL_SYSTEM_ES : SOCIAL_SYSTEM,
    // The opening is enough to write two posts; the whole article would only cost more.
    user: `Link for X: ${linkX}\nLink for LinkedIn: ${linkIn}\n\n<article>\n# ${data.title}\n\n${data.description}\n\n${clip(body, SOCIAL_BODY_CHARS)}\n</article>`,
    effort: 'low',
    schema: SOCIAL_SCHEMA,
    maxUsd: budget.share('distribucion'),
    minOutputTokens: 1200,
    maxTokens: 4000,
  });
  // The links are checked, not trusted.
  if (!json.x_hilo[0]?.includes(linkX)) json.x_hilo[0] = `${json.x_hilo[0] ?? data.title}\n\n${linkX}`;
  if (!json.linkedin.includes(linkIn)) json.linkedin = `${json.linkedin}\n\n${linkIn}`;
  json.bluesky = clipGraphemes(String(json.bluesky ?? '').replace(/https?:\/\/\S+/g, '').trim() || `${data.title}. ${data.description}`, 280);
  return { ...json, claude: true, usd };
}

export function socialIssueBody({ slug, data, copy, edicion = 'en' }) {
  const lines = [
    `Publicado: ${articleUrl(slug, edicion)}`,
    '',
    'X y LinkedIn no se publican solos: cópialo, retócalo si quieres, publícalo y cierra el issue. Bluesky y Telegram los publica la oficina sola cuando la página ya responde (si tienen cuenta y secreto; mira el tablero).',
    '',
    '### X (hilo)',
    '',
  ];
  copy.x_hilo.forEach((post, i) => {
    const n = xLength(post);
    lines.push(`**${i + 1}/${copy.x_hilo.length}** · ${n} caracteres${n > 280 ? ' ⚠️ se pasa de 280' : ''}`, '', '```', post, '```', '');
  });
  lines.push('### LinkedIn', '', '```', copy.linkedin, '```', '');
  lines.push(`<sub>${copy.claude ? 'Redactado por la oficina con Claude a partir del artículo.' : 'Versión sin Claude: título, descripción y puntos clave del artículo.'} Imagen para acompañar: ${SITE_URL}${data.image ?? ''}</sub>`);
  return lines.join('\n');
}

/** Waits until the page is live (Vercel takes a minute or two after the merge). */
export async function waitForPage(url, { tries = 20, every = 30000 } = {}) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { method: 'HEAD', redirect: 'follow', signal: AbortSignal.timeout(15000) });
      if (res.ok) return true;
    } catch {
      // Not yet.
    }
    if (i < tries - 1) await sleep(every);
  }
  return false;
}

export async function indexNow(config, urls) {
  const key = config.distribucion.indexnow_clave;
  const res = await fetch('https://api.indexnow.org/indexnow', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({
      host: new URL(SITE_URL).hostname,
      key,
      keyLocation: `${SITE_URL}/${key}.txt`,
      urlList: urls,
    }),
  });
  return res.status;
}

/** Sets `pubDate` of each newly published office article to the merge time and pushes it. */
export async function fixPubDates(items, when) {
  const changed = [];
  for (const { slug, edicion } of items.map(asItem)) {
    const rel = `${contentDir(edicion)}/${slug}.md`;
    const path = join(ROOT, rel);
    const parsed = matter(await readFile(path, 'utf8'));
    if (!parsed.data.oficina || parsed.data.draft) continue;
    parsed.data.pubDate = when;
    await writeFile(path, matter.stringify(parsed.content, parsed.data, { lineWidth: -1 }), 'utf8');
    changed.push(rel);
  }
  if (!changed.length) return [];
  configureBotIdentity();
  git(['add', ...changed]);
  git(['commit', '-m', `Distribución: fecha de publicación de ${changed.length === 1 ? changed[0].split('/').pop() : `${changed.length} artículos`}`]);
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      git(['push', 'origin', 'HEAD:main']);
      return changed;
    } catch (err) {
      if (attempt === 4) throw err;
      git(['pull', '--rebase', 'origin', 'main']);
      await sleep(2000 * attempt);
    }
  }
  return changed;
}

/**
 * @param {object} o
 * @param {Array<string|{slug, edicion}>} o.slugs            articles whose URL changed (new or updated)
 * @param {Array<string|{slug, edicion}>} o.recienPublicados articles published by this push
 */
export async function distribuir({ config, gh, state, slugs: changedItems, recienPublicados: newItems, fijarFecha = null }) {
  const slugs = changedItems.map(asItem);
  const recienPublicados = newItems.map(asItem);
  const notes = [];
  if (!isOn(config, 'distribucion')) {
    record(state, { dep: 'distribucion', tipo: 'parado', msg: 'Distribución apagada.' });
    return notes;
  }

  if (fijarFecha && recienPublicados.length) {
    const fixed = await fixPubDates(recienPublicados, fijarFecha);
    if (fixed.length) notes.push(`Fecha de publicación fijada en ${fixed.length} artículo(s).`);
  }

  const budget = new Budget({
    monthlyCap: config.gasto.tope_mensual_usd,
    runCap: config.gasto.tope_por_articulo_usd,
    spentMonth: spentThisMonth(state),
    onSpend: (usd) => addSpend(state, usd),
  });

  const paraRedes = [];
  for (const { slug, edicion } of recienPublicados) {
    const raw = await readFile(join(ROOT, contentDir(edicion), `${slug}.md`), 'utf8');
    const { data, content } = matter(raw);
    if (data.draft) continue;
    let copy;
    try {
      copy = process.env.ANTHROPIC_API_KEY ? await socialCopy({ config, budget, slug, data, body: content, edicion }) : null;
    } catch (err) {
      notes.push(`Textos para redes sin Claude (${err.message}).`);
    }
    copy ??= plainSocial({ slug, data, body: content, campaign: config.distribucion.utm_campaign, edicion });
    paraRedes.push({ slug, edicion, data, body: content, copy });
    const issueBody = socialIssueBody({ slug, data, copy, edicion });
    if (gh) {
      await gh.ensureLabel(LABEL_SOCIAL, '1d76db', 'Textos listos para publicar en redes');
      const title = `Para redes${edicion === 'es' ? ' (español)' : ''}: ${data.title}`;
      const issue = await gh.createIssue({
        title,
        body: issueBody,
        labels: [LABEL, LABEL_SOCIAL],
        assignees: config.revisor ? [config.revisor] : [],
      }).catch(() => gh.createIssue({ title, body: issueBody, labels: [LABEL, LABEL_SOCIAL] }));
      record(state, { dep: 'distribucion', tipo: 'ok', msg: `Textos para redes de «${data.title}».`, pr: issue.number, url: issue.html_url, ...(copy.usd ? { usd: copy.usd } : {}) });
    } else {
      console.log(issueBody);
    }
  }

  let live = null;
  if (config.distribucion.indexnow && slugs.length) {
    const urls = slugs.map((s) => articleUrl(s.slug, s.edicion));
    live = await waitForPage(urls[0]);
    if (!live) {
      record(state, { dep: 'distribucion', tipo: 'aviso', msg: `${urls[0]} no respondía tras 10 minutos; IndexNow no avisado.` });
    } else {
      const homes = [...new Set(slugs.map((s) => `${SITE_URL}${s.edicion === 'es' ? '/es/' : '/'}`))];
      const status = await indexNow(config, [...urls, ...homes]);
      const ok = status === 200 || status === 202;
      record(state, { dep: 'distribucion', tipo: ok ? 'ok' : 'aviso', msg: `IndexNow: ${urls.length} URL(s), respuesta ${status}.` });
      notes.push(`IndexNow ${status}.`);
    }
  }

  state.redes ??= {};
  state.redes.estado = estadoRedes(config);
  const conRedes = paraRedes.filter((p) => redesDe(config, p.edicion).length);
  if (conRedes.length) {
    live ??= await waitForPage(articleUrl(conRedes[0].slug, conRedes[0].edicion));
    if (!live) {
      record(state, { dep: 'distribucion', tipo: 'aviso', msg: 'La página no respondía: Bluesky y Telegram, sin publicar.' });
    } else {
      notes.push(...(await publicarEnRedes({ config, state, items: conRedes })));
    }
  }
  return notes;
}

/**
 * Posts each new article to the edition's Bluesky account and Telegram
 * channel, once: what was posted is remembered in the dashboard's state.
 */
export async function publicarEnRedes({ config, state, items, env = process.env, fetchFn = fetch, now = new Date() }) {
  const notes = [];
  state.redes ??= {};
  state.redes.publicados ??= [];
  const campaign = config.distribucion.utm_campaign;
  for (const { slug, edicion, data, body, copy } of items) {
    for (const red of redesDe(config, edicion, env)) {
      const key = `${red.red}:${edicion}:${slug}`;
      if (state.redes.publicados.includes(key)) continue;
      try {
        let url = '';
        if (red.red === 'bluesky') {
          let thumb = null;
          try {
            thumb = data.image ? new Uint8Array(await readFile(join(ROOT, 'public', data.image))) : null;
          } catch {
            // No cover on disk: the card goes without it.
          }
          url = await blueskyPost({
            handle: red.handle,
            password: red.password,
            text: copy.bluesky || `${data.title}. ${data.description}`,
            card: { uri: utm(slug, 'bluesky', campaign, edicion), title: data.title, description: data.description },
            thumb,
            lang: edicion,
            fetchFn,
            now,
          });
        } else {
          const link = utm(slug, 'telegram', campaign, edicion);
          url = await telegramPost({
            token: red.token,
            chat: red.chat,
            text: telegramText({ title: data.title, description: data.description, points: takeawaysOf(body), link }),
            link,
            fetchFn,
          });
        }
        state.redes.publicados = [...state.redes.publicados, key].slice(-300);
        const name = red.red === 'bluesky' ? 'Bluesky' : 'Telegram';
        record(state, { dep: 'distribucion', tipo: 'ok', msg: `${name}: publicado «${data.title}».`, ...(url ? { url } : {}) });
        notes.push(`${name}: ${url || 'publicado'}`);
      } catch (err) {
        record(state, { dep: 'distribucion', tipo: 'aviso', msg: `${red.red === 'bluesky' ? 'Bluesky' : 'Telegram'}: ${err.message}`.slice(0, 300) });
        notes.push(`${red.red}: ${err.message}`);
      }
    }
  }
  return notes;
}

async function main() {
  const { values } = parseArgs({
    options: { antes: { type: 'string', default: '' }, despues: { type: 'string', default: 'HEAD' } },
  });
  const config = await loadConfig();
  const gh = github();
  const store = await openState(gh, { assignee: config.revisor });
  const { state } = store;
  let exitCode = 0;
  try {
    const changes = changedArticles(values.antes || process.env.ANTES, values.despues || process.env.DESPUES || 'HEAD');
    const nuevos = [];
    for (const c of changes.filter((c) => c.status === 'A')) {
      const { data } = matter(await readFile(join(ROOT, c.path), 'utf8'));
      // Social copy for every new article; the date fix inside only touches the office's.
      if (!data.draft && !data.automated) nuevos.push({ slug: c.slug, edicion: c.edicion });
    }
    const live = [];
    for (const c of changes) {
      const { data } = matter(await readFile(join(ROOT, c.path), 'utf8'));
      if (!data.draft) live.push({ slug: c.slug, edicion: c.edicion });
    }
    if (!live.length) {
      console.log('Ningún artículo publicado ha cambiado.');
      return;
    }
    const mergedAt = git(['log', '-1', '--format=%cI', values.despues || 'HEAD']);
    const notes = await distribuir({
      config,
      gh,
      state,
      slugs: live,
      recienPublicados: nuevos,
      fijarFecha: new Date(mergedAt).toISOString(),
    });
    await stepSummary(`# Distribución\n\n${live.map((s) => `- ${SITE_URL}${articlePath(s.slug, s.edicion)}`).join('\n')}\n\n${notes.join('\n')}`);
  } catch (err) {
    record(state, { dep: 'distribucion', tipo: 'error', msg: err.message.slice(0, 300) });
    console.error(err);
    exitCode = 1;
  } finally {
    const pendientes = gh ? await gh.openPullsWithLabel(LABEL).catch(() => null) : null;
    await store.save(renderDashboard(state, config, { pendientes, ejecucionUrl: runUrl() }));
  }
  process.exitCode = exitCode;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
