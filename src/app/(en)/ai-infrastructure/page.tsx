import type { Metadata } from 'next';
import InfraPagina, { INFRA_PATH } from '@/components/infra/InfraPagina';
import { INFRA_TEXT } from '@/components/infra/textos';
import { getInfra } from '@/lib/infra';

const { title, description } = INFRA_TEXT.en.page;

export async function generateMetadata(): Promise<Metadata> {
  const { proyectos, sintetico } = await getInfra();
  return {
    title,
    description,
    alternates: { canonical: INFRA_PATH.en, languages: { en: INFRA_PATH.en, es: INFRA_PATH.es } },
    openGraph: { type: 'website', title, description },
    // Nothing verified yet, or a development preview: not for search engines.
    ...(proyectos.length === 0 || sintetico ? { robots: { index: false, follow: true } } : {}),
  };
}

export default function AiInfrastructurePage() {
  return <InfraPagina lang="en" />;
}
