/**
 * El reloj de la oficina (Worker «acw-reloj» de Cloudflare).
 *
 * GitHub se salta muchas tareas programadas, o las lanza con horas de
 * retraso, cuando va cargado. Este Worker usa los cron de Cloudflare, que sí
 * son puntuales, y a cada hora de la agenda le pide a GitHub que lance la
 * orden correspondiente (workflow_dispatch). Las horas de GitHub siguen en
 * los workflows como respaldo: cada orden lanzada por un reloj comprueba
 * antes si ya se hizo (programada=true), así que dos relojes nunca hacen el
 * trabajo dos veces.
 *
 * Necesita un único secreto, GH_TOKEN: una clave de GitHub de grano fino con
 * acceso solo a este repositorio y permiso «Actions: Read and write». Nunca
 * se escribe en registros ni en respuestas. Pasos en OFICINA.md.
 */

export const REPO = 'lucasgilgon/aicapitalwire';
const API = 'https://api.github.com';
const UA = 'acw-reloj';

const PROGRAMADA = { programada: 'true' };
const REAL = { seco: 'false', ...PROGRAMADA };
const pad = (n) => String(n).padStart(2, '0');

/**
 * La agenda, en hora UTC (la de los cron de GitHub). `dias` usa 0 = domingo;
 * sin `dias`, todos los días. Cada `inputs` debe existir en su workflow, o
 * GitHub rechaza la orden (lo vigila test/oficina/reloj.test.mjs).
 */
export const AGENDA = [
  // La tirada diaria; 09:47 y 14:13 solo trabajan si la de las 06:17 falló.
  { nombre: 'Redacción', flujo: 'oficina-redaccion.yml', horas: ['06:17', '09:47', '14:13'], inputs: REAL },
  // El vigía de última hora, cada hora de 05 a 22 UTC (06 a 23 en Madrid en invierno).
  {
    nombre: 'Vigía',
    flujo: 'oficina-vigia.yml',
    horas: Array.from({ length: 18 }, (_, i) => `${pad(5 + i)}:41`),
    inputs: REAL,
  },
  // Lo que sale en X además del hilo de cada artículo. Cada orden cuenta lo ya publicado hoy, así que repetirla no duplica nada.
  { nombre: 'X · ROIBlaze (mañana)', flujo: 'oficina-xdiario.yml', horas: ['07:17'], inputs: { tipo: 'roiblaze' } },
  { nombre: 'X · hilo de datos', flujo: 'oficina-xdiario.yml', horas: ['13:41'], inputs: { tipo: 'tema' } },
  { nombre: 'X · post viral', flujo: 'oficina-xdiario.yml', horas: ['15:23'], inputs: { tipo: 'viral' } },
  { nombre: 'X · ROIBlaze (tarde)', flujo: 'oficina-xdiario.yml', horas: ['17:41'], inputs: { tipo: 'roiblaze' } },
  // Domingo: datos movidos y enlaces rotos.
  { nombre: 'Mantenimiento', flujo: 'oficina-mantenimiento.yml', dias: [0], horas: ['07:23'], inputs: REAL },
  // Lunes: el informe semanal en el tablero.
  { nombre: 'Dirección', flujo: 'oficina-direccion.yml', dias: [1], horas: ['08:23'], inputs: PROGRAMADA },
  // De lunes a viernes, después de que FRED publique el día.
  { nombre: 'Trackers', flujo: 'update-trackers.yml', dias: [1, 2, 3, 4, 5], horas: ['23:30'], inputs: {} },
];

/** Los minutos en los que el cron de Cloudflare despierta al Worker (wrangler.jsonc). */
export const CRON = `${[...new Set(AGENDA.flatMap((a) => a.horas.map((h) => Number(h.slice(3)))))]
  .sort((a, b) => a - b)
  .join(',')} * * * *`;

/** Las órdenes que tocan en el minuto `t` (UTC). */
export function tocaAhora(t) {
  const hora = `${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}`;
  return AGENDA.filter((a) => a.horas.includes(hora) && (!a.dias || a.dias.includes(t.getUTCDay())));
}

/** Las próximas `n` órdenes desde `desde`, mirando hasta dos días por delante. */
export function proximas(desde, n = 6) {
  const out = [];
  const t = new Date(Math.floor(desde.getTime() / 60e3) * 60e3);
  for (let i = 1; i <= 2 * 24 * 60 && out.length < n; i++) {
    const m = new Date(t.getTime() + i * 60e3);
    for (const a of tocaAhora(m)) out.push({ t: m, nombre: a.nombre });
  }
  return out.slice(0, n);
}

const cabeceras = (token) => ({
  Authorization: `Bearer ${token}`,
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
  'User-Agent': UA,
});

const espera = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Pide a GitHub que lance una orden. Reintenta dos veces si GitHub falla
 * (5xx o red); un 401/403/404/422 es un problema de la clave o del workflow
 * y no se arregla reintentando.
 */
export async function lanzar(orden, env, { fetchImpl = fetch, pausa = espera } = {}) {
  if (!env.GH_TOKEN) return { nombre: orden.nombre, ok: false, detalle: 'falta GH_TOKEN' };
  const url = `${API}/repos/${REPO}/actions/workflows/${orden.flujo}/dispatches`;
  const body = JSON.stringify({ ref: 'main', inputs: orden.inputs ?? {} });
  let ultimo = '';
  for (let intento = 0; intento < 3; intento++) {
    if (intento) await pausa(intento * 2000);
    try {
      const r = await fetchImpl(url, { method: 'POST', headers: cabeceras(env.GH_TOKEN), body });
      if (r.status === 204 || r.ok) return { nombre: orden.nombre, ok: true, status: r.status, caduca: caducidad(r) };
      const texto = (await r.text().catch(() => '')).slice(0, 200);
      ultimo = `GitHub ${r.status}${texto ? `: ${texto}` : ''}`;
      if (r.status < 500 && r.status !== 429) break;
    } catch (err) {
      ultimo = `red: ${err?.message ?? err}`;
    }
  }
  return { nombre: orden.nombre, ok: false, detalle: ultimo };
}

/** GitHub avisa de cuándo caduca una clave con caducidad en cada respuesta. */
function caducidad(r) {
  return r.headers?.get?.('github-authentication-token-expiration') || null;
}

/** Lo que hace el cron: lanza las órdenes de ese minuto y deja constancia en el registro. */
export async function alSonar(t, env, opts) {
  const ordenes = tocaAhora(t);
  const hechos = await Promise.all(ordenes.map((o) => lanzar(o, env, opts)));
  for (const h of hechos) {
    const linea = `${t.toISOString().slice(0, 16)}Z ${h.nombre}: ${h.ok ? 'lanzada' : `NO lanzada (${h.detalle})`}`;
    (h.ok ? console.log : console.error)(linea);
  }
  return hechos;
}

const HORA_MADRID = new Intl.DateTimeFormat('es-ES', {
  timeZone: 'Europe/Madrid',
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

/** La página de estado: solo dice si la clave está puesta y qué viene; nunca la clave. */
export function estado(env, now = new Date()) {
  const lineas = [
    'Reloj de la oficina · AI Capital Wire',
    '',
    env.GH_TOKEN
      ? 'Clave de GitHub: puesta.'
      : 'Clave de GitHub: FALTA. Cloudflare → Workers y Pages → acw-reloj → Ajustes → Variables y secretos → secreto GH_TOKEN.',
    '',
    'Próximas órdenes (hora de Madrid):',
    ...proximas(now).map((p) => `  ${HORA_MADRID.format(p.t)} · ${p.nombre}`),
    '',
    'Comprobar que GitHub acepta la clave: /comprobar',
  ];
  return lineas.join('\n');
}

const FLUJOS = [...new Set(AGENDA.map((a) => a.flujo))];
/**
 * The page is public, so a flood of visits must not spend the key's GitHub
 * allowance (5000 calls an hour) and leave the clock unable to launch: each
 * copy of the Worker asks GitHub at most once every ten minutes. Changing the
 * key starts new copies, so a fresh check is always one visit away.
 */
export const COMPROBAR_CADA_MS = 10 * 60e3;
let cache = null;

/** A branch that never exists: a dispatch to it cannot start anything. */
export const RAMA_DE_PRUEBA = 'acw-reloj-comprobacion-no-existe';

/**
 * Whether the key may launch orders, without launching one: it asks for a
 * dispatch on a branch that does not exist. With the permission GitHub
 * answers 422 (no such branch); without it, 403 or 404.
 */
export async function puedeLanzar(env, fetchImpl = fetch) {
  const r = await fetchImpl(`${API}/repos/${REPO}/actions/workflows/${AGENDA[0].flujo}/dispatches`, {
    method: 'POST',
    headers: cabeceras(env.GH_TOKEN),
    body: JSON.stringify({ ref: RAMA_DE_PRUEBA }),
  });
  if (r.status === 422) return { si: true };
  if (r.status === 204) return { si: true, aviso: 'GitHub aceptó una rama que no existe: no debería pasar.' };
  return { si: false, status: r.status };
}

/** Pregunta a GitHub si la clave ve los workflows de la agenda. Como mucho una vez cada diez minutos. */
export async function comprobar(env, { fetchImpl = fetch, now = Date.now() } = {}) {
  if (cache && now - cache.t < COMPROBAR_CADA_MS) return cache.texto;
  let texto;
  if (!env.GH_TOKEN) {
    texto = 'Falta la clave GH_TOKEN: no puedo lanzar nada.';
  } else {
    try {
      const r = await fetchImpl(`${API}/repos/${REPO}/actions/workflows?per_page=100`, { headers: cabeceras(env.GH_TOKEN) });
      if (!r.ok) {
        texto =
          r.status === 401
            ? 'GitHub rechaza la clave (caducada o mal copiada): crea otra y vuelve a ponerla en GH_TOKEN.'
            : `GitHub responde ${r.status}: la clave no ve las Actions del repositorio. Revisa que tenga acceso a aicapitalwire y el permiso «Actions: Read and write».`;
      } else {
        const { workflows = [] } = await r.json();
        const activos = new Set(workflows.filter((w) => w.state === 'active').map((w) => w.path.split('/').pop()));
        const faltan = FLUJOS.filter((f) => !activos.has(f));
        const caduca = caducidad(r);
        const lanzar = await puedeLanzar(env, fetchImpl).catch((err) => ({ si: false, status: err?.message ?? 'red' }));
        texto = [
          faltan.length
            ? `La clave funciona, pero no veo activos: ${faltan.join(', ')}.`
            : `La clave funciona: veo las ${FLUJOS.length} órdenes de la agenda activas.`,
          lanzar.si
            ? `Puede lanzar órdenes: comprobado sin lanzar ninguna.${lanzar.aviso ? ` ${lanzar.aviso}` : ''}`
            : `NO puede lanzar órdenes (GitHub ${lanzar.status}): dale a la clave el permiso «Actions: Read and write».`,
          caduca ? `Caduca: ${caduca}. Antes de esa fecha, crea otra y cámbiala en GH_TOKEN.` : 'No caduca.',
        ]
          .filter(Boolean)
          .join('\n');
      }
    } catch (err) {
      texto = `No pude hablar con GitHub: ${err?.message ?? err}`;
    }
  }
  cache = { t: now, texto };
  return texto;
}

const reloj = {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(alSonar(new Date(event.scheduledTime), env));
  },
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    const texto = pathname === '/comprobar' ? await comprobar(env) : pathname === '/' ? estado(env) : null;
    if (texto === null) return new Response('No existe.\n', { status: 404 });
    return new Response(`${texto}\n`, {
      headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' },
    });
  },
};

export default reloj;
