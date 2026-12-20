/**
 * The networks Distribución posts to by itself: Bluesky (AT Protocol, with an
 * app password), a Telegram channel (a bot that is an admin of the channel) and
 * X (a thread, as the account that authorized the app with x-autorizar.mjs).
 * LinkedIn stays in the «Para redes» issue for Lucas to post by hand.
 *
 * Every credential comes from a GitHub secret named in oficina/config.json;
 * without it, that network is simply off. Nothing here ever logs a credential.
 */

import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

const BLUESKY_MAX = 300;
const TELEGRAM_MAX = 4096;
const THUMB_MAX_BYTES = 976_000;

/** Graphemes, as Bluesky counts them (an emoji or an accented letter is one). */
export function graphemes(text) {
  return [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)].length;
}

/** Cuts to n graphemes, on a word boundary where there is one, with an ellipsis. */
export function clipGraphemes(text, n) {
  const parts = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)].map((s) => s.segment);
  if (parts.length <= n) return text;
  const cut = parts.slice(0, n - 1).join('');
  const space = cut.lastIndexOf(' ');
  return `${(space > n * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

const escapeHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

async function call(fetchFn, url, init, what) {
  const res = await fetchFn(url, { ...init, signal: AbortSignal.timeout(20000) });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    // Not JSON: the status says enough.
  }
  if (!res.ok || data?.ok === false) {
    // The message, never the request: it carries the credential.
    const reason = data?.message ?? data?.description ?? data?.error ?? res.statusText;
    const err = new Error(`${what}: ${res.status} ${String(reason).slice(0, 160)}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

/**
 * Posts to Bluesky with a link card (title, description, cover).
 *
 * @param {object} o
 * @param {string} o.handle       e.g. aicapitalwire.bsky.social
 * @param {string} o.password     an app password (Settings → Privacy and security → App passwords), never the account's
 * @param {string} o.text         the post, up to 300 graphemes; the link goes in the card, not in the text
 * @param {{uri: string, title: string, description: string}} o.card
 * @param {Uint8Array|null} [o.thumb]  the cover image bytes
 * @param {string} [o.thumbType]
 * @param {string} [o.lang]       'es' or 'en'
 * @returns {Promise<string>} the post's public URL
 */
export async function blueskyPost({ handle, password, text, card, thumb = null, thumbType = 'image/webp', lang = 'en', pds = 'https://bsky.social', fetchFn = fetch, now = new Date() }) {
  const session = await call(
    fetchFn,
    `${pds}/xrpc/com.atproto.server.createSession`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier: handle, password }) },
    'Bluesky no deja entrar',
  );
  const auth = { Authorization: `Bearer ${session.accessJwt}` };

  const external = { uri: card.uri, title: clipGraphemes(card.title, 300), description: clipGraphemes(card.description ?? '', 1000) };
  if (thumb && thumb.length <= THUMB_MAX_BYTES) {
    try {
      const up = await call(
        fetchFn,
        `${pds}/xrpc/com.atproto.repo.uploadBlob`,
        { method: 'POST', headers: { ...auth, 'Content-Type': thumbType }, body: thumb },
        'Bluesky no acepta la portada',
      );
      external.thumb = up.blob;
    } catch {
      // A card without a picture is still a card.
    }
  }

  const record = {
    $type: 'app.bsky.feed.post',
    text: clipGraphemes(text, BLUESKY_MAX),
    createdAt: now.toISOString(),
    langs: [lang],
    embed: { $type: 'app.bsky.embed.external', external },
  };
  const out = await call(
    fetchFn,
    `${pds}/xrpc/com.atproto.repo.createRecord`,
    { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ repo: session.did, collection: 'app.bsky.feed.post', record }) },
    'Bluesky no publica',
  );
  const rkey = String(out.uri ?? '').split('/').pop();
  return `https://bsky.app/profile/${handle}/post/${rkey}`;
}

/** The Telegram message: bold title, the summary, up to three key points, the link. */
export function telegramText({ title, description, points = [], link }) {
  const lines = [`<b>${escapeHtml(title)}</b>`, '', escapeHtml(description)];
  if (points.length) lines.push('', ...points.slice(0, 3).map((p) => `• ${escapeHtml(p)}`));
  lines.push('', escapeHtml(link));
  const text = lines.join('\n');
  return text.length <= TELEGRAM_MAX ? text : `${text.slice(0, TELEGRAM_MAX - 1)}…`;
}

/**
 * Posts to a Telegram channel through a bot that is one of its admins. The
 * link preview (with the article's cover, from its Open Graph tags) goes on top.
 *
 * @returns {Promise<string>} the message's public URL when the channel has a public @name
 */
export async function telegramPost({ token, chat, text, link, fetchFn = fetch }) {
  const out = await call(
    fetchFn,
    `https://api.telegram.org/bot${token}/sendMessage`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chat,
        text,
        parse_mode: 'HTML',
        link_preview_options: { url: link, prefer_large_media: true, show_above_text: true },
      }),
    },
    'Telegram no publica',
  );
  const id = out?.result?.message_id;
  return chat.startsWith('@') && id ? `https://t.me/${chat.slice(1)}/${id}` : '';
}


// --- X ---------------------------------------------------------------------------
//
// Posting needs a user token (OAuth 2.0). Its access token lasts 2 hours and its
// refresh token is single use: every refresh returns a new one and kills the old.
// The repository is public, so the new refresh token cannot be kept in a file or
// in clear in the board issue. It is kept in the board's memory encrypted with
// AES-256-GCM, under a key that only exists as the secret X_CLAVE_ESTADO. The
// secret X_REFRESH_TOKEN is only the seed of that chain: once a refresh has been
// made, the encrypted copy is the live one, and the seed is used again only if
// it is changed (a new authorization).

export const X_TOKEN_URL = 'https://api.x.com/2/oauth2/token';
export const X_TWEETS_URL = 'https://api.x.com/2/tweets';
export const X_MEDIA_URL = 'https://api.x.com/2/media/upload';
export const X_SECRETS = ['X_CLIENT_ID', 'X_CLIENT_SECRET', 'X_REFRESH_TOKEN', 'X_CLAVE_ESTADO'];
const X_MAX = 280;
const X_MAX_POSTS = 6;
const SEAL_AAD = Buffer.from('acw-x-token-v1');

/** What X counts of a post: a link is always 23, whatever its length. */
export const xLength = (text) => text.replace(/https?:\/\/\S+/g, 'x'.repeat(23)).length;

/** The thread as it will be sent, or why it will not be: empty posts go, a post over 280 stops everything. */
export function hiloX(posts) {
  const limpios = (Array.isArray(posts) ? posts : []).map((p) => String(p ?? '').trim()).filter(Boolean);
  if (!limpios.length) return { problema: 'no hay hilo de X en el issue' };
  if (limpios.length > X_MAX_POSTS) return { problema: `el hilo tiene ${limpios.length} posts (como mucho ${X_MAX_POSTS})` };
  const largo = limpios.findIndex((p) => xLength(p) > X_MAX);
  if (largo >= 0) return { problema: `el post ${largo + 1} del hilo pasa de ${X_MAX} caracteres (${xLength(limpios[largo])})` };
  return { posts: limpios };
}

/**
 * What X charges for a thread (https://docs.x.com/x-api/getting-started/pricing):
 * a post that carries a link costs far more than one without. The prices are in
 * the config, because X changes them.
 */
export function xCosteHilo(posts, precios = {}, imagenes = 0) {
  const sin = precios.usd_por_post ?? 0.015;
  const con = precios.usd_por_post_con_enlace ?? 0.2;
  const total = posts.reduce((t, p) => t + (/https?:\/\/\S+/.test(p) ? con : sin), 0) + xCosteImagenes(imagenes, precios);
  return Math.round(total * 1e4) / 1e4;
}

/**
 * X's price list has no line for uploading an image, so each one is counted at
 * a small guess (`usd_por_imagen`, 0.005): too high is safe, too low is not.
 */
export const xCosteImagenes = (n, precios = {}) => n * (precios.usd_por_imagen ?? 0.005);

const sealKey = (secret) => createHash('sha256').update(`acw-x-token-v1:${secret}`).digest();

/** Encrypts a token for the board: «v1.iv.tag.ciphertext», all base64url. A new iv every time. */
export function sealToken(token, secret) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', sealKey(secret), iv);
  cipher.setAAD(SEAL_AAD);
  const data = Buffer.concat([cipher.update(String(token), 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), data.toString('base64url')].join('.');
}

/** The token inside, or null when the key is wrong or the text was touched. */
export function openToken(sealed, secret) {
  try {
    const [v, iv, tag, data] = String(sealed).split('.');
    if (v !== 'v1' || !iv || !tag || !data) return null;
    const decipher = createDecipheriv('aes-256-gcm', sealKey(secret), Buffer.from(iv, 'base64url'));
    decipher.setAAD(SEAL_AAD);
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

/** Which seed a chain of refresh tokens started from; a hash, so it says nothing about the token. */
export const seedId = (seed) => createHash('sha256').update(String(seed)).digest('hex').slice(0, 16);

async function xCall(fetchFn, url, init, what) {
  const res = await fetchFn(url, { ...init, signal: AbortSignal.timeout(20000) });
  let data = null;
  try {
    data = await res.json();
  } catch {
    // Not JSON: the status says enough.
  }
  // X has answered an error with a 200 and a problem+json body: a missing result is a failure too.
  const failed = !res.ok || data?.type?.startsWith?.('https://api.x.com/2/problems') || data?.error;
  if (failed) {
    const status = res.ok ? 400 : res.status;
    const reason = status === 402 ? 'la cuenta de X no tiene saldo (console.x.com)' : (data?.error_description ?? data?.detail ?? data?.title ?? data?.error ?? res.statusText);
    // The message, never the request: it carries the credential.
    const err = new Error(`${what}: ${status} ${String(reason).slice(0, 200)}`);
    err.status = status;
    throw err;
  }
  return data;
}

const basicAuth = (id, secret) => `Basic ${Buffer.from(`${id}:${secret}`).toString('base64')}`;

/** Trades a refresh token for a new access token and a new refresh token (the old one stops working). */
export async function xRefresh({ clientId, clientSecret, refreshToken, fetchFn = fetch }) {
  try {
    const data = await xCall(
      fetchFn,
      X_TOKEN_URL,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: basicAuth(clientId, clientSecret) },
        body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken, client_id: clientId }),
      },
      'X no renueva el permiso',
    );
    if (!data?.access_token || !data?.refresh_token) throw Object.assign(new Error('X no renueva el permiso: la respuesta no trae tokens'), { status: 502 });
    return data;
  } catch (err) {
    if (err.status === 400 || err.status === 401) {
      err.message += '. Si el permiso se ha perdido: ejecuta x-autorizar.mjs en tu ordenador y pon el refresh token nuevo en el secreto X_REFRESH_TOKEN';
    }
    throw err;
  }
}

/**
 * An access token for this run. Takes the live refresh token (the encrypted one
 * in the board if it continues the seed secret, the seed otherwise), refreshes,
 * and saves the new refresh token BEFORE anything is posted: it is the only
 * copy there is. `persistir` writes the board; if that fails, the run's final
 * save tries again.
 */
export async function xAccessToken({ state, env = process.env, fetchFn = fetch, now = new Date(), persistir = async () => {}, info = {} }) {
  state.redes ??= {};
  const semilla = seedId(env.X_REFRESH_TOKEN);
  const guardado = state.redes.x_token;
  const vivo = guardado?.semilla === semilla ? openToken(guardado.cifrado, env.X_CLAVE_ESTADO) : null;
  const tokens = await xRefresh({ clientId: env.X_CLIENT_ID, clientSecret: env.X_CLIENT_SECRET, refreshToken: vivo ?? env.X_REFRESH_TOKEN, fetchFn });
  state.redes.x_token = { semilla, cifrado: sealToken(tokens.refresh_token, env.X_CLAVE_ESTADO), t: now.toISOString() };
  await Promise.resolve(persistir()).catch(() => {});
  // What this authorization allows, as X says it: lets the caller know whether photos can go up.
  info.scope = String(tokens.scope ?? '');
  return tokens.access_token;
}

/**
 * Posts a thread: the first post, then each one as a reply to the one before.
 * If a later post fails, the error carries `url` and `hechos` so what is
 * already out is not posted again.
 *
 * `medios[i]` are the ids (from xSubirImagen) of the photos that go on post i.
 *
 * @returns {Promise<string>} the first post's public URL
 */
export async function xPostThread({ accessToken, posts, medios = [], usuario = 'i', fetchFn = fetch }) {
  const ids = [];
  const url = () => `https://x.com/${usuario || 'i'}/status/${ids[0]}`;
  for (const [i, text] of posts.entries()) {
    const body = i === 0 ? { text } : { text, reply: { in_reply_to_tweet_id: ids[i - 1] } };
    if (medios[i]?.length) body.media = { media_ids: medios[i] };
    try {
      const data = await xCall(
        fetchFn,
        X_TWEETS_URL,
        { method: 'POST', headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) },
        'X no publica',
      );
      if (!data?.data?.id) throw Object.assign(new Error('X no publica: la respuesta no trae el id del post'), { status: 502 });
      ids.push(data.data.id);
    } catch (err) {
      if (i > 0) Object.assign(err, { url: url(), hechos: i, total: posts.length });
      throw err;
    }
  }
  return url();
}

/**
 * Uploads one image for a post and returns its id. It needs the «media»
 * permission, which a token authorised before it was added does not have: that
 * is the one failure with a name, so the editor is told what to do.
 */
export async function xSubirImagen({ accessToken, bytes, tipo = 'image/webp', nombre = 'foto', fetchFn = fetch }) {
  const form = new FormData();
  form.set('media_category', 'tweet_image');
  form.set('media', new Blob([bytes], { type: tipo }), nombre);
  try {
    const data = await xCall(fetchFn, X_MEDIA_URL, { method: 'POST', headers: { Authorization: `Bearer ${accessToken}` }, body: form }, 'X no sube la foto');
    const id = data?.data?.id;
    if (!id) throw Object.assign(new Error('X no sube la foto: la respuesta no trae el id'), { status: 502 });
    return String(id);
  } catch (err) {
    if (err.status === 401 || err.status === 403) {
      err.faltaPermiso = true;
      err.message += '. Falta el permiso «media»: ejecuta x-autorizar.mjs otra vez en tu ordenador y pon el refresh token nuevo en el secreto X_REFRESH_TOKEN';
    }
    throw err;
  }
}

/** Which networks are on for an edition: account configured and its secret present. */
export function redesDe(config, edicion, env = process.env) {
  const r = config.distribucion?.redes ?? {};
  const out = [];
  const bsky = r.bluesky?.activo ? r.bluesky.cuentas?.[edicion] : null;
  if (bsky?.handle && env[bsky.secreto]) out.push({ red: 'bluesky', handle: bsky.handle, password: env[bsky.secreto] });
  const canal = r.telegram?.activo ? r.telegram.canales?.[edicion] : null;
  if (canal && env[r.telegram.secreto ?? 'TELEGRAM_BOT_TOKEN']) out.push({ red: 'telegram', chat: canal, token: env[r.telegram.secreto ?? 'TELEGRAM_BOT_TOKEN'] });
  const x = r.x?.activo && (r.x.ediciones ?? ['en', 'es']).includes(edicion) ? r.x : null;
  if (x && X_SECRETS.every((n) => env[n])) out.push({ red: 'x', usuario: x.usuario ?? '' });
  return out;
}

/**
 * One entry per edition for the dashboard: on, or what it is missing. With
 * env null (the dashboard outside Distribución, which has no network
 * secrets) a configured account reads "por comprobar".
 */
export function estadoRedes(config, env = process.env) {
  const r = config.distribucion?.redes ?? {};
  const lines = [];
  for (const edicion of ['en', 'es']) {
    const b = r.bluesky?.cuentas?.[edicion];
    const t = r.telegram?.canales?.[edicion];
    const tgSecret = r.telegram?.secreto ?? 'TELEGRAM_BOT_TOKEN';
    const has = (name) => (env === null ? null : Boolean(env[name]));
    const bs = !r.bluesky?.activo ? 'apagado' : !b?.handle ? 'sin cuenta' : has(b.secreto) === false ? `falta el secreto ${b.secreto}` : `@${b.handle}${has(b.secreto) === null ? ' (por comprobar)' : ''}`;
    const tg = !r.telegram?.activo ? 'apagado' : !t ? 'sin canal' : has(tgSecret) === false ? `falta el secreto ${tgSecret}` : `${t}${has(tgSecret) === null ? ' (por comprobar)' : ''}`;
    const x = r.x;
    const faltan = env === null ? [] : X_SECRETS.filter((n) => !env[n]);
    const xs = !x?.activo ? 'apagado' : !(x.ediciones ?? ['en', 'es']).includes(edicion) ? 'sin esta edición' : faltan.length ? `falta el secreto ${faltan[0]}` : `@${x.usuario || '?'}${env === null ? ' (por comprobar)' : ''}`;
    lines.push({ edicion, bluesky: bs, telegram: tg, x: xs });
  }
  return lines;
}
