/**
 * Two clocks start the office: GitHub's schedule and the Cloudflare reloj
 * (reloj/worker.mjs), because GitHub drops many scheduled runs. Both may fire
 * for the same slot, so a scheduled run first checks whether the work is
 * already done; a run started by hand always works.
 */

/** Started by a clock (OFICINA_PROGRAMADA=true), not by hand. */
export const esProgramada = (env = process.env) => env.OFICINA_PROGRAMADA === 'true';

/** Whether `t` (an ISO time of the last real run) is less than `minutos` ago. */
export function reciente(t, minutos, now = new Date()) {
  const ms = Date.parse(t ?? '');
  return Number.isFinite(ms) && now.getTime() - ms >= 0 && now.getTime() - ms < minutos * 60e3;
}

/** How long each scheduled department waits before it works again. */
export const VENTANAS = { vigia: 40, mantenimiento: 20 * 60, direccion: 20 * 60 };
