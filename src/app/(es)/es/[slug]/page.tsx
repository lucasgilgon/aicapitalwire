import type { Metadata } from 'next';
import Link from 'next/link';
import Image from 'next/image';
import { notFound } from 'next/navigation';
import TradingViewEmbeds from '@/components/TradingViewEmbeds';
import JsonLd from '@/components/JsonLd';
import Listado from '@/components/es/Listado';
import { embedCharts, embedGraficos, embedTradingView, embedVisuales } from '@/lib/embeds';
import { getGraficosFor } from '@/lib/graficos';
import { getVisualesFor } from '@/lib/visuales';
import { embedInfra } from '@/lib/embed-infra';
import { getProyectosFor } from '@/lib/infra';
import { getTrackers } from '@/lib/trackers';
import { extractFaq, getArticulo, getArticulos, renderBody, type Articulo } from '@/lib/articles';
import {
  autorEs,
  avisoArticulo,
  edicion,
  fechaLarga,
  horaMadrid,
  isSeccionSlug,
  seccionMap,
  secciones,
  type SeccionSlug,
} from '@/lib/es';
import { author, site } from '@/lib/site';
import '@/styles/article.css';

export const dynamicParams = false;

/** `/es/[slug]` resolves an article of the Spanish edition or one of its sections. */
export async function generateStaticParams() {
  const articulos = await getArticulos();
  return [...secciones.map((s) => ({ slug: s.slug })), ...articulos.map((a) => ({ slug: a.slug }))];
}

export async function generateMetadata(props: PageProps<'/es/[slug]'>): Promise<Metadata> {
  const { slug } = await props.params;

  if (isSeccionSlug(slug)) {
    const s = seccionMap[slug];
    return {
      title: s.name,
      description: s.description,
      alternates: { canonical: `/es/${slug}/` },
      openGraph: { type: 'website', title: s.name, description: s.description, locale: edicion.locale },
    };
  }

  const a = await getArticulo(slug);
  if (!a) return {};

  return {
    title: a.title,
    description: a.description,
    keywords: a.tags,
    alternates: { canonical: `/es/${a.slug}/` },
    openGraph: {
      type: 'article',
      locale: edicion.locale,
      title: a.title,
      description: a.description,
      url: `${site.url}/es/${a.slug}/`,
      publishedTime: a.pubDate,
      modifiedTime: a.updatedDate ?? a.pubDate,
      authors: [a.author],
      section: seccionMap[a.category]?.name,
      tags: a.tags,
      images: a.image ? [{ url: a.image, width: 1200, height: 630 }] : undefined,
    },
    twitter: {
      card: 'summary_large_image',
      title: a.title,
      description: a.description,
      images: a.image ? [a.image] : undefined,
    },
  };
}

export default async function PaginaEs(props: PageProps<'/es/[slug]'>) {
  const { slug } = await props.params;
  if (isSeccionSlug(slug)) return <SeccionEs slug={slug} />;

  const a = await getArticulo(slug);
  if (!a) notFound();
  return <ArticuloEs articulo={a} />;
}

// --- Sección ---------------------------------------------------------------

async function SeccionEs({ slug }: { slug: SeccionSlug }) {
  const s = seccionMap[slug];
  const articulos = (await getArticulos()).filter((a) => a.category === slug);

  return (
    <div className="mx-auto w-full max-w-4xl px-5 py-12">
      <header className="border-b-2 border-rule-strong pb-6">
        <p className="eyebrow">Sección</p>
        <h1 className="t-h2 mt-2">{s.name}</h1>
        <p className="mt-3 max-w-2xl text-lg leading-relaxed text-ink-soft">{s.description}</p>
        <p className="meta mt-4">
          {articulos.length === 1 ? '1 artículo' : `${articulos.length} artículos`}
        </p>
      </header>

      {articulos.length ? (
        <div className="divide-y divide-rule">
          {articulos.map((a) => (
            <div key={a.slug} className="py-7">
              <Listado articulo={a} />
            </div>
          ))}
        </div>
      ) : (
        <p className="meta py-8">Aún no hay artículos en esta sección.</p>
      )}

      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'CollectionPage',
          name: s.name,
          description: s.description,
          url: `${site.url}/es/${slug}/`,
          inLanguage: edicion.language,
          isPartOf: { '@id': `${site.url}/es/#website` },
          hasPart: articulos.map((a) => ({
            '@type': 'NewsArticle',
            headline: a.title,
            url: `${site.url}/es/${a.slug}/`,
            datePublished: a.pubDate,
          })),
        }}
      />
    </div>
  );
}

// --- Artículo --------------------------------------------------------------

async function ArticuloEs({ articulo: a }: { articulo: Articulo }) {
  const seccion = seccionMap[a.category];
  const trackers = new Map((await getTrackers()).map((t) => [t.slug, t]));
  const graficos = await getGraficosFor(a.body);
  const visuales = await getVisualesFor(a.body);
  const infra = await getProyectosFor(a.body);
  const html = embedTradingView(embedInfra(embedVisuales(embedGraficos(embedCharts(renderBody(a.body), trackers, 'es'), graficos, 'es'), visuales, 'es'), infra.proyectos, infra.entidades, 'es'), 'es');
  const faq = extractFaq(html);

  const relacionados = (await getArticulos())
    .filter((o) => o.slug !== a.slug && o.category === a.category)
    .slice(0, 3);

  const url = `${site.url}/es/${a.slug}/`;

  return (
    <div className="mx-auto w-full max-w-3xl px-5 py-12">
      <nav aria-label="Ruta" className="meta mb-8">
        <Link href="/es" className="hover:text-ink">
          Portada
        </Link>
        {seccion && (
          <>
            <span className="mx-1.5 text-rule">/</span>
            <Link href={`/es/${seccion.slug}`} className="hover:text-ink">
              {seccion.name}
            </Link>
          </>
        )}
      </nav>

      <article>
        <header>
          <p className="eyebrow">
            {a.breaking && <span className="mr-2 text-accent">Última hora</span>}
            {seccion?.name}
          </p>
          <h1 className="t-h2 mt-3 text-balance">{a.title}</h1>
          <p className="mt-5 font-display text-xl leading-relaxed text-ink-soft">{a.description}</p>
          <p className="meta mt-6 border-t border-rule pt-5">
            Por{' '}
            <Link href="/es/politica-editorial" className="font-semibold text-ink hover:underline">
              {a.author}
            </Link>
            <span className="mx-1.5 text-rule">·</span>
            <time dateTime={a.pubDate}>
              {fechaLarga(a.pubDate)}, {horaMadrid(a.pubDate)}
            </time>
            {a.updatedDate && (
              <>
                <span className="mx-1.5 text-rule">·</span>
                Actualizado el <time dateTime={a.updatedDate}>{fechaLarga(a.updatedDate)}</time>
              </>
            )}
            <span className="mx-1.5 text-rule">·</span>
            {a.readingMinutes} min de lectura
          </p>
          {/* Said where the reader starts: which parts a machine did, and who read it before it went out. */}
          {a.aiAssisted && (
            <p className="meta mt-3">
              Redactado con IA a partir de las fuentes citadas al final, comprobado contra ellas y
              revisado y publicado por {author.name}.{' '}
              <Link href="/es/politica-editorial#ia" className="text-accent underline underline-offset-2">
                Cómo usamos la IA
              </Link>
            </p>
          )}
        </header>

        {a.image && (
          <figure className="mt-8">
            <Image
              src={a.image}
              alt={a.imageAlt ?? ''}
              width={1200}
              height={630}
              priority
              className="aspect-[2/1] w-full border border-rule object-cover"
            />
            <figcaption className="meta mt-2">{a.imageCredit ?? `Gráfico: ${site.name}`}</figcaption>
          </figure>
        )}

        {/* Our own Markdown, compiled at build time. */}
        <div className="article mt-8" dangerouslySetInnerHTML={{ __html: html }} />
        <TradingViewEmbeds />
      </article>

      <aside className="mt-12 border-t-2 border-rule-strong pt-5">
        <p className="eyebrow">{a.aiAssisted ? 'Revisado y publicado por' : 'Escrito por'}</p>
        <h2 className="t-h6 mt-2">{author.name}</h2>
        <p className="meta">{autorEs.role}</p>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-ink-soft">{autorEs.bio}</p>
        <p className="meta mt-4">
          <a href={author.linkedin} rel="noopener noreferrer" target="_blank" className="font-semibold text-ink hover:underline">
            LinkedIn
          </a>
          <span className="mx-1.5 text-rule">·</span>
          <Link href="/es/politica-editorial" className="font-semibold text-ink hover:underline">
            Cómo trabajamos
          </Link>
        </p>
      </aside>

      <p className="mt-6 text-xs leading-relaxed text-ink-mute">
        {avisoArticulo}{' '}
        <Link href="/disclaimer" className="text-accent underline underline-offset-2">
          Aviso legal completo (en inglés)
        </Link>
        .
      </p>

      {relacionados.length > 0 && (
        <section className="mt-14 border-t-2 border-rule-strong pt-6">
          <h2 className="eyebrow mb-5">Más en {seccion?.name}</h2>
          <ul className="divide-y divide-rule border-t border-rule">
            {relacionados.map((o) => (
              <li key={o.slug} className="py-4">
                <Listado articulo={o} size="compact" />
              </li>
            ))}
          </ul>
        </section>
      )}

      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@graph': [
            {
              '@type': 'NewsArticle',
              headline: a.title,
              description: a.description,
              url,
              mainEntityOfPage: { '@type': 'WebPage', '@id': url },
              datePublished: a.pubDate,
              dateModified: a.updatedDate ?? a.pubDate,
              author: { '@id': `${site.url}/#author` },
              publisher: { '@id': `${site.url}/#organization` },
              articleSection: seccion?.name,
              keywords: a.tags.join(', '),
              inLanguage: edicion.language,
              isAccessibleForFree: true,
              image: a.image ? [`${site.url}${a.image}`] : undefined,
            },
            {
              '@type': 'BreadcrumbList',
              itemListElement: [
                { '@type': 'ListItem', position: 1, name: 'Portada', item: `${site.url}/es/` },
                seccion && {
                  '@type': 'ListItem',
                  position: 2,
                  name: seccion.name,
                  item: `${site.url}/es/${seccion.slug}/`,
                },
                { '@type': 'ListItem', position: 3, name: a.title, item: url },
              ].filter(Boolean),
            },
            ...(faq.length
              ? [
                  {
                    '@type': 'FAQPage',
                    mainEntity: faq.map((f) => ({
                      '@type': 'Question',
                      name: f.question,
                      acceptedAnswer: { '@type': 'Answer', text: f.answer },
                    })),
                  },
                ]
              : []),
          ],
        }}
      />
    </div>
  );
}
