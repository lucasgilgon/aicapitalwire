/**
 * Yahoo Finance's public chart endpoint, read from the server only. One call
 * per symbol returns the live quote and a year of daily closes, which is all
 * the terminal needs: the price, the day's change, the 1M sparkline, the 1Y
 * weekly chart and the GPR percentiles all come out of the same response.
 *
 * Responses are kept in Next's data cache, so every route that asks for the
 * same symbol within the window shares one request to Yahoo.
 */

const CHART = 'https://query1.finance.yahoo.com/v8/finance/chart/';
const SEARCH = 'https://query1.finance.yahoo.com/v1/finance/search';
const HEADERS = { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' };

export const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
/** Yahoo reports a missing day high or volume as 0, not as null. */
const pos = (v: unknown) => (isNum(v) && v !== 0 ? v : null);
const round = (v: number | null, dp = 4) => (v === null ? null : Math.round(v * 10 ** dp) / 10 ** dp);

export type Daily = {
  symbol: string;
  price: number;
  prevClose: number | null;
  chg: number | null;
  chgPct: number | null;
  open: number | null;
  dayHigh: number | null;
  dayLow: number | null;
  w52High: number | null;
  w52Low: number | null;
  volume: number | null;
  currency: string | null;
  exchange: string | null;
  state: string | null;
  /** Unix seconds of the last trade. */
  time: number | null;
  /** Daily closes, oldest first, gaps removed. */
  closes: number[];
  /** Unix seconds of each close in `closes`. */
  times: number[];
};

type Meta = Record<string, unknown>;

type Period = { start?: number; end?: number };

/** The chart endpoint gives the session windows, not the state: work it out from the clock. */
function sessionOf(tp: unknown): string | null {
  const p = tp as { pre?: Period; regular?: Period; post?: Period } | undefined;
  if (!p?.regular) return null;
  const now = Date.now() / 1000;
  const inside = (x?: Period) => !!x && isNum(x.start) && isNum(x.end) && now >= x.start && now < x.end;
  if (inside(p.regular)) return 'REGULAR';
  if (inside(p.pre)) return 'PRE';
  if (inside(p.post)) return 'POST';
  return 'CLOSED';
}

export async function fetchDaily(symbol: string, revalidate = 60): Promise<Daily | null> {
  try {
    const res = await fetch(`${CHART}${encodeURIComponent(symbol)}?range=1y&interval=1d`, {
      headers: HEADERS,
      next: { revalidate },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const json = await res.json();
    const r = json?.chart?.result?.[0];
    const meta: Meta | undefined = r?.meta;
    if (!meta || !isNum(meta.regularMarketPrice)) return null;

    const q = r.indicators?.quote?.[0] ?? {};
    const rawCloses: unknown[] = q.close ?? [];
    const stamps: unknown[] = r.timestamp ?? [];
    const closes: number[] = [];
    const times: number[] = [];
    rawCloses.forEach((c, i) => {
      if (isNum(c)) {
        closes.push(c);
        times.push(isNum(stamps[i]) ? stamps[i] : 0);
      }
    });
    const price = meta.regularMarketPrice;

    // Today's bar is the last one in the series.
    const n = rawCloses.length - 1;
    const at = (arr: unknown[] | undefined) => (arr && n >= 0 ? pos(arr[n]) : null);

    let chgPct = isNum(meta.regularMarketChangePercent) ? meta.regularMarketChangePercent : null;
    let prevClose = pos(meta.previousClose);
    if (prevClose === null && chgPct !== null) prevClose = price / (1 + chgPct / 100);
    if (prevClose === null && closes.length > 1) prevClose = closes[closes.length - 2];
    if (chgPct === null && prevClose) chgPct = ((price - prevClose) / prevClose) * 100;

    return {
      symbol,
      price,
      prevClose: round(prevClose),
      chg: prevClose === null ? null : round(price - prevClose),
      chgPct: round(chgPct),
      open: at(q.open),
      dayHigh: pos(meta.regularMarketDayHigh) ?? at(q.high),
      dayLow: pos(meta.regularMarketDayLow) ?? at(q.low),
      w52High: pos(meta.fiftyTwoWeekHigh),
      w52Low: pos(meta.fiftyTwoWeekLow),
      volume: pos(meta.regularMarketVolume),
      currency: typeof meta.currency === 'string' ? meta.currency : null,
      exchange: typeof meta.fullExchangeName === 'string' ? meta.fullExchangeName : null,
      state: typeof meta.marketState === 'string' ? meta.marketState : sessionOf(meta.currentTradingPeriod),
      time: isNum(meta.regularMarketTime) ? meta.regularMarketTime : null,
      closes,
      times,
    };
  } catch {
    return null;
  }
}

export async function fetchAll(symbols: string[], revalidate = 60) {
  const out = await Promise.all(symbols.map((s) => fetchDaily(s, revalidate)));
  const map: Record<string, Daily> = {};
  out.forEach((d) => {
    if (d) map[d.symbol] = d;
  });
  return map;
}

export type Headline = { ticker: string; title: string; url: string; summary: string; time: number | null };

/** Latest headlines Yahoo files under a ticker. Only Yahoo-hosted links are kept. */
export async function fetchNews(ticker: string, count = 4): Promise<Headline[]> {
  try {
    const res = await fetch(`${SEARCH}?q=${encodeURIComponent(ticker)}&quotesCount=0&newsCount=${count}`, {
      headers: HEADERS,
      next: { revalidate: 900 },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return [];
    const json = await res.json();
    const items: Record<string, unknown>[] = Array.isArray(json?.news) ? json.news : [];
    return items.flatMap((n) => {
      const title = typeof n.title === 'string' ? n.title : '';
      const url = typeof n.link === 'string' ? n.link : '';
      if (!title || !/^https:\/\/([a-z0-9-]+\.)*yahoo\.com\//.test(url)) return [];
      const publisher = typeof n.publisher === 'string' ? n.publisher : 'Yahoo Finance';
      return [{ ticker, title, url, summary: publisher, time: isNum(n.providerPublishTime) ? n.providerPublishTime : null }];
    });
  } catch {
    return [];
  }
}
