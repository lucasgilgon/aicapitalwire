import type { Metadata } from 'next';
import Link from 'next/link';
import Listado from '@/components/es/Listado';
import TerminalBand from '@/components/TerminalBand';
import TerminalCard from '@/components/TerminalCard';
import { getArticulos } from '@/lib/articles';
import { edicion, horaMadrid, fechaCorta, secciones } from '@/lib/es';

export async function generateMetadata(): Promise<Metadata> {
  const hay = (await getArticulos()).length >= edicion.minimoParaIndexar;
  return {
    alternates: {
      canonical: '/es/',
      // The two front pages are the two editions of one publication.
      ...(hay ? { languages: { en: '/', es: '/es/', 'x-default': '/' } } : {}),
      types: { 'application/rss+xml': `${edicion.url}/feed.xml` },
    },
  };
}

/**
 * The Spanish front page. The same newspaper hierarchy as the English one,
 * with a "Última hora" rail: the latest pieces, with the time they went up.
 */
export default async function PortadaEs() {
  const articulos = await getArticulos();

  if (!articulos.length) {
    return (
      <>
      <div className="mx-auto w-full max-w-3xl px-5 pt-16 pb-10">
        <p className="eyebrow">{edicion.label}</p>
        <h1 className="t-h2 mt-3 text-balance">IA, política y dinero, contados desde la fuente</h1>
        <p className="mt-5 font-display text-xl leading-relaxed text-ink-soft">{edicion.description}</p>
        <p className="meta mt-8 border-t border-rule pt-5">
          Todavía no hay artículos publicados en esta edición. Mientras tanto, la edición en inglés
          está <Link href="/" hrefLang="en" className="text-accent underline underline-offset-2">aquí</Link>.
        </p>
      </div>
      <div className="mx-auto w-full max-w-6xl px-5">
        <TerminalBand lang="es" />
      </div>
      </>
    );
  }

  const [lead, ...rest] = articulos;
  const secundarios = rest.slice(0, 2);
  const ultimaHora = articulos.slice(0, 8);

  return (
    <div className="mx-auto w-full max-w-6xl px-5">
      <h1 className="sr-only">AI Capital Wire en español</h1>
      <section className="py-10 lg:grid lg:grid-cols-12 lg:gap-10">
        <div className="lg:col-span-8 lg:border-r lg:border-rule lg:pr-10">
          <Listado articulo={lead} size="lead" />

          {secundarios.length > 0 && (
            <div className="mt-10 grid gap-8 border-t border-rule pt-8 sm:grid-cols-2 sm:gap-x-8">
              {secundarios.map((a) => (
                <Listado key={a.slug} articulo={a} />
              ))}
            </div>
          )}
        </div>

        <aside className="mt-12 lg:col-span-4 lg:mt-0">
          <div className="mb-10 hidden lg:block">
            <TerminalCard lang="es" />
          </div>
          <h2 className="section-head eyebrow lg:mt-0">Al momento</h2>
          <ul className="mt-4 divide-y divide-rule border-t border-rule">
            {ultimaHora.map((a) => (
              <li key={a.slug} className="py-4">
                <p className="meta">
                  <time dateTime={a.pubDate}>
                    {fechaCorta(a.pubDate)} · {horaMadrid(a.pubDate)}
                  </time>
                  {a.breaking && <span className="ml-2 font-semibold uppercase tracking-wider text-accent">Última hora</span>}
                </p>
                <Link href={`/es/${a.slug}`} className="t-h6 headline-link mt-1 block">
                  {a.title}
                </Link>
              </li>
            ))}
          </ul>
        </aside>
      </section>

      <TerminalBand lang="es" />

      <section className="border-t-2 border-rule-strong py-10">
        <h2 className="eyebrow">Secciones</h2>
        <div className="mt-6 grid gap-x-10 gap-y-8 sm:grid-cols-2">
          {secciones.map((s) => {
            const n = articulos.filter((a) => a.category === s.slug).length;
            return (
              <div key={s.slug} className="border-t border-rule pt-4">
                <h3 className="t-h6">
                  <Link href={`/es/${s.slug}`} className="headline-link">
                    {s.name}
                  </Link>
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-ink-mute">{s.description}</p>
                {n > 0 && <p className="meta mt-2">{n === 1 ? '1 artículo' : `${n} artículos`}</p>}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
