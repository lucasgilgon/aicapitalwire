/**
 * The office's only door to Claude.
 *
 * One function, `ask`, used by every department. It enforces the spending
 * caps before each call, streams (articles are long and a non-streamed request
 * can hit the HTTP timeout), resumes server-tool turns that pause, records
 * the cost of every response, and collects every URL the web tools actually
 * returned — the list Verification later holds each cited source against.
 *
 * Refusals: the request opts into Anthropic's server-side fallback
 * (`fallbacks: "default"`), so a request a safety classifier declines is
 * re-run on the recommended fallback model inside the same call. If the whole
 * chain still refuses, `ask` throws; the run stops and says so.
 */

import Anthropic from '@anthropic-ai/sdk';
import { BudgetError, costOf, estimate, inputCost, outputTokensFor } from './gasto.mjs';

export class RefusalError extends Error {}
export class TruncatedError extends Error {
  /** @param {number} [usd] what the cut-off answer cost: a retry must fit in what is left */
  constructor(message, usd = 0) {
    super(message);
    this.name = 'TruncatedError';
    this.usd = usd;
  }
}

/** The Anthropic account has run out of credit: nothing works until Lucas tops it up. */
export class SinSaldoError extends Error {
  constructor(cause) {
    super('La cuenta de la API de Claude (Anthropic) no tiene saldo: recárgala en platform.claude.com → Settings → Billing. La llamada no se ha cobrado.', { cause });
    this.name = 'SinSaldoError';
  }
}

/**
 * Whether the API turned the request away (HTTP 4xx) instead of working on it:
 * no answer was started, so there is nothing to bill. An error in the middle of
 * an answer has no status, and a 5xx or a dropped connection may come after some
 * work: those are not rejections, and stay charged as an estimate.
 */
export const rechazada = (err) =>
  err instanceof Anthropic.APIError && err.status >= 400 && err.status < 500 && err.status !== 408 && err.status !== 499;

/**
 * Whether the rejection is for lack of credit. The documented form is a 402
 * `billing_error`; what the API really sent in December 2026 is a 400
 * `invalid_request_error` with no error code, so its message is the only sign.
 * If the wording changes, the call is still not charged: only the clear notice is lost.
 */
export const sinSaldo = (err) =>
  rechazada(err) && (err.status === 402 || err.type === 'billing_error' || (err.status === 400 && /credit balance/i.test(err.apiMessage ?? '')));

const FALLBACK_BETA = 'server-side-fallback-2026-07-01';
const MAX_RESUMES = 6;

export const WEB_SEARCH = (maxUses = 3) => ({ type: 'web_search_20260318', name: 'web_search', max_uses: maxUses });
/** Each fetched page enters the context capped at `maxContentTokens`: pages are re-read on every later step of the turn. */
export const WEB_FETCH = (maxUses = 2, maxContentTokens = 5000) => ({
  type: 'web_fetch_20260318',
  name: 'web_fetch',
  max_uses: maxUses,
  max_content_tokens: maxContentTokens,
});

let client;
/** For offline rehearsals of the pipeline: a stand-in with the same `beta.messages.stream` shape. */
export function setClientForTests(fake) {
  client = fake;
}
function getClient() {
  if (client) return client;
  if (!process.env.ANTHROPIC_API_KEY) {
    throw new BudgetError(
      'No hay clave de Claude: añade el secreto ANTHROPIC_API_KEY en Settings → Secrets and variables → Actions.',
    );
  }
  client ??= new Anthropic();
  return client;
}

const URL_IN_TEXT = /https?:\/\/[^\s"'<>()\]\\]+/g;

/**
 * Every URL the server tools actually handed back to the model: search
 * results, fetched pages, the pages it asked to fetch, citations, and — since
 * the current web tools filter results by running code — URLs printed in the
 * output of that code. Never URLs from the model's own prose.
 */
export function urlsFromContent(content) {
  const urls = new Set();
  const fromText = (text) => {
    for (const m of String(text ?? '').matchAll(URL_IN_TEXT)) urls.add(m[0].replace(/[.,;:]+$/, ''));
  };
  for (const block of content ?? []) {
    if (block.type === 'web_search_tool_result' && Array.isArray(block.content)) {
      for (const r of block.content) if (r.type === 'web_search_result' && r.url) urls.add(r.url);
    }
    if (block.type === 'web_fetch_tool_result' && block.content?.url) urls.add(block.content.url);
    if (block.type === 'server_tool_use' && block.name === 'web_fetch' && block.input?.url) urls.add(block.input.url);
    if (/code_execution_tool_result$/.test(block.type ?? '')) {
      fromText(block.content?.stdout);
      fromText(block.content?.content?.stdout);
    }
    if (block.type === 'text') {
      for (const c of block.citations ?? []) if (c.url) urls.add(c.url);
    }
  }
  return urls;
}

const textOf = (content) =>
  (content ?? [])
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('');

/**
 * @param {object} o
 * @param {string} o.label     who is asking, for the log and the budget errors
 * @param {string} o.model
 * @param {import('./gasto.mjs').Budget} o.budget
 * @param {string} o.system    stable instructions; cached
 * @param {string|Array} o.user  the request
 * @param {'low'|'medium'|'high'|'xhigh'|'max'} [o.effort]
 * @param {object} [o.schema]  JSON schema: the answer is parsed and returned as `json`
 * @param {Array} [o.tools]    server tools (web search / web fetch)
 * @param {number} [o.expectedOutputTokens] for the pre-call estimate, when there is no maxUsd
 * @param {number} [o.maxTokens]
 * @param {number} [o.maxUsd]  the step's share of the article cap: the budget must hold
 *   all of it, and max_tokens is cut to what the share can pay for once the input is paid
 * @param {number} [o.minOutputTokens] below this, the share is too small to try at all
 * @param {number} [o.reserveAfter] dollars the later steps need: a server-tool turn is not
 *   resumed if resuming would leave less than this under the run's cap
 */
export async function ask({
  label,
  model,
  budget,
  system,
  user,
  effort = 'high',
  schema,
  tools,
  expectedOutputTokens = 8000,
  maxTokens = 64000,
  maxUsd,
  minOutputTokens = 2000,
  reserveAfter = 0,
}) {
  const userContent = typeof user === 'string' ? user : JSON.stringify(user);
  const maxSearches = (tools ?? []).filter((t) => t.name === 'web_search').reduce((n, t) => n + (t.max_uses ?? 0), 0);
  if (maxUsd != null) {
    const paidIn = inputCost({ model, systemChars: system.length, userChars: userContent.length, maxSearches });
    const affordable = outputTokensFor({ model, usd: maxUsd - paidIn });
    if (affordable < minOutputTokens) {
      throw new BudgetError(
        `${label}: con su parte del tope (${maxUsd.toFixed(2)} $) no llega ni para la entrada y ${minOutputTokens} tokens de respuesta.`,
      );
    }
    maxTokens = Math.min(maxTokens, affordable);
  }
  // Held until the call has charged what it really cost, so nothing else running
  // at the same time can count on the same money.
  const hold = maxUsd ?? estimate({ model, inputChars: system.length + userContent.length, expectedOutputTokens, maxSearches });
  const soltar = budget.reservar(hold, label);
  try {
    return await llamar();
  } finally {
    soltar();
  }

  async function llamar() {

  const anthropic = getClient();
  const messages = [{ role: 'user', content: userContent }];
  const params = {
    model,
    max_tokens: maxTokens,
    betas: [FALLBACK_BETA],
    fallbacks: 'default',
    system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
    output_config: { effort, ...(schema ? { format: { type: 'json_schema', schema } } : {}) },
    ...(tools?.length ? { tools } : {}),
    messages,
  };

  const seen = new Set();
  let usd = 0;
  let message;
  let container;

  for (let turn = 0; turn <= MAX_RESUMES; turn++) {
    try {
      message = await anthropic.beta.messages
        .stream({ ...params, ...(container ? { container } : {}), messages })
        .finalMessage();
    } catch (err) {
      if (sinSaldo(err)) {
        budget.sinSaldo();
        throw new SinSaldoError(err);
      }
      // Failed before returning its usage (network, overload): the provider may
      // still bill what it did, so the share is charged as an estimate. A request
      // it rejected outright costs nothing.
      if (!(err instanceof BudgetError) && !rechazada(err)) {
        const est = Math.max(0, hold - usd);
        if (est > 0) budget.charge(est, { estimado: true });
      }
      throw err;
    }

    const charge = costOf(message.usage ?? {}, model, message.model);
    usd += charge;
    budget.charge(charge);
    for (const u of urlsFromContent(message.content)) seen.add(u);
    if (message.container?.id) container = message.container.id;

    if (message.stop_reason !== 'pause_turn') break;
    // Web pages are re-read on every step of a tool turn, so this is where a
    // step can run past its share. Stop before it eats what the rest needs.
    if (maxUsd != null && usd >= maxUsd) {
      throw new BudgetError(`${label}: ha gastado ${usd.toFixed(2)} $, su parte entera (${maxUsd.toFixed(2)} $), y aún seguía; se para aquí.`);
    }
    if (budget.spentRun + reserveAfter > budget.runCap) {
      throw new BudgetError(`${label}: seguir dejaría sin presupuesto a los pasos que faltan dentro del tope por artículo.`);
    }
    // A paused server-tool turn: send it back unchanged and the server resumes.
    messages.push({ role: 'assistant', content: message.content });
  }

  if (message.stop_reason === 'pause_turn') {
    throw new TruncatedError(`${label}: Claude seguía a medias tras ${MAX_RESUMES} reanudaciones.`, usd);
  }
  if (message.stop_reason === 'refusal') {
    const why = message.stop_details?.explanation ?? message.stop_details?.category ?? 'sin motivo';
    throw new RefusalError(`${label}: Claude no lo ha hecho (${why}).`);
  }
  if (message.stop_reason === 'max_tokens') {
    throw new TruncatedError(`${label}: la respuesta se cortó por longitud.`, usd);
  }

  const text = textOf(message.content);
  let json;
  if (schema) {
    try {
      json = JSON.parse(text);
    } catch {
      throw new TruncatedError(`${label}: la respuesta no es el JSON pedido.`, usd);
    }
  }

  return { text, json, urls: seen, usd, model: message.model, usage: message.usage };
  }
}

/**
 * Small helper for the JSON schemas below: an object whose every property is
 * required and which admits nothing else — what structured outputs require.
 */
export function obj(properties) {
  return { type: 'object', properties, required: Object.keys(properties), additionalProperties: false };
}
export const str = (description) => ({ type: 'string', ...(description ? { description } : {}) });
export const bool = (description) => ({ type: 'boolean', ...(description ? { description } : {}) });
export const arr = (items, description) => ({ type: 'array', items, ...(description ? { description } : {}) });
export const int = (description) => ({ type: 'integer', ...(description ? { description } : {}) });
export const oneOf = (values, description) => ({ type: 'string', enum: values, ...(description ? { description } : {}) });
