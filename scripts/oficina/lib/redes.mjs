/**
 * The networks Distribución posts to by itself, because posting there is free:
 * Bluesky (AT Protocol, with an app password) and a Telegram channel (a bot
 * that is an admin of the channel). X and LinkedIn stay in the «Para redes»
 * issue for Lucas to post by hand.
 *
 * Every credential comes from a GitHub secret named in oficina/config.json;
 * without it, that network is simply off. Nothing here ever logs a credential.
 */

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

/** Which networks are on for an edition: account configured and its secret present. */
export function redesDe(config, edicion, env = process.env) {
  const r = config.distribucion?.redes ?? {};
  const out = [];
  const bsky = r.bluesky?.activo ? r.bluesky.cuentas?.[edicion] : null;
  if (bsky?.handle && env[bsky.secreto]) out.push({ red: 'bluesky', handle: bsky.handle, password: env[bsky.secreto] });
  const canal = r.telegram?.activo ? r.telegram.canales?.[edicion] : null;
  if (canal && env[r.telegram.secreto ?? 'TELEGRAM_BOT_TOKEN']) out.push({ red: 'telegram', chat: canal, token: env[r.telegram.secreto ?? 'TELEGRAM_BOT_TOKEN'] });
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
    lines.push({ edicion, bluesky: bs, telegram: tg });
  }
  return lines;
}
