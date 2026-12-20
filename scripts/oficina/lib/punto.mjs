/**
 * Recovery points. When a run fails after the expensive phases, the next run
 * resumes from what was already paid for instead of starting the pipeline
 * again: from the fact sheet (Redacción onwards) or from the approved draft
 * (SEO, build and pull request onwards).
 *
 * The point is a hidden comment on the board issue, so it never touches the
 * repository (a commit to main would redeploy the site) and never crowds the
 * board's own memory. One point at a time; a resumed run counts what the
 * failed one spent against the same per-article cap, and a point is tried at
 * most twice.
 *
 * Contract: { v: 1, clave, edicion, titulo, siguiente: 'redaccion' | 'seo',
 *   t, intentos, gastado, plan, ficha, urls, grafico, mesa, borrador?,
 *   verificacion?, rondas?, aprobacion? }
 */

export const MARCA = '<!-- oficina-punto -->';
/** Who writes points: the Actions bot. On a public repository anyone may comment on the board. */
export const AUTOR_DE_PUNTOS = 'github-actions[bot]';
export const HORAS_VIGENCIA = 36;
export const MAX_INTENTOS = 2;
const MAX_CHARS = 60000;

export function codificarPunto(punto) {
  const b64 = Buffer.from(JSON.stringify(punto), 'utf8').toString('base64');
  return [
    MARCA,
    `_Punto de recuperación de la tirada: «${String(punto.titulo ?? punto.clave).replace(/[_*`]/g, '')}», se retoma en ${punto.siguiente}. La oficina lo borra cuando acaba; no lo edites._`,
    '',
    `<!-- punto:${b64} -->`,
  ].join('\n');
}

export function decodificarPunto(body) {
  const m = /<!-- punto:([A-Za-z0-9+/=]+) -->/.exec(body ?? '');
  if (!m) return null;
  try {
    return JSON.parse(Buffer.from(m[1], 'base64').toString('utf8'));
  } catch {
    return null;
  }
}

/** Whether a point can still be resumed: recent, not tried too often, of a phase we know. */
export function puntoVigente(punto, now = new Date()) {
  if (!punto || punto.v !== 1 || !['redaccion', 'seo'].includes(punto.siguiente)) return false;
  if ((punto.intentos ?? 0) >= MAX_INTENTOS) return false;
  return now - new Date(punto.t) <= HORAS_VIGENCIA * 3600e3;
}

/**
 * Only a comment the office itself wrote is a point. Anyone can comment on a
 * public issue, and a point carries the draft a resumed run turns into a pull
 * request: a stranger's comment with the marker must never be read as one.
 */
export const esDeLaOficina = (c) => c?.user?.login === AUTOR_DE_PUNTOS && c.user.type === 'Bot';

/** The store for points on one issue. Without GitHub (local runs) it keeps nothing. */
export function puntos(gh, issueNumber) {
  const off = !gh || !issueNumber;
  async function find() {
    if (off) return null;
    const comments = await gh.issueComments(issueNumber);
    return comments.find((c) => esDeLaOficina(c) && (c.body ?? '').startsWith(MARCA)) ?? null;
  }
  return {
    async leer() {
      const c = await find();
      return c ? decodificarPunto(c.body) : null;
    },
    /** Saves (replacing) the point. Returns false when it is too big for a comment or there is nowhere to keep it. */
    async guardar(punto) {
      if (off) return false;
      const body = codificarPunto(punto);
      if (body.length > MAX_CHARS) return false;
      const c = await find();
      if (c) await gh.updateComment(c.id, body);
      else await gh.comment(issueNumber, body);
      return true;
    },
    async borrar() {
      const c = await find();
      if (c) await gh.deleteComment(c.id);
    },
  };
}
