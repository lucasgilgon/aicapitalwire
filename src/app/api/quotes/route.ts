import { instruments, type Quote, type QuotesPayload } from '@/lib/markets';
import { fetchAll } from '@/lib/terminal/yahoo';

/**
 * Delayed quotes for the market tape under the masthead and for ACW://TERMINAL,
 * from Yahoo Finance's public chart endpoint. No API key, and nothing leaves
 * the reader's browser for a third party: the server asks Yahoo, the page only
 * ever talks to this route.
 *
 * Cached for a minute and shared by every reader, so the site makes at most
 * one round of requests to Yahoo a minute however much traffic it gets.
 */

export const dynamic = 'force-static';
export const revalidate = 60;

export async function GET() {
  const data = await fetchAll(instruments.map((i) => i.symbol));

  const quotes: Record<string, Quote> = {};
  for (const i of instruments) {
    const d = data[i.symbol];
    if (!d) continue;
    quotes[i.symbol] = {
      price: d.price,
      chg: d.chg,
      chgPct: d.chgPct,
      prevClose: d.prevClose,
      open: d.open,
      dayHigh: d.dayHigh,
      dayLow: d.dayLow,
      state: d.state,
      currency: d.currency,
      time: d.time,
    };
  }

  const body: QuotesPayload = { asOf: new Date().toISOString(), source: 'yahoo-finance', quotes };
  return Response.json(body, { status: Object.keys(quotes).length ? 200 : 503 });
}
