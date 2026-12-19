'use client';

import { useEffect, useState } from 'react';

/**
 * The front page's door into ACW://TERMINAL: a dark panel at the top of the
 * rail with the live GPR gauge, six benchmarks with their month, and the day's
 * biggest movers. The whole card is the link. It keeps its size while loading
 * so the rail doesn't jump, and its numbers are the terminal's own.
 */

type Item = { symbol: string; label: string; price: number; chgPct: number | null; points: boolean; sparkline: number[] };
type Summary = {
  generatedUTC: string;
  session?: { state: string | null; time: number | null } | null;
  gpr: { value: number; band: string } | null;
  quotes: Item[];
  gainers: Item[];
  losers: Item[];
};

const copy = {
  en: {
    kicker: 'Markets data, risk and official figures',
    gpr: 'Geopolitical risk',
    movers: 'Biggest moves',
    cta: 'Open the terminal',
    blurb: 'Indices, AI and chip stocks, defense, oil, Fed and ECB data, insider trades.',
    delayed: 'Quotes delayed up to 15 min',
    lastClose: 'US prices: last close,',
    open: 'Market open',
    closed: 'Market closed',
    locale: 'en-US',
    bands: {} as Record<string, string>,
  },
  es: {
    kicker: 'Mercados, riesgo y cifras oficiales',
    gpr: 'Riesgo geopolítico',
    movers: 'Mayores movimientos',
    cta: 'Abrir el terminal',
    blurb: 'Índices, IA y chips, defensa, petróleo, datos de la Fed y el BCE, compras de directivos.',
    delayed: 'Cotizaciones con hasta 15 min de retraso',
    lastClose: 'Precios de EE. UU.: último cierre,',
    open: 'Mercado abierto',
    closed: 'Mercado cerrado',
    locale: 'es-ES',
    bands: { CALM: 'CALMA', LOW: 'BAJO', ELEVATED: 'ELEVADO', HIGH: 'ALTO', EXTREME: 'EXTREMO' } as Record<string, string>,
  },
};

/** A month of closes in neutral grey: the colour belongs to the day's change beside it, not to the month. */
function Spark({ points }: { points: number[] }) {
  if (points.length < 2) return null;
  const w = 56;
  const h = 16;
  const mn = Math.min(...points);
  const mx = Math.max(...points);
  const d = points
    .map((p, i) => `${((i / (points.length - 1)) * w).toFixed(1)},${(h - ((p - mn) / (mx - mn || 1)) * h).toFixed(1)}`)
    .join(' ');
  return (
    <svg viewBox={`0 0 ${w} ${h}`} width={w} height={h} aria-hidden="true" className="tcard-spark">
      <polyline points={d} fill="none" stroke="#8b9097" strokeWidth="1.2" />
    </svg>
  );
}

export default function TerminalCard({ lang = 'en' }: { lang?: 'en' | 'es' }) {
  const t = copy[lang];
  const [data, setData] = useState<Summary | null>(null);

  useEffect(() => {
    let alive = true;
    const load = () =>
      fetch('/api/terminal-summary/')
        .then((r) => (r.ok ? r.json() : null))
        .then((j: Summary | null) => {
          if (alive && j?.quotes?.length) setData(j);
        })
        .catch(() => {});
    load();
    const id = setInterval(() => {
      if (!document.hidden) load();
    }, 60_000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  const num = (v: number, dp = 2) =>
    v.toLocaleString(t.locale, { minimumFractionDigits: dp, maximumFractionDigits: dp, useGrouping: 'always' } as Intl.NumberFormatOptions);
  const pct = (v: number | null) =>
    v === null ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${num(Math.abs(v))}%`;
  const dir = (v: number | null) => (v === null || v === 0 ? '' : v > 0 ? 'up' : 'dn');
  const price = (q: Item) => {
    const v = num(q.price, q.price >= 10000 ? 0 : 2);
    return q.points ? v : lang === 'es' ? `${v} $` : `$${v}`;
  };
  const open = data?.session?.state === 'REGULAR';
  const closedAt = data?.session?.time
    ? new Date(data.session.time * 1000).toLocaleDateString(t.locale, { weekday: 'short', day: 'numeric', month: 'short' })
    : '';

  const gauge = data?.gpr;

  return (
    // A static app in public/, outside the router: a plain link.
    // eslint-disable-next-line @next/next/no-html-link-for-pages
    <a href="/terminal/" className="tcard" aria-label={`ACW://TERMINAL — ${t.cta}`}>
      <div className="tcard-head">
        <span className="tcard-brand">ACW://TERMINAL</span>
        {data && (
          <span className={`tcard-live${open ? '' : ' off'}`}>
            <span className="tcard-dot" aria-hidden="true" />
            {open ? t.open : t.closed}
          </span>
        )}
      </div>
      <p className="tcard-kicker">{t.kicker}</p>

      <div className="tcard-gpr">
        <div>
          <p className="tcard-label">{t.gpr}</p>
          <p className="tcard-band">
            {gauge ? (t.bands[gauge.band] ?? gauge.band) : '—'}
          </p>
        </div>
        <p className="tcard-gauge">
          {gauge ? gauge.value : '··'}
          <span>/100</span>
        </p>
      </div>
      <div className="tcard-meter" aria-hidden="true">
        <span style={{ width: `${gauge?.value ?? 0}%` }} />
      </div>

      <ul className="tcard-quotes">
        {(data?.quotes ?? Array.from({ length: 6 }, () => null)).map((q, i) =>
          q ? (
            <li key={q.symbol}>
              <span className="tcard-sym">{q.label}</span>
              <Spark points={q.sparkline} />
              <span className="tcard-px">{price(q)}</span>
              <span className={`tcard-chg ${dir(q.chgPct)}`}>{pct(q.chgPct)}</span>
            </li>
          ) : (
            <li key={i} className="tcard-skel" />
          ),
        )}
      </ul>

      {data && (
        <div className="tcard-movers">
          <p className="tcard-label">{t.movers}</p>
          <p>
            {[...data.gainers, ...data.losers].map((q) => (
              <span key={q.symbol} className={`tcard-chip ${dir(q.chgPct)}`}>
                {q.label} {pct(q.chgPct)}
              </span>
            ))}
          </p>
        </div>
      )}

      <p className="tcard-blurb">{t.blurb}</p>
      <span className="tcard-cta">
        {t.cta} <span aria-hidden="true">→</span>
      </span>
      <p className="tcard-foot">{data && !open && closedAt ? `${t.lastClose} ${closedAt}` : t.delayed}</p>
    </a>
  );
}
