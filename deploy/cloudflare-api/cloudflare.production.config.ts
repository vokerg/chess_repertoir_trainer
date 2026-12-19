import {bindings, defineConfig} from 'cf/config';

// The ingress serves authenticated reads using existing production Neon and
// Clerk settings. Other requests go to the existing Render API during rollout.
export default defineConfig({
  worker: {
    name: 'chess-http-api',
    entrypoint: './dist/worker.mjs',
    compatibilityDate: '2026-12-18',
    compatibilityFlags: ['nodejs_compat', 'global_fetch_strictly_public'],
    workersDev: true,
    previewUrls: false,
    observability: {enabled: false},
    logpush: false,
    env: {
      NODE_ENV: bindings.text('production'),
      AUTH_MODE: bindings.text('clerk'),
      CHESS_API_PRODUCTION: bindings.text('true'),
      CLERK_JWT_ISSUER: bindings.secret(),
      CLERK_JWKS_URL: bindings.secret(),
      CLERK_AUTHORIZED_PARTIES: bindings.secret(),
      CORS_ORIGIN: bindings.secret(),
      DATABASE_URL: bindings.secret(),
    },
  },
});
