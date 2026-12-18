import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

// The auxiliary Worker exposes only the public key for the synthetic issuer.
const [publicKeyFile, outputRoot] = process.argv.slice(2);
if (!publicKeyFile || !outputRoot) throw new Error('Provide a synthetic public JWKS file and a separate output directory');
const jwks = JSON.parse(await readFile(publicKeyFile, 'utf8'));
if (!Array.isArray(jwks.keys) || jwks.keys.length !== 1) throw new Error('Expected one synthetic RSA key');
const {kty, n, e, kid, alg, use} = jwks.keys[0];
if (kty !== 'RSA' || alg !== 'RS256' || typeof n !== 'string' || typeof e !== 'string' || typeof kid !== 'string') {
  throw new Error('Invalid public verification key');
}
const publicJwks = {keys: [{kty, n, e, kid, alg, use}]};
const root = resolve(outputRoot, '.cloudflare/output/v1');
const worker = resolve(root, 'workers/default');
await mkdir(resolve(worker, 'bundle'), {recursive: true});
await writeFile(resolve(root, 'config.json'), JSON.stringify({producer: {name: 'chess-api-trial-jwks', version: '1'}, buildContext: {isPreview: false, mode: 'staging'}}));
await writeFile(resolve(worker, 'worker.config.json'), JSON.stringify({
  name: 'chess-http-api-trial-jwks', compatibilityDate: '2026-12-18', workersDev: true, previewUrls: false,
  observability: {enabled: false}, manifest: {type: 'complete', mainModule: 'jwks.mjs', modules: {'jwks.mjs': {type: 'esm'}}},
}));
await writeFile(resolve(worker, 'bundle/jwks.mjs'), `export default {fetch(request) {\n  if (request.method !== 'GET' || new URL(request.url).pathname !== '/jwks') return new Response('Not found', {status: 404});\n  return Response.json(${JSON.stringify(publicJwks)}, {headers: {'cache-control': 'no-store'}});\n}};\n`);
