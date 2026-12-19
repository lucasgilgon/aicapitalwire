/**
 * Official data for ACW://TERMINAL and for the newsroom: series published by
 * the institutions that produce them, each with its source, its own date and
 * a link to the page where a reader can check it.
 *
 *   FRED  — the St. Louis Fed's distribution of Federal Reserve Board,
 *           Treasury, BLS and EIA series (and ICE BofA credit spreads).
 *   ECB   — the ECB Data Portal: reference rates, key rates, euro area HICP.
 *   CFTC  — Commitments of Traders, the weekly positioning report.
 *   SEC   — Form 4, insiders' own reports of trades in their company's stock.
 *
 * Every fetch is server-side and cached; a source that fails drops its rows
 * for that refresh instead of showing an old number as new.
 */

import { USER_AGENT } from './sec';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

async function getText(url: string, revalidate: number, tries = 3, headers: Record<string, string> = {}) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT, ...headers },
        next: { revalidate },
        signal: AbortSignal.timeout(20000),
      });
      const text = await res.text();
      // FRED's CDN answers some requests with an HTML error page and a 200.
      if (res.ok && !/^\s*</.test(text)) return text;
    } catch {
      // retry
    }
    await sleep(800 * (i + 1));
  }
  return null;
}

export type Obs = [string, number];

/* --- FRED ------------------------------------------------------------------ */

/**
 * FRED's official API, which needs a free key in FRED_API_KEY
 * (https://fred.stlouisfed.org/docs/api/api_key.html, set in Vercel's
 * environment variables, never in the code). FRED's website refuses
 * automated downloads from servers, so without the key these rows are left
 * out rather than scraped.
 */
export const fredConfigured = () => !!process.env.FRED_API_KEY;

async function fred(id: string, since: string): Promise<Obs[] | null> {
  const key = process.env.FRED_API_KEY;
  if (!key) return null;
  const txt = await getText(
    `https://api.stlouisfed.org/fred/series/observations?series_id=${id}&observation_start=${since}` +
      `&file_type=json&api_key=${encodeURIComponent(key)}`,
    21600,
  );
  if (!txt) return null;
  try {
    const j = JSON.parse(txt);
    const out = (j.observations as { date: string; value: string }[])
      .map((o): Obs => [o.date, Number.parseFloat(o.value)])
      .filter((o) => isNum(o[1]));
    return out.length ? out : null;
  } catch {
    return null;
  }
}

/* --- ECB ------------------------------------------------------------------- */

async function ecb(flow: string, key: string, n = 30): Promise<Obs[] | null> {
  const csv = await getText(
    `https://data-api.ecb.europa.eu/service/data/${flow}/${key}?lastNObservations=${n}&format=csvdata`,
    21600,
  );
  if (!csv) return null;
  const lines = csv.trim().split('\n');
  const head = lines[0].split(',');
  const iT = head.indexOf('TIME_PERIOD');
  const iV = head.indexOf('OBS_VALUE');
  if (iT < 0 || iV < 0) return null;
  const out = lines
    .slice(1)
    .map((l): Obs => {
      const c = l.split(',');
      return [c[iT], Number.parseFloat(c[iV])];
    })
    .filter((o) => isNum(o[1]))
    .sort((a, b) => (a[0] < b[0] ? -1 : 1));
  return out.length ? out : null;
}

/* --- Eurostat ------------------------------------------------------------- */

/**
 * Euro area HICP, annual rate. Since January 2026 it is published in the
 * ECOICOP 2 dataset; the ECB's older series key stops at December 2025.
 */
async function eurostatHicp(): Promise<Obs[] | null> {
  const txt = await getText(
    'https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/prc_hicp_minr' +
      '?geo=EA&coicop18=TOTAL&unit=RCH_A&lastTimePeriod=24&format=JSON',
    21600,
  );
  if (!txt) return null;
  try {
    const j = JSON.parse(txt);
    const idx: Record<string, number> = j.dimension.time.category.index;
    const out = Object.entries(idx)
      .map(([t, i]): Obs => [t, Number(j.value[String(i)])])
      .filter((o) => isNum(o[1]))
      .sort((a, b) => (a[0] < b[0] ? -1 : 1));
    return out.length ? out : null;
  } catch {
    return null;
  }
}

/* --- The macro board ------------------------------------------------------- */

type Transform = 'level' | 'yoy';

type SeriesDef = {
  key: string;
  label: string;
  unit: string;
  source: string;
  url: string;
  group: 'RATES' | 'INFLATION & JOBS' | 'DOLLAR & CREDIT' | 'ENERGY' | 'EURO AREA';
  fetch: (since: string) => Promise<Obs[] | null>;
  transform?: Transform;
  dp?: number;
};

const F = (id: string) => (since: string) => fred(id, since);
const fredUrl = (id: string) => `https://fred.stlouisfed.org/series/${id}`;
const ecbUrl = (flow: string, key: string) => `https://data.ecb.europa.eu/data/datasets/${flow}/${flow}.${key}`;

export const MACRO: SeriesDef[] = [
  { key: 'DFF', label: 'Fed funds, effective', unit: '%', source: 'Federal Reserve Board via FRED', url: fredUrl('DFF'), group: 'RATES', fetch: F('DFF') },
  { key: 'DGS2', label: 'US Treasury 2-year', unit: '%', source: 'U.S. Treasury via FRED', url: fredUrl('DGS2'), group: 'RATES', fetch: F('DGS2') },
  { key: 'DGS10', label: 'US Treasury 10-year', unit: '%', source: 'U.S. Treasury via FRED', url: fredUrl('DGS10'), group: 'RATES', fetch: F('DGS10') },
  { key: 'T10Y2Y', label: '10Y minus 2Y', unit: 'pp', source: 'Federal Reserve Bank of St. Louis (FRED)', url: fredUrl('T10Y2Y'), group: 'RATES', fetch: F('T10Y2Y') },
  { key: 'T10YIE', label: '10Y breakeven inflation', unit: '%', source: 'Federal Reserve Bank of St. Louis (FRED)', url: fredUrl('T10YIE'), group: 'INFLATION & JOBS', fetch: F('T10YIE') },
  { key: 'CPIAUCSL', label: 'US CPI, year on year', unit: '%', source: 'Bureau of Labor Statistics via FRED', url: fredUrl('CPIAUCSL'), group: 'INFLATION & JOBS', fetch: F('CPIAUCSL'), transform: 'yoy', dp: 1 },
  { key: 'PCEPILFE', label: 'Core PCE, year on year', unit: '%', source: 'Bureau of Economic Analysis via FRED', url: fredUrl('PCEPILFE'), group: 'INFLATION & JOBS', fetch: F('PCEPILFE'), transform: 'yoy', dp: 1 },
  { key: 'UNRATE', label: 'US unemployment rate', unit: '%', source: 'Bureau of Labor Statistics via FRED', url: fredUrl('UNRATE'), group: 'INFLATION & JOBS', fetch: F('UNRATE'), dp: 1 },
  { key: 'DTWEXBGS', label: 'Broad dollar index', unit: 'index', source: 'Federal Reserve Board via FRED', url: fredUrl('DTWEXBGS'), group: 'DOLLAR & CREDIT', fetch: F('DTWEXBGS') },
  { key: 'BAMLH0A0HYM2', label: 'US high-yield spread', unit: 'pp', source: 'ICE BofA via FRED', url: fredUrl('BAMLH0A0HYM2'), group: 'DOLLAR & CREDIT', fetch: F('BAMLH0A0HYM2') },
  { key: 'VIXCLS', label: 'VIX, official close', unit: 'index', source: 'Cboe via FRED', url: fredUrl('VIXCLS'), group: 'DOLLAR & CREDIT', fetch: F('VIXCLS') },
  { key: 'DCOILBRENTEU', label: 'Brent spot', unit: '$/bbl', source: 'U.S. EIA via FRED', url: fredUrl('DCOILBRENTEU'), group: 'ENERGY', fetch: F('DCOILBRENTEU') },
  { key: 'DCOILWTICO', label: 'WTI spot (Cushing)', unit: '$/bbl', source: 'U.S. EIA via FRED', url: fredUrl('DCOILWTICO'), group: 'ENERGY', fetch: F('DCOILWTICO') },
  { key: 'WCESTUS1', label: 'US crude stocks ex-SPR', unit: 'M bbl', source: 'U.S. EIA via FRED', url: fredUrl('WCESTUS1'), group: 'ENERGY', fetch: F('WCESTUS1'), dp: 1 },
  { key: 'ECB_DFR', label: 'ECB deposit rate', unit: '%', source: 'European Central Bank', url: ecbUrl('FM', 'D.U2.EUR.4F.KR.DFR.LEV'), group: 'EURO AREA', fetch: () => ecb('FM', 'D.U2.EUR.4F.KR.DFR.LEV') },
  { key: 'ECB_EURUSD', label: 'EUR/USD, ECB reference', unit: 'USD', source: 'European Central Bank', url: ecbUrl('EXR', 'D.USD.EUR.SP00.A'), group: 'EURO AREA', fetch: () => ecb('EXR', 'D.USD.EUR.SP00.A'), dp: 4 },
  { key: 'EA_HICP', label: 'Euro area HICP, year on year', unit: '%', source: 'Eurostat', url: 'https://ec.europa.eu/eurostat/databrowser/view/prc_hicp_minr/default/table', group: 'EURO AREA', fetch: () => eurostatHicp(), dp: 1 },
];

const r = (v: number, dp = 2) => Math.round(v * 10 ** dp) / 10 ** dp;

/** Year-on-year change of a monthly index: each month against the same month a year earlier. */
function yoy(obs: Obs[]): Obs[] {
  const byDate = new Map(obs);
  return obs.flatMap(([d, v]): Obs[] => {
    const prev = byDate.get(`${Number(d.slice(0, 4)) - 1}${d.slice(4)}`);
    return prev ? [[d, (v / prev - 1) * 100]] : [];
  });
}

export type MacroRow = {
  key: string;
  label: string;
  group: string;
  unit: string;
  value: number;
  date: string;
  prev: number | null;
  prevDate: string | null;
  change: number | null;
  /** Up to 60 latest observations, for a sparkline or a chart in an article. */
  history: Obs[];
  source: string;
  url: string;
};

async function inBatches<T, U>(items: T[], size: number, fn: (t: T) => Promise<U>): Promise<U[]> {
  const out: U[] = [];
  for (let i = 0; i < items.length; i += size) out.push(...(await Promise.all(items.slice(i, i + size).map(fn))));
  return out;
}

export async function macroBoard(): Promise<MacroRow[]> {
  const since = `${new Date().getUTCFullYear() - 2}-01-01`;
  // A few at a time: FRED turns away bursts.
  const res = await inBatches(MACRO, 4, async (def) => {
    let obs = await def.fetch(since);
    if (!obs || !obs.length) return null;
    if (def.transform === 'yoy') obs = yoy(obs);
    if (!obs.length) return null;
    const dp = def.dp ?? 2;
    const [date, value] = obs[obs.length - 1];
    const p = obs.length > 1 ? obs[obs.length - 2] : null;
    const row: MacroRow = {
      key: def.key,
      label: def.label,
      group: def.group,
      unit: def.unit,
      value: r(value, dp),
      date,
      prev: p ? r(p[1], dp) : null,
      prevDate: p ? p[0] : null,
      change: p ? r(value - p[1], dp) : null,
      history: obs.slice(-60).map(([d, v]): Obs => [d, r(v, dp)]),
      source: def.source,
      url: def.url,
    };
    return row;
  });
  return res.filter((x): x is MacroRow => !!x);
}

/* --- CFTC Commitments of Traders ------------------------------------------ */

type CotDef = { key: string; label: string; code: string; dataset: string; who: string; longF: string; shortF: string };

/** Speculators' net position: managed money for commodities, leveraged funds for financial futures. */
export const COT: CotDef[] = [
  { key: 'CL', label: 'WTI crude (NYMEX)', code: '067651', dataset: '72hh-3qpy', who: 'Managed money', longF: 'm_money_positions_long_all', shortF: 'm_money_positions_short_all' },
  { key: 'GC', label: 'Gold (COMEX)', code: '088691', dataset: '72hh-3qpy', who: 'Managed money', longF: 'm_money_positions_long_all', shortF: 'm_money_positions_short_all' },
  { key: '6E', label: 'Euro FX (CME)', code: '099741', dataset: 'gpe5-46if', who: 'Leveraged funds', longF: 'lev_money_positions_long', shortF: 'lev_money_positions_short' },
  { key: 'ZN', label: 'US 10-year note (CBOT)', code: '043602', dataset: 'gpe5-46if', who: 'Leveraged funds', longF: 'lev_money_positions_long', shortF: 'lev_money_positions_short' },
];

export type CotRow = {
  key: string;
  label: string;
  who: string;
  date: string;
  net: number;
  netChange: number | null;
  /** Share of the past year's weekly readings below this week's net, ties half. */
  pctile: number | null;
  openInterest: number | null;
  history: Obs[];
  source: string;
  url: string;
};

export async function cot(): Promise<CotRow[]> {
  const rows = await Promise.all(
    COT.map(async (d): Promise<CotRow | null> => {
      const url =
        `https://publicreporting.cftc.gov/resource/${d.dataset}.json?$where=cftc_contract_market_code='${d.code}'` +
        `&$order=report_date_as_yyyy_mm_dd%20DESC&$limit=53`;
      const txt = await getText(url, 21600);
      if (!txt) return null;
      let data: Record<string, string>[];
      try {
        data = JSON.parse(txt);
      } catch {
        return null;
      }
      const hist = data
        .map((x): Obs => [x.report_date_as_yyyy_mm_dd?.slice(0, 10), Number(x[d.longF]) - Number(x[d.shortF])])
        .filter((o) => o[0] && isNum(o[1]))
        .reverse();
      if (!hist.length) return null;
      const [date, net] = hist[hist.length - 1];
      const before = hist.slice(0, -1).map((o) => o[1]);
      const pct = before.length
        ? ((before.filter((v) => v < net).length + before.filter((v) => v === net).length / 2) / before.length) * 100
        : null;
      return {
        key: d.key,
        label: d.label,
        who: d.who,
        date,
        net,
        netChange: hist.length > 1 ? net - hist[hist.length - 2][1] : null,
        pctile: pct === null ? null : Math.round(pct),
        openInterest: Number(data[0].open_interest_all) || null,
        history: hist,
        source: 'CFTC Commitments of Traders',
        url: 'https://www.cftc.gov/MarketReports/CommitmentsofTraders/index.htm',
      };
    }),
  );
  return rows.filter((x): x is CotRow => !!x);
}
