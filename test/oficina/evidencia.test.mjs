import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  aprobar,
  evidenciaDe,
  huellaEditorial,
  localizarPasaje,
  puertaDePublicacion,
  validarEvidencia,
} from '../../scripts/oficina/lib/evidencia.mjs';
import { apuntarPendiente, confirmarTracker, mesaDeEvidencias } from '../../scripts/oficina/mesa.mjs';
import { problemsFromVerifier } from '../../scripts/oficina/verificacion.mjs';
import { graves } from '../../scripts/oficina/lib/verificar.mjs';
import { placeGrafico, withToc } from '../../scripts/oficina/seo.mjs';
import { estadoHistoria, fase, guardia, historia } from '../../scripts/oficina/lib/historias.mjs';
import { codificarPunto, decodificarPunto, puntos, puntoVigente } from '../../scripts/oficina/lib/punto.mjs';
import { decodeState, emptyState, encodeState, trim } from '../../scripts/oficina/lib/estado.mjs';
import { openPull } from '../../scripts/oficina/publicacion.mjs';
import { Budget, share } from '../../scripts/oficina/lib/gasto.mjs';
import { setClientForTests } from '../../scripts/oficina/lib/llm.mjs';
import { planificar } from '../../scripts/oficina/planificacion.mjs';
import { antecedentesDe, antecedentesDeHistoria, apuntarSeguimiento, cargarExpedientes, notaDeActualizacion } from '../../scripts/oficina/lib/seguimiento.mjs';
import { bloqueDif } from '../../scripts/oficina/lib/diff.mjs';
import { renderDashboard } from '../../scripts/oficina/direccion.mjs';
import { loadConfig } from '../../scripts/oficina/lib/config.mjs';

const NOW = new Date('2026-12-19T09:00:00Z');

const FED_HTML = `<html><body>
<h1>Federal Reserve issues FOMC statement</h1>
<p>For release at 2:00 p.m. EST, December 16, 2026</p>
<h2>Decision</h2>
<p>In support of its goals, the Committee decided to lower the target range for the federal funds rate by 1/4 percentage point to 3-1/4 to 3-1/2 percent. The Committee will continue reducing its holdings.</p>
<p>Voting for the monetary policy action were the members of the Committee.</p>
</body></html>`;

const fedTracker = {
  slug: 'fed-funds-target',
  title: 'Federal funds target rate',
  unit: '% upper limit',
  source: { name: 'Federal Reserve Board via FRED (DFEDTARU)', url: 'https://fred.stlouisfed.org/series/DFEDTARU' },
  series: [
    { date: '2026-10-31', value: 3.75 },
    { date: '2026-11-30', value: 3.75 },
    { date: '2026-12-16', value: 3.5 },
  ],
};

/** A web of documents for the evidence desk: URL → text, anything else fails to open. */
const web = (pages) => async (url) => {
  if (url in pages) return pages[url];
  throw new Error('HTTP 404');
};

const FRED_CSV = 'observation_date,DFEDTARU\n2026-11-30,3.75\n2026-12-16,3.50\n';

// --- The publication gate ---------------------------------------------------------

const borrador = {
  titulo: 'Fed cuts to 3.5% and signals a pause',
  descripcion: 'The FOMC lowered its target range by a quarter point.',
  cuerpo: 'The Federal Reserve lowered the target range to 3.25% to 3.5% on 16 December.\n\n## What it did\n\nText.\n\n## Why\n\nText.\n\n## The case against\n\nText.\n\n## What next\n\nText.',
};

test('a piece whose central claim is unsupported stays blocked even though it compiles', () => {
  // The verifier finds the headline is not in the fact sheet.
  const problemas = problemsFromVerifier(
    {
      afirmaciones: [{ texto: borrador.titulo, estado: 'unsupported', hechos: [], nota: 'La ficha no dice «pausa».' }],
      equilibrio: { tiene_caso_en_contra: true, nota: '' },
      consejo_personal: { hay: false, nota: '' },
      veredicto: 'fix',
      correcciones: [],
    },
    'news',
  );
  const verificacion = { problemas, graves: graves(problemas) };
  const aprobacion = aprobar({ borrador, verificacion, now: NOW });
  assert.equal(aprobacion.aprobada, false);
  const puerta = puertaDePublicacion({ aprobacion, final: borrador, build: { ok: true } });
  assert.equal(puerta.listo, false);
  assert.match(puerta.motivo, /graves/);
});

test('a draft changed after verification needs verifying again; SEO formatting does not', () => {
  const aprobacion = aprobar({ borrador, verificacion: { graves: [] }, now: NOW });
  const build = { ok: true };
  // SEO adds the table of contents and places the chart: not a change to what the reader is told.
  const seo = { ...borrador, cuerpo: withToc(placeGrafico(`${borrador.cuerpo}\n\n[grafico]`, 'fed', true)) };
  assert.ok(seo.cuerpo.includes('**Table of Contents**'));
  assert.equal(puertaDePublicacion({ aprobacion, final: seo, build }).listo, true);
  // One figure changed after the approval.
  const changed = { ...borrador, cuerpo: borrador.cuerpo.replace('3.5%', '3.75%') };
  const p = puertaDePublicacion({ aprobacion, final: changed, build });
  assert.equal(p.listo, false);
  assert.match(p.motivo, /cambió después de verificarse/);
  // So does a new headline.
  assert.notEqual(huellaEditorial({ ...borrador, titulo: 'Fed cuts' }), aprobacion.huella);
  // And an approved text that does not build is not ready either.
  assert.equal(puertaDePublicacion({ aprobacion, final: borrador, build: { ok: false } }).listo, false);
  assert.equal(puertaDePublicacion({ aprobacion: null, final: borrador, build }).listo, false);
});

// --- The evidence desk -------------------------------------------------------------

test('a tracker raises the lead and the desk confirms the headline in the primary document before commissioning', async () => {
  const plan = {
    clave: 'tracker:fed-funds-target:2026-12-16',
    tipo: 'news',
    tracker: 'fed-funds-target',
    titulo_provisional: 'The Fed cuts to 3.5%',
    afirmacion_central: 'decided to lower the target range for the federal funds rate by 1/4 percentage point to 3-1/4 to 3-1/2 percent',
    candidato: { clave: 'tracker:fed-funds-target:2026-12-16', tipo: 'nota-de-datos', tracker: 'fed-funds-target', titulo: 'Fed funds target moved', fuente: 'Tracker' },
    fuentes_primarias: ['https://www.federalreserve.gov/newsevents/pressreleases/monetary20261216a.htm'],
  };
  const fetchText = web({
    'https://www.federalreserve.gov/newsevents/pressreleases/monetary20261216a.htm': FED_HTML,
    'https://fred.stlouisfed.org/graph/fredgraph.csv?id=DFEDTARU': FRED_CSV,
  });
  const mesa = await mesaDeEvidencias({ plan, trackers: [fedTracker], fetchText, now: NOW });
  assert.equal(mesa.estado, 'confirmada');
  const fed = mesa.evidencias.find((e) => e.url.includes('federalreserve.gov'));
  assert.equal(fed.estado, 'confirmada');
  assert.equal(fed.emisor, 'Reserva Federal');
  assert.equal(fed.primaria, true);
  assert.match(fed.pasaje, /3-1\/4 to 3-1\/2 percent/);
  assert.match(fed.referencia, /sección «Decision», párrafo/);
  assert.deepEqual(validarEvidencia(fed), []);
  // The tracker's reading is checked in the official series too, as supporting evidence.
  const serie = mesa.evidencias.find((e) => e.url.includes('fredgraph'));
  assert.equal(serie.estado, 'confirmada');
  assert.match(serie.referencia, /fila 2026-12-16/);
  // Research reuses the documents the desk opened.
  assert.equal(mesa.documentos.length, 1);
  assert.ok(mesa.documentos[0].texto.includes('3-1/4'));
});

test('without the issuer’s document the story waits, saying what is missing', async () => {
  const plan = {
    clave: 'bsky:post1',
    tipo: 'news',
    titulo_provisional: 'Company X signs a 2 GW power deal',
    afirmacion_central: 'signed a 2 GW power purchase agreement',
    candidato: { clave: 'bsky:post1', social: true, url: 'https://news.example.com/story', post_url: 'https://bsky.app/profile/a/post/1', titulo: 'X signs', fuente: 'Bluesky', resumen: 'X signed a 2 GW power purchase agreement' },
    fuentes_primarias: [],
  };
  // The outlet's story says it, but an outlet is not the issuer, and the post is only a lead.
  const fetchText = web({ 'https://news.example.com/story': '<p>Company X signed a 2 GW power purchase agreement with a utility, people said.</p>' });
  const mesa = await mesaDeEvidencias({ plan, fetchText, now: NOW });
  assert.equal(mesa.estado, 'pendiente');
  assert.match(mesa.falta, /signed a 2 GW power purchase agreement/);
  assert.ok(!mesa.evidencias.some((e) => e.url.includes('bsky.app')));
  // It comes back once more at most before the Radar stops offering it.
  const state = emptyState();
  assert.equal(apuntarPendiente(state, { plan, falta: mesa.falta, now: NOW }), false);
  assert.equal(apuntarPendiente(state, { plan, falta: mesa.falta, now: NOW }), true);
  assert.equal(state.pendientes_evidencia.length, 1);
  assert.equal(state.pendientes_evidencia[0].intentos, 2);
});

test('a tracker the official series does not confirm is not a story', async () => {
  const bad = await confirmarTracker(fedTracker, { fetchText: web({ 'https://fred.stlouisfed.org/graph/fredgraph.csv?id=DFEDTARU': 'observation_date,DFEDTARU\n2026-12-16,3.75\n' }), now: NOW });
  assert.equal(bad.estado, 'no_encontrada');
  const down = await confirmarTracker(fedTracker, { fetchText: web({}), now: NOW });
  assert.equal(down.estado, 'no_abre');
});

test('the passage finder needs the claim’s figures or words, not a vague match', () => {
  assert.equal(localizarPasaje('The weather was fine. Nothing happened.', 'lower the target range to 3-1/4 percent'), null);
  const e = evidenciaDe({ id: 'm1', doc: { ok: true, url: 'https://www.boe.es/x', texto: 'Artículo 1\nLas pensiones subirán un 3,5 % en 2027 según este real decreto.', abierta: NOW.toISOString() }, afirmacion: 'pensiones subirán un 3,5 % en 2027' });
  assert.equal(e.estado, 'confirmada');
  assert.equal(e.emisor, 'BOE');
});

// --- Recovery without duplicates ------------------------------------------------------

const PLAN_JSON = {
  decision: 'write',
  clave: 'c1',
  edicion: 'en',
  tipo: 'news',
  categoria: 'finance-markets',
  titulo_provisional: 'A story',
  afirmacion_central: 'x',
  puntuacion: { encaje: 4, novedad: 4, valor: 4, evidencia: 4, seguimiento: 3 },
  seguimiento: 'nueva',
  que_cambia: '',
  proximo_dato: '',
  proximo_dato_fecha: '',
  angulo: 'a',
  por_que_ahora: 'b',
  tickers: [],
  preguntas: ['q'],
  fuentes_primarias: [],
  tracker: '',
  grafico: '',
  pisa_a: '',
  motivo_es: 'Porque sí.',
  enlaces_internos: [],
  descartadas: [],
};

test('a cut-off plan is retried once with half the candidates, inside the step’s share', async () => {
  const calls = [];
  setClientForTests({
    beta: {
      messages: {
        stream: (params) => {
          calls.push(params);
          const first = calls.length === 1;
          return {
            finalMessage: async () => ({
              model: 'claude-sonnet-5-5',
              stop_reason: first ? 'max_tokens' : 'end_turn',
              usage: { input_tokens: 4000, output_tokens: first ? 3000 : 1500 },
              content: [{ type: 'text', text: first ? '{"decision":"wri' : JSON.stringify(PLAN_JSON) }],
            }),
          };
        },
      },
    },
  });
  const config = await loadConfig();
  const budget = new Budget({ monthlyCap: 20, runCap: 2, spentMonth: 0 });
  const candidatos = ['c1', 'c2', 'c3', 'c4'].map((clave) => ({ clave, titulo: `Story ${clave}`, fuente: 'Test', url: `https://www.sec.gov/${clave}`, tipo: 'news' }));
  const { plan, usd } = await planificar({ config, budget, candidatos, articles: [], trackers: [], pendientes: [], recientes: [], tema: '', today: '2026-12-19', now: NOW });
  setClientForTests(null);
  assert.equal(calls.length, 2);
  const shown = (p) => (p.messages[0].content.match(/"clave":"c\d"/g) ?? []).length;
  assert.equal(shown(calls[0]), 4);
  assert.equal(shown(calls[1]), 2);
  assert.equal(plan.reintentos, 1);
  assert.equal(plan.clave, 'c1');
  // Both answers are paid for and counted, and together they stay inside planning's share.
  assert.ok(Math.abs(usd - budget.spentRun) < 1e-9);
  assert.ok(budget.spentRun <= share(2, 'planificacion'));
});

test('one story, one pull request: a retry reuses the open PR and commits nothing', async () => {
  const gitCalls = [];
  const gitFn = (args) => {
    gitCalls.push(args.join(' '));
    return args[0] === 'rev-parse' ? 'main' : '';
  };
  const created = [];
  const existing = { number: 42, html_url: 'https://github.com/o/r/pull/42' };
  const gh = {
    webUrl: 'https://github.com/o/r',
    pullForBranch: async () => existing,
    issuesWithLabel: async () => [],
    createPull: async (p) => created.push(p),
  };
  const args = { gh, config: { revisor: '' }, slug: 's', files: {}, borrador: { titulo: 'T' }, body: 'b', bloqueado: false, nota: false, gitFn };
  const r = await openPull(args);
  assert.equal(r.reutilizado, true);
  assert.equal(r.pull.number, 42);
  assert.equal(created.length, 0);
  assert.equal(gitCalls.length, 0);

  // No PR yet: one is created. A branch left by a failed attempt is replaced with a lease, not duplicated.
  const labels = [];
  const gh2 = {
    ...gh,
    pullForBranch: async () => null,
    ensureLabel: async () => {},
    createPull: async (p) => {
      created.push(p);
      return { number: 43, html_url: 'u' };
    },
    addLabels: async (n, l) => labels.push(...l),
  };
  const fn2 = (a) => {
    gitCalls.push(a.join(' '));
    if (a[0] === 'rev-parse') return 'main';
    if (a[0] === 'ls-remote') return 'abc123\trefs/heads/oficina/s';
    return '';
  };
  const r2 = await openPull({ ...args, gh: gh2, gitFn: fn2 });
  assert.equal(r2.pull.number, 43);
  assert.equal(created.length, 1);
  assert.ok(gitCalls.some((c) => c.startsWith('push -u --force-with-lease=refs/heads/oficina/s:abc123 origin oficina/s')));
  assert.ok(!gitCalls.some((c) => c.startsWith('config') && !c.includes('aicapitalwire-bot') && !c.includes('user.email')));

  // Two attempts racing: GitHub says it exists, the other one's PR is returned.
  let n = 0;
  const gh3 = {
    ...gh2,
    pullForBranch: async () => (n++ === 0 ? null : existing),
    createPull: async () => {
      const e = new Error('GitHub POST: 422 Validation Failed');
      e.status = 422;
      e.body = { errors: [{ message: 'A pull request already exists for o:oficina/s.' }] };
      throw e;
    },
  };
  const r3 = await openPull({ ...args, gh: gh3, gitFn: fn2 });
  assert.equal(r3.reutilizado, true);
  assert.equal(r3.pull.number, 42);
});

test('a story and its phases are recorded once however often a phase is retried', () => {
  const state = emptyState();
  const h = historia(state, { id: 'c1', titulo: 'A story' }, NOW);
  fase(h, 'verificacion', { estado: 'bloqueado', nota: 'graves', now: NOW });
  fase(h, 'verificacion', { estado: 'ok', nota: 'aprobada', now: NOW });
  assert.equal(historia(state, { id: 'c1' }, NOW), h);
  assert.equal(state.historias.length, 1);
  assert.equal(Object.keys(h.fases).length, 1);
  assert.equal(h.fases.verificacion.estado, 'ok');
  assert.throws(() => estadoHistoria(h, 'inventado'));
  estadoHistoria(h, 'error', { siguiente: 'La próxima tirada la retoma en seo', motivo: 'GitHub 502' });
  const g = guardia(state, { pendientes: [], spent: 19, cap: 20, now: NOW });
  assert.deepEqual(g.map((x) => x.tipo), ['fallo', 'gasto']);
});

test('a recovery point survives the round trip and expires', async () => {
  const punto = { v: 1, clave: 'c1', titulo: 'A *story*', siguiente: 'seo', t: NOW.toISOString(), intentos: 0, gastado: 0.9, plan: PLAN_JSON };
  assert.deepEqual(decodificarPunto(codificarPunto(punto)), punto);
  assert.equal(puntoVigente(punto, NOW), true);
  assert.equal(puntoVigente({ ...punto, intentos: 2 }, NOW), false);
  assert.equal(puntoVigente(punto, new Date(NOW.getTime() + 40 * 3600e3)), false);
  assert.equal(puntoVigente({ ...punto, siguiente: 'otra' }, NOW), false);

  // One comment on the board, replaced in place and deleted at the end.
  const bot = { login: 'github-actions[bot]', type: 'Bot' };
  const comments = [];
  let id = 0;
  const gh = {
    issueComments: async () => comments,
    comment: async (_n, body) => comments.push({ id: ++id, body, user: bot }),
    updateComment: async (cid, body) => {
      comments.find((c) => c.id === cid).body = body;
    },
    deleteComment: async (cid) => comments.splice(comments.findIndex((c) => c.id === cid), 1),
  };
  const store = puntos(gh, 2);
  await store.guardar(punto);
  await store.guardar({ ...punto, intentos: 1 });
  assert.equal(comments.length, 1);
  assert.equal((await store.leer()).intentos, 1);
  await store.borrar();
  assert.equal(comments.length, 0);
  // The board is public: a stranger's comment with the marker is not a point,
  // even one claiming to be the bot by name, and the office never touches it.
  const falso = codificarPunto({ ...punto, siguiente: 'seo', borrador: { titulo: 'Planted' } });
  comments.push({ id: ++id, body: falso, user: { login: 'someone', type: 'User' } });
  comments.push({ id: ++id, body: falso, user: { login: 'github-actions[bot]', type: 'User' } });
  assert.equal(await store.leer(), null);
  await store.guardar(punto);
  assert.equal(comments.length, 3);
  assert.equal((await store.leer()).borrador, undefined);
  await store.borrar();
  assert.deepEqual(comments.map((c) => c.user.login), ['someone', 'github-actions[bot]']);
  // Without GitHub nothing is kept.
  assert.equal(await puntos(null, null).guardar(punto), false);
});

// --- Old records, updates and follow-ups ---------------------------------------------

test('a board written before stories existed still reads and renders', async () => {
  const old = { v: 1, gasto: { '2026-12': { usd: 6.6, llamadas: 40 } }, eventos: [{ t: NOW.toISOString(), dep: 'radar', tipo: 'ok', msg: 'x' }], vistos: {} };
  const state = decodeState(`board\n${encodeState(old)}`);
  assert.deepEqual(guardia(state, { pendientes: [], spent: 6.6, cap: 20, now: NOW }), []);
  const md = renderDashboard(state, await loadConfig(), { now: NOW });
  assert.match(md, /Lo que necesita tu decisión/);
  assert.match(md, /Nada ahora mismo/);
  // And an old file without the evidence desk is read by the follow-up editor.
  const dir = await mkdtemp(join(tmpdir(), 'exp-'));
  await writeFile(join(dir, 'old.json'), JSON.stringify({ version: 1, slug: 'old', creado: '2026-12-01T00:00:00Z', plan: { titulo_provisional: 'Old one', tickers: ['NVDA'] } }));
  await writeFile(join(dir, 'broken.json'), '{not json');
  const exps = await cargarExpedientes(dir);
  assert.equal(exps.length, 1);
  assert.equal(exps[0].proximo_dato, '');
});

test('the board memory stays under GitHub’s limit with stories in it', () => {
  const state = emptyState();
  for (let i = 0; i < 250; i++) state.eventos.push({ t: NOW.toISOString(), dep: 'radar', tipo: 'ok', msg: 'm'.repeat(200) });
  state.historias = Array.from({ length: 15 }, (_, i) => ({ id: `h${i}`, titulo: 't'.repeat(100), fases: Object.fromEntries(['radar', 'planificacion', 'mesa', 'investigacion', 'redaccion', 'verificacion', 'seo', 'publicacion'].map((f) => [f, { estado: 'ok', nota: 'n'.repeat(200) }])) }));
  trim(state, 48000);
  assert.ok(encodeState(state).length <= 48000);
  assert.ok(state.historias.length >= 5);
});

test('an update keeps the old text and sources, and the PR shows the change as a diff', () => {
  const antes = '---\ntitle: "Old"\npubDate: "2026-11-01T00:00:00.000Z"\n---\n\nThe old text, with [its source](https://www.sec.gov/a).\n';
  const despues = notaDeActualizacion({ markdown: antes, fecha: '2026-12-19', que_cambia: 'There is newer reporting on this: “New”.', nuevaRuta: '/new/', edicion: 'en' });
  assert.ok(despues.includes('The old text, with [its source](https://www.sec.gov/a).'));
  assert.match(despues, /updatedDate: "2026-12-19T00:00:00.000Z"/);
  assert.match(despues, /<div class="update-note">.*href="\/new\/"/);
  const dif = bloqueDif(antes, despues);
  assert.match(dif, /^```diff/);
  assert.match(dif, /\n\+updatedDate/);
  assert.ok(!/\n-The old text/.test(dif));
});

test('a follow-up keeps the previous values and their sources when the date moves', () => {
  const state = emptyState();
  apuntarSeguimiento(state, { clave: 'k', tema: 'Fed', proximo_dato: 'FOMC', fecha: '2027-01-28', fuentes: ['https://www.federalreserve.gov/a'], valores: [{ campo: 'fecha', valor: '2027-01-28' }], now: NOW });
  const e = apuntarSeguimiento(state, { clave: 'k', tema: 'Fed', proximo_dato: 'FOMC', fecha: '2027-03-18', fuentes: ['https://www.federalreserve.gov/b'], valores: [{ campo: 'fecha', valor: '2027-03-18' }], now: NOW });
  assert.equal(state.seguimientos.length, 1);
  assert.equal(e.fecha, '2027-03-18');
  assert.deepEqual(e.antes.valores, [{ campo: 'fecha', valor: '2027-01-28' }]);
  assert.deepEqual(e.antes.fuentes, ['https://www.federalreserve.gov/a']);
});

test('the follow-up phase names the chosen story’s antecedents, not the whole Radar’s', () => {
  const articles = [
    { slug: 'las-pensiones-suben-un-2-8-en-2026', edicion: 'es', title: 'Las pensiones suben un 2,8 % en 2026', tags: ['pensiones', 'seguridad social'], pubDate: '2025-12-20' },
    { slug: 'trump-h200-export-tariff-nvda-amd-2026', edicion: 'en', title: 'Trump H200 export tariff hits NVDA and AMD in 2026', tickers: ['NVDA', 'AMD'], tags: ['chips'], pubDate: '2026-12-10' },
  ];
  const pensiones = { titulo: 'Real Decreto-ley 46/2026, para la revalorización de las pensiones públicas y otras medidas urgentes en materia de Seguridad Social', tickers: [] };
  const chips = { titulo: 'BIS rule on H200 exports to China', tickers: ['NVDA'] };
  // The planner still sees what matches any candidate…
  const todos = antecedentesDe({ candidatos: [pensiones, chips], articles });
  assert.deepEqual(todos.map((a) => a.ref).sort(), ['/es/las-pensiones-suben-un-2-8-en-2026/', '/trump-h200-export-tariff-nvda-amd-2026/']);
  // …but the pensions story’s card names only the pensions piece.
  const plan = { candidato: pensiones, titulo_provisional: 'Las pensiones suben un 3,5 % en 2027', tickers: [] };
  assert.deepEqual(antecedentesDeHistoria(plan, { articles }).map((a) => a.ref), ['/es/las-pensiones-suben-un-2-8-en-2026/']);
  assert.deepEqual(antecedentesDeHistoria({ candidato: chips, titulo_provisional: 'H200 exports', tickers: ['NVDA'] }, { articles }).map((a) => a.ref), ['/trump-h200-export-tariff-nvda-amd-2026/']);
  assert.deepEqual(antecedentesDeHistoria({ candidato: { titulo: 'Nuevo plan de vivienda asequible' } }, { articles }), [], 'nothing of ours: a new story');
  assert.deepEqual(antecedentesDeHistoria(null, { articles }), []);
});

test('a ready article GitHub left as an issue waits for Lucas like a PR, with the one-click way out', () => {
  const issue = { number: 5, title: 'Artículo listo: Las pensiones suben un 3,5 %', html_url: 'https://github.com/o/r/issues/5', created_at: NOW.toISOString(), labels: [{ name: 'oficina' }] };
  const pr = { number: 6, title: 'Otro artículo', html_url: 'https://github.com/o/r/pull/6', created_at: NOW.toISOString(), labels: [{ name: 'oficina' }], head: { ref: 'oficina/otro' } };
  const g = guardia({ historias: [], eventos: [] }, { pendientes: [issue, pr], spent: 1, cap: 20, now: NOW });
  assert.equal(g.length, 2);
  assert.equal(g[0].tipo, 'revisar');
  assert.match(g[0].que, /^Abrir el PR de «Las pensiones suben un 3,5 %» \(#5\)$/);
  assert.match(g[0].porque, /Allow GitHub Actions to create and approve pull requests/);
  assert.equal(g[0].enlace, issue.html_url);
  assert.match(g[1].que, /Revisar y fusionar o cerrar #6/);
});

test('a story waiting for Lucas becomes published once its article is on main, or discarded once nothing of it waits', async () => {
  const { sincronizarHistorias } = await import('../../scripts/oficina/lib/historias.mjs');
  const mk = (id, slug, pr, estado = 'lista') => {
    const h = historia(state, { id, titulo: id, edicion: 'es' }, NOW);
    estadoHistoria(h, estado, { siguiente: 'Revisar y fusionar', pr, slug, url: `https://github.com/o/r/issues/${pr}` });
    return h;
  };
  const state = { historias: [], eventos: [] };
  const publicada = mk('pensiones', 'pensiones-2027', 5); // GitHub left it as issue #5; Lucas opened #6 and merged it
  publicada.seco = true; // the same story was tried in a dry run earlier that day
  const abierta = mk('chips', 'chips-taiwan', 7);
  const cerrada = mk('ia', 'ia-europa', 8, 'bloqueada');
  const porIssue = mk('ree', 'ree-tarifas', 9); // waits as an issue whose link names its branch
  const seco = mk('prueba', 'prueba', 10, 'en_seco');
  sincronizarHistorias(state, {
    pendientes: [{ number: 7, head: { ref: 'oficina/chips-taiwan' } }, { number: 11, body: 'compare/main...oficina%2Free-tarifas?expand=1' }],
    publicado: (slug) => slug === 'pensiones-2027',
    url: (slug, ed) => `https://aicapitalwire.com/${ed}/${slug}/`,
  });
  assert.equal(publicada.estado, 'publicada');
  assert.equal(publicada.siguiente, '');
  assert.equal(publicada.articulo, 'https://aicapitalwire.com/es/pensiones-2027/');
  assert.equal(publicada.seco, undefined);
  assert.equal(abierta.estado, 'lista');
  assert.equal(porIssue.estado, 'lista');
  assert.equal(cerrada.estado, 'descartada');
  assert.match(cerrada.motivo, /sin publicarlo/);
  assert.equal(seco.estado, 'en_seco');
  // Without the list of what waits (a local run), only the published ones change.
  const otra = mk('otra', 'otra', 12);
  sincronizarHistorias(state, { pendientes: null, publicado: () => false });
  assert.equal(otra.estado, 'lista');
});
