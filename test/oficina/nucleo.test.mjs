import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addSpend,
  decodeState,
  emptyState,
  encodeState,
  markSeen,
  spentThisMonth,
  trim,
  wasSeen,
} from '../../scripts/oficina/lib/estado.mjs';
import { Budget, BudgetError, costOf, priceFor } from '../../scripts/oficina/lib/gasto.mjs';
import { validateConfig, isOn } from '../../scripts/oficina/lib/config.mjs';
import { readFile } from 'node:fs/promises';

test('state survives the trip through the issue body', () => {
  const s = emptyState();
  markSeen(s, ['sec:1', 'fr:2']);
  addSpend(s, 1.234, new Date('2026-12-18'));
  const body = `# Tablero\n\nAlgo con --> y <!-- dentro: «${'x'.repeat(10)}»\n\n${encodeState(s)}\n`;
  const back = decodeState(body);
  assert.ok(wasSeen(back, 'sec:1'));
  assert.equal(spentThisMonth(back, new Date('2026-12-20')), 1.234);
  assert.equal(decodeState('no state here'), null);
});

test('state is bounded', () => {
  const s = emptyState();
  for (let i = 0; i < 400; i++) s.eventos.push({ t: String(i), msg: 'x' });
  for (let i = 0; i < 1200; i++) s.vistos[`k${i}`] = new Date(2026, 0, 1, 0, 0, i).toISOString();
  trim(s, Infinity);
  assert.equal(s.eventos.length, 250);
  assert.equal(Object.keys(s.vistos).length, 900);
  assert.ok(s.vistos.k1199 && !s.vistos.k0);
});

test('state fits in the issue body however long the log grows', () => {
  const s = emptyState();
  const msg = 'Vigía: nada por encima del umbral; lo más alto, un real decreto de subvenciones a la vivienda en alquiler. '.repeat(2);
  for (let i = 0; i < 250; i++) s.eventos.push({ t: new Date(Date.UTC(2026, 11, 1, 0, i)).toISOString(), dep: 'vigia', tipo: 'nada', msg });
  for (let i = 0; i < 900; i++) s.vistos[`boe:BOE-A-2026-${String(i).padStart(5, '0')}`] = new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString();
  assert.ok(encodeState(s).length > 65536);
  trim(s);
  assert.ok(encodeState(s).length <= 48000);
  // The newest of each survive.
  assert.equal(s.eventos.at(-1).t, new Date(Date.UTC(2026, 11, 1, 0, 249)).toISOString());
  assert.ok(s.vistos['boe:BOE-A-2026-00899']);
  assert.ok(s.eventos.length >= 10 && Object.keys(s.vistos).length >= 50);
});

test('cost: tokens, cache and searches; the dearer of requested and served', () => {
  const usage = { input_tokens: 1e6, output_tokens: 1e5, cache_read_input_tokens: 1e6, server_tool_use: { web_search_requests: 10 } };
  assert.equal(Math.round(costOf(usage, 'claude-opus-5-5') * 100) / 100, 4 + 2 + 0.2 + 0.1);
  assert.ok(costOf(usage, 'claude-opus-5-5', 'claude-fable-5-2') > costOf(usage, 'claude-opus-5-5'));
  assert.equal(priceFor('claude-something-new').output, 40);
});

test('the budget fails closed', () => {
  assert.throws(() => new Budget({ monthlyCap: 0, runCap: 4, spentMonth: 0 }).check(0.01, 'x'), BudgetError);
  const b = new Budget({ monthlyCap: 10, runCap: 4, spentMonth: 9 });
  assert.throws(() => b.check(1.5, 'x'), /tope mensual/);
  const r = new Budget({ monthlyCap: 100, runCap: 1, spentMonth: 0 });
  r.charge(0.9);
  assert.throws(() => r.check(0.2, 'x'), /tope por artículo/);
});

test('the shipped config is valid and stays within the caps Lucas set', async () => {
  const c = validateConfig(JSON.parse(await readFile('oficina/config.json', 'utf8')));
  // 18-dic-2026: «30 como muchísimo o 20» al mes, y 2 $ como mucho por artículo.
  assert.ok(c.gasto.tope_mensual_usd >= 0 && c.gasto.tope_mensual_usd <= 30);
  assert.ok(c.gasto.tope_por_articulo_usd > 0 && c.gasto.tope_por_articulo_usd <= 2);
  assert.equal(c.autopublicacion.notas_de_datos, false);
  assert.ok(isOn(c, 'radar'));
  assert.ok(!isOn({ ...c, pausa: true }, 'radar'));
  assert.throws(() => validateConfig({ ...c, gasto: { tope_mensual_usd: '10', tope_por_articulo_usd: 4 } }), /tope_mensual_usd/);
});

test('each step may run on its own model; the rest use the general one', async () => {
  const { modeloDe } = await import('../../scripts/oficina/lib/config.mjs');
  const { modelosUsados } = await import('../../scripts/oficina/tirada.mjs');
  const config = JSON.parse(await readFile(new URL('../../oficina/config.json', import.meta.url), 'utf8'));
  validateConfig(config);
  assert.equal(modeloDe(config, 'investigacion'), config.modelo);
  assert.equal(modeloDe(config, 'redaccion'), config.modelo);
  assert.equal(modeloDe(config, 'verificacion'), 'claude-sonnet-5-5');
  assert.equal(modeloDe({ modelo: 'claude-opus-5-5' }, 'verificacion'), 'claude-opus-5-5');
  assert.equal(modelosUsados(config).planificacion, 'claude-sonnet-5-5');
  assert.throws(() => validateConfig({ ...config, modelos: { titulares: 'claude-sonnet-5-5' } }), /no es un paso/);
  assert.throws(() => validateConfig({ ...config, modelos: { verificacion: 'gpt-5' } }), /modelo de Claude/);
});

test('a scheduled backup hour runs only if the day has no finished real run', async () => {
  const { tiradaHecha } = await import('../../scripts/oficina/tirada.mjs');
  const now = new Date('2026-12-19T14:13:00Z');
  const hoy = (o) => ({ tirada_real: { t: '2026-12-19T06:17:40Z', ...o } });
  assert.equal(tiradaHecha(hoy({ resultado: 'pr' }), now), true);
  assert.equal(tiradaHecha(hoy({ resultado: 'nada' }), now), true, '«nothing worth writing» is the day\'s answer');
  assert.equal(tiradaHecha(hoy({ resultado: 'error' }), now), false, 'an error is retried');
  assert.equal(tiradaHecha({ ...hoy({ resultado: 'pr' }), ultima: { t: '2026-12-19T13:42:00Z', seco: true } }, now), true, 'a dry run later in the day does not reopen it');
  assert.equal(tiradaHecha({ ultima: { t: '2026-12-19T06:17:40Z', seco: false } }, now), false, 'a run cut by the timeout never wrote its outcome: retried');
  assert.equal(tiradaHecha({ tirada_real: { t: '2026-12-18T06:17:40Z', resultado: 'pr' } }, now), false, 'yesterday\'s');
  assert.equal(tiradaHecha({}, now), false);

  // The workflow: weekends included, backup hours, and the guard only for the schedule.
  const yml = await readFile(new URL('../../.github/workflows/oficina-redaccion.yml', import.meta.url), 'utf8');
  const crons = [...yml.matchAll(/cron: '([^']+)'/g)].map((m) => m[1]);
  assert.ok(crons.length >= 3 && crons.every((c) => c.endsWith('* * *')), crons.join(' | '));
  assert.match(yml, /OFICINA_PROGRAMADA: \$\{\{ \(github\.event_name == 'schedule' \|\| inputs\.programada\) && 'true' \|\| 'false' \}\}/);
  const config = JSON.parse(await readFile(new URL('../../oficina/config.json', import.meta.url), 'utf8'));
  assert.deepEqual([...config.redaccion.dias].sort(), [0, 1, 2, 3, 4, 5, 6]);
});

test('the waiting list joins open PRs and ready articles left as issues', async () => {
  const { github, TITULO_SIN_PR } = await import('../../scripts/oficina/lib/github.mjs');
  const respuestas = {
    pulls: [
      { number: 6, title: 'PR', labels: [{ name: 'oficina' }], head: {} },
      { number: 7, title: 'Otro', labels: [{ name: 'otra' }], head: {} },
      // Anyone's PR with the same title as a waiting article: it must not close the office's issue.
      { number: 11, title: 'Pensiones', labels: [], head: {} },
    ],
    issues: [
      { number: 5, title: `${TITULO_SIN_PR}Pensiones`, labels: [{ name: 'oficina' }] },
      { number: 8, title: 'Enviar a redes: X', labels: [{ name: 'oficina' }] },
      { number: 9, title: `${TITULO_SIN_PR}Ya es PR`, labels: [{ name: 'oficina' }], pull_request: {} },
      // Lucas opened its PR (#6, «PR») from the link: the issue no longer waits.
      { number: 4, title: `${TITULO_SIN_PR}PR`, labels: [{ name: 'oficina' }] },
    ],
  };
  const fetchOriginal = globalThis.fetch;
  const escrito = [];
  globalThis.fetch = async (url, o = {}) => {
    const u = String(url);
    if (o.method && o.method !== 'GET') {
      escrito.push(`${o.method} ${u.replace(/^.*\/repos\/o\/r/, '')}`);
      return new Response('{}', { status: 200 });
    }
    const body = u.includes('/pulls?') ? respuestas.pulls : respuestas.issues;
    return new Response(JSON.stringify(body), { status: 200 });
  };
  try {
    const gh = github({ GITHUB_TOKEN: 'x', GITHUB_REPOSITORY: 'o/r' });
    const n = (await gh.porRevisar('oficina')).map((x) => x.number);
    assert.deepEqual(n, [6, 5]);
    // The issue whose PR Lucas opened is closed with a note, so it does not come back after the merge.
    assert.deepEqual(escrito, ['POST /issues/4/comments', 'PATCH /issues/4']);
  } finally {
    globalThis.fetch = fetchOriginal;
  }
});
