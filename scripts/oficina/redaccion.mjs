/**
 * Redacción — writes the article from the fact sheet, in the house voice and
 * with the house blocks. It sees the fact sheet, the plan, the list of our
 * articles it may link and two archive pieces for voice; it has no web tools,
 * so it cannot bring in anything the research did not establish.
 *
 * The same function rewrites a draft when Verification sends it back with a
 * list of problems.
 */

import { BLOCKS, HOUSE_RULES, STRUCTURE, styleReference } from './lib/formato.mjs';
import { tagIndex } from './lib/contenido.mjs';
import { arr, ask, obj, str } from './lib/llm.mjs';

export const DRAFT_SCHEMA = obj({
  titulo: str('Title Case, under 100 characters, specific: names the company, policy or figure'),
  descripcion: str('Meta description, 120–160 characters, one sentence'),
  tags: arr(str(), '4 to 7 tags; reuse the spelling of existing tags where one fits'),
  cuerpo: str('The article body in Markdown with the house HTML blocks'),
  image_alt: str('Alt text for the cover: what the cover shows, under 120 characters'),
  resumen_para_revisor: str('En español, 3–5 frases para Lucas: qué cuenta el artículo, de qué fuentes sale, qué ha decidido el redactor y qué debería mirar antes de publicar'),
});

function systemPrompt({ articles, plan }) {
  return [
    'You are a senior writer at AI Capital Wire.',
    HOUSE_RULES,
    BLOCKS,
    `Structure for this piece:\n${STRUCTURE[plan.tipo]}`,
    styleReference(articles, plan.categoria),
  ]
    .filter(Boolean)
    .join('\n\n');
}

function tvMarkers(config, tickers) {
  const byTicker = new Map(config.radar.tickers.map((t) => [t.ticker, t]));
  return tickers
    .map((t) => byTicker.get(t))
    .filter(Boolean)
    .map((t) => `[tv:${t.bolsa}:${t.ticker}] (${t.nombre})`);
}

function briefFor({ config, plan, ficha, articles, today }) {
  const linkable = articles
    .filter((a) => !a.draft)
    .map((a) => `- /${a.slug}/ — ${a.title}`)
    .join('\n');
  const suggested = plan.enlaces_internos.length ? `Suggested by the planning editor: ${plan.enlaces_internos.map((s) => `/${s}/`).join(', ')}` : '';
  const tags = tagIndex(articles)
    .slice(0, 80)
    .map((t) => t.tag)
    .join(', ');
  const markers = tvMarkers(config, plan.tickers);

  return [
    `Today is ${today}. Write the piece the planning editor commissioned.`,
    `<plan>\nType: ${plan.tipo}\nSection: ${plan.categoria}\nWorking title: ${plan.titulo_provisional}\nAngle: ${plan.angulo}\nWhy now: ${plan.por_que_ahora}\n${plan.pisa_a ? `Overlaps our earlier article /${plan.pisa_a}/: link it and say what is new.` : ''}\n</plan>`,
    `<fact_sheet>\n${JSON.stringify(ficha)}\n</fact_sheet>`,
    ficha.lagunas.length ? `The research could not establish: ${ficha.lagunas.join('; ')}. Do not fill these gaps; where they matter, say they are unknown.` : '',
    plan.tracker ? `Embed our tracker with [chart:${plan.tracker}].` : 'No tracker to embed: do not use [chart:…].',
    markers.length ? `Price charts you may embed: ${markers.join(', ')}.` : 'No price chart markers for this piece.',
    `Our articles you may link:\n${linkable}\n${suggested}\nWhen you link one, describe it by its title or subject ("our earlier coverage of …"); the link is a pointer, so make no new claim of fact in that sentence.`,
    `Existing tags: ${tags}`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

export async function redactar({ config, budget, plan, ficha, articles, today }) {
  const { json, usd } = await ask({
    label: 'Redacción',
    model: config.modelo,
    budget,
    system: systemPrompt({ articles, plan }),
    user: briefFor({ config, plan, ficha, articles, today }),
    effort: 'medium',
    schema: DRAFT_SCHEMA,
    maxUsd: budget.share('redaccion'),
    minOutputTokens: 6000,
  });
  return { borrador: clean(json), usd };
}

/** One rewrite with Verification's list. The writer fixes; it does not argue. */
export async function corregir({ config, budget, plan, ficha, articles, today, borrador, problemas }) {
  const list = problemas.map((p, i) => `${i + 1}. [${p.gravedad}] ${p.regla}: ${p.detalle}`).join('\n');
  const { json, usd } = await ask({
    label: 'Redacción (corrección)',
    model: config.modelo,
    budget,
    system: systemPrompt({ articles, plan }),
    user: [
      briefFor({ config, plan, ficha, articles, today }),
      `<draft>\n# ${borrador.titulo}\n\n${borrador.cuerpo}\n</draft>`,
      `Verification found these problems (the list is in Spanish; the article stays in English):\n${list}\n\n` +
        'Return the whole corrected article. Fix every problem marked grave: a figure or claim the fact sheet does not support is removed or replaced by one it does; a link that is not a fact-sheet URL or one of our articles is removed. Fix the avisos where you can without padding. Do not add a figure, date or claim that is not in the fact sheet (its facts or its calculations): a fix that brings in something new gets the article blocked again. Change nothing else.',
    ].join('\n\n'),
    // It fixes a list; it does not write anew.
    effort: 'low',
    schema: DRAFT_SCHEMA,
    maxUsd: budget.share('correccion'),
    minOutputTokens: 6000,
  });
  return { borrador: clean(json), usd };
}

/** Small deterministic tidying the model sometimes gets wrong. */
export function clean(b) {
  const cuerpo = b.cuerpo
    .replace(/\r\n/g, '\n')
    // A leading H1 repeating the title.
    .replace(/^\s*#\s[^\n]*\n+/, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  const tags = [...new Map(b.tags.map((t) => [t.trim().toLowerCase(), t.trim()])).values()].filter(Boolean).slice(0, 8);
  return { ...b, titulo: b.titulo.trim(), descripcion: b.descripcion.trim(), tags, cuerpo: `${cuerpo}\n` };
}
