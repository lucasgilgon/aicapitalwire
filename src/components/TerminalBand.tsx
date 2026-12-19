'use client';

import { useEffect, useMemo, useRef, useState } from 'react';

/**
 * The front page's markets section: a full-width dark band that opens with
 * what Wall Street did, then the GPR gauge and its five factors, a one-year
 * chart that switches between six benchmarks, the AI-chip and defense desks,
 * what moved, the latest official figures, insider trades and hyperscaler
 * capex. Every number is the terminal's own (/api/terminal-summary/) and the
 * band says plainly that quotes are delayed and when the market is shut.
 */

type Tile = { symbol: string; label: string; name: string; price: number; chgPct: number | null };
type Chart = Tile & {
  points: boolean;
  time: number | null;
  w52High: number | null;
  w52Low: number | null;
  closes: number[];
  times: number[];
};
type Summary = {
  generatedUTC: string;
  session: { state: string | null; time: number | null } | null;
  gpr: {
    value: number;
    band: string;
    lastWeek: number | null;
    factors: { key: string; label: string; weight: number; rank: number }[];
  } | null;
  charts: Chart[];
  breadth: { up: number; total: number };
  desks: { semis: Tile[]; defense: Tile[] };
  gainers: Tile[];
  losers: Tile[];
  facts: {
    spx: { chgPct: number | null; time: number | null } | null;
    ndx: { chgPct: number | null } | null;
    vix: { price: number; chgPct: number | null } | null;
    semisTop: Tile | null;
    semisBottom: Tile | null;
    brent: { price: number; low: number; high: number } | null;
    nvda: { price: number; high: number; fromHigh: number } | null;
  };
  story: { title: string; url: string; date: string } | null;
  official: { key: string; label: string; unit: string; value: number; change: number | null; date: string; source: string; url: string }[];
  insiders: { ticker: string; owner: string; date: string; side: 'BUY' | 'SELL'; valueUSD: number | null; plan10b5_1: boolean; url: string }[];
  capex: { quarter: string; totalB: number; yoyPct: number | null; companies: string[]; series: { q: string; totalB: number }[] } | null;
};

type Lang = 'en' | 'es';
type Dir = 'up' | 'down' | 'mixed';

const copy = {
  en: {
    locale: 'en-GB',
    kicker: 'Markets data',
    open: 'US market open · quotes delayed up to 15 min',
    closed: 'US market closed · last close',
    higher: (u: number, n: number) => `${u} of ${n} instruments higher`,
    cta: 'Open the full terminal',
    gpr: 'Geopolitical risk gauge',
    gprScale: '0 = calmest week of the past year · 100 = most stressed. Factor bars: where each signal sits against its past 52 weeks.',
    lastWeek: (v: number) => `A week ago: ${v}`,
    weight: 'weight',
    year: '1Y',
    low52: '52-wk low',
    high52: '52-wk high',
    close: 'Close',
    asOf: 'As of',
    semis: 'AI & chips',
    defense: 'Defense',
    moved: 'What moved',
    official: 'Official figures',
    insiders: 'Insider trades',
    buy: 'Bought',
    sell: 'Sold',
    plan: 'under a 10b5-1 plan',
    capex: 'Big Tech capex',
    capexOf: (c: string[]) => `${c.join(', ')} · quarterly, from SEC filings`,
    vsYear: (q: string) => `vs ${q}`,
    quarter: (y: string, q: string) => `Q${q} ${y}`,
    billions: (v: string) => `$${v}bn`,
    analysis: 'Analysis',
    updated: 'Updated',
    sources: 'Sources: Yahoo Finance (delayed), ECB, Eurostat, SEC EDGAR. Not investment advice.',
    headline: (d: Dir, when: string, open: boolean) =>
      open
        ? { up: 'Wall Street is higher today', down: 'Wall Street is lower today', mixed: 'A mixed session on Wall Street' }[d]
        : {
            up: `Wall Street closed higher ${when}`,
            down: `Wall Street closed lower ${when}`,
            mixed: `A mixed close on Wall Street ${when}`,
          }[d],
    today: 'today',
    on: (d: string) => `on ${d}`,
    lines: {
      vixDown: (p: string, v: string) => `Volatility eased: the VIX fell ${p} to ${v}.`,
      vixUp: (p: string, v: string) => `Volatility rose: the VIX climbed ${p} to ${v}.`,
      best: (a: string, ap: string, b: string, bp: string) => `Best performer on the board: ${a} (${ap}). Worst: ${b} (${bp}).`,
      chips: (a: string, ap: string, b: string, bp: string) => `In chips, ${a} led (${ap}) and ${b} lagged (${bp}).`,
      brent: (p: string, where: string, lo: string, hi: string) =>
        `Brent, at ${p}, is in the ${where} of its 52-week range (${lo}–${hi}).`,
      thirds: ['lower third', 'middle third', 'upper third'],
      nvda: (p: string, h: string) => `Nvidia trades ${p} below its 52-week high of ${h}.`,
    },
    bands: { CALM: 'Calm', LOW: 'Low', ELEVATED: 'Elevated', HIGH: 'High', EXTREME: 'Extreme' } as Record<string, string>,
    factors: { '^VIX': 'Volatility (VIX)', 'BZ=F': 'Brent crude', ITA_REL: 'Defense vs S&P 500', 'GC=F': 'Gold', 'DX-Y.NYB': 'US dollar' } as Record<string, string>,
    officialLabels: {
      DFF: 'Fed funds rate',
      ECB_DFR: 'ECB deposit rate',
      DGS10: 'US 10-year yield',
      CPIAUCSL: 'US inflation (CPI)',
      EA_HICP: 'Euro area inflation (HICP)',
      ECB_EURUSD: 'EUR/USD, ECB reference rate',
    } as Record<string, string>,
    sourceNames: {} as Record<string, string>,
    names: {} as Record<string, string>,
  },
  es: {
    locale: 'es-ES',
    kicker: 'Datos de mercado',
    open: 'Wall Street abierto · cotizaciones con hasta 15 min de retraso',
    closed: 'Wall Street cerrado · último cierre',
    higher: (u: number, n: number) => `${u} de ${n} valores al alza`,
    cta: 'Abrir el terminal completo',
    gpr: 'Indicador de riesgo geopolítico',
    gprScale: '0 = la semana más tranquila del último año · 100 = la de más tensión. Barras: dónde está cada señal frente a sus últimas 52 semanas.',
    lastWeek: (v: number) => `Hace una semana: ${v}`,
    weight: 'peso',
    year: '1A',
    low52: 'Mín. 52 sem.',
    high52: 'Máx. 52 sem.',
    close: 'Cierre del',
    asOf: 'A las',
    semis: 'IA y chips',
    defense: 'Defensa',
    moved: 'Qué movió el mercado',
    official: 'Cifras oficiales',
    insiders: 'Operaciones de directivos',
    buy: 'Compró',
    sell: 'Vendió',
    plan: 'con un plan 10b5-1',
    capex: 'Inversión de las big tech',
    capexOf: (c: string[]) => `${c.join(', ')} · trimestral, según sus informes a la SEC`,
    vsYear: (q: string) => `frente al ${q}`,
    quarter: (y: string, q: string) => `${q}T ${y}`,
    billions: (v: string) => `${v} mil M$`,
    analysis: 'Análisis (en inglés)',
    updated: 'Actualizado a las',
    sources: 'Fuentes: Yahoo Finance (con retraso), BCE, Eurostat, SEC EDGAR. No es asesoramiento de inversión.',
    headline: (d: Dir, when: string, open: boolean) =>
      open
        ? { up: 'Wall Street sube hoy', down: 'Wall Street baja hoy', mixed: 'Sesión mixta en Wall Street' }[d]
        : {
            up: `Wall Street cerró ${when} en alza`,
            down: `Wall Street cerró ${when} a la baja`,
            mixed: `Cierre mixto en Wall Street ${when}`,
          }[d],
    today: 'hoy',
    on: (d: string) => `el ${d}`,
    lines: {
      vixDown: (p: string, v: string) => `La volatilidad se relaja: el VIX cae un ${p}, hasta ${v}.`,
      vixUp: (p: string, v: string) => `La volatilidad repunta: el VIX sube un ${p}, hasta ${v}.`,
      best: (a: string, ap: string, b: string, bp: string) => `El mejor del tablero: ${a} (${ap}). El peor: ${b} (${bp}).`,
      chips: (a: string, ap: string, b: string, bp: string) => `En chips, ${a} lidera (${ap}) y ${b} se queda atrás (${bp}).`,
      brent: (p: string, where: string, lo: string, hi: string) =>
        `El Brent, a ${p}, está en el ${where} de su rango de 52 semanas (${lo}–${hi}).`,
      thirds: ['tercio bajo', 'tercio central', 'tercio alto'],
      nvda: (p: string, h: string) => `Nvidia cotiza un ${p} por debajo de su máximo de 52 semanas (${h}).`,
    },
    bands: { CALM: 'Calma', LOW: 'Bajo', ELEVATED: 'Elevado', HIGH: 'Alto', EXTREME: 'Extremo' } as Record<string, string>,
    factors: { '^VIX': 'Volatilidad (VIX)', 'BZ=F': 'Brent', ITA_REL: 'Defensa frente al S&P 500', 'GC=F': 'Oro', 'DX-Y.NYB': 'Dólar' } as Record<string, string>,
    officialLabels: {
      DFF: 'Tipo de la Fed',
      ECB_DFR: 'Tipo de depósito del BCE',
      DGS10: 'Bono de EE. UU. a 10 años',
      CPIAUCSL: 'Inflación de EE. UU. (IPC)',
      EA_HICP: 'Inflación de la zona euro (IPCA)',
      ECB_EURUSD: 'EUR/USD, cambio de referencia del BCE',
    } as Record<string, string>,
    sourceNames: { 'European Central Bank': 'BCE' } as Record<string, string>,
    names: { 'GC=F': 'Oro', 'CL=F': 'WTI' } as Record<string, string>,
  },
};

const RANGES = [
  { key: '1M', days: 22 },
  { key: '3M', days: 66 },
  { key: '6M', days: 130 },
  { key: '1Y', days: 400 },
] as const;

const dir = (v: number | null) => (v === null ? '' : v > 0 ? 'up' : v < 0 ? 'down' : '');

/** Heat-map fill: green or red, deeper with the size of the move, capped at 4%. */
function heat(v: number | null) {
  if (v === null) return 'rgba(255,255,255,0.04)';
  const a = 0.1 + Math.min(Math.abs(v) / 4, 1) * 0.38;
  return v >= 0 ? `rgba(60,207,145,${a.toFixed(2)})` : `rgba(255,107,107,${a.toFixed(2)})`;
}

/**
 * Form 4 names the reporting person surname first, often in capitals:
 * "ROGERS ALEXANDER H" and "Su Lisa T" become "Alexander H. Rogers" and
 * "Lisa T. Su". Entities (funds, trusts, companies) are left as filed.
 */
function person(n: string) {
  const parts = n.trim().split(/\s+/);
  if (
    parts.length < 2 ||
    parts.length > 4 ||
    parts.some((p) => !/^[\p{L}'-]+\.?$/u.test(p)) ||
    /\b(inc|llc|lp|ltd|corp|co|trust|fund|group|partners|holdings?)\b/i.test(n)
  )
    return n;
  const cap = (w: string) => {
    const bare = w.replace('.', '');
    return bare.length === 1 ? `${bare.toUpperCase()}.` : bare.charAt(0).toUpperCase() + bare.slice(1).toLowerCase();
  };
  const [last, ...rest] = parts;
  return [...rest, last].map(cap).join(' ');
}

function Gauge({ value }: { value: number | null }) {
  const r = 80;
  const cx = 100;
  const cy = 96;
  const at = (v: number) => {
    const a = Math.PI * (1 - v / 100);
    return [cx + r * Math.cos(a), cy - r * Math.sin(a)];
  };
  const [ex, ey] = at(value ?? 0);
  return (
    <svg viewBox="0 0 200 104" className="tband-gauge" aria-hidden="true">
      <path d={`M${cx - r},${cy} A${r},${r} 0 0 1 ${cx + r},${cy}`} stroke="#262b33" strokeWidth="12" fill="none" />
      {value !== null && value > 0 && (
        <path
          d={`M${cx - r},${cy} A${r},${r} 0 0 1 ${ex.toFixed(2)},${ey.toFixed(2)}`}
          stroke="var(--color-lime)"
          strokeWidth="12"
          fill="none"
        />
      )}
      {value !== null && <circle cx={ex} cy={ey} r="7.5" fill="#0e1116" stroke="var(--color-lime)" strokeWidth="3" />}
    </svg>
  );
}

function AreaChart({ chart, range, fmt, day }: { chart: Chart; range: number; fmt: (v: number) => string; day: (t: number) => string }) {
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
  const color = up ? '#3ccf91' : '#ff6b6b';
  const id = `tband-grad-${chart.symbol.replace(/[^a-z0-9]/gi, '')}`;

  const move = (e: React.PointerEvent) => {
    const r = box.current?.getBoundingClientRect();
    if (!r) return;
    const i = Math.round(((e.clientX - r.left) / r.width) * (closes.length - 1));
    setHover(Math.max(0, Math.min(closes.length - 1, i)));
  };
  const pt = hover === null ? null : { i: hover, v: closes[hover], t: times[hover] };

  return (
    <div className="tband-plot" ref={box} onPointerMove={move} onPointerLeave={() => setHover(null)}>
      <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor={color} stopOpacity="0.22" />
            <stop offset="1" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75].map((f) => (
          <line key={f} x1="0" x2={w} y1={h * f} y2={h * f} stroke="#1f242b" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        ))}
        <path d={`${line}L${w},${h}L0,${h}Z`} fill={`url(#${id})`} />
        <path d={line} fill="none" stroke={color} strokeWidth="1.75" vectorEffect="non-scaling-stroke" />
        {pt && (
          <line x1={x(pt.i)} x2={x(pt.i)} y1="0" y2={h} stroke="#6f757d" strokeWidth="1" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
        )}
      </svg>
      <span className="tband-axis tband-axis-hi">{fmt(mx)}</span>
      <span className="tband-axis tband-axis-lo">{fmt(mn)}</span>
      {pt && (
        <>
          <span className="tband-dot" style={{ left: `${(x(pt.i) / w) * 100}%`, top: `${(y(pt.v) / h) * 100}%`, background: color }} />
          <span className="tband-tip" style={{ left: `${Math.min(Math.max((x(pt.i) / w) * 100, 14), 72)}%` }}>
            <b>{fmt(pt.v)}</b> {pt.t ? day(pt.t) : ''}
          </span>
        </>
      )}
    </div>
  );
}

export default function TerminalBand({ lang = 'en' }: { lang?: Lang }) {
  const t = copy[lang];
  const [data, setData] = useState<Summary | null>(null);
  const [sel, setSel] = useState(0);
  const [range, setRange] = useState<number>(RANGES[3].days);

  useEffect(() => {
    let alive = true;
    const load = () =>
      fetch('/api/terminal-summary/')
        .then((r) => (r.ok ? r.json() : null))
        .then((j: Summary | null) => {
          if (!alive || !j) return;
          // The Spanish edition's names for the few instruments that have one.
          const names: Record<string, string> = copy[lang].names;
          const loc = <T extends Tile>(x: T): T => (names[x.symbol] ? { ...x, label: names[x.symbol], name: names[x.symbol] } : x);
          setData({ ...j, charts: j.charts.map(loc), gainers: j.gainers.map(loc), losers: j.losers.map(loc) });
        })
        .catch(() => {});
    load();
    const id = setInterval(() => document.visibilityState === 'visible' && load(), 60_000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [lang]);

  const L = t.locale;
  const num = (v: number, dp = 2) =>
    v.toLocaleString(L, { minimumFractionDigits: dp, maximumFractionDigits: dp, useGrouping: 'always' } as Intl.NumberFormatOptions);
  const pct = (v: number | null, dp = 2) => (v === null ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${num(Math.abs(v), dp)}%`);
  const absPct = (v: number, dp = 1) => `${num(Math.abs(v), dp)}%`;
  /** Index points bare; dollar prices with the sign where each edition puts it. */
  const money = (v: number, points: boolean, dp?: number) => {
    const d = dp ?? (v >= 1000 && !points ? 0 : 2);
    if (points) return num(v, d);
    return lang === 'es' ? `${num(v, d)} $` : `$${num(v, d)}`;
  };
  const day = (s: number) =>
    new Date(s * 1000).toLocaleDateString(L, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  const stamp = (s: number) =>
    new Date(s * 1000).toLocaleString(L, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const dateOnly = (s: number) =>
    new Date(s * 1000).toLocaleDateString(L, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'America/New_York' });
  const when = (d: string) =>
    d.length === 7
      ? new Date(`${d}-15T12:00:00Z`).toLocaleDateString(L, { month: 'short', year: 'numeric', timeZone: 'UTC' })
      : new Date(`${d}T12:00:00Z`).toLocaleDateString(L, { day: 'numeric', month: 'short', timeZone: 'UTC' });

  const open = data?.session?.state === 'REGULAR';
  const sessionTime = data?.session?.time ?? null;

  const headline = useMemo(() => {
    const a = data?.facts.spx?.chgPct ?? null;
    const b = data?.facts.ndx?.chgPct ?? null;
    if (a === null || b === null) return null;
    // "on Friday" when the last session was not today in New York.
    const nyDay = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
    const st = data?.session?.time;
    const whenWord =
      st && nyDay(new Date(st * 1000)) !== nyDay(new Date())
        ? t.on(new Date(st * 1000).toLocaleDateString(t.locale, { weekday: 'long', timeZone: 'America/New_York' }))
        : t.today;
    const d: Dir = a > 0 && b > 0 ? 'up' : a < 0 && b < 0 ? 'down' : 'mixed';
    return t.headline(d, whenWord, data?.session?.state === 'REGULAR');
  }, [data, t]);

  const chart = data?.charts[sel];
  const rangeChg = useMemo(() => {
    if (!chart) return null;
    const c = chart.closes.slice(-range);
    return c.length > 1 ? (c[c.length - 1] / c[0] - 1) * 100 : null;
  }, [chart, range]);

  const f = data?.facts;
  // "Palantir", not "Palantir Technologies": the names as a market report would write them.
  const nm = (x: Tile) => x.name.replace(/ (Technologies|Technology|Holding|Holdings|Corporation|Industries)$/, '');
  const lines: string[] = [];
  if (f?.vix && f.vix.chgPct !== null && f.vix.chgPct !== 0) {
    lines.push((f.vix.chgPct < 0 ? t.lines.vixDown : t.lines.vixUp)(absPct(f.vix.chgPct), num(f.vix.price, 1)));
  }
  if (data?.gainers[0] && data.losers[0]) {
    lines.push(t.lines.best(nm(data.gainers[0]), pct(data.gainers[0].chgPct, 1), nm(data.losers[0]), pct(data.losers[0].chgPct, 1)));
  }
  if (f?.semisTop && f.semisBottom) {
    lines.push(t.lines.chips(nm(f.semisTop), pct(f.semisTop.chgPct, 1), nm(f.semisBottom), pct(f.semisBottom.chgPct, 1)));
  }
  if (f?.brent) {
    const pos = (f.brent.price - f.brent.low) / (f.brent.high - f.brent.low || 1);
    lines.push(
      t.lines.brent(
        money(f.brent.price, false),
        t.lines.thirds[pos < 1 / 3 ? 0 : pos < 2 / 3 ? 1 : 2],
        money(f.brent.low, false, 0),
        money(f.brent.high, false, 0),
      ),
    );
  }
  if (f?.nvda && f.nvda.fromHigh < -1) lines.push(t.lines.nvda(absPct(f.nvda.fromHigh, 0), money(f.nvda.high, false)));

  const g = data?.gpr;
  const quarter = (q: string) => t.quarter(q.slice(0, 4), q.slice(-1));
  const updated = data
    ? new Date(data.generatedUTC.replace(' UTC', ':00Z').replace(' ', 'T')).toLocaleTimeString(L, { hour: '2-digit', minute: '2-digit' })
    : null;

  return (
    <section className="tband" aria-labelledby="tband-title">
      <div className="tband-in">
        <header className="tband-head">
          <div className="tband-head-text">
            <p className="tband-kicker">
              <span className="tband-brand">ACW://TERMINAL</span>
              <span className="tband-sep" aria-hidden="true" />
              {t.kicker}
            </p>
            <h2 id="tband-title" className="tband-title">
              {headline ?? '\u00a0'}
            </h2>
            <p className="tband-sub">
              {data?.facts.spx && data.facts.ndx ? (
                <>
                  S&amp;P 500 <span className={dir(data.facts.spx.chgPct)}>{pct(data.facts.spx.chgPct)}</span>
                  {' · '}Nasdaq <span className={dir(data.facts.ndx.chgPct)}>{pct(data.facts.ndx.chgPct)}</span>
                  {' · '}
                  {t.higher(data.breadth.up, data.breadth.total)}
                </>
              ) : (
                '\u00a0'
              )}
            </p>
            <p className="tband-status">
              <span className={`tband-status-dot${open ? ' on' : ''}`} aria-hidden="true" />
              {data ? (open ? t.open : `${t.closed}${sessionTime ? `: ${dateOnly(sessionTime)}` : ''}`) : '\u00a0'}
            </p>
          </div>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a href="/terminal/" className="tband-cta">
            {t.cta} <span aria-hidden="true">→</span>
          </a>
        </header>

        <div className="tband-grid">
          <div className="tband-panel tband-gpr">
            <p className="tband-label">{t.gpr}</p>
            <div className="tband-gauge-wrap">
              <Gauge value={g?.value ?? null} />
              <div className="tband-gauge-read">
                <span className="tband-gauge-num">{g ? g.value : ''}</span>
                <span className="tband-gauge-band">{g ? t.bands[g.band] ?? g.band : ''}</span>
              </div>
            </div>
            <p className="tband-lastweek">{g && g.lastWeek !== null ? t.lastWeek(g.lastWeek) : '\u00a0'}</p>
            <ul className="tband-factors">
              {(g?.factors ?? []).map((x) => (
                <li key={x.key}>
                  <span className="tband-factor-name">{t.factors[x.key] ?? x.label}</span>
                  <span className="tband-factor-bar" title={`${t.weight} ${Math.round(x.weight * 100)}%`}>
                    <span style={{ width: `${x.rank}%` }} />
                  </span>
                  <span className="tband-factor-val">{x.rank}</span>
                </li>
              ))}
            </ul>
            <p className="tband-foot">{t.gprScale}</p>
          </div>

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
                  <span className="tband-tab-name">{c?.label ?? '\u00a0'}</span>
                  <span className={`tband-tab-chg ${dir(c?.chgPct ?? null)}`}>{c ? pct(c.chgPct) : '\u00a0'}</span>
                </button>
              ))}
            </div>
            <div className="tband-chart-head">
              <div>
                <p className="tband-chart-name">{chart?.name ?? '\u00a0'}</p>
                <p className="tband-chart-price">
                  {chart ? money(chart.price, chart.points) : '\u00a0'}
                  {chart && <span className={dir(chart.chgPct)}> {pct(chart.chgPct)}</span>}
                </p>
                <p className="tband-chart-time">
                  {chart?.time
                    ? open || chart.symbol === 'BTC-USD'
                      ? `${t.asOf} ${stamp(chart.time)}`
                      : `${t.close} ${dateOnly(chart.time)}`
                    : '\u00a0'}
                </p>
              </div>
              <div className="tband-ranges">
                {RANGES.map((r) => (
                  <button key={r.key} type="button" className={range === r.days ? 'on' : ''} onClick={() => setRange(r.days)}>
                    {r.key === '1Y' ? t.year : r.key}
                  </button>
                ))}
                <span className={`tband-range-chg ${dir(rangeChg)}`}>{pct(rangeChg, 1)}</span>
              </div>
            </div>
            {chart ? (
              <AreaChart chart={chart} range={range} fmt={(v) => money(v, chart.points, v >= 1000 ? 0 : 2)} day={day} />
            ) : (
              <div className="tband-plot tband-skel" />
            )}
            {chart && chart.w52Low !== null && chart.w52High !== null && (
              <div className="tband-52">
                <span>
                  {t.low52} {money(chart.w52Low, chart.points)}
                </span>
                <span className="tband-52-bar">
                  <span
                    style={{
                      left: `${Math.min(100, Math.max(0, ((chart.price - chart.w52Low) / (chart.w52High - chart.w52Low || 1)) * 100))}%`,
                    }}
                  />
                </span>
                <span>
                  {t.high52} {money(chart.w52High, chart.points)}
                </span>
              </div>
            )}
          </div>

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
                    <li key={d?.symbol ?? i} style={{ background: heat(d?.chgPct ?? null) }} title={d?.name}>
                      <b>{d?.label ?? '\u00a0'}</b>
                      <span>{d ? pct(d.chgPct, 1) : '\u00a0'}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>

        <div className="tband-row">
          <div className="tband-panel">
            <p className="tband-label">{t.moved}</p>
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
                    {num(r.value, r.unit === 'USD' ? 4 : r.key === 'EA_HICP' || r.key === 'CPIAUCSL' ? 1 : 2)}
                    {r.unit === '%' ? '%' : ''}
                  </b>
                  <small>
                    {t.sourceNames[r.source] ?? r.source.replace(/ via FRED$/, '')} · {when(r.date)}
                  </small>
                </li>
              ))}
            </ul>
          </div>

          <div className="tband-panel">
            <p className="tband-label">{t.insiders}</p>
            <ul className="tband-list">
              {(data?.insiders ?? []).map((r) => (
                <li key={r.url + r.owner + r.date}>
                  <a href={r.url} target="_blank" rel="noopener noreferrer">
                    <span className="tband-ticker">{r.ticker}</span> {person(r.owner)}
                  </a>
                  <b className={r.side === 'BUY' ? 'up' : ''}>
                    {r.valueUSD === null ? '—' : lang === 'es' ? `${num(r.valueUSD / 1e6, 1)} M$` : `$${num(r.valueUSD / 1e6, 1)}M`}
                  </b>
                  <small>
                    {r.side === 'BUY' ? t.buy : t.sell}
                    {r.plan10b5_1 ? ` ${t.plan}` : ''} · {when(r.date)}
                  </small>
                </li>
              ))}
            </ul>
          </div>

          <div className="tband-panel">
            <p className="tband-label">{t.capex}</p>
            {data?.capex && (
              <>
                <p className="tband-capex">{t.billions(num(data.capex.totalB, 1))}</p>
                <p className="tband-capex-q">
                  {quarter(data.capex.quarter)}
                  {data.capex.yoyPct !== null && (
                    <>
                      {' · '}
                      <span className={dir(data.capex.yoyPct)}>{pct(data.capex.yoyPct, 0)}</span>{' '}
                      {t.vsYear(quarter(`${Number(data.capex.quarter.slice(0, 4)) - 1}${data.capex.quarter.slice(4)}`))}
                    </>
                  )}
                </p>
                <div className="tband-bars" aria-hidden="true">
                  {data.capex.series.map((s) => (
                    <span
                      key={s.q}
                      title={`${quarter(s.q)}: ${t.billions(num(s.totalB, 1))}`}
                      style={{ height: `${(s.totalB / Math.max(...data.capex!.series.map((x) => x.totalB))) * 100}%` }}
                    />
                  ))}
                </div>
                <p className="tband-foot">{t.capexOf(data.capex.companies)}</p>
              </>
            )}
          </div>
        </div>

        {data?.story && (
          <a href={data.story.url} className="tband-story">
            <span className="tband-story-kicker">{t.analysis}</span>
            <span className="tband-story-title">{data.story.title}</span>
            <span className="tband-story-date">
              {when(data.story.date)} <span aria-hidden="true">→</span>
            </span>
          </a>
        )}

        <footer className="tband-footer">
          <p>
            {updated && `${t.updated} ${updated}. `}
            {t.sources}
          </p>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a href="/terminal/" className="tband-more">
            {t.cta} <span aria-hidden="true">→</span>
          </a>
        </footer>
      </div>
    </section>
  );
}
