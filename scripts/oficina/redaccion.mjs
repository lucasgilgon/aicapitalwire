/**
 * Redacción — writes the article from the fact sheet, in the house voice and
 * with the house blocks. It sees the fact sheet, the plan, the list of our
 * articles it may link and two archive pieces for voice; it has no web tools,
 * so it cannot bring in anything the research did not establish.
 *
 * The same function rewrites a draft when Verification sends it back with a
 * list of problems.
 */

import { analisisParaRedaccion } from './analisis.mjs';
import { casa, styleReference } from './lib/formato.mjs';
import { modeloDe } from './lib/config.mjs';
import { articlePath, tagIndex } from './lib/contenido.mjs';
import { arr, ask, obj, str } from './lib/llm.mjs';

const REVIEWER = str('En español, 3–5 frases para Lucas: qué cuenta el artículo, de qué fuentes sale, qué ha decidido el redactor y qué debería mirar antes de publicar');

export const draftSchema = (edicion = 'en') =>
  edicion === 'es'
    ? obj({
        titulo: str('Titular en español, con mayúscula solo al principio y en los nombres propios, menos de 100 caracteres, concreto: nombra la medida, la empresa o la cifra'),
        descripcion: str('Entradilla para buscadores, 120–160 caracteres, una frase'),
        slug: str('La dirección web: de 3 a 6 palabras clave en español, en minúsculas, sin tildes y separadas por guiones, lo que buscaría un lector; sin artículos ni preposiciones y sin cifras sueltas (sí el año). Ejemplo: pensiones-2027-subida-ipc'),
        tags: arr(str(), 'De 4 a 7 etiquetas en español; reutiliza la grafía de las que ya existen si alguna encaja'),
        cuerpo: str('El cuerpo del artículo en Markdown con los bloques HTML de la casa'),
        resumen_para_revisor: REVIEWER,
      })
    : obj({
        titulo: str('Title Case, under 100 characters, specific: names the company, policy or figure'),
        descripcion: str('Meta description, 120–160 characters, one sentence'),
        slug: str('The URL: 3 to 6 keywords, lowercase, hyphen-separated, what a reader would search; no articles or prepositions and no loose numbers (a year is fine). Example: nvidia-h200-china-export-tariff'),
        tags: arr(str(), '4 to 7 tags; reuse the spelling of existing tags where one fits'),
        cuerpo: str('The article body in Markdown with the house HTML blocks'),
        resumen_para_revisor: REVIEWER,
      });
export const DRAFT_SCHEMA = draftSchema('en');

const edicionDe = (plan) => (plan.edicion === 'es' ? 'es' : 'en');

function systemPrompt({ articles, plan }) {
  const h = casa(edicionDe(plan));
  const own = articles.filter((a) => (a.edicion ?? 'en') === edicionDe(plan));
  return [
    h.writer,
    h.rules,
    h.blocks,
    `${edicionDe(plan) === 'es' ? 'Estructura de esta pieza' : 'Structure for this piece'}:\n${h.structure[plan.tipo] ?? h.structure.news}`,
    styleReference(own, plan.categoria),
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

/** The Spanish edition's brief, in Spanish: the writer writes better Spanish when it is spoken to in Spanish. */
function briefEs({ config, plan, ficha, articles, today, grafico, analisis = null }) {
  const published = articles.filter((a) => !a.draft);
  const own = published.filter((a) => a.edicion === 'es');
  const english = published.filter((a) => a.edicion !== 'es').slice(0, 60);
  const linkable = [
    ...own.map((a) => `- ${articlePath(a.slug, 'es')} — ${a.title}`),
    ...english.map((a) => `- ${articlePath(a.slug, 'en')} — ${a.title} (en inglés)`),
  ].join('\n');
  const markers = tvMarkers(config, plan.tickers);
  const tags = tagIndex(own)
    .slice(0, 80)
    .map((t) => t.tag)
    .join(', ');
  return [
    `Hoy es ${today}. Escribe la pieza que ha encargado la planificación.`,
    `<plan>\nTipo: ${plan.tipo}\nSección: ${plan.categoria}\nTítulo provisional: ${plan.titulo_provisional}\nEnfoque: ${plan.angulo}\nPor qué ahora: ${plan.por_que_ahora}\n${plan.pisa_a ? `Se solapa con nuestro artículo /${plan.pisa_a}/: enlázalo y di qué hay de nuevo.` : ''}\n</plan>`,
    `<ficha>\n${JSON.stringify(ficha)}\n</ficha>`,
    ficha.lagunas.length ? `La investigación no ha podido establecer: ${ficha.lagunas.join('; ')}. No rellenes esos huecos; donde importen, di que no se sabe.` : '',
    plan.tracker ? `Inserta nuestro tracker con [chart:${plan.tracker}].` : 'No hay tracker que insertar: no uses [chart:…].',
    markers.length ? `Gráficos de cotización que puedes insertar: ${markers.join(', ')}.` : 'Esta pieza no lleva gráficos de cotización.',
    grafico
      ? `Gráfico con datos oficiales: [grafico] dibuja «${grafico.titulo}» (${grafico.fuente.nombre}, ${grafico.puntos.length} datos hasta ${grafico.puntos.at(-1).date}), con su fuente y su tabla. Si ayuda al lector, ponlo una vez, en su propia línea, después del párrafo que da su último dato; sus lecturas son los hechos g… de la ficha. Si no encaja con la historia, no lo pongas.`
      : 'No hay gráfico de datos oficiales: no uses [grafico].',
    analisisParaRedaccion(analisis, 'es'),
    plan.insignia ? 'Es la pieza insignia de la semana: una investigación que se pueda reutilizar, en la parte alta de la extensión de su tipo, con la tabla o el visual del análisis si lo hay, y un apartado «Qué falta por saber» con lo que no está documentado y el dato que lo decidirá. La misma regla de siempre: nada que no esté en la ficha.' : '',
    linkable
      ? `Artículos nuestros que puedes enlazar:\n${linkable}\n${plan.enlaces_internos.length ? `Sugeridos por la planificación: ${plan.enlaces_internos.join(', ')}` : ''}\nCuando enlaces uno, descríbelo por su título o su tema («nuestra pieza sobre …»); el enlace es una referencia, así que no añadas en esa frase ningún dato nuevo.`
      : 'Aún no hay artículos nuestros que enlazar.',
    tags ? `Etiquetas que ya existen: ${tags}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}

function briefFor({ config, plan, ficha, articles, today, grafico = null, analisis = null }) {
  if (edicionDe(plan) === 'es') return briefEs({ config, plan, ficha, articles, today, grafico, analisis });
  const linkable = articles
    .filter((a) => !a.draft && a.edicion !== 'es')
    .map((a) => `- /${a.slug}/ — ${a.title}`)
    .join('\n');
  const suggested = plan.enlaces_internos.length ? `Suggested by the planning editor: ${plan.enlaces_internos.map((s) => `/${s}/`).join(', ')}` : '';
  const tags = tagIndex(articles.filter((a) => a.edicion !== 'es'))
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
    grafico
      ? `Official data chart: [grafico] draws "${grafico.titulo}" (${grafico.fuente.nombre}, ${grafico.puntos.length} readings to ${grafico.puntos.at(-1).date}) with its source and a data table. If it helps the reader, put it once, on its own line, after the paragraph that gives its latest reading; its readings are the g… facts in the fact sheet. If it does not fit the story, leave it out.`
      : 'No official data chart: do not use [grafico].',
    analisisParaRedaccion(analisis, 'en'),
    plan.insignia ? 'This is the week\'s flagship: a reusable investigation, at the top of the length range for its type, with the analysis table or visual if there is one, and a section "## What We Do Not Know Yet" listing what is undocumented and the datum that will decide it. Same rule as always: nothing that is not in the fact sheet.' : '',
    `Our articles you may link:\n${linkable}\n${suggested}\nWhen you link one, describe it by its title or subject ("our earlier coverage of …"); the link is a pointer, so make no new claim of fact in that sentence.`,
    `Existing tags: ${tags}`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

export async function redactar({ config, budget, plan, ficha, articles, today, grafico = null, analisis = null }) {
  const { json, usd } = await ask({
    label: 'Redacción',
    model: modeloDe(config, 'redaccion'),
    budget,
    system: systemPrompt({ articles, plan }),
    user: briefFor({ config, plan, ficha, articles, today, grafico, analisis }),
    effort: 'medium',
    schema: draftSchema(edicionDe(plan)),
    maxUsd: budget.share('redaccion'),
    minOutputTokens: 6000,
  });
  return { borrador: clean(json), usd };
}

/** One rewrite with Verification's list. The writer fixes; it does not argue. */
export async function corregir({ config, budget, plan, ficha, articles, today, borrador, problemas, grafico = null, analisis = null }) {
  const list = problemas.map((p, i) => `${i + 1}. [${p.gravedad}] ${p.regla}: ${p.detalle}`).join('\n');
  const { json, usd } = await ask({
    label: 'Redacción (corrección)',
    model: modeloDe(config, 'correccion'),
    budget,
    system: systemPrompt({ articles, plan }),
    user: [
      briefFor({ config, plan, ficha, articles, today, grafico, analisis }),
      `<draft>\n# ${borrador.titulo}\n\n${borrador.cuerpo}\n</draft>`,
      edicionDe(plan) === 'es'
        ? `Verificación ha encontrado estos problemas:\n${list}\n\n` +
          'Devuelve el artículo entero corregido. Arregla todos los marcados como grave: una cifra o una afirmación que la ficha no respalda se quita o se cambia por una que sí; un enlace que no es una URL de la ficha ni uno de nuestros artículos se quita. Arregla los avisos que puedas sin rellenar. No añadas ninguna cifra, fecha ni afirmación que no esté en la ficha (sus hechos o sus cálculos): un arreglo que trae algo nuevo vuelve a bloquear el artículo. No cambies nada más.'
        : `Verification found these problems (the list is in Spanish; the article stays in English):\n${list}\n\n` +
          'Return the whole corrected article. Fix every problem marked grave: a figure or claim the fact sheet does not support is removed or replaced by one it does; a link that is not a fact-sheet URL or one of our articles is removed. Fix the avisos where you can without padding. Do not add a figure, date or claim that is not in the fact sheet (its facts or its calculations): a fix that brings in something new gets the article blocked again. Change nothing else.',
    ].join('\n\n'),
    // It fixes a list; it does not write anew.
    effort: 'low',
    schema: draftSchema(edicionDe(plan)),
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
  return { ...b, titulo: b.titulo.trim(), descripcion: b.descripcion.trim(), slug: (b.slug ?? '').trim(), tags, cuerpo: `${cuerpo}\n` };
}
