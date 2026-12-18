import {httpServerHandler} from 'cloudflare:node';
import {timingSafeEqual} from 'node:crypto';
import {z} from 'zod';
import {env as startupEnv} from 'cloudflare:workers';
import {withPrisma} from './prisma-bridge.mjs';

// Fastify builds its route lookup functions during Worker startup, where
// Cloudflare permits static application initialization. Zod must use its
// interpreter when parsing request data after that phase.
z.config({jitless: true});
if (startupEnv.CHESS_API_LOCAL_SYNTHETIC !== 'true' && startupEnv.AUTH_MODE !== 'clerk') {
  throw new Error('Public API trial requires Clerk');
}
const {buildApp} = await import('../../apps/api/src/app.ts');
// Retain only the redacted verification failure code for trial diagnosis.
const logger = {level: 'warn', stream: {write(line) {
  const entry = JSON.parse(line);
  if (entry.msg === 'Request authentication failed during JWT verification' && typeof entry.reason === 'string') {
    console.warn('Trial JWT verification failure', entry.reason);
  }
}}};
const app = await buildApp({logger, pluginTimeout: 0, serveSwaggerUi: false,
  prisma: {$disconnect: async () => {}}});
await app.ready();
const handler = httpServerHandler(app.server);

function authorized(request, token) {
  if (typeof token !== 'string' || token.length < 32) return false;
  const given = request.headers.get('x-chess-trial-token') ?? '';
  const expected = Buffer.from(token);
  const supplied = Buffer.from(given);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

function response(status, error) {
  return Response.json({error}, {status, headers: {'cache-control': 'private, no-store'}});
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const local = env.CHESS_API_LOCAL_SYNTHETIC === 'true' &&
      ['localhost', '127.0.0.1'].includes(url.hostname);
    const cloudSynthetic = env.CHESS_API_CLOUD_SYNTHETIC === 'true' &&
      env.CLERK_JWT_ISSUER === 'https://chess-edge-trial.example.invalid' &&
      new URL(env.DATABASE_URL).pathname === '/chess_edge_test';
    // Only the synthetic public verification key is available without the trial
    // token. No application route or private key is exposed.
    if (cloudSynthetic && request.method === 'GET' && url.pathname === '/__trial/jwks') {
      return Response.json(JSON.parse(env.CHESS_TRIAL_JWKS_JSON), {
        headers: {'cache-control': 'no-store'},
      });
    }
    if (!authorized(request, env.CHESS_API_TRIAL_TOKEN)) return response(404, 'Not found');
    if (!local && env.AUTH_MODE !== 'clerk') return response(503, 'Trial configuration unavailable');
    const baselineRoute = request.method === 'GET' && ['/health', '/api/courses'].includes(url.pathname);
    const syntheticCourseRoute = cloudSynthetic && (
      (request.method === 'POST' && url.pathname === '/api/courses') ||
      (['GET', 'DELETE'].includes(request.method) && /^\/api\/courses\/\d+$/.test(url.pathname))
    );
    if (!local && !baselineRoute && !syntheticCourseRoute) return response(404, 'Not found');
    try {
      const headers = new Headers(request.headers);
      headers.delete('x-chess-trial-token');
      const forwarded = new Request(request, {headers});
      const result = await withPrisma(env.DATABASE_URL, async () => {
        return handler.fetch(forwarded, env, ctx);
      });
      const output = new Response(result.body, result);
      output.headers.set('cache-control', 'private, no-store');
      return output;
    } catch (error) {
      console.error('Chess API trial failed', local && error instanceof Error ? `${error.name}: ${error.message}` : error instanceof Error ? error.name : 'UnknownError');
      return response(502, 'API trial failed');
    }
  },
};
