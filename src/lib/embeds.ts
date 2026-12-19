import { chartHtml, shortDate } from './chart';
import { formatDate } from './format';
import type { Grafico } from './graficos';
import { observationFormatter, type Tracker } from './trackers';
import type { FilaVisual, RelacionVisual, Visual } from './visuales';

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

const VISUAL_TEXT = {
  en: {
    item: 'Item',
    value: 'Value',
    date: 'Date',
    source: 'Source',
    unknown: 'unknown',
    document: 'document',
    each: 'Each row links to the document it comes from.',
    synthetic: 'Synthetic data for development: these are not real figures.',
    relacion: {
      opera: 'operates',
      construye: 'builds',
      suministra_chips: 'supplies chips to',
      suministra_energia: 'supplies power to',
      cliente: 'is a customer of',
      financia: 'finances',
      arrienda: 'leases to',
      socio: 'partners with',
    } as Record<string, string>,
    estado: { contrato_firmado: 'signed contract', acuerdo_preliminar: 'preliminary agreement', inferencia: 'our inference' } as Record<string, string>,
  },
  es: {
    item: 'Elemento',
    value: 'Valor',
    date: 'Fecha',
    source: 'Fuente',
    unknown: 'desconocido',
    document: 'documento',
    each: 'Cada fila enlaza con el documento del que sale.',
    synthetic: 'Datos sintéticos de desarrollo: no son cifras reales.',
    relacion: {
      opera: 'opera',
      construye: 'construye',
      suministra_chips: 'suministra chips a',
      suministra_energia: 'suministra energía a',
      cliente: 'es cliente de',
      financia: 'financia',
      arrienda: 'arrienda a',
      socio: 'es socio de',
    } as Record<string, string>,
    estado: { contrato_firmado: 'contrato firmado', acuerdo_preliminar: 'acuerdo preliminar', inferencia: 'inferencia nuestra' } as Record<string, string>,
  },
} as const;

type VisualText = (typeof VISUAL_TEXT)[Lang];

const unknownHtml = (t: VisualText) => `<span class="visual-unknown">${t.unknown}</span>`;

/** A link to the row's document, named by its host; "unknown" without one. */
function sourceHtml(url: string | null | undefined, t: VisualText): string {
  if (!url || !/^https?:\/\//.test(url)) return unknownHtml(t);
  let host: string = t.document;
  try {
    host = new URL(url).hostname.replace(/^www\./, '');
  } catch {
    // keep the generic name
  }
  return `<a href="${escHtml(url)}" rel="nofollow noopener" target="_blank">${escHtml(host)}</a>`;
}

const dateHtml = (fecha: string | null | undefined, lang: Lang, t: VisualText) => {
  if (!fecha) return unknownHtml(t);
  const label = /^\d{4}-\d{2}-\d{2}$/.test(fecha) ? shortDay(fecha, lang) : fecha;
  return `<time datetime="${escHtml(fecha)}">${escHtml(label)}</time>`;
};

/**
 * Rows as a table; with `barras`, each value also gets a bar scaled to the
 * largest one. The bar is decoration on top of the written figure (hidden
 * from screen readers), so the table is its own text alternative, and a row
 * whose figure code could not read keeps its text and gets no bar.
 */
function tableHtml(v: Visual, lang: Lang, t: VisualText, bars: boolean): string {
  const nums = v.filas.map((f) => (typeof f.numero === 'number' && f.numero >= 0 ? f.numero : null));
  const max = Math.max(0, ...nums.filter((n): n is number => n !== null));
  const unit = v.unidad ? ` (${escHtml(v.unidad)})` : '';
  const rows = v.filas
    .map((f: FilaVisual, i) => {
      const value = f.valor ? escHtml(f.valor) : unknownHtml(t);
      const n = nums[i];
      const bar = bars && n !== null && max > 0
        ? `<span class="visual-barra" style="--w:${Math.max(1, Math.round((n / max) * 1000) / 10)}%" aria-hidden="true"></span>`
        : '';
      return (
        `<tr><th scope="row">${escHtml(f.etiqueta)}</th>` +
        `<td class="visual-valor">${bar}<span class="visual-cifra">${value}</span></td>` +
        `<td data-label="${t.date}">${dateHtml(f.fecha, lang, t)}</td>` +
        `<td data-label="${t.source}">${sourceHtml(f.fuente_url, t)}</td></tr>`
      );
    })
    .join('');
  return (
    `<div class="table-scroll"><table class="visual-tabla${bars ? ' visual-con-barras' : ''}">` +
    `<thead><tr><th scope="col">${t.item}</th><th scope="col">${t.value}${unit}</th><th scope="col">${t.date}</th><th scope="col">${t.source}</th></tr></thead>` +
    `<tbody>${rows}</tbody></table></div>`
  );
}

/** Relations grouped by the company they start from; the status is written out, never colour alone. */
function relationsHtml(v: Visual, lang: Lang, t: VisualText): string {
  const rels: RelacionVisual[] = v.relaciones.length
    ? v.relaciones
    : v.filas.map((f) => ({ de: f.etiqueta, a: f.valor ?? '', tipo: '', estado: '', fecha: f.fecha, fuente_url: f.fuente_url }));
  const groups = new Map<string, RelacionVisual[]>();
  for (const r of rels) groups.set(r.de, [...(groups.get(r.de) ?? []), r]);
  const items = [...groups]
    .map(([de, list]) => {
      const lines = list
        .map((r) => {
          const verb = t.relacion[r.tipo] ?? r.tipo.replace(/_/g, ' ');
          const estado = r.estado ? `<span class="visual-estado visual-estado-${escHtml(r.estado)}">${escHtml(t.estado[r.estado] ?? r.estado)}</span>` : '';
          return (
            `<li><span class="visual-relacion">${escHtml(verb)} <strong>${r.a ? escHtml(r.a) : unknownHtml(t)}</strong></span>` +
            `<span class="visual-detalle">${estado}${estado ? ' · ' : ''}${dateHtml(r.fecha, lang, t)} · ${sourceHtml(r.fuente_url, t)}</span></li>`
          );
        })
        .join('');
      return `<li><p class="visual-origen">${escHtml(de)}</p><ul>${lines}</ul></li>`;
    })
    .join('');
  return `<ul class="visual-relaciones">${items}</ul>`;
}

/** Dated rows in order; rows without a date go last and say so. */
function timelineHtml(v: Visual, lang: Lang, t: VisualText): string {
  const rows = [...v.filas].sort((a, b) => {
    if (!a.fecha) return 1;
    if (!b.fecha) return -1;
    return a.fecha.localeCompare(b.fecha);
  });
  const items = rows
    .map(
      (f) =>
        `<li>${dateHtml(f.fecha, lang, t)}<p><strong>${escHtml(f.etiqueta)}</strong>${f.valor ? ` · ${escHtml(f.valor)}` : ''}</p>` +
        `<p class="visual-detalle">${t.source}: ${sourceHtml(f.fuente_url, t)}</p></li>`,
    )
    .join('');
  return `<ol class="visual-cronologia">${items}</ol>`;
}

/**
 * Replaces `[visual:slug]` with the visual the office's analysis step wrote
 * for the article (content/visuales/slug.json): a table, a bar list, a map of
 * relations or a timeline. Every row carries its date and a link to its
 * source document, and a field nobody documented reads "unknown". An unknown
 * slug is dropped, like `[grafico:…]`.
 */
export function embedVisuales(html: string, visuales: Map<string, Visual>, lang: Lang = 'en'): string {
  const t = VISUAL_TEXT[lang];
  return html.replace(/<p>\s*\[visual:([a-z0-9-]+)\]\s*<\/p>/g, (_match, slug: string) => {
    const v = visuales.get(slug);
    if (!v) return '';
    const inner =
      v.tipo === 'relaciones'
        ? relationsHtml(v, lang, t)
        : v.tipo === 'cronologia'
          ? timelineHtml(v, lang, t)
          : tableHtml(v, lang, t, v.tipo === 'barras');
    const notes = [v.nota ? escHtml(v.nota) : '', t.each, v.sintetico ? `<strong>${t.synthetic}</strong>` : ''].filter(Boolean).join(' ');
    return (
      `<figure class="visual visual-${v.tipo}"${v.sintetico ? ' data-sintetico' : ''}>` +
      `<figcaption><p class="eyebrow">${escHtml(v.titulo)}</p></figcaption>` +
      inner +
      `<p class="meta">${notes}</p>` +
      '</figure>'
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
