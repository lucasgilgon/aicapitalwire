import { empresasDe, facetas, getInfra } from '@/lib/infra';
import { site } from '@/lib/site';
import JsonLd from '@/components/JsonLd';
import InfraTracker from './InfraTracker';
import { fmtDate, fmtPotencia } from './formato';
import { INFRA_TEXT, type InfraLang } from './textos';

/** The tracker page, the same in both editions but for its words and URL. */
export const INFRA_PATH = { en: '/ai-infrastructure/', es: '/es/infraestructura-ia/' } as const;

export default async function InfraPagina({ lang }: { lang: InfraLang }) {
  const infra = await getInfra();
  const t = INFRA_TEXT[lang];
  const P = t.page;
  const total = infra.proyectos.length;
  const conPotencia = infra.proyectos.filter((p) => p.potencia_mw.valor != null);
  const mw = conPotencia.reduce((a, p) => a + Number(p.potencia_mw.valor), 0);
  const sinFinanciacion = infra.proyectos.filter((p) => p.financiacion.valor == null).length;
  const items = infra.proyectos.map((p) => ({
    id: p.id,
    estado: p.estado.valor ?? 'desconocido',
    pais: p.ubicacion.pais ?? 'desconocido',
    empresas: empresasDe(p, infra.entidades),
  }));

  return (
    <div className="mx-auto w-full max-w-4xl px-5 py-12">
      <header className="border-b-2 border-rule-strong pb-6">
        <p className="eyebrow">{P.eyebrow}</p>
        <h1 className="t-h2 mt-2">{P.title}</h1>
        <p className="mt-3 max-w-2xl text-lg leading-relaxed text-ink-soft">{P.description}</p>
        {total > 0 && (
          <p className="meta mt-4">
            {P.projects(total)}
            {conPotencia.length ? ` · ${P.knownPower(fmtPotencia(mw, lang), conPotencia.length, total)}` : ''}
            {sinFinanciacion ? ` · ${P.unknownFinancing(sinFinanciacion)}` : ''}
            {infra.actualizado ? ` · ${P.updated} ${fmtDate(infra.actualizado, lang)}` : ''}
          </p>
        )}
      </header>

      {infra.sintetico && (
        <p role="note" className="mt-6 border-2 border-dashed border-flag px-4 py-3 font-semibold text-flag">
          {P.syntheticBanner}
        </p>
      )}

      <section className="mt-8" aria-labelledby="infra-metodo">
        <h2 id="infra-metodo" className="eyebrow">
          {P.methodTitle}
        </h2>
        <ul className="mt-3 list-disc space-y-2 pl-5 text-[0.95rem] leading-relaxed text-ink-soft">
          {P.method.map((m) => (
            <li key={m}>{m}</li>
          ))}
        </ul>
        <p className="meta mt-4">
          {P.data}:{' '}
          {/* ACW Terminal is a static app outside the router: a full page load, not a client navigation. */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a href="/terminal/" className="underline underline-offset-2">
            {P.terminal}
          </a>{' '}
          ·{' '}
          <a href="/terminal/data/infra.json" className="underline underline-offset-2">
            {P.json}
          </a>
        </p>
      </section>

      <div className="mt-8">
        {total === 0 ? (
          <p className="border-t border-rule pt-6 text-ink-mute">{P.empty}</p>
        ) : (
          <InfraTracker proyectos={infra.proyectos} entidades={infra.entidades} items={items} facetas={facetas(infra)} lang={lang} />
        )}
      </div>

      {total > 0 && !infra.sintetico && (
        <JsonLd
          data={{
            '@context': 'https://schema.org',
            '@type': 'Dataset',
            name: P.title,
            description: P.description,
            url: `${site.url}${INFRA_PATH[lang]}`,
            inLanguage: lang,
            isAccessibleForFree: true,
            dateModified: infra.actualizado || undefined,
            creator: { '@type': 'Organization', name: site.name, url: site.url },
            distribution: [{ '@type': 'DataDownload', encodingFormat: 'application/json', contentUrl: `${site.url}/terminal/data/infra.json` }],
          }}
        />
      )}
    </div>
  );
}
