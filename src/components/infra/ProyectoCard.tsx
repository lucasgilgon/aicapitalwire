import type { Dato, Entidad, Fuente, Proyecto } from '@/lib/infra';
import { FIELDS, fmtDate, nombreEntidad, valorDe, valorHistorial } from './formato';
import { INFRA_TEXT, type InfraLang } from './textos';

/*
 * One project of the AI-infrastructure tracker. Every field shows its value
 * or "unknown", the document it comes from (issuer and date, linked), the
 * passage that states it, and, when it changed, the earlier values with
 * their own documents. No state and no browser APIs, so the tracker's
 * filters can render it on the server and in the browser alike.
 */

type DatoAny = Dato<unknown> & { moneda?: string; tipo?: string };

function SourceLink({ f, lang }: { f: Fuente; lang: InfraLang }) {
  return (
    <a href={f.url} rel="nofollow noopener" target="_blank" className="underline decoration-accent underline-offset-2 hover:text-ink">
      {f.emisor}
      {f.fecha ? `, ${fmtDate(f.fecha, lang)}` : ''}
    </a>
  );
}

export default function ProyectoCard({ p, entidades, lang = 'en', headingLevel = 2 }: { p: Proyecto; entidades: Entidad[]; lang?: InfraLang; headingLevel?: 2 | 3 }) {
  const t = INFRA_TEXT[lang];
  const H = headingLevel === 2 ? 'h2' : 'h3';
  return (
    <article className="infra-card border-t border-rule py-6" aria-labelledby={`infra-${p.id}`} data-sintetico={p.sintetico ? '' : undefined}>
      <p className="eyebrow">{t.estados[p.estado.valor ?? 'desconocido']}</p>
      <H id={`infra-${p.id}`} className="t-h5 mt-1">
        {p.nombre}
      </H>
      {p.sintetico && <p className="mt-2 text-sm font-semibold text-flag">{t.synthetic}</p>}

      <dl className="mt-4 grid gap-x-6 gap-y-3 sm:grid-cols-2">
        {FIELDS.map((campo) => {
          const d = (p[campo] ?? { valor: null, fuente: null }) as DatoAny;
          const value = valorDe(campo, d, p, entidades, lang);
          return (
            <div key={campo} className="min-w-0">
              <dt className="text-xs font-semibold uppercase tracking-wide text-ink-mute">{t.fields[campo]}</dt>
              <dd className="mt-0.5 break-words text-[0.95rem] text-ink">
                {value ?? <span className="italic text-ink-mute">{t.unknown}</span>}
                {d.fuente && (
                  <span className="block text-xs text-ink-mute">
                    {t.source}: <SourceLink f={d.fuente} lang={lang} />
                  </span>
                )}
                {d.fuente?.pasaje && (
                  <details className="mt-1 text-xs text-ink-soft">
                    <summary className="cursor-pointer text-ink-mute">{t.passage}</summary>
                    <blockquote className="mt-1 border-l-2 border-accent pl-2">
                      {d.fuente.pasaje}
                      {d.fuente.referencia ? <span className="block text-ink-mute">{d.fuente.referencia}</span> : null}
                    </blockquote>
                  </details>
                )}
                {d.historial && d.historial.length > 0 && (
                  <details className="mt-1 text-xs text-ink-soft">
                    <summary className="cursor-pointer text-ink-mute">
                      {t.history} ({d.historial.length})
                    </summary>
                    <ul className="mt-1 space-y-1">
                      {[...d.historial].reverse().map((h, i) => (
                        <li key={i}>
                          <s>{valorHistorial(campo, d, h, p, entidades, lang) ?? t.unknown}</s> {t.until} {fmtDate(h.hasta, lang)}
                          {h.fuente && (
                            <>
                              {' · '}
                              <SourceLink f={h.fuente} lang={lang} />
                            </>
                          )}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </dd>
            </div>
          );
        })}
      </dl>

      <p className="mt-5 text-xs font-semibold uppercase tracking-wide text-ink-mute">{t.related}</p>
      {p.relacionadas.length ? (
        <ul className="mt-1 space-y-1 text-[0.95rem]">
          {p.relacionadas.map((r, i) => {
            const ticker = r.entidad ? entidades.find((e) => e.id === r.entidad)?.ticker : null;
            return (
              <li key={`${r.entidad ?? r.nombre}-${i}`}>
                <strong className="font-semibold">{nombreEntidad(r.entidad, entidades, r.nombre)}</strong>
                {ticker ? <span className="text-ink-mute"> ({ticker})</span> : null} · {t.roles[r.rol] ?? r.rol} ·{' '}
                <span className={r.estado === 'inferencia' ? 'border-b border-dashed border-ink-mute' : ''}>{t.relEstado[r.estado] ?? r.estado}</span>
                {r.fecha ? ` · ${fmtDate(r.fecha, lang)}` : ''}
                {r.fuente ? (
                  <>
                    {' · '}
                    <SourceLink f={r.fuente} lang={lang} />
                  </>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-1 text-sm italic text-ink-mute">{t.noRelated}</p>
      )}

      {p.articulos.length > 0 && (
        <p className="meta mt-4">
          {t.articles}:{' '}
          {p.articulos.map((path, i) => (
            <span key={path}>
              {i ? ', ' : ''}
              <a href={`/${path}/`} className="underline underline-offset-2">
                /{path}/
              </a>
            </span>
          ))}
        </p>
      )}
    </article>
  );
}
