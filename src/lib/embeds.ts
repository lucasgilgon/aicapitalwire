import { chartHtml } from './chart';
import { formatDate } from './format';
import { observationFormatter, type Tracker } from './trackers';

type Lang = 'en' | 'es';

const CHART_TEXT = {
  en: { source: 'Source', more: 'Method and full series' },
  es: { source: 'Fuente', more: 'Ver el método y la serie completa (en inglés)' },
} as const;

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * Replaces `[chart:tracker-slug]` in the body with the tracker's own chart.
 *
 * Splicing HTML rather than interleaving React keeps the article's children
 * as direct descendants of `.article`, which is what the `> * + *` spacing and
 * the full-bleed rules in article.css select on. An unknown slug is dropped
 * rather than left as literal text.
 *
 * The chart is live: it carries the tracker's current series, not the one the
 * author saw. Given the article's publication date, the English caption says
 * how far the data runs, and when it runs past that date it says so, so a
 * reader does not take a December number for a figure the March text was
 * written against.
 */
export function embedCharts(
  html: string,
  trackers: Map<string, Tracker>,
  lang: Lang = 'en',
  pubDate?: string,
): string {
  const t = CHART_TEXT[lang];
  return html.replace(/<p>\s*\[chart:([a-z0-9-]+)\]\s*<\/p>/g, (_match, slug: string) => {
    const tracker = trackers.get(slug);
    if (!tracker) return '';

    let live = '';
    const last = tracker.series[tracker.series.length - 1];
    if (lang === 'en' && pubDate && last) {
      const observed = observationFormatter(tracker.series);
      live =
        Date.parse(last.date) > Date.parse(pubDate)
          ? ` The chart updates with the tracker: its data runs to ${observed(last.date)}, ` +
            `after this article was published on ${formatDate(pubDate)}.`
          : ` Data to ${observed(last.date)}.`;
    }

    return (
      `<div class="chart-block">` +
      `<p class="eyebrow">${escapeHtml(tracker.title)}</p>` +
      chartHtml({
        series: tracker.series,
        unit: tracker.unit,
        label: tracker.title,
        reference: tracker.reference,
        referenceLabel: tracker.referenceLabel,
      }) +
      `<p class="meta">${t.source}: ${escapeHtml(tracker.source.name)}.${live} ` +
      `<a href="/trackers/${tracker.slug}/">${t.more}</a>.</p>` +
      `</div>`
    );
  });
}

const TV_TEXT = {
  en: {
    eyebrow: 'Live chart',
    note:
      'Interactive daily chart from TradingView. It loads only when you ask for it, because ' +
      'doing so sets cookies from tradingview.com.',
    button: 'Load live chart',
    by: 'Chart by',
    caveat: 'Prices are indicative and may be delayed.',
  },
  es: {
    eyebrow: 'Gráfico en directo',
    note:
      'Gráfico diario interactivo de TradingView. Solo se carga si lo pides, porque al hacerlo ' +
      'tradingview.com instala cookies.',
    button: 'Cargar el gráfico',
    by: 'Gráfico de',
    caveat: 'Los precios son orientativos y pueden llevar retraso.',
  },
} as const;

/**
 * Replaces `[tv:EXCHANGE:SYMBOL]` with a live TradingView chart the reader has
 * to ask for.
 *
 * Nothing from tradingview.com is fetched until the button is pressed, so the
 * embed cannot set third-party storage on a reader who never wanted it, and it
 * stays off the critical path. Without JavaScript the placeholder degrades to
 * a link to the symbol on TradingView, which also satisfies the attribution
 * their terms require.
 */
export function embedTradingView(html: string, lang: Lang = 'en'): string {
  const t = TV_TEXT[lang];
  return html.replace(
    /<p>\s*\[tv:([A-Z0-9]+:[A-Z0-9._-]+)\]\s*<\/p>/g,
    (_match, symbol: string) => {
      const href = `https://www.tradingview.com/symbols/${symbol.replace(':', '-')}/`;

      return (
        `<figure class="tv" data-tv-symbol="${symbol}">` +
        `<div class="tv-slot" data-tv-slot>` +
        `<p class="eyebrow">${t.eyebrow} · ${symbol}</p>` +
        `<p class="tv-note">${t.note}</p>` +
        `<button type="button" class="tv-load" data-tv-load>${t.button}</button>` +
        `</div>` +
        `<figcaption class="meta">${t.by} ` +
        `<a href="${href}" target="_blank" rel="noopener">TradingView</a>. ` +
        `${t.caveat}</figcaption>` +
        `</figure>`
      );
    },
  );
}
