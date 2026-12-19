'use client';

import { useEffect, useMemo, useRef, useState } from 'react';

/**
 * The front page's terminal section: a full-width dark band with the live GPR
 * gauge and its five factors, a one-year chart that switches between six
 * benchmarks, the AI-chip and defense desks as heat maps, and the latest
 * official figures, insider trades and hyperscaler capex. Every number is the
 * terminal's own (/api/terminal-summary/), and every panel leads into it.
 */

type Tile = { symbol: string; label: string; price: number; chgPct: number | null };
type Chart = Tile & {
  name: string;
  points: boolean;
  w52High: number | null;
  w52Low: number | null;
  closes: number[];
  times: number[];
};
type Summary = {
  generatedUTC: string;
  gpr: {
    value: number;
    band: string;
    lastWeek: number | null;
    factors: { key: string; label: string; weight: number; rank: number }[];
  } | null;
  charts: Chart[];
  gainers: Tile[];
  losers: Tile[];
  breadth: { up: number; total: number };
  desks: { semis: Tile[]; defense: Tile[] };
  facts: { brentRank: number | null; nvdaFromHigh: number | null; ita13w: number | null };
  official: { key: string; label: string; unit: string; value: number; change: number | null; date: string; source: string; url: string }[];
  insiders: { ticker: string; owner: string; role: string; date: string; side: 'BUY' | 'SELL'; valueUSD: number | null; plan10b5_1: boolean; url: string }[];
  capex: { quarter: string; totalB: number; yoyPct: number | null; companies: string[]; series: { q: string; totalB: number }[] } | null;
};

const copy = {
  en: {
    locale: 'en-US',
    title: 'Markets, risk and official data, live',
    sub: 'The numbers behind our coverage, updated every minute. Delayed quotes from Yahoo Finance; official figures from the ECB, Eurostat, the Fed and the SEC.',
    updated: 'Updated',
    cta: 'Open the full terminal',
    gpr: 'Geopolitical risk',
    gprNote: 'Where each market stress signal sits against its past 52 weeks.',
    lastWeek: 'Last week',
    pctile: 'pct',
    year: '1Y',
    high52: '52w high',
    low52: '52w low',
    semis: 'AI & chips',
    defense: 'Defense',
    breadth: (u: number, t: number) => `${u} of ${t} instruments higher today`,
    pulse: 'The day in numbers',
    official: 'Official data',
    insiders: 'Insider trades',
    buy: 'Buy',
    sell: 'Sale',
    plan: 'plan',
    capex: 'Big Tech capex',
    capexNote: (c: string[]) => `${c.join(' + ')}, quarterly, SEC filings`,
    yoy: 'year on year',
    noFred: 'Fed and US Treasury rows appear once FRED is connected.',
    features: ['33 instruments', 'GPR methodology', 'Fed, ECB, Eurostat', 'CFTC positioning', 'SEC Form 4', 'Capex tracker'],
    lines: {
      top: (l: string, p: string) => `${l} leads the board at ${p}.`,
      bottom: (l: string, p: string) => `${l} is the weakest at ${p}.`,
      brent: (r: number) => `Brent is above ${r}% of its weekly closes over the past year.`,
      nvda: (p: string) => `Nvidia is ${p} from its 52-week high.`,
      ita: (p: string) => `Defense stocks (ITA ETF): ${p} over 13 weeks.`,
    },
    bands: { CALM: 'Calm', LOW: 'Low', ELEVATED: 'Elevated', HIGH: 'High', EXTREME: 'Extreme' } as Record<string, string>,
    factors: { '^VIX': 'Volatility (VIX)', 'BZ=F': 'Brent crude', ITA_REL: 'Defense vs S&P 500', 'GC=F': 'Gold', 'DX-Y.NYB': 'US dollar' } as Record<string, string>,
    officialLabels: {} as Record<string, string>,
  },
  es: {
    locale: 'es-ES',
    title: 'Mercados, riesgo y datos oficiales, en directo',
    sub: 'Las cifras detrás de nuestra cobertura, actualizadas cada minuto. Cotizaciones con retraso de Yahoo Finance; datos oficiales del BCE, Eurostat, la Fed y la SEC.',
    updated: 'Actualizado',
    cta: 'Abrir el terminal completo',
    gpr: 'Riesgo geopolítico',
    gprNote: 'Dónde está cada señal de tensión frente a sus últimas 52 semanas.',
    lastWeek: 'Semana pasada',
    pctile: 'pct',
    year: '1A',
    high52: 'Máx. 52 sem.',
    low52: 'Mín. 52 sem.',
    semis: 'IA y chips',
    defense: 'Defensa',
    breadth: (u: number, t: number) => `${u} de ${t} valores suben hoy`,
    pulse: 'El día en cifras',
    official: 'Datos oficiales',
    insiders: 'Operaciones de directivos',
    buy: 'Compra',
    sell: 'Venta',
    plan: 'plan',
    capex: 'Inversión de las big tech',
    capexNote: (c: string[]) => `${c.join(' + ')}, trimestral, informes a la SEC`,
    yoy: 'interanual',
    noFred: 'Los datos de la Fed y del Tesoro de EE. UU. aparecerán al conectar FRED.',
    features: ['33 valores', 'Metodología del GPR', 'Fed, BCE, Eurostat', 'Posiciones CFTC', 'Formulario 4 de la SEC', 'Capex'],
    lines: {
      top: (l: string, p: string) => `${l} lidera el tablero con un ${p}.`,
      bottom: (l: string, p: string) => `${l} es el más débil, ${p}.`,
      brent: (r: number) => `El Brent está por encima del ${r}% de sus cierres semanales del último año.`,
      nvda: (p: string) => `Nvidia está un ${p} por debajo de su máximo de 52 semanas.`,
      ita: (p: string) => `Defensa (ETF ITA): ${p} en 13 semanas.`,
    },
    bands: { CALM: 'Calma', LOW: 'Bajo', ELEVATED: 'Elevado', HIGH: 'Alto', EXTREME: 'Extremo' } as Record<string, string>,
    factors: { '^VIX': 'Volatilidad (VIX)', 'BZ=F': 'Brent', ITA_REL: 'Defensa frente al S&P 500', 'GC=F': 'Oro', 'DX-Y.NYB': 'Dólar' } as Record<string, string>,
    officialLabels: {
      DFF: 'Tipo de la Fed',
      ECB_DFR: 'Tipo de depósito del BCE',
      DGS10: 'Bono de EE. UU. a 10 años',
      CPIAUCSL: 'IPC de EE. UU., interanual',
      EA_HICP: 'IPCA de la zona euro, interanual',
      ECB_EURUSD: 'EUR/USD, referencia del BCE',
    } as Record<string, string>,
  },
};

const BAND_COLOR: Record<string, string> = {
  CALM: '#00c176',
  LOW: '#a6ff00',
  ELEVATED: '#f2b300',
  HIGH: '#f86c00',
  EXTREME: '#ff4d4d',
};

const RANGES = [
  { key: '1M', days: 22 },
  { key: '3M', days: 66 },
  { key: '6M', days: 130 },
  { key: '1Y', days: 400 },
] as const;

const dir = (v: number | null) => (v === null ? '' : v > 0 ? 'up' : v < 0 ? 'down' : '');

/** Heat-map colour: green or red, stronger with the size of the move, capped at 4%. */
function heat(v: number | null) {
  if (v === null) return 'rgba(255,255,255,0.06)';
  const a = 0.18 + Math.min(Math.abs(v) / 4, 1) * 0.62;
  return v >= 0 ? `rgba(0,193,118,${a.toFixed(2)})` : `rgba(255,77,77,${a.toFixed(2)})`;
}

function Gauge({ value, color }: { value: number; color: string }) {
  // A half circle from 180° to 0°, filled to the reading.
  const r = 80;
  const cx = 100;
  const cy = 96;
  const at = (v: number) => {
    const a = Math.PI * (1 - v / 100);
    return [cx + r * Math.cos(a), cy - r * Math.sin(a)];
  };
  const [ex, ey] = at(value);
  const [nx, ny] = at(value);
  return (
    <svg viewBox="0 0 200 110" className="tband-gauge" aria-hidden="true">
      <path d={`M${cx - r},${cy} A${r},${r} 0 0 1 ${cx + r},${cy}`} stroke="#2a2f37" strokeWidth="14" fill="none" />
      {[25, 45, 65, 85].map((t) => {
        const [x1, y1] = at(t);
        return <circle key={t} cx={x1} cy={y1} r="1.6" fill="#0e1116" />;
      })}
      <path
        d={`M${cx - r},${cy} A${r},${r} 0 0 1 ${ex.toFixed(2)},${ey.toFixed(2)}`}
        stroke={color}
        strokeWidth="14"
        fill="none"
      />
      <circle cx={nx} cy={ny} r="9" fill="#0e1116" stroke={color} strokeWidth="3" />
    </svg>
  );
}

function AreaChart({ chart, range, locale }: { chart: Chart; range: number; locale: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const closes = chart.closes.slice(-range);
  const times = chart.times.slice(-range);
  const w = 600;
  const h = 220;
  const mn = Math.min(...closes);
  const mx = Math.max(...closes);
  const pad = (mx - mn) * 0.08 || 1;
  const lo = mn - pad;
  const hi = mx + pad;
  const x = (i: number) => (i / Math.max(closes.length - 1, 1)) * w;
  const y = (v: number) => h - ((v - lo) / (hi - lo)) * h;
  const line = closes.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
  const up = closes[closes.length - 1] >= closes[0];
  const color = up ? '#00c176' : '#ff4d4d';
  const id = `tband-grad-${chart.symbol.replace(/[^a-z0-9]/gi, '')}`;
  const fmt = (v: number) =>
    (chart.points ? '' : '$') +
    v.toLocaleString(locale, {
      maximumFractionDigits: v >= 1000 ? 0 : 2,
      minimumFractionDigits: v >= 1000 ? 0 : 2,
      useGrouping: 'always',
    } as Intl.NumberFormatOptions);
  const date = (t: number) =>
    t ? new Date(t * 1000).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '';

  const move = (e: React.PointerEvent) => {
    const r = box.current?.getBoundingClientRect();
    if (!r) return;
    const i = Math.round(((e.clientX - r.left) / r.width) * (closes.length - 1));
    setHover(Math.max(0, Math.min(closes.length - 1, i)));
  };
  const hi_ = hover === null ? null : { i: hover, v: closes[hover], t: times[hover] };

  return (
    <div className="tband-plot" ref={box} onPointerMove={move} onPointerLeave={() => setHover(null)}>
      <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor={color} stopOpacity="0.35" />
            <stop offset="1" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75].map((f) => (
          <line key={f} x1="0" x2={w} y1={h * f} y2={h * f} stroke="#232830" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        ))}
        <path d={`${line}L${w},${h}L0,${h}Z`} fill={`url(#${id})`} />
        <path d={line} fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" />
        {hi_ && (
          <line x1={x(hi_.i)} x2={x(hi_.i)} y1="0" y2={h} stroke="#8a8f97" strokeWidth="1" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
        )}
      </svg>
      <span className="tband-axis tband-axis-hi">{fmt(mx)}</span>
      <span className="tband-axis tband-axis-lo">{fmt(mn)}</span>
      {hi_ && (
        <>
          <span className="tband-dot" style={{ left: `${(x(hi_.i) / w) * 100}%`, top: `${(y(hi_.v) / h) * 100}%`, background: color }} />
          <span
            className="tband-tip"
            style={{ left: `${Math.min(Math.max((x(hi_.i) / w) * 100, 12), 88)}%` }}
          >
            <b>{fmt(hi_.v)}</b> {date(hi_.t)}
          </span>
        </>
      )}
    </div>
  );
}

export default function TerminalBand({ lang = 'en' }: { lang?: 'en' | 'es' }) {
  const t = copy[lang];
  const [data, setData] = useState<Summary | null>(null);
  const [sel, setSel] = useState(0);
  const [range, setRange] = useState<number>(RANGES[3].days);

  useEffect(() => {
    let alive = true;
    const load = () =>
      fetch('/api/terminal-summary/')
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => alive && j && setData(j))
        .catch(() => {});
    load();
    const id = setInterval(() => document.visibilityState === 'visible' && load(), 60_000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  const num = (v: number, dp = 2) =>
    v.toLocaleString(t.locale, { minimumFractionDigits: dp, maximumFractionDigits: dp, useGrouping: 'always' } as Intl.NumberFormatOptions);
  const pct = (v: number | null, dp = 2) => (v === null ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${num(Math.abs(v), dp)}%`);
  const price = (c: { price: number; symbol: string }, points: boolean) =>
    (points ? '' : '$') + num(c.price, c.price >= 1000 ? (points ? 2 : 0) : 2);
  const usd = (v: number | null) =>
    v === null ? '—' : v >= 1e6 ? `$${num(v / 1e6, 1)}M` : v >= 1e3 ? `$${num(v / 1e3, 0)}k` : `$${num(v, 0)}`;
  // Monthly series are dated YYYY-MM: show the month, not its first day.
  const when = (d: string) =>
    d.length === 7
      ? new Date(`${d}-15T12:00:00Z`).toLocaleDateString(t.locale, { month: 'short', year: 'numeric', timeZone: 'UTC' })
      : new Date(`${d}T12:00:00Z`).toLocaleDateString(t.locale, { day: 'numeric', month: 'short', timeZone: 'UTC' });
  // SEC filings write names in capitals, surname first: "ROGERS ALEXANDER H".
  const person = (n: string) =>
    n === n.toUpperCase() ? n.toLowerCase().replace(/\b\p{L}/gu, (c) => c.toUpperCase()) : n;
  const updated = data
    ? new Date(data.generatedUTC.replace(' UTC', 'Z').replace(' ', 'T')).toLocaleTimeString(t.locale, { hour: '2-digit', minute: '2-digit' })
    : null;

  const chart = data?.charts[sel];
  const rangeChg = useMemo(() => {
    if (!chart) return null;
    const c = chart.closes.slice(-range);
    return c.length > 1 ? ((chart.price / c[0] - 1) * 100) : null;
  }, [chart, range]);

  const lines = data
    ? [
        data.gainers[0] && t.lines.top(data.gainers[0].label, pct(data.gainers[0].chgPct)),
        data.losers[0] && t.lines.bottom(data.losers[0].label, pct(data.losers[0].chgPct)),
        data.facts.brentRank !== null && t.lines.brent(data.facts.brentRank),
        data.facts.nvdaFromHigh !== null && t.lines.nvda(`${num(Math.abs(data.facts.nvdaFromHigh), 1)}%`),
        data.facts.ita13w !== null && t.lines.ita(pct(data.facts.ita13w, 1)),
      ].filter((l): l is string => !!l)
    : [];

  const g = data?.gpr;
  const gColor = g ? BAND_COLOR[g.band] ?? '#a6ff00' : '#2a2f37';

  return (
    <section className="tband" aria-labelledby="tband-title">
      <div className="tband-in">
        <header className="tband-head">
          <div>
            <p className="tband-brand">
              ACW://TERMINAL
              <span className="tcard-live">
                <span className="tcard-dot" /> LIVE
              </span>
            </p>
            <h2 id="tband-title" className="tband-title">
              {t.title}
            </h2>
            <p className="tband-sub">{t.sub}</p>
          </div>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a href="/terminal/" className="tband-cta">
            {t.cta} <span aria-hidden="true">→</span>
          </a>
        </header>

        <div className="tband-grid">
          {/* Geopolitical risk */}
          <div className="tband-panel tband-gpr">
            <p className="tband-label">{t.gpr}</p>
            <div className="tband-gauge-wrap">
              {g ? <Gauge value={g.value} color={gColor} /> : <Gauge value={0} color="#2a2f37" />}
              <div className="tband-gauge-read">
                <span className="tband-gauge-num" style={{ color: gColor }}>
                  {g ? g.value : '··'}
                </span>
                <span className="tband-gauge-band" style={{ color: gColor }}>
                  {g ? t.bands[g.band] ?? g.band : ''}
                </span>
              </div>
            </div>
            {g && g.lastWeek !== null && (
              <p className="tband-lastweek">
                {t.lastWeek}: {g.lastWeek}{' '}
                <span className={dir(g.value - g.lastWeek)}>
                  ({g.value - g.lastWeek > 0 ? '+' : ''}
                  {g.value - g.lastWeek})
                </span>
              </p>
            )}
            <ul className="tband-factors">
              {(g?.factors ?? []).map((f) => (
                <li key={f.key}>
                  <span className="tband-factor-name">
                    {t.factors[f.key] ?? f.label}
                    <small> ×{Math.round(f.weight * 100)}%</small>
                  </span>
                  <span className="tband-factor-bar">
                    <span style={{ width: `${f.rank}%`, background: f.rank >= 65 ? '#f86c00' : f.rank >= 45 ? '#f2b300' : '#a6ff00' }} />
                  </span>
                  <span className="tband-factor-val">{f.rank}</span>
                </li>
              ))}
            </ul>
            <p className="tband-foot">{t.gprNote}</p>
          </div>

          {/* Chart */}
          <div className="tband-panel tband-chart">
            <div className="tband-tabs" role="tablist">
              {(data?.charts ?? Array.from({ length: 6 }, () => null)).map((c, i) => (
                <button
                  key={c?.symbol ?? i}
                  type="button"
                  role="tab"
                  aria-selected={i === sel}
                  className={`tband-tab${i === sel ? ' on' : ''}`}
                  onClick={() => setSel(i)}
                  disabled={!c}
                >
                  <span className="tband-tab-name">{c?.label ?? '···'}</span>
                  <span className={`tband-tab-chg ${dir(c?.chgPct ?? null)}`}>{c ? pct(c.chgPct) : ''}</span>
                </button>
              ))}
            </div>
            <div className="tband-chart-head">
              <div>
                <p className="tband-chart-name">{chart?.name ?? ''}</p>
                <p className="tband-chart-price">
                  {chart ? price(chart, chart.points) : '···'}
                  <span className={dir(chart?.chgPct ?? null)}> {chart ? pct(chart.chgPct) : ''}</span>
                </p>
              </div>
              <div className="tband-ranges">
                {RANGES.map((r) => (
                  <button
                    key={r.key}
                    type="button"
                    className={range === r.days ? 'on' : ''}
                    onClick={() => setRange(r.days)}
                  >
                    {r.key === '1Y' ? t.year : r.key}
                  </button>
                ))}
                <span className={`tband-range-chg ${dir(rangeChg)}`}>{pct(rangeChg, 1)}</span>
              </div>
            </div>
            {chart ? <AreaChart chart={chart} range={range} locale={t.locale} /> : <div className="tband-plot tband-skel" />}
            {chart && chart.w52Low !== null && chart.w52High !== null && (
              <div className="tband-52">
                <span>
                  {t.low52} {price({ price: chart.w52Low, symbol: chart.symbol }, chart.points)}
                </span>
                <span className="tband-52-bar">
                  <span
                    style={{
                      left: `${Math.min(100, Math.max(0, ((chart.price - chart.w52Low) / (chart.w52High - chart.w52Low || 1)) * 100))}%`,
                    }}
                  />
                </span>
                <span>
                  {t.high52} {price({ price: chart.w52High, symbol: chart.symbol }, chart.points)}
                </span>
              </div>
            )}
          </div>

          {/* Desks */}
          <div className="tband-panel tband-desks">
            {(
              [
                [t.semis, data?.desks.semis, 10],
                [t.defense, data?.desks.defense, 8],
              ] as const
            ).map(([name, tiles, n]) => (
              <div key={name} className="tband-desk">
                <p className="tband-label">{name}</p>
                <ul className="tband-heat">
                  {(tiles ?? Array.from({ length: n }, () => null)).map((d, i) => (
                    <li key={d?.symbol ?? i} style={{ background: heat(d?.chgPct ?? null) }}>
                      <b>{d?.label ?? ''}</b>
                      <span>{d ? pct(d.chgPct, 1) : ''}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            {data && <p className="tband-foot">{t.breadth(data.breadth.up, data.breadth.total)}</p>}
          </div>
        </div>

        <div className="tband-row">
          <div className="tband-panel">
            <p className="tband-label">{t.pulse}</p>
            <ul className="tband-pulse">
              {lines.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
          </div>

          <div className="tband-panel">
            <p className="tband-label">{t.official}</p>
            <ul className="tband-list">
              {(data?.official ?? []).map((r) => (
                <li key={r.key}>
                  <a href={r.url} target="_blank" rel="noopener noreferrer">
                    {t.officialLabels[r.key] ?? r.label}
                  </a>
                  <b>
                    {num(r.value, r.unit === 'USD' ? 4 : 2)}
                    {r.unit === '%' ? '%' : ''}
                  </b>
                  <small>
                    {r.source.replace(/ via FRED$/, '')} · {when(r.date)}
                  </small>
                </li>
              ))}
            </ul>
            {data && !data.official.some((r) => r.key === 'DFF') && <p className="tband-foot">{t.noFred}</p>}
          </div>

          <div className="tband-panel">
            <p className="tband-label">{t.insiders}</p>
            <ul className="tband-list">
              {(data?.insiders ?? []).map((r) => (
                <li key={r.url + r.owner + r.date}>
                  <a href={r.url} target="_blank" rel="noopener noreferrer">
                    <span className={r.side === 'BUY' ? 'up' : 'down'}>{r.side === 'BUY' ? t.buy : t.sell}</span> {r.ticker}
                  </a>
                  <b>{usd(r.valueUSD)}</b>
                  <small>
                    {person(r.owner)}
                    {r.plan10b5_1 ? ` · ${t.plan} 10b5-1` : ''} · {when(r.date)}
                  </small>
                </li>
              ))}
            </ul>
          </div>

          <div className="tband-panel">
            <p className="tband-label">{t.capex}</p>
            {data?.capex && (
              <>
                <p className="tband-capex">
                  ${num(data.capex.totalB, 1)}B<small>{data.capex.quarter}</small>
                </p>
                {data.capex.yoyPct !== null && (
                  <p className={`tband-capex-yoy ${dir(data.capex.yoyPct)}`}>
                    {pct(data.capex.yoyPct, 0)} {t.yoy}
                  </p>
                )}
                <div className="tband-bars" aria-hidden="true">
                  {data.capex.series.map((s) => (
                    <span
                      key={s.q}
                      title={`${s.q}: $${num(s.totalB, 1)}B`}
                      style={{ height: `${(s.totalB / Math.max(...data.capex!.series.map((x) => x.totalB))) * 100}%` }}
                    />
                  ))}
                </div>
                <p className="tband-foot">{t.capexNote(data.capex.companies)}</p>
              </>
            )}
          </div>
        </div>

        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a href="/terminal/" className="tband-strip">
          <span className="tband-strip-feat">
            {t.features.map((f) => (
              <span key={f}>{f}</span>
            ))}
          </span>
          <span className="tband-strip-go">
            {t.cta} <span aria-hidden="true">→</span>
          </span>
        </a>
        {updated && (
          <p className="tband-stamp">
            {t.updated} {updated}
          </p>
        )}
      </div>
    </section>
  );
}
