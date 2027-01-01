/**
 * The stories the office is carrying, each with one main state, the next
 * action and what every phase did — what the board and the Editorial room
 * show. And the Editor de guardia: failures, pending sources, retries, spend
 * and pull requests, reduced to the decisions Lucas has to take and why.
 *
 * Contract (state.historias[], newest last; read by roiblaze-leads):
 *   { id, titulo, edicion, tipo, encargo, estado, siguiente, motivo,
 *     fases: { <fase>: { estado, t, nota, usd? } }, pr?, url?, slug?,
 *     huella?, ejecucion?, t }
 * estado ∈ ESTADOS. fase ∈ FASES. A phase's estado ∈ ok | pendiente |
 * bloqueado | error | omitido | en_curso. Old boards without `historias`
 * still read: everything here is optional to the reader.
 */

export const FASES = [
  'radar',
  'planificacion',
  'mesa',
  'seguimiento',
  'investigacion',
  'documental',
  'impacto',
  'capex',
  'cadena',
  'redaccion',
  'contraste',
  'verificacion',
  'visual',
  'tracker',
  'seo',
  'publicacion',
];

export const ESTADOS = {
  pendiente_evidencia: 'Falta la fuente primaria',
  en_curso: 'En curso',
  bloqueada: 'Bloqueada',
  lista: 'PR listo para revisar',
  publicada: 'Publicada',
  en_seco: 'Prueba en seco',
  seguimiento: 'Seguimiento con fecha',
  descartada: 'Descartada',
  error: 'Fallo recuperable',
};

const MAX_HISTORIAS = 15;

/** The story for a candidate key, created on first use. */
export function historia(state, { id, titulo = '', edicion = 'en', tipo = '', encargo = '', ejecucion = '' }, now = new Date()) {
  state.historias ??= [];
  let h = state.historias.find((x) => x.id === id);
  if (!h) {
    h = { id, titulo, edicion, tipo, encargo, estado: 'en_curso', siguiente: '', motivo: '', fases: {}, t: now.toISOString() };
    state.historias.push(h);
    state.historias = state.historias.slice(-MAX_HISTORIAS);
  }
  Object.assign(h, Object.fromEntries(Object.entries({ titulo, edicion, tipo, encargo, ejecucion }).filter(([, v]) => v)));
  return h;
}

/** Records what one phase did. Recording the same phase again replaces it: a retry never doubles an entry. */
export function fase(h, nombre, { estado = 'ok', nota = '', usd, now = new Date() } = {}) {
  if (!h) return null;
  h.fases[nombre] = { estado, t: now.toISOString(), nota: String(nota).slice(0, 200), ...(usd ? { usd: Math.round(usd * 1000) / 1000 } : {}) };
  h.t = now.toISOString();
  return h.fases[nombre];
}

/**
 * Brings the stories that were waiting for Lucas up to date with what he did.
 * One whose article is now in the repo was published (merging is publishing);
 * one with nothing of it left waiting (no open PR or issue) was closed unpublished.
 * `publicado(slug, edicion)` says whether the article is on main; `url` gives its address.
 */
export function sincronizarHistorias(state, { pendientes = null, publicado = () => false, url = () => '', movida = () => null } = {}) {
  for (const h of state.historias ?? []) {
    // An article that changed address (content/redirecciones.json): the story follows it.
    const nuevo = h.slug && movida(h.slug, h.edicion);
    if (nuevo) {
      h.slug = nuevo;
      if (h.articulo) h.articulo = url(nuevo, h.edicion);
    }
    // Only what reached Lucas (a dry run ends as en_seco), even if the same story was tried dry before.
    if (!['lista', 'bloqueada'].includes(h.estado) || !h.slug) continue;
    if (publicado(h.slug, h.edicion)) {
      // Published is real, whatever an earlier dry run of the same story marked.
      delete h.seco;
      estadoHistoria(h, 'publicada', { siguiente: '', motivo: '', articulo: url(h.slug, h.edicion) });
      continue;
    }
    if (!Array.isArray(pendientes)) continue;
    // Its PR (branch oficina/<slug>), the issue GitHub left instead (its link names the branch), or the number on record.
    const espera = pendientes.some((p) => p.number === h.pr || p.head?.ref === `oficina/${h.slug}` || String(p.body ?? '').includes(h.slug));
    if (!espera) estadoHistoria(h, 'descartada', { siguiente: '', motivo: 'Cerraste su PR sin publicarlo.' });
  }
}

/** Sets the story's main state with its next action and the exact reason. */
export function estadoHistoria(h, estado, { siguiente = '', motivo = '', ...extra } = {}) {
  if (!h) return null;
  if (!ESTADOS[estado]) throw new Error(`estado de historia desconocido: ${estado}`);
  Object.assign(h, { estado, siguiente: String(siguiente).slice(0, 200), motivo: String(motivo).slice(0, 300) }, extra);
  return h;
}

// --- Editor de guardia ------------------------------------------------------------

/**
 * What needs Lucas, most urgent first. Each entry: { tipo, que, porque, enlace }
 * (state.guardia, read by roiblaze-leads), tipo ∈ saldo | bloqueada | revisar | redes |
 * fallo | fuente | seguimiento | gasto; a reader should show an unknown tipo
 * as a plain item. Built from the state alone (stories, sources, social posts
 * waiting, changed sources, follow-ups due, spend) and the open PRs.
 */
export const TIPOS_GUARDIA = ['saldo', 'bloqueada', 'revisar', 'redes', 'fallo', 'fuente', 'seguimiento', 'gasto'];
export function guardia(state, { pendientes = [], spent = 0, cap = 0, now = new Date() } = {}) {
  const out = [];
  if (state.sin_saldo) {
    out.push({
      tipo: 'saldo',
      que: 'Recargar el saldo de la API de Claude',
      porque: `La cuenta de Anthropic está sin saldo desde el ${state.sin_saldo.desde.slice(0, 10)}: no se escribe nada hasta que la recargues (Settings → Billing). Este aviso se quita solo en cuanto Claude vuelva a responder.`,
      enlace: 'https://platform.claude.com/settings/billing',
    });
  }
  for (const p of pendientes ?? []) {
    const blocked = (p.labels ?? []).some((l) => (l.name ?? l) === 'oficina:bloqueado');
    const dias = p.created_at ? Math.floor((now - new Date(p.created_at)) / 864e5) : 0;
    const espera = dias > 0 ? ` Lleva ${dias} ${dias === 1 ? 'día' : 'días'} esperando.` : '';
    // A ready article GitHub would not let the office open as a PR: it waits as an issue (no `head`).
    if (!p.head) {
      out.push({
        tipo: blocked ? 'bloqueada' : 'revisar',
        que: `Abrir el PR de «${String(p.title ?? '').replace(/^Artículo listo: /, '').slice(0, 120)}» (#${p.number})`,
        porque: `GitHub no deja a la oficina abrir pull requests: abre la incidencia y pulsa su enlace (un clic). Para que no vuelva a pasar: Settings → Actions → General → «Allow GitHub Actions to create and approve pull requests».${espera}`,
        enlace: p.html_url,
      });
      continue;
    }
    out.push({
      tipo: blocked ? 'bloqueada' : 'revisar',
      que: blocked ? `Mirar #${p.number}: llegó bloqueado` : `Revisar y fusionar o cerrar #${p.number}`,
      porque: (blocked ? 'El motivo está arriba del PR: no se publica tal cual.' : 'Verificación aprobó esta versión exacta y la web compila; publicar es fusionar.') + espera,
      enlace: p.html_url,
    });
  }
  for (const r of (state.redes?.esperando ?? []).slice(-5)) {
    out.push({ tipo: 'redes', que: `Enviar a redes «${r.titulo}» (#${r.numero})`, porque: 'Bluesky, Telegram y X no salen hasta que pones la etiqueta oficina:enviar en el issue; antes puedes retocar los textos.', enlace: r.url ?? '' });
  }
  const hace14 = new Date(now.getTime() - 14 * 864e5).toISOString();
  for (const r of (state.revisiones ?? []).filter((x) => x.t >= hace14).slice(-3)) {
    out.push({ tipo: 'fuente', que: `Fuente cambiada en «${r.titulo}» (#${r.numero})`, porque: 'El documento ya no dice lo mismo: decide si es corrección, actualización o nada.', enlace: r.url ?? '' });
  }
  for (const v of (state.mantenimiento?.seguimientos_vencidos ?? []).slice(0, 3)) {
    out.push({ tipo: 'seguimiento', que: `Toca volver a «${v.tema}»`, porque: `Dijimos que el próximo dato era: ${v.proximo_dato}${v.fecha ? ` (${v.fecha})` : ''}. La planificación lo tiene en cuenta; puedes encargarlo tú.`, enlace: '' });
  }
  for (const h of (state.historias ?? []).filter((x) => x.estado === 'error' && !x.seco)) {
    out.push({ tipo: 'fallo', que: `«${h.titulo}»: ${h.siguiente || 'relanzar la tirada'}`, porque: h.motivo, enlace: h.ejecucion ?? '' });
  }
  for (const p of (state.pendientes_evidencia ?? []).slice(-5)) {
    out.push({ tipo: 'fuente', que: `«${p.titulo}» espera su fuente primaria`, porque: p.falta, enlace: '' });
  }
  const broken = Object.entries(state.salud ?? {}).filter(([, v]) => v.ok === false || v.estado === 'fallo');
  if (broken.length) {
    out.push({ tipo: 'fuente', que: `Fuentes que fallan: ${broken.map(([k]) => k).join(', ')}`, porque: broken.map(([k, v]) => `${k}: ${v.nota ?? ''}`).join(' · ').slice(0, 300), enlace: '' });
  }
  if (cap > 0 && spent >= cap * 0.85) {
    out.push({ tipo: 'gasto', que: `Gasto del mes: ${spent.toFixed(2)} $ de ${cap} $`, porque: spent >= cap ? 'Tope alcanzado: la oficina no escribe hasta el mes que viene salvo que lo subas.' : 'Queda poco: la oficina espaciará los artículos.', enlace: '' });
  }
  const orden = { saldo: -1, bloqueada: 0, revisar: 1, redes: 2, fallo: 3, fuente: 4, seguimiento: 5, gasto: 6 };
  return out.sort((a, b) => orden[a.tipo] - orden[b.tipo]).slice(0, 12);
}
