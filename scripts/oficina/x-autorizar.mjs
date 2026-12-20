#!/usr/bin/env node
/**
 * Authorizes the X account that will publish, once, from the editor's own
 * computer: OAuth 2.0 authorization code with PKCE, as a confidential client.
 *
 * X no longer issues OAuth 1.0a keys to apps created after 1 December 2026, so
 * posting needs a user access token. This script walks through the one-off
 * consent and keeps the result in a file only its owner can read:
 *
 *   ~/.aicapitalwire/x-tokens.json   (mode 600, outside the repository)
 *
 * X gives the authorization code only 30 seconds of life
 * (https://docs.x.com/fundamentals/authentication/oauth-2-0/authorization-code),
 * too little to copy and paste by hand. So by default the script listens on
 * http://127.0.0.1:8976/callback (a loopback address X accepts for local use),
 * receives the code itself and trades it at once. That address has to be one of
 * the app's Callback URLs in the X console. With another X_REDIRECT_URI it falls
 * back to asking for the address to be pasted, which has to be done in time.
 *
 * It needs Node 18+ and nothing else; it imports nothing from the repository so
 * it can be downloaded on its own. The Client ID and Client Secret come from
 * the X console (the app's «Keys & Tokens» tab) and are typed here or taken from
 * X_CLIENT_ID / X_CLIENT_SECRET; the secret is never echoed or printed.
 *
 * The refresh token it stores is rotated by X every time it is used (see
 * https://docs.x.com/x-ads-api/mcp), so whatever posts later must save the new
 * one it gets back. The office does: it keeps the live one encrypted in its
 * board, and uses the one in the GitHub secret X_REFRESH_TOKEN only as the
 * seed. Two shortcuts put what the secrets need on the macOS clipboard without
 * showing it on screen:
 *
 *   node x-autorizar.mjs --copiar-token   the refresh token, for X_REFRESH_TOKEN
 *   node x-autorizar.mjs --copiar-clave   a new random key, for X_CLAVE_ESTADO
 */

import { execFile, spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { pathToFileURL } from 'node:url';
import { Writable } from 'node:stream';

export const AUTHORIZE_URL = 'https://x.com/i/oauth2/authorize';
export const TOKEN_URL = 'https://api.x.com/2/oauth2/token';
export const ME_URL = 'https://api.x.com/2/users/me';
export const SCOPES = ['tweet.read', 'tweet.write', 'users.read', 'media', 'offline.access'];
/** Must match, character for character, one of the Callback URLs saved in the X app. */
export const DEFAULT_REDIRECT = 'http://127.0.0.1:8976/callback';
export const TOKEN_FILE = join(homedir(), '.aicapitalwire', 'x-tokens.json');

const b64url = (buf) => buf.toString('base64url');

/** A PKCE pair: a random verifier and its SHA-256 challenge. */
export function pkce() {
  const verifier = b64url(randomBytes(32));
  return { verifier, challenge: b64url(createHash('sha256').update(verifier).digest()) };
}

/** The address the editor opens to approve the app. */
export function authorizeUrl({ clientId, redirect, state, challenge }) {
  const q = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: redirect,
    scope: SCOPES.join(' '),
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  });
  return `${AUTHORIZE_URL}?${q}`;
}

/**
 * The authorization code out of the address X sent the browser to. The state
 * must be the one we made: otherwise the address is not the answer to our request.
 */
export function codeFromRedirect(pasted, state) {
  let url;
  try {
    url = new URL(String(pasted ?? '').trim());
  } catch {
    throw new Error('Eso no es una dirección completa: copia toda la URL de la barra del navegador, desde https://');
  }
  const error = url.searchParams.get('error');
  if (error) {
    throw new Error(`X no ha dado el permiso (${error}${url.searchParams.get('error_description') ? `: ${url.searchParams.get('error_description')}` : ''})`);
  }
  if (url.searchParams.get('state') !== state) {
    throw new Error('Esa dirección no corresponde a esta autorización (el «state» no coincide): repite el script desde el principio');
  }
  const code = url.searchParams.get('code');
  if (!code) throw new Error('La dirección no trae ningún «code»: copia la de la página a la que te llevó X tras aceptar');
  return code;
}

const basic = (id, secret) => `Basic ${Buffer.from(`${id}:${secret}`).toString('base64')}`;

/** Exchanges the code for tokens. Errors carry X's reason, never the request (it holds the secret). */
export async function exchangeCode({ clientId, clientSecret, code, verifier, redirect, fetchFn = fetch }) {
  const res = await fetchFn(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: basic(clientId, clientSecret) },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirect,
      code_verifier: verifier,
      client_id: clientId,
    }),
    signal: AbortSignal.timeout(20000),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.access_token) {
    const why = data?.error_description ?? data?.detail ?? data?.error ?? res.statusText;
    throw new Error(`X rechaza el código: ${res.status} ${String(why).slice(0, 200)}`);
  }
  const scopes = String(data.scope ?? '').split(/\s+/);
  const missing = SCOPES.filter((s) => !scopes.includes(s));
  if (!data.refresh_token || missing.length) {
    throw new Error(
      `X no ha concedido todo lo que hace falta (falta: ${[...(data.refresh_token ? [] : ['refresh token']), ...missing].join(', ')}). ` +
        'Revisa que la app tenga permisos «Read and write» y repite.',
    );
  }
  return data;
}

/** Which account the token belongs to, so the editor sees it is the right one. */
export async function whoAmI(accessToken, fetchFn = fetch) {
  const res = await fetchFn(ME_URL, { headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(20000) });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.data?.username) {
    throw new Error(`no he podido comprobar la cuenta: ${res.status} ${String(data?.detail ?? data?.title ?? res.statusText).slice(0, 160)}`);
  }
  return data.data.username;
}

/** What is kept on disk: the tokens and when they were obtained, nothing about the app's secret. */
export function tokenRecord(tokens, now = new Date()) {
  return {
    obtenido: now.toISOString(),
    caduca: new Date(now.getTime() + (tokens.expires_in ?? 7200) * 1000).toISOString(),
    scope: tokens.scope,
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token,
  };
}

/** A loopback address: this computer can receive X's answer by itself. */
export function isLoopback(redirect) {
  try {
    const u = new URL(redirect);
    return u.protocol === 'http:' && u.hostname === '127.0.0.1' && u.port !== '';
  } catch {
    return false;
  }
}

const DONE_PAGE = `<!doctype html><meta charset="utf-8"><title>Listo</title>
<body style="font-family:system-ui;max-width:32rem;margin:4rem auto;padding:0 1rem">
<h1>Listo</h1><p>Ya puedes cerrar esta pestaña y volver a la Terminal.</p></body>`;

/**
 * Listens on the loopback redirect address until X sends the browser there with
 * a state and a code (or an error). Only that request counts; anything else,
 * a favicon for instance, gets a 404. Resolves once it is listening with the
 * port and a promise for the full address the browser was sent to.
 */
export function startRedirectServer(redirect, { timeoutMs = 300000 } = {}) {
  const target = new URL(redirect);
  return new Promise((resolveListening, rejectListening) => {
    let finish;
    let fail;
    const redirected = new Promise((resolve, reject) => {
      finish = resolve;
      fail = reject;
    });
    redirected.catch(() => {}); // the caller awaits it later; a timeout must not be "unhandled" meanwhile
    let timer;
    const server = createServer((req, res) => {
      const url = new URL(req.url, `http://127.0.0.1:${server.address().port}`);
      const answered = url.searchParams.has('state') && (url.searchParams.has('code') || url.searchParams.has('error'));
      if (url.pathname !== target.pathname || !answered) {
        res.writeHead(404, { Connection: 'close' }).end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', Connection: 'close' });
      res.end(DONE_PAGE, () => {
        clearTimeout(timer);
        server.close();
        server.closeAllConnections?.();
        finish(url.href);
      });
    });
    server.once('error', (err) => {
      clearTimeout(timer);
      const why = err.code === 'EADDRINUSE' ? `El puerto ${target.port} está ocupado por otro programa: ciérralo o cambia X_REDIRECT_URI` : err.message;
      rejectListening(new Error(why));
    });
    server.listen(Number(target.port), '127.0.0.1', () => {
      timer = setTimeout(() => {
        server.close();
        server.closeAllConnections?.();
        fail(new Error('Han pasado 5 minutos sin que X devolviera el permiso: repite el script'));
      }, timeoutMs);
      resolveListening({ port: server.address().port, redirected });
    });
  });
}

/** Opens the address in the default browser where it can; the address is printed anyway. */
function openBrowser(url) {
  const cmd = process.platform === 'darwin' ? 'open' : process.platform === 'linux' ? 'xdg-open' : null;
  if (!cmd) return;
  try {
    execFile(cmd, [url], () => {}).on('error', () => {});
  } catch {
    // Not fatal: the address is on screen.
  }
}

async function saveTokens(record, file = TOKEN_FILE) {
  const dir = join(file, '..');
  await mkdir(dir, { recursive: true, mode: 0o700 });
  await writeFile(file, `${JSON.stringify(record, null, 2)}\n`, { mode: 0o600 });
  await chmod(file, 0o600); // writeFile's mode does not apply to a file that already exists
}

/** Reads a line; with {secret: true} what is typed is not echoed. */
async function ask(question, { secret = false } = {}) {
  if (!secret) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const answer = await rl.question(question);
    rl.close();
    return answer.trim();
  }
  const out = new Writable({
    write(chunk, _enc, cb) {
      if (!out.muted) process.stdout.write(chunk);
      cb();
    },
  });
  const rl = createInterface({ input: process.stdin, output: out, terminal: Boolean(process.stdin.isTTY) });
  process.stdout.write(question);
  out.muted = true;
  const answer = await rl.question('');
  out.muted = false;
  rl.close();
  process.stdout.write('\n');
  return answer.trim();
}

/** Puts text on the macOS clipboard without printing it. */
function aPortapapeles(text) {
  return new Promise((resolve, reject) => {
    if (process.platform !== 'darwin') return reject(new Error('Este atajo solo funciona en macOS (usa pbcopy)'));
    const child = spawn('pbcopy');
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error('pbcopy ha fallado'))));
    child.stdin.end(text);
  });
}

/** The stored refresh token to the clipboard, for the GitHub secret X_REFRESH_TOKEN. */
export async function copiarToken(file = TOKEN_FILE, copy = aPortapapeles) {
  let record;
  try {
    record = JSON.parse(await readFile(file, 'utf8'));
  } catch {
    throw new Error(`No encuentro ${file}: ejecuta primero «node x-autorizar.mjs» sin opciones`);
  }
  if (!record.refresh_token) throw new Error('El archivo no trae refresh token: repite la autorización');
  await copy(record.refresh_token);
  console.log('Refresh token copiado al portapapeles (no se muestra). Pégalo en GitHub como secreto X_REFRESH_TOKEN.');
}

/** A new random key to the clipboard, for the GitHub secret X_CLAVE_ESTADO. */
export async function copiarClave(copy = aPortapapeles) {
  await copy(randomBytes(32).toString('hex'));
  console.log('Clave nueva copiada al portapapeles (no se muestra). Pégala en GitHub como secreto X_CLAVE_ESTADO y no la cambies después: con otra clave se pierde el permiso guardado.');
}

async function main() {
  if (process.argv.includes('--copiar-token')) return copiarToken();
  if (process.argv.includes('--copiar-clave')) return copiarClave();
  console.log('\nAutorizar la cuenta de X que va a publicar\n');
  const clientId = process.env.X_CLIENT_ID || (await ask('Client ID (consola de X → tu app → Keys & Tokens): '));
  const clientSecret = process.env.X_CLIENT_SECRET || (await ask('Client Secret (no se verá lo que escribas): ', { secret: true }));
  if (!clientId || !clientSecret) throw new Error('Hacen falta el Client ID y el Client Secret');
  const redirect = process.env.X_REDIRECT_URI || DEFAULT_REDIRECT;

  const { verifier, challenge } = pkce();
  const state = b64url(randomBytes(16));
  const url = authorizeUrl({ clientId, redirect, state, challenge });

  let answer;
  if (isLoopback(redirect)) {
    const server = await startRedirectServer(redirect);
    console.log(`
Voy a abrir X en el navegador. Tiene que ser el que tenga la sesión de la cuenta que va a publicar
(si tienes otra cuenta abierta, cámbiala antes: el permiso se da a la cuenta de esa sesión).
Si no se abre solo, copia esta dirección en ese navegador:

${url}

Pulsa «Authorize app». No hay que copiar nada: el script sigue solo cuando X te devuelva aquí.
`);
    openBrowser(url);
    answer = await server.redirected;
  } else {
    console.log(`
1. Abre esta dirección en el navegador donde tengas la sesión de la cuenta que va a publicar
   (si tienes otra cuenta abierta, cámbiala antes: el permiso se da a la cuenta de esa sesión):

${url}

2. Pulsa «Authorize app». X te llevará a ${redirect} (puede salir una página de error o la portada: da igual).
3. Copia la dirección COMPLETA de la barra del navegador y pégala aquí.
   OJO: X da solo 30 segundos desde que aceptas, así que pégala enseguida.
`);
    answer = await ask('Dirección: ');
  }
  const code = codeFromRedirect(answer, state);
  const tokens = await exchangeCode({ clientId, clientSecret, code, verifier, redirect });

  // Saved before anything else: the code can be used only once.
  await saveTokens(tokenRecord(tokens));
  console.log(`\nPermiso concedido. Guardado en ${TOKEN_FILE} (solo lo puede leer tu usuario). No lo subas a ningún sitio.`);

  try {
    console.log(`La cuenta autorizada es @${await whoAmI(tokens.access_token)}. Si no es la que querías, repite con la sesión correcta.`);
  } catch (err) {
    console.log(`Aviso: ${err.message}. El permiso está guardado igualmente.`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(`\nError: ${err.message}`);
    process.exit(1);
  });
}
