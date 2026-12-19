import cofer from '@/data/terminal/cofer.json';
import imf from '@/data/terminal/imf-weo.json';
import { getArticles } from '@/lib/articles';
import { instruments } from '@/lib/markets';
import { categoryMap, site } from '@/lib/site';
import { GPR_EXTRA, groups, names, NEWS_TICKERS, universe } from './universe';
import { insiderTrades } from './insiders';
import { cot, fredConfigured, macroBoard } from './official';
import { capex } from './sec';
import { fetchAll, fetchNews, isNum, type Daily } from './yahoo';

/**
 * Builds the JSON files ACW://TERMINAL reads (public/terminal/js/app.js
 * fetches them from /terminal/data/). The original Kimi build shipped them as
 * a frozen snapshot of 21 September; here each one is assembled from live,
 * delayed data when it is requested, then cached.
 *
 * Only the slow series stay as files: IMF forecasts (twice a year), capex
 * from 10-Q filings (quarterly) and COFER reserve shares (quarterly), under
 * src/data/terminal/.
 */

const REVALIDATE = 300;

const today = () => new Date().toISOString().slice(0, 10);
const utcStamp = (d = new Date()) => d.toISOString().slice(0, 16).replace('T', ' ') + ' UTC';

async function market() {
  return fetchAll([...universe, ...GPR_EXTRA], REVALIDATE);
}

/** Every fifth daily close counted back from today: a weekly series ending on the latest price. */
function weekly(closes: number[], points = 53) {
  const out: number[] = [];
  for (let i = closes.length - 1; i >= 0 && out.length < points; i -= 5) out.unshift(closes[i]);
  return out;
}

const round2 = (v: number) => Math.round(v * 100) / 100;

function quoteOf(d: Daily, group: string) {
  return {
    symbol: d.symbol,
    group,
    name: names[d.symbol] ?? d.symbol,
    price: d.price,
    chg: d.chg,
    chgPct: d.chgPct,
    prevClose: d.prevClose,
    open: d.open,
    dayLow: d.dayLow,
    dayHigh: d.dayHigh,
    w52Low: d.w52Low,
    w52High: d.w52High,
    mktCap: null,
    currency: d.currency,
    exchange: d.exchange,
    state: d.state,
    volume: d.volume,
    /** Unix seconds of the last trade, so each row can say how old its price is. */
    time: d.time,
    source: 'Yahoo Finance',
    stale: false,
  };
}

export async function marketSnapshot() {
  const m = await market();
  const quotes: Record<string, ReturnType<typeof quoteOf>> = {};
  const sparklines: Record<string, number[]> = {};
  const outGroups: Record<string, string[]> = {};

  for (const [group, syms] of Object.entries(groups)) {
    outGroups[group] = [];
    for (const s of syms) {
      const d = m[s];
      if (!d) continue;
      quotes[s] = quoteOf(d, group);
      outGroups[group].push(s);
      sparklines[s] = d.closes.slice(-22).map(round2);
    }
  }
  if (!Object.keys(quotes).length) return null;

  return {
    asOf: today(),
    generatedUTC: utcStamp(),
    sources: [
      'Yahoo Finance (quotes and headlines, delayed)',
      'FRED, St. Louis Fed (Federal Reserve Board, Treasury, BLS, BEA, EIA series)',
      'European Central Bank Data Portal',
      'CFTC Commitments of Traders',
      'SEC EDGAR (10-Q/10-K capex, Form 4 insider trades)',
      'IMF World Economic Outlook and COFER',
    ],
    groups: outGroups,
    quotes,
    sparklines,
    macro: imf.macro,
  };
}

export async function history1y() {
  const m = await market();
  const series: Record<string, number[]> = {};
  for (const s of universe) if (m[s]) series[s] = weekly(m[s].closes).map(round2);
  return { asOf: today(), interval: '1wk', series };
}

/* --- ACW GPR gauge ------------------------------------------------------ */

export const GPR_WEIGHTS: Record<string, number> = {
  '^VIX': 0.3,
  'BZ=F': 0.25,
  ITA_REL: 0.2,
  'GC=F': 0.15,
  'DX-Y.NYB': 0.1,
};

const GPR_METHOD =
  'ACW GPR Gauge: each factor is ranked against its last 52 weekly closes (percentile rank: the ' +
  'share of those weeks below today, ties count half), then weighted: VIX 30%, Brent 25%, ' +
  'defense vs S&P 500 (ITA/SPX) 20%, gold 15%, dollar index 10%. Points = percentile × weight; ' +
  'the gauge is their sum, 0-100. Bands: <25 CALM, 25-45 LOW, 45-65 ELEVATED, 65-85 HIGH, >85 EXTREME.';

export async function gpr() {
  const m = await market();
  const series: Record<string, number[]> = {};
  for (const s of ['^VIX', 'BZ=F', 'GC=F', 'DX-Y.NYB', 'ITA', '^GSPC']) {
    if (m[s]) series[s] = weekly(m[s].closes).map(round2);
  }
  // ITA and the S&P 500 have to line up week for week for the ratio to mean anything.
  if (series.ITA && series['^GSPC'] && series.ITA.length !== series['^GSPC'].length) {
    const n = Math.min(series.ITA.length, series['^GSPC'].length);
    series.ITA = series.ITA.slice(-n);
    series['^GSPC'] = series['^GSPC'].slice(-n);
  }
  return { asOf: today(), methodology: GPR_METHOD, weights: GPR_WEIGHTS, series };
}

/**
 * Percentile rank of `val` against `history`: the share of readings below it,
 * ties counting half. The same function as rangePctile in app.js.
 */
const pctRank = (history: number[], val: number) => {
  if (!history.length) return 50;
  let below = 0;
  let equal = 0;
  for (const v of history) {
    if (v < val) below++;
    else if (v === val) equal++;
  }
  return ((below + equal / 2) / history.length) * 100;
};
/** Today's value ranked against the weeks before it. */
const rankLast = (series: number[], val = series[series.length - 1]) => pctRank(series.slice(0, -1), val);

function gaugeFrom(series: Record<string, number[]>) {
  const comps: Record<string, number> = {};
  let g = 0;
  let w = 0;
  for (const [key, wt] of Object.entries(GPR_WEIGHTS)) {
    let s: number[] | undefined;
    if (key === 'ITA_REL') {
      if (series.ITA && series['^GSPC']) s = series.ITA.map((v, i) => v / series['^GSPC'][i]);
    } else s = series[key];
    if (!s || s.length < 2) continue;
    comps[key] = rankLast(s);
    g += wt * comps[key];
    w += wt;
  }
  return { gauge: w ? g / w : null, comps };
}

const band = (v: number) =>
  v < 25 ? 'CALM' : v < 45 ? 'LOW' : v < 65 ? 'ELEVATED' : v < 85 ? 'HIGH' : 'EXTREME';

/* --- Daily brief --------------------------------------------------------- */

const pct = (v: number | null) => (v === null ? 'n/a' : `${v >= 0 ? '+' : ''}${v.toFixed(1)}%`);
const money = (v: number) =>
  v >= 10000 ? `$${(v / 1000).toFixed(1)}k` : `$${v.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
const ordinal = (n: number) => {
  const r = Math.round(n);
  const s = r % 100 >= 11 && r % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][r % 10] ?? 'th';
  return `${r}${s}`;
};
const label = (s: string) => names[s]?.replace(/ \(.*\)$/, '') ?? s;
/** Index points, yields and rates are levels, not dollar prices. */
const isPoints = (s: string) => /^\^|=X$/.test(s) || s === 'DX-Y.NYB';
const level = (s: string, v: number) =>
  isPoints(s) ? v.toLocaleString('en-US', { maximumFractionDigits: 2 }) : money(v);

/**
 * Six lines written from the numbers, not by a model: every figure in them is
 * on the screen beside them, so the brief can't say something the board
 * doesn't show. It is regenerated with the data, never older than the quotes.
 */
export async function brief() {
  const m = await market();
  const lines: string[] = [];
  const q = (s: string) => m[s];

  // 1. The board's biggest move.
  const movers = universe.map((s) => m[s]).filter((d): d is Daily => !!d && isNum(d.chgPct));
  if (movers.length) {
    const top = [...movers].sort((a, b) => Math.abs(b.chgPct!) - Math.abs(a.chgPct!))[0];
    const up = movers.filter((d) => d.chgPct! > 0).length;
    lines.push(
      `BIGGEST MOVE: ${label(top.symbol)} ${pct(top.chgPct)} to ${level(top.symbol, top.price)}, the largest move on the board. ` +
        `Breadth: ${up} of ${movers.length} instruments higher.`,
    );
  }

  // 2. AI & semis: leader, laggard, Nvidia against its 52-week high.
  const semis = groups.AI_SEMIS.map(q).filter((d): d is Daily => !!d && isNum(d.chgPct));
  if (semis.length > 1) {
    const s = [...semis].sort((a, b) => b.chgPct! - a.chgPct!);
    const nv = q('NVDA');
    const fromHigh = nv?.w52High ? ((nv.price / nv.w52High - 1) * 100).toFixed(1) : null;
    lines.push(
      `AI & SEMIS: ${label(s[0].symbol)} leads at ${pct(s[0].chgPct)}, ${label(s[s.length - 1].symbol)} lags at ` +
        `${pct(s[s.length - 1].chgPct)}.` +
        (nv ? ` Nvidia ${pct(nv.chgPct)} at ${money(nv.price)}${fromHigh ? `, ${fromHigh}% from its 52-week high` : ''}.` : ''),
    );
  }

  // 3. Oil, and where it sits in its one-year range.
  const wti = q('CL=F');
  const brent = q('BZ=F');
  if (wti && brent) {
    const rp = rankLast(weekly(brent.closes), brent.price);
    lines.push(
      `OIL: WTI ${pct(wti.chgPct)} to ${money(wti.price)}, Brent ${pct(brent.chgPct)} to ${money(brent.price)}. ` +
        `Brent is above ${Math.round(rp)}% of its weekly closes over the past year.`,
    );
  }

  // 4. Defense: ITA's position and its 13-week change.
  const ita = q('ITA');
  if (ita && ita.closes.length > 66) {
    const w = weekly(ita.closes);
    const chg13 = (ita.price / ita.closes[ita.closes.length - 66] - 1) * 100;
    const lmt = q('LMT');
    lines.push(
      `DEFENSE: the ITA defense ETF is above ${Math.round(rankLast(w, ita.price))}% of its weekly closes over the past year, ` +
        `${pct(chg13)} over 13 weeks.` +
        (lmt ? ` Lockheed Martin ${pct(lmt.chgPct)} today.` : ''),
    );
  }

  // 5. The gauge.
  const g = gaugeFrom((await gpr()).series);
  if (g.gauge !== null) {
    const parts = [
      ['VIX', '^VIX'],
      ['Brent', 'BZ=F'],
      ['gold', 'GC=F'],
      ['DXY', 'DX-Y.NYB'],
    ]
      .filter(([, k]) => isNum(g.comps[k]))
      .map(([n, k]) => `${n} ${ordinal(g.comps[k])}`);
    lines.push(
      `ACW GPR GAUGE: ${Math.round(g.gauge)}/100 (${band(g.gauge)}). One-year percentile ranks: ${parts.join(', ')}.`,
    );
  }

  // 6. Macro backdrop, from the IMF file.
  const usa = imf.macro.USA;
  const chn = imf.macro.CHN;
  const y = String(new Date().getUTCFullYear());
  const ny = String(new Date().getUTCFullYear() + 1);
  const gdp = (c: { gdp: Record<string, number> }, yr: string) => c.gdp[yr];
  if (usa && isNum(gdp(usa, y))) {
    lines.push(
      `MACRO: the IMF sees US growth at ${gdp(usa, y).toFixed(1)}% in ${y}` +
        (isNum(usa.cpi[y as keyof typeof usa.cpi]) ? ` with inflation at ${usa.cpi[y as keyof typeof usa.cpi].toFixed(1)}%` : '') +
        (chn && isNum(gdp(chn, y)) ? `; China ${gdp(chn, y).toFixed(1)}%` : '') +
        (chn && isNum(gdp(chn, ny)) ? `, slowing to ${gdp(chn, ny).toFixed(1)}% in ${ny}.` : '.'),
    );
  }

  const now = new Date();
  const title =
    'ACW DAILY BRIEF — ' +
    now
      .toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' })
      .replace(/,/g, '')
      .toUpperCase();

  return {
    asOf: today(),
    title,
    lines,
    methodology_note:
      `Written automatically from the delayed data on this screen at ${utcStamp(now)} ` +
      '(Yahoo Finance, IMF WEO). Every figure is on the board. Not investment advice.',
  };
}

/* --- Wire, articles and the slow series ---------------------------------- */

export async function news() {
  const all = (await Promise.all(NEWS_TICKERS.map((t) => fetchNews(t)))).flat();
  // The same story is often filed under several tickers; keep its first appearance.
  const seen = new Set<string>();
  const items = all.filter((n) => (seen.has(n.url) ? false : (seen.add(n.url), true)));
  return { asOf: today(), source: 'Yahoo Finance News', news: items };
}

export async function articles() {
  const list = (await getArticles()).slice(0, 25);
  return {
    asOf: today(),
    source: 'aicapitalwire.com',
    articles: list.map((a) => ({
      title: a.title,
      url: `/${a.slug}/`,
      category: categoryMap[a.category]?.name ?? '',
      date: new Date(a.pubDate).toUTCString(),
    })),
    site: site.url,
  };
}

export { capex };
export const staticFiles = { cofer } as const;

/* --- Official data ---------------------------------------------------------- */

/**
 * Everything the terminal shows from official sources, in one file, each
 * figure with its date, its source and a link to check it. It is also meant
 * for the newsroom: an article can quote any of these with its citation.
 */
export async function official() {
  const [macro, positioning, insiders] = await Promise.all([macroBoard(), cot(), insiderTrades()]);
  return {
    generatedUTC: utcStamp(),
    note:
      'Official series only. Each row carries the date of its latest observation, which is ' +
      'not today for monthly or weekly data. FRED distributes Federal Reserve Board, Treasury, ' +
      'BLS, BEA and EIA data; CFTC positions are as of Tuesday, published Friday.',
    /** False until FRED_API_KEY is set: the Fed, Treasury, BLS, BEA and EIA rows are missing until then. */
    fredConfigured: fredConfigured(),
    macro,
    positioning,
    insiders,
  };
}

/* --- Front page ------------------------------------------------------------ */

/** The instruments the front page charts, in tab order. */
const CARD_SYMBOLS = ['^GSPC', '^IXIC', 'NVDA', 'BZ=F', 'GC=F', 'BTC-USD'];

const GPR_LABELS: Record<string, string> = {
  '^VIX': 'VIX',
  'BZ=F': 'Brent',
  ITA_REL: 'Defense vs S&P',
  'GC=F': 'Gold',
  'DX-Y.NYB': 'Dollar',
};

/** The official figures the front page shows, most wanted first; FRED rows appear once its key is set. */
const OFFICIAL_KEYS = ['DFF', 'ECB_DFR', 'DGS10', 'CPIAUCSL', 'EA_HICP', 'ECB_EURUSD'];

/** Calendar quarter of a period end, e.g. 2026-09-30 -> 2026 Q3. */
const calQ = (end: string) => `${end.slice(0, 4)} Q${Math.ceil(Number(end.slice(5, 7)) / 3)}`;

/** Sum of MSFT, GOOGL and META capex in the latest calendar quarter all three have filed, and a year earlier. */
function capexHeadline(c: Awaited<ReturnType<typeof capex>>) {
  const by: Record<string, Record<string, number>> = {};
  for (const [t, qs] of Object.entries(c.companies)) {
    for (const r of qs) (by[calQ(r.q)] ??= {})[t] = r.capexB;
  }
  const n = c.aggregate.length;
  const full = Object.keys(by)
    .filter((q) => Object.keys(by[q]).length === n)
    .sort();
  const last = full[full.length - 1];
  if (!last) return null;
  const sum = (q: string) => Object.values(by[q] ?? {}).reduce((a, b) => a + b, 0);
  const yearAgo = `${Number(last.slice(0, 4)) - 1}${last.slice(4)}`;
  const prev = full.includes(yearAgo) ? sum(yearAgo) : null;
  return {
    quarter: last,
    totalB: round2(sum(last)),
    yoyPct: prev ? round2((sum(last) / prev - 1) * 100) : null,
    companies: c.aggregate,
    series: full.slice(-8).map((q) => ({ q, totalB: round2(sum(q)) })),
    source: c.source,
  };
}

/** Settles a slow official source without holding up the market data. */
const settle = async <T,>(p: Promise<T>): Promise<T | null> => {
  try {
    return await p;
  } catch {
    return null;
  }
};

/**
 * Everything the front page shows to send readers into the terminal: the GPR
 * gauge with its factors, six charted benchmarks, the desks as heat maps, and
 * the latest official figures. The same data as the terminal, never a
 * different number.
 */
export async function terminalSummary() {
  const [m, g0, off, cx] = await Promise.all([
    market(),
    gpr(),
    settle(Promise.all([macroBoard(), insiderTrades()])),
    settle(capex()),
  ]);
  const g = gaugeFrom(g0.series);
  // Last week's reading: every series one weekly close shorter.
  const lastWeek = gaugeFrom(Object.fromEntries(Object.entries(g0.series).map(([k, v]) => [k, v.slice(0, -1)])));

  const short = (s: string) => instruments.find((i) => i.symbol === s)?.label ?? label(s);
  const tile = (d: Daily) => ({ symbol: d.symbol, label: short(d.symbol), price: d.price, chgPct: d.chgPct });
  const movers = universe
    .map((s) => m[s])
    .filter((d): d is Daily => !!d && isNum(d.chgPct))
    .sort((a, b) => b.chgPct! - a.chgPct!);
  const pick = (d: Daily) => ({
    ...tile(d),
    points: isPoints(d.symbol),
    sparkline: d.closes.slice(-22).map(round2),
  });
  const desk = (k: keyof typeof groups) =>
    groups[k].map((s) => m[s]).filter((d): d is Daily => !!d).map(tile);

  const brent = m['BZ=F'];
  const nv = m.NVDA;
  const ita = m.ITA;

  return {
    generatedUTC: utcStamp(),
    gpr:
      g.gauge === null
        ? null
        : {
            value: Math.round(g.gauge),
            band: band(g.gauge),
            lastWeek: lastWeek.gauge === null ? null : Math.round(lastWeek.gauge),
            factors: Object.entries(GPR_WEIGHTS)
              .filter(([k]) => isNum(g.comps[k]))
              .map(([k, w]) => ({ key: k, label: GPR_LABELS[k] ?? k, weight: w, rank: Math.round(g.comps[k]) })),
          },
    quotes: CARD_SYMBOLS.map((s) => m[s]).filter((d): d is Daily => !!d).map(pick),
    charts: CARD_SYMBOLS.map((s) => m[s])
      .filter((d): d is Daily => !!d)
      .map((d) => ({
        ...tile(d),
        name: label(d.symbol),
        points: isPoints(d.symbol),
        w52High: d.w52High,
        w52Low: d.w52Low,
        closes: d.closes.map(round2),
        times: d.times,
      })),
    gainers: movers.slice(0, 2).map(pick),
    losers: movers.slice(-2).reverse().map(pick),
    breadth: { up: movers.filter((d) => d.chgPct! > 0).length, total: movers.length },
    desks: { semis: desk('AI_SEMIS'), defense: desk('DEFENSE') },
    facts: {
      brentRank: brent ? Math.round(rankLast(weekly(brent.closes), brent.price)) : null,
      nvdaFromHigh: nv?.w52High ? round2((nv.price / nv.w52High - 1) * 100) : null,
      ita13w: ita && ita.closes.length > 66 ? round2((ita.price / ita.closes[ita.closes.length - 66] - 1) * 100) : null,
    },
    official: OFFICIAL_KEYS.map((k) => (off?.[0] ?? []).find((r) => r.key === k))
      .filter((r): r is NonNullable<typeof r> => !!r)
      .slice(0, 4)
      .map((r) => ({
      key: r.key,
      label: r.label,
      unit: r.unit,
      value: r.value,
      change: r.change,
      date: r.date,
      source: r.source,
      url: r.url,
    })),
    insiders: (off?.[1]?.trades ?? []).slice(0, 3),
    capex: cx ? capexHeadline(cx) : null,
  };
}
