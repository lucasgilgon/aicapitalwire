import type { Metadata } from 'next';
import { getTrackers } from '@/lib/trackers';
import { site } from '@/lib/site';
import { pageMetadata } from '@/lib/seo';
import TrackerSummary from '@/components/TrackerSummary';
import JsonLd from '@/components/JsonLd';

const title = 'Trackers';
/** Short enough for a search snippet; the page itself carries the longer standfirst. */
const description =
  'Rates, inflation, energy, the dollar, defence spending and AI capex, kept current from ' +
  'official sources — each with its source, method and full data.';

const standfirst =
  'Numbers we keep updated instead of publishing once. Every series comes from an official ' +
  'publisher — a central bank, statistical agency or international body, mostly retrieved ' +
  'through the St. Louis Fed’s FRED database, or the companies’ own SEC filings — and every ' +
  'page names the source and shows the method and the full underlying data.';

export const metadata: Metadata = pageMetadata({ title, description, path: '/trackers/' });

export default async function TrackersPage() {
  const trackers = await getTrackers();

  return (
    <div className="mx-auto w-full max-w-page px-5 py-10">
      <header className="border-b-2 border-rule-strong pb-8">
        <p className="eyebrow">Living data</p>
        <h1 className="t-h1 mt-2">{title}</h1>
        <p className="dek mt-4 max-w-3xl">{standfirst}</p>
        <p className="meta mt-4 max-w-3xl">
          Each tracker shows two dates: when its latest observation was recorded, and when we last
          checked the source. Official statistics are published with a lag, so the first is often
          weeks — for annual series, months — behind the second. A series that falls further behind
          than its schedule allows is marked stale.
        </p>
      </header>

      {trackers.length === 0 ? (
        <p className="mt-10 text-ink-mute">No trackers published yet.</p>
      ) : (
        <ul className="mt-8 grid gap-x-10 gap-y-12 sm:grid-cols-2 lg:grid-cols-3">
          {trackers.map((tracker) => (
            <li key={tracker.slug}>
              <TrackerSummary tracker={tracker} as="h2" />
            </li>
          ))}
        </ul>
      )}

      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'CollectionPage',
          name: title,
          description,
          url: `${site.url}/trackers/`,
          isPartOf: { '@id': `${site.url}/#website` },
          hasPart: trackers.map((t) => ({
            '@type': 'Dataset',
            name: t.title,
            url: `${site.url}/trackers/${t.slug}/`,
          })),
        }}
      />
    </div>
  );
}
