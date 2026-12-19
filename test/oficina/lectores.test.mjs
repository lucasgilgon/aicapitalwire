import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { claveArticulo, deUrl, lectoresLine, lectoresParaPlan, leerLectores, refrescarLectores, ventana } from '../../scripts/oficina/lib/lectores.mjs';
import { searchMetrics } from '../../scripts/oficina/direccion.mjs';

const NOW = new Date('2026-12-19T06:20:00Z');
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const ENV = {
  GSC_SERVICE_ACCOUNT_JSON: JSON.stringify({ client_email: 'oficina@proyecto.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) }),
  GSC_SITE: 'sc-domain:aicapitalwire.com',
};
const articles = [
  { slug: 'best-ai-etfs', edicion: 'en', title: 'Best AI ETFs to Buy in 2026' },
  { slug: 'subida-pensiones-2027', edicion: 'es', title: 'Las pensiones suben un 2,7 % en 2027' },
];

/** A fake Google: a token, then rows by dimension. Records what was asked. */
function google(rowsByDim, calls = []) {
  return async (url, init) => {
    calls.push({ url, body: init?.body });
    if (url.startsWith('https://oauth2.googleapis.com/token')) return { ok: true, json: async () => ({ access_token: 'tok' }) };
    const body = JSON.parse(init.body);
    return { ok: true, json: async () => ({ rows: rowsByDim[body.dimensions[0]] ?? [] }) };
  };
}

const PAGES = [
  { keys: ['https://aicapitalwire.com/best-ai-etfs/'], clicks: 120, impressions: 4000, position: 8.24 },
  { keys: ['https://aicapitalwire.com/es/subida-pensiones-2027/'], clicks: 300, impressions: 5000, position: 3.1 },
  { keys: ['https://aicapitalwire.com/'], clicks: 50, impressions: 900, position: 2 },
  { keys: ['https://aicapitalwire.com/trackers/brent-crude/'], clicks: 5, impressions: 90, position: 12 },
];
const QUERIES = [
  { keys: ['subida pensiones 2027'], clicks: 280, impressions: 4200, position: 2.9 },
  { keys: ['best ai etf'], clicks: 60, impressions: 3000, position: 9.4 },
  { keys: ['ai etf expense ratio'], clicks: 0, impressions: 8, position: 11 },
];

test('URLs of both editions map to their articles', () => {
  assert.deepEqual(deUrl('https://aicapitalwire.com/es/x/'), { slug: 'x', edicion: 'es', profundo: false });
  assert.deepEqual(deUrl('https://aicapitalwire.com/x/'), { slug: 'x', edicion: 'en', profundo: false });
  assert.equal(deUrl('https://aicapitalwire.com/trackers/brent/').profundo, true);
  assert.equal(claveArticulo('x', 'es'), 'es:x');
  assert.deepEqual(ventana(NOW), { startDate: '2026-11-19', endDate: '2026-12-16' });
});

test('the reader summary: most-read articles of both editions, and the searches we nearly win', async () => {
  const calls = [];
  const l = await leerLectores({ env: ENV, articles, fetchFn: google({ page: PAGES, query: QUERIES }, calls), now: NOW });
  assert.equal(l.hasta, '2026-12-16');
  assert.deepEqual(l.paginas.map((p) => `${p.edicion}:${p.slug}`), ['es:subida-pensiones-2027', 'en:best-ai-etfs']);
  assert.equal(l.paginas[1].posicion, 8.2);
  assert.equal(l.clics, 475);
  assert.deepEqual(l.huecos.map((c) => c.q), ['best ai etf']);
  // The key never travels in a URL; the property does, encoded.
  assert.ok(calls.some((c) => c.url.includes(encodeURIComponent('sc-domain:aicapitalwire.com'))));
  assert.ok(!calls.some((c) => c.url.includes('PRIVATE')));

  const text = lectoresParaPlan(l);
  assert.match(text, /\/es\/subida-pensiones-2027\/ "Las pensiones suben/);
  assert.match(text, /"best ai etf": 3000 impr\., pos 9\.4/);
  assert.match(text, /not an order/);
  assert.equal(lectoresParaPlan(null), '');
  assert.equal(lectoresParaPlan({ ...l, paginas: [], consultas: [] }), '');
});

test('refreshed at most once a day, off without the secret, and a failure keeps the last summary', async () => {
  const state = {};
  assert.equal(await refrescarLectores({ state, env: {}, articles, now: NOW }), '');
  assert.equal(state.lectores, undefined);

  const line = await refrescarLectores({ state, env: ENV, articles, fetchFn: google({ page: PAGES, query: QUERIES }), now: NOW });
  assert.match(line, /475 clics/);
  const first = state.lectores;

  let asked = false;
  const spy = async () => {
    asked = true;
    throw new Error('no');
  };
  assert.equal(await refrescarLectores({ state, env: ENV, articles, fetchFn: spy, now: new Date(NOW.getTime() + 3 * 3600e3) }), '');
  assert.equal(asked, false);

  const failed = await refrescarLectores({ state, env: ENV, articles, fetchFn: async () => ({ ok: false, status: 403 }), now: new Date(NOW.getTime() + 25 * 3600e3) });
  assert.match(failed, /no responde/);
  assert.equal(state.lectores.paginas.length, first.paginas.length);
  assert.match(lectoresLine(state)[0], /Última lectura fallida: Google OAuth 403/);
});

test('the board says when there is no reader data', () => {
  assert.match(lectoresLine({})[0], /sin datos/);
  const l = { hasta: '2026-12-16', clics: 10, impresiones: 100, paginas: [{ titulo: 'A | B', clics: 7 }] };
  assert.match(lectoresLine({ lectores: l })[0], /Lo más leído: «A \/ B» \(7 clics\)/);
});

test('the weekly search metrics count the Spanish edition too', async () => {
  const m = await searchMetrics({
    articles: [
      { slug: 'best-ai-etfs', edicion: 'en' },
      { slug: 'subida-pensiones-2027', edicion: 'es', oficina: true },
    ],
    env: ENV,
    now: NOW,
    fetchFn: google({ page: PAGES }),
  });
  assert.deepEqual(m.oficina, { n: 1, clics: 300, impresiones: 5000 });
  assert.deepEqual(m.resto, { n: 1, clics: 120, impresiones: 4000 });
});
