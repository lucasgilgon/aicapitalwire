import { test } from 'node:test';
import assert from 'node:assert/strict';
import { trackerMoves } from '../../scripts/oficina/lib/fuentes.mjs';
import { validatePlan } from '../../scripts/oficina/planificacion.mjs';
import { evidenceOf, keepVerifiable, trackerCalcs, trackerFacts } from '../../scripts/oficina/investigacion.mjs';
import { linkedArticles } from '../../scripts/oficina/verificacion.mjs';
import { normaliseTags, siteHeadingId, uniqueSlug, withToc, wrap } from '../../scripts/oficina/seo.mjs';
import { mayAutopublish, prBody } from '../../scripts/oficina/publicacion.mjs';
import { insertUpdate, staleness } from '../../scripts/oficina/mantenimiento.mjs';
import { plainSocial, xLength } from '../../scripts/oficina/distribucion.mjs';
import { renderDashboard, weeklyReport } from '../../scripts/oficina/direccion.mjs';
import { emptyState } from '../../scripts/oficina/lib/estado.mjs';
import { unsupportedFigures } from '../../scripts/oficina/lib/cifras.mjs';

const config = {
  pausa: false,
  modelo: 'claude-opus-5-5',
  revisor: 'x',
  gasto: { tope_mensual_usd: 20, tope_por_articulo_usd: 4 },
  departamentos: Object.fromEntries(
    ['radar', 'planificacion', 'investigacion', 'redaccion', 'verificacion', 'seo', 'publicacion', 'mantenimiento', 'distribucion', 'direccion'].map((d) => [d, true]),
  ),
  redaccion: { dias: [1, 2, 3, 4, 5], max_prs_abiertos: 3, rondas_de_correccion: 1, comprobar_enlaces: false },
  radar: { tickers: [] },
  trackers: { umbral_por_defecto: { relativo: 0.08 }, umbral: { 'fed-funds-target': { absoluto: 0.25 } } },
  mantenimiento: { umbral_cambio: 0.2, dias_desde_ultima_revision: 45 },
  autopublicacion: { notas_de_datos: true, racha_minima: 20 },
  distribucion: { utm_campaign: 'oficina' },
};

const brent = {
  slug: 'brent-crude',
  title: 'Brent crude',
  unit: 'USD / barrel',
  question: 'Where is oil?',
  method: 'Month-end close',
  category: 'geopolitics-markets',
  source: { name: 'FRED', url: 'https://fred.stlouisfed.org/series/DCOILBRENTEU' },
  series: [
    { date: '2025-11-30', value: 64.1 },
    { date: '2026-03-31', value: 126.69 },
    { date: '2026-10-31', value: 92.5 },
    { date: '2026-11-30', value: 80.1 },
  ],
};
const fed = {
  ...brent,
  slug: 'fed-funds-target',
  title: 'Fed funds',
  unit: '%',
  series: [
    { date: '2026-10-29', value: 4 },
    { date: '2026-12-17', value: 4.25 },
  ],
};

test('tracker moves use relative and absolute thresholds', () => {
  const moves = trackerMoves({ trackers: [brent, fed], config });
  assert.deepEqual(moves.map((m) => m.tracker).sort(), ['brent-crude', 'fed-funds-target']);
  const quiet = trackerMoves({ trackers: [{ ...fed, series: [{ date: '2026-10-29', value: 4 }, { date: '2026-12-17', value: 4.1 }] }], config });
  assert.equal(quiet.length, 0);
  assert.equal(moves[0].tipo, 'nota-de-datos');
});

test('the plan cannot invent candidates or sources', () => {
  const candidatos = [{ clave: 'fr:1', url: 'https://www.federalregister.gov/d/1', titulo: 't', tipo: 'news' }];
  const articles = [{ slug: 'nvidia-vs-amd' }];
  const plan = {
    decision: 'write', motivo_es: 'x', clave: 'fr:1', tipo: 'news', categoria: 'artificial-intelligence', titulo_provisional: 't',
    angulo: 'a', por_que_ahora: 'p', tickers: [], tracker: 'nope', fuentes_primarias: ['https://evil.example/x'],
    preguntas: [], enlaces_internos: ['nvidia-vs-amd', 'made-up'], pisa_a: 'made-up', descartadas: ['fr:1', 'zzz'],
  };
  const v = validatePlan(plan, { candidatos, articles, trackerSlugs: ['brent-crude'], tema: '' });
  assert.equal(v.decision, 'write');
  assert.deepEqual(v.fuentes_primarias, ['https://www.federalregister.gov/d/1']);
  assert.deepEqual(v.enlaces_internos, ['nvidia-vs-amd']);
  assert.equal(v.tracker, '');
  assert.equal(v.pisa_a, '');
  assert.deepEqual(v.descartadas, ['fr:1']);
  assert.equal(validatePlan({ ...plan, clave: 'invented' }, { candidatos, articles, trackerSlugs: [], tema: '' }).decision, 'skip');
  assert.equal(validatePlan({ ...plan, tipo: 'nota-de-datos' }, { candidatos, articles, trackerSlugs: [], tema: '' }).decision, 'skip');
});

test('facts without a retrieved source are dropped, with the calculations built on them', () => {
  const ficha = {
    hechos: [
      { id: 'f1', fuente_url: 'https://www.sec.gov/a', cifra: '$10 billion' },
      { id: 'f2', fuente_url: 'https://made-up.example/b', cifra: '$12 billion' },
    ],
    calculos: [
      { id: 'c1', basado_en: ['f1'], resultado: '5%' },
      { id: 'c2', basado_en: ['f1', 'f2'], resultado: '20%' },
    ],
    en_contra: [{ argumento: 'x', basado_en: ['f2'] }],
    lagunas: [],
    fecha_precios: '',
  };
  const kept = keepVerifiable(ficha, new Set(['https://sec.gov/a/']));
  assert.deepEqual(kept.hechos.map((h) => h.id), ['f1']);
  assert.deepEqual(kept.calculos.map((c) => c.id), ['c1']);
  assert.equal(kept.descartados, 1);
});

test('tracker facts and calculations support a data note', () => {
  const facts = trackerFacts(brent);
  const calcs = trackerCalcs(brent);
  assert.equal(facts[0].cifra, '80.1 USD / barrel');
  assert.equal(calcs[1].resultado, '-13.4%');
  const evidence = evidenceOf({ hechos: facts, calculos: calcs, fecha_precios: '' });
  const text = 'Brent fell to $80.1 from $92.5, a 13.4% drop, against $126.69 at its high.';
  assert.deepEqual(unsupportedFigures(text, evidence), []);
});

test('the first real tirada: distance from the high, change on the year, all with a source', () => {
  // 18-dic-2026: «1.25 percentage points below the 2023 high» blocked the note because nobody had done the sum.
  const rates = {
    slug: 'fed-funds-target',
    title: 'Federal funds target rate',
    unit: '% upper limit',
    source: { name: 'FRED', url: 'https://fred.stlouisfed.org/series/DFEDTARU' },
    series: [
      { date: '2021-01-31', value: 0.25 },
      { date: '2023-07-31', value: 5.5 },
      { date: '2025-11-30', value: 4 },
      { date: '2026-11-30', value: 4 },
      { date: '2026-12-17', value: 4.25 },
    ],
  };
  const facts = trackerFacts(rates);
  const calcs = trackerCalcs(rates);
  const byId = Object.fromEntries(calcs.map((c) => [c.id, c]));
  assert.equal(byId.tc3.resultado, '0.25 % upper limit');
  assert.equal(byId.tc4.resultado, '1.25 % upper limit');
  assert.equal(byId.tc5.resultado, '4 % upper limit');
  const ids = new Set(facts.map((f) => f.id));
  for (const c of calcs) assert.ok(c.basado_en.every((id) => ids.has(id)), `${c.id} cites facts that exist`);
  const evidence = evidenceOf({ hechos: facts, calculos: calcs, fecha_precios: '' });
  const text = 'The upper bound rose 0.25 percentage point to 4.25%, 0.25 point above a year earlier and 1.25 percentage points below the 2023 high of 5.5%.';
  assert.deepEqual(unsupportedFigures(text, evidence), []);
});

test('the verifier is told which of our articles the draft links to', () => {
  const articles = [
    { slug: 'hormuz-oil-supply-crisis-2026', title: 'The Hormuz Oil Supply Crisis', draft: false },
    { slug: 'unpublished', title: 'Draft', draft: true },
  ];
  const body = 'See [our coverage](/hormuz-oil-supply-crisis-2026/), [again](https://aicapitalwire.com/hormuz-oil-supply-crisis-2026/#x), [draft](/unpublished/) and [FRED](https://fred.stlouisfed.org/).';
  assert.deepEqual(linkedArticles(body, articles).map((a) => a.slug), ['hormuz-oil-supply-crisis-2026']);
});

test('slugs are unique, tags keep the archive spelling', () => {
  assert.equal(uniqueSlug('Nvidia vs AMD', [{ slug: 'nvidia-vs-amd' }]), 'nvidia-vs-amd-2');
  assert.deepEqual(normaliseTags(['brent crude', 'New Tag ', 'NEW TAG'], [{ tags: ['Brent crude'] }]), ['Brent crude', 'New Tag']);
});

test('the table of contents links to the ids the site renders', () => {
  assert.equal(siteHeadingId('S&P 500 and Nvidia\'s **Bet**'), 's-amp-p-500-and-nvidia-39-s-bet');
  const body = '<div class="takeaways"><p>x</p></div>\n\n## One\n\na\n\n## Two\n\nb\n\n## Three\n\nc\n\n## Four\n\nd\n';
  const out = withToc(body);
  assert.match(out, /<\/div>\n\n\*\*Table of Contents\*\*\n\n1\. {2}\[One\]\(#one\)/);
  assert.equal(withToc(out).match(/Table of Contents/g).length, 1, 'idempotent');
  assert.equal(withToc('## A\n\n## B\n'), '## A\n\n## B\n', 'short pieces get none');
  assert.deepEqual(wrap('one two three four', 9), ['one two', 'three', 'four']);
});

test('autopublication: data notes only, switch on, streak reached, no warnings', () => {
  const plan = { tipo: 'nota-de-datos' };
  const clean = { problemas: [] };
  const ok = { ok: true };
  assert.equal(mayAutopublish({ config, plan, verificacion: clean, build: ok, streak: 20 }).ok, true);
  assert.equal(mayAutopublish({ config, plan: { tipo: 'news' }, verificacion: clean, build: ok, streak: 99 }).ok, false);
  assert.equal(mayAutopublish({ config, plan, verificacion: clean, build: ok, streak: 19 }).ok, false);
  assert.equal(mayAutopublish({ config, plan, verificacion: { problemas: [{ gravedad: 'aviso' }] }, build: ok, streak: 20 }).ok, false);
  assert.equal(mayAutopublish({ config: { ...config, autopublicacion: { notas_de_datos: false, racha_minima: 20 } }, plan, verificacion: clean, build: ok, streak: 50 }).ok, false);
});

test('the PR body says what it is and how to publish it', () => {
  const body = prBody({
    borrador: { titulo: 'T', descripcion: 'D', resumen_para_revisor: 'R' },
    plan: { tipo: 'news', categoria: 'finance-markets', clave: 'fed:1', motivo_es: 'M', candidato: { titulo: 'Fed | statement', url: 'https://f', fuente: 'Federal Reserve' } },
    ficha: { hechos: [{ fuente_url: 'https://f', fuente_nombre: 'Fed', primaria: true }], calculos: [], lagunas: ['Q'], descartados: 0 },
    verificacion: { problemas: [{ gravedad: 'aviso', regla: 'longitud', detalle: '800 palabras' }], graves: [] },
    coste: 1.234,
    slug: 't',
    bloqueado: false,
    build: { ok: true },
  });
  assert.match(body, /Listo para revisar/);
  assert.match(body, /1\.23 \$/);
  assert.match(body, /Fed \/ statement/);
  assert.match(body, /longitud/);
  assert.match(body, /aicapitalwire\.com\/t\//);
});

test('maintenance finds moved data and adds a dated update without touching the text', () => {
  const article = {
    slug: 'oil', title: 'Oil', draft: false, automated: false, charts: ['brent-crude'],
    pubDate: '2026-04-02T00:00:00.000Z', body: '',
  };
  const stale = staleness({ articles: [article], trackers: [brent], config, now: new Date('2026-12-18') });
  assert.equal(stale.length, 1);
  assert.match(stale[0].motivo, /126\.69 → 80\.1/);
  const fresh = staleness({ articles: [{ ...article, updatedDate: '2026-12-01T00:00:00.000Z' }], trackers: [brent], config, now: new Date('2026-12-18') });
  assert.equal(fresh.length, 0);

  const body = '\nIntro.\n\n## Analysis\n\nText.\n\n## Frequently Asked Questions\n\nQ\n';
  const out = insertUpdate(body, { dateLabel: '18 December 2026', nota: 'Brent is now $80.1.', titulo: 'What the Data Shows Now', seccion: 'It fell.' });
  assert.match(out, /^\n\*\*Update, 18 December 2026\.\*\* Brent is now \$80\.1\.\n\n\* \* \*\n\nIntro\./);
  assert.ok(out.indexOf('## Update, 18 December 2026: What the Data Shows Now') < out.indexOf('## Frequently Asked Questions'));
  assert.ok(out.includes('## Analysis\n\nText.'));
});

test('social copy without Claude, and X link length', () => {
  const copy = plainSocial({
    slug: 's',
    data: { title: 'Title', description: 'Desc' },
    body: '<div class="takeaways"><p class="takeaways-label">Key Takeaways</p><ul><li><strong>One</strong> point.</li><li>Two.</li></ul></div>',
    campaign: 'oficina',
  });
  assert.equal(copy.x_hilo.length, 3);
  assert.match(copy.x_hilo[0], /utm_source=x&utm_medium=social&utm_campaign=oficina/);
  assert.equal(copy.x_hilo[1], 'One point.');
  assert.equal(xLength(`Hi https://aicapitalwire.com/${'a'.repeat(100)}/`), 3 + 23);
});

test('the board renders from an empty state, and says so', () => {
  const md = renderDashboard(emptyState(), { ...config, gasto: { tope_mensual_usd: 0, tope_por_articulo_usd: 4 } }, { pendientes: [] });
  assert.match(md, /Tope mensual a 0/);
  assert.match(md, /sin datos todavía/);
  const r = weeklyReport({ state: emptyState(), closed: [], pendientes: [], streak: 0, config });
  assert.match(r, /Publicados: \*\*0\*\*/);
});

test('a maintenance update touches one line of the front matter', async () => {
  const { withUpdate } = await import('../../scripts/oficina/mantenimiento.mjs');
  const raw = '---\ntitle: "Oil"\npubDate: "2026-03-24T00:00:00.000Z"\ntags: ["a", "b"]\n---\n\nIntro.\n\n## FAQ\n\nQ\n';
  const out = withUpdate(raw, { iso: '2026-12-18T00:00:00.000Z', dateLabel: '18 December 2026', nota: 'N.', titulo: 'T', seccion: 'S.' });
  assert.match(out, /^---\ntitle: "Oil"\npubDate: "2026-03-24T00:00:00.000Z"\nupdatedDate: "2026-12-18T00:00:00.000Z"\ntags: \["a", "b"\]\n---\n/);
  const again = withUpdate(out, { iso: '2027-01-01T00:00:00.000Z', dateLabel: '1 January 2027', nota: 'N2.', titulo: 'T2', seccion: 'S2.' });
  assert.equal(again.match(/^updatedDate:/gm).length, 1);
});
