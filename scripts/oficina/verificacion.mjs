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

import { checkDraft, checkLinksAlive, graves, internalPathsEs } from './lib/verificar.mjs';
import { abrirFuente, esRedSocial, localizarPasaje, pasajeEn } from './lib/evidencia.mjs';
import { get } from './lib/fuentes.mjs';
import { modeloDe } from './lib/config.mjs';
import { linksIn } from './lib/texto.mjs';
import { arr, ask, bool, obj, oneOf, str } from './lib/llm.mjs';
import { evidenceOf } from './investigacion.mjs';
import { articlePath, SITE_URL } from './lib/contenido.mjs';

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

In "claves", break down the headline, the lede and the main conclusions: the facts each rests on, the calculation, units, date, scope and how certain it is. The desk then opens those facts' original pages itself to check the quoted passages.

Quote each claim in "texto" exactly as it appears in the draft, in English, so the editor can find it. Write "nota" and "correcciones" in Spanish, for the editor. veredicto is "pass" only if nothing is unsupported, contradicted or overstated, the case against is real, and there is no personal advice.
`.trim();

const SYSTEM_ES = `
Eres el verificador de AI Capital Wire en español. No has escrito este borrador. Léelo contra la ficha, que es la única prueba: lo que no está en ella no tiene respaldo, por verosímil o conocido que sea.

Comprueba cada afirmación de hecho que un lector podría comprobar: cifras, fechas, quién hizo o dijo qué, qué contiene un documento, relaciones de causa presentadas como hechos, y que cada cita entrecomillada sea la que trae la ficha. En "afirmaciones" pon solo las que fallan — sin respaldo, contradichas o exageradas —, no las que pasan. Los estados:
- supported: la ficha lo dice (redondear a menos precisión vale).
- unsupported: la ficha no lo contiene.
- contradicted: la ficha dice otra cosa.
- overstated: la ficha respalda una versión más débil (certeza, tamaño o plazo exagerados).
- labelled_analysis: es interpretación y el borrador la señala como tal («Nuestra lectura», «A nuestro juicio»).

Un post en redes respalda lo que dijo su autor, no los hechos que cuenta: si el borrador da por hecho algo que solo sostiene un post, es "unsupported".

Juzga el equilibrio: ¿da el borrador peso real a la otra parte (en política, a quienes se oponen o critican; en IA y economía, a las dudas y los riesgos), no una línea de compromiso? En política, ¿usa adjetivos de trinchera fuera de una cita, o trata a un partido con un tono distinto que a otro? En una pieza de última hora sin posturas enfrentadas todavía, el equilibrio se cumple si no toma partido.
Juzga el consejo: ¿le dice al lector qué hacer con su dinero o a quién votar, o dice que la publicación tiene posiciones? Analizar a quién beneficia está bien; dar instrucciones no.

Los enlaces a nuestros artículos (en <our_linked_articles>) son referencias, no afirmaciones: describirlos por su título o su tema no necesita ningún hecho. Una afirmación de hecho en la misma frase sí lo necesita.

En "claves", desglosa el titular, la entradilla y las conclusiones principales: los hechos en que se apoya cada una, el cálculo, las unidades, la fecha, el alcance y la certeza. La mesa abre después ella misma las páginas originales de esos hechos para comprobar los pasajes citados.

Copia cada afirmación en "texto" tal como aparece en el borrador, para que el editor la encuentre. Escribe "nota" y "correcciones" en español. veredicto es "pass" solo si nada está sin respaldo, contradicho o exagerado, el equilibrio es real y no hay consejo personal.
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
  claves: arr(
    obj({
      parte: oneOf(['titular', 'entradilla', 'conclusion']),
      texto: str('The headline, the lede sentence or the conclusion, copied from the draft'),
      tipo: oneOf(['hecho', 'interpretacion']),
      hechos: arr(str('ids of the facts and calculations it rests on')),
      calculo: str('The calculation behind it, e.g. "(39.3 - 35.1) / 35.1 = 12.0%", or ""'),
      unidades: str(),
      fecha: str('The date the figure refers to'),
      alcance: str('What it covers and what it does not'),
      certeza: oneOf(['alta', 'media', 'baja']),
    }),
    'The headline, the lede and the two or three main conclusions, each with what it rests on',
  ),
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
    // A breaking piece may have no other side yet; the verifier's note still reaches Lucas.
    out.push({ gravedad: kind === 'urgente' ? 'aviso' : 'grave', regla: 'caso en contra', detalle: v.equilibrio.nota || 'El caso en contra no tiene peso real.' });
  }
  if (v.consejo_personal.hay) {
    out.push({ gravedad: 'grave', regla: 'consejo personal', detalle: v.consejo_personal.nota || 'Le dice al lector qué hacer con su dinero.' });
  }
  for (const c of v.correcciones) out.push({ gravedad: 'aviso', regla: 'verificador', detalle: c });
  return out;
}

/** Our published articles the draft links to, so the verifier knows what each link points at. */
export function linkedArticles(body, articles) {
  const byPath = new Map(articles.filter((a) => !a.draft).map((a) => [articlePath(a.slug, a.edicion), a]));
  const out = new Map();
  for (const href of linksIn(body)) {
    const path = href.replace(SITE_URL, '');
    if (!path.startsWith('/')) continue;
    const clean = path.replace(/[#?].*$/, '').replace(/\/?$/, '/');
    if (byPath.has(clean)) out.set(clean, byPath.get(clean));
  }
  return [...out.values()];
}

export async function verificar({ config, budget, plan, ficha, borrador, urls, articles, trackers, grafico = null, analisis = null, mesa = null, fetchText }) {
  const es = plan.edicion === 'es';
  const internalPaths = new Set([
    '/',
    ...articles.filter((a) => a.edicion !== 'es').map((a) => `/${a.slug}/`),
    '/editorial-policy/',
    '/about/',
    '/corrections/',
    // Either edition may link the other.
    ...internalPathsEs(articles),
  ]);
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
    edicion: es ? 'es' : 'en',
    grafico: Boolean(grafico),
    visual: Boolean(analisis?.visual),
  });

  if (config.redaccion.comprobar_enlaces) {
    const external = linksIn(borrador.cuerpo).filter((h) => /^https?:\/\//.test(h) && !h.startsWith(SITE_URL));
    problemas.push(...(await checkLinksAlive(external)));
  }

  const linked = linkedArticles(borrador.cuerpo, articles);
  const { json, usd } = await ask({
    label: 'Verificación',
    model: modeloDe(config, 'verificacion'),
    budget,
    system: es ? SYSTEM_ES : SYSTEM,
    user: [
      `<fact_sheet>\n${JSON.stringify(ficha)}\n</fact_sheet>`,
      linked.length ? `<our_linked_articles>\n${linked.map((a) => `${articlePath(a.slug, a.edicion)} — ${a.title}`).join('\n')}\n</our_linked_articles>` : '',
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
  // The originals behind the headline, the lede and the conclusions, opened again by the desk itself.
  const informe = await abrirOriginales({ claves: json.claves ?? [], ficha, fetchText, mesa });
  problemas.push(...problemasDeOriginales(informe));
  return { problemas, graves: graves(problemas), verificador: json, informe, usd };
}

// Facts the office made itself from official series (trackers t…, charts g…, document versions d…):
// their originals were opened by code when they were made.
const CODE_FACT = /^(t|g|d)\w*\d/;

/**
 * Opens, once each, the original pages of the facts the key claims rest on,
 * and looks there for the passage the fact sheet quotes. Social posts are the
 * record of what their author said and are not reopened.
 */
export async function abrirOriginales({ claves, ficha, fetchText = (u) => get(u), mesa = null }) {
  const facts = new Map([...(ficha.hechos ?? []).map((h) => [h.id, h]), ...(ficha.calculos ?? []).map((c) => [c.id, { ...c, calculo: true }])]);
  const pages = new Map();
  const open = (url) => {
    if (!pages.has(url)) pages.set(url, abrirFuente(url, { fetchText }));
    return pages.get(url);
  };
  const out = [];
  for (const k of claves) {
    const evidencias = [];
    const ids = [...new Set((k.hechos ?? []).flatMap((id) => (facts.get(id)?.calculo ? [id, ...(facts.get(id).basado_en ?? [])] : [id])))];
    for (const id of ids) {
      const h = facts.get(id);
      if (!h || h.calculo) continue;
      if (CODE_FACT.test(id)) {
        evidencias.push({ hecho: id, url: h.fuente_url, estado: 'confirmada', pasaje: h.cita, referencia: 'dato oficial leído por código' });
        continue;
      }
      if (esRedSocial(h.fuente_url)) {
        evidencias.push({ hecho: id, url: h.fuente_url, estado: 'registro', pasaje: h.cita, referencia: 'publicación: lo que dijo su autor' });
        continue;
      }
      const doc = await open(h.fuente_url);
      const estado = !doc.ok ? 'no_abre' : pasajeEn(doc.texto, h.cita) ? 'confirmada' : 'no_encontrada';
      evidencias.push({ hecho: id, url: h.fuente_url, estado, pasaje: h.cita, referencia: estado === 'confirmada' ? localizarPasaje(doc.texto, h.cita, { minimo: 1 })?.referencia ?? '' : '', ...(doc.ok ? {} : { nota: doc.error }) });
    }
    out.push({ ...k, hechos: ids.filter((id) => facts.has(id)), evidencias, mesa: k.parte === 'titular' && mesa?.estado === 'confirmada' ? mesa.motivo : '' });
  }
  return out;
}

/** What the reopened originals say about the draft. */
export function problemasDeOriginales(informe) {
  const out = [];
  if (!informe.some((k) => k.parte === 'titular')) {
    out.push({ gravedad: 'aviso', regla: 'titular sin desglosar', detalle: 'Verificación no ha dicho en qué hechos se apoya el titular; revísalo tú.' });
  }
  for (const k of informe) {
    const central = k.parte !== 'conclusion';
    const ev = k.evidencias;
    const ok = ev.some((e) => e.estado === 'confirmada' || e.estado === 'registro');
    const missing = ev.filter((e) => e.estado === 'no_encontrada');
    const label = { titular: 'titular', entradilla: 'entradilla', conclusion: 'conclusión' }[k.parte];
    if (!ev.length) {
      if (k.tipo === 'interpretacion' && !central) continue;
      out.push({ gravedad: central ? 'grave' : 'aviso', regla: `${label} sin hechos`, detalle: `«${k.texto}» no se apoya en ningún hecho de la ficha.` });
    } else if (!ok && missing.length) {
      out.push({ gravedad: central || k.tipo === 'hecho' ? 'grave' : 'aviso', regla: `${label} no está en el original`, detalle: `«${k.texto}»: el pasaje citado no aparece en ${missing.map((e) => e.url).join(', ')}.` });
    } else if (!ok) {
      // Nothing opened: the headline is still accredited if the evidence desk confirmed it before the piece was commissioned.
      if (k.mesa) continue;
      out.push({ gravedad: 'aviso', regla: `${label}: original sin abrir`, detalle: `No se ha podido reabrir ${ev.map((e) => e.url).join(', ')}; se confía en lo que leyó Investigación.` });
    }
  }
  return out;
}
