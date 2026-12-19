import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blueskyPost, clipGraphemes, estadoRedes, graphemes, redesDe, telegramPost, telegramText } from '../../scripts/oficina/lib/redes.mjs';
import { publicarEnRedes } from '../../scripts/oficina/distribucion.mjs';
import { validateConfig } from '../../scripts/oficina/lib/config.mjs';
import { redesLine } from '../../scripts/oficina/direccion.mjs';

const redes = (over = {}) => ({
  distribucion: {
    utm_campaign: 'oficina',
    redes: {
      bluesky: { activo: true, cuentas: { es: { handle: 'aicw-es.bsky.social', secreto: 'BLUESKY_APP_PASSWORD_ES' }, en: { handle: '', secreto: 'BLUESKY_APP_PASSWORD' } } },
      telegram: { activo: true, secreto: 'TELEGRAM_BOT_TOKEN', canales: { es: '@aicapitalwire_es', en: '' } },
      ...over,
    },
  },
});

/** A fake network: answers each endpoint and keeps what was sent. */
function fakeFetch(answers = {}) {
  const calls = [];
  const fn = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    for (const [part, body] of Object.entries(answers)) {
      if (String(url).includes(part)) {
        const status = body.__status ?? 200;
        return new Response(JSON.stringify(body), { status });
      }
    }
    return new Response('{}', { status: 404 });
  };
  fn.calls = calls;
  return fn;
}

const BSKY = {
  'createSession': { accessJwt: 'jwt', did: 'did:plc:abc' },
  'uploadBlob': { blob: { $type: 'blob', ref: { $link: 'b' }, mimeType: 'image/webp', size: 3 } },
  'createRecord': { uri: 'at://did:plc:abc/app.bsky.feed.post/3kxyz', cid: 'c' },
};

test('Bluesky counts graphemes, not bytes, and cuts on a word', () => {
  assert.equal(graphemes('Política 🇪🇸'), 10);
  const long = 'palabra '.repeat(60);
  const cut = clipGraphemes(long, 300);
  assert.ok(graphemes(cut) <= 300);
  assert.ok(cut.endsWith('…'));
  assert.equal(clipGraphemes('corto', 300), 'corto');
});

test('a Bluesky post goes with a link card and the cover, and never logs the password', async () => {
  const fetchFn = fakeFetch(BSKY);
  const url = await blueskyPost({
    handle: 'aicw-es.bsky.social',
    password: 'secreta',
    text: 'Las pensiones suben un 3,5 % en 2027.',
    card: { uri: 'https://aicapitalwire.com/es/x/?utm_source=bluesky', title: 'T', description: 'D' },
    thumb: new Uint8Array([1, 2, 3]),
    lang: 'es',
    fetchFn,
    now: new Date('2026-12-19T10:00:00Z'),
  });
  assert.equal(url, 'https://bsky.app/profile/aicw-es.bsky.social/post/3kxyz');
  const record = JSON.parse(fetchFn.calls[2].init.body).record;
  assert.equal(record.embed.$type, 'app.bsky.embed.external');
  assert.equal(record.embed.external.thumb.mimeType, 'image/webp');
  assert.deepEqual(record.langs, ['es']);
  assert.equal(fetchFn.calls[1].init.headers.Authorization, 'Bearer jwt');

  const refused = fakeFetch({ createSession: { __status: 401, message: 'Invalid identifier or password' } });
  await assert.rejects(
    blueskyPost({ handle: 'h', password: 'secreta', text: 't', card: { uri: 'u', title: 't' }, fetchFn: refused }),
    (e) => /Bluesky no deja entrar: 401/.test(e.message) && !e.message.includes('secreta'),
  );
});

test('Telegram gets bold title, points and the link, with HTML escaped', async () => {
  const text = telegramText({ title: 'A & B <c>', description: 'Desc', points: ['uno', 'dos', 'tres', 'cuatro'], link: 'https://aicapitalwire.com/es/x/' });
  assert.match(text, /^<b>A &amp; B &lt;c&gt;<\/b>/);
  assert.equal((text.match(/• /g) ?? []).length, 3);
  const fetchFn = fakeFetch({ sendMessage: { ok: true, result: { message_id: 42 } } });
  const url = await telegramPost({ token: 'tok', chat: '@aicapitalwire_es', text, link: 'https://aicapitalwire.com/es/x/', fetchFn });
  assert.equal(url, 'https://t.me/aicapitalwire_es/42');
  const body = JSON.parse(fetchFn.calls[0].init.body);
  assert.equal(body.parse_mode, 'HTML');
  assert.equal(body.link_preview_options.prefer_large_media, true);
});

test('a network posts an edition only with its account and its secret', () => {
  const config = redes();
  assert.deepEqual(redesDe(config, 'es', {}).map((r) => r.red), []);
  assert.deepEqual(redesDe(config, 'es', { BLUESKY_APP_PASSWORD_ES: 'p', TELEGRAM_BOT_TOKEN: 't' }).map((r) => r.red), ['bluesky', 'telegram']);
  assert.deepEqual(redesDe(config, 'en', { BLUESKY_APP_PASSWORD: 'p', TELEGRAM_BOT_TOKEN: 't' }), [], 'no English account yet');
  const estado = estadoRedes(config, { TELEGRAM_BOT_TOKEN: 't' });
  assert.equal(estado.find((e) => e.edicion === 'es').bluesky, 'falta el secreto BLUESKY_APP_PASSWORD_ES');
  assert.equal(estado.find((e) => e.edicion === 'es').telegram, '@aicapitalwire_es');
  assert.match(redesLine({}, config)[0], /Bluesky @aicw-es\.bsky\.social \(por comprobar\)/);
});

test('each article is posted once per network, and a refusal is a warning, not a crash', async () => {
  const config = redes();
  const env = { BLUESKY_APP_PASSWORD_ES: 'p', TELEGRAM_BOT_TOKEN: 't' };
  const item = {
    slug: 'pensiones-2027',
    edicion: 'es',
    data: { title: 'Las pensiones suben', description: 'Desc', image: '/images/no-existe.webp' },
    body: '<div class="takeaways"><ul><li>Uno</li></ul></div>',
    copy: { bluesky: 'Las pensiones suben un 3,5 %.' },
  };
  const state = { eventos: [] };
  const fetchFn = fakeFetch({ ...BSKY, sendMessage: { ok: true, result: { message_id: 7 } } });
  const notes = await publicarEnRedes({ config, state, items: [item], env, fetchFn });
  assert.equal(notes.length, 2);
  assert.deepEqual(state.redes.publicados, ['bluesky:es:pensiones-2027', 'telegram:es:pensiones-2027']);
  const card = JSON.parse(fetchFn.calls.find((c) => c.url.includes('createRecord')).init.body).record.embed.external;
  assert.match(card.uri, /\/es\/pensiones-2027\/\?utm_source=bluesky/);
  assert.equal(card.thumb, undefined, 'no cover on disk, no thumb');

  const again = fakeFetch({ ...BSKY, sendMessage: { ok: true, result: { message_id: 8 } } });
  assert.deepEqual(await publicarEnRedes({ config, state, items: [item], env, fetchFn: again }), []);
  assert.equal(again.calls.length, 0, 'nothing is posted twice');

  const st2 = { eventos: [] };
  const broken = fakeFetch({ createSession: { __status: 401, message: 'no' }, sendMessage: { ok: true, result: { message_id: 9 } } });
  await publicarEnRedes({ config, state: st2, items: [item], env, fetchFn: broken });
  assert.ok(st2.eventos.some((e) => e.tipo === 'aviso' && /^Bluesky/.test(e.msg)));
  assert.deepEqual(st2.redes.publicados, ['telegram:es:pensiones-2027'], 'Telegram still goes out');
});

test('the config refuses a handle with @ and a channel without it', () => {
  const base = () => JSON.parse(JSON.stringify(validConfig));
  const c1 = base();
  c1.distribucion.redes = { bluesky: { activo: true, cuentas: { es: { handle: '@x.bsky.social', secreto: 'BLUESKY_APP_PASSWORD_ES' } } } };
  assert.throws(() => validateConfig(c1), /sin @/);
  const c2 = base();
  c2.distribucion.redes = { telegram: { activo: true, canales: { es: 'aicapitalwire' } } };
  assert.throws(() => validateConfig(c2), /@nombre del canal/);
  const c3 = base();
  delete c3.distribucion.redes;
  assert.equal(validateConfig(c3).distribucion.redes.bluesky.activo, false, 'missing means off');
});

const validConfig = {
  pausa: false,
  modelo: 'claude-opus-5-5',
  revisor: 'lucas',
  gasto: { tope_mensual_usd: 20, tope_por_articulo_usd: 2 },
  departamentos: Object.fromEntries(
    ['radar', 'planificacion', 'investigacion', 'redaccion', 'verificacion', 'seo', 'publicacion', 'mantenimiento', 'distribucion', 'direccion', 'vigia'].map((d) => [d, true]),
  ),
  redaccion: { dias: [1, 2, 3, 4, 5], max_prs_abiertos: 3, rondas_de_correccion: 2 },
  radar: { dias_atras: 2, tickers: [] },
  trackers: { umbral_por_defecto: { relativo: 0.05 } },
  mantenimiento: { umbral_cambio: 0.1 },
  autopublicacion: { notas_de_datos: false, racha_minima: 10 },
  distribucion: { utm_campaign: 'oficina' },
};
