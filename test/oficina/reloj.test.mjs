import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { AGENDA, CRON, RAMA_DE_PRUEBA, REPO, comprobar, estado, lanzar, proximas, tocaAhora, alSonar } from '../../reloj/worker.mjs';
import { esProgramada, reciente, VENTANAS } from '../../scripts/oficina/lib/reloj.mjs';

const nombres = (t) => tocaAhora(new Date(t)).map((a) => a.nombre);

test('the reloj fires each order at its UTC hour and day', () => {
  assert.deepEqual(nombres('2026-12-19T06:17:00Z'), ['Redacción']); // sábado
  assert.deepEqual(nombres('2026-12-20T09:47:00Z'), ['Redacción']); // domingo, reserva
  assert.deepEqual(nombres('2026-12-19T05:41:00Z'), ['Vigía']);
  assert.deepEqual(nombres('2026-12-19T22:41:00Z'), ['Vigía']);
  assert.deepEqual(nombres('2026-12-19T23:41:00Z'), []);
  assert.deepEqual(nombres('2026-12-19T04:41:00Z'), []);
  assert.deepEqual(nombres('2026-12-20T07:23:00Z'), ['Mantenimiento']); // domingo
  assert.deepEqual(nombres('2026-12-19T07:23:00Z'), []); // sábado
  assert.deepEqual(nombres('2026-12-21T08:23:00Z'), ['Dirección']); // lunes
  assert.deepEqual(nombres('2026-12-18T23:30:00Z'), ['Trackers']); // viernes
  assert.deepEqual(nombres('2026-12-19T23:30:00Z'), []); // sábado: FRED no publica
  assert.deepEqual(nombres('2026-12-19T06:18:00Z'), []);
});

test('the Cloudflare cron wakes the reloj on every minute of the agenda', async () => {
  assert.equal(CRON, '13,17,23,30,41,47 * * * *');
  const jsonc = await readFile(new URL('../../reloj/wrangler.jsonc', import.meta.url), 'utf8');
  const cfg = JSON.parse(jsonc.replace(/^\s*\/\/.*$/gm, ''));
  assert.deepEqual(cfg.triggers.crons, [CRON]);
  assert.equal(cfg.main, 'worker.mjs');
});

test('every order names a workflow that accepts a dispatch with exactly those inputs', async () => {
  for (const a of AGENDA) {
    const yml = await readFile(new URL(`../../.github/workflows/${a.flujo}`, import.meta.url), 'utf8');
    assert.match(yml, /^\s{2}workflow_dispatch:/m, a.flujo);
    for (const [k, v] of Object.entries(a.inputs)) {
      if (v === 'true' || v === 'false') {
        assert.match(yml, new RegExp(`^ {6}${k}:\\n(?: {8}.*\\n)*? {8}type: boolean`, 'm'), `${a.flujo} declara ${k}`);
      } else {
        // A choice: the value has to be one of the options the workflow offers.
        const opciones = new RegExp(`^ {6}${k}:\\n(?: {8}.*\\n)*? {8}type: choice\\n(?: {8}.*\\n)*? {8}options: \\[([^\\]]*)\\]`, 'm').exec(yml)?.[1];
        assert.ok(opciones, `${a.flujo} declara ${k} como lista de opciones`);
        assert.ok(opciones.split(',').map((o) => o.trim()).includes(v), `${a.flujo}: «${v}» no es una opción de ${k}`);
      }
    }
    if (a.inputs.programada) {
      assert.match(yml, /OFICINA_PROGRAMADA: \$\{\{ \(github\.event_name == 'schedule' \|\| inputs\.programada\)/, a.flujo);
    }
  }
  // Las órdenes reales nunca van en seco.
  for (const a of AGENDA.filter((x) => 'seco' in x.inputs)) assert.equal(a.inputs.seco, 'false', a.nombre);
});

test('the next orders are listed in time order', () => {
  const p = proximas(new Date('2026-12-19T18:50:00Z'), 5);
  assert.deepEqual(
    p.map((x) => `${x.t.toISOString().slice(11, 16)} ${x.nombre}`),
    ['19:41 Vigía', '20:41 Vigía', '21:41 Vigía', '22:41 Vigía', '05:41 Vigía'],
  );
});

function falso(respuestas) {
  const llamadas = [];
  const fetchImpl = async (url, init) => {
    llamadas.push({ url, init });
    const r = respuestas.shift();
    if (r instanceof Error) throw r;
    return new Response(r.body ?? null, { status: r.status, headers: r.headers });
  };
  return { llamadas, fetchImpl };
}

const sinPausa = { pausa: async () => {} };
const vigia = AGENDA.find((a) => a.nombre === 'Vigía');

test('lanzar asks GitHub for a dispatch on main with the order inputs', async () => {
  const { llamadas, fetchImpl } = falso([{ status: 204, headers: { 'github-authentication-token-expiration': '2027-12-19 10:00:00 UTC' } }]);
  const r = await lanzar(vigia, { GH_TOKEN: 'secreto-de-prueba' }, { fetchImpl, ...sinPausa });
  assert.equal(r.ok, true);
  assert.equal(r.caduca, '2027-12-19 10:00:00 UTC');
  assert.equal(llamadas.length, 1);
  assert.equal(llamadas[0].url, `https://api.github.com/repos/${REPO}/actions/workflows/oficina-vigia.yml/dispatches`);
  assert.equal(llamadas[0].init.method, 'POST');
  assert.equal(llamadas[0].init.headers.Authorization, 'Bearer secreto-de-prueba');
  assert.deepEqual(JSON.parse(llamadas[0].init.body), { ref: 'main', inputs: { seco: 'false', programada: 'true' } });
});

test('lanzar retries when GitHub fails, but not when the key or workflow is wrong', async () => {
  let f = falso([{ status: 502 }, new Error('reset'), { status: 204 }]);
  assert.equal((await lanzar(vigia, { GH_TOKEN: 'x' }, { fetchImpl: f.fetchImpl, ...sinPausa })).ok, true);
  assert.equal(f.llamadas.length, 3);

  f = falso([{ status: 422, body: '{"message":"Unexpected inputs provided"}' }]);
  const r = await lanzar(vigia, { GH_TOKEN: 'x' }, { fetchImpl: f.fetchImpl, ...sinPausa });
  assert.equal(r.ok, false);
  assert.match(r.detalle, /GitHub 422: .*Unexpected inputs/);
  assert.equal(f.llamadas.length, 1);

  f = falso([]);
  assert.deepEqual(await lanzar(vigia, {}, { fetchImpl: f.fetchImpl }), { nombre: 'Vigía', ok: false, detalle: 'falta GH_TOKEN' });
  assert.equal(f.llamadas.length, 0);
});

test('alSonar launches only what is due and never logs the key', async () => {
  const f = falso([{ status: 204 }]);
  const logs = [];
  const orig = [console.log, console.error];
  console.log = console.error = (l) => logs.push(l);
  try {
    const hechos = await alSonar(new Date('2026-12-19T06:17:00Z'), { GH_TOKEN: 'secreto-de-prueba' }, { fetchImpl: f.fetchImpl, ...sinPausa });
    assert.deepEqual(hechos.map((h) => [h.nombre, h.ok]), [['Redacción', true]]);
  } finally {
    [console.log, console.error] = orig;
  }
  assert.deepEqual(logs, ['2026-12-19T06:17Z Redacción: lanzada']);
});

test('the status page says whether the key is set, never the key', () => {
  const con = estado({ GH_TOKEN: 'secreto-de-prueba' }, new Date('2026-12-19T18:50:00Z'));
  assert.match(con, /Clave de GitHub: puesta\./);
  assert.doesNotMatch(con, /secreto-de-prueba/);
  assert.match(con, /Vigía/);
  assert.match(estado({}, new Date('2026-12-19T18:50:00Z')), /FALTA/);
});

test('comprobar explains a rejected key and confirms a working one', async () => {
  let f = falso([{ status: 401 }]);
  assert.match(await comprobar({ GH_TOKEN: 'x' }, { fetchImpl: f.fetchImpl, now: 1e12 }), /rechaza la clave/);
  // Within ten minutes it answers from memory: a flood of visits cannot spend the key's allowance.
  assert.match(await comprobar({ GH_TOKEN: 'x' }, { fetchImpl: f.fetchImpl, now: 1e12 + 9 * 60e3 }), /rechaza la clave/);
  assert.equal(f.llamadas.length, 1);

  const workflows = [...new Set(AGENDA.map((a) => a.flujo))].map((x) => ({ path: `.github/workflows/${x}`, state: 'active' }));
  f = falso([
    { status: 200, body: JSON.stringify({ workflows }), headers: { 'github-authentication-token-expiration': '2027-12-19 10:00:00 UTC' } },
    { status: 422, body: '{"message":"No ref found for: acw-reloj-comprobacion-no-existe"}' },
  ]);
  const ok = await comprobar({ GH_TOKEN: 'x' }, { fetchImpl: f.fetchImpl, now: 1e12 + 11 * 60e3 });
  assert.match(ok, /La clave funciona: veo las 6 órdenes/);
  assert.match(ok, /Puede lanzar órdenes/);
  assert.match(ok, /Caduca: 2027-12-19/);
  // The permission probe asks for a branch that does not exist, so it can never start a run.
  assert.equal(f.llamadas[1].init.method, 'POST');
  assert.deepEqual(JSON.parse(f.llamadas[1].init.body), { ref: RAMA_DE_PRUEBA });

  f = falso([{ status: 200, body: JSON.stringify({ workflows }) }, { status: 403 }]);
  const sin = await comprobar({ GH_TOKEN: 'x' }, { fetchImpl: f.fetchImpl, now: 1e12 + 22 * 60e3 });
  assert.match(sin, /NO puede lanzar órdenes \(GitHub 403\)/);
  assert.match(sin, /No caduca\./);
});

test('a scheduled run skips work the other clock already did', () => {
  const now = new Date('2026-12-19T18:41:30Z');
  assert.equal(reciente('2026-12-19T18:41:05Z', VENTANAS.vigia, now), true);
  assert.equal(reciente('2026-12-19T17:41:05Z', VENTANAS.vigia, now), false);
  assert.equal(reciente('2026-12-13T07:41:00Z', VENTANAS.mantenimiento, now), false);
  assert.equal(reciente(undefined, VENTANAS.vigia, now), false);
  assert.equal(reciente('2026-12-19T19:00:00Z', VENTANAS.vigia, now), false); // reloj adelantado: no cuenta
  assert.equal(esProgramada({ OFICINA_PROGRAMADA: 'true' }), true);
  assert.equal(esProgramada({ OFICINA_PROGRAMADA: 'false' }), false);
  assert.equal(esProgramada({}), false);
});

test('the scheduled guards sit before any work in Vigía, Mantenimiento and Dirección', async () => {
  for (const [f, marca] of [
    ['vigia', 'state.vigia?.ultima?.t, VENTANAS.vigia'],
    ['mantenimiento', 'state.mantenimiento?.t, VENTANAS.mantenimiento'],
    ['direccion', 'state.direccion?.informe, VENTANAS.direccion'],
  ]) {
    const src = await readFile(new URL(`../../scripts/oficina/${f}.mjs`, import.meta.url), 'utf8');
    assert.ok(src.includes(marca), f);
    assert.ok(src.includes('esProgramada()'), `${f} lee OFICINA_PROGRAMADA`);
  }
  const dir = await readFile(new URL('../../scripts/oficina/direccion.mjs', import.meta.url), 'utf8');
  assert.ok(dir.indexOf('state.direccion = {') > dir.indexOf('await gh.comment(store.issue.number, report)'), 'marca el informe tras publicarlo');
});
