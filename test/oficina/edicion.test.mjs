import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agrupar, cribar, medio, palabras, paraPlanificar, puntosBase } from '../../scripts/oficina/lib/criba.mjs';
import { blueskyCandidate, chargeX, topPosts, xAllowance, xCandidate, xPosts } from '../../scripts/oficina/lib/social.mjs';
import { xSpendLine } from '../../scripts/oficina/direccion.mjs';
import { extractFigures, unsupportedFigures } from '../../scripts/oficina/lib/cifras.mjs';
import { checkDraft, internalPathsEs } from '../../scripts/oficina/lib/verificar.mjs';
import { validatePlan, withinPace } from '../../scripts/oficina/planificacion.mjs';
import { problemsFromVerifier } from '../../scripts/oficina/verificacion.mjs';
import { frontMatter, uniqueSlug, withToc } from '../../scripts/oficina/seo.mjs';
import { filesFor, prBody, pullTitle } from '../../scripts/oficina/publicacion.mjs';
import { articleOfPath, utm } from '../../scripts/oficina/distribucion.mjs';
import { isFresh, pickBreaking, rememberSeen } from '../../scripts/oficina/vigia.mjs';
import { validateConfig } from '../../scripts/oficina/lib/config.mjs';
import { articlePath } from '../../scripts/oficina/lib/contenido.mjs';
import { readFile } from 'node:fs/promises';

const doc = (o) => ({ tickers: [], tipo: 'news', resumen: '', fecha: '2026-12-18', ...o });
const post = (cuenta, titulo, { likes = 40, reposts = 5, t = '2026-12-18T18:00:00Z', oficial = true } = {}) =>
  doc({
    clave: `bsky:${cuenta}:${titulo.length}`,
    fuente: `Bluesky — ${cuenta}`,
    titulo,
    resumen: titulo,
    url: `https://example.com/${cuenta}`,
    post_url: `https://bsky.app/profile/${cuenta}/post/1`,
    t,
    alerta: true,
    edicion: 'es',
    social: { red: 'bluesky', cuenta, oficial, likes, reposts, respuestas: 0 },
  });

// --- The criba ----------------------------------------------------------------

test('the criba weighs what a document is', () => {
  assert.equal(puntosBase(doc({ clave: 'boe:1', fuente: 'BOE', titulo: 'Ley Orgánica 1/2026', rango: 'Ley Orgánica' }))[0], 8);
  assert.equal(puntosBase(doc({ clave: 'boe:2', fuente: 'BOE', titulo: 'Real Decreto 9/2026', rango: 'Real Decreto' }))[0], 3);
  assert.equal(puntosBase(doc({ clave: 'fed:1', fuente: 'Federal Reserve', titulo: 'Federal Reserve issues FOMC statement' }))[0], 9);
  assert.equal(puntosBase(doc({ clave: 'ia:1', fuente: 'OpenAI', titulo: 'Introducing GPT-Live-1.2' }))[0], 7);
  assert.equal(puntosBase(doc({ clave: 'ia:2', fuente: 'OpenAI', titulo: 'How Brex uses ChatGPT' }))[0], 4);
  const flagged = puntosBase(post('europapress.es', '❗️ El Gobierno aprueba el decreto'));
  const plain = puntosBase(post('europapress.es', 'El Gobierno aprueba el decreto'));
  assert.ok(flagged[0] >= plain[0] + 3, 'an outlet flagging it as breaking adds three points');
});

test('the same story told by two outlets is one group and scores higher', () => {
  const a = post('efe.com', 'El Gobierno envía a PP y Vox 2.200 páginas para el traspaso de poderes');
  const b = post('europapress.es', 'El Gobierno remite 2.200 páginas a PP y Vox para el traspaso de poderes');
  const c = post('reuters.com', 'Hundreds attend funeral in New York subway case');
  const groups = agrupar([a, b, c]);
  assert.deepEqual(groups.get(a.clave).medios.sort(), ['bluesky:efe.com', 'bluesky:europapress.es']);
  assert.equal(groups.get(c.clave).medios.length, 1);
  const [first] = cribar([a, b, c]);
  assert.ok(first.puntos > puntosBase(a)[0], 'the group bonus applies');
  assert.equal(first.contado_por.length, 2);
});

test('legal boilerplate and one organisation do not make a group', () => {
  const rd1 = doc({ clave: 'boe:a', fuente: 'BOE — DEFENSA', titulo: 'Real Decreto 1/2026 por el que se regula la concesión directa de subvenciones', rango: 'Real Decreto' });
  const rd2 = doc({ clave: 'boe:b', fuente: 'BOE — HACIENDA', titulo: 'Real Decreto 2/2026 por el que se regula la concesión directa de ayudas', rango: 'Real Decreto' });
  assert.equal(agrupar([rd1, rd2]).get('boe:a').medios.length, 1);
  assert.equal(medio(doc({ clave: 'ia:x', fuente: 'Google DeepMind' })), medio(doc({ clave: 'ia:y', fuente: 'Google' })));
  assert.ok(palabras('Gemini-4 y GPT-5 en España').has('gemini4'));
});

test('quiet posts do not reach the planner', () => {
  const quiet = { ...post('maldita.es', 'Un bulo sobre la DANA', { likes: 2, reposts: 0, oficial: false }), puntos: 1.5, contado_por: [] };
  const loud = { ...post('efe.com', 'Dimite el ministro'), puntos: 6, contado_por: [] };
  const paper = { ...doc({ clave: 'boe:1', fuente: 'BOE', titulo: 'Ley' }), puntos: 3, contado_por: [] };
  assert.deepEqual(paraPlanificar([loud, paper, quiet]).map((c) => c.clave), [loud.clave, paper.clave]);
});

// --- The social radar --------------------------------------------------------------

test('a Bluesky post becomes an alarm that points at what it links', () => {
  const c = blueskyCandidate(
    {
      uri: 'at://did:plc:abc/app.bsky.feed.post/3n4x',
      author: { handle: 'efe.com', displayName: 'EFE Noticias' },
      record: { text: 'Dimite el ministro de X.\nMás en el enlace', createdAt: '2026-12-18T10:00:00Z' },
      embed: { external: { uri: 'https://efe.com/espana/dimite' } },
      likeCount: 100,
      repostCount: 20,
      quoteCount: 5,
    },
    { cuenta: 'efe.com', edicion: 'es', categoria: 'politica', oficial: true },
  );
  assert.equal(c.titulo, 'Dimite el ministro de X.');
  assert.equal(c.url, 'https://efe.com/espana/dimite');
  assert.equal(c.post_url, 'https://bsky.app/profile/efe.com/post/3n4x');
  assert.equal(c.alerta, true);
  assert.equal(c.social.reposts, 25);
  assert.equal(topPosts([c, { ...c, clave: 'b', social: { ...c.social, likes: 1, reposts: 0 } }], 1)[0].clave, c.clave);
});

test('an X post keeps the link it carries, not X’s own', () => {
  const c = xCandidate(
    {
      id: '99',
      text: 'Hoy el Consejo de Ministros aprueba…',
      created_at: '2026-12-18T11:00:00.000Z',
      public_metrics: { like_count: 10, retweet_count: 2, quote_count: 1, reply_count: 3 },
      entities: { urls: [{ expanded_url: 'https://x.com/desdelamoncloa/status/99/photo/1' }, { expanded_url: 'https://www.lamoncloa.gob.es/x' }] },
    },
    { cuenta: 'desdelamoncloa', oficial: true },
    'desdelamoncloa',
  );
  assert.equal(c.url, 'https://www.lamoncloa.gob.es/x');
  assert.equal(c.post_url, 'https://x.com/desdelamoncloa/status/99');
});

test('X spend is rationed day by day within the monthly cap', () => {
  const cfg = { tope_mensual_usd: 10 };
  const state = {};
  const day1 = new Date('2026-12-01T10:00:00Z');
  assert.equal(Math.round(xAllowance(state, cfg, day1).quedaHoy * 100) / 100, 0.32);
  chargeX(state, 0.3, { posts: 60 }, day1);
  assert.ok(xAllowance(state, cfg, day1).quedaHoy < 0.03);
  // Next day: what is left is shared again over the days left.
  const day2 = new Date('2026-12-02T10:00:00Z');
  assert.equal(Math.round(xAllowance(state, cfg, day2).quedaHoy * 1000) / 1000, Math.round((9.7 / 30) * 1000) / 1000);
  chargeX(state, 9.7, {}, day2);
  assert.equal(xAllowance(state, cfg, day2).quedaMes, 0);
});

test('X stays off without its key, and reads only new posts with it', async () => {
  const config = {
    radar: {
      x: { tope_mensual_usd: 10, usd_por_post: 0.005, usd_por_usuario: 0.01, posts_por_cuenta: 5, cuentas: [{ cuenta: 'OpenAI' }, { cuenta: 'NoExiste' }] },
    },
  };
  const since = new Date('2026-12-17T00:00:00Z');
  const now = new Date('2026-12-18T12:00:00Z');
  await assert.rejects(xPosts({ config, state: {}, since, now, env: {} }), (e) => e.apagada === true);

  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    const body = String(url).includes('/users/by')
      ? { data: [{ id: '1', username: 'OpenAI' }], errors: [{ value: 'NoExiste' }] }
      : { data: [{ id: '7', text: 'Introducing something', created_at: '2026-12-18T09:00:00.000Z', public_metrics: { like_count: 500 } }], meta: { newest_id: '7' } };
    return new Response(JSON.stringify(body), { status: 200 });
  };
  try {
    const state = {};
    const out = await xPosts({ config, state, since, now, env: { X_BEARER_TOKEN: 't' } });
    assert.equal(out.length, 1);
    assert.equal(state.x.desde.OpenAI, '7');
    assert.deepEqual(state.x.no_existen, ['NoExiste']);
    assert.equal(state.x.gasto['2026-12'].usd, 0.015);
    await xPosts({ config, state, since, now, env: { X_BEARER_TOKEN: 't' } });
    assert.ok(calls.at(-1).includes('since_id=7'), 'the second read asks only for newer posts');
    assert.equal(calls.filter((u) => u.includes('/users/by')).length, 1, 'account ids are looked up once');
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('X without balance switches off with a clear note instead of failing', async () => {
  const config = { radar: { x: { tope_mensual_usd: 10, cuentas: [{ cuenta: 'OpenAI' }] } } };
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ title: 'Payment Required', detail: 'credits depleted', status: 402 }), { status: 402 });
  try {
    const state = {};
    await assert.rejects(
      xPosts({ config, state, since: new Date('2026-12-17T00:00:00Z'), now: new Date('2026-12-18T12:00:00Z'), env: { X_BEARER_TOKEN: 't' } }),
      (e) => e.apagada === true && /saldo/.test(e.message),
    );
    assert.match(state.x.aviso.texto, /console\.x\.com/);
    assert.match(xSpendLine(state, { radar: { fuentes: { x: true }, ...config.radar } })[0], /no tiene saldo/);
  } finally {
    globalThis.fetch = realFetch;
  }
});

// --- Spanish figures ---------------------------------------------------------------

test('Spanish figures are read the Spanish way', () => {
  const f = extractFigures('El Gobierno destina 1.200 millones de euros, un 2,5 % más, y sube 0,3 puntos.', { locale: 'es' });
  assert.ok(f.some((x) => x.kind === 'money' && x.scaled === 1.2e9));
  assert.ok(f.some((x) => x.kind === 'percent' && x.value === 2.5));
  assert.equal(unsupportedFigures('El déficit cae a 1.300 millones de euros.', ['a deficit of €1.2 billion'], { locale: 'es' })[0]?.gravedad, 'grave');
  assert.equal(unsupportedFigures('El déficit cae a 1.200 millones de euros.', ['a deficit of €1.2 billion'], { locale: 'es' }).length, 0);
});

// --- Plans by edition --------------------------------------------------------------

const basePlan = {
  decision: 'write', motivo_es: 'x', clave: 'boe:1', tipo: 'news', edicion: 'es', categoria: 'politica', titulo_provisional: 't',
  angulo: 'a', por_que_ahora: 'p', tickers: [], tracker: '', fuentes_primarias: [], preguntas: [], enlaces_internos: [], pisa_a: '', descartadas: [],
};
const candidatos = [{ clave: 'boe:1', url: 'https://www.boe.es/1', titulo: 't', tipo: 'news' }];

test('a plan lands in a section of its own edition', () => {
  const ok = validatePlan(basePlan, { candidatos, articles: [], trackerSlugs: [], tema: '' });
  assert.equal(ok.edicion, 'es');
  assert.equal(ok.categoria, 'politica');
  const mapped = validatePlan({ ...basePlan, categoria: 'finance-markets' }, { candidatos, articles: [], trackerSlugs: [], tema: '' });
  assert.equal(mapped.categoria, 'economia');
  const off = validatePlan(basePlan, { candidatos, articles: [], trackerSlugs: [], tema: '', spanishOn: false });
  assert.equal(off.edicion, 'en');
  assert.equal(off.categoria, 'geopolitics-markets');
  const note = validatePlan({ ...basePlan, tipo: 'nota-de-datos' }, { candidatos, articles: [], trackerSlugs: [], tema: '' });
  assert.equal(note.tipo, 'news', 'data notes are English only');
});

test('a breaking plan is always urgente and only from what the Vigía saw', () => {
  const p = validatePlan({ ...basePlan, tipo: 'news' }, { candidatos, articles: [], trackerSlugs: [], tema: '', urgente: true });
  assert.equal(p.tipo, 'urgente');
  assert.equal(validatePlan({ ...basePlan, clave: 'propio' }, { candidatos, articles: [], trackerSlugs: [], tema: '', urgente: true }).decision, 'skip');
});

test('the month keeps its pace', () => {
  const now = new Date('2026-12-10T08:00:00Z');
  // Day 10 of 31 with 20 $: 6.45 $ of pace plus one article of 2 $.
  assert.equal(withinPace({ spent: 8, monthlyCap: 20, perArticle: 2, now }).ok, true);
  assert.equal(withinPace({ spent: 9, monthlyCap: 20, perArticle: 2, now }).ok, false);
  assert.equal(withinPace({ spent: 9, monthlyCap: 20, perArticle: 2, now, urgente: true }).ok, true);
  assert.equal(withinPace({ spent: 99, monthlyCap: 0, perArticle: 2, now }).ok, true, 'a 0 cap is enforced elsewhere');
});

// --- Verification in Spanish --------------------------------------------------------

const blocksEs = (body) =>
  `<div class="takeaways"><p class="takeaways-label">Puntos clave</p><ul><li>Uno.</li></ul></div>\n\n${body}\n\n<div class="sources"><p class="sources-head">Fuentes</p><div class="sources-body"><ul><li><a href="https://www.boe.es/1">BOE</a> · Primaria</li></ul></div></div>`;

test('Spanish drafts keep the Spanish promises', () => {
  const base = { title: 'El Gobierno aprueba', description: 'd'.repeat(120), evidence: [], allowedUrls: new Set(['https://www.boe.es/1']), trackerSlugs: new Set(), edicion: 'es' };
  const bad = checkDraft({ ...base, kind: 'news', body: blocksEs('Deberías comprar acciones ahora. Vota al PP. Son unos golpistas.'), internalPaths: new Set() });
  const rules = bad.map((p) => p.detalle);
  assert.ok(rules.some((d) => d.startsWith('consejo personal')));
  assert.ok(rules.some((d) => d.startsWith('pide el voto')));
  assert.ok(rules.some((d) => d.startsWith('adjetivo de trinchera')));
  assert.ok(bad.some((p) => p.regla === 'caso en contra' && p.gravedad === 'grave'));

  const quoted = checkDraft({ ...base, kind: 'urgente', body: blocksEs('Abascal dijo que son «unos golpistas». Más en [nuestra pieza](/es/otra/).'), internalPaths: internalPathsEs([{ slug: 'otra', edicion: 'es' }]) });
  assert.equal(quoted.filter((p) => p.gravedad === 'grave').length, 0, 'a quotation is not the paper speaking, and a breaking piece needs no two sides yet');
  assert.equal(problemsFromVerifier({ afirmaciones: [], equilibrio: { tiene_caso_en_contra: false, nota: '' }, consejo_personal: { hay: false }, correcciones: [] }, 'urgente')[0].gravedad, 'aviso');
});

// --- SEO, publication, distribution ---------------------------------------------------

test('Spanish pieces get a Spanish table of contents, slug and breaking flag', () => {
  const body = '<div class="takeaways">x</div>\n\n## Uno\n\n## Dos\n\n## Tres\n\n## Cuatro\n';
  assert.match(withToc(body, 'es'), /\*\*Índice\*\*/);
  assert.equal(uniqueSlug('Política', [], ['politica']), 'politica-2');
  const data = frontMatter({
    slug: 's',
    borrador: { titulo: 'T', descripcion: 'D', tags: ['IA'] },
    plan: { ...basePlan, tipo: 'urgente', clave: 'x' },
    articles: [],
    image: '/images/s.webp',
    now: new Date('2026-12-18T10:00:00Z'),
    automated: false,
  });
  assert.equal(data.breaking, true);
  assert.equal(data.type, 'news');
  assert.equal(data.imageCredit, 'Gráfico: AI Capital Wire');
  assert.match(data.imageAlt, /^Portada de AI Capital Wire, sección .+, última hora, con el titular: T$/);
});

test('a Spanish breaking piece goes to /es/ and rings the phone', () => {
  assert.equal(filesFor('s', 'es').article, 'content/es/s.md');
  assert.equal(filesFor('s').article, 'content/articles/s.md');
  assert.equal(pullTitle({ titulo: 'Dimite el ministro', urgente: true, edicion: 'es' }), '🔴 Última hora: Dimite el ministro');
  assert.equal(pullTitle({ titulo: 'X', urgente: true, bloqueado: true }), '⛔ [bloqueado] X');
  const body = prBody({
    borrador: { titulo: 'T', descripcion: 'D', resumen_para_revisor: 'R' },
    plan: { ...basePlan, tipo: 'urgente', candidato: null, clave: 'x' },
    ficha: { hechos: [], calculos: [], lagunas: [] },
    verificacion: { problemas: [], graves: [] },
    coste: 1,
    slug: 's',
    bloqueado: false,
    build: { ok: true },
  });
  assert.match(body, /Última hora/);
  assert.match(body, /https:\/\/aicapitalwire\.com\/es\/s\//);
  assert.equal(articlePath('s', 'es'), '/es/s/');
  assert.deepEqual(articleOfPath('content/es/s.md'), { slug: 's', edicion: 'es' });
  assert.equal(articleOfPath('public/images/s.webp'), null);
  assert.match(utm('s', 'x', 'oficina', 'es'), /^https:\/\/aicapitalwire\.com\/es\/s\/\?utm_source=x/);
});

// --- The Vigía ---------------------------------------------------------------------

test('the Vigía writes from the document when the story has one, and only once', () => {
  const now = new Date('2026-12-18T19:00:00Z');
  const boe = { ...doc({ clave: 'boe:9', fuente: 'BOE', titulo: 'Real Decreto-ley 46/2026 de revalorización de las pensiones', rango: 'Real Decreto-ley', fecha: '2026-12-18' }) };
  const p1 = post('efe.com', 'Última hora: el Gobierno aprueba la revalorización de las pensiones', { t: '2026-12-18T17:30:00Z' });
  const cribados = cribar([boe, p1]);
  const pick = pickBreaking(cribados, { umbral: 8, vistos: {}, now });
  assert.ok(pick, 'the group reaches the threshold');
  assert.equal(pick.lead.clave, 'boe:9');
  assert.equal(pickBreaking(cribados, { umbral: 8, vistos: { [p1.clave]: now.toISOString() }, now }), null, 'a story already looked at is not flagged again');
  assert.equal(isFresh({ t: '2026-12-18T12:00:00Z' }, now), false);
  assert.equal(isFresh({ fecha: '2026-12-18' }, now), true);
  const state = { vigia: { vistos: { viejo: '2026-12-10T00:00:00Z' } } };
  rememberSeen(state, ['nuevo'], now);
  assert.deepEqual(Object.keys(state.vigia.vistos), ['nuevo']);
});

// --- Config -----------------------------------------------------------------------

test('the shipped config validates, and older configs get safe defaults', async () => {
  const shipped = validateConfig(JSON.parse(await readFile(new URL('../../oficina/config.json', import.meta.url), 'utf8')));
  assert.equal(shipped.radar.x.tope_mensual_usd, 10);
  assert.equal(shipped.ediciones.es, true);
  const old = JSON.parse(await readFile(new URL('../../oficina/config.json', import.meta.url), 'utf8'));
  delete old.ediciones;
  delete old.ultima_hora;
  delete old.departamentos.vigia;
  delete old.radar.x;
  delete old.radar.bluesky;
  const v = validateConfig(old);
  assert.equal(v.ediciones.es, false);
  assert.equal(v.ultima_hora.activo, false);
  assert.equal(v.departamentos.vigia, false);
  const bad = JSON.parse(await readFile(new URL('../../oficina/config.json', import.meta.url), 'utf8'));
  bad.radar.x.cuentas.push({ cuenta: '@con arroba' });
  assert.throws(() => validateConfig(bad), /sin @/);
});

test('new articles get a short keyword address, never the whole headline', async () => {
  const { shortSlug } = await import('../../scripts/oficina/lib/texto.mjs');
  const { draftSchema } = await import('../../scripts/oficina/redaccion.mjs');
  // The writer's proposal, cleaned: no loose "3-5" from "3,5 %".
  assert.equal(uniqueSlug('El Real Decreto-ley 46/2026 sube las pensiones un 3,5 % en 2027', [], [], 'Pensiones-2027-subida-3-5'), 'pensiones-2027-subida');
  // Without a usable proposal, the same rules on the title: at most six words, no articles.
  assert.equal(
    uniqueSlug('El Real Decreto-ley 46/2026 sube las pensiones un 3,5 % en 2027 y queda pendiente', [], [], ''),
    'real-decreto-ley-2026-sube-pensiones',
  );
  assert.equal(uniqueSlug('Nvidia vs AMD', [], [], 'nvidia'), 'nvidia-vs-amd'); // one word is not an address
  assert.equal(uniqueSlug('Whatever', [{ slug: 'pensiones-2027-subida' }], [], 'pensiones-2027-subida'), 'pensiones-2027-subida-2');
  assert.equal(shortSlug('Trump’s H200 Export Tariff Hits NVDA and AMD in 2026'), 'trump-h200-export-tariff-hits-nvda');
  assert.equal(shortSlug('S&P 500 Falls 3% as Fed Holds'), 'sp-500-falls-fed-holds');
  assert.equal(shortSlug('España y Marruecos: la UE pide calma'), 'espana-marruecos-ue-pide-calma');
  assert.equal(shortSlug('Dow Enters Correction as Iran’s Hormuz Blockade Hits a Breaking Point: What the April 6 Trump Deadline Means'), 'dow-enters-correction-iran-hormuz-blockade');
  // The writer is asked for it in both editions.
  for (const ed of ['es', 'en']) assert.ok(draftSchema(ed).required.includes('slug'), ed);
});
