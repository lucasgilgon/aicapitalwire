import type { Metadata } from 'next';
import Link from 'next/link';
import { changeClass, formatChange, getTrackers, latestChange } from '@/lib/trackers';
import { categoryMap, site } from '@/lib/site';
import JsonLd from '@/components/JsonLd';
import { getInfra } from '@/lib/infra';
import { INFRA_PATH } from '@/components/infra/InfraPagina';

const title = 'Trackers';
const description =
  'Numbers we keep updated instead of publishing once. Every series is pulled from a primary ' +
  'source — a government statistical agency or a company filing — and every page shows the ' +
  'method, the source and the full underlying data.';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: '/trackers/' },
  openGraph: { type: 'website', title, description },
};

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

export default async function TrackersPage() {
  const trackers = await getTrackers();
  // The AI-infrastructure tracker is listed once it holds verified projects (never the development fixture).
  const infra = await getInfra();
  const conInfra = infra.proyectos.length > 0 && !infra.sintetico;

  return (
    <div className="mx-auto w-full max-w-4xl px-5 py-12">
      <header className="border-b-2 border-rule-strong pb-6">
        <p className="eyebrow">Living data</p>
        <h1 className="t-h2 mt-2">{title}</h1>
        <p className="mt-3 max-w-2xl text-lg leading-relaxed text-ink-soft">{description}</p>
      </header>

      {conInfra && (
        <section className="border-b border-rule py-7">
          <p className="eyebrow">Living investigation</p>
          <Link href={INFRA_PATH.en} className="t-h5 headline-link mt-2 block">
            Who finances and builds AI infrastructure
          </Link>
          <p className="mt-2 max-w-2xl leading-relaxed text-ink-soft">
            {infra.proyectos.length} data-centre projects: operator, location, power, money, financing, status and the
            companies around them. Every value links to the issuer&rsquo;s document; every change keeps what it replaced.
          </p>
          <p className="meta mt-2">Updated {fmtDate(infra.actualizado)} · Sources: issuers&rsquo; own documents</p>
        </section>
      )}

      {trackers.length === 0 ? (
        <p className="mt-10 text-ink-mute">No trackers published yet.</p>
      ) : (
        <ul className="divide-y divide-rule">
          {trackers.map((tracker) => {
            const { latest, absolute, percent, direction } = latestChange(tracker.series);
            return (
              <li key={tracker.slug} className="py-7">
                <p className="eyebrow">{categoryMap[tracker.category]?.name}</p>
                <Link href={`/trackers/${tracker.slug}`} className="t-h5 headline-link mt-2 block">
                  {tracker.title}
                </Link>
                <p className="mt-2 max-w-2xl leading-relaxed text-ink-soft">{tracker.question}</p>
                <p className="mt-3 font-display text-2xl font-semibold tabular-nums text-ink">
                  {latest.value}
                  <span className="ml-2 text-sm font-normal text-ink-mute">{tracker.unit}</span>
                  <span className={`ml-3 text-sm font-semibold ${changeClass(direction)}`}>
                    {formatChange(absolute, percent, direction)}
                  </span>
                </p>
                <p className="meta mt-2">
                  Updated {fmtDate(tracker.updated)} · Source: {tracker.source.name}
                </p>
              </li>
            );
          })}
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
