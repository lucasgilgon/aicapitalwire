import fallback from '@/data/terminal/capex.json';

/**
 * Capital expenditure from the companies' own filings, via SEC EDGAR's XBRL
 * API: "purchases of property and equipment" in the cash-flow statement.
 *
 * Filings report cash flow year-to-date, so most quarters are not in them as
 * such: Q2 is the half-year minus Q1, Q4 the fiscal year minus nine months.
 * Quarters are labelled by the calendar quarter they end in, so Microsoft's
 * fiscal Q1 (July-September) lines up with everyone else's Q3.
 */

/** The identification the site's tracker bot already sends: SEC asks automated clients to name themselves. */
export const USER_AGENT = 'AI Capital Wire tracker bot (giladvisory@proton.me)';

type Fact = { start?: string; end: string; val: number; accn: string; fy: number; fp: string; form: string; filed: string };

type Co = { ticker: string; cik: number; concept: string };

/** The aggregate: the three hyperscalers that report the same line every quarter. */
export const HYPERSCALERS: Co[] = [
  { ticker: 'MSFT', cik: 789019, concept: 'PaymentsToAcquirePropertyPlantAndEquipment' },
  { ticker: 'GOOGL', cik: 1652044, concept: 'PaymentsToAcquirePropertyPlantAndEquipment' },
  { ticker: 'META', cik: 1326801, concept: 'PaymentsToAcquirePropertyPlantAndEquipment' },
];

/** Shown on their own, by fiscal year: Amazon's line includes finance leases, Nvidia is a supplier, not a buyer of compute. */
export const ANNUAL: Co[] = [
  { ticker: 'AMZN', cik: 1018724, concept: 'PaymentsToAcquireProductiveAssets' },
  { ticker: 'NVDA', cik: 1045810, concept: 'PaymentsToAcquireProductiveAssets' },
];

const pad = (cik: number) => String(cik).padStart(10, '0');
const filingUrl = (cik: number, accn: string) =>
  `https://www.sec.gov/Archives/edgar/data/${cik}/${accn.replace(/-/g, '')}/`;
const days = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86400000;
const B = (v: number) => Math.round((v / 1e9) * 100) / 100;

async function facts(co: Co): Promise<Fact[] | null> {
  try {
    const res = await fetch(
      `https://data.sec.gov/api/xbrl/companyconcept/CIK${pad(co.cik)}/us-gaap/${co.concept}.json`,
      {
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
        next: { revalidate: 21600 },
        signal: AbortSignal.timeout(10000),
      },
    );
    if (!res.ok) return null;
    const json = await res.json();
    const usd: Fact[] = json?.units?.USD ?? [];
    return usd.filter((f) => f.start && /^10-[QK]/.test(f.form));
  } catch {
    return null;
  }
}

export type CapexQuarter = { q: string; capexB: number; filed: string; url: string };

/** Three-month capex by period end, derived from year-to-date facts where needed. Latest filing wins. */
function quarterly(co: Co, fs: Fact[]): CapexQuarter[] {
  // Latest filed value for each (start, end) span.
  const span = new Map<string, Fact>();
  for (const f of fs) {
    const k = `${f.start}|${f.end}`;
    const prev = span.get(k);
    if (!prev || prev.filed < f.filed) span.set(k, f);
  }
  const all = [...span.values()];
  const out = new Map<string, CapexQuarter>();
  const put = (end: string, val: number, f: Fact) => {
    if (val <= 0) return;
    const cur = out.get(end);
    if (!cur || cur.filed < f.filed) out.set(end, { q: end, capexB: B(val), filed: f.filed, url: filingUrl(co.cik, f.accn) });
  };

  for (const f of all) {
    const len = days(f.start!, f.end);
    if (len > 80 && len < 100) {
      put(f.end, f.val, f);
      continue;
    }
    // A year-to-date figure: subtract the year-to-date one quarter shorter, same start.
    const shorter = all
      .filter((g) => g.start === f.start && g.end < f.end && days(g.end, f.end) > 80 && days(g.end, f.end) < 100)
      .sort((a, b) => (a.end < b.end ? 1 : -1))[0];
    if (shorter) put(f.end, f.val - shorter.val, f);
  }
  return [...out.values()].sort((a, b) => (a.q < b.q ? -1 : 1));
}

export type CapexAnnual = { fy: string; end: string; capexB: number; form: string; filed: string; url: string };

function annual(co: Co, fs: Fact[]): CapexAnnual | null {
  const fy = fs
    .filter((f) => f.form.startsWith('10-K') && days(f.start!, f.end) > 350 && days(f.start!, f.end) < 380)
    .sort((a, b) => (a.end < b.end ? -1 : a.end > b.end ? 1 : a.filed < b.filed ? -1 : 1));
  const last = fy[fy.length - 1];
  if (!last) return null;
  return {
    fy: last.end.slice(0, 4),
    end: last.end,
    capexB: B(last.val),
    form: last.form,
    filed: last.filed,
    url: filingUrl(co.cik, last.accn),
  };
}

const edgarCompany = (cik: number) =>
  `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${pad(cik)}&type=10-&dateb=&owner=include&count=40`;

export async function capex() {
  const [hs, an] = await Promise.all([
    Promise.all(HYPERSCALERS.map(facts)),
    Promise.all(ANNUAL.map(facts)),
  ]);

  const companies: Record<string, CapexQuarter[]> = {};
  HYPERSCALERS.forEach((co, i) => {
    const f = hs[i];
    if (f) companies[co.ticker] = quarterly(co, f).slice(-12);
  });
  const annualOut: Record<string, CapexAnnual> = {};
  ANNUAL.forEach((co, i) => {
    const f = an[i];
    const a = f ? annual(co, f) : null;
    if (a) annualOut[co.ticker] = a;
  });

  const live = HYPERSCALERS.every((co) => companies[co.ticker]?.length);
  if (!live) {
    // EDGAR unreachable: fall back to the bundled extract, dated as such.
    const fc = fallback.companies as Record<string, { q: string; capexB: number }[]>;
    for (const co of HYPERSCALERS) {
      companies[co.ticker] = (fc[co.ticker] ?? []).map((r) => ({ ...r, filed: '', url: edgarCompany(co.cik) }));
    }
    for (const co of ANNUAL) {
      const last = fc[co.ticker]?.[fc[co.ticker].length - 1];
      if (last && !annualOut[co.ticker]) {
        annualOut[co.ticker] = { fy: last.q.slice(0, 4), end: last.q, capexB: last.capexB, form: '10-K', filed: '', url: edgarCompany(co.cik) };
      }
    }
  }

  return {
    asOf: new Date().toISOString().slice(0, 10),
    source: live ? 'SEC EDGAR XBRL (10-K/10-Q)' : `SEC EDGAR XBRL, extract of ${fallback.asOf}`,
    measure: 'Purchases of property and equipment, cash-flow statement, $B',
    aggregate: HYPERSCALERS.map((c) => c.ticker),
    companies,
    annual: annualOut,
  };
}
