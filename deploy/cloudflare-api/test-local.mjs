import {Miniflare, convertV4MiniflareOptions} from 'miniflare';
import {resolve} from 'node:path';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {generateKeyPair, exportJWK, SignJWT} from 'jose';
import assert from 'node:assert/strict';
import {handleOnEdge} from './production-routes.mjs';

const edgeRoute = (path, method, headers = {}) => handleOnEdge(new Request(`https://test.invalid${path}`, {method, headers}));
assert.equal(edgeRoute('/api/me', 'GET'), true);
assert.equal(edgeRoute('/api/me/accounts/42/performance-stats', 'GET'), true);
assert.equal(edgeRoute('/api/me/activity/today', 'OPTIONS', {'access-control-request-method': 'GET'}), true);
assert.equal(edgeRoute('/api/courses', 'POST'), false);
assert.equal(edgeRoute('/api/courses/42', 'DELETE'), false);
assert.equal(edgeRoute('/api/me/activity/preferences', 'OPTIONS', {'access-control-request-method': 'PATCH'}), false);
assert.equal(edgeRoute('/api/admin', 'GET'), false);
assert.equal(edgeRoute('/api/library/catalog', 'GET'), false);
assert.equal(edgeRoute('/mcp', 'GET'), false);

const databaseUrl = process.env.CHESS_TRIAL_DATABASE_URL;
if (!databaseUrl) throw new Error('Set CHESS_TRIAL_DATABASE_URL to the disposable local PostgreSQL database');
const db = new URL(databaseUrl);
if (db.hostname !== '127.0.0.1' || db.pathname !== '/chess_edge_test') {
  throw new Error('Local trial requires the disposable loopback chess_edge_test database');
}
const token = 'synthetic-only-local-trial-token-0123456789';
const issuer = 'https://chess-trial.example.invalid';
const origin = 'http://127.0.0.1:4200';
const {publicKey, privateKey} = await generateKeyPair('RS256', {extractable:true});
const jwk = {...await exportJWK(publicKey), kid:'local-trial', alg:'RS256', use:'sig'};
const server = createServer((_request,response) => {
  response.setHeader('content-type','application/json');
  response.end(JSON.stringify({keys:[jwk]}));
});
server.listen(0,'127.0.0.1');
await once(server,'listening');
const address = server.address();
const jwt = (subject, azp = origin) => new SignJWT({azp}).setProtectedHeader({alg:'RS256',kid:'local-trial'})
  .setIssuer(issuer).setSubject(subject).setIssuedAt().setExpirationTime('5m').sign(privateKey);
const firstToken = await jwt('synthetic-edge-owner-a');
const secondToken = await jwt('synthetic-edge-owner-b');
const foreignToken = await jwt('synthetic-edge-owner-a','https://foreign.example.invalid');
const mf = new Miniflare(convertV4MiniflareOptions({
  modules: [
    {type: 'ESModule', path: resolve('dist/worker.mjs')},
    {type: 'CompiledWasm', path: resolve('dist/query_compiler_bg.wasm')},
  ],
  modulesRoot: resolve('dist'),
  compatibilityDate: '2026-12-18',
  compatibilityFlags: ['nodejs_compat'],
  bindings: {
    NODE_ENV: 'development', AUTH_MODE: 'clerk', CLERK_JWT_ISSUER: issuer,
    CLERK_JWKS_URL: `http://127.0.0.1:${address.port}/jwks`, CLERK_AUTHORIZED_PARTIES: origin,
    DATABASE_URL: databaseUrl, DIRECT_URL: databaseUrl, CHESS_API_LOCAL_SYNTHETIC: 'true',
    CHESS_API_TRIAL_TOKEN: token, CORS_ORIGIN: origin,
    DATA_LIFECYCLE_IDENTITY_HMAC_KEY: 'synthetic-only-identity-key', DATA_LIFECYCLE_IDENTITY_HMAC_KEY_VERSION: '1',
    DATA_LIFECYCLE_AUDIT_HMAC_KEY: 'synthetic-only-audit-key', DATA_LIFECYCLE_AUDIT_HMAC_KEY_VERSION: '1',
  },
}));
try {
  const base = 'http://127.0.0.1:8872';
  assert.equal((await mf.dispatchFetch(base + '/health')).status, 404);
  async function request(label, route, status, authorization, opts = {}) {
    const headers = {'x-chess-trial-token': token, origin, ...opts.headers};
    if (authorization) headers.authorization = `Bearer ${authorization}`;
    const start = performance.now();
    const response = await mf.dispatchFetch(base + route, {...opts, headers});
    const text = await response.text();
    console.log(label, response.status, Math.round(performance.now()-start) + ' ms');
    assert.equal(response.status, status, text.slice(0, 100));
    return text ? JSON.parse(text) : null;
  }
  assert.deepEqual(await request('health','/health',200),{ok:true});
  await request('anonymous denied','/api/courses',401);
  await request('foreign origin denied','/api/courses',401,foreignToken);
  await request('invalid JWT denied','/api/courses',401,'not-a-jwt');
  await request('malformed course rejected','/api/courses',400,firstToken,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name:''})});
  const course = await request('create course','/api/courses',201,firstToken,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name:'Synthetic edge trial',side:'WHITE'})});
  const [own,foreign] = await Promise.all([
    request('owner reads course',`/api/courses/${course.id}`,200,firstToken),
    request('foreign owner denied',`/api/courses/${course.id}`,404,secondToken),
  ]);
  assert.equal(own.id,course.id);
  assert.ok(foreign);
  await request('owner lists courses','/api/courses',200,firstToken);
  for (const route of ['/api/me', '/api/me/accounts', '/api/library/catalog', '/api/imported-games?sort=endedAtDesc&limit=6', '/api/imported-games/facets', '/api/me/activity/today', '/api/me/activity/preferences']) {
    await request(`home read ${route}`, route, 200, firstToken);
  }
  await request('delete course',`/api/courses/${course.id}`,204,firstToken,{method:'DELETE'});
  await request('deleted course absent',`/api/courses/${course.id}`,404,firstToken);
} finally { await mf.dispose(); await new Promise(resolve=>server.close(resolve)); }
