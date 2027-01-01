import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import Anthropic from '@anthropic-ai/sdk';
import { Budget, BudgetError, inputCost, priceFor, REPARTO, share } from '../../scripts/oficina/lib/gasto.mjs';
import { ask, setClientForTests, SinSaldoError, WEB_FETCH, WEB_SEARCH } from '../../scripts/oficina/lib/llm.mjs';
import { addSpend, decodeState, emptyState, encodeState } from '../../scripts/oficina/lib/estado.mjs';
import { guardia } from '../../scripts/oficina/lib/historias.mjs';
import { renderDashboard } from '../../scripts/oficina/direccion.mjs';
import { loadConfig } from '../../scripts/oficina/lib/config.mjs';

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
  const state = { gasto: {} };
  addSpend(state, 0.5, new Date('2026-12-01'));
  addSpend(state, 0.36, new Date('2026-12-02'), { estimado: true });
  assert.deepEqual(state.gasto['2026-12'], { usd: 0.86, llamadas: 2, estimado: 0.36 });
});

// --- Calls the API rejects --------------------------------------------------------------

const NOW = new Date('2026-12-25T06:18:57Z');

/** The real SDK over a network that answers this: what `ask` sees is what the SDK really throws. */
function red(status, body, { type = 'application/json' } = {}) {
  let n = 0;
  setClientForTests(
    new Anthropic({
      apiKey: 'test',
      maxRetries: 0,
      fetch: async () => {
        n += 1;
        return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'content-type': type } });
      },
    }),
  );
  return () => n;
}
const fallo = (type, message) => ({ type: 'error', error: { type, message } });
const SIN_SALDO = fallo('invalid_request_error', 'Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.');

/** A budget wired to a board's state, as every department does it. */
function mesConEstado(spentMonth = 0) {
  const state = emptyState();
  const b = new Budget({ monthlyCap: 20, runCap: 2, spentMonth, onSpend: (usd, o) => addSpend(state, usd, NOW, o) });
  return { state, b, pide: () => ask({ label: 'Planificación', model: MODEL, budget: b, system: 's', user: 'u', maxUsd: 0.16 }) };
}

test('without credit nothing is charged, however many times it is tried, and the board remembers since when', async () => {
  for (const [status, body] of [[400, SIN_SALDO], [402, fallo('billing_error', 'Payment required')]]) {
    const llamadas = red(status, body);
    const { state, b, pide } = mesConEstado();
    for (let i = 0; i < 27; i++) await assert.rejects(pide(), (e) => e instanceof SinSaldoError && /no tiene saldo/.test(e.message) && e.cause.status === status);
    assert.equal(llamadas(), 27, 'every call reached the API');
    assert.equal(b.spentMonth, 0);
    assert.equal(b.reservado, 0, 'the hold is released');
    assert.deepEqual(state.gasto, {});
    assert.deepEqual(state.sin_saldo, { desde: NOW.toISOString() });
  }
});

test('a request the API rejects costs nothing; one that breaks after starting is still charged', async () => {
  for (const [status, type] of [[400, 'invalid_request_error'], [401, 'authentication_error'], [429, 'rate_limit_error']]) {
    red(status, fallo(type, 'no'));
    const { state, pide } = mesConEstado();
    await assert.rejects(pide(), (e) => e.status === status && !(e instanceof SinSaldoError));
    assert.deepEqual(state.gasto, {}, `${status} is not charged`);
    assert.equal(state.sin_saldo, undefined, `${status} is not a lack of credit`);
  }
  const cobrada = { '2026-12': { usd: 0.16, llamadas: 1, estimado: 0.16 } };
  // The answer had started (HTTP 200) when the error came: some of it may be billed.
  red(200, `event: error\ndata: ${JSON.stringify(fallo('overloaded_error', 'Overloaded'))}\n\n`, { type: 'text/event-stream' });
  let m = mesConEstado();
  await assert.rejects(m.pide(), /Overloaded/);
  assert.deepEqual(m.state.gasto, cobrada);
  red(529, fallo('overloaded_error', 'Overloaded'));
  m = mesConEstado();
  await assert.rejects(m.pide(), (e) => e.status === 529);
  assert.deepEqual(m.state.gasto, cobrada);
});

test('the board asks for the top-up first, and stops asking once Claude answers', async () => {
  red(400, SIN_SALDO);
  const { state, pide } = mesConEstado();
  await assert.rejects(pide(), SinSaldoError);
  const pr = { number: 5, title: 'x', labels: [{ name: 'oficina:bloqueado' }], head: {}, created_at: NOW.toISOString(), html_url: 'u' };
  const g = guardia(state, { pendientes: [pr], spent: 19, cap: 20, now: NOW });
  assert.deepEqual(g.map((x) => x.tipo), ['saldo', 'bloqueada', 'gasto']);
  assert.match(g[0].porque, /desde el 2026-12-25/);

  // The notice survives the board's round trip through the issue.
  const leido = decodeState(encodeState(state));
  const config = await loadConfig();
  const md = renderDashboard(leido, config, { pendientes: [], now: NOW });
  assert.match(md, /\*\*Estado:\*\* 💳 .*sin saldo desde el 25 dic 06:18 UTC/);
  assert.match(md, /- 💳 \[Recargar el saldo de la API de Claude\]/);
  assert.match(md, /0\.00 \$ de 20 \$/);

  // An estimate is not an answer; a real one is.
  addSpend(leido, 0.16, NOW, { estimado: true });
  assert.ok(leido.sin_saldo);
  addSpend(leido, 0.02, NOW);
  assert.equal(leido.sin_saldo, undefined);
  assert.doesNotMatch(renderDashboard(leido, config, { pendientes: [], now: NOW }), /💳/);
  setClientForTests(null);
});
