/**
 * Line diffs for the pull request body: what an update changes in an article,
 * a company sheet or a data file, against the version on the base branch.
 * Small texts only (an LCS table); a long file is cut to the changed region.
 */

/** Unified-style lines (' ', '-', '+') for two texts. */
export function difLineas(antes, despues) {
  const a = String(antes ?? '').split('\n');
  const b = String(despues ?? '').split('\n');
  // Trim the common head and tail first: updates touch a few lines of a long file.
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const A = a.slice(head, a.length - tail);
  const B = b.slice(head, b.length - tail);
  const n = A.length;
  const m = B.length;
  if (n * m > 400000) return [...A.map((l) => `-${l}`), ...B.map((l) => `+${l}`)];
  const L = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out = [];
  const ctx = (lines) => lines.map((l) => ` ${l}`);
  out.push(...ctx(a.slice(Math.max(0, head - 2), head)));
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && A[i] === B[j]) {
      out.push(` ${A[i]}`);
      i++;
      j++;
    } else if (j < m && (i === n || L[i][j + 1] >= L[i + 1][j])) {
      out.push(`+${B[j++]}`);
    } else {
      out.push(`-${A[i++]}`);
    }
  }
  out.push(...ctx(a.slice(a.length - tail, a.length - tail + 2)));
  return out;
}

/** A fenced diff block for Markdown, cut to `max` lines. Empty when nothing changed. */
export function bloqueDif(antes, despues, { max = 60 } = {}) {
  if (antes === despues) return '';
  const lines = difLineas(antes, despues).map((l) => (l.length > 300 ? `${l.slice(0, 300)}…` : l));
  const cut = lines.length > max ? [...lines.slice(0, max), ` … (${lines.length - max} líneas más)`] : lines;
  return ['```diff', ...cut, '```'].join('\n');
}
