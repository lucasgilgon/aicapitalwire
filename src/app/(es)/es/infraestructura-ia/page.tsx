import type { Metadata } from 'next';
import InfraPagina, { INFRA_PATH } from '@/components/infra/InfraPagina';
import { INFRA_TEXT } from '@/components/infra/textos';
import { getInfra } from '@/lib/infra';

const { title, description } = INFRA_TEXT.es.page;

export async function generateMetadata(): Promise<Metadata> {
  const { proyectos, sintetico } = await getInfra();
  return {
    title,
    description,
    alternates: { canonical: INFRA_PATH.es, languages: { en: INFRA_PATH.en, es: INFRA_PATH.es } },
    openGraph: { type: 'website', title, description, locale: 'es_ES' },
    // Sin nada comprobado todavía, o en vista de desarrollo: fuera de los buscadores.
    ...(proyectos.length === 0 || sintetico ? { robots: { index: false, follow: true } } : {}),
  };
}

export default function InfraestructuraIaPage() {
  return <InfraPagina lang="es" />;
}
