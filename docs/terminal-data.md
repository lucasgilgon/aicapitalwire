# ACW://TERMINAL — data sources

The terminal at `/terminal/` is a static app (`public/terminal/`). Every
figure it shows is built on the server from the source that publishes it, and
the same JSON files can be read by the newsroom for articles. Each figure
carries its own date and a link to where it was published.

| File | What | Source | Refreshed |
| --- | --- | --- | --- |
| `/api/quotes/` | Prices of the 33 instruments | Yahoo Finance (delayed) | 1 min |
| `/terminal/data/market_snapshot.json` | Quotes, 1M closes, per-instrument last-trade time | Yahoo Finance | 5 min |
| `/terminal/data/history_1y.json` | Weekly closes, 1 year | Yahoo Finance | 5 min |
| `/terminal/data/gpr.json` | ACW GPR gauge inputs and method | Yahoo Finance | 5 min |
| `/terminal/data/brief.json` | Daily brief, written from the figures above | derived | 5 min |
| `/terminal/data/news.json` | Headlines per ticker | Yahoo Finance News | 15 min |
| `/terminal/data/capex.json` | Hyperscaler capex by calendar quarter; Amazon and Nvidia by fiscal year | SEC EDGAR XBRL (10-Q/10-K) | 6 h |
| `/terminal/data/official.json` | Rates, curve, inflation, jobs, dollar, credit, oil, inventories; ECB rates; euro area HICP; CFTC positioning; Form 4 insider trades | FRED (Fed, Treasury, BLS, BEA, EIA), ECB, Eurostat, CFTC, SEC EDGAR | 6 h |
| `/terminal/data/infra.json` | AI data-centre projects: operator, location, power, money, status, dates, related companies; each value with its document and history | `content/infra/proyectos.json`, written by the office in reviewable PRs from issuers' documents (same file as `/ai-infrastructure/`) | on merge |
| `/api/feed/`, `/terminal/data/articles.json` | Our latest articles | `content/articles` | 5 min |
| `cofer.json`, IMF WEO (in the snapshot) | Reserve currency shares, IMF forecasts | IMF (files in `src/data/terminal/`) | by hand, quarterly |

Code: `src/lib/terminal/` (`yahoo.ts`, `sec.ts`, `official.ts`, `insiders.ts`, `build.ts`).

## FRED_API_KEY

The US series in `official.json` (Fed funds, Treasuries, CPI, core PCE,
unemployment, broad dollar, high-yield spread, VIX close, Brent and WTI spot,
crude inventories) come from FRED's API, which needs a free key:
<https://fred.stlouisfed.org/docs/api/api_key.html>. Set it as `FRED_API_KEY`
in Vercel → Project → Settings → Environment Variables. FRED's website
refuses automated downloads from servers, so without the key those rows are
left out (the panel says so) rather than scraped. Never commit the key.

## Using it in an article

Every row in `official.json` has `value`, `date`, `source` and `url`: quote
the value with its date and link the `url` as the citation. Monthly and weekly
series are dated to their release, not to today.
