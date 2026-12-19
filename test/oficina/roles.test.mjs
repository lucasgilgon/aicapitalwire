/**
 * The nine roles around the pipeline: what code decides about the model's
 * analysis (amounts, relations, the visual), the document comparison, the
 * dedupe before the model, the reopened originals, the human-controlled
 * social sending, the changed-source follow-up and the weekly flagship.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leerImporte, revisarImportes, sumar } from '../../scripts/oficina/lib/importes.mjs';
import { cambiosMateriales } from '../../scripts/oficina/lib/documental.mjs';
import { conDuplicados, deduplicar, documentosPrevios, estadoFuente } from '../../scripts/oficina/lib/dedupe.mjs';
import { numeroDe, validarAnalisis, visualFile } from '../../scripts/oficina/analisis.mjs';
import { abrirOriginales, problemasDeOriginales } from '../../scripts/oficina/verificacion.mjs';
import { placeVisual } from '../../scripts/oficina/seo.mjs';
import { checkDraft, graves } from '../../scripts/oficina/lib/verificar.mjs';
import { enviarAprobados, leerIssueRedes, LABEL_ENVIAR, LABEL_SOCIAL, socialIssueBody } from '../../scripts/oficina/distribucion.mjs';
import { propuestaDeRevision, revisarFuentes } from '../../scripts/oficina/lib/seguimiento.mjs';
import { insigniaPermitida, validatePlan } from '../../scripts/oficina/planificacion.mjs';
import { guardia } from '../../scripts/oficina/lib/historias.mjs';

const SEC = 'https://www.sec.gov/Archives/edgar/data/1/0001/ex99.htm';
const ficha = {
  hechos: [
    { id: 'h1', afirmacion: 'Microsoft will spend $80 billion on AI data centres in fiscal 2025.', cifra: '$80 billion', cita: 'we plan to spend approximately $80 billion on AI-enabled data centers in fiscal 2025', fuente_url: SEC, fecha_dato: '2025-01-03', primaria: true },
    { id: 'h2', afirmacion: 'Microsoft committed $80 billion to data centres.', cifra: '$80 billion', cita: 'a commitment of $80 billion', fuente_url: SEC, fecha_dato: '2025-01-03', primaria: true },
    { id: 'h3', afirmacion: 'Iberdrola signed a power purchase agreement with Microsoft.', cifra: '150 MW', cita: 'Iberdrola and Microsoft signed a 150 MW power purchase agreement', fuente_url: 'https://www.iberdrola.com/press/ppa', fecha_dato: '2025-02-10', primaria: true },
    { id: 'h4', afirmacion: 'Oracle and OpenAI are in talks on capacity.', cifra: '€2.5bn', cita: 'talks on capacity worth €2.5bn', fuente_url: 'https://www.oracle.com/news/x', fecha_dato: '2025-03-01', primaria: true },
  ],
  calculos: [],
};
const entidades = [
  { id: 'msft', nombre: 'Microsoft', ticker: 'MSFT', tipo: 'operador' },
  { id: 'iberdrola', nombre: 'Iberdrola', ticker: 'IBE.MC', tipo: 'energia' },
];

// --- Contabilidad y capex ---------------------------------------------------------

test('amounts are read in both scales and currencies, and percentages are not amounts', () => {
  assert.equal(leerImporte('$40 billion').valor, 4e10);
  assert.equal(leerImporte('40.000 millones de euros', { lang: 'es' }).moneda, 'EUR');
  assert.equal(leerImporte('2,5 billones de euros', { lang: 'es' }).valor, 2.5e12);
  assert.equal(leerImporte('3.5 percent'), null);
});

test('the same money twice and a commitment next to spending are flagged, and not summed', () => {
  const { importes, avisos } = revisarImportes(
    [
      { hecho: 'h1', texto: '$80 billion', tipo: 'gasto_ejecutado', periodo: 'FY2025', entidad: 'msft' },
      { hecho: 'h2', texto: '$80 billion', tipo: 'compromiso', periodo: 'FY2025', entidad: 'msft' },
      { hecho: 'h1', texto: '$95 billion', tipo: 'anuncio', entidad: 'msft' },
    ],
    ficha,
  );
  assert.equal(importes.length, 2, 'a figure that is not the fact’s is dropped');
  assert.ok(avisos.some((a) => /contado dos veces/.test(a)));
  assert.ok(avisos.some((a) => /compromiso y un gasto ejecutado/.test(a)));
  assert.ok(importes.every((i) => i.comparable === false));
  assert.equal(sumar(importes, { moneda: 'USD', periodo: 'FY2025', tipo: 'gasto_ejecutado' }).valor, 0);
});

// --- Análisis: impacto, cadena, contraste, visual ---------------------------------

const respuesta = {
  impacto: [
    { nombre: 'Microsoft', entidad: 'MSFT', mecanismo: 'capex', base: 'documentado', hechos: ['h1'], dato_pendiente: '' },
    { nombre: 'Nvidia', entidad: '', mecanismo: 'GPU orders', base: 'documentado', hechos: ['h99'], dato_pendiente: 'order book' },
  ],
  importes: [],
  relaciones: [
    { de: 'Iberdrola', a: 'Microsoft', tipo: 'suministra_energia', estado: 'contrato_firmado', fecha: '2025-02-10', hechos: ['h3'] },
    { de: 'Oracle', a: 'OpenAI', tipo: 'cliente', estado: 'contrato_firmado', fecha: '2025-03-01', hechos: ['h4'] },
    { de: 'Nvidia', a: 'Microsoft', tipo: 'suministra_chips', estado: 'inferencia', fecha: '', hechos: [] },
  ],
  contraste: { evidencia_contraria: [], explicacion_alternativa: '', dato_decisivo: 'Q3 capex', titular: '', conclusion: '', certeza: 'media' },
  visual: {
    tipo: 'barras',
    titulo: 'Committed capacity',
    unidad: '',
    filas: [
      { etiqueta: 'Microsoft', valor: '$80 billion', fecha: '', hecho: 'h1', entidad: 'MSFT' },
      { etiqueta: 'Oracle', valor: '€2.5bn', fecha: '', hecho: 'h4', entidad: '' },
      { etiqueta: 'Made up', valor: '$999 billion', fecha: '', hecho: 'h2', entidad: '' },
    ],
    nota: '',
  },
  cambios_documento: [],
  hipotesis: [],
};

test('analysis: documented needs a real fact, a contract needs to be signed in the facts, a relation needs a fact', () => {
  const a = validarAnalisis(structuredClone(respuesta), { ficha, entidades });
  assert.equal(a.impacto[0].entidad, 'msft', 'existing entity ids are used');
  assert.equal(a.impacto[1].base, 'hipotesis');
  const ibe = a.relaciones.find((r) => r.de === 'Iberdrola');
  assert.equal(ibe.estado, 'contrato_firmado');
  assert.equal(ibe.de_id, 'iberdrola');
  assert.equal(a.relaciones.find((r) => r.de === 'Oracle').estado, 'acuerdo_preliminar', 'talks are not a signed contract');
  assert.ok(!a.relaciones.some((r) => r.de === 'Nvidia'), 'an inference without facts is not drawn');
  assert.ok(a.avisos.some((x) => /Nvidia → Microsoft/.test(x)));
});

test('visual: a row whose figure is not the fact’s is dropped; mixed currencies are a table, not bars', () => {
  const a = validarAnalisis(structuredClone(respuesta), { ficha, entidades });
  assert.equal(a.visual.filas.length, 2);
  assert.ok(a.visual.filas.every((f) => f.fuente_url && f.fecha), 'each row keeps its source and date');
  const file = visualFile(a, { slug: 'x', now: new Date('2026-12-19T00:00:00Z') });
  assert.equal(file.tipo, 'tabla');
  assert.equal(file.filas[0].numero, 8e10);
  const one = validarAnalisis({ ...structuredClone(respuesta), visual: { ...respuesta.visual, filas: respuesta.visual.filas.slice(0, 1) } }, { ficha, entidades });
  assert.equal(one.visual, null, 'one row is not a visual');
  assert.equal(numeroDe('1.200 MW', 'es'), 1200);
  assert.equal(numeroDe('n/a'), null);
});

test('[visual] is placed once, and is grave without a spec', () => {
  assert.equal(placeVisual('A\n\n[visual]\n\nB [visual]', 'slug', true), 'A\n\n[visual:slug]\n\nB');
  assert.equal(placeVisual('A\n\n[visual]\n\nB', 'slug', false), 'A\n\nB');
  const body = '<div class="takeaways"></div>\n\n[visual]\n\n<div class="sources"></div>';
  const base = { title: 't', description: 'd'.repeat(80), kind: 'urgente', evidence: [], allowedUrls: new Set(), internalPaths: new Set(), trackerSlugs: new Set() };
  assert.ok(graves(checkDraft({ ...base, body })).some((p) => p.regla === 'visual'));
  assert.ok(!graves(checkDraft({ ...base, body, visual: true })).some((p) => p.regla === 'visual'));
});

// --- Investigación documental --------------------------------------------------------

test('two versions of a document give before and after, each with its date and reference', () => {
  const antes = { url: 'https://x/v1', fecha: '2025-01-01', texto: 'Capital expenditure guidance\nThe company expects capital expenditures of approximately $60 billion in fiscal 2025, mostly for data centres.' };
  const despues = { url: 'https://x/v2', fecha: '2025-04-01', texto: 'Capital expenditure guidance\nThe company expects capital expenditures of approximately $75 billion in fiscal 2025, mostly for data centres.' };
  const [c] = cambiosMateriales(antes, despues);
  assert.equal(c.antes.url, 'https://x/v1');
  assert.equal(c.antes.fecha, '2025-01-01');
  assert.equal(c.despues.fecha, '2025-04-01');
  assert.match(c.antes.referencia, /párrafo/);
  assert.deepEqual(c.cifras_antes.includes('60'), true);
  assert.deepEqual(c.cifras_despues.includes('75'), true);
  assert.deepEqual(cambiosMateriales(antes, antes), []);
});

// --- Radar: dedupe and source states ---------------------------------------------------

test('the Radar dedupes by document, event and previous story before the model sees anything', () => {
  const cribados = [
    { clave: 'a', fuente: 'SEC', url: 'https://sec.gov/doc1', grupo: ['b'] },
    { clave: 'b', fuente: 'Reuters', url: 'https://reuters.com/story', grupo: ['a'] },
    { clave: 'c', fuente: 'Bloomberg', url: 'https://sec.gov/doc1' },
    { clave: 'd', fuente: 'BOE', url: 'https://boe.es/old' },
  ];
  const previas = documentosPrevios([{ slug: 'old-piece', creado: '2026-12-01T00:00:00Z', urls: ['https://boe.es/old'] }], { now: new Date('2026-12-19T00:00:00Z') });
  const { candidatos, descartes } = deduplicar(cribados, { previas });
  assert.deepEqual(candidatos.map((c) => c.clave), ['a']);
  assert.deepEqual(candidatos[0].duplicados.sort(), ['b', 'c']);
  assert.ok(descartes.some((d) => d.clave === 'd' && d.motivo === 'historia previa' && d.en === 'old-piece'));
  assert.deepEqual(conDuplicados(['a'], candidatos).sort(), ['a', 'b', 'c']);
  // The Vigía counts outlets: its groups stay.
  assert.equal(deduplicar(cribados.slice(0, 2), { eventos: false }).candidatos.length, 2);
});

test('four source states and the time of the last valid reading', () => {
  const now = new Date('2026-12-19T10:00:00Z');
  assert.equal(estadoFuente({ ok: true, nuevos: 3, now }).estado, 'con_novedades');
  assert.equal(estadoFuente({ ok: true, nuevos: 0, now }).ultima_valida, now.toISOString());
  const fallo = estadoFuente({ ok: false, nuevos: 0, antes: { ultima_valida: '2026-12-18T10:00:00.000Z' }, now });
  assert.equal(fallo.estado, 'fallo');
  assert.equal(fallo.ultima_valida, '2026-12-18T10:00:00.000Z', 'a failure keeps the last valid time');
  assert.equal(estadoFuente({ ok: null, nuevos: 0, now }).estado, 'desactivada');
});

// --- Verificación: the originals reopened ---------------------------------------------

test('a central claim whose passage is not in the reopened original is grave, even if everything else is fine', async () => {
  const fetchText = async (url) => {
    if (url === SEC) return '<html><body><p>We plan to spend approximately $60 billion on AI-enabled data centers in fiscal 2025.</p></body></html>';
    throw new Error('404');
  };
  const informe = await abrirOriginales({
    claves: [
      { parte: 'titular', texto: 'Microsoft to spend $80bn', tipo: 'hecho', hechos: ['h1'] },
      { parte: 'entradilla', texto: 'A new power deal', tipo: 'hecho', hechos: ['g1'] },
    ],
    ficha: { hechos: [...ficha.hechos, { id: 'g1', cita: 'IPC 2,8 %', fuente_url: 'https://ine.es/x' }] },
    fetchText,
  });
  assert.equal(informe[0].evidencias[0].estado, 'no_encontrada');
  assert.equal(informe[1].evidencias[0].estado, 'confirmada', 'official data read by code is not reopened');
  const p = problemasDeOriginales(informe);
  assert.ok(p.some((x) => x.gravedad === 'grave' && /titular no está en el original/.test(x.regla)));
  assert.ok(!p.some((x) => /entradilla/.test(x.regla)));
});

// --- Distribución: sending stays with Lucas ---------------------------------------------

const config = {
  revisor: 'lucasgilgon',
  distribucion: {
    utm_campaign: 'oficina',
    redes: { envio: 'manual', bluesky: { activo: true, cuentas: { en: { handle: 'acw.bsky.social', secreto: 'BSKY' } } }, telegram: { activo: true, secreto: 'TG', canales: { en: '@acw' } } },
  },
};
const env = { BSKY: 'app-pass', TG: 'bot-token' };
const ARTICLE = '---\ntitle: "Microsoft capex"\ndescription: "Microsoft will spend $80bn."\npubDate: 2026-12-18\n---\n\nBody.';

function fakeGh(body, labels = [LABEL_SOCIAL, LABEL_ENVIAR]) {
  const calls = { comments: [], removed: [] };
  return {
    calls,
    getIssue: async () => ({ number: 7, body, labels: labels.map((name) => ({ name })) }),
    comment: async (n, b) => calls.comments.push(b),
    removeLabel: async (n, l) => calls.removed.push(l),
  };
}

test('the «Para redes» issue carries the texts and says nothing goes out without the label', () => {
  const copy = { x_hilo: ['post'], linkedin: 'in', bluesky: 'Microsoft will spend $80bn.', claude: true };
  const body = socialIssueBody({ slug: 'microsoft-capex', data: { title: 'T', image: '/i.webp' }, copy, manual: true, redes: ['bluesky', 'telegram'], telegram: '<b>T</b>' });
  assert.match(body, /no sale nada hasta que tú lo digas/);
  assert.match(body, new RegExp(LABEL_ENVIAR));
  const edited = body.replace('Microsoft will spend $80bn.', 'Edited by Lucas: Microsoft, $80bn.').replace(/\n/g, '\r\n');
  const r = leerIssueRedes(edited);
  assert.deepEqual([r.slug, r.edicion, r.bluesky, r.telegram], ['microsoft-capex', 'en', 'Edited by Lucas: Microsoft, $80bn.', '<b>T</b>']);
});

test('the label put by anyone but the reviewer sends nothing', async () => {
  const body = socialIssueBody({ slug: 'microsoft-capex', data: { title: 'T' }, copy: { x_hilo: [], linkedin: '', bluesky: 'b' }, redes: ['bluesky'] });
  const gh = fakeGh(body);
  let fetched = 0;
  const state = { eventos: [] };
  await enviarAprobados({ config, gh, state, numero: 7, actor: 'someone-else', env, fetchFn: async () => fetched++, esperar: async () => true, leer: async () => ARTICLE });
  assert.equal(fetched, 0);
  assert.match(gh.calls.comments[0], /No envío nada/);
  assert.deepEqual(gh.calls.removed, [LABEL_ENVIAR]);
});

test('with the reviewer’s label it sends what the issue says now, once per network', async () => {
  const copy = { x_hilo: [], linkedin: '', bluesky: 'Lucas edited this post.' };
  const body = socialIssueBody({ slug: 'microsoft-capex', data: { title: 'T' }, copy, redes: ['bluesky', 'telegram'], telegram: '<b>Lucas</b> edited Telegram' });
  const sent = [];
  const fetchFn = async (url, init) => {
    const b = init?.body ? JSON.parse(init.body) : {};
    if (url.includes('createSession')) return new Response(JSON.stringify({ accessJwt: 'jwt', did: 'did:plc:x' }), { status: 200 });
    if (url.includes('createRecord')) {
      sent.push(['bluesky', b.record.text]);
      return new Response(JSON.stringify({ uri: 'at://did/app.bsky.feed.post/abc' }), { status: 200 });
    }
    if (url.includes('api.telegram.org')) {
      sent.push(['telegram', b.text]);
      return new Response(JSON.stringify({ ok: true, result: { message_id: 5 } }), { status: 200 });
    }
    return new Response('{}', { status: 200 });
  };
  const state = { eventos: [], redes: { esperando: [{ numero: 7, titulo: 'T' }] } };
  const gh = fakeGh(body);
  await enviarAprobados({ config, gh, state, numero: 7, actor: 'lucasgilgon', env, fetchFn, esperar: async () => true, leer: async () => ARTICLE });
  assert.deepEqual(sent, [['bluesky', 'Lucas edited this post.'], ['telegram', '<b>Lucas</b> edited Telegram']]);
  assert.match(gh.calls.comments.at(-1), /Enviado como estaba en el issue/);
  assert.deepEqual(state.redes.esperando, [], 'nothing left waiting');
  // Again: nothing is sent twice.
  await enviarAprobados({ config, gh: fakeGh(body), state, numero: 7, actor: 'lucasgilgon', env, fetchFn, esperar: async () => true, leer: async () => ARTICLE });
  assert.equal(sent.length, 2);
});

// --- Mantenimiento: changed sources ------------------------------------------------------

test('a source that now gives another figure becomes a reviewable proposal with both versions', async () => {
  const expedientes = [
    {
      slug: 'microsoft-capex',
      edicion: 'en',
      titulo: 'Microsoft capex',
      creado: '2026-12-01T00:00:00Z',
      evidencias: [{ id: 'm1', url: SEC, emisor: 'SEC', fecha: '2026-11-30', afirmacion: 'Microsoft will spend $80 billion on AI data centres in fiscal 2025', referencia: 'párrafo 1', pasaje: 'We plan to spend approximately $80 billion on AI-enabled data centers in fiscal 2025.', abierta: '2026-12-01T00:00:00Z' }],
    },
  ];
  const publicados = new Set(['en:microsoft-capex']);
  const now = new Date('2026-12-19T00:00:00Z');
  const same = await revisarFuentes({ expedientes, publicados, now, fetchText: async () => 'We plan to spend approximately $80 billion on AI-enabled data centers in fiscal 2025.' });
  assert.equal(same.cambios.length, 0);
  const reworded = await revisarFuentes({ expedientes, publicados, now, fetchText: async () => 'Microsoft says it will spend about $80 billion on AI data centres in fiscal 2025, it said today in a statement.' });
  assert.equal(reworded.cambios.length, 0, 'same figures, other words: not material');
  const changed = await revisarFuentes({ expedientes, publicados, now, fetchText: async () => 'We now plan to spend approximately $65 billion on AI-enabled data centers in fiscal 2025, Microsoft said.' });
  const [c] = changed.cambios;
  assert.equal(c.antes.fecha, '2026-12-01');
  assert.equal(c.despues.fecha, '2026-12-19');
  assert.deepEqual([c.cifras_antes.includes('80'), c.cifras_despues.includes('65')], [true, true]);
  const body = propuestaDeRevision(c);
  assert.match(body, /### Antes[\s\S]*80 billion[\s\S]*### Ahora[\s\S]*65 billion/);
  assert.match(body, /nada se ha cambiado en la web/);
  const down = await revisarFuentes({ expedientes, publicados, now, fetchText: async () => { throw new Error('503'); } });
  assert.equal(down.sinAbrir.length, 1);
  const unpublished = await revisarFuentes({ expedientes, publicados: new Set(), now, fetchText: async () => '' });
  assert.equal(unpublished.revisadas, 0, 'a piece that never went live is not followed');
});

// --- Planificación: the weekly flagship -----------------------------------------------------

test('one flagship a week, only on strong evidence and with budget left', () => {
  const cfg = { planificacion: { insignia_semanal: true }, gasto: { tope_mensual_usd: 20 } };
  const now = new Date('2026-12-19T00:00:00Z');
  assert.equal(insigniaPermitida({}, cfg, { now, spent: 5 }), true);
  assert.equal(insigniaPermitida({ insignias: ['2026-12-15T00:00:00Z'] }, cfg, { now, spent: 5 }), false);
  assert.equal(insigniaPermitida({}, cfg, { now, spent: 15 }), false);
  assert.equal(insigniaPermitida({}, { ...cfg, planificacion: {} }, { now, spent: 0 }), false);
  const plan = {
    decision: 'write', motivo_es: '', clave: 'k1', edicion: 'en', tipo: 'news', categoria: 'finance-markets', titulo_provisional: 't', afirmacion_central: '',
    puntuacion: { encaje: 5, novedad: 4, valor: 4, evidencia: 5, seguimiento: 4 }, seguimiento: 'nueva', que_cambia: '', proximo_dato: '', proximo_dato_fecha: '',
    angulo: '', por_que_ahora: '', tickers: [], tracker: '', grafico: '', fuentes_primarias: [], preguntas: [], enlaces_internos: [], descartadas: [], pisa_a: '', insignia: true,
  };
  const args = { candidatos: [{ clave: 'k1', url: 'https://sec.gov/a' }], articles: [], trackerSlugs: [], tema: '', umbral: 13 };
  assert.equal(validatePlan(plan, { ...args, insignia: true }).insignia, true);
  assert.equal(validatePlan(plan, { ...args, insignia: false }).insignia, false, 'not allowed this week');
  assert.equal(validatePlan({ ...plan, puntuacion: { ...plan.puntuacion, evidencia: 3 } }, { ...args, insignia: true }).insignia, false, 'weak evidence');
});

// --- Editor de guardia ------------------------------------------------------------------

test('the board lists posts waiting for the label, changed sources and follow-ups due', () => {
  const now = new Date('2026-12-19T00:00:00Z');
  const g = guardia(
    {
      redes: { esperando: [{ numero: 9, titulo: 'Piece', url: 'u9' }] },
      revisiones: [{ numero: 10, titulo: 'Old piece', url: 'u10', t: '2026-12-18T00:00:00Z' }],
      mantenimiento: { seguimientos_vencidos: [{ tema: 'Fed', proximo_dato: 'FOMC', fecha: '2026-12-17' }] },
    },
    { pendientes: [], now },
  );
  assert.deepEqual(g.map((x) => x.tipo), ['redes', 'fuente', 'seguimiento']);
});
