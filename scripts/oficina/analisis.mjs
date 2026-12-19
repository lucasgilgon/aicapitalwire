/**
 * Análisis — four desks in one call to the cheaper model, after the fact
 * sheet and before the draft, each answering from the fact sheet alone:
 *
 *   - Analista de impacto: which companies of our registry the story reaches,
 *     through what (revenue, costs, capex, supply, demand, regulation), and
 *     whether that link is documented, a hypothesis or waits for a datum.
 *   - Contabilidad y capex: each amount, classified as spent, committed,
 *     financing or announced, with its period and scope. The figures are then
 *     read and checked by code (lib/importes.mjs).
 *   - Cadena de suministro: who operates, builds, supplies chips or power,
 *     buys, finances: each relation with its type, date, status (signed,
 *     preliminary, inferred) and the facts behind it, by registry id.
 *   - Contraste de hipótesis: the evidence against the angle, the other
 *     explanation, the datum that would decide, and what that changes in the
 *     headline, the conclusion and the certainty.
 *   - Periodismo visual: the spec of one table, bar chart, relations map or
 *     timeline, built only from facts of the sheet.
 *
 * Plus, when the Radar knew the earlier version of the document, which of the
 * changes code found between the two versions are material.
 *
 * The model interprets; code keeps it honest: every fact id, entity id and
 * figure is checked against the sheet and the registry, and anything that does
 * not check out is dropped or demoted to a hypothesis.
 */

import { modeloDe } from './lib/config.mjs';
import { arr, ask, bool, int, obj, oneOf, str } from './lib/llm.mjs';
import { entidadDe } from './lib/entidades.mjs';
import { leerImporte, revisarImportes } from './lib/importes.mjs';
import { revisarPropuestas } from './lib/infra.mjs';

export const RELACIONES = ['opera', 'construye', 'suministra_chips', 'suministra_energia', 'cliente', 'financia', 'arrienda', 'socio'];
export const ESTADOS_RELACION = ['contrato_firmado', 'acuerdo_preliminar', 'inferencia'];
export const VISUALES = ['ninguno', 'tabla', 'barras', 'relaciones', 'cronologia'];

const SYSTEM = `
You are the analysis desk of AI Capital Wire. You do not write the article. From the fact sheet alone (anything not in it is not known), you prepare what the writer and the editor need to read the story as an investor would.

Impact: name the companies from the registry that the story reaches and the mechanism (revenue, costs, capex, supply, demand, regulation, financing). "documentado" only when a fact says it; a plausible link no fact states is "hipotesis"; a link that depends on a figure not yet published is "pendiente", with the datum it waits for.
Amounts: list every amount in the facts with the fact id, the amount exactly as the fact writes it, what it is (gasto_ejecutado: already spent; compromiso: committed or guided; financiacion: debt, equity or lease raised; anuncio: announced plan), the period it refers to and its scope (whole company, AI data centres, one project). Do not add amounts up.
Supply chain: each relation between two parties that a fact supports, with the registry id when the party is in it, the relation type, the date and the status (contrato_firmado only when a fact says it is signed; acuerdo_preliminar for an MOU, letter of intent or "in talks"; inferencia when you deduce it).
Case against: the strongest evidence in the sheet against the angle, the alternative explanation, the next datum that would decide between them, and concrete changes: a headline that claims no more than the facts, a conclusion, and the certainty (alta, media, baja).
Visual: one visual only if it shows something the text cannot: a table of comparable amounts, bars of one measure across companies, a map of relations, or a timeline of dated events. Every row cites a fact id and uses the fact's own figure and date. "ninguno" is a good answer.
Document versions: when the earlier version of the document is given, say which of the listed changes are material for an investor and why, in one line each.
Infrastructure tracker: when the story is about an AI data centre or campus, propose the tracker fields the facts state (operator, location with its ISO country code, power, investment, financing, status, announcement date, expected operation), each with the fact id and the value exactly as the fact gives it. Use the project id from the tracker list when the project is there; otherwise a short name. Only primary documents count; a field no fact states is left out, never guessed.

Write the notes in Spanish. Names and quoted figures stay as the facts give them.
`.trim();

export const ANALISIS_SCHEMA = obj({
  impacto: arr(
    obj({
      entidad: str('Registry id, or "" if the company is not in the registry'),
      nombre: str(),
      mecanismo: str(),
      base: oneOf(['documentado', 'hipotesis', 'pendiente']),
      hechos: arr(str('fact ids')),
      dato_pendiente: str('The datum that would settle it, or ""'),
    }),
  ),
  importes: arr(
    obj({
      hecho: str('fact id'),
      texto: str('The amount exactly as the fact writes it'),
      tipo: oneOf(['gasto_ejecutado', 'compromiso', 'financiacion', 'anuncio']),
      periodo: str('e.g. FY2026, Q3 2026, 2026-2030, or ""'),
      alcance: str(),
      entidad: str('Registry id, or ""'),
    }),
  ),
  relaciones: arr(
    obj({
      de: str('Registry id or name'),
      a: str('Registry id or name'),
      tipo: oneOf(RELACIONES),
      estado: oneOf(ESTADOS_RELACION),
      fecha: str('YYYY-MM-DD, YYYY-MM or ""'),
      hechos: arr(str('fact ids')),
      proyecto: str('The data centre or project, or ""'),
    }),
  ),
  contraste: obj({
    evidencia_contraria: arr(obj({ argumento: str(), hechos: arr(str()) })),
    explicacion_alternativa: str(),
    dato_decisivo: str(),
    titular: str('A headline that claims no more than the facts, or "" if the working title holds'),
    conclusion: str(),
    certeza: oneOf(['alta', 'media', 'baja']),
  }),
  visual: obj({
    tipo: oneOf(VISUALES),
    titulo: str(),
    unidad: str('Unit of the values, e.g. "USD bn", or ""'),
    filas: arr(obj({ etiqueta: str(), valor: str('As the fact gives it'), fecha: str(), hecho: str('fact id'), entidad: str() })),
    nota: str('What the reader should take from it, or what is unknown'),
  }),
  cambios_documento: arr(obj({ indice: int('Index of the change in the list given'), material: bool(), por_que: str() })),
  hipotesis: arr(str('Readings no fact documents: they stay out of the text or are labelled as ours')),
  infra: arr(
    obj({
      proyecto: str('Tracker project id, or "" for a project not in the list'),
      nombre: str('Project name, e.g. "Stargate (Abilene)"'),
      campo: oneOf(['operador', 'ubicacion', 'potencia_mw', 'inversion', 'financiacion', 'estado', 'fecha_anuncio', 'operacion_prevista']),
      valor: str('Exactly as the fact gives it'),
      pais: str('ISO country code for ubicacion, or ""'),
      tipo: oneOf(['', 'anuncio', 'compromiso', 'financiacion', 'gasto_ejecutado'], 'For inversion only'),
      hecho: str('fact id'),
    }),
    'Proposed tracker changes; [] when the story is not about a data-centre project',
  ),
});

/** What the call is given: the plan, the sheet, the registry entries that matter and the version changes. */
function brief({ plan, ficha, entidades, documental, proyectos = [] }) {
  const tickers = new Set(plan.tickers ?? []);
  const reg = entidades.filter((e) => tickers.has(e.ticker) || JSON.stringify(ficha).toLowerCase().includes(e.nombre.toLowerCase().split(' ')[0]));
  return [
    `<plan>\nTitle: ${plan.titulo_provisional}\nAngle: ${plan.angulo}\nCentral claim: ${plan.afirmacion_central ?? ''}\n</plan>`,
    `<fact_sheet>\n${JSON.stringify(ficha)}\n</fact_sheet>`,
    `<registry>\n${(reg.length ? reg : entidades.slice(0, 40)).map((e) => `${e.id} | ${e.nombre} | ${e.ticker ?? ''} | ${e.tipo ?? ''}`).join('\n')}\n</registry>`,
    documental?.cambios?.length
      ? `<document_versions earlier="${documental.anterior.url}" earlier_date="${documental.anterior.fecha}" current="${documental.actual.url}" current_date="${documental.actual.fecha}">\n${documental.cambios
          .map((c, i) => `${i}. BEFORE: ${c.antes ? c.antes.pasaje : '(not in the earlier version)'}\n   NOW: ${c.despues.pasaje}`)
          .join('\n')}\n</document_versions>`
      : '',
    proyectos.length ? `<tracker_projects>\n${proyectos.slice(0, 60).map((p) => `${p.id} | ${p.nombre}`).join('\n')}\n</tracker_projects>` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}

/**
 * The code's pass over the answer: ids must exist, figures must be the facts'.
 * Returns the analysis as the rest of the office reads it.
 */
export function validarAnalisis(json, { ficha, entidades = [], documental = null, edicion = 'en', proyectos = [], now = new Date() }) {
  const ids = new Set([...(ficha.hechos ?? []).map((h) => h.id), ...(ficha.calculos ?? []).map((c) => c.id)]);
  const facts = new Map((ficha.hechos ?? []).map((h) => [h.id, h]));
  const known = (list) => (list ?? []).filter((id) => ids.has(id));
  const ent = (ref) => entidadDe(entidades, ref)?.id ?? '';
  const avisos = [];

  const impacto = (json.impacto ?? []).map((i) => {
    const hechos = known(i.hechos);
    // «Documented» needs a fact that exists.
    const base = i.base === 'documentado' && !hechos.length ? 'hipotesis' : i.base;
    return { ...i, entidad: ent(i.entidad) || ent(i.nombre), hechos, base };
  });

  const { importes, avisos: avImportes } = revisarImportes(
    (json.importes ?? []).map((i) => ({ ...i, entidad: ent(i.entidad) })),
    ficha,
    { edicion },
  );
  avisos.push(...avImportes);

  const relaciones = [];
  for (const r of json.relaciones ?? []) {
    const hechos = known(r.hechos);
    if (!hechos.length) {
      avisos.push(`Relación ${r.de} → ${r.a} sin hecho de la ficha: queda como hipótesis.`);
      continue;
    }
    // A «signed contract» the facts do not call signed is a preliminary agreement at most.
    const signedInFacts = hechos.some((id) => /\b(signed|firm(ó|ado|aron)|definitive agreement|contrato)\b/i.test(`${facts.get(id)?.afirmacion ?? ''} ${facts.get(id)?.cita ?? ''}`));
    const estado = r.estado === 'contrato_firmado' && !signedInFacts ? 'acuerdo_preliminar' : r.estado;
    relaciones.push({ ...r, de_id: ent(r.de), a_id: ent(r.a), estado, hechos, fuentes: hechos.map((id) => facts.get(id)?.fuente_url).filter(Boolean) });
  }

  // The visual: rows whose figure is not the fact's are dropped; with fewer than two rows there is no visual.
  let visual = json.visual?.tipo && json.visual.tipo !== 'ninguno' ? { ...json.visual } : null;
  if (visual) {
    visual.filas = (visual.filas ?? []).filter((f) => {
      const h = facts.get(f.hecho);
      if (!h) return false;
      const v = String(f.valor ?? '').replace(/\s/g, '');
      const ok = !v || `${h.cifra} ${h.cita} ${h.afirmacion}`.replace(/\s/g, '').includes(v.replace(/^[~≈]/, ''));
      if (!ok) avisos.push(`Fila «${f.etiqueta}» del visual: «${f.valor}» no es la cifra del hecho ${f.hecho}; se quita.`);
      return ok;
    });
    visual.filas = visual.filas.map((f) => ({ ...f, entidad: ent(f.entidad), fuente_url: facts.get(f.hecho)?.fuente_url ?? '', fecha: f.fecha || facts.get(f.hecho)?.fecha_dato || '' }));
    if (visual.filas.length < 2) visual = null;
  }

  const cambios = documental?.cambios?.length
    ? (json.cambios_documento ?? [])
        .filter((c) => c.material && documental.cambios[c.indice])
        .map((c) => ({ ...documental.cambios[c.indice], por_que: c.por_que }))
    : [];

  const contraste = json.contraste ?? null;
  if (contraste) contraste.evidencia_contraria = (contraste.evidencia_contraria ?? []).map((e) => ({ ...e, hechos: known(e.hechos) }));

  // Tracker proposals: the value must be the fact's, from the issuer's document.
  const { validas: infra, descartadas } = revisarPropuestas(json.infra ?? [], { ficha, proyectos, now });
  for (const d of descartadas) avisos.push(`Tracker: ${d.propuesta.campo} de «${d.propuesta.nombre || d.propuesta.proyecto}» no se propone: ${d.motivo}.`);

  return { impacto, importes, relaciones, contraste, visual, cambios_documento: cambios, hipotesis: json.hipotesis ?? [], infra, avisos };
}

export async function analizar({ config, budget, plan, ficha, entidades = [], documental = null, proyectos = [] }) {
  const { json, usd } = await ask({
    label: 'Análisis',
    model: modeloDe(config, 'analisis'),
    budget,
    system: SYSTEM,
    user: brief({ plan, ficha, entidades, documental, proyectos }),
    effort: 'medium',
    schema: ANALISIS_SCHEMA,
    maxUsd: budget.share('analisis'),
    minOutputTokens: 3000,
  });
  return { analisis: validarAnalisis(json, { ficha, entidades, documental, edicion: plan.edicion, proyectos }), usd };
}

/**
 * Facts from the document comparison: both passages, from documents the
 * office opened, so the writer can say what changed and Verification can
 * check it. Ids d1a/d1b…
 */
export function hechosDocumentales(cambios) {
  const out = [];
  cambios.forEach((c, i) => {
    if (c.antes) {
      out.push({ id: `d${i + 1}a`, afirmacion: `Earlier version of the document (${c.antes.fecha}), ${c.antes.referencia}.`, cifra: c.cifras_antes.join(', '), fecha_dato: c.antes.fecha, fuente_url: c.antes.url, fuente_nombre: 'Earlier version', primaria: true, cita: c.antes.pasaje });
    }
    out.push({ id: `d${i + 1}b`, afirmacion: `Current version of the document (${c.despues.fecha}), ${c.despues.referencia}${c.por_que ? `: ${c.por_que}` : ''}.`, cifra: c.cifras_despues.join(', '), fecha_dato: c.despues.fecha, fuente_url: c.despues.url, fuente_nombre: 'Current version', primaria: true, cita: c.despues.pasaje });
  });
  return out;
}

/** The analysis as the writer reads it. */
export function analisisParaRedaccion(a, edicion = 'en') {
  if (!a) return '';
  const es = edicion === 'es';
  const lines = [es ? '<analisis>' : '<analysis>'];
  const doc = a.impacto.filter((i) => i.base === 'documentado');
  const hip = a.impacto.filter((i) => i.base !== 'documentado');
  if (doc.length) lines.push(`${es ? 'Impacto documentado' : 'Documented impact'}: ${doc.map((i) => `${i.nombre} (${i.mecanismo}; ${i.hechos.join(', ')})`).join('; ')}`);
  if (hip.length) lines.push(`${es ? 'Sin documentar (no lo afirmes; si lo mencionas, como lectura nuestra o como pendiente de dato)' : 'Not documented (do not state it; if you mention it, as our read or as awaiting a figure)'}: ${hip.map((i) => `${i.nombre}: ${i.mecanismo}${i.dato_pendiente ? ` [${i.dato_pendiente}]` : ''}`).join('; ')}`);
  if (a.importes.length) {
    lines.push(`${es ? 'Importes (no sumes los que no son comparables)' : 'Amounts (do not add up those that are not comparable)'}: ${a.importes.map((i) => `${i.hecho} ${i.texto} = ${i.tipo}${i.periodo ? `, ${i.periodo}` : ''}${i.alcance ? `, ${i.alcance}` : ''}${i.comparable ? '' : es ? ' (no comparable)' : ' (not comparable)'}`).join('; ')}`);
  }
  if (a.avisos.length) lines.push(`${es ? 'Avisos de contabilidad' : 'Accounting warnings'}: ${a.avisos.slice(0, 6).join(' ')}`);
  if (a.relaciones.length) lines.push(`${es ? 'Relaciones' : 'Relations'}: ${a.relaciones.map((r) => `${r.de} → ${r.a} (${r.tipo}, ${r.estado}${r.fecha ? `, ${r.fecha}` : ''})`).join('; ')}. ${es ? 'Un acuerdo preliminar no es un contrato; una inferencia no se da como hecho.' : 'A preliminary agreement is not a contract; an inference is not stated as fact.'}`);
  if (a.cambios_documento.length) lines.push(`${es ? 'Cambios materiales entre versiones (hechos d…)' : 'Material changes between versions (facts d…)'}: ${a.cambios_documento.map((c) => c.por_que).join('; ')}`);
  const c = a.contraste;
  if (c) {
    lines.push(
      `${es ? 'Contraste' : 'Case against'}: ${c.evidencia_contraria.map((e) => e.argumento).join('; ')}${c.explicacion_alternativa ? `. ${es ? 'Otra explicación' : 'Alternative explanation'}: ${c.explicacion_alternativa}` : ''}${c.dato_decisivo ? `. ${es ? 'Lo decidirá' : 'What will decide it'}: ${c.dato_decisivo}` : ''}.`,
    );
    lines.push(`${es ? 'Cambios propuestos' : 'Proposed changes'}: ${c.titular ? `${es ? 'titular' : 'headline'} «${c.titular}»; ` : ''}${c.conclusion ? `${es ? 'conclusión' : 'conclusion'}: ${c.conclusion}; ` : ''}${es ? 'certeza' : 'certainty'} ${c.certeza}. ${es ? 'Ajusta el texto a esa certeza.' : 'Match the text to that certainty.'}`);
  }
  if (a.visual) {
    lines.push(
      es
        ? `Visual: [visual] muestra «${a.visual.titulo}» (${a.visual.tipo}, ${a.visual.filas.length} filas, cada una con su fuente). Ponlo una vez, en su propia línea, después del párrafo que lo introduce.`
        : `Visual: [visual] shows "${a.visual.titulo}" (${a.visual.tipo}, ${a.visual.filas.length} rows, each with its source). Put it once, on its own line, after the paragraph that introduces it.`,
    );
  } else lines.push(es ? 'No hay visual: no uses [visual].' : 'No visual: do not use [visual].');
  lines.push(es ? '</analisis>' : '</analysis>');
  return lines.join('\n');
}

/**
 * The number a bar is drawn from, read by code from the row's own figure:
 * an amount in full units, or else the first plain number. Null when there is
 * none, and then the page shows the row as text, not as a bar.
 */
export function numeroDe(valor, edicion = 'en') {
  if (!valor) return null;
  const importe = leerImporte(String(valor), { lang: edicion });
  if (importe) return importe.valor;
  const m = String(valor).match(/-?\d[\d.,]*/);
  if (!m) return null;
  const raw = m[0];
  const n = edicion === 'es' ? Number(raw.replace(/\./g, '').replace(',', '.')) : Number(raw.replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
}

/** The visual file the article page renders: rows from facts, each with its source; unknowns marked. */
export function visualFile(a, { slug, edicion = 'en', now = new Date() }) {
  if (!a?.visual) return null;
  const v = a.visual;
  // Bars compare one measure: amounts in different currencies, or amounts next
  // to plain numbers, stay a table.
  const clases = new Set(v.filas.map((f) => (f.valor ? (leerImporte(String(f.valor), { lang: edicion })?.moneda ?? 'n') : null)).filter(Boolean));
  const tipo = v.tipo === 'barras' && clases.size > 1 ? 'tabla' : v.tipo;
  return {
    slug,
    edicion,
    tipo,
    titulo: v.titulo,
    unidad: v.unidad ?? '',
    nota: v.nota ?? '',
    filas: v.filas.map((f) => ({ etiqueta: f.etiqueta, valor: f.valor || null, numero: numeroDe(f.valor, edicion), fecha: f.fecha || null, fuente_url: f.fuente_url || null, entidad: f.entidad || null })),
    relaciones: v.tipo === 'relaciones' ? a.relaciones.map((r) => ({ de: r.de, a: r.a, tipo: r.tipo, estado: r.estado, fecha: r.fecha || null, fuente_url: r.fuentes[0] ?? null })) : [],
    generado: now.toISOString(),
  };
}
