import { FIELDS, fmtDate, nombreEntidad, valorDe } from '@/components/infra/formato';
import { INFRA_TEXT, type InfraLang } from '@/components/infra/textos';
import type { Dato, Entidad, Fuente, Proyecto } from './infra';

/*
 * `[infra:project-id]` in an article becomes that project's card from the
 * tracker file, so the article and the tracker (and ACW Terminal) read the
 * same data. The article shows the current values, each linked to its
 * document; the history lives on the tracker page, which the card links to.
 */

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const safeUrl = (u: string | undefined) => (u && /^https?:\/\//.test(u) ? u : null);

function fuenteHtml(f: Fuente | null, lang: InfraLang): string {
  const url = safeUrl(f?.url);
  if (!f || !url) return '';
  const label = `${esc(f.emisor)}${f.fecha ? `, ${esc(fmtDate(f.fecha, lang) ?? f.fecha)}` : ''}`;
  return ` <a class="infra-src" href="${esc(url)}" rel="nofollow noopener" target="_blank">${label}</a>`;
}

function cardHtml(p: Proyecto, entidades: Entidad[], lang: InfraLang): string {
  const t = INFRA_TEXT[lang];
  const page = lang === 'es' ? '/es/infraestructura-ia/' : '/ai-infrastructure/';
  const rows = FIELDS.map((campo) => {
    const d = (p[campo] ?? { valor: null, fuente: null }) as Dato<unknown> & { moneda?: string; tipo?: string };
    const v = valorDe(campo, d, p, entidades, lang);
    const changed = d.historial?.length ? ` <span class="infra-changed">(${esc(t.history.toLowerCase())}: ${d.historial.length})</span>` : '';
    return `<div><dt>${esc(t.fields[campo])}</dt><dd>${v ? esc(v) : `<span class="visual-unknown">${t.unknown}</span>`}${fuenteHtml(d.fuente, lang)}${changed}</dd></div>`;
  }).join('');
  const rel = p.relacionadas.length
    ? `<ul class="infra-rel">${p.relacionadas
        .map(
          (r) =>
            `<li><strong>${esc(nombreEntidad(r.entidad, entidades, r.nombre))}</strong> · ${esc(t.roles[r.rol] ?? r.rol)} · ${esc(t.relEstado[r.estado] ?? r.estado)}${r.fecha ? ` · ${esc(fmtDate(r.fecha, lang) ?? r.fecha)}` : ''}${fuenteHtml(r.fuente, lang)}</li>`,
        )
        .join('')}</ul>`
    : `<p class="meta">${esc(t.noRelated)}</p>`;
  return (
    `<figure class="infra-embed"${p.sintetico ? ' data-sintetico' : ''}>` +
    `<figcaption><p class="eyebrow">${esc(t.estados[p.estado.valor ?? 'desconocido'] ?? '')}</p><p class="infra-title">${esc(p.nombre)}</p></figcaption>` +
    (p.sintetico ? `<p class="meta"><strong>${esc(t.synthetic)}</strong></p>` : '') +
    `<dl>${rows}</dl>` +
    `<p class="infra-label">${esc(t.related)}</p>${rel}` +
    `<p class="meta"><a href="${page}#infra-${esc(p.id)}">${esc(lang === 'es' ? 'Ficha completa con fuentes e historial' : 'Full record with sources and history')} →</a></p>` +
    '</figure>'
  );
}

export function embedInfra(html: string, proyectos: Map<string, Proyecto>, entidades: Entidad[], lang: InfraLang = 'en'): string {
  return html.replace(/<p>\s*\[infra:([a-z0-9-]+)\]\s*<\/p>/g, (_m, id: string) => {
    const p = proyectos.get(id);
    return p ? cardHtml(p, entidades, lang) : '';
  });
}
