/**
 * The AI-infrastructure tracker: what code decides before a datum reaches
 * the page, the article card and ACW Terminal. A value needs the issuer's
 * document and passage, a change keeps what it replaced with both sources,
 * the document is reopened before the PR, and a reader never sees a value
 * without a source or a synthetic project outside development.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createJiti } from 'jiti';
import {
  aplicarPropuestas,
  cambiarDato,
  confirmarPropuestas,
  lineasDeCambios,
  megavatios,
  placeInfra,
  proyectoVacio,
  revisarPropuestas,
  validarInfra,
} from '../../scripts/oficina/lib/infra.mjs';
import { validarAnalisis } from '../../scripts/oficina/analisis.mjs';
import { huellaEditorial } from '../../scripts/oficina/lib/evidencia.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const jiti = createJiti(import.meta.url, { alias: { '@': `${ROOT}src` }, moduleCache: false });

const now = new Date('2026-12-19T09:00:00Z');
const PR_MARZO = 'https://news.example-issuer.com/2026-03-02-campus';
const SEC_8K = 'https://www.sec.gov/Archives/edgar/data/1/000000/ex99-1.htm';
const fuente = (url, fecha, pasaje) => ({ url, emisor: 'Issuer Inc.', fecha, pasaje, consultado: '2026-12-19' });

const ficha = {
  hechos: [
    { id: 'h1', afirmacion: 'The campus will reach 1.2 GW.', cifra: '1.2 GW', cita: 'the Abilene campus will reach approximately 1.2 GW of capacity', fuente_url: SEC_8K, fuente_nombre: 'Issuer Inc. (8-K)', fecha_dato: '2026-09-15', primaria: true },
    { id: 'h2', afirmacion: 'Issuer committed $15 billion.', cifra: '$15 billion', cita: 'a commitment of $15 billion to the first phase', fuente_url: SEC_8K, fecha_dato: '2026-09-15', primaria: true },
    { id: 'h3', afirmacion: 'A tracker says 2 GW.', cifra: '2 GW', cita: 'tracker estimates 2 GW for the site overall', fuente_url: 'https://datacenter-tracker.example/abilene', fecha_dato: '2026-09-20', primaria: false },
    { id: 'h4', afirmacion: 'A post says 3 GW.', cifra: '3 GW', cita: 'they told me the site will be 3 GW in total', fuente_url: 'https://x.com/someone/status/1', fecha_dato: '2026-09-21', primaria: true },
    { id: 'h5', afirmacion: 'Construction has started.', cifra: '', cita: 'construction of the first buildings is under way at the site', fuente_url: SEC_8K, fecha_dato: '2026-09-15', primaria: true },
  ],
  calculos: [],
};

function proyectoConFecha() {
  const p = proyectoVacio('campus-abilene', 'Abilene campus');
  p.operacion_prevista = { valor: '2027-06', fuente: fuente(PR_MARZO, '2026-03-02', 'the campus is expected to enter service in June 2027') };
  p.potencia_mw = { valor: 800, fuente: fuente(PR_MARZO, '2026-03-02', 'the first phase will have 800 MW of capacity') };
  return p;
}

test('a date change keeps the previous value and both documents', () => {
  const p = proyectoConFecha();
  const nueva = fuente(SEC_8K, '2026-09-15', 'entry into service is now expected in December 2027');
  const r = cambiarDato(p, 'operacion_prevista', { valor: '2027-12', fuente: nueva }, { now });
  assert.equal(r.cambiado, true);
  assert.equal(p.operacion_prevista.valor, '2027-12');
  assert.equal(p.operacion_prevista.fuente.url, SEC_8K);
  assert.deepEqual(p.operacion_prevista.historial, [
    { valor: '2027-06', fuente: fuente(PR_MARZO, '2026-03-02', 'the campus is expected to enter service in June 2027'), hasta: '2026-09-15' },
  ]);
  // The PR shows before and after, each with its document.
  const [linea] = lineasDeCambios([{ proyecto: p.id, nombre: p.nombre, campo: 'operacion_prevista', antes: r.antes, despues: r.despues }]);
  assert.match(linea, /2027-06/);
  assert.match(linea, /2027-12/);
  assert.ok(linea.includes(PR_MARZO) && linea.includes(SEC_8K), linea);
  // The same value from a newer document confirms it: no new history entry.
  const otra = fuente('https://news.example-issuer.com/2026-10-01', '2026-10-01', 'service entry remains planned for December 2027');
  const r2 = cambiarDato(p, 'operacion_prevista', { valor: '2027-12', fuente: otra }, { now });
  assert.equal(r2.cambiado, false);
  assert.equal(p.operacion_prevista.historial.length, 1);
  assert.equal(p.operacion_prevista.fuente.url, otra.url);
  // And the result still passes the tracker's rules, history included.
  assert.deepEqual(validarInfra({ proyectos: [p] }).graves, []);
});

test('the tracker refuses a value without a source, a post as a source and a synthetic project in the real file', () => {
  const p = proyectoConFecha();
  p.financiacion = { valor: 'Project debt', fuente: null };
  p.inversion = { valor: 15e9, moneda: 'USD', tipo: 'compromiso', fuente: fuente('https://x.com/a/status/2', '2026-09-15', 'a commitment of $15 billion to the first phase') };
  p.relacionadas = [{ entidad: 'nvidia', nombre: 'NVIDIA', rol: 'suministra_chips', estado: 'contrato_firmado', fecha: '2026-09-15', fuente: null }];
  const { graves } = validarInfra({ proyectos: [p, { ...proyectoVacio('demo', 'Demo'), sintetico: true }] });
  assert.ok(graves.some((g) => /financiacion: tiene valor y no tiene fuente/.test(g)), graves.join('\n'));
  assert.ok(graves.some((g) => /un post no es fuente/.test(g)), graves.join('\n'));
  assert.ok(graves.some((g) => /necesita fuente/.test(g)), graves.join('\n'));
  assert.ok(graves.some((g) => /sintético no puede estar en el fichero real/.test(g)), graves.join('\n'));
  // An inference needs no source, and says it is one.
  p.financiacion = { valor: null, fuente: null };
  p.inversion = { valor: null, fuente: null };
  p.relacionadas = [{ entidad: 'nvidia', nombre: 'NVIDIA', rol: 'suministra_chips', estado: 'inferencia', fecha: null, fuente: null }];
  assert.deepEqual(validarInfra({ proyectos: [p] }).graves, []);
});

test('the shipped files keep the rules: the real tracker is clean and the fixture is synthetic only', async () => {
  const real = JSON.parse(await readFile(`${ROOT}content/infra/proyectos.json`, 'utf8'));
  const fixture = JSON.parse(await readFile(`${ROOT}content/infra/fixtures/proyectos.sinteticos.json`, 'utf8'));
  const { entidades } = JSON.parse(await readFile(`${ROOT}content/infra/entidades.json`, 'utf8'));
  assert.deepEqual(validarInfra(real, { entidades }).graves, []);
  assert.deepEqual(validarInfra(fixture, { entidades, sintetico: true }), { graves: [], avisos: [] });
  assert.ok(fixture.proyectos.every((p) => p.sintetico === true));
  assert.ok(validarInfra(fixture, { entidades }).graves.length >= fixture.proyectos.length, 'the fixture can never pass as real data');
});

test('a proposal must be in the fact’s own words, from the issuer’s document', () => {
  const propuestas = [
    { proyecto: '', nombre: 'Abilene campus', campo: 'potencia_mw', valor: '1.2 GW', hecho: 'h1' },
    { proyecto: '', nombre: 'Abilene campus', campo: 'inversion', valor: '$15 billion', tipo: 'compromiso', hecho: 'h2' },
    { proyecto: '', nombre: 'Abilene campus', campo: 'estado', valor: 'under construction', hecho: 'h5' },
    { proyecto: '', nombre: 'Abilene campus', campo: 'potencia_mw', valor: '1.5 GW', hecho: 'h1' },
    { proyecto: '', nombre: 'Abilene campus', campo: 'potencia_mw', valor: '2 GW', hecho: 'h3' },
    { proyecto: '', nombre: 'Abilene campus', campo: 'potencia_mw', valor: '3 GW', hecho: 'h4' },
    { proyecto: '', nombre: 'Abilene campus', campo: 'potencia_mw', valor: '1.2 GW', hecho: 'h9' },
  ];
  const { validas, descartadas } = revisarPropuestas(propuestas, { ficha, now });
  assert.deepEqual(
    validas.map((v) => [v.proyecto, v.campo, v.valor, v.extra]),
    [
      ['abilene-campus', 'potencia_mw', 1200, {}],
      ['abilene-campus', 'inversion', 15e9, { moneda: 'USD', tipo: 'compromiso' }],
      ['abilene-campus', 'estado', 'en_construccion', {}],
    ],
  );
  assert.equal(validas[0].fuente.url, SEC_8K);
  assert.equal(validas[0].fuente.emisor, 'Issuer Inc. (8-K)');
  assert.deepEqual(
    descartadas.map((d) => d.motivo),
    ['«1.5 GW» no es la potencia que da el hecho', 'la fuente no es el documento del emisor', 'la fuente no es el documento del emisor', 'el hecho no está en la ficha'],
  );
  assert.equal(megavatios('1,200 MW'), 1200);
  assert.equal(megavatios('0,8 GW'), 800);
});

test('the analysis desk’s tracker proposals go through the same check', () => {
  const json = {
    impacto: [],
    importes: [],
    relaciones: [],
    infra: [
      { proyecto: '', nombre: 'Abilene campus', campo: 'potencia_mw', valor: '1.2 GW', pais: '', tipo: '', hecho: 'h1' },
      { proyecto: '', nombre: 'Abilene campus', campo: 'potencia_mw', valor: '2 GW', pais: '', tipo: '', hecho: 'h3' },
    ],
  };
  const out = validarAnalisis(json, { ficha, entidades: [], proyectos: [], now });
  assert.equal(out.infra.length, 1);
  assert.equal(out.infra[0].valor, 1200);
  assert.ok(out.avisos.some((a) => /no es el documento del emisor/.test(a)), out.avisos.join('\n'));
});

test('a datum goes in only if its passage is still in the reopened document', async () => {
  const { validas } = revisarPropuestas(
    [
      { proyecto: '', nombre: 'Abilene campus', campo: 'potencia_mw', valor: '1.2 GW', hecho: 'h1' },
      { proyecto: '', nombre: 'Abilene campus', campo: 'inversion', valor: '$15 billion', tipo: 'compromiso', hecho: 'h2' },
    ],
    { ficha, now },
  );
  const opened = [];
  const fetchText = async (url) => {
    opened.push(url);
    // The 8-K now states the capacity but no longer the commitment.
    return '<html><body><p>Item 7.01. As announced, the Abilene campus will reach approximately 1.2 GW of capacity.</p></body></html>';
  };
  const { confirmadas, fuera } = await confirmarPropuestas(validas, { fetchText, now });
  assert.deepEqual(confirmadas.map((c) => c.campo), ['potencia_mw']);
  assert.deepEqual(fuera.map((f) => [f.propuesta.campo, f.motivo]), [['inversion', 'el pasaje no está en el documento']]);
  assert.deepEqual(opened, [SEC_8K], 'one document, opened once');
  const caido = await confirmarPropuestas(validas.slice(0, 1), { fetchText: async () => { throw new Error('HTTP 503'); }, now });
  assert.deepEqual(caido.confirmadas, []);
  assert.match(caido.fuera[0].motivo, /no abre \(HTTP 503\)/);
});

test('confirmed data become a reviewable change: new project, history and the article that reported it', () => {
  const infra = { version: 1, actualizado: '', proyectos: [proyectoConFecha()] };
  const before = structuredClone(infra);
  const confirmadas = [
    { proyecto: 'campus-abilene', nuevo: false, nombre: 'Abilene campus', campo: 'potencia_mw', valor: 1200, extra: {}, fuente: fuente(SEC_8K, '2026-09-15', 'the Abilene campus will reach approximately 1.2 GW of capacity') },
    { proyecto: 'nodo-nuevo', nuevo: true, nombre: 'Nodo nuevo', campo: 'estado', valor: 'anunciado', extra: {}, fuente: fuente(SEC_8K, '2026-09-15', 'the company announced a second site in the region') },
  ];
  const { infra: out, cambios } = aplicarPropuestas(infra, confirmadas, { now, slug: 'es/campus-abilene-amplia' });
  assert.deepEqual(infra, before, 'the input is not modified');
  assert.equal(out.actualizado, '2026-12-19');
  const p = out.proyectos.find((x) => x.id === 'campus-abilene');
  assert.equal(p.potencia_mw.valor, 1200);
  assert.equal(p.potencia_mw.historial[0].valor, 800);
  assert.deepEqual(p.articulos, ['es/campus-abilene-amplia']);
  assert.deepEqual(cambios.map((c) => c.campo), ['potencia_mw', '(nuevo proyecto)', 'estado']);
  const nuevo = out.proyectos.find((x) => x.id === 'nodo-nuevo');
  assert.equal(nuevo.operador.valor, null, 'what no document states stays unknown');
  assert.deepEqual(validarInfra(out).graves, []);
  const lineas = lineasDeCambios(cambios).join('\n');
  assert.match(lineas, /800 MW.*→ \*\*1\.?200 MW\*\*/);
  assert.match(lineas, /Nodo nuevo\*\*: proyecto nuevo/);
});

test('the article carries the project card after the visual, and a blocked piece takes it out', () => {
  const body = 'Lede.\n\n[visual:pieza]\n\nMore.\n\n## Sources\n\n- one';
  const con = placeInfra(body, 'campus-abilene');
  assert.equal(con, 'Lede.\n\n[visual:pieza]\n\n[infra:campus-abilene]\n\nMore.\n\n## Sources\n\n- one');
  assert.equal(placeInfra('Lede.\n\n## Fuentes\n\n- una', 'x'), 'Lede.\n\n[infra:x]\n\n## Fuentes\n\n- una');
  assert.equal(placeInfra(con, null), body);
  // The card is not editorial text: adding it does not invalidate the approval.
  assert.equal(huellaEditorial({ titulo: 't', descripcion: 'd', cuerpo: con }), huellaEditorial({ titulo: 't', descripcion: 'd', cuerpo: body }));
});

test('the site never shows a value without its document, nor a synthetic project outside development', async () => {
  const env = { ...process.env };
  try {
    process.env.ACW_INFRA_SINTETICO = '1';
    process.env.NODE_ENV = 'production';
    const prod = await jiti.import(`${ROOT}src/lib/infra.ts`);
    const enProd = await prod.getInfra();
    assert.equal(enProd.sintetico, false, 'a production build never reads the fixture');
    assert.ok(enProd.proyectos.every((p) => !p.sintetico));

    process.env.NODE_ENV = 'development';
    const dev = await jiti.import(`${ROOT}src/lib/infra.ts`);
    const enDev = await dev.getInfra();
    assert.equal(enDev.sintetico, true);
    assert.ok(enDev.proyectos.length > 0 && enDev.proyectos.every((p) => p.sintetico === true));
    // A value whose source is missing reads unknown; a sourced relation stays, an unsourced one only as an inference.
    const p = proyectoConFecha();
    p.financiacion = { valor: 'Project debt', fuente: null };
    p.relacionadas = [
      { entidad: 'nvidia', nombre: 'NVIDIA', rol: 'suministra_chips', estado: 'contrato_firmado', fecha: null, fuente: null },
      { entidad: 'vistra', nombre: 'Vistra', rol: 'suministra_energia', estado: 'inferencia', fecha: null, fuente: null },
    ];
    const leido = dev.sinFuenteDesconocido(p);
    assert.equal(leido.financiacion.valor, null);
    assert.equal(leido.operacion_prevista.valor, '2027-06');
    assert.deepEqual(leido.relacionadas.map((r) => r.entidad), ['vistra']);
    const json = await dev.infraJson();
    assert.equal(json.sintetico, true, 'Terminal is told the data is synthetic');
    assert.ok(json.entidades.every((e) => json.proyectos.some((p) => dev.empresasDe(p, json.entidades).includes(e.id))));
  } finally {
    process.env = env;
  }
});

test('the article card says unknown, links only real documents and drops unknown ids', async () => {
  const { embedInfra } = await jiti.import(`${ROOT}src/lib/embed-infra.ts`);
  const p = proyectoConFecha();
  p.relacionadas = [{ entidad: 'nvidia', nombre: 'NVIDIA', rol: 'suministra_chips', estado: 'inferencia', fecha: null, fuente: null }];
  p.operador = { valor: 'Evil', fuente: { ...fuente('javascript:alert(1)', '2026-01-01', 'x'.repeat(30)) } };
  const html = embedInfra('<p>Intro</p>\n<p>[infra:campus-abilene]</p>\n<p>[infra:nope]</p>', new Map([[p.id, p]]), [{ id: 'nvidia', nombre: 'NVIDIA', ticker: 'NVDA', cik: null, tipo: 'chips', pais: 'US' }], 'es');
  assert.match(html, /<figure class="infra-embed">/);
  assert.match(html, /Desconocido/);
  assert.match(html, /inferencia nuestra/);
  assert.match(html, /En servicio previsto<\/dt><dd>jun 2027/);
  assert.ok(!html.includes('javascript:'), 'a non-http link is never written');
  assert.ok(!html.includes('[infra:nope]'), 'an unknown id leaves nothing behind');
  assert.match(html, /href="\/es\/infraestructura-ia\/#infra-campus-abilene"/);
});

test('the seed list lets in only what its documents say: passage, figure, «more than» and date', async () => {
  const { sembrar } = await import('../../scripts/oficina/infra-semilla.mjs');
  const DOC = 'https://news.example-issuer.com/2026-07-campus';
  const OLD = 'https://news.example-issuer.com/2024-12-campus';
  const textos = {
    [OLD]: 'Issuer will build a massive $10 billion data center campus in the parish, with construction through 2030.',
    [DOC]: 'Issuer is expanding the campus to 5GW of compute capacity. The expansion is an investment of more than $50 billion in the region. Capacity comes online in 2028.',
  };
  const abiertos = [];
  const abrirDoc = async (url) => {
    abiertos.push(url);
    return textos[url] ? { ok: true, url, texto: textos[url] } : { ok: false, url, texto: '', error: '404 Not Found' };
  };
  const f = (url, fecha, pasaje) => ({ url, emisor: 'Issuer Inc.', fecha, pasaje });
  const lista = {
    proyectos: [{
      id: 'campus-parish',
      nombre: 'Issuer campus',
      datos: [
        { campo: 'inversion', valor: 50e9, moneda: 'USD', tipo: 'anuncio', minimo: true, nota: 'en la región', nota_en: 'in the region', fuente: f(DOC, '2026-07-13', 'The expansion is an investment of more than $50 billion in the region.') },
        { campo: 'inversion', valor: 10e9, moneda: 'USD', tipo: 'anuncio', fuente: f(OLD, '2024-12-04', 'Issuer will build a massive $10 billion data center campus in the parish') },
        { campo: 'potencia_mw', valor: 5000, minimo: true, fuente: f(DOC, '2026-07-13', 'Issuer is expanding the campus to 5GW of compute capacity.') },
        { campo: 'potencia_mw', valor: 6000, fuente: f(DOC, '2026-07-13', 'Issuer is expanding the campus to 5GW of compute capacity.') },
        { campo: 'operacion_prevista', valor: '2029', fuente: f(DOC, '2026-07-13', 'Capacity comes online in 2028 for the expanded campus at the parish site.') },
        { campo: 'operacion_prevista', valor: '2028', fuente: f(DOC, '2026-07-13', 'Capacity comes online in 2028.') },
        { campo: 'financiacion', valor: 'Project bonds', fuente: f(DOC, '2026-07-13', 'The campus is financed with project bonds placed with insurers.') },
        { campo: 'estado', valor: 'en_construccion', fuente: f('https://x.com/someone/status/1', '2026-07-14', 'they are building the campus right now, huge site') },
        { campo: 'fecha_anuncio', valor: '2024-12-04', fuente: f('https://news.example-issuer.com/gone', '2024-12-04', 'Issuer announced the parish campus on December 4, 2024.') },
      ],
      relacionadas: [{ nombre: 'Lender', rol: 'financia', estado: 'contrato_firmado', fuente: f(DOC, '2026-07-13', 'Lender signed the construction loan for the campus.') }],
    }],
  };
  const r = await sembrar({ version: 1, actualizado: '', proyectos: [] }, lista, { abrirDoc, now });
  const p = r.infra.proyectos[0];
  // Oldest first: the 2024 figure is the history, the 2026 one the value, each with its document.
  assert.equal(p.inversion.valor, 50e9);
  assert.equal(p.inversion.minimo, true);
  assert.deepEqual(p.inversion.historial.map((h) => [h.valor, h.fuente.url, h.hasta, h.minimo ?? false, h.nota ?? null]), [[10e9, OLD, '2026-07-13', false, null]]);
  assert.equal(p.operacion_prevista.valor, '2028');
  assert.equal(p.potencia_mw.valor, null, 'a power the passage does not give, or «more than» the passage does not say, stays unknown');
  assert.equal(p.financiacion.valor, null, 'a passage that is not in the document stays out');
  assert.equal(p.estado.valor, null, 'a post is never the source');
  assert.equal(p.fecha_anuncio.valor, null, 'a document that does not open stays out');
  assert.deepEqual(p.relacionadas, []);
  const motivos = r.fuera.map((x) => x.motivo).join(' | ');
  assert.match(motivos, /el dato dice «más de» y el pasaje no/);
  assert.match(motivos, /6000 MW no es una potencia que dé el pasaje/);
  assert.match(motivos, /el año 2029 no está en el pasaje/);
  assert.match(motivos, /el pasaje no está en el documento/);
  assert.match(motivos, /no es un documento del emisor/);
  assert.match(motivos, /no abre \(404/);
  assert.equal(new Set(abiertos).size, abiertos.length, 'each document is opened once');
  assert.deepEqual(r.graves, []);
});

test('a value’s qualifiers travel with it: «more than», the scope note in each edition, and the history reads its own', async () => {
  const { valorDe, valorHistorial } = await jiti.import(`${ROOT}src/components/infra/formato.ts`);
  const p = proyectoVacio('campus-x', 'Campus X');
  p.ubicacion = { valor: 'Condado de St. Joseph, Indiana', valor_en: 'St. Joseph County, Indiana', pais: 'US', fuente: fuente(PR_MARZO, '2024-04-25', 'AWS will build new data centers in St. Joseph County.') };
  cambiarDato(p, 'inversion', { valor: 1.5e9, fuente: fuente(PR_MARZO, '2025-10-15', 'an investment of more than $1.5 billion in the first phase'), extra: { moneda: 'USD', tipo: 'anuncio', minimo: true, nota: 'la fase inicial', nota_en: 'initial phase' } }, { now });
  cambiarDato(p, 'inversion', { valor: 10e9, fuente: fuente(SEC_8K, '2026-03-26', 'increasing our initial investment to more than $10 billion'), extra: { moneda: 'USD', tipo: 'anuncio', minimo: true } }, { now });
  assert.equal(p.inversion.nota, undefined, 'the old scope note does not stick to the new value');
  assert.equal(valorDe('inversion', p.inversion, p, [], 'en'), 'more than $10bn · announced');
  assert.equal(valorDe('inversion', p.inversion, p, [], 'es'), 'más de 10.000 M$ · anunciada');
  const h = p.inversion.historial[0];
  assert.equal(valorHistorial('inversion', p.inversion, h, p, [], 'en'), 'more than $1.5bn · announced (initial phase)');
  assert.equal(valorHistorial('inversion', p.inversion, h, p, [], 'es'), 'más de 1500 M$ · anunciada (la fase inicial)');
  assert.equal(valorDe('ubicacion', p.ubicacion, p, [], 'en'), 'St. Joseph County, Indiana, United States');
  assert.equal(valorDe('ubicacion', p.ubicacion, p, [], 'es'), 'Condado de St. Joseph, Indiana, Estados Unidos');
  p.estado = { valor: 'operativo', fuente: fuente(SEC_8K, '2025-10-29', 'Project Rainier is now fully operational.'), nota: 'Project Rainier en conjunto' };
  assert.equal(valorDe('estado', p.estado, p, [], 'en'), 'Operating', 'a Spanish note never reaches the English page');
  assert.deepEqual(validarInfra({ proyectos: [{ ...p, inversion: { ...p.inversion, minimo: 'yes' } }] }).graves.filter((g) => /minimo/.test(g)).length, 1);
});
