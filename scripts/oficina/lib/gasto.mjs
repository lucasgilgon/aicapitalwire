/**
 * What a call to Claude costs, and the two caps that decide whether the office
 * may make the next one.
 *
 * The prices are Anthropic's published per-million-token rates as of
 * December 2026. They are an estimate for the cap, not the bill: the
 * authoritative figure is the usage page of the Claude Console. An unknown
 * model is priced at the most expensive rate in the table, so a model change
 * can only make the cap stricter, never looser.
 *
 * The caps fail closed. A monthly cap of 0 — the value the office ships with —
 * means no paid call is ever made, whatever else the config says.
 */

export const PRICES = {
  'claude-opus-5-5': { input: 4, output: 20, cacheWrite: 5, cacheRead: 0.2 },
  'claude-opus-5': { input: 5, output: 25, cacheWrite: 6.25, cacheRead: 0.5 },
  'claude-opus-4-8': { input: 5, output: 25, cacheWrite: 6.25, cacheRead: 0.5 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheWrite: 2.5, cacheRead: 0.1 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheWrite: 0.125, cacheRead: 0.01 },
  'claude-fable-5-2': { input: 8, output: 40, cacheWrite: 10, cacheRead: 0.2 },
};

/** Per search, on top of tokens. */
export const WEB_SEARCH_USD = 0.01;

const MOST_EXPENSIVE = Object.values(PRICES).reduce((a, b) => (b.output > a.output ? b : a));

export function priceFor(model) {
  if (PRICES[model]) return PRICES[model];
  const base = Object.keys(PRICES).find((k) => model?.startsWith(k));
  return base ? PRICES[base] : MOST_EXPENSIVE;
}

/**
 * Cost of one response from its `usage` block. With a server-side fallback the
 * response can be served by a different model from the one requested; we
 * charge the dearer of the two.
 */
export function costOf(usage, requestedModel, servedModel = requestedModel) {
  const a = priceFor(requestedModel);
  const b = priceFor(servedModel);
  const p = b.output > a.output ? b : a;
  const m = 1e6;
  const tokens =
    ((usage.input_tokens ?? 0) * p.input +
      (usage.output_tokens ?? 0) * p.output +
      (usage.cache_creation_input_tokens ?? 0) * p.cacheWrite +
      (usage.cache_read_input_tokens ?? 0) * p.cacheRead) /
    m;
  const searches = (usage.server_tool_use?.web_search_requests ?? 0) * WEB_SEARCH_USD;
  return tokens + searches;
}

/** Rough pre-call estimate: ~3.5 characters a token, and a typical output, not max_tokens. */
export function estimate({ model, inputChars, expectedOutputTokens = 8000, maxSearches = 0 }) {
  const p = priceFor(model);
  return ((inputChars / 3.5) * p.input + expectedOutputTokens * p.output) / 1e6 + maxSearches * WEB_SEARCH_USD;
}

export class BudgetError extends Error {
  constructor(message) {
    super(message);
    this.name = 'BudgetError';
  }
}

export class Budget {
  /**
   * @param {object} o
   * @param {number} o.monthlyCap   tope_mensual_usd
   * @param {number} o.runCap       tope_por_tirada_usd
   * @param {number} o.spentMonth   already spent this calendar month (UTC)
   * @param {(usd:number)=>void} [o.onSpend] persists each charge as it happens
   */
  constructor({ monthlyCap, runCap, spentMonth, onSpend = () => {} }) {
    this.monthlyCap = monthlyCap;
    this.runCap = runCap;
    this.spentMonth = spentMonth;
    this.spentRun = 0;
    this.onSpend = onSpend;
  }

  get remaining() {
    return Math.max(0, Math.min(this.monthlyCap - this.spentMonth, this.runCap - this.spentRun));
  }

  /** Throws before a call that would cross either cap. */
  check(expectedUsd, what) {
    if (this.monthlyCap <= 0) {
      throw new BudgetError('El tope mensual es 0 $: la oficina no gasta nada hasta que lo subas en oficina/config.json.');
    }
    if (this.spentMonth + expectedUsd > this.monthlyCap) {
      throw new BudgetError(
        `${what}: pasaría del tope mensual (${this.spentMonth.toFixed(2)} $ gastados de ${this.monthlyCap} $).`,
      );
    }
    if (this.spentRun + expectedUsd > this.runCap) {
      throw new BudgetError(
        `${what}: pasaría del tope por tirada (${this.spentRun.toFixed(2)} $ de ${this.runCap} $).`,
      );
    }
  }

  charge(usd) {
    this.spentRun += usd;
    this.spentMonth += usd;
    this.onSpend(usd);
  }
}
