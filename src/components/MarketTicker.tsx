'use client';

import { useEffect, useState } from 'react';
import { instruments, type QuotesPayload } from '@/lib/markets';

/**
 * The market tape under the masthead: delayed prices for the indices, stocks
 * and commodities the desk writes about, scrolling right to left.
 *
 * Adapted from the ACW://TERMINAL mini-ticker. The terminal could fall back to
 * Finnhub straight from the browser, but that puts an API key in the page and
 * hands every reader's IP to a third party, which the privacy policy says we
 * don't do. Here the only source is our own /api/quotes/ route.
 *
 * The strip keeps its height while the quotes load so nothing below it jumps,
 * and disappears if there is nothing to show rather than showing an error.
 */

const REFRESH_MS = 60_000;
const ENDPOINT = '/api/quotes/';
const CCY: Record<string, string> = { USD: '$', EUR: '€', JPY: '¥', GBP: '£', HKD: 'HK$' };

const copy = {
  en: { region: 'Market prices, delayed', terminal: 'Terminal →', open: 'Open ACW://TERMINAL', locale: 'en-US' },
  es: { region: 'Cotizaciones, con retraso', terminal: 'Terminal →', open: 'Abrir ACW://TERMINAL', locale: 'es-ES' },
};

export default function MarketTicker({ lang = 'en' }: { lang?: 'en' | 'es' }) {
  const t = copy[lang];
  const [data, setData] = useState<QuotesPayload | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;
    let cancelled = false;

    const load = () =>
      fetch(ENDPOINT)
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
        .then((j: QuotesPayload) => {
          if (cancelled || !j?.quotes || !Object.keys(j.quotes).length) return;
          setData(j);
        })
        .catch(() => {
          // Keep the last good tape if a refresh fails; hide only if we never had one.
          if (!cancelled) setFailed(true);
        });

    const start = () => {
      if (!timer) timer = setInterval(load, REFRESH_MS);
    };
    const stop = () => {
      if (timer) clearInterval(timer);
      timer = null;
    };
    // No point polling a tab nobody is looking at.
    const onVisibility = () => {
      if (document.hidden) stop();
      else {
        load();
        start();
      }
    };

    load();
    if (!document.hidden) start();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelled = true;
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  if (failed && !data) return null;

  const items = data
    ? instruments.flatMap((i) => {
        const q = data.quotes[i.symbol];
        return q ? [{ ...i, ...q }] : [];
      })
    : [];

  const price = (v: number) =>
    v.toLocaleString(t.locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const pct = (v: number | null) =>
    v === null
      ? '—'
      : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toLocaleString(t.locale, {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })}%`;
  const dir = (v: number | null) => (v === null || v === 0 ? 'flat' : v > 0 ? 'up' : 'dn');

  const run = (copyIndex: number) => (
    <ul className="ticker-run" aria-hidden={copyIndex > 0 || undefined}>
      {items.map((q) => (
        <li key={q.symbol} className="ticker-item">
          <span className="ticker-sym">{q.label}</span>
          <span className="ticker-px">
            {/* An index or a rate has no currency sign in front of it. */}
            {q.symbol.startsWith('^') || q.symbol.endsWith('=X') || q.symbol === 'DX-Y.NYB'
              ? ''
              : (CCY[q.currency ?? ''] ?? '')}
            {price(q.price)}
          </span>
          <span className={`ticker-chg ${dir(q.chgPct)}`}>{pct(q.chgPct)}</span>
        </li>
      ))}
    </ul>
  );

  return (
    <section aria-label={t.region} className="ticker">
      {/* A static app in public/, outside the router. */}
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      <a href="/terminal/" className="ticker-label" title={t.open}>
        {t.terminal}
      </a>
      <div className="ticker-viewport">
        {items.length > 0 && (
          // Two identical runs so the loop at -50% is seamless. The second is
          // hidden from screen readers so the list is read once.
          <div className="ticker-track">
            {run(0)}
            {run(1)}
          </div>
        )}
      </div>
    </section>
  );
}
