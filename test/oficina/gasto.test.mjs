import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Budget, BudgetError, inputCost, priceFor, REPARTO, share } from '../../scripts/oficina/lib/gasto.mjs';
import { ask, setClientForTests, WEB_FETCH, WEB_SEARCH } from '../../scripts/oficina/lib/llm.mjs';

const MODEL = 'claude-opus-5-5';
const budgetOf = (cap = 2) => new Budget({ monthlyCap: 100, runCap: cap, spentMonth: 0 });

/** A stand-in for the API that records each request and answers with the given messages in turn. */
function fake(...answers) {
  const calls = [];
  setClientForTests({
    beta: {
      messages: {
        stream: (params) => {
          calls.push(params);
          const a = answers[Math.min(calls.length - 1, answers.length - 1)];
          return { finalMessage: async () => ({ model: MODEL, stop_reason: 'end_turn', content: [{ type: 'text', text: '{}' }], ...a }) };
        },
      },
    },
  });
  return calls;
}

test('an article never has more than its cap shared out', () => {
  // verificacion runs twice when there is a correction round.
  const total = Object.values(REPARTO).reduce((a, b) => a + b, 0) + REPARTO.verificacion;
  assert.ok(total <= 1, `the shares add up to ${total}`);
  assert.equal(share(2, 'investigacion'), 0.52);
  assert.equal(share(2, 'planificacion'), 0.16);
  assert.equal(share(2, 'ficha'), 0.19);
  assert.equal(share(2, 'redaccion'), 0.36);
  assert.throws(() => share(2, 'otra-cosa'));
});

test('the shipped cap is 2 $ per article', async () => {
  const c = JSON.parse(await readFile('oficina/config.json', 'utf8'));
  assert.equal(c.gasto.tope_por_articulo_usd, 2);
});

test('max_tokens is what the step share can pay for once the input is paid', async () => {
  const calls = fake({ usage: { input_tokens: 5000, output_tokens: 3000 } });
  const system = 'x'.repeat(30000);
  const user = 'y'.repeat(15000);
  const b = budgetOf();
  await ask({ label: 'Redacción', model: MODEL, budget: b, system, user, maxUsd: b.share('redaccion'), minOutputTokens: 6000 });
  const paidIn = inputCost({ model: MODEL, systemChars: system.length, userChars: user.length });
  const expected = Math.floor(((b.share('redaccion') - paidIn) * 1e6) / priceFor(MODEL).output);
  assert.equal(calls[0].max_tokens, expected);
  // Worst case of the call: input plus every token it may write stays inside the share.
  assert.ok(paidIn + (calls[0].max_tokens * priceFor(MODEL).output) / 1e6 <= b.share('redaccion') + 1e-9);
});

test('a share too small for the job is refused before any call', async () => {
  const calls = fake({});
  const b = budgetOf(0.5);
  await assert.rejects(
    ask({ label: 'Redacción', model: MODEL, budget: b, system: 'x'.repeat(30000), user: 'y', maxUsd: b.share('redaccion'), minOutputTokens: 6000 }),
    BudgetError,
  );
  assert.equal(calls.length, 0);
});

test('a web-tool turn that has spent its share is not resumed', async () => {
  // Each paused turn costs ~0.72 $ (150k input tokens + 6k output), more than the 0.66 $ research share.
  const paused = { stop_reason: 'pause_turn', usage: { input_tokens: 150000, output_tokens: 6000 } };
  const calls = fake(paused, paused, paused);
  const b = budgetOf();
  await assert.rejects(
    ask({
      label: 'Investigación',
      model: MODEL,
      budget: b,
      system: 's',
      user: 'u',
      tools: [WEB_SEARCH(3), WEB_FETCH(2)],
      maxUsd: b.share('investigacion'),
      minOutputTokens: 4000,
    }),
    /su parte entera/,
  );
  assert.equal(calls.length, 1);
});

test('research is bounded: few searches, few pages, each page capped', () => {
  assert.deepEqual(WEB_SEARCH(), { type: 'web_search_20260318', name: 'web_search', max_uses: 3 });
  assert.deepEqual(WEB_FETCH(), { type: 'web_fetch_20260318', name: 'web_fetch', max_uses: 2, max_content_tokens: 5000 });
});

test('the budget says when a correction no longer fits', () => {
  const b = budgetOf();
  b.charge(1.7);
  assert.equal(b.canAfford('correccion', 'verificacion'), false);
  assert.equal(budgetOf().canAfford('correccion', 'verificacion'), true);
});

test('money held for a call in flight is not available to anything running alongside it', () => {
  const b = new Budget({ monthlyCap: 100, runCap: 2, spentMonth: 0 });
  const soltar = b.reservar(1.5, 'Investigación');
  assert.throws(() => b.reservar(0.6, 'Verificación'), BudgetError);
  assert.equal(b.canAfford('investigacion'), false);
  b.charge(0.9);
  soltar();
  soltar(); // releasing twice changes nothing
  assert.equal(b.reservado, 0);
  assert.ok(b.canAfford('investigacion'));
  assert.doesNotThrow(() => b.reservar(1, 'Verificación'));
});

test('a call that fails before reporting its usage is charged its share, marked as an estimate', async () => {
  const charges = [];
  const b = new Budget({ monthlyCap: 100, runCap: 2, spentMonth: 0, onSpend: (usd, o) => charges.push({ usd, ...o }) });
  setClientForTests({
    beta: { messages: { stream: () => ({ finalMessage: async () => { throw new Error('overloaded'); } }) } },
  });
  await assert.rejects(ask({ label: 'Redacción', model: MODEL, budget: b, system: 's', user: 'u', maxUsd: 0.36 }), /overloaded/);
  assert.deepEqual(charges, [{ usd: 0.36, estimado: true }]);
  assert.equal(b.reservado, 0, 'the hold is released');
  // And the month records which part was estimated.
  const { addSpend } = await import('../../scripts/oficina/lib/estado.mjs');
  const state = { gasto: {} };
  addSpend(state, 0.5, new Date('2026-12-01'));
  addSpend(state, 0.36, new Date('2026-12-02'), { estimado: true });
  assert.deepEqual(state.gasto['2026-12'], { usd: 0.86, llamadas: 2, estimado: 0.36 });
});
