/**
 * The office's memory between runs: what it has spent this month, what it has
 * already looked at, and a log of what each department did.
 *
 * It lives in one pinned GitHub issue rather than in the repository. A file
 * committed to `main` would redeploy the site on every run; an issue costs
 * nothing, shows up in the GitHub app, and doubles as the dashboard — the
 * body is the human-readable board, with the machine state underneath in an
 * HTML comment, base64-encoded so no title in the log can close the comment.
 *
 * Every workflow of the office shares one concurrency group, so two runs never
 * read and write this at the same time.
 *
 * Locally (no GITHUB_TOKEN) the same state goes to `oficina/.estado-local.json`.
 */

import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ROOT } from './config.mjs';

export const STATE_LABEL = 'oficina-estado';
const LOCAL_PATH = join(ROOT, 'oficina/.estado-local.json');
const MARK = /<!-- oficina:estado:v1 ([A-Za-z0-9+/=]+) -->/;
const MAX_EVENTS = 250;
const MAX_SEEN = 900;

export function emptyState() {
  return { v: 1, gasto: {}, eventos: [], vistos: {} };
}

export const monthKey = (date = new Date()) => date.toISOString().slice(0, 7);

export function encodeState(state) {
  return `<!-- oficina:estado:v1 ${Buffer.from(JSON.stringify(state), 'utf8').toString('base64')} -->`;
}

export function decodeState(body) {
  const m = MARK.exec(body ?? '');
  if (!m) return null;
  const state = JSON.parse(Buffer.from(m[1], 'base64').toString('utf8'));
  if (state?.v !== 1) throw new Error('El estado de la oficina tiene una versión que este código no conoce');
  return { ...emptyState(), ...state };
}

/**
 * The most the encoded memory may take in the issue body. GitHub refuses a
 * body over 65,536 characters, and the board drawn above the memory needs
 * its share.
 */
export const MAX_STATE_CHARS = 48000;

/**
 * Keeps the log, the seen-list and the stories bounded so the issue body never
 * hits GitHub's limit: first by count, then by size, dropping the oldest
 * entries of whichever takes the most room (down to a floor for each).
 */
export function trim(state, maxChars = MAX_STATE_CHARS) {
  state.eventos = state.eventos.slice(-MAX_EVENTS);
  let seen = Object.entries(state.vistos).sort((a, b) => a[1].localeCompare(b[1])).slice(-MAX_SEEN);
  state.vistos = Object.fromEntries(seen);
  const floors = { eventos: 10, vistos: 50, historias: 5 };
  for (;;) {
    if (encodeState(state).length <= maxChars) break;
    const sizes = {
      eventos: state.eventos.length > floors.eventos ? JSON.stringify(state.eventos).length : -1,
      vistos: seen.length > floors.vistos ? JSON.stringify(state.vistos).length : -1,
      historias: (state.historias?.length ?? 0) > floors.historias ? JSON.stringify(state.historias).length : -1,
    };
    const [biggest, bytes] = Object.entries(sizes).sort((a, b) => b[1] - a[1])[0];
    if (bytes < 0) break;
    if (biggest === 'eventos') state.eventos = state.eventos.slice(Math.ceil(state.eventos.length / 10));
    else if (biggest === 'vistos') {
      seen = seen.slice(Math.ceil(seen.length / 10));
      state.vistos = Object.fromEntries(seen);
    } else state.historias = state.historias.slice(1);
  }
  return state;
}

export function record(state, event) {
  const entry = { t: new Date().toISOString(), ...event };
  state.eventos.push(entry);
  return entry;
}

export function markSeen(state, keys) {
  const now = new Date().toISOString();
  for (const k of keys) if (k) state.vistos[k] = now;
}

export const wasSeen = (state, key) => Boolean(state.vistos[key]);

/**
 * Adds a charge to the month. `usd` is the total; `estimado` is the part of it
 * that the provider did not report and was estimated (read by roiblaze-leads).
 * `sinSaldo` marks a call rejected for lack of credit: no charge, but
 * `state.sin_saldo` remembers since when, until Claude answers again.
 */
export function addSpend(state, usd, date = new Date(), { estimado = false, sinSaldo = false } = {}) {
  if (sinSaldo) {
    state.sin_saldo ??= { desde: date.toISOString() };
    return;
  }
  if (!estimado) delete state.sin_saldo;
  const k = monthKey(date);
  const month = (state.gasto[k] ??= { usd: 0, llamadas: 0 });
  month.usd = Math.round((month.usd + usd) * 10000) / 10000;
  month.llamadas += 1;
  if (estimado) month.estimado = Math.round(((month.estimado ?? 0) + usd) * 10000) / 10000;
}

export const spentThisMonth = (state, date = new Date()) => state.gasto[monthKey(date)]?.usd ?? 0;

/**
 * Opens the state store. Returns `{ state, save(dashboardMarkdown) }`.
 *
 * If the issue exists but its state block cannot be read, this throws rather
 * than starting from empty: an empty state would forget this month's spend,
 * and the spending cap must fail closed.
 */
export async function openState(gh, { title = 'Oficina editorial — tablero', assignee } = {}) {
  if (!gh) {
    let state = emptyState();
    try {
      state = { ...emptyState(), ...JSON.parse(await readFile(LOCAL_PATH, 'utf8')) };
    } catch {
      // First local run.
    }
    return {
      state,
      issue: null,
      async save() {
        await writeFile(LOCAL_PATH, JSON.stringify(trim(state), null, 2), 'utf8');
      },
    };
  }

  await gh.ensureLabel(STATE_LABEL, '14181f', 'Tablero y memoria de la oficina editorial. No lo cierres.');
  const found = await gh.issuesWithLabel(STATE_LABEL);
  let issue = found.sort((a, b) => a.number - b.number)[0] ?? null;
  let state = emptyState();

  if (issue) {
    const decoded = decodeState(issue.body);
    if (!decoded) {
      throw new Error(
        `El tablero (#${issue.number}) no tiene el bloque de estado. Si lo has editado a mano, ` +
          'deshaz el cambio desde el historial del issue: sin él la oficina no sabe lo que lleva gastado.',
      );
    }
    state = decoded;
  }

  return {
    state,
    get issue() {
      return issue;
    },
    async save(dashboard = '') {
      const body = `${dashboard.trim()}\n\n${encodeState(trim(state))}\n`;
      if (issue) {
        issue = await gh.updateIssue(issue.number, { body });
      } else {
        const fields = { title, body, labels: [STATE_LABEL] };
        try {
          issue = await gh.createIssue({ ...fields, assignees: assignee ? [assignee] : [] });
        } catch (err) {
          // A reviewer who cannot be assigned must not stop the office.
          if (err.status !== 422 || !assignee) throw err;
          issue = await gh.createIssue(fields);
        }
      }
      return issue;
    },
  };
}
