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
