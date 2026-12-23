import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  ANGULOS_ROIBLAZE,
  anguloDe,
  conReintento,
  fechaEs,
  FOTOS_ROIBLAZE,
  hiloDebido,
  ofertaVigente,
  problemasDeHiloRoiblaze,
  textoOferta,
  elegirArticulo,
  elegirTracker,
  enlaceTracker,
  FORMAS_VIRAL,
  formaDe,
  hechosTracker,
  llevaEnlace,
  MARGEN,
  MAX_CIFRAS_GANCHO,
  MAX_CIFRAS_VIRAL,
  problemasDePost,
  PROHIBIDAS_ROIBLAZE,
  publicarDiario,
  resumenTracker,
  sinEnlace,
} from '../../scripts/oficina/xdiario.mjs';
import { validateConfig } from '../../scripts/oficina/lib/config.mjs';
import { publicarEnRedes } from '../../scripts/oficina/distribucion.mjs';
import { ritmoExcedido, techoDeRitmo } from '../../scripts/oficina/lib/xcupo.mjs';
import { emptyState } from '../../scripts/oficina/lib/estado.mjs';
import { BudgetError } from '../../scripts/oficina/lib/gasto.mjs';

const ENV = { X_CLIENT_ID: 'CID', X_CLIENT_SECRET: 'CSECRET', X_REFRESH_TOKEN: 'SEED', X_CLAVE_ESTADO: 'la-clave-del-estado' };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
const AHORA = new Date('2026-12-20T15:00:00Z');

/** A fake X: the token endpoint hands out a new single-use refresh token, the tweet endpoint numbers its posts. */
function fakeX({ tweet = null, scope = 'tweet.read tweet.write', media = null } = {}) {
  const calls = [];
  let tweets = 0;
  let subidas = 0;
  let refreshes = 0;
  let alive = 'SEED';
  const fn = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (String(url).includes('oauth2/token')) {
      if (init.body.get('refresh_token') !== alive) return json({ error: 'invalid_request' }, 400);
      refreshes += 1;
      alive = `RT${refreshes}`;
      return json({ access_token: `AT${refreshes}`, refresh_token: alive, expires_in: 7200, scope });
    }
    if (String(url).endsWith('/2/media/upload')) {
      subidas += 1;
      return media?.(subidas, init) ?? json({ data: { id: `m${subidas}` } });
    }
    tweets += 1;
    return tweet?.(tweets, init) ?? json({ data: { id: `10${tweets}`, text: 'x' } }, 201);
  };
  fn.tweets = () => calls.filter((c) => c.url.endsWith('/2/tweets'));
  fn.subidas = () => calls.filter((c) => c.url.endsWith('/2/media/upload'));
  fn.refreshes = () => calls.filter((c) => c.url.includes('oauth2/token'));
  return fn;
}

const config = ({ envio = 'automatico', pausa = false, x = {}, diario = {} } = {}) => ({
  pausa,
  distribucion: {
    utm_campaign: 'oficina',
    redes: {
      envio,
      x: {
        activo: true,
        usuario: 'AICapitalWire',
        ediciones: ['en', 'es'],
        max_hilos_al_dia: 4,
        max_usd_al_mes: 10,
        usd_por_post: 0.015,
        usd_por_post_con_enlace: 0.2,
        diario: {
          viral: { activo: true, al_dia: 1, dias: 10 },
          tema: { activo: true, al_dia: 1, dias_sin_repetir: 14 },
          roiblaze: { activo: true, al_dia: 2, enlace_cada: 0 },
          ...diario,
        },
        ...x,
      },
    },
  },
});

/** A generator that does not call Claude. */
const generador = (posts, extra = {}) => async () => ({
  posts,
  etiqueta: 'Etiqueta',
  usd: 0,
  problemas: [],
  marcar: (s) => {
    s.redes.marcado = (s.redes.marcado ?? 0) + 1;
  },
  ...extra,
});

const conEstado = (extra) => Object.assign(emptyState(), extra);
const publica = (tipo, over = {}) => publicarDiario({ tipo, config: config(), state: emptyState(), env: ENV, fetchFn: fakeX(), now: AHORA, generar: generador(['Un post']), ...over });

// ---------------------------------------------------------------------------

test('sinEnlace: ni https ni un dominio suelto, que X convierte en enlace y cobra como tal', () => {
  assert.ok(sinEnlace('Brent subió un 77,6 % en un mes.'));
  assert.ok(sinEnlace('AI Capital Wire publica datos. U.S. y E.U.'));
  for (const t of ['mira https://aicapitalwire.com/a/', 'en www.roiblaze.com', 'en roiblaze.com hay precios', 'pandacars.es']) {
    assert.ok(!sinEnlace(t), t);
  }
});

test('problemasDePost: deja pasar un post limpio y para enlace, @, cifra inventada, consejo y exceso', () => {
  const evidencia = ['Brent rose from 71.32 to 126.69 between February and March 2026.'];
  const limpio = 'Brent went from $71.32 to $126.69 in a single month.';
  assert.deepEqual(problemasDePost(limpio, { evidencia }), []);
  assert.match(problemasDePost('Brent: https://x.com/a', { evidencia }).join(), /enlace/);
  assert.match(problemasDePost('Thanks @someone for this', { evidencia }).join(), /@/);
  assert.match(problemasDePost('Brent went to $140.5', { evidencia }).join(), /140\.5.*no está en la fuente/);
  assert.match(problemasDePost('You should buy now. Brent hit $126.69', { evidencia }).join(), /consejo personal/);
  assert.match(problemasDePost('a'.repeat(300), { evidencia }).join(), /pasa de 270/);
  assert.match(problemasDePost('', { evidencia }).join(), /vacío/);
  assert.deepEqual(problemasDePost(`Brent: ${'https://aicapitalwire.com/trackers/brent-crude/'.padEnd(60, 'a')} $126.69`, { evidencia, enlace: true }), [], 'a link is allowed when asked, and counts 23');
  assert.match(problemasDePost('Nada de marca $126.69', { evidencia, marca: /roiblaze/i }).join(), /roiblaze/);
});

test('un volcado de cifras no sale: el primer post real tenía seis y se habría rechazado', () => {
  const articulo = 'OpenAI asked 94 of its own researchers about 540 decisions. They got 45% right and were unsure 43% of the time. On the most important decisions accuracy was 51% against 33% for random guessing. Codex disclosed only 60% of them.';
  const evidencia = [articulo];
  const volcado = 'OpenAI asked 94 of its own researchers what their Codex agents had decided. They got 45% right, and said they were unsure 43% of the time. On decisions rated most important, accuracy was 51% against 33% for random guessing. Codex disclosed only 60% of those decisions.';
  assert.deepEqual(problemasDePost(volcado, { evidencia }), [], 'sin el límite de cifras pasaba todo');
  const con = problemasDePost(volcado, { evidencia, maxCifras: MAX_CIFRAS_VIRAL });
  assert.equal(con.length, 1);
  assert.match(con[0], /lleva 6 cifras y el máximo son 3/);
  const bueno = 'The lab that builds the agents cannot tell what its own agent decided.\n\n94 of its researchers tried. They got less than half right.';
  assert.deepEqual(problemasDePost(bueno, { evidencia, maxCifras: MAX_CIFRAS_VIRAL }), [], 'una idea con una cifra pasa');
  const hilo = 'Brent fell 15.9% in a month, from $99.13 to $83.33.';
  assert.deepEqual(problemasDePost(hilo, { evidencia: [hilo], maxCifras: MAX_CIFRAS_GANCHO }), [], 'el gancho de un hilo de datos cabe con tres');
});

test('cada día una forma distinta de post viral, en rueda', () => {
  assert.ok(FORMAS_VIRAL.length >= 5);
  assert.equal(new Set(FORMAS_VIRAL).size, FORMAS_VIRAL.length);
  const seguidas = Array.from({ length: FORMAS_VIRAL.length }, (_, i) => formaDe(i));
  assert.equal(new Set(seguidas).size, FORMAS_VIRAL.length, 'no se repite hasta dar la vuelta');
  assert.equal(formaDe(FORMAS_VIRAL.length), formaDe(0));
});

test('un post que se pasa de largo se corrige: hasta tres intentos, y el aviso del segundo lleva lo que falló', async () => {
  const avisos = [];
  const salidas = [['demasiado largo (285)'], ['sigue largo (275)'], []];
  const r = await conReintento(async (aviso) => {
    avisos.push(aviso);
    return { posts: ['x'], usd: 0, problemas: salidas[avisos.length - 1] };
  });
  assert.equal(avisos.length, 3, 'tres intentos como máximo');
  assert.deepEqual(r.problemas, [], 'el tercero, ya corto, se acepta');
  assert.equal(avisos[0], '', 'el primero va sin aviso');
  assert.match(avisos[1], /demasiado largo \(285\)/);
  assert.match(avisos[2], /sigue largo \(275\)/);

  let llamadas = 0;
  const mal = await conReintento(async () => ({ posts: ['x'], usd: 0, problemas: [`sigue largo (${(llamadas += 1)})`] }));
  assert.equal(llamadas, 3, 'si los tres fallan, para y devuelve el último problema');
  assert.equal(mal.problemas.length, 1);
  assert.equal(MARGEN(270), 230, 'a Claude se le dice que apunte por debajo del tope real');
});

test('ROIBlaze: no dice que la cuota de la Landing baja en el mes 13 (pasa de 79 a 80 €)', () => {
  const evidencia = ['La Landing cuesta 500 € o 79 € al mes. En el mes 13 pasa a 80 € al mes. En Presencia Online la cuota baja de 100 € a 80 € al mes.'];
  const f = (t) => problemasDePost(t, { evidencia, locale: 'es', marca: /roiblaze/i, extra: PROHIBIDAS_ROIBLAZE });
  assert.match(f('ROIBlaze: la Landing son 79 € al mes y en el mes 13 la cuota baja sola.').join(), /en la Landing no baja/);
  assert.deepEqual(f('ROIBlaze: una landing por 500 € o 79 € al mes. En el mes 13 pasa a 80 €.'), []);
  assert.deepEqual(f('ROIBlaze: en Presencia Online la cuota baja de 100 € a 80 € al mes en el mes 13.'), [], 'de otros planes sí puede decir que baja');
});

test('ROIBlaze: solo cifras de la hoja de datos, y nunca gratis, reseñas, teléfonos ni promesas', async () => {
  const datos = await readFile(new URL('../../oficina/roiblaze.md', import.meta.url), 'utf8');
  const o = { evidencia: [datos], locale: 'es', marca: /roiblaze/i, extra: PROHIBIDAS_ROIBLAZE };
  const bueno = 'ROIBlaze: una landing de una página desde 500 €, entregada en 5–7 días. Presupuesto cerrado y por escrito en menos de 24 horas laborables.';
  assert.deepEqual(problemasDePost(bueno, o), []);
  const malos = {
    'una landing desde 450 €: ROIBlaze': /450.*no está en la fuente/,
    'ROIBlaze, tu web gratis': /gratis/,
    'ROIBlaze: 5 estrellas en Google': /reseñas o valoraciones/,
    'ROIBlaze: llama al 666 627 415': /teléfono/,
    'ROIBlaze te posiciona primero en Google': /posiciones/,
    'ROIBlaze te garantizamos clientes': /garantiza/,
    'ROIBlaze: consigue más clientes': /resultados/,
    'Webs desde 500 € en roiblaze.com': /enlace/,
    'Landing desde 500 €': /roiblaze/i,
    'ROIBlaze, la mejor agencia': /superlativo/,
    'Soy Lucas, de ROIBlaze': /nombre de la persona/,
    'ROIBlaze, en Alcorcón': /ciudad/,
    'ROIBlaze en ALCORCON': /ciudad/,
  };
  for (const [texto, esperado] of Object.entries(malos)) assert.match(problemasDePost(texto, o).join(), esperado, texto);
});

test('la hoja de ROIBlaze no lleva teléfono, correo ni enlaces, y dice lo que no se dice', async () => {
  const datos = await readFile(new URL('../../oficina/roiblaze.md', import.meta.url), 'utf8');
  assert.ok(!/@|https?:\/\/|\b\d{3}[ .-]?\d{3}[ .-]?\d{3}\b/.test(datos), 'ni teléfono ni correo ni enlace');
  assert.ok(!/lucas|alcorc/i.test(datos), 'ni el nombre ni la ciudad: lo que no está en la hoja no se puede contar');
  assert.match(datos, /No se prometen posiciones/);
  assert.match(datos, /Lo que NO se dice nunca/);
});

test('un post de ROIBlaze con enlace que el ritmo frenaría no llega ni a escribirse', async () => {
  const conRitmo = config({ x: { max_usd_al_mes: 20, ritmo: RITMO }, diario: { roiblaze: { activo: true, al_dia: 2, enlace_cada: 1 } } });
  const state = conEstado({ redes: { x_gasto: { '2026-12': 12.4 } } });
  let escrito = 0;
  const notas = await publica('roiblaze', { config: conRitmo, state, generar: async () => (escrito += 1) });
  assert.match(notas.join(), /al ritmo del mes/);
  assert.equal(escrito, 0);
});

test('el ángulo de ROIBlaze rota, y el enlace sale cada tantos posts o nunca', () => {
  assert.notEqual(anguloDe(0), anguloDe(1));
  assert.equal(anguloDe(0), anguloDe(ANGULOS_ROIBLAZE.length));
  assert.deepEqual([0, 1, 2, 3].map((n) => llevaEnlace(n, 0)), [false, false, false, false]);
  assert.deepEqual([0, 1, 2, 3].map((n) => llevaEnlace(n, 2)), [false, true, false, true]);
  assert.deepEqual([0, 1].map((n) => llevaEnlace(n, 1)), [true, true]);
});

test('elegirArticulo: el más reciente sin usar, en inglés, publicado y dentro de la ventana', () => {
  const a = (slug, pubDate, over = {}) => ({ slug, edicion: 'en', pubDate, draft: false, ...over });
  const lista = [
    a('futuro', '2026-12-25T00:00:00Z'),
    a('borrador', '2026-12-19T00:00:00Z', { draft: true }),
    a('es', '2026-12-19T00:00:00Z', { edicion: 'es' }),
    a('usado', '2026-12-18T00:00:00Z'),
    a('bueno', '2026-12-17T00:00:00Z'),
    a('viejo', '2026-11-01T00:00:00Z'),
  ];
  const state = { redes: { postdia: { usados: ['en:usado'] } } };
  assert.equal(elegirArticulo(lista, { state, now: AHORA, dias: 10 }).slug, 'bueno');
  assert.equal(elegirArticulo(lista, { state: {}, now: AHORA, dias: 10 }).slug, 'usado');
  assert.equal(elegirArticulo(lista, { state, now: AHORA, dias: 1 }), null);
  assert.equal(elegirArticulo(lista, { state, now: AHORA, dias: 10, ediciones: ['es'] }).slug, 'es');
});

const tracker = (slug, valores, over = {}) => ({
  slug,
  title: `Tracker ${slug}`,
  question: 'What moved?',
  unit: 'USD',
  updated: '2026-12-15',
  method: 'Method.',
  source: { name: 'EIA via FRED', retrieved: '2026-12-18' },
  body: '',
  series: valores.map((value, i) => ({ date: `2026-0${i + 1}-28`, value })),
  ...over,
});

test('elegirTracker: el que más se ha movido, sin repetir pronto y sin datos viejos; los números ya vienen calculados', () => {
  const brent = tracker('brent', [71.32, 126.69]);
  const calmo = tracker('calmo', [100, 101]);
  const viejo = tracker('viejo', [10, 50], { updated: '2026-09-01' });
  const lista = [calmo, viejo, brent];
  assert.equal(elegirTracker(lista, { state: {}, now: AHORA }).tracker.slug, 'brent');
  const r = resumenTracker(brent);
  assert.deepEqual([r.cambio, r.pct, r.max.value, r.min.value], [55.37, 77.6, 126.69, 71.32]);
  const usado = { redes: { temas: { usados: { brent: '2026-12-10' } } } };
  assert.equal(elegirTracker(lista, { state: usado, now: AHORA, diasSinRepetir: 14 }).tracker.slug, 'calmo');
  assert.equal(elegirTracker(lista, { state: usado, now: AHORA, diasSinRepetir: 5 }).tracker.slug, 'brent');
  assert.equal(elegirTracker([viejo], { state: {}, now: AHORA }), null);
  assert.equal(resumenTracker(tracker('solo', [1])), null);
  const hechos = hechosTracker(brent, r);
  for (const c of ['126.69', '71.32', '+55.37', '+77.6%', 'EIA via FRED']) assert.ok(hechos.includes(c), c);
  assert.equal(enlaceTracker('brent', 'oficina'), 'https://aicapitalwire.com/trackers/brent/?utm_source=x&utm_medium=social&utm_campaign=oficina');
});

// ---------------------------------------------------------------------------

test('publicar: un post suelto sale una vez, cuesta 0,015 $ y deja marcado lo usado', async () => {
  const state = emptyState();
  const x = fakeX();
  const notas = await publica('viral', { state, fetchFn: x });
  assert.match(notas[0], /publicado «Etiqueta».*0\.015 \$.*x\.com\/AICapitalWire\/status\/101/);
  assert.equal(x.tweets().length, 1);
  assert.deepEqual(JSON.parse(x.tweets()[0].init.body), { text: 'Un post' });
  assert.equal(state.redes.x_gasto['2026-12'], 0.015);
  assert.equal(state.redes.x_diario['2026-12-20'].viral, 1);
  assert.equal(state.redes.marcado, 1);
  assert.ok(state.eventos.some((e) => e.tipo === 'ok' && /X \(viral\)/.test(e.msg)));
  // The same day, the allowance is spent: no new text is even asked for.
  let preguntas = 0;
  const otra = await publica('viral', { state, fetchFn: x, generar: async () => { preguntas += 1; return {}; } });
  assert.match(otra[0], /hoy ya van 1 de 1/);
  assert.equal(preguntas, 0);
  assert.equal(x.tweets().length, 1);
  // Tomorrow it is open again.
  const manana = await publica('viral', { state, fetchFn: x, now: new Date('2026-12-21T15:00:00Z') });
  assert.match(manana[0], /publicado/);
  assert.deepEqual(Object.keys(state.redes.x_diario), ['2026-12-21'], 'only today is kept');
});

test('publicar: ROIBlaze dos al día, y el hilo de tema paga el enlace aparte', async () => {
  const state = emptyState();
  const x = fakeX();
  const ro = (horas) => publica('roiblaze', { state, fetchFn: x, now: new Date(AHORA.getTime() + horas * 36e5) });
  assert.match((await ro(0))[0], /publicado/);
  assert.match((await ro(0.02))[0], /el último salió hace menos de 4 horas/, 'two clocks firing together post once');
  assert.match((await ro(6))[0], /publicado/);
  assert.match((await ro(7))[0], /hoy ya van 2 de 2/);
  assert.equal(state.redes.x_gasto['2026-12'], 0.03);

  const hilo = ['Gancho', 'Dato', 'Dato', 'Cierre\n\nhttps://aicapitalwire.com/trackers/brent/?utm_source=x'];
  const tema = await publica('tema', { state, fetchFn: x, generar: generador(hilo) });
  assert.match(tema[0], /4 posts, 0\.245 \$/);
  assert.equal(state.redes.x_gasto['2026-12'], 0.275);
  const cuerpos = x.tweets().slice(2).map((t) => JSON.parse(t.init.body));
  assert.equal(cuerpos[0].reply, undefined);
  assert.equal(cuerpos[1].reply.in_reply_to_tweet_id, '103', 'each post answers the one before');
});

test('publicar: con el envío manual, en pausa, apagado o sin secretos no publica ni gasta el token', async () => {
  const intacto = async (over, esperado) => {
    const x = fakeX();
    const state = emptyState();
    const notas = await publica('viral', { fetchFn: x, state, ...over });
    assert.match(notas[0], esperado);
    assert.equal(x.tweets().length + x.refreshes().length, 0, 'X was not even asked');
    assert.equal(state.eventos.length, 0);
    assert.equal(state.redes?.x_gasto, undefined);
  };
  await intacto({ config: config({ envio: 'manual' }) }, /manual/);
  await intacto({ config: config({ pausa: true }) }, /pausa/);
  await intacto({ config: config({ diario: { viral: { activo: false, al_dia: 1, dias: 10 } } }) }, /apagado/);
  await intacto({ config: config({ x: { activo: false } }) }, /apagado/);
  await intacto({ env: { ...ENV, X_CLIENT_SECRET: '' } }, /faltan los secretos X_CLIENT_SECRET/);
});

test('publicar: el tope de gasto del mes lo para antes de pagar el texto, y también un hilo que no cabe', async () => {
  const state = conEstado({ redes: { x_gasto: { '2026-12': 9.99 } } });
  let preguntas = 0;
  const x = fakeX();
  const casi = await publica('viral', { state, fetchFn: x, config: config({ x: { max_usd_al_mes: 10 } }), generar: async () => { preguntas += 1; return {}; } });
  assert.match(casi[0], /tope de 10 \$ al mes/);
  assert.equal(preguntas, 0, 'no money on writing a post that cannot go out');
  assert.ok(state.eventos.some((e) => e.tipo === 'aviso'));

  const hilo = ['Gancho', 'Dato', 'Cierre https://aicapitalwire.com/trackers/b/'];
  // A data thread always carries a link: with less than 0,20 $ left it is not even written.
  const justo = conEstado({ redes: { x_gasto: { '2026-12': 9.9 } } });
  let escritos = 0;
  const sinSitio = await publica('tema', { state: justo, fetchFn: x, generar: async () => { escritos += 1; return {}; } });
  assert.match(sinSitio[0], /tope de 10 \$ al mes \(van 9\.90 \$, esto costaría 0\.20 \$\)/);
  assert.equal(escritos, 0);
  // The link fits but the whole thread (0,23 $) does not.
  const state2 = conEstado({ redes: { x_gasto: { '2026-12': 9.78 } } });
  const noCabe = await publica('tema', { state: state2, fetchFn: x, generar: generador(hilo) });
  assert.match(noCabe[0], /sin publicar: tope de 10 \$ al mes \(van 9\.78 \$, esto costaría 0\.23 \$\)/);
  assert.equal(x.tweets().length, 0);
  assert.equal(state2.redes.x_gasto['2026-12'], 9.78);
});

const RITMO = { activo: true, colchon_usd: 0.5, reserva_usd: 1.5 };

test('el ritmo del mes: el dinero para enlaces crece cada día, guarda una reserva y el primer día deja empezar', () => {
  const x = { max_usd_al_mes: 20, ritmo: RITMO };
  const techo = (dia) => Number(techoDeRitmo(x, new Date(`2026-12-${String(dia).padStart(2, '0')}T12:00:00Z`)).toFixed(2));
  assert.equal(techo(1), 1.1, 'day 1: 18,5/31 + 0,5');
  assert.equal(techo(20), 12.44);
  assert.equal(techo(31), 18.5, 'the last day never goes past the cap minus the reserve');
  assert.equal(techoDeRitmo({ max_usd_al_mes: 20 }, AHORA), 20, 'no pace configured: only the monthly cap');
  assert.equal(techoDeRitmo({ max_usd_al_mes: 20, ritmo: { ...RITMO, activo: false } }, AHORA), 20);
  // February has 28 days: the pace follows the real month.
  assert.equal(Number(techoDeRitmo(x, new Date('2027-02-14T12:00:00Z')).toFixed(2)), 9.75, '18,5 × 14/28 + 0,5');
});

test('el ritmo frena solo los posts con enlace, y avisa de cómo mandarlo ya', async () => {
  const x = { max_usd_al_mes: 20, usd_por_post: 0.015, usd_por_post_con_enlace: 0.2, ritmo: RITMO };
  const hilo = ['Gancho', 'Cierre https://aicapitalwire.com/a/'];
  assert.equal(ritmoExcedido({ gastado: 12.2, posts: hilo, x, now: AHORA }), null, '12,2 + 0,215 cabe en 12,44');
  assert.match(ritmoExcedido({ gastado: 12.3, posts: hilo, x, now: AHORA }), /hoy caben 12\.44 \$ en posts con enlace \(van 12\.30 \$, esto costaría 0\.21 \$\)/);
  assert.equal(ritmoExcedido({ gastado: 19, posts: ['sin enlace'], x, now: AHORA }), null, 'a cheap post is never held back by the pace');

  // A burst of articles: the thread waits, and the board says how to send it anyway.
  const conRitmo = config({ x: { ritmo: RITMO, max_usd_al_mes: 20, ediciones: ['en', 'es'], max_hilos_al_dia: 4 } });
  const item = { slug: 'a', edicion: 'en', data: { title: 'Un artículo', description: 'd' }, body: '', copy: { x_hilo: hilo } };
  const state = conEstado({ redes: { x_gasto: { '2026-12': 12.3 } } });
  const fx = fakeX();
  const notas = await publicarEnRedes({ config: conRitmo, state, items: [item], env: ENV, fetchFn: fx, now: AHORA });
  assert.match(notas.join(), /al ritmo del mes/);
  assert.equal(fx.tweets().length, 0);
  assert.ok(state.eventos.some((e) => /Un artículo.*al ritmo del mes.*oficina:enviar/.test(e.msg)));
  assert.ok(!state.redes.publicados?.length, 'not marked as published: it can still go out');
  // Lucas putting the label is a yes: the pace does not apply, the monthly cap still does.
  const fx2 = fakeX();
  await publicarEnRedes({ config: conRitmo, state, items: [item], env: ENV, fetchFn: fx2, now: AHORA, sinRitmo: true });
  assert.equal(fx2.tweets().length, 2);
});

test('el hilo de datos espera al ritmo del mes sin gastar en escribirlo, y los posts baratos siguen saliendo', async () => {
  const conRitmo = config({ x: { max_usd_al_mes: 20, ritmo: RITMO } });
  const state = conEstado({ redes: { x_gasto: { '2026-12': 12.4 } } });
  let escritos = 0;
  const tema = await publica('tema', { state, config: conRitmo, generar: async () => { escritos += 1; return {}; } });
  assert.match(tema[0], /al ritmo del mes/);
  assert.equal(escritos, 0);
  const viral = await publica('viral', { state, config: conRitmo });
  assert.match(viral[0], /publicado/);
});

test('la config acepta el ritmo y rechaza una reserva que se come el tope', async () => {
  const base = JSON.parse(await readFile(new URL('../../oficina/config.json', import.meta.url), 'utf8'));
  assert.deepEqual(validateConfig(structuredClone(base)).distribucion.redes.x.ritmo, RITMO);
  const sin = structuredClone(base);
  delete sin.distribucion.redes.x.ritmo;
  assert.equal(validateConfig(sin).distribucion.redes.x.ritmo.activo, false, 'off until the config turns it on');
  const mal = (cambia, esperado) => {
    const c = structuredClone(base);
    cambia(c.distribucion.redes.x.ritmo);
    assert.throws(() => validateConfig(c), esperado);
  };
  mal((r) => { r.reserva_usd = 20; }, /reserva_usd.*menos que max_usd_al_mes/);
  mal((r) => { r.colchon_usd = -1; }, /colchon_usd/);
  mal((r) => { r.activo = 1; }, /ritmo\.activo/);
});

test('publicar: un texto que no pasa el filtro no sale, no gasta cupo y no toca el token', async () => {
  const state = emptyState();
  const x = fakeX();
  const notas = await publica('roiblaze', { state, fetchFn: x, generar: generador(['Hola'], { problemas: ['la cifra «450» no está en la fuente'], etiqueta: 'el plazo' }) });
  assert.match(notas[0], /no publico «el plazo».*450/);
  assert.equal(x.tweets().length + x.refreshes().length, 0);
  assert.equal(state.redes.marcado, undefined, 'the angle is not used up');
  assert.equal(state.redes.x_diario['2026-12-20'].roiblaze, undefined);
  const largo = await publica('viral', { state, fetchFn: x, generar: generador(['a'.repeat(290)]) });
  assert.match(largo[0], /pasa de 280/);
  const nada = await publica('viral', { state, fetchFn: x, generar: async () => ({ nada: 'no hay un artículo reciente sin usar' }) });
  assert.match(nada[0], /no hay un artículo/);
});

test('publicar: si Claude se ha quedado sin presupuesto del mes, ese día no hay post y el run no falla', async () => {
  const state = emptyState();
  const x = fakeX();
  const generar = async () => {
    throw new BudgetError('X diario: pasaría del tope mensual (19.99 $ gastados de 20 $).');
  };
  const notas = await publica('viral', { state, fetchFn: x, generar });
  assert.match(notas[0], /sin presupuesto de Claude para escribirlo: .*tope mensual/);
  assert.equal(x.tweets().length + x.refreshes().length, 0, 'X was not asked: nothing to say');
  assert.ok(state.eventos.some((e) => e.tipo === 'aviso' && /sin presupuesto de Claude/.test(e.msg)));
  assert.equal(state.redes.x_diario['2026-12-20'].viral, undefined, 'the post is still owed');
  await assert.rejects(publica('viral', { generar: async () => { throw new Error('otro fallo'); } }), /otro fallo/, 'other errors still fail loudly');
});

test('publicar: si X rechaza el primer post no se cuenta el del día; si el hilo queda a medias, sí y no se repite', async () => {
  const state = emptyState();
  const x402 = fakeX({ tweet: () => json({ title: 'CreditsDepleted' }, 402) });
  await assert.rejects(publica('viral', { state, fetchFn: x402 }), /402|saldo/);
  assert.equal(state.redes.x_diario['2026-12-20'].viral, 0, 'nothing went out: the post is still owed');
  assert.equal(state.redes.x_gasto, undefined);
  assert.equal(state.redes.marcado, undefined);

  const aMedias = fakeX({ tweet: (n) => (n === 2 ? json({ title: 'Forbidden', detail: 'duplicate content' }, 403) : null) });
  const otro = emptyState(); // another run, another fake X: the token chain is not shared
  const notas = await publica('tema', { state: otro, fetchFn: aMedias, generar: generador(['Gancho', 'Segundo', 'Tercero']) });
  assert.match(notas[0], /quedó a medias \(1 de 3\).*x\.com\/AICapitalWire\/status\/101/);
  assert.equal(otro.redes.x_diario['2026-12-20'].tema, 1);
  assert.equal(otro.redes.x_gasto['2026-12'], 0.015, 'only the post that went out is charged');
  assert.equal(otro.redes.marcado, 1, 'the topic is used: it is not posted again');
});

// ---------------------------------------------------------------------------
// The offer thread, with photos
// ---------------------------------------------------------------------------

const OFERTA = { activa: true, hasta: '2027-01-10', precio_eur: 400, precio_normal_eur: 500, hilo_cada_dias: 7, enlace: true, texto: 'Solo se ofrece el pago único.' };
const conOferta = (o = {}) => config({ diario: { roiblaze: { activo: true, al_dia: 2, enlace_cada: 0, oferta: { ...OFERTA, ...o } } } });
const HOJA = `Landing 500 €, entrega en 5–7 días, garantía. Panda Cars, Shizukesa y Reformas Quiñones.\n\n${textoOferta(OFERTA)}`;
const HILO = [
  'ROIBlaze: la Landing, una página para captar clientes, cuesta 400 € de pago único hasta el 10 de enero.',
  'Es una web de una página pensada para que te llamen o te escriban por WhatsApp.',
  'Se entrega en 5–7 días.',
  'Webs reales que he entregado: Panda Cars, Shizukesa y Reformas Quiñones.',
  'Si no te convence el diseño, te devuelvo lo pagado. Pide presupuesto:',
];
const HILO_CON_FOTOS = { posts: [...HILO.slice(0, 4), `${HILO[4]}\n\nhttps://www.roiblaze.com/?utm_source=x`], medios: [[], [], [], Object.keys(FOTOS_ROIBLAZE), []] };

test('la oferta: vigente hasta el final del último día en Madrid, y caduca sola', () => {
  assert.equal(fechaEs('2027-01-10'), '10 de enero');
  assert.ok(ofertaVigente(conOferta(), new Date('2026-12-20T15:00:00Z')));
  assert.ok(ofertaVigente(conOferta(), new Date('2027-01-10T22:30:00Z')), 'las 23:30 en Madrid del 10 todavía es la oferta');
  assert.equal(ofertaVigente(conOferta(), new Date('2027-01-10T23:30:00Z')), null, 'las 00:30 en Madrid del 11, ya no');
  assert.equal(ofertaVigente(conOferta({ activa: false }), AHORA), null);
  assert.equal(ofertaVigente(config(), AHORA), null, 'sin bloque, sin oferta');
  assert.match(textoOferta(OFERTA), /Hasta el 10 de enero de 2027, incluido, la Landing cuesta 400 € en pago único, en vez de 500 €\. Solo se ofrece el pago único/);
});

test('el hilo de la oferta toca la primera vez y luego cada hilo_cada_dias días (0 = una sola vez)', () => {
  assert.ok(hiloDebido(emptyState(), OFERTA, AHORA));
  const salio = (dia) => Object.assign(emptyState(), { redes: { roiblaze: { oferta_hilo: dia } } });
  assert.ok(!hiloDebido(salio('2026-12-20'), OFERTA, AHORA));
  assert.ok(!hiloDebido(salio('2026-12-20'), OFERTA, new Date('2026-12-26T15:00:00Z')), 'a los 6 días aún no');
  assert.ok(hiloDebido(salio('2026-12-20'), OFERTA, new Date('2026-12-27T15:00:00Z')), 'a los 7 sí');
  assert.ok(!hiloDebido(salio('2026-12-01'), { ...OFERTA, hilo_cada_dias: 0 }, AHORA), 'con 0 no vuelve a salir');
  assert.ok(anguloDe(0, true) && ![0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].some((n) => /cuota|permanencia|mes 13/i.test(anguloDe(n, true))), 'sin cuotas mientras dura la oferta');
});

test('problemasDeHiloRoiblaze: deja pasar un hilo bueno y para lo que no cuadra con la oferta', () => {
  const ok = (posts, proyectos = 4) => problemasDeHiloRoiblaze(posts, { datos: HOJA, oferta: OFERTA, proyectos });
  assert.deepEqual(ok(HILO), []);
  assert.match(ok(HILO.slice(0, 3), 2).join(), /al menos 4 posts/);
  assert.match(ok([HILO[0].replace('400', '350'), ...HILO.slice(1)]).join(), /no dice el precio de la oferta \(400/);
  assert.match(ok(HILO.map((p) => p.replace('hasta el 10 de enero', 'por tiempo limitado'))).join(), /hasta cuándo dura la oferta/);
  assert.match(ok([...HILO.slice(0, 2), 'Con la cuota de 79 € al mes.', ...HILO.slice(3)]).join(), /post 3: frase prohibida: habla de cuotas/);
  assert.match(ok([...HILO.slice(0, 2), 'Mensualidades pequeñas.', ...HILO.slice(3)]).join(), /cuotas mensuales/);
  assert.match(ok(HILO, 9).join(), /post_de_los_proyectos/);
  assert.match(ok(HILO, 3).join(), /el post de los proyectos \(3\) no nombra a panda-cars/);
  assert.match(ok(HILO.map((p) => p.replace('ROIBlaze: ', ''))).join(), /ningún post nombra ROIBlaze/);
  assert.match(ok([HILO[0], HILO[1], HILO[2], HILO[3], 'x'.repeat(260)]).join(), /post 5: pasa de 250 caracteres/, 'el último deja sitio al enlace');
  assert.match(ok([HILO[0].replace('400 €', '400 € y 94 clientes'), ...HILO.slice(1)]).join(), /94.*no está en la fuente/);
});

test('hilo de la oferta: sube las tres fotos, las pone en el post de los proyectos y cobra posts, enlace y fotos', async () => {
  const fx = fakeX({ scope: 'tweet.read tweet.write media' });
  const state = emptyState();
  let ctx;
  const notas = await publica('roiblaze', {
    config: conOferta(),
    state,
    fetchFn: fx,
    generar: async (t, c) => {
      ctx = c;
      return generador(HILO_CON_FOTOS.posts, { medios: HILO_CON_FOTOS.medios, etiqueta: 'hilo de la oferta' })(t, c);
    },
  });
  assert.equal(ctx.hiloOferta, true, 'el token tiene el permiso: toca el hilo');
  assert.equal(fx.refreshes().length, 1, 'un solo canje de token, aunque se pida antes de escribir');
  assert.equal(fx.subidas().length, 3);
  assert.equal(fx.subidas()[0].init.body.get('media_category'), 'tweet_image');
  assert.equal(fx.subidas()[0].init.headers.Authorization, 'Bearer AT1');
  const cuerpos = fx.tweets().map((c) => JSON.parse(c.init.body));
  assert.equal(cuerpos.length, 5);
  assert.deepEqual(cuerpos[3].media, { media_ids: ['m1', 'm2', 'm3'] }, 'las tres fotos van en el post de los proyectos');
  assert.ok(cuerpos.filter((_, i) => i !== 3).every((b) => !b.media));
  assert.match(notas[0], /publicado «hilo de la oferta» \(5 posts con 3 fotos, 0\.275 \$\)/);
  assert.equal(state.redes.x_gasto['2026-12'], 0.275, '4 posts sin enlace + 1 con enlace + 3 fotos');
});

test('hilo de la oferta: sin el permiso «media» en el token sale un post normal y se avisa una sola vez al día', async () => {
  const state = emptyState();
  let ctx;
  const fx = fakeX({ scope: 'tweet.read tweet.write' });
  const generar = async (t, c) => {
    ctx = c;
    return generador(['ROIBlaze: la Landing, 400 € hasta el 10 de enero.'])(t, c);
  };
  const notas = await publica('roiblaze', { config: conOferta(), state, fetchFn: fx, generar });
  assert.equal(ctx.hiloOferta, false);
  assert.equal(fx.subidas().length, 0);
  assert.equal(fx.tweets().length, 1, 'el post normal sí sale');
  assert.match(notas[0], /publicado/);
  const avisos = () => state.eventos.filter((e) => e.tipo === 'aviso' && /media/.test(e.msg));
  assert.equal(avisos().length, 1);
  assert.match(avisos()[0].msg, /x-autorizar\.mjs.*X_REFRESH_TOKEN/);
  // The second slot of the day: still no permission, but the warning is not repeated.
  await publica('roiblaze', { config: conOferta(), state, fetchFn: fx, now: new Date('2026-12-20T21:00:00Z'), generar });
  assert.equal(avisos().length, 1, 'un aviso por día, no uno por post');
});

test('hilo de la oferta: si una foto no sube no sale nada, no se cuenta el post de hoy y solo se cobra lo subido', async () => {
  const state = emptyState();
  const fx = fakeX({ scope: 'tweet.read tweet.write media', media: (n) => (n === 3 ? json({ title: 'Forbidden', detail: 'denied' }, 403) : null) });
  const notas = await publica('roiblaze', {
    config: conOferta(),
    state,
    fetchFn: fx,
    generar: generador(HILO_CON_FOTOS.posts, { medios: HILO_CON_FOTOS.medios, etiqueta: 'hilo de la oferta' }),
  });
  assert.match(notas[0], /no publico «hilo de la oferta»: no puedo subir las fotos .*Falta el permiso «media»/);
  assert.equal(fx.tweets().length, 0, 'ni un post');
  assert.equal(state.redes.x_diario['2026-12-20'].roiblaze, 0, 'el post de hoy sigue pendiente');
  assert.equal(state.redes.x_gasto['2026-12'], 0.01, 'dos fotos subidas, que X ya cuenta');
  assert.equal(state.redes.marcado, undefined, 'y el hilo no se da por hecho');
});

test('el hilo de la oferta solo se prepara para ROIBlaze y no pide el token antes de tiempo en los demás tipos', async () => {
  const fx = fakeX({ scope: 'tweet.read tweet.write media' });
  let ctx;
  await publica('viral', { config: conOferta(), fetchFn: fx, generar: async (t, c) => { ctx = c; return generador(['Un post'])(t, c); } });
  assert.equal(ctx.hiloOferta, false);
  assert.equal(fx.refreshes().length, 1);
  // Past its last day the offer is gone: a normal ROIBlaze post, no photos, no early token.
  let ctx2;
  const fx2 = fakeX({ scope: 'tweet.read tweet.write media' });
  await publica('roiblaze', { config: conOferta(), fetchFn: fx2, now: new Date('2027-01-12T10:00:00Z'), generar: async (t, c) => { ctx2 = c; return generador(['Un post'])(t, c); } });
  assert.equal(ctx2.hiloOferta, false);
  assert.equal(fx2.subidas().length, 0);
});

test('la config trae apagado lo diario por defecto, acepta el bloque y rechaza lo que no cuadra', async () => {
  const base = JSON.parse(await readFile(new URL('../../oficina/config.json', import.meta.url), 'utf8'));
  const d = validateConfig(structuredClone(base)).distribucion.redes.x.diario;
  const { oferta, ...roiblaze } = d.roiblaze;
  assert.deepEqual(roiblaze, { activo: true, al_dia: 2, enlace_cada: 1, separacion_horas: 6 });
  assert.deepEqual([oferta.precio_eur, oferta.precio_normal_eur, oferta.hasta, oferta.activa], [400, 500, '2027-01-10', true]);
  assert.deepEqual([d.viral.dias, d.tema.dias_sin_repetir], [10, 14]);
  const sinBloque = structuredClone(base);
  delete sinBloque.distribucion.redes.x.diario;
  const por = validateConfig(sinBloque).distribucion.redes.x.diario;
  assert.deepEqual(Object.values(por).map((t) => t.activo), [false, false, false], 'off until the config turns it on');
  const mal = (cambia, esperado) => {
    const c = structuredClone(base);
    cambia(c.distribucion.redes.x.diario);
    assert.throws(() => validateConfig(c), esperado);
  };
  mal((x) => { x.roiblaze.al_dia = 0; }, /roiblaze\.al_dia/);
  mal((x) => { x.viral.activo = 'si'; }, /viral\.activo/);
  mal((x) => { x.tema.dias_sin_repetir = -1; }, /dias_sin_repetir/);
  mal((x) => { x.roiblaze.enlace_cada = 1.5; }, /enlace_cada/);
  mal((x) => { x.roiblaze.oferta.hasta = '10/01/2027'; }, /oferta\.hasta/);
  mal((x) => { x.roiblaze.oferta.precio_eur = 600; }, /precio_normal_eur/);
  mal((x) => { x.roiblaze.oferta.activa = 'si'; }, /oferta\.activa/);
  mal((x) => { x.roiblaze.oferta.hilo_cada_dias = -1; }, /hilo_cada_dias/);
});
