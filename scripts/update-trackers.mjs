#!/usr/bin/env node
/**
 * Rebuilds `content/trackers/*.md` from primary sources.
 *
 * Every series here is fetched, never typed in and never estimated:
 *   FRED       — the St. Louis Fed's distribution of EIA, Treasury, BLS and
 *                Federal Reserve Board data.
 *   SEC EDGAR  — the XBRL company-concept API, i.e. figures the companies
 *                filed themselves.
 *   World Bank — SIPRI military expenditure and national accounts.
 *
 * Run it on a schedule. If a source is unreachable the script exits non-zero
 * and leaves the previous file alone, so a failed fetch can never silently
 * publish a stale number as a fresh one.
 */

import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const OUT = join(process.cwd(), 'content/trackers');
const UA = 'AI Capital Wire tracker bot (giladvisory@proton.me)';
const today = new Date().toISOString().slice(0, 10);

async function get(url, as = 'json') {
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`);
  return as === 'json' ? res.json() : res.text();
}

const yaml = (v) => JSON.stringify(v);

function write(slug, frontmatter, series, body) {
  const lines = Object.entries(frontmatter)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) =>
      v && typeof v === 'object'
        ? `${k}:\n${Object.entries(v)
            .map(([k2, v2]) => `  ${k2}: ${yaml(v2)}`)
            .join('\n')}`
        : `${k}: ${yaml(v)}`,
    );
  const rows = series.map(([d, n]) => `  - [${yaml(d)}, ${n}]`).join('\n');
  return writeFile(
    join(OUT, `${slug}.md`),
    `---\n${lines.join('\n')}\nseries:\n${rows}\n---\n\n${body.trim()}\n`,
    'utf8',
  );
}

/**
 * Reduces a FRED series to one observation per month. For daily series that
 * is the last quote of the month — a month-end figure every other publication
 * also quotes, rather than an average we invented.
 */
async function fred(id, months) {
  const csv = await get(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}`, 'text');
  const byMonth = new Map();

  for (const line of csv.trim().split('\n').slice(1)) {
    const [date, raw] = line.split(',');
    const value = Number.parseFloat(raw);
    if (!Number.isFinite(value)) continue;
    byMonth.set(date.slice(0, 7), [date, value]);
  }

  const series = [...byMonth.values()];
  if (series.length < 24) throw new Error(`FRED series ${id} came back implausibly short`);
  return months ? series.slice(-months) : series;
}

const round = (n, dp = 2) => Number(n.toFixed(dp));

// --- FRED-backed trackers --------------------------------------------------

const FRED_TRACKERS = [
  {
    slug: 'brent-crude',
    id: 'DCOILBRENTEU',
    months: 36,
    dp: 2,
    title: 'Brent crude',
    question:
      'What is the world actually paying for a barrel, and how much of the move is the Gulf rather than demand?',
    unit: 'USD / barrel',
    category: 'geopolitics-markets',
    sourceName: 'U.S. Energy Information Administration via FRED (DCOILBRENTEU)',
    sourceUrl: 'https://fred.stlouisfed.org/series/DCOILBRENTEU',
    method:
      'Europe Brent spot price FOB, published daily by the U.S. Energy Information ' +
      'Administration and distributed through FRED. We plot the last quoted price of each month ' +
      'for the past three years. No smoothing, no averaging, no adjustment.',
    body: `
Brent is the price against which roughly two thirds of the world's traded crude settles, which
makes it the cleanest single read on how markets are pricing supply risk in the Gulf, the Red Sea
and Russia.

The number on its own does not separate a geopolitical premium from ordinary demand. What it does
do is date the moves precisely, so a claim that a conflict "sent oil to $120" can be checked
against the month it supposedly happened.
`,
  },
  {
    slug: 'fed-funds-target',
    id: 'DFEDTARU',
    months: 72,
    dp: 2,
    title: 'Federal funds target rate',
    question: 'What is the Federal Reserve actually charging, as opposed to what it is signalling?',
    unit: '% upper limit',
    category: 'finance-markets',
    sourceName: 'Federal Reserve Board via FRED (DFEDTARU)',
    sourceUrl: 'https://fred.stlouisfed.org/series/DFEDTARU',
    method:
      'The upper limit of the FOMC target range for the federal funds rate, as set by the ' +
      'Federal Reserve Board, taken at the end of each month for the past six years. The ' +
      'upper limit is used because the Fed sets a range, not a point.',
    body: `
Almost every other price on this site is downstream of this one. The discount rate applied to a
technology company's earnings a decade out, the cost of carrying an oil inventory, the dollar's
pull on emerging-market debt — all of it moves when this line moves.

We track the target rather than the effective rate because the target is the decision. The
effective rate is the market's response to it, and conflating the two makes the Fed look like it
is reacting when it is acting.
`,
  },
  {
    slug: 'yield-curve-10y-2y',
    id: 'T10Y2Y',
    months: 72,
    dp: 2,
    reference: 0,
    referenceLabel: 'Inversion',
    title: 'Yield curve, 10-year minus 2-year',
    question: 'Is the bond market still pricing a recession?',
    unit: 'percentage points',
    category: 'finance-markets',
    sourceName: 'U.S. Department of the Treasury via FRED (T10Y2Y)',
    sourceUrl: 'https://fred.stlouisfed.org/series/T10Y2Y',
    method:
      'The 10-year constant-maturity Treasury yield minus the 2-year, published daily by the ' +
      'U.S. Treasury and distributed through FRED, taken at the end of each month for the past ' +
      'six years. Below the zero line the curve is inverted: investors are paid less to lend for ' +
      'ten years than for two.',
    body: `
An inverted curve has preceded every US recession since the 1960s, which is why it is quoted so
often. It is worth being precise about what that does and does not mean.

The signal is the inversion, not the recovery, and the lag between the two has run from six months
to two years. A curve that has just returned above zero is not an all-clear — historically it has
been closer to the opposite, because the steepening usually comes from the front end falling as
the Fed starts cutting into weakness.
`,
  },
  {
    slug: 'us-core-inflation',
    id: 'CPILFESL',
    months: 60,
    dp: 2,
    transform: 'yoy',
    reference: 2,
    referenceLabel: 'Fed target',
    title: 'US core inflation',
    question: 'How far is the Fed from the one number that governs its decisions?',
    unit: '% year on year',
    category: 'finance-markets',
    sourceName: 'U.S. Bureau of Labor Statistics via FRED (CPILFESL)',
    sourceUrl: 'https://fred.stlouisfed.org/series/CPILFESL',
    method:
      'Consumer Price Index for All Urban Consumers, all items less food and energy, seasonally ' +
      'adjusted, published monthly by the Bureau of Labor Statistics. We compute the change ' +
      'against the same month a year earlier from the published index level — the standard ' +
      'year-on-year calculation, shown here so it can be reproduced.',
    body: `
Core strips out food and energy, which is exactly why it matters for rate decisions and exactly
why it feels wrong to anyone who buys groceries and fills a tank. Both things are true. The
exclusion is not a claim that those prices do not count; it is an attempt to see the trend
underneath the part that swings on weather and war.

For a site that spends most of its time on oil and conflict, this is the honest counterweight: the
number the Fed is actually steering by does not contain the commodity shock directly, only its
slow bleed into everything else.
`,
  },
  {
    slug: 'eu-natural-gas',
    id: 'PNGASEUUSDM',
    months: 60,
    dp: 2,
    title: 'European natural gas',
    question: 'What is Europe paying to keep the lights on and the factories running?',
    unit: 'USD / million BTU',
    category: 'geopolitics-markets',
    sourceName: 'International Monetary Fund via FRED (PNGASEUUSDM)',
    sourceUrl: 'https://fred.stlouisfed.org/series/PNGASEUUSDM',
    method:
      'Global price of natural gas delivered to Europe, in US dollars per million British thermal ' +
      'units, compiled monthly by the International Monetary Fund and distributed through FRED. ' +
      'Monthly observations for the past five years.',
    body: `
Gas is where European energy policy, Russian pipeline politics and American LNG export capacity
meet a number. It is also the input that decides whether German chemicals and Dutch fertiliser are
competitive with the Gulf and the US Gulf Coast in any given quarter.

Read it against Brent rather than on its own. Oil and gas decoupled in Europe after 2022, and the
gap between the two lines is a better description of the continent's industrial problem than
either line alone.
`,
  },
  {
    slug: 'dollar-index',
    id: 'DTWEXBGS',
    months: 60,
    dp: 2,
    title: 'US dollar, broad index',
    question: 'How much is the dollar tightening or loosening conditions for everyone else?',
    unit: 'index, Jan 2006 = 100',
    category: 'finance-markets',
    sourceName: 'Federal Reserve Board via FRED (DTWEXBGS)',
    sourceUrl: 'https://fred.stlouisfed.org/series/DTWEXBGS',
    method:
      'The Federal Reserve Board\u2019s nominal broad US dollar index, which weights the dollar ' +
      'against the currencies of the United States\u2019 largest trading partners, taken at the ' +
      'end of each month for the past five years. Indexed to January 2006 = 100.',
    body: `
Commodities are priced in dollars and much of the developing world borrows in them, so this index
is the transmission belt between American monetary policy and everybody else's financial
conditions. A rising dollar makes oil more expensive for a country that does not earn dollars,
and makes its existing debt harder to service at the same time.

We use the Fed's broad index rather than the more widely quoted DXY. DXY is dominated by the euro
and yen and says little about the emerging markets where the dollar actually bites.
`,
  },
];

async function fredTracker(t) {
  let series = await fred(t.id, t.transform === 'yoy' ? undefined : t.months);

  if (t.transform === 'yoy') {
    const yoy = [];
    for (let i = 12; i < series.length; i += 1) {
      const [date, value] = series[i];
      const year_ago = series[i - 12][1];
      if (year_ago) yoy.push([date, round((value / year_ago - 1) * 100, t.dp)]);
    }
    series = yoy.slice(-t.months);
  } else {
    series = series.map(([d, v]) => [d, round(v, t.dp)]);
  }

  await write(
    t.slug,
    {
      title: t.title,
      question: t.question,
      unit: t.unit,
      category: t.category,
      updated: series[series.length - 1][0],
      method: t.method,
      reference: t.reference,
      referenceLabel: t.referenceLabel,
      source: { name: t.sourceName, url: t.sourceUrl, retrieved: today },
    },
    series,
    t.body,
  );

  console.log(`${t.slug}: ${series.length} points, latest ${series.at(-1).join(' = ')}`);
}

// --- Hyperscaler capex -----------------------------------------------------

const HYPERSCALERS = [
  { name: 'Microsoft', cik: '0000789019', concept: 'PaymentsToAcquirePropertyPlantAndEquipment' },
  { name: 'Alphabet', cik: '0001652044', concept: 'PaymentsToAcquirePropertyPlantAndEquipment' },
  { name: 'Meta', cik: '0001326801', concept: 'PaymentsToAcquirePropertyPlantAndEquipment' },
  { name: 'Amazon', cik: '0001018724', concept: 'PaymentsToAcquireProductiveAssets' },
];

async function capex() {
  const perQuarter = new Map();

  for (const company of HYPERSCALERS) {
    const data = await get(
      `https://data.sec.gov/api/xbrl/companyconcept/CIK${company.cik}/us-gaap/${company.concept}.json`,
    );

    for (const fact of data.units.USD) {
      // First quarter only. These four run different fiscal years — Microsoft's
      // ends in June, Amazon's in December — so their annual figures are not
      // comparable. Q1 is the one period the SEC derives on the same calendar
      // basis for all four, because it is the only quarter a 10-Q reports as a
      // standalone three months rather than year-to-date.
      if (!/^CY\d{4}Q1$/.test(fact.frame ?? '')) continue;
      if (!perQuarter.has(fact.frame)) perQuarter.set(fact.frame, new Map());
      perQuarter.get(fact.frame).set(company.name, fact.val);
    }
  }

  // A year is only publishable once all four have filed, otherwise the total
  // would fall simply because someone reports late.
  const quarters = [...perQuarter.entries()]
    .filter(([, vals]) => vals.size === HYPERSCALERS.length)
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-12);

  if (quarters.length < 5) throw new Error('SEC returned too few complete quarters');

  const series = quarters.map(([frame, vals]) => [
    `${frame.slice(2, 6)}-03-31`,
    round([...vals.values()].reduce((a, b) => a + b, 0) / 1e9, 1),
  ]);

  await write(
    'hyperscaler-capex',
    {
      title: 'Hyperscaler capital expenditure, first quarter',
      question:
        'How much cash are Microsoft, Alphabet, Amazon and Meta actually putting into the buildout?',
      unit: 'USD billion, Q1',
      category: 'artificial-intelligence',
      updated: series[series.length - 1][0],
      method:
        'Combined purchases of property and equipment reported by Microsoft, Alphabet, Meta ' +
        '(PaymentsToAcquirePropertyPlantAndEquipment) and Amazon (PaymentsToAcquireProductiveAssets) ' +
        'in their own SEC filings, read from the SEC XBRL company-concept API. We compare the ' +
        'first calendar quarter of each year, and only that quarter: these companies run different ' +
        'fiscal years, so their annual totals do not line up, and Q1 is the one period all four ' +
        'report on the same three-month calendar basis. A year is plotted only once all four have ' +
        'filed. This is total capex, not an AI-only figure — no public filing breaks out AI spend, ' +
        'and we will not estimate one.',
      source: {
        name: 'SEC EDGAR XBRL company facts (10-Q and 10-K filings)',
        url: 'https://www.sec.gov/edgar/sec-api-documentation',
        retrieved: today,
      },
    },
    series,
    `
This is the capital cycle behind the AI trade, measured in cash that has already left the building
rather than in guidance. It is the number revenue has to service eventually, and the one that turns
a story about demand into a depreciation schedule.

Two caveats, stated here rather than buried. These companies do not disclose an AI-only capex line,
so this is total property and equipment spend: it rose with AI, but it is not exclusively AI, and
anyone quoting it as such is adding a precision the filings do not contain. And because it is a
first-quarter comparison, it tracks the trajectory of the buildout, not its annual total.
`,
  );

  console.log(`hyperscaler-capex: ${series.length} years of Q1, latest ${series.at(-1).join(' = ')}`);
}

// --- European NATO defence spending ----------------------------------------

/** The 29 European members of NATO. Iceland has no armed forces and is excluded. */
const NATO_EUROPE =
  'ALB;BEL;BGR;HRV;CZE;DNK;EST;FIN;FRA;DEU;GRC;HUN;ITA;LVA;LTU;LUX;MNE;NLD;MKD;NOR;POL;PRT;ROU;SVK;SVN;ESP;SWE;TUR;GBR';

async function worldBank(indicator) {
  const [meta, rows] = await get(
    `https://api.worldbank.org/v2/country/${NATO_EUROPE}/indicator/${indicator}` +
      '?format=json&per_page=4000&date=2014:2026',
  );
  if (!rows) throw new Error(`World Bank returned no rows for ${indicator}`);

  const byYear = new Map();
  for (const row of rows) {
    if (row.value === null) continue;
    if (!byYear.has(row.date)) byYear.set(row.date, new Map());
    byYear.get(row.date).set(row.countryiso3code, row.value);
  }
  return { byYear, lastUpdated: meta.lastupdated };
}

async function nato() {
  const spend = await worldBank('MS.MIL.XPND.CD');
  const gdp = await worldBank('NY.GDP.MKTP.CD');

  const members = NATO_EUROPE.split(';');
  const series = [];

  for (const [year, spendByCountry] of [...spend.byYear].sort(([a], [b]) => a.localeCompare(b))) {
    const gdpByCountry = gdp.byYear.get(year);
    // Only publish a year in which every member reports both figures. A
    // partial year would show the alliance spending less simply because a
    // country had not filed.
    if (!gdpByCountry) continue;
    if (!members.every((m) => spendByCountry.has(m) && gdpByCountry.has(m))) continue;

    const totalSpend = members.reduce((sum, m) => sum + spendByCountry.get(m), 0);
    const totalGdp = members.reduce((sum, m) => sum + gdpByCountry.get(m), 0);
    series.push([`${year}-12-31`, round((totalSpend / totalGdp) * 100, 2)]);
  }

  if (series.length < 5) throw new Error('World Bank returned too few complete NATO years');

  await write(
    'nato-europe-defence-spending',
    {
      title: 'European NATO defence spending',
      question: 'Is Europe actually rearming, or only announcing it?',
      unit: '% of combined GDP',
      category: 'geopolitics-markets',
      updated: series[series.length - 1][0],
      reference: 2,
      referenceLabel: 'The 2% pledge',
      method:
        'Combined military expenditure of the 29 European members of NATO divided by their ' +
        'combined GDP, both in current US dollars. Spending is SIPRI data and GDP is national ' +
        'accounts data, each retrieved from the World Bank API (MS.MIL.XPND.CD and ' +
        'NY.GDP.MKTP.CD). Iceland is excluded because it has no armed forces. A year is plotted ' +
        'only when all 29 report both figures. This is an aggregate ratio, not an average of ' +
        'national ratios: it weights each country by the size of its economy, which is why it ' +
        'sits below the figure you get by averaging the individual percentages.',
      source: {
        name: 'SIPRI and national accounts via the World Bank API',
        url: 'https://data.worldbank.org/indicator/MS.MIL.XPND.GD.ZS',
        retrieved: today,
      },
    },
    series,
    `
Every European government has now promised to spend more on defence. This is the number that says
whether the money moved, and it is deliberately unflattering: because it divides total spending by
total GDP, the large economies that have been slowest to rearm pull it down, which is the honest
picture of the alliance rather than the encouraging one.

The lag matters and we would rather state it than hide it. SIPRI's figures are compiled from
audited national budgets, so the most recent complete year here trails the present by roughly two
years. Announcements made since then — and there have been many — are not in this line yet. That
is the point of keeping it: in two years it will show which of them were real.
`,
  );

  console.log(
    `nato-europe-defence-spending: ${series.length} years, latest ${series.at(-1).join(' = ')}` +
      ` (World Bank last updated ${spend.lastUpdated})`,
  );
}

// --- Run -------------------------------------------------------------------

await mkdir(OUT, { recursive: true });
for (const tracker of FRED_TRACKERS) await fredTracker(tracker);
await capex();
await nato();
