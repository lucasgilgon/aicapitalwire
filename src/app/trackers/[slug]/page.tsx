import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  cadenceLabel,
  changeClass,
  formatChange,
  freshness,
  getTracker,
  getTrackers,
  latestChange,
  observationFormatter,
  renderTrackerBody,
} from '@/lib/trackers';
import { formatDate, formatDateLong } from '@/lib/format';
import { pageMetadata } from '@/lib/seo';
import { categoryMap, site } from '@/lib/site';
import { chartHtml } from '@/lib/chart';
import JsonLd from '@/components/JsonLd';
import '@/styles/article.css';

export const dynamicParams = false;

export async function generateStaticParams() {
  return (await getTrackers()).map((t) => ({ slug: t.slug }));
}

export async function generateMetadata(
  props: PageProps<'/trackers/[slug]'>,
): Promise<Metadata> {
  const { slug } = await props.params;
  const tracker = await getTracker(slug);
  if (!tracker) return {};

  return pageMetadata({
    title: tracker.title,
    description: tracker.question,
    path: `/trackers/${tracker.slug}/`,
  });
}

export default async function TrackerPage(props: PageProps<'/trackers/[slug]'>) {
  const { slug } = await props.params;
  const tracker = await getTracker(slug);
  if (!tracker) notFound();

  const category = categoryMap[tracker.category];
  const { latest, previous, absolute, percent, direction } = latestChange(tracker.series);
  const fresh = freshness(tracker);
  const observed = observationFormatter(tracker.series);
  const observedLong = observationFormatter(tracker.series, 'long');
  const url = `${site.url}/trackers/${tracker.slug}/`;

  return (
    <div className="mx-auto w-full max-w-3xl px-5 py-10">
      <nav aria-label="Breadcrumb" className="meta mb-8">
        <Link href="/" className="hover:text-ink">
          Home
        </Link>
        <span className="sep" aria-hidden="true">/</span>
        <Link href="/trackers" className="hover:text-ink">
          Trackers
        </Link>
      </nav>

      <article>
        <header>
          <p className="eyebrow">{category?.name}</p>
          <h1 className="t-h1 mt-3">{tracker.title}</h1>
          <p className="dek mt-5">{tracker.question}</p>
        </header>

        <p className="mt-8 border-t-2 border-rule-strong pt-5 font-display text-5xl font-semibold leading-none tabular-nums text-ink">
          {latest.value}
          <span className="ml-3 align-middle text-base font-normal text-ink-mute">
            {tracker.unit}
          </span>
        </p>
        <p className="meta mt-2">
          <span className={`font-semibold ${changeClass(direction)}`}>
            {formatChange(absolute, percent, direction)}
          </span>{' '}
          since {observed(previous.date)}
        </p>
        <dl className="meta mt-4 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 border-t border-rule pt-3">
          <dt>Latest observation</dt>
          <dd className="text-ink-soft">
            <time dateTime={latest.date}>{observedLong(latest.date)}</time> ·{' '}
            {cadenceLabel[fresh.cadence].toLowerCase()}
          </dd>
          <dt>Source last checked</dt>
          <dd className="text-ink-soft">
            <time dateTime={tracker.source.retrieved}>
              {formatDateLong(tracker.source.retrieved)}
            </time>
          </dd>
        </dl>
        {fresh.stale && (
          <p className="mt-3 border-l-2 border-flag pl-3 text-sm font-semibold text-flag">
            Stale: the latest observation is {Math.round(fresh.ageDays / 30)} months old, longer
            than this series normally takes to update.
          </p>
        )}

        <div
          dangerouslySetInnerHTML={{
            __html: chartHtml({
              series: tracker.series,
              unit: tracker.unit,
              label: tracker.title,
              reference: tracker.reference,
              referenceLabel: tracker.referenceLabel,
            }),
          }}
        />

        {tracker.body.trim() && (
          <div
            className="article mt-8"
            dangerouslySetInnerHTML={{ __html: renderTrackerBody(tracker.body) }}
          />
        )}

        {/*
          Method and source sit on the page, not behind a link. A number a
          reader cannot check is an assertion, and assertions are what we are
          trying not to publish.
        */}
        <section className="mt-10 border-t border-rule pt-5">
          <p className="eyebrow">How this is measured</p>
          <p className="mt-3 text-sm leading-relaxed text-ink-soft">{tracker.method}</p>
          <p className="meta mt-4">
            Source:{' '}
            <a
              href={tracker.source.url}
              rel="noopener noreferrer"
              target="_blank"
              className="font-semibold text-ink underline underline-offset-2 decoration-accent"
            >
              {tracker.source.name}
            </a>
            <span className="sep" aria-hidden="true">·</span>
            Checked {formatDate(tracker.source.retrieved)}
            <span className="sep" aria-hidden="true">·</span>
            Data to {observed(latest.date)}
          </p>
        </section>

        <details className="mt-8 border-t border-rule pt-5">
          <summary className="eyebrow cursor-pointer">All observations</summary>
          <div className="table-scroll article mt-4">
            <table>
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">{tracker.unit}</th>
                </tr>
              </thead>
              <tbody>
                {[...tracker.series].reverse().map((point) => (
                  <tr key={point.date}>
                    <td>{observed(point.date)}</td>
                    <td className="tabular-nums">{point.value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </article>

      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'Dataset',
          name: tracker.title,
          description: tracker.question,
          url,
          license: 'https://creativecommons.org/licenses/by/4.0/',
          creator: { '@id': `${site.url}/#organization` },
          isAccessibleForFree: true,
          dateModified: tracker.updated,
          temporalCoverage: `${tracker.series[0].date}/${latest.date}`,
          variableMeasured: { '@type': 'PropertyValue', name: tracker.title, unitText: tracker.unit },
          isBasedOn: { '@type': 'CreativeWork', name: tracker.source.name, url: tracker.source.url },
        }}
      />
    </div>
  );
}
