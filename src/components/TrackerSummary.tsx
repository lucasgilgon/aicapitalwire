import Link from 'next/link';
import { sparklinePath } from '@/lib/chart';
import { formatDate } from '@/lib/format';
import { categoryMap } from '@/lib/site';
import {
  cadenceLabel,
  changeClass,
  formatChange,
  freshness,
  latestChange,
  observationFormatter,
  type Tracker,
} from '@/lib/trackers';

function Sparkline({ tracker }: { tracker: Tracker }) {
  const { d, end, w, h } = sparklinePath(tracker.series.slice(-36));
  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      className="mt-3 block h-8 w-full max-w-[10rem]"
      aria-hidden="true"
      focusable="false"
      preserveAspectRatio="none"
    >
      <path
        d={d}
        fill="none"
        stroke="var(--color-ink)"
        strokeWidth="1.25"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
      <circle cx={end.x} cy={end.y} r="2.25" fill="var(--color-accent)" />
    </svg>
  );
}

/**
 * One tracker, summarised for a list: what it measures, the latest reading,
 * the move since the previous one, and — kept apart — the date of the data
 * and the date we last checked the source. A reading older than its series
 * normally allows is flagged in words, not just in colour.
 */
export default function TrackerSummary({
  tracker,
  as: Heading = 'h3',
}: {
  tracker: Tracker;
  as?: 'h2' | 'h3';
}) {
  const { latest, previous, absolute, percent, direction } = latestChange(tracker.series);
  const fresh = freshness(tracker);
  const category = categoryMap[tracker.category];
  const observed = observationFormatter(tracker.series);

  return (
    <article className="flex h-full flex-col border-t border-rule pt-4">
      {category && <p className="eyebrow">{category.short}</p>}
      <Heading className="t-h6 mt-1.5">
        <Link href={`/trackers/${tracker.slug}`} className="headline-link">
          {tracker.title}
        </Link>
      </Heading>
      <p className="mt-1.5 text-sm leading-snug text-ink-soft">{tracker.question}</p>

      <div className="mt-auto pt-4">
        <p className="font-display text-3xl font-semibold leading-none tabular-nums text-ink">
          {latest.value}
          <span className="ml-1.5 font-sans text-xs font-normal text-ink-mute">{tracker.unit}</span>
        </p>
        <p className="meta mt-1.5">
          <span className={`font-semibold ${changeClass(direction)}`}>
            {formatChange(absolute, percent, direction)}
          </span>{' '}
          vs {observed(previous.date)}
        </p>
        <Sparkline tracker={tracker} />
        <dl className="meta mt-3 grid grid-cols-[auto_1fr] gap-x-2 border-t border-rule pt-2 text-xs">
          <dt>Data to</dt>
          <dd className="text-ink-soft">
            <time dateTime={latest.date}>{observed(latest.date)}</time> ·{' '}
            {cadenceLabel[fresh.cadence].toLowerCase()}
          </dd>
          <dt>Checked</dt>
          <dd className="text-ink-soft">
            <time dateTime={tracker.source.retrieved}>{formatDate(tracker.source.retrieved)}</time>
          </dd>
          <dt>Source</dt>
          <dd className="text-ink-soft">{tracker.source.name}</dd>
        </dl>
        {fresh.stale && (
          <p className="mt-2 text-xs font-semibold text-flag">
            Stale: the latest observation is {Math.round(fresh.ageDays / 30)} months old.
          </p>
        )}
      </div>
    </article>
  );
}
