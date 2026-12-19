/**
 * Contabilidad y capex — amounts, by code. The analysis desk says what each
 * amount is (spent, committed, financing or announced; its period and
 * scope); this file reads the figure itself, puts it in full units of its
 * currency, and checks what a model gets wrong: units, period changes, sums
 * across different scopes and the same money counted twice.
 */

const CURRENCY = [
  [/US\$|USD|\$|dólares|dollars?/i, 'USD'],
  [/€|EUR|euros?/i, 'EUR'],
  [/£|GBP|pounds?|libras?/i, 'GBP'],
  [/¥|JPY|yen/i, 'JPY'],
  [/CNY|RMB|yuan|renminbi/i, 'CNY'],
];

// English short scale and Spanish long scale: «billion» is 1e9, «billón» is 1e12, «mil millones» is 1e9.
const SCALES = [
  [/\b(?:trillion|tn|tr)\b/i, 1e12],
  [/\bbillones?\b/i, 1e12],
  [/\bmil\s+millones\b|\bmillardos?\b/i, 1e9],
  [/\b(?:billion|bn|b)\b/i, 1e9],
  [/\b(?:million|mn|m|millones?|mill\.?|M)\b/, 1e6],
  [/\b(?:thousand|k|mil)\b/i, 1e3],
];

/** A number as the text writes it: «1,234.5» in English, «1.234,5» in Spanish. */
function number(raw, lang) {
  let s = raw.replace(/\s/g, '');
  const spanish = lang === 'es' || /^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s) || /^\d+,\d{1,2}$/.test(s);
  s = spanish ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  const n = Number.parseFloat(s);
  return Number.isFinite(n) ? n : null;
}

/**
 * Reads an amount: «$40 billion», «40.000 millones de euros», «€2.5bn», «US$1.2 trillion».
 * @returns {{ valor: number, moneda: string, texto: string } | null}
 */
export function leerImporte(texto, { lang } = {}) {
  const t = String(texto ?? '');
  const m = /(US\$|\$|€|£|¥)?\s*(\d[\d.,\s]*\d|\d)\s*(trillion|billion|million|thousand|bn|tn|mn|billones?|mil\s+millones|millones?|millardos?|mil|[kKmMbB])?\b\s*(?:de\s+)?(dólares|euros?|dollars?|libras?|pounds?|yen|yuan|USD|EUR|GBP|JPY|CNY)?/i.exec(t);
  if (!m) return null;
  const sym = m[1] ?? '';
  const n = number(m[2], lang);
  if (n == null) return null;
  const scaleWord = m[3] ?? '';
  const scale = scaleWord ? (SCALES.find(([re]) => re.test(scaleWord))?.[1] ?? 1) : 1;
  const curText = `${sym} ${m[4] ?? ''}`.trim() || t;
  const moneda = CURRENCY.find(([re]) => re.test(curText))?.[1] ?? '';
  if (!moneda) return null;
  return { valor: n * scale, moneda, texto: m[0].trim() };
}

export const TIPOS_IMPORTE = {
  gasto_ejecutado: 'gasto ejecutado',
  compromiso: 'compromiso',
  financiacion: 'financiación',
  anuncio: 'anuncio',
};

/** «$40.0 bn», «40.000 M€»: the amount for a reader, in the edition's style. */
export function formatoImporte({ valor, moneda }, edicion = 'en') {
  const sym = { USD: '$', EUR: '€', GBP: '£', JPY: '¥', CNY: '¥' }[moneda] ?? `${moneda} `;
  if (edicion === 'es') {
    const [v, u] = valor >= 1e9 ? [valor / 1e9, ' mil millones'] : valor >= 1e6 ? [valor / 1e6, ' millones'] : [valor, ''];
    return `${v.toLocaleString('es-ES', { maximumFractionDigits: 1 })}${u} ${{ USD: 'de dólares', EUR: 'de euros', GBP: 'de libras' }[moneda] ?? moneda}`;
  }
  const [v, u] = valor >= 1e12 ? [valor / 1e12, ' trillion'] : valor >= 1e9 ? [valor / 1e9, ' billion'] : valor >= 1e6 ? [valor / 1e6, ' million'] : [valor, ''];
  return `${sym}${v.toLocaleString('en-US', { maximumFractionDigits: 1 })}${u}`;
}

/**
 * The amounts the analysis desk classified, read and checked against the fact sheet.
 *
 * @param {object[]} importes  [{ hecho, texto, tipo, periodo, alcance, entidad }]
 * @param {object} ficha       the fact sheet (each amount must come from one of its facts)
 * @returns {{ importes: object[], avisos: string[] }}
 */
export function revisarImportes(importes, ficha, { edicion = 'en' } = {}) {
  const facts = new Map((ficha?.hechos ?? []).map((h) => [h.id, h]));
  const out = [];
  const avisos = [];
  for (const i of importes ?? []) {
    const h = facts.get(i.hecho);
    if (!h) {
      avisos.push(`Importe «${i.texto}» sin hecho de la ficha: se descarta.`);
      continue;
    }
    const leido = leerImporte(i.texto, { lang: edicion }) ?? leerImporte(h.cifra, { lang: edicion });
    if (!leido) {
      avisos.push(`«${i.texto}» (${i.hecho}): no se lee la cifra o la moneda; no se usa en cálculos.`);
      out.push({ ...i, valor: null, moneda: '', comparable: false, fuente_url: h.fuente_url });
      continue;
    }
    // The figure must be the fact's, not the model's.
    const enHecho = [h.cifra, h.cita, h.afirmacion].some((x) => {
      const r = leerImporte(x ?? '', { lang: edicion });
      return r && r.moneda === leido.moneda && Math.abs(r.valor - leido.valor) <= 0.005 * leido.valor;
    });
    if (!enHecho) {
      avisos.push(`«${i.texto}» no coincide con la cifra del hecho ${i.hecho} (${h.cifra}): se descarta.`);
      continue;
    }
    out.push({ ...i, valor: leido.valor, moneda: leido.moneda, tipo: TIPOS_IMPORTE[i.tipo] ? i.tipo : 'anuncio', fuente_url: h.fuente_url, fecha_dato: h.fecha_dato ?? '' });
  }

  // Comparability: the same entity's amounts can be compared only in one currency, period kind and scope.
  for (let a = 0; a < out.length; a++) {
    for (let b = a + 1; b < out.length; b++) {
      const x = out[a];
      const y = out[b];
      if (x.valor == null || y.valor == null) continue;
      const same = (x.entidad || '') === (y.entidad || '');
      if (same && x.moneda !== y.moneda) avisos.push(`${x.hecho} y ${y.hecho}: monedas distintas (${x.moneda}/${y.moneda}); no se comparan sin convertir con un tipo de cambio fechado.`);
      if (same && x.periodo && y.periodo && x.periodo !== y.periodo && x.tipo === y.tipo) {
        avisos.push(`${x.hecho} (${x.periodo}) y ${y.hecho} (${y.periodo}): periodos distintos; la diferencia no es un cambio sin ajustar el periodo.`);
      }
      if (same && x.alcance && y.alcance && x.alcance !== y.alcance && x.tipo === y.tipo && x.periodo === y.periodo) {
        avisos.push(`${x.hecho} y ${y.hecho}: alcances distintos («${x.alcance}» / «${y.alcance}»); no se suman.`);
      }
      // The same money twice: equal amounts of one entity, or a commitment that contains what was spent.
      if (same && x.moneda === y.moneda && Math.abs(x.valor - y.valor) <= 0.005 * Math.max(x.valor, y.valor) && x.hecho !== y.hecho) {
        avisos.push(`${x.hecho} y ${y.hecho} dan la misma cifra para ${x.entidad || 'la misma empresa'}: probablemente el mismo dinero contado dos veces.`);
      }
      const pair = [x, y].map((z) => z.tipo).sort().join('+');
      if (same && x.moneda === y.moneda && pair === 'compromiso+gasto_ejecutado') {
        avisos.push(`${x.hecho} y ${y.hecho}: un compromiso y un gasto ejecutado de ${x.entidad || 'la misma empresa'} pueden solaparse; no se suman.`);
      }
      if (same && x.moneda === y.moneda && pair === 'anuncio+financiacion') {
        avisos.push(`${x.hecho} y ${y.hecho}: la financiación de un proyecto anunciado no es gasto adicional; no se suman.`);
      }
    }
  }
  for (const i of out) i.comparable = i.valor != null && !avisos.some((a) => a.includes(i.hecho) && /no se (comparan|suman)|periodos distintos|contado dos veces/.test(a));
  return { importes: out, avisos: [...new Set(avisos)] };
}

/** A sum the writer may use: only comparable amounts of one currency, period and kind, each counted once. */
export function sumar(importes, { moneda, periodo, tipo }) {
  const sel = importes.filter((i) => i.comparable && i.moneda === moneda && i.periodo === periodo && i.tipo === tipo);
  return { valor: sel.reduce((n, i) => n + i.valor, 0), hechos: sel.map((i) => i.hecho) };
}
