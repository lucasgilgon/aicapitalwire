import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractFigures, unsupportedFigures } from '../../scripts/oficina/lib/cifras.mjs';

const raws = (text) => extractFigures(text).map((f) => f.raw);

test('extracts money, percentages, basis points and scaled amounts', () => {
  assert.deepEqual(raws('a 25% tariff adds $7,500 per chip'), ['25%', '$7,500']);
  assert.deepEqual(raws('capex hit $129.8 billion'), ['$129.8 billion']);
  assert.deepEqual(raws('150 basis points of pressure'), ['150 basis points']);
  assert.deepEqual(raws('rates rose 0.25 percentage points'), ['0.25 percentage points']);
});

test('skips labels that are not claims', () => {
  assert.deepEqual(raws('the F-35 and the MI325X, H200 chips'), []);
  assert.deepEqual(raws('a Form 8-K under Item 2.02 and a 10-K'), []);
  assert.deepEqual(raws('the S&P 500 and Section 232 in 2026'), []);
  assert.deepEqual(raws('on 17 December and December 18, Q3 2026'), []);
  assert.deepEqual(raws('three catalysts: 1. earnings, 2. the summit'), []);
  assert.deepEqual(raws('at 20:30 GMT'), []);
});

test('a unit written once applies to both ends of a range', () => {
  const [a, b] = extractFigures('recapture 8–12% of revenue');
  assert.equal(a.kind, 'percent');
  assert.equal(b.kind, 'percent');
  const [c] = extractFigures('between 1.2 and 1.5 billion, or $3–4 billion');
  assert.ok(c);
});

test('rounding to the draft precision is allowed, changing the number is not', () => {
  const evidence = ['Q1 capex was $129.8 billion', 'Brent closed at $126.69'];
  assert.deepEqual(unsupportedFigures('capex of $130 billion', evidence), []);
  assert.deepEqual(unsupportedFigures('Brent at $126.7', evidence), []);
  const bad = unsupportedFigures('Brent at $120', evidence);
  assert.equal(bad.length, 1);
  assert.equal(bad[0].gravedad, 'grave');
});

test('scale words are compared as amounts', () => {
  assert.deepEqual(unsupportedFigures('a $1.2 billion order', ['an order worth $1,200 million']), []);
  assert.equal(unsupportedFigures('a $1.2 billion order', ['an order worth $120 million']).length, 1);
});

test('tracker values without a scale word support scaled figures in the draft', () => {
  assert.deepEqual(unsupportedFigures('hyperscalers spent $129.8 billion', ['129.8']), []);
});

test('small unsupported numbers are warnings, money and percentages are grave', () => {
  const [p] = unsupportedFigures('margins near 73%', ['nothing here']);
  assert.equal(p.gravedad, 'grave');
  const [q] = unsupportedFigures('in 14 countries', ['nothing here']);
  assert.equal(q.gravedad, 'aviso');
});
