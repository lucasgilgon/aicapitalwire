'use client';

import { useEffect } from 'react';

/**
 * Activates the `[tv:SYMBOL]` placeholders that `embedCharts` splices into an
 * article body.
 *
 * The widget is loaded on click, never on page load. TradingView is a third
 * party that sets its own storage the moment its script runs, and this site
 * tells readers nothing is stored until they say so. A chart that contradicts
 * the privacy policy is not worth the engagement.
 *
 * It also keeps third-party JavaScript off the critical path entirely, which
 * is the difference between a fast article and a slow one.
 */

const SCRIPT = 'https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js';

function load(figure: HTMLElement) {
  const symbol = figure.dataset.tvSymbol;
  if (!symbol || figure.dataset.tvLoaded) return;
  figure.dataset.tvLoaded = 'true';

  const slot = figure.querySelector('[data-tv-slot]');
  if (!slot) return;

  // TradingView's loader looks for this exact structure and replaces the
  // inner div with its iframe.
  slot.innerHTML =
    '<div class="tradingview-widget-container">' +
    '<div class="tradingview-widget-container__widget"></div>' +
    '</div>';

  const container = slot.firstElementChild as HTMLElement;
  const script = document.createElement('script');
  script.src = SCRIPT;
  script.async = true;
  script.innerHTML = JSON.stringify({
    // Explicit dimensions rather than `autosize`. Autosize measures the
    // parent, and the parent here is a plain article figure with no height of
    // its own, so the widget collapses to its 150px minimum.
    width: '100%',
    height: 420,
    symbol,
    interval: 'D',
    timezone: 'Etc/UTC',
    // The site is a light-paper publication; a black chart would be a hole
    // in the middle of the page.
    theme: 'light',
    style: '1',
    locale: 'en',
    allow_symbol_change: false,
    hide_side_toolbar: true,
    save_image: false,
    support_host: 'https://www.tradingview.com',
  });
  container.appendChild(script);
}

export default function TradingViewEmbeds() {
  useEffect(() => {
    const figures = [...document.querySelectorAll<HTMLElement>('[data-tv-symbol]')];
    if (figures.length === 0) return;

    const onClick = (event: Event) => {
      const figure = (event.currentTarget as HTMLElement).closest<HTMLElement>('[data-tv-symbol]');
      if (figure) load(figure);
    };

    const buttons = figures.flatMap((f) => [...f.querySelectorAll('[data-tv-load]')]);
    buttons.forEach((b) => b.addEventListener('click', onClick));
    return () => buttons.forEach((b) => b.removeEventListener('click', onClick));
  }, []);

  return null;
}
