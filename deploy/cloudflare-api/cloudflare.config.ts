import {bindings, defineConfig} from 'cf/config';

// The candidate is separate from the public application. All credentials are
// supplied through the protected deployment secret file, never this config.
export default defineConfig({
  worker: {
    name: 'chess-http-api-trial',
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
      CLERK_JWT_ISSUER: bindings.text('https://chess-edge-trial.example.invalid'),
      CLERK_AUTHORIZED_PARTIES: bindings.text('https://chess-edge-trial.example.invalid'),
      CLERK_JWKS_URL: bindings.secret(),
      CORS_ORIGIN: bindings.text('https://chess-edge-trial.example.invalid'),
      DATABASE_URL: bindings.secret(),
      CHESS_API_TRIAL_TOKEN: bindings.secret(),
      CHESS_API_CLOUD_SYNTHETIC: bindings.secret(),
      CHESS_TRIAL_JWKS_JSON: bindings.secret(),
      DATA_LIFECYCLE_IDENTITY_HMAC_KEY: bindings.secret(),
      DATA_LIFECYCLE_IDENTITY_HMAC_KEY_VERSION: bindings.text('1'),
      DATA_LIFECYCLE_AUDIT_HMAC_KEY: bindings.secret(),
      DATA_LIFECYCLE_AUDIT_HMAC_KEY_VERSION: bindings.text('1'),
    },
  },
});
