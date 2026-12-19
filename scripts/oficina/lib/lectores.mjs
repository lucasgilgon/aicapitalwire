/**
 * What readers come to us for, from Google Search Console: the pages that
 * get the clicks and the searches we show up for. Planning reads a short
 * summary of it, so that a follow-up on what readers want, or a better piece
 * for a search we nearly rank for, weighs more than a story nobody looks for.
 *
 * It needs a service account with read access to the property
 * (GSC_SERVICE_ACCOUNT_JSON, a secret) and the property's name (GSC_SITE, a
 * variable). Without them it is off and nothing changes. The summary is kept
 * in the office's memory and refreshed at most once every REFRESCO_HORAS:
 * Search Console data moves by the day, and lags two or three.
 */

import { createSign } from 'node:crypto';

export const REFRESCO_HORAS = 20;
const DIAS = 28;

const b64url = (buf) => Buffer.from(buf).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

/** An access token for the Search Console API from a service account key (JWT bearer grant). */
export async function googleToken(serviceAccountJson, fetchFn = fetch) {
  const sa = JSON.parse(serviceAccountJson);
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(
    JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/webmasters.readonly',
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600,
    }),
  );
  const signature = b64url(createSign('RSA-SHA256').update(`${header}.${claims}`).sign(sa.private_key));
  const res = await fetchFn('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${header}.${claims}.${signature}`,
    }),
  });
  if (!res.ok) throw new Error(`Google OAuth ${res.status}`);
  return (await res.json()).access_token;
}

/** The last 28 days Search Console has, ending three days ago. */
export function ventana(now = new Date()) {
  const end = new Date(now.getTime() - 3 * 864e5);
  const start = new Date(end.getTime() - (DIAS - 1) * 864e5);
  return { startDate: start.toISOString().slice(0, 10), endDate: end.toISOString().slice(0, 10) };
}

/** One Search Analytics query: rows of { keys, clicks, impressions, ctr, position }. */
export async function gscQuery({ token, site, body, fetchFn = fetch }) {
  const res = await fetchFn(`https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(site)}/searchAnalytics/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Search Console ${res.status}`);
  return (await res.json()).rows ?? [];
}

/** "https://aicapitalwire.com/es/x/" -> { slug: "x", edicion: "es" }; the home and section pages have no slug. */
export function deUrl(url) {
  const parts = new URL(url).pathname.split('/').filter(Boolean);
  if (parts[0] === 'es') return { slug: parts[1] ?? '', edicion: 'es', profundo: parts.length > 2 };
  return { slug: parts[0] ?? '', edicion: 'en', profundo: parts.length > 1 };
}

/** The key an article has in a by-page table: its slug, with "es:" in front for the Spanish edition. */
export const claveArticulo = (slug, edicion = 'en') => (edicion === 'es' ? `es:${slug}` : slug);

const r1 = (n) => Math.round(n * 10) / 10;

/**
 * Downloads the summary: the articles readers clicked most and the searches
 * we appeared in most, with our average position in each.
 */
export async function leerLectores({ env = process.env, articles = [], fetchFn = fetch, now = new Date() }) {
  if (!env.GSC_SERVICE_ACCOUNT_JSON || !env.GSC_SITE) return null;
  const token = await googleToken(env.GSC_SERVICE_ACCOUNT_JSON, fetchFn);
  const win = ventana(now);
  const [pages, queries] = await Promise.all([
    gscQuery({ token, site: env.GSC_SITE, fetchFn, body: { ...win, dimensions: ['page'], rowLimit: 250 } }),
    gscQuery({ token, site: env.GSC_SITE, fetchFn, body: { ...win, dimensions: ['query'], rowLimit: 250 } }),
  ]);
  const byKey = new Map(articles.map((a) => [claveArticulo(a.slug, a.edicion), a]));
  const paginas = [];
  for (const row of pages) {
    const { slug, edicion, profundo } = deUrl(row.keys[0]);
    const a = !profundo && byKey.get(claveArticulo(slug, edicion));
    if (!a) continue;
    paginas.push({ slug, edicion, titulo: a.title, clics: row.clicks, impresiones: row.impressions, posicion: r1(row.position) });
  }
  paginas.sort((x, y) => y.clics - x.clics || y.impresiones - x.impresiones);
  const consultas = queries
    .map((row) => ({ q: row.keys[0], clics: row.clicks, impresiones: row.impressions, posicion: r1(row.position) }))
    .sort((x, y) => y.impresiones - x.impresiones);
  return {
    actualizado: now.toISOString(),
    hasta: win.endDate,
    clics: pages.reduce((n, r) => n + r.clicks, 0),
    impresiones: pages.reduce((n, r) => n + r.impressions, 0),
    paginas: paginas.slice(0, 12),
    // Searches where we already show up but on page two or low on page one: the openings.
    huecos: consultas.filter((c) => c.posicion >= 5 && c.posicion <= 20 && c.impresiones >= 10).slice(0, 12),
    consultas: consultas.slice(0, 15),
  };
}

/**
 * Refreshes state.lectores when it is older than REFRESCO_HORAS. Returns a
 * line for the run's notes, or '' when there was nothing to do. A failure
 * keeps the previous summary.
 */
export async function refrescarLectores({ state, env = process.env, articles, fetchFn = fetch, now = new Date() }) {
  if (!env.GSC_SERVICE_ACCOUNT_JSON || !env.GSC_SITE) return '';
  const last = Date.parse(state.lectores?.actualizado ?? '');
  if (Number.isFinite(last) && now.getTime() - last < REFRESCO_HORAS * 3600e3) return '';
  try {
    const l = await leerLectores({ env, articles, fetchFn, now });
    if (l) state.lectores = l;
    return `Lectores: ${l.clics} clics y ${l.impresiones} impresiones en Google en 28 días (a ${l.hasta}).`;
  } catch (err) {
    if (state.lectores) state.lectores.error = err.message.slice(0, 200);
    return `Lectores: Search Console no responde (${err.message.slice(0, 120)}); se usa el resumen anterior.`;
  }
}

const clip = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** The summary as Planning reads it. Empty when there is nothing worth saying. */
export function lectoresParaPlan(l) {
  if (!l || (!l.paginas?.length && !l.consultas?.length)) return '';
  const path = (p) => `${p.edicion === 'es' ? '/es' : ''}/${p.slug}/`;
  return [
    `What readers find us for in Google (last 28 days to ${l.hasta}; clicks, impressions, average position):`,
    l.paginas.length ? `Our most-read articles:\n${l.paginas.slice(0, 8).map((p) => `- ${path(p)} "${clip(p.titulo, 90)}": ${p.clics} clicks, ${p.impresiones} impr., pos ${p.posicion}`).join('\n')}` : '',
    l.huecos?.length ? `Searches where we show up but rank 5–20 (a fuller or fresher piece could win them):\n${l.huecos.slice(0, 8).map((c) => `- "${clip(c.q, 80)}": ${c.impresiones} impr., pos ${c.posicion}`).join('\n')}` : '',
    'Treat this as a signal of demand, not an order: a news story readers are already looking for, or a follow-up to what they read, weighs more; never pick a weaker or older story just because of a search term.',
  ]
    .filter(Boolean)
    .join('\n');
}

/** The board's line. */
export function lectoresLine(state) {
  const l = state.lectores;
  if (!l) return ['**Lectores (Google):** sin datos. Con Search Console conectado, Planificación sabe qué se lee (OFICINA.md).', ''];
  const top = l.paginas?.[0];
  const err = l.error ? ` ⚠️ Última lectura fallida: ${l.error}.` : '';
  return [
    `**Lectores (Google, 28 días a ${l.hasta}):** ${l.clics} clics, ${l.impresiones} impresiones.${top ? ` Lo más leído: «${top.titulo.replace(/\|/g, '/')}» (${top.clics} clics).` : ''}${err}`,
    '',
  ];
}
