/**
 * The social radar: what a curated list of accounts posted on Bluesky and on X.
 *
 * A post is an alarm, never a source. It tells the office that something may
 * be happening; the article is then researched from the primary document (the
 * decree, the statement, the lab's own page) and from established outlets.
 * The one exception is what a public figure said: their own post is the
 * primary record of their words, and is quoted as theirs.
 *
 * Bluesky's public API is free and needs no key. X's API is paid per post
 * read, so it has its own monthly cap (radar.x.tope_mensual_usd, 10 $),
 * separate from Claude's and paid to X: it stays off until the secret
 * X_BEARER_TOKEN exists, and it rations the month day by day, so a busy
 * morning cannot spend the rest of the month. The authoritative bill is X's
 * developer console; set the same limit there.
 */

import { monthKey } from './estado.mjs';

const BSKY = 'https://public.api.bsky.app/xrpc';
const X_API = 'https://api.x.com/2';

/** A source that is switched off on purpose (no key, no money left): the board says so, it is not a failure. */
export class FuenteApagada extends Error {
  constructor(message) {
    super(message);
    this.apagada = true;
  }
}

const inWindow = (iso, since) => Date.parse(iso) >= since.getTime();
const firstLine = (text) => String(text ?? '').split('\n').find((l) => l.trim())?.trim() ?? '';
const clip = (s, n) => (s.length <= n ? s : `${s.slice(0, n - 1)}…`);

async function getJson(url, headers = {}) {
  const res = await fetch(url, { headers: { Accept: 'application/json', ...headers }, signal: AbortSignal.timeout(20000) });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const err = new Error(`${res.status} ${data?.title ?? data?.message ?? data?.error ?? res.statusText} — ${url.split('?')[0]}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

/** Likes plus reposts counted double: a repost carries the post to new readers. */
export const engagement = (s) => (s.likes ?? 0) + 2 * (s.reposts ?? 0);

/** The few posts of each account worth a look: the most shared in the window. */
export function topPosts(candidates, perAccount) {
  const byAccount = new Map();
  for (const c of candidates) {
    const k = c.social.cuenta;
    byAccount.set(k, [...(byAccount.get(k) ?? []), c]);
  }
  return [...byAccount.values()].flatMap((list) => list.sort((a, b) => engagement(b.social) - engagement(a.social)).slice(0, perAccount));
}

// --- Bluesky -------------------------------------------------------------------

export function blueskyCandidate(post, cuenta) {
  const handle = post.author?.handle ?? cuenta.cuenta;
  const rkey = String(post.uri ?? '').split('/').pop();
  const text = String(post.record?.text ?? '');
  const postUrl = `https://bsky.app/profile/${handle}/post/${rkey}`;
  const link = post.embed?.external?.uri ?? post.record?.embed?.external?.uri ?? '';
  const createdAt = post.record?.createdAt ?? post.indexedAt;
  return {
    clave: `bsky:${post.uri}`,
    fuente: `Bluesky — ${post.author?.displayName || handle} (@${handle})`,
    titulo: clip(firstLine(text) || text, 220),
    url: link || postUrl,
    post_url: postUrl,
    fecha: String(createdAt).slice(0, 10),
    t: createdAt,
    resumen: clip(text, 600),
    tickers: [],
    categoria: cuenta.categoria ?? '',
    tipo: 'news',
    alerta: true,
    edicion: cuenta.edicion ?? 'es',
    social: {
      red: 'bluesky',
      cuenta: handle,
      oficial: Boolean(cuenta.oficial),
      likes: post.likeCount ?? 0,
      reposts: (post.repostCount ?? 0) + (post.quoteCount ?? 0),
      respuestas: post.replyCount ?? 0,
    },
  };
}

export async function blueskyPosts({ config, since }) {
  const cfg = config.radar.bluesky ?? {};
  const cuentas = cfg.cuentas ?? [];
  if (!cuentas.length) throw new FuenteApagada('sin cuentas en radar.bluesky.cuentas');
  const out = [];
  const fallos = [];
  for (const cuenta of cuentas) {
    try {
      const data = await getJson(
        `${BSKY}/app.bsky.feed.getAuthorFeed?actor=${encodeURIComponent(cuenta.cuenta)}&limit=40&filter=posts_no_replies`,
      );
      for (const item of data.feed ?? []) {
        if (item.reason) continue; // a repost of someone else's post
        const c = blueskyCandidate(item.post, cuenta);
        if (inWindow(c.t, since)) out.push(c);
      }
    } catch (err) {
      fallos.push(`${cuenta.cuenta}: ${err.message}`);
    }
  }
  if (fallos.length === cuentas.length) throw new Error(fallos.join('; '));
  return topPosts(out, cfg.posts_por_cuenta ?? 3);
}

// --- X ---------------------------------------------------------------------------

const daysInMonth = (d) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();

/**
 * What X may still spend: the month's cap, rationed by day. Today's allowance
 * is what was left this morning divided by the days left, including today.
 */
export function xAllowance(state, cfg, now = new Date()) {
  const x = state.x ?? {};
  const mes = x.gasto?.[monthKey(now)]?.usd ?? 0;
  const hoyKey = now.toISOString().slice(0, 10);
  const hoy = x.dia?.[hoyKey] ?? 0;
  const tope = cfg.tope_mensual_usd ?? 0;
  const diasQuedan = daysInMonth(now) - now.getUTCDate() + 1;
  const deHoy = Math.max(0, tope - (mes - hoy)) / diasQuedan;
  return {
    mes,
    hoy,
    tope,
    quedaMes: Math.max(0, tope - mes),
    quedaHoy: Math.max(0, Math.min(deHoy - hoy, tope - mes)),
  };
}

export function chargeX(state, usd, { posts = 0, usuarios = 0 } = {}, now = new Date()) {
  state.x ??= {};
  state.x.gasto ??= {};
  const m = (state.x.gasto[monthKey(now)] ??= { usd: 0, posts: 0, usuarios: 0 });
  m.usd = Math.round((m.usd + usd) * 10000) / 10000;
  m.posts += posts;
  m.usuarios += usuarios;
  const hoyKey = now.toISOString().slice(0, 10);
  // Only today's running total is needed; older days are dropped.
  state.x.dia = { [hoyKey]: Math.round(((state.x.dia?.[hoyKey] ?? 0) + usd) * 10000) / 10000 };
}

export function xCandidate(tweet, cuenta, username) {
  const text = String(tweet.text ?? '');
  const postUrl = `https://x.com/${username}/status/${tweet.id}`;
  const link = (tweet.entities?.urls ?? [])
    .map((u) => u.unwound_url || u.expanded_url)
    .find((u) => u && !/^https?:\/\/(?:x|twitter)\.com\//.test(u));
  const m = tweet.public_metrics ?? {};
  return {
    clave: `x:${tweet.id}`,
    fuente: `X — @${username}`,
    titulo: clip(firstLine(text) || text, 220),
    url: link || postUrl,
    post_url: postUrl,
    fecha: String(tweet.created_at ?? '').slice(0, 10),
    t: tweet.created_at,
    resumen: clip(text, 600),
    tickers: [],
    categoria: cuenta.categoria ?? '',
    tipo: 'news',
    alerta: true,
    edicion: cuenta.edicion ?? 'es',
    social: {
      red: 'x',
      cuenta: username,
      oficial: Boolean(cuenta.oficial),
      likes: m.like_count ?? 0,
      reposts: (m.retweet_count ?? 0) + (m.quote_count ?? 0),
      respuestas: m.reply_count ?? 0,
    },
  };
}

export const X_SIN_SALDO = 'la cuenta de X no tiene saldo: carga créditos en console.x.com';

/** An X call. No balance (402) switches X off for this run; a refused key (401/403) is an error. */
async function xGet(url, auth, state, now) {
  try {
    const data = await getJson(url, auth);
    delete state.x.aviso;
    return data;
  } catch (err) {
    if (err.status === 402) {
      state.x.aviso = { t: now.toISOString(), texto: X_SIN_SALDO };
      throw new FuenteApagada(X_SIN_SALDO);
    }
    if (err.status === 401 || err.status === 403) {
      state.x.aviso = { t: now.toISOString(), texto: 'X rechaza la clave: revisa el secreto X_BEARER_TOKEN' };
      throw new Error(`X rechaza la clave: ${err.message}`);
    }
    throw err;
  }
}

/**
 * The listed accounts' new posts since the last run. Pays per post read, so it
 * asks only for posts newer than the last one it saw (since_id), skips
 * reposts and replies, and stops when today's allowance is spent.
 */
export async function xPosts({ config, state, since, now = new Date(), env = process.env }) {
  const cfg = config.radar.x ?? {};
  const cuentas = cfg.cuentas ?? [];
  if (!env.X_BEARER_TOKEN) throw new FuenteApagada('falta el secreto X_BEARER_TOKEN');
  if (!cuentas.length) throw new FuenteApagada('sin cuentas en radar.x.cuentas');
  if (!state) throw new FuenteApagada('sin tablero no se lleva la cuenta del gasto de X');
  const auth = { Authorization: `Bearer ${env.X_BEARER_TOKEN}` };
  const porPost = cfg.usd_por_post ?? 0.005;
  const porUsuario = cfg.usd_por_usuario ?? 0.01;
  const perAccount = Math.min(100, Math.max(5, cfg.posts_por_cuenta ?? 10));
  state.x ??= {};
  state.x.ids ??= {};
  state.x.desde ??= {};
  state.x.no_existen ??= [];

  let left = xAllowance(state, cfg, now);
  if (left.quedaMes <= 0) throw new FuenteApagada(`tope de X del mes alcanzado (${left.mes.toFixed(2)} de ${left.tope} $)`);

  // Account ids, once: looking a user up is billed too.
  const unknown = cuentas
    .map((c) => c.cuenta)
    .filter((u) => !state.x.ids[u] && !state.x.no_existen.includes(u));
  if (unknown.length) {
    const cost = unknown.length * porUsuario;
    if (cost <= left.quedaHoy) {
      const data = await xGet(`${X_API}/users/by?usernames=${unknown.map(encodeURIComponent).join(',')}`, auth, state, now);
      for (const u of data.data ?? []) state.x.ids[u.username] = u.id;
      for (const e of data.errors ?? []) if (e.value) state.x.no_existen.push(e.value);
      chargeX(state, (data.data?.length ?? 0) * porUsuario, { usuarios: data.data?.length ?? 0 }, now);
      left = xAllowance(state, cfg, now);
    }
  }

  const out = [];
  const notas = [];
  for (const cuenta of cuentas) {
    const id = state.x.ids[cuenta.cuenta];
    if (!id) continue;
    if (perAccount * porPost > left.quedaHoy) {
      notas.push(`asignación de hoy gastada (${left.hoy.toFixed(2)} $)`);
      break;
    }
    const q = new URLSearchParams({
      max_results: String(perAccount),
      exclude: 'retweets,replies',
      'tweet.fields': 'created_at,public_metrics,entities',
    });
    const desde = state.x.desde[cuenta.cuenta];
    if (desde) q.set('since_id', desde);
    else q.set('start_time', since.toISOString().replace(/\.\d{3}Z$/, 'Z'));
    try {
      const data = await xGet(`${X_API}/users/${id}/tweets?${q}`, auth, state, now);
      const tweets = data.data ?? [];
      chargeX(state, tweets.length * porPost, { posts: tweets.length }, now);
      left = xAllowance(state, cfg, now);
      if (data.meta?.newest_id) state.x.desde[cuenta.cuenta] = data.meta.newest_id;
      for (const t of tweets) {
        const c = xCandidate(t, cuenta, cuenta.cuenta);
        if (inWindow(c.t, since)) out.push(c);
      }
    } catch (err) {
      if (err.apagada || /^X rechaza/.test(err.message)) throw err;
      notas.push(`@${cuenta.cuenta}: ${err.message}`);
    }
  }
  const result = topPosts(out, cfg.posts_destacados_por_cuenta ?? 3);
  result.nota = notas.join('; ');
  return result;
}
