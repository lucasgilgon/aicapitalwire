/**
 * Investigación documental — what changed between two versions of a
 * document: this quarter's report against the last one, a revised
 * presentation, a new transcript. Code finds the candidate changes (sentences
 * with figures that are new or moved, paired with their counterpart in the
 * earlier version); the analysis desk says which are material. Every change
 * carries both passages with their place in each document and the documents'
 * dates, so a reader can open both.
 */

import { filingText, get } from './fuentes.mjs';
import { clip, htmlToText } from './texto.mjs';
import { palabras } from './criba.mjs';

const MAX_CHARS = 16000;

const numsIn = (s) => new Set([...s.matchAll(/\d+(?:[.,]\d+)*/g)].map((m) => m[0].replace(/[.,](?=\d{3}\b)/g, '').replace(',', '.')).filter((n) => n.length >= 2));

/** The sentences of a text with their paragraph number. */
function frases(texto) {
  const out = [];
  let parrafo = 0;
  for (const line of String(texto ?? '').split(/\n+/).map((l) => l.trim()).filter(Boolean)) {
    if (line.length < 60) continue;
    parrafo += 1;
    for (const f of line.split(/(?<=[.!?])\s+(?=[A-Z"“(])/)) {
      if (f.length >= 40) out.push({ texto: f.slice(0, 500), parrafo, palabras: palabras(f), cifras: numsIn(f) });
    }
  }
  return out;
}

const jaccard = (a, b) => {
  if (!a.size || !b.size) return 0;
  let n = 0;
  for (const w of a) if (b.has(w)) n++;
  return n / (a.size + b.size - n);
};

/**
 * Candidate material changes from `antes` to `despues`.
 *
 * @param {{texto:string, url:string, fecha:string}} antes
 * @param {{texto:string, url:string, fecha:string}} despues
 * @returns {{ antes: object|null, despues: object, cifras_antes: string[], cifras_despues: string[] }[]}
 */
export function cambiosMateriales(antes, despues, { max = 8 } = {}) {
  const A = frases(antes.texto);
  const B = frases(despues.texto);
  const oldText = new Set(A.map((f) => f.texto));
  const out = [];
  for (const f of B) {
    if (!f.cifras.size || oldText.has(f.texto)) continue;
    let best = null;
    let score = 0;
    for (const g of A) {
      const s = jaccard(f.palabras, g.palabras);
      if (s > score) {
        score = s;
        best = g;
      }
    }
    const pareja = score >= 0.35 ? best : null;
    const nuevas = [...f.cifras].filter((n) => !pareja?.cifras.has(n));
    if (!nuevas.length) continue;
    out.push({
      antes: pareja ? { url: antes.url, fecha: antes.fecha, referencia: `párrafo ${pareja.parrafo}`, pasaje: pareja.texto } : null,
      despues: { url: despues.url, fecha: despues.fecha, referencia: `párrafo ${f.parrafo}`, pasaje: f.texto },
      cifras_antes: pareja ? [...pareja.cifras] : [],
      cifras_despues: [...f.cifras],
      peso: nuevas.length + (pareja ? 2 : 0),
    });
  }
  out.sort((a, b) => b.peso - a.peso);
  for (const c of out) delete c.peso;
  return out.slice(0, max);
}

/**
 * The earlier version of the candidate's document, when the Radar knows it
 * (SEC filings carry the previous filing of the same form). Never throws.
 */
export async function versionAnterior(candidato, { fetchText = (u) => get(u) } = {}) {
  const prev = candidato?.anterior;
  if (!prev?.url) return null;
  try {
    const texto = prev.indice ? await filingText(prev) : htmlToText(await fetchText(prev.url));
    return { url: prev.url, fecha: prev.fecha ?? '', texto: clip(texto, MAX_CHARS) };
  } catch {
    return null;
  }
}

/** The candidate's two versions compared, or null when there is no earlier version to compare with. */
export async function compararVersiones(plan, documentos, opts = {}) {
  const c = plan.candidato;
  const actual = (documentos ?? []).find((d) => d.url === c?.url && d.texto);
  if (!actual) return null;
  const anterior = await versionAnterior(c, opts);
  if (!anterior) return null;
  const cambios = cambiosMateriales(anterior, { url: actual.url, fecha: c.fecha ?? '', texto: actual.texto });
  return { anterior: { url: anterior.url, fecha: anterior.fecha }, actual: { url: actual.url, fecha: c.fecha ?? '' }, cambios };
}
