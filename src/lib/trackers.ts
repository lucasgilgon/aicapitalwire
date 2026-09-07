import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import matter from 'gray-matter';
import { marked } from 'marked';
import type { CategorySlug } from './site';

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

/** "+6.3 (+7.0%)", or "No change" when the reading has not moved. */
export function formatChange(absolute: number, percent: number, direction: string) {
  if (direction === 'flat') return 'No change';
  const sign = absolute > 0 ? '+' : '';
  return `${sign}${absolute.toFixed(1)} (${sign}${percent.toFixed(1)}%)`;
}

export const changeClass = (direction: string) =>
  direction === 'flat' ? 'text-ink-mute' : direction === 'up' ? 'text-accent' : 'text-flag';
