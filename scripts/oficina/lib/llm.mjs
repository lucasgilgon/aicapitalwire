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
import { BudgetError, costOf, estimate } from './gasto.mjs';

export class RefusalError extends Error {}
export class TruncatedError extends Error {}

const FALLBACK_BETA = 'server-side-fallback-2026-07-01';
const MAX_RESUMES = 6;

export const WEB_SEARCH = (maxUses = 8) => ({ type: 'web_search_20260318', name: 'web_search', max_uses: maxUses });
export const WEB_FETCH = (maxUses = 10) => ({ type: 'web_fetch_20260318', name: 'web_fetch', max_uses: maxUses });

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
 * @param {number} [o.expectedOutputTokens] for the pre-call estimate
 * @param {number} [o.maxTokens]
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
}) {
  const userContent = typeof user === 'string' ? user : JSON.stringify(user);
  const maxSearches = (tools ?? []).filter((t) => t.name === 'web_search').reduce((n, t) => n + (t.max_uses ?? 0), 0);
  budget.check(
    estimate({ model, inputChars: system.length + userContent.length, expectedOutputTokens, maxSearches }),
    label,
  );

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
    message = await anthropic.beta.messages
      .stream({ ...params, ...(container ? { container } : {}), messages })
      .finalMessage();

    const charge = costOf(message.usage ?? {}, model, message.model);
    usd += charge;
    budget.charge(charge);
    for (const u of urlsFromContent(message.content)) seen.add(u);
    if (message.container?.id) container = message.container.id;

    if (message.stop_reason !== 'pause_turn') break;
    // A paused server-tool turn: send it back unchanged and the server resumes.
    messages.push({ role: 'assistant', content: message.content });
  }

  if (message.stop_reason === 'pause_turn') {
    throw new TruncatedError(`${label}: Claude seguía a medias tras ${MAX_RESUMES} reanudaciones.`);
  }
  if (message.stop_reason === 'refusal') {
    const why = message.stop_details?.explanation ?? message.stop_details?.category ?? 'sin motivo';
    throw new RefusalError(`${label}: Claude no lo ha hecho (${why}).`);
  }
  if (message.stop_reason === 'max_tokens') {
    throw new TruncatedError(`${label}: la respuesta se cortó por longitud.`);
  }

  const text = textOf(message.content);
  let json;
  if (schema) {
    try {
      json = JSON.parse(text);
    } catch {
      throw new TruncatedError(`${label}: la respuesta no es el JSON pedido.`);
    }
  }

  return { text, json, urls: seen, usd, model: message.model, usage: message.usage };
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
export const oneOf = (values, description) => ({ type: 'string', enum: values, ...(description ? { description } : {}) });
