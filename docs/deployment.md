# Hobby deployment guide

This document keeps the existing Neon/Render/Vercel deployment path intact. A manual single-image Docker/Oracle-style VM deployment is available as a parallel alternative in [Manual Docker deployment](docker-manual-deployment.md); it does not replace or automatically deploy this hosted setup.

The hosted web/API stack is prepared for a split hobby deployment:

- Neon Postgres for the API database;
- Render Web Service for the Fastify API;
- Render Background Worker for persistent imported-game jobs and durable account imports;
- Vercel for the Angular web app;
- GitHub Actions for CI and separately triggered Oracle Docker controls.

The native Expo client is built from `apps/mobile` and connects to the same deployed API, but app-store distribution is not automated by the current repository.

The Render/Vercel path does not require Docker, Kubernetes, Helm, Terraform, or deployment from CI.

The [Cloudflare HTTP API trial](../deploy/cloudflare-api/README.md) includes a separately gated synthetic environment and an incremental production read rollout. The existing Render API handles the remaining operations and remains the manual fallback.

## Prerequisites

Use Node 22.13 and npm 10+ locally and in build environments that compile the complete workspace.

```bash
npm ci
npm run build
npm test
```

Hosted API, worker, and web builds should use the focused commands documented below so they do not perform unnecessary native exports.

## Neon Postgres

1. Create a new Neon project.
2. Create or use the default database.
3. Copy the pooled and direct connection strings.
4. Use the pooled URL as `DATABASE_URL` at API and worker runtime.
5. Use the direct URL as `DIRECT_URL` for Prisma migrations.

For local API development, either URL may point to local PostgreSQL, for example:

```bash
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/chess_trainer_dev"
DIRECT_URL="postgresql://postgres:postgres@localhost:5432/chess_trainer_dev"
```

The Prisma/API datasource is Postgres-only. The native client separately uses device-local SQLite for downloaded content, offline training, marathon runs, and its synchronization outbox.

## Render API setup

Create a Render **Web Service** for the API.

Settings:

- Root directory: `.`
- Build command:

```bash
npm ci && npm run build:domain && npm run build:contracts && npm run build:api && npm run db:migrate
```

- Start command:

```bash
npm run start --workspace=apps/api
```

Core environment variables:

```text
DATABASE_URL=<Neon pooled Postgres URL>
DIRECT_URL=<Neon direct Postgres URL>
PORT=3000
CORS_ORIGIN=<Vercel web origin>
NODE_ENV=production
AUTH_MODE=clerk
CLERK_JWT_ISSUER=https://<your-clerk-domain>
CLERK_JWKS_URL=https://<your-clerk-domain>/.well-known/jwks.json
CLERK_AUTHORIZED_PARTIES=<Vercel web origin>
DATA_LIFECYCLE_IDENTITY_HMAC_KEY=<stable secret shared with the worker>
DATA_LIFECYCLE_IDENTITY_HMAC_KEY_VERSION=1
DATA_LIFECYCLE_AUDIT_HMAC_KEY=<independent stable secret shared with the worker>
DATA_LIFECYCLE_AUDIT_HMAC_KEY_VERSION=1
```

Add the provider and OAuth variables used by the enabled product features; `.env.example` is the source list. Stockfish and persistent-worker tuning belong on the worker service rather than the API service.

Keep the lifecycle keys from the original deployment when changing databases or hosts. Deleted-identity tombstones contain HMAC hashes, not the secret; replacing the version 1 identity key cannot verify existing tombstones. Configure both lifecycle keys with the same values and versions on the API and worker, including any previous keys required by persisted records.

Budget database connections across every API and worker process when changing providers. A pooled endpoint (such as a Neon `-pooler` host) and a direct PostgreSQL endpoint do not have equivalent connection limits. For a small direct database, set an explicit Prisma `connection_limit` in each process's `DATABASE_URL`, leaving capacity for database services, migrations, and other clients. For example, `?sslmode=require&connection_limit=3&pool_timeout=20` caps each process at three connections and waits up to 20 seconds for a free pooled connection. This is a local-development starting point, not a production sizing recommendation; choose production limits using the database's available connection budget and load testing. Keep `DIRECT_URL` suitable for migrations.

Notes:

- Render injects its own port at runtime; it may override the documented value.
- `CORS_ORIGIN` must match the deployed Angular origin. Native requests are not browser CORS requests.
- Mobile and web must use the same Clerk application that the API issuer/JWKS values validate.
- The API exposes a health check at `/health` with `{ "ok": true }`.
- The API process does not start persistent worker loops or execute imported-game/account-import work.

## Render persistent-job worker setup

Create a separate Render **Background Worker** from the same repository and commit as the API service. This process is required when the application accepts imported-game indexing, analysis, processing, tag-refresh jobs, or durable account imports.

Settings:

- Root directory: `.`
- Build command:

```bash
npm ci && npm run build:domain && npm run build:contracts && npm run build:api
```

- Start command:

```bash
npm run start:worker --workspace=apps/api
```

The worker needs the same `DATABASE_URL`, `DIRECT_URL`, `NODE_ENV`, and lifecycle HMAC keys as the API. It does not need `PORT`, CORS, Clerk JWT verification, or browser-origin settings because it does not serve HTTP traffic.

The worker executes all four imported-game job kinds. Analysis and complete-processing jobs require Stockfish configuration in the worker environment:

```text
LOCAL_BATCH_STOCKFISH_ANALYSIS_ENABLED=true
STOCKFISH_ENGINE=local
STOCKFISH_PATH=<path to worker Stockfish binary>
STOCKFISH_ANALYSIS_DEPTH=12
STOCKFISH_ANALYSIS_TIMEOUT_MS=15000
```

`STOCKFISH_ENGINE=wasm` can be used instead when that runtime is preferred. A local-engine deployment must install or otherwise provide the configured Stockfish binary inside the worker environment. `INDEX_GAMES` and `REFRESH_TAGS` themselves are engine-free, but the worker uses one shared executor registry, so disabling local batch analysis causes `ANALYSE_GAMES` and `PROCESS_GAMES` tasks to fail clearly rather than remain silently queued.

Each claimed analysis or processing task creates and disposes one engine instance. Keep the worker as one process initially so analysis remains single-task per process. PostgreSQL locking supports multiple worker processes, but Stockfish CPU/memory sizing must be validated before horizontal scaling.

Imported-game worker timing and retention defaults are listed in `.env.example`:

```text
JOB_WORKER_POLL_INTERVAL_MS=1000
JOB_WORKER_HEARTBEAT_INTERVAL_MS=30000
JOB_WORKER_STALE_AFTER_MS=900000
JOB_WORKER_STALE_RECOVERY_INTERVAL_MS=60000
JOB_WORKER_TERMINAL_RETENTION_DAYS=30
JOB_WORKER_SLICE_SIZE=25
JOB_WORKER_SHUTDOWN_TIMEOUT_MS=30000
```

The job worker retries transient database failures during maintenance and scheduling, including connection loss and transaction timeouts. Its retry delay doubles from the configured poll interval up to 30 seconds, and normal polling resumes after successful scheduling. During an outage, peer worker loops remain running and durable claims with uncertain outcomes are recovered by the existing stale-claim scan. Unexpected scheduling errors still cause the worker process to exit unsuccessfully. Shutdown interrupts the retry delay.

The stale timeout must remain more than twice the heartbeat interval. The platform shutdown grace period should be at least `JOB_WORKER_SHUTDOWN_TIMEOUT_MS`; that budget covers executor abort, retained cancellation leases, terminal-retention work, and Prisma disconnection. The worker exits unsuccessfully if complete cleanup exceeds the budget.

### Optional scheduled scans for an idle worker

Use the same deployed revision and application database for the API and worker.
Configure the API as described in [Render API setup](#render-api-setup),
including its existing auth and provider settings. The API saves jobs in
Postgres. The worker uses the existing [worker startup command](#render-persistent-job-worker-setup)
and its database, provider, lifecycle and engine settings. Set the idle option
on the worker service or container. If the API and worker share a local
environment file, set it only on the worker command:

```bash
WORKER_IDLE_SCAN_INTERVAL_MS=900000 npm run dev:worker
```

Set `WORKER_IDLE_SCAN_INTERVAL_MS=900000` in the worker environment to opt in
to quarter-hour scans. Supported values are 600000 through 3600000 ms. Leave
the variable unset or empty for the existing poll cadence. The worker checks
on startup, keeps its normal short delays for 30 seconds after work is processed,
then waits until the next scan boundary. A job queued while the worker is idle
can wait a full interval. Delayed retries and stale-claim recovery are checked
on the next scan, so enable this only where that latency is acceptable.

The background worker aligns its job, import, preparation, lifecycle and
optional cleanup scans on the same boundaries. Progress wakes other sleeping
loops in that process so they can pick up follow-on work. When all enabled loops
reach a long idle wait, the worker closes its Prisma connections. Terminal
retention checks run at startup and during a maintenance pass or before an idle
disconnect when the hourly interval is due. This avoids independent queries between scans.

For rollout, restart the worker with the option enabled and submit a normal
import through the API. Confirm the job starts by the next scheduled scan
and reaches completion. Account for every worker sharing the database, then
close idle test clients and verify compute suspension in Neon's control plane.
Unset the worker option and restart it to restore fast polling.

The account-import loop runs in the same worker process but uses its own PostgreSQL `ImportRun` claim/work-key lifecycle rather than `JobRun`/`JobTask`. Its initial single-executor defaults are:

```text
ACCOUNT_IMPORT_WORKER_POLL_INTERVAL_MS=1000
ACCOUNT_IMPORT_WORKER_HEARTBEAT_INTERVAL_MS=15000
ACCOUNT_IMPORT_WORKER_STALE_AFTER_MS=120000
ACCOUNT_IMPORT_WORKER_STALE_RECOVERY_INTERVAL_MS=30000
ACCOUNT_IMPORT_WORKER_SHUTDOWN_TIMEOUT_MS=30000
ACCOUNT_IMPORT_WORKER_BACKLOG_RUN_THRESHOLD=20
ACCOUNT_IMPORT_WORKER_BACKLOG_AGE_MS=300000
ACCOUNT_IMPORT_WORKER_BACKLOG_SUSTAINED_MS=300000
```

Account-import stale-after must also remain more than twice its heartbeat interval. Backlog telemetry warns when oldest queue age exceeds five minutes, or when more than 20 queued runs persist for five minutes. The worker registers both bounded Lichess and Chess.com account-import executors. It also reconciles persisted account-import/preparation handoff and post-completion account projections; these are restart-safe database scans rather than in-memory completion notifications. A deployment that accepts account refreshes therefore **must** have this worker version running.

### Automatic account refresh

The authenticated web session bootstrap calls `POST /api/me/account-imports/automatic-refresh`. Open authenticated tabs also recheck at most once per 24 hours while visible, including after a long inactive period. Active, unarchived accounts are eligible. A successful normal forward refresh starts a rolling 24-hour cooldown. With existing normal import coverage, both manual and automatic refresh start at its exact covered-through timestamp, even after months or years away. Without coverage, both accept an initial import covering at least the last three months, extended to the earlier previous sync time or sync cursor when present. Only provider-proved windows establish coverage. Automatic initial and forward failures use the existing persisted retry policy.

`PATCH /api/me/accounts/:id` accepts `isArchived`, which defaults to `false` for existing and new accounts. Archiving excludes the account from future automatic scheduling. Explicit refresh, backfill, and accepted imports remain available. Unarchiving makes the account eligible at the next automatic check. To keep purged game data from being automatically imported again, archive the account before purging it.

### Account-import cutover rollout and rollback

The normal account refresh endpoint now returns `202 Accepted` after persisting a durable import; it no longer performs provider traversal inside the HTTP request. Normal account refresh preserves Bullet, Blitz, and Rapid ingestion for rating/performance compatibility, while preparation targets narrow that imported scope to the standard Blitz/Rapid pipeline.

Roll out this cutover in this order:

1. Apply the database migrations and deploy the worker version that understands durable account imports, both provider executors, preparation handoff, and post-completion reconciliation.
2. Verify the worker is healthy and can claim durable import rows before exposing the new API behavior.
3. Deploy the API version whose account refresh/backfill routes persist `AccountImportRun` commands.
4. Deploy the Angular account page that restores persisted import state and uses pause/resume/cancel/retry commands.

Do not deploy the API cutover ahead of the worker. An accepted import is intentionally durable and may remain queued while a worker is unavailable, but production rollout should not create an avoidable backlog of user-visible accepted work.

Compatibility boundaries during this phase:

- `POST /api/me/accounts/:id/sync` is the compatibility refresh URL, but now returns a durable import run with `202` and performs no provider I/O in HTTP.
- `POST /api/me/accounts/:id/backfill` queues the next bounded three-month historical range without rewinding forward coverage.
- `POST /api/me/accounts/:id/import-all-history` is an explicit Lichess-only action that queues the full supported game range from `2013-01-01` (the provider's earliest export boundary) through the request time. It remains a durable background run and keeps the normal standard Bullet/Blitz/Rapid, rated-and-casual scope.
- When the importing app user has an active Lichess OAuth connection, the worker uses that user's bearer token for public game-export requests, including imports for other tracked public usernames. Expired, revoked, or unavailable credentials fall back to the anonymous public endpoint; private games are not requested, and credentials are never shared between app users.
- deprecated `POST /api/me/accounts/:id/reset-cursor` retains only its legacy-field behavior: it clears `syncCursorTime`, does not change `AccountImportCoverage`, and is not exposed by the normal account UI. Use `/backfill` for durable historical expansion.
- backend `DELETE /api/me/accounts/:id` remains the legacy compatibility implementation until ONB-020 replaces it with the fenced destructive lifecycle coordinator. The normal account UI keeps deletion disabled during ONB-015 so this cutover does not present the unfenced legacy action as safe product behavior.
- `ExternalAccount.lastSyncAt` / `lastSyncRunId` remain compatibility projections of the latest completed forward `ACCOUNT_REFRESH` import in the normal Bullet/Blitz/Rapid coverage. Historical backfill and generic same-scope durable user actions do not advance them.
- post-completion reconciliation is driven by surviving `AccountImportCoverage`; retained terminal `ImportRun` history alone cannot recreate rating stats or sync-frontier compatibility state after a future account purge removes coverage.

Rollback must preserve already accepted durable work and the persisted source vocabulary used by that work. If durable imports have been accepted, keep the compatible worker running until those imports and linked preparation work are terminal or explicitly paused/cancelled. Draining active work is necessary before an application rollback, but it is **not sufficient** to deploy a binary/contracts revision that predates the persisted `ACCOUNT_REFRESH` source: terminal import rows are intentionally retained and older contracts do not recognize that source value. Roll back only to a revision that remains schema- and source-compatible with retained durable rows. Do not roll the API back to the former synchronous-provider implementation while durable work for the same accounts is active. The old Angular account page is also incompatible with the new `202` response shape, so API and web rollback must remain coordinated. Database migrations are forward-compatible persistence for retained import/preparation history and should not be reverted as an application rollback mechanism; any deliberate rewrite/removal of retained source data would require a separately reviewed migration, not an operational rollback shortcut.

Operational verification after deploy should include:

- account refresh returns `202` quickly and a persisted run remains visible after reload;
- the worker claims the run and provider progress advances without an open browser session;
- simultaneous refreshes for multiple accounts can become ordered targets of one bounded `EXPANSION` preparation run; Bullet remains imported but does not enter the standard preparation target scope;
- completed imports eventually refresh rating/account sync projections from surviving persisted coverage;
- worker backlog warnings remain below the configured count/age thresholds.

Terminal job retention runs at worker startup and hourly. It removes only terminal imported-game jobs whose `completedAt` is older than `JOB_WORKER_TERMINAL_RETENTION_DAYS`; task rows are deleted by cascade. Active jobs and account-import history are never removed by that retention pass.

Run Prisma migrations once per deployment release, normally in the API build command or a dedicated release command. Do not run migrations independently from every worker replica.

## Vercel web setup

Create a Vercel project for the Angular web app.

Settings:

- Root directory: `.`
- Build command:

```bash
npm ci && npm run build:domain && npm run build:contracts && npm run build:web
```

- Output directory:

```text
dist/apps/web
```

Environment variables:

```text
WEB_API_BASE_URL=https://<your-api-host>/api
WEB_CLERK_PUBLISHABLE_KEY=pk_...
```

The web build generates `apps/web/src/app/app-config.ts`. In local development the API base defaults to `/api`, which works with the Angular proxy; production must use the deployed API URL.

### Selective Vercel production builds

Automatic Vercel Git deployment remains enabled only for `main`. The repository-level `ignoreCommand` runs `bash scripts/vercel-ignore-build.sh` before a production build and skips the build when the commits being compared contain no web-affecting changes.

The web-affecting paths are:

- `apps/web/**`;
- `packages/chess-domain/**`, because the Angular app imports `chess-domain` through its TypeScript path mapping;
- `packages/contracts/**`;
- root web/build inputs: `package.json`, `package-lock.json`, `angular.json`, `tsconfig.base.json`, `.nvmrc`, and `vercel.json`.

API-only, mobile-only, documentation-only, and other unrelated merges to `main` therefore do not create a new Vercel build. GitHub Actions still runs its normal CI checks.

The ignore script compares the deployment commit with its parent, matching Vercel's documented path-filter pattern. Because every merged `main` commit is evaluated independently, an irrelevant commit can be skipped without losing a later web-affecting change. If the parent commit or diff cannot be evaluated, the script continues the build rather than risking a stale production deployment.

Vercel Ignored Build Step exit codes are intentionally inverted from many CI conventions: exit code `0` skips the build; a non-zero code continues it.

## Native mobile configuration and distribution

Create the Expo environment from the workspace example:

```bash
cp apps/mobile/.env.example apps/mobile/.env
```

For a deployed API:

```text
EXPO_PUBLIC_API_BASE_URL=https://<your-api-host>
EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_...
```

The API base may include `/api`; the client normalizes both forms. The Clerk publishable key must belong to the same application configured on the API.

Repository compile/export gate:

```bash
npm run build:mobile
```

This runs Expo exports for iOS and Android into `apps/mobile/dist`. It does not configure signing, EAS, store metadata, review submission, or release promotion. Treat store distribution as incomplete until the manual gates in [Mobile development](mobile/development.md) are completed.

## GitHub Actions CI

The CI workflow lives at `.github/workflows/ci.yml` and runs on pull requests and pushes to `main`.

The root checks include the native workspace:

```bash
npm ci
npm run build
npm test
```

CI does not deploy. Render and Vercel deployments should be configured directly in those platforms, and native distribution remains a separate manual release workflow.

## Local development with Postgres

1. Start a local PostgreSQL database.
2. Configure `apps/api/.env`.
3. Install dependencies.
4. Apply migrations.
5. Start the API and web app.
6. Start the worker in a separate terminal before submitting imported-game jobs or durable account imports.

```bash
npm ci
npm run db:migrate
npm run dev
```

Worker terminal:

```bash
npm run dev:worker
```

The API and worker startup scripts regenerate Prisma Client when its generated schema is missing or outdated. After switching branches or editing the Prisma schema, stop both processes and start them one at a time so Prisma can replace its engine on Windows. Database migrations remain an explicit setup step.

To execute analysis-backed jobs locally, enable batch Stockfish and ensure the selected engine is available in the worker terminal environment. Durable account imports require the existing worker deployment to be running with the provider executors registered.

Mobile also runs separately:

```bash
npm run dev:mobile
```

For a physical device, `EXPO_PUBLIC_API_BASE_URL` must use a URL reachable from that device rather than the development machine's `localhost`.

To reset API data:

```bash
npm run db:reset --workspace=apps/api
```

This does not clear device-local mobile SQLite. Clearing or reinstalling the native app is a separate destructive local-data action.

## Useful focused checks

```bash
npm run build:domain
npm run build:contracts
npm run build:api
npm run build:web
npm run build:mobile
npm run test:mobile
npm run lint:mobile
npm run expo:check
```
