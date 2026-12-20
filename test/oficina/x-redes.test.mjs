import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { estadoRedes, hiloX, openToken, redesDe, sealToken, seedId, xAccessToken, xCosteHilo, xPostThread, xRefresh } from '../../scripts/oficina/lib/redes.mjs';
import { leerIssueRedes, publicarEnRedes, socialIssueBody } from '../../scripts/oficina/distribucion.mjs';
import { redesLine } from '../../scripts/oficina/direccion.mjs';
import { validateConfig } from '../../scripts/oficina/lib/config.mjs';
import { copiarClave, copiarToken } from '../../scripts/oficina/x-autorizar.mjs';

const ENV = { X_CLIENT_ID: 'CID', X_CLIENT_SECRET: 'CSECRET', X_REFRESH_TOKEN: 'SEED', X_CLAVE_ESTADO: 'la-clave-del-estado' };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });

/**
 * A fake X. Refresh tokens are single use, as X's are: the one that is alive is
 * the last one handed out, and any other is refused.
 */
function fakeX({ alive = 'SEED', tweet = null } = {}) {
  const calls = [];
  let tweets = 0;
  let refreshes = 0;
  const fn = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (String(url).includes('oauth2/token')) {
      const sent = init.body.get('refresh_token');
      if (sent !== alive) return json({ error: 'invalid_request', error_description: 'Value passed for the token was invalid.' }, 400);
      refreshes += 1;
      alive = `RT${refreshes}`;
      return json({ access_token: `AT${refreshes}`, refresh_token: alive, expires_in: 7200, scope: 'tweet.read tweet.write' });
    }
    if (String(url).endsWith('/2/tweets')) {
      tweets += 1;
      return tweet?.(tweets, init) ?? json({ data: { id: `10${tweets}`, text: 'x' } }, 201);
    }
    return json({}, 404);
  };
  fn.calls = calls;
  fn.alive = () => alive;
  fn.tweets = () => calls.filter((c) => c.url.endsWith('/2/tweets'));
  fn.refreshes = () => calls.filter((c) => c.url.includes('oauth2/token'));
  return fn;
}

const redes = (x = {}) => ({
  distribucion: {
    utm_campaign: 'oficina',
    redes: { x: { activo: true, usuario: 'AICapitalWire', ediciones: ['en', 'es'], max_hilos_al_dia: 4, ...x } },
  },
});
const item = (slug, x_hilo, edicion = 'en') => ({ slug, edicion, data: { title: `Título ${slug}`, description: 'd' }, body: '', copy: { x_hilo } });

test('el token se guarda cifrado: ida y vuelta, y no se abre con otra clave ni si lo tocan', () => {
  const sealed = sealToken('refresh-secreto', 'clave');
  assert.ok(!sealed.includes('refresh-secreto'));
  assert.match(sealed, /^v1\.[\w-]+\.[\w-]+\.[\w-]+$/);
  assert.equal(openToken(sealed, 'clave'), 'refresh-secreto');
  assert.equal(openToken(sealed, 'otra'), null);
  assert.equal(openToken(`${sealed.slice(0, -2)}AA`, 'clave'), null, 'tampered');
  assert.equal(openToken('basura', 'clave'), null);
  assert.notEqual(sealToken('refresh-secreto', 'clave'), sealed, 'a new iv every time');
});

test('hiloX: quita lo vacío, y un post de más de 280 (con enlaces a 23) lo para todo', () => {
  assert.deepEqual(hiloX(['  uno ', '', 'dos']).posts, ['uno', 'dos']);
  assert.match(hiloX([]).problema, /no hay hilo/);
  assert.match(hiloX(Array(7).fill('a')).problema, /como mucho 6/);
  assert.match(hiloX(['a'.repeat(281)]).problema, /post 1 .*\(281\)/);
  assert.ok(hiloX([`Mira https://aicapitalwire.com/${'a'.repeat(400)}/ y ${'b'.repeat(240)}`]).posts, 'the link counts 23');
});

test('xRefresh: cliente confidencial, y el error dice qué hacer sin enseñar el secreto', async () => {
  const fetchFn = fakeX();
  const t = await xRefresh({ clientId: 'CID', clientSecret: 'CSECRET', refreshToken: 'SEED', fetchFn });
  assert.equal(t.access_token, 'AT1');
  const call = fetchFn.refreshes()[0];
  assert.equal(call.init.headers.Authorization, `Basic ${Buffer.from('CID:CSECRET').toString('base64')}`);
  assert.equal(call.init.body.get('grant_type'), 'refresh_token');
  await assert.rejects(
    xRefresh({ clientId: 'CID', clientSecret: 'CSECRET', refreshToken: 'SEED', fetchFn }), // already used
    (e) => /400/.test(e.message) && /x-autorizar\.mjs/.test(e.message) && /X_REFRESH_TOKEN/.test(e.message) && !e.message.includes('CSECRET'),
  );
  const problem = async () => json({ type: 'https://api.x.com/2/problems/invalid-request', title: 'Invalid Request', detail: 'code expired' });
  await assert.rejects(xRefresh({ clientId: 'c', clientSecret: 's', refreshToken: 'r', fetchFn: problem }), /code expired/, 'a problem+json with 200 is a failure');
});

test('la cadena de refresh tokens: semilla, luego el cifrado del tablero, y una semilla nueva la reinicia', async () => {
  const x = fakeX({ alive: 'SEED' });
  const state = {};
  let guardado = null;
  const persistir = async () => {
    guardado = state.redes.x_token; // what the board would have by now
  };
  assert.equal(await xAccessToken({ state, env: ENV, fetchFn: x, persistir }), 'AT1');
  assert.equal(guardado.semilla, seedId('SEED'));
  assert.equal(openToken(guardado.cifrado, ENV.X_CLAVE_ESTADO), 'RT1', 'saved before anything is posted');
  assert.ok(!JSON.stringify(state).includes('RT1'), 'never in clear in the state');

  // The next run: the seed secret is still SEED, but the live token is the encrypted one.
  assert.equal(await xAccessToken({ state, env: ENV, fetchFn: x }), 'AT2');
  assert.equal(openToken(state.redes.x_token.cifrado, ENV.X_CLAVE_ESTADO), 'RT2');

  // A new authorization: another seed, and the old chain is dropped.
  const nuevo = { ...ENV, X_REFRESH_TOKEN: 'SEED-NUEVA' };
  const y = fakeX({ alive: 'SEED-NUEVA' });
  assert.equal(await xAccessToken({ state, env: nuevo, fetchFn: y }), 'AT1');
  assert.equal(state.redes.x_token.semilla, seedId('SEED-NUEVA'));

  // A board that cannot be written does not stop the post.
  const z = fakeX({ alive: 'SEED' });
  await xAccessToken({ state: {}, env: ENV, fetchFn: z, persistir: async () => { throw new Error('GitHub 502'); } });
});

test('con otra clave de estado no se puede abrir la cadena: error claro', async () => {
  const x = fakeX({ alive: 'SEED' });
  const state = {};
  await xAccessToken({ state, env: ENV, fetchFn: x });
  await assert.rejects(xAccessToken({ state, env: { ...ENV, X_CLAVE_ESTADO: 'otra' }, fetchFn: x }), /x-autorizar\.mjs/);
});

test('xPostThread: cada post responde al anterior y devuelve el enlace al primero', async () => {
  const x = fakeX();
  const url = await xPostThread({ accessToken: 'AT', posts: ['uno', 'dos', 'tres'], usuario: 'AICapitalWire', fetchFn: x });
  assert.equal(url, 'https://x.com/AICapitalWire/status/101');
  const bodies = x.tweets().map((c) => JSON.parse(c.init.body));
  assert.deepEqual(bodies[0], { text: 'uno' });
  assert.deepEqual(bodies[1], { text: 'dos', reply: { in_reply_to_tweet_id: '101' } });
  assert.deepEqual(bodies[2], { text: 'tres', reply: { in_reply_to_tweet_id: '102' } });
  assert.equal(x.tweets()[0].init.headers.Authorization, 'Bearer AT');
});

test('xPostThread: si falla a medias, el error trae lo que ya salió; si falla el primero, no', async () => {
  const fail = (at, status = 403, title = 'Forbidden') => (n) => (n === at ? json({ title, detail: 'no' }, status) : null);
  await assert.rejects(
    xPostThread({ accessToken: 'AT', posts: ['uno', 'dos'], usuario: 'u', fetchFn: fakeX({ tweet: fail(2) }) }),
    (e) => e.url === 'https://x.com/u/status/101' && e.hechos === 1 && e.total === 2,
  );
  await assert.rejects(
    xPostThread({ accessToken: 'AT', posts: ['uno', 'dos'], fetchFn: fakeX({ tweet: fail(1, 402, 'CreditsDepleted') }) }),
    (e) => e.url === undefined && /402 la cuenta de X no tiene saldo/.test(e.message),
  );
});

test('X es una red más: con su cuenta y los cuatro secretos, por edición', () => {
  const config = redes({ ediciones: ['en'] });
  assert.deepEqual(redesDe(config, 'en', ENV).map((r) => r.red), ['x']);
  assert.equal(redesDe(config, 'en', ENV)[0].usuario, 'AICapitalWire');
  assert.deepEqual(redesDe(config, 'es', ENV), [], 'not in this edition');
  assert.deepEqual(redesDe(config, 'en', { ...ENV, X_CLAVE_ESTADO: '' }), [], 'one secret missing: off');
  assert.deepEqual(redesDe(redes({ activo: false }), 'en', ENV), []);
  const e = estadoRedes(config, { X_CLIENT_ID: 'a' });
  assert.equal(e.find((l) => l.edicion === 'en').x, 'falta el secreto X_CLIENT_SECRET');
  assert.equal(e.find((l) => l.edicion === 'es').x, 'sin esta edición');
  assert.equal(estadoRedes(config, null).find((l) => l.edicion === 'en').x, '@AICapitalWire (por comprobar)');
  assert.match(redesLine({}, config)[0], /X @AICapitalWire \(por comprobar\)/);
  assert.match(redesLine({}, config)[0], /LinkedIn lo publicas tú/);
});

test('publicarEnRedes con X: un hilo por artículo, una sola renovación por tirada, una sola vez', async () => {
  const config = redes();
  const x = fakeX();
  const state = { eventos: [] };
  const items = [item('uno', ['Mira https://aicapitalwire.com/uno/', 'Segundo post']), item('dos', ['Otro hilo'], 'es')];
  const notes = await publicarEnRedes({ config, state, items, env: ENV, fetchFn: x });
  assert.deepEqual(state.redes.publicados, ['x:en:uno', 'x:es:dos']);
  assert.equal(x.refreshes().length, 1, 'the refresh token is single use: one refresh per run');
  assert.equal(x.tweets().length, 3);
  assert.match(notes[0], /^X: https:\/\/x\.com\/AICapitalWire\/status\/101$/);

  const again = fakeX({ alive: x.alive() });
  assert.deepEqual(await publicarEnRedes({ config, state, items, env: ENV, fetchFn: again }), []);
  assert.equal(again.calls.length, 0, 'nothing is posted twice, and X is not even asked');

  const visible = JSON.stringify([notes, state.eventos]);
  for (const secreto of ['CSECRET', 'SEED', 'RT1', 'AT1', 'la-clave-del-estado']) assert.ok(!visible.includes(secreto), `${secreto} must not leak into the log`);
});

test('publicarEnRedes con X: el tope diario, un hilo malo y un hilo a medias', async () => {
  const config = redes({ max_hilos_al_dia: 1 });
  const x = fakeX();
  const state = { eventos: [] };
  const notes = await publicarEnRedes({ config, state, items: [item('a', ['uno']), item('b', ['dos'])], env: ENV, fetchFn: x });
  assert.deepEqual(state.redes.publicados, ['x:en:a']);
  assert.ok(notes.some((n) => /tope de 1 hilos al día/.test(n)));

  const malo = fakeX();
  const st2 = { eventos: [] };
  const n2 = await publicarEnRedes({ config: redes(), state: st2, items: [item('c', ['a'.repeat(300)])], env: ENV, fetchFn: malo });
  assert.equal(malo.calls.length, 0, 'an invalid thread costs nothing: no refresh, no post');
  assert.match(n2[0], /pasa de 280/);
  assert.ok(st2.eventos.some((e) => e.tipo === 'aviso' && /^X:/.test(e.msg)));

  const mitad = fakeX({ tweet: (n) => (n === 2 ? json({ title: 'Forbidden', detail: 'duplicate content' }, 403) : null) });
  const st3 = { eventos: [] };
  const n3 = await publicarEnRedes({ config: redes(), state: st3, items: [item('d', ['uno', 'dos'])], env: ENV, fetchFn: mitad });
  assert.deepEqual(st3.redes.publicados, ['x:en:d'], 'the first post is out: never posted again');
  assert.match(n3[0], /hilo a medias \(1 de 2\) en https:\/\/x\.com\/AICapitalWire\/status\/101/);
});

test('el issue «Para redes» lleva el hilo de X y se lee lo que Lucas haya cambiado', () => {
  const copy = { x_hilo: ['Primero https://aicapitalwire.com/a/', 'Segundo'], linkedin: 'L', bluesky: 'B' };
  const body = socialIssueBody({ slug: 'microsoft-capex', data: { title: 'T' }, copy, redes: ['bluesky', 'x'] });
  assert.match(body, /Bluesky y X: no sale nada hasta que tú lo digas/);
  assert.match(body, /^LinkedIn no se publica solo/m);
  assert.deepEqual(leerIssueRedes(body).x_hilo, copy.x_hilo);
  const editado = body.replace('Segundo', 'Segundo, corregido');
  assert.deepEqual(leerIssueRedes(editado).x_hilo, ['Primero https://aicapitalwire.com/a/', 'Segundo, corregido']);
  const sinX = socialIssueBody({ slug: 'microsoft-capex', data: { title: 'T' }, copy, redes: ['bluesky'] });
  assert.match(sinX, /^X y LinkedIn no se publican solos/m, 'without X the old wording stays');
});

test('la config acepta el bloque de X y rechaza lo que no sea una cuenta', async () => {
  const base = JSON.parse(await readFile(new URL('../../oficina/config.json', import.meta.url), 'utf8'));
  assert.equal(validateConfig(structuredClone(base)).distribucion.redes.x.usuario, 'AICapitalWire');
  const conUsuario = (usuario) => Object.assign(structuredClone(base), {}) && (() => { const c = structuredClone(base); c.distribucion.redes.x.usuario = usuario; return c; })();
  assert.throws(() => validateConfig(conUsuario('@AICapitalWire')), /sin @/);
  const c = structuredClone(base);
  c.distribucion.redes.x.max_hilos_al_dia = 0;
  assert.throws(() => validateConfig(c), /max_hilos_al_dia/);
  const d = structuredClone(base);
  d.distribucion.redes.x.ediciones = ['fr'];
  assert.throws(() => validateConfig(d), /ediciones/);
  const e = structuredClone(base);
  delete e.distribucion.redes.x;
  assert.equal(validateConfig(e).distribucion.redes.x.activo, false, 'an older config leaves X off');
});

test('los atajos de x-autorizar copian al portapapeles sin imprimir el secreto', async (t) => {
  const { mkdtemp, writeFile, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = await mkdtemp(join(tmpdir(), 'acw-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'x-tokens.json');
  await writeFile(file, JSON.stringify({ access_token: 'AT', refresh_token: 'RT-secreto' }));
  const copied = [];
  const logs = [];
  const log = console.log;
  console.log = (...a) => logs.push(a.join(' '));
  try {
    await copiarToken(file, async (text) => copied.push(text));
    await copiarClave(async (text) => copied.push(text));
  } finally {
    console.log = log;
  }
  assert.equal(copied[0], 'RT-secreto');
  assert.match(copied[1], /^[0-9a-f]{64}$/);
  assert.ok(!logs.join('\n').includes('RT-secreto') && !logs.join('\n').includes(copied[1]), 'nothing secret on screen');
  await assert.rejects(copiarToken(join(dir, 'no-existe.json'), async () => {}), /No encuentro/);
});

test('xCosteHilo: un post con enlace cuesta 13 veces más que uno sin enlace, y los precios son de la config', () => {
  assert.equal(xCosteHilo(['Mira https://aicapitalwire.com/a/', 'dos', 'tres']), 0.23);
  assert.equal(xCosteHilo(['uno', 'dos', 'tres']), 0.045);
  assert.equal(xCosteHilo(['https://a.com', 'b'], { usd_por_post: 0.02, usd_por_post_con_enlace: 0.5 }), 0.52);
});

test('el freno de gasto mensual de X: cuenta lo publicado, para al llegar y empieza de cero el mes siguiente', async () => {
  const config = redes({ max_usd_al_mes: 0.4, max_hilos_al_dia: 10 });
  const x = fakeX();
  const state = { eventos: [] };
  const diciembre = new Date('2026-12-20T10:00:00Z');
  const hilo = (n) => item(`a${n}`, [`Mira https://aicapitalwire.com/a${n}/`, 'dos', 'tres']);
  const notes = await publicarEnRedes({ config, state, items: [hilo(1), hilo(2)], env: ENV, fetchFn: x, now: diciembre });
  assert.deepEqual(state.redes.publicados, ['x:en:a1'], 'the second thread would take the month over 0.40');
  assert.equal(state.redes.x_gasto['2026-12'], 0.23);
  assert.ok(notes.some((n) => /tope de 0\.4 \$ al mes alcanzado \(van 0\.23 \$\)/.test(n)));
  assert.equal(x.tweets().length, 3, 'the blocked thread posted nothing');

  const enero = new Date('2027-01-02T10:00:00Z');
  await publicarEnRedes({ config, state, items: [hilo(3)], env: ENV, fetchFn: fakeX({ alive: x.alive() }), now: enero });
  assert.deepEqual(state.redes.x_gasto, { '2027-01': 0.23 }, 'a new month starts at zero and old months are dropped');
});

test('el freno de gasto: un hilo a medias solo cobra los posts que salieron, y con 0 $ no se publica nada', async () => {
  const mitad = fakeX({ tweet: (n) => (n === 2 ? json({ title: 'Forbidden', detail: 'duplicate' }, 403) : null) });
  const state = { eventos: [] };
  await publicarEnRedes({ config: redes(), state, items: [item('m', ['Mira https://aicapitalwire.com/m/', 'dos'])], env: ENV, fetchFn: mitad });
  const mes = new Date().toISOString().slice(0, 7);
  assert.equal(state.redes.x_gasto[mes], 0.2, 'only the post with the link went out');

  const nada = fakeX();
  const st2 = { eventos: [] };
  await publicarEnRedes({ config: redes({ max_usd_al_mes: 0 }), state: st2, items: [item('z', ['uno'])], env: ENV, fetchFn: nada });
  assert.equal(nada.calls.length, 0, '0 $ a month: no refresh and no post');
  assert.ok(st2.eventos.some((e) => /tope de 0 \$ al mes/.test(e.msg)));
});

test('la config acepta los precios y el tope de gasto de X, y rechaza lo que no sea un importe', async () => {
  const base = JSON.parse(await readFile(new URL('../../oficina/config.json', import.meta.url), 'utf8'));
  const x = validateConfig(structuredClone(base)).distribucion.redes.x;
  assert.deepEqual([x.max_hilos_al_dia, x.max_usd_al_mes, x.usd_por_post, x.usd_por_post_con_enlace], [4, 10, 0.015, 0.2]);
  const c = structuredClone(base);
  c.distribucion.redes.x.usd_por_post_con_enlace = -1;
  assert.throws(() => validateConfig(c), /usd_por_post_con_enlace/);
  const d = structuredClone(base);
  d.distribucion.redes.x.max_usd_al_mes = '10';
  assert.throws(() => validateConfig(d), /max_usd_al_mes/);
  const e = structuredClone(base);
  delete e.distribucion.redes.x;
  assert.equal(validateConfig(e).distribucion.redes.x.max_usd_al_mes, 10, 'an older config gets the defaults');
});

test('el tablero dice lo que va gastado en X este mes', () => {
  const mes = new Date().toISOString().slice(0, 7);
  const config = redes({ max_usd_al_mes: 10, max_hilos_al_dia: 4 });
  assert.match(redesLine({ redes: { x_gasto: { [mes]: 1.5 } } }, config)[0], /X, publicar:\*\* 1\.50 \$ de 10 \$ este mes, hasta 4 hilos al día/);
  assert.match(redesLine({}, config)[0], /0\.00 \$ de 10 \$/);
});
