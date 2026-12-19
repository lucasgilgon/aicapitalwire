import type { TrackerPoint } from './trackers';

const W = 1000;
const H = 300;
// Breathing room top and bottom so the extremes never sit flush against the
// frame, where they collide with the scale labels and read as clipped.
const PAD = 22;
// The latest reading is marked with a dot. Without a matching inset it is drawn
// half outside the viewBox and reads as a rendering bug rather than a value.
const PAD_X = 5;

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/**
 * Everything interpolated here comes from our own content files rather than
 * from a reader, but building markup by concatenation is exactly how that
 * stops being true, so escape it anyway.
 */
const esc = (value: string) => value.replace(/[&<>"']/g, (c) => ESCAPES[c]);

export const shortDate = (iso: string, lang: 'en' | 'es' = 'en') =>
  new Date(iso).toLocaleDateString(lang === 'es' ? 'es-ES' : 'en-GB', {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

/**
 * Path data for a small inline trend line: the shape of the series, nothing
 * more. It is decoration beside a number that is printed in full, so it has no
 * axes and is hidden from assistive technology by the component that draws it.
 */
export function sparklinePath(series: TrackerPoint[], w = 120, h = 32, pad = 3) {
  const values = series.map((p) => p.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const x = (i: number) => pad + (i / Math.max(1, series.length - 1)) * (w - pad * 2);
  const y = (v: number) => h - pad - ((v - min) / span) * (h - pad * 2);
  const d = `M${series.map((p, i) => `${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join('L')}`;
  const last = series[series.length - 1];
  return { d, end: { x: x(series.length - 1), y: y(last.value) }, w, h };
}

export interface ChartOptions {
  series: TrackerPoint[];
  unit: string;
  label: string;
  reference?: number;
  referenceLabel?: string;
  /** Language of the date labels and the screen-reader description. */
  lang?: 'en' | 'es';
}

/**
 * A line chart as a string of HTML, built at build time.
 *
 * It is a string rather than a component because articles are compiled
 * Markdown spliced into `.article`, whose spacing rules select direct
 * children — wrapping chunks of an article in React elements to interleave a
 * component would break every paragraph gap in the piece. One implementation
 * serving both the article and the tracker page is worth more than the
 * ergonomics of JSX here.
 *
 * The SVG carries geometry only. Every label is real HTML so the type stays
 * crisp at any width and remains selectable, translatable and readable by a
 * screen reader.
 */
export function chartHtml({ series, unit, label, reference, referenceLabel, lang = 'en' }: ChartOptions): string {
  const values = series.map((p) => p.value);
  // The threshold has to be inside the scale, or the line it explains is drawn
  // outside the frame and the chart quietly lies about the gap.
  const min = Math.min(...values, reference ?? Infinity);
  const max = Math.max(...values, reference ?? -Infinity);
  // A flat series would divide by zero and collapse onto one line.
  const span = max - min || Math.abs(max) || 1;

  const x = (i: number) => PAD_X + (i / (series.length - 1)) * (W - PAD_X * 2);
  const y = (v: number) => H - PAD - ((v - min) / span) * (H - PAD * 2);

  const line = `M${series.map((p, i) => `${x(i).toFixed(2)},${y(p.value).toFixed(2)}`).join('L')}`;
  const area = `${line}L${x(series.length - 1)},${H}L${x(0)},${H}Z`;
  const last = series[series.length - 1];
  const from = shortDate(series[0].date, lang);
  const to = shortDate(last.date, lang);
  // Spanish writes the decimal comma.
  const num = (v: number) => (lang === 'es' ? String(v).replace('.', ',') : String(v));

  const alt =
    lang === 'es'
      ? `${label}, de ${from} a ${to}. Entre ${num(min)} y ${num(max)} (${unit}).`
      : `${label}, ${from} to ${to}. Range ${min} to ${max} ${unit}.`;

  const refLine =
    reference === undefined
      ? ''
      : `<line x1="0" x2="${W}" y1="${y(reference)}" y2="${y(reference)}" ` +
        'stroke="var(--color-ink-mute)" stroke-width="1" stroke-dasharray="5 4" ' +
        'vector-effect="non-scaling-stroke" />';

  const refNote =
    referenceLabel === undefined
      ? ''
      : `<span class="ml-2 whitespace-nowrap"><span aria-hidden="true" class="mr-1">&#8212; &#8212;</span>${esc(
          referenceLabel,
        )} (${reference === undefined ? '' : num(reference)})</span>`;

  return (
    '<figure class="mt-6">' +
    // The scale labels live in a gutter beside the plot, not on top of it. A
    // rising series ends exactly where the maximum is written, and an opaque
    // label there hides the most recent reading — the one the chart is for.
    '<div class="relative pr-16">' +
    `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(alt)}" class="block w-full">` +
    `<path d="${area}" fill="var(--color-accent)" opacity="0.07" />` +
    refLine +
    `<path d="${line}" fill="none" stroke="var(--color-ink)" stroke-width="1.75" ` +
    'stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke" />' +
    `<circle cx="${x(series.length - 1)}" cy="${y(last.value)}" r="4" fill="var(--color-accent)" />` +
    '</svg>' +
    // The extremes of the scale, so the line cannot mislead about its range.
    `<span class="meta absolute right-0 top-0">${num(max)}</span>` +
    `<span class="meta absolute bottom-0 right-0">${num(min)}</span>` +
    '</div>' +
    '<figcaption class="meta mt-2 flex justify-between border-t border-rule pt-2">' +
    `<span>${esc(from)}</span>` +
    `<span>${esc(unit)}${refNote}</span>` +
    `<span>${esc(to)}</span>` +
    '</figcaption>' +
    '</figure>'
  );
}
