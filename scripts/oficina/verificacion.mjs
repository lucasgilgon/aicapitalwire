/**
 * Verificación — the desk that can say no. Three layers:
 *
 *   1. Deterministic checks (lib/verificar.mjs): house blocks, forbidden
 *      phrases, every figure against the fact sheet, every link against the
 *      sources the research retrieved or our own pages.
 *   2. Link check: each external link is fetched once; a dead source blocks.
 *   3. A separate Claude call that reads the draft against the fact sheet
 *      claim by claim, and judges balance and advice. It did not write the
 *      draft and sees only the draft and the fact sheet.
 *
 * Anything `grave` blocks. A blocked article still reaches Lucas, as a draft
 * pull request with the list, so he sees what the office tried and why it
 * stopped.
 */

import { checkDraft, checkLinksAlive, graves } from './lib/verificar.mjs';
import { linksIn } from './lib/texto.mjs';
import { arr, ask, bool, obj, oneOf, str } from './lib/llm.mjs';
import { evidenceOf } from './investigacion.mjs';
import { SITE_URL } from './lib/contenido.mjs';

const SYSTEM = `
You are the fact-checker of AI Capital Wire. You did not write this draft. Read it against the fact sheet, which is the only evidence: anything not in it is unsupported, however plausible or well known.

Check every factual claim in the draft that a reader could check: figures, dates, who did or said what, what a document contains, causal claims stated as fact. In "afirmaciones" list only the claims that fail — unsupported, contradicted or overstated — not the ones that pass (listing every claim cost more than the check itself). The statuses:
- supported: the fact sheet states it (rounding to lower precision is fine).
- unsupported: the fact sheet does not contain it.
- contradicted: the fact sheet says otherwise.
- overstated: the fact sheet supports a weaker version (certainty, size or timing exaggerated).
- labelled_analysis: it is interpretation and the draft signposts it as such ("Our read", "In our view", "we think").

Judge balance: does the draft give the case against its main thesis real weight, not a token line?
Judge advice: does it tell the reader what to do with their money (buy, sell, add, avoid, a position size), or claim the publication holds positions? Analysis of who benefits is fine; instructions are not.

Links to our own articles (listed in <our_linked_articles>) are pointers, not claims: describing one by its title or subject needs no fact. A claim of fact made in the same sentence still does.

Quote each claim in "texto" exactly as it appears in the draft, in English, so the editor can find it. Write "nota" and "correcciones" in Spanish, for the editor. veredicto is "pass" only if nothing is unsupported, contradicted or overstated, the case against is real, and there is no personal advice.
`.trim();

export const VERIFIER_SCHEMA = obj({
  afirmaciones: arr(
    obj({
      texto: str('The claim, copied word for word from the draft, in English'),
      estado: oneOf(['supported', 'unsupported', 'contradicted', 'overstated', 'labelled_analysis']),
      hechos: arr(str(), 'ids of the facts or calculations that bear on it'),
      nota: str(),
    }),
  ),
  equilibrio: obj({ tiene_caso_en_contra: bool(), nota: str() }),
  consejo_personal: obj({ hay: bool(), nota: str() }),
  veredicto: oneOf(['pass', 'fix']),
  correcciones: arr(str()),
});

const STATUS_PROBLEM = {
  unsupported: ['grave', 'afirmación sin respaldo'],
  contradicted: ['grave', 'contradice la ficha'],
  overstated: ['grave', 'exagera la ficha'],
};

/** The Claude verifier's answer as problems in the same shape as the deterministic ones. */
export function problemsFromVerifier(v, kind) {
  const out = [];
  for (const a of v.afirmaciones) {
    const p = STATUS_PROBLEM[a.estado];
    if (p) out.push({ gravedad: p[0], regla: p[1], detalle: `«${a.texto}»${a.nota ? ` — ${a.nota}` : ''}` });
  }
  if (kind !== 'nota-de-datos' && !v.equilibrio.tiene_caso_en_contra) {
    out.push({ gravedad: 'grave', regla: 'caso en contra', detalle: v.equilibrio.nota || 'El caso en contra no tiene peso real.' });
  }
  if (v.consejo_personal.hay) {
    out.push({ gravedad: 'grave', regla: 'consejo personal', detalle: v.consejo_personal.nota || 'Le dice al lector qué hacer con su dinero.' });
  }
  for (const c of v.correcciones) out.push({ gravedad: 'aviso', regla: 'verificador', detalle: c });
  return out;
}

/** Our published articles the draft links to, so the verifier knows what each link points at. */
export function linkedArticles(body, articles) {
  const bySlug = new Map(articles.filter((a) => !a.draft).map((a) => [a.slug, a]));
  const out = new Map();
  for (const href of linksIn(body)) {
    const path = href.replace(SITE_URL, '');
    if (!path.startsWith('/')) continue;
    const slug = path.replace(/[#?].*$/, '').replace(/^\/|\/$/g, '');
    if (bySlug.has(slug)) out.set(slug, bySlug.get(slug));
  }
  return [...out.values()];
}

export async function verificar({ config, budget, plan, ficha, borrador, urls, articles, trackers }) {
  const internalPaths = new Set(['/', ...articles.map((a) => `/${a.slug}/`), '/editorial-policy/', '/about/', '/corrections/']);
  for (const t of trackers) internalPaths.add(`/trackers/${t.slug}/`);
  for (const c of ['artificial-intelligence', 'finance-markets', 'geopolitics-markets', 'ai-tools-reviews']) internalPaths.add(`/${c}/`);

  const problemas = checkDraft({
    body: borrador.cuerpo,
    title: borrador.titulo,
    description: borrador.descripcion,
    kind: plan.tipo,
    evidence: evidenceOf(ficha),
    allowedUrls: urls,
    internalPaths,
    trackerSlugs: new Set(trackers.map((t) => t.slug)),
  });

  if (config.redaccion.comprobar_enlaces) {
    const external = linksIn(borrador.cuerpo).filter((h) => /^https?:\/\//.test(h) && !h.startsWith(SITE_URL));
    problemas.push(...(await checkLinksAlive(external)));
  }

  const linked = linkedArticles(borrador.cuerpo, articles);
  const { json, usd } = await ask({
    label: 'Verificación',
    model: config.modelo,
    budget,
    system: SYSTEM,
    user: [
      `<fact_sheet>\n${JSON.stringify(ficha)}\n</fact_sheet>`,
      linked.length ? `<our_linked_articles>\n${linked.map((a) => `/${a.slug}/ — ${a.title}`).join('\n')}\n</our_linked_articles>` : '',
      `<draft type="${plan.tipo}">\n# ${borrador.titulo}\n\n${borrador.descripcion}\n\n${borrador.cuerpo}\n</draft>`,
    ]
      .filter(Boolean)
      .join('\n\n'),
    effort: 'high',
    schema: VERIFIER_SCHEMA,
    maxUsd: budget.share('verificacion'),
    minOutputTokens: 4000,
  });

  problemas.push(...problemsFromVerifier(json, plan.tipo));
  return { problemas, graves: graves(problemas), verificador: json, usd };
}
