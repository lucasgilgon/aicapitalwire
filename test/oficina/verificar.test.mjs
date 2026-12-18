import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkDraft, graves, stripSources } from '../../scripts/oficina/lib/verificar.mjs';
import { problemsFromVerifier } from '../../scripts/oficina/verificacion.mjs';

const SOURCE = 'https://www.sec.gov/Archives/edgar/data/1045810/000104581026000001/ex99.htm';

const good = `<div class="takeaways"><p class="takeaways-label">Key Takeaways</p><ul><li>Nvidia reported revenue of $68.1 billion, up 73%.</li></ul></div>

## Why It Matters

Nvidia said in its [8-K](${SOURCE}) that revenue reached **$68.1 billion**, a 73% increase. See our [Nvidia vs AMD comparison](/nvidia-vs-amd/) and our [AI ETF guide](/best-ai-etfs/).

[chart:hyperscaler-capex]

## Bull Case vs. Bear Case

<div class="bullbear"><div class="bull"><p class="bb-head">Bull Case</p><ul><li><strong>Demand:</strong> growth.</li></ul></div><div class="bear"><p class="bb-head">Bear Case</p><ul><li><strong>Margins:</strong> pressure.</li></ul></div></div>

| Company / Ticker | Net impact | Why |
| --- | --- | --- |
| **NVDA** (Nvidia) | Positive | Revenue |

## Frequently Asked Questions

<div class="faq"><dl class="faq"><dt>What happened?</dt><dd>Revenue rose.</dd></dl></div>

<div class="sources"><p class="sources-head">Sources</p><div class="sources-body"><ul><li><a href="${SOURCE}" rel="nofollow noopener" target="_blank">Nvidia 8-K, exhibit 99.1, 2026</a> · Primary</li></ul></div></div>
`;

const base = {
  title: 'Nvidia Revenue Rises 73% on Data Centre Demand',
  description: 'Nvidia reported revenue of $68.1 billion, up 73% from a year earlier, as data centre demand kept growing.',
  kind: 'news',
  evidence: ['Revenue was $68.1 billion, up 73% year over year.'],
  allowedUrls: new Set([SOURCE]),
  internalPaths: new Set(['/nvidia-vs-amd/', '/best-ai-etfs/']),
  trackerSlugs: new Set(['hyperscaler-capex']),
};

test('a clean draft has no grave problems', () => {
  const problems = checkDraft({ ...base, body: good });
  assert.deepEqual(graves(problems), []);
});

test('missing house blocks are grave', () => {
  const body = good.replace(/<div class="bullbear">.*\n/, '').replace(/<div class="takeaways">.*<\/div>\n/, '');
  const rules = graves(checkDraft({ ...base, body })).map((p) => p.regla);
  assert.ok(rules.includes('caso en contra'));
  assert.ok(rules.includes('formato'));
});

test('a link the research never retrieved is grave', () => {
  const body = good.replace('our [AI ETF guide](/best-ai-etfs/)', 'a [report](https://example.com/made-up)');
  const p = graves(checkDraft({ ...base, body }));
  assert.ok(p.some((x) => x.regla === 'enlace inventado' && x.detalle.includes('example.com')));
});

test('an internal link to a page that does not exist is grave', () => {
  const body = good.replace('/best-ai-etfs/', '/no-such-article/');
  assert.ok(graves(checkDraft({ ...base, body })).some((x) => x.regla === 'enlace interno'));
});

test('a figure not in the fact sheet is flagged', () => {
  const body = good.replace('a 73% increase', 'a 73% increase and a $4.2 billion buyback');
  const p = checkDraft({ ...base, body });
  assert.ok(p.some((x) => x.regla === 'cifra sin fuente' && x.detalle.includes('4.2')));
});

test('figures in the sources block are not claims', () => {
  assert.ok(!stripSources(good).includes('class="sources"'));
});

test('advice and BUY/SELL verdicts are grave', () => {
  for (const bad of ['You should buy the stock before earnings.', '| **NVDA** | BUY | cheap |', 'This is a risk-free trade.']) {
    const body = good.replace('## Why It Matters', `## Why It Matters\n\n${bad}`);
    assert.ok(graves(checkDraft({ ...base, body })).some((x) => x.regla === 'tono'), bad);
  }
});

test('unknown chart markers are grave', () => {
  const body = good.replace('[chart:hyperscaler-capex]', '[chart:made-up-series]');
  assert.ok(graves(checkDraft({ ...base, body })).some((x) => x.regla === 'gráfico'));
});

test('data notes need no bull/bear block but every figure is grave', () => {
  const body = good
    .replace(/<div class="bullbear">.*\n/, '')
    .replace('a 73% increase', 'a 73% increase, the fastest in 12 quarters at 91.5%');
  const p = checkDraft({ ...base, kind: 'nota-de-datos', body });
  assert.ok(!p.some((x) => x.regla === 'caso en contra'));
  assert.ok(graves(p).some((x) => x.regla === 'cifra sin fuente'));
});

test('the verifier answer maps to problems', () => {
  const p = problemsFromVerifier(
    {
      afirmaciones: [
        { texto: 'Revenue rose 73%', estado: 'supported', hechos: ['f1'], nota: '' },
        { texto: 'Margins will expand', estado: 'unsupported', hechos: [], nota: 'no en la ficha' },
        { texto: 'Our read: demand holds', estado: 'labelled_analysis', hechos: [], nota: '' },
      ],
      equilibrio: { tiene_caso_en_contra: false, nota: 'el caso bajista es una línea' },
      consejo_personal: { hay: true, nota: 'dice «compra»' },
      veredicto: 'fix',
      correcciones: ['Quitar la frase sobre márgenes'],
    },
    'news',
  );
  assert.equal(graves(p).length, 3);
  assert.equal(p.filter((x) => x.gravedad === 'aviso').length, 1);
});
