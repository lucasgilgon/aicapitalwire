import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import matter from 'gray-matter';
import { marked } from 'marked';
import type { CategorySlug } from './site';
import { formatDate, formatDateLong } from './format';

const TRACKERS_DIR = join(process.cwd(), 'content/trackers');

export interface TrackerPoint {
  date: string;
  value: number;
}

/**
 * A number we keep instead of a story we tell once. Each tracker is one
 * question, one series and one citable source — a tracker without a source is
 * a claim, so `parse` refuses to build one.
 */
export interface Tracker {
  slug: string;
  title: string;
  /** The question the chart answers, in plain language. */
  question: string;
  /** Axis unit, e.g. "USD / barrel" or "% of GDP". */
  unit: string;
  category: CategorySlug;
  updated: string;
  /** How the number is derived. Shown under the chart, not hidden in a tooltip. */
  method: string;
  source: { name: string; url: string; retrieved: string };
  /** An optional threshold worth drawing: a policy target, or zero. */
  reference?: number;
  referenceLabel?: string;
  series: TrackerPoint[];
  body: string;
}

function parse(slug: string, raw: string): Tracker {
  const { data, content } = matter(raw);

  if (!data.source?.name || !data.source?.url) {
    throw new Error(`Tracker "${slug}" has no source. Every series must cite one.`);
  }

  const series: TrackerPoint[] = (data.series ?? [])
    .map(([date, value]: [string, number]) => ({ date, value }))
    .sort((a: TrackerPoint, b: TrackerPoint) => Date.parse(a.date) - Date.parse(b.date));

  if (series.length < 2) {
    throw new Error(`Tracker "${slug}" needs at least two observations to draw a line.`);
  }

  return {
    slug,
    title: data.title ?? slug,
    question: data.question ?? '',
    unit: data.unit ?? '',
    category: data.category ?? 'finance-markets',
    updated: data.updated ?? series[series.length - 1].date,
    method: data.method ?? '',
    source: data.source,
    reference: typeof data.reference === 'number' ? data.reference : undefined,
    referenceLabel: data.referenceLabel,
    series,
    body: content,
  };
}

/** Most recently updated first. */
export async function getTrackers(): Promise<Tracker[]> {
  let files: string[];
  try {
    files = await readdir(TRACKERS_DIR);
  } catch {
    return [];
  }

  const trackers = await Promise.all(
    files
      .filter((f) => f.endsWith('.md'))
      .map(async (f) =>
        parse(f.replace(/\.md$/, ''), await readFile(join(TRACKERS_DIR, f), 'utf8')),
      ),
  );

  return trackers.sort((a, b) => Date.parse(b.updated) - Date.parse(a.updated));
}

export async function getTracker(slug: string): Promise<Tracker | null> {
  try {
    return parse(slug, await readFile(join(TRACKERS_DIR, `${slug}.md`), 'utf8'));
  } catch {
    return null;
  }
}

export function renderTrackerBody(body: string): string {
  return marked.parse(body, { async: false, gfm: true });
}

/** The move since the previous observation, which is the only delta a reader asks for. */
export function latestChange(series: TrackerPoint[]) {
  const last = series[series.length - 1];
  const prev = series[series.length - 2];
  const absolute = last.value - prev.value;
  return {
    latest: last,
    previous: prev,
    absolute,
    percent: prev.value === 0 ? 0 : (absolute / Math.abs(prev.value)) * 100,
    // An unchanged reading is not a rise. Colouring it green would be a small
    // lie repeated on every tracker that happens to be flat.
    direction: absolute > 0 ? 'up' : absolute < 0 ? 'down' : 'flat',
  } as const;
}

/**
 * "▲ +6.3 (+7.0%)", or "No change" when the reading has not moved. The arrow
 * and the sign carry the direction, so it survives without colour.
 *
 * Small series (rates in %, spreads in points) need two decimals: a 25 basis
 * point move printed as "+0.3" is wrong in the way that matters.
 */
export function formatChange(absolute: number, percent: number, direction: string) {
  if (direction === 'flat') return 'No change';
  const sign = absolute > 0 ? '+' : '−';
  const arrow = absolute > 0 ? '▲' : '▼';
  const dp = Math.abs(absolute) < 1 ? 2 : 1;
  return `${arrow} ${sign}${Math.abs(absolute).toFixed(dp)} (${sign}${Math.abs(percent).toFixed(1)}%)`;
}

/**
 * Up is not good and down is not bad — a rising inflation print or a falling
 * yield curve is not a win. Direction is therefore shown in ink, never in the
 * green and red of a trading screen.
 */
export const changeClass = (direction: string) =>
  direction === 'flat' ? 'text-ink-mute' : 'text-ink';

const DAY = 86_400_000;

export type Cadence = 'monthly' | 'quarterly' | 'annual';

/** Inferred from the spacing of the observations, so no field can drift out of step with the data. */
export function cadence(series: TrackerPoint[]): Cadence {
  const gaps = series
    .slice(1)
    .map((p, i) => (Date.parse(p.date) - Date.parse(series[i].date)) / DAY)
    .sort((a, b) => a - b);
  const median = gaps[Math.floor(gaps.length / 2)] ?? 30;
  if (median > 200) return 'annual';
  if (median > 60) return 'quarterly';
  return 'monthly';
}

export const cadenceLabel: Record<Cadence, string> = {
  monthly: 'Monthly series',
  quarterly: 'Quarterly series',
  annual: 'Annual series',
};

/**
 * How old the latest observation is, judged against how often the series is
 * published. Official statistics arrive with a lag — CPI for November lands in
 * mid-December, SIPRI data trails by a year or more — so the allowance is
 * generous. Beyond it, the page says so rather than presenting an old number
 * as a current one.
 *
 * Evaluated when the site is built. The tracker workflow rebuilds the site
 * whenever new data arrives.
 */
export function freshness(tracker: Tracker, now = Date.now()) {
  const kind = cadence(tracker.series);
  const latest = tracker.series[tracker.series.length - 1];
  const ageDays = Math.floor((now - Date.parse(latest.date)) / DAY);
  const allowance = kind === 'annual' ? 550 : kind === 'quarterly' ? 200 : 80;
  return { cadence: kind, ageDays, stale: ageDays > allowance };
}

const monthFormat = (month: 'short' | 'long') =>
  new Intl.DateTimeFormat('en-GB', { month, year: 'numeric', timeZone: 'UTC' });

/**
 * How to print an observation date. Statistical agencies label a monthly
 * figure by the first of its month (FRED's CPI for November is dated
 * 2026-11-01) and an annual one by the last day of its year. Printing those as
 * "1 Nov 2026" or "31 Dec 2025" invents a precision the figure does not have,
 * so period series are printed as the period: "Nov 2026", "2025".
 */
export function observationFormatter(
  series: TrackerPoint[],
  length: 'short' | 'long' = 'short',
): (iso: string) => string {
  if (series.every((p) => p.date.endsWith('-01'))) {
    const month = monthFormat(length);
    return (iso) => month.format(new Date(iso));
  }
  if (series.every((p) => p.date.endsWith('-12-31'))) {
    return (iso) => iso.slice(0, 4);
  }
  return length === 'long' ? formatDateLong : formatDate;
}
