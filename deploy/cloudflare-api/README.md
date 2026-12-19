# Cloudflare HTTP API trial

Issue [#472](https://github.com/vokerg/chess_repertoir_trainer/issues/472) evaluates the API on Workers Free. The current Render API continues serving Vercel clients. The existing background worker and Stockfish execution environment are independent of this trial. The trial uses an isolated synthetic Neon database and Clerk-compatible synthetic RSA credentials.

## Build and local validation

From the repository root, install the API and shared workspace dependencies and run the domain and contracts builds as described in the [hosted deployment guide](../../docs/deployment.md). Then run:

```sh
npm ci --prefix deploy/cloudflare-api
npm run build --prefix deploy/cloudflare-api
CHESS_TRIAL_DATABASE_URL=<disposable-loopback-chess_edge_test-url> npm run test:local --prefix deploy/cloudflare-api
```

Apply the repository's complete Prisma migrations to the disposable database before running the test. The test verifies health, trial token enforcement, JWT verification and authorized party, input validation, course CRUD and owner isolation. It accepts only the loopback test database. The regular API retains its existing Fastify and Prisma defaults. The separate Worker bundle uses the JavaScript Prisma query engine with the PostgreSQL driver adapter, per-request Prisma context, startup route registration and Zod's interpreter. Swagger UI is omitted from the trial. The opening lookup index is generated during bundling from the existing lookup service.

## Isolated hosted trial

Configure the synthetic Free Neon project `chess_edge_test` with all migrations and a dedicated runtime database role. Keep the migration connection separate. Use a synthetic RSA signing key and a public JWKS, plus independent trial and lifecycle secrets. The supplied config uses a synthetic issuer. Both the token gate and ordinary JWT authentication apply to course endpoints. The cloud write probes are limited to the synthetic database name and issuer. Do not copy production data or keys into this environment.

Prepare the auxiliary public-key Worker from a public JWKS file:

```sh
node deploy/cloudflare-api/prepare-jwks-output.mjs <public-jwks.json> <separate-output-directory>
```

Run the installed `cf deploy --prebuilt --no-provision` from that directory. Set the main trial's secret `CLERK_JWKS_URL` to the auxiliary Worker's `/jwks` endpoint. Supply all secret bindings listed in `cloudflare.config.ts` via a protected JSON file outside the repository. Deploy from `deploy/cloudflare-api` with `npm run deploy:trial -- --secrets-file <protected-json-file>`. All resources must use the existing Free plans. The Worker does not run queue consumers and the deployment does not provision additional infrastructure.

## Acceptance and production cutover

The full bundle passed local course CRUD and authorization tests on all 88 migrations. The first upload exceeded Cloudflare's startup CPU validation. Build-time opening-index generation reduced reported startup to approximately 0.6 seconds and allowed deployment. Public health and anonymous denial passed. Hosted authentication still returned 401 after using an independent public JWKS Worker. A redacted live diagnostic showed `ERR_JOSE_GENERIC`, which JOSE raises for a non-200 JWKS response or invalid response JSON. Verification against the same JWKS from Node passed. Hosted authenticated database probes and Free CPU acceptance remain pending.

On 2026-12-18 the production schema was missing `20261004103000_guard_game_libraries_lifecycle`. Verify compatibility of the live API, current worker, existing lifecycle HMAC configuration and data before any production migration. Full endpoint coverage, real Clerk authorization, Vercel/CORS, concurrency, CPU and memory, uploads/imports, and durable job interaction must be validated before switching production routing. Keep Render available for manual fallback and preserve the existing background worker. Track readiness in #472.

## Production read rollout, 2026-12-19

The synthetic JWT 401 was caused by the same-account `workers.dev` fetch restriction. The `global_fetch_strictly_public` compatibility flag enabled the independent JWKS request. Hosted synthetic course CRUD, owner isolation, and the Home read endpoints passed on Free. The local expanded suite also passed.

The separate production Worker serves selected Home, current-user and bounded course reads listed in `production-routes.mjs` directly using the existing production pooled Neon connection and Clerk settings. Other `/api/` requests are forwarded once to the fixed existing Render API, including writes and the library catalog. The catalog passed on synthetic data but the real Home displayed incomplete repertoire training data, so it remains on Render until the production-sized query is optimized. Real Clerk authentication, the Vercel production build and the restored Home data were confirmed on December 19. MCP, mobile/direct clients and the background worker retain their existing endpoints. The production Worker reports `X-Chess-Api-Origin` for diagnostics. No production migration or lifecycle-key changes were made. The v1 tombstone key is absent from the live Render environment and the local worker currently has v2 only, so the existing established-account guard remains in effect. Full migration requires route-by-route acceptance, preservation of historical keys and compatibility of the pending library lifecycle migration.

Build the production manifest with `node prepare-output.mjs production` after the normal bundle build, and deploy using the existing `cf deploy --prebuilt --no-provision` with the production secret file. The production build must use the existing Clerk issuer, JWKS and authorized parties, CORS origin and pooled runtime database URL. `WEB_API_BASE_URL` in the Vercel production settings points to the production Worker's `/api`; to roll back, restore the original Render `/api` URL and redeploy Vercel. Keep the Render service available throughout the rollout.
