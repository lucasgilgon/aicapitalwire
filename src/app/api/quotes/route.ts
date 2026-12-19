import { instruments, type Quote, type QuotesPayload } from '@/lib/markets';

/**
 * Delayed quotes for the market tape, from Yahoo Finance's public chart
 * endpoint. No API key, and nothing leaves the reader's browser for a third
 * party: the server asks Yahoo, the page only ever talks to this route.
 *
 * Cached for a minute and shared by every reader, so the site makes at most
 * one round of requests to Yahoo a minute however much traffic it gets.
 */

export const dynamic = 'force-static';
export const revalidate = 60;

const CHART = 'https://query1.finance.yahoo.com/v8/finance/chart/';

type ChartMeta = {
  regularMarketPrice?: number;
  regularMarketChangePercent?: number;
  chartPreviousClose?: number;
  previousClose?: number;
  currency?: string;
};

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

async function fetchQuote(symbol: string): Promise<Quote | null> {
  try {
    const res = await fetch(`${CHART}${encodeURIComponent(symbol)}?range=1d&interval=1d`, {
      headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },
      next: { revalidate: 60 },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const json = await res.json();
    const meta: ChartMeta | undefined = json?.chart?.result?.[0]?.meta;
    if (!meta || !isNum(meta.regularMarketPrice)) return null;

    const price = meta.regularMarketPrice;
    const prev = isNum(meta.previousClose) ? meta.previousClose : meta.chartPreviousClose;
    const chgPct = isNum(meta.regularMarketChangePercent)
      ? meta.regularMarketChangePercent
      : isNum(prev) && prev !== 0
        ? ((price - prev) / prev) * 100
        : null;

    return { price, chgPct, currency: meta.currency ?? null };
  } catch {
    return null;
  }
}

export async function GET() {
  const results = await Promise.all(instruments.map((i) => fetchQuote(i.symbol)));

  const quotes: Record<string, Quote> = {};
  instruments.forEach((i, n) => {
    const q = results[n];
    if (q) quotes[i.symbol] = q;
  });

  const body: QuotesPayload = { asOf: new Date().toISOString(), quotes };
  return Response.json(body, {
    status: Object.keys(quotes).length ? 200 : 503,
  });
}
