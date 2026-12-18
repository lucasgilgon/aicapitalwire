import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  changeClass,
  formatChange,
  getTracker,
  getTrackers,
  latestChange,
  renderTrackerBody,
} from '@/lib/trackers';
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

  return {
    title: tracker.title,
    description: tracker.question,
    alternates: { canonical: `/trackers/${tracker.slug}/` },
    openGraph: {
      type: 'website',
      title: tracker.title,
      description: tracker.question,
      url: `${site.url}/trackers/${tracker.slug}/`,
    },
  };
}

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

export default async function TrackerPage(props: PageProps<'/trackers/[slug]'>) {
  const { slug } = await props.params;
  const tracker = await getTracker(slug);
  if (!tracker) notFound();

  const category = categoryMap[tracker.category];
  const { latest, previous, absolute, percent, direction } = latestChange(tracker.series);
  const url = `${site.url}/trackers/${tracker.slug}/`;

  return (
    <div className="mx-auto w-full max-w-3xl px-5 py-12">
      <nav aria-label="Breadcrumb" className="meta mb-8">
        <Link href="/" className="hover:text-ink">
          Home
        </Link>
        <span className="mx-1.5 text-rule">/</span>
        <Link href="/trackers" className="hover:text-ink">
          Trackers
        </Link>
      </nav>

      <article>
        <header>
          <p className="eyebrow">{category?.name}</p>
          <h1 className="t-h2 mt-3 text-balance">{tracker.title}</h1>
          <p className="mt-5 font-display text-xl leading-relaxed text-ink-soft">
            {tracker.question}
          </p>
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
          since {fmtDate(previous.date)}
        </p>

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
            <span className="mx-1.5 text-rule">·</span>
            Retrieved {fmtDate(tracker.source.retrieved)}
            <span className="mx-1.5 text-rule">·</span>
            Updated {fmtDate(tracker.updated)}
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
                    <td>{fmtDate(point.date)}</td>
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
