import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { authorizeUrl, codeFromRedirect, exchangeCode, pkce, tokenRecord, whoAmI } from '../../scripts/oficina/x-autorizar.mjs';

const fakeFetch = (status, body, seen = {}) => async (url, init) => {
  seen.url = url;
  seen.init = init;
  return { ok: status >= 200 && status < 300, status, statusText: 'x', json: async () => body };
};

test('pkce: el challenge es el SHA-256 del verifier, en base64url', () => {
  const { verifier, challenge } = pkce();
  assert.equal(challenge, createHash('sha256').update(verifier).digest('base64url'));
  assert.match(verifier, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(pkce().verifier, verifier);
});

test('authorizeUrl lleva los permisos de publicar, el state y PKCE S256', () => {
  const u = new URL(authorizeUrl({ clientId: 'CID', redirect: 'https://aicapitalwire.com/', state: 'st', challenge: 'ch' }));
  assert.equal(u.origin + u.pathname, 'https://x.com/i/oauth2/authorize');
  assert.equal(u.searchParams.get('response_type'), 'code');
  assert.equal(u.searchParams.get('client_id'), 'CID');
  assert.equal(u.searchParams.get('redirect_uri'), 'https://aicapitalwire.com/');
  assert.equal(u.searchParams.get('scope'), 'tweet.read tweet.write users.read offline.access');
  assert.equal(u.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(u.searchParams.get('state'), 'st');
});

test('codeFromRedirect: saca el code y exige el state propio', () => {
  assert.equal(codeFromRedirect('https://aicapitalwire.com/?state=st&code=abc123', 'st'), 'abc123');
  assert.equal(codeFromRedirect('  https://aicapitalwire.com/?code=abc&state=st \n', 'st'), 'abc');
  assert.throws(() => codeFromRedirect('https://aicapitalwire.com/?state=otro&code=abc', 'st'), /state/);
  assert.throws(() => codeFromRedirect('https://aicapitalwire.com/?state=st', 'st'), /code/);
  assert.throws(() => codeFromRedirect('https://aicapitalwire.com/?error=access_denied&state=st', 'st'), /access_denied/);
  assert.throws(() => codeFromRedirect('abc123', 'st'), /dirección completa/);
  assert.throws(() => codeFromRedirect('', 'st'), /dirección completa/);
});

test('exchangeCode: cliente confidencial (Basic) y PKCE, sin el secreto en el cuerpo', async () => {
  const seen = {};
  const tokens = await exchangeCode({
    clientId: 'CID',
    clientSecret: 'SECRET',
    code: 'abc',
    verifier: 'ver',
    redirect: 'https://aicapitalwire.com/',
    fetchFn: fakeFetch(200, { access_token: 'AT', refresh_token: 'RT', expires_in: 7200, scope: 'tweet.read tweet.write users.read offline.access' }, seen),
  });
  assert.equal(tokens.access_token, 'AT');
  assert.equal(seen.url, 'https://api.x.com/2/oauth2/token');
  assert.equal(seen.init.headers.Authorization, `Basic ${Buffer.from('CID:SECRET').toString('base64')}`);
  const body = seen.init.body;
  assert.equal(body.get('grant_type'), 'authorization_code');
  assert.equal(body.get('code'), 'abc');
  assert.equal(body.get('code_verifier'), 'ver');
  assert.equal(body.get('redirect_uri'), 'https://aicapitalwire.com/');
  assert.ok(!body.toString().includes('SECRET'));
});

test('exchangeCode: el error cuenta la razón de X y nunca el secreto', async () => {
  await assert.rejects(
    exchangeCode({ clientId: 'CID', clientSecret: 'SECRET', code: 'abc', verifier: 'v', redirect: 'r', fetchFn: fakeFetch(400, { error: 'invalid_request', error_description: 'Value passed for the redirect_uri is not valid' }) }),
    (err) => /redirect_uri/.test(err.message) && !err.message.includes('SECRET'),
  );
});

test('exchangeCode: sin refresh token o sin permiso de escribir, avisa de qué falta', async () => {
  const base = { clientId: 'c', clientSecret: 's', code: 'a', verifier: 'v', redirect: 'r' };
  await assert.rejects(
    exchangeCode({ ...base, fetchFn: fakeFetch(200, { access_token: 'AT', scope: 'tweet.read users.read' }) }),
    /refresh token, tweet\.write, offline\.access/,
  );
  await assert.rejects(
    exchangeCode({ ...base, fetchFn: fakeFetch(200, { access_token: 'AT', refresh_token: 'RT', scope: 'tweet.read users.read offline.access' }) }),
    /falta: tweet\.write/,
  );
});

test('whoAmI: devuelve el usuario, y explica el fallo si no puede', async () => {
  const seen = {};
  assert.equal(await whoAmI('AT', fakeFetch(200, { data: { username: 'AICapitalWire' } }, seen)), 'AICapitalWire');
  assert.equal(seen.init.headers.Authorization, 'Bearer AT');
  await assert.rejects(whoAmI('AT', fakeFetch(402, { title: 'CreditsDepleted', detail: 'No credits' })), /402 No credits/);
});

test('tokenRecord: guarda los tokens y cuándo caducan, nada más', () => {
  const r = tokenRecord({ access_token: 'AT', refresh_token: 'RT', expires_in: 7200, scope: 's', client_secret: 'NO' }, new Date('2026-12-20T10:00:00Z'));
  assert.deepEqual(Object.keys(r).sort(), ['access_token', 'caduca', 'obtenido', 'refresh_token', 'scope']);
  assert.equal(r.caduca, '2026-12-20T12:00:00.000Z');
});
