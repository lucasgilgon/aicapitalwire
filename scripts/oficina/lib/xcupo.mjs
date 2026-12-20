/**
 * The daily posts' allowance on X: how many of each kind may go out today and
 * whether the month's money still holds them.
 *
 * Threads about articles keep their own count in distribucion.mjs. These posts
 * (the viral one, the data thread, ROIBlaze) count per kind per day in
 * `state.redes.x_diario`, but they draw on the SAME month's money as the
 * threads (`state.redes.x_gasto`): X's bill is one.
 */

import { xCosteHilo } from './redes.mjs';

const redondea = (n) => Math.round(n * 1e4) / 1e4;
const tieneEnlace = (post) => /https?:\/\/\S+/.test(post);

/**
 * The most the month's pace lets the spend reach today when a post carries a
 * link (the only expensive kind: 0,20 $ against 0,015 $). The money grows day by
 * day (what a quiet day does not spend stays available), keeps `reserva_usd`
 * apart for the cheap posts, and `colchon_usd` lets the first days of the month
 * start. Without `ritmo` there is no pace, only the monthly cap.
 */
export function techoDeRitmo(x, now = new Date()) {
  const tope = x.max_usd_al_mes ?? 10;
  const r = x.ritmo;
  if (!r?.activo) return tope;
  const diasDelMes = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate();
  const paraEnlaces = tope - r.reserva_usd;
  return Math.max(0, Math.min(paraEnlaces, paraEnlaces * (now.getUTCDate() / diasDelMes) + r.colchon_usd));
}

/** Why these posts would go ahead of the month's pace, or null. Posts without a link are never held back by it. */
export function ritmoExcedido({ gastado, posts, x, now = new Date() }) {
  if (!x.ritmo?.activo || !posts.some(tieneEnlace)) return null;
  const coste = xCosteHilo(posts, x);
  const techo = techoDeRitmo(x, now);
  if (gastado + coste <= techo + 1e-9) return null;
  return `al ritmo del mes hoy caben ${techo.toFixed(2)} $ en posts con enlace (van ${gastado.toFixed(2)} $, esto costaría ${coste.toFixed(2)} $)`;
}

/**
 * @param {object} o
 * @param {object} o.state
 * @param {object} o.config
 * @param {'viral'|'tema'|'roiblaze'} o.tipo
 * @param {Date} [o.now]
 */
export function cupoX({ state, config, tipo, now = new Date() }) {
  const x = config.distribucion.redes.x;
  const alDia = x.diario?.[tipo]?.al_dia ?? 0;
  const hoy = now.toISOString().slice(0, 10);
  const mes = now.toISOString().slice(0, 7);
  state.redes ??= {};
  state.redes.x_diario = { [hoy]: { ...(state.redes.x_diario?.[hoy] ?? {}) } }; // only today's counts are kept
  const hechos = () => state.redes.x_diario[hoy][tipo] ?? 0;
  const ultimo = state.redes.x_ultimo?.[tipo] ?? null;
  const gastado = state.redes.x_gasto?.[mes] ?? 0;
  return {
    hoy,
    alDia,
    get hechos() {
      return hechos();
    },
    /** Today's allowance of this kind is spent. */
    get lleno() {
      return hechos() >= alDia;
    },
    /** The last post of this kind went out less than `horas` ago (two clocks firing together must not post twice). */
    muyPronto(horas) {
      return Boolean(ultimo) && now.getTime() - Date.parse(ultimo) < horas * 36e5;
    },
    gastado,
    topeUsd: x.max_usd_al_mes ?? 10,
    /** Whether the month's money covers these posts: { ok, coste, motivo }. */
    admite(posts, imagenes = 0) {
      const coste = xCosteHilo(posts, x, imagenes);
      const tope = x.max_usd_al_mes ?? 10;
      if (gastado + coste > tope + 1e-9) {
        return { ok: false, coste, motivo: `tope de ${tope} $ al mes (van ${gastado.toFixed(2)} $, esto costaría ${coste.toFixed(2)} $)` };
      }
      const ritmo = ritmoExcedido({ gastado, posts, x, now });
      if (ritmo) return { ok: false, coste, motivo: ritmo };
      return { ok: true, coste };
    },
    /** Counted before posting: a post that dies halfway still cost money. */
    empezar() {
      state.redes.x_diario[hoy][tipo] = hechos() + 1;
      state.redes.x_ultimo = { ...state.redes.x_ultimo, [tipo]: now.toISOString() };
    },
    /** Nothing went out after all: the post is still owed today. */
    cancelar() {
      state.redes.x_diario[hoy][tipo] = Math.max(0, hechos() - 1);
      state.redes.x_ultimo = { ...state.redes.x_ultimo, [tipo]: ultimo };
    },
    cobrar(usd) {
      state.redes.x_gasto = { [mes]: redondea(gastado + usd) }; // only this month's count is kept
    },
  };
}
