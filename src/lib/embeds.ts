import { chartHtml, shortDate } from './chart';
import type { Grafico } from './graficos';
import type { Tracker } from './trackers';

type Lang = 'en' | 'es';

const CHART_TEXT = {
  en: { source: 'Source', more: 'See the method and the full series' },
  es: { source: 'Fuente', more: 'Ver el método y la serie completa (en inglés)' },
} as const;

/**
 * Replaces `[chart:tracker-slug]` in the body with the tracker's own chart.
 *
 * Splicing HTML rather than interleaving React keeps the article's children
 * as direct descendants of `.article`, which is what the `> * + *` spacing and
 * the full-bleed rules in article.css select on. An unknown slug is dropped
 * rather than left as literal text.
 */
export function embedCharts(html: string, trackers: Map<string, Tracker>, lang: Lang = 'en'): string {
  const t = CHART_TEXT[lang];
  return html.replace(/<p>\s*\[chart:([a-z0-9-]+)\]\s*<\/p>/g, (_match, slug: string) => {
    const tracker = trackers.get(slug);
    if (!tracker) return '';

    return (
      `<p class="eyebrow">${tracker.title}</p>` +
      chartHtml({
        series: tracker.series,
        unit: tracker.unit,
        label: tracker.title,
        reference: tracker.reference,
        referenceLabel: tracker.referenceLabel,
      }) +
      `<p class="meta">${t.source}: ${tracker.source.name}. ` +
      `<a href="/trackers/${tracker.slug}/">${t.more}</a>.</p>`
    );
  });
}

const GRAFICO_TEXT = {
  en: { latest: 'Latest', source: 'Source', retrieved: 'retrieved', data: 'Show the data', period: 'Period', value: 'Value' },
  es: { latest: 'Último dato', source: 'Fuente', retrieved: 'consultado el', data: 'Ver los datos', period: 'Periodo', value: 'Valor' },
} as const;

const escHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** "4" -> "4 %" in Spanish, "4%" in English; other units go in the table header. */
function formatValue(value: number, unit: string, lang: Lang): string {
  const n = value.toLocaleString(lang === 'es' ? 'es-ES' : 'en-GB', { maximumFractionDigits: 3 });
  if (unit.startsWith('%')) return lang === 'es' ? `${n} %` : `${n}%`;
  return `${n} ${unit}`;
}

/** A month as "nov 2026"; a quarter as "T3 2026" / "Q3 2026". */
function periodLabel(date: string, frecuencia: Grafico['frecuencia'], lang: Lang): string {
  if (frecuencia === 'Q') {
    const q = Math.floor(Number(date.slice(5, 7)) / 3) + 1;
    return `${lang === 'es' ? 'T' : 'Q'}${q} ${date.slice(0, 4)}`;
  }
  return shortDate(date, lang);
}

/**
 * Replaces `[grafico:slug]` with the official series the office saved for the
 * article: the chart, the latest reading written out, the source with the day
 * it was downloaded, and the numbers as a table for anyone who cannot or would
 * rather not read the line. An unknown slug is dropped, like `[chart:…]`.
 */
export function embedGraficos(html: string, graficos: Map<string, Grafico>, lang: Lang = 'en'): string {
  const t = GRAFICO_TEXT[lang];
  return html.replace(/<p>\s*\[grafico:([a-z0-9-]+)\]\s*<\/p>/g, (_match, slug: string) => {
    const g = graficos.get(slug);
    if (!g) return '';
    const last = g.puntos[g.puntos.length - 1];
    const unitNote = g.unidad.startsWith('%') && g.unidad !== '%' ? ` (${escHtml(g.unidad)})` : '';
    const rows = [...g.puntos]
      .reverse()
      .map((p) => `<tr><td>${escHtml(periodLabel(p.date, g.frecuencia, lang))}</td><td>${escHtml(formatValue(p.value, g.unidad, lang))}</td></tr>`)
      .join('');
    return (
      `<p class="eyebrow">${escHtml(g.titulo)}</p>` +
      chartHtml({ series: g.puntos, unit: g.unidad, label: g.titulo, lang }) +
      `<p class="meta">${t.latest}: <strong>${escHtml(formatValue(last.value, g.unidad, lang))}</strong> ` +
      `(${escHtml(periodLabel(last.date, g.frecuencia, lang))}). ` +
      `${t.source}: <a href="${escHtml(g.fuente.url)}" rel="nofollow noopener" target="_blank">${escHtml(g.fuente.nombre)}</a>, ` +
      `${t.retrieved} ${escHtml(shortDay(g.consultado, lang))}.</p>` +
      `<details class="datos"><summary>${t.data}</summary><div class="table-scroll"><table>` +
      `<thead><tr><th>${t.period}</th><th>${t.value}${unitNote}</th></tr></thead><tbody>${rows}</tbody>` +
      '</table></div></details>'
    );
  });
}

const shortDay = (iso: string, lang: Lang) =>
  new Date(iso).toLocaleDateString(lang === 'es' ? 'es-ES' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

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
