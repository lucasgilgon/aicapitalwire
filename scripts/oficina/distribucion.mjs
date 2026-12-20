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
 *   3. An issue "Para redes" with every post ready: X and LinkedIn to copy,
 *      and the Bluesky post and Telegram message the office can send.
 *   4. Sending stays with Lucas (`distribucion.redes.envio: "manual"`, the
 *      default): nothing goes out until he reads the issue, edits the texts
 *      in it if he wants and puts the label `oficina:enviar` on it. Then this
 *      script runs again (`--enviar N`), checks the label was put there by
 *      the reviewer, sends what the issue says now, once per network, and
 *      answers in the issue with the links. With "automatico" the old
 *      behaviour comes back: it sends once the page answers.
 *
 *   node scripts/oficina/distribucion.mjs --antes SHA --despues SHA
 *   node scripts/oficina/distribucion.mjs --enviar 123 --actor lucasgilgon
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
import { articlePath, articleUrl, contentDir, destinoDe, SITE_URL } from './lib/contenido.mjs';
import { arr, ask, obj, str } from './lib/llm.mjs';
import { clip, htmlToText } from './lib/texto.mjs';
import { blueskyPost, clipGraphemes, estadoRedes, graphemes, hiloX, redesDe, telegramPost, telegramText, xAccessToken, xCosteHilo, xLength, xPostThread } from './lib/redes.mjs';

export { xLength };
import { LABEL } from './publicacion.mjs';
import { renderDashboard, runUrl, stepSummary } from './direccion.mjs';
import { ritmoExcedido } from './lib/xcupo.mjs';

export const LABEL_SOCIAL = 'oficina:redes';
/** The label Lucas puts on a «Para redes» issue to have Bluesky, Telegram and X sent. */
export const LABEL_ENVIAR = 'oficina:enviar';
const MARCA_REDES = /<!-- redes:([A-Za-z0-9+/=]+) -->/;
/** Sending to the networks is Lucas's call unless the config says otherwise. */
export const envioManual = (config) => (config.distribucion?.redes?.envio ?? 'manual') !== 'automatico';
const SOCIAL_BODY_CHARS = 8000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** "content/es/x.md" -> { slug: "x", edicion: "es" } */
export function articleOfPath(path) {
  const m = /^content\/(articles|es)\/([^/]+)\.md$/.exec(path);
  return m ? { slug: m[2], edicion: m[1] === 'es' ? 'es' : 'en' } : null;
}

/**
 * Articles of either edition added (A), changed (M) or moved to a new
 * address (R) between two commits. A moved article is not a new one: it gets
 * no new publication date and no «Para redes» issue, only IndexNow.
 */
export function changedArticles(before, after) {
  const zero = /^0+$/.test(before ?? '');
  const range = !before || zero ? [`${after}~1`, after] : [before, after];
  return parseCambios(git(['diff', '--name-status', '--find-renames', ...range, '--', 'content/articles', 'content/es']));
}

/** `git diff --name-status` lines ("R097\told\tnew" for a move) -> changes. */
export function parseCambios(out) {
  return out
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [status, a, b] = line.split('\t');
      const movido = status[0] === 'R';
      return { status: status[0], path: movido ? b : a, ...articleOfPath(movido ? b : a), ...(movido ? { desde: articleOfPath(a) } : {}) };
    })
    .filter((c) => c.slug && ['A', 'M', 'R'].includes(c.status));
}

/** A bare slug is an English article (how tirada.mjs calls this for data notes). */
const asItem = (x) => (typeof x === 'string' ? { slug: x, edicion: 'en' } : x);

export const utm = (slug, source, campaign, edicion = 'en') =>
  `${articleUrl(slug, edicion)}?utm_source=${source}&utm_medium=social&utm_campaign=${encodeURIComponent(campaign)}`;

/** X counts every link as 23 characters, whatever its length. */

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
You write the social posts for an AI Capital Wire article: a short thread for X, one LinkedIn post and one Bluesky post. Same rules as the article: only facts and figures that are in the article, no hype, no emojis beyond one at most, no hashtags beyond two, never tell anyone to buy or sell. British spelling. X posts must be under 260 characters each. The first X post and the LinkedIn post must include the exact link given, unchanged. The first X post is the hook of the thread and decides whether anyone reads on: open with the single most striking fact or figure of the piece, in one or two short sentences (a surprising number, a contrast, a consequence), then the link. Strong is not exaggerated: no clickbait, no question the article does not answer, nothing the article does not support. The thread is not a summary and not a tour of the article's sections: it tells the story so that people want to read on and click through (the surprise first, then the tension or the consequence, then the detail that changes how it looks), and every post has to earn the next one. The next posts carry the key points, one each. The Bluesky post has no link: lead with the most striking fact of the piece, in a sentence or two.
`.trim();

const SOCIAL_SYSTEM_ES = `
Escribes los posts de redes de un artículo de AI Capital Wire en español: un hilo corto para X, un post para LinkedIn y uno para Bluesky. Las mismas reglas que el artículo: solo hechos y cifras que estén en el artículo, sin bombo, como mucho un emoji, como mucho dos etiquetas, nunca le digas a nadie que compre, venda o vote. En política, sin tomar partido: lo que pasó y quién lo dice. Español de España. Cada post de X por debajo de 260 caracteres. El primer post de X y el de LinkedIn llevan el enlace exacto que se te da, sin cambiarlo. El primer post de X es el gancho del hilo y decide si alguien sigue leyendo: abre con el dato o la cifra más llamativa de la pieza, en una o dos frases cortas (un número que sorprende, un contraste, una consecuencia), y después el enlace. Llamativo no es exagerado: nada de cebo, ninguna pregunta que el artículo no conteste, nada que el artículo no sostenga. El hilo no es un resumen ni un recorrido por las secciones del artículo: cuenta la historia para que quien lo lea quiera seguir y entrar a la web (primero lo que sorprende, luego la tensión o la consecuencia, luego el detalle que cambia cómo se ve), y cada post tiene que ganarse el siguiente. Los siguientes posts llevan los puntos clave, uno cada uno. El de Bluesky va sin enlace (debajo sale la tarjeta del artículo): abre con el dato más llamativo de la pieza, en una o dos frases.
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

const NOMBRE_RED = { bluesky: 'Bluesky', telegram: 'Telegram', x: 'X' };
const nombreRed = (red) => NOMBRE_RED[red] ?? red;
/** «Bluesky, Telegram y X» */
const lista = (names) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} y ${names.at(-1)}` : names.join(''));

export function socialIssueBody({ slug, data, copy, edicion = 'en', manual = true, redes = [], telegram = '' }) {
  const enviables = redes.map(nombreRed);
  const lines = [
    `Publicado: ${articleUrl(slug, edicion)}`,
    '',
    redes.includes('x')
      ? 'LinkedIn no se publica solo: cópialo, retócalo si quieres, publícalo y cierra el issue.'
      : 'X y LinkedIn no se publican solos: cópialo, retócalo si quieres, publícalo y cierra el issue.',
    '',
  ];
  if (manual && enviables.length) {
    lines.push(
      `**${lista(enviables)}: no sale nada hasta que tú lo digas.** Lee los textos de abajo, cámbialos aquí mismo si quieres (editando el issue, dentro de los bloques) y pon la etiqueta \`${LABEL_ENVIAR}\`. La oficina envía lo que diga el issue en ese momento, una sola vez por red, y te contesta aquí con los enlaces.`,
      '',
    );
  } else if (enviables.length) {
    lines.push(`${lista(enviables)}: la oficina los publica sola cuando la página ya responde («envio»: "automatico").`, '');
  } else {
    lines.push('Bluesky y Telegram: sin cuenta o sin secreto para esta edición (mira el tablero).', '');
  }
  lines.push('### X (hilo)', '');
  if (redes.includes('x')) lines.push('Cada bloque es un post del hilo, en este orden; cambia el texto dentro de los bloques si quieres. Máximo 280 caracteres cada uno (un enlace cuenta 23).', '');
  copy.x_hilo.forEach((post, i) => {
    const n = xLength(post);
    lines.push(`**${i + 1}/${copy.x_hilo.length}** · ${n} caracteres${n > 280 ? ' ⚠️ se pasa de 280' : ''}`, '', '```', post, '```', '');
  });
  lines.push('### LinkedIn', '', '```', copy.linkedin, '```', '');
  if (redes.includes('bluesky')) lines.push(`### Bluesky`, '', `${graphemes(copy.bluesky).length} de 280 caracteres; debajo sale la tarjeta del artículo.`, '', '```', copy.bluesky, '```', '');
  if (redes.includes('telegram') && telegram) lines.push('### Telegram', '', 'HTML de Telegram: <b>negrita</b>; el enlace abre la vista previa.', '', '```', telegram, '```', '');
  lines.push(`<!-- redes:${Buffer.from(JSON.stringify({ slug, edicion })).toString('base64')} -->`);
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
export async function distribuir({ config, gh, state, slugs: changedItems, recienPublicados: newItems, fijarFecha = null, persistir = async () => {} }) {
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
    onSpend: (usd, o) => addSpend(state, usd, new Date(), o),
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
    const redes = redesDe(config, edicion).map((r) => r.red);
    const telegram = telegramText({ title: data.title, description: data.description, points: takeawaysOf(content), link: utm(slug, 'telegram', config.distribucion.utm_campaign, edicion) });
    const issueBody = socialIssueBody({ slug, data, copy, edicion, manual: envioManual(config), redes, telegram });
    if (gh) {
      await gh.ensureLabel(LABEL_SOCIAL, '1d76db', 'Textos listos para publicar en redes');
      const title = `Para redes${edicion === 'es' ? ' (español)' : ''}: ${data.title}`;
      const issue = await gh.createIssue({
        title,
        body: issueBody,
        labels: [LABEL, LABEL_SOCIAL],
        assignees: config.revisor ? [config.revisor] : [],
      }).catch(() => gh.createIssue({ title, body: issueBody, labels: [LABEL, LABEL_SOCIAL] }));
      const espera = envioManual(config) && redes.length ? ` Las redes esperan tu etiqueta ${LABEL_ENVIAR}.` : '';
      if (espera) {
        state.redes ??= {};
        state.redes.esperando = [...(state.redes.esperando ?? []).filter((e) => e.numero !== issue.number), { numero: issue.number, titulo: data.title, url: issue.html_url, t: new Date().toISOString() }].slice(-10);
      }
      record(state, { dep: 'distribucion', tipo: 'ok', msg: `Textos para redes de «${data.title}».${espera}`, pr: issue.number, url: issue.html_url, ...(copy.usd ? { usd: copy.usd } : {}) });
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
  if (conRedes.length && envioManual(config)) {
    notes.push(`Redes: ${conRedes.length} artículo(s) esperando la etiqueta ${LABEL_ENVIAR}.`);
  } else if (conRedes.length) {
    live ??= await waitForPage(articleUrl(conRedes[0].slug, conRedes[0].edicion));
    if (!live) {
      record(state, { dep: 'distribucion', tipo: 'aviso', msg: 'La página no respondía: redes sin publicar.' });
    } else {
      notes.push(...(await publicarEnRedes({ config, state, items: conRedes, persistir })));
    }
  }
  return notes;
}

/**
 * Posts each new article to the edition's Bluesky account and Telegram
 * channel, once: what was posted is remembered in the dashboard's state.
 */
export async function publicarEnRedes({ config, state, items, env = process.env, fetchFn = fetch, now = new Date(), persistir = async () => {}, sinRitmo = false }) {
  const notes = [];
  state.redes ??= {};
  state.redes.publicados ??= [];
  const campaign = config.distribucion.utm_campaign;
  let accessToken = null; // one refresh per run: the refresh token is single use
  for (const { slug, edicion, data, body, copy } of items) {
    for (const red of redesDe(config, edicion, env)) {
      const key = `${red.red}:${edicion}:${slug}`;
      if (state.redes.publicados.includes(key)) continue;
      try {
        let url = '';
        if (red.red === 'x') {
          const hilo = hiloX(copy.x_hilo);
          if (hilo.problema) {
            record(state, { dep: 'distribucion', tipo: 'aviso', msg: `X: no publico «${data.title}»: ${hilo.problema}.`.slice(0, 300) });
            notes.push(`x: sin publicar, ${hilo.problema}`);
            continue;
          }
          const hoy = now.toISOString().slice(0, 10);
          const tope = config.distribucion.redes.x?.max_hilos_al_dia ?? 4;
          state.redes.x_hilos = { [hoy]: state.redes.x_hilos?.[hoy] ?? 0 }; // only today's count is kept
          if (state.redes.x_hilos[hoy] >= tope) {
            record(state, { dep: 'distribucion', tipo: 'aviso', msg: `X: tope de ${tope} hilos al día; «${data.title}» sin publicar.`.slice(0, 300) });
            notes.push(`x: tope de ${tope} hilos al día alcanzado`);
            continue;
          }
          // The month's money: X charges per post, and a post with a link is 13 times dearer. The office keeps its own count.
          const precios = config.distribucion.redes.x ?? {};
          const mes = now.toISOString().slice(0, 7);
          const gastado = state.redes.x_gasto?.[mes] ?? 0;
          const coste = xCosteHilo(hilo.posts, precios);
          const topeUsd = precios.max_usd_al_mes ?? 10;
          if (gastado + coste > topeUsd + 1e-9) {
            record(state, { dep: 'distribucion', tipo: 'aviso', msg: `X: tope de ${topeUsd} $ al mes (van ${gastado.toFixed(2)} $, este hilo costaría ${coste.toFixed(2)} $); «${data.title}» sin publicar.`.slice(0, 300) });
            notes.push(`x: tope de ${topeUsd} $ al mes alcanzado (van ${gastado.toFixed(2)} $)`);
            continue;
          }
          // The month's pace: a thread with a link waits when a burst of articles would eat the month. Lucas sending it by hand is a yes: no pace then.
          const ritmo = sinRitmo ? null : ritmoExcedido({ gastado, posts: hilo.posts, x: precios, now });
          if (ritmo) {
            record(state, { dep: 'distribucion', tipo: 'aviso', msg: `X: «${data.title}» sin publicar: ${ritmo}. Si lo quieres ya, pon la etiqueta oficina:enviar en su issue «Para redes».`.slice(0, 300) });
            notes.push(`x: sin publicar, ${ritmo}`);
            continue;
          }
          const cobrar = (usd) => {
            state.redes.x_gasto = { [mes]: Math.round((gastado + usd) * 1e4) / 1e4 }; // only this month's count is kept
          };
          accessToken ??= await xAccessToken({ state, env, fetchFn, now, persistir });
          state.redes.x_hilos[hoy] += 1; // counted before posting: a thread that dies halfway still cost posts
          try {
            url = await xPostThread({ accessToken, posts: hilo.posts, usuario: red.usuario, fetchFn });
            cobrar(coste);
          } catch (err) {
            if (!err.url) throw err;
            // The first post is out: it counts as published, so it is never posted twice. Only the posts that went out are charged.
            cobrar(xCosteHilo(hilo.posts.slice(0, err.hechos), precios));
            state.redes.publicados = [...state.redes.publicados, key].slice(-300);
            record(state, { dep: 'distribucion', tipo: 'aviso', msg: `X: el hilo de «${data.title}» quedó a medias (${err.hechos} de ${err.total}): ${err.message}`.slice(0, 300), url: err.url });
            notes.push(`x: hilo a medias (${err.hechos} de ${err.total}) en ${err.url}; termínalo a mano`);
            continue;
          }
        } else if (red.red === 'bluesky') {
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
        } else if (red.red === 'telegram') {
          const link = utm(slug, 'telegram', campaign, edicion);
          url = await telegramPost({
            token: red.token,
            chat: red.chat,
            text: copy.telegram || telegramText({ title: data.title, description: data.description, points: takeawaysOf(body), link }),
            link,
            fetchFn,
          });
        }
        state.redes.publicados = [...state.redes.publicados, key].slice(-300);
        const name = nombreRed(red.red);
        record(state, { dep: 'distribucion', tipo: 'ok', msg: `${name}: publicado «${data.title}».`, ...(url ? { url } : {}) });
        notes.push(`${name}: ${url || 'publicado'}`);
      } catch (err) {
        record(state, { dep: 'distribucion', tipo: 'aviso', msg: `${nombreRed(red.red)}: ${err.message}`.slice(0, 300) });
        notes.push(`${red.red}: ${err.message}`);
      }
    }
  }
  return notes;
}

/**
 * What a «Para redes» issue says now: which article, and the Bluesky and
 * Telegram texts as they stand in the issue (Lucas may have edited them).
 */
/**
 * The issue's article, followed to its current address if it moved after the
 * issue was written: the slug, and the links inside the texts.
 */
export function pedidoDe(body, movida = destinoDe) {
  const pedido = leerIssueRedes(body);
  const nuevo = pedido && movida(pedido.slug, pedido.edicion);
  if (!nuevo) return pedido;
  const viejo = `${articlePath(pedido.slug, pedido.edicion)}`;
  const cambia = (t) => (t ? t.split(viejo).join(articlePath(nuevo, pedido.edicion)) : t);
  return { ...pedido, slug: nuevo, bluesky: cambia(pedido.bluesky), telegram: cambia(pedido.telegram), x_hilo: (pedido.x_hilo ?? []).map(cambia) };
}

export function leerIssueRedes(body = '') {
  const text = String(body).replace(/\r\n/g, '\n');
  const m = MARCA_REDES.exec(text);
  if (!m) return null;
  let ref;
  try {
    ref = JSON.parse(Buffer.from(m[1], 'base64').toString('utf8'));
  } catch {
    return null;
  }
  if (!ref?.slug || !/^[a-z0-9-]+$/.test(ref.slug)) return null;
  const bloque = (titulo) => {
    const at = text.indexOf(`### ${titulo}\n`);
    if (at < 0) return null;
    const b = /```\n([\s\S]*?)\n```/.exec(text.slice(at));
    return b ? b[1].trim() : null;
  };
  // The X thread is several blocks, one per post, up to the next heading.
  const hiloAt = text.indexOf('### X (hilo)\n');
  const hiloText = hiloAt < 0 ? '' : text.slice(hiloAt + 1).split(/\n### /)[0];
  const x_hilo = [...hiloText.matchAll(/```\n([\s\S]*?)\n```/g)].map((m) => m[1].trim());
  return { slug: ref.slug, edicion: ref.edicion === 'es' ? 'es' : 'en', bluesky: bloque('Bluesky'), telegram: bloque('Telegram'), x_hilo };
}

/**
 * Sends the Bluesky post and the Telegram message of one «Para redes» issue,
 * because Lucas put the label on it. Refuses when the label was put by anyone
 * else, when the article is a draft or when the page does not answer; sends
 * each network once (state.redes.publicados), and says what happened in the
 * issue. Takes the label off afterwards, so putting it again retries only
 * what failed.
 */
export async function enviarAprobados({ config, gh, state, numero, actor, env = process.env, fetchFn = fetch, esperar = waitForPage, leer = readFile, persistir = async () => {} }) {
  const notes = [];
  const issue = await gh.getIssue(numero);
  const labels = (issue.labels ?? []).map((l) => (typeof l === 'string' ? l : l.name));
  if (!labels.includes(LABEL_ENVIAR) || !labels.includes(LABEL_SOCIAL)) return ['El issue no lleva las etiquetas de redes: nada que enviar.'];
  const decir = async (msg) => {
    notes.push(msg);
    await gh.comment(numero, msg).catch(() => {});
  };
  try {
    if (!config.revisor || actor !== config.revisor) {
      record(state, { dep: 'distribucion', tipo: 'aviso', msg: `La etiqueta ${LABEL_ENVIAR} del #${numero} no la puso el revisor: no se envía nada.` });
      await decir(`No envío nada: la etiqueta \`${LABEL_ENVIAR}\` la tiene que poner @${config.revisor || 'el revisor'}.`);
      return notes;
    }
    const pedido = pedidoDe(issue.body);
    if (!pedido) {
      await decir('No encuentro a qué artículo corresponde este issue (falta la marca de la oficina): no envío nada.');
      return notes;
    }
    const raw = await leer(join(ROOT, contentDir(pedido.edicion), `${pedido.slug}.md`), 'utf8').catch(() => null);
    if (!raw) {
      await decir(`El artículo «${pedido.slug}» no está en main: no envío nada.`);
      return notes;
    }
    const { data, content } = matter(raw);
    if (data.draft) {
      await decir('El artículo sigue en borrador: no envío nada.');
      return notes;
    }
    const redes = redesDe(config, pedido.edicion, env);
    if (!redes.length) {
      await decir('Esta edición no tiene Bluesky, Telegram ni X con cuenta y secreto: nada que enviar.');
      return notes;
    }
    const url = articleUrl(pedido.slug, pedido.edicion);
    if (!(await esperar(url))) {
      await decir(`${url} no responde: no envío nada. Vuelve a poner la etiqueta cuando la página esté en línea.`);
      return notes;
    }
    const bluesky = pedido.bluesky ? clipGraphemes(pedido.bluesky.replace(/https?:\/\/\S+/g, '').trim(), 280) : '';
    const copy = { bluesky: bluesky || `${data.title}. ${data.description}`, telegram: pedido.telegram || '', x_hilo: pedido.x_hilo ?? [] };
    const antes = new Set(state.redes?.publicados ?? []);
    const hechas = await publicarEnRedes({ config, state, items: [{ slug: pedido.slug, edicion: pedido.edicion, data, body: content, copy }], env, fetchFn, persistir, sinRitmo: true });
    const ya = redes.filter((r) => antes.has(`${r.red}:${pedido.edicion}:${pedido.slug}`)).map((r) => nombreRed(r.red));
    const lineas = [...hechas.map((h) => `- ${h}`), ...ya.map((n) => `- ${n}: ya estaba enviado, no lo repito.`)];
    await decir(`Enviado como estaba en el issue:\n\n${lineas.join('\n') || '- Nada nuevo que enviar.'}`);
    return notes;
  } finally {
    await gh.removeLabel(numero, LABEL_ENVIAR).catch(() => {});
    // Once every network of the edition has it, the issue no longer waits for Lucas.
    const pedido = pedidoDe(issue.body);
    if (pedido && state.redes?.esperando) {
      const todas = redesDe(config, pedido.edicion, env).every((r) => (state.redes.publicados ?? []).includes(`${r.red}:${pedido.edicion}:${pedido.slug}`));
      if (todas) state.redes.esperando = state.redes.esperando.filter((e) => e.numero !== numero);
    }
  }
}

async function main() {
  const { values } = parseArgs({
    options: {
      antes: { type: 'string', default: '' },
      despues: { type: 'string', default: 'HEAD' },
      enviar: { type: 'string', default: '' },
      actor: { type: 'string', default: '' },
    },
  });
  const config = await loadConfig();
  const gh = github();
  const store = await openState(gh, { assignee: config.revisor });
  const { state } = store;
  // Writes the board now, in the middle of a run: X's refresh token is single use, so the new one is saved before it is relied on.
  const persistir = () => store.save(renderDashboard(state, config, { pendientes: null, ejecucionUrl: runUrl() }));
  let exitCode = 0;
  try {
    if (values.enviar) {
      if (!gh) throw new Error('Enviar a redes necesita GITHUB_TOKEN y GITHUB_REPOSITORY.');
      const notes = await enviarAprobados({ config, gh, state, numero: Number(values.enviar), actor: values.actor || process.env.ETIQUETA_DE || '', persistir });
      await stepSummary(`# Envío a redes (#${values.enviar})\n\n${notes.join('\n')}`);
      return;
    }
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
      persistir,
    });
    await stepSummary(`# Distribución\n\n${live.map((s) => `- ${SITE_URL}${articlePath(s.slug, s.edicion)}`).join('\n')}\n\n${notes.join('\n')}`);
  } catch (err) {
    record(state, { dep: 'distribucion', tipo: 'error', msg: err.message.slice(0, 300) });
    console.error(err);
    exitCode = 1;
  } finally {
    const pendientes = gh ? await gh.porRevisar(LABEL).catch(() => null) : null;
    await store.save(renderDashboard(state, config, { pendientes, ejecucionUrl: runUrl() }));
  }
  process.exitCode = exitCode;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
