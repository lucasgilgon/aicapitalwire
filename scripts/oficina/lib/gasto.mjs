/**
 * What a call to Claude costs, and the two caps that decide whether the office
 * may make the next one.
 *
 * The prices are Anthropic's published per-million-token rates as of
 * December 2026, applied to the token usage the API returns with each answer:
 * the figure is computed from the provider's own count, though the bill is
 * the usage page of the Claude Console. A call that fails before returning
 * its usage is charged an estimate (its whole share), marked as one, unless the
 * API rejected it outright (HTTP 4xx, no credit included): that costs nothing.
 * An unknown model is priced at the most expensive rate in the table, so a model change
 * can only make the cap stricter, never looser.
 *
 * The caps fail closed. A monthly cap of 0 — the value the office ships with —
 * means no paid call is ever made, whatever else the config says. The other
 * cap is per article (tope_por_articulo_usd, 2 $): REPARTO below splits it
 * between the steps, and no step may spend more than its share.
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

/**
 * Characters per token, on the low side so estimates err high: English prose
 * runs at about 3.5–4 with the current tokenizer, JSON and URLs lower.
 */
const CHARS_PER_TOKEN = 3;

/** Rough pre-call estimate, with a typical output rather than max_tokens. */
export function estimate({ model, inputChars, expectedOutputTokens = 8000, maxSearches = 0 }) {
  const p = priceFor(model);
  return ((inputChars / CHARS_PER_TOKEN) * p.input + expectedOutputTokens * p.output) / 1e6 + maxSearches * WEB_SEARCH_USD;
}

/**
 * How one article's cap is shared between the steps that make it. Each step
 * may spend at most its share: its max_tokens is worked out from what is left
 * of the share once the input is paid for, so a step that thinks too long is
 * cut off instead of eating into the next one. The shares add up to 99 % of
 * the cap; Distribución runs later, in its own workflow, but on the same
 * article, so it has a share here too.
 *
 * With the 2 $ cap: planning 0.16, research 0.52, fact sheet 0.19, analysis
 * 0.12, draft 0.36, each verification 0.20, correction 0.18 and the social
 * copy 0.06.
 */
export const REPARTO = {
  // Rebalanced after the dry runs of 18-dic-2026: the fact sheet and then the
  // draft of a news story were cut off mid-answer. Writing is the step that
  // needs room to think; research spent about 0.48 $ of its 0.60 $.
  // 18-dic, later: with both editions and the social radar the plan was cut
  // too, so planning takes 0.02 of what research left unused.
  planificacion: 0.08,
  investigacion: 0.26,
  ficha: 0.095,
  redaccion: 0.18,
  verificacion: 0.1, // twice when there is a correction round
  // 19-dic: correction and verification moved to the cheaper model, which
  // freed room for the analysis desk (impact, amounts, supply chain, the case
  // against and the chart spec: one call on the cheaper model).
  correccion: 0.09,
  analisis: 0.06,
  distribucion: 0.03,
};

/** What a step may spend, in dollars, under a cap per article. */
export function share(cap, paso) {
  if (!(paso in REPARTO)) throw new Error(`Paso sin reparto: ${paso}`);
  return Math.round(cap * REPARTO[paso] * 1e4) / 1e4;
}

/**
 * The input side of a call, paid before any output: the system prompt priced
 * as a cache write (the first call writes it), the rest at the input rate,
 * plus the searches the tools may make.
 */
export function inputCost({ model, systemChars, userChars, maxSearches = 0 }) {
  const p = priceFor(model);
  return ((systemChars / CHARS_PER_TOKEN) * p.cacheWrite + (userChars / CHARS_PER_TOKEN) * p.input) / 1e6 + maxSearches * WEB_SEARCH_USD;
}

/** The most output tokens (thinking included) a share can still pay for. */
export function outputTokensFor({ model, usd }) {
  return Math.max(0, Math.floor((usd * 1e6) / priceFor(model).output));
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
   * @param {number} o.runCap       tope_por_articulo_usd (or less, for runs that are not an article)
   * @param {number} o.spentMonth   already spent this calendar month (UTC)
   * @param {(usd:number)=>void} [o.onSpend] persists each charge as it happens
   */
  constructor({ monthlyCap, runCap, spentMonth, onSpend = () => {} }) {
    this.monthlyCap = monthlyCap;
    this.runCap = runCap;
    this.spentMonth = spentMonth;
    this.spentRun = 0;
    // Money promised to calls in flight: work that runs at the same time cannot
    // each see the same free room and cross the cap together.
    this.reservado = 0;
    this.onSpend = onSpend;
  }

  /** What a step may spend under this run's cap (see REPARTO). */
  share(paso) {
    return share(this.runCap, paso);
  }

  /** True when the run can still pay for these steps in full. */
  canAfford(...pasos) {
    const need = pasos.reduce((n, p) => n + this.share(p), 0) + this.reservado;
    return this.spentRun + need <= this.runCap && this.spentMonth + need <= this.monthlyCap;
  }

  get remaining() {
    return Math.max(0, Math.min(this.monthlyCap - this.spentMonth, this.runCap - this.spentRun) - this.reservado);
  }

  /**
   * Holds `usd` for a call about to start, after checking it fits with what
   * is already held. Returns the release: call it once the call has charged
   * what it really cost (or failed).
   */
  reservar(usd, what) {
    this.check(usd, what);
    this.reservado += usd;
    let suelto = false;
    return () => {
      if (suelto) return;
      suelto = true;
      this.reservado = Math.max(0, Math.round((this.reservado - usd) * 1e6) / 1e6);
    };
  }

  /** Throws before a call that would cross either cap. */
  check(expectedUsd, what) {
    if (this.monthlyCap <= 0) {
      throw new BudgetError('El tope mensual es 0 $: la oficina no gasta nada hasta que lo subas en oficina/config.json.');
    }
    expectedUsd += this.reservado;
    if (this.spentMonth + expectedUsd > this.monthlyCap) {
      throw new BudgetError(
        `${what}: pasaría del tope mensual (${this.spentMonth.toFixed(2)} $ gastados de ${this.monthlyCap} $).`,
      );
    }
    if (this.spentRun + expectedUsd > this.runCap) {
      throw new BudgetError(
        `${what}: pasaría del tope por artículo (${this.spentRun.toFixed(2)} $ gastados de ${this.runCap} $).`,
      );
    }
  }

  /**
   * Records a charge. `estimado` marks one the provider did not report (a call
   * that failed before returning its usage): the board shows it as an estimate.
   */
  charge(usd, { estimado = false } = {}) {
    this.spentRun += usd;
    this.spentMonth += usd;
    this.onSpend(usd, { estimado });
  }

  /** A call rejected because the Anthropic account has no credit: nothing is charged, but the board must say so. */
  sinSaldo() {
    this.onSpend(0, { sinSaldo: true });
  }
}
