import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ARTICLES_DIR, ARTICULOS_DIR, destinoDe, redirecciones } from '../../scripts/oficina/lib/contenido.mjs';
import { parseCambios, pedidoDe, socialIssueBody } from '../../scripts/oficina/distribucion.mjs';
import { sincronizarHistorias } from '../../scripts/oficina/lib/historias.mjs';

const dir = (ed) => (ed === 'es' ? ARTICULOS_DIR : ARTICLES_DIR);

test('every old address redirects to an article that exists, and no article sits on an old address', async () => {
  const lista = redirecciones();
  assert.ok(lista.length >= 7);
  const vistas = new Set();
  for (const r of lista) {
    assert.match(r.de, /^[a-z0-9-]+$/);
    assert.match(r.a, /^[a-z0-9-]+$/);
    assert.ok(['en', 'es'].includes(r.edicion), r.de);
    assert.ok(!vistas.has(`${r.edicion}:${r.de}`), `${r.de} repetida`);
    vistas.add(`${r.edicion}:${r.de}`);
    assert.ok(!existsSync(join(dir(r.edicion), `${r.de}.md`)), `${r.de} sigue existiendo`);
    // A redirect lands on a live article in one hop's worth of following.
    const final = destinoDe(r.de, r.edicion);
    assert.ok(existsSync(join(dir(r.edicion), `${final}.md`)), `${r.de} -> ${final} no existe`);
    assert.ok(r.a.split('-').length <= 6, `${r.a} no es corta`);
  }
  const conf = await readFile(new URL('../../next.config.ts', import.meta.url), 'utf8');
  assert.ok(conf.includes('content/redirecciones.json') && conf.includes('...movidas.map'), 'next.config.ts redirige la lista');
});

test('no article links to an old address', async () => {
  const { readdir } = await import('node:fs/promises');
  const viejas = redirecciones().map((r) => `${r.edicion === 'es' ? '/es' : ''}/${r.de}/`);
  for (const d of [ARTICLES_DIR, ARTICULOS_DIR]) {
    for (const f of await readdir(d)) {
      const t = await readFile(join(d, f), 'utf8');
      for (const v of viejas) assert.ok(!t.includes(v), `${f} enlaza ${v}`);
    }
  }
});

test('destinoDe follows a move, and only in its edition', () => {
  const lista = [
    { edicion: 'en', de: 'a-very-long-old-headline', a: 'short-one' },
    { edicion: 'en', de: 'short-one', a: 'shorter' },
  ];
  assert.equal(destinoDe('a-very-long-old-headline', 'en', lista), 'shorter');
  assert.equal(destinoDe('a-very-long-old-headline', 'es', lista), null);
  assert.equal(destinoDe('never-moved', 'en', lista), null);
  assert.equal(destinoDe('el-real-decreto-ley-46-2026-sube-las-pensiones-un-3-5-en-2027-y-queda-pendiente', 'es'), 'subida-pensiones-2027');
});

test('Distribución sees a renamed article as moved, not as a new one', () => {
  const cambios = parseCambios(
    [
      'R087\tcontent/es/el-real-decreto-ley-46-2026-sube-las-pensiones-un-3-5-en-2027-y-queda-pendiente.md\tcontent/es/subida-pensiones-2027.md',
      'M\tcontent/articles/best-oil-stocks.md',
      'A\tcontent/articles/nueva.md',
      'D\tcontent/articles/vieja.md',
      'M\tcontent/articles/notas.txt',
    ].join('\n'),
  );
  assert.deepEqual(
    cambios.map((c) => [c.status, c.slug, c.edicion]),
    [
      ['R', 'subida-pensiones-2027', 'es'],
      ['M', 'best-oil-stocks', 'en'],
      ['A', 'nueva', 'en'],
    ],
  );
  assert.equal(cambios[0].desde.slug, 'el-real-decreto-ley-46-2026-sube-las-pensiones-un-3-5-en-2027-y-queda-pendiente');
});

test('a «Para redes» issue written before the move sends the new address', () => {
  const viejo = 'el-real-decreto-ley-46-2026-sube-las-pensiones-un-3-5-en-2027-y-queda-pendiente';
  const body = socialIssueBody({
    slug: viejo,
    edicion: 'es',
    data: { title: 'Pensiones', description: 'Suben un 3,5 %.' },
    copy: { bluesky: 'Las pensiones suben.', x_hilo: ['Las pensiones suben.'], linkedin: 'Las pensiones suben.' },
    redes: ['bluesky', 'telegram'],
    telegram: `Las pensiones suben. https://aicapitalwire.com/es/${viejo}/?utm_source=telegram`,
  });
  const p = pedidoDe(body);
  assert.equal(p.slug, 'subida-pensiones-2027');
  assert.equal(p.edicion, 'es');
  assert.ok(!p.telegram.includes(viejo));
  assert.ok(p.telegram.includes('https://aicapitalwire.com/es/subida-pensiones-2027/?utm_source=telegram'));
});

test('a story on the board follows its article to the new address', () => {
  const state = {
    historias: [
      { estado: 'publicada', slug: 'viejo-largo', edicion: 'es', articulo: 'https://aicapitalwire.com/es/viejo-largo/' },
      { estado: 'lista', slug: 'otra', edicion: 'en' },
    ],
  };
  sincronizarHistorias(state, {
    pendientes: [{ number: 9, head: { ref: 'oficina/otra' } }],
    url: (s, e) => `https://aicapitalwire.com${e === 'es' ? '/es' : ''}/${s}/`,
    movida: (s, e) => (s === 'viejo-largo' && e === 'es' ? 'corto' : null),
  });
  assert.equal(state.historias[0].slug, 'corto');
  assert.equal(state.historias[0].articulo, 'https://aicapitalwire.com/es/corto/');
  assert.equal(state.historias[1].estado, 'lista');
});
