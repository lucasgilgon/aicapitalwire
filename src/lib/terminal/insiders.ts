import * as cheerio from 'cheerio';
import { USER_AGENT } from './sec';
import { groups } from './universe';

/**
 * Insider trades from SEC Form 4: the reports directors and officers must
 * file within two business days of buying or selling their company's stock.
 * Only open-market purchases (code P) and sales (code S) are kept; grants,
 * option exercises and tax withholding are compensation, not a view on the
 * stock. Sales under a pre-arranged 10b5-1 plan are flagged as such, since
 * they were scheduled months earlier.
 */

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const REVALIDATE = 21600;

/** ADRs (TSMC, ASML) file 20-F and 6-K, not Form 4. */
const COVERED = [...groups.AI_SEMIS, ...groups.DEFENSE, 'XOM'].filter((t) => !['TSM', 'ASML'].includes(t));

async function sec(url: string, as: 'json' | 'text') {
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT },
      next: { revalidate: REVALIDATE },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return null;
    return as === 'json' ? res.json() : res.text();
  } catch {
    return null;
  }
}

export type InsiderTrade = {
  ticker: string;
  owner: string;
  role: string;
  date: string;
  filed: string;
  side: 'BUY' | 'SELL';
  shares: number;
  price: number | null;
  valueUSD: number | null;
  plan10b5_1: boolean;
  url: string;
};

function parse(xml: string, ticker: string, filed: string, url: string): InsiderTrade[] {
  const $ = cheerio.load(xml, { xmlMode: true });
  const owner = $('reportingOwner rptOwnerName').first().text().trim();
  const rel = $('reportingOwnerRelationship').first();
  const role =
    rel.find('officerTitle').text().trim() ||
    (rel.find('isDirector').text().trim() === '1' || rel.find('isDirector').text().trim() === 'true'
      ? 'Director'
      : rel.find('isTenPercentOwner').text().trim() === '1'
        ? '10% owner'
        : 'Insider');
  const plan = ['1', 'true'].includes($('aff10b5One').first().text().trim());

  // One filing often reports a sale in several lots at different prices: add them up.
  const agg: Record<'P' | 'S', { shares: number; value: number; priced: boolean; date: string }> = {
    P: { shares: 0, value: 0, priced: true, date: '' },
    S: { shares: 0, value: 0, priced: true, date: '' },
  };
  $('nonDerivativeTable nonDerivativeTransaction').each((_, el) => {
    const t = $(el);
    const code = t.find('transactionCoding transactionCode').text().trim();
    if (code !== 'P' && code !== 'S') return;
    const shares = Number(t.find('transactionShares value').text().trim());
    const price = Number(t.find('transactionPricePerShare value').text().trim());
    if (!Number.isFinite(shares) || shares <= 0) return;
    const a = agg[code];
    a.shares += shares;
    if (Number.isFinite(price) && price > 0) a.value += shares * price;
    else a.priced = false;
    const d = t.find('transactionDate value').text().trim();
    if (d > a.date) a.date = d;
  });

  return (['P', 'S'] as const).flatMap((code): InsiderTrade[] => {
    const a = agg[code];
    if (!a.shares) return [];
    return [
      {
        ticker,
        owner,
        role,
        date: a.date || filed,
        filed,
        side: code === 'P' ? 'BUY' : 'SELL',
        shares: a.shares,
        price: a.priced && a.value ? Math.round((a.value / a.shares) * 100) / 100 : null,
        valueUSD: a.priced && a.value ? Math.round(a.value) : null,
        plan10b5_1: plan,
        url,
      },
    ];
  });
}

export async function insiderTrades({ days = 45, perCompany = 3 } = {}) {
  const map = (await sec('https://www.sec.gov/files/company_tickers.json', 'json')) as Record<
    string,
    { ticker: string; cik_str: number }
  > | null;
  if (!map) return null;
  const cik = new Map(Object.values(map).map((c) => [c.ticker.toUpperCase(), c.cik_str]));
  const since = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);

  const trades: InsiderTrade[] = [];
  let checked = 0;
  for (const ticker of COVERED) {
    const id = cik.get(ticker);
    if (!id) continue;
    await sleep(120); // well inside the SEC's 10 requests a second
    const sub = await sec(`https://data.sec.gov/submissions/CIK${String(id).padStart(10, '0')}.json`, 'json');
    const r = sub?.filings?.recent;
    if (!r) continue;
    checked++;
    let n = 0;
    for (let i = 0; i < r.form.length && n < perCompany; i++) {
      if (r.form[i] !== '4' || r.filingDate[i] < since) continue;
      n++;
      const folder = `https://www.sec.gov/Archives/edgar/data/${id}/${String(r.accessionNumber[i]).replace(/-/g, '')}`;
      // primaryDocument points at the XSL-rendered page; the raw XML sits beside it.
      const file = String(r.primaryDocument[i]).replace(/^xsl[^/]+\//, '');
      await sleep(120);
      const xml = await sec(`${folder}/${file}`, 'text');
      if (xml) trades.push(...parse(xml, ticker, r.filingDate[i], `${folder}/${r.primaryDocument[i]}`));
    }
  }

  trades.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : (b.valueUSD ?? 0) - (a.valueUSD ?? 0)));
  return {
    since,
    companies: checked,
    source: 'SEC EDGAR, Form 4',
    trades: trades.slice(0, 25),
  };
}
