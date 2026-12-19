import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bajarSerie, catalogoParaPlan, comoTracker, monthlyFromChanges, periodDate, SERIES_IDS } from '../../scripts/oficina/lib/series.mjs';
import { validatePlan } from '../../scripts/oficina/planificacion.mjs';
import { checkDraft } from '../../scripts/oficina/lib/verificar.mjs';
import { placeGrafico } from '../../scripts/oficina/seo.mjs';
import { filesFor } from '../../scripts/oficina/publicacion.mjs';

const NOW = new Date('2026-12-19T10:00:00Z');
const reply = (body, ok = true) => async () => ({ ok, status: ok ? 200 : 503, json: async () => body });

test('periods from the three institutions become dates', () => {
  assert.equal(periodDate('2026-11'), '2026-11-01');
  assert.equal(periodDate('2026M11'), '2026-11-01');
  assert.equal(periodDate('2026-Q3'), '2026-07-01');
  assert.equal(periodDate('2026Q1'), '2026-01-01');
  assert.equal(periodDate('2026-09-17'), '2026-09-17');
  assert.throws(() => periodDate('2026-W12'));
});

test('a rate published on its change days becomes one reading per month', () => {
  const changes = [
    { date: '2026-06-11', value: 2 },
    { date: '2026-09-17', value: 2.25 },
    { date: '2026-12-10', value: 2.5 },
  ];
  const m = monthlyFromChanges(changes, 8, NOW);
  assert.deepEqual(
    m.map((p) => [p.date, p.value]),
    [
      ['2026-06-01', 2],
      ['2026-07-01', 2],
      ['2026-08-01', 2],
      ['2026-09-01', 2.25],
      ['2026-10-01', 2.25],
      ['2026-11-01', 2.25],
      ['2026-12-01', 2.5],
    ],
  );
});

test('the INE series is picked by its name and sorted', async () => {
  const body = [
    { Nombre: 'Nacional. Índice general. Índice. ', Data: [{ Anyo: 2026, FK_Periodo: 11, Valor: 118.2 }] },
    {
      Nombre: 'Nacional. Índice general. Variación anual. ',
      Data: [
        { Anyo: 2026, FK_Periodo: 11, Valor: 4 },
        { Anyo: 2026, FK_Periodo: 10, Valor: 3.6 },
        { Anyo: 2026, FK_Periodo: 9, Valor: 3.1 },
        { Anyo: 2026, FK_Periodo: 8, Valor: 2.9 },
        { Anyo: 2026, FK_Periodo: 7, Valor: null },
      ],
    },
  ];
  const g = await bajarSerie('ipc-espana', { fetchFn: reply(body), now: NOW });
  assert.equal(g.serie, 'ipc-espana');
  assert.equal(g.fuente.nombre, 'INE');
  assert.equal(g.consultado, '2026-12-19');
  assert.deepEqual(g.puntos.map((p) => p.value), [2.9, 3.1, 3.6, 4]);
  assert.equal(g.puntos.at(-1).date, '2026-11-01');
  assert.match(g.titulo, /Inflación en España/);
  assert.match((await bajarSerie('ipc-espana', { edicion: 'en', fetchFn: reply(body), now: NOW })).titulo, /Spain inflation/);
});

test('Eurostat answers are read from JSON-stat and must be a single series', async () => {
  const one = {
    id: ['freq', 'unit', 'geo', 'time'],
    size: [1, 1, 1, 5],
    dimension: { time: { category: { index: { '2026M06': 0, '2026M07': 1, '2026M08': 2, '2026M09': 3, '2026M10': 4 } } } },
    value: { 0: 10.9, 1: 10.7, 2: 10.6, 3: 10.4, 4: 10.3 },
  };
  const g = await bajarSerie('paro-espana', { fetchFn: reply(one), now: NOW });
  assert.deepEqual(g.puntos.map((p) => p.value), [10.9, 10.7, 10.6, 10.4, 10.3]);
  await assert.rejects(bajarSerie('paro-espana', { fetchFn: reply({ ...one, size: [1, 1, 2, 5] }), now: NOW }), /más de una serie/);
});

test('a stale series, a failed request or too few readings are refused', async () => {
  const old = {
    id: ['geo', 'time'],
    size: [1, 4],
    dimension: { time: { category: { index: { '2025M09': 0, '2025M10': 1, '2025M11': 2, '2025M12': 3 } } } },
    value: { 0: 1, 1: 2, 2: 3, 3: 4 },
  };
  await assert.rejects(bajarSerie('paro-espana', { fetchFn: reply(old), now: NOW }), /demasiado viejo/);
  await assert.rejects(bajarSerie('paro-espana', { fetchFn: reply({}, false), now: NOW }), /503/);
  await assert.rejects(bajarSerie('paro-espana', { fetchFn: reply({ ...old, size: [1, 1], value: { 0: 1 }, dimension: { time: { category: { index: { '2026M10': 0 } } } } }), now: NOW }), /solo 1 datos/);
  await assert.rejects(bajarSerie('inventada', { now: NOW }), /desconocida/);
});

test('ECB values keep three decimals', async () => {
  const months = ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11'];
  const body = {
    dataSets: [{ series: { '0:0:0': { observations: Object.fromEntries(months.map((_, i) => [String(i), [3.1234567 + i / 10]])) } } }],
    structure: { dimensions: { observation: [{ values: months.map((id) => ({ id })) }] } },
  };
  const g = await bajarSerie('euribor-12m', { fetchFn: reply(body), now: NOW });
  assert.equal(g.puntos[0].value, 3.123);
  assert.equal(g.puntos.length, 5);
});

test('the series reads like a tracker for the fact sheet', () => {
  const t = comoTracker({ serie: 'ipc-espana', titulo: 'IPC', unidad: '%', fuente: { nombre: 'INE', url: 'https://www.ine.es/x' }, puntos: [{ date: '2026-11-01', value: 4 }] });
  assert.deepEqual(t.source, { name: 'INE', url: 'https://www.ine.es/x' });
  assert.equal(t.series.length, 1);
});

test('the planner may only name a series from the catalog', () => {
  assert.ok(SERIES_IDS.length >= 10);
  assert.match(catalogoParaPlan('es'), /- ipc-espana: Inflación en España/);
  assert.match(catalogoParaPlan('en'), /- ipc-espana: Spain inflation/);
  const candidatos = [{ clave: 'boe:1', url: 'https://www.boe.es/1', titulo: 't', tipo: 'news' }];
  const plan = {
    decision: 'write', motivo_es: 'x', clave: 'boe:1', tipo: 'news', edicion: 'es', categoria: 'economia', titulo_provisional: 't',
    angulo: 'a', por_que_ahora: 'p', tickers: [], tracker: '', grafico: 'ipc-espana', fuentes_primarias: [],
    preguntas: [], enlaces_internos: [], pisa_a: '', descartadas: [],
  };
  const ctx = { candidatos, articles: [], trackerSlugs: [], tema: '' };
  assert.equal(validatePlan(plan, ctx).grafico, 'ipc-espana');
  assert.equal(validatePlan({ ...plan, grafico: 'pib-marte' }, ctx).grafico, '');
});

test('Verification: the chart marker only where a series was downloaded', () => {
  const sin = checkDraft(draftArgs('Texto.\n\n[grafico]\n\nMás texto.'));
  assert.ok(sin.some((p) => p.regla === 'gráfico' && p.gravedad === 'grave'));
  const con = checkDraft({ ...draftArgs('Texto.\n\n[grafico]\n\nMás.\n\n[grafico]'), grafico: true });
  assert.ok(!con.some((p) => p.regla === 'gráfico' && p.gravedad === 'grave'));
  assert.ok(con.some((p) => p.regla === 'gráfico' && p.gravedad === 'aviso'));
});

function draftArgs(body) {
  return {
    body: `<div class="takeaways"></div>\n\n${body}\n\n<div class="bullbear"></div><div class="faq"></div><div class="sources"></div>`,
    title: 'IPC',
    description: 'd',
    kind: 'news',
    evidence: [],
    allowedUrls: new Set(),
    internalPaths: new Set(),
    trackerSlugs: new Set(),
    edicion: 'es',
  };
}

test('SEO turns the marker into the article\'s own chart, once and on its own paragraph', () => {
  const body = 'La inflación sube al 4 %. [grafico]\n\nOtro párrafo.\n\n[grafico:otra-cosa]\n\nFin.';
  const out = placeGrafico(body, 'ipc-noviembre', true);
  assert.equal(out, 'La inflación sube al 4 %.\n\n[grafico:ipc-noviembre]\n\nOtro párrafo.\n\nFin.');
  assert.equal(placeGrafico(body, 'ipc-noviembre', false), 'La inflación sube al 4 %.\n\nOtro párrafo.\n\nFin.');
  assert.equal(placeGrafico('Sin gráfico.', 'x', true), 'Sin gráfico.');
});

test('the chart file is named after the article', () => {
  assert.equal(filesFor('ipc-noviembre', 'es').grafico, 'content/graficos/ipc-noviembre.json');
});
