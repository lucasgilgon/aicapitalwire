/**
 * The figure check: every number in a draft must be one the research
 * recorded with a source.
 *
 * This is the deterministic half of Verification, and the half that does not
 * depend on a model agreeing with itself. It extracts each figure from the
 * draft — "$1.2 billion", "25%", "150 basis points", "$30,000–$40,000" — and
 * looks for the same value in the fact sheet, allowing only for rounding to
 * the precision the draft used ($129.8 billion may be written $130 billion;
 * $126.69 may not become $120).
 *
 * Numbers that are labels rather than claims are skipped: years, the 8 in
 * "Form 8-K", the 35 in "F-35", the 500 in "S&P 500", days of the month, and
 * small counts ("three catalysts"). What is left is what a reader would take
 * as a fact.
 */

const SCALES = {
  thousand: 1e3,
  k: 1e3,
  million: 1e6,
  mn: 1e6,
  m: 1e6,
  billion: 1e9,
  bn: 1e9,
  b: 1e9,
  trillion: 1e12,
  tn: 1e12,
  t: 1e12,
};

const MONTHS =
  'January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec';

const LABEL_BEFORE = new RegExp(
  String.raw`(?:\b(?:Section|Sections|Article|Articles|Item|Items|Rule|Form|Forms|Title|Proclamation|No\.?|Order|Phase|Tier|Level|Chapter|Part|Step|Resolution|Annex|Schedule|Category|Class|Series|Model|Gen|Version|v)\s?|S&P\s|Nasdaq\s|Russell\s|FTSE\s|Stoxx\s|Euro Stoxx\s|Nikkei\s|DAX\s|CAC\s|Hang Seng\s|Top\s|#)$`,
  'i',
);

const FIGURE = new RegExp(
  String.raw`(US\$|\$|€|£)?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?` +
    String.raw`(?:\s?(%|percent\b|per cent\b|percentage points?\b|basis points?\b|bps\b|bp\b))?` +
    String.raw`(?:\s?(thousand|million|billion|trillion|bn|mn|tn|k|m|b|t)\b)?`,
  'gi',
);

function kindOf(currency, unit) {
  if (currency) return 'money';
  if (unit) return /bp|basis/i.test(unit) ? 'bp' : /point/i.test(unit) ? 'pp' : 'percent';
  return 'plain';
}

/**
 * All figures in a text. With `labels: false` nothing is skipped — used for
 * the fact sheet, where a year or a form number is harmless extra evidence.
 */
export function extractFigures(text, { labels = true } = {}) {
  const out = [];
  for (const m of text.matchAll(FIGURE)) {
    const [raw, currency, intPart, decPart, unit, scaleWord] = m;
    const start = m.index;
    const end = start + raw.trimEnd().length;
    const before = text.slice(Math.max(0, start - 24), start);
    const after = text.slice(end, end + 16);

    if (labels) {
      // A single letter stuck to a number is a model code (910B), not a scale ($5B is).
      if (scaleWord && scaleWord.length === 1 && !currency && !/\s/.test(raw.slice(-2, -1))) continue;
      // Part of a word or a code: F-35, MI325X, H200, 10-K, Q3, 5G, FY2026.
      if (/[A-Za-z]-?$/.test(before) && !currency) continue;
      if (/^[A-Za-z]/.test(after) && !unit && !scaleWord) continue;
      if (/^-[A-Z]/.test(after)) continue;
      if (/^:\d/.test(after) || /\d:$/.test(before)) continue; // times
      if (/^\.\d/.test(after)) continue; // first half of "2.02"-style item codes already consumed
      if (LABEL_BEFORE.test(before) && !currency && !unit) continue;
    }

    const decimals = decPart ? decPart.length : 0;
    const value = Number.parseFloat(`${intPart.replace(/,/g, '')}${decPart ? `.${decPart}` : ''}`);
    if (!Number.isFinite(value)) continue;
    const scale = scaleWord ? SCALES[scaleWord.toLowerCase()] : 1;
    // A lone "m", "b" or "t" after a plain number is more often a unit (3 m, 5 t) than a scale.
    const scaleIsReal = Boolean(scaleWord) && (scaleWord.length > 1 || Boolean(currency));
    const kind = kindOf(currency, unit);

    // The low end of "8–12%" or "3–4 billion" carries the unit of the high end.
    const startsRange = /^\s?(?:–|-|to)\s?(?:US\$|\$|€|£)?\d[\d,.]*\s?(?:%|percent|per cent|percentage|basis|bps?\b|thousand|million|billion|trillion|bn\b|mn\b|tn\b)/i.test(
      text.slice(end, end + 40),
    );

    if (labels && kind === 'plain' && !scaleIsReal && !startsRange) {
      if (decimals === 0 && value >= 1900 && value <= 2100) continue; // years
      if (decimals === 0 && value <= 12) continue; // counts
      const monthNear = new RegExp(`(?:${MONTHS})\\.?\\s?$`, 'i').test(before) ||
        new RegExp(`^\\s?(?:${MONTHS})\\b`, 'i').test(after);
      if (monthNear && decimals === 0 && value <= 31) continue; // days of the month
    }

    out.push({
      raw: raw.trim(),
      value,
      decimals,
      kind,
      scaled: scaleIsReal ? value * scale : value,
      hasScale: scaleIsReal,
      index: start,
    });
  }

  // "8–12%" and "$30,000–$40,000": the unit written once applies to both ends.
  for (let i = 0; i < out.length - 1; i++) {
    const a = out[i];
    const b = out[i + 1];
    const between = text.slice(a.index + a.raw.length, b.index);
    if (/^\s?(?:–|-|to)\s?$/.test(between)) {
      if (a.kind === 'plain' && b.kind !== 'plain') a.kind = b.kind;
      if (b.kind === 'plain' && a.kind !== 'plain') b.kind = a.kind;
      if (!a.hasScale && b.hasScale) {
        a.hasScale = true;
        a.scaled = a.value * (b.scaled / b.value);
      }
    }
  }
  return out;
}

const roundTo = (v, decimals) => Number(v.toFixed(decimals));

/** Does `figure` (from the draft) appear in `corpus` (figures from the fact sheet)? */
export function isSupported(figure, corpus) {
  return corpus.some((c) => {
    if (figure.hasScale || c.hasScale) {
      if (figure.hasScale && c.hasScale) {
        // Compare absolute amounts, allowing the draft's rounding.
        const unit = figure.scaled / figure.value;
        return roundTo(c.scaled / unit, figure.decimals) === figure.value;
      }
      // One side has no scale word: compare the written numbers.
      return roundTo(c.value, figure.decimals) === figure.value;
    }
    return roundTo(c.value, figure.decimals) === figure.value;
  });
}

export function severityOf(figure) {
  if (figure.kind !== 'plain' || figure.hasScale || figure.value > 31) return 'grave';
  return 'aviso';
}

/**
 * The figures of a draft that no fact supports.
 * @param {string} draftText plain text of the draft (see texto.articleText)
 * @param {string[]} evidence every string from the fact sheet and the trackers
 */
export function unsupportedFigures(draftText, evidence) {
  const corpus = evidence.flatMap((e) => extractFigures(String(e), { labels: false }));
  return extractFigures(draftText)
    .filter((f) => !isSupported(f, corpus))
    .map((f) => ({
      cifra: f.raw,
      gravedad: severityOf(f),
      contexto: draftText.slice(Math.max(0, f.index - 60), f.index + f.raw.length + 40).replace(/\s+/g, ' ').trim(),
    }));
}
