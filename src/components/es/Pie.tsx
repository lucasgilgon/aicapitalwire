import Link from 'next/link';
import { Isotype } from '@/components/Logo';
import { edicion, secciones } from '@/lib/es';
import { site, studio } from '@/lib/site';
import { getInfra } from '@/lib/infra';

/** The Spanish edition's footer. The standing legal pages are the English ones, and say so. */
const legales = [
  { href: '/about', label: 'Quiénes somos' },
  { href: '/contact', label: 'Contacto' },
  { href: '/corrections', label: 'Correcciones' },
  { href: '/disclaimer', label: 'Aviso legal' },
  { href: '/privacy', label: 'Privacidad y cookies' },
];

export default async function Pie() {
  // El tracker de infraestructura de IA aparece cuando tiene algún proyecto comprobado.
  const infra = (await getInfra()).proyectos.length > 0;
  return (
    <footer className="mt-20 border-t-2 border-rule-strong bg-paper-2">
      <div className="mx-auto max-w-6xl px-5 py-12">
        <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <Link href="/es" className="flex items-center gap-2.5 text-ink">
              <Isotype className="h-8 w-8" />
              <span className="font-display text-xl font-semibold tracking-[-0.02em]">AI Capital Wire</span>
            </Link>
            <p className="mt-4 max-w-xs text-sm leading-relaxed text-ink-mute">{edicion.tagline}</p>
          </div>

          <nav aria-label="Secciones">
            <p className="eyebrow">Secciones</p>
            <ul className="mt-4 space-y-2 text-sm text-ink-soft">
              {secciones.map((s) => (
                <li key={s.slug}>
                  <Link href={`/es/${s.slug}`} className="hover:text-ink hover:underline">
                    {s.name}
                  </Link>
                </li>
              ))}
              {infra && (
                <li>
                  <Link href="/es/infraestructura-ia" className="hover:text-ink hover:underline">
                    Infraestructura de la IA
                  </Link>
                </li>
              )}
              <li>
                <Link href="/es/archivo" className="hover:text-ink hover:underline">
                  Archivo
                </Link>
              </li>
            </ul>
          </nav>

          <nav aria-label="La publicación">
            <p className="eyebrow">La publicación</p>
            <ul className="mt-4 space-y-2 text-sm text-ink-soft">
              <li>
                <Link href="/es/politica-editorial" className="hover:text-ink hover:underline">
                  Política editorial
                </Link>
              </li>
              {legales.map((item) => (
                <li key={item.href}>
                  <Link href={item.href} className="hover:text-ink hover:underline">
                    {item.label}
                  </Link>{' '}
                  <span className="text-ink-mute">(en inglés)</span>
                </li>
              ))}
              <li>
                <a href="/es/feed.xml" className="hover:text-ink hover:underline">
                  RSS
                </a>
              </li>
            </ul>
          </nav>

          <div>
            <p className="eyebrow">Escríbenos</p>
            <p className="mt-4 text-sm leading-relaxed text-ink-soft">
              Pistas, correcciones y publicidad, a un solo buzón.
            </p>
            <a
              href={`mailto:${site.email}`}
              className="mt-2 inline-block text-sm font-semibold text-ink underline underline-offset-2 decoration-accent"
            >
              {site.email}
            </a>
            <p className="mt-6 text-sm">
              <Link href="/" hrefLang="en" lang="en" className="font-semibold text-ink hover:underline">
                English edition →
              </Link>
            </p>
          </div>
        </div>

        <div className="mt-12 flex flex-col gap-4 border-t border-rule pt-6 text-xs leading-relaxed text-ink-mute md:flex-row md:items-start md:justify-between md:gap-10">
          <p className="max-w-3xl">
            © {new Date().getFullYear()} {site.name}. Todos los derechos reservados. Nada de lo que se
            publica aquí es asesoramiento financiero ni una recomendación para comprar o vender
            ningún valor. Invertir conlleva el riesgo de perder capital.
          </p>
          <p className="shrink-0">
            Web de{' '}
            <a
              href={studio.url}
              rel="noopener"
              target="_blank"
              className="font-semibold text-ink-soft underline underline-offset-2 decoration-accent hover:text-ink"
            >
              {studio.name}
            </a>
          </p>
        </div>
      </div>
    </footer>
  );
}
